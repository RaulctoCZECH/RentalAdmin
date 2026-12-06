import { hasPermission } from '../services/access.service.js';
import { documentReadScope, presentDocument, presentEquipment, presentRental, presentRentalCreation } from '../services/accessPresentation.service.js';
import { createRental } from '../services/rentalCreate.service.js';
import { reserveCashDocument, snapshotCashItems } from '../services/cashDocument.service.js';
import { updateRental } from '../services/rentalUpdate.service.js';
import { PaymentError } from '../services/payment.service.js';
import { randomUUID } from 'node:crypto';
import { cents, decimal } from '../shared/money.js';
import { createEquipmentSchema, dateOnlySchema, moneySchema } from '../shared/contracts.js';
import { todayInPrague } from '../utils/dates.js';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { equipment, customers, documents, paymentSchedules, rentals, bankTransactions, paymentAllocations } from '../db/schema.js';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { getErrorMessage } from '../utils/errors.js';
import { payerVariableSymbol } from '../services/variableSymbol.service.js';

const VALID_EQUIPMENT_STATUSES = [
  'available',
  'rented',
  'sold',
  'archived',
] as const;

type EquipmentStatus = typeof VALID_EQUIPMENT_STATUSES[number];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface EquipmentWriteBody {
  rental?: { attachments?: import('../shared/contracts.js').RentalAttachment[]; id: string; monthlyPrice?: string | number; billingDayInMonth?: number; installationAddress?: string; variableSymbol?: string; startDate?: string; endDate?: string | null };
  name?: string;
  type?: string;
  description?: string;
  monthlyPrice?: string | number;
  status?: string;
}

// ---------------------------------------------------------------------------
// Interní kód: generátor formátu EQ-0001
// ---------------------------------------------------------------------------

/**
 * Vygeneruje unikátní interní kód ve formátu EQ-XXXX.
 * Prohledá existující záznamy a vrátí další volné číslo.
 * Volá se uvnitř transakce pro bezpečnost.
 */
