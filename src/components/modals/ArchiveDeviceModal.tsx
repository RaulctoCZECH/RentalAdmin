import { getDeviceStatusLabel } from "../../utils/formatters";
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Archive, AlertTriangle } from 'lucide-react';
import { Device } from '../../types';
import { useApp } from '../../context/AppContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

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

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const handleArchive = async () => {
    try {
      setIsSubmitting(true);
      await archiveDevice(device.id, reason);
      if (onSuccess) onSuccess();
      confirmClose.markClean();
    onClose();
    } catch {
      // Notifikaci chyby zajišťuje aplikační vrstva.
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-modal="true" className="bg-surface rounded-lg shadow-popover border border-rule w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between bg-warning-soft/70 shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1 rounded bg-warning-soft text-warning">
              <Archive className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Archivovat zařízení
              </h3>
              <p className="text-xs text-muted tabular-nums">
                {device.code || device.id}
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

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          <div className="p-3 bg-surface-subtle border border-rule rounded-lg space-y-1">
            <div className="font-bold text-ink text-sm">{device.name}</div>
            <div className="text-ink-secondary tabular-nums text-xs">
              Typ: {device.type}
            </div>
            <div className="text-muted text-xs">
              Stav: <span className="font-semibold text-ink">{getDeviceStatusLabel(device.status)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-ink-secondary font-semibold mb-1">Důvod archivace / vyřazení</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 border border-rule-strong rounded focus:border-primary focus:ring-1 focus:ring-primary"
            >
              <option value="scrapped_damage">Sešrotováno - poškozeno</option>
              <option value="lost">Ztráta</option>
              <option value="other">Jiný důvod</option>
            </select>
          </div>

          <div className="flex items-start gap-2 p-3 bg-warning-soft border border-warning-border rounded-lg text-warning">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">
              Zařízení bude přesunuto do archivu. Bude možné jej v budoucnu opět obnovit do stavu Skladem.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-3 py-2 border-t border-rule bg-surface-subtle flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={confirmClose}
            className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors cursor-pointer"
          >
            Zrušit
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleArchive}
            className="px-3 py-1.5 text-xs font-semibold text-on-solid bg-warning-solid hover:bg-warning-solid rounded transition-colors shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Archive className="w-4 h-4" />
            <span>Potvrdit archivaci</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
