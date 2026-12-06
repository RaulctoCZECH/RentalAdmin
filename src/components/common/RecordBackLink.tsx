import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

const labels: Record<string, string> = {
  '/dashboard': 'Zpět na přehled',
  '/dashboard/schedules': 'Zpět na předpisy',
  '/devices': 'Zpět na seznam zařízení',
  '/customers': 'Zpět na seznam zákazníků',
  '/payments': 'Zpět na platby',
  '/import': 'Zpět k importu',
  '/settings': 'Zpět do nastavení',
};

export function RecordBackLink({ list, desktop = false }: { list: '/devices' | '/customers'; desktop?: boolean }) {
  const { state } = useLocation();
  const navigate = useNavigate();
  const navState = state as { recordOrigin?: unknown; returnTo?: unknown } | null;
  const rawOrigin = typeof navState?.recordOrigin === 'string'
    ? navState.recordOrigin
    : typeof navState?.returnTo === 'string'
      ? navState.returnTo
      : '';
  const origin = rawOrigin.startsWith('/') && !rawOrigin.startsWith('//') ? rawOrigin : '';
  const originPath = origin.split('?')[0];
  const originLabel = Object.hasOwn(labels, originPath) ? labels[originPath]
    : originPath.startsWith('/devices/') ? 'Zpět na kartu zařízení'
    : originPath.startsWith('/customers/') ? 'Zpět na kartu zákazníka'
    : null;

  return (
    <Link
      to={originLabel ? origin : list}
      className={desktop ? "text-muted hover:text-ink font-medium transition-colors shrink-0" : "record-back-link lg:hidden inline-flex min-h-10 items-center gap-2 self-start text-xs font-medium text-ink-secondary hover:text-ink sm:min-h-0"}
      onClick={event => {
        if (!originLabel || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(-1);
      }}
    >
      {!desktop && <ArrowLeft className="w-4 h-4" aria-hidden="true" />}
      {originLabel ?? labels[list]}
    </Link>
  );
}
