import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';

type Confirmation = { title: string; message: string; confirmLabel?: string; cancelLabel?: string; tone?: 'primary' | 'destructive' };
type RequestConfirmation = (options: Confirmation) => Promise<boolean>;
const ConfirmationContext = createContext<RequestConfirmation | null>(null);
export const unsavedChangesConfirmation: Confirmation = {
  title: 'Zahodit neuložené změny?',
  message: 'Ve formuláři máte rozepsané změny. Pokud odejdete, neuloží se.',
  confirmLabel: 'Zahodit změny', cancelLabel: 'Pokračovat v úpravách',
};

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<Confirmation | null>(null);
  const pending = useRef<{ resolve: (value: boolean) => void; promise: Promise<boolean> } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const request = useCallback<RequestConfirmation>(next => {
    if (pending.current) return pending.current.promise;
    let resolve!: (value: boolean) => void;
    const promise = new Promise<boolean>(done => { resolve = done; });
    pending.current = { resolve, promise };
    setOptions(next);
    return promise;
  }, []);
  const settle = useCallback((accepted: boolean) => {
    const current = pending.current;
    pending.current = null;
    setOptions(null);
    current?.resolve(accepted);
  }, []);
  useEffect(() => {
    if (!options) return;
    const previous = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); settle(false); }
      if (event.key === 'Tab') {
        const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button');
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    const focusin = (event: FocusEvent) => { if (event.target instanceof Node && !panel.current?.contains(event.target)) cancel.current?.focus(); };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', focusin);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', focusin);
      if (previous?.isConnected) previous.focus();
    };
  }, [options, settle]);
  useEffect(() => () => { pending.current?.resolve(false); pending.current = null; }, []);
  return <ConfirmationContext.Provider value={request}>
    {children}
    {options && createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm modal-overlay-enter" onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) settle(false); }}>
        <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description" className="w-full max-w-lg rounded-xl border border-rule bg-surface shadow-popover modal-dialog-enter flex flex-col overflow-hidden max-h-[calc(var(--viewport-h)-2rem)]">
          <div className="dialog-body min-h-0 overflow-y-auto flex items-start gap-3">
            <div className="shrink-0 rounded-full bg-warning-soft p-2 text-warning"><AlertTriangle className="h-4 w-4" aria-hidden="true" /></div>
            <div><h2 id="confirmation-title" className="text-sm font-semibold text-ink">{options.title}</h2><p id="confirmation-description" className="mt-1 text-xs leading-relaxed text-ink-secondary">{options.message}</p></div>
          </div>
          <div className="dialog-actions shrink-0 flex flex-col-reverse gap-2 rounded-b-xl border-t border-rule bg-surface-subtle px-3 py-2 sm:flex-row sm:justify-end">
            <button ref={cancel} type="button" className="rounded-lg border border-rule-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-raised" onClick={() => settle(false)}>{options.cancelLabel || 'Zrušit'}</button>
            <button type="button" className={`rounded-lg px-3 py-1.5 text-xs font-medium text-on-solid ${options.tone === 'primary' ? 'bg-primary hover:bg-primary-hover' : 'bg-destructive hover:bg-destructive-hover'}`} onClick={() => settle(true)}>{options.confirmLabel || 'Potvrdit'}</button>
          </div>
        </div>
      </div>, document.body,
    )}
  </ConfirmationContext.Provider>;
}
export function useConfirmation() {
  const confirm = useContext(ConfirmationContext);
  if (!confirm) throw new Error('ConfirmationProvider is required');
  return confirm;
}
