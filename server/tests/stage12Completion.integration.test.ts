import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { fixtureSession } from './authFixture.js';
import { documentValidationError } from '../src/shared/documentPolicy.js';
import { terminationRentCents } from '../src/shared/terminationSettlement.js';
import { aboCounterAccount } from '../src/shared/accounts.js';
import { todayInPrague } from '../src/shared/dates.js';
import { parseGpcStatement } from '../src/utils/gpcParser.js';
import { getDocumentLinkProps } from '../../src/api/client.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

const VALID_PDF_DATA = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString('base64');

function aboRecord075(opts: { dateDdmmyy: string; hellers: string; vs?: string; counterAccount?: string; bankCode?: string; shortText?: string }) {
  const rec = new Array(128).fill(' ');
  const write = (start: number, text: string) => {
    for (let i = 0; i < text.length && start + i < 128; i += 1) rec[start + i] = text[i];
  };
  write(0, '075');
  write(19, (opts.counterAccount ?? '123456789').padStart(16, '0'));
  write(48, opts.hellers.padStart(12, '0'));
  write(60, '2'); // incoming credit
  write(61, (opts.vs ?? '').padStart(10, '0'));
  write(71, `00${opts.bankCode ?? '0800'}0000`);
  write(91, opts.dateDdmmyy);
  if (opts.shortText) write(97, opts.shortText.slice(0, 20));
  return rec.join('');
}

function aboRecord076Plus(type: '076' | '078' | '079', text: string) {
  const rec = new Array(160).fill(' ');
  const write = (start: number, val: string) => {
    for (let i = 0; i < val.length && start + i < 160; i += 1) rec[start + i] = val[i];
  };
  write(0, type);
  write(20, text);
  return rec.join('');
}

test('Stage 1 & 2 pure helpers: documentPolicy, getDocumentLinkProps, terminationRentCents, GPC 078/079 and KS trim', () => {
  // A-01
  assert.ok(documentValidationError({ fileName: 'empty.pdf', fileSizeBytes: 0 }));
  assert.ok(documentValidationError({ fileName: 'bad\u0007.pdf', fileSizeBytes: 10 }));
  assert.ok(documentValidationError({ fileName: 'empty.pdf', fileUrl: 'data:application/pdf;base64,' }));
  const link = getDocumentLinkProps({ id: 'DOC-1', fileName: 'a.pdf', fileUrl: VALID_PDF_DATA });
  assert.equal(link.href, '/api/documents/DOC-1/content');
  assert.equal(getDocumentLinkProps({ id: 'DOC-2', fileName: 'ext.pdf', fileUrl: 'https://example.invalid/a.pdf' }).href, 'https://example.invalid/a.pdf');

  // A-07
  const returned = new Date('2026-09-20T00:00:00Z');
  assert.equal(terminationRentCents('3000', 1, 'end_of_month', returned, '2026-09-16', 'prorated'), 150000n);
  assert.equal(terminationRentCents('3000', 1, 'end_of_month', returned, '2026-09-16', 'full'), 300000n);

  // B-09
  assert.equal(aboCounterAccount(' 123456789 ', ' 0008000000 '), '123456789/0800');
  const header = '0740000000000000000';
  const r75 = aboRecord075({ dateDdmmyy: '011226', hellers: '000000100000', vs: '123456', shortText: 'Platce sro' });
  const r78 = aboRecord076Plus('078', 'Zprava pokracovani');
  const r79 = aboRecord076Plus('079', 'Dalsi info');
  const parsed = parseGpcStatement([header, r75, r78, r79].join('\n'));
  assert.equal(parsed.payments.length, 1);
  assert.equal(parsed.payments[0].counterAccountName, 'Platce sro');
  assert.equal(parsed.payments[0].message, 'Zprava pokracovani Dalsi info');
});

