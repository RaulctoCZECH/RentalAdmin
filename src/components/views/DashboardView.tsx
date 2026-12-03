import { useCan } from '../../context/AuthContext';
import { WorkspaceTableToolbar, WorkspaceTableSearch } from '../common/WorkspaceTableToolbar';
import './overview-workspace.css';
import './dashboard-workspace.css';
import { CashPaymentModal } from '../modals/CashPaymentModal';
import { Link, useSearchParams } from 'react-router-dom';
import { matchesSearch } from '../../utils/search';
import { canPairPayment, unassignedPaymentAmount } from "../../utils/paymentPresentation";
import { isWaivedSchedule, isActuallyPaidSchedule, isPayableSchedule, calculateCustomerDebt, getScheduleAccountingPeriod } from '../../utils/financeUtils';
import { czechCount, formatPhone } from '../../utils/formatters';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Banknote,
  CheckCircle2,
  Link as LinkIcon
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { Skeleton } from '../ui/Skeleton';
import type { PaymentSchedule } from '../../types';
import { readPageSize, writePageSize } from '../../utils/pageSize';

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

const getMonthNameLower = (period: string) => {
  const parts = period.split('-');
  if (parts.length !== 2) return 'aktuálně';
  const m = parseInt(parts[1], 10);
  const months = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
  return months[m - 1] || 'aktuálně';
};

