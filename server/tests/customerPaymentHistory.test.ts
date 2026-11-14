import assert from 'node:assert/strict';
import test from 'node:test';
import { customerPaymentHistory } from '../../src/utils/customerPaymentHistory.js';
import type { PaymentAllocation, PaymentSchedule } from '../../src/types.js';

const payment = { id: 'payment', customerId: 'customer', deviceId: 'device', paymentScheduleId: 'schedule', bankTransactionId: 'tx', amount: 300, allocatedAt: '2026-11-01' } as PaymentAllocation;
const schedule = { id: 'schedule', customerId: 'customer', deviceId: 'device', status: 'cancelled', writeOff: { amount: 700, occurredAt: '2026-11-02', reason: 'Testovací odpis' } } as PaymentSchedule;
const sort = { key: 'date' as const, direction: 'desc' as const };

test('customer history mixes payments and write-offs without fabricating an allocation', () => {
  const events = customerPaymentHistory([payment], [schedule], [], 'customer', 'all', 'all', sort);
  assert.deepEqual(events.map(e => [e.kind, e.amount]), [['writeoff', 700], ['payment', 300]]);
  assert.equal(payment.amount, 300);
  assert.equal(events.filter(e => e.kind === 'payment').reduce((sum, e) => sum + e.amount, 0), 300);
  assert.equal(customerPaymentHistory([payment], [schedule], [], 'customer', 'cash', 'all', sort).length, 1);
  assert.equal(customerPaymentHistory([], [schedule], [], 'customer', 'all', 'other-device', sort).length, 0);
  assert.equal(customerPaymentHistory([], [{ ...schedule, writeOff: undefined }], [], 'customer', 'all', 'all', sort).length, 0);
  assert.equal(customerPaymentHistory([], [schedule], [], 'other-customer', 'all', 'all', sort).length, 0);
});

test('timeline shows each whole payment once including unallocated credit cash receipts', () => {
  const tx = { id: 'tx', customerId: 'customer', amount: 1000, date: '2026-11-01', paymentType: 'cash', status: 'paired', allocations: [payment, { ...payment, id: 'second', amount: 0, originalAmount: 700 }] } as import('../../src/types.js').BankTransaction;
  const deposit = { ...tx, id: 'deposit', amount: 500, allocations: [] };
  const rows = customerPaymentHistory([payment], [], [], 'customer', 'all', 'all', sort, [tx, deposit]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.amount).sort((a,b) => a-b), [500,1000]);
  assert.equal(customerPaymentHistory([payment], [], [], 'customer', 'bank', 'all', sort, [tx, deposit]).length, 0);
});

test('payments split across customers attribute only each customer share', () => {
  const tx = { id: 'shared', customerId: 'customer', amount: 1000, date: '2026-11-01', status: 'paired', paymentType: 'bank', allocations: [{ ...payment, amount: 300 }, { ...payment, id: 'b', customerId: 'other', paymentScheduleId: 'other-schedule', amount: 700 }] } as import('../../src/types.js').BankTransaction;
  const a = customerPaymentHistory([], [], [], 'customer', 'all', 'all', sort, [tx]);
  const b = customerPaymentHistory([], [], [], 'other', 'all', 'all', sort, [tx]);
  assert.equal(a[0].amount, 300);
  assert.equal(b[0].amount, 700);
  assert.equal(b[0].kind === 'payment' && b[0].allocation.paymentScheduleId, 'other-schedule');
});
