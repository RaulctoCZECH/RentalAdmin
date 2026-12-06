import { allowsRequest, getSessionAccess } from '../services/access.service.js';
import { dateOnlySchema, moneySchema, sourceMoneySchema } from '../shared/contracts.js';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { rootDb } from '../db/index.js';
import { transactionContext, transactionLifecycle, type TransactionLifecycleHooks } from '../db/context.js';

class RejectedResponse {
  constructor(readonly payload: unknown) {}
}
const messages: Record<number, string> = {
  400: 'Zkontrolujte zadané údaje.', 401: 'Přihlaste se prosím znovu.',
  403: 'K této operaci nemáte oprávnění.', 404: 'Požadovaný záznam nebyl nalezen.',
  405: 'Tento způsob operace není povolen.', 408: 'Požadavek vypršel. Zkuste to znovu.',
  409: 'Záznam se mezitím změnil nebo je již zpracován.',
  410: 'Požadovaný odkaz nebo akce již není k dispozici.',
  413: 'Nahraný soubor je příliš veliký.', 415: 'Nepodporovaný formát dat požadavku.',
  422: 'Požadavek se nepodařilo zpracovat.', 429: 'Příliš mnoho pokusů. Zkuste to později.',
  500: 'Operaci se nepodařilo dokončit. Zkuste to prosím znovu.',
  503: 'Služba je dočasně nedostupná. Zkuste to za okamžik.',
};
const MAX_IDEMPOTENCY_RESPONSE_BYTES = 1 * 1024 * 1024;
const VALIDATE_MAX_DEPTH = 20;
const nonTransactionalBackupRoutes = new Set([
  '/api/settings/backup-create',
  '/api/settings/backup-upload',
  '/api/settings/backup-upload/:token',
  '/api/settings/backup-verify-restore',
  '/api/settings/backup-restore',
  '/api/settings/backup-delivery',
  '/api/settings/backup-delivery/google-drive/auth-url',
  '/api/settings/backup-delivery/google-drive/exchange',
  '/api/settings/backup-delivery/google-drive/test',
  '/api/settings/backup-delivery/google-drive/sync',
  '/api/settings/backup-delivery/google-drive/disconnect',
  '/api/settings/backup-delivery/webhook/test',
]);
const credentialDeliveryRoutes = new Set([
  '/api/access/accounts',
  '/api/access/accounts/:id/reset-password',
  '/api/access/accounts/:id/activate',
]);

