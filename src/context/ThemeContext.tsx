import React, { createContext, useContext, useEffect, useState } from 'react';

export type ColorMode = 'light' | 'dark' | 'system';
const storageKey = 'rental-color-mode';
const ThemeContext = createContext<{ mode: ColorMode; setMode: (mode: ColorMode) => void }>({ mode: 'system', setMode: () => {} });
const readMode = (): ColorMode => {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch { return 'system'; }
};

export const ThemeProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [mode, setMode] = useState<ColorMode>(readMode);
  useEffect(() => {
    if (mode === 'system') delete document.documentElement.dataset.mode;
    else document.documentElement.dataset.mode = mode;
    try { localStorage.setItem(storageKey, mode); } catch { /* The current tab still follows the selection. */ }
  }, [mode]);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) setMode(readMode()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return <ThemeContext.Provider value={{ mode, setMode }}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
