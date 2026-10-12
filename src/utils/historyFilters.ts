import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../types';

export type PaymentMethodFilter = 'all' | 'cash' | 'bank';

export const isCashAllocation = (allocation: PaymentAllocation, transactions: BankTransaction[]): boolean =>
  allocation.paymentType === 'cash' || transactions.some((tx) => tx.id === allocation.bankTransactionId && tx.paymentType === 'cash');

export const matchesScheduleMethod = (
  schedule: PaymentSchedule,
  filter: PaymentMethodFilter,
  allocations: PaymentAllocation[],
  transactions: BankTransaction[],
): boolean => {
  if (filter === 'all') return true;
  const payments = allocations.filter((allocation) => allocation.paymentScheduleId === schedule.id && transactions.find(tx => tx.id === allocation.bankTransactionId)?.status !== 'cancelled');
  if (filter === 'cash') return payments.some((payment) => isCashAllocation(payment, transactions));
  // U dosud neuhrazeného předpisu není metoda uložena; zůstává v bankovním/pending přehledu.
  return payments.length === 0 || payments.some((payment) => !isCashAllocation(payment, transactions));
};
