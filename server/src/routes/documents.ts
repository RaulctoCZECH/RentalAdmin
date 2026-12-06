import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { and, eq, ne, sql } from 'drizzle-orm';
import { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { registerAfterCommit, registerAfterRollback } from '../db/context.js';
import { customers, documents, rentals } from '../db/schema.js';
import { validateDocumentUpload } from '../services/documentUpload.service.js';
import { PaymentError } from '../services/payment.service.js';
import { documentReadScope, presentDocument } from '../services/accessPresentation.service.js';
import { hasPermission } from '../services/access.service.js';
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
      if ([customerId, documentType].some(value => value !== undefined && typeof value !== 'string')) {
        return reply.code(400).send({ error: 'Neplatný filtr dokumentů.' });
      }
      const conditions = [documentReadScope(request.access)];

      if (customerId && !hasPermission(request.access, 'customers.read')) return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
      if (customerId && customerId.trim() !== '') {
        conditions.push(eq(documents.customerId, customerId.trim()));
      }
      if (rentalId && !hasPermission(request.access, 'rentals.read')) return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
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

      const result = await db.select().from(documents).where(and(...conditions));
      return result.map(doc => presentDocument(doc, request.access));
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
          .where(and(eq(documents.customerId, customerId), documentReadScope(request.access)));

        return result.map(doc => presentDocument(doc, request.access));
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
          .where(and(eq(documents.rentalId, rentalId), documentReadScope(request.access)));

        return result.map(doc => presentDocument(doc, request.access));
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
        .where(and(eq(documents.id, id), documentReadScope(request.access)))
        .limit(1);

      if (!doc) {
        return reply.status(404).send({ error: 'Dokument nebyl nalezen.' });
      }

      const classified = classifyDocumentUrl(doc.fileUrl);
      const ext = path.extname(doc.fileName || '').toLowerCase();
      const defaultMime = MIME_BY_EXT[ext] || 'application/octet-stream';

      if (classified.kind === 'embedded') {
        const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/i.exec(doc.fileUrl.trim());
        if (!match) {
          return reply.status(400).send({ error: 'Obsah dokumentu není platný.' });
        }
        const buffer = Buffer.from(match[2], 'base64');
        const mime = MIME_BY_EXT[ext] === match[1].toLowerCase() ? MIME_BY_EXT[ext] : 'application/octet-stream';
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
        const mime = !doc.mimeType || doc.mimeType.toLowerCase() === defaultMime ? defaultMime : 'application/octet-stream';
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
        .where(and(eq(documents.id, id), documentReadScope(request.access)))
        .limit(1);

      if (result.length === 0) {
        return reply.status(404).send({ error: 'Document not found' });
      }
      return presentDocument(result[0], request.access);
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

      const upload = validateDocumentUpload({
        fileName, fileUrl, mimeType: raw.mimeType, fileSizeBytes: raw.fileSizeBytes,
      });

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
        .select({ id: customers.id, isArchived: customers.isArchived })
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);

      if (custCheck.length === 0) {
        return reply.status(400).send({ error: 'Zákazník nebyl nalezen.' });
      }
      if (custCheck[0].isArchived) {
        return reply.code(409).send({ error: 'Archivovanému zákazníkovi nelze přidat dokument.' });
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

      const rawDocType = raw.documentType ?? raw.document_type;
      let documentType: DocumentType = 'other';
      if (rawDocType !== undefined && String(rawDocType).trim() !== '') {
        const trimmedType = String(rawDocType).trim();
        if (!VALID_DOCUMENT_TYPES.includes(trimmedType as DocumentType)) {
          return reply.status(400).send({ error: 'Neplatný typ dokumentu.' });
        }
        documentType = trimmedType as DocumentType;
      }

      if (raw.description !== undefined && raw.description !== null && typeof raw.description !== 'string') {
        return reply.status(400).send({ error: 'Neplatný popis dokumentu.' });
      }
      const trimmedDescription = typeof raw.description === 'string' ? raw.description.trim() : '';
      if (trimmedDescription.length > 2000) {
        return reply.status(400).send({ error: 'Popis dokumentu může mít nejvýše 2000 znaků.' });
      }
      const description = trimmedDescription !== '' ? trimmedDescription : null;

      let persistedFileUrl = fileUrl;

      if (raw.storage === 'filesystem') {
        if (!upload.bytes) {
          return reply.code(400).send({ error: 'Pro uložení mimo databázi předejte obsah souboru.' });
        }
        await db.execute(sql`SELECT pg_advisory_xact_lock(${ATTACHMENTS_BACKUP_LOCK_KEY})`);
        const contentBytes = upload.bytes;
        const ext = upload.extension;
        const storagePath = `documents/${randomUUID()}${ext}`;
        const root = path.resolve(getAttachmentsDir());
        const targetPath = path.resolve(root, storagePath);
        if (!targetPath.startsWith(root + path.sep)) {
          return reply.code(400).send({ error: 'Neplatná cílová cesta dokumentu.' });
        }
        await mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
        for (const dir of [root, path.dirname(targetPath)]) {
          if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid attachment directory');
        }
        const tmpPath = `${targetPath}.${randomBytes(4).toString('hex')}.tmp`;
        const handle = await open(tmpPath, 'wx', 0o600);
        registerAfterRollback(() => rm(tmpPath, { force: true }));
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
      }

      const result = await db
        .insert(documents)
        .values({
          customerId,
          rentalId,
          fileName,
          fileUrl: persistedFileUrl,
          fileSizeBytes: upload.fileSizeBytes,
          mimeType: upload.mimeType,
          documentType,
          description,
        })
        .returning();

      return reply.status(201).send(result[0]);
    } catch (error: unknown) {
      if (error instanceof PaymentError) return reply.code(error.statusCode).send({ error: error.message });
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

      const [existing] = await db
        .select()
        .from(documents)
        .where(eq(documents.id, id))
        .limit(1);

      if (!existing) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      const [ownerCustomer] = await db
        .select({ isArchived: customers.isArchived })
        .from(customers)
        .where(eq(customers.id, existing.customerId))
        .limit(1);
      if (ownerCustomer?.isArchived) {
        return reply.status(409).send({ error: 'Dokument archivovaného zákazníka nelze upravovat.' });
      }

      const updates: Partial<typeof documents.$inferInsert> = {};

      if (raw.documentType !== undefined) {
        if (typeof raw.documentType !== 'string' || !VALID_DOCUMENT_TYPES.includes(raw.documentType as DocumentType)) {
          return reply.status(400).send({ error: 'Neplatný typ dokumentu.' });
        }
        updates.documentType = raw.documentType as DocumentType;
      }
      if (raw.description !== undefined) {
        if (raw.description !== null && typeof raw.description !== 'string') {
          return reply.status(400).send({ error: 'Neplatný popis dokumentu.' });
        }
        const trimmedDesc = typeof raw.description === 'string' ? raw.description.trim() : '';
        if (trimmedDesc.length > 2000) {
          return reply.status(400).send({ error: 'Popis dokumentu může mít nejvýše 2000 znaků.' });
        }
        updates.description = trimmedDesc !== '' ? trimmedDesc : null;
      }
      if (raw.fileName !== undefined) {
        if (typeof raw.fileName !== 'string') {
          return reply.status(400).send({ error: 'Neplatný název souboru.' });
        }
        const trimmedName = raw.fileName.trim();
        if (!trimmedName || trimmedName.length > 255 || /[\x00-\x1f\x7f]/.test(trimmedName)) {
          return reply.status(400).send({ error: 'Neplatný název souboru.' });
        }
        const nextExt = path.extname(trimmedName).toLowerCase();
        const nextMime = MIME_BY_EXT[nextExt];
        if (!nextMime) {
          return reply.status(400).send({ error: 'Povoleny jsou PDF a obrázky (JPG, PNG, GIF, WebP, AVIF).' });
        }
        if (existing.mimeType && nextMime !== existing.mimeType.toLowerCase()) {
          return reply.status(400).send({ error: 'Přípona názvu souboru musí odpovídat uloženému typu dokumentu.' });
        }
        updates.fileName = trimmedName;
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

      return presentDocument(result[0], request.access);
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

      const [ownerCustomer] = await db
        .select({ isArchived: customers.isArchived })
        .from(customers)
        .where(eq(customers.id, existing.customerId))
        .limit(1);
      if (ownerCustomer?.isArchived) {
        return reply.status(409).send({ error: 'Dokument archivovaného zákazníka nelze smazat.' });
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
