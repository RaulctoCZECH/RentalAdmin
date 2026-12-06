import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { parseWorkbook } from './xlsxTestHelper.mjs';

const playwrightMod = await import(process.env.PLAYWRIGHT_MODULE || '/home/coder/node_modules/playwright/index.js');
const chromium = playwrightMod.chromium ?? playwrightMod.default?.chromium;

const base = process.env.AUDIT_BROWSER_BASE || 'http://127.0.0.1:3010';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base + '/audit-harness').then((res) => res.json())).protocol, 'release-audit-v1');

const shotDir = process.env.AUDIT_SCREENSHOT_DIR || '/tmp/work-exports-verify';
mkdirSync(shotDir, { recursive: true });

const chrome = await chromium.launch({
  executablePath: process.env.AUDIT_CHROME || '/home/coder/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--no-sandbox'],
});

const contexts = [];
const ownPassword = 'Synthetic-exports-test-phrase-99';

async function call(context, method, path, data, expected) {
  const response = await context.request.fetch(base + '/api' + path, {
    method,
    ...(data !== undefined ? { data } : {}),
    headers: { 'idempotency-key': crypto.randomUUID() },
  });
  const body = await response.json();
  if (expected !== undefined) {
    assert.equal(response.status(), expected, `${method} ${path} -> ${JSON.stringify(body.error)}`);
  }
  return { status: response.status(), data: body.data, error: body.error };
}

async function chooseSelect(targetPage, combobox, value) {
  await combobox.click();
  await targetPage.getByRole('listbox').locator(`[data-value=${JSON.stringify(String(value))}]`).click();
}

async function createAndActivateUser(adminPage, email, fullName, roleId) {
  await adminPage.goto(base + '/settings?tab=access');
  await adminPage.getByRole('group', { name: 'Pohled správy přístupu' }).getByRole('button', { name: /^Účty/ }).click();
  await adminPage.getByRole('button', { name: 'Přidat účet' }).click();
  const drawer = adminPage.getByRole('dialog', { name: 'Přidat účet' });
  await drawer.waitFor();
  await drawer.getByLabel('Jméno').fill(fullName);
  await drawer.getByLabel('E-mail (přihlašovací údaj)').fill(email);
  await chooseSelect(adminPage, drawer.getByLabel('Role'), roleId);
  await drawer.getByRole('button', { name: 'Vytvořit účet' }).click();
  const issuedDrawer = adminPage.getByRole('dialog', { name: 'Jednorázové přihlašovací údaje' });
  await issuedDrawer.waitFor();
  const initialPassword = await issuedDrawer.getByTestId('one-time-initial-password').innerText();
  await issuedDrawer.getByRole('button', { name: 'Údaje mám předané' }).click();
  await issuedDrawer.waitFor({ state: 'hidden' });

  const ctx = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
  contexts.push(ctx);
  const p = await ctx.newPage();
  await p.goto(base + '/login');
  await p.getByLabel('E-mail nebo uživatelské jméno').fill(email);
  await p.getByLabel('Heslo', { exact: true }).fill(initialPassword);
  await p.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await p.getByRole('heading', { name: 'Nastavení vlastního hesla' }).waitFor();
  await p.getByLabel('Nové heslo (alespoň 12 znaků)').fill(ownPassword);
  await p.getByLabel('Potvrzení nového hesla').fill(ownPassword);
  await p.getByRole('button', { name: 'Uložit heslo a vstoupit', exact: true }).click();
  await p.getByRole('main').waitFor();
  return { ctx, p };
}

function monthStr(baseYm, deltaMonths) {
  const [y, m] = baseYm.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLastDay(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

async function downloadAndParse(page, button, expectedFilenamePattern) {
  const pending = page.waitForEvent('download');
  await button.click();
  const file = await pending;
  assert.match(file.suggestedFilename(), expectedFilenamePattern);
  const bytes = readFileSync(await file.path());
  return { filename: file.suggestedFilename(), workbook: parseWorkbook(bytes) };
}

function findSheetRow(sheet, colLetter, expectedValue, startRow = 1) {
  for (let row = startRow; row <= 200; row++) {
    const cell = sheet.cells.get(`${colLetter}${row}`);
    if (cell && cell.value === expectedValue) return row;
  }
  return null;
}

async function assertToolbarLayoutNoOverlap(page, buttonLocator, width) {
  await page.setViewportSize({ width, height: 900 });
  await buttonLocator.waitFor();
  const mainOverflow = await page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.equal(mainOverflow, 0, `Horizontal overflow ${mainOverflow}px at viewport ${width}`);

  assert.equal(await page.locator('#customer-debt-export-scope, #payments-export-scope, #devices-export-scope').count(), 0);

  const btnBox = await buttonLocator.boundingBox();
  assert.ok(btnBox, 'Export button must have bounding box');
  assert.ok(btnBox.x >= 0 && btnBox.x + btnBox.width <= width, `Button outside ${width}px viewport: ${JSON.stringify(btnBox)}`);

  const filterBoxes = await page.locator('.workspace-table-filters > :not(.workspace-export-action)').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
    }),
  );
  for (const fb of filterBoxes) {
    const overlaps = !(btnBox.x + btnBox.width <= fb.x + 1 || fb.right <= btnBox.x + 1 || btnBox.y + btnBox.height <= fb.y + 1 || fb.bottom <= btnBox.y + 1);
    assert.equal(overlaps, false, `Export button overlaps filter control at ${width}px: btn=${JSON.stringify(btnBox)} vs filter=${JSON.stringify(fb)}`);
  }
}

