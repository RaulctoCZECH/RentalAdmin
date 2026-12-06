import { cents, decimal, maxCents, minCents, money, multiplyMoney, type MoneyInput } from '../shared/money.js';
import { and, eq, gt, gte, inArray, ne, sql } from 'drizzle-orm';
import { paymentSchedules, rentals } from '../db/schema.js';
import { db } from '../db/index.js';
import { generateBillingSchedule, type FirstMonthMode } from './billing.service.js';
import { scheduleReduction } from './scheduleAdjustment.service.js';
import { reconcileSettlementAllocations } from './settlementAllocation.service.js';
import { todayInPrague } from '../shared/dates.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const rentalPeriodCancellation = 'Zrušeno po ukončení pronájmu; úhrady převedeny do kreditu';

const untouched = (rentalId: string) => and(
  eq(paymentSchedules.rentalId, rentalId),
  ne(paymentSchedules.period, 'ODKUP'),
  inArray(paymentSchedules.status, ['unpaid', 'overdue']),
  eq(paymentSchedules.paidAmount, '0'),
);

/** Stornuje budoucí předpisy, úhrady a zápočty vrátí do kreditu a uchová historii. */
export async function removeUntouchedSchedulesAfter(tx: Tx, rentalId: string, lastBilledPeriod: string): Promise<number> {
  const removed = await tx
    .update(paymentSchedules).set({ status: 'cancelled', paidAmount: '0.00', remainingAmount: '0.00', cancelledAt: new Date(), lastPaymentDate: null, note: rentalPeriodCancellation, updatedAt: new Date() })
    .where(and(eq(paymentSchedules.rentalId, rentalId), ne(paymentSchedules.period, 'ODKUP'), ne(paymentSchedules.status, 'cancelled'), gt(paymentSchedules.period, lastBilledPeriod)))
    .returning({ id: paymentSchedules.id });
  for (const row of removed) await reconcileSettlementAllocations(tx, row.id);
  return removed.length;
}

/** Přepočet hranic účtování a obnovení předpisů po prodloužení aktivního pronájmu. */
export async function reconcileRentalEndDate(tx: Tx, rental: typeof rentals.$inferSelect, previousEndDate: string | null) {
  const endPeriod = rental.endDate?.slice(0, 7);
  const oldEndPeriod = previousEndDate?.slice(0, 7);
  if (endPeriod) await removeUntouchedSchedulesAfter(tx, rental.id, endPeriod);
  const stored = await tx.select().from(paymentSchedules).where(and(
    eq(paymentSchedules.rentalId, rental.id), ne(paymentSchedules.period, 'ODKUP'),
  )).orderBy(paymentSchedules.period, paymentSchedules.id).for('update');
  const today = todayInPrague();
  const effectiveThrough = rental.endDate && rental.endDate < today ? rental.endDate : today;
  const allPlanned = rental.startDate <= effectiveThrough
    ? generateBillingSchedule({
        rentalId: rental.id,
        customerId: rental.customerId,
        startDate: rental.startDate,
        endDate: rental.endDate ?? undefined,
        monthlyPrice: multiplyMoney(rental.monthlyPrice, rental.quantity),
        billingDayInMonth: rental.billingDayInMonth,
        variableSymbol: rental.variableSymbol ?? undefined,
        firstMonthMode: rental.firstMonthMode as FirstMonthMode,
        throughDate: effectiveThrough,
      })
    : [];

  const candidates = stored.filter(schedule => schedule.status === 'cancelled'
    ? schedule.note === rentalPeriodCancellation && (!endPeriod || schedule.period <= endPeriod)
    : schedule.period === endPeriod || schedule.period === oldEndPeriod);

  if (candidates.length) {
    const throughDate = candidates[candidates.length - 1].periodEndDate;
    const candidateThrough = throughDate > effectiveThrough ? throughDate : effectiveThrough;
    const planned = generateBillingSchedule({
      rentalId: rental.id, customerId: rental.customerId, startDate: rental.startDate,
      endDate: rental.endDate ?? undefined, monthlyPrice: multiplyMoney(rental.monthlyPrice, rental.quantity),
      billingDayInMonth: rental.billingDayInMonth, variableSymbol: rental.variableSymbol ?? undefined,
      firstMonthMode: rental.firstMonthMode as FirstMonthMode,
      throughDate: rental.endDate && rental.endDate.slice(0, 7) === candidateThrough.slice(0, 7) ? rental.endDate : candidateThrough,
    });
    const plannedByPeriod = new Map(planned.map(row => [row.period, row]));
    for (const schedule of candidates) {
      const row = plannedByPeriod.get(schedule.period);
      if (!row) continue;
      const reduction = await scheduleReduction(tx, schedule.id);
      const target = maxCents(0n, cents(row.scheduledAmount) - reduction);
      const amount = reduction > 0n ? minCents(target, cents(schedule.scheduledAmount)) : target;
      const paid = minCents(amount, cents(schedule.paidAmount));
      const remaining = amount - paid;
      const restored = schedule.status === 'cancelled';
      await tx.update(paymentSchedules).set({
        scheduledAmount: decimal(amount),
        paidAmount: decimal(paid),
        remainingAmount: decimal(remaining),
        periodEndDate: row.periodEndDate,
        status: remaining === 0n ? 'paid' : paid > 0n ? 'partially_paid' : row.status,
        cancelledAt: null,
        cancelledBy: null,
        isPrepaid: false,
        lastPaymentDate: paid > 0n ? schedule.lastPaymentDate : null,
        note: restored ? 'Obnoveno po prodloužení pronájmu' : schedule.note,
        updatedAt: new Date(),
      }).where(eq(paymentSchedules.id, schedule.id));
      if (paid < cents(schedule.paidAmount)) await reconcileSettlementAllocations(tx, schedule.id);
    }
  }

  const storedPeriods = new Set(stored.map(s => s.period));
  const missing = allPlanned.filter(row => !storedPeriods.has(row.period));
  if (missing.length) {
    await tx.insert(paymentSchedules).values(missing).onConflictDoNothing();
  }
}

