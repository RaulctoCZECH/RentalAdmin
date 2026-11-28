import { logAccess } from '../services/access.service.js';
import { open, readFile } from 'node:fs/promises';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { appSettings } from '../db/schema.js';

const text = (max: number) => z.string().trim().max(max);

/** Nastavení smí měnit jen vyjmenovaná pole; neznámá pole se zamítnou. */
const settingsSchema = z.object({
  companyName: text(255),
  ico: text(20),
  dic: text(20),
  address: text(500),
  contactEmail: text(254).refine(value => value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Zadejte platnou e-mailovou adresu.'),
  contactPhone: text(40),
  bankAccount: text(40),
  bankCode: text(10),
  receiptPrefix: text(30),
  defaultDueDays: z.number().int().min(1).max(28),
  overdueGraceDays: z.number().int().min(0).max(365),
  autoPairByName: z.boolean(),
  allowPartialPayments: z.boolean(),
}).partial().strict();

function present(row: typeof appSettings.$inferSelect | undefined) {
  if (!row) return {};
  return {
    companyName: row.companyName ?? undefined,
    ico: row.ico ?? undefined,
    dic: row.dic ?? undefined,
    address: row.address ?? undefined,
    contactEmail: row.contactEmail ?? undefined,
    contactPhone: row.contactPhone ?? undefined,
    bankAccount: row.bankAccount ?? undefined,
    bankCode: row.bankCode ?? undefined,
    receiptPrefix: row.receiptPrefix ?? undefined,
    defaultDueDays: row.defaultDueDays ?? undefined,
    overdueGraceDays: row.overdueGraceDays ?? undefined,
    autoPairByName: row.autoPairByName ?? undefined,
    allowPartialPayments: row.allowPartialPayments ?? undefined,
  };
}

export default async function settingsRoutes(fastify: FastifyInstance): Promise<void> {
  const directory = process.env.BACKUP_DIR || '/var/lib/rental/backups';
  const readState = async () => JSON.parse(await readFile(path.join(directory, 'backup-status.json'), 'utf8'));
  const backupFilename = (value: unknown) => typeof value === 'string' &&
    /^rental-[0-9TZA-Fa-f-]+\.zip$/.test(value) ? value : null;
  fastify.get('/backup-status', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const state = await readState();
      const date = (field: string) => typeof state[field] === 'string' && Number.isFinite(Date.parse(state[field])) ? state[field] as string : null;
      return {
        createdAt: date('createdAt'), verifiedAt: date('verifiedAt'), verifiedBackupAt: date('verifiedBackupAt'),
        size: Number.isSafeInteger(state.size) && state.size > 0 ? state.size as number : null,
        remoteVerifiedAt: date('remoteVerifiedAt'),
        filename: backupFilename(state.filename),
        failure: ['create', 'restore', 'remote', 'cleanup'].includes(state.failure) ? state.failure as string : null,
        externalAttachments: Number.isSafeInteger(state.externalAttachments) ? state.externalAttachments as number : null,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return reply.code(503).send({ error: 'Stav záloh se nepodařilo načíst.' });
    }
  });

  fastify.get<{ Querystring: { filename?: string } }>('/backup-download', { exposeHeadRoute: false }, async (request, reply) => {
    if (request.access?.roleId !== 'admin') return reply.code(403).send({ error: 'Zálohu může stáhnout pouze Správce.' });
    try {
      const filename = backupFilename((await readState()).filename);
      if (!filename) return reply.code(404).send({ error: 'Zatím není dostupná ověřená záloha.' });
      if (request.query.filename !== filename) return reply.code(404).send({ error: 'Záloha se mezitím změnila. Obnovte stránku.' });
      const file = await open(path.join(directory, filename), 'r');
      let size: number;
      try {
        const info = await file.stat();
        if (!info.isFile()) throw new Error('Backup is not a file.');
        size = info.size;
        await logAccess(db, request.user.userId, 'BACKUP_DOWNLOAD', null, { filename });
      } catch (error) {
        await file.close();
        throw error;
      }
      return reply.type('application/zip')
        .header('Cache-Control', 'private, no-store')
        .header('Content-Length', size)
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(file.createReadStream());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reply.code(404).send({ error: 'Soubor není dostupný.' });
      return reply.code(503).send({ error: 'Zálohu se nepodařilo načíst.' });
    }
  });

  // GET /api/settings – uložené údaje společnosti a pravidla (prázdný objekt, pokud nic uloženo není)
  fastify.get('/', async () => {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    return present(row);
  });

  // PUT /api/settings – částečná aktualizace (upsert řádku s id = 1)
  fastify.put('/', async (request, reply) => {
    const parsed = settingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Zkontrolujte zadané údaje.' });
    }
    const values = { ...parsed.data, updatedAt: new Date() };
    await db.insert(appSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: appSettings.id, set: values });
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    return present(row);
  });
}
