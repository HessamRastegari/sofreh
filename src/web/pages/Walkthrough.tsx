import { useRef } from 'react';
import { Link } from 'react-router';
import { TopNav } from '../components/TopNav.tsx';
import { useI18n } from '../i18n/i18n.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import './walkthrough.css';

interface Chapter { at: number; fa: string; en: string }
interface Film { id: string; title: MessageKey; body: MessageKey; length: number; chapters: Chapter[] }

// Chapter starts come from the edit timelines of the two recordings (seconds).
const FILMS: Film[] = [
  {
    id: 'walkthrough', title: 'wtMainTitle', body: 'wtMainBody', length: 375,
    chapters: [
      { at: 0, fa: 'مقدمه', en: 'Introduction' },
      { at: 19.5, fa: 'مسئله و انتخاب', en: 'The problem and the choice' },
      { at: 78.5, fa: 'چرخه‌ی سفارش، زنده', en: 'The order flow, live' },
      { at: 136.9, fa: 'تصمیم‌های محصولی', en: 'Product decisions' },
      { at: 178.5, fa: 'هوش مصنوعی: زمانِ صادقانه', en: 'AI: an honest wait time' },
      { at: 235.5, fa: 'جداسازیِ رستوران‌ها', en: 'Tenant isolation' },
      { at: 279.0, fa: 'هم‌زمانی', en: 'Concurrency' },
      { at: 307.8, fa: 'ساخته‌شده برای ایران', en: 'Built for Iran' },
      { at: 333.7, fa: 'بده‌بستان‌ها و قدمِ بعد', en: 'Trade-offs and next steps' },
      { at: 366.6, fa: 'جمع‌بندی', en: 'Wrap-up' },
    ],
  },
  {
    id: 'addendum', title: 'wtAddTitle', body: 'wtAddBody', length: 243,
    chapters: [
      { at: 0, fa: 'مقدمه', en: 'Introduction' },
      { at: 15.4, fa: 'مسئله، به‌شکلِ فرضیه', en: 'The problem as hypotheses' },
      { at: 44.5, fa: 'سفارشِ گارسون سرِ میز', en: 'A waiter takes the order' },
      { at: 72.0, fa: 'تغییرِ سفارش و قیمتِ لحظه‌ی سفارش', en: 'Changing an order, keeping its prices' },
      { at: 105.6, fa: 'دو گارسون، هم‌زمان', en: 'Two waiters at once' },
      { at: 137.3, fa: 'قفلِ آشپزخانه و صندوق‌دار', en: 'Kitchen lock and the cashier' },
      { at: 172.1, fa: 'چرا PostgreSQL', en: 'Why PostgreSQL' },
      { at: 206.5, fa: 'جایی که هوش مصنوعی نیست', en: 'Where AI is not used' },
      { at: 231.6, fa: 'جمع‌بندی', en: 'Wrap-up' },
    ],
  },
];

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function clock(sec: number, lang: 'fa' | 'en'): string {
  const s = Math.floor(sec);
  const out = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return lang === 'fa' ? out.replace(/\d/g, (d) => FA_DIGITS.charAt(Number(d))) : out;
}

function FilmCard({ film }: { film: Film }) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLVideoElement>(null);
  const seek = (at: number) => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = at;
    v.scrollIntoView({ behavior: 'smooth', block: 'center' });
    void v.play().catch(() => undefined);
  };
  const base = `/media/walkthrough/sofreh-${film.id}-fa`;
  return (
    <article className="wt-film" aria-labelledby={`wt-${film.id}`}>
      <div className="wt-film__frame">
        <video ref={ref} data-testid={`video-${film.id}`} src={`${base}.mp4`} poster={`${base}.jpg`}
          controls preload="metadata" playsInline lang="fa">
          {t('wtNoVideo')}
        </video>
      </div>
      <div className="wt-film__info">
        <div className="wt-film__meta">
          <span className="wt-pill">{t('wtLangNote')}</span>
          <span className="wt-pill num">{clock(film.length, lang)}</span>
        </div>
        <h2 id={`wt-${film.id}`} className="wt-film__title">{t(film.title)}</h2>
        <p className="wt-film__body">{t(film.body)}</p>
        <p className="eyebrow wt-film__chap-h">{t('wtChapters')}</p>
        <ol className="wt-chapters">
          {film.chapters.map((c, i) => (
            <li key={c.at}>
              <button type="button" data-testid={`chapter-${film.id}-${i}`} onClick={() => seek(c.at)}>
                <span className="num wt-chapters__t">{clock(c.at, lang)}</span>
                <span>{lang === 'fa' ? c.fa : c.en}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

export function Walkthrough() {
  const { t } = useI18n();
  return (
    <main className="wt surface-ox">
      <TopNav solid right={<Link to="/login" className="topnav__link">{t('signIn')}</Link>} />
      <header className="wt__head">
        <p className="eyebrow wt__eyebrow">{t('wtEyebrow')}</p>
        <h1 className="display wt__title">{t('wtTitle')}</h1>
        <p className="wt__lead">{t('wtLead')}</p>
      </header>
      <div className="wt__films">
        {FILMS.map((f) => <FilmCard key={f.id} film={f} />)}
      </div>
      <footer className="wt__foot">
        <Link className="btn btn--ghost-light" to="/">{t('backHome')}</Link>
      </footer>
    </main>
  );
}
