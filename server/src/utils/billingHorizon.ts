import { todayInPrague } from '../shared/dates.js';

export const MAX_FORWARD_MONTHS = 1;

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function periodOf(year: number, monthIndex: number): string {
  return new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 7);
}

export function currentBillingPeriod(now: Date = new Date()): string {
  return todayInPrague(now).slice(0, 7);
}

/** Nejzazší období, na které se smí předepisovat nebo přijímat platba (aktuální měsíc + 1). */
export function maxBillingPeriod(now: Date = new Date()): string {
  const [year, month] = todayInPrague(now).split('-').map(Number);
  return periodOf(year, month - 1 + MAX_FORWARD_MONTHS);
}

/** Speciální období (např. 'ODKUP') horizontem neomezujeme. */
export function isPeriodBeyondHorizon(period: string, now: Date = new Date()): boolean {
  return PERIOD_PATTERN.test(period) && period > maxBillingPeriod(now);
}
