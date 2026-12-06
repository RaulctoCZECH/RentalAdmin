import { allowsRequest, getSessionAccess } from '../services/access.service.js';
import { dateOnlySchema, moneySchema, sourceMoneySchema } from '../shared/contracts.js';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { rootDb } from '../db/index.js';
import { transactionContext, transactionLifecycle, type TransactionLifecycleHooks } from '../db/context.js';

class RejectedResponse {
  constructor(readonly payload: unknown) {}
}
const messages: Record<number, string> = {
  400: 'Zkontrolujte zadané údaje.', 401: 'Přihlaste se prosím znovu.',
  403: 'K této operaci nemáte oprávnění.', 404: 'Požadovaný záznam nebyl nalezen.',
  409: 'Záznam se mezitím změnil nebo je již zpracován.', 413: 'Nahraný soubor je příliš veliký.',
  422: 'Požadavek se nepodařilo zpracovat.', 429: 'Příliš mnoho pokusů. Zkuste to později.',
  500: 'Operaci se nepodařilo dokončit. Zkuste to prosím znovu.',
};
const nonTransactionalBackupRoutes = new Set([
  '/api/settings/backup-create',
  '/api/settings/backup-upload',
  '/api/settings/backup-upload/:token',
  '/api/settings/backup-verify-restore',
  '/api/settings/backup-restore',
]);
export function registerApi(app: FastifyInstance) {
  app.addHook('preSerialization', async (request, reply, payload) => {
    if (!request.url.startsWith('/api/')) return payload;
    if (Buffer.isBuffer(payload) || (payload && typeof (payload as { pipe?: unknown }).pipe === 'function')) {
      return payload;
    }
    if (reply.statusCode < 400) return { success: true, data: payload ?? null, error: null };
    const body = payload as { error?: unknown; code?: string; fieldErrors?: Record<string, string> } | null;
    const detail = typeof body?.error === 'string' ? body.error : '';
    // Internal errors never expose SQL or implementation details.
    const message = reply.statusCode < 500 && /[áčďéěíňóřšťúůýž]/i.test(detail) ? detail : messages[reply.statusCode] ?? messages[500];
    return { success: false, data: null, error: { code: body?.code ?? `HTTP_${reply.statusCode}`, message }, ...(body?.fieldErrors ? { fieldErrors: body.fieldErrors } : {}) };
  });

  app.addHook('onRoute', options => {
    const methods = Array.isArray(options.method) ? options.method : [options.method];
    if (!methods.some(method => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method))) return;
    if (!options.url.startsWith('/api/') || options.url.startsWith('/api/auth/')) return;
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
      const dateFields = new Set(['date', 'startDate', 'endDate', 'returnedAt', 'dueDate', 'periodStartDate', 'periodEndDate', 'paymentDate']);
      const validate = (value: unknown): string | null => {
        if (!value || typeof value !== 'object') return null;
        for (const [field, item] of Object.entries(value)) {
          const amountSchema = request.url.split('?')[0] === '/api/bank/commit' && field === 'amount' ? sourceMoneySchema : moneySchema;
          if (item != null && item !== '' && moneyFields.has(field) && !amountSchema.safeParse(item).success) return 'Zadejte nezápornou částku v celých korunách.';
          if (item != null && item !== '' && dateFields.has(field) && !dateOnlySchema.safeParse(item).success) return 'Zadejte platné kalendářní datum.';
          const error = validate(item);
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
          const rows = await tx.execute(sql`SELECT fingerprint, status_code, response FROM api_idempotency WHERE scope = ${scope}`);
          if (rows.length) {
            if (rows[0].fingerprint !== fingerprint) {
              reply.code(409);
              throw new RejectedResponse({ code: 'IDEMPOTENCY_CONFLICT', error: 'Klíč požadavku již patří jiné operaci.' });
            }
            reply.code(Number(rows[0].status_code));
            reply.header('Idempotency-Replayed', 'true');
            return rows[0].response;
          }
          const response = await transactionLifecycle.run(lifecycle, () =>
            transactionContext.run(tx, async () => handler.call(this, request, bufferedReply)),
          );
          if (reply.statusCode >= 400) throw new RejectedResponse(response);
          const noPersistRoutes = new Set([
            '/api/access/accounts',
            '/api/access/accounts/:id/reset-password',
            '/api/access/accounts/:id/activate',
          ]);
          if (noPersistRoutes.has(request.routeOptions.url ?? '')) return response;
          const serialized = JSON.stringify(response ?? null);
          await tx.execute(sql`INSERT INTO api_idempotency (scope, fingerprint, status_code, response) VALUES (${scope}, ${fingerprint}, ${reply.statusCode}, ${serialized}::jsonb)`);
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
