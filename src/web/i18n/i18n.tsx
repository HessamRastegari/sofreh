import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { messages, type MessageKey } from './messages.ts';

export type Lang = 'fa' | 'en';

interface I18n {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  setLang: (l: Lang) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  /** Pick the localized field of a bilingual record: pick(item, 'name') → item.nameFa | item.nameEn */
  pick: <T extends object>(obj: T, field: string) => string;
  money: (toman: number) => string;
  num: (n: number, digits?: number) => string;
  time: (iso: string) => string;
  minutesAgo: (iso: string, now?: number) => string;
}

const Ctx = createContext<I18n | null>(null);
const STORAGE_KEY = 'sofreh.lang';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'fa'));
  const dir = lang === 'fa' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(STORAGE_KEY, l);
    setLangState(l);
  }, []);

  const value = useMemo<I18n>(() => {
    const locale = lang === 'fa' ? 'fa-IR' : 'en-US';
    const nf = new Intl.NumberFormat(locale);
    const tf = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Tehran' });
    const t = (key: MessageKey, vars?: Record<string, string | number>) => {
      let s: string = messages[key]?.[lang] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, typeof v === 'number' || /^\d+$/.test(v) ? nf.format(Number(v)) : v);
      return s;
    };
    return {
      lang, dir, setLang, t,
      pick: (obj, field) => {
        const o = obj as Record<string, unknown>;
        const suffix = lang === 'fa' ? 'Fa' : 'En';
        return String(o[`${field}${suffix}`] ?? o[`${field}${lang === 'fa' ? 'En' : 'Fa'}`] ?? '');
      },
      money: (toman) => t('money', { amount: nf.format(Math.round(toman)) }),
      num: (n, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n),
      time: (iso) => tf.format(new Date(iso)),
      minutesAgo: (iso, now = Date.now()) => {
        const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
        return m < 1 ? t('justNow') : t('minAgo', { n: m });
      },
    };
  }, [lang, dir, setLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside provider');
  return v;
}

export function LangToggle({ className = 'topnav__link' }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <button type="button" className={className} onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')} aria-label={lang === 'fa' ? 'Switch to English' : 'تغییر به فارسی'}>
      {lang === 'fa' ? 'EN' : 'فا'}
    </button>
  );
}
