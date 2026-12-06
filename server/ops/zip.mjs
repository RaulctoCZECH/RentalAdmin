import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, open, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

const MAX_UINT32 = 0xffffffff;
const UTF8_FLAG = 0x0800;

function validateZipMemberName(name) {
  if (typeof name !== 'string' || !name) throw new Error('ZIP entry name must be a non-empty string.');
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0')) {
    throw new Error(`Invalid ZIP entry name: ${name}`);
  }
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new Error(`Control character in ZIP entry name: ${name}`);
  }
  const segments = name.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Unsafe ZIP entry path: ${name}`);
  }
}

function dosDateTime(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const dosTime = ((d.getUTCHours() & 0x1f) << 11) | ((d.getUTCMinutes() & 0x3f) << 5) | ((d.getUTCSeconds() >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | (((d.getUTCMonth() + 1) & 0x0f) << 5) | (d.getUTCDate() & 0x1f);
  return { dosTime, dosDate };
}

function assertFitsZip32(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value >= MAX_UINT32) {
    throw new Error(`${label} exceeds standard 32-bit ZIP limit.`);
  }
}

async function computeFileCrcAndDeflate(sourcePath, deflatedPath) {
  let crc = 0;
  let uncompressedSize = 0;
  const deflater = zlib.createDeflateRaw({ level: 6 });
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      crc = zlib.crc32(chunk, crc);
      uncompressedSize += chunk.length;
      callback(null, chunk);
    },
  });
  await pipeline(createReadStream(sourcePath), counter, deflater, createWriteStream(deflatedPath, { mode: 0o600 }));
  const compressedSize = (await stat(deflatedPath)).size;
  return { crc: crc >>> 0, uncompressedSize, compressedSize };
}

async function writeChunk(handle, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset);
    offset += bytesWritten;
  }
}

async function copyFileIntoHandle(sourcePath, handle) {
  for await (const chunk of createReadStream(sourcePath)) {
    await writeChunk(handle, chunk);
  }
}

/**
 * Create a lossless standard ZIP archive (DEFLATE level 6 if smaller, else STORE).
 * Never alters bytes of embedded documents, images, PDFs, or PostgreSQL dumps.
 */
export async function createZipArchive(entries, destinationPath) {
  const scratchDir = await mkdtemp(path.join(tmpdir(), 'rental-zip-work-'));
  const partialPath = `${destinationPath}.${process.pid}.${Date.now()}.tmp.zip`;
  const seen = new Set();

  let outHandle;
  try {
    await chmod(scratchDir, 0o700);
    await mkdir(path.dirname(destinationPath), { recursive: true });
    outHandle = await open(partialPath, 'wx', 0o600);

    const centralRecords = [];
    let offset = 0;

    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      validateZipMemberName(entry.name);
      if (seen.has(entry.name)) {
        throw new Error(`Duplicate ZIP entry name: ${entry.name}`);
      }
      seen.add(entry.name);

      const nameBuf = Buffer.from(entry.name, 'utf8');
      const { dosTime, dosDate } = dosDateTime(entry.mtime);

      let method = 0;
      let crc = 0;
      let uncompressedSize = 0;
      let compressedSize = 0;
      let payloadBuffer = null;
      let payloadPath = null;

      if (entry.content !== undefined) {
        const raw = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(String(entry.content), 'utf8');
        uncompressedSize = raw.length;
        crc = zlib.crc32(raw) >>> 0;
        const deflated = zlib.deflateRawSync(raw, { level: 6 });
        if (deflated.length < raw.length) {
          method = 8;
          payloadBuffer = deflated;
          compressedSize = deflated.length;
        } else {
          method = 0;
          payloadBuffer = raw;
          compressedSize = raw.length;
        }
      } else if (entry.sourcePath) {
        const st = await stat(entry.sourcePath);
        if (!st.isFile()) {
          throw new Error(`ZIP source is not a regular file: ${entry.sourcePath}`);
        }
        const deflatedPath = path.join(scratchDir, `entry-${index}.def`);
        const stats = await computeFileCrcAndDeflate(entry.sourcePath, deflatedPath);
        crc = stats.crc;
        uncompressedSize = stats.uncompressedSize;
        if (stats.compressedSize < stats.uncompressedSize) {
          method = 8;
          compressedSize = stats.compressedSize;
          payloadPath = deflatedPath;
        } else {
          method = 0;
          compressedSize = stats.uncompressedSize;
          payloadPath = entry.sourcePath;
        }
      } else {
        throw new Error(`ZIP entry requires content or sourcePath: ${entry.name}`);
      }

      assertFitsZip32(uncompressedSize, `${entry.name} uncompressed size`);
      assertFitsZip32(compressedSize, `${entry.name} compressed size`);
      assertFitsZip32(offset, `${entry.name} header offset`);

      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4); // version needed: 2.0
      localHeader.writeUInt16LE(UTF8_FLAG, 6);
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(compressedSize, 18);
      localHeader.writeUInt32LE(uncompressedSize, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      await writeChunk(outHandle, localHeader);
      await writeChunk(outHandle, nameBuf);
      if (payloadBuffer !== null) {
        await writeChunk(outHandle, payloadBuffer);
      } else if (payloadPath !== null) {
        await copyFileIntoHandle(payloadPath, outHandle);
      }

      centralRecords.push({
        nameBuf,
        method,
        dosTime,
        dosDate,
        crc,
        compressedSize,
        uncompressedSize,
        localHeaderOffset: offset,
      });

      offset += 30 + nameBuf.length + compressedSize;
      assertFitsZip32(offset, 'ZIP archive offset');
    }

    const centralDirOffset = offset;
    let centralDirSize = 0;
    for (const rec of centralRecords) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(0x0314, 4); // Unix + 2.0
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(UTF8_FLAG, 8);
      header.writeUInt16LE(rec.method, 10);
      header.writeUInt16LE(rec.dosTime, 12);
      header.writeUInt16LE(rec.dosDate, 14);
      header.writeUInt32LE(rec.crc, 16);
      header.writeUInt32LE(rec.compressedSize, 20);
      header.writeUInt32LE(rec.uncompressedSize, 24);
      header.writeUInt16LE(rec.nameBuf.length, 28);
      header.writeUInt16LE(0, 30);
      header.writeUInt16LE(0, 32);
      header.writeUInt16LE(0, 34);
      header.writeUInt16LE(0, 36);
      header.writeUInt32LE((0o100600 << 16) >>> 0, 38);
      header.writeUInt32LE(rec.localHeaderOffset, 42);
      await writeChunk(outHandle, header);
      await writeChunk(outHandle, rec.nameBuf);
      centralDirSize += 46 + rec.nameBuf.length;
    }

    assertFitsZip32(centralDirOffset, 'Central directory offset');
    assertFitsZip32(centralDirSize, 'Central directory size');
    if (centralRecords.length >= 0xffff) {
      throw new Error('Too many ZIP entries for standard central directory.');
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(centralRecords.length, 8);
    eocd.writeUInt16LE(centralRecords.length, 10);
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(centralDirOffset, 16);
    eocd.writeUInt16LE(0, 20);
    await writeChunk(outHandle, eocd);
    await outHandle.sync();
    await outHandle.close();
    outHandle = undefined;

    await chmod(partialPath, 0o600);
    await rename(partialPath, destinationPath);
  } finally {
    if (outHandle) await outHandle.close().catch(() => {});
    await rm(partialPath, { force: true }).catch(() => {});
    await rm(scratchDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function readZipIndex(zipPath) {
  const fileStat = await stat(zipPath);
  if (!fileStat.isFile() || fileStat.size < 22) {
    throw new Error('Neplatný nebo neúplný ZIP archiv.');
  }
  const handle = await open(zipPath, 'r');
  try {
    const tailSize = Math.min(fileStat.size, 65557);
    const tailOffset = fileStat.size - tailSize;
    const tail = Buffer.alloc(tailSize);
    await handle.read(tail, 0, tailSize, tailOffset);

    let eocdPos = -1;
    for (let i = tailSize - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        const commentLen = tail.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailSize) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) throw new Error('Neplatný ZIP archiv: chybí EOCD záznam.');

    const diskNumber = tail.readUInt16LE(eocdPos + 4);
    const cdDisk = tail.readUInt16LE(eocdPos + 6);
    const entryCountDisk = tail.readUInt16LE(eocdPos + 8);
    const entryCountTotal = tail.readUInt16LE(eocdPos + 10);
    const cdSize = tail.readUInt32LE(eocdPos + 12);
    const cdOffset = tail.readUInt32LE(eocdPos + 16);

    if (
      diskNumber !== 0 ||
      cdDisk !== 0 ||
      entryCountDisk !== entryCountTotal ||
      entryCountTotal === 0xffff ||
      cdSize === MAX_UINT32 ||
      cdOffset === MAX_UINT32 ||
      cdOffset + cdSize > tailOffset + eocdPos
    ) {
      throw new Error('Nepodporovaný nebo poškozený ZIP centrální adresář.');
    }

    const cdBuf = Buffer.alloc(cdSize);
    await handle.read(cdBuf, 0, cdSize, cdOffset);

    const entries = [];
    const seen = new Set();
    let cursor = 0;

    for (let i = 0; i < entryCountTotal; i += 1) {
      if (cursor + 46 > cdBuf.length || cdBuf.readUInt32LE(cursor) !== 0x02014b50) {
        throw new Error('Poškozený záznam v ZIP centrálním adresáři.');
      }
      const versionMadeBy = cdBuf.readUInt16LE(cursor + 4);
      const flags = cdBuf.readUInt16LE(cursor + 8);
      const method = cdBuf.readUInt16LE(cursor + 10);
      const crc32 = cdBuf.readUInt32LE(cursor + 16);
      const compressedSize = cdBuf.readUInt32LE(cursor + 20);
      const uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
      const nameLen = cdBuf.readUInt16LE(cursor + 28);
      const extraLen = cdBuf.readUInt16LE(cursor + 30);
      const commentLen = cdBuf.readUInt16LE(cursor + 32);
      const externalAttrs = cdBuf.readUInt32LE(cursor + 38);
      const localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);

      if (cursor + 46 + nameLen + extraLen + commentLen > cdBuf.length) {
        throw new Error('Neúplný záznam v ZIP centrálním adresáři.');
      }
      const name = cdBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      validateZipMemberName(name);
      if (seen.has(name)) {
        throw new Error(`Duplicitní položka v ZIP archivu: ${name}`);
      }
      seen.add(name);

      if (flags & 0x0001) throw new Error(`Šifrovaný ZIP vstup není podporován: ${name}`);
      if (method !== 0 && method !== 8) throw new Error(`Nepodporovaná kompresní metoda (${method}) u ${name}`);
      if (compressedSize === MAX_UINT32 || uncompressedSize === MAX_UINT32 || localHeaderOffset === MAX_UINT32) {
        throw new Error(`Nepodporovaná ZIP64 položka: ${name}`);
      }
      const madeSystem = versionMadeBy >> 8;
      if (madeSystem === 3 || madeSystem === 19) {
        const unixMode = (externalAttrs >>> 16) & 0o170000;
        if (unixMode === 0o120000) {
          throw new Error(`Symbolické odkazy v ZIP archivu nejsou povoleny: ${name}`);
        }
      }

      entries.push({
        name,
        method,
        flags,
        crc32: crc32 >>> 0,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      });
      cursor += 46 + nameLen + extraLen + commentLen;
    }

    if (cursor !== cdBuf.length) {
      throw new Error('Velikost ZIP centrálního adresáře neodpovídá záznamům.');
    }
    return entries;
  } finally {
    await handle.close();
  }
}

async function resolveEntryDataSpan(handle, fileSize, entry) {
  const localHeader = Buffer.alloc(30);
  const { bytesRead } = await handle.read(localHeader, 0, 30, entry.localHeaderOffset);
  if (bytesRead !== 30 || localHeader.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Neplatná lokální hlavička ZIP pro ${entry.name}.`);
  }
  const nameLen = localHeader.readUInt16LE(26);
  const extraLen = localHeader.readUInt16LE(28);
  const localNameBuf = Buffer.alloc(nameLen);
  const nameRead = await handle.read(localNameBuf, 0, nameLen, entry.localHeaderOffset + 30);
  if (nameRead.bytesRead !== nameLen || localNameBuf.toString('utf8') !== entry.name) {
    throw new Error(`Název lokální hlavičky ZIP nesouhlasí pro ${entry.name}.`);
  }
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > fileSize) {
    throw new Error(`Data položky ${entry.name} přesahují velikost ZIP souboru.`);
  }
  return { dataStart, dataEnd };
}

