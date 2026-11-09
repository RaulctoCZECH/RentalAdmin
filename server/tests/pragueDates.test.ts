import assert from 'node:assert/strict';
import test from 'node:test';
import { monthsBetween, todayInPrague } from '../src/shared/dates.js';
import { getCurrentBillingPeriod, getMaxBillingPeriod } from '../../src/utils/financeUtils.js';
import { currentBillingPeriod, maxBillingPeriod } from '../src/utils/billingHorizon.js';
import { generateBillingSchedule } from '../src/services/billing.service.js';

test('Praha po půlnoci používá nový den a měsíc i před UTC půlnocí', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-31T23:30:00Z') });
  assert.equal(todayInPrague(), '2026-11-01');
  assert.equal(getCurrentBillingPeriod(), '2026-11');
  assert.equal(getMaxBillingPeriod(), '2026-12');
  assert.equal(currentBillingPeriod(), '2026-11');
  assert.equal(maxBillingPeriod(), '2026-12');
  const rows = generateBillingSchedule({ rentalId: 'test', customerId: 'test', startDate: '2026-11-01', monthlyPrice: '1000', billingDayInMonth: 15 });
  assert.deepEqual(rows.map(row => row.period), ['2026-11']);
  assert.equal(monthsBetween('2025-11-01', todayInPrague()), 12);
  assert.equal(monthsBetween('2025-10-31', todayInPrague()), 13);
});

test('Praha respektuje zimní i letní čas a přelom roku', () => {
  assert.equal(todayInPrague(new Date('2026-01-31T23:30:00Z')), '2026-02-01');
  assert.equal(todayInPrague(new Date('2026-07-31T22:30:00Z')), '2026-08-01');
  assert.equal(todayInPrague(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
});
