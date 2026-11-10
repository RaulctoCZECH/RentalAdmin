import { DeviceTypeSelect } from '../common/DeviceTypeSelect';
import { todayInPrague } from '../../../server/src/shared/dates';
import { normalizeSearch } from '../../utils/search';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { formatFileSize, formatPhone, wholeCrownsError } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  HardDrive,
  RefreshCw,
  CheckCircle2,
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
  const { customers, devices, addDevice, navigateToDevice } = useApp();
  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, () => { resetForm(); onClose(); }, isOpen);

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

  const [monthlyRent, setMonthlyRent] = useState<number | string>(7500);
  const [dueDay, setDueDay] = useState<number | string>(15);
  const [startDate, setStartDate] = useState(todayInPrague);
  const [endDate, setEndDate] = useState('');
  const [firstMonthMode, setFirstMonthMode] = useState<'prorated' | 'full' | 'free'>('prorated');
  const [allowBackfill, setAllowBackfill] = useState(false);
  const [location, setLocation] = useState('');
  const [vs, setVs] = useState('');
  const [isExistingVs, setIsExistingVs] = useState(false);
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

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
  useOnClickOutside(modalRef, confirmClose, isOpen, [customerMenuRef]);
  useOnEscape(() => {

    setIsCustomerDropdownOpen(false);
  }, isCustomerDropdownOpen);
  useOnEscape(confirmClose, isOpen && !isCustomerDropdownOpen);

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

    // Automatické předvyplnění uloženou adresou zákazníka
    const custAddr = getCustomerAddress(cust);
    setLocation(custAddr);

    // Check if customer already has any device with an assigned VS
    const existingDev = devices.find((d) => d.customerId === cust.id && d.vs);
    if (cust.variableSymbol || existingDev?.vs) {
      setVs(cust.variableSymbol || existingDev!.vs);
      setIsExistingVs(true);
    } else {
      setVs(generateContractVs(cust.id));
      setIsExistingVs(false);
    }
  };

  const handleClearCustomer = () => {
    confirmClose.markDirty();
    setCustomerId('');
    setCustomerSearchInput('');
    setVs('');
    setLocation('');
    setAttachedDocs([]);
    setUploadError(null);
    setIsExistingVs(false);
    setIsCustomerDropdownOpen(false);
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerSearchInput(val);
    setIsCustomerDropdownOpen(true);
    if (!val.trim()) {
      setCustomerId('');
      setVs('');
      setLocation('');
      setAttachedDocs([]);
      setUploadError(null);
      setIsExistingVs(false);
    } else if (customerId) {
      const currentCust = customers.find((c) => c.id === customerId);
      if (currentCust && normalizeSearch(currentCust.name) !== val.toLowerCase().trim()) {
        setCustomerId('');
        setVs('');
        setLocation('');
        setAttachedDocs([]);
        setUploadError(null);
        setIsExistingVs(false);
      }
    }
  };

  const handleCustomerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (isCustomerDropdownOpen && filteredCustomers.length > 0) {
        e.preventDefault();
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

  const resetForm = () => {
    setAssignmentMode('stock');
    setName('');
    setCode('');
    setType('');

    setSerialNumber('');
    setCustomerId('');
    setCustomerSearchInput('');
    setMonthlyRent(7500);
    setFirstMonthMode('prorated');setAllowBackfill(false);
    setDueDay(15);
    setStartDate(todayInPrague());
    setEndDate('');
    setVs('');
    setIsExistingVs(false);
    setLocation('');
    setDocCategory('handover_protocol');
    setAttachedDocs([]);
    setUploadError(null);
  };

  const handleClose = () => {
    resetForm();
    confirmClose.markClean();
    onClose();
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLock.current) return;
    setFormError(null);

    if (!name.trim()) {
      setFormError('Zadejte název zařízení.');
      return;
    }

    if (!type.trim()) {
      setFormError('Vyberte typ zařízení.');
      return;
    }

    if (assignmentMode === 'customer' && !customerId) {
      setFormError('Vyberte zákazníka pro přímé přiřazení zařízení.');
      return;
    }

    const isAssignedPreview = Boolean(customerId && customerId.trim() !== '');
    if (isAssignedPreview) {
      const rentError = wholeCrownsError(String(monthlyRent));
      if (monthlyRent === '' || rentError) {
        setFormError(rentError || 'Zadejte měsíční nájem v celých korunách.');
        return;
      }
      if (!startDate) {
        setFormError('Zadejte datum začátku pronájmu.');
        return;
      }
    }

    const finalType = type.trim();

    const isAssigned = Boolean(customerId && customerId.trim() !== '');
    // Devices in stock have NO VS. Rented devices receive the customer's VS.
    const finalVs = isAssigned ? (vs || generateContractVs(customerId)) : '';

    const firstProtocol = attachedDocs[0]
      ? {
          id: attachedDocs[0].id,
          fileName: attachedDocs[0].name,
          fileSize: typeof attachedDocs[0].size === 'string' ? attachedDocs[0].size : undefined,
          uploadedAt: new Date().toISOString().slice(0, 10),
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
        dueDay: isAssigned ? Math.min(28, Math.max(1, Number(dueDay) || 15)) : undefined,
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
    } catch {
      // Notifikaci chyby zajišťuje aplikační vrstva.
    } finally { submitLock.current = false; setIsSubmitting(false); }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        ref={modalRef}
        role="dialog" aria-label="Přidat zařízení"
        aria-modal="true"
        className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-3xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20">
              <HardDrive className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přidat nové zařízení
              </h3>
              <p className="text-xs text-muted">
                Zaevidování techniky na sklad nebo přímo k zákazníkovi
              </p>
            </div>
          </div>
          <button
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form noValidate onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {formError && <p role="alert" className="px-5 pt-2 text-xs text-danger">{formError}</p>}
          {Object.values(validation.errors).filter(Boolean).map((message, index) => <p key={index} role="alert" className="px-5 pt-2 text-xs text-danger">{message}</p>)}
          <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Název a typ zařízení */}
          <div>
            <label htmlFor="add-device-name" className="block font-semibold text-ink-secondary mb-1">
              Název zařízení *
            </label>
            <input
              id="add-device-name"
              type="text"
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              name="name" aria-invalid={!!validation.errors.name || formError === 'Zadejte název zařízení.'} value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full py-1.5 px-3 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary font-medium text-ink"
            />
          </div>

            <DeviceTypeSelect showManagement={false} id="device-type-input" value={type} onChange={value => { setType(value); confirmClose.markDirty(); }} />




            {/* 5. Zákazník (chytrý vyhledávač / autocomplete) */}
            <div className="col-span-full">
              <fieldset className="mb-4">
                <legend className="font-semibold text-ink-secondary mb-2">Kam zařízení zařadit?</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-lg border border-rule bg-surface-subtle p-1">
                  {([{ value: 'stock', label: 'Naskladnit na centrální sklad', icon: Warehouse }, { value: 'customer', label: 'Rovnou přiřadit zákazníkovi', icon: User }] as const).map(option => (
                    <button key={option.value} type="button" aria-pressed={assignmentMode === option.value}
                      onClick={() => { setAssignmentMode(option.value); if (option.value === 'stock') handleClearCustomer(); confirmClose.markDirty(); }}
                      className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-medium transition-colors ${assignmentMode === option.value ? 'bg-primary-soft text-primary-ink shadow-sm' : 'text-ink-secondary hover:bg-surface-hover'}`}>
                      <option.icon className="w-4 h-4 shrink-0" />{option.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              {assignmentMode === 'customer' && <>
              <label htmlFor="add-device-customer" className="block font-semibold text-ink-secondary mb-1">Zákazník *</label>
              {/* Kontejner pole pro vyhledání zákazníka jako relative s refem pro outside click */}
              <div className="relative" ref={customerDropdownRef} data-no-dirty>
                <Search className="w-4 h-4 text-ink-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="add-device-customer"
                  required={assignmentMode === 'customer'}
                  value={customerSearchInput}
                  onChange={(e) => handleCustomerInputChange(e.target.value)}
                  onFocus={() => setIsCustomerDropdownOpen(true)}
                  onClick={() => setIsCustomerDropdownOpen(true)}
                  onKeyDown={handleCustomerKeyDown}
                  placeholder="Začněte psát jméno nebo telefon zákazníka..."
                  className={`w-full py-2 pl-9 pr-9 bg-surface border rounded focus:ring-1 focus:ring-primary font-medium text-xs transition-colors ${
                    customerId
                      ? 'border-success-border bg-success-soft/15 text-ink font-semibold'
                      : 'border-rule-strong text-ink'
                  }`}
                />
                {(customerSearchInput || customerId) && (
                  <button
                    type="button"
                    onClick={handleClearCustomer}
                    title="Zrušit výběr zákazníka"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-secondary hover:text-ink-secondary hover:bg-surface-raised rounded-full transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Našeptávač ve vrstvě nad scrollovatelným tělem i patičkou modálu */}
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

              </>}

              {assignmentMode === 'stock' ? (
                <div className="text-xs text-ink-secondary mt-2 bg-surface-subtle p-2.5 rounded border border-rule flex items-start gap-2">
                  <Warehouse className="w-4 h-4 text-muted shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-ink font-semibold">Naskladnění:</strong> Zařízení bude uloženo do centrálního skladu. Nemá žádný variabilní symbol ani běžící měsíční nájem. Variabilní symbol se přiřadí až při podpisu pronájmu se zákazníkem.
                  </p>
                </div>
              ) : customerId ? (
                <p className="text-xs text-success mt-1.5 flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                  <span>Zařízení bude přímo aktivováno a přiřazeno vybranému zákazníkovi.</span>
                </p>
              ) : null}
            </div>

            {/* Smluvní a platební parametry - pouze pokud je vybrán zákazník */}
            {customerId && (
              <>
                <div className="col-span-full">
                  <label htmlFor="add-first-month" className="block font-semibold mb-1">Účtování prvního měsíce</label>
                  {startDate && !startDate.endsWith('-01') ? (
                    <select id="add-first-month" value={firstMonthMode} onChange={event=>setFirstMonthMode(event.target.value as typeof firstMonthMode)} className="w-full border border-rule-strong rounded p-2 text-xs">
                      <option value="prorated">Poměrná část</option>
                      <option value="full">Celý první měsíc</option>
                      <option value="free">První měsíc zdarma</option>
                    </select>
                  ) : (
                    <div id="add-first-month" className="w-full border border-rule bg-surface-subtle rounded p-2 text-xs text-ink-secondary">
                      Pronájem začíná 1. den v měsíci: první měsíc se účtuje v plné výši.
                    </div>
                  )}
                  <p className="text-xs text-ink-secondary mt-1">Zpětné datum vytvoří předpisy od začátku pronájmu; vzniklé dluhy mohou být po splatnosti.</p>
                  <label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={allowBackfill} onChange={event=>setAllowBackfill(event.target.checked)}/>Potvrzuji zpětné doúčtování při začátku starším než 12 měsíců</label>
                </div>
                {/* Variabilní symbol pro platby - zobrazen VÝHRADNĚ při přiřazení zákazníkovi */}
                <div className="col-span-full p-3.5 bg-surface-subtle border border-rule rounded-lg space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="add-device-vs" className="block font-semibold text-ink text-xs">
                      Variabilní symbol smlouvy (VS) *
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateVsClick}
                      className="text-xs text-primary-ink hover:text-primary font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Vygenerovat nový číselný VS</span>
                    </button>
                  </div>

                  {isExistingVs ? (
                    <div className="flex items-center gap-1.5 text-xs text-ink-secondary bg-surface border border-rule px-2.5 py-1.5 rounded-md">
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                      <span>
                        Automaticky použit stávající VS zákazníka: <strong className="text-ink tabular-nums">{vs}</strong> (zákazník hradí všechny pronájmy pod jedním VS).
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs text-success bg-success-soft/50 border border-success-border px-2.5 py-1.5 rounded-md">
                      <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                      <span>
                        Vygenerován nový unikátní číselný VS
                      </span>
                    </div>
                  )}

                  <input
                    id="add-device-vs"
                    type="text"
                    required
                    maxLength={10}
                    placeholder="Např. 1012708244"
                    value={vs}
                    onChange={(e) => {
                      setVs(e.target.value.replace(/\D/g, ''));
                      setIsExistingVs(false);
                    }}
                    className="w-full py-2 px-3 bg-surface border border-rule-strong rounded-md focus:ring-1 focus:ring-primary focus:border-primary tabular-nums font-bold text-sm text-ink"
                  />
                </div>

                {/* Měsíční nájem (Kč) */}
                <div>
                  <label htmlFor="add-device-monthly-rent" className="block font-semibold text-ink-secondary mb-1">
                    Měsíční nájem bez DPH (Kč) *
                  </label>
                  <input
                    id="add-device-monthly-rent"
                    type="number"
                    required
                    min="0"
                    step="1"
                    name="monthlyPrice" aria-invalid={!!validation.errors.monthlyPrice} value={monthlyRent}
                    onChange={handleMonthlyRentChange}

                    className="w-full py-1.5 px-3 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary tabular-nums font-bold text-ink"
                  />
                </div>

                {/* Den splatnosti v měsíci */}
                <div>
                  <label htmlFor="add-device-due-day" className="block font-semibold text-ink-secondary mb-1">
                    Den splatnosti v měsíci (1–28) *
                  </label>
                  <div className="flex rounded border border-rule-strong bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden">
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
                    required
                    value={startDate}
                    onChange={value=>{setStartDate(value);setAllowBackfill(false);if(value.endsWith('-01'))setFirstMonthMode('full');}}
                  />
                </div>

                {/* Konec pronájmu (nepovinné) */}
                <div>
                  <label htmlFor="add-device-end-date" className="block font-semibold text-ink-secondary mb-1">
                    Konec pronájmu <span className="text-ink-secondary font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
                    id="add-device-end-date"
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY"
                  />
                  <p className="text-xs text-muted mt-1">
                    Nevyplněno = na dobu neurčitou
                  </p>
                </div>

                {/* 1. Místo instalace / umístění zařízení */}
                <div className="col-span-full">
                  <label htmlFor="add-device-location" className="block font-semibold text-ink-secondary mb-1">
                    Místo instalace / umístění zařízení <span className="text-ink-secondary font-normal">(nepovinné)</span>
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
                      className="w-full py-2 pl-9 pr-3 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary text-ink text-xs"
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
                </>
              )}
            </div>
          </div>

          <div className="dialog-actions   border-t border-rule bg-surface-subtle flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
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
              <span>{assignmentMode === 'customer' ? 'Uložit a aktivovat pronájem' : 'Uložit na sklad'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
