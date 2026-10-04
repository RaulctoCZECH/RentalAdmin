import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  CreditCard,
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

type PaymentsTab = 'all' | 'pending' | 'paired' | 'partial';
type PeriodScope = 'selected' | 'all';

function getInitialTab(): PaymentsTab {
  const storedTab = sessionStorage.getItem('paymentsTab');
  sessionStorage.removeItem('paymentsTab');
  return storedTab === 'pending' || storedTab === 'paired' || storedTab === 'partial'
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

  // Auto-switch to 'pending' tab on first load when there are items requiring attention,
  // and the user hasn't explicitly navigated to a specific tab via sessionStorage.
  useEffect(() => {
    if (activeTab !== 'all') return; // respect explicit navigation
    const pendingCount = transactions.filter(
      (t) => t.status === 'requires_confirmation' || t.status === 'unassigned'
    ).length;
    if (pendingCount > 0) {
      setActiveTab('pending');
    }
  // Run only once after initial data load (transactions stabilises from empty → populated)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions.length > 0]);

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
    const pendingTotal = transactions.filter((transaction) => (
      transaction.status === 'requires_confirmation' || transaction.status === 'unassigned'
    )).length;
    const globalPairedTotal = transactions.filter((transaction) => transaction.status === 'paired').length;
    const periodPairedTotal = periodTransactions.filter((transaction) => transaction.status === 'paired').length;
    const periodAllTotal = periodTransactions.length;

    return {
      all: periodScope === 'all' ? transactions.length : periodAllTotal,
      pending: pendingTotal,
      paired: periodScope === 'all' ? globalPairedTotal : periodPairedTotal,
      partial: periodScope === 'all'
        ? transactions.filter((transaction) => transaction.status === 'partially_allocated').length
        : periodTransactions.filter((transaction) => transaction.status === 'partially_allocated').length,
      globalTotal: transactions.length,
      globalPaired: globalPairedTotal,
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

      // Search term (counterAccount, counterAccountName, vs, message, receiptNumber)
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchesAccount = t.counterAccount.toLowerCase().includes(q);
        const matchesName = t.counterAccountName && t.counterAccountName.toLowerCase().includes(q);
        const matchesVs = t.vs && t.vs.includes(q);
        const matchesMsg = [t.clientNote, t.message, t.systemNote, t.pairingReason]
          .some((note) => note?.toLowerCase().includes(q));
        const matchesReceipt = t.receiptNumber && t.receiptNumber.toLowerCase().includes(q);
        if (!matchesAccount && !matchesName && !matchesVs && !matchesMsg && !matchesReceipt) return false;
      }

      return true;
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, periodTransactions, filterMethod, activeTab, searchTerm]);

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
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
      {/* Header bar with Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-primary" />
            <span>Transakce & Pokladna</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {periodScope === 'selected'
              ? `V období ${formatPeriod(selectedPeriod)}: ${counts.all} ${counts.all === 1 ? 'platba' : counts.all < 5 ? 'platby' : 'plateb'} (${counts.paired} spárováno) • Celkem k vyřízení: ${counts.pending}`
              : `Celkem evidováno ${counts.globalTotal} plateb • K vyřízení ${counts.pending} • Spárováno ${counts.globalPaired}`}
          </p>
        </div>
        <button
          onClick={() => setIsCashModalOpen(true)}
          className="bg-slate-900 hover:bg-slate-800 text-white font-medium px-4 py-2 rounded-xl text-sm shadow-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Příjem hotovosti</span>
        </button>
      </div>

      {/* Quick Tabs */}
      <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-xl border border-slate-200/60">
        <button
          onClick={() => setActiveTab('all')}
          aria-pressed={activeTab === 'all'}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'all'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>{periodScope === 'all' ? `Všechny platby (${counts.all})` : `Platby v období (${counts.all})`}</span>
        </button>
        <button
          onClick={() => setActiveTab('pending')}
          aria-pressed={activeTab === 'pending'}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'pending'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          <span>K vyřízení ({counts.pending})</span>
        </button>
        <button
          onClick={() => setActiveTab('paired')}
          aria-pressed={activeTab === 'paired'}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'paired'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Spárováno ({counts.paired})</span>
        </button>
        <button
          onClick={() => setActiveTab('partial')}
          aria-pressed={activeTab === 'partial'}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'partial'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Částečně ({counts.partial})</span>
        </button>
      </div>

      {/* Filters Bar - 3 Elements */}
      <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {/* 1. Search Input */}
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-slate-600 absolute left-3 top-3 pointer-events-none" />
            <input
              id="filter-device-search"
              type="text"
              placeholder="Hledat číslo účtu, název plátce, VS, zprávu, doklad..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`w-full h-10 pl-9 pr-8 bg-slate-50 border rounded-lg focus:bg-white focus:outline-hidden text-xs transition-colors ${
                searchTerm
                  ? 'border-blue-500 text-blue-900 font-semibold bg-blue-50/20'
                  : 'border-slate-200 text-slate-800 focus:border-blue-500'
              }`}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2.5 p-1 text-slate-600 hover:text-slate-700 hover:bg-slate-200/60 rounded-full transition-colors"
                title="Zrušit vyhledávání"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {/* 2. Payment Method filter */}
          <div className="relative">
            <div className="relative">
              <Filter className="w-4 h-4 text-slate-600 absolute left-3 top-3 pointer-events-none" />
              <select
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value)}
                className="w-full h-10 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-blue-500 focus:outline-hidden text-xs transition-colors cursor-pointer appearance-none text-slate-800"
              >
                <option value="all">Všechny způsoby úhrady</option>
                <option value="bank">Bankovní převod</option>
                <option value="cash">Hotovost</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-600 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* Period scope is local to payments. Pending items always remain global. */}
      <div className={`flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
        activeTab === 'pending'
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-slate-200 bg-white text-slate-600'
      }`}>
        <div className="flex items-center gap-2">
          {activeTab === 'pending' && <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />}
          <span>
            {activeTab === 'pending'
              ? 'Otevřené platby k vyřízení jsou vždy zobrazené napříč všemi obdobími.'
              : periodScope === 'selected'
              ? `Zobrazeno období: ${formatPeriod(selectedPeriod)} (počty a záznamy odpovídají vybranému měsíci)`
              : 'Zobrazena celá historie plateb (všechna období)'}
          </span>
        </div>
        <div className="inline-flex w-fit items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setPeriodScope('selected')}
            disabled={activeTab === 'pending'}
            aria-pressed={activeTab !== 'pending' && periodScope === 'selected'}
            className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
              activeTab !== 'pending' && periodScope === 'selected'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50'
            }`}
          >
            {formatPeriod(selectedPeriod)}
          </button>
          <button
            type="button"
            onClick={() => setPeriodScope('all')}
            aria-pressed={activeTab === 'pending' || periodScope === 'all'}
            className={`rounded-md px-3 py-1.5 font-semibold transition-colors ${
              activeTab === 'pending' || periodScope === 'all'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Všechna období
          </button>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50/70 border-b border-slate-200">
              <tr>
                <SortableHeader label="Datum" active={paymentSort?.key === 'date'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('date')} paddingClassName="px-3 py-2" className="text-xs font-semibold uppercase tracking-wider text-slate-500" />
                <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Typ</th>
                <SortableHeader label="Částka" active={paymentSort?.key === 'amount'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('amount')} align="right" paddingClassName="px-3 py-2" className="text-xs font-semibold uppercase tracking-wider text-slate-500" />
                <SortableHeader label="Plátce / Protiúčet" active={paymentSort?.key === 'payer'} direction={paymentSort?.direction ?? 'asc'} onClick={() => togglePaymentSort('payer')} paddingClassName="px-3 py-2" className="text-xs font-semibold uppercase tracking-wider text-slate-500" />
                <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">VS</th>
                <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Poznámka / Zpráva</th>
                <th className="px-2.5 py-2 text-xs font-semibold uppercase tracking-wider text-slate-600">Přiřazeno k</th>
                <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-600 text-right min-w-[185px]">Stav & Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-12" /></td>
                    <td className="py-2.5 px-3 align-middle text-right"><Skeleton className="h-4 w-16 ml-auto" /></td>
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-32" /></td>
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-24" /></td>
                    <td className="py-2.5 px-3 align-middle"><Skeleton className="h-4 w-32" /></td>
                    <td className="py-2.5 px-3 align-middle text-right"><Skeleton className="h-5 w-20 rounded-full ml-auto" /></td>
                  </tr>
                ))
              ) : filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-600 font-sans">
                    <div className="font-medium text-slate-700">
                      {periodScope === 'selected'
                        ? `V období ${formatPeriod(selectedPeriod)} nebyly nalezeny žádné platby.`
                        : 'Nebyly nalezeny žádné platby pro zadaná kritéria.'}
                    </div>
                    {periodScope === 'selected' && transactions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPeriodScope('all')}
                        className="mt-2 text-xs font-semibold text-blue-600 hover:text-blue-800 underline cursor-pointer"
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
                      className="group cursor-pointer hover:bg-slate-50/80 transition-colors border-b border-slate-100"
                    >
                      {/* Datum */}
                      <td className="py-2.5 px-2.5 align-middle text-xs text-gray-700 whitespace-nowrap w-[90px]">
                        {new Date(tx.date).toLocaleDateString('cs-CZ')}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-2.5 px-2.5 align-middle text-xs whitespace-nowrap w-[80px]">
                        {isCash ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-xs font-semibold text-slate-600">
                            PPD (Hotovost)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-xs uppercase font-semibold text-slate-600">
                            PŘEVOD
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className={`py-2.5 px-2.5 align-middle text-right text-xs tabular-nums whitespace-nowrap w-[100px] ${tx.amount >= 0 ? 'font-mono font-bold text-emerald-700' : 'font-mono font-bold text-rose-700'}`}>
                        {formatCurrency(tx.amount)}
                      </td>
                      {/* Plátce & Doklad */}
                      <td className="py-2.5 px-2.5 align-middle text-xs max-w-[150px]">
                        <div className="font-mono font-medium text-gray-700 text-xs truncate">
                          {!isCash && tx.counterAccount ? tx.counterAccount : 'PPD (Hotovost)'}
                        </div>
                        {tx.counterAccountName && (
                          <div className="text-xs text-slate-500 mt-0.5 truncate" title={tx.counterAccountName}>
                            {tx.counterAccountName}
                          </div>
                        )}
                      </td>
                      {/* VS */}
                      <td className="py-2.5 px-2.5 align-middle font-mono font-medium text-gray-700 text-xs w-[85px]">
                        {tx.vs || <span className="text-slate-400 font-normal font-sans">—</span>}
                      </td>
                      {/* Zpráva — kliknutím rozbalit celý text bez duplikace */}
                      {(() => {
                        const NOTE_THRESHOLD = 45;
                        const isLong = displayNote.length > NOTE_THRESHOLD && displayNote !== '—';
                        const isExpanded = expandedNoteId === tx.id;
                        return (
                          <td
                            className="py-2.5 px-2.5 align-middle text-gray-700 text-xs max-w-[170px]"
                          >
                            {isLong ? (
                              <div className="space-y-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedNoteId(isExpanded ? null : tx.id);
                                  }}
                                  className="flex items-center gap-1 text-left w-full group cursor-pointer text-slate-700 hover:text-slate-900"
                                  title={isExpanded ? 'Sbalit' : 'Zobrazit celý text'}
                                >
                                  <ChevronRight
                                    className={`w-3 h-3 shrink-0 text-slate-400 group-hover:text-slate-600 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                                  />
                                  <span className={isExpanded ? 'font-medium text-[11px] text-blue-700' : 'truncate'}>
                                    {isExpanded ? 'Sbalit text zprávy' : `${displayNote.slice(0, NOTE_THRESHOLD)}…`}
                                  </span>
                                </button>
                                {isExpanded && (
                                  <div className="p-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800 break-words whitespace-pre-wrap font-sans leading-relaxed">
                                    {displayNote}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="truncate block max-w-[160px] text-slate-700" title={displayNote}>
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
                                  <span className="font-medium text-slate-800 text-xs truncate">{cust?.name}</span>
                                  <span className="text-xs text-slate-500">{dev?.code || dev?.name} {sch && `(${formatPeriod(sch.period)})`}</span>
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
                                  <span className="font-medium text-slate-800 text-xs truncate">{targetName}</span>
                                  <span className="text-xs text-slate-500">Návrh k potvrzení</span>
                                </div>
                            );
                          })()
                        ) : (
                          <span className="text-slate-400 text-xs">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav & Akce */}
                      <td className="py-2.5 px-3 align-middle whitespace-nowrap text-right min-w-[185px]">
                        <div className="flex items-center justify-end gap-2">
                          {tx.status === 'cancelled' && (
                            <span className="bg-slate-100 text-slate-600 border border-slate-300 px-2 py-0.5 rounded-full text-xs font-medium">
                              Stornováno
                            </span>
                          )}
                          {tx.status === 'paired' && (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full text-xs font-medium">
                              Spárováno
                            </span>
                          )}
                          {tx.status === 'requires_confirmation' && (
                            <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-xs font-medium">
                              K potvrzení
                            </span>
                          )}
                          {(tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                            <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full text-xs font-medium">
                              Nepřiřazeno
                            </span>
                          )}
                          {tx.status === 'cancelled' && (
                            <span className="bg-slate-100 text-slate-500 border border-slate-300 px-2 py-0.5 rounded-full text-xs font-medium uppercase tracking-wider">
                              Stornováno
                            </span>
                          )}

                          {tx.status === 'requires_confirmation' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setPairingTransaction(tx);
                              }}
                              className="bg-slate-900 hover:bg-slate-800 text-white rounded-lg px-2.5 py-1 text-xs font-medium shadow-xs transition-all"
                            >
                              Zkontrolovat a spárovat
                            </button>
                          )}
                          {(tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setPairingTransaction(tx);
                              }}
                              className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-medium shadow-xs transition-all"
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
