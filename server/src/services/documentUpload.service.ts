import path from 'node:path';
import { documentValidationError, MAX_DOCUMENT_BYTES } from '../shared/documentPolicy.js';
import { classifyDocumentUrl } from '../shared/documentStorage.js';
import { PaymentError } from './payment.service.js';

const formats = {
  '.pdf': { mime: 'application/pdf', matches: (bytes: Buffer) => bytes.subarray(0, 5).toString('latin1') === '%PDF-' },
  '.jpg': { mime: 'image/jpeg', matches: (bytes: Buffer) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  '.png': { mime: 'image/png', matches: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  '.gif': { mime: 'image/gif', matches: (bytes: Buffer) => /^(GIF87a|GIF89a)$/.test(bytes.subarray(0, 6).toString('latin1')) },
  '.webp': { mime: 'image/webp', matches: (bytes: Buffer) => bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP' },
  '.avif': { mime: 'image/avif', matches: (bytes: Buffer) => {
    const boxSize = bytes.length >= 16 ? bytes.readUInt32BE(0) : 0;
    if (boxSize < 16 || boxSize > bytes.length || bytes.subarray(4, 8).toString('latin1') !== 'ftyp') return false;
    const isAvif = (offset: number) => /^(avif|avis)$/.test(bytes.subarray(offset, offset + 4).toString('latin1'));
    if (isAvif(8)) return true;
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
      if (isAvif(offset)) return true;
    }
    return false;
  } },
};

export function validateDocumentUpload(file: {
  fileName: string;
  fileUrl: string;
  mimeType?: string;
  fileSizeBytes?: number;
}) {
  if (file.fileName.length > 255 || /[\x00-\x1f\x7f]/.test(file.fileName)) {
    throw new PaymentError('Neplatný název souboru.', 400);
  }
  if (file.mimeType != null && typeof file.mimeType !== 'string') {
    throw new PaymentError('Neplatný typ souboru.', 400);
  }
  const error = documentValidationError(file);
  if (error) throw new PaymentError(error, 400);

  const classified = classifyDocumentUrl(file.fileUrl);
  const extension = path.extname(file.fileName).toLowerCase();
  const formatKey = extension === '.jpeg' ? '.jpg' : extension;
  const format = formats[formatKey as keyof typeof formats];
  if (!format || (file.mimeType && file.mimeType.toLowerCase() !== format.mime)) {
    throw new PaymentError('Typ souboru neodpovídá jeho příponě.', 400);
  }
  if (classified.kind === 'external_url') {
    return { bytes: null, extension, mimeType: format.mime, fileSizeBytes: file.fileSizeBytes ?? null };
  }
  if (classified.kind !== 'embedded') {
    throw new PaymentError('Předejte soubor nebo platný externí odkaz.', 400);
  }
  const data = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(file.fileUrl);
  if (!data || data[1].toLowerCase() !== format.mime || data[2].length % 4 !== 0) {
    throw new PaymentError('Obsah souboru neodpovídá jeho typu.', 400);
  }
  const bytes = Buffer.from(data[2], 'base64');
  if (bytes.length <= 0 || bytes.length > MAX_DOCUMENT_BYTES || !format.matches(bytes) ||
    (file.fileSizeBytes != null && file.fileSizeBytes !== bytes.length)) {
    throw new PaymentError('Obsah nebo velikost souboru neodpovídá zadaným údajům.', 400);
  }
  return { bytes, extension, mimeType: format.mime, fileSizeBytes: bytes.length };
}
