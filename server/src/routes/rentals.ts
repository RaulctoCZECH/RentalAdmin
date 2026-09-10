import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { rentals, equipment, customers, customerCreditLedger, paymentSchedules } from '../db/schema.js';
import { eq, and, gt, inArray, sql } from 'drizzle-orm';
import { generateBillingSchedule } from '../services/billing.service.js';
import { getErrorMessage } from '../utils/errors.js';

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
          .select()
          .from(rentals)
          .where(and(...conditions));

        return rows;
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
  fastify.patch<{ Params: { id: string }; Body: { returnedAt?: string; settlementMode?: 'end_of_month' | 'prorated'; note?: string } }>(
    '/:id/return',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const returnedAt =
          request.body?.returnedAt && String(request.body.returnedAt).trim() !== ''
            ? String(request.body.returnedAt).trim()
            : new Date().toISOString().slice(0, 10);
        const settlementMode = request.body?.settlementMode === 'prorated' ? 'prorated' : 'end_of_month';
        const returnedDate = new Date(`${returnedAt}T00:00:00Z`);
        if (Number.isNaN(returnedDate.getTime())) return reply.status(400).send({ error: 'Invalid return date' });
        const monthEnd = new Date(Date.UTC(returnedDate.getUTCFullYear(), returnedDate.getUTCMonth() + 1, 0));

        const result = await db.transaction(async (tx) => {
          const rentalRows = await tx
            .select()
            .from(rentals)
            .where(eq(rentals.id, id))
            .limit(1);

          if (rentalRows.length === 0) {
            return null;
          }

          const rental = rentalRows[0];
          if (rental.status !== 'active') throw new Error('RENTAL_NOT_ACTIVE');

          if (settlementMode === 'prorated') {
            const period = returnedAt.slice(0, 7);
            const scheduleRows = await tx.select().from(paymentSchedules).where(and(
              eq(paymentSchedules.rentalId, id),
              eq(paymentSchedules.period, period),
            )).limit(1);
            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              const fullAmount = Number(rental.monthlyPrice) * rental.quantity;
              const proratedAmount = Math.round((fullAmount * returnedDate.getUTCDate() / monthEnd.getUTCDate()) * 100) / 100;
              const paidAmount = Number(schedule.paidAmount);
              const creditedAmount = Math.max(0, paidAmount - proratedAmount);
              const effectivePaid = Math.min(paidAmount, proratedAmount);
              const remaining = Math.max(0, proratedAmount - effectivePaid);
              await tx.update(paymentSchedules).set({
                scheduledAmount: String(proratedAmount),
                paidAmount: String(effectivePaid),
                remainingAmount: String(remaining),
                periodEndDate: returnedAt,
                status: remaining === 0 ? 'paid' : effectivePaid > 0 ? 'partially_paid' : 'unpaid',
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
            }
          }

          // Neuhrazené budoucí předpisy po vrácení již nemají účetní titul.
          // Uhrazené či částečně uhrazené řádky zůstávají kvůli auditu zachované.
          await tx.delete(paymentSchedules).where(and(
            eq(paymentSchedules.rentalId, id),
            gt(paymentSchedules.period, returnedAt.slice(0, 7)),
            inArray(paymentSchedules.status, ['unpaid', 'overdue']),
            eq(paymentSchedules.paidAmount, '0'),
          ));

          // Ukončení pronájmu
          const updatedRentals = await tx
            .update(rentals)
            .set({
              status: 'terminated',
              returnedAt,
              endDate: returnedAt,
              note: request.body?.note?.trim() || rental.note,
              updatedAt: new Date(),
            })
            .where(eq(rentals.id, id))
            .returning();

          // Uvolnění zařízení zpět na 'available' (pokud bylo připojeno)
          if (rental.equipmentId) {
            await tx
              .update(equipment)
              .set({ status: 'available', updatedAt: new Date() })
              .where(eq(equipment.id, rental.equipmentId));
          }

          return updatedRentals[0];
        });

        if (!result) {
          return reply.status(404).send({ error: 'Rental not found' });
        }

        return result;
      } catch (error) {
        request.log.error(error);
        if (error instanceof Error && error.message === 'RENTAL_NOT_ACTIVE') {
          return reply.status(409).send({ error: 'Rental is not active' });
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
      updates.updatedAt = new Date();

      const result = await db
        .update(rentals)
        .set(updates)
        .where(eq(rentals.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Rental not found' });
      }

      return result[0];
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
