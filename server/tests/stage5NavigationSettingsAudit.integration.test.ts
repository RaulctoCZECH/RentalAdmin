import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { hash } from '@node-rs/argon2';
import { sql } from 'drizzle-orm';
import { generate } from 'otplib';
import postgres from 'postgres';
import { todayInPrague } from '../src/shared/dates.js';
import type { Permission } from '../src/shared/access.js';
import { getDefaultRoute } from '../../src/utils/navigation.js';
import { listReturnPath } from '../../src/utils/listNavigation.js';
import { fixtureSession } from './authFixture.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

test('Stage 5 navigation helpers: getDefaultRoute priority & listReturnPath origin safety', () => {
  const canFrom = (perms: readonly Permission[]) => (p: Permission) => perms.includes(p);

  assert.equal(getDefaultRoute(canFrom(['overview', 'devices.read'])), '/dashboard');
  assert.equal(getDefaultRoute(canFrom(['schedules.read', 'devices.read'])), '/dashboard/schedules');
  assert.equal(getDefaultRoute(canFrom(['devices.read'])), '/devices');
  assert.equal(getDefaultRoute(canFrom(['customers.read'])), '/customers');
  assert.equal(getDefaultRoute(canFrom(['payments.read'])), '/payments');
  assert.equal(getDefaultRoute(canFrom(['gpc.preview'])), '/import');
  assert.equal(getDefaultRoute(canFrom([])), '/settings');

  assert.equal(listReturnPath({ returnTo: '/customers?tab=debtors' }, '/customers'), '/customers?tab=debtors');
  assert.equal(listReturnPath({ recordOrigin: '/devices?status=rented' }, '/devices'), '/devices?status=rented');
  assert.equal(
    listReturnPath({ returnTo: '/customers?tab=debtors', recordOrigin: '/customers?tab=all' }, '/customers'),
    '/customers?tab=debtors',
  );
  assert.equal(listReturnPath({ returnTo: '/dashboard/schedules' }, '/customers'), '/customers');
  assert.equal(listReturnPath({ returnTo: 'https://evil.invalid/customers' }, '/customers'), '/customers');
  assert.equal(listReturnPath({ returnTo: '//evil.invalid/devices' }, '/devices'), '/devices');
  assert.equal(listReturnPath(null, '/devices'), '/devices');
});

