import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const BACKUP_TIMEZONE = 'Europe/Prague';
export const BACKUP_WEEKDAY = 1; // Monday
export const BACKUP_HOUR = 4;
export const BACKUP_MINUTE = 0;
export const RETAIN_WEEKLY_ZIPS = 5;
export const RETAIN_MANUAL_ZIPS = 5;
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
  return typeof value === 'string' && /^rental-(?:(?:manual|uploaded)-)?[0-9TZA-Fa-f-]+\.zip$/.test(value);
}

export function isValidEncryptedBackupName(value) {
  return typeof value === 'string' && /^rental-[0-9TZA-Fa-f-]+\.backup$/.test(value);
}

export function inferBackupKind(filename, explicitKind) {
  if (explicitKind === 'automatic' || explicitKind === 'manual' || explicitKind === 'uploaded') {
    return explicitKind;
  }
  if (typeof filename === 'string') {
    if (filename.startsWith('rental-manual-')) return 'manual';
    if (filename.startsWith('rental-uploaded-')) return 'uploaded';
  }
  return 'automatic';
}

export function staleBackupStages(state, now = Date.now()) {
  return Object.entries(stages).filter(([field, hours]) => {
    const age = now - Date.parse(state?.[field]);
    return !Number.isFinite(age) || age < 0 || age > hours * 3600000;
  }).map(([field]) => field);
}

export function weeklyBackupDue(state, now = Date.now()) {
  if (!state || !isValidBackupZipName(state.filename) || inferBackupKind(state.filename) !== 'automatic') return true;
  const createdMs = Date.parse(state.createdAt);
  if (!Number.isFinite(createdMs) || createdMs > now) return true;
  const slot = currentScheduleSlot(now);
  if (typeof state.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.slotKey)) {
    return state.slotKey < slot.slotKey;
  }
  return createdMs < Date.parse(slot.scheduledAt);
}

function validIsoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function safeNonNegativeInt(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeSchemaVersion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Number.isSafeInteger(raw.migrationCount) || raw.migrationCount < 0) return null;
  return {
    migrationCount: raw.migrationCount,
    latestMigration: typeof raw.latestMigration === 'string' ? raw.latestMigration.slice(0, 120) : null,
  };
}

function normalizeSummaryCounts(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const customers = safeNonNegativeInt(raw.customers);
  const payments = safeNonNegativeInt(raw.payments);
  const schedules = safeNonNegativeInt(raw.schedules);
  const documents = safeNonNegativeInt(raw.documents);
  const migrations = safeNonNegativeInt(raw.migrations);
  if (customers === null && payments === null && schedules === null && documents === null && migrations === null) {
    return null;
  }
  return {
    ...(customers !== null ? { customers } : {}),
    ...(payments !== null ? { payments } : {}),
    ...(schedules !== null ? { schedules } : {}),
    ...(documents !== null ? { documents } : {}),
    ...(migrations !== null ? { migrations } : {}),
  };
}

export function normalizeHistoryEntry(entry) {
  if (!entry || !isValidBackupZipName(entry.filename) || !validIsoDate(entry.createdAt) || !Number.isSafeInteger(entry.size) || entry.size <= 0) {
    return null;
  }
  const kind = inferBackupKind(entry.filename, entry.kind);
  const uploadedAt = kind === 'uploaded' ? validIsoDate(entry.uploadedAt) ?? validIsoDate(entry.recordedAt) ?? entry.createdAt : validIsoDate(entry.uploadedAt);
  const recordedAt = validIsoDate(entry.recordedAt) ?? uploadedAt ?? entry.createdAt;
  const slotKey = kind === 'automatic'
    ? (typeof entry.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.slotKey)
      ? entry.slotKey
      : currentScheduleSlot(Date.parse(entry.createdAt)).slotKey)
    : null;
  const originalFilename = typeof entry.originalFilename === 'string' && entry.originalFilename.trim()
    ? entry.originalFilename.trim().slice(0, 180)
    : null;

  return {
    filename: entry.filename,
    kind,
    ...(isValidEncryptedBackupName(entry.backupFile) ? { backupFile: entry.backupFile } : {}),
    ...(originalFilename ? { originalFilename } : {}),
    slotKey,
    createdAt: entry.createdAt,
    recordedAt,
    ...(uploadedAt ? { uploadedAt } : {}),
    size: entry.size,
    sha256: typeof entry.sha256 === 'string' ? entry.sha256 : null,
    format: entry.format === 'rental-full-zip-v2' || entry.format === 'rental-pg-zip-v1' ? entry.format : null,
    appVersion: typeof entry.appVersion === 'string' ? entry.appVersion.slice(0, 40) : null,
    schemaVersion: normalizeSchemaVersion(entry.schemaVersion),
    integrityVerifiedAt: validIsoDate(entry.integrityVerifiedAt),
    restoreVerifiedAt: validIsoDate(entry.restoreVerifiedAt),
    managedAttachments: safeNonNegativeInt(entry.managedAttachments),
    embeddedAttachments: safeNonNegativeInt(entry.embeddedAttachments),
    externalUrls: safeNonNegativeInt(entry.externalUrls),
    counts: normalizeSummaryCounts(entry.counts),
  };
}

