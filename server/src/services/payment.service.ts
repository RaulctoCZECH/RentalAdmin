import { isPeriodBeyondHorizon } from '../utils/billingHorizon.js';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { bankTransactions, customers, customerCreditLedger, paymentAllocations, paymentSchedules, customerBankAccounts } from '../db/schema.js';
import { cents, decimal } from '../shared/money.js';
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
    if (appendOnly && (payment.paymentType !== 'bank' || !input.customerId ||
      (payment.customerId && payment.customerId !== input.customerId) ||
      existing.some(row => row.customerId !== input.customerId))) {
      throw new PaymentError('Přiřadit lze pouze volnou část bankovní platby stejnému zákazníkovi.',403);
    }
    const credit = await tx.select().from(customerCreditLedger).where(eq(customerCreditLedger.paymentId, id));
    // Once money has entered the credit ledger, reallocation must reverse that
    // ledger first. Otherwise the same funds could pay twice.
    if (credit.length) throw new PaymentError('Platba již byla převedena na kredit. Nejprve ji odpárujte.');
    let available = cents(payment.amount) - existing.reduce((sum, row) => sum + cents(row.amount), 0n);
    const created: typeof paymentAllocations.$inferSelect[] = [];
    for (const item of [...input.allocations].sort((a, b) => a.scheduleId.localeCompare(b.scheduleId))) {
      const amount = cents(item.amount);
      const [schedule] = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, item.scheduleId)).for('update');
      if (!schedule) throw new PaymentError('Předpis nebyl nalezen.', 404);
      if (isPeriodBeyondHorizon(schedule.period)) throw new PaymentError('Budoucí období nelze hradit předem. Přeplatek ponechte jako kredit.');
      if (schedule.status === 'cancelled') throw new PaymentError('Stornovaný předpis nelze uhradit.');
      if (input.customerId && schedule.customerId !== input.customerId) throw new PaymentError('Předpis patří jinému zákazníkovi.');
      if (amount <= 0n || amount > available || amount > cents(schedule.remainingAmount)) throw new PaymentError('Částka přesahuje zůstatek platby nebo předpisu.');
      const paid = cents(schedule.paidAmount) + amount;
      const remaining = cents(schedule.scheduledAmount) - paid;
      await tx.update(paymentSchedules).set({ paidAmount: decimal(paid), remainingAmount: decimal(remaining), status: remaining === 0n ? 'paid' : 'partially_paid', lastPaymentDate: payment.date, updatedAt: new Date() }).where(eq(paymentSchedules.id, schedule.id));
      const rows = await tx.insert(paymentAllocations).values({ id: `ALLOC-${randomUUID()}`, bankTransactionId: id, paymentScheduleId: schedule.id, customerId: schedule.customerId, rentalId: schedule.rentalId, amount: decimal(amount), allocatedAt: new Date(`${payment.date}T00:00:00Z`), paymentType: payment.paymentType, receiptNumber: payment.receiptNumber, note: input.note }).returning();
      created.push(...rows);
      available -= amount;
    }
    if (appendOnly && !created.length) throw new PaymentError('Vyberte alespoň jeden otevřený předpis.',400);
    if (!appendOnly && available > 0n && input.customerId) {
      const [customer] = await tx.select().from(customers).where(eq(customers.id, input.customerId)).for('update');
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
    }
    if (input.rememberAccount && input.customerId && payment.counterAccount) {
      const account = canonicalBankAccount(payment.counterAccount);
      if (!account) throw new PaymentError('Protiúčet nemá úplné číslo a kód banky. Doplňte jej ručně v detailu zákazníka.');
      if (input.rememberAccount.customerId !== input.customerId) throw new PaymentError('Bankovní účet patří jinému zákazníkovi.');
      const known = await tx.select().from(customerBankAccounts).where(eq(customerBankAccounts.customerId,input.customerId));
      if (!known.some(row=>canonicalBankAccount(row.account)===account)) await tx.insert(customerBankAccounts).values({customerId:input.customerId,account,note:input.rememberAccount.note ?? input.rememberAccount.payerName,verificationSource:'automatic'});
    }
    
    const finalCustomerId = input.customerId || (created.length > 0 ? created[0].customerId : null);
    
    await tx.update(bankTransactions).set({ 
      status: available === 0n ? 'paired' : (existing.length + created.length > 0 ? 'partially_allocated' : 'unassigned'), 
      customerId: finalCustomerId,
      updatedAt: new Date() 
    }).where(eq(bankTransactions.id, id));
    return created;
  });
}
