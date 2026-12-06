import { useCan } from '../../context/AuthContext';
import { useComboboxOptions } from '../../hooks/useComboboxOptions';
import { FirstMonthBillingOptions, getRentalStartPreview, RentalStartBillingPreview } from './RentalStartBillingPreview';
import './device-workspace.css';
import { DeviceTypeSelect } from '../common/DeviceTypeSelect';
import { monthsBetween, todayInPrague } from '../../../server/src/shared/dates';
import { normalizeSearch } from '../../utils/search';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { czechCount, formatFileSize, formatPhone, wholeCrownsError } from '../../utils/formatters';
import { getErrorMessage } from '../../utils/errors';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  HardDrive,
  Check,
  Warehouse,
  Box,
  Search,
  User,
  MapPin,
} from 'lucide-react';
import { Customer, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

interface AddDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddDeviceModal: React.FC<AddDeviceModalProps> = ({ isOpen, onClose }) => {
  const can = useCan();
  const canCreateRental = can('rentals.create');
  const { customers, addDevice, navigateToDevice, settings } = useApp();
  const defaultDueDay = Math.min(28, Math.max(1, settings.defaultDueDays || 15));
  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const wasOpenRef = useRef(false);
  const confirmClose = useDirtyForm(modalRef, () => { if (!submitLock.current) { resetForm(); onClose(); } }, isOpen);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState('');

  const [serialNumber, setSerialNumber] = useState('');
  const [assignmentMode, setAssignmentMode] = useState<'stock' | 'customer'>('stock');
  const [customerId, setCustomerId] = useState(''); // Default: Skladem / unassigned
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  const [monthlyRent, setMonthlyRent] = useState<number | string>('');
  const [dueDay, setDueDay] = useState<number | string>(defaultDueDay);
  const [startDate, setStartDate] = useState(todayInPrague);
  const [endDate, setEndDate] = useState('');
  const mayBackfill = can('rentals.finance');
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');
  const billingPreview = getRentalStartPreview(startDate, endDate, monthlyRent, dueDay, firstMonthMode);
  const [allowBackfill, setAllowBackfill] = useState(false);
  const [location, setLocation] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState('');
  const reportFieldError = (field: string, message: string) => {
    setErrorField(field);
    setFormError(message);
  };
  const errorFor = (field: string) => formError && errorField === field ? formError : undefined;
  const describedBy = (field: 'name' | 'monthlyPrice' | 'customer' | 'type' | 'startDate' | 'endDate', hint?: string) =>
    [hint, (errorFor(field) || ((field === 'name' || field === 'monthlyPrice') && validation.errors[field])) && `device-${field}-error`].filter(Boolean).join(' ') || undefined;

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setDueDay(defaultDueDay);
      setStartDate(todayInPrague());
      if (!canCreateRental) setAssignmentMode('stock');
    }
  }, [isOpen, defaultDueDay, canCreateRental]);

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
    // Strict bounds 1 to 28 - value 0 is never allowed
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

  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, () => { if (!submitLock.current) void confirmClose(); }, isOpen, [customerMenuRef]);
  useOnEscape(() => {

    setIsCustomerDropdownOpen(false);
  }, isCustomerDropdownOpen);
  useOnEscape(() => { if (!submitLock.current) void confirmClose(); }, isOpen && !isCustomerDropdownOpen);

  // Format phone helper for display

  // Filtered customers based on search query (name or phone)
  const filteredCustomers = useMemo(() => {
    if (!customerSearchInput.trim()) return customers;
    const q = normalizeSearch(customerSearchInput);
    const cleanQ = q.replace(/\s+/g, '');

    // If input matches currently selected customer exactly, allow full list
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
    const parts = [cust.street, cust.city, cust.zip].filter((p): p is string => Boolean(p && p.trim()));
    if (parts.length > 0) return parts.join(', ');
    if (cust.street) return cust.street.trim();
    if (cust.city) return cust.city.trim();
    return cust.address?.trim() || '';
  };

  const handleSelectCustomer = (cust: Customer) => {
    confirmClose.markDirty();
    setCustomerId(cust.id);
    setCustomerSearchInput(cust.name);
    setIsCustomerDropdownOpen(false);

    // Automatické předvyplnění uloženou adresou zákazníka
    const custAddr = getCustomerAddress(cust);
    setLocation(custAddr);
  };

  const handleClearCustomer = () => {
    confirmClose.markDirty();
    setCustomerId('');
    setCustomerSearchInput('');
    setLocation('');
    setAttachedDocs([]);
    setUploadError(null);
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerSearchInput(val);
    setIsCustomerDropdownOpen(true);
    if (!val.trim()) {
      setCustomerId('');
      setLocation('');
      setAttachedDocs([]);
      setUploadError(null);
    } else if (customerId) {
      const currentCust = customers.find((c) => c.id === customerId);
      if (currentCust && normalizeSearch(currentCust.name) !== normalizeSearch(val)) {
        setCustomerId('');
        setLocation('');
        setAttachedDocs([]);
        setUploadError(null);
      }
    }
  };

  const customerOptions = useComboboxOptions('add-device-customer-options', isCustomerDropdownOpen, setIsCustomerDropdownOpen, filteredCustomers, handleSelectCustomer, customerMenuRef);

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

  const resetForm = () => {
    setAssignmentMode('stock');
    setName('');
    setCode('');
    setType('');

    setSerialNumber('');
    setCustomerId('');
    setCustomerSearchInput('');
    setMonthlyRent('');
    setFirstMonthMode('prorated');setAllowBackfill(false);
    setDueDay(defaultDueDay);
    setStartDate(todayInPrague());
    setEndDate('');
    setLocation('');
    setDocCategory('handover_protocol');
    setAttachedDocs([]);
    setUploadError(null);
    setFormError(null);
    setErrorField('');
    setIsCustomerDropdownOpen(false);
  };

  const handleClose = () => {
    resetForm();
    confirmClose.markClean();
    onClose();
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    setFormError(null);
    setErrorField('');

    if (!name.trim()) {
      reportFieldError('name', 'Zadejte název zařízení.');
      return;
    }

    if (!type.trim()) {
      reportFieldError('type', 'Vyberte typ zařízení.');
      return;
    }

    if (canCreateRental && assignmentMode === 'customer' && !customerId) {
      reportFieldError('customer', 'Vyberte zákazníka pro přímé přiřazení zařízení.');
      return;
    }

    const isAssignedPreview = canCreateRental && Boolean(customerId && customerId.trim() !== '');
    if (isAssignedPreview) {
      const rentError = wholeCrownsError(String(monthlyRent));
      if (monthlyRent === '' || rentError) {
        reportFieldError('monthlyPrice', rentError || 'Zadejte měsíční nájem v celých korunách.');
        return;
      }
      if (!startDate) {
        reportFieldError('startDate', 'Zadejte datum začátku pronájmu.');
        return;
      }
      if (endDate && endDate < startDate) {
        reportFieldError('endDate', 'Plánovaný konec pronájmu nemůže předcházet jeho začátku.');
        return;
      }
      if (monthsBetween(startDate, todayInPrague()) > 12 && (!mayBackfill || !allowBackfill)) {
        reportFieldError('startDate', mayBackfill
          ? 'Zaškrtněte potvrzení zpětného doúčtování, nebo opravte datum začátku.'
          : 'Zpětné doúčtování starší než 12 měsíců může potvrdit Správce.');
        return;
      }
    }

    const finalType = type.trim();

    const isAssigned = canCreateRental && Boolean(customerId && customerId.trim() !== '');
    const finalVs = isAssigned ? selectedCustomerVs : '';

    const firstProtocol = attachedDocs[0]
      ? {
          id: attachedDocs[0].id,
          fileName: attachedDocs[0].name,
          fileSize: typeof attachedDocs[0].size === 'string' ? attachedDocs[0].size : undefined,
          uploadedAt: todayInPrague(),
          fileType: attachedDocs[0].name.endsWith('.pdf') ? 'pdf' as const : (attachedDocs[0].name.endsWith('.docx') || attachedDocs[0].name.endsWith('.doc')) ? 'docx' as const : 'image' as const,
          fileDataUrl: attachedDocs[0].fileDataUrl,
          category: attachedDocs[0].category,
        }
      : undefined;

    submitLock.current = true;
    setIsSubmitting(true);
    try {
      const newDevice = await addDevice({
        name: name.trim(),
        code: code.trim(),
        type: finalType,
        serialNumber: serialNumber.trim() || undefined,
        customerId: isAssigned ? customerId : '',
        monthlyRent: isAssigned ? Math.max(0, Number(monthlyRent) || 0) : 0,
        dueDay: isAssigned ? Math.min(28, Math.max(1, Number(dueDay) || defaultDueDay)) : undefined,
        startDate: isAssigned ? startDate : '',
        endDate: isAssigned && endDate ? endDate : undefined,
        vs: finalVs,
        firstMonthMode: startDate.endsWith('-01') ? 'full' : firstMonthMode, allowBackfill,
        status: isAssigned ? 'Aktivní' : 'in_stock',
        location: isAssigned ? (location.trim() || undefined) : undefined,
        handoverProtocol: isAssigned ? firstProtocol : undefined,
        attachments: isAssigned ? attachedDocs.filter(doc => !!doc.fileDataUrl).map(doc => ({ fileName: doc.name, fileUrl: doc.fileDataUrl!, documentType: doc.category })) : undefined,
      });

      handleClose();
      if (newDevice?.id) {
        navigateToDevice(newDevice.id);
      }
    } catch (error: unknown) {
      setFormError(getErrorMessage(error, 'Nepodařilo se přidat zařízení. Zkontrolujte údaje a zkuste to znovu.'));
    } finally { submitLock.current = false; setIsSubmitting(false); }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={modalRef}
        role="dialog" aria-label="Přidat zařízení"
        aria-modal="true"
        className="workspace-drawer device-workspace device-create-dialog"
      >
        {/* Header */}
        <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
              <HardDrive className="w-4 h-4" />
            </div>
            <h3 className="text-base font-semibold text-ink tracking-tight min-w-0">
              Přidat nové zařízení
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form noValidate onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {formError && !errorField && <p id="device-form-error" role="alert" className="px-5 pt-2 text-xs text-danger">{formError}</p>}
          <div className="dialog-body device-create-body flex-1 overflow-y-auto space-y-2 text-xs min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* Název a typ zařízení */}
          <div>
            <label htmlFor="add-device-name" className="block font-semibold text-ink-secondary mb-1">
              Název zařízení *
            </label>
            <input
              id="add-device-name"
              data-initial-focus
              type="text"
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              name="name" aria-invalid={Boolean(validation.errors.name || errorFor('name'))} aria-describedby={describedBy('name')} value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full py-1.5 px-3 bg-surface border border-field-border rounded focus:ring-1 focus:ring-primary font-medium text-ink"
            />
            {(validation.errors.name || errorFor('name')) && (
              <p id="device-name-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('name') || validation.errors.name}</p>
            )}
          </div>

          <div>
            <DeviceTypeSelect showManagement={false} id="device-type-input" ariaInvalid={Boolean(errorFor('type'))} ariaDescribedBy={describedBy('type')} value={type} onChange={value => { setType(value); confirmClose.markDirty(); }} />
            {errorFor('type') && (
              <p id="device-type-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('type')}</p>
            )}
          </div>




            {/* 5. Zákazník (chytrý vyhledávač / autocomplete) */}
            <div className="col-span-full">
              {canCreateRental ? (
                <fieldset className="mb-2">
                  <legend className="font-semibold text-ink-secondary mb-2">Kam zařízení zařadit?</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-lg border border-rule bg-surface-subtle p-1">
                    {([{ value: 'stock', label: 'Naskladnit na centrální sklad', icon: Warehouse }, { value: 'customer', label: 'Rovnou přiřadit zákazníkovi', icon: User }] as const).map(option => (
                      <button key={option.value} type="button" aria-pressed={assignmentMode === option.value}
                        onClick={() => { setAssignmentMode(option.value); if (option.value === 'stock') handleClearCustomer(); confirmClose.markDirty(); }}
                        className={`flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium ${assignmentMode === option.value ? 'bg-primary-soft text-primary-ink shadow-sm' : 'text-ink-secondary hover:bg-surface-hover'}`}>
                        <option.icon className="w-4 h-4 shrink-0" />{option.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              {canCreateRental && assignmentMode === 'customer' && <>
              <label htmlFor="add-device-customer" className="block font-semibold text-ink-secondary mb-1">Zákazník *</label>
              {/* Kontejner pole pro vyhledání zákazníka jako relative s refem pro outside click */}
              <div className="relative" ref={customerDropdownRef} data-no-dirty>
                <Search className="w-4 h-4 text-ink-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="add-device-customer" data-no-dirty {...customerOptions.inputProps}
                  aria-invalid={Boolean(errorFor('customer'))}
                  aria-describedby={describedBy('customer')}
                  required={assignmentMode === 'customer'}
                  value={customerSearchInput}
                  onChange={(e) => { customerOptions.clear(); handleCustomerInputChange(e.target.value); }}
                  onFocus={() => { customerOptions.clear(); setIsCustomerDropdownOpen(true); }}
                  onClick={() => setIsCustomerDropdownOpen(true)}
                  placeholder="Začněte psát jméno nebo telefon zákazníka..."
                  className={`w-full py-2 pl-9 pr-9 bg-surface border rounded focus:ring-1 focus:ring-primary font-medium text-xs transition-colors ${
                    customerId
                      ? 'border-success-border bg-success-soft/15 text-ink font-semibold'
                      : 'border-field-border text-ink'
                  }`}
                />
                {(customerSearchInput || customerId) && (
                  <button
                    type="button"
                    onClick={handleClearCustomer}
                    aria-label="Zrušit výběr zákazníka"
                    title="Zrušit výběr zákazníka"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-secondary hover:text-ink-secondary hover:bg-surface-raised rounded-full transition-colors"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}

                {/* Našeptávač ve vrstvě nad scrollovatelným tělem i patičkou modálu */}
                {isCustomerDropdownOpen && (
                  <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef}>
                    <div id="add-device-customer-options" role="listbox" aria-label="Zákazníci" className="divide-y divide-rule">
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
                                ? 'bg-success-soft text-success font-semibold'
                                : 'text-ink-secondary hover:bg-surface-subtle'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <User className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-success' : 'text-ink-secondary'}`} />
                              <span className="truncate">{c.name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {formattedPhone && (
                                <span className="text-xs text-muted tabular-nums">
                                  ({formattedPhone})
                                </span>
                              )}
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-success shrink-0" />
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
              {errorFor('customer') && (
                <p id="device-customer-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('customer')}</p>
              )}

              </>}

              {(!canCreateRental || assignmentMode === 'stock') && (
                <div className="text-xs text-ink-secondary mt-2 bg-surface-subtle px-3 py-2 rounded border border-rule flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-muted shrink-0" />
                  <p>Zařízení bude uloženo do centrálního skladu.</p>
                </div>
              )}
            </div>

            {/* Smluvní a platební parametry - pouze pokud je vybrán zákazník */}
            {canCreateRental && customerId && (
              <>
                <div className="col-span-full flex items-center justify-between gap-2 rounded-md border border-rule bg-surface-subtle px-3 py-2">
                  <span className="text-xs font-medium text-muted">VS zákazníka</span>
                  <span className="text-xs font-semibold text-ink tabular-nums">{selectedCustomerVs || 'Není vyplněn'}</span>
                </div>

                {/* Měsíční nájem (Kč) */}
                <div>
                  <label htmlFor="add-device-monthly-rent" className="block font-semibold text-ink-secondary mb-1">
                    Měsíční nájem bez DPH (Kč) *
                  </label>
                  <input
                    id="add-device-monthly-rent"
                    placeholder="Částka v Kč"
                    type="number"
                    required
                    min="0"
                    step="1"
                    name="monthlyPrice" aria-invalid={Boolean(validation.errors.monthlyPrice || errorFor('monthlyPrice'))} aria-describedby={describedBy('monthlyPrice')} value={monthlyRent}
                    onChange={handleMonthlyRentChange}

                    className="w-full py-1.5 px-3 bg-surface border border-field-border rounded focus:ring-1 focus:ring-primary tabular-nums font-bold text-ink"
                  />
                  {(validation.errors.monthlyPrice || errorFor('monthlyPrice')) && (
                    <p id="device-monthlyPrice-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('monthlyPrice') || validation.errors.monthlyPrice}</p>
                  )}
                </div>

                {/* Den splatnosti v měsíci */}
                <div>
                  <label htmlFor="add-device-due-day" className="block font-semibold text-ink-secondary mb-1">
                    Den splatnosti v měsíci (1–28) *
                  </label>
                  <div className="flex rounded border border-field-border bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden">
                    <input
                      id="add-device-due-day"
                      type="number"
                      required
                      min="1"
                      max="28"
                      step="1"
                      value={dueDay}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="flex-1 py-1.5 px-3 bg-transparent border-0 focus:outline-hidden tabular-nums font-bold text-ink min-w-0"
                    />
                    <span className="inline-flex items-center px-3 bg-surface-raised border-l border-rule text-ink-secondary text-xs font-medium select-none">
                      . den
                    </span>
                  </div>
                </div>

                {/* Datum začátku pronájmu */}
                <div>
                  <label htmlFor="add-device-start-date" className="block font-semibold text-ink-secondary mb-1">
                    Datum začátku pronájmu *
                  </label>
                  <CzechDateInput
                    id="add-device-start-date"
                    aria-invalid={Boolean(errorFor('startDate'))}
                    aria-describedby={describedBy('startDate', 'add-device-start-date-hint')}
                    required
                    value={startDate}
                    onChange={value=>{setStartDate(value);setAllowBackfill(false);}}
                  />
                  <p id="add-device-start-date-hint" className="text-xs text-ink-secondary mt-1">Zpětné datum vytvoří předpisy od začátku pronájmu; vzniklé dluhy mohou být po splatnosti.</p>
                  {errorFor('startDate') && (
                    <p id="device-startDate-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('startDate')}</p>
                  )}
                  {mayBackfill && startDate && monthsBetween(startDate, todayInPrague()) > 12 && (
                    <label className="flex items-center gap-2 mt-2 text-warning font-medium">
                      <input type="checkbox" checked={allowBackfill} onChange={event=>setAllowBackfill(event.target.checked)}/>
                      Potvrzuji zpětné doúčtování při začátku starším než 12 měsíců
                    </label>
                  )}
                </div>

                {/* Konec pronájmu */}
                <div>
                  <label htmlFor="add-device-end-date" className="block font-semibold text-ink-secondary mb-1">
                    Konec pronájmu
                  </label>
                  <CzechDateInput
                    id="add-device-end-date"
                    aria-invalid={Boolean(errorFor('endDate'))}
                    aria-describedby={describedBy('endDate', 'add-device-end-date-hint')}
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="DD. MM. RRRR"
                  />
                  <p id="add-device-end-date-hint" className="text-xs text-muted mt-1">
                    Nevyplněno = na dobu neurčitou
                  </p>
                  {errorFor('endDate') && (
                    <p id="device-endDate-error" role="alert" className="mt-1 text-xs text-danger">{errorFor('endDate')}</p>
                  )}
                </div>

                <div className="col-span-full space-y-3">
                  <FirstMonthBillingOptions startDate={startDate} mode={firstMonthMode} onChange={setFirstMonthMode} />
                  <RentalStartBillingPreview preview={billingPreview} />
                </div>

                {/* 1. Místo instalace */}
                <div className="col-span-full">
                  <label htmlFor="add-device-location" className="block font-semibold text-ink-secondary mb-1">
                    Místo instalace
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-ink-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="add-device-location"
                      type="text"
                      name="installationAddress"
                      autoComplete="street-address"
                      placeholder="Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno..."
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full py-2 pl-9 pr-3 bg-surface border border-field-border rounded focus:ring-1 focus:ring-primary text-ink text-xs"
                    />
                  </div>
                </div>

                {/* 2. Nahrání předávacího protokolu */}
                <div className="col-span-full">
                  <div className="block font-semibold text-ink-secondary mb-1 flex items-center justify-between">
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
                </>
              )}
            </div>
          </div>

          {canCreateRental && customerId && <RentalStartBillingPreview preview={billingPreview} footer />}
          <div className="dialog-actions   border-t border-rule bg-surface flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={confirmClose}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit" disabled={isSubmitting || (assignmentMode === 'customer' && !customerId)} aria-busy={isSubmitting}
              className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary rounded-md hover:bg-primary-hover transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
            >
              {customerId ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Box className="w-3.5 h-3.5" />
              )}
              <span>{isSubmitting ? 'Ukládám…' : assignmentMode === 'customer' ? 'Uložit a aktivovat pronájem' : 'Uložit na sklad'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
