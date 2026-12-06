import { lstat } from 'node:fs/promises';
import path from 'node:path';

/** PostgreSQL shared/exclusive advisory lock key coordinating backup attachment staging with managed file deletions. */
export const ATTACHMENTS_BACKUP_LOCK_KEY = 73190423;

export function isValidManagedStoragePath(storagePath) {
  if (typeof storagePath !== 'string' || !storagePath) return false;
  if (storagePath.startsWith('/') || storagePath.includes('\\') || storagePath.includes('\0')) return false;
  if (/[\x00-\x1f\x7f?#]/.test(storagePath)) return false;
  const segments = storagePath.split('/');
  return segments.length > 0 && segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function classifyDocumentUrl(fileUrl) {
  if (typeof fileUrl !== 'string' || !fileUrl.trim()) {
    return { kind: 'invalid_managed', reason: 'Chybí odkaz na soubor.' };
  }
  const trimmed = fileUrl.trim();
  if (/^data:/i.test(trimmed)) {
    return { kind: 'embedded' };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return { kind: 'external_url', url: trimmed, host: parsed.host };
      }
    } catch {
      return { kind: 'invalid_managed', reason: 'Neplatná externí URL adresa.' };
    }
    return { kind: 'invalid_managed', reason: 'Nepodporovaný protokol externí URL.' };
  }
  if (trimmed.startsWith('/uploads/')) {
    const storagePath = trimmed.slice('/uploads/'.length);
    if (!isValidManagedStoragePath(storagePath)) {
      return { kind: 'invalid_managed', reason: 'Neplatná cesta ke spravovanému souboru.' };
    }
    return {
      kind: 'managed',
      storagePath,
      archivePath: `attachments/${storagePath}`,
    };
  }
  return { kind: 'invalid_managed', reason: 'Nepodporovaný odkaz dokumentu mimo spravované úložiště.' };
}

export function resolveManagedAttachmentPath(attachmentsDir, storagePath) {
  if (typeof attachmentsDir !== 'string' || !attachmentsDir.trim()) {
    throw new Error('ATTACHMENTS_DIR must be configured.');
  }
  if (!isValidManagedStoragePath(storagePath)) {
    throw new Error(`Invalid managed attachment path: ${String(storagePath)}`);
  }
  const root = path.resolve(attachmentsDir);
  const fullPath = path.resolve(root, storagePath);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new Error('Managed attachment path escapes ATTACHMENTS_DIR.');
  }
  return { root, fullPath };
}

export async function assertSafeRegularFile(attachmentsDir, storagePath) {
  const { root, fullPath } = resolveManagedAttachmentPath(attachmentsDir, storagePath);
  let rootStat;
  try {
    rootStat = await lstat(root);
  } catch {
    throw new Error(`Úložiště příloh (${root}) není dostupné.`);
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`Úložiště příloh (${root}) není platný adresář.`);
  }

  const segments = storagePath.split('/');
  let cursor = root;
  for (let i = 0; i < segments.length; i += 1) {
    cursor = path.join(cursor, segments[i]);
    const st = await lstat(cursor);
    if (st.isSymbolicLink()) {
      throw new Error(`Cesta k příloze obsahuje symbolický odkaz (${storagePath}).`);
    }
    if (i < segments.length - 1) {
      if (!st.isDirectory()) {
        throw new Error(`Neplatná adresářová struktura přílohy (${storagePath}).`);
      }
    } else if (!st.isFile()) {
      throw new Error(`Příloha není běžný soubor (${storagePath}).`);
    }
  }

  const finalStat = await lstat(fullPath);
  return { fullPath, size: finalStat.size };
}
