import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { bankTransactions, customerCreditLedger, customers, paymentAllocations, paymentSchedules } from '../db/schema.js';
import { cents, decimal, minCents } from '../shared/money.js';
import { PaymentError } from './payment.service.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Preserve gross receipt items, move only the excess of active allocations to credit.
 * For old settlements the existing un-attributed credit is re-linked, never paid twice.
 */
export async function reconcileSettlementAllocations(tx: Tx, scheduleId: string) {
  const [schedule] = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, scheduleId)).for('update');
  if (!schedule) throw new PaymentError('Předpis nebyl nalezen.', 404);
  const rows = await tx.select({ allocation: paymentAllocations }).from(paymentAllocations)
    .innerJoin(bankTransactions, eq(bankTransactions.id, paymentAllocations.bankTransactionId))
    .where(and(eq(paymentAllocations.paymentScheduleId, scheduleId), ne(bankTransactions.status, 'cancelled')))
    .orderBy(asc(paymentAllocations.createdAt), asc(paymentAllocations.id));
  const assigned = rows.reduce((sum, row) => sum + cents(row.allocation.amount), 0n);
  const creditEntries = await tx.select().from(customerCreditLedger).where(and(
    eq(customerCreditLedger.scheduleId, scheduleId),
    sql`${customerCreditLedger.entryType} IN ('credit_applied', 'credit_released')`,
  ));
  const usedCredit = -creditEntries.reduce((sum, row) => sum + cents(row.amount), 0n);
  if (usedCredit < 0n) throw new PaymentError('Zápočty kreditu vyžadují kontrolu správce.');
  const paid = cents(schedule.paidAmount);
  if (assigned + usedCredit < paid) throw new PaymentError('Historická úhrada nemá úplné vazby na platby. Nejprve ji musí zkontrolovat správce.');
  if (assigned + usedCredit === paid) return;
  const excess = assigned + usedCredit - paid;
  const legacyEntries = await tx.select().from(customerCreditLedger).where(and(
    eq(customerCreditLedger.scheduleId, scheduleId),
    sql`${customerCreditLedger.paymentId} IS NULL`,
    eq(customerCreditLedger.entryType, 'overpayment'),
  ));
  const legacyCredit = legacyEntries.reduce((sum, row) => sum + cents(row.amount), 0n);
  if (legacyCredit !== 0n && legacyCredit !== excess) throw new PaymentError('Historický kredit neodpovídá vyúčtování. Je nutná kontrola správce.');
  if (legacyEntries.length) {
    for (const entry of legacyEntries) await tx.delete(customerCreditLedger).where(eq(customerCreditLedger.id, entry.id));
  } else {
    await tx.update(customers).set({ creditBalance: sql`${customers.creditBalance} + ${decimal(excess)}`, updatedAt: new Date() })
      .where(eq(customers.id, schedule.customerId));
  }
  // Credit was applied when the schedule was created, before incoming payments.
  const retainedCredit = minCents(usedCredit, paid);
  const releasedCredit = usedCredit - retainedCredit;
  if (releasedCredit > 0n) await tx.insert(customerCreditLedger).values({
    customerId: schedule.customerId, scheduleId, amount: decimal(releasedCredit),
    entryType: 'credit_released', note: 'Vrácení nevyužitého zápočtu kreditu po úpravě předpisu',
  });
  let retain = paid - retainedCredit;
  for (const { allocation } of rows) {
    const original = cents(allocation.amount);
    const applied = minCents(original, retain);
    retain -= applied;
    const credited = original - applied;
    if (credited === 0n) continue;
    await tx.update(paymentAllocations).set({
      amount: decimal(applied), originalAmount: allocation.originalAmount ?? allocation.amount,
    }).where(eq(paymentAllocations.id, allocation.id));
    await tx.insert(customerCreditLedger).values({
      customerId: schedule.customerId, paymentId: allocation.bankTransactionId, scheduleId,
      amount: decimal(credited), entryType: 'overpayment', note: 'Přeplatek ze závěrečného vyúčtování; převedeno z platby do kreditu',
    });
  }
}
