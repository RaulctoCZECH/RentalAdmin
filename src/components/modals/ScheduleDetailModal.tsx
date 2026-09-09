import React, { useState, useMemo } from 'react';
import {
  X,
  CalendarDays,
  HardDrive,
  Users,
  Check,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  CreditCard,
  ArrowRight,
  FileText,
  Banknote,
  Wallet,
  Printer,
  Trash2
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';
import { CashPaymentModal } from './CashPaymentModal';
import { PaymentAllocation } from '../../types';

export const ScheduleDetailModal: React.FC = () => {
  const {
    selectedScheduleId,
    setSelectedScheduleId,
    setGlobalReceiptData,
    schedules,
    updateTransaction,
    settings,
    customers,
    devices,
    allocations,
    transactions,
    stornoPaymentAllocation,
    currentUser,
    formatCurrency,
    formatDate,
    formatPeriod,
    navigateToCustomer,
    navigateToDevice,
    manualMarkSchedulePaid,
    batchMarkSchedulesPaid
  } = useApp();

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [stornoAlloc, setStornoAlloc] = useState<PaymentAllocation | null>(null);

  const schedule = schedules.find((s) => s.id === selectedScheduleId);
  const customer = schedule ? customers.find((c) => c.id === schedule.customerId) : null;
  const device = schedule ? devices.find((d) => d.id === schedule.deviceId) : null;
  const linkedAllocations = schedule
    ? allocations
        .filter((a) => a.paymentScheduleId === schedule.id)
        .sort((a, b) => (b.allocatedAt || '').localeCompare(a.allocatedAt || ''))
    : [];




  if (!selectedScheduleId || !schedule) return null;

  const today = new Date().toLocaleDateString('en-CA');
  const isOverdue = schedule.dueDate < today && schedule.status !== 'paid' && schedule.remainingAmount > 0;

  const handleMarkAsPaid = () => {
    manualMarkSchedulePaid(schedule.id);
  };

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
      payerAddress: cust?.street ? `${cust.street}, ${cust.city}` : (cust?.city ? cust.city : undefined),
      purpose: alloc.note || tx?.message || `Úhrada nájemného (${formatPeriod(schedule.period)}) - ${dev?.name || 'Zařízení'}`,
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-2.5">
              <CalendarDays className="w-5 h-5 text-blue-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Detail předpisu platby • {formatPeriod(schedule.period)}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {schedule.invoiceNumber || schedule.id} • VS: {schedule.vs}
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedScheduleId(null)}
              className="p-1 rounded text-slate-600 hover:text-slate-700 hover:bg-slate-200 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
            {/* Status & Financial Summary Banner */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-slate-500 font-medium block">Aktuální stav úhrady:</span>
                <div className="mt-1">
                  <StatusBadge
                    type="schedule"
                    status={schedule.status}
                    dueDate={schedule.dueDate}
                    period={schedule.period}
                    isPrepaid={schedule.isPrepaid}
                    size="md"
                  />
                </div>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Předepsaná částka:</span>
                <span className="text-sm font-mono font-bold text-slate-900">
                  {formatCurrency(schedule.scheduledAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Zaplaceno celkem:</span>
                <span className="text-sm font-mono font-bold text-emerald-700">
                  {formatCurrency(schedule.paidAmount)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Zbývá doplatit:</span>
                <span className={`text-sm font-mono font-bold ${schedule.remainingAmount > 0 ? (isOverdue ? 'text-rose-700' : 'text-slate-800') : 'text-slate-500'}`}>
                  {formatCurrency(schedule.remainingAmount)}
                </span>
              </div>
            </div>

            {/* Customer & Device Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Customer Box */}
              <div className="p-3.5 border border-slate-200 rounded-lg hover:border-slate-300 transition-colors">
                <div className="flex items-center justify-between text-slate-600 mb-1.5">
                  <span className="font-bold text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Nájemce (Zákazník)
                  </span>
                  {customer && (
                    <button
                      onClick={() => {
                        setSelectedScheduleId(null);
                        navigateToCustomer(customer.id);
                      }}
                      className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                    >
                      Otevřít detail <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="font-bold text-slate-900 text-sm">{customer?.name || 'Neznámý'}</div>
                <div className="text-slate-500 font-mono mt-1 space-y-0.5">
                  <div>E-mail: {customer?.email || '—'}</div>
                  <div>Adresa: {customer?.street || customer?.address || [customer?.city, customer?.zip].filter(Boolean).join(', ') || '—'}</div>
                  <div>Telefon: {customer?.phone || '—'}</div>
                </div>
              </div>

              {/* Device Box */}
              <div className="p-3.5 border border-slate-200 rounded-lg hover:border-slate-300 transition-colors">
                <div className="flex items-center justify-between text-slate-600 mb-1.5">
                  <span className="font-bold text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5" /> Pronajaté zařízení
                  </span>
                  {device && (
                    <button
                      onClick={() => {
                        setSelectedScheduleId(null);
                        navigateToDevice(device.id);
                      }}
                      className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                    >
                      Otevřít detail <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="font-bold text-slate-900 text-sm">{device?.name || 'Neznámé zařízení'}</div>
                <div className="text-slate-500 font-mono mt-1 space-y-0.5">

                  <div>Typ: {device?.type}</div>
                  <div>Umístění: {device?.location || '—'}</div>
                </div>
              </div>
            </div>

            {/* Payment Details & Due Date */}
            <div className="border border-slate-200 rounded-lg p-3.5 bg-white space-y-2">
              <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider">
                Parametry předpisu
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-slate-700">
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Variabilní symbol</span>
                  <span className="font-bold text-slate-900">{schedule.vs}</span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Datum splatnosti</span>
                  <span className="font-semibold text-slate-900">{formatDate(schedule.dueDate)}</span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Datum poslední úhrady</span>
                  <span className="font-semibold text-slate-900">{formatDate(schedule.lastPaymentDate) || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Číslo daňového dokladu</span>
                  <span className="font-semibold text-slate-900">{schedule.invoiceNumber || '—'}</span>
                </div>
              </div>
            </div>

            {/* History of Bank & Cash Allocations linked to this schedule */}
            <div>
              <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider mb-2">
                Přiřazené úhrady ({linkedAllocations.length})
              </div>

              {linkedAllocations.length === 0 ? (
                <div className="p-4 border border-dashed border-slate-300 rounded text-center text-slate-500">
                  K tomuto předpisu zatím nebyla přiřazena žádná bankovní ani pokladní platba.
                </div>
              ) : (
                <div className="border border-slate-200 rounded overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="p-2.5">Datum úhrady</th>
                        <th className="p-2.5">Způsob / Doklad</th>
                        <th className="p-2.5 text-right">Částka</th>
                        <th className="p-2.5">Poznámka</th>
                        <th className="p-2.5 text-center w-20">Akce</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-800 font-mono">
                      {linkedAllocations.map((alloc) => {
                        const tx = transactions.find((t) => t.id === alloc.bankTransactionId);
                        const isCash = alloc.paymentType === 'cash' || tx?.paymentType === 'cash';
                        const isManual =
                          alloc.receiptNumber === 'Ruční vyrovnání / Zápočet' ||
                          alloc.note?.includes('Ruční vyrovnání') ||
                          alloc.bankTransactionId?.startsWith('MAN-');

                        return (
                          <tr key={alloc.id} className="hover:bg-slate-50 transition-colors">
                            <td className="p-2.5">{formatDate(alloc.allocatedAt)}</td>
                            <td className="p-2.5 font-sans">
                              {isManual ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 bg-blue-100/90 border border-blue-200 px-2 py-0.5 rounded">
                                  <Check className="w-3 h-3 text-blue-700" />
                                  <span>Ruční vyrovnání / Zápočet</span>
                                </span>
                              ) : isCash ? (
                                <button
                                  type="button"
                                  onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/70 hover:bg-emerald-200 border border-emerald-300 px-2 py-0.5 rounded font-mono cursor-pointer transition-colors"
                                  title="Zobrazit a vytisknout pokladní doklad"
                                >
                                  <Banknote className="w-3 h-3 text-emerald-700" />
                                  <span>{alloc.receiptNumber || 'PPD'}</span>
                                  <Printer className="w-2.5 h-2.5 text-emerald-600 ml-0.5 opacity-70" />
                                </button>
                              ) : (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                    className="font-semibold text-blue-700 hover:text-blue-900 hover:underline font-mono text-left inline-flex items-center gap-1 cursor-pointer"
                                    title="Zobrazit Potvrzení o bezhotovostní úhradě"
                                  >
                                    <span>{alloc.bankTransactionId}</span>
                                    <Printer className="w-2.5 h-2.5 text-blue-500 opacity-70" />
                                  </button>
                                  {tx && <div className="text-[10px] text-slate-500 font-mono">{tx.counterAccount}</div>}
                                </div>
                              )}
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-700">{formatCurrency(alloc.amount)}</td>
                            <td className="p-2.5 text-slate-600 font-sans text-[11px]">{alloc.note || '—'}</td>
                            <td className="p-2.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {!isManual && (
                                  <button
                                    type="button"
                                    onClick={() => { const data = generateReceiptData(alloc); if(data) { setGlobalReceiptData(data); setSelectedScheduleId(null); } }}
                                    className={`p-1 rounded transition-colors cursor-pointer ${
                                      isCash
                                        ? 'text-slate-500 hover:text-emerald-700 hover:bg-emerald-50'
                                        : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                                    }`}
                                    title={isCash ? 'Zobrazit / Vytisknout doklad PPD' : 'Zobrazit / Vytisknout potvrzení o bezhotovostní úhradě'}
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setStornoAlloc(alloc)}
                                  className="p-1 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                  title="Stornovat tuto platbu"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
          <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
            <button
              onClick={() => setSelectedScheduleId(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              Zavřít
            </button>
            <div className="flex items-center gap-3">
              {schedule.remainingAmount > 0 && (
                <button
                  onClick={() => setIsCashModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-100/90 hover:bg-emerald-200 border border-emerald-300 rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Banknote className="w-4 h-4 text-emerald-700" />
                  <span>Zadat platbu v hotovosti</span>
                </button>
              )}
              {schedule.status !== 'paid' && schedule.remainingAmount > 0 && (
                <button
                  onClick={handleMarkAsPaid}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Ručně označit jako uhrazeno</span>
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



      {stornoAlloc && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="p-2.5 rounded-full bg-rose-100 text-rose-700 shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900">
                    Stornovat zaevidovanou platbu?
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Opravdu chcete stornovat tuto platbu ve výši <strong className="text-rose-700 font-bold">{formatCurrency(stornoAlloc.amount)}</strong>? Předpis bude vrácen do stavu Nezaplaceno.
                  </p>
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs space-y-1.5 font-sans">
                <div className="flex justify-between text-slate-600">
                  <span>Číslo dokladu / ID:</span>
                  <span className="font-mono font-semibold text-slate-900">{stornoAlloc.receiptNumber || stornoAlloc.bankTransactionId || '—'}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Datum úhrady:</span>
                  <span className="font-mono text-slate-900">{formatDate(stornoAlloc.allocatedAt)}</span>
                </div>
                {device && (
                  <div className="flex justify-between text-slate-600">
                    <span>Zařízení:</span>
                    <span className="font-semibold text-slate-900">{device.name} ({device.code})</span>
                  </div>
                )}
                {stornoAlloc.note && (
                  <div className="flex justify-between text-slate-600 pt-1 border-t border-slate-200">
                    <span>Poznámka:</span>
                    <span className="text-slate-800 italic">{stornoAlloc.note}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 bg-slate-100 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStornoAlloc(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="button"
                onClick={() => {
                  stornoPaymentAllocation(stornoAlloc.id);
                  setStornoAlloc(null);
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Stornovat platbu</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
