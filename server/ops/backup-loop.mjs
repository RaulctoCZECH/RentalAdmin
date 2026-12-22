import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import {
  BackupValidationError,
  MissingAttachmentsError,
  createBackup,
  createDatabaseDumpBackup,
  createDownloadZip,
  createManualZipBackup,
  inspectBackupZip,
  restoreBackup,
  verifyZipIntegrity,
} from './backup.mjs';
import {
  RETAIN_ENCRYPTED_BACKUPS,
  RETAIN_MANUAL_ZIPS,
  RETAIN_WEEKLY_ZIPS,
  backupStatusFile,
  computeNextRetentionHistory,
  inferBackupKind,
  isValidBackupZipName,
  isValidEncryptedBackupName,
  nextScheduledBackupAt,
  normalizeBackupState,
  normalizeHistoryEntry,
  readBackupState,
  weeklyBackupDue,
} from './backup-status.mjs';
import { sendBackupAlert, sendBackupSuccessAlert, uploadBackupToGoogleDrive, verifyRemoteBackup, readBackupDeliveryConfig } from './backup-delivery.mjs';

export const BACKUP_RUN_LOCK_KEY = 73190424;
export const STAGING_DIR_NAME = '.verify-staging';
const DEFAULT_STAGING_TTL_MS = 30 * 60 * 1000;
const STAGING_TOKEN_RE = /^[a-f0-9]{32}$/;

function resolveStagingTtlMs() {
  const configured = Number(process.env.BACKUP_STAGING_TTL_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_STAGING_TTL_MS;
}

function isValidStagingToken(value) {
  return typeof value === 'string' && STAGING_TOKEN_RE.test(value);
}

export async function cleanupExpiredStagedBackups(
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  nowMs = Date.now(),
  { ttlMs = resolveStagingTtlMs() } = {},
) {
  const stagingDir = path.join(directory, STAGING_DIR_NAME);
  let entries;
  try {
    entries = await readdir(stagingDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return { removed: 0 };
    throw error;
  }

  let removed = 0;
  const validTokens = new Set();

  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9]{32}\.json$/.test(entry.name)) continue;
    const token = entry.name.slice(0, 32);
    const metaPath = path.join(stagingDir, entry.name);
    const zipPath = path.join(stagingDir, `${token}.zip`);
    let keep = false;
    try {
      const meta = JSON.parse(await readFile(metaPath, 'utf8'));
      const expiresMs = Date.parse(meta?.expiresAt);
      const zipStat = await stat(zipPath).catch(() => null);
      if (
        isValidStagingToken(meta?.token)
        && meta.token === token
        && Number.isFinite(expiresMs)
        && expiresMs > nowMs
        && zipStat?.isFile()
      ) {
        keep = true;
        validTokens.add(token);
      }
    } catch {
      keep = false;
    }

    if (!keep) {
      await rm(metaPath, { force: true }).catch(() => {});
      await rm(zipPath, { force: true }).catch(() => {});
      removed += 1;
    }
  }

  const tmpGraceMs = Math.min(ttlMs, 5 * 60_000);
  for (const entry of entries) {
    if (entry.name.endsWith('.json')) continue;
    const fullPath = path.join(stagingDir, entry.name);
    if (!entry.isFile()) {
      await rm(fullPath, { recursive: true, force: true }).catch(() => {});
      removed += 1;
      continue;
    }
    if (/^[a-f0-9]{32}\.zip$/.test(entry.name)) {
      const token = entry.name.slice(0, 32);
      if (!validTokens.has(token)) {
        await rm(fullPath, { force: true }).catch(() => {});
        removed += 1;
      }
      continue;
    }
    const fileStat = await stat(fullPath).catch(() => null);
    if (fileStat && fileStat.mtimeMs + tmpGraceMs <= nowMs) {
      await rm(fullPath, { force: true }).catch(() => {});
      removed += 1;
    }
  }

  return { removed };
}

function sanitizeFailureMessage(error) {
  if (!error) return 'Neznámá chyba při zálohování.';
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DATABASE_URL]').slice(0, 500);
}

async function writeStatusAtomic(directory, state) {
  const file = path.join(directory, backupStatusFile);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  await rename(tmp, file);
}

async function moveFileAtomic(sourcePath, destinationPath) {
  try {
    await rename(sourcePath, destinationPath);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      await copyFile(sourcePath, destinationPath);
      await unlink(sourcePath);
    } else {
      throw err;
    }
  }
  await chmod(destinationPath, 0o600);
}

