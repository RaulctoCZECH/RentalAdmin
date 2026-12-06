import { AsyncLocalStorage } from 'node:async_hooks';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type * as schema from './schema.js';

export interface TransactionLifecycleHooks {
  afterCommit: Array<() => Promise<void>>;
  afterRollback: Array<() => Promise<void>>;
}

export const transactionContext = new AsyncLocalStorage<PostgresJsDatabase<typeof schema>>();
export const transactionLifecycle = new AsyncLocalStorage<TransactionLifecycleHooks>();

export function registerAfterCommit(fn: () => Promise<void>): void {
  const store = transactionLifecycle.getStore();
  if (store) {
    store.afterCommit.push(fn);
  } else {
    void fn();
  }
}

export function registerAfterRollback(fn: () => Promise<void>): void {
  const store = transactionLifecycle.getStore();
  if (store) {
    store.afterRollback.push(fn);
  }
}