/** Přepočítá splatnost a stav nedotčených neuhrazených předpisů při změně dne splatnosti. */
export async function reconcileBillingDay(tx: Tx, rental: typeof rentals.$inferSelect) {
  const rows = await tx
    .select()
    .from(paymentSchedules)
    .where(and(
      untouched(rental.id),
      sql`not exists (select 1 from schedule_adjustments where schedule_id = ${paymentSchedules.id})`,
    ))
    .for('update');
  if (!rows.length) return 0;
  const today = todayInPrague();
  const currentMonth = today.slice(0, 7);
  for (const row of rows) {
    const daysInMonth = new Date(Date.UTC(row.periodYear, row.periodMonth, 0)).getUTCDate();
    const clampedDay = Math.min(rental.billingDayInMonth, daysInMonth);
    const candidateDue = `${row.period}-${String(clampedDay).padStart(2, '0')}`;
    const dueDate = candidateDue < row.periodStartDate ? row.periodStartDate : candidateDue;
    const overdue = dueDate < today || row.period < currentMonth;
    await tx.update(paymentSchedules).set({
      dueDate,
      status: cents(row.scheduledAmount) <= 0n ? 'paid' : overdue ? 'overdue' : 'unpaid',
      updatedAt: new Date(),
    }).where(eq(paymentSchedules.id, row.id));
  }
  return rows.length;
}

/** Přepočítá dosud nedotčené předpisy od období `fromPeriod` na novou měsíční cenu; poměrné a závěrečné řádky nechává. */
export async function repriceUntouchedSchedules(tx: Tx, rentalId: string, fromPeriod: string, monthlyAmount: MoneyInput): Promise<number> {
  const amount = money(monthlyAmount);
  const amountCents = cents(amount);
  const today = todayInPrague();
  const currentMonth = today.slice(0, 7);
  const targetRows = await tx
    .select()
    .from(paymentSchedules)
    .where(and(
      eq(paymentSchedules.rentalId, rentalId),
      ne(paymentSchedules.period, 'ODKUP'),
      eq(paymentSchedules.paidAmount, '0'),
      sql`(${paymentSchedules.status} IN ('unpaid', 'overdue') OR (${paymentSchedules.status} = 'paid' AND ${paymentSchedules.scheduledAmount} = 0))`,
      sql`not exists (select 1 from schedule_adjustments where schedule_id = ${paymentSchedules.id})`,
      gte(paymentSchedules.period, fromPeriod),
      sql`${paymentSchedules.periodStartDate} = date_trunc('month', ${paymentSchedules.periodStartDate})::date`,
      sql`${paymentSchedules.periodEndDate} = (date_trunc('month', ${paymentSchedules.periodStartDate}) + interval '1 month - 1 day')::date`,
      sql`coalesce(${paymentSchedules.note}, '') not like '%vyúčtování%'`,
    ))
    .for('update');
  for (const row of targetRows) {
    const nextStatus = amountCents <= 0n
      ? 'paid'
      : (row.dueDate < today || row.period < currentMonth) ? 'overdue' : 'unpaid';
    await tx.update(paymentSchedules).set({
      scheduledAmount: amount,
      remainingAmount: amount,
      status: nextStatus,
      updatedAt: new Date(),
    }).where(eq(paymentSchedules.id, row.id));
  }
  return targetRows.length;
}
