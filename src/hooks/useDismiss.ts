import { useEffect, useRef, type RefObject } from 'react';

type DismissHandler = (event: MouseEvent | TouchEvent | KeyboardEvent) => void;

interface EscapeRegistration {
  id: symbol;
  handler: DismissHandler;
}

interface ClickOutsideRegistration {
  id: symbol;
  ref: RefObject<HTMLElement | null>;
  insideRefsRef: RefObject<readonly RefObject<HTMLElement | null>[]>;
  handlerRef: RefObject<DismissHandler>;
}

const escapeStack: EscapeRegistration[] = [];
const clickOutsideStack: ClickOutsideRegistration[] = [];

function resolveTopClickOutsideLayer(): ClickOutsideRegistration | undefined {
  if (clickOutsideStack.length === 0) return undefined;
  let top = clickOutsideStack[clickOutsideStack.length - 1];
  let moved = true;
  while (moved) {
    moved = false;
    const topEl = top.ref.current;
    if (!topEl) break;
    for (const candidate of clickOutsideStack) {
      const candEl = candidate.ref.current;
      if (candEl && topEl !== candEl && topEl.contains(candEl)) {
        top = candidate;
        moved = true;
        break;
      }
    }
  }
  return top;
}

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

  const handleDocumentPointerOutside = (event: MouseEvent | TouchEvent) => {
    if (document.querySelector('[data-reauth-dialog]')) return;
    if (document.querySelector('[role="alertdialog"]')) return;
    const top = resolveTopClickOutsideLayer();
    if (!top) return;
    const element = top.ref.current;
    const target = event.target;
    if (!element || !(target instanceof Node)) return;
    // composedPath is fixed at dispatch time, so it stays correct when React removes the clicked node before this document-level listener runs.
    const path = event.composedPath();
    // Portaled controls are part of the dialog that owns them.
    const floating = target instanceof Element ? target.closest<HTMLElement>('[data-dialog-owner]') : null;
    if (floating && element.id && floating.dataset.dialogOwner === element.id) return;
    const insideElements = [element, ...top.insideRefsRef.current.map((insideRef) => insideRef.current)];
    if (insideElements.some((inside) => inside && (path.includes(inside) || inside.contains(target)))) return;
    top.handlerRef.current(event);
  };

  document.addEventListener('mousedown', handleDocumentPointerOutside);
  document.addEventListener('touchstart', handleDocumentPointerOutside, { passive: true });
}

/** Zavolá handler při interakci mimo předaný element (pouze pro nejvyšší aktivní vrstvu). */
export function useOnClickOutside<T extends HTMLElement>(
  ref: RefObject<T | null>,
  handler: DismissHandler,
  enabled = true,
  insideRefs: readonly RefObject<HTMLElement | null>[] = [],
): void {
  const handlerRef = useRef(handler);
  const insideRefsRef = useRef(insideRefs);
  const idRef = useRef<symbol>(Symbol('click-outside-layer'));
  insideRefsRef.current = insideRefs;

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;

    const registration: ClickOutsideRegistration = {
      id: idRef.current,
      ref,
      insideRefsRef,
      handlerRef,
    };
    clickOutsideStack.push(registration);

    return () => {
      const idx = clickOutsideStack.findIndex((item) => item.id === idRef.current);
      if (idx !== -1) {
        clickOutsideStack.splice(idx, 1);
      }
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

interface FocusTrapEntry {
  id: symbol;
  ref: RefObject<HTMLElement | null>;
}

const focusTraps: FocusTrapEntry[] = [];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([aria-hidden="true"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

/** Uzamkne fokus (Focus Trap) uvnitř modálu a po zavření vrátí fokus na původní prvek. */
export function useFocusTrap<T extends HTMLElement>(
  ref: RefObject<T | null>,
  enabled = true,
  options?: {
    restoreFocusRef?: RefObject<HTMLElement | null>;
    shouldRestoreFocus?: () => boolean;
  },
): void {
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!enabled) return;

    const trap = Symbol('focus-trap');
    focusTraps.push({ id: trap, ref });
    const isTopTrap = () => {
      if (focusTraps.at(-1)?.id !== trap) return false;
      const container = ref.current;
      if (document.querySelector('[data-reauth-dialog]') && !container?.hasAttribute('data-reauth-dialog')) return false;
      if (document.querySelector('[role="alertdialog"]') && container?.getAttribute('role') !== 'alertdialog') return false;
      return true;
    };
    previousActiveElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusInitial = () => {
      if (!isTopTrap()) return;
      const container = ref.current;
      if (!container) return;

      const scopes = [container, ...Array.from(document.querySelectorAll<HTMLElement>('[data-dialog-owner]')).filter(menu => container.id && menu.dataset.dialogOwner === container.id)];
      const focusable = scopes.flatMap(scope => Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))).filter(el => el.getClientRects().length > 0 && el.tabIndex >= 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');

      const autoFocusEl = container.querySelector<HTMLElement>('[autofocus], [data-initial-focus="true"]') ?? container.querySelector<HTMLElement>('[data-dialog-heading]');
      if (autoFocusEl && (autoFocusEl.offsetParent !== null || getComputedStyle(autoFocusEl).display !== 'none')) {
        autoFocusEl.focus({ preventScroll: true });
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
        if (active === first || active instanceof HTMLElement && active.hasAttribute('data-dialog-heading') || !scopes.some(scope => scope.contains(active))) {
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

    // 3. Po zavření vrať fokus na původní spouštěcí tlačítko nebo na nejvyšší zbývající dialog
    return () => {
      cancelAnimationFrame(rafId);
      const index = focusTraps.findIndex((entry) => entry.id === trap);
      if (index !== -1) focusTraps.splice(index, 1);
      document.removeEventListener('keydown', handleKeyDown);
      const toRestore = previousActiveElementRef.current;
      requestAnimationFrame(() => {
        if (optionsRef.current?.shouldRestoreFocus && !optionsRef.current.shouldRestoreFocus()) return;
        if (document.querySelector('[data-reauth-dialog]') || document.querySelector('[role="alertdialog"]')) return;
        try {
          const currentTrap = focusTraps.at(-1)?.ref.current;
          if (currentTrap?.contains(document.activeElement)) return;
          const preferred = optionsRef.current?.restoreFocusRef?.current;
          const target = preferred && document.body.contains(preferred) && preferred.getClientRects().length > 0 && !preferred.closest('[inert]')
            ? preferred
            : toRestore;
          if (target && document.body.contains(target) && target.getClientRects().length > 0 && !target.closest('[inert]')) {
            target.focus({ preventScroll: true });
            return;
          }
          const fallbackContainer = focusTraps.at(-1)?.ref.current;
          if (fallbackContainer && document.body.contains(fallbackContainer) && !fallbackContainer.closest('[inert]')) {
            const firstFocusable = fallbackContainer.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
            if (firstFocusable && firstFocusable.getClientRects().length > 0) {
              firstFocusable.focus({ preventScroll: true });
            } else {
              if (!fallbackContainer.hasAttribute('tabindex')) fallbackContainer.setAttribute('tabindex', '-1');
              fallbackContainer.focus({ preventScroll: true });
            }
          }
        } catch {
          // Ignorovat, pokud prvek již nelze zafokusovat
        }
      });
    };
  }, [enabled, ref]);
}

