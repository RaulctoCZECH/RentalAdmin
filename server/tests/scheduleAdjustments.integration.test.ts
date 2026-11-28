import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';
import { terminationRentCents } from '../src/shared/terminationSettlement.js';

test('single-period concessions preserve receipts, balances, history and termination', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { scheduleAdjustments } = await import('../src/db/schema.js');
  const { eq } = await import('drizzle-orm');
  const app = await buildApp(); await app.ready();
  const token = await fixtureSession(app);
  const request = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object, key = randomUUID()) => app.inject({ method, url, payload, cookies: { sessionId: token }, headers: { 'idempotency-key': key } });
  const data = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) => {
    const response = await request(method, url, payload); assert.ok(response.statusCode < 300, response.body); return response.json().data;
  };
  const today = todayInPrague(), period = today.slice(0, 7);
  const customer = await data('POST', '/api/customers', { name: `Audit concession ${randomUUID()}` });
  const rows = () => data('GET', '/api/finance/schedules');
  const row = async (id: string) => (await rows()).find((s: { id: string }) => s.id === id);
  const fixture = async () => {
    const rental = await data('POST', '/api/rentals', { customerId: customer.id, startDate: `${period}-01`, monthlyPrice: '1500' });
    const schedule = (await rows()).find((s: { rentalId: string }) => s.rentalId === rental.rental.id);
    return { rentalId: rental.rental.id as string, schedule };
  };
  const adjustment = (amount: string, remaining = '1500', kind = 'discount') => ({ amount, expectedRemainingAmount: remaining, kind, reason: 'Syntetická dohoda pro jediný měsíc' });
  const numbers = (schedule: { scheduledAmount: string; paidAmount: string; remainingAmount: string }) => [schedule.scheduledAmount, schedule.paidAmount, schedule.remainingAmount].map(Number);
  try {
    const first = await fixture(), untouched = await fixture();
    const url = `/api/finance/schedules/${first.schedule.id}/adjustments`;
    for (const payload of [adjustment('0'), adjustment('-1'), adjustment('0.50'), adjustment('1501'), { ...adjustment('500'), reason: ' ' }, { ...adjustment('500'), extra: 'unsupported' }, adjustment('500', '1500', 'writeoff')]) {
      const result = await request('POST', url, payload); assert.ok(result.statusCode >= 400 && result.statusCode < 500, result.body);
    }
    assert.deepEqual(numbers(await row(first.schedule.id)), [1500, 0, 1500]);
    const key = randomUUID();
    const saved = await request('POST', url, adjustment('500'), key); assert.equal(saved.statusCode, 200, saved.body);
    const replay = await request('POST', url, adjustment('500'), key); assert.equal(replay.statusCode, 200, replay.body);
    const discounted = await row(first.schedule.id);
    assert.deepEqual(numbers(discounted), [1000, 0, 1000]); assert.equal(discounted.adjustments.length, 1);
    assert.equal(discounted.adjustments[0].amount, 500); assert.equal(discounted.adjustments[0].kind, 'discount');
    assert.deepEqual(numbers(await row(untouched.schedule.id)), [1500, 0, 1500]);
    const rental = await data('GET', `/api/rentals/${first.rentalId}`); assert.equal(Number(rental.monthlyPrice), 1500);
    assert.equal((await request('POST', url, adjustment('500'))).statusCode, 409, 'stale balances cannot apply twice');
    const transactions = await data('GET', '/api/finance/transactions'); assert.equal(transactions.filter((t: { customerId: string }) => t.customerId === customer.id).length, 0);
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 0);
    const history = await db.select().from(scheduleAdjustments).where(eq(scheduleAdjustments.scheduleId, first.schedule.id));
    assert.equal(history.length, 1); assert.equal(Number(history[0].scheduledBefore), 1500); assert.equal(Number(history[0].scheduledAfter), 1000);
    await assert.rejects(db.update(scheduleAdjustments).set({ reason: 'Cannot rewrite' }).where(eq(scheduleAdjustments.id, history[0].id)), (error: any) => error.cause?.code === '23514' && /immutable/.test(error.cause.message));
    await assert.rejects(db.delete(scheduleAdjustments).where(eq(scheduleAdjustments.id, history[0].id)), (error: any) => error.cause?.code === '23514' && /immutable/.test(error.cause.message));
    // A later edit of the recurring rent must not silently overwrite this agreed charge.
    await data('PATCH', `/api/rentals/${first.rentalId}`, { monthlyPrice: '2000' });
    assert.deepEqual(numbers(await row(first.schedule.id)), [1000, 0, 1000]);
    await data('PATCH', `/api/rentals/${first.rentalId}/return`, { returnedAt: today, settlementMode: 'end_of_month', paymentMethod: 'bank' });
    assert.deepEqual(numbers(await row(first.schedule.id)), [1000, 0, 1000], 'termination cannot resurrect an individually conceded charge after a rent edit');
    // Partial payment, partial discount, then full write-off: received cash stays allocated.
    const paid = await fixture();
    const receipt = await data('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId: paid.schedule.id, amount: '300' }], paymentDate: today });
    await data('POST', `/api/finance/schedules/${paid.schedule.id}/adjustments`, adjustment('500', '1200'));
    assert.deepEqual(numbers(await row(paid.schedule.id)), [1000, 300, 700]);
    await data('POST', `/api/finance/schedules/${paid.schedule.id}/adjustments`, adjustment('700', '700', 'writeoff'));
    const writtenOff = await row(paid.schedule.id);
    assert.deepEqual(numbers(writtenOff), [300, 300, 0]); assert.equal(writtenOff.adjustments.length, 2); assert.equal(writtenOff.status, 'paid');
    assert.equal(Number((await data('GET', `/api/customers/${customer.id}`)).creditBalance), 0);
    // Cancel a real payment only on this isolated fixture: the conceded portion never becomes debt again.
    const receiptId = receipt.transaction?.id ?? receipt.id ?? receipt.bankTransaction?.id;
    assert.ok(receiptId, 'cash receipt returns its transaction');
    await data('POST', `/api/finance/payments/${receiptId}/cancel`,{note:'Syntetický důvod opravy'});
    assert.deepEqual(numbers(await row(paid.schedule.id)), [300, 0, 300]);
    // Fully conceded, unpaid charge is zero, never a fabricated payment or credit.
    await data('POST', `/api/finance/schedules/${untouched.schedule.id}/adjustments`, adjustment('1500', '1500', 'writeoff'));
    assert.deepEqual(numbers(await row(untouched.schedule.id)), [0, 0, 0]);
    // Termination retains this month's flat concession in full-month and prorated modes.
    for (const mode of ['end_of_month', 'prorated'] as const) {
      const target = await fixture();
      await data('POST', `/api/finance/schedules/${target.schedule.id}/adjustments`, adjustment('500'));
      await data('PATCH', `/api/rentals/${target.rentalId}/return`, { returnedAt: today, settlementMode: mode, paymentMethod: 'bank' });
      const amount = Math.max(0, Number(terminationRentCents('1500', 1, mode, new Date(`${today}T00:00:00Z`), `${period}-01`)) / 100 - 500);
      assert.deepEqual(numbers(await row(target.schedule.id)), [amount, 0, amount]);
      assert.equal((await row(target.schedule.id)).adjustments.length, 1);
    }
    const race = await fixture();
    const results = await Promise.all([request('POST', `/api/finance/schedules/${race.schedule.id}/adjustments`, adjustment('500')), request('POST', `/api/finance/schedules/${race.schedule.id}/adjustments`, adjustment('500'))]);
    assert.deepEqual(results.map(result => result.statusCode).sort(), [200, 409]);
    assert.deepEqual(numbers(await row(race.schedule.id)), [1000, 0, 1000]);
  } finally { await app.close(); await closeDatabase(); }
});
