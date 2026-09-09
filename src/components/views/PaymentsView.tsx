import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Filter,
  Link,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Clock,
  ExternalLink,
  Banknote,
  Building,
  CreditCard,
  Plus,
  X,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { evaluateTransactionPairing } from '../../utils/pairingEngine';
import { Skeleton } from '../ui/Skeleton';

export const PaymentsView: React.FC = () => {
  const {
    isLoading,
    transactions,
    customers,
    devices,
    schedules,
    formatCurrency,
    formatDate,
    formatPeriod,
    setSelectedTransactionId,
    setPairingTransaction,
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'paired' | 'partial'>(() => { const s = sessionStorage.getItem('paymentsTab'); if (s) { sessionStorage.removeItem('paymentsTab'); return s as any; } return 'all'; });
  const [filterMethod, setFilterMethod] = useState<string>('all'); // 'all' | 'bank' | 'cash'

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Reset pagination to page 1 on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterMethod, activeTab, searchTerm]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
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
        const matchesMsg = t.message && t.message.toLowerCase().includes(q);
        const matchesReceipt = t.receiptNumber && t.receiptNumber.toLowerCase().includes(q);
        if (!matchesAccount && !matchesName && !matchesVs && !matchesMsg && !matchesReceipt) return false;
      }

      return true;
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, filterMethod, activeTab, searchTerm]);

  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTransactions.slice(start, start + pageSize);
  }, [filteredTransactions, currentPage, pageSize]);

  // Financial sums
  const totalAmount = filteredTransactions.reduce((sum, t) => sum + t.amount, 0);
  const matchedCount = filteredTransactions.filter((t) => t.status === 'paired').length;
  const requiresConfirmCount = filteredTransactions.filter((t) => t.status === 'requires_confirmation').length;
  const unassignedCount = filteredTransactions.filter((t) => t.status === 'unassigned').length;
  const partialCount = filteredTransactions.filter((t) => t.status === 'partially_allocated').length;
  const cashCount = transactions.filter((t) => t.paymentType === 'cash').length;

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
      {/* Header bar with Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-600" />
            <span>Transakce & Pokladna</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Celkem evidováno {transactions.length} plateb • K vyřízení {requiresConfirmCount + unassignedCount} • Spárováno {matchedCount}
          </p>
        </div>
        <button
          onClick={() => setIsCashModalOpen(true)}
          className="bg-slate-900 hover:bg-slate-800 text-white font-medium px-4 py-2 rounded-xl text-sm shadow-xs transition-colors inline-flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>Příjem hotovosti</span>
        </button>
      </div>

      {/* Quick Tabs */}
      <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-xl border border-slate-200/60">
        <button
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'all'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>Všechny platby ({transactions.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('pending')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'pending'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          <span>K vyřízení ({requiresConfirmCount + unassignedCount})</span>
        </button>
        <button
          onClick={() => setActiveTab('paired')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'paired'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Spárováno ({matchedCount})</span>
        </button>
        <button
          onClick={() => setActiveTab('partial')}
          className={`flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'partial'
              ? 'bg-slate-900 text-white font-medium rounded-lg px-3 py-1.5 text-xs shadow-xs transition-all'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50 rounded-lg px-3 py-1.5 text-xs font-medium transition-all'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Částečně ({partialCount})</span>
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

      {/* Main Table */}
      <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50/70 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Datum</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Typ</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Částka</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Plátce / Protiúčet</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">VS</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Zpráva</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Přiřazeno k</th>
                <th className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Stav & Akce</th>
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
                  <td colSpan={8} className="py-8 text-center text-slate-500 font-sans">
                    Nebyly nalezeny žádné platby pro zadaná kritéria.
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => {
                  const isCash = tx.paymentType === 'cash';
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
                      <td className="py-2.5 px-3 align-middle text-xs text-slate-700 whitespace-nowrap">
                        {new Date(tx.date).toLocaleDateString('cs-CZ')}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-2.5 px-3 align-middle text-xs">
                        {isCash ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-[10px] uppercase font-semibold text-slate-500">
                            HOTOVOST
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 text-[10px] uppercase font-semibold text-slate-500">
                            PŘEVOD
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className="py-2.5 px-3 align-middle text-right font-bold text-slate-900 text-xs tabular-nums whitespace-nowrap">
                        {formatCurrency(tx.amount)}
                      </td>
                      {/* Plátce & Doklad */}
                      <td className="py-2.5 px-3 align-middle text-xs">
                        <div className="font-semibold text-slate-900 text-xs truncate max-w-[180px]">
                          {tx.counterAccountName || 'Neznámý'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {!isCash && tx.counterAccount ? tx.counterAccount : 'Hotovostní transakce'}
                        </div>
                      </td>
                      {/* VS */}
                      <td className="py-2.5 px-3 align-middle font-mono font-medium text-slate-800 text-xs">
                        {tx.vs || <span className="text-slate-400 font-normal font-sans">—</span>}
                      </td>
                      {/* Zpráva */}
                      <td className="py-2.5 px-3 align-middle text-slate-500 text-xs truncate max-w-[220px]" title={isCash && (tx.allocations || [])[0]?.note ? (tx.allocations || [])[0].note : (tx.message || '')}>
                        {isCash && (tx.allocations || [])[0]?.note ? (tx.allocations || [])[0].note : (tx.message || '—')}
                      </td>
                      {/* Přiřazeno k */}
                      <td className="py-2.5 px-3 align-middle">
                        {(tx.allocations || []).length > 0 ? (
                          <div className="space-y-0.5">
                            {(tx.allocations || []).filter(Boolean).map((alloc) => {
                              const cust = customers.find((c) => c.id === alloc.customerId);
                              const dev = devices.find((d) => d.id === alloc.deviceId);
                              const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                              return (
                                <div key={alloc.id} className="flex flex-col">
                                  <span className="font-medium text-slate-800 text-xs truncate max-w-[160px]">{cust?.name}</span>
                                  <span className="text-[11px] text-slate-400">{dev?.code || dev?.name} {sch && `(${formatPeriod(sch.period)})`}</span>
                                </div>
                              );
                            })}
                          </div>
                        ) : tx.status === 'requires_confirmation' ? (
                          (() => {
                            const evalResult = evaluateTransactionPairing(tx, customers, devices, schedules);
                            const topCand = evalResult.topCandidate;
                            const cust = topCand ? customers.find((c) => c.id === topCand.customerId) : null;
                            const targetName = cust?.name || tx.counterAccountName || 'Doporučený klient';
                            return (
                                <div className="flex flex-col">
                                  <span className="font-medium text-slate-800 text-xs truncate max-w-[160px]">{targetName}</span>
                                  <span className="text-[11px] text-slate-400">Návrh k potvrzení</span>
                                </div>
                            );
                          })()
                        ) : (
                          <span className="text-slate-400 text-xs">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav & Akce */}
                      <td className="py-2.5 px-3 align-middle whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-2">
                          {tx.status === 'paired' && (
                            <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full text-[11px] font-medium">
                              Spárováno
                            </span>
                          )}
                          {tx.status === 'requires_confirmation' && (
                            <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full text-[11px] font-medium">
                              K potvrzení
                            </span>
                          )}
                          {(tx.status === 'unassigned' || tx.status === 'partially_allocated') && (
                            <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full text-[11px] font-medium">
                              Nepřiřazeno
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
