import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { appSettings } from '../db/schema.js';
import { logAccess } from '../services/access.service.js';
import { isValidBackupZipName, nextScheduledBackupAt, RETAIN_WEEKLY_ZIPS } from '../shared/backupSchedule.js';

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

interface RawBackupState {
  createdAt?: unknown;
  slotKey?: unknown;
  verifiedAt?: unknown;
  verifiedBackupAt?: unknown;
  verifiedBackupFilename?: unknown;
  integrityVerifiedAt?: unknown;
  restoreVerifiedAt?: unknown;
  remoteVerifiedAt?: unknown;
  size?: unknown;
  sha256?: unknown;
  filename?: unknown;
  failure?: unknown;
  lastAttempt?: unknown;
  externalAttachments?: unknown;
  managedAttachments?: unknown;
  embeddedAttachments?: unknown;
  externalUrls?: unknown;
  history?: unknown;
}

const VALID_STAGES = new Set(['create', 'attachments', 'zip', 'integrity', 'restore', 'remote', 'cleanup']);

function validIsoDate(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function validCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function formatBackupStatus(state: RawBackupState | null) {
  const src = state ?? {};
  const createdAt = validIsoDate(src.createdAt);
  const verifiedAt = validIsoDate(src.verifiedAt);
  const verifiedBackupAt = validIsoDate(src.verifiedBackupAt);
  const integrityVerifiedAt = validIsoDate(src.integrityVerifiedAt);
  const hasExplicitRestore = Object.hasOwn(src, 'restoreVerifiedAt');
  const restoreVerifiedAt = hasExplicitRestore
    ? validIsoDate(src.restoreVerifiedAt)
    : (verifiedAt && verifiedBackupAt === createdAt ? verifiedAt : null);
  const remoteVerifiedAt = validIsoDate(src.remoteVerifiedAt);
  const filename = isValidBackupZipName(src.filename) ? src.filename : null;
  const verifiedBackupFilename = isValidBackupZipName(src.verifiedBackupFilename)
    ? src.verifiedBackupFilename
    : (!hasExplicitRestore && verifiedBackupAt && verifiedBackupAt === createdAt ? filename : null);
  const size = typeof src.size === 'number' && Number.isSafeInteger(src.size) && src.size > 0 ? src.size : null;
  const failure = typeof src.failure === 'string' && VALID_STAGES.has(src.failure) ? src.failure : null;

  const rawHistory = Array.isArray(src.history) ? src.history : [];
  const history = rawHistory
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .filter((item) => isValidBackupZipName(item.filename) && validIsoDate(item.createdAt) && typeof item.size === 'number' && Number.isSafeInteger(item.size) && item.size > 0)
    .slice(0, RETAIN_WEEKLY_ZIPS)
    .map((item) => ({
      filename: item.filename as string,
      slotKey: typeof item.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.slotKey) ? item.slotKey : null,
      createdAt: item.createdAt as string,
      size: item.size as number,
      sha256: typeof item.sha256 === 'string' ? item.sha256 : null,
      integrityVerifiedAt: validIsoDate(item.integrityVerifiedAt),
      restoreVerifiedAt: validIsoDate(item.restoreVerifiedAt),
      managedAttachments: validCount(item.managedAttachments),
      embeddedAttachments: validCount(item.embeddedAttachments),
      externalUrls: validCount(item.externalUrls),
    }));

  if (history.length === 0 && filename && createdAt && size) {
    history.push({
      filename,
      slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey) ? src.slotKey : null,
      createdAt,
      size,
      sha256: typeof src.sha256 === 'string' ? src.sha256 : null,
      integrityVerifiedAt: integrityVerifiedAt ?? (verifiedBackupAt === createdAt ? verifiedAt : null),
      restoreVerifiedAt,
      managedAttachments: validCount(src.managedAttachments),
      embeddedAttachments: validCount(src.embeddedAttachments),
      externalUrls: validCount(src.externalUrls),
    });
  }

  const verifiedBackupRetained = Boolean(
    verifiedBackupFilename && history.some((item) => item.filename === verifiedBackupFilename),
  );

  const rawAttempt = src.lastAttempt && typeof src.lastAttempt === 'object' ? (src.lastAttempt as Record<string, unknown>) : null;
  const lastAttempt = rawAttempt && validIsoDate(rawAttempt.at) && (rawAttempt.status === 'success' || rawAttempt.status === 'failed')
    ? {
        at: rawAttempt.at as string,
        status: rawAttempt.status as 'success' | 'failed',
        stage: typeof rawAttempt.stage === 'string' && VALID_STAGES.has(rawAttempt.stage) ? rawAttempt.stage : null,
        message: typeof rawAttempt.message === 'string' ? rawAttempt.message : null,
        missingAttachments: Array.isArray(rawAttempt.missingAttachments)
          ? rawAttempt.missingAttachments.filter((entry): entry is string => typeof entry === 'string')
          : [],
      }
    : (createdAt || failure)
      ? {
          at: (createdAt ?? new Date().toISOString()),
          status: (failure ? 'failed' : 'success') as 'success' | 'failed',
          stage: failure,
          message: null,
          missingAttachments: [],
        }
      : null;

  return {
    createdAt,
    slotKey: typeof src.slotKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.slotKey) ? src.slotKey : null,
    verifiedAt,
    verifiedBackupAt,
    verifiedBackupFilename,
    verifiedBackupRetained,
    integrityVerifiedAt,
    restoreVerifiedAt,
    remoteVerifiedAt,
    nextScheduledAt: nextScheduledBackupAt(),
    size,
    sha256: typeof src.sha256 === 'string' ? src.sha256 : null,
    filename,
    failure,
    lastAttempt,
    externalAttachments: validCount(src.externalAttachments),
    managedAttachments: validCount(src.managedAttachments),
    embeddedAttachments: validCount(src.embeddedAttachments),
    externalUrls: validCount(src.externalUrls),
    history,
  };
}

