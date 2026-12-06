import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function LoadingState({ compact = false }: { compact?: boolean } = {}) {
  if (compact) return (
    <div role="status" className="loading-state-smooth min-h-24 p-4 space-y-3">
      <div aria-hidden="true" className="h-4 w-2/3 animate-pulse rounded-control bg-surface-raised" />
      <div aria-hidden="true" className="h-4 w-1/2 animate-pulse rounded-control bg-surface-raised" />
      <span className="sr-only">Načítání dat…</span>
    </div>
  );
  return (
    <div className="workspace-page loading-state-smooth" role="status">
      <div className="page-heading">
        <div className="h-7 w-48 animate-pulse rounded-control bg-surface-hover" />
      </div>
      <div className="panel overflow-hidden">
        <div className="kpi-strip kpi-strip--5">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="p-3.5 space-y-2 border-l first:border-l-0 border-rule">
              <div className="h-3 w-20 animate-pulse rounded-control bg-surface-hover" />
              <div className="h-5 w-24 animate-pulse rounded-control bg-surface-raised" />
            </div>
          ))}
        </div>
      </div>
      <div className="panel p-4 space-y-3">
        {[0, 1, 2, 3, 4].map(i => <div key={i} className="h-10 animate-pulse rounded-control bg-surface-raised/80" />)}
      </div>
      <span className="sr-only">Načítání dat…</span>
    </div>
  );
}
export function ErrorState({ message, onRetry, compact = false }: { message: string; onRetry: () => void; compact?: boolean }) {
  return <div role="alert" className={`rounded-panel border border-danger-border bg-danger-soft text-center ${compact ? 'm-2 p-3 text-xs' : 'm-6 p-6'}`}>
    <p className="text-ink">{message}</p>
    <button type="button" onClick={onRetry} className="mt-4 rounded-control bg-primary px-4 py-2 text-xs font-semibold text-on-solid hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2">Zkusit načíst znovu</button>
  </div>;
}
export function EmptyState({ children, description, onCreate, action }: { children: ReactNode; description?: string; onCreate?: () => void; action?: ReactNode }) {
  return <div className="min-h-24 flex flex-col items-center justify-center gap-2 p-4 text-center text-muted">
    <p className="text-xs font-semibold text-ink-secondary">{children}</p>
    {description && <p className="text-xs text-muted max-w-md">{description}</p>}
    {onCreate && <button type="button" onClick={onCreate} className="mt-2 rounded-control bg-primary px-4 py-2 text-xs font-semibold text-on-solid hover:bg-primary-hover">Vytvořit první záznam</button>}
    {action && <div className="mt-2">{action}</div>}
  </div>;
}

export function NotFoundState({
  title,
  description,
  identifier,
  backTo,
  backLabel,
}: {
  title: string;
  description: string;
  identifier?: string;
  backTo: string;
  backLabel: string;
}) {
  return (
    <div className="workspace-page items-center justify-center py-12">
      <section className="panel w-full max-w-lg p-6 space-y-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-ink tracking-tight">{title}</h2>
          <p className="text-sm text-ink-secondary leading-relaxed">
            {description}
            {identifier && (
              <>
                {' '}
                Identifikátor:{' '}
                <code className="px-1.5 py-0.5 bg-surface-subtle border border-rule rounded-control text-xs tabular-nums text-ink [overflow-wrap:anywhere]">
                  {identifier}
                </code>
              </>
            )}
          </p>
        </div>
        <div>
          <Link className="page-action inline-flex" to={backTo}>
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
