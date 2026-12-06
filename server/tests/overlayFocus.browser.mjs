import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:3010';
const harness = await fetch(base + '/audit-harness').then(response => response.json());
assert.equal(harness.isolated, true);
const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = pw.chromium ?? pw.default?.chromium;
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ['--no-sandbox'] });

try {
  const page = await browser.newPage();
  await page.goto(base + '/audit-login');
  await page.goto(base + '/devices');
  const opener = page.getByRole('button', { name: 'Přidat zařízení', exact: true });
  await opener.click();
  const drawer = page.getByRole('dialog').filter({ has: page.locator('#add-device-name') });
  await drawer.locator('#add-device-name').fill('Syntetická neuložená změna');
  const close = drawer.getByRole('button', { name: 'Zavřít dialog' });
  await close.click();
  const confirmation = page.getByRole('alertdialog');
  await confirmation.waitFor();
  for (const key of ['Tab', 'Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    assert.ok(await confirmation.evaluate(node => node.contains(document.activeElement)));
  }
  await page.keyboard.press('Escape');
  await confirmation.waitFor({ state: 'hidden' });
  assert.ok(await close.evaluate(node => node === document.activeElement));
  assert.equal(await drawer.locator('#add-device-name').inputValue(), 'Syntetická neuložená změna');
  await drawer.locator('#add-device-name').fill('');
  await close.click();
  await drawer.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Přidat zařízení');
  console.log('PASS confirmation traps focus and restores drawer and opener');
} finally {
  await browser.close();
}
