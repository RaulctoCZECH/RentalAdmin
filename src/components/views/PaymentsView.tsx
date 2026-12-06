import { Spinner } from '../ui/Spinner';
import { clickableRow } from '../../utils/clickableRow';
import { useListSearchDraft } from '../../hooks/useListSearchDraft';
import { canPairPayment, hideInternalIds, unassignedPaymentAmount } from '../../utils/paymentPresentation';
import { czechCount } from '../../utils/formatters';
import { useCan } from '../../context/AuthContext';
import { WorkspaceTableToolbar, WorkspaceTableSearch } from '../common/WorkspaceTableToolbar';
import { useSearchParams } from 'react-router-dom';
import './list-workspace.css';
import { pragueDateFromTimestamp, todayInPrague } from '../../../server/src/shared/dates';
import {
  buildPaymentsWorkbook,
  hasSupplementaryPaymentExportRows,
  filterTransactionsForView,
} from '../../utils/paymentsXlsx';
import { StatusBadge } from '../common/StatusBadge';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Banknote,
  ChevronRight,
  Download,
} from 'lucide-react';
import { downloadPaymentsCsv } from '../../utils/exportUtils';
import { useApp } from '../../context/AppContext';
import { SortableHeader } from '../common/SortableHeader';
import { TablePagination } from '../common/TablePagination';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { Button } from '../ui/Button';
import { FilterSelect } from '../ui/FilterSelect';
import { Skeleton } from '../ui/Skeleton';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { hasPaymentDetail, unifiedScheduleForPayment } from '../../utils/paymentPresentation';
import { readPageSize, writePageSize } from '../../utils/pageSize';
import type { BankTransaction, Customer } from '../../types';

type PaymentsTab = 'all' | 'pending' | 'paired' | 'partial' | 'cancelled';

function paymentCustomer(tx: BankTransaction, customers: Customer[]) {
  return customers.find((customer) => customer.id === (tx.customerId || tx.allocations[0]?.customerId));
}

function paymentIdentity(tx: BankTransaction, customers: Customer[]) {
  const customer = paymentCustomer(tx, customers);
  if (tx.paymentType === 'cash') return tx.receiptSnapshot?.payerName || customer?.name || tx.payerDisplayName || 'Hotovostní úhrada';
  return tx.counterAccountName || tx.counterAccount || 'Bez protiúčtu';
}

const paymentsExportLabel = 'Stáhnout platby a doklady do Excelu';

function getInitialTab(): PaymentsTab {
  const storedTab = sessionStorage.getItem('paymentsTab');
  return storedTab === 'pending' || storedTab === 'paired' || storedTab === 'partial' || storedTab === 'cancelled'
    ? storedTab
    : 'all';
}

const NOTE_THRESHOLD = 70;

