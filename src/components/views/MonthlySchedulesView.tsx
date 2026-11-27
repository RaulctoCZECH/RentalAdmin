import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { readPageSize, writePageSize } from '../../utils/pageSize';
import { czechCount } from '../../utils/formatters';
import { matchesSearch } from '../../utils/search';
import { getScheduleAccountingPeriod, getScheduleEffectiveStatus } from '../../utils/financeUtils';
import { useConfirmation } from '../common/ConfirmDialog';
import { StatusBadge } from '../common/StatusBadge';
import { TablePagination } from '../common/TablePagination';
import { WorkspaceTableSearch, WorkspaceTableToolbar } from '../common/WorkspaceTableToolbar';
import { cents, decimal } from '../../../server/src/shared/money';
import './overview-workspace.css';
import './monthly-schedules.css';

export default function MonthlySchedulesView() {
  const { schedules, customers, devices, currentBillingPeriod, formatCurrency, formatDate, formatPeriod,
    setSelectedScheduleId, refreshFinanceData, addToast } = useApp();
  const confirm = useConfirmation();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') ?? currentBillingPeriod;
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const [pageSize, setPageSize] = useState(readPageSize);
  const [preparing, setPreparing] = useState(false);

  const activeMonth = useRef<string | null>(null);
  useEffect(() => {
    activeMonth.current = month;
    return () => { activeMonth.current = null; };
  }, [month]);

  const rows = useMemo(() => {
    const people = new Map(customers.map(customer => [customer.id, customer.name]));
    const equipment = new Map(devices.map(device => [device.id, device]));
    return schedules.filter(schedule => getScheduleAccountingPeriod(schedule) === month).map(schedule => ({
      schedule,
      customer: people.get(schedule.customerId) || 'Neznámý zákazník',
      device: equipment.get(schedule.deviceId),
    })).sort((a, b) => a.customer.localeCompare(b.customer, 'cs') || a.schedule.dueDate.localeCompare(b.schedule.dueDate) || a.schedule.id.localeCompare(b.schedule.id));
  }, [schedules, customers, devices, month]);
  const totals = rows.reduce((sum, { schedule }) => {
    if (schedule.status !== 'cancelled') {
      sum.scheduled += cents(schedule.scheduledAmount);
      sum.paid += cents(schedule.paidAmount);
      sum.remaining += cents(schedule.remainingAmount);
    }
    return sum;
  }, { scheduled: 0n, paid: 0n, remaining: 0n });
  const filtered = rows.filter(({ schedule, customer, device }) =>
    matchesSearch(search, customer, device?.name, device?.code, schedule.invoiceNumber, schedule.vs));
  const offset = (Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize))) - 1) * pageSize;

  function filter(key: string, value: string) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (key !== 'page') next.delete('page');
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true, preventScrollReset: true });
  }

  async function prepareMonth() {
    setPreparing(true);
    try {
      const preview = await apiClient.billing.previewPeriod(month);
      if (activeMonth.current !== month) return;
      if (!preview.created && !Number(preview.creditApplied)) {
        addToast('Předpisy jsou pro toto období připravené.', 'info');
        return;
      }
      if (!await confirm({
        title: `Připravit předpisy pro ${formatPeriod(month)}?`,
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

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > currentBillingPeriod) {
    return <Navigate to="/dashboard/schedules" replace />;
  }

  return (
    <div className="workspace-page monthly-schedules">
      <Link className="record-back-link" to="/dashboard"><ArrowLeft size={14} aria-hidden="true" />Zpět na přehled</Link>
      <div className="page-heading">
        <h2 className="page-title">Předpisy za měsíc</h2>
        <div className="record-actions">
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary">
            Období
            <input type="month" aria-label="Období předpisů" className="form-control border border-rule-strong bg-surface px-2 text-ink"
              value={month} max={currentBillingPeriod} disabled={preparing}
              onChange={event => { if (event.target.value && event.target.validity.valid) filter('month', event.target.value); }} />
          </label>
          <button className="page-action" type="button" disabled={preparing} aria-busy={preparing} onClick={prepareMonth}>
            {preparing ? 'Připravuji…' : 'Vytvořit chybějící předpisy'}
          </button>
        </div>
      </div>
      <dl className="monthly-totals panel" aria-label="Souhrn platných předpisů v období">
        {([['Předepsáno', totals.scheduled], ['Uhrazeno dosud', totals.paid], ['Zbývá k úhradě', totals.remaining]] as const).map(([label, amount]) => (
          <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="font-semibold tabular-nums">{formatCurrency(Number(decimal(amount)))}</dd></div>
        ))}
      </dl>
      <section className="panel overflow-hidden">
        <WorkspaceTableToolbar title="Předpisy" count={filtered.length} onReset={search ? () => filter('q', '') : undefined}>
          <WorkspaceTableSearch label="Hledat v měsíčních předpisech" placeholder="Zákazník, zařízení, doklad nebo VS…" value={search} onChange={value => filter('q', value)} />
        </WorkspaceTableToolbar>
        <div className="overflow-x-auto">
          <table className="data-table monthly-schedules-table">
            <thead><tr><th>Zákazník / předpis</th><th>Zařízení</th><th>Splatnost</th><th>Předepsáno</th><th>Zbývá</th><th>Stav</th></tr></thead>
            <tbody className="divide-y divide-rule">
              {filtered.slice(offset, offset + pageSize).map(({ schedule, customer, device }) => (
                <tr key={schedule.id} onClick={() => setSelectedScheduleId(schedule.id)} className="cursor-pointer hover:bg-surface-subtle">
                  <td><button type="button" className="record-table-link" onClick={event => { event.stopPropagation(); setSelectedScheduleId(schedule.id); }}>{customer}</button>
                    <span className="record-row-context">{schedule.invoiceNumber || formatPeriod(schedule.period)}</span></td>
                  <td data-label="Zařízení">{device?.name || '—'}</td>
                  <td data-label="Splatnost">{formatDate(schedule.dueDate)}</td>
                  <td data-label="Předepsáno">{formatCurrency(schedule.scheduledAmount)}</td>
                  <td data-label="Zbývá">{schedule.status === 'cancelled' ? '—' : formatCurrency(schedule.remainingAmount)}</td>
                  <td data-label="Stav"><StatusBadge type="schedule" status={getScheduleEffectiveStatus(schedule)} period={schedule.period} dueDate={schedule.dueDate} isPrepaid={schedule.isPrepaid} scheduledAmount={schedule.scheduledAmount} /></td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={6} className="text-center text-muted">{search ? 'Žádný předpis neodpovídá hledání.' : 'V tomto měsíci nejsou žádné předpisy.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <TablePagination className="customer-ledger-pagination" totalItems={filtered.length} currentPage={page} pageSize={pageSize}
          onPageChange={value => filter('page', value > 1 ? String(value) : '')}
          onPageSizeChange={value => { setPageSize(writePageSize(value)); filter('page', ''); }} itemLabel="předpisů" />
      </section>
    </div>
  );
}
