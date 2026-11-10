import React, { useRef, useState } from 'react';
import {
  X,
  CreditCard,
  AlertCircle,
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
    setGlobalReceiptData,
    transactions,
    customers,
    devices,
    schedules,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    setPairingTransaction,
    navigateToCustomer,
    navigateToDevice,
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

  if (!selectedTransactionId) return null;

  const transaction = transactions.find((t) => t.id === selectedTransactionId);
  if (!transaction) return null;

  const totalAllocated = transaction.allocations.reduce((sum, a) => sum + a.amount, 0);
  const creditAmount = transaction.creditAmount ?? 0;
  const hasCreditHistory = creditAmount > 0;
  const arithmeticRemainder = Math.max(0, transaction.amount - totalAllocated - creditAmount);
  const remainingToAllocate = transaction.status === 'cancelled' || hasCreditHistory ? 0 : arithmeticRemainder;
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
    receiptNumber: transaction.receiptNumber || (isCash ? `PD${new Date(transaction.date).getFullYear()}${transaction.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-HOTOVOST` : `PD${new Date(transaction.date).getFullYear()}${transaction.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-BANKA`),
    date: transaction.date,
    totalAmount: transaction.amount,
    cashierName: transaction.cashierName || currentUser?.fullName || 'Uživatel',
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
                  {isCash
                    ? `Příjmový pokladní doklad (PPD); ${transaction.receiptNumber || transaction.id}`
                    : `Detail bankovní transakce; ${transaction.id}`}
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

          {/* Content */}
          <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
            {/* Status & Financial Summary Banner */}
            <div className="p-3 bg-surface-subtle border border-rule rounded-lg flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-muted font-medium block">Stav:</span>
                <div className="mt-1 flex items-center">
                  <StatusBadge type="transaction" status={transaction.status} size="md" />
                </div>
              </div>
              <div>
                <span className="text-muted font-medium block">Původní částka:</span>
                <span className="text-base tabular-nums font-bold text-ink">
                  {formatCurrency(transaction.amount)}
                </span>
              </div>
              <div>
                <span className="text-muted font-medium block">Na předpisy:</span>
                <span className="text-sm tabular-nums font-bold text-ink">
                  {formatCurrency(totalAllocated)}
                </span>
              </div>
              <div>
                <span className="text-muted font-medium block">Do kreditu:</span>
                <span className="text-sm tabular-nums font-bold text-ink">
                  {formatCurrency(creditAmount)}
                </span>
              </div>
              <div>
                <span className="text-muted font-medium block">Zbývá přiřadit:</span>
                <span className={`text-sm tabular-nums font-bold ${remainingToAllocate > 0 ? 'text-warning' : 'text-ink-secondary'}`}>
                  {formatCurrency(remainingToAllocate)}
                </span>
              </div>
            </div>

            {hasCreditHistory && <p className="p-3 bg-surface-subtle border border-rule text-ink">Z této platby bylo do kreditu převedeno <strong>{formatCurrency(creditAmount)}</strong>. Jde o historický převod této platby, ne o aktuální zůstatek zákazníka ani o vratku. {remainingToAllocate === 0 && arithmeticRemainder === 0 ? 'Další přiřazení na předpis u ní není.' : 'Další přiřazení server nepřijme, dokud platbu neodpárujete.'}</p>}
            {transaction.status === 'cancelled' && (
              <p className="p-3 border border-rule rounded-lg text-ink-secondary">
                Platba je stornovaná a tento detail je jen ke čtení.
                {transaction.cancelledAt ? ` Čas poslední změny záznamu: ${formatDate(transaction.cancelledAt)}.` : ' Samostatný čas storna v datech platby není.'}
                {' '}Důvod storna ani jeho autor v datech platby nejsou.
              </p>
            )}
            {!isCash && transaction.rawCsvRow && <details className="border border-rule rounded-lg p-3 bg-surface-subtle text-xs space-y-2">
              <summary className="cursor-pointer font-semibold">Původní bankovní řádek a zaokrouhlení</summary>
              {/^075.{45}\d{12}/.test(transaction.rawCsvRow) && <p>Původní částka: {Number(transaction.rawCsvRow.slice(48,60))} haléřů. Zaúčtováno: {formatCurrency(transaction.amount)}. Rozdíl zaokrouhlení: {Math.round(transaction.amount*100)-Number(transaction.rawCsvRow.slice(48,60))} haléřů.</p>}
              <pre className="overflow-x-auto whitespace-pre p-2 bg-surface rounded border">{transaction.rawCsvRow}</pre>
            </details>}
            {/* Raw Bank / Cash Data */}
            <div className="border border-rule rounded-lg p-3 bg-surface space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-bold text-ink text-xs ">
                  {isCash ? 'Údaje o pokladní úhradě' : 'Údaje z bankovního výpisu'}
                </div>
              </div>

              {isCash ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-ink-secondary tabular-nums">
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Číslo dokladu (PPD)</span>
                    <span className="font-bold tabular-nums text-success">{transaction.receiptNumber || `PD${new Date(transaction.date).getFullYear()}${transaction.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-HOTOVOST`}</span>
                  </div>
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Plátce (Zákazník)</span>
                    <span className="font-semibold text-ink">{primaryCustomer?.name || transaction.counterAccountName || 'Neuvedeno'}</span>
                  </div>
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Variabilní symbol</span>
                    <span className="font-bold text-primary-ink">{transaction.vs || 'Neuveden'}</span>
                  </div>
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Pokladník / Zapsal</span>
                    <span className="font-semibold text-ink">{transaction.cashierName || currentUser?.fullName || 'Uživatel'}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Účel platby / Poznámka</span>
                    <span className="font-sans italic text-ink">"{transaction.message || '—'}"</span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-ink-secondary tabular-nums">
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Číslo protiúčtu</span>
                    <span className="font-semibold text-ink">{transaction.counterAccount}</span>
                  </div>
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Název účtu plátce</span>
                    <span className="font-semibold text-ink">{transaction.counterAccountName || 'Neuvedeno'}</span>
                  </div>
                  <div>
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Variabilní symbol</span>
                    <span className="font-bold text-primary-ink">{transaction.vs || 'Neuveden'}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-ink-secondary block text-xs font-sans font-semibold">Zpráva pro příjemce</span>
                    <span className="font-sans italic text-ink break-words whitespace-pre-wrap">"{transaction.message || '—'}"</span>
                  </div>
                </div>
              )}
            </div>

            {/* Allocations / Linked Items */}
            <div>
              <div className="font-bold text-ink text-xs mb-2 flex items-center justify-between">
                <span>Přiřazeno k (Zákazník → Zařízení → Předpis)</span>
              </div>

              {transaction.allocations.length === 0 ? (
                hasCreditHistory ? (
                  <div className="p-4 border border-rule bg-surface-subtle rounded-lg space-y-2">
                    <div className="font-semibold text-ink">Převedeno do kreditu</div>
                    <p className="text-ink-secondary text-xs">
                      Platba nemá přímé přiřazení na předpis. {formatCurrency(creditAmount)} bylo převedeno do kreditu zákazníka {primaryCustomer?.name || transaction.counterAccountName || 'neuvedeného zákazníka'}.
                    </p>
                  </div>
                ) : transaction.status === 'cancelled' ? (
                  <div className="p-4 border border-rule bg-surface-subtle rounded-lg">
                    <p className="text-ink-secondary text-xs">Stornovaná platba nemá v datech přiřazení na předpis.</p>
                  </div>
                ) : (
                <div className="p-4 border border-dashed border-warning-border bg-warning-soft/50 rounded-lg text-center space-y-2">
                  <AlertCircle className="w-4 h-4 text-warning mx-auto" />
                  <div className="font-semibold text-ink">Tato platba zatím není přiřazena k žádnému předpisu</div>
                  <p className="text-ink-secondary text-xs max-w-md mx-auto">
                    {remainingToAllocate > 0
                      ? 'Použijte tlačítko Přiřadit k zákazníkovi a předpisu.'
                      : 'K této platbě není uložené přiřazení na předpis.'}
                  </p>
                </div>
                )
              ) : (
                <div className="space-y-2">
                  {transaction.allocations.filter(Boolean).map((alloc) => {
                    const cust = customers.find((c) => c.id === alloc.customerId);
                    const dev = devices.find((d) => d.id === alloc.deviceId);
                    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);

                    return (
                      <div
                        key={alloc.id}
                        className="p-3 border border-rule rounded-lg bg-surface-subtle hover:bg-surface-raised/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <div className="flex items-center gap-2 font-semibold text-ink">
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (cust) navigateToCustomer(cust.id);
                              }}
                              className="hover:text-primary-ink hover:underline"
                            >
                              {cust?.name || 'Zákazník'}
                            </button>
                            <span className="text-ink-secondary">→</span>
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (dev) navigateToDevice(dev.id);
                              }}
                              className="hover:text-primary-ink hover:underline"
                            >
                              {dev?.name || 'Zařízení'}
                            </button>
                            <span className="text-ink-secondary">→</span>
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (sch) navigateToSchedule(sch.id);
                              }}
                              className="hover:text-primary-ink hover:underline tabular-nums"
                            >
                              {sch ? formatPeriod(sch.period) : 'Předpis'}
                            </button>
                          </div>
                          <div className="text-xs text-muted tabular-nums mt-0.5">
                            Alokováno: {formatDate(alloc.allocatedAt)}; {getPaymentDisplayNote(transaction, alloc.note)}
                          </div>
                        </div>

                        <div className="text-right tabular-nums">
                          <span className="font-bold text-success text-sm">
                            {formatCurrency(alloc.amount)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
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
              <button
                onClick={() => { setGlobalReceiptData(receiptData); setSelectedTransactionId(null); }}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer ${
                  isCash
                    ? 'text-success bg-success-soft hover:bg-success-soft border border-success-border'
                    : 'text-primary-ink bg-primary-soft hover:bg-primary-soft border border-primary'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>{isCash ? 'Stáhnout / Tisknout PPD' : 'Doklad o úhradě převodem'}</span>
              </button>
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
