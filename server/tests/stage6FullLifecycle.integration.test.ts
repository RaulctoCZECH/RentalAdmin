import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hash } from '@node-rs/argon2';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { todayInPrague } from '../src/shared/dates.js';
import { fixtureSession } from './authFixture.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

const VALID_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const VALID_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64',
);

function buildGpcLine(opts: { dateDdmmyy: string; hellers: string; vs: string; counterAccount: string; bankCode: string; name?: string }): string {
  const rec = new Array(128).fill(' ');
  const write = (start: number, text: string) => {
    for (let i = 0; i < text.length && start + i < 128; i += 1) rec[start + i] = text[i];
  };
  write(0, '075');
  write(19, opts.counterAccount.padStart(16, '0'));
  write(48, opts.hellers.padStart(12, '0'));
  write(60, '2');
  write(61, opts.vs.padStart(10, '0'));
  write(71, `00${opts.bankCode}0000`);
  write(91, opts.dateDdmmyy);
  if (opts.name) write(97, opts.name.slice(0, 20));
  return rec.join('');
}

test(
  'Stage 6 full lifecycle: rental -> schedule -> cash & GPC -> pairing -> credit/VPD -> PPD/rename -> storno -> termination -> audit, roles & per-file docs',
  { skip: !enabled },
  async () => {
    assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
    const sourceUrl = process.env.DATABASE_URL!;
    const database = postgres(sourceUrl, { max: 1, onnotice: () => {} });
    const databaseName = 'audit_stage6_' + randomUUID().replace(/-/g, '');
    const targetUrl = new URL(sourceUrl);
    targetUrl.pathname = '/' + databaseName;
    const attachmentsDir = await mkdtemp(path.join(tmpdir(), 'audit-stage6-docs-'));
    await database`CREATE DATABASE ${database(databaseName)}`;

    const prevDbUrl = process.env.DATABASE_URL;
    const prevAttachments = process.env.ATTACHMENTS_DIR;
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
      const adminCookie = await fixtureSession(app);

      const call = (
        method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url: string,
        payload?: unknown,
        cookie = adminCookie,
        key = randomUUID(),
      ) =>
        app.inject({
          method,
          url,
          payload: payload as object,
          cookies: { sessionId: cookie },
          headers: method === 'GET' ? undefined : { 'idempotency-key': key },
        });

      const today = todayInPrague();
      const currentMonth = today.slice(0, 7);
      const prevDate = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15))
        .toISOString()
        .slice(0, 10);
      const prevMonth = prevDate.slice(0, 7);
      const todayDdmmyy = `${today.slice(8, 10)}${today.slice(5, 7)}${today.slice(2, 4)}`;

      // Set organization identity without exposing FO- customer IDs
      const settingsRes = await call('PUT', '/api/settings', {
        companyName: 'Stage6 Pronájmy s.r.o.',
        ico: '12345678',
        address: 'Auditní 6, Praha',
        defaultDueDays: 14,
      });
      assert.equal(settingsRes.statusCode, 200, settingsRes.body);

      // 1. Create roles & users (built-in User, custReadOnly without rentals.read, gpcPreviewOnly)
      const [custOnlyRole] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
        VALUES (${'Stage6 Docs CustOnly ' + randomUUID().slice(0, 8)}, ARRAY['customers.read'])
        RETURNING id`);
      const [gpcPreviewRole] = await db.execute(sql`INSERT INTO access_roles(name, permissions)
        VALUES (${'Stage6 GPC Preview ' + randomUUID().slice(0, 8)}, ARRAY['payments.read', 'gpc.preview'])
        RETURNING id`);

      const makeUser = async (name: string, roleId: string) => {
        const [row] = await db.insert(users).values({
          email: `${randomUUID()}@audit.invalid`,
          fullName: name,
          role: 'cashier',
          accessRoleId: roleId,
          passwordHash: await hash('Stage6Password123!'),
          credentialsVerifiedAt: new Date(),
        }).returning();
        return createSession(app, row.id);
      };

      const userCookie = await makeUser('Běžný Uživatel', 'user');
      const custOnlyCookie = await makeUser('Čtenář Dokumentů', String(custOnlyRole.id));
      const gpcPreviewCookie = await makeUser('Náhled GPC', String(gpcPreviewRole.id));

      // Built-in Uživatel cannot read backup status, access directory, or audit log
      assert.equal((await call('GET', '/api/settings/backup-status', undefined, userCookie)).statusCode, 403);
      assert.equal((await call('GET', '/api/access', undefined, userCookie)).statusCode, 403);
      assert.equal((await call('GET', '/api/access/audit', undefined, userCookie)).statusCode, 403);

      // 2. Physical person customer (FO-... internal IČO generated automatically) + equipment + rental
      const vs = `660${String(Date.now()).slice(-6)}`;
      const custRes = await call('POST', '/api/customers', {
        firstName: 'Tereza',
        lastName: 'Kovářová',
        variableSymbol: vs,
        bankAccount: '222333444/0800',
        address: 'Lipová 10, Brno',
      });
      assert.equal(custRes.statusCode, 201, custRes.body);
      const customer = custRes.json().data as { id: string; name: string; ico: string; status: string };
      assert.equal(customer.name, 'Tereza Kovářová');
      assert.match(customer.ico, /^FO-/);
      assert.equal(customer.status, 'inactive');

      const eqRes = await call('POST', '/api/equipment', {
        name: 'Stage6 Tiskárna Původní',
        type: 'Tiskárna',
        monthlyPrice: 1200,
      });
      assert.equal(eqRes.statusCode, 201, eqRes.body);
      const device = eqRes.json().data as { id: string; internalCode: string };

      const rentalRes = await call('POST', '/api/rentals', {
        customerId: customer.id,
        equipmentId: device.id,
        startDate: `${prevMonth}-01`,
        monthlyPrice: 1200,
        firstMonthMode: 'full',
        billingDayInMonth: 15,
      });
      assert.equal(rentalRes.statusCode, 201, rentalRes.body);
      const rentalData = rentalRes.json().data as {
        rental: { id: string };
        schedules: Array<{ id: string; period: string }>;
      };
      const prevSch = rentalData.schedules.find(s => s.period === prevMonth)!;
      const currSch = rentalData.schedules.find(s => s.period === currentMonth)!;
      assert.ok(prevSch && currSch);

      // 3. Per-file document access across both backends (DB data: + FS /uploads/) + external URL
      const dbDoc = (await call('POST', '/api/documents', {
        customerId: customer.id,
        fileName: 'klient_db.png',
        mimeType: 'image/png',
        fileSizeBytes: VALID_PNG_BYTES.length,
        fileUrl: `data:image/png;base64,${VALID_PNG_BYTES.toString('base64')}`,
        documentType: 'other',
        storage: 'database',
      })).json().data as { id: string };

      const fsCustDoc = (await call('POST', '/api/documents', {
        customerId: customer.id,
        fileName: 'klient_fs.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: VALID_PDF_BYTES.length,
        fileUrl: `data:application/pdf;base64,${VALID_PDF_BYTES.toString('base64')}`,
        documentType: 'contract',
        storage: 'filesystem',
      })).json().data as { id: string };

      const fsRentalDoc = (await call('POST', '/api/documents', {
        customerId: customer.id,
        rentalId: rentalData.rental.id,
        fileName: 'protokol_najem.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: VALID_PDF_BYTES.length,
        fileUrl: `data:application/pdf;base64,${VALID_PDF_BYTES.toString('base64')}`,
        documentType: 'handover_protocol',
        storage: 'filesystem',
      })).json().data as { id: string };

      const extDoc = (await call('POST', '/api/documents', {
        customerId: customer.id,
        fileName: 'navod_externi.pdf',
        mimeType: 'application/pdf',
        fileUrl: 'https://example.invalid/navod.pdf',
        documentType: 'other',
      })).json().data as { id: string };

      const custOnlyList = (await call('GET', `/api/documents/by-customer/${customer.id}`, undefined, custOnlyCookie))
        .json()
        .data as Array<{ id: string }>;
      assert.ok(custOnlyList.some(d => d.id === dbDoc.id));
      assert.ok(custOnlyList.some(d => d.id === fsCustDoc.id));
      assert.ok(custOnlyList.some(d => d.id === extDoc.id));
      assert.equal(custOnlyList.some(d => d.id === fsRentalDoc.id), false, 'customers.read only must hide rental-bound doc');

      const dbBytesRes = await call('GET', `/api/documents/${dbDoc.id}/content`, undefined, custOnlyCookie);
      assert.equal(dbBytesRes.statusCode, 200);
      assert.deepEqual(dbBytesRes.rawPayload, VALID_PNG_BYTES);

      const fsBytesRes = await call('GET', `/api/documents/${fsCustDoc.id}/content`, undefined, custOnlyCookie);
      assert.equal(fsBytesRes.statusCode, 200);
      assert.deepEqual(fsBytesRes.rawPayload, VALID_PDF_BYTES);

      assert.equal((await call('GET', `/api/documents/${fsRentalDoc.id}/content`, undefined, custOnlyCookie)).statusCode, 404);
      assert.equal((await call('GET', '/api/rentals', undefined, custOnlyCookie)).statusCode, 403);
      assert.equal((await call('GET', '/api/equipment', undefined, custOnlyCookie)).statusCode, 403);

      // 4. Cash payment #1 (600 Kč) + Storno (restores 1200 Kč balance)
      const ppd1Res = await call('POST', '/api/finance/cash-payments', {
        customerId: customer.id,
        items: [{ scheduleId: prevSch.id, amount: 600 }],
        paymentDate: today,
        note: 'Částečná hotovost ke stornu',
      });
      assert.equal(ppd1Res.statusCode, 201, ppd1Res.body);
      const ppd1 = ppd1Res.json().data as { id: string; receiptNumber: string };

      const cancelRes = await call('POST', `/api/finance/payments/${ppd1.id}/cancel`, {
        note: 'Storno v celém životním cyklu',
      });
      assert.equal(cancelRes.statusCode, 200, cancelRes.body);
      const schAfterCancel = (await call('GET', '/api/finance/schedules'))
        .json()
        .data.find((s: { id: string }) => s.id === prevSch.id);
      assert.equal(schAfterCancel.remainingAmount, '1200.00');

      // 5. Cash payment #2 (1500 Kč -> 1200 Kč schedule + 300 Kč credit) + Idempotency replay
      const cashKey = randomUUID();
      const cashPayload = {
        customerId: customer.id,
        items: [{ scheduleId: prevSch.id, amount: 1200 }],
        directAmount: 1500,
        paymentDate: today,
        note: 'Úhrada staršího měsíce s přeplatkem',
      };
      const ppd2Res = await call('POST', '/api/finance/cash-payments', cashPayload, adminCookie, cashKey);
      assert.equal(ppd2Res.statusCode, 201, ppd2Res.body);
      const replayPpd2 = await call('POST', '/api/finance/cash-payments', cashPayload, adminCookie, cashKey);
      assert.equal(replayPpd2.statusCode, 201);
      assert.equal(replayPpd2.headers['idempotency-replayed'], 'true');
      assert.deepEqual(replayPpd2.json(), ppd2Res.json());
      const ppd2 = ppd2Res.json().data as {
        id: string;
        receiptNumber: string;
        receiptSnapshot: { payerName: string; payerIc?: string | null; items: Array<{ deviceName: string }> };
      };
      assert.equal(ppd2.receiptSnapshot.payerIc ?? null, null, 'Internal FO- ICO must not appear on PPD');
      assert.equal(JSON.stringify(ppd2.receiptSnapshot).includes('FO-'), false);
      assert.equal(ppd2.receiptSnapshot.payerName, 'Tereza Kovářová');
      assert.equal(ppd2.receiptSnapshot.items[0]?.deviceName, 'Stage6 Tiskárna Původní');

      // 6. Invalid GPC exact Czech error without bank instructions + Preview-only role RBAC + Valid GPC commit + Pair with overpayment
      const invalidGpc = await call('POST', '/api/bank/parse?summary=true', { content: 'NOT-A-GPC-FILE' });
      assert.equal(invalidGpc.statusCode, 400);
      assert.equal(invalidGpc.json().error.message, 'Soubor nemá platný formát bankovního výpisu GPC.');
      assert.equal(/internetové bankovnictví|fio|exportuj|stáhněte/i.test(invalidGpc.json().error.message), false);

      const gpcMatchedContent = [
        '0740000000000000000',
        buildGpcLine({
          dateDdmmyy: todayDdmmyy,
          hellers: '000000160000', // 1600 Kč
          vs,
          counterAccount: '222333444',
          bankCode: '0800',
          name: 'Kovarova Tereza',
        }),
      ].join('\n');

      // Preview-only user sees redacted customerId and cannot commit (403); admin sees match
      const previewOnlyRes = await call('POST', '/api/bank/parse?summary=true', { content: gpcMatchedContent }, gpcPreviewCookie);
      assert.equal(previewOnlyRes.statusCode, 200, previewOnlyRes.body);
      assert.equal(previewOnlyRes.json().data.payments[0].customerId, null);
      assert.equal((await call('POST', '/api/bank/commit', previewOnlyRes.json().data.payments, gpcPreviewCookie)).statusCode, 403);

      const previewMatchedAdmin = await call('POST', '/api/bank/parse?summary=true', { content: gpcMatchedContent });
      assert.equal(previewMatchedAdmin.statusCode, 200);
      assert.equal(previewMatchedAdmin.json().data.payments[0].customerId, customer.id);

      // Unmatched GPC payment commits as unassigned so manual pairing + overpayment to credit is tested
      const gpcManualContent = [
        '0740000000000000000',
        buildGpcLine({
          dateDdmmyy: todayDdmmyy,
          hellers: '000000160000', // 1600 Kč
          vs: '999777666',
          counterAccount: '999888777',
          bankCode: '0300',
          name: 'Neznamy Odesilatel',
        }),
      ].join('\n');
      const previewManualAdmin = await call('POST', '/api/bank/parse?summary=true', { content: gpcManualContent });
      assert.equal(previewManualAdmin.statusCode, 200);
      const previewRows = previewManualAdmin.json().data.payments;
      assert.equal(previewRows[0].customerId ?? null, null);
      const commitRes = await call('POST', '/api/bank/commit', previewRows);
      assert.equal(commitRes.statusCode, 200, commitRes.body);
      const gpcTxId = commitRes.json().data.results[0].transactionId as string;

      // Manual pair 1600 Kč GPC to currSch (1200 Kč) -> 400 Kč overpayment into credit (total credit 300 + 400 = 700 Kč)
      const pairRes = await call('POST', `/api/finance/payments/${gpcTxId}/pair`, {
        customerId: customer.id,
        allocations: [{ scheduleId: currSch.id, amount: 1200 }],
        note: 'Spárování GPC s přeplatkem',
      });
      assert.equal(pairRes.statusCode, 200, pairRes.body);

      const custBeforeRefund = (await call('GET', `/api/customers/${customer.id}`)).json().data;
      assert.equal(custBeforeRefund.creditBalance, '700.00');

      // 7. VPD refund 250 Kč
      const refundRes = await call('POST', `/api/customers/${customer.id}/credit/refund`, {
        amount: 250,
        paymentMethod: 'cash',
        note: 'Částečná vratka VPD',
      });
      assert.equal(refundRes.statusCode, 200, refundRes.body);
      assert.equal(refundRes.json().data.creditBalance, '450.00');
      const vpdReceipt = refundRes.json().data.ledgerEntry.receiptNumber as string;
      assert.match(vpdReceipt, /^VPD-/);
      assert.equal(refundRes.json().data.ledgerEntry.receiptSnapshot?.payerIc ?? null, null);
      assert.equal(refundRes.json().data.ledgerEntry.receiptSnapshot?.payerName, 'Tereza Kovářová');

      // 8. Rename device and customer AFTER PPD/VPD, then verify historical PPD snapshot remains frozen
      assert.equal((await call('PUT', `/api/equipment/${device.id}`, { name: 'Stage6 Tiskárna Nová' })).statusCode, 200);
      assert.equal((await call('PUT', `/api/customers/${customer.id}`, { lastName: 'Novotná' })).statusCode, 200);
      const historicalPpd = (await call('GET', '/api/finance/transactions'))
        .json()
        .data.find((t: { id: string }) => t.id === ppd2.id);
      assert.equal(historicalPpd.receiptSnapshot.payerName, 'Tereza Kovářová');
      assert.equal(historicalPpd.receiptSnapshot.payerIc ?? null, null);
      assert.equal(JSON.stringify(historicalPpd.receiptSnapshot).includes('FO-'), false);
      assert.equal(historicalPpd.receiptSnapshot.items[0].deviceName, 'Stage6 Tiskárna Původní');

      // 9. Termination: stale expectedSettlement -> 409 (no change), valid settlement -> 200
      const staleReturn = await call('PATCH', `/api/rentals/${rentalData.rental.id}/return`, {
        returnedAt: today,
        settlementMode: 'end_of_month',
        expectedSettlement: { scheduled: 99999, remaining: 99999 },
      });
      assert.equal(staleReturn.statusCode, 409);

      const validReturn = await call('PATCH', `/api/rentals/${rentalData.rental.id}/return`, {
        returnedAt: today,
        settlementMode: 'end_of_month',
        note: 'Řádné ukončení v životním cyklu',
      });
      assert.equal(validReturn.statusCode, 200, validReturn.body);
      assert.equal((await call('GET', `/api/equipment/${device.id}`)).json().data.status, 'available');
      assert.equal((await call('GET', `/api/customers/${customer.id}`)).json().data.status, 'inactive');

      // 10. Standalone sale of returned device -> 200, then PUT -> 409
      const sellRes = await call('PATCH', `/api/equipment/${device.id}/sell`, {
        soldToCustomerId: customer.id,
        salePrice: 5500,
        soldAt: today,
        paymentMethod: 'cash',
      });
      assert.equal(sellRes.statusCode, 200, sellRes.body);
      assert.equal((await call('PUT', `/api/equipment/${device.id}`, { name: 'Nepovolená úprava' })).statusCode, 409);

      // 11. Audit trail check: lifecycle operations traced, zero UUIDs/table names, target lookup works
      const auditRes = await call('GET', '/api/access/audit?limit=40');
      assert.equal(auditRes.statusCode, 200, auditRes.body);
      const auditItems = auditRes.json().data.items as Array<{
        eventNumber: number;
        title: string;
        summary: string;
        targetLabel: string | null;
        subjectParts: Array<{ targetKind?: string }>;
      }>;
      const serializedAudit = JSON.stringify(auditItems);
      assert.equal(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(serializedAudit),
        false,
        'Audit feed must not expose raw UUIDs',
      );
      assert.equal(
        /\b(bank_transactions|payment_schedules|customer_credit_ledger|audit_events)\b/.test(serializedAudit),
        false,
        'Audit feed must not expose raw DB table names',
      );
      assert.ok(auditItems.some(ev => /GPC/i.test(ev.title)));

      const customerEvent = auditItems.find(ev => ev.subjectParts.some(p => p.targetKind === 'customer'));
      assert.ok(customerEvent);
      assert.equal((await call('GET', `/api/access/audit/${customerEvent.eventNumber}/target?kind=customer`)).statusCode, 200);
      assert.equal(
        (await call('GET', `/api/access/audit/${customerEvent.eventNumber}/target?kind=customer`, undefined, userCookie)).statusCode,
        403,
      );
    } finally {
      process.env.DATABASE_URL = prevDbUrl;
      process.env.ATTACHMENTS_DIR = prevAttachments;
      await app.close().catch(() => {});
      await closeDatabase().catch(() => {});
      await database`DROP DATABASE IF EXISTS ${database(databaseName)} WITH (FORCE)`.catch(() => {});
      await database.end().catch(() => {});
      await rm(attachmentsDir, { recursive: true, force: true }).catch(() => {});
    }
  },
);
