/** Explicit observed coverage; no save/submit actions. All API IO is intercepted by parent. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
export async function runCoverage({ page, ready, check, report, output, baseURL }) {
  page.setDefaultTimeout(8000);
  const record = async (name, action) => {
    const before = report.checks.length;
    await check(name, action);
    const result = report.checks[before];
    report.matrix.push({ name, status: result.status === 'pass' ? 'seen' : 'fail', reason: result.error, evidence: result.details });
    await writeFile(output + '/checkpoint.json', JSON.stringify(report, null, 2));
  };
  const capture = async name => {
    await page.evaluate(() => document.fonts.ready);
    const path = `${output}/${name.replace(/[^a-zA-Z0-9-]/g, '-')}.png`;
    await page.screenshot({ path, fullPage: false, animations: 'disabled' });
    report.screenshots.push(path); return path;
  };
  const go = async path => { await page.goto(baseURL + path, { waitUntil: 'domcontentloaded' }); await ready(); };
  const routes = ['/dashboard', '/devices', '/customers', '/payments', '/import', '/settings', '/devices/hallmark-device-1', '/devices/hallmark-device-3', '/customers/hallmark-customer-1'];
  const scope = process.env.HALLMARK_COVERAGE_SCOPE || 'all';
  assert(['all', 'routes', 'interactions'].includes(scope), 'Unknown HALLMARK_COVERAGE_SCOPE');
  report.coverageScope = scope;
  report.caseFilter = process.env.HALLMARK_CASE_FILTER || null;
  if (scope !== 'interactions') for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { localStorage.setItem('rental-color-mode', value); }, theme);
    for (const [width, height] of [[1440, 900], [375, 844], [390, 844], [390, 560]]) {
      await page.setViewportSize({ width, height });
      for (const route of routes) {
        if (process.env.HALLMARK_CASE_FILTER && !`${theme} ${width}x${height}`.includes(process.env.HALLMARK_CASE_FILTER)) continue;
        await record(`${theme} ${width}x${height} ${route}`, async () => {
        await go(route);
        await page.waitForFunction(() => !document.querySelector('.loading-state-smooth'));
        const screenshot = await capture(`${theme}-${width}-${height}-${route}`);
        // Check actual controls and clipping ancestors, not only document width.
        const clipped = await page.locator('#main-content button:visible, #main-content input:visible, #main-content select:visible, .app-header button:visible').evaluateAll(elements => elements.flatMap(element => {
          const r = element.getBoundingClientRect();
          if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return [];
          let left = 0, right = innerWidth;
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            if (/(auto|scroll)/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth) return []; // intentional scroll area
            if (/(hidden|clip)/.test(style.overflowX)) { const p = parent.getBoundingClientRect(); left = Math.max(left, p.left); right = Math.min(right, p.right); }
          }
          return r.left < left - 2 || r.right > right + 2 ? [{ text: element.getAttribute('aria-label') || element.textContent.trim(), left: r.left, right: r.right, clipLeft: left, clipRight: right }] : [];
        }));
        assert.deepEqual(clipped, [], JSON.stringify(clipped));
        const geometry = await page.evaluate(() => {
          const h=document.querySelector('.app-header')?.getBoundingClientRect(), p=document.querySelector('.page-heading')?.getBoundingClientRect();
          return {headerBottom:h?.bottom, headingTop:p?.top};
        });
        if (geometry.headingTop !== undefined) assert(geometry.headingTop >= geometry.headerBottom, JSON.stringify(geometry));
        return { screenshot, width, height, theme, geometry };
      });
      }
    }
  }
  if (scope === 'routes') return;
  await page.setViewportSize({ width: 1440, height: 900 });
  const scenarios = [
    ['add-device', '/devices', 'Přidat zařízení'],
    ['edit-device', '/devices/hallmark-device-1', 'Upravit'],
    ['assign-stock', '/devices/hallmark-device-3', 'Přiřadit zákazníkovi'],
    ['purchase-stock', '/devices/hallmark-device-3', 'Odkup'],
    ['edit-customer', '/customers/hallmark-customer-1', 'Upravit údaje'],
    ['assign-customer', '/customers/hallmark-customer-1', 'Přiřadit zařízení'],
    ['cash', '/payments', /Příjem hotovosti|Přijmout|Přidat hotovost|Hotovostní platba/],
    ['terminate', '/devices/hallmark-device-1', /Ukončit pronájem/],
    ['rental-documents', '/devices/hallmark-device-1', /Správa dokumentů/],
    ['customer-documents', '/customers/hallmark-customer-1', /Správa dokumentů/],
    ['pairing', '/payments', 'Přiřadit'],
    ['transaction-detail', '/payments', /Ukázková firma Beta/],
    ['schedule-detail', '/devices/hallmark-device-1', /TEST-2026-001/],
  ];
  for (const theme of ['light', 'dark']) for (const [width, height] of [[1440,900],[375,844],[390,560]]) for (const [name, route, label] of scenarios) {
    if (process.env.HALLMARK_CASE_FILTER && !`${theme} ${width}x${height}`.includes(process.env.HALLMARK_CASE_FILTER)) continue;
    if (process.env.HALLMARK_SCENARIO_FILTER && !new RegExp(process.env.HALLMARK_SCENARIO_FILTER).test(name)) continue;
    await page.setViewportSize({width,height});
    await page.evaluate(value => localStorage.setItem('rental-color-mode', value), theme);
    try { await go(route); } catch (error) {
      report.matrix.push({ name: `${theme} ${width}x${height} modal ${name}`, status: 'fail', reason: 'Route setup: ' + error.message }); continue;
    }
    const more = page.locator('#main-content .customer-more-menu > summary').filter({ hasText: 'Další' });
    const opensFromMenu = width < 720 && ['assign-stock', 'terminate', 'edit-device', 'purchase-stock', 'edit-customer', 'assign-customer'].includes(name);
    if (opensFromMenu) await more.click();
    if (name === 'rental-documents') await page.getByRole('tab', { name: /Historie nájmů/ }).click();
    const trigger = name === 'transaction-detail' ? page.locator('tr').filter({ hasText: /Ukázková firma Beta|PPD \(Hotovost\)/ }).last()
      : name === 'schedule-detail' ? page.locator('tr').filter({ hasText: /Neuhrazeno|Po splatnosti/ }).first()
      : page.getByRole('button', { name: label, exact: typeof label === 'string' }).first();
    // Missing wiring is explicitly skipped, never counted as a passing assertion.
    if (!await trigger.count()) {
      report.matrix.push({ name: `${theme} ${width}x${height} modal ${name}`, status: 'skipped', reason: `No accessible button matching ${label} on ${route}; no save/API fallback attempted.`, buttons: await page.locator('#main-content button').allTextContents() });
      continue;
    }
    await record(`${theme} ${width}x${height} modal ${name}`, async () => {
      await trigger.click();
      const dialog = page.getByRole('dialog').last(); await dialog.waitFor();
      const title = await dialog.getAttribute('aria-label');
      const screenshot = await capture(`${theme}-${width}-${height}-modal-${name}`);
      const clippedControls = await dialog.locator('button:visible,select:visible,input:visible').evaluateAll(es=>es.flatMap(e=>{
        const r=e.getBoundingClientRect();let right=innerWidth,left=0;
        for(let p=e.parentElement;p;p=p.parentElement){const s=getComputedStyle(p);if(/hidden|clip|auto/.test(s.overflowX)){const b=p.getBoundingClientRect();right=Math.min(right,b.right);left=Math.max(left,b.left);} // Viewport-fixed overlays escape the workspace scroll container's clipping.
          if(s.position === 'fixed') break;
        }
        return r.right>right+2||r.left<left-2?[{label:e.getAttribute('aria-label')||e.textContent.trim(),left:r.left,right:r.right,clipLeft:left,clipRight:right}]:[];
      }));
      (report.modalBounds ||= []).push({theme,width,height,name,screenshot,clippedControls});
      assert.equal(clippedControls.length, 0, `Clipped modal controls: ${JSON.stringify(clippedControls)}`);
      const dropdownWasOpen = await page.locator('[data-floating-dropdown]').isVisible().catch(() => false);
      await page.keyboard.press('Escape');
      if (dropdownWasOpen) {
        await page.locator('[data-floating-dropdown]').waitFor({state:'hidden'});
        assert(await dialog.isVisible(), 'First Escape must only dismiss the upper dropdown');
        await page.keyboard.press('Escape');
      }
      await dialog.waitFor({ state: 'hidden' });
      const focusTarget = opensFromMenu ? more : trigger;
      if (name !== 'schedule-detail') await page.waitForFunction(element => element === document.activeElement, await focusTarget.elementHandle());
      const restored = await focusTarget.evaluate(element => element === document.activeElement);
      if (name !== 'schedule-detail') assert(restored, 'Focus did not return to opening control');
      return { title, screenshot, focusRestored: restored, dropdownWasOpen };
    });
  }
  for (const [name, reason] of [
    
    ['documents populated/error/upload', 'Only empty document lists are fulfilled; upload intentionally not exercised.'],
    ['termination buyout toggle', 'Termination dialog opening only; buyout mode inside termination not yet exercised.'],
    ['device category filter', 'Existing default suite contains this assertion; coverage interactions do not repeat it.'],
  ]) report.matrix.push({ name, status: 'skipped', reason });
  report.matrix.push({ name: 'print-preview', status: 'skipped', reason: 'No receipt fixture wired yet; print dialog and print media not verified.' });

  await record('global search navigates and clears query', async () => {
    await go('/dashboard');
    await page.locator('#global-search-input').fill('Alfa');
    await page.getByRole('button').filter({ hasText: 'Ukázková firma Alfa' }).first().click();
    await page.waitForURL('**/customers/hallmark-customer-1');
    assert.equal(await page.locator('#global-search-input').inputValue(), '');
  });
  await record('payments tabs change selected state and rows', async () => {
    await go('/payments');
    const pending = page.getByRole('button', { name: /K vyřízení/ }).first();
    await pending.click(); assert.equal(await pending.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('tbody tr').filter({ hasText: 'Ukázková firma Beta' }).count(), 0);
  });
  await record('dirty guard preserves unsaved input', async () => {
    await go('/devices');
    await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const dialog = page.getByRole('dialog').last();
    await dialog.locator('input[name="name"]').fill('AUDIT UNSAVED');
    await page.keyboard.press('Escape');
    const guard = page.getByRole('alertdialog'); await guard.waitFor();
    await capture('dirty-guard');
    await guard.getByRole('button', { name: /Zrušit|Pokračovat/ }).first().click();
    assert.equal(await dialog.locator('input[name="name"]').inputValue(), 'AUDIT UNSAVED');
    await dialog.locator('input[name="name"]').fill('');
    await dialog.getByRole('button', { name: 'Zavřít dialog', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  });
  await record('customer documents keep a queued file when closing is cancelled', async () => {
    await page.setViewportSize({ width: 390, height: 560 });
    await go('/customers/hallmark-customer-1');
    const trigger = page.getByRole('button', { name: 'Správa dokumentů', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Správa dokumentů', exact: true });
    const fileName = 'auditni-dokument.pdf';
    await dialog.locator('input[type=file]').setInputFiles({ name: fileName, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await dialog.getByText(fileName, { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    const guard = page.getByRole('alertdialog');
    await guard.getByRole('button', { name: /Pokračovat|Zůstat/ }).click();
    assert(await dialog.getByText(fileName, { exact: true }).isVisible());
    await page.keyboard.press('Escape');
    await guard.getByRole('button', { name: /Zahodit/ }).click();
    await dialog.waitFor({ state: 'hidden' });
  });
  await record('customer detail stays usable when its documents fail and can be retried', async () => {
    const documents = url => url.pathname === '/api/documents' && url.searchParams.get('customerId') === 'hallmark-customer-1';
    const fail = route => route.request().method() === 'GET'
      ? route.fulfill({ status: 500, json: { success: false, error: 'Syntetická chyba dokumentů' } })
      : route.fallback();
    await page.route(documents, fail);
    try {
      await go('/customers/hallmark-customer-1');
      await page.getByRole('heading', { name: 'Ukázková firma Alfa', exact: true }).waitFor();
      await page.getByText('Dokumenty a smlouvy', { exact: true }).click();
      await page.getByText('Dokumenty se nepodařilo načíst.', { exact: true }).waitFor();
    } finally {
      await page.unroute(documents, fail);
    }
    await page.getByRole('button', { name: 'Zkusit načíst znovu', exact: true }).click();
    await page.getByText('Zatím nebyly nahrány žádné smlouvy ani předávací protokoly.', { exact: true }).waitFor();
  });
  await record('short viewport portal menu bounds and hit test', async () => {
    await go('/devices'); await page.setViewportSize({ width: 390, height: 560 });
    await page.getByRole('button', { name: 'Přidat zařízení', exact: true }).click();
    const input = page.getByPlaceholder(/Začněte psát jméno nebo telefon zákazníka/);
    await input.scrollIntoViewIfNeeded(); await input.click();
    const menu = page.locator('[data-floating-dropdown]'); await menu.waitFor();
    const metrics = await menu.evaluate(element => {
      const r = element.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: innerHeight, portal: element.parentElement === document.body,
        hit: element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(10, r.height / 2))) };
    });
    await capture('menu-short-viewport');
    assert(metrics.portal && metrics.hit && metrics.top >= 0 && metrics.bottom <= metrics.height, JSON.stringify(metrics));
    return metrics;
  });
  report.matrix.push({ name: 'menu forced upward opening', status: 'skipped', reason: 'Bounds and hit test covered; no assertion yet forcing trigger near bottom and proving menu bottom <= trigger top.' });
}
