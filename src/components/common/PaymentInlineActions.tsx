import { useState } from 'react';
import { AlertTriangle, Unlink } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { BankTransaction } from '../../types';
import { Button } from '../ui/Button';

/** Confirmation stays inside the shared detail instead of opening another detail dialog. */
export function PaymentInlineActions({ transaction, onDone }: { transaction: BankTransaction; onDone: () => void }) {
  const { cancelCashPayment, unpairBankPayment, formatCurrency } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  if (transaction.status === 'cancelled') return null;
  const cash = transaction.paymentType === 'cash';
  if (!confirming) {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-rule-strong rounded-md hover:text-danger hover:bg-danger-soft hover:border-danger-border transition-colors cursor-pointer"
        onClick={() => setConfirming(true)}
      >
        <Unlink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{cash ? 'Stornovat PPD' : 'Odpárovat platbu'}</span>
      </button>
    );
  }
  return (
    <div className="w-full flex flex-col gap-2.5 bg-warning-soft border border-warning-border rounded-md p-3">
      <div className="flex items-start gap-2 text-xs text-ink-secondary leading-relaxed">
        <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          {cash ? 'Stornovat celý PPD' : 'Odpárovat celou platbu'}{' '}
          <strong className="text-ink tabular-nums">{formatCurrency(transaction.amount)}</strong>? Zruší se všechny její úhrady i nevyužitý kredit.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={saving}
          onClick={() => setConfirming(false)}
        >
          Zpět
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          isLoading={saving}
          loadingText={cash ? 'Stornuji…' : 'Odpárovávám…'}
          onClick={async () => {
            setSaving(true);
            try { if (await (cash ? cancelCashPayment(transaction.id) : unpairBankPayment(transaction.id))) onDone(); }
            finally { setSaving(false); }
          }}
        >
          {cash ? 'Potvrdit storno' : 'Potvrdit odpárování'}
        </Button>
      </div>
    </div>
  );
}
