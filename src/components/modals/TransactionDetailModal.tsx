import { hideInternalIds, paymentConfirmationNumber, storedPaymentDocumentNumber, unifiedScheduleForPayment } from '../../utils/paymentPresentation';
import React, { useRef, useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  Link,
  Unlink,
  Banknote,
  Printer
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { Button } from '../ui/Button';

export const TransactionDetailModal: React.FC = () => {
  const {
    selectedTransactionId,
    setSelectedTransactionId,
    setSelectedScheduleId,
    setGlobalReceiptData,
    transactions,
    customers,
    devices,
    schedules,
    formatCurrency,
    formatDate,
    formatPeriod,
    setPairingTransaction,
    navigateToSchedule,
    unpairBankPayment,
    cancelCashPayment,
    addToast,
  } = useApp();

  const [isConfirmingUnpair, setIsConfirmingUnpair] = useState(false);
  const [isUnpairing, setIsUnpairing] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  useOnClickOutside(modalRef, () => {
    setSelectedTransactionId(null);
    setIsConfirmingUnpair(false);
  }, Boolean(selectedTransactionId));
  useOnEscape(() => {
    setSelectedTransactionId(null);
    setIsConfirmingUnpair(false);
  }, Boolean(selectedTransactionId));
  useFocusTrap(modalRef, Boolean(selectedTransactionId));

  const unifiedScheduleId = unifiedScheduleForPayment(transactions.find(t => t.id === selectedTransactionId), schedules);
  useEffect(() => {
    if (selectedTransactionId && unifiedScheduleId) { setSelectedTransactionId(null); setSelectedScheduleId(unifiedScheduleId); }
  }, [selectedTransactionId, unifiedScheduleId, setSelectedTransactionId, setSelectedScheduleId]);
  if (unifiedScheduleId) return null;

  if (!selectedTransactionId) return null;

  const transaction = transactions.find((t) => t.id === selectedTransactionId);
  if (!transaction) return null;

  const totalAllocated = transaction.allocations.reduce((sum, a) => sum + a.amount, 0);
  const creditAmount = transaction.creditAmount ?? 0;
  const hasCreditHistory = creditAmount > 0;
  const arithmeticRemainder = Math.max(0, transaction.amount - totalAllocated - creditAmount);
  const remainingToAllocate = transaction.status === 'cancelled' || hasCreditHistory ? 0 : arithmeticRemainder;
  const storedReceipt = storedPaymentDocumentNumber(transaction);
  const receiptNumber = paymentConfirmationNumber(transaction);
  const hasReceipt = Boolean(receiptNumber);
  const isCash = transaction.paymentType === 'cash';

  const handleOpenPairing = () => {
    setSelectedTransactionId(null);
    setPairingTransaction(transaction);
  };

  // Printable receipt metadata if cash
  const firstAlloc = transaction.allocations[0];
  const primaryCustomer = customers.find(c => c.id === (transaction.customerId || firstAlloc?.customerId));
  const receiptItems = transaction.allocations.filter(Boolean).map((alloc) => {
    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);
    const cust = customers.find((c) => c.id === alloc.customerId);
    const dev = devices.find((d) => d.id === alloc.deviceId);
    return {
      scheduleId: alloc.paymentScheduleId,
      period: sch ? sch.period : '',
      customerName: cust?.name || 'Zákazník',
      deviceName: dev?.name || 'Zařízení',
      deviceCode: dev?.code,
      vs: sch ? sch.vs : transaction.vs || '',
      amount: alloc.amount,
    };
  });

  const receiptData = {
    receiptNumber: receiptNumber || '',
    date: transaction.date,
    totalAmount: transaction.amount,
    cashierName: transaction.receivedByUsername || 'Neznámý uživatel',
    payerName: primaryCustomer?.name || transaction.counterAccountName || 'Plátce',
    payerIc: primaryCustomer?.ic,
    payerAddress: [primaryCustomer?.street, primaryCustomer?.city, primaryCustomer?.zip].filter(Boolean).join(', '),
    purpose: getPaymentDisplayNote(transaction) || (isCash ? 'Příjmový pokladní doklad za pronájem zařízení' : 'Úhrada nájemného převodem na bankovní účet'),
    paymentType: (isCash ? 'cash' : 'bank') as 'cash' | 'bank',
    bankTransactionId: transaction.id,
    items: receiptItems,
    providerDetails: transaction.receiptSnapshot?.providerDetails || undefined,
  };

  return (
    <>
        <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
        <div ref={modalRef} role="dialog" aria-label="Detail platby" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-3xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
            <div className="flex items-center gap-2.5">
              <div className={`p-1.5 rounded-md border ${isCash ? 'bg-success-soft text-success border-success-border' : 'bg-primary-soft text-primary-ink border-primary/20'}`}>
                {isCash ? (
                  <Banknote className="w-4 h-4" />
                ) : (
                  <CreditCard className="w-4 h-4" />
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink tracking-tight">
                  {isCash ? `Hotovostní platba${storedReceipt ? ` · ${storedReceipt}` : ''}` : 'Detail bankovní platby'}
                </h3>
                <p className="text-xs text-muted tabular-nums">
                  Datum platby: {formatDate(transaction.date)}
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedTransactionId(null)}
              aria-label="Zavřít dialog"
              className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="dialog-body flex-1 overflow-y-auto space-y-3 text-xs min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-surface-subtle border border-rule rounded-control">
              <StatusBadge type="transaction" status={transaction.status} />
              <strong className="text-base tabular-nums">{formatCurrency(transaction.amount)}</strong>
              <span>{isCash ? 'Hotovost' : 'Převod'} · {formatDate(transaction.date)}</span>
            </div>
            {isCash && <p>Přijal: <strong>{transaction.receivedByUsername || 'Neznámý uživatel'}</strong></p>}
            {transaction.status === 'cancelled' && <p className="p-2 bg-surface-subtle rounded-control">Stornoval: <strong>{transaction.cancelledByUsername || 'Neznámý uživatel'}</strong>{transaction.cancelledAt ? ` · ${formatDate(transaction.cancelledAt)}` : ''}</p>}
            {!isCash && <div className="flex flex-wrap gap-x-5 gap-y-1 text-muted"><span>Protiúčet: <strong className="text-ink">{transaction.counterAccount || '—'}</strong></span><span>VS: <strong className="text-ink">{transaction.vs || '—'}</strong></span></div>}
            <section aria-label="Poznámka platby" className="border border-rule rounded-control p-3">
              <h4 className="font-semibold mb-1">{isCash ? 'Poznámka' : 'Zpráva z banky / poznámka'}</h4>
              <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{getPaymentDisplayNote(transaction)}</p>
              {transaction.systemNote && hideInternalIds(transaction.systemNote) !== getPaymentDisplayNote(transaction) && <p className="mt-2 text-muted whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{hideInternalIds(transaction.systemNote)}</p>}
            </section>
            <section aria-label="Související předpisy">
              <h4 className="font-semibold mb-1">Související předpisy</h4>
              {transaction.allocations.length === 0 ? <p className="text-muted">{hasCreditHistory ? `Převedeno do kreditu: ${formatCurrency(creditAmount)}` : 'Bez přiřazených předpisů.'}</p> : <ul className="divide-y divide-rule">
                {transaction.allocations.map(alloc => {
                  const schedule = schedules.find(s => s.id === alloc.paymentScheduleId);
                  const device = devices.find(d => d.id === (alloc.deviceId || schedule?.deviceId));
                  return <li key={alloc.id} className="flex flex-wrap justify-between items-center gap-2 py-2">
                    <div><span>{device?.name || 'Zařízení neuvedeno'}</span><span className="text-muted"> · {schedule ? formatPeriod(schedule.period) : 'Období neuvedeno'}</span></div>
                    <div className="flex items-center gap-3"><strong className="tabular-nums">{formatCurrency(alloc.originalAmount ?? alloc.amount)}</strong>{schedule && <button type="button" className="text-primary-ink font-semibold hover:underline" onClick={() => { setSelectedTransactionId(null); navigateToSchedule(schedule.id); }}>Detail předpisu</button>}</div>
                  </li>;
                })}
              </ul>}
            </section>
          </div>

          {/* Footer */}
          <div className="dialog-actions border-t border-rule bg-surface-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              onClick={() => setSelectedTransactionId(null)}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zavřít
            </button>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {hasReceipt && <button
                onClick={() => { setGlobalReceiptData(receiptData); setSelectedTransactionId(null); }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer ${
                  isCash
                    ? 'text-success bg-success-soft hover:bg-success-soft border border-success-border'
                    : 'text-primary-ink bg-primary-soft hover:bg-primary-soft border border-primary'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>{isCash ? 'Náhled PPD' : 'Potvrzení o platbě'}</span>
              </button>}
              {transaction.status !== 'cancelled' && (transaction.status === 'paired' || transaction.status === 'partially_allocated') && (
                isConfirmingUnpair ? (
                  <div className="flex flex-col items-stretch gap-2 bg-warning-soft border border-warning-border rounded-control px-2 py-2 max-w-md">
                    <span className="text-xs text-warning">{isCash ? 'Stornovat celý PPD' : 'Odpárovat celou platbu'} {formatCurrency(transaction.amount)}? Zruší se všechny úhrady i nevyužitý kredit. Použitý nebo vrácený kredit může operaci zablokovat.</span>
                    <div className="flex flex-wrap gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      className="gap-1.5"
                      isLoading={isUnpairing}
                      loadingText={isCash ? 'Stornuji PPD' : 'Odpáruji platbu'}
                      onClick={async () => {
                        setIsUnpairing(true);
                        try {
                          const success = isCash ? await cancelCashPayment(transaction.id) : await unpairBankPayment(transaction.id);
                          if (success) setSelectedTransactionId(null);
                        } catch (err: any) {
                          addToast(err.message || 'Chyba při odpárování', 'error');
                        } finally {
                          setIsUnpairing(false);
                          setIsConfirmingUnpair(false);
                        }
                      }}
                    >
                      {isCash ? 'Stornovat PPD' : 'Odpárovat platbu'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isUnpairing}
                      onClick={() => setIsConfirmingUnpair(false)}
                    >
                      {isCash ? 'Ponechat platbu' : 'Zpět'}
                    </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant={isCash ? 'danger' : 'secondary'}
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsConfirmingUnpair(true)}
                  >
                    <Unlink className="w-4 h-4" />
                    <span>{isCash ? 'Stornovat PPD' : 'Odpárovat platbu'}</span>
                  </Button>
                )
              )}
              {remainingToAllocate > 0 && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={handleOpenPairing}
                >
                  <Link className="w-4 h-4" />
                  <span>Přiřadit k zákazníkovi a předpisu</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
