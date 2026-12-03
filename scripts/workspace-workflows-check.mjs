/** End-to-end UI workflow regression with synthetic API fixtures only.
 * PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/workspace-workflows-check.mjs
 * All API mutations are rejected and unknown reads fail closed. Does not verify backend persistence.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const mode = process.env.HALLMARK_CHECK_MODE || 'default';
const supportedModes = ['default', 'density', 'full-capture', 'theme-prepaint', 'focus', 'coverage', 'safety', 'desktop', 'adjustments', 'payment-ux', 'periods'];
assert(supportedModes.includes(mode), `Unknown HALLMARK_CHECK_MODE="${mode}". Supported: ${supportedModes.join(', ')}. Legacy modals/dropdown/dark/audit never had separate coverage; use coverage.`);
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.HALLMARK_BASE_URL || 'http://127.0.0.1:3000';
assert(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname), 'UI check must use a loopback dev server');
const output = resolve(process.env.HALLMARK_OUTPUT || '/tmp/workspace-workflows-check');
await mkdir(output, { recursive: true });
const period = new Date().toISOString().slice(0, 7);
const priorDate = new Date(period + '-01T12:00:00Z'); priorDate.setUTCMonth(priorDate.getUTCMonth() - 1);
const priorPeriod = priorDate.toISOString().slice(0, 7);
const customers = [
  { id: 'hallmark-customer-1', name: 'Ukázková firma Alfa', firstName: '', lastName: '', ico: '00000001', phone: '+420 777 000 001', email: 'alfa@example.com', city: 'Ukázkové město', address: 'Testovací 1', variableSymbol: '10001', bankAccounts: [], documents: [], status: 'active', createdDate: `${priorPeriod}-01`, creditBalance: 0 },
  { id: 'hallmark-customer-2', name: 'Ukázková firma Beta', ico: '00000002', phone: '+420 777 000 002', email: 'beta@example.com', city: 'Ukázkové město', address: 'Testovací 2', variableSymbol: '10002', bankAccounts: [], documents: [], status: 'active', createdDate: `${priorPeriod}-01`, creditBalance: 200 },
];
const equipment = [
  { id: 'hallmark-device-1', name: 'Ukázková multifunkční tiskárna', type: 'Multifunkční tiskárna', internalCode: 'TEST-001', status: 'available', monthlyPrice: '1200', serialNumber: 'TEST-SERIAL-001' },
  { id: 'hallmark-device-2', name: 'Ukázkový kávovar', type: 'Kávovar & automat', internalCode: 'TEST-002', status: 'available', monthlyPrice: '800', serialNumber: 'TEST-SERIAL-002' },
  { id: 'hallmark-device-3', name: 'Skladový testovací plotter', type: 'Velkoformátový plotter', internalCode: 'TEST-003', status: 'available', monthlyPrice: '1600', serialNumber: 'TEST-SERIAL-003' },
];
const rentals = [
  { id: 'hallmark-rental-1', customerId: customers[0].id, customerName: customers[0].name, equipmentId: equipment[0].id, monthlyPrice: '1200', billingDayInMonth: 15, variableSymbol: '10001', startDate: `${priorPeriod}-01`, status: 'active', installationAddress: 'Testovací 1' },
  { id: 'hallmark-rental-2', customerId: customers[1].id, customerName: customers[1].name, equipmentId: equipment[1].id, monthlyPrice: '800', billingDayInMonth: 15, variableSymbol: '10002', startDate: `${priorPeriod}-01`, status: 'active', installationAddress: 'Testovací 2' },
];
const schedules = [
  { id: 'hallmark-schedule-1', customerId: customers[0].id, rentalId: rentals[0].id, deviceId: equipment[0].id, period, dueDate: `${period}-15`, variableSymbol: '10001', scheduledAmount: '1200', paidAmount: '0', remainingAmount: '1200', status: 'unpaid', invoiceNumber: 'TEST-2026-001' },
  { id: 'hallmark-schedule-2', customerId: customers[1].id, rentalId: rentals[1].id, deviceId: equipment[1].id, period, dueDate: `${period}-15`, variableSymbol: '10002', scheduledAmount: '800', paidAmount: '800', remainingAmount: '0', status: 'paid', invoiceNumber: 'TEST-2026-002' },
  { id: 'hallmark-schedule-3', customerId: customers[0].id, rentalId: rentals[0].id, deviceId: equipment[0].id, period: priorPeriod, dueDate: `${priorPeriod}-15`, variableSymbol: '10001', scheduledAmount: '1200', paidAmount: '0', remainingAmount: '1200', status: 'overdue', invoiceNumber: 'TEST-2026-003' },
];
const transactions = [
  { id: 'hallmark-transaction-1', date: `${period}-02`, amount: '800', counterAccount: '0000000000/0000', counterpartyName: customers[1].name, vs: '10002', status: 'paired', paymentType: 'cash', receiptNumber:'PPD-REVIEW-001', allocations: [], note: 'Syntetická úhrada' },
  { id: 'hallmark-transaction-2', date: `${period}-03`, amount: '1200', counterAccount: '0000000001/0000', counterpartyName: 'Ukázkový odesílatel', vs: '', status: 'unassigned', paymentType: 'bank', allocations: [], note: 'Syntetická platba k párování' },
];
const allocations = [{ id: 'hallmark-allocation-1', bankTransactionId: transactions[0].id, paymentScheduleId: schedules[1].id, customerId: customers[1].id, deviceId: equipment[1].id, amount: '800', paymentType: 'bank', allocatedAt: `${period}-02` }];
transactions[0].allocations = [allocations[0]];
equipment.push({id:'hallmark-device-sold',name:'Ukázkové prodané lůžko',type:'Lůžko',internalCode:'TEST-SOLD',status:'sold',monthlyPrice:'500',salePrice:'5000',soldToCustomerId:customers[0].id,soldAt:period+'-01'});
transactions.push({id:'hallmark-partial',date:period+'-03',amount:'1500',counterAccount:'0000000002/0000',counterAccountName:'Ukázkový částečný plátce',vs:'10001',status:'partially_allocated',paymentType:'bank',allocations:[{id:'hallmark-partial-allocation',paymentScheduleId:schedules[0].id,customerId:customers[0].id,deviceId:equipment[0].id,amount:'300',allocatedAt:period+'-03'}]});
const settings = { companyName: 'Ukázková půjčovna', ico: '00000000', dic: '', address: 'Testovací 0', contactEmail: 'admin@example.com', contactPhone: '', bankAccount: '0000000000', bankCode: '0000', currency: 'CZK' };
const summary = { totalSchedules: 2, scheduledAmount: 2000, paidAmount: 800, remainingAmount: 1200, unpaidAmount: 1200, paidCount: 1, partialCount: 0, unpaidCount: 1, overdueAmount: 1200, overdueCount: 1, unassignedTransactionsCount: 1, unassignedTransactionsAmount: 1200 };
const user = { id: 'hallmark-admin', email: 'admin@example.com', fullName: 'Ukázkový správce', role: 'admin', twoFactorEnabled: false };
if (mode === 'payment-ux') {
  schedules[2].id = 'd70c541a-8190-43fa-9c00-f8b5ba800003';
  customers[0].name = 'Ukázková firma Alfa (7';
  const transaction = transactions[1];
  transaction.status = 'requires_confirmation';
  transaction.message = 'Nájem pro Ukázková firma Alfa (7';
  transaction.matchSuggestion = {
    customerId: customers[0].id,
    customerName: customers[0].name,
    confidence: 'MEDIUM',
    matchType: 'TEXT_SUBSTRING',
    matchDetails: { field: 'message', matchedValue: customers[0].name.toLowerCase() },
  };
}
let pendingWrite;
const harnessHashes = {};
for (const filename of []) {
  harnessHashes[filename] = createHash('sha256').update(await readFile(new URL(filename, import.meta.url))).digest('hex');
}
const report = { startedAt: new Date().toISOString(), harnessHashes, mode, matrix: [], scope: 'Local Playwright, synthetic intercepted API only; no cloudcli-browser visual verification', baseURL, period, checks: [], requests: [], blockedWrites: [], unknownGets: [], browserErrors: [], screenshots: [] };
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', colorScheme: 'light' });
await context.route(url => /^\/api(?:\/|$)/.test(url.pathname), async (route) => {
  const request = route.request(); const url = new URL(request.url()); const path = url.pathname.replace(/^\/api/, '');
  report.requests.push(`${request.method()} ${path}`);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
    report.blockedWrites.push(`${request.method()} ${path}`);
    if (pendingWrite) await pendingWrite;
    await route.fulfill({ status: 405, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'UI verification blocks every API mutation.' }) }); return;
  }
  let data;
  if (path === '/auth/me') data = { user };
  else if (path === '/billing/preview-period') data = {period,created:0,scheduledAmount:'0',creditApplied:'0'};
  else if (path === '/settings') data = settings;
  else if (path === '/billing/periods') data = { periods: [period, priorPeriod] };
  else if (path.startsWith('/finance/period-summary/')) data = summary;
  else if (path === '/finance/schedules') data = schedules;
  else if (path === '/finance/transactions') data = transactions;
  else if (path === '/finance/allocations') data = allocations;
  else if (path === '/customers') data = customers;
  else if (path.match(/^\/customers\/[^/]+\/credit-ledger$/)) data = [{id:'review-refund', customerId:customers[0].id, entryType:'refund', amount:-200, createdAt:period+'-04', receiptNumber:'VPD-REVIEW-001', note:'Syntetická vratka'}];
  else if (path.match(/^\/customers\/[^/]+$/)) data = customers.find(c => c.id === path.split('/')[2]);
  else if (path === '/equipment') data = equipment;
  else if (path.match(/^\/equipment\/[^/]+$/)) {
    const item = equipment.find(d => d.id === path.split('/')[2]);
    const rental = rentals.find(r => r.equipmentId === item?.id);
    const history = rental ? [{ id: rental.id, device_id: item.id, customer_id: rental.customerId, customer_name: rental.customerName, start_date: rental.startDate, end_date: null, status: 'active', monthly_fee: rental.monthlyPrice, total_paid: item.id === equipment[1].id ? 800 : 0, handover_protocol: null }] : [];
    data = { ...item, rental_history: history, current_rental: history[0] || null };
  } else if (path === '/rentals') data = url.searchParams.get('customerId') ? rentals.filter(r => r.customerId === url.searchParams.get('customerId')) : rentals;
  else if (path.match(/^\/rentals\/[^/]+\/schedules$/)) data = schedules.filter(s => s.rentalId === path.split('/')[2]);
  else if (path === '/documents' || /^\/documents\/by-(customer|rental)\//.test(path) || /^\/(customers|rentals)\/[^/]+\/documents$/.test(path)) data = [];
  else {
    report.unknownGets.push(path);
    await route.fulfill({ status: 501, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Missing synthetic fixture: ' + path }) }); return;
  }
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data, error: null }) });
});
if (process.env.HALLMARK_CHECK_MODE === 'theme-prepaint') {
  await context.addInitScript(() => {
    localStorage.setItem('rental-color-mode', 'dark');
    requestAnimationFrame(() => { window.__hallmarkFirstFrameMode = document.documentElement.dataset.mode; });
  });
}
const page = await context.newPage();
page.setDefaultTimeout(12000);
page.setDefaultNavigationTimeout(45000);
page.on('pageerror', error => report.browserErrors.push(error.message));
page.on('dialog', dialog => dialog.dismiss());
const check = async (name, action) => {
  try { const details = await action(); report.checks.push({ name, status: 'pass', ...(details ? { details } : {}) }); console.log(`PASS ${name}`); }
  catch (error) { report.checks.push({ name, status: 'fail', error: error.message }); console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`); }
};
const ready = async () => {
  await page.locator('#nav-btn-dashboard').waitFor({ state: 'attached' });
  await page.locator('#main-content').waitFor();
  await page.locator('#main-content h2, #main-content table, #main-content input[type="file"]').first().waitFor();
  await page.waitForFunction(() => !document.body.textContent.includes('Data se nepodařilo načíst.'));
};
const main = page.locator('#main-content');
const go = async path => { await page.goto(baseURL + path); await ready(); await page.waitForLoadState('networkidle'); };
const close = async () => {
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('button', {name:'Zavřít dialog',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
};
const assertDrawer = async (name) => {
  const dialog=page.getByRole('dialog',{name,exact:true}); await dialog.waitFor();
  await dialog.evaluate(async el=>{ await Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))); });
  assert(await dialog.evaluate(el=>el.classList.contains('workspace-drawer')),`${name} is not a workspace drawer`);
  const bounds=await dialog.evaluate(el=>{const r=el.getBoundingClientRect();const footer=el.querySelector('.dialog-actions')?.getBoundingClientRect();return {right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,footer:footer&&{top:footer.top,bottom:footer.bottom}};});
  assert(Math.abs(bounds.right-bounds.width)<2 && Math.abs(bounds.top)<2,JSON.stringify(bounds));
  assert(bounds.footer && bounds.footer.top>=0 && bounds.footer.bottom<=bounds.height+1,JSON.stringify(bounds));
  return dialog;
};
try {
  await page.clock.install({time:new Date(period+'-15T10:00:00Z')});
  if (mode === 'periods') {
    const previousInvoice = schedules[2];
    previousInvoice.paidAmount = '200';
    previousInvoice.remainingAmount = '1000';
    const payment = { ...transactions[0], id: 'late-payment', customerId: customers[0].id, date: period + '-10', amount: '200', message: 'Pozdější úhrada staršího předpisu' };
    const allocation = { ...allocations[0], id: 'late-allocation', amount: '200', paymentType: 'cash', allocatedAt: payment.date, bankTransactionId: payment.id, paymentScheduleId: previousInvoice.id, customerId: customers[0].id, deviceId: equipment[0].id };
    payment.allocations = [allocation];
    transactions.push(payment);
    allocations.push(allocation);
    transactions[1].date = priorPeriod + '-12';
    const moneyText = async locator => (await locator.innerText()).replace(/\s+/g, ' ');
    const monthInput = main.getByLabel('Období předpisů');
    await check('Monthly prescriptions retain their period and actual balance after a later payment', async () => {
      await go('/dashboard');
      assert.equal(await page.locator('#period-selector-btn').count(), 0);
      assert.match(await moneyText(main.locator('.dashboard-customers-table tr').filter({ hasText: customers[0].name })), /2 200 Kč/);
      await main.getByRole('link', { name: 'Předpisy za měsíc' }).click();
      assert.equal(await monthInput.inputValue(), period);
      await monthInput.selectOption(priorPeriod);
      await page.waitForURL('**/schedules?month=' + priorPeriod);
      await main.getByText(previousInvoice.invoiceNumber, { exact: true }).waitFor();
      assert.deepEqual(await main.locator('.monthly-totals dd').allInnerTexts().then(values => values.map(value => value.replace(/\s+/g, ' '))), ['1 200 Kč', '200 Kč', '1 000 Kč']);
      await main.getByRole('button', { name: customers[0].name }).click();
      await page.getByRole('dialog').waitFor();
      await close();
      assert.equal(await monthInput.inputValue(), priorPeriod);
      await page.reload();
      assert.equal(await monthInput.inputValue(), priorPeriod);
    });
    await check('Current customer and device balances agree after inspecting a past period', async () => {
      await page.locator('#nav-btn-customers').click();
      const row = main.locator('.customer-list-table tr').filter({ hasText: customers[0].name });
      assert.match(await moneyText(row), /2 200 Kč/);
      await row.getByRole('link', { name: customers[0].name }).click();
      assert.match(await moneyText(main.getByRole('button', { name: /Celkem k úhradě/ })), /2 200 Kč/);
      await page.locator('#nav-btn-devices').click();
      assert.match(await moneyText(main.locator('.devices-list-table tr').filter({ hasText: equipment[0].name })), /2 200 Kč/);
    });
    await check('Payment date, linked prescription and cross-period pairing queue keep distinct scopes', async () => {
      await go('/payments');
      const filter = main.getByLabel('Rozsah období podle data platby');
      assert.equal(await filter.inputValue(), 'all');
      await filter.selectOption(period);
      const late = main.locator('.payments-desktop-table').getByText(payment.message, { exact: true });
      await late.click();
      await page.getByRole('dialog').getByRole('button', { name: 'Detail předpisu', exact: true }).click();
      await page.getByRole('dialog', { name: 'Detail předpisu', exact: true }).waitFor();
      await close();
      assert.equal(await filter.inputValue(), period);
      assert(await late.isVisible());
      await main.getByRole('button', { name: /^K přiřazení/ }).click();
      await main.getByRole('heading', { name: 'Platby k přiřazení' }).waitFor();
      assert(await filter.isDisabled());
      assert.equal(await filter.inputValue(), 'all');
      await main.locator('.payments-desktop-table').getByText(transactions[1].counterAccount, { exact: true }).first().waitFor();
      await main.getByRole('button', { name: /^Platby v období/ }).click();
      await main.getByRole('heading', { name: 'Přehled plateb' }).waitFor();
      assert.equal(await filter.inputValue(), period);
      await filter.selectOption(priorPeriod);
      await late.waitFor({ state: 'detached' });
      await page.reload();
      assert.equal(await filter.inputValue(), priorPeriod);
    });
    await check('Preparing a historical period requires confirmation and sends the previewed month', async () => {
      await go('/dashboard/schedules?month=' + priorPeriod);
      const previews = [], submissions = [];
      const reply = (route, data) => route.fulfill({ json: { success: true, data, error: null } });
      await context.route('**/api/billing/preview-period?*', route => {
        previews.push(new URL(route.request().url()).searchParams.get('period'));
        return reply(route, { period: priorPeriod, created: 1, scheduledAmount: '1200', creditApplied: '200' });
      });
      await context.route('**/api/billing/ensure-period', route => {
        submissions.push(route.request().postDataJSON().period);
        return reply(route, { period: priorPeriod, created: 1, creditApplied: '200', paidByCredit: 0 });
      });
      const prepare = main.getByRole('button', { name: 'Vytvořit chybějící předpisy' });
      await prepare.click();
      const dialog = page.getByRole('alertdialog');
      assert.match(await moneyText(dialog), /1 200 Kč/);
      await dialog.getByRole('button', { name: 'Zrušit' }).click();
      assert.deepEqual(submissions, []);
      await prepare.click();
      await dialog.getByRole('button', { name: 'Připravit období' }).click();
      await page.getByText(/Předpisy připraveny/).waitFor();
      assert.deepEqual(previews, [priorPeriod, priorPeriod]);
      assert.deepEqual(submissions, [priorPeriod]);
    });
    await check('An empty preview or failed preview cannot create prescriptions', async () => {
      await go('/dashboard/schedules');
      let attempts = 0;
      await context.route('**/api/billing/preview-period?*', route => {
        attempts++;
        if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'Náhled je dočasně nedostupný.' } });
        return route.fulfill({ json: { period, created: 0, scheduledAmount: '0', creditApplied: '0' } });
      });
      let posted = false;
      await context.route('**/api/billing/ensure-period', route => { posted = true; return route.abort(); });
      const prepare = main.getByRole('button', { name: 'Vytvořit chybějící předpisy' });
      await prepare.click();
      await page.getByText('Náhled je dočasně nedostupný.').waitFor();
      await prepare.click();
      await page.getByText('Předpisy jsou pro toto období připravené.').waitFor();
      assert.equal(await page.getByRole('alertdialog').count(), 0);
      assert.equal(posted, false);
    });
    await check('Narrow screen supports monthly navigation, records and empty periods', async () => {
      await page.setViewportSize({ width: 320, height: 740 });
      await go('/dashboard/schedules');
      assert(await main.getByRole('button', { name: customers[0].name }).isVisible());
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await go('/dashboard/schedules?month=2001-01');
      assert.equal(await monthInput.inputValue(), '2001-01');
      await main.getByText('V tomto měsíci nejsou žádné předpisy.').waitFor();
      await go('/dashboard/schedules?month=9999-12');
      assert.equal(await monthInput.inputValue(), period);
    });
    await check('All API traffic was intercepted by the synthetic fixtures', async () => {
      assert.deepEqual(report.unknownGets, []);
      assert.deepEqual(report.blockedWrites, []);
      assert.deepEqual(report.browserErrors, []);
    });
  } else if (mode === 'payment-ux') {
    const assertProtectedPaymentForm = async (drawer, note, path) => {
      await note.fill('Syntetická poznámka');
      const submit = drawer.locator('button[type="submit"]');
      const closeButton = drawer.getByRole('button', { name: 'Zavřít dialog', exact: true });
      let releaseWrite;
      pendingWrite = new Promise(resolve => { releaseWrite = resolve; });
      try {
        await Promise.all([
          page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === path),
          submit.click(),
        ]);
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('alertdialog').count(), 0);
        assert(await drawer.isVisible() && await closeButton.isDisabled() && await note.isDisabled());
      } finally {
        releaseWrite();
        pendingWrite = undefined;
      }
      await drawer.getByRole('alert').waitFor();
      assert.equal(await note.inputValue(), 'Syntetická poznámka');
      assert(await note.isEnabled() && await submit.isEnabled());
      await closeButton.click();
      await page.getByRole('alertdialog').getByRole('button', { name: /Zahodit/ }).click();
      await drawer.waitFor({ state: 'hidden' });
    };
    await check('Pairing highlights literal punctuation and keeps form available after a rejected payment', async () => {
      await go('/payments');
      await main.getByRole('button', { name: 'Zkontrolovat a spárovat', exact: true }).click();
      const drawer = await assertDrawer('Párování bankovní platby');
      const highlight = drawer.locator('.bank-source-panel span.bg-warning-soft');
      assert.equal(await highlight.textContent(), customers[0].name);
      await assertProtectedPaymentForm(drawer, drawer.locator('#manual-pairing-note'), '/api/finance/payments/hallmark-transaction-2/pair');
    });
    await check('Cash form stays open and preserves inputs after a rejected payment on short mobile', async () => {
      await page.setViewportSize({ width: 390, height: 560 });
      await go('/dashboard');
      const row = main.locator('.dashboard-customers-table tbody tr').filter({ hasText: customers[0].name });
      await row.getByRole('button', { name: 'Přijmout hotovost', exact: true }).click();
      const drawer = await assertDrawer('Příjem hotovosti');
      await assertProtectedPaymentForm(drawer, drawer.locator('#cash-payment-note'), '/api/finance/cash-payments');
    });
    await check('Both attempted submissions are intercepted by fixtures', async () => {
      assert.deepEqual(report.blockedWrites, ['POST /finance/payments/hallmark-transaction-2/pair', 'POST /finance/cash-payments']);
      assert.deepEqual(report.unknownGets, []);
      assert.deepEqual(report.browserErrors, []);
    });
  } else if (mode === 'adjustments') {
    for (const [width, height] of [[1920,1080], [2560,1440], [1920,950], [390,844]]) {
      await check(`Adjustment drawer preview, validation and dirty close ${width}x${height}`, async () => {
        await page.setViewportSize({width,height}); await go('/customers/hallmark-customer-1');
        await page.locator('#global-search-input').fill('TEST-2026-001');
        await page.locator('#global-search-input').press('Enter');
        await page.getByRole('button',{name:'Odpis / sleva',exact:true}).click();
        const drawer = await assertDrawer('Odpis / sleva');
        assert.equal(await drawer.evaluate(el=>Math.round(el.getBoundingClientRect().width)),Math.min(width,544));
        assert.equal(await page.getByRole('dialog').count(),1,'underlying detail must be inert');
        assert.equal(await page.locator('.workspace-drawer-overlay').count(),1,'single overlay must wrap active drawer');
        assert(await drawer.locator('[type=submit]').isDisabled());
        await drawer.locator('#schedule-adjustment-amount').fill('500');
        await drawer.locator('#schedule-adjustment-reason').fill('Syntetická sleva jen za tento měsíc');
        assert(await drawer.locator('[type=submit]').isEnabled());
        assert.match(await drawer.locator('.payment-balance-strip').textContent(),/500 Kč.*700 Kč/);
        await drawer.locator('#schedule-adjustment-amount').fill('1201');
        assert(await drawer.locator('[type=submit]').isDisabled());
        await drawer.locator('#schedule-adjustment-amount').fill('500.5');
        assert(await drawer.locator('[type=submit]').isDisabled());
        await drawer.locator('input[value=writeoff]').check();
        assert.equal(await drawer.locator('#schedule-adjustment-amount').inputValue(),'1200');
        assert.match(await drawer.locator('.payment-balance-strip').textContent(),/Zbývá uhradit0 Kč/);
        await drawer.locator('input[value=discount]').check();
        await drawer.locator('#schedule-adjustment-amount').fill('500');
        const geometry=await drawer.evaluate(el=>({overflow:document.documentElement.scrollWidth>innerWidth,footer:el.querySelector('.dialog-actions').getBoundingClientRect().bottom,height:innerHeight}));
        assert(!geometry.overflow && geometry.footer<=geometry.height+1,JSON.stringify(geometry));
        const screenshot=`${output}/adjustment-${width}x${height}.png`;
        await page.screenshot({path:screenshot,animations:'disabled'}); report.screenshots.push(screenshot);
        await drawer.press('Escape');
        const confirm=page.getByRole('alertdialog'); await confirm.waitFor();
        await confirm.getByRole('button',{name:/Pokračovat|Zůstat/}).click();
        assert.equal(await drawer.locator('#schedule-adjustment-amount').inputValue(),'500');
        await drawer.press('Escape');
        await page.getByRole('alertdialog').getByRole('button',{name:/Zahodit/}).click();
        await drawer.waitFor({state:'hidden'});
        assert(await page.getByRole('dialog',{name:'Detail předpisu',exact:true}).isVisible());
        await page.waitForFunction(()=>document.activeElement?.textContent?.includes('Odpis / sleva'),{},{timeout:2500});
      });
    }
    await check('Global search supports arrows and Enter',async()=>{
      await page.setViewportSize({width:1920,height:1080}); await go('/dashboard');
      const input=page.locator('#global-search-input'); await input.fill('Alfa'); await input.press('ArrowDown');
      assert(await input.getAttribute('aria-activedescendant')); assert.equal(await page.locator('#global-search-results [aria-selected=true]').count(),1);
      await input.press('Enter'); await page.waitForURL('**/customers/hallmark-customer-1');
    });
    await check('Payment filters and sorting survive a customer detour and Back',async()=>{
      await go('/payments?q=PPD-REVIEW&scope=all&method=cash&sort=amount&dir=asc');
      assert.equal(await main.locator('#filter-payments-search').inputValue(),'PPD-REVIEW');
      const before=page.url();
      await page.locator('#global-search-input').fill('Alfa'); await page.locator('#global-search-input').press('Enter');
      await page.waitForURL('**/customers/hallmark-customer-1'); await page.goBack(); await ready();
      assert.equal(page.url(),before); assert.equal(await main.locator('#filter-payments-search').inputValue(),'PPD-REVIEW');
      assert.equal(await main.getByRole('combobox',{name:'Způsob úhrady',exact:true}).inputValue(),'cash');
      assert.equal(await main.getByRole('combobox',{name:'Rozsah období podle data platby',exact:true}).inputValue(),'all');
      assert.equal(await main.getByRole('columnheader',{name:'Částka',exact:true}).getAttribute('aria-sort'),'ascending');
    });
    await check('Customer selection with Enter does not depend on rent',async()=>{
      await go('/devices/hallmark-device-3');
      await main.getByRole('button',{name:'Přiřadit zákazníkovi',exact:true}).click();
      const drawer=await assertDrawer('Přiřazení zařízení zákazníkovi');
      await drawer.locator('#assign-device-monthly-rent').fill('');
      await drawer.locator('#assign-device-customer').fill('Alfa'); await drawer.locator('#assign-device-customer').press('Enter');
      assert.equal(await drawer.locator('#assign-device-customer').inputValue(),'Ukázková firma Alfa');
      assert.equal(await drawer.locator('#assign-device-monthly-rent').inputValue(),'');
      assert.equal(await drawer.locator('[data-floating-dropdown]').count(),0,'selection closes suggestions');
      await drawer.getByRole('button',{name:'Zavřít dialog',exact:true}).click();
      await page.getByRole('alertdialog').getByRole('button',{name:/Zahodit/}).click();
      await drawer.waitFor({state:'hidden'});
    });
    await check('Termination includes old debt in the total and explains its continued collection',async()=>{
      await go('/devices/hallmark-device-1');
      await main.getByRole('button',{name:'Ukončit pronájem',exact:true}).click();
      const drawer=await assertDrawer('Ukončení pronájmu');
      assert.match(await drawer.textContent(),/Potvrzení ukončení starší dluh neuhradí ani neodpustí/);
      assert.match(await drawer.locator('.payment-balance-strip').textContent(),/Starší dluh1.200 Kč/);
      assert.match(await drawer.locator('.payment-balance-strip').textContent(),/Celkem k úhradě za pronájem/);
      const amounts=await drawer.locator('.payment-balance-strip > div').evaluateAll(elements=>Object.fromEntries(elements.map(el=>[el.querySelector('span').textContent, Number(el.querySelector('strong').textContent.replace(/[^0-9]/g,''))])));
      assert.equal(amounts['Celkem k úhradě za pronájem'],amounts['Nové vyúčtování']+amounts['Starší dluh']);
    });
    await check('Customer entry does not invent a rent before a device is chosen',async()=>{
      await go('/customers/hallmark-customer-1');
      await main.getByRole('button',{name:'Přiřadit zařízení',exact:true}).click();
      const drawer=await assertDrawer('Přiřadit zařízení ze skladu');
      assert.equal(await drawer.locator('#assign-to-cust-monthly-rent').inputValue(),'');
    });
    await check('Pending-work shortcut is saved in the payments URL',async()=>{
      await page.evaluate(()=>sessionStorage.setItem('paymentsTab','pending'));
      await go('/payments'); await page.waitForURL('**/payments?tab=pending');
      await page.locator('#global-search-input').fill('Alfa'); await page.locator('#global-search-input').press('Enter');
      await page.waitForURL('**/customers/hallmark-customer-1'); await page.goBack(); await ready();
      assert.equal(new URL(page.url()).searchParams.get('tab'),'pending');
    });
    await check('Every API call is fixture-backed and no business write was attempted',async()=>{
      assert.deepEqual(report.unknownGets,[]); assert.deepEqual(report.blockedWrites,[]); assert.deepEqual(report.browserErrors,[]);
    });
  } else {
  if (mode !== 'desktop') {
  await go('/dashboard');
  await check('Dashboard counts in-term debt even when the same customer has overdue debt', async()=>{
    const group=main.getByRole('group',{name:'Filtrovat přehled podle stavu',exact:true});
    const tile=group.getByRole('button',{name:/^V termínu/});
    assert.match(await tile.textContent(),/1\s*200 Kč/);
    await tile.click();
    assert.match(await main.locator('.dashboard-customers-table tbody').textContent(),/Alfa/);
  });
  await check('Dashboard cash action keeps the chosen customer', async()=>{
    const row=main.locator('.dashboard-customers-table tbody tr').filter({hasText:'Alfa'});
    await row.getByRole('button',{name:'Přijmout hotovost',exact:true}).click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();
    assert(await dialog.evaluate(el=>el.classList.contains('workspace-drawer')));
    assert.match(await dialog.textContent(),/Ukázková firma Alfa/);
    assert.doesNotMatch(await dialog.textContent(),/Ukázková firma Beta/);
    await close();
  });
  for (const [width,height] of [[1440,900],[390,560],[1920,950]]) {
    await page.setViewportSize({width,height});
    await go('/devices');
    await check(`Add device is an anchored drawer with visible actions ${width}`,async()=>{
      await main.getByRole('button',{name:'Přidat zařízení',exact:true}).click();await assertDrawer('Přidat zařízení');await close();
    });
    await go('/devices/hallmark-device-3');
    await check(`Edit device is a drawer and no-op save makes no API write ${width}`,async()=>{
      await main.getByRole('button',{name:'Upravit',exact:true}).click();
      const dialog=await assertDrawer('Úprava zařízení');
      await dialog.locator('button[type="submit"]').click();
      await dialog.waitFor({state:'hidden'});
      assert.deepEqual(report.blockedWrites,[]);
    });
    await check(`Purchase is a drawer with visible actions ${width}`,async()=>{
      await go('/devices/hallmark-device-3');
      await main.getByRole('button',{name:'Odkup',exact:true}).click();await assertDrawer('Prodej a odkup zařízení');await close();
    });
    await go('/customers');
    await check(`New customer is a drawer ${width}`,async()=>{
      await main.getByRole('button',{name:'Přidat zákazníka',exact:true}).click();
      const dialog=page.getByRole('dialog');await dialog.waitFor();
      assert(await dialog.evaluate(el=>el.classList.contains('workspace-drawer')));await close();
    });
  }
  await page.setViewportSize({width:1440,height:900});
  await go('/devices/hallmark-device-1');
  await check('Device cash action preselects one real device prescription',async()=>{
    await main.getByRole('button',{name:'Přijmout hotovost',exact:true}).click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();
    const checked=await dialog.locator('input[type="checkbox"]:checked').count();
    assert.equal(checked,1,'Device action must not silently select all client prescriptions');
    assert.match(await dialog.textContent(),/Ukázková firma Alfa/);await close();
  });
  await check('Device history failure leaves identity and finances available',async()=>{
    const pattern='**/api/equipment/hallmark-device-1';
    const failure=route=>route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({success:false,error:'Syntetická chyba historie'})});
    await context.route(pattern,failure);await go('/devices/hallmark-device-1');
    assert(await main.locator('.record-schedules-table').isVisible());
    await main.getByRole('tab',{name:/Historie nájmů/}).click();
    assert.match(await main.textContent(),/nepodařilo načíst/);
    await context.unroute(pattern,failure);
    await main.getByRole('button',{name:/Zkusit.*znovu/}).click();
    await main.getByRole('button',{name:'Správa dokumentů',exact:true}).waitFor();
  });
  await go('/devices/hallmark-device-sold');
  await check('Sold equipment offers neither restore nor rental termination',async()=>{
    assert.equal(await main.getByRole('button',{name:'Obnovit na sklad',exact:true}).count(),0);
    assert.equal(await main.getByRole('button',{name:'Ukončit pronájem',exact:true}).count(),0);
    assert.match(await main.textContent(),/Prodejní údaje/);
  });
  await go('/payments');
  await check('Partial bank payment opens pairing from its work queue action',async()=>{
    const partial=main.locator('.payments-desktop-table tbody tr').filter({hasText:'Ukázkový částečný plátce'});
    await partial.getByRole('button',{name:'Dořešit párování'}).click();
    await assertDrawer('Párování bankovní platby');await close();
  });
  await check('Partial payment opens the existing allocation detail from its row',async()=>{
    const partial=main.locator('.payments-desktop-table tbody tr').filter({hasText:'Ukázkový částečný plátce'});
    assert.equal(await partial.getByRole('button',{name:/Detail platby/}).count(),1);
    await partial.click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();assert(await dialog.evaluate(el=>el.classList.contains('workspace-drawer')));await close();
  });
  for(const theme of ['light','dark']) {
    await page.evaluate(mode=>localStorage.setItem('rental-color-mode',mode),theme);
    for(const width of [320,390,1280,1440,1920,2560]) {
      await page.setViewportSize({width,height:width<500?700:1000});
      for(const path of ['/dashboard','/devices','/customers','/payments']) {
        await go(path);
        await check(`${path} ${theme} ${width} content and primary controls fit`,async()=>{
          const geometry=await page.evaluate(()=>({document:document.documentElement.scrollWidth,width:innerWidth,panels:[...document.querySelectorAll('.workspace-page > .panel,.workspace-page .record-actions button')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right}})}));
          assert(geometry.document<=width+1,JSON.stringify(geometry));assert(geometry.panels.every(r=>r.left>=0&&r.right<=width+1),JSON.stringify(geometry));
          if(width===390||width===1440){const file=`${output}/${path.slice(1)}-${theme}-${width}.png`;await page.screenshot({path:file,animations:'disabled'});report.screenshots.push(file);}
        });
      }
    }
  }
  // Desktop readability is independent of resolution; shrinking text is a regression.
  for (const theme of ['light', 'dark']) {
    await page.evaluate(mode => localStorage.setItem('rental-color-mode', mode), theme);
    for (const path of ['/dashboard', '/devices', '/customers', '/payments', '/import', '/settings', '/customers/hallmark-customer-1', '/devices/hallmark-device-1']) {
      await check(`FHD keeps readable native desktop scale: ${path} ${theme}`, async () => {
        const sizes = [];
        for (const [width, height] of [[2560, 1320], [1920, 990]]) {
          await page.setViewportSize({ width, height });
          await go(path);
          await page.evaluate(() => document.fonts.ready);
          sizes.push(await page.evaluate(() => {
            const metric = selector => {
              const el = document.querySelector(selector);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { width: r.width, height: r.height, font: parseFloat(getComputedStyle(el).fontSize) };
            };
            return { sidebar: metric('.app-sidebar'), page: metric('.workspace-page'), title: metric('.page-title'), row: metric('tbody tr'), overflow: document.documentElement.scrollWidth - innerWidth };
          }));
          await page.screenshot({ path: output + '/' + theme + '-' + width + '-' + path.slice(1).replaceAll('/', '-') + '.png', animations: 'disabled' });
        }
        const [qhd, fhd] = sizes;
        assert.equal(fhd.overflow, 0);
        if (fhd.title) assert(fhd.title.font >= 20, 'Page title must remain readable on FHD');
        for (const key of ['sidebar', 'page']) {
          assert(qhd[key] && fhd[key], 'Missing layout: ' + key);
          assert(Math.abs(fhd[key].width - qhd[key].width) < 2, key + ': ' + JSON.stringify(sizes));
        }
        if (qhd.title && fhd.title) assert(Math.abs(fhd.title.font - qhd.title.font) < 0.1, JSON.stringify(sizes));
        if (qhd.row && fhd.row) assert(Math.abs(fhd.row.height - qhd.row.height) < 3, JSON.stringify(sizes));
        return { qhd, fhd };
      });
    }
  }
  await check('FHD drawer and category portal keep anchors, footer and keyboard selection', async () => {
    await page.setViewportSize({ width: 1920, height: 950 });
    await go('/devices');
    await main.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const dialog = await assertDrawer('Přidat zařízení');
    const anchor = dialog.getByRole('combobox', { name: /Typ zařízení/ });
    await anchor.focus();
    const menu = page.locator('[data-floating-dropdown]');
    await menu.waitFor({ state: 'visible' });
    const bounds = await page.evaluate(() => {
      const a = document.querySelector('.workspace-drawer [role="combobox"]').getBoundingClientRect();
      const m = document.querySelector('[data-floating-dropdown]').getBoundingClientRect();
      const f = document.querySelector('.workspace-drawer .dialog-actions').getBoundingClientRect();
      return { anchorX: a.x, anchorW: a.width, menuX: m.x, menuW: m.width, menuBottom: m.bottom, footerTop: f.top };
    });
    assert(Math.abs(bounds.anchorX - bounds.menuX) < 1 && Math.abs(bounds.anchorW - bounds.menuW) < 1, JSON.stringify(bounds));
    assert(bounds.menuBottom <= bounds.footerTop, JSON.stringify(bounds));
    await page.screenshot({ path: output + '/fhd-drawer-dropdown.png', animations: 'disabled' });
    await anchor.press('ArrowDown');
    const active = await anchor.getAttribute('aria-activedescendant');
    const expected = await page.locator('[id="' + active + '"]').textContent();
    await anchor.press('Enter');
    assert.equal(await anchor.inputValue(), expected);
    await menu.waitFor({ state: 'hidden' });
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await confirm.getByRole('button', { name: /Zahodit/ }).click();
    await dialog.waitFor({ state: 'hidden' });
    return bounds;
  });
  await check('Customer schedule ledger preserves QHD row rhythm on FHD', async () => {
    const rows = [];
    for (const [width, height] of [[2560, 1320], [1920, 990]]) {
      await page.setViewportSize({ width, height });
      await go('/customers/hallmark-customer-1');
      await main.getByRole('tab', { name: /Předpisy a odkup/ }).click();
      const row = main.locator('.customer-schedules-table tbody tr').first();
      await row.waitFor();
      rows.push(await row.evaluate(el => ({ height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el.querySelector('td')).lineHeight) })));
    }
    assert(Math.abs(rows[1].line - rows[0].line) < 0.1, JSON.stringify(rows));
    assert(Math.abs(rows[1].height - rows[0].height) < 2, JSON.stringify(rows));
    return rows;
  });
  await check('Print keeps normal document scale on FHD', async () => {
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
    await page.emulateMedia({ media: 'screen' });
  });
  }
  // Adversarial synthetic data deliberately changes the intrinsic width after row five.
  // Running with HALLMARK_CHECK_MODE=desktop isolates this regression from the broad suite.
  for (let i = 0; i < 16; i++) {
    const customerId = `desktop-customer-${i}`;
    const deviceId = `desktop-device-${i}`;
    const rentalId = `desktop-rental-${i}`;
    const name = i < 5 ? `Firma ${i}` : `Velmi dlouhý název zákazníka pro kontrolu stabilních sloupců ${i}`;
    customers.push({...customers[0], id:customerId, name, email:`synthetic-${i}@example.com`, variableSymbol:String(9000000000+i)});
    equipment.push({...equipment[0], id:deviceId, name:i<5?`Zařízení ${i}`:`Velmi dlouhé zařízení s rozsáhlou kategorií ${i}`, type:i<5?'Typ':'Dlouhá kategorie přístrojů a příslušenství', internalCode:`DESKTOP-${i}`});
    rentals.push({...rentals[0], id:rentalId, customerId, customerName:name, equipmentId:deviceId});
    schedules.push({...schedules[0], id:`desktop-schedule-${i}`, customerId, deviceId, rentalId});
    transactions.push({...transactions[1], id:`desktop-payment-${i}`, counterAccountName:name, vs:i<5?'1':String(9000000000+i), allocations:[]});
  }
  for (const width of [1920,2560]) {
    await page.setViewportSize({width,height:1080});
    for (const [path,selector,itemLabel] of [
      ['/customers','.customer-list-table','zákazníků'],
      ['/devices','.devices-list-table','zařízení'],
      ['/payments','.payments-desktop-table table','plateb'],
      ['/dashboard','.dashboard-customers-table','zákazníků'],
    ]) {
      await check(`Stable columns and readable text ${path} ${width}`,async()=>{
        await go(path);
        if(path==='/payments') await main.getByRole('combobox',{name:'Rozsah období podle data platby',exact:true}).selectOption('all');
        const states=[];
        for(const size of [5,10,50,5]) {
          await main.getByRole('button',{name:`${size} ${itemLabel} na stránku`,exact:true}).click();
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          states.push(await main.locator(selector).evaluate(table=>{
            const cells=[...table.querySelector('tbody tr').cells];
            return {rows:table.querySelectorAll('tbody tr').length,columns:[...table.querySelectorAll('th')].map(e=>e.getBoundingClientRect().width),font:cells.map(e=>getComputedStyle(e).fontSize),padding:cells.map(e=>getComputedStyle(e).padding),overflow:document.documentElement.scrollWidth-innerWidth};
          }));
        }
        assert(states[2].rows>states[0].rows,'Fixture must exercise different page content');
        for(const state of states){
          assert.equal(state.overflow,0);
          assert(state.columns.every((w,i)=>Math.abs(w-states[0].columns[i])<0.5),JSON.stringify(states));
          assert.deepEqual(state.font,states[0].font);
          assert.deepEqual(state.padding,states[0].padding);
          assert(state.font.every(f=>parseFloat(f)>=12),JSON.stringify(state));
        }
        const footer=main.locator(selector).locator('..').locator('..');
        assert.doesNotMatch(await footer.textContent(),/Zobrazit:/);
        return states;
      });
    }
  }
  await check('Desktop scaling has no single-pixel breakpoint cliff',async()=>{
    const states=[];
    for(const [width,height] of [[2000,1080],[2001,1080],[1920,1200],[1920,1201]]){
      await page.setViewportSize({width,height});
      states.push(await page.evaluate(()=>({root:getComputedStyle(document.documentElement).fontSize,sidebar:document.querySelector('.app-sidebar').getBoundingClientRect().width})));
    }
    assert(states.every(s=>s.root===states[0].root && s.sidebar===states[0].sidebar),JSON.stringify(states));
    return states;
  });
  await check('Every request is fixture-backed and no mutation was made',async()=>{assert.deepEqual(report.unknownGets,[]);assert.deepEqual(report.blockedWrites,[]);assert.deepEqual(report.browserErrors,[]);});
  }
} finally { await writeFile(`${output}/report.json`,JSON.stringify(report,null,2));await browser.close(); }
if(report.checks.some(c=>c.status==='fail'))process.exitCode=1;