export const PaymentsView: React.FC = () => {
  const can = useCan();
  const mayPair = (tx: BankTransaction) => can('payments.pair') && canPairPayment(tx);
  const {
    isLoading,
    transactions,
    refunds,
    allCustomers,
    devices,
    schedules,
    currentBillingPeriod,
    formatCurrency,
    formatDate,
    formatPeriod,
    setSelectedTransactionId,
    setSelectedScheduleId,
    setPairingTransaction,
    addToast,
  } = useApp();
  const canExportPayments = can('payments.read');
  const [exportingPayments, setExportingPayments] = useState(false);

  const canOpenRow = (tx: BankTransaction) => hasPaymentDetail(tx) || mayPair(tx);

  const openTransactionDrawer = (tx: BankTransaction) => {
    if (!canOpenRow(tx)) return;
    if (!hasPaymentDetail(tx)) {
      if (mayPair(tx)) setPairingTransaction(tx);
      return;
    }
    const targetScheduleId = unifiedScheduleForPayment(tx, schedules);
    if (targetScheduleId) setSelectedScheduleId(targetScheduleId);
    else setSelectedTransactionId(tx.id);
  };

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  // Tracks which payment row has its full note text expanded inline
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);

  // Keep the working view in the history entry when visiting a linked customer.
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialTab] = useState(getInitialTab);
  const didSyncInitialTabRef = useRef(false);
  const paramsRef = useRef(searchParams);
  paramsRef.current = searchParams;
  useEffect(() => {
    if (didSyncInitialTabRef.current) return;
    didSyncInitialTabRef.current = true;
    sessionStorage.removeItem('paymentsTab');
    if (initialTab !== 'all' && !paramsRef.current.has('tab')) {
      setSearchParams(previous => { const next = new URLSearchParams(previous); next.set('tab', initialTab); return next; }, { replace: true, preventScrollReset: true });
    }
  }, [initialTab, setSearchParams]);
  const updateFilters = (values: Record<string, string>, resetPage = true) => {
    const next = new URLSearchParams(paramsRef.current);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value); else next.delete(key);
    }
    if (resetPage) next.delete('page');
    paramsRef.current = next;
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };
  const searchTerm = searchParams.get('q') || '';
  const tab = searchParams.get('tab') || (didSyncInitialTabRef.current ? 'all' : initialTab);
  const activeTab: PaymentsTab = ['pending', 'paired', 'partial', 'cancelled'].includes(tab) ? tab as PaymentsTab : 'all';
  const filterMethod = ['bank', 'cash'].includes(searchParams.get('method') || '') ? searchParams.get('method')! : 'all';
  const requestedMonth = searchParams.get('month') ?? (searchParams.get('scope') === 'selected' ? currentBillingPeriod : '');
  const selectedMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : 'all';
  const paymentMonths = useMemo(() => {
    const months = new Set(transactions.map(payment => payment.date.slice(0, 7)));
    for (const payment of transactions) {
      if (payment.status === 'cancelled' && payment.cancelledAt) {
        const cancelMonth = pragueDateFromTimestamp(payment.cancelledAt).slice(0, 7);
        if (cancelMonth) months.add(cancelMonth);
      }
    }
    for (const refund of refunds) {
      if (refund.date) months.add(refund.date.slice(0, 7));
    }
    months.add(currentBillingPeriod);
    if (selectedMonth !== 'all') months.add(selectedMonth);
    return [...months].filter((month) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month)).sort().reverse();
  }, [transactions, refunds, currentBillingPeriod, selectedMonth]);
  const searchDraft = useListSearchDraft(searchTerm, value => updateFilters({ q: value }));
  const setActiveTab = (value: PaymentsTab) => updateFilters({ tab: value === 'all' ? '' : value });
  const setFilterMethod = (value: string) => updateFilters({ method: value === 'all' ? '' : value });
  const setPaymentMonth = (value: string) => updateFilters({ month: value === 'all' ? '' : value, scope: '' });
  const page = Number(searchParams.get('page') || 1);
  const requestedPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const setCurrentPage = (value: number) => updateFilters({ page: value > 1 ? String(value) : '' }, false);
  const [pageSize, setPageSizeState] = useState<number>(readPageSize);
  const setPageSize = (value: number) => { setPageSizeState(writePageSize(value)); };
  const periodTransactions = useMemo(() => (
    selectedMonth === 'all'
      ? transactions
      : transactions.filter((transaction) => transaction.date.slice(0, 7) === selectedMonth)
  ), [selectedMonth, transactions]);

  const counts = useMemo(() => {
    const scopeList = periodTransactions;
    const pendingList = transactions.filter(canPairPayment);
    const pairedList = scopeList.filter((transaction) => transaction.status === 'paired');
    const partialList = scopeList.filter((transaction) => transaction.status === 'partially_allocated');
    const cancelledList = scopeList.filter((transaction) => transaction.status === 'cancelled');

    return {
      all: scopeList.length,
      allAmount: scopeList.filter((t) => t.status !== 'cancelled').reduce((s, t) => s + t.amount, 0),
      pending: pendingList.length,
      pendingAmount: pendingList.reduce((s, t) => s + unassignedPaymentAmount(t), 0),
      paired: pairedList.length,
      pairedAmount: pairedList.reduce((s, t) => s + t.amount, 0),
      partial: partialList.length,
      partialAmount: partialList.reduce((s, t) => s + t.amount, 0),
      cancelled: cancelledList.length,
      cancelledAmount: cancelledList.reduce((s, t) => s + t.amount, 0),
    };
  }, [periodTransactions, transactions]);

  const sortKey = searchParams.get('sort');
  const sortDirection = searchParams.get('dir');
  const paymentSort = useMemo(() => ({ key: (sortKey === 'amount' || sortKey === 'payer' ? sortKey : 'date') as 'date' | 'amount' | 'payer', direction: sortDirection === 'asc' ? 'asc' as const : 'desc' as const }), [sortKey, sortDirection]);
  const togglePaymentSort = (key: 'date' | 'amount' | 'payer') => {
    const next = paymentSort.key !== key ? { key, direction: 'asc' } : paymentSort.direction === 'asc' ? { key, direction: 'desc' } : key === 'date' ? { key, direction: 'asc' } : { key: 'date', direction: 'desc' };
    updateFilters({ sort: next.key, dir: next.direction });
  };

  const exportFilters = useMemo(() => ({
    transactions, refunds, customers: allCustomers, devices, schedules,
    selectedMonth, activeTab, filterMethod, searchTerm, paymentSort,
  }), [transactions, refunds, allCustomers, devices, schedules, selectedMonth, activeTab, filterMethod, searchTerm, paymentSort]);
  const { effectiveMonth, filteredTransactions, sortedTransactions } = useMemo(
    () => filterTransactionsForView(exportFilters),
    [exportFilters],
  );
  const hasExportRows = useMemo(
    () => filteredTransactions.length > 0 || hasSupplementaryPaymentExportRows(exportFilters, effectiveMonth),
    [filteredTransactions, exportFilters, effectiveMonth],
  );
  const exportDisabled = isLoading || exportingPayments || !hasExportRows;

  async function downloadPayments() {
    if (!canExportPayments || exportDisabled) return;
    setExportingPayments(true);
    try {
      const date = todayInPrague();
      const workbook = buildPaymentsWorkbook({ ...exportFilters, reportDate: date, formatPeriod });
      const filename = activeTab !== 'pending' && selectedMonth !== 'all'
        ? `platby_a_doklady_${selectedMonth}_${date}.xlsx`
        : `platby_a_doklady_${date}.xlsx`;
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(workbook.sheets, workbook.options).toFile(filename);
    } catch {
      addToast('Excel se nepodařilo vytvořit. Opakujte stažení.', 'error');
    } finally {
      setExportingPayments(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(sortedTransactions.length / pageSize));
  const currentPage = Math.min(requestedPage, totalPages);
  useEffect(() => {
    if (!isLoading && requestedPage > totalPages) {
      setSearchParams(previous => {
        const next = new URLSearchParams(previous);
        if (totalPages > 1) next.set('page', String(totalPages));
        else next.delete('page');
        return next;
      }, { replace: true, preventScrollReset: true });
    }
  }, [isLoading, requestedPage, totalPages, setSearchParams]);

  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedTransactions.slice(start, start + pageSize);
  }, [sortedTransactions, currentPage, pageSize]);

  const effectivePeriodAll = activeTab === 'pending' || selectedMonth === 'all';
  const handleExportPayments = () => {
    const result = downloadPaymentsCsv(sortedTransactions, allCustomers, {
      periodLabel: effectivePeriodAll ? 'vse' : selectedMonth,
    });
    if (result.rowCount === 0) {
      addToast('Aktuálnímu filtru neodpovídají žádné platby k exportu.', 'info');
      return;
    }
    addToast(
      `Exportováno ${czechCount(result.rowCount, 'platba', 'platby', 'plateb')} (${effectivePeriodAll ? 'všechna období' : formatPeriod(selectedMonth)}).`,
      'success',
    );
  };
  const emptyCopy = useMemo(() => {
    const constraints: string[] = [];
    if (activeTab === 'pending') constraints.push('frontu k vyřízení');
    else if (activeTab === 'paired') constraints.push('jen spárované');
    else if (activeTab === 'partial') constraints.push('jen částečně přiřazené');
    else if (activeTab === 'cancelled') constraints.push('jen stornované');
    if (filterMethod === 'cash') constraints.push('jen hotovost');
    if (filterMethod === 'bank') constraints.push('jen bankovní převod');
    if (searchTerm) constraints.push(`hledání „${searchTerm}“`);
    const periodLabel = effectivePeriodAll ? 've všech obdobích' : `v období ${formatPeriod(selectedMonth)}`;

    if (constraints.length === 0 && !effectivePeriodAll) {
      return {
        message: `V období ${formatPeriod(selectedMonth)} nejsou podle data platby žádné platby.`,
        actionLabel: transactions.length > 0 ? 'Zobrazit všechny platby' : null,
        action: transactions.length > 0 ? () => setPaymentMonth('all') : null,
      };
    }
    if (activeTab === 'pending' && filterMethod === 'all' && !searchTerm) {
      return {
        message: 'Všechny příchozí platby jsou dořešené ve všech obdobích.',
        actionLabel: null,
        action: null,
      };
    }
    if (constraints.length > 0) {
      const clearSearch = () => searchDraft.change('');
      const clearMethod = () => setFilterMethod('all');
      const clearStatus = () => setActiveTab('all');
      return {
        message: `Žádná platba neodpovídá aktivním filtrům (${constraints.join(', ')}) ${periodLabel}.`,
        actionLabel: searchTerm ? 'Zrušit hledání' : filterMethod !== 'all' ? 'Zrušit filtr způsobu úhrady' : 'Zrušit filtr stavu',
        action: searchTerm ? clearSearch : filterMethod !== 'all' ? clearMethod : clearStatus,
      };
    }
    return { message: 'V evidenci nejsou žádné platby.', actionLabel: null, action: null };
  }, [activeTab, effectivePeriodAll, filterMethod, searchTerm, selectedMonth, transactions.length]);

  return (
    <div className="workspace-page payments-page list-workspace">
      {/* Header bar with Quick Action */}
      <div className="page-heading workspace-list-heading">
        <h2 className="page-title workspace-heading-mirror">Platby</h2>
        <div className="record-actions">
          {can('payments.read') && (
            <button
              type="button"
              className="record-action"
              disabled={isLoading || sortedTransactions.length === 0}
              title={sortedTransactions.length === 0 ? 'Aktuálnímu filtru neodpovídají žádné platby' : 'Stáhnout vyfiltrované platby ve formátu CSV'}
              onClick={handleExportPayments}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export plateb (CSV)</span>
            </button>
          )}
          {can('payments.cash') && <button type="button"
            onClick={() => setIsCashModalOpen(true)}
            className="page-action"
          >
            <Banknote className="w-4 h-4" aria-hidden="true" />
            <span>Přijmout hotovost</span>
          </button>}
        </div>
      </div>

      <section className="panel overflow-hidden" aria-label="Rychlé filtry transakcí">
        <div className="kpi-strip kpi-strip--5 workspace-list-kpis" role="group" aria-label="Filtrovat platby podle stavu">
          {([
            ['all', selectedMonth === 'all' ? 'Všechny platby' : `Platby (${formatPeriod(selectedMonth)})`, counts.all, formatCurrency(counts.allAmount), 'text-ink'],
            ['pending', 'K přiřazení', counts.pending, formatCurrency(counts.pendingAmount), counts.pending > 0 ? 'text-warning' : 'text-ink'],
            ['paired', 'Spárováno', counts.paired, formatCurrency(counts.pairedAmount), 'text-success'],
            ['partial', 'Částečně', counts.partial, formatCurrency(counts.partialAmount), counts.partial > 0 ? 'text-warning' : 'text-ink'],
            ['cancelled', 'Stornováno', counts.cancelled, formatCurrency(counts.cancelledAmount), counts.cancelled > 0 ? 'text-danger' : 'text-ink'],
          ] as const).map(([id, label, value, description, tone]) => (
            <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)} className="kpi-tile">
              <span className="kpi-label">{label}</span><strong className={`kpi-value ${tone}`}>{value}</strong><span className="kpi-sub">{description}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel customer-ledger-panel payments-table-panel overflow-hidden">
        <WorkspaceTableToolbar
          title={activeTab === 'pending' ? 'Platby k přiřazení' : activeTab === 'paired' ? 'Spárované platby' : activeTab === 'partial' ? 'Částečně přiřazené platby' : activeTab === 'cancelled' ? 'Stornované platby' : 'Přehled plateb'}
          count={filteredTransactions.length}
          onReset={searchDraft.draft || searchTerm || activeTab !== 'all' || filterMethod !== 'all' || selectedMonth !== 'all'
            ? () => {
              searchDraft.reset();
              updateFilters({ q: '', method: '', tab: 'all', month: '', scope: '', sort: '', dir: '' });
            } : undefined}
        >
          <WorkspaceTableSearch id="filter-payments-search" label="Hledat platbu podle účtu, plátce, variabilního symbolu nebo dokladu" placeholder="Plátce, účet, VS, zpráva, doklad…" value={searchDraft.draft} onChange={searchDraft.change} />
          <FilterSelect aria-label="Způsob úhrady" data-no-dirty value={filterMethod} onChange={event => setFilterMethod(event.target.value)}>
            <option value="all">Všechny způsoby</option>
            <option value="bank">Bankovní převod</option>
            <option value="cash">Hotovost</option>
          </FilterSelect>
          <FilterSelect aria-label="Rozsah období podle data platby" data-no-dirty title="Datum platby" value={effectivePeriodAll ? 'all' : selectedMonth} disabled={activeTab === 'pending'} onChange={event => setPaymentMonth(event.target.value)}>
            <option value="all">Všechna období</option>
            {paymentMonths.map(month => <option key={month} value={month}>{formatPeriod(month)}</option>)}
          </FilterSelect>
          {canExportPayments && (
            <button
              type="button"
              className="record-action workspace-export-action"
              aria-busy={exportingPayments}
              disabled={exportDisabled || searchDraft.draft !== searchTerm}
              onClick={() => void downloadPayments()}
            >
              {exportingPayments ? <Spinner className="size-3.5" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{exportingPayments ? 'Připravuji Excel…' : paymentsExportLabel}</span>
            </button>
          )}
        </WorkspaceTableToolbar>
          <div className="list-mobile-sort" role="group" aria-label="Řazení plateb"><span>Řadit:</span>{([['date','Datum'],['amount','Částka'],['payer','Plátce']] as const).map(([id,label]) => <button type="button" key={id} aria-pressed={paymentSort?.key === id} onClick={() => togglePaymentSort(id)}>{label}{paymentSort?.key === id && <span aria-label={paymentSort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{paymentSort.direction === 'asc' ? '↑' : '↓'}</span>}</button>)}</div>

        <div className="payments-mobile-list">
          {isLoading ? (
            <div className="p-3 space-y-3">
              {Array.from({ length: 4 }).map((_, index) => <Skeleton key={`mobile-skel-${index}`} className="h-16 w-full" />)}
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <div className="font-medium text-ink">{emptyCopy.message}</div>
              {emptyCopy.actionLabel && emptyCopy.action && (
                <button type="button" onClick={emptyCopy.action} className="mt-2 text-sm font-semibold text-primary-ink underline cursor-pointer">{emptyCopy.actionLabel}</button>
              )}
            </div>
          ) : (
            <ul className="payment-list divide-y divide-rule">
              {paginatedTransactions.map((tx) => {
                const displayNote = tx.cancellationNote ? hideInternalIds(tx.cancellationNote) : getPaymentDisplayNote(tx);
                const rowClickable = canOpenRow(tx);
                const isExpanded = expandedNoteId === tx.id;
                const credit = tx.creditAmount ?? 0;
                const activeAllocs = (tx.allocations || []).filter((alloc) => Boolean(alloc) && !alloc.cancelledAt);
                const allocatedSum = activeAllocs.reduce((sum, alloc) => sum + alloc.amount, 0);
                const unallocatedRemaining = Math.max(0, tx.amount - allocatedSum - credit);
                return (
                  <li key={tx.id} className={`p-3 space-y-2 ${rowClickable ? 'cursor-pointer hover:bg-surface-subtle/80 transition-colors ' : ''}${tx.status === 'cancelled' ? 'payment-cancelled-row' : ''}`} {...clickableRow(rowClickable ? () => openTransactionDrawer(tx) : undefined)}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {rowClickable ? (
                          <button type="button" className="list-record-link" onClick={event => { event.stopPropagation(); openTransactionDrawer(tx); }}>{paymentIdentity(tx, allCustomers)}</button>
                        ) : (
                          <span className="font-semibold text-ink">{paymentIdentity(tx, allCustomers)}</span>
                        )}
                        <div className="payment-meta text-muted">{formatDate(tx.date)}<span className="list-payment-method">{tx.paymentType === 'cash' ? 'Hotovost' : 'Bankovní převod'}</span></div>
                      </div>
                      <div className={`shrink-0 font-semibold tabular-nums ${tx.status === 'cancelled' ? 'text-danger' : 'text-ink'}`}>{formatCurrency(tx.amount)}</div>
                    </div>
                    <div className="payment-actions flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      <StatusBadge type="transaction" status={tx.status} />
                      {mayPair(tx) && tx.status === 'requires_confirmation' && (
                        <Button type="button" variant="primary" size="sm" onClick={() => setPairingTransaction(tx)}>Zkontrolovat a spárovat</Button>
                      )}
                      {mayPair(tx) && (tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                        <Button type="button" variant="secondary" size="sm" onClick={() => setPairingTransaction(tx)}>{tx.status === 'partially_allocated' ? 'Dořešit párování' : 'Přiřadit'}</Button>
                      )}
                    </div>
                    <div className="payment-meta space-y-1 text-ink-secondary break-words">
                      {tx.paymentType !== 'cash' && tx.counterAccount && <div>Účet: {tx.counterAccount}</div>}
                      <div>VS: {tx.vs || '-'}</div>
                      <div>
                        {displayNote.length > NOTE_THRESHOLD && displayNote !== '—' ? (
                          <>
                            <button type="button" aria-expanded={isExpanded} aria-controls={`payment-note-mobile-${tx.id}`} aria-label={isExpanded ? 'Skrýt celou zprávu' : 'Zobrazit celou zprávu'} onClick={(event) => { event.stopPropagation(); setExpandedNoteId(isExpanded ? null : tx.id); }} className="text-left font-medium text-ink-secondary whitespace-normal">
                              {isExpanded ? 'Skrýt celou zprávu' : `${displayNote.slice(0, NOTE_THRESHOLD)}…`}
                            </button>
                            <div id={`payment-note-mobile-${tx.id}`} hidden={!isExpanded} className="panel-enter mt-1 whitespace-pre-wrap">{displayNote}</div>
                          </>
                        ) : (displayNote === '—' ? '-' : displayNote)}
                      </div>
                      <div>
                        {activeAllocs.length > 0
                          ? `Na předpisy: ${[...new Set(activeAllocs.map((alloc) => {
                              const cust = allCustomers.find((customer) => customer.id === alloc.customerId);
                              const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                              return cust?.name || sch?.customerName || tx.payerDisplayName || '';
                            }).filter(Boolean))].join(', ')}`
                          : credit > 0
                            ? `Převedeno do kreditu ${formatCurrency(credit)}`
                            : tx.status === 'requires_confirmation' ? 'Návrh k potvrzení' : 'Nepřiřazeno'}
                        {activeAllocs.length > 0 && credit > 0 ? `; převedeno do kreditu ${formatCurrency(credit)}` : ''}
                        {tx.status === 'partially_allocated' && unallocatedRemaining > 0 ? `; zbývá přiřadit ${formatCurrency(unallocatedRemaining)}` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <p className="scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="payments-desktop-table overflow-x-auto table-sticky-end">
          <table className="data-table w-full text-left text-sm border-collapse">
            <colgroup className="payment-list-columns"><col /><col /><col /><col /><col /><col /><col /><col /></colgroup>
            <thead className="bg-surface-subtle/60 border-b border-rule">
              <tr>
                <SortableHeader label="Datum" active={paymentSort?.key === 'date'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('date')} paddingClassName="py-2.5 pl-3.5 pr-2.5" className="text-xs font-semibold text-ink-secondary" />
                <th className="py-2.5 px-2.5 text-xs font-semibold text-ink-secondary text-center">Typ</th>
                <SortableHeader label="Částka" active={paymentSort?.key === 'amount'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('amount')} align="center" paddingClassName="py-2.5 px-2.5" className="text-xs font-semibold text-ink-secondary" />
                <SortableHeader label="Plátce / Protiúčet" active={paymentSort?.key === 'payer'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('payer')} paddingClassName="py-2.5 px-2.5" className="text-xs font-semibold text-ink-secondary" />
                <th className="py-2.5 px-2.5 text-xs font-semibold text-ink-secondary">VS</th>
                <th className="py-2.5 px-2.5 text-xs font-semibold text-ink-secondary">Poznámka / Zpráva</th>
                <th className="py-2.5 px-2.5 text-xs font-semibold text-ink-secondary">Přiřazeno k</th>
                <th className="py-2.5 pl-2.5 pr-3.5 text-xs font-semibold text-ink-secondary text-center">Stav a akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`}>
                    <td className="py-2.5 pl-3.5 pr-2.5 align-middle"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-2.5 align-middle text-center"><Skeleton className="h-5 w-24 mx-auto" /></td>
                    <td className="py-2.5 px-2.5 align-middle text-center"><Skeleton className="h-4 w-16 mx-auto" /></td>
                    <td className="py-2.5 px-2.5 align-middle"><Skeleton className="h-4 w-28" /></td>
                    <td className="py-2.5 px-2.5 align-middle"><Skeleton className="h-4 w-14" /></td>
                    <td className="py-2.5 px-2.5 align-middle"><Skeleton className="h-4 w-24" /></td>
                    <td className="py-2.5 px-2.5 align-middle"><Skeleton className="h-4 w-28" /></td>
                    <td className="py-2.5 pl-2.5 pr-3.5 align-middle text-center"><Skeleton className="h-5 w-28 rounded-md mx-auto" /></td>
                  </tr>
                ))
              ) : filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-ink-secondary font-sans">
                    <div className="font-medium text-ink">{emptyCopy.message}</div>
                    {emptyCopy.actionLabel && emptyCopy.action && (
                      <button type="button" onClick={emptyCopy.action} className="mt-2 text-sm font-semibold text-primary-ink underline cursor-pointer">
                        {emptyCopy.actionLabel}
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => {
                  const isCash = tx.paymentType === 'cash';
                  const rowClickable = canOpenRow(tx);
                  const displayNote = tx.cancellationNote ? hideInternalIds(tx.cancellationNote) : getPaymentDisplayNote(tx);
                  const activeAllocs = (tx.allocations || []).filter((alloc) => Boolean(alloc) && !alloc.cancelledAt);
                  const allocatedSum = activeAllocs.reduce((sum, alloc) => sum + alloc.amount, 0);
                  const unallocatedRemaining = Math.max(0, tx.amount - allocatedSum - (tx.creditAmount ?? 0));
                  const bankPrimary = tx.counterAccount || tx.counterAccountName || 'Bez protiúčtu';
                  return (
                    <tr
                      key={tx.id}
                      {...clickableRow(rowClickable ? () => openTransactionDrawer(tx) : undefined)}
                      className={`group transition-colors ${rowClickable ? 'cursor-pointer ' : ''}${tx.status === 'cancelled' ? 'payment-cancelled-row ' : ''}${rowClickable ? 'hover:bg-surface-subtle/80' : ''}`}
                    >
                      {/* Datum */}
                      <td className="py-1.5 pl-3.5 pr-2.5 align-middle text-xs text-ink-secondary tabular-nums whitespace-nowrap">
                        {rowClickable ? (
                          <button type="button" className="list-record-link !text-xs" onClick={event => { event.stopPropagation(); openTransactionDrawer(tx); }}>{formatDate(tx.date)}</button>
                        ) : (
                          <span>{formatDate(tx.date)}</span>
                        )}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-1.5 px-2.5 align-middle text-center text-xs whitespace-nowrap">
                        {isCash ? (
                          <span title="Hotovost" className="inline-flex items-center px-2 py-0.5 rounded-control border border-rule bg-surface-raised text-ink-secondary font-medium">
                            Hotovost
                          </span>
                        ) : (
                          <span title="Bankovní převod" className="inline-flex items-center px-2 py-0.5 rounded-control border border-rule bg-surface-raised text-ink-secondary font-medium">
                            Převod
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className={`py-1.5 px-2.5 align-middle text-center tabular-nums whitespace-nowrap font-semibold ${tx.status === 'cancelled' ? 'text-danger' : 'text-ink'}`}>
                        {formatCurrency(tx.amount)}
                      </td>
                      {/* Plátce & Doklad */}
                      <td className="py-1.5 px-2.5 align-middle text-xs min-w-0">
                        <div className="tabular-nums font-semibold text-ink text-xs truncate" title={isCash ? undefined : bankPrimary}>
                          {isCash ? (tx.receiptSnapshot?.payerName || allCustomers.find(c => c.id === (tx.customerId || tx.allocations[0]?.customerId))?.name || 'Hotovostní úhrada') : bankPrimary}
                        </div>
                        {!isCash && tx.counterAccount && tx.counterAccountName && (
                          <div className="text-xs text-ink-secondary mt-px truncate leading-tight" title={tx.counterAccountName}>
                            {tx.counterAccountName}
                          </div>
                        )}
                      </td>
                      {/* VS */}
                      <td className="py-1.5 px-2.5 align-middle tabular-nums font-medium text-primary-ink text-xs whitespace-nowrap">
                        {tx.vs || <span className="text-muted font-normal font-sans">-</span>}
                      </td>
                      {/* Zpráva — kliknutím rozbalit celý text bez duplikace */}
                      {(() => {
                        const hasNote = Boolean(displayNote && displayNote !== '—');
                        const isLong = hasNote && displayNote.length > NOTE_THRESHOLD;
                        const shownNote = hasNote ? displayNote : '-';
                        const isExpanded = expandedNoteId === tx.id;
                        return (
                          <td
                            className="py-1.5 px-2.5 align-middle text-ink-secondary text-xs min-w-0"
                          >
                            {isLong ? (
                              <div className="space-y-1">
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  aria-controls={`payment-note-${tx.id}`}
                                  aria-label={isExpanded ? 'Skrýt celou zprávu' : 'Zobrazit celou zprávu'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedNoteId(isExpanded ? null : tx.id);
                                  }}
                                  className="flex items-center gap-1 text-left w-full group cursor-pointer text-ink-secondary hover:text-ink"
                                >
                                  <ChevronRight
                                    className={`w-3 h-3 shrink-0 text-muted group-hover:text-ink-secondary transition-transform motion-reduce:transition-none ${isExpanded ? 'rotate-90' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span className={isExpanded ? 'font-medium text-xs text-primary-ink' : 'truncate'}>
                                    {isExpanded ? 'Skrýt celou zprávu' : `${displayNote.slice(0, NOTE_THRESHOLD)}…`}
                                  </span>
                                </button>
                                <div id={`payment-note-${tx.id}`} hidden={!isExpanded} className="panel-enter p-2 bg-surface-subtle border border-rule rounded-control text-xs text-ink break-words whitespace-pre-wrap font-sans leading-relaxed">
                                  {displayNote}
                                </div>
                              </div>
                            ) : (
                              <span className="truncate block text-ink-secondary" title={hasNote ? displayNote : undefined}>
                                {shownNote}
                              </span>
                            )}
                          </td>
                        );
                      })()}
                      {/* Přiřazeno k */}
                      <td className="py-1.5 px-2.5 align-middle min-w-0">
                        {activeAllocs.length > 0 ? (() => {
                          const allocLines = activeAllocs.map((alloc) => {
                            const cust = allCustomers.find((c) => c.id === alloc.customerId);
                            const dev = devices.find((d) => d.id === alloc.deviceId);
                            const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                            const subText = `${dev?.code || dev?.name || ''}${sch ? ` (${formatPeriod(sch.period)})` : ''}`.trim();
                            return {
                              customerName: cust?.name || sch?.customerName || tx.payerDisplayName || '',
                              isArchived: Boolean(cust?.isArchived ?? sch?.customerIsArchived),
                              subText,
                            };
                          });
                          const uniqueCustomers = [...new Set(allocLines.map((item) => item.customerName).filter(Boolean))];
                          const primaryTitle = uniqueCustomers.length > 1
                            ? `${uniqueCustomers[0]} (+${uniqueCustomers.length - 1})`
                            : uniqueCustomers[0] || 'Přiřazeno';
                          const singleArchived = uniqueCustomers.length === 1 && allocLines.some((item) => item.customerName === uniqueCustomers[0] && item.isArchived);
                          const extraStatus = (tx.creditAmount ?? 0) > 0
                            ? `Kredit ${formatCurrency(tx.creditAmount ?? 0)}`
                            : tx.status === 'partially_allocated' && unallocatedRemaining > 0
                              ? `Zbývá přiřadit ${formatCurrency(unallocatedRemaining)}`
                              : '';
                          const detailLine = activeAllocs.length === 1
                            ? [allocLines[0].subText, extraStatus].filter(Boolean).join(', ')
                            : [czechCount(activeAllocs.length, 'předpis', 'předpisy', 'předpisů'), extraStatus].filter(Boolean).join(', ');
                          const fullTitle = allocLines.map((item) => [item.customerName, item.subText].filter(Boolean).join(': ')).join('\n');
                          return (
                            <div className="flex flex-col min-w-0" title={fullTitle || undefined}>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-medium text-ink text-xs truncate leading-tight">{primaryTitle}</span>
                                {singleArchived && <span className="shrink-0 text-xs text-muted">Archivován</span>}
                              </div>
                              {detailLine && (
                                <span className={`payment-meta truncate leading-tight ${tx.status === 'partially_allocated' && unallocatedRemaining > 0 ? 'text-warning' : 'text-muted'}`}>
                                  {detailLine}
                                </span>
                              )}
                            </div>
                          );
                        })() : (tx.creditAmount ?? 0) > 0 ? (() => {
                          const creditCustomer = paymentCustomer(tx, allCustomers);
                          return (
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-medium text-ink text-xs truncate leading-tight">{creditCustomer?.name || tx.payerDisplayName || 'Zákazník'}</span>
                                {creditCustomer?.isArchived && <span className="shrink-0 text-xs text-muted">Archivován</span>}
                              </div>
                              <span className="payment-meta text-ink-secondary truncate leading-tight">Do kreditu {formatCurrency(tx.creditAmount ?? 0)}</span>
                            </div>
                          );
                        })() : tx.status === 'requires_confirmation' ? (
                          (() => {
                            const topCand = tx.matchSuggestion;
                            const cust = topCand ? allCustomers.find((c) => c.id === topCand.customerId) : null;
                            const targetName = cust?.name || tx.counterAccountName || 'Doporučený zákazník';
                            return (
                                <div className="flex flex-col min-w-0">
                                  <span className="font-medium text-ink text-xs truncate leading-tight" title={targetName}>{targetName}</span>
                                  <span className="payment-meta text-muted truncate leading-tight">Návrh k potvrzení</span>
                                </div>
                            );
                          })()
                        ) : (
                          <span className="text-muted text-xs">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav & Akce */}
                      <td className="py-1 pl-2.5 pr-3.5 align-middle text-center whitespace-nowrap">
                        <div className="payment-actions">
                          <StatusBadge type="transaction" status={tx.status} />
                          {(mayPair(tx) && (tx.status === 'requires_confirmation' || tx.status === 'unassigned' || tx.status === 'partially_allocated')) && (
                            <div className="payment-actions-row">
                              {mayPair(tx) && tx.status === 'requires_confirmation' && (
                                <Button type="button" variant="primary" size="sm" onClick={(event) => { event.stopPropagation(); setPairingTransaction(tx); }}>
                                  Zkontrolovat a spárovat
                                </Button>
                              )}
                              {mayPair(tx) && (tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                                <Button type="button" variant="secondary" size="sm" onClick={(event) => { event.stopPropagation(); setPairingTransaction(tx); }}>
                                  {tx.status === 'partially_allocated' ? 'Dořešit párování' : 'Přiřadit'}
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        
        {/* Pagination */}
        <TablePagination className="customer-ledger-pagination"
          currentPage={currentPage}
          totalItems={filteredTransactions.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="plateb"
        />
      </section>

      {/* Cash Payment Modal */}
      {isCashModalOpen && (
        <CashPaymentModal
          isOpen={isCashModalOpen}
          onClose={() => setIsCashModalOpen(false)}
        />
      )}
    </div>
  );
};
