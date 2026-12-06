import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveCustomerStatus } from '../src/shared/customerStatus.js';
import { StatusBadge } from '../../src/components/common/StatusBadge.js';

test('resolveCustomerStatus resolves active, inactive, and archived deterministically', () => {
  assert.equal(resolveCustomerStatus({ isArchived: true, activeDevicesCount: 3 }), 'archived');
  assert.equal(resolveCustomerStatus({ isArchived: true }, 2), 'archived');
  assert.equal(resolveCustomerStatus({ isArchived: false, activeDevicesCount: 0 }), 'inactive');
  assert.equal(resolveCustomerStatus({ activeDevicesCount: 0, hasCurrentDebt: true }), 'active');
  assert.equal(resolveCustomerStatus({ isArchived: true, hasCurrentDebt: true }), 'archived');
  assert.equal(resolveCustomerStatus({ isArchived: false, activeDevicesCount: 2 }), 'active');
  assert.equal(resolveCustomerStatus({ isArchived: false, activeDevicesCount: 2 }, 0), 'inactive');
  assert.equal(resolveCustomerStatus({ isArchived: false, activeDevicesCount: 0 }, 1), 'active');
  assert.equal(resolveCustomerStatus({}), 'inactive');
});

test('StatusBadge renders distinct Czech badges and icons for active, inactive, and archived customers', () => {
  const activeHtml = renderToStaticMarkup(createElement(StatusBadge, { type: 'customer', status: 'active' }));
  assert.match(activeHtml, /Aktivní/);
  assert.match(activeHtml, /bg-success-soft/);
  assert.match(activeHtml, /aria-hidden="true"/);

  const inactiveHtml = renderToStaticMarkup(createElement(StatusBadge, { type: 'customer', status: 'inactive' }));
  assert.match(inactiveHtml, /Neaktivní/);
  assert.match(inactiveHtml, /bg-surface-raised/);
  assert.match(inactiveHtml, /aria-hidden="true"/);

  const archivedHtml = renderToStaticMarkup(createElement(StatusBadge, { type: 'customer', status: 'archived' }));
  assert.match(archivedHtml, /Archivovaný/);
  assert.match(archivedHtml, /bg-surface-raised/);
  assert.match(archivedHtml, /aria-hidden="true"/);

  const inactiveSvg = inactiveHtml.match(/<svg[^>]*>.*?<\/svg>/)?.[0] ?? '';
  const archivedSvg = archivedHtml.match(/<svg[^>]*>.*?<\/svg>/)?.[0] ?? '';
  assert.ok(inactiveSvg.length > 0 && archivedSvg.length > 0);
  assert.notEqual(archivedSvg, inactiveSvg, 'Archivovaný must have an Archive icon distinct from Neaktivní MinusCircle');
});
