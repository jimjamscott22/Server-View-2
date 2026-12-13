import { ChevronDown, Palette } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';

const themes = ['Midnight', 'Orchid', 'Forest', 'Daylight', 'Sand'] as const;
const storageKey = 'server-view.theme';

function loadTheme() {
  try {
    const saved = localStorage.getItem(storageKey);
    return themes.find((theme) => theme === saved) ?? themes[0];
  } catch {
    return themes[0];
  }
}

export function ThemeSwitcher() {
  const [theme, setTheme] = useState(loadTheme);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);

  function changeTheme(value: string) {
    const next = themes.find((option) => option === value);
    if (!next) return;
    setTheme(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      console.warn('Theme applied for this session only. Browser storage is unavailable.');
    }
  }

  return (
    <label className="theme-switcher">
      <Palette size={17} aria-hidden="true" />
      <select aria-label="Theme" value={theme} onChange={(event) => changeTheme(event.target.value)}>
        {themes.map((name) => <option key={name}>{name}</option>)}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  );
}
