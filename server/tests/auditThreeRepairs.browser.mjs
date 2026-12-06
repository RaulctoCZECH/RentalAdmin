// Run against the local, disposable test:browser database.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const base = process.env.AUDIT_BROWSER_BASE || 'http://127.0.0.1:3010';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base + '/audit-harness').then(r => r.json())).protocol, 'release-audit-v1');
const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = pw.chromium ?? pw.default.chromium;
const browser = await chromium.launch({ executablePath: process.env.AUDIT_CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(15000);
const go = path => page.goto(base + path);
const dialog = () => page.getByRole('dialog').last();
const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).first();
const run = Date.now().toString().slice(-7);
async function request(method, path, data, expected = 200) {
  const response = await page.request.fetch(base + '/api' + path, {
    method, data, headers: { 'idempotency-key': crypto.randomUUID() },
  });
  assert.equal(response.status(), expected, method + ' ' + path);
  return (await response.json()).data;
}
const get = path => request('GET', path);
async function openPpd(number) {
  await go('/payments?tab=all&q=' + encodeURIComponent(number));
  await page.locator('main .list-record-link').filter({ visible: true }).first().click();
  await button('Náhled PPD').click();
  const card = page.locator('#printable-receipt-card');
  await card.waitFor();
  assert.ok((await card.innerText()).includes(number));
  return card;
}

try {
  await go('/audit-login');
  const oldName = 'Jana Sklad ' + run;
  const customer = await request('POST', '/customers', { firstName: 'Jana', lastName: 'Sklad ' + run }, 201);
  const customerPath = '/customers/' + customer.id;
  const deviceName = 'Původní model ' + run;
  const device = await request('POST', '/equipment', { name: deviceName, type: 'QA' }, 201);
  const devicePath = '/equipment/' + device.id;
  await go('/devices/' + device.id);
  await button('Odkup').click();
  await dialog().locator('#purchase-device-customer').fill(oldName);
  await page.getByRole('option', { name: new RegExp(oldName) }).click();
  await dialog().locator('#purchase-price').fill('850');
  await dialog().getByText('Hotovost (PPD)', { exact: true }).click();
  await button('Potvrdit prodej', dialog()).dblclick();
  await dialog().waitFor({ state: 'hidden' });
  const sold = await get(devicePath);
  assert.equal(sold.status, 'sold');
  assert.equal(sold.rental_history.length, 0);
  const saleSchedules = (await get('/finance/schedules')).filter(row => row.deviceId === device.id);
  assert.equal(saleSchedules.length, 1);
  assert.equal(saleSchedules[0].paidAmount, '850.00');
  const docs = (await get('/finance/transactions')).filter(row => row.allocations.some(a => a.paymentScheduleId === saleSchedules[0].id));
  assert.equal(docs.length, 1);
  assert.match(docs[0].receiptNumber, /^PPD-/);
  console.log('PASS prodej ze skladu v UI, dvojklik, jeden předpis, jedna úhrada a PPD');

  const rentalCustName = 'Karel Pronájem ' + run;
  const rentalCust = await request('POST', '/customers', { firstName: 'Karel', lastName: 'Pronájem ' + run }, 201);
  const oldRentedDeviceName = 'Původní pronajaté ' + run;
  const rentedDevice = await request('POST', '/equipment', { name: oldRentedDeviceName, type: 'QA' }, 201);
  const today = docs[0].date;
  const activeRental = await request('POST', '/rentals', {
    customerId: rentalCust.id,
    equipmentId: rentedDevice.id,
    startDate: today.slice(0, 7) + '-01',
    monthlyPrice: '750',
  }, 201);
  const rentedPpd = await request('POST', '/finance/cash-payments', {
    customerId: rentalCust.id,
    items: [{ scheduleId: activeRental.schedules[0].id, amount: '750' }],
    paymentDate: today,
  }, 201);
  const beforeRentedCard = await openPpd(rentedPpd.receiptNumber);
  const beforeRented = await beforeRentedCard.innerText();
  assert.ok(beforeRented.includes(oldRentedDeviceName) && beforeRented.includes(rentalCustName));
  const newRentedDeviceName = 'Přejmenované pronajaté ' + run;
  await request('PUT', '/equipment/' + rentedDevice.id, { name: newRentedDeviceName }, 200);
  const newRentalCustName = 'Karel Nový ' + run;
  await request('PUT', '/customers/' + rentalCust.id, { lastName: 'Nový ' + run }, 200);
  const afterRentedCard = await openPpd(rentedPpd.receiptNumber);
  assert.equal(await afterRentedCard.innerText(), beforeRented);

  const beforeCard = await openPpd(docs[0].receiptNumber);
  const before = await beforeCard.innerText();
  assert.ok(before.includes(deviceName) && before.includes(oldName));
  const out = process.env.AUDIT_SCREENSHOT_DIR;
  if (out) {
    await mkdir(out, { recursive: true });
    await beforeCard.locator('table').screenshot({ path: out + '/ppd-vystaveni.png' });
  }
  const newDeviceName = 'Přejmenovaný model ' + run;
  await request('PUT', devicePath, { name: newDeviceName }, 409);
  await request('PUT', customerPath, { name: 'Rozporné jméno' }, 400);
  const newName = 'Jana Nová ' + run;
  await request('PUT', customerPath, { lastName: 'Nová ' + run });
  await go('/customers?status=all');
  await page.getByRole('searchbox', { name: 'Hledat zákazníka, telefon nebo variabilní symbol' }).fill(newName);
  await page.getByRole('link', { name: newName, exact: true }).first().click();
  await page.getByRole('heading', { name: newName, exact: true }).first().waitFor();
  const afterCard = await openPpd(docs[0].receiptNumber);
  assert.equal(await afterCard.innerText(), before);
  if (out) await afterCard.locator('table').screenshot({ path: out + '/ppd-opis.png' });

  await page.evaluate(() => {
    const create = document.createElement.bind(document);
    document.createElement = function (tag, options) {
      const element = create(tag, options);
      if (tag === 'iframe') {
        new MutationObserver((_, observer) => {
          if (!element.isConnected) return;
          observer.disconnect();
          element.contentWindow.print = () => { window.auditPrintedReceipt = element.contentDocument.documentElement.outerHTML; };
        }).observe(document.body, { childList: true, subtree: true });
      }
      return element;
    };
  });
  await button('Uložit PDF').click();
  await page.waitForFunction(() => window.auditPrintedReceipt);
  const printed = await page.evaluate(() => window.auditPrintedReceipt);
  assert.ok(printed.includes(deviceName) && printed.includes(oldName));
  assert.ok(!printed.includes(newDeviceName) && !printed.includes(newName));
  const printPage = await browser.newPage();
  await printPage.setContent(printed);
  await printPage.emulateMedia({ media: 'print' });
  assert.ok(await printPage.locator('#printable-receipt-card').isVisible());
  const pdf = await printPage.pdf({ format: 'A4', ...(out && { path: out + '/ppd-opis.pdf' }) });
  assert.ok(pdf.length > 1000);
  await printPage.close();

  await request('POST', '/finance/payments/' + docs[0].id + '/cancel', { note: 'Izolovaná oprava prodeje' });
  const newDoc = await request('POST', '/finance/cash-payments', {
    customerId: customer.id,
    items: [{ scheduleId: saleSchedules[0].id, amount: 850 }],
    paymentDate: docs[0].date,
  }, 201);
  const newest = await openPpd(newDoc.receiptNumber);
  assert.ok((await newest.innerText()).includes(deviceName));
  assert.ok((await newest.innerText()).includes(newName));
  const cancelled = await openPpd(docs[0].receiptNumber);
  assert.ok((await cancelled.innerText()).includes(deviceName));
  assert.match(await cancelled.innerText(), /STORNOVÁNO/);
  console.log('PASS shodný opis, generování A4 PDF, historické storno a nový doklad po přejmenování');

  await page.route('**/api/finance/transactions', async route => {
    const response = await route.fetch();
    const data = await response.json();
    const legacy = data.data.find(row => row.id === newDoc.id);
    delete legacy.receiptSnapshot.items;
    await route.fulfill({ response, json: data });
  });
  const legacy = await openPpd(newDoc.receiptNumber);
  const preview = await legacy.innerText();
  assert.match(preview, /Historický náhled/);
  assert.ok(!preview.includes(newDeviceName));
  assert.match(preview, /850\s+Kč/);
  await page.unroute('**/api/finance/transactions');
  console.log('PASS historický doklad bez uložených položek nepoužije aktuální údaje zařízení');

} finally {
  await browser.close();
}
