import { sql } from 'drizzle-orm';
import { paymentSchedules } from '../db/schema.js';
import { todayInPrague } from '../shared/dates.js';

export { scheduleAccountingPeriod } from '../shared/dates.js';

export const accountingPeriodSql = sql<string>`case when ${paymentSchedules.period} = 'ODKUP'
  then left(${paymentSchedules.dueDate}::text, 7) else ${paymentSchedules.period} end`;

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function currentBillingPeriod(now: Date = new Date()): string {
  return todayInPrague(now).slice(0, 7);
}

/** Předepisovat a přijímat úhrady lze nejvýše za aktuální měsíc. */
export function maxBillingPeriod(now: Date = new Date()): string {
  return currentBillingPeriod(now);
}

/** Speciální období (např. 'ODKUP') horizontem neomezujeme. */
export function isPeriodBeyondHorizon(period: string, now: Date = new Date()): boolean {
  return PERIOD_PATTERN.test(period) && period > maxBillingPeriod(now);
}
