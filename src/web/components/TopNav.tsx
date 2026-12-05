import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LangToggle, useI18n } from '../i18n/i18n.tsx';
import { Monogram } from './States.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

export function TopNav({ tone = 'light', solid = false, title, right}: { tone?: 'light' | 'dark'; solid?: boolean; title?: string; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className={`topnav ${solid ? 'topnav--solid' : ''} ${tone === 'dark' ? 'topnav--cream' : ''}`}>
      <Link to="/" className="brandmark" aria-label={t('brand')}>
        <Monogram />
        <span className="brandmark__divider" />
        <span className="brandmark__text">{title ?? t('brandLine')}</span>
      </Link>
      <nav className="topnav__links">
        {right}
        <ThemeToggle />
        <LangToggle />
      </nav>
    </header>
  );
}
