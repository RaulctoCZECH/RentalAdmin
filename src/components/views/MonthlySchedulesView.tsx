import { clickableRow } from '../../utils/clickableRow';
import { useListSearchDraft } from '../../hooks/useListSearchDraft';
import { useListSearchParams } from '../../hooks/useListSearchParams';
import { sortRows } from '../../hooks/useTableSort';
import { SortableHeader } from '../common/SortableHeader';
import { useCan } from '../../context/AuthContext';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { readPageSize, writePageSize } from '../../utils/pageSize';
import { czechCount } from '../../utils/formatters';
import { matchesSearch } from '../../utils/search';
import { getScheduleAccountingPeriod, getScheduleEffectiveStatus, isActuallyPaidSchedule, isPayableSchedule } from '../../utils/financeUtils';
import { statusPresentation } from '../../utils/statusPresentation';
import { useConfirmation } from '../common/ConfirmDialog';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { WorkspaceTableSearch, WorkspaceTableToolbar } from '../common/WorkspaceTableToolbar';
import { Skeleton } from '../ui/Skeleton';
import { FilterSelect } from '../ui/FilterSelect';
import { cents, decimal } from '../../../server/src/shared/money';
import './overview-workspace.css';
import './list-workspace.css';
import './monthly-schedules.css';

