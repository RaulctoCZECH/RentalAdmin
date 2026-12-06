import { verify as verifyPassword } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, resumeDatabasePool, rootDb, suspendDatabasePool } from '../db/index.js';
import { runMigrations } from '../db/runMigrations.js';
import { appSettings, users } from '../db/schema.js';
import { logAccess } from '../services/access.service.js';
import { allowAuthAttempt } from '../services/session.service.js';
import {
  applyStagedBackupRestoreOp,
  cleanupExpiredStagedBackupsOp,
  discardStagedBackupOp,
  normalizeBackupStateOp,
  runManualBackupOp,
  setLiveRestoreInProgress,
  stageUploadedBackupOp,
  verifyStagedBackupRestoreOp,
} from '../services/backupRuntime.service.js';
import { inferBackupKind, isValidBackupZipName } from '../shared/backupSchedule.js';

const text = (max: number) => z.string().trim().max(max);

const MAX_BACKUP_UPLOAD_BYTES = Math.max(
  1024 * 1024,
  Number(process.env.BACKUP_UPLOAD_MAX_BYTES) || 256 * 1024 * 1024,
);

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

const verifyRestoreSchema = z.object({
  uploadToken: z.string().trim().regex(/^[a-f0-9]{32}$/, 'Neplatný identifikátor načtené zálohy.'),
}).strict();

const restoreBackupSchema = z.object({
  uploadToken: z.string().trim().regex(/^[a-f0-9]{32}$/, 'Neplatný identifikátor načtené zálohy.'),
  password: z.string().min(1, 'Zadejte heslo správce pro potvrzení obnovy.').max(512),
}).strict();

const stagingTokenParamsSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{32}$/, 'Neplatný identifikátor načtené zálohy.'),
}).strict();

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

class UploadPayloadError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

function sanitizeOriginalFilename(rawHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep raw if not URL-encoded.
  }
  const clean = path.basename(decoded).replace(/[\r\n\0/\\]+/g, '_').trim();
  return clean ? clean.slice(0, 180) : null;
}

