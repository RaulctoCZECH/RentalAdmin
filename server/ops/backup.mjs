import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { execFile, spawn } from 'node:child_process';
import postgres from 'postgres';
import dotenv from 'dotenv';
import { ATTACHMENTS_BACKUP_LOCK_KEY, assertSafeRegularFile, classifyDocumentUrl, isValidManagedStoragePath, resolveManagedAttachmentPath } from './attachments.mjs';
import { currentScheduleSlot, RETAIN_ENCRYPTED_BACKUPS } from './backup-status.mjs';
import { createZipArchive, extractZipEntryToFile, readZipEntryBuffer, readZipIndex } from './zip.mjs';

const MAGIC_V1 = Buffer.from('RENTALBK1');
const MAGIC_V2 = Buffer.from('RENTALBK2');
export const LEGACY_ZIP_FORMAT = 'rental-pg-zip-v1';
export const FULL_ZIP_FORMAT = 'rental-full-zip-v2';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const APP_VERSION = typeof pkg?.version === 'string' ? pkg.version : '1.0.0';

export class MissingAttachmentsError extends Error {
  constructor(missingAttachments) {
    const preview = missingAttachments
      .slice(0, 5)
      .map((item) => `${item.fileName} (${item.fileUrl}: ${item.reason})`)
      .join('; ');
    const suffix = missingAttachments.length > 5 ? ` a dalších ${missingAttachments.length - 5}` : '';
    super(`Chybí nebo nelze přečíst spravované přílohy (${missingAttachments.length}): ${preview}${suffix}`);
    this.name = 'MissingAttachmentsError';
    this.stage = 'attachments';
    this.missingAttachments = missingAttachments;
  }
}

export class BackupValidationError extends Error {
  constructor(message, { code = 'INVALID_BACKUP', missingFiles = [] } = {}) {
    super(message);
    this.name = 'BackupValidationError';
    this.code = code;
    this.missingFiles = missingFiles;
  }
}

function keyOf(key) {
  const bytes = Buffer.from(key || '', 'base64');
  if (bytes.length !== 32) throw new Error('BACKUP_KEY must be a base64 encoded random 32-byte key stored separately from backups.');
  return bytes;
}

function pgEnvironment(databaseUrl) {
  const url = new URL(databaseUrl);
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(url.searchParams.has('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode') } : {}),
  };
}

function client(tool, args, databaseUrl) {
  const env = pgEnvironment(databaseUrl);
  const container = process.env.PG_CLIENT_CONTAINER;
  const command = container ? 'docker' : tool;
  const arguments_ = container
    ? ['exec', '-i', ...['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE'].flatMap((name) => env[name] === undefined ? [] : ['-e', name]), container, tool, ...args]
    : args;
  const child = spawn(command, arguments_, { env, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.resume(); // Do not print connection details or database contents.
  const done = new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(`${tool} could not start; install PostgreSQL client tools or configure PG_CLIENT_CONTAINER.`)));
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`${tool} failed with exit code ${code}.`)));
  });
  done.catch(() => {});
  return { child, done };
}

