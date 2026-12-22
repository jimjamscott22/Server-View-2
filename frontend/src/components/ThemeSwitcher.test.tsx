import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { contrastRatio, parseHex } from '../color';
import { ACCENT_KEY, THEME_KEY } from '../theme';
import { ThemeSwitcher } from './ThemeSwitcher';

// The real values from themes.css for one dark and one light theme, so the contrast logic reads
// the same variables it reads in the browser.
const THEME_CSS = `
  :root { --bg: #020f1c; --surface: #071c2e; --surface-raised: #0a2941; --surface-band: #0b2c46; --accent: #00c7f3; }
  :root[data-theme="Daylight"] { --bg: #f1f5fa; --surface: #fff; --surface-raised: #e6eef9; --surface-band: #dce8f6; --accent: #1257b9; }
`;

let styleTag: HTMLStyleElement;
let setOsLight: (light: boolean) => void;

function stubMatchMedia(initialLight: boolean) {
  let light = initialLight;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('light') && light;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  setOsLight = (next) => {
    light = next;
    listeners.forEach((listener) => listener());
  };
}

const root = document.documentElement;
const picker = () => screen.getByRole('combobox', { name: 'Theme' });
const accentInput = () => screen.getByLabelText('Accent color') as HTMLInputElement;
const appliedAccent = () => root.style.getPropertyValue('--accent');

beforeEach(() => {
  styleTag = document.createElement('style');
  styleTag.textContent = THEME_CSS;
  document.head.appendChild(styleTag);
  stubMatchMedia(false);
});

afterEach(() => {
  cleanup();
  styleTag.remove();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  root.removeAttribute('style');
  delete root.dataset.theme;
});

