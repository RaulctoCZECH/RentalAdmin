import { hasPermission } from '../services/access.service.js';
import { presentRental, presentRentalCreation, presentSchedule } from '../services/accessPresentation.service.js';
import { storeRentalAttachments } from '../services/rentalDocuments.service.js';
import { z } from 'zod';
import { scheduleReduction } from '../services/scheduleAdjustment.service.js';
import type { FirstMonthMode } from '../services/billing.service.js';
import { todayInPrague } from '../utils/dates.js';
import { reconcileSettlementAllocations } from '../services/settlementAllocation.service.js';
import { reserveCashDocument, snapshotCashItems } from '../services/cashDocument.service.js';
import { PaymentError } from '../services/payment.service.js';
import { createRental } from '../services/rentalCreate.service.js';
import { updateRental } from '../services/rentalUpdate.service.js';
import { randomUUID } from 'node:crypto';
import { createRentalSchema, moneySchema, rentalAttachmentSchema } from '../shared/contracts.js';
import { cents, decimal, maxCents, minCents } from '../shared/money.js';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { rentals, equipment, customers, paymentSchedules, bankTransactions, paymentAllocations } from '../db/schema.js';
import { eq, and, sql } from 'drizzle-orm';
import { settlementExpectationSchema, terminationRentCents, type SettlementExpectation } from '../shared/terminationSettlement.js';
import { getErrorMessage } from '../utils/errors.js';
import { removeUntouchedSchedulesAfter } from '../services/scheduleReconcile.service.js';
import { payerVariableSymbol } from '../services/variableSymbol.service.js';

