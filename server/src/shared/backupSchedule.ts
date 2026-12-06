export const BACKUP_TIMEZONE = 'Europe/Prague';
export const BACKUP_WEEKDAY = 1; // Monday
export const BACKUP_HOUR = 4;
export const BACKUP_MINUTE = 0;
export const RETAIN_WEEKLY_ZIPS = 5;
export const RETAIN_MANUAL_ZIPS = 5;
export const STALE_BACKUP_HOURS = 192;

export type ServerBackupKind = 'automatic' | 'manual';
export type BackupKind = ServerBackupKind | 'uploaded';

const WEEKDAY_MAP: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const pragueFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BACKUP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function pragueCalendarDate(timestamp = Date.now()) {
  const parts = pragueFormatter.formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: WEEKDAY_MAP[get('weekday')] ?? 1,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

export function pragueLocalToUtc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  let guess = targetAsUtc - 3600_000;
  for (let i = 0; i < 4; i += 1) {
    const p = pragueCalendarDate(guess);
    const shownAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = targetAsUtc - shownAsUtc;
    if (diff === 0) return guess;
    guess += diff;
  }
  return guess;
}

function addDaysUtcDate(year: number, month: number, day: number, deltaDays: number) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function formatSlotKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function currentScheduleSlot(now = Date.now()): { slotKey: string; scheduledAt: string } {
  const p = pragueCalendarDate(now);
  const daysSinceMonday = (p.weekday + 6) % 7;
  let monday = addDaysUtcDate(p.year, p.month, p.day, -daysSinceMonday);
  let scheduledMs = pragueLocalToUtc(monday.year, monday.month, monday.day, BACKUP_HOUR, BACKUP_MINUTE, 0);
  if (now < scheduledMs) {
    monday = addDaysUtcDate(monday.year, monday.month, monday.day, -7);
    scheduledMs = pragueLocalToUtc(monday.year, monday.month, monday.day, BACKUP_HOUR, BACKUP_MINUTE, 0);
  }
  return {
    slotKey: formatSlotKey(monday.year, monday.month, monday.day),
    scheduledAt: new Date(scheduledMs).toISOString(),
  };
}

export function nextScheduledBackupAt(now = Date.now()): string {
  const current = currentScheduleSlot(now);
  const [y, m, d] = current.slotKey.split('-').map(Number);
  const nextMonday = addDaysUtcDate(y, m, d, 7);
  return new Date(pragueLocalToUtc(nextMonday.year, nextMonday.month, nextMonday.day, BACKUP_HOUR, BACKUP_MINUTE, 0)).toISOString();
}

export function isValidBackupZipName(value: unknown): value is string {
  return typeof value === 'string' && /^rental-(?:(?:manual|uploaded)-)?[0-9TZA-Fa-f-]+\.zip$/.test(value);
}

export function inferBackupKind(filename: unknown, explicitKind?: unknown): BackupKind {
  if (explicitKind === 'automatic' || explicitKind === 'manual' || explicitKind === 'uploaded') {
    return explicitKind;
  }
  if (typeof filename === 'string') {
    if (filename.startsWith('rental-manual-')) return 'manual';
    if (filename.startsWith('rental-uploaded-')) return 'uploaded';
  }
  return 'automatic';
}
