export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.avif';
const allowedMime = /^(application\/pdf|image\/(jpeg|png|gif|webp|avif))$/i;
export function documentValidationError(file: { fileName: string; fileUrl?: string; mimeType?: string; fileSizeBytes?: number }): string | null {
  if (!/\.(pdf|jpe?g|png|gif|webp|avif)$/i.test(file.fileName)) return 'Povoleny jsou PDF a obrázky (JPG, PNG, GIF, WebP, AVIF).';
  if (file.mimeType && !allowedMime.test(file.mimeType)) return 'Nepodporovaný typ souboru. Povoleny jsou PDF a obrázky.';
  if (file.fileSizeBytes != null && (!Number.isFinite(file.fileSizeBytes) || file.fileSizeBytes < 0 || file.fileSizeBytes > MAX_DOCUMENT_BYTES)) return 'Soubor smí mít nejvýše 10 MB.';
  if (file.fileUrl?.startsWith('data:')) {
    const data = /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(file.fileUrl);
    if (!data || !allowedMime.test(data[1])) return 'Nepodporovaný obsah dokumentu.';
    const size = Math.floor(data[2].length * 3 / 4) - (data[2].endsWith('==') ? 2 : data[2].endsWith('=') ? 1 : 0);
    if (size > MAX_DOCUMENT_BYTES) return 'Soubor smí mít nejvýše 10 MB.';
  }
  return null;
}
