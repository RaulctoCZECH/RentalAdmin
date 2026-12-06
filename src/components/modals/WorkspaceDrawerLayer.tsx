import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './modal-workspace.css';

const DrawerLayerContext = createContext(false);

export function WorkspaceDrawerLayer({ children }: { children: ReactNode }) {
  const hasLayer = useContext(DrawerLayerContext);
  if (hasLayer) return children;

  return createPortal(
    <div className="workspace-drawer-overlay">
      <DrawerLayerContext.Provider value>{children}</DrawerLayerContext.Provider>
    </div>,
    document.body,
  );
}
