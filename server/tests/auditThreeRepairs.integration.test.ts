import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fixtureSession } from './authFixture.js';
import { todayInPrague } from '../src/shared/dates.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';
async function withApi(run: (call: Awaited<ReturnType<typeof setup>>['call']) => Promise<void>) {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { app, call } = await setup();
  try { await run(call); } finally { await app.close(); }
}

async function setup() {
  const { buildApp } = await import('../src/index.js');
  const app = await buildApp();
  await app.ready();
  const sessionId = await fixtureSession(app);
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: object, key = randomUUID()) => {
    const response = await app.inject({ method, url: '/api' + path, payload, cookies: { sessionId }, headers: { 'idempotency-key': key } });
    return { status: response.statusCode, data: response.json().data, error: response.json().error };
  };
  return { app, call };
}

test('stock sales preserve the receivable, cash allocation and idempotence without a rental', { skip: !enabled }, async () => withApi(async call => {
  const customer = (await call('POST', '/customers', { name: 'Audit sklad' })).data;
  for (const paymentMethod of ['cash', 'bank']) {
    const device = (await call('POST', '/equipment', { name: 'Audit prodej', type: 'QA' })).data;
    const url = '/equipment/' + device.id;
    const input = { soldToCustomerId: customer.id, salePrice: 850, paymentMethod, soldAt: todayInPrague() };
    const invalid = await call('PATCH', url + '/sell', { ...input, rentalId: randomUUID() });
    assert.equal(invalid.status, 409);
    assert.equal((await call('GET', url)).data.status, 'available');
    assert.equal((await call('GET', '/finance/schedules')).data.some((row: { deviceId: string }) => row.deviceId === device.id), false);
    const key = randomUUID();
    const sale = await call('PATCH', url + '/sell', input, key);
    assert.equal(sale.status, 200);
    assert.deepEqual(await call('PATCH', url + '/sell', input, key), sale);
    assert.equal((await call('PATCH', url + '/sell', input)).status, 409);
    const sold = (await call('GET', url)).data;
    assert.equal(sold.status, 'sold');
    assert.equal(sold.rental_history.length, 0);
    const rows = (await call('GET', '/finance/schedules')).data.filter((row: { deviceId: string }) => row.deviceId === device.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].rentalId, null);
    assert.equal(rows[0].scheduledAmount, '850.00');
    assert.equal(rows[0].remainingAmount, paymentMethod === 'cash' ? '0.00' : '850.00');
    const payments = (await call('GET', '/finance/transactions')).data.filter((row: { allocations: { paymentScheduleId: string }[] }) => row.allocations.some(a => a.paymentScheduleId === rows[0].id));
    assert.equal(payments.length, paymentMethod === 'cash' ? 1 : 0);
    if (paymentMethod === 'cash') {
      assert.match(payments[0].receiptNumber, /^PPD-/);
      assert.equal(payments[0].allocations[0].amount, '850.00');
    }
  }
}));

test('PPD items keep the issued equipment description and new receipts use current data', { skip: !enabled }, async () => withApi(async call => {
  const customer = (await call('POST', '/customers', { name: 'Audit PPD' })).data;
  const device = (await call('POST', '/equipment', { name: 'Původní zařízení', type: 'QA' })).data;
  const today = todayInPrague();
  const rental = (await call('POST', '/rentals', { customerId: customer.id, equipmentId: device.id, startDate: today.slice(0, 7) + '-01', monthlyPrice: 600 })).data;
  const pay = () => call('POST', '/finance/cash-payments', { customerId: customer.id, items: [{ scheduleId: rental.schedules[0].id, amount: 100 }], paymentDate: today });
  const first = await pay();
  assert.equal(first.status, 201);
  assert.equal((await call('PUT', '/equipment/' + device.id, { name: 'Nový název zařízení' })).status, 200);
  const second = await pay();
  assert.equal(second.status, 201);
  const transactions = (await call('GET', '/finance/transactions')).data;
  assert.equal(transactions.find((t: { id: string }) => t.id === first.data.id).receiptSnapshot.items[0].deviceName, 'Původní zařízení');
  assert.equal(second.data.receiptSnapshot.items[0].deviceName, 'Nový název zařízení');
}));

test('structured customer names reject divergent name-only updates and remain canonical', { skip: !enabled }, async () => withApi(async call => {
  const created = await call('POST', '/customers', { name: 'Jana Původní', firstName: 'Jana', lastName: 'Původní' });
  const url = '/customers/' + created.data.id;
  const pay = () => call('POST', '/finance/cash-payments', { customerId: created.data.id, items: [], directAmount: 100, paymentDate: todayInPrague() });
  const old = await pay();
  assert.equal((await call('PUT', url, { name: 'Jana Chybná' })).status, 400);
  assert.equal((await call('PUT', url, { lastName: 'Nová' })).status, 200);
  assert.equal((await call('GET', url)).data.name, 'Jana Nová');
  assert.equal((await pay()).data.receiptSnapshot.payerName, 'Jana Nová');
  const history = (await call('GET', '/finance/transactions')).data;
  assert.equal(history.find((t: { id: string }) => t.id === old.data.id).receiptSnapshot.payerName, 'Jana Původní');
  const legacy = (await call('POST', '/customers', { name: 'Původní plný název' })).data;
  assert.equal((await call('PUT', '/customers/' + legacy.id, { name: 'Nový plný název' })).data.name, 'Nový plný název');
}));

