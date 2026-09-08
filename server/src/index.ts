import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql } from 'drizzle-orm';
import { db, createMigrationClient } from './db/index.js';
import equipmentRoutes from './routes/equipment.js';
import customersRoutes from './routes/customers.js';
import rentalsRoutes from './routes/rentals.js';
import financeRoutes from './routes/finance.js';
import documentsRoutes from './routes/documents.js';
const PORT = Number(process.env.PORT) || 3001;
const HOST = '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function bootstrap() {
  // -----------------------------------------------------------------------
  // 1. Run migrations before starting the server
  // -----------------------------------------------------------------------
  console.log('⏳ Running database migrations...');
  const migrationClient = createMigrationClient();
  const migrationDb = drizzle(migrationClient);

  try {
    await migrate(migrationDb, { migrationsFolder: './drizzle' });
    console.log('✅ Migrations completed successfully');
  } catch (error: any) {
    // 42P07: relation already exists, 42710: duplicate type, 42701: duplicate column
    if (['42P07', '42710', '42701'].includes(error?.code)) {
      console.warn('⚠️  Migration notice: relation or type already exists, continuing boot...', error.message);
    } else {
      console.error('❌ Migration failed:', error);
      if (IS_PRODUCTION) {
        process.exit(1);
      }
    }
  } finally {
    await migrationClient.end();
  }

  // -----------------------------------------------------------------------
  // 2. Create Fastify instance
  // -----------------------------------------------------------------------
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

  // -----------------------------------------------------------------------
  // 3. Register plugins
  // -----------------------------------------------------------------------
  await app.register(cors, {
    origin: true, // Allow all origins in dev
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Support empty JSON bodies gracefully without throwing 400 Bad Request
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (!body || body.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(body));
    } catch (err: any) {
      done(err, undefined);
    }
  });

  // -----------------------------------------------------------------------
  // 4. Health check endpoint
  // -----------------------------------------------------------------------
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
  app.register(customersRoutes, { prefix: '/api/customers' });
  app.register(rentalsRoutes, { prefix: '/api/rentals' });
  app.register(financeRoutes, { prefix: '/api/finance' });
  app.register(documentsRoutes, { prefix: '/api/documents' });

  // -----------------------------------------------------------------------
  // 5. Start the server
  // -----------------------------------------------------------------------
  try {
    await app.listen({ port: PORT, host: HOST });
    console.log(`🚀 Server running at http://${HOST}:${PORT}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

bootstrap();