export default async function settingsRoutes(fastify: FastifyInstance): Promise<void> {
  const getDirectory = () => process.env.BACKUP_DIR || '/var/lib/rental/backups';
  const readState = async (): Promise<RawBackupState> => JSON.parse(await readFile(path.join(getDirectory(), 'backup-status.json'), 'utf8'));

  fastify.get('/backup-status', async (request, reply) => {
    if (request.access?.roleId !== 'admin' && !request.access?.permissions.includes('backup.read')) {
      return reply.code(403).send({ error: 'K zobrazení stavu záloh nemáte oprávnění.' });
    }
    reply.header('Cache-Control', 'no-store');
    try {
      const state = await readState();
      return formatBackupStatus(state);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return formatBackupStatus(null);
      }
      return reply.code(503).send({ error: 'Stav záloh se nepodařilo načíst.' });
    }
  });

  fastify.get<{ Querystring: { filename?: string } }>('/backup-download', { exposeHeadRoute: false }, async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Zálohu může stáhnout pouze Správce.' });
    }
    try {
      const directory = getDirectory();
      const status = formatBackupStatus(await readState());
      const requested = request.query.filename;
      let targetFilename: string | null = null;

      if (requested !== undefined && requested !== '') {
        if (!isValidBackupZipName(requested)) {
          return reply.code(404).send({ error: 'Neplatný název zálohy.' });
        }
        const inHistory = status.history.some((item) => item.filename === requested);
        if (!inHistory && status.filename !== requested) {
          return reply.code(404).send({ error: 'Vybraná záloha již není dostupná. Obnovte stránku.' });
        }
        targetFilename = requested;
      } else {
        targetFilename = status.filename;
      }

      if (!targetFilename) {
        return reply.code(404).send({ error: 'Zatím není dostupná ověřená záloha.' });
      }

      const root = path.resolve(directory);
      const targetPath = path.resolve(root, targetFilename);
      if (!targetPath.startsWith(root + path.sep)) {
        return reply.code(404).send({ error: 'Soubor není dostupný.' });
      }

      const fileStat = await stat(targetPath);
      if (!fileStat.isFile()) {
        return reply.code(404).send({ error: 'Soubor není dostupný.' });
      }

      const file = await open(targetPath, 'r');
      let size: number;
      try {
        const info = await file.stat();
        if (!info.isFile()) throw new Error('Backup is not a file.');
        size = info.size;
        await logAccess(db, request.user.userId, 'BACKUP_DOWNLOAD', null, { filename: targetFilename });
      } catch (error) {
        await file.close();
        throw error;
      }
      return reply.type('application/zip')
        .header('Cache-Control', 'private, no-store')
        .header('Content-Length', size)
        .header('Content-Disposition', `attachment; filename="${targetFilename}"`)
        .send(file.createReadStream());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.code(404).send({ error: 'Soubor není dostupný.' });
      }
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
