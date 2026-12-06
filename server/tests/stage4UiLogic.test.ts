import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateCustomerDebt,
  getScheduleEffectiveStatus,
  isActuallyPaidSchedule,
  isPayableSchedule,
} from '../../src/utils/financeUtils.js';
import {
  canPairPayment,
  hasPaymentDetail,
  hideInternalIds,
  unassignedPaymentAmount,
} from '../../src/utils/paymentPresentation.js';
import { computeFloatingDropdownBounds } from '../../src/components/common/FloatingDropdown.js';
import { canonicalBankAccount } from '../src/shared/accounts.js';
import { terminationRentCents } from '../src/shared/terminationSettlement.js';
import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../../src/types.js';

test('PDF-1: isActuallyPaidSchedule excludes 0 Kč waived prescriptions and includes paid/prepaid', () => {
  const waived: PaymentSchedule = {
    id: 'sch-waived',
    rentalId: 'r-1',
    customerId: 'c-1',
    deviceId: 'd-1',
    period: '2026-11',
    dueDate: '2026-11-15',
    scheduledAmount: 0,
    paidAmount: 0,
    remainingAmount: 0,
    status: 'paid',
  };
  const realPaid: PaymentSchedule = {
    ...waived,
    id: 'sch-paid',
    scheduledAmount: 1000,
    paidAmount: 1000,
    remainingAmount: 0,
    status: 'paid',
  };
  const prepaid: PaymentSchedule = {
    ...realPaid,
    id: 'sch-prepaid',
    period: '2027-01',
    status: 'prepaid',
    isPrepaid: true,
  };

  assert.equal(isActuallyPaidSchedule(waived), false);
  assert.equal(isPayableSchedule(waived), false);
  assert.equal(isActuallyPaidSchedule(realPaid), true);
  assert.equal(isActuallyPaidSchedule(prepaid), true);
});

test('B-05 / D-03 / P2-20: partial credit payment with free remainder stays pairable and cancellation notes hide UUIDs', () => {
  const alloc: PaymentAllocation = {
    id: 'a-1',
    bankTransactionId: 'tx-1',
    paymentScheduleId: 'sch-1',
    customerId: 'c-1',
    deviceId: 'd-1',
    amount: 600,
    allocatedAt: '2026-11-10',
    paymentType: 'bank',
  };
  const partialWithCredit = {
    id: 'tx-1',
    amount: 1000,
    vs: '123456',
    date: '2026-11-10',
    paymentType: 'bank',
    status: 'partially_allocated',
    creditAmount: 200,
    allocations: [alloc],
  } as BankTransaction;

  assert.equal(unassignedPaymentAmount(partialWithCredit), 200);
  assert.equal(canPairPayment(partialWithCredit), true);
  assert.equal(hasPaymentDetail(partialWithCredit), true);

  const fullyCredited = {
    ...partialWithCredit,
    creditAmount: 400,
    status: 'paired',
  } as BankTransaction;
  assert.equal(unassignedPaymentAmount(fullyCredited), 0);
  assert.equal(canPairPayment(fullyCredited), false);

  const cancelledNote = hideInternalIds('Storno dokladu TX-CASH-36a40bbc-8a25-47c0-ad1c-b833522ce56d');
  assert.equal(cancelledNote.includes('36a40bbc'), false);
});

test('P2-18: calculateCustomerDebt exposes oldestDebtPeriod so past-only debtors sort before current-month debtors', () => {
  const pastOnlySchedule: PaymentSchedule = {
    id: 's-past',
    rentalId: 'r-past',
    customerId: 'c-past',
    deviceId: 'd-1',
    period: '2026-09',
    dueDate: '2026-09-15',
    scheduledAmount: 500,
    paidAmount: 0,
    remainingAmount: 500,
    status: 'overdue',
  };
  const currentSchedule: PaymentSchedule = {
    id: 's-curr',
    rentalId: 'r-curr',
    customerId: 'c-curr',
    deviceId: 'd-2',
    period: '2026-12',
    dueDate: '2026-12-01',
    scheduledAmount: 500,
    paidAmount: 0,
    remainingAmount: 500,
    status: 'overdue',
  };

  const pastDebt = calculateCustomerDebt('c-past', [pastOnlySchedule], '2026-12', '2026-12-06');
  const currDebt = calculateCustomerDebt('c-curr', [currentSchedule], '2026-12', '2026-12-06');

  assert.equal(pastDebt.currentDueDate, null);
  assert.equal(pastDebt.oldestDebtPeriod, '2026-09');
  assert.equal(currDebt.oldestDebtPeriod, '2026-12');
  assert.ok((pastDebt.oldestDebtPeriod || pastDebt.currentDueDate || '9999') < (currDebt.oldestDebtPeriod || currDebt.currentDueDate || '9999'));
  assert.equal(getScheduleEffectiveStatus(pastOnlySchedule, '2026-12-06'), 'overdue');
});

test('E-04: FloatingDropdown always avoids footer and never inflates maxHeight beyond available space', () => {
  const flippedAbove = computeFloatingDropdownBounds({
    rect: { top: 500, bottom: 540, left: 20, width: 300 },
    viewportWidth: 390,
    viewportHeight: 640,
    scale: 1,
    maxHeight: 224,
    dialogRect: { top: 40, bottom: 630 },
    headingRect: { bottom: 100 },
    footerRect: { top: 530 },
  });
  assert.equal(flippedAbove.top, undefined);
  assert.ok(flippedAbove.bottom !== undefined && flippedAbove.maxHeight <= 224);

  const clampedShort = computeFloatingDropdownBounds({
    rect: { top: 130, bottom: 170, left: 20, width: 300 },
    viewportWidth: 390,
    viewportHeight: 640,
    scale: 1,
    maxHeight: 224,
    dialogRect: { top: 80, bottom: 260 },
    headingRect: { bottom: 120 },
    footerRect: { top: 220 },
  });
  // spaceBelow = 220 - 4 - 170 - 4 = 42 (< 70); spaceAbove = 130 - 124 - 4 = 2 -> must stay <= 42, never 70!
  assert.ok(clampedShort.maxHeight <= 42);
});

test('E-03 & A-07: canonicalBankAccount deduplicates leading zeros and terminationRentCents handles firstMonthMode', () => {
  assert.equal(canonicalBankAccount('000987654/0100'), canonicalBankAccount('987654/0100'));
  const returned = new Date('2026-10-20T00:00:00Z');
  assert.equal(terminationRentCents('3100', 1, 'end_of_month', returned, '2026-10-16', 'prorated'), 160000n);
  assert.equal(terminationRentCents('3100', 1, 'end_of_month', returned, '2026-10-16', 'full'), 310000n);
  assert.equal(terminationRentCents('3100', 1, 'none', returned, '2026-10-16', 'prorated'), 0n);
});
