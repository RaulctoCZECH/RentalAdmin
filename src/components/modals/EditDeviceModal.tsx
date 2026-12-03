import { useCan } from '../../context/AuthContext';
import './device-workspace.css';
import { DeviceTypeSelect } from '../common/DeviceTypeSelect';
import { useBlurValidation } from '../../hooks/useBlurValidation';
import { equipmentSchema } from '../../../server/src/shared/contracts';
import { formatFileSize, getDeviceStatusLabel, wholeCrownsError } from '../../utils/formatters';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Check,
  Edit,
  Save,
  HardDrive,
  MapPin,
  AlertCircle
} from 'lucide-react';
import { Device, DeviceType, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape, useFocusTrap } from '../../hooks/useDismiss';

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
  const can = useCan();
  const { updateDevice, customers, addToast } = useApp();

  // Basic device fields
  const [name, setName] = useState(device.name);
  const [type, setType] = useState<DeviceType>(device.type);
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
  const saveLock = useRef(false);
  const hasDeviceChanges = () => name.trim() !== device.name.trim()
    || type !== device.type
    || attachedDocs.some(doc => Boolean(doc.file))
    || (isAssigned && (
      Number(monthlyRent) !== Number(device.monthlyRent || 0)
      || Number(dueDay) !== (device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15)
      || startDate !== (device.startDate || new Date().toISOString().slice(0, 10))
      || endDate !== (device.endDate || '')
      || location.trim() !== (device.location || '').trim()
    ));
  const confirmClose = useDirtyForm(modalRef, () => { if (!saveLock.current) onClose(); }, isOpen, hasDeviceChanges);

  // Sync state when device prop changes
  useEffect(() => {
    if (device) {
      setName(device.name);
      setType(device.type);

      setCode(device.code || '');
      setSerialNumber(device.serialNumber || '');
      setMonthlyRent(device.monthlyRent || 0);
      setDueDay(device.dueDay ? Math.min(28, Math.max(1, device.dueDay)) : 15);
      setStartDate(device.startDate || new Date().toISOString().slice(0, 10));
      setEndDate(device.endDate || '');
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

    }
  }, [device, isOpen]);

  useOnClickOutside(modalRef, () => { if (!saveLock.current) void confirmClose(); }, isOpen);
  useOnEscape(() => { if (!saveLock.current) void confirmClose(); }, isOpen);
  useFocusTrap(modalRef, isOpen);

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
  const [formError, setFormError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState('');
  const reportFieldError = (field: string, message: string) => {
    setErrorField(field);
    setFormError(message);
  };
  const errorFor = (field: string) => formError && errorField === field ? formError : undefined;
  const describedBy = (field: 'name' | 'monthlyPrice' | 'customer' | 'type' | 'startDate' | 'endDate', hint?: string) =>
    [hint, errorFor(field) && 'device-form-error', (field === 'name' || field === 'monthlyPrice') && validation.errors[field] && `device-${field}-error`].filter(Boolean).join(' ') || undefined;
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLock.current) return;
    setFormError(null);
    setErrorField('');
    if (!hasDeviceChanges()) {
      confirmClose.markClean();
      onClose();
      return;
    }
    if (!name.trim()) {
      reportFieldError('name', 'Zadejte název zařízení.');
      return;
    }
    if (!type.trim()) {
      reportFieldError('type', 'Vyberte typ zařízení.');
      return;
    }
    if (isAssigned && can('rentals.finance')) {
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
    }

    const finalType = type;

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
      vs: isAssigned ? (assignedCustomer?.variableSymbol || device.vs) : device.vs,
      handoverProtocol: isAssigned ? firstProtocol : undefined,
    };

    saveLock.current = true;
    setIsSaving(true);
    try {
      await updateDevice(updated, attachedDocs.filter(doc => Boolean(doc.file && doc.fileDataUrl)).map(doc => ({ fileName: doc.name, fileUrl: doc.fileDataUrl!, documentType: doc.category })));
      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch {
      // AppContext displays the error; keep the form and its edits open.
    } finally { saveLock.current = false; setIsSaving(false); }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={modalRef}
        role="dialog" aria-label="Úprava zařízení"
        aria-modal="true"
        className="workspace-drawer device-workspace"
      >
        {/* Header */}
        <div className="dialog-heading   border-b border-rule flex items-center justify-between bg-surface shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <Edit className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Úprava údajů zařízení
              </h3>
              <p className="text-xs text-muted tabular-nums">
                {getDeviceStatusLabel(device.status)}
                {isAssigned && assignedCustomer && (
                  <span className="text-ink-secondary font-sans font-medium">; {assignedCustomer.name}</span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer min-w-[2rem] min-h-[2rem] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form noValidate onBlurCapture={validation.onBlur} onChangeCapture={validation.onChange} onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {formError && <p id="device-form-error" role="alert" className="px-5 pt-2.5 text-xs text-danger">{formError}</p>}
          {Object.entries(validation.errors).filter(([, message]) => Boolean(message)).map(([field, message]) => <p key={field} id={`device-${field}-error`} role="alert" className="px-5 pt-2.5 text-xs text-danger">{message}</p>)}
          <div className="dialog-body flex-1 overflow-y-auto  space-y-4 text-xs min-h-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Název a typ zařízení */}
          <div>
            <label htmlFor="edit-device-name" className="block text-ink-secondary font-semibold mb-1">
              Název zařízení <span className="text-danger">*</span>
            </label>
            <input
              id="edit-device-name"
              data-initial-focus
              type="text"
              name="name" aria-invalid={Boolean(validation.errors.name || errorFor('name'))} aria-describedby={describedBy('name')} value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Např. Canon imageRUNNER ADVANCE DX C5860i"
              className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary text-ink text-xs font-semibold"
            />
          </div>


            <DeviceTypeSelect id="edit-device-type-input" ariaInvalid={Boolean(errorFor('type'))} ariaDescribedBy={describedBy('type')} value={type} onChange={value => { setType(value); confirmClose.markDirty(); }} />
            <div className="col-span-full device-evidence">
              <span>Kód zařízení: <strong>{device.code || device.internalCode || 'Neuveden'}</strong></span>
              <span>Sériové číslo: <strong>{device.serialNumber || 'Neuvedeno'}</strong></span>
            </div>
          </div>

          {/* 4. NÁJEMNÍ SEKCE (Zobrazena pouze pokud je zařízení pronajato) */}
          {isAssigned ? (
            <div className="device-section space-y-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-rule">
                <span className="font-semibold text-ink flex items-center gap-1.5 text-xs">
                  <HardDrive className="w-3.5 h-3.5 text-ink-secondary" />
                  Parametry aktivního pronájmu
                </span>
                {assignedCustomer && (
                  <span className="text-xs font-semibold text-ink-secondary bg-surface-raised border border-rule px-2 py-0.5 rounded-md">
                    {assignedCustomer.name}
                  </span>
                )}
              </div>

              {/* Řádek: Měsíční nájem bez DPH (Kč) * & Den splatnosti v měsíci (1–28) * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="edit-device-monthly-rent" className="block text-ink-secondary font-semibold mb-1">
                    Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="edit-device-monthly-rent"
                      type="number"
                      required
                      min={0}
                      step="1"
                      name="monthlyPrice" disabled={!can('rentals.finance')} aria-invalid={Boolean(validation.errors.monthlyPrice || errorFor('monthlyPrice'))} aria-describedby={describedBy('monthlyPrice')} value={monthlyRent}
                      onChange={handleMonthlyRentChange}

                      className="w-full pl-3 pr-8 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary text-ink tabular-nums text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-secondary font-medium select-none">
                      Kč
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="edit-device-due-day" className="block text-ink-secondary font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
                  </label>
                  <div className="relative flex rounded-md border border-rule-strong bg-surface focus-within:ring-1 focus-within:ring-primary focus-within:border-primary overflow-hidden">
                    <input
                      id="edit-device-due-day"
                      disabled={!can('rentals.finance')}
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="flex-1 pl-3 pr-2 py-2 bg-transparent border-0 focus:outline-hidden tabular-nums font-semibold text-ink min-w-0"
                    />
                    <span className="inline-flex items-center px-3 bg-surface-subtle border-l border-rule text-ink-secondary text-xs font-medium select-none">
                      . den
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <p className="font-semibold text-ink-secondary mb-1">VS zákazníka</p>
                <p className="text-sm font-semibold text-ink tabular-nums">{assignedCustomer?.variableSymbol || device.vs || '—'}</p>
                <p className="text-xs text-muted mt-1">Symbol patří zákazníkovi a je společný pro všechny jeho pronájmy. Změna je na kartě zákazníka. Vystavené předpisy a doklady si nechávají původní VS.</p>
              </div>
              {/* Řádek: Datum začátku pronájmu * & Konec pronájmu (nepovinné) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="edit-device-start-date" className="block text-ink-secondary font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-danger">*</span>
                  </label>
                  <CzechDateInput
                    id="edit-device-start-date"
                    aria-invalid={Boolean(errorFor('startDate'))}
                    aria-describedby={describedBy('startDate')}
                    disabled={!can('rentals.finance')}
                    required
                    value={startDate}
                    onChange={setStartDate}
                  />
                </div>

                <div>
                  <label htmlFor="edit-device-end-date" className="block text-ink-secondary font-semibold mb-1">
                    Plánovaný konec pronájmu
                  </label>
                  <CzechDateInput
                    id="edit-device-end-date"
                    aria-invalid={Boolean(errorFor('endDate'))}
                    aria-describedby={describedBy('endDate')}
                    disabled={!can('rentals.finance')}
                    value={endDate}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY"
                  />
                  <p className="text-xs text-muted mt-1">
                    Nevyplněno = na dobu neurčitou. Pro vrácení použijte Ukončit pronájem.
                  </p>
                </div>
              </div>

              {/* Místo instalace */}
              <div>
                <label htmlFor="edit-device-location" className="block text-ink-secondary font-semibold mb-1">
                  Místo instalace
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="edit-device-location"
                    type="text"
                    name="installationAddress" disabled={!can('rentals.edit')}
                    autoComplete="street-address"
                    placeholder="Např. Kancelář 2. patro, Sklad hala B, Pobočka Brno..."
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full py-2 pl-9 pr-3 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary text-ink text-xs"
                  />
                </div>
              </div>

              {/* Řádek Předávací protokol / Dokumenty */}
              <div>
                <label className="block text-ink-secondary font-semibold mb-1.5 flex items-center justify-between">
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
            <div className="p-3.5 bg-surface-subtle border border-rule rounded-lg flex items-center gap-2.5 text-xs text-ink-secondary">
              <AlertCircle className="w-4 h-4 text-primary-ink shrink-0" />
              <span>
                {device.status === 'sold'
                  ? 'Zařízení bylo prodáno. Zde upravujete pouze jeho evidenční údaje; údaje prodeje a historie úhrad zůstávají zachovány.'
                  : device.archivedAt || ['archived', 'retired', 'Vyřazeno'].includes(device.status)
                    ? 'Zařízení je archivované. Zde upravujete evidenční údaje; před dalším pronájmem je nejprve obnovte na sklad.'
                    : 'Zařízení je na skladě bez aktivního nájmu. Nový pronájem zahájíte akcí Přiřadit zákazníkovi v kartě zařízení.'}
              </span>
            </div>
          )}
          </div>

          {/* Pinned Footer */}
          <div className="dialog-actions   border-t border-rule bg-surface flex items-center justify-between shrink-0">
            <button
              type="button"
              disabled={isSaving}
              onClick={confirmClose}
              className="px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit" disabled={isSaving} aria-busy={isSaving}
              className="px-4 py-2 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover rounded-md transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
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