async function checksum(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function copyFileAndDigest(sourcePath, destinationPath) {
  await mkdir(path.dirname(destinationPath), { recursive: true, mode: 0o700 });
  const digest = createHash('sha256');
  let bytes = 0;
  const out = createWriteStream(destinationPath, { mode: 0o600, flags: 'wx' });
  try {
    for await (const chunk of createReadStream(sourcePath)) {
      digest.update(chunk);
      bytes += chunk.length;
      if (!out.write(chunk)) {
        await new Promise((resolve, reject) => {
          out.once('drain', resolve);
          out.once('error', reject);
        });
      }
    }
    await new Promise((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
  } catch (err) {
    out.destroy();
    await rm(destinationPath, { force: true }).catch(() => {});
    throw err;
  }
  return { bytes, sha256: digest.digest('hex') };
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

async function snapshotSchemaAndDocuments(query) {
  const migrationRows = await query`SELECT tag, hash FROM drizzle.audit_migrations ORDER BY tag`;
  const migrationsHash = createHash('sha256')
    .update(migrationRows.map((row) => `${row.tag}:${row.hash}`).join('\n'))
    .digest('hex');

  const [ppd] = await query`SELECT
    count(*)::int AS total,
    count(receipt_snapshot)::int AS with_snapshot,
    count(*) FILTER (WHERE receipt_snapshot ? 'items')::int AS with_items
    FROM bank_transactions WHERE payment_type = 'cash'`;

  const [vpd] = await query`SELECT
    count(*)::int AS total,
    count(receipt_snapshot)::int AS with_snapshot
    FROM customer_credit_ledger WHERE entry_type = 'refund'`;

  const documentRows = await query`SELECT
    id, customer_id, rental_id, file_name, file_url, file_size_bytes, mime_type, document_type, description, uploaded_at, created_at
    FROM documents ORDER BY id`;

  return {
    schemaVersion: {
      migrationCount: migrationRows.length,
      latestMigration: migrationRows.at(-1)?.tag ?? null,
      migrationsHash,
    },
    generatedDocuments: {
      ppd: {
        total: ppd.total,
        withSnapshot: ppd.with_snapshot,
        withItems: ppd.with_items,
        regeneratedFromDb: true,
      },
      vpd: {
        total: vpd.total,
        withSnapshot: vpd.with_snapshot,
        regeneratedFromDb: true,
      },
    },
    documentRows,
  };
}

async function readMagic(filePath) {
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(MAGIC_V1.length);
    const { bytesRead } = await handle.read(header, 0, MAGIC_V1.length, 0);
    if (bytesRead < MAGIC_V1.length) return null;
    if (header.equals(MAGIC_V2)) return 2;
    if (header.equals(MAGIC_V1)) return 1;
    return null;
  } finally {
    await handle.close();
  }
}

async function encryptFile(sourcePath, destinationPath, key, magicBuffer) {
  const encryptionKey = keyOf(key);
  const partial = `${destinationPath}.${process.pid}.${Date.now()}.partial`;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  try {
    await writeFile(partial, Buffer.concat([magicBuffer, iv]), { mode: 0o600, flag: 'wx' });
    await pipeline(createReadStream(sourcePath), cipher, createWriteStream(partial, { flags: 'a', mode: 0o600 }));
    const handle = await open(partial, 'a');
    try {
      await handle.write(cipher.getAuthTag());
      await handle.sync();
    } finally {
      await handle.close();
    }
    await chmod(partial, 0o600);
    await rename(partial, destinationPath);
  } catch (error) {
    await rm(partial, { force: true }).catch(() => {});
    throw error;
  }
}

async function decryptArchive(file, plain, key) {
  const size = (await stat(file)).size;
  const version = await readMagic(file);
  if (!version) throw new Error('Unknown or incomplete backup format.');
  const magicLen = version === 2 ? MAGIC_V2.length : MAGIC_V1.length;
  const handle = await open(file, 'r');
  const header = Buffer.alloc(magicLen + 12);
  const tag = Buffer.alloc(16);
  try {
    await handle.read(header, 0, header.length, 0);
    await handle.read(tag, 0, 16, size - 16);
  } finally {
    await handle.close();
  }
  if (size < header.length + 17) throw new Error('Unknown or incomplete backup format.');
  const decipher = createDecipheriv('aes-256-gcm', keyOf(key), header.subarray(magicLen));
  decipher.setAuthTag(tag);
  // Authenticate the entire archive before extracting or creating any target.
  await pipeline(
    createReadStream(file, { start: header.length, end: size - 17 }),
    decipher,
    createWriteStream(plain, { mode: 0o600, flags: 'wx' }),
  );
  return version;
}

export async function verifyZipIntegrity(zipPath) {
  const entries = await readZipIndex(zipPath);
  const entryMap = new Map(entries.map((entry) => [entry.name, entry]));
  const manifestEntry = entryMap.get('manifest.json');
  const dumpEntry = entryMap.get('database.dump');
  if (!manifestEntry || !dumpEntry) {
    throw new Error('Unknown ZIP backup format.');
  }

  let manifest;
  try {
    const rawManifest = await readZipEntryBuffer(zipPath, manifestEntry);
    manifest = JSON.parse(rawManifest.toString('utf8'));
  } catch {
    throw new Error('Unknown ZIP backup format.');
  }

  if (manifest.format === LEGACY_ZIP_FORMAT) {
    const names = entries.map((e) => e.name).sort();
    if (names.length !== 2 || names[0] !== 'database.dump' || names[1] !== 'manifest.json') {
      throw new Error('Unknown ZIP backup format.');
    }
    const temp = await mkdtemp(path.join(tmpdir(), 'rental-verify-'));
    try {
      const dumpOut = path.join(temp, 'database.dump');
      await extractZipEntryToFile(zipPath, dumpEntry, dumpOut);
      const dumpBytes = (await stat(dumpOut)).size;
      const dumpSha = await checksum(dumpOut);
      if (dumpBytes !== manifest.bytes || dumpSha !== manifest.sha256) {
        throw new Error('Archive checksum or size differs from the manifest.');
      }
      return {
        manifest,
        zipBytes: (await stat(zipPath)).size,
        zipSha256: await checksum(zipPath),
        verifiedAt: new Date().toISOString(),
      };
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }

  if (manifest.format !== FULL_ZIP_FORMAT) {
    throw new Error('Unknown ZIP backup format.');
  }

  if (!manifest.database || manifest.database.path !== 'database.dump' || !Array.isArray(manifest.attachments)) {
    throw new Error('Unknown ZIP backup format.');
  }

  const expectedByArchivePath = new Map();
  for (const item of manifest.attachments) {
    if (!item || typeof item.archivePath !== 'string' || !item.archivePath.startsWith('attachments/')) {
      throw new Error('Unknown ZIP backup format.');
    }
    const prev = expectedByArchivePath.get(item.archivePath);
    if (prev) {
      if (prev.bytes !== item.bytes || prev.sha256 !== item.sha256) {
        throw new Error('ZIP manifest contains conflicting checksums for an attachment.');
      }
    } else {
      expectedByArchivePath.set(item.archivePath, { bytes: item.bytes, sha256: item.sha256 });
    }
  }

  const expectedNames = new Set(['manifest.json', 'database.dump', ...expectedByArchivePath.keys()]);
  if (entries.length !== expectedNames.size || entries.some((e) => !expectedNames.has(e.name))) {
    throw new Error('Unknown ZIP backup format.');
  }

  const temp = await mkdtemp(path.join(tmpdir(), 'rental-verify-'));
  try {
    const dumpOut = path.join(temp, 'database.dump');
    await extractZipEntryToFile(zipPath, dumpEntry, dumpOut);
    const dumpBytes = (await stat(dumpOut)).size;
    const dumpSha = await checksum(dumpOut);
    if (dumpBytes !== manifest.database.bytes || dumpSha !== manifest.database.sha256) {
      throw new Error('Archive checksum or size differs from the manifest.');
    }

    let idx = 0;
    for (const [archivePath, expected] of expectedByArchivePath.entries()) {
      const zipEntry = entryMap.get(archivePath);
      if (!zipEntry) {
        throw new Error(`Missing attachment in ZIP archive: ${archivePath}`);
      }
      const checkFile = path.join(temp, `att-${idx}.bin`);
      idx += 1;
      await extractZipEntryToFile(zipPath, zipEntry, checkFile);
      const actualBytes = (await stat(checkFile)).size;
      const actualSha = await checksum(checkFile);
      if (actualBytes !== expected.bytes || actualSha !== expected.sha256) {
        throw new Error(`Attachment checksum or size differs from the manifest (${archivePath}).`);
      }
      await rm(checkFile, { force: true });
    }

    return {
      manifest,
      zipBytes: (await stat(zipPath)).size,
      zipSha256: await checksum(zipPath),
      verifiedAt: new Date().toISOString(),
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function queryCurrentSchemaVersion(databaseUrl) {
  const conn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const migrationRows = await conn`SELECT tag FROM drizzle.audit_migrations ORDER BY tag`;
    return {
      migrationCount: migrationRows.length,
      latestMigration: migrationRows.at(-1)?.tag ?? null,
    };
  } finally {
    await conn.end().catch(() => {});
  }
}

export async function inspectBackupZip({ zipPath, databaseUrl }) {
  let entries;
  try {
    entries = await readZipIndex(zipPath);
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    throw new BackupValidationError(
      /[áčďéěíňóřšťúůýž]/i.test(raw) ? raw : 'Nahraný soubor není platný ZIP archiv.',
      { code: 'INVALID_ZIP' },
    );
  }

  const entryMap = new Map(entries.map((entry) => [entry.name, entry]));
  const manifestEntry = entryMap.get('manifest.json');
  const dumpEntry = entryMap.get('database.dump');
  if (!manifestEntry || !dumpEntry) {
    throw new BackupValidationError('Archiv neobsahuje požadovaný manifest zálohy nebo databázový dump.', {
      code: 'MISSING_REQUIRED_ENTRIES',
    });
  }

  let manifest;
  try {
    const rawManifest = await readZipEntryBuffer(zipPath, manifestEntry);
    manifest = JSON.parse(rawManifest.toString('utf8'));
  } catch {
    throw new BackupValidationError('Manifest zálohy v archivu je poškozený nebo nečitelný.', {
      code: 'INVALID_MANIFEST',
    });
  }

  const format = manifest?.format;
  if (format !== FULL_ZIP_FORMAT && format !== LEGACY_ZIP_FORMAT) {
    throw new BackupValidationError('Archiv nemá podporovaný formát zálohy této aplikace.', {
      code: 'UNSUPPORTED_FORMAT',
    });
  }

  const isV2 = format === FULL_ZIP_FORMAT;
  if (isV2) {
    if (
      manifest.formatVersion !== 2 ||
      !manifest.database ||
      manifest.database.path !== 'database.dump' ||
      !Number.isSafeInteger(manifest.database.bytes) ||
      typeof manifest.database.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(manifest.database.sha256) ||
      !Array.isArray(manifest.attachments)
    ) {
      throw new BackupValidationError('Manifest zálohy je neúplný nebo má neplatnou strukturu.', {
        code: 'INVALID_MANIFEST',
      });
    }

    const missingFiles = [];
    for (const item of manifest.attachments) {
      if (
        !item ||
        typeof item.storagePath !== 'string' ||
        !isValidManagedStoragePath(item.storagePath) ||
        item.archivePath !== `attachments/${item.storagePath}` ||
        !Number.isSafeInteger(item.bytes) ||
        typeof item.sha256 !== 'string' ||
        !/^[0-9a-f]{64}$/i.test(item.sha256)
      ) {
        throw new BackupValidationError('Manifest zálohy obsahuje neplatný záznam spravované přílohy.', {
          code: 'INVALID_MANIFEST',
        });
      }
      if (!entryMap.has(item.archivePath)) {
        missingFiles.push(item.fileName ? `${item.fileName} (${item.archivePath})` : item.archivePath);
      }
    }
    if (missingFiles.length > 0) {
      const preview = missingFiles.slice(0, 5).join(', ');
      const suffix = missingFiles.length > 5 ? ` a dalších ${missingFiles.length - 5}` : '';
      throw new BackupValidationError(`V archivu chybí deklarované přílohy (${missingFiles.length}): ${preview}${suffix}.`, {
        code: 'MISSING_ARCHIVE_ATTACHMENTS',
        missingFiles,
      });
    }
  } else {
    if (!Number.isSafeInteger(manifest.bytes) || typeof manifest.sha256 !== 'string' || !manifest.counts) {
      throw new BackupValidationError('Manifest staršího ZIP archivu je neúplný.', {
        code: 'INVALID_MANIFEST',
      });
    }
  }

  const archiveMigrationCount = isV2
    ? (Number.isSafeInteger(manifest.schemaVersion?.migrationCount)
      ? manifest.schemaVersion.migrationCount
      : Number.isSafeInteger(manifest.counts?.migrations)
        ? manifest.counts.migrations
        : null)
    : (Number.isSafeInteger(manifest.counts?.migrations) ? manifest.counts.migrations : null);

  if (archiveMigrationCount === null || archiveMigrationCount <= 0) {
    throw new BackupValidationError('V manifestu chybí informace o verzi databázového schématu.', {
      code: 'INCOMPATIBLE_SCHEMA',
    });
  }

  if (databaseUrl) {
    const currentSchema = await queryCurrentSchemaVersion(databaseUrl);
    if (archiveMigrationCount > currentSchema.migrationCount) {
      throw new BackupValidationError(
        `Archiv pochází z novější verze databázového schématu (${archiveMigrationCount} migrací), než podporuje tato verze aplikace (${currentSchema.migrationCount} migrací).`,
        { code: 'INCOMPATIBLE_SCHEMA' },
      );
    }
  }

  let verified;
  try {
    verified = await verifyZipIntegrity(zipPath);
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    if (/[áčďéěíňóřšťúůýž]/i.test(raw)) {
      throw new BackupValidationError(raw, { code: 'CHECKSUM_MISMATCH' });
    }
    if (/checksum or size differs/i.test(raw)) {
      throw new BackupValidationError('Kontrolní součet SHA-256 nebo velikost souborů v archivu nesouhlasí s manifestem.', {
        code: 'CHECKSUM_MISMATCH',
      });
    }
    if (/Missing attachment/i.test(raw)) {
      throw new BackupValidationError('V archivu chybí některý z deklarovaných souborů příloh.', {
        code: 'MISSING_ARCHIVE_ATTACHMENTS',
      });
    }
    if (/conflicting checksums/i.test(raw)) {
      throw new BackupValidationError('Manifest archivu obsahuje rozporné kontrolní součty příloh.', {
        code: 'INVALID_MANIFEST',
      });
    }
    throw new BackupValidationError('Archiv nelze ověřit: neplatný nebo nekompatibilní obsah ZIP souboru.', {
      code: 'INVALID_BACKUP',
    });
  }

  return {
    format,
    formatVersion: isV2 ? 2 : 1,
    createdAt: typeof manifest.createdAt === 'string' && Number.isFinite(Date.parse(manifest.createdAt)) ? manifest.createdAt : null,
    appVersion: typeof manifest.appVersion === 'string' ? manifest.appVersion : null,
    schemaVersion: isV2
      ? {
          migrationCount: archiveMigrationCount,
          latestMigration: typeof manifest.schemaVersion?.latestMigration === 'string' ? manifest.schemaVersion.latestMigration : null,
        }
      : { migrationCount: archiveMigrationCount, latestMigration: null },
    compatible: true,
    zipBytes: verified.zipBytes,
    zipSha256: verified.zipSha256,
    verifiedAt: verified.verifiedAt,
    databaseBytes: isV2 ? manifest.database.bytes : manifest.bytes,
    databaseSha256: isV2 ? manifest.database.sha256 : manifest.sha256,
    managedAttachments: isV2 ? manifest.attachments.length : 0,
    embeddedAttachments: isV2 ? (manifest.embeddedAttachments?.count ?? 0) : null,
    externalUrls: isV2 ? (manifest.externalUrls?.count ?? 0) : 0,
    counts: manifest.counts ?? null,
  };
}

async function stageAndBuildFullZip({
  databaseUrl,
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  createdAtDate,
  slotKey = null,
  onAttachmentsStaged,
  destinationZipPath,
}) {
  const createdAtIso = createdAtDate.toISOString();
  const staging = await mkdtemp(path.join(tmpdir(), 'rental-bk-stage-'));
  await chmod(staging, 0o700);
  const stagingFilesDir = path.join(staging, 'attachments');
  const stagingDumpPath = path.join(staging, 'database.dump');

  const lockConn = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  const source = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let lockHeld = false;
  let dump;

  try {
    await lockConn`SELECT pg_advisory_lock_shared(${ATTACHMENTS_BACKUP_LOCK_KEY})`;
    lockHeld = true;

    let counts;
    let extra;
    const attachmentEntries = [];
    const externalUrls = [];
    const missingAttachments = [];
    const stagedByStoragePath = new Map();
    let embeddedCount = 0;

    await source.begin('isolation level repeatable read read only', async (tx) => {
      const [snapshot] = await tx`SELECT pg_export_snapshot() AS id`;
      counts = await snapshotCounts(tx);
      extra = await snapshotSchemaAndDocuments(tx);

      for (const doc of extra.documentRows) {
        const classified = classifyDocumentUrl(doc.file_url);
        if (classified.kind === 'embedded') {
          embeddedCount += 1;
          continue;
        }
        if (classified.kind === 'external_url') {
          externalUrls.push({
            documentId: doc.id,
            customerId: doc.customer_id,
            rentalId: doc.rental_id ?? null,
            documentType: doc.document_type,
            fileName: doc.file_name,
            host: classified.host,
            url: classified.url,
          });
          continue;
        }
        if (classified.kind === 'invalid_managed') {
          missingAttachments.push({
            documentId: doc.id,
            customerId: doc.customer_id,
            rentalId: doc.rental_id ?? null,
            fileName: doc.file_name,
            fileUrl: doc.file_url,
            storagePath: null,
            reason: classified.reason,
          });
          continue;
        }

        let staged = stagedByStoragePath.get(classified.storagePath);
        if (!staged) {
          try {
            const safe = await assertSafeRegularFile(attachmentsDir, classified.storagePath);
            const stagedPath = path.join(stagingFilesDir, classified.storagePath);
            const copied = await copyFileAndDigest(safe.fullPath, stagedPath);
            staged = {
              storagePath: classified.storagePath,
              archivePath: classified.archivePath,
              stagedPath,
              bytes: copied.bytes,
              sha256: copied.sha256,
            };
            stagedByStoragePath.set(classified.storagePath, staged);
          } catch (err) {
            const code = err && typeof err === 'object' ? err.code : undefined;
            const rawMessage = err instanceof Error ? err.message : '';
            const safeReason = code === 'ENOENT'
              ? 'Soubor v úložišti chybí.'
              : (code === 'EACCES' || code === 'EPERM')
                ? 'Soubor nelze přečíst (oprávnění).'
                : rawMessage.includes(attachmentsDir)
                  ? `Soubor v úložišti není dostupný (${classified.storagePath}).`
                  : (rawMessage || 'Soubor nelze přečíst.');
            missingAttachments.push({
              documentId: doc.id,
              customerId: doc.customer_id,
              rentalId: doc.rental_id ?? null,
              fileName: doc.file_name,
              fileUrl: doc.file_url,
              storagePath: classified.storagePath,
              reason: safeReason,
            });
            continue;
          }
        }

        attachmentEntries.push({
          documentId: doc.id,
          customerId: doc.customer_id,
          rentalId: doc.rental_id ?? null,
          documentType: doc.document_type,
          fileName: doc.file_name,
          mimeType: doc.mime_type ?? null,
          fileUrl: doc.file_url,
          storagePath: classified.storagePath,
          archivePath: classified.archivePath,
          bytes: staged.bytes,
          sha256: staged.sha256,
        });
      }

      if (missingAttachments.length > 0) {
        throw new MissingAttachmentsError(missingAttachments);
      }

      if (typeof onAttachmentsStaged === 'function') {
        await onAttachmentsStaged();
      }

      await lockConn`SELECT pg_advisory_unlock_shared(${ATTACHMENTS_BACKUP_LOCK_KEY})`;
      lockHeld = false;

      dump = client('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--snapshot', snapshot.id], databaseUrl);
      await Promise.all([
        pipeline(dump.child.stdout, createWriteStream(stagingDumpPath, { mode: 0o600, flags: 'wx' })),
        dump.done,
      ]);
    });

    const dumpBytes = (await stat(stagingDumpPath)).size;
    const dumpSha256 = await checksum(stagingDumpPath);

    const manifest = {
      format: FULL_ZIP_FORMAT,
      formatVersion: 2,
      createdAt: createdAtIso,
      slotKey,
      appVersion: APP_VERSION,
      schemaVersion: extra.schemaVersion,
      database: {
        path: 'database.dump',
        format: 'postgresql-custom',
        bytes: dumpBytes,
        sha256: dumpSha256,
      },
      counts,
      embeddedAttachments: {
        count: embeddedCount,
        sha256: counts.embedded_attachments_sha256,
        storedInDatabaseDump: true,
      },
      attachments: attachmentEntries,
      externalUrls: {
        count: externalUrls.length,
        downloadedAutomatically: false,
        items: externalUrls,
      },
      generatedDocuments: extra.generatedDocuments,
    };

    const sortedStaged = [...stagedByStoragePath.values()].sort((a, b) => a.archivePath.localeCompare(b.archivePath));
    const zipEntries = [
      { name: 'manifest.json', content: Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'), mtime: createdAtDate },
      { name: 'database.dump', sourcePath: stagingDumpPath, mtime: createdAtDate },
      ...sortedStaged.map((item) => ({ name: item.archivePath, sourcePath: item.stagedPath, mtime: createdAtDate })),
    ];

    await createZipArchive(zipEntries, destinationZipPath);
    const verifiedZip = await verifyZipIntegrity(destinationZipPath);

    return {
      createdAtIso,
      manifest,
      verifiedZip,
      counts,
      schemaVersion: extra.schemaVersion,
      attachmentEntries,
      embeddedCount,
      externalUrls,
    };
  } catch (error) {
    dump?.child.kill();
    throw error;
  } finally {
    if (lockHeld) {
      await lockConn`SELECT pg_advisory_unlock_shared(${ATTACHMENTS_BACKUP_LOCK_KEY})`.catch(() => {});
    }
    await source.end().catch(() => {});
    await lockConn.end().catch(() => {});
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

export async function createDatabaseDumpBackup({ databaseUrl, destination }) {
  if (!databaseUrl || !path.isAbsolute(destination)) {
    throw new Error('DATABASE_URL and an absolute destination path are required.');
  }
  await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const partial = `${destination}.${process.pid}.${Date.now()}.tmp.dump`;
  const dump = client('pg_dump', ['--format=custom', '--no-owner', '--no-acl'], databaseUrl);
  try {
    await Promise.all([
      pipeline(dump.child.stdout, createWriteStream(partial, { mode: 0o600, flags: 'wx' })),
      dump.done,
    ]);
    await chmod(partial, 0o600);
    await rename(partial, destination);
    return { file: destination, bytes: (await stat(destination)).size };
  } catch (error) {
    dump.child.kill();
    await rm(partial, { force: true }).catch(() => {});
    throw error;
  }
}

export async function createManualZipBackup({
  databaseUrl,
  directory,
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  now = new Date(),
  onAttachmentsStaged,
}) {
  if (!databaseUrl || !path.isAbsolute(directory)) {
    throw new Error('DATABASE_URL and an absolute BACKUP_DIR are required.');
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);

  const createdAtDate = now instanceof Date ? now : new Date(now);
  const stamp = createdAtDate.toISOString().replace(/[:.]/g, '-');
  const filename = `rental-manual-${stamp}-${randomBytes(4).toString('hex')}.zip`;
  const destination = path.join(directory, filename);
  const partial = `${destination}.${process.pid}.${Date.now()}.tmp.zip`;

  try {
    const built = await stageAndBuildFullZip({
      databaseUrl,
      attachmentsDir,
      createdAtDate,
      slotKey: null,
      onAttachmentsStaged,
      destinationZipPath: partial,
    });
    await chmod(partial, 0o600);
    await rename(partial, destination);
    return {
      file: destination,
      filename,
      createdAt: built.createdAtIso,
      bytes: built.verifiedZip.zipBytes,
      sha256: built.verifiedZip.zipSha256,
      verifiedAt: built.verifiedZip.verifiedAt,
      manifest: built.manifest,
      counts: built.counts,
      schemaVersion: built.schemaVersion,
      managedAttachments: built.attachmentEntries.length,
      embeddedAttachments: built.embeddedCount,
      externalUrls: built.externalUrls.length,
    };
  } catch (error) {
    await rm(partial, { force: true }).catch(() => {});
    await rm(destination, { force: true }).catch(() => {});
    throw error;
  }
}

export async function createBackup({
  databaseUrl,
  directory,
  key,
  attachmentsDir = process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
  now = new Date(),
  retain = RETAIN_ENCRYPTED_BACKUPS,
  retainDays = false,
  prune = false,
  onAttachmentsStaged,
}) {
  keyOf(key);
  if (!databaseUrl || !path.isAbsolute(directory)) {
    throw new Error('DATABASE_URL and an absolute BACKUP_DIR are required.');
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);

  const createdAtDate = now instanceof Date ? now : new Date(now);
  const createdAtIso = createdAtDate.toISOString();
  const slotKey = currentScheduleSlot(createdAtDate.getTime()).slotKey;
  const stamp = createdAtIso.replace(/[:.]/g, '-');
  const filename = `rental-${stamp}-${randomBytes(4).toString('hex')}.backup`;
  const destination = path.join(directory, filename);

  const staging = await mkdtemp(path.join(tmpdir(), 'rental-bk-enc-'));
  await chmod(staging, 0o700);
  const stagingZipPath = path.join(staging, 'bundle.zip');

  try {
    const built = await stageAndBuildFullZip({
      databaseUrl,
      attachmentsDir,
      createdAtDate,
      slotKey,
      onAttachmentsStaged,
      destinationZipPath: stagingZipPath,
    });

    await encryptFile(stagingZipPath, destination, key, MAGIC_V2);

    const metadata = {
      format: 'rental-aes256gcm-v2',
      manifestFormat: FULL_ZIP_FORMAT,
      createdAt: createdAtIso,
      slotKey,
      appVersion: APP_VERSION,
      schemaVersion: built.schemaVersion,
      bytes: (await stat(destination)).size,
      sha256: await checksum(destination),
      zipBytes: built.verifiedZip.zipBytes,
      zipSha256: built.verifiedZip.zipSha256,
      counts: built.counts,
      managedAttachments: built.attachmentEntries.length,
      embeddedAttachments: built.embeddedCount,
      externalUrls: built.externalUrls.length,
    };
    await writeFile(`${destination}.json`, JSON.stringify(metadata, null, 2) + '\n', { mode: 0o600, flag: 'wx' });

    if (prune) {
      const files = (await readdir(directory)).filter((name) => /^rental-.*\.backup$/.test(name)).sort().reverse();
      const retainedDays = new Set([...new Set(files.map((name) => name.slice(7, 17)))].slice(0, Math.max(1, retain)));
      const expired = retainDays ? files.filter((name) => !retainedDays.has(name.slice(7, 17))) : files.slice(Math.max(1, retain));
      for (const old of expired) {
        await rm(path.join(directory, old), { force: true });
        await rm(path.join(directory, `${old}.json`), { force: true });
      }
    }

    return { file: destination, ...metadata, manifest: built.manifest };
  } catch (error) {
    await rm(destination, { force: true }).catch(() => {});
    await rm(`${destination}.json`, { force: true }).catch(() => {});
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function readEncryptedBackupMetadata(file, version) {
  try {
    return JSON.parse(await readFile(`${file}.json`, 'utf8'));
  } catch (error) {
    // V2 has an authenticated ZIP with its own manifest. A Drive copy can be
    // recovered as a single file while older formats still need the sidecar.
    if (error?.code === 'ENOENT' && version === 2) return null;
    throw error;
  }
}

export async function encryptZipForBackup({ file, destination, key }) {
  await encryptFile(file, destination, key, MAGIC_V2);
}

export async function createDownloadZip({ file, key, destination }) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-zip-'));
  const partial = `${destination}.${process.pid}.${Date.now()}.tmp.zip`;
  try {
    await chmod(temporary, 0o700);
    const version = await readMagic(file);
    const metadata = await readEncryptedBackupMetadata(file, version);
    if (metadata && await checksum(file) !== metadata.sha256) {
      throw new Error('Encrypted archive checksum mismatch.');
    }

    if (version === 2 || metadata?.format === 'rental-aes256gcm-v2') {
      await decryptArchive(file, partial, key);
      const actualSize = (await stat(partial)).size;
      const actualSha = await checksum(partial);
      if ((metadata?.zipBytes != null && actualSize !== metadata.zipBytes) || (metadata?.zipSha256 && actualSha !== metadata.zipSha256)) {
        throw new Error('Decrypted ZIP archive checksum or size mismatch.');
      }
      await verifyZipIntegrity(partial);
      await chmod(partial, 0o600);
      await rename(partial, destination);
      return;
    }

    const plain = path.join(temporary, 'database.dump');
    await decryptArchive(file, plain, key);
    const manifestBuffer = Buffer.from(
      JSON.stringify({
        format: LEGACY_ZIP_FORMAT,
        createdAt: metadata.createdAt,
        counts: metadata.counts,
        bytes: (await stat(plain)).size,
        sha256: await checksum(plain),
      }),
      'utf8',
    );
    await createZipArchive(
      [
        { name: 'database.dump', sourcePath: plain },
        { name: 'manifest.json', content: manifestBuffer },
      ],
      partial,
    );
    await chmod(partial, 0o600);
    await rename(partial, destination);
  } finally {
    await rm(partial, { force: true }).catch(() => {});
    await rm(temporary, { recursive: true, force: true }).catch(() => {});
  }
}

export async function restoreBackup({ databaseUrl, file, database, key, expectedSha256, attachmentsDir }) {
  if (!/^(audit_restore_|restore_)[a-z0-9_]+$/.test(database)) {
    throw new Error('Restore requires a new database named audit_restore_* or restore_*; an existing database is never overwritten.');
  }
  const temporary = await mkdtemp(path.join(tmpdir(), 'rental-restore-'));
  await chmod(temporary, 0o700);
  const plainDump = path.join(temporary, 'database.dump');
  const decryptedZip = path.join(temporary, 'backup.zip');
  const admin = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  let createdDb = false;
  let createdAttachmentsDir = false;
  let resolvedAttachmentsDir = null;

  try {
    let metadata;
    let zipSourcePath = null;

    if (file.endsWith('.zip')) {
      const verified = await verifyZipIntegrity(file);
      metadata = verified.manifest;
      if (expectedSha256 && expectedSha256 !== verified.zipSha256 && expectedSha256 !== (metadata.database?.sha256 ?? metadata.sha256)) {
        throw new Error('Archive checksum or size differs from the manifest.');
      }
      zipSourcePath = file;
    } else {
      const version = await readMagic(file);
      const fileMeta = await readEncryptedBackupMetadata(file, version);
      const actualSha = await checksum(file);
      if ((fileMeta && (fileMeta.bytes !== (await stat(file)).size || fileMeta.sha256 !== actualSha))
        || (expectedSha256 && expectedSha256 !== actualSha)) {
        throw new Error('Archive checksum or size differs from the manifest.');
      }
      if (version === 2 || fileMeta?.format === 'rental-aes256gcm-v2') {
        await decryptArchive(file, decryptedZip, key);
        const zipSize = (await stat(decryptedZip)).size;
        const zipSha = await checksum(decryptedZip);
        if ((fileMeta?.zipBytes != null && zipSize !== fileMeta.zipBytes) || (fileMeta?.zipSha256 && zipSha !== fileMeta.zipSha256)) {
          throw new Error('Archive checksum or size differs from the manifest.');
        }
        const verified = await verifyZipIntegrity(decryptedZip);
        metadata = verified.manifest;
        zipSourcePath = decryptedZip;
      } else {
        await decryptArchive(file, plainDump, key);
        metadata = fileMeta;
      }
    }

    const isV2 = metadata.format === FULL_ZIP_FORMAT;
    const expectedManaged = isV2 && Array.isArray(metadata.attachments) ? metadata.attachments : [];

    if (isV2 && (expectedManaged.length > 0 || attachmentsDir)) {
      if (!attachmentsDir || !path.isAbsolute(attachmentsDir)) {
        throw new Error('Restore requires an absolute target attachments directory outside live storage.');
      }
      resolvedAttachmentsDir = path.resolve(attachmentsDir);
      if (process.env.ATTACHMENTS_DIR && resolvedAttachmentsDir === path.resolve(process.env.ATTACHMENTS_DIR)) {
        throw new Error('Restore attachments target matches live ATTACHMENTS_DIR; refusing to overwrite live storage.');
      }
      try {
        const existingEntries = await readdir(resolvedAttachmentsDir);
        if (existingEntries.length > 0) {
          throw new Error('Restore attachments target already exists and is not empty; refusing to overwrite it.');
        }
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          createdAttachmentsDir = true;
        } else {
          throw err;
        }
      }
    }

    if (zipSourcePath) {
      const entries = await readZipIndex(zipSourcePath);
      const dumpEntry = entries.find((e) => e.name === 'database.dump');
      if (!dumpEntry) throw new Error('Unknown ZIP backup format.');
      await extractZipEntryToFile(zipSourcePath, dumpEntry, plainDump);
      const dumpBytes = (await stat(plainDump)).size;
      const dumpSha = await checksum(plainDump);
      const expectedBytes = isV2 ? metadata.database.bytes : metadata.bytes;
      const expectedDumpSha = isV2 ? metadata.database.sha256 : metadata.sha256;
      if (dumpBytes !== expectedBytes || dumpSha !== expectedDumpSha) {
        throw new Error('Archive checksum or size differs from the manifest.');
      }
    }

    const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${database}`;
    if (existing.length) throw new Error('Restore target already exists; refusing to overwrite it.');
    await admin.unsafe(`CREATE DATABASE ${database}`);
    createdDb = true;

    const target = new URL(databaseUrl);
    target.pathname = `/${database}`;
    const restore = client(
      'pg_restore',
      ['--dbname', database, '--single-transaction', '--exit-on-error', '--no-owner', '--no-acl'],
      target.toString(),
    );
    restore.child.stdout.resume();
    await Promise.all([pipeline(createReadStream(plainDump), restore.child.stdin), restore.done]);

    let restoredAttachmentsCount = 0;
    if (isV2 && resolvedAttachmentsDir) {
      await mkdir(resolvedAttachmentsDir, { recursive: true, mode: 0o700 });
      const entries = await readZipIndex(zipSourcePath);
      const entryMap = new Map(entries.map((e) => [e.name, e]));
      const seenStoragePaths = new Map();

      for (const att of expectedManaged) {
        if (seenStoragePaths.has(att.storagePath)) continue;
        const zipEntry = entryMap.get(att.archivePath);
        if (!zipEntry) {
          throw new Error(`Missing attachment in ZIP archive: ${att.archivePath}`);
        }
        const { fullPath } = resolveManagedAttachmentPath(resolvedAttachmentsDir, att.storagePath);
        await extractZipEntryToFile(zipSourcePath, zipEntry, fullPath);
        const actualBytes = (await stat(fullPath)).size;
        const actualSha = await checksum(fullPath);
        if (actualBytes !== att.bytes || actualSha !== att.sha256) {
          throw new Error(`Restored attachment checksum mismatch: ${att.storagePath}`);
        }
        seenStoragePaths.set(att.storagePath, { fullPath, bytes: actualBytes, sha256: actualSha });
        restoredAttachmentsCount += 1;
      }
    }

    const restored = postgres(target.toString(), { max: 1, onnotice: () => {} });
    let counts;
    try {
      await restored`UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS NULL`;
      counts = await snapshotCounts(restored);
      const required = ['customers', 'payments', 'schedules', 'documents', 'migrations', 'credit', 'received', 'allocated'];
      if (
        !required.every((field) => Object.hasOwn(metadata.counts, field)) ||
        !Object.entries(metadata.counts).every(([field, value]) => counts[field] === value)
      ) {
        throw new Error('Restored totals differ from the database snapshot.');
      }

      if (isV2) {
        const expectedByDocId = new Map(expectedManaged.map((item) => [item.documentId, item]));
        const restoredDocs = await restored`SELECT id, file_url, file_name FROM documents ORDER BY id`;
        for (const doc of restoredDocs) {
          const classified = classifyDocumentUrl(doc.file_url);
          if (classified.kind === 'managed') {
            const manifestItem = expectedByDocId.get(doc.id);
            if (!manifestItem || manifestItem.storagePath !== classified.storagePath) {
              throw new Error(`Restored document record mismatch for ${doc.id}`);
            }
            const safe = await assertSafeRegularFile(resolvedAttachmentsDir, classified.storagePath);
            if (safe.size !== manifestItem.bytes || (await checksum(safe.fullPath)) !== manifestItem.sha256) {
              throw new Error(`Restored attachment verification failed for ${doc.id}`);
            }
          }
        }
      }
    } finally {
      await restored.end();
    }

    return {
      database,
      ...counts,
      format: metadata.format ?? LEGACY_ZIP_FORMAT,
      ...(resolvedAttachmentsDir ? { attachmentsDir: resolvedAttachmentsDir } : {}),
      restoredAttachmentsCount,
      externalUrlsCount: isV2 ? (metadata.externalUrls?.count ?? 0) : 0,
      sessionsRevoked: true,
    };
  } catch (error) {
    if (createdDb) {
      await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`).catch(() => {});
    }
    if (createdAttachmentsDir && resolvedAttachmentsDir) {
      await rm(resolvedAttachmentsDir, { recursive: true, force: true }).catch(() => {});
    }
    const msg = error instanceof Error ? error.message : '';
    const safeMsg = /already exists|format|checksum|size differs|totals differ|document record mismatch|attachment verification failed|attachments target|refusing to overwrite|Missing attachment|CRC|symlink|symbolick|vyskytuje|nesouhlas/i.test(msg)
      ? msg
      : 'Restore verification failed; no existing database was modified.';
    throw new Error(safeMsg);
  } finally {
    await admin.end().catch(() => {});
    await rm(temporary, { recursive: true, force: true }).catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ path: new URL('../.env', import.meta.url), quiet: true });
  try {
    const [operation, file, arg3, arg4] = process.argv.slice(2);
    let result = null;
    if (operation === 'backup') {
      result = await createBackup({
        databaseUrl: process.env.DATABASE_URL,
        directory: process.env.BACKUP_DIR || '/var/lib/rental/backups',
        key: process.env.BACKUP_KEY,
        attachmentsDir: process.env.ATTACHMENTS_DIR || '/var/lib/rental/attachments',
        prune: true,
      });
    } else if (operation === 'restore') {
      if (!file) throw new Error('Usage: backup.mjs restore <backup-file> [new-database] [new-attachments-dir]');
      result = await restoreBackup({
        databaseUrl: process.env.DATABASE_URL,
        file,
        database: arg3 || `audit_restore_${Date.now()}`,
        key: process.env.BACKUP_KEY,
        attachmentsDir: arg4 || process.env.RESTORE_ATTACHMENTS_DIR,
      });
    } else if (operation === 'verify') {
      if (!file) throw new Error('Usage: backup.mjs verify <zip-file>');
      result = await verifyZipIntegrity(file);
    }
    if (!result) {
      throw new Error('Usage: backup.mjs backup | restore <backup-file> [new-database] [new-attachments-dir] | verify <zip-file>');
    }
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
