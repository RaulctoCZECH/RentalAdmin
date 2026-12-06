import { useCan } from '../../context/AuthContext';
import { SelectField } from '../ui/SelectField';
import { FirstMonthBillingOptions, getRentalStartPreview, RentalStartBillingPreview } from './RentalStartBillingPreview';
import './modal-workspace.css';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { todayInPrague, monthsBetween } from '../../../server/src/shared/dates';
import { wholeCrownsError } from "../../utils/formatters";
import { getErrorMessage } from '../../utils/errors';
import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  UserCheck,
  FileText,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Customer, HandoverProtocol, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { matchesSearch } from '../../utils/search';

interface AssignDeviceToCustomerModalProps {
  customer: Customer;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AssignDeviceToCustomerModal: React.FC<AssignDeviceToCustomerModalProps> = ({
  customer,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { devices, assignDeviceToCustomer, formatCurrency, settings } = useApp();
  const defaultDueDay = Math.min(28, Math.max(1, settings.defaultDueDays || 15));
  const modalRef = useRef<HTMLDivElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const requestClose = () => { if (!submitLock.current) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, isOpen);
  useOnEscape(requestClose, isOpen);

  // Stock devices available for assignment
  const stockDevices = devices.filter((d) => d.status === 'available' || d.status === 'Skladem' || d.status === 'in_stock');
  const [deviceQuery, setDeviceQuery] = useState('');
  const matchingDevices = stockDevices.filter(d => matchesSearch(deviceQuery, d.name, d.code, d.serialNumber, d.type));

  const customerVs = customer.variableSymbol || '';

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    ''
  );
  const hasVisibleSelectedDevice = Boolean(selectedDeviceId && matchingDevices.some(d => d.id === selectedDeviceId));

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);

  const [startDate, setStartDate] = useState(todayInPrague);
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState('');
  const alertFor = (field: string) => Boolean(submitError && errorField === field);
  const monthsBack = startDate ? monthsBetween(startDate, todayInPrague()) : 0;
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>('');
  const [dueDay, setDueDay] = useState<number | string>(selectedDevice?.dueDay ? Math.min(28, Math.max(1, selectedDevice.dueDay)) : defaultDueDay);
  const [location, setLocation] = useState('');
  const mayBackfill = useCan()('rentals.finance');
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');
  const billingPreview = getRentalStartPreview(startDate, endDate, monthlyRent, dueDay, firstMonthMode);

  const isProratedNeeded = useMemo(() => {
    if (!startDate) return false;
    const parts = startDate.split('-').map(Number);
    return parts[2] > 1;
  }, [startDate]);

