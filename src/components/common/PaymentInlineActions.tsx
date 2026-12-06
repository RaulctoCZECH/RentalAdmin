import { useCan } from '../../context/AuthContext';
import { useRef, useState } from 'react';
import { Unlink } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { BankTransaction } from '../../types';
import { paymentConfirmationNumber } from '../../utils/paymentPresentation';
import { PaymentReceiptButton } from './PaymentReceiptButton';
import { PaymentCancellationNote } from './PaymentCancellationNote';
import { Button } from '../ui/Button';

/** Confirmation stays inside the shared detail instead of opening another detail dialog. */
export function PaymentInlineActions({ transaction, onDone, onSavingChange, disabled }: { transaction: BankTransaction; onDone: () => void; onSavingChange: (saving: boolean) => void; disabled: boolean }) {
  const { cancelCashPayment, unpairBankPayment, formatCurrency } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const cash = transaction.paymentType === 'cash';
  const canManage = useCan()(cash ? 'payments.cancel' : 'payments.reallocate') && transaction.status !== 'cancelled';
  const hasReceipt = Boolean(paymentConfirmationNumber(transaction));
  if (!canManage && !hasReceipt) return null;
  return (
    <div className="space-y-2.5 border-t border-rule pt-2.5">
      {!confirming && (
        <div className="flex flex-wrap items-center gap-2">
          <PaymentReceiptButton transaction={transaction} onOpen={onDone} disabled={disabled} />
          {canManage && !confirming && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} className="ml-auto gap-1.5" onClick={() => setConfirming(true)}>
              <Unlink className="size-3.5 shrink-0" aria-hidden="true" />
              {cash ? 'Stornovat PPD' : 'Odpárovat platbu'}
            </Button>
          )}
        </div>
      )}
      {canManage && confirming && (
        <div className="min-w-0 space-y-2 rounded-control border border-rule bg-surface-subtle/40 p-2.5">
          <p className="text-xs text-ink-secondary leading-relaxed">
            <strong className="font-medium text-ink">
              {cash ? 'Stornovat PPD' : 'Odpárovat platbu'} za <span className="tabular-nums">{formatCurrency(transaction.amount)}</span>?
            </strong>{' '}
            Zruší se všechny její úhrady i nevyužitý kredit.
          </p>
          <PaymentCancellationNote value={note} onChange={setNote} disabled={saving} unpair={!cash} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => { setNote(''); setConfirming(false); }}
            >
              Zpět
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={disabled || !note.trim()}
              isLoading={saving}
              loadingText={cash ? 'Stornuji…' : 'Odpárovávám…'}
              onClick={async () => {
                if (saveLock.current || disabled) return;
                saveLock.current = true;
                setSaving(true);
                onSavingChange(true);
                try { if (await (cash ? cancelCashPayment(transaction.id, note) : unpairBankPayment(transaction.id, note))) onDone(); }
                finally { saveLock.current = false; setSaving(false); onSavingChange(false); }
              }}
            >
              {cash ? 'Potvrdit storno' : 'Potvrdit odpárování'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
