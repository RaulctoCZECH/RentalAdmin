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
  ChevronDown
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { evaluateTransactionPairing } from '../../utils/pairingEngine';

export const PaymentsView: React.FC = () => {
  const {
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
          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium shadow-sm transition-colors rounded-sm text-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Příjem hotovosti</span>
        </button>
      </div>

      {/* Quick Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-t-sm transition-colors border-b-2 ${
            activeTab === 'all'
              ? 'border-blue-600 text-blue-700 bg-white font-bold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>Všechny platby ({transactions.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('pending')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-t-sm transition-colors border-b-2 ${
            activeTab === 'pending'
              ? 'border-blue-600 text-blue-700 bg-white font-bold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
          <span>K vyřízení ({requiresConfirmCount + unassignedCount})</span>
        </button>
        <button
          onClick={() => setActiveTab('paired')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-t-sm transition-colors border-b-2 ${
            activeTab === 'paired'
              ? 'border-blue-600 text-blue-700 bg-white font-bold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          <span>Spárováno ({matchedCount})</span>
        </button>
        <button
          onClick={() => setActiveTab('partial')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-t-sm transition-colors border-b-2 ${
            activeTab === 'partial'
              ? 'border-blue-600 text-blue-700 bg-white font-bold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-amber-500" />
          <span>Částečně ({partialCount})</span>
        </button>
      </div>

      {/* Filters Bar - 3 Elements */}
      <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {/* 1. Search Input */}
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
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
                className="absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-full transition-colors"
                title="Zrušit vyhledávání"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {/* 2. Payment Method filter */}
          <div className="relative">
            <div className="relative">
              <Filter className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              <select
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value)}
                className="w-full h-10 pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-blue-500 focus:outline-hidden text-xs transition-colors cursor-pointer appearance-none text-slate-800"
              >
                <option value="all">Všechny způsoby úhrady</option>
                <option value="bank">Bankovní převod</option>
                <option value="cash">Hotovost</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white rounded-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 sticky top-0 z-10 select-none">
              <tr>
                <th className="py-2.5 px-3">Datum</th>
                <th className="py-2.5 px-3">Typ</th>
                <th className="py-2.5 px-3 text-right">Částka</th>
                <th className="py-2.5 px-3">Plátce / Protiúčet</th>
                <th className="py-2.5 px-3">VS</th>
                <th className="py-2.5 px-3">Zpráva</th>
                <th className="py-2.5 px-3">Přiřazeno k</th>
                <th className="py-2.5 px-3">Stav</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredTransactions.length === 0 ? (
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
                      className="hover:bg-slate-50 cursor-pointer transition-colors group"
                    >
                      {/* Datum */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {formatDate(tx.date)}
                      </td>
                      {/* Typ úhrady */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isCash ? (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded-xs font-medium text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200/60 font-mono">
                            HOTOVOST
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded-xs font-medium text-[10px] bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                            PŘEVOD
                          </span>
                        )}
                      </td>
                      {/* Částka */}
                      <td className="py-2.5 px-3 text-right font-semibold whitespace-nowrap text-slate-900">
                        {formatCurrency(tx.amount)}
                      </td>
                      {/* Plátce & Doklad */}
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 leading-tight">{tx.counterAccountName || 'Neznámý'}</div>
                        <div className="flex flex-col gap-0.5 mt-1">
                          {!isCash && tx.counterAccount && (
                            <span className="text-[11px] text-slate-500">{tx.counterAccount}</span>
                          )}
                          {tx.status === 'paired' && (
                            isCash ? (
                              <span className="font-medium text-emerald-600 text-xs">
                                Pokladní doklad {tx.receiptNumber || tx.id}
                              </span>
                            ) : (
                              <span className="font-medium text-blue-600 text-xs">
                                Potvrzení transakce {tx.id}
                              </span>
                            )
                          )}
                        </div>
                      </td>
                      {/* VS */}
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono">
                        {tx.vs || <span className="text-slate-400 font-normal italic font-sans">—</span>}
                      </td>
                      {/* Zpráva */}
                      <td className="py-2.5 px-3 italic text-slate-500 max-w-xs truncate text-[11px]">
                        {isCash && (tx.allocations || [])[0]?.note ? (tx.allocations || [])[0].note : (tx.message || '—')}
                      </td>
                      {/* Přiřazeno k */}
                      <td className="py-2.5 px-3">
                        {(tx.allocations || []).length > 0 ? (
                          <div className="space-y-1">
                            {(tx.allocations || []).filter(Boolean).map((alloc) => {
                              const cust = customers.find((c) => c.id === alloc.customerId);
                              const dev = devices.find((d) => d.id === alloc.deviceId);
                              const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
                              return (
                                <div key={alloc.id} className="text-[11px] text-slate-700 leading-tight flex flex-col">
                                  <span className="font-semibold text-slate-900">{cust?.name}</span>
                                  <span className="text-slate-500">{dev?.code || dev?.name} {sch && `(${formatPeriod(sch.period)})`}</span>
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
                              <span className="inline-flex flex-col gap-0.5 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200/80 px-2 py-1 rounded-sm">
                                <span className="uppercase text-[9px] text-amber-600">Návrh:</span>
                                <span className="font-semibold truncate max-w-[160px] text-amber-900 text-[11px]">{targetName}</span>
                              </span>
                            );
                          })()
                        ) : (
                          <span className="text-rose-600 font-medium text-[11px] italic">Nepřiřazeno</span>
                        )}
                      </td>
                      {/* Stav */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <StatusBadge type="transaction" status={tx.status} size="sm" />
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