  const handleMonthlyRentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '') {
      setMonthlyRent('');
      return;
    }
    const num = Number(val);
    if (!isNaN(num)) {
      setMonthlyRent(num);
    }
  };

  const handleDueDayChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '') {
      setDueDay('');
      return;
    }
    let n = parseInt(val, 10);
    if (isNaN(n)) return;
    if (n < 1) n = 1;
    if (n > 28) n = 28;
    setDueDay(n);
  };

  const handleDueDayBlur = () => {
    if (dueDay === '' || Number(dueDay) < 1) {
      setDueDay(1);
    } else if (Number(dueDay) > 28) {
      setDueDay(28);
    }
  };

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);

  // When selected device changes, update default rent and dueDay
  const handleDeviceChange = (devId: string) => {
    if (devId !== selectedDeviceId) confirmClose.markDirty();
    setSelectedDeviceId(devId);
    const dev = devices.find((d) => d.id === devId);
    if (dev) {
      setMonthlyRent(dev.monthlyRent ?? '');
      setDueDay(dev.dueDay !== undefined ? Math.min(28, Math.max(1, dev.dueDay)) : defaultDueDay);
    }
  };

  const handleDeviceQueryChange = (val: string) => {
    setDeviceQuery(val);
    if (selectedDeviceId) {
      const stillVisible = stockDevices.some(
        (d) => d.id === selectedDeviceId && matchesSearch(val, d.name, d.code, d.serialNumber, d.type),
      );
      if (!stillVisible) {
        setSelectedDeviceId('');
      }
    }
  };

  if (!isOpen) return null;

  const handleAddFile = (file: File, category: DocumentType) => {
    confirmClose.markDirty();
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedDocs((prev) => [
        ...prev,
        {
          id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: `${(file.size / 1024).toFixed(1)} kB`,
          category,
          file,
          fileDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        },
      ]);
    };
    reader.onerror = () => setSubmitError('Nepodařilo se přečíst soubor.');
    reader.readAsDataURL(file);
  };

  const handleRemoveDoc = (index: number) => {
    setAttachedDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDocCategory = (index: number, category: DocumentType) => {
    setAttachedDocs((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId || submitLock.current) return;
    setSubmitError(null);
    setErrorField('');
    const rentError = wholeCrownsError(String(monthlyRent));
    if (monthlyRent === '' || rentError) {
      setErrorField('monthlyPrice');
      setSubmitError(rentError || 'Zadejte měsíční nájem v celých korunách.');
      return;
    }
    if (!startDate || (endDate && endDate < startDate)) {
      setErrorField(startDate ? 'endDate' : 'startDate');
      setSubmitError(startDate ? 'Konec pronájmu nesmí předcházet začátku.' : 'Zadejte datum začátku pronájmu.');
      return;
    }
    if (monthsBack > 12 && (!mayBackfill || !confirmBackfill)) {
      setErrorField('startDate');
      setSubmitError(mayBackfill
        ? 'Potvrďte zpětné doúčtování, nebo opravte datum začátku.'
        : 'Zpětné doúčtování starší než 12 měsíců může potvrdit Správce.');
      return;
    }

    const protocols: HandoverProtocol[] = attachedDocs.map((doc) => ({
      id: doc.id,
      fileName: doc.name,
      fileSize: typeof doc.size === 'string' ? doc.size : undefined,
      uploadedAt: todayInPrague(),
      fileType: doc.name.endsWith('.pdf') ? 'pdf' : (doc.name.endsWith('.docx') || doc.name.endsWith('.doc')) ? 'docx' : 'image',
      fileDataUrl: doc.fileDataUrl,
      category: doc.category,
    }));

    const cleanLocation = location && location.trim() !== '' ? location.trim() : undefined;
    const cleanEndDate = endDate && endDate.trim() !== '' ? endDate.trim() : undefined;

    submitLock.current = true;
    setIsSubmitting(true);
    try {
      await assignDeviceToCustomer(selectedDeviceId, {
        customerId: customer.id,
        startDate: startDate || todayInPrague(),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || defaultDueDay)),
        vs: customerVs,
        location: cleanLocation,
        protocol: protocols[0],
        protocols,
        firstMonthMode: isProratedNeeded ? firstMonthMode : 'full',
        allowBackfill: monthsBack > 12 ? confirmBackfill : undefined,
      });

      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Přiřadit zařízení ze skladu" aria-modal="true" className="workspace-drawer">
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přiřadit skladové zařízení zákazníkovi
              </h3>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                Nájemce: <strong className="text-ink font-medium">{customer.name}</strong> ({customer.email || '—'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form body */}
        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
          {stockDevices.length === 0 ? (
            <div className="p-4 text-center space-y-2 bg-warning-soft/50 border border-warning-border rounded-lg text-warning">
              <AlertCircle className="w-7 h-7 text-warning mx-auto" />
              <div className="font-semibold text-sm text-ink">V centrálním skladu není žádné volné zařízení</div>
              <p className="text-xs text-ink-secondary max-w-md mx-auto">
                Žádné zařízení momentálně není skladem. Pro přiřazení nejprve vytvořte nové zařízení v sekci Zařízení.
              </p>
            </div>
          ) : (
            <>
              {/* Select device from stock */}
              <div>
                <label htmlFor="assign-to-cust-device-select" className="block text-ink-secondary font-semibold mb-1.5">
                  Výběr volného zařízení ze skladu <span className="text-danger">*</span>
                </label>
                <input id="assign-to-cust-device-query" data-no-dirty aria-label="Hledat zařízení ve skladu" placeholder="Název, kód nebo sériové číslo" value={deviceQuery} onChange={e => handleDeviceQueryChange(e.target.value)} className="w-full px-3 py-2 mb-2 bg-surface border border-field-border rounded-md focus:border-primary focus:ring-1 focus:ring-primary text-ink" />
                <SelectField
                  id="assign-to-cust-device-select"
                  required
                  value={hasVisibleSelectedDevice ? selectedDeviceId : ''}
                  onChange={(e) => handleDeviceChange(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-field-border rounded-md focus:border-primary focus:outline-hidden text-ink text-xs font-semibold cursor-pointer"
                >
                  <option value="">Vyberte zařízení ze skladu</option>
                  {matchingDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({formatCurrency(d.monthlyRent)})
                    </option>
                  ))}
                </SelectField>
                {matchingDevices.length === 0 && <p role="status" className="mt-1 text-xs text-muted">Hledání neodpovídá žádné zařízení ze skladu.</p>}
              </div>

              {/* Contract parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Start date */}
                <div>
                  <label htmlFor="assign-to-cust-start-date" className="block text-ink-secondary font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-danger">*</span>
                  </label>
                  <CzechDateInput
                    id="assign-to-cust-start-date"
                    aria-invalid={alertFor('startDate')} aria-describedby={alertFor('startDate') ? 'assign-to-cust-error' : undefined}
                    required
                    value={startDate ?? ''}
                    onChange={(value) => { if (value !== startDate) setConfirmBackfill(false); setStartDate(value); }}
                  />
                  {monthsBack > 1 && <div role="status" className="mt-1.5 p-2.5 bg-warning-soft/60 border border-warning-border rounded-md text-xs text-warning">
                    Začátek je o {monthsBack} měsíců v minulosti. Vznikne až {monthsBack + 1} předpisů po {formatCurrency(Number(monthlyRent) || 0)} podle režimu prvního měsíce a data konce.
                    {mayBackfill && monthsBack > 12 && <label className="mt-1.5 flex items-start gap-1.5 font-semibold cursor-pointer">
                      <input type="checkbox" checked={confirmBackfill} onChange={(event) => setConfirmBackfill(event.target.checked)} />
                      <span>Potvrzuji zpětné doúčtování.</span>
                    </label>}
                  </div>}
                </div>

                {/* End date */}
                <div>
                  <label htmlFor="assign-to-cust-end-date" className="block text-ink-secondary font-semibold mb-1">
                    Konec pronájmu
                  </label>
                  <CzechDateInput
                    id="assign-to-cust-end-date"
                    aria-invalid={alertFor('endDate')} aria-describedby={alertFor('endDate') ? 'assign-to-cust-error' : undefined}
                    value={endDate ?? ''}
                    onChange={setEndDate}
                    placeholder="DD. MM. RRRR (neurčito)"
                  />
                </div>

                {/* Monthly Rent */}
                <div>
                  <label htmlFor="assign-to-cust-monthly-rent" className="block text-ink-secondary font-semibold mb-1">
                    Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="assign-to-cust-monthly-rent"
                      name="monthlyPrice" aria-invalid={alertFor('monthlyPrice')} aria-describedby={alertFor('monthlyPrice') ? 'assign-to-cust-error' : undefined}
                      type="number"
                      required
                      min={0}
                      step="1"
                      value={monthlyRent ?? ''}
                      onChange={handleMonthlyRentChange}
                      className="w-full pl-3 pr-8 py-2 bg-surface border border-field-border rounded-md focus:border-primary focus:outline-hidden text-ink tabular-nums text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-ink-secondary font-medium">Kč</span>
                  </div>
                </div>

                {/* Due Day */}
                <div>
                  <label htmlFor="assign-to-cust-due-day" className="block text-ink-secondary font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="assign-to-cust-due-day"
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay ?? ''}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="w-full pl-3 pr-14 py-2 bg-surface border border-field-border rounded-md focus:border-primary focus:outline-hidden text-ink tabular-nums text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-ink-secondary font-medium text-xs">. den</span>
                  </div>
                </div>

                <div className="col-span-full p-3.5 bg-surface-subtle border border-rule rounded-lg space-y-1">
                  <p className="text-ink font-semibold text-xs">VS zákazníka</p>
                  <p className="text-sm font-semibold text-ink tabular-nums">{customerVs || 'Zákazník zatím nemá variabilní symbol'}</p>
                  <p className="text-xs text-ink-secondary leading-snug">Společný pro všechny pronájmy tohoto zákazníka.</p>
                </div>
              </div>

              {/* ---------------------------------------------------------- */}
              {/* Způsob účtování prvního (neúplného) měsíce                  */}
              {/* ---------------------------------------------------------- */}
              <FirstMonthBillingOptions startDate={startDate} mode={firstMonthMode} onChange={setFirstMonthMode} />
              <RentalStartBillingPreview preview={billingPreview} />

              {/* Location */}
              <div>
                <label htmlFor="assign-to-cust-location" className="block text-ink-secondary font-semibold mb-1">
                  Místo instalace u klienta ({customer.name})
                </label>
                <input
                  id="assign-to-cust-location"
                  type="text"
                  placeholder={`např. ${[customer.street, customer.city].filter(Boolean).join(', ') || customer.address || 'Kancelář, Pobočka...'}`}
                  value={location ?? ''}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-field-border rounded-md focus:border-primary focus:outline-hidden text-ink text-xs"
                />
              </div>

              {/* Předávací protokol Box */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-ink-secondary" />
                  <span className="font-semibold text-ink-secondary">Předávací protokol / Dokumenty</span>
                </div>

                <div>
                  <FileDropzone
                    variant="compact"
                    files={attachedDocs}
                    onAddFile={handleAddFile}
                    onRemoveFile={handleRemoveDoc}
                    onUpdateCategory={handleUpdateDocCategory}
                    category={docCategory}
                    onCategoryChange={(cat) => setDocCategory(cat)}
                    accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.avif"
                    maxSizeMb={10}
                    label="Nahrát podepsaný soubor (PDF, obrázky)"
                    formatHint="PDF, obrázky (max. 10 MB)"
                  />
                </div>
              </div>
            </>
          )}
          </div>

          {/* Footer */}
          {submitError && <p id="assign-to-cust-error" role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">{submitError}</p>}
          {stockDevices.length > 0 && (
            <RentalStartBillingPreview preview={billingPreview} footer />
          )}
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={isSubmitting || stockDevices.length === 0 || !hasVisibleSelectedDevice}
              className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:pointer-events-none rounded-control transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Ukládám…' : 'Aktivovat pronájem a přiřadit'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
