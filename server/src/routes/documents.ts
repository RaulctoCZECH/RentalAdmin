import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { and, eq, ne, sql } from 'drizzle-orm';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { registerAfterCommit, registerAfterRollback } from '../db/context.js';
import { customers, documents, rentals } from '../db/schema.js';
import { MAX_DOCUMENT_BYTES, documentValidationError } from '../shared/documentPolicy.js';
import { ATTACHMENTS_BACKUP_LOCK_KEY, classifyDocumentUrl, isValidManagedStoragePath } from '../shared/documentStorage.js';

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

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

const EXT_BY_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
};

function getAttachmentsDir(): string {
  return process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments';
}

function safeContentDisposition(fileName: string): string {
  const cleanName = fileName.replace(/[\r\n\0/\\]+/g, '_').trim() || 'dokument';
  const asciiFallback = cleanName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/"/g, '_')
    .trim() || 'dokument';
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleanName)}`;
}

async function resolveSafeRegularManagedFile(attachmentsDir: string, storagePath: string): Promise<string | null> {
  if (!isValidManagedStoragePath(storagePath)) return null;
  const root = path.resolve(attachmentsDir);
  const fullPath = path.resolve(root, storagePath);
  if (!fullPath.startsWith(root + path.sep)) return null;

  try {
    const rootStat = await lstat(root);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return null;

    const segments = storagePath.split('/');
    let cursor = root;
    for (let i = 0; i < segments.length; i += 1) {
      cursor = path.join(cursor, segments[i]);
      const st = await lstat(cursor);
      if (st.isSymbolicLink()) return null;
      if (i < segments.length - 1) {
        if (!st.isDirectory()) return null;
      } else if (!st.isFile()) {
        return null;
      }
    }
    return fullPath;
  } catch {
    return null;
  }
}

interface CreateDocumentBody {
  customerId?: string;
  rentalId?: string | null;
  fileName?: string;
  file_name?: string;
  fileUrl?: string;
  file_url?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  documentType?: string;
  document_type?: string;
  description?: string;
  storage?: 'database' | 'filesystem';
}

interface UpdateDocumentBody {
  documentType?: string;
  description?: string;
  fileName?: string;
}

export default async function documentsRoutes(fastify: FastifyInstance): Promise<void> {
  // ---------------------------------------------------------------------------
  // GET /api/documents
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
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { customerId: string } }>(
    '/by-customer/:customerId',
    async (request, reply) => {
      try {
        const { customerId } = request.params;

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
  // GET /api/documents/:id/content – stažení/otevření dokumentu z DB nebo úložiště
  // ---------------------------------------------------------------------------
  fastify.get<{ Params: { id: string } }>('/:id/content', { exposeHeadRoute: false }, async (request, reply) => {
    try {
      const { id } = request.params;
      const [doc] = await db
        .select()
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      if (!doc) {
        return reply.status(404).send({ error: 'Dokument nebyl nalezen.' });
      }

      if (request.access && request.access.roleId !== 'admin') {
        const hasCustomerRead = request.access.permissions.includes('customers.read');
        const hasRentalRead = request.access.permissions.includes('rentals.read');
        if (!hasCustomerRead && !(doc.rentalId && hasRentalRead)) {
          return reply.status(403).send({ error: 'K tomuto dokumentu nemáte oprávnění.' });
        }
      }

      const classified = classifyDocumentUrl(doc.fileUrl);
      const ext = path.extname(doc.fileName || '').toLowerCase();
      const defaultMime = MIME_BY_EXT[ext] || 'application/octet-stream';

      if (classified.kind === 'embedded') {
        const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/s.exec(doc.fileUrl.trim());
        if (!match) {
          return reply.status(400).send({ error: 'Obsah dokumentu není platný.' });
        }
        const buffer = Buffer.from(match[2], 'base64');
        const mime = doc.mimeType || match[1] || defaultMime;
        return reply
          .type(mime)
          .header('Cache-Control', 'private, no-store')
          .header('Content-Length', buffer.length)
          .header('Content-Disposition', safeContentDisposition(doc.fileName))
          .send(Readable.from(buffer));
      }

      if (classified.kind === 'managed') {
        const fullPath = await resolveSafeRegularManagedFile(getAttachmentsDir(), classified.storagePath);
        if (!fullPath) {
          return reply.status(404).send({ error: 'Soubor dokumentu nebyl v úložišti nalezen.' });
        }
        const handle = await open(fullPath, 'r');
        let size: number;
        try {
          const info = await handle.stat();
          if (!info.isFile()) {
            await handle.close();
            return reply.status(404).send({ error: 'Soubor dokumentu nebyl v úložišti nalezen.' });
          }
          size = info.size;
        } catch (err) {
          await handle.close().catch(() => {});
          throw err;
        }
        const mime = doc.mimeType || defaultMime;
        return reply
          .type(mime)
          .header('Cache-Control', 'private, no-store')
          .header('Content-Length', size)
          .header('Content-Disposition', safeContentDisposition(doc.fileName))
          .send(handle.createReadStream());
      }

      if (classified.kind === 'external_url') {
        return reply.status(400).send({ error: 'Externí odkaz se otevírá přímo na původní adrese.' });
      }

      return reply.status(400).send({ error: 'Neplatný odkaz na soubor dokumentu.' });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Dokument se nepodařilo načíst.' });
    }
  });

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
  // ---------------------------------------------------------------------------
  fastify.post<{
    Body: CreateDocumentBody;
  }>('/', async (request, reply) => {
    try {
      const raw = request.body || {};

      const fileName =
        (raw.fileName && String(raw.fileName).trim() !== ''
          ? String(raw.fileName).trim()
          : null) ??
        (raw.file_name && String(raw.file_name).trim() !== ''
          ? String(raw.file_name).trim()
          : null);

      if (!fileName) {
        return reply.status(400).send({ error: 'Název souboru (fileName) je povinný.' });
      }

      const fileUrl =
        (raw.fileUrl && String(raw.fileUrl).trim() !== ''
          ? String(raw.fileUrl).trim()
          : null) ??
        (raw.file_url && String(raw.file_url).trim() !== ''
          ? String(raw.file_url).trim()
          : null);

      if (!fileUrl) {
        return reply.status(400).send({ error: 'Odkaz nebo obsah souboru (fileUrl) je povinný.' });
      }

      const fileError = documentValidationError({
        fileName,
        fileUrl,
        mimeType: raw.mimeType,
        fileSizeBytes: raw.fileSizeBytes,
      });
      if (fileError) return reply.code(400).send({ error: fileError });

      const classified = classifyDocumentUrl(fileUrl);
      if (classified.kind === 'invalid_managed') {
        return reply.code(400).send({ error: classified.reason });
      }

      if (raw.storage !== undefined && raw.storage !== 'database' && raw.storage !== 'filesystem') {
        return reply.code(400).send({ error: 'Neplatný typ úložiště dokumentu.' });
      }

      // --- Validace customerId ---
      const customerId =
        raw.customerId && String(raw.customerId).trim() !== ''
          ? String(raw.customerId).trim()
          : null;
      if (!customerId) {
        return reply.status(400).send({ error: 'customerId is required' });
      }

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

        if (rentalCheck[0].customerId !== customerId) {
          return reply.status(400).send({
            error: `Rental "${rentalId}" does not belong to customer "${customerId}"`,
          });
        }
      }

      const rawDocType = raw.documentType || raw.document_type;
      const documentType: DocumentType = VALID_DOCUMENT_TYPES.includes(rawDocType as DocumentType)
        ? (rawDocType as DocumentType)
        : 'other';

      const description =
        raw.description && String(raw.description).trim() !== ''
          ? String(raw.description).trim()
          : null;

      let persistedFileUrl = fileUrl;
      let fileSizeBytes =
        raw.fileSizeBytes != null && !isNaN(Number(raw.fileSizeBytes))
          ? Math.floor(Number(raw.fileSizeBytes))
          : null;
      let mimeType =
        raw.mimeType && String(raw.mimeType).trim() !== ''
          ? String(raw.mimeType).trim().slice(0, 100)
          : null;

      if (raw.storage === 'filesystem') {
        if (classified.kind !== 'embedded') {
          return reply.code(400).send({ error: 'Pro uložení mimo databázi předejte obsah souboru.' });
        }
        const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(fileUrl);
        if (!match) {
          return reply.code(400).send({ error: 'Nepodporovaný obsah dokumentu.' });
        }
        const contentBytes = Buffer.from(match[2], 'base64');
        if (contentBytes.length > MAX_DOCUMENT_BYTES) {
          return reply.code(400).send({ error: 'Soubor smí mít nejvýše 10 MB.' });
        }
        const detectedMime = mimeType || match[1];
        const nameExtMatch = /\.(pdf|jpe?g|png|gif|webp|avif)$/i.exec(fileName);
        const ext = nameExtMatch ? `.${nameExtMatch[1].toLowerCase()}` : (EXT_BY_MIME[detectedMime.toLowerCase()] ?? '.bin');
        const storagePath = `documents/${randomUUID()}${ext}`;
        const root = path.resolve(getAttachmentsDir());
        const targetPath = path.resolve(root, storagePath);
        if (!targetPath.startsWith(root + path.sep)) {
          return reply.code(400).send({ error: 'Neplatná cílová cesta dokumentu.' });
        }
        await mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
        const tmpPath = `${targetPath}.${randomBytes(4).toString('hex')}.tmp`;
        const handle = await open(tmpPath, 'wx', 0o600);
        try {
          await handle.writeFile(contentBytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(tmpPath, targetPath);
        registerAfterRollback(async () => {
          await rm(targetPath, { force: true });
        });
        persistedFileUrl = `/uploads/${storagePath}`;
        fileSizeBytes = contentBytes.length;
        mimeType = detectedMime.slice(0, 100);
      }

      const result = await db
        .insert(documents)
        .values({
          customerId,
          rentalId,
          fileName,
          fileUrl: persistedFileUrl,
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
  // ---------------------------------------------------------------------------
  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const { id } = request.params;
      const [existing] = await db
        .select()
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      if (!existing) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      const classified = classifyDocumentUrl(existing.fileUrl);
      if (classified.kind === 'managed') {
        await db.execute(sql`SELECT pg_advisory_xact_lock(${ATTACHMENTS_BACKUP_LOCK_KEY})`);
      }

      const result = await db
        .delete(documents)
        .where(eq(documents.id, id))
        .returning();

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      if (classified.kind === 'managed') {
        const [otherRef] = await db
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.fileUrl, existing.fileUrl), ne(documents.id, id)))
          .limit(1);
        if (!otherRef) {
          const attachmentsDir = getAttachmentsDir();
          const storagePath = classified.storagePath;
          registerAfterCommit(async () => {
            const safePath = await resolveSafeRegularManagedFile(attachmentsDir, storagePath);
            if (safePath) {
              await rm(safePath, { force: true });
            }
          });
        }
      }

      return reply.status(200).send({ success: true, deleted: result[0] });
    } catch (error) {
      request.log.error(error);
      return reply.status(500).send({ error: 'Failed to delete document' });
    }
  });
}
