import { useState } from 'react';
import { useI18n } from '../../i18n/i18n.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import type { Order } from '../../lib/types.ts';
import type { OrderStatus } from '../../../shared/orderStateMachine.ts';

/** Minutes since the kitchen accepted, against the model's promise. */
export function etaProgress(o: Order, now: number) {
  if (!o.eta || !o.acceptedAt) return null;
  const elapsed = (now - new Date(o.acceptedAt).getTime()) / 60_000;
  return { elapsed, eta: o.eta.minutes, high: o.eta.high, ratio: Math.min(1.25, elapsed / Math.max(1, o.eta.minutes)), late: elapsed > o.eta.high + 0.5 };
}

export function OrderCard({ order: o, now, actions, onAct, big = false }: { order: Order; now: number; actions: OrderStatus[]; onAct: (to: OrderStatus) => void; big?: boolean }) {
  const { t, pick, money, num, minutesAgo } = useI18n();
  const [pending, setPending] = useState<OrderStatus | null>(null);
  const p = etaProgress(o, now);
  const showEta = p && (o.status === 'accepted' || o.status === 'preparing');

  const click = async (to: OrderStatus) => {
    setPending(to);
    try { await onAct(to); } finally { setPending(null); }
  };

  return (
    <article className={`ocard ${big ? 'ocard--big' : ''} ${showEta && p!.late ? 'is-late' : ''}`} data-testid={`order-${o.orderNo}`}>
      <header className="ocard__head">
        <div>
          <div className="ocard__no serif num">#{num(o.orderNo)}</div>
          <div className="ocard__table">{t('table', { label: o.tableLabel })}</div>
        </div>
        <div style={{ textAlign: 'end' }}>
          <span className={`chip chip--${o.status}`}>{t(`status_${o.status}` as MessageKey)}</span>
          <div className="ocard__age">{minutesAgo(o.placedAt, now)}</div>
        </div>
      </header>
      <ul className="ocard__items">
        {o.items.map((i) => (
          <li key={i.id}><span className="ocard__qty num">{num(i.quantity)}×</span> {pick(i, 'name')}{i.note && <em className="ocard__note"> — {i.note}</em>}</li>
        ))}
      </ul>
      {o.note && <p className="ocard__guestnote">“{o.note}”</p>}
      {showEta && (
        <div className="ocard__eta" title={o.eta!.source === 'model' ? t('guestEtaModel') : t('guestEtaBaseline')}>
          <div className="ocard__bar"><span style={{ width: `${Math.min(100, p!.ratio * 100)}%` }} /></div>
          <div className="ocard__etatext num">
            {t('kitchenElapsed', { n: num(Math.floor(p!.elapsed)), eta: num(Math.round(p!.eta)) })}
            {p!.late && <strong className="ocard__late"> · {t('overdue')}</strong>}
            {o.eta!.source === 'model' && <span className="ocard__ml" aria-label="ML">ML</span>}
          </div>
        </div>
      )}
      <footer className="ocard__foot">
        <span className="num ocard__total">{money(o.total)}</span>
        <div className="ocard__actions">
          {actions.map((to) => (
            <button key={to} className={`btn btn--sm ${to === 'cancelled' ? 'btn--danger' : 'btn--gold'}`} disabled={!!pending} onClick={() => click(to)}>
              {pending === to ? <span className="spinner" /> : null}{t(`act_${to}` as MessageKey)}
            </button>
          ))}
        </div>
      </footer>
    </article>
  );
}
