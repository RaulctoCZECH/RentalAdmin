import { generateBillingSchedule, type FirstMonthMode } from '../services/billing.service.js';
import { cents, decimal, multiplyMoney } from '../shared/money.js';
import { historicalScheduleSchema } from '../shared/contracts.js';
import { ZodError } from 'zod';
import { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, gt, lt, ne } from 'drizzle-orm';
import { db } from '../db/index.js';
import { customerCreditLedger, customers, paymentSchedules, rentals } from '../db/schema.js';
import { currentBillingPeriod, maxBillingPeriod } from '../utils/billingHorizon.js';
import { todayInPrague } from '../shared/dates.js';
import { payerVariableSymbol } from '../services/variableSymbol.service.js';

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

export default async function billingRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get<{Querystring:{period?:string}}>('/preview-period',async(request,reply)=>{
    const period=String(request.query.period||'');
    if(!PERIOD_PATTERN.test(period)||period>maxBillingPeriod())return reply.code(400).send({error:'Zvolte platné období v povoleném horizontu.'});
    const bounds=periodBounds(period);
    const [allRentals,allCustomers,existing]=await Promise.all([db.select().from(rentals),db.select().from(customers),db.select().from(paymentSchedules)]);
    const balances=new Map(allCustomers.map(c=>[c.id,cents(c.creditBalance)]));
    let created=0,total=0n,credit=0n;
    for(const rental of allRentals.sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.createdAt.getTime()-b.createdAt.getTime())){
      const customer=allCustomers.find(c=>c.id===rental.customerId);
      if(!customer||customer.isArchived||!['active','terminated','ended'].includes(rental.status)||rental.startDate>bounds.end||(rental.endDate&&rental.endDate<bounds.start))continue;
      const stored=existing.find(s=>s.rentalId===rental.id&&s.period===period);
      const row=stored ?? generateBillingSchedule({rentalId:rental.id,customerId:rental.customerId,startDate:rental.startDate,endDate:rental.endDate||undefined,monthlyPrice:multiplyMoney(rental.monthlyPrice,rental.quantity),billingDayInMonth:rental.billingDayInMonth,variableSymbol:payerVariableSymbol(customer.variableSymbol, rental.variableSymbol),firstMonthMode:rental.firstMonthMode as FirstMonthMode,throughDate:bounds.end}).find(s=>s.period===period);
      if(!row)continue;
      if(!stored){created++;total+=cents(row.scheduledAmount);}
      if(row.status==='cancelled'||cents(row.remainingAmount)<=0n)continue;
      if(existing.some(s=>s.customerId===customer.id&&s.period<period&&s.status!=='cancelled'&&cents(s.remainingAmount)>0n))continue;
      const balance=balances.get(customer.id)||0n,amount=cents(row.remainingAmount),applied=balance<amount?balance:amount;credit+=applied;balances.set(customer.id,balance-applied);
    }
    return {period,created,scheduledAmount:decimal(total),creditApplied:decimal(credit)};
  });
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
    const today = todayInPrague();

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
          if (!customer || customer.isArchived) continue;

          const row = generateBillingSchedule({
            rentalId: rental.id, customerId: rental.customerId, startDate: rental.startDate,
            endDate: rental.endDate ?? undefined, monthlyPrice: multiplyMoney(rental.monthlyPrice, rental.quantity),
            billingDayInMonth: rental.billingDayInMonth, variableSymbol: payerVariableSymbol(customer.variableSymbol, rental.variableSymbol),
            firstMonthMode: rental.firstMonthMode as FirstMonthMode, throughDate: bounds.end,
          }).find(row => row.period === period);
          if (!row) continue;
          const [schedule] = await tx.insert(paymentSchedules).values(row)
            .onConflictDoNothing()
            .returning();
          if (schedule) inserted.push(schedule);
        }

        const creditByCustomer = new Map(
          lockedCustomers.map((customer) => [customer.id, cents(customer.creditBalance)]),
        );
        let totalApplied = 0n;
        let paidByCredit = 0;

        // Existing future rows become payable only once their month arrives.
        const creditSchedules = await tx.select().from(paymentSchedules).where(and(
          inArray(paymentSchedules.rentalId, eligibleRentals.map(rental => rental.id)),
          eq(paymentSchedules.period, period),
          ne(paymentSchedules.status, 'cancelled'),
          gt(paymentSchedules.remainingAmount, '0'),
        )).orderBy(asc(paymentSchedules.dueDate), asc(paymentSchedules.id)).for('update');
        for (const schedule of creditSchedules) {
          if (customerById.get(schedule.customerId)?.isArchived) continue;
          const [olderDebt]=await tx.select({id:paymentSchedules.id}).from(paymentSchedules).where(and(eq(paymentSchedules.customerId,schedule.customerId),lt(paymentSchedules.period,period),ne(paymentSchedules.status,'cancelled'),gt(paymentSchedules.remainingAmount,'0'))).limit(1);
          if(olderDebt)continue; // Do not spend a wallet on a newer period ahead of an existing debt.
          const balance = creditByCustomer.get(schedule.customerId) ?? 0n;
          const outstanding = cents(schedule.remainingAmount);
          const applied = balance < outstanding ? balance : outstanding;
          if (applied <= 0) continue;

          const remaining = outstanding - applied;
          await tx.update(paymentSchedules).set({
            paidAmount: decimal(cents(schedule.paidAmount) + applied),
            remainingAmount: decimal(remaining),
            status: remaining === 0n ? 'paid' : 'partially_paid',
            lastPaymentDate: today,
            updatedAt: new Date(),
          }).where(eq(paymentSchedules.id, schedule.id));

          await tx.insert(customerCreditLedger).values({
            customerId: schedule.customerId,
            scheduleId: schedule.id,
            amount: decimal(-applied),
            entryType: 'credit_applied',
            note: `Automatický zápočet kreditu na předpis ${period}`,
          });

          creditByCustomer.set(schedule.customerId, balance - applied);
          totalApplied = totalApplied + applied;
          if (remaining === 0n) paidByCredit += 1;
        }

        for (const [customerId, balance] of creditByCustomer) {
          const original = cents(customerById.get(customerId)?.creditBalance ?? '0');
          if (original !== balance) {
            await tx.update(customers).set({
              creditBalance: decimal(balance),
              updatedAt: new Date(),
            }).where(eq(customers.id, customerId));
          }
        }

        return {
          created: inserted.length,
          creditApplied: decimal(totalApplied),
          paidByCredit,
        };
      });

      return { period, ...result };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to ensure billing period' });
    }
  });

  fastify.post('/import-schedule', async (request, reply) => {
    try {
      const parsed = historicalScheduleSchema.parse(request.body);
      if (cents(parsed.paidAmount) !== 0n || cents(parsed.remainingAmount) !== cents(parsed.scheduledAmount)) return reply.code(409).send({ error: 'Historické úhrady musí být doloženy skutečnými platbami a přiřazeny samostatně.' });
      const [rental] = await db.select().from(rentals).where(eq(rentals.id, parsed.rentalId));
      if (!rental || rental.customerId !== parsed.customerId) return reply.code(400).send({ error: 'Pronájem nepatří vybranému zákazníkovi.' });
      const [existing] = await db.select().from(paymentSchedules).where(and(eq(paymentSchedules.rentalId, parsed.rentalId), eq(paymentSchedules.period, parsed.period)));
      if (existing) return reply.code(409).send({ error: 'Předpis již existuje. Import nesmí přepsat jeho historii.' });
      const [year, month] = parsed.period.split('-').map(Number);

      const [schedule] = await db
        .insert(paymentSchedules)
        .values({
          rentalId: parsed.rentalId,
          customerId: parsed.customerId,
          period: parsed.period,
          periodMonth: month,
          periodYear: year,
          periodStartDate: parsed.periodStartDate,
          periodEndDate: parsed.periodEndDate,
          dueDate: parsed.dueDate,
          scheduledAmount: parsed.scheduledAmount,
          paidAmount: parsed.paidAmount,
          remainingAmount: parsed.remainingAmount,
          variableSymbol: parsed.variableSymbol ?? null,
          status: parsed.status,
          note: parsed.note ?? null,
          isImported: true,
          importedAt: parsed.importedAt ? new Date(parsed.importedAt) : new Date(),
        })
        .onConflictDoUpdate({
          target: [paymentSchedules.rentalId, paymentSchedules.periodMonth, paymentSchedules.periodYear],
          set: {
            scheduledAmount: parsed.scheduledAmount,
            paidAmount: parsed.paidAmount,
            remainingAmount: parsed.remainingAmount,
            status: parsed.status,
            isImported: true,
            importedAt: parsed.importedAt ? new Date(parsed.importedAt) : new Date(),
            updatedAt: new Date(),
          },
        })
        .returning();

      return reply.status(201).send(schedule);
    } catch (error) {
      request.log.error(error);
      if (error instanceof ZodError) {
        return reply.status(400).send({ error: error.issues[0]?.message || 'Neplatná data předpisu.' });
      }
      return reply.status(500).send({ error: 'Failed to import historical schedule' });
    }
  });
}
