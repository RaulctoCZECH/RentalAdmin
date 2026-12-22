import { LoadingState } from '../ui/AsyncState';
import './list-workspace.css';
import './access-settings.css';
import './backup-settings.css';
import '../modals/modal-workspace.css';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArchiveRestore, CheckCircle2, Download, Loader2, Upload, X } from 'lucide-react';
import { apiClient, ApiError, type BackupLoadResponse, type BackupRestoreResponse, type BackupStatus } from '../../api/client';
import { BackupDeliverySettings } from './BackupDeliverySettings';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useFocusTrap, useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

const stageLabels: Record<string, string> = {
  create: 'Vytvoření zálohy',
  attachments: 'Spravované přílohy',
  zip: 'Sestavení ZIP archivu',
  integrity: 'Kontrola integrity',
  restore: 'Ověření obnovy',
  remote: 'Ověření kopie mimo server',
  cleanup: 'Údržba uložených kopií',
};

const formatDateTime = (date: string) => new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(date));

const formatDateTimeWithSeconds = (date: string) => new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  dateStyle: 'medium',
  timeStyle: 'medium',
}).format(new Date(date));

function formatScheduledDateTime(date: string): string {
  const formatted = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(date));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

const sizeFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '-';
  if (bytes < 1024 * 1024) {
    return `${sizeFormat.format(bytes / 1024)} kB`;
  }
  return `${sizeFormat.format(bytes / 1024 / 1024)} MB`;
}

function sanitizeAttachmentDisplay(raw: string): string {
  return raw
    .replace(/\((?:\/(?:var|home|tmp|srv|opt|uploads)\/[^):]+):\s*([^)]+)\)/g, '($1)')
    .replace(/\s*\((?:\/(?:var|home|tmp|srv|opt|uploads)\/[^)]+)\)/g, '')
    .replace(/\/(?:var|home|tmp|srv|opt|uploads)\/[^\s);,]+/g, 'interní úložiště')
    .trim();
}

function saveBlobAsFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BackupSettings() {
  const { addToast } = useApp();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [status, setStatus] = useState<BackupStatus | null>();
  const [loadError, setLoadError] = useState(false);

  const [isCreating, setIsCreating] = useState(false);
  const [downloadingFilename, setDownloadingFilename] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Side drawer state for uploading a backup and restoring live data + attachments
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isCheckingFile, setIsCheckingFile] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDraggingZip, setIsDraggingZip] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [selectedFileSize, setSelectedFileSize] = useState<number | null>(null);
  const [loadedBackup, setLoadedBackup] = useState<BackupLoadResponse | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResponse | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const activeUploadTokenRef = useRef<string | null>(null);

  const isDrawerBusy = isCheckingFile || isRestoring;
  const isActionBusy = isCreating || isDrawerBusy || Boolean(downloadingFilename);

  const discardActiveUpload = (keepalive = false) => {
    const token = activeUploadTokenRef.current;
    if (!token) return;
    activeUploadTokenRef.current = null;
    void apiClient.settings.discardUploadedBackup(token, { keepalive }).catch(() => {});
  };

  const closeDrawer = () => {
    if (isDrawerBusy) return;
    if (restoreResult) {
      window.location.assign('/login');
      return;
    }
    discardActiveUpload(false);
    setIsDraggingZip(false);
    setRestorePassword('');
    setDrawerOpen(false);
  };

  useOnClickOutside(drawerRef, closeDrawer, drawerOpen && !isDrawerBusy);
  useOnEscape(closeDrawer, drawerOpen && !isDrawerBusy);
  useFocusTrap(drawerRef, drawerOpen);

  useEffect(() => {
    let active = true;
    const load = () => void apiClient.settings.backupStatus().then((result) => {
      if (active) {
        setStatus(result);
        setLoadError(false);
      }
    }).catch(() => {
      if (active) setLoadError(true);
    });
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onPageHide = () => discardActiveUpload(true);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      discardActiveUpload(true);
    };
  }, []);

  const performBackupDownload = async (filename: string) => {
    setDownloadingFilename(filename);
    try {
      const { blob, filename: resolvedName } = await apiClient.settings.downloadBackup(filename);
      saveBlobAsFile(blob, resolvedName);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Vybranou zálohu se nepodařilo stáhnout.');
      try {
        const refreshed = await apiClient.settings.backupStatus();
        setStatus(refreshed);
      } catch {
        // Keep current status if refresh fails.
      }
    } finally {
      setDownloadingFilename(null);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    if (!isAdmin || isActionBusy) return;
    setActionError(null);
    await performBackupDownload(filename);
  };

  const handleCreateManualBackup = async () => {
    if (!isAdmin || isActionBusy) return;
    setIsCreating(true);
    setActionError(null);
    try {
      const result = await apiClient.settings.createManualBackup();
      setStatus(result.status);
      addToast('Ruční záloha byla vytvořena a zahájeno stažení.', 'success');
      await performBackupDownload(result.backup.filename);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Ruční zálohu se nepodařilo vytvořit.');
      try {
        const refreshed = await apiClient.settings.backupStatus();
        setStatus(refreshed);
      } catch {
        // Keep current status if refresh fails.
      }
    } finally {
      setIsCreating(false);
    }
  };

  const openLoadDrawer = () => {
    if (!isAdmin || isActionBusy) return;
    discardActiveUpload(false);
    setDrawerError(null);
    setSelectedFileName(null);
    setSelectedFileSize(null);
    setLoadedBackup(null);
    setRestorePassword('');
    setRestoreResult(null);
    setIsDraggingZip(false);
    setDrawerOpen(true);
  };

  const processSelectedFile = async (file: File) => {
    if (isDrawerBusy || restoreResult) return;

    const previousToken = activeUploadTokenRef.current;
    activeUploadTokenRef.current = null;

    setSelectedFileName(file.name);
    setSelectedFileSize(file.size);
    setDrawerError(null);
    setLoadedBackup(null);
    setRestorePassword('');
    setRestoreResult(null);
    setIsCheckingFile(true);
    try {
      const result = await apiClient.settings.uploadBackup(file, previousToken);
      activeUploadTokenRef.current = result.uploadToken;
      setLoadedBackup(result);
    } catch (err) {
      setDrawerError(err instanceof ApiError ? err.message : 'Vybraný soubor zálohy se nepodařilo zkontrolovat.');
    } finally {
      setIsCheckingFile(false);
    }
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await processSelectedFile(file);
  };

  const handleDropZip = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingZip(false);
    if (isDrawerBusy || restoreResult) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  };

  const handleRestoreBackup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!loadedBackup || isDrawerBusy || restoreResult) return;
    const passwordValue = restorePassword;
    if (!passwordValue.trim()) {
      setDrawerError('Zadejte heslo správce pro potvrzení obnovy.');
      passwordInputRef.current?.focus();
      return;
    }

    setIsRestoring(true);
    setDrawerError(null);
    try {
      const result = await apiClient.settings.restoreBackup(loadedBackup.uploadToken, passwordValue);
      activeUploadTokenRef.current = null;
      setRestorePassword('');
      setRestoreResult(result);
    } catch (err) {
      const keepStagedArchive = err instanceof ApiError && (err.status === 400 || err.status === 409);
      if (!keepStagedArchive) {
        activeUploadTokenRef.current = null;
        setLoadedBackup(null);
        setRestorePassword('');
      } else if (err.status === 400) {
        setRestorePassword('');
        window.requestAnimationFrame(() => passwordInputRef.current?.focus());
      }
      setDrawerError(err instanceof ApiError ? err.message : 'Obnovu dat ze zálohy se nepodařilo dokončit.');
    } finally {
      setIsRestoring(false);
    }
  };

  const serverHistory = (status?.history ?? []).filter(
    (item) => item.kind === 'automatic' || item.kind === 'manual',
  );

  const minuteCounts = new Map<string, number>();
  for (const item of serverHistory) {
    const shortLabel = formatDateTime(item.createdAt);
    minuteCounts.set(shortLabel, (minuteCounts.get(shortLabel) ?? 0) + 1);
  }

  const latestAuto = serverHistory.find((item) => item.kind === 'automatic') ?? null;
  const latestManual = serverHistory.find((item) => item.kind === 'manual') ?? null;

  const failedAutoAttempt = status?.lastAttempt?.status === 'failed'
    ? status.lastAttempt
    : status?.failure
      ? { at: null, status: 'failed' as const, stage: status.failure, message: null, missingAttachments: [] }
      : null;

  const persistedManualFailure = (() => {
    const attempt = status?.lastManualAttempt;
    if (!attempt || attempt.status !== 'failed') return null;
    if (!latestManual) return attempt;
    const attemptMs = Date.parse(attempt.at);
    const manualMs = Date.parse(latestManual.recordedAt ?? latestManual.createdAt);
    return Number.isFinite(attemptMs) && Number.isFinite(manualMs) && attemptMs > manualMs ? attempt : null;
  })();

  const automaticRetention = status?.retention?.automatic ?? 5;
  const manualRetention = status?.retention?.manual ?? 5;

  return (
    <div className="space-y-4">
      <section className="panel overflow-hidden" aria-label="Zálohy">
        <header className="section-toolbar backup-toolbar">
          <div className="section-toolbar-row backup-toolbar-row">
            <div className="min-w-0">
              <div className="section-toolbar-title">
                <h3>Zálohy</h3>
                {status !== undefined && (
                  <span className="section-count-pill">{serverHistory.length}</span>
                )}
              </div>
              <p className="text-xs text-muted mt-0.5 tabular-nums">
                Příští automatická záloha:{' '}
                <span className="font-medium text-ink-secondary">
                  {status?.nextScheduledAt ? (
                    <time dateTime={status.nextScheduledAt}>{formatScheduledDateTime(status.nextScheduledAt)}</time>
                  ) : (
                    'Po 04:00 (Europe/Prague)'
                  )}
                </span>
              </p>
            </div>
            {isAdmin && (
              <div className="backup-toolbar-actions">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={isCreating}
                  loadingText="Vytvářím a stahuji zálohu…"
                  disabled={isActionBusy}
                  onClick={() => void handleCreateManualBackup()}
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  Vytvořit a stáhnout zálohu
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={openLoadDrawer}
                  disabled={isActionBusy}
                >
                  <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  Nahrát a obnovit zálohu
                </Button>
              </div>
            )}
          </div>
        </header>

        {loadError && (
          <p role="alert" className="border-b border-rule px-4 py-2.5 text-sm text-danger sm:px-5">
            Stav záloh se nepodařilo načíst.
          </p>
        )}

        {!loadError && status === undefined && (
          <LoadingState compact />
        )}

        {actionError && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-2.5 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold break-words">{sanitizeAttachmentDisplay(actionError)}</p>
            {serverHistory.length > 0 && (
              <p className="text-ink-secondary">Předchozí platné kopie zůstávají v historii dostupné ke stažení.</p>
            )}
          </div>
        )}

        {!actionError && persistedManualFailure && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-2.5 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold">
              Poslední ruční záloha selhala
              {persistedManualFailure.at && (
                <> (<time dateTime={persistedManualFailure.at}>{formatDateTime(persistedManualFailure.at)}</time>)</>
              )}
            </p>
            {persistedManualFailure.message && (
              <p className="break-words">{sanitizeAttachmentDisplay(persistedManualFailure.message)}</p>
            )}
            {persistedManualFailure.missingAttachments.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 break-words">
                {persistedManualFailure.missingAttachments.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{sanitizeAttachmentDisplay(item)}</li>
                ))}
              </ul>
            )}
            {serverHistory.length > 0 && (
              <p className="text-ink-secondary">Předchozí platné kopie zůstávají v historii dostupné ke stažení.</p>
            )}
          </div>
        )}

        {failedAutoAttempt && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-3 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold">
              Selhání automatické zálohy: {(failedAutoAttempt.stage && stageLabels[failedAutoAttempt.stage]) || failedAutoAttempt.stage || 'Neznámá fáze'}
              {failedAutoAttempt.at && (
                <> (<time dateTime={failedAutoAttempt.at}>{formatDateTime(failedAutoAttempt.at)}</time>)</>
              )}
            </p>
            {failedAutoAttempt.message && (
              <p className="break-words">{sanitizeAttachmentDisplay(failedAutoAttempt.message)}</p>
            )}
            {failedAutoAttempt.missingAttachments.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 break-words">
                {failedAutoAttempt.missingAttachments.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{sanitizeAttachmentDisplay(item)}</li>
                ))}
              </ul>
            )}
            {(latestAuto || status?.filename) && (
              <p className="text-ink-secondary">
                {latestAuto
                  ? `Předchozí úspěšná automatická kopie z ${formatDateTime(latestAuto.createdAt)} zůstává v historii dostupná ke stažení.`
                  : 'Předchozí úspěšná automatická kopie zůstává v historii dostupná ke stažení.'}
              </p>
            )}
          </div>
        )}

        <div aria-label="Historie záloh">
          {status !== undefined && serverHistory.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted sm:px-5">
              Zatím není uložena žádná záloha vytvořená serverem. Další automatická proběhne podle plánu výše, nebo můžete hned vytvořit ruční kopii.
            </p>
          ) : serverHistory.length > 0 ? (
            <div className="backup-history-scroll">
              <table className={`data-table backup-history-table ${isAdmin ? '' : 'backup-history-table--readonly'} w-full text-left border-collapse`}>
                <colgroup className="backup-history-columns">
                  <col />
                  <col />
                  <col />
                  {isAdmin && <col />}
                </colgroup>
                <thead className="border-b border-rule">
                  <tr>
                    <th className="px-4 py-2 text-xs font-semibold text-muted align-middle">Datum a čas</th>
                    <th className="px-3 py-2 text-xs font-semibold text-muted align-middle text-center">Typ</th>
                    <th className="px-3 py-2 text-xs font-semibold text-muted align-middle text-center">Velikost</th>
                    {isAdmin && (
                      <th className="px-3 py-2 text-xs font-semibold text-muted align-middle text-center">Akce</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink">
                  {serverHistory.map((item) => {
                    const shortLabel = formatDateTime(item.createdAt);
                    const needsSeconds = (minuteCounts.get(shortLabel) ?? 0) > 1;
                    const displayTime = needsSeconds ? formatDateTimeWithSeconds(item.createdAt) : shortLabel;
                    const isDownloadingRow = !isCreating && downloadingFilename === item.filename;
                    const kindLabel = item.kind === 'automatic' ? 'automatickou' : 'ruční';
                    return (
                      <tr key={item.filename}>
                        <td data-label="Datum a čas" className="px-4 py-2 align-middle">
                          <span className="font-semibold text-ink tabular-nums">
                            <time dateTime={item.createdAt}>{displayTime}</time>
                          </span>
                        </td>
                        <td data-label="Typ" className="px-3 py-2 align-middle text-center">
                          <Badge variant="neutral">
                            {item.kind === 'automatic' ? 'Automatická' : 'Ruční'}
                          </Badge>
                        </td>
                        <td data-label="Velikost" className="px-3 py-2 align-middle text-center tabular-nums text-ink-secondary">
                          {formatBytes(item.size)}
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-2 align-middle text-center">
                            <button
                              type="button"
                              className="list-row-action backup-download-action mx-auto"
                              disabled={isActionBusy}
                              onClick={() => void handleDownloadBackup(item.filename)}
                              aria-label={`Stáhnout ${kindLabel} zálohu z ${formatDateTimeWithSeconds(item.createdAt)}`}
                            >
                              {isDownloadingRow ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  <span>Stahuji…</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Stáhnout</span>
                                </>
                              )}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        <footer className="border-t border-rule px-4 py-2.5 text-xs text-ink-secondary sm:px-5">
          Uchovává se posledních {automaticRetention} automatických a {manualRetention} ručních kopií. Archiv ZIP obsahuje citlivou evidenci zákazníků, plateb a dokumentů, po stažení jej ukládejte bezpečně.
        </footer>
      </section>

      {isAdmin && <BackupDeliverySettings hasServerBackup={serverHistory.length > 0} />}

      {drawerOpen && isAdmin && createPortal(
        <div className="workspace-drawer-overlay">
          <div
            ref={drawerRef}
            className="workspace-drawer documents-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-load-title"
          >
            <div className="dialog-heading flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
                  <ArchiveRestore className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 id="backup-load-title" className="text-base font-semibold text-ink">Nahrát a obnovit zálohu</h2>
                  <p className="text-xs text-muted mt-0.5">
                    Nahrajte ZIP zálohy nebo šifrovanou kopii z Google Disku.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                disabled={isDrawerBusy}
                aria-label="Zavřít panel"
                className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="dialog-body flex-1 overflow-y-auto space-y-4 min-h-0 text-xs">
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.backup,application/zip"
                disabled={isDrawerBusy || Boolean(restoreResult)}
                onChange={(e) => void handleFileSelected(e)}
                className="sr-only"
                tabIndex={-1}
                aria-label="Vyberte archiv zálohy"
              />

              {drawerError && (
                <div role="alert" className="rounded-panel border border-danger-border bg-danger-soft/70 p-3 text-danger space-y-1">
                  <p className="font-semibold break-words">
                    {selectedFileName && !loadedBackup
                      ? `Soubor „${selectedFileName}“ se nepodařilo použít`
                      : 'Obnovu zálohy se nepodařilo provést'}
                  </p>
                  <p className="break-words">{drawerError}</p>
                </div>
              )}

              {!loadedBackup && !restoreResult && (
                <div
                  className={`backup-dropzone ${isDraggingZip ? 'backup-dropzone--dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isDrawerBusy) setIsDraggingZip(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setIsDraggingZip(false);
                  }}
                  onDrop={handleDropZip}
                >
                  <div className="p-2.5 rounded-full bg-primary-soft text-primary-ink border border-primary/20">
                    <Upload className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <p className="font-semibold text-ink">Přetáhněte archiv zálohy sem nebo jej vyberte z počítače</p>
                    <p className="text-muted">Podporované soubory .zip a .backup vytvořené aplikací.</p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-initial-focus="true"
                    isLoading={isCheckingFile}
                    loadingText="Kontroluji archiv…"
                    disabled={isDrawerBusy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    Vybrat archiv zálohy
                  </Button>
                </div>
              )}

              {loadedBackup && !restoreResult && (
                <>
                  <section className="rounded-panel border border-rule p-3.5 space-y-3" aria-label="Načtená záloha">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <span className="block text-muted">Název souboru</span>
                        <span className="block font-semibold text-ink break-words">{loadedBackup.filename}</span>
                      </div>
                      {!isDrawerBusy && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Vybrat jiný soubor
                        </Button>
                      )}
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-rule tabular-nums">
                      <div>
                        <dt className="text-muted">Datum zálohy</dt>
                        <dd className="font-semibold text-ink mt-0.5">
                          {loadedBackup.createdAt ? (
                            <time dateTime={loadedBackup.createdAt}>{formatDateTimeWithSeconds(loadedBackup.createdAt)}</time>
                          ) : 'Neuvedeno'}
                        </dd>
                      </div>
                      {selectedFileSize != null && (
                        <div>
                          <dt className="text-muted">Velikost souboru</dt>
                          <dd className="font-semibold text-ink mt-0.5">{formatBytes(selectedFileSize)}</dd>
                        </div>
                      )}
                    </dl>
                    {loadedBackup.issues.length > 0 && (
                      <div className="pt-2 border-t border-rule space-y-1">
                        <p className="text-warning font-semibold">Upozornění k vyřešení</p>
                        <ul className="list-disc pl-4 space-y-0.5 text-ink">
                          {loadedBackup.issues.map((issue, idx) => (
                            <li key={`${issue}-${idx}`}>{issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>

                  <div className="rounded-panel border border-warning-border bg-warning-soft/60 p-3 flex items-start gap-2.5 text-ink-secondary">
                    <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                    <p>
                      Obnova přepíše současnou databázi i přílohy daty z tohoto archivu. Před přepsáním server automaticky uloží záchrannou zálohu aktuálního stavu a po dokončení ukončí všechny přihlášené relace.
                    </p>
                  </div>

                  <form id="backup-restore-form" noValidate onSubmit={(e) => void handleRestoreBackup(e)} className="space-y-1.5">
                    <label htmlFor="backup-restore-password" className="block font-semibold text-ink">
                      Heslo správce pro potvrzení
                    </label>
                    <input
                      ref={passwordInputRef}
                      id="backup-restore-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      disabled={isDrawerBusy}
                      value={restorePassword}
                      onChange={(e) => {
                        setRestorePassword(e.target.value);
                        if (drawerError) setDrawerError(null);
                      }}
                      placeholder="Zadejte své aktuální heslo"
                      className="w-full px-3 py-1.5 bg-surface border border-rule-strong form-control text-sm text-ink focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                  </form>
                </>
              )}

              {isRestoring && (
                <div role="status" className="rounded-panel border border-rule bg-surface-subtle p-3 flex items-center gap-2 font-medium text-primary-ink">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Vytvářím záchrannou zálohu a obnovuji data…</span>
                </div>
              )}

              {restoreResult && (
                <section className="rounded-panel border border-success-border bg-success-soft/50 p-3.5 space-y-2" aria-label="Výsledek obnovy">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="success" className="backup-inline-badge">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Záloha byla obnovena</span>
                    </Badge>
                  </div>
                  <p className="text-ink-secondary">
                    Data aplikace i přílohy byly obnoveny z archivu „{restoreResult.filename}“.{' '}
                    {restoreResult.safetyBackupFilename
                      ? 'Před přepsáním byla automaticky uložena záchranná kopie. '
                      : ''}
                    Z bezpečnostních důvodů byly ukončeny všechny relace, přihlaste se prosím znovu.
                  </p>
                </section>
              )}
            </div>

            <div className="dialog-actions flex flex-wrap items-center justify-between gap-2">
              {restoreResult ? (
                <div className="ml-auto">
                  <Button
                    key="relogin-cta"
                    type="button"
                    variant="primary"
                    size="sm"
                    data-initial-focus="true"
                    onClick={() => window.location.assign('/login')}
                  >
                    Přihlásit se znovu
                  </Button>
                </div>
              ) : (
                <>
                  <Button key="cancel-restore" type="button" variant="secondary" size="sm" onClick={closeDrawer} disabled={isDrawerBusy}>
                    Zrušit
                  </Button>
                  {loadedBackup && (
                    <Button
                      type="submit"
                      form="backup-restore-form"
                      variant="danger"
                      size="sm"
                      isLoading={isRestoring}
                      loadingText="Obnovuji data…"
                      disabled={isDrawerBusy || !restorePassword.trim()}
                    >
                      Obnovit data ze zálohy
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
