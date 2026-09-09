import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  UserCheck,
  HardDrive,
  CheckCircle2,
  FileUp,
  Search,
  Check,
  RefreshCw,
  MapPin,
  Paperclip,
  User,
} from 'lucide-react';
import { Device, Customer, HandoverProtocol } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';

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
  const { customers, devices, assignDeviceToCustomer } = useApp();

  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [customerId, setCustomerId] = useState('');
  const [customerSearchInput, setCustomerSearchInput] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>(device.monthlyRent || 5000);
  const [dueDay, setDueDay] = useState<number | string>(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
  const [vs, setVs] = useState('');
  const [isExistingVs, setIsExistingVs] = useState(false);
  const [useCustomerVs, setUseCustomerVs] = useState(true);
  const [location, setLocation] = useState('');

  // Handover protocol state
  const [protocolFile, setProtocolFile] = useState<HandoverProtocol | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Close customer dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sync / reset form when modal opens or target device changes
  useEffect(() => {
    if (isOpen) {
      setCustomerId('');
      setCustomerSearchInput('');
      setIsCustomerDropdownOpen(false);
      setStartDate(new Date().toISOString().slice(0, 10));
      setEndDate('');
      setMonthlyRent(device.monthlyRent || 5000);
      setDueDay(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
      setVs('');
      setIsExistingVs(false);
      setUseCustomerVs(true);
      setLocation(device.location || '');
      setProtocolFile(null);
      setUploadError(null);
      setIsDragging(false);
    }
  }, [isOpen, device]);

  // Format phone helper for display
  const formatPhone = (phone?: string) => {
    if (!phone) return '';
    const p = phone.trim();
    if (p.startsWith('+')) return p;
    if (p.startsWith('420')) return `+${p}`;
    return `+420 ${p}`;
  };

  // Filtered customers based on search input
  const filteredCustomers = useMemo(() => {
    if (!customerSearchInput.trim()) return customers;
    const q = customerSearchInput.toLowerCase().trim();
    const cleanQ = q.replace(/\s+/g, '');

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
    if (cust.address && cust.address.trim()) return cust.address.trim();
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
        handleSelectCustomer(filteredCustomers[0]);
      }
    } else if (e.key === 'Escape') {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) return;

    const cleanLocation = location && location.trim() !== '' ? location.trim() : undefined;
    const cleanEndDate = endDate && endDate.trim() !== '' ? endDate.trim() : undefined;

    try {
      await assignDeviceToCustomer(device.id, {
        customerId,
        startDate: startDate || new Date().toISOString().slice(0, 10),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        vs: vs ? vs.trim() : '',
        location: cleanLocation,
        protocol: protocolFile || undefined,
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error('[AssignDeviceModal] Error assigning device:', err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-blue-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded bg-blue-100 text-blue-700">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Přiřazení zařízení zákazníkovi (Nový pronájem)
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {device.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-600 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {/* Device Summary Card */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-slate-500" />
              <div>
                <span className="font-bold text-slate-900">{device.name}</span>
                <div className="text-[11px] text-slate-500 font-mono">
                  Typ: {device.type}
                </div>
              </div>
            </div>
            <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-medium text-[11px]">
              Skladové zařízení
            </span>
          </div>

          {/* 1. VÝBĚR ZÁKAZNÍKA (Combobox s našeptávačem) */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
              <span>
                Výběr zákazníka (Nájemce) <span className="text-rose-500">*</span>
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                Akce: Přímý pronájem
              </span>
            </label>

            <div className="relative" ref={customerDropdownRef}>
              <Search className="w-4 h-4 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={customerSearchInput ?? ''}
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
                  title="Vymazat výběr"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-600 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {isCustomerDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
                  <div className="max-h-[220px] overflow-y-auto divide-y divide-slate-100">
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
                            <User className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-emerald-600' : 'text-slate-600'}`} />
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

            {customerId ? (
              <p className="text-[11px] text-emerald-700 mt-1.5 flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>✓ Zařízení bude přímo aktivováno a přiřazeno vybranému zákazníkovi.</span>
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 mt-1">
                Vyberte zákazníka ze seznamu pro přiřazení pronájmu.
              </p>
            )}
          </div>

          {/* 2. MODRÝ INFORMAČNÍ BLOK VARIABILNÍHO SYMBOLU (VS) - ihned pod výběrem zákazníka */}
          {customerId && (
            <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <label className="block font-semibold text-slate-800 text-xs">
                  Variabilní symbol smlouvy (VS) <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={handleGenerateVsClick}
                  className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>↻ Vygenerovat nový číselný VS</span>
                </button>
              </div>

              {isExistingVs && (
                <label className="flex items-start gap-2 text-xs text-blue-900 bg-blue-100/60 px-3 py-2 rounded cursor-pointer">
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
                    className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 mt-0.5"
                  />
                  <span className="leading-snug">
                    Použít stávající VS zákazníka: <strong>{customers.find(c => c.id === customerId)?.variableSymbol || devices.find((d) => d.customerId === customerId && d.vs)?.vs}</strong> (zákazník hradí všechny pronájmy pod jedním VS).
                  </span>
                </label>
              )}
              {!isExistingVs && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-100/60 px-2.5 py-1.5 rounded">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    ✓ Bude vygenerován nový unikátní číselný VS
                  </span>
                </div>
              )}

              <input
                type="text"
                required
                maxLength={10}
                placeholder="Např. 1012708244"
                value={vs ?? ''}
                onChange={(e) => {
                  setVs(e.target.value.replace(/\D/g, ''));
                  setIsExistingVs(false);
                }}
                className="w-full py-2 px-3 bg-white border border-blue-300 rounded focus:ring-2 focus:ring-blue-500 font-mono font-bold text-sm text-blue-900"
              />
            </div>
          )}

          {/* 3. POŘADÍ A FORMÁT NÁJEMNÍCH POLÍ */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 1. řádek: Měsíční nájem bez DPH (Kč) * */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Měsíční nájem bez DPH (Kč) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  required
                  min={0}
                  step="1"
                  value={monthlyRent ?? ''}
                  onChange={handleMonthlyRentChange}
                  onBlur={handleMonthlyRentBlur}
                  className="w-full py-1.5 pl-3 pr-8 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 font-mono font-bold text-slate-900 text-xs"
                />
                <span className="absolute right-3 top-1.5 text-slate-600 font-medium select-none text-xs">Kč</span>
              </div>
            </div>

            {/* 1. řádek: Den splatnosti v měsíci (1–28) * */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Den splatnosti v měsíci (1–28) <span className="text-rose-500">*</span>
              </label>
              <div className="flex rounded border border-slate-300 bg-white focus-within:ring-1 focus-within:ring-blue-500 focus-within:border-blue-500 overflow-hidden">
                <input
                  type="number"
                  required
                  min={1}
                  max={28}
                  step="1"
                  value={dueDay ?? ''}
                  onChange={handleDueDayChange}
                  onBlur={handleDueDayBlur}
                  className="flex-1 py-1.5 px-3 bg-transparent border-0 focus:outline-hidden font-mono font-bold text-slate-900 min-w-0 text-xs"
                />
                <span className="inline-flex items-center px-3 bg-slate-100 border-l border-slate-200 text-slate-600 text-xs font-medium select-none">
                  . den
                </span>
              </div>
            </div>

            {/* 2. řádek: Datum začátku pronájmu * */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Datum začátku pronájmu <span className="text-rose-500">*</span>
              </label>
              <CzechDateInput
                required
                value={startDate ?? ''}
                onChange={setStartDate}
              />
            </div>

            {/* 2. řádek: Konec pronájmu (nepovinné) */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Konec pronájmu <span className="text-slate-600 font-normal">(nepovinné)</span>
              </label>
              <CzechDateInput
                value={endDate ?? ''}
                onChange={setEndDate}
                placeholder="DD. MM. YYYY"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Nevyplněno = na dobu neurčitou
              </p>
            </div>

            {/* 3. řádek: Místo instalace / umístění zařízení (nepovinné) */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Místo instalace / umístění zařízení <span className="text-slate-600 font-normal">(nepovinné)</span>
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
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
                  className="w-full py-2 pl-9 pr-3 bg-white border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 text-slate-900 text-xs"
                />
              </div>
            </div>
          </div>

          {/* 4. VYČIŠTĚNÍ PROTOKOLU (Čistá dropzone zóna) */}
          <div>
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
                    className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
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
                <span className="text-xs font-medium">
                  Klikněte pro nahrání nebo přetáhněte podepsaný protokol (max. 10 MB)
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleProcessFile(file);
                  }}
                  className="hidden"
                />
              </div>
            )}

            {uploadError && (
              <p className="text-[11px] text-rose-600 mt-1 font-medium">{uploadError}</p>
            )}
          </div>

          {/* 5. TLAČÍTKO V PATIČCE */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={!customerId}
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none rounded transition-colors shadow-xs flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Uložit a aktivovat pronájem</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

