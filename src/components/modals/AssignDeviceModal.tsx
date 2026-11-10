import './modal-workspace.css';
import { normalizeSearch } from '../../utils/search';
import { todayInPrague, monthsBetween } from '../../../server/src/shared/dates';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { formatFileSize, formatPhone } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  UserCheck,
  HardDrive,
  CheckCircle2,
  Search,
  Check,
  RefreshCw,
  MapPin,
  User,
  Calculator,
  Info,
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
  const { addToast, customers, devices, assignDeviceToCustomer, formatCurrency } = useApp();

  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerMenuRef = useRef<HTMLDivElement>(null);

  const [customerId, setCustomerId] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  const [startDate, setStartDate] = useState(todayInPrague());
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>('');
  const [dueDay, setDueDay] = useState<number | string>(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
  const [vs, setVs] = useState('');
  const [isExistingVs, setIsExistingVs] = useState(false);
  const [useCustomerVs, setUseCustomerVs] = useState(true);
  const [location, setLocation] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');

  const isProratedNeeded = useMemo(() => {
    if (!startDate) return false;
    const parts = startDate.split('-').map(Number);
    return parts[2] > 1;
  }, [startDate]);

  const previewFirstInvoice = useMemo(() => {
    if (!isProratedNeeded) return null;
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const totalDays = new Date(sy, sm, 0).getDate();
    const remainingDays = totalDays - sd + 1;
    const rent = parseFloat(String(monthlyRent)) || 0;
    const dDay = Number(dueDay) || 15;
    const pad = (n: number) => String(n).padStart(2, '0');

    if (firstMonthMode === 'free') {
      const nextMonth = sm === 12 ? 1 : sm + 1;
      const nextYear = sm === 12 ? sy + 1 : sy;
      const calcDueDay = Math.min(dDay, new Date(nextYear, nextMonth, 0).getDate());
      return {
        amount: rent,
        dueDate: `${pad(calcDueDay)}. ${pad(nextMonth)}. ${nextYear}`,
        isFree: true,
        isProrated: false,
      };
    } else if (firstMonthMode === 'full') {
      const calcDueDay = Math.max(sd, Math.min(dDay, totalDays));
      return {
        amount: rent,
        dueDate: `${pad(calcDueDay)}. ${pad(sm)}. ${sy}`,
        isFree: false,
        isProrated: false,
      };
    } else {
      const proratedAmount = Math.round(rent * remainingDays / totalDays);
      const calcDueDay = Math.max(sd, Math.min(dDay, totalDays));
      return {
        amount: proratedAmount,
        dueDate: `${pad(calcDueDay)}. ${pad(sm)}. ${sy}`,
        isFree: false,
        isProrated: true,
      };
    }
  }, [startDate, isProratedNeeded, firstMonthMode, monthlyRent, dueDay]);

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, confirmClose, isOpen, [customerMenuRef]);
  useOnEscape(() => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen);
  useOnEscape(confirmClose, isOpen && !isCustomerDropdownOpen);

  // Sync / reset form when modal opens or target device changes
  useEffect(() => {
    if (isOpen) {
      setCustomerId('');
      setCustomerSearchInput('');
      setIsCustomerDropdownOpen(false);
      setStartDate(todayInPrague());
      setConfirmBackfill(false);
      setEndDate('');
      setMonthlyRent('');
      setDueDay(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
      setVs('');
      setIsExistingVs(false);
      setUseCustomerVs(true);
      setLocation(device.location || '');
      setAttachedDocs([]);
      setUploadError(null);
      setDocCategory('handover_protocol');
    }
  }, [isOpen, device]);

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
      const matchName = normalizeSearch(c.name || "").includes(q);
      const phone = c.phone || '';
      const matchPhone = phone.toLowerCase().includes(q) || phone.replace(/\s+/g, '').includes(cleanQ);
      return matchName || matchPhone;
    });
  }, [customers, customerSearchInput, customerId]);

  const generateContractVs = (forCustId?: string) => {
    const targetCustId = forCustId !== undefined ? forCustId : customerId;
    const selectedCust = customers.find((c) => c.id === targetCustId);
    const existingVsSet = new Set(devices.map((d) => d.vs).filter(Boolean));

    for (let i = 0; i < 50; i++) {
      let candidate = '';
      const cleanIc = selectedCust?.ic?.replace(/\D/g, '');
      if (cleanIc && cleanIc.length >= 6) {
        const prefix = Math.floor(10 + Math.random() * 90);
        candidate = `${prefix}${cleanIc.slice(0, 6)}`;
      } else {
        candidate = `2026${Math.floor(1000 + Math.random() * 9000)}`;
      }
      if (!existingVsSet.has(candidate)) {
        return candidate;
      }
    }
    return `10${Math.floor(10000000 + Math.random() * 90000000)}`;
  };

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

    // Variabilní symbol zákazníka
    if (cust.variableSymbol) {
      setVs(cust.variableSymbol);
      setIsExistingVs(true);
      setUseCustomerVs(true);
      return;
    }

    const existingCustDevice = devices.find((d) => d.customerId === cust.id && d.vs);
    if (existingCustDevice && existingCustDevice.vs) {
      setVs(existingCustDevice.vs);
      setIsExistingVs(true);
      setUseCustomerVs(true);
    } else {
      setVs(generateContractVs(cust.id));
      setIsExistingVs(false);
      setUseCustomerVs(false);
    }
  };

  const handleClearCustomer = () => {
    setCustomerId('');
    setCustomerSearchInput('');
    setVs('');
    setLocation('');
    setIsExistingVs(false);
    setUseCustomerVs(true);
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerSearchInput(val);
    setIsCustomerDropdownOpen(true);
    if (!val.trim()) {
      setCustomerId('');
      setVs('');
      setIsExistingVs(false);
    }
  };

  const handleCustomerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (isCustomerDropdownOpen && filteredCustomers.length > 0) {
        e.preventDefault();
    const amountCheck = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
    if (!amountCheck.success) { addToast(amountCheck.error.issues[0].message, 'error'); return; }
        handleSelectCustomer(filteredCustomers[0]);
      }
    } else if (e.key === 'Escape' && isCustomerDropdownOpen) {
      e.stopPropagation();
      setIsCustomerDropdownOpen(false);
    }
  };

  const handleGenerateVsClick = () => {
    setVs(generateContractVs(customerId));
    setIsExistingVs(false);
    setUseCustomerVs(false);
  };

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
    setSubmitError(null);
    setFieldErrors({});
    
    const errors: Record<string, string> = {};
    if (!customerId) errors.customerId = 'Vyberte zákazníka ze seznamu.';
    if (!startDate) errors.startDate = 'Datum začátku je povinné.';
    if (endDate && startDate && endDate < startDate) {
      errors.endDate = 'Konec pronájmu musí být po začátku.';
    }
    
    if (needsBackfillConfirmation && !confirmBackfill) {
      errors.startDate = 'Zaškrtněte potvrzení zpětného doúčtování, nebo opravte datum začátku.';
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

    try {
      await assignDeviceToCustomer(device.id, {
        customerId,
        startDate: startDate || todayInPrague(),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        vs: vs ? vs.trim() : '',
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
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Přiřazení zařízení zákazníkovi" aria-modal="true" className="workspace-drawer bg-surface shadow-popover border-l border-rule flex flex-col overflow-hidden">
        {/* Header */}
        <div className="dialog-heading   border-b border-rule flex items-center justify-between shrink-0 bg-surface-subtle">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přiřazení zařízení zákazníkovi (Nový pronájem)
              </h3>
              <p className="text-xs text-muted tabular-nums">
                {device.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer min-w-[32px] min-h-[32px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form body */}
        <form onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {Object.values(validation.errors).filter(Boolean).map((message, index) => <p key={index} role="alert" className="px-5 pt-2.5 text-xs text-danger">{message}</p>)}
          <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
          {/* Device Summary Card */}
          <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-lg flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <HardDrive className="w-4 h-4 text-muted shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-ink text-sm block truncate">{device.name}</span>
                <div className="text-xs text-muted tabular-nums">
                  Typ: {device.type}
                </div>
              </div>
            </div>
            <span className="px-2 py-0.5 bg-surface-raised border border-rule text-ink-secondary rounded-md font-medium text-xs shrink-0">
              Skladové zařízení
            </span>
          </div>

          {/* 1. VÝBĚR ZÁKAZNÍKA (Combobox s našeptávačem) */}
          <div>
            <label htmlFor="assign-device-customer" className="block font-semibold text-ink-secondary mb-1.5 flex items-center justify-between">
              <span>
                Výběr zákazníka (Nájemce) <span className="text-danger">*</span>
              </span>
              <span className="text-xs font-medium text-ink-secondary bg-surface-subtle px-2 py-0.5 rounded border border-rule">
                Přímý pronájem
              </span>
            </label>

            <div className="relative" ref={customerDropdownRef}>
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="assign-device-customer"
                type="text"
                value={customerSearchInput ?? ''}
                onChange={(e) => handleCustomerInputChange(e.target.value)}
                onFocus={() => setIsCustomerDropdownOpen(true)}
                onClick={() => setIsCustomerDropdownOpen(true)}
                onKeyDown={handleCustomerKeyDown}
                placeholder="Začněte psát jméno nebo telefon zákazníka..."
                className={`w-full py-2 pl-9 pr-9 bg-surface border rounded-md focus:ring-1 focus:ring-primary font-medium text-xs transition-colors ${
                  customerId
                    ? 'border-primary bg-primary-soft/20 text-ink font-semibold'
                    : 'border-rule-strong text-ink'
                }`}
              />
              {(customerSearchInput || customerId) && (
                <button
                  type="button"
                  onClick={handleClearCustomer}
                  title="Vymazat výběr"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink hover:bg-surface-raised rounded-full transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {isCustomerDropdownOpen && (
                <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef} className="bg-surface border border-rule rounded-lg shadow-popover">
                  <div className="divide-y divide-rule">
                    {filteredCustomers.map((c) => {
                      const isSelected = c.id === customerId;
                      const formattedPhone = formatPhone(c.phone);

                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectCustomer(c)}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                            isSelected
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

            {customerId ? (
              <p className="text-xs text-success mt-1.5 flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                <span>Zařízení bude přímo aktivováno a přiřazeno vybranému zákazníkovi.</span>
              </p>
            ) : (
              <p className="text-xs text-muted mt-1">
                Vyberte zákazníka ze seznamu pro přiřazení pronájmu.
              </p>
            )}
          </div>

          {/* 2. VARIABILNÍ SYMBOL SMLOUVY (VS) */}
          {customerId && (
            <div className="p-3.5 bg-surface-subtle border border-rule rounded-lg space-y-2.5">
              <div className="flex items-center justify-between">
                <label htmlFor="assign-device-vs" className="block font-semibold text-ink text-xs">
                  Variabilní symbol smlouvy (VS) <span className="text-danger">*</span>
                </label>
                <button
                  type="button"
                  onClick={handleGenerateVsClick}
                  className="text-xs text-primary-ink hover:underline font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Vygenerovat nový číselný VS</span>
                </button>
              </div>

              <input
                id="assign-device-vs"
                type="text"
                required
                maxLength={10}
                placeholder="Např. 1012708244"
                value={vs ?? ''}
                onChange={(e) => {
                  setVs(e.target.value.replace(/\D/g, ''));
                  setIsExistingVs(false);
                }}
                className="w-full py-2 px-3 bg-surface border border-rule-strong rounded-md focus:ring-1 focus:ring-primary focus:border-primary tabular-nums font-semibold text-sm text-ink"
              />

              {isExistingVs && (
                <label className="flex items-start gap-2 text-xs text-ink-secondary bg-surface px-3 py-2 rounded-md border border-rule cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCustomerVs}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setUseCustomerVs(checked);
                      if (checked) {
                        const cust = customers.find((c) => c.id === customerId);
                        const existingCustDevice = devices.find((d) => d.customerId === customerId && d.vs);
                        setVs(cust?.variableSymbol || existingCustDevice?.vs || '');
                        setIsExistingVs(true);
                      } else {
                        setVs(generateContractVs(customerId));
                        setIsExistingVs(false);
                      }
                    }}
                    className="rounded text-primary-ink focus:ring-primary w-3.5 h-3.5 mt-0.5"
                  />
                  <span className="leading-snug">
                    Použít stávající VS zákazníka: <strong className="text-ink tabular-nums">{customers.find(c => c.id === customerId)?.variableSymbol || devices.find((d) => d.customerId === customerId && d.vs)?.vs}</strong> (zákazník hradí všechny pronájmy pod jedním VS).
                  </span>
                </label>
              )}
              {!isExistingVs && (
                <div className="flex items-center gap-1.5 text-xs text-ink-secondary">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                  <span>
                    Bude vygenerován nový unikátní číselný VS
                  </span>
                </div>
              )}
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
                  type="number"
                  required
                  min={0}
                  step="1"
                  value={monthlyRent ?? ''}
                  onChange={handleMonthlyRentChange}
                  className={`w-full py-2 pl-3 pr-8 bg-surface border ${fieldErrors.monthlyPrice ? 'border-danger-border' : 'border-rule-strong'} rounded-md focus:ring-1 focus:ring-primary tabular-nums font-semibold text-ink text-xs`}
                />
                <span className="absolute right-3 top-2 text-ink-secondary font-medium select-none text-xs">Kč</span>
              </div>
              {fieldErrors.monthlyPrice && <div className="text-danger text-xs mt-1">{fieldErrors.monthlyPrice}</div>}
            </div>

            {/* 1. řádek: Den splatnosti v měsíci (1–28) * */}
            <div>
              <label htmlFor="assign-device-due-day" className="block font-semibold text-ink-secondary mb-1">
                Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
              </label>
              <div className={`flex rounded-md border ${fieldErrors.billingDayInMonth ? 'border-danger-border' : 'border-rule-strong'} bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden`}>
                <input
                  id="assign-device-due-day"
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
              {fieldErrors.billingDayInMonth && <div className="text-danger text-xs mt-1">{fieldErrors.billingDayInMonth}</div>}
            </div>

            {/* 2. řádek: Datum začátku pronájmu * */}
            <div>
              <label htmlFor="assign-device-start-date" className="block font-semibold text-ink-secondary mb-1">
                Datum začátku pronájmu <span className="text-danger">*</span>
              </label>
              <CzechDateInput
                id="assign-device-start-date"
                required
                value={startDate ?? ''}
                onChange={(value) => { if (value !== startDate) setConfirmBackfill(false); setStartDate(value); }}
                className={fieldErrors.startDate ? 'border-danger-border ring-danger-border' : ''}
              />
              {fieldErrors.startDate && <div className="text-danger text-xs mt-1">{fieldErrors.startDate}</div>}
              {monthsBack > 1 && (
                <div role="status" className="mt-1.5 p-2.5 bg-warning-soft/60 border border-warning-border rounded-md text-xs text-warning">
                  Začátek je o {monthsBack} měsíců v minulosti: vznikne asi {monthsBack + 1} předpisů
                  po {formatCurrency(Number(monthlyRent) || 0)} (celkem asi {formatCurrency((Number(monthlyRent) || 0) * (monthsBack + 1))}), podle režimu prvního měsíce a data konce. Starší předpisy mohou být ihned po splatnosti.
                  {needsBackfillConfirmation && (
                    <label className="mt-1.5 flex items-start gap-1.5 font-semibold cursor-pointer">
                      <input type="checkbox" checked={confirmBackfill} onChange={(e) => setConfirmBackfill(e.target.checked)} className="mt-0.5" />
                      <span>Ano, chci zpětně doúčtovat {monthsBack + 1} měsíců.</span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* 2. řádek: Konec pronájmu (nepovinné) */}
            <div>
              <label htmlFor="assign-device-end-date" className="block font-semibold text-ink-secondary mb-1">
                Konec pronájmu <span className="text-muted font-normal">(nepovinné)</span>
              </label>
              <CzechDateInput
                id="assign-device-end-date"
                value={endDate ?? ''}
                onChange={setEndDate}
                placeholder="DD. MM. YYYY"
                className={fieldErrors.endDate ? 'border-danger-border ring-danger-border' : ''}
              />
              {fieldErrors.endDate ? (
                <div className="text-danger text-xs mt-1">{fieldErrors.endDate}</div>
              ) : (
                <p className="text-xs text-muted mt-1">
                  Nevyplněno = na dobu neurčitou
                </p>
              )}
            </div>

            {/* 3. řádek: Místo instalace / umístění zařízení (nepovinné) */}
            <div className="col-span-full">
              <label htmlFor="assign-device-location" className="block font-semibold text-ink-secondary mb-1">
                Místo instalace / umístění zařízení <span className="text-muted font-normal">(nepovinné)</span>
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
                  className="w-full py-2 pl-9 pr-3 bg-surface border border-rule-strong rounded-md focus:ring-1 focus:ring-primary text-ink text-xs"
                />
              </div>
            </div>
          </div>

          {/* Způsob účtování prvního (neúplného) měsíce */}
          {isProratedNeeded && (() => {
            const [sy, sm, sd] = (startDate || '').split('-').map(Number);
            const totalDays = new Date(sy, sm, 0).getDate();
            const remainingDays = totalDays - sd + 1;
            const parsedRent = Number(monthlyRent);

            return (
              <div className="border border-rule rounded-lg p-3.5 bg-surface-subtle space-y-2.5">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-primary-ink shrink-0" />
                  <span className="font-semibold text-ink text-xs">
                    Účtování prvního měsíce (pronájem začíná {sd}. den v měsíci)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {/* Poměrná část */}
                  <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                    firstMonthMode === 'prorated'
                      ? 'border-primary bg-primary-soft/50 shadow-2xs'
                      : 'border-rule bg-surface hover:border-rule-strong'
                  }`}>
                    <div>
                      <input
                        type="radio"
                        name="firstMonthMode"
                        value="prorated"
                        checked={firstMonthMode === 'prorated'}
                        onChange={() => setFirstMonthMode('prorated')}
                        className="sr-only"
                      />
                      <span className="block font-semibold text-ink leading-tight">
                        Poměrná část
                      </span>
                      <span className="block text-xs text-ink-secondary mt-1">
                        {remainingDays} z {totalDays} dní
                        {parsedRent > 0 && (
                          <span className="block font-semibold tabular-nums text-ink mt-1">
                            {(Math.round(parsedRent * remainingDays / totalDays)).toLocaleString('cs-CZ')} Kč
                          </span>
                        )}
                      </span>
                    </div>
                  </label>

                  {/* Celý první měsíc */}
                  <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                    firstMonthMode === 'full'
                      ? 'border-primary bg-primary-soft/50 shadow-2xs'
                      : 'border-rule bg-surface hover:border-rule-strong'
                  }`}>
                    <div>
                      <input
                        type="radio"
                        name="firstMonthMode"
                        value="full"
                        checked={firstMonthMode === 'full'}
                        onChange={() => setFirstMonthMode('full')}
                        className="sr-only"
                      />
                      <span className="block font-semibold text-ink leading-tight">
                        Celý první měsíc
                      </span>
                      <span className="block text-xs text-ink-secondary mt-1">
                        Plná měsíční částka
                        {parsedRent > 0 && (
                          <span className="block font-semibold tabular-nums text-ink mt-1">
                            {formatCurrency(parsedRent)}
                          </span>
                        )}
                      </span>
                    </div>
                  </label>

                  {/* První měsíc zdarma */}
                  <label className={`p-3 rounded-lg border cursor-pointer transition-colors flex flex-col justify-between has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                    firstMonthMode === 'free'
                      ? 'border-primary bg-primary-soft/50 shadow-2xs'
                      : 'border-rule bg-surface hover:border-rule-strong'
                  }`}>
                    <div>
                      <input
                        type="radio"
                        name="firstMonthMode"
                        value="free"
                        checked={firstMonthMode === 'free'}
                        onChange={() => setFirstMonthMode('free')}
                        className="sr-only"
                      />
                      <span className="block font-semibold text-ink leading-tight">
                        První měsíc zdarma
                      </span>
                      <span className="block text-xs text-ink-secondary mt-1">
                        Fakturace začíná až 1. dnem následujícího měsíce
                      </span>
                    </div>
                  </label>
                </div>

                {/* Náhled prvního předpisu */}
                {previewFirstInvoice && (
                  <div className="p-2.5 rounded-md border border-rule bg-surface text-xs text-ink-secondary flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 text-primary-ink shrink-0 mt-0.5" />
                    <div>
                      {previewFirstInvoice.isFree ? (
                        <span>
                          <strong className="text-ink">Žádný předpis</strong> pro {sm}/{sy}. První předpis (plný:{' '}
                          {parsedRent > 0 && <><strong className="text-ink tabular-nums">{formatCurrency(parsedRent)}</strong>, </>}
                          splatnost: <strong className="text-ink tabular-nums">{previewFirstInvoice.dueDate}</strong>) bude vystaven na {
                            sm === 12 ? 1 : sm + 1}/{sm === 12 ? sy + 1 : sy}.
                        </span>
                      ) : (
                        <span>
                          První předpis:{' '}
                          {parsedRent > 0 && <><strong className="text-ink tabular-nums">{formatCurrency(previewFirstInvoice.amount)}</strong>, </>}
                          splatnost: <strong className="text-ink tabular-nums">{previewFirstInvoice.dueDate}</strong>
                          {previewFirstInvoice.isProrated && (
                            <> ({remainingDays} z {totalDays} dní = {Math.round((remainingDays / totalDays) * 100)} %)</>
                          )}.
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 4. NAHRÁVÁNÍ DOKUMENTŮ A PROTOKOLŮ */}
          <div>
            <div className="block font-semibold text-ink-secondary mb-1.5 flex items-center justify-between">
              <span>
                Předávací protokol / Dokumenty (PDF, foto)
              </span>
              {attachedDocs.length > 0 && (
                <span className="text-xs text-success font-medium flex items-center gap-1">
                  <Check className="w-3 h-3" /> Připraveno {attachedDocs.length} {attachedDocs.length === 1 ? 'dokument' : attachedDocs.length < 5 ? 'dokumenty' : 'dokumentů'}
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
          <div className="payment-balance-strip tabular-nums">
            <div><span>Měsíční nájem</span><strong>{formatCurrency(Number(monthlyRent) || 0)}</strong></div>
            {isProratedNeeded && <div><span>První měsíc</span><strong>{firstMonthMode === 'free' ? 'Zdarma' : firstMonthMode === 'full' ? 'Celý měsíc' : 'Poměrná část'}</strong></div>}
          </div>
          <div className="dialog-actions   border-t border-rule bg-surface-subtle flex items-center justify-between shrink-0 gap-3">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            {submitError && (
              <span className="flex-1 text-xs text-danger font-medium">{submitError}</span>
            )}
            <button
              type="submit"
              disabled={!customerId}
              className="px-4 py-2 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:pointer-events-none rounded-md transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Uložit a aktivovat pronájem</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
