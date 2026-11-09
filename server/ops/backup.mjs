import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import postgres from 'postgres';
import dotenv from 'dotenv';

const magic = Buffer.from('RENTALBK1');
function keyOf(key) {
  const bytes = Buffer.from(key || '', 'base64');
  if (bytes.length !== 32) throw new Error('BACKUP_KEY must be a base64 encoded random 32-byte key stored separately from backups.');
  return bytes;
}
function pgEnvironment(databaseUrl) {
  const url = new URL(databaseUrl);
  return { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), ...(url.searchParams.has('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}) };
}
function client(tool, args, databaseUrl) {
  const env = pgEnvironment(databaseUrl);
  const container = process.env.PG_CLIENT_CONTAINER;
  const command = container ? 'docker' : tool;
  const arguments_ = container ? ['exec', '-i', ...['PGHOST','PGPORT','PGUSER','PGPASSWORD','PGDATABASE','PGSSLMODE'].flatMap(name => env[name] === undefined ? [] : ['-e', name]), container, tool, ...args] : args;
  const child = spawn(command, arguments_, { env, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.resume(); // Do not print connection details or database contents.
  const done = new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(`${tool} could not start; install PostgreSQL client tools or configure PG_CLIENT_CONTAINER.`)));
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`${tool} failed with exit code ${code}.`)));
  });
  // The promise is consumed together with its stream; attach a handler immediately.
  done.catch(() => {});
  return { child, done };
}
async function snapshotCounts(query) {
  const [row] = await query`SELECT (SELECT count(*)::int FROM customers) AS customers,
    (SELECT count(*)::int FROM bank_transactions) AS payments,
    (SELECT count(*)::int FROM payment_schedules) AS schedules,
    (SELECT count(*)::int FROM documents) AS documents,
    (SELECT count(*)::int FROM drizzle.audit_migrations) AS migrations,
    (SELECT coalesce(sum(credit_balance), 0)::text FROM customers) AS credit,
    (SELECT coalesce(sum(amount), 0)::text FROM bank_transactions) AS received,
    (SELECT coalesce(sum(amount), 0)::text FROM payment_allocations) AS allocated`;
  return row;
}
export async function createBackup({ databaseUrl, directory, key, retain = 14 }) {
  const encryptionKey = keyOf(key);
  if (!databaseUrl || !path.isAbsolute(directory)) throw new Error('DATABASE_URL and an absolute BACKUP_DIR are required.');
  await mkdir(directory, { recursive: true, mode: 0o700 }); await chmod(directory, 0o700);
  const filename = `rental-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}.backup`;
  const destination = path.join(directory, filename);
  const partial = `${destination}.partial`;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const source = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let dump;
  let counts;
  try {
    await writeFile(partial, Buffer.concat([magic, iv]), { mode: 0o600, flag: 'wx' });
    await source.begin('isolation level repeatable read read only', async tx => {
      const [snapshot] = await tx`SELECT pg_export_snapshot() AS id`;
      counts = await snapshotCounts(tx);
      dump = client('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--snapshot', snapshot.id], databaseUrl);
      await Promise.all([pipeline(dump.child.stdout, cipher, createWriteStream(partial, { flags: 'a', mode: 0o600 })), dump.done]);
    });
    const handle = await open(partial, 'a');
    try { await handle.write(cipher.getAuthTag()); await handle.sync(); } finally { await handle.close(); }
    await rename(partial, destination);
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(destination)) digest.update(chunk);
    const metadata = { format: 'rental-aes256gcm-v1', createdAt: new Date().toISOString(), bytes: (await stat(destination)).size, counts, sha256: digest.digest('hex') };
    await writeFile(`${destination}.json`, JSON.stringify(metadata, null, 2)+'\n', { mode: 0o600, flag: 'wx' });
    const files = (await readdir(directory)).filter(name => /^rental-.*\.backup$/.test(name)).sort().reverse();
    for (const old of files.slice(Math.max(1, retain))) { await rm(path.join(directory, old)); await rm(path.join(directory, `${old}.json`), { force: true }); }
    return { file: destination, ...metadata };
  } catch (error) { dump?.child.kill(); await rm(partial, { force: true }); throw error; }
  finally { await source.end(); }
}
export async function restoreBackup({ databaseUrl, file, database, key }) {
  if (!/^(audit_restore_|restore_)[a-z0-9_]+$/.test(database)) throw new Error('Restore requires a new database named audit_restore_* or restore_*; an existing database is never overwritten.');
  const encryptionKey = keyOf(key);
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-restore-')); await chmod(temporary, 0o700);
  const plain = path.join(temporary, 'database.dump');
  const admin = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let created = false;
  try {
    const size = (await stat(file)).size;
    const handle = await open(file, 'r');
    const header = Buffer.alloc(magic.length + 12); const tag = Buffer.alloc(16);
    try { await handle.read(header, 0, header.length, 0); await handle.read(tag, 0, 16, size - 16); } finally { await handle.close(); }
    if (!header.subarray(0, magic.length).equals(magic) || size < header.length + 17) throw new Error('Unknown or incomplete backup format.');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, header.subarray(magic.length)); decipher.setAuthTag(tag);
    // Authenticate the entire archive before creating a target database.
    await pipeline(createReadStream(file, { start: header.length, end: size - 17 }), decipher, createWriteStream(plain, { mode: 0o600, flags: 'wx' }));
    const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${database}`;
    if (existing.length) throw new Error('Restore target already exists; refusing to overwrite it.');
    await admin.unsafe(`CREATE DATABASE ${database}`); created = true;
    const target = new URL(databaseUrl); target.pathname = '/'+database;
    const restore = client('pg_restore', ['--dbname', database, '--single-transaction', '--exit-on-error', '--no-owner', '--no-acl'], target.toString());
    restore.child.stdout.resume();
    await Promise.all([pipeline(createReadStream(plain), restore.child.stdin), restore.done]);
    const restored = postgres(target.toString(), { max: 1, onnotice: () => {} });
    let counts;
    try {
      await restored`UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS NULL`;
      counts = await snapshotCounts(restored);
      const metadata = JSON.parse(await readFile(`${file}.json`, 'utf8'));
      if (JSON.stringify(metadata.counts) !== JSON.stringify(counts)) throw new Error('Restored totals differ from the database snapshot.');
    } finally { await restored.end(); }
    return { database, ...counts, sessionsRevoked: true };
  } catch (error) {
    if (created) await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`);
    throw new Error(error instanceof Error && /target already exists|format/.test(error.message) ? error.message : 'Restore verification failed; no existing database was modified.');
  } finally { await admin.end(); await rm(temporary, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });
  try {
    const [operation, file, database] = process.argv.slice(2);
    const result = operation === 'backup'
      ? await createBackup({ databaseUrl: process.env.DATABASE_URL, directory: process.env.BACKUP_DIR || '/var/lib/rental/backups', key: process.env.BACKUP_KEY })
      : operation === 'restore'
      ? await restoreBackup({ databaseUrl: process.env.DATABASE_URL, file, database: database || `audit_restore_${Date.now()}`, key: process.env.BACKUP_KEY })
      : null;
    if (!result) throw new Error('Usage: backup.mjs backup | restore <backup-file> [new-database]');
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
