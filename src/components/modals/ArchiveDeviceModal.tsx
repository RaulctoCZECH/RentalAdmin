import React, { useState } from 'react';
import { X, Archive, AlertTriangle } from 'lucide-react';
import { Device } from '../../types';
import { useApp } from '../../context/AppContext';

interface ArchiveDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const ArchiveDeviceModal: React.FC<ArchiveDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { archiveDevice } = useApp();
  const [reason, setReason] = useState<string>('other');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleArchive = async () => {
    try {
      setIsSubmitting(true);
      await archiveDevice(device.id, reason);
      if (onSuccess) onSuccess();
      onClose();
    } catch {
      // Notifikaci chyby zajišťuje aplikační vrstva.
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-amber-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded bg-amber-100 text-amber-700">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Archivovat zařízení
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {device.code || device.id}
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

        {/* Body */}
        <div className="p-6 space-y-4 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="font-bold text-slate-900 text-sm">{device.name}</div>
            <div className="text-slate-600 font-mono text-[11px]">
              Typ: {device.type}
            </div>
            <div className="text-slate-500 text-[11px]">
              Stav: <span className="font-semibold text-slate-800">{device.status}</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-slate-700 font-semibold mb-1">Důvod archivace / vyřazení</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            >
              <option value="sold_to_customer">Prodáno zákazníkovi</option>
              <option value="scrapped_damage">Sešrotováno - poškozeno</option>
              <option value="lost">Ztráta</option>
              <option value="other">Jiný důvod</option>
            </select>
          </div>

          <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-[11px] leading-relaxed">
              Zařízení bude přesunuto do archivu. Bude možné jej v budoucnu opět obnovit do stavu Skladem.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors"
          >
            Zrušit
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleArchive}
            className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50"
          >
            <Archive className="w-4 h-4" />
            <span>Potvrdit archivaci</span>
          </button>
        </div>
      </div>
    </div>
  );
};
