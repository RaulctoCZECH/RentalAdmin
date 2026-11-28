import { readFile } from 'node:fs/promises';
import type { BackupKind } from '../shared/backupSchedule.js';

export interface BackupAttemptStatus {
  at: string;
  status: 'success' | 'failed';
  stage: string | null;
  message: string | null;
  missingAttachments: string[];
}

export interface BackupHistoryEntry {
  filename: string;
  kind: BackupKind;
  backupFile?: string;
  originalFilename?: string | null;
  slotKey: string | null;
  createdAt: string;
  recordedAt?: string;
  uploadedAt?: string | null;
  size: number;
  sha256: string | null;
  format?: 'rental-full-zip-v2' | 'rental-pg-zip-v1' | null;
  appVersion?: string | null;
  schemaVersion?: { migrationCount: number; latestMigration: string | null } | null;
  integrityVerifiedAt: string | null;
  restoreVerifiedAt: string | null;
  managedAttachments: number | null;
  embeddedAttachments: number | null;
  externalUrls: number | null;
  counts?: {
    customers?: number;
    payments?: number;
    schedules?: number;
    documents?: number;
    migrations?: number;
  } | null;
}

export interface NormalizedBackupState {
  createdAt: string | null;
  slotKey: string | null;
  verifiedAt: string | null;
  verifiedBackupAt: string | null;
  verifiedBackupFilename: string | null;
  verifiedBackupKind: BackupKind | null;
  verifiedBackupRetained: boolean;
  integrityVerifiedAt: string | null;
  restoreVerifiedAt: string | null;
  remoteVerifiedAt: string | null;
  nextScheduledAt: string;
  size: number | null;
  sha256: string | null;
  filename: string | null;
  failure: string | null;
  lastAttempt: BackupAttemptStatus | null;
  lastManualAttempt: BackupAttemptStatus | null;
  externalAttachments: number | null;
  managedAttachments: number | null;
  embeddedAttachments: number | null;
  externalUrls: number | null;
  retention: {
    automatic: number;
    manual: number;
    uploaded: number;
  };
  history: BackupHistoryEntry[];
}

export interface BackupInspectionSummary {
  format: 'rental-full-zip-v2' | 'rental-pg-zip-v1';
  formatVersion: number;
  createdAt: string | null;
  appVersion: string | null;
  schemaVersion: { migrationCount: number; latestMigration: string | null } | null;
  compatible: boolean;
  zipBytes: number;
  zipSha256: string;
  verifiedAt: string;
  databaseBytes: number;
  databaseSha256: string;
  managedAttachments: number;
  embeddedAttachments: number | null;
  externalUrls: number;
  counts: Record<string, unknown> | null;
}

interface BackupOpsModule {
  BackupValidationError?: new (...args: unknown[]) => Error & { code?: string; missingFiles?: string[] };
}

interface BackupLoopModule {
  runManualBackup: (opts: {
    databaseUrl?: string;
    directory: string;
    attachmentsDir: string;
    now?: Date;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    stage?: string;
    error?: string;
    missingAttachments?: string[];
    backup?: BackupHistoryEntry;
    state: NormalizedBackupState;
  }>;
  registerUploadedBackup: (opts: {
    databaseUrl?: string;
    directory: string;
    tempZipPath: string;
    originalFilename?: string | null;
    now?: Date;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    error?: string;
    backup?: BackupHistoryEntry;
    inspection?: BackupInspectionSummary;
    state: NormalizedBackupState;
  }>;
  verifyBackupRestoreByFilename: (opts: {
    databaseUrl?: string;
    verifyDatabaseUrl?: string;
    directory: string;
    filename: string;
    key?: string;
    now?: Date;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    notFound?: boolean;
    error?: string;
    backup?: BackupHistoryEntry;
    restored?: {
      database: string;
      customers: number;
      payments: number;
      schedules: number;
      documents: number;
      restoredAttachmentsCount: number;
      externalUrlsCount: number;
      sessionsRevoked: boolean;
    };
    state?: NormalizedBackupState;
  }>;
}

interface BackupStatusModule {
  normalizeBackupState: (raw: unknown, now?: number) => NormalizedBackupState;
}

let cachedOps: Promise<{ statusMod: BackupStatusModule; loopMod: BackupLoopModule; backupMod: BackupOpsModule }> | undefined;

function loadOps() {
  if (!cachedOps) {
    cachedOps = Promise.all([
      import(new URL('../../ops/backup-status.mjs', import.meta.url).href) as Promise<BackupStatusModule>,
      import(new URL('../../ops/backup-loop.mjs', import.meta.url).href) as Promise<BackupLoopModule>,
      import(new URL('../../ops/backup.mjs', import.meta.url).href) as Promise<BackupOpsModule>,
    ]).then(([statusMod, loopMod, backupMod]) => ({ statusMod, loopMod, backupMod }));
  }
  return cachedOps;
}

export async function normalizeBackupStateOp(raw: unknown): Promise<NormalizedBackupState> {
  const { statusMod } = await loadOps();
  return statusMod.normalizeBackupState(raw, Date.now());
}

export async function runManualBackupOp(opts: {
  databaseUrl?: string;
  directory: string;
  attachmentsDir: string;
}) {
  const { loopMod } = await loadOps();
  return loopMod.runManualBackup(opts);
}

export async function registerUploadedBackupOp(opts: {
  databaseUrl?: string;
  directory: string;
  tempZipPath: string;
  originalFilename?: string | null;
}) {
  const { loopMod } = await loadOps();
  return loopMod.registerUploadedBackup(opts);
}

export async function resolveOptionalBackupKey(): Promise<string | undefined> {
  if (process.env.BACKUP_KEY_FILE) {
    return (await readFile(process.env.BACKUP_KEY_FILE, 'utf8')).trim();
  }
  return process.env.BACKUP_KEY || undefined;
}

export async function verifyBackupRestoreOp(opts: {
  databaseUrl?: string;
  verifyDatabaseUrl?: string;
  directory: string;
  filename: string;
}) {
  const { loopMod } = await loadOps();
  const key = await resolveOptionalBackupKey();
  return loopMod.verifyBackupRestoreByFilename({ ...opts, key });
}
