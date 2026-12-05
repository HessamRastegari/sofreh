import { useState } from 'react';
import { useI18n } from '../i18n/i18n.tsx';
import { applyTheme, THEME_KEY, toggleTheme, type Theme } from '../lib/theme.ts';

export function ThemeToggle({ className = 'topnav__link theme-toggle' }: { className?: string }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const flip = () => {
    const next = toggleTheme(theme);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked */ }
    applyTheme(next);
    setTheme(next);
  };
  const label = theme === 'dark' ? t('themeLight') : t('themeDark');
  return (
    <button type="button" className={className} onClick={flip} aria-label={label} title={label} aria-pressed={theme === 'dark'}>
      {theme === 'dark' ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" /></svg>
      )}
    </button>
  );
}
