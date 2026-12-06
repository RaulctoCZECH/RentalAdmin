/** Dnešní kalendářní den v časovém pásmu Europe/Prague ve tvaru RRRR-MM-DD (ne UTC). */
export function todayInPrague(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Počet celých kalendářních měsíců mezi měsícem `from` (RRRR-MM-DD) a měsícem `to`. */
export function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));
}

/** Kalendářní datum YYYY-MM-DD v časovém pásmu Europe/Prague z libovolného časového razítka nebo data. */
export function pragueDateFromTimestamp(value?: string | Date | null): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? '' : todayInPrague(parsed);
  }
  return Number.isNaN(value.getTime()) ? '' : todayInPrague(value);
}

/** Odkup má na dokladu vlastní označení, v přehledech patří do měsíce splatnosti. */
export function scheduleAccountingPeriod(schedule: { period: string; dueDate: string }): string {
  return schedule.period === 'ODKUP' ? schedule.dueDate.slice(0, 7) : schedule.period;
}