test('allocation batch applies each item once and removing its last link clears the payer', { skip: !enabled }, async () => withApi(async call => {
  const customer = (await call('POST', '/customers', { name: 'Audit alokace' })).data;
  const today = todayInPrague();
  const rental = (await call('POST', '/rentals', { customerId: customer.id, startDate: today.slice(0, 7) + '-01', monthlyPrice: 600 })).data;
  const payment = (await call('POST', '/finance/transactions', { date: today, amount: 150 })).data;
  const input = [{ bankTransactionId: payment.id, paymentScheduleId: rental.schedules[0].id, amount: 100 }];
  const key = randomUUID();
  const allocated = await call('POST', '/finance/allocations', input, key);
  assert.equal(allocated.status, 201, allocated.error);
  assert.equal(allocated.data.length, 1);
  assert.deepEqual(await call('POST', '/finance/allocations', input, key), allocated);
  assert.equal((await call('DELETE', '/finance/allocations/' + allocated.data[0].id, { note: 'Oprava vazby' })).status, 200);
  const transactions = () => call('GET', '/finance/transactions');
  let row = (await transactions()).data.find((item: { id: string }) => item.id === payment.id);
  assert.equal(row.customerId, null);
  assert.equal(row.status, 'unassigned');
  const paired = await call('POST', '/finance/payments/' + payment.id + '/pair', {
    customerId: customer.id, allocations: [{ scheduleId: rental.schedules[0].id, amount: 80 }],
  });
  assert.equal(paired.status, 200, paired.error);
  row = (await transactions()).data.find((item: { id: string }) => item.id === payment.id);
  assert.equal(row.allocations[0].amount, '80.00');
  assert.equal(row.creditAmount, 70);
  assert.equal((await call('POST', '/finance/payments/' + payment.id + '/unpair', { note: 'Oprava přiřazení' })).status, 200);
  row = (await transactions()).data.find((item: { id: string }) => item.id === payment.id);
  assert.equal(row.customerId, null);
  assert.equal(row.creditAmount, 0);
  assert.equal((await call('GET', '/customers/' + customer.id)).data.creditBalance, '0.00');
}));

test('duplicate customer IČO is a conflict without changing the saved name', { skip: !enabled }, async () => withApi(async call => {
  const ico = String(Date.now()).slice(-8);
  assert.equal((await call('POST', '/customers', { name: 'Audit IČO A', ico })).status, 201);
  assert.equal((await call('POST', '/customers', { name: 'Audit IČO B', ico })).status, 409);
  const customer = (await call('POST', '/customers', { name: 'Audit původní jméno' })).data;
  const path = '/customers/' + customer.id;
  assert.equal((await call('PUT', path, { name: 'Audit chybné jméno', ico })).status, 409);
  assert.equal((await call('GET', path)).data.name, customer.name);
}));

