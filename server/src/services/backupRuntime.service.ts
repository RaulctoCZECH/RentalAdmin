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
  cleanupExpiredStagedBackups: (directory?: string, nowMs?: number) => Promise<{ removed: number }>;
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
  stageUploadedBackup: (opts: {
    databaseUrl?: string;
    directory: string;
    tempZipPath: string;
    originalFilename?: string | null;
    ownerUserId?: string | null;
    replaceToken?: string | null;
    now?: Date;
  }) => Promise<{
    ok: boolean;
    uploadToken: string;
    expiresAt: string;
    filename: string;
    createdAt: string | null;
    issues: string[];
    inspection: BackupInspectionSummary;
  }>;
  verifyStagedBackupRestore: (opts: {
    databaseUrl?: string;
    verifyDatabaseUrl?: string;
    directory: string;
    uploadToken: string;
    ownerUserId?: string | null;
    now?: Date;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    notFound?: boolean;
    expired?: boolean;
    forbidden?: boolean;
    filename?: string;
    createdAt?: string | null;
    verifiedAt?: string;
    message?: string;
    error?: string;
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
  }>;
  discardStagedBackup: (opts: {
    directory: string;
    uploadToken: string;
    ownerUserId?: string | null;
    now?: Date;
  }) => Promise<{ discarded: boolean; forbidden?: boolean }>;
  applyStagedBackupRestore: (opts: {
    databaseUrl?: string;
    directory: string;
    attachmentsDir: string;
    uploadToken: string;
    ownerUserId?: string | null;
    now?: Date;
    validateStagedDatabase?: (databaseUrl: string) => Promise<void>;
    onBeforeDbSwap?: () => Promise<void>;
    onAfterDbSwap?: () => Promise<void>;
  }) => Promise<{
    ok: boolean;
    busy?: boolean;
    notFound?: boolean;
    expired?: boolean;
    forbidden?: boolean;
    filename?: string;
    createdAt?: string | null;
    restoredAt?: string;
    safetyBackupFilename?: string | null;
    error?: string;
    restored?: {
      customers: number;
      payments: number;
      schedules: number;
      documents: number;
      restoredAttachmentsCount: number;
      externalUrlsCount: number;
      sessionsRevoked: boolean;
    };
  }>;
}

interface BackupStatusModule {
  normalizeBackupState: (raw: unknown, now?: number) => NormalizedBackupState;
}

let liveRestoreInProgress = false;

export function isLiveRestoreInProgress(): boolean {
  return liveRestoreInProgress;
}

export function setLiveRestoreInProgress(active: boolean): void {
  liveRestoreInProgress = active;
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

export async function cleanupExpiredStagedBackupsOp(directory: string): Promise<{ removed: number }> {
  const { loopMod } = await loadOps();
  return loopMod.cleanupExpiredStagedBackups(directory, Date.now());
}

export async function runManualBackupOp(opts: {
  databaseUrl?: string;
  directory: string;
  attachmentsDir: string;
}) {
  const { loopMod } = await loadOps();
  return loopMod.runManualBackup(opts);
}

export async function stageUploadedBackupOp(opts: {
  databaseUrl?: string;
  directory: string;
  tempZipPath: string;
  originalFilename?: string | null;
  ownerUserId?: string | null;
  replaceToken?: string | null;
}) {
  const { loopMod } = await loadOps();
  return loopMod.stageUploadedBackup(opts);
}

export async function verifyStagedBackupRestoreOp(opts: {
  databaseUrl?: string;
  verifyDatabaseUrl?: string;
  directory: string;
  uploadToken: string;
  ownerUserId?: string | null;
}) {
  const { loopMod } = await loadOps();
  return loopMod.verifyStagedBackupRestore(opts);
}

export async function discardStagedBackupOp(opts: {
  directory: string;
  uploadToken: string;
  ownerUserId?: string | null;
}) {
  const { loopMod } = await loadOps();
  return loopMod.discardStagedBackup(opts);
}

export async function applyStagedBackupRestoreOp(opts: {
  databaseUrl?: string;
  directory: string;
  attachmentsDir: string;
  uploadToken: string;
  ownerUserId?: string | null;
  validateStagedDatabase?: (databaseUrl: string) => Promise<void>;
  onBeforeDbSwap?: () => Promise<void>;
  onAfterDbSwap?: () => Promise<void>;
}) {
  const { loopMod } = await loadOps();
  return loopMod.applyStagedBackupRestore(opts);
}

export async function resolveOptionalBackupKey(): Promise<string | undefined> {
  if (process.env.BACKUP_KEY_FILE) {
    return (await readFile(process.env.BACKUP_KEY_FILE, 'utf8')).trim();
  }
  return process.env.BACKUP_KEY || undefined;
}
