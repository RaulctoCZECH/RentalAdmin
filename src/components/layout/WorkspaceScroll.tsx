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
    const restore = navigation === 'POP' && previous.current.key !== key;
    const target = restore ? positions.current.get(key) ?? 0 : 0;
    if (changedPage || restore) main.scrollTop = target;
    if (changedPage) main.focus({ preventScroll: true });
    if (navigation === 'REPLACE' && previous.current.key !== key) positions.current.delete(previous.current.key);
    previous.current = { key, pathname };

    let observedStage: Element | null = null;
    let pendingRestore = restore && main.scrollTop < target;
    const savePosition = () => {
      if (!pendingRestore) positions.current.set(key, main.scrollTop);
    };
    const stopRestore = () => {
      pendingRestore = false;
      observer?.disconnect();
      mutations?.disconnect();
      savePosition();
    };
    const tryRestore = () => {
      if (!pendingRestore) return;
      main.scrollTop = target;
      if (main.scrollTop >= target) stopRestore();
    };
    const observer = pendingRestore ? new ResizeObserver(tryRestore) : undefined;
    const observeStage = () => {
      const stage = main.querySelector('.route-stage');
      if (stage === observedStage) return;
      observer?.disconnect();
      observedStage = stage;
      if (stage) observer?.observe(stage);
      tryRestore();
    };
    const mutations = pendingRestore ? new MutationObserver(observeStage) : undefined;
    mutations?.observe(main, { childList: true, subtree: true });
    if (pendingRestore) {
      observeStage();
      main.addEventListener('pointerdown', stopRestore, { once: true });
      main.addEventListener('wheel', stopRestore, { once: true, passive: true });
      main.addEventListener('keydown', stopRestore, { once: true });
    }
    savePosition();
    main.addEventListener('scroll', savePosition, { passive: true });
    return () => {
      mutations?.disconnect();
      observer?.disconnect();
      main.removeEventListener('pointerdown', stopRestore);
      main.removeEventListener('wheel', stopRestore);
      main.removeEventListener('keydown', stopRestore);
      main.removeEventListener('scroll', savePosition);
    };
  }, [key, navigation, pathname]);

  return children;
}
