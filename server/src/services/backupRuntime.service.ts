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

export interface BackupDeliveryConfig {
  version: number;
  googleDrive: {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    folderId: string;
    folderName: string;
    uploadManualBackups: boolean;
    connected: boolean;
    connectedEmail: string | null;
    connectedAt: string | null;
    refreshToken: string;
    lastUploadAt: string | null;
    lastUploadFilename: string | null;
    lastUploadFileId: string | null;
    lastError: string | null;
  };
  webhook: {
    enabled: boolean;
    url: string;
    token: string;
    notifyOnFailure: boolean;
    notifyOnSuccess: boolean;
    lastSentAt: string | null;
    lastStatus: 'ok' | 'failed' | null;
    lastError: string | null;
  };
}

export interface RedactedBackupDeliveryConfig {
  redirectUri: string;
  googleDrive: {
    enabled: boolean;
    clientId: string;
    hasClientSecret: boolean;
    usingEnvOAuthCredentials: boolean;
    folderId: string;
    folderName: string;
    uploadManualBackups: boolean;
    connected: boolean;
    hasRefreshToken: boolean;
    connectedEmail: string | null;
    connectedAt: string | null;
    lastUploadAt: string | null;
    lastUploadFilename: string | null;
    lastUploadFileId: string | null;
    lastError: string | null;
  };
  webhook: {
    enabled: boolean;
    url: string;
    hasToken: boolean;
    notifyOnFailure: boolean;
    notifyOnSuccess: boolean;
    lastSentAt: string | null;
    lastStatus: 'ok' | 'failed' | null;
    lastError: string | null;
  };
  envOverrides: {
    hasEnvRclone: boolean;
    hasEnvWebhook: boolean;
  };
}

interface BackupOpsModule {
  BackupValidationError?: new (...args: unknown[]) => Error & { code?: string; missingFiles?: string[] };
}

interface BackupDeliveryModule {
  readBackupDeliveryConfig: (directory?: string) => Promise<BackupDeliveryConfig>;
  writeBackupDeliveryConfig: (directory: string, nextConfig: BackupDeliveryConfig, previousConfig: BackupDeliveryConfig) => Promise<BackupDeliveryConfig>;
  presentBackupDeliveryConfig: (config: BackupDeliveryConfig, opts?: { redirectUri?: string; env?: NodeJS.ProcessEnv }) => RedactedBackupDeliveryConfig;
  validateWebhookUrl: (rawUrl: string) => string;
  resolveGoogleOAuthCredentials: (config: BackupDeliveryConfig, env?: NodeJS.ProcessEnv) => { clientId: string; clientSecret: string; source: string } | null;
  buildGoogleDriveAuthUrl: (opts: { clientId: string; redirectUri: string; state: string }) => string;
  exchangeGoogleDriveCode: (opts: { directory?: string; code: string; redirectUri: string; fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv }) => Promise<BackupDeliveryConfig>;
  testGoogleDriveConnection: (opts?: { directory?: string; fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv }) => Promise<{ ok: boolean; email: string | null; folderId: string; folderName: string; testedAt: string; config: BackupDeliveryConfig }>;
  uploadBackupToGoogleDrive: (opts: { directory?: string; filePath: string; filename?: string; expectedSha256?: string; fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv }) => Promise<{ ok: boolean; id: string; name: string; size: number; sha256: string; folderId: string; folderName: string; uploadedAt: string; config: BackupDeliveryConfig }>;
  disconnectGoogleDrive: (opts?: { directory?: string; fetchImpl?: typeof fetch }) => Promise<BackupDeliveryConfig>;
  sendTestWebhookAlert: (opts?: { directory?: string; fetchImpl?: typeof fetch }) => Promise<{ ok: boolean; sentAt: string; config: BackupDeliveryConfig }>;
}

