/** Read-only UI regression check with entirely synthetic API responses.
 * PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/hallmark-ui-check.mjs
 * Modes: default|density|theme-prepaint|focus|full-capture|coverage|safety.
 * coverage: explicit route/theme/viewport + modal matrix; optional
 * HALLMARK_COVERAGE_SCOPE=all|routes|interactions. Legacy mode names are rejected.
 * HALLMARK_CAPTURE_ONLY=1 retains the historical small screenshot batch.
 * Full before capture additionally sets HALLMARK_OLD_UI=1 and a loopback HALLMARK_BASE_URL.
 * No application request reaches the real /api service; every mutation is blocked.
 */
import assert from 'node:assert/strict';
import { runCoverage } from './hallmark-coverage.mjs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const mode = process.env.HALLMARK_CHECK_MODE || 'default';
const supportedModes = ['default', 'density', 'full-capture', 'theme-prepaint', 'focus', 'coverage', 'safety'];
assert(supportedModes.includes(mode), `Unknown HALLMARK_CHECK_MODE="${mode}". Supported: ${supportedModes.join(', ')}. Legacy modals/dropdown/dark/audit never had separate coverage; use coverage.`);
const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = pw.chromium ?? pw.default?.chromium;
const baseURL = process.env.HALLMARK_BASE_URL || 'http://127.0.0.1:3000';
assert(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname), 'UI check must use a loopback dev server');
const output = resolve(process.env.HALLMARK_OUTPUT || '/tmp/rental-hallmark-ui');
await mkdir(output, { recursive: true });
const period = new Date().toISOString().slice(0, 7);
const priorDate = new Date(); priorDate.setUTCMonth(priorDate.getUTCMonth() - 1);
const priorPeriod = priorDate.toISOString().slice(0, 7);
const customers = [
  { id: 'hallmark-customer-1', name: 'Ukázková firma Alfa', firstName: '', lastName: '', ico: '00000001', phone: '+420 777 000 001', email: 'alfa@example.com', city: 'Ukázkové město', address: 'Testovací 1', variableSymbol: '10001', bankAccounts: [], documents: [], status: 'active', activeDevicesCount: 1, createdDate: `${priorPeriod}-01`, creditBalance: 0 },
  { id: 'hallmark-customer-2', name: 'Ukázková firma Beta', ico: '00000002', phone: '+420 777 000 002', email: 'beta@example.com', city: 'Ukázkové město', address: 'Testovací 2', variableSymbol: '10002', bankAccounts: [], documents: [], status: 'active', activeDevicesCount: 1, createdDate: `${priorPeriod}-01`, creditBalance: 200 },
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
const settings = { companyName: 'Ukázková půjčovna', ico: '00000000', dic: '', address: 'Testovací 0', contactEmail: 'admin@example.com', contactPhone: '', bankAccount: '0000000000', bankCode: '0000', currency: 'CZK' };
const summary = { totalSchedules: 2, scheduledAmount: 2000, paidAmount: 800, remainingAmount: 1200, unpaidAmount: 1200, paidCount: 1, partialCount: 0, unpaidCount: 1, overdueAmount: 1200, overdueCount: 1, unassignedTransactionsCount: 1, unassignedTransactionsAmount: 1200 };
const user = { id: 'hallmark-admin', email: 'admin@example.com', fullName: 'Ukázkový správce', role: 'admin', twoFactorEnabled: false };
const harnessHashes = {};
for (const filename of ['hallmark-ui-check.mjs', 'hallmark-coverage.mjs']) {
  harnessHashes[filename] = createHash('sha256').update(await readFile(new URL(filename, import.meta.url))).digest('hex');
}
const report = { startedAt: new Date().toISOString(), harnessHashes, mode, matrix: [], scope: 'Local Playwright, synthetic intercepted API only; no cloudcli-browser visual verification', baseURL, period, checks: [], requests: [], blockedWrites: [], unknownGets: [], browserErrors: [], screenshots: [] };
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', colorScheme: 'light' });
await context.route(url => /^\/api(?:\/|$)/.test(url.pathname), async (route) => {
  const request = route.request(); const url = new URL(request.url()); const path = url.pathname.replace(/^\/api/, '');
  report.requests.push(`${request.method()} ${path}`);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
    report.blockedWrites.push(`${request.method()} ${path}`);
    await route.fulfill({ status: 405, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'UI verification blocks every API mutation.' }) }); return;
  }
  let data;
  if (path === '/auth/me') data = { user };
  else if (path === '/settings') data = settings;
  else if (path === '/settings/operational') data = { defaultDueDays: 14, autoPairByName: false };
  else if (path === '/billing/periods') data = { periods: [period, priorPeriod] };
  else if (path.startsWith('/finance/period-summary/')) data = summary;
  else if (path === '/finance/schedules') data = schedules;
  else if (path === '/finance/transactions') data = transactions;
  else if (path === '/finance/allocations') data = allocations;
  else if (path === '/finance/refunds') data = [];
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
  else if (path === '/documents' || /^\/(customers|rentals)\/[^/]+\/documents$/.test(path)) data = [];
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
const shot = async name => {
  await page.locator('#main-content').getByText('Ukázková', { exact: false }).filter({ visible: true }).first().waitFor();
  await page.waitForLoadState('networkidle'); await page.evaluate(() => document.fonts.ready);
  const path = `${output}/${name}.png`;
  await page.screenshot({ path, fullPage: true, animations: 'disabled' }); report.screenshots.push(path);
};
const expandedShot = async name => {
  await page.locator('#main-content').getByText('Ukázková', { exact: false }).filter({ visible: true }).first().waitFor();
  await page.waitForLoadState('networkidle'); await page.evaluate(() => document.fonts.ready);
  const dimensions = await page.evaluate(() => {
    const main = document.querySelector('#main-content');
    window.__hallmarkCaptureStyles = [];
    for (let element = main; element && element !== document.body; element = element.parentElement) {
      window.__hallmarkCaptureStyles.push({ element, style: element.getAttribute('style'), scrollTop: element.scrollTop });
      for (const [key, value] of [['height', 'auto'], ['max-height', 'none'], ['min-height', '0'], ['overflow-y', 'visible'], ['overflow-x', 'visible']]) element.style.setProperty(key, value, 'important');
    }
    return { mainHeight: main.scrollHeight, documentHeight: document.documentElement.scrollHeight, viewportHeight: innerHeight };
  });
  try {
    const path = `${output}/${name}.png`;
    await page.screenshot({ path, fullPage: true, animations: 'disabled' }); report.screenshots.push(path);
    report.captureMode = 'expanded-scroll-container';
    report.captureDimensions = { ...report.captureDimensions, [name]: dimensions };
  } finally {
    await page.evaluate(() => {
      for (const { element, style, scrollTop } of window.__hallmarkCaptureStyles) {
        if (style === null) element.removeAttribute('style'); else element.setAttribute('style', style);
        element.scrollTop = scrollTop;
      }
      delete window.__hallmarkCaptureStyles;
    });
  }
};
try {
  if (mode === 'safety') {
    await check('API mutations intercepted with 405 including bare /api', async () => {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const suffix of ['/api', '/api/customers', '/api/finance/transactions']) {
          const response = await page.goto('about:blank').then(() => page.evaluate(async ({ url, method }) => {
            try { return (await fetch(url, { method })).status; } catch { return 'cors-blocked'; }
          }, { url: baseURL + suffix, method }));
          assert.equal(report.blockedWrites.at(-1), method + ' ' + suffix.replace(/^\/api/, ''));
          assert([405, 'cors-blocked'].includes(response));
        }
      }
      assert.equal(report.blockedWrites.length, 12);
    });
    await check('unknown GET fails closed with 501', async () => {
      await page.evaluate(url => fetch(url).catch(() => null), baseURL + '/api/no-fixture');
      assert.deepEqual(report.unknownGets, ['/no-fixture']);
    });
  } else {
  await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
  if (mode === 'coverage') {
    await runCoverage({ page, ready, check, report, output, baseURL });
  } else if (process.env.HALLMARK_CHECK_MODE === 'density') {
    const theme = page.getByRole('group', { name: 'Barevný režim', exact: true });
    for (const [label, mode] of [['Světlý', 'light'], ['Tmavý', 'dark']]) {
      await theme.getByRole('button', { name: label, exact: true }).click();
      await page.waitForFunction(value => document.documentElement.dataset.mode === value, mode);
      await shot(`dashboard-${mode}-viewport`); await expandedShot(`dashboard-${mode}-full`);
    }
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
      await check(`dashboard ${width}px density and filter visibility`, async () => {
        await page.locator('.dashboard-page table tbody tr').first().getByText('Ukázková', { exact: false }).filter({ visible: true }).first().waitFor();
        const metrics = await page.evaluate(() => {
          const filters = [...document.querySelectorAll('.dashboard-page .filter-bar > button')].map(element => { const r = element.getBoundingClientRect(); return { text: element.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom, visible: getComputedStyle(element).display !== 'none' && r.height > 0 }; });
          const firstRow = document.querySelector('.dashboard-page table tbody tr').getBoundingClientRect();
          return { viewportWidth: innerWidth, firstCustomerY: firstRow.top, firstCustomerBottom: firstRow.bottom, filterRows: new Set(filters.map(f => Math.round(f.top))).size, filters };
        });
        assert.equal(metrics.filters.length, 4);
        assert(metrics.filters.every(f => f.visible && f.left >= -1 && f.right <= width + 1), JSON.stringify(metrics));
        assert(metrics.firstCustomerY < 844, JSON.stringify(metrics));
        assert(metrics.filterRows <= 3, JSON.stringify(metrics));
        return metrics;
      });
      const name = width === 375 ? 'dashboard-mobile' : 'dashboard-320px';
      await shot(`${name}-viewport`); await expandedShot(`${name}-full`);
    }
  } else if (process.env.HALLMARK_CHECK_MODE === 'full-capture') {
    if (process.env.HALLMARK_OLD_UI === '1') {
      await expandedShot('dashboard-full');
    } else {
      const theme = page.getByRole('group', { name: 'Barevný režim', exact: true });
      await theme.getByRole('button', { name: 'Světlý', exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.mode === 'light');
      await shot('dashboard-light-viewport');
      await expandedShot('dashboard-light-full');
      await theme.getByRole('button', { name: 'Tmavý', exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.mode === 'dark');
      await shot('dashboard-dark-viewport');
      await expandedShot('dashboard-dark-full');
      await page.setViewportSize({ width: 375, height: 844 });
      await shot('dashboard-mobile-viewport');
      await expandedShot('dashboard-mobile-full');
      await page.goto(`${baseURL}/devices`, { waitUntil: 'domcontentloaded' }); await ready();
      await shot('devices-mobile-viewport');
      await expandedShot('devices-mobile-full');
      await check('review batch mobile header and primary action bounds', async () => {
        const clipped = await page.locator('.app-header button:visible, .app-header input:visible, .page-heading button:visible').evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); return { label: element.getAttribute('aria-label') || element.textContent.trim(), left: r.left, right: r.right, width: innerWidth }; }).filter(r => r.left < -1 || r.right > r.width + 1));
        assert.deepEqual(clipped, [], JSON.stringify(clipped));
        return { viewportWidth: 375, clippedControls: 0 };
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await check('dark actual dialog validation alert contrast', async () => {
        await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Přidat zařízení', exact: true });
        const name = dialog.locator('input[name="name"]');
        await name.fill('X'); await name.fill(''); await name.press('Tab');
        const alert = dialog.getByRole('alert').first(); await alert.waitFor();
        const contrast = await alert.evaluate(element => {
          const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
          const luminance = value => rgb(value).map(n => { n /= 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
          const foreground = getComputedStyle(element).color;
          const background = getComputedStyle(element.closest('[role="dialog"]')).backgroundColor;
          const a = luminance(foreground), b = luminance(background);
          return { foreground, background, ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 };
        });
        assert(contrast.ratio >= 4.5, JSON.stringify(contrast));
        await shot('dialog-dark-validation');
        await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
        return contrast;
      });
    }
  } else if (process.env.HALLMARK_CAPTURE_ONLY === '1') {
    for (const [path, name] of [['/dashboard', 'dashboard'], ['/devices', 'devices'], ['/customers/hallmark-customer-1', 'customer-detail']]) {
      await page.goto(`${baseURL}${path}`, { waitUntil: 'domcontentloaded' }); await ready();
      await page.locator('#main-content').getByText('Ukázková', { exact: false }).filter({ visible: true }).first().waitFor();
      await page.evaluate(() => document.fonts.ready); await shot(`${name}-desktop`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
    await page.locator('#main-content').getByText('Ukázková', { exact: false }).filter({ visible: true }).first().waitFor();
    await shot('dashboard-mobile');
    console.log(`CAPTURE ${report.screenshots.length} synthetic screenshots`);
  } else if (process.env.HALLMARK_CHECK_MODE === 'theme-prepaint') {
    await check('stored dark preference is applied before first animation frame', async () => {
      await page.waitForFunction(() => window.__hallmarkFirstFrameMode !== undefined);
      const firstFrameMode = await page.evaluate(() => window.__hallmarkFirstFrameMode);
      assert.equal(firstFrameMode, 'dark');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), 'dark');
      return { firstFrameMode };
    });
    await check('system mode tracks both OS colour scheme changes', async () => {
      await page.getByRole('group', { name: 'Barevný režim', exact: true }).getByRole('button', { name: 'Systém', exact: true }).click();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-mode'));
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'light');
      const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'dark');
      const dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      assert.notEqual(light, dark);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === 'light');
      return { light, dark };
    });
  } else if (process.env.HALLMARK_CHECK_MODE === 'focus') {
    await check('keyboard focus remains visible on search and dialog input', async () => {
      await page.goto(`${baseURL}/devices`, { waitUntil: 'domcontentloaded' }); await ready();
      const focused = async locator => { await locator.focus(); return locator.evaluate(element => ({ visible: element.matches(':focus-visible'), width: getComputedStyle(element).outlineWidth, style: getComputedStyle(element).outlineStyle, color: getComputedStyle(element).outlineColor })); };
      const searchFocus = await focused(page.locator('#global-search-input'));
      assert(searchFocus.visible && parseFloat(searchFocus.width) >= 2 && searchFocus.style !== 'none', JSON.stringify(searchFocus));
      await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Přidat zařízení', exact: true });
      const dialogFocus = await focused(dialog.locator('input[name="name"]'));
      assert(dialogFocus.visible && parseFloat(dialogFocus.width) >= 2 && dialogFocus.style !== 'none', JSON.stringify(dialogFocus));
      await shot('dialog-light-desktop');
      await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
      return { searchFocus, dialogFocus };
    });
  } else {
  for (const [path, content] of [['/dashboard', 'Ukázková firma Alfa'], ['/devices', 'Ukázková multifunkční tiskárna'], ['/customers', 'Ukázková firma Alfa'], ['/payments', 'Platby'], ['/import', 'GPC'], ['/settings', 'Nastavení systému'], ['/devices/hallmark-device-1', 'Ukázková multifunkční tiskárna'], ['/customers/hallmark-customer-1', 'Ukázková firma Alfa']]) {
    await check(`desktop route ${path}`, async () => {
      await page.goto(`${baseURL}${path}`, { waitUntil: 'domcontentloaded' }); await ready();
      await page.locator('#main-content').getByText(content, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 12000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert(!overflow, 'page horizontal overflow');
    });
  }
  await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
  await check('global search and customer navigation', async () => {
    await page.locator('#global-search-input').fill('Alfa');
    const result = page.getByRole('listbox', { name: 'Výsledky hledání' }).getByRole('option', { name: /Ukázková firma Alfa/ });
    await result.click();
    await page.waitForURL(url => url.pathname === '/customers/hallmark-customer-1');
    await page.waitForFunction(() => document.getElementById('global-search-input')?.value === '');
  });
  await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
  await check('theme light/dark/system and reload persistence', async () => {
    const group = page.getByRole('group', { name: 'Barevný režim', exact: true });
    await group.getByRole('button', { name: 'Tmavý', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.mode === 'dark');
    await shot('dashboard-dark-desktop');
    await page.reload(); await ready(); assert.equal(await page.evaluate(() => document.documentElement.dataset.mode), 'dark');
    await group.getByRole('button', { name: 'Světlý', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.mode === 'light');
    await shot('dashboard-light-desktop');
    await group.getByRole('button', { name: 'Systém', exact: true }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme.includes('dark'));
    await page.emulateMedia({ colorScheme: 'light' });
  });
  for (const [label, mode] of [['Světlý', 'light'], ['Tmavý', 'dark']]) {
    await check(`${mode} semantic token contrast`, async () => {
      await page.getByRole('group', { name: 'Barevný režim', exact: true }).getByRole('button', { name: label, exact: true }).click();
      await page.waitForFunction(value => document.documentElement.dataset.mode === value, mode);
      const pairings = await page.evaluate(() => {
        const element = document.createElement('span'); document.body.append(element);
        const rgb = name => { element.style.color = `var(--color-${name})`; return getComputedStyle(element).color.match(/[\d.]+/g).slice(0, 3).map(Number); };
        const luminance = name => rgb(name).map(n => { n /= 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const pairs = [['ink', 'surface', 4.5], ['muted', 'surface', 4.5], ['ink-secondary', 'surface', 4.5], ['primary-ink', 'primary-soft', 4.5], ['on-solid', 'primary', 4.5], ['success', 'success-soft', 4.5], ['danger', 'danger-soft', 4.5], ['warning', 'warning-soft', 4.5], ['field-border', 'surface', 3], ['focus', 'surface', 3]];
        const result = pairs.map(([a, b, minimum]) => ({ pair: `${a}/${b}`, ratio: Math.round(ratio(a, b) * 100) / 100, minimum })); element.remove(); return result;
      });
      const failures = pairings.filter(pair => pair.ratio < pair.minimum);
      assert.deepEqual(failures, [], JSON.stringify(failures)); return pairings;
    });
  }
  await page.goto(`${baseURL}/devices`, { waitUntil: 'domcontentloaded' }); await ready();
  await check('device category filter and clear', async () => {
    const filter = page.getByRole('button', { name: /Skladem/ }).first(); await filter.click();
    await page.getByText('Skladový testovací plotter', { exact: false }).first().waitFor();
    assert.equal(await page.getByText('Ukázková multifunkční tiskárna', { exact: true }).count(), 0);
    await page.getByRole('button', { name: /Všechna zařízení|Všechna aktivní/ }).first().click();
    await page.getByText('Ukázková multifunkční tiskárna', { exact: true }).first().waitFor();
  });
  await check('AddDevice dialog and dirty close guard', async () => {
    await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Přidat zařízení', exact: true }); await dialog.waitFor();
    await dialog.locator('input[name="name"]').fill('Syntetický neuložený test');
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    const confirm = page.getByRole('alertdialog'); await confirm.waitFor();
    await shot('dirty-form-guard');
    await confirm.getByRole('button', { name: /Zrušit|Pokračovat/ }).first().click();
    assert.equal(await dialog.locator('input[name="name"]').inputValue(), 'Syntetický neuložený test');
    await dialog.locator('input[name="name"]').fill('');
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  });
  await check('short viewport category selection and portaled customer menu', async () => {
    await page.setViewportSize({ width: 1280, height: 560 });
    await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Přidat zařízení', exact: true }); await dialog.waitFor();
    const category = dialog.getByRole('combobox', { name: /Typ zařízení/ });
    await category.click();
    const options = page.getByRole('listbox', { name: 'Kategorie zařízení' });
    await options.waitFor();
    assert(await options.getByRole('option').count() > 1, 'All category choices must be available');
    await category.press('Escape');
    await options.waitFor({ state: 'hidden' });
    await dialog.getByRole('button', { name: 'Rovnou přiřadit zákazníkovi' }).click();
    await dialog.getByPlaceholder(/Začněte psát jméno nebo telefon zákazníka/).click();
    const menu = page.locator('[data-floating-dropdown]'); await menu.waitFor();
    const result = await menu.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const middle = document.elementFromPoint(rect.x + rect.width / 2, rect.y + Math.min(rect.height / 2, 20));
      return { top: rect.top, bottom: rect.bottom, height: innerHeight, portal: element.parentElement === document.body, unobscured: element.contains(middle) };
    });
    assert(result.portal && result.unobscured && result.top >= 0 && result.bottom <= result.height, JSON.stringify(result));
    await shot('dialog-dark-short-viewport');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    const discard = page.getByRole('alertdialog').getByRole('button', { name: /Zahodit/ });
    if (await discard.isVisible()) await discard.click();
    await dialog.waitFor({ state: 'hidden' });
    return result;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
  await check('mobile navigation opens, navigates and closes', async () => {
    await page.getByRole('button', { name: 'Otevřít hlavní navigaci', exact: true }).click();
    await page.locator('#app-sidebar').waitFor({ state: 'visible' });
    await page.locator('#nav-btn-devices').click(); await page.waitForURL('**/devices');
    await page.locator('#app-sidebar').waitFor({ state: 'hidden' });
  });
  for (const path of ['/dashboard', '/devices', '/customers', '/payments', '/import', '/settings', '/devices/hallmark-device-1', '/customers/hallmark-customer-1']) {
    await check(`mobile no page overflow ${path}`, async () => {
      await page.goto(`${baseURL}${path}`, { waitUntil: 'domcontentloaded' }); await ready();
      const sizes = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      assert(sizes.document <= sizes.width + 1 && sizes.body <= sizes.width + 1, JSON.stringify(sizes));
      if (path === '/dashboard' || path === '/devices') await shot(`${path.slice(1)}-mobile`);
    });
  }
  await check('320px header, primary actions, sidebar theme controls stay visible', async () => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(`${baseURL}/dashboard`, { waitUntil: 'domcontentloaded' }); await ready();
    const clipped = await page.locator('.app-header button:visible, .app-header input:visible, .page-heading button:visible').evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); return { label: element.getAttribute('aria-label') || element.textContent.trim(), left: r.left, right: r.right, width: innerWidth }; }).filter(r => r.left < -1 || r.right > r.width + 1));
    assert.deepEqual(clipped, [], JSON.stringify(clipped));
    await page.getByRole('button', { name: 'Otevřít hlavní navigaci', exact: true }).click();
    const themeClipped = await page.locator('#app-sidebar .theme-switcher button:visible').evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); return { label: element.getAttribute('aria-label'), left: r.left, right: r.right, width: innerWidth }; }).filter(r => r.left < -1 || r.right > r.width + 1));
    assert.deepEqual(themeClipped, [], JSON.stringify(themeClipped));
    await page.getByRole('button', { name: 'Zavřít menu', exact: true }).click();
    await shot('dashboard-320px');
  });
  await check('keyboard focus remains visible on search and dialog input', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${baseURL}/devices`, { waitUntil: 'domcontentloaded' }); await ready();
    const focused = async locator => { await locator.focus(); return locator.evaluate(element => ({ visible: element.matches(':focus-visible'), width: getComputedStyle(element).outlineWidth, style: getComputedStyle(element).outlineStyle, color: getComputedStyle(element).outlineColor })); };
    const searchFocus = await focused(page.locator('#global-search-input'));
    assert(searchFocus.visible && parseFloat(searchFocus.width) >= 2 && searchFocus.style !== 'none', JSON.stringify(searchFocus));
    await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Přidat zařízení', exact: true });
    const dialogFocus = await focused(dialog.locator('input[name="name"]'));
    assert(dialogFocus.visible && parseFloat(dialogFocus.width) >= 2 && dialogFocus.style !== 'none', JSON.stringify(dialogFocus));
    await shot('dialog-dark-desktop');
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    return { searchFocus, dialogFocus };
  });
  }
  }
  if (mode !== 'safety') await check('no API writes or runtime errors', async () => {
    assert.deepEqual(report.blockedWrites, []); assert.deepEqual(report.browserErrors, []); assert.deepEqual([...new Set(report.unknownGets)], []);
  });
} catch (error) {
  report.checks.push({ name: 'suite startup or capture', status: 'fail', error: error.message });
  console.log(`FAIL suite startup or capture: ${error.message.split('\n')[0]}`);
} finally {
  report.finishedAt = new Date().toISOString();
  report.coverageComplete = mode === 'coverage' ? report.matrix.length > 0 && report.matrix.every(row => row.status === 'seen') : null;
  report.passed = report.checks.filter(x => x.status === 'pass').length;
  report.failed = report.checks.filter(x => x.status === 'fail').length;
  await writeFile(`${output}/${process.env.HALLMARK_REPORT_NAME || 'report.json'}`, JSON.stringify(report, null, 2));
  await writeFile(`${output}/matrix.md`, '# Synthetic UI coverage\n\n' + report.matrix.map(row => `- **${row.status}** ${row.name}: ${row.reason || 'observed; see screenshot/evidence'}`).join('\n') + '\n');
  await browser.close(); console.log(`RESULT ${report.passed} passed, ${report.failed} failed; ${output}/${process.env.HALLMARK_REPORT_NAME || 'report.json'}`);
}
process.exitCode = report.failed ? 1 : 0;
