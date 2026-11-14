import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';

test('payment actors resolve from audit to usernames, old unknown actors stay unknown', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db } = await import('../src/db/index.js');
  const { users, bankTransactions } = await import('../src/db/schema.js');
  const { eq } = await import('drizzle-orm');
  const app = await buildApp(); await app.ready();
  const receiverToken = await fixtureSession(app);
  const receiverId = (app.jwt.verify(receiverToken) as { userId: string }).userId;
  await db.update(users).set({ fullName: 'Audit příjemce' }).where(eq(users.id, receiverId));
  const cancellerToken = await fixtureSession(app);
  const cancellerId = (app.jwt.verify(cancellerToken) as { userId: string }).userId;
  await db.update(users).set({ fullName: 'Audit storno' }).where(eq(users.id, cancellerId));
  const data = async (token: string, method: 'GET' | 'POST', url: string, payload?: object) => {
    const response = await app.inject({ method, url, payload, cookies: { sessionId: token }, headers: { 'idempotency-key': randomUUID() } });
    assert.ok(response.statusCode < 300, response.body); return response.json().data;
  };
  try {
    const customer = await data(receiverToken, 'POST', '/api/customers', { name: `Audit actor ${randomUUID()}` });
    const payment = await data(receiverToken, 'POST', '/api/finance/cash-payments', { customerId: customer.id, items: [], directAmount: '100', paymentDate: todayInPrague() });
    await data(cancellerToken, 'POST', `/api/finance/payments/${payment.id}/cancel`, {});
    const row = (await data(receiverToken, 'GET', '/api/finance/transactions')).find((r: { id: string }) => r.id === payment.id);
    assert.equal(row.receivedByUsername, 'Audit příjemce');
    assert.equal(row.cancelledByUsername, 'Audit storno');
    assert(!row.systemNote.includes(cancellerId));
    const legacyId = `LEGACY-${randomUUID()}`;
    await db.insert(bankTransactions).values({ id: legacyId, date: todayInPrague(), amount: '50', paymentType: 'cash', status: 'cancelled', cashierName: 'Unavailable former operator' });
    const legacy = (await data(receiverToken, 'GET', '/api/finance/transactions')).find((r: { id: string }) => r.id === legacyId);
    assert.equal(legacy.receivedByUsername, 'Neznámý uživatel');
    assert.equal(legacy.cancelledByUsername, 'Neznámý uživatel');
  } finally { await app.close(); }
});
