import { useEffect, useState } from 'react';
import { apiClient, type BackupStatus } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../ui/Badge';

const labels: Record<string, string> = {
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
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [status, setStatus] = useState<BackupStatus | null>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => void apiClient.settings.backupStatus().then((result) => {
      if (active) {
        setStatus(result);
        setError(false);
      }
    }).catch(() => {
      if (active) setError(true);
    });
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const availableCopyDate = status?.filename ? status.createdAt : null;
  const history = status?.history ?? [];
  const isLatestRestoreVerified = Boolean(
    status?.filename &&
    status.restoreVerifiedAt &&
    status.verifiedBackupAt === availableCopyDate &&
    status.verifiedBackupFilename === status.filename &&
    status.verifiedBackupRetained !== false,
  );
  const failedAttempt = status?.lastAttempt?.status === 'failed'
    ? status.lastAttempt
    : status?.failure
      ? { at: null, status: 'failed' as const, stage: status.failure, message: null, missingAttachments: [] }
      : null;

  return (
    <div className="space-y-4">
      <section className="panel overflow-hidden" aria-label="Zálohy">
        <header className="section-heading">
          <h3>Záloha databáze a příloh</h3>
          {isAdmin && status?.filename && (
            <a className="page-action" href={apiClient.settings.backupDownloadUrl(status.filename)}>
              Stáhnout zálohu
            </a>
          )}
        </header>

        {error && (
          <p role="alert" className="px-4 py-2.5 text-sm text-danger border-b border-rule">
            Stav záloh se nepodařilo načíst.
          </p>
        )}
        {!error && status === undefined && (
          <p role="status" className="px-4 py-2.5 text-sm text-muted">
            Načítám stav záloh…
          </p>
        )}
        {failedAttempt && (
          <div role="alert" className="border-b border-danger-border bg-danger-soft/70 px-4 py-3 text-xs text-danger space-y-1 sm:px-5">
            <p className="font-semibold">
              Selhání · {(failedAttempt.stage && labels[failedAttempt.stage]) || failedAttempt.stage || 'Neznámá fáze'}
              {failedAttempt.at && (
                <> · <time dateTime={failedAttempt.at}>{formatDateTime(failedAttempt.at)}</time></>
              )}
            </p>
            {failedAttempt.message && <p className="break-words">{failedAttempt.message}</p>}
            {failedAttempt.missingAttachments.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 break-words">
                {failedAttempt.missingAttachments.map((item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                ))}
              </ul>
            )}
            {status?.filename && (
              <p className="text-ink-secondary">
                Poslední úspěšná kopie zůstává dostupná ke stažení.
              </p>
            )}
          </div>
        )}

        {status !== undefined && (
          <div className="record-sidebar-grid text-xs">
            <div className="min-w-0 space-y-3 p-4 sm:p-5">
              <h4 className="font-semibold text-ink">Soubor ke stažení</h4>
              {availableCopyDate ? (
                <>
                  <dl className="grid grid-cols-2 gap-3 tabular-nums">
                    <div>
                      <dt className="text-muted">Datum kopie</dt>
                      <dd className="font-semibold text-ink">
                        <time dateTime={availableCopyDate}>{formatDateTime(availableCopyDate)}</time>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Velikost</dt>
                      <dd className="font-semibold text-ink">{formatBytes(status?.size)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Kontrola integrity</dt>
                      <dd className={status?.integrityVerifiedAt ? 'font-semibold text-success' : 'font-semibold text-muted'}>
                        {status?.integrityVerifiedAt ? 'Ověřeno' : 'Neověřeno'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Ověření obnovy</dt>
                      <dd className={isLatestRestoreVerified ? 'font-semibold text-success' : 'font-semibold text-warning'}>
                        {isLatestRestoreVerified ? 'Ověřeno pro tuto kopii' : 'Zatím neověřeno pro tuto kopii'}
                      </dd>
                    </div>
                  </dl>
                  {Date.now() - Date.parse(availableCopyDate) > 192 * 3600000 && (
                    <p className="font-medium text-warning">Zastaralá kopie</p>
                  )}
                </>
              ) : (
                <p className="text-muted">Zatím není připravený.</p>
              )}
            </div>

            <div className="min-w-0 space-y-3 p-4 sm:p-5">
              <h4 className="font-semibold text-ink">Poslední ověřená obnova</h4>
              {status?.verifiedAt && status.verifiedBackupAt ? (
                <dl className="grid grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <dt className="text-muted">Datum obnovy</dt>
                    <dd className="font-semibold text-ink">
                      <time dateTime={status.verifiedAt}>{formatDateTime(status.verifiedAt)}</time>
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Zdrojová kopie</dt>
                    <dd className="font-semibold text-ink break-words">
                      {isLatestRestoreVerified ? (
                        'Z této kopie'
                      ) : (
                        <>
                          <time dateTime={status.verifiedBackupAt}>{formatDateTime(status.verifiedBackupAt)}</time>
                          {status.verifiedBackupFilename && (
                            <span className="block text-muted font-normal truncate" title={status.verifiedBackupFilename}>
                              {status.verifiedBackupFilename}
                            </span>
                          )}
                          {status.verifiedBackupRetained === false ? (
                            <span className="block font-normal text-warning">
                              Kopie již byla odstraněna retencí (mimo aktuální historii)
                            </span>
                          ) : status.verifiedBackupRetained === true ? (
                            <span className="block font-normal text-muted">Starší kopie v historii</span>
                          ) : null}
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-muted">Zatím bez záznamu.</p>
              )}
            </div>

            <div className="min-w-0 space-y-3 p-4 sm:p-5">
              <h4 className="font-semibold text-ink">Plán a poslední pokus</h4>
              <dl className="grid grid-cols-2 gap-3 tabular-nums">
                <div>
                  <dt className="text-muted">Příští běh</dt>
                  <dd className="font-semibold text-ink">
                    {status?.nextScheduledAt ? (
                      <time dateTime={status.nextScheduledAt}>{formatDateTime(status.nextScheduledAt)}</time>
                    ) : (
                      'Pondělí 04:00'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Poslední pokus</dt>
                  <dd className="font-semibold text-ink">
                    {status?.lastAttempt ? (
                      <>
                        <span className={status.lastAttempt.status === 'success' ? 'text-success' : 'text-danger'}>
                          {status.lastAttempt.status === 'success' ? 'Úspěch' : 'Selhání'}
                        </span>
                        <span className="block font-normal text-muted">
                          <time dateTime={status.lastAttempt.at}>{formatDateTime(status.lastAttempt.at)}</time>
                        </span>
                      </>
                    ) : (
                      <span className="text-muted font-normal">Zatím neproběhl</span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        <footer className="space-y-2 border-t border-rule p-4 text-xs text-ink-secondary sm:px-5">
          <p>
            Záloha se vytváří každé pondělí ve 04:00 (Europe/Prague). ZIP obsahuje databázový dump, manifest a originály spravovaných příloh uložených mimo databázi; přílohy v DB a podklady dokladů PPD/VPD jsou součástí dumpu.
          </p>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-ink">Spravované a vložené přílohy</dt>
              <dd>
                {status?.managedAttachments != null ? (
                  <>
                    Mimo DB v ZIPu: {status.managedAttachments} · Uvnitř DB: {status.embeddedAttachments ?? 0}
                  </>
                ) : status?.externalAttachments != null ? (
                  <>Počet odkazů mimo DB v kopii: {status.externalAttachments}</>
                ) : (
                  'Zahrnuty v archivu po prvním úspěšném běhu.'
                )}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-ink">Cizí externí odkazy</dt>
              <dd>
                {status?.externalUrls != null
                  ? `Počet externích URL: ${status.externalUrls}. `
                  : ''}
                Cizí URL adresy se automaticky nestahují.
              </dd>
            </div>
          </dl>
          <p>Obnovu do nové databáze a odděleného úložiště příloh provádí provozovatel.</p>
        </footer>
      </section>

      <section className="panel overflow-hidden" aria-label="Historie záloh">
        <header className="section-heading">
          <div className="flex items-center gap-2">
            <h3>Historie záloh</h3>
            <span className="section-count-pill">{history.length} / 5</span>
          </div>
        </header>
        {history.length === 0 ? (
          <p className="p-4 text-xs text-muted sm:px-5">
            Zatím není uložena žádná týdenní kopie.
          </p>
        ) : (
          <ul className="divide-y divide-rule text-xs">
            {history.map((item, index) => (
              <li key={item.filename} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
                <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-ink tabular-nums">
                    <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                  </span>
                  {index === 0 && <Badge variant="neutral">Nejnovější</Badge>}
                  <span className="text-muted tabular-nums">{formatBytes(item.size)}</span>
                  {item.restoreVerifiedAt ? (
                    <Badge variant="success">Obnova ověřena</Badge>
                  ) : item.integrityVerifiedAt ? (
                    <Badge variant="warning">Jen integrita</Badge>
                  ) : (
                    <Badge variant="neutral">Neověřeno</Badge>
                  )}
                </div>
                {isAdmin && (
                  <a
                    className="inline-flex items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-2.5 py-1 font-semibold text-ink-secondary hover:bg-surface-subtle hover:text-ink transition-colors shrink-0"
                    href={apiClient.settings.backupDownloadUrl(item.filename)}
                    aria-label={`Stáhnout kopii z ${formatDateTime(item.createdAt)}`}
                  >
                    Stáhnout
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
