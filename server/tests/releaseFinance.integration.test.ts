import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { cents } from '../src/shared/money.js';
import { todayInPrague } from '../src/shared/dates.js';

test('release finance: settlement allocations, reversible cash, credit provenance and cash document numbers', { skip: process.env.AUDIT_INTEGRATION !== '1' }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { sql } = await import('drizzle-orm');
  const app = await buildApp(); await app.ready();
  const token = await fixtureSession(app);
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown, key = randomUUID()) => app.inject({ method, url, payload: payload as object, cookies: { sessionId: token }, headers: { 'idempotency-key': key } });
  const tag = randomUUID().slice(0, 8);
  try {
    const today = todayInPrague();
    const startDate = `${today.slice(0, 7)}-01`;
    const customer = (await call('POST', '/api/customers', { name: `Audit finance ${tag}` })).json().data;
    const device = (await call('POST', '/api/equipment', { name: `Audit finance ${tag}`, type: 'QA', monthlyPrice: '1100' })).json().data;
    const created = await call('POST', '/api/rentals', { customerId: customer.id, equipmentId: device.id, startDate, monthlyPrice: '1100' });
    assert.equal(created.statusCode, 201, created.body);
    const { rental, schedules } = created.json().data;
    const scheduleId = schedules.find((s: { period: string }) => s.period === today.slice(0, 7)).id;
    const payments: string[] = [];
    for (const amount of ['100', '538']) {
      const res = await call('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId, amount }], paymentDate: today });
      assert.equal(res.statusCode, 201, res.body);
      assert.match(res.json().data.receiptNumber, /^PPD-\d{4}-\d{6}$/);
      payments.push(res.json().data.id);
    }
    assert.equal((await call('POST','/api/finance/transactions',{date:today,amount:'1',paymentType:'cash'})).statusCode,409);
    assert.equal((await call('PUT',`/api/finance/transactions/${payments[0]}`,{cashierName:'Forged cashier'})).statusCode,409);
    const returned = await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today, settlementMode: 'none' });
    assert.equal(returned.statusCode, 200, returned.body);
    const invariant = async () => {
      const [row] = await db.execute(sql`SELECT s.paid_amount,
        coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN bank_transactions b ON b.id = a.bank_transaction_id
          WHERE a.payment_schedule_id = s.id AND b.status <> 'cancelled'), 0) AS allocated
        FROM payment_schedules s WHERE s.id = ${scheduleId}`);
      assert.equal(cents(String(row.paid_amount)), cents(String(row.allocated)), 'active allocations equal paid amount');
    };
    await invariant();
    let state = (await call('GET', `/api/customers/${customer.id}`)).json().data;
    assert.equal(cents(state.creditBalance), 63800n);
    const ledger = (await call('GET', `/api/customers/${customer.id}/credit-ledger`)).json().data;
    assert.equal(ledger.filter((r: { paymentId: string }) => payments.includes(r.paymentId)).length, 2);
    const raw = (await call('GET', '/api/finance/transactions')).json().data.filter((p: { id: string }) => payments.includes(p.id));
    assert.equal(raw.reduce((sum: bigint, p: { allocations: Array<{ amount: string }> }) => sum + p.allocations.reduce((a, r) => a + cents(r.amount), 0n), 0n), 0n);
    assert.equal(raw.reduce((sum: bigint, p: { allocations: Array<{ originalAmount: string }> }) => sum + p.allocations.reduce((a, r) => a + cents(r.originalAmount), 0n), 0n), 63800n);
    // Replaying termination with another key must not credit a second time.
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today, settlementMode: 'none' })).statusCode, 200);
    assert.equal(cents((await call('GET', `/api/customers/${customer.id}`)).json().data.creditBalance), 63800n);
    const refund = await call('POST', `/api/customers/${customer.id}/credit/refund`, { amount: '638', note:'Syntetický důvod vratky',paymentMethod: 'cash', receiptNumber: `RF-${tag}` });
    assert.equal(refund.statusCode, 200, refund.body);
    assert.equal((await call('POST', `/api/finance/payments/${payments[0]}/cancel`, {note:'Syntetický důvod opravy'})).statusCode, 409, 'spent credit must block cancellation atomically');
    await invariant();
    // Credit a new independent deposit, then the old receipts may be reversed without clamping money.
    const deposit = await call('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [], directAmount: '638', paymentDate: today });
    assert.equal(deposit.statusCode, 201, deposit.body);
    for (const payment of payments) {
      assert.equal((await call('POST', `/api/finance/payments/${payment}/cancel`, {note:'Syntetický důvod opravy'})).statusCode, 200);
      await invariant();
    }
    state = (await call('GET', `/api/customers/${customer.id}`)).json().data;
    assert.equal(cents(state.creditBalance), 0n);
    assert.equal((await call('POST', `/api/finance/payments/${payments[0]}/cancel`, {note:'Syntetický důvod opravy'})).statusCode, 200, 'repeated cancellation changes nothing');
    const duplicate = await call('POST', `/api/customers/${customer.id}/credit/refund`, { amount: '1', note:'Syntetický důvod vratky',paymentMethod: 'cash', receiptNumber: `RF-${tag}` });
    assert.equal(duplicate.statusCode, 409);
    // Automatic cash numbering also applies to refunds; rejected writes roll back the counter.
    await call('POST', '/api/finance/cash-payments', { customerId: customer.id, items: [], directAmount: '10', paymentDate: today });
    const out = await call('POST', `/api/customers/${customer.id}/credit/refund`, { amount: '1', note:'Syntetický důvod vratky',paymentMethod: 'cash' });
    assert.equal(out.statusCode, 200, out.body);
    assert.match(out.json().data.ledgerEntry.receiptNumber, /^VPD-\d{4}-\d{6}$/);
    const duplicateOut = await call('POST', `/api/customers/${customer.id}/credit/refund`, { amount: '1', note:'Syntetický důvod vratky',paymentMethod: 'cash', receiptNumber: out.json().data.ledgerEntry.receiptNumber });
    assert.equal(duplicateOut.statusCode, 409);
    const afterDuplicate = (await call('GET', `/api/customers/${customer.id}`)).json().data;
    assert.equal(cents(afterDuplicate.creditBalance), 900n, 'duplicate refund must not debit balance');
    // Credit used on a newly generated schedule must return to the wallet on cancellation.
    const creditCustomer = (await call('POST', '/api/customers', { name: `Audit credit ${tag}` })).json().data;
    const creditDevice = (await call('POST', '/api/equipment', { name: `Audit credit ${tag}`, type: 'QA', monthlyPrice: '100' })).json().data;
    const creditDeposit = await call('POST', '/api/finance/cash-payments', { customerId: creditCustomer.id, items: [], directAmount: '100', paymentDate: today });
    assert.equal(creditDeposit.statusCode, 201, creditDeposit.body);
    const creditRental = (await call('POST', '/api/rentals', { customerId: creditCustomer.id, equipmentId: creditDevice.id, startDate, monthlyPrice: '100' })).json().data;
    await db.execute(sql`DELETE FROM payment_schedules WHERE rental_id = ${creditRental.rental.id} AND period = ${today.slice(0, 7)} AND paid_amount = 0`);
    const generated = await call('POST', '/api/billing/ensure-period', { period: today.slice(0, 7) });
    assert.equal(generated.statusCode, 200, generated.body);
    const [creditSchedule] = await db.execute(sql`SELECT id, paid_amount FROM payment_schedules WHERE rental_id = ${creditRental.rental.id} AND period = ${today.slice(0,7)}`);
    assert.equal(cents(String(creditSchedule.paid_amount)), 10000n);
    const cancelled = await call('PUT', `/api/finance/schedules/${creditSchedule.id}`, { status: 'cancelled', note: 'Audit cancellation' });
    assert.equal(cancelled.statusCode, 200, cancelled.body);
    assert.equal(cents((await call('GET', `/api/customers/${creditCustomer.id}`)).json().data.creditBalance), 10000n);
    assert.equal((await call('PUT', `/api/finance/schedules/${creditSchedule.id}`, { status: 'cancelled' })).statusCode, 200);
    assert.equal(cents((await call('GET', `/api/customers/${creditCustomer.id}`)).json().data.creditBalance), 10000n);
    assert.equal((await call('POST', `/api/finance/payments/${creditDeposit.json().data.id}/cancel`, {note:'Syntetický důvod opravy'})).statusCode, 200);
    const cancelledDeposit = (await call('GET', '/api/finance/transactions')).json().data
      .find((entry: { id: string }) => entry.id === creditDeposit.json().data.id);
    assert.equal(cancelledDeposit.status, 'cancelled');
    assert.equal(cancelledDeposit.creditAmount, 100);
    assert.equal(cancelledDeposit.payerDisplayName, creditCustomer.name);
    assert.equal(cancelledDeposit.cancellationNote, 'Syntetický důvod opravy');

    assert.equal(cents((await call('GET', `/api/customers/${creditCustomer.id}`)).json().data.creditBalance), 0n);
    // A legacy settlement has an anonymous credit and gross allocations from the old build.
    // Cancellation must attribute that existing credit, rather than create it again.
    const legacyCustomer = (await call('POST', '/api/customers', { name: `Audit legacy ${tag}` })).json().data;
    const legacyDevice = (await call('POST', '/api/equipment', { name: `Audit legacy ${tag}`, type: 'QA', monthlyPrice: '100' })).json().data;
    const legacyRental = (await call('POST', '/api/rentals', { customerId: legacyCustomer.id, equipmentId: legacyDevice.id, startDate, monthlyPrice: '100' })).json().data;
    const legacySchedule = legacyRental.schedules[0].id;
    const legacyPayment = await call('POST', '/api/finance/cash-payments', { customerId: legacyCustomer.id, items: [{ scheduleId: legacySchedule, amount: '100' }], paymentDate: today });
    assert.equal(legacyPayment.statusCode, 201, legacyPayment.body);
    await db.execute(sql`UPDATE payment_schedules SET scheduled_amount=70, paid_amount=70, remaining_amount=0, status='paid' WHERE id=${legacySchedule}`);
    await db.execute(sql`UPDATE customers SET credit_balance=30 WHERE id=${legacyCustomer.id}`);
    await db.execute(sql`INSERT INTO customer_credit_ledger(customer_id,schedule_id,amount,entry_type) VALUES (${legacyCustomer.id},${legacySchedule},30,'overpayment')`);
    const cancelledLegacy = await call('POST', `/api/finance/payments/${legacyPayment.json().data.id}/cancel`, {note:'Syntetický důvod opravy'});
    assert.equal(cancelledLegacy.statusCode, 200, cancelledLegacy.body);
    assert.equal(cents((await call('GET', `/api/customers/${legacyCustomer.id}`)).json().data.creditBalance), 0n);
    const [legacyState] = await db.execute(sql`SELECT paid_amount, remaining_amount FROM payment_schedules WHERE id=${legacySchedule}`);
    assert.equal(cents(String(legacyState.paid_amount)),0n); assert.equal(cents(String(legacyState.remaining_amount)),7000n);
    // A manual settlement consumes a real wallet credit and never invents bank income.
    const beforeManual = await db.execute(sql`SELECT count(*)::int AS n FROM bank_transactions`);
    const noCredit = await call('POST','/api/finance/settlements',{scheduleIds:[legacySchedule]});
    assert.equal(noCredit.statusCode,409);
    await call('POST', '/api/finance/cash-payments', { customerId: legacyCustomer.id, items: [], directAmount: '70', paymentDate: today });
    const settled = await call('POST','/api/finance/settlements',{scheduleIds:[legacySchedule]});
    assert.equal(settled.statusCode,200,settled.body);
    const afterManual = await db.execute(sql`SELECT count(*)::int AS n FROM bank_transactions`);
    assert.equal(Number(afterManual[0].n),Number(beforeManual[0].n)+1, 'only the actual deposit creates a payment');
    // Existing historical numbers are skipped instead of blocking the sequence forever.
    const oldDate = '1999-01-01';
    assert.equal((await call('POST', '/api/finance/cash-payments', { customerId: creditCustomer.id, items: [], directAmount: '1', paymentDate: oldDate, receiptNumber: 'PPD-1999-000001' })).statusCode, 201);
    const numbered = await call('POST', '/api/finance/cash-payments', { customerId: creditCustomer.id, items: [], directAmount: '1', paymentDate: oldDate });
    assert.equal(numbered.statusCode, 201, numbered.body);
    assert.equal(numbered.json().data.receiptNumber, 'PPD-1999-000002');
  } finally { await app.close(); await closeDatabase(); }
});
