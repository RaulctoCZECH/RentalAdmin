import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';

test('weekly backup becomes due after seven days', async () => {
  const { weeklyBackupDue } = await import('../ops/backup-status.mjs');
  const createdAt = '2026-11-23T02:00:00Z';
  const state = { createdAt, filename: 'rental-weekly.zip' };
  assert.equal(weeklyBackupDue(state, Date.parse('2026-11-30T01:59:59Z')), false);
  assert.equal(weeklyBackupDue(state, Date.parse('2026-11-30T02:00:00Z')), true);
  assert.equal(weeklyBackupDue({}), true);
});

test('encrypted PostgreSQL backup: consistent restore, wrong key, tampering and overwrite refusal', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { createBackup, createDownloadZip, restoreBackup } = await import('../ops/backup.mjs');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'audit-backup-'));
  const key = randomBytes(32).toString('base64');
  const database = `audit_restore_${Date.now()}`;
  const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  let created = false;
  let zipRestored = false;
  try {
    // Other integration processes may be migrating this shared, isolated database.
    const { runMigrations } = await import('../src/db/runMigrations.js');
    const { closeDatabase } = await import('../src/db/index.js');
    await runMigrations(); await closeDatabase();
    const backup = await createBackup({ databaseUrl: process.env.DATABASE_URL, directory, key });
    assert.equal((await stat(backup.file)).mode & 0o777, 0o600);
    assert.ok(backup.bytes > 100);
    const restored = await restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: backup.file, database, key });
    created = true;
    assert.equal(restored.customers, backup.counts.customers);
    assert.equal(restored.received, backup.counts.received);
    assert.equal(restored.allocated, backup.counts.allocated);
    assert.ok(restored.sessionsRevoked);
    const zip = path.join(directory, 'manual.zip');
    await createDownloadZip({ file: backup.file, key, destination: zip });
    const manual = await restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: zip, database: database + '_zip' });
    zipRestored = true;
    assert.deepEqual(manual, { ...restored, database: database + '_zip' });
    await assert.rejects(restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: backup.file, database, key }), /already exists/);
    await assert.rejects(restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: backup.file, database: database+'_bad', key: randomBytes(32).toString('base64') }));
    const bytes = await readFile(backup.file); bytes[bytes.length - 20] ^= 1;
    const altered = backup.file+'.tampered'; await writeFile(altered, bytes, { mode: 0o600 });
    await assert.rejects(restoreBackup({ databaseUrl: process.env.DATABASE_URL, file: altered, database: database+'_bad', key }));
    const rows = await admin`SELECT 1 FROM pg_database WHERE datname = ${database+'_bad'}`;
    assert.equal(rows.length, 0, 'tampered archive must not create a database');
  } finally {
    if (zipRestored) await admin.unsafe(`DROP DATABASE ${database}_zip WITH (FORCE)`);
    if (created) await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`);
    await admin.end(); await rm(directory, { recursive: true, force: true });
  }
});
