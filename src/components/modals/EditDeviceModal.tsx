import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { formatFileSize, getDeviceStatusLabel } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Edit,
  Save,
  HardDrive,
  MapPin,
  Check,
  Plus,
  ChevronDown,
  AlertCircle
} from 'lucide-react';
import { Device, DeviceType, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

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
  const [variableSymbol, setVariableSymbol] = useState(device.vs || '');
  const [location, setLocation] = useState(device.location || '');

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>(() => {
    if (device.handoverProtocol) {
      return [
        {
          id: device.handoverProtocol.id || 'initial-protocol',
          name: device.handoverProtocol.fileName,
          size: device.handoverProtocol.fileSize || '150 kB',
          category: device.handoverProtocol.category || 'handover_protocol',
          fileDataUrl: device.handoverProtocol.fileDataUrl,
          uploadedAt: device.handoverProtocol.uploadedAt,
        },
      ];
    }
    return [];
  });
  const [uploadError, setUploadError] = useState<string | null>(null);

  const validation = useBlurValidation({ name: equipmentSchema.shape.name, monthlyPrice: equipmentSchema.shape.monthlyPrice });
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const typeDropdownRef = useRef<HTMLDivElement>(null);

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
      setVariableSymbol(device.vs || '');
      setLocation(device.location || '');
      if (device.handoverProtocol) {
        setAttachedDocs([
          {
            id: device.handoverProtocol.id || 'initial-protocol',
            name: device.handoverProtocol.fileName,
            size: device.handoverProtocol.fileSize || '150 kB',
            category: device.handoverProtocol.category || 'handover_protocol',
            fileDataUrl: device.handoverProtocol.fileDataUrl,
            uploadedAt: device.handoverProtocol.uploadedAt,
          },
        ]);
      } else {
        setAttachedDocs([]);
      }
      setUploadError(null);
      setDocCategory('handover_protocol');
      setIsTypeDropdownOpen(false);
    }
  }, [device, isOpen]);

  useOnClickOutside(typeDropdownRef, () => setIsTypeDropdownOpen(false), isTypeDropdownOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(() => setIsTypeDropdownOpen(false), isTypeDropdownOpen);
  useOnEscape(confirmClose, isOpen && !isTypeDropdownOpen);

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
    const amountCheck = equipmentSchema.shape.monthlyPrice.safeParse(monthlyRent);
    if (!amountCheck.success) { addToast(amountCheck.error.issues[0].message, 'error'); return; }
    if (isSaving) return;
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


  // File size formatting

  // Process protocol file (multi-upload)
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
          id: `DOC-${device.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: formatFileSize(file.size),
          category,
          file,
          fileDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
          uploadedAt: new Date().toISOString().slice(0, 10),
        },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveDoc = (index: number) => {
    if (!attachedDocs[index]?.file) { addToast('Uložené dokumenty spravujte v detailu pronájmu.', 'info'); return; }
    setAttachedDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDocCategory = (index: number, category: DocumentType) => {
    if (!attachedDocs[index]?.file) { addToast('Uložené dokumenty spravujte v detailu pronájmu.', 'info'); return; }
    setAttachedDocs((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc))
    );
  };

  const [isSaving, setIsSaving] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const finalType = typeInput.trim() ? (typeInput.trim() as DeviceType) : type;
    if (isCustomType && typeInput.trim()) {
      addDeviceType(typeInput.trim());
    }

    const firstProtocol = attachedDocs[0]
      ? {
          id: attachedDocs[0].id,
          fileName: attachedDocs[0].name,
          fileSize: typeof attachedDocs[0].size === 'string' ? attachedDocs[0].size : undefined,
          uploadedAt: attachedDocs[0].uploadedAt || new Date().toISOString().slice(0, 10),
          fileType: attachedDocs[0].name.endsWith('.pdf') ? 'pdf' as const : (attachedDocs[0].name.endsWith('.docx') || attachedDocs[0].name.endsWith('.doc')) ? 'docx' as const : 'image' as const,
          fileDataUrl: attachedDocs[0].fileDataUrl,
          category: attachedDocs[0].category,
        }
      : undefined;

    const updated: Device = {
      ...device,
      name: name.trim(),
      type: finalType,
      code: code.trim(),
      serialNumber: serialNumber.trim() || undefined,
      monthlyRent: isAssigned ? Math.max(0, Number(monthlyRent) || 0) : device.monthlyRent,
      dueDay: isAssigned ? Math.min(28, Math.max(1, Number(dueDay) || 15)) : device.dueDay,
      startDate: isAssigned && startDate ? startDate : device.startDate,
      endDate: isAssigned ? (endDate ? endDate : undefined) : device.endDate,
      location: location.trim() || undefined,
      vs: isAssigned ? variableSymbol : device.vs,
      handoverProtocol: isAssigned ? firstProtocol : undefined,
    };

    setIsSaving(true);
    try {
      await updateDevice(updated, attachedDocs.filter(doc => !!doc.fileDataUrl).map(doc => ({ fileName: doc.name, fileUrl: doc.fileDataUrl!, documentType: doc.category })));
      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch {
      // AppContext displays the error; keep the form and its edits open.
    } finally { setIsSaving(false); }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        ref={modalRef}
        role="dialog" aria-label="Úprava zařízení"
        aria-modal="true"
        className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-3xl max-h-[calc(100dvh-2rem)] my-auto flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between bg-surface-subtle shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1 rounded bg-primary-soft text-primary-ink shrink-0">
              <Edit className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-ink truncate">
                Úprava údajů zařízení
              </h3>
              <p className="text-xs text-muted tabular-nums truncate">
                {getDeviceStatusLabel(device.status)}
                {isAssigned && assignedCustomer && (
                  <span className="text-ink-secondary font-sans font-medium">; {assignedCustomer.name}</span>
                )}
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

        {/* Form Body */}
        <form onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {Object.values(validation.errors).filter(Boolean).map((message, index) => <p key={index} role="alert" className="px-4 pt-2 text-xs text-danger">{message}</p>)}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 text-xs min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Název a typ zařízení */}
          <div>
            <label className="block text-ink-secondary font-semibold mb-1">
              Název zařízení <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              required
              name="name" aria-invalid={!!validation.errors.name} value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              className="w-full px-3 py-2 bg-surface border border-rule-strong rounded focus:border-primary focus:ring-1 focus:ring-primary text-ink text-xs font-semibold shadow-2xs"
            />
          </div>


            {/* Typ zařízení (Creatable Combobox) */}
            <div className="relative" ref={typeDropdownRef}>
              <label className="block text-ink-secondary font-semibold mb-1">
                Typ zařízení <span className="text-danger">*</span>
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
                  className="w-full py-2 pl-3 pr-8 bg-surface border border-rule-strong rounded focus:border-primary focus:ring-1 focus:ring-primary text-ink text-xs shadow-2xs"
                />
                <button
                  type="button"
                  onClick={() => setIsTypeDropdownOpen(!isTypeDropdownOpen)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-secondary hover:text-ink-secondary p-0.5"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>

              {/* Dropdown menu */}
              {isTypeDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-surface shadow-lg ring-1 ring-black/5 rounded-md z-50 overflow-hidden">
                  <div className="max-h-56 overflow-y-auto divide-y divide-rule scrollbar-thin scrollbar-thumb-slate-300 hover:scrollbar-thumb-slate-400">
                    {filteredTypes.map((t) => {
                      const isSelected = t.toLowerCase() === typeInput.toLowerCase();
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

                  {/* Možnost dynamického vytvoření nového typu */}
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
                        const inputEl = document.getElementById('edit-device-type-input');
                        if (inputEl) {
                          inputEl.focus();
                        }
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-primary-ink hover:bg-surface-subtle flex items-center gap-2 border-t border-rule transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Vytvořit novou kategorii…</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 4. NÁJEMNÍ SEKCE (Zobrazena pouze pokud je zařízení pronajato) */}
          {isAssigned ? (
            <div className="pt-3 border-t border-rule space-y-2.5 bg-surface-subtle/60 p-3.5 rounded-lg border">
              <div className="flex items-center justify-between pb-1 border-b border-rule">
                <span className="font-bold text-ink flex items-center gap-1.5 text-xs">
                  <HardDrive className="w-3.5 h-3.5 text-primary-ink" />
                  Parametry aktivního pronájmu
                </span>
                {assignedCustomer && (
                  <span className="text-xs font-semibold text-success bg-success-soft/80 px-2 py-0.5 rounded-sm">
                    {assignedCustomer.name}
                  </span>
                )}
              </div>

              {/* Řádek: Měsíční nájem bez DPH (Kč) * & Den splatnosti v měsíci (1–28) * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-ink-secondary font-semibold mb-1">
                    Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={0}
                      step="1"
                      name="monthlyPrice" aria-invalid={!!validation.errors.monthlyPrice} value={monthlyRent}
                      onChange={handleMonthlyRentChange}

                      className="w-full pl-3 pr-8 py-2 bg-surface border border-rule-strong rounded focus:border-primary focus:ring-1 focus:ring-primary text-ink tabular-nums text-xs font-bold shadow-2xs"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-secondary font-medium select-none">
                      Kč
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-ink-secondary font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
                  </label>
                  <div className="relative flex rounded border border-rule-strong bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden shadow-2xs">
                    <input
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="flex-1 pl-3 pr-2 py-2 bg-transparent border-0 focus:outline-hidden tabular-nums font-bold text-ink min-w-0"
                    />
                    <span className="inline-flex items-center px-3 bg-surface-raised border-l border-rule text-ink-secondary text-xs font-medium select-none">
                      . den
                    </span>
                  </div>
                </div>
              </div>

              <div><label htmlFor="rentalVs" className="block font-semibold mb-1">Variabilní symbol pronájmu</label><input id="rentalVs" required inputMode="numeric" pattern="[0-9]{1,10}" maxLength={10} value={variableSymbol} onChange={event=>setVariableSymbol(event.target.value)} className="w-full px-2.5 py-1.5 border border-rule-strong rounded text-xs"/><p className="text-xs text-ink-secondary mt-1">Změna platí pro nové předpisy. Vystavené předpisy a doklady uchovávají původní VS.</p></div>
              {/* Řádek: Datum začátku pronájmu * & Konec pronájmu (nepovinné) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-ink-secondary font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-danger">*</span>
                  </label>
                  <CzechDateInput
                    required
                    value={startDate}
                    onChange={setStartDate}
                  />
                </div>

                <div>
                  <label className="block text-ink-secondary font-semibold mb-1">
                    Plánovaný konec pronájmu <span className="text-ink-secondary font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY"
                  />
                  <p className="text-xs text-muted mt-1">
                    Nevyplněno = na dobu neurčitou. Tento termín sám neukončí nájem ani nevyúčtuje předplacený měsíc. V den vrácení použijte Ukončit pronájem a zvolte závěrečné účtování.
                  </p>
                </div>
              </div>

              {/* Místo instalace / umístění zařízení */}
              <div>
                <label className="block text-ink-secondary font-semibold mb-1">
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
                    className="w-full py-2 pl-9 pr-3 bg-surface border border-rule-strong rounded focus:border-primary focus:ring-1 focus:ring-primary text-ink text-xs shadow-2xs"
                  />
                </div>
              </div>

              {/* Řádek Předávací protokol / Dokumenty */}
              <div>
                <label className="block text-ink-secondary font-semibold mb-1 flex items-center justify-between">
                  <span>Předávací protokol / Dokumenty</span>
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
            </div>
          ) : (
            /* Zařízení je na skladě */
            <div className="pt-2 border-t border-rule">
              <div className="p-3 bg-primary-soft/60 border border-primary rounded-lg flex items-center gap-2 text-xs text-primary-ink">
                <AlertCircle className="w-4 h-4 text-primary-ink shrink-0" />
                <span>
                  Zařízení je aktuálně vedeno <strong>na skladě</strong> (nemá přiřazeného zákazníka). Pokud jej chcete pronajmout zákazníkovi, použijte tlačítko <em>„Pronajmout zákazníkovi“</em> v přehledu zařízení.
                </span>
              </div>
            </div>
          )}
          </div>

          {/* Pinned Footer */}
          <div className="px-3 py-2 border-t border-rule bg-surface-subtle flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit" disabled={isSaving} aria-busy={isSaving}
              className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Uložit změny</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
