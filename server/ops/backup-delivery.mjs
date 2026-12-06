import { execFile } from 'node:child_process';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const copy = (...args) => exec('rclone', ['copyto', ...args, '--contimeout', '30s', '--timeout', '5m'], { timeout: 3600000 });

export async function verifyRemoteBackup(backup, verify) {
  const upload = process.env.BACKUP_REMOTE;
  const download = process.env.BACKUP_RESTORE_REMOTE;
  if (!upload && !download) return null;
  if (![upload, download].every((value) => /^[\w-]+:[^/].+/.test(value ?? ''))) {
    throw new Error('Configure both rclone remotes.');
  }
  const name = path.basename(backup.file);
  const key = '/weekly/' + name;
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-remote-'));
  await chmod(temporary, 0o700);
  try {
    await copy(backup.file, upload + key, '--immutable');
    await copy(`${backup.file}.json`, `${upload}${key}.json`, '--immutable');
    const file = path.join(temporary, name);
    await copy(download + key, file);
    await copy(`${download}${key}.json`, `${file}.json`);
    await verify(file, backup.sha256);
    return new Date().toISOString();
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function sendBackupAlert(stage, details) {
  const url = process.env.BACKUP_ALERT_URL;
  if (!url) return;
  if (new URL(url).protocol !== 'https:') throw new Error('HTTPS webhook is required.');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.BACKUP_ALERT_TOKEN && { authorization: 'Bearer ' + process.env.BACKUP_ALERT_TOKEN }),
    },
    body: JSON.stringify({
      event: 'rental-backup',
      stage,
      at: new Date().toISOString(),
      ...(details ? { details } : {}),
    }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Backup alert was rejected.');
}
