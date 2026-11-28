import 'dotenv/config';
import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import postgres from 'postgres';
import { unzipSync, strFromU8 } from '../../node_modules/fflate/esm/index.mjs';
import { fixtureSession } from './authFixture.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function getBackupEnv() {
  return {
    databaseUrl: process.env.DATABASE_URL!,
    pgContainer: process.env.PG_CLIENT_CONTAINER,
  };
}

test('full backup & restore: DB + managed files, PPD fidelity, retention (6 weeks + repeat), missing attachment, failure isolation, concurrency & RBAC', { skip: !enabled }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);

  const { createBackup, createDownloadZip, restoreBackup, verifyZipIntegrity } = await import('../ops/backup.mjs');
  const { currentScheduleSlot } = await import('../ops/backup-status.mjs');
  const { BACKUP_RUN_LOCK_KEY, runBackupCycle } = await import('../ops/backup-loop.mjs');
  const { backupIsRecent } = await import('../ops/readiness.mjs');
  const { createZipArchive } = await import('../ops/zip.mjs');
  const { buildApp } = await import('../src/index.js');
  const { closeDatabase, db } = await import('../src/db/index.js');
  const { users } = await import('../src/db/schema.js');
  const { sql: drizzleSql } = await import('drizzle-orm');
  const { hash } = await import('@node-rs/argon2');

  const workDir = await mkdtemp(path.join(os.tmpdir(), 'audit-full-backup-'));
  const backupDir = path.join(workDir, 'backups');
  const sourceAttachmentsDir = path.join(workDir, 'source-attachments');
  const restoreAttachmentsDir = path.join(workDir, 'restored-attachments');
  const restoreDbFromZip = `audit_restore_zip_${Date.now()}`;
  const restoreDbFromEnc = `audit_restore_enc_${Date.now()}`;
  const restoreDbLegacy = `audit_restore_leg_${Date.now()}`;
  const restoreAttachmentsFromEnc = path.join(workDir, 'restored-enc-attachments');

  const origBackupDir = process.env.BACKUP_DIR;
  const origAttachmentsDir = process.env.ATTACHMENTS_DIR;
  process.env.BACKUP_DIR = backupDir;
  process.env.ATTACHMENTS_DIR = sourceAttachmentsDir;

  const key = randomBytes(32).toString('base64');
  const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;

  const createdDbs: string[] = [];

  try {
    app = await buildApp();
    await app.ready();
    const adminToken = await fixtureSession(app);

    const call = async (token: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
      const res = await app!.inject({
        method,
        url: `/api${url}`,
        ...(payload !== undefined ? { payload } : {}),
        cookies: { sessionId: token },
        headers: { 'idempotency-key': randomUUID() },
      });
      return { status: res.statusCode, headers: res.headers, body: res.body, raw: res.rawPayload };
    };

    // Create a non-admin user with customers.read & rentals.read to verify RBAC
    const roleId = randomUUID();
    await db.execute(drizzleSql`INSERT INTO access_roles (id, name, permissions) VALUES (${roleId}, 'Čtenář dokumentů', ARRAY['overview','customers.read','rentals.read']::text[])`);
    const userId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email: `reader-${Date.now()}@audit.invalid`,
      fullName: 'Čtenář Test',
      role: 'cashier',
      accessRoleId: roleId,
      passwordHash: await hash('Reader-Password-2026!'),
      credentialsVerifiedAt: new Date(),
    });
    const sid = randomUUID();
    const readerToken = app.jwt.sign({ userId, type: 'session', sid });
    const sidHash = createHash('sha256').update(sid).digest('hex');
    await db.execute(drizzleSql`INSERT INTO auth_sessions (id, user_id, kind, expires_at) VALUES (${sidHash}, ${userId}, 'session', now() + interval '1 day')`);

    // Capture baseline counts (test:audit runs multiple test files against one shared audit_* DB)
    const [baselineRow] = await db.execute(drizzleSql`SELECT
      (SELECT count(*)::int FROM documents WHERE file_url LIKE 'data:%') AS embedded,
      (SELECT count(*)::int FROM bank_transactions WHERE payment_type = 'cash') AS ppd_total,
      (SELECT count(*)::int FROM bank_transactions WHERE payment_type = 'cash' AND receipt_snapshot ? 'items') AS ppd_items`);
    const baselineEmbedded = Number(baselineRow.embedded);
    const baselinePpdTotal = Number(baselineRow.ppd_total);
    const baselinePpdWithItems = Number(baselineRow.ppd_items);

    // 1. Seed business records + embedded doc + managed docs (PDF, PNG, JPEG) + external URL + PPD
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    await call(adminToken, 'PUT', '/settings', {
      companyName: 'Test Zálohy s.r.o.',
      ico: '12345678',
      address: 'Zkušební 10, Praha',
      overdueGraceDays: 0,
    });

    const cust = JSON.parse((await call(adminToken, 'POST', '/customers', {
      name: 'Zákazník Záloha Původní',
      variableSymbol: '777001',
    })).body).data;

    const eq1 = JSON.parse((await call(adminToken, 'POST', '/equipment', {
      name: 'Zařízení Původní Název',
      type: 'Tiskárna',
      monthlyPrice: '1500',
    })).body).data;

    const rental = JSON.parse((await call(adminToken, 'POST', '/rentals', {
      customerId: cust.id,
      equipmentId: eq1.id,
      startDate: `${today.slice(0, 7)}-01`,
      monthlyPrice: '1500',
      firstMonthMode: 'full',
    })).body).data;

    // Issue PPD and then rename device & customer to test faithful historical PPD snapshot
    const ppd = JSON.parse((await call(adminToken, 'POST', '/finance/cash-payments', {
      customerId: cust.id,
      items: [{ scheduleId: rental.schedules[0].id, amount: '500' }],
      paymentDate: today,
    })).body).data;
    assert.match(ppd.receiptNumber, /^PPD-/);
    assert.equal(ppd.receiptSnapshot.items[0].deviceName, 'Zařízení Původní Název');

    assert.equal((await call(adminToken, 'PUT', `/equipment/${eq1.id}`, { name: 'Zařízení Přejmenované' })).status, 200);
    assert.equal((await call(adminToken, 'PUT', `/customers/${cust.id}`, { name: 'Zákazník Přejmenovaný' })).status, 200);

    // Embedded attachment in DB
    const embeddedPngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=', 'base64');
    const embeddedRes = await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      fileName: 'vlozeny_obrazek.png',
      mimeType: 'image/png',
      fileSizeBytes: embeddedPngBytes.length,
      fileUrl: `data:image/png;base64,${embeddedPngBytes.toString('base64')}`,
      documentType: 'other',
    });
    assert.equal(embeddedRes.status, 201);
    const embeddedDoc = JSON.parse(embeddedRes.body).data;

    // Managed attachments stored outside DB via API (PDF, PNG, JPEG)
    const managedPdfBytes = Buffer.concat([Buffer.from('%PDF-1.4\n%Smlouva-test\n'), randomBytes(1024)]);
    const managedPngBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(256)]);
    const managedJpgBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(256), Buffer.from([0xff, 0xd9])]);

    const pdfDoc = JSON.parse((await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      rentalId: rental.rental.id,
      fileName: 'Smlouva_nájem_č1.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: managedPdfBytes.length,
      fileUrl: `data:application/pdf;base64,${managedPdfBytes.toString('base64')}`,
      documentType: 'contract',
      storage: 'filesystem',
    })).body).data;
    assert.match(pdfDoc.fileUrl, /^\/uploads\/documents\/.*\.pdf$/);

    const pngDoc = JSON.parse((await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      rentalId: rental.rental.id,
      fileName: 'Predavaci_protokol_č2.png',
      mimeType: 'image/png',
      fileSizeBytes: managedPngBytes.length,
      fileUrl: `data:image/png;base64,${managedPngBytes.toString('base64')}`,
      documentType: 'handover_protocol',
      storage: 'filesystem',
    })).body).data;

    const jpgDoc = JSON.parse((await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      fileName: 'Fotodokumentace_kupni.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: managedJpgBytes.length,
      fileUrl: `data:image/jpeg;base64,${managedJpgBytes.toString('base64')}`,
      documentType: 'purchase_agreement',
      storage: 'filesystem',
    })).body).data;

    // External URL (must NEVER be downloaded automatically)
    const extRes = await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      fileName: 'Externi_navod.pdf',
      mimeType: 'application/pdf',
      fileUrl: 'https://external.example.invalid/navod.pdf',
      documentType: 'other',
    });
    assert.equal(extRes.status, 201);
    const extDoc = JSON.parse(extRes.body).data;

    // 2. Run 6 successful weekly backups (Mon 04:00 Europe/Prague) + 1 repeat in week 6
    const { databaseUrl } = getBackupEnv();
    const currentSlot = currentScheduleSlot(Date.now());
    const weekSlots = [6, 5, 4, 3, 2, 1].map((weeksBack) =>
      currentScheduleSlot(Date.parse(currentSlot.scheduledAt) - weeksBack * 7 * 86400_000 + 4 * 3600_000),
    );
    let latestZipName = '';
    for (let i = 0; i < weekSlots.length; i += 1) {
      const res = await runBackupCycle({
        databaseUrl,
        verifyDatabaseUrl: databaseUrl,
        directory: backupDir,
        attachmentsDir: sourceAttachmentsDir,
        key,
        now: new Date(Date.parse(weekSlots[i].scheduledAt) + 5_000),
        skipRemoteVerify: true,
      });
      assert.equal(res.ok, true, `Week ${i + 1} backup failed`);
      latestZipName = res.state.filename!;
    }

    const expectedSixSlotKeys = weekSlots.slice(1).reverse().map((s) => s.slotKey);
    const statusAfter6 = JSON.parse(await readFile(path.join(backupDir, 'backup-status.json'), 'utf8'));
    assert.equal(statusAfter6.history.length, 5, 'Must retain 5 weekly ZIPs');
    assert.deepEqual(
      statusAfter6.history.map((h: { slotKey: string }) => h.slotKey),
      expectedSixSlotKeys,
    );
    const zipsAfter6 = (await readdir(backupDir)).filter((name) => name.endsWith('.zip'));
    assert.equal(zipsAfter6.length, 5);

    // Repeat run in week 6 must NOT evict week 2
    const repeatTimeMs = Date.parse(weekSlots[5].scheduledAt) + 8 * 3600_000;
    const repeatRes = await runBackupCycle({
      databaseUrl,
      verifyDatabaseUrl: databaseUrl,
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key,
      now: new Date(repeatTimeMs),
      skipRemoteVerify: true,
    });
    assert.equal(repeatRes.ok, true);
    assert.equal(repeatRes.state.history.length, 5);
    assert.deepEqual(
      repeatRes.state.history.map((h) => h.slotKey),
      expectedSixSlotKeys,
    );
    assert.notEqual(repeatRes.state.filename, latestZipName);
    latestZipName = repeatRes.state.filename!;
    assert.equal((await readdir(backupDir)).filter((name) => name.endsWith('.zip')).length, 5);
    assert.equal(await backupIsRecent(backupDir, repeatTimeMs + 60_000), true);

    // 3. RBAC & API checks on backup endpoints + document content serving
    const statusForReader = await call(readerToken, 'GET', '/settings/backup-status');
    assert.equal(statusForReader.status, 403);
    const downloadForReader = await call(readerToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(latestZipName)}`);
    assert.equal(downloadForReader.status, 403);

    // Reader has customers.read & rentals.read -> can read doc content, but external_url returns 400
    assert.equal((await call(readerToken, 'GET', `/documents/${pdfDoc.id}/content`)).status, 200);
    assert.equal((await call(readerToken, 'GET', `/documents/${extDoc.id}/content`)).status, 400);

    // Admin downloads latest ZIP + oldest retained ZIP from the 5-copy history
    const adminStatusRes = await call(adminToken, 'GET', '/settings/backup-status');
    assert.equal(adminStatusRes.status, 200);
    const adminStatus = JSON.parse(adminStatusRes.body).data;
    assert.equal(adminStatus.history.length, 5);
    assert.equal(adminStatus.managedAttachments, 3);
    assert.equal(adminStatus.embeddedAttachments, baselineEmbedded + 1);
    assert.equal(adminStatus.externalUrls, 1);

    const oldestZipName = adminStatus.history[4].filename;
    const dlOldest = await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(oldestZipName)}`);
    assert.equal(dlOldest.status, 200);
    assert.equal(dlOldest.raw.length, adminStatus.history[4].size);

    const dlLatest = await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(latestZipName)}`);
    assert.equal(dlLatest.status, 200);
    assert.equal(dlLatest.raw.length, adminStatus.size);

    assert.equal((await call(adminToken, 'GET', '/settings/backup-download?filename=..%2Fsecret.zip')).status, 404);

    // Save the downloaded ZIP locally and verify manifest + lossless contents
    const downloadedZipPath = path.join(workDir, 'downloaded-latest.zip');
    await writeFile(downloadedZipPath, dlLatest.raw);
    const members = unzipSync(dlLatest.raw);
    const manifest = JSON.parse(strFromU8(members['manifest.json']));
    assert.equal(manifest.format, 'rental-full-zip-v2');
    assert.equal(manifest.formatVersion, 2);
    assert.ok(manifest.appVersion);
    assert.ok(manifest.schemaVersion.migrationCount >= 34);
    assert.equal(manifest.embeddedAttachments.count, baselineEmbedded + 1);
    assert.equal(manifest.attachments.length, 3);
    assert.equal(manifest.externalUrls.count, 1);
    assert.equal(manifest.externalUrls.downloadedAutomatically, false);
    assert.equal(manifest.externalUrls.items[0].host, 'external.example.invalid');
    assert.equal(manifest.generatedDocuments.ppd.total, baselinePpdTotal + 1);
    assert.equal(manifest.generatedDocuments.ppd.withItems, baselinePpdWithItems + 1);

    // Verify lossless exact bytes in ZIP
    const pdfAtt = manifest.attachments.find((a: { documentId: string }) => a.documentId === pdfDoc.id);
    const pngAtt = manifest.attachments.find((a: { documentId: string }) => a.documentId === pngDoc.id);
    const jpgAtt = manifest.attachments.find((a: { documentId: string }) => a.documentId === jpgDoc.id);
    assert.equal(sha256(Buffer.from(members[pdfAtt.archivePath])), sha256(managedPdfBytes));
    assert.equal(sha256(Buffer.from(members[pngAtt.archivePath])), sha256(managedPngBytes));
    assert.equal(sha256(Buffer.from(members[jpgAtt.archivePath])), sha256(managedJpgBytes));

    // 4. Integrity-only verification vs restore verification
    const week7StartMs = Date.parse(currentSlot.scheduledAt) + 5_000;
    const integrityOnlyRes = await runBackupCycle({
      databaseUrl,
      verifyDatabaseUrl: databaseUrl,
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key,
      now: new Date(week7StartMs),
      skipRestoreVerify: true,
      skipRemoteVerify: true,
    });
    assert.equal(integrityOnlyRes.ok, true);
    assert.ok(integrityOnlyRes.state.integrityVerifiedAt);
    assert.equal(integrityOnlyRes.state.restoreVerifiedAt, null);
    assert.equal(integrityOnlyRes.state.verifiedBackupFilename, latestZipName);
    assert.equal(await backupIsRecent(backupDir), false, 'Integrity check alone must not satisfy readiness');

    // Run full restore verification for current week slot
    const fullWeek7 = await runBackupCycle({
      databaseUrl,
      verifyDatabaseUrl: databaseUrl,
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key,
      now: new Date(week7StartMs + 300_000),
      skipRemoteVerify: true,
    });
    assert.equal(fullWeek7.ok, true);
    assert.ok(fullWeek7.state.restoreVerifiedAt);
    assert.equal(fullWeek7.state.verifiedBackupFilename, fullWeek7.state.filename);
    assert.equal(await backupIsRecent(backupDir), true);

    // 5. Missing managed attachment must fail cleanly & preserve all 5 valid copies
    const deletedTempPath = path.join(sourceAttachmentsDir, jpgAtt.storagePath);
    const savedJpgBackup = await readFile(deletedTempPath);
    await rm(deletedTempPath);
    const missingRun = await runBackupCycle({
      databaseUrl,
      verifyDatabaseUrl: databaseUrl,
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key,
      now: new Date(Date.now() - 2_000),
      skipRemoteVerify: true,
    });
    assert.equal(missingRun.ok, false);
    assert.equal(missingRun.failure, 'attachments');
    assert.ok(missingRun.state.lastAttempt?.missingAttachments.some((line) => line.includes('Fotodokumentace_kupni.jpg')));
    assert.equal(missingRun.state.history.length, 5);
    assert.equal(missingRun.state.filename, fullWeek7.state.filename);
    assert.equal(await backupIsRecent(backupDir), false);
    // Existing latest ZIP must still be downloadable even after a failed attempt!
    assert.equal((await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(fullWeek7.state.filename!)}`)).status, 200);
    await writeFile(deletedTempPath, savedJpgBackup, { mode: 0o600 });

    // Failed restore run between valid copies must NOT evict any valid copy
    const badVerifyRun = await runBackupCycle({
      databaseUrl,
      verifyDatabaseUrl: 'postgresql://invalid:invalid@127.0.0.1:1/nonexistent',
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key,
      now: new Date(Date.now() - 1_000),
      skipRemoteVerify: true,
    });
    assert.equal(badVerifyRun.ok, false);
    assert.equal(badVerifyRun.failure, 'restore');
    assert.equal(badVerifyRun.state.history.length, 5);
    assert.equal((await readdir(backupDir)).filter((name) => name.endsWith('.zip')).length, 5);

    // 6. Concurrency test: DELETE /api/documents/:id waits for backup staging shared lock
    const extraManaged = JSON.parse((await call(adminToken, 'POST', '/documents', {
      customerId: cust.id,
      fileName: 'soubezny_test.png',
      mimeType: 'image/png',
      fileSizeBytes: managedPngBytes.length,
      fileUrl: `data:image/png;base64,${managedPngBytes.toString('base64')}`,
      documentType: 'other',
      storage: 'filesystem',
    })).body).data;

    let deletePromise: Promise<Awaited<ReturnType<typeof call>>> | undefined;
    let deleteResolvedDuringHook = false;
    const concBackupDir = path.join(workDir, 'conc-backups');
    await mkdir(concBackupDir, { recursive: true, mode: 0o700 });
    const concBackup = await createBackup({
      databaseUrl,
      directory: concBackupDir,
      key,
      attachmentsDir: sourceAttachmentsDir,
      onAttachmentsStaged: async () => {
        deletePromise = call(adminToken, 'DELETE', `/documents/${extraManaged.id}`).then((res) => {
          deleteResolvedDuringHook = true;
          return res;
        });
        await new Promise((r) => setTimeout(r, 150));
        assert.equal(deleteResolvedDuringHook, false, 'DELETE must wait while backup holds shared lock');
      },
    });
    const deleteRes = await deletePromise!;
    assert.equal(deleteRes.status, 200);
    // File was deleted AFTER commit, yet the backup captured it consistently!
    const extraPath = path.join(sourceAttachmentsDir, extraManaged.fileUrl.slice('/uploads/'.length));
    await assert.rejects(stat(extraPath));
    assert.ok(concBackup.manifest.attachments.some((a: { documentId: string }) => a.documentId === extraManaged.id));

    // 6b. Evicted restore-verified copy must NOT be attributed to any remaining file, and single-scheduler lock skips concurrent runs
    const evictBackupDir = path.join(workDir, 'evict-backups');
    await mkdir(evictBackupDir, { recursive: true, mode: 0o700 });
    process.env.BACKUP_DIR = evictBackupDir;
    try {
      const evictSlots = [5, 4, 3, 2, 1, 0].map((weeksBack) =>
        currentScheduleSlot(Date.parse(currentSlot.scheduledAt) - weeksBack * 7 * 86400_000 + 4 * 3600_000),
      );
      const w1Evict = await runBackupCycle({
        databaseUrl,
        verifyDatabaseUrl: databaseUrl,
        directory: evictBackupDir,
        attachmentsDir: sourceAttachmentsDir,
        key,
        now: new Date(Date.parse(evictSlots[0].scheduledAt) + 5_000),
        skipRestoreVerify: false,
        skipRemoteVerify: true,
      });
      assert.equal(w1Evict.ok, true);
      const evictedVerifiedName = w1Evict.state.filename!;
      const evictedVerifiedAt = w1Evict.state.createdAt!;

      let latestIntegrityName = '';
      for (let i = 1; i < evictSlots.length; i += 1) {
        const res = await runBackupCycle({
          databaseUrl,
          verifyDatabaseUrl: databaseUrl,
          directory: evictBackupDir,
          attachmentsDir: sourceAttachmentsDir,
          key,
          now: new Date(Date.parse(evictSlots[i].scheduledAt) + 5_000),
          skipRestoreVerify: true,
          skipRemoteVerify: true,
        });
        assert.equal(res.ok, true);
        latestIntegrityName = res.state.filename!;
      }

      await assert.rejects(stat(path.join(evictBackupDir, evictedVerifiedName)));
      const evictStatusRes = await call(adminToken, 'GET', '/settings/backup-status');
      assert.equal(evictStatusRes.status, 200);
      const evictStatus = JSON.parse(evictStatusRes.body).data;
      assert.equal(evictStatus.filename, latestIntegrityName);
      assert.notEqual(evictStatus.filename, evictedVerifiedName);
      assert.equal(evictStatus.restoreVerifiedAt, null);
      assert.equal(evictStatus.verifiedBackupFilename, evictedVerifiedName);
      assert.equal(evictStatus.verifiedBackupAt, evictedVerifiedAt);
      assert.equal(evictStatus.verifiedBackupRetained, false);
      assert.equal(evictStatus.history.length, 5);
      assert.ok(evictStatus.history.every((item: { filename: string; restoreVerifiedAt: string | null; integrityVerifiedAt: string | null }) => (
        item.filename !== evictedVerifiedName && item.restoreVerifiedAt === null && item.integrityVerifiedAt !== null
      )));
      assert.equal(await backupIsRecent(evictBackupDir), false);
      assert.equal((await call(adminToken, 'GET', `/settings/backup-download?filename=${encodeURIComponent(evictedVerifiedName)}`)).status, 404);

      const lockHolder = postgres(databaseUrl, { max: 1, onnotice: () => {} });
      try {
        await lockHolder`SELECT pg_advisory_lock(${BACKUP_RUN_LOCK_KEY})`;
        const skippedRun = await runBackupCycle({
          databaseUrl,
          verifyDatabaseUrl: databaseUrl,
          directory: evictBackupDir,
          attachmentsDir: sourceAttachmentsDir,
          key,
          now: new Date(),
          skipRemoteVerify: true,
        });
        assert.equal(skippedRun.ok, true);
        assert.equal(skippedRun.skipped, true);
        assert.equal(skippedRun.reason, 'already_running');
        const statusAfterSkip = JSON.parse(await readFile(path.join(evictBackupDir, 'backup-status.json'), 'utf8'));
        assert.equal(statusAfterSkip.filename, latestIntegrityName);
        assert.equal(statusAfterSkip.lastAttempt?.status, 'success');
      } finally {
        await lockHolder`SELECT pg_advisory_unlock(${BACKUP_RUN_LOCK_KEY})`.catch(() => {});
        await lockHolder.end().catch(() => {});
      }
    } finally {
      process.env.BACKUP_DIR = backupDir;
    }

    // 7. Restore from the single downloaded ZIP AFTER completely deleting sourceAttachmentsDir!
    await rm(sourceAttachmentsDir, { recursive: true, force: true });
    const restoredZip = await restoreBackup({
      databaseUrl,
      file: downloadedZipPath,
      database: restoreDbFromZip,
      attachmentsDir: restoreAttachmentsDir,
    });
    createdDbs.push(restoreDbFromZip);

    assert.equal(restoredZip.format, 'rental-full-zip-v2');
    assert.equal(restoredZip.restoredAttachmentsCount, 3);
    assert.equal(restoredZip.externalUrlsCount, 1);
    assert.equal(restoredZip.sessionsRevoked, true);
    assert.equal(sha256(await readFile(path.join(restoreAttachmentsDir, pdfAtt.storagePath))), sha256(managedPdfBytes));
    assert.equal(sha256(await readFile(path.join(restoreAttachmentsDir, pngAtt.storagePath))), sha256(managedPngBytes));
    assert.equal(sha256(await readFile(path.join(restoreAttachmentsDir, jpgAtt.storagePath))), sha256(managedJpgBytes));

    // Check restored DB data directly (PPD faithful snapshot, customer/rental links, embedded attachment, zero active sessions)
    const restoredUrl = new URL(databaseUrl);
    restoredUrl.pathname = `/${restoreDbFromZip}`;
    const restoredDb = postgres(restoredUrl.toString(), { max: 1, onnotice: () => {} });
    try {
      const [restoredPpd] = await restoredDb`SELECT receipt_number, amount, receipt_snapshot FROM bank_transactions WHERE id = ${ppd.id}`;
      assert.equal(restoredPpd.receipt_number, ppd.receiptNumber);
      assert.equal(restoredPpd.amount, '500.00');
      assert.equal(restoredPpd.receipt_snapshot.payerName, 'Zákazník Záloha Původní');
      assert.equal(restoredPpd.receipt_snapshot.items[0].deviceName, 'Zařízení Původní Název');

      const [restoredEmbedded] = await restoredDb`SELECT file_url, file_name FROM documents WHERE id = ${embeddedDoc.id}`;
      assert.equal(restoredEmbedded.file_name, 'vlozeny_obrazek.png');
      assert.equal(
        sha256(Buffer.from(restoredEmbedded.file_url.split(',')[1], 'base64')),
        sha256(embeddedPngBytes),
      );

      const [activeSess] = await restoredDb`SELECT count(*)::int AS cnt FROM auth_sessions WHERE revoked_at IS NULL`;
      assert.equal(activeSess.cnt, 0);
    } finally {
      await restoredDb.end();
    }

    // Refuse overwrite of existing DB or non-empty attachments directory
    await assert.rejects(restoreBackup({ databaseUrl, file: downloadedZipPath, database: restoreDbFromZip, attachmentsDir: path.join(workDir, 'other-att') }), /already exists/);
    await assert.rejects(restoreBackup({ databaseUrl, file: downloadedZipPath, database: `${restoreDbFromZip}_2`, attachmentsDir: restoreAttachmentsDir }), /already exists and is not empty/);

    // 8. Verify encrypted RENTALBK2 .backup file includes attachments, restores cleanly, and rejects wrong key/tampering
    const latestEncFile = path.join(backupDir, fullWeek7.state.history[0].filename.replace(/\.zip$/, '.backup'));
    const restoredEnc = await restoreBackup({
      databaseUrl,
      file: latestEncFile,
      database: restoreDbFromEnc,
      key,
      attachmentsDir: restoreAttachmentsFromEnc,
    });
    createdDbs.push(restoreDbFromEnc);
    assert.equal(restoredEnc.restoredAttachmentsCount, 3);
    assert.equal(sha256(await readFile(path.join(restoreAttachmentsFromEnc, pdfAtt.storagePath))), sha256(managedPdfBytes));

    await assert.rejects(restoreBackup({
      databaseUrl,
      file: latestEncFile,
      database: `${restoreDbFromEnc}_badkey`,
      key: randomBytes(32).toString('base64'),
      attachmentsDir: path.join(workDir, 'badkey-att'),
    }));
    const encBytes = await readFile(latestEncFile);
    encBytes[encBytes.length - 24] ^= 1;
    const tamperedEnc = `${latestEncFile}.tampered`;
    await writeFile(tamperedEnc, encBytes, { mode: 0o600 });
    await writeFile(`${tamperedEnc}.json`, await readFile(`${latestEncFile}.json`), { mode: 0o600 });
    await assert.rejects(restoreBackup({
      databaseUrl,
      file: tamperedEnc,
      database: `${restoreDbFromEnc}_tampered`,
      key,
      attachmentsDir: path.join(workDir, 'tampered-att'),
    }));

    // 9. Backward compatibility: legacy rental-pg-zip-v1 AND legacy RENTALBK1 encrypted backup both restore cleanly
    const legacyZip = path.join(workDir, 'legacy-v1.zip');
    const dumpBuf = Buffer.from(members['database.dump']);
    await createZipArchive([
      { name: 'database.dump', content: dumpBuf },
      {
        name: 'manifest.json',
        content: Buffer.from(JSON.stringify({
          format: 'rental-pg-zip-v1',
          createdAt: manifest.createdAt,
          counts: manifest.counts,
          bytes: dumpBuf.length,
          sha256: sha256(dumpBuf),
        })),
      },
    ], legacyZip);
    const restoredLegacy = await restoreBackup({
      databaseUrl,
      file: legacyZip,
      database: restoreDbLegacy,
    });
    createdDbs.push(restoreDbLegacy);
    assert.equal(restoredLegacy.format, 'rental-pg-zip-v1');
    assert.equal(restoredLegacy.customers, manifest.counts.customers);

    const legacyBk1Path = path.join(workDir, 'legacy-v1.backup');
    const iv1 = randomBytes(12);
    const cipher1 = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64'), iv1);
    const enc1Body = Buffer.concat([cipher1.update(dumpBuf), cipher1.final()]);
    const fullBk1 = Buffer.concat([Buffer.from('RENTALBK1'), iv1, enc1Body, cipher1.getAuthTag()]);
    await writeFile(legacyBk1Path, fullBk1, { mode: 0o600 });
    await writeFile(`${legacyBk1Path}.json`, JSON.stringify({
      format: 'rental-aes256gcm-v1',
      createdAt: manifest.createdAt,
      bytes: fullBk1.length,
      sha256: sha256(fullBk1),
      counts: manifest.counts,
    }), { mode: 0o600 });
    const legacyConvertedZip = path.join(workDir, 'legacy-v1-converted.zip');
    await createDownloadZip({ file: legacyBk1Path, key, destination: legacyConvertedZip });
    assert.equal((await verifyZipIntegrity(legacyConvertedZip)).manifest.format, 'rental-pg-zip-v1');
    const restoreDbLegacyBk1 = `${restoreDbLegacy}_bk1`;
    const restoredBk1 = await restoreBackup({
      databaseUrl,
      file: legacyBk1Path,
      database: restoreDbLegacyBk1,
      key,
    });
    createdDbs.push(restoreDbLegacyBk1);
    assert.equal(restoredBk1.customers, manifest.counts.customers);
    assert.equal(restoredBk1.sessionsRevoked, true);
  } finally {
    if (origBackupDir === undefined) delete process.env.BACKUP_DIR;
    else process.env.BACKUP_DIR = origBackupDir;
    if (origAttachmentsDir === undefined) delete process.env.ATTACHMENTS_DIR;
    else process.env.ATTACHMENTS_DIR = origAttachmentsDir;

    await app?.close().catch(() => {});
    await closeDatabase().catch(() => {});
    for (const dbName of createdDbs) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => {});
    }
    await admin.end().catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
});
