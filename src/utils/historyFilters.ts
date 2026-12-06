import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../types';
import { validScheduleAllocations } from './paymentPresentation';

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
  const payments = validScheduleAllocations(schedule, allocations, transactions);
  if (filter === 'cash') return payments.some((payment) => isCashAllocation(payment, transactions));
  // Kreditově uhrazený předpis bez bankovní alokace nepatří do filtru „Bankovní převod“.
  return (payments.length === 0 && schedule.paidAmount <= 0) || payments.some((payment) => !isCashAllocation(payment, transactions));
};