test(
  'Stage 5 DB & API: role deletion, operational settings, audit tx pagination/chunks/permissions & 2FA disable code',
  { skip: !enabled },
  async () => {
    assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
    const sourceUrl = process.env.DATABASE_URL!;
    const database = postgres(sourceUrl, { max: 1, onnotice: () => {} });
    const databaseName = 'audit_stage5_' + randomUUID().replace(/-/g, '');
    const targetUrl = new URL(sourceUrl);
    targetUrl.pathname = '/' + databaseName;
    const attachmentsDir = await mkdtemp(path.join(tmpdir(), 'audit-stage5-'));
    await database`CREATE DATABASE ${database(databaseName)}`;

    const prevDbUrl = process.env.DATABASE_URL;
    const prevAttachments = process.env.ATTACHMENTS_DIR;
    process.env.DATABASE_URL = targetUrl.href;
    process.env.ATTACHMENTS_DIR = attachmentsDir;

    const { buildApp } = await import('../src/index.js');
    const { db, closeDatabase } = await import('../src/db/index.js');
    const { auditEvents, users } = await import('../src/db/schema.js');
    const { createSession } = await import('../src/services/session.service.js');
    const { listReadableAuditEvents, resolveAuditEventTarget } = await import('../src/services/auditPresentation.service.js');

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
      await db.execute(sql`UPDATE users SET credentials_verified_at = now() WHERE role = 'admin' AND credentials_verified_at IS NULL`);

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

      const [operatorUser] = await db.insert(users).values({
        email: `op-${randomUUID()}@audit.invalid`,
        fullName: 'Audit Operátor',
        passwordHash: await hash('AuditPassword123!'),
        role: 'cashier',
        accessRoleId: 'user',
        credentialsVerifiedAt: new Date(),
      }).returning();
      const operatorCookie = await createSession(app, operatorUser.id);

      // 1. Operational settings vs admin-only settings + no-op PUT /api/settings audit guard
      const opGet = await call('GET', '/api/settings/operational', undefined, operatorCookie);
      assert.equal(opGet.statusCode, 200, opGet.body);
      assert.deepEqual(Object.keys(opGet.json().data).sort(), ['autoPairByName', 'defaultDueDays']);
      assert.equal((await call('GET', '/api/settings', undefined, operatorCookie)).statusCode, 403);
      assert.equal((await call('PUT', '/api/settings', { companyName: 'Blocked' }, operatorCookie)).statusCode, 403);

      const settingsPayload = {
        companyName: 'Stage5 Firma s.r.o.',
        defaultDueDays: 14,
        autoPairByName: false,
      };
      const firstSave = await call('PUT', '/api/settings', settingsPayload);
      assert.equal(firstSave.statusCode, 200, firstSave.body);
      const countBeforeNoOp = Number(
        (await db.execute(sql`SELECT count(*) AS cnt FROM audit_events WHERE table_name = 'app_settings'`))[0].cnt,
      );
      const secondSave = await call('PUT', '/api/settings', settingsPayload);
      assert.equal(secondSave.statusCode, 200, secondSave.body);
      const countAfterNoOp = Number(
        (await db.execute(sql`SELECT count(*) AS cnt FROM audit_events WHERE table_name = 'app_settings'`))[0].cnt,
      );
      assert.equal(countAfterNoOp, countBeforeNoOp, 'Unchanged PUT /api/settings must not emit a blank audit event');

      // 2. Role lifecycle: ROLE_NEW target, delete role used by deactivated account, activate cleanly
      const customRoleRes = await call('POST', '/api/access/roles', {
        name: 'AuditRole_' + randomUUID().slice(0, 6),
        permissions: ['customers.read', 'devices.read'],
      });
      assert.equal(customRoleRes.statusCode, 201, customRoleRes.body);
      const customRole = customRoleRes.json().data as { id: string; name: string };

      const auditAfterRoleNew = await call('GET', '/api/access/audit?category=accounts&limit=20');
      assert.equal(auditAfterRoleNew.statusCode, 200);
      const roleNewEvent = (auditAfterRoleNew.json().data.items as Array<{
        eventNumber: number;
        title: string;
        subjectParts: Array<{ label: string; targetKind?: string }>;
      }>).find(ev => ev.title.includes(customRole.name));
      assert.ok(roleNewEvent, 'ROLE_NEW event should be visible in accounts category');
      assert.equal(roleNewEvent.subjectParts[0]?.targetKind, 'accounts');
      const roleNewTargetRes = await call('GET', `/api/access/audit/${roleNewEvent.eventNumber}/target?kind=accounts`);
      assert.equal(roleNewTargetRes.statusCode, 200, roleNewTargetRes.body);
      assert.deepEqual(roleNewTargetRes.json().data, { kind: 'accounts' });

      const accCreateRes = await call('POST', '/api/access/accounts', {
        fullName: 'Deaktivovaný Uživatel',
        email: `deact-${randomUUID()}@audit.invalid`,
        roleId: customRole.id,
      });
      assert.equal(accCreateRes.statusCode, 201, accCreateRes.body);
      const createdAccountId = accCreateRes.json().data.account.id as string;

      // Active account blocks role deletion with 409
      assert.equal((await call('DELETE', `/api/access/roles/${customRole.id}`)).statusCode, 409);

      const deactivateRes = await call('PATCH', `/api/access/accounts/${createdAccountId}`, { deactivate: true });
      assert.equal(deactivateRes.statusCode, 200, deactivateRes.body);

      const deleteRoleRes = await call('DELETE', `/api/access/roles/${customRole.id}`);
      assert.equal(deleteRoleRes.statusCode, 200, deleteRoleRes.body);

      const directoryAfterDelete = await call('GET', '/api/access');
      assert.equal(directoryAfterDelete.statusCode, 200);
      const retiredHolder = (directoryAfterDelete.json().data.accounts as Array<{
        id: string;
        roleId: string | null;
        state: string;
        isHistoricalCashier: boolean;
      }>).find(a => a.id === createdAccountId);
      assert.ok(retiredHolder);
      assert.equal(retiredHolder.state, 'inactive');
      assert.equal(retiredHolder.roleId, 'user');
      assert.equal(retiredHolder.isHistoricalCashier, false);

      const activateRes = await call('POST', `/api/access/accounts/${createdAccountId}/activate`, { roleId: 'user' });
      assert.equal(activateRes.statusCode, 200, activateRes.body);

      // Retired role ROLE_NEW must now drop its dead targetKind and /target returns 404
      const auditAfterRoleDelete = await call('GET', '/api/access/audit?category=accounts&limit=25');
      const retiredRoleNewEvent = (auditAfterRoleDelete.json().data.items as Array<{
        eventNumber: number;
        title: string;
        subjectParts: Array<{ label: string; targetKind?: string }>;
      }>).find(ev => ev.title.includes(customRole.name) && ev.title.startsWith('Vytvořena role'));
      assert.ok(retiredRoleNewEvent);
      assert.equal(retiredRoleNewEvent.subjectParts.some(p => Boolean(p.targetKind)), false);
      assert.equal(
        (await call('GET', `/api/access/audit/${retiredRoleNewEvent.eventNumber}/target?kind=accounts`)).statusCode,
        404,
      );

      // 3. Batch 4-account role update in one tx_id paged cleanly with limit=2 (no skips, no duplicates)
      const batchRoleRes = await call('POST', '/api/access/roles', {
        name: 'BatchTarget_' + randomUUID().slice(0, 6),
        permissions: ['customers.read'],
      });
      assert.equal(batchRoleRes.statusCode, 201);
      const batchRoleId = batchRoleRes.json().data.id as string;
      const batchAccountIds: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        const res = await call('POST', '/api/access/accounts', {
          fullName: `Batch Member ${i + 1}`,
          email: `batch-${i}-${randomUUID()}@audit.invalid`,
          roleId: 'user',
        });
        assert.equal(res.statusCode, 201);
        batchAccountIds.push(res.json().data.account.id);
      }

      const batchPatchRes = await call('PATCH', '/api/access/accounts/roles', {
        changes: batchAccountIds.map(accountId => ({ accountId, roleId: batchRoleId, expectedRoleId: 'user' })),
      });
      assert.equal(batchPatchRes.statusCode, 200, batchPatchRes.body);

      const seenBatchNums: number[] = [];
      let batchCursor: number | null = null;
      for (let page = 0; page < 15; page += 1) {
        const qs = new URLSearchParams({ category: 'accounts', limit: '2', q: batchRoleRes.json().data.name });
        if (batchCursor !== null) qs.set('cursor', String(batchCursor));
        const res = await call('GET', `/api/access/audit?${qs.toString()}`);
        assert.equal(res.statusCode, 200);
        const feed = res.json().data as {
          items: Array<{ eventNumber: number; title: string }>;
          nextCursor: number | null;
          hasMore: boolean;
        };
        for (const item of feed.items) {
          if (item.title.startsWith('Změněna role účtu')) {
            seenBatchNums.push(item.eventNumber);
          }
        }
        if (!feed.hasMore) break;
        assert.ok(feed.nextCursor !== null);
        batchCursor = feed.nextCursor;
      }
      assert.equal(seenBatchNums.length, 4, 'All 4 batch ASSIGN events must appear across limit=2 pages');
      assert.equal(new Set(seenBatchNums).size, 4, 'No duplicate events across limit=2 pages');
      for (let i = 1; i < seenBatchNums.length; i += 1) {
        assert.ok(seenBatchNums[i - 1] > seenBatchNums[i], 'Events must be strictly descending by eventNumber');
      }

      // 4. Older matching 'organization' event buried behind >= 650 newer GPC tx rows (same tx_id)
      const uniqueOrgMarker = `BuriedOrg_${randomUUID().slice(0, 8)}`;
      await db.insert(auditEvents).values({
        tableName: 'app_settings',
        operation: 'UPDATE',
        actor: operatorUser.id,
        actorRole: 'admin',
        actorName: 'Admin Stage5',
        actorRoleName: 'Správce',
        txId: randomUUID(),
        oldRow: { id: 1, company_name: 'Old Name' },
        newRow: { id: 1, company_name: uniqueOrgMarker },
      });

      const bigTxId = randomUUID();
      const bigRows: Array<typeof auditEvents.$inferInsert> = [
        {
          tableName: 'access_control',
          operation: 'GPC_COMMIT',
          actor: operatorUser.id,
          actorRole: 'admin',
          actorName: 'Admin Stage5',
          actorRoleName: 'Správce',
          txId: bigTxId,
          oldRow: null,
          newRow: { committed: 650, matched: 650, unmatched: 0, duplicates: 0 },
        },
      ];
      for (let i = 0; i < 650; i += 1) {
        bigRows.push({
          tableName: 'bank_transactions',
          operation: 'INSERT',
          actor: operatorUser.id,
          actorRole: 'admin',
          actorName: 'Admin Stage5',
          actorRoleName: 'Správce',
          txId: bigTxId,
          oldRow: null,
          newRow: {
            id: `GPC-SYN-${i}`,
            amount: '100.00',
            status: 'paired',
            payment_type: 'bank',
            vs: '1000000001',
          },
        });
      }
      await db.insert(auditEvents).values(bigRows);

      // Large 651-row tx collapses into 1 GPC event and never splits across pages
      const paymentsPageRes = await call('GET', '/api/access/audit?category=payments&limit=5');
      assert.equal(paymentsPageRes.statusCode, 200);
      const gpcEvents = (paymentsPageRes.json().data.items as Array<{ title: string }>)
        .filter(ev => ev.title.includes('(650 plateb)'));
      assert.equal(gpcEvents.length, 1, '650-row GPC tx must remain a single consolidated event');

      // Filtering finds the older organization event on Page 1 immediately (behind 651 newer rows)
      const buriedRes = await call(
        'GET',
        `/api/access/audit?category=organization&q=${encodeURIComponent(uniqueOrgMarker)}&limit=25`,
      );
      assert.equal(buriedRes.statusCode, 200);
      const buriedData = buriedRes.json().data as { items: Array<{ summary: string; changes: Array<{ after: string | null }> }> };
      assert.equal(buriedData.items.length, 1, 'Filtered query must surface buried older event on first page');
      assert.ok(
        buriedData.items[0].changes.some(c => c.after === uniqueOrgMarker),
        'Returned organization event must match the buried marker',
      );

      // 5. Legacy (tx_id IS NULL) multi-row payment event target + permission-scoped audit access
      const custRes = await call('POST', '/api/customers', { name: 'Legacy Audit Zákazník' }, adminCookie);
      assert.equal(custRes.statusCode, 201);
      const customerId = custRes.json().data.id as string;
      const devRes = await call('POST', '/api/equipment', { name: 'Audit Tiskárna', type: 'Multifunkce', monthlyPrice: 1200 }, adminCookie);
      assert.equal(devRes.statusCode, 201);
      const deviceId = devRes.json().data.id as string;
      const today = todayInPrague();
      const rentalRes = await call('POST', '/api/rentals', {
        customerId,
        equipmentId: deviceId,
        startDate: today.slice(0, 7) + '-01',
        monthlyPrice: 1200,
      }, adminCookie);
      assert.equal(rentalRes.statusCode, 201);
      const scheduleId = rentalRes.json().data.schedules[0].id as string;

      const cashRes = await call('POST', '/api/finance/cash-payments', {
        customerId,
        items: [{ scheduleId, amount: 1200 }],
        paymentDate: today,
      }, adminCookie);
      assert.equal(cashRes.statusCode, 201);
      const paymentId = cashRes.json().data.id as string;

      const sharedLegacyTs = new Date('2026-12-01T10:15:30.123Z');
      const [legacyBankRow] = await db.insert(auditEvents).values({
        tableName: 'bank_transactions',
        operation: 'INSERT',
        actor: operatorUser.id,
        actorRole: 'admin',
        actorName: 'Admin Stage5',
        actorRoleName: 'Správce',
        txId: null,
        oldRow: null,
        newRow: {
          id: paymentId,
          customer_id: customerId,
          payment_type: 'cash',
          amount: '1200.00',
          status: 'paired',
        },
        createdAt: sharedLegacyTs,
      }).returning();
      const [legacyAllocRow] = await db.insert(auditEvents).values({
        tableName: 'payment_allocations',
        operation: 'INSERT',
        actor: operatorUser.id,
        actorRole: 'admin',
        actorName: 'Admin Stage5',
        actorRoleName: 'Správce',
        txId: null,
        oldRow: null,
        newRow: {
          id: 'ALLOC-LEGACY-1',
          bank_transaction_id: paymentId,
          payment_schedule_id: scheduleId,
          customer_id: customerId,
          amount: '1200.00',
        },
        createdAt: sharedLegacyTs,
      }).returning();

      const legacyResolvedPayment = await resolveAuditEventTarget(legacyAllocRow.id, 'payment');
      assert.ok(legacyResolvedPayment && !('forbidden' in legacyResolvedPayment));
      assert.equal(legacyResolvedPayment.kind, 'payment');
      assert.equal(legacyResolvedPayment.transactionId, paymentId);

      const legacyResolvedCustomer = await resolveAuditEventTarget(legacyBankRow.id, 'customer');
      assert.ok(legacyResolvedCustomer && !('forbidden' in legacyResolvedCustomer));
      assert.equal(legacyResolvedCustomer.kind, 'customer');
      assert.equal(legacyResolvedCustomer.customerId, customerId);

      // Permission redaction at service layer + HTTP 403 on /target for ['audit.read']-only role
      const restrictedAccess = {
        roleId: 'audit-only',
        roleName: 'Auditor',
        actorName: 'Auditor',
        permissions: ['audit.read'] as const,
      };
      const restrictedFeed = await listReadableAuditEvents({ limit: 50, access: restrictedAccess });
      assert.ok(restrictedFeed.items.length > 0);
      for (const item of restrictedFeed.items) {
        assert.equal(
          item.subjectParts.some(part => Boolean(part.targetKind)),
          false,
          `Restricted audit-only user must not receive clickable targetKind on "${item.title}"`,
        );
      }
      assert.deepEqual(await resolveAuditEventTarget(legacyBankRow.id, 'payment', restrictedAccess), { forbidden: true });
      assert.deepEqual(await resolveAuditEventTarget(legacyBankRow.id, 'customer', restrictedAccess), { forbidden: true });

      const [limitedRoleRow] = await db.execute(sql`
        INSERT INTO access_roles(name, permissions)
        VALUES (${'LimitedAuditCheck_' + randomUUID().slice(0, 6)}, ARRAY['devices.read'])
        RETURNING id
      `);
      const [limitedUser] = await db.insert(users).values({
        email: `limited-${randomUUID()}@audit.invalid`,
        fullName: 'Omezený Uživatel',
        passwordHash: await hash('AuditPassword123!'),
        role: 'cashier',
        accessRoleId: String(limitedRoleRow.id),
        credentialsVerifiedAt: new Date(),
      }).returning();
      const limitedCookie = await createSession(app, limitedUser.id);
      const forbiddenTargetRes = await call(
        'GET',
        `/api/access/audit/${legacyBankRow.id}/target?kind=payment`,
        undefined,
        limitedCookie,
      );
      assert.equal(forbiddenTargetRes.statusCode, 403);
      assert.equal(
        (await call('GET', `/api/access/audit/${legacyBankRow.id}/target?kind=payment`, undefined, operatorCookie)).statusCode,
        403,
      );

      // 6. Auth /2fa/disable error contract (400 wrong password, 401 with INVALID_2FA_CODE on wrong TOTP)
      const secEmail = `sec-${randomUUID()}@audit.invalid`;
      const secPassword = 'StrongTestPassword123!';
      await db.insert(users).values({
        email: secEmail,
        fullName: 'Security User',
        passwordHash: await hash(secPassword),
        role: 'admin',
        credentialsVerifiedAt: new Date(),
      });
      const secLogin = await call('POST', '/api/auth/login', { email: secEmail, password: secPassword });
      assert.equal(secLogin.statusCode, 200);
      const secCookie = secLogin.cookies.find(c => c.name === 'sessionId')?.value;
      assert.ok(secCookie);

      const setupRes = await call('POST', '/api/auth/2fa/setup', { password: secPassword }, secCookie);
      assert.equal(setupRes.statusCode, 200);
      const secret = setupRes.json().data.secret as string;
      const enableRes = await call('POST', '/api/auth/2fa/enable', { code: await generate({ secret }) }, secCookie);
      assert.equal(enableRes.statusCode, 200);
      const freshSecCookie = enableRes.cookies.find(c => c.name === 'sessionId')?.value;
      assert.ok(freshSecCookie);

      const wrongPassRes = await call(
        'POST',
        '/api/auth/2fa/disable',
        { password: 'wrong-password', code: '000000' },
        freshSecCookie,
      );
      assert.equal(wrongPassRes.statusCode, 400);

      const wrongOtpRes = await call(
        'POST',
        '/api/auth/2fa/disable',
        { password: secPassword, code: '000000' },
        freshSecCookie,
      );
      assert.equal(wrongOtpRes.statusCode, 401);
      assert.equal(wrongOtpRes.json().error.code, 'INVALID_2FA_CODE');
    } finally {
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
      if (prevAttachments === undefined) delete process.env.ATTACHMENTS_DIR;
      else process.env.ATTACHMENTS_DIR = prevAttachments;

      await app.close();
      await closeDatabase();
      await database`DROP DATABASE ${database(databaseName)} WITH (FORCE)`;
      await database.end();
      await rm(attachmentsDir, { recursive: true, force: true });
    }
  },
);
