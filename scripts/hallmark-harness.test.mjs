import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
for (const mode of ['modals', 'dropdown', 'dark', 'audit', 'typo']) {
  test(`rejects unsupported mode ${mode} before launching browser`, () => {
    const child = spawnSync(process.execPath, ['scripts/hallmark-ui-check.mjs'], {
      env: { ...process.env, HALLMARK_CHECK_MODE: mode, PLAYWRIGHT_MODULE: '/nonexistent/playwright.mjs' }, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /Unknown HALLMARK_CHECK_MODE/);
    assert.doesNotMatch(child.stderr, /ERR_MODULE_NOT_FOUND/);
  });
}
