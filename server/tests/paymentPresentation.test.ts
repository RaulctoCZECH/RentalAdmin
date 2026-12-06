import assert from 'node:assert/strict';
import test from 'node:test';
import { hideInternalIds, paymentDocumentLabel, schedulePaymentMethod, lastValidPaymentDate } from '../../src/utils/paymentPresentation.js';
import type { BankTransaction, PaymentAllocation, PaymentSchedule } from '../../src/types.js';
const schedule = { id: 'schedule', paidAmount: 100, lastPaymentDate: '2026-11-20' } as PaymentSchedule;
const cash = { id: 'cash', bankTransactionId: 'cash-tx', paymentScheduleId: 'schedule', amount: 50, allocatedAt: '2026-11-02', paymentType: 'cash' } as PaymentAllocation;
const bank = { ...cash, id: 'bank', bankTransactionId: 'bank-tx', allocatedAt: '2026-11-01', paymentType: 'bank' } as PaymentAllocation;
const transactions = [{ id: 'cash-tx', paymentType: 'cash', status: 'paired', allocations: [cash] }, { id: 'bank-tx', paymentType: 'bank', status: 'paired', allocations: [bank] }] as BankTransaction[];
test('schedule methods reflect only valid payments including mixed cash and transfer', () => {
  assert.equal(schedulePaymentMethod(schedule, [], []), 'Kredit');
  assert.equal(schedulePaymentMethod({ ...schedule, paidAmount: 50 }, [cash], []), 'Hotovost');
  assert.equal(schedulePaymentMethod({ ...schedule, paidAmount: 50 }, [bank], []), 'Převod');
  assert.equal(schedulePaymentMethod(schedule, [cash, bank], transactions), 'Kombinovaně');
  assert.equal(schedulePaymentMethod({ ...schedule, paidAmount: 50 }, [cash, bank], [{ ...transactions[0], status: 'cancelled' }, transactions[1]]), 'Převod');
});
test('last payment is derived from valid allocations and disappears after full cancellation', () => {
  assert.equal(lastValidPaymentDate(schedule, [cash, bank], transactions), '2026-11-02');
  assert.equal(lastValidPaymentDate(schedule, [cash, bank], [{ ...transactions[0], status: 'cancelled' }, transactions[1]]), '2026-11-01');
  assert.equal(lastValidPaymentDate({ ...schedule, paidAmount: 0 }, [cash], transactions), undefined);
  assert.equal(lastValidPaymentDate(schedule, [], []), '2026-11-20');
});
test('notes and document labels never expose UUIDs or internal import hashes', () => {
  const id = '36a40bbc-8a25-47c0-ad1c-b833522ce56d';
  const gpcId = 'GPC-8c5d43e7ef449c4943a04511aebcb5995c0144ee283de81e56bf34d84b3cfb5a';
  assert.equal(hideInternalIds(`Storno TX-CASH-${id}.`), 'Storno interní záznam.');
  assert.equal(hideInternalIds(`Import ${gpcId} hotov`), 'Import interní záznam hotov');
  assert.equal(paymentDocumentLabel(id, 'Platba'), 'Platba');
  assert.equal(paymentDocumentLabel(gpcId, 'Platba'), 'Platba');
  assert.equal(paymentDocumentLabel('PPD-2026-000001'), 'PPD-2026-000001');
  assert.equal(paymentDocumentLabel('FV-202610-3606'), 'FV-202610-3606');
});

test('one fully assigned payment shares the paid schedule detail; split payments, credit and cancellations keep their own detail', async () => {
  const { unifiedScheduleForPayment } = await import('../../src/utils/paymentPresentation.js');
  const paid = { ...schedule, remainingAmount: 0, status: 'paid' } as PaymentSchedule;
  const tx = { ...transactions[0], amount: 50, allocations: [cash] };
  assert.equal(unifiedScheduleForPayment(tx, [paid]), 'schedule');
  assert.equal(unifiedScheduleForPayment({ ...tx, status: 'cancelled' }, [paid]), undefined);
  assert.equal(unifiedScheduleForPayment({ ...tx, creditAmount: 20 }, [paid]), undefined);
  assert.equal(unifiedScheduleForPayment({ ...tx, amount: 100, allocations: [cash, { ...bank, paymentScheduleId: 'other' }] }, [paid]), undefined);
  assert.equal(unifiedScheduleForPayment(tx, [{ ...paid, remainingAmount: 50 }]), undefined);
});

test('real legacy receipt numbers are recovered only when unambiguous', async () => {
  const { storedPaymentDocumentNumber } = await import('../../src/utils/paymentPresentation.js');
  const tx = { ...transactions[0], receiptNumber: undefined, allocations: [{ ...cash, receiptNumber: 'PPD-OLD-1' }] };
  assert.equal(storedPaymentDocumentNumber(tx), 'PPD-OLD-1');
  assert.equal(storedPaymentDocumentNumber({ ...tx, receiptNumber: 'PPD-NEW-1' }), 'PPD-NEW-1');
  assert.equal(storedPaymentDocumentNumber({ ...tx, allocations: [...tx.allocations, { ...bank, receiptNumber: 'PPD-OTHER' }] }), undefined);
});

test('payment dates come from the transaction rather than later assignment/import timestamps', async () => {
  const { allocationPaymentDate } = await import('../../src/utils/paymentPresentation.js');
  const imported = { ...cash, allocatedAt: '2026-09-19' };
  const tx = { ...transactions[0], date: '2026-08-11', allocations: [imported] };
  assert.equal(allocationPaymentDate(imported, [tx]), '2026-08-11');
  assert.equal(lastValidPaymentDate(schedule, [imported], [tx]), '2026-08-11');
});

test('bank transfers provide a payment confirmation reference without fabricating cash PPDs', async () => {
  const { paymentConfirmationNumber } = await import('../../src/utils/paymentPresentation.js');
  const gpcBank = {
    id: 'GPC-8c5d43e7ef449c4943a04511aebcb5995c0144ee283de81e56bf34d84b3cfb5a',
    date: '2026-10-15',
    paymentType: 'bank',
    status: 'paired',
    allocations: [],
  } as unknown as BankTransaction;
  assert.equal(paymentConfirmationNumber(gpcBank), 'PD20268435-BANKA');
  assert.equal(paymentConfirmationNumber({ ...gpcBank, status: 'cancelled' }), undefined);
  assert.equal(paymentConfirmationNumber({ ...transactions[0], receiptNumber: undefined, allocations: [] }), undefined);
  assert.equal(paymentConfirmationNumber({ ...transactions[0], receiptNumber: 'PPD-2026-000001' }), 'PPD-2026-000001');
});

test('hasPaymentDetail excludes unallocated pairing-queue payments and includes paired, partial, credit, and cancelled items', async () => {
  const { hasPaymentDetail } = await import('../../src/utils/paymentPresentation.js');
  assert.equal(hasPaymentDetail({ ...transactions[1], status: 'requires_confirmation', allocations: [] }), false);
  assert.equal(hasPaymentDetail({ ...transactions[1], status: 'unassigned', allocations: [] }), false);
  assert.equal(hasPaymentDetail({ ...transactions[1], status: 'unassigned', allocations: [], creditAmount: 100 }), true);
  assert.equal(hasPaymentDetail({ ...transactions[1], status: 'partially_allocated', allocations: [bank] }), true);
  assert.equal(hasPaymentDetail({ ...transactions[1], status: 'paired', allocations: [bank] }), true);
  assert.equal(hasPaymentDetail({ ...transactions[0], status: 'cancelled', allocations: [] }), true);
});
