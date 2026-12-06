import { execFile } from 'node:child_process';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import dns from 'node:dns/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { request as requestHttps } from 'node:https';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import postgres from 'postgres';
import { encryptZipForBackup } from './backup.mjs';
import { chmod, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const copy = (...args) => exec('rclone', ['copyto', ...args, '--contimeout', '30s', '--timeout', '5m'], { timeout: 3600000 });

export const DELIVERY_CONFIG_FILE = 'backup-delivery.enc.json';
export const DELIVERY_KEY_FILE = '.backup-delivery.key';
const DELIVERY_AAD = Buffer.from('rental-backup-delivery-v1', 'utf8');
const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEFAULT_FOLDER_NAME = 'RentalAdmin Zálohy';

export class BackupDeliveryError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'BackupDeliveryError';
    this.statusCode = statusCode;
  }
}

export function defaultBackupDeliveryConfig() {
  return {
    version: 1,
    googleDrive: {
      enabled: false,
      clientId: '',
      clientSecret: '',
      folderId: '',
      folderName: DEFAULT_FOLDER_NAME,
      uploadManualBackups: false,
      connected: false,
      connectedEmail: null,
      connectedAt: null,
      refreshToken: '',
      lastUploadAt: null,
      lastUploadFilename: null,
      lastUploadFileId: null,
      lastError: null,
    },
    webhook: {
      enabled: false,
      url: '',
      token: '',
      notifyOnFailure: true,
      notifyOnSuccess: false,
      lastSentAt: null,
      lastStatus: null,
      lastError: null,
    },
  };
}

function normalizeConfig(raw) {
  const base = defaultBackupDeliveryConfig();
  const g = raw?.googleDrive ?? {};
  const w = raw?.webhook ?? {};
  return {
    version: 1,
    googleDrive: {
      enabled: Boolean(g.enabled),
      clientId: typeof g.clientId === 'string' ? g.clientId.trim() : '',
      clientSecret: typeof g.clientSecret === 'string' ? g.clientSecret.trim() : '',
      folderId: typeof g.folderId === 'string' ? g.folderId.trim() : '',
      folderName: typeof g.folderName === 'string' && g.folderName.trim() ? g.folderName.trim().slice(0, 120) : DEFAULT_FOLDER_NAME,
      uploadManualBackups: Boolean(g.uploadManualBackups),
      connected: Boolean(g.connected && typeof g.refreshToken === 'string' && g.refreshToken.trim()),
      connectedEmail: typeof g.connectedEmail === 'string' && g.connectedEmail.trim() ? g.connectedEmail.trim() : null,
      connectedAt: typeof g.connectedAt === 'string' && g.connectedAt.trim() ? g.connectedAt.trim() : null,
      refreshToken: typeof g.refreshToken === 'string' ? g.refreshToken.trim() : '',
      lastUploadAt: typeof g.lastUploadAt === 'string' && g.lastUploadAt.trim() ? g.lastUploadAt.trim() : null,
      lastUploadFilename: typeof g.lastUploadFilename === 'string' && g.lastUploadFilename.trim() ? g.lastUploadFilename.trim() : null,
      lastUploadFileId: typeof g.lastUploadFileId === 'string' && g.lastUploadFileId.trim() ? g.lastUploadFileId.trim() : null,
      lastError: typeof g.lastError === 'string' && g.lastError.trim() ? g.lastError.trim() : null,
    },
    webhook: {
      enabled: Boolean(w.enabled),
      url: typeof w.url === 'string' ? w.url.trim() : '',
      token: typeof w.token === 'string' ? w.token.trim() : '',
      notifyOnFailure: w.notifyOnFailure !== false,
      notifyOnSuccess: Boolean(w.notifyOnSuccess),
      lastSentAt: typeof w.lastSentAt === 'string' && w.lastSentAt.trim() ? w.lastSentAt.trim() : null,
      lastStatus: w.lastStatus === 'ok' || w.lastStatus === 'failed' ? w.lastStatus : null,
      lastError: typeof w.lastError === 'string' && w.lastError.trim() ? w.lastError.trim() : null,
    },
  };
}

