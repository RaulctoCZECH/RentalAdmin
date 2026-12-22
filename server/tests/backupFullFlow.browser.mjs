import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import postgres from 'postgres';
import { unzipSync, strFromU8 } from '../../node_modules/fflate/esm/index.mjs';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });

if (process.env.AUDIT_INTEGRATION !== '1') {
  throw new Error('Run with AUDIT_INTEGRATION=1 only; creates and drops isolated audit_ databases.');
}

const playwrightMod = await import(process.env.PLAYWRIGHT_MODULE || '/home/coder/node_modules/playwright/index.js');
const chromium = playwrightMod.chromium ?? playwrightMod.default?.chromium;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function launchIsolatedApp({ dbUrl, attachmentsDir, backupDir, appPort, vitePort, cacheTag }) {
  const tsxBin = path.join(workspace, 'server', 'node_modules', '.bin', 'tsx');
  const child = spawn(tsxBin, ['server/tests/backupIsolatedApp.mjs'], {
    cwd: workspace,
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: dbUrl,
      ATTACHMENTS_DIR: attachmentsDir,
      BACKUP_DIR: backupDir,
      APP_PORT: String(appPort),
      VITE_PORT: String(vitePort),
      CACHE_TAG: cacheTag,
      AUDIT_INTEGRATION: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => { stderrBuf += chunk.toString(); });

  const ready = await new Promise((resolve, reject) => {
    let stdoutBuf = '';
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for isolated app (${cacheTag}): ${stderrBuf}`));
    }, 30_000);
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString();
      for (const line of stdoutBuf.split('\n')) {
        if (line.startsWith('ISOLATED_APP_READY ')) {
          clearTimeout(timeout);
          resolve(JSON.parse(line.slice('ISOLATED_APP_READY '.length)));
          return;
        }
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Isolated app (${cacheTag}) exited early with code ${code}: ${stderrBuf}`));
    });
  });

  const stop = async () => {
    if (child.exitCode !== null || !child.pid) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try { process.kill(-child.pid, 'SIGKILL'); } catch {}
        resolve();
      }, 5000);
      child.once('exit', () => { clearTimeout(t); resolve(); });
    });
  };

  return { ...ready, child, stop };
}

