import React, { useState } from 'react';
import { X, AlertTriangle, Archive, Calendar, Users, HardDrive } from 'lucide-react';
import { Device } from '../../types';
import { useApp } from '../../context/AppContext';
import { CzechDateInput } from '../common/CzechDateInput';

interface TerminateLeaseModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const TerminateLeaseModal: React.FC<TerminateLeaseModalProps> = ({
  device,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { customers, terminateLease, formatDate, formatCurrency } = useApp();
  const [returnDate, setReturnDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const customer = customers.find((c) => c.id === device.customerId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await terminateLease(device.id, returnDate, note.trim() || undefined);
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error('[TerminateLeaseModal] Error terminating lease:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-amber-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded bg-amber-100 text-amber-800">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Ukončení pronájmu & přesun na sklad
              </h3>
              <p className="text-xs text-slate-500">
                Zařízení: <strong className="text-slate-800">{device.name}</strong>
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

        {/* Content Form */}
        <form onSubmit={handleSubmit}>
          <div className="p-6 space-y-4 text-xs">
            {/* Device and Customer Summary */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-400" /> Současný nájemce:
                </span>
                <span className="font-bold text-slate-900">{customer?.name || 'Neznámý'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" /> Měsíční nájem:
                </span>
                <span className="font-mono font-bold text-slate-900">{formatCurrency(device.monthlyRent)}</span>
              </div>
            </div>

            {/* Info Callout */}
            <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg text-blue-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-[11px] text-blue-800">
                <AlertTriangle className="w-3.5 h-3.5 text-blue-600" /> Co se stane po ukončení pronájmu:
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] text-blue-700 pl-1">
                <li>Zruší se vazba na zákazníka a stav zařízení se přepne na <strong>"Skladem"</strong>.</li>
                <li>Zařízení přestane od následujícího měsíce generovat nové předpisy.</li>
                <li>Kompletní dosavadní historie předpisů a plateb zůstane plně zachována.</li>
              </ul>
            </div>

            {/* Return date */}
            <div>
              <label className="block text-slate-700 font-semibold mb-1">
                Datum vrácení / ukončení pronájmu <span className="text-rose-500">*</span>
              </label>
              <CzechDateInput
                required
                value={returnDate}
                onChange={setReturnDate}
              />
            </div>

            {/* Reason / Note */}
            <div>
              <label className="block text-slate-700 font-semibold mb-1">
                Důvod vrácení / stav při převzetí (nepovinné)
              </label>
              <textarea
                rows={2}
                placeholder="např. Řádné ukončení smlouvy, zařízení v pořádku převzato do centrálního skladu."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-blue-500 focus:outline-hidden text-slate-800 text-xs"
              />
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
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded transition-colors shadow-xs flex items-center gap-1.5"
            >
              <Archive className="w-4 h-4" />
              <span>Potvrdit ukončení a převést na sklad</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
