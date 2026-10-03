import { useEffect, useRef, type RefObject } from 'react';

type DismissHandler = (event: MouseEvent | TouchEvent | KeyboardEvent) => void;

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
      if (document.querySelector('[role="alertdialog"]')) return;
      const element = ref.current;
      const target = event.target;
      if (!element || !(target instanceof Node)) return;
      // composedPath is fixed at dispatch time, so it stays correct when React removes the clicked node before this document-level listener runs.
      const path = event.composedPath();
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

/** Zavolá handler při stisku Escape. */
export function useOnEscape(handler: DismissHandler, enabled = true): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!enabled) return;

    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[role="alertdialog"]')) return;
      event.preventDefault();
      handlerRef.current(event);
    };

    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [enabled]);
}
