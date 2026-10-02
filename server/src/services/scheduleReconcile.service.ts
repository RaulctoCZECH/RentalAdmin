import { and, eq, gt, gte, inArray, ne, sql } from 'drizzle-orm';
import { paymentSchedules } from '../db/schema.js';
import { db } from '../db/index.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const untouched = (rentalId: string) => and(
  eq(paymentSchedules.rentalId, rentalId),
  ne(paymentSchedules.period, 'ODKUP'),
  inArray(paymentSchedules.status, ['unpaid', 'overdue']),
  eq(paymentSchedules.paidAmount, '0'),
);

/** Smaže nezaplacené předpisy za období po `lastBilledPeriod` (YYYY-MM). Uhrazené řádky zůstávají kvůli auditu. */
export async function removeUntouchedSchedulesAfter(tx: Tx, rentalId: string, lastBilledPeriod: string): Promise<number> {
  const removed = await tx
    .delete(paymentSchedules)
    .where(and(untouched(rentalId), gt(paymentSchedules.period, lastBilledPeriod)))
    .returning({ id: paymentSchedules.id });
  return removed.length;
}

/** Přepočítá dosud nedotčené předpisy od období `fromPeriod` na novou měsíční cenu; poměrné a závěrečné řádky nechává. */
export async function repriceUntouchedSchedules(tx: Tx, rentalId: string, fromPeriod: string, monthlyAmount: number): Promise<number> {
  const amount = monthlyAmount.toFixed(2);
  const updated = await tx
    .update(paymentSchedules)
    .set({ scheduledAmount: amount, remainingAmount: amount, updatedAt: new Date() })
    .where(and(
      untouched(rentalId),
      gte(paymentSchedules.period, fromPeriod),
      sql`${paymentSchedules.periodStartDate} = ${paymentSchedules.period} || '-01'`,
      sql`coalesce(${paymentSchedules.note}, '') not like '%vyúčtování%'`,
    ))
    .returning({ id: paymentSchedules.id });
  return updated.length;
}
