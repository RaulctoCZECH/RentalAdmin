import { useEffect, useState } from 'react';
import { apiClient, type BackupStatus } from '../../api/client';

const labels: Record<string, string> = {
  create: 'Vytvoření zálohy',
  restore: 'Ověření obnovy',
  remote: 'Ověření kopie mimo server',
  cleanup: 'Údržba uložených kopií',
};
const format = (date: string) => new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(date));
const sizeFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });

export function BackupSettings() {
  const [status, setStatus] = useState<BackupStatus | null>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => void apiClient.settings.backupStatus().then(result => {
      if (active) { setStatus(result); setError(false); }
    }).catch(() => { if (active) setError(true); });
    load();
    const timer = window.setInterval(load, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const availableCopyDate = status?.filename ? status.createdAt : null;

  return <section className="panel overflow-hidden" aria-label="Zálohy">
    <header className="section-heading">
      <h3>Záloha databáze</h3>
      {status?.filename && <a className="page-action" href={apiClient.settings.backupDownloadUrl(status.filename)}>Stáhnout zálohu databáze</a>}
    </header>
    {error && <p role="alert" className="px-4 py-2 text-sm text-danger">Stav záloh se nepodařilo načíst.</p>}
    {!error && status === undefined && <p role="status" className="px-4 py-2 text-sm text-muted">Načítám stav záloh…</p>}
    {status?.failure && <p role="alert" className="px-4 py-2 text-sm text-danger">Selhání · {labels[status.failure]}</p>}
    {status !== undefined && <div className="record-sidebar-grid text-xs">
      <div className="min-w-0 space-y-3 p-4 sm:p-5">
        <h4 className="font-semibold">Soubor ke stažení</h4>
        {availableCopyDate ? <>
          <dl className="grid grid-cols-2 gap-3 tabular-nums">
            <div>
              <dt className="text-muted">Datum kopie</dt>
              <dd className="font-semibold"><time dateTime={availableCopyDate}>{format(availableCopyDate)}</time></dd>
            </div>
            <div>
              <dt className="text-muted">Velikost</dt>
              <dd className="font-semibold">{status?.size != null ? `${sizeFormat.format(status.size / 1024 / 1024)} MB` : '—'}</dd>
            </div>
          </dl>
          {Date.now() - Date.parse(availableCopyDate) > 192 * 3600000 && <p className="text-warning">Zastaralá kopie</p>}
        </> : <p className="text-muted">Zatím není připravený.</p>}
      </div>
      <div className="min-w-0 space-y-3 p-4 sm:p-5">
        <h4 className="font-semibold">Poslední ověřená obnova</h4>
        {status?.verifiedAt && status.verifiedBackupAt ? <dl className="grid grid-cols-2 gap-3 tabular-nums">
          <div>
            <dt className="text-muted">Datum obnovy</dt>
            <dd className="font-semibold"><time dateTime={status.verifiedAt}>{format(status.verifiedAt)}</time></dd>
          </div>
          <div>
            <dt className="text-muted">Zdrojová kopie</dt>
            <dd className="font-semibold">
              {status.verifiedBackupAt === availableCopyDate ? 'Z této kopie' : <time dateTime={status.verifiedBackupAt}>{format(status.verifiedBackupAt)}</time>}
            </dd>
          </div>
        </dl> : <p className="text-muted">Zatím bez záznamu.</p>}
      </div>
    </div>}
    <footer className="space-y-2 border-t border-rule p-4 text-xs text-ink-secondary sm:px-5">
      <p>Záloha se vytváří jednou týdně. ZIP obsahuje citlivou evidenci včetně příloh uložených v databázi.</p>
      <dl>
        <dt className="font-semibold text-ink">Přílohy mimo databázi</dt>
        <dd>
          {status?.externalAttachments != null && <>Počet odkazů v kopii je {status.externalAttachments}. </>}
          Soubory obnovuje provozovatel z původního úložiště.
        </dd>
      </dl>
      <p>Obnovu do nové databáze provádí provozovatel.</p>
    </footer>
  </section>;
}
