import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { TopNav } from '../components/TopNav.tsx';
import { useI18n } from '../i18n/i18n.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { api } from '../lib/api.ts';
import { pickQuality, splitWords, type Quality } from '../landing3d/motion.ts';
import './landing.css';

interface DemoRestaurant { slug: string; nameFa: string; nameEn: string; tableLabel: string; path: string; model: { maeModel: number; maeBaseline: number } | null }
interface Stage { scrollTo(chapter: string): void; dispose(): void }

const CHAPTERS = ['table', 'flow', 'kitchen', 'menu', 'houses'] as const;

// a taste of both demo menus (names match the seed)
const DISHES = [
  { img: 'zarrin-grill/ribeye-gold', fa: 'ریب‌آی ورق طلا', en: 'Gold-Leaf Ribeye', house: 'zarrin' },
  { img: 'cafe-naranj/naranj-latte', fa: 'لاته‌ی بهارنارنج', en: 'Orange-Blossom Latte', house: 'naranj' },
  { img: 'zarrin-grill/lamb-crown', fa: 'تاج دنده‌ی بره', en: 'The Crown — Rack of Lamb', house: 'zarrin' },
  { img: 'cafe-naranj/shakshuka', fa: 'شکشوکا', en: 'Shakshuka', house: 'naranj' },
  { img: 'zarrin-grill/saffron-cream', fa: 'کرم‌بروله‌ی زعفرانی', en: 'Saffron Crème Brûlée', house: 'zarrin' },
  { img: 'cafe-naranj/cheesecake', fa: 'چیزکیک نارنج', en: 'Bitter-Orange Cheesecake', house: 'naranj' },
  { img: 'zarrin-grill/wagyu-burger', fa: 'برگر واگیو', en: 'Wagyu Burger', house: 'zarrin' },
  { img: 'cafe-naranj/omelette', fa: 'املت گوجه‌ی شیرازی', en: 'Shirazi Tomato Omelette', house: 'naranj' },
  { img: 'zarrin-grill/pomegranate', fa: 'شربت انار و نعناع', en: 'Pomegranate Mint Sherbet', house: 'zarrin' },
  { img: 'cafe-naranj/pancake', fa: 'پنکیک عسل و گردو', en: 'Honey Walnut Pancakes', house: 'naranj' },
];
const HOUSE_NAMES = { zarrin: { fa: 'زرین گریل', en: 'Zarrin Grill' }, naranj: { fa: 'کافه نارنج', en: 'Café Naranj' } };

function detectQuality(): Quality {
  let webgl = false;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch { webgl = false; }
  return pickQuality({
    webgl,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    width: innerWidth, dpr: devicePixelRatio || 1, cores: navigator.hardwareConcurrency || 4,
  });
}

/** Headline whose words rise out of a mask, one after another. */
function Words({ text, as: Tag = 'span', className = '' }: { text: string; as?: 'span' | 'h1' | 'h2'; className?: string }) {
  return (
    <Tag className={`rv ${className}`} data-reveal aria-label={text}>
      {splitWords(text).map((w, i) => (
        <Fragment key={`${text}-${i}`}><span className="w" aria-hidden="true"><span style={{ '--i': i } as CSSProperties}>{w}</span></span>{' '}</Fragment>
      ))}
    </Tag>
  );
}

