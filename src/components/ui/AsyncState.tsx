import type { ReactNode } from 'react';
export function LoadingState() {
  return (
    <div className="workspace-page loading-state-smooth" role="status" aria-label="Načítání dat" aria-busy="true">
      <div className="page-heading">
        <div className="h-7 w-48 animate-pulse rounded-md bg-surface-hover" />
      </div>
      <div className="panel overflow-hidden">
        <div className="kpi-strip kpi-strip--5">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="p-3.5 space-y-2 border-l first:border-l-0 border-rule">
              <div className="h-3 w-20 animate-pulse rounded bg-surface-hover" />
              <div className="h-5 w-24 animate-pulse rounded bg-surface-raised" />
            </div>
          ))}
        </div>
      </div>
      <div className="panel p-4 space-y-3">
        {[0, 1, 2, 3, 4].map(i => <div key={i} className="h-10 animate-pulse rounded bg-surface-raised/80" />)}
      </div>
      <span className="sr-only">Načítání dat…</span>
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div role="alert" className="m-6 rounded-lg border border-danger/20 bg-destructive/5 p-6 text-center">
    <p className="text-ink">{message}</p>
    <button type="button" onClick={onRetry} className="mt-4 rounded-lg bg-primary px-4 py-2 text-on-solid focus-visible:outline-2 focus-visible:outline-offset-2">Zkusit načíst znovu</button>
  </div>;
}
export function EmptyState({ children, description, onCreate }: { children: ReactNode; description?: string; onCreate?: () => void }) {
  return <div className="min-h-24 flex flex-col items-center justify-center gap-2 p-4 text-center text-muted">
    <p className="text-xs font-semibold text-ink-secondary">{children}</p>
    {description && <p className="text-xs text-muted max-w-md">{description}</p>}
    {onCreate && <button type="button" onClick={onCreate} className="mt-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-solid">Vytvořit první záznam</button>}
  </div>;
}
