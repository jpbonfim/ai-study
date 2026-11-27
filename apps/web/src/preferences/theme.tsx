import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import {
  applyThemeClasses,
  readThemePreference,
  resolveTheme,
  SYSTEM_DARK_QUERY,
  systemPrefersDark,
  type ThemePreference,
} from './document-preferences';
import { STORAGE_KEYS, writeItem } from './storage';

interface ThemeState {
  /** The theme the user picked (`auto` follows the device). */
  theme: ThemePreference;
  setTheme(theme: ThemePreference): void;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readThemePreference);
  const setTheme = useCallback((next: ThemePreference) => {
    applyThemeClasses(document.documentElement, resolveTheme(next, systemPrefersDark()));
    writeItem(STORAGE_KEYS.theme, next);
    setThemeState(next);
  }, []);

  // `auto` switches with the device while the page is open.
  useEffect(() => {
    if (theme !== 'auto') return;
    const query = window.matchMedia(SYSTEM_DARK_QUERY);
    const followDevice = () => applyThemeClasses(document.documentElement, resolveTheme('auto', query.matches));
    query.addEventListener('change', followDevice);
    return () => query.removeEventListener('change', followDevice);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