export function Landing() {
  const { t, pick, lang } = useI18n();
  const [q] = useState(detectQuality);
  const [demo, setDemo] = useState<DemoRestaurant[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const still = q.mode === 'static';

  useEffect(() => {
    api<{ restaurants: DemoRestaurant[] }>('/api/demo').then((d) => setDemo(d.restaurants), () => setDemo([]));
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    html.dataset.film = q.mode;
    let cancelled = false;
    import('../landing3d/film.ts')
      .then((m) => m.startFilm(root.current!, q))
      .then((s) => { if (cancelled) s.dispose(); else stage.current = s; })
      .catch(() => { html.dataset.film = 'static'; });
    return () => { cancelled = true; stage.current?.dispose(); stage.current = null; delete html.dataset.film; };
  }, [q]);

  const go = (c: string) => {
    if (stage.current) stage.current.scrollTo(c);
    else document.querySelector(`[data-chapter="${c}"]`)?.scrollIntoView();
  };
  const featured = demo?.find((d) => d.model);
  const steps: [MessageKey, MessageKey][] = [
    ['landingStep1Title', 'landingStep1Body'], ['landingStep2Title', 'landingStep2Body'],
    ['landingStep3Title', 'landingStep3Body'], ['landingStep4Title', 'landingStep4Body'],
  ];

  return (
    <div className="film" ref={root}>
      <TopNav right={<><Link to="/walkthrough" className="nav-watch" data-testid="nav-watch"><span className="nav-watch__dot" aria-hidden="true" />{t('watchNav')}</Link><Link to="/login" className="topnav__link">{t('signIn')}</Link></>} />
      <div className="film-stage" aria-hidden="true" />
      <div className="film-grain" aria-hidden="true" />

      {/* 01 — the table */}
      <section className="ch ch--table" data-chapter="table" data-tone="light">
        <div className="ch__stick">
          <p className="eyebrow fade" data-reveal>{t('landingS1Eyebrow')}</p>
          <Words as="h1" className="display hero__title" text={t('landingS1Title')} />
          {still && <img className="film-still film-still--hero" src="/media/landing/hero.jpg" alt="" />}
          <div className="hero__foot fade" data-reveal>
            <p className="hero__copy">{t('landingS1Body')}</p>
            <div className="hero__ctas">
              <button className="btn btn--gold btn--lg" data-magnetic onClick={() => go('houses')}>{t('landingS1Cta')} <span aria-hidden>›</span></button>
              <Link to="/walkthrough" className="watch-cta" data-testid="hero-watch" data-magnetic>
                <span className="watch-cta__play"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg></span>
                <span className="watch-cta__text"><b>{t('watchCta')}</b><small>{t('watchCtaSub')}</small></span>
              </Link>
            </div>
          </div>
          <div className="scroll-cue" aria-hidden="true"><span>{t('landingScroll')}</span><i /></div>
        </div>
      </section>

      {/* 02 — the order, taken apart */}
      <section className="ch ch--flow" data-chapter="flow" data-tone="dark" data-step="0">
        <div className="ch__stick flow">
          <div className="flow__text">
            <p className="eyebrow fade" data-reveal>{t('landingFlowEyebrow')}</p>
            <Words as="h2" className="display flow__title" text={t('landingFlowTitle')} />
            <ol className="flow__steps">
              {steps.map(([title, body], i) => (
                <li key={title} data-i={i}>
                  <span className="flow__n num">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>{t(title)}</h3>
                    <p>{t(body)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          {still && <img className="film-still film-still--side" src="/media/zarrin-grill/wagyu-burger.jpg" alt="" />}
        </div>
      </section>

      {/* 03 — the kitchen clock */}
      <section className="ch ch--kitchen" data-chapter="kitchen" data-tone="light">
        <div className="ch__stick kitchen">
          <p className="eyebrow fade kitchen__eyebrow" data-reveal>{t('landingS2Eyebrow')}</p>
          <Words as="h2" className="display kitchen__title" text={t('landingS2Title')} />
          {still && <img className="film-still film-still--center" src="/media/landing/precision.jpg" alt="" />}
          <div className="kitchen__foot">
            <p>{t('landingS2Body')}</p>
            {featured?.model && (
              <div className="kitchen__stats">
                <div>
                  <div className="kitchen__big num"><span data-count-to={featured.model.maeModel} data-digits={1}>{featured.model.maeModel.toFixed(1)}</span><small>{t('landingMinutesUnit')}</small></div>
                  <div className="eyebrow">{t('landingStatModel')}</div>
                </div>
                <div className="kitchen__vs">
                  <div className="kitchen__big num"><span data-count-to={featured.model.maeBaseline} data-digits={1}>{featured.model.maeBaseline.toFixed(1)}</span><small>{t('landingMinutesUnit')}</small></div>
                  <div className="eyebrow">{t('landingStatBaseline')}</div>
                </div>
                <p className="kitchen__note">{t('landingS2Stat')} · {pick(featured, 'name')}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 04 — the menu */}
      <section className="ch ch--menu" data-chapter="menu" data-tone="light">
        <div className="ch__stick menu">
          <header className="menu__head">
            <p className="eyebrow fade" data-reveal>{t('landingMenuEyebrow')}</p>
            <Words as="h2" className="display menu__title" text={t('landingMenuTitle')} />
          </header>
          <div className="menu__track" data-track>
            {DISHES.map((d, i) => (
              <figure className="dish" key={d.img} style={{ '--k': i % 2 } as CSSProperties}>
                <div className="dish__img"><img src={`/media/${d.img}.jpg`} alt={d[lang]} loading="lazy" /></div>
                <figcaption>
                  <span className="dish__name">{d[lang]}</span>
                  <span className="eyebrow">{HOUSE_NAMES[d.house as keyof typeof HOUSE_NAMES][lang]}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* 05 — the houses */}
      <section className="ch ch--houses" data-chapter="houses" data-tone="dark">
        <div className="ch__stick houses">
          <div className="houses__text">
            <p className="eyebrow fade" data-reveal>{t('landingS3Eyebrow')}</p>
            <Words as="h2" className="display houses__title" text={t('landingS3Title')} />
            <p className="houses__body fade" data-reveal>{t('landingS3Body')}</p>
            <Link to="/walkthrough" className="watch-card" data-testid="houses-watch">
              <span className="watch-card__thumb"><img src="/media/walkthrough/sofreh-walkthrough-fa.jpg" alt="" loading="lazy" /><span className="watch-card__play"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg></span></span>
              <span className="watch-card__text"><b>{t('watchCardTitle')}</b><small>{t('watchCardBody')}</small></span>
            </Link>
            <div className="houses__list">
              {demo === null && <div className="skeleton" style={{ height: 76 }} />}
              {demo?.map((r) => (
                <div className="house" key={r.slug}>
                  <div>
                    <div className="house__name">{pick(r, 'name')}</div>
                    <div className="house__sub">{t('table', { label: r.tableLabel })}</div>
                  </div>
                  <Link className="btn btn--saffron btn--sm" data-magnetic to={r.path}>{t('landingOpenTable', { label: r.tableLabel })}</Link>
                </div>
              ))}
              <Link to="/login" className="btn btn--ghost-cream" data-magnetic>{t('signIn')}</Link>
            </div>
          </div>
          {still && <img className="film-still film-still--side" src="/media/landing/crown.jpg" alt="" />}
          <p className="display houses__footer">{t('landingFooter')}</p>
        </div>
      </section>

      <nav className="film-dots dots" aria-label="chapters">
        {CHAPTERS.map((c, i) => <button key={c} data-dot aria-label={`${i + 1}`} aria-current={i === 0} onClick={() => go(c)} />)}
      </nav>
    </div>
  );
}
