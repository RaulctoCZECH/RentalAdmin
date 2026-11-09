import { todayInPrague } from '../../../server/src/shared/dates';
import { normalizeSearch } from '../../utils/search';
import { FloatingDropdown } from '../common/FloatingDropdown';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { formatFileSize, formatPhone } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Plus,
  HardDrive,
  RefreshCw,
  CheckCircle2,
  ChevronDown,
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
  const { customers, devices, deviceTypes, addDeviceType, removeDeviceType, addDevice, navigateToDevice, addToast } = useApp();
  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, () => { resetForm(); onClose(); }, isOpen);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<string>(deviceTypes[0] || 'Multifunkční tiskárna');
  const [typeInput, setTypeInput] = useState<string>(deviceTypes[0] || 'Multifunkční tiskárna');
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement>(null);
  const typeMenuRef = useRef<HTMLDivElement>(null);

  const [serialNumber, setSerialNumber] = useState('');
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

  useOnClickOutside(typeDropdownRef, () => setIsTypeDropdownOpen(false), isTypeDropdownOpen, [typeMenuRef]);
  useOnClickOutside(customerDropdownRef, () => setIsCustomerDropdownOpen(false), isCustomerDropdownOpen, [customerMenuRef]);
  useOnClickOutside(modalRef, confirmClose, isOpen, [customerMenuRef, typeMenuRef]);
  useOnEscape(() => {
    setIsTypeDropdownOpen(false);
    setIsCustomerDropdownOpen(false);
  }, isTypeDropdownOpen || isCustomerDropdownOpen);
  useOnEscape(confirmClose, isOpen && !isTypeDropdownOpen && !isCustomerDropdownOpen);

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

  // Filtered device types based on typed search
  const filteredTypes = useMemo(() => {
    if (!typeInput.trim()) return deviceTypes;
    const q = typeInput.toLowerCase().trim();
    return deviceTypes.filter((t) => t.toLowerCase().includes(q));
  }, [deviceTypes, typeInput]);

  // Is typed input a new custom type?
  const isCustomType = useMemo(() => {
    const trimmed = typeInput.trim();
    if (!trimmed) return false;
    return !deviceTypes.some((t) => t.toLowerCase() === trimmed.toLowerCase());
  }, [deviceTypes, typeInput]);

  const handleSelectType = (selectedType: string) => {
    setType(selectedType);
    setTypeInput(selectedType);
    setIsTypeDropdownOpen(false);
  };

  const handleCreateCustomType = (newTypeName: string) => {
    const trimmed = newTypeName.trim();
    if (!trimmed) return;
    addDeviceType(trimmed);
    setType(trimmed);
    setTypeInput(trimmed);
    setIsTypeDropdownOpen(false);
  };

  const handleTypeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    const amountCheck = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
    if (!amountCheck.success) { addToast(amountCheck.error.issues[0].message, 'error'); return; }
      if (isCustomType && typeInput.trim()) {
        handleCreateCustomType(typeInput.trim());
      } else if (filteredTypes.length > 0) {
        handleSelectType(filteredTypes[0]);
      } else if (typeInput.trim()) {
        handleCreateCustomType(typeInput.trim());
      }
    } else if (e.key === 'Escape' && isTypeDropdownOpen) {
      e.stopPropagation();
      setIsTypeDropdownOpen(false);
    }
  };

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
    setName('');
    setCode('');
    setType(deviceTypes[0] || 'Multifunkční tiskárna');
    setTypeInput(deviceTypes[0] || 'Multifunkční tiskárna');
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
    if (!name.trim() || submitLock.current) return;

    const trimmedTypeInput = typeInput.trim();
    const finalType = trimmedTypeInput || type || 'Ostatní zařízení';
    if (trimmedTypeInput && isCustomType) {
      addDeviceType(trimmedTypeInput);
    }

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
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        startDate: isAssigned ? startDate : new Date().toISOString().slice(0, 10),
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
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
          <div className="flex items-center gap-2">
            <HardDrive className="w-3.5 h-3.5 text-primary-ink" />
            <div>
              <h3 className="text-sm font-semibold text-ink">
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
            className="p-2 rounded-lg text-muted hover:text-ink-secondary hover:bg-surface-hover/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {Object.values(validation.errors).filter(Boolean).map((message, index) => <p key={index} role="alert" className="px-4 pt-2 text-xs text-danger">{message}</p>)}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 text-xs min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Název a typ zařízení */}
          <div>
            <label className="block font-semibold text-ink-secondary mb-1">
              Název zařízení *
            </label>
            <input
              type="text"
              required
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              name="name" aria-invalid={!!validation.errors.name} value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full py-1.5 px-3 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary font-medium text-ink"
            />
          </div>

            {/* 2. Typ zařízení (Dynamický výběr / Creatable Select) */}
            <div className="relative" ref={typeDropdownRef}>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-ink-secondary">
                  Typ zařízení *
                </label>
              </div>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="Vyberte nebo zadejte vlastní typ..."
                  value={typeInput}
                  onChange={(e) => {
                    setTypeInput(e.target.value);
                    setType(e.target.value);
                    if (!isTypeDropdownOpen) setIsTypeDropdownOpen(true);
                  }}
                  onFocus={() => setIsTypeDropdownOpen(true)}
                  onClick={() => setIsTypeDropdownOpen(true)}
                  onKeyDown={handleTypeKeyDown}
                  className="w-full py-1.5 pl-3 pr-8 bg-surface border border-rule-strong rounded focus:ring-1 focus:ring-primary font-medium text-ink"
                />
                <button
                  type="button"
                  onClick={() => setIsTypeDropdownOpen((prev) => !prev)}
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-secondary hover:text-ink-secondary p-1 transition-colors"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTypeDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* Rozbalovací menu */}
              {isTypeDropdownOpen && (
                <FloatingDropdown anchorRef={typeDropdownRef} menuRef={typeMenuRef} className="bg-surface shadow-lg ring-1 ring-black/5 rounded-md">
                  <div className="divide-y divide-rule scrollbar-thin scrollbar-thumb-slate-300 hover:scrollbar-thumb-slate-400">
                    {filteredTypes.map((t) => {
                      const isSelected = t.toLowerCase() === type.toLowerCase();
                      const isUsed = devices.some(d => d.type?.toLowerCase() === t.toLowerCase());
                      return (
                        <div key={t} className={`group flex items-center justify-between w-full text-left transition-colors ${
                          isSelected ? 'bg-primary-soft text-primary-ink' : 'text-ink-secondary hover:bg-surface-subtle'
                        }`}>
                          <button
                            type="button"
                            onClick={() => handleSelectType(t)}
                            className="flex-1 px-3 py-2 text-xs flex items-center gap-2"
                          >
                            <span className={isSelected ? 'font-semibold' : ''}>{t}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-primary-ink shrink-0" />}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isUsed) {
                                addToast('Kategorii nelze smazat, protože ji využívá existující zařízení.', 'error');
                                return;
                              }
                              removeDeviceType(t);
                              if (isSelected) {
                                setType('');
                                setTypeInput('');
                              }
                            }}
                            className={`p-2 opacity-0 group-hover:opacity-100 transition-colors focus:opacity-100 ${isUsed ? 'text-ink-secondary cursor-not-allowed' : 'text-ink-secondary hover:text-danger'}`}
                            title={isUsed ? 'Kategorii nelze smazat, protože ji využívá existující zařízení.' : 'Odebrat typ'}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    {filteredTypes.length === 0 && !isCustomType && (
                      <div className="px-3 py-1.5 text-xs text-ink-secondary text-center">
                        Žádný odpovídající typ nenalezen
                      </div>
                    )}
                  </div>

                  {/* Možnost dynamického vytvoření nového typu pokud hodnota není v seznamu */}
                  {isCustomType && typeInput.trim() && (
                    <button
                      type="button"
                      onClick={() => handleCreateCustomType(typeInput.trim())}
                      className="w-full text-left px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-soft/80 flex items-center gap-2 border-t border-rule bg-primary-soft/70 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                      <span>
                        Vytvořit typ: <strong className="text-primary-ink font-bold">{typeInput.trim()}</strong>
                      </span>
                    </button>
                  )}
                  {/* Pevná volba pro přidání typu - když uživatel nehledá konkrétní, jen klikne */}
                  {(!isCustomType || !typeInput.trim()) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        // Focus the input to let them type
                        const inputEl = document.getElementById('device-type-input');
                        if (inputEl) {
                          inputEl.focus();
                          // Clear the current search to show an empty field ready for new type
                          if (!type) {
                            setTypeInput('');
                          }
                        }
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-primary-ink hover:bg-surface-subtle flex items-center gap-2 border-t border-rule transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Vytvořit novou kategorii…</span>
                    </button>
                  )}
                </FloatingDropdown>
              )}
            </div>



            {/* 5. Zákazník (chytrý vyhledávač / autocomplete) */}
            <div className="col-span-full">
              <label className="block font-semibold text-ink-secondary mb-1 flex items-center justify-between">
                <span>Přiřazení zákazníkovi <span className="text-ink-secondary font-normal">(nepovinné)</span></span>
                {!customerId ? (
                  <span className="text-xs font-semibold text-primary-ink bg-primary-soft px-2 py-0.5 rounded border border-primary">
                    Akce: Naskladnění do skladu
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-success bg-success-soft px-2 py-0.5 rounded border border-success-border">
                    Akce: Přímý pronájem
                  </span>
                )}
              </label>

              {/* Kontejner pole pro vyhledání zákazníka jako relative s refem pro outside click */}
              <div className="relative" ref={customerDropdownRef} data-no-dirty>
                <Search className="w-4 h-4 text-ink-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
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
                    title="Zrušit výběr (ponechat na sklad)"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-secondary hover:text-ink-secondary hover:bg-surface-raised rounded-full transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Našeptávač ve vrstvě nad scrollovatelným tělem i patičkou modálu */}
                {isCustomerDropdownOpen && (
                  <FloatingDropdown anchorRef={customerDropdownRef} menuRef={customerMenuRef} className="bg-surface border border-rule rounded-lg shadow-popover">
                    <div className="divide-y divide-rule">
                      {/* Možnost naskladnění do skladu */}
                      <button
                        type="button"
                        onClick={handleClearCustomer}
                        className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors ${
                          !customerId ? 'bg-primary-soft text-primary-ink font-medium' : 'text-ink-secondary hover:bg-surface-subtle'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Warehouse className="w-3.5 h-3.5 text-muted shrink-0" />
                          <span>— Naskladnit do skladu (zařízení bude volné bez VS) —</span>
                        </div>
                        {!customerId && <Check className="w-3.5 h-3.5 text-primary-ink shrink-0" />}
                      </button>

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

              {!customerId ? (
                <div className="text-xs text-ink-secondary mt-2 bg-surface-subtle p-2.5 rounded border border-rule flex items-start gap-2">
                  <Warehouse className="w-4 h-4 text-muted shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-ink font-semibold">Naskladnění:</strong> Zařízení bude uloženo do centrálního skladu. Nemá žádný variabilní symbol ani běžící měsíční nájem. Variabilní symbol se přiřadí až při podpisu pronájmu se zákazníkem.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-success mt-1.5 flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                  <span>Zařízení bude přímo aktivováno a přiřazeno vybranému zákazníkovi.</span>
                </p>
              )}
            </div>

            {/* Smluvní a platební parametry - pouze pokud je vybrán zákazník */}
            {customerId && (
              <>
                <div className="col-span-full"><label htmlFor="add-first-month" className="block font-semibold mb-1">Účtování prvního měsíce</label><select id="add-first-month" value={firstMonthMode} onChange={event=>setFirstMonthMode(event.target.value as typeof firstMonthMode)} className="w-full border border-rule-strong rounded p-2 text-xs"><option value="prorated">Poměrná část</option><option value="full">Celý první měsíc</option><option value="free">První měsíc zdarma</option></select><p className="text-xs text-ink-secondary mt-1">Zpětné datum vytvoří předpisy od začátku pronájmu; vzniklé dluhy mohou být po splatnosti.</p><label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={allowBackfill} onChange={event=>setAllowBackfill(event.target.checked)}/>Potvrzuji zpětné doúčtování při začátku starším než 12 měsíců</label></div>
                {/* Variabilní symbol pro platby - zobrazen VÝHRADNĚ při přiřazení zákazníkovi */}
                <div className="col-span-full p-3 bg-primary-soft/70 border border-primary rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block font-semibold text-ink text-xs">
                      Variabilní symbol smlouvy (VS) *
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateVsClick}
                      className="text-xs text-primary-ink hover:text-primary-ink font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Vygenerovat nový číselný VS</span>
                    </button>
                  </div>

                  {isExistingVs ? (
                    <div className="flex items-center gap-1.5 text-xs text-primary-ink bg-primary-soft/60 px-2.5 py-1.5 rounded">
                      <CheckCircle2 className="w-4 h-4 text-primary-ink shrink-0" />
                      <span>
                        Automaticky použit stávající VS zákazníka: <strong>{vs}</strong> (zákazník hradí všechny pronájmy pod jedním VS).
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs text-success bg-success-soft/60 px-2.5 py-1.5 rounded">
                      <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                      <span>
                        Vygenerován nový unikátní číselný VS
                      </span>
                    </div>
                  )}

                  <input
                    type="text"
                    required
                    maxLength={10}
                    placeholder="Např. 1012708244"
                    value={vs}
                    onChange={(e) => {
                      setVs(e.target.value.replace(/\D/g, ''));
                      setIsExistingVs(false);
                    }}
                    className="w-full py-2 px-3 bg-surface border border-primary rounded focus:ring-2 focus:ring-primary tabular-nums font-bold text-sm text-primary-ink"
                  />
                </div>

                {/* Měsíční nájem (Kč) */}
                <div>
                  <label className="block font-semibold text-ink-secondary mb-1">
                    Měsíční nájem bez DPH (Kč) *
                  </label>
                  <input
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
                  <label className="block font-semibold text-ink-secondary mb-1">
                    Den splatnosti v měsíci (1–28) *
                  </label>
                  <div className="flex rounded border border-rule-strong bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden">
                    <input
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
                  <label className="block font-semibold text-ink-secondary mb-1">
                    Datum začátku pronájmu *
                  </label>
                  <CzechDateInput
                    required
                    value={startDate}
                    onChange={value=>{setStartDate(value);setAllowBackfill(false);}}
                  />
                </div>

                {/* Konec pronájmu (nepovinné) */}
                <div>
                  <label className="block font-semibold text-ink-secondary mb-1">
                    Konec pronájmu <span className="text-ink-secondary font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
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
                  <label className="block font-semibold text-ink-secondary mb-1">
                    Místo instalace / umístění zařízení <span className="text-ink-secondary font-normal">(nepovinné)</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-ink-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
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
                  <label className="block font-semibold text-ink-secondary mb-1 flex items-center justify-between">
                    <span>
                      Předávací protokol / Dokumenty (PDF, foto)
                    </span>
                    {attachedDocs.length > 0 && (
                      <span className="text-xs text-success font-medium flex items-center gap-1">
                        <Check className="w-3 h-3" /> Připraveno {attachedDocs.length} {attachedDocs.length === 1 ? 'dokument' : attachedDocs.length < 5 ? 'dokumenty' : 'dokumentů'}
                      </span>
                    )}
                  </label>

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

          <div className="px-3 py-2 border-t border-rule bg-surface-subtle flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit" disabled={isSubmitting} aria-busy={isSubmitting}
              className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-primary rounded hover:bg-primary-hover transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
            >
              {customerId ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Box className="w-3.5 h-3.5" />
              )}
              <span>{customerId ? 'Uložit a aktivovat pronájem' : 'Uložit na sklad'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
