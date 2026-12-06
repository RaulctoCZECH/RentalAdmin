import { playDialogExit } from '../utils/dialogExit';
import { useConfirmation, unsavedChangesConfirmation } from '../components/common/ConfirmDialog';
import { setFormDirty } from './dirtyRegistry';
import { useFocusTrap } from './useDismiss';
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const hasInvalidDateDraft = (container: HTMLElement | null): boolean =>
  Boolean(container?.querySelector('[data-date-draft-dirty="true"]'));

/** Captures values of all form fields inside container */
function captureFormState(container: HTMLElement | null): Map<string, string | boolean> {
  const map = new Map<string, string | boolean>();
  if (!container) return map;
  const elements = container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea');
  elements.forEach((el, index) => {
    if (el.closest('[data-no-dirty]')) return;
    const key = el.name || el.id || `${el.tagName}-${index}`;
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      if (el.checked) map.set(key, el.hasAttribute('value') ? el.value : String(index));
      else if (!map.has(key)) map.set(key, false);
    } else if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      map.set(key, el.checked);
    } else {
      map.set(key, el.value);
    }
  });
  return map;
}

/** Returns true only if any field currently differs from its initial value */
function isFormStateDirty(container: HTMLElement | null, initialMap: Map<string, string | boolean>): boolean {
  if (!container || initialMap.size === 0) return false;
  const currentMap = captureFormState(container);
  if (currentMap.size !== initialMap.size) return true;
  for (const [key, initialVal] of initialMap.entries()) {
    if (currentMap.get(key) !== initialVal) return true;
  }
  return false;
}

/** Observe user edits only; server population does not mark a form dirty.
 *  Elements (or their ancestors) with `data-no-dirty` are excluded from
 *  triggering the dirty state – use this on search / autocomplete inputs
 *  that are not actual form data fields.
 *
 *  Focus is trapped inside the modal while open, and restored upon close.
 */
