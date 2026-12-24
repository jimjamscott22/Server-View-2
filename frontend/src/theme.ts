import { parseHex } from './color';

export const THEMES = ['Midnight', 'Orchid', 'Forest', 'Daylight', 'Sand'] as const;
export type ThemeName = (typeof THEMES)[number];
/** "System" follows the operating system's light or dark setting. */
export type ThemeChoice = 'System' | ThemeName;

export const THEME_KEY = 'server-view.theme';
export const ACCENT_KEY = 'server-view.accent';

/**
 * What "System" turns into. The same rule is repeated in the early-paint script in
 * index.html, which has to run before this bundle loads; a test runs that script and
 * checks it agrees.
 */
export function resolveTheme(choice: ThemeChoice, prefersLight: boolean): ThemeName {
  if (choice !== 'System') {
    return choice;
  }
  return prefersLight ? 'Daylight' : 'Midnight';
}

export function isLightTheme(theme: ThemeName): boolean {
  return theme === 'Daylight' || theme === 'Sand';
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The saved choice. Missing, unknown, or unreadable values mean "System". */
export function loadThemeChoice(): ThemeChoice {
  const saved = readStorage(THEME_KEY);
  return THEMES.find((theme) => theme === saved) ?? 'System';
}

/** The saved custom accent, if it is a color we can read. */
export function loadAccent(): string | null {
  const saved = readStorage(ACCENT_KEY);
  return saved && parseHex(saved) ? saved.toLowerCase() : null;
}

/** Returns false when the browser refused to store it (private windows), so the UI can say so. */
export function saveSetting(key: string, value: string | null): boolean {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}
