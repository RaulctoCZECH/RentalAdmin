import { z } from 'zod';
import { dateOnlySchema, sourceMoneySchema } from './contracts.js';
import { cents, prorate, type MoneyInput } from './money.js';
export const settlementExpectationSchema = z.object({
  scheduled: sourceMoneySchema,
  remaining: sourceMoneySchema,
}).strict();

export type SettlementExpectation = z.input<typeof settlementExpectationSchema>;

/** Whole-crown settlement, rounded half up exactly once (existing business rule). */
export function terminationRentCents(
  monthlyPrice: MoneyInput,
  quantity: number,
  mode: 'end_of_month' | 'prorated' | 'none',
  returnedDate: Date,
  startDate?: string,
  firstMonthMode: 'prorated' | 'full' | 'free' = 'prorated',
): bigint {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(returnedDate.getTime())) throw new Error('Invalid settlement inputs');
  if (mode === 'none') return 0n;
  const full = cents(monthlyPrice) * BigInt(quantity);
  if (full < 0n) throw new Error('Invalid monthly price');
  const days = new Date(Date.UTC(returnedDate.getUTCFullYear(), returnedDate.getUTCMonth() + 1, 0)).getUTCDate();
  const returnedDay = returnedDate.toISOString().slice(0, 10);
  if (startDate && dateOnlySchema.parse(startDate) > returnedDay) throw new Error('Invalid settlement interval');
  const sameMonth = startDate?.slice(0, 7) === returnedDay.slice(0, 7);
  const startDay = sameMonth ? Number(startDate.slice(8, 10)) : 1;
  const numerator = mode === 'prorated'
    ? returnedDate.getUTCDate() - startDay + 1
    : (sameMonth && firstMonthMode !== 'full' ? days - startDay + 1 : days);
  return prorate(full, numerator, days * 100) * 100n;
}
/** Display compatibility; never used for writes. */
export function calculateTerminationRent(
  monthlyPrice: number,
  quantity: number,
  mode: 'end_of_month' | 'prorated' | 'none',
  returnedDate: Date,
  startDate?: string,
  firstMonthMode: 'prorated' | 'full' | 'free' = 'prorated',
): number {
  return Number(terminationRentCents(monthlyPrice, quantity, mode, returnedDate, startDate, firstMonthMode)) / 100;
}
