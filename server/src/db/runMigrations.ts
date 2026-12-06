import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createMigrationClient } from './index.js';

/** Applied migrations are identified individually, never by MAX(timestamp).
 * Old journal timestamps are not monotonic. Existing installations are adopted
 * by exact legacy timestamp; subsequent runs enforce checksums in the new ledger.
 */
export async function runMigrations(databaseUrl?: string) {
  const client = createMigrationClient(databaseUrl);
  const folder = fileURLToPath(new URL('../../drizzle/', import.meta.url));
  try {
    await client`SELECT pg_advisory_lock(73190422)`;
    await client`CREATE SCHEMA IF NOT EXISTS drizzle`;
    await client`CREATE TABLE IF NOT EXISTS drizzle.audit_migrations (tag text PRIMARY KEY, hash text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`;
    await client`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)`;
    const journal = JSON.parse(await readFile(`${folder}meta/_journal.json`, 'utf8')) as { entries: { tag: string; when: number }[] };
    for (const entry of journal.entries) {
      const source = await readFile(`${folder}${entry.tag}.sql`, 'utf8');
      const hash = createHash('sha256').update(source).digest('hex');
      const [applied] = await client`SELECT hash FROM drizzle.audit_migrations WHERE tag = ${entry.tag}`;
      if (applied) {
        if (applied.hash !== hash) throw new Error(`Applied migration changed: ${entry.tag}`);
        continue;
      }
      const [legacy] = await client`SELECT id FROM drizzle.__drizzle_migrations WHERE created_at = ${entry.when}`;
      await client.begin(async tx => {
        if (!legacy) {
          for (const statement of source.split('--> statement-breakpoint')) {
            if (statement.trim()) await tx.unsafe(statement);
          }
          await tx`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${entry.when})`;
        }
        await tx`INSERT INTO drizzle.audit_migrations (tag, hash) VALUES (${entry.tag}, ${hash})`;
      });
    }
  } finally {
    await client`SELECT pg_advisory_unlock(73190422)`.catch(() => undefined);
    await client.end();
  }
}