export function registerApi(app: FastifyInstance, jwtSecret: string) {
  const responseKey = createHash('sha256').update('rental-idempotency-v1\0').update(jwtSecret).digest();
  app.addHook('preSerialization', async (request, reply, payload) => {
    if (!request.url.startsWith('/api/')) return payload;
    if (Buffer.isBuffer(payload) || (payload && typeof (payload as { pipe?: unknown }).pipe === 'function')) {
      return payload;
    }
    if (reply.statusCode < 400) return { success: true, data: payload ?? null, error: null };
    const body = payload as { error?: unknown; code?: string; fieldErrors?: Record<string, string> } | null;
    const detail = typeof body?.error === 'string' ? body.error : '';
    // Internal errors never expose SQL or implementation details.
    const exposeDetail = (reply.statusCode < 500 || reply.statusCode === 503) && /[áčďéěíňóřšťúůýž]/i.test(detail);
    const message = exposeDetail ? detail : messages[reply.statusCode] ?? messages[500];
    return { success: false, data: null, error: { code: body?.code ?? `HTTP_${reply.statusCode}`, message }, ...(body?.fieldErrors ? { fieldErrors: body.fieldErrors } : {}) };
  });

  app.addHook('onRoute', options => {
    const methods = Array.isArray(options.method) ? options.method : [options.method];
    if (!methods.some(method => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method))) return;
    if (!options.url.startsWith('/api/') || options.url.startsWith('/api/auth/')) return;
    if (options.url === '/api/bank/parse') return;
    const handler = options.handler;
    options.handler = async function(request, reply) {
      const key = request.headers['idempotency-key'];
      if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
        return reply.code(400).send({ code: 'IDEMPOTENCY_KEY_REQUIRED', error: 'Chybí platný klíč požadavku. Obnovte stránku a zkuste to znovu.' });
      }
      if (nonTransactionalBackupRoutes.has(options.url)) {
        const access = await getSessionAccess(request.user.userId, request.user.sid, rootDb);
        if (!access) {
          return reply.code(401).send({ error: 'Přístup účtu se změnil. Přihlaste se znovu.' });
        }
        if (access.roleId !== 'admin' || !allowsRequest(request, access)) {
          return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
        }
        request.access = access;
        return handler.call(this, request, reply);
      }
      const moneyFields = new Set(['amount', 'monthlyPrice', 'salePrice', 'buyoutPrice', 'directAmount', 'scheduledAmount', 'paidAmount', 'remainingAmount']);
      const dateFields = new Set(['date', 'startDate', 'endDate', 'returnedAt', 'dueDate', 'periodStartDate', 'periodEndDate', 'paymentDate', 'soldAt', 'createdDate']);
      const validate = (value: unknown, depth = 0, seen = new WeakSet<object>()): string | null => {
        if (!value || typeof value !== 'object') return null;
        if (depth > VALIDATE_MAX_DEPTH) return 'Zkontrolujte strukturu zadaných údajů.';
        if (seen.has(value)) return null;
        seen.add(value);
        for (const [field, item] of Object.entries(value)) {
          const amountSchema = request.url.split('?')[0] === '/api/bank/commit' && field === 'amount' ? sourceMoneySchema : moneySchema;
          if (item != null && item !== '' && moneyFields.has(field) && !amountSchema.safeParse(item).success) return 'Zadejte nezápornou částku v celých korunách.';
          if (item != null && item !== '' && dateFields.has(field) && !dateOnlySchema.safeParse(item).success) return 'Zadejte platné kalendářní datum.';
          const error = validate(item, depth + 1, seen);
          if (error) return error;
        }
        return null;
      };
      const validationError = validate(request.body);
      if (validationError) return reply.code(400).send({ error: validationError });
      const scope = `${request.user.userId}:${key}`;
      const fingerprint = createHash('sha256').update(JSON.stringify([request.method, request.url, request.body ?? null])).digest('hex');
      // Delay actual reply.send until COMMIT. Returning the real reply from an async
      // handler would await its thenable and send before transaction completion.
      const bufferedReply = new Proxy(reply, {
        get(target, property) {
          if (property === 'send') return (payload: unknown) => payload;
          const value = Reflect.get(target, property);
          if (typeof value !== 'function') return value;
          return (...args: unknown[]) => {
            const result = value.apply(target, args);
            return result === target ? bufferedReply : result;
          };
        },
      }) as FastifyReply;
      const lifecycle: TransactionLifecycleHooks = { afterCommit: [], afterRollback: [] };
      try {
        const payload = await rootDb.transaction(async tx => {
          // One shared write lock also protects legacy multi-table handlers. Reads
          // remain concurrent. Replace with ordered entity locks as load grows.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(73190421)`);
          const access = await getSessionAccess(request.user.userId, request.user.sid, tx);
          if (!access) {
            reply.code(401);
            throw new RejectedResponse({ error: 'Přístup účtu se změnil. Přihlaste se znovu.' });
          }
          if (!allowsRequest(request, access)) {
            reply.code(403);
            throw new RejectedResponse({ error: 'K této operaci nemáte oprávnění.' });
          }
          request.access = access;
          const txId = randomUUID();
          await tx.execute(sql`SELECT set_config('app.actor', ${request.user.userId}, true)`);
          await tx.execute(sql`SELECT set_config('app.access_role', ${access.roleId}, true)`);
          await tx.execute(sql`SELECT set_config('app.actor_name', ${access.actorName}, true)`);
          await tx.execute(sql`SELECT set_config('app.actor_role_name', ${access.roleName}, true)`);
          await tx.execute(sql`SELECT set_config('app.tx_id', ${txId}, true)`);
          const permissionScope = JSON.stringify([access.roleId, [...access.permissions].sort()]);
          const context = Buffer.from(JSON.stringify([scope, fingerprint, permissionScope]));
          await tx.execute(sql`DELETE FROM api_idempotency WHERE created_at < now() - interval '24 hours'`);
          const rows = await tx.execute(sql`SELECT fingerprint, status_code, response FROM api_idempotency WHERE scope = ${scope}`);
          if (rows.length) {
            if (rows[0].fingerprint !== fingerprint) {
              reply.code(409);
              throw new RejectedResponse({ code: 'IDEMPOTENCY_CONFLICT', error: 'Klíč požadavku již patří jiné operaci.' });
            }
            const stored = rows[0].response as { ciphertext?: string; iv?: string; tag?: string; credentialsIssued?: boolean; responseTooLarge?: boolean } | null;
            if (stored?.credentialsIssued) {
              reply.code(409);
              throw new RejectedResponse({ code: 'CREDENTIALS_ALREADY_ISSUED', error: 'Operace již proběhla. Pokud počáteční heslo nemáte, vygenerujte nové obnovením přístupu.' });
            }
            if (stored?.ciphertext && stored.iv && stored.tag) {
              try {
                const decipher = createDecipheriv('aes-256-gcm', responseKey, Buffer.from(stored.iv, 'base64'));
                decipher.setAAD(context);
                decipher.setAuthTag(Buffer.from(stored.tag, 'base64'));
                const decrypted = Buffer.concat([decipher.update(Buffer.from(stored.ciphertext, 'base64')), decipher.final()]);
                const response: unknown = JSON.parse(decrypted.toString('utf8'));
                reply.code(Number(rows[0].status_code));
                reply.header('Idempotency-Replayed', 'true');
                return response;
              } catch {
                // A changed scope or encryption key must never re-run a committed mutation.
              }
            }
            reply.code(409);
            throw new RejectedResponse({ code: 'IDEMPOTENCY_RESULT_UNAVAILABLE', error: 'Operace již proběhla. Obnovte údaje a zkontrolujte výsledek.' });
          }
          const response = await transactionLifecycle.run(lifecycle, () =>
            transactionContext.run(tx, async () => handler.call(this, request, bufferedReply)),
          );
          if (reply.statusCode >= 400) throw new RejectedResponse(response);
          let stored: { credentialsIssued: true } | { responseTooLarge: true } | { ciphertext: string; iv: string; tag: string };
          if (credentialDeliveryRoutes.has(request.routeOptions.url ?? '')) {
            stored = { credentialsIssued: true };
          } else {
            const serializedResponse = JSON.stringify(response ?? null);
            if (Buffer.byteLength(serializedResponse, 'utf8') > MAX_IDEMPOTENCY_RESPONSE_BYTES) {
              stored = { responseTooLarge: true };
            } else {
              const iv = randomBytes(12);
              const cipher = createCipheriv('aes-256-gcm', responseKey, iv);
              cipher.setAAD(context);
              const ciphertext = Buffer.concat([cipher.update(serializedResponse, 'utf8'), cipher.final()]);
              stored = { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
            }
          }
          await tx.execute(sql`INSERT INTO api_idempotency (scope, fingerprint, status_code, response) VALUES (${scope}, ${fingerprint}, ${reply.statusCode}, ${JSON.stringify(stored)}::jsonb)`);
          return response;
        });
        for (const fn of lifecycle.afterCommit) {
          try {
            await fn();
          } catch (err) {
            request.log.error({ err }, 'Post-commit lifecycle hook failed');
          }
        }
        return reply.send(payload);
      } catch (error) {
        for (const fn of lifecycle.afterRollback) {
          try {
            await fn();
          } catch (err) {
            request.log.error({ err }, 'Post-rollback lifecycle hook failed');
          }
        }
        if (error instanceof RejectedResponse) return reply.send(error.payload);
        throw error;
      }
    };
  });
}
