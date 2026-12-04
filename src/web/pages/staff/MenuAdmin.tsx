import { useState } from 'react';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useLoader } from '../../lib/hooks.ts';
import type { Category, MenuItem } from '../../lib/types.ts';
import { PageHead } from './Floor.tsx';
import { useMe } from './StaffApp.tsx';

type Item = MenuItem & { version: number };

export function MenuAdmin() {
  const { t, pick } = useI18n();
  const me = useMe();
  const menu = useLoader((signal) => api<{ categories: Category[]; items: Item[] }>('/api/menu', { signal }), []);
  const canPrice = me.user.role === 'owner' || me.user.role === 'manager';

  const replace = (it: Partial<Item> & { id: string }) => menu.setData((d) => d && { ...d, items: d.items.map((x) => (x.id === it.id ? { ...x, ...it } : x)) });

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('menuEyebrow')} title={t('navMenu')} />
      {!canPrice && <p className="muted" style={{ marginTop: -8 }}>{t('menuKitchenHint')}</p>}
      {menu.error ? <ErrorState error={menu.error} onRetry={menu.reload} /> : !menu.data ? <Skeletons n={4} h={64} /> : (
        menu.data.categories.map((c) => (
          <section key={c.id} className="madmin__cat">
            <h2 className="serif madmin__title">{pick(c, 'name')}</h2>
            <div className="madmin__list">
              {menu.data!.items.filter((i) => i.categoryId === c.id).map((i) => <Row key={i.id} item={i} canPrice={canPrice} onSaved={replace} />)}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function Row({ item, canPrice, onSaved }: { item: Item; canPrice: boolean; onSaved: (i: Partial<Item> & { id: string }) => void }) {
  const { t, pick, money } = useI18n();
  const toast = useToast();
  const [price, setPrice] = useState(String(item.price));
  const [prep, setPrep] = useState(String(item.prepMinutes));
  const [busy, setBusy] = useState(false);
  const dirty = Number(price) !== item.price || Number(prep) !== item.prepMinutes;

  const save = async (patch: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await api<{ item: Item }>(`/api/menu/items/${item.id}`, { method: 'PATCH', body: { version: item.version, ...patch } });
      onSaved(r.item);
      setPrice(String(r.item.price)); setPrep(String(r.item.prepMinutes));
      toast(t('menuSaved'), 'success');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const cur = (e.details as { current: Item }).current;
        onSaved(cur);
        setPrice(String(cur.price)); setPrep(String(cur.prepMinutes));
        toast(t('menuStale'), 'error');
      } else toast(e instanceof ApiError && e.status === 400 ? e.message : t('errorGeneric'), 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className={`madmin__row ${item.available ? '' : 'is-off'}`}>
      <div className="madmin__name">
        <div className="serif" style={{ fontSize: 18 }}>{pick(item, 'name')}</div>
        <div className="muted num" style={{ fontSize: 12.5 }}>{money(item.price)} · {t('guestPrep', { n: item.prepMinutes })}</div>
      </div>
      {canPrice && (
        <form className="madmin__edit" onSubmit={(e) => { e.preventDefault(); void save({ price: Number(price), prepMinutes: Number(prep) }); }}>
          <label className="sr-only" htmlFor={`p-${item.id}`}>{t('menuPrice')}</label>
          <input id={`p-${item.id}`} className="input input--sm num" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} aria-label={t('menuPrice')} dir="ltr" />
          <label className="sr-only" htmlFor={`m-${item.id}`}>{t('menuPrep')}</label>
          <input id={`m-${item.id}`} className="input input--sm input--xs num" inputMode="numeric" value={prep} onChange={(e) => setPrep(e.target.value.replace(/\D/g, ''))} aria-label={t('menuPrep')} dir="ltr" />
          <button className="btn btn--sm btn--ghost-light" disabled={!dirty || busy}>{t('save')}</button>
        </form>
      )}
      <label className="switch">
        <input type="checkbox" checked={item.available} disabled={busy} onChange={(e) => void save({ available: e.target.checked })} />
        <span className="switch__track" aria-hidden />
        <span className="switch__label">{item.available ? t('menuAvailable') : t('menuSoldOut')}</span>
      </label>
    </div>
  );
}
