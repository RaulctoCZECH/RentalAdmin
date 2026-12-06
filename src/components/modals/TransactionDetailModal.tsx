import { czechCount } from '../../utils/formatters';
import { formatRealIco } from '../../../server/src/shared/ico';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { WorkspaceDrawerLayer } from './WorkspaceDrawerLayer';
import { useCan } from '../../context/AuthContext';
import { hideInternalIds, paymentConfirmationNumber, storedPaymentDocumentNumber, unifiedScheduleForPayment } from '../../utils/paymentPresentation';
import React, { useRef, useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  Link,
  Unlink,
  Banknote,
  Printer,
  User,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { PaymentCancellationNote } from '../common/PaymentCancellationNote';
import { Button } from '../ui/Button';
import './modal-workspace.css';

export const TransactionDetailModal: React.FC = () => {
  const can = useCan();
  const {
    selectedTransactionId,
    setSelectedTransactionId,
    setSelectedScheduleId,
    setGlobalReceiptData,
    transactions,
    allCustomers,
    devices,
    schedules,
    formatCurrency,
    formatDate,
    formatPeriod,
    setPairingTransaction,
    navigateToSchedule,
    navigateToCustomer,
    unpairBankPayment,
    cancelCashPayment,
    addToast,
  } = useApp();

  const [isConfirmingUnpair, setIsConfirmingUnpair] = useState(false);
  const [cancellationNote, setCancellationNote] = useState('');
  const [isUnpairing, setIsUnpairing] = useState(false);
  const mutation = useRef(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isConfirmingUnpair) return;
    const panel = confirmationRef.current;
    panel?.scrollIntoView({ block: 'nearest' });
    panel?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [isConfirmingUnpair]);

  useEffect(() => {
    setIsConfirmingUnpair(false);
    setIsUnpairing(false);
    setCancellationNote('');
  }, [selectedTransactionId]);

  const confirmClose = useDirtyForm(modalRef, () => setSelectedTransactionId(null), Boolean(selectedTransactionId), () => isConfirmingUnpair && Boolean(cancellationNote.trim()));
  const requestClose = () => { if (!mutation.current) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, Boolean(selectedTransactionId));
  useOnEscape(requestClose, Boolean(selectedTransactionId));

  const unifiedScheduleId = unifiedScheduleForPayment(transactions.find(t => t.id === selectedTransactionId), schedules);
  useEffect(() => {
    if (selectedTransactionId && unifiedScheduleId && !isUnpairing && !isConfirmingUnpair) { setSelectedTransactionId(null); setSelectedScheduleId(unifiedScheduleId); }
  }, [selectedTransactionId, unifiedScheduleId, isUnpairing, isConfirmingUnpair, setSelectedTransactionId, setSelectedScheduleId]);
  if (unifiedScheduleId && !isUnpairing && !isConfirmingUnpair) return null;

  if (!selectedTransactionId) return null;

  const transaction = transactions.find((t) => t.id === selectedTransactionId);
  if (!transaction) return null;

  const totalAllocated = transaction.status === 'cancelled'
    ? 0
    : transaction.allocations.reduce((sum, a) => sum + a.amount, 0);
  const creditAmount = transaction.creditAmount ?? 0;
  const hasCreditHistory = creditAmount > 0;
  const arithmeticRemainder = Math.max(0, transaction.amount - totalAllocated - creditAmount);
  const remainingToAllocate = transaction.status === 'cancelled' || hasCreditHistory ? 0 : arithmeticRemainder;
  const storedReceipt = storedPaymentDocumentNumber(transaction);
  const receiptNumber = paymentConfirmationNumber(transaction);
  const hasReceipt = Boolean(receiptNumber);
  const isCash = transaction.paymentType === 'cash';
  const mayPair = can('payments.pair');
  const canUnpair = can(isCash ? 'payments.cancel' : 'payments.reallocate') && transaction.status !== 'cancelled' && (transaction.status === 'paired' || transaction.status === 'partially_allocated');
  const displayNote = getPaymentDisplayNote(transaction);
  const cleanedSystemNote = transaction.systemNote ? hideInternalIds(transaction.systemNote) : '';
  const isDuplicateCancelDisplay = transaction.status === 'cancelled'
    && (
      (Boolean(transaction.cancellationNote) && displayNote === transaction.cancellationNote)
      || /^PPD stornováno uživatelem\b/i.test(displayNote)
    );
  const isDuplicateCancelSystem = transaction.status === 'cancelled'
    && /^PPD stornováno uživatelem\b/i.test(cleanedSystemNote);
  const hasVisibleDisplayNote = displayNote !== '—' && !isDuplicateCancelDisplay;
  const hasDistinctSystemNote = Boolean(
    cleanedSystemNote && cleanedSystemNote !== displayNote && !isDuplicateCancelSystem,
  );

  const handleOpenPairing = () => {
    setSelectedTransactionId(null);
    setPairingTransaction(transaction);
  };

  // Printable receipt metadata
  const firstAlloc = transaction.allocations[0];
  const primaryCustomer = allCustomers.find(c => c.id === (transaction.customerId || firstAlloc?.customerId));
  const receiptItems = transaction.allocations.filter(Boolean).map((alloc) => {
    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
    const cust = allCustomers.find((c) => c.id === alloc.customerId);
    const dev = devices.find((d) => d.id === alloc.deviceId);
    return {
      scheduleId: alloc.paymentScheduleId,
      period: sch ? sch.period : '',
      customerName: cust?.name || 'Zákazník',
      deviceName: dev?.name || 'Zařízení',
      deviceCode: dev?.code,
      vs: sch ? sch.vs : transaction.vs || '',
      amount: alloc.originalAmount ?? alloc.amount,
    };
  });

  const receiptData = {
    receiptNumber: receiptNumber || '',
    date: transaction.receiptSnapshot?.date || transaction.date,
    totalAmount: transaction.amount,
    cashierName: transaction.receivedByUsername || 'Neznámý uživatel',
    payerName: primaryCustomer?.name || transaction.payerDisplayName || transaction.counterAccountName || 'Plátce',
    payerIc: formatRealIco(primaryCustomer?.ic || primaryCustomer?.ico),
    payerAddress: [primaryCustomer?.street, primaryCustomer?.city, primaryCustomer?.zip].filter(Boolean).join(', ') || primaryCustomer?.address || '',
    purpose: transaction.receiptSnapshot?.purpose || (displayNote !== '—' ? displayNote : (isCash ? 'Příjmový pokladní doklad za pronájem zařízení' : 'Úhrada nájemného převodem na bankovní účet')),
    paymentType: (isCash ? 'cash' : 'bank') as 'cash' | 'bank',
    bankTransactionId: transaction.id,
    items: receiptItems,
    providerDetails: transaction.receiptSnapshot?.providerDetails || undefined,
  };

  return (
    <WorkspaceDrawerLayer>
      <div
        ref={modalRef}
        role="dialog"
        aria-label="Detail platby"
        aria-modal="true"
        className="workspace-drawer schedule-detail"
      >
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`p-2 rounded-control border shrink-0 ${
              isCash
                ? 'bg-success-soft text-success border-success-border'
                : 'bg-primary-soft text-primary-ink border-primary/20'
            }`}>
              {isCash ? <Banknote className="w-4 h-4" aria-hidden="true" /> : <CreditCard className="w-4 h-4" aria-hidden="true" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 tabIndex={-1} data-dialog-heading className="text-base font-semibold text-ink tracking-tight">
                  {isCash ? 'Detail hotovostní platby' : 'Detail bankovní platby'}
                </h2>
                <StatusBadge type="transaction" status={transaction.status} />
              </div>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                {storedReceipt ? `${storedReceipt}, ` : ''}{formatDate(transaction.date)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isUnpairing}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
          {/* Summary + metadata */}
          <div className="space-y-4">
            <div className="schedule-detail-summary">
              <div>
                <span className="text-muted text-xs font-medium">Částka platby</span>
                <strong className="text-base font-semibold text-ink">{formatCurrency(transaction.amount)}</strong>
              </div>
              <div>
                <span className="text-muted text-xs font-medium">Na předpisy</span>
                <strong className={`text-base font-semibold ${totalAllocated > 0 ? 'text-success' : 'text-ink'}`}>
                  {formatCurrency(totalAllocated)}
                </strong>
              </div>
              <div>
                {transaction.status === 'cancelled' ? (
                  <>
                    <span className="text-muted text-xs font-medium">Stornováno</span>
                    <strong className="text-base font-semibold text-danger">{formatCurrency(transaction.amount)}</strong>
                  </>
                ) : hasCreditHistory ? (
                  <>
                    <span className="text-muted text-xs font-medium">Do kreditu</span>
                    <strong className="text-base font-semibold text-success">{formatCurrency(creditAmount)}</strong>
                  </>
                ) : (
                  <>
                    <span className="text-muted text-xs font-medium">Zbývá přiřadit</span>
                    <strong className={`text-base font-semibold ${mayPair && remainingToAllocate > 0 ? 'text-warning' : 'text-muted'}`}>
                      {formatCurrency(remainingToAllocate)}
                    </strong>
                  </>
                )}
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 px-0.5">
              <div className="min-w-0">
                <dt className="text-muted mb-0.5">{isCash ? 'Zákazník' : 'Plátce'}</dt>
                <dd className="min-w-0">
                  {primaryCustomer ? (
                    <button
                      type="button"
                      disabled={isUnpairing}
                      onClick={() => navigateToCustomer(primaryCustomer.id)}
                      className="group inline-flex items-center gap-1.5 max-w-full text-left text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                    >
                      <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{primaryCustomer.name}</span>
                      {primaryCustomer.isArchived && <span className="shrink-0 text-xs font-normal text-muted">Archivován</span>}
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted group-hover:text-primary-ink group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                      <User className="w-3.5 h-3.5 shrink-0 text-muted" aria-hidden="true" />
                      <span className="truncate">{transaction.payerDisplayName || transaction.counterAccountName || 'Neznámý plátce'}</span>
                    </span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-muted mb-0.5">Způsob úhrady</dt>
                <dd className="text-xs font-semibold text-ink">
                  {isCash ? 'Hotovost' : 'Bankovní převod'}
                </dd>
              </div>

              {isCash ? (
                <>
                  <div>
                    <dt className="text-muted mb-0.5">Přijal</dt>
                    <dd className="text-xs font-semibold text-ink">
                      {transaction.receivedByUsername || 'Neznámý uživatel'}
                    </dd>
                  </div>
                  <div className="tabular-nums">
                    <dt className="text-muted mb-0.5">Číslo dokladu (PPD)</dt>
                    <dd className="text-xs font-semibold text-ink">{storedReceipt || '-'}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div className="tabular-nums min-w-0">
                    <dt className="text-muted mb-0.5">Protiúčet</dt>
                    <dd className="text-xs font-semibold text-ink truncate">{transaction.counterAccount || '-'}</dd>
                  </div>
                  <div className="tabular-nums">
                    <dt className="text-muted mb-0.5">Variabilní symbol</dt>
                    <dd className="text-xs font-semibold text-ink">{transaction.vs || '-'}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>

          {transaction.status === 'cancelled' && (
            <div className="px-3.5 py-3 rounded-control border border-danger-border bg-danger-soft text-danger flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold">Stornovaná platba</div>
                <p className="text-ink-secondary">
                  Stornoval: <strong className="text-ink">{transaction.cancelledByUsername || 'Neznámý uživatel'}</strong>
                  {transaction.cancelledAt ? `, ${formatDate(transaction.cancelledAt)}` : ''}
                </p>
                {transaction.cancellationNote && (
                  <div className="pt-2 text-xs text-ink-secondary">
                    <div className="font-medium">Poznámka ke stornu</div>
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{hideInternalIds(transaction.cancellationNote)}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {(hasVisibleDisplayNote || hasDistinctSystemNote) && (
            <section aria-label="Poznámka platby" className="px-3.5 py-3 rounded-[var(--radius-control)] border border-rule bg-surface-subtle/40 space-y-1.5">
              <h4 className="text-xs font-medium text-muted">{isCash ? 'Poznámka' : 'Zpráva z banky / poznámka'}</h4>
              {hasVisibleDisplayNote && (
                <p className="text-xs text-ink-secondary whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {displayNote}
                </p>
              )}
              {hasDistinctSystemNote && (
                <p className="text-xs text-muted whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                  {cleanedSystemNote}
                </p>
              )}
            </section>
          )}

          {/* Related schedules */}
          <section aria-label="Související předpisy" className="pt-4 border-t border-rule space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-ink">Související předpisy</h4>
              <span className="text-xs text-muted tabular-nums">
                {transaction.allocations.length === 0
                  ? 'Žádné předpisy'
                  : transaction.allocations.length === 1
                    ? '1 předpis'
                    : czechCount(transaction.allocations.length, 'předpis', 'předpisy', 'předpisů')}
              </span>
            </div>

            {transaction.allocations.length === 0 ? (
              <div className="py-5 px-4 rounded-[var(--radius-control)] border border-dashed border-rule-strong text-center bg-surface-subtle/35 space-y-1">
                <div className="font-medium text-ink-secondary">
                  {transaction.status === 'cancelled'
                    ? 'Bez přiřazených předpisů'
                    : hasCreditHistory
                      ? `Převedeno do volného kreditu (${formatCurrency(creditAmount)})`
                      : 'Bez přiřazených předpisů'}
                </div>
                {(transaction.status === 'cancelled' || hasCreditHistory) && (
                  <p className="text-muted">
                    {transaction.status === 'cancelled'
                      ? 'Úhrady z této platby byly stornem zrušeny.'
                      : 'Platba navýšila kredit klienta a lze ji započítat v detailu neuhrazeného předpisu.'}
                  </p>
                )}
              </div>
            ) : (
              <ul className="space-y-2.5">
                {transaction.allocations.map((alloc) => {
                  const schedule = schedules.find(s => s.id === alloc.paymentScheduleId);
                  const device = devices.find(d => d.id === (alloc.deviceId || schedule?.deviceId));
                  return (
                    <li
                      key={alloc.id}
                      className="rounded-[var(--radius-control)] border border-rule bg-surface p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-ink truncate">
                          {device?.name || 'Zařízení neuvedeno'}
                        </div>
                        <div className="text-xs text-muted">
                          {schedule ? formatPeriod(schedule.period) : 'Období neuvedeno'}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <strong className="text-sm font-semibold text-ink tabular-nums">
                          {formatCurrency(alloc.originalAmount ?? alloc.amount)}
                        </strong>
                        {schedule && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary-ink hover:underline cursor-pointer"
                            disabled={isConfirmingUnpair}
                            onClick={() => navigateToSchedule(schedule.id)}
                          >
                            <span>Detail předpisu</span>
                            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {isConfirmingUnpair && canUnpair && (
            <div ref={confirmationRef} className="panel-enter space-y-2 rounded-control border border-rule bg-surface-subtle/40 p-2.5">
              <p className="text-xs text-ink-secondary leading-relaxed">
                {isCash ? 'Stornovat celý PPD' : 'Odpárovat celou platbu'} <strong className="text-ink">{formatCurrency(transaction.amount)}</strong>? Zruší se všechny úhrady i nevyužitý kredit. Použitý nebo vrácený kredit může operaci zablokovat.
              </p>
              <PaymentCancellationNote value={cancellationNote} onChange={value => { setCancellationNote(value); if (value.trim()) confirmClose.markDirty(); else confirmClose.markClean(); }} disabled={isUnpairing} unpair={!isCash} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isUnpairing}
                  onClick={() => { setIsConfirmingUnpair(false); setCancellationNote(''); confirmClose.markClean(); }}
                >
                  {isCash ? 'Ponechat platbu' : 'Zpět'}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  className="gap-1.5"
                  disabled={!cancellationNote.trim()}
                  isLoading={isUnpairing}
                  loadingText={isCash ? 'Stornuji PPD…' : 'Odpáruji platbu…'}
                  onClick={async () => {
                    if (mutation.current) return;
                    mutation.current = true;
                    setIsUnpairing(true);
                    try {
                      const success = isCash ? await cancelCashPayment(transaction.id, cancellationNote) : await unpairBankPayment(transaction.id, cancellationNote);
                      if (success) { confirmClose.markClean(); setSelectedTransactionId(null); }
                    } catch (err: any) {
                      addToast(err.message || 'Chyba při odpárování', 'error');
                    } finally {
                      mutation.current = false;
                      setIsUnpairing(false);
                    }
                  }}
                >
                  {isCash ? 'Stornovat PPD' : 'Odpárovat platbu'}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={`dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 ${(hasReceipt || canUnpair || mayPair && remainingToAllocate > 0) ? 'justify-between' : 'justify-end'}`}>
          <button
            type="button"
            onClick={requestClose}
            disabled={isUnpairing}
            className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer shrink-0"
          >
            Zavřít
          </button>
          {(hasReceipt || canUnpair || mayPair && remainingToAllocate > 0) && (
            <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
              {hasReceipt && (
                <button
                  type="button"
                  disabled={isConfirmingUnpair}
                  onClick={() => setGlobalReceiptData(receiptData)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-control transition-colors flex items-center gap-1.5 cursor-pointer border shrink-0 ${
                    isCash
                      ? 'text-success bg-success-soft hover:bg-success-soft/80 border-success-border'
                      : 'text-primary-ink bg-primary-soft hover:bg-primary-soft/80 border-primary/30'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{isCash ? 'Náhled PPD' : 'Potvrzení o platbě'}</span>
                </button>
              )}
              {canUnpair && !isConfirmingUnpair && (
                <Button
                  type="button"
                  variant={isCash ? 'danger' : 'secondary'}
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() => setIsConfirmingUnpair(true)}
                >
                  <Unlink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{isCash ? 'Stornovat PPD' : 'Odpárovat platbu'}</span>
                </Button>
              )}
              {mayPair && remainingToAllocate > 0 && (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={handleOpenPairing} disabled={isConfirmingUnpair}
                >
                  <Link className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Přiřadit</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </WorkspaceDrawerLayer>
  );
};
