import { AsyncLocalStorage } from 'node:async_hooks';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from './schema.js';
export const transactionContext = new AsyncLocalStorage<PostgresJsDatabase<typeof schema>>();
