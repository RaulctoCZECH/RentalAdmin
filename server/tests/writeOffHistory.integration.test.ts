import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';

test('write-off history exposes actual outstanding amount and excludes automatic cancellations', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db } = await import('../src/db/index.js');
  const { paymentSchedules } = await import('../src/db/schema.js');
  const { eq } = await import('drizzle-orm');
  const app = await buildApp(); await app.ready();
  const token = await fixtureSession(app);
  const data = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
    const response = await app.inject({ method, url, payload, cookies: { sessionId: token }, headers: { 'idempotency-key': randomUUID() } });
    assert.ok(response.statusCode < 300, response.body);
    return response.json().data;
  };
  try {
    const today = todayInPrague(), period = today.slice(0, 7);
    const customer = await data('POST', '/api/customers', { name: `Audit write-off ${randomUUID()}` });
    const rental = await data('POST', '/api/rentals', { customerId: customer.id, startDate: `${period}-01`, monthlyPrice: '1000' });
    const rows = await data('GET', '/api/finance/schedules');
    const schedule = rows.find((s: { rentalId: string }) => s.rentalId === rental.rental.id);
    await data('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId: schedule.id, amount: '300' }], paymentDate: today });
    await data('PUT', `/api/finance/schedules/${schedule.id}`, { paidAmount: '300', remainingAmount: '0', status: 'cancelled', note: 'Testovací odpis zbývajících 700 Kč' });
    const fetchRow = async () => (await data('GET', '/api/finance/schedules')).find((s: { id: string }) => s.id === schedule.id);
    const history = (await fetchRow()).writeOff;
    assert.equal(history.amount, 700);
    assert.equal(history.reason, 'Testovací odpis zbývajících 700 Kč');
    assert.equal(history.occurredAt.slice(0, 10), today);
    await data('PUT', `/api/finance/schedules/${schedule.id}`, { note: 'Později upravená poznámka' });
    assert.deepEqual((await fetchRow()).writeOff, history, 'write-off history must retain its original reason and amount');
    const other = await data('POST', '/api/rentals', { customerId: customer.id, startDate: `${period}-01`, monthlyPrice: '200' });
    const auto = (await data('GET', '/api/finance/schedules')).find((s: { rentalId: string }) => s.rentalId === other.rental.id);
    await db.update(paymentSchedules).set({ status: 'cancelled', remainingAmount: '0', paidAmount: '0', cancelledAt: new Date(), note: 'Zrušeno po ukončení pronájmu' }).where(eq(paymentSchedules.id, auto.id));
    const automatic = (await data('GET', '/api/finance/schedules')).find((s: { id: string }) => s.id === auto.id);
    assert.equal(automatic.writeOff, undefined);
  } finally { await app.close(); }
});
