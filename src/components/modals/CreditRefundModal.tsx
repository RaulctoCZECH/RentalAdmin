import { useDirtyForm } from '../../hooks/useDirtyForm';
import React, { useState, useRef } from 'react';
import { Banknote, X } from 'lucide-react';
import { Customer } from '../../types';

import { useApp } from '../../context/AppContext';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { getErrorMessage } from '../../utils/errors';

interface CreditRefundModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
}

export function CreditRefundModal({ isOpen, onClose, customer }: CreditRefundModalProps) {
  const { refundCredit, formatCurrency } = useApp();
  const maxAmount = Number(customer.creditBalance) || 0;

  const [amount, setAmount] = useState<string>(maxAmount.toString());
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');


  const modalRef = useRef<HTMLDivElement>(null);
  const confirmClose = useDirtyForm(modalRef, onClose, isOpen);
  useOnClickOutside(modalRef, confirmClose, isOpen);
  useOnEscape(confirmClose, isOpen);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0 || parsedAmount > maxAmount) return;

    setIsSubmitting(true);
    setError('');
    try {
      const success = await refundCredit(customer.id, {
        amount: parsedAmount,
        paymentMethod: 'cash',
        note: note.trim() || 'Vratka přeplatku',
      });
      if (success) {
        confirmClose.markClean();
        onClose();
      }
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-overlay/60 backdrop-blur-xs overflow-y-auto">
      <div ref={modalRef} role="dialog" aria-label="Vrácení přeplatku" aria-modal="true" className="bg-surface w-full max-w-2xl rounded-lg border border-rule shadow-popover flex flex-col max-h-[calc(100dvh-2rem)] my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="px-4 py-2 border-b border-rule flex items-center justify-between bg-surface-subtle">
          <div className="flex items-center gap-2 text-primary-ink">
            <Banknote className="w-3.5 h-3.5" />
            <h3 className="text-sm font-semibold text-ink">Vrátit přeplatek klientovi (VPD)</h3>
          </div>
          <button
            onClick={confirmClose}
            aria-label="Zavřít dialog"
            className="p-2 rounded-lg text-muted hover:text-ink-secondary hover:bg-surface-hover/70 transition-colors cursor-pointer min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 overflow-hidden">
          <div className="p-3 sm:p-4 space-y-3 text-xs overflow-y-auto min-h-0">
            {error && <p role="alert" className="p-3 rounded bg-danger-soft text-danger">{error}</p>}
            <div className="bg-success-soft/70 border border-success-border rounded-lg p-3 flex items-center justify-between">
              <div>
                <span className="block text-xs font-semibold text-success mb-0.5">Dostupný kredit k vrácení</span>
                <strong className="text-base tabular-nums font-bold text-success">{formatCurrency(maxAmount)}</strong>
              </div>
              <div className="text-right">
                <span className="block text-xs font-semibold text-muted mb-0.5">Klient</span>
                <strong className="text-sm font-semibold text-ink">{customer.name}</strong>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Částka k vrácení (Kč) <span className="text-danger">*</span>
              </label>
              <input
                aria-label="Částka k vrácení v Kč"
                type="number"
                min="1"
                max={maxAmount}
                step="1"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 bg-surface border border-rule-strong rounded text-xs focus:border-primary focus:outline-hidden transition-colors tabular-nums font-bold text-ink"
              />
            </div>

            <p className="p-3 rounded border border-rule bg-surface-subtle">Přeplatek se vrací pouze hotově z pokladny. Po uložení vznikne výdajový pokladní doklad (VPD).</p>
            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Číslo výdajového dokladu</label>
              <input
                type="text"
                required
                value="Přidělí se po uložení" readOnly
                className="w-full px-3 py-2 bg-surface border border-rule-strong rounded text-xs focus:border-primary focus:outline-hidden transition-colors tabular-nums font-bold text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-secondary mb-1.5">Důvod / Poznámka</label>
              <input
                type="text"
                aria-label="Důvod vrácení přeplatku"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Např. Vrácení nevyužité kauce..."
                className="w-full px-3 py-2 bg-surface border border-rule-strong rounded text-xs focus:border-primary focus:outline-hidden transition-colors"
              />
            </div>
          </div>

          <div className="px-3 py-2 border-t border-rule bg-surface-subtle flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={confirmClose}
              className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded hover:bg-surface-subtle transition-colors shadow-2xs cursor-pointer"
            >
              Zrušit
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !amount || parseFloat(amount) <= 0 || parseFloat(amount) > maxAmount}
              className="px-3 py-1.5 text-xs font-bold text-on-solid bg-primary hover:bg-primary disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors shadow-xs cursor-pointer"
            >
              Potvrdit vratku
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
