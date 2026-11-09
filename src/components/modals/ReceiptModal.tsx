import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useRef } from 'react';
import { X, Printer, Banknote, Building2, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ReceiptData } from '../../types';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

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

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const isExpense = receiptData.receiptKind === 'expense';
  const provider = receiptData.providerDetails ?? settings;
  const isCash = receiptData.paymentType === 'cash' || (receiptData.receiptNumber && receiptData.receiptNumber.includes('HOTOVOST'));
  const isBankTransfer = !isCash;
  
  let displayEmail = provider.contactEmail || 'Neuvedeno';
  if (displayEmail.includes('xn--')) {
    displayEmail = 'Neuvedeno';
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
          <title>${receiptData.receiptNumber.replace(/[&<>"']/g, value => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[value]!))}</title>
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
      <div ref={modalRef} role="dialog" aria-label="Náhled dokladu" aria-modal="true" className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 print:m-0 print:p-0 print:border-none print:shadow-none print:max-w-none print:w-full print:static print:bg-white print:block print:z-9999">
        {/* Header - Non-printable controls */}
        <div
          className={`px-4 py-2 border-b border-slate-100 flex items-center justify-between print:hidden shrink-0 ${
            isBankTransfer ? 'bg-blue-50/80' : 'bg-emerald-50/70'
          }`}
        >
          <div className="flex items-center gap-2">
            <div
              className={`p-1 rounded ${
                isBankTransfer ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {isBankTransfer ? (
                <Building2 className="w-3.5 h-3.5" />
              ) : (
                <Banknote className="w-3.5 h-3.5" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {isBankTransfer
                  ? 'Potvrzení o úhradě převodem'
                  : isExpense ? 'Výdajový pokladní doklad (VPD)' : 'Příjmový pokladní doklad (PPD)'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {receiptData.receiptNumber} • {receiptData.cancelled ? 'STORNOVÁNO' : 'Vystaveno k tisku'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={confirmClose}
              aria-label="Zavřít dialog"
              className="p-2 rounded-lg text-slate-600 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Paper Container */}
        <div className="flex-1 overflow-y-auto p-4 bg-slate-50 print:bg-white print:p-0 print:overflow-visible">
          <div
            id="printable-receipt-card"
            className="max-w-xl mx-auto bg-white border border-slate-300 rounded-lg p-6 shadow-sm print:border-slate-800 print:shadow-none print:rounded-none space-y-6 text-xs text-slate-800"
          >
            {/* Header Document Banner */}
            <div className="border-b-2 border-slate-800 pb-4 flex items-start justify-between">
              <div>
                <span
                  className={`text-xs uppercase font-bold tracking-widest ${
                    receiptData.cancelled ? 'text-rose-800' : isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                  }`}
                >
                  {receiptData.cancelled ? 'STORNOVÁNO' : receiptData.historicalDetailsUnverified ? 'Historický náhled' : 'Originál dokladu'}
                </span>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight mt-0.5">
                  {isBankTransfer
                    ? 'POTVRZENÍ O BEZHOTOVOSTNÍ ÚHRADĚ'
                    : isExpense ? 'VÝDAJOVÝ POKLADNÍ DOKLAD' : 'PŘÍJMOVÝ POKLADNÍ DOKLAD'}
                </h1>
                <div
                  className={`text-sm font-mono font-bold mt-1 ${
                    receiptData.cancelled ? 'text-rose-800' : isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                  }`}
                >
                  Číslo: {receiptData.receiptNumber}
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs text-slate-500 uppercase">Datum vystavení</div>
                <div className="font-mono font-bold text-sm text-slate-900">{formatDate(receiptData.date)}</div>
                <div className="text-xs text-slate-500 font-mono mt-0.5">
                  {isBankTransfer ? 'Spárováno s bankovním účtem' : 'Pokladna: HLAVNÍ'}
                </div>
              </div>
            </div>

            {receiptData.historicalDetailsUnverified && <p className="p-3 border border-amber-300 bg-amber-50 text-amber-950">U tohoto staršího dokladu nebyly uchovány původní údaje vystavitele a plátce. Náhled používá dnešní evidenci; pro původní znění použijte archivovaný doklad.</p>}
            {/* Parties Grid (Příjemce vs Plátce) */}
            <div className="grid grid-cols-2 gap-6 border-b border-slate-200 pb-5">
              {/* Příjemce */}
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  {isExpense ? 'Vydal (Dodavatel)' : 'Příjemce (Dodavatel)'}
                </span>
                <div className="font-bold text-slate-900 text-sm">{provider.companyName || 'Neuvedeno'}</div>
                <div className="text-slate-600 font-mono text-xs leading-relaxed">
                  IČO: {provider.ico || 'Neuvedeno'} • DIČ: {provider.dic || 'Neuvedeno'}<br />
                  {provider.address || 'Adresa chybí'}<br />
                  Bankovní účet: {provider.bankAccount}/{provider.bankCode}
                </div>
              </div>

              {/* Plátce */}
              <div className="space-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  {isExpense ? 'Příjemce (Zákazník)' : 'Plátce (Zákazník)'}
                </span>
                <div className="font-bold text-slate-900 text-sm">{receiptData.payerName}</div>
                <div className="text-slate-600 font-mono text-xs leading-relaxed">

                  {receiptData.payerAddress || 'Adresa neuvedena'}<br />
                  {isBankTransfer ? 'Forma úhrady: Bankovním převodem' : 'Forma úhrady: V hotovosti'}
                </div>
              </div>
            </div>

            {/* Items Table */}
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {isExpense ? 'Předmět výplaty' : 'Předmět úhrady / Položky předpisu nájemného'}
              </div>
              {receiptData.items.length > 0 && <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 font-mono text-xs">
                    <tr>
                      <th className="p-2">Předpis / Období</th>
                      <th className="p-2">Zařízení</th>
                      <th className="p-2">VS</th>
                      <th className="p-2 text-right">{receiptData.cancelled ? 'Původní částka' : 'Uhrazeno'}</th>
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
                            <span className="text-xs text-slate-500 font-mono">Kód: {item.deviceCode}</span>
                          )}
                        </td>
                        <td className="p-2 font-bold text-blue-700">
                          {item.vs}
                        </td>
                        <td
                          className={`p-2 text-right font-bold text-sm ${
                            receiptData.cancelled ? 'text-rose-800' : isBankTransfer ? 'text-blue-800' : 'text-emerald-800'
                          }`}
                        >
                          {formatCurrency(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </div>

            {/* Purpose / Note (for cash / PPD) */}
            {receiptData.cancelled && <div className="border-2 border-rose-700 p-3 text-rose-800 font-bold text-lg">STORNOVÁNO — neplatný doklad o úhradě<div className="text-xs">{receiptData.cancellationNote}</div></div>}
            {!isBankTransfer && receiptData.purpose && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700">
                <span className="font-semibold block text-slate-500 uppercase text-[9px]">Účel platby / Poznámka</span>
                <span>{receiptData.purpose}</span>
              </div>
            )}

            {/* Grand Total Banner */}
            <div
              className={`p-4 rounded-lg flex items-center justify-between font-mono ${
                receiptData.cancelled ? 'bg-rose-50 border-2 border-rose-700' : isBankTransfer
                  ? 'bg-blue-50/70 border-2 border-blue-600'
                  : 'bg-emerald-50/80 border-2 border-emerald-600'
              }`}
            >
              <div>
                <span
                  className={`text-xs uppercase font-sans font-bold block ${
                    receiptData.cancelled ? 'text-rose-800' : isBankTransfer ? 'text-blue-900' : 'text-emerald-900'
                  }`}
                >
                  {receiptData.cancelled ? 'PŮVODNÍ ČÁSTKA STORNOVANÉHO DOKLADU' : isBankTransfer ? 'CELKEM PŘIJATO PŘEVODEM' : isExpense ? 'Celkem vydáno v hotovosti' : 'Celkem přijato v hotovosti'}
                </span>
              </div>
              <div
                className={`text-xl font-bold ${
                  receiptData.cancelled ? 'text-rose-800' : isBankTransfer ? 'text-blue-900' : 'text-emerald-900'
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
                    <div className="text-xs text-slate-500 tracking-wider uppercase font-medium">
                      OVĚŘENÝ ELEKTRONICKÝ ZÁZNAM TRANSAKCE
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-8 pt-8 border-t border-slate-200">
                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-slate-400 h-6"></div>
                  <div className="text-xs text-slate-600 uppercase">
                    {isExpense ? 'Podpis příjemce (převzal)' : 'Podpis plátce (složil)'}
                  </div>
                </div>

                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-slate-400 h-6 flex items-end justify-center font-serif text-slate-700 italic pb-0.5 text-xs">
                    {cashierOrProcessor}
                  </div>
                  <div className="text-xs text-slate-600 uppercase">
                    Podpis pokladníka ({isExpense ? 'vydal' : 'přijal'}: <strong>{cashierOrProcessor}</strong>)
                  </div>
                </div>
              </div>
            )}

            <div className="text-center pt-2 text-xs text-slate-600 print:text-slate-600">
              Doklad byl vygenerován elektronickým systémem správy pronájmů dne {formatDate(receiptData.date)}.<br />
              V případě dotazů: {provider.contactPhone} | {displayEmail}
            </div>
          </div>
        </div>

        {/* Footer - Non-printable */}
        <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between print:hidden shrink-0">
          <button
            onClick={confirmClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Zavřít
          </button>
          <div className="flex items-center gap-2">
            {onRegenerate && (
              <button
                onClick={onRegenerate}
                className="flex items-center gap-1.5 px-3 py-1.5 text-slate-600 bg-white border border-slate-300 rounded text-xs font-medium hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Přegenerovat doklad</span>
              </button>
            )}
            <button
              onClick={handleSavePdf}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-white rounded text-xs font-semibold transition-colors shadow-sm cursor-pointer ${
                isBankTransfer
                  ? 'bg-primary hover:bg-primary-hover'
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