async function writeUploadStreamToTempFile(payload: unknown, tempPath: string, maxBytes: number): Promise<number> {
  if (Buffer.isBuffer(payload)) {
    if (payload.length === 0) {
      throw new UploadPayloadError('Vyberte prosím neprázdný ZIP archiv zálohy.', 400);
    }
    if (payload.length > maxBytes) {
      throw new UploadPayloadError('Nahraný archiv překračuje maximální povolenou velikost.', 413);
    }
    await writeFile(tempPath, payload, { mode: 0o600, flag: 'wx' });
    return payload.length;
  }

  if (!payload || typeof (payload as AsyncIterable<unknown>)[Symbol.asyncIterator] !== 'function') {
    throw new UploadPayloadError('Vyberte prosím platný ZIP archiv zálohy.', 400);
  }

  const out = createWriteStream(tempPath, { mode: 0o600, flags: 'wx' });
  let totalBytes = 0;
  try {
    for await (const chunk of payload as AsyncIterable<Uint8Array | string>) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        throw new UploadPayloadError('Nahraný archiv překračuje maximální povolenou velikost.', 413);
      }
      if (!out.write(buf)) {
        await new Promise<void>((resolve, reject) => {
          out.once('drain', resolve);
          out.once('error', reject);
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
  } catch (error) {
    out.destroy();
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }

  if (totalBytes === 0) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw new UploadPayloadError('Vyberte prosím neprázdný ZIP archiv zálohy.', 400);
  }
  return totalBytes;
}

function sanitizeOptionalToken(rawHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^[a-f0-9]{32}$/.test(trimmed) ? trimmed : null;
}

export default async function settingsRoutes(fastify: FastifyInstance): Promise<void> {
  const getDirectory = () => process.env.BACKUP_DIR || '/var/lib/rental/backups';
  const getAttachmentsDir = () => process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments';
  const readState = async (): Promise<unknown> => JSON.parse(await readFile(path.join(getDirectory(), 'backup-status.json'), 'utf8'));

  const stagingCleanupTimer = setInterval(() => {
    void cleanupExpiredStagedBackupsOp(getDirectory()).catch(() => {});
  }, 10 * 60_000);
  stagingCleanupTimer.unref();
  fastify.addHook('onClose', async () => {
    clearInterval(stagingCleanupTimer);
  });

  fastify.addContentTypeParser(
    ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
    (_request, payload, done) => {
      done(null, payload);
    },
  );

  fastify.get('/backup-status', async (request, reply) => {
    if (request.access?.roleId !== 'admin' && !request.access?.permissions.includes('backup.read')) {
      return reply.code(403).send({ error: 'K zobrazení stavu záloh nemáte oprávnění.' });
    }
    void cleanupExpiredStagedBackupsOp(getDirectory()).catch(() => {});
    reply.header('Cache-Control', 'no-store');
    try {
      const raw = await readState();
      return await normalizeBackupStateOp(raw);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return normalizeBackupStateOp(null);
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
      const status = await normalizeBackupStateOp(await readState());
      const requested = request.query.filename;
      let targetFilename: string | null = null;

      if (requested !== undefined && requested !== '') {
        if (!isValidBackupZipName(requested) || inferBackupKind(requested) === 'uploaded') {
          return reply.code(404).send({ error: 'Vybraná záloha není dostupná.' });
        }
        const inHistory = status.history.some((item) => item.filename === requested);
        if (!inHistory && status.filename !== requested) {
          return reply.code(404).send({ error: 'Vybraná záloha již není dostupná. Obnovte stránku.' });
        }
        targetFilename = requested;
      } else {
        targetFilename = status.filename ?? status.history[0]?.filename ?? null;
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

      const matchedEntry = status.history.find((item) => item.filename === targetFilename);
      const file = await open(targetPath, 'r');
      let size: number;
      try {
        const info = await file.stat();
        if (!info.isFile()) throw new Error('Backup is not a file.');
        size = info.size;
        await logAccess(
          db,
          request.user.userId,
          'BACKUP_DOWNLOAD',
          null,
          {
            filename: targetFilename,
            kind: matchedEntry?.kind ?? 'automatic',
            originalFilename: matchedEntry?.originalFilename ?? null,
          },
          {
            actorRole: request.access.roleId,
            actorName: request.access.actorName,
            actorRoleName: request.access.roleName,
          },
        );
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

  fastify.post('/backup-create', async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Ruční zálohu může vytvořit pouze Správce.' });
    }

    const actorMeta = {
      actorRole: request.access.roleId,
      actorName: request.access.actorName,
      actorRoleName: request.access.roleName,
    };

    try {
      const outcome = await runManualBackupOp({
        databaseUrl: process.env.DATABASE_URL,
        directory: getDirectory(),
        attachmentsDir: getAttachmentsDir(),
      });

      if (outcome.busy) {
        return reply.code(409).send({ error: outcome.error || 'Právě probíhá jiná operace se zálohou. Zkuste to za chvíli.' });
      }

      if (!outcome.ok || !outcome.backup) {
        const reason = outcome.error || 'Ruční zálohu se nepodařilo vytvořit.';
        await logAccess(
          rootDb,
          request.user.userId,
          'BACKUP_CREATE',
          null,
          { outcome: 'failed', kind: 'manual', reason },
          actorMeta,
        ).catch(() => {});
        return reply.code(422).send({
          error: /[áčďéěíňóřšťúůýž]/i.test(reason) ? reason : `Ruční zálohu se nepodařilo vytvořit: ${reason}`,
        });
      }

      await logAccess(
        rootDb,
        request.user.userId,
        'BACKUP_CREATE',
        null,
        {
          outcome: 'success',
          kind: 'manual',
          filename: outcome.backup.filename,
          size: outcome.backup.size,
          managedAttachments: outcome.backup.managedAttachments,
          embeddedAttachments: outcome.backup.embeddedAttachments,
          externalUrls: outcome.backup.externalUrls,
        },
        actorMeta,
      );

      return reply.code(201).send({
        backup: outcome.backup,
        status: outcome.state,
      });
    } catch (error) {
      request.log.error({ err: error }, 'Manual backup route failed');
      return reply.code(500).send({ error: 'Ruční zálohu se nepodařilo vytvořit.' });
    }
  });

  fastify.post('/backup-upload', { bodyLimit: MAX_BACKUP_UPLOAD_BYTES }, async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Načíst zálohu může pouze Správce.' });
    }

    const directory = getDirectory();
    const stagingDir = path.join(directory, '.verify-staging');
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    const tempZipPath = path.join(stagingDir, `upload-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}.tmp.zip`);
    const originalFilename = sanitizeOriginalFilename(request.headers['x-backup-filename']);
    const replaceToken = sanitizeOptionalToken(request.headers['x-replace-upload-token']);

    const actorMeta = {
      actorRole: request.access.roleId,
      actorName: request.access.actorName,
      actorRoleName: request.access.roleName,
    };

    try {
      await writeUploadStreamToTempFile(request.body, tempZipPath, MAX_BACKUP_UPLOAD_BYTES);

      const outcome = await stageUploadedBackupOp({
        databaseUrl: process.env.DATABASE_URL,
        directory,
        tempZipPath,
        originalFilename,
        ownerUserId: request.user.userId,
        replaceToken,
      });

      await logAccess(
        rootDb,
        request.user.userId,
        'BACKUP_UPLOAD',
        null,
        {
          originalFilename: outcome.filename,
          createdAt: outcome.createdAt,
          issuesCount: outcome.issues.length,
          temporary: true,
        },
        actorMeta,
      );

      return reply.code(200).send({
        uploadToken: outcome.uploadToken,
        expiresAt: outcome.expiresAt,
        filename: outcome.filename,
        createdAt: outcome.createdAt,
        issues: outcome.issues,
      });
    } catch (error) {
      if (error instanceof UploadPayloadError) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      if (error && typeof error === 'object' && (error as { name?: string }).name === 'BackupValidationError') {
        return reply.code(400).send({ error: (error as Error).message });
      }
      if (error && typeof error === 'object' && (error as { statusCode?: number }).statusCode === 413) {
        return reply.code(413).send({ error: 'Nahraný archiv překračuje maximální povolenou velikost.' });
      }
      request.log.error({ err: error }, 'Backup upload staging failed');
      return reply.code(400).send({ error: 'Vybraný ZIP soubor se nepodařilo zkontrolovat.' });
    } finally {
      await rm(tempZipPath, { force: true }).catch(() => {});
    }
  });

  fastify.delete<{ Params: { token: string } }>('/backup-upload/:token', async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Odstranit dočasnou zálohu může pouze Správce.' });
    }
    const parsed = stagingTokenParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Neplatný identifikátor načtené zálohy.' });
    }
    const result = await discardStagedBackupOp({
      directory: getDirectory(),
      uploadToken: parsed.data.token,
      ownerUserId: request.user.userId,
    });
    if (result.forbidden) {
      return reply.code(403).send({ error: 'K odebrání tohoto načteného archivu nemáte oprávnění.' });
    }
    return reply.code(200).send({ discarded: result.discarded });
  });

  fastify.post('/backup-verify-restore', async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Ověřit obnovu zálohy může pouze Správce.' });
    }

    const parsed = verifyRestoreSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Načtěte prosím platný ZIP archiv zálohy.' });
    }

    const actorMeta = {
      actorRole: request.access.roleId,
      actorName: request.access.actorName,
      actorRoleName: request.access.roleName,
    };

    try {
      const outcome = await verifyStagedBackupRestoreOp({
        databaseUrl: process.env.DATABASE_URL,
        verifyDatabaseUrl: process.env.BACKUP_VERIFY_DATABASE_URL || process.env.DATABASE_URL,
        directory: getDirectory(),
        uploadToken: parsed.data.uploadToken,
        ownerUserId: request.user.userId,
      });

      if (outcome.busy) {
        return reply.code(409).send({ error: outcome.error || 'Právě probíhá jiná operace se zálohou. Zkuste to za chvíli.' });
      }
      if (outcome.forbidden) {
        return reply.code(403).send({ error: outcome.error || 'K ověření tohoto archivu nemáte oprávnění.' });
      }
      if (outcome.expired || outcome.notFound) {
        return reply.code(outcome.expired ? 410 : 404).send({
          error: outcome.error || 'Platnost načteného archivu vypršela. Načtěte ZIP soubor znovu.',
        });
      }

      if (!outcome.ok) {
        const reason = outcome.error || 'Zkušební obnova zálohy selhala.';
        await logAccess(
          rootDb,
          request.user.userId,
          'BACKUP_RESTORE_VERIFY',
          null,
          {
            originalFilename: outcome.filename ?? null,
            outcome: 'failed',
            reason,
            temporary: true,
          },
          actorMeta,
        ).catch(() => {});
        return reply.code(422).send({
          error: /[áčďéěíňóřšťúůýž]/i.test(reason) ? reason : `Zkušební obnova zálohy selhala: ${reason}`,
        });
      }

      await logAccess(
        rootDb,
        request.user.userId,
        'BACKUP_RESTORE_VERIFY',
        null,
        {
          originalFilename: outcome.filename ?? null,
          outcome: 'success',
          temporary: true,
        },
        actorMeta,
      );

      return reply.code(200).send({
        verified: true,
        filename: outcome.filename,
        createdAt: outcome.createdAt ?? null,
        verifiedAt: outcome.verifiedAt,
        message: outcome.message ?? 'Zkušební obnova dokončena',
      });
    } catch (error) {
      request.log.error({ err: error }, 'Backup verify-restore route failed');
      return reply.code(500).send({ error: 'Zkušební obnovu zálohy se nepodařilo dokončit.' });
    }
  });

  fastify.post('/backup-restore', async (request, reply) => {
    if (request.access?.roleId !== 'admin') {
      return reply.code(403).send({ error: 'Obnovit data ze zálohy může pouze Správce.' });
    }

    const parsed = restoreBackupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Zkontrolujte zadané údaje.' });
    }

    if (!(await allowAuthAttempt(`backup-restore:${request.user.userId}`, 10, 600))) {
      return reply.code(429).send({ error: 'Příliš mnoho neúspěšných pokusů o potvrzení hesla. Zkuste to za chvíli.' });
    }

    const [adminUser] = await rootDb.select().from(users).where(eq(users.id, request.user.userId)).limit(1);
    const passwordValid = Boolean(
      adminUser
      && adminUser.disabledAt === null
      && adminUser.role === 'admin'
      && adminUser.passwordHash.startsWith('$argon2')
      && await verifyPassword(adminUser.passwordHash, parsed.data.password).catch(() => false),
    );
    if (!passwordValid) {
      return reply.code(400).send({ code: 'INVALID_PASSWORD', error: 'Nesprávné heslo správce.' });
    }

    const actorMeta = {
      actorRole: request.access.roleId,
      actorName: request.access.actorName,
      actorRoleName: request.access.roleName,
    };

    try {
      const outcome = await applyStagedBackupRestoreOp({
        databaseUrl: process.env.DATABASE_URL,
        directory: getDirectory(),
        attachmentsDir: getAttachmentsDir(),
        uploadToken: parsed.data.uploadToken,
        ownerUserId: request.user.userId,
        validateStagedDatabase: runMigrations,
        onBeforeDbSwap: async () => {
          setLiveRestoreInProgress(true);
          await suspendDatabasePool();
        },
        onAfterDbSwap: async () => {
          resumeDatabasePool();
          setLiveRestoreInProgress(false);
        },
      });

      if (outcome.busy) {
        return reply.code(409).send({ error: outcome.error || 'Právě probíhá jiná operace se zálohou. Zkuste to za chvíli.' });
      }
      if (outcome.forbidden) {
        return reply.code(403).send({ error: outcome.error || 'K obnově tohoto archivu nemáte oprávnění.' });
      }
      if (outcome.expired || outcome.notFound) {
        return reply.code(outcome.expired ? 410 : 404).send({
          error: outcome.error || 'Platnost načteného archivu vypršela. Načtěte ZIP soubor znovu.',
        });
      }

      if (!outcome.ok) {
        const reason = outcome.error || 'Obnovu dat ze zálohy se nepodařilo dokončit.';
        await logAccess(
          rootDb,
          request.user.userId,
          'BACKUP_RESTORE',
          null,
          {
            originalFilename: outcome.filename ?? null,
            outcome: 'failed',
            reason,
          },
          actorMeta,
        ).catch(() => {});
        return reply.code(422).send({
          error: /[áčďéěíňóřšťúůýž]/i.test(reason) ? reason : `Obnovu dat ze zálohy se nepodařilo dokončit: ${reason}`,
        });
      }

      await logAccess(
        rootDb,
        request.user.userId,
        'BACKUP_RESTORE',
        null,
        {
          originalFilename: outcome.filename ?? null,
          createdAt: outcome.createdAt ?? null,
          safetyBackupFilename: outcome.safetyBackupFilename ?? null,
          restoredAttachmentsCount: outcome.restored?.restoredAttachmentsCount ?? 0,
          outcome: 'success',
        },
        actorMeta,
      ).catch(() => {});

      reply.clearCookie('sessionId', {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
      });

      return reply.code(200).send({
        restored: true,
        requiresRelogin: true,
        filename: outcome.filename,
        createdAt: outcome.createdAt ?? null,
        restoredAt: outcome.restoredAt,
        safetyBackupFilename: outcome.safetyBackupFilename ?? null,
        counts: outcome.restored
          ? {
              customers: outcome.restored.customers,
              payments: outcome.restored.payments,
              schedules: outcome.restored.schedules,
              documents: outcome.restored.documents,
            }
          : null,
      });
    } catch (error) {
      setLiveRestoreInProgress(false);
      request.log.error({ err: error }, 'Backup restore route failed');
      return reply.code(500).send({ error: 'Obnovu dat ze zálohy se nepodařilo dokončit.' });
    }
  });

  // GET /api/settings/operational – provozní pravidla pro přihlášené uživatele bez údajů organizace
  fastify.get('/operational', async () => {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    return {
      defaultDueDays: row?.defaultDueDays ?? 15,
      autoPairByName: row?.autoPairByName ?? true,
    };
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
    const [existing] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    if (existing) {
      const entries = Object.entries(parsed.data) as Array<[keyof typeof parsed.data, unknown]>;
      const isNoOp = entries.every(([key, value]) => (existing as Record<string, unknown>)[key] === value);
      if (isNoOp) {
        return present(existing);
      }
    }
    const values = { ...parsed.data, updatedAt: new Date() };
    await db.insert(appSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: appSettings.id, set: values });
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    return present(row);
  });
}
