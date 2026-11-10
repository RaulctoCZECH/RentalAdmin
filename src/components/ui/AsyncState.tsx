import type { ReactNode } from 'react';
export function LoadingState() {
  return <div className="p-6 space-y-4 min-h-64" role="status" aria-label="Načítání dat" aria-busy="true">
    <div className="h-8 w-56 animate-pulse rounded bg-surface-hover" />
    <div className="grid grid-cols-3 gap-4">{[0, 1, 2].map(i => <div key={i} className="h-24 animate-pulse rounded-lg bg-surface-hover" />)}</div>
    {[0, 1, 2, 3].map(i => <div key={i} className="h-12 animate-pulse rounded bg-surface-raised" />)}
    <span className="sr-only">Načítání dat…</span>
  </div>;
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
