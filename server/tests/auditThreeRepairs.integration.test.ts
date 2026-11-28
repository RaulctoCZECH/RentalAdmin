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
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, payload?: object, key = randomUUID()) => {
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

after(async () => { if (enabled) await (await import('../src/db/index.js')).closeDatabase(); });
