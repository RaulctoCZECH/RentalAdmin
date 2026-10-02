import { useEffect, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { hasDirtyForms } from '../../hooks/dirtyRegistry';
export function NavigationGuard({ children }: { children: ReactNode }) {
  const blocker = useBlocker(() => hasDirtyForms());
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Máte neuložené změny. Opravdu chcete opustit formulář?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  return children;
}
