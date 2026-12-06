import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from '../../node_modules/fflate/esm/index.mjs';
import { generate } from 'otplib';
const playwrightMod = await import(process.env.PLAYWRIGHT_MODULE || '/home/coder/node_modules/playwright/index.js');
const chromium = playwrightMod.chromium ?? playwrightMod.default?.chromium;

const base = process.env.AUDIT_BROWSER_BASE || 'http://127.0.0.1:3010';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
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

async function chooseSelect(targetPage, combobox, value) {
  await combobox.click();
  await targetPage.getByRole('listbox').locator(`[data-value=${JSON.stringify(String(value))}]`).click();
}

async function createAndActivateUser(email, fullName, roleId, finalPassword = ownPassword) {
  await subview(/^Účty/).click();
  await page.getByRole('button', { name: 'Přidat účet' }).click();
  const drawer = page.getByRole('dialog', { name: 'Přidat účet' });
  await drawer.waitFor();
  await drawer.getByLabel('Jméno').fill(fullName);
  await drawer.getByLabel('E-mail (přihlašovací údaj)').fill(email);
  await chooseSelect(page, drawer.getByLabel('Role'), roleId);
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
  await page.goto(base + '/settings?tab=backup');
  const downloadLabel = 'Stáhnout dlužníky do Excelu';
  const download = page.getByRole('button', { name: downloadLabel, exact: true });
  const backup = await api('GET', '/settings/backup-status', undefined, 200);
  await page.getByRole('heading', { name: 'Zálohy', exact: true }).waitFor();
  if (backup.data?.filename) {
    const historyRegion = page.getByLabel('Historie záloh');
    await historyRegion.locator('tbody tr').first().waitFor();
    await historyRegion.getByText('Automatická', { exact: true }).first().waitFor();
    const pending = page.waitForEvent('download');
    await historyRegion.getByRole('button', { name: /^Stáhnout/ }).first().click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), backup.data.filename);
    const zip = readFileSync(await file.path());
    assert.equal(zip.length, backup.data.size);
    if (backup.data.failure) assert.match(await page.getByRole('alert').innerText(), /Selhání/);
    const members = unzipSync(zip);
    assert.ok(members['database.dump']);
    assert.ok(members['manifest.json']);
    const manifest = JSON.parse(strFromU8(members['manifest.json']));
    const expectedDumpSha = manifest.format === 'rental-full-zip-v2' ? manifest.database.sha256 : manifest.sha256;
    assert.equal(createHash('sha256').update(members['database.dump']).digest('hex'), expectedDumpSha);
    const audit = await api('GET', '/access/audit?q=' + encodeURIComponent('Stažení zálohy'), undefined, 200);
    assert.ok(audit.data.items.some(event => event.title === 'Stažení zálohy'));
    console.log('PASS ZIP download, actual size, internal checksum and audit event');
  }

  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const firstDayTwoMonthsAgo = new Date(now.slice(0, 7) + '-01T12:00:00Z');
  firstDayTwoMonthsAgo.setUTCMonth(firstDayTwoMonthsAgo.getUTCMonth() - 2);
  const startDateTwoMonthsAgo = firstDayTwoMonthsAgo.toISOString().slice(0, 10);
  const firstDay = new Date(now.slice(0, 7) + '-01T12:00:00Z');
  firstDay.setUTCMonth(firstDay.getUTCMonth() - 1);
  const startDate = firstDay.toISOString().slice(0, 10);
  const lastDay = new Date(now.slice(0, 7) + '-01T12:00:00Z');
  lastDay.setUTCDate(0);
  const endDate = lastDay.toISOString().slice(0, 10);
  const buyer = 'Kontrola exportu ' + Date.now().toString().slice(-7);
  let archivedDebtorId;
  let mixedEquipmentCode = '';
  const archivedDebtorName = 'Historický archivovaný dlužník ' + buyer.slice(-7);
  for (let i = 0; i < 9; i++) {
    const customer = (await api('POST', '/customers', {
      name: i < 7 ? buyer + ' ' + i : i === 8 ? archivedDebtorName : 'Mimo filtr ' + buyer.slice(-7),
      phone: i === 0 ? '+420 777 654 321' : '',
      email: i === 0 ? 'dluznik0@example.invalid' : '',
      variableSymbol: '00' + buyer.slice(-7) + i,
    }, 201)).data;
    const equipment = (await api('POST', '/equipment', { name: 'Export test ' + i, type: 'QA' }, 201)).data;
    if (i === 0) {
      mixedEquipmentCode = equipment.internalCode;
      // 2 overdue months (each 650 Kč -> 1300 Kč), partial payment 300 Kč -> 1000 Kč overdue remaining
      const overdueRental = (await api('POST', '/rentals', {
        customerId: customer.id,
        equipmentId: equipment.id,
        startDate: startDateTwoMonthsAgo,
        endDate,
        monthlyPrice: 650,
        firstMonthMode: 'full',
        billingDayInMonth: 15,
      }, 201)).data;
      const oldestSchedule = [...overdueRental.schedules].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      await api('POST', '/finance/cash-payments', {
        customerId: customer.id,
        items: [{ scheduleId: oldestSchedule.id, amount: '300' }],
        paymentDate: now,
      }, 201);
      // 1 in-term schedule (500 Kč)
      const second = (await api('POST', '/equipment', { name: 'Export mixed', type: 'QA' }, 201)).data;
      const rental = (await api('POST', '/rentals', { customerId: customer.id, equipmentId: second.id, startDate: now, monthlyPrice: 500, firstMonthMode: 'full', billingDayInMonth: 28 }, 201)).data;
      await api('PUT', '/finance/schedules/' + rental.schedules[0].id, { dueDate: now }, 200);
    } else {
      const createdRental = (await api('POST', '/rentals', { customerId: customer.id, equipmentId: equipment.id, startDate, endDate, monthlyPrice: 100, billingDayInMonth: 28 }, 201)).data;
      if (i === 6) {
        await api('PATCH', `/rentals/${createdRental.rental.id}/return`, { returnedAt: endDate, settlementMode: 'end_of_month', note: 'Ukončeno pro stav Neaktivní' }, 200);
      }
    }
    if (i === 8) archivedDebtorId = customer.id;
  }

  // Model a legacy archived customer with a balance. The current API prevents this transition.
  const customerList = url => url.pathname === '/api/customers';
  await page.route(customerList, async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch();
    const body = await response.json();
    body.data = body.data.flatMap(customer => customer.id !== archivedDebtorId ? [customer]
      : url.searchParams.has('includeArchived') ? [{ ...customer, isArchived: true, status: 'inactive' }] : []);
    await route.fulfill({ response, json: body });
  });

  await page.goto(base + '/dashboard');
  await page.getByRole('button', { name: /^Po splatnosti/ }).first().click();
  await page.waitForURL(/\/customers\?debt=overdue$/);
  const search = page.getByRole('searchbox', { name: /Hledat zákazníka, telefon/ });
  const status = page.getByLabel('Filtrovat podle stavu zákazníka');
  const cards = page.getByRole('group', { name: 'Filtrovat zákazníky podle pohledávek' });
  const cardNames = { overdue: /^Po splatnosti/, inTerm: /^V termínu/, all: /^Pohledávky celkem/, general: /^(?:Všichni zákazníci|Aktivní zákazníci|Neaktivní zákazníci|Archivovaní zákazníci)/ };
  const card = state => cards.getByRole('button', { name: cardNames[state] });
  const selectFilter = async state => {
    await card(state).click();
    await cards.getByRole('button', { name: cardNames[state], pressed: true }).waitFor();
  };
  const rows = page.locator('.customer-list-table tbody tr[id^="customer-row-"]');
  const mixed = rows.filter({ hasText: buyer + ' 0' });
  const money = label => Number(label.replace(/[^0-9]/g, ''));
  const cardAmounts = async () => Promise.all([
    card('overdue').locator('.kpi-sub').innerText().then(money),
    card('inTerm').locator('.kpi-sub').innerText().then(money),
    card('all').locator('.kpi-value').innerText().then(money),
  ]);

  const readXlsx = async (targetPage = page, targetDownload = download) => {
    const pending = targetPage.waitForEvent('download');
    await targetDownload.click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), 'dluznici_' + now + '.xlsx');
    const workbook = unzipSync(readFileSync(await file.path()));
    const sharedStringsXml = strFromU8(workbook['xl/sharedStrings.xml']);
    const sharedStrings = Array.from(sharedStringsXml.matchAll(/<si>([\s\S]*?)<\/si>/g), m =>
      Array.from(m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), t =>
        t[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"),
      ).join(''),
    );
    const parseCells = xml => {
      const cells = new Map();
      for (const m of xml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = m[1].match(/r="([A-Z]+\d+)"/)?.[1];
        if (!ref) continue;
        const type = m[1].match(/t="([^"]+)"/)?.[1] ?? 'n';
        const raw = (m[2] ?? '').match(/<v>([\s\S]*?)<\/v>/)?.[1];
        cells.set(ref, raw === undefined ? null : type === 's' ? (sharedStrings[Number(raw)] ?? '') : Number(raw));
      }
      return cells;
    };
    const sheet1Xml = strFromU8(workbook['xl/worksheets/sheet1.xml']);
    const sheet2Xml = strFromU8(workbook['xl/worksheets/sheet2.xml']);
    return {
      workbookXml: strFromU8(workbook['xl/workbook.xml']),
      stylesXml: strFromU8(workbook['xl/styles.xml']),
      xml: sheet1Xml,
      sheet2Xml,
      sheet1: parseCells(sheet1Xml),
      sheet2: parseCells(sheet2Xml),
      strings: sharedStringsXml,
    };
  };
  const assertTotals = (xml, row, amounts) => {
    for (const [index, column] of ['E', 'F', 'G'].entries()) {
      assert.match(xml, new RegExp('<c[^>]*r="' + column + row + '"[^>]*><v>' + amounts[index] + '</v></c>'));
    }
  };

  await download.waitFor();
  assert.equal(await page.getByRole('link', { name: 'Dlužníci', exact: true }).count(), 0);
  assert.equal(await page.locator('.customer-list-panel table').count(), 1);
  await search.fill('00' + buyer.slice(-7) + '0');
  assert.equal(await page.locator('#customer-debt-export-scope').count(), 0);
  for (const state of ['overdue', 'inTerm', 'all', 'general']) {
    await selectFilter(state);
    await mixed.waitFor();
    assert.equal(await rows.count(), 1);
    assert.equal(money(await mixed.locator('[data-label="Pohledávky"]').innerText()), 1500);
    const amounts = await cardAmounts();
    assert.deepEqual(amounts, [1000, 500, 1500]);
    const xlsx = await readXlsx();
    assert.match(xlsx.workbookXml, /name="Dlužníci"/);
    assert.match(xlsx.workbookXml, /name="Rozpis pohledávek"/);
    // Sheet 1: 1 customer row (row 5) + Celkem (row 6), phone right after name, overdue reminder = 1000 only
    assert.equal(xlsx.sheet1.get('A5'), buyer + ' 0');
    assert.equal(xlsx.sheet1.get('B5'), '+420 777 654 321');
    assert.equal(xlsx.sheet1.get('C5'), 'dluznik0@example.invalid');
    assert.equal(xlsx.sheet1.get('D5'), '00' + buyer.slice(-7) + '0');
    assertTotals(xlsx.xml, 5, amounts);
    assertTotals(xlsx.xml, 6, amounts);
    // Sheet 2: 3 open schedules (rows 2, 3, 4) + Celkem (row 5)
    assert.equal(xlsx.sheet2.get('G2'), 'Po splatnosti');
    assert.equal(xlsx.sheet2.get('K2'), 300);
    assert.equal(xlsx.sheet2.get('L2'), 350);
    assert.equal(xlsx.sheet2.get('E2'), mixedEquipmentCode);
    assert.equal(xlsx.sheet2.get('G3'), 'Po splatnosti');
    assert.equal(xlsx.sheet2.get('L3'), 650);
    assert.equal(xlsx.sheet2.get('G4'), 'Ve lhůtě');
    assert.equal(xlsx.sheet2.get('H4'), 0);
    assert.equal(xlsx.sheet2.get('L4'), 500);
    assert.equal(xlsx.sheet2.get('A5'), 'Celkem');
    assert.equal(xlsx.sheet2.get('I5'), 1800);
    assert.equal(xlsx.sheet2.get('J5'), 0);
    assert.equal(xlsx.sheet2.get('K5'), 300);
    assert.equal(xlsx.sheet2.get('L5'), 1500);
    assert.match(xlsx.xml, /<autoFilter ref="A4:I5"\/>/);
    assert.match(xlsx.sheet2Xml, /<autoFilter ref="A1:L4"\/>/);
  }
  await search.fill('neznamy-dluznik-000');
  await page.getByText('Zadaným filtrům neodpovídá žádný zákazník.').waitFor();
  assert.ok(await download.isDisabled());

  await search.fill(buyer);
  await selectFilter('inTerm');
  await mixed.waitFor();
  assert.equal(await rows.count(), 1);
  await selectFilter('overdue');
  await page.getByRole('button', { name: 'Následující stránka' }).click();
  await page.getByRole('button', { name: 'Stránka 2' }).waitFor();
  const { xml, strings } = await readXlsx();
  assert.ok(strings.includes('Po splatnosti · Všechny stavy · ' + buyer));
  assert.doesNotMatch(strings, /Mimo filtr/);
  assert.equal((strings.match(new RegExp(buyer + ' [0-6]', 'g')) || []).length, 7);
  assert.ok(strings.includes('00' + buyer.slice(-7) + '0'));
  assertTotals(xml, 12, await cardAmounts());

  await selectFilter('general');
  await chooseSelect(page, status, 'inactive');
  await rows.filter({ hasText: buyer + ' 6' }).waitFor();
  assert.equal(await rows.count(), 1);
  const inactiveXlsx = await readXlsx();
  assert.match(inactiveXlsx.strings, /Všechny dluhy · Neaktivní/);
  assertTotals(inactiveXlsx.xml, 6, [100, 0, 100]);

  await chooseSelect(page, status, 'active');
  await search.fill(archivedDebtorName);
  await page.getByText('Zadaným filtrům neodpovídá žádný zákazník.').waitFor();
  assert.ok(await download.isDisabled());
  await chooseSelect(page, status, 'archived');
  await rows.filter({ hasText: archivedDebtorName }).waitFor();
  const archive = await readXlsx();
  assert.ok(archive.strings.includes(archivedDebtorName));
  assertTotals(archive.xml, 6, [100, 0, 100]);
  await page.unroute(customerList);

  for (const debt of ['', 'overdue', 'inTerm', 'all']) {
    await page.goto(base + '/customers?tab=debtors' + (debt ? '&debt=' + debt : ''));
    await page.waitForURL(base + '/customers?debt=' + (debt || 'overdue'));
    await cards.getByRole('button', { name: cardNames[debt || 'overdue'], pressed: true }).waitFor();
  }
  await page.goto(base + '/customers?debt=overdue');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await download.waitFor();
    const action = await download.boundingBox();
    assert.ok(action.x >= 0 && action.x + action.width <= width);
    assert.equal(await page.locator('main').evaluate(main => main.scrollWidth - main.clientWidth), 0);
    if (process.env.AUDIT_SCREENSHOT_DIR) await page.screenshot({ path: shotDir + '/customers-export-' + width + '.png', fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log('PASS customer cards, mixed debt 1000 + 500, search/status/archive, XLSX totals/all pages, legacy URLs and desktop/mobile layout');

  const exportRole = (await api('POST', '/access/roles', {
    name: 'Audit export', permissions: ['overview', 'customers.read', 'schedules.read', 'debtors.export'],
  }, 201)).data;
  await page.goto(base + '/settings?tab=access');
  const operatorRole = await createAndActivateUser('export-role@example.invalid', 'Export obsluha', exportRole.id);
  await operatorRole.p.goto(base + '/customers');
  const operatorDownload = operatorRole.p.getByRole('button', { name: downloadLabel, exact: true });
  await operatorDownload.waitFor();
  await operatorRole.p.getByRole('searchbox', { name: /Hledat zákazníka, telefon/ }).fill('00' + buyer.slice(-7) + '0');
  const operatorXlsx = await readXlsx(operatorRole.p, operatorDownload);
  assert.equal(operatorXlsx.sheet1.get('A5'), buyer + ' 0');
  assert.equal(operatorXlsx.sheet2.get('D2'), undefined, 'Device name must not leak without devices.read');
  assert.equal(operatorXlsx.sheet2.get('E2'), undefined, 'Device code must not leak without devices.read');
  await call(operatorRole.c, 'GET', '/settings/backup-status', undefined, 403);
  await call(operatorRole.c, 'GET', '/settings/backup-download', undefined, 403);
  await call(operatorRole.c, 'POST', '/settings/backup-create', undefined, 403);
  await call(operatorRole.c, 'POST', '/settings/backup-verify-restore', { uploadToken: '0'.repeat(32) }, 403);
  await call(operatorRole.c, 'DELETE', '/settings/backup-upload/' + '0'.repeat(32), undefined, 403);
  console.log('PASS delegated export access (hiding device details without devices.read) and administrator-only backup status');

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
  await reader.p.goto(base + '/dashboard');
  await assertNoAction(reader.p, /Stáhnout dlužníky do Excelu/);
  await call(reader.c, 'GET', '/settings/backup-status', undefined, 403);
  console.log('PASS viewer projection & PPD preview');

  // Delete used role modal -> navigate to filtered accounts -> ordinary batch role change WITHOUT confirmation -> delete role
  await subview(/^Role/).click();
  await roleItem(/^Náhled plateb/).click();
  await editorForm.getByRole('button', { name: 'Smazat roli' }).click();
  await page.getByRole('dialog', { name: /Roli „Náhled plateb“ nelze smazat/ }).waitFor();
  await page.getByRole('button', { name: 'Přejít na dotčené účty' }).click();
  await chooseSelect(page, page.getByLabel('Role účtu Petra Čtenářová'), 'user');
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
  await actModal.getByLabel('Role při aktivaci').click();
  const optionTexts = await page.getByRole('listbox').getByRole('option').allInnerTexts();
  assert.ok(optionTexts.length >= 1, 'activation role selector must list selectable roles');
  assert.ok(!optionTexts.includes('Správce'), 'historical cashier activation must not offer Správce');
  await page.keyboard.press('Escape');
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
