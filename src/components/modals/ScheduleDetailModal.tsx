import { PaymentInlineActions } from '../common/PaymentInlineActions';
import { PaymentReceiptButton } from '../common/PaymentReceiptButton';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import {
  hideInternalIds,
  validScheduleAllocations,
  storedPaymentDocumentNumber,
  paymentConfirmationNumber,
  allocationPaymentDate,
} from '../../utils/paymentPresentation';
import {
  isPayableSchedule,
  isBeyondBillingHorizon,
  formatScheduleLabel,
  getScheduleEffectiveStatus,
} from '../../utils/financeUtils';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  CalendarDays,
  Check,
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
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';
import './modal-workspace.css';

export const ScheduleDetailModal: React.FC = () => {
  const {
    selectedScheduleId,
    setSelectedScheduleId,
    schedules,
    customers,
    devices,
    allocations,
    transactions,
    formatCurrency,
    formatDate,
    formatPeriod,
    navigateToCustomer,
    navigateToDevice,
    writeOffSchedule,
    batchMarkSchedulesPaid,
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [isWriteOffModalOpen, setIsWriteOffModalOpen] = useState(false);
  const [writeOffReason, setWriteOffReason] = useState('');
  const [isConfirmingCredit, setIsConfirmingCredit] = useState(false);
  const [isApplyingCredit, setIsApplyingCredit] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const writeOffDialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsConfirmingCredit(false);
    setIsApplyingCredit(false);
  }, [selectedScheduleId]);

  const schedule = schedules.find((s) => s.id === selectedScheduleId);
  const customer = schedule ? customers.find((c) => c.id === schedule.customerId) : null;
  const device = schedule ? devices.find((d) => d.id === schedule.deviceId) : null;
  const linkedAllocations = schedule ? validScheduleAllocations(schedule, allocations, transactions) : [];

  const hasNestedModal = isCashModalOpen || isWriteOffModalOpen;
  useOnClickOutside(modalRef, () => setSelectedScheduleId(null), Boolean(selectedScheduleId) && !hasNestedModal);
  useOnEscape(() => setSelectedScheduleId(null), Boolean(selectedScheduleId) && !hasNestedModal);
  useOnClickOutside(writeOffDialogRef, () => setIsWriteOffModalOpen(false), isWriteOffModalOpen);
  useOnEscape(() => setIsWriteOffModalOpen(false), isWriteOffModalOpen);
  useFocusTrap(modalRef, Boolean(selectedScheduleId) && !hasNestedModal);
  useFocusTrap(writeOffDialogRef, isWriteOffModalOpen);

  if (!selectedScheduleId || !schedule) return null;

  const today = new Date().toLocaleDateString('en-CA');
  const isOverdue = schedule.dueDate < today && isPayableSchedule(schedule);
  const canCashPay = isPayableSchedule(schedule);
  const canWriteOff = schedule.status !== 'paid' && schedule.status !== 'cancelled' && schedule.remainingAmount > 0;
  const availableCredit = Number(customer?.creditBalance) || 0;
  const canApplyCredit = Boolean(
    customer &&
    !customer.isArchived &&
    isPayableSchedule(schedule) &&
    !isBeyondBillingHorizon(schedule) &&
    availableCredit > 0,
  );
  const creditToApply = canApplyCredit ? Math.min(availableCredit, schedule.remainingAmount) : 0;

  return (
    <>
      {!isCashModalOpen && (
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
                onClick={() => setSelectedScheduleId(null)}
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

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 px-0.5">
                  <div className="min-w-0">
                    <dt className="text-muted mb-0.5">Zákazník</dt>
                    <dd className="min-w-0">
                      {customer ? (
                        <button
                          type="button"
                          onClick={() => { setSelectedScheduleId(null); navigateToCustomer(customer.id); }}
                          className="group inline-flex items-center gap-1.5 max-w-full text-left text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                        >
                          <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{customer.name}</span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted group-hover:text-primary-ink group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                          <User className="w-3.5 h-3.5 shrink-0 text-muted" aria-hidden="true" />
                          <span>Neznámý zákazník</span>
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
                          onClick={() => { setSelectedScheduleId(null); navigateToDevice(device.id); }}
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
                        onClick={() => setIsConfirmingCredit(true)}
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
                          isLoading={isApplyingCredit}
                          loadingText="Započítávám…"
                          onClick={async () => {
                            setIsApplyingCredit(true);
                            try {
                              await batchMarkSchedulesPaid([schedule.id], 'Zápočet kreditu na předpis', true);
                              setIsConfirmingCredit(false);
                            } catch {
                              /* Error toast is handled by batchMarkSchedulesPaid. */
                            } finally {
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
                      : linkedAllocations.length === 1
                        ? '1 úhrada'
                        : `${linkedAllocations.length} úhrady`}
                  </span>
                </div>

                {linkedAllocations.length === 0 ? (
                  <div className="py-5 px-4 rounded-[var(--radius-control)] border border-dashed border-rule-strong text-center bg-surface-subtle/35 space-y-1">
                    <div className="font-medium text-ink-secondary">
                      {schedule.paidAmount > 0
                        ? 'Uhrazeno zápočtem z volného kreditu'
                        : 'Bez platných přiřazených úhrad'}
                    </div>
                    <p className="text-muted">
                      {schedule.paidAmount > 0
                        ? 'Tento předpis byl vyrovnán z kreditu bez přímé bankovní či hotovostní platby.'
                        : schedule.status === 'cancelled'
                          ? 'Pohledávka byla stornována nebo odepsána.'
                          : 'Předpis čeká na spárování bankovní platby nebo přijetí hotovosti.'}
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {linkedAllocations.map((alloc) => {
                      const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                      const cash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                      const docNumber = tx ? storedPaymentDocumentNumber(tx) : undefined;
                      const receiptRef = tx ? paymentConfirmationNumber(tx) : undefined;
                      const displayNote = getPaymentDisplayNote(tx, alloc.note);
                      const hasActionRow = Boolean(tx && (receiptRef || tx.status !== 'cancelled'));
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
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 pl-9 text-xs">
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

                          {hasActionRow && tx && (
                            <div className={`pl-9 pt-2.5 border-t border-rule/70 flex flex-wrap items-center gap-2 ${receiptRef ? 'justify-between' : 'justify-end'}`}>
                              <PaymentReceiptButton transaction={tx} onOpen={() => setSelectedScheduleId(null)} />
                              <PaymentInlineActions transaction={tx} onDone={() => setSelectedScheduleId(null)} />
                            </div>
                          )}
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
                onClick={() => setSelectedScheduleId(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
              >
                Zavřít
              </button>
              {(canCashPay || canWriteOff) && (
                <div className="flex min-w-0 w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                  {canCashPay && (
                    <button
                      type="button"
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
                      onClick={() => setIsWriteOffModalOpen(true)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-danger bg-surface border border-danger-border rounded-control hover:bg-danger-soft transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                      <span>Odpis / Storno pohledávky</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isCashModalOpen && (
        <CashPaymentModal
          initialScheduleId={schedule.id}
          isOpen={isCashModalOpen}
          onClose={() => setIsCashModalOpen(false)}
        />
      )}

      {isWriteOffModalOpen && (
        <div className="fixed inset-0 z-[70] bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div ref={writeOffDialogRef} role="dialog" aria-label="Odpis nedoplatku" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-md overflow-hidden">
            <div className="p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2.5 rounded-full bg-danger-soft text-danger shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1 w-full">
                  <h3 className="text-sm font-semibold text-ink">
                    Odpis / Storno pohledávky
                  </h3>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    Opravdu chcete odepsat tuto pohledávku ve výši <strong className="text-danger font-bold">{formatCurrency(schedule.remainingAmount)}</strong>?
                  </p>
                  <div className="mt-3">
                    <label htmlFor="schedule-writeoff-reason" className="block text-xs font-semibold text-ink-secondary mb-1">Důvod odpisu (povinné)</label>
                    <input
                      id="schedule-writeoff-reason"
                      type="text"
                      required
                      value={writeOffReason}
                      onChange={(e) => setWriteOffReason(e.target.value)}
                      placeholder="např. Neoprávněný předpis, Prominutí nájmu..."
                      className="w-full px-3 py-2 border border-rule-strong rounded font-sans text-xs focus:border-danger-border focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 bg-surface-raised border-t border-rule flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsWriteOffModalOpen(false);
                  setWriteOffReason('');
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors shadow-2xs cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="button"
                disabled={!writeOffReason.trim()}
                onClick={async () => {
                  const success = await writeOffSchedule(schedule.id, writeOffReason.trim());
                  if (success) {
                    setIsWriteOffModalOpen(false);
                    setWriteOffReason('');
                    setSelectedScheduleId(null);
                  }
                }}
                className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive hover:bg-destructive-hover disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Potvrdit odpis</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
