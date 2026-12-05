// Waiter takes an order at the table, or changes one before the kitchen starts.
import { useMemo, useState } from 'react';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useLoader } from '../../lib/hooks.ts';
import { createPayload, draftFromOrder, draftTotal, editPayload, setQty, type DraftLine } from '../../lib/orderDraft.ts';
import type { Category, MenuItem, Order } from '../../lib/types.ts';

export interface FloorTable { id: string; label: string; seats: number; openOrders: number }

export function OrderComposer({ editing, onDone }: { editing: Order | null; onDone: (o: Order | null) => void }) {
  const { t, pick, money, num } = useI18n();
  const toast = useToast();
  const menu = useLoader((signal) => api<{ categories: Category[]; items: MenuItem[] }>('/api/menu', { signal }), []);
  const tables = useLoader((signal) => (editing ? Promise.resolve({ tables: [] as FloorTable[] }) : api<{ tables: FloorTable[] }>('/api/floor/tables', { signal })), [editing?.id]);
  const [tableId, setTableId] = useState<string>(editing?.tableId ?? '');
  const [draft, setDraft] = useState<DraftLine[]>(() => (editing ? draftFromOrder(editing) : []));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => `s-${crypto.randomUUID()}`);
  const [cat, setCat] = useState<string | null>(null);

  const items = menu.data?.items ?? [];
  const priceOf = (id: string) => items.find((i) => i.id === id)?.price ?? 0;
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const qty = (id: string) => draft.find((l) => l.menuItemId === id)?.quantity ?? 0;
  const change = (id: string, q: number) => setDraft((d) => setQty(d, id, q, priceOf));
  const activeCat = cat ?? menu.data?.categories[0]?.id ?? null;

  const submit = async () => {
    setBusy(true);
    try {
      const r = editing
        ? await api<{ order: Order }>(`/api/orders/${editing.id}/items`, { body: editPayload(draft, editing.version) })
        : await api<{ order: Order }>('/api/orders', { body: createPayload(draft, tableId, key, note.trim()) });
      toast(editing ? t('composeSaved', { n: r.order.orderNo }) : t('composeSent', { n: r.order.orderNo }), 'success');
      onDone(r.order);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === 'stale_order') { toast(t('stale', { n: editing!.orderNo }), 'error'); onDone(null); }
      else if (e instanceof ApiError && e.code === 'order_locked') { toast(t('composeLocked'), 'error'); onDone(null); }
      else if (e instanceof ApiError && e.code === 'items_unavailable') toast(t('composeSoldOut'), 'error');
      else toast(t('errorGeneric'), 'error');
    } finally { setBusy(false); }
  };

  if (menu.error) return <ErrorState error={menu.error} onRetry={menu.reload} />;
  if (!menu.data || (!editing && !tables.data)) return <Skeletons n={3} h={48} />;

  return (
    <div className="composer">
      {!editing && (
        <div className="field">
          <label>{t('composeTable')}</label>
          <div className="composer__tables" role="radiogroup" aria-label={t('composeTable')}>
            {tables.data!.tables.map((tb) => (
              <button key={tb.id} type="button" role="radio" aria-checked={tableId === tb.id} className={`composer__table ${tableId === tb.id ? 'is-on' : ''}`} onClick={() => setTableId(tb.id)} data-testid={`pick-table-${tb.label}`}>
                <span className="num">{/^\d+$/.test(tb.label) ? num(Number(tb.label)) : tb.label}</span>
                {tb.openOrders > 0 && <small className="composer__busy num">{num(tb.openOrders)}</small>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="composer__cats" role="tablist">
        {menu.data.categories.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={activeCat === c.id} className={`composer__cat ${activeCat === c.id ? 'is-on' : ''}`} onClick={() => setCat(c.id)}>{pick(c, 'name')}</button>
        ))}
      </div>

      <ul className="composer__menu">
        {items.filter((i) => i.categoryId === activeCat).map((i) => {
          const q = qty(i.id);
          const locked = !i.available && q === 0;
          return (
            <li key={i.id} className={`composer__item ${locked ? 'is-off' : ''}`} data-testid={`compose-${i.nameEn}`}>
              <div>
                <div className="composer__name">{pick(i, 'name')}</div>
                <div className="muted num composer__price">{i.available ? money(i.price) : t('menuSoldOut')}</div>
              </div>
              <div className="composer__stepper">
                <button type="button" onClick={() => change(i.id, q - 1)} disabled={q === 0} aria-label="−">−</button>
                <span className="num">{num(q)}</span>
                <button type="button" onClick={() => change(i.id, q + 1)} disabled={!i.available || q >= 20} aria-label="+">+</button>
              </div>
            </li>
          );
        })}
      </ul>

      {draft.length > 0 && (
        <ul className="composer__basket">
          {draft.map((l) => {
            const m = byId.get(l.menuItemId);
            return (
              <li key={l.menuItemId}>
                <span className="num">{num(l.quantity)}×</span> {m ? pick(m, 'name') : '—'}
                {l.lineId && m && m.price !== l.unitPrice && <em className="composer__snap"> · {t('composeSnapshot')}</em>}
                <span className="num composer__line">{money(l.unitPrice * l.quantity)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {!editing && (
        <div className="field">
          <label htmlFor="cnote">{t('composeNote')}</label>
          <input id="cnote" className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      <footer className="composer__foot">
        <span className="serif num composer__total">{money(draftTotal(draft))}</span>
        <button className="btn btn--gold btn--lg" disabled={busy || draft.length === 0 || (!editing && !tableId)} onClick={submit} data-testid="compose-submit">
          {busy && <span className="spinner" />}{editing ? t('composeSave') : t('composeSend')}
        </button>
      </footer>
    </div>
  );
}
