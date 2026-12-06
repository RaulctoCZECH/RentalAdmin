import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, MapPin, Search, User, UserCheck, X } from 'lucide-react';
import { todayInPrague, monthsBetween } from '../../../server/src/shared/dates';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { useCan } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { useComboboxOptions } from '../../hooks/useComboboxOptions';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { Customer, Device, DocumentType, HandoverProtocol } from '../../types';
import { getErrorMessage } from '../../utils/errors';
import { czechCount, formatFileSize, formatPhone, wholeCrownsError } from '../../utils/formatters';
import { matchesSearch, normalizeSearch } from '../../utils/search';
import { CzechDateInput } from '../common/CzechDateInput';
import { AttachedDocument, FileDropzone } from '../common/FileDropzone';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { Button } from '../ui/Button';
import { SelectField } from '../ui/SelectField';
import { FirstMonthBillingOptions, getRentalStartPreview, RentalStartBillingPreview } from './RentalStartBillingPreview';
import './modal-workspace.css';

export type RentalAssignmentDrawerProps =
  | {
      mode: 'from-device';
      device: Device;
      isOpen: boolean;
      onClose: () => void;
      onSuccess?: () => void;
    }
  | {
      mode: 'from-customer';
      customer: Customer;
      isOpen: boolean;
      onClose: () => void;
      onSuccess?: () => void;
    };

