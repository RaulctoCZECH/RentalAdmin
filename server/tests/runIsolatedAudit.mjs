/** Creates and drops only a new audit_ database; existing DEV data is untouched. */
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';
import postgres from 'postgres';
let fileEnv = {};
try { fileEnv = dotenv.parse(readFileSync(new URL('../.env', import.meta.url))); } catch { /* CI may provide environment directly. */ }
const sourceUrl = process.env.DATABASE_URL || fileEnv.DATABASE_URL;
if (!sourceUrl) throw new Error('Set DATABASE_URL for a PostgreSQL role that can create temporary audit databases.');
const databaseName = `audit_recheck_${Date.now()}_${process.pid}`;
const testUrl = new URL(sourceUrl);
testUrl.pathname = `/${databaseName}`;
const admin = postgres(sourceUrl, { max: 1, onnotice: () => {} });
let created = false;
try {
  await admin.unsafe(`CREATE DATABASE ${databaseName}`);
  created = true;
  const child = spawn('npm', ['test'], {
    cwd: new URL('../', import.meta.url),
    env: { ...fileEnv, ...process.env, DATABASE_URL: testUrl.toString(), AUDIT_INTEGRATION: '1', NODE_ENV: 'test' },
    stdio: 'inherit',
  });
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 1));
  });
} finally {
  if (created) await admin.unsafe(`DROP DATABASE ${databaseName} WITH (FORCE)`);
  await admin.end();
}