interface BackupLoopModule {
  cleanupExpiredStagedBackups: (directory?: string, nowMs?: number) => Promise<{ removed: number }>;
  runManualBackup: (opts: {
    databaseUrl?: string;
    directory: string;
    attachmentsDir: string;
    now?: Date;
    fetchImpl?: typeof fetch;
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
    key?: string;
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

let cachedOps: Promise<{ statusMod: BackupStatusModule; loopMod: BackupLoopModule; backupMod: BackupOpsModule; deliveryMod: BackupDeliveryModule }> | undefined;
let testDeliveryFetchOverride: typeof fetch | undefined;

export function setBackupDeliveryFetchForTest(fetchImpl: typeof fetch | null): void {
  if (process.env.NODE_ENV !== 'test' && process.env.AUDIT_INTEGRATION !== '1') {
    throw new Error('Test fetch override is only permitted in test/audit mode.');
  }
  testDeliveryFetchOverride = fetchImpl ?? undefined;
}

function getDeliveryFetch(): typeof fetch {
  return testDeliveryFetchOverride ?? globalThis.fetch;
}

function loadOps() {
  if (!cachedOps) {
    cachedOps = Promise.all([
      import(new URL('../../ops/backup-status.mjs', import.meta.url).href) as Promise<BackupStatusModule>,
      import(new URL('../../ops/backup-loop.mjs', import.meta.url).href) as Promise<BackupLoopModule>,
      import(new URL('../../ops/backup.mjs', import.meta.url).href) as Promise<BackupOpsModule>,
      import(new URL('../../ops/backup-delivery.mjs', import.meta.url).href) as Promise<BackupDeliveryModule>,
    ]).then(([statusMod, loopMod, backupMod, deliveryMod]) => ({ statusMod, loopMod, backupMod, deliveryMod }));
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
  return loopMod.runManualBackup({ ...opts, fetchImpl: getDeliveryFetch() });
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
  if (!opts.originalFilename || !/\.backup$/i.test(opts.originalFilename)) return loopMod.stageUploadedBackup(opts);
  const key = await resolveOptionalBackupKey();
  return loopMod.stageUploadedBackup({ ...opts, key });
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

export async function readBackupDeliveryConfigOp(directory: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.readBackupDeliveryConfig(directory);
}

export async function saveBackupDeliveryConfigOp(directory: string, config: BackupDeliveryConfig, previousConfig: BackupDeliveryConfig) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.writeBackupDeliveryConfig(directory, config, previousConfig);
}

export async function presentBackupDeliveryConfigOp(config: BackupDeliveryConfig, redirectUri: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.presentBackupDeliveryConfig(config, { redirectUri, env: process.env });
}

export async function validateWebhookUrlOp(rawUrl: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.validateWebhookUrl(rawUrl);
}

export async function resolveGoogleOAuthCredentialsOp(config: BackupDeliveryConfig) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.resolveGoogleOAuthCredentials(config, process.env);
}

export async function buildGoogleDriveAuthUrlOp(opts: { clientId: string; redirectUri: string; state: string }) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.buildGoogleDriveAuthUrl(opts);
}

export async function exchangeGoogleDriveCodeOp(opts: { directory: string; code: string; redirectUri: string }) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.exchangeGoogleDriveCode({ ...opts, fetchImpl: getDeliveryFetch(), env: process.env });
}

export async function testGoogleDriveConnectionOp(directory: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.testGoogleDriveConnection({ directory, fetchImpl: getDeliveryFetch(), env: process.env });
}

export async function uploadBackupToGoogleDriveOp(opts: { directory: string; filePath: string; filename?: string; expectedSha256?: string }) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.uploadBackupToGoogleDrive({ ...opts, fetchImpl: getDeliveryFetch(), env: process.env });
}

export async function disconnectGoogleDriveOp(directory: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.disconnectGoogleDrive({ directory, fetchImpl: getDeliveryFetch() });
}

export async function sendTestWebhookAlertOp(directory: string) {
  const { deliveryMod } = await loadOps();
  return deliveryMod.sendTestWebhookAlert({ directory, fetchImpl: getDeliveryFetch() });
}