async function verifyRestoreInIsolation(verifyDatabaseUrl, targetFile, resolvedKey, expectedSha256) {
  const database = `audit_restore_${randomBytes(10).toString('hex')}`;
  const restoreAttachmentsDir = await mkdtemp(path.join(tmpdir(), 'rental-verify-att-'));
  await chmod(restoreAttachmentsDir, 0o700);
  const admin = postgres(verifyDatabaseUrl, { max: 1, onnotice: () => {} });
  try {
    const restored = await restoreBackup({
      databaseUrl: verifyDatabaseUrl,
      file: targetFile,
      database,
      key: resolvedKey,
      expectedSha256,
      attachmentsDir: restoreAttachmentsDir,
    });
    if (!restored.sessionsRevoked) {
      throw new Error('Ověření obnovy se nepodařilo dokončit.');
    }
    return restored;
  } finally {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`).catch(() => {});
    await admin.end().catch(() => {});
    await rm(restoreAttachmentsDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function withBackupLock(databaseUrl, fn) {
  if (!databaseUrl) {
    return fn({ busy: false });
  }
  const runLockConn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let runLockHeld = false;
  try {
    const [lockRow] = await runLockConn`SELECT pg_try_advisory_lock(${BACKUP_RUN_LOCK_KEY}) AS locked`;
    if (!lockRow?.locked) {
      return fn({ busy: true });
    }
    runLockHeld = true;
    return await fn({ busy: false });
  } finally {
    if (runLockHeld) {
      await runLockConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
    }
    await runLockConn.end().catch(() => {});
  }
}

function summarizeManifestCounts(manifest) {
  const counts = manifest?.counts;
  if (!counts || typeof counts !== 'object') return null;
  return {
    ...(Number.isSafeInteger(counts.customers) ? { customers: counts.customers } : {}),
    ...(Number.isSafeInteger(counts.payments) ? { payments: counts.payments } : {}),
    ...(Number.isSafeInteger(counts.schedules) ? { schedules: counts.schedules } : {}),
    ...(Number.isSafeInteger(counts.documents) ? { documents: counts.documents } : {}),
    ...(Number.isSafeInteger(counts.migrations) ? { migrations: counts.migrations } : {}),
  };
}

export async function runBackupCycle({
  databaseUrl = process.env.DATABASE_URL,
  verifyDatabaseUrl = process.env.BACKUP_VERIFY_DATABASE_URL || process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  key,
  now,
  retainWeeks = RETAIN_WEEKLY_ZIPS,
  retainEncrypted = RETAIN_ENCRYPTED_BACKUPS,
  skipRestoreVerify = false,
  skipRemoteVerify = false,
  onAttachmentsStaged,
  fetchImpl,
} = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();
  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime()).catch(() => {});
  const initialState = normalizeBackupState(await readBackupState(directory), effectiveNow.getTime());

  const resolvedKey = key ?? (
    process.env.BACKUP_KEY_FILE
      ? (await readFile(process.env.BACKUP_KEY_FILE, 'utf8')).trim()
      : process.env.BACKUP_KEY
  );

  let failure = 'create';
  let createdBackupFile = null;
  let createdZipFile = null;
  let runLockConn = null;
  let runLockHeld = false;
  let state = initialState;
  let rawState = await readBackupState(directory);

  const verifyRestoreTarget = (targetFile, expectedSha256) =>
    verifyRestoreInIsolation(verifyDatabaseUrl, targetFile, resolvedKey, expectedSha256);

  try {
    if (databaseUrl) {
      runLockConn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
      const [lockRow] = await runLockConn`SELECT pg_try_advisory_lock(${BACKUP_RUN_LOCK_KEY}) AS locked`;
      if (!lockRow?.locked) {
        return { ok: true, skipped: true, reason: 'already_running', state };
      }
      runLockHeld = true;
    }

    rawState = await readBackupState(directory);
    state = normalizeBackupState(rawState, effectiveNow.getTime());

    const backup = await createBackup({
      databaseUrl,
      directory,
      key: resolvedKey,
      attachmentsDir,
      now: effectiveNow,
      prune: false,
      onAttachmentsStaged,
    });
    createdBackupFile = backup.file;

    failure = 'zip';
    const backupFilename = path.basename(backup.file);
    const filename = backupFilename.replace(/\.backup$/, '.zip');
    const zipPath = path.join(directory, filename);
    createdZipFile = zipPath;
    await createDownloadZip({ file: backup.file, key: resolvedKey, destination: zipPath });

    failure = 'integrity';
    const integrity = await verifyZipIntegrity(zipPath);
    const stampIso = () => (now ? effectiveNow.toISOString() : new Date().toISOString());
    const integrityVerifiedAt = now ? effectiveNow.toISOString() : integrity.verifiedAt;

    let restoreVerifiedAt = null;
    if (!skipRestoreVerify) {
      failure = 'restore';
      await verifyRestoreTarget(zipPath);
      restoreVerifiedAt = stampIso();
    }

    const zipSize = (await stat(zipPath)).size;
    const historyEntry = normalizeHistoryEntry({
      filename,
      kind: 'automatic',
      backupFile: backupFilename,
      slotKey: backup.slotKey,
      createdAt: backup.createdAt,
      recordedAt: backup.createdAt,
      size: zipSize,
      sha256: integrity.zipSha256,
      format: backup.manifest?.format ?? 'rental-full-zip-v2',
      appVersion: backup.manifest?.appVersion ?? null,
      schemaVersion: backup.manifest?.schemaVersion ?? null,
      counts: summarizeManifestCounts(backup.manifest),
      integrityVerifiedAt,
      restoreVerifiedAt,
      managedAttachments: backup.managedAttachments,
      embeddedAttachments: backup.embeddedAttachments,
      externalUrls: backup.externalUrls,
    });

    const { kept, evicted } = computeNextRetentionHistory(state.history, historyEntry, {
      automatic: retainWeeks,
      manual: RETAIN_MANUAL_ZIPS,
    });

    const verifiedBackupFilename = restoreVerifiedAt ? filename : state.verifiedBackupFilename;
    const verifiedBackupKind = restoreVerifiedAt ? 'automatic' : state.verifiedBackupKind;

    const nextRawState = {
      ...rawState,
      createdAt: backup.createdAt,
      slotKey: backup.slotKey,
      filename,
      size: zipSize,
      sha256: integrity.zipSha256,
      integrityVerifiedAt,
      restoreVerifiedAt,
      verifiedAt: restoreVerifiedAt ?? state.verifiedAt,
      verifiedBackupAt: restoreVerifiedAt ? backup.createdAt : state.verifiedBackupAt,
      verifiedBackupFilename,
      verifiedBackupKind,
      remoteVerifiedAt: state.remoteVerifiedAt,
      managedAttachments: backup.managedAttachments,
      embeddedAttachments: backup.embeddedAttachments,
      externalUrls: backup.externalUrls,
      externalAttachments: backup.managedAttachments + backup.externalUrls,
      failure: null,
      lastAttempt: {
        at: stampIso(),
        status: 'success',
        stage: null,
        message: null,
        missingAttachments: [],
      },
      history: kept,
    };

    // Publish before removing superseded or evicted copies.
    await writeStatusAtomic(directory, nextRawState);
    rawState = nextRawState;
    state = normalizeBackupState(nextRawState, effectiveNow.getTime());

    failure = 'cleanup';
    const keptZips = new Set(kept.map((entry) => entry.filename));
    const protectedBackups = new Set(kept.map((entry) => entry.backupFile).filter(Boolean));
    for (const evictedEntry of evicted) {
      if (evictedEntry?.filename && !keptZips.has(evictedEntry.filename)) {
        await rm(path.join(directory, evictedEntry.filename), { force: true });
      }
    }
    const dirEntries = await readdir(directory);
    for (const name of dirEntries) {
      if (isValidBackupZipName(name) && inferBackupKind(name) === 'automatic' && !keptZips.has(name)) {
        await rm(path.join(directory, name), { force: true });
      }
    }
    const backupFiles = dirEntries.filter((name) => isValidBackupNameForPrune(name)).sort().reverse();
    const keptBackupsByAge = new Set(backupFiles.slice(0, Math.max(1, retainEncrypted)));
    for (const name of backupFiles) {
      if (!keptBackupsByAge.has(name) && !protectedBackups.has(name)) {
        await rm(path.join(directory, name), { force: true });
        await rm(path.join(directory, `${name}.json`), { force: true });
      }
    }

    if (!skipRemoteVerify) {
      failure = 'remote';
      const remoteVerifiedAt = await verifyRemoteBackup(
        backup,
        verifyRestoreTarget,
        { directory, ...(fetchImpl ? { fetchImpl } : {}) },
      );
      if (remoteVerifiedAt !== rawState.remoteVerifiedAt) {
        rawState.remoteVerifiedAt = remoteVerifiedAt;
        await writeStatusAtomic(directory, rawState);
        state = normalizeBackupState(rawState, effectiveNow.getTime());
      }
    }

    await sendBackupSuccessAlert(
      { filename, size: zipSize, createdAt: backup.createdAt, remoteVerifiedAt: state.remoteVerifiedAt },
      { directory, ...(fetchImpl ? { fetchImpl } : {}) },
    ).catch(() => {
      console.error('Backup success alert delivery failed.');
    });

    return { ok: true, state, backup };
  } catch (error) {
    if (error instanceof MissingAttachmentsError) {
      failure = 'attachments';
    }
    if (createdZipFile && createdZipFile !== (state.filename ? path.join(directory, state.filename) : null)) {
      await rm(createdZipFile, { force: true }).catch(() => {});
    }
    if (createdBackupFile) {
      const createdBackupName = path.basename(createdBackupFile);
      const stillReferenced = state.history.some((entry) => entry.backupFile === createdBackupName);
      if (!stillReferenced) {
        await rm(createdBackupFile, { force: true }).catch(() => {});
        await rm(`${createdBackupFile}.json`, { force: true }).catch(() => {});
      }
    }

    const message = sanitizeFailureMessage(error);
    const missingAttachments = error instanceof MissingAttachmentsError
      ? error.missingAttachments.map((item) => `${item.fileName} (${item.fileUrl})`)
      : [];

    const failedState = {
      ...rawState,
      failure,
      lastAttempt: {
        at: now ? effectiveNow.toISOString() : new Date().toISOString(),
        status: 'failed',
        stage: failure,
        message,
        missingAttachments,
      },
    };
    await writeStatusAtomic(directory, failedState).catch(() => {});

    console.error('Backup failed during stage:', failure, '-', message);
    if (missingAttachments.length > 0) {
      console.error('Missing managed attachments:', missingAttachments.join(', '));
    }
    try {
      await sendBackupAlert(failure, { message, missingAttachments }, { directory, ...(fetchImpl ? { fetchImpl } : {}) });
    } catch {
      console.error('Backup alert delivery failed.');
    }
    return { ok: false, failure, error, state: normalizeBackupState(failedState, effectiveNow.getTime()) };
  } finally {
    if (runLockHeld && runLockConn) {
      await runLockConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
    }
    if (runLockConn) {
      await runLockConn.end().catch(() => {});
    }
  }
}

async function publishManualEntryToState({
  directory,
  rawState,
  currentState,
  created,
  recordedAt,
  retainManual = RETAIN_MANUAL_ZIPS,
  nowMs,
}) {
  const entry = normalizeHistoryEntry({
    filename: created.filename,
    kind: 'manual',
    slotKey: null,
    createdAt: created.createdAt,
    recordedAt,
    size: created.bytes,
    sha256: created.sha256,
    format: created.manifest?.format ?? 'rental-full-zip-v2',
    appVersion: created.manifest?.appVersion ?? null,
    schemaVersion: created.schemaVersion ?? null,
    counts: summarizeManifestCounts(created.manifest),
    integrityVerifiedAt: created.verifiedAt,
    restoreVerifiedAt: null,
    managedAttachments: created.managedAttachments,
    embeddedAttachments: created.embeddedAttachments,
    externalUrls: created.externalUrls,
  });

  const { kept, evicted } = computeNextRetentionHistory(currentState.history, entry, {
    automatic: RETAIN_WEEKLY_ZIPS,
    manual: retainManual,
  });

  const rawVerifiedKind = rawState?.verifiedBackupFilename
    ? inferBackupKind(rawState.verifiedBackupFilename, rawState.verifiedBackupKind)
    : null;
  const cleanedVerificationFields = rawVerifiedKind === 'uploaded'
    ? {
        verifiedAt: currentState.verifiedAt,
        verifiedBackupAt: currentState.verifiedBackupAt,
        verifiedBackupFilename: currentState.verifiedBackupFilename,
        verifiedBackupKind: currentState.verifiedBackupKind,
      }
    : {};

  const nextRaw = {
    ...rawState,
    ...cleanedVerificationFields,
    lastManualAttempt: {
      at: recordedAt,
      status: 'success',
      stage: null,
      message: null,
      missingAttachments: [],
    },
    history: kept,
  };

  await writeStatusAtomic(directory, nextRaw);

  const keptZips = new Set(kept.map((item) => item.filename));
  for (const old of evicted) {
    if (old?.filename && inferBackupKind(old.filename, old.kind) !== 'uploaded' && !keptZips.has(old.filename)) {
      await rm(path.join(directory, old.filename), { force: true }).catch(() => {});
    }
  }
  const dirEntries = await readdir(directory);
  for (const name of dirEntries) {
    if (isValidBackupZipName(name) && inferBackupKind(name) === 'manual' && !keptZips.has(name)) {
      await rm(path.join(directory, name), { force: true }).catch(() => {});
    }
  }

  const normalized = normalizeBackupState(nextRaw, nowMs);
  return {
    backup: normalized.history.find((item) => item.filename === entry.filename) ?? entry,
    state: normalized,
  };
}

export async function runManualBackup({
  databaseUrl = process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  now,
  retainManual = RETAIN_MANUAL_ZIPS,
  onAttachmentsStaged,
  fetchImpl,
} = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();
  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime()).catch(() => {});

  return withBackupLock(databaseUrl, async ({ busy }) => {
    const rawState = await readBackupState(directory);
    const currentState = normalizeBackupState(rawState, effectiveNow.getTime());
    if (busy) {
      return {
        ok: false,
        busy: true,
        error: 'Právě probíhá jiná operace se zálohou. Zkuste to prosím za chvíli.',
        state: currentState,
      };
    }

    let createdFile = null;
    try {
      const created = await createManualZipBackup({
        databaseUrl,
        directory,
        attachmentsDir,
        now: effectiveNow,
        onAttachmentsStaged,
      });
      createdFile = created.file;

      const recordedAt = now ? effectiveNow.toISOString() : new Date().toISOString();
      const published = await publishManualEntryToState({
        directory,
        rawState,
        currentState,
        created,
        recordedAt,
        retainManual,
        nowMs: effectiveNow.getTime(),
      });

      let googleDriveUpload = null;
      let googleDriveWarning = null;
      try {
        const deliveryCfg = await readBackupDeliveryConfig(directory).catch(() => null);
        if (deliveryCfg?.googleDrive?.enabled && deliveryCfg.googleDrive.connected && deliveryCfg.googleDrive.uploadManualBackups) {
          googleDriveUpload = await uploadBackupToGoogleDrive({
            directory,
            filePath: created.file,
            filename: published.backup.filename,
            expectedSha256: created.sha256,
            ...(fetchImpl ? { fetchImpl } : {}),
          });
        }
      } catch (uploadErr) {
        googleDriveWarning = uploadErr instanceof Error ? uploadErr.message : 'Nahrání ruční zálohy na Google Disk selhalo.';
      }

      await sendBackupSuccessAlert(
        { kind: 'manual', filename: published.backup.filename, size: published.backup.size, createdAt: published.backup.createdAt },
        { directory, ...(fetchImpl ? { fetchImpl } : {}) },
      ).catch(() => {});

      return {
        ok: true,
        backup: published.backup,
        state: published.state,
        ...(googleDriveUpload ? { googleDriveUpload } : {}),
        ...(googleDriveWarning ? { googleDriveWarning } : {}),
      };
    } catch (error) {
      if (createdFile) {
        await rm(createdFile, { force: true }).catch(() => {});
      }
      const stage = error instanceof MissingAttachmentsError ? 'attachments' : 'create';
      const message = sanitizeFailureMessage(error);
      const missingAttachments = error instanceof MissingAttachmentsError
        ? error.missingAttachments.map((item) => `${item.fileName} (${item.fileUrl})`)
        : [];
      const failedRaw = {
        ...rawState,
        lastManualAttempt: {
          at: now ? effectiveNow.toISOString() : new Date().toISOString(),
          status: 'failed',
          stage,
          message,
          missingAttachments,
        },
      };
      await writeStatusAtomic(directory, failedRaw).catch(() => {});
      await sendBackupAlert(stage, { message, missingAttachments }, { directory, ...(fetchImpl ? { fetchImpl } : {}) }).catch(() => {});
      return {
        ok: false,
        stage,
        error: message,
        missingAttachments,
        state: normalizeBackupState(failedRaw, effectiveNow.getTime()),
      };
    }
  });
}

function buildUploadedInspectionIssues(inspection) {
  const issues = [];
  if (inspection.format === 'rental-pg-zip-v1') {
    issues.push('Starší formát archivu obsahuje pouze databázi bez spravovaných příloh.');
  }
  const extCount = Number(inspection.externalUrls ?? 0);
  if (extCount > 0) {
    if (extCount === 1) {
      issues.push('Archiv obsahuje 1 externí odkaz, který není součástí ZIP souboru.');
    } else if (extCount >= 2 && extCount <= 4) {
      issues.push(`Archiv obsahuje ${extCount} externí odkazy, které nejsou součástí ZIP souboru.`);
    } else {
      issues.push(`Archiv obsahuje ${extCount} externích odkazů, které nejsou součástí ZIP souboru.`);
    }
  }
  return issues;
}

export async function discardStagedBackup({
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  uploadToken,
  ownerUserId,
  now,
} = {}) {
  const effectiveNow = now ? new Date(now) : new Date();
  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime()).catch(() => {});

  if (!isValidStagingToken(uploadToken)) {
    return { discarded: false };
  }

  const stagingDir = path.join(directory, STAGING_DIR_NAME);
  const metaPath = path.join(stagingDir, `${uploadToken}.json`);
  const zipPath = path.join(stagingDir, `${uploadToken}.zip`);

  let meta;
  try {
    meta = JSON.parse(await readFile(metaPath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { discarded: false };
    }
    await rm(metaPath, { force: true }).catch(() => {});
    await rm(zipPath, { force: true }).catch(() => {});
    return { discarded: false };
  }

  if (ownerUserId && meta?.ownerUserId && meta.ownerUserId !== ownerUserId) {
    return { discarded: false, forbidden: true };
  }

  await rm(zipPath, { force: true }).catch(() => {});
  await rm(metaPath, { force: true }).catch(() => {});
  return { discarded: true };
}

export async function stageUploadedBackup({
  databaseUrl = process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  tempZipPath,
  originalFilename = null,
  key,
  ownerUserId = null,
  replaceToken = null,
  now,
} = {}) {
  const stagingDir = path.join(directory, STAGING_DIR_NAME);
  await mkdir(stagingDir, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();
  const ttlMs = resolveStagingTtlMs();
  const isEncrypted = typeof originalFilename === 'string' && /\.backup$/i.test(originalFilename);
  const uploadZipPath = isEncrypted
    ? path.join(stagingDir, `decrypted-${randomBytes(16).toString('hex')}.tmp.zip`)
    : tempZipPath;

  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime(), { ttlMs }).catch(() => {});
  if (isValidStagingToken(replaceToken)) {
    await discardStagedBackup({ directory, uploadToken: replaceToken, ownerUserId, now: effectiveNow }).catch(() => {});
  }

  try {
    if (isEncrypted) {
      if (!key) throw new BackupValidationError('Na serveru chybí klíč k otevření šifrované zálohy.');
      try {
        await createDownloadZip({ file: tempZipPath, key, destination: uploadZipPath });
      } catch {
        throw new BackupValidationError('Šifrovanou zálohu se nepodařilo otevřít. Zkontrolujte soubor a klíč použitý při vytvoření zálohy.');
      }
    }
    const inspection = await inspectBackupZip({ zipPath: uploadZipPath, databaseUrl });

    const token = randomBytes(16).toString('hex');
    const stagedZipPath = path.join(stagingDir, `${token}.zip`);
    const stagedMetaPath = path.join(stagingDir, `${token}.json`);
    const cleanOriginalName = typeof originalFilename === 'string' && originalFilename.trim()
      ? path.basename(originalFilename.trim()).replace(/[\r\n\0/\\]+/g, '_').slice(0, 180)
      : 'zaloha.zip';
    const uploadedAt = effectiveNow.toISOString();
    const expiresAt = new Date(effectiveNow.getTime() + ttlMs).toISOString();

    await moveFileAtomic(uploadZipPath, stagedZipPath);
    try {
      await writeFile(stagedMetaPath, JSON.stringify({
        token,
        ownerUserId,
        originalFilename: cleanOriginalName,
        createdAt: inspection.createdAt,
        sha256: inspection.zipSha256,
        format: inspection.format,
        externalUrls: inspection.externalUrls,
        uploadedAt,
        expiresAt,
      }) + '\n', { mode: 0o600 });
    } catch (error) {
      await rm(stagedZipPath, { force: true }).catch(() => {});
      throw error;
    }

    return {
      ok: true,
      uploadToken: token,
      expiresAt,
      filename: cleanOriginalName,
      createdAt: inspection.createdAt,
      issues: buildUploadedInspectionIssues(inspection),
      inspection,
    };
  } finally {
    if (isEncrypted) await rm(uploadZipPath, { force: true }).catch(() => {});
    if (tempZipPath) {
      await rm(tempZipPath, { force: true }).catch(() => {});
    }
  }
}

async function resolveValidatedStagedBackup({
  directory,
  uploadToken,
  ownerUserId,
  effectiveNow,
}) {
  if (!isValidStagingToken(uploadToken)) {
    return { ok: false, notFound: true, error: 'Neplatný identifikátor načtené zálohy.' };
  }

  const stagingDir = path.join(directory, STAGING_DIR_NAME);
  const metaPath = path.join(stagingDir, `${uploadToken}.json`);
  const zipPath = path.join(stagingDir, `${uploadToken}.zip`);

  let meta;
  try {
    meta = JSON.parse(await readFile(metaPath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      await rm(zipPath, { force: true }).catch(() => {});
      return {
        ok: false,
        expired: true,
        error: 'Platnost načteného archivu vypršela nebo soubor již není dostupný. Načtěte ZIP soubor znovu.',
      };
    }
    await rm(metaPath, { force: true }).catch(() => {});
    await rm(zipPath, { force: true }).catch(() => {});
    return { ok: false, expired: true, error: 'Načtený archiv již není dostupný. Načtěte ZIP soubor znovu.' };
  }

  if (ownerUserId && meta?.ownerUserId && meta.ownerUserId !== ownerUserId) {
    return { ok: false, forbidden: true, error: 'K tomuto načtenému archivu nemáte oprávnění.' };
  }

  const expiresMs = Date.parse(meta?.expiresAt);
  const zipStat = await stat(zipPath).catch(() => null);
  if (!Number.isFinite(expiresMs) || expiresMs <= effectiveNow.getTime() || !zipStat?.isFile()) {
    await rm(metaPath, { force: true }).catch(() => {});
    await rm(zipPath, { force: true }).catch(() => {});
    return {
      ok: false,
      expired: true,
      error: 'Platnost načteného archivu vypršela. Načtěte ZIP soubor znovu.',
    };
  }

  return { ok: true, meta, metaPath, zipPath };
}

async function copyTree(srcDir, dstDir) {
  await mkdir(dstDir, { recursive: true, mode: 0o700 });
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      await copyTree(srcPath, dstPath);
    } else if (entry.isFile()) {
      await copyFile(srcPath, dstPath);
      await chmod(dstPath, 0o600);
    }
  }
}

export async function verifyStagedBackupRestore({
  databaseUrl = process.env.DATABASE_URL,
  verifyDatabaseUrl = process.env.BACKUP_VERIFY_DATABASE_URL || process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  uploadToken,
  ownerUserId = null,
  now,
} = {}) {
  const effectiveNow = now ? new Date(now) : new Date();
  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime()).catch(() => {});

  const staged = await resolveValidatedStagedBackup({ directory, uploadToken, ownerUserId, effectiveNow });
  if (!staged.ok) return staged;
  const { meta, metaPath, zipPath } = staged;

  return withBackupLock(databaseUrl, async ({ busy }) => {
    if (busy) {
      return {
        ok: false,
        busy: true,
        error: 'Právě probíhá jiná operace se zálohou. Zkuste to prosím za chvíli.',
      };
    }

    try {
      const restored = await verifyRestoreInIsolation(verifyDatabaseUrl, zipPath, undefined, meta.sha256);
      const verifiedAt = (now ? effectiveNow : new Date()).toISOString();
      return {
        ok: true,
        filename: meta.originalFilename,
        createdAt: meta.createdAt ?? null,
        verifiedAt,
        message: 'Zkušební obnova dokončena',
        restored,
      };
    } catch (error) {
      const message = sanitizeFailureMessage(error);
      return {
        ok: false,
        filename: meta.originalFilename,
        error: /[áčďéěíňóřšťúůýž]/i.test(message)
          ? message
          : `Zkušební obnova zálohy selhala: ${message}`,
      };
    } finally {
      await rm(zipPath, { force: true }).catch(() => {});
      await rm(metaPath, { force: true }).catch(() => {});
    }
  });
}

export async function applyStagedBackupRestore({
  databaseUrl = process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  uploadToken,
  ownerUserId = null,
  now,
  validateStagedDatabase,
  onBeforeDbSwap,
  onAfterDbSwap,
} = {}) {
  const effectiveNow = now ? new Date(now) : new Date();
  await cleanupExpiredStagedBackups(directory, effectiveNow.getTime()).catch(() => {});

  const staged = await resolveValidatedStagedBackup({ directory, uploadToken, ownerUserId, effectiveNow });
  if (!staged.ok) return staged;
  const { meta, metaPath, zipPath } = staged;

  if (!databaseUrl) {
    return { ok: false, filename: meta.originalFilename, error: 'Chybí připojení k databázi.' };
  }

  const dbUrlObj = new URL(databaseUrl);
  const liveDbName = decodeURIComponent(dbUrlObj.pathname.slice(1));
  if (!/^[a-zA-Z0-9_]+$/.test(liveDbName) || ['postgres', 'template0', 'template1'].includes(liveDbName)) {
    return { ok: false, filename: meta.originalFilename, error: 'Název cílové databáze neumožňuje bezpečnou obnovu.' };
  }

  const maintUrlObj = new URL(databaseUrl);
  maintUrlObj.pathname = '/postgres';
  const maintUrl = maintUrlObj.toString();

  let maintConn = postgres(maintUrl, { max: 1, onnotice: () => {} });
  let maintLockHeld = false;
  let liveLockConn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let liveLockHeld = false;

  const stagedDbName = `restore_live_${randomBytes(8).toString('hex')}`;
  const prevLiveDbName = `restore_prev_${randomBytes(6).toString('hex')}`;
  const stagedAttDir = await mkdtemp(path.join(tmpdir(), 'rental-live-restore-att-'));
  await chmod(stagedAttDir, 0o700);

  let dbRenamed = false;
  let stagedRenamed = false;
  let swapHookCalled = false;
  let keepStagingOnError = false;

  const terminateDbs = async (names) => {
    await maintConn`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ANY(${names}) AND pid <> pg_backend_pid()`;
  };

  try {
    const [maintLock] = await maintConn`SELECT pg_try_advisory_lock(${BACKUP_RUN_LOCK_KEY}) AS locked`;
    if (!maintLock?.locked) {
      keepStagingOnError = true;
      return {
        ok: false,
        busy: true,
        error: 'Právě probíhá jiná operace se zálohou. Zkuste to prosím za chvíli.',
      };
    }
    maintLockHeld = true;

    const [liveLock] = await liveLockConn`SELECT pg_try_advisory_lock(${BACKUP_RUN_LOCK_KEY}) AS locked`;
    if (!liveLock?.locked) {
      keepStagingOnError = true;
      return {
        ok: false,
        busy: true,
        error: 'Právě probíhá jiná operace se zálohou. Zkuste to prosím za chvíli.',
      };
    }
    liveLockHeld = true;

    // Phase 1: Full restore and verification into a fresh staging DB & attachments dir.
    const restored = await restoreBackup({
      databaseUrl,
      file: zipPath,
      database: stagedDbName,
      expectedSha256: meta.sha256,
      attachmentsDir: stagedAttDir,
    });

    const stagedUrlObj = new URL(databaseUrl);
    stagedUrlObj.pathname = `/${stagedDbName}`;
    await validateStagedDatabase?.(stagedUrlObj.toString());
    const stagedCheckConn = postgres(stagedUrlObj.toString(), { max: 1, onnotice: () => {} });
    try {
      const [adminRow] = await stagedCheckConn`SELECT count(*)::int AS cnt FROM users WHERE role = 'admin' AND disabled_at IS NULL`;
      if (!adminRow || Number(adminRow.cnt) < 1) {
        throw new Error('Archiv neobsahuje žádný aktivní účet správce.');
      }
    } finally {
      await stagedCheckConn.end().catch(() => {});
    }

    // Phase 2: Automatic safety backup of the current state before overwriting.
    let safetyBackupFilename = null;
    try {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const rawState = await readBackupState(directory);
      const currentState = normalizeBackupState(rawState, effectiveNow.getTime());
      const created = await createManualZipBackup({
        databaseUrl,
        directory,
        attachmentsDir,
        now: effectiveNow,
      });
      const recordedAt = (now ? effectiveNow : new Date()).toISOString();
      const published = await publishManualEntryToState({
        directory,
        rawState,
        currentState,
        created,
        recordedAt,
        retainManual: RETAIN_MANUAL_ZIPS,
        nowMs: effectiveNow.getTime(),
      });
      safetyBackupFilename = published.backup.filename;
    } catch (safetyError) {
      if (safetyError instanceof MissingAttachmentsError) {
        const stamp = effectiveNow.toISOString().replace(/[:.]/g, '-');
        const dumpPath = path.join(directory, '.pre-restore-safety', `pre-restore-${stamp}.dump`);
        await createDatabaseDumpBackup({ databaseUrl, destination: dumpPath });
      } else {
        throw safetyError;
      }
    }

    // Phase 3: Atomic database & managed attachments swap with rollback on failure.
    swapHookCalled = true;
    await onBeforeDbSwap?.();

    if (liveLockHeld) {
      await liveLockConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
      liveLockHeld = false;
    }
    await liveLockConn.end().catch(() => {});
    liveLockConn = null;

    await terminateDbs([liveDbName, stagedDbName]);
    await maintConn.unsafe(`ALTER DATABASE "${liveDbName}" RENAME TO "${prevLiveDbName}"`);
    dbRenamed = true;
    try {
      await terminateDbs([stagedDbName]);
      await maintConn.unsafe(`ALTER DATABASE "${stagedDbName}" RENAME TO "${liveDbName}"`);
      stagedRenamed = true;
    } catch (renameErr) {
      await terminateDbs([liveDbName, prevLiveDbName]).catch(() => {});
      await maintConn.unsafe(`ALTER DATABASE "${prevLiveDbName}" RENAME TO "${liveDbName}"`).catch(() => {});
      dbRenamed = false;
      throw renameErr;
    }

    if (restored.format === 'rental-full-zip-v2' && attachmentsDir) {
      const resolvedLiveAtt = path.resolve(attachmentsDir);
      await mkdir(resolvedLiveAtt, { recursive: true, mode: 0o700 });
      const prevAttDir = path.join(resolvedLiveAtt, `.restore-prev-${randomBytes(6).toString('hex')}`);
      await mkdir(prevAttDir, { recursive: true, mode: 0o700 });
      const movedNames = [];
      let allOriginalsMoved = false;
      try {
        const existingEntries = await readdir(resolvedLiveAtt);
        for (const name of existingEntries) {
          if (name.startsWith('.')) continue;
          await rename(path.join(resolvedLiveAtt, name), path.join(prevAttDir, name));
          movedNames.push(name);
        }
        allOriginalsMoved = true;
        await copyTree(stagedAttDir, resolvedLiveAtt);
      } catch (attErr) {
        try {
          const partialEntries = allOriginalsMoved ? await readdir(resolvedLiveAtt) : [];
          for (const name of partialEntries) {
            if (name.startsWith('.')) continue;
            await rm(path.join(resolvedLiveAtt, name), { recursive: true, force: true }).catch(() => {});
          }
          for (const name of movedNames) {
            await rename(path.join(prevAttDir, name), path.join(resolvedLiveAtt, name));
          }
          await rm(prevAttDir, { recursive: true, force: true }).catch(() => {});
        } catch {
          // Preserve the remaining originals in prevAttDir for recovery.
        }
        if (stagedRenamed && dbRenamed) {
          await terminateDbs([liveDbName, prevLiveDbName]).catch(() => {});
          await maintConn.unsafe(`ALTER DATABASE "${liveDbName}" RENAME TO "${stagedDbName}"`).catch(() => {});
          await maintConn.unsafe(`ALTER DATABASE "${prevLiveDbName}" RENAME TO "${liveDbName}"`).catch(() => {});
          stagedRenamed = false;
          dbRenamed = false;
        }
        throw attErr;
      }
      await rm(prevAttDir, { recursive: true, force: true }).catch(() => {});
    }

    await maintConn.unsafe(`DROP DATABASE IF EXISTS "${prevLiveDbName}" WITH (FORCE)`).catch(() => {});
    const restoredAt = (now ? effectiveNow : new Date()).toISOString();
    return {
      ok: true,
      filename: meta.originalFilename,
      createdAt: meta.createdAt ?? null,
      restoredAt,
      safetyBackupFilename,
      restored,
    };
  } catch (error) {
    const message = sanitizeFailureMessage(error);
    return {
      ok: false,
      filename: meta.originalFilename,
      error: /[áčďéěíňóřšťúůýž]/i.test(message)
        ? message
        : `Obnova databáze ze zálohy selhala: ${message}`,
    };
  } finally {
    if (!stagedRenamed) {
      await terminateDbs([stagedDbName]).catch(() => {});
      await maintConn.unsafe(`DROP DATABASE IF EXISTS "${stagedDbName}" WITH (FORCE)`).catch(() => {});
    }
    if (swapHookCalled) {
      await onAfterDbSwap?.().catch(() => {});
    }
    if (liveLockConn) {
      if (liveLockHeld) {
        await liveLockConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
      }
      await liveLockConn.end().catch(() => {});
    }
    if (maintLockHeld) {
      await maintConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
    }
    await maintConn.end().catch(() => {});
    await rm(stagedAttDir, { recursive: true, force: true }).catch(() => {});
    if (!keepStagingOnError) {
      await rm(zipPath, { force: true }).catch(() => {});
      await rm(metaPath, { force: true }).catch(() => {});
    }
  }
}

function isValidBackupNameForPrune(name) {
  return isValidEncryptedBackupName(name);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const once = process.argv.includes('--once');
  const directory = process.env.BACKUP_DIR || '/var/lib/rental/backups';
  do {
    const state = normalizeBackupState(await readBackupState(directory));
    if (once || weeklyBackupDue(state)) {
      const outcome = await runBackupCycle({ directory });
      if (!outcome.ok && once) {
        process.exitCode = 1;
      }
    }
    if (once) break;
    const nextMs = Date.parse(nextScheduledBackupAt(Date.now()));
    const delayMs = Math.min(15 * 60_000, Math.max(5_000, nextMs - Date.now() + 1_000));
    await sleep(delayMs);
  } while (true);
}