try {
  const admin = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
  contexts.push(admin);
  const page = await admin.newPage();
  page.setDefaultTimeout(20000);
  const api = (method, path, data, expected) => call(admin, method, path, data, expected);

  await page.goto(base + '/audit-login');

  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const currentYm = now.slice(0, 7);
  const prevYm = monthStr(currentYm, -1);
  const prevMonthDate = `${prevYm}-15`;
  const tag = Date.now().toString().slice(-6);
  const payTag = `PAY${tag}`;

  // -------------------------------------------------------------------------
  // 1. Seed Debtors scenario: gap + consecutive overdue months + partial payment + in-term + extra pages
  // -------------------------------------------------------------------------
  const mixedDebtor = (await api('POST', '/customers', {
    name: `Dlužník Mezera ${tag}`,
    phone: '+420 777 888 999',
    email: `mezera-${tag}@example.invalid`,
    variableSymbol: `00${tag}1`,
  }, 201)).data;

  // Create isolated earlier overdue month (9 months back, or prev year if Jan-Sep; for 2026-11 -> 2026-02)
  const gapStartYm = currentYm.endsWith('-11') || currentYm.endsWith('-12') ? `${currentYm.slice(0, 4)}-02` : monthStr(currentYm, -5);
  const eqGap = (await api('POST', '/equipment', { name: `Tiskárna Mezera ${tag}`, type: 'Tiskárna', serialNumber: `SN-GAP-${tag}` }, 201)).data;
  const gapRental = (await api('POST', '/rentals', {
    customerId: mixedDebtor.id,
    equipmentId: eqGap.id,
    startDate: `${gapStartYm}-01`,
    endDate: monthLastDay(gapStartYm),
    monthlyPrice: 1000,
    firstMonthMode: 'full',
    billingDayInMonth: 15,
    allowBackfill: true,
  }, 201)).data;
  // Partial payment 300 Kč on gap month -> 700 Kč overdue remaining
  await api('POST', '/finance/cash-payments', {
    customerId: mixedDebtor.id,
    items: [{ scheduleId: gapRental.schedules[0].id, amount: '300' }],
    paymentDate: prevMonthDate,
  }, 201);

  // Create 3 consecutive overdue months (-3..-1): e.g. 2026-08..2026-10 -> srpen–říjen 2026 (3 * 500 = 1500 Kč)
  const consecStartYm = monthStr(currentYm, -3);
  const consecEndYm = monthStr(currentYm, -1);
  const eqConsec = (await api('POST', '/equipment', { name: `Kávovar Řada ${tag}`, type: 'Kávovar', serialNumber: `=SN-${tag}` }, 201)).data;
  await api('POST', '/rentals', {
    customerId: mixedDebtor.id,
    equipmentId: eqConsec.id,
    startDate: `${consecStartYm}-01`,
    endDate: monthLastDay(consecEndYm),
    monthlyPrice: 500,
    firstMonthMode: 'full',
    billingDayInMonth: 15,
  }, 201);

  // Create 1 in-term schedule in current month (600 Kč)
  const eqInTerm = (await api('POST', '/equipment', { name: `Termín Zařízení ${tag}`, type: 'Tiskárna' }, 201)).data;
  const inTermRental = (await api('POST', '/rentals', {
    customerId: mixedDebtor.id,
    equipmentId: eqInTerm.id,
    startDate: now,
    endDate: `${currentYm.slice(0, 4)}-12-31`,
    monthlyPrice: 600,
    firstMonthMode: 'full',
    billingDayInMonth: 28,
  }, 201)).data;
  await api('PUT', `/finance/schedules/${inTermRental.schedules[0].id}`, { dueDate: now }, 200);

  // Add 6 more debtors so /customers has 2 pages
  for (let i = 1; i <= 6; i++) {
    const c = (await api('POST', '/customers', { name: `Další Dlužník ${tag}-${i}`, variableSymbol: `00${tag}9${i}` }, 201)).data;
    const eq = (await api('POST', '/equipment', { name: `Zařízení Page ${tag}-${i}`, type: 'Tiskárna' }, 201)).data;
    await api('POST', '/rentals', {
      customerId: c.id,
      equipmentId: eq.id,
      startDate: `${prevYm}-01`,
      endDate: monthLastDay(prevYm),
      monthlyPrice: 200,
      firstMonthMode: 'full',
      billingDayInMonth: 10,
    }, 201);
  }

  // -------------------------------------------------------------------------
  // 2. Seed Payments & Documents scenario:
  //    - Split bank payment across 2 schedules (1500 Kč)
  //    - Cross-month cancelled cash PPD (issued prevMonthDate 950 Kč, cancelled now in currentYm)
  //    - Valid cash PPD in currentYm with overpayment -> VPD refund in currentYm
  //    - Extra transactions to force Page 2 on /payments
  // -------------------------------------------------------------------------
  const payCust = (await api('POST', '/customers', {
    name: `Klient Platby ${payTag}`,
    phone: '+420 602 111 333',
    variableSymbol: `00${tag}5`,
  }, 201)).data;
  const eqPay = (await api('POST', '/equipment', { name: `Zařízení Platby ${payTag}`, type: 'Plotter' }, 201)).data;
  const payRental = (await api('POST', '/rentals', {
    customerId: payCust.id,
    equipmentId: eqPay.id,
    startDate: `${monthStr(currentYm, -2)}-01`,
    endDate: monthLastDay(currentYm),
    monthlyPrice: 1000,
    firstMonthMode: 'full',
    billingDayInMonth: 15,
  }, 201)).data;
  const paySchedules = [...payRental.schedules].sort((a, b) => a.period.localeCompare(b.period));

  // Split bank transfer (1500 Kč across 2 schedules)
  const splitTxId = `TX-SPLIT-${payTag}`;
  await api('POST', '/finance/transactions', {
    id: splitTxId,
    date: now,
    amount: '1500',
    counterAccount: `777${tag}/0800`,
    counterAccountName: `Plátce Split ${payTag}`,
    vs: `00${tag}5`,
    message: `Split platba ${payTag}`,
    status: 'unassigned',
    paymentType: 'bank',
  }, 201);
  await api('POST', `/finance/payments/${splitTxId}/pair`, {
    customerId: payCust.id,
    allocations: [
      { scheduleId: paySchedules[0].id, amount: 1000 },
      { scheduleId: paySchedules[1].id, amount: 500 },
    ],
    note: 'Rozdělená úhrada dvou měsíců',
  }, 200);

  // Cross-month cancelled cash PPD: issued in prevYm, cancelled today (currentYm)
  const crossPpd = (await api('POST', '/finance/cash-payments', {
    customerId: payCust.id,
    items: [{ scheduleId: paySchedules[1].id, amount: '500' }],
    paymentDate: prevMonthDate,
    note: `Pokladna před měsícem ${payTag}`,
  }, 201)).data;
  await api('POST', `/finance/payments/${crossPpd.id}/cancel`, { note: `Storno přes měsíc ${payTag}` }, 200);

  // Valid cash PPD in currentYm with 400 Kč overpayment into credit -> VPD refund 400 Kč
  await api('POST', '/finance/cash-payments', {
    customerId: payCust.id,
    items: [{ scheduleId: paySchedules[2].id, amount: '800' }],
    directAmount: '1200',
    paymentDate: now,
    note: `Hotovost s přeplatkem ${payTag}`,
  }, 201);
  await api('POST', `/customers/${payCust.id}/credit/refund`, {
    amount: 400,
    paymentMethod: 'cash',
    note: `Vratka VPD ${payTag}`,
  }, 200);

  // Add 4 more bank transactions in currentYm so /payments has 2 pages
  for (let i = 1; i <= 4; i++) {
    await api('POST', '/finance/transactions', {
      id: `TX-EXTRA-${payTag}-${i}`,
      date: now,
      amount: String(100 + i),
      counterAccount: `888${tag}${i}/0100`,
      counterAccountName: `Extra Plátce ${payTag}-${i}`,
      vs: `99${tag}${i}`,
      message: `Extra platba ${payTag}-${i}`,
      status: 'unassigned',
      paymentType: 'bank',
    }, 201);
  }

  // -------------------------------------------------------------------------
  // 3. Seed Devices scenario:
  //    - Stock device, actively rented device, returned-to-stock device, sold device, archived device
  // -------------------------------------------------------------------------
  const devStock = (await api('POST', '/equipment', {
    name: `Zařízení Sklad ${tag}`,
    type: 'Kávovar',
    serialNumber: `SN-STK-${tag}`,
    monthlyPrice: '900',
  }, 201)).data;
  const devReturned = (await api('POST', '/equipment', {
    name: `Zařízení Ukončené ${tag}`,
    type: 'Tiskárna',
    serialNumber: `SN-RET-${tag}`,
    monthlyPrice: '1100',
  }, 201)).data;
  const retRental = (await api('POST', '/rentals', {
    customerId: payCust.id,
    equipmentId: devReturned.id,
    startDate: `${prevYm}-01`,
    endDate: '2027-06-30',
    monthlyPrice: 1100,
    firstMonthMode: 'full',
    billingDayInMonth: 15,
  }, 201)).data;
  await api('PATCH', `/rentals/${retRental.rental.id}/return`, {
    returnedAt: now,
    settlementMode: 'none',
    note: 'Vráceno bez nároku',
  }, 200);

  const devSold = (await api('POST', '/equipment', {
    name: `Zařízení Prodané ${tag}`,
    type: 'Kávovar',
    serialNumber: `SN-SOLD-${tag}`,
    monthlyPrice: '700',
  }, 201)).data;
  await api('PATCH', `/equipment/${devSold.id}/sell`, {
    salePrice: '8500',
    soldToCustomerId: payCust.id,
    soldAt: now,
    paymentMethod: 'bank',
  }, 200);

  const devArchived = (await api('POST', '/equipment', {
    name: `Zařízení Archiv ${tag}`,
    type: 'Plotter',
    monthlyPrice: '500',
  }, 201)).data;
  await api('PATCH', `/equipment/${devArchived.id}/archive`, { reason: 'scrapped_damage' }, 200);

  // =========================================================================
  // VERIFY UI RULES + DOWNLOAD ALL 3 XLSX FILES AS ADMIN
  // =========================================================================

  // Verify no central Exports nav link and no payments export on Customer detail page
  await page.goto(base + '/customers');
  assert.equal(await page.getByRole('link', { name: /Exporty/i }).count(), 0);
  await page.goto(base + `/customers/${mixedDebtor.id}`);
  await page.getByRole('heading', { name: mixedDebtor.name }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Stáhnout platby/i }).count(), 0);

  // --- A) CUSTOMERS / DEBTORS EXPORT ---
  await page.goto(base + '/customers?debt=all');
  const debtorBtn = page.getByRole('button', { name: 'Stáhnout dlužníky do Excelu', exact: true });
  await debtorBtn.waitFor();

  // Check page 2 still exports full filtered dataset
  await page.getByRole('searchbox', { name: /Hledat zákazníka, telefon/ }).fill(tag);
  await page.getByRole('button', { name: 'Následující stránka' }).click();
  await page.getByRole('button', { name: 'Stránka 2' }).waitFor();

  const { workbook: debtorsPage2Wb } = await downloadAndParse(page, debtorBtn, new RegExp(`^dluznici_${now}\\.xlsx$`));
  const [dSheet1, dSheet2] = debtorsPage2Wb.sheets;
  assert.equal(dSheet1.name, 'Dlužníci');
  assert.equal(dSheet2.name, 'Rozpis pohledávek');
  const mixedRow = findSheetRow(dSheet1, 'A', mixedDebtor.name, 5);
  assert.ok(mixedRow, 'Mixed debtor missing from Sheet 1 when exported from page 2');
  assert.equal(dSheet1.cells.get(`B${mixedRow}`)?.value, '+420 777 888 999');
  assert.equal(dSheet1.cells.get(`B${mixedRow}`)?.formatCode, '@');
  assert.equal(dSheet1.cells.get(`C${mixedRow}`)?.value, `mezera-${tag}@example.invalid`);
  assert.equal(dSheet1.cells.get(`D${mixedRow}`)?.value, `00${tag}1`);
  assert.equal(dSheet1.cells.get(`D${mixedRow}`)?.formatCode, '@');
  assert.equal(dSheet1.cells.get(`E${mixedRow}`)?.value, 2200); // 700 + 1500 overdue only
  assert.equal(dSheet1.cells.get(`F${mixedRow}`)?.value, 600);  // in-term
  assert.equal(dSheet1.cells.get(`G${mixedRow}`)?.value, 2800); // total
  // Verify compact period string with gap and consecutive range (when in same year)
  const periodStr = String(dSheet1.cells.get(`H${mixedRow}`)?.value ?? '');
  if (currentYm.endsWith('-11')) {
    assert.equal(periodStr, 'únor 2026, srpen–říjen 2026');
  } else {
    assert.ok(periodStr.includes(', ') || periodStr.includes('–'), `Expected gap/range in overdue periods: ${periodStr}`);
  }
  assert.ok((dSheet1.rowHeights.get(mixedRow) ?? 0) >= 20);

  // Verify empty filter disables debtor export
  await page.getByRole('searchbox', { name: /Hledat zákazníka, telefon/ }).fill(`neexistuje-${tag}`);
  await page.getByText('Zadaným filtrům neodpovídá žádný zákazník.').waitFor();
  assert.ok(await debtorBtn.isDisabled());
  await page.getByRole('button', { name: 'Zrušit filtry' }).click();

  await assertToolbarLayoutNoOverlap(page, debtorBtn, 1440);
  await page.screenshot({ path: `${shotDir}/customers-1440.png` });
  await assertToolbarLayoutNoOverlap(page, debtorBtn, 390);
  await page.screenshot({ path: `${shotDir}/customers-390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log('PASS Customers/Debtors XLSX export (gap+range, page 2, empty disabled, 1440/390 layout)');

  // --- B) PAYMENTS & DOCUMENTS EXPORT ---
  await page.goto(base + '/payments');
  const payBtn = page.getByRole('button', { name: 'Stáhnout platby a doklady do Excelu', exact: true });
  await payBtn.waitFor();
  const payPeriodSelect = page.getByLabel('Rozsah období podle data platby');

  // Filter by payTag so counts & totals are isolated to our newly seeded payments/docs
  await page.getByRole('searchbox', { name: /Hledat platbu/ }).fill(payTag);
  // Go to Page 2 in all-periods (we have 1 split bank + 1 cross PPD + 1 cash + 4 extra bank = 7 bank_tx rows -> 2 pages at pageSize=5)
  await page.getByRole('button', { name: 'Následující stránka' }).click();
  await page.getByRole('button', { name: 'Stránka 2' }).waitFor();

  const { workbook: payAllWb } = await downloadAndParse(page, payBtn, new RegExp(`^platby_a_doklady_${now}\\.xlsx$`));
  const [pAll1, pAll2] = payAllWb.sheets;
  assert.equal(pAll1.name, 'Platby');
  assert.equal(pAll2.name, 'Doklady');
  // 7 bank_transactions + 1 VPD refund = 8 movement rows (rows 6..13), split payment counted ONCE
  assert.equal(pAll1.autoFilter, 'A5:I13');
  const splitRow = findSheetRow(pAll1, 'B', payCust.name, 6);
  assert.ok(splitRow, 'Split bank payment row missing');
  const splitNoteRow = [6, 7, 8, 9, 10, 11, 12, 13].find((r) => String(pAll1.cells.get(`I${r}`)?.value ?? '').includes('Rozděleno na 2 předpisů'));
  assert.ok(splitNoteRow, 'Split payment must appear as a single row noting 2 schedules');
  assert.equal(pAll1.cells.get(`F${splitNoteRow}`)?.value, 1500);

  // Switch to current month -> verify cross-month cancellation & VPD & totals
  await chooseSelect(page, payPeriodSelect, currentYm);
  await page.waitForURL(new RegExp(`month=${currentYm}`));

  const { workbook: payCurrWb } = await downloadAndParse(page, payBtn, new RegExp(`^platby_a_doklady_${currentYm}_${now}\\.xlsx$`));
  const [pCurr1, pCurr2] = payCurrWb.sheets;
  // Valid bank in currentYm: 1500 (split) + (101+102+103+104 = 410) = 1910
  // Valid cash in currentYm: 1200 (PPD with overpayment)
  // Valid cash out in currentYm: -400 (VPD)
  // Net cash = 800, Total valid = 1910 + 800 = 2710; cancelled in currentYm = 0
  const validBankSummaryRow = findSheetRow(pCurr1, 'A', 'Platné bankovní platby', 10);
  assert.ok(validBankSummaryRow);
  assert.equal(pCurr1.cells.get(`E${validBankSummaryRow}`)?.value, 5);
  assert.equal(pCurr1.cells.get(`F${validBankSummaryRow}`)?.value, 1910);
  const validCashInRow = findSheetRow(pCurr1, 'A', 'Platné hotovostní příjmy (PPD)', 10);
  assert.equal(pCurr1.cells.get(`E${validCashInRow}`)?.value, 1);
  assert.equal(pCurr1.cells.get(`F${validCashInRow}`)?.value, 1200);
  const validCashOutRow = findSheetRow(pCurr1, 'A', 'Platné hotovostní výdeje (VPD)', 10);
  assert.equal(pCurr1.cells.get(`E${validCashOutRow}`)?.value, 1);
  assert.equal(pCurr1.cells.get(`F${validCashOutRow}`)?.value, -400);
  const totalMovRow = findSheetRow(pCurr1, 'A', 'Platné pohyby celkem', 10);
  assert.equal(pCurr1.cells.get(`F${totalMovRow}`)?.value, 2710);

  // Sheet 2 Doklady in currentYm MUST include: valid PPD (1200), valid VPD (400), AND cross-month cancelled PPD (500) in Stornované PPD (never in Platné PPD!)
  const cancelledDocRow = findSheetRow(pCurr2, 'F', 'Stornováno', 6);
  assert.ok(cancelledDocRow, 'Cross-month cancelled PPD must appear on Doklady in cancellation month');
  assert.equal(pCurr2.cells.get(`E${cancelledDocRow}`)?.value, 500);
  assert.match(String(pCurr2.cells.get(`H${cancelledDocRow}`)?.value), new RegExp(`Storno dokladu ${crossPpd.receiptNumber}.*provedeno dne`));
  const docValidPpdRow = findSheetRow(pCurr2, 'A', 'Platné PPD', 8);
  assert.equal(pCurr2.cells.get(`E${docValidPpdRow}`)?.value, 1200);
  const docValidVpdRow = findSheetRow(pCurr2, 'A', 'Platné VPD', 8);
  assert.equal(pCurr2.cells.get(`E${docValidVpdRow}`)?.value, 400);
  const docCancelledPpdRow = findSheetRow(pCurr2, 'A', 'Stornované PPD (mimo platné součty)', 8);
  assert.equal(pCurr2.cells.get(`E${docCancelledPpdRow}`)?.value, 500);

  // Switch to previous month -> cancelled PPD appears on Platby in informative cancelled row ONLY (never valid cash in!)
  await chooseSelect(page, payPeriodSelect, prevYm);
  const { workbook: payPrevWb } = await downloadAndParse(page, payBtn, new RegExp(`^platby_a_doklady_${prevYm}_${now}\\.xlsx$`));
  const [pPrev1] = payPrevWb.sheets;
  const prevCashInRow = findSheetRow(pPrev1, 'A', 'Platné hotovostní příjmy (PPD)', 7);
  assert.equal(pPrev1.cells.get(`F${prevCashInRow}`)?.value, 0);
  const prevCancelledRow = findSheetRow(pPrev1, 'A', 'Stornované hotovostní příjmy (informativně)', 7);
  assert.equal(pPrev1.cells.get(`E${prevCancelledRow}`)?.value, 1);
  assert.equal(pPrev1.cells.get(`F${prevCancelledRow}`)?.value, 500);

  // Empty search disables Payments export
  await page.getByRole('searchbox', { name: /Hledat platbu/ }).fill(`neexistuje-${tag}`);
  await page.getByRole('cell').getByText(/Žádná platba neodpovídá aktivním filtrům/).waitFor();
  assert.ok(await payBtn.isDisabled());
  await page.getByRole('button', { name: 'Zrušit filtry' }).first().click();
  await page.getByRole('button', { name: 'Zrušit filtry' }).first().waitFor({ state: 'hidden' });

  await assertToolbarLayoutNoOverlap(page, payBtn, 1440);
  await page.screenshot({ path: `${shotDir}/payments-1440.png` });
  await assertToolbarLayoutNoOverlap(page, payBtn, 390);
  await page.screenshot({ path: `${shotDir}/payments-390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log('PASS Payments & Documents XLSX export (split, VPD, cross-month storno, page 2, empty disabled, 1440/390 layout)');

  // --- C) DEVICES EXPORT ---
  await page.goto(base + '/devices');
  const devBtn = page.getByRole('button', { name: 'Stáhnout zařízení do Excelu', exact: true });
  await devBtn.waitFor();

  // Filter by tag on "Všechna aktivní", go to page 2, export all matching active/stock devices
  await page.getByRole('searchbox', { name: 'Hledat zařízení' }).fill(tag);
  await page.getByRole('button', { name: 'Následující stránka' }).click();
  await page.getByRole('button', { name: 'Stránka 2' }).waitFor();

  const { workbook: devActiveWb } = await downloadAndParse(page, devBtn, new RegExp(`^zarizeni_aktivni_${now}\\.xlsx$`));
  const [devSheet] = devActiveWb.sheets;
  assert.equal(devSheet.name, 'Zařízení');
  // Returned device must show Skladem with empty tenant, empty start, empty planned end, empty rent!
  const retRow = findSheetRow(devSheet, 'B', devReturned.name, 5);
  assert.ok(retRow, 'Returned-to-stock device must appear in Všechna aktivní export from page 2');
  assert.equal(devSheet.cells.get(`E${retRow}`)?.value, 'Skladem');
  assert.equal(devSheet.cells.get(`F${retRow}`), undefined);
  assert.equal(devSheet.cells.get(`G${retRow}`), undefined);
  assert.equal(devSheet.cells.get(`H${retRow}`), undefined);
  assert.equal(devSheet.cells.get(`I${retRow}`), undefined);
  // Stock device: DB stores generated internalCode (EQ-XXXX as explicit text '@'); serialNumber is absent so col D stays blank
  const stkRow = findSheetRow(devSheet, 'B', devStock.name, 5);
  assert.ok(stkRow);
  assert.equal(devSheet.cells.get(`A${stkRow}`)?.value, devStock.internalCode);
  assert.equal(devSheet.cells.get(`A${stkRow}`)?.formatCode, '@');
  assert.equal(devSheet.cells.get(`D${stkRow}`), undefined);
  assert.equal(devSheet.cells.get(`E${stkRow}`)?.value, 'Skladem');
  // Actively rented device eqInTerm (with planned endDate)
  const rentedRow = findSheetRow(devSheet, 'B', eqInTerm.name, 5);
  assert.ok(rentedRow);
  assert.equal(devSheet.cells.get(`E${rentedRow}`)?.value, 'V pronájmu');
  assert.equal(devSheet.cells.get(`F${rentedRow}`)?.value, mixedDebtor.name);
  assert.equal(devSheet.cells.get(`I${rentedRow}`)?.value, 600);

  // Switch to KPI view "V pronájmu" + search tag -> export ONLY rented matching devices
  const rentedTabBtn = page.getByRole('group', { name: 'Filtrovat zařízení podle stavu' }).getByRole('button', { name: /^V pronájmu/ });
  await rentedTabBtn.click();
  await page.getByRole('group', { name: 'Filtrovat zařízení podle stavu' }).getByRole('button', { name: /^V pronájmu/, pressed: true }).waitFor();
  const { workbook: devRentedWb } = await downloadAndParse(page, devBtn, new RegExp(`^zarizeni_v_pronajmu_${now}\\.xlsx$`));
  const [rentedOnlySheet] = devRentedWb.sheets;
  assert.equal(findSheetRow(rentedOnlySheet, 'B', devStock.name, 5), null);
  assert.equal(findSheetRow(rentedOnlySheet, 'B', devReturned.name, 5), null);
  assert.ok(findSheetRow(rentedOnlySheet, 'B', eqInTerm.name, 5));

  // Sold & Archived tabs
  await page.getByRole('group', { name: 'Filtrovat zařízení podle stavu' }).getByRole('button', { name: /^Prodáno/ }).click();
  const { workbook: devSoldWb } = await downloadAndParse(page, devBtn, new RegExp(`^zarizeni_prodano_${now}\\.xlsx$`));
  assert.equal(devSoldWb.sheets[0].cells.get('E5')?.value, 'Prodáno');

  await page.getByRole('group', { name: 'Filtrovat zařízení podle stavu' }).getByRole('button', { name: /^Archiv/ }).click();
  const { workbook: devArchWb } = await downloadAndParse(page, devBtn, new RegExp(`^zarizeni_archiv_${now}\\.xlsx$`));
  assert.equal(devArchWb.sheets[0].cells.get('E5')?.value, 'Vyřazeno');

  // Empty search disables Devices export
  await page.getByRole('searchbox', { name: 'Hledat zařízení' }).fill(`neexistuje-${tag}`);
  await page.getByRole('cell').getByText('Nenalezena žádná zařízení vyhovující zadaným filtrům.').waitFor();
  assert.ok(await devBtn.isDisabled());
  await page.getByRole('button', { name: 'Zrušit filtry' }).first().click();
  await page.getByRole('button', { name: 'Zrušit filtry' }).first().waitFor({ state: 'hidden' });

  await assertToolbarLayoutNoOverlap(page, devBtn, 1440);
  await page.screenshot({ path: `${shotDir}/devices-1440.png` });
  await assertToolbarLayoutNoOverlap(page, devBtn, 390);
  await page.screenshot({ path: `${shotDir}/devices-390.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log('PASS Devices XLSX export (stock, rented, returned-to-stock, sold, archived, V pronájmu+search, page 2, 1440/390 layout)');

  // =========================================================================
  // 4. RESTRICTED PERMISSION ROLES
  // =========================================================================
  // Role 1: Payments-only
  const payOnlyRole = (await api('POST', '/access/roles', {
    name: `Jen platby ${tag}`,
    permissions: ['payments.read'],
  }, 201)).data;
  const payUser = await createAndActivateUser(page, `pay-only-${tag}@example.invalid`, 'Jen Platby', payOnlyRole.id);
  await call(payUser.ctx, 'GET', '/customers', undefined, 403);
  await call(payUser.ctx, 'GET', '/equipment', undefined, 403);
  await call(payUser.ctx, 'GET', '/finance/refunds', undefined, 200);
  await payUser.p.goto(base + '/payments');
  const restrictedPayBtn = payUser.p.getByRole('button', { name: 'Stáhnout platby a doklady do Excelu', exact: true });
  await restrictedPayBtn.waitFor();
  await payUser.p.getByRole('searchbox', { name: /Hledat platbu/ }).fill(payTag);
  await payUser.p.locator('table tbody').getByText(`Plátce Split ${payTag}`).first().waitFor();
  const { workbook: restrictedPayWb } = await downloadAndParse(payUser.p, restrictedPayBtn, /\.xlsx$/);
  assert.ok(restrictedPayWb.sheets[0].cells.get('A6'));
  assert.equal(await payUser.p.getByRole('button', { name: /Stáhnout dlužníky/i }).count(), 0);
  assert.equal(await payUser.p.getByRole('button', { name: /Stáhnout zařízení/i }).count(), 0);

  // Role 2: Devices-only (NO rentals.read, NO customers.read -> must NOT leak tenant names or rental dates!)
  const devOnlyRole = (await api('POST', '/access/roles', {
    name: `Jen zařízení ${tag}`,
    permissions: ['devices.read'],
  }, 201)).data;
  const devUser = await createAndActivateUser(page, `dev-only-${tag}@example.invalid`, 'Jen Zařízení', devOnlyRole.id);
  await call(devUser.ctx, 'GET', '/customers', undefined, 403);
  await call(devUser.ctx, 'GET', '/rentals', undefined, 403);
  await call(devUser.ctx, 'GET', '/finance/refunds', undefined, 403);
  await devUser.p.goto(base + '/devices');
  const restrictedDevBtn = devUser.p.getByRole('button', { name: 'Stáhnout zařízení do Excelu', exact: true });
  await restrictedDevBtn.waitFor();
  await devUser.p.getByRole('searchbox', { name: 'Hledat zařízení' }).fill(eqInTerm.name);
  await devUser.p.locator('table tbody').getByText(eqInTerm.name).first().waitFor();
  const { workbook: restrictedDevWb } = await downloadAndParse(devUser.p, restrictedDevBtn, /\.xlsx$/);
  const restrictedDevSheet = restrictedDevWb.sheets[0];
  const rentedRowRestricted = findSheetRow(restrictedDevSheet, 'B', eqInTerm.name, 5);
  assert.ok(rentedRowRestricted);
  assert.equal(restrictedDevSheet.cells.get(`E${rentedRowRestricted}`)?.value, 'V pronájmu');
  assert.equal(restrictedDevSheet.cells.get(`F${rentedRowRestricted}`), undefined, 'Tenant name must not leak without customers.read');
  assert.equal(restrictedDevSheet.cells.get(`G${rentedRowRestricted}`), undefined, 'Rental start must not leak without rentals.read');
  assert.equal(restrictedDevSheet.cells.get(`H${rentedRowRestricted}`), undefined, 'Rental end must not leak without rentals.read');
  assert.equal(restrictedDevSheet.cells.get(`I${rentedRowRestricted}`), undefined, 'Active rental price must not leak without rentals.read');

  // Role 3: Debtors-export without payments.read or devices.read
  const debtorOnlyRole = (await api('POST', '/access/roles', {
    name: `Jen dlužníci ${tag}`,
    permissions: ['overview', 'customers.read', 'schedules.read', 'debtors.export'],
  }, 201)).data;
  const debUser = await createAndActivateUser(page, `deb-only-${tag}@example.invalid`, 'Jen Dlužníci', debtorOnlyRole.id);
  await call(debUser.ctx, 'GET', '/finance/refunds', undefined, 403);
  await call(debUser.ctx, 'GET', '/equipment', undefined, 403);
  await debUser.p.goto(base + '/customers');
  await debUser.p.getByRole('button', { name: 'Stáhnout dlužníky do Excelu', exact: true }).waitFor();
  assert.equal(await debUser.p.getByRole('button', { name: /Stáhnout platby/i }).count(), 0);
  assert.equal(await debUser.p.getByRole('button', { name: /Stáhnout zařízení/i }).count(), 0);

  console.log('PASS all three operational XLSX exports and restricted permission roles');
} finally {
  await Promise.all(contexts.map((ctx) => ctx.close()));
  await chrome.close();
}
