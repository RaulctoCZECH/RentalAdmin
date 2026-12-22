import 'dotenv/config';
import { isLiveRestoreInProgress } from './services/backupRuntime.service.js';
import { allowsRequest, getSessionAccess, type Access } from './services/access.service.js';
import accessRoutes from './routes/access.js';
import { ZodError } from 'zod';
import { randomBytes } from 'node:crypto';
import { productionConfigProblems } from './shared/productionConfig.js';
import path from 'path';
import { fileURLToPath } from 'url';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import staticFiles from '@fastify/static';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { sql } from 'drizzle-orm';
import { closeDatabase, db } from './db/index.js';
import { validateRecordIds } from './utils/recordIds.js';
import { runMigrations } from './db/runMigrations.js';
import { registerApi } from './plugins/api.js';
import equipmentRoutes from './routes/equipment.js';
import customersRoutes from './routes/customers.js';
import rentalsRoutes from './routes/rentals.js';
import financeRoutes from './routes/finance.js';
import documentsRoutes from './routes/documents.js';
import authRoutes from './routes/auth.js';
import billingRoutes from './routes/billing.js';
import settingsRoutes from './routes/settings.js';
import bankRoutes from './routes/bank.js';

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

declare module 'fastify' {
  interface FastifyRequest { access?: Access }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { userId: string; type: 'session' | '2fa_pending' | 'password_change_required'; sid?: string };
    user: { userId: string; type: 'session' | '2fa_pending' | 'password_change_required'; sid?: string };
  }
}

function getSecret(name: 'COOKIE_SECRET' | 'JWT_SECRET'): string {
  const value = process.env[name];
  if (value) {
    if (IS_PRODUCTION && (value.length < 43 || /change|development|example|password/i.test(value))) throw new Error(`${name} requires a strong random value in production`);
    return value;
  }
  if (IS_PRODUCTION) throw new Error(`${name} must be configured in production`);
  return randomBytes(48).toString('base64url');
}

