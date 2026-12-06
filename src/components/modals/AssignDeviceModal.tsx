import { useCan } from '../../context/AuthContext';
import { useComboboxOptions } from '../../hooks/useComboboxOptions';
import { FirstMonthBillingOptions, getRentalStartPreview, RentalStartBillingPreview } from './RentalStartBillingPreview';
import './modal-workspace.css';
import { normalizeSearch } from '../../utils/search';
import { todayInPrague, monthsBetween } from '../../../server/src/shared/dates';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { czechCount, formatFileSize, formatPhone } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  UserCheck,
  Search,
  Check,
  MapPin,
  User,
} from 'lucide-react';
import { Device, Customer, HandoverProtocol, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

interface AssignDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AssignDeviceModal: React.FC<AssignDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { customers, assignDeviceToCustomer, formatCurrency, settings } = useApp();
  const defaultDueDay = Math.min(28, Math.max(1, settings.defaultDueDays || 15));

  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const initializedDeviceIdRef = useRef<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const confirmClose = useDirtyForm(modalRef, () => { if (!submitLock.current) onClose(); }, isOpen);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  const [customerId, setCustomerId] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  const [startDate, setStartDate] = useState(todayInPrague());
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>('');
  const [dueDay, setDueDay] = useState<number | string>(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : defaultDueDay);
  const [location, setLocation] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const mayBackfill = useCan()('rentals.finance');
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');
  const billingPreview = getRentalStartPreview(startDate, endDate, monthlyRent, dueDay, firstMonthMode);

  const isProratedNeeded = useMemo(() => {
    if (!startDate) return false;
    const parts = startDate.split('-').map(Number);
    return parts[2] > 1;
  }, [startDate]);

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  const requestClose = () => { if (!submitLock.current) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, isOpen, [customerMenuRef]);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnEscape(requestClose, isOpen && !isCustomerDropdownOpen);

  // Sync / reset form only when modal opens or target device ID changes (ignore background refreshes)
  useEffect(() => {
    if (!isOpen) {
      initializedDeviceIdRef.current = null;
      return;
    }
    if (initializedDeviceIdRef.current === device.id) return;
    initializedDeviceIdRef.current = device.id;
    setCustomerId('');
    setCustomerSearchInput('');
    setIsCustomerDropdownOpen(false);
    setStartDate(todayInPrague());
    setConfirmBackfill(false);
    setEndDate('');
    setMonthlyRent('');
    setDueDay(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : defaultDueDay);
    setLocation(device.location || '');
    setAttachedDocs([]);
    setUploadError(null);
    setDocCategory('handover_protocol');
  }, [isOpen, device, defaultDueDay]);

  // Format phone helper for display

  // Filtered customers based on search input
  const filteredCustomers = useMemo(() => {
    if (!customerSearchInput.trim()) return customers;
    const q = normalizeSearch(customerSearchInput);
    const cleanQ = q.replace(/\s+/g, '');

    const currentCust = customers.find((c) => c.id === customerId);
    if (currentCust && normalizeSearch(currentCust.name) === q) {
      return customers;
    }

    return customers.filter((c) => {
      if (c.isArchived) return false;
      const matchName = normalizeSearch(c.name || "").includes(q);
      const phone = c.phone || '';
      const matchPhone = phone.toLowerCase().includes(q) || phone.replace(/\s+/g, '').includes(cleanQ);
      return matchName || matchPhone;
    });
  }, [customers, customerSearchInput, customerId]);

  const selectedCustomerVs = customers.find((customer) => customer.id === customerId)?.variableSymbol || '';

  const getCustomerAddress = (cust: Customer): string => {
    if (cust.address && cust.address.trim()) return cust.address.trim();
    const parts = [cust.street, cust.city, cust.zip].filter((p): p is string => Boolean(p && p.trim()));
    if (parts.length > 0) return parts.join(', ');
    if (cust.street) return cust.street.trim();
    if (cust.city) return cust.city.trim();
    return '';
  };

  const handleSelectCustomer = (cust: Customer) => {
    confirmClose.markDirty();
    setCustomerId(cust.id);
    setCustomerSearchInput(cust.name);
    setIsCustomerDropdownOpen(false);

    // Automatické předvyplnění adresy ze zákazníka
    const custAddr = getCustomerAddress(cust);
    if (custAddr) {
      setLocation(custAddr);
    }
  };

  const handleClearCustomer = () => {
    if (customerId) confirmClose.markDirty();
    setCustomerId('');
    setCustomerSearchInput('');
    setLocation('');
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerSearchInput(val);
    setIsCustomerDropdownOpen(true);
    const currentCustomer = customers.find((c) => c.id === customerId);
    if (!val.trim() || !currentCustomer || val !== currentCustomer.name) {
      if (customerId) confirmClose.markDirty();
      setCustomerId('');
    }
  };

  const customerOptions = useComboboxOptions('assign-device-customer-options', isCustomerDropdownOpen, setIsCustomerDropdownOpen, filteredCustomers, handleSelectCustomer, customerMenuRef);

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


  const handleAddFile = (file: File, category: DocumentType) => {
    setUploadError(null);
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Soubor je příliš velký (max. 10 MB)');
      return;
    }

    confirmClose.markDirty();
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedDocs((prev) => [
        ...prev,
        {
          id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: formatFileSize(file.size),
          category,
          file,
          fileDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        },
      ]);
    };
    reader.onerror = () => setUploadError('Nepodařilo se přečíst soubor.');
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

  // Zpětné doúčtování: začátek v minulosti vytvoří předpis za každý uplynulý měsíc.
  const monthsBack = startDate ? monthsBetween(startDate, todayInPrague()) : 0;
  const needsBackfillConfirmation = monthsBack > 12;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    setSubmitError(null);
    setFieldErrors({});
    
    const errors: Record<string, string> = {};
    const amountCheck = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
    if (monthlyRent === '') errors.monthlyPrice = 'Zadejte měsíční nájem v celých korunách.';
    else if (!amountCheck.success) errors.monthlyPrice = amountCheck.error.issues[0].message;
    if (!customerId) errors.customerId = 'Vyberte zákazníka ze seznamu.';
    if (!startDate) errors.startDate = 'Datum začátku je povinné.';
    if (endDate && startDate && endDate < startDate) {
      errors.endDate = 'Konec pronájmu musí být po začátku.';
    }
    
    if (needsBackfillConfirmation && (!mayBackfill || !confirmBackfill)) {
      errors.startDate = mayBackfill
        ? 'Zaškrtněte potvrzení zpětného doúčtování, nebo opravte datum začátku.'
        : 'Zpětné doúčtování starší než 12 měsíců může potvrdit Správce.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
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
      await assignDeviceToCustomer(device.id, {
        customerId,
        startDate: startDate || todayInPrague(),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || defaultDueDay)),
        vs: selectedCustomerVs,
        location: cleanLocation,
        protocol: protocols[0],
        protocols,
        firstMonthMode: isProratedNeeded ? firstMonthMode : 'full',
        allowBackfill: needsBackfillConfirmation ? confirmBackfill : undefined,
      });

      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch (error: any) {
      if (error && error.fieldErrors && Object.keys(error.fieldErrors).length > 0) {
        setFieldErrors(error.fieldErrors);
        setSubmitError(error.message);
      } else if (error instanceof Error) {
        setSubmitError(error.message);
      } else {
        setSubmitError('Nepodařilo se pronajmout zařízení. Zkontrolujte zadání.');
      }
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Přiřazení zařízení zákazníkovi" aria-modal="true" className="workspace-drawer">
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přiřazení zařízení zákazníkovi
              </h3>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                {device.name} · {device.type}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose} disabled={isSubmitting}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form body */}
        <form noValidate onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {Object.values(validation.errors).filter(Boolean).map((message, index) => <p key={index} role="alert" className="px-5 pt-2.5 text-xs text-danger">{message}</p>)}
          <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">

          {/* 1. VÝBĚR ZÁKAZNÍKA (Combobox s našeptávačem) */}
          <div>
            <label htmlFor="assign-device-customer" className="block font-semibold text-ink-secondary mb-1.5">
              Výběr zákazníka (Nájemce) <span className="text-danger">*</span>
            </label>

            <div className="relative" ref={customerDropdownRef}>
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="assign-device-customer" data-no-dirty {...customerOptions.inputProps}
                aria-invalid={Boolean(fieldErrors.customerId)} aria-describedby={fieldErrors.customerId ? 'assign-device-customer-error' : undefined}
                type="text"
                value={customerSearchInput ?? ''}
                onChange={(e) => { customerOptions.clear(); handleCustomerInputChange(e.target.value); }}
                onFocus={() => { customerOptions.clear(); setIsCustomerDropdownOpen(true); }}
                onClick={() => setIsCustomerDropdownOpen(true)}
                placeholder="Začněte psát jméno nebo telefon zákazníka..."
                className={`w-full py-2 pl-9 pr-9 bg-surface border rounded-md focus:ring-1 focus:ring-primary font-medium text-xs transition-colors ${
                  customerId
                    ? 'border-primary bg-primary-soft/20 text-ink font-semibold'
                    : 'border-field-border text-ink'
                }`}
              />
              {(customerSearchInput || customerId) && (
                <button
                  type="button"
                  onClick={handleClearCustomer}
                  aria-label="Vymazat výběr"
                  title="Vymazat výběr"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink hover:bg-surface-raised rounded-full transition-colors"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {isCustomerDropdownOpen && (
                <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef}>
                  <div id="assign-device-customer-options" role="listbox" aria-label="Zákazníci" className="divide-y divide-rule">
                    {filteredCustomers.map((c, index) => {
                      const isSelected = c.id === customerId;
                      const formattedPhone = formatPhone(c.phone);

                      return (
                        <button
                          key={c.id}
                          type="button"
                          id={customerOptions.optionId(index)} role="option" aria-selected={isSelected} tabIndex={-1}
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => handleSelectCustomer(c)}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                            customerOptions.active === index ? 'bg-primary-soft text-primary-ink font-semibold' : isSelected
                              ? 'bg-primary-soft/60 text-primary-ink font-semibold'
                              : 'text-ink-secondary hover:bg-surface-subtle'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <User className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-primary-ink' : 'text-ink-secondary'}`} />
                            <span className="truncate">{c.name}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {formattedPhone && (
                              <span className="text-xs text-muted tabular-nums">
                                ({formattedPhone})
                              </span>
                            )}
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                            )}
                          </div>
                        </button>
                      );
                    })}

                    {filteredCustomers.length === 0 && (
                      <div className="px-3 py-2 text-xs text-muted text-center">
                        Nenalezen žádný zákazník pro „{customerSearchInput}“
                      </div>
                    )}
                  </div>
                </FloatingDropdown>
              )}
            </div>
          </div>

          {fieldErrors.customerId && <p id="assign-device-customer-error" className="text-danger" role="alert">{fieldErrors.customerId}</p>}
          {customerId && (
            <div className="p-3.5 bg-surface-subtle border border-rule rounded-lg space-y-1">
              <p className="font-semibold text-ink text-xs">VS zákazníka</p>
              <p className="text-sm font-semibold text-ink tabular-nums">{selectedCustomerVs || 'Zákazník zatím nemá variabilní symbol'}</p>
              <p className="text-xs text-ink-secondary leading-snug">Společný pro všechny pronájmy zákazníka. Změna je na kartě zákazníka.</p>
            </div>
          )}

          {/* Cena, splatnost a období pronájmu */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* 1. řádek: Měsíční nájem bez DPH (Kč) * */}
            <div>
              <label htmlFor="assign-device-monthly-rent" className="block font-semibold text-ink-secondary mb-1">
                Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
              </label>
              <div className="relative">
                <input
                  id="assign-device-monthly-rent"
                  name="monthlyPrice"
                  aria-invalid={Boolean(fieldErrors.monthlyPrice || validation.errors.monthlyPrice)}
                  aria-describedby={fieldErrors.monthlyPrice || validation.errors.monthlyPrice ? "assign-device-monthly-rent-error" : undefined}
                  type="number"
                  required
                  min={0}
                  step="1"
                  value={monthlyRent ?? ''}
                  onChange={handleMonthlyRentChange}
                  className={`w-full py-2 pl-3 pr-8 bg-surface border ${fieldErrors.monthlyPrice ? 'border-danger-border' : 'border-field-border'} rounded-md focus:ring-1 focus:ring-primary tabular-nums font-semibold text-ink text-xs`}
                />
                <span className="absolute right-3 top-2 text-ink-secondary font-medium select-none text-xs">Kč</span>
              </div>
              {(fieldErrors.monthlyPrice || validation.errors.monthlyPrice) && <div id="assign-device-monthly-rent-error" className="text-danger text-xs mt-1">{fieldErrors.monthlyPrice || validation.errors.monthlyPrice}</div>}
            </div>

            {/* 1. řádek: Den splatnosti v měsíci (1–28) * */}
            <div>
              <label htmlFor="assign-device-due-day" className="block font-semibold text-ink-secondary mb-1">
                Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
              </label>
              <div className={`flex rounded-md border ${fieldErrors.billingDayInMonth ? 'border-danger-border' : 'border-field-border'} bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden`}>
                <input
                  id="assign-device-due-day"
                  aria-invalid={Boolean(fieldErrors.billingDayInMonth)} aria-describedby={fieldErrors.billingDayInMonth ? 'assign-device-due-day-error' : undefined}
                  type="number"
                  required
                  min={1}
                  max={28}
                  step="1"
                  value={dueDay ?? ''}
                  onChange={handleDueDayChange}
                  onBlur={handleDueDayBlur}
                  className="flex-1 py-2 px-3 bg-transparent border-0 focus:outline-hidden tabular-nums font-semibold text-ink min-w-0 text-xs"
                />
                <span className="inline-flex items-center px-3 bg-surface-subtle border-l border-rule text-ink-secondary text-xs font-medium select-none">
                  . den
                </span>
              </div>
              {fieldErrors.billingDayInMonth && <div id="assign-device-due-day-error" className="text-danger text-xs mt-1">{fieldErrors.billingDayInMonth}</div>}
            </div>

            {/* 2. řádek: Datum začátku pronájmu * */}
            <div>
              <label htmlFor="assign-device-start-date" className="block font-semibold text-ink-secondary mb-1">
                Datum začátku pronájmu <span className="text-danger">*</span>
              </label>
              <CzechDateInput
                id="assign-device-start-date"
                aria-invalid={Boolean(fieldErrors.startDate)} aria-describedby={fieldErrors.startDate ? 'assign-device-start-date-server-error' : undefined}
                required
                value={startDate ?? ''}
                onChange={(value) => { if (value !== startDate) setConfirmBackfill(false); setStartDate(value); }}
                className={fieldErrors.startDate ? 'border-danger-border ring-danger-border' : ''}
              />
              {fieldErrors.startDate && <div id="assign-device-start-date-server-error" className="text-danger text-xs mt-1">{fieldErrors.startDate}</div>}
              {monthsBack > 1 && (
                <div role="status" className="mt-1.5 p-2.5 bg-warning-soft/60 border border-warning-border rounded-md text-xs text-warning">
                  Začátek je o {monthsBack} měsíců v minulosti: vznikne asi {monthsBack + 1} předpisů
                  po {formatCurrency(Number(monthlyRent) || 0)} (celkem asi {formatCurrency((Number(monthlyRent) || 0) * (monthsBack + 1))}), podle režimu prvního měsíce a data konce. Starší předpisy mohou být ihned po splatnosti.
                  {mayBackfill && needsBackfillConfirmation && (
                    <label className="mt-1.5 flex items-start gap-1.5 font-semibold cursor-pointer">
                      <input type="checkbox" checked={confirmBackfill} onChange={(e) => setConfirmBackfill(e.target.checked)} className="mt-0.5" />
                      <span>Ano, chci zpětně doúčtovat {monthsBack + 1} měsíců.</span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* 2. řádek: Konec pronájmu */}
            <div>
              <label htmlFor="assign-device-end-date" className="block font-semibold text-ink-secondary mb-1">
                Konec pronájmu
              </label>
              <CzechDateInput
                id="assign-device-end-date"
                aria-invalid={Boolean(fieldErrors.endDate)} aria-describedby={fieldErrors.endDate ? 'assign-device-end-date-server-error' : undefined}
                value={endDate ?? ''}
                onChange={setEndDate}
                placeholder="DD. MM. RRRR"
                className={fieldErrors.endDate ? 'border-danger-border ring-danger-border' : ''}
              />
              {fieldErrors.endDate ? (
                <div id="assign-device-end-date-server-error" className="text-danger text-xs mt-1">{fieldErrors.endDate}</div>
              ) : (
                <p className="text-xs text-muted mt-1">
                  Nevyplněno = na dobu neurčitou
                </p>
              )}
            </div>

            {/* 3. řádek: Místo instalace */}
            <div className="col-span-full">
              <label htmlFor="assign-device-location" className="block font-semibold text-ink-secondary mb-1">
                Místo instalace
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="assign-device-location"
                  type="text"
                  name="installationAddress"
                  autoComplete="street-address"
                  placeholder={(() => {
                    const cust = customers.find((c) => c.id === customerId);
                    if (!cust) return "Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno...";
                    const parts = [cust.street, cust.city].filter(Boolean);
                    if (parts.length > 0) return `např. ${parts.join(', ')}`;
                    if (cust.address && cust.address.trim()) return `např. ${cust.address.trim()}`;
                    return "Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno...";
                  })()}
                  value={location ?? ''}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full py-2 pl-9 pr-3 bg-surface border border-field-border rounded-md focus:ring-1 focus:ring-primary text-ink text-xs"
                />
              </div>
            </div>
          </div>

          {/* Způsob účtování prvního (neúplného) měsíce */}
          <FirstMonthBillingOptions startDate={startDate} mode={firstMonthMode} onChange={setFirstMonthMode} />
          <RentalStartBillingPreview preview={billingPreview} />

          {/* 4. NAHRÁVÁNÍ DOKUMENTŮ A PROTOKOLŮ */}
          <div>
            <div className="block font-semibold text-ink-secondary mb-1.5 flex items-center justify-between">
              <span>
                Předávací protokol / Dokumenty (PDF, foto)
              </span>
              {attachedDocs.length > 0 && (
                <span className="text-xs text-success font-medium flex items-center gap-1">
                  <Check className="w-3 h-3" aria-hidden="true" /> Připraveno {czechCount(attachedDocs.length, 'dokument', 'dokumenty', 'dokumentů')}
                </span>
              )}
            </div>

            <FileDropzone
                variant="compact"
              files={attachedDocs}
              onAddFile={handleAddFile}
              onRemoveFile={handleRemoveDoc}
              onUpdateCategory={handleUpdateDocCategory}
              category={docCategory}
              onCategoryChange={(cat) => setDocCategory(cat)}
              error={uploadError}
              accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.avif"
              maxSizeMb={10}
              label="Nahrát podepsaný soubor (PDF, obrázky)"
              formatHint="PDF, obrázky (max. 10 MB)"
            />
          </div>
          </div>

          {/* 5. TLAČÍTKO V PATIČCE */}
          <RentalStartBillingPreview preview={billingPreview} footer />
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between shrink-0 gap-3">
            <button
              type="button"
              onClick={requestClose} disabled={isSubmitting}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            {submitError && (
              <span className="flex-1 text-xs text-danger font-medium">{submitError}</span>
            )}
            <button
              type="submit"
              disabled={isSubmitting} aria-busy={isSubmitting}
              className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:pointer-events-none rounded-control transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{isSubmitting ? 'Ukládám…' : 'Uložit a aktivovat pronájem'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
