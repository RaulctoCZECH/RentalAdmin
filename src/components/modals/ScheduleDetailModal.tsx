import { czechCount } from '../../utils/formatters';
import { todayInPrague } from '../../../server/src/shared/dates';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { useCan } from '../../context/AuthContext';
import { ScheduleAdjustmentDrawer } from './ScheduleAdjustmentDrawer';
import { PaymentInlineActions } from '../common/PaymentInlineActions';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import {
  hideInternalIds,
  validScheduleAllocations,
  storedPaymentDocumentNumber,
  allocationPaymentDate,
} from '../../utils/paymentPresentation';
import {
  isPayableSchedule,
  isBeyondBillingHorizon,
  formatScheduleLabel,
  getScheduleEffectiveStatus,
} from '../../utils/financeUtils';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CalendarDays,
  AlertTriangle,
  Banknote,
  CreditCard,
  User,
  HardDrive,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { CashPaymentModal } from './CashPaymentModal';
import { Button } from '../ui/Button';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import './modal-workspace.css';

export const ScheduleDetailModal: React.FC = () => {
  const can = useCan();
  const {
    selectedScheduleId,
    setSelectedScheduleId,
    schedules,
    allCustomers,
    devices,
    allocations,
    transactions,
    formatCurrency,
    formatDate,
    formatPeriod,
    navigateToCustomer,
    navigateToDevice,
    batchMarkSchedulesPaid,
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [isWriteOffModalOpen, setIsWriteOffModalOpen] = useState(false);
  const [returnFocusTarget, setReturnFocusTarget] = useState<'cash' | 'adjustment' | null>(null);
  const [isConfirmingCredit, setIsConfirmingCredit] = useState(false);
  const [isApplyingCredit, setIsApplyingCredit] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const creditLock = useRef(false);
  const cashTriggerRef = useRef<HTMLButtonElement>(null);
  const adjustmentTriggerRef = useRef<HTMLButtonElement>(null);
  const pageOpenerRef = useRef<HTMLElement | null>(null);
  const closeCashModal = () => {
    setReturnFocusTarget('cash');
    setIsCashModalOpen(false);
    requestAnimationFrame(() => requestAnimationFrame(() => cashTriggerRef.current?.focus({ preventScroll: true })));
  };
  const closeAdjustment = () => {
    setReturnFocusTarget('adjustment');
    setIsWriteOffModalOpen(false);
    requestAnimationFrame(() => requestAnimationFrame(() => adjustmentTriggerRef.current?.focus({ preventScroll: true })));
  };

  useEffect(() => {
    setIsConfirmingCredit(false);
    setIsApplyingCredit(false);
    setIsCashModalOpen(false);
    setIsWriteOffModalOpen(false);
    setReturnFocusTarget(null);
    if (selectedScheduleId) {
      if (document.activeElement instanceof HTMLElement && !modalRef.current?.contains(document.activeElement)) {
        pageOpenerRef.current = document.activeElement;
      }
    } else if (pageOpenerRef.current && document.body.contains(pageOpenerRef.current)) {
      const opener = pageOpenerRef.current;
      pageOpenerRef.current = null;
      requestAnimationFrame(() => opener.focus({ preventScroll: true }));
    }
  }, [selectedScheduleId]);

  useEffect(() => () => {
    const opener = pageOpenerRef.current;
    pageOpenerRef.current = null;
    if (opener && document.body.contains(opener) && opener.getClientRects().length > 0 && !opener.closest('[inert]')) {
      requestAnimationFrame(() => opener.focus({ preventScroll: true }));
    }
  }, []);

  const schedule = schedules.find((s) => s.id === selectedScheduleId);
  const customer = schedule ? allCustomers.find((c) => c.id === schedule.customerId) : null;
  const device = schedule ? devices.find((d) => d.id === schedule.deviceId) : null;
  const linkedAllocations = schedule ? validScheduleAllocations(schedule, allocations, transactions) : [];

  const hasNestedModal = isCashModalOpen || isWriteOffModalOpen;
  const showDetailLayer = Boolean(selectedScheduleId && schedule && !hasNestedModal);
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const confirmClose = useDirtyForm(modalRef, () => setSelectedScheduleId(null), showDetailLayer, () =>
    Array.from(modalRef.current?.querySelectorAll<HTMLTextAreaElement>('[data-payment-cancellation]') ?? []).some(field => field.value.trim()),
  );
  const busy = isApplyingCredit || isSavingPayment;
  const requestClose = () => { if (!busy) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, showDetailLayer);
  useOnEscape(requestClose, showDetailLayer);

  if (!selectedScheduleId || !schedule) return null;

  const today = todayInPrague();
  const isOverdue = schedule.dueDate < today && isPayableSchedule(schedule);
  const isArchivedCustomer = Boolean(customer?.isArchived || schedule.customerIsArchived);
  const canCashPay = can('payments.cash') && !isArchivedCustomer && isPayableSchedule(schedule);
  const canWriteOff = can('schedules.adjust') && schedule.status !== 'paid' && schedule.status !== 'cancelled' && schedule.remainingAmount > 0;
  const availableCredit = Number(customer?.creditBalance) || 0;
  const canApplyCredit = Boolean(
    customer &&
    !customer.isArchived &&
    isPayableSchedule(schedule) &&
    !isBeyondBillingHorizon(schedule) &&
    availableCredit > 0,
  );
  const creditToApply = canApplyCredit ? Math.min(availableCredit, schedule.remainingAmount) : 0;

  // Render a single drawer layer at a time to prevent double backdrops and overlapping drawers.
  if (isCashModalOpen) {
    return (
      <CashPaymentModal
        initialScheduleId={schedule.id}
        isOpen
        cancelLabel="Zpět"
        onClose={closeCashModal}
      />
    );
  }

  if (isWriteOffModalOpen) {
    return <ScheduleAdjustmentDrawer schedule={schedule} onClose={closeAdjustment} />;
  }

  return createPortal(
      <div className="workspace-drawer-overlay">
        <div
          ref={modalRef}
          role="dialog"
          aria-label="Detail předpisu"
          aria-modal="true"
          className="workspace-drawer schedule-detail"
        >
            {/* Header */}
            <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
                  <CalendarDays className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink tracking-tight">
                      {schedule.remainingAmount === 0 && schedule.paidAmount > 0 ? 'Detail předpisu a úhrad' : 'Detail předpisu'}
                    </h3>
                    <StatusBadge
                      type="schedule"
                      status={getScheduleEffectiveStatus(schedule)}
                      dueDate={schedule.dueDate}
                      period={schedule.period}
                      isPrepaid={schedule.isPrepaid}
                      scheduledAmount={schedule.scheduledAmount}
                    />
                  </div>
                  <p className="text-xs text-muted mt-0.5 truncate">
                    {formatScheduleLabel(schedule, formatPeriod)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={requestClose}
                disabled={busy}
                aria-label="Zavřít dialog"
                className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Body */}
            <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
              {/* Financial overview + 2x2 details */}
              <div className="space-y-4">
                <div className="schedule-detail-summary">
                  <div>
                    <span className="text-muted text-xs font-medium">Předepsáno</span>
                    <strong className="text-base font-semibold text-ink">{formatCurrency(schedule.scheduledAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-xs font-medium">Zaplaceno</span>
                    <strong className={`text-base font-semibold ${schedule.paidAmount > 0 ? 'text-success' : 'text-ink'}`}>
                      {formatCurrency(schedule.paidAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted text-xs font-medium">Zbývá</span>
                    <strong className={`text-base font-semibold ${isOverdue ? 'text-danger' : schedule.remainingAmount === 0 ? 'text-muted' : 'text-ink'}`}>
                      {formatCurrency(schedule.remainingAmount)}
                    </strong>
                  </div>
                </div>
                {!!schedule.adjustments?.length && <section className="space-y-2 rounded-lg border border-rule p-3" aria-label="Historie slev a odpisů">
                  <h4 className="font-semibold text-ink">Slevy a odpisy tohoto předpisu</h4>
                  {schedule.adjustments.map(adjustment => <div key={adjustment.id} className="flex justify-between gap-3 text-xs"><div className="min-w-0"><p className="font-medium text-ink">{adjustment.kind === 'discount' ? 'Sleva / částečný odpis' : 'Odpis nedoplatku'} · {formatDate(adjustment.occurredAt)}</p><p className="text-muted break-words">{adjustment.reason}</p></div><strong className="tabular-nums whitespace-nowrap">−{formatCurrency(adjustment.amount)}</strong></div>)}
                  <p className="text-muted">Částka „Předepsáno“ již zohledňuje tyto úpravy. Nejde o přijaté platby.</p>
                </section>}


                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 px-0.5">
                  <div className="min-w-0">
                    <dt className="text-muted mb-0.5">Zákazník</dt>
                    <dd className="min-w-0">
                      {customer ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => navigateToCustomer(customer.id)}
                          className="group inline-flex items-center gap-1.5 max-w-full text-left text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                        >
                          <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{customer.name}</span>
                          {customer.isArchived && <span className="shrink-0 text-xs font-normal text-muted">Archivován</span>}
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted group-hover:text-primary-ink group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                          <User className="w-3.5 h-3.5 shrink-0 text-muted" aria-hidden="true" />
                          <span>{schedule.customerName || 'Neznámý zákazník'}</span>
                          {schedule.customerIsArchived && <span className="shrink-0 text-xs font-normal text-muted">Archivován</span>}
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="min-w-0">
                    <dt className="text-muted mb-0.5">Zařízení</dt>
                    <dd className="min-w-0">
                      {device ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => navigateToDevice(device.id)}
                          className="group inline-flex items-center gap-1.5 max-w-full text-left text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                        >
                          <HardDrive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{device.name}</span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted group-hover:text-primary-ink group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                          <HardDrive className="w-3.5 h-3.5 shrink-0 text-muted" aria-hidden="true" />
                          <span>Zařízení neuvedeno</span>
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="tabular-nums">
                    <dt className="text-muted mb-0.5">Splatnost</dt>
                    <dd className={`text-xs font-semibold ${isOverdue ? 'text-danger' : 'text-ink'}`}>
                      {formatDate(schedule.dueDate)}
                    </dd>
                  </div>

                  <div className="tabular-nums">
                    <dt className="text-muted mb-0.5">Variabilní symbol</dt>
                    <dd className="text-xs font-semibold text-ink">{schedule.vs || '—'}</dd>
                  </div>
                </dl>
              </div>

              {schedule.status !== 'cancelled' && hideInternalIds(schedule.note).trim() && (
                <div className="px-3.5 py-2.5 rounded-[var(--radius-control)] border border-rule bg-surface-subtle/40 space-y-0.5">
                  <div className="text-xs font-medium text-muted">Poznámka k předpisu</div>
                  <p className="text-xs text-ink-secondary whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {hideInternalIds(schedule.note)}
                  </p>
                </div>
              )}

              {schedule.status === 'cancelled' && (
                <div className="px-3.5 py-3 rounded-md border border-danger-border bg-danger-soft text-danger flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold">{schedule.writeOff ? 'Odpis pohledávky' : 'Zrušený předpis'}</div>
                    <p className="text-ink-secondary whitespace-pre-wrap break-words">
                      {hideInternalIds(schedule.writeOff?.reason || schedule.note) || 'Důvod neuveden'}
                    </p>
                  </div>
                </div>
              )}

              {canApplyCredit && (
                <div className="px-3.5 py-3 rounded-md border border-success-border bg-success-soft/45 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink tabular-nums">
                        Volný kredit klienta: <span className="text-success">{formatCurrency(availableCredit)}</span>
                      </div>
                      <p className="text-xs text-ink-secondary tabular-nums mt-0.5">
                        Na tento předpis lze započítat {formatCurrency(creditToApply)} bez vzniku nové platby.
                      </p>
                    </div>
                    {!isConfirmingCredit && (
                      <button
                        type="button"
                        disabled={busy} onClick={() => setIsConfirmingCredit(true)}
                        className="px-3 py-1.5 text-xs font-semibold text-success bg-surface border border-success-border hover:bg-success-soft rounded-control transition-colors cursor-pointer shrink-0"
                      >
                        Použít kredit ({formatCurrency(creditToApply)})
                      </button>
                    )}
                  </div>
                  {isConfirmingCredit && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-success-border/50">
                      <span className="text-xs text-ink-secondary tabular-nums">
                        Opravdu započítat <strong className="text-ink">{formatCurrency(creditToApply)}</strong> z kreditu na tento předpis?
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isApplyingCredit}
                          onClick={() => setIsConfirmingCredit(false)}
                        >
                          Zpět
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={isSavingPayment}
                          isLoading={isApplyingCredit}
                          loadingText="Započítávám…"
                          onClick={async () => {
                            if (creditLock.current || busy) return;
                            creditLock.current = true;
                            setIsApplyingCredit(true);
                            try {
                              await batchMarkSchedulesPaid([schedule.id], 'Zápočet kreditu na předpis', true);
                              setIsConfirmingCredit(false);
                            } catch {
                              /* Error toast is handled by batchMarkSchedulesPaid. */
                            } finally {
                              creditLock.current = false;
                              setIsApplyingCredit(false);
                            }
                          }}
                        >
                          Potvrdit zápočet
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Assigned payments */}
              <section aria-label="Přiřazené úhrady" className="pt-4 border-t border-rule space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-ink">Přiřazené úhrady</h4>
                  <span className="text-xs text-muted tabular-nums">
                    {linkedAllocations.length === 0
                      ? 'Žádné platby'
                      : czechCount(linkedAllocations.length, 'úhrada', 'úhrady', 'úhrad')}
                  </span>
                </div>

                {linkedAllocations.length === 0 ? (
                  <div className="py-5 px-4 rounded-[var(--radius-control)] border border-dashed border-rule-strong text-center bg-surface-subtle/35 space-y-1">
                    <div className="font-medium text-ink-secondary">
                      {schedule.paidAmount > 0
                        ? 'Uhrazeno zápočtem z volného kreditu'
                        : 'Bez platných přiřazených úhrad'}
                    </div>
                    {(schedule.paidAmount > 0 || schedule.status === 'cancelled') && (
                      <p className="text-muted">
                        {schedule.paidAmount > 0
                          ? 'Tento předpis byl vyrovnán z kreditu bez přímé bankovní či hotovostní platby.'
                          : 'Pohledávka byla stornována nebo odepsána.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {linkedAllocations.map((alloc) => {
                      const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                      const cash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                      const docNumber = tx ? storedPaymentDocumentNumber(tx) : undefined;
                      const displayNote = getPaymentDisplayNote(tx, alloc.note);
                      const paymentTitle = docNumber
                        ? `Doklad ${docNumber}`
                        : cash
                          ? 'Hotovostní platba'
                          : 'Bankovní převod';

                      return (
                        <li key={alloc.id} className="rounded-[var(--radius-control)] border border-rule bg-surface p-3.5 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className={`p-1.5 rounded-md border shrink-0 mt-0.5 ${
                                cash
                                  ? 'bg-success-soft text-success border-success-border'
                                  : 'bg-primary-soft text-primary-ink border-primary/20'
                              }`}>
                                {cash ? <Banknote className="w-3.5 h-3.5" aria-hidden="true" /> : <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="text-xs font-semibold text-ink">{paymentTitle}</strong>
                                  {docNumber && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-surface-subtle border border-rule text-muted font-medium">
                                      {cash ? 'Hotovost' : 'Převod'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-muted tabular-nums mt-0.5">
                                  {formatDate(allocationPaymentDate(alloc, transactions))}
                                </div>
                              </div>
                            </div>
                            <strong className="text-sm font-semibold text-ink tabular-nums shrink-0">
                              {formatCurrency(alloc.amount)}
                            </strong>
                          </div>

                          {((!cash && tx) || cash || displayNote !== '—') && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 text-xs">
                              {!cash && tx && (
                                <div className="min-w-0">
                                  <span className="text-muted block">Protiúčet</span>
                                  <span className="font-medium text-ink tabular-nums">{tx.counterAccount || '—'}</span>
                                </div>
                              )}
                              {cash && (
                                <div className="min-w-0">
                                  <span className="text-muted block">Přijal</span>
                                  <span className="font-medium text-ink">{tx?.receivedByUsername || 'Neznámý uživatel'}</span>
                                </div>
                              )}
                              {displayNote !== '—' && (
                                <div className="min-w-0">
                                  <span className="text-muted block">{cash ? 'Poznámka' : 'Zpráva z banky / poznámka'}</span>
                                  <p className="text-ink-secondary whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                    {displayNote}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {tx && <PaymentInlineActions transaction={tx} onSavingChange={setIsSavingPayment} disabled={busy} onDone={() => setSelectedScheduleId(null)} />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            {/* Footer */}
            <div className={`dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex flex-wrap items-center gap-2 shrink-0 ${canCashPay || canWriteOff ? 'justify-between' : 'justify-end'}`}>
              <button
                type="button"
                onClick={requestClose}
                disabled={busy}
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
              >
                Zavřít
              </button>
              {(canCashPay || canWriteOff) && (
                <div className="flex min-w-0 w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                  {canCashPay && (
                    <button
                      type="button"
                      ref={cashTriggerRef}
                      data-initial-focus={returnFocusTarget === 'cash' ? 'true' : undefined}
                      disabled={busy}
                      onClick={() => setIsCashModalOpen(true)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover rounded-control flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Banknote className="w-4 h-4" aria-hidden="true" />
                      <span>Zadat platbu v hotovosti</span>
                    </button>
                  )}
                  {canWriteOff && (
                    <button
                      type="button"
                      ref={adjustmentTriggerRef}
                      data-initial-focus={returnFocusTarget === 'adjustment' ? 'true' : undefined}
                      disabled={busy}
                      onClick={() => setIsWriteOffModalOpen(true)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-danger bg-surface border border-danger-border rounded-control hover:bg-danger-soft transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                      <span>Odpis / sleva</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
    document.body,
  );
};