async function generateInternalCode(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<string> {
  const existing = await tx
    .select({ internalCode: equipment.internalCode })
    .from(equipment);

  let maxNum = 0;
  for (const row of existing) {
    const match = row.internalCode.match(/^EQ-(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }

  const nextNum = maxNum + 1;
  return `EQ-${String(nextNum).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export default async function equipmentRoutes(fastify: FastifyInstance): Promise<void> {

  // ---------------------------------------------------------------------------
  // GET /api/equipment
  //
  // Query params:
  //   includeArchived=true  – zahrne i archivovaná zařízení
  //   status                – filtr podle statusu (volitelný)
  // ---------------------------------------------------------------------------
  fastify.get<{
    Querystring: { includeArchived?: string; status?: string };
  }>('/', async (request, reply) => {
    try {
      const includeArchived = request.query.includeArchived === 'true';
      const statusFilter = request.query.status && request.query.status.trim() !== ''
        ? request.query.status.trim()
        : null;

      const conditions = [];

      if (!includeArchived) {
        conditions.push(eq(equipment.isArchived, false));
      }
      if (statusFilter && VALID_EQUIPMENT_STATUSES.includes(statusFilter as EquipmentStatus)) {
        conditions.push(eq(equipment.status, statusFilter as EquipmentStatus));
      }

      const rows =
        conditions.length > 0
          ? await db.select().from(equipment).where(and(...conditions))
          : await db.select().from(equipment);

      return rows.map(row => presentEquipment(row, request.access));
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch equipment' });
    }
  });

  // ---------------------------------------------------------------------------
  // GET /api/equipment/:id – detail jednoho kusu zařízení
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      if (!UUID_PATTERN.test(id)) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      const rows = await db
        .select()
        .from(equipment)
        .where(eq(equipment.id, id))
        .limit(1);

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }

      const rentalRows = hasPermission(request.access, 'rentals.read') ? await db
        .select({ rental: rentals, customerName: customers.name })
        .from(rentals)
        .leftJoin(customers, eq(rentals.customerId, customers.id))
        .where(eq(rentals.equipmentId, id))
        .orderBy(desc(rentals.startDate), desc(rentals.createdAt)) : [];

      const rentalIds = rentalRows.map((row) => row.rental.id);
      const [scheduleRows, protocolRows] = rentalIds.length
        ? await Promise.all([
            hasPermission(request.access, 'schedules.read') ? db.select({ rentalId: paymentSchedules.rentalId, paidAmount: paymentSchedules.paidAmount })
              .from(paymentSchedules)
              .where(inArray(paymentSchedules.rentalId, rentalIds)) : [],
            db.select().from(documents).where(and(
              inArray(documents.rentalId, rentalIds),
              eq(documents.documentType, 'handover_protocol'),
              documentReadScope(request.access),
            )),
          ])
        : [[], []];

      const rentalHistory = rentalRows.map(({ rental, customerName }) => {
        const paidTotal = scheduleRows
          .filter((schedule) => schedule.rentalId === rental.id)
          .reduce((sum, schedule) => sum + cents(schedule.paidAmount || '0'), 0n);
        const protocol = protocolRows
          .filter((document) => document.rentalId === rental.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return presentRental({
          id: rental.id,
          device_id: rental.equipmentId,
          customer_id: rental.customerId,
          customer_name: customerName || 'Neznámý zákazník',
          start_date: rental.startDate,
          end_date: rental.endDate || rental.returnedAt,
          status: rental.status === 'active' ? 'active' : 'terminated',
          monthly_fee: rental.monthlyPrice,
          total_paid: decimal(paidTotal),
          handover_protocol: protocol ? {
            id: protocol.id,
            file_name: protocol.fileName,
            file_url: presentDocument(protocol, request.access).fileUrl,
            uploaded_at: protocol.uploadedAt,
          } : null,
        }, request.access);
      });

      return {
        ...presentEquipment(rows[0], request.access),
        current_rental: rentalHistory.find((rental) => rental.status === 'active') || null,
        rental_history: rentalHistory,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch equipment' });
    }
  });

  // ---------------------------------------------------------------------------
  // POST /api/equipment – vytvoření nového kusu zařízení
  //
  // internalCode se generuje automaticky (EQ-XXXX). Pole se uloží do DB,
  // ale frontend jej nemusí zobrazovat koncovému uživateli.
  // ---------------------------------------------------------------------------
  fastify.post<{
    Body: EquipmentWriteBody;
  }>('/', async (request, reply) => {
    try {
      const parsedBody = createEquipmentSchema.safeParse(request.body);
      if (!parsedBody.success) return reply.code(400).send({ error: parsedBody.error.issues[0].message });
      const raw = parsedBody.data;

      const name = raw.name && String(raw.name).trim() !== ''
        ? String(raw.name).trim()
        : null;
      if (!name) {
        return reply.status(400).send({ error: 'name is required' });
      }

      const type = raw.type && String(raw.type).trim() !== ''
        ? String(raw.type).trim()
        : null;
      if (!type) {
        return reply.status(400).send({ error: 'type is required' });
      }

      const description =
        raw.description && String(raw.description).trim() !== ''
          ? String(raw.description).trim()
          : null;

      const monthlyPrice = raw.monthlyPrice;

      const status: EquipmentStatus =
        'available';

      const result = await db.transaction(async (tx) => {
        const internalCode = await generateInternalCode(tx);

        const inserted = await tx
          .insert(equipment)
          .values({
            internalCode,
            name,
            type,
            description,
            monthlyPrice,
            status,
            isArchived: false,
          })
          .returning();

        if (!raw.initialRental) return inserted[0];
        const initialRental = await createRental({ ...raw.initialRental, equipmentId: inserted[0].id });
        const [current] = await tx.select().from(equipment).where(eq(equipment.id, inserted[0].id));
        return { ...current, initialRental: presentRentalCreation(initialRental, request.access) };
      });

      return reply.status(201).send(result);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to create equipment' });
    }
  });

  // ---------------------------------------------------------------------------
  // PUT /api/equipment/:id – obecná aktualizace metadat zařízení
  //
  // Nelze měnit: id, internalCode, soldAt, salePrice, soldToCustomerId
  // (ty mají vlastní dedikované endpointy).
  // ---------------------------------------------------------------------------
  fastify.put<{ Params: { id: string }; Body: EquipmentWriteBody }>(
    '/:id',
    async (request, reply) => {
      try {
        const { id } = request.params;
        if (!UUID_PATTERN.test(id)) {
          return reply.status(404).send({ error: 'Equipment not found' });
        }
        const raw = request.body || {};

        const [existing] = await db.select().from(equipment).where(eq(equipment.id, id)).for('update');
        if (!existing) return reply.code(404).send({ error: 'Zařízení nebylo nalezeno.' });
        if (existing.isArchived || ['archived', 'sold'].includes(existing.status)) {
          return reply.code(409).send({ error: 'Archivované nebo prodané zařízení nelze upravovat.' });
        }
        const updates: Partial<typeof equipment.$inferInsert> = {};

        if (raw.name !== undefined && String(raw.name).trim() !== '') {
          updates.name = String(raw.name).trim();
        }
        if (raw.type !== undefined && String(raw.type).trim() !== '') {
          updates.type = String(raw.type).trim();
        }
        if (raw.description !== undefined) {
          updates.description =
            raw.description && String(raw.description).trim() !== ''
              ? String(raw.description).trim()
              : null;
        }
        if (raw.monthlyPrice !== undefined) {
          const parsed = moneySchema.safeParse(raw.monthlyPrice);
          if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0].message });
          updates.monthlyPrice = parsed.data;
        }
        if (raw.status !== undefined && raw.status !== existing.status && !['available'].includes(raw.status)) return reply.code(400).send({ error: 'Použijte akci pronájmu, prodeje nebo archivace.' });
        if (raw.status && raw.status !== existing.status) {
          if (existing.isArchived || existing.status === 'rented') throw new PaymentError('Pro změnu stavu použijte vrácení nebo obnovení zařízení.');
          updates.status = raw.status as EquipmentStatus;
        }
        if (raw.rental) { const { id: rentalId, ...rentalBody } = raw.rental; await updateRental(rentalId, rentalBody, id); }

        updates.updatedAt = new Date();

        const result = await db
          .update(equipment)
          .set(updates)
          .where(eq(equipment.id, id))
          .returning();

        if (result.length === 0) {
          return reply.status(404).send({ error: 'Equipment not found' });
        }

        const rentalDocuments = raw.rental ? await db.select().from(documents).where(and(
          eq(documents.rentalId, raw.rental.id), documentReadScope(request.access),
        )) : [];
        return { ...presentEquipment(result[0], request.access), documents: rentalDocuments.map(doc => presentDocument(doc, request.access)) };
      } catch (error: unknown) {
        if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to update equipment' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/equipment/:id/sell – prodej zařízení zákazníkovi
  //
  // Přepne status na 'sold', zaznamená soldAt, salePrice a volitelně
  // soldToCustomerId. Zároveň ukončí všechny aktivní pronájmy tohoto zařízení.
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: {
      salePrice: string | number;
      soldToCustomerId?: string;
      soldAt?: string;
      paymentMethod?: 'cash' | 'bank';
      rentalId?: string;
    };
  }>('/:id/sell', async (request, reply) => {
    try {
      const { id } = request.params;
      if (!UUID_PATTERN.test(id)) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      const raw = request.body || {};

      const salePriceRaw = moneySchema.safeParse(raw.salePrice);
      if (!salePriceRaw.success || cents(salePriceRaw.data) <= 0n) {
        return reply.status(400).send({ error: 'Zadejte kladnou prodejní cenu v celých korunách.' });
      }
      const salePrice = salePriceRaw.data;
      if (raw.paymentMethod !== undefined && raw.paymentMethod !== 'cash' && raw.paymentMethod !== 'bank') {
        return reply.status(400).send({ error: 'Neplatný způsob úhrady.' });
      }

      const soldToCustomerId =
        raw.soldToCustomerId && String(raw.soldToCustomerId).trim() !== ''
          ? String(raw.soldToCustomerId).trim()
          : null;

      const today = todayInPrague();
      const soldAtDate =
        raw.soldAt === undefined || raw.soldAt === null || String(raw.soldAt).trim() === ''
          ? today
          : String(raw.soldAt).trim();
      if (!dateOnlySchema.safeParse(soldAtDate).success) {
        return reply.status(400).send({ error: 'Zadejte platné datum prodeje ve formátu RRRR-MM-DD.' });
      }
      if (soldAtDate > today) {
        return reply.status(400).send({ error: 'Datum prodeje nesmí být v budoucnu.' });
      }
      const soldAt = new Date(`${soldAtDate}T00:00:00Z`);

      const result = await db.transaction(async (tx) => {
        // Ověření existence zařízení
        const eqRows = await tx
          .select()
          .from(equipment)
          .where(eq(equipment.id, id))
          .for('update')
          .limit(1);

        if (eqRows.length === 0) {
          return null;
        }

        if (eqRows[0].status === 'sold') throw new PaymentError('Zařízení již bylo prodáno.', 409);
        if (eqRows[0].isArchived || eqRows[0].status === 'archived') throw new PaymentError('Archivované zařízení nelze prodat.', 409);

        const activeRentals = await tx
          .select({ id: rentals.id })
          .from(rentals)
          .where(and(eq(rentals.equipmentId, id), eq(rentals.status, 'active')))
          .limit(1);
        if (eqRows[0].status === 'rented' || activeRentals.length > 0) {
          throw new PaymentError('Pronajaté zařízení nelze prodat přímo. Ukončete pronájem odkupem.', 409);
        }

        if (soldToCustomerId !== null) {
          const [buyer] = await tx.select({ isArchived: customers.isArchived }).from(customers)
            .where(eq(customers.id, soldToCustomerId)).limit(1);
          if (!buyer) throw new PaymentError('Zákazník nebyl nalezen.', 404);
          if (buyer.isArchived) throw new PaymentError('Archivovanému zákazníkovi nelze prodat zařízení.');
        }

        let targetRentalId = raw.rentalId || null;
        if (!targetRentalId && soldToCustomerId) {
          const pastRentals = await tx.select().from(rentals)
            .where(and(eq(rentals.equipmentId, id), eq(rentals.customerId, soldToCustomerId)))
            .orderBy(desc(rentals.createdAt))
            .limit(1);
          if (pastRentals.length > 0) {
            targetRentalId = pastRentals[0].id;
          }
        }

        // Přepnutí statusu na 'sold' a přesun do archivu
        const updated = await tx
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
          .where(eq(equipment.id, id))
          .returning();

        if (soldToCustomerId && cents(salePrice) > 0n) {
          const isCash = raw.paymentMethod === 'cash';

          // Fetch the rental to get its variable symbol
          const [rental] = targetRentalId ? await tx.select().from(rentals).where(eq(rentals.id, targetRentalId)).limit(1) : [];
          if (targetRentalId && (!rental || rental.equipmentId !== id || rental.customerId !== soldToCustomerId)) throw new PaymentError('Odkup musí patřit pronájmu stejného zařízení a zákazníka.');
          const [payer] = await tx.select({ variableSymbol: customers.variableSymbol }).from(customers).where(eq(customers.id, soldToCustomerId)).limit(1);
          const vs = payerVariableSymbol(payer?.variableSymbol, rental?.variableSymbol);
          const salePurpose = rental ? 'Odkup zařízení' : 'Přímý prodej zařízení';
          const scheduleStatus = isCash
            ? 'paid'
            : (soldAtDate < today || soldAtDate.slice(0, 7) < today.slice(0, 7))
              ? 'overdue'
              : 'unpaid';
          
          const scheduleResult = await tx.insert(paymentSchedules).values({
            rentalId: targetRentalId,
            saleEquipmentId: targetRentalId ? null : id,
            customerId: soldToCustomerId,
            period: 'ODKUP',
            periodMonth: 99,
            periodYear: Number(soldAtDate.slice(0, 4)),
            variableSymbol: vs,
            periodStartDate: soldAtDate,
            periodEndDate: soldAtDate,
            dueDate: soldAtDate,
            scheduledAmount: salePrice,
            paidAmount: isCash ? salePrice : '0',
            remainingAmount: isCash ? '0' : salePrice,
            status: scheduleStatus,
            lastPaymentDate: isCash ? soldAtDate : null,
            note: salePurpose,
          }).returning();
          
          const newScheduleId = scheduleResult[0].id;

          if (isCash) {
            const document = await reserveCashDocument(tx, 'PPD', soldAtDate, undefined, soldToCustomerId, { purpose: salePurpose });
            const { receiptNumber } = document;
            const txId = `TX-CASH-BUYOUT-${randomUUID()}`;
            const allocId = `ALLOC-${randomUUID()}`;
            
            await tx.insert(bankTransactions).values({
              id: txId,
              date: soldAtDate,
              amount: salePrice,
              counterAccount: 'POKLADNA',
              counterAccountName: `Hotovost (PPD)`,
              vs: vs || '',
              message: salePurpose,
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
              rentalId: targetRentalId,
              amount: salePrice,
              allocatedAt: soldAt,
              paymentType: 'cash',
              receiptNumber,
              note: `PPD ${receiptNumber} při odkupu zařízení`,
            });
            await snapshotCashItems(tx, txId);
          }
        }

        return updated[0];
      });

      if (!result) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }

      return presentEquipment(result, request.access);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      const message = getErrorMessage(error);
      const isConflict = message.includes('not found') || message.includes('archived') || message.includes('already sold');
      const status = isConflict ? 400 : 500;
      return reply.status(status).send({
        error: isConflict ? message : 'Failed to sell equipment',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/equipment/:id/archive – soft-delete / archivace zařízení
  //
  // Nastaví isArchived = true a status = 'archived'.
  // Fyzický DELETE je ZAKÁZÁN – data musí zůstat v DB.
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: { reason?: string };
  }>('/:id/archive', async (request, reply) => {
    try {
      const { id } = request.params;
      if (!UUID_PATTERN.test(id)) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }

      const result = await db.transaction(async (tx) => {
        const eqRows = await tx
          .select()
          .from(equipment)
          .where(eq(equipment.id, id))
          .for('update')
          .limit(1);

        if (eqRows.length === 0) {
          return null;
        }

        if (eqRows[0].isArchived || ['archived', 'sold'].includes(eqRows[0].status)) {
          throw new PaymentError('Zařízení již bylo archivováno nebo prodáno.');
        }

        // Pokud je zařízení aktivně pronajato, archivaci zamítáme
        const activeRentals = await tx
          .select({ id: rentals.id })
          .from(rentals)
          .where(and(eq(rentals.equipmentId, id), eq(rentals.status, 'active')))
          .limit(1);

        if (activeRentals.length > 0) {
          throw new PaymentError(
            'Zařízení s aktivním pronájmem nelze archivovat. Nejprve pronájem ukončete.',
            409,
          );
        }

        const updated = await tx
          .update(equipment)
          .set({
            isArchived: true,
            archivedAt: new Date(),
            status: 'archived',
            updatedAt: new Date(),
          })
          .where(eq(equipment.id, id))
          .returning();

        return updated[0];
      });

      if (!result) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }

      return presentEquipment(result, request.access);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
      request.log.error(error);
      const message = getErrorMessage(error);
      const isConflict = message.includes('already archived') || message.includes('active rentals');
      const status = isConflict ? 400 : 500;
      return reply.status(status).send({
        error: isConflict ? message : 'Failed to archive equipment',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/equipment/:id/status – návrat do stavu available
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: { status: string };
  }>('/:id/status', async (request, reply) => {
    try {
      const { id } = request.params;
      if (!UUID_PATTERN.test(id)) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      const newStatus = request.body?.status as EquipmentStatus;
      if (!VALID_EQUIPMENT_STATUSES.includes(newStatus)) {
        return reply.status(400).send({
          error: `Invalid status. Must be one of: ${VALID_EQUIPMENT_STATUSES.join(', ')}`,
        });
      }

      // Pro přechody do 'sold' a 'archived' existují dedikované endpointy
      if (newStatus === 'sold') {
        return reply.status(400).send({
          error: 'Use PATCH /:id/sell to mark equipment as sold',
        });
      }
      if (newStatus === 'archived') {
        return reply.status(400).send({
          error: 'Use PATCH /:id/archive to archive equipment',
        });
      }
      if (newStatus === 'rented') {
        return reply.status(409).send({
          error: 'Stav rented vzniká pouze vytvořením aktivního pronájmu přes /api/rentals.',
        });
      }

      const rows = await db
        .select()
        .from(equipment)
        .where(eq(equipment.id, id))
        .limit(1);

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      if (rows[0].isArchived || ['archived', 'sold'].includes(rows[0].status)) {
        return reply.status(409).send({ error: 'Stav archivovaného nebo prodaného zařízení nelze měnit.' });
      }

      if (rows[0].status === 'rented') {
        return reply.code(409).send({ error: 'Stav pronajatého zařízení lze změnit ukončením pronájmu.' });
      }
      const result = await db
        .update(equipment)
        .set({ status: newStatus, updatedAt: new Date() })
        .where(eq(equipment.id, id))
        .returning();

      return result[0];
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update equipment status' });
    }
  });

  fastify.patch<{ Params: { id: string } }>('/:id/restore', async (request, reply) => {
    if (!UUID_PATTERN.test(request.params.id)) {
      return reply.status(404).send({ error: 'Equipment not found' });
    }
    const [existing] = await db.select().from(equipment).where(eq(equipment.id, request.params.id)).for('update');
    if (!existing) return reply.code(404).send({ error: 'Zařízení nebylo nalezeno.' });
    if (existing.status === 'sold') throw new PaymentError('Prodané zařízení nelze obnovit bez storna prodeje.');
    if (!existing.isArchived) return presentEquipment(existing, request.access);
    const [updated] = await db.update(equipment).set({ status: 'available', isArchived: false, archivedAt: null, updatedAt: new Date() }).where(eq(equipment.id, existing.id)).returning();
    return presentEquipment(updated, request.access);
  });

  // ---------------------------------------------------------------------------
  // DELETE /api/equipment/:id
  //
  // ZAKÁZANO – vrátí 405 Method Not Allowed s vysvětlením.
  // Pro vyřazení použij PATCH /:id/archive.
  // ---------------------------------------------------------------------------
  fastify.delete<{ Params: { id: string } }>('/:id', async (_request, reply) => {
    return reply.status(405).send({
      error: 'Physical deletion of equipment is not allowed.',
      hint: 'Use PATCH /api/equipment/:id/archive to soft-delete equipment.',
    });
  });
}
