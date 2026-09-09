import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Edit,
  Save,
  HardDrive,
  MapPin,
  FileUp,
  FileText,
  Download,
  Check,
  Plus,
  ChevronDown,
  Paperclip,
  CheckCircle2,
  Trash2,
  AlertCircle
} from 'lucide-react';
import { Device, DeviceType, HandoverProtocol } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';

interface EditDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const EditDeviceModal: React.FC<EditDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { deviceTypes, addDeviceType, removeDeviceType, updateDevice, customers, devices, addToast } = useApp();

  // Basic device fields
  const [name, setName] = useState(device.name);
  const [type, setType] = useState<DeviceType>(device.type);
  const [typeInput, setTypeInput] = useState<string>(device.type);
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);
  const [code, setCode] = useState(device.code || '');
  const [serialNumber, setSerialNumber] = useState(device.serialNumber || '');

  // Lease-specific fields (when device is assigned to a customer)
  const isAssigned = Boolean(device.customerId);
  const assignedCustomer = useMemo(
    () => customers.find((c) => c.id === device.customerId),
    [customers, device.customerId]
  );

  const [monthlyRent, setMonthlyRent] = useState<number | string>(device.monthlyRent || 0);
  const [dueDay, setDueDay] = useState<number | string>(
    device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15
  );
  const [startDate, setStartDate] = useState(device.startDate || new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(device.endDate || '');
  const [location, setLocation] = useState(device.location || '');

  // Handover protocol state
  const [protocolFile, setProtocolFile] = useState<HandoverProtocol | null>(
    device.handoverProtocol || null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const typeDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync state when device prop changes
  useEffect(() => {
    if (device) {
      setName(device.name);
      setType(device.type);
      setTypeInput(device.type);
      setCode(device.code || '');
      setSerialNumber(device.serialNumber || '');
      setMonthlyRent(device.monthlyRent || 0);
      setDueDay(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
      setStartDate(device.startDate || new Date().toISOString().slice(0, 10));
      setEndDate(device.endDate || '');
      setLocation(device.location || '');
      setProtocolFile(device.handoverProtocol || null);
      setUploadError(null);
      setIsTypeDropdownOpen(false);
    }
  }, [device, isOpen]);

  // Click outside listener for type dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (typeDropdownRef.current && !typeDropdownRef.current.contains(event.target as Node)) {
        setIsTypeDropdownOpen(false);
      }
    };
    if (isTypeDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isTypeDropdownOpen]);

  // Creatable combobox types calculation
  const filteredTypes = useMemo(() => {
    if (!typeInput.trim()) return deviceTypes;
    const q = typeInput.toLowerCase().trim();
    return deviceTypes.filter((t) => t.toLowerCase().includes(q));
  }, [deviceTypes, typeInput]);

  const isCustomType = useMemo(() => {
    const trimmed = typeInput.trim();
    if (!trimmed) return false;
    return !deviceTypes.some((t) => t.toLowerCase() === trimmed.toLowerCase());
  }, [deviceTypes, typeInput]);

  const handleSelectType = (selectedType: string) => {
    setType(selectedType as DeviceType);
    setTypeInput(selectedType);
    setIsTypeDropdownOpen(false);
  };

  const handleCreateCustomType = (newTypeName: string) => {
    const trimmed = newTypeName.trim();
    if (!trimmed) return;
    addDeviceType(trimmed);
    setType(trimmed as DeviceType);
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

  // Due Day input validation (1-28)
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

  // Monthly rent handling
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

  // File size formatting
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Process protocol file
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

    const docNum = protocolFile?.docNumber || `PP-${new Date().getFullYear()}-${device.id.slice(-4)}`;

    const reader = new FileReader();
    reader.onload = () => {
      setProtocolFile({
        id: protocolFile?.id || `DOC-${device.id}-${Date.now()}`,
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

  // Download protocol file
  const handleDownloadProtocol = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!protocolFile) return;
    if (protocolFile.fileDataUrl) {
      const a = document.createElement('a');
      a.href = protocolFile.fileDataUrl;
      a.download = protocolFile.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      const content = `Předávací protokol k zařízení: ${device.name}\nSoubor: ${protocolFile.fileName}\nČíslo: ${protocolFile.docNumber || 'PP-2026'}\nDatum: ${protocolFile.uploadedAt}`;
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = protocolFile.fileName.endsWith('.pdf') ? protocolFile.fileName.replace('.pdf', '.txt') : protocolFile.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const finalType = typeInput.trim() ? (typeInput.trim() as DeviceType) : type;
    if (isCustomType && typeInput.trim()) {
      addDeviceType(typeInput.trim());
    }

    const updated: Device = {
      ...device,
      name: name.trim(),
      type: finalType,
      code: code.trim() || undefined,
      serialNumber: serialNumber.trim() || undefined,
      monthlyRent: isAssigned ? Math.max(0, Number(monthlyRent) || 0) : device.monthlyRent,
      dueDay: isAssigned ? Math.min(28, Math.max(1, Number(dueDay) || 15)) : device.dueDay,
      startDate: isAssigned && startDate ? startDate : device.startDate,
      endDate: isAssigned ? (endDate ? endDate : undefined) : device.endDate,
      location: location.trim() || undefined,
      handoverProtocol: protocolFile || undefined,
    };

    updateDevice(updated);
    if (onSuccess) onSuccess();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-xl my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded bg-blue-100 text-blue-700 shrink-0">
              <Edit className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                Úprava údajů zařízení
              </h3>
              <p className="text-xs text-slate-500 font-mono truncate">
                {device.status}
                {isAssigned && assignedCustomer && (
                  <span className="text-slate-700 font-sans font-medium"> • {assignedCustomer.name}</span>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-600 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* 1. Název zařízení * (full-width) */}
          <div>
            <label className="block text-slate-700 font-semibold mb-1">
              Název zařízení <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900 text-xs font-semibold shadow-2xs"
            />
          </div>

          {/* 2. Řádek se dvěma sloupci: Typ zařízení * & Interní evidenční kód */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Typ zařízení (Creatable Combobox) */}
            <div className="relative" ref={typeDropdownRef}>
              <label className="block text-slate-700 font-semibold mb-1">
                Typ zařízení <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={typeInput}
                  onChange={(e) => {
                    setTypeInput(e.target.value);
                    setIsTypeDropdownOpen(true);
                  }}
                  onFocus={() => setIsTypeDropdownOpen(true)}
                  onKeyDown={handleTypeKeyDown}
                  placeholder="Vyberte nebo napište nový typ..."
                  className="w-full py-2 pl-3 pr-8 bg-white border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-800 text-xs shadow-2xs"
                />
                <button
                  type="button"
                  onClick={() => setIsTypeDropdownOpen(!isTypeDropdownOpen)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600 hover:text-slate-600 p-0.5"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {/* Dropdown menu */}
              {isTypeDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden">
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 scrollbar-thin scrollbar-thumb-slate-300 hover:scrollbar-thumb-slate-400">
                    {filteredTypes.map((t) => {
                      const isSelected = t.toLowerCase() === typeInput.toLowerCase();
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
                                setTypeInput('');
                              }
                            }}
                            className={`p-2 opacity-0 group-hover:opacity-100 transition-all focus:opacity-100 ${isUsed ? 'text-slate-700 cursor-not-allowed' : 'text-slate-600 hover:text-rose-500'}`}
                            title={isUsed ? 'Kategorii nelze smazat, protože ji využívá existující zařízení.' : 'Odebrat typ'}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    {filteredTypes.length === 0 && !isCustomType && (
                      <div className="px-3 py-2.5 text-xs text-slate-600 text-center">
                        Žádný odpovídající typ nenalezen
                      </div>
                    )}
                  </div>

                  {/* Možnost dynamického vytvoření nového typu */}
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
                        const inputEl = document.getElementById('edit-device-type-input');
                        if (inputEl) {
                          inputEl.focus();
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
          </div>

          {/* 4. NÁJEMNÍ SEKCE (Zobrazena pouze pokud je zařízení pronajato) */}
          {isAssigned ? (
            <div className="pt-3 border-t border-slate-200 space-y-3.5 bg-slate-50/60 p-3.5 rounded-lg border">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <span className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                  <HardDrive className="w-3.5 h-3.5 text-blue-600" />
                  Parametry aktivního pronájmu
                </span>
                {assignedCustomer && (
                  <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-sm">
                    {assignedCustomer.name}
                  </span>
                )}
              </div>

              {/* Řádek: Měsíční nájem bez DPH (Kč) * & Den splatnosti v měsíci (1–28) * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Měsíční nájem bez DPH (Kč) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={0}
                      step="1"
                      value={monthlyRent}
                      onChange={handleMonthlyRentChange}
                      onBlur={handleMonthlyRentBlur}
                      className="w-full pl-3 pr-8 py-2 bg-white border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900 font-mono text-xs font-bold shadow-2xs"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 font-medium select-none">
                      Kč
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative flex rounded border border-slate-300 bg-white focus-within:ring-1 focus-within:ring-blue-500 focus-within:border-blue-500 overflow-hidden shadow-2xs">
                    <input
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="flex-1 pl-3 pr-2 py-2 bg-transparent border-0 focus:outline-hidden font-mono font-bold text-slate-900 min-w-0"
                    />
                    <span className="inline-flex items-center px-3 bg-slate-100 border-l border-slate-200 text-slate-600 text-xs font-medium select-none">
                      . den
                    </span>
                  </div>
                </div>
              </div>

              {/* Řádek: Datum začátku pronájmu * & Konec pronájmu (nepovinné) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-rose-500">*</span>
                  </label>
                  <CzechDateInput
                    required
                    value={startDate}
                    onChange={setStartDate}
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Konec pronájmu <span className="text-slate-600 font-normal">(nepovinné)</span>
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
              </div>

              {/* Místo instalace / umístění zařízení */}
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Místo instalace / umístění zařízení <span className="text-slate-600 font-normal">(nepovinné)</span>
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno..."
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full py-2 pl-9 pr-3 bg-white border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900 text-xs shadow-2xs"
                  />
                </div>
              </div>

              {/* Řádek Předávací protokol */}
              <div>
                <label className="block text-slate-700 font-semibold mb-1 flex items-center justify-between">
                  <span>Předávací protokol</span>
                  {protocolFile && (
                    <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                      <Check className="w-3 h-3" /> Uloženo na kartě zákazníka
                    </span>
                  )}
                </label>

                {/* Skrytý input pro výběr souboru */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleProcessFile(file);
                    e.target.value = '';
                  }}
                />

                {protocolFile ? (
                  /* Kompaktní box s nahranným protokolem */
                  <div className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-lg shadow-2xs gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 bg-blue-50 text-blue-600 rounded-md shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div
                          className="font-semibold text-slate-900 text-xs truncate flex items-center gap-1.5"
                          title={protocolFile.fileName}
                        >
                          <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="truncate">{protocolFile.fileName}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {protocolFile.fileSize || '150 kB'} • {protocolFile.docNumber || 'PP-2026'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleDownloadProtocol}
                        className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-slate-100 rounded transition-colors"
                        title="Stáhnout / Náhled"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 rounded transition-colors"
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
                        title="Odebrat protokol"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Dropzone nebo tlačítko pro nahrání protokolu */
                  <div>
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
                      className={`border border-dashed rounded-lg p-3 text-center cursor-pointer transition-colors flex items-center justify-center gap-2 ${
                        isDragging
                          ? 'border-blue-500 bg-blue-50/80 text-blue-700'
                          : 'border-slate-300 bg-white hover:bg-blue-50/40 hover:border-blue-400 text-slate-600'
                      }`}
                    >
                      <FileUp className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-semibold text-xs text-blue-700 hover:text-blue-800">
                        + Nahrát předávací protokol (automaticky se uloží na kartu zákazníka)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 text-center">
                      Podporované formáty: PDF, DOCX, obrázky (max. 10 MB)
                    </p>
                  </div>
                )}

                {uploadError && (
                  <p className="text-[11px] text-rose-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {uploadError}
                  </p>
                )}
              </div>
            </div>
          ) : (
            /* Zařízení je na skladě */
            <div className="pt-2 border-t border-slate-200">
              <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-lg flex items-center gap-2.5 text-xs text-blue-800">
                <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  Zařízení je aktuálně vedeno <strong>na skladě</strong> (nemá přiřazeného zákazníka). Pokud jej chcete pronajmout zákazníkovi, použijte tlačítko <em>„Pronajmout zákazníkovi“</em> v přehledu zařízení.
                </span>
              </div>
            </div>
          )}

          {/* Footer */}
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
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors shadow-xs flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>Uložit změny</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
