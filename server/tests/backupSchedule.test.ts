import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { access, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { unzipSync } from '../../node_modules/fflate/esm/index.mjs';
import { classifyDocumentUrl as classifyTs, isValidManagedStoragePath as validTs } from '../src/shared/documentStorage.js';
import {
  currentScheduleSlot as slotTs,
  inferBackupKind as kindTs,
  isValidBackupZipName as validZipTs,
  nextScheduledBackupAt as nextTs,
  pragueLocalToUtc as toUtcTs,
} from '../src/shared/backupSchedule.js';

const exec = promisify(execFile);

test('Europe/Prague Monday 04:00 schedule handles winter, summer, DST spring-forward, fall-back and year boundary', async () => {
  const {
    currentScheduleSlot,
    nextScheduledBackupAt,
    pragueLocalToUtc,
    weeklyBackupDue,
  } = await import('../ops/backup-status.mjs');

  // Winter (CET = UTC+1): Monday 2026-11-30 04:00 Prague === 03:00Z
  const justBeforeWinter = Date.parse('2026-11-30T02:59:59.000Z');
  const exactWinter = Date.parse('2026-11-30T03:00:00.000Z');
  assert.equal(pragueLocalToUtc(2026, 11, 30, 4, 0, 0), exactWinter);
  assert.equal(currentScheduleSlot(justBeforeWinter).slotKey, '2026-11-23');
  assert.equal(nextScheduledBackupAt(justBeforeWinter), '2026-11-30T03:00:00.000Z');
  assert.equal(currentScheduleSlot(exactWinter).slotKey, '2026-11-30');
  assert.equal(nextScheduledBackupAt(exactWinter), '2026-12-07T03:00:00.000Z');

  // Spring forward DST (2026-03-29): Monday 2026-03-30 04:00 CEST === 02:00Z
  const sundayAfterSpringDst = Date.parse('2026-03-29T12:00:00.000Z');
  assert.equal(currentScheduleSlot(sundayAfterSpringDst).slotKey, '2026-03-23');
  assert.equal(currentScheduleSlot(sundayAfterSpringDst).scheduledAt, '2026-03-23T03:00:00.000Z');
  assert.equal(nextScheduledBackupAt(sundayAfterSpringDst), '2026-03-30T02:00:00.000Z');

  // Summer (CEST = UTC+2): Monday 2026-07-06 04:00 Prague === 02:00Z
  const beforeSummer = Date.parse('2026-07-06T01:59:59.000Z');
  const exactSummer = Date.parse('2026-07-06T02:00:00.000Z');
  assert.equal(currentScheduleSlot(beforeSummer).slotKey, '2026-06-29');
  assert.equal(nextScheduledBackupAt(beforeSummer), '2026-07-06T02:00:00.000Z');
  assert.equal(currentScheduleSlot(exactSummer).slotKey, '2026-07-06');

  // Fall back DST (2026-10-25): Monday 2026-10-26 04:00 CET === 03:00Z
  const mondayBeforeFallDst = Date.parse('2026-10-19T02:00:00.000Z');
  assert.equal(currentScheduleSlot(mondayBeforeFallDst).slotKey, '2026-10-19');
  assert.equal(nextScheduledBackupAt(mondayBeforeFallDst), '2026-10-26T03:00:00.000Z');

  // Year boundary
  const dec28 = Date.parse('2026-12-28T03:00:00.000Z');
  assert.equal(nextScheduledBackupAt(dec28), '2027-01-04T03:00:00.000Z');

  // Weekly due evaluation
  const prevState = {
    filename: 'rental-2026-11-23T03-00-01-000Z-aaaa1111.zip',
    slotKey: '2026-11-23',
    createdAt: '2026-11-23T03:00:01.000Z',
  };
  assert.equal(weeklyBackupDue(prevState, justBeforeWinter), false);
  assert.equal(weeklyBackupDue(prevState, exactWinter), true);
  assert.equal(weeklyBackupDue({ filename: 'rental-2026-11-30T03-00-01-000Z-bbbb2222.zip', slotKey: '2026-11-30', createdAt: '2026-11-30T03:00:01.000Z' }, exactWinter + 60_000), false);
  assert.equal(weeklyBackupDue({}, exactWinter), true);

  // Parity between ops ESM and shared TypeScript schedule utilities
  for (const ts of [justBeforeWinter, exactWinter, sundayAfterSpringDst, beforeSummer, exactSummer, mondayBeforeFallDst, dec28]) {
    assert.deepEqual(slotTs(ts), currentScheduleSlot(ts));
    assert.equal(nextTs(ts), nextScheduledBackupAt(ts));
  }
  assert.equal(toUtcTs(2026, 3, 30, 4, 0, 0), pragueLocalToUtc(2026, 3, 30, 4, 0, 0));
});

test('retention history keeps 5 distinct weeks and replaces repeated runs within the same week', async () => {
  const { computeNextRetentionHistory } = await import('../ops/backup-status.mjs');
  let history = [];
  const weeks = ['2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'];
  for (let i = 0; i < weeks.length; i += 1) {
    const slotKey = weeks[i];
    const res = computeNextRetentionHistory(history, {
      filename: `rental-${slotKey}T03-00-00-000Z-0000000${i}.zip`,
      slotKey,
      createdAt: `${slotKey}T03:00:00.000Z`,
      size: 1000 + i,
    }, 5);
    history = res.kept;
    if (i < 5) assert.equal(res.evicted.length, 0);
    else {
      assert.equal(res.evicted.length, 1);
      assert.equal(res.evicted[0].slotKey, '2026-10-19');
    }
  }
  assert.deepEqual(history.map((h) => h.slotKey), ['2026-11-23', '2026-11-16', '2026-11-09', '2026-11-02', '2026-10-26']);

  // Repeat of week 2026-11-23 must replace only that week and keep 2026-10-26
  const repeat = computeNextRetentionHistory(history, {
    filename: 'rental-2026-11-23T09-15-00-000Z-99999999.zip',
    slotKey: '2026-11-23',
    createdAt: '2026-11-23T09:15:00.000Z',
    size: 2000,
  }, 5);
  assert.equal(repeat.kept.length, 5);
  assert.deepEqual(repeat.kept.map((h) => h.slotKey), ['2026-11-23', '2026-11-16', '2026-11-09', '2026-11-02', '2026-10-26']);
  assert.equal(repeat.kept[0].filename, 'rental-2026-11-23T09-15-00-000Z-99999999.zip');
  assert.equal(repeat.evicted.length, 1);
  assert.equal(repeat.evicted[0].filename, 'rental-2026-11-23T03-00-00-000Z-00000005.zip');
});

test('independent retention pools for automatic (5) and manual (5) exclude legacy uploaded items without evicting them', async () => {
  const {
    computeNextRetentionHistory,
    inferBackupKind,
    isValidBackupZipName,
    normalizeBackupState,
    weeklyBackupDue,
  } = await import('../ops/backup-status.mjs');

  const names = [
    ['rental-2026-11-23T03-00-00-000Z-a1a2b3c4.zip', 'automatic', true],
    ['rental-manual-2026-11-23T10-00-00-000Z-deadbeef.zip', 'manual', true],
    ['rental-uploaded-2026-11-23T11-00-00-000Z-cafebabe.zip', 'uploaded', true],
    ['../evil.zip', 'automatic', false],
  ] as const;
  for (const [name, expectedKind, expectedValid] of names) {
    assert.equal(isValidBackupZipName(name), expectedValid);
    assert.equal(validZipTs(name), expectedValid);
    if (expectedValid) {
      assert.equal(inferBackupKind(name), expectedKind);
      assert.equal(kindTs(name), expectedKind);
    }
  }

  let history: Array<Record<string, unknown>> = [
    {
      filename: 'rental-uploaded-2026-11-22T12-00-00-000Z-cafebabe.zip',
      kind: 'uploaded',
      originalFilename: 'legacy-upload.zip',
      createdAt: '2026-11-20T03:00:00.000Z',
      recordedAt: '2026-11-22T12:00:00.000Z',
      uploadedAt: '2026-11-22T12:00:00.000Z',
      size: 3001,
    },
  ];
  for (const slot of ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']) {
    const res = computeNextRetentionHistory(history, {
      filename: `rental-${slot}T03-00-00-000Z-aa000001.zip`,
      kind: 'automatic',
      slotKey: slot,
      createdAt: `${slot}T03:00:00.000Z`,
      size: 1000,
    });
    history = res.kept;
    // Legacy uploaded entries are filtered out from user history and NEVER placed into evicted (not deleted).
    assert.equal(res.evicted.some((e) => e.filename?.startsWith('rental-uploaded-')), false);
  }

  // Add 6 manual backups -> retains 5 manual AND preserves all 5 automatic
  for (let i = 1; i <= 6; i += 1) {
    const ts = `2026-11-24T10-0${i}-00-000Z`;
    const iso = `2026-11-24T10:0${i}:00.000Z`;
    const res = computeNextRetentionHistory(history, {
      filename: `rental-manual-${ts}-bb00000${i}.zip`,
      kind: 'manual',
      createdAt: iso,
      recordedAt: iso,
      size: 2000 + i,
    });
    history = res.kept;
    assert.equal(res.evicted.length, i <= 5 ? 0 : 1);
  }
  assert.equal(history.filter((h) => h.kind === 'automatic').length, 5);
  assert.equal(history.filter((h) => h.kind === 'manual').length, 5);
  assert.equal(history.filter((h) => h.kind === 'uploaded').length, 0);

  // normalizeBackupState hides legacy uploaded items and recovers server verified backup if legacy status pointed to uploaded
  const normalized = normalizeBackupState({
    filename: 'rental-2026-11-23T03-00-00-000Z-aa000001.zip',
    slotKey: '2026-11-23',
    createdAt: '2026-11-23T03:00:00.000Z',
    size: 1000,
    restoreVerifiedAt: '2026-11-23T03:01:00.000Z',
    verifiedAt: '2026-11-24T09:00:00.000Z',
    verifiedBackupAt: '2026-11-20T03:00:00.000Z',
    verifiedBackupFilename: 'rental-uploaded-2026-11-24T08-59-00-000Z-cafebabe.zip',
    verifiedBackupKind: 'uploaded',
    history: [
      {
        filename: 'rental-uploaded-2026-11-24T08-59-00-000Z-cafebabe.zip',
        kind: 'uploaded',
        createdAt: '2026-11-20T03:00:00.000Z',
        recordedAt: '2026-11-24T08:59:00.000Z',
        size: 3001,
        restoreVerifiedAt: '2026-11-24T09:00:00.000Z',
      },
      ...history,
    ],
  });
  assert.equal(normalized.history.filter((h) => h.kind === 'uploaded').length, 0);
  assert.equal(normalized.verifiedBackupFilename, 'rental-2026-11-23T03-00-00-000Z-aa000001.zip');
  assert.equal(normalized.verifiedBackupKind, 'automatic');
  assert.equal(normalized.verifiedBackupRetained, true);

  // Manual backup filename cannot satisfy automatic weekly slot due check
  assert.equal(weeklyBackupDue({ filename: 'rental-manual-2026-11-23T10-00-00-000Z-deadbeef.zip', createdAt: '2026-11-23T10:00:00.000Z' }, Date.parse('2026-11-24T10:00:00.000Z')), true);
});

test('document URL classification parity and symlink/traversal rejection', async () => {
  const { classifyDocumentUrl, isValidManagedStoragePath, assertSafeRegularFile } = await import('../ops/attachments.mjs');
  const samples = [
    'data:image/png;base64,iVBORw0KGgo=',
    '/uploads/documents/smlouva_č1.pdf',
    '/uploads/contracts/sub/a.jpg',
    'https://cdn.example.invalid/files/doc.pdf',
    'http://example.invalid/spec.pdf',
    '/uploads/../etc/passwd',
    '/uploads/a\\b.pdf',
    '/etc/passwd',
    'file:///etc/passwd',
    'javascript:alert(1)',
    '',
  ];
  for (const sample of samples) {
    assert.deepEqual(classifyTs(sample), classifyDocumentUrl(sample));
  }
  assert.equal(validTs('documents/a.pdf'), true);
  assert.equal(validTs('../secret.pdf'), false);
  assert.equal(validTs('a?x=1'), false);
  assert.equal(isValidManagedStoragePath('a#b'), false);

  const dir = await mkdtemp(path.join(os.tmpdir(), 'att-safe-'));
  try {
    await mkdir(path.join(dir, 'documents'), { recursive: true });
    await writeFile(path.join(dir, 'documents', 'real.pdf'), Buffer.from('%PDF-1.4\n'), { mode: 0o600 });
    await symlink('/etc/hosts', path.join(dir, 'documents', 'sym.pdf'));
    const safe = await assertSafeRegularFile(dir, 'documents/real.pdf');
    assert.equal(safe.size, 9);
    await assert.rejects(assertSafeRegularFile(dir, 'documents/sym.pdf'), /symbolický odkaz|symlink/i);
    await assert.rejects(assertSafeRegularFile(dir, '../etc/hosts'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lossless ZIP engine preserves exact bytes, handles Czech UTF-8 names and rejects corruption', async () => {
  const { createZipArchive, extractZipEntryToFile, readZipEntryBuffer, readZipIndex } = await import('../ops/zip.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zip-engine-'));
  try {
    const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(512)]);
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=', 'base64');
    const textBytes = Buffer.from('{"czech":"Příliš žluťoučký kůň úpěl ďábelské ódy"}\n'.repeat(20), 'utf8');

    const srcPdf = path.join(dir, 'smlouva.pdf');
    const srcPng = path.join(dir, 'protokol.png');
    await writeFile(srcPdf, pdfBytes);
    await writeFile(srcPng, pngBytes);

    const zipPath = path.join(dir, 'test.zip');
    await createZipArchive([
      { name: 'manifest.json', content: textBytes },
      { name: 'attachments/documents/Smlouva_nájem_č1.pdf', sourcePath: srcPdf },
      { name: 'attachments/documents/Protokol.png', sourcePath: srcPng },
    ], zipPath);

    const index = await readZipIndex(zipPath);
    assert.equal(index.length, 3);
    assert.equal(index.find((e) => e.name === 'manifest.json')?.method, 8); // compressible JSON -> DEFLATE

    const extractedPdf = path.join(dir, 'out.pdf');
    await extractZipEntryToFile(zipPath, index[1], extractedPdf);
    assert.equal(
      createHash('sha256').update(await readFile(extractedPdf)).digest('hex'),
      createHash('sha256').update(pdfBytes).digest('hex'),
    );
    assert.deepEqual(await readZipEntryBuffer(zipPath, index[2]), pngBytes);
    assert.deepEqual(await readZipEntryBuffer(zipPath, index[0]), textBytes);

    // Interop with fflate, Python zipfile, and Info-ZIP unzip if installed
    const fflated = unzipSync(await readFile(zipPath));
    assert.deepEqual(Buffer.from(fflated['attachments/documents/Smlouva_nájem_č1.pdf']), pdfBytes);
    assert.deepEqual(Buffer.from(fflated['attachments/documents/Protokol.png']), pngBytes);
    await exec('python3', ['-m', 'zipfile', '-t', zipPath]);
    const libexecUnzip = '/home/coder/.local/libexec/rental-backup/unzip';
    try {
      await access(libexecUnzip);
      await exec(libexecUnzip, ['-t', zipPath]);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }

    // Corrupt a byte inside the compressed/stored payload -> CRC check must reject
    const rawZip = await readFile(zipPath);
    rawZip[index[1].localHeaderOffset + 90] ^= 0xff;
    const badZip = path.join(dir, 'corrupted.zip');
    await writeFile(badZip, rawZip);
    await assert.rejects(readZipEntryBuffer(badZip, index[1]), /CRC-32/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
