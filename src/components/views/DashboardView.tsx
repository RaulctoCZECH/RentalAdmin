import { useConfirmation } from '../common/ConfirmDialog';
import { isPayableSchedule } from '../../utils/financeUtils';
import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  Link
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { Skeleton } from '../ui/Skeleton';
import { apiClient } from '../../api/client';
import type { PeriodSummary } from '../../api/client';
import type { PaymentSchedule } from '../../types';

const formatDueDateShort = (dateStr?: string | null) => {
  if (!dateStr) return '';
  try {
    const parts = dateStr.split('-');
    if (parts.length < 3) return dateStr;
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    return `${d}. ${m}.`;
  } catch {
    return dateStr;
  }
};

const getMonthNameUpper = (period: string) => {
  const parts = period.split('-');
  if (parts.length !== 2) return 'AKTUÁLNĚ';
  const m = parseInt(parts[1], 10);
  const months = ['LEDEN', 'ÚNOR', 'BŘEZEN', 'DUBEN', 'KVĚTEN', 'ČERVEN', 'ČERVENEC', 'SRPEN', 'ZÁŘÍ', 'ŘÍJEN', 'LISTOPAD', 'PROSINEC'];
  return months[m - 1] || 'AKTUÁLNĚ';
};

import { calculateCustomerDebt, getScheduleAccountingPeriod } from '../../utils/financeUtils';