function sanitizeErrorText(error, fallback = 'Operace se nezdařila.') {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DATABASE_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 300) || fallback;
}

async function resolveDeliveryKey(directory) {
  const envKey = process.env.BACKUP_DELIVERY_KEY;
  if (envKey) {
    const decoded = Buffer.from(envKey.trim(), 'base64');
    if (decoded.length === 32) return decoded;
    return createHash('sha256').update(envKey.trim(), 'utf8').digest();
  }
  const keyPath = path.join(directory, DELIVERY_KEY_FILE);
  try {
    const raw = (await readFile(keyPath, 'utf8')).trim();
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32) return decoded;
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  const fresh = randomBytes(32);
  try {
    await writeFile(keyPath, fresh.toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
    await chmod(keyPath, 0o600).catch(() => {});
    return fresh;
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      const existing = Buffer.from((await readFile(keyPath, 'utf8')).trim(), 'base64');
      if (existing.length === 32) return existing;
    }
    throw err;
  }
}

export async function readBackupDeliveryConfig(directory = process.env.BACKUP_DIR || '/var/lib/rental/backups') {
  const filePath = path.join(directory, DELIVERY_CONFIG_FILE);
  let rawText;
  try {
    rawText = await readFile(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return defaultBackupDeliveryConfig();
    throw err;
  }
  const envelope = JSON.parse(rawText);
  if (!envelope || typeof envelope !== 'object' || !envelope.iv || !envelope.tag || !envelope.ciphertext) {
    throw new BackupDeliveryError('Uložená konfigurace vzdálených záloh je poškozená.', 500);
  }
  const key = await resolveDeliveryKey(directory);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAAD(DELIVERY_AAD);
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return normalizeConfig(JSON.parse(plaintext));
}

export async function writeBackupDeliveryConfig(directory, nextConfig, previousConfig) {
  const client = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    return await client.begin(async tx => {
      await tx`SELECT pg_advisory_xact_lock(73190426)`;
      const latest = await readBackupDeliveryConfig(directory);
      const next = normalizeConfig(nextConfig);
      for (const section of ['googleDrive', 'webhook']) {
        if (JSON.stringify(previousConfig[section]) === JSON.stringify(next[section])) continue;
        if (JSON.stringify(previousConfig[section]) !== JSON.stringify(latest[section])) {
          throw new BackupDeliveryError('Nastavení se mezitím změnilo. Načtěte jej znovu.', 409);
        }
        latest[section] = next[section];
      }
      return writeEncryptedConfig(directory, latest);
    });
  } finally {
    await client.end();
  }
}

