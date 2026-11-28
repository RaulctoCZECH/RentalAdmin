import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { execFile, spawn } from 'node:child_process';
import postgres from 'postgres';
import dotenv from 'dotenv';
import { promisify } from 'node:util';

const exec = promisify(execFile);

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
    (SELECT count(*)::int FROM documents WHERE file_url NOT LIKE 'data:%') AS external_attachments,
    (SELECT encode(sha256(convert_to(coalesce(string_agg(
      encode(sha256(convert_to(file_url, 'UTF8')), 'hex'), '' ORDER BY id), ''), 'UTF8')), 'hex')
      FROM documents WHERE file_url LIKE 'data:%') AS embedded_attachments_sha256,
    (SELECT coalesce(sum(remaining_amount) FILTER (WHERE status NOT IN ('cancelled','paid','prepaid')),0)::text FROM payment_schedules) AS open_balance,
    (SELECT count(*)::int FROM drizzle.audit_migrations) AS migrations,
    (SELECT coalesce(sum(credit_balance), 0)::text FROM customers) AS credit,
    (SELECT coalesce(sum(amount), 0)::text FROM bank_transactions) AS received,
    (SELECT coalesce(sum(amount), 0)::text FROM payment_allocations) AS allocated`;
  return row;
}
export async function createBackup({ databaseUrl, directory, key, retain = 14, retainDays = false }) {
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
    const retainedDays = new Set([...new Set(files.map(name => name.slice(7, 17)))].slice(0, Math.max(1, retain)));
    const expired = retainDays ? files.filter(name => !retainedDays.has(name.slice(7, 17))) : files.slice(Math.max(1, retain));
    for (const old of expired) { await rm(path.join(directory, old)); await rm(path.join(directory, `${old}.json`), { force: true }); }
    return { file: destination, ...metadata };
  } catch (error) { dump?.child.kill(); await rm(partial, { force: true }); throw error; }
  finally { await source.end(); }
}
async function checksum(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function decryptArchive(file, plain, key) {
  const size = (await stat(file)).size;
    const handle = await open(file, 'r');
    const header = Buffer.alloc(magic.length + 12); const tag = Buffer.alloc(16);
    try { await handle.read(header, 0, header.length, 0); await handle.read(tag, 0, 16, size - 16); } finally { await handle.close(); }
    if (!header.subarray(0, magic.length).equals(magic) || size < header.length + 17) throw new Error('Unknown or incomplete backup format.');
    const decipher = createDecipheriv('aes-256-gcm', keyOf(key), header.subarray(magic.length)); decipher.setAuthTag(tag);
    // Authenticate the entire archive before creating a target database.
    await pipeline(createReadStream(file, { start: header.length, end: size - 17 }), decipher, createWriteStream(plain, { mode: 0o600, flags: 'wx' }));
}

export async function createDownloadZip({ file, key, destination }) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-zip-'));
  const partial = destination + '.tmp.zip';
  try {
    const metadata = JSON.parse(await readFile(file + '.json', 'utf8'));
    if (await checksum(file) !== metadata.sha256) throw new Error('Encrypted archive checksum mismatch.');
    const plain = path.join(temporary, 'database.dump');
    await decryptArchive(file, plain, key);
    await writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({
      format: 'rental-pg-zip-v1', createdAt: metadata.createdAt, counts: metadata.counts,
      bytes: (await stat(plain)).size, sha256: await checksum(plain),
    }), { mode: 0o600 });
    await exec('zip', ['-q', '-0', partial, 'database.dump', 'manifest.json'], { cwd: temporary });
    await chmod(partial, 0o600);
    await rename(partial, destination);
  } finally {
    await rm(partial, { force: true });
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function restoreBackup({ databaseUrl, file, database, key, expectedSha256 }) {
  if (!/^(audit_restore_|restore_)[a-z0-9_]+$/.test(database)) throw new Error('Restore requires a new database named audit_restore_* or restore_*; an existing database is never overwritten.');
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-restore-')); await chmod(temporary, 0o700);
  const plain = path.join(temporary, 'database.dump');
  const admin = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let created = false;
  try {
    const zipped = file.endsWith('.zip');
    let metadata;
    let archive = file;
    if (zipped) {
      const { stdout } = await exec('unzip', ['-Z1', file], { maxBuffer: 4096 });
      if (stdout.trim() !== 'database.dump\nmanifest.json') throw new Error('Unknown ZIP backup format.');
      // Extract fixed members to a private directory. Never unpack arbitrary paths.
      const { stdout: manifest } = await exec('unzip', ['-p', file, 'manifest.json'], { maxBuffer: 16384 });
      metadata = JSON.parse(manifest);
      if (metadata.format !== 'rental-pg-zip-v1') throw new Error('Unknown ZIP backup format.');
      const child = spawn('unzip', ['-p', file, 'database.dump'], { stdio: ['ignore', 'pipe', 'ignore'] });
      const done = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', code => code === 0 ? resolve() : reject(new Error('ZIP extraction failed.')));
      });
      await Promise.all([pipeline(child.stdout, createWriteStream(plain, { mode: 0o600, flags: 'wx' })), done]);
      archive = plain;
    } else metadata = JSON.parse(await readFile(file + '.json', 'utf8'));
    const sha256 = await checksum(archive);
    if (metadata.bytes !== (await stat(archive)).size || metadata.sha256 !== sha256 || (expectedSha256 && expectedSha256 !== sha256)) {
      throw new Error('Archive checksum or size differs from the manifest.');
    }
    if (!zipped) await decryptArchive(file, plain, key);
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
      const required = ['customers', 'payments', 'schedules', 'documents', 'migrations', 'credit', 'received', 'allocated'];
      if (!required.every(field => Object.hasOwn(metadata.counts, field)) ||
          !Object.entries(metadata.counts).every(([field, value]) => counts[field] === value)) {
        throw new Error('Restored totals differ from the database snapshot.');
      }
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
