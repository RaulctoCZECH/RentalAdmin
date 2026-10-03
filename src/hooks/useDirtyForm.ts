import { useConfirmation, unsavedChangesConfirmation } from '../components/common/ConfirmDialog';
import { setFormDirty } from './dirtyRegistry';
import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** Observe user edits only; server population does not mark a form dirty. */
export function useDirtyForm(ref: RefObject<HTMLElement | null>, onClose: () => void, enabled = true) {
  const confirm = useConfirmation();
  const closing = useRef(false);
  const dirty = useRef(false);
  const id = useRef(Symbol('form'));
  const markDirty = useCallback(() => { dirty.current = true; setFormDirty(id.current, true); }, []);
  useEffect(() => {
    if (!enabled) { dirty.current = false; return; }
    const element = ref.current;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    element?.addEventListener('input', markDirty);
    element?.addEventListener('change', markDirty);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      element?.removeEventListener('input', markDirty);
      element?.removeEventListener('change', markDirty);
      window.removeEventListener('beforeunload', beforeUnload);
      dirty.current = false;
      setFormDirty(id.current, false);
    };
  }, [enabled, ref, markDirty]);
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
