import 'dotenv/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createMigrationClient } from './index.js';

async function runMigrations() {
  console.log('⏳ Running database migrations...');

  const migrationClient = createMigrationClient();
  const db = drizzle(migrationClient);

  try {
    await migrate(db, { migrationsFolder: './drizzle' });
    console.log('✅ Migrations completed successfully');
  } catch (error: any) {
    if (['42P07', '42710', '42701'].includes(error?.code)) {
      console.warn('⚠️  Migration notice: relation or type already exists:', error.message);
    } else {
      console.error('❌ Migration failed:', error);
      process.exit(1);
    }
  } finally {
    await migrationClient.end();
  }
}

runMigrations();
