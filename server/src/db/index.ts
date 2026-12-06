import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { transactionContext } from './context.js';
import * as schema from './schema.js';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is not set');
}

function buildQueryClient() {
  return postgres(connectionString!, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
}

// Connection for queries (pool); swapped atomically during a live backup restore.
let queryClient = buildQueryClient();
let currentRootDb = drizzle(queryClient, { schema });

export const rootDb: typeof currentRootDb = new Proxy(currentRootDb, {
  get(_target, property) {
    const value = Reflect.get(currentRootDb, property);
    return typeof value === 'function' ? value.bind(currentRootDb) : value;
  },
  has(_target, property) {
    return property in currentRootDb;
  },
});

// All operations inside a write request use the same connection and transaction.
export const db = new Proxy(rootDb, {
  get(target, property) {
    const active = transactionContext.getStore();
    if (active && property === 'transaction') return async (callback: (tx: NonNullable<ReturnType<typeof transactionContext.getStore>>) => unknown) => callback(active);
    const receiver = active ?? target;
    const value = Reflect.get(receiver, property);
    return typeof value === 'function' ? value.bind(receiver) : value;
  },
});

export const closeDatabase = () => queryClient.end();

/** Close pooled connections before swapping the live database during backup restore. */
export async function suspendDatabasePool(): Promise<void> {
  await queryClient.end({ timeout: 2 }).catch(() => {});
}

/** Recreate pooled database connections against the newly restored live database. */
export function resumeDatabasePool(): void {
  queryClient = buildQueryClient();
  currentRootDb = drizzle(queryClient, { schema });
}

// Separate connection for migrations (single, non-pooled)
export function createMigrationClient(databaseUrl = connectionString!) {
  return postgres(databaseUrl, { max: 1 });
}
