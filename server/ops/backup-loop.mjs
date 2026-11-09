import { setTimeout as sleep } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { createBackup, restoreBackup } from './backup.mjs';

const directory = process.env.BACKUP_DIR || '/var/lib/rental/backups';
while (true) {
  try {
    const backup = await createBackup({ databaseUrl: process.env.DATABASE_URL, directory, key: process.env.BACKUP_KEY });
    const database = `audit_restore_${Date.now()}`;
    const restored = await restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: backup.file, database, key: process.env.BACKUP_KEY });
    const admin = postgres(process.env.DATABASE_URL, { max: 1 });
    try { await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`); } finally { await admin.end(); }
    await writeFile(path.join(directory, 'last-verified.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), file: path.basename(backup.file), counts: backup.counts, sessionsRevoked: restored.sessionsRevoked })+'\n', { mode: 0o600 });
    console.log('Encrypted backup and isolated restore verified.');
  } catch { console.error('Backup or restore verification failed; last verified backup was retained.'); process.exitCode = 1; }
  await sleep(24 * 60 * 60 * 1000);
}
