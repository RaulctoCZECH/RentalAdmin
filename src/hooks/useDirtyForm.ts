import { useConfirmation, unsavedChangesConfirmation } from '../components/common/ConfirmDialog';
import { setFormDirty } from './dirtyRegistry';
import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** Observe user edits only; server population does not mark a form dirty.
 *  Elements (or their ancestors) with `data-no-dirty` are excluded from
 *  triggering the dirty state – use this on search / autocomplete inputs
 *  that are not actual form data fields.
 */
export function useDirtyForm(ref: RefObject<HTMLElement | null>, onClose: () => void, enabled = true) {
  const confirm = useConfirmation();
  const closing = useRef(false);
  const dirty = useRef(false);
  const id = useRef(Symbol('form'));

  /** Programmatic dirty-mark (no event needed, e.g. after selecting a customer). */
  const markDirty = useCallback(() => { dirty.current = true; setFormDirty(id.current, true); }, []);

  /** Event-listener version: skips elements marked `data-no-dirty`. */
  const markDirtyFromEvent = useCallback((e: Event) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-dirty]')) return;
    dirty.current = true;
    setFormDirty(id.current, true);
  }, []);

  useEffect(() => {
    if (!enabled) { dirty.current = false; return; }
    const element = ref.current;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    element?.addEventListener('input', markDirtyFromEvent);
    element?.addEventListener('change', markDirtyFromEvent);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      element?.removeEventListener('input', markDirtyFromEvent);
      element?.removeEventListener('change', markDirtyFromEvent);
      window.removeEventListener('beforeunload', beforeUnload);
      dirty.current = false;
      setFormDirty(id.current, false);
    };
  }, [enabled, ref, markDirtyFromEvent]);
  const close = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    try {
      if (!dirty.current || await confirm(unsavedChangesConfirmation)) {
        dirty.current = false;
        setFormDirty(id.current, false);
        onClose();
      }
    } finally { closing.current = false; }
  }, [onClose, confirm]);
  return Object.assign(close, { markDirty, markClean: () => { dirty.current = false; setFormDirty(id.current, false); } });
}

