import { isPeriodBeyondHorizon } from '../utils/billingHorizon.js';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { bankTransactions, customers, customerCreditLedger, paymentAllocations, paymentSchedules, customerBankAccounts } from '../db/schema.js';
import { cents, decimal, maxCents } from '../shared/money.js';
import { pairPaymentSchema } from '../shared/contracts.js';
import { canonicalBankAccount } from '../shared/accounts.js';
import type { z } from 'zod';
export class PaymentError extends Error {
  constructor(message: string, readonly statusCode = 409) { super(message); }
}
export async function pairPayment(id: string, input: z.infer<typeof pairPaymentSchema>, appendOnly = false) {
  return db.transaction(async tx => {
    const [payment] = await tx.select().from(bankTransactions).where(eq(bankTransactions.id, id)).for('update');
    if (!payment) throw new PaymentError('Platba nebyla nalezena.', 404);
    if (payment.status === 'cancelled') throw new PaymentError('Stornovanou platbu nelze přiřadit.');
    const existing = await tx.select().from(paymentAllocations).where(eq(paymentAllocations.bankTransactionId, id));
    const scheduleIds = [...new Set(input.allocations.map(item => item.scheduleId))];
    const scheduleCustomers = scheduleIds.length
      ? await tx.select({ id: paymentSchedules.id, customerId: paymentSchedules.customerId })
          .from(paymentSchedules).where(inArray(paymentSchedules.id, scheduleIds))
      : [];
    const distinctAllocationCustomers = [...new Set(scheduleCustomers.map(row => row.customerId))];
    if (distinctAllocationCustomers.length > 1) {
      throw new PaymentError('Jednu platbu lze přiřadit pouze jednomu zákazníkovi.', appendOnly ? 403 : 409);
    }
    const existingOwner = existing[0]?.customerId ?? (payment.status !== 'unassigned' ? payment.customerId : null);
    const ownerCustomerId = input.customerId ?? existingOwner ?? distinctAllocationCustomers[0] ?? null;
    if (appendOnly && (payment.paymentType !== 'bank' || !ownerCustomerId ||
      (payment.customerId && payment.customerId !== ownerCustomerId) ||
      existing.some(row => row.customerId !== ownerCustomerId))) {
      throw new PaymentError('Přiřadit lze pouze volnou část bankovní platby stejnému zákazníkovi.', 403);
    }
    if (ownerCustomerId && (
      existing.some(row => row.customerId !== ownerCustomerId)
      || (existingOwner && existingOwner !== ownerCustomerId)
      || distinctAllocationCustomers.some(cid => cid !== ownerCustomerId)
    )) {
      throw new PaymentError('Platbu nelze rozdělit mezi více zákazníků. Nejprve ji odpárujte.', 409);
    }
    const credit = await tx.select().from(customerCreditLedger).where(eq(customerCreditLedger.paymentId, id));
    const creditedCents = credit.reduce((sum, row) => sum + cents(row.amount), 0n);
    const allocatedCents = existing.reduce((sum, row) => sum + cents(row.amount), 0n);
    let available = cents(payment.amount) - allocatedCents - maxCents(0n, creditedCents);
    if (available <= 0n && input.allocations.length === 0) {
      throw new PaymentError('Platba již byla převedena na kredit. Nejprve ji odpárujte.');
    }
    if (available <= 0n) {
      throw new PaymentError('Platba již nemá žádnou volnou nezařazenou částku. Nejprve ji odpárujte.');
    }
    const created: typeof paymentAllocations.$inferSelect[] = [];
    const activeOwners = new Set<string>();
    const requireActiveOwner = async (customerId: string) => {
      if (activeOwners.has(customerId)) return;
      const [owner] = await tx.select({ isArchived: customers.isArchived }).from(customers)
        .where(eq(customers.id, customerId)).for('update');
      if (!owner || owner.isArchived) throw new PaymentError('Vyberte nearchivovaného zákazníka.');
      activeOwners.add(customerId);
    };
    if (ownerCustomerId) await requireActiveOwner(ownerCustomerId);
    for (const item of [...input.allocations].sort((a, b) => a.scheduleId.localeCompare(b.scheduleId))) {
      const amount = cents(item.amount);
      const [schedule] = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, item.scheduleId)).for('update');
      if (!schedule) throw new PaymentError('Předpis nebyl nalezen.', 404);
      if (isPeriodBeyondHorizon(schedule.period)) throw new PaymentError('Budoucí období nelze hradit předem. Přeplatek ponechte jako kredit.');
      if (schedule.status === 'cancelled') throw new PaymentError('Stornovaný předpis nelze uhradit.');
      if (ownerCustomerId && schedule.customerId !== ownerCustomerId) throw new PaymentError('Předpis patří jinému zákazníkovi.');
      await requireActiveOwner(schedule.customerId);
      if (amount <= 0n || amount > available || amount > cents(schedule.remainingAmount)) throw new PaymentError('Částka přesahuje zůstatek platby nebo předpisu.');
      const paid = cents(schedule.paidAmount) + amount;
      const remaining = cents(schedule.scheduledAmount) - paid;
      await tx.update(paymentSchedules).set({ paidAmount: decimal(paid), remainingAmount: decimal(remaining), status: remaining === 0n ? 'paid' : 'partially_paid', lastPaymentDate: schedule.lastPaymentDate && schedule.lastPaymentDate > payment.date ? schedule.lastPaymentDate : payment.date, updatedAt: new Date() }).where(eq(paymentSchedules.id, schedule.id));
      const rows = await tx.insert(paymentAllocations).values({ id: `ALLOC-${randomUUID()}`, bankTransactionId: id, paymentScheduleId: schedule.id, customerId: schedule.customerId, rentalId: schedule.rentalId, amount: decimal(amount), allocatedAt: new Date(`${payment.date}T00:00:00Z`), paymentType: payment.paymentType, receiptNumber: payment.receiptNumber, note: input.note }).returning();
      created.push(...rows);
      available -= amount;
    }
    if (appendOnly && !created.length) throw new PaymentError('Vyberte alespoň jeden otevřený předpis.', 400);
    let transferredToCredit = false;
    if (!appendOnly && available > 0n && input.customerId) {
      const [customer] = await tx.select().from(customers).where(eq(customers.id, ownerCustomerId)).for('update');
      if (!customer || customer.isArchived) throw new PaymentError('Vyberte aktivního zákazníka.');
      await tx.update(customers).set({ creditBalance: decimal(cents(customer.creditBalance) + available), updatedAt: new Date() }).where(eq(customers.id, customer.id));
      await tx.insert(customerCreditLedger).values({
        customerId: customer.id,
        paymentId: id,
        amount: decimal(available),
        entryType: 'overpayment',
        note: input.note || (payment.receiptNumber ? `Přeplatek z dokladu ${payment.receiptNumber}` : payment.vs ? `Přeplatek z platby (VS ${payment.vs})` : 'Přeplatek z platby'),
      });
      available = 0n;
      transferredToCredit = true;
    }
    if (input.rememberAccount && ownerCustomerId && payment.counterAccount) {
      const account = canonicalBankAccount(payment.counterAccount);
      if (!account) throw new PaymentError('Protiúčet nemá úplné číslo a kód banky. Doplňte jej ručně v detailu zákazníka.');
      if (input.rememberAccount.customerId !== ownerCustomerId) throw new PaymentError('Bankovní účet patří jinému zákazníkovi.');
      const known = await tx.select().from(customerBankAccounts).where(eq(customerBankAccounts.customerId, ownerCustomerId));
      if (!known.some(row => canonicalBankAccount(row.account) === account)) await tx.insert(customerBankAccounts).values({ customerId: ownerCustomerId, account, note: input.rememberAccount.note, verificationSource: 'automatic' });
    }

    const finalCustomerId = ownerCustomerId ?? created[0]?.customerId ?? null;
    const hasAllocationsOrCredit = existing.length + created.length > 0 || creditedCents > 0n || transferredToCredit;

    await tx.update(bankTransactions).set({
      status: available === 0n ? 'paired' : (hasAllocationsOrCredit ? 'partially_allocated' : 'unassigned'),
      customerId: finalCustomerId,
      updatedAt: new Date(),
    }).where(eq(bankTransactions.id, id));
    return created;
  });
}
