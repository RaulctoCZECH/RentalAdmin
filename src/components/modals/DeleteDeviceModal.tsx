import { getDeviceStatusLabel } from "../../utils/formatters";
import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, AlertTriangle } from 'lucide-react';
import { Device } from '../../types';
import { useApp } from '../../context/AppContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';

interface DeleteDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const DeleteDeviceModal: React.FC<DeleteDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { deleteDevice } = useApp();

  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const handleDelete = () => {
    deleteDevice(device.id);
    if (onSuccess) onSuccess();
    confirmClose.markClean();
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div ref={modalRef} role="dialog" aria-modal="true" className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between bg-rose-50/70 shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1 rounded bg-rose-100 text-rose-700">
              <Trash2 className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Vyřadit / Odstranit zařízení
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                {device.code || device.id}
              </p>
            </div>
          </div>
          <button
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
            <div className="font-bold text-slate-900 text-sm">{device.name}</div>
            <div className="text-slate-600 font-mono text-xs">
              Typ: {device.type}
            </div>
            <div className="text-slate-500 text-xs">
              Stav: <span className="font-semibold text-slate-800">{getDeviceStatusLabel(device.status)}</span>
            </div>
          </div>

          <div className="flex items-start gap-2 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">
              Opravdu si přejete toto zařízení vyřadit z evidence? Zařízení bude trvale odebráno ze skladu.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={confirmClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Zrušit
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-destructive hover:bg-destructive-hover rounded transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Potvrdit vyřazení</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
