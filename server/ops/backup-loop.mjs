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
  createDownloadZip,
  createManualZipBackup,
  inspectBackupZip,
  restoreBackup,
  verifyZipIntegrity,
} from './backup.mjs';
import {
  RETAIN_ENCRYPTED_BACKUPS,
  RETAIN_MANUAL_ZIPS,
  RETAIN_UPLOADED_ZIPS,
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
import { sendBackupAlert, verifyRemoteBackup } from './backup-delivery.mjs';

export const BACKUP_RUN_LOCK_KEY = 73190424;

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
} = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();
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
      uploaded: RETAIN_UPLOADED_ZIPS,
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
      const remoteVerifiedAt = await verifyRemoteBackup(backup, verifyRestoreTarget);
      if (remoteVerifiedAt !== rawState.remoteVerifiedAt) {
        rawState.remoteVerifiedAt = remoteVerifiedAt;
        await writeStatusAtomic(directory, rawState);
        state = normalizeBackupState(rawState, effectiveNow.getTime());
      }
    }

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
      await sendBackupAlert(failure, { message, missingAttachments });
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

export async function runManualBackup({
  databaseUrl = process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  now,
  retainManual = RETAIN_MANUAL_ZIPS,
  onAttachmentsStaged,
} = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();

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
        uploaded: RETAIN_UPLOADED_ZIPS,
      });

      const nextRaw = {
        ...rawState,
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
        if (old?.filename && !keptZips.has(old.filename)) {
          await rm(path.join(directory, old.filename), { force: true }).catch(() => {});
        }
      }
      const dirEntries = await readdir(directory);
      for (const name of dirEntries) {
        if (isValidBackupZipName(name) && inferBackupKind(name) === 'manual' && !keptZips.has(name)) {
          await rm(path.join(directory, name), { force: true }).catch(() => {});
        }
      }

      const normalized = normalizeBackupState(nextRaw, effectiveNow.getTime());
      return {
        ok: true,
        backup: normalized.history.find((item) => item.filename === entry.filename) ?? entry,
        state: normalized,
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

export async function registerUploadedBackup({
  databaseUrl = process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  tempZipPath,
  originalFilename = null,
  now,
  retainUploaded = RETAIN_UPLOADED_ZIPS,
} = {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const effectiveNow = now ? new Date(now) : new Date();

  try {
    const inspection = await inspectBackupZip({ zipPath: tempZipPath, databaseUrl });

    return await withBackupLock(databaseUrl, async ({ busy }) => {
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

      const uploadedAt = now ? effectiveNow.toISOString() : new Date().toISOString();
      const stamp = uploadedAt.replace(/[:.]/g, '-');
      const filename = `rental-uploaded-${stamp}-${randomBytes(4).toString('hex')}.zip`;
      const destination = path.join(directory, filename);

      await moveFileAtomic(tempZipPath, destination);

      const cleanOriginalName = typeof originalFilename === 'string' && originalFilename.trim()
        ? path.basename(originalFilename.trim()).replace(/[\r\n\0/\\]+/g, '_').slice(0, 180)
        : null;

      const entry = normalizeHistoryEntry({
        filename,
        kind: 'uploaded',
        originalFilename: cleanOriginalName,
        slotKey: null,
        createdAt: inspection.createdAt ?? uploadedAt,
        recordedAt: uploadedAt,
        uploadedAt,
        size: inspection.zipBytes,
        sha256: inspection.zipSha256,
        format: inspection.format,
        appVersion: inspection.appVersion,
        schemaVersion: inspection.schemaVersion,
        counts: inspection.counts,
        integrityVerifiedAt: inspection.verifiedAt,
        restoreVerifiedAt: null,
        managedAttachments: inspection.managedAttachments,
        embeddedAttachments: inspection.embeddedAttachments,
        externalUrls: inspection.externalUrls,
      });

      const { kept, evicted } = computeNextRetentionHistory(currentState.history, entry, {
        automatic: RETAIN_WEEKLY_ZIPS,
        manual: RETAIN_MANUAL_ZIPS,
        uploaded: retainUploaded,
      });

      const nextRaw = {
        ...rawState,
        history: kept,
      };
      await writeStatusAtomic(directory, nextRaw);

      const keptZips = new Set(kept.map((item) => item.filename));
      for (const old of evicted) {
        if (old?.filename && !keptZips.has(old.filename)) {
          await rm(path.join(directory, old.filename), { force: true }).catch(() => {});
        }
      }
      const dirEntries = await readdir(directory);
      for (const name of dirEntries) {
        if (isValidBackupZipName(name) && inferBackupKind(name) === 'uploaded' && !keptZips.has(name)) {
          await rm(path.join(directory, name), { force: true }).catch(() => {});
        }
      }

      const normalized = normalizeBackupState(nextRaw, effectiveNow.getTime());
      return {
        ok: true,
        backup: normalized.history.find((item) => item.filename === entry.filename) ?? entry,
        inspection,
        state: normalized,
      };
    });
  } catch (error) {
    if (error instanceof BackupValidationError) {
      throw error;
    }
    throw error;
  } finally {
    if (tempZipPath) {
      await rm(tempZipPath, { force: true }).catch(() => {});
    }
  }
}

export async function verifyBackupRestoreByFilename({
  databaseUrl = process.env.DATABASE_URL,
  verifyDatabaseUrl = process.env.BACKUP_VERIFY_DATABASE_URL || process.env.DATABASE_URL,
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  filename,
  key,
  now,
} = {}) {
  if (!isValidBackupZipName(filename)) {
    return { ok: false, notFound: true, error: 'Neplatný název zálohy.' };
  }

  const effectiveNow = now ? new Date(now) : new Date();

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

    const targetEntry = currentState.history.find((item) => item.filename === filename);
    if (!targetEntry) {
      return {
        ok: false,
        notFound: true,
        error: 'Vybraná záloha již není v historii dostupná.',
        state: currentState,
      };
    }

    const root = path.resolve(directory);
    const targetPath = path.resolve(root, filename);
    if (!targetPath.startsWith(root + path.sep)) {
      return { ok: false, notFound: true, error: 'Neplatná cesta ke souboru zálohy.', state: currentState };
    }

    try {
      const st = await stat(targetPath);
      if (!st.isFile()) {
        return { ok: false, notFound: true, error: 'Soubor zálohy nebyl nalezen.', state: currentState };
      }
    } catch {
      return { ok: false, notFound: true, error: 'Soubor zálohy nebyl nalezen.', state: currentState };
    }

    try {
      const restored = await verifyRestoreInIsolation(verifyDatabaseUrl, targetPath, key, targetEntry.sha256);
      const verifiedAt = now ? effectiveNow.toISOString() : new Date().toISOString();

      const updatedHistory = currentState.history.map((item) =>
        item.filename === filename ? { ...item, restoreVerifiedAt: verifiedAt } : item,
      );

      const isCurrentAutomatic = Boolean(rawState.filename && rawState.filename === filename);
      const nextRaw = {
        ...rawState,
        verifiedAt,
        verifiedBackupAt: targetEntry.createdAt,
        verifiedBackupFilename: targetEntry.filename,
        verifiedBackupKind: targetEntry.kind,
        ...(isCurrentAutomatic ? { restoreVerifiedAt: verifiedAt } : {}),
        history: updatedHistory,
      };

      await writeStatusAtomic(directory, nextRaw);
      const normalized = normalizeBackupState(nextRaw, effectiveNow.getTime());
      return {
        ok: true,
        backup: normalized.history.find((item) => item.filename === filename) ?? { ...targetEntry, restoreVerifiedAt: verifiedAt },
        restored,
        state: normalized,
      };
    } catch (error) {
      const message = sanitizeFailureMessage(error);
      return {
        ok: false,
        error: /[áčďéěíňóřšťúůýž]/i.test(message)
          ? message
          : `Zkušební obnova zálohy selhala: ${message}`,
        state: currentState,
      };
    }
  });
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
