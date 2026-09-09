import React from 'react';
import {
  X,
  CreditCard,
  ArrowLeftRight,
  CheckCircle2,
  AlertCircle,
  Link,
  Clock,
  ExternalLink,
  Banknote,
  Building,
  Printer
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../common/StatusBadge';

export const TransactionDetailModal: React.FC = () => {
  const {
    selectedTransactionId,
    setSelectedTransactionId,
    setGlobalReceiptData,
    transactions,
    settings,
    updateTransaction,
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
  } = useApp();

  const [refreshKey, setRefreshKey] = React.useState(0);

  if (!selectedTransactionId) return null;

  const transaction = transactions.find((t) => t.id === selectedTransactionId);
  if (!transaction) return null;

  const totalAllocated = transaction.allocations.reduce((sum, a) => sum + a.amount, 0);
  const remainingToAllocate = Math.max(0, transaction.amount - totalAllocated);
  const isCash = transaction.paymentType === 'cash';

  const handleOpenPairing = () => {
    setSelectedTransactionId(null);
    setPairingTransaction(transaction);
  };

  // Printable receipt metadata if cash
  const firstAlloc = transaction.allocations[0];
  const primaryCustomer = firstAlloc ? customers.find((c) => c.id === firstAlloc.customerId) : null;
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
    payerAddress: primaryCustomer?.street ? `${primaryCustomer.street}, ${primaryCustomer.city}` : undefined,
    purpose: transaction.message || (isCash ? 'Příjmový pokladní doklad za pronájem zařízení' : 'Úhrada nájemného převodem na bankovní účet'),
    paymentType: (isCash ? 'cash' : 'bank') as 'cash' | 'bank',
    bankTransactionId: transaction.id,
    items: receiptItems,
    providerDetails: transaction.receiptSnapshot?.providerDetails || undefined,
  };

  const handleRegenerate = () => {
    if (updateTransaction) {
      updateTransaction(transaction.id, {
        receiptSnapshot: {
          providerDetails: {
            companyName: settings.companyName,
            ico: settings.ico,
            dic: settings.dic,
            address: settings.address,
            contactEmail: settings.contactEmail,
            contactPhone: settings.contactPhone,
            bankAccount: settings.bankAccount,
            bankCode: settings.bankCode,
          }
        }
      });
      alert('Doklad byl úspěšně aktualizován dle platného nastavení.');
    }
  };

  return (
    <>
            {true && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-2.5">
              <div className={`p-2 rounded-lg ${isCash ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                {isCash ? (
                  <Banknote className="w-5 h-5" />
                ) : (
                  <CreditCard className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isCash
                    ? `Příjmový pokladní doklad (PPD) • ${transaction.receiptNumber || transaction.id}`
                    : `Detail bankovní transakce • ${transaction.id}`}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Datum zaúčtování: {formatDate(transaction.date)}
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedTransactionId(null)}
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
                <span className="text-slate-500 font-medium block">Stav:</span>
                <div className="mt-1 flex items-center">
                  <StatusBadge type="transaction" status={transaction.status} size="md" />
                </div>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Celková částka:</span>
                <span className="text-base font-mono font-bold text-slate-900">
                  {formatCurrency(transaction.amount)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Využito / Spárováno:</span>
                <span className="text-sm font-mono font-bold text-emerald-700">
                  {formatCurrency(totalAllocated)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-medium block">Zbývá k přiřazení:</span>
                <span className={`text-sm font-mono font-bold ${remainingToAllocate > 0 ? 'text-amber-700' : 'text-slate-600'}`}>
                  {formatCurrency(remainingToAllocate)}
                </span>
              </div>
            </div>

            {/* Raw Bank / Cash Data */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider">
                  {isCash ? 'Údaje o pokladní úhradě' : 'Údaje z bankovního výpisu'}
                </div>
                {isCash && (
                  <button
                    onClick={() => { setGlobalReceiptData(receiptData); setSelectedTransactionId(null); }}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Stáhnout / Tisknout PPD</span>
                  </button>
                )}
              </div>

              {isCash ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-700 font-mono">
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Číslo dokladu (PPD)</span>
                    <span className="font-bold text-emerald-800">{transaction.receiptNumber || `PD${new Date(transaction.date).getFullYear()}${transaction.id.replace(/[^0-9]/g, '').slice(-4) || '1001'}-HOTOVOST`}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Plátce (Zákazník)</span>
                    <span className="font-semibold text-slate-900">{transaction.counterAccountName || 'Neuvedeno'}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Variabilní symbol</span>
                    <span className="font-bold text-blue-700">{transaction.vs || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Pokladník / Zapsal</span>
                    <span className="font-semibold text-slate-800">{transaction.cashierName || currentUser?.fullName || 'Uživatel'}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Účel platby / Poznámka</span>
                    <span className="font-sans italic text-slate-800">"{transaction.message || '—'}"</span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-700 font-mono">
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Číslo protiúčtu</span>
                    <span className="font-semibold text-slate-900">{transaction.counterAccount}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Název účtu plátce</span>
                    <span className="font-semibold text-slate-900">{transaction.counterAccountName || 'Neuvedeno'}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Variabilní symbol</span>
                    <span className="font-bold text-blue-700">{transaction.vs || '— (nevyplněn)'}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 block text-[10px] uppercase font-sans font-semibold">Zpráva pro příjemce</span>
                    <span className="font-sans italic text-slate-800">"{transaction.message || '—'}"</span>
                  </div>
                </div>
              )}
            </div>

            {/* Allocations / Linked Items */}
            <div>
              <div className="font-bold text-slate-800 uppercase text-[10px] tracking-wider mb-2 flex items-center justify-between">
                <span>Přiřazeno k (Zákazník → Zařízení → Předpis)</span>
              </div>

              {transaction.allocations.length === 0 ? (
                <div className="p-6 border border-dashed border-amber-200 bg-amber-50/50 rounded-lg text-center space-y-2">
                  <AlertCircle className="w-6 h-6 text-amber-500 mx-auto" />
                  <div className="font-semibold text-slate-800">Tato platba zatím není přiřazena k žádnému předpisu</div>
                  <p className="text-slate-600 text-[11px] max-w-md mx-auto">
                    Systém nenašel automatickou shodu dle variabilního symbolu. Použijte tlačítko v patičce pro ruční přiřazení k zákazníkovi a konkrétnímu předpisu.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {transaction.allocations.filter(Boolean).map((alloc) => {
                    const cust = customers.find((c) => c.id === alloc.customerId);
                    const dev = devices.find((d) => d.id === alloc.deviceId);
                    const sch = schedules.find((s) => s.id === alloc.paymentScheduleId);

                    return (
                      <div
                        key={alloc.id}
                        className="p-3 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (cust) navigateToCustomer(cust.id);
                              }}
                              className="hover:text-blue-600 hover:underline"
                            >
                              {cust?.name || 'Zákazník'}
                            </button>
                            <span className="text-slate-600">→</span>
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (dev) navigateToDevice(dev.id);
                              }}
                              className="hover:text-blue-600 hover:underline"
                            >
                              {dev?.name || 'Zařízení'}
                            </button>
                            <span className="text-slate-600">→</span>
                            <button
                              onClick={() => {
                                setSelectedTransactionId(null);
                                if (sch) navigateToSchedule(sch.id);
                              }}
                              className="hover:text-blue-600 hover:underline font-mono"
                            >
                              {sch ? formatPeriod(sch.period) : 'Předpis'}
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            Alokováno: {formatDate(alloc.allocatedAt)} • {alloc.note || (isCash ? 'Hotovostní úhrada' : 'Bankovní párování')}
                          </div>
                        </div>

                        <div className="text-right font-mono">
                          <span className="font-bold text-emerald-700 text-sm">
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
          <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
            <button
              onClick={() => setSelectedTransactionId(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              Zavřít
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setGlobalReceiptData(receiptData); setSelectedTransactionId(null); }}
                className={`px-4 py-2 text-xs font-semibold rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer ${
                  isCash
                    ? 'text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300'
                    : 'text-blue-800 bg-blue-100 hover:bg-blue-200 border border-blue-300'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>{isCash ? 'Stáhnout / Tisknout PPD' : 'Doklad o úhradě převodem'}</span>
              </button>
              {remainingToAllocate > 0 && (
                <button
                  onClick={handleOpenPairing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-xs flex items-center gap-1.5"
                >
                  <Link className="w-4 h-4" />
                  <span>Přiřadit ke klientovi / předpisu</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      )}


    </>
  );
};
