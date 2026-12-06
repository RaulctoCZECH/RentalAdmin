import { useCan } from '../../context/AuthContext';
import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Banknote, Building2, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ReceiptData } from '../../types';
import { useFocusTrap, useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { formatRealIco } from '../../../server/src/shared/ico';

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
  const mayPrint = useCan()('payments.print');
  const { settings, currentUser,
    formatCurrency, formatDate, formatPeriod } = useApp();

  const modalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRef, isOpen);
  useOnClickOutside(modalRef, onClose, isOpen);
  useOnEscape(onClose, isOpen);

  if (!isOpen) return null;

  const isExpense = receiptData.receiptKind === 'expense';
  const provider = receiptData.providerDetails ?? settings;
  const isCash = receiptData.paymentType === 'cash' || (receiptData.receiptNumber && receiptData.receiptNumber.includes('HOTOVOST'));
  const isBankTransfer = !isCash;
  
  let displayEmail = provider.contactEmail || 'Neuvedeno';
  if (displayEmail.includes('xn--')) {
    displayEmail = 'Neuvedeno';
  }

    const handleSavePdf = (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!mayPrint) return;
      const printButton = event.currentTarget;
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

      const iframeWindow = iframe.contentWindow;
      const iframeDoc = iframeWindow?.document;
      if (!iframeDoc || !iframeWindow) {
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
              html, body { color-scheme: light !important; background: white !important; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              #printable-receipt-card {
                position: static !important;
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

      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
        if (printButton.isConnected) {
          printButton.focus();
        }
      };

      const triggerPrint = () => {
        iframeWindow.addEventListener('afterprint', cleanup, { once: true });
        iframeWindow.focus();
        iframeWindow.print();
        setTimeout(() => {
          if (printButton.isConnected && document.activeElement === iframe) {
            printButton.focus();
          }
        }, 50);
        setTimeout(cleanup, 15000);
      };

      const fontsReady = iframeDoc.fonts?.ready ?? Promise.resolve();
      const stylesReady = Promise.all(
        Array.from(iframeDoc.querySelectorAll('link[rel="stylesheet"]')).map(
          (link) =>
            new Promise<void>((resolve) => {
              const el = link as HTMLLinkElement;
              if (el.sheet) return resolve();
              el.addEventListener('load', () => resolve(), { once: true });
              el.addEventListener('error', () => resolve(), { once: true });
              setTimeout(resolve, 1000);
            }),
        ),
      );

      Promise.all([fontsReady, stylesReady]).then(
        () => setTimeout(triggerPrint, 50),
        () => setTimeout(triggerPrint, 100),
      );
    };

    const cashierOrProcessor = receiptData.cashierName || currentUser?.fullName || 'Uživatel';

    return createPortal(
      <div className="fixed inset-0 z-[70] bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4 print:static print:bg-transparent print:p-0 print:block print:h-auto print:overflow-visible">
        <div ref={modalRef} role="dialog" aria-label="Náhled dokladu" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 print:m-0 print:p-0 print:border-none print:shadow-none print:max-w-none print:max-h-none print:h-auto print:overflow-visible print:w-full print:static print:bg-surface print:block print:z-9999">
          {/* Header - Non-printable controls */}
          <div className="dialog-heading border-b border-rule flex items-center justify-between print:hidden shrink-0 bg-surface">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
                {isBankTransfer ? (
                  <Building2 className="w-4 h-4" />
                ) : (
                  <Banknote className="w-4 h-4" />
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink tracking-tight">
                  {isBankTransfer
                    ? 'Potvrzení o úhradě převodem'
                    : isExpense ? 'Výdajový pokladní doklad (VPD)' : 'Příjmový pokladní doklad (PPD)'}
                </h3>
                <p className="text-xs text-muted tabular-nums">
                  {receiptData.receiptNumber}; {receiptData.cancelled ? 'STORNOVÁNO' : 'Vystaveno k tisku'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                aria-label="Zavřít dialog"
                className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer min-w-[2rem] min-h-[2rem] inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Printable Receipt Paper Container */}
          <div className="flex-1 overflow-y-auto p-4 bg-surface-subtle print:bg-surface print:p-0 print:overflow-visible">
            <div
              id="printable-receipt-card"
              className="max-w-xl mx-auto bg-surface border border-rule-strong rounded-lg p-6 shadow-sm print:border-muted print:shadow-none print:rounded-none space-y-6 text-xs text-ink"
            >
              {/* Header Document Banner */}
              <div className="border-b-2 border-muted pb-4 flex items-start justify-between break-inside-avoid">
                <div>
                  <span
                    className={`text-xs font-bold ${
                      receiptData.cancelled ? 'text-danger' : isBankTransfer ? 'text-primary-ink' : 'text-success'
                    }`}
                  >
                    {receiptData.cancelled ? 'STORNOVÁNO' : receiptData.historicalDetailsUnverified ? 'Historický náhled' : 'Originál dokladu'}
                  </span>
                  <h2 className="text-xl font-bold text-ink tracking-tight mt-0.5">
                    {isBankTransfer
                      ? 'POTVRZENÍ O BEZHOTOVOSTNÍ ÚHRADĚ'
                      : isExpense ? 'VÝDAJOVÝ POKLADNÍ DOKLAD' : 'PŘÍJMOVÝ POKLADNÍ DOKLAD'}
                  </h2>
                  <div
                    className={`text-sm tabular-nums font-bold mt-1 ${
                      receiptData.cancelled ? 'text-danger' : isBankTransfer ? 'text-primary-ink' : 'text-success'
                    }`}
                  >
                    Číslo: {receiptData.receiptNumber}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-muted ">Datum vystavení</div>
                  <div className="tabular-nums font-bold text-sm text-ink">{formatDate(receiptData.date)}</div>
                  <div className="text-xs text-muted tabular-nums mt-0.5">
                    {isBankTransfer ? 'Spárováno s bankovním účtem' : 'Pokladna: HLAVNÍ'}
                  </div>
                </div>
              </div>

              {receiptData.historicalDetailsUnverified && <p className="p-3 border border-warning-border bg-warning-soft text-warning">Některé původní údaje tohoto dokladu nebyly uloženy. Původní znění ověřte v archivovaném dokladu.</p>}
              {/* Parties Grid (Příjemce vs Plátce) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-6 border-b border-rule pb-5 break-inside-avoid">
                {/* Příjemce */}
                <div className="space-y-1 min-w-0">
                  <span className="text-xs font-bold text-ink-secondary">
                    {isExpense ? 'Vydal (Dodavatel)' : 'Příjemce (Dodavatel)'}
                  </span>
                  <div className="font-bold text-ink text-sm break-words">{provider.companyName || 'Neuvedeno'}</div>
                  <div className="text-ink-secondary tabular-nums text-xs leading-relaxed break-words">
                    IČO: {provider.ico || 'Neuvedeno'}; DIČ: {provider.dic || 'Neuvedeno'}<br />
                    {provider.address || 'Adresa chybí'}
                    {(provider.bankAccount || provider.bankCode) && (
                      <>
                        <br />
                        Bankovní účet: {[provider.bankAccount, provider.bankCode].filter(Boolean).join('/')}
                      </>
                    )}
                  </div>
                </div>

                {/* Plátce */}
                <div className="space-y-1 min-w-0">
                  <span className="text-xs font-bold text-ink-secondary">
                    {isExpense ? 'Příjemce (Zákazník)' : 'Plátce (Zákazník)'}
                  </span>
                  <div className="font-bold text-ink text-sm break-words">{receiptData.payerName}</div>
                  <div className="text-ink-secondary tabular-nums text-xs leading-relaxed break-words">
                    {(() => {
                      const displayPayerIc = formatRealIco(receiptData.payerIc);
                      return displayPayerIc ? <>IČO: {displayPayerIc}<br /></> : null;
                    })()}
                    {receiptData.payerAddress || 'Adresa neuvedena'}<br />
                    {isBankTransfer ? 'Forma úhrady: Bankovním převodem' : 'Forma úhrady: V hotovosti'}
                  </div>
                </div>
              </div>

              {/* Items Table */}
              {receiptData.items.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-muted">
                  {isExpense ? 'Předmět výplaty' : 'Předmět úhrady / Položky předpisu nájemného'}
                </div>
                <div className="border border-rule rounded overflow-x-auto print:overflow-visible">
                  <table className="receipt-items-table w-full text-left text-xs border-collapse">
                    <thead className="bg-surface-raised border-b border-rule font-semibold text-ink-secondary tabular-nums text-xs">
                      <tr>
                        <th className="p-2">Předpis / Období</th>
                        <th className="p-2">Zařízení</th>
                        <th className="p-2">VS</th>
                        <th className="p-2 text-right">{receiptData.cancelled ? 'Původní částka' : 'Uhrazeno'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule tabular-nums">
                      {receiptData.items.map((item, idx) => (
                        <tr key={idx} className="hover:bg-surface-subtle break-inside-avoid">
                          <td className="p-2 font-bold text-ink">
                            {formatPeriod(item.period)}
                          </td>
                          <td className="p-2 font-sans text-ink break-words">
                            <div>{item.deviceName}</div>
                            {item.deviceCode && (
                              <span className="text-xs text-muted tabular-nums">Kód: {item.deviceCode}</span>
                            )}
                          </td>
                          <td className="p-2 font-bold text-primary-ink">
                            {item.vs}
                          </td>
                          <td
                            className={`p-2 text-right font-bold text-sm ${
                              receiptData.cancelled ? 'text-danger' : isBankTransfer ? 'text-primary-ink' : 'text-success'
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
              )}

            {/* Purpose / Note (for cash / PPD) */}
            {receiptData.cancelled && <div className="border-2 border-danger-border p-3 text-danger font-bold text-lg">STORNOVÁNO: neplatný doklad o úhradě<div className="text-xs">{receiptData.cancellationNote}</div></div>}
            {!isBankTransfer && receiptData.purpose && (
              <div className="p-3 bg-surface-subtle border border-rule rounded text-xs text-ink-secondary">
                <span className="font-semibold block text-muted text-xs">Účel platby / Poznámka</span>
                <span>{receiptData.purpose}</span>
              </div>
            )}

            {/* Grand Total Banner */}
            <div
              className={`p-4 rounded-lg flex items-center justify-between tabular-nums break-inside-avoid ${
                receiptData.cancelled ? 'bg-danger-soft border-2 border-danger-border' : isBankTransfer
                  ? 'bg-primary-soft/70 border-2 border-primary'
                  : 'bg-success-soft/80 border-2 border-success-border'
              }`}
            >
              <div>
                <span
                  className={`text-xs font-sans font-bold block ${
                    receiptData.cancelled ? 'text-danger' : isBankTransfer ? 'text-primary-ink' : 'text-success'
                  }`}
                >
                  {receiptData.cancelled ? 'PŮVODNÍ ČÁSTKA STORNOVANÉHO DOKLADU' : isBankTransfer ? 'CELKEM PŘIJATO PŘEVODEM' : isExpense ? 'Celkem vydáno v hotovosti' : 'Celkem přijato v hotovosti'}
                </span>
              </div>
              <div
                className={`text-xl font-bold ${
                  receiptData.cancelled ? 'text-danger' : isBankTransfer ? 'text-primary-ink' : 'text-success'
                }`}
              >
                {formatCurrency(receiptData.totalAmount)}
              </div>
            </div>

            {/* Signatures / Processing Footer */}
            {isBankTransfer ? (
              <div className="pt-6 border-t border-rule break-inside-avoid">
                <div className="flex justify-end">
                  <div className="text-center w-72 space-y-1.5">
                    <div className="text-xs font-medium text-primary-ink ">
                      ELEKTRONICKY ZPRACOVÁNO V SYSTÉMU
                    </div>
                    <div className="border-b border-rule-strong w-full my-1.5"></div>
                    <div className="text-xs text-muted font-medium">
                      OVĚŘENÝ ELEKTRONICKÝ ZÁZNAM TRANSAKCE
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 pt-8 border-t border-rule break-inside-avoid">
                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-rule-strong h-6"></div>
                  <div className="text-xs text-ink-secondary ">
                    {isExpense ? 'Podpis příjemce (převzal)' : 'Podpis plátce (složil)'}
                  </div>
                </div>

                <div className="text-center space-y-8">
                  <div className="border-b border-dashed border-rule-strong h-6 flex items-end justify-center font-serif text-ink-secondary italic pb-0.5 text-xs">
                    {cashierOrProcessor}
                  </div>
                  <div className="text-xs text-ink-secondary ">
                    Podpis pokladníka ({isExpense ? 'vydal' : 'přijal'}: <strong>{cashierOrProcessor}</strong>)
                  </div>
                </div>
              </div>
            )}

            <div className="text-center pt-2 text-xs text-ink-secondary print:text-ink-secondary">
              Doklad byl vygenerován elektronickým systémem správy pronájmů dne {formatDate(receiptData.date)}.<br />
              V případě dotazů: {provider.contactPhone} | {displayEmail}
            </div>
          </div>
        </div>

        {/* Footer - Non-printable */}
        <div className="dialog-actions border-t border-rule bg-surface flex items-center justify-between print:hidden shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors cursor-pointer"
          >
            Zavřít
          </button>
          <div className="flex items-center gap-2">
            {onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                className="flex items-center gap-1.5 px-3 py-1.5 text-ink-secondary bg-surface border border-rule-strong rounded text-xs font-medium hover:bg-surface-subtle transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Přegenerovat doklad</span>
              </button>
            )}
            {mayPrint && <button
              type="button"
              onClick={handleSavePdf}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-on-solid rounded text-xs font-semibold transition-colors shadow-sm cursor-pointer ${
                isBankTransfer
                  ? 'bg-primary hover:bg-primary-hover'
                  : 'bg-success-solid hover:brightness-95'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>Uložit PDF</span>
            </button>}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