function compareRecordedDesc(a, b) {
  const recCmp = String(b.recordedAt ?? b.createdAt ?? '').localeCompare(String(a.recordedAt ?? a.createdAt ?? ''));
  if (recCmp !== 0) return recCmp;
  return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
}

function resolveRetentionLimits(limitsOrMaxWeeks) {
  if (typeof limitsOrMaxWeeks === 'number') {
    return {
      automatic: Math.max(1, limitsOrMaxWeeks),
      manual: RETAIN_MANUAL_ZIPS,
    };
  }
  const src = limitsOrMaxWeeks && typeof limitsOrMaxWeeks === 'object' ? limitsOrMaxWeeks : {};
  return {
    automatic: Math.max(1, Number.isSafeInteger(src.automatic) ? src.automatic : RETAIN_WEEKLY_ZIPS),
    manual: Math.max(1, Number.isSafeInteger(src.manual) ? src.manual : RETAIN_MANUAL_ZIPS),
  };
}

/**
 * Compute updated retention history partitioned cleanly by server backup kind (`automatic` / `manual`).
 * Legacy `uploaded` items are excluded from user history without ever being put into `evicted` (so files on disk stay untouched).
 */
export function computeNextRetentionHistory(existingHistory, newEntry, limitsOrMaxWeeks = RETAIN_WEEKLY_ZIPS) {
  const limits = resolveRetentionLimits(limitsOrMaxWeeks);
  const current = Array.isArray(existingHistory)
    ? existingHistory.map(normalizeHistoryEntry).filter((item) => Boolean(item) && item.kind !== 'uploaded')
    : [];

  const normalizedNew = normalizeHistoryEntry(newEntry) ?? {
    ...newEntry,
    kind: inferBackupKind(newEntry?.filename, newEntry?.kind),
    recordedAt: newEntry?.recordedAt ?? newEntry?.uploadedAt ?? newEntry?.createdAt,
  };
  const newKind = normalizedNew.kind;

  if (newKind === 'uploaded') {
    return { kept: [...current].sort(compareRecordedDesc), evicted: [] };
  }

  const samePool = current.filter((item) => item.kind === newKind);
  const otherPools = current.filter((item) => item.kind !== newKind);

  let keptSamePool = [];
  let evicted = [];

  if (newKind === 'automatic') {
    const sameSlotReplaced = samePool.filter(
      (item) => item.slotKey === normalizedNew.slotKey && item.filename !== normalizedNew.filename,
    );
    const distinct = samePool.filter(
      (item) => item.slotKey !== normalizedNew.slotKey && item.filename !== normalizedNew.filename,
    );
    const sortedAuto = [normalizedNew, ...distinct].sort((a, b) => {
      const slotCmp = String(b.slotKey ?? '').localeCompare(String(a.slotKey ?? ''));
      if (slotCmp !== 0) return slotCmp;
      return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
    });
    const limit = limits.automatic;
    keptSamePool = sortedAuto.slice(0, limit);
    evicted = [...sameSlotReplaced, ...sortedAuto.slice(limit)];
  } else {
    const distinct = samePool.filter((item) => item.filename !== normalizedNew.filename);
    const sorted = [normalizedNew, ...distinct].sort(compareRecordedDesc);
    const limit = limits.manual;
    keptSamePool = sorted.slice(0, limit);
    evicted = sorted.slice(limit);
  }

  const kept = [...keptSamePool, ...otherPools].sort(compareRecordedDesc);
  return { kept, evicted };
}

function normalizeAttempt(rawAttempt, fallbackCreatedAt, fallbackFailure, nowMs) {
  if (rawAttempt && typeof rawAttempt === 'object' && validIsoDate(rawAttempt.at) && ['success', 'failed'].includes(rawAttempt.status)) {
    return {
      at: rawAttempt.at,
      status: rawAttempt.status,
      stage: typeof rawAttempt.stage === 'string' ? rawAttempt.stage : null,
      message: typeof rawAttempt.message === 'string' ? rawAttempt.message : null,
      missingAttachments: Array.isArray(rawAttempt.missingAttachments)
        ? rawAttempt.missingAttachments.filter((item) => typeof item === 'string')
        : [],
    };
  }
  if (fallbackCreatedAt || fallbackFailure) {
    return {
      at: fallbackFailure ? (fallbackCreatedAt ?? new Date(nowMs).toISOString()) : fallbackCreatedAt,
      status: fallbackFailure ? 'failed' : 'success',
      stage: fallbackFailure,
      message: null,
      missingAttachments: [],
    };
  }
  return null;
}

