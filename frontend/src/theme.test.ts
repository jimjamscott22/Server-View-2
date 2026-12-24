import { afterEach, describe, expect, test, vi } from 'vitest';
import html from '../index.html?raw';
import { ACCENT_KEY, THEMES, THEME_KEY, loadAccent, loadThemeChoice, resolveTheme, saveSetting } from './theme';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});

describe('resolveTheme', () => {
  test('System follows the OS light/dark setting', () => {
    expect(resolveTheme('System', false)).toBe('Midnight');
    expect(resolveTheme('System', true)).toBe('Daylight');
  });

  test('an explicit theme ignores the OS setting', () => {
    for (const theme of THEMES) {
      expect(resolveTheme(theme, true)).toBe(theme);
      expect(resolveTheme(theme, false)).toBe(theme);
    }
  });
});

describe('saved settings', () => {
  test('a missing, unknown or removed choice means System', () => {
    expect(loadThemeChoice()).toBe('System');
    localStorage.setItem(THEME_KEY, 'Neon');
    expect(loadThemeChoice()).toBe('System');
    localStorage.setItem(THEME_KEY, 'Forest');
    expect(loadThemeChoice()).toBe('Forest');
  });

  test('only a readable color counts as a saved accent, normalized to lower case', () => {
    expect(loadAccent()).toBeNull();
    localStorage.setItem(ACCENT_KEY, 'hotpink');
    expect(loadAccent()).toBeNull();
    localStorage.setItem(ACCENT_KEY, '#FF7A59');
    expect(loadAccent()).toBe('#ff7a59');
  });

  test('reading and writing survive a browser that blocks storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    expect(loadThemeChoice()).toBe('System');
    expect(loadAccent()).toBeNull();
    expect(saveSetting(THEME_KEY, 'Sand')).toBe(false);
    vi.restoreAllMocks();
  });

  test('saveSetting stores a value and removes it for null', () => {
    expect(saveSetting(THEME_KEY, 'Orchid')).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe('Orchid');
    expect(saveSetting(THEME_KEY, null)).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });
});

/**
 * The page picks its theme with an inline script in index.html, before this bundle loads, so a
 * light theme never flashes dark. These tests run that exact script, so it can't drift from
 * resolveTheme without a failure here.
 */
describe('early-paint script in index.html', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];

  function run(options: { saved?: string; light?: boolean; matchMedia?: boolean }) {
    delete document.documentElement.dataset.theme;
    if (options.saved) {
      localStorage.setItem(THEME_KEY, options.saved);
    }
    if (options.matchMedia === false) {
      vi.stubGlobal('matchMedia', undefined);
    } else {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('light') && Boolean(options.light) }));
    }
    new Function(script as string)();
    return document.documentElement.dataset.theme;
  }

  test('exists and is not a module script, so it runs before first paint', () => {
    expect(script).toBeTruthy();
    expect(html).not.toMatch(/<script type="module">[\s\S]*dataset\.theme/);
  });

  test.each(THEMES)('applies a saved %s theme', (theme) => {
    expect(run({ saved: theme, light: theme !== 'Daylight' && theme !== 'Sand' })).toBe(theme);
  });

  test('agrees with resolveTheme when nothing is saved', () => {
    expect(run({ light: false })).toBe(resolveTheme('System', false));
    localStorage.clear();
    expect(run({ light: true })).toBe(resolveTheme('System', true));
  });

  test('treats an unknown saved value as System', () => {
    expect(run({ saved: 'Neon', light: true })).toBe('Daylight');
  });

  test('falls back to the default when matchMedia is missing', () => {
    expect(run({ matchMedia: false })).toBe('Midnight');
  });

  test('does not throw when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => run({ light: true })).not.toThrow();
    vi.restoreAllMocks();
  });
});
