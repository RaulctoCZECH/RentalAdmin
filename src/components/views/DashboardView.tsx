import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  Link,
  Filter,
  ArrowRight,
  Phone,
  ListFilter
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { evaluateTransactionPairing } from '../../utils/pairingEngine';

export const DashboardView: React.FC = () => {
  const {
    selectedPeriod,
    getPeriodSummary,
    schedules,
    transactions,
    customers,
    devices,
    formatCurrency,
    formatDate,
    formatPeriod,
    setSelectedScheduleId,
    setSelectedTransactionId,
    setPairingTransaction,
  } = useApp();

  const [filterActionStatus, setFilterActionStatus] = useState<'all' | 'unpaid' | 'overdue' | 'partially_paid' | 'paid'>('all');

  // Pagination states for schedules
  const [pageActionable, setPageActionable] = useState(1);
  const [pageSizeActionable, setPageSizeActionable] = useState(10);

  // Pagination states for unassigned transactions
  const [pageUnassigned, setPageUnassigned] = useState(1);
  const [pageSizeUnassigned, setPageSizeUnassigned] = useState(10);

  // Reset pagination when filters change
  useEffect(() => {
    setPageActionable(1);
  }, [selectedPeriod, filterActionStatus]);

  useEffect(() => {
    setPageUnassigned(1);
  }, [transactions.length]);

  const summary = getPeriodSummary(selectedPeriod);

  const getScheduleEffectiveStatus = (s: typeof schedules[0]) => {
    if (s.remainingAmount <= 0 || s.paidAmount >= s.scheduledAmount) {
      return s.isPrepaid || s.status === 'prepaid' ? 'prepaid' : 'paid';
    }
    const today = new Date().toLocaleDateString('en-CA');
    const isOverdue = s.dueDate < today;

    if (s.paidAmount > 0) {
      return isOverdue ? 'overdue' : 'partially_paid';
    }

    return isOverdue ? 'overdue' : 'unpaid';
  };

  // All schedules relevant for selectedPeriod + overdue carry-overs from past
  const allPeriodSchedules = useMemo(() => {
    return schedules.filter((s) => {
      const effStatus = getScheduleEffectiveStatus(s);
      const isCurrent = s.period === selectedPeriod;
      const isPastOverdue = s.period < selectedPeriod && (effStatus === 'overdue' || s.remainingAmount > 0);
      return isCurrent || isPastOverdue;
    });
  }, [schedules, selectedPeriod]);

  // Dynamic counts for filter badges
  const scheduleCounts = useMemo(() => {
    let overdue = 0;
    let partially_paid = 0;
    let unpaid = 0;
    let paid = 0;

    allPeriodSchedules.forEach((s) => {
      const eff = getScheduleEffectiveStatus(s);
      if (eff === 'overdue') overdue++;
      else if (eff === 'partially_paid') partially_paid++;
      else if (eff === 'unpaid') unpaid++;
      else if (eff === 'paid' || eff === 'prepaid') paid++;
    });

    return {
      all: allPeriodSchedules.length,
      overdue,
      partially_paid,
      unpaid,
      paid,
    };
  }, [allPeriodSchedules]);

  // Displayed schedules according to selected filter
  const displayedSchedules = useMemo(() => {
    return allPeriodSchedules
      .filter((s) => {
        if (filterActionStatus === 'all') return true;
        const effStatus = getScheduleEffectiveStatus(s);
        if (filterActionStatus === 'paid') {
          return effStatus === 'paid' || effStatus === 'prepaid';
        }
        return effStatus === filterActionStatus;
      })
      .sort((a, b) => {
        const effA = getScheduleEffectiveStatus(a);
        const effB = getScheduleEffectiveStatus(b);
        const priority = (st: string) => {
          if (st === 'overdue') return 1;
          if (st === 'partially_paid') return 2;
          if (st === 'unpaid') return 3;
          return 4;
        };
        if (priority(effA) !== priority(effB)) {
          return priority(effA) - priority(effB);
        }
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [allPeriodSchedules, filterActionStatus]);

  const paginatedActionableSchedules = useMemo(() => {
    const start = (pageActionable - 1) * pageSizeActionable;
    return displayedSchedules.slice(start, start + pageSizeActionable);
  }, [displayedSchedules, pageActionable, pageSizeActionable]);

  // Unassigned & Confirmation-Required bank transactions
  const unassignedTransactions = useMemo(() => {
    return transactions
      .filter((t) => t.status === 'requires_confirmation' || t.status === 'unassigned' || t.status === 'partially_allocated')
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions]);

  const paginatedUnassignedTransactions = useMemo(() => {
    const start = (pageUnassigned - 1) * pageSizeUnassigned;
    return unassignedTransactions.slice(start, start + pageSizeUnassigned);
  }, [unassignedTransactions, pageUnassigned, pageSizeUnassigned]);

  return (
    <div className="p-5 space-y-4 max-w-7xl mx-auto">
      {/* Compact Top Header & Stat Bar */}
      <div className="bg-white border border-slate-200 rounded-md shadow-2xs overflow-hidden">
        {/* Header Strip */}
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-900">
              Období: {formatPeriod(selectedPeriod)}
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-[11px] text-slate-500 font-mono">
              {summary.totalSchedules} aktivních smluv
            </span>
          </div>
        </div>

        {/* Compact Stat Bar (5 metrics with fine vertical dividers) */}
        <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Celkem předpisů */}
          <div className="p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Celkem předpisů
            </div>
            <div className="text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
              {summary.totalSchedules}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              pronajatých zařízení
            </div>
          </div>

          {/* Předepsaná částka */}
          <div className="p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Předepsaná částka
            </div>
            <div className="text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums truncate">
              {formatCurrency(summary.scheduledAmount)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              očekávaný nájem
            </div>
          </div>

          {/* Zaplaceno */}
          <div className="p-3 bg-emerald-50/20">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
              Zaplaceno
            </div>
            <div className="text-base font-bold font-mono text-emerald-700 mt-0.5 tabular-nums truncate">
              {formatCurrency(summary.paidAmount)}
            </div>
            <div className="text-[10px] text-emerald-600/80 mt-0.5">
              {summary.paidCount} plně uhrazeno
            </div>
          </div>

          {/* Nezaplaceno v termínu */}
          <div className="p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Nezaplaceno
            </div>
            <div className="text-base font-bold font-mono text-slate-800 mt-0.5 tabular-nums truncate">
              {formatCurrency(summary.remainingAmount - summary.overdueAmount)}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {summary.unpaidCount + summary.partialCount} v termínu splatnosti
            </div>
          </div>

          {/* Po splatnosti */}
          <div className={`p-3 ${summary.overdueCount > 0 ? 'bg-rose-50/30' : ''}`}>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">
              Po splatnosti
            </div>
            <div className="text-base font-bold font-mono text-rose-700 mt-0.5 tabular-nums truncate">
              {formatCurrency(summary.overdueAmount)}
            </div>
            <div className="text-[10px] text-rose-600/90 font-medium mt-0.5">
              {summary.overdueCount} předpisů k urgenci
            </div>
          </div>
        </div>
      </div>

      {/* Main Section: TABULKA „Předpisy nájemného“ */}
      <div className="bg-white rounded-md border border-slate-200 shadow-2xs overflow-hidden">
        {/* Section Header with Quick Filters */}
        <div className="px-3.5 py-2 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold text-slate-900">
              Předpisy nájemného
            </h2>
            <span className="px-1.5 py-0.2 rounded-sm bg-slate-200 text-slate-700 text-[10px] font-mono font-semibold">
              {displayedSchedules.length}
            </span>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <span className="text-[11px] text-slate-500 hidden sm:inline">
              Kompletní evidence platebních předpisů a stavu jejich úhrad
            </span>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <button
              onClick={() => setFilterActionStatus('all')}
              className={`px-2 py-0.5 rounded-sm transition-colors font-medium ${
                filterActionStatus === 'all'
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              Vše ({scheduleCounts.all})
            </button>
            <button
              onClick={() => setFilterActionStatus('overdue')}
              className={`px-2 py-0.5 rounded-sm transition-colors font-medium ${
                filterActionStatus === 'overdue'
                  ? 'bg-rose-700 text-white font-semibold'
                  : 'text-rose-700 hover:bg-rose-50'
              }`}
            >
              Po splatnosti ({scheduleCounts.overdue})
            </button>
            <button
              onClick={() => setFilterActionStatus('partially_paid')}
              className={`px-2 py-0.5 rounded-sm transition-colors font-medium ${
                filterActionStatus === 'partially_paid'
                  ? 'bg-amber-700 text-white font-semibold'
                  : 'text-amber-800 hover:bg-amber-50'
              }`}
            >
              Částečně ({scheduleCounts.partially_paid})
            </button>
            <button
              onClick={() => setFilterActionStatus('unpaid')}
              className={`px-2 py-0.5 rounded-sm transition-colors font-medium ${
                filterActionStatus === 'unpaid'
                  ? 'bg-slate-700 text-white font-semibold'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              Nezaplaceno ({scheduleCounts.unpaid})
            </button>
            <button
              onClick={() => setFilterActionStatus('paid')}
              className={`px-2 py-0.5 rounded-sm transition-colors font-medium ${
                filterActionStatus === 'paid'
                  ? 'bg-emerald-700 text-white font-semibold'
                  : 'text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              Uhrazeno ({scheduleCounts.paid})
            </button>
          </div>
        </div>

        {/* Dense Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600 select-none">
              <tr>
                <th className="py-2 px-3">Zákazník</th>
                <th className="py-2 px-3">Zařízení</th>
                <th className="py-2 px-3">Období</th>
                <th className="py-2 px-3 text-right">Předepsáno</th>
                <th className="py-2 px-3 text-right">Zaplaceno</th>
                <th className="py-2 px-3 text-right">Zbývá</th>
                <th className="py-2 px-3">Splatnost</th>
                <th className="py-2 px-3">Stav</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {displayedSchedules.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-1" />
                    <span className="text-xs">V tomto filtru se nenachází žádné předpisy.</span>
                  </td>
                </tr>
              ) : (
                paginatedActionableSchedules.map((sch) => {
                  const cust = customers.find((c) => c.id === sch.customerId);
                  const dev = devices.find((d) => d.id === sch.deviceId);
                  const effStatus = getScheduleEffectiveStatus(sch);
                  const isOverdue = effStatus === 'overdue';

                  return (
                    <tr
                      key={sch.id}
                      onClick={() => setSelectedScheduleId(sch.id)}
                      className={`hover:bg-slate-50 cursor-pointer transition-colors group ${
                        isOverdue ? 'bg-rose-50/20' : ''
                      }`}
                    >
                      {/* Customer */}
                      <td className="py-1.5 px-3 font-semibold text-slate-900 group-hover:text-blue-600">
                        <div>{cust?.name || 'Neznámý'}</div>
                        {cust?.phone ? (
                          <div className="text-xs text-slate-400 font-mono font-normal">
                            Tel: {cust.phone}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-400 font-mono font-normal">
                            Tel: neuveden
                          </div>
                        )}
                      </td>

                      {/* Device */}
                      <td className="py-1.5 px-3">
                        <span className="font-medium text-slate-800">{dev?.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono ml-1.5">
                          {dev?.code}
                        </span>
                      </td>

                      {/* Period */}
                      <td className="py-1.5 px-3 font-mono font-medium text-slate-700 tabular-nums">
                        {formatPeriod(sch.period)}
                      </td>

                      {/* Scheduled */}
                      <td className="py-1.5 px-3 text-right font-mono font-medium text-slate-700 tabular-nums">
                        {formatCurrency(sch.scheduledAmount)}
                      </td>

                      {/* Paid */}
                      <td className="py-1.5 px-3 text-right font-mono font-medium text-emerald-700 tabular-nums">
                        {sch.paidAmount > 0 ? formatCurrency(sch.paidAmount) : '—'}
                      </td>

                      {/* Remaining */}
                      <td className={`py-1.5 px-3 text-right font-mono tabular-nums ${isOverdue ? 'font-bold text-rose-600' : sch.remainingAmount > 0 ? 'font-medium text-slate-800' : 'text-slate-400'}`}>
                        {formatCurrency(sch.remainingAmount)}
                      </td>

                      {/* Due Date */}
                      <td className="py-1.5 px-3 font-mono text-slate-600 tabular-nums">
                        {formatDate(sch.dueDate)}
                      </td>

                      {/* Status */}
                      <td className="py-1.5 px-3">
                        <StatusBadge
                          type="schedule"
                          status={effStatus}
                          dueDate={sch.dueDate}
                          period={sch.period}
                          isPrepaid={sch.isPrepaid}
                          size="sm"
                        />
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
          currentPage={pageActionable}
          totalItems={displayedSchedules.length}
          pageSize={pageSizeActionable}
          onPageChange={setPageActionable}
          onPageSizeChange={setPageSizeActionable}
          itemLabel="předpisů"
        />
      </div>

      {/* Section: „Platby k vyřešení a schválení párování“ */}
      <div className="bg-white rounded-md border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-50/30">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold text-slate-900">
              Platby k vyřešení a schválení párování
            </h2>
            <span className="px-1.5 py-0.2 rounded-sm bg-amber-100 text-amber-900 text-[10px] font-mono font-semibold">
              {unassignedTransactions.length}
            </span>
          </div>

          <div className="text-[11px] font-mono text-slate-600">
            K přiřazení: <strong className="text-slate-900">{formatCurrency(summary.unassignedTransactionsAmount)}</strong>
          </div>
        </div>

        {/* Dense Unassigned Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
              <tr>
                <th className="py-2 px-3">Datum</th>
                <th className="py-2 px-3 text-right">Částka</th>
                <th className="py-2 px-3">Protiúčet plátce</th>
                <th className="py-2 px-3">Stav & Návrh párování</th>
                <th className="py-2 px-3">VS / Zpráva</th>
                <th className="py-2 px-3 text-right">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {unassignedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-5 text-center text-slate-500">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-1" />
                    <span className="text-xs">Všechny příchozí platby jsou kompletně spárovány.</span>
                  </td>
                </tr>
              ) : (
                paginatedUnassignedTransactions.map((tx) => {
                  const evalResult = evaluateTransactionPairing(tx, customers, devices, schedules);
                  const cand = evalResult.topCandidate;

                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTransactionId(tx.id)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      {/* Date */}
                      <td className="py-1.5 px-3 font-mono font-medium text-slate-700 tabular-nums">
                        {formatDate(tx.date)}
                      </td>

                      {/* Amount */}
                      <td className="py-1.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {formatCurrency(tx.amount)}
                      </td>

                      {/* Counter Account */}
                      <td className="py-1.5 px-3">
                        <span className="font-semibold text-slate-900">{tx.counterAccountName || 'Neznámý'}</span>
                        <span className="text-[10px] text-slate-400 font-mono ml-1.5">{tx.counterAccount}</span>
                      </td>

                      {/* Status & Recommendation */}
                      <td className="py-1.5 px-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge type="transaction" status={tx.status} size="sm" />
                          {cand && (
                            <span className="text-[10px] text-amber-900 bg-amber-50 px-1.5 py-0.5 rounded-sm border border-amber-200/80 font-medium truncate max-w-xs">
                              {cand.customerName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* VS / Message */}
                      <td className="py-1.5 px-3">
                        <span className="font-mono font-semibold text-slate-900">
                          {tx.vs ? `VS: ${tx.vs}` : <span className="text-slate-400 font-normal italic">Bez VS</span>}
                        </span>
                        {tx.message && (
                          <span className="text-[10px] text-slate-500 italic ml-2 truncate max-w-xs inline-block align-bottom">
                            "{tx.message}"
                          </span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-1.5 px-3 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setPairingTransaction(tx);
                          }}
                          className="px-2.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded-sm text-[11px] font-medium transition-colors shadow-2xs inline-flex items-center gap-1"
                        >
                          <Link className="w-3 h-3" />
                          <span>{tx.status === 'requires_confirmation' ? 'Potvrdit' : 'Přiřadit'}</span>
                        </button>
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
          currentPage={pageUnassigned}
          totalItems={unassignedTransactions.length}
          pageSize={pageSizeUnassigned}
          onPageChange={setPageUnassigned}
          onPageSizeChange={setPageSizeUnassigned}
          itemLabel="plateb k vyřešení"
        />
      </div>
    </div>
  );
};
