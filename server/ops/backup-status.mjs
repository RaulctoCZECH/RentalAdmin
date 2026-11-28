import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const BACKUP_TIMEZONE = 'Europe/Prague';
export const BACKUP_WEEKDAY = 1; // Monday
export const BACKUP_HOUR = 4;
export const BACKUP_MINUTE = 0;
export const RETAIN_WEEKLY_ZIPS = 5;
export const RETAIN_ENCRYPTED_BACKUPS = 14;
export const STALE_BACKUP_HOURS = 192;

export const backupStatusFile = 'backup-status.json';
export const stages = { createdAt: STALE_BACKUP_HOURS, verifiedAt: STALE_BACKUP_HOURS };

const WEEKDAY_MAP = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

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
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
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

/** Convert a wall-clock time in Europe/Prague (respecting CET/CEST and DST shifts) to UTC epoch ms. */
export function pragueLocalToUtc(year, month, day, hour = 0, minute = 0, second = 0) {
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

function addDaysUtcDate(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function formatSlotKey(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Return the active Monday 04:00 Europe/Prague slot that is <= now. */
export function currentScheduleSlot(now = Date.now()) {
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

/** Return the next Monday 04:00:00 Europe/Prague ISO timestamp strictly after `now`. */
export function nextScheduledBackupAt(now = Date.now()) {
  const current = currentScheduleSlot(now);
  const [y, m, d] = current.slotKey.split('-').map(Number);
  const nextMonday = addDaysUtcDate(y, m, d, 7);
  return new Date(pragueLocalToUtc(nextMonday.year, nextMonday.month, nextMonday.day, BACKUP_HOUR, BACKUP_MINUTE, 0)).toISOString();
}

export function isValidBackupZipName(value) {
  return typeof value === 'string' && /^rental-[0-9TZA-Fa-f-]+\.zip$/.test(value);
}

export function isValidEncryptedBackupName(value) {
  return typeof value === 'string' && /^rental-[0-9TZA-Fa-f-]+\.backup$/.test(value);
}

export function staleBackupStages(state, now = Date.now()) {
  return Object.entries(stages).filter(([field, hours]) => {
    const age = now - Date.parse(state?.[field]);
    return !Number.isFinite(age) || age < 0 || age > hours * 3600000;
  }).map(([field]) => field);
}

export function weeklyBackupDue(state, now = Date.now()) {
  if (!state || !isValidBackupZipName(state.filename)) return true;
  const createdMs = Date.parse(state.createdAt);
  if (!Number.isFinite(createdMs) || createdMs > now) return true;
  const slot = currentScheduleSlot(now);
  if (typeof state.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.slotKey)) {
    return state.slotKey < slot.slotKey;
  }
  return createdMs < Date.parse(slot.scheduledAt);
}

export function computeNextRetentionHistory(existingHistory, newEntry, maxWeeks = RETAIN_WEEKLY_ZIPS) {
  const current = Array.isArray(existingHistory) ? existingHistory.filter((item) => item && isValidBackupZipName(item.filename)) : [];
  const sameSlotReplaced = current.filter((item) => item.slotKey === newEntry.slotKey && item.filename !== newEntry.filename);
  const distinct = current.filter((item) => item.slotKey !== newEntry.slotKey && item.filename !== newEntry.filename);
  const sorted = [newEntry, ...distinct].sort((a, b) => {
    const slotCmp = String(b.slotKey ?? '').localeCompare(String(a.slotKey ?? ''));
    if (slotCmp !== 0) return slotCmp;
    return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
  });
  const limit = Math.max(1, maxWeeks);
  const kept = sorted.slice(0, limit);
  const evicted = [...sameSlotReplaced, ...sorted.slice(limit)];
  return { kept, evicted };
}

function validIsoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

export function normalizeBackupState(raw, now = Date.now()) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const filename = isValidBackupZipName(src.filename) ? src.filename : null;
  const createdAt = validIsoDate(src.createdAt);
  const verifiedAt = validIsoDate(src.verifiedAt);
  const verifiedBackupAt = validIsoDate(src.verifiedBackupAt);
  const integrityVerifiedAt = validIsoDate(src.integrityVerifiedAt);
  const hasExplicitRestoreField = Object.hasOwn(src, 'restoreVerifiedAt');
  const restoreVerifiedAt = hasExplicitRestoreField
    ? validIsoDate(src.restoreVerifiedAt)
    : (verifiedAt && verifiedBackupAt === createdAt ? verifiedAt : null);
  const remoteVerifiedAt = validIsoDate(src.remoteVerifiedAt);
  const verifiedBackupFilename = isValidBackupZipName(src.verifiedBackupFilename)
    ? src.verifiedBackupFilename
    : (!hasExplicitRestoreField && verifiedBackupAt && verifiedBackupAt === createdAt ? filename : null);

  const rawHistory = Array.isArray(src.history) ? src.history : [];
  const normalizedHistory = rawHistory
    .filter((entry) => entry && isValidBackupZipName(entry.filename) && validIsoDate(entry.createdAt) && Number.isSafeInteger(entry.size) && entry.size > 0)
    .slice(0, RETAIN_WEEKLY_ZIPS)
    .map((entry) => ({
      filename: entry.filename,
      ...(isValidEncryptedBackupName(entry.backupFile) ? { backupFile: entry.backupFile } : {}),
      slotKey: typeof entry.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.slotKey)
        ? entry.slotKey
        : currentScheduleSlot(Date.parse(entry.createdAt)).slotKey,
      createdAt: entry.createdAt,
      size: entry.size,
      sha256: typeof entry.sha256 === 'string' ? entry.sha256 : null,
      integrityVerifiedAt: validIsoDate(entry.integrityVerifiedAt),
      restoreVerifiedAt: validIsoDate(entry.restoreVerifiedAt),
      managedAttachments: Number.isSafeInteger(entry.managedAttachments) ? entry.managedAttachments : null,
      embeddedAttachments: Number.isSafeInteger(entry.embeddedAttachments) ? entry.embeddedAttachments : null,
      externalUrls: Number.isSafeInteger(entry.externalUrls) ? entry.externalUrls : null,
    }));

  if (normalizedHistory.length === 0 && filename && createdAt && Number.isSafeInteger(src.size) && src.size > 0) {
    normalizedHistory.push({
      filename,
      slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey)
        ? src.slotKey
        : currentScheduleSlot(Date.parse(createdAt)).slotKey,
      createdAt,
      size: src.size,
      sha256: typeof src.sha256 === 'string' ? src.sha256 : null,
      integrityVerifiedAt: integrityVerifiedAt ?? (verifiedBackupAt === createdAt ? verifiedAt : null),
      restoreVerifiedAt,
      managedAttachments: Number.isSafeInteger(src.managedAttachments) ? src.managedAttachments : null,
      embeddedAttachments: Number.isSafeInteger(src.embeddedAttachments) ? src.embeddedAttachments : null,
      externalUrls: Number.isSafeInteger(src.externalUrls) ? src.externalUrls : null,
    });
  }

  const verifiedBackupRetained = Boolean(
    verifiedBackupFilename && normalizedHistory.some((item) => item.filename === verifiedBackupFilename),
  );

  const failure = ['create', 'attachments', 'zip', 'integrity', 'restore', 'remote', 'cleanup'].includes(src.failure)
    ? src.failure
    : null;

  const rawAttempt = src.lastAttempt && typeof src.lastAttempt === 'object' ? src.lastAttempt : null;
  const lastAttempt = rawAttempt && validIsoDate(rawAttempt.at) && ['success', 'failed'].includes(rawAttempt.status)
    ? {
        at: rawAttempt.at,
        status: rawAttempt.status,
        stage: typeof rawAttempt.stage === 'string' ? rawAttempt.stage : null,
        message: typeof rawAttempt.message === 'string' ? rawAttempt.message : null,
        missingAttachments: Array.isArray(rawAttempt.missingAttachments)
          ? rawAttempt.missingAttachments.filter((item) => typeof item === 'string')
          : [],
      }
    : (createdAt || failure)
      ? {
          at: failure ? (validIsoDate(src.updatedAt) ?? createdAt ?? new Date(now).toISOString()) : createdAt,
          status: failure ? 'failed' : 'success',
          stage: failure,
          message: null,
          missingAttachments: [],
        }
      : null;

  return {
    createdAt,
    slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey)
      ? src.slotKey
      : createdAt
        ? currentScheduleSlot(Date.parse(createdAt)).slotKey
        : null,
    verifiedAt,
    verifiedBackupAt,
    verifiedBackupFilename,
    verifiedBackupRetained,
    integrityVerifiedAt,
    restoreVerifiedAt,
    remoteVerifiedAt,
    nextScheduledAt: nextScheduledBackupAt(now),
    size: Number.isSafeInteger(src.size) && src.size > 0 ? src.size : null,
    sha256: typeof src.sha256 === 'string' ? src.sha256 : null,
    filename,
    failure,
    lastAttempt,
    externalAttachments: Number.isSafeInteger(src.externalAttachments) ? src.externalAttachments : null,
    managedAttachments: Number.isSafeInteger(src.managedAttachments) ? src.managedAttachments : null,
    embeddedAttachments: Number.isSafeInteger(src.embeddedAttachments) ? src.embeddedAttachments : null,
    externalUrls: Number.isSafeInteger(src.externalUrls) ? src.externalUrls : null,
    history: normalizedHistory,
  };
}

export async function readBackupState(directory) {
  try {
    return JSON.parse(await readFile(path.join(directory, backupStatusFile), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}