describe('theme choice', () => {
  test('defaults to System, which is Midnight on a dark OS and Daylight on a light one', () => {
    const { unmount } = render(<ThemeSwitcher />);
    expect(picker()).toHaveValue('System');
    expect(root.dataset.theme).toBe('Midnight');
    unmount();

    stubMatchMedia(true);
    render(<ThemeSwitcher />);
    expect(root.dataset.theme).toBe('Daylight');
  });

  test('System follows the OS while the page is open; an explicit theme does not', () => {
    render(<ThemeSwitcher />);
    expect(root.dataset.theme).toBe('Midnight');

    act(() => setOsLight(true));
    expect(root.dataset.theme).toBe('Daylight');
    act(() => setOsLight(false));
    expect(root.dataset.theme).toBe('Midnight');

    fireEvent.change(picker(), { target: { value: 'Forest' } });
    act(() => setOsLight(true));
    expect(root.dataset.theme).toBe('Forest');
  });

  test('saves an explicit theme, and choosing System forgets it', () => {
    render(<ThemeSwitcher />);

    fireEvent.change(picker(), { target: { value: 'Orchid' } });
    expect(localStorage.getItem(THEME_KEY)).toBe('Orchid');

    fireEvent.change(picker(), { target: { value: 'System' } });
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  test('restores a saved theme on the next visit', () => {
    localStorage.setItem(THEME_KEY, 'Sand');

    render(<ThemeSwitcher />);

    expect(picker()).toHaveValue('Sand');
    expect(root.dataset.theme).toBe('Sand');
  });

  test('still applies the theme when the browser will not store it, and says so', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    render(<ThemeSwitcher />);

    fireEvent.change(picker(), { target: { value: 'Forest' } });

    expect(root.dataset.theme).toBe('Forest');
    expect(screen.getByText('Not saved: browser storage is unavailable')).toBeInTheDocument();
  });
});

describe('custom accent', () => {
  test('applies a readable accent exactly as chosen, with an emphasized companion, and saves it', () => {
    render(<ThemeSwitcher />);

    fireEvent.change(accentInput(), { target: { value: '#FF7A59' } });

    expect(appliedAccent()).toBe('#ff7a59');
    expect(root.style.getPropertyValue('--accent-strong')).not.toBe('');
    expect(localStorage.getItem(ACCENT_KEY)).toBe('#ff7a59');
    expect(screen.queryByText('Adjusted for contrast')).not.toBeInTheDocument();
  });

  test('lightens an accent that would not read on dark surfaces, and says so', () => {
    render(<ThemeSwitcher />);

    fireEvent.change(accentInput(), { target: { value: '#1a2a6a' } });

    expect(appliedAccent()).not.toBe('#1a2a6a');
    for (const surface of ['#020f1c', '#071c2e', '#0a2941', '#0b2c46']) {
      expect(contrastRatio(parseHex(appliedAccent())!, parseHex(surface)!)).toBeGreaterThanOrEqual(4.5);
    }
    expect(screen.getByText('Adjusted for contrast')).toBeInTheDocument();
    // The picker keeps showing what they chose, not the adjusted value.
    expect(accentInput().value).toBe('#1a2a6a');
    expect(localStorage.getItem(ACCENT_KEY)).toBe('#1a2a6a');
  });

  test('re-checks the same accent when the theme changes', () => {
    render(<ThemeSwitcher />);
    fireEvent.change(picker(), { target: { value: 'Daylight' } });

    // Deep blue reads fine on light surfaces. (Not Daylight's own accent, which would be a no-op pick.)
    fireEvent.change(accentInput(), { target: { value: '#0b4fa8' } });
    expect(appliedAccent()).toBe('#0b4fa8');
    expect(screen.queryByText('Adjusted for contrast')).not.toBeInTheDocument();

    // The same blue is too dark for the dark theme.
    fireEvent.change(picker(), { target: { value: 'Midnight' } });
    expect(appliedAccent()).not.toBe('#0b4fa8');
    expect(screen.getByText('Adjusted for contrast')).toBeInTheDocument();

    fireEvent.change(picker(), { target: { value: 'Daylight' } });
    expect(appliedAccent()).toBe('#0b4fa8');
    expect(screen.queryByText('Adjusted for contrast')).not.toBeInTheDocument();
  });

  test('restores a saved accent, and ignores a saved value that is not a color', () => {
    localStorage.setItem(ACCENT_KEY, '#FF7A59');
    const { unmount } = render(<ThemeSwitcher />);
    expect(appliedAccent()).toBe('#ff7a59');
    unmount();

    localStorage.setItem(ACCENT_KEY, 'javascript:alert(1)');
    render(<ThemeSwitcher />);
    expect(appliedAccent()).toBe('');
    expect(screen.queryByRole('option', { name: 'Reset accent color' })).not.toBeInTheDocument();
  });

  test('the reset entry appears only while a custom accent is set', () => {
    render(<ThemeSwitcher />);
    expect(screen.queryByRole('option', { name: 'Reset accent color' })).not.toBeInTheDocument();

    fireEvent.change(accentInput(), { target: { value: '#ff7a59' } });

    expect(screen.getByRole('option', { name: 'Reset accent color' })).toBeInTheDocument();
  });

  test('reset returns to the theme accent, forgets the choice, and keeps the theme', () => {
    render(<ThemeSwitcher />);
    fireEvent.change(picker(), { target: { value: 'Forest' } });
    fireEvent.change(accentInput(), { target: { value: '#ff7a59' } });

    fireEvent.change(picker(), { target: { value: '__reset-accent__' } });

    expect(appliedAccent()).toBe('');
    expect(root.style.getPropertyValue('--accent-strong')).toBe('');
    expect(localStorage.getItem(ACCENT_KEY)).toBeNull();
    expect(screen.queryByRole('option', { name: 'Reset accent color' })).not.toBeInTheDocument();
    // It was an action, not a theme: the dropdown still shows the theme and nothing was saved over it.
    expect(picker()).toHaveValue('Forest');
    expect(root.dataset.theme).toBe('Forest');
    expect(localStorage.getItem(THEME_KEY)).toBe('Forest');
    // The dot shows the theme's own accent again.
    expect(accentInput().value).toBe('#00c7f3');
  });

  test('the dot shows the current theme accent until a custom one is picked', () => {
    render(<ThemeSwitcher />);
    expect(accentInput().value).toBe('#00c7f3');

    fireEvent.change(picker(), { target: { value: 'Daylight' } });
    expect(accentInput().value).toBe('#1257b9');
  });

  test('removes its inline overrides when it unmounts', () => {
    const { unmount } = render(<ThemeSwitcher />);
    fireEvent.change(accentInput(), { target: { value: '#ff7a59' } });

    unmount();

    expect(appliedAccent()).toBe('');
  });
});
