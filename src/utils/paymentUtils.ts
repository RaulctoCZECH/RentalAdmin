import { hideInternalIds } from './paymentPresentation';
import type { BankTransaction } from '../types';

export function getPaymentDisplayNote(
  payment: BankTransaction | undefined,
  allocationNote?: string | null,
): string {
  const clientNote = payment?.clientNote?.trim() || payment?.message?.trim();
  if (clientNote) return hideInternalIds(clientNote);

  return hideInternalIds(payment?.systemNote?.trim()
    || allocationNote?.trim()
    || payment?.pairingReason?.trim()
    || '—');
}
