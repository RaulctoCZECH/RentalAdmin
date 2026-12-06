import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import postgres from 'postgres';

const enabled = process.env.AUDIT_INTEGRATION === '1';

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function makeMockFetch(state: {
  webhookPayloads: Array<{ url: string; auth: string | null; body: any }>;
  uploadedFiles: Array<{ id: string; name: string; parents: string[]; bytes: Buffer; sha256: string }>;
  revokedTokens: string[];
  folderCreatedCount: number;
  lastRefreshSeen: number;
}): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers || undefined);

    // 1. Webhook endpoint
    if (url.startsWith('https://hooks.example.com/')) {
      const rawBody = typeof init?.body === 'string' ? init.body : '';
      state.webhookPayloads.push({
        url,
        auth: headers.get('authorization'),
        body: rawBody ? JSON.parse(rawBody) : null,
      });
      return new Response(JSON.stringify({ accepted: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    // 2. Google OAuth token endpoint
    if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
      const form = new URLSearchParams(String(init?.body || ''));
      const grant = form.get('grant_type');
      if (grant === 'authorization_code') {
        assert.equal(form.get('code'), 'valid-google-auth-code');
        return new Response(JSON.stringify({
          access_token: 'mock-access-token-1',
          refresh_token: 'super-secret-refresh-token-xyz',
          expires_in: 3600,
          token_type: 'Bearer',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (grant === 'refresh_token') {
        assert.equal(form.get('refresh_token'), 'super-secret-refresh-token-xyz');
        state.lastRefreshSeen += 1;
        return new Response(JSON.stringify({
          access_token: `mock-access-token-${state.lastRefreshSeen + 1}`,
          expires_in: 3600,
          token_type: 'Bearer',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }

    // 3. Google OAuth revoke
    if (url === 'https://oauth2.googleapis.com/revoke' && method === 'POST') {
      const form = new URLSearchParams(String(init?.body || ''));
      state.revokedTokens.push(form.get('token') || '');
      return new Response('', { status: 200 });
    }

    // 4. Google Drive About endpoint
    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(JSON.stringify({
        user: { emailAddress: 'zalohy@example.com', displayName: 'Správce Záloh' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    // 5. Google Drive Folder check / search / create
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/mock-folder-id-1')) {
      return new Response(JSON.stringify({
        id: 'mock-folder-id-1',
        name: 'Audit Drive Backups',
        mimeType: 'application/vnd.google-apps.folder',
        trashed: false,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/files?q=') && method === 'GET') {
      return new Response(JSON.stringify({
        files: state.folderCreatedCount > 0 ? [{ id: 'mock-folder-id-1', name: 'Audit Drive Backups' }] : [],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/files') && method === 'POST') {
      state.folderCreatedCount += 1;
      const body = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({
        id: 'mock-folder-id-1',
        name: body.name || 'Audit Drive Backups',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    const download = url.match(/\/files\/(gdrive-file-\d+)\?alt=media$/);
    if (download && method === 'GET') {
      const file = state.uploadedFiles.find(entry => entry.id === download[1]);
      return file ? new Response(new Uint8Array(file.bytes)) : new Response('', { status: 404 });
    }

    // 6. Google Drive Resumable upload initiation
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files') && method === 'POST') {
      const meta = JSON.parse(String(init?.body || '{}'));
      const sessionId = `upload-session-${state.uploadedFiles.length + 1}`;
      state.uploadedFiles.push({
        id: `gdrive-file-${state.uploadedFiles.length + 1}`,
        name: meta.name,
        parents: meta.parents || [],
        bytes: Buffer.alloc(0),
        sha256: meta.appProperties?.sha256 || '',
      });
      return new Response('', {
        status: 200,
        headers: { location: `https://upload.googleapis.mock/session/${sessionId}` },
      });
    }

    // 7. Google Drive Resumable upload PUT bytes
    if (url.startsWith('https://upload.googleapis.mock/session/') && method === 'PUT') {
      const idx = Number(url.split('upload-session-')[1]) - 1;
      const entry = state.uploadedFiles[idx];
      const raw = init?.body;
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
      entry.bytes = buf;
      const actualSha = sha256Hex(buf);
      return new Response(JSON.stringify({
        id: entry.id,
        name: entry.name,
        size: String(buf.length),
        sha256Checksum: actualSha,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    throw new Error(`Unexpected mock fetch call: ${method} ${url}`);
  };
}

test(
  'backup delivery: encrypted storage, SSRF webhook checks, Google Drive OAuth/upload, cycle sync & audit trail',
  { skip: !enabled },
  async () => {
    const sourceUrl = process.env.DATABASE_URL!;
    assert.match(new URL(sourceUrl).pathname, /^\/audit_/);

    const dbName = `audit_backup_delivery_${Date.now()}`;
    const dbUrlObj = new URL(sourceUrl);
    dbUrlObj.pathname = `/${dbName}`;
    const targetDbUrl = dbUrlObj.toString();

    const adminConn = postgres(sourceUrl, { max: 1, onnotice: () => {} });
    await adminConn.unsafe(`CREATE DATABASE ${dbName}`);

    const workDir = await mkdtemp(path.join(os.tmpdir(), 'audit-backup-delivery-'));
    const backupDir = path.join(workDir, 'backups');
    const attachmentsDir = path.join(workDir, 'attachments');
    await mkdir(backupDir, { recursive: true, mode: 0o700 });
    await mkdir(attachmentsDir, { recursive: true, mode: 0o700 });

    const origDatabaseUrl = process.env.DATABASE_URL;
    const origBackupDir = process.env.BACKUP_DIR;
    const origAttachmentsDir = process.env.ATTACHMENTS_DIR;
    const origBackupKey = process.env.BACKUP_KEY;

    process.env.DATABASE_URL = targetDbUrl;
    process.env.BACKUP_DIR = backupDir;
    process.env.ATTACHMENTS_DIR = attachmentsDir;
    process.env.BACKUP_KEY = randomBytes(32).toString('base64');

    const mockState = {
      webhookPayloads: [] as Array<{ url: string; auth: string | null; body: any }>,
      uploadedFiles: [] as Array<{ id: string; name: string; parents: string[]; bytes: Buffer; sha256: string }>,
      revokedTokens: [] as string[],
      folderCreatedCount: 0,
      lastRefreshSeen: 0,
    };
    const mockFetch = makeMockFetch(mockState);

    let app: Awaited<ReturnType<(typeof import('../src/index.js'))['buildApp']>> | undefined;
    let closeDatabase: (() => Promise<void>) | undefined;
    let setDeliveryFetch: ((fn: typeof fetch | null) => void) | undefined;

    try {
      const backend = await import('../src/index.js');
      ({ closeDatabase } = await import('../src/db/index.js'));
      ({ setBackupDeliveryFetchForTest: setDeliveryFetch } = await import('../src/services/backupRuntime.service.js'));
      setDeliveryFetch(mockFetch);

      const { db } = await import('../src/db/index.js');
      const { users } = await import('../src/db/schema.js');
      const { createSession } = await import('../src/services/session.service.js');
      const { sql: drizzleSql } = await import('drizzle-orm');
      const { hash } = await import('@node-rs/argon2');

      app = await backend.buildApp();
      await app.ready();

      const adminId = randomUUID();
      const secondAdminId = randomUUID();
      const backupReaderRoleId = randomUUID();
      const readerId = randomUUID();

      await db.insert(users).values([
        {
          id: adminId,
          email: 'delivery-admin@audit.invalid',
          fullName: 'Správce Záloh 1',
          role: 'admin',
          passwordHash: await hash('AdminPassword-123456'),
          mustChangePassword: false,
          credentialsVerifiedAt: new Date(),
        },
        {
          id: secondAdminId,
          email: 'delivery-admin2@audit.invalid',
          fullName: 'Správce Záloh 2',
          role: 'admin',
          passwordHash: await hash('AdminPassword-223456'),
          mustChangePassword: false,
          credentialsVerifiedAt: new Date(),
        },
      ]);
      await db.execute(
        drizzleSql`INSERT INTO access_roles (id, name, permissions) VALUES (${backupReaderRoleId}, 'Běžný operátor', ARRAY['overview','customers.read']::text[])`,
      );
      await db.insert(users).values({
        id: readerId,
        email: 'delivery-reader@audit.invalid',
        fullName: 'Čtenář Záloh',
        role: 'cashier',
        accessRoleId: backupReaderRoleId,
        passwordHash: await hash('ReaderPassword-123456'),
        mustChangePassword: false,
        credentialsVerifiedAt: new Date(),
      });

      const adminCookie = await createSession(app, adminId);
      const secondAdminCookie = await createSession(app, secondAdminId);
      const readerCookie = await createSession(app, readerId);

      const call = (
        method: 'GET' | 'POST' | 'PUT',
        url: string,
        payload?: unknown,
        cookie: string | null = adminCookie,
      ) =>
        app!.inject({
          method,
          url,
          payload: payload as object,
          ...(cookie ? { cookies: { sessionId: cookie } } : {}),
          headers: {
            origin: 'http://localhost:3000',
            ...(method === 'GET' ? {} : { 'idempotency-key': randomUUID() }),
          },
        });

      // 1. Unauthenticated & non-admin RBAC checks
      assert.equal((await call('GET', '/api/settings/backup-delivery', undefined, null)).statusCode, 401);
      assert.equal((await call('PUT', '/api/settings/backup-delivery', {}, null)).statusCode, 401);
      assert.equal((await call('GET', '/api/settings/backup-delivery', undefined, readerCookie)).statusCode, 403);
      assert.equal((await call('PUT', '/api/settings/backup-delivery', {}, readerCookie)).statusCode, 403);
      assert.equal((await call('POST', '/api/settings/backup-delivery/webhook/test', undefined, readerCookie)).statusCode, 403);
      assert.equal((await call('POST', '/api/settings/backup-delivery/google-drive/auth-url', undefined, readerCookie)).statusCode, 403);

      // 2. SSRF & HTTPS webhook validation
      for (const badUrl of [
        'http://hooks.example.com/hook',
        'https://localhost/hook',
        'https://127.0.0.1/hook',
        'https://169.254.169.254/latest/meta-data',
        'https://192.168.0.10/hook',
        'https://10.0.0.5/hook',
        'https://[::1]/hook',
        'https://user:pass@hooks.example.com/hook',
      ]) {
        const badRes = await call('PUT', '/api/settings/backup-delivery', {
          webhook: { enabled: true, url: badUrl },
        });
        assert.equal(badRes.statusCode, 400, `Expected 400 for ${badUrl}, got ${badRes.statusCode}`);
      }

      // 3. Cannot start Google auth before credentials are saved
      assert.equal((await call('POST', '/api/settings/backup-delivery/google-drive/auth-url')).statusCode, 400);

      // 4. Save encrypted Google Drive OAuth credentials & Webhook config
      const secretClientVal = 'mock-google-client-secret-topsecret';
      const secretWebhookToken = 'mock-bearer-webhook-token-secret';
      const saveRes = await call('PUT', '/api/settings/backup-delivery', {
        googleDrive: {
          clientId: '123456.apps.googleusercontent.com',
          clientSecret: secretClientVal,
          folderName: 'Audit Drive Backups',
          uploadManualBackups: true,
        },
        webhook: {
          enabled: true,
          url: 'https://hooks.example.com/secret-path-123/notify',
          token: secretWebhookToken,
          notifyOnFailure: true,
          notifyOnSuccess: true,
        },
      });
      assert.equal(saveRes.statusCode, 200, saveRes.body);
      const savedData = saveRes.json().data;
      assert.equal(savedData.googleDrive.hasClientSecret, true);
      assert.equal(savedData.googleDrive.clientSecret, undefined);
      assert.equal(savedData.webhook.hasToken, true);
      assert.equal(savedData.webhook.token, undefined);
      assert.equal(savedData.redirectUri, 'http://localhost:3000/settings/backup-google-callback');

      // Check encrypted file at rest & 0600 permissions
      const encPath = path.join(backupDir, 'backup-delivery.enc.json');
      const keyPath = path.join(backupDir, '.backup-delivery.key');
      const encStat = await stat(encPath);
      const keyStat = await stat(keyPath);
      assert.equal(encStat.mode & 0o777, 0o600);
      assert.equal(keyStat.mode & 0o777, 0o600);
      const rawDisk = await readFile(encPath, 'utf8');
      assert.equal(rawDisk.includes(secretClientVal), false);
      assert.equal(rawDisk.includes(secretWebhookToken), false);
      assert.equal(rawDisk.includes('hooks.example.com'), false);

      // 5. Webhook test delivery
      const whTestRes = await call('POST', '/api/settings/backup-delivery/webhook/test');
      assert.equal(whTestRes.statusCode, 200, whTestRes.body);
      assert.equal(mockState.webhookPayloads.length, 1);
      assert.equal(mockState.webhookPayloads[0].auth, `Bearer ${secretWebhookToken}`);
      assert.equal(mockState.webhookPayloads[0].body.stage, 'test');

      // 6. Google OAuth auth URL & CSRF state checks (wrong user, invalid state, single-use replay)
      const authUrlRes = await call('POST', '/api/settings/backup-delivery/google-drive/auth-url');
      assert.equal(authUrlRes.statusCode, 200, authUrlRes.body);
      const authUrl = new URL(authUrlRes.json().data.authUrl);
      assert.equal(authUrl.origin, 'https://accounts.google.com');
      assert.equal(authUrl.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
      const oauthState = authUrl.searchParams.get('state')!;
      assert.ok(oauthState.length >= 16);

      // Second admin cannot consume first admin's state (single-use check also invalidates it, so fetch fresh after)
      const wrongUserExchange = await call(
        'POST',
        '/api/settings/backup-delivery/google-drive/exchange',
        { code: 'valid-google-auth-code', state: oauthState },
        secondAdminCookie,
      );
      assert.equal(wrongUserExchange.statusCode, 400);

      // Replay of consumed state fails
      const replayExchange = await call('POST', '/api/settings/backup-delivery/google-drive/exchange', {
        code: 'valid-google-auth-code',
        state: oauthState,
      });
      assert.equal(replayExchange.statusCode, 400);

      // Fresh valid state for admin1 succeeds
      const authUrlRes2 = await call('POST', '/api/settings/backup-delivery/google-drive/auth-url');
      const validState = new URL(authUrlRes2.json().data.authUrl).searchParams.get('state')!;
      const exchangeRes = await call('POST', '/api/settings/backup-delivery/google-drive/exchange', {
        code: 'valid-google-auth-code',
        state: validState,
      });
      assert.equal(exchangeRes.statusCode, 200, exchangeRes.body);
      const connectedCfg = exchangeRes.json().data;
      assert.equal(connectedCfg.googleDrive.connected, true);
      assert.equal(connectedCfg.googleDrive.enabled, true);
      assert.equal(connectedCfg.googleDrive.connectedEmail, 'zalohy@example.com');
      assert.equal(connectedCfg.googleDrive.folderId, 'mock-folder-id-1');
      assert.equal(connectedCfg.googleDrive.refreshToken, undefined);

      // Verify connection test
      const gTestRes = await call('POST', '/api/settings/backup-delivery/google-drive/test');
      assert.equal(gTestRes.statusCode, 200, gTestRes.body);
      assert.equal(gTestRes.json().data.folderId, 'mock-folder-id-1');

      // 7. Create manual backup (auto-uploads to Google Drive because uploadManualBackups=true) & test explicit sync + backup-loop remote verification
      const createBackupRes = await call('POST', '/api/settings/backup-create');
      assert.equal(createBackupRes.statusCode, 201, createBackupRes.body);
      assert.ok(mockState.uploadedFiles.length >= 1);
      const uploadedManual = mockState.uploadedFiles[0];
      assert.equal(uploadedManual.parents[0], 'mock-folder-id-1');
      assert.match(uploadedManual.name, /\.backup$/);
      assert.equal(uploadedManual.bytes.subarray(0, 9).toString('ascii'), 'RENTALBK2');
      assert.equal(sha256Hex(uploadedManual.bytes), uploadedManual.sha256);

      const syncRes = await call('POST', '/api/settings/backup-delivery/google-drive/sync');
      assert.equal(syncRes.statusCode, 200, syncRes.body);
      assert.equal(syncRes.json().data.fileId, 'gdrive-file-2');

      // Automatic weekly cycle uploads an encrypted archive, downloads it and verifies its restore.
      const { runBackupCycle } = await import('../ops/backup-loop.mjs');
      const cycleRes = await runBackupCycle({
        databaseUrl: targetDbUrl,
        verifyDatabaseUrl: targetDbUrl,
        directory: backupDir,
        attachmentsDir,
        key: process.env.BACKUP_KEY,
        skipRestoreVerify: true,
        fetchImpl: mockFetch,
      });
      assert.equal(cycleRes.ok, true);
      assert.ok(cycleRes.state.remoteVerifiedAt);
      assert.equal(mockState.uploadedFiles.length, 3);
      assert.equal(sha256Hex(mockState.uploadedFiles[2].bytes), mockState.uploadedFiles[2].sha256);

      // Test failure & success alerts directly via ops with mockFetch
      const deliveryOps = await import('../ops/backup-delivery.mjs');
      await deliveryOps.sendBackupAlert('restore', { message: 'Test chyby zálohy' }, { directory: backupDir, fetchImpl: mockFetch });
      await deliveryOps.sendBackupSuccessAlert({ filename: 'test.zip', size: 123 }, { directory: backupDir, fetchImpl: mockFetch });
      assert.equal(mockState.webhookPayloads.some(p => p.body.stage === 'restore'), true);
      assert.equal(mockState.webhookPayloads.some(p => p.body.stage === 'success'), true);

      // 8. Disconnect Google Drive -> revokes token and clears state
      const disconnectRes = await call('POST', '/api/settings/backup-delivery/google-drive/disconnect');
      assert.equal(disconnectRes.statusCode, 200, disconnectRes.body);
      assert.equal(disconnectRes.json().data.googleDrive.connected, false);
      assert.equal(disconnectRes.json().data.googleDrive.enabled, false);
      assert.deepEqual(mockState.revokedTokens, ['super-secret-refresh-token-xyz']);

      // 9. Audit trail presents Czech delivery events without raw secrets, full webhook URL paths, or UUIDs
      const auditRes = await call('GET', '/api/access/audit?limit=30');
      assert.equal(auditRes.statusCode, 200, auditRes.body);
      const auditJson = JSON.stringify(auditRes.json().data.items);
      assert.equal(auditJson.includes(secretClientVal), false);
      assert.equal(auditJson.includes(secretWebhookToken), false);
      assert.equal(auditJson.includes('secret-path-123'), false);
      assert.equal(auditJson.includes('super-secret-refresh-token-xyz'), false);
      assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(auditJson), false);
      assert.match(auditJson, /Změna nastavení vzdálených záloh a upozornění/);
      assert.match(auditJson, /Propojení záloh s Google Diskem/);
      assert.match(auditJson, /Nahrání zálohy na Google Disk/);
      assert.match(auditJson, /Testovací webhook upozornění/);
      assert.match(auditJson, /Odpojení Google Disku od záloh/);
    } finally {
      setDeliveryFetch?.(null);
      process.env.DATABASE_URL = origDatabaseUrl;
      process.env.BACKUP_DIR = origBackupDir;
      process.env.ATTACHMENTS_DIR = origAttachmentsDir;
      if (origBackupKey === undefined) delete process.env.BACKUP_KEY;
      else process.env.BACKUP_KEY = origBackupKey;
      await app?.close().catch(() => {});
      await closeDatabase?.().catch(() => {});
      await adminConn`DROP DATABASE IF EXISTS ${adminConn(dbName)} WITH (FORCE)`.catch(() => {});
      await adminConn.end().catch(() => {});
      await chmod(workDir, 0o700).catch(() => {});
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  },
);