function createVerificationTransform(entry) {
  let actualCrc = 0;
  let actualSize = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      actualCrc = zlib.crc32(chunk, actualCrc);
      actualSize += chunk.length;
      if (actualSize > entry.uncompressedSize) {
        callback(new Error(`Položka ${entry.name} přesahuje deklarovanou velikost.`));
        return;
      }
      callback(null, chunk);
    },
    flush(callback) {
      if (actualSize !== entry.uncompressedSize) {
        callback(new Error(`Velikost položky ${entry.name} nesouhlasí s ZIP hlavičkou.`));
        return;
      }
      if ((actualCrc >>> 0) !== entry.crc32) {
        callback(new Error(`Kontrolní součet CRC-32 položky ${entry.name} nesouhlasí.`));
        return;
      }
      callback();
    },
  });
}

export async function verifyZipEntryStream(zipPath, entry) {
  const fileStat = await stat(zipPath);
  const handle = await open(zipPath, 'r');
  try {
    const { dataStart, dataEnd } = await resolveEntryDataSpan(handle, fileStat.size, entry);
    const source = dataEnd === dataStart
      ? createEmptyReadable()
      : createReadStream(zipPath, { start: dataStart, end: dataEnd - 1 });
    const verifier = createVerificationTransform(entry);
    if (entry.method === 8) {
      await pipeline(source, zlib.createInflateRaw(), verifier);
    } else {
      await pipeline(source, verifier);
    }
  } finally {
    await handle.close();
  }
}

