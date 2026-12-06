import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { paymentSchedules, scheduleAdjustments } from '../db/schema.js';
import { cents, decimal, maxCents } from '../shared/money.js';
import { todayInPrague } from '../shared/dates.js';
import { isPeriodBeyondHorizon, scheduleAccountingPeriod } from '../utils/billingHorizon.js';
import { PaymentError } from './payment.service.js';
import type { ScheduleAdjustmentInput } from '../shared/contracts.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function scheduleReduction(tx: Tx, scheduleId: string): Promise<bigint> {
  const [row] = await tx.select({ amount: sql<string>`coalesce(sum(${scheduleAdjustments.amount}), 0)` })
    .from(scheduleAdjustments).where(eq(scheduleAdjustments.scheduleId, scheduleId));
  return cents(row.amount);
}

export async function getScheduleAdjustments() {
  const rows = await db.select().from(scheduleAdjustments).orderBy(asc(scheduleAdjustments.createdAt), asc(scheduleAdjustments.id));
  const result = new Map<string, { id: string; kind: 'discount' | 'writeoff'; amount: number; occurredAt: string; reason: string }[]>();
  for (const row of rows) {
    const items = result.get(row.scheduleId) ?? [];
    items.push({ id: row.id, kind: row.kind as 'discount' | 'writeoff', amount: Number(decimal(cents(row.amount))), occurredAt: row.createdAt.toISOString(), reason: row.reason });
    result.set(row.scheduleId, items);
  }
  return result;
}

/** A concession reduces this charge only. Received money and its allocations stay intact. */
export async function adjustSchedule(scheduleId: string, input: ScheduleAdjustmentInput, actor: string) {
  return db.transaction(async tx => {
    const [schedule] = await tx.select().from(paymentSchedules).where(eq(paymentSchedules.id, scheduleId)).for('update');
    if (!schedule) throw new PaymentError('Předpis nebyl nalezen.', 404);
    if (isPeriodBeyondHorizon(scheduleAccountingPeriod(schedule))) {
      throw new PaymentError('Slevu nebo odpis lze zadat nejvýše na aktuální měsíc.', 409);
    }
    const remaining = cents(schedule.remainingAmount), reduction = cents(input.amount);
    if (schedule.status === 'cancelled' || remaining <= 0n) throw new PaymentError('U tohoto předpisu není nedoplatek ke snížení.');
    if (cents(input.expectedRemainingAmount) !== remaining) throw new PaymentError('Nedoplatek se mezitím změnil. Obnovte předpis a zkontrolujte částku.', 409);
    if (reduction <= 0n || reduction > remaining) throw new PaymentError('Částka musí být vyšší než nula a nejvýše ve výši nedoplatku.');
    if (input.kind === 'writeoff' && reduction !== remaining) throw new PaymentError('Úplný odpis musí odpovídat celému zbývajícímu nedoplatku.');
    const scheduledAfter = cents(schedule.scheduledAmount) - reduction;
    const remainingAfter = maxCents(0n, remaining - reduction);
    await tx.insert(scheduleAdjustments).values({ scheduleId, kind: input.kind, amount: decimal(reduction), scheduledBefore: schedule.scheduledAmount, scheduledAfter: decimal(scheduledAfter), reason: input.reason, createdBy: actor });
    const [updated] = await tx.update(paymentSchedules).set({
      scheduledAmount: decimal(scheduledAfter), remainingAmount: decimal(remainingAfter),
      status: remainingAfter === 0n && cents(schedule.paidAmount) > 0n ? 'paid' : cents(schedule.paidAmount) > 0n ? 'partially_paid' : remainingAfter > 0n && schedule.dueDate < todayInPrague() ? 'overdue' : 'unpaid',
      updatedAt: new Date(),
    }).where(eq(paymentSchedules.id, scheduleId)).returning();
    return updated;
  });
}
