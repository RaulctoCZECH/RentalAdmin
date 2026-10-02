import type { BankTransaction } from '../types';

export function getPaymentDisplayNote(
  payment: BankTransaction | undefined,
  allocationNote?: string | null,
): string {
  const clientNote = payment?.clientNote?.trim() || payment?.message?.trim();
  if (clientNote) return clientNote;

  return payment?.systemNote?.trim()
    || allocationNote?.trim()
    || payment?.pairingReason?.trim()
    || '—';
}