export function normalizeBackupState(raw, now = Date.now()) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const filename = isValidBackupZipName(src.filename) && inferBackupKind(src.filename) === 'automatic'
    ? src.filename
    : null;
  const createdAt = validIsoDate(src.createdAt);
  const verifiedAt = validIsoDate(src.verifiedAt);
  const verifiedBackupAt = validIsoDate(src.verifiedBackupAt);
  const integrityVerifiedAt = validIsoDate(src.integrityVerifiedAt);
  const hasExplicitRestoreField = Object.hasOwn(src, 'restoreVerifiedAt');
  const restoreVerifiedAt = hasExplicitRestoreField
    ? validIsoDate(src.restoreVerifiedAt)
    : (verifiedAt && verifiedBackupAt === createdAt ? verifiedAt : null);
  const remoteVerifiedAt = validIsoDate(src.remoteVerifiedAt);
  const rawVerifiedFilename = isValidBackupZipName(src.verifiedBackupFilename)
    ? src.verifiedBackupFilename
    : (!hasExplicitRestoreField && verifiedBackupAt && verifiedBackupAt === createdAt ? filename : null);
  const rawVerifiedKind = rawVerifiedFilename
    ? inferBackupKind(rawVerifiedFilename, src.verifiedBackupKind)
    : null;

  const rawHistory = Array.isArray(src.history) ? src.history : [];
  const parsedHistory = rawHistory.map(normalizeHistoryEntry).filter(Boolean);

  const autoPool = parsedHistory.filter((item) => item.kind === 'automatic').slice(0, RETAIN_WEEKLY_ZIPS);
  const manualPool = parsedHistory.filter((item) => item.kind === 'manual').sort(compareRecordedDesc).slice(0, RETAIN_MANUAL_ZIPS);
  const normalizedHistory = [...autoPool, ...manualPool].sort(compareRecordedDesc);

  if (autoPool.length === 0 && filename && createdAt && Number.isSafeInteger(src.size) && src.size > 0) {
    normalizedHistory.push(normalizeHistoryEntry({
      filename,
      kind: 'automatic',
      slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey)
        ? src.slotKey
        : currentScheduleSlot(Date.parse(createdAt)).slotKey,
      createdAt,
      recordedAt: createdAt,
      size: src.size,
      sha256: typeof src.sha256 === 'string' ? src.sha256 : null,
      integrityVerifiedAt: integrityVerifiedAt ?? (verifiedBackupAt === createdAt ? verifiedAt : null),
      restoreVerifiedAt,
      managedAttachments: src.managedAttachments,
      embeddedAttachments: src.embeddedAttachments,
      externalUrls: src.externalUrls,
    }));
    normalizedHistory.sort(compareRecordedDesc);
  }

  let effectiveVerifiedAt = verifiedAt;
  let effectiveVerifiedBackupAt = verifiedBackupAt;
  let verifiedBackupFilename = rawVerifiedFilename;
  let verifiedBackupKind = rawVerifiedKind;

  if (rawVerifiedKind === 'uploaded') {
    // Legacy uploaded restore verification must not replace or shadow server-created backup status.
    const autoEntry = filename
      ? normalizedHistory.find((item) => item.filename === filename && item.kind === 'automatic')
      : null;
    const latestVerifiedServer =
      (autoEntry?.restoreVerifiedAt ? autoEntry : null)
      ?? (restoreVerifiedAt && filename && createdAt
        ? { filename, kind: 'automatic', createdAt, restoreVerifiedAt }
        : normalizedHistory.find((item) => Boolean(item.restoreVerifiedAt)) ?? null);
    if (latestVerifiedServer) {
      effectiveVerifiedAt = latestVerifiedServer.restoreVerifiedAt ?? restoreVerifiedAt;
      effectiveVerifiedBackupAt = latestVerifiedServer.createdAt;
      verifiedBackupFilename = latestVerifiedServer.filename;
      verifiedBackupKind = latestVerifiedServer.kind;
    } else {
      effectiveVerifiedAt = null;
      effectiveVerifiedBackupAt = null;
      verifiedBackupFilename = null;
      verifiedBackupKind = null;
    }
  }

  const verifiedBackupRetained = Boolean(
    verifiedBackupFilename && normalizedHistory.some((item) => item.filename === verifiedBackupFilename),
  );

  const validFailureStages = ['create', 'attachments', 'zip', 'integrity', 'restore', 'remote', 'cleanup'];
  const failure = validFailureStages.includes(src.failure) ? src.failure : null;
  const lastAttempt = normalizeAttempt(src.lastAttempt, validIsoDate(src.updatedAt) ?? createdAt, failure, now);
  const lastManualAttempt = src.lastManualAttempt && typeof src.lastManualAttempt === 'object'
    ? normalizeAttempt(src.lastManualAttempt, null, null, now)
    : null;

  return {
    createdAt,
    slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey)
      ? src.slotKey
      : createdAt
        ? currentScheduleSlot(Date.parse(createdAt)).slotKey
        : null,
    verifiedAt: effectiveVerifiedAt,
    verifiedBackupAt: effectiveVerifiedBackupAt,
    verifiedBackupFilename,
    verifiedBackupKind,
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
    lastManualAttempt,
    externalAttachments: safeNonNegativeInt(src.externalAttachments),
    managedAttachments: safeNonNegativeInt(src.managedAttachments),
    embeddedAttachments: safeNonNegativeInt(src.embeddedAttachments),
    externalUrls: safeNonNegativeInt(src.externalUrls),
    retention: {
      automatic: RETAIN_WEEKLY_ZIPS,
      manual: RETAIN_MANUAL_ZIPS,
    },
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