export const DashboardView: React.FC = () => {
  const confirmBilling = useConfirmation();
  const [isPreparingPeriod,setIsPreparingPeriod]=useState(false);
  const billingApp=useApp();
  const {
    isLoading,
    selectedPeriod,
    schedules,
    transactions,
    customers,
    devices,
    formatCurrency,
    formatDate,
    formatPeriod,
    setPairingTransaction,
    navigateToCustomer,
  } = useApp();

  // Pagination states for schedules
  const [pageActionable, setPageActionable] = useState(1);
  const [pageSizeActionable, setPageSizeActionable] = useState(10);

  // Pagination states for unassigned transactions
  const [pageUnassigned, setPageUnassigned] = useState(1);
  const [pageSizeUnassigned, setPageSizeUnassigned] = useState(10);

  // Filters for actionable list
  const [filterActionStatus, setFilterActionStatus] = useState<'all' | 'overdue' | 'unpaid' | 'paid'>('all');

  // Reset pagination when filters change
  useEffect(() => {
    setPageActionable(1);
  }, [selectedPeriod, filterActionStatus]);

  useEffect(() => {
    setPageUnassigned(1);
  }, [transactions.length]);

  const [summary, setSummary] = useState<PeriodSummary>({
    totalSchedules: 0,
    scheduledAmount: 0,
    paidAmount: 0,
    remainingAmount: 0,
    unpaidAmount: 0,
    paidCount: 0,
    partialCount: 0,
    unpaidCount: 0,
    overdueAmount: 0,
    overdueCount: 0,
    unassignedTransactionsCount: 0,
    unassignedTransactionsAmount: 0,
  });

  useEffect(() => {
    apiClient.finance.getPeriodSummary(selectedPeriod)
      .then(data => setSummary(data))
      .catch(() => undefined);
  }, [selectedPeriod, schedules]);

  const periodCustomerCount = useMemo(() => new Set(
    schedules.filter((schedule) => schedule.status !== 'cancelled' && getScheduleAccountingPeriod(schedule) === selectedPeriod).map((schedule) => schedule.customerId)
  ).size, [schedules, selectedPeriod]);

  // All schedules relevant for selectedPeriod + overdue carry-overs from past
  const allPeriodSchedules = useMemo(() => {
    return schedules.filter((s) => {

      const accountingPeriod = getScheduleAccountingPeriod(s);
      const isCurrent = accountingPeriod === selectedPeriod;
      const isPastOverdue = accountingPeriod < selectedPeriod && isPayableSchedule(s);
      return s.status !== 'cancelled' && (isCurrent || isPastOverdue);
    });
  }, [schedules, selectedPeriod]);


  // Group schedules by customer for the main table
  const aggregatedCustomers = useMemo(() => {
    interface CustomerAggregate {
      customerId: string;
      customerName: string;
      customerPhone: string;
      deviceNames: Set<string>;
      currentSchedules: PaymentSchedule[];
      pastSchedules: PaymentSchedule[];
    }

    const map = new Map<string, CustomerAggregate>();

    // We process ALL relevant schedules, not just filtered ones, to get accurate totals per customer
    allPeriodSchedules.forEach((s) => {
      if (!map.has(s.customerId)) {
        const cust = customers.find((c) => c.id === s.customerId);
        map.set(s.customerId, {
          customerId: s.customerId,
          customerName: cust?.name || 'Neznámý zákazník',
          customerPhone: cust?.phone || '—',
          deviceNames: new Set<string>(),
          currentSchedules: [] as typeof schedules,
          pastSchedules: [] as typeof schedules,
        });
      }

      const row = map.get(s.customerId);
      if (!row) return;
      const dev = devices.find((d) => d.id === s.deviceId);
      if (dev) row.deviceNames.add(dev.name);

      if (getScheduleAccountingPeriod(s) === selectedPeriod) {
        row.currentSchedules.push(s);
      } else if (getScheduleAccountingPeriod(s) < selectedPeriod) {
        row.pastSchedules.push(s);
      }
    });

    const rows = Array.from(map.values()).map((r) => {
      const debtInfo = calculateCustomerDebt(r.customerId, schedules, selectedPeriod);
      const currentScheduledAmount = r.currentSchedules.reduce((sum, schedule) => sum + schedule.scheduledAmount, 0);
      const currentDeviceCount = new Set(r.currentSchedules.map((schedule) => schedule.deviceId)).size;

      return {
        ...r,
        deviceNames: Array.from(r.deviceNames),
        ...debtInfo,
        currentScheduledAmount,
        currentDeviceCount,
        currentPrescriptionCount: r.currentSchedules.length,
      };
    });

    return rows.sort((a, b) => {
      const priority = (st: string) => {
        if (st === 'overdue') return 1;
        if (st === 'unpaid') return 2;
        return 3;
      };
      if (priority(a.overallStatus) !== priority(b.overallStatus)) {
        return priority(a.overallStatus) - priority(b.overallStatus);
      }
      return (a.currentDueDate || '9999').localeCompare(b.currentDueDate || '9999');
    });
  }, [allPeriodSchedules, customers, devices, selectedPeriod]);

  const displayedCustomers = useMemo(() => {
    return aggregatedCustomers.filter((r) => {
      switch (filterActionStatus) {
        case 'all': return true;
        case 'paid': return r.overallStatus === 'paid';
        case 'overdue': return r.overallStatus === 'overdue';
        case 'unpaid': return r.overallStatus === 'unpaid';
      }
    });
  }, [aggregatedCustomers, filterActionStatus]);

  // Dynamic counts for filter badges (based on customers)
  const customerCounts = useMemo(() => {
    let overdue = 0;
    let unpaid = 0;
    let paid = 0;

    aggregatedCustomers.forEach((c) => {
      if (c.overallStatus === 'overdue') overdue++;
      else if (c.overallStatus === 'unpaid') unpaid++;
      else if (c.overallStatus === 'paid') paid++;
    });

    return {
      all: aggregatedCustomers.length,
      overdue,
      unpaid,
      paid,
    };
  }, [aggregatedCustomers]);


  const paginatedActionableCustomers = useMemo(() => {
    const start = (pageActionable - 1) * pageSizeActionable;
    return displayedCustomers.slice(start, start + pageSizeActionable);
  }, [displayedCustomers, pageActionable, pageSizeActionable]);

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
      <button type="button" disabled={isPreparingPeriod} className="px-3 py-2 bg-primary text-white rounded text-xs font-semibold" onClick={async()=>{
        setIsPreparingPeriod(true);
        try {
          const preview=await apiClient.billing.previewPeriod(selectedPeriod);
          if(!await confirmBilling({title:`Vytvořit předpisy pro ${formatPeriod(selectedPeriod)}?`,message:`Vznikne ${preview.created} nových předpisů za ${formatCurrency(Number(preview.scheduledAmount))}. Z kreditu se automaticky použije až ${formatCurrency(Number(preview.creditApplied))}. Starší dluh má přednost; jeho kredit započtete v kartě klienta. Údaje se při potvrzení znovu ověří.`,confirmLabel:'Vytvořit předpisy'}))return;
          const result=await apiClient.billing.ensurePeriod(selectedPeriod);
          await billingApp.refreshFinanceData();
          billingApp.addToast(`Vytvořeno ${result.created} předpisů, z kreditu použito ${formatCurrency(Number(result.creditApplied))}.`,'success');
        }catch(error){billingApp.addToast(error instanceof Error?error.message:'Předpisy se nepodařilo připravit.','error');}finally{setIsPreparingPeriod(false);}
      }}>{isPreparingPeriod?'Připravuji…':`Vytvořit chybějící předpisy · ${formatPeriod(selectedPeriod)}`}</button>
      {/* Compact Top Header & Stat Bar */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {/* Header Strip */}
        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-900">
              Období: {formatPeriod(selectedPeriod)}
            </span>
            <span className="text-slate-400">•</span>
            <span className="text-xs text-slate-500 font-mono">
              {summary.totalSchedules} předpisů u {periodCustomerCount} zákazníků
            </span>
          </div>
        </div>

        {/* Compact Stat Bar (5 metrics with fine vertical dividers) */}
        <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Celkem předpisů */}
          <div className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-0.5">
              Předpisy
            </div>
            {isLoading ? (
              <Skeleton className="h-5 w-16" />
            ) : (
              <div className="text-lg font-bold tracking-tight text-slate-900 tabular-nums">
                {summary.totalSchedules}
              </div>
            )}
            <div className="text-xs text-slate-500 mt-0.5">u {periodCustomerCount} zákazníků</div>
          </div>

          {/* Předepsaná částka */}
          <div className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-0.5">
              Předepsaná částka
            </div>
            {isLoading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-lg font-mono font-bold tracking-tight text-slate-900 tabular-nums truncate">
                {formatCurrency(summary.scheduledAmount)}
              </div>
            )}
          </div>

          {/* Zaplaceno */}
          <div className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 mb-0.5">
              Zaplaceno
            </div>
            {isLoading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-lg font-mono font-bold tracking-tight text-emerald-700 tabular-nums truncate">
                {formatCurrency(summary.paidAmount)}
              </div>
            )}
          </div>

          {/* Nezaplaceno */}
          <div className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-0.5">
              Nezaplaceno ({getMonthNameUpper(selectedPeriod)})
            </div>
            {isLoading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-lg font-mono font-bold tracking-tight text-slate-900 tabular-nums truncate">
                {formatCurrency(summary.unpaidAmount)}
              </div>
            )}
          </div>

          {/* Po splatnosti */}
          <div className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-rose-600 mb-0.5">
              Dluhy z minulosti
            </div>
            {isLoading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className={`text-lg font-mono font-bold tracking-tight tabular-nums truncate ${summary.overdueAmount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                {formatCurrency(summary.overdueAmount)}
              </div>
            )}
            <div className="text-xs text-slate-500 mt-0.5 leading-tight">kumulativně za všechny minulé měsíce</div>
          </div>
        </div>
      </div>

      {/* Main Section: TABULKA „Předpisy nájemného“ */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Section Header with Quick Filters */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Zákazníci s předpisem nebo dluhem
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-mono font-semibold border border-slate-200">
              {displayedCustomers.length}
            </span>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <span className="text-xs text-slate-500 hidden sm:inline">
              Zákazníci s předpisem za období a s nedoplatky z minulých období
            </span>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              onClick={() => setFilterActionStatus('all')}
              className={`px-3 py-1 rounded-full transition-colors font-medium border ${
                filterActionStatus === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Vše ({customerCounts.all})
            </button>
            <button
              onClick={() => setFilterActionStatus('overdue')}
              className={`px-3 py-1 rounded-full transition-colors font-medium border ${
                filterActionStatus === 'overdue'
                  ? 'bg-rose-500 text-white border-rose-500'
                  : 'bg-white text-rose-600 border-slate-200 hover:bg-rose-50'
              }`}
            >
              Po splatnosti ({customerCounts.overdue})
            </button>
            <button
              onClick={() => setFilterActionStatus('unpaid')}
              className={`px-3 py-1 rounded-full transition-colors font-medium border ${
                filterActionStatus === 'unpaid'
                  ? 'bg-blue-500 text-white border-blue-500'
                  : 'bg-white text-primary border-slate-200 hover:bg-blue-50'
              }`}
            >
              Nezaplaceno (v termínu) ({customerCounts.unpaid})
            </button>
            <button
              onClick={() => setFilterActionStatus('paid')}
              className={`px-3 py-1 rounded-full transition-colors font-medium border ${
                filterActionStatus === 'paid'
                  ? 'bg-emerald-500 text-white border-emerald-500'
                  : 'bg-white text-emerald-600 border-slate-200 hover:bg-emerald-50'
              }`}
            >
              Uhrazeno ({customerCounts.paid})
            </button>
          </div>
        </div>

        {/* Dense Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-slate-50/60 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Zákazník</th>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Zařízení</th>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right">Předpis ({getMonthNameUpper(selectedPeriod)})</th>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right">Dlužno celkem</th>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 text-center">Stav</th>
                <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Nejstarší dluh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {displayedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
                    <span className="text-sm">V tomto filtru se nenachází žádní zákazníci.</span>
                  </td>
                </tr>
              ) : (
                paginatedActionableCustomers.map((row) => {
                  const isOverdue = row.overallStatus === 'overdue';

                  return (
                    <tr
                      key={row.customerId}
                      onClick={() => navigateToCustomer(row.customerId, isOverdue ? 'unpaid' : 'all')}
                      className={`group cursor-pointer hover:bg-slate-50/80 transition-all duration-150 ${
                        isOverdue ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      {/* Customer */}
                      <td className="py-2 px-3 align-middle">
                        <div className="font-semibold text-slate-900 text-xs group-hover:text-primary transition-colors">{row.customerName}</div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">
                          {row.customerPhone !== '—' 
                            ? row.customerPhone.replace(/\D/g, '').length === 9 
                              ? row.customerPhone.replace(/\D/g, '').replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')
                              : row.customerPhone.replace(/\D/g, '').length === 12
                                ? `+${row.customerPhone.replace(/\D/g, '').substring(0, 3)} ${row.customerPhone.replace(/\D/g, '').substring(3, 6)} ${row.customerPhone.replace(/\D/g, '').substring(6, 9)} ${row.customerPhone.replace(/\D/g, '').substring(9, 12)}`
                                : row.customerPhone
                            : '—'}
                        </div>
                      </td>

                      {/* Device */}
                      <td className="py-2 px-3 align-middle">
                        {row.deviceNames.length > 0 ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-slate-700 text-xs truncate max-w-[200px]">
                              {row.deviceNames.join(', ')}
                            </span>
                            {(row.currentDeviceCount > 1 || row.currentPrescriptionCount > 1) && (
                              <span className="w-fit rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-xs text-slate-600 font-medium">
                                {row.currentDeviceCount} zařízení / {row.currentPrescriptionCount} předpisy
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      {/* Předpis (Current Scheduled) */}
                      <td className="py-2 px-3 text-right align-middle">
                        {row.currentScheduledAmount > 0 ? (
                          <span className="font-mono font-bold text-slate-900 tabular-nums text-xs">
                            {formatCurrency(row.currentScheduledAmount)}
                          </span>
                        ) : (
                          <span className="font-mono text-slate-400 font-normal tabular-nums text-xs">0 Kč</span>
                        )}
                      </td>

                      {/* Dlužno celkem */}
                      <td className="py-2 px-3 text-right align-middle">
                        {row.totalDebtAmount > 0 ? (
                          <span className="font-mono font-bold text-rose-700 tabular-nums text-xs">
                            {formatCurrency(row.totalDebtAmount)}
                          </span>
                        ) : (
                          <span className="font-mono text-slate-400 font-normal tabular-nums text-xs">0 Kč</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-2 px-3 text-center align-middle">
                        {row.badgeType === 'past_overdue' ? (
                          <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(row.customerId, 'unpaid'); }} className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium border border-rose-200">
                            Dluží z minulosti ({row.pastOverdueCount}x)
                          </button>
                        ) : row.badgeType === 'current_overdue' ? (
                          <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(row.customerId, 'unpaid'); }} className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-medium border border-rose-200">
                            Po splatnosti
                          </button>
                        ) : row.badgeType === 'in_term' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-medium border border-blue-200">
                            {row.currentDueDate
                              ? `V termínu (do ${formatDueDateShort(row.currentDueDate)})`
                              : 'V termínu'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">
                            Uhrazeno
                          </span>
                        )}
                      </td>

                      {/* Oldest Debt */}
                      <td className="py-2 px-3 font-medium text-xs align-middle">
                        {row.oldestDebtPeriod ? (
                          <span className="text-rose-600">{formatPeriod(row.oldestDebtPeriod)}</span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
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
          totalItems={displayedCustomers.length}
          pageSize={pageSizeActionable}
          onPageChange={setPageActionable}
          onPageSizeChange={setPageSizeActionable}
          itemLabel="zákazníků"
        />
      </div>

      {/* Section: „Platby k vyřešení a schválení párování“ */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Platby k vyřešení a schválení párování
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-mono font-semibold border border-slate-200">
                {unassignedTransactions.length}
              </span>
            </div>
            <div className="text-xs text-slate-500">
              Globální přehled plateb čekajících na spárování bez ohledu na vybrané období
            </div>
          </div>

          <div className="text-xs font-medium text-slate-500 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
            K přiřazení: <strong className="text-slate-900 font-bold tabular-nums ml-1">{formatCurrency(summary.unassignedTransactionsAmount)}</strong>
          </div>
        </div>

        {/* Dense Unassigned Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="bg-slate-50/80 border-b border-slate-200 font-semibold text-slate-500 select-none uppercase tracking-wider text-xs">
              <tr>
                <th className="px-3 py-2.5">Datum</th>
                <th className="px-3 py-2.5 text-right">Částka</th>
                <th className="px-3 py-2.5">Protiúčet plátce</th>
                <th className="px-3 py-2.5">Stav & Návrh párování</th>
                <th className="px-3 py-2.5">VS / Zpráva</th>
                <th className="px-3 py-2.5 text-right">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={`skel-tx-${i}`} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2 px-3"><Skeleton className="h-4 w-16" /></td>
                    <td className="py-2 px-3 text-right"><Skeleton className="h-4 w-20 ml-auto" /></td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1.5">
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-3 w-32" />
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-5 w-24 rounded-full" />
                        <Skeleton className="h-4 w-32 rounded-sm" />
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-20" />
                        <Skeleton className="h-3 w-40" />
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <Skeleton className="h-8 w-20 rounded-lg ml-auto" />
                    </td>
                  </tr>
                ))
              ) : unassignedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" />
                    <span className="text-sm">Všechny příchozí platby jsou kompletně spárovány.</span>
                  </td>
                </tr>
              ) : (
                paginatedUnassignedTransactions.map((tx) => {
                  const evalResult = { topCandidate: tx.matchSuggestion };
                  const cand = evalResult.topCandidate;

                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setPairingTransaction(tx)}
                      className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                    >
                      {/* Date */}
                      <td className="py-2 px-3 font-mono font-medium text-slate-800 tabular-nums text-xs">
                        {formatDate(tx.date)}
                      </td>

                      {/* Amount */}
                      <td className="py-2 px-3 text-right font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(tx.amount)}
                      </td>

                      {/* Counter Account */}
                      <td className="py-2 px-3">
                        <span className="font-mono font-semibold text-slate-800 block">{tx.counterAccount || 'Neznámý účet'}</span>
                        {tx.counterAccountName && (
                          <span className="text-xs text-slate-500 block mt-0.5">{tx.counterAccountName}</span>
                        )}
                      </td>

                      {/* Status & Recommendation */}
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge type="transaction" status={tx.status} size="sm" />
                          {cand && (
                            <span className="text-xs text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200 font-medium truncate max-w-xs">
                              {cand.customerName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* VS / Message */}
                      <td className="py-2 px-3">
                        <span className="font-mono font-semibold text-slate-700 block text-xs">
                          {tx.vs ? `VS: ${tx.vs}` : <span className="text-slate-400 font-normal italic">Bez VS</span>}
                        </span>
                        {tx.message && (
                          <span className="text-xs text-slate-500 italic truncate max-w-xs block mt-0.5">
                            "{tx.message}"
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-3 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setPairingTransaction(tx);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-xs transition-all"
                        >
                          <Link className="w-3.5 h-3.5" />
                          <span>{tx.status === 'requires_confirmation' ? 'Zkontrolovat a spárovat' : 'Přiřadit'}</span>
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
