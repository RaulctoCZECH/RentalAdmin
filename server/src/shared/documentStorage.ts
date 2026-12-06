/** Sdílená klasifikace odkazů dokumentů (bez Node závislostí pro použití i na frontendu). */
export const ATTACHMENTS_BACKUP_LOCK_KEY = 73190423;

export type DocumentUrlClassification =
  | { kind: 'embedded' }
  | { kind: 'external_url'; url: string; host: string }
  | { kind: 'managed'; storagePath: string; archivePath: string }
  | { kind: 'invalid_managed'; reason: string };

export function isValidManagedStoragePath(storagePath: string): boolean {
  if (typeof storagePath !== 'string' || !storagePath) return false;
  if (storagePath.startsWith('/') || storagePath.includes('\\') || storagePath.includes('\0')) return false;
  if (/[\x00-\x1f\x7f?#]/.test(storagePath)) return false;
  const segments = storagePath.split('/');
  return segments.length > 0 && segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function classifyDocumentUrl(fileUrl: string): DocumentUrlClassification {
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