async function writeEncryptedConfig(directory, nextConfig) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const normalized = normalizeConfig(nextConfig);
  const key = await resolveDeliveryKey(directory);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(DELIVERY_AAD);
  const plaintext = JSON.stringify(normalized);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }, null, 2) + '\n';

  const dest = path.join(directory, DELIVERY_CONFIG_FILE);
  const tmp = `${dest}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, payload, { mode: 0o600, flag: 'wx' });
    await rename(tmp, dest);
  } finally {
    await rm(tmp, { force: true });
  }
  return normalized;
}

export function presentBackupDeliveryConfig(config, { redirectUri = '', env = process.env } = {}) {
  const normalized = normalizeConfig(config);
  const g = normalized.googleDrive;
  const w = normalized.webhook;
  const hasStoredCredentials = Boolean(g.clientId && g.clientSecret);
  const hasEnvCredentials = Boolean(env.GOOGLE_DRIVE_CLIENT_ID && env.GOOGLE_DRIVE_CLIENT_SECRET);
  return {
    redirectUri,
    googleDrive: {
      enabled: g.enabled,
      clientId: g.clientId,
      hasClientSecret: Boolean(g.clientSecret),
      usingEnvOAuthCredentials: !hasStoredCredentials && hasEnvCredentials,
      folderId: g.folderId,
      folderName: g.folderName,
      uploadManualBackups: g.uploadManualBackups,
      connected: Boolean(g.connected && g.refreshToken),
      hasRefreshToken: Boolean(g.refreshToken),
      connectedEmail: g.connectedEmail,
      connectedAt: g.connectedAt,
      lastUploadAt: g.lastUploadAt,
      lastUploadFilename: g.lastUploadFilename,
      lastUploadFileId: g.lastUploadFileId,
      lastError: g.lastError,
    },
    webhook: {
      enabled: w.enabled,
      url: w.url,
      hasToken: Boolean(w.token),
      notifyOnFailure: w.notifyOnFailure,
      notifyOnSuccess: w.notifyOnSuccess,
      lastSentAt: w.lastSentAt,
      lastStatus: w.lastStatus,
      lastError: w.lastError,
    },
    envOverrides: {
      hasEnvRclone: Boolean(env.BACKUP_REMOTE && env.BACKUP_RESTORE_REMOTE),
      hasEnvWebhook: Boolean(env.BACKUP_ALERT_URL),
    },
  };
}

function normalizeIpLiteral(host) {
  return host.replace(/^\[(.*)\]$/, '$1').toLowerCase();
}

export function isPrivateOrReservedIp(ipRaw) {
  const ip = normalizeIpLiteral(ipRaw);
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(ip.slice('::ffff:'.length));
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (/^fe[89ab]/i.test(ip)) return true;
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return false;
}

export function validateWebhookUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    throw new BackupDeliveryError('Zadejte platnou HTTPS adresu webhooku.', 400);
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new BackupDeliveryError('Adresa webhooku musí mít 1 až 1024 znaků.', 400);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BackupDeliveryError('Zadejte platnou HTTPS adresu webhooku.', 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new BackupDeliveryError('Webhook musí používat zabezpečený protokol HTTPS.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new BackupDeliveryError('Adresa webhooku nesmí obsahovat přihlašovací údaje.', 400);
  }
  const host = normalizeIpLiteral(parsed.hostname);
  if (
    !host
    || host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || isPrivateOrReservedIp(host)
  ) {
    throw new BackupDeliveryError('Adresa webhooku nesmí směřovat na lokální ani privátní síť.', 400);
  }
  return parsed.toString();
}

export async function assertPublicWebhookHost(hostname) {
  const host = normalizeIpLiteral(hostname);
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new BackupDeliveryError('Adresa webhooku nesmí směřovat na lokální ani privátní síť.', 400);
    }
    return [{ address: host, family: net.isIP(host) }];
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new BackupDeliveryError('Doménu webhooku se nepodařilo přeložit přes DNS.', 422);
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new BackupDeliveryError('Doménu webhooku se nepodařilo přeložit přes DNS.', 422);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new BackupDeliveryError('Cílová adresa webhooku se překládá na neveřejnou síť.', 400);
    }
  }
  return records;
}

async function deliverWebhookPayload({ url, token, payload, fetchImpl = globalThis.fetch }) {
  const validated = validateWebhookUrl(url);
  const body = JSON.stringify(payload);
  const headers = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(body)),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const signal = AbortSignal.timeout(15000);
  const status = fetchImpl === globalThis.fetch
    ? await sendWebhookToValidatedAddress(new URL(validated), { headers, body, signal })
    : (await fetchImpl(validated, { method: 'POST', headers, body, signal, redirect: 'error' })).status;
  if (status < 200 || status >= 300) {
    throw new BackupDeliveryError(`Webhook vrátil HTTP ${status}.`, 502);
  }
}

async function sendWebhookToValidatedAddress(url, { headers, body, signal }) {
  const records = await assertPublicWebhookHost(url.hostname);
  return new Promise((resolve, reject) => {
    const request = requestHttps(url, {
      method: 'POST',
      headers,
      signal,
      agent: false,
      lookup(_hostname, options, callback) {
        const [target] = records;
        if (options.all) callback(null, records);
        else callback(null, target.address, target.family);
      },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    });
    request.once('error', reject);
    request.end(body);
  });
}

export async function sendBackupAlert(stage, details, opts = {}) {
  const directory = opts.directory ?? process.env.BACKUP_DIR ?? '/var/lib/rental/backups';
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const envUrl = process.env.BACKUP_ALERT_URL;
  const at = new Date().toISOString();
  const payload = {
    event: 'rental-backup',
    stage,
    at,
    ...(details ? { details } : {}),
  };

  let uiWebhookUrl = null;
  let config = null;
  try {
    config = await readBackupDeliveryConfig(directory);
  } catch {
    config = null;
  }

  let primaryError = null;
  if (config?.webhook?.enabled && config.webhook.notifyOnFailure && config.webhook.url) {
    const previousConfig = structuredClone(config);
    uiWebhookUrl = config.webhook.url;
    try {
      await deliverWebhookPayload({
        url: config.webhook.url,
        token: config.webhook.token,
        payload,
        fetchImpl,
      });
      config.webhook.lastSentAt = at;
      config.webhook.lastStatus = 'ok';
      config.webhook.lastError = null;
      await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    } catch (error) {
      primaryError = error;
      config.webhook.lastSentAt = at;
      config.webhook.lastStatus = 'failed';
      config.webhook.lastError = sanitizeErrorText(error, 'Odeslání webhooku selhalo.');
      await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    }
  }

  if (envUrl && envUrl.trim() !== uiWebhookUrl) {
    if (new URL(envUrl).protocol !== 'https:') throw new Error('HTTPS webhook is required.');
    const response = await fetchImpl(envUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.BACKUP_ALERT_TOKEN && { authorization: 'Bearer ' + process.env.BACKUP_ALERT_TOKEN }),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Backup alert was rejected.');
  } else if (primaryError) {
    throw primaryError;
  }
}

export async function sendBackupSuccessAlert(summary, opts = {}) {
  const directory = opts.directory ?? process.env.BACKUP_DIR ?? '/var/lib/rental/backups';
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const config = await readBackupDeliveryConfig(directory).catch(() => null);
  if (!config?.webhook?.enabled || !config.webhook.notifyOnSuccess || !config.webhook.url) {
    return null;
  }
  const at = new Date().toISOString();
  const previousConfig = structuredClone(config);
  try {
    await deliverWebhookPayload({
      url: config.webhook.url,
      token: config.webhook.token,
      payload: {
        event: 'rental-backup',
        stage: 'success',
        status: 'ok',
        at,
        details: summary,
      },
      fetchImpl,
    });
    config.webhook.lastSentAt = at;
    config.webhook.lastStatus = 'ok';
    config.webhook.lastError = null;
    await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    return at;
  } catch (error) {
    config.webhook.lastSentAt = at;
    config.webhook.lastStatus = 'failed';
    config.webhook.lastError = sanitizeErrorText(error, 'Odeslání webhooku selhalo.');
    await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    throw error;
  }
}

export async function sendTestWebhookAlert(opts = {}) {
  const directory = opts.directory ?? process.env.BACKUP_DIR ?? '/var/lib/rental/backups';
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const config = await readBackupDeliveryConfig(directory);
  if (!config.webhook.url) {
    throw new BackupDeliveryError('Nejprve zadejte a uložte HTTPS adresu webhooku.', 400);
  }
  const at = new Date().toISOString();
  const previousConfig = structuredClone(config);
  try {
    await deliverWebhookPayload({
      url: config.webhook.url,
      token: config.webhook.token,
      payload: {
        event: 'rental-backup',
        stage: 'test',
        status: 'ok',
        at,
        details: { message: 'Testovací oznámení ze systému správy pronájmů.' },
      },
      fetchImpl,
    });
    config.webhook.lastSentAt = at;
    config.webhook.lastStatus = 'ok';
    config.webhook.lastError = null;
    const saved = await writeBackupDeliveryConfig(directory, config, previousConfig);
    return { ok: true, sentAt: at, config: saved };
  } catch (error) {
    config.webhook.lastSentAt = at;
    config.webhook.lastStatus = 'failed';
    config.webhook.lastError = sanitizeErrorText(error, 'Testovací webhook se nepodařilo doručit.');
    await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    throw error;
  }
}

export function resolveGoogleOAuthCredentials(config, env = process.env) {
  const storedId = config?.googleDrive?.clientId?.trim() ?? '';
  const storedSecret = config?.googleDrive?.clientSecret?.trim() ?? '';
  if (storedId && storedSecret) {
    return { clientId: storedId, clientSecret: storedSecret, source: 'stored' };
  }
  const envId = env.GOOGLE_DRIVE_CLIENT_ID?.trim() ?? '';
  const envSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() ?? '';
  if (envId && envSecret) {
    return { clientId: envId, clientSecret: envSecret, source: 'env' };
  }
  return null;
}

export function buildGoogleDriveAuthUrl({ clientId, redirectUri, state }) {
  if (!clientId || !redirectUri || !state) {
    throw new BackupDeliveryError('Chybí údaje pro zahájení propojení s Google Diskem.', 400);
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_DRIVE_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  return url.toString();
}

function escapeDriveQueryValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function googleApiJson(url, options, fetchImpl, fallbackMessage) {
  const response = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(30000),
  });
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (!response.ok) {
    const oauthErr = json?.error;
    if (oauthErr === 'invalid_grant') {
      throw new BackupDeliveryError('Přístup ke Google Disku vypršel nebo byl odvolán. Propojte účet znovu.', 401);
    }
    const apiMsg = json?.error_description || json?.error?.message || (typeof oauthErr === 'string' ? oauthErr : '');
    throw new BackupDeliveryError(apiMsg ? `${fallbackMessage} (${apiMsg})` : fallbackMessage, response.status >= 400 && response.status < 500 ? 400 : 502);
  }
  return json;
}

export async function refreshGoogleAccessToken(config, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const creds = resolveGoogleOAuthCredentials(config, env);
  if (!creds) {
    throw new BackupDeliveryError('Chybí OAuth Client ID a Client Secret pro Google Disk.', 400);
  }
  const refreshToken = config?.googleDrive?.refreshToken?.trim();
  if (!refreshToken) {
    throw new BackupDeliveryError('Účet Google Disku není propojený.', 400);
  }
  const body = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const data = await googleApiJson(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    fetchImpl,
    'Nepodařilo se obnovit přístup ke Google Disku',
  );
  if (!data?.access_token) {
    throw new BackupDeliveryError('Google nevrátil přístupový token.', 502);
  }
  return data.access_token;
}

export async function ensureGoogleDriveFolder(accessToken, config, { fetchImpl = globalThis.fetch } = {}) {
  const configuredId = config?.googleDrive?.folderId?.trim();
  const desiredName = config?.googleDrive?.folderName?.trim() || DEFAULT_FOLDER_NAME;

  if (configuredId) {
    const existing = await googleApiJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(configuredId)}?fields=id,name,mimeType,trashed`,
      { headers: { authorization: `Bearer ${accessToken}` } },
      fetchImpl,
      'Zadanou složku na Google Disku se nepodařilo ověřit',
    );
    if (!existing?.id || existing.trashed || existing.mimeType !== 'application/vnd.google-apps.folder') {
      throw new BackupDeliveryError('Zadané ID na Google Disku není platná aktivní složka.', 400);
    }
    return { folderId: existing.id, folderName: existing.name || desiredName };
  }

  const query = `name = '${escapeDriveQueryValue(desiredName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=1&spaces=drive`;
  const found = await googleApiJson(
    searchUrl,
    { headers: { authorization: `Bearer ${accessToken}` } },
    fetchImpl,
    'Nepodařilo se vyhledat složku na Google Disku',
  );
  if (Array.isArray(found?.files) && found.files[0]?.id) {
    return { folderId: found.files[0].id, folderName: found.files[0].name || desiredName };
  }

  const created = await googleApiJson(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        name: desiredName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    },
    fetchImpl,
    'Nepodařilo se vytvořit složku na Google Disku',
  );
  if (!created?.id) {
    throw new BackupDeliveryError('Google Disk nevrátil ID vytvořené složky.', 502);
  }
  return { folderId: created.id, folderName: created.name || desiredName };
}

