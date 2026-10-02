import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { transactionContext } from './context.js';
import * as schema from './schema.js';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is not set');
}

// Connection for queries (pool)
const queryClient = postgres(connectionString, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 10,
});

export const rootDb = drizzle(queryClient, { schema });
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

// Separate connection for migrations (single, non-pooled)
export function createMigrationClient() {
  return postgres(connectionString!, { max: 1 });
}
