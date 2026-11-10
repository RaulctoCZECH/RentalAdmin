import { matchesSearch } from '../../utils/search';
import { StatusBadge } from '../common/StatusBadge';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  AlertCircle,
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
import { Skeleton } from '../ui/Skeleton';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { czechCount } from '../../utils/formatters';

type PaymentsTab = 'all' | 'pending' | 'paired' | 'partial' | 'cancelled';
type PeriodScope = 'selected' | 'all';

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
    setPairingTransaction,
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  // Tracks which payment row has its full note text expanded inline
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<PaymentsTab>(getInitialTab);
  const [filterMethod, setFilterMethod] = useState<string>('all'); // 'all' | 'bank' | 'cash'
  const [periodScope, setPeriodScope] = useState<PeriodScope>('selected');


  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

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

  const { sort: paymentSort, toggle: togglePaymentSort } = useTableSort<'date' | 'amount' | 'payer'>();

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

  return (
    <div className="workspace-page">
      {/* Header bar with Quick Action */}
      <div className="page-heading">
        <div>
          <h2 className="page-title">
            <span>Transakce a pokladna</span>
          </h2>
          <p className="page-description">
            {periodScope === 'selected'
              ? `V období ${formatPeriod(selectedPeriod)}: ${czechCount(counts.all, 'platba', 'platby', 'plateb')} (${counts.paired} spárováno); celkem k vyřízení: ${counts.pending}`
              : `Celkem ${czechCount(counts.globalTotal, 'platba', 'platby', 'plateb')} v evidenci; k vyřízení ${counts.pending}; spárováno ${counts.globalPaired}`}
          </p>
        </div>
        <button type="button"
          onClick={() => setIsCashModalOpen(true)}
          className="bg-primary hover:bg-primary-hover text-on-solid font-semibold px-3 py-1.5 rounded-control text-xs transition-colors inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Příjem hotovosti</span>
        </button>
      </div>

      {/* Interactive KPI Filter Tiles */}
      <div className="panel overflow-hidden stat-grid" role="group" aria-label="Rychlé filtry transakcí">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          aria-pressed={activeTab === 'all'}
          className={`stat-item text-left transition-colors cursor-pointer ${
            activeTab === 'all' ? 'bg-primary-soft/45' : 'hover:bg-surface-subtle'
          }`}
        >
          <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
            <span>{periodScope === 'all' ? 'Všechny platby' : 'Platby v období'}</span>
            {activeTab === 'all' && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
          </span>
          <div className="text-xl font-semibold text-ink tabular-nums">{counts.all}</div>
          <span className="text-xs text-muted tabular-nums block mt-0.5">{formatCurrency(counts.allAmount)}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'pending' ? 'all' : 'pending')}
          aria-pressed={activeTab === 'pending'}
          className={`stat-item text-left transition-colors cursor-pointer ${
            activeTab === 'pending' ? 'bg-warning-soft/55' : 'hover:bg-surface-subtle'
          }`}
        >
          <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
            <span>K vyřízení</span>
            {activeTab === 'pending' && <span className="w-2 h-2 rounded-full bg-warning-solid shrink-0" />}
          </span>
          <div className={`text-xl font-semibold tabular-nums ${counts.pending > 0 ? 'text-warning' : 'text-ink'}`}>
            {counts.pending}
          </div>
          <span className="text-xs text-muted tabular-nums block mt-0.5">{formatCurrency(counts.pendingAmount)}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'paired' ? 'all' : 'paired')}
          aria-pressed={activeTab === 'paired'}
          className={`stat-item text-left transition-colors cursor-pointer ${
            activeTab === 'paired' ? 'bg-success-soft/55' : 'hover:bg-surface-subtle'
          }`}
        >
          <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
            <span>Spárováno</span>
            {activeTab === 'paired' && <span className="w-2 h-2 rounded-full bg-success-solid shrink-0" />}
          </span>
          <div className="text-xl font-semibold text-success tabular-nums">{counts.paired}</div>
          <span className="text-xs text-muted tabular-nums block mt-0.5">{formatCurrency(counts.pairedAmount)}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'partial' ? 'all' : 'partial')}
          aria-pressed={activeTab === 'partial'}
          className={`stat-item text-left transition-colors cursor-pointer ${
            activeTab === 'partial' ? 'bg-primary-soft/45' : 'hover:bg-surface-subtle'
          }`}
        >
          <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
            <span>Částečně</span>
            {activeTab === 'partial' && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
          </span>
          <div className="text-xl font-semibold text-primary-ink tabular-nums">{counts.partial}</div>
          <span className="text-xs text-muted tabular-nums block mt-0.5">{formatCurrency(counts.partialAmount)}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'cancelled' ? 'all' : 'cancelled')}
          aria-pressed={activeTab === 'cancelled'}
          className={`stat-item text-left transition-colors cursor-pointer ${
            activeTab === 'cancelled' ? 'bg-danger-soft/55' : 'hover:bg-surface-subtle'
          }`}
        >
          <span className="text-xs font-medium text-muted flex items-center justify-between gap-2">
            <span>Stornované platby</span>
            {activeTab === 'cancelled' && <span className="w-2 h-2 rounded-full bg-danger-solid shrink-0" />}
          </span>
          <div className={`text-xl font-semibold tabular-nums ${counts.cancelled > 0 ? 'text-danger' : 'text-ink'}`}>
            {counts.cancelled}
          </div>
          <span className="text-xs text-muted tabular-nums block mt-0.5">{formatCurrency(counts.cancelledAmount)}</span>
        </button>
      </div>

      {/* Main Panel: Unified Filter Toolbar + Table + Pagination */}
      <div className="panel overflow-hidden">
        {/* Compact Unified Filter Toolbar */}
        <div className="p-3 border-b border-rule bg-surface-subtle/40 space-y-2.5">
          {/* Row 1: Period Scope Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-ink-secondary flex items-center gap-1.5">
              {activeTab === 'pending' && <AlertCircle className="h-3.5 w-3.5 shrink-0 text-warning" />}
              <span>
                {activeTab === 'pending'
                  ? 'Otevřené platby k vyřízení (napříč obdobími)'
                  : periodScope === 'selected'
                  ? `Období: ${formatPeriod(selectedPeriod)}`
                  : 'Všechna období'}
              </span>
            </span>
            <div className="inline-flex w-fit items-center rounded-control border border-rule bg-surface-subtle p-0.5">
                <button
                  type="button"
                  onClick={() => setPeriodScope('selected')}
                  disabled={activeTab === 'pending'}
                  aria-pressed={activeTab !== 'pending' && periodScope === 'selected'}
                  className={`rounded-sm px-2.5 py-1 font-semibold transition-colors ${
                    activeTab !== 'pending' && periodScope === 'selected'
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-muted hover:text-ink-secondary disabled:cursor-not-allowed disabled:opacity-50'
                  }`}
                >
                  {formatPeriod(selectedPeriod)}
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodScope('all')}
                  aria-pressed={activeTab === 'pending' || periodScope === 'all'}
                  className={`rounded-sm px-2.5 py-1 font-semibold transition-colors ${
                    activeTab === 'pending' || periodScope === 'all'
                      ? 'bg-contrast text-on-solid shadow-2xs'
                      : 'text-muted hover:text-ink-secondary'
                  }`}
                >
                  Všechna období
                </button>
              </div>
          </div>

          {/* Row 2: Search Input & Payment Method Filter */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {/* 1. Search Input */}
            <div className="relative sm:col-span-2">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-2.5 pointer-events-none" />
              <input
                id="filter-device-search"
                aria-label="Hledat platbu podle účtu, plátce, variabilního symbolu nebo dokladu"
                data-no-dirty
                type="text"
                placeholder="Hledat číslo účtu, název plátce, VS, zprávu, doklad..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full h-8.5 pl-8.5 pr-8 bg-surface border rounded-control focus:bg-surface focus:outline-hidden text-xs transition-colors ${
                  searchTerm
                    ? 'border-primary text-primary-ink font-semibold bg-primary-soft/20'
                    : 'border-rule-strong text-ink focus:border-primary'
                }`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1.5 p-1 text-ink-secondary hover:text-ink hover:bg-surface-hover/60 rounded-full transition-colors"
                  title="Zrušit vyhledávání"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {/* 2. Payment Method filter */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5 pointer-events-none" />
              <select
                aria-label="Způsob úhrady"
                data-no-dirty
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value)}
                className="w-full h-8.5 pl-8 pr-7 bg-surface border border-rule-strong rounded-control focus:bg-surface focus:border-primary focus:outline-hidden text-xs transition-colors cursor-pointer appearance-none text-ink"
              >
                <option value="all">Všechny způsoby úhrady</option>
                <option value="bank">Bankovní převod</option>
                <option value="cash">Hotovost</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-muted absolute right-2.5 top-2.5 pointer-events-none" />
            </div>
          </div>

          {/* Active filter status & reset */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-rule text-xs text-ink-secondary" aria-live="polite">
            <span>Rozsah: {periodScope === 'all' ? 'všechna období' : formatPeriod(selectedPeriod)}; Stav: {activeTab === 'all' ? 'všechny' : activeTab === 'cancelled' ? 'stornované' : activeTab === 'pending' ? 'k vyřízení' : activeTab === 'paired' ? 'spárované' : 'částečné'}; Způsob: {filterMethod === 'all' ? 'všechny' : filterMethod === 'cash' ? 'hotovost' : 'banka'}{searchTerm ? `; Hledání: ${searchTerm}` : ''}</span>
            <button type="button" onClick={()=>{setSearchTerm('');setFilterMethod('all');setActiveTab('all');setPeriodScope('all');}} className="text-primary-ink font-medium hover:underline cursor-pointer">Zrušit všechny filtry</button>
          </div>
        </div>

        <div className="overflow-x-auto">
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
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary text-right min-w-[185px]">Stav & Akce</th>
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
                    <div className="font-medium text-ink-secondary">
                      {periodScope === 'selected'
                        ? `V období ${formatPeriod(selectedPeriod)} nebyly nalezeny žádné platby.`
                        : 'Nebyly nalezeny žádné platby pro zadaná kritéria.'}
                    </div>
                    {periodScope === 'selected' && transactions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPeriodScope('all')}
                        className="mt-2 text-xs font-semibold text-primary-ink hover:text-primary-ink underline cursor-pointer"
                      >
                        Zobrazit všechna období (celkem {transactions.length} plateb)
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
                      onClick={() => {
                        if (tx.status === 'paired' || tx.status === 'partially_allocated') {
                          setSelectedTransactionId(tx.id);
                        } else if (tx.status === 'requires_confirmation' || tx.status === 'unassigned') {
                          setPairingTransaction(tx);
                        }
                      }}
                      tabIndex={tx.status === 'cancelled' ? -1 : 0}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          event.currentTarget.click();
                        }
                      }}
                      className="group cursor-pointer hover:bg-surface-subtle/80 transition-colors border-b border-rule"
                    >
                      {/* Datum */}
                      <td className="py-2.5 px-3.5 align-middle text-xs text-ink-secondary tabular-nums whitespace-nowrap w-[95px]">
                        {new Date(tx.date).toLocaleDateString('cs-CZ')}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-2.5 px-3.5 align-middle text-xs whitespace-nowrap w-[85px]">
                        {isCash ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded border border-rule bg-surface-raised text-xs font-medium text-ink-secondary">
                            PPD (Hotovost)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded border border-rule bg-surface-raised text-xs font-medium text-ink-secondary">
                            Převod
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className={`py-2.5 px-3.5 align-middle text-right text-sm tabular-nums whitespace-nowrap w-[110px] ${tx.status !== 'cancelled' && tx.amount >= 0 ? 'font-semibold text-success' : 'font-semibold text-danger'}`}>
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
                        {tx.vs || <span className="text-muted font-normal font-sans">Neuvedeno</span>}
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
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedNoteId(isExpanded ? null : tx.id);
                                  }}
                                  className="flex items-center gap-1 text-left w-full group cursor-pointer text-ink-secondary hover:text-ink"
                                  title={isExpanded ? 'Sbalit' : 'Zobrazit celý text'}
                                >
                                  <ChevronRight
                                    className={`w-3 h-3 shrink-0 text-muted group-hover:text-ink-secondary transition-transform motion-reduce:transition-none ${isExpanded ? 'rotate-90' : ''}`}
                                  />
                                  <span className={isExpanded ? 'font-medium text-xs text-primary-ink' : 'truncate'}>
                                    {isExpanded ? 'Sbalit text zprávy' : `${displayNote.slice(0, NOTE_THRESHOLD)}…`}
                                  </span>
                                </button>
                                {isExpanded && (
                                  <div className="p-2 bg-surface-subtle border border-rule rounded text-xs text-ink break-words whitespace-pre-wrap font-sans leading-relaxed">
                                    {displayNote}
                                  </div>
                                )}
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
                                  <span className="text-xs text-muted">{dev?.code || dev?.name} {sch && `(${formatPeriod(sch.period)})`}</span>
                                </div>
                              );
                            })}
                          </div>
                        ) : tx.status === 'requires_confirmation' ? (
                          (() => {
                            const evalResult = { topCandidate: tx.matchSuggestion };
                            const topCand = evalResult.topCandidate;
                            const cust = topCand ? customers.find((c) => c.id === topCand.customerId) : null;
                            const targetName = cust?.name || tx.counterAccountName || 'Doporučený klient';
                            return (
                                <div className="flex flex-col">
                                  <span className="font-medium text-ink text-xs truncate">{targetName}</span>
                                  <span className="text-xs text-muted">Návrh k potvrzení</span>
                                </div>
                            );
                          })()
                        ) : (
                          <span className="text-muted text-xs">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav & Akce */}
                      <td className="py-2.5 px-3 align-middle whitespace-nowrap text-right min-w-[185px]">
                        <div className="flex items-center justify-end gap-2">
                          <StatusBadge type="transaction" status={tx.status} />

                          {tx.status === 'requires_confirmation' && (
                            <button type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPairingTransaction(tx);
                              }}
                              className="bg-contrast hover:bg-contrast text-on-solid rounded-lg px-2.5 py-1 text-xs font-medium shadow-xs transition-colors"
                            >
                              Zkontrolovat a spárovat
                            </button>
                          )}
                          {(tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                            <button type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPairingTransaction(tx);
                              }}
                              className="bg-surface hover:bg-surface-subtle text-ink-secondary border border-rule-strong rounded-lg px-2.5 py-1 text-xs font-medium shadow-xs transition-colors"
                            >
                              Přiřadit
                            </button>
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
