import { todayInPrague } from '../shared/dates.js';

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
