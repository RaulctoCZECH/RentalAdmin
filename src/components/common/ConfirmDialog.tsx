import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { playDialogExit } from '../../utils/dialogExit';
import { Button } from '../ui/Button';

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
  const closing = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const request = useCallback<RequestConfirmation>(next => {
    if (pending.current) return pending.current.promise;
    let resolve!: (value: boolean) => void;
    const promise = new Promise<boolean>(done => { resolve = done; });
    pending.current = { resolve, promise };
    setOptions(next);
    return promise;
  }, []);
  const settle = useCallback(async (accepted: boolean, immediate = false) => {
    const current = pending.current;
    if (!current || (closing.current && !immediate)) return;
    closing.current = true;
    if (accepted && !immediate) await playDialogExit(panel.current);
    if (pending.current !== current) return;
    pending.current = null;
    closing.current = false;
    setOptions(null);
    current.resolve(accepted);
  }, []);
  useEffect(() => {
    if (!options) return;
    const previous = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (document.querySelector('[data-reauth-dialog]')) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); settle(false); }
      if (event.key === 'Tab') {
        const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button');
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (document.querySelector('[data-reauth-dialog]')) return;
      if (event.target instanceof Node && !panel.current?.contains(event.target)) cancel.current?.focus();
    };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', focusin);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', focusin);
      if (previous?.isConnected && previous.getClientRects().length > 0 && !previous.closest('[inert]')) {
        previous.focus({ preventScroll: true });
      } else if (!document.querySelector('[data-reauth-dialog]')) {
        const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-reauth-dialog])'))
          .filter((el) => el.getClientRects().length > 0 && !el.closest('[inert]'));
        const topDialog = dialogs.at(-1);
        if (topDialog) {
          const focusable = topDialog.querySelector<HTMLElement>(
            'button:not([disabled]):not([aria-hidden="true"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])',
          );
          if (focusable) {
            focusable.focus({ preventScroll: true });
          } else {
            if (!topDialog.hasAttribute('tabindex')) topDialog.setAttribute('tabindex', '-1');
            topDialog.focus({ preventScroll: true });
          }
        }
      }
    };
  }, [options, settle]);
  useEffect(() => () => { pending.current?.resolve(false); pending.current = null; }, []);
  useEffect(() => {
    const cancelOnLogout = () => void settle(false, true);
    window.addEventListener('rental:logout', cancelOnLogout);
    return () => window.removeEventListener('rental:logout', cancelOnLogout);
  }, [settle]);
  return <ConfirmationContext.Provider value={request}>
    {children}
    {options && createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-xs modal-overlay-enter" onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) settle(false); }}>
        <div ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-description" className="w-full max-w-lg max-h-[calc(var(--viewport-h)-2rem)] flex flex-col overflow-hidden rounded-panel border border-rule bg-surface shadow-popover modal-dialog-enter">
          <div className="flex items-start gap-3 p-5 overflow-y-auto min-h-0 flex-1">
            <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="confirmation-title" className="text-base font-semibold text-ink">{options.title}</h2>
              <p id="confirmation-description" className="mt-1 text-xs leading-relaxed text-ink-secondary">{options.message}</p>
            </div>
          </div>
          <div className="dialog-actions shrink-0 flex flex-col-reverse gap-2 border-t border-rule bg-surface px-5 py-3.5 sm:flex-row sm:justify-between">
            <button ref={cancel} type="button" className="inline-flex items-center justify-center min-h-[2.125rem] px-3 py-1.5 rounded-control border border-rule-strong bg-surface hover:bg-surface-subtle text-ink-secondary hover:text-ink text-xs font-semibold cursor-pointer transition-colors" onClick={() => settle(false)}>{options.cancelLabel || 'Zrušit'}</button>
            <Button type="button" size="sm" variant={options.tone === 'primary' ? 'primary' : 'danger'} onClick={() => settle(true)}>{options.confirmLabel || 'Potvrdit'}</Button>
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
