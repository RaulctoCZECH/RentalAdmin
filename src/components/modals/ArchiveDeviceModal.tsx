import { getDeviceStatusLabel } from "../../utils/formatters";
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Archive, AlertTriangle } from 'lucide-react';
import { Device } from '../../types';
import { useApp } from '../../context/AppContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { Button } from '../ui/Button';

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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  const requestClose = () => { if (!submitLock.current) void confirmClose(); };
  useOnClickOutside(modalRef, requestClose, isOpen);
  useOnEscape(requestClose, isOpen);

  if (!isOpen) return null;

  const handleArchive = async () => {
    if (submitLock.current || isSubmitting) return;
    try {
      submitLock.current = true;
      setIsSubmitting(true);
      await archiveDevice(device.id);
      if (onSuccess) onSuccess();
      confirmClose.markClean();
      onClose();
    } catch {
      // Notifikaci chyby zajišťuje aplikační vrstva.
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-overlay/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="archive-device-title" className="bg-surface rounded-panel shadow-popover border border-rule w-full max-w-md max-h-[calc(var(--viewport-h)-2rem)] flex flex-col overflow-hidden ">
        {/* Header */}
        <div className="dialog-heading border-b border-rule flex items-center justify-between bg-surface shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-control bg-warning-soft text-warning border border-warning-border">
              <Archive className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 tabIndex={-1} data-dialog-heading id="archive-device-title" className="text-base font-semibold text-ink tracking-tight">
                Archivovat zařízení
              </h2>
              <p className="text-xs text-muted tabular-nums">
                {device.code || device.internalCode || device.type}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer min-w-[2rem] min-h-[2rem] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="dialog-body flex-1 overflow-y-auto min-h-0 space-y-4 text-xs">
          <div className="px-3.5 py-2.5 bg-surface-subtle border border-rule rounded-panel space-y-1">
            <div className="font-semibold text-ink text-sm">{device.name}</div>
            <div className="text-ink-secondary tabular-nums text-xs">
              Typ: {device.type}
            </div>
            <div className="text-muted text-xs">
              Stav: <span className="font-semibold text-ink">{getDeviceStatusLabel(device.status)}</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-warning-soft/50 border border-warning-border rounded-panel text-warning">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-ink-secondary leading-relaxed">
              Zařízení bude přesunuto do archivu. Bude možné jej v budoucnu opět obnovit do stavu Skladem.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="dialog-actions border-t border-rule bg-surface flex items-center justify-between shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={requestClose}
            disabled={isSubmitting}
          >
            Zrušit
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            isLoading={isSubmitting}
            loadingText="Archivuji…"
            onClick={handleArchive}
          >
            <Archive className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Potvrdit archivaci
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
};
