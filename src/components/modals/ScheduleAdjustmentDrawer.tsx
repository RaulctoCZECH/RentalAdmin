import { useRef, useState, type FormEvent } from 'react';
import { WorkspaceDrawerLayer } from './WorkspaceDrawerLayer';
import { ArrowLeft, Check, Percent, X } from 'lucide-react';
import type { PaymentSchedule } from '../../types';
import { useApp } from '../../context/AppContext';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { scheduleAdjustmentSchema } from '../../../server/src/shared/contracts';
import { cents, decimal, maxCents } from '../../../server/src/shared/money';
import { getErrorMessage } from '../../utils/errors';
import { formatScheduleLabel } from '../../utils/financeUtils';
import { Button } from '../ui/Button';
import './modal-workspace.css';

export function ScheduleAdjustmentDrawer({ schedule, onClose }: { schedule: PaymentSchedule; onClose: () => void }) {
  const { adjustSchedule, customers, devices, formatCurrency, formatPeriod } = useApp();
  const [kind, setKind] = useState<'discount' | 'writeoff'>('discount');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [showValidation, setShowValidation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(drawerRef, () => { if (!submitting.current) onClose(); }, true, undefined, true, true);
  const requestClose = () => { if (!submitting.current) void confirmClose(); };
  useOnClickOutside(drawerRef, requestClose);
  useOnEscape(requestClose);
  const effectiveAmount = kind === 'writeoff' ? String(schedule.remainingAmount) : amount;
  const input = scheduleAdjustmentSchema.safeParse({ kind, amount: effectiveAmount, reason, expectedRemainingAmount: schedule.remainingAmount });
  const validAmount = /^\d+$/.test(effectiveAmount) && Number(effectiveAmount) > 0 && Number(effectiveAmount) <= schedule.remainingAmount;
  const amountError = validAmount ? '' : Number(effectiveAmount) > schedule.remainingAmount
    ? 'Částka nesmí převýšit nedoplatek.' : 'Zadejte částku v celých korunách vyšší než nula.';
  const reasonError = !input.success ? input.error.issues.find(issue => issue.path[0] === 'reason')?.message : undefined;
  const reduction = validAmount ? cents(effectiveAmount) : 0n;
  const remainingAfter = Number(decimal(maxCents(0n, cents(schedule.remainingAmount) - reduction)));
  const customer = customers.find(c => c.id === schedule.customerId);
  const device = devices.find(d => d.id === schedule.deviceId);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!input.success || !validAmount) {
      setShowValidation(true);
      if (amountError || reasonError) {
        drawerRef.current?.querySelector<HTMLElement>(amountError ? '#schedule-adjustment-amount' : '#schedule-adjustment-reason')?.focus();
      } else if (!input.success) {
        setError(input.error.issues[0]?.message ?? 'Zkontrolujte zadané údaje.');
      }
      return;
    }
    submitting.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      await adjustSchedule(schedule.id, input.data);
      confirmClose.markClean();
      onClose();
    } catch (failure) {
      setError(getErrorMessage(failure));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <WorkspaceDrawerLayer>
    <div ref={drawerRef} role="dialog" aria-modal="true" aria-labelledby="schedule-adjustment-title" aria-describedby="schedule-adjustment-scope" className="workspace-drawer workspace-drawer--compact">
      <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20"><Percent className="w-4 h-4" aria-hidden="true" /></div>
          <div><h2 id="schedule-adjustment-title" className="text-base font-semibold text-ink">Odpis / sleva</h2><p className="text-xs text-muted mt-0.5">{formatScheduleLabel(schedule, formatPeriod)}</p></div>
        </div>
        <button type="button" onClick={requestClose} disabled={isSubmitting} aria-label="Zavřít odpis / slevu" className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover cursor-pointer disabled:opacity-50"><X className="w-4 h-4" aria-hidden="true" /></button>
      </div>
      <form onSubmit={submit} className="flex flex-col flex-1 min-h-0" noValidate aria-busy={isSubmitting}>
        <div className="dialog-body flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs">
          <div className="space-y-1"><p className="font-semibold text-ink">{customer?.name || 'Zákazník'}{device && `, ${device.name}`}</p><p id="schedule-adjustment-scope" className="text-ink-secondary leading-relaxed">Úprava sníží pouze tento předpis; ostatní měsíce a přijaté platby zůstávají beze změny.</p></div>
          <fieldset disabled={isSubmitting} className="space-y-3">
            <legend className="font-semibold text-ink mb-2">Co chcete upravit?</legend>
            <label className={`flex gap-2.5 p-3 rounded-panel border cursor-pointer ${kind === 'discount' ? 'border-primary bg-primary-soft/40' : 'border-rule'}`}><input type="radio" name="adjustment-kind" value="discount" checked={kind === 'discount'} onChange={() => { setKind('discount'); setError(null); }} className="mt-0.5 accent-primary" /><span><strong className="block text-ink">Sleva / částečný odpis</strong><span className="block text-muted mt-1">Snížit nedoplatek o dohodnutou částku.</span></span></label>
            <label className={`flex gap-2.5 p-3 rounded-panel border cursor-pointer ${kind === 'writeoff' ? 'border-primary bg-primary-soft/40' : 'border-rule'}`}><input type="radio" name="adjustment-kind" value="writeoff" checked={kind === 'writeoff'} onChange={() => { setKind('writeoff'); setError(null); }} className="mt-0.5 accent-primary" /><span><strong className="block text-ink">Odepsat celý nedoplatek</strong><span className="block text-muted mt-1">Prominout zbývajících {formatCurrency(schedule.remainingAmount)}.</span></span></label>
            <div><label htmlFor="schedule-adjustment-amount" className="block text-ink-secondary font-semibold mb-1.5">{kind === 'discount' ? 'Výše slevy / odpisu (Kč)' : 'Částka k odpisu (Kč)'} <span className="text-danger">*</span></label><input id="schedule-adjustment-amount" data-initial-focus={kind === 'discount' ? 'true' : undefined} name="amount" type="text" inputMode="numeric" value={effectiveAmount} readOnly={kind === 'writeoff'} onChange={event => { setAmount(event.target.value); setError(null); }} aria-invalid={showValidation && Boolean(amountError)} aria-describedby={showValidation && amountError ? 'schedule-adjustment-limit schedule-adjustment-amount-error' : 'schedule-adjustment-limit'} className="w-full px-3 py-2 border border-field-border rounded-control bg-surface text-sm text-ink tabular-nums focus:border-primary focus:outline-hidden read-only:bg-surface-subtle" placeholder="Např. 500" /><p id="schedule-adjustment-limit" className="text-muted mt-1.5">Nejvýše {formatCurrency(schedule.remainingAmount)}, v celých korunách.</p>{showValidation && amountError && <p id="schedule-adjustment-amount-error" role="alert" className="mt-1 text-danger">{amountError}</p>}</div>
            <div><label htmlFor="schedule-adjustment-reason" className="block text-ink-secondary font-semibold mb-1.5">Důvod <span className="text-danger">*</span></label><textarea id="schedule-adjustment-reason" data-initial-focus={kind === 'writeoff' ? 'true' : undefined} name="reason" aria-invalid={showValidation && Boolean(reasonError)} aria-describedby={showValidation && reasonError ? 'schedule-adjustment-reason-error' : undefined} rows={3} maxLength={1000} value={reason} onChange={event => { setReason(event.target.value); setError(null); }} className="w-full px-3 py-2 border border-field-border rounded-control bg-surface text-sm text-ink focus:border-primary focus:outline-hidden resize-none" placeholder="Např. Dohodnutá sleva za tento měsíc" />{showValidation && reasonError && <p id="schedule-adjustment-reason-error" role="alert" className="mt-1 text-danger">{reasonError}</p>}</div>
          </fieldset>
          <dl className="space-y-2 border-t border-rule pt-4"><div className="flex justify-between gap-3"><dt className="text-muted">Předpis před úpravou</dt><dd className="font-semibold tabular-nums">{formatCurrency(schedule.scheduledAmount)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Již zaplaceno</dt><dd className="font-semibold tabular-nums">{formatCurrency(schedule.paidAmount)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">Předpis po úpravě</dt><dd className="font-semibold tabular-nums">{validAmount ? formatCurrency(schedule.scheduledAmount - Number(decimal(reduction))) : '-'}</dd></div></dl>
        </div>
        <div className="bg-surface shrink-0">
          {error && <p role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">{error}</p>}
          <div className="payment-balance-strip payment-balance-inline" aria-live="polite" aria-atomic="true"><div><span>{kind === 'discount' ? 'Sleva / odpis' : 'Odpis nedoplatku'}</span><strong>{validAmount ? formatCurrency(Number(decimal(reduction))) : '-'}</strong></div><div><span>Zbývá uhradit</span><strong className={validAmount && remainingAfter === 0 ? 'text-success' : 'text-ink'}>{validAmount ? formatCurrency(remainingAfter) : '-'}</strong></div></div>
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex justify-between gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={requestClose} disabled={isSubmitting}>
              <ArrowLeft className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Zpět
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting} loadingText="Ukládám…" disabled={isSubmitting}>
              <Check className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              {kind === 'discount' ? 'Uložit slevu / odpis' : 'Potvrdit odpis'}
            </Button>
          </div>
        </div>
      </form>
    </div>
    </WorkspaceDrawerLayer>
  );
}
