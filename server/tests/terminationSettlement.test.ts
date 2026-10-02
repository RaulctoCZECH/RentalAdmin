import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateTerminationRent } from '../src/services/terminationSettlement.service.js';

test('poměrné závěrečné nájemné se zaokrouhlí na celé koruny', () => {
  assert.equal(calculateTerminationRent(2500, 1, 'prorated', new Date('2026-09-19T00:00:00Z')), 1583);
  assert.equal(calculateTerminationRent(1000, 1, 'prorated', new Date('2026-09-16T00:00:00Z')), 533);
});

test('plný závěrečný měsíc se zaokrouhlí a odpuštěný je nulový', () => {
  const date = new Date('2026-09-19T00:00:00Z');
  assert.equal(calculateTerminationRent(1530.22, 1, 'end_of_month', date), 1530);
  assert.equal(calculateTerminationRent(1530.22, 1, 'none', date), 0);
});
