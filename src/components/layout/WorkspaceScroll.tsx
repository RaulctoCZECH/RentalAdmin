import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export function WorkspaceScroll({ children }: { children: ReactNode }) {
  const { key, pathname } = useLocation();
  const navigation = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const previous = useRef({ key, pathname });

  useLayoutEffect(() => {
    const main = document.getElementById('main-content');
    if (!main) return;

    const changedPage = previous.current.pathname !== pathname;
    if (changedPage || (navigation === 'POP' && previous.current.key !== key)) {
      main.scrollTop = navigation === 'POP' ? positions.current.get(key) ?? 0 : 0;
      if (changedPage) main.focus({ preventScroll: true });
    }
    if (navigation === 'REPLACE' && previous.current.key !== key) positions.current.delete(previous.current.key);
    previous.current = { key, pathname };

    const savePosition = () => { positions.current.set(key, main.scrollTop); };
    savePosition();
    main.addEventListener('scroll', savePosition, { passive: true });
    return () => main.removeEventListener('scroll', savePosition);
  }, [key, navigation, pathname]);

  return children;
}