export async function buildApp() {
  const problems = productionConfigProblems(process.env);
  if (problems.length) throw new Error(problems.join('; '));
  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000').split(',').map(origin => origin.trim());
  // This checkout is also the explicitly documented development site behind Vite's proxy.
  if (process.env.NODE_ENV === 'development' && !process.env.CORS_ORIGIN) allowedOrigins.push('https://pay.raulcto.dev');
  const app = Fastify({
    bodyLimit: 25 * 1024 * 1024,
    trustProxy: ['loopback', 'linklocal', 'uniquelocal'],
    logger: process.env.NODE_ENV === 'test' ? false : IS_PRODUCTION
      ? { level: 'info' }
      : {
          level: 'info',
          transport: {
            target: 'pino-pretty',
            options: { colorize: true },
          },
        },
  });

  await runMigrations();
  if (IS_PRODUCTION) {
    const [qualification] = await db.execute(sql`SELECT
      count(*) FILTER (WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND credentials_verified_at IS NOT NULL AND length(trim(full_name)) >= 2) AS admins,
      count(*) FILTER (WHERE role = 'admin' AND disabled_at IS NULL AND must_change_password = false AND (credentials_verified_at IS NULL OR length(trim(full_name)) < 2)) AS unqualified FROM users`);
    if (Number(qualification.admins) === 0 || Number(qualification.unqualified) > 0) throw new Error('Production requires explicitly provisioned administrators. Use ops/admin.mjs after migrations.');
  }
  const jwtSecret = getSecret('JWT_SECRET');
  registerApi(app, jwtSecret);

  await app.register(cors, {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(cookie, {
    secret: getSecret('COOKIE_SECRET'),
  });

  await app.register(jwt, {
    secret: jwtSecret,
  });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    if (!body || body.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(Object.assign(new Error('Neplatný formát JSON v požadavku.'), { statusCode: 400 }), undefined);
    }
  });

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const sessionId = request.cookies.sessionId;
      if (!sessionId) {
        await reply.status(401).send({ error: 'Unauthorized' });
        return;
      }

      const payload = app.jwt.verify<{ userId: string; type: 'session' | '2fa_pending' | 'password_change_required'; sid?: string }>(sessionId);
      const access = payload.type === 'session' && await getSessionAccess(payload.userId,payload.sid);
      if (!access) {
        await reply.status(401).send({ error: 'Přístup účtu se změnil nebo relace vypršela. Přihlaste se znovu.' });
        return;
      }

      request.user = payload;
      request.access = access;
    } catch {
      await reply.status(401).send({ error: 'Unauthorized' });
    }
  });

  app.addHook('preHandler', async (request, reply) => {
    if (request.url.startsWith('/api/') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) && request.headers.origin) {
      if (!allowedOrigins.includes(request.headers.origin)) return reply.code(403).send({ error: 'Tento původ požadavku není povolen.' });
    }
    if (request.url.startsWith('/api/')) {
      const publicPaths = ['/api/auth/login', '/api/auth/register', '/api/auth/2fa/verify', '/api/auth/complete-initial-password', '/api/auth/accept-invitation', '/api/health'];
      const requestPath = request.url.split('?')[0];
      if (requestPath !== '/api/health' && isLiveRestoreInProgress()) {
        return reply.code(503).send({ error: 'Probíhá obnova databáze ze zálohy. Zkuste to za okamžik.' });
      }
      const isPublic = publicPaths.includes(requestPath);

      if (!isPublic && request.method !== 'OPTIONS') {
        await app.authenticate(request, reply);
        if (reply.sent) return;
        if (!request.access || !allowsRequest(request, request.access)) return reply.code(403).send({ error: 'K této operaci nemáte oprávnění.' });
        if (!validateRecordIds(request)) return reply.code(400).send({ error: 'Neplatný identifikátor záznamu.' });
      }
    }
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    if (IS_PRODUCTION) {
      reply.header('Strict-Transport-Security', 'max-age=31536000');
      reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
    }
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Unhandled request error');
    if (error instanceof ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of error.issues) {
        if (issue.path.length > 0) {
          const path = issue.path.join('.');
          if (!fieldErrors[path]) fieldErrors[path] = issue.message;
        }
      }
      return reply.code(400).send({ 
        error: error.issues[0]?.message || 'Zkontrolujte zadané údaje.',
        fieldErrors 
      });
    }
    const pgCode = typeof error === 'object' && error !== null
      ? (('code' in error && typeof error.code === 'string' ? error.code : null)
        ?? ('cause' in error && typeof error.cause === 'object' && error.cause !== null && 'code' in error.cause && typeof error.cause.code === 'string'
          ? error.cause.code
          : null))
      : null;
    if (pgCode === '23505') return reply.code(409).send({ error: 'Záznam s touto hodnotou již existuje.' });
    if (pgCode === '23503') return reply.code(400).send({ error: 'Odkazovaný záznam neexistuje.' });
    if (pgCode === '22P02' || pgCode === '23514' || pgCode === '23502') {
      return reply.code(400).send({ error: 'Zkontrolujte formát zadaných údajů.' });
    }
    const rawStatus = typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number(error.statusCode)
      : 500;
    const statusCode = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const message = statusCode >= 500
      ? (statusCode === 503 && error instanceof Error ? error.message : 'Internal server error')
      : error instanceof Error ? error.message : 'Request failed';
    return reply.status(statusCode).send({ error: message });
  });

  // 4. Health check endpoint
  app.get('/api/health', async (_request, reply) => {
    let dbStatus = 'disconnected';
    try {
      await db.execute(sql`SELECT 1`);
      dbStatus = 'connected';
    } catch {
      dbStatus = 'error';
    }
    if (dbStatus !== 'connected') return reply.code(503).send({ error: 'Databáze není dostupná.' });
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      db: dbStatus,
    };
  });

  app.register(equipmentRoutes, { prefix: '/api/equipment' });
  app.register(equipmentRoutes, { prefix: '/api/devices' });
  app.register(customersRoutes, { prefix: '/api/customers' });
  app.register(rentalsRoutes, { prefix: '/api/rentals' });
  app.register(financeRoutes, { prefix: '/api/finance' });
  app.register(documentsRoutes, { prefix: '/api/documents' });
  app.register(accessRoutes, { prefix: '/api/access' });
  app.register(authRoutes, { prefix: '/api/auth' });
  app.register(billingRoutes, { prefix: '/api/billing' });
  app.register(settingsRoutes, { prefix: '/api/settings' });
  app.register(bankRoutes, { prefix: '/api/bank' });

  // ─── SPA Static File Serving (production only) ─────────────────────────────
  // In production the Vite build output is placed at <project root>/dist.
  // All non-API requests that don't match a static asset fall through to
  // index.html so React Router can handle client-side navigation (F5, deep links).
  if (IS_PRODUCTION) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    // The dist/ directory is copied into the Docker image alongside the server.
    const distPath = path.resolve(__dirname, '../../dist');

    await app.register(staticFiles, {
      root: distPath,
      prefix: '/',
      // Don't throw a 404 for unknown paths – fall through to the SPA catch-all below.
      wildcard: false,
    });

    // SPA catch-all: any request that didn't match /api/* or a static asset gets index.html.
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: 'Požadovaný endpoint nebyl nalezen.' });
      return reply.sendFile('index.html');
    });

    app.log.info({ distPath }, 'Serving SPA static files with history-API fallback');
  }

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildApp().then(async app => {
    await app.listen({ port: PORT, host: HOST });
    if (process.env.NODE_ENV !== 'development') return;
    const shutdown = async () => {
      await app.close();
      await closeDatabase();
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
