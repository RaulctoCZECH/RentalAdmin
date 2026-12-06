import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { X, AlertTriangle, Archive, Calendar, Users, ShoppingBag, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import { Device, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { Button } from '../ui/Button';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { readFileDataUrl } from '../../utils/readFileDataUrl';
import { czechCount, formatFileSize, wholeCrownsError } from '../../utils/formatters';
import { todayInPrague } from '../../../server/src/shared/dates';
import { dateOnlySchema, moneySchema } from '../../../server/src/shared/contracts';
import { terminationRentCents } from '../../../server/src/shared/terminationSettlement';
import { cents, decimal, maxCents, minCents } from '../../../server/src/shared/money';
import { getErrorMessage } from '../../utils/errors';
import './modal-workspace.css';

// The return request includes base64 data and must fit the API's 25 MiB body limit.
const maxAttachmentBytes = 18 * 1024 * 1024;

interface TerminateLeaseModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (isBuyout: boolean) => void;
}

const calculateProratedAmount = (monthlyRent: number, quantity: number, returnDateStr: string, rentStartDateStr: string | null) => {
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
    ? Number(terminationRentCents(monthlyRent, quantity, 'prorated', d, rentStartDateStr || undefined)) / 100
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
  const [buyoutTouched, setBuyoutTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const trimmedBuyoutPrice = buyoutPrice.trim();
  const buyoutCrownErr = isBuyout ? wholeCrownsError(trimmedBuyoutPrice) : null;
  const parsedBuyoutPrice = isBuyout && !buyoutCrownErr && trimmedBuyoutPrice ? moneySchema.safeParse(trimmedBuyoutPrice) : null;
  const buyoutCents = parsedBuyoutPrice?.success ? cents(parsedBuyoutPrice.data) : 0n;
  const buyoutAmount = Number(buyoutCents) / 100;
  const buyoutPriceError = !isBuyout
    ? null
    : !trimmedBuyoutPrice
      ? 'Zadejte kupní cenu.'
      : buyoutCrownErr
        ? buyoutCrownErr
        : !parsedBuyoutPrice?.success
          ? 'Zadejte platnou kupní cenu v celých korunách.'
          : buyoutCents <= 0n
            ? 'Kupní cena musí být vyšší než 0 Kč.'
            : null;
  const showBuyoutError = Boolean(buyoutPriceError && (buyoutTouched || submitAttempted || trimmedBuyoutPrice !== ''));

  // Documents to attach to termination (multi-upload)
  const targetRentalId = device.rentalId || device.id;
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadDocType, setUploadDocType] = useState<DocumentType>(isBuyout ? 'purchase_agreement' : 'return_protocol');
  const [isDocsOpen, setIsDocsOpen] = useState(false);
  const attachmentsTooLarge = attachedDocs.reduce((bytes, doc) => bytes + (doc.file?.size || 0), 0) > maxAttachmentBytes;
  const attachmentError = attachmentsTooLarge ? 'Přílohy mohou mít dohromady nejvýše 18 MB.'
    : attachedDocs.length > 20 ? 'Připojit lze nejvýše 20 dokumentů.' : '';

  useEffect(() => {
    setUploadDocType(isBuyout ? 'purchase_agreement' : 'return_protocol');
    setBuyoutTouched(false);
    setSubmitAttempted(false);
  }, [isBuyout, isOpen]);

  const monthlyRent = device.monthlyRent ?? 0;
  const quantity = device.rentalQuantity ?? 1;
  const rentStartIso = device.rentStartDate || device.startDate || '';
  const proratedInfo = calculateProratedAmount(monthlyRent, quantity, returnDate, rentStartIso);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const submitLock = useRef(false);
  const requestClose = () => { if (!submitLock.current) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, isOpen);
  useOnEscape(requestClose, isOpen);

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
  const unpaidCents = unpaidSchedules.reduce((sum, schedule) => sum + cents(schedule.remainingAmount), 0n);
  const unpaidTotal = Number(unpaidCents) / 100;

  // Validace data: ne v budoucnu a až po začátku pronájmu (shodně se serverem).
  const todayIso = todayInPrague();
  const returnDateError = !dateOnlySchema.safeParse(returnDate).success
    ? 'Zadejte platné datum ukončení pronájmu.'
    : returnDate > todayIso
    ? 'Datum ukončení nesmí být v budoucnu.'
    : rentStartIso && returnDate < rentStartIso
    ? 'Konec pronájmu nesmí předcházet začátku.'
    : null;
  // Již zaplacená část vyúčtovávaného měsíce se z doplatku odečítá.
  const returnPeriodSchedule = schedules.find((schedule) =>
    schedule.rentalId === targetRentalId && schedule.period === returnPeriod
  );
  const writtenOff = returnPeriodSchedule?.status === 'cancelled';
  const alreadyPaidThisPeriod = writtenOff ? 0 : returnPeriodSchedule?.paidAmount ?? 0;
  const agreedReduction = (returnPeriodSchedule?.adjustments ?? []).reduce((sum, adjustment) => sum + cents(adjustment.amount), 0n);
  const discountedTarget = returnDateError || writtenOff ? 0n : maxCents(0n, terminationRentCents(
    monthlyRent, quantity, settlementMode, new Date(`${returnDate}T00:00:00Z`), rentStartIso || undefined, device.firstMonthMode ?? 'prorated',
  ) - agreedReduction);
  const settlementTarget = agreedReduction > 0n && returnPeriodSchedule ? minCents(discountedTarget, cents(returnPeriodSchedule.scheduledAmount)) : discountedTarget;
  const settlementCents = maxCents(0n, settlementTarget - cents(alreadyPaidThisPeriod));
  const settlementAmount = Number(settlementCents) / 100;
  const futurePaid = schedules.filter(schedule => schedule.rentalId === targetRentalId && schedule.status !== 'cancelled' && /^\d{4}-\d{2}$/.test(schedule.period) && schedule.period > returnPeriod).reduce((sum, schedule) => sum + cents(schedule.paidAmount), 0n);
  const creditAmount = Number(maxCents(0n, cents(alreadyPaidThisPeriod) - settlementTarget) + futurePaid) / 100;
  const effectiveBuyoutCents = isBuyout && !buyoutPriceError ? buyoutCents : 0n;
  const buyoutAmt = Number(effectiveBuyoutCents) / 100;
  const totalDueCents = settlementCents + effectiveBuyoutCents;
  const totalDue = Number(totalDueCents) / 100;
  const totalCustomerDueCents = totalDueCents + unpaidCents;
  const totalCustomerDue = Number(totalCustomerDueCents) / 100;

  const handleAddFile = (file: File, category: DocumentType) => {
    confirmClose.markDirty();
    setAttachedDocs(previous => [...previous, {
      id: crypto.randomUUID(), file, category, name: file.name, size: formatFileSize(file.size),
    }]);
  };

  const handleRemoveDoc = (index: number) => {
    setAttachedDocs(previous => previous.filter((_, position) => position !== index));
  };

  const handleUpdateDocCategory = (index: number, category: DocumentType) => {
    setAttachedDocs(previous => previous.map((doc, position) => position === index ? { ...doc, category } : doc));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    if (submitLock.current || returnDateError || attachmentError || (isBuyout && Boolean(buyoutPriceError))) return;
    submitLock.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const attachments = await Promise.all(attachedDocs.map(async doc => ({
        fileName: doc.name,
        documentType: doc.category,
        fileUrl: await readFileDataUrl(doc.file!),
      })));

      await terminateLease(
        device.id,
        returnDate,
        note.trim() || undefined,
        settlementMode,
        settlementAmount > 0 ? settlementPaymentMethod : undefined,
        isBuyout,
        isBuyout ? buyoutAmount : undefined,
        isBuyout ? buyoutPaymentMethod : undefined,
        isBuyout && customer ? customer.id : undefined,
        attachments,
        { scheduled: decimal(settlementTarget), remaining: decimal(maxCents(0n, settlementTarget - cents(alreadyPaidThisPeriod))) },
      );

      if (isBuyout && customer) {
        // Odkup je již uložen; případný problém při obnovení dat nesmí hlásit selhání transakce.
        await Promise.allSettled([refreshDevices(), refreshFinanceData()]);
        addToast(
          `Zařízení odkoupeno zákazníkem ${customer.name} za ${formatCurrency(buyoutAmount)}. ${buyoutPaymentMethod === 'cash' ? 'Hotovost zaznamenána.' : 'Vystaven předpis k úhradě převodem.'}`,
          'success'
        );
      }

      confirmClose.markClean();
      onSuccess?.(isBuyout);
      onClose();
    } catch (error) {
      await refreshFinanceData().catch(() => undefined);
      setSubmitError(getErrorMessage(error));
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Ukončení pronájmu" aria-modal="true" className="workspace-drawer">
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              {isBuyout ? <ShoppingBag className="w-4 h-4" aria-hidden="true" /> : <Archive className="w-4 h-4" aria-hidden="true" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink tracking-tight">
                {isBuyout ? 'Ukončení pronájmu a odkup zařízení' : 'Ukončení pronájmu a vrácení na sklad'}
              </h2>
              <p className="text-xs text-muted mt-0.5 truncate">
                Zařízení: <strong className="text-ink font-medium">{device.name}</strong>
                <span className="tabular-nums"> ({device.code || device.internalCode})</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content Form */}
        <form aria-busy={isSubmitting} noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <fieldset disabled={isSubmitting} className="min-w-0 border-0 dialog-body space-y-5 text-xs overflow-y-auto min-h-0 flex-1 bg-surface">
            {/* Section A — Rental context & Section B — Termination date */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-panel flex flex-col justify-center space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-muted font-medium flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" /> Současný nájemce:
                  </span>
                  <span className="font-semibold text-ink">{customer?.name || 'Neznámý'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted font-medium flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" /> Měsíční nájem:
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
                  data-initial-focus
                  required
                  value={returnDate}
                  onChange={setReturnDate}
                  min={rentStartIso || undefined}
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
              <div className="px-3.5 py-2.5 border rounded-panel bg-warning-soft/50 border-warning-border flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium text-ink">
                    {czechCount(unpaidSchedules.length, 'neuhrazený předpis', 'neuhrazené předpisy', 'neuhrazených předpisů')}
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
                  className="w-4 h-4 text-primary border-field-border rounded focus:ring-primary cursor-pointer"
                />
                <span className="font-semibold text-ink">
                  Ukončit formou odkupu zařízení zákazníkem
                </span>
              </label>

              {isBuyout && (
                <div className="pt-3 border-t border-rule grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="terminate-buyout-price" className="block text-ink-secondary font-semibold mb-1.5">Kupní cena (Kč) <span className="text-danger">*</span></label>
                    <input
                      id="terminate-buyout-price"
                      type="text" inputMode="numeric"
                      required={isBuyout}
                      value={buyoutPrice}
                      onChange={(e) => setBuyoutPrice(e.target.value)}
                      onBlur={() => setBuyoutTouched(true)}
                      aria-invalid={showBuyoutError}
                      aria-describedby={showBuyoutError ? 'terminate-buyout-price-error' : undefined}
                      placeholder="např. 5000"
                      className={`w-full px-3 py-2 bg-surface border rounded-md focus:border-primary focus:ring-1 focus:ring-primary focus:outline-hidden tabular-nums font-semibold text-ink text-xs ${showBuyoutError ? 'border-danger-border ring-danger-border' : 'border-field-border'}`}
                    />
                    {showBuyoutError && (
                      <p id="terminate-buyout-price-error" role="alert" className="text-danger text-xs font-medium mt-1">
                        {buyoutPriceError}
                      </p>
                    )}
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
                            value="cash"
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
                            value="bank"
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
                    <input type="radio" name="settlementMode" value="end_of_month" className="sr-only" checked={settlementMode === 'end_of_month'} onChange={() => setSettlementMode('end_of_month')} />
                    <span className="block font-semibold text-ink leading-tight">K poslednímu dni měsíce</span>
                    <span className="block text-xs text-ink-secondary mt-1">Aktuální měsíc bude účtován celý.</span>
                  </div>
                </label>
                <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${settlementMode === 'prorated' ? 'border-primary bg-primary-soft/50 shadow-2xs' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div>
                    <input type="radio" name="settlementMode" value="prorated" className="sr-only" checked={settlementMode === 'prorated'} onChange={() => setSettlementMode('prorated')} />
                    <span className="block font-semibold text-ink leading-tight">Poměrná část</span>
                    <span className="block text-xs text-ink-secondary mt-1">Předpis se přepočítá do data vrácení.</span>
                  </div>
                </label>
                <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${settlementMode === 'none' ? 'border-primary bg-primary-soft/50 shadow-2xs' : 'border-rule bg-surface hover:border-rule-strong'}`}>
                  <div>
                    <input type="radio" name="settlementMode" value="none" className="sr-only" checked={settlementMode === 'none'} onChange={() => setSettlementMode('none')} />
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
              {settlementAmount > 0 && !returnDateError && (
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
                          value="cash"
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
                          value="bank"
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
                {isBuyout ? 'Poznámka k odkupu' : 'Důvod vrácení / poznámka'}
              </label>
              <textarea
                id="terminate-note"
                rows={2}
                placeholder={isBuyout ? "např. Zákazník se rozhodl zařízení odkoupit po skončení nájmu." : "např. Řádné ukončení smlouvy, zařízení v pořádku převzato do centrálního skladu."}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 bg-surface border border-field-border rounded-control focus:border-primary text-ink text-xs resize-none"
              />
            </div>

            <div className="border border-rule rounded-panel bg-surface-subtle overflow-hidden">
              <button
                type="button"
                aria-expanded={isDocsOpen}
                aria-controls="termination-documents"
                onClick={() => setIsDocsOpen((prev) => !prev)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold text-ink whitespace-nowrap">
                    Připojit doklad / protokol
                  </span>
                  {attachedDocs.length > 0 && (
                    <span className="px-2 py-0.5 rounded-control bg-surface-raised border border-rule text-ink-secondary text-xs font-semibold tabular-nums">
                      {czechCount(attachedDocs.length, 'soubor', 'soubory', 'souborů')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-muted shrink-0">
                  <span>PDF, obrázky</span>
                  {isDocsOpen ? <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" /> : <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />}
                </div>
              </button>

              {isDocsOpen && (
                <div id="termination-documents" data-no-dirty className="panel-enter p-3.5 pt-2 border-t border-rule">
                  <FileDropzone
                    variant="compact"
                    files={attachedDocs}
                    disabled={isSubmitting}
                    onAddFile={handleAddFile}
                    onRemoveFile={handleRemoveDoc}
                    onUpdateCategory={handleUpdateDocCategory}
                    category={uploadDocType}
                    onCategoryChange={(cat) => setUploadDocType(cat)}
                    label="Nahrát podepsaný soubor (PDF, obrázky)"
                    formatHint="PDF, obrázky (max. 10 MB na soubor, 18 MB celkem)"
                  />
                </div>
              )}
              {attachmentError && (
                <p role="alert" className="px-3.5 py-2 border-t border-danger-border bg-danger-soft text-xs font-medium text-danger">
                  {attachmentError}
                </p>
              )}
            </div>

            {/* Rounding & credit note */}
            {agreedReduction > 0n && (
              <div className="px-3.5 py-2.5 rounded-panel border border-rule bg-surface-subtle text-xs flex flex-wrap items-center justify-between gap-2 text-muted">
                {agreedReduction > 0n && <span>Zohledňuje slevu / odpis {formatCurrency(Number(agreedReduction) / 100)} za tento měsíc.</span>}
              </div>
            )}

          </fieldset>

          {/* Sticky Footer */}
          {submitError && <p role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">{submitError}</p>}
          <div className="bg-surface shrink-0">
            <div aria-live="polite" aria-atomic="true" className="payment-balance-strip payment-balance-inline tabular-nums">
              {isBuyout && <div><span>Doplatek nájmu</span><strong className={settlementAmount > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '-' : formatCurrency(settlementAmount)}</strong></div>}
              {isBuyout && <div><span>Odkup</span><strong className="text-ink">{formatCurrency(buyoutAmt)}</strong></div>}
              <div><span>Nové vyúčtování</span><strong className={totalDue > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '-' : formatCurrency(totalDue)}</strong></div>
              {customer && <div><span>Volný kredit zákazníka</span><strong className="text-success">{formatCurrency(Number(customer.creditBalance) || 0)}</strong></div>}
              {creditAmount > 0 && !returnDateError && <div><span>Přeplatek do kreditu</span><strong className="text-success">{formatCurrency(creditAmount)}</strong></div>}
              {unpaidTotal > 0 && <div><span>Starší dluh</span><strong className="text-warning">{formatCurrency(unpaidTotal)}</strong></div>}
              <div><span>Celkem k úhradě za pronájem</span><strong className={totalCustomerDue > 0 ? 'text-ink' : 'text-success'}>{returnDateError ? '-' : formatCurrency(totalCustomerDue)}</strong></div>
            </div>
            {unpaidTotal > 0 && <p className="px-5 pb-3 text-xs text-ink-secondary leading-relaxed">Požadujte úhradu celé částky včetně staršího dluhu. Potvrzení ukončení starší dluh neuhradí ani neodpustí; dále zůstane v neuhrazených předpisech. {totalDue > 0 && 'Zvolený způsob úhrady se týká jen nového vyúčtování.'}</p>}
            <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={requestClose}
                disabled={isSubmitting}
              >
                Zrušit
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSubmitting}
                loadingText="Zpracovávám…"
                disabled={isSubmitting || !!returnDateError || !!attachmentError || (isBuyout && trimmedBuyoutPrice !== '' && Boolean(buyoutPriceError))}
              >
                {isBuyout ? <ShoppingBag className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" /> : <Archive className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />}
                {isBuyout
                  ? 'Potvrdit odkup a ukončit pronájem'
                  : 'Potvrdit ukončení a převést na sklad'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
