import { documentValidationError } from '../shared/documentPolicy.js';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { documents, customers, rentals } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';

const VALID_DOCUMENT_TYPES = [
  'contract',
  'handover_protocol',
  'return_protocol',
  'purchase_agreement',
  'identity_document',
  'invoice',
  'other',
] as const;

type DocumentType = typeof VALID_DOCUMENT_TYPES[number];

interface CreateDocumentBody {
  customerId?: string;
  rentalId?: string;
  fileName?: string;
  file_name?: string;
  fileUrl?: string;
  file_url?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  documentType?: string;
  document_type?: string;
  description?: string;
}

interface UpdateDocumentBody {
  documentType?: string;
  description?: string;
  fileName?: string;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export default async function documentsRoutes(fastify: FastifyInstance): Promise<void> {

  // ---------------------------------------------------------------------------
  // GET /api/documents
  //
  // Query params:
  //   customerId  – filtr podle zákazníka (povinný nebo volitelný)
  //   rentalId    – filtr podle pronájmu (volitelný)
  //   documentType – filtr podle typu dokumentu (volitelný)
  // ---------------------------------------------------------------------------
  fastify.get<{
    Querystring: {
      customerId?: string;
      rentalId?: string;
      documentType?: string;
    };
  }>('/', async (request, reply) => {
    try {
      const { customerId, rentalId, documentType } = request.query;
      const conditions = [];

      if (customerId && customerId.trim() !== '') {
        conditions.push(eq(documents.customerId, customerId.trim()));
      }
      if (rentalId && rentalId.trim() !== '') {
        conditions.push(eq(documents.rentalId, rentalId.trim()));
      }
      if (
        documentType &&
        documentType.trim() !== '' &&
        VALID_DOCUMENT_TYPES.includes(documentType.trim() as DocumentType)
      ) {
        conditions.push(eq(documents.documentType, documentType.trim() as DocumentType));
      }

      const result =
        conditions.length > 0
          ? await db.select().from(documents).where(and(...conditions))
          : await db.select().from(documents);

      return result;
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch documents' });
    }
  });

  // ---------------------------------------------------------------------------
  // GET /api/documents/by-customer/:customerId
  //
  // Vrátí všechny dokumenty zákazníka (i ty navázané na archivované pronájmy).
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { customerId: string } }>(
    '/by-customer/:customerId',
    async (request, reply) => {
      try {
        const { customerId } = request.params;

        // Ověření existence zákazníka (i archivovaného – dokumenty musí zůstat dohledatelné)
        const custCheck = await db
          .select({ id: customers.id })
          .from(customers)
          .where(eq(customers.id, customerId))
          .limit(1);

        if (custCheck.length === 0) {
          return reply.status(404).send({ error: 'Customer not found' });
        }

        const result = await db
          .select()
          .from(documents)
          .where(eq(documents.customerId, customerId));

        return result;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch documents by customer' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // GET /api/documents/by-rental/:rentalId
  //
  // Vrátí všechny dokumenty navázané na daný pronájem.
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { rentalId: string } }>(
    '/by-rental/:rentalId',
    async (request, reply) => {
      try {
        const { rentalId } = request.params;

        const rentalCheck = await db
          .select({ id: rentals.id })
          .from(rentals)
          .where(eq(rentals.id, rentalId))
          .limit(1);

        if (rentalCheck.length === 0) {
          return reply.status(404).send({ error: 'Rental not found' });
        }

        const result = await db
          .select()
          .from(documents)
          .where(eq(documents.rentalId, rentalId));

        return result;
      } catch (error) {
        request.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch documents by rental' });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // GET /api/documents/:id – detail jednoho dokumentu
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await db
        .select()
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Document not found' });
      }
      return result[0];
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to fetch document' });
    }
  });

  // ---------------------------------------------------------------------------
  // POST /api/documents
  //
  // Vytvoří nový dokument vázaný na zákazníka a volitelně na pronájem.
  // Dokumenty se NESMÍ vázat na equipment (zařízení jsou zaměnitelné komodity).
  //
  // Povinná pole: customerId, fileName, fileUrl
  // Volitelná pole: rentalId, documentType, description, fileSizeBytes, mimeType
  // ---------------------------------------------------------------------------
  fastify.post<{
    Body: CreateDocumentBody;
  }>('/', async (request, reply) => {
    try {
      const raw = request.body || {};
      const fileError = documentValidationError({ fileName: String(raw.fileName || ''), fileUrl: raw.fileUrl, mimeType: raw.mimeType, fileSizeBytes: raw.fileSizeBytes });
      if (fileError) return reply.code(400).send({ error: fileError });

      // --- Validace customerId ---
      const customerId =
        raw.customerId && String(raw.customerId).trim() !== ''
          ? String(raw.customerId).trim()
          : null;
      if (!customerId) {
        return reply.status(400).send({ error: 'customerId is required' });
      }

      // Ověření existence zákazníka (i archivovaného – dokumenty je možné přidávat i k nim)
      const custCheck = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);

      if (custCheck.length === 0) {
        return reply.status(400).send({ error: `Customer "${customerId}" not found` });
      }

      // --- Validace rentalId (volitelné) ---
      const rentalId: string | null =
        raw.rentalId && String(raw.rentalId).trim() !== ''
          ? String(raw.rentalId).trim()
          : null;

      if (rentalId !== null) {
        const rentalCheck = await db
          .select({ id: rentals.id, customerId: rentals.customerId })
          .from(rentals)
          .where(eq(rentals.id, rentalId))
          .limit(1);

        if (rentalCheck.length === 0) {
          return reply.status(400).send({ error: `Rental "${rentalId}" not found` });
        }

        // Kontrola konzistence: pronájem musí patřit stejnému zákazníkovi
        if (rentalCheck[0].customerId !== customerId) {
          return reply.status(400).send({
            error: `Rental "${rentalId}" does not belong to customer "${customerId}"`,
          });
        }
      }

      // --- Povinná pole dokumentu ---
      const fileName =
        (raw.fileName && String(raw.fileName).trim() !== ''
          ? String(raw.fileName).trim()
          : null) ??
        (raw.file_name && String(raw.file_name).trim() !== ''
          ? String(raw.file_name).trim()
          : null);

      if (!fileName) {
        return reply.status(400).send({ error: 'fileName is required' });
      }

      const fileUrl =
        (raw.fileUrl && String(raw.fileUrl).trim() !== ''
          ? String(raw.fileUrl).trim()
          : null) ??
        (raw.file_url && String(raw.file_url).trim() !== ''
          ? String(raw.file_url).trim()
          : null);

      if (!fileUrl) {
        return reply.status(400).send({ error: 'fileUrl is required' });
      }

      // --- Volitelná pole ---
      const rawDocType = raw.documentType || raw.document_type;
      const documentType: DocumentType = VALID_DOCUMENT_TYPES.includes(rawDocType as DocumentType)
        ? (rawDocType as DocumentType)
        : 'other';

      const description =
        raw.description && String(raw.description).trim() !== ''
          ? String(raw.description).trim()
          : null;

      const fileSizeBytes =
        raw.fileSizeBytes != null && !isNaN(Number(raw.fileSizeBytes))
          ? Math.floor(Number(raw.fileSizeBytes))
          : null;

      const mimeType =
        raw.mimeType && String(raw.mimeType).trim() !== ''
          ? String(raw.mimeType).trim().slice(0, 100)
          : null;

      const result = await db
        .insert(documents)
        .values({
          customerId,
          rentalId,
          fileName,
          fileUrl,
          fileSizeBytes,
          mimeType,
          documentType,
          description,
        })
        .returning();

      return reply.status(201).send(result[0]);
    } catch (error: unknown) {
      request.log.error({ err: error }, 'Failed to create document');
      return reply.status(500).send({ error: 'Failed to create document' });
    }
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/documents/:id – aktualizace metadat dokumentu
  //
  // Lze aktualizovat: documentType, description, fileName
  // fileUrl a vazby (customerId, rentalId) jsou immutable po vytvoření.
  // ---------------------------------------------------------------------------
  fastify.patch<{
    Params: { id: string };
    Body: UpdateDocumentBody;
  }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const raw = request.body || {};

      const updates: Partial<typeof documents.$inferInsert> = {};

      if (raw.documentType !== undefined) {
        const rawDocType = raw.documentType;
        updates.documentType = VALID_DOCUMENT_TYPES.includes(rawDocType as DocumentType)
          ? rawDocType as DocumentType
          : 'other';
      }
      if (raw.description !== undefined) {
        updates.description =
          raw.description && String(raw.description).trim() !== ''
            ? String(raw.description).trim()
            : null;
      }
      if (raw.fileName !== undefined && String(raw.fileName).trim() !== '') {
        updates.fileName = String(raw.fileName).trim();
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(400).send({ error: 'No updatable fields provided' });
      }

      const result = await db
        .update(documents)
        .set(updates)
        .where(eq(documents.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      return result[0];
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to update document' });
    }
  });

  // ---------------------------------------------------------------------------
  // DELETE /api/documents/:id
  //
  // Fyzické smazání záznamu dokumentu (pouze záznam v DB, nikoli samotný soubor).
  // Soubory spravuje file storage (S3 / lokální FS) – jeho mazání je mimo scope.
  // ---------------------------------------------------------------------------
  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const result = await db
        .delete(documents)
        .where(eq(documents.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      return reply.status(200).send({ success: true, deleted: result[0] });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete document' });
    }
  });
}
