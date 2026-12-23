/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { contrastRatio, parseHex } from './color';
import type { RGB } from './color';
import { THEMES } from './theme';
import type { ThemeName } from './theme';

// Read from disk: vitest swaps CSS imports (even `?raw`) for an empty string.
const themesCss = readFileSync(resolve(import.meta.dirname, 'themes.css'), 'utf8');

/**
 * Reads themes.css and resolves each theme's tokens the way the browser does: the base `:root`
 * values, then that theme's overrides. Jsdom can't compute CSS colors, so this is how color
 * contrast gets checked outside a real browser.
 */
function resolveThemes(): Record<ThemeName, Record<string, string>> {
  const resolved = Object.fromEntries(THEMES.map((name) => [name, {} as Record<string, string>])) as Record<
    ThemeName,
    Record<string, string>
  >;
  for (const [, selector, body] of themesCss.matchAll(/(:root[^{]*)\{([^}]*)\}/g)) {
    const tokens = Object.fromEntries(
      [...body.matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{3,8})\b/g)].map(([, name, value]) => [name, value]),
    );
    const named = [...selector.matchAll(/data-theme="(\w+)"/g)].map(([, name]) => name as ThemeName);
    for (const theme of named.length > 0 ? named : THEMES) {
      Object.assign(resolved[theme], tokens);
    }
  }
  return resolved;
}

const themes = resolveThemes();
const color = (theme: ThemeName, token: string): RGB => {
  const value = themes[theme][token];
  const parsed = value ? parseHex(value) : null;
  if (!parsed) {
    throw new Error(`${theme} has no readable ${token}`);
  }
  return parsed;
};

// Where text sits: the page, cards, raised panels, and table group bands.
const SURFACES = ['--bg', '--surface', '--surface-raised', '--surface-band'];

describe.each(THEMES)('%s theme contrast', (theme) => {
  test.each(['--text', '--text-muted', '--text-faint'])('%s text reads on every surface (WCAG AA, 4.5:1)', (token) => {
    for (const surface of SURFACES) {
      expect(contrastRatio(color(theme, token), color(theme, surface)), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test.each(['--accent', '--accent-strong'])('%s reads as text on every surface', (token) => {
    for (const surface of SURFACES) {
      expect(contrastRatio(color(theme, token), color(theme, surface)), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test.each(['--success', '--warn', '--danger-strong'])('%s status text reads on every surface', (token) => {
    for (const surface of SURFACES) {
      expect(contrastRatio(color(theme, token), color(theme, surface)), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  // --danger is only used for borders and fills (text uses --danger-strong), so the non-text 3:1 applies.
  test('--danger borders and fills stand out from every surface (3:1)', () => {
    for (const surface of SURFACES) {
      expect(contrastRatio(color(theme, '--danger'), color(theme, surface)), `--danger on ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  test('form control outlines are visible: 3:1 against the surface and the page (WCAG 1.4.11)', () => {
    const outline = color(theme, '--control-border');
    expect(contrastRatio(outline, color(theme, '--surface'))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(outline, color(theme, '--bg'))).toBeGreaterThanOrEqual(3);
  });
});

test('every theme defines its own control border, so none falls back to a faint one', () => {
  for (const theme of THEMES) {
    expect(themes[theme]['--control-border'], theme).toBeTruthy();
  }
});

test('the parser sees all five themes and their overrides', () => {
  expect(themes.Midnight['--bg']).toBe('#020f1c');
  expect(themes.Sand['--bg']).toBe('#f7f2e8');
  // Sand inherits Daylight's status colors through the shared selector.
  expect(themes.Sand['--success']).toBe(themes.Daylight['--success']);
});
