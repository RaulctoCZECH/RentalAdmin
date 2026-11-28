import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { MissingAttachmentsError, createBackup, createDownloadZip, restoreBackup, verifyZipIntegrity } from './backup.mjs';
import {
  RETAIN_ENCRYPTED_BACKUPS,
  RETAIN_WEEKLY_ZIPS,
  backupStatusFile,
  computeNextRetentionHistory,
  isValidBackupZipName,
  isValidEncryptedBackupName,
  nextScheduledBackupAt,
  normalizeBackupState,
  readBackupState,
  weeklyBackupDue,
} from './backup-status.mjs';
import { sendBackupAlert, verifyRemoteBackup } from './backup-delivery.mjs';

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

export const BACKUP_RUN_LOCK_KEY = 73190424;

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
  const state = normalizeBackupState(await readBackupState(directory), effectiveNow.getTime());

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

  const verifyRestoreTarget = async (targetFile, expectedSha256) => {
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
        throw new Error('Restore verification did not complete.');
      }
      return restored;
    } finally {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`).catch(() => {});
      await admin.end().catch(() => {});
      await rm(restoreAttachmentsDir, { recursive: true, force: true }).catch(() => {});
    }
  };

  try {
    if (databaseUrl) {
      runLockConn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
      const [lockRow] = await runLockConn`SELECT pg_try_advisory_lock(${BACKUP_RUN_LOCK_KEY}) AS locked`;
      if (!lockRow?.locked) {
        return { ok: true, skipped: true, reason: 'already_running', state };
      }
      runLockHeld = true;
    }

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
    const historyEntry = {
      filename,
      backupFile: backupFilename,
      slotKey: backup.slotKey,
      createdAt: backup.createdAt,
      size: zipSize,
      sha256: integrity.zipSha256,
      integrityVerifiedAt,
      restoreVerifiedAt,
      managedAttachments: backup.managedAttachments,
      embeddedAttachments: backup.embeddedAttachments,
      externalUrls: backup.externalUrls,
    };

    const { kept, evicted } = computeNextRetentionHistory(state.history, historyEntry, retainWeeks);

    const nextState = {
      createdAt: backup.createdAt,
      slotKey: backup.slotKey,
      filename,
      size: zipSize,
      sha256: integrity.zipSha256,
      integrityVerifiedAt,
      restoreVerifiedAt,
      verifiedAt: restoreVerifiedAt ?? state.verifiedAt,
      verifiedBackupAt: restoreVerifiedAt ? backup.createdAt : state.verifiedBackupAt,
      verifiedBackupFilename: restoreVerifiedAt ? filename : state.verifiedBackupFilename,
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
    await writeStatusAtomic(directory, nextState);
    Object.assign(state, nextState);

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
      if (isValidBackupZipName(name) && !keptZips.has(name)) {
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
      if (remoteVerifiedAt !== state.remoteVerifiedAt) {
        state.remoteVerifiedAt = remoteVerifiedAt;
        await writeStatusAtomic(directory, state);
      }
    }

    return { ok: true, state: normalizeBackupState(state), backup };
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
      ...state,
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
    return { ok: false, failure, error, state: normalizeBackupState(failedState) };
  } finally {
    if (runLockHeld && runLockConn) {
      await runLockConn`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
    }
    if (runLockConn) {
      await runLockConn.end().catch(() => {});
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
