import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { equipment, customers, rentals } from '../db/schema.js';
import { eq, and, ne } from 'drizzle-orm';

const VALID_EQUIPMENT_STATUSES = [
  'available',
  'rented',
  'maintenance',
  'sold',
  'archived',
] as const;

type EquipmentStatus = typeof VALID_EQUIPMENT_STATUSES[number];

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

export default async function equipmentRoutes(fastify: FastifyInstance) {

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

      return rows;
    } catch (error: any) {
      request.log.error(error);
      return reply.status(500).send({
        error: 'Failed to fetch equipment',
        details: error?.message ?? String(error),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // GET /api/equipment/:id – detail jednoho kusu zařízení
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const rows = await db
        .select()
        .from(equipment)
        .where(eq(equipment.id, id))
        .limit(1);

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      return rows[0];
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
    Body: {
      name: string;
      type: string;
      description?: string;
      monthlyPrice?: string | number;
      status?: string;
    };
  }>('/', async (request, reply) => {
    try {
      const raw: any = request.body || {};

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

      const monthlyPrice =
        raw.monthlyPrice != null && !isNaN(parseFloat(String(raw.monthlyPrice)))
          ? String(parseFloat(String(raw.monthlyPrice)).toFixed(2))
          : '0.00';

      const status: EquipmentStatus =
        VALID_EQUIPMENT_STATUSES.includes(raw.status as EquipmentStatus)
          ? (raw.status as EquipmentStatus)
          : 'available';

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

        return inserted[0];
      });

      return reply.status(201).send(result);
    } catch (error: any) {
      request.log.error(error);
      return reply.status(500).send({
        error: 'Failed to create equipment',
        message: error?.message ?? String(error),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PUT /api/equipment/:id – obecná aktualizace metadat zařízení
  //
  // Nelze měnit: id, internalCode, soldAt, salePrice, soldToCustomerId
  // (ty mají vlastní dedikované endpointy).
  // ---------------------------------------------------------------------------
  fastify.put<{ Params: { id: string }; Body: any }>(
    '/:id',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const raw: any = request.body || {};

        const updates: Record<string, any> = {};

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
          const parsed = parseFloat(String(raw.monthlyPrice));
          if (!isNaN(parsed)) {
            updates.monthlyPrice = parsed.toFixed(2);
          }
        }
        if (
          raw.status !== undefined &&
          VALID_EQUIPMENT_STATUSES.includes(raw.status as EquipmentStatus)
        ) {
          updates.status = raw.status;
        }

        updates.updatedAt = new Date();

        const result = await db
          .update(equipment)
          .set(updates)
          .where(eq(equipment.id, id))
          .returning();

        if (result.length === 0) {
          return reply.status(404).send({ error: 'Equipment not found' });
        }

        return result[0];
      } catch (error: any) {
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
    };
  }>('/:id/sell', async (request, reply) => {
    try {
      const { id } = request.params;
      const raw: any = request.body || {};

      const salePriceRaw = raw.salePrice;
      if (salePriceRaw == null || isNaN(parseFloat(String(salePriceRaw)))) {
        return reply.status(400).send({ error: 'salePrice is required and must be a valid number' });
      }
      const salePrice = String(parseFloat(String(salePriceRaw)).toFixed(2));

      const soldToCustomerId =
        raw.soldToCustomerId && String(raw.soldToCustomerId).trim() !== ''
          ? String(raw.soldToCustomerId).trim()
          : null;

      let soldAt: Date;
      if (raw.soldAt && !isNaN(new Date(raw.soldAt).getTime())) {
        soldAt = new Date(raw.soldAt);
      } else {
        soldAt = new Date();
      }

      const result = await db.transaction(async (tx) => {
        // Ověření existence zařízení
        const eqRows = await tx
          .select()
          .from(equipment)
          .where(eq(equipment.id, id))
          .limit(1);

        if (eqRows.length === 0) {
          return null;
        }

        if (eqRows[0].isArchived) {
          throw new Error('Cannot sell an archived equipment');
        }
        if (eqRows[0].status === 'sold') {
          throw new Error('Equipment is already sold');
        }

        // Ověření zákazníka (pokud zadán)
        if (soldToCustomerId !== null) {
          const custRows = await tx
            .select({ id: customers.id })
            .from(customers)
            .where(eq(customers.id, soldToCustomerId))
            .limit(1);

          if (custRows.length === 0) {
            throw new Error(`Customer "${soldToCustomerId}" not found`);
          }
        }

        // Ukončení aktivních pronájmů tohoto zařízení
        await tx
          .update(rentals)
          .set({
            status: 'ended',
            returnedAt: soldAt.toISOString().slice(0, 10),
            updatedAt: new Date(),
          })
          .where(and(eq(rentals.equipmentId, id), eq(rentals.status, 'active')));

        // Přepnutí statusu na 'sold'
        const updated = await tx
          .update(equipment)
          .set({
            status: 'sold',
            soldAt,
            salePrice,
            soldToCustomerId,
            updatedAt: new Date(),
          })
          .where(eq(equipment.id, id))
          .returning();

        return updated[0];
      });

      if (!result) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }

      return result;
    } catch (error: any) {
      request.log.error(error);
      const status =
        error?.message?.includes('not found') ||
        error?.message?.includes('archived') ||
        error?.message?.includes('already sold')
          ? 400
          : 500;
      return reply.status(status).send({
        error: error instanceof Error ? error.message : 'Failed to sell equipment',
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

      const result = await db.transaction(async (tx) => {
        const eqRows = await tx
          .select()
          .from(equipment)
          .where(eq(equipment.id, id))
          .limit(1);

        if (eqRows.length === 0) {
          return null;
        }

        if (eqRows[0].isArchived) {
          throw new Error('Equipment is already archived');
        }

        // Pokud je zařízení aktivně pronajato, archivaci zamítáme
        const activeRentals = await tx
          .select({ id: rentals.id })
          .from(rentals)
          .where(and(eq(rentals.equipmentId, id), eq(rentals.status, 'active')))
          .limit(1);

        if (activeRentals.length > 0) {
          throw new Error(
            'Cannot archive equipment with active rentals. End the rental first.',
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

      return result;
    } catch (error: any) {
      request.log.error(error);
      const status =
        error?.message?.includes('already archived') ||
        error?.message?.includes('active rentals')
          ? 400
          : 500;
      return reply.status(status).send({
        error: error instanceof Error ? error.message : 'Failed to archive equipment',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/equipment/:id/status – změna stavu (maintenance, available)
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: { status: string };
  }>('/:id/status', async (request, reply) => {
    try {
      const { id } = request.params;
      const raw: any = request.body || {};

      const newStatus = raw.status as EquipmentStatus;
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

      const rows = await db
        .select()
        .from(equipment)
        .where(eq(equipment.id, id))
        .limit(1);

      if (rows.length === 0) {
        return reply.status(404).send({ error: 'Equipment not found' });
      }
      if (rows[0].isArchived) {
        return reply.status(400).send({ error: 'Cannot change status of archived equipment' });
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
