import React from 'react';
import { X, Printer, Banknote, Building2, ArrowDownLeft, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export interface ReceiptData {
  receiptNumber: string;
  date: string;
  totalAmount: number;
  cashierName?: string;
  payerName: string;
  payerIc?: string;
  payerAddress?: string;
  purpose?: string;
  paymentType?: 'cash' | 'bank' | 'bank_transfer' | 'prevod';
  bankTransactionId?: string;
  providerDetails?: {
    companyName?: string;
    ico?: string;
    dic?: string;
    address?: string;
    contactEmail?: string;
    contactPhone?: string;
    bankAccount?: string;
    bankCode?: string;
  };
  items: Array<{
    scheduleId: string;
    period: string;
    customerName: string;
    deviceName: string;
    deviceCode?: string;
    vs: string;
    amount: number;
  }>;
}

interface ReceiptModalProps {
  receiptData: ReceiptData;
  isOpen: boolean;
  onClose: () => void;
  onRegenerate?: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  receiptData,
  isOpen,
  onClose,
  onRegenerate,
}) => {
  const { settings, currentUser,
    formatCurrency, formatDate, formatPeriod } = useApp();

  if (!isOpen) return null;

  const isCash = receiptData.paymentType === 'cash' || (receiptData.receiptNumber && receiptData.receiptNumber.includes('HOTOVOST'));
  const isBankTransfer = !isCash;
  
  let displayEmail = receiptData.providerDetails?.contactEmail || settings.contactEmail || 'info@techrent.cz';
  if (displayEmail.includes('xn--')) {
    displayEmail = 'info@techrent.cz';
  }

  const handleSavePdf = () => {
    const printableElement = document.getElementById('printable-receipt-card');
    if (!printableElement) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) {
      document.body.removeChild(iframe);
      return;
    }

    const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((el) => el.outerHTML)
      .join('\n');

    iframeDoc.open();
    iframeDoc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${receiptData.receiptNumber}</title>
          ${styleTags}
          <style>
            @page { size: A4 portrait; margin: 15mm; }
            body { background: white !important; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            #printable-receipt-card { 
              box-shadow: none !important;
              border: none !important;
            }
          </style>
        </head>
        <body>
          ${printableElement.outerHTML}
        </body>
      </html>
    `);
    iframeDoc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 5000); // 5s to ensure print dialog opens before iframe is removed
    }, 250);
  };

  const cashierOrProcessor = receiptData.cashierName || currentUser?.fullName || 'Uživatel';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:bg-transparent print:p-0 print:block print:inset-0">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 print:m-0 print:p-0 print:border-none print:shadow-none print:max-w-none print:w-full print:static print:bg-white print:block print:z-9999">
        {/* Header - Non-printable controls */}
        <div
          className={`px-6 py-4 border-b border-slate-200 flex items-center justify-between print:hidden ${
            isBankTransfer ? 'bg-blue-50/80' : 'bg-emerald-50/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded ${
                isBankTransfer ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isBankTransfer ? (
                <Building2 className="w-5 h-5" />
              ) : (
                <Banknote className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isBankTransfer
                  ? 'Potvrzení o úhradě převodem'
                  : 'Příjmový pokladní doklad (PPD)'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {receiptData.receiptNumber} • Vystaveno k tisku
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="p-1 rounded text-slate-600 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Paper Container */}
        <div className="flex-1 overflow-y-auto p-8 bg-slate-50 print:bg-white print:p-0 print:overflow-visible">
          <div
            id="printable-receipt-card"
            className="max-w-xl mx-auto bg-white border border-slate-300 rounded-lg p-6 shadow-sm print:border-slate-800 print:shadow-none print:rounded-none space-y-6 text-xs text-slate-800"
          >
            {/* Header Document Banner */}
            <div className="border-b-2 border-slate-800 pb-4 flex items-start justify-between">
              <div>
                <span
                  className={`text-[10px] uppercase font-bold tracking-widest ${
                    isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                  }`}
                >
                  Originál dokladu
                </span>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight mt-0.5">
                  {isBankTransfer
                    ? 'POTVRZENÍ O BEZHOTOVOSTNÍ ÚHRADĚ'
                    : 'PŘÍJMOVÝ POKLADNÍ DOKLAD'}
                </h1>
                <div
                  className={`text-sm font-mono font-bold mt-1 ${
                    isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                  }`}
                >
                  Číslo: {receiptData.receiptNumber}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] text-slate-500 uppercase">Datum vystavení</div>
                <div className="font-mono font-bold text-sm text-slate-900">{formatDate(receiptData.date)}</div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                  {isBankTransfer ? 'Spárováno s bankovním účtem' : 'Pokladna: HLAVNÍ'}
                </div>
              </div>
            </div>

            {/* Parties Grid (Příjemce vs Plátce) */}
            <div className="grid grid-cols-2 gap-6 border-b border-slate-200 pb-5">
              {/* Příjemce */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Příjemce (Dodavatel)
                </span>
                <div className="font-bold text-slate-900 text-sm">{receiptData.providerDetails?.companyName || settings.companyName || 'MedEquip Rent s.r.o.'}</div>
                <div className="text-slate-600 font-mono text-[11px] leading-relaxed">
                  IČO: {receiptData.providerDetails?.ico || settings.ico || 'Neuvedeno'} • DIČ: {receiptData.providerDetails?.dic || settings.dic || 'Neuvedeno'}<br />
                  {receiptData.providerDetails?.address || settings.address || 'Adresa chybí'}<br />
                  Bankovní účet: {receiptData.providerDetails?.bankAccount || settings.bankAccount}/{receiptData.providerDetails?.bankCode || settings.bankCode}
                </div>
              </div>

              {/* Plátce */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Plátce (Zákazník)
                </span>
                <div className="font-bold text-slate-900 text-sm">{receiptData.payerName}</div>
                <div className="text-slate-600 font-mono text-[11px] leading-relaxed">

                  {receiptData.payerAddress || 'Adresa sídla odběratele'}<br />
                  {isBankTransfer ? 'Forma úhrady: Bankovním převodem' : 'Forma úhrady: V hotovosti'}
                </div>
              </div>
            </div>

            {/* Items Table */}
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Předmět úhrady / Položky předpisu nájemného
              </div>
              <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 font-mono text-[11px]">
                    <tr>
                      <th className="p-2">Předpis / Období</th>
                      <th className="p-2">Zařízení</th>
                      <th className="p-2">VS</th>
                      <th className="p-2 text-right">Uhrazeno</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {receiptData.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="p-2 font-bold text-slate-900">
                          {formatPeriod(item.period)}
                        </td>
                        <td className="p-2 font-sans text-slate-800">
                          <div>{item.deviceName}</div>
                          {item.deviceCode && (
                            <span className="text-[10px] text-slate-500 font-mono">Kód: {item.deviceCode}</span>
                          )}
                        </td>
                        <td className="p-2 font-bold text-blue-700">
                          {item.vs}
                        </td>
                        <td
                          className={`p-2 text-right font-bold text-sm ${
                            isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                          }`}
                        >
                          {formatCurrency(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Purpose / Note (for cash / PPD) */}
            {!isBankTransfer && receiptData.purpose && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-700">
                <span className="font-semibold block text-slate-500 uppercase text-[9px]">Účel platby / Poznámka</span>
                <span>{receiptData.purpose}</span>
              </div>
            )}

            {/* Grand Total Banner */}
            <div
              className={`p-4 rounded-lg flex items-center justify-between font-mono ${
                isBankTransfer
                  ? 'bg-blue-50/70 border-2 border-blue-600'
                  : 'bg-emerald-50/80 border-2 border-emerald-600'
              }`}
            >
              <div>
                <span
                  className={`text-[10px] uppercase font-sans font-bold block ${
                    isBankTransfer ? 'text-blue-900' : 'text-emerald-900'
                  }`}
                >
                  {isBankTransfer ? 'CELKEM PŘIJATO PŘEVODEM' : 'Celkem přijato v hotovosti'}
                </span>
              </div>
              <div
                className={`text-xl font-bold ${
                  isBankTransfer ? 'text-blue-900' : 'text-emerald-900'
                }`}
              >
                {formatCurrency(receiptData.totalAmount)}
              </div>
            </div>

            {/* Signatures / Processing Footer */}
            {isBankTransfer ? (
              <div className="pt-6 border-t border-slate-200">
                <div className="flex justify-end">
                  <div className="text-center w-72 space-y-1.5">
                    <div className="text-xs font-medium text-blue-700 tracking-wider">
                      ELEKTRONICKY ZPRACOVÁNO V SYSTÉMU
                    </div>
                    <div className="border-b border-slate-300 w-full my-1.5"></div>
                    <div className="text-[10px] text-slate-500 tracking-wider uppercase font-medium">
                      OVĚŘENÝ ELEKTRONICKÝ ZÁZNAM TRANSAKCE
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200">
                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-slate-400 h-6"></div>
                  <div className="text-[10px] text-slate-600 uppercase">
                    Podpis plátce (složil)
                  </div>
                </div>

                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-slate-400 h-6 flex items-end justify-center font-serif text-slate-700 italic pb-0.5 text-[11px]">
                    {cashierOrProcessor}
                  </div>
                  <div className="text-[10px] text-slate-600 uppercase">
                    Podpis pokladníka (přijal: <strong>{cashierOrProcessor}</strong>)
                  </div>
                </div>
              </div>
            )}

            <div className="text-center pt-2 text-[10px] text-slate-600 print:text-slate-600">
              Doklad byl vygenerován elektronickým systémem správy pronájmů dne {formatDate(receiptData.date)}.<br />
              V případě dotazů: {receiptData.providerDetails?.contactPhone || settings.contactPhone} | {displayEmail}
            </div>
          </div>
        </div>

        {/* Footer - Non-printable */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between print:hidden">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Zavřít
          </button>
          <div className="flex items-center gap-2">
            {onRegenerate && (
              <button
                onClick={onRegenerate}
                className="flex items-center gap-1.5 px-4 py-2 text-slate-600 bg-white border border-slate-300 rounded text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Přegenerovat doklad</span>
              </button>
            )}
            <button
              onClick={handleSavePdf}
              className={`flex items-center gap-1.5 px-5 py-2 text-white rounded text-sm font-semibold transition-colors shadow-sm cursor-pointer ${
                isBankTransfer
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>Uložit PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
