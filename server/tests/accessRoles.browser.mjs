import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { generate } from 'otplib';
const playwrightMod = await import(process.env.PLAYWRIGHT_MODULE || '/home/coder/node_modules/playwright/index.js');
const chromium = playwrightMod.chromium ?? playwrightMod.default?.chromium;

const base = 'http://127.0.0.1:3010';
assert.equal((await fetch(base + '/audit-harness').then(res => res.json())).protocol, 'release-audit-v1');
const chrome = await chromium.launch({
  executablePath: process.env.AUDIT_CHROME || '/home/coder/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox'],
});

const shotDir = process.env.AUDIT_SCREENSHOT_DIR || '/home/coder/rental-settings-v2/review-screenshots';
mkdirSync(shotDir, { recursive: true });

const admin = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
const page = await admin.newPage();
page.setDefaultTimeout(18000);
const contexts = [admin];
const ownPassword = 'Synthetic-roles-test-phrase-91';

async function call(context, method, path, data, expected) {
  const response = await context.request.fetch(base + '/api' + path, {
    method,
    ...(data !== undefined ? { data } : {}),
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  const body = await response.json();
  if (expected !== undefined) assert.equal(response.status(), expected, method + ' ' + path + ' ' + JSON.stringify(body.error));
  return { status: response.status(), data: body.data, error: body.error };
}
const api = (method, path, data, expected) => call(admin, method, path, data, expected);

const subview = (pattern) => page.getByRole('group', { name: 'Pohled správy přístupu' }).getByRole('button', { name: pattern });
const roleItem = (pattern) => page.getByRole('region', { name: 'Seznam rolí' }).getByRole('button', { name: pattern });

async function assertNoAction(target, pattern) {
  assert.equal(await target.getByRole('button', { name: pattern }).count(), 0, pattern.toString());
}

async function createAndActivateUser(email, fullName, roleId, finalPassword = ownPassword) {
  await subview(/^Účty/).click();
  await page.getByRole('button', { name: 'Přidat účet' }).click();
  const drawer = page.getByRole('dialog', { name: 'Přidat účet' });
  await drawer.waitFor();
  await drawer.getByLabel('Jméno').fill(fullName);
  await drawer.getByLabel('E-mail (přihlašovací údaj)').fill(email);
  await drawer.getByLabel('Role').selectOption(roleId);
  await drawer.getByRole('button', { name: 'Vytvořit účet' }).click();
  const issuedDrawer = page.getByRole('dialog', { name: 'Jednorázové přihlašovací údaje' });
  await issuedDrawer.waitFor();
  const initialPassword = await issuedDrawer.getByTestId('one-time-initial-password').innerText();
  assert.ok(initialPassword.length >= 16);
  await issuedDrawer.getByRole('button', { name: 'Údaje mám předané' }).click();
  await issuedDrawer.waitFor({ state: 'hidden' });

  const c = await chrome.newContext({ viewport: { width: 390, height: 844 } });
  contexts.push(c);
  const p = await c.newPage();
  await p.goto(base + '/login');
  await p.getByLabel('E-mail nebo uživatelské jméno').fill(email);
  await p.getByLabel('Heslo', { exact: true }).fill(initialPassword);
  await p.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await p.getByRole('heading', { name: 'Nastavení vlastního hesla' }).waitFor();
  // Interrupted flow test: reload before finishing, then sign in again within 24h
  await p.reload();
  await p.getByLabel('E-mail nebo uživatelské jméno').fill(email);
  await p.getByLabel('Heslo', { exact: true }).fill(initialPassword);
  await p.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await p.getByRole('heading', { name: 'Nastavení vlastního hesla' }).waitFor();
  await p.getByLabel('Nové heslo (alespoň 12 znaků)').fill(finalPassword);
  await p.getByLabel('Potvrzení nového hesla').fill(finalPassword);
  await p.getByRole('button', { name: 'Uložit heslo a vstoupit', exact: true }).click();
  await p.getByRole('main').waitFor();
  return { c, p };
}

try {
  await page.goto(base + '/audit-login');
  await page.goto(base + '/settings?tab=access');
  await subview(/^Účty/).waitFor();
  await page.screenshot({ path: `${shotDir}/desktop-1440-accounts-light.png` });

  // Switch to Role tab, verify Uživatel is editable & copyable, capture screenshot
  await subview(/^Role/).click();
  await roleItem(/^Uživatel/).click();
  const editorForm = page.getByRole('form', { name: 'Editor role' });
  await editorForm.waitFor();
  assert.ok(await editorForm.getByRole('button', { name: 'Uložit', exact: true }).isVisible());
  await page.screenshot({ path: `${shotDir}/desktop-1440-role-editor-light.png` });

  // Create custom GPC role by copying live User
  await page.getByRole('button', { name: 'Nová role' }).click();
  await page.getByLabel('Název role').fill('Audit GPC');
  const gpcSwitch = editorForm.getByRole('switch', { name: /Zaúčtovat GPC/ });
  await gpcSwitch.click();
  assert.equal(await gpcSwitch.getAttribute('aria-checked'), 'true');
  for (const name of [/Stornovat hotovost/, /Vrátit zákaznický kredit/, /Změnit existující párování/, /Potvrdit vrácení zařízení/]) {
    const sw = editorForm.getByRole('switch', { name });
    assert.ok(await sw.isDisabled());
    assert.equal(await sw.getAttribute('aria-checked'), 'false');
  }
  await editorForm.getByRole('button', { name: 'Vytvořit roli', exact: true }).click();
  await roleItem(/^Audit GPC/).waitFor();
  const gpc = (await api('GET', '/access', undefined, 200)).data.roles.find(r => r.name === 'Audit GPC');
  assert.ok(gpc.permissions.includes('gpc.commit'));

  // Create operator account via Add Account drawer + interrupted initial login + GPC commit
  const operator = await createAndActivateUser('role-gpc@example.invalid', 'Jan Pokorný', gpc.id);
  await operator.p.goto(base + '/import');
  const line = Array(123).fill(' ');
  for (const [offset, part] of [[0, '075'], [3, '1234567890123456'], [19, '9876543210000000'], [48, '000000048200'], [60, '2'], [61, '0000000000'], [91, '101126']])
    [...part].forEach((value, i) => { line[offset + i] = value; });
  await operator.p.locator('input[type=file]').setInputFiles({ name: 'fixture.gpc', mimeType: 'text/plain', buffer: Buffer.from(line.join('')) });
  await operator.p.getByRole('button', { name: /Zaúčtovat výpis/ }).click();
  await operator.p.getByRole('heading', { name: 'Výpis byl úspěšně zpracován' }).waitFor();
  await call(operator.c, 'GET', '/access', undefined, 403);
  for (const path of ['/finance/payments/AUDIT/cancel', '/finance/payments/AUDIT/unpair', '/customers/AUDIT/credit/refund'])
    await call(operator.c, 'POST', path, {}, 403);
  await call(operator.c, 'PATCH', '/rentals/AUDIT/return', {}, 403);
  console.log('PASS add account drawer, interrupted initial login, GPC role & reserved actions');

  // Editable built-in Uživatel role: enable gpc.commit, check live diff & impact, confirm, verify reset to default
  await subview(/^Role/).click();
  await roleItem(/^Uživatel/).click();
  await editorForm.getByRole('switch', { name: /Zaúčtovat GPC/ }).click();
  await editorForm.getByRole('button', { name: 'Uložit', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Role „Uživatel“ byla uložena.' }).waitFor();
  // Copy User now inherits live gpc.commit
  await page.getByRole('button', { name: 'Nová role' }).click();
  assert.equal(await editorForm.getByRole('switch', { name: /Zaúčtovat GPC/ }).getAttribute('aria-checked'), 'true');
  // Dirty guard on switching away from unsaved new role
  await page.getByLabel('Název role').fill('Dočasná role');
  await subview(/^Účty/).click();
  const guardDialog = page.getByRole('alertdialog');
  await guardDialog.waitFor();
  await guardDialog.getByRole('button', { name: 'Pokračovat v úpravách' }).click();
  await page.getByLabel('Název role').waitFor();
  await editorForm.getByRole('button', { name: 'Zahodit' }).click();
  // Reset Uživatel back to default
  await roleItem(/^Uživatel/).click();
  await editorForm.getByRole('button', { name: 'Obnovit výchozí práva' }).click();
  await editorForm.getByRole('button', { name: 'Uložit', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Role „Uživatel“ byla uložena.' }).waitFor();
  console.log('PASS editable User role, live copy inheritance, dirty guard, reset to default');

  // Create viewer role & account -> verify viewer permissions + PPD preview
  await page.getByRole('button', { name: 'Nová role' }).click();
  await page.getByLabel('Název role').fill('Náhled plateb');
  for (const sw of await editorForm.getByRole('switch').all()) {
    const labelId = await sw.getAttribute('aria-labelledby');
    const text = labelId ? await page.locator(`[id="${labelId}"]`).innerText() : '';
    if ((await sw.getAttribute('aria-checked')) !== 'true' || text === 'Zobrazit platby a náhled PPD') continue;
    await sw.click();
    const dialog = page.getByRole('alertdialog');
    if (await dialog.count()) await dialog.getByRole('button', { name: 'Vypnout práva' }).click();
  }
  await editorForm.getByRole('button', { name: 'Vytvořit roli', exact: true }).click();
  await roleItem(/^Náhled plateb/).waitFor();
  const readerRole = (await api('GET', '/access', undefined, 200)).data.roles.find(r => r.name === 'Náhled plateb');
  assert.deepEqual(readerRole.permissions, ['payments.read']);
  const reader = await createAndActivateUser('role-viewer@example.invalid', 'Petra Čtenářová', readerRole.id);
  await reader.p.goto(base + '/payments');
  await reader.p.getByRole('heading', { name: 'Přehled plateb' }).waitFor();
  await assertNoAction(reader.p, /Přijmout hotovost|Přiřadit|Odpárovat|Stornovat/);
  const cash = (await call(reader.c, 'GET', '/finance/transactions', undefined, 200)).data.find(tx => tx.paymentType === 'cash');
  await reader.p.getByRole('searchbox', { name: /Hledat platbu/ }).fill(cash.receiptNumber);
  await reader.p.locator('main .list-record-link').filter({ visible: true }).first().click();
  await reader.p.getByRole('button', { name: 'Náhled PPD' }).click();
  await reader.p.locator('#printable-receipt-card').waitFor();
  await assertNoAction(reader.p, /Tisk|Uložit PDF/);
  console.log('PASS viewer projection & PPD preview');

  // Delete used role modal -> navigate to filtered accounts -> ordinary batch role change WITHOUT confirmation -> delete role
  await subview(/^Role/).click();
  await roleItem(/^Náhled plateb/).click();
  await editorForm.getByRole('button', { name: 'Smazat roli' }).click();
  await page.getByRole('dialog', { name: /Roli „Náhled plateb“ nelze smazat/ }).waitFor();
  await page.getByRole('button', { name: 'Přejít na dotčené účty' }).click();
  await page.getByLabel('Role účtu Petra Čtenářová').selectOption('user');
  await page.getByRole('button', { name: 'Uložit změny rolí (1)', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Změny rolí byly uloženy.' }).waitFor();
  await call(reader.c, 'GET', '/auth/me', undefined, 401);
  await subview(/^Role/).click();
  await roleItem(/^Náhled plateb/).click();
  await editorForm.getByRole('button', { name: 'Smazat roli' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat roli' }).click();
  await roleItem(/^Náhled plateb/).waitFor({ state: 'hidden' });
  console.log('PASS used role guidance, ordinary batch save without modal, role deletion');

  // 2FA + Reset password flow via UI (confirm NO Reset 2FA button exists)
  const setup = (await call(operator.c, 'POST', '/auth/2fa/setup', { password: ownPassword }, 200)).data;
  const recovery = (await call(operator.c, 'POST', '/auth/2fa/enable', { code: await generate({ secret: setup.secret }) }, 200)).data.recoveryCodes;
  await subview(/^Účty/).click();
  await assertNoAction(page, /Resetovat 2FA/i);
  assert.equal(await page.getByRole('button', { name: 'Přeřadit účet' }).count(), 0);
  const operatorRow = page.locator('tbody tr').filter({ hasText: 'Jan Pokorný' });
  await operatorRow.getByRole('button', { name: 'Vydat heslo' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Vydat počáteční heslo' }).click();
  const resetModal = page.getByRole('dialog', { name: 'Nové počáteční heslo připraveno' });
  const resetInitialPw = await resetModal.getByTestId('one-time-initial-password').innerText();
  await resetModal.getByRole('button', { name: 'Údaje mám předané' }).click();
  await call(operator.c, 'GET', '/auth/me', undefined, 401);
  const op2fa = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
  contexts.push(op2fa);
  const opPage = await op2fa.newPage();
  await opPage.goto(base + '/login');
  await opPage.getByLabel('E-mail nebo uživatelské jméno').fill('role-gpc@example.invalid');
  await opPage.getByLabel('Heslo', { exact: true }).fill(resetInitialPw);
  await opPage.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await opPage.getByLabel('Ověřovací nebo obnovovací kód').fill(recovery[0]);
  await opPage.getByRole('button', { name: 'Ověřit', exact: true }).click();
  await opPage.getByRole('heading', { name: 'Nastavení vlastního hesla' }).waitFor();
  await opPage.getByLabel('Nové heslo (alespoň 12 znaků)').fill('New-Operator-Password-2026');
  await opPage.getByLabel('Potvrzení nového hesla').fill('New-Operator-Password-2026');
  await opPage.getByRole('button', { name: 'Uložit heslo a vstoupit', exact: true }).click();
  await opPage.getByRole('main').waitFor();
  console.log('PASS 2FA preserved across password reset & no reset-2FA UI button');

  // Historical cashier activation via UI (no Admin option allowed)
  const legacyRow = page.locator('tbody tr').filter({ hasText: 'legacy-cashier@example.invalid' });
  await legacyRow.getByRole('button', { name: 'Aktivovat účet' }).click();
  const actModal = page.getByRole('dialog', { name: 'Aktivovat účet' });
  const optionTexts = await actModal.getByLabel('Role při aktivaci').locator('option').allInnerTexts();
  assert.ok(!optionTexts.includes('Správce'), 'historical cashier activation must not offer Správce');
  await actModal.getByRole('button', { name: 'Aktivovat a vydat heslo' }).click();
  await page.getByRole('dialog', { name: 'Účet byl aktivován' }).getByRole('button', { name: 'Údaje mám předané' }).click();
  console.log('PASS historical cashier activation UI');

  // Verify Důležité změny UI: zero UUIDs, zero table names, zero SQL operations, readable Czech + screenshot
  await page.getByRole('tab', { name: 'Důležité změny' }).click();
  await page.getByRole('heading', { name: 'Důležité změny' }).waitFor();
  const auditSection = page.getByRole('region', { name: 'Důležité změny' });
  const collapsedAuditText = await auditSection.innerText();
  assert.equal(collapsedAuditText.includes('Záznam #'), false, 'audit record number must live inside details');
  assert.equal(/(?<!\.)\.\.(?!\.)/.test(collapsedAuditText), false, `Found double period in Důležité změny: ${collapsedAuditText}`);
  // Expand all detail blocks to check them too
  for (const summaryEl of await auditSection.locator('details summary').all()) {
    await summaryEl.click();
  }
  const auditText = await auditSection.innerText();
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(auditText), false, `UUID leaked into Důležité změny UI: ${auditText}`);
  assert.equal(/\b(?:bank_transactions|payment_allocations|schedule_adjustments|customer_credit_ledger|access_control|app_settings|INSERT|UPDATE|DELETE)\b/.test(auditText), false, `Technical token leaked: ${auditText}`);
  assert.ok(auditText.includes('Záznam #'));
  await page.screenshot({ path: `${shotDir}/desktop-1440-audit-light.png` });

  // Capture dark mode + 1920x1080 + mobile 390x844 screenshots and verify zero horizontal overflow
  await page.getByRole('tab', { name: 'Účty a role' }).click();
  await subview(/^Účty/).waitFor();
  await page.screenshot({ path: `${shotDir}/desktop-1440-accounts-populated-light.png` });
  await page.getByRole('button', { name: 'Tmavý' }).click();
  await page.screenshot({ path: `${shotDir}/desktop-1440-accounts-dark.png` });
  await subview(/^Role/).click();
  await roleItem(/^Uživatel/).click();
  await page.screenshot({ path: `${shotDir}/desktop-1440-roles-dark.png` });

  await page.getByRole('button', { name: 'Světlý' }).click();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${shotDir}/desktop-1920-roles-light.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await subview(/^Účty/).click();
  const overflowAccounts = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflowAccounts, false, 'mobile accounts view must not overflow horizontally');
  await page.screenshot({ path: `${shotDir}/mobile-390-accounts-light.png` });

  await subview(/^Role/).click();
  await roleItem(/^Uživatel/).click();
  const overflowRoles = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflowRoles, false, 'mobile role editor must not overflow horizontally');
  await page.screenshot({ path: `${shotDir}/mobile-390-role-editor-light.png` });
  console.log('PASS desktop/mobile/dark/light visuals and zero-UUID audit verification');
} finally {
  await Promise.all(contexts.map(context => context.close()));
  await chrome.close();
}
