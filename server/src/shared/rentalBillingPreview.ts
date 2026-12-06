import { dateOnlySchema } from './contracts.js';
import { todayInPrague } from './dates.js';
import { cents, decimal, prorate } from './money.js';

export type FirstMonthMode = 'prorated' | 'full' | 'free';

export interface RentalBillingInput {
  startDate: string;
  endDate?: string;
  monthlyPrice: string;
  billingDayInMonth: number;
  firstMonthMode?: FirstMonthMode;
}

function nextMonth(period: string): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

export function calculateRentalBilling(input: RentalBillingInput, throughDate = todayInPrague()) {
  const { startDate, endDate, billingDayInMonth, firstMonthMode = 'prorated' } = input;
  dateOnlySchema.parse(startDate);
  dateOnlySchema.parse(throughDate);
  if (endDate && dateOnlySchema.parse(endDate) < startDate) throw new Error('Invalid rental interval');
  const fullAmount = cents(input.monthlyPrice);
  if (fullAmount < 0n || fullAmount % 100n !== 0n) throw new Error('Nájemné musí být v celých korunách.');
  if (!Number.isInteger(billingDayInMonth) || billingDayInMonth < 1 || billingDayInMonth > 28) throw new Error('Invalid billing day');

  const startPeriod = startDate.slice(0, 7);
  const endPeriod = endDate?.slice(0, 7);
  const firstMonthFree = !startDate.endsWith('-01') && firstMonthMode === 'free';
  const firstPeriod = firstMonthFree ? nextMonth(startPeriod) : startPeriod;
  const lastPeriod = (endDate && endDate < throughDate ? endDate : throughDate).slice(0, 7);
  const periods = [];
  for (let period = firstPeriod; period <= lastPeriod; period = nextMonth(period)) {
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(5, 7));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const isStartPeriod = period === startPeriod;
    const periodStartDate = isStartPeriod ? startDate : `${period}-01`;
    const periodEndDate = period === endPeriod && endDate ? endDate : `${period}-${daysInMonth}`;
    const billedDays = Number(periodEndDate.slice(8)) - Number(periodStartDate.slice(8)) + 1;
    const prorated = billedDays < daysInMonth && !(isStartPeriod && firstMonthMode === 'full');
    const scheduledAmount = decimal(prorated ? prorate(fullAmount, billedDays, daysInMonth * 100) * 100n : fullAmount);
    const regularDueDate = `${period}-${String(billingDayInMonth).padStart(2, '0')}`;
    periods.push({
      period, periodMonth: month, periodYear: year, periodStartDate, periodEndDate,
      dueDate: regularDueDate < periodStartDate ? periodStartDate : regularDueDate,
      billedDays, daysInMonth, prorated, scheduledAmount,
    });
  }
  return { periods, firstMonthFree, firstPeriod };
}

export function rentalBillingPreview(input: RentalBillingInput, today = todayInPrague()) {
  const { periods, firstMonthFree, firstPeriod } = calculateRentalBilling(input, today);
  const startingInFuture = input.startDate > today;
  const first = periods[0] ?? (firstPeriod > today.slice(0, 7)
    ? calculateRentalBilling(input, `${firstPeriod}-28`).periods[0]
    : undefined);
  return { first, firstMonthFree, startingInFuture, createdCount: startingInFuture ? 0 : periods.length };
}