function shiftYearMonth(ym: string, delta: number): string {
  const [year, mon] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function MonthlySchedulesView() {
  const can = useCan();
  const mayGenerate = can('schedules.generate');
  const { isLoading, schedules, allCustomers, devices, currentBillingPeriod, formatCurrency, formatDate, formatPeriod,
    setSelectedScheduleId, refreshFinanceData, addToast } = useApp();
  const confirm = useConfirmation();
  const columns = [
    ['customer', 'Zákazník / předpis', '24%', 'left'],
    ['device', 'Zařízení', '21%', 'left'],
    ['dueDate', 'Splatnost', '13%', 'left'],
    ['scheduled', 'Předepsáno', '13%', 'center'],
    ['remaining', 'Zbývá', '11%', 'center'],
    ['status', 'Stav', '18%', 'center'],
  ] as const;
  const list = useListSearchParams(columns.map(column => column[0]), true);
  const { sort, toggleSort, page } = list;
  const month = list.get('month') || currentBillingPeriod;
  const search = list.get('q');
  const searchDraft = useListSearchDraft(search, value => filter('q', value));
  const statusFilter = list.choice('status', ['unpaid', 'overdue', 'paid', 'all'] as const, 'all');
  const [pageSize, setPageSize] = useState(readPageSize);
  const [preparing, setPreparing] = useState(false);
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= currentBillingPeriod;

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      set.add(shiftYearMonth(currentBillingPeriod, -i));
    }
    schedules.forEach((s) => {
      const p = getScheduleAccountingPeriod(s);
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p) && p <= currentBillingPeriod) set.add(p);
    });
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= currentBillingPeriod) {
      set.add(month);
    }
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [schedules, currentBillingPeriod, month]);

  const activeMonth = useRef<string | null>(null);
  useEffect(() => {
    activeMonth.current = month;
    return () => { activeMonth.current = null; };
  }, [month]);

  const rows = useMemo(() => {
    const people = new Map(allCustomers.map(customer => [customer.id, customer]));
    const equipment = new Map(devices.map(device => [device.id, device]));
    return schedules.filter(schedule => getScheduleAccountingPeriod(schedule) === month).map(schedule => {
      const cust = people.get(schedule.customerId);
      return {
        schedule,
        customer: cust?.name || schedule.customerName || 'Neznámý zákazník',
        isCustomerArchived: cust?.isArchived ?? schedule.customerIsArchived ?? false,
        device: equipment.get(schedule.deviceId),
      };
    }).sort((a, b) => a.customer.localeCompare(b.customer, 'cs') || a.schedule.dueDate.localeCompare(b.schedule.dueDate) || a.schedule.id.localeCompare(b.schedule.id));
  }, [schedules, allCustomers, devices, month]);
  const totals = rows.reduce((sum, { schedule }) => {
    if (schedule.status !== 'cancelled') {
      sum.scheduled += cents(schedule.scheduledAmount);
      sum.paid += cents(schedule.paidAmount);
      sum.remaining += cents(schedule.remainingAmount);
      if (isPayableSchedule(schedule) && getScheduleEffectiveStatus(schedule) === 'overdue') {
        sum.hasOverdue = true;
      }
    }
    return sum;
  }, { scheduled: 0n, paid: 0n, remaining: 0n, hasOverdue: false });
  const statusSortRank: Record<string, number> = {
    overdue: 0,
    partially_paid: 1,
    unpaid: 2,
    pending: 2,
    future: 3,
    prepaid: 4,
    paid: 5,
    waived: 6,
    cancelled: 7,
  };
  const getScheduleSortKey = (schedule: (typeof rows)[number]['schedule']) => {
    const effective = getScheduleEffectiveStatus(schedule);
    return schedule.status !== 'cancelled' && schedule.scheduledAmount === 0 ? 'waived' : effective;
  };
  const filtered = rows.filter(({ schedule, customer, device }) => {
    if (!matchesSearch(search, customer, device?.name, device?.code, schedule.invoiceNumber, schedule.vs)) {
      return false;
    }
    if (statusFilter === 'unpaid') return isPayableSchedule(schedule);
    if (statusFilter === 'overdue') return getScheduleEffectiveStatus(schedule) === 'overdue';
    if (statusFilter === 'paid') return isActuallyPaidSchedule(schedule);
    return true;
  });
  const sorted = sortRows(filtered, sort, {
    customer: row => row.customer,
    device: row => row.device?.name,
    dueDate: row => row.schedule.dueDate,
    scheduled: row => row.schedule.scheduledAmount,
    remaining: row => row.schedule.status === 'cancelled' ? null : row.schedule.remainingAmount,
    status: row => {
      const key = getScheduleSortKey(row.schedule);
      const rank = statusSortRank[key] ?? 99;
      return `${String(rank).padStart(2, '0')}-${statusPresentation.schedule[key]?.label ?? key}`;
    },
  });
  const offset = (Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize))) - 1) * pageSize;

  function filter(key: string, value: string) {
    list.update({ [key]: value }, key !== 'page');
  }

  async function prepareMonth() {
    if (isLoading || preparing) return;
    setPreparing(true);
    try {
      const preview = await apiClient.billing.previewPeriod(month);
      if (activeMonth.current !== month) return;
      if (!preview.created && !Number(preview.creditApplied)) {
        addToast('Předpisy jsou pro toto období připravené.', 'info');
        return;
      }
      if (!await confirm({
        title: `Zpracovat měsíc ${formatPeriod(month)}?`,
        message: `Nové předpisy: ${preview.created} za ${formatCurrency(Number(preview.scheduledAmount))}. Z kreditu se použije ${formatCurrency(Number(preview.creditApplied))}. Starší dluh má přednost. Částky se při potvrzení znovu ověří.`,
        confirmLabel: 'Připravit období',
        tone: 'primary',
      }) || activeMonth.current !== month) return;
      const result = await apiClient.billing.ensurePeriod(month);
      addToast(`Předpisy připraveny. Vytvořeno: ${czechCount(result.created, 'předpis', 'předpisy', 'předpisů')}. Použitý kredit: ${formatCurrency(Number(result.creditApplied))}.`, 'success');
      try {
        await refreshFinanceData();
      } catch {
        addToast('Období bylo připraveno. Pro načtení nových zůstatků obnovte stránku.', 'error');
      }
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'Předpisy se nepodařilo připravit.', 'error');
    } finally {
      setPreparing(false);
    }
  }

  if (!validMonth) {
    return <Navigate to="/dashboard/schedules" replace />;
  }

  return (
    <div className="workspace-page monthly-schedules">
      {can('overview') && (
        <Link className="record-back-link lg:hidden" to="/dashboard"><ArrowLeft size={14} aria-hidden="true" />Zpět na přehled</Link>
      )}
      <div className="page-heading">
        <h2 className="page-title workspace-heading-mirror">Předpisy za měsíc</h2>
        <div className="record-actions">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label="Předchozí měsíc"
              disabled={preparing}
              onClick={() => filter('month', shiftYearMonth(month, -1))}
              className="inline-flex size-11 sm:size-[2.125rem] items-center justify-center rounded-control border border-field-border bg-surface text-ink-secondary hover:bg-surface-subtle hover:text-ink disabled:opacity-55"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <FilterSelect
              aria-label="Období předpisů"
              disabled={preparing}
              value={month}
              className="[&_.select-trigger]:!h-[2.125rem] [&_.select-trigger]:!min-h-[2.125rem]"
              onChange={event => filter('month', event.target.value)}
            >
              {monthOptions.map(m => (
                <option key={m} value={m}>{formatPeriod(m)}</option>
              ))}
            </FilterSelect>
            <button
              type="button"
              aria-label="Následující měsíc"
              disabled={preparing || month >= currentBillingPeriod}
              onClick={() => filter('month', shiftYearMonth(month, 1))}
              className="inline-flex size-11 sm:size-[2.125rem] items-center justify-center rounded-control border border-field-border bg-surface text-ink-secondary hover:bg-surface-subtle hover:text-ink disabled:opacity-55"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          {mayGenerate && <button className="page-action" type="button" disabled={preparing || isLoading} aria-busy={preparing} onClick={prepareMonth}>
            {preparing ? 'Připravuji…' : 'Zpracovat měsíc (předpisy a kredit)'}
          </button>}
        </div>
      </div>
      <section aria-labelledby="monthly-summary-heading">
      <h3 id="monthly-summary-heading" className="mb-1.5 text-xs font-semibold text-ink-secondary">Souhrn platných předpisů za celý měsíc</h3>
      <dl className="monthly-totals panel">
        {([
          ['Předepsáno', totals.scheduled, 'text-ink'],
          ['Uhrazeno dosud', totals.paid, totals.paid > 0n ? 'text-success' : 'text-ink'],
          ['Zbývá k úhradě', totals.remaining, totals.remaining > 0n && totals.hasOverdue ? 'text-danger' : 'text-ink'],
        ] as const).map(([label, amount, tone]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className={`text-xl font-semibold tabular-nums mt-0.5 ${tone}`}>{formatCurrency(Number(decimal(amount)))}</dd>
          </div>
        ))}
      </dl>
      </section>
      <section className="panel overflow-hidden">
        <WorkspaceTableToolbar
          title="Předpisy"
          count={filtered.length}
          onReset={searchDraft.draft || search || statusFilter !== 'all' ? () => {
            searchDraft.reset();
            list.update({ q: '', status: '' });
          } : undefined}
        >
          <div className="customer-ledger-segments" role="group" aria-label="Stav předpisů">
            {([
              ['all', 'Vše'],
              ['unpaid', 'K úhradě'],
              ['overdue', 'Po splatnosti'],
              ['paid', 'Zaplacené'],
            ] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={statusFilter === id} onClick={() => filter('status', id === 'all' ? '' : id)}>
                {label}
              </button>
            ))}
          </div>
          <WorkspaceTableSearch label="Hledat v měsíčních předpisech" placeholder="Zákazník, zařízení, doklad nebo VS…" value={searchDraft.draft} onChange={searchDraft.change} />
        </WorkspaceTableToolbar>
        <div className="list-mobile-sort" role="group" aria-label="Řazení předpisů">
          <span>Řadit:</span>
          {columns.map(([key, label]) => <button key={key} type="button" aria-pressed={sort?.key === key} onClick={() => toggleSort(key)}>
            {key === 'customer' ? 'Zákazník' : label}{sort?.key === key && <span aria-label={sort.direction === 'asc' ? 'vzestupně' : 'sestupně'}>{sort.direction === 'asc' ? '↑' : '↓'}</span>}
          </button>)}
        </div>
        <div className="overflow-x-auto">
          <table className="data-table monthly-schedules-table">
            <colgroup>{columns.map(([key, , width]) => <col key={key} style={{ width }} />)}</colgroup>
            <thead><tr>{columns.map(([key, label, , align]) => <SortableHeader key={key} label={label} active={sort?.key === key} direction={sort?.direction ?? 'asc'} align={align} onClick={() => toggleSort(key)} />)}</tr></thead>
            <tbody className="divide-y divide-rule" aria-busy={isLoading}>
              {isLoading ? Array.from({ length: 5 }, (_, row) => (
                <tr key={row}>{columns.map(([key]) => <td key={key}><Skeleton className="h-5 w-full" /></td>)}</tr>
              )) : sorted.slice(offset, offset + pageSize).map(({ schedule, customer, isCustomerArchived, device }) => (
                <tr key={schedule.id} {...clickableRow(() => setSelectedScheduleId(schedule.id))} className="cursor-pointer hover:bg-surface-subtle">
                  <td>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button type="button" className="record-table-link min-w-0" onClick={event => { event.stopPropagation(); setSelectedScheduleId(schedule.id); }}>{customer}</button>
                      {isCustomerArchived && <span className="shrink-0 text-xs text-muted">Archivován</span>}
                    </div>
                    <span className="record-row-context">{schedule.invoiceNumber || formatPeriod(schedule.period)}</span></td>
                  <td data-label="Zařízení">{device?.name || '-'}</td>
                  <td data-label="Splatnost">{formatDate(schedule.dueDate)}</td>
                  <td data-label="Předepsáno">{formatCurrency(schedule.scheduledAmount)}</td>
                  <td data-label="Zbývá">{schedule.status === 'cancelled' ? '-' : formatCurrency(schedule.remainingAmount)}</td>
                  <td data-label="Stav"><StatusBadge type="schedule" status={getScheduleEffectiveStatus(schedule)} period={schedule.period} dueDate={schedule.dueDate} isPrepaid={schedule.isPrepaid} scheduledAmount={schedule.scheduledAmount} /></td>
                </tr>
              ))}
              {!isLoading && !filtered.length && <tr><td colSpan={6} className="monthly-empty text-center text-muted">{rows.length === 0 ? 'V tomto měsíci nejsou žádné předpisy.' : search && statusFilter !== 'all' ? 'Žádný předpis neodpovídá hledání a zvolenému stavu.' : statusFilter !== 'all' ? 'Žádný předpis nemá zvolený stav.' : 'Žádný předpis neodpovídá hledání.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <TablePagination className="customer-ledger-pagination" totalItems={filtered.length} currentPage={page} isLoading={isLoading} pageSize={pageSize}
          onPageChange={value => filter('page', value > 1 ? String(value) : '')}
          onPageSizeChange={value => setPageSize(writePageSize(value))} itemLabel="předpisů" />
      </section>
    </div>
  );
}
