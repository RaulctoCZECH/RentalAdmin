import React, { useState } from 'react';
import {
  X,
  HardDrive,
  UserCheck,
  Calendar,
  FileText,
  CheckCircle2,
  Trash2,
  Hash,
  FileUp,
  Building,
  AlertCircle,
  Plus
} from 'lucide-react';
import { Customer, HandoverProtocol } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';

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

  // Stock devices available for assignment
  const stockDevices = devices.filter((d) => d.status === 'Skladem' || !d.customerId);

  // Check if customer already has an existing device with an assigned VS
  const existingCustDevice = devices.find((d) => d.customerId === customer.id && d.vs);
  const existingCustomerVs = existingCustDevice?.vs;

  const generateUniqueVs = () => {
    const existingVsSet = new Set(devices.map((d) => d.vs).filter(Boolean));
    for (let i = 0; i < 50; i++) {
      let candidate = '';
      if (customer && customer.ic && customer.ic.length >= 6) {
        const prefix = Math.floor(10 + Math.random() * 90);
        candidate = `${prefix}${customer.ic.slice(0, 6)}`;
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
    stockDevices.length > 0 ? stockDevices[0].id : ''
  );

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId);

  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState<number | string>(selectedDevice?.monthlyRent || 5000);
  const [dueDay, setDueDay] = useState<number | string>(selectedDevice?.dueDay ? Math.min(28, Math.max(1, selectedDevice.dueDay)) : 15);
  const [vs, setVs] = useState<string>(
    existingCustomerVs || generateUniqueVs()
  );
  const [isExistingVs, setIsExistingVs] = useState<boolean>(Boolean(existingCustomerVs));
  const [location, setLocation] = useState('');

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

  // Handover protocol state
  const [protocolFile, setProtocolFile] = useState<{
    fileName: string;
    fileSize: string;
    docNumber: string;
    fileType: 'pdf' | 'docx' | 'image';
    note?: string;
  } | null>(null);

  const [docNumberInput, setDocNumberInput] = useState(
    `PP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [protocolNote, setProtocolNote] = useState('');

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

  const handleSimulatedFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const ext = file.name.split('.').pop()?.toLowerCase();
      let fileType: 'pdf' | 'docx' | 'image' = 'pdf';
      if (ext === 'docx' || ext === 'doc') fileType = 'docx';
      else if (['jpg', 'jpeg', 'png'].includes(ext || '')) fileType = 'image';

      setProtocolFile({
        fileName: file.name,
        fileSize: `${(file.size / 1024).toFixed(1)} kB`,
        docNumber: docNumberInput,
        fileType,
        note: protocolNote,
      });
    }
  };

  const handleGenerateSampleProtocol = () => {
    const custName = customer.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 15);
    const devCode = selectedDevice?.code || selectedDevice?.id || 'DEV';
    setProtocolFile({
      fileName: `Predavaci_protokol_${devCode}_${custName}.pdf`,
      fileSize: '248.5 kB',
      docNumber: docNumberInput,
      fileType: 'pdf',
      note: 'Podepsáno oběma stranami při fyzickém předání zařízení nájemci.',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId) return;

    let finalProtocol: HandoverProtocol | undefined = undefined;
    if (protocolFile) {
      finalProtocol = {
        fileName: protocolFile.fileName,
        fileSize: protocolFile.fileSize,
        docNumber: protocolFile.docNumber || docNumberInput,
        fileType: protocolFile.fileType,
        uploadedAt: new Date().toISOString().slice(0, 10),
        note: (protocolNote && protocolNote.trim() !== '') ? protocolNote.trim() : (protocolFile.note || undefined),
      };
    }

    const cleanLocation = location && location.trim() !== '' ? location.trim() : undefined;
    const cleanEndDate = endDate && endDate.trim() !== '' ? endDate.trim() : undefined;

    try {
      await assignDeviceToCustomer(selectedDeviceId, {
        customerId: customer.id,
        startDate: startDate || new Date().toISOString().slice(0, 10),
        endDate: cleanEndDate,
        monthlyRent: Math.max(0, Number(monthlyRent) || 0),
        dueDay: Math.min(28, Math.max(1, Number(dueDay) || 15)),
        vs: vs ? vs.trim() : '',
        location: cleanLocation,
        protocol: finalProtocol,
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error('[AssignDeviceToCustomerModal] Error assigning device:', err);
    }
  };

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
                Přiřadit skladové zařízení zákazníkovi
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Nájemce: <strong className="text-slate-800">{customer.name}</strong> (E-mail: {customer.email || '—'})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {stockDevices.length === 0 ? (
            <div className="p-6 text-center space-y-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
              <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
              <div className="font-bold text-sm">V centrálním skladu není žádné volné zařízení</div>
              <p className="text-xs text-amber-700 max-w-md mx-auto">
                Všechna zařízení jsou aktuálně pronajata nebo v servisu. Pro přiřazení nejprve vytvořte nové zařízení v sekci Zařízení.
              </p>
            </div>
          ) : (
            <>
              {/* Select device from stock */}
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Výběr volného zařízení ze skladu <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={selectedDeviceId ?? ''}
                  onChange={(e) => handleDeviceChange(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 text-xs font-semibold"
                >
                  {stockDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({formatCurrency(d.monthlyRent)}/měs.)
                    </option>
                  ))}
                </select>
              </div>

              {/* Selected Device Summary */}
              {selectedDevice && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <HardDrive className="w-4 h-4 text-slate-500 shrink-0" />
                    <div>
                      <span className="font-bold text-slate-900">{selectedDevice.name}</span>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Typ: {selectedDevice.type}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-medium text-[11px] shrink-0">
                    Skladem
                  </span>
                </div>
              )}

              {/* Contract parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Start date */}
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Datum začátku pronájmu <span className="text-rose-500">*</span>
                  </label>
                  <CzechDateInput
                    required
                    value={startDate ?? ''}
                    onChange={setStartDate}
                  />
                </div>

                {/* End date */}
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Konec pronájmu <span className="text-slate-400 font-normal">(nepovinné)</span>
                  </label>
                  <CzechDateInput
                    value={endDate ?? ''}
                    onChange={setEndDate}
                    placeholder="DD. MM. YYYY (neurčito)"
                  />
                </div>

                {/* Monthly Rent */}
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
                      value={monthlyRent ?? ''}
                      onChange={handleMonthlyRentChange}
                      onBlur={handleMonthlyRentBlur}
                      className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 font-mono text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-slate-400 font-medium">Kč</span>
                  </div>
                </div>

                {/* Due Day */}
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Den splatnosti v měsíci (1–28) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={1}
                      max={28}
                      step="1"
                      value={dueDay ?? ''}
                      onChange={handleDueDayChange}
                      onBlur={handleDueDayBlur}
                      className="w-full pl-3 pr-14 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 font-mono text-xs font-semibold"
                    />
                    <span className="absolute right-3 top-2 text-slate-400 font-medium text-xs">. den</span>
                  </div>
                </div>

                {/* VS */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-700 font-semibold">
                      Variabilní symbol (VS) <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={generateNewVs}
                      className="text-[11px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                    >
                      <Hash className="w-3 h-3" /> Vygenerovat nový
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={vs ?? ''}
                    onChange={(e) => {
                      setVs(e.target.value.replace(/\D/g, ''));
                      setIsExistingVs(false);
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 font-mono text-xs font-bold text-blue-700"
                  />
                  <div className="mt-1">
                    {isExistingVs ? (
                      <p className="text-[10px] text-blue-700 flex items-center gap-1 font-medium bg-blue-50 p-1.5 rounded border border-blue-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Použit stávající VS zákazníka (všechny pronájmy hradí pod jedním VS).</span>
                      </p>
                    ) : (
                      <p className="text-[10px] text-emerald-700 flex items-center gap-1 font-medium bg-emerald-50 p-1.5 rounded border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>První pronájem zákazníka — vygenerován nový unikátní VS smlouvy.</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Location */}
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Místo instalace u klienta ({customer.name})
                </label>
                <input
                  type="text"
                  placeholder={`např. ${[customer.street, customer.city].filter(Boolean).join(', ') || customer.address || 'Kancelář, Pobočka...'}`}
                  value={location ?? ''}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 text-xs"
                />
              </div>

              {/* Předávací protokol Box */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span className="font-bold text-slate-900">Předávací protokol</span>
                  </div>
                  <span className="text-[11px] text-slate-500">PDF / DOCX</span>
                </div>

                {protocolFile ? (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 bg-emerald-100 text-emerald-800 rounded font-bold uppercase text-[10px]">
                        {protocolFile.fileType}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 text-xs">{protocolFile.fileName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Doklad č.: {protocolFile.docNumber} • Velikost: {protocolFile.fileSize}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProtocolFile(null)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition-colors"
                      title="Odstranit soubor"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 text-[11px] font-medium mb-1">
                          Číslo předávacího protokolu
                        </label>
                        <input
                          type="text"
                          value={docNumberInput ?? ''}
                          onChange={(e) => setDocNumberInput(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-800 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 text-[11px] font-medium mb-1">
                          Poznámka k předání
                        </label>
                        <input
                          type="text"
                          placeholder="např. Předáno včetně příslušenství a návodu"
                          value={protocolNote ?? ''}
                          onChange={(e) => setProtocolNote(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-800 text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <label className="flex-1 w-full border border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 p-3 rounded-lg text-center cursor-pointer transition-colors flex items-center justify-center gap-2">
                        <FileUp className="w-4 h-4 text-blue-600" />
                        <span className="text-slate-600 font-medium">Nahrát podepsaný soubor (PDF, DOCX)</span>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,image/*"
                          onChange={handleSimulatedFileUpload}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={handleGenerateSampleProtocol}
                        className="w-full sm:w-auto px-3 py-3 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-[11px] font-semibold transition-colors shrink-0"
                      >
                        + Vložit vzorový protokol
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Footer */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={stockDevices.length === 0 || !selectedDeviceId}
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none rounded transition-colors shadow-xs flex items-center gap-1.5"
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
