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
  return (months[m - 1] || 'AKTUÁLNĚ').toLocaleLowerCase('cs-CZ');
};

import { calculateCustomerDebt, getScheduleAccountingPeriod } from '../../utils/financeUtils';
import { czechCount, czechCountGenitive } from '../../utils/formatters';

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

  const filteredDebt = useMemo(() => {
    let overdueAmount = 0;
    let inTermAmount = 0;
    aggregatedCustomers.forEach((row) => {
      if (row.overallStatus === 'overdue') overdueAmount += row.overdueDebtAmount;
      if (row.overallStatus === 'unpaid') inTermAmount += row.inTermDebtAmount;
    });
    return { overdueAmount, inTermAmount };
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

  const unassignedListedAmount = useMemo(
    () => unassignedTransactions.reduce((sum, transaction) => sum + transaction.amount, 0),
    [unassignedTransactions],
  );

  const paginatedUnassignedTransactions = useMemo(() => {
    const start = (pageUnassigned - 1) * pageSizeUnassigned;
    return unassignedTransactions.slice(start, start + pageSizeUnassigned);
  }, [unassignedTransactions, pageUnassigned, pageSizeUnassigned]);

  return (
    <div className="workspace-page dashboard-page">
      <div className="page-heading">
        <div className="min-w-0">
          <h2 className="page-title">Přehled plateb</h2>
          <p className="page-description">Předpisy nájemného, nedoplatky a platby čekající na přiřazení.</p>
        </div>
      <button type="button" disabled={isPreparingPeriod} className="inline-flex shrink-0 items-center justify-center rounded-control bg-primary px-3 py-1.5 text-xs font-semibold text-on-solid transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-55" onClick={async()=>{
        setIsPreparingPeriod(true);
        try {
          const preview=await apiClient.billing.previewPeriod(selectedPeriod);
          if(!await confirmBilling({title:`Vytvořit předpisy pro ${formatPeriod(selectedPeriod)}?`,message:`Vznikne ${preview.created} nových předpisů za ${formatCurrency(Number(preview.scheduledAmount))}. Z kreditu se automaticky použije až ${formatCurrency(Number(preview.creditApplied))}. Starší dluh má přednost; jeho kredit započtete v kartě klienta. Údaje se při potvrzení znovu ověří.`,confirmLabel:'Vytvořit předpisy'}))return;
          const result=await apiClient.billing.ensurePeriod(selectedPeriod);
          await billingApp.refreshFinanceData();
          billingApp.addToast(`Vytvořeno ${result.created} předpisů, z kreditu použito ${formatCurrency(Number(result.creditApplied))}.`,'success');
        }catch(error){billingApp.addToast(error instanceof Error?error.message:'Předpisy se nepodařilo připravit.','error');}finally{setIsPreparingPeriod(false);}
      }}>{isPreparingPeriod?'Připravuji…':'Vytvořit chybějící předpisy'}</button>
      </div>
      {/* Compact Top Header & Interactive KPI Tiles */}
      <section className="panel overflow-hidden" aria-label="Souhrn a filtry vybraného období">
        {/* Header Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-surface-subtle/40 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-sm font-semibold text-ink">
              Období: {formatPeriod(selectedPeriod)}
            </span>
            <span className="text-xs text-ink-secondary tabular-nums">
              {czechCount(summary.totalSchedules, 'předpis', 'předpisy', 'předpisů')} u {czechCountGenitive(periodCustomerCount, 'zákazníka', 'zákazníků')}
            </span>
            <span className="text-xs text-ink-secondary tabular-nums">
              zaplaceno {formatCurrency(summary.paidAmount)} na předpisy tohoto období
            </span>
          </div>
          {filterActionStatus !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterActionStatus('all')}
              className="text-xs font-medium text-primary-ink hover:underline cursor-pointer"
            >
              Zrušit filtr ({customerCounts.all})
            </button>
          )}
        </div>

        {/* Interactive KPI Tiles (4 status filters + 1 jump to unassigned payments) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-x divide-y lg:divide-y-0 divide-rule" role="group" aria-label="Filtrovat přehled podle stavu">
          {([
            {
              id: 'all' as const,
              label: 'Předepsáno v období',
              value: formatCurrency(summary.scheduledAmount),
              sub: `${czechCount(summary.totalSchedules, 'předpis', 'předpisy', 'předpisů')} u ${czechCountGenitive(periodCustomerCount, 'zákazníka', 'zákazníků')}`,
              tone: 'text-ink',
            },
            {
              id: 'overdue' as const,
              label: 'Po splatnosti',
              value: formatCurrency(filteredDebt.overdueAmount),
              sub: czechCount(customerCounts.overdue, 'zákazník', 'zákazníci', 'zákazníků'),
              tone: filteredDebt.overdueAmount > 0 ? 'text-danger' : 'text-ink',
            },
            {
              id: 'unpaid' as const,
              label: 'V termínu',
              value: formatCurrency(filteredDebt.inTermAmount),
              sub: czechCount(customerCounts.unpaid, 'zákazník', 'zákazníci', 'zákazníků'),
              tone: filteredDebt.inTermAmount > 0 ? 'text-warning' : 'text-ink',
            },
            {
              id: 'paid' as const,
              label: 'Bez dluhu',
              value: String(customerCounts.paid),
              sub: 'v tomto přehledu',
              tone: 'text-success',
            },
          ]).map((tile) => (
            <button
              key={tile.id}
              type="button"
              aria-pressed={filterActionStatus === tile.id}
              onClick={() => setFilterActionStatus(tile.id)}
              className={`kpi-tile min-w-0 px-3.5 py-2.5 text-left border-b-2 transition-colors cursor-pointer ${
                filterActionStatus === tile.id
                  ? 'border-primary bg-primary-soft/40'
                  : 'border-transparent hover:bg-surface-hover'
              }`}
            >
              <span className="block text-xs font-medium text-muted">{tile.label}</span>
              {isLoading ? (
                <Skeleton className="h-5 w-24 mt-0.5" />
              ) : (
                <strong className={`block text-xl font-semibold tracking-tight tabular-nums truncate mt-0.5 ${tile.tone}`}>
                  {tile.value}
                </strong>
              )}
              <span className="block text-xs text-ink-secondary tabular-nums mt-0.5">{tile.sub}</span>
            </button>
          ))}

          {/* 5th Tile: Unassigned Bank Payments */}
          <button
            type="button"
            onClick={() => document.getElementById('unassigned-transactions-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="kpi-tile col-span-2 lg:col-span-1 min-w-0 px-3.5 py-2.5 text-left border-b-2 border-transparent hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <span className="block text-xs font-medium text-muted">Platby k přiřazení</span>
            {isLoading ? (
              <Skeleton className="h-5 w-24 mt-0.5" />
            ) : (
              <strong className={`block text-xl font-semibold tracking-tight tabular-nums truncate mt-0.5 ${unassignedTransactions.length > 0 ? 'text-primary-ink' : 'text-ink'}`}>
                {formatCurrency(unassignedListedAmount)}
              </strong>
            )}
            <span className="block text-xs text-ink-secondary tabular-nums mt-0.5">
              {czechCount(unassignedTransactions.length, 'platba k dořešení', 'platby k dořešení', 'plateb k dořešení')}
            </span>
          </button>
        </div>
      </section>

      {/* Main Section: TABULKA „Předpisy nájemného“ */}
      <div className="panel overflow-hidden">
        {/* Section Header */}
        <div className="section-heading bg-surface-subtle/40">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">
                Zákazníci s předpisem nebo dluhem
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-surface-raised text-ink-secondary text-xs tabular-nums font-semibold border border-rule">
                {displayedCustomers.length}
              </span>
            </div>
          </div>
        </div>

        <p className="scroll-hint">Tabulku lze posouvat do strany. Dluh a stav jsou ve sloupcích vpravo.</p>
        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-sm border-collapse">
            <thead className="bg-surface-subtle/60 border-b border-rule">
              <tr>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">Zákazník</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">Zařízení</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary text-right">Předpis ({getMonthNameUpper(selectedPeriod)})</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary text-right">Dlužno celkem</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary text-center">Stav</th>
                <th className="px-3.5 py-2.5 text-xs font-semibold text-ink-secondary">Nejstarší dluh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink-secondary">
              {displayedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted">
                    <CheckCircle2 className="w-6 h-6 text-success mx-auto mb-2" />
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
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          navigateToCustomer(row.customerId, isOverdue ? 'unpaid' : 'all');
                        }
                      }}
                      className={`group cursor-pointer hover:bg-surface-subtle/80 transition-colors duration-150 ${
                        isOverdue ? 'bg-danger-soft/20' : ''
                      }`}
                    >
                      {/* Customer */}
                      <td className="py-2.5 px-3.5 align-middle">
                        <div className="font-semibold text-ink text-sm group-hover:text-primary-ink transition-colors">{row.customerName}</div>
                        <div className="text-xs text-ink-secondary tabular-nums mt-0.5">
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
                      <td className="py-2.5 px-3.5 align-middle">
                        {row.deviceNames.length > 0 ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-ink text-xs">
                              {row.deviceNames.join(', ')}
                            </span>
                            {(row.currentDeviceCount > 1 || row.currentPrescriptionCount > 1) && (
                              <span className="w-fit rounded bg-surface-raised border border-rule px-1.5 py-0.5 text-xs text-ink-secondary font-medium tabular-nums">
                                {czechCount(row.currentDeviceCount, 'zařízení', 'zařízení', 'zařízení')} / {czechCount(row.currentPrescriptionCount, 'předpis', 'předpisy', 'předpisů')}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted text-xs">Neuvedeno</span>
                        )}
                      </td>

                      {/* Předpis (Current Scheduled) */}
                      <td className="py-2.5 px-3.5 text-right align-middle">
                        {row.currentScheduledAmount > 0 ? (
                          <span className="tabular-nums font-semibold text-ink text-sm">
                            {formatCurrency(row.currentScheduledAmount)}
                          </span>
                        ) : (
                          <span className="tabular-nums text-muted font-normal text-xs">0 Kč</span>
                        )}
                      </td>

                      {/* Dlužno celkem */}
                      <td className="py-2.5 px-3.5 text-right align-middle">
                        {row.totalDebtAmount > 0 ? (
                          <span className="tabular-nums font-semibold text-danger text-sm">
                            {formatCurrency(row.totalDebtAmount)}
                          </span>
                        ) : (
                          <span className="tabular-nums text-muted font-normal text-xs">0 Kč</span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3.5 text-center align-middle">
                        {row.badgeType === 'past_overdue' ? (
                          <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(row.customerId, 'unpaid'); }} className="inline-flex items-center px-2.5 py-1 rounded-md bg-danger-soft text-danger hover:bg-danger-soft text-xs font-semibold border border-danger-border tabular-nums">
                            Dluží z minulosti ({row.pastOverdueCount}x)
                          </button>
                        ) : row.badgeType === 'current_overdue' ? (
                          <button type="button" onClick={(event) => { event.stopPropagation(); navigateToCustomer(row.customerId, 'unpaid'); }} className="inline-flex items-center px-2.5 py-1 rounded-md bg-danger-soft text-danger hover:bg-danger-soft text-xs font-semibold border border-danger-border">
                            Po splatnosti
                          </button>
                        ) : row.badgeType === 'in_term' ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-primary-soft text-primary-ink text-xs font-semibold border border-primary tabular-nums">
                            {row.currentDueDate
                              ? `V termínu (do ${formatDueDateShort(row.currentDueDate)})`
                              : 'V termínu'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-success-soft text-success text-xs font-semibold border border-success-border">
                            Uhrazeno
                          </span>
                        )}
                      </td>

                      {/* Oldest Debt */}
                      <td className="py-2.5 px-3.5 font-medium text-xs align-middle tabular-nums">
                        {row.oldestDebtPeriod ? (
                          <span className="text-danger font-semibold">{formatPeriod(row.oldestDebtPeriod)}</span>
                        ) : (
                          <span className="text-muted">Neuvedeno</span>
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
      <div id="unassigned-transactions-panel" className="panel overflow-hidden">
        <div className="section-heading flex-col items-start gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-ink">
                Platby k vyřešení a schválení párování
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-surface-raised text-ink-secondary text-xs tabular-nums font-semibold border border-rule">
                {unassignedTransactions.length}
              </span>
            </div>
            <div className="text-xs text-muted">
              Platby bez páru, ke schválení a částečně spárované, bez ohledu na období
            </div>
          </div>

          <div className="text-xs font-medium text-muted bg-surface-subtle border border-rule px-3 py-1.5 rounded-lg">
            Součet v seznamu: <strong className="text-ink font-bold tabular-nums ml-1">{formatCurrency(unassignedListedAmount)}</strong>
          </div>
        </div>

        <p className="scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-sm border-collapse">
            <thead className="bg-surface-subtle/80 border-b border-rule font-semibold text-muted select-none text-xs">
              <tr>
                <th className="px-3 py-2.5">Datum</th>
                <th className="px-3 py-2.5 text-right">Částka</th>
                <th className="px-3 py-2.5">Protiúčet plátce</th>
                <th className="px-3 py-2.5">Stav & Návrh párování</th>
                <th className="px-3 py-2.5">VS / Zpráva</th>
                <th className="px-3 py-2.5 text-right">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink-secondary">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={`skel-tx-${i}`} className="hover:bg-surface-subtle/70 transition-colors">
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
                  <td colSpan={6} className="py-8 text-center text-muted">
                    <CheckCircle2 className="w-6 h-6 text-success mx-auto mb-2" />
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
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          setPairingTransaction(tx);
                        }
                      }}
                      className="hover:bg-surface-subtle/70 cursor-pointer transition-colors"
                    >
                      {/* Date */}
                      <td className="py-2 px-3 tabular-nums font-medium text-ink tabular-nums text-xs">
                        {formatDate(tx.date)}
                      </td>

                      {/* Amount */}
                      <td className="py-2 px-3 text-right font-semibold text-ink tabular-nums">
                        {formatCurrency(tx.amount)}
                      </td>

                      {/* Counter Account */}
                      <td className="py-2 px-3">
                        <span className="tabular-nums font-semibold text-ink block">{tx.counterAccount || 'Neznámý účet'}</span>
                        {tx.counterAccountName && (
                          <span className="text-xs text-muted block mt-0.5">{tx.counterAccountName}</span>
                        )}
                      </td>

                      {/* Status & Recommendation */}
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge type="transaction" status={tx.status} size="sm" />
                          {cand && (
                            <span className="text-xs text-warning bg-warning-soft px-2.5 py-0.5 rounded-full border border-warning-border font-medium truncate max-w-xs">
                              {cand.customerName}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* VS / Message */}
                      <td className="py-2 px-3">
                        <span className="tabular-nums font-semibold text-ink-secondary block text-xs">
                          {tx.vs ? `VS: ${tx.vs}` : <span className="text-muted font-normal italic">Bez VS</span>}
                        </span>
                        {tx.message && (
                          <span className="text-xs text-muted italic truncate max-w-xs block mt-0.5">
                            "{tx.message}"
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-3 text-right">
                        <button type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPairingTransaction(tx);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-secondary bg-surface hover:bg-surface-subtle border border-rule-strong rounded-lg shadow-xs transition-colors"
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
