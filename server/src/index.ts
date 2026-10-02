import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import staticFiles from '@fastify/static';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql } from 'drizzle-orm';
import { db, createMigrationClient } from './db/index.js';
import equipmentRoutes from './routes/equipment.js';
import customersRoutes from './routes/customers.js';
import rentalsRoutes from './routes/rentals.js';
import financeRoutes from './routes/finance.js';
import documentsRoutes from './routes/documents.js';
import authRoutes from './routes/auth.js';
import billingRoutes from './routes/billing.js';
import bankRoutes from './routes/bank.js';

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { userId: string; type: 'session' | '2fa_pending' };
    user: { userId: string; type: 'session' | '2fa_pending' };
  }
}

function getSecret(name: 'COOKIE_SECRET' | 'JWT_SECRET', developmentFallback: string): string {
  const value = process.env[name];
  if (value) return value;
  if (IS_PRODUCTION) throw new Error(`${name} must be configured in production`);
  return developmentFallback;
}

async function bootstrap(): Promise<void> {
  const app = Fastify({
    logger: IS_PRODUCTION
      ? { level: 'info' }
      : {
          level: 'info',
          transport: {
            target: 'pino-pretty',
            options: { colorize: true },
          },
        },
  });

  app.log.info('Running database migrations');
  const migrationClient = createMigrationClient();
  const migrationDb = drizzle(migrationClient);

  try {
    await migrate(migrationDb, { migrationsFolder: './drizzle' });
    app.log.info('Database migrations completed');
  } catch (error: unknown) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : '';
    if (['42P07', '42710', '42701'].includes(code)) {
      app.log.warn({ err: error }, 'Migration object already exists; continuing boot');
    } else {
      app.log.error({ err: error }, 'Database migration failed');
      if (IS_PRODUCTION) {
        process.exit(1);
      }
    }
  } finally {
    await migrationClient.end();
  }

  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(cookie, {
    secret: getSecret('COOKIE_SECRET', 'development_cookie_secret_change_me'),
  });

  await app.register(jwt, {
    secret: getSecret('JWT_SECRET', 'development_jwt_secret_change_me'),
  });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    if (!body || body.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(body as string));
    } catch (error: unknown) {
      done(error instanceof Error ? error : new Error('Invalid JSON body'), undefined);
    }
  });

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    try {
      const sessionId = request.cookies.sessionId;
      if (!sessionId) {
        await reply.status(401).send({ error: 'Unauthorized' });
        return;
      }

      const payload = app.jwt.verify<{ userId: string; type: 'session' | '2fa_pending' }>(sessionId);
      if (payload.type !== 'session') {
        await reply.status(401).send({ error: 'Unauthorized' });
        return;
      }

      request.user = payload;
    } catch {
      await reply.status(401).send({ error: 'Unauthorized' });
    }
  });

  app.addHook('preHandler', async (request, reply) => {
    if (request.url.startsWith('/api/')) {
      const publicPaths = ['/api/auth/login', '/api/auth/register', '/api/auth/2fa/verify', '/api/health'];
      const requestPath = request.url.split('?')[0];
      const isPublic = publicPaths.includes(requestPath);

      if (!isPublic && request.method !== 'OPTIONS') {
        await app.authenticate(request, reply);
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Unhandled request error');
    const rawStatus = typeof error === 'object' && error !== null && 'statusCode' in error
      ? Number(error.statusCode)
      : 500;
    const statusCode = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const message = statusCode >= 500
      ? 'Internal server error'
      : error instanceof Error ? error.message : 'Request failed';
    return reply.status(statusCode).send({ error: message });
  });

  // 4. Health check endpoint
  app.get('/api/health', async (_request, _reply) => {
    let dbStatus = 'disconnected';
    try {
      await db.execute(sql`SELECT 1`);
      dbStatus = 'connected';
    } catch {
      dbStatus = 'error';
    }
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
  app.register(authRoutes, { prefix: '/api/auth' });
  app.register(billingRoutes, { prefix: '/api/billing' });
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
    app.setNotFoundHandler((_request, reply) => {
      return reply.sendFile('index.html');
    });

    app.log.info({ distPath }, 'Serving SPA static files with history-API fallback');
  }

  try {
    await app.listen({ port: PORT, host: HOST });
    app.log.info({ host: HOST, port: PORT }, 'Server started');
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

bootstrap();