export async function exchangeGoogleDriveCode({
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  code,
  redirectUri,
  fetchImpl = globalThis.fetch,
  env = process.env,
}) {
  if (!code || typeof code !== 'string' || !code.trim()) {
    throw new BackupDeliveryError('Chybí autorizační kód od Googlu.', 400);
  }
  const config = await readBackupDeliveryConfig(directory);
  const previousConfig = structuredClone(config);
  const creds = resolveGoogleOAuthCredentials(config, env);
  if (!creds) {
    throw new BackupDeliveryError('Nejprve zadejte a uložte OAuth Client ID a Client Secret.', 400);
  }
  const body = new URLSearchParams({
    code: code.trim(),
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const tokenData = await googleApiJson(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    fetchImpl,
    'Autorizaci u Googlu se nepodařilo dokončit',
  );

  const refreshToken = (typeof tokenData?.refresh_token === 'string' && tokenData.refresh_token.trim())
    || config.googleDrive.refreshToken;
  if (!refreshToken) {
    throw new BackupDeliveryError('Google nevrátil obnovovací token (refresh token). Odeberte přístup aplikace ve svém účtu Google a zkuste propojení znovu.', 400);
  }

  const accessToken = tokenData?.access_token;
  if (!accessToken) {
    throw new BackupDeliveryError('Google nevrátil přístupový token.', 502);
  }

  const about = await googleApiJson(
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
    { headers: { authorization: `Bearer ${accessToken}` } },
    fetchImpl,
    'Nepodařilo se načíst informace o účtu Google Disku',
  );
  const folder = await ensureGoogleDriveFolder(accessToken, config, { fetchImpl });

  config.googleDrive.enabled = true;
  config.googleDrive.connected = true;
  config.googleDrive.refreshToken = refreshToken;
  config.googleDrive.connectedEmail = about?.user?.emailAddress || about?.user?.displayName || null;
  config.googleDrive.connectedAt = new Date().toISOString();
  config.googleDrive.folderId = folder.folderId;
  config.googleDrive.folderName = folder.folderName;
  config.googleDrive.lastError = null;

  return writeBackupDeliveryConfig(directory, config, previousConfig);
}

export async function testGoogleDriveConnection({
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  const config = await readBackupDeliveryConfig(directory);
  const previousConfig = structuredClone(config);
  try {
    const accessToken = await refreshGoogleAccessToken(config, { fetchImpl, env });
    const about = await googleApiJson(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
      { headers: { authorization: `Bearer ${accessToken}` } },
      fetchImpl,
      'Nepodařilo se ověřit účet Google Disku',
    );
    const folder = await ensureGoogleDriveFolder(accessToken, config, { fetchImpl });
    const testedAt = new Date().toISOString();
    config.googleDrive.connected = true;
    config.googleDrive.connectedEmail = about?.user?.emailAddress || config.googleDrive.connectedEmail;
    config.googleDrive.folderId = folder.folderId;
    config.googleDrive.folderName = folder.folderName;
    config.googleDrive.lastError = null;
    const saved = await writeBackupDeliveryConfig(directory, config, previousConfig);
    return {
      ok: true,
      email: saved.googleDrive.connectedEmail,
      folderId: folder.folderId,
      folderName: folder.folderName,
      testedAt,
      config: saved,
    };
  } catch (error) {
    config.googleDrive.lastError = sanitizeErrorText(error, 'Ověření připojení ke Google Disku selhalo.');
    await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    throw error;
  }
}

async function computeFileDigests(filePath) {
  const sha = createHash('sha256');
  const md5 = createHash('md5');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => {
      sha.update(chunk);
      md5.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return {
    sha256: sha.digest('hex'),
    md5: md5.digest('hex'),
  };
}

export async function uploadBackupToGoogleDrive(options) {
  if (!options.filePath.endsWith('.zip')) return uploadEncryptedBackup(options);
  const key = process.env.BACKUP_KEY_FILE
    ? (await readFile(process.env.BACKUP_KEY_FILE, 'utf8')).trim()
    : process.env.BACKUP_KEY;
  if (!key) throw new BackupDeliveryError('Pro vzdálenou kopii zálohy chybí šifrovací klíč záloh.', 503);

  if (options.expectedSha256 && (await computeFileDigests(options.filePath)).sha256 !== options.expectedSha256.toLowerCase()) {
    throw new BackupDeliveryError('Kontrolní součet zálohy před nahráním na Google Disk nesouhlasí.', 422);
  }
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-drive-encrypted-'));
  const encryptedFile = path.join(temporary, 'archive.backup');
  const filename = (options.filename || path.basename(options.filePath)).replace(/\.zip$/, '.backup');
  try {
    await encryptZipForBackup({ file: options.filePath, destination: encryptedFile, key });
    return await uploadEncryptedBackup({ ...options, filePath: encryptedFile, filename, expectedSha256: undefined });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function uploadEncryptedBackup({
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  filePath,
  filename,
  expectedSha256,
  verifyDownloaded,
  fetchImpl = globalThis.fetch,
  env = process.env,
}) {
  const config = await readBackupDeliveryConfig(directory);
  const previousConfig = structuredClone(config);
  if (!config.googleDrive.connected || !config.googleDrive.refreshToken) {
    throw new BackupDeliveryError('Google Disk není propojený.', 400);
  }
  const targetName = filename || path.basename(filePath);
  if (!filePath.endsWith('.backup')) throw new BackupDeliveryError('Vzdálená záloha musí být šifrovaná.', 422);
  const fileStat = await stat(filePath);
  if (!fileStat.isFile() || fileStat.size <= 0) {
    throw new BackupDeliveryError('Soubor zálohy pro nahrání na Google Disk neexistuje.', 404);
  }
  const digests = await computeFileDigests(filePath);
  if (expectedSha256 && expectedSha256.toLowerCase() !== digests.sha256) {
    throw new BackupDeliveryError('Kontrolní součet zálohy před nahráním na Google Disk nesouhlasí.', 422);
  }

  try {
    const accessToken = await refreshGoogleAccessToken(config, { fetchImpl, env });
    const folder = await ensureGoogleDriveFolder(accessToken, config, { fetchImpl });

    const initRes = await fetchImpl(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,sha256Checksum,md5Checksum',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json; charset=UTF-8',
          'x-upload-content-type': 'application/octet-stream',
          'x-upload-content-length': String(fileStat.size),
        },
        body: JSON.stringify({
          name: targetName,
          parents: [folder.folderId],
          appProperties: { sha256: digests.sha256 },
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!initRes.ok) {
      const errBody = await initRes.text().catch(() => '');
      throw new BackupDeliveryError(`Nepodařilo se zahájit nahrávání na Google Disk (${initRes.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`, 502);
    }
    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl || !/^https:\/\//i.test(uploadUrl)) {
      throw new BackupDeliveryError('Google Disk nevrátil platnou adresu pro nahrání souboru.', 502);
    }

    const bytes = await readFile(filePath);
    const putRes = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(bytes.length),
      },
      body: bytes,
      signal: AbortSignal.timeout(120000),
    });
    const uploaded = await putRes.json().catch(() => null);
    if (!putRes.ok || !uploaded?.id) {
      throw new BackupDeliveryError(`Nahrávání zálohy na Google Disk selhalo (${putRes.status}).`, 502);
    }
    if (uploaded.size != null && Number(uploaded.size) !== bytes.length) {
      throw new BackupDeliveryError('Velikost zálohy nahrané na Google Disk nesouhlasí s místním souborem.', 502);
    }
    if (uploaded.sha256Checksum && String(uploaded.sha256Checksum).toLowerCase() !== digests.sha256) {
      throw new BackupDeliveryError('Kontrolní součet SHA-256 nahrané zálohy nesouhlasí.', 502);
    }
    if (!uploaded.sha256Checksum && uploaded.md5Checksum && String(uploaded.md5Checksum).toLowerCase() !== digests.md5) {
      throw new BackupDeliveryError('Kontrolní součet MD5 nahrané zálohy nesouhlasí.', 502);
    }

    if (!uploaded.sha256Checksum && !uploaded.md5Checksum) {
      throw new BackupDeliveryError('Google Disk nevrátil kontrolní součet zálohy.', 502);
    }
    if (verifyDownloaded) {
      const temporary = await mkdtemp(path.join(tmpdir(), 'rental-drive-verify-'));
      try {
        const response = await fetchImpl(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(String(uploaded.id))}?alt=media`,
          { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(120000) },
        );
        if (!response.ok || !response.body) {
          throw new BackupDeliveryError('Vzdálenou zálohu se nepodařilo stáhnout k ověření obnovy.', 502);
        }
        const downloaded = path.join(temporary, 'remote.backup');
        await pipeline(Readable.fromWeb(response.body), createWriteStream(downloaded, { mode: 0o600 }));
        await verifyDownloaded(downloaded, digests.sha256);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }

    const uploadedAt = new Date().toISOString();
    config.googleDrive.folderId = folder.folderId;
    config.googleDrive.folderName = folder.folderName;
    config.googleDrive.lastUploadAt = uploadedAt;
    config.googleDrive.lastUploadFilename = targetName;
    config.googleDrive.lastUploadFileId = String(uploaded.id);
    config.googleDrive.lastError = null;
    const saved = await writeBackupDeliveryConfig(directory, config, previousConfig);

    return {
      ok: true,
      id: String(uploaded.id),
      name: String(uploaded.name || targetName),
      size: bytes.length,
      sha256: digests.sha256,
      folderId: folder.folderId,
      folderName: folder.folderName,
      uploadedAt,
      config: saved,
    };
  } catch (error) {
    config.googleDrive.lastError = sanitizeErrorText(error, 'Nahrání zálohy na Google Disk selhalo.');
    await writeBackupDeliveryConfig(directory, config, previousConfig).catch(() => {});
    throw error;
  }
}

export async function disconnectGoogleDrive({
  directory = process.env.BACKUP_DIR || '/var/lib/rental/backups',
  fetchImpl = globalThis.fetch,
} = {}) {
  const config = await readBackupDeliveryConfig(directory);
  const previousConfig = structuredClone(config);
  const existingRefresh = config.googleDrive.refreshToken;
  if (existingRefresh) {
    const body = new URLSearchParams({ token: existingRefresh });
    await fetchImpl('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    }).catch(() => {});
  }
  config.googleDrive.enabled = false;
  config.googleDrive.connected = false;
  config.googleDrive.connectedEmail = null;
  config.googleDrive.connectedAt = null;
  config.googleDrive.refreshToken = '';
  config.googleDrive.lastError = null;
  return writeBackupDeliveryConfig(directory, config, previousConfig);
}

export async function verifyRemoteBackup(backup, verify, opts = {}) {
  const directory = opts.directory ?? process.env.BACKUP_DIR ?? '/var/lib/rental/backups';
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  let verifiedAny = false;

  const upload = process.env.BACKUP_REMOTE;
  const download = process.env.BACKUP_RESTORE_REMOTE;
  if (upload || download) {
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
      verifiedAny = true;
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  const config = await readBackupDeliveryConfig(directory).catch(() => null);
  if (config?.googleDrive?.enabled && config.googleDrive.connected && config.googleDrive.refreshToken) {
    await uploadBackupToGoogleDrive({
      directory,
      filePath: backup.file,
      filename: path.basename(backup.file),
      expectedSha256: backup.sha256,
      verifyDownloaded: verify,
      fetchImpl,
    });
    verifiedAny = true;
  }

  return verifiedAny ? new Date().toISOString() : null;
}
