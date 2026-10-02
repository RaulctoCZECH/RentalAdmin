import { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import { customerCreditLedger, customers, paymentSchedules, rentals } from '../db/schema.js';
import { currentBillingPeriod, maxBillingPeriod } from '../utils/billingHorizon.js';

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function periodBounds(period: string) {
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    year,
    month,
    start: `${period}-01`,
    end: `${period}-${String(lastDay).padStart(2, '0')}`,
    dueDate: `${period}-15`,
  };
}

function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export default async function billingRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/periods', async (_request, reply) => {
    try {
      const stored = await db
        .selectDistinct({ period: paymentSchedules.period })
        .from(paymentSchedules)
        .orderBy(asc(paymentSchedules.period));

      const horizon = maxBillingPeriod();
      const periods = new Set(stored.map((row) => row.period).filter((period) => period <= horizon));
      periods.add(currentBillingPeriod());
      periods.add(horizon);

      return { periods: Array.from(periods).sort().reverse() };
    } catch (error) {
      fastify.log.error(error);
      return reply.status(500).send({ error: 'Failed to load billing periods' });
    }
  });

  fastify.post<{ Body: { period?: string } }>('/ensure-period', async (request, reply) => {
    const period = String(request.body?.period ?? '').trim();
    if (!PERIOD_PATTERN.test(period)) {
      return reply.status(400).send({ error: 'Period must use YYYY-MM format' });
    }

    if (period > maxBillingPeriod()) {
      return reply.status(400).send({ error: `Předpisy lze generovat nejvýše do období ${maxBillingPeriod()}.` });
    }

    const bounds = periodBounds(period);
    const today = new Date().toISOString().slice(0, 10);

    try {
      const result = await db.transaction(async (tx) => {
        const eligibleRentals = await tx
          .select()
          .from(rentals)
          .where(and(
            lte(rentals.startDate, bounds.end),
            or(isNull(rentals.endDate), gte(rentals.endDate, bounds.start)),
            or(
              eq(rentals.status, 'active'),
              and(
                inArray(rentals.status, ['terminated', 'ended']),
                isNotNull(rentals.endDate),
              ),
            ),
          ))
          .orderBy(asc(rentals.startDate), asc(rentals.createdAt));

        if (eligibleRentals.length === 0) {
          return { created: 0, creditApplied: '0.00', paidByCredit: 0 };
        }

        const customerIds = Array.from(new Set(eligibleRentals.map((rental) => rental.customerId)));
        // Serialise wallet mutations so concurrent ensure requests cannot spend a credit twice.
        const lockedCustomers = await tx
          .select()
          .from(customers)
          .where(inArray(customers.id, customerIds))
          .for('update');
        const customerById = new Map(lockedCustomers.map((customer) => [customer.id, customer]));

        const inserted = [] as Array<typeof paymentSchedules.$inferSelect>;
        for (const rental of eligibleRentals) {
          const customer = customerById.get(rental.customerId);
          if (!customer) continue;

          const amount = money(Number(rental.monthlyPrice) * rental.quantity);
          const [schedule] = await tx
            .insert(paymentSchedules)
            .values({
              rentalId: rental.id,
              customerId: rental.customerId,
              period,
              periodMonth: bounds.month,
              periodYear: bounds.year,
              variableSymbol: rental.variableSymbol || customer.variableSymbol,
              periodStartDate: rental.startDate > bounds.start ? rental.startDate : bounds.start,
              periodEndDate: rental.endDate && rental.endDate < bounds.end ? rental.endDate : bounds.end,
              dueDate: bounds.dueDate,
              scheduledAmount: amount.toFixed(2),
              paidAmount: '0.00',
              remainingAmount: amount.toFixed(2),
              status: bounds.dueDate < today ? 'overdue' : 'unpaid',
              isPrepaid: false,
            })
            .onConflictDoNothing()
            .returning();
          if (schedule) inserted.push(schedule);
        }

        const creditByCustomer = new Map(
          lockedCustomers.map((customer) => [customer.id, money(Number(customer.creditBalance))]),
        );
        let totalApplied = 0;
        let paidByCredit = 0;

        for (const schedule of inserted) {
          const balance = creditByCustomer.get(schedule.customerId) ?? 0;
          const scheduledAmount = Number(schedule.scheduledAmount);
          const applied = money(Math.min(balance, scheduledAmount));
          if (applied <= 0) continue;

          const remaining = money(scheduledAmount - applied);
          await tx.update(paymentSchedules).set({
            paidAmount: applied.toFixed(2),
            remainingAmount: remaining.toFixed(2),
            status: remaining === 0 ? 'paid' : 'partially_paid',
            lastPaymentDate: today,
            updatedAt: new Date(),
          }).where(eq(paymentSchedules.id, schedule.id));

          await tx.insert(customerCreditLedger).values({
            customerId: schedule.customerId,
            scheduleId: schedule.id,
            amount: (-applied).toFixed(2),
            entryType: 'credit_applied',
            note: `Automatický zápočet kreditu na předpis ${period}`,
          });

          creditByCustomer.set(schedule.customerId, money(balance - applied));
          totalApplied = money(totalApplied + applied);
          if (remaining === 0) paidByCredit += 1;
        }

        for (const [customerId, balance] of creditByCustomer) {
          const original = Number(customerById.get(customerId)?.creditBalance ?? 0);
          if (money(original) !== balance) {
            await tx.update(customers).set({
              creditBalance: balance.toFixed(2),
              updatedAt: new Date(),
            }).where(eq(customers.id, customerId));
          }
        }

        return {
          created: inserted.length,
          creditApplied: totalApplied.toFixed(2),
          paidByCredit,
        };
      });

      return { period, ...result };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to ensure billing period' });
    }
  });
}
