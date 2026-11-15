import { matchesSearch } from '../../utils/search';
import { StatusBadge } from '../common/StatusBadge';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  Plus,
  X,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SortableHeader } from '../common/SortableHeader';
import { useTableSort, sortRows } from '../../hooks/useTableSort';
import { TablePagination } from '../common/TablePagination';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { hasPaymentDetail, unifiedScheduleForPayment } from '../../utils/paymentPresentation';
import { readPageSize, writePageSize } from '../../utils/pageSize';
import type { BankTransaction, Customer } from '../../types';

type PaymentsTab = 'all' | 'pending' | 'paired' | 'partial' | 'cancelled';
type PeriodScope = 'selected' | 'all';

function paymentCustomer(tx: BankTransaction, customers: Customer[]) {
  return customers.find((customer) => customer.id === (tx.customerId || tx.allocations[0]?.customerId));
}

function paymentIdentity(tx: BankTransaction, customers: Customer[]) {
  const customer = paymentCustomer(tx, customers);
  if (tx.paymentType === 'cash') return tx.receiptSnapshot?.payerName || customer?.name || 'Hotovostní úhrada';
  return tx.counterAccountName || tx.counterAccount || 'Bez protiúčtu';
}

function canPairPayment(tx: BankTransaction) {
  return (tx.creditAmount ?? 0) <= 0 && (tx.status === 'requires_confirmation' || tx.status === 'unassigned' || tx.status === 'partially_allocated');
}

function getInitialTab(): PaymentsTab {
  const storedTab = sessionStorage.getItem('paymentsTab');
  sessionStorage.removeItem('paymentsTab');
  return storedTab === 'pending' || storedTab === 'paired' || storedTab === 'partial' || storedTab === 'cancelled'
    ? storedTab
    : 'all';
}

