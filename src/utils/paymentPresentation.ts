import { cents } from '../../server/src/shared/money';
import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../types';

export const unassignedPaymentAmount = (tx: BankTransaction): number => {
  const allocated = (tx.allocations ?? []).reduce((total, allocation) => total + (!allocation.cancelledAt ? allocation.amount : 0), 0);
  return Math.max(0, tx.amount - allocated - Math.max(0, tx.creditAmount ?? 0));
};

export const canPairPayment = (tx: BankTransaction): boolean =>
  unassignedPaymentAmount(tx) > 0 &&
  (tx.status === 'requires_confirmation' || tx.status === 'unassigned' || tx.status === 'partially_allocated');

const INTERNAL_ID = /(?:[A-Z]+(?:-[A-Z]+)*-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:[A-Z]+(?:-[A-Z]+)*-)[0-9a-f]{20,}(?:-\d+)?|[0-9a-f]{32,}/gi;
export const hideInternalIds = (value?: string | null): string => (value || '').replace(INTERNAL_ID, 'interní záznam');
export const paymentDocumentLabel = (value?: string | null, fallback = 'Platba'): string => {
  INTERNAL_ID.lastIndex = 0;
  return value && !INTERNAL_ID.test(value) ? value : fallback;
};
export const validScheduleAllocations = (schedule: PaymentSchedule, allocations: PaymentAllocation[], transactions: BankTransaction[]) => [...new Map([...allocations, ...transactions.flatMap(t => t.allocations || [])].map(a => [a.id, a])).values()].filter(a =>
  a.paymentScheduleId === schedule.id && a.amount > 0 && !a.cancelledAt && transactions.find(t => t.id === a.bankTransactionId)?.status !== 'cancelled',
);
export function schedulePaymentMethod(schedule: PaymentSchedule, allocations: PaymentAllocation[], transactions: BankTransaction[]): string {
  const valid = validScheduleAllocations(schedule, allocations, transactions);
  const methods = new Set<'Hotovost' | 'Převod' | 'Kredit'>(
    valid.map(a => a.paymentType === 'cash' || transactions.find(t => t.id === a.bankTransactionId)?.paymentType === 'cash' ? 'Hotovost' : 'Převod'),
  );
  const allocatedCents = valid.reduce((sum, a) => sum + cents(a.amount), 0n);
  if (cents(schedule.paidAmount) > allocatedCents) {
    methods.add('Kredit');
  }
  return methods.size > 1 ? 'Kombinovaně' : [...methods][0] || '—';
}
export function lastValidPaymentDate(schedule: PaymentSchedule, allocations: PaymentAllocation[], transactions: BankTransaction[]): string | undefined {
  if (schedule.paidAmount <= 0) return undefined;
  const fromAllocations = validScheduleAllocations(schedule, allocations, transactions)
    .map(a => allocationPaymentDate(a, transactions))
    .filter(Boolean)
    .sort()
    .at(-1);
  return fromAllocations || schedule.lastPaymentDate || undefined;
}

/** Only a fully allocated payment belonging to one paid schedule shares its detail. */
export function unifiedScheduleForPayment(transaction: BankTransaction | undefined, schedules: PaymentSchedule[]): string | undefined {
  if (!transaction || transaction.status !== 'paired' || (transaction.creditAmount || 0) > 0) return undefined;
  const allocations = transaction.allocations.filter(a => a.amount > 0 && !a.cancelledAt);
  const ids = new Set(allocations.map(a => a.paymentScheduleId));
  if (ids.size !== 1 || allocations.reduce((sum, a) => sum + a.amount, 0) !== transaction.amount) return undefined;
  const schedule = schedules.find(s => s.id === allocations[0].paymentScheduleId);
  return schedule && schedule.status !== 'cancelled' && schedule.remainingAmount === 0 && schedule.paidAmount > 0 ? schedule.id : undefined;
}

/** Payments awaiting first pairing have no detail drawer of their own; they open directly in pairing. */
export function hasPaymentDetail(transaction: BankTransaction): boolean {
  if (transaction.status === 'paired' || transaction.status === 'cancelled') return true;
  if ((transaction.creditAmount ?? 0) > 0) return true;
  return (transaction.allocations?.some((a) => a.amount > 0 && !a.cancelledAt) ?? false);
}

/** Legacy PPD numbers may be stored on allocations rather than the transaction. */
export function storedPaymentDocumentNumber(transaction: BankTransaction): string | undefined {
  const direct = paymentDocumentLabel(transaction.receiptNumber, '');
  if (direct) return direct;
  const numbers = [...new Set(transaction.allocations.map(a => paymentDocumentLabel(a.receiptNumber, '')).filter(Boolean))];
  return numbers.length === 1 ? numbers[0] : undefined;
}

/** Bank transfers without a stored receipt number still have an electronic payment confirmation. */
export function paymentConfirmationNumber(transaction: BankTransaction): string | undefined {
  const stored = storedPaymentDocumentNumber(transaction);
  if (stored) return stored;
  if (
    transaction.paymentType === 'cash' ||
    transaction.status === 'cancelled' ||
    transaction.status === 'unassigned' ||
    transaction.status === 'requires_confirmation'
  ) {
    return undefined;
  }
  const year = /^\d{4}/.test(transaction.date) ? transaction.date.slice(0, 4) : String(new Date().getFullYear());
  const suffix = transaction.id.replace(/[^0-9]/g, '').slice(-4) || '1001';
  return `PD${year}${suffix}-BANKA`;
}

/** Payment date and assignment/import timestamp describe different events. */
export function allocationPaymentDate(allocation: PaymentAllocation, transactions: BankTransaction[]): string {
  return transactions.find(tx => tx.id === allocation.bankTransactionId)?.date || allocation.allocatedAt;
}
