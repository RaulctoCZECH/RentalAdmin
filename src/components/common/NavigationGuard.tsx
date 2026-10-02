import { useConfirmation, unsavedChangesConfirmation } from './ConfirmDialog';
import { useEffect, useRef, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { hasDirtyForms } from '../../hooks/dirtyRegistry';
export function NavigationGuard({ children }: { children: ReactNode }) {
  const confirm = useConfirmation();
  const pending = useRef(false);
  const blocker = useBlocker(() => hasDirtyForms());
  useEffect(() => {
    if (blocker.state !== 'blocked' || pending.current) return;
    pending.current = true;
    void confirm(unsavedChangesConfirmation).then(accepted => {
      pending.current = false;
      if (accepted) blocker.proceed(); else blocker.reset();
    });
  }, [blocker, confirm]);
  return children;
}
