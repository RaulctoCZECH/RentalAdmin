import { fixtureSession } from './authFixture.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { todayInPrague } from '../src/shared/dates.js';

test(
  'customer lifecycle tracks active rentals and unpaid receivables independently',
  { skip: process.env.AUDIT_INTEGRATION !== '1' },
  async () => {
    assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
    const { buildApp } = await import('../src/index.js');
    const { closeDatabase } = await import('../src/db/index.js');
    const app = await buildApp();
    await app.ready();
    const token = await fixtureSession(app);
    const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
      app.inject({
        method,
        url,
        payload: payload as object,
        cookies: { sessionId: token },
        headers: { 'idempotency-key': randomUUID() },
      });

    const tag = randomUUID().slice(0, 8);
    const today = todayInPrague();

    try {
      // 1. POST /api/customers ignores manual status='paused' and initializes inactive
      const createRes = await call('POST', '/api/customers', {
        name: `CS Test ${tag}`,
        phone: '+420777888999',
        status: 'paused',
        variableSymbol: String(Math.floor(10000000 + Math.random() * 89999999)),
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      const created = createRes.json().data;
      assert.equal(created.status, 'inactive');
      assert.equal(created.activeDevicesCount, 0);
      const customerId = created.id as string;

      // 2. GET list and detail reflect inactive & count 0
      const listBefore = (await call('GET', '/api/customers')).json().data as Array<{ id: string; status: string; activeDevicesCount: number }>;
      const listRowBefore = listBefore.find((row) => row.id === customerId);
      assert.equal(listRowBefore?.status, 'inactive');
      assert.equal(listRowBefore?.activeDevicesCount, 0);

      const detailBefore = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(detailBefore.status, 'inactive');
      assert.equal(detailBefore.activeDevicesCount, 0);

      // 3. PUT /api/customers/:id ignores manual status='paused'
      const putRes = await call('PUT', `/api/customers/${customerId}`, {
        status: 'paused',
        note: `Upraveno ${tag}`,
      });
      assert.equal(putRes.statusCode, 200, putRes.body);
      assert.equal(putRes.json().data.status, 'inactive');
      assert.equal(putRes.json().data.activeDevicesCount, 0);
      assert.equal(putRes.json().data.note, `Upraveno ${tag}`);

      // 4. Create 2 devices & rentals -> customer becomes active (1 then 2)
      const eq1 = (await call('POST', '/api/equipment', { name: `CS Zař 1 ${tag}`, type: 'QA', monthlyPrice: '1000' })).json().data.id as string;
      const eq2 = (await call('POST', '/api/equipment', { name: `CS Zař 2 ${tag}`, type: 'QA', monthlyPrice: '1000' })).json().data.id as string;

      const r1Res = await call('POST', '/api/rentals', { customerId, equipmentId: eq1, monthlyPrice: '1000', startDate: today });
      assert.equal(r1Res.statusCode, 201, r1Res.body);
      const r1Id = r1Res.json().data.rental.id as string;

      const afterFirst = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(afterFirst.status, 'active');
      assert.equal(afterFirst.activeDevicesCount, 1);

      const r2Res = await call('POST', '/api/rentals', { customerId, equipmentId: eq2, monthlyPrice: '1000', startDate: today });
      assert.equal(r2Res.statusCode, 201, r2Res.body);
      const r2Id = r2Res.json().data.rental.id as string;

      const afterSecond = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(afterSecond.status, 'active');
      assert.equal(afterSecond.activeDevicesCount, 2);

      // 5. Return 1st rental -> remains active with count 1
      assert.equal((await call('PATCH', `/api/rentals/${r1Id}/return`, { returnedAt: today, settlementMode: 'none' })).statusCode, 200);
      const afterReturnOne = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(afterReturnOne.status, 'active');
      assert.equal(afterReturnOne.activeDevicesCount, 1);

      // 6. Return last rental -> returns to inactive with count 0
      assert.equal((await call('PATCH', `/api/rentals/${r2Id}/return`, { returnedAt: today, settlementMode: 'none' })).statusCode, 200);
      const afterReturnAll = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(afterReturnAll.status, 'inactive');
      assert.equal(afterReturnAll.activeDevicesCount, 0);

      const debtRentalRes = await call('POST', '/api/rentals', {
        customerId, equipmentId: eq2, monthlyPrice: '1000', startDate: today,
      });
      assert.equal(debtRentalRes.statusCode, 201, debtRentalRes.body);
      const debtRentalId = debtRentalRes.json().data.rental.id as string;
      const terminateRes = await call('PATCH', `/api/rentals/${debtRentalId}/return`, {
        returnedAt: today, settlementMode: 'end_of_month',
      });
      assert.equal(terminateRes.statusCode, 200, terminateRes.body);

      const debtor = (await call('GET', `/api/customers/${customerId}`)).json().data;
      assert.equal(debtor.status, 'active');
      assert.equal(debtor.activeDevicesCount, 0);
      const listWithDebt = (await call('GET', '/api/customers')).json().data as typeof listBefore;
      assert.equal(listWithDebt.find(row => row.id === customerId)?.status, 'active');
      const editedDebtor = await call('PUT', `/api/customers/${customerId}`, { note: 'Upravené údaje dlužníka' });
      assert.equal(editedDebtor.statusCode, 200, editedDebtor.body);
      assert.equal(editedDebtor.json().data.status, 'active');
      assert.equal((await call('PATCH', `/api/customers/${customerId}/archive`, {})).statusCode, 409);

      const paymentSchedules = (await call('GET', '/api/finance/schedules')).json().data as
        Array<{ id: string; rentalId: string; remainingAmount: string }>;
      const openSchedule = paymentSchedules.find(row => row.rentalId === debtRentalId && Number(row.remainingAmount) > 0);
      assert.ok(openSchedule);
      const pay = (amount: number) => call('POST', '/api/finance/cash-payments', {
        customerId, paymentDate: today, items: [{ scheduleId: openSchedule.id, amount }],
      });
      const partialPayment = await pay(1);
      assert.equal(partialPayment.statusCode, 201, partialPayment.body);
      assert.equal((await call('GET', `/api/customers/${customerId}`)).json().data.status, 'active');
      const finalPayment = await pay(Number(openSchedule.remainingAmount) - 1);
      assert.equal(finalPayment.statusCode, 201, finalPayment.body);
      assert.equal((await call('GET', `/api/customers/${customerId}`)).json().data.status, 'inactive');

      // 7. Archive -> status becomes 'archived', PUT returns 409
      const archiveRes = await call('PATCH', `/api/customers/${customerId}/archive`, {});
      assert.equal(archiveRes.statusCode, 200, archiveRes.body);
      assert.equal(archiveRes.json().data.isArchived, true);
      assert.equal(archiveRes.json().data.status, 'archived');
      assert.equal(archiveRes.json().data.activeDevicesCount, 0);

      const archivedList = (await call('GET', '/api/customers?includeArchived=true')).json().data as Array<{ id: string; status: string }>;
      assert.equal(archivedList.find((row) => row.id === customerId)?.status, 'archived');
      assert.equal((await call('GET', `/api/customers/${customerId}`)).json().data.status, 'archived');

      const putArchivedRes = await call('PUT', `/api/customers/${customerId}`, { note: 'Pokus o úpravu' });
      assert.equal(putArchivedRes.statusCode, 409, putArchivedRes.body);
      assert.match(putArchivedRes.body, /Archivovaného zákazníka nelze upravovat/);

      // 8. Restore -> status becomes 'inactive'
      const restoreRes = await call('PATCH', `/api/customers/${customerId}/restore`, {});
      assert.equal(restoreRes.statusCode, 200, restoreRes.body);
      assert.equal(restoreRes.json().data.isArchived, false);
      assert.equal(restoreRes.json().data.status, 'inactive');
      assert.equal(restoreRes.json().data.activeDevicesCount, 0);

      // 9. Non-UUID equipment ID returns 404 instead of 500
      const invalidEqRes = await call('GET', '/api/equipment/neexistuje');
      assert.equal(invalidEqRes.statusCode, 404, invalidEqRes.body);
    } finally {
      await app.close();
      await closeDatabase();
    }
  },
);
