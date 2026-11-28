import './list-workspace.css';
import './access-settings.css';
import './backup-settings.css';
import '../modals/modal-workspace.css';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArchiveRestore, Download, Upload, X } from 'lucide-react';
import {
  apiClient,
  ApiError,
  type BackupLoadResponse,
  type BackupStatus,
  type BackupVerifyRestoreResponse,
} from '../../api/client';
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

const sizeFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024 * 1024) {
    return `${sizeFormat.format(bytes / 1024)} kB`;
  }
  return `${sizeFormat.format(bytes / 1024 / 1024)} MB`;
}

export function BackupSettings() {
  const { addToast } = useApp();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [status, setStatus] = useState<BackupStatus | null>();
  const [loadError, setLoadError] = useState(false);

  const [isCreating, setIsCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const downloadTriggerRef = useRef<HTMLAnchorElement>(null);

  // Side drawer state for loading and testing an existing backup ZIP
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isCheckingFile, setIsCheckingFile] = useState(false);
  const [isVerifyingDrawer, setIsVerifyingDrawer] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [loadedBackup, setLoadedBackup] = useState<BackupLoadResponse | null>(null);
  const [verifyResult, setVerifyResult] = useState<BackupVerifyRestoreResponse | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const activeUploadTokenRef = useRef<string | null>(null);

  const isDrawerBusy = isCheckingFile || isVerifyingDrawer;
  const isActionBusy = isCreating || isDrawerBusy;

  const discardActiveUpload = (keepalive = false) => {
    const token = activeUploadTokenRef.current;
    if (!token) return;
    activeUploadTokenRef.current = null;
    void apiClient.settings.discardUploadedBackup(token, { keepalive }).catch(() => {});
  };

  const closeDrawer = () => {
    if (isDrawerBusy) return;
    discardActiveUpload(false);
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

  const triggerDownload = (filename: string) => {
    const anchor = downloadTriggerRef.current;
    if (!anchor) return;
    anchor.href = apiClient.settings.backupDownloadUrl(filename);
    anchor.download = filename;
    anchor.click();
  };

  const handleCreateManualBackup = async () => {
    if (!isAdmin || isActionBusy) return;
    setIsCreating(true);
    setActionError(null);
    try {
      const result = await apiClient.settings.createManualBackup();
      setStatus(result.status);
      addToast('Ruční záloha byla vytvořena a zahájeno stažení.', 'success');
      triggerDownload(result.backup.filename);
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
    setLoadedBackup(null);
    setVerifyResult(null);
    setDrawerOpen(true);
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isDrawerBusy) return;

    const previousToken = activeUploadTokenRef.current;
    activeUploadTokenRef.current = null;

    setSelectedFileName(file.name);
    setDrawerError(null);
    setLoadedBackup(null);
    setVerifyResult(null);
    setIsCheckingFile(true);
    try {
      const result = await apiClient.settings.uploadBackup(file, previousToken);
      activeUploadTokenRef.current = result.uploadToken;
      setLoadedBackup(result);
    } catch (err) {
      setDrawerError(err instanceof ApiError ? err.message : 'Vybraný ZIP soubor se nepodařilo zkontrolovat.');
    } finally {
      setIsCheckingFile(false);
    }
  };

  const handleVerifyLoadedRestore = async () => {
    if (!loadedBackup || isDrawerBusy) return;
    setIsVerifyingDrawer(true);
    setDrawerError(null);
    try {
      const result = await apiClient.settings.verifyBackupRestore(loadedBackup.uploadToken);
      activeUploadTokenRef.current = null;
      setVerifyResult(result);
      addToast('Zkušební obnova dokončena.', 'success');
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) {
        // Staged file is discarded after failure/expiry unless another backup task holds the lock.
        activeUploadTokenRef.current = null;
      }
      setDrawerError(err instanceof ApiError ? err.message : 'Zkušební obnovu zálohy se nepodařilo dokončit.');
    } finally {
      setIsVerifyingDrawer(false);
    }
  };

  const serverHistory = (status?.history ?? []).filter(
    (item) => item.kind === 'automatic' || item.kind === 'manual',
  );

  const failedAutoAttempt = status?.lastAttempt?.status === 'failed'
    ? status.lastAttempt
    : status?.failure
      ? { at: null, status: 'failed' as const, stage: status.failure, message: null, missingAttachments: [] }
      : null;

  return (
    <>
      <section className="panel overflow-hidden" aria-label="Zálohy">
        <header className="section-toolbar backup-toolbar">
          <div className="section-toolbar-row backup-toolbar-row">
            <div className="min-w-0">
              <div className="section-toolbar-title">
                <h3>Zálohy</h3>
              </div>
              <p className="text-xs text-muted mt-0.5 tabular-nums">
                Příští automatická záloha:{' '}
                <span className="font-medium text-ink-secondary">
                  {status?.nextScheduledAt ? (
                    <time dateTime={status.nextScheduledAt}>{formatDateTime(status.nextScheduledAt)}</time>
                  ) : (
                    'Pondělí 04:00 (Europe/Prague)'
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
                  loadingText="Vytváří se záloha…"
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
                  Načíst zálohu
                </Button>
                <a ref={downloadTriggerRef} className="sr-only" href="#download-backup" tabIndex={-1} aria-hidden="true">
                  Stáhnout
                </a>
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
          <p role="status" className="border-b border-rule px-4 py-2.5 text-sm text-muted sm:px-5">
            Načítám stav záloh…
          </p>
        )}

        {actionError && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-2.5 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold break-words">{actionError}</p>
            {serverHistory.length > 0 && (
              <p className="text-ink-secondary">Předchozí platné kopie zůstávají v historii dostupné ke stažení.</p>
            )}
          </div>
        )}

        {failedAutoAttempt && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-3 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold">
              Selhání automatické zálohy · {(failedAutoAttempt.stage && stageLabels[failedAutoAttempt.stage]) || failedAutoAttempt.stage || 'Neznámá fáze'}
              {failedAutoAttempt.at && (
                <> · <time dateTime={failedAutoAttempt.at}>{formatDateTime(failedAutoAttempt.at)}</time></>
              )}
            </p>
            {failedAutoAttempt.message && <p className="break-words">{failedAutoAttempt.message}</p>}
            {failedAutoAttempt.missingAttachments.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 break-words">
                {failedAutoAttempt.missingAttachments.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                ))}
              </ul>
            )}
            {status?.filename && (
              <p className="text-ink-secondary">
                Předchozí úspěšná automatická kopie zůstává v historii dostupná ke stažení.
              </p>
            )}
          </div>
        )}

        <div aria-label="Historie záloh">
          {status !== undefined && serverHistory.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted sm:px-5">
              Zatím není uložena žádná záloha vytvořená serverem.
            </p>
          ) : serverHistory.length > 0 ? (
            <div className="backup-history-scroll">
              <table className="data-table backup-history-table w-full text-left border-collapse">
                <colgroup className="backup-history-columns">
                  <col />
                  <col />
                  <col />
                  {isAdmin && <col />}
                </colgroup>
                <thead className="border-b border-rule">
                  <tr>
                    <th className="px-4 py-2 text-xs font-semibold text-muted align-middle">Datum a čas</th>
                    <th className="px-3 py-2 text-xs font-semibold text-muted align-middle">Typ</th>
                    <th className="px-3 py-2 text-xs font-semibold text-muted align-middle text-right">Velikost</th>
                    {isAdmin && (
                      <th className="px-4 py-2 text-xs font-semibold text-muted align-middle text-right">Akce</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-ink">
                  {serverHistory.map((item) => (
                    <tr key={item.filename}>
                      <td data-label="Datum a čas" className="px-4 py-2 align-middle">
                        <span className="font-semibold text-ink tabular-nums">
                          <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                        </span>
                      </td>
                      <td data-label="Typ" className="px-3 py-2 align-middle">
                        <Badge variant="neutral" className="access-audit-badge">
                          {item.kind === 'automatic' ? 'Automatická' : 'Ruční'}
                        </Badge>
                      </td>
                      <td data-label="Velikost" className="px-3 py-2 align-middle text-right tabular-nums text-ink-secondary">
                        {formatBytes(item.size)}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-2 align-middle text-right">
                          <a
                            className="list-row-action backup-download-action"
                            href={apiClient.settings.backupDownloadUrl(item.filename)}
                            aria-label={`Stáhnout zálohu z ${formatDateTime(item.createdAt)}`}
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Stáhnout</span>
                          </a>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        <footer className="border-t border-rule px-4 py-2.5 text-xs text-ink-secondary sm:px-5">
          Archiv ZIP obsahuje citlivou evidenci zákazníků, plateb a dokumentů — po stažení jej ukládejte bezpečně.
        </footer>
      </section>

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
                <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
                  <ArchiveRestore className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 id="backup-load-title" className="text-base font-semibold text-ink">Načíst zálohu</h2>
                  <p className="text-xs text-muted mt-0.5">
                    Kontrola existujícího ZIP archivu a zkušební obnova v izolaci
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                disabled={isDrawerBusy}
                aria-label="Zavřít panel"
                className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="dialog-body flex-1 overflow-y-auto space-y-4 min-h-0 text-xs">
              {drawerError && (
                <div role="alert" className="rounded-panel border border-danger-border bg-danger-soft/70 p-3 text-danger space-y-1">
                  <p className="font-semibold">Zálohu se nepodařilo použít</p>
                  <p className="break-words">{drawerError}</p>
                </div>
              )}

              <div className="space-y-2 rounded-panel border border-rule p-3.5 bg-surface-subtle/50">
                <label className="block space-y-1.5">
                  <span className="block font-semibold text-ink">Vyberte ZIP archiv zálohy</span>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    disabled={isDrawerBusy}
                    onChange={(e) => void handleFileSelected(e)}
                    className="block w-full text-xs text-ink-secondary file:mr-3 file:rounded-control file:border file:border-rule-strong file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface-subtle cursor-pointer"
                  />
                </label>
                {selectedFileName && !loadedBackup && !drawerError && !isCheckingFile && (
                  <p className="text-muted">Vybraný soubor: <span className="font-medium text-ink">{selectedFileName}</span></p>
                )}
                {isCheckingFile && (
                  <p role="status" className="font-medium text-primary-ink">Kontroluji vybraný ZIP soubor…</p>
                )}
              </div>

              {loadedBackup && (
                <section className="rounded-panel border border-rule p-3.5 space-y-2.5" aria-label="Načtená záloha">
                  <dl className="space-y-2 tabular-nums">
                    <div>
                      <dt className="text-muted">Název souboru</dt>
                      <dd className="font-semibold text-ink break-words">{loadedBackup.filename}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Datum zálohy</dt>
                      <dd className="font-semibold text-ink">
                        {loadedBackup.createdAt ? (
                          <time dateTime={loadedBackup.createdAt}>{formatDateTime(loadedBackup.createdAt)}</time>
                        ) : 'Neuvedeno'}
                      </dd>
                    </div>
                    {loadedBackup.issues.length > 0 && (
                      <div>
                        <dt className="text-warning font-semibold">Upozornění k vyřešení</dt>
                        <dd className="mt-1">
                          <ul className="list-disc pl-4 space-y-0.5 text-ink">
                            {loadedBackup.issues.map((issue, idx) => (
                              <li key={`${issue}-${idx}`}>{issue}</li>
                            ))}
                          </ul>
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {isVerifyingDrawer && (
                <div role="status" className="rounded-panel border border-rule bg-surface-subtle p-3 font-medium text-primary-ink">
                  Probíhá zkušební obnova v izolovaném prostředí…
                </div>
              )}

              {verifyResult && (
                <section className="rounded-panel border border-rule bg-surface-subtle/60 p-3.5 space-y-2" aria-label="Výsledek zkušební obnovy">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="success" className="access-audit-badge">
                      {verifyResult.message || 'Zkušební obnova dokončena'}
                    </Badge>
                  </div>
                  <p className="text-ink-secondary">
                    Archiv „{verifyResult.filename}“ byl úspěšně ověřen v izolované databázi a odděleném úložišti příloh. Běžící databáze ani živé přílohy nebyly změněny.
                  </p>
                </section>
              )}
            </div>

            <div className="dialog-actions flex flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={closeDrawer} disabled={isDrawerBusy}>
                {verifyResult ? 'Zavřít' : 'Zrušit'}
              </Button>
              {loadedBackup && !verifyResult && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={isVerifyingDrawer}
                  loadingText="Ověřuji obnovu…"
                  disabled={isDrawerBusy}
                  onClick={() => void handleVerifyLoadedRestore()}
                >
                  Ověřit obnovu
                </Button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
