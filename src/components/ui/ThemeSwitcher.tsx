import React from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme, type ColorMode } from '../../context/ThemeContext';

const modes = [
  { value: 'light', label: 'Světlý', icon: Sun },
  { value: 'dark', label: 'Tmavý', icon: Moon },
  { value: 'system', label: 'Systém', icon: Monitor },
] as const;

export const ThemeSwitcher: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { mode, setMode } = useTheme();
  return <div className={`theme-switcher ${compact ? 'theme-switcher--compact' : ''}`} role="group" aria-label="Barevný režim">
    {modes.map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-label={label} title={label} aria-pressed={mode === value} onClick={() => setMode(value as ColorMode)}>
      <Icon aria-hidden="true" size="0.9375rem" />
      {!compact && <span>{label}</span>}
    </button>)}
  </div>;
};
