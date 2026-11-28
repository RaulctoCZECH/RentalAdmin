import './backup-settings.css';
import '../modals/modal-workspace.css';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArchiveRestore, ChevronDown, Download, Upload, X } from 'lucide-react';
import {
  apiClient,
  ApiError,
  type BackupHistoryItem,
  type BackupKind,
  type BackupStatus,
  type BackupUploadResponse,
  type BackupVerifyRestoreResponse,
} from '../../api/client';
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

const kindLabels: Record<BackupKind, string> = {
  automatic: 'Automatická',
  manual: 'Ruční',
  uploaded: 'Nahraná',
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
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [status, setStatus] = useState<BackupStatus | null>();
  const [loadError, setLoadError] = useState(false);

  const [isCreating, setIsCreating] = useState(false);
  const [verifyingFilename, setVerifyingFilename] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const downloadTriggerRef = useRef<HTMLAnchorElement>(null);

  // Upload & restore verification drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isVerifyingDrawer, setIsVerifyingDrawer] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [uploadedInfo, setUploadedInfo] = useState<BackupUploadResponse | null>(null);
  const [verifiedInfo, setVerifiedInfo] = useState<BackupVerifyRestoreResponse | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isDrawerBusy = isUploading || isVerifyingDrawer;
  const isActionBusy = isCreating || verifyingFilename !== null || isDrawerBusy;

  const closeDrawer = () => {
    if (isDrawerBusy) return;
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
    setActionSuccess(null);
    try {
      const result = await apiClient.settings.createManualBackup();
      setStatus(result.status);
      setActionSuccess('Ruční záloha byla vytvořena a zahájeno stažení. Kopii můžete kdykoli znovu stáhnout z historie.');
      triggerDownload(result.backup.filename);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Ruční zálohu se nepodařilo vytvořit.');
      try {
        const refreshed = await apiClient.settings.backupStatus();
        setStatus(refreshed);
      } catch {
        // Keep current status on refresh error.
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleVerifyRowRestore = async (item: BackupHistoryItem) => {
    if (!isAdmin || isActionBusy) return;
    setVerifyingFilename(item.filename);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await apiClient.settings.verifyBackupRestore(item.filename);
      setStatus(result.status);
      setActionSuccess(
        `Zkušební obnova zálohy z ${formatDateTime(item.createdAt)} proběhla úspěšně (obnovené přílohy: ${result.restored.restoredAttachmentsCount}).`,
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Zkušební obnovu zálohy se nepodařilo dokončit.');
    } finally {
      setVerifyingFilename(null);
    }
  };

  const openUploadDrawer = () => {
    if (!isAdmin || isActionBusy) return;
    setDrawerError(null);
    setSelectedFileName(null);
    setUploadedInfo(null);
    setVerifiedInfo(null);
    setDrawerOpen(true);
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isDrawerBusy) return;

    setSelectedFileName(file.name);
    setDrawerError(null);
    setUploadedInfo(null);
    setVerifiedInfo(null);
    setIsUploading(true);
    try {
      const result = await apiClient.settings.uploadBackup(file);
      setUploadedInfo(result);
      setStatus(result.status);
    } catch (err) {
      setDrawerError(err instanceof ApiError ? err.message : 'Nahraný archiv se nepodařilo ověřit.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleVerifyUploadedRestore = async () => {
    if (!uploadedInfo || isDrawerBusy) return;
    setIsVerifyingDrawer(true);
    setDrawerError(null);
    try {
      const result = await apiClient.settings.verifyBackupRestore(uploadedInfo.backup.filename);
      setVerifiedInfo(result);
      setStatus(result.status);
    } catch (err) {
      setDrawerError(err instanceof ApiError ? err.message : 'Zkušební obnovu nahrané zálohy se nepodařilo dokončit.');
    } finally {
      setIsVerifyingDrawer(false);
    }
  };

  const history = status?.history ?? [];
  const latestItem = history[0] ?? null;

  const failedAutoAttempt = status?.lastAttempt?.status === 'failed'
    ? status.lastAttempt
    : status?.failure
      ? { at: null, status: 'failed' as const, stage: status.failure, message: null, missingAttachments: [] }
      : null;

  const showLatestScopeLimitation = Boolean(latestItem && (latestItem.externalUrls ?? 0) > 0);
  const autoRetainedCount = history.filter((item) => item.kind === 'automatic').length;
  const manualRetainedCount = history.filter((item) => item.kind === 'manual').length;
  const uploadedRetainedCount = history.filter((item) => item.kind === 'uploaded').length;

  const drawerStep: 1 | 2 | 3 | 4 = verifiedInfo
    ? 4
    : isVerifyingDrawer
      ? 3
      : uploadedInfo
        ? 2
        : 1;

  return (
    <>
      <section className="panel overflow-hidden" aria-label="Zálohy">
        <header className="section-heading">
          <div className="min-w-0">
            <h3>Zálohy</h3>
            <p className="text-xs text-muted mt-0.5">
              Další automatická:{' '}
              <span className="font-medium text-ink-secondary tabular-nums">
                {status?.nextScheduledAt ? (
                  <time dateTime={status.nextScheduledAt}>{formatDateTime(status.nextScheduledAt)}</time>
                ) : (
                  'Pondělí 04:00 (Europe/Prague)'
                )}
              </span>
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={openUploadDrawer}
                disabled={isActionBusy}
              >
                <Upload className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Nahrát zálohu
              </Button>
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
              <a ref={downloadTriggerRef} className="sr-only" href="#download-backup" tabIndex={-1} aria-hidden="true">
                Stáhnout
              </a>
            </div>
          )}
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
            {history.length > 0 && (
              <p className="text-ink-secondary">Předchozí platné kopie zůstávají v historii dostupné ke stažení.</p>
            )}
          </div>
        )}

        {actionSuccess && (
          <p role="status" className="border-b border-rule bg-surface-subtle px-4 py-2.5 text-xs font-medium text-ink sm:px-5">
            {actionSuccess}
          </p>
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

        {showLatestScopeLimitation && latestItem && (
          <p className="border-b border-rule bg-surface-subtle px-4 py-2 text-xs text-ink-secondary sm:px-5">
            Nejnovější kopie eviduje {latestItem.externalUrls} cizích externích odkazů URL, které se automaticky nestahují (jsou uvedeny jen v manifestu).
          </p>
        )}

        <div aria-label="Historie záloh">
          {status !== undefined && history.length === 0 ? (
            <p className="px-4 py-4 text-xs text-muted sm:px-5">
              Zatím není uložena žádná kopie zálohy.
            </p>
          ) : history.length > 0 ? (
            <ul className="divide-y divide-rule text-xs">
              {history.map((item) => (
                <li
                  key={item.filename}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-semibold text-ink tabular-nums">
                      <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                    </span>
                    <Badge variant="neutral">{kindLabels[item.kind]}</Badge>
                    <span className="text-muted tabular-nums">{formatBytes(item.size)}</span>
                    {item.restoreVerifiedAt ? (
                      <>
                        <Badge variant="success">Obnova ověřena</Badge>
                        <span className="text-muted tabular-nums">
                          obnova <time dateTime={item.restoreVerifiedAt}>{formatDateTime(item.restoreVerifiedAt)}</time>
                        </span>
                      </>
                    ) : item.integrityVerifiedAt ? (
                      <Badge variant="warning">Integrita ověřena</Badge>
                    ) : (
                      <Badge variant="neutral">Neověřeno</Badge>
                    )}
                    {item.originalFilename && (
                      <span className="text-muted truncate max-w-[16rem]" title={item.originalFilename}>
                        {item.originalFilename}
                      </span>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!item.restoreVerifiedAt && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          isLoading={verifyingFilename === item.filename}
                          loadingText="Ověřuji…"
                          disabled={isActionBusy}
                          onClick={() => void handleVerifyRowRestore(item)}
                          aria-label={`Ověřit obnovu kopie z ${formatDateTime(item.createdAt)}`}
                        >
                          Ověřit obnovu
                        </Button>
                      )}
                      <a
                        className="inline-flex items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-surface-subtle hover:text-ink transition-colors shrink-0"
                        href={apiClient.settings.backupDownloadUrl(item.filename)}
                        aria-label={`Stáhnout kopii z ${formatDateTime(item.createdAt)}`}
                      >
                        Stáhnout
                      </a>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <footer className="border-t border-rule px-4 py-3 text-xs text-ink-secondary space-y-2 sm:px-5">
          <p>
            Archiv ZIP obsahuje citlivou evidenci zákazníků, plateb a dokumentů — po stažení jej ukládejte bezpečně.
          </p>

          <details className="backup-details">
            <summary className="backup-details-toggle">
              <span>Podrobnosti</span>
              <ChevronDown size={14} className="backup-details-chevron" aria-hidden="true" />
            </summary>

            <div className="backup-details-body text-xs text-ink-secondary">
              <dl className="backup-details-dl tabular-nums">
                <div>
                  <dt className="text-muted">Obsah nejnovější kopie</dt>
                  <dd className="font-medium text-ink">
                    {latestItem ? (
                      <>
                        Mimo DB v ZIPu: {latestItem.managedAttachments ?? 0} · Uvnitř DB: {latestItem.embeddedAttachments ?? 0} · Cizí URL: {latestItem.externalUrls ?? 0}
                      </>
                    ) : (
                      'Zatím bez záznamu.'
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="text-muted">Formát a manifest</dt>
                  <dd className="font-medium text-ink">
                    {latestItem?.format ?? 'rental-full-zip-v2'} · databázový dump, manifest se SHA‑256 a originály spravovaných příloh
                  </dd>
                </div>

                <div>
                  <dt className="text-muted">Poslední ověřená obnova</dt>
                  <dd className="font-medium text-ink break-words">
                    {status?.verifiedAt && status.verifiedBackupAt ? (
                      <>
                        <time dateTime={status.verifiedAt}>{formatDateTime(status.verifiedAt)}</time>
                        {status.verifiedBackupFilename && (
                          <span className="block text-muted font-normal truncate" title={status.verifiedBackupFilename}>
                            Zdrojová kopie: {status.verifiedBackupFilename}
                          </span>
                        )}
                        {status.verifiedBackupRetained === false && (
                          <span className="block font-normal text-warning">
                            Kopie již byla odstraněna retencí (mimo aktuální historii)
                          </span>
                        )}
                      </>
                    ) : (
                      'Zatím bez záznamu.'
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="text-muted">Retence a plán</dt>
                  <dd className="font-medium text-ink">
                    Automaticky každé pondělí ve 04:00 (Europe/Prague). Limity: {autoRetainedCount}/{status?.retention?.automatic ?? 5} automatických · {manualRetainedCount}/{status?.retention?.manual ?? 5} ručních · {uploadedRetainedCount}/{status?.retention?.uploaded ?? 3} nahraných.
                  </dd>
                </div>
              </dl>

              <p className="text-muted">
                Zkušební i provozní obnova probíhá vždy do nové databáze a odděleného adresáře příloh (<code className="font-mono text-ink-secondary">node ops/backup.mjs restore &lt;soubor.zip&gt; restore_&lt;nazev&gt; &lt;novy_adresar_priloh&gt;</code>); přepnutí živé aplikace je samostatný provozní krok.
              </p>
            </div>
          </details>
        </footer>
      </section>

      {drawerOpen && isAdmin && createPortal(
        <div className="workspace-drawer-overlay">
          <div
            ref={drawerRef}
            className="workspace-drawer documents-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-upload-title"
          >
            <div className="dialog-heading flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-md bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
                  <ArchiveRestore className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 id="backup-upload-title" className="text-base font-semibold text-ink">Nahrát a ověřit zálohu</h2>
                  <p className="text-xs text-muted mt-0.5">
                    Kontrola manifestu, SHA‑256 a zkušební obnova do izolované databáze
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                disabled={isDrawerBusy}
                aria-label="Zavřít dialog"
                className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="dialog-body flex-1 overflow-y-auto space-y-4 min-h-0 text-xs">
              <div className="backup-steps-strip" aria-label="Průběh ověření">
                <span className="backup-step-pill" data-state={drawerStep > 1 ? 'done' : 'active'}>1. Nahrání</span>
                <span className="backup-step-pill" data-state={drawerStep > 2 ? 'done' : drawerStep === 2 ? 'active' : 'pending'}>2. Kontrola</span>
                <span className="backup-step-pill" data-state={drawerStep > 3 ? 'done' : drawerStep === 3 ? 'active' : 'pending'}>3. Obnova</span>
                <span className="backup-step-pill" data-state={drawerStep === 4 ? 'active' : 'pending'}>4. Výsledek</span>
              </div>

              {drawerError && (
                <div role="alert" className="rounded-panel border border-danger-border bg-danger-soft/70 p-3 text-danger space-y-1">
                  <p className="font-semibold">Archiv nebyl přijat nebo obnova selhala</p>
                  <p className="break-words">{drawerError}</p>
                </div>
              )}

              <div className="space-y-2 rounded-panel border border-rule p-3.5 bg-surface-subtle/50">
                <label className="block space-y-1.5">
                  <span className="block font-semibold text-ink">Vyberte archiv zálohy (.zip)</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    disabled={isDrawerBusy}
                    onChange={(e) => void handleFileSelected(e)}
                    className="block w-full text-xs text-ink-secondary file:mr-3 file:rounded-control file:border file:border-rule-strong file:bg-surface file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-surface-subtle cursor-pointer"
                  />
                </label>
                {selectedFileName && (
                  <p className="text-muted">Vybraný soubor: <span className="font-medium text-ink">{selectedFileName}</span></p>
                )}
                {isUploading && (
                  <p role="status" className="font-medium text-primary-ink">Nahrávám a kontroluji manifest i SHA‑256 archivu…</p>
                )}
              </div>

              {uploadedInfo && (
                <section className="rounded-panel border border-rule p-3.5 space-y-2.5" aria-label="Výsledek kontroly archivu">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-ink text-sm">Výsledek kontroly archivu</h3>
                    <Badge variant={verifiedInfo ? 'success' : 'warning'}>
                      {verifiedInfo ? 'Obnova ověřena' : 'Integrita ověřena'}
                    </Badge>
                  </div>

                  <dl className="grid grid-cols-2 gap-2.5 tabular-nums">
                    <div>
                      <dt className="text-muted">Datum zálohy</dt>
                      <dd className="font-semibold text-ink">
                        {uploadedInfo.inspection.createdAt ? (
                          <time dateTime={uploadedInfo.inspection.createdAt}>{formatDateTime(uploadedInfo.inspection.createdAt)}</time>
                        ) : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Velikost a formát</dt>
                      <dd className="font-semibold text-ink">
                        {formatBytes(uploadedInfo.inspection.zipBytes)} · {uploadedInfo.inspection.format}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Obsah příloh</dt>
                      <dd className="font-semibold text-ink">
                        Mimo DB: {uploadedInfo.inspection.managedAttachments} · Uvnitř DB: {uploadedInfo.inspection.embeddedAttachments ?? 0}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Verze schématu</dt>
                      <dd className="font-semibold text-ink">
                        {uploadedInfo.inspection.schemaVersion?.migrationCount ?? '—'} migrací (kompatibilní)
                      </dd>
                    </div>
                    {uploadedInfo.inspection.counts && (
                      <div className="col-span-2">
                        <dt className="text-muted">Evidence v archivu</dt>
                        <dd className="font-medium text-ink">
                          Zákazníci: {uploadedInfo.inspection.counts.customers ?? 0} · Platby: {uploadedInfo.inspection.counts.payments ?? 0} · Dokumenty: {uploadedInfo.inspection.counts.documents ?? 0}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {uploadedInfo.inspection.externalUrls > 0 && (
                    <p className="text-muted">
                      Cizí externí odkazy URL v manifestu: {uploadedInfo.inspection.externalUrls} (nestahují se automaticky).
                    </p>
                  )}
                </section>
              )}

              {isVerifyingDrawer && (
                <div role="status" className="rounded-panel border border-rule bg-surface-subtle p-3 font-medium text-primary-ink">
                  Probíhá zkušební obnova databáze a příloh do nové izolované databáze a odděleného adresáře…
                </div>
              )}

              {verifiedInfo && (
                <section className="rounded-panel border border-rule bg-surface-subtle/60 p-3.5 space-y-2" aria-label="Výsledek zkušební obnovy">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-ink text-sm">Výsledek zkušební obnovy</h3>
                    <Badge variant="success">Obnova ověřena</Badge>
                  </div>
                  <p className="text-ink-secondary tabular-nums">
                    Ověřeno v izolaci: zákazníci {verifiedInfo.restored.customers}, platby {verifiedInfo.restored.payments}, dokumenty {verifiedInfo.restored.documents}, obnovené přílohy se shodným SHA‑256: {verifiedInfo.restored.restoredAttachmentsCount}.
                  </p>
                  <p className="text-muted">
                    Živá databáze ani živá složka příloh nebyly přepsány; případné přepnutí provozu na obnovenou kopii je samostatný provozní krok.
                  </p>
                </section>
              )}
            </div>

            <div className="dialog-actions flex flex-wrap items-center justify-end gap-2">
              {uploadedInfo && (
                <a
                  className="inline-flex items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-3 py-2 text-xs font-semibold text-ink-secondary hover:bg-surface-subtle hover:text-ink transition-colors mr-auto"
                  href={apiClient.settings.backupDownloadUrl(uploadedInfo.backup.filename)}
                >
                  Stáhnout přijatý ZIP
                </a>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={closeDrawer} disabled={isDrawerBusy}>
                Zavřít
              </Button>
              {uploadedInfo && !verifiedInfo && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={isVerifyingDrawer}
                  loadingText="Ověřuji obnovu…"
                  disabled={isDrawerBusy}
                  onClick={() => void handleVerifyUploadedRestore()}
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
