import assert from 'node:assert/strict';
import test from 'node:test';
import { addMoney, cents, decimal, prorate } from '../src/shared/money.js';
import { createRentalSchema, dateOnlySchema, moneySchema } from '../src/shared/contracts.js';
import { generateBillingSchedule } from '../src/services/billing.service.js';
test('exact cents, maximum numeric(12,2) amount and half-up rounding', () => {
  assert.equal(addMoney('0.10', '0.20'), '0.30');
  assert.equal(decimal(cents('9999999999.99')), '9999999999.99');
  assert.equal(prorate(1n, 1, 2), 1n);
  for (const bad of ['12oops', 'NaN', 'Infinity', '1e3', '1.005', '-1.00', '10000000000']) assert.equal(moneySchema.safeParse(bad).success, false, bad);
});
test('calendar dates and intervals reject overflow, reversed intervals and timezone-shaped input', () => {
  for (const bad of ['2025-02-29', '2026-04-31', '2026-13-01', '2026-10-25T00:00:00Z']) assert.equal(dateOnlySchema.safeParse(bad).success, false);
  assert.equal(dateOnlySchema.safeParse('2024-02-29').success, true);
  const body = { customerId: 'c', monthlyPrice: '30.00', startDate: '2026-03-29' };
  assert.equal(createRentalSchema.safeParse({ ...body, endDate: body.startDate }).success, true);
  assert.equal(createRentalSchema.safeParse({ ...body, endDate: '2026-03-30' }).success, true);
  assert.equal(createRentalSchema.safeParse({ ...body, endDate: '2026-02-09' }).success, false);
});
test('proration bills only actual days when start and end share a month', () => {
  const rows = generateBillingSchedule({ rentalId: 'r', customerId: 'c', startDate: '2026-02-10', endDate: '2026-02-20', monthlyPrice: '28.00', billingDayInMonth: 15 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].scheduledAmount, '11.00');
});