test('Stage 1 & 2 API completion contracts (documents, RBAC, 409 guards, /sell, A-04 snapshot, B-02/B-03/B-05..B-09, P2)', { skip: !enabled }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { paymentSchedules, users } = await import('../src/db/schema.js');
  const { createSession } = await import('../src/services/session.service.js');

  const app = await buildApp();
  await app.ready();
  const adminCookie = await fixtureSession(app);
  const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, cookie = adminCookie, key = randomUUID()) =>
    app.inject({ method, url, payload: payload as object, cookies: { sessionId: cookie }, headers: { 'idempotency-key': key } });

  try {
    const today = todayInPrague();
    const currentMonth = today.slice(0, 7);
    const prevDate = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 10);
    const prevMonth = prevDate.slice(0, 7);
    const nextDate = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 15)).toISOString().slice(0, 10);
    const nextMonth = nextDate.slice(0, 7);
    const futureDate = new Date(Date.now() + 10 * 86400 * 1000).toISOString().slice(0, 10);

    // Ensure full-name qualified admin exists so remainingWorkingAdmins stays valid during access tests
    await db.execute(sql`UPDATE users SET credentials_verified_at = now() WHERE role = 'admin' AND credentials_verified_at IS NULL`);

    // B-01/P2-1: Malformed JSON -> 400; 405 Czech msg; POST /schedules non-UUID -> 400
    const badJson = await app.inject({ method: 'POST', url: '/api/customers', cookies: { sessionId: adminCookie }, headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() }, payload: '{broken' });
    assert.equal(badJson.statusCode, 400);
    const delTx = await call('DELETE', `/api/finance/transactions/${randomUUID()}`);
    assert.equal(delTx.statusCode, 405);
    assert.ok(/[áčďéěíňóřšťúůýž]/i.test(delTx.json().error.message));
    assert.equal((await call('POST', '/api/finance/schedules', { period: currentMonth, rentalId: 'not-a-uuid' })).statusCode, 400);

    // B-11: Promoting account without credentialsVerifiedAt fails 409; short fullName cashier cannot issue cash docs
    const [limitedRole] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
      VALUES (${'Stage12 Limited ' + randomUUID()}, ARRAY['rentals.read', 'payments.read', 'payments.cash', 'payments.pair', 'customers.read', 'schedules.read'])
      RETURNING id`);
    const [custReadOnlyRole] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
      VALUES (${'Stage12 CustOnly ' + randomUUID()}, ARRAY['customers.read'])
      RETURNING id`);
    const [rentalReadOnlyRole] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
      VALUES (${'Stage12 RentalOnly ' + randomUUID()}, ARRAY['rentals.read', 'payments.read'])
      RETURNING id`);

    const [unverifiedUser] = await db.insert(users).values({
      email: `${randomUUID()}@audit.invalid`, fullName: 'Nový Uživatel', role: 'cashier',
      accessRoleId: String(limitedRole.id), passwordHash: 'disabled', twoFactorEnabled: true,
      mustChangePassword: false, credentialsVerifiedAt: null,
    }).returning();
    const promo = await call('PATCH', `/api/access/accounts/${unverifiedUser.id}`, { roleId: 'admin' });
    assert.equal(promo.statusCode, 409);

    const [namelessCashier] = await db.insert(users).values({
      email: `${randomUUID()}@audit.invalid`, fullName: ' ', role: 'cashier',
      accessRoleId: String(limitedRole.id), passwordHash: 'disabled',
    }).returning();
    const namelessCookie = await createSession(app, namelessCashier.id);

    // B-03: Customer validations, bank 0000, canonical dedup, restore active, refund 404 & 409
    assert.equal((await call('POST', '/api/customers', { name: 'Bad Date', createdDate: '2026-02-30' })).statusCode, 400);
    assert.equal((await call('POST', '/api/customers', { name: 'Bad Import', importedAt: 'not-a-date' })).statusCode, 400);
    assert.equal((await call('POST', '/api/customers', { name: 'Bad Bank', bankAccount: '123456/0000' })).statusCode, 400);
    assert.equal((await call('POST', '/api/customers', { name: 'Mismatch', firstName: 'Jan', lastName: 'Novak' })).statusCode, 400);

    const custRes = await call('POST', '/api/customers', {
      name: 'Stage12 Klient', variableSymbol: String(Date.now()).slice(-8),
      bankAccounts: [{ account: '000987654/0100' }, { account: '987654/0100' }],
    });
    assert.equal(custRes.statusCode, 201, custRes.body);
    const cust = custRes.json().data;
    assert.equal(cust.bankAccounts.length, 1);
    assert.equal((await call('POST', `/api/customers/${cust.id}/accounts`, { account: '987654/0100', note: 'Dup' })).statusCode, 409);

    assert.equal((await call('POST', `/api/customers/${randomUUID()}/credit/refund`, { amount: 10, note: 'Test', paymentMethod: 'cash' })).statusCode, 404);
    const archCust = (await call('POST', '/api/customers', { name: 'Stage12 Archiv' })).json().data;
    assert.equal((await call('PATCH', `/api/customers/${archCust.id}/archive`, {})).statusCode, 200);
    assert.equal((await call('PATCH', `/api/customers/${archCust.id}/archive`, {})).statusCode, 409);
    assert.equal((await call('PATCH', `/api/customers/${cust.id}/restore`, {})).statusCode, 409);
    assert.equal((await call('POST', `/api/customers/${archCust.id}/credit/refund`, { amount: 10, note: 'Arch', paymentMethod: 'cash' })).statusCode, 409);

    // Documents A-01 / B-04 / A-02
    const docRes = await call('POST', '/api/documents', {
      customerId: cust.id, fileName: 'smlouva.pdf', mimeType: 'application/pdf',
      fileUrl: VALID_PDF_DATA, documentType: 'contract',
    });
    assert.equal(docRes.statusCode, 201, docRes.body);
    const docId = docRes.json().data.id;
    assert.equal((await call('PATCH', `/api/documents/${docId}`, { documentType: 'bad_type' })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/documents/${docId}`, { fileName: 'virus.exe' })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/documents/${docId}`, { fileName: 'obrazek.png' })).statusCode, 400);
    assert.equal((await call('POST', '/api/documents', { customerId: cust.id, fileName: 'zero.pdf', fileSizeBytes: 0, fileUrl: VALID_PDF_DATA })).statusCode, 400);

    // Create equipment + rental in current & previous month
    const devRes = await call('POST', '/api/equipment', { name: 'Stage12 Tiskárna', type: 'Tiskárna', monthlyPrice: '1000' });
    assert.equal(devRes.statusCode, 201);
    const dev = devRes.json().data;

    const rentalRes = await call('POST', '/api/rentals', {
      customerId: cust.id, equipmentId: dev.id, monthlyPrice: '1000',
      startDate: `${prevMonth}-01`, firstMonthMode: 'full', billingDayInMonth: 10,
    });
    assert.equal(rentalRes.statusCode, 201, rentalRes.body);
    const rental = rentalRes.json().data.rental;
    const rentalSchedules = rentalRes.json().data.schedules;
    assert.ok(rentalSchedules.length >= 2);

    // Upload identity_document linked to rental + customer-only doc vs rental-only doc scope check (A-02)
    const idDoc = (await call('POST', '/api/documents', {
      customerId: cust.id, rentalId: rental.id, fileName: 'obcanka.pdf', mimeType: 'application/pdf',
      fileUrl: VALID_PDF_DATA, documentType: 'identity_document',
    })).json().data;
    const protoDoc = (await call('POST', '/api/documents', {
      customerId: cust.id, rentalId: rental.id, fileName: 'predani.pdf', mimeType: 'application/pdf',
      fileUrl: VALID_PDF_DATA, documentType: 'handover_protocol',
    })).json().data;

    const [custOnlyUser] = await db.insert(users).values({
      email: `${randomUUID()}@audit.invalid`, fullName: 'Zákazníci Jen', role: 'cashier',
      accessRoleId: String(custReadOnlyRole.id), passwordHash: 'disabled',
    }).returning();
    const custOnlyCookie = await createSession(app, custOnlyUser.id);
    const [rentalOnlyUser] = await db.insert(users).values({
      email: `${randomUUID()}@audit.invalid`, fullName: 'Pronájmy Jen', role: 'cashier',
      accessRoleId: String(rentalReadOnlyRole.id), passwordHash: 'disabled',
    }).returning();
    const rentalOnlyCookie = await createSession(app, rentalOnlyUser.id);

    const custOnlyDocs = (await call('GET', `/api/documents/by-customer/${cust.id}`, undefined, custOnlyCookie)).json().data as Array<{ id: string }>;
    assert.ok(custOnlyDocs.some(d => d.id === docId));
    assert.ok(!custOnlyDocs.some(d => d.id === protoDoc.id), 'customers.read without rentals.read must not see rental documents');
    const customerDetail = await call('GET', `/api/customers/${cust.id}`, undefined, custOnlyCookie);
    assert.equal(customerDetail.statusCode, 200);
    const nestedIds = customerDetail.json().data.documents.map((doc: { id: string }) => doc.id);
    assert.ok(nestedIds.includes(docId));
    assert.ok(!nestedIds.includes(protoDoc.id));


    assert.equal((await call('GET', `/api/documents/${idDoc.id}`, undefined, rentalOnlyCookie)).statusCode, 404, 'rentals.read-only must not see identity_document');
    assert.equal((await call('GET', `/api/documents/${docId}`, undefined, rentalOnlyCookie)).statusCode, 404, 'rentals.read-only must not see customer-only document');
    assert.equal((await call('GET', `/api/documents/${protoDoc.id}`, undefined, rentalOnlyCookie)).statusCode, 200);

    const gpcDate = prevDate.slice(8, 10) + prevDate.slice(5, 7) + prevDate.slice(2, 4);
    const record = aboRecord075({ dateDdmmyy: gpcDate, hellers: '000000079900', vs: '9856843572' });
    const firstContinuation = aboRecord076Plus('076', 'Původní zpráva');
    const historicContent = [record, firstContinuation].join('\n');
    const extendedContent = [historicContent, aboRecord076Plus('078', 'Doplňující zpráva')].join('\n');
    const historicPreview = await call('POST', '/api/bank/parse?summary=true', { content: historicContent });
    assert.equal(historicPreview.statusCode, 200, historicPreview.body);
    const historicCommit = await call('POST', '/api/bank/commit', historicPreview.json().data.payments);
    assert.equal(historicCommit.statusCode, 200, historicCommit.body);
    const extendedPreview = await call('POST', '/api/bank/parse?summary=true', { content: extendedContent });
    assert.equal(extendedPreview.statusCode, 200, extendedPreview.body);
    assert.equal(extendedPreview.json().data.payments[0].isDuplicate, true);
    const extendedCommit = await call('POST', '/api/bank/commit', extendedPreview.json().data.payments);
    assert.equal(extendedCommit.statusCode, 200, extendedCommit.body);
    assert.equal(extendedCommit.json().data.results[0].status, 'DUPLICATE');

    // A-03: Rented device cannot be sold directly via /sell -> 409; salePrice 0 -> 400; future soldAt -> 400
    assert.equal((await call('PATCH', `/api/equipment/${dev.id}/sell`, { soldToCustomerId: cust.id, salePrice: 0, soldAt: today })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/equipment/${dev.id}/sell`, { soldToCustomerId: cust.id, salePrice: 5000, soldAt: futureDate })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/equipment/${dev.id}/sell`, { soldToCustomerId: cust.id, salePrice: 5000, soldAt: today })).statusCode, 409);
    assert.equal((await call('PATCH', `/api/equipment/${dev.id}/archive`, {})).statusCode, 409);
    assert.equal((await call('PATCH', `/api/equipment/${dev.id}/status`, { status: 'available' })).statusCode, 409);

    // B-11: Nameless cashier blocked from cash payment (409 instead of 'Správce')
    assert.equal((await call('POST', '/api/finance/cash-payments', {
      customerId: cust.id, items: [{ scheduleId: rentalSchedules[0].id, amount: 500 }], paymentDate: today,
    }, namelessCookie)).statusCode, 409);

    // A-04 + A-02: Cash PPD freezes date, purpose, initialCreditAmount; non-admin lacks actor usernames
    const ppdRes = await call('POST', '/api/finance/cash-payments', {
      customerId: cust.id, items: [{ scheduleId: rentalSchedules[0].id, amount: 1000 }],
      directAmount: 1300, paymentDate: today, note: 'Úhrada s přeplatkem',
    });
    assert.equal(ppdRes.statusCode, 201, ppdRes.body);
    const ppd = ppdRes.json().data;
    assert.equal(ppd.receiptSnapshot.date, today);
    assert.equal(ppd.receiptSnapshot.purpose, 'Úhrada s přeplatkem');
    assert.equal(ppd.receiptSnapshot.initialCreditAmount, 300);

    const txAsRentalOnly = (await call('GET', '/api/finance/transactions', undefined, rentalOnlyCookie)).json().data as Array<{ id: string; receivedByUsername: string | null; cancelledByUsername: string | null }>;
    const rowRentalOnly = txAsRentalOnly.find(r => r.id === ppd.id)!;
    assert.equal(rowRentalOnly.receivedByUsername, null);
    assert.equal(rowRentalOnly.cancelledByUsername, null);
    const rowAdmin = (await call('GET', '/api/finance/transactions')).json().data.find((r: { id: string }) => r.id === ppd.id);
    assert.equal(rowAdmin.cancelledByUsername, null);

    // P2-7: PUT /finance/transactions/:id blocks editing cash fields (409) & accepts same amount as string/number
    assert.equal((await call('PUT', `/api/finance/transactions/${ppd.id}`, { amount: 1300, vs: '999' })).statusCode, 409);

    // B-06: billingDayInMonth update recalculates dueDate on open untouched schedules
    const currSch = rentalSchedules.find((s: { period: string }) => s.period === currentMonth)!;
    const patchBilling = await call('PATCH', `/api/rentals/${rental.id}`, { billingDayInMonth: 22 });
    assert.equal(patchBilling.statusCode, 200, patchBilling.body);
    const updatedCurrSch = (await call('GET', '/api/finance/schedules')).json().data.find((s: { id: string }) => s.id === currSch.id);
    assert.equal(updatedCurrSch.dueDate, `${currentMonth}-22`);

    // B-06 + B-07: Repricing to 0 sets status='paid' and counts in waivedCount; beyond horizon adjustment returns 409
    const zeroCust = (await call('POST', '/api/customers', { name: 'Stage12 Zdarma' })).json().data;
    const zeroRent = (await call('POST', '/api/rentals', { customerId: zeroCust.id, monthlyPrice: 500, startDate: `${currentMonth}-01`, firstMonthMode: 'full' })).json().data;
    assert.equal((await call('PATCH', `/api/rentals/${zeroRent.rental.id}`, { monthlyPrice: 0 })).statusCode, 200);
    const zeroSch = (await call('GET', '/api/finance/schedules')).json().data.find((s: { rentalId: string }) => s.rentalId === zeroRent.rental.id);
    assert.equal(zeroSch.status, 'paid');
    const summary = (await call('GET', `/api/finance/period-summary/${currentMonth}`)).json().data;
    assert.ok((summary.waivedCount ?? 0) >= 1);

    const futureSchId = randomUUID();
    await db.insert(paymentSchedules).values({
      rentalId: rental.id, customerId: cust.id, id: futureSchId,
      period: nextMonth, periodMonth: Number(nextMonth.slice(5)), periodYear: Number(nextMonth.slice(0, 4)),
      periodStartDate: `${nextMonth}-01`, periodEndDate: `${nextMonth}-28`, dueDate: `${nextMonth}-15`,
      scheduledAmount: '500.00', paidAmount: '0.00', remainingAmount: '500.00', status: 'unpaid',
    });
    assert.equal((await call('POST', `/api/finance/schedules/${futureSchId}/adjustments`, {
      kind: 'discount', amount: 100, expectedRemainingAmount: 500, reason: 'Budoucí',
    })).statusCode, 409);

    // B-08: import-schedule rejects archived customer, future horizon, paid w/ 0 paid; ensure-period marks overdue
    assert.equal((await call('POST', '/billing/import-schedule'.replace('/billing', '/api/billing'), {
      rentalId: rental.id, customerId: cust.id, period: prevMonth,
      periodStartDate: `${prevMonth}-01`, periodEndDate: `${prevMonth}-28`, dueDate: `${prevMonth}-15`,
      scheduledAmount: 1000, paidAmount: 0, remainingAmount: 1000, status: 'paid',
    })).statusCode, 409);
    const secondRent = (await call('POST', '/api/rentals', { customerId: cust.id, monthlyPrice: 400, startDate: prevDate, firstMonthMode: 'full' })).json().data;
    const secondPrevSch = secondRent.schedules[0];
    await db.update(paymentSchedules).set({ status: 'unpaid' }).where(eq(paymentSchedules.id, secondPrevSch.id));
    await call('POST', '/api/billing/ensure-period', { period: currentMonth });
    const ensuredPrev = (await call('GET', '/api/finance/schedules')).json().data.find((s: { id: string }) => s.id === secondPrevSch.id);
    assert.equal(ensuredPrev.status, 'overdue');

    // A-05 + A-08 + B-05: cross-customer blocked; unassigned clears orphan customerId; partial credit payment allows pairing remainder
    const bankTx = (await call('POST', '/api/finance/transactions', {
      date: today, amount: 1000, paymentType: 'bank', status: 'unassigned', customerId: cust.id,
    })).json().data;
    const listedTx = (await call('GET', '/api/finance/transactions')).json().data.find((t: { id: string }) => t.id === bankTx.id);
    assert.equal(listedTx.customerId, null, 'A-08: unassigned tx must suppress orphan customerId');

    // Non-admin via /allocations uses appendOnly -> cross-customer fails 403; cannot deposit into credit
    const otherCust = (await call('POST', '/api/customers', { name: 'Stage12 Jiný' })).json().data;
    const otherRent = (await call('POST', '/api/rentals', { customerId: otherCust.id, monthlyPrice: 500, startDate: `${currentMonth}-01`, firstMonthMode: 'full' })).json().data;
    assert.equal((await call('POST', '/api/finance/allocations', [
      { bankTransactionId: bankTx.id, paymentScheduleId: currSch.id, amount: 200 },
      { bankTransactionId: bankTx.id, paymentScheduleId: otherRent.schedules[0].id, amount: 100 },
    ], namelessCookie)).statusCode, 403);
    // Single bank tx split across 2 customers even by admin -> 409
    assert.equal((await call('POST', '/api/finance/payments/' + bankTx.id + '/pair', {
      allocations: [
        { scheduleId: currSch.id, amount: 300 },
        { scheduleId: otherRent.schedules[0].id, amount: 200 },
      ],
    })).statusCode, 409);

    // Pair 600 of bankTx to currSch, then simulate 200 settlement credit -> 200 remains free!
    assert.equal((await call('POST', `/api/finance/payments/${bankTx.id}/pair`, {
      allocations: [{ scheduleId: currSch.id, amount: 600 }],
    })).statusCode, 200);
    await db.execute(sql`INSERT INTO customer_credit_ledger(customer_id, payment_id, amount, entry_type, note)
      VALUES (${cust.id}, ${bankTx.id}, '200.00', 'overpayment', 'Částečný kredit')`);
    // Trying to allocate 300 > 200 free fails (409), allocating 200 succeeds!
    assert.equal((await call('POST', `/api/finance/payments/${bankTx.id}/pair`, {
      customerId: cust.id, allocations: [{ scheduleId: secondPrevSch.id, amount: 300 }],
    }, namelessCookie)).statusCode, 409);
    assert.equal((await call('POST', `/api/finance/payments/${bankTx.id}/pair`, {
      customerId: cust.id, allocations: [{ scheduleId: secondPrevSch.id, amount: 200 }],
    }, namelessCookie)).statusCode, 200);

    // Unpairing unassigned tx -> 409 (B-04)
    const emptyTx = (await call('POST', '/api/finance/transactions', { date: today, amount: 100, paymentType: 'bank', status: 'unassigned' })).json().data;
    assert.equal((await call('POST', `/api/finance/payments/${emptyTx.id}/unpair`, { note: 'Nic' })).statusCode, 409);

    // B-02: returnRental with conflicting replay -> 409; identical replay -> 200; cancelledAt cleared
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today, settlementMode: 'end_of_month', paymentMethod: 'cash' })).statusCode, 200);
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today, settlementMode: 'end_of_month' })).statusCode, 200);
    assert.equal((await call('PATCH', `/api/rentals/${rental.id}/return`, { returnedAt: today, settlementMode: 'prorated' })).statusCode, 409);

    // B-09: bank/commit future date 400 & empty VS uses 'podle protiúčtu'
    assert.equal((await call('POST', '/api/bank/commit', [{ date: futureDate, amount: 500, counterAccount: '987654/0100', vs: '', status: 'UNMATCHED', customerId: null }])).statusCode, 400);
    const todayDdmmyy = `${today.slice(8, 10)}${today.slice(5, 7)}${today.slice(2, 4)}`;
    const byAcc = await call('POST', '/api/bank/commit', [{
      date: today, amount: 250, counterAccount: '987654/0100', vs: '', status: 'MATCHED', customerId: cust.id,
      rawLine: aboRecord075({ dateDdmmyy: todayDdmmyy, hellers: '000000025000', vs: '', counterAccount: '987654', bankCode: '0100' }),
    }]);
    assert.equal(byAcc.statusCode, 200, byAcc.body);
    const accTxId = byAcc.json().data.results[0].transactionId;
    const accTx = (await call('GET', '/api/finance/transactions')).json().data.find((t: { id: string }) => t.id === accTxId);
    assert.match(accTx.pairingReason || '', /protiúčtu/);
    assert.doesNotMatch(accTx.pairingReason || '', /podle VS\s*;/);

    // Restore check with active rental -> 'active' (B-03)
    const archActCust = (await call('POST', '/api/customers', { name: 'Stage12 Restore Act' })).json().data;
    const actRental = (await call('POST', '/api/rentals', { customerId: archActCust.id, monthlyPrice: 300, startDate: `${currentMonth}-01`, firstMonthMode: 'free' })).json().data;
    // Simulate legacy archived flag with an active rental directly in DB for restore status check:
    await db.execute(sql`UPDATE customers SET is_archived = true WHERE id = ${archActCust.id}`);
    const restoredAct = await call('PATCH', `/api/customers/${archActCust.id}/restore`, {});
    assert.equal(restoredAct.statusCode, 200);
    assert.equal(restoredAct.json().data.status, 'active');
    assert.equal(restoredAct.json().data.activeDevicesCount, 1);
    assert.ok(actRental.rental.id);
  } finally {
    await app.close();
    await closeDatabase();
  }
});
