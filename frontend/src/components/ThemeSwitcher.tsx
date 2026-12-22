import { ChevronDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { emphasized, isDark, parseHex, readableOn, toHex } from '../color';
import type { RGB } from '../color';
import {
  ACCENT_KEY,
  THEME_KEY,
  THEMES,
  isLightTheme,
  loadAccent,
  loadThemeChoice,
  resolveTheme,
  saveSetting,
} from '../theme';
import type { ThemeChoice } from '../theme';

/** Not a theme: choosing this entry in the dropdown clears the custom accent instead. */
const RESET_ACCENT = '__reset-accent__';

// The accent is used as text on all of these, so it has to read on every one.
const ACCENT_SURFACE_VARS = ['--bg', '--surface', '--surface-raised', '--surface-band'];
const FALLBACK_SURFACES: Record<'dark' | 'light', string[]> = {
  dark: ['#071c2e'],
  light: ['#ffffff'],
};

function usePrefersLight(): boolean {
  const [light, setLight] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const sync = () => setLight(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return light;
}

/** The current theme's surface colors, read from the page; known stand-ins where it can't be read. */
function readSurfaces(themeIsLight: boolean): RGB[] {
  const style = getComputedStyle(document.documentElement);
  const read = ACCENT_SURFACE_VARS.map((name) => parseHex(style.getPropertyValue(name)));
  const found = read.filter((color): color is RGB => color !== null);
  if (found.length > 0) {
    return found;
  }
  return FALLBACK_SURFACES[themeIsLight ? 'light' : 'dark'].map((hex) => parseHex(hex) as RGB);
}

function clearAccent(root: HTMLElement) {
  root.style.removeProperty('--accent');
  root.style.removeProperty('--accent-strong');
}

export function ThemeSwitcher() {
  const [choice, setChoice] = useState<ThemeChoice>(loadThemeChoice);
  const [accent, setAccent] = useState<string | null>(loadAccent);
  // Set when the chosen accent had to be changed to stay readable: which kind of surface forced it.
  const [adjustedFor, setAdjustedFor] = useState<'dark' | 'light' | null>(null);
  const [themeAccent, setThemeAccent] = useState('#00c7f3');
  const [notSaved, setNotSaved] = useState(false);
  const prefersLight = usePrefersLight();
  const theme = resolveTheme(choice, prefersLight);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);

  // After the theme attribute is set, so the surfaces it reads are this theme's.
  useLayoutEffect(() => {
    const root = document.documentElement;
    clearAccent(root);
    const themeValue = parseHex(getComputedStyle(root).getPropertyValue('--accent'));
    if (themeValue) {
      setThemeAccent(toHex(themeValue));
    }
    const chosen = accent ? parseHex(accent) : null;
    if (!chosen) {
      setAdjustedFor(null);
      return undefined;
    }
    const surfaces = readSurfaces(isLightTheme(theme));
    const result = readableOn(chosen, surfaces);
    root.style.setProperty('--accent', toHex(result.color));
    root.style.setProperty('--accent-strong', toHex(emphasized(result.color, surfaces)));
    setAdjustedFor(result.adjusted ? (isDark(surfaces) ? 'dark' : 'light') : null);
    return () => clearAccent(root);
  }, [accent, theme]);

  function changeTheme(value: string) {
    if (value === RESET_ACCENT) {
      changeAccent(null);
      return;
    }
    const next: ThemeChoice = THEMES.find((option) => option === value) ?? 'System';
    setChoice(next);
    setNotSaved(!saveSetting(THEME_KEY, next === 'System' ? null : next));
  }

  function changeAccent(value: string | null) {
    const normalized = value && parseHex(value) ? value.toLowerCase() : null;
    setAccent(normalized);
    setNotSaved(!saveSetting(ACCENT_KEY, normalized));
  }

  return (
    <div className="theme-controls">
      {/* One compact control: the dot is the accent picker, the dropdown is the theme. The dot
          sits where an icon used to, so the header gets no wider. It is not inside a <label>,
          which would send clicks on the dropdown to the color input. */}
      <div className="theme-switcher">
        <span className="accent-dot" title="Pick your own accent color">
          <input
            type="color"
            aria-label="Accent color"
            value={accent ?? themeAccent}
            onChange={(event) => changeAccent(event.target.value)}
          />
        </span>
        <select aria-label="Theme" value={choice} onChange={(event) => changeTheme(event.target.value)}>
          <option value="System">System</option>
          {THEMES.map((name) => (
            <option key={name}>{name}</option>
          ))}
          {accent ? <option value={RESET_ACCENT}>Reset accent color</option> : null}
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </div>
      <span className="accent-note" role="status">
        {adjustedFor ? (
          <span title={`Your color was too close to the ${adjustedFor} surfaces to read, so it was lightened or darkened until it passes WCAG AA contrast (4.5:1).`}>
            Adjusted for contrast
          </span>
        ) : null}
        {notSaved ? <span>Not saved: browser storage is unavailable</span> : null}
      </span>
    </div>
  );
}
