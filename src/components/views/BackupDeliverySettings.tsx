import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, Check, Cloud, Copy, ExternalLink, Loader2, RefreshCw, Unlink, X } from 'lucide-react';
import { apiClient, ApiError, type BackupDeliveryConfig } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useDirtyForm } from '../../hooks/useDirtyForm';
import { useOnClickOutside, useOnEscape } from '../../hooks/useDismiss';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

const formatDateTime = (date: string) => new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  dateStyle: 'medium',
  timeStyle: 'short',
}).format(new Date(date));

function extractHostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export function BackupDeliverySettings({ hasServerBackup }: { hasServerBackup: boolean }) {
  const { addToast } = useApp();
  const [config, setConfig] = useState<BackupDeliveryConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<'google' | 'webhook' | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingQuickTest, setIsSendingQuickTest] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiClient.settings.backupDelivery();
      setConfig(data);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Nastavení vzdálených záloh se nepodařilo načíst.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleQuickSync = async () => {
    if (isSyncing || !config?.googleDrive.connected || !hasServerBackup) return;
    setIsSyncing(true);
    try {
      const res = await apiClient.settings.syncGoogleDrive();
      setConfig(res.config);
      addToast(`Záloha „${res.filename}“ byla nahrána na Google Disk.`, 'success');
    } catch (err) {
      addToast(err instanceof ApiError ? err.message : 'Nahrání zálohy na Google Disk se nepodařilo.', 'error');
      void loadConfig();
    } finally {
      setIsSyncing(false);
    }
  };

  const handleQuickWebhookTest = async () => {
    if (isSendingQuickTest || !config?.webhook.url) return;
    setIsSendingQuickTest(true);
    try {
      const res = await apiClient.settings.testBackupWebhook();
      setConfig(res.config);
      addToast('Testovací upozornění bylo úspěšně odesláno.', 'success');
    } catch (err) {
      addToast(err instanceof ApiError ? err.message : 'Testovací upozornění se nepodařilo odeslat.', 'error');
      void loadConfig();
    } finally {
      setIsSendingQuickTest(false);
    }
  };

  const g = config?.googleDrive;
  const w = config?.webhook;
  const webhookHost = w?.url ? extractHostname(w.url) : null;

  const googleBadge = !g
    ? { variant: 'neutral' as const, label: 'Načítám…' }
    : g.connected && g.enabled
      ? { variant: 'success' as const, label: 'Propojeno' }
      : g.connected
        ? { variant: 'neutral' as const, label: 'Pozastaveno' }
        : (g.clientId && g.hasClientSecret) || g.usingEnvOAuthCredentials
          ? { variant: 'warning' as const, label: 'Čeká na propojení' }
          : { variant: 'neutral' as const, label: 'Nenastaveno' };

  const webhookBadge = !w
    ? { variant: 'neutral' as const, label: 'Načítám…' }
    : w.enabled && w.url
      ? { variant: 'success' as const, label: 'Aktivní' }
      : w.url
        ? { variant: 'warning' as const, label: 'Vypnuto' }
        : { variant: 'neutral' as const, label: 'Nenastaveno' };

  return (
    <>
      <section className="panel overflow-hidden" aria-label="Vzdálené úložiště a upozornění">
        <header className="section-toolbar backup-toolbar">
          <div className="section-toolbar-row backup-toolbar-row">
            <div className="min-w-0">
              <div className="section-toolbar-title">
                <h3>Vzdálené úložiště a upozornění</h3>
              </div>
              <p className="text-xs text-muted mt-0.5">
                Automatické ukládání záloh mimo server na Google Disk a webhook upozornění při událostech zálohování.
              </p>
            </div>
          </div>
        </header>

        {loadError && (
          <div role="alert" className="border-b border-rule px-4 py-3 text-xs text-danger flex flex-wrap items-center justify-between gap-2 sm:px-5">
            <span>{loadError}</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => void loadConfig()}>
              Zkusit znovu
            </Button>
          </div>
        )}

        {!loadError && loading && !config && (
          <p role="status" className="px-4 py-3 text-xs text-muted sm:px-5">
            Načítám nastavení vzdálených záloh…
          </p>
        )}

        {config && (
          <div className="backup-delivery-rows divide-y divide-rule">
            <div className="backup-delivery-row">
              <div className="backup-delivery-info">
                <div className="backup-delivery-heading">
                  <span className="backup-delivery-icon" aria-hidden="true">
                    <Cloud className="w-4 h-4 text-primary-ink" />
                  </span>
                  <span className="font-semibold text-sm text-ink">Google Disk</span>
                  <Badge variant={googleBadge.variant}>{googleBadge.label}</Badge>
                </div>
                <p className="text-xs text-ink-secondary">
                  {g?.connected ? (
                    <>
                      Účet <strong className="text-ink">{g.connectedEmail || 'Google účet'}</strong>, složka{' '}
                      {g.folderId ? (
                        <a
                          href={`https://drive.google.com/drive/folders/${encodeURIComponent(g.folderId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-full items-center gap-1 font-semibold text-primary-ink hover:underline"
                        >
                          <span className="break-all">{g.folderName || 'RentalAdmin Zálohy'}</span>
                          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : <strong className="text-ink">{g.folderName || 'RentalAdmin Zálohy'}</strong>}
                      {g.lastUploadAt && (
                        <>, poslední nahrání <span className="tabular-nums">{formatDateTime(g.lastUploadAt)}</span></>
                      )}
                    </>
                  ) : (
                    'Propojte účet Google Disku pro automatické ukládání šifrovaných záloh mimo tento server.'
                  )}
                </p>
                {g?.connected && (
                  <p className="text-xs text-muted">Z Google Disku stáhněte soubor .backup a načtěte ho přímo přes Nahrát a obnovit zálohu.</p>
                )}
                {g?.lastError && (
                  <p role="status" className="text-xs text-danger break-words">{g.lastError}</p>
                )}
                {config.envOverrides.hasEnvRclone && (
                  <p className="text-xs text-muted">Na serveru je zároveň aktivní systémová replikace vzdáleného úložiště.</p>
                )}
              </div>
              <div className="backup-delivery-actions">
                {g?.connected && hasServerBackup && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={isSyncing}
                    loadingText="Nahrávám…"
                    onClick={() => void handleQuickSync()}
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                    Nahrát poslední zálohu
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveDrawer('google')}
                >
                  Nastavit Google Disk
                </Button>
              </div>
            </div>

            <div className="backup-delivery-row">
              <div className="backup-delivery-info">
                <div className="backup-delivery-heading">
                  <span className="backup-delivery-icon" aria-hidden="true">
                    <Bell className="w-4 h-4 text-primary-ink" />
                  </span>
                  <span className="font-semibold text-sm text-ink">Webhook upozornění</span>
                  <Badge variant={webhookBadge.variant}>{webhookBadge.label}</Badge>
                </div>
                <p className="text-xs text-ink-secondary">
                  {w?.url ? (
                    <>
                      Cíl <strong className="text-ink">{webhookHost || w.url}</strong>,{' '}
                      {w.notifyOnSuccess && w.notifyOnFailure
                        ? 'při selhání i úspěchu'
                        : w.notifyOnSuccess
                          ? 'při úspěšné záloze'
                          : 'při selhání zálohy'}
                      {w.lastSentAt && (
                        <>, naposledy {w.lastStatus === 'ok' ? 'doručeno' : 'selhalo'} <span className="tabular-nums">{formatDateTime(w.lastSentAt)}</span></>
                      )}
                    </>
                  ) : (
                    'Nastavte HTTPS webhook (např. Discord, Slack, ntfy nebo vlastní endpoint) pro oznámení o stavu záloh.'
                  )}
                </p>
                {w?.lastError && (
                  <p role="status" className="text-xs text-danger break-words">{w.lastError}</p>
                )}
                {config.envOverrides.hasEnvWebhook && (
                  <p className="text-xs text-muted">Na serveru je zároveň nastavený výchozí webhook z prostředí.</p>
                )}
              </div>
              <div className="backup-delivery-actions">
                {w?.url && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={isSendingQuickTest}
                    loadingText="Odesílám…"
                    onClick={() => void handleQuickWebhookTest()}
                  >
                    Odeslat test
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveDrawer('webhook')}
                >
                  Nastavit webhook
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>

      {activeDrawer === 'google' && config && (
        <GoogleDriveDrawer
          config={config}
          onClose={() => setActiveDrawer(null)}
          onConfigUpdated={(next) => setConfig(next)}
        />
      )}

      {activeDrawer === 'webhook' && config && (
        <WebhookDrawer
          config={config}
          onClose={() => setActiveDrawer(null)}
          onConfigUpdated={(next) => setConfig(next)}
        />
      )}
    </>
  );
}

function GoogleDriveDrawer({
  config,
  onClose,
  onConfigUpdated,
}: {
  config: BackupDeliveryConfig;
  onClose: () => void;
  onConfigUpdated: (next: BackupDeliveryConfig) => void;
}) {
  const { addToast } = useApp();
  const drawerRef = useRef<HTMLDivElement>(null);
  const g = config.googleDrive;

  const [enabled, setEnabled] = useState(g.enabled);
  const [uploadManual, setUploadManual] = useState(g.uploadManualBackups);
  const [clientId, setClientId] = useState(g.clientId);
  const [clientSecret, setClientSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [folderName, setFolderName] = useState(g.folderName || 'RentalAdmin Zálohy');
  const [folderId, setFolderId] = useState(g.folderId);

  const [isSaving, setIsSaving] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  const isBusy = isSaving || isConnecting || isTesting || isDisconnecting;

  const requestClose = useDirtyForm(
    drawerRef,
    onClose,
    true,
    () => (
      enabled !== g.enabled
      || uploadManual !== g.uploadManualBackups
      || clientId.trim() !== g.clientId
      || clientSecret.trim() !== ''
      || clearSecret
      || folderName.trim() !== (g.folderName || 'RentalAdmin Zálohy')
      || folderId.trim() !== g.folderId
    ),
  );

  useOnEscape(() => { if (!isBusy) void requestClose(); }, true);
  useOnClickOutside(drawerRef, () => { if (!isBusy) void requestClose(); }, true);

  const buildSavePayload = () => ({
    googleDrive: {
      ...(g.connected ? { enabled } : {}),
      uploadManualBackups: uploadManual,
      clientId: clientId.trim(),
      ...(clearSecret ? { clearClientSecret: true } : clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
      folderName: folderName.trim() || 'RentalAdmin Zálohy',
      folderId: folderId.trim(),
    },
  });

  const handleSave = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (isBusy) return;
    setError(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      const updated = await apiClient.settings.updateBackupDelivery(buildSavePayload());
      onConfigUpdated(updated);
      setClientSecret('');
      setClearSecret(false);
      setStatusMessage('Nastavení Google Disku bylo uloženo.');
      addToast('Nastavení Google Disku bylo uloženo.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nastavení Google Disku se nepodařilo uložit.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConnect = async () => {
    if (isBusy) return;
    setError(null);
    setStatusMessage(null);
    setIsConnecting(true);
    try {
      const hasAnyCreds = (clientId.trim() && (clientSecret.trim() || (g.hasClientSecret && !clearSecret))) || g.usingEnvOAuthCredentials;
      if (!hasAnyCreds) {
        setError('Nejprve zadejte OAuth Client ID a Client Secret z Google Cloud Console.');
        setIsConnecting(false);
        return;
      }
      const updated = await apiClient.settings.updateBackupDelivery(buildSavePayload());
      onConfigUpdated(updated);
      setClientSecret('');
      setClearSecret(false);
      const { authUrl } = await apiClient.settings.startGoogleDriveAuth();
      window.location.assign(authUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Zahájení propojení s Google Diskem se nezdařilo.');
      setIsConnecting(false);
    }
  };

  const handleTest = async () => {
    if (isBusy) return;
    setError(null);
    setStatusMessage(null);
    setIsTesting(true);
    try {
      const res = await apiClient.settings.testGoogleDrive();
      onConfigUpdated(res.config);
      setStatusMessage(`Připojení ověřeno (${res.email || 'Google účet'}, složka „${res.folderName}“).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Připojení ke Google Disku se nepodařilo ověřit.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleDisconnect = async () => {
    if (isBusy) return;
    setError(null);
    setStatusMessage(null);
    setIsDisconnecting(true);
    try {
      const updated = await apiClient.settings.disconnectGoogleDrive();
      onConfigUpdated(updated);
      setEnabled(false);
      setConfirmDisconnect(false);
      setStatusMessage('Účet Google Disku byl odpojen.');
      addToast('Google Disk byl odpojen od záloh.', 'info');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Google Disk se nepodařilo odpojit.');
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleCopyRedirect = async () => {
    if (!config.redirectUri) return;
    try {
      await navigator.clipboard.writeText(config.redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      addToast('Přesměrovací adresu zkopírujte ručně z pole níže.', 'info');
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={drawerRef}
        className="workspace-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="google-drive-drawer-title"
      >
        <div className="dialog-heading flex items-start justify-between gap-3 bg-surface">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <Cloud className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="google-drive-drawer-title" className="text-base font-semibold text-ink">Nastavení Google Disku</h2>
              <p className="text-xs text-muted mt-0.5">
                {g.connected
                  ? `Propojeno s účtem ${g.connectedEmail || 'Google'}`
                  : 'Přímé OAuth 2.0 propojení bez nutnosti nastavovat rclone na serveru.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void requestClose()}
            disabled={isBusy}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form id="google-drive-form" onSubmit={(e) => void handleSave(e)} className="flex flex-col flex-1 min-h-0 overflow-hidden bg-surface">
          <div className="dialog-body flex-1 overflow-y-auto space-y-4 min-h-0 text-xs bg-surface">
            {error && (
              <p role="alert" className="rounded-panel border border-danger-border bg-danger-soft/70 p-3 text-danger break-words">
                {error}
              </p>
            )}
            {statusMessage && (
              <p role="status" className="rounded-panel border border-success-border bg-success-soft/70 p-3 text-success break-words">
                {statusMessage}
              </p>
            )}

            <div className="rounded-panel border border-rule bg-surface-subtle/60 p-3 space-y-2">
              <p className="font-semibold text-ink">Postup propojení v Google Cloud Console</p>
              <ol className="list-decimal pl-4 space-y-1 text-ink-secondary">
                <li>Zapněte v projektu <strong>Google Drive API</strong> a vytvořte OAuth klienta typu <strong>Web application</strong>.</li>
                <li>Do pole <strong>Authorized redirect URIs</strong> vložte přesně tuto adresu:</li>
                <li>Vyplňte <strong>Client ID</strong> a <strong>Client Secret</strong> níže a klikněte na <strong>Propojit s Google Diskem</strong>.</li>
              </ol>
              <div className="flex items-center gap-2 pt-1" data-no-dirty>
                <input
                  type="text"
                  readOnly
                  value={config.redirectUri}
                  aria-label="Přesměrovací URI pro Google OAuth"
                  className="form-control flex-1 min-w-0 font-mono text-xs bg-surface text-ink"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopyRedirect()}>
                  {copiedUri ? <Check className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5 mr-1" aria-hidden="true" />}
                  {copiedUri ? 'Zkopírováno' : 'Zkopírovat'}
                </Button>
              </div>
            </div>

            {g.connected ? (
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="mt-0.5 rounded border-field-border text-primary focus:ring-primary"
                />
                <span>
                  <strong className="block text-ink">Automaticky nahrávat týdenní zálohy na Google Disk</strong>
                  <span className="text-muted">Po úspěšném vytvoření a ověření automatické zálohy ji systém nahraje do vybrané složky.</span>
                </span>
              </label>
            ) : (
              <p className="text-muted">Automatické nahrávání na Google Disk se zapne hned po úspěšném propojení účtu.</p>
            )}

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={uploadManual}
                onChange={(e) => setUploadManual(e.target.checked)}
                className="mt-0.5 rounded border-field-border text-primary focus:ring-primary"
              />
              <span>
                <strong className="block text-ink">Nahrávat na Google Disk i ruční zálohy</strong>
                <span className="text-muted">Ruční zálohy spuštěné z aplikace se kromě stažení uloží i na Google Disk.</span>
              </span>
            </label>

            <div>
              <label htmlFor="gdrive-client-id" className="block font-semibold text-ink-secondary mb-1">
                OAuth Client ID
              </label>
              <input
                id="gdrive-client-id"
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={g.usingEnvOAuthCredentials ? 'Používá se výchozí ze serveru' : 'např. 1234567890-abc.apps.googleusercontent.com'}
                className="form-control w-full"
                data-initial-focus="true"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="gdrive-client-secret" className="font-semibold text-ink-secondary">
                  OAuth Client Secret
                </label>
                {g.hasClientSecret && !clearSecret && (
                  <span className="text-xs font-medium text-success">Uloženo (šifrovaně)</span>
                )}
              </div>
              <input
                id="gdrive-client-secret"
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                disabled={clearSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={g.hasClientSecret ? 'Ponechte prázdné pro zachování uloženého klíče' : 'Zadejte Client Secret'}
                className="form-control w-full disabled:opacity-60"
              />
              {g.hasClientSecret && (
                <label className="inline-flex items-center gap-1.5 mt-1.5 text-ink-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clearSecret}
                    onChange={(e) => {
                      setClearSecret(e.target.checked);
                      if (e.target.checked) setClientSecret('');
                    }}
                    className="rounded border-field-border text-primary focus:ring-primary"
                  />
                  <span>Odebrat uložený Client Secret</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="gdrive-folder-name" className="block font-semibold text-ink-secondary mb-1">
                  Název složky na Google Disku
                </label>
                <input
                  id="gdrive-folder-name"
                  type="text"
                  maxLength={120}
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  className="form-control w-full"
                />
              </div>
              <div>
                <label htmlFor="gdrive-folder-id" className="block font-semibold text-ink-secondary mb-1">
                  ID existující složky (volitelné)
                </label>
                <input
                  id="gdrive-folder-id"
                  type="text"
                  maxLength={128}
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                  placeholder="Vytvoří se automaticky"
                  aria-describedby="gdrive-folder-id-hint"
                  className="form-control w-full"
                />
                <p id="gdrive-folder-id-hint" className="mt-1 text-muted">
                  Vyplněné ID určuje cílovou složku. Pro výběr podle názvu nechte ID prázdné.
                </p>
              </div>
            </div>

            {g.connected && g.lastUploadFilename && (
              <div className="rounded-panel border border-rule p-2.5 text-ink-secondary space-y-0.5">
                <div>Poslední nahraný archiv: <strong className="text-ink">{g.lastUploadFilename}</strong></div>
                {g.lastUploadAt && <div className="tabular-nums">Čas nahrání: {formatDateTime(g.lastUploadAt)}</div>}
              </div>
            )}

            {g.connected && confirmDisconnect && (
              <div className="rounded-panel border border-danger-border bg-danger-soft/50 p-3 space-y-2">
                <p className="text-ink font-medium">Odpojit Google Disk? Již nahrané soubory na Disku zůstanou zachovány.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmDisconnect(false)} disabled={isBusy}>
                    Ponechat
                  </Button>
                  <Button type="button" variant="danger" size="sm" isLoading={isDisconnecting} loadingText="Odpojuji…" onClick={() => void handleDisconnect()}>
                    Potvrdit odpojení
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="dialog-actions border-t border-rule bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              {g.connected && !confirmDisconnect && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDisconnect(true)} disabled={isBusy}>
                  <Unlink className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  Odpojit
                </Button>
              )}
              {g.connected && (
                <Button type="button" variant="secondary" size="sm" isLoading={isTesting} loadingText="Ověřuji…" disabled={isBusy} onClick={() => void handleTest()}>
                  Ověřit připojení
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button type="button" variant="secondary" size="sm" onClick={() => void requestClose()} disabled={isBusy}>
                Zrušit
              </Button>
              <Button type="submit" variant="secondary" size="sm" isLoading={isSaving} loadingText="Ukládám…" disabled={isBusy}>
                Uložit nastavení
              </Button>
              <Button type="button" variant="primary" size="sm" isLoading={isConnecting} loadingText="Přesměrovávám…" disabled={isBusy} onClick={() => void handleConnect()}>
                <ExternalLink className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                {g.connected ? 'Přepojit Google účet' : 'Propojit s Google Diskem'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

function WebhookDrawer({
  config,
  onClose,
  onConfigUpdated,
}: {
  config: BackupDeliveryConfig;
  onClose: () => void;
  onConfigUpdated: (next: BackupDeliveryConfig) => void;
}) {
  const { addToast } = useApp();
  const drawerRef = useRef<HTMLDivElement>(null);
  const w = config.webhook;

  const [enabled, setEnabled] = useState(w.enabled);
  const [url, setUrl] = useState(w.url);
  const [token, setToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [notifyOnFailure, setNotifyOnFailure] = useState(w.notifyOnFailure);
  const [notifyOnSuccess, setNotifyOnSuccess] = useState(w.notifyOnSuccess);

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isBusy = isSaving || isTesting;

  const requestClose = useDirtyForm(
    drawerRef,
    onClose,
    true,
    () => (
      enabled !== w.enabled
      || url.trim() !== w.url
      || token.trim() !== ''
      || clearToken
      || notifyOnFailure !== w.notifyOnFailure
      || notifyOnSuccess !== w.notifyOnSuccess
    ),
  );

  useOnEscape(() => { if (!isBusy) void requestClose(); }, true);
  useOnClickOutside(drawerRef, () => { if (!isBusy) void requestClose(); }, true);

  const validateClient = (): boolean => {
    const trimmed = url.trim();
    if (enabled && !trimmed) {
      setUrlError('Pro aktivní webhook upozornění zadejte platnou HTTPS adresu.');
      return false;
    }
    if (trimmed && !/^https:\/\//i.test(trimmed)) {
      setUrlError('Webhook musí používat zabezpečený protokol HTTPS.');
      return false;
    }
    return true;
  };

  const buildPayload = () => ({
    webhook: {
      enabled,
      url: url.trim(),
      ...(clearToken ? { clearToken: true } : token.trim() ? { token: token.trim() } : {}),
      notifyOnFailure,
      notifyOnSuccess,
    },
  });

  const handleSave = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (isBusy) return;
    setError(null);
    setUrlError(null);
    setStatusMessage(null);
    if (!validateClient()) return;
    setIsSaving(true);
    try {
      const updated = await apiClient.settings.updateBackupDelivery(buildPayload());
      onConfigUpdated(updated);
      setToken('');
      setClearToken(false);
      setStatusMessage('Nastavení webhooku bylo uloženo.');
      addToast('Nastavení webhooku bylo uloženo.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nastavení webhooku se nepodařilo uložit.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    if (isBusy) return;
    setError(null);
    setUrlError(null);
    setStatusMessage(null);
    if (!url.trim()) {
      setUrlError('Zadejte platnou HTTPS adresu webhooku.');
      return;
    }
    if (!/^https:\/\//i.test(url.trim())) {
      setUrlError('Webhook musí používat zabezpečený protokol HTTPS.');
      return;
    }
    setIsTesting(true);
    try {
      const saved = await apiClient.settings.updateBackupDelivery(buildPayload());
      onConfigUpdated(saved);
      setToken('');
      setClearToken(false);
      const res = await apiClient.settings.testBackupWebhook();
      onConfigUpdated(res.config);
      setStatusMessage(`Testovací upozornění bylo doručeno (${formatDateTime(res.sentAt)}).`);
      addToast('Testovací upozornění bylo úspěšně odesláno.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Testovací upozornění se nepodařilo odeslat.');
    } finally {
      setIsTesting(false);
    }
  };

  return createPortal(
    <div className="workspace-drawer-overlay">
      <div
        ref={drawerRef}
        className="workspace-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="webhook-drawer-title"
      >
        <div className="dialog-heading flex items-start justify-between gap-3 bg-surface">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-control bg-primary-soft text-primary-ink border border-primary/20 shrink-0">
              <Bell className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="webhook-drawer-title" className="text-base font-semibold text-ink">Webhook upozornění</h2>
              <p className="text-xs text-muted mt-0.5">
                Odesílá JSON POST oznámení o průběhu nebo selhání záloh na vlastní zabezpečený HTTPS endpoint.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void requestClose()}
            disabled={isBusy}
            aria-label="Zavřít dialog"
            className="p-1.5 rounded-control text-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form id="webhook-form" noValidate onSubmit={(e) => void handleSave(e)} className="flex flex-col flex-1 min-h-0 overflow-hidden bg-surface">
          <div className="dialog-body flex-1 overflow-y-auto space-y-4 min-h-0 text-xs bg-surface">
            {error && (
              <p role="alert" className="rounded-panel border border-danger-border bg-danger-soft/70 p-3 text-danger break-words">
                {error}
              </p>
            )}
            {statusMessage && (
              <p role="status" className="rounded-panel border border-success-border bg-success-soft/70 p-3 text-success break-words">
                {statusMessage}
              </p>
            )}

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                id="webhook-enabled"
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="mt-0.5 rounded border-field-border text-primary focus:ring-primary"
              />
              <span>
                <strong className="block text-ink">Povolit webhook upozornění</strong>
                <span className="text-muted">Systém bude automaticky odesílat upozornění podle zvolených událostí níže.</span>
              </span>
            </label>

            <div>
              <label htmlFor="webhook-url" className="block font-semibold text-ink-secondary mb-1">
                HTTPS URL webhooku
              </label>
              <input
                id="webhook-url"
                type="url"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setUrlError(null); }}
                aria-invalid={Boolean(urlError)}
                aria-describedby={urlError ? 'webhook-url-error webhook-url-help' : 'webhook-url-help'}
                placeholder="https://hooks.example.com/services/..."
                className="form-control w-full"
                data-initial-focus="true"
              />
              {urlError && <p id="webhook-url-error" role="alert" className="mt-1 text-danger">{urlError}</p>}
              <p id="webhook-url-help" className="text-xs text-muted mt-1">Povolena je pouze veřejná HTTPS adresa (ne lokální ani interní síť).</p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="webhook-token" className="font-semibold text-ink-secondary">
                  Autorizační token (Bearer, volitelné)
                </label>
                {w.hasToken && !clearToken && (
                  <span className="text-xs font-medium text-success">Uloženo (šifrovaně)</span>
                )}
              </div>
              <input
                id="webhook-token"
                type="password"
                autoComplete="new-password"
                value={token}
                disabled={clearToken}
                onChange={(e) => setToken(e.target.value)}
                placeholder={w.hasToken ? 'Ponechte prázdné pro zachování uloženého tokenu' : 'Odešle se v hlavičce Authorization: Bearer'}
                className="form-control w-full disabled:opacity-60"
              />
              {w.hasToken && (
                <label className="inline-flex items-center gap-1.5 mt-1.5 text-ink-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={clearToken}
                    onChange={(e) => {
                      setClearToken(e.target.checked);
                      if (e.target.checked) setToken('');
                    }}
                    className="rounded border-field-border text-primary focus:ring-primary"
                  />
                  <span>Odebrat uložený token</span>
                </label>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="font-semibold text-ink-secondary">Kdy upozornění odeslat</p>
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={notifyOnFailure}
                  onChange={(e) => setNotifyOnFailure(e.target.checked)}
                  className="rounded border-field-border text-primary focus:ring-primary"
                />
                <span className="text-ink">Při selhání zálohy</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={notifyOnSuccess}
                  onChange={(e) => setNotifyOnSuccess(e.target.checked)}
                  className="rounded border-field-border text-primary focus:ring-primary"
                />
                <span className="text-ink">I při úspěšném dokončení zálohy</span>
              </label>
            </div>
          </div>

          <div className="dialog-actions border-t border-rule bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
            <Button type="button" variant="secondary" size="sm" onClick={() => void requestClose()} disabled={isBusy}>
              Zrušit
            </Button>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button type="button" variant="secondary" size="sm" isLoading={isTesting} loadingText="Odesílám…" disabled={isBusy} onClick={() => void handleTest()}>
                Uložit a odeslat test
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isSaving} loadingText="Ukládám…" disabled={isBusy}>
                Uložit nastavení
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export function GoogleDriveCallbackView() {
  const { user } = useAuth();
  const { addToast } = useApp();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const handledRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    if (user?.role !== 'admin') {
      navigate('/settings', { replace: true });
      return;
    }

    const oauthError = params.get('error');
    if (oauthError) {
      addToast('Propojení s Google Diskem bylo zrušeno nebo odmítnuto.', 'error');
      navigate('/settings?tab=backup', { replace: true });
      return;
    }

    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) {
      setError('Odpověď od Googlu neobsahuje požadované parametry pro dokončení propojení.');
      return;
    }

    void apiClient.settings.completeGoogleDriveAuth(code, state)
      .then(() => {
        addToast('Google Disk byl úspěšně propojen se zálohami.', 'success');
        navigate('/settings?tab=backup', { replace: true });
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Propojení s Google Diskem se nepodařilo dokončit.');
      });
  }, [user?.role, params, navigate, addToast]);

  return (
    <div className="workspace-page items-center justify-center py-12">
      <section className="panel w-full max-w-lg p-6 space-y-3" aria-label="Propojení Google Disku">
        {error ? (
          <>
            <h2 className="text-base font-semibold text-ink">Propojení se nepodařilo dokončit</h2>
            <p role="alert" className="text-sm text-danger">{error}</p>
            <div className="pt-1">
              <Button type="button" variant="primary" size="sm" onClick={() => navigate('/settings?tab=backup', { replace: true })}>
                Zpět do Záloh
              </Button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 text-sm text-ink-secondary">
            <Loader2 className="w-4 h-4 animate-spin text-primary-ink" aria-hidden="true" />
            <span>Dokončuji propojení účtu Google Disku…</span>
          </div>
        )}
      </section>
    </div>
  );
}
