import 'dotenv/config';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { createBackup, createDownloadZip, restoreBackup } from './backup.mjs';
import { backupStatusFile, readBackupState, weeklyBackupDue } from './backup-status.mjs';

import { sendBackupAlert, verifyRemoteBackup } from './backup-delivery.mjs';

const directory = process.env.BACKUP_DIR || '/var/lib/rental/backups';
const databaseUrl = process.env.DATABASE_URL;
const verifyDatabaseUrl = process.env.BACKUP_VERIFY_DATABASE_URL || databaseUrl;
const once = process.argv.includes('--once');

await mkdir(directory, { recursive: true, mode: 0o700 });
const state = await readBackupState(directory);
async function publish(fields) {
  Object.assign(state, fields);
  const file = path.join(directory, backupStatusFile);
  await writeFile(file + '.tmp', JSON.stringify(state) + '\n', { mode: 0o600 });
  await rename(file + '.tmp', file);
}

async function runBackup() {
  let failure = 'create';
  try {
    const key = process.env.BACKUP_KEY_FILE
      ? (await readFile(process.env.BACKUP_KEY_FILE, 'utf8')).trim()
      : process.env.BACKUP_KEY;
    const backup = await createBackup({ databaseUrl, directory, key });
    failure = 'restore';
    const verify = async (file, expectedSha256) => {
      const database = 'audit_restore_' + randomBytes(10).toString('hex');
      const restored = await restoreBackup({ databaseUrl: verifyDatabaseUrl, file, database, key, expectedSha256 });
      const admin = postgres(verifyDatabaseUrl, { max: 1 });
      try { await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`); } finally { await admin.end(); }
      if (!restored.sessionsRevoked) throw new Error('Restore verification did not complete.');
    };
    const filename = path.basename(backup.file).replace(/\.backup$/, '.zip');
    const zip = path.join(directory, filename);
    await createDownloadZip({ file: backup.file, key, destination: zip });
    try {
      await verify(zip);
      await publish({
        filename,
        size: (await stat(zip)).size,
        createdAt: backup.createdAt,
        verifiedAt: new Date().toISOString(),
        verifiedBackupAt: backup.createdAt,
        externalAttachments: backup.counts.external_attachments,
        failure: null,
      });
    } catch (error) {
      await rm(zip, { force: true });
      throw error;
    }
    failure = 'cleanup';
    // Keep a single unencrypted downloadable copy in the private backup directory.
    for (const name of await readdir(directory)) {
      if (name !== filename && /^rental-[0-9TZA-Fa-f-]+\.zip$/.test(name)) await rm(path.join(directory, name), { force: true });
    }
    failure = 'remote';
    await publish({ remoteVerifiedAt: await verifyRemoteBackup(backup, verify) });
    console.log('Weekly backup created and restored for verification.');
  } catch {
    await publish({ failure });
    console.error('Backup failed during stage:', failure);
    try { await sendBackupAlert(failure); } catch { console.error('Backup alert delivery failed.'); }
    if (once) process.exitCode = 1;
  }
}

do {
  if (once || weeklyBackupDue(state)) await runBackup();
  if (once) break;
  await sleep(3600000);
} while (true);