test('same-day rental buyout preserves PPD on cancellation and reports the accounting month', { skip: !enabled }, async () => withApi(async call => {
  const customer = (await call('POST', '/customers', { name: 'Audit odkup' })).data;
  const device = (await call('POST', '/equipment', { name: 'Audit odkup zařízení', type: 'QA' })).data;
  const today = todayInPrague();
  const period = today.slice(0, 7);
  const day = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 9, 17)).toISOString().slice(0, 10);
  const started = await call('POST', '/rentals', {
    customerId: customer.id, equipmentId: device.id, startDate: day, monthlyPrice: 1240, firstMonthMode: 'free',
  });
  assert.equal(started.status, 201, started.error);
  const rental = started.data;
  assert.equal(rental.schedules.some((row: { period: string }) => row.period === day.slice(0, 7)), false);
  const url = '/rentals/' + rental.rental.id + '/return';
  const monthDays = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
  const closingAmount = Math.round(1240 / monthDays);
  const input = {
    returnedAt: day, settlementMode: 'prorated', paymentMethod: 'cash', isBuyout: true,
    buyoutPrice: 1050, buyoutPaymentMethod: 'cash', expectedSettlement: { scheduled: closingAmount, remaining: closingAmount },
  };
  const stale = await call('PATCH', url, { ...input, expectedSettlement: { scheduled: 1, remaining: 1 } });
  assert.equal(stale.status, 409);
  assert.equal((await call('GET', '/equipment/' + device.id)).data.status, 'rented');
  const key = randomUUID();
  const returned = await call('PATCH', url, input, key);
  assert.equal(returned.status, 200, returned.error);
  assert.deepEqual(await call('PATCH', url, input, key), returned);
  assert.equal((await call('GET', '/equipment/' + device.id)).data.status, 'sold');
  const schedules = (await call('GET', '/finance/schedules')).data.filter((row: { rentalId: string }) => row.rentalId === rental.rental.id);
  const buyout = schedules.find((row: { period: string }) => row.period === 'ODKUP');
  const closing = schedules.find((row: { period: string }) => row.period === day.slice(0, 7));
  assert.equal(closing.periodStartDate, day);
  assert.equal(closing.periodEndDate, day);
  assert.equal(Number(closing.scheduledAmount), closingAmount);
  assert.equal(buyout.scheduledAmount, '1050.00');
  assert.equal(buyout.periodMonth, Number(day.slice(5, 7)));
  const payments = (await call('GET', '/finance/transactions')).data.filter((row: { customerId: string }) => row.customerId === customer.id);
  assert.equal(payments.length, 2);
  assert.equal(new Set(payments.map((row: { receiptNumber: string }) => row.receiptNumber)).size, 2);
  const receipt = payments.find((row: { amount: number }) => Number(row.amount) === 1050);
  assert.equal(receipt.date, day);
  assert.match(receipt.receiptNumber, new RegExp('^PPD-' + day.slice(0, 4) + '-'));
  assert.equal(receipt.receiptSnapshot.items[0].deviceName, 'Audit odkup zařízení');
  const summaryPath = '/finance/period-summary/' + day.slice(0, 7);
  const before = (await call('GET', summaryPath)).data;
  const cancel = await call('POST', '/finance/payments/' + receipt.id + '/cancel', { note: 'Audit storna odkupu' });
  assert.equal(cancel.status, 200, cancel.error);
  const after = (await call('GET', summaryPath)).data;
  assert.equal(after.paidAmount, before.paidAmount - 1050);
  assert.equal(after.remainingAmount, before.remainingAmount + 1050);
  const history = (await call('GET', '/finance/transactions')).data.find((row: { id: string }) => row.id === receipt.id);
  assert.equal(history.status, 'cancelled');
  assert.equal(history.receiptNumber, receipt.receiptNumber);
  assert.deepEqual(history.receiptSnapshot, receipt.receiptSnapshot);
  assert.equal(history.allocations[0].amount, '1050.00');
  assert.ok((await call('GET', '/billing/periods')).data.periods.includes(period));
}));

test('rental shortening preserves the original PPD and extension restores bills without spending the returned credit', { skip: !enabled }, async () => withApi(async call => {
  const customer = (await call('POST', '/customers', { name: 'Audit změny délky' })).data;
  const device = (await call('POST', '/equipment', { name: 'Audit původní popis', type: 'QA' })).data;
  const today = todayInPrague();
  const period = today.slice(0, 7);
  const previousMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const rental = (await call('POST', '/rentals', { customerId: customer.id, equipmentId: device.id, startDate: previousMonth + '-01', monthlyPrice: 620 })).data;
  const current = rental.schedules.find((row: { period: string }) => row.period === period);
  const receipt = await call('POST', '/finance/cash-payments', {
    customerId: customer.id, items: [{ scheduleId: current.id, amount: 200 }], paymentDate: today,
  });
  assert.equal(receipt.status, 201, receipt.error);
  assert.equal((await call('PUT', '/equipment/' + device.id, { name: 'Audit nový popis' })).status, 200);
  const path = '/rentals/' + rental.rental.id;
  assert.equal((await call('PATCH', path, { endDate: previousMonth + '-02' })).status, 200);
  const schedule = async (id: string) => (await call('GET', '/finance/schedules')).data.find((row: { id: string }) => row.id === id);
  const payment = async () => (await call('GET', '/finance/transactions')).data.find((row: { id: string }) => row.id === receipt.data.id);
  assert.equal((await schedule(current.id)).status, 'cancelled');
  let historic = await payment();
  assert.equal(historic.allocations[0].amount, '0.00');
  assert.equal(historic.allocations[0].originalAmount, '200.00');
  assert.deepEqual(historic.receiptSnapshot, receipt.data.receiptSnapshot);
  assert.equal((await call('GET', '/customers/' + customer.id)).data.creditBalance, '200.00');
  assert.equal((await call('PATCH', path, { endDate: null })).status, 200);
  assert.equal((await schedule(current.id)).remainingAmount, '620.00');
  assert.equal((await call('GET', '/customers/' + customer.id)).data.creditBalance, '200.00');
  const cancelled = await call('POST', '/finance/payments/' + receipt.data.id + '/cancel', { note: 'Audit storno' });
  assert.equal(cancelled.status, 200, cancelled.error);
  historic = await payment();
  assert.equal(historic.allocations[0].originalAmount, '200.00');
  assert.deepEqual(historic.receiptSnapshot, receipt.data.receiptSnapshot);
  assert.equal((await schedule(current.id)).remainingAmount, '620.00');
  assert.equal((await call('GET', '/customers/' + customer.id)).data.creditBalance, '0.00');
}));

after(async () => { if (enabled) await (await import('../src/db/index.js')).closeDatabase(); });
