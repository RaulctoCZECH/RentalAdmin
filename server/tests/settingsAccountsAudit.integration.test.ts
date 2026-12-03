import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { generate } from 'otplib';
import { defaultUserPermissions } from '../src/shared/access.js';

const enabled = process.env.AUDIT_INTEGRATION === '1';

test('settings overhaul: initial passwords, atomic batch roles, editable User role, and sanitized audit trail', { skip: !enabled }, async () => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/audit_/);
  const { buildApp } = await import('../src/index.js');
  const { db, closeDatabase } = await import('../src/db/index.js');
  const { appSettings, bankTransactions, customers, equipment, paymentSchedules, rentals, users } = await import('../src/db/schema.js');
  const { eq, sql } = await import('drizzle-orm');
  const { createSession } = await import('../src/services/session.service.js');

  const app = await buildApp();
  await app.ready();

  // Create verified admin with known name/role
  const adminEmail = `admin-${randomUUID()}@audit.invalid`;
  const adminPassword = 'Admin-Test-Password-2026';
  const [adminUser] = await db.insert(users).values({
    email: adminEmail,
    fullName: 'Jana Nováková',
    passwordHash: await hash(adminPassword),
    role: 'admin',
    mustChangePassword: false,
    credentialsVerifiedAt: new Date(),
  }).returning();
  await db.insert(appSettings).values({ id: 1, companyName: 'Audit Firma s.r.o.', address: 'Hlavní 1' }).onConflictDoNothing();
  const adminToken = await createSession(app, adminUser.id);

  const apiCall = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, token = adminToken) =>
    app.inject({
      method,
      url,
      ...(payload !== undefined ? { payload: payload as object } : {}),
      cookies: token ? { sessionId: token } : {},
      headers: { 'idempotency-key': randomUUID() },
    });

  const cookieFrom = (res: Awaited<ReturnType<typeof app.inject>>) =>
    res.cookies.find(c => c.name === 'sessionId')?.value;

  try {
    // 1A + 1B: Create account -> 24h initial password -> interrupted login -> complete -> api_idempotency has no secret
    const petrEmail = `petr-${randomUUID()}@audit.invalid`;
    const createdRes = await apiCall('POST', '/api/access/accounts', {
      fullName: 'Petr Svoboda',
      email: petrEmail,
      roleId: 'user',
    });
    assert.equal(createdRes.statusCode, 201, createdRes.body);
    const createdData = createdRes.json().data;
    assert.ok(createdData.initialPassword.length >= 16);
    assert.equal(createdData.account.state, 'pending_first_login');
    const idemRows = await db.execute(sql`SELECT count(*)::int AS cnt FROM api_idempotency WHERE response::text LIKE ${'%' + createdData.initialPassword + '%'}`);
    assert.equal(Number(idemRows[0].cnt), 0, 'initial password must never persist in api_idempotency');

    // Interrupted login: obtain password_change_required token, abandon it, then re-login within 24h
    const firstAttempt = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: petrEmail, password: createdData.initialPassword } });
    assert.equal(firstAttempt.statusCode, 200);
    assert.equal(firstAttempt.json().data.status, 'password_change_required');
    assert.equal(cookieFrom(firstAttempt), undefined, 'must not issue session cookie before password change');

    const secondAttempt = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: petrEmail, password: createdData.initialPassword } });
    assert.equal(secondAttempt.statusCode, 200);
    const changeToken = secondAttempt.json().data.tempToken;
    assert.ok(changeToken);

    // Same password as initial is rejected with 400 WITHOUT consuming the challenge
    const samePwRes = await app.inject({
      method: 'POST',
      url: '/api/auth/complete-initial-password',
      payload: { tempToken: changeToken, newPassword: createdData.initialPassword },
    });
    assert.equal(samePwRes.statusCode, 400);

    const petrPassword = 'Petr-Own-Strong-Password-2026';
    const completedRes = await app.inject({
      method: 'POST',
      url: '/api/auth/complete-initial-password',
      payload: { tempToken: changeToken, newPassword: petrPassword },
    });
    assert.equal(completedRes.statusCode, 200, completedRes.body);
    const petrCookie = cookieFrom(completedRes)!;
    assert.ok(petrCookie);
    assert.equal((await apiCall('GET', '/api/auth/me', undefined, petrCookie)).statusCode, 200);

    // Initial password no longer works
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: petrEmail, password: createdData.initialPassword } })).statusCode, 401);

    // 1F: New admin awaiting first login does not make verified admin count unqualified
    const secondAdminEmail = `admin2-${randomUUID()}@audit.invalid`;
    const createdAdmin2 = await apiCall('POST', '/api/access/accounts', { fullName: 'Druhý Správce', email: secondAdminEmail, roleId: 'admin' });
    assert.equal(createdAdmin2.statusCode, 201);
    const admin2Id = createdAdmin2.json().data.account.id;
    const [qual] = await db.execute(sql`SELECT
      count(*) FILTER (WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND credentials_verified_at IS NOT NULL AND length(trim(full_name)) >= 2)::int AS admins,
      count(*) FILTER (WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND (credentials_verified_at IS NULL OR length(trim(full_name)) < 2))::int AS unqualified
      FROM users WHERE id IN (${adminUser.id}, ${admin2Id})`);
    assert.equal(qual.admins, 1);
    assert.equal(qual.unqualified, 0);

    // Expired initial password (>24h) fails login; reset-password issues fresh 24h password
    await db.execute(sql`UPDATE users SET initial_password_expires_at = now() - interval '1 minute' WHERE id = ${createdAdmin2.json().data.account.id}`);
    const expiredLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: secondAdminEmail, password: createdAdmin2.json().data.initialPassword } });
    assert.equal(expiredLogin.statusCode, 401);

    // 1C: 2FA + reset-password preserves 2FA and enforces 2FA -> password_change_required -> session
    const setup2fa = await apiCall('POST', '/api/auth/2fa/setup', { password: petrPassword }, petrCookie);
    assert.equal(setup2fa.statusCode, 200);
    const totpSecret = setup2fa.json().data.secret;
    const enable2fa = await apiCall('POST', '/api/auth/2fa/enable', { code: await generate({ secret: totpSecret }) }, petrCookie);
    assert.equal(enable2fa.statusCode, 200);
    const recoveryCodes: string[] = enable2fa.json().data.recoveryCodes;

    const petrReset = await apiCall('POST', `/api/access/accounts/${createdData.account.id}/reset-password`, {});
    assert.equal(petrReset.statusCode, 200, petrReset.body);
    const resetPw = petrReset.json().data.initialPassword;

    const resetLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: petrEmail, password: resetPw } });
    assert.equal(resetLogin.statusCode, 200);
    assert.equal(resetLogin.json().data.status, '2fa_required', '2FA must precede initial password change');

    const verify2fa = await app.inject({
      method: 'POST',
      url: '/api/auth/2fa/verify',
      payload: { tempToken: resetLogin.json().data.tempToken, code: recoveryCodes[0] },
    });
    assert.equal(verify2fa.statusCode, 200);
    assert.equal(verify2fa.json().data.status, 'password_change_required');
    assert.equal(cookieFrom(verify2fa), undefined);

    const petrPassword2 = 'Petr-New-Rotated-Password-2026';
    const complete2 = await app.inject({
      method: 'POST',
      url: '/api/auth/complete-initial-password',
      payload: { tempToken: verify2fa.json().data.tempToken, newPassword: petrPassword2 },
    });
    assert.equal(complete2.statusCode, 200);
    assert.equal(complete2.json().data.user.twoFactorEnabled, true, '2FA stays active after password reset');

    // 1D: Deactivated account CANNOT be reactivated by reset-password
    assert.equal((await apiCall('PATCH', `/api/access/accounts/${createdData.account.id}`, { deactivate: true })).statusCode, 200);
    assert.equal((await apiCall('POST', `/api/access/accounts/${createdData.account.id}/reset-password`, {})).statusCode, 409);
    const [stillDisabled] = await db.select({ disabledAt: users.disabledAt }).from(users).where(eq(users.id, createdData.account.id));
    assert.ok(stillDisabled.disabledAt !== null, 'reset-password must never reactivate disabled account');

    const reactivated = await apiCall('POST', `/api/access/accounts/${createdData.account.id}/activate`, { roleId: 'user' });
    assert.equal(reactivated.statusCode, 200, reactivated.body);
    assert.ok(reactivated.json().data.initialPassword);

    // 1E: Historical cashier cannot login, cannot reset-password, cannot become admin on activate, CAN activate as user or custom role keeping ID
    const [legacyCashier] = await db.insert(users).values({
      email: `legacy-${randomUUID()}@audit.invalid`,
      fullName: 'Starý Pokladník',
      passwordHash: await hash('Legacy-Pass-2026-Strong'),
      role: 'cashier',
    }).returning();
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: legacyCashier.email, password: 'Legacy-Pass-2026-Strong' } })).statusCode, 403);
    assert.equal((await apiCall('POST', `/api/access/accounts/${legacyCashier.id}/reset-password`, {})).statusCode, 409);
    assert.equal((await apiCall('POST', `/api/access/accounts/${legacyCashier.id}/activate`, { roleId: 'admin' })).statusCode, 409);
    const customRoleRes = await apiCall('POST', '/api/access/roles', { name: 'Obsluha plateb', permissions: ['payments.read', 'gpc.preview', 'gpc.commit'] });
    assert.equal(customRoleRes.statusCode, 201);
    const customRoleId = customRoleRes.json().data.id;
    const legacyActivated = await apiCall('POST', `/api/access/accounts/${legacyCashier.id}/activate`, { roleId: customRoleId });
    assert.equal(legacyActivated.statusCode, 200, legacyActivated.body);
    assert.equal(legacyActivated.json().data.id, legacyCashier.id);

    // 2A–2D: Atomic batch role change rollback & success
    const otherActiveAdmins = await db.execute(sql`
      SELECT id FROM users WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND id <> ${adminUser.id}
    `);
    const failedBatch = await apiCall('PATCH', '/api/access/accounts/roles', {
      changes: [
        { accountId: createdData.account.id, roleId: customRoleId, expectedRoleId: 'user' },
        { accountId: adminUser.id, roleId: 'user', expectedRoleId: 'admin' },
        ...otherActiveAdmins.map(row => ({ accountId: String(row.id), roleId: 'user', expectedRoleId: 'admin' })),
      ],
    });
    assert.equal(failedBatch.statusCode, 409);
    assert.ok(failedBatch.json().fieldErrors?.[adminUser.id]);
    const [petrAfterRollback] = await db.select({ accessRoleId: users.accessRoleId }).from(users).where(eq(users.id, createdData.account.id));
    assert.equal(petrAfterRollback.accessRoleId, 'user', 'failed batch must roll back every account');

    const okBatch = await apiCall('PATCH', '/api/access/accounts/roles', {
      changes: [
        { accountId: createdData.account.id, roleId: customRoleId, expectedRoleId: 'user' },
        { accountId: legacyCashier.id, roleId: 'user', expectedRoleId: customRoleId },
      ],
    });
    assert.equal(okBatch.statusCode, 200, okBatch.body);
    assert.equal(okBatch.json().data.updated.length, 2);

    // 3A–3C: Editable built-in User role + dependency & admin-only guards + reset to default
    assert.equal((await apiCall('PUT', '/api/access/roles/admin', { permissions: defaultUserPermissions, revision: 1 })).statusCode, 403);
    assert.equal((await apiCall('PUT', '/api/access/roles/user', { permissions: ['gpc.commit'], revision: 1 })).statusCode, 400);
    assert.equal((await apiCall('PUT', '/api/access/roles/user', { permissions: [...defaultUserPermissions, 'payments.cancel'], revision: 1 })).statusCode, 400);

    const userWithGpc = [...defaultUserPermissions, 'gpc.commit'];
    const editedUserRole = await apiCall('PUT', '/api/access/roles/user', { permissions: userWithGpc, revision: 1 });
    assert.equal(editedUserRole.statusCode, 200, editedUserRole.body);
    assert.equal(editedUserRole.json().data.isCustomized, true);
    assert.ok(editedUserRole.json().data.permissions.includes('gpc.commit'));

    const resetUserRole = await apiCall('PUT', '/api/access/roles/user', { permissions: defaultUserPermissions, revision: editedUserRole.json().data.revision });
    assert.equal(resetUserRole.statusCode, 200, resetUserRole.body);
    assert.equal(resetUserRole.json().data.isCustomized, false);
    assert.ok(!resetUserRole.json().data.permissions.includes('gpc.commit'));

    // 5A–5C: Business events (manual pairing, cash payment, adjustment reason), legacy UUID sanitization, actor identity after rename
    const custId = `AUDIT-CUST-${randomUUID().slice(0, 8)}`;
    await db.insert(customers).values({ id: custId, name: 'Testovací Zákazník s.r.o.', ico: '11223344', variableSymbol: '998877' });
    const equip = await apiCall('POST', '/api/equipment', { name: 'Tiskárna Test', type: 'Tiskárna', monthlyPrice: '500' });
    assert.equal(equip.statusCode, 201);
    const rentalRes = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equip.json().data.id, monthlyPrice: '500', startDate: '2026-11-01' });
    assert.equal(rentalRes.statusCode, 201);
    const scheduleId = rentalRes.json().data.schedules[0].id;

    // Standalone manual bank payment + manual pairing
    const bankTxId = `TXN-${randomUUID()}`;
    await db.insert(bankTransactions).values({ id: bankTxId, date: '2026-11-10', amount: '500.00', vs: '998877', status: 'unassigned', paymentType: 'bank' });
    const pairRes = await apiCall('POST', `/api/finance/payments/${bankTxId}/pair`, {
      customerId: custId,
      allocations: [{ scheduleId, amount: 500 }],
      note: 'Ruční spárování podle VS',
    });
    assert.equal(pairRes.statusCode, 200, pairRes.body);

    // Schedule adjustment (discount) on a 2nd schedule
    const equip2 = await apiCall('POST', '/api/equipment', { name: 'Skener Test', type: 'Skener', monthlyPrice: '300' });
    const rental2Res = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equip2.json().data.id, monthlyPrice: '300', startDate: '2026-11-01' });
    const schedule2Id = rental2Res.json().data.schedules[0].id;
    const adjRes = await apiCall('POST', `/api/finance/schedules/${schedule2Id}/adjustments`, {
      kind: 'discount',
      amount: 100,
      expectedRemainingAmount: 300,
      reason: 'Smluvená sleva za pozdní dodání',
    });
    assert.equal(adjRes.statusCode, 200, adjRes.body);

    // Cash payment covering a single prescription in full (Nov 2026, 900 Kč)
    const equipCash = await apiCall('POST', '/api/equipment', { name: 'Pokladna Test', type: 'Pokladna', monthlyPrice: '900' });
    assert.equal(equipCash.statusCode, 201);
    const rentalCashRes = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equipCash.json().data.id, monthlyPrice: '900', startDate: '2026-11-01' });
    assert.equal(rentalCashRes.statusCode, 201);
    const cashScheduleId = rentalCashRes.json().data.schedules[0].id;
    const cashFullRes = await apiCall('POST', '/api/finance/cash-payments', {
      customerId: custId,
      items: [{ scheduleId: cashScheduleId, amount: 900 }],
      paymentDate: '2026-11-12',
      receiptNumber: 'PPD-2026-000777',
    });
    assert.equal(cashFullRes.statusCode, 201, cashFullRes.body);

    // Partial bank payment pairing without customerId -> partially_allocated with Nepřiřazeno remainder
    const equipPartial = await apiCall('POST', '/api/equipment', { name: 'Čtečka Test', type: 'Čtečka', monthlyPrice: '600' });
    assert.equal(equipPartial.statusCode, 201);
    const rentalPartialRes = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equipPartial.json().data.id, monthlyPrice: '600', startDate: '2026-11-01' });
    assert.equal(rentalPartialRes.statusCode, 201);
    const partialScheduleId = rentalPartialRes.json().data.schedules[0].id;
    const partialBankId = `TXN-${randomUUID()}`;
    await db.insert(bankTransactions).values({ id: partialBankId, date: '2026-11-13', amount: '1000.00', vs: '887766', status: 'unassigned', paymentType: 'bank' });
    const partialPairRes = await apiCall('POST', `/api/finance/payments/${partialBankId}/pair`, {
      allocations: [{ scheduleId: partialScheduleId, amount: 600 }],
    });
    assert.equal(partialPairRes.statusCode, 200, partialPairRes.body);

    // Cash payment (450 Kč) followed by real cancellation with explicit reason
    const equipCancel = await apiCall('POST', '/api/equipment', { name: 'Váha Test', type: 'Váha', monthlyPrice: '450' });
    assert.equal(equipCancel.statusCode, 201);
    const rentalCancelRes = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equipCancel.json().data.id, monthlyPrice: '450', startDate: '2026-11-01' });
    assert.equal(rentalCancelRes.statusCode, 201);
    const cancelScheduleId = rentalCancelRes.json().data.schedules[0].id;
    const cashForCancelRes = await apiCall('POST', '/api/finance/cash-payments', {
      customerId: custId,
      items: [{ scheduleId: cancelScheduleId, amount: 450 }],
      paymentDate: '2026-11-14',
      receiptNumber: 'PPD-2026-000888',
      note: 'Původní poznámka pokladního dokladu',
    });
    assert.equal(cashForCancelRes.statusCode, 201, cashForCancelRes.body);
    const cancelRes = await apiCall('POST', `/api/finance/payments/${cashForCancelRes.json().data.id}/cancel`, {
      note: 'Chybně zadaná částka pokladníkem',
    });
    assert.equal(cancelRes.statusCode, 200, cancelRes.body);

    // Write-off (odpis) on a schedule
    const equipWriteoff = await apiCall('POST', '/api/equipment', { name: 'Terminál Test', type: 'Terminál', monthlyPrice: '350' });
    assert.equal(equipWriteoff.statusCode, 201);
    const rentalWriteoffRes = await apiCall('POST', '/api/rentals', { customerId: custId, equipmentId: equipWriteoff.json().data.id, monthlyPrice: '350', startDate: '2026-11-01' });
    assert.equal(rentalWriteoffRes.statusCode, 201);
    const writeoffScheduleId = rentalWriteoffRes.json().data.schedules[0].id;
    const writeoffRes = await apiCall('POST', `/api/finance/schedules/${writeoffScheduleId}/adjustments`, {
      kind: 'writeoff',
      amount: 350,
      expectedRemainingAmount: 350,
      reason: 'Nedobytný nedoplatek po ukončení pronájmu',
    });
    assert.equal(writeoffRes.statusCode, 200, writeoffRes.body);

    // Inject legacy audit rows with embedded UUIDs & legacy cancellation note
    const legacyRentalId = rental2Res.json().data.rental.id;
    const legacyTxId = `TX-CASH-${randomUUID()}`;
    await db.execute(sql`
      INSERT INTO audit_events(table_name, operation, actor, old_row, new_row)
      VALUES
        ('bank_transactions', 'UPDATE', ${adminUser.id},
         ${JSON.stringify({ id: legacyTxId, payment_type: 'cash', status: 'paired', amount: '400.00', receipt_number: 'PPD-2026-000999', customer_id: custId })}::jsonb,
         ${JSON.stringify({ id: legacyTxId, payment_type: 'cash', status: 'cancelled', amount: '400.00', receipt_number: 'PPD-2026-000999', customer_id: custId, pairing_reason: `PPD stornováno uživatelem ${adminUser.id} dne 2026-11-01T10:00:00.000Z` })}::jsonb),
        ('customer_credit_ledger', 'INSERT', 'system', NULL,
         ${JSON.stringify({ id: 9999, customer_id: custId, amount: '120.00', entry_type: 'overpayment', note: `Kredit z odpuštěného vyúčtování pronájmu ${legacyRentalId}` })}::jsonb)
    `);

    // Rename admin AFTER actions -> previously recorded audit events must retain "Jana Nováková"
    await apiCall('POST', '/api/auth/profile', { fullName: 'Jana Přejmenovaná' });

    const auditRes = await apiCall('GET', '/api/access/audit?limit=100');
    assert.equal(auditRes.statusCode, 200);
    const items = auditRes.json().data.items as Array<{
      eventNumber: number;
      actorName: string;
      actorRoleName: string | null;
      badgeLabel: string;
      badgeTone: string;
      title: string;
      subtitle: string | null;
      subjectParts: Array<{ label: string; targetKind?: string }>;
      detailLabel: string;
      detailKind: string;
      detailSummary: string | null;
      adjustmentAmounts: { originalAmount: string; resultingAmount: string } | null;
      details: Array<{ label: string; value?: string | null; before?: string | null; after?: string | null }>;
      summary: string;
      targetLabel: string | null;
      reason: string | null;
      changes: Array<{ label: string; before: string | null; after: string | null }>;
    }>;

    // Manual pairing preserved as readable event
    const manualPairEvent = items.find(i => i.summary.includes('ručně spároval') && i.subtitle?.includes('998877'));
    assert.ok(manualPairEvent, 'manual pairing must appear as a standalone readable event');
    assert.equal(manualPairEvent.actorName, 'Jana Nováková', 'actor snapshot must survive profile rename');
    assert.equal(manualPairEvent.actorRoleName, 'Správce');
    assert.equal(manualPairEvent.badgeLabel, 'Platba');
    assert.equal(manualPairEvent.badgeTone, 'success');
    assert.equal(manualPairEvent.detailLabel, 'Detail platby');

    // Full cash receipt covering single Nov 2026 prescription
    const cashFullEvent = items.find(i => i.subtitle?.includes('PPD-2026-000777'));
    assert.ok(cashFullEvent);
    assert.equal(cashFullEvent.badgeLabel, 'Platba');
    assert.equal(cashFullEvent.badgeTone, 'success');
    assert.equal(cashFullEvent.title, 'Přijata hotovost 900 Kč');
    assert.equal(cashFullEvent.detailLabel, 'Detail platby');
    assert.equal(cashFullEvent.detailSummary, 'Úhrada předpisu za listopad 2026 v plné výši');

    // Partial bank pairing shows documented unallocated amount
    const partialBankEvent = items.find(i => i.subtitle?.includes('VS 887766'));
    assert.ok(partialBankEvent);
    assert.equal(partialBankEvent.badgeLabel, 'Platba');
    assert.equal(partialBankEvent.detailLabel, 'Detail platby');
    assert.ok(partialBankEvent.details.some(d => d.label === 'Předpis za listopad 2026' && d.value === '600 Kč'));
    assert.ok(partialBankEvent.details.some(d => d.label === 'Nepřiřazeno' && d.value === '400 Kč'));

    // Adjustment discount + writeoff: single-line Předepsaná částka before -> after + reason
    const discountEvent = items.find(i => i.title.includes('Uplatněna sleva'));
    assert.ok(discountEvent);
    assert.equal(discountEvent.badgeLabel, 'Sleva');
    assert.equal(discountEvent.badgeTone, 'warning');
    assert.equal(discountEvent.detailLabel, 'Detail slevy');
    assert.ok(discountEvent.details.some(d => d.label === 'Předepsaná částka' && d.before === '300 Kč' && d.after === '200 Kč'));
    assert.equal(discountEvent.reason, 'Smluvená sleva za pozdní dodání');
    assert.ok(discountEvent.details.some(d => d.label === 'Důvod' && d.value === 'Smluvená sleva za pozdní dodání'));

    const writeoffEvent = items.find(i => i.title.includes('Odepsán nedoplatek'));
    assert.ok(writeoffEvent);
    assert.equal(writeoffEvent.badgeLabel, 'Odpis');
    assert.equal(writeoffEvent.badgeTone, 'warning');
    assert.equal(writeoffEvent.detailLabel, 'Detail odpisu');
    assert.ok(writeoffEvent.details.some(d => d.label === 'Předepsaná částka' && d.before === '350 Kč' && d.after === '0 Kč'));
    assert.ok(writeoffEvent.details.some(d => d.label === 'Důvod' && d.value === 'Nedobytný nedoplatek po ukončení pronájmu'));

    // Real cancellation: status diff + reason without duplicating Doklad or amount already shown in header
    const cancelEvent = items.find(i => i.title.startsWith('Stornována hotovostní platba') && i.subtitle?.includes('PPD-2026-000888'));
    assert.ok(cancelEvent);
    assert.equal(cancelEvent.badgeLabel, 'Storno');
    assert.equal(cancelEvent.badgeTone, 'danger');
    assert.equal(cancelEvent.detailLabel, 'Detail storna');
    assert.equal(cancelEvent.details.some(d => d.label === 'Doklad' || d.label === 'Částka stornovaného dokladu'), false, 'doc and amount already in header must not repeat in details');
    assert.ok(cancelEvent.details.some(d => d.label === 'Stav dokladu' && d.before === 'Spárováno' && d.after === 'Stornováno'));
    assert.ok(cancelEvent.details.some(d => d.label === 'Důvod' && d.value === 'Chybně zadaná částka pokladníkem'));

    // Role change uses genuine before -> after comparison
    const roleChangeEvent = items.find(i => i.detailLabel === 'Detail změny role');
    assert.ok(roleChangeEvent);
    assert.equal(roleChangeEvent.badgeLabel, 'Role');
    assert.equal(roleChangeEvent.badgeTone, 'neutral');
    assert.ok(roleChangeEvent.details.some(d => d.label === 'Role účtu' && d.before && d.after));

    // Search matches detailSummary & reason
    const searchFullRes = await apiCall('GET', `/api/access/audit?q=${encodeURIComponent('listopad 2026 v plné výši')}`);
    assert.equal(searchFullRes.statusCode, 200);
    assert.ok(searchFullRes.json().data.items.some((i: { subtitle: string | null }) => i.subtitle?.includes('PPD-2026-000777')));

    // Zero UUIDs, 32-hex hashes, table names, SQL verbs, or stray double periods anywhere in items
    const serialized = JSON.stringify(items);
    assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(serialized), false, `Found UUID in audit output: ${serialized}`);
    assert.equal(/[0-9a-f]{32,}/i.test(serialized), false, 'Found long hex hash in audit output');
    assert.equal(/\b(?:bank_transactions|payment_allocations|schedule_adjustments|customer_credit_ledger|access_control|app_settings|INSERT|UPDATE|DELETE)\b/.test(serialized), false, `Found technical identifier in audit output: ${serialized}`);
    assert.equal(/(?<!\.)\.\.(?!\.)/.test(serialized), false, `Found stray double period in audit output: ${serialized}`);

    const legacyCancel = items.find(i => i.subtitle?.includes('PPD-2026-000999'));
    assert.ok(legacyCancel);
    assert.equal(legacyCancel.badgeLabel, 'Storno');
    assert.equal(legacyCancel.reason, null, 'legacy placeholder cancellation string must not leak as user reason');
    assert.equal(legacyCancel.details.some(d => d.label === 'Důvod' || d.label === 'Doklad' || d.label === 'Částka stornovaného dokladu'), false);
    assert.ok(legacyCancel.details.some(d => d.label === 'Stav dokladu' && d.before === 'Spárováno' && d.after === 'Stornováno'));

    // Direct navigation targets: live records resolve cleanly without exposing UUIDs; missing legacy record stays plain text
    assert.ok(cashFullEvent.subjectParts.some(p => p.label === 'Testovací Zákazník s.r.o.' && p.targetKind === 'customer'));
    assert.ok(cashFullEvent.subjectParts.some(p => p.label === 'PPD-2026-000777' && p.targetKind === 'payment'));
    const fullPayTarget = await apiCall('GET', `/api/access/audit/${cashFullEvent.eventNumber}/target?kind=payment`);
    assert.equal(fullPayTarget.statusCode, 200, fullPayTarget.body);
    assert.deepEqual(fullPayTarget.json().data, {
      kind: 'payment',
      transactionId: cashFullRes.json().data.id,
      searchQuery: 'PPD-2026-000777',
    });

    assert.ok(cancelEvent.subjectParts.some(p => p.label === 'PPD-2026-000888' && p.targetKind === 'payment'));
    const cancelTarget = await apiCall('GET', `/api/access/audit/${cancelEvent.eventNumber}/target?kind=payment`);
    assert.equal(cancelTarget.statusCode, 200, cancelTarget.body);
    assert.deepEqual(cancelTarget.json().data, {
      kind: 'payment',
      transactionId: cashForCancelRes.json().data.id,
      searchQuery: 'PPD-2026-000888',
    });

    assert.ok(writeoffEvent.subjectParts.some(p => p.label === 'Testovací Zákazník s.r.o.' && p.targetKind === 'customer'));
    assert.ok(writeoffEvent.subjectParts.some(p => p.label === 'Listopad 2026' && p.targetKind === 'schedule'));
    const writeoffTarget = await apiCall('GET', `/api/access/audit/${writeoffEvent.eventNumber}/target?kind=schedule`);
    assert.equal(writeoffTarget.statusCode, 200, writeoffTarget.body);
    assert.deepEqual(writeoffTarget.json().data, {
      kind: 'schedule',
      scheduleId: writeoffScheduleId,
      customerId: custId,
    });

    assert.ok(legacyCancel.subjectParts.some(p => p.label === 'PPD-2026-000999' && !p.targetKind), 'missing legacy doc must stay plain text');
    assert.equal((await apiCall('GET', `/api/access/audit/${legacyCancel.eventNumber}/target?kind=payment`)).statusCode, 404);

    // Legacy accept-invitation returns 410
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/accept-invitation', payload: { token: 'x'.repeat(43), password: 'Long-Password-1234' } })).statusCode, 410);
  } finally {
    await app.close();
    await closeDatabase();
  }
});