export const PaymentsView: React.FC = () => {
  const {
    isLoading,
    transactions,
    customers,
    devices,
    schedules,
    selectedPeriod,
    formatCurrency,
    formatPeriod,
    setSelectedTransactionId,
    setSelectedScheduleId,
    setPairingTransaction,
  } = useApp();

  const openTransactionDrawer = (tx: BankTransaction) => {
    if (hasPaymentDetail(tx)) {
      const targetScheduleId = unifiedScheduleForPayment(tx, schedules);
      if (targetScheduleId) {
        setSelectedScheduleId(targetScheduleId);
      } else {
        setSelectedTransactionId(tx.id);
      }
      return;
    }
    if (canPairPayment(tx)) {
      setPairingTransaction(tx);
    }
  };

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  // Tracks which payment row has its full note text expanded inline
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<PaymentsTab>(getInitialTab);
  const [filterMethod, setFilterMethod] = useState<string>('all'); // 'all' | 'bank' | 'cash'
  const [periodScope, setPeriodScope] = useState<PeriodScope>('selected');
  const [showMoreKpi, setShowMoreKpi] = useState(false);


  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSizeState] = useState<number>(readPageSize);
  const setPageSize = (value: number) => setPageSizeState(writePageSize(value));

  // Reset pagination to page 1 on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterMethod, activeTab, searchTerm, periodScope, selectedPeriod]);

  const periodTransactions = useMemo(() => (
    periodScope === 'all'
      ? transactions
      : transactions.filter((transaction) => transaction.date.slice(0, 7) === selectedPeriod)
  ), [periodScope, selectedPeriod, transactions]);

  const counts = useMemo(() => {
    const scopeList = periodScope === 'all' ? transactions : periodTransactions;
    const pendingList = transactions.filter((transaction) => (
      transaction.status === 'requires_confirmation' || transaction.status === 'unassigned'
    ));
    const pairedList = scopeList.filter((transaction) => transaction.status === 'paired');
    const partialList = scopeList.filter((transaction) => transaction.status === 'partially_allocated');
    const cancelledList = scopeList.filter((transaction) => transaction.status === 'cancelled');

    return {
      all: scopeList.length,
      allAmount: scopeList.filter((t) => t.status !== 'cancelled').reduce((s, t) => s + t.amount, 0),
      pending: pendingList.length,
      pendingAmount: pendingList.reduce((s, t) => s + t.amount, 0),
      paired: pairedList.length,
      pairedAmount: pairedList.reduce((s, t) => s + t.amount, 0),
      partial: partialList.length,
      partialAmount: partialList.reduce((s, t) => s + t.amount, 0),
      cancelled: cancelledList.length,
      cancelledAmount: cancelledList.reduce((s, t) => s + t.amount, 0),
      globalTotal: transactions.length,
      globalPaired: transactions.filter((transaction) => transaction.status === 'paired').length,
    };
  }, [periodScope, periodTransactions, transactions]);

  const filteredTransactions = useMemo(() => {
    // Otevřené úkoly se vždy zobrazují napříč všemi obdobími. U ostatních
    // záložek respektujeme lokální přepínač období této obrazovky.
    const sourceTransactions = activeTab === 'pending' ? transactions : periodTransactions;
    return sourceTransactions.filter((t) => {
      // Payment method filter
      if (filterMethod === 'bank' && t.paymentType === 'cash') return false;
      if (filterMethod === 'cash' && t.paymentType !== 'cash') return false;

      // Status tab filter
      if (activeTab === 'pending' && t.status !== 'requires_confirmation' && t.status !== 'unassigned') return false;
      if (activeTab === 'paired' && t.status !== 'paired') return false;
      if (activeTab === 'partial' && t.status !== 'partially_allocated') return false;
      if (activeTab === 'cancelled' && t.status !== 'cancelled') return false;

      // Search term (counterAccount, counterAccountName, vs, message, receiptNumber)
      if (searchTerm) {
        const customer = customers.find(c => c.id === (t.customerId || t.allocations[0]?.customerId));
        if (!matchesSearch(searchTerm, t.counterAccount, t.counterAccountName, t.vs, t.clientNote, t.message, t.systemNote, t.pairingReason, t.receiptNumber, customer?.name, t.amount)) return false;
      }

      return true;
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, periodTransactions, filterMethod, activeTab, searchTerm, customers]);

  const { sort: paymentSort, toggle: togglePaymentSort } = useTableSort<'date' | 'amount' | 'payer'>({ key: 'date', direction: 'desc' });

  const sortedTransactions = useMemo(() => sortRows(filteredTransactions, paymentSort, {
    date: (t) => t.date,
    amount: (t) => t.amount,
    payer: (t) => t.counterAccountName || t.counterAccount,
  }), [filteredTransactions, paymentSort]);

  useEffect(() => {
    setCurrentPage(1);
  }, [paymentSort]);

  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedTransactions.slice(start, start + pageSize);
  }, [sortedTransactions, currentPage, pageSize]);

  const effectivePeriodAll = activeTab === 'pending' || periodScope === 'all';
  const emptyCopy = useMemo(() => {
    const constraints: string[] = [];
    if (activeTab === 'pending') constraints.push('frontu k vyřízení');
    else if (activeTab === 'paired') constraints.push('jen spárované');
    else if (activeTab === 'partial') constraints.push('jen částečně přiřazené');
    else if (activeTab === 'cancelled') constraints.push('jen stornované');
    if (filterMethod === 'cash') constraints.push('jen hotovost');
    if (filterMethod === 'bank') constraints.push('jen bankovní převod');
    if (searchTerm) constraints.push(`hledání „${searchTerm}“`);
    const periodLabel = effectivePeriodAll ? 've všech obdobích' : `v období ${formatPeriod(selectedPeriod)}`;

    if (constraints.length === 0 && !effectivePeriodAll) {
      return {
        message: `V období ${formatPeriod(selectedPeriod)} nejsou podle data platby žádné platby.`,
        actionLabel: transactions.length > 0 ? 'Zobrazit všechny platby' : null,
        action: transactions.length > 0 ? () => setPeriodScope('all') : null,
      };
    }
    if (activeTab === 'pending' && filterMethod === 'all' && !searchTerm) {
      return {
        message: 'Fronta k vyřízení je prázdná ve všech obdobích. Částečně přiřazené platby v ní nejsou.',
        actionLabel: null,
        action: null,
      };
    }
    if (constraints.length > 0) {
      const clearSearch = () => setSearchTerm('');
      const clearMethod = () => setFilterMethod('all');
      const clearStatus = () => setActiveTab('all');
      return {
        message: `Žádná platba neodpovídá aktivním filtrům (${constraints.join(', ')}) ${periodLabel}.`,
        actionLabel: searchTerm ? 'Zrušit hledání' : filterMethod !== 'all' ? 'Zrušit filtr způsobu úhrady' : 'Zrušit filtr stavu',
        action: searchTerm ? clearSearch : filterMethod !== 'all' ? clearMethod : clearStatus,
      };
    }
    return { message: 'V evidenci nejsou žádné platby.', actionLabel: null, action: null };
  }, [activeTab, effectivePeriodAll, filterMethod, searchTerm, selectedPeriod, transactions.length]);

  return (
    <div className="workspace-page payments-page">
      {/* Header bar with Quick Action */}
      <div className="page-heading page-toolbar">
        <div />
        <button type="button"
          onClick={() => setIsCashModalOpen(true)}
          className="page-action"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Přijmout hotovost</span>
        </button>
      </div>

      {/* Interactive KPI Filter Tiles */}
      <div className="panel overflow-hidden" role="group" aria-label="Rychlé filtry transakcí">
        <div className="kpi-strip kpi-strip--5">
        <button type="button" onClick={() => setActiveTab('all')} aria-pressed={activeTab === 'all'} className="kpi-tile">
          <span className="kpi-label">{periodScope === 'all' ? 'Všechny platby' : 'Platby v období'}</span>
          <span className="kpi-value text-ink">{counts.all}</span>
          <span className="kpi-sub">Objem bez storen {formatCurrency(counts.allAmount)}</span>
        </button>
        <button type="button" onClick={() => setActiveTab(activeTab === 'pending' ? 'all' : 'pending')} aria-pressed={activeTab === 'pending'} className="kpi-tile" title="Nepřiřazené platby a platby k potvrzení ve všech obdobích. Částečně přiřazené jsou v samostatném přehledu.">
          <span className="kpi-label">K vyřízení ve všech obdobích</span>
          <span className={`kpi-value ${counts.pending > 0 ? 'text-warning' : 'text-ink'}`}>{counts.pending}</span>
          <span className="kpi-sub">Původní objem {formatCurrency(counts.pendingAmount)}</span>
        </button>
        <div className={showMoreKpi ? 'contents' : 'payments-kpi-extra'}>
        <button type="button" onClick={() => setActiveTab(activeTab === 'paired' ? 'all' : 'paired')} aria-pressed={activeTab === 'paired'} className="kpi-tile">
          <span className="kpi-label">Spárováno</span>
          <span className="kpi-value text-success">{counts.paired}</span>
          <span className="kpi-sub">Původní objem {formatCurrency(counts.pairedAmount)}</span>
        </button>
        <button type="button" onClick={() => setActiveTab(activeTab === 'partial' ? 'all' : 'partial')} aria-pressed={activeTab === 'partial'} className="kpi-tile">
          <span className="kpi-label">Částečně přiřazeno</span>
          <span className="kpi-value text-warning">{counts.partial}</span>
          <span className="kpi-sub">Původní objem {formatCurrency(counts.partialAmount)}</span>
        </button>
        <button type="button" onClick={() => setActiveTab(activeTab === 'cancelled' ? 'all' : 'cancelled')} aria-pressed={activeTab === 'cancelled'} className="kpi-tile">
          <span className="kpi-label">Stornované platby</span>
          <span className={`kpi-value ${counts.cancelled > 0 ? 'text-danger' : 'text-ink'}`}>{counts.cancelled}</span>
          <span className="kpi-sub">Objem storen {formatCurrency(counts.cancelledAmount)}</span>
        </button>
        </div>
        </div>
        <button type="button" className="sm:hidden w-full px-3 py-2 text-left text-sm font-semibold text-ink-secondary" aria-expanded={showMoreKpi} onClick={() => setShowMoreKpi((open) => !open)}>
          {showMoreKpi ? 'Skrýt další statistiky' : 'Další statistiky'}
        </button>
      </div>

      {/* Main Panel: Unified Filter Toolbar + Table + Pagination */}
      <div className="panel overflow-hidden">
        {/* Compact Unified Filter Toolbar */}
        <div className="p-3 border-b border-rule bg-surface-subtle/30">
          <div className="grid w-full min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_16rem_auto] gap-2 text-xs items-center">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5 pointer-events-none" />
              <input
                id="filter-device-search"
                aria-label="Hledat platbu podle účtu, plátce, variabilního symbolu nebo dokladu"
                data-no-dirty
                type="text"
                placeholder="Hledat číslo účtu, název plátce, VS, zprávu, doklad..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full h-9 pl-8 pr-8 bg-surface border rounded-md focus:bg-surface focus:outline-hidden text-xs ${
                  searchTerm
                    ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                    : 'border-rule text-ink focus:border-primary'
                }`}
              />
              {searchTerm && (
                <button type="button" onClick={() => setSearchTerm('')} className="absolute right-2 top-2 p-0.5 text-ink-secondary hover:text-ink rounded-full" aria-label="Zrušit hledání plateb">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5 pointer-events-none" />
              <select aria-label="Způsob úhrady" data-no-dirty value={filterMethod} onChange={(e) => setFilterMethod(e.target.value)} className="w-full h-9 pl-8 pr-7 bg-surface border border-rule rounded-md text-xs text-ink appearance-none">
                <option value="all">Všechny způsoby úhrady</option>
                <option value="bank">Bankovní převod</option>
                <option value="cash">Hotovost</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-muted absolute right-2.5 top-2.5 pointer-events-none" />
            </div>
            <div className="inline-flex w-fit items-center rounded-control border border-rule bg-surface-subtle p-0.5" role="group" aria-label="Rozsah období podle data platby">
              <button type="button" onClick={() => setPeriodScope('selected')} disabled={activeTab === 'pending'} aria-pressed={activeTab !== 'pending' && periodScope === 'selected'} className={`rounded-control px-2.5 py-1 font-semibold ${activeTab !== 'pending' && periodScope === 'selected' ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink-secondary disabled:opacity-50'}`}>{formatPeriod(selectedPeriod)}</button>
              <button type="button" onClick={() => setPeriodScope('all')} aria-pressed={activeTab === 'pending' || periodScope === 'all'} className={`rounded-control px-2.5 py-1 font-semibold ${activeTab === 'pending' || periodScope === 'all' ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink-secondary'}`}>Všechna období</button>
            </div>
          </div>
        </div>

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
                const displayNote = getPaymentDisplayNote(tx);
                const isExpanded = expandedNoteId === tx.id;
                const credit = tx.creditAmount ?? 0;
                return (
                  <li key={tx.id} className="p-3 space-y-2" onClick={() => openTransactionDrawer(tx)}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-ink break-words">{paymentIdentity(tx, customers)}</div>
                        <div className="payment-meta text-muted">{new Date(tx.date).toLocaleDateString('cs-CZ')} · {tx.paymentType === 'cash' ? 'Hotovost' : 'Bankovní převod'}</div>
                      </div>
                      <div className={`shrink-0 font-semibold tabular-nums ${tx.status === 'cancelled' ? 'text-danger' : 'text-ink'}`}>{formatCurrency(tx.amount)}</div>
                    </div>
                    <div className="payment-actions flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      <StatusBadge type="transaction" status={tx.status} />
                      {hasPaymentDetail(tx) && (
                        <Button type="button" variant="secondary" size="sm" aria-label={`Detail platby ${paymentIdentity(tx, customers)} ${formatCurrency(tx.amount)}`} onClick={() => openTransactionDrawer(tx)}>Detail platby</Button>
                      )}
                      {canPairPayment(tx) && tx.status === 'requires_confirmation' && (
                        <Button type="button" variant="primary" size="sm" onClick={() => setPairingTransaction(tx)}>Zkontrolovat a spárovat</Button>
                      )}
                      {canPairPayment(tx) && (tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                        <Button type="button" variant="secondary" size="sm" onClick={() => setPairingTransaction(tx)}>Přiřadit</Button>
                      )}
                    </div>
                    <div className="payment-meta space-y-1 text-ink-secondary break-words">
                      {tx.paymentType !== 'cash' && tx.counterAccount && <div>Účet: {tx.counterAccount}</div>}
                      <div>VS: {tx.vs || 'Neuveden'}</div>
                      <div>
                        {displayNote.length > 45 && displayNote !== '—' ? (
                          <>
                            <button type="button" aria-expanded={isExpanded} aria-controls={`payment-note-mobile-${tx.id}`} aria-label={isExpanded ? 'Skrýt celou zprávu' : 'Zobrazit celou zprávu'} onClick={(event) => { event.stopPropagation(); setExpandedNoteId(isExpanded ? null : tx.id); }} className="text-left font-medium text-ink-secondary">
                              {isExpanded ? 'Skrýt celou zprávu' : `${displayNote.slice(0, 45)}…`}
                            </button>
                            <div id={`payment-note-mobile-${tx.id}`} hidden={!isExpanded} className="mt-1 whitespace-pre-wrap">{displayNote}</div>
                          </>
                        ) : displayNote}
                      </div>
                      <div>
                        {tx.allocations.length > 0
                          ? `Na předpisy: ${tx.allocations.map((alloc) => customers.find((customer) => customer.id === alloc.customerId)?.name).filter(Boolean).join(', ')}`
                          : credit > 0
                            ? `Převedeno do kreditu ${formatCurrency(credit)}`
                            : tx.status === 'requires_confirmation' ? 'Návrh k potvrzení' : 'Nepřiřazeno'}
                        {tx.allocations.length > 0 && credit > 0 ? `; převedeno do kreditu ${formatCurrency(credit)}` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="payments-desktop-table overflow-x-auto table-sticky-end">
          <table className="data-table w-full text-left text-sm border-collapse">
            <thead className="bg-surface-subtle/60 border-b border-rule">
              <tr>
                <SortableHeader label="Datum" active={paymentSort?.key === 'date'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('date')} paddingClassName="px-3.5 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">Typ</th>
                <SortableHeader label="Částka" active={paymentSort?.key === 'amount'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('amount')} align="right" paddingClassName="px-3.5 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <SortableHeader label="Plátce / Protiúčet" active={paymentSort?.key === 'payer'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('payer')} paddingClassName="px-3.5 py-2.5" className="text-xs font-semibold text-ink-secondary" />
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">VS</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">Poznámka / Zpráva</th>
                <th className="px-3 py-2.5 text-xs font-semibold text-ink-secondary">Přiřazeno k</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary text-right min-w-[185px]">Stav a akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-surface-subtle transition-colors">
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-12" /></td>
                    <td className="py-2.5 px-3.5 align-middle text-right"><Skeleton className="h-4 w-16 ml-auto" /></td>
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-32" /></td>
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-24" /></td>
                    <td className="py-2.5 px-3.5 align-middle"><Skeleton className="h-4 w-32" /></td>
                    <td className="py-2.5 px-3.5 align-middle text-right"><Skeleton className="h-5 w-20 rounded-full ml-auto" /></td>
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
                  const displayNote = getPaymentDisplayNote(tx);
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => openTransactionDrawer(tx)}
                      className="group cursor-pointer hover:bg-surface-subtle/80 transition-colors border-b border-rule"
                    >
                      {/* Datum */}
                      <td className="py-2.5 px-3.5 align-middle text-xs text-ink-secondary tabular-nums whitespace-nowrap w-[95px]">
                        {new Date(tx.date).toLocaleDateString('cs-CZ')}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-2.5 px-3.5 align-middle text-xs whitespace-nowrap w-[85px]">
                        {isCash ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-control border border-rule bg-surface-raised text-xs font-medium text-ink-secondary">
                            Hotovost
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-control border border-rule bg-surface-raised text-xs font-medium text-ink-secondary">
                            Bankovní převod
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className={`py-2.5 px-3.5 align-middle text-right tabular-nums whitespace-nowrap w-[110px] font-semibold ${tx.status === 'cancelled' ? 'text-danger' : 'text-ink'}`}>
                        {formatCurrency(tx.amount)}
                      </td>
                      {/* Plátce & Doklad */}
                      <td className="py-2.5 px-3.5 align-middle text-xs max-w-[175px]">
                        <div className="tabular-nums font-semibold text-ink text-sm truncate">
                          {isCash ? (tx.receiptSnapshot?.payerName || customers.find(c => c.id === (tx.customerId || tx.allocations[0]?.customerId))?.name || 'Hotovostní úhrada') : tx.counterAccount}
                        </div>
                        {tx.counterAccountName && (
                          <div className="text-xs text-ink-secondary mt-0.5 truncate" title={tx.counterAccountName}>
                            {tx.counterAccountName}
                          </div>
                        )}
                      </td>
                      {/* VS */}
                      <td className="py-2.5 px-3.5 align-middle tabular-nums font-medium text-primary-ink text-xs w-[85px]">
                        {tx.vs || <span className="text-muted font-normal font-sans">Neuveden</span>}
                      </td>
                      {/* Zpráva — kliknutím rozbalit celý text bez duplikace */}
                      {(() => {
                        const NOTE_THRESHOLD = 45;
                        const isLong = displayNote.length > NOTE_THRESHOLD && displayNote !== '—';
                        const isExpanded = expandedNoteId === tx.id;
                        return (
                          <td
                            className="py-2.5 px-2.5 align-middle text-ink-secondary text-xs max-w-[170px]"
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
                                  />
                                  <span className={isExpanded ? 'font-medium text-xs text-primary-ink' : 'truncate'}>
                                    {isExpanded ? 'Sbalit text zprávy' : `${displayNote.slice(0, NOTE_THRESHOLD)}…`}
                                  </span>
                                </button>
                                <div id={`payment-note-${tx.id}`} hidden={!isExpanded} className="p-2 bg-surface-subtle border border-rule rounded text-xs text-ink break-words whitespace-pre-wrap font-sans leading-relaxed">
                                  {displayNote}
                                </div>
                              </div>
                            ) : (
                              <span className="truncate block max-w-[160px] text-ink-secondary" title={displayNote}>
                                {displayNote}
                              </span>
                            )}
                          </td>
                        );
                      })()}
                      {/* Přiřazeno k */}
                      <td className="py-2.5 px-2.5 align-middle max-w-[150px]">
                        {(tx.allocations || []).length > 0 ? (
                          <div className="space-y-0.5">
                            {(tx.allocations || []).filter(Boolean).map((alloc) => {
                              const cust = customers.find((c) => c.id === alloc.customerId);
                              const dev = devices.find((d) => d.id === alloc.deviceId);
                              const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                              return (
                                <div key={alloc.id} className="flex flex-col">
                                  <span className="font-medium text-ink text-xs truncate">{cust?.name}</span>
                                  <span className="payment-meta text-muted">{dev?.code || dev?.name} {sch && `(${formatPeriod(sch.period)})`}</span>
                                </div>
                              );
                            })}
                            {(tx.creditAmount ?? 0) > 0 && <span className="payment-meta text-ink-secondary">Převedeno do kreditu {formatCurrency(tx.creditAmount ?? 0)}</span>}
                          </div>
                        ) : (tx.creditAmount ?? 0) > 0 ? (
                          <div className="flex flex-col">
                            <span className="font-medium text-ink text-xs truncate">{paymentCustomer(tx, customers)?.name || 'Zákazník'}</span>
                            <span className="payment-meta text-ink-secondary">Převedeno do kreditu {formatCurrency(tx.creditAmount ?? 0)}</span>
                          </div>
                        ) : tx.status === 'requires_confirmation' ? (
                          (() => {
                            const topCand = tx.matchSuggestion;
                            const cust = topCand ? customers.find((c) => c.id === topCand.customerId) : null;
                            const targetName = cust?.name || tx.counterAccountName || 'Doporučený zákazník';
                            return (
                                <div className="flex flex-col">
                                  <span className="font-medium text-ink text-xs truncate">{targetName}</span>
                                  <span className="payment-meta text-muted">Návrh k potvrzení</span>
                                </div>
                            );
                          })()
                        ) : (
                          <span className="text-muted text-xs">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav & Akce */}
                      <td className="py-2.5 px-3 align-middle text-right min-w-[185px]">
                        <div className="payment-actions flex flex-wrap items-center justify-end gap-2">
                          <StatusBadge type="transaction" status={tx.status} />
                          {hasPaymentDetail(tx) && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              aria-label={`Detail platby ${paymentIdentity(tx, customers)} ${formatCurrency(tx.amount)}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                openTransactionDrawer(tx);
                              }}
                            >
                              Detail platby
                            </Button>
                          )}
                          {canPairPayment(tx) && tx.status === 'requires_confirmation' && (
                            <Button type="button" variant="primary" size="sm" onClick={(event) => { event.stopPropagation(); setPairingTransaction(tx); }}>
                              Zkontrolovat a spárovat
                            </Button>
                          )}
                          {canPairPayment(tx) && (tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                            <Button type="button" variant="secondary" size="sm" onClick={(event) => { event.stopPropagation(); setPairingTransaction(tx); }}>
                              Přiřadit
                            </Button>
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
        <TablePagination
          currentPage={currentPage}
          totalItems={filteredTransactions.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="plateb"
        />
      </div>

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
