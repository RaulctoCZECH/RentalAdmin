import { useLayoutEffect, useRef } from 'react';
import { setFormDirty } from '../../hooks/dirtyRegistry';

export function useSettingsDraftGuard(isDirty: boolean) {
  const key = useRef(Symbol('settings-draft'));
  useLayoutEffect(() => {
    if (!isDirty) return;

    const formKey = key.current;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    setFormDirty(formKey, true);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      setFormDirty(formKey, false);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [isDirty]);
}