export const DashboardView: React.FC = () => {
  const can = useCan();
  const [cashCustomerId, setCashCustomerId] = useState<string | null>(null);
  const [isCashOpen, setIsCashOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    isLoading,
    currentBillingPeriod,
    schedules,
    transactions,
    allCustomers,
    devices,
    formatCurrency,
    formatDate,
    formatPeriod,
    setPairingTransaction,
    navigateToCustomer,
  } = useApp();

  const [pageActionable, setPageActionable] = useState(1);
  const [pageSizeActionable, setPageSizeActionableState] = useState(readPageSize);
  const setPageSizeActionable = (value: number) => setPageSizeActionableState(writePageSize(value));

  const [pageUnassigned, setPageUnassigned] = useState(1);
  const [pageSizeUnassigned, setPageSizeUnassignedState] = useState(readPageSize);
  const setPageSizeUnassigned = (value: number) => setPageSizeUnassignedState(writePageSize(value));

  const requestedFilter = searchParams.get('filter');
  const filterActionStatus = requestedFilter === 'current_period' || requestedFilter === 'overdue' || requestedFilter === 'unpaid' || requestedFilter === 'paid' ? requestedFilter : 'all';
  const setFilterActionStatus = (filter: 'all' | 'current_period' | 'overdue' | 'unpaid' | 'paid') => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (filter === 'all') next.delete('filter'); else next.set('filter', filter);
      return next;
    }, { replace: true, preventScrollReset: true });
  };
  const openCash = (customerId: string | null = null) => {
    setCashCustomerId(customerId);
    setIsCashOpen(true);
  };

  useEffect(() => {
    setPageActionable(1);
  }, [currentBillingPeriod, filterActionStatus, search]);

  useEffect(() => {
    setPageUnassigned(1);
  }, [transactions.length]);

  const periodPrescription = useMemo(() => {
    let scheduledAmount = 0;
    let totalSchedules = 0;
    const customerIds = new Set<string>();
    for (const schedule of schedules) {
      if (schedule.status === 'cancelled' || isWaivedSchedule(schedule) || schedule.scheduledAmount <= 0 || getScheduleAccountingPeriod(schedule) !== currentBillingPeriod) continue;
      scheduledAmount += schedule.scheduledAmount;
      totalSchedules += 1;
      customerIds.add(schedule.customerId);
    }
    return { scheduledAmount, totalSchedules, customerIds };
  }, [schedules, currentBillingPeriod]);

  const allPeriodSchedules = useMemo(() => {
    return schedules.filter((s) => {
      const accountingPeriod = getScheduleAccountingPeriod(s);
      const isCurrent = accountingPeriod === currentBillingPeriod;
      const isPastOverdue = accountingPeriod < currentBillingPeriod && isPayableSchedule(s);
      return s.status !== 'cancelled' && (isCurrent || isPastOverdue);
    });
  }, [schedules, currentBillingPeriod]);

  const aggregatedCustomers = useMemo(() => {
    interface CustomerAggregate {
      customerId: string;
      customerName: string;
      customerPhone: string;
      customerIsArchived: boolean;
      deviceNames: Set<string>;
      currentSchedules: PaymentSchedule[];
      pastSchedules: PaymentSchedule[];
    }

    const map = new Map<string, CustomerAggregate>();

    allPeriodSchedules.forEach((s) => {
      if (!map.has(s.customerId)) {
        const cust = allCustomers.find((c) => c.id === s.customerId);
        map.set(s.customerId, {
          customerId: s.customerId,
          customerName: cust?.name || s.customerName || 'Neznámý zákazník',
          customerPhone: cust?.phone || '',
          customerIsArchived: cust?.isArchived ?? s.customerIsArchived ?? false,
          deviceNames: new Set<string>(),
          currentSchedules: [] as typeof schedules,
          pastSchedules: [] as typeof schedules,
        });
      }

      const row = map.get(s.customerId);
      if (!row) return;
      const dev = devices.find((d) => d.id === s.deviceId);
      if (dev) row.deviceNames.add(dev.name);

      if (getScheduleAccountingPeriod(s) === currentBillingPeriod) {
        row.currentSchedules.push(s);
      } else if (getScheduleAccountingPeriod(s) < currentBillingPeriod) {
        row.pastSchedules.push(s);
      }
    });

    const rows = Array.from(map.values()).map((r) => {
      const debtInfo = calculateCustomerDebt(r.customerId, schedules, currentBillingPeriod);
      const currentScheduledAmount = r.currentSchedules.reduce((sum, schedule) => sum + schedule.scheduledAmount, 0);
      const currentBilledSchedules = r.currentSchedules.filter(schedule => schedule.scheduledAmount > 0);
      const currentDeviceCount = new Set(currentBilledSchedules.map(schedule => schedule.deviceId)).size;

      const hasPaidSchedule = r.currentSchedules.some(isActuallyPaidSchedule);
      return {
        ...r,
        deviceNames: Array.from(r.deviceNames),
        ...debtInfo,
        badgeType: debtInfo.totalDebtAmount <= 0 && !hasPaidSchedule ? 'waived' : debtInfo.badgeType,
        currentScheduledAmount,
        currentDeviceCount,
        currentPrescriptionCount: currentBilledSchedules.length,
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
  }, [allPeriodSchedules, allCustomers, devices, schedules, currentBillingPeriod]);

  const displayedCustomers = useMemo(() => {
    return aggregatedCustomers.filter((r) => {
      if (!matchesSearch(search, r.customerName, r.customerPhone, ...r.deviceNames)) return false;
      switch (filterActionStatus) {
        case 'all': return true;
        case 'current_period': return periodPrescription.customerIds.has(r.customerId);
        case 'paid': return r.overallStatus === 'paid';
        case 'overdue': return r.overdueDebtAmount > 0;
        case 'unpaid': return r.inTermDebtAmount > 0;
      }
    });
  }, [aggregatedCustomers, filterActionStatus, periodPrescription, search]);

  const customerCounts = useMemo(() => {
    let overdue = 0;
    let unpaid = 0;
    let paid = 0;

    aggregatedCustomers.forEach((c) => {
      if (c.overdueDebtAmount > 0) overdue++;
      if (c.inTermDebtAmount > 0) unpaid++;
      if (c.totalDebtAmount <= 0) paid++;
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
      overdueAmount += row.overdueDebtAmount;
      inTermAmount += row.inTermDebtAmount;
    });
    return { overdueAmount, inTermAmount };
  }, [aggregatedCustomers]);

  const paginatedActionableCustomers = useMemo(() => {
    const start = (pageActionable - 1) * pageSizeActionable;
    return displayedCustomers.slice(start, start + pageSizeActionable);
  }, [displayedCustomers, pageActionable, pageSizeActionable]);

  const unassignedTransactions = useMemo(() => {
    return transactions
      .filter(canPairPayment)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions]);

  const unassignedListedAmount = useMemo(
    () => unassignedTransactions.reduce((sum, transaction) => sum + unassignedPaymentAmount(transaction), 0),
    [unassignedTransactions],
  );

  const paginatedUnassignedTransactions = useMemo(() => {
    const start = (pageUnassigned - 1) * pageSizeUnassigned;
    return unassignedTransactions.slice(start, start + pageSizeUnassigned);
  }, [unassignedTransactions, pageUnassigned, pageSizeUnassigned]);

  return (
    <div className="workspace-page workspace-main-list dashboard-page overview-workspace">
      <div className="page-heading workspace-list-heading">
        <h2 className="page-title">Přehled plateb</h2>
        <div className="record-actions">
          {can('payments.cash') && <button type="button" className="page-action" onClick={() => openCash()}>
            <Banknote className="w-4 h-4" aria-hidden="true" />
            <span>Přijmout hotovost</span>
          </button>}
          {can('schedules.read') && <Link to="/dashboard/schedules" className="record-action">Předpisy za měsíc</Link>}
        </div>
      </div>

      {/* Interactive 5-tile KPI strip */}
      <section className="panel overflow-hidden" aria-label="Aktuální přehled pohledávek">
        <div className="kpi-strip kpi-strip--5 workspace-list-kpis" role="group" aria-label="Filtrovat přehled podle stavu">
          {([
            {
              id: 'current_period' as const,
              label: `Předepsáno · ${formatPeriod(currentBillingPeriod)}`,
              value: formatCurrency(periodPrescription.scheduledAmount),
              sub: `${czechCount(periodPrescription.totalSchedules, 'předpis', 'předpisy', 'předpisů')} · ${czechCount(periodPrescription.customerIds.size, 'zákazník', 'zákazníci', 'zákazníků')}`,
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
              tone: 'text-ink',
            },
            {
              id: 'paid' as const,
              label: 'Bez dluhu',
              value: String(customerCounts.paid),
              sub: `${aggregatedCustomers.filter(row => row.badgeType === 'paid').length} uhrazeno · ${aggregatedCustomers.filter(row => row.badgeType === 'waived').length} odpuštěno`,
              tone: 'text-ink',
            },
          ]).map((tile) => (
            <button
              key={tile.id}
              type="button"
              aria-pressed={filterActionStatus === tile.id}
              onClick={() => setFilterActionStatus(filterActionStatus === tile.id ? 'all' : tile.id)}
              className="kpi-tile"
            >
              <span className="kpi-label">{tile.label}</span>
              {isLoading ? (
                <Skeleton className="h-6 w-24 my-0.5" />
              ) : (
                <strong className={`kpi-value ${tile.tone}`}>{tile.value}</strong>
              )}
              <span className="kpi-sub">{tile.sub}</span>
            </button>
          ))}

          {/* 5th Tile: Unassigned Bank Payments */}
          <button
            type="button"
            onClick={() => {
              const panel = document.getElementById('unassigned-transactions-panel');
              panel?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
              panel?.focus({ preventScroll: true });
            }}
            className="kpi-tile"
          >
            <span className="kpi-label">Platby k přiřazení</span>
            {isLoading ? (
              <Skeleton className="h-6 w-24 my-0.5" />
            ) : (
              <strong className={`kpi-value ${unassignedTransactions.length > 0 ? 'text-warning' : 'text-ink'}`}>
                {formatCurrency(unassignedListedAmount)}
              </strong>
            )}
            <span className="kpi-sub">
              {czechCount(unassignedTransactions.length, 'platba k dořešení', 'platby k dořešení', 'plateb k dořešení')}
            </span>
          </button>
        </div>
      </section>

      {/* Panel 1: Zákazníci s předpisem nebo dluhem */}
      <section className="panel overflow-hidden dashboard-table-panel workspace-main-list-panel" aria-label="Zákazníci s předpisem nebo dluhem">
        <WorkspaceTableToolbar
          title={filterActionStatus === 'current_period' ? `Zákazníci s předpisem · ${formatPeriod(currentBillingPeriod)}` : 'Zákazníci s předpisem nebo dluhem'}
          count={displayedCustomers.length}
          onReset={filterActionStatus !== 'all' || search ? () => { setFilterActionStatus('all'); setSearch(''); } : undefined}
        >
          <WorkspaceTableSearch label="Hledat zákazníka nebo zařízení v přehledu" placeholder="Hledat zákazníka nebo zařízení…" value={search} onChange={setSearch} />
        </WorkspaceTableToolbar>

        <p className="scroll-hint workspace-list-scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="overflow-x-auto table-sticky-end">
          <table className="data-table dashboard-customers-table text-left border-collapse">
            <colgroup className="dashboard-customer-columns"><col /><col /><col /><col /><col /><col /><col /></colgroup>
            <thead className="border-b border-rule">
              <tr>
                <th>Zákazník</th>
                <th>Zařízení</th>
                <th className="text-center">Předpis ({getMonthNameLower(currentBillingPeriod)})</th>
                <th className="text-center">Dlužno celkem</th>
                <th className="text-center">Stav</th>
                <th className="text-center">Nejstarší dluh</th>
                <th className="text-center">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink-secondary">
              {isLoading ? (
                Array.from({ length: 3 }, (_, index) => (
                  <tr key={index}>
                    {Array.from({ length: 7 }, (_, column) => (
                      <td key={column}><Skeleton className="h-5 w-full" /></td>
                    ))}
                  </tr>
                ))
              ) : displayedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
                    <CheckCircle2 className="w-6 h-6 text-success mx-auto mb-2" />
                    <span className="text-sm">V tomto filtru se nenachází žádní zákazníci.</span>
                  </td>
                </tr>
              ) : (
                paginatedActionableCustomers.map((row) => {
                  const isOverdue = row.overallStatus === 'overdue';
                  const isArchived = row.customerIsArchived;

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
                      className={`group cursor-pointer hover:bg-surface-subtle transition-colors duration-150 ${isOverdue ? 'dashboard-row-overdue' : ''}`}
                    >
                      <td className="align-middle">
                        <button
                          type="button"
                          className="record-table-link"
                          title={row.customerName}
                          onClick={event => {
                            event.stopPropagation();
                            navigateToCustomer(row.customerId, isOverdue ? 'unpaid' : 'all');
                          }}
                        >
                          {row.customerName}
                        </button>
                        {isArchived && <span className="ml-1 text-xs text-muted">Archivován</span>}
                        <div className="text-xs text-muted tabular-nums truncate mt-px">
                          {row.customerPhone ? formatPhone(row.customerPhone) || '—' : '—'}
                        </div>
                      </td>

                      <td data-label="Zařízení" className="align-middle">
                        {row.deviceNames.length > 0 ? (
                          <div className="flex flex-col gap-px min-w-0">
                            <span className="block truncate font-medium text-ink text-sm" title={row.deviceNames.join(', ')}>
                              {row.deviceNames.join(', ')}
                            </span>
                            {(row.currentDeviceCount > 1 || row.currentPrescriptionCount > 1) && (
                              <span className="w-fit whitespace-nowrap rounded bg-surface-subtle border border-rule px-1.5 py-0 leading-[1.35] text-xs text-ink-secondary font-medium tabular-nums">
                                {czechCount(row.currentDeviceCount, 'zařízení', 'zařízení', 'zařízení')} / {czechCount(row.currentPrescriptionCount, 'předpis', 'předpisy', 'předpisů')}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted text-xs">Neuvedeno</span>
                        )}
                      </td>

                      <td data-label={`Předpis (${getMonthNameLower(currentBillingPeriod)})`} className="text-center align-middle">
                        {row.currentScheduledAmount > 0 ? (
                          <span className="tabular-nums font-semibold text-ink text-md">
                            {formatCurrency(row.currentScheduledAmount)}
                          </span>
                        ) : (
                          <span className="tabular-nums text-muted font-normal text-xs">0 Kč</span>
                        )}
                      </td>

                      <td data-label="Dlužno celkem" className="text-center align-middle">
                        {row.totalDebtAmount > 0 ? (
                          <span className={`tabular-nums font-semibold text-md ${isOverdue ? 'text-danger' : 'text-ink'}`}>
                            {formatCurrency(row.totalDebtAmount)}
                          </span>
                        ) : (
                          <span className="tabular-nums text-muted font-normal text-xs">0 Kč</span>
                        )}
                      </td>

                      <td className="text-center align-middle">
                        {row.badgeType === 'past_overdue' ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigateToCustomer(row.customerId, 'unpaid');
                            }}
                            title={`Dluží z minulosti, ${row.pastOverdueCount}×`}
                            className="ui-status-pill bg-danger-soft text-danger border-danger-border hover:underline cursor-pointer"
                          >
                            <span>Dluží z minulosti, {row.pastOverdueCount}×</span>
                          </button>
                        ) : row.badgeType === 'current_overdue' ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigateToCustomer(row.customerId, 'unpaid');
                            }}
                            title="Po splatnosti"
                            className="ui-status-pill bg-danger-soft text-danger border-danger-border hover:underline cursor-pointer"
                          >
                            <span>Po splatnosti</span>
                          </button>
                        ) : row.badgeType === 'in_term' ? (
                          <span
                            title={row.currentDueDate ? `V termínu do ${formatDueDateShort(row.currentDueDate)}` : 'V termínu'}
                            className="ui-status-pill bg-surface-subtle text-ink-secondary border-rule"
                          >
                            <span>
                              {row.currentDueDate
                                ? `V termínu do ${formatDueDateShort(row.currentDueDate)}`
                                : 'V termínu'}
                            </span>
                          </span>
                        ) : row.badgeType === 'waived' ? (
                          <span className="ui-status-pill bg-surface-subtle text-ink-secondary border-rule">Odpuštěno / Neúčtováno</span>
                        ) : (
                          <span title="Uhrazeno" className="ui-status-pill bg-success-soft text-success border-success-border/60">
                            <span>Uhrazeno</span>
                          </span>
                        )}
                      </td>

                      <td data-label="Nejstarší dluh" className="text-xs text-center align-middle tabular-nums text-ink-secondary">
                        {row.oldestDebtPeriod ? formatPeriod(row.oldestDebtPeriod) : '—'}
                      </td>

                      <td className="dashboard-row-action text-center align-middle">
                        {can('payments.cash') && row.totalDebtAmount > 0 && !isArchived && (
                          <button
                            type="button"
                            className="record-action"
                            onClick={event => {
                              event.stopPropagation();
                              openCash(row.customerId);
                            }}
                          >
                            <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Přijmout hotovost</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          className="customer-ledger-pagination"
          currentPage={pageActionable}
          totalItems={displayedCustomers.length}
          pageSize={pageSizeActionable}
          onPageChange={setPageActionable}
          onPageSizeChange={setPageSizeActionable}
          itemLabel="zákazníků"
        />
      </section>

      {/* Panel 2: Platby k vyřešení a schválení párování */}
      <section
        id="unassigned-transactions-panel"
        tabIndex={-1}
        aria-label="Platby k přiřazení"
        className="panel dashboard-table-panel dashboard-queue-panel overflow-hidden"
      >
        <header className="section-toolbar">
          <div className="section-toolbar-row">
            <div className="section-toolbar-title">
              <h3>Platby k přiřazení</h3>
              <span className="section-count-pill">{unassignedTransactions.length}</span>
            </div>
          </div>
        </header>

        <p className="scroll-hint dashboard-queue-scroll-hint">Tabulku lze posouvat do strany.</p>
        <div className="overflow-x-auto table-sticky-end">
          <table className="data-table dashboard-queue-table text-left border-collapse">
            <colgroup className="dashboard-queue-columns"><col /><col /><col /><col /><col /><col /></colgroup>
            <thead className="border-b border-rule">
              <tr>
                <th>Datum</th>
                <th className="text-center">Částka</th>
                <th>Protiúčet plátce</th>
                <th className="text-center">Stav a návrh párování</th>
                <th>VS / Zpráva</th>
                <th className="text-center">Akce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ink-secondary">
              {isLoading ? (
                Array.from({ length: 3 }, (_, index) => (
                  <tr key={index}>
                    {Array.from({ length: 6 }, (_, column) => (
                      <td key={column}><Skeleton className="h-5 w-full" /></td>
                    ))}
                  </tr>
                ))
              ) : unassignedTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted">
                    <CheckCircle2 className="w-6 h-6 text-success mx-auto mb-2" />
                    <span className="text-sm">Všechny příchozí platby jsou kompletně spárovány.</span>
                  </td>
                </tr>
              ) : (
                paginatedUnassignedTransactions.map((tx) => {
                  const candidate = tx.matchSuggestion;
                  return (
                    <tr
                      key={tx.id}
                      onClick={can('payments.pair') ? () => setPairingTransaction(tx) : undefined}
                      tabIndex={can('payments.pair') ? 0 : undefined}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          if (can('payments.pair')) setPairingTransaction(tx);
                        }
                      }}
                      className="hover:bg-surface-subtle cursor-pointer transition-colors"
                    >
                      <td data-label="Datum" className="tabular-nums font-medium text-ink text-sm align-middle">
                        {formatDate(tx.date)}
                      </td>

                      <td data-label="Částka" className="text-center font-semibold text-ink text-md tabular-nums align-middle">
                        {formatCurrency(tx.amount)}
                      </td>

                      <td data-label="Protiúčet plátce" className="align-middle min-w-0">
                        <span className="tabular-nums font-semibold text-ink text-sm block truncate" title={tx.counterAccount || undefined}>
                          {tx.counterAccount || 'Neznámý účet'}
                        </span>
                        {tx.counterAccountName && (
                          <span className="text-xs text-muted block truncate mt-px" title={tx.counterAccountName}>{tx.counterAccountName}</span>
                        )}
                      </td>

                      <td data-label="Stav a návrh párování" className="text-center align-middle min-w-0">
                        <div className="inline-flex flex-col items-start justify-center gap-0.5 max-w-full min-w-0 text-left md:items-center md:text-center">
                          <StatusBadge type="transaction" status={tx.status} size="sm" />
                          {candidate && (
                            <span className="text-xs text-muted leading-tight truncate max-w-full" title={`Návrh: ${candidate.customerName}`}>
                              Návrh: {candidate.customerName}
                            </span>
                          )}
                        </div>
                      </td>

                      <td data-label="VS / Zpráva" className="align-middle min-w-0">
                        <span className="tabular-nums font-semibold text-ink-secondary block truncate text-xs">
                          {tx.vs ? `VS ${tx.vs}` : <span className="text-muted font-normal">Bez VS</span>}
                        </span>
                        {tx.message && (
                          <span className="text-xs text-muted truncate max-w-full block mt-px" title={tx.message}>
                            {tx.message}
                          </span>
                        )}
                      </td>

                      <td className="text-center align-middle">
                        {can('payments.pair') && <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setPairingTransaction(tx);
                          }}
                          className="record-action"
                        >
                          <LinkIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{tx.status === 'requires_confirmation' ? 'Zkontrolovat a spárovat' : tx.status === 'partially_allocated' ? 'Dořešit párování' : 'Přiřadit'}</span>
                        </button>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          className="customer-ledger-pagination"
          currentPage={pageUnassigned}
          totalItems={unassignedTransactions.length}
          pageSize={pageSizeUnassigned}
          onPageChange={setPageUnassigned}
          onPageSizeChange={setPageSizeUnassigned}
          itemLabel="plateb k vyřešení"
        />
      </section>

      {isCashOpen && (
        <CashPaymentModal
          isOpen
          initialCustomerId={cashCustomerId}
          onClose={() => {
            setIsCashOpen(false);
            setCashCustomerId(null);
          }}
        />
      )}
    </div>
  );
};
