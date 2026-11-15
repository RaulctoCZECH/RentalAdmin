import './modal-workspace.css';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { todayInPrague, monthsBetween } from '../../../server/src/shared/dates';
import { getErrorMessage } from '../../utils/errors';
import React, { useState, useRef, useMemo } from 'react';
import {
  X,
  HardDrive,
  UserCheck,
  FileText,
  CheckCircle2,
  Hash,
  AlertCircle,
  Calculator,
  Info
} from 'lucide-react';
import { Customer, HandoverProtocol, DocumentType } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';
import { FileDropzone, DropzoneSecondaryButton, AttachedDocument } from '../common/FileDropzone';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { matchesSearch } from '../../utils/search';

interface AssignDeviceToCustomerModalProps {
  customer: Customer;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AssignDeviceToCustomerModal: React.FC<AssignDeviceToCustomerModalProps> = ({
  customer,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { devices, assignDeviceToCustomer, formatCurrency } = useApp();
  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  // Stock devices available for assignment
  const stockDevices = devices.filter((d) => d.status === 'available' || d.status === 'Skladem' || d.status === 'in_stock');
  const [deviceQuery, setDeviceQuery] = useState('');
  const matchingDevices = stockDevices.filter(d => matchesSearch(deviceQuery, d.name, d.code, d.serialNumber, d.type));

  // Check if customer already has an existing device with an assigned VS
  const existingCustDevice = devices.find((d) => d.customerId === customer.id && d.vs);
  const existingCustomerVs = customer.variableSymbol || existingCustDevice?.vs;

  const generateUniqueVs = () => {
    const existingVsSet = new Set(devices.map((d) => d.vs).filter(Boolean));
    for (let i = 0; i < 50; i++) {
      let candidate = '';
      const cleanIc = customer?.ic?.replace(/\D/g, '');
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

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    ''
  );

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);

  const [startDate, setStartDate] = useState(todayInPrague);
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const monthsBack = startDate ? monthsBetween(startDate, todayInPrague()) : 0;
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>(selectedDevice?.monthlyRent || 5000);
  const [dueDay, setDueDay] = useState<number | string>(selectedDevice?.dueDay ? Math.min(28, Math.max(1, selectedDevice.dueDay)) : 15);
  const [vs, setVs] = useState<string>(
    existingCustomerVs || generateUniqueVs()
  );
  const [isExistingVs, setIsExistingVs] = useState<boolean>(Boolean(existingCustomerVs));
  const [location, setLocation] = useState('');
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

  // Attached documents state (multi-upload)
  const [docCategory, setDocCategory] = useState<DocumentType>('handover_protocol');
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);

  // When selected device changes, update default rent and dueDay
  const handleDeviceChange = (devId: string) => {
    setSelectedDeviceId(devId);
    const dev = devices.find((d) => d.id === devId);
    if (dev) {
      if (dev.monthlyRent !== undefined) setMonthlyRent(dev.monthlyRent);
      if (dev.dueDay !== undefined) setDueDay(Math.min(28, Math.max(1, dev.dueDay)));
    }
  };

  const generateNewVs = () => {
    setVs(generateUniqueVs());
    setIsExistingVs(false);
  };

  if (!isOpen) return null;

  const handleAddFile = (file: File, category: DocumentType) => {
    const reader = new FileReader();
    reader.onload = () => {
      setAttachedDocs((prev) => [
        ...prev,
        {
          id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: `${(file.size / 1024).toFixed(1)} kB`,
          category,
          file,
          fileDataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateSampleProtocol = () => {
    const custName = customer.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 15);
    const devCode = selectedDevice?.code || selectedDevice?.id || 'DEV';
    setAttachedDocs((prev) => [
      ...prev,
      {
        id: `SAMPLE-${Date.now()}`,
        name: `Predavaci_protokol_${devCode}_${custName}.pdf`,
        size: '248.5 kB',
        category: 'handover_protocol',
      },
    ]);
  };

  const handleRemoveDoc = (index: number) => {
    setAttachedDocs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDocCategory = (index: number, category: DocumentType) => {
    setAttachedDocs((prev) =>
      prev.map((doc, idx) => (idx === index ? { ...doc, category } : doc))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId || isSubmitting) return;
    setSubmitError(null);
    if (monthsBack > 12 && !confirmBackfill) {
      setSubmitError('Potvrďte zpětné doúčtování, nebo opravte datum začátku.');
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

    setIsSubmitting(true);
    try {
      await assignDeviceToCustomer(selectedDeviceId, {
        customerId: customer.id,
        startDate: startDate || todayInPrague(),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        vs: vs ? vs.trim() : '',
        location: cleanLocation,
        protocol: protocols[0],
        protocols,
        firstMonthMode: isProratedNeeded ? firstMonthMode : 'full',
        allowBackfill: monthsBack > 12 ? confirmBackfill : undefined,
      });

      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="workspace-drawer-overlay">
      <div ref={modalRef} role="dialog" aria-label="Přiřadit zařízení ze skladu" aria-modal="true" className="workspace-drawer">
        {/* Header */}
        <div className="dialog-heading px-5 py-4 border-b border-rule flex items-start justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-ink tracking-tight">
                Přiřadit skladové zařízení zákazníkovi
              </h3>
              <p className="text-xs text-muted mt-0.5 tabular-nums truncate">
                Nájemce: <strong className="text-ink font-medium">{customer.name}</strong> ({customer.email || '—'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="dialog-body flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-surface text-xs min-h-0">
          {stockDevices.length === 0 ? (
            <div className="dialog-body  text-center space-y-2 bg-warning-soft/50 border border-warning-border rounded-lg text-warning">
              <AlertCircle className="w-7 h-7 text-warning mx-auto" />
              <div className="font-semibold text-sm text-ink">V centrálním skladu není žádné volné zařízení</div>
              <p className="text-xs text-ink-secondary max-w-md mx-auto">
                Žádné zařízení momentálně není skladem. Pro přiřazení nejprve vytvořte nové zařízení v sekci Zařízení.
              </p>
            </div>
          ) : (
            <>
              {/* Select device from stock */}
              <div>
                <label htmlFor="assign-to-cust-device-select" className="block text-ink-secondary font-semibold mb-1.5">
                  Výběr volného zařízení ze skladu <span className="text-danger">*</span>
                </label>
                <input id="assign-to-cust-device-query" aria-label="Hledat zařízení ve skladu" placeholder="Název, kód nebo sériové číslo" value={deviceQuery} onChange={e => setDeviceQuery(e.target.value)} className="w-full px-3 py-2 mb-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:ring-1 focus:ring-primary text-ink" />
                <select
                  id="assign-to-cust-device-select"
                  required
                  value={selectedDeviceId ?? ''}
                  onChange={(e) => handleDeviceChange(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink text-xs font-semibold cursor-pointer"
                >
                  <option value="">Vyberte zařízení ze skladu</option>
                  {matchingDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({formatCurrency(d.monthlyRent)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Selected Device Summary */}
              {selectedDevice && (
                <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-lg flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <HardDrive className="w-4 h-4 text-muted shrink-0" />
                    <div className="min-w-0">
                      <span className="font-semibold text-ink text-sm block truncate">{selectedDevice.name}</span>
                      <div className="text-xs text-muted tabular-nums">
                        Typ: {selectedDevice.type}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 bg-surface-raised border border-rule text-ink-secondary rounded-md font-medium text-xs shrink-0">
                    Skladem
                  </span>
                </div>
              )}

              {/* Contract parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Start date */}
                <div>
                  <label htmlFor="assign-to-cust-start-date" className="block text-ink-secondary font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-danger">*</span>
                  </label>
                  <CzechDateInput
                    id="assign-to-cust-start-date"
                    required
                    value={startDate ?? ''}
                    onChange={(value) => { if (value !== startDate) setConfirmBackfill(false); setStartDate(value); }}
                  />
                  {monthsBack > 1 && <div role="status" className="mt-1.5 p-2.5 bg-warning-soft/60 border border-warning-border rounded-md text-xs text-warning">
                    Začátek je o {monthsBack} měsíců v minulosti. Vznikne až {monthsBack + 1} předpisů po {formatCurrency(Number(monthlyRent) || 0)} podle režimu prvního měsíce a data konce.
                    {monthsBack > 12 && <label className="mt-1.5 flex items-start gap-1.5 font-semibold cursor-pointer">
                      <input type="checkbox" checked={confirmBackfill} onChange={(event) => setConfirmBackfill(event.target.checked)} />
                      <span>Potvrzuji zpětné doúčtování.</span>
                    </label>}
                  </div>}
                </div>

                {/* End date */}
                <div>
                  <label htmlFor="assign-to-cust-end-date" className="block text-ink-secondary font-semibold mb-1">
                    Konec pronájmu <span className="text-muted font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
                    id="assign-to-cust-end-date"
                    value={endDate ?? ''}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY (neurčito)"
                  />
                </div>

                {/* Monthly Rent */}
                <div>
                  <label htmlFor="assign-to-cust-monthly-rent" className="block text-ink-secondary font-semibold mb-1">
                    Měsíční nájem bez DPH (Kč) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="assign-to-cust-monthly-rent"
                      type="number"
                      required
                      min={0}
                      step="1"
                      value={monthlyRent ?? ''}
                      onChange={handleMonthlyRentChange}
                      onBlur={handleMonthlyRentBlur}
                      className="w-full pl-3 pr-8 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink tabular-nums text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-ink-secondary font-medium">Kč</span>
                  </div>
                </div>

                {/* Due Day */}
                <div>
                  <label htmlFor="assign-to-cust-due-day" className="block text-ink-secondary font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-danger">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="assign-to-cust-due-day"
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay ?? ''}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="w-full pl-3 pr-14 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink tabular-nums text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-ink-secondary font-medium text-xs">. den</span>
                  </div>
                </div>

                {/* VS */}
                <div className="col-span-full p-3.5 bg-surface-subtle border border-rule rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="assign-to-cust-vs" className="text-ink font-semibold text-xs">
                      Variabilní symbol (VS) <span className="text-danger">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={generateNewVs}
                      className="text-xs text-primary-ink hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Hash className="w-3 h-3" /> Vygenerovat nový
                    </button>
                  </div>
                  <input
                    id="assign-to-cust-vs"
                    type="text"
                    required
                    maxLength={10}
                    value={vs ?? ''}
                    onChange={(e) => {
                      setVs(e.target.value.replace(/\D/g, ''));
                      setIsExistingVs(false);
                    }}
                    className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink tabular-nums text-sm font-semibold"
                  />
                  <div>
                    {isExistingVs ? (
                      <p className="text-xs text-ink-secondary flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-primary-ink shrink-0" />
                        <span>Použit stávající VS zákazníka (všechny pronájmy hradí pod jedním VS).</span>
                      </p>
                    ) : (
                      <p className="text-xs text-ink-secondary flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                        <span>Vygenerován nový číselný VS smlouvy.</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* ---------------------------------------------------------- */}
              {/* Způsob účtování prvního (neúplného) měsíce                  */}
              {/* ---------------------------------------------------------- */}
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

              {/* Location */}
              <div>
                <label htmlFor="assign-to-cust-location" className="block text-ink-secondary font-semibold mb-1">
                  Místo instalace u klienta ({customer.name})
                </label>
                <input
                  id="assign-to-cust-location"
                  type="text"
                  placeholder={`např. ${[customer.street, customer.city].filter(Boolean).join(', ') || customer.address || 'Kancelář, Pobočka...'}`}
                  value={location ?? ''}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-rule-strong rounded-md focus:border-primary focus:outline-hidden text-ink text-xs"
                />
              </div>

              {/* Předávací protokol Box */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-ink-secondary" />
                    <span className="font-semibold text-ink-secondary">Předávací protokol / Dokumenty</span>
                  </div>
                  <span className="text-xs text-muted">PDF, obrázky</span>
                </div>

                <div>
                  <FileDropzone
                    variant="compact"
                    files={attachedDocs}
                    onAddFile={handleAddFile}
                    onRemoveFile={handleRemoveDoc}
                    onUpdateCategory={handleUpdateDocCategory}
                    category={docCategory}
                    onCategoryChange={(cat) => setDocCategory(cat)}
                    accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.avif"
                    maxSizeMb={10}
                    label="Nahrát podepsaný soubor (PDF, obrázky)"
                    formatHint="PDF, obrázky (max. 10 MB)"
                    actionButton={
                      <DropzoneSecondaryButton onClick={handleGenerateSampleProtocol}>
                        + Vložit vzorový protokol
                      </DropzoneSecondaryButton>
                    }
                  />
                </div>
              </div>
            </>
          )}
          </div>

          {/* Footer */}
          {submitError && <p role="alert" className="px-5 py-2 text-xs text-danger bg-danger-soft border-t border-danger-border">{submitError}</p>}
          <div className="payment-balance-strip tabular-nums">
            <div><span>Měsíční nájem</span><strong>{formatCurrency(Number(monthlyRent) || 0)}</strong></div>
            {isProratedNeeded && <div><span>První měsíc</span><strong>{firstMonthMode === 'free' ? 'Zdarma' : firstMonthMode === 'full' ? 'Celý měsíc' : 'Poměrná část'}</strong></div>}
          </div>
          <div className="dialog-actions px-5 py-3.5 border-t border-rule bg-surface flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-control hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={isSubmitting || stockDevices.length === 0 || !selectedDeviceId}
              className="px-4 py-1.5 text-xs font-semibold text-on-solid bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:pointer-events-none rounded-control transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Aktivovat pronájem a přiřadit</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
