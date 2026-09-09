import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { customers, customerBankAccounts, rentals, documents } from '../db/schema.js';
import { eq, and, sql, getTableColumns } from 'drizzle-orm';

export default async function customersRoutes(fastify: FastifyInstance) {

  // ---------------------------------------------------------------------------
  // GET /api/customers
  //
  // Query params:
  //   includeArchived=true  – zahrne archivované zákazníky (default: false)
  // ---------------------------------------------------------------------------
  fastify.get<{ Querystring: { includeArchived?: string } }>(
    '/',
    async (request, reply) => {
      try {
        const includeArchived = request.query.includeArchived === 'true';

        const allCustomers = includeArchived
          ? await db.select({
              ...getTableColumns(customers),
              activeDevicesCount: sql<number>`(SELECT COUNT(*)::int FROM rentals WHERE rentals.customer_id = customers.id AND rentals.status = 'active')`,
            }).from(customers)
          : await db.select({
              ...getTableColumns(customers),
              activeDevicesCount: sql<number>`(SELECT COUNT(*)::int FROM rentals WHERE rentals.customer_id = customers.id AND rentals.status = 'active')`,
            }).from(customers).where(eq(customers.isArchived, false));

        const allBankAccounts = await db.select().from(customerBankAccounts);

        const formatted = allCustomers.map((c) => {
          return {
            ...c,
            bankAccounts: allBankAccounts.filter((b) => b.customerId === c.id),
          };
        });

        return formatted;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch customers' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // GET /api/customers/:id – detail zákazníka (včetně archivovaných)
  //
  // Zákazník musí být dohledatelný i po archivaci, proto zde nefiltrujeme.
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;

      const customerResults = await db
        .select()
        .from(customers)
        .where(eq(customers.id, id))
        .limit(1);

      if (customerResults.length === 0) {
        return reply.status(404).send({ error: 'Customer not found' });
      }

      const bankAccounts = await db
        .select()
        .from(customerBankAccounts)
        .where(eq(customerBankAccounts.customerId, id));

      const customerRentals = await db
        .select()
        .from(rentals)
        .where(eq(rentals.customerId, id));

      const customerDocuments = await db
        .select()
        .from(documents)
        .where(eq(documents.customerId, id));

      return {
        ...customerResults[0],
        bankAccounts,
        rentals: customerRentals,
        documents: customerDocuments,
      };
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch customer' });
    }
  });

  // ---------------------------------------------------------------------------
  // POST /api/customers – vytvoření nového zákazníka
  // ---------------------------------------------------------------------------
  fastify.post<{ Body: any }>('/', async (request, reply) => {
    try {
      const raw: any = request.body || {};

      // 1. Safe ID generation (CUST-XXX format)
      let id = raw.id ? String(raw.id).trim() : '';
      if (!id) {
        const allCustIds = await db.select({ id: customers.id }).from(customers);
        let maxNum = 0;
        for (const row of allCustIds) {
          const match = row.id.match(/^CUST-(\d+)$/i);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxNum) {
              maxNum = num;
            }
          }
        }
        const nextNum = maxNum > 0 ? maxNum + 1 : 1;
        id = `CUST-${String(nextNum).padStart(3, '0')}`;
      } else {
        const existing = await db
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.id, id))
          .limit(1);
        if (existing.length > 0) {
          id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
        }
      }

      // 2. Safe Name
      const name = String(raw.name || 'Nový zákazník').trim();

      // 3. Safe unique IČO (varchar(20).notNull().unique())
      let safeIco =
        raw.ico && String(raw.ico).trim() !== ''
          ? String(raw.ico).trim().slice(0, 20)
          : raw.ic && String(raw.ic).trim() !== ''
          ? String(raw.ic).trim().slice(0, 20)
          : '';

      if (!safeIco) {
        safeIco = `FO-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
      }

      // Ensure IČO uniqueness
      const existingIco = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.ico, safeIco))
        .limit(1);
      if (existingIco.length > 0) {
        safeIco = `${safeIco.slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
      }

      // 4. Safe Variable Symbol (varchar(20).notNull())
      const vsVal =
        raw.variableSymbol && String(raw.variableSymbol).trim() !== ''
          ? String(raw.variableSymbol).trim().slice(0, 20)
          : raw.vs && String(raw.vs).trim() !== ''
          ? String(raw.vs).trim().slice(0, 20)
          : String(Math.floor(1000000000 + Math.random() * 9000000000));

      // 5. Status
      const validStatuses = ['active', 'paused', 'inactive'];
      const status = validStatuses.includes(raw.status) ? raw.status : 'active';

      // 6. Dates and optional fields
      const createdDate =
        raw.createdDate && String(raw.createdDate).trim() !== ''
          ? String(raw.createdDate).trim()
          : new Date().toISOString().slice(0, 10);

      const primaryBankAccount =
        raw.bankAccount && String(raw.bankAccount).trim() !== ''
          ? String(raw.bankAccount).trim()
          : null;

      const customerRecord = {
        id,
        name,
        ico: safeIco,
        dic:
          raw.dic && String(raw.dic).trim() !== ''
            ? String(raw.dic).trim().slice(0, 20)
            : null,
        phone:
          raw.phone && String(raw.phone).trim() !== '' ? String(raw.phone).trim() : null,
        email:
          raw.email && String(raw.email).trim() !== '' ? String(raw.email).trim() : null,
        address:
          raw.address && String(raw.address).trim() !== ''
            ? String(raw.address).trim()
            : raw.street
            ? String(raw.street).trim()
            : null,
        note:
          raw.note && String(raw.note).trim() !== '' ? String(raw.note).trim() : null,
        createdDate,
        variableSymbol: vsVal,
        status: status as any,
        contactPerson:
          raw.contactPerson && String(raw.contactPerson).trim() !== ''
            ? String(raw.contactPerson).trim()
            : null,
        street:
          raw.street && String(raw.street).trim() !== ''
            ? String(raw.street).trim()
            : null,
        city:
          raw.city && String(raw.city).trim() !== '' ? String(raw.city).trim() : null,
        zip:
          raw.zip && String(raw.zip).trim() !== ''
            ? String(raw.zip).trim().slice(0, 10)
            : null,
        bankAccount: primaryBankAccount,
        isArchived: false,
        archivedAt: null,
      };

      const result = await db.insert(customers).values(customerRecord).returning();
      const createdCust = result[0];

      // Insert bank accounts if provided
      const rawAccounts = raw.bankAccounts || raw.associatedAccounts;
      if (Array.isArray(rawAccounts) && rawAccounts.length > 0) {
        for (const item of rawAccounts) {
          const accStr =
            typeof item === 'string'
              ? item.trim()
              : (item?.account || item?.accountNumber || '').trim();
          if (accStr) {
            await db.insert(customerBankAccounts).values({
              customerId: id,
              account: accStr,
              note:
                typeof item === 'object'
                  ? item?.note || item?.payerName || null
                  : null,
            });
          }
        }
      }

      const insertedBankAccounts = await db
        .select()
        .from(customerBankAccounts)
        .where(eq(customerBankAccounts.customerId, id));

      return reply.status(201).send({
        ...createdCust,
        bankAccounts: insertedBankAccounts,
        rentals: [],
        documents: [],
      });
    } catch (err: any) {
      request.log.error(err);
      return reply.status(500).send({
        error: 'Failed to create customer',
        message: err?.message ?? String(err),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // PUT /api/customers/:id – obecná aktualizace metadat zákazníka
  //
  // Nelze měnit: id, isArchived, archivedAt (mají vlastní endpoint PATCH /archive)
  // ---------------------------------------------------------------------------
  fastify.put<{ Params: { id: string }; Body: any }>(
    '/:id',
    async (request, reply) => {
      try {
        const { id } = request.params;
        const raw: any = request.body || {};

        const updates: Record<string, any> = {};
        if (raw.name !== undefined) updates.name = String(raw.name).trim();
        if (raw.dic !== undefined) {
          updates.dic =
            raw.dic && String(raw.dic).trim() !== ''
              ? String(raw.dic).trim().slice(0, 20)
              : null;
        }
        if (raw.phone !== undefined) {
          updates.phone =
            raw.phone && String(raw.phone).trim() !== ''
              ? String(raw.phone).trim()
              : null;
        }
        if (raw.email !== undefined) {
          updates.email =
            raw.email && String(raw.email).trim() !== ''
              ? String(raw.email).trim()
              : null;
        }
        if (raw.address !== undefined) {
          updates.address =
            raw.address && String(raw.address).trim() !== ''
              ? String(raw.address).trim()
              : null;
        }
        if (raw.street !== undefined) {
          updates.street =
            raw.street && String(raw.street).trim() !== ''
              ? String(raw.street).trim()
              : null;
        }
        if (raw.city !== undefined) {
          updates.city =
            raw.city && String(raw.city).trim() !== ''
              ? String(raw.city).trim()
              : null;
        }
        if (raw.zip !== undefined) {
          updates.zip =
            raw.zip && String(raw.zip).trim() !== ''
              ? String(raw.zip).trim().slice(0, 10)
              : null;
        }
        if (raw.note !== undefined) {
          updates.note =
            raw.note && String(raw.note).trim() !== ''
              ? String(raw.note).trim()
              : null;
        }
        if (raw.contactPerson !== undefined) {
          updates.contactPerson =
            raw.contactPerson && String(raw.contactPerson).trim() !== ''
              ? String(raw.contactPerson).trim()
              : null;
        }
        if (raw.status !== undefined) {
          const validStatuses = ['active', 'paused', 'inactive'];
          updates.status = validStatuses.includes(raw.status) ? raw.status : 'active';
        }
        if (raw.variableSymbol !== undefined || raw.vs !== undefined) {
          const v = raw.variableSymbol || raw.vs;
          if (v && String(v).trim() !== '') {
            updates.variableSymbol = String(v).trim().slice(0, 20);
          }
        }
        if (raw.bankAccount !== undefined) {
          updates.bankAccount =
            raw.bankAccount && String(raw.bankAccount).trim() !== ''
              ? String(raw.bankAccount).trim()
              : null;
        }
        if (raw.ico !== undefined || raw.ic !== undefined) {
          const iVal = raw.ico || raw.ic;
          if (iVal && String(iVal).trim() !== '') {
            updates.ico = String(iVal).trim().slice(0, 20);
          }
        }

        updates.updatedAt = new Date();

        const result = await db
          .update(customers)
          .set(updates)
          .where(eq(customers.id, id))
          .returning();

        if (result.length === 0) {
          return reply.status(404).send({ error: 'Customer not found' });
        }

        // Update bank accounts if provided
        const rawAccounts = raw.bankAccounts || raw.associatedAccounts;
        if (Array.isArray(rawAccounts)) {
          await db
            .delete(customerBankAccounts)
            .where(eq(customerBankAccounts.customerId, id));
          for (const item of rawAccounts) {
            const accStr =
              typeof item === 'string'
                ? item.trim()
                : (item?.account || item?.accountNumber || '').trim();
            if (accStr) {
              await db.insert(customerBankAccounts).values({
                customerId: id,
                account: accStr,
                note:
                  typeof item === 'object'
                    ? item?.note || item?.payerName || null
                    : null,
              });
            }
          }
        }

        const bankAccounts = await db
          .select()
          .from(customerBankAccounts)
          .where(eq(customerBankAccounts.customerId, id));

        const customerRentals = await db
          .select()
          .from(rentals)
          .where(eq(rentals.customerId, id));

        const customerDocuments = await db
          .select()
          .from(documents)
          .where(eq(documents.customerId, id));

        return {
          ...result[0],
          bankAccounts,
          rentals: customerRentals,
          documents: customerDocuments,
        };
      } catch (error: any) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to update customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/customers/:id/archive – soft-delete zákazníka
  //
  // Nastaví isArchived = true, archivedAt = NOW().
  // Fyzický DELETE je ZAKÁZÁN.
  // Zákazníka nelze archivovat, pokud má aktivní pronájmy.
  // Dokumenty ZŮSTANOU a budou nadále dohledatelné.
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string } }>(
    '/:id/archive',
    async (request, reply) => {
      try {
        const { id } = request.params;

        const result = await db.transaction(async (tx) => {
          const custRows = await tx
            .select()
            .from(customers)
            .where(eq(customers.id, id))
            .limit(1);

          if (custRows.length === 0) {
            return null;
          }

          if (custRows[0].isArchived) {
            throw new Error('Customer is already archived');
          }

          // Blokace archivace při existenci aktivních pronájmů
          const activeRentals = await tx
            .select({ id: rentals.id })
            .from(rentals)
            .where(and(eq(rentals.customerId, id), eq(rentals.status, 'active')))
            .limit(1);

          if (activeRentals.length > 0) {
            throw new Error(
              'Cannot archive customer with active rentals. End all rentals first.',
            );
          }

          const updated = await tx
            .update(customers)
            .set({
              isArchived: true,
              archivedAt: new Date(),
              status: 'inactive',
              updatedAt: new Date(),
            })
            .where(eq(customers.id, id))
            .returning();

          return updated[0];
        });

        if (!result) {
          return reply.status(404).send({ error: 'Customer not found' });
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
          error: error instanceof Error ? error.message : 'Failed to archive customer',
        });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/customers/:id/restore – obnovení archivovaného zákazníka
  // ---------------------------------------------------------------------------
  fastify.patch<{ Params: { id: string } }>(
    '/:id/restore',
    async (request, reply) => {
      try {
        const { id } = request.params;

        const custRows = await db
          .select()
          .from(customers)
          .where(eq(customers.id, id))
          .limit(1);

        if (custRows.length === 0) {
          return reply.status(404).send({ error: 'Customer not found' });
        }
        if (!custRows[0].isArchived) {
          return reply.status(400).send({ error: 'Customer is not archived' });
        }

        const result = await db
          .update(customers)
          .set({
            isArchived: false,
            archivedAt: null,
            status: 'active',
            updatedAt: new Date(),
          })
          .where(eq(customers.id, id))
          .returning();

        return result[0];
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to restore customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // DELETE /api/customers/:id
  //
  // ZAKÁZANO – vrátí 405 Method Not Allowed.
  // Pro vyřazení použij PATCH /:id/archive.
  // ---------------------------------------------------------------------------
  fastify.delete<{ Params: { id: string } }>('/:id', async (_request, reply) => {
    return reply.status(405).send({
      error: 'Physical deletion of customers is not allowed.',
      hint: 'Use PATCH /api/customers/:id/archive to soft-delete a customer.',
    });
  });
}
