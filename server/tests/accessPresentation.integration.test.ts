import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

test('role-specific read models, document downloads and committed retries use the normal API', { skip: !enabled }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const sourceUrl = process.env.DATABASE_URL!;
  const database = postgres(sourceUrl, { max: 1, onnotice: () => {} });
  const databaseName = 'audit_access_' + randomUUID().replace(/-/g, '');
  const targetUrl = new URL(sourceUrl);
  targetUrl.pathname = '/' + databaseName;
  const attachmentsDir = await mkdtemp(path.join(tmpdir(), 'audit-access-documents-'));
  await database`CREATE DATABASE ${database(databaseName)}`;
  process.env.DATABASE_URL = targetUrl.href;
  process.env.ATTACHMENTS_DIR = attachmentsDir;
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { users } = await import('../src/db/schema.js');
  const { createSession } = await import('../src/services/session.service.js');
  const app = await buildApp().catch(async error => {
    await closeDatabase();
    await database`DROP DATABASE ${database(databaseName)} WITH (FORCE)`;
    await database.end();
    await rm(attachmentsDir, { recursive: true, force: true });
    throw error;
  });
  try {
    await app.ready();
    const admin = await fixtureSession(app);
    const [role] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
      VALUES (${'Audit pronájmy a platby ' + randomUUID()}, ARRAY['rentals.read', 'payments.read', 'gpc.preview'])
      RETURNING id`);
    async function session(accessRoleId: string) {
      const [user] = await db.insert(users).values({
        role: 'cashier', accessRoleId, email: randomUUID() + '@audit.invalid',
        fullName: 'Audit obsluha', passwordHash: 'unusable-fixture-password',
      }).returning();
      return createSession(app, user.id);
    }
    const operator = await session('user');
    const limited = await session(String(role.id));

    const call = (token: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, key = randomUUID()) =>
      app.inject({ method, url: '/api' + url, payload, cookies: { sessionId: token }, headers: { 'idempotency-key': key } });
    async function result(token: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) {
      const response = await call(token, method, url, payload);
      assert.equal(response.statusCode, method === 'POST' ? 201 : 200, response.body);
      return response.json().data;
    }

    const customer = await result(operator, 'POST', '/customers', { name: 'Syntetický zákazník' });
    assert.match(customer.variableSymbol, /^\d{10}$/);
    const device = await result(operator, 'POST', '/equipment', { name: 'Syntetické zařízení', type: 'Audit' });
    const date = todayInPrague();
    const created = await result(operator, 'POST', '/rentals', {
      customerId: customer.id, equipmentId: device.id, startDate: date.slice(0, 7) + '-01', monthlyPrice: 1000,
    });
    const rentalPath = '/rentals/' + created.rental.id;
    assert.equal((await result(admin, 'GET', rentalPath)).equipmentName, device.name);
    assert.equal((await result(operator, 'GET', rentalPath)).customerName, customer.name);
    const limitedRental = await result(limited, 'GET', rentalPath);
    assert.equal(limitedRental.status, 'active');
    assert.equal(limitedRental.customerName, null);
    assert.equal(limitedRental.equipmentName, null);

    const bytes = Buffer.from('%PDF-1.4\n% synthetic fixture');
    for (const storage of ['database', 'filesystem']) {
      const document = await result(admin, 'POST', '/documents', {
        customerId: customer.id, rentalId: created.rental.id, fileName: 'protokol.pdf',
        fileUrl: 'data:application/pdf;base64,' + bytes.toString('base64'),
        fileSizeBytes: bytes.length, mimeType: 'application/pdf', documentType: 'handover_protocol', storage,
      });
      const docPath = '/documents/' + document.id;
      const metadata = await result(limited, 'GET', docPath);
      assert.equal(metadata.customerId, null);
      assert.equal(metadata.rentalId, created.rental.id);
      assert.equal(metadata.fileUrl, '/api' + docPath + '/content');
      for (const token of [admin, operator, limited]) {
        const download = await call(token, 'GET', docPath + '/content');
        assert.equal(download.statusCode, 200);
        assert.equal(download.headers['content-type'], 'application/pdf');
        assert.deepEqual(download.rawPayload, bytes);
      }
    }

    const paymentKey = randomUUID();
    const cash = { customerId: customer.id, items: [{ scheduleId: created.schedules[0].id, amount: 100 }], paymentDate: date };
    const first = await call(operator, 'POST', '/finance/cash-payments', cash, paymentKey);
    assert.equal(first.statusCode, 201, first.body);
    const replay = await call(operator, 'POST', '/finance/cash-payments', cash, paymentKey);
    assert.equal(replay.headers['idempotency-replayed'], 'true');
    assert.deepEqual(replay.json(), first.json());
    const [cached] = await db.execute(sql`SELECT response FROM api_idempotency WHERE scope LIKE ${'%:' + paymentKey}`);
    assert.equal(typeof (cached.response as { ciphertext?: unknown }).ciphertext, 'string');

    const limitedPayments = await result(limited, 'GET', '/finance/transactions');
    const visiblePayment = limitedPayments.find((payment: { id: string }) => payment.id === first.json().data.id);
    assert.equal(visiblePayment.customerId, null);
    assert.equal(visiblePayment.receiptSnapshot.payerName, null);
    assert.deepEqual(visiblePayment.allocations, []);

    const gpc = [
      '075', '0000000000000001', '0000000000012345', '0000000000001', '000000002350',
      '2', customer.variableSymbol, '0008000308', ' '.repeat(10), '151026', 'Audit import'.padEnd(20), '000000',
    ].join('');
    for (const [token, customerId] of [[admin, customer.id], [operator, customer.id], [limited, null]]) {
      const key = randomUUID();
      const preview = await call(token, 'POST', '/bank/parse?summary=true', { content: gpc }, key);
      assert.equal(preview.statusCode, 200, preview.body);
      assert.equal(preview.json().data.payments[0].customerId, customerId);
      assert.equal((await db.execute(sql`SELECT 1 FROM api_idempotency WHERE scope LIKE ${'%:' + key}`)).length, 0);
    }

    const accountKey = randomUUID();
    const account = { email: randomUUID() + '@audit.invalid', fullName: 'Audit nový účet', roleId: 'user' };
    const issued = await call(admin, 'POST', '/access/accounts', account, accountKey);
    assert.equal(issued.statusCode, 201);
    assert.ok(issued.json().data.initialPassword);
    const repeated = await call(admin, 'POST', '/access/accounts', account, accountKey);
    assert.equal(repeated.statusCode, 409);
    assert.equal(repeated.json().error.code, 'CREDENTIALS_ALREADY_ISSUED');
    const [credentialReceipt] = await db.execute(sql`SELECT response FROM api_idempotency WHERE scope LIKE ${'%:' + accountKey}`);
    assert.deepEqual(credentialReceipt.response, { credentialsIssued: true });

    const invalid = await call(operator, 'POST', '/finance/cash-payments', { ...cash, directAmount: 50 });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().data, null);
    assert.equal(invalid.json().success, false);
  } finally {
    await app.close();
    await closeDatabase();
    await database`DROP DATABASE ${database(databaseName)} WITH (FORCE)`;
    await database.end();
    await rm(attachmentsDir, { recursive: true, force: true });
  }
});
