import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:3010';
const harness = await fetch(base + '/audit-harness').then(response => response.json());
assert.equal(harness.isolated, true);
const pw = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = pw.chromium ?? pw.default?.chromium;
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(base + '/audit-login');
  await page.goto(base + '/customers?debt=all');
  const row = page.locator('main table tbody tr').filter({ hasText: 'ZZ-AUDIT-IZO Nájem' });
  await row.getByRole('link', { name: 'ZZ-AUDIT-IZO Nájem', exact: true }).click();
  await page.waitForURL('**/customers/*');
  const detail = page.url();

  await page.getByRole('navigation', { name: 'Drobečková navigace' })
    .getByRole('link', { name: 'Zpět na seznam zákazníků' }).click();
  await page.waitForURL('**/customers?debt=all');
  await row.waitFor();

  await page.goto(detail);
  await page.getByRole('navigation', { name: 'Drobečková navigace' })
    .getByRole('link', { name: 'Zpět na seznam zákazníků' }).click();
  await page.waitForURL('**/customers');
  console.log('PASS customer return restores debt query and direct detail falls back to list');
} finally {
  await browser.close();
}
