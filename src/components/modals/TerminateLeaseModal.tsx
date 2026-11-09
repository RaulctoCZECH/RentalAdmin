import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { X, AlertTriangle, Archive, Calendar, Users, ShoppingBag, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import { Device, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { apiClient } from '../../api/client';
import { todayInPrague } from '../../../server/src/shared/dates';
import { dateOnlySchema, moneySchema } from '../../../server/src/shared/contracts';
import { terminationRentCents } from '../../../server/src/shared/terminationSettlement';
import { cents, maxCents } from '../../../server/src/shared/money';
import { getErrorMessage } from '../../utils/errors';

interface TerminateLeaseModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (isBuyout: boolean) => void;
}

const calculateProratedAmount = (monthlyRent: number, returnDateStr: string, rentStartDateStr: string | null) => {
  if (!returnDateStr || !monthlyRent) return { amount: 0, days: 0, totalDays: 30, formattedDate: '' };
  const d = new Date(`${returnDateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return { amount: 0, days: 0, totalDays: 30, formattedDate: '' };

  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  let startDay = 1;
  if (rentStartDateStr && rentStartDateStr.slice(0, 7) === returnDateStr.slice(0, 7)) {
    startDay = Number(rentStartDateStr.slice(8, 10));
  }
  const numerator = Math.max(0, day - startDay + 1);

  const amount = !rentStartDateStr || returnDateStr >= rentStartDateStr
    ? Number(terminationRentCents(monthlyRent, 1, 'prorated', d, rentStartDateStr || undefined)) / 100
    : 0;
  const formattedDate = `${day}. ${month + 1}. ${year}`;

  return { amount, days: numerator, totalDays: daysInMonth, formattedDate };
};

export const TerminateLeaseModal: React.FC<TerminateLeaseModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { customers, schedules, terminateLease, formatCurrency, addToast, refreshFinanceData, refreshDevices } = useApp();
  const [returnDate, setReturnDate] = useState(todayInPrague);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [settlementMode, setSettlementMode] = useState<'end_of_month' | 'prorated' | 'none'>('end_of_month');
  const [settlementPaymentMethod, setSettlementPaymentMethod] = useState<'cash' | 'bank'>('bank');

  // Buyout state
  const [isBuyout, setIsBuyout] = useState(false);
  const [buyoutPrice, setBuyoutPrice] = useState<string>('');
  const [buyoutPaymentMethod, setBuyoutPaymentMethod] = useState<'cash' | 'bank'>('cash');
  const parsedBuyoutPrice = moneySchema.safeParse(buyoutPrice || '0');
  const buyoutAmount = parsedBuyoutPrice.success ? Number(parsedBuyoutPrice.data) : 0;

  // Documents to attach to termination (multi-upload)
  const targetRentalId = device.rentalId || device.id;
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadDocType, setUploadDocType] = useState<DocumentType>(isBuyout ? 'purchase_agreement' : 'return_protocol');
  const [isDocsOpen, setIsDocsOpen] = useState(false);

  useEffect(() => {
    setUploadDocType(isBuyout ? 'purchase_agreement' : 'return_protocol');
  }, [isBuyout]);

  const proratedInfo = calculateProratedAmount(device.monthlyRent || 0, returnDate, device.rentStartDate || device.startDate);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const customer = customers.find((c) => c.id === device.customerId);
  const returnPeriod = returnDate.slice(0, 7);
  const unpaidSchedules = schedules.filter((schedule) =>
    schedule.deviceId === device.id &&
    schedule.remainingAmount > 0 &&
    schedule.status !== 'paid' && schedule.status !== 'cancelled' &&
    schedule.rentalId === targetRentalId &&
    (schedule.period === 'ODKUP' || schedule.period < returnPeriod)
  );
  const unpaidTotal = unpaidSchedules.reduce((sum, schedule) => sum + schedule.remainingAmount, 0);

  // Validace data: ne v budoucnu a až po začátku pronájmu (shodně se serverem).
  const todayIso = todayInPrague();
  const rentStartIso = device.rentStartDate || device.startDate || '';
  const returnDateError = !dateOnlySchema.safeParse(returnDate).success
    ? 'Zadejte platné datum ukončení pronájmu.'
    : returnDate > todayIso
    ? 'Datum ukončení nesmí být v budoucnu.'
    : rentStartIso && returnDate < rentStartIso
    ? 'Konec pronájmu nesmí předcházet začátku.'
    : null;
  // Již zaplacená část vyúčtovávaného měsíce se z doplatku odečítá.
  const returnPeriodSchedule = schedules.find((schedule) =>
    schedule.rentalId === targetRentalId && schedule.period === returnPeriod && schedule.status !== 'cancelled'
  );
  const alreadyPaidThisPeriod = returnPeriodSchedule?.paidAmount ?? 0;
  const settlementTarget = returnDateError ? 0n : terminationRentCents(
    device.monthlyRent || 0, 1, settlementMode, new Date(`${returnDate}T00:00:00Z`), rentStartIso || undefined,
  );
  const settlementAmount = Number(maxCents(0n, settlementTarget - cents(alreadyPaidThisPeriod))) / 100;
  const futurePaid = schedules.filter(schedule => schedule.rentalId === targetRentalId && schedule.status !== 'cancelled' && /^\d{4}-\d{2}$/.test(schedule.period) && schedule.period > returnPeriod).reduce((sum, schedule) => sum + cents(schedule.paidAmount), 0n);
  const creditAmount = Number(maxCents(0n, cents(alreadyPaidThisPeriod) - settlementTarget) + futurePaid) / 100;

  const handleAddFile = async (file: File, category: DocumentType) => {
    const custId = customer?.id || device.customerId;
    if (!custId) {
      addToast('Chybí identifikace zákazníka', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const base64 = e.target?.result as string;
        const res = await apiClient.documents.create({
          customerId: custId,
          rentalId: targetRentalId,
          fileName: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
          fileUrl: base64,
          documentType: category,
        });
        addToast(`Dokument "${file.name}" byl úspěšně připojen k ukončení`, 'success');
        setAttachedDocs((prev) => [
          ...prev,
          {
            id: res?.id || `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            size: `${(file.size / 1024).toFixed(1)} kB`,
            category,
            file,
            fileDataUrl: base64,
          },
        ]);
      } catch {
        addToast('Nepodařilo se nahrát dokument', 'error');
      }
    };
    reader.onerror = () => {
      addToast('Nepodařilo se přečíst soubor', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveDoc = async (index: number, doc?: AttachedDocument) => {
    if (doc?.id && !doc.id.startsWith('DOC-')) {
      try {
        await apiClient.documents.delete(doc.id);
      } catch {
        // Non-blocking
      }
    }
    setAttachedDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDocCategory = async (index: number, category: DocumentType) => {
    const targetDoc = attachedDocs[index];
    if (targetDoc?.id && !targetDoc.id.startsWith('DOC-')) {
      try {
        await apiClient.documents.update(targetDoc.id, { documentType: category });
      } catch {
        // Non-blocking
      }
    }
    setAttachedDocs((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || returnDateError) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      // 1. Atomická operace: zrušení pronájmu + případný odkup
      await terminateLease(
        device.id,
        returnDate,
        note.trim() || undefined,
        settlementMode,
        settlementPaymentMethod,
        isBuyout,
        isBuyout ? buyoutAmount : undefined,
        isBuyout ? buyoutPaymentMethod : undefined,
        isBuyout && customer ? customer.id : undefined
      );

      if (isBuyout && customer) {
        // Odkup je již uložen; případný problém při obnovení dat nesmí hlásit selhání transakce.
        await Promise.allSettled([refreshDevices(), refreshFinanceData()]);
        addToast(
          `Zařízení odkoupeno zákazníkem ${customer.name} za ${formatCurrency(Number(buyoutPrice))}. ${buyoutPaymentMethod === 'cash' ? 'Hotovost zaznamenána.' : 'Vystaven předpis k úhradě převodem.'}`,
          'success'
        );
      }

      if (onSuccess) onSuccess(isBuyout);
      confirmClose.markClean();
      onClose();
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div ref={modalRef} role="dialog" aria-label="Ukončení pronájmu" aria-modal="true" className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className={`px-4 py-2 border-b border-slate-100 flex items-center justify-between shrink-0 transition-colors ${
          isBuyout ? 'bg-emerald-50/80' : 'bg-amber-50/70'
        }`}>
          <div className="flex items-center gap-2">
            <div className={`p-1 rounded transition-colors ${
              isBuyout ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            }`}>
              {isBuyout ? <ShoppingBag className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {isBuyout ? 'Ukončení pronájmu & Odkup zařízení' : 'Ukončení pronájmu & přesun na sklad'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Zařízení: <strong className="text-slate-800">{device.name}</strong>
                <span className="font-mono"> · {device.code || device.internalCode}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-4 items-start text-xs overflow-y-auto min-h-0 flex-1">
            {/* Device and Customer Summary */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-600" /> Současný nájemce:
                </span>
                <span className="font-bold text-slate-900">{customer?.name || 'Neznámý'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-600" /> Měsíční nájem:
                </span>
                <span className="font-mono font-bold text-slate-900">{formatCurrency(device.monthlyRent)}</span>
              </div>
            </div>

            {/* Return date */}
            <div className="space-y-1.5">
              <label className="block text-slate-700 font-semibold">
                Datum ukončení pronájmu <span className="text-rose-500">*</span>
              </label>
              <CzechDateInput
                required
                value={returnDate}
                onChange={setReturnDate}
                max={todayIso}
                aria-invalid={Boolean(returnDateError)}
                aria-describedby={returnDateError ? 'return-date-error' : undefined}
                className={returnDateError ? 'border-rose-500 ring-rose-500' : ''}
              />
              {returnDateError && <div id="return-date-error" role="alert" className="text-rose-600 text-xs font-medium">{returnDateError}</div>}
            </div>

            {/* Odkup zařízení (Buyout toggle) */}
            <div className={`col-span-full p-3 border rounded-lg transition-colors space-y-2.5 ${isBuyout ? 'bg-emerald-50/40 border-emerald-300 shadow-xs' : 'bg-white border-slate-200 shadow-xs'}`}>
              <label className="flex items-center gap-2 cursor-pointer group select-none">
                <input
                  type="checkbox"
                  checked={isBuyout}
                  onChange={(e) => setIsBuyout(e.target.checked)}
                  className="w-4 h-4 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500 cursor-pointer"
                />
                <span className={`font-bold transition-colors ${isBuyout ? 'text-emerald-900' : 'text-slate-900 group-hover:text-amber-700'}`}>
                  Ukončit formou odkupu zařízení zákazníkem
                </span>
              </label>

              {isBuyout && (
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3 animate-in slide-in-from-top-2 duration-200">
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Kupní cena (Kč) <span className="text-rose-500">*</span></label>
                    <input
                      type="number"
                      required={isBuyout}
                      min="1"
                      step="1"
                      value={buyoutPrice}
                      onChange={(e) => setBuyoutPrice(e.target.value)}
                      placeholder="např. 5000"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:border-emerald-500 focus:outline-hidden font-mono font-bold text-slate-900 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1.5">Způsob úhrady odkupu</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                        buyoutPaymentMethod === 'cash'
                          ? 'border-emerald-500 bg-emerald-50/70 shadow-2xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}>
                        <div>
                          <input
                            type="radio"
                            name="buyoutPaymentMethod"
                            className="sr-only"
                            checked={buyoutPaymentMethod === 'cash'}
                            onChange={() => setBuyoutPaymentMethod('cash')}
                          />
                          <span className="block font-bold text-slate-900 leading-tight text-xs">Hotovost (PPD)</span>
                          <span className="block text-xs text-slate-600 mt-0.5">Vystavit příjmový pokladní doklad</span>
                        </div>
                      </label>
                      <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                        buyoutPaymentMethod === 'bank'
                          ? 'border-emerald-500 bg-emerald-50/70 shadow-2xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}>
                        <div>
                          <input
                            type="radio"
                            name="buyoutPaymentMethod"
                            className="sr-only"
                            checked={buyoutPaymentMethod === 'bank'}
                            onChange={() => setBuyoutPaymentMethod('bank')}
                          />
                          <span className="block font-bold text-slate-900 leading-tight text-xs">Bankovní převod</span>
                          <span className="block text-xs text-slate-600 mt-0.5">Vystavit předpis a spárovat z banky</span>
                        </div>
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Kontrola neuhrazených předpisů - pouze pokud existují neuhrazené předpisy */}
            {unpaidSchedules.length > 0 && unpaidTotal > 0 && (
              <div className="col-span-full p-3 border rounded-lg bg-amber-50 border-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">Kontrola neuhrazených předpisů</div>
                    <div className="mt-0.5 text-xs text-slate-700">
                      {unpaidSchedules.length}{' '}
                      {unpaidSchedules.length === 1
                        ? 'neuhrazený předpis'
                        : unpaidSchedules.length < 5
                        ? 'neuhrazené předpisy'
                        : 'neuhrazených předpisů'}.{' '}
                      Celkem zůstane nezaplaceno <span className="font-semibold text-amber-900">{formatCurrency(unpaidTotal)}</span>.
                    </div>
                  </div>
                </div>
              </div>
            )}

            <fieldset className="col-span-full space-y-2">
              <legend className="block text-slate-700 font-semibold mb-1.5">Způsob závěrečného vyúčtování nájmu</legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className={`p-3.5 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${settlementMode === 'end_of_month' ? 'border-blue-500 bg-blue-50/70 shadow-2xs' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <div>
                    <input type="radio" className="sr-only" checked={settlementMode === 'end_of_month'} onChange={() => setSettlementMode('end_of_month')} />
                    <span className="block font-bold text-slate-900 leading-tight">K poslednímu dni měsíce</span>
                    <span className="block text-xs text-slate-600 mt-1">Aktuální měsíc bude účtován celý.</span>
                  </div>
                </label>
                <label className={`p-3.5 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${settlementMode === 'prorated' ? 'border-blue-500 bg-blue-50/70 shadow-2xs' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <div>
                    <input type="radio" className="sr-only" checked={settlementMode === 'prorated'} onChange={() => setSettlementMode('prorated')} />
                    <span className="block font-bold text-slate-900 leading-tight">Poměrná část</span>
                    <span className="block text-xs text-slate-600 mt-1">Předpis se přepočítá do data vrácení.</span>
                  </div>
                </label>
                <label className={`p-3.5 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${settlementMode === 'none' ? 'border-blue-500 bg-blue-50/70 shadow-2xs' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <div>
                    <input type="radio" className="sr-only" checked={settlementMode === 'none'} onChange={() => setSettlementMode('none')} />
                    <span className="block font-bold text-slate-900 leading-tight">Neúčtovat poslední měsíc</span>
                    <span className="block text-xs text-slate-600 mt-1">Aktuální měsíc bude zcela vynechán / odpuštěn.</span>
                  </div>
                </label>
              </div>

              {/* Dynamický šedý text s reálným výpočtem částky / informací */}
              {settlementMode === 'prorated' && (
                <div className="mt-2.5 p-2.5 bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-600 flex items-center justify-between animate-in fade-in slide-in-from-top-1">
                  <span>
                    Vypočtená poměrná část k <strong>{proratedInfo.formattedDate}</strong>:
                  </span>
                  <span className="font-bold font-mono text-xs text-slate-800 shrink-0 ml-2">
                    {formatCurrency(proratedInfo.amount)}
                  </span>
                </div>
              )}
              {settlementMode === 'none' && (
                <div className="mt-2.5 p-2.5 bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-600 flex items-center justify-between animate-in fade-in slide-in-from-top-1">
                  <span>
                    Předpis za aktuální měsíc:
                  </span>
                  <span className="font-bold font-mono text-xs text-emerald-700 shrink-0 ml-2">
                    0 Kč (odpuštěno)
                  </span>
                </div>
              )}

              {/* Způsob úhrady doplatku nájmu (pokud není odpuštěno) */}
              {settlementMode !== 'none' && (
                <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                  <label className="block text-slate-700 font-semibold mb-1">Způsob úhrady vyúčtování nájmu</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                      settlementPaymentMethod === 'cash'
                        ? 'border-blue-500 bg-blue-50/70 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}>
                      <div>
                        <input
                          type="radio"
                          name="settlementPaymentMethod"
                          className="sr-only"
                          checked={settlementPaymentMethod === 'cash'}
                          onChange={() => setSettlementPaymentMethod('cash')}
                        />
                        <span className="block font-bold text-slate-900 leading-tight text-xs">Hotovost (PPD)</span>
                        <span className="block text-xs text-slate-600 mt-0.5">Okamžitá úhrada na místě do pokladny</span>
                      </div>
                    </label>
                    <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between ${
                      settlementPaymentMethod === 'bank'
                        ? 'border-blue-500 bg-blue-50/70 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}>
                      <div>
                        <input
                          type="radio"
                          name="settlementPaymentMethod"
                          className="sr-only"
                          checked={settlementPaymentMethod === 'bank'}
                          onChange={() => setSettlementPaymentMethod('bank')}
                        />
                        <span className="block font-bold text-slate-900 leading-tight text-xs">Bankovní převod</span>
                        <span className="block text-xs text-slate-600 mt-0.5">Vystavit předpis (platba na účet)</span>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </fieldset>

            {/* Reason / Note */}
            <div className="col-span-full space-y-1.5">
              <label className="block text-slate-700 font-semibold">
                {isBuyout ? 'Poznámka k odkupu (nepovinné)' : 'Důvod vrácení / Poznámka (nepovinné)'}
              </label>
              <textarea
                rows={2}
                placeholder={isBuyout ? "např. Zákazník se rozhodl zařízení odkoupit po skončení nájmu." : "např. Řádné ukončení smlouvy, zařízení v pořádku převzato do centrálního skladu."}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 text-xs"
              />
            </div>

            {/* Připojení dokladu / protokolu k ukončení (sbalitelná sekce) */}
            <div className="col-span-full border border-slate-200 rounded-lg bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsDocsOpen((prev) => !prev)}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-slate-100/80 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary shrink-0" />
                  <span className="text-xs font-bold text-slate-900">
                    Připojit doklad / protokol k ukončení
                  </span>
                  {attachedDocs.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-semibold">
                      {attachedDocs.length} {attachedDocs.length === 1 ? 'soubor' : 'soubory'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span>PDF, obrázky</span>
                  {isDocsOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                </div>
              </button>

              {isDocsOpen && (
                <div className="p-3 pt-1 border-t border-slate-200 space-y-2">
                  <FileDropzone
                    variant="compact"
                    files={attachedDocs}
                    onAddFile={handleAddFile}
                    onRemoveFile={handleRemoveDoc}
                    onUpdateCategory={handleUpdateDocCategory}
                    category={uploadDocType}
                    onCategoryChange={(cat) => setUploadDocType(cat)}
                    label="Nahrát podepsaný soubor (PDF, obrázky)"
                    formatHint="PDF, obrázky (max. 10 MB)"
                  />
                </div>
              )}
            </div>

          </div>

          {/* ── Souhrnná karta před potvrzením (vždy viditelná nad patičkou) ── */}
          {(() => {
            const buyoutAmt = isBuyout ? buyoutAmount : 0;
            const totalDue = Number(cents(settlementAmount) + cents(buyoutAmt.toFixed(2))) / 100;
            const methodLabel =
              settlementMode === 'prorated'
                ? `Poměrná část do ${proratedInfo.formattedDate} (${proratedInfo.days}/${proratedInfo.totalDays} dní)`
                : settlementMode === 'end_of_month'
                ? 'Celý aktuální měsíc'
                : 'Odpuštěno – žádná úhrada';

            return (
              <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/95 shrink-0 text-xs shadow-xs">
                <div className="flex items-center justify-between font-bold text-slate-700 uppercase tracking-wider mb-1.5 text-[11px]">
                  <span className="flex items-center gap-1.5">
                    <Archive className="w-3.5 h-3.5 text-slate-500" />
                    Přehled před potvrzením
                  </span>
                  <span className={`font-mono font-bold text-sm ${totalDue > 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
                    {returnDateError ? 'Náhled vyžaduje platné datum' : `Doplatek při ukončení: ${formatCurrency(totalDue)}`}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-white p-2 rounded border border-slate-200">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Způsob vyúčtování</span>
                    <span className="font-semibold text-slate-800 line-clamp-1" title={methodLabel}>{methodLabel}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Doplatek nájmu</span>
                    <span className={`font-mono font-bold ${settlementAmount > 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
                      {returnDateError ? '—' : settlementAmount > 0 ? formatCurrency(settlementAmount) : settlementMode === 'none' ? '0 Kč (odpuštěno)' : '0 Kč (uhrazeno)'}
                    </span>
                  </div>
                  {isBuyout && (
                    <div>
                      <span className="text-slate-500 block text-[11px]">Kupní cena odkupu</span>
                      <span className="font-mono font-bold text-emerald-800">{formatCurrency(buyoutAmt)}</span>
                    </div>
                  )}
                  {unpaidSchedules.length > 0 && unpaidTotal > 0 && (
                    <div>
                      <span className="text-amber-700 block text-[11px]">Neuhrazené předpisy</span>
                      <span className="font-mono font-bold text-amber-800">
                        {formatCurrency(unpaidTotal)} ({unpaidSchedules.length})
                      </span>
                    </div>
                  )}
                </div>
                <p className="mt-1 text-slate-600">Závěrečné nájemné se zaokrouhluje na celé Kč.</p>
                {creditAmount > 0 && !returnDateError && <p className="mt-2 text-emerald-800">Přeplatek {formatCurrency(creditAmount)} bude převeden do kreditu zákazníka.</p>}
              </div>
            );
          })()}

          {/* Footer */}
          {submitError && <p role="alert" className="px-4 py-2 text-xs text-rose-800 bg-rose-50 border-t border-rose-200">{submitError}</p>}
          <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !!returnDateError || (isBuyout && (!parsedBuyoutPrice.success || buyoutAmount <= 0))}
              className={`px-3 py-1.5 text-xs font-semibold text-white rounded transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                isBuyout
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {isBuyout ? <ShoppingBag className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
              <span>
                {isSubmitting
                  ? 'Zpracovávám...'
                  : isBuyout
                  ? 'Potvrdit odkup a ukončit pronájem'
                  : 'Potvrdit ukončení a převést na sklad'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
