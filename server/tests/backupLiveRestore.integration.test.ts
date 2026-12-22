import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import postgres from 'postgres';

const enabled = process.env.AUDIT_INTEGRATION === '1';

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

test('live backup restore endpoint: password gate, RBAC, safety backup, DB + attachment atomic swap, session revocation & audit log', { skip: !enabled }, async () => {
  const sourceUrl = process.env.DATABASE_URL!;
  assert.match(new URL(sourceUrl).pathname, /^\/audit_/);

  const liveDbName = `audit_live_restore_${Date.now()}`;
  const liveDbUrlObj = new URL(sourceUrl);
  liveDbUrlObj.pathname = `/${liveDbName}`;
  const liveDbUrl = liveDbUrlObj.toString();

  const adminConn = postgres(sourceUrl, { max: 1, onnotice: () => {} });
  await adminConn.unsafe(`CREATE DATABASE ${liveDbName}`);

  const origDatabaseUrl = process.env.DATABASE_URL;
  const origBackupDir = process.env.BACKUP_DIR;
  const origAttachmentsDir = process.env.ATTACHMENTS_DIR;
  const origBackupKeyFile = process.env.BACKUP_KEY_FILE;

  const workDir = await mkdtemp(path.join(os.tmpdir(), 'audit-live-restore-'));
  const backupDir = path.join(workDir, 'backups');
  const attachmentsDir = path.join(workDir, 'attachments');
  await mkdir(backupDir, { recursive: true, mode: 0o700 });
  await mkdir(attachmentsDir, { recursive: true, mode: 0o700 });

  process.env.DATABASE_URL = liveDbUrl;
  process.env.BACKUP_DIR = backupDir;
  process.env.ATTACHMENTS_DIR = attachmentsDir;

  let app: Awaited<ReturnType<(typeof import('../src/index.js'))['buildApp']>> | undefined;
  let closeDatabase: (() => Promise<void>) | undefined;

  try {
    const backend = await import('../src/index.js');
    ({ closeDatabase } = await import('../src/db/index.js'));
    const { db } = await import('../src/db/index.js');
    const { users } = await import('../src/db/schema.js');
    const { sql: drizzleSql } = await import('drizzle-orm');
    const { hash } = await import('@node-rs/argon2');

    app = await backend.buildApp();
    await app.ready();

    const adminEmail = `live-admin-${Date.now()}@audit.invalid`;
    const adminPassword = 'Live-Restore-Admin-Password-2026!';
    const adminId = randomUUID();
    await db.insert(users).values({
      id: adminId,
      email: adminEmail,
      fullName: 'Správce Obnovy',
      role: 'admin',
      passwordHash: await hash(adminPassword),
      mustChangePassword: false,
      credentialsVerifiedAt: new Date(),
    });

    const roleId = randomUUID();
    await db.execute(drizzleSql`INSERT INTO access_roles (id, name, permissions) VALUES (${roleId}, 'Běžný účet', ARRAY['overview','customers.read']::text[])`);
    const readerEmail = `live-reader-${Date.now()}@audit.invalid`;
    const readerPassword = 'Live-Reader-Password-2026!';
    await db.insert(users).values({
      id: randomUUID(),
      email: readerEmail,
      fullName: 'Čtenář Obnovy',
      role: 'cashier',
      accessRoleId: roleId,
      passwordHash: await hash(readerPassword),
      mustChangePassword: false,
      credentialsVerifiedAt: new Date(),
    });

    const login = async (email: string, password: string) => {
      const res = await app!.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      });
      assert.equal(res.statusCode, 200);
      const sessionCookie = res.cookies.find((c) => c.name === 'sessionId');
      assert.ok(sessionCookie?.value);
      return sessionCookie.value;
    };

    const call = async (
      token: string,
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      payload?: unknown,
      extraHeaders?: Record<string, string>,
    ) => {
      const res = await app!.inject({
        method,
        url: `/api${url}`,
        ...(payload !== undefined ? { payload } : {}),
        headers: { 'idempotency-key': randomUUID(), ...extraHeaders },
        cookies: { sessionId: token },
      });
      return { status: res.statusCode, headers: res.headers, body: res.body, raw: res.rawPayload, cookies: res.cookies };
    };

    let adminToken = await login(adminEmail, adminPassword);
    const readerToken = await login(readerEmail, readerPassword);

    // Seed State A: original customer + managed PDF attachment
    const custRes = await call(adminToken, 'POST', '/customers', { name: 'Zákazník Původní Stav A', variableSymbol: '777101' });
    assert.equal(custRes.status, 201);
    const customer = JSON.parse(custRes.body).data;

    const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.4\n%LiveRestoreDocA\n'), randomBytes(512)]);
    const docRes = await call(adminToken, 'POST', '/documents', {
      customerId: customer.id,
      fileName: 'Smlouva_Stav_A.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: pdfBytes.length,
      fileUrl: `data:application/pdf;base64,${pdfBytes.toString('base64')}`,
      documentType: 'contract',
      storage: 'filesystem',
    });
    assert.equal(docRes.status, 201);
    const docA = JSON.parse(docRes.body).data;
    const docAPath = path.join(attachmentsDir, docA.fileUrl.slice('/uploads/'.length));
    assert.equal(sha256(await readFile(docAPath)), sha256(pdfBytes));

    // Create backup of State A
    const createRes = await call(adminToken, 'POST', '/settings/backup-create');
    assert.equal(createRes.status, 201);
    const backupAFilename = JSON.parse(createRes.body).data.backup.filename as string;
    const dlRes = await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(backupAFilename)}`);
    assert.equal(dlRes.status, 200);
    const backupAZip = dlRes.raw;

    // Mutate to State B: rename customer, add extra customer, delete attachment file on disk
    assert.equal((await call(adminToken, 'PUT', `/customers/${customer.id}`, { name: 'Zákazník Změněný Stav B' })).status, 200);
    const extraCustRes = await call(adminToken, 'POST', '/customers', { name: 'Zákazník Navíc Stav B', variableSymbol: '777202' });
    assert.equal(extraCustRes.status, 201);
    const extraCustId = JSON.parse(extraCustRes.body).data.id;

    const [migration] = await db.execute<{ tag: string; hash: string }>(
      drizzleSql`SELECT tag, hash FROM drizzle.audit_migrations ORDER BY tag LIMIT 1`,
    );
    await db.execute(drizzleSql`UPDATE drizzle.audit_migrations SET hash = 'incompatible' WHERE tag = ${migration.tag}`);
    const incompatibleBackup = await call(adminToken, 'POST', '/settings/backup-create');
    await db.execute(drizzleSql`UPDATE drizzle.audit_migrations SET hash = ${migration.hash} WHERE tag = ${migration.tag}`);
    assert.equal(incompatibleBackup.status, 201);
    const incompatibleName = JSON.parse(incompatibleBackup.body).data.backup.filename;
    const incompatibleZip = await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(incompatibleName)}`);
    assert.equal(incompatibleZip.status, 200);
    const stagedIncompatible = await call(
      adminToken, 'POST', '/settings/backup-upload', incompatibleZip.raw,
      { 'content-type': 'application/zip', 'x-backup-filename': 'nekompatibilni.zip' },
    );
    assert.equal(stagedIncompatible.status, 200);
    const incompatibleRestore = await call(adminToken, 'POST', '/settings/backup-restore', {
      uploadToken: JSON.parse(stagedIncompatible.body).data.uploadToken,
      password: adminPassword,
    });
    assert.equal(incompatibleRestore.status, 422);
    assert.equal((await call(adminToken, 'GET', `/customers/${extraCustId}`)).status, 200);

    await rm(docAPath, { force: true }); // Deleted file also exercises MissingAttachmentsError fallback during safety dump!

    // Stage backup A for restore
    const stageRes = await call(
      adminToken,
      'POST',
      '/settings/backup-upload',
      backupAZip,
      { 'content-type': 'application/zip', 'x-backup-filename': 'zaloha-stav-a.zip' },
    );
    assert.equal(stageRes.status, 200);
    const uploadToken = JSON.parse(stageRes.body).data.uploadToken as string;

    // Non-admin RBAC 403
    const nonAdminRestore = await call(readerToken, 'POST', '/settings/backup-restore', {
      uploadToken,
      password: readerPassword,
    });
    assert.equal(nonAdminRestore.status, 403);

    // Wrong password -> 400 (NOT 401!) and staged archive remains usable
    const badPwRestore = await call(adminToken, 'POST', '/settings/backup-restore', {
      uploadToken,
      password: 'Wrong-Password-123!',
    });
    assert.equal(badPwRestore.status, 400);
    assert.match(JSON.parse(badPwRestore.body).error.message, /Nesprávné heslo/);
    assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 2);

    // Correct password -> 200 live restore + session revocation + safety pre-restore dump (since docA file was deleted in State B)
    const restoreRes = await call(adminToken, 'POST', '/settings/backup-restore', {
      uploadToken,
      password: adminPassword,
    });
    assert.equal(restoreRes.status, 200);
    const restoreBody = JSON.parse(restoreRes.body).data;
    assert.equal(restoreBody.restored, true);
    assert.equal(restoreBody.requiresRelogin, true);
    assert.equal(restoreBody.filename, 'zaloha-stav-a.zip');
    assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 0);
    assert.equal((await readdir(path.join(backupDir, '.pre-restore-safety'))).length, 1);

    // Old sessions must be revoked
    assert.equal((await call(adminToken, 'GET', '/customers')).status, 401);
    assert.equal((await call(readerToken, 'GET', '/customers')).status, 401);

    // Re-login against restored database
    adminToken = await login(adminEmail, adminPassword);

    // Verify DB reverted to State A & attachments restored with exact SHA-256
    const restoredCustRes = await call(adminToken, 'GET', `/customers/${customer.id}`);
    assert.equal(restoredCustRes.status, 200);
    assert.equal(JSON.parse(restoredCustRes.body).data.name, 'Zákazník Původní Stav A');
    assert.equal((await call(adminToken, 'GET', `/customers/${extraCustId}`)).status, 404);
    assert.equal(sha256(await readFile(docAPath)), sha256(pdfBytes));

    // Verify audit event logged in restored database
    const auditRes = JSON.parse((await call(adminToken, 'GET', '/access/audit?limit=20')).body).data;
    assert.ok(auditRes.items.some((item: { title: string }) => item.title === 'Obnova aplikace ze zálohy'));

    // Verify new writes work cleanly on resumed pool + full safety ZIP when attachments are intact
    const cust2Res = await call(adminToken, 'POST', '/customers', { name: 'Zákazník Po Obnově C', variableSymbol: '777303' });
    assert.equal(cust2Res.status, 201);

    // A copy from Google Drive must pass through the same staged restore as the downloaded ZIP.
    const key = randomBytes(32).toString('base64');
    const keyFile = path.join(workDir, 'archive.key');
    const zipFile = path.join(workDir, 'source.zip');
    const encryptedFile = path.join(workDir, 'drive.backup');
    await writeFile(keyFile, key, { mode: 0o600 });
    process.env.BACKUP_KEY_FILE = keyFile;
    await writeFile(zipFile, backupAZip, { mode: 0o600 });
    const { encryptZipForBackup } = await import('../ops/backup.mjs');
    await encryptZipForBackup({ file: zipFile, destination: encryptedFile, key });
    const encrypted = await readFile(encryptedFile);
    const stage2Res = await call(
      adminToken,
      'POST',
      '/settings/backup-upload',
      encrypted,
      { 'content-type': 'application/octet-stream', 'x-backup-filename': 'drive.backup' },
    );
    assert.equal(stage2Res.status, 200, stage2Res.body);
    const token2 = JSON.parse(stage2Res.body).data.uploadToken as string;
    assert.equal(sha256(await readFile(path.join(backupDir, '.verify-staging', `${token2}.zip`))), sha256(backupAZip));
    const restore2Res = await call(adminToken, 'POST', '/settings/backup-restore', {
      uploadToken: token2,
      password: adminPassword,
    });
    assert.equal(restore2Res.status, 200);
    const restore2Body = JSON.parse(restore2Res.body).data;
    assert.ok(restore2Body.safetyBackupFilename, 'Full manual safety backup should be created when live attachments are intact');

    adminToken = await login(adminEmail, adminPassword);
    const statusAfterRestore2 = JSON.parse((await call(adminToken, 'GET', '/settings/backup-status')).body).data;
    assert.ok(statusAfterRestore2.history.some((h: { filename: string }) => h.filename === restore2Body.safetyBackupFilename));
    assert.equal((await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(restore2Body.safetyBackupFilename)}`)).status, 200);

    encrypted[encrypted.length - 1] ^= 1;
    const corruptUpload = await call(adminToken, 'POST', '/settings/backup-upload', encrypted, {
      'content-type': 'application/octet-stream',
      'x-backup-filename': 'poruseny.backup',
    });
    assert.equal(corruptUpload.status, 400);
    assert.match(corruptUpload.body, /Šifrovanou zálohu se nepodařilo otevřít/);
    assert.deepEqual(await readdir(path.join(backupDir, '.verify-staging')), []);
  } finally {
    if (origDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = origDatabaseUrl;
    if (origBackupDir === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = origBackupDir;
    if (origAttachmentsDir === undefined) delete process.env.ATTACHMENTS_DIR;
    else process.env.ATTACHMENTS_DIR = origAttachmentsDir;
    if (origBackupKeyFile === undefined) delete process.env.BACKUP_KEY_FILE;
    else process.env.BACKUP_KEY_FILE = origBackupKeyFile;

    await app?.close().catch(() => {});
    await closeDatabase?.().catch(() => {});
    await adminConn.unsafe(`DROP DATABASE IF EXISTS ${liveDbName} WITH (FORCE)`).catch(() => {});
    await adminConn.end().catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
});