const terminationAttachmentsSchema = z.array(rentalAttachmentSchema).max(20).default([]);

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
  fastify.get<{ Querystring: { customerId?: string; status?: string } }>('/', async (request, reply) => {
    try {
      const { customerId, status } = request.query;
      if (customerId && !hasPermission(request.access, 'customers.read')) return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
      if (status && !RENTAL_STATUSES.includes(status as RentalStatus)) return reply.code(400).send({ error: 'Neplatný stav pronájmu.' });
      const filters = [customerId ? eq(rentals.customerId, customerId) : undefined, status ? eq(rentals.status, status as RentalStatus) : undefined];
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
        .leftJoin(equipment, eq(rentals.equipmentId, equipment.id)).where(and(...filters));

      return allRentals.map((row) => presentRental({
        ...row.rental,
        customerName: row.customerName ?? null,
        customerIco: row.customerIco ?? null,
        equipmentName: row.equipmentName ?? null,
        equipmentType: row.equipmentType ?? null,
        equipmentInternalCode: row.equipmentInternalCode ?? null,
      }, request.access));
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
      return presentRental({
        ...row.rental,
        customerName: row.customerName ?? null,
        customerIco: row.customerIco ?? null,
        equipmentName: row.equipmentName ?? null,
        equipmentType: row.equipmentType ?? null,
        equipmentInternalCode: row.equipmentInternalCode ?? null,
      }, request.access);
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch rental' });
    }
  });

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
      const parsed = createRentalSchema.safeParse(request.body);
      if (!parsed.success) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const path = issue.path.join('.');
          if (path && !fieldErrors[path]) fieldErrors[path] = issue.message;
        }
        return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Zkontrolujte údaje pronájmu.', fieldErrors });
      }
      const result = await createRental(parsed.data);

      return reply.status(201).send(presentRentalCreation(result, request.access));
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error({ err: error }, 'Failed to create rental');
      const message = getErrorMessage(error);
      const isClientError = message.includes('not found') || message.includes('archived') || message.includes('not available');
      const status = isClientError ? 409 : 500;
      return reply.status(status).send({
        error: isClientError ? message : 'Failed to create rental',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/rentals/:id/return – ukončení pronájmu (vrácení)
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string }; Body: { returnedAt?: string; settlementMode?: 'end_of_month' | 'prorated' | 'none'; paymentMethod?: 'cash' | 'bank'; note?: string; isBuyout?: boolean; buyoutPrice?: number; buyoutPaymentMethod?: 'cash' | 'bank'; soldToCustomerId?: string; attachments?: unknown; expectedSettlement?: SettlementExpectation } }>(
    '/:id/return',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const returnedAt =
          request.body?.returnedAt && String(request.body.returnedAt).trim() !== ''
            ? String(request.body.returnedAt).trim()
            : todayInPrague();
        const attachments = terminationAttachmentsSchema.safeParse(request.body?.attachments);
        if (!attachments.success) return reply.code(400).send({ error: attachments.error.issues[0]?.message });
        const expectation = settlementExpectationSchema.optional().safeParse(request.body?.expectedSettlement);
        if (!expectation.success) return reply.code(400).send({ error: 'Náhled vyúčtování nemá platné částky.' });
        const rawSettlement = request.body?.settlementMode;
        if (rawSettlement !== undefined && !['end_of_month', 'prorated', 'none'].includes(String(rawSettlement))) {
          return reply.status(400).send({ error: 'Neplatný způsob závěrečného vyúčtování.' });
        }
        const rawPaymentMethod = request.body?.paymentMethod;
        if (rawPaymentMethod !== undefined && !['cash', 'bank'].includes(String(rawPaymentMethod))) {
          return reply.status(400).send({ error: 'Neplatný způsob úhrady vyúčtování.' });
        }
        if (request.body?.buyoutPaymentMethod !== undefined && !['cash', 'bank'].includes(request.body.buyoutPaymentMethod)) {
          return reply.status(400).send({ error: 'Neplatný způsob úhrady odkupu.' });
        }
        const settlementMode = rawSettlement === 'prorated'
          ? 'prorated'
          : rawSettlement === 'none'
          ? 'none'
          : 'end_of_month';
        const paymentMethod = request.body?.paymentMethod === 'cash' ? 'cash' : 'bank';
        const returnedDate = new Date(`${returnedAt}T00:00:00Z`);
        if (Number.isNaN(returnedDate.getTime()) || returnedDate.toISOString().slice(0, 10) !== returnedAt) return reply.status(400).send({ error: 'Zadejte platné datum ukončení pronájmu.' });
        if (returnedAt > todayInPrague()) return reply.status(400).send({ error: 'Datum ukončení pronájmu nesmí být v budoucnu.' });
        const isBuyout = request.body?.isBuyout === true;
        const parsedBuyout = moneySchema.safeParse(request.body?.buyoutPrice);
        const buyoutPrice = parsedBuyout.success ? parsedBuyout.data : undefined;
        if (isBuyout && (!buyoutPrice || cents(buyoutPrice) <= 0n)) return reply.code(400).send({ error: 'Zadejte platnou kladnou kupní cenu.' });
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
          if (returnedAt < rental.startDate) throw new Error('INVALID_RETURN_INTERVAL');
          if (rental.status !== 'active') {
            if (attachments.data.length === 0 && rental.status === 'terminated' && rental.returnedAt === returnedAt && rental.equipmentId) {
              const closingPeriod = returnedAt.slice(0, 7);
              const [equipmentRows, buyoutSchedules, closingRows] = await Promise.all([
                tx.select().from(equipment).where(eq(equipment.id, rental.equipmentId)).limit(1),
                tx.select().from(paymentSchedules).where(and(
                  eq(paymentSchedules.rentalId, rental.id),
                  eq(paymentSchedules.period, 'ODKUP'),
                )).limit(1),
                tx.select().from(paymentSchedules).where(and(
                  eq(paymentSchedules.rentalId, rental.id),
                  eq(paymentSchedules.period, closingPeriod),
                )).limit(1),
              ]);
              const currentEquipment = equipmentRows[0];
              const existingBuyout = buyoutSchedules[0];
              const closingSchedule = closingRows[0];
              const closingReduction = closingSchedule ? await scheduleReduction(tx, closingSchedule.id) : 0n;
              const expectedClosingTarget = closingSchedule?.status === 'cancelled'
                ? 0n
                : maxCents(
                    0n,
                    terminationRentCents(
                      rental.monthlyPrice,
                      rental.quantity,
                      settlementMode,
                      returnedDate,
                      rental.startDate,
                      rental.firstMonthMode as FirstMonthMode,
                    ) - closingReduction,
                  );
              const modeMatchesClosing = closingSchedule?.status === 'cancelled'
                ? true
                : settlementMode === 'none'
                  ? cents(closingSchedule?.scheduledAmount ?? '0') === 0n
                  : Boolean(closingSchedule) && (
                      cents(closingSchedule.scheduledAmount) === expectedClosingTarget
                      || (closingReduction > 0n && cents(closingSchedule.scheduledAmount) <= expectedClosingTarget)
                    ) && (settlementMode === 'prorated'
                      ? !closingSchedule.note?.includes('celý měsíc')
                      : !closingSchedule.note?.includes('poměrná část'));
              const expectationMatchesClosing = !expectation.data || (
                cents(closingSchedule?.scheduledAmount ?? '0') === cents(expectation.data.scheduled)
                && cents(closingSchedule?.remainingAmount ?? '0') === cents(expectation.data.remaining)
              );
              const buyoutPayments = existingBuyout ? await tx.select().from(paymentAllocations).where(and(
                eq(paymentAllocations.paymentScheduleId, existingBuyout.id),
                eq(paymentAllocations.paymentType, 'cash'),
              )) : [];
              const wasCashBuyout = buyoutPayments.some((payment) =>
                payment.amount === existingBuyout?.scheduledAmount && payment.note?.endsWith('při odkupu zařízení'),
              );
              if (modeMatchesClosing && expectationMatchesClosing && isBuyout && currentEquipment?.status === 'sold' && currentEquipment.isArchived &&
                  (!request.body?.soldToCustomerId || request.body.soldToCustomerId === rental.customerId) &&
                  (request.body?.buyoutPaymentMethod === 'cash') === wasCashBuyout &&
                  currentEquipment.soldToCustomerId === rental.customerId &&
                  currentEquipment.soldAt?.toISOString().slice(0, 10) === returnedAt &&
                  currentEquipment.salePrice === buyoutPrice! &&
                  existingBuyout?.customerId === rental.customerId &&
                  existingBuyout.scheduledAmount === buyoutPrice!) {
                return rental;
              }
              if (modeMatchesClosing && expectationMatchesClosing && !isBuyout && currentEquipment?.status === 'available' && !existingBuyout) {
                return rental;
              }
            }
            throw new Error('RENTAL_NOT_ACTIVE');
          }
          if (isBuyout && (!rental.equipmentId || (request.body?.soldToCustomerId && request.body.soldToCustomerId !== rental.customerId))) {
            throw new Error('INVALID_BUYOUT');
          }

          if (rental.equipmentId) {
            const [device] = await tx.select({ status: equipment.status, isArchived: equipment.isArchived })
              .from(equipment).where(eq(equipment.id, rental.equipmentId)).for('update');
            if (!device || device.isArchived || ['archived', 'sold'].includes(device.status)) {
              throw new PaymentError('Zařízení již bylo prodáno nebo archivováno.');
            }
          }
          const [payer] = await tx.select({ variableSymbol: customers.variableSymbol, isArchived: customers.isArchived })
            .from(customers).where(eq(customers.id, rental.customerId)).limit(1);
          if (!payer || payer.isArchived) throw new PaymentError('Pronájem archivovaného zákazníka nelze ukončit.');
          const payerVs = payerVariableSymbol(payer?.variableSymbol, rental.variableSymbol);
          const today = todayInPrague();
          const currentMonth = today.slice(0, 7);
          const period = returnedAt.slice(0, 7);
          const settlementStart = rental.startDate.slice(0, 7) === period ? rental.startDate : `${period}-01`;
          const settlementMonthEnd = monthEnd.toISOString().slice(0, 10);
          let targetScheduleId: string | null = null;
          let targetScheduledAmount = 0n;
          let targetRemainingAmount = 0n;

          const scheduleRows = await tx.select().from(paymentSchedules).where(and(
            eq(paymentSchedules.rentalId, rentalId),
            eq(paymentSchedules.period, period),
          )).for('update').limit(1);
          // Starší ruční odpis ponechává uzavřený předpis i jeho historii.
          if (scheduleRows[0]?.status === 'cancelled') {
            targetScheduledAmount = 0n;
          } else if (settlementMode === 'prorated') {
            const reduction = scheduleRows[0] ? await scheduleReduction(tx, scheduleRows[0].id) : 0n;
            const proratedTarget = maxCents(0n, terminationRentCents(rental.monthlyPrice, rental.quantity, 'prorated', returnedDate, rental.startDate) - reduction);
            const proratedAmount = reduction > 0n ? minCents(proratedTarget, cents(scheduleRows[0].scheduledAmount)) : proratedTarget;

            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              const paidAmount = cents(schedule.paidAmount);
              const effectivePaid = minCents(paidAmount, proratedAmount);
              const remaining = maxCents(0n, proratedAmount - effectivePaid);
              targetScheduledAmount = proratedAmount;
              targetRemainingAmount = remaining;
              const scheduleOverdue = schedule.dueDate < today || period < currentMonth;

              await tx.update(paymentSchedules).set({
                scheduledAmount: decimal(proratedAmount),
                paidAmount: decimal(effectivePaid),
                remainingAmount: decimal(remaining),
                periodEndDate: returnedAt,
                status: remaining === 0n ? 'paid' : scheduleOverdue ? 'overdue' : effectivePaid > 0 ? 'partially_paid' : 'unpaid',
                cancelledAt: null,
                cancelledBy: null,
                lastPaymentDate: effectivePaid > 0n ? schedule.lastPaymentDate : null,
                isPrepaid: false,
                note: schedule.note ? `${schedule.note} | Závěrečné vyúčtování – poměrná část` : 'Závěrečné vyúčtování – poměrná část',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));

            } else {
              targetScheduledAmount = proratedAmount;
              targetRemainingAmount = proratedAmount;
              const insertOverdue = returnedAt < today || period < currentMonth;
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: payerVs,
                periodStartDate: settlementStart,
                periodEndDate: returnedAt,
                dueDate: returnedAt,
                scheduledAmount: decimal(proratedAmount),
                paidAmount: '0',
                remainingAmount: decimal(proratedAmount),
                status: proratedAmount === 0n ? 'paid' : insertOverdue ? 'overdue' : 'unpaid',
                isPrepaid: false,
                note: `Závěrečné vyúčtování – poměrná část k ${returnedAt}`,
              }).returning();
              if (inserted.length) targetScheduleId = inserted[0].id;
            }
          } else if (settlementMode === 'none') {
            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              await tx.update(paymentSchedules).set({
                scheduledAmount: '0',
                paidAmount: '0',
                remainingAmount: '0',
                periodEndDate: returnedAt,
                status: 'paid',
                cancelledAt: null,
                cancelledBy: null,
                isPrepaid: false,
                lastPaymentDate: null,
                note: schedule.note ? `${schedule.note} | Poslední měsíc neúčtován` : 'Poslední měsíc neúčtován / odpuštěn',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));

            } else {
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: payerVs,
                periodStartDate: settlementStart,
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
            const reduction = scheduleRows[0] ? await scheduleReduction(tx, scheduleRows[0].id) : 0n;
            const fullTarget = maxCents(
              0n,
              terminationRentCents(
                rental.monthlyPrice,
                rental.quantity,
                'end_of_month',
                returnedDate,
                rental.startDate,
                rental.firstMonthMode as FirstMonthMode,
              ) - reduction,
            );
            const fullAmount = reduction > 0n ? minCents(fullTarget, cents(scheduleRows[0].scheduledAmount)) : fullTarget;
            if (scheduleRows.length) {
              const schedule = scheduleRows[0];
              targetScheduleId = schedule.id;
              const paidAmount = cents(schedule.paidAmount);
              const effectivePaid = minCents(paidAmount, fullAmount);
              targetScheduledAmount = fullAmount;
              targetRemainingAmount = maxCents(0n, fullAmount - effectivePaid);
              const scheduleOverdue = schedule.dueDate < today || period < currentMonth;
              await tx.update(paymentSchedules).set({
                scheduledAmount: decimal(fullAmount),
                paidAmount: decimal(effectivePaid),
                remainingAmount: decimal(targetRemainingAmount),
                status: targetRemainingAmount === 0n ? 'paid' : scheduleOverdue ? 'overdue' : effectivePaid > 0 ? 'partially_paid' : 'unpaid',
                cancelledAt: null,
                cancelledBy: null,
                periodEndDate: settlementMonthEnd,
                lastPaymentDate: effectivePaid > 0n ? schedule.lastPaymentDate : null,
                isPrepaid: false,
                note: schedule.note ? `${schedule.note} | Závěrečné vyúčtování – celý měsíc` : 'Závěrečné vyúčtování – celý měsíc',
                updatedAt: new Date(),
              }).where(eq(paymentSchedules.id, schedule.id));
            } else {
              targetScheduledAmount = fullAmount;
              targetRemainingAmount = fullAmount;
              const insertOverdue = returnedAt < today || period < currentMonth;
              const inserted = await tx.insert(paymentSchedules).values({
                rentalId: rental.id,
                customerId: rental.customerId,
                period,
                periodMonth: returnedDate.getUTCMonth() + 1,
                periodYear: returnedDate.getUTCFullYear(),
                variableSymbol: payerVs,
                periodStartDate: settlementStart,
                periodEndDate: settlementMonthEnd,
                dueDate: returnedAt,
                scheduledAmount: decimal(fullAmount),
                paidAmount: '0',
                remainingAmount: decimal(fullAmount),
                status: fullAmount === 0n ? 'paid' : insertOverdue ? 'overdue' : 'unpaid',
                isPrepaid: false,
                note: 'Závěrečné vyúčtování – celý měsíc',
              }).onConflictDoNothing().returning();
              if (inserted.length) targetScheduleId = inserted[0].id;
            }
          }

          if (expectation.data && (targetScheduledAmount !== cents(expectation.data.scheduled)
              || targetRemainingAmount !== cents(expectation.data.remaining))) {
            throw new PaymentError('Vyúčtování se od náhledu změnilo. Zkontrolujte aktuální částky a akci potvrďte znovu.');
          }
          if (targetScheduleId) await reconcileSettlementAllocations(tx, targetScheduleId);

          // Pokud je zvolena okamžitá úhrada v hotovosti (PPD) a zbývá částka k úhradě:
          if (paymentMethod === 'cash' && targetScheduleId && targetRemainingAmount > 0) {
            const settlementPurpose = 'Úhrada vyúčtování nájmu v hotovosti při ukončení';
            const document = await reserveCashDocument(tx, 'PPD', returnedAt, undefined, rental.customerId, { purpose: settlementPurpose });
            const { receiptNumber } = document;
            const txId = `TX-CASH-${randomUUID()}`;

            await tx.update(paymentSchedules).set({
              paidAmount: decimal(targetScheduledAmount),
              remainingAmount: '0',
              status: 'paid',
              lastPaymentDate: returnedAt,
              updatedAt: new Date(),
            }).where(eq(paymentSchedules.id, targetScheduleId));

            await tx.insert(bankTransactions).values({
              id: txId,
              date: returnedAt,
              amount: decimal(targetRemainingAmount),
              counterAccount: 'POKLADNA',
              counterAccountName: `Hotovost (PPD)`,
              vs: payerVs || '',
              message: settlementPurpose,
              status: 'paired',
              customerId: rental.customerId,
              paymentType: 'cash',
              ...document,
            });

            const allocId = `ALLOC-${randomUUID()}`;

            await tx.insert(paymentAllocations).values({
              id: allocId,
              bankTransactionId: txId,
              paymentScheduleId: targetScheduleId,
              customerId: rental.customerId,
              rentalId: rental.id,
              amount: decimal(targetRemainingAmount),
              allocatedAt: returnedDate,
              paymentType: 'cash',
              receiptNumber,
              note: `PPD ${receiptNumber} při ukončení pronájmu`,
            });
            await snapshotCashItems(tx, txId);
          }

          // Neuhrazené budoucí předpisy po vrácení již nemají účetní titul.
          // Uhrazené či částečně uhrazené řádky zůstávají kvůli auditu zachované.
          await removeUntouchedSchedulesAfter(tx, rental.id, period);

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

          const remainingActive = await tx
            .select({ id: rentals.id })
            .from(rentals)
            .where(and(eq(rentals.customerId, rental.customerId), eq(rentals.status, 'active')))
            .limit(1);
          if (remainingActive.length === 0) {
            await tx
              .update(customers)
              .set({ status: 'inactive', updatedAt: new Date() })
              .where(eq(customers.id, rental.customerId));
          }

          // Terminate first so the equipment lifecycle guard sees no active rental.
          if (rental.equipmentId) {
            if (isBuyout) {
              const salePrice = buyoutPrice!;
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

              if (soldToCustomerId && cents(salePrice) > 0n) {
                const vs = payerVs;

                const scheduleStatus = isCash ? 'paid' : (returnedAt < today || period < currentMonth) ? 'overdue' : 'unpaid';
                const scheduleResult = await tx.insert(paymentSchedules).values({
                  rentalId: rental.id,
                  customerId: soldToCustomerId,
                  period: 'ODKUP',
                  periodMonth: 99,
                  periodYear: soldAt.getUTCFullYear(),
                  variableSymbol: vs,
                  periodStartDate: soldAt.toISOString().slice(0, 10),
                  periodEndDate: soldAt.toISOString().slice(0, 10),
                  dueDate: soldAt.toISOString().slice(0, 10),
                  scheduledAmount: salePrice,
                  paidAmount: isCash ? salePrice : '0',
                  remainingAmount: isCash ? '0' : salePrice,
                  status: scheduleStatus,
                  lastPaymentDate: isCash ? soldAt.toISOString().slice(0, 10) : null,
                  note: 'Odkup zařízení',
                }).returning();

                if (isCash) {
                  const newScheduleId = scheduleResult[0].id;
                  const document = await reserveCashDocument(tx, 'PPD', returnedAt, undefined, rental.customerId, { purpose: 'Odkup zařízení' });
                  const { receiptNumber } = document;
                  const txId = `TX-CASH-BUYOUT-${randomUUID()}`;
                  const allocId = `ALLOC-${randomUUID()}`;

                  await tx.insert(bankTransactions).values({
                    id: txId,
                    date: soldAt.toISOString().slice(0, 10),
                    amount: salePrice,
                    counterAccount: 'POKLADNA',
                    counterAccountName: `Hotovost (PPD)`,
                    vs: vs || '',
                    message: `Odkup zařízení`,
                    status: 'paired',
                    customerId: soldToCustomerId,
                    paymentType: 'cash',
                    ...document,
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
                  await snapshotCashItems(tx, txId);
                }
              }
            } else {
              await tx
                .update(equipment)
                .set({ status: 'available', updatedAt: new Date() })
                .where(eq(equipment.id, rental.equipmentId));
            }
          }

          if (attachments.data.length > 0) {
            await storeRentalAttachments(rental.customerId, rental.id, attachments.data, tx);
          }
          return updatedRentals[0];
        });

        if (!result) {
          return reply.status(404).send({ error: 'Rental not found' });
        }

        return result;
      } catch (error) {
        if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
        request.log.error(error);
        if (error instanceof Error && error.message === 'INVALID_RETURN_INTERVAL') return reply.code(400).send({ error: 'Vrácení nesmí předcházet začátku pronájmu.' });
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
  fastify.patch<{ Params: { id: string } }>('/:id', async request => presentRental(await updateRental(request.params.id, request.body), request.access));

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

      return schedules.map(row => presentSchedule(row, request.access));
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch payment schedules' });
    }
  });
}
