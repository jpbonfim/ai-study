import { readItem, STORAGE_KEYS } from './storage';

/** Color theme applied to the page. */
export type ThemeName = 'paper' | 'dark' | 'oled';

/** Theme the user picked: a fixed one, or `auto` to follow the device's light/dark setting. */
export type ThemePreference = ThemeName | 'auto';

const THEME_PREFERENCES: readonly string[] = ['auto', 'paper', 'dark', 'oled'] satisfies ThemePreference[];

/** Media query of the device's dark mode, followed by the `auto` theme. */
export const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Which preferences a page applies. Reading pages apply everything; account/admin/login pages
 * only follow the color theme (as they always did).
 */
export type PreferenceScope = 'reading' | 'theme-only';

export const DEFAULT_CODE_FONT = "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace";

const READER_PROPERTIES = [
  '--reader-font-family',
  '--reader-font-size',
  '--reader-max-width',
  '--reader-text-align',
  '--code-font-family',
  '--code-font-size',
  '--katex-script-scale',
  '--katex-min-font-size',
] as const;

export function readThemePreference(): ThemePreference {
  const saved = readItem(STORAGE_KEYS.theme);
  return saved && THEME_PREFERENCES.includes(saved) ? (saved as ThemePreference) : 'paper';
}

/** Theme to apply for a preference: `auto` is the dark theme in dark mode and paper otherwise. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ThemeName {
  if (preference !== 'auto') return preference;
  return systemPrefersDark ? 'dark' : 'paper';
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(SYSTEM_DARK_QUERY).matches;
}

/**
 * Marks `<html>` with the applied theme: the classes the styles use, and `data-theme`, which
 * observers (such as the Mermaid diagrams) watch to re-render. It only changes when the theme does.
 */
export function applyThemeClasses(root: HTMLElement, theme: ThemeName): void {
  root.classList.remove('theme-paper', 'theme-dark', 'theme-oled', 'dark');
  if (theme === 'oled') root.classList.add('dark', 'theme-oled');
  else if (theme === 'dark') root.classList.add('dark', 'theme-dark');
  else root.classList.add('theme-paper');
  if (root.getAttribute('data-theme') !== theme) root.setAttribute('data-theme', theme);
}

/** Applies the saved theme and (for reading pages) the saved reading preferences to `<html>`. */
export function applyDocumentPreferences(root: HTMLElement, scope: PreferenceScope): void {
  applyThemeClasses(root, resolveTheme(readThemePreference(), systemPrefersDark()));

  if (scope === 'theme-only') {
    for (const property of READER_PROPERTIES) root.style.removeProperty(property);
    root.removeAttribute('data-text-align');
    root.removeAttribute('data-code-theme');
    root.classList.remove('sidebar-collapsed');
    return;
  }

  root.classList.toggle('sidebar-collapsed', readItem(STORAGE_KEYS.sidebarCollapsed) === 'true');

  const setOptional = (property: string, value: string | null) => {
    if (value) root.style.setProperty(property, value);
    else root.style.removeProperty(property);
  };
  setOptional('--reader-font-family', readItem(STORAGE_KEYS.fontFamily));
  setOptional('--reader-font-size', readItem(STORAGE_KEYS.fontSize));
  setOptional('--reader-max-width', readItem(STORAGE_KEYS.maxWidth));

  const textAlign = readItem(STORAGE_KEYS.textAlign) || 'justify';
  root.style.setProperty('--reader-text-align', textAlign);
  root.setAttribute('data-text-align', textAlign);

  root.setAttribute('data-code-theme', readItem(STORAGE_KEYS.codeTheme) || 'mocha');
  root.style.setProperty('--code-font-family', readItem(STORAGE_KEYS.codeFont) || DEFAULT_CODE_FONT);
  root.style.setProperty('--code-font-size', readItem(STORAGE_KEYS.codeSize) || '13px');
  root.style.setProperty('--katex-script-scale', readItem(STORAGE_KEYS.mathScriptScale) || '0.64');
  root.style.setProperty('--katex-min-font-size', readItem(STORAGE_KEYS.mathMinSize) || '10.5px');
}

export function scopeForPath(pathname: string): PreferenceScope {
  return /^\/(login|conta|admin)(\/|$)/.test(pathname) ? 'theme-only' : 'reading';
}
