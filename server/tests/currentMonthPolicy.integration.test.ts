import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';

test('přeplatek čeká v kreditu a nový měsíc se uhradí až po jeho začátku', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async (t) => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db } = await import('../src/db/index.js');
  const { paymentSchedules } = await import('../src/db/schema.js');
  const { eq } = await import('drizzle-orm');
  const app = await buildApp();
  await app.ready();
  let token = await fixtureSession(app);
  const call = (method: 'GET' | 'POST', url: string, payload?: object) => app.inject({ method, url, payload, cookies: { sessionId: token }, headers: { 'idempotency-key': randomUUID() } });
  const data = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const response = await call(method, url, payload);
    assert.ok(response.statusCode < 300, response.body);
    return response.json().data;
  };
  try {
    const today = todayInPrague();
    const period = today.slice(0, 7);
    const next = new Date(`${period}-01T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const nextPeriod = next.toISOString().slice(0, 7);
    const customer = await data('POST', '/api/customers', { name: `Audit current month ${randomUUID()}`, variableSymbol: '825710' });
    const rental = await data('POST', '/api/rentals', { customerId: customer.id, startDate: `${period}-01`, monthlyPrice: '100', variableSymbol: '825710' });
    const schedules = await data('GET', '/api/finance/schedules');
    const current = schedules.find((s: { rentalId: string; period: string }) => s.rentalId === rental.rental.id && s.period === period);
    assert.ok(current);
    // Current month is paid; the excess must remain in the wallet.
    await data('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId: current.id, amount: current.remainingAmount }], directAmount: String(Number(current.remainingAmount) + 300), paymentDate: today });
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 300);
    assert.equal((await call('POST', '/api/billing/ensure-period', { period: nextPeriod })).statusCode, 400);
    // A legacy future schedule cannot be paid early, even through a direct API call.
    const [stored] = await db.select().from(paymentSchedules).where(eq(paymentSchedules.id, current.id));
    const futureId = randomUUID();
    await db.insert(paymentSchedules).values({ ...stored, id: futureId, period: nextPeriod, periodMonth: Number(nextPeriod.slice(5)), periodYear: Number(nextPeriod.slice(0, 4)), periodStartDate: `${nextPeriod}-01`, periodEndDate: `${nextPeriod}-28`, lastPaymentDate: null, dueDate: `${nextPeriod}-15`, paidAmount: '0', remainingAmount: stored.scheduledAmount, status: 'unpaid' });
    assert.equal((await call('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId: futureId, amount: '100' }], paymentDate: today })).statusCode, 409);
    assert.equal((await call('POST', '/api/finance/settlements', { scheduleIds: [futureId], useAvailableCredit: true })).statusCode, 409);
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 300);
    t.mock.timers.enable({ apis: ['Date'], now: next });
    token = await fixtureSession(app);
    const preview = await data('GET', `/api/billing/preview-period?period=${nextPeriod}`);
    assert.equal(Number(preview.creditApplied), 100);
    await data('POST', '/api/billing/ensure-period', { period: nextPeriod });
    const newer = (await data('GET', '/api/finance/schedules')).find((s: { rentalId: string; period: string }) => s.rentalId === rental.rental.id && s.period === nextPeriod);
    assert.ok(newer);
    assert.equal(Number(newer.paidAmount), 100);
    assert.equal(Number(newer.remainingAmount), 0);
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 200);
    await data('POST', '/api/billing/ensure-period', { period: nextPeriod });
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 200);
  } finally {
    await app.close();
  }
});