async function* emptyChunks() {}
function createEmptyReadable() {
  return Readable.from(emptyChunks());
}

export async function readZipEntryBuffer(zipPath, entry) {
  const fileStat = await stat(zipPath);
  const handle = await open(zipPath, 'r');
  try {
    const { dataStart, dataEnd } = await resolveEntryDataSpan(handle, fileStat.size, entry);
    const compressed = Buffer.alloc(entry.compressedSize);
    if (entry.compressedSize > 0) {
      const { bytesRead } = await handle.read(compressed, 0, entry.compressedSize, dataStart);
      if (bytesRead !== entry.compressedSize || dataEnd > fileStat.size) {
        throw new Error(`Nepodařilo se načíst položku ${entry.name} ze ZIP archivu.`);
      }
    }
    const raw = entry.method === 8 ? zlib.inflateRawSync(compressed) : compressed;
    if (raw.length !== entry.uncompressedSize) {
      throw new Error(`Velikost položky ${entry.name} nesouhlasí s ZIP hlavičkou.`);
    }
    if ((zlib.crc32(raw) >>> 0) !== entry.crc32) {
      throw new Error(`Kontrolní součet CRC-32 položky ${entry.name} nesouhlasí.`);
    }
    return raw;
  } finally {
    await handle.close();
  }
}

export async function extractZipEntryToFile(zipPath, entry, destinationPath) {
  const fileStat = await stat(zipPath);
  const handle = await open(zipPath, 'r');
  try {
    const { dataStart, dataEnd } = await resolveEntryDataSpan(handle, fileStat.size, entry);
    await mkdir(path.dirname(destinationPath), { recursive: true, mode: 0o700 });
    const source = dataEnd === dataStart
      ? createEmptyReadable()
      : createReadStream(zipPath, { start: dataStart, end: dataEnd - 1 });
    const verifier = createVerificationTransform(entry);
    const sink = createWriteStream(destinationPath, { mode: 0o600, flags: 'wx' });
    try {
      if (entry.method === 8) {
        await pipeline(source, zlib.createInflateRaw(), verifier, sink);
      } else {
        await pipeline(source, verifier, sink);
      }
    } catch (error) {
      await rm(destinationPath, { force: true }).catch(() => {});
      throw error;
    }
  } finally {
    await handle.close();
  }
}
