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
import { cents, maxCents, minCents } from '../../../server/src/shared/money';
import { getErrorMessage } from '../../utils/errors';
import './modal-workspace.css';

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
  const agreedReduction = (returnPeriodSchedule?.adjustments ?? []).reduce((sum, adjustment) => sum + cents(adjustment.amount), 0n);
  const discountedTarget = returnDateError ? 0n : maxCents(0n, terminationRentCents(
    device.monthlyRent || 0, 1, settlementMode, new Date(`${returnDate}T00:00:00Z`), rentStartIso || undefined,
  ) - agreedReduction);
  const settlementTarget = agreedReduction > 0n && returnPeriodSchedule ? minCents(discountedTarget, cents(returnPeriodSchedule.scheduledAmount)) : discountedTarget;
  const settlementAmount = Number(maxCents(0n, settlementTarget - cents(alreadyPaidThisPeriod))) / 100;
  const futurePaid = schedules.filter(schedule => schedule.rentalId === targetRentalId && schedule.status !== 'cancelled' && /^\d{4}-\d{2}$/.test(schedule.period) && schedule.period > returnPeriod).reduce((sum, schedule) => sum + cents(schedule.paidAmount), 0n);
  const creditAmount = Number(maxCents(0n, cents(alreadyPaidThisPeriod) - settlementTarget) + futurePaid) / 100;
  const buyoutAmt = isBuyout ? buyoutAmount : 0;
  const totalDue = Number(cents(settlementAmount) + cents(buyoutAmt.toFixed(2))) / 100;
  const totalCustomerDue = Number(cents(totalDue) + cents(unpaidTotal)) / 100;
  const methodLabel =
    settlementMode === 'prorated'
      ? `Poměrná část do ${proratedInfo.formattedDate} (${proratedInfo.days}/${proratedInfo.totalDays} dní)`
      : settlementMode === 'end_of_month'
      ? 'Celý aktuální měsíc'
      : 'Odpuštěno – žádná úhrada';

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
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Ukončení pronájmu" aria-modal="true" className="workspace-drawer">
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              {isBuyout ? <ShoppingBag className="w-4 h-4" aria-hidden="true" /> : <Archive className="w-4 h-4" aria-hidden="true" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                {isBuyout ? 'Ukončení pronájmu & Odkup zařízení' : 'Ukončení pronájmu & přesun na sklad'}
              </h3>
              <p className="text-xs text-muted mt-0.5 truncate">
                Zařízení: <strong className="text-ink font-medium">{device.name}</strong>
                <span className="tabular-nums"> ({device.code || device.internalCode})</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body space-y-5 text-xs overflow-y-auto min-h-0 flex-1 bg-surface">
            {/* Section A — Rental context & Section B — Termination date */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-lg flex flex-col justify-center space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-muted font-medium flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-ink-secondary" /> Současný nájemce:
                  </span>
                  <span className="font-semibold text-ink">{customer?.name || 'Neznámý'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted font-medium flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-ink-secondary" /> Měsíční nájem:
                  </span>
                  <span className="tabular-nums font-semibold text-ink">{formatCurrency(device.monthlyRent)}</span>
                </div>
              </div>

              <div>
                <label htmlFor="terminate-return-date" className="block text-ink-secondary font-semibold mb-1.5">
                  Datum ukončení pronájmu <span className="text-danger">*</span>
                </label>
                <CzechDateInput
                  id="terminate-return-date"
                  required
                  value={returnDate}
                  onChange={setReturnDate}
                  max={todayIso}
                  aria-invalid={Boolean(returnDateError)}
                  aria-describedby={returnDateError ? 'return-date-error' : undefined}
                  className={returnDateError ? 'border-danger-border ring-danger-border' : ''}
                />
                {returnDateError && <div id="return-date-error" role="alert" className="text-danger text-xs font-medium mt-1">{returnDateError}</div>}
              </div>
            </div>

            {/* Section C — Outstanding billing notice */}
            {unpaidSchedules.length > 0 && unpaidTotal > 0 && (
              <div className="px-3.5 py-2.5 border rounded-lg bg-warning-soft/50 border-warning-border flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <div className="flex-1 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-ink">Neuhrazené předpisy: </span>
                    <span className="text-ink-secondary">
                      {unpaidSchedules.length}{' '}
                      {unpaidSchedules.length === 1
                        ? 'neuhrazený předpis'
                        : unpaidSchedules.length < 5
                        ? 'neuhrazené předpisy'
                        : 'neuhrazených předpisů'}
                    </span>
                  </div>
                  <span className="font-semibold text-warning tabular-nums">
                    Zbývá uhradit {formatCurrency(unpaidTotal)}
                  </span>
                </div>
              </div>
            )}

            {/* Odkup zařízení (Buyout toggle) */}
            <div className={`p-3.5 border rounded-lg transition-colors space-y-3 ${isBuyout ? 'bg-surface-subtle border-primary/40' : 'bg-surface border-rule'}`}>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isBuyout}
                  onChange={(e) => setIsBuyout(e.target.checked)}
                  className="w-4 h-4 text-primary border-rule-strong rounded focus:ring-primary cursor-pointer"
                />
                <span className="font-semibold text-ink">
                  Ukončit formou odkupu zařízení zákazníkem
                </span>
              </label>

              {isBuyout && (
                <div className="pt-3 border-t border-rule grid grid-cols-1 md:grid-cols-2 gap-3.5 animate-in slide-in-from-top-2 duration-200">
                  <div>
                    <label htmlFor="terminate-buyout-price" className="block text-ink-secondary font-semibold mb-1.5">Kupní cena (Kč) <span className="text-danger">*</span></label>
                    <input
                      id="terminate-buyout-price"
                      type="number"
                      required={isBuyout}
                      min="1"
                      step="1"
                      value={buyoutPrice}
                      onChange={(e) => setBuyoutPrice(e.target.value)}
                      placeholder="např. 5000"
                      className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden tabular-nums font-semibold text-ink text-xs"
                    />
                  </div>
                  <div>
                    <span className="block text-ink-secondary font-semibold mb-1.5">Způsob úhrady odkupu</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                        buyoutPaymentMethod === 'cash'
                          ? 'border-primary bg-primary-soft/50 shadow-2xs'
                          : 'border-rule bg-surface hover:border-rule-strong'
                      }`}>
                        <div>
                          <input
                            type="radio"
                            name="buyoutPaymentMethod"
                            className="sr-only"
                            checked={buyoutPaymentMethod === 'cash'}
                            onChange={() => setBuyoutPaymentMethod('cash')}
                          />
                          <span className="block font-semibold text-ink leading-tight text-xs">Hotovost (PPD)</span>
                          <span className="block text-xs text-ink-secondary mt-1">Vystavit příjmový pokladní doklad</span>
                        </div>
                      </label>
                      <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                        buyoutPaymentMethod === 'bank'
                          ? 'border-primary bg-primary-soft/50 shadow-2xs'
                          : 'border-rule bg-surface hover:border-rule-strong'
                      }`}>
                        <div>
                          <input
                            type="radio"
                            name="buyoutPaymentMethod"
                            className="sr-only"
                            checked={buyoutPaymentMethod === 'bank'}
                            onChange={() => setBuyoutPaymentMethod('bank')}
                          />
                          <span className="block font-semibold text-ink leading-tight text-xs">Bankovní převod</span>
                          <span className="block text-xs text-ink-secondary mt-1">Vystavit předpis a spárovat z banky</span>
                        </div>
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Section D — Final billing method & Section E — Payment method */}
            <fieldset className="space-y-2.5 p-3.5 bg-surface-subtle border border-rule rounded-lg">
              <legend className="block text-ink font-semibold text-xs px-1">Způsob závěrečného vyúčtování nájmu</legend>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${settlementMode === 'end_of_month' ? 'border-primary bg-primary-soft/50 shadow-2xs' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div>
                    <input type="radio" name="settlementMode" className="sr-only" checked={settlementMode === 'end_of_month'} onChange={() => setSettlementMode('end_of_month')} />
                    <span className="block font-semibold text-ink leading-tight">K poslednímu dni měsíce</span>
                    <span className="block text-xs text-ink-secondary mt-1">Aktuální měsíc bude účtován celý.</span>
                  </div>
                </label>
                <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${settlementMode === 'prorated' ? 'border-primary bg-primary-soft/50 shadow-2xs' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div>
                    <input type="radio" name="settlementMode" className="sr-only" checked={settlementMode === 'prorated'} onChange={() => setSettlementMode('prorated')} />
                    <span className="block font-semibold text-ink leading-tight">Poměrná část</span>
                    <span className="block text-xs text-ink-secondary mt-1">Předpis se přepočítá do data vrácení.</span>
                  </div>
                </label>
                <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${settlementMode === 'none' ? 'border-primary bg-primary-soft/50 shadow-2xs' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div>
                    <input type="radio" name="settlementMode" className="sr-only" checked={settlementMode === 'none'} onChange={() => setSettlementMode('none')} />
                    <span className="block font-semibold text-ink leading-tight">Neúčtovat poslední měsíc</span>
                    <span className="block text-xs text-ink-secondary mt-1">Aktuální měsíc bude zcela vynechán / odpuštěn.</span>
                  </div>
                </label>
              </div>

              {settlementMode === 'prorated' && (
                <div className="p-2.5 bg-surface border border-rule rounded-md text-xs text-ink-secondary flex items-center justify-between">
                  <span>
                    Vypočtená poměrná část k <strong className="text-ink tabular-nums">{proratedInfo.formattedDate}</strong>:
                  </span>
                  <span className="font-semibold tabular-nums text-xs text-ink shrink-0 ml-2">
                    {formatCurrency(proratedInfo.amount)}
                  </span>
                </div>
              )}
              {settlementMode === 'none' && (
                <div className="p-2.5 bg-surface border border-rule rounded-md text-xs text-ink-secondary flex items-center justify-between">
                  <span>
                    Předpis za aktuální měsíc:
                  </span>
                  <span className="font-semibold tabular-nums text-xs text-success shrink-0 ml-2">
                    0 Kč (odpuštěno)
                  </span>
                </div>
              )}

              {/* Způsob úhrady doplatku nájmu (pokud není odpuštěno) */}
              {settlementMode !== 'none' && (
                <div className="pt-2.5 border-t border-rule space-y-1.5">
                  <span className="block text-ink-secondary font-semibold">Způsob úhrady vyúčtování nájmu</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                      settlementPaymentMethod === 'cash'
                        ? 'border-primary bg-primary-soft/50 shadow-2xs'
                        : 'border-rule bg-surface hover:border-rule-strong'
                    }`}>
                      <div>
                        <input
                          type="radio"
                          name="settlementPaymentMethod"
                          className="sr-only"
                          checked={settlementPaymentMethod === 'cash'}
                          onChange={() => setSettlementPaymentMethod('cash')}
                        />
                        <span className="block font-semibold text-ink leading-tight text-xs">Hotovost (PPD)</span>
                        <span className="block text-xs text-ink-secondary mt-1">Okamžitá úhrada na místě do pokladny</span>
                      </div>
                    </label>
                    <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                      settlementPaymentMethod === 'bank'
                        ? 'border-primary bg-primary-soft/50 shadow-2xs'
                        : 'border-rule bg-surface hover:border-rule-strong'
                    }`}>
                      <div>
                        <input
                          type="radio"
                          name="settlementPaymentMethod"
                          className="sr-only"
                          checked={settlementPaymentMethod === 'bank'}
                          onChange={() => setSettlementPaymentMethod('bank')}
                        />
                        <span className="block font-semibold text-ink leading-tight text-xs">Bankovní převod</span>
                        <span className="block text-xs text-ink-secondary mt-1">Vystavit předpis (platba na účet)</span>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </fieldset>

            {/* Section F — Notes and documents */}
            <div className="space-y-1.5">
              <label htmlFor="terminate-note" className="block text-ink-secondary font-semibold">
                {isBuyout ? 'Poznámka k odkupu (nepovinné)' : 'Důvod vrácení / Poznámka (nepovinné)'}
              </label>
              <textarea
                id="terminate-note"
                rows={2}
                placeholder={isBuyout ? "např. Zákazník se rozhodl zařízení odkoupit po skončení nájmu." : "např. Řádné ukončení smlouvy, zařízení v pořádku převzato do centrálního skladu."}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden text-ink text-xs"
              />
            </div>

            <div className="border border-rule rounded-lg bg-surface-subtle overflow-hidden">
              <button
                type="button"
                onClick={() => setIsDocsOpen((prev) => !prev)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-surface-hover transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-ink-secondary shrink-0" />
                  <span className="text-xs font-semibold text-ink">
                    Připojit doklad / protokol k ukončení
                  </span>
                  {attachedDocs.length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-surface-raised border border-rule text-ink-secondary text-xs font-semibold tabular-nums">
                      {attachedDocs.length} {attachedDocs.length === 1 ? 'soubor' : 'soubory'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-muted">
                  <span>PDF, obrázky</span>
                  {isDocsOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                </div>
              </button>

              {isDocsOpen && (
                <div className="p-3.5 pt-2 border-t border-rule">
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

            {/* Section G — Detailed recap inside scrollable body */}
            <div className="p-3.5 rounded-lg border border-rule bg-surface-subtle text-xs">
              <div className="flex items-center justify-between font-semibold text-ink-secondary mb-2 text-xs">
                <span className="flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-muted" />
                  Přehled před potvrzením
                </span>
                <span className={`tabular-nums font-semibold text-sm ${totalDue > 0 ? 'text-ink' : 'text-success'}`}>
                  {returnDateError ? 'Náhled vyžaduje platné datum' : `Celkem k úhradě za pronájem: ${formatCurrency(totalCustomerDue)}`}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-surface px-3.5 py-2.5 rounded-md border border-rule">
                <div>
                  <span className="text-muted block text-xs">Způsob vyúčtování</span>
                  <span className="font-semibold text-ink line-clamp-1" title={methodLabel}>{methodLabel}</span>
                </div>
                <div>
                  <span className="text-muted block text-xs">Doplatek nájmu</span>
                  <span className={`tabular-nums font-semibold ${settlementAmount > 0 ? 'text-ink' : 'text-success'}`}>
                    {returnDateError ? '—' : settlementAmount > 0 ? formatCurrency(settlementAmount) : settlementMode === 'none' ? '0 Kč (odpuštěno)' : '0 Kč (uhrazeno)'}
                  </span>
                </div>
                {isBuyout && (
                  <div>
                    <span className="text-muted block text-xs">Kupní cena odkupu</span>
                    <span className="tabular-nums font-semibold text-ink">{formatCurrency(buyoutAmt)}</span>
                  </div>
                )}
                {unpaidSchedules.length > 0 && unpaidTotal > 0 && (
                  <div>
                    <span className="text-warning block text-xs">Neuhrazené předpisy</span>
                    <span className="tabular-nums font-semibold text-warning">
                      {formatCurrency(unpaidTotal)} ({unpaidSchedules.length})
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-muted">
                <span>Závěrečné nájemné se zaokrouhluje na celé Kč.{agreedReduction > 0n && ` Zohledňuje slevu / odpis ${formatCurrency(Number(agreedReduction) / 100)} za tento měsíc.`}</span>
                {creditAmount > 0 && !returnDateError && <span className="text-success font-medium">Přeplatek {formatCurrency(creditAmount)} bude převeden do kreditu zákazníka.</span>}
              </div>
            </div>

          </div>

          {/* Sticky Footer */}
          {submitError && <p role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">{submitError}</p>}
          <div className="bg-surface shrink-0">
            <div aria-live="polite" aria-atomic="true" className="payment-balance-strip payment-balance-inline tabular-nums">
              <div><span>Doplatek nájmu</span><strong className={settlementAmount > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '—' : formatCurrency(settlementAmount)}</strong></div>
              {isBuyout && <div><span>Odkup</span><strong className="text-ink">{formatCurrency(buyoutAmt)}</strong></div>}
              <div><span>Nové vyúčtování</span><strong className={totalDue > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '—' : formatCurrency(totalDue)}</strong></div>
              {unpaidTotal > 0 && <div><span>Starší dluh</span><strong className="text-warning">{formatCurrency(unpaidTotal)}</strong></div>}
              <div><span>Celkem k úhradě za pronájem</span><strong className={totalCustomerDue > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '—' : formatCurrency(totalCustomerDue)}</strong></div>
            </div>
            {unpaidTotal > 0 && <p className="px-5 pb-3 text-xs text-ink-secondary leading-relaxed">Požadujte úhradu celé částky včetně staršího dluhu. Potvrzení ukončení starší dluh neuhradí ani neodpustí; dále zůstane v neuhrazených předpisech. Zvolený způsob úhrady se týká jen nového vyúčtování.</p>}
            <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={confirmClose}
                className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
              >
                Zrušit
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !!returnDateError || (isBuyout && (!parsedBuyoutPrice.success || buyoutAmount <= 0))}
                className="px-4 py-1.5 text-xs font-semibold text-on-solid rounded-control transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer bg-primary hover:bg-primary-hover"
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
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
