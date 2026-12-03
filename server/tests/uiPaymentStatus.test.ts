import assert from 'node:assert/strict';
import test from 'node:test';
import { getScheduleEffectiveStatus } from '../../src/utils/financeUtils.js';
const pending = { period: '2026-10', status: 'unpaid' as const, dueDate: '2026-10-01', scheduledAmount: 100, paidAmount: 0, remainingAmount: 100, isPrepaid: false };
test('unpaid and partially paid prescriptions become overdue only after their due date, including buyouts', () => {
  for (const period of ['2026-10', 'ODKUP']) {
    assert.equal(getScheduleEffectiveStatus({ ...pending, period }, '2026-10-01'), 'unpaid');
    assert.equal(getScheduleEffectiveStatus({ ...pending, period }, '2026-10-02'), 'overdue');
    assert.equal(getScheduleEffectiveStatus({ ...pending, period, paidAmount: 40, remainingAmount: 60 }, '2026-10-02'), 'overdue');
  }
});
test('paid, prepaid and cancelled prescriptions never become overdue', () => {
  assert.equal(getScheduleEffectiveStatus({ ...pending, paidAmount: 100, remainingAmount: 0 }, '2026-10-02'), 'paid');
  assert.equal(getScheduleEffectiveStatus({ ...pending, paidAmount: 100, remainingAmount: 0, isPrepaid: true }, '2026-10-02'), 'prepaid');
  assert.equal(getScheduleEffectiveStatus({ ...pending, status: 'cancelled', remainingAmount: 0 }, '2026-10-02'), 'cancelled');
});

test('schedule badges show red overdue text and paid buyouts are never labelled prepaid', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { StatusBadge } = await import('../../src/components/common/StatusBadge.js');
  const overdue = renderToStaticMarkup(createElement(StatusBadge, { type: 'schedule', status: 'unpaid', dueDate: '2000-01-01' }));
  assert.match(overdue, /Po splatnosti/);
  assert.match(overdue, /text-(danger|rose-700)/);
  const paid = renderToStaticMarkup(createElement(StatusBadge, { type: 'schedule', status: 'paid', period: 'ODKUP', dueDate: '2000-01-01' }));
  assert.match(paid, /Zaplaceno/);
  assert.doesNotMatch(paid, /Předplaceno|Po splatnosti/);
  const active = renderToStaticMarkup(createElement(StatusBadge, { type: 'customer', status: 'active' }));
  const overdueChip = renderToStaticMarkup(createElement(StatusBadge, { type: 'schedule', status: 'unpaid', dueDate: '2000-01-01', appearance: 'chip' }));
  assert.match(active, /rounded-md/);
  assert.match(active, /border/);
  assert.match(active, /bg-success-soft/);
  assert.match(overdueChip, /Po splatnosti/);
  assert.match(overdueChip, /rounded-md/);
  assert.match(overdueChip, /bg-danger-soft/);
  assert.match(overdueChip, /text-danger/);
  assert.doesNotMatch(overdueChip, /svg/);
  const quietWaiting = renderToStaticMarkup(createElement(StatusBadge, { type: 'schedule', status: 'unpaid', dueDate: '2099-01-01', appearance: 'text' }));
  assert.match(quietWaiting, /Čeká na úhradu/);
  assert.match(quietWaiting, /text-warning/);
  assert.doesNotMatch(quietWaiting, /border|svg/);
});

test('zero prescriptions without payment are waived even after the due date', () => {
  const waived = { ...pending, status: 'paid' as const, scheduledAmount: 0, remainingAmount: 0 };
  assert.equal(getScheduleEffectiveStatus(waived, '2026-10-02'), 'waived');
  assert.equal(getScheduleEffectiveStatus({ ...waived, status: 'cancelled' }), 'cancelled');
});