export function useDirtyForm(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  enabled = true,
  customIsDirty?: () => boolean,
  trapFocus = true,
  keepBackdropOnClose = false,
) {
  const confirm = useConfirmation();
  const closing = useRef(false);
  const dirty = useRef(false);
  const programmaticDirty = useRef(false);
  const generation = useRef(0);
  const interacted = useRef(false);
  const customDirtyRef = useRef(customIsDirty);
  customDirtyRef.current = customIsDirty;
  const id = useRef(Symbol('form'));
  const initialSnapshot = useRef<Map<string, string | boolean>>(new Map());

  // Focus trap hook integration: locks focus inside modal and returns focus to trigger on close
  useFocusTrap(ref, enabled && trapFocus);

  /** Programmatic dirty-mark (no event needed, e.g. after selecting a customer). */
  const markDirty = useCallback(() => {
    interacted.current = true;
    dirty.current = true;
    programmaticDirty.current = true;
    setFormDirty(id.current, true);
  }, []);

  /** Programmatic clean-mark (e.g. after saving or resetting). */
  const markClean = useCallback(() => {
    generation.current++;
    interacted.current = false;
    dirty.current = false;
    programmaticDirty.current = false;
    setFormDirty(id.current, false);
    if (ref.current) {
      initialSnapshot.current = captureFormState(ref.current);
    }
  }, [ref]);

  /** Event-listener version: compares against initial snapshot so restoring original state clears dirty. */
  const markDirtyFromEvent = useCallback((e: Event) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-dirty]')) return;

    interacted.current = true;
    // Defer the check to allow React state updates to flush to the DOM
    const eventGeneration = generation.current;
    setTimeout(() => {
      if (eventGeneration !== generation.current || !ref.current) return;
      if (customDirtyRef.current) {
        const isDirty = customDirtyRef.current() || hasInvalidDateDraft(ref.current);
        dirty.current = isDirty;
        setFormDirty(id.current, isDirty);
        return;
      }

      if (ref.current && initialSnapshot.current.size > 0) {
        const isDirty = programmaticDirty.current || isFormStateDirty(ref.current, initialSnapshot.current) || hasInvalidDateDraft(ref.current);
        dirty.current = isDirty;
        setFormDirty(id.current, isDirty);
      } else {
        dirty.current = true;
        setFormDirty(id.current, true);
      }
    }, 0);
  }, [ref]);

  // Capture populated values after each commit until the first user edit. This
  // avoids a timer capturing an early keystroke as the saved baseline.
  useLayoutEffect(() => {
    if (enabled && !interacted.current && ref.current) initialSnapshot.current = captureFormState(ref.current);
  });

  useEffect(() => {
    if (!enabled) return;
    const isDirty = customDirtyRef.current
      ? customDirtyRef.current() || hasInvalidDateDraft(ref.current)
      : dirty.current || hasInvalidDateDraft(ref.current);
    dirty.current = isDirty;
    setFormDirty(id.current, isDirty);
  });

  useEffect(() => {
    if (!enabled) {
      dirty.current = false;
      programmaticDirty.current = false;
      initialSnapshot.current = new Map();
      interacted.current = false;
      setFormDirty(id.current, false);
      return;
    }

    const element = ref.current;
    // Child controls (e.g. localized date inputs) may finish populating after
    // the parent's layout effect. Focus precedes the first user mutation.
    const captureBeforeEdit = () => {
      if (!interacted.current) initialSnapshot.current = captureFormState(ref.current);
    };

    // React processes checkbox and radio changes from click before the browser
    // emits input/change. Lock the baseline before that render.
    const captureChoiceClick = (event: MouseEvent) => {
      const field = event.target;
      if (field instanceof HTMLInputElement && (field.type === 'radio' || field.type === 'checkbox')) {
        markDirtyFromEvent(event);
      }
    };

    const beforeUnload = (event: BeforeUnloadEvent) => {
      const isCurrentlyDirty = customDirtyRef.current
        ? customDirtyRef.current() || hasInvalidDateDraft(ref.current)
        : dirty.current || hasInvalidDateDraft(ref.current);
      if (!isCurrentlyDirty) return;
      event.preventDefault();
      event.returnValue = '';
    };

    element?.addEventListener('focusin', captureBeforeEdit);
    element?.addEventListener('click', captureChoiceClick, true);
    element?.addEventListener('input', markDirtyFromEvent);
    element?.addEventListener('change', markDirtyFromEvent);
    window.addEventListener('beforeunload', beforeUnload);

    return () => {
      generation.current++;
      interacted.current = false;
      element?.removeEventListener('focusin', captureBeforeEdit);
      element?.removeEventListener('click', captureChoiceClick, true);
      element?.removeEventListener('input', markDirtyFromEvent);
      element?.removeEventListener('change', markDirtyFromEvent);
      window.removeEventListener('beforeunload', beforeUnload);
      dirty.current = false;
      programmaticDirty.current = false;
      setFormDirty(id.current, false);
    };
  }, [enabled, ref, markDirtyFromEvent]);

  const close = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    try {
      // Evaluate live dirty status: if user returned fields to their initial values, do not prompt
      let isCurrentlyDirty = dirty.current || hasInvalidDateDraft(ref.current);
      if (customDirtyRef.current) {
        isCurrentlyDirty = customDirtyRef.current() || hasInvalidDateDraft(ref.current);
      } else if (interacted.current && ref.current && initialSnapshot.current.size > 0) {
        isCurrentlyDirty = programmaticDirty.current || isFormStateDirty(ref.current, initialSnapshot.current) || hasInvalidDateDraft(ref.current);
      }

      if (!isCurrentlyDirty || await confirm(unsavedChangesConfirmation)) {
        dirty.current = false;
        programmaticDirty.current = false;
        setFormDirty(id.current, false);
        const dialog = ref.current;
        await playDialogExit(dialog, keepBackdropOnClose);
        if (!dialog || dialog.isConnected) onClose();
      }
    } finally {
      closing.current = false;
    }
  }, [onClose, confirm, customIsDirty, ref, keepBackdropOnClose]);

  return Object.assign(close, {
    markDirty,
    markClean,
    resetSnapshot: markClean,
  });
}
