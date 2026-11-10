import { isPayableSchedule } from '../../utils/financeUtils';
import React, { useRef, useState } from 'react';
import {
  X,
  CalendarDays,
  HardDrive,
  Users,
  Check,
  AlertTriangle,
  ArrowRight,
  Banknote,
  Printer,
  Trash2,
  Unlink
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { CashPaymentModal } from './CashPaymentModal';
import { PaymentAllocation } from '../../types';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';
import { getPaymentDisplayNote } from '../../utils/paymentUtils';
import { formatScheduleLabel, getScheduleEffectiveStatus } from '../../utils/financeUtils';

export const ScheduleDetailModal: React.FC = () => {
  const {
    selectedScheduleId,
    setSelectedScheduleId,
    setGlobalReceiptData,
    schedules,
    customers,
    devices,
    allocations,
    transactions,
    cancelCashPayment,
    unpairBankPayment,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    navigateToCustomer,
    navigateToDevice,
    writeOffSchedule
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);
  const [isWriteOffModalOpen, setIsWriteOffModalOpen] = useState(false);
  const [writeOffReason, setWriteOffReason] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const writeOffDialogRef = useRef<HTMLDivElement>(null);
  const stornoDialogRef = useRef<HTMLDivElement>(null);

  const schedule = schedules.find((s) => s.id === selectedScheduleId);
  const customer = schedule ? customers.find((c) => c.id === schedule.customerId) : null;
  const device = schedule ? devices.find((d) => d.id === schedule.deviceId) : null;
  const linkedAllocations = schedule
    ? allocations
        .filter((a) => a.paymentScheduleId === schedule.id)
        .sort((a, b) => (b.allocatedAt || '').localeCompare(a.allocatedAt || ''))
    : [];




  const stornoTransaction = stornoAlloc
    ? transactions.find((transaction) => transaction.id === stornoAlloc.bankTransactionId)
    : undefined;
  const isCashStorno = stornoTransaction?.paymentType === 'cash' || stornoAlloc?.paymentType === 'cash';
  const hasNestedModal = isCashModalOpen || Boolean(stornoAlloc) || isWriteOffModalOpen;
  useOnClickOutside(modalRef, () => setSelectedScheduleId(null), Boolean(selectedScheduleId) && !hasNestedModal);
  useOnEscape(() => setSelectedScheduleId(null), Boolean(selectedScheduleId) && !hasNestedModal);
  useOnClickOutside(stornoDialogRef, () => setStornoAlloc(null), Boolean(stornoAlloc));
  useOnClickOutside(writeOffDialogRef, () => setIsWriteOffModalOpen(false), isWriteOffModalOpen);
  useOnEscape(() => setStornoAlloc(null), Boolean(stornoAlloc));
  useOnEscape(() => setIsWriteOffModalOpen(false), isWriteOffModalOpen && !stornoAlloc);
  useFocusTrap(modalRef, Boolean(selectedScheduleId) && !hasNestedModal);
  useFocusTrap(stornoDialogRef, Boolean(stornoAlloc));
  useFocusTrap(writeOffDialogRef, isWriteOffModalOpen);

  if (!selectedScheduleId || !schedule) return null;

  const today = new Date().toLocaleDateString('en-CA');
  const isOverdue = schedule.dueDate < today && isPayableSchedule(schedule);


  const generateReceiptData = (alloc: PaymentAllocation) => {
    if (!schedule) return null;
    const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
    const cust = customer || customers.find((c) => c.id === alloc.customerId);
    const dev = device || devices.find((d) => d.id === alloc.deviceId);

    const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash' || alloc.receiptNumber?.startsWith('PPD');
    const paymentType = isCash ? 'cash' : 'bank';

    const receiptNumber =
      alloc.receiptNumber ||
      tx?.receiptNumber ||
      (isCash
        ? `PD${new Date(alloc.allocatedAt || Date.now()).getFullYear()}${alloc.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-HOTOVOST`
        : `PD${new Date(alloc.allocatedAt || Date.now()).getFullYear()}${alloc.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-BANKA`);

    return {
      receiptNumber,
      date: alloc.allocatedAt,
      totalAmount: alloc.amount,
      cashierName: tx?.cashierName || currentUser?.fullName || 'Uživatel',
      payerName: cust?.name || tx?.counterAccountName || 'Plátce / Zákazník',
      payerIc: cust?.ic,
      payerAddress: [cust?.street, cust?.city, cust?.zip].filter(Boolean).join(', '),
      purpose: alloc.note || tx?.message || `Úhrada nájemného (${formatScheduleLabel(schedule, formatPeriod)}) - ${dev?.name || 'Zařízení'}`,
      paymentType: paymentType as 'cash' | 'bank',
      bankTransactionId: alloc.bankTransactionId,
      items: [
        {
          scheduleId: schedule.id,
          period: schedule.period,
          customerName: cust?.name || 'Zákazník',
          deviceName: dev?.name || 'Zařízení',
          deviceCode: dev?.code,
          vs: dev?.vs || '',
          amount: alloc.amount,
        },
      ],
    };
  };
  return (
    <>
      {!isCashModalOpen && !stornoAlloc && (
        <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
        <div ref={modalRef} role="dialog" aria-label="Detail předpisu" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-5xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
                <CalendarDays className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink tracking-tight">
                  Detail předpisu platby; {formatScheduleLabel(schedule, formatPeriod)}
                </h3>
                <p className="text-xs text-muted tabular-nums">
                  {schedule.invoiceNumber || `FV-${schedule.period.replace('-', '')}-${device?.vs ? device.vs.slice(-4) : '0000'}`}; VS: {schedule.vs}
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedScheduleId(null)}
              aria-label="Zavřít dialog"
              className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
            {schedule.status === 'cancelled' && (
              <div className="p-3 bg-danger-soft border border-danger-border rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-full bg-danger-soft text-danger">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-danger">Pohledávka byla odepsána / stornována</h4>
                    <p className="text-xs text-danger mt-0.5">
                      <span className="font-semibold">Důvod:</span> {schedule.note || 'Nespecifikováno'}
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs text-danger">
                  <div className="font-semibold">Odepsal: <span className="tabular-nums">{schedule.cancelledBy || 'Neznámý uživatel'}</span></div>
                  <div>Dne: <span className="tabular-nums">{schedule.cancelledAt ? new Date(schedule.cancelledAt).toLocaleString('cs-CZ') : '—'}</span></div>
                </div>
              </div>
            )}

            {/* Status & Financial Summary Banner */}
            <div className="p-3 bg-surface-subtle border border-rule rounded-lg flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-muted font-medium block">Aktuální stav úhrady:</span>
                <div className="mt-1">
                  <StatusBadge
                    type="schedule"
                    status={getScheduleEffectiveStatus(schedule)}
                    dueDate={schedule.dueDate}
                    period={schedule.period}
                    isPrepaid={schedule.isPrepaid}
                    scheduledAmount={schedule.scheduledAmount}
                    size="md"
                  />
                </div>
              </div>
              <div>
                <span className="text-muted font-medium block">Předepsaná částka:</span>
                <span className="text-sm tabular-nums font-bold text-ink">
                  {formatCurrency(schedule.scheduledAmount)}
                </span>
              </div>
              <div>
                <span className="text-muted font-medium block">Zaplaceno celkem:</span>
                <span className="text-sm tabular-nums font-bold text-success">
                  {formatCurrency(schedule.paidAmount)}
                </span>
              </div>
              <div>
                <span className="text-muted font-medium block">Zbývá doplatit:</span>
                <span className={`text-sm tabular-nums font-bold ${schedule.remainingAmount > 0 ? (isOverdue ? 'text-danger' : 'text-ink') : 'text-muted'}`}>
                  {formatCurrency(schedule.remainingAmount)}
                </span>
              </div>
            </div>

            {/* Customer & Device Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Customer Box */}
              <div className="p-3.5 border border-rule rounded-lg hover:border-rule-strong transition-colors">
                <div className="flex items-center justify-between text-ink-secondary mb-1.5">
                  <span className="font-bold text-xs text-muted flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Nájemce (Zákazník)
                  </span>
                  {customer && (
                    <button
                      onClick={() => {
                        setSelectedScheduleId(null);
                        navigateToCustomer(customer.id);
                      }}
                      className="text-xs text-primary-ink hover:text-primary-ink font-semibold flex items-center gap-0.5"
                    >
                      Otevřít detail <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="font-bold text-ink text-sm">{customer?.name || 'Neznámý'}</div>
                <div className="text-muted tabular-nums mt-1 space-y-0.5">
                  <div>E-mail: {customer?.email || '—'}</div>
                  <div>Adresa: {customer?.street || customer?.address || [customer?.city, customer?.zip].filter(Boolean).join(', ') || '—'}</div>
                  <div>Telefon: {customer?.phone || '—'}</div>
                </div>
              </div>

              {/* Device Box */}
              <div className="p-3.5 border border-rule rounded-lg hover:border-rule-strong transition-colors">
                <div className="flex items-center justify-between text-ink-secondary mb-1.5">
                  <span className="font-bold text-xs text-muted flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5" /> Pronajaté zařízení
                  </span>
                  {device && (
                    <button
                      onClick={() => {
                        setSelectedScheduleId(null);
                        navigateToDevice(device.id);
                      }}
                      className="text-xs text-primary-ink hover:text-primary-ink font-semibold flex items-center gap-0.5"
                    >
                      Otevřít detail <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="font-bold text-ink text-sm">{device?.name || 'Neznámé zařízení'}</div>
                <div className="text-muted tabular-nums mt-1 space-y-0.5">

                  <div>Typ: {device?.type}</div>
                  <div>Umístění: {device?.location || '—'}</div>
                </div>
              </div>
            </div>

            {/* Payment Details & Due Date */}
            <div className="border border-rule rounded-lg p-3.5 bg-surface space-y-2">
              <div className="font-bold text-ink text-xs ">
                Parametry předpisu
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums text-ink-secondary">
                <div>
                  <span className="text-ink-secondary block text-xs font-sans font-semibold">Variabilní symbol</span>
                  <span className="font-bold text-ink">{schedule.vs}</span>
                </div>
                <div>
                  <span className="text-ink-secondary block text-xs font-sans font-semibold">Datum splatnosti</span>
                  <span className="font-semibold text-ink">{formatDate(schedule.dueDate)}</span>
                </div>
                <div>
                  <span className="text-ink-secondary block text-xs font-sans font-semibold">Datum poslední úhrady</span>
                  <span className="font-semibold text-ink">{formatDate(schedule.lastPaymentDate) || '—'}</span>
                </div>
                <div>
                  <span className="text-ink-secondary block text-xs font-sans font-semibold">Číslo daňového dokladu</span>
                  <span className="font-semibold text-ink">{schedule.invoiceNumber || '—'}</span>
                </div>
              </div>
            </div>

            {/* History of Bank & Cash Allocations linked to this schedule */}
            <div>
              <div className="font-bold text-ink text-xs mb-2">
                Přiřazené úhrady ({linkedAllocations.length})
              </div>

              {linkedAllocations.length === 0 ? (
                <div className="p-3 border border-dashed border-rule-strong rounded text-center text-muted">
                  K tomuto předpisu zatím nebyla přiřazena žádná bankovní ani pokladní platba.
                </div>
              ) : (
                <div className="border border-rule rounded overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-surface-subtle border-b border-rule text-xs font-semibold text-ink-secondary">
                      <tr>
                        <th className="p-2.5 w-24">Datum úhrady</th>
                        <th className="p-2.5 w-40">Způsob / Doklad</th>
                        <th className="p-2.5 text-right w-24">Částka</th>
                        <th className="p-2.5 w-32">Autor / Zadal</th>
                        <th className="p-2.5">Poznámka</th>
                        <th className="p-2.5 text-center w-20">Akce</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule text-ink tabular-nums">
                      {linkedAllocations.map((alloc) => {
                        const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                        const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                        const isManual =
                          alloc.receiptNumber === 'Ruční vyrovnání / Zápočet' ||
                          alloc.note?.includes('Ruční vyrovnání') ||
                          alloc.bankTransactionId?.startsWith('MAN-');

                        return (
                          <tr key={alloc.id} className="hover:bg-surface-subtle transition-colors">
                            <td className="p-2.5 align-middle">{formatDate(alloc.allocatedAt)}</td>
                            <td className="p-2.5 font-sans align-middle">
                              {isManual ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-ink bg-primary-soft/90 border border-primary px-2 py-0.5 rounded">
                                  <Check className="w-3 h-3 text-primary-ink" />
                                  <span>Ruční vyrovnání / Zápočet</span>
                                </span>
                              ) : isCash ? (
                                <button
                                  type="button"
                                  onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-success bg-success-soft/70 hover:bg-success-soft border border-success-border px-2 py-0.5 rounded tabular-nums cursor-pointer transition-colors"
                                  title="Zobrazit a vytisknout pokladní doklad"
                                >
                                  <Banknote className="w-3 h-3 text-success" />
                                  <span>{alloc.receiptNumber || 'PPD'}</span>
                                  <Printer className="w-2.5 h-2.5 text-success ml-0.5 opacity-70" />
                                </button>
                              ) : (() => {
                                const rawDocNumber = alloc.bankTransactionId || '—';
                                const isLongHash = rawDocNumber.length > 20 && !rawDocNumber.includes(' ');
                                const shortDocNumber = isLongHash ? `${rawDocNumber.substring(0, 12)}…` : rawDocNumber;

                                return (
                                <div className="flex flex-col gap-0.5 group/copy relative">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                      className="font-semibold text-primary-ink hover:text-primary-ink hover:underline tabular-nums text-left inline-flex items-center gap-1 cursor-pointer"
                                      title={rawDocNumber}
                                    >
                                      <span>{shortDocNumber}</span>
                                      <Printer className="w-2.5 h-2.5 text-primary-ink opacity-70" />
                                    </button>
                                  </div>
                                  {tx && <div className="text-xs text-muted tabular-nums">{tx.counterAccount}</div>}
                                </div>
                                );
                              })()}
                            </td>
                            <td className="p-2.5 text-right font-bold text-success align-middle">{formatCurrency(alloc.amount)}</td>
                            <td className="p-2.5 font-sans align-middle">
                              {isCash ? (
                                <span className="text-xs text-ink-secondary truncate max-w-[120px] block" title={tx?.cashierName || 'Neznámý uživatel'}>
                                  {tx?.cashierName || 'Neznámý'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-secondary bg-surface-raised border border-rule px-1.5 py-0.5 rounded-sm">
                                  Bankovní import (GPC)
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-ink-secondary font-sans text-xs align-middle">{getPaymentDisplayNote(tx, alloc.note)}</td>
                            <td className="p-2.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {!isManual && (
                                  <button
                                    type="button"
                                    onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                    className={`p-1 rounded transition-colors cursor-pointer ${
                                      isCash
                                        ? 'text-muted hover:text-success hover:bg-success-soft'
                                        : 'text-muted hover:text-primary-ink hover:bg-primary-soft'
                                    }`}
                                    title={isCash ? 'Zobrazit / Vytisknout doklad PPD' : 'Zobrazit / Vytisknout potvrzení o bezhotovostní úhradě'}
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setStornoAlloc(alloc)}
                                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-bold transition-colors ${isCash ? 'text-danger hover:bg-danger-soft' : 'text-warning hover:bg-warning-soft'}`}
                                  title={isCash ? 'Účetně stornovat PPD' : 'Odpárovat bankovní transakci'}
                                >
                                  {isCash ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                                  <span>{isCash ? 'Stornovat' : 'Odpárovat'}</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="dialog-actions   border-t border-rule bg-surface-subtle flex items-center justify-between shrink-0">
            <button
              onClick={() => setSelectedScheduleId(null)}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors shadow-2xs cursor-pointer"
            >
              Zavřít
            </button>
            <div className="flex min-w-0 w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
              {isPayableSchedule(schedule) && (
                <button
                  onClick={() => setIsCashModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-success bg-success-soft/90 hover:bg-success-soft border border-success-border rounded-md transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4 text-success" />
                  <span>Zadat platbu v hotovosti</span>
                </button>
              )}
              {schedule.status !== 'paid' && schedule.status !== 'cancelled' && schedule.remainingAmount > 0 && (
                <button
                  onClick={() => setIsWriteOffModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-danger bg-surface border border-danger-border rounded-md hover:bg-danger-soft transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Odpis / Storno pohledávky</span>
                </button>
              )}
            </div>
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
          <div ref={writeOffDialogRef} role="dialog" aria-label="Odpis nedoplatku" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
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

      {stornoAlloc && (
        <div className="fixed inset-0 z-60 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div ref={stornoDialogRef} role="dialog" aria-label="Storno úhrady" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2.5 rounded-full bg-danger-soft text-danger shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-ink">
                    {isCashStorno ? 'Stornovat PPD (Hotovost)?' : 'Odpárovat bankovní platbu?'}
                  </h3>
                  <p className="text-xs text-ink-secondary leading-relaxed">
                    {isCashStorno ? 'Opravdu chcete stornovat hotovostní doklad ve výši' : 'Opravdu chcete odpárovat bankovní transakci ve výši'} <strong className="text-danger font-bold">{formatCurrency(stornoAlloc.amount)}</strong>? Předpis bude vrácen do stavu Nezaplaceno.
                  </p>
                </div>
              </div>

              <div className="p-3 bg-surface-subtle border border-rule rounded text-xs space-y-1.5 font-sans">
                <div className="flex justify-between text-ink-secondary">
                  <span>Číslo dokladu / ID:</span>
                  <span className="tabular-nums font-semibold text-ink">{stornoAlloc.receiptNumber || stornoAlloc.bankTransactionId || '—'}</span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>Datum úhrady:</span>
                  <span className="tabular-nums text-ink">{formatDate(stornoAlloc.allocatedAt)}</span>
                </div>
                {device && (
                  <div className="flex justify-between text-ink-secondary">
                    <span>Zařízení:</span>
                    <span className="font-semibold text-ink">{device.name} ({device.code})</span>
                  </div>
                )}
                {stornoAlloc.note && (
                  <div className="flex justify-between text-ink-secondary pt-1 border-t border-rule">
                    <span>Poznámka:</span>
                    <span className="text-ink italic">{stornoAlloc.note}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 bg-surface-raised border-t border-rule flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStornoAlloc(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors shadow-2xs cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="button"
                onClick={() => {
                  const transactionId = stornoAlloc.bankTransactionId;
                  setStornoAlloc(null);
                  if (isCashStorno) void cancelCashPayment(transactionId);
                  else void unpairBankPayment(transactionId);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-destructive hover:bg-destructive-hover rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                {isCashStorno ? <Trash2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                <span>{isCashStorno ? 'Stornovat' : 'Odpárovat'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
