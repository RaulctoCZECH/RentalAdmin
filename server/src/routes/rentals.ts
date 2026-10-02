import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { rentals, equipment, customers, customerCreditLedger, paymentSchedules, bankTransactions, paymentAllocations } from '../db/schema.js';
import { eq, and, sql } from 'drizzle-orm';
import { generateBillingSchedule } from '../services/billing.service.js';
import { calculateTerminationRent } from '../services/terminationSettlement.service.js';
import { getErrorMessage } from '../utils/errors.js';
import { currentBillingPeriod } from '../utils/billingHorizon.js';
import { removeUntouchedSchedulesAfter, repriceUntouchedSchedules } from '../services/scheduleReconcile.service.js';

const RENTAL_STATUSES = ['active', 'terminated', 'ended', 'cancelled', 'archived'] as const;
type RentalStatus = typeof RENTAL_STATUSES[number];

// ---------------------------------------------------------------------------
// POST /api/rentals – Body
// ---------------------------------------------------------------------------

interface CreateRentalBody {
  customerId: string;
  equipmentId?: string;
  quantity?: number;
  monthlyPrice: string;
  billingDayInMonth?: number;
  variableSymbol?: string;
  installationAddress?: string;
  startDate: string;
  endDate?: string;
  note?: string;
  /** Způsob účtování prvního (neúplného) měsíce. Výchozí: 'prorated'. */
  firstMonthMode?: 'prorated' | 'full' | 'free';
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export default async function rentalsRoutes(fastify: FastifyInstance): Promise<void> {

  // GET /api/rentals – vrátí všechny aktivní pronájmy s daty zákazníka a zařízení
  fastify.get('/', async (request, reply) => {
    try {
      const allRentals = await db
        .select({
          rental: rentals,
          customerName: customers.name,
          customerIco: customers.ico,
          equipmentName: equipment.name,
          equipmentType: equipment.type,
          equipmentInternalCode: equipment.internalCode,
        })
        .from(rentals)
        .leftJoin(customers, eq(rentals.customerId, customers.id))
        .leftJoin(equipment, eq(rentals.equipmentId, equipment.id));

      return allRentals.map((row) => ({
        ...row.rental,
        customerName: row.customerName ?? null,
        customerIco: row.customerIco ?? null,
        equipmentName: row.equipmentName ?? null,
        equipmentType: row.equipmentType ?? null,
        equipmentInternalCode: row.equipmentInternalCode ?? null,
      }));
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch rentals' });
    }
  });

  // GET /api/rentals/:id – detail jednoho pronájmu
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const rows = await db
        .select({
          rental: rentals,
          customerName: customers.name,
          customerIco: customers.ico,
          equipmentName: equipment.name,
          equipmentType: equipment.type,
          equipmentInternalCode: equipment.internalCode,
        })
        .from(rentals)
        .leftJoin(customers, eq(rentals.customerId, customers.id))
        .leftJoin(equipment, eq(rentals.equipmentId, equipment.id))
        .where(eq(rentals.id, id))
        .limit(1);

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Rental not found' });
      }

