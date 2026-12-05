import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { GoldFlakes } from '../../components/GoldFlakes.tsx';
import { Modal } from '../../components/Modal.tsx';
import { ErrorState } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { TopNav } from '../../components/TopNav.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api, ApiError, randomId } from '../../lib/api.ts';
import { useDebounced, useEventStream, useLoader, useNow } from '../../lib/hooks.ts';
import type { MenuItem, GuestMenu, Order } from '../../lib/types.ts';
import { activeSection } from '../../lib/scrollSpy.ts';
import { OrderTracker } from './OrderTracker.tsx';
import './guest.css';

type Cart = Record<string, number>;

function deviceSecret(): string {
  let s = localStorage.getItem('sofreh.guestSecret');
  if (!s || s.length < 32) {
    s = randomId(32);
    localStorage.setItem('sofreh.guestSecret', s);
  }
  return s;
}

export function GuestTable() {
  const { token = '' } = useParams();
  const { t, pick, money } = useI18n();
  const toast = useToast();
  const secret = useMemo(deviceSecret, []);
  const cartKey = `sofreh.cart.${token}`;

  const menu = useLoader((signal) => api<GuestMenu>(`/api/guest/${token}`, { signal }), [token]);
  const orders = useLoader((signal) => api<{ orders: Order[] }>(`/api/guest/${token}/orders`, { signal, headers: { 'x-guest-secret': secret } }), [token]);

  const [cart, setCart] = useState<Cart>(() => {
    try { return JSON.parse(sessionStorage.getItem(cartKey) ?? '{}') as Cart; } catch { return {}; }
  });
  useEffect(() => sessionStorage.setItem(cartKey, JSON.stringify(cart)), [cart, cartKey]);

  const [cartOpen, setCartOpen] = useState(false);
  const [serviceOpen, setServiceOpen] = useState(false);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const menuRef = useRef<HTMLElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const [heroInView, setHeroInView] = useState(true);

  const refresh = useDebounced(() => { void orders.reload(); void menu.reload(); });
  useEventStream(menu.data ? `/api/guest/${token}/stream` : null, refresh);

  const items = menu.data?.items ?? [];
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && byId.has(id)).map(([id, q]) => ({ item: byId.get(id)!, quantity: q }));
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const total = lines.reduce((s, l) => s + l.item.price * l.quantity, 0);

  // drop items that became unavailable while the guest was browsing
  useEffect(() => {
    const gone = Object.keys(cart).filter((id) => byId.get(id) && !byId.get(id)!.available);
    if (gone.length) {
      setCart((c) => Object.fromEntries(Object.entries(c).filter(([id]) => !gone.includes(id))));
      toast(t('guestUnavailable'), 'error');
    }
  }, [byId]); // eslint-disable-line react-hooks/exhaustive-deps

  // the category bar follows the reader through the menu
  useEffect(() => {
    if (!menu.data) return;
    const ids = menu.data.categories.map((c) => c.id);
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const sections = ids.flatMap((id) => {
          const el = document.getElementById(`cat-${id}`);
          return el ? [{ id, top: el.getBoundingClientRect().top + scrollY }] : [];
        });
        setActiveCat(activeSection(sections, scrollY + innerHeight * 0.35));
      });
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', onScroll); };
  }, [menu.data]);
  useEffect(() => {
    document.querySelector(`.g-cat[data-cat="${activeCat}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [activeCat]);

  // the floating waiter button waits until the hero (which has its own) scrolls away
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setHeroInView(!!e?.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [menu.data]);

  const add = useCallback((id: string, d = 1) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] ?? 0) + d)) })), []);

  if (menu.error) {
    if (menu.error instanceof ApiError && menu.error.status === 404) {
      return (
        <main className="surface-ox g-full">
          <TopNav />
          <div className="state-block" style={{ minHeight: '100svh', alignContent: 'center' }}>
            <h1 className="display display--rose" style={{ fontSize: 'clamp(40px, 8vw, 90px)' }}>{t('guestBadTable')}</h1>
            <p className="muted">{t('guestBadTableBody')}</p>
          </div>
        </main>
      );
    }
    return <main className="surface-ox g-full"><TopNav /><div style={{ paddingTop: 120 }}><ErrorState error={menu.error} onRetry={menu.reload} /></div></main>;
  }

  if (!menu.data) {
    return (
      <main className="surface-ox g-full" aria-busy="true">
        <TopNav />
        <div className="container" style={{ paddingTop: 140, display: 'grid', gap: 16 }}>
          <div className="skeleton" style={{ height: 22, width: 180, margin: '0 auto' }} />
          <div className="skeleton" style={{ height: 160 }} />
          <div className="skeleton" style={{ height: 260 }} />
        </div>
      </main>
    );
  }

  const { tenant, table, categories } = menu.data;
  const featured = items.filter((i) => i.featured);
  const hero = featured[0] ?? items[0];
  const signature = featured[1] ?? featured[0];
  const activeOrders = (orders.data?.orders ?? []).filter((o) => !['paid', 'cancelled'].includes(o.status) || Date.now() - new Date(o.paidAt ?? o.cancelledAt ?? 0).getTime() < 10 * 60_000);

  return (
    <div className="g-root">
      <TopNav solid title={pick(tenant, 'name')} right={<span className="topnav__chip">{t('table', { label: table.label })}</span>} />

      {/* Section 01 — the reveal: the dish fills its half of the screen */}
      <section ref={heroRef} className="g-hero">
        <div className="g-hero__media">
          {hero?.image && <img src={hero.image} alt={pick(hero, 'name')} onError={(e) => (e.currentTarget.style.display = 'none')} />}
          <GoldFlakes count={12} />
          {hero && <p className="g-hero__caption">{pick(hero, 'name')} · <span className="num">{money(hero.price)}</span></p>}
        </div>
        <div className="g-hero__content">
          <p className="eyebrow g-hero__eyebrow">{pick(tenant, 'city')} · {t('table', { label: table.label })}</p>
          <h1 className="display g-hero__title">{pick(tenant, 'tagline')}</h1>
          <div className="g-hero__actions">
            <button className="btn btn--gold btn--lg" onClick={() => menuRef.current?.scrollIntoView({ behavior: 'smooth' })}>
              {t('guestDiscover')} <span aria-hidden className="btn__arrow">›</span>
            </button>
            <button className="btn btn--ghost-light btn--lg" onClick={() => setServiceOpen(true)}>
              <BellIcon /> {t('guestCallWaiter')}
            </button>
          </div>
        </div>
      </section>

      {activeOrders.length > 0 && (
        <section id="g-tracker" className="surface-ox g-tracker-wrap">
          <div className="container">
            <OrderTracker token={token} secret={secret} orders={activeOrders} onChange={() => void orders.reload()} />
          </div>
        </section>
      )}

      {/* Section 02 — the signature: dark, photo-led */}
      {signature && (
        <section className="g-signature">
          <div className="g-signature__media">
            {signature.image && <img src={signature.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />}
          </div>
          <div className="g-signature__content">
            <GoldFlakes count={10} />
            <p className="eyebrow g-signature__eyebrow">{t('guestSignature')}</p>
            <h2 className="display g-signature__title">{pick(signature, 'name')}</h2>
            <p className="g-signature__desc">{pick(signature, 'desc')}</p>
            <div className="g-signature__buy">
              <span className="g-signature__price num">{money(signature.price)}</span>
              <span className="g-signature__prep">{t('guestPrep', { n: signature.prepMinutes })}</span>
            </div>
            <button className="btn btn--saffron btn--lg" disabled={!signature.available} onClick={() => add(signature.id)}>
              {signature.available ? <><PlusIcon /> {t('guestAddToOrder')}</> : t('guestSoldOut')}
            </button>
          </div>
        </section>
      )}

      {/* Section 03 — the menu */}
      <section ref={menuRef} className="surface-ox g-menu">
        <div className="container">
          <div className="g-menu__head">
            <p className="eyebrow">{t('guestMenuEyebrow')}</p>
            <h2 className="display g-menu__title">{t('guestMenuTitle')}</h2>
          </div>
          <nav className="g-cats" aria-label={t('guestMenuTitle')}>
            {categories.map((c) => (
              <a key={c.id} data-cat={c.id} href={`#cat-${c.id}`} className={`g-cat ${activeCat === c.id ? 'is-active' : ''}`} aria-current={activeCat === c.id ? 'true' : undefined}>
                {pick(c, 'name')} <span className="g-cat__n num">{items.filter((i) => i.categoryId === c.id).length}</span>
              </a>
            ))}
          </nav>
          {categories.map((c) => (
            <div key={c.id} id={`cat-${c.id}`} className="g-catblock">
              <h3 className="serif g-catblock__title">{pick(c, 'name')}</h3>
              <div className="g-grid">
                {items.filter((i) => i.categoryId === c.id).map((i) => (
                  <MenuCard key={i.id} item={i} qty={cart[i.id] ?? 0} onAdd={() => add(i.id)} onRemove={() => add(i.id, -1)} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="display display--gold g-tasteline">{t('landingFooter')}</p>
      </section>

      {count > 0 && (
        <div className="g-cartbar">
          <button className="g-cartbar__btn" onClick={() => setCartOpen(true)}>
            <span key={count} className="g-cartbar__count num">{count}</span>
            <span>{t('guestViewOrder')}</span>
            <span className="num">{money(total)}</span>
          </button>
        </div>
      )}

      <button className={`fab ${heroInView && count === 0 ? 'fab--away' : ''}`} tabIndex={heroInView && count === 0 ? -1 : undefined} style={count > 0 ? { bottom: 'calc(96px + env(safe-area-inset-bottom))' } : undefined} onClick={() => setServiceOpen(true)} aria-label={t('guestCallWaiter')}>
        <BellIcon /><span className="fab__label">{t('guestCallWaiter')}</span>
      </button>

      <CartSheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        token={token}
        secret={secret}
        lines={lines}
        total={total}
        onQty={add}
        onPlaced={() => { setCart({}); setCartOpen(false); void orders.reload().then(() => setTimeout(() => document.getElementById('g-tracker')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)); }}
        onUnavailable={() => void menu.reload()}
      />
      <ServiceSheet open={serviceOpen} onClose={() => setServiceOpen(false)} token={token} />
    </div>
  );
}

function MenuCard({ item, qty, onAdd, onRemove }: { item: MenuItem; qty: number; onAdd: () => void; onRemove: () => void }) {
  const { t, pick, money } = useI18n();
  return (
    <article className={`g-card ${item.available ? '' : 'is-soldout'} ${qty > 0 ? 'is-picked' : ''}`}>
      <div className="g-card__media">
        {item.image ? <img src={item.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} /> : null}
        <span className="g-card__prep">{t('guestPrep', { n: item.prepMinutes })}</span>
        {!item.available && <span className="g-card__soldout">{t('guestSoldOut')}</span>}
      </div>
      <div className="g-card__body">
        <h4 className="g-card__name">{pick(item, 'name')}</h4>
        <p className="g-card__desc">{pick(item, 'desc')}</p>
        <div className="g-card__foot">
          <div className="num g-card__price">{money(item.price)}</div>
          {qty === 0 ? (
            <button className="btn btn--gold btn--sm g-card__add" onClick={onAdd} disabled={!item.available} aria-label={`${t('guestAdd')} ${pick(item, 'name')}`}>
              <PlusIcon /> {t('guestAdd')}
            </button>
          ) : (
            <div className="stepper" role="group" aria-label={pick(item, 'name')}>
              <button onClick={onRemove} aria-label="−">−</button>
              <span className="num" aria-live="polite">{qty}</span>
              <button onClick={onAdd} disabled={!item.available} aria-label="+">+</button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function PlusIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>;
}

function BellIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 18h16M6 18a6 6 0 0 1 12 0M12 8V6m-2 0h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>;
}

function CartSheet({ open, onClose, token, secret, lines, total, onQty, onPlaced, onUnavailable }: {
  open: boolean; onClose: () => void; token: string; secret: string;
  lines: { item: MenuItem; quantity: number }[]; total: number;
  onQty: (id: string, d: number) => void; onPlaced: () => void; onUnavailable: () => void;
}) {
  const { t, pick, money, num } = useI18n();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<{ minutes: number; low: number; high: number; source: string } | null>(null);
  // one idempotency key per basket submission; reused on retry so a lost response never duplicates the order
  const idemKey = useRef<string | null>(null);
  const signature = lines.map((l) => `${l.item.id}:${l.quantity}`).join(',');

  useEffect(() => { idemKey.current = null; }, [signature, note]);
  useEffect(() => {
    if (!open || lines.length === 0) return;
    const c = new AbortController();
    const id = setTimeout(() => {
      api<typeof quote>(`/api/guest/${token}/quote`, { body: { items: lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity })) }, signal: c.signal })
        .then(setQuote, () => setQuote(null));
    }, 250);
    return () => { clearTimeout(id); c.abort(); };
  }, [open, signature, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = async () => {
    setBusy(true);
    idemKey.current ??= `o-${randomId(16)}`;
    try {
      await api(`/api/guest/${token}/orders`, {
        body: { idempotencyKey: idemKey.current, guestSecret: secret, note, items: lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity })) },
      });
      toast(t('guestPlaced'), 'success');
      setNote('');
      idemKey.current = null;
      onPlaced();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'items_unavailable') {
        toast(t('guestUnavailable'), 'error');
        onUnavailable();
      } else toast(e instanceof ApiError && e.code === 'network' ? t('errorNetwork') : t('errorGeneric'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('guestYourOrder')} variant="sheet">
      {lines.length === 0 ? <p className="muted">{t('guestEmptyCart')}</p> : (
        <>
          <ul className="g-lines">
            {lines.map((l) => (
              <li key={l.item.id} className="g-line">
                <div>
                  <div className="serif" style={{ fontSize: 18 }}>{pick(l.item, 'name')}</div>
                  <div className="muted num" style={{ fontSize: 13 }}>{money(l.item.price)}</div>
                </div>
                <div className="stepper">
                  <button onClick={() => onQty(l.item.id, -1)} aria-label="−">−</button>
                  <span className="num">{l.quantity}</span>
                  <button onClick={() => onQty(l.item.id, 1)} aria-label="+">+</button>
                </div>
              </li>
            ))}
          </ul>
          <div className="field" style={{ marginTop: 14 }}>
            <label htmlFor="g-note">{t('note')}</label>
            <textarea id="g-note" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('guestNotePh')} />
          </div>
          <div className="g-quote" aria-live="polite">
            {quote ? (
              <>
                <div className="serif g-quote__main num">
                  {quote.low !== quote.high ? t('guestEtaQuote', { low: num(Math.max(1, Math.round(quote.low))), high: num(Math.round(quote.high)) }) : t('guestEtaQuoteSingle', { n: num(Math.round(quote.minutes)) })}
                </div>
                <div className="g-quote__src">{quote.source === 'model' ? t('guestEtaModel') : t('guestEtaBaseline')} · {t('guestEtaAfterAccept')}</div>
              </>
            ) : <div className="skeleton" style={{ height: 44 }} />}
          </div>
          <div className="g-sheet-total">
            <span>{t('total')}</span>
            <span className="serif num" style={{ fontSize: 24 }}>{money(total)}</span>
          </div>
          <button className="btn btn--gold btn--lg btn--block" onClick={place} disabled={busy}>
            {busy ? <><span className="spinner" /> {t('guestPlacing')}</> : t('guestPlace')}
          </button>
        </>
      )}
    </Modal>
  );
}

function ServiceSheet({ open, onClose, token }: { open: boolean; onClose: () => void; token: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const send = async (kind: 'waiter' | 'bill') => {
    setBusy(kind);
    try {
      const r = await api<{ alreadyOpen: boolean }>(`/api/guest/${token}/service`, { body: { kind } });
      toast(r.alreadyOpen ? t('guestServiceAlready') : t('guestServiceSent'), 'success');
      onClose();
    } catch {
      toast(t('errorGeneric'), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={t('guestServiceTitle')}>
      <div style={{ display: 'grid', gap: 10 }}>
        <button className="btn btn--gold btn--lg" onClick={() => send('waiter')} disabled={!!busy}>{busy === 'waiter' ? <span className="spinner" /> : null}{t('guestCallWaiter')}</button>
        <button className="btn btn--ghost-light btn--lg" onClick={() => send('bill')} disabled={!!busy}>{busy === 'bill' ? <span className="spinner" /> : null}{t('guestAskBill')}</button>
      </div>
    </Modal>
  );
}

export function useTick() { return useNow(10_000); }
