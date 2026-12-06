import { useEffect, useRef, type RefObject } from 'react';

type DismissHandler = (event: MouseEvent | TouchEvent | KeyboardEvent) => void;

interface EscapeRegistration {
  id: symbol;
  handler: DismissHandler;
}

const escapeStack: EscapeRegistration[] = [];

if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[data-reauth-dialog]')) return;
      // Alert dialogs (such as unsaved changes confirmation) manage themselves
      if (document.querySelector('[role="alertdialog"]')) return;
      if (escapeStack.length === 0) return;

      // Handle only the top-most active layer
      const top = escapeStack[escapeStack.length - 1];
      event.preventDefault();
      event.stopPropagation();
      top.handler(event);
    },
    true, // Capture phase to guarantee precedence
  );
}

/** Zavolá handler při interakci mimo předaný element. */
export function useOnClickOutside<T extends HTMLElement>(
  ref: RefObject<T | null>,
  handler: DismissHandler,
  enabled = true,
  insideRefs: readonly RefObject<HTMLElement | null>[] = [],
): void {
  const handlerRef = useRef(handler);
  const insideRefsRef = useRef(insideRefs);
  insideRefsRef.current = insideRefs;

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;

    const listener = (event: MouseEvent | TouchEvent) => {
      if (document.querySelector('[data-reauth-dialog]')) return;
      if (document.querySelector('[role="alertdialog"]')) return;
      const element = ref.current;
      const target = event.target;
      if (!element || !(target instanceof Node)) return;
      // composedPath is fixed at dispatch time, so it stays correct when React removes the clicked node before this document-level listener runs.
      const path = event.composedPath();
      // Portaled controls are part of the dialog that owns them.
      const floating = target instanceof Element ? target.closest<HTMLElement>('[data-dialog-owner]') : null;
      if (floating && element.id && floating.dataset.dialogOwner === element.id) return;
      const insideElements = [element, ...insideRefsRef.current.map((insideRef) => insideRef.current)];
      if (insideElements.some((inside) => inside && (path.includes(inside) || inside.contains(target)))) return;
      handlerRef.current(event);
    };

    document.addEventListener('mousedown', listener);
    document.addEventListener('touchstart', listener, { passive: true });
    return () => {
      document.removeEventListener('mousedown', listener);
      document.removeEventListener('touchstart', listener);
    };
  }, [enabled, ref]);
}

/** Zavolá handler při stisku Escape pro aktuálně nejvyšší otevřenou vrstvu. */
export function useOnEscape(handler: DismissHandler, enabled = true): void {
  const handlerRef = useRef(handler);
  const idRef = useRef<symbol>(Symbol('escape-layer'));

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;

    const registration: EscapeRegistration = {
      id: idRef.current,
      handler: (e) => handlerRef.current(e),
    };
    escapeStack.push(registration);

    return () => {
      const idx = escapeStack.findIndex((item) => item.id === idRef.current);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
    };
  }, [enabled]);
}

const focusTraps: symbol[] = [];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([aria-hidden="true"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

/** Uzamkne fokus (Focus Trap) uvnitř modálu a po zavření vrátí fokus na původní prvek. */
export function useFocusTrap<T extends HTMLElement>(
  ref: RefObject<T | null>,
  enabled = true,
): void {
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const trap = Symbol('focus-trap');
    focusTraps.push(trap);
    const isTopTrap = () => focusTraps.at(-1) === trap && !document.querySelector('[role="alertdialog"]');
    previousActiveElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusInitial = () => {
      if (!isTopTrap()) return;
      const container = ref.current;
      if (!container) return;

      const scopes = [container, ...Array.from(document.querySelectorAll<HTMLElement>('[data-dialog-owner]')).filter(menu => container.id && menu.dataset.dialogOwner === container.id)];
      const focusable = scopes.flatMap(scope => Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))).filter(el => el.getClientRects().length > 0 && el.tabIndex >= 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');

      const autoFocusEl = container.querySelector<HTMLElement>('[autofocus], [data-initial-focus="true"]');
      if (autoFocusEl && (autoFocusEl.offsetParent !== null || getComputedStyle(autoFocusEl).display !== 'none')) {
        autoFocusEl.focus();
      } else if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    };

    const rafId = requestAnimationFrame(focusInitial);

    // 2. Tab & Shift+Tab zachytávání
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !isTopTrap()) return;
      const container = ref.current;
      if (!container) return;
      if (document.querySelector('[data-reauth-dialog]') && !container.hasAttribute('data-reauth-dialog')) return;
      if (document.querySelector('[role="alertdialog"]') && container.getAttribute('role') !== 'alertdialog') return;
      if (container.hasAttribute('inert') || container.closest('[inert]')) return;

      const scopes = [container, ...Array.from(document.querySelectorAll<HTMLElement>('[data-dialog-owner]')).filter(menu => container.id && menu.dataset.dialogOwner === container.id)];
      const focusable = scopes.flatMap(scope => Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))).filter(el => el.getClientRects().length > 0 && el.tabIndex >= 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');

      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        // Shift + Tab: Pokud jsme na prvním prvku nebo mimo kontejner, přejdi na poslední
        if (active === first || !scopes.some(scope => scope.contains(active))) {
          e.preventDefault();
          last.focus();
        }
      } else {
        // Tab: Pokud jsme na posledním prvku nebo mimo kontejner, přejdi na první
        if (active === last || !scopes.some(scope => scope.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    // 3. Po zavření vrať fokus na původní spouštěcí tlačítko
    return () => {
      cancelAnimationFrame(rafId);
      const index = focusTraps.indexOf(trap);
      if (index !== -1) focusTraps.splice(index, 1);
      document.removeEventListener('keydown', handleKeyDown);
      const toRestore = previousActiveElementRef.current;
      if (toRestore && document.body.contains(toRestore)) {
        requestAnimationFrame(() => {
          try {
            if (toRestore.getClientRects().length && !toRestore.closest('[inert]')) toRestore.focus({ preventScroll: true });
          } catch {
            // Ignorovat, pokud prvek již nelze zafokusovat
          }
        });
      }
    };
  }, [enabled, ref]);
}