      const row = rows[0];
      return {
        ...row.rental,
        customerName: row.customerName ?? null,
        customerIco: row.customerIco ?? null,
        equipmentName: row.equipmentName ?? null,
        equipmentType: row.equipmentType ?? null,
        equipmentInternalCode: row.equipmentInternalCode ?? null,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch rental' });
    }
  });

  // GET /api/rentals?customerId= – pronájmy konkrétního zákazníka
  fastify.get<{ Querystring: { customerId?: string; status?: string } }>(
    '/by-customer',
    async (request, reply) => {
      try {
        const { customerId, status } = request.query;
        if (!customerId || customerId.trim() === '') {
          return reply.status(400).send({ error: 'customerId query param is required' });
        }

        const conditions = [eq(rentals.customerId, customerId.trim())];
        if (status && RENTAL_STATUSES.includes(status.trim() as RentalStatus)) {
          conditions.push(eq(rentals.status, status.trim() as RentalStatus));
        }

        const rows = await db
          .select({
            rental: rentals,
            equipmentName: equipment.name,
            equipmentType: equipment.type,
            equipmentInternalCode: equipment.internalCode,
          })
          .from(rentals)
          .leftJoin(equipment, eq(rentals.equipmentId, equipment.id))
          .where(and(...conditions));

        return rows.map((row) => ({
          ...row.rental,
          equipmentName: row.equipmentName ?? null,
          equipmentType: row.equipmentType ?? null,
          equipmentInternalCode: row.equipmentInternalCode ?? null,
        }));
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch rentals by customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // POST /api/rentals
  //
  // Atomická transakce:
  //   1. Ověření zákazníka (není archivován) a zařízení (je dostupné)
  //   2. Vložení záznamu rentals
  //   3. Přepnutí equipment.status → 'rented' (pokud je equipmentId zadán)
  //   4. Deterministické vygenerování celé platební historie od startDate do dnes
  //      pomocí generateBillingSchedule(), vložení do payment_schedules
  // ---------------------------------------------------------------------------
  fastify.post<{ Body: CreateRentalBody }>('/', async (request, reply) => {
    try {
      const raw = request.body;

      // --- Validace vstupů ---
      if (!raw.customerId || String(raw.customerId).trim() === '') {
        return reply.status(400).send({ error: 'customerId is required' });
      }
      if (!raw.startDate || String(raw.startDate).trim() === '') {
        return reply.status(400).send({ error: 'startDate is required' });
      }
      if (!raw.monthlyPrice || isNaN(parseFloat(String(raw.monthlyPrice)))) {
        return reply.status(400).send({ error: 'monthlyPrice must be a valid number' });
      }

      const customerId = String(raw.customerId).trim();
      const startDate = String(raw.startDate).trim();
      const monthlyPrice = String(parseFloat(String(raw.monthlyPrice)).toFixed(2));
      const billingDayInMonth = Math.min(
        28,
        Math.max(1, Math.floor(Number(raw.billingDayInMonth ?? 15))),
      );
      const firstMonthMode: 'prorated' | 'full' | 'free' =
        raw.firstMonthMode === 'full' || raw.firstMonthMode === 'free'
          ? raw.firstMonthMode
          : 'prorated';
      const equipmentId =
        raw.equipmentId && String(raw.equipmentId).trim() !== ''
          ? String(raw.equipmentId).trim()
          : null;
      const quantity = Math.max(1, Math.floor(Number(raw.quantity ?? 1)));
      const endDate =
        raw.endDate && String(raw.endDate).trim() !== ''
          ? String(raw.endDate).trim()
          : null;
      const variableSymbol =
        raw.variableSymbol && String(raw.variableSymbol).trim() !== ''
          ? String(raw.variableSymbol).trim()
          : null;
      const installationAddress =
        raw.installationAddress && String(raw.installationAddress).trim() !== ''
          ? String(raw.installationAddress).trim()
          : null;
      const note =
        raw.note && String(raw.note).trim() !== '' ? String(raw.note).trim() : null;

      const result = await db.transaction(async (tx) => {
        // 1. Ověření zákazníka
        const custRows = await tx
          .select({ id: customers.id, isArchived: customers.isArchived })
          .from(customers)
          .where(eq(customers.id, customerId))
          .limit(1);

        if (custRows.length === 0) {
          throw new Error(`Customer "${customerId}" not found`);
        }
        if (custRows[0].isArchived) {
          throw new Error(`Customer "${customerId}" is archived and cannot have new rentals`);
        }

        // 2. Ověření zařízení (pokud je zadáno)
        if (equipmentId !== null) {
          const eqRows = await tx
            .select({ id: equipment.id, status: equipment.status, isArchived: equipment.isArchived })
            .from(equipment)
            .where(eq(equipment.id, equipmentId))
            .limit(1);

          if (eqRows.length === 0) {
            throw new Error(`Equipment "${equipmentId}" not found`);
          }
          if (eqRows[0].isArchived) {
            throw new Error(`Equipment "${equipmentId}" is archived`);
          }
          if (eqRows[0].status !== 'available' && eqRows[0].status !== 'maintenance') {
            throw new Error(
              `Equipment "${equipmentId}" is not available (current status: ${eqRows[0].status})`,
            );
          }
        }

        // 3. Vložení záznamu pronájmu
        const insertedRentals = await tx
          .insert(rentals)
          .values({
            customerId,
            equipmentId,
            quantity,
            monthlyPrice,
            billingDayInMonth,
            variableSymbol,
            installationAddress,
            startDate,
            endDate,
            note,
            status: 'active',
          })
          .returning();

        const rental = insertedRentals[0];

        // 4. Přepnutí statusu zařízení na 'rented'
        if (equipmentId !== null) {
          await tx
            .update(equipment)
            .set({ status: 'rented', updatedAt: new Date() })
            .where(eq(equipment.id, equipmentId));
        }

        // 5. Generování platebního plánu od startDate do dnes (včetně aktuálního měsíce)
        const billingRows = generateBillingSchedule({
          rentalId: rental.id,
          customerId,
          startDate,
          monthlyPrice,
          billingDayInMonth,
          variableSymbol: variableSymbol ?? undefined,
          endDate: endDate ?? undefined,
          firstMonthMode,
        });

        let insertedSchedules: typeof paymentSchedules.$inferSelect[] = [];
        if (billingRows.length > 0) {
          insertedSchedules = await tx
            .insert(paymentSchedules)
            .values(
              billingRows.map((row) => ({
                rentalId: row.rentalId,
                customerId: row.customerId,
                period: row.period,
                periodMonth: row.periodMonth,
                periodYear: row.periodYear,
                variableSymbol: row.variableSymbol,
                periodStartDate: row.periodStartDate,
                periodEndDate: row.periodEndDate,
                dueDate: row.dueDate,
                scheduledAmount: row.scheduledAmount,
                paidAmount: row.paidAmount,
                remainingAmount: row.remainingAmount,
                status: row.status,
                isPrepaid: row.isPrepaid,
              })),
            )
            .onConflictDoNothing()
            .returning();
        }

        return {
          rental,
          schedules: insertedSchedules.map(s => ({
            ...s,
            deviceId: equipmentId || rental.id
          }))
        };
      });

      return reply.status(201).send(result);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'Failed to create rental');
      const message = getErrorMessage(error);
      const isClientError = message.includes('not found') || message.includes('archived');
      const status = isClientError ? 400 : 500;
      return reply.status(status).send({
        error: isClientError ? message : 'Failed to create rental',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/rentals/:id/return – ukončení pronájmu (vrácení)
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string }; Body: { returnedAt?: string; settlementMode?: 'end_of_month' | 'prorated' | 'none'; paymentMethod?: 'cash' | 'bank'; note?: string; isBuyout?: boolean; buyoutPrice?: number; buyoutPaymentMethod?: 'cash' | 'bank'; soldToCustomerId?: string } }>(
    '/:id/return',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const returnedAt =
          request.body?.returnedAt && String(request.body.returnedAt).trim() !== ''
            ? String(request.body.returnedAt).trim()
            : new Date().toISOString().slice(0, 10);
        const rawSettlement = request.body?.settlementMode;
        const settlementMode = rawSettlement === 'prorated'
          ? 'prorated'
          : rawSettlement === 'none'
          ? 'none'
          : 'end_of_month';
        const paymentMethod = request.body?.paymentMethod === 'cash' ? 'cash' : 'bank';
        const returnedDate = new Date(`${returnedAt}T00:00:00Z`);
        if (Number.isNaN(returnedDate.getTime()) || returnedDate.toISOString().slice(0, 10) !== returnedAt) return reply.status(400).send({ error: 'Invalid return date' });
        const isBuyout = request.body?.isBuyout === true;
        const buyoutPrice = request.body?.buyoutPrice;
        if (isBuyout && (typeof buyoutPrice !== 'number' || !Number.isFinite(buyoutPrice) || buyoutPrice <= 0 || Math.abs(Math.round(buyoutPrice * 100) - buyoutPrice * 100) > 0.000001 || buyoutPrice > 9999999999.99)) {
          return reply.status(400).send({ error: 'Kupní cena musí být kladná částka v Kč s nejvýše dvěma desetinnými místy.' });
        }
        const monthEnd = new Date(Date.UTC(returnedDate.getUTCFullYear(), returnedDate.getUTCMonth() + 1, 0));

        const result = await db.transaction(async (tx) => {
          let rentalRows = await tx
            .select()
            .from(rentals)
            .where(eq(rentals.id, id))
            .for('update')
            .limit(1);

          if (rentalRows.length === 0) {
            rentalRows = await tx
              .select()
              .from(rentals)
              .where(and(eq(rentals.equipmentId, id), eq(rentals.status, 'active')))
              .for('update')
              .limit(1);
          }

          if (rentalRows.length === 0) {
            return null;
          }

          const rental = rentalRows[0];
          const rentalId = rental.id;
          if (rental.status !== 'active') {
            if (rental.status === 'terminated' && rental.returnedAt === returnedAt && rental.equipmentId) {
              const [equipmentRows, buyoutSchedules] = await Promise.all([
                tx.select().from(equipment).where(eq(equipment.id, rental.equipmentId)).limit(1),
                tx.select().from(paymentSchedules).where(and(
                  eq(paymentSchedules.rentalId, rental.id),
                  eq(paymentSchedules.period, 'ODKUP'),
                )).limit(1),
              ]);
              const currentEquipment = equipmentRows[0];
              const existingBuyout = buyoutSchedules[0];
              const buyoutPayments = existingBuyout ? await tx.select().from(paymentAllocations).where(and(
                eq(paymentAllocations.paymentScheduleId, existingBuyout.id),
                eq(paymentAllocations.paymentType, 'cash'),
              )) : [];
              const wasCashBuyout = buyoutPayments.some((payment) =>
                payment.amount === existingBuyout?.scheduledAmount && payment.note?.endsWith('při odkupu zařízení'),
              );
              if (isBuyout && currentEquipment?.status === 'sold' && currentEquipment.isArchived &&
                  (!request.body?.soldToCustomerId || request.body.soldToCustomerId === rental.customerId) &&
                  (request.body?.buyoutPaymentMethod === 'cash') === wasCashBuyout &&
                  currentEquipment.soldToCustomerId === rental.customerId &&
                  currentEquipment.soldAt?.toISOString().slice(0, 10) === returnedAt &&
                  currentEquipment.salePrice === buyoutPrice!.toFixed(2) &&
                  existingBuyout?.customerId === rental.customerId &&
                  existingBuyout.scheduledAmount === buyoutPrice!.toFixed(2)) {
                return rental;
              }
              if (!isBuyout && currentEquipment?.status === 'available' && !existingBuyout) {
                return rental;
              }
            }
            throw new Error('RENTAL_NOT_ACTIVE');
          }
          if (isBuyout && (!rental.equipmentId || (request.body?.soldToCustomerId && request.body.soldToCustomerId !== rental.customerId))) {
            throw new Error('INVALID_BUYOUT');
          }

          const period = returnedAt.slice(0, 7);
          let targetScheduleId: string | null = null;
          let targetScheduledAmount = 0;
          let targetRemainingAmount = 0;

          if (settlementMode === 'prorated') {
            const scheduleRows = await tx.select().from(paymentSchedules).where(and(
              eq(paymentSchedules.rentalId, rentalId),
              eq(paymentSchedules.period, period),
            )).limit(1);
            const proratedAmount = calculateTerminationRent(Number(rental.monthlyPrice), rental.quantity, 'prorated', returnedDate);

            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              const paidAmount = Number(schedule.paidAmount);
              const creditedAmount = Math.max(0, paidAmount - proratedAmount);
              const effectivePaid = Math.min(paidAmount, proratedAmount);
              const remaining = Math.max(0, proratedAmount - effectivePaid);
              targetScheduledAmount = proratedAmount;
              targetRemainingAmount = remaining;

              await tx.update(paymentSchedules).set({
                scheduledAmount: String(proratedAmount),
                paidAmount: String(effectivePaid),
                remainingAmount: String(remaining),
                periodEndDate: returnedAt,
                status: remaining === 0 ? 'paid' : effectivePaid > 0 ? 'partially_paid' : 'unpaid',
                isPrepaid: false,
                note: schedule.note ? `${schedule.note} | Závěrečné vyúčtování – poměrná část` : 'Závěrečné vyúčtování – poměrná část',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));

              if (creditedAmount > 0) {
                await tx.update(customers).set({
                  creditBalance: sql`${customers.creditBalance} + ${creditedAmount}`,
                  updatedAt: new Date(),
                }).where(eq(customers.id, rental.customerId));
                await tx.insert(customerCreditLedger).values({
                  customerId: rental.customerId,
                  scheduleId: schedule.id,
                  amount: String(creditedAmount),
                  entryType: 'overpayment',
                  note: `Kredit z poměrného vyúčtování pronájmu ${rental.id}`,
                });
              }
            } else {
              targetScheduledAmount = proratedAmount;
              targetRemainingAmount = proratedAmount;
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: rental.variableSymbol || '',
                periodStartDate: `${period}-01`,
                periodEndDate: returnedAt,
                dueDate: returnedAt,
                scheduledAmount: String(proratedAmount),
                paidAmount: '0',
                remainingAmount: String(proratedAmount),
                status: proratedAmount === 0 ? 'paid' : 'unpaid',
                isPrepaid: false,
                note: `Závěrečné vyúčtování – poměrná část k ${returnedAt}`,
              }).returning();
              if (inserted.length) targetScheduleId = inserted[0].id;
            }
          } else if (settlementMode === 'none') {
            const scheduleRows = await tx.select().from(paymentSchedules).where(and(
              eq(paymentSchedules.rentalId, rentalId),
              eq(paymentSchedules.period, period),
            )).limit(1);
            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              const paidAmount = Number(schedule.paidAmount);
              await tx.update(paymentSchedules).set({
                scheduledAmount: '0',
                paidAmount: '0',
                remainingAmount: '0',
                periodEndDate: returnedAt,
                status: 'paid',
                note: schedule.note ? `${schedule.note} | Poslední měsíc neúčtován` : 'Poslední měsíc neúčtován / odpuštěn',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));

              if (paidAmount > 0) {
                await tx.update(customers).set({
                  creditBalance: sql`${customers.creditBalance} + ${paidAmount}`,
                  updatedAt: new Date(),
                }).where(eq(customers.id, rental.customerId));
                await tx.insert(customerCreditLedger).values({
                  customerId: rental.customerId,
                  scheduleId: schedule.id,
                  amount: String(paidAmount),
                  entryType: 'overpayment',
                  note: `Kredit z odpuštěného vyúčtování pronájmu ${rental.id}`,
                });
              }
            } else {
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: rental.variableSymbol || '',
                periodStartDate: `${period}-01`,
                periodEndDate: returnedAt,
                dueDate: returnedAt,
                scheduledAmount: '0',
                paidAmount: '0',
                remainingAmount: '0',
                status: 'paid',
                note: 'Poslední měsíc neúčtován / odpuštěn',
              }).onConflictDoNothing().returning();
              if (inserted.length) targetScheduleId = inserted[0].id;
            }
          } else {
            // 'end_of_month'
            const scheduleRows = await tx.select().from(paymentSchedules).where(and(
              eq(paymentSchedules.rentalId, rentalId),
              eq(paymentSchedules.period, period),
            )).limit(1);
            const fullAmount = calculateTerminationRent(Number(rental.monthlyPrice), rental.quantity, 'end_of_month', returnedDate);
            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              const paidAmount = Number(schedule.paidAmount);
              const creditedAmount = Math.max(0, paidAmount - fullAmount);
              const effectivePaid = Math.min(paidAmount, fullAmount);
              targetScheduledAmount = fullAmount;
              targetRemainingAmount = Math.max(0, fullAmount - effectivePaid);
              await tx.update(paymentSchedules).set({
                scheduledAmount: String(fullAmount),
                paidAmount: String(effectivePaid),
                remainingAmount: String(targetRemainingAmount),
                status: targetRemainingAmount === 0 ? 'paid' : effectivePaid > 0 ? 'partially_paid' : 'unpaid',
                isPrepaid: false,
                note: schedule.note ? `${schedule.note} | Závěrečné vyúčtování – celý měsíc` : 'Závěrečné vyúčtování – celý měsíc',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));
              if (creditedAmount > 0) {
                await tx.update(customers).set({
                  creditBalance: sql`${customers.creditBalance} + ${creditedAmount}`,
                  updatedAt: new Date(),
                }).where(eq(customers.id, rental.customerId));
                await tx.insert(customerCreditLedger).values({
                  customerId: rental.customerId,
                  scheduleId: schedule.id,
                  amount: String(creditedAmount),
                  entryType: 'overpayment',
                  note: `Kredit z upraveného závěrečného vyúčtování pronájmu ${rental.id}`,
                });
              }
            } else {
              targetScheduledAmount = fullAmount;
              targetRemainingAmount = fullAmount;
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: rental.variableSymbol || '',
                periodStartDate: `${period}-01`,
                periodEndDate: `${period}-${monthEnd.getUTCDate().toString().padStart(2, '0')}`,
                dueDate: returnedAt,
                scheduledAmount: String(fullAmount),
                paidAmount: '0',
                remainingAmount: String(fullAmount),
                status: fullAmount === 0 ? 'paid' : 'unpaid',
                isPrepaid: false,
                note: 'Závěrečné vyúčtování – celý měsíc',
              }).onConflictDoNothing().returning();
              if (inserted.length) targetScheduleId = inserted[0].id;
            }
          }

          // Pokud je zvolena okamžitá úhrada v hotovosti (PPD) a zbývá částka k úhradě:
          if (paymentMethod === 'cash' && targetScheduleId && targetRemainingAmount > 0) {
            const receiptNumber = `PPD-${returnedDate.getUTCFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
            const txId = `TX-CASH-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

            await tx.update(paymentSchedules).set({
              paidAmount: String(targetScheduledAmount),
              remainingAmount: '0',
              status: 'paid',
              lastPaymentDate: returnedAt,
              updatedAt: new Date(),
            }).where(eq(paymentSchedules.id, targetScheduleId));

            await tx.insert(bankTransactions).values({
              id: txId,
              date: returnedAt,
              amount: String(targetRemainingAmount),
              counterAccount: 'POKLADNA',
              counterAccountName: `Hotovost (PPD)`,
              vs: rental.variableSymbol || '',
              message: `Úhrada vyúčtování nájmu v hotovosti při ukončení`,
              status: 'paired',
              paymentType: 'cash',
              receiptNumber,
              cashierName: 'Uživatel',
            });

            const allocId = `ALLOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

            await tx.insert(paymentAllocations).values({
              id: allocId,
              bankTransactionId: txId,
              paymentScheduleId: targetScheduleId,
              customerId: rental.customerId,
              rentalId: rental.id,
              amount: String(targetRemainingAmount),
              allocatedAt: returnedDate,
              paymentType: 'cash',
              receiptNumber,
              note: `PPD ${receiptNumber} při ukončení pronájmu`,
            });
          }

          // Neuhrazené budoucí předpisy po vrácení již nemají účetní titul.
          // Uhrazené či částečně uhrazené řádky zůstávají kvůli auditu zachované.
          await removeUntouchedSchedulesAfter(tx, rental.id, period);

          // Prodej musí předcházet ukončení smlouvy: trigger při ukončení
          // převádí dosud pronajaté zařízení automaticky na sklad.
          if (rental.equipmentId) {
            if (isBuyout) {
              const salePrice = buyoutPrice!.toFixed(2);
              const soldToCustomerId = rental.customerId;
              const soldAt = returnedDate;
              const isCash = request.body.buyoutPaymentMethod === 'cash';

              const soldEquipment = await tx
                .update(equipment)
                .set({
                  status: 'sold',
                  isArchived: true,
                  archivedAt: soldAt,
                  soldAt,
                  salePrice,
                  soldToCustomerId,
                  updatedAt: new Date(),
                })
                .where(and(eq(equipment.id, rental.equipmentId), eq(equipment.isArchived, false), sql`${equipment.status} NOT IN ('sold', 'archived')`))
                .returning({ id: equipment.id });
              if (soldEquipment.length !== 1) throw new Error('EQUIPMENT_NOT_AVAILABLE_FOR_BUYOUT');

              if (soldToCustomerId && parseFloat(salePrice) > 0) {
                const vs = rental.variableSymbol;

                const scheduleResult = await tx.insert(paymentSchedules).values({
                  rentalId: rental.id,
                  customerId: soldToCustomerId,
                  period: 'ODKUP',
                  periodMonth: 99,
                  periodYear: soldAt.getFullYear(),
                  variableSymbol: vs,
                  periodStartDate: soldAt.toISOString().slice(0, 10),
                  periodEndDate: soldAt.toISOString().slice(0, 10),
                  dueDate: soldAt.toISOString().slice(0, 10),
                  scheduledAmount: salePrice,
                  paidAmount: isCash ? salePrice : '0',
                  remainingAmount: isCash ? '0' : salePrice,
                  status: isCash ? 'paid' : 'unpaid',
                  lastPaymentDate: isCash ? soldAt.toISOString().slice(0, 10) : null,
                  note: 'Odkup zařízení',
                }).returning();

                if (isCash) {
                  const newScheduleId = scheduleResult[0].id;
                  const receiptNumber = `PPD-${soldAt.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
                  const txId = `TX-CASH-BUYOUT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
                  const allocId = `ALLOC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

                  await tx.insert(bankTransactions).values({
                    id: txId,
                    date: soldAt.toISOString().slice(0, 10),
                    amount: salePrice,
                    counterAccount: 'POKLADNA',
                    counterAccountName: `Hotovost (PPD)`,
                    vs: vs || '',
                    message: `Odkup zařízení`,
                    status: 'paired',
                    paymentType: 'cash',
                    receiptNumber,
                    cashierName: 'Uživatel',
                  });

                  await tx.insert(paymentAllocations).values({
                    id: allocId,
                    bankTransactionId: txId,
                    paymentScheduleId: newScheduleId,
                    customerId: soldToCustomerId,
                    rentalId: rental.id,
                    amount: salePrice,
                    allocatedAt: soldAt,
                    paymentType: 'cash',
                    receiptNumber,
                    note: `PPD ${receiptNumber} při odkupu zařízení`,
                  });
                }
              }
            } else {
              await tx
                .update(equipment)
                .set({ status: 'available', updatedAt: new Date() })
                .where(eq(equipment.id, rental.equipmentId));
            }
          }

          const updatedRentals = await tx
            .update(rentals)
            .set({
              status: 'terminated',
              returnedAt,
              endDate: returnedAt,
              note: request.body?.note?.trim() || rental.note,
              updatedAt: new Date(),
            })
            .where(eq(rentals.id, rental.id))
            .returning();

          return updatedRentals[0];
        });

        if (!result) {
          return reply.status(404).send({ error: 'Rental not found' });
        }

        return result;
      } catch (error) {
        request.log.error(error);
        if (error instanceof Error && error.message === 'RENTAL_NOT_ACTIVE') {
          return reply.status(409).send({ error: 'Tento pronájem již byl ukončen.' });
        }
        if (error instanceof Error && error.message === 'INVALID_BUYOUT') {
          return reply.status(400).send({ error: 'Odkup musí být navázán na zařízení a jeho současného nájemce.' });
        }
        if (error instanceof Error && error.message === 'EQUIPMENT_NOT_AVAILABLE_FOR_BUYOUT') {
          return reply.status(409).send({ error: 'Zařízení již bylo prodáno nebo archivováno.' });
        }
        return reply.status(500).send({ error: 'Failed to return rental' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/rentals/:id – obecná aktualizace metadat pronájmu
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: Partial<{
      installationAddress: string;
      note: string;
      endDate: string;
      variableSymbol: string;
      status: string;
      monthlyPrice: string | number;
    }>;
  }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const raw = request.body || {};

      const updates: Partial<typeof rentals.$inferInsert> = {};
      if (raw.installationAddress !== undefined) {
        updates.installationAddress =
          raw.installationAddress && String(raw.installationAddress).trim() !== ''
            ? String(raw.installationAddress).trim()
            : null;
      }
      if (raw.note !== undefined) {
        updates.note =
          raw.note && String(raw.note).trim() !== '' ? String(raw.note).trim() : null;
      }
      if (raw.endDate !== undefined) {
        updates.endDate =
          raw.endDate && String(raw.endDate).trim() !== ''
            ? String(raw.endDate).trim()
            : null;
      }
      if (raw.variableSymbol !== undefined) {
        updates.variableSymbol =
          raw.variableSymbol && String(raw.variableSymbol).trim() !== ''
            ? String(raw.variableSymbol).trim()
            : null;
      }
      if (
        raw.status !== undefined &&
        RENTAL_STATUSES.includes(raw.status as RentalStatus)
      ) {
        updates.status = raw.status as RentalStatus;
      }
      let priceChanged = false;
      if (raw.monthlyPrice !== undefined) {
        const parsed = parseFloat(String(raw.monthlyPrice));
        if (!Number.isFinite(parsed) || parsed < 0) {
          return reply.status(400).send({ error: 'monthlyPrice must be a non-negative number' });
        }
        updates.monthlyPrice = parsed.toFixed(2);
        priceChanged = true;
      }
      updates.updatedAt = new Date();

      const updated = await db.transaction(async (tx) => {
        const result = await tx
          .update(rentals)
          .set(updates)
          .where(eq(rentals.id, id))
          .returning();
        if (result.length === 0) return null;

        const rental = result[0];
        const thisPeriod = currentBillingPeriod();

        // Budoucí předpisy musí odpovídat reálnému stavu smlouvy.
        if (rental.status !== 'active') {
          const lastBilled = (rental.returnedAt || rental.endDate)?.slice(0, 7) ?? thisPeriod;
          await removeUntouchedSchedulesAfter(tx, rental.id, lastBilled < thisPeriod ? lastBilled : thisPeriod);
        } else if (rental.endDate) {
          await removeUntouchedSchedulesAfter(tx, rental.id, rental.endDate.slice(0, 7));
        }
        if (priceChanged) {
          await repriceUntouchedSchedules(tx, rental.id, thisPeriod, Number(rental.monthlyPrice) * rental.quantity);
        }
        return rental;
      });

      if (!updated) {
        return reply.status(404).send({ error: 'Rental not found' });
      }

      return updated;
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update rental' });
    }
  });

  // ---------------------------------------------------------------------------
  // GET /api/rentals/:id/schedules – platební plán daného pronájmu
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id/schedules', async (request, reply) => {
    try {
      const { id } = request.params;

      const rentalCheck = await db
        .select({ id: rentals.id })
        .from(rentals)
        .where(eq(rentals.id, id))
        .limit(1);

      if (rentalCheck.length === 0) {
        return reply.status(404).send({ error: 'Rental not found' });
      }

      const schedules = await db
        .select({
          id: paymentSchedules.id,
          rentalId: paymentSchedules.rentalId,
          customerId: paymentSchedules.customerId,
          period: paymentSchedules.period,
          periodMonth: paymentSchedules.periodMonth,
          periodYear: paymentSchedules.periodYear,
          variableSymbol: paymentSchedules.variableSymbol,
          periodStartDate: paymentSchedules.periodStartDate,
          periodEndDate: paymentSchedules.periodEndDate,
          dueDate: paymentSchedules.dueDate,
          scheduledAmount: paymentSchedules.scheduledAmount,
          paidAmount: paymentSchedules.paidAmount,
          remainingAmount: paymentSchedules.remainingAmount,
          status: paymentSchedules.status,
          isPrepaid: paymentSchedules.isPrepaid,
          lastPaymentDate: paymentSchedules.lastPaymentDate,
          invoiceNumber: paymentSchedules.invoiceNumber,
          note: paymentSchedules.note,
          cancelledBy: paymentSchedules.cancelledBy,
          cancelledAt: paymentSchedules.cancelledAt,
          createdAt: paymentSchedules.createdAt,
          updatedAt: paymentSchedules.updatedAt,
          deviceId: rentals.equipmentId,
        })
        .from(paymentSchedules)
        .leftJoin(rentals, eq(paymentSchedules.rentalId, rentals.id))
        .where(eq(paymentSchedules.rentalId, id));

      return schedules;
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch payment schedules' });
    }
  });
}
