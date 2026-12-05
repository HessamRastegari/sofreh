export type Theme = 'light' | 'dark';

export const THEME_KEY = 'sofreh.theme';

/** Saved choice wins; otherwise follow the device setting. */
export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

export function toggleTheme(t: Theme): Theme {
  return t === 'dark' ? 'light' : 'dark';
}

const META = { light: '#f7f3ea', dark: '#121714' } as const;

/** Writes the theme onto <html> so CSS can switch tokens. */
export function applyTheme(t: Theme): void {
  const html = document.documentElement;
  html.dataset.theme = t;
  html.style.colorScheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[t]);
}

export function initialTheme(): Theme {
  let stored: string | null = null;
  try { stored = localStorage.getItem(THEME_KEY); } catch { /* storage blocked */ }
  return resolveTheme(stored, window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
}