export const RentalAssignmentDrawer: React.FC<RentalAssignmentDrawerProps> = (props) => {
  const { isOpen, onClose, onSuccess } = props;
  const isFromDevice = props.mode === 'from-device';
  const deviceProp = props.mode === 'from-device' ? props.device : null;
  const customerProp = props.mode === 'from-customer' ? props.customer : null;

  const { customers, devices, assignDeviceToCustomer, formatCurrency, settings } = useApp();
  const mayBackfill = useCan()('rentals.finance');
  const defaultDueDay = Math.min(28, Math.max(1, settings.defaultDueDays || 15));

  const validation = useBlurValidation({
    name: equipmentSchema.shape.name,
    monthlyPrice: equipmentSchema.shape.monthlyPrice,
  });

  const modalRef = useRef<HTMLDivElement>(null);
  const submitLock = useRef(false);
  const initializedKeyRef = useRef<string | null>(null);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const confirmClose = useDirtyForm(
    modalRef,
    () => {
      if (!submitLock.current) onClose();
    },
    isOpen,
  );
  const requestClose = () => {
    if (!submitLock.current) void confirmClose();
  };

  // From-device state (picking customer)
  const [customerId, setCustomerId] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  // From-customer state (picking stock device)
  const [deviceQuery, setDeviceQuery] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState('');

  // Shared rental terms
  const [startDate, setStartDate] = useState(todayInPrague());
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>('');
  const [dueDay, setDueDay] = useState<number | string>(defaultDueDay);
  const [location, setLocation] = useState('');
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');

  // Documents
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Validation / submission feedback
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useOnClickOutside(
    customerDropdownRef,
    () => setIsCustomerDropdownOpen(false),
    isOpen && isFromDevice && isCustomerDropdownOpen,
    [customerMenuRef],
  );
  useOnClickOutside(modalRef, requestClose, isOpen, isFromDevice ? [customerMenuRef] : []);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isOpen && isFromDevice && isCustomerDropdownOpen);
  useOnEscape(requestClose, isOpen && (!isFromDevice || !isCustomerDropdownOpen));

  const targetKey = isFromDevice ? `device:${deviceProp!.id}` : `customer:${customerProp!.id}`;

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }
    if (initializedKeyRef.current === targetKey) return;
    initializedKeyRef.current = targetKey;

    setCustomerId('');
    setCustomerSearchInput('');
    setIsCustomerDropdownOpen(false);
    setDeviceQuery('');
    setSelectedDeviceId('');
    setStartDate(todayInPrague());
    setConfirmBackfill(false);
    setEndDate('');
    setMonthlyRent('');
    setDueDay(
      deviceProp?.dueDay ? Math.min(28, Math.max(1, deviceProp.dueDay)) : defaultDueDay,
    );
    setLocation(deviceProp?.location || '');
    setFirstMonthMode('prorated');
    setAttachedDocs([]);
    setUploadError(null);
    setDocCategory('handover_protocol');
    setSubmitError(null);
    setFieldErrors({});
  }, [isOpen, targetKey, deviceProp, defaultDueDay]);

  // Stock devices for from-customer mode
  const stockDevices = useMemo(
    () =>
      devices.filter(
        (d) => d.status === 'available' || d.status === 'Skladem' || d.status === 'in_stock',
      ),
    [devices],
  );
  const matchingDevices = useMemo(
    () =>
      stockDevices.filter((d) =>
        matchesSearch(deviceQuery, d.name, d.code, d.serialNumber, d.type),
      ),
    [stockDevices, deviceQuery],
  );
  const hasVisibleSelectedDevice = Boolean(
    selectedDeviceId && matchingDevices.some((d) => d.id === selectedDeviceId),
  );
  const selectedStockDevice = devices.find((d) => d.id === selectedDeviceId);

  // Customer list for from-device mode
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
      const matchName = normalizeSearch(c.name || '').includes(q);
      const phone = c.phone || '';
      const matchPhone =
        phone.toLowerCase().includes(q) || phone.replace(/\s+/g, '').includes(cleanQ);
      return matchName || matchPhone;
    });
  }, [customers, customerSearchInput, customerId]);

  const activeCustomer = isFromDevice
    ? customers.find((c) => c.id === customerId)
    : customerProp!;
  const effectiveCustomerVs = activeCustomer?.variableSymbol || '';

  const getCustomerAddress = (cust: Customer): string => {
    if (cust.address && cust.address.trim()) return cust.address.trim();
    const parts = [cust.street, cust.city, cust.zip].filter((p): p is string =>
      Boolean(p && p.trim()),
    );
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
    setFieldErrors((prev) => {
      if (!prev.customerId) return prev;
      const next = { ...prev };
      delete next.customerId;
      return next;
    });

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

  const customerOptions = useComboboxOptions(
    'assign-device-customer-options',
    isCustomerDropdownOpen,
    setIsCustomerDropdownOpen,
    filteredCustomers,
    handleSelectCustomer,
    customerMenuRef,
  );

  const handleDeviceChange = (devId: string) => {
    if (devId !== selectedDeviceId) confirmClose.markDirty();
    setSelectedDeviceId(devId);
    const dev = devices.find((d) => d.id === devId);
    if (dev) {
      setMonthlyRent(dev.monthlyRent ?? '');
      setDueDay(
        dev.dueDay !== undefined ? Math.min(28, Math.max(1, dev.dueDay)) : defaultDueDay,
      );
    }
  };

  const handleDeviceQueryChange = (val: string) => {
    setDeviceQuery(val);
    if (selectedDeviceId) {
      const stillVisible = stockDevices.some(
        (d) =>
          d.id === selectedDeviceId &&
          matchesSearch(val, d.name, d.code, d.serialNumber, d.type),
      );
      if (!stillVisible) {
        setSelectedDeviceId('');
      }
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
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc)),
    );
  };

  const isProratedNeeded = useMemo(() => {
    if (!startDate) return false;
    const parts = startDate.split('-').map(Number);
    return parts[2] > 1;
  }, [startDate]);

  const billingPreview = getRentalStartPreview(
    startDate,
    endDate,
    monthlyRent,
    dueDay,
    firstMonthMode,
  );
  const monthsBack = startDate ? monthsBetween(startDate, todayInPrague()) : 0;
  const needsBackfillConfirmation = monthsBack > 12;

  const idPrefix = isFromDevice ? 'assign-device' : 'assign-to-cust';
  const ariaLabel = isFromDevice
    ? 'Přiřazení zařízení zákazníkovi'
    : 'Přiřadit zařízení ze skladu';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    if (!isFromDevice && !selectedDeviceId) return;

    setSubmitError(null);
    setFieldErrors({});

    const errors: Record<string, string> = {};
    if (isFromDevice) {
      const amountCheck = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
      if (monthlyRent === '') {
        errors.monthlyPrice = 'Zadejte měsíční nájem v celých korunách.';
      } else if (!amountCheck.success) {
        errors.monthlyPrice = amountCheck.error.issues[0].message;
      }
      if (!customerId) {
        errors.customerId = 'Vyberte zákazníka ze seznamu.';
      }
    } else {
      const rentError = wholeCrownsError(String(monthlyRent));
      if (monthlyRent === '' || rentError) {
        errors.monthlyPrice = rentError || 'Zadejte měsíční nájem v celých korunách.';
      }
    }

    if (!/^\d+$/.test(String(dueDay)) || Number(dueDay) < 1 || Number(dueDay) > 28) {
      errors.billingDayInMonth = 'Zadejte celý den splatnosti od 1 do 28.';
    }
    if (!startDate) {
      errors.startDate = 'Datum začátku je povinné.';
    }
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
      if (!isFromDevice) {
        setSubmitError(
          errors.monthlyPrice || errors.startDate || errors.endDate || 'Zkontrolujte zadání.',
        );
      }
      return;
    }

    const protocols: HandoverProtocol[] = attachedDocs.map((doc) => ({
      id: doc.id,
      fileName: doc.name,
      fileSize: typeof doc.size === 'string' ? doc.size : undefined,
      uploadedAt: todayInPrague(),
      fileType: doc.name.endsWith('.pdf')
        ? 'pdf'
        : doc.name.endsWith('.docx') || doc.name.endsWith('.doc')
          ? 'docx'
          : 'image',
      fileDataUrl: doc.fileDataUrl,
      category: doc.category,
    }));

    const cleanLocation = location && location.trim() !== '' ? location.trim() : undefined;
    const cleanEndDate = endDate && endDate.trim() !== '' ? endDate.trim() : undefined;

    const targetDeviceId = isFromDevice ? deviceProp!.id : selectedDeviceId;
    const targetCustomerId = isFromDevice ? customerId : customerProp!.id;

    submitLock.current = true;
    setIsSubmitting(true);
    try {
      await assignDeviceToCustomer(targetDeviceId, {
        customerId: targetCustomerId,
        startDate: startDate || todayInPrague(),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Number(dueDay),
        vs: effectiveCustomerVs,
        location: cleanLocation,
        protocol: protocols[0],
        protocols,
        firstMonthMode: isProratedNeeded ? firstMonthMode : 'full',
        allowBackfill: needsBackfillConfirmation ? confirmBackfill : undefined,
      });

      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch (error: unknown) {
      if (
        error &&
        typeof error === 'object' &&
        'fieldErrors' in error &&
        error.fieldErrors &&
        typeof error.fieldErrors === 'object' &&
        Object.keys(error.fieldErrors as Record<string, string>).length > 0
      ) {
        setFieldErrors(error.fieldErrors as Record<string, string>);
      }
      setSubmitError(getErrorMessage(error));
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const locationPlaceholder = activeCustomer
    ? (() => {
        const parts = [activeCustomer.street, activeCustomer.city].filter(Boolean);
        if (parts.length > 0) return `např. ${parts.join(', ')}`;
        if (activeCustomer.address && activeCustomer.address.trim()) {
          return `např. ${activeCustomer.address.trim()}`;
        }
        return 'Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno…';
      })()
    : 'Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno…';

  const vsVisible = isFromDevice ? Boolean(customerId) : stockDevices.length > 0;
  const noStock = !isFromDevice && stockDevices.length === 0;
  const isRentInvalid = Boolean(fieldErrors.monthlyPrice || validation.errors.monthlyPrice);

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={modalRef}
        role="dialog"
        aria-label={ariaLabel}
        aria-modal="true"
        className="workspace-drawer"
      >
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink tracking-tight">
                Přiřazení zařízení zákazníkovi
              </h2>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                {isFromDevice ? (
                  <>
                    {deviceProp!.name} ({deviceProp!.type})
                  </>
                ) : (
                  <>
                    Nájemce:{' '}
                    <strong className="text-ink font-medium">{customerProp!.name}</strong>
                    {customerProp!.email ? ` (${customerProp!.email})` : ''}
                  </>
                )}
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

        <form
          aria-busy={isSubmitting} noValidate
          onBlurCapture={isFromDevice ? validation.onBlur : undefined}
          onChangeCapture={isFromDevice ? validation.onChange : undefined}
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
        >
          <fieldset disabled={isSubmitting} className="min-w-0 border-0 dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
            {noStock ? (
              <div className="p-4 text-center space-y-2 bg-warning-soft/50 border border-warning-border rounded-panel text-warning">
                <AlertCircle className="w-7 h-7 text-warning mx-auto" aria-hidden="true" />
                <div className="font-semibold text-sm text-ink">
                  V centrálním skladu není žádné volné zařízení
                </div>
                <p className="text-xs text-ink-secondary max-w-md mx-auto">
                  Žádné zařízení momentálně není skladem. Pro přiřazení nejprve vytvořte nové
                  zařízení v sekci Zařízení.
                </p>
              </div>
            ) : (
              <>
                {isFromDevice ? (
                  <div>
                    <label
                      htmlFor="assign-device-customer"
                      className="block font-semibold text-ink-secondary mb-1.5"
                    >
                      Výběr zákazníka (Nájemce) <span className="text-danger">*</span>
                    </label>

                    <div className="relative" ref={customerDropdownRef}>
                      <Search
                        className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="assign-device-customer"
                        data-initial-focus="true"
                        data-no-dirty
                        {...customerOptions.inputProps}
                        aria-invalid={Boolean(fieldErrors.customerId)}
                        aria-describedby={
                          fieldErrors.customerId ? 'assign-device-customer-error' : undefined
                        }
                        type="text"
                        value={customerSearchInput ?? ''}
                        onChange={(e) => {
                          customerOptions.clear();
                          handleCustomerInputChange(e.target.value);
                        }}
                        onClick={() => setIsCustomerDropdownOpen(true)}
                        placeholder="Začněte psát jméno nebo telefon zákazníka…"
                        className={`w-full py-2 pl-9 pr-9 bg-surface border rounded-control font-medium text-xs transition-colors ${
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
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink hover:bg-surface-raised rounded-full transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}

                      <FloatingDropdown open={isCustomerDropdownOpen} anchorRef={customerDropdownRef} menuRef={customerMenuRef}>
                        {() => (
                          <div
                            id="assign-device-customer-options"
                            role="listbox"
                            aria-label="Zákazníci"
                            className="divide-y divide-rule"
                          >
                            {filteredCustomers.map((c, index) => {
                              const isSelected = c.id === customerId;
                              const formattedPhone = formatPhone(c.phone);

                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  id={customerOptions.optionId(index)}
                                  role="option"
                                  aria-selected={isSelected}
                                  tabIndex={-1}
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => handleSelectCustomer(c)}
                                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                    customerOptions.active === index
                                      ? 'bg-primary-soft text-primary-ink font-semibold'
                                      : isSelected
                                        ? 'bg-primary-soft/60 text-primary-ink font-semibold'
                                        : 'text-ink-secondary hover:bg-surface-subtle'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <User
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isSelected ? 'text-primary-ink' : 'text-ink-secondary'
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate">{c.name}</span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {formattedPhone && (
                                      <span className="text-xs text-muted tabular-nums">
                                        ({formattedPhone})
                                      </span>
                                    )}
                                    {isSelected && (
                                      <Check
                                        className="w-3.5 h-3.5 text-primary-ink shrink-0"
                                        aria-hidden="true"
                                      />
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
                        )}
                      </FloatingDropdown>
                    </div>

                    {fieldErrors.customerId && (
                      <p id="assign-device-customer-error" className="text-danger mt-1" role="alert">
                        {fieldErrors.customerId}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="assign-to-cust-device-select"
                      className="block text-ink-secondary font-semibold mb-1.5"
                    >
                      Výběr volného zařízení ze skladu <span className="text-danger">*</span>
                    </label>
                    <input
                      id="assign-to-cust-device-query"
                      data-initial-focus="true"
                      data-no-dirty
                      aria-label="Hledat zařízení ve skladu"
                      placeholder="Název, kód nebo sériové číslo"
                      value={deviceQuery}
                      onChange={(e) => handleDeviceQueryChange(e.target.value)}
                      className="w-full px-3 py-2 mb-2 bg-surface border border-field-border rounded-control text-ink text-xs"
                    />
                    <SelectField
                      id="assign-to-cust-device-select"
                      required
                      value={hasVisibleSelectedDevice ? selectedDeviceId : ''}
                      onChange={(e) => handleDeviceChange(e.target.value)}
                      className="w-full px-3 py-2 bg-surface border border-field-border rounded-control text-ink text-xs font-semibold cursor-pointer"
                    >
                      <option value="">Vyberte zařízení ze skladu</option>
                      {matchingDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({formatCurrency(d.monthlyRent)})
                        </option>
                      ))}
                    </SelectField>
                    {matchingDevices.length === 0 && (
                      <p role="status" className="mt-1 text-xs text-muted">
                        Hledání neodpovídá žádné zařízení ze skladu.
                      </p>
                    )}
                    {selectedStockDevice && selectedStockDevice.location && (
                      <p className="mt-1 text-xs text-muted">
                        Původní umístění: {selectedStockDevice.location}
                      </p>
                    )}
                  </div>
                )}

                {vsVisible && (
                  <div className="p-3.5 bg-surface-subtle border border-rule rounded-panel space-y-1">
                    <p className="font-semibold text-ink text-xs">VS zákazníka</p>
                    <p className="text-sm font-semibold text-ink tabular-nums">
                      {effectiveCustomerVs || 'Zákazník zatím nemá variabilní symbol'}
                    </p>
                    <p className="text-xs text-ink-secondary leading-snug">
                      Společný pro všechny pronájmy zákazníka. Změna je na kartě zákazníka.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor={`${idPrefix}-monthly-rent`}
                      className="block font-semibold text-ink-secondary mb-1"
                    >
                      Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id={`${idPrefix}-monthly-rent`}
                        name="monthlyPrice"
                        aria-invalid={isRentInvalid}
                        aria-describedby={
                          isRentInvalid ? `${idPrefix}-monthly-rent-error` : undefined
                        }
                        type="text" inputMode="numeric"
                        required
                        value={monthlyRent ?? ''}
                        onChange={event => setMonthlyRent(event.target.value)}
                        className={`w-full py-2 pl-3 pr-8 bg-surface border ${
                          fieldErrors.monthlyPrice ? 'border-danger-border' : 'border-field-border'
                        } rounded-control tabular-nums font-semibold text-ink text-xs`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-secondary font-medium select-none text-xs">
                        Kč
                      </span>
                    </div>
                    {(fieldErrors.monthlyPrice || validation.errors.monthlyPrice) && (
                      <div id={`${idPrefix}-monthly-rent-error`} className="text-danger text-xs mt-1">
                        {fieldErrors.monthlyPrice || validation.errors.monthlyPrice}
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`${idPrefix}-due-day`}
                      className="block font-semibold text-ink-secondary mb-1"
                    >
                      Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
                    </label>
                    <div
                      className={`flex rounded-control border ${
                        fieldErrors.billingDayInMonth ? 'border-danger-border' : 'border-field-border'
                      } bg-surface focus-within:border-primary overflow-hidden`}
                    >
                      <input
                        id={`${idPrefix}-due-day`}
                        aria-invalid={Boolean(fieldErrors.billingDayInMonth)}
                        aria-describedby={
                          fieldErrors.billingDayInMonth ? `${idPrefix}-due-day-error` : undefined
                        }
                        type="text" inputMode="numeric"
                        required
                        value={dueDay ?? ''}
                        onChange={event => setDueDay(event.target.value)}
                        className="flex-1 py-2 px-3 bg-transparent border-0 focus:outline-hidden tabular-nums font-semibold text-ink min-w-0 text-xs"
                      />
                      <span className="inline-flex items-center px-3 bg-surface-subtle border-l border-rule text-ink-secondary text-xs font-medium select-none">
                        . den
                      </span>
                    </div>
                    {fieldErrors.billingDayInMonth && (
                      <div id={`${idPrefix}-due-day-error`} className="text-danger text-xs mt-1">
                        {fieldErrors.billingDayInMonth}
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`${idPrefix}-start-date`}
                      className="block font-semibold text-ink-secondary mb-1"
                    >
                      Datum začátku pronájmu <span className="text-danger">*</span>
                    </label>
                    <CzechDateInput
                      id={`${idPrefix}-start-date`}
                      aria-invalid={Boolean(fieldErrors.startDate)}
                      aria-describedby={
                        fieldErrors.startDate ? `${idPrefix}-start-date-server-error` : undefined
                      }
                      required
                      value={startDate ?? ''}
                      onChange={(value) => {
                        if (value !== startDate) setConfirmBackfill(false);
                        setStartDate(value);
                      }}
                      className={fieldErrors.startDate ? 'border-danger-border ring-danger-border' : ''}
                    />
                    {fieldErrors.startDate && (
                      <div
                        id={`${idPrefix}-start-date-server-error`}
                        className="text-danger text-xs mt-1"
                      >
                        {fieldErrors.startDate}
                      </div>
                    )}
                    {monthsBack > 1 && (
                      <div
                        role="status"
                        className="mt-1.5 p-2.5 bg-warning-soft/60 border border-warning-border rounded-control text-xs text-warning"
                      >
                        Začátek je o {monthsBack} měsíců v minulosti: vznikne asi {monthsBack + 1}{' '}
                        předpisů po {formatCurrency(Number(monthlyRent) || 0)} (celkem asi{' '}
                        {formatCurrency((Number(monthlyRent) || 0) * (monthsBack + 1))}), podle režimu
                        prvního měsíce a data konce. Starší předpisy mohou být ihned po splatnosti.
                        {mayBackfill && needsBackfillConfirmation && (
                          <label className="mt-1.5 flex items-start gap-1.5 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={confirmBackfill}
                              onChange={(e) => setConfirmBackfill(e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>Ano, chci zpětně doúčtovat {monthsBack + 1} měsíců.</span>
                          </label>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`${idPrefix}-end-date`}
                      className="block font-semibold text-ink-secondary mb-1"
                    >
                      Konec pronájmu
                    </label>
                    <CzechDateInput
                      id={`${idPrefix}-end-date`}
                      aria-invalid={Boolean(fieldErrors.endDate)}
                      aria-describedby={
                        fieldErrors.endDate ? `${idPrefix}-end-date-server-error` : undefined
                      }
                      value={endDate ?? ''}
                      onChange={setEndDate}
                      placeholder="DD. MM. RRRR"
                      className={fieldErrors.endDate ? 'border-danger-border ring-danger-border' : ''}
                    />
                    {fieldErrors.endDate ? (
                      <div
                        id={`${idPrefix}-end-date-server-error`}
                        className="text-danger text-xs mt-1"
                      >
                        {fieldErrors.endDate}
                      </div>
                    ) : (
                      <p className="text-xs text-muted mt-1">Nevyplněno: na dobu neurčitou</p>
                    )}
                  </div>

                  <div className="col-span-full">
                    <label
                      htmlFor={`${idPrefix}-location`}
                      className="block font-semibold text-ink-secondary mb-1"
                    >
                      Místo instalace
                    </label>
                    <div className="relative">
                      <MapPin
                        className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id={`${idPrefix}-location`}
                        type="text"
                        name="installationAddress"
                        autoComplete="street-address"
                        placeholder={locationPlaceholder}
                        value={location ?? ''}
                        onChange={(e) => setLocation(e.target.value)}
                        className="w-full py-2 pl-9 pr-3 bg-surface border border-field-border rounded-control text-ink text-xs"
                      />
                    </div>
                  </div>
                </div>

                <FirstMonthBillingOptions
                  startDate={startDate}
                  mode={firstMonthMode}
                  onChange={setFirstMonthMode}
                />
                {billingPreview && <RentalStartBillingPreview preview={billingPreview} />}

                <div>
                  <div className="font-semibold text-ink-secondary mb-1.5 flex items-center justify-between">
                    <span>Předávací protokol / Dokumenty (PDF, foto)</span>
                    {attachedDocs.length > 0 && (
                      <span className="text-xs text-success font-medium flex items-center gap-1">
                        <Check className="w-3 h-3" aria-hidden="true" /> Připraveno{' '}
                        {czechCount(attachedDocs.length, 'dokument', 'dokumenty', 'dokumentů')}
                      </span>
                    )}
                  </div>

                  <FileDropzone
                    variant="compact"
                    files={attachedDocs}
                    disabled={isSubmitting}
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
          </fieldset>

          {submitError && (
            <p
              id={`${idPrefix}-error`}
              role="alert"
              className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border"
            >
              {submitError}
            </p>
          )}
          {!noStock && <RentalStartBillingPreview preview={billingPreview} footer />}
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between shrink-0 gap-3">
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
              loadingText="Ukládám…"
              disabled={noStock || (!isFromDevice && !hasVisibleSelectedDevice)}
            >
              <Check className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              {isFromDevice ? 'Uložit a aktivovat pronájem' : 'Aktivovat pronájem a přiřadit'}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