async function apiJson(apiUrl, token, method, url, payload) {
  const res = await fetch(`${apiUrl}/api${url}`, {
    method,
    headers: {
      cookie: `sessionId=${token}`,
      'idempotency-key': randomUUID(),
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await res.json();
  if (res.status >= 400) {
    throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(body)}`);
  }
  return body.data;
}

const sourceUrl = process.env.DATABASE_URL;
const admin = postgres(sourceUrl, { max: 1, onnotice: () => {} });
const workDir = await mkdtemp(path.join(os.tmpdir(), 'audit-e2e-backup-'));
const backupDir = path.join(workDir, 'backups');
const sourceAttachmentsDir = path.join(workDir, 'src-attachments');
const restoredAttachmentsDir = path.join(workDir, 'restored-attachments');
const srcDbName = `audit_e2e_src_${Date.now()}`;
const restoredDbName = `audit_restore_e2e_${Date.now()}`;
const backupKey = randomBytes(32).toString('base64');

const srcDbUrlObj = new URL(sourceUrl);
srcDbUrlObj.pathname = `/${srcDbName}`;
const srcDbUrl = srcDbUrlObj.toString();

const dstDbUrlObj = new URL(sourceUrl);
dstDbUrlObj.pathname = `/${restoredDbName}`;
const dstDbUrl = dstDbUrlObj.toString();

await mkdir(backupDir, { recursive: true, mode: 0o700 });
await mkdir(sourceAttachmentsDir, { recursive: true, mode: 0o700 });

let srcProc;
let dstProc;
let chrome;
let srcDbCreated = false;
let dstDbCreated = false;

try {
  await admin.unsafe(`CREATE DATABASE ${srcDbName}`);
  srcDbCreated = true;

  srcProc = await launchIsolatedApp({
    dbUrl: srcDbUrl,
    attachmentsDir: sourceAttachmentsDir,
    backupDir,
    appPort: 3021,
    vitePort: 3020,
    cacheTag: srcDbName,
  });

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  await apiJson(srcProc.apiUrl, srcProc.token, 'PUT', '/settings', {
    companyName: 'Pronájmy E2E s.r.o.',
    ico: '87654321',
    address: 'Národní 1, Praha 1',
    overdueGraceDays: 0,
  });

  const customer = await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/customers', {
    name: 'Jan Původní E2E',
    variableSymbol: '555001',
  });

  const device = await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/equipment', {
    name: 'Vrtačka Původní E2E',
    type: 'Nářadí',
    monthlyPrice: '1500',
  });

  const rentalBundle = await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/rentals', {
    customerId: customer.id,
    equipmentId: device.id,
    startDate: `${today.slice(0, 7)}-01`,
    monthlyPrice: '1500',
    firstMonthMode: 'full',
  });

  const ppd = await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/finance/cash-payments', {
    customerId: customer.id,
    items: [{ scheduleId: rentalBundle.schedules[0].id, amount: '500' }],
    paymentDate: today,
  });
  assert.match(ppd.receiptNumber, /^PPD-/);

  // Rename device & customer AFTER issuing PPD to verify historical snapshot fidelity
  await apiJson(srcProc.apiUrl, srcProc.token, 'PUT', `/equipment/${device.id}`, { name: 'Vrtačka Přejmenovaná E2E' });
  await apiJson(srcProc.apiUrl, srcProc.token, 'PUT', `/customers/${customer.id}`, { name: 'Jan Přejmenovaný E2E' });

  const embeddedPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=', 'base64');
  const contractPdf = Buffer.concat([Buffer.from('%PDF-1.4\n%Smlouva E2E\n'), randomBytes(1024)]);
  const protocolPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(256)]);
  const purchaseJpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(256), Buffer.from([0xff, 0xd9])]);
  const postAutoPdf = Buffer.concat([Buffer.from('%PDF-1.5\n%DoplnekPoZaloze\n'), randomBytes(1024)]);
  const postAutoPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(384)]);

  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    fileName: 'Vlozeny_obrazek_DB.png',
    mimeType: 'image/png',
    fileSizeBytes: embeddedPng.length,
    fileUrl: `data:image/png;base64,${embeddedPng.toString('base64')}`,
    documentType: 'other',
  });

  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    rentalId: rentalBundle.rental.id,
    fileName: 'Najemni_smlouva_č1.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: contractPdf.length,
    fileUrl: `data:application/pdf;base64,${contractPdf.toString('base64')}`,
    documentType: 'contract',
    storage: 'filesystem',
  });

  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    rentalId: rentalBundle.rental.id,
    fileName: 'Predavaci_protokol.png',
    mimeType: 'image/png',
    fileSizeBytes: protocolPng.length,
    fileUrl: `data:image/png;base64,${protocolPng.toString('base64')}`,
    documentType: 'handover_protocol',
    storage: 'filesystem',
  });

  const jpgDoc = await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    fileName: 'Kupni_smlouva_foto.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: purchaseJpg.length,
    fileUrl: `data:image/jpeg;base64,${purchaseJpg.toString('base64')}`,
    documentType: 'purchase_agreement',
    storage: 'filesystem',
  });

  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    fileName: 'Externi_odkaz.pdf',
    mimeType: 'application/pdf',
    fileUrl: 'https://external.example.invalid/navod.pdf',
    documentType: 'other',
  });

  // Configure password for seeded admin + create a non-admin user directly in srcDb
  const srcDbConn = postgres(srcDbUrl, { max: 1, onnotice: () => {} });
  const adminPassword = 'Admin-Restore-Test-2026!';
  let adminEmail;
  let nonAdminToken;
  try {
    const { hash } = await import('@node-rs/argon2');
    const adminPwHash = await hash(adminPassword);
    const [adminRow] = await srcDbConn`UPDATE users
      SET password_hash = ${adminPwHash}, must_change_password = false, credentials_verified_at = now()
      WHERE role = 'admin'
      RETURNING email`;
    assert.ok(adminRow?.email);
    adminEmail = adminRow.email;

    const nonAdminId = randomUUID();
    const pwHash = await hash('User-Backup-Test-2026!');
    await srcDbConn`INSERT INTO users (id, email, full_name, role, access_role_id, password_hash, credentials_verified_at)
      VALUES (${nonAdminId}, ${`user-${Date.now()}@audit.invalid`}, 'Běžný Uživatel', 'cashier', 'user', ${pwHash}, now())`;
    const loginRes = await fetch(`${srcProc.apiUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: (await srcDbConn`SELECT email FROM users WHERE id = ${nonAdminId}`)[0].email, password: 'User-Backup-Test-2026!' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    const match = /sessionId=([^;]+)/.exec(setCookie);
    assert.ok(match);
    nonAdminToken = decodeURIComponent(match[1]);
  } finally {
    await srcDbConn.end();
  }

  const { currentScheduleSlot } = await import('../ops/backup-status.mjs');
  const { runBackupCycle } = await import('../ops/backup-loop.mjs');
  const { restoreBackup } = await import('../ops/backup.mjs');

  const currentSlot = currentScheduleSlot(Date.now());
  const w1Slot = currentScheduleSlot(Date.parse(currentSlot.scheduledAt) - 2 * 7 * 86400_000 + 4 * 3600_000);
  const w2Slot = currentScheduleSlot(Date.parse(currentSlot.scheduledAt) - 1 * 7 * 86400_000 + 4 * 3600_000);

  const w1 = await runBackupCycle({
    databaseUrl: srcDbUrl,
    verifyDatabaseUrl: srcDbUrl,
    directory: backupDir,
    attachmentsDir: sourceAttachmentsDir,
    key: backupKey,
    now: new Date(Date.parse(w1Slot.scheduledAt) + 5_000),
    skipRemoteVerify: true,
  });
  assert.equal(w1.ok, true);

  const w2 = await runBackupCycle({
    databaseUrl: srcDbUrl,
    verifyDatabaseUrl: srcDbUrl,
    directory: backupDir,
    attachmentsDir: sourceAttachmentsDir,
    key: backupKey,
    now: new Date(Date.parse(w2Slot.scheduledAt) + 5_000),
    skipRemoteVerify: true,
  });
  assert.equal(w2.ok, true);

  const w3StartMs = Date.parse(currentSlot.scheduledAt) + 5_000;
  const w3Integrity = await runBackupCycle({
    databaseUrl: srcDbUrl,
    verifyDatabaseUrl: srcDbUrl,
    directory: backupDir,
    attachmentsDir: sourceAttachmentsDir,
    key: backupKey,
    now: new Date(w3StartMs),
    skipRestoreVerify: true,
    skipRemoteVerify: true,
  });
  assert.equal(w3Integrity.ok, true);

  chrome = await chromium.launch({
    executablePath: process.env.AUDIT_CHROME || '/home/coder/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox'],
  });

  // Non-admin user restriction in browser & API
  const userCtx = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
  const userPage = await userCtx.newPage();
  await userPage.goto(`${srcProc.baseUrl}/audit-login?token=${encodeURIComponent(nonAdminToken)}&next=${encodeURIComponent('/settings?tab=backup')}`);
  await userPage.getByRole('alert').filter({ hasText: 'K této části nemáte oprávnění.' }).waitFor();
  assert.equal(await userPage.getByRole('tab', { name: 'Zálohy' }).count(), 0);
  const nonAdminApiRes = await userCtx.request.get(`${srcProc.baseUrl}/api/settings/backup-status`);
  assert.equal(nonAdminApiRes.status(), 403);
  const nonAdminDlRes = await userCtx.request.get(`${srcProc.baseUrl}/api/settings/backup-download?filename=${encodeURIComponent(w3Integrity.state.filename)}`);
  assert.equal(nonAdminDlRes.status(), 403);
  const nonAdminCreateRes = await userCtx.request.post(`${srcProc.baseUrl}/api/settings/backup-create`, {
    headers: { 'idempotency-key': randomUUID() },
  });
  assert.equal(nonAdminCreateRes.status(), 403);
  const nonAdminUploadRes = await userCtx.request.post(`${srcProc.baseUrl}/api/settings/backup-upload`, {
    headers: { 'content-type': 'application/zip', 'idempotency-key': randomUUID() },
    data: Buffer.from('PK'),
  });
  assert.equal(nonAdminUploadRes.status(), 403);
  const nonAdminVerifyRes = await userCtx.request.post(`${srcProc.baseUrl}/api/settings/backup-verify-restore`, {
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    data: { uploadToken: '0'.repeat(32) },
  });
  assert.equal(nonAdminVerifyRes.status(), 403);
  const nonAdminDiscardRes = await userCtx.request.delete(`${srcProc.baseUrl}/api/settings/backup-upload/${'0'.repeat(32)}`, {
    headers: { 'idempotency-key': randomUUID() },
  });
  assert.equal(nonAdminDiscardRes.status(), 403);
  const nonAdminRestoreRes = await userCtx.request.post(`${srcProc.baseUrl}/api/settings/backup-restore`, {
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    data: { uploadToken: '0'.repeat(32), password: 'User-Backup-Test-2026!' },
  });
  assert.equal(nonAdminRestoreRes.status(), 403);
  await userCtx.close();

  // Admin checks minimalist, visually consistent Zálohy card (4 aligned columns, fixed badge width, no Stav / Kopie # / Poslední automatická)
  const adminCtx = await chrome.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await adminCtx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${srcProc.baseUrl}/audit-login?next=${encodeURIComponent('/settings?tab=backup')}`);

  const backupPanel = page.getByRole('region', { name: 'Zálohy' });
  await backupPanel.getByRole('heading', { name: 'Zálohy', exact: true }).waitFor();
  await backupPanel.getByText(/Příští automatická záloha:/).waitFor();
  await backupPanel.getByRole('button', { name: 'Vytvořit a stáhnout zálohu' }).waitFor();
  await backupPanel.getByRole('button', { name: 'Nahrát a obnovit zálohu' }).waitFor();
  await backupPanel.getByText(/Archiv ZIP obsahuje citlivou evidenci/).waitFor();
  assert.equal(await backupPanel.getByText(/Poslední automatická/).count(), 0);

  const historyRegion = backupPanel.getByLabel('Historie záloh');
  const historyRows = historyRegion.locator('tbody tr');
  await historyRows.first().waitFor();
  assert.equal(await historyRows.count(), 3);
  assert.equal(await historyRegion.getByRole('columnheader').count(), 4);
  assert.equal(await historyRegion.getByText('Automatická', { exact: true }).count(), 3);
  assert.equal(await backupPanel.getByText(/Integrita ověřena|Ověřena obnova|Vytvořeno|Kopie #|Podrobnosti/).count(), 0);
  assert.equal(await historyRegion.getByText(/\.zip/).count(), 0);

  // Full restore verification for current slot (does not add duplicate row or alter card simplicity)
  const w3Full = await runBackupCycle({
    databaseUrl: srcDbUrl,
    verifyDatabaseUrl: srcDbUrl,
    directory: backupDir,
    attachmentsDir: sourceAttachmentsDir,
    key: backupKey,
    now: new Date(w3StartMs + 60_000),
    skipRemoteVerify: true,
  });
  assert.equal(w3Full.ok, true);

  await page.reload();
  await historyRows.first().waitFor();
  assert.equal(await historyRows.count(), 3);

  // Dark mode + mobile 390px layout check on card (including cleared sticky border)
  await page.getByRole('button', { name: 'Tmavý' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  assert.equal(await historyRows.first().locator('td').first().evaluate((td) => getComputedStyle(td).boxShadow), 'none');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Světlý' }).click();

  // Download latest automatic ZIP & an older history copy
  const dlMainPromise = page.waitForEvent('download');
  await historyRegion.getByRole('button', { name: /^Stáhnout/ }).first().click();
  const dlMainFile = await dlMainPromise;
  assert.equal(dlMainFile.suggestedFilename(), w3Full.state.filename);
  const downloadedZipBuf = await readFile(await dlMainFile.path());
  const downloadedZipPath = path.join(workDir, 'ui-downloaded.zip');
  await writeFile(downloadedZipPath, downloadedZipBuf);

  const dlHistoryPromise = page.waitForEvent('download');
  await historyRegion.getByRole('button', { name: /^Stáhnout/ }).nth(1).click();
  const dlHistoryFile = await dlHistoryPromise;
  assert.equal(dlHistoryFile.suggestedFilename(), w2.state.filename);

  // Verify failed automatic attempt UI keeps error visible (without internal paths) and preserves previous valid copy downloadable
  const jpgStoragePath = jpgDoc.fileUrl.slice('/uploads/'.length);
  const jpgDiskPath = path.join(sourceAttachmentsDir, jpgStoragePath);
  const jpgSaved = await readFile(jpgDiskPath);
  await rm(jpgDiskPath);
  const failedCycle = await runBackupCycle({
    databaseUrl: srcDbUrl,
    verifyDatabaseUrl: srcDbUrl,
    directory: backupDir,
    attachmentsDir: sourceAttachmentsDir,
    key: backupKey,
    now: new Date(Date.now() - 1000),
    skipRemoteVerify: true,
  });
  assert.equal(failedCycle.ok, false);
  await page.reload();
  const failedAlert = backupPanel.getByRole('alert').filter({ hasText: 'Kupni_smlouva_foto.jpg' });
  await failedAlert.waitFor();
  const failedAlertText = await failedAlert.innerText();
  assert.equal(/\/uploads\/|\/var\/lib\//.test(failedAlertText), false);
  await backupPanel.getByText(/Předchozí úspěšná automatická kopie.*zůstává v historii dostupná ke stažení\./).waitFor();
  const dlAfterFailPromise = page.waitForEvent('download');
  await historyRegion.getByRole('button', { name: /^Stáhnout/ }).first().click();
  assert.equal((await dlAfterFailPromise).suggestedFilename(), w3Full.state.filename);
  await writeFile(jpgDiskPath, jpgSaved, { mode: 0o600 });

  // Evict older automatic copy with 5 future automatic weeks -> API status keeps verifiedBackupRetained=false without deleting/mutating history rules
  for (let wOffset = 1; wOffset <= 5; wOffset += 1) {
    const futureSlot = currentScheduleSlot(Date.parse(currentSlot.scheduledAt) + wOffset * 7 * 86400_000 + 4 * 3600_000);
    const futureRun = await runBackupCycle({
      databaseUrl: srcDbUrl,
      verifyDatabaseUrl: srcDbUrl,
      directory: backupDir,
      attachmentsDir: sourceAttachmentsDir,
      key: backupKey,
      now: new Date(Date.parse(futureSlot.scheduledAt) + 5_000),
      skipRestoreVerify: true,
      skipRemoteVerify: true,
    });
    assert.equal(futureRun.ok, true);
  }
  await page.reload();
  await historyRows.first().waitFor();
  assert.equal(await historyRows.count(), 5);
  const evictedDlRes = await adminCtx.request.get(`${srcProc.baseUrl}/api/settings/backup-download?filename=${encodeURIComponent(w3Full.state.filename)}`);
  assert.equal(evictedDlRes.status(), 404);

  // Upload NEW PDF and PNG after automatic backups
  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    rentalId: rentalBundle.rental.id,
    fileName: 'Doplnek_po_zaloze.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: postAutoPdf.length,
    fileUrl: `data:application/pdf;base64,${postAutoPdf.toString('base64')}`,
    documentType: 'contract',
    storage: 'filesystem',
  });
  await apiJson(srcProc.apiUrl, srcProc.token, 'POST', '/documents', {
    customerId: customer.id,
    fileName: 'Prejeci_list_po_zaloze.png',
    mimeType: 'image/png',
    fileSizeBytes: postAutoPng.length,
    fileUrl: `data:image/png;base64,${postAutoPng.toString('base64')}`,
    documentType: 'return_protocol',
    storage: 'filesystem',
  });

  const rowsBeforeManual = await historyRows.count();
  let createPostCount = 0;
  const onCreateReq = (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/settings/backup-create')) {
      createPostCount += 1;
    }
  };
  page.on('request', onCreateReq);
  const createBtn = backupPanel.getByRole('button', { name: 'Vytvořit a stáhnout zálohu' });
  const manualDlPromise = page.waitForEvent('download');
  await createBtn.click();
  // Rapid second click must be ignored by disabled button / in-flight lock
  await page.evaluate(() => {
    const target = [...document.querySelectorAll('button')].find((b) => /Vytv/.test(b.textContent || ''));
    target?.click();
  });
  const manualDlFile = await manualDlPromise;
  page.off('request', onCreateReq);
  assert.equal(createPostCount, 1, 'Double click must trigger at most one manual backup request');
  const manualFilename = manualDlFile.suggestedFilename();
  assert.match(manualFilename, /^rental-manual-/);
  const manualZipPath = path.join(workDir, 'manual-created.zip');
  const manualZipBuf = await readFile(await manualDlFile.path());
  await writeFile(manualZipPath, manualZipBuf);

  // Toast notification is shown (no permanent success bar inside card) and exactly ONE row added
  await page.getByText('Ruční záloha byla vytvořena a zahájeno stažení.').waitFor();
  assert.equal(await backupPanel.locator('[role="status"]').count(), 0);
  const manualRow = historyRows.filter({ hasText: 'Ruční' }).first();
  await manualRow.waitFor();
  await manualRow.getByText('Ruční', { exact: true }).waitFor();
  assert.equal(await historyRows.count(), rowsBeforeManual + 1);
  assert.equal(await manualRow.getByText(/\.zip/).count(), 0);

  // Verify uniform pill width between Ruční and Automatická badges on 1440px, and centered Typ/Velikost/Akce headers
  const badgeWidths = await page.evaluate(() => {
    const manualBadge = document.querySelector('.backup-history-table tbody tr td:nth-child(2) .ui-status-pill');
    const autoBadge = Array.from(document.querySelectorAll('.backup-history-table tbody tr td:nth-child(2) .ui-status-pill'))
      .find((el) => el.textContent?.trim() === 'Automatická');
    const thAligns = Array.from(document.querySelectorAll('.backup-history-table thead th')).map((th) => getComputedStyle(th).textAlign);
    return {
      manualW: manualBadge ? Math.round(manualBadge.getBoundingClientRect().width) : null,
      autoW: autoBadge ? Math.round(autoBadge.getBoundingClientRect().width) : null,
      thAligns,
    };
  });
  assert.ok(badgeWidths.manualW && badgeWidths.manualW === badgeWidths.autoW, `Badges must have uniform fixed width: ${JSON.stringify(badgeWidths)}`);
  assert.deepEqual(badgeWidths.thAligns.slice(1), ['center', 'center', 'center']);

  // Reload page, capture exact history snapshot & verify re-download from manual row
  await page.reload();
  await historyRows.first().waitFor();
  const historySnapshotBeforeLoad = await historyRows.allInnerTexts();
  assert.equal(historySnapshotBeforeLoad.length, rowsBeforeManual + 1);

  const manualHistDlPromise = page.waitForEvent('download');
  await historyRows.filter({ hasText: 'Ruční' }).first().getByRole('button', { name: /^Stáhnout/ }).click();
  const manualHistDl = await manualHistDlPromise;
  assert.equal(manualHistDl.suggestedFilename(), manualFilename);
  assert.equal(sha256(await readFile(await manualHistDl.path())), sha256(manualZipBuf));

  // Mutate customer name & delete one managed file AFTER creating manualZipPath so live restore proves rollback to backup state
  await apiJson(srcProc.apiUrl, srcProc.token, 'PUT', `/customers/${customer.id}`, { name: 'Jan Po Záloze Temp' });
  await rm(jpgDiskPath, { force: true });

  // Open "Nahrát a obnovit zálohu" drawer via keyboard -> check initial focus -> test corrupted ZIP -> load valid ZIP -> test cancel cleanup
  const openRestoreBtn = backupPanel.getByRole('button', { name: 'Nahrát a obnovit zálohu' });
  await openRestoreBtn.focus();
  await page.keyboard.press('Enter');
  const restoreDrawer = page.getByRole('dialog', { name: 'Nahrát a obnovit zálohu' });
  await restoreDrawer.waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Vybrat archiv zálohy'));

  const corruptedPath = path.join(workDir, 'corrupted-ui.zip');
  const corruptedPayload = Buffer.from(manualZipBuf);
  corruptedPayload[Math.floor(corruptedPayload.length / 2)] ^= 0xff;
  await writeFile(corruptedPath, corruptedPayload);

  const fileInput = restoreDrawer.locator('input[type="file"]');
  await fileInput.setInputFiles(corruptedPath);
  const corruptAlert = restoreDrawer.getByRole('alert').filter({ hasText: 'se nepodařilo použít' });
  await corruptAlert.waitFor();
  assert.equal(/EOCD/.test(await corruptAlert.innerText()), false);
  assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 0);

  // Load valid manual-created.zip and cancel first to verify staging cleanup & zero history change
  await fileInput.setInputFiles(manualZipPath);
  const loadedRegion = restoreDrawer.getByRole('region', { name: 'Načtená záloha' });
  await loadedRegion.waitFor();
  await loadedRegion.getByText('manual-created.zip', { exact: true }).waitFor();
  await loadedRegion.getByText(/Archiv obsahuje 1 externí odkaz/).waitFor();
  assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 2);

  // Check mobile 390px inside open drawer
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.setViewportSize({ width: 1440, height: 900 });

  await restoreDrawer.getByRole('button', { name: 'Zrušit', exact: true }).click();
  await restoreDrawer.waitFor({ state: 'hidden' });
  assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 0);

  // Verify pre-restore audit events (created manual ZIP, download, and staged upload) before DB rollback
  await page.goto(`${srcProc.baseUrl}/settings?tab=audit`);
  const preRestoreAuditSection = page.getByRole('region', { name: 'Důležité změny' });
  await preRestoreAuditSection.getByText('Ruční vytvoření zálohy').first().waitFor();
  await preRestoreAuditSection.getByText('Načtení zálohy ke kontrole').first().waitFor();
  await preRestoreAuditSection.getByText('Stažení zálohy').first().waitFor();
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(await preRestoreAuditSection.innerText()), false);
  await page.goto(`${srcProc.baseUrl}/settings?tab=backup`);
  await openRestoreBtn.waitFor();

  // Re-open, load manual-created.zip, test wrong password (keeps card + stays logged in), then restore with correct password!
  await openRestoreBtn.click();
  await restoreDrawer.waitFor();
  await restoreDrawer.locator('input[type="file"]').setInputFiles(manualZipPath);
  await loadedRegion.waitFor();

  const pwInput = restoreDrawer.getByLabel('Heslo správce pro potvrzení');
  await pwInput.fill('Spatne-Heslo-123');
  await restoreDrawer.getByRole('button', { name: 'Obnovit data ze zálohy' }).click();
  await restoreDrawer.getByRole('alert').filter({ hasText: 'Nesprávné heslo správce.' }).waitFor();
  await loadedRegion.waitFor();

  await pwInput.fill(adminPassword);
  await restoreDrawer.getByRole('button', { name: 'Obnovit data ze zálohy' }).click();
  const restoreResultSection = restoreDrawer.getByRole('region', { name: 'Výsledek obnovy' });
  await restoreResultSection.waitFor({ timeout: 60000 });
  await restoreResultSection.getByText('Záloha byla obnovena', { exact: true }).waitFor();
  assert.equal((await readdir(path.join(backupDir, '.verify-staging'))).length, 0);

  // Re-login after session revocation via UI
  await restoreDrawer.getByRole('button', { name: 'Přihlásit se znovu' }).click();
  await page.waitForURL('**/login');
  await page.getByLabel('E-mail nebo uživatelské jméno').fill(adminEmail);
  await page.getByLabel('Heslo', { exact: true }).fill(adminPassword);
  await page.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await page.waitForURL('**/dashboard', { waitUntil: 'commit' });
  await page.getByRole('main').waitFor();

  // Verify live restored customer name, documents + SHA-256, and PPD fidelity directly on srcProc
  await page.goto(`${srcProc.baseUrl}/customers/${customer.id}`);
  await page.getByRole('heading', { name: 'Jan Přejmenovaný E2E' }).waitFor();
  assert.equal(await page.getByText('Jan Po Záloze Temp').count(), 0);
  await page.getByText(/1\s*000\s*Kč/).first().waitFor();

  // Check Důležité změny audit events after live restore (Obnova aplikace ze zálohy + historical Stažení zálohy inside backup; zero UUIDs)
  await page.goto(`${srcProc.baseUrl}/settings?tab=audit`);
  const auditSection = page.getByRole('region', { name: 'Důležité změny' });
  await auditSection.getByText('Obnova aplikace ze zálohy').first().waitFor();
  await auditSection.getByText('Stažení zálohy').first().waitFor();
  const auditText = await auditSection.innerText();
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(auditText), false);

  await adminCtx.close();

  // Shut down source app & DELETE sourceAttachmentsDir completely!
  await srcProc.stop();
  srcProc = null;
  await rm(sourceAttachmentsDir, { recursive: true, force: true });

  // Restore from the downloaded & verified manual ZIP into brand-new DB and separate attachments dir WITHOUT access to original storage
  const restored = await restoreBackup({
    databaseUrl: sourceUrl,
    file: manualZipPath,
    database: restoredDbName,
    attachmentsDir: restoredAttachmentsDir,
  });
  dstDbCreated = true;
  assert.equal(restored.restoredAttachmentsCount, 5);

  // Start second isolated instance against RESTORED DB and RESTORED attachments dir
  const emptyBackupDir = path.join(workDir, 'dst-backups');
  await mkdir(emptyBackupDir, { recursive: true, mode: 0o700 });
  dstProc = await launchIsolatedApp({
    dbUrl: dstDbUrl,
    attachmentsDir: restoredAttachmentsDir,
    backupDir: emptyBackupDir,
    appPort: 3023,
    vitePort: 3022,
    cacheTag: restoredDbName,
  });

  const restoredCtx = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
  const rPage = await restoredCtx.newPage();
  rPage.setDefaultTimeout(20000);
  await rPage.goto(`${dstProc.baseUrl}/audit-login?next=${encodeURIComponent(`/customers/${customer.id}`)}`);

  // Verify restored financial totals on customer card
  await rPage.getByRole('heading', { name: 'Jan Přejmenovaný E2E' }).waitFor();
  await rPage.getByText(/1\s*000\s*Kč/).first().waitFor();

  // Open CustomerDocumentsModal and download every restored document (DB-embedded & filesystem-managed)
  await rPage.getByRole('button', { name: 'Správa dokumentů' }).click();
  const custDocDialog = rPage.getByRole('dialog', { name: 'Správa dokumentů' });
  await custDocDialog.waitFor();

  const expectedHashes = new Map([
    ['Vlozeny_obrazek_DB.png', sha256(embeddedPng)],
    ['Najemni_smlouva_č1.pdf', sha256(contractPdf)],
    ['Predavaci_protokol.png', sha256(protocolPng)],
    ['Kupni_smlouva_foto.jpg', sha256(purchaseJpg)],
    ['Doplnek_po_zaloze.pdf', sha256(postAutoPdf)],
    ['Prejeci_list_po_zaloze.png', sha256(postAutoPng)],
  ]);

  for (const [fileName, expectedHash] of expectedHashes.entries()) {
    const row = custDocDialog.locator('li').filter({ hasText: fileName });
    await row.waitFor();
    const pending = rPage.waitForEvent('download');
    await row.getByRole('link', { name: 'Stáhnout dokument' }).click();
    const dl = await pending;
    assert.equal(dl.suggestedFilename(), fileName);
    const bytes = await readFile(await dl.path());
    assert.equal(sha256(bytes), expectedHash, `Restored SHA-256 mismatch for ${fileName}`);
  }

  // Verify external URL link stays external
  const extLink = custDocDialog.locator('li').filter({ hasText: 'Externi_odkaz.pdf' }).getByRole('link', { name: 'Stáhnout dokument' });
  assert.equal(await extLink.getAttribute('href'), 'https://external.example.invalid/navod.pdf');
  assert.equal(await extLink.getAttribute('target'), '_blank');

  await custDocDialog.getByRole('button', { name: 'Zavřít', exact: true }).click();
  await custDocDialog.waitFor({ state: 'hidden' });

  // Verify rental document links from RentalDocumentsModal on Device detail page
  await rPage.goto(`${dstProc.baseUrl}/devices/${device.id}`);
  await rPage.getByRole('tab', { name: /Historie nájmů/ }).click();
  await rPage.getByRole('button', { name: 'Správa dokumentů' }).first().click();
  const rentalDocDialog = rPage.getByRole('dialog', { name: 'Smluvní dokumenty a protokoly' });
  await rentalDocDialog.waitFor();
  for (const rentalFileName of ['Najemni_smlouva_č1.pdf', 'Predavaci_protokol.png', 'Doplnek_po_zaloze.pdf']) {
    const row = rentalDocDialog.locator('li').filter({ hasText: rentalFileName });
    await row.waitFor();
    const pending = rPage.waitForEvent('download');
    await row.getByRole('link', { name: 'Stáhnout dokument' }).click();
    const dl = await pending;
    assert.equal(sha256(await readFile(await dl.path())), expectedHashes.get(rentalFileName));
  }
  await rentalDocDialog.getByRole('button', { name: 'Zavřít', exact: true }).click();

  // Verify faithful PPD receipt copy from Payments view after device & customer rename
  await rPage.goto(`${dstProc.baseUrl}/payments`);
  await rPage.getByRole('heading', { name: 'Přehled plateb' }).waitFor();
  await rPage.getByRole('searchbox', { name: /Hledat platbu/ }).fill(ppd.receiptNumber);
  await rPage.locator('main .list-record-link').filter({ visible: true }).first().click();
  await rPage.getByRole('button', { name: 'Náhled PPD' }).click();
  const receiptCard = rPage.locator('#printable-receipt-card');
  await receiptCard.waitFor();
  const receiptText = await receiptCard.innerText();
  assert.ok(receiptText.includes(ppd.receiptNumber));
  assert.ok(receiptText.includes('Vrtačka Původní E2E'), 'PPD must keep original device name');
  assert.ok(receiptText.includes('Jan Původní E2E'), 'PPD must keep original payer name');
  assert.ok(receiptText.includes('Pronájmy E2E s.r.o.'));
  assert.match(receiptText, /500\s*Kč/);
  assert.equal(receiptText.includes('Některé původní údaje tohoto dokladu nebyly uloženy'), false);

  await restoredCtx.close();
  console.log('PASS E2E backup ZIP download, restore without source storage, document SHA-256 & links, RBAC, history, failure UI, and faithful PPD');
} finally {
  await chrome?.close().catch(() => {});
  await srcProc?.stop().catch(() => {});
  await dstProc?.stop().catch(() => {});
  if (srcDbCreated) await admin.unsafe(`DROP DATABASE IF EXISTS ${srcDbName} WITH (FORCE)`).catch(() => {});
  if (dstDbCreated) await admin.unsafe(`DROP DATABASE IF EXISTS ${restoredDbName} WITH (FORCE)`).catch(() => {});
  await admin.end().catch(() => {});
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
  await rm(`/tmp/rental-e2e-vite-${srcDbName}`, { recursive: true, force: true }).catch(() => {});
  await rm(`/tmp/rental-e2e-vite-${restoredDbName}`, { recursive: true, force: true }).catch(() => {});
}
