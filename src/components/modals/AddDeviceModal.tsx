import React, { useState, useRef, useEffect, useMemo } from 'react';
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
  FileUp,
  Paperclip,
} from 'lucide-react';
import { Customer, HandoverProtocol } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';

interface AddDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddDeviceModal: React.FC<AddDeviceModalProps> = ({ isOpen, onClose }) => {
  const { customers, devices, deviceTypes, addDeviceType, removeDeviceType, addDevice, navigateToDevice, addToast } = useApp();

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<string>(deviceTypes[0] || 'Multifunkční tiskárna');
  const [typeInput, setTypeInput] = useState<string>(deviceTypes[0] || 'Multifunkční tiskárna');
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement>(null);

  const [serialNumber, setSerialNumber] = useState('');
  const [customerId, setCustomerId] = useState(''); // Default: Skladem / unassigned
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  const [monthlyRent, setMonthlyRent] = useState<number | string>(7500);
  const [dueDay, setDueDay] = useState<number | string>(15);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [vs, setVs] = useState('');
  const [isExistingVs, setIsExistingVs] = useState(false);

  // Místo instalace / umístění
  const [location, setLocation] = useState('');

  // Předávací protokol / smlouva
  const [protocolFile, setProtocolFile] = useState<HandoverProtocol | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleMonthlyRentBlur = () => {
    if (monthlyRent === '' || isNaN(Number(monthlyRent)) || Number(monthlyRent) < 0) {
      setMonthlyRent(0);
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

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (typeDropdownRef.current && !typeDropdownRef.current.contains(e.target as Node)) {
        setIsTypeDropdownOpen(false);
      }
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Format phone helper for display
  const formatPhone = (phone?: string) => {
    if (!phone) return '';
    const p = phone.trim();
    if (p.startsWith('+')) return p;
    if (p.startsWith('420')) return `+${p}`;
    return `+420 ${p}`;
  };

  // Filtered customers based on search query (name or phone)
  const filteredCustomers = useMemo(() => {
    if (!customerSearchInput.trim()) return customers;
    const q = customerSearchInput.toLowerCase().trim();
    const cleanQ = q.replace(/\s+/g, '');

    // If input matches currently selected customer exactly, allow full list
    const currentCust = customers.find((c) => c.id === customerId);
    if (currentCust && currentCust.name.toLowerCase() === q) {
      return customers;
    }

    return customers.filter((c) => {
      const matchName = c.name?.toLowerCase().includes(q);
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
      if (isCustomType && typeInput.trim()) {
        handleCreateCustomType(typeInput.trim());
      } else if (filteredTypes.length > 0) {
        handleSelectType(filteredTypes[0]);
      } else if (typeInput.trim()) {
        handleCreateCustomType(typeInput.trim());
      }
    } else if (e.key === 'Escape') {
      setIsTypeDropdownOpen(false);
    }
  };

  const generateContractVs = (forCustId?: string) => {
    const targetCustId = forCustId !== undefined ? forCustId : customerId;
    const selectedCust = customers.find((c) => c.id === targetCustId);
    const existingVsSet = new Set(devices.map((d) => d.vs).filter(Boolean));

    for (let i = 0; i < 50; i++) {
      let candidate = '';
      if (selectedCust && selectedCust.ic && selectedCust.ic.length >= 6) {
        const prefix = Math.floor(10 + Math.random() * 90);
        candidate = `${prefix}${selectedCust.ic.slice(0, 6)}`;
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
    setCustomerId(cust.id);
    setCustomerSearchInput(cust.name);
    setIsCustomerDropdownOpen(false);

    // Automatické předvyplnění uloženou adresou zákazníka
    const custAddr = getCustomerAddress(cust);
    setLocation(custAddr);

    // Check if customer already has any device with an assigned VS
    const existingDev = devices.find((d) => d.customerId === cust.id && d.vs);
    if (existingDev && existingDev.vs) {
      setVs(existingDev.vs);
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
    setProtocolFile(null);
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
      setProtocolFile(null);
      setUploadError(null);
      setIsExistingVs(false);
    } else if (customerId) {
      const currentCust = customers.find((c) => c.id === customerId);
      if (currentCust && currentCust.name.toLowerCase() !== val.toLowerCase().trim()) {
        setCustomerId('');
        setVs('');
        setLocation('');
        setProtocolFile(null);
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
    } else if (e.key === 'Escape') {
      setIsCustomerDropdownOpen(false);
    }
  };

  const handleGenerateVsClick = () => {
    setVs(generateContractVs(customerId));
    setIsExistingVs(false);
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleProcessFile = (file: File) => {
    setUploadError(null);
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Soubor je příliš velký (max. 10 MB)');
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    let fileType: 'pdf' | 'docx' | 'image' | 'other' = 'other';
    if (ext === 'pdf') fileType = 'pdf';
    else if (ext === 'docx' || ext === 'doc') fileType = 'docx';
    else if (['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext)) fileType = 'image';

    const docNum = `PP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const reader = new FileReader();
    reader.onload = () => {
      setProtocolFile({
        fileName: file.name,
        fileSize: formatFileSize(file.size),
        uploadedAt: new Date().toISOString().slice(0, 10),
        docNumber: docNum,
        fileType,
        fileDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
      });
    };
    reader.readAsDataURL(file);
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
    setDueDay(15);
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate('');
    setVs('');
    setIsExistingVs(false);
    setLocation('');
    setProtocolFile(null);
    setUploadError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const trimmedTypeInput = typeInput.trim();
    const finalType = trimmedTypeInput || type || 'Ostatní zařízení';
    if (trimmedTypeInput && isCustomType) {
      addDeviceType(trimmedTypeInput);
    }

    const isAssigned = Boolean(customerId && customerId.trim() !== '');
    // Devices in stock have NO VS. Rented devices receive the customer's VS.
    const finalVs = isAssigned ? (vs || generateContractVs(customerId)) : '';

    try {
      const newDevice = await addDevice({
        name: name.trim(),
        code: code.trim() || undefined,
        type: finalType,
        serialNumber: serialNumber.trim() || undefined,
        customerId: isAssigned ? customerId : '',
        monthlyRent: isAssigned ? Math.max(0, Number(monthlyRent) || 0) : 0,
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        startDate: isAssigned ? startDate : new Date().toISOString().slice(0, 10),
        endDate: isAssigned && endDate ? endDate : undefined,
        vs: finalVs,
        status: isAssigned ? 'Aktivní' : 'in_stock',
        location: isAssigned ? (location.trim() || undefined) : undefined,
        handoverProtocol: isAssigned && protocolFile ? protocolFile : undefined,
      });

      handleClose();
      if (newDevice?.id) {
        navigateToDevice(newDevice.id);
      }
    } catch (error) {
      console.error('[AddDeviceModal] Submit error:', error);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className={`bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl flex flex-col animate-in fade-in zoom-in-95 duration-150 ${
        customerId ? 'max-h-[92vh] overflow-hidden' : 'overflow-visible'
      }`}>
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 rounded-t-lg">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Přidat nové zařízení
              </h3>
              <p className="text-xs text-slate-500">
                Zaevidování techniky na sklad nebo přímo k zákazníkovi
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className={`p-6 space-y-4 text-xs flex flex-col ${
            customerId ? 'overflow-y-auto max-h-[calc(92vh-130px)]' : 'overflow-visible'
          }`}
        >
          {/* 1. Název zařízení */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Název zařízení *
            </label>
            <input
              type="text"
              required
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full py-1.5 px-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 font-medium text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 2. Typ zařízení (Dynamický výběr / Creatable Select) */}
            <div className="relative" ref={typeDropdownRef}>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">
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
                  onKeyDown={handleTypeKeyDown}
                  className="w-full py-1.5 pl-3 pr-8 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 font-medium text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setIsTypeDropdownOpen((prev) => !prev)}
                  tabIndex={-1}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 transition-colors"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTypeDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* Rozbalovací menu */}
              {isTypeDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden">
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 scrollbar-thin scrollbar-thumb-slate-300 hover:scrollbar-thumb-slate-400">
                    {filteredTypes.map((t) => {
                      const isSelected = t.toLowerCase() === type.toLowerCase();
                      const isUsed = devices.some(d => d.type?.toLowerCase() === t.toLowerCase());
                      return (
                        <div key={t} className={`group flex items-center justify-between w-full text-left transition-colors ${
                          isSelected ? 'bg-blue-50 text-blue-800' : 'text-slate-700 hover:bg-slate-50'
                        }`}>
                          <button
                            type="button"
                            onClick={() => handleSelectType(t)}
                            className="flex-1 px-3 py-2 text-xs flex items-center gap-2"
                          >
                            <span className={isSelected ? 'font-semibold' : ''}>{t}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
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
                            className={`p-2 opacity-0 group-hover:opacity-100 transition-all focus:opacity-100 ${isUsed ? 'text-slate-300 cursor-not-allowed' : 'text-slate-400 hover:text-rose-500'}`}
                            title={isUsed ? 'Kategorii nelze smazat, protože ji využívá existující zařízení.' : 'Odebrat typ'}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    {filteredTypes.length === 0 && !isCustomType && (
                      <div className="px-3 py-2.5 text-xs text-slate-400 text-center">
                        Žádný odpovídající typ nenalezen
                      </div>
                    )}
                  </div>

                  {/* Možnost dynamického vytvoření nového typu pokud hodnota není v seznamu */}
                  {isCustomType && typeInput.trim() && (
                    <button
                      type="button"
                      onClick={() => handleCreateCustomType(typeInput.trim())}
                      className="w-full text-left px-3 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100/80 flex items-center gap-2 border-t border-slate-200 bg-blue-50/70 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>
                        Vytvořit typ: <strong className="text-blue-900 font-bold">{typeInput.trim()}</strong>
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
                      className="w-full text-left px-3 py-2.5 text-xs font-semibold text-slate-600 hover:text-blue-700 hover:bg-slate-50 flex items-center gap-2 border-t border-slate-200 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Vytvořit novou kategorii...</span>
                    </button>
                  )}
                </div>
              )}
            </div>



            {/* 5. Zákazník (chytrý vyhledávač / autocomplete) */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                <span>Přiřazení zákazníkovi <span className="text-slate-400 font-normal">(nepovinné)</span></span>
                {!customerId ? (
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    Akce: Naskladnění do skladu
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Akce: Přímý pronájem
                  </span>
                )}
              </label>

              {/* Kontejner pole pro vyhledání zákazníka jako relative s refem pro outside click */}
              <div className="relative" ref={customerDropdownRef}>
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={customerSearchInput}
                  onChange={(e) => handleCustomerInputChange(e.target.value)}
                  onFocus={() => setIsCustomerDropdownOpen(true)}
                  onKeyDown={handleCustomerKeyDown}
                  placeholder="Začněte psát jméno nebo telefon zákazníka..."
                  className={`w-full py-2 pl-9 pr-9 bg-white border rounded focus:ring-1 focus:ring-blue-500 font-medium text-xs transition-colors ${
                    customerId
                      ? 'border-emerald-500 bg-emerald-50/15 text-slate-900 font-semibold'
                      : 'border-slate-300 text-slate-900'
                  }`}
                />
                {(customerSearchInput || customerId) && (
                  <button
                    type="button"
                    onClick={handleClearCustomer}
                    title="Zrušit výběr (ponechat na sklad)"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Striktně plovoucí nabídka našeptávače (position: absolute; left: 0; right: 0; top: 100%; z-index: 50; margin-top: 4px) */}
                {isCustomerDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
                    <div className="max-h-[220px] overflow-y-auto divide-y divide-slate-100">
                      {/* Možnost naskladnění do skladu */}
                      <button
                        type="button"
                        onClick={handleClearCustomer}
                        className={`w-full text-left px-3 py-2.5 text-xs flex items-center justify-between gap-2 transition-colors ${
                          !customerId ? 'bg-blue-50 text-blue-800 font-medium' : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Warehouse className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>— Naskladnit do skladu (zařízení bude volné bez VS) —</span>
                        </div>
                        {!customerId && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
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
                                ? 'bg-emerald-50 text-emerald-950 font-semibold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <User className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-emerald-600' : 'text-slate-400'}`} />
                              <span className="truncate">{c.name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {formattedPhone && (
                                <span className="text-[11px] text-slate-500 font-mono">
                                  ({formattedPhone})
                                </span>
                              )}
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              )}
                            </div>
                          </button>
                        );
                      })}

                      {filteredCustomers.length === 0 && (
                        <div className="px-3 py-3 text-xs text-slate-500 text-center">
                          Nenalezen žádný zákazník pro „{customerSearchInput}“
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {!customerId ? (
                <div className="text-[11px] text-slate-600 mt-2 bg-slate-50 p-2.5 rounded border border-slate-200 flex items-start gap-2">
                  <Warehouse className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-slate-800 font-semibold">Naskladnění:</strong> Zařízení bude uloženo do centrálního skladu. Nemá žádný variabilní symbol ani běžící měsíční nájem. Variabilní symbol se přiřadí až při podpisu pronájmu se zákazníkem.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-emerald-700 mt-1.5 flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Zařízení bude přímo aktivováno a přiřazeno vybranému zákazníkovi.</span>
                </p>
              )}
            </div>

            {/* Smluvní a platební parametry - pouze pokud je vybrán zákazník */}
            {customerId && (
              <>
                {/* Variabilní symbol pro platby - zobrazen VÝHRADNĚ při přiřazení zákazníkovi */}
                <div className="sm:col-span-2 p-3 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block font-semibold text-slate-800 text-xs">
                      Variabilní symbol smlouvy (VS) *
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateVsClick}
                      className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Vygenerovat nový číselný VS</span>
                    </button>
                  </div>

                  {isExistingVs ? (
                    <div className="flex items-center gap-1.5 text-xs text-blue-800 bg-blue-100/60 px-2.5 py-1.5 rounded">
                      <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>
                        Automaticky použit stávající VS zákazníka: <strong>{vs}</strong> (zákazník hradí všechny pronájmy pod jedním VS).
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-100/60 px-2.5 py-1.5 rounded">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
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
                    className="w-full py-2 px-3 bg-white border border-blue-300 rounded focus:ring-2 focus:ring-blue-500 font-mono font-bold text-sm text-blue-900"
                  />
                </div>

                {/* Měsíční nájem (Kč) */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Měsíční nájem bez DPH (Kč) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="1"
                    value={monthlyRent}
                    onChange={handleMonthlyRentChange}
                    onBlur={handleMonthlyRentBlur}
                    className="w-full py-1.5 px-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 font-mono font-bold text-slate-900"
                  />
                </div>

                {/* Den splatnosti v měsíci */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Den splatnosti v měsíci (1–28) *
                  </label>
                  <div className="flex rounded border border-slate-300 bg-white focus-within:ring-1 focus-within:ring-blue-500 focus-within:border-blue-500 overflow-hidden">
                    <input
                      type="number"
                      required
                      min="1"
                      max="28"
                      step="1"
                      value={dueDay}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="flex-1 py-1.5 px-3 bg-transparent border-0 focus:outline-hidden font-mono font-bold text-slate-900 min-w-0"
                    />
                    <span className="inline-flex items-center px-3 bg-slate-100 border-l border-slate-200 text-slate-600 text-xs font-medium select-none">
                      . den
                    </span>
                  </div>
                </div>

                {/* Datum začátku pronájmu */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Datum začátku pronájmu *
                  </label>
                  <CzechDateInput
                    required
                    value={startDate}
                    onChange={setStartDate}
                  />
                </div>

                {/* Konec pronájmu (nepovinné) */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Konec pronájmu <span className="text-slate-400 font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Nevyplněno = na dobu neurčitou
                  </p>
                </div>

                {/* 1. Místo instalace / umístění zařízení */}
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Místo instalace / umístění zařízení <span className="text-slate-400 font-normal">(nepovinné)</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno..."
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full py-2 pl-9 pr-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 text-slate-900 text-xs"
                    />
                  </div>
                </div>

                {/* 2. Nahrání předávacího protokolu */}
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                    <span>
                      Předávací protokol / Smlouva (PDF, foto)
                    </span>
                    {protocolFile && (
                      <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                        <Check className="w-3 h-3" /> Připraveno k uložení
                      </span>
                    )}
                  </label>

                  {protocolFile ? (
                    <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-lg flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 bg-emerald-100 text-emerald-700 rounded-md shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-xs truncate flex items-center gap-1.5" title={protocolFile.fileName}>
                            <Paperclip className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{protocolFile.fileName}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            Velikost: {protocolFile.fileSize} • Typ: {(protocolFile.fileType || 'PDF').toUpperCase()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-blue-700 hover:bg-emerald-100/60 rounded transition-colors"
                        >
                          Vyměnit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProtocolFile(null);
                            setUploadError(null);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                          title="Smazat soubor"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file) handleProcessFile(file);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border border-dashed rounded-lg p-3.5 text-center cursor-pointer transition-colors flex items-center justify-center gap-2 ${
                        isDragging
                          ? 'border-blue-500 bg-blue-50/80 text-blue-700'
                          : 'border-slate-300 bg-slate-50/70 hover:bg-blue-50/40 hover:border-blue-400 text-slate-600'
                      }`}
                    >
                      <FileUp className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="text-xs font-medium text-slate-600">
                        Klikněte pro nahrání nebo přetáhněte podepsaný protokol <span className="text-slate-400 font-normal">(max. 10 MB)</span>
                      </span>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleProcessFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  {uploadError && (
                    <p className="text-[11px] text-rose-600 mt-1.5 flex items-center gap-1 font-medium">
                      <X className="w-3.5 h-3.5" />
                      <span>{uploadError}</span>
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              Zrušit
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-2xs flex items-center gap-1.5"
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
    </div>
  );
};
