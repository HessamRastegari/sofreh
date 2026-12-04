import { useState } from 'react';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api } from '../../lib/api.ts';
import { useNow } from '../../lib/hooks.ts';
import type { Order } from '../../lib/types.ts';
import type { MessageKey } from '../../i18n/messages.ts';

const STEPS = ['placed', 'accepted', 'preparing', 'ready', 'served'] as const;
const STEP_LABEL: Record<(typeof STEPS)[number], MessageKey> = {
  placed: 'guestStepPlaced', accepted: 'guestStepAccepted', preparing: 'guestStepPreparing', ready: 'guestStepReady', served: 'guestStepServed',
};

export function OrderTracker({ token, secret, orders, onChange }: { token: string; secret: string; orders: Order[]; onChange: () => void }) {
  const { t } = useI18n();
  return (
    <div className="g-tracker" aria-live="polite">
      <p className="eyebrow" style={{ margin: 0 }}>{t('guestTrackTitle')}</p>
      {orders.map((o) => <TrackedOrder key={o.id} order={o} token={token} secret={secret} onChange={onChange} />)}
    </div>
  );
}

function TrackedOrder({ order: o, token, secret, onChange }: { order: Order; token: string; secret: string; onChange: () => void }) {
  const { t, pick, num, money } = useI18n();
  const toast = useToast();
  const now = useNow(10_000);
  const [busy, setBusy] = useState(false);
  const stepIdx = o.status === 'paid' ? STEPS.length : STEPS.indexOf(o.status as (typeof STEPS)[number]);

  let etaLine: string | null = null;
  if (o.eta && o.status === 'placed') etaLine = `${t('guestEtaQuoteSingle', { n: num(Math.round(o.eta.minutes)) })} · ${t('guestEtaAfterAccept')}`;
  if (o.eta && o.acceptedAt && (o.status === 'accepted' || o.status === 'preparing')) {
    const left = Math.round((new Date(o.acceptedAt).getTime() + o.eta.minutes * 60_000 - now) / 60_000);
    etaLine = left > 0 ? t('guestReadyIn', { n: num(left) }) : t('guestAlmost');
  }

  const cancel = async () => {
    setBusy(true);
    try {
      await api(`/api/guest/${token}/orders/${o.id}/cancel`, { body: { version: o.version }, headers: { 'x-guest-secret': secret } });
      toast(t('guestCancelled'), 'success');
    } catch {
      toast(t('errorGeneric'), 'error');
    } finally {
      setBusy(false);
      onChange();
    }
  };

  return (
    <article className="g-order">
      <header className="g-order__head">
        <span className="serif" style={{ fontSize: 20 }}>{t('orderNo', { n: o.orderNo })}</span>
        <span className={`chip chip--${o.status}`}>{t(`status_${o.status}` as MessageKey)}</span>
      </header>
      {o.status !== 'cancelled' && (
        <ol className="g-steps" aria-label={t(`status_${o.status}` as MessageKey)}>
          {STEPS.map((s, i) => (
            <li key={s} className={i < stepIdx ? 'is-done' : i === stepIdx ? 'is-now' : ''}><span>{t(STEP_LABEL[s])}</span></li>
          ))}
        </ol>
      )}
      {etaLine && <p className="g-order__eta">{etaLine}</p>}
      <p className="g-order__items muted">{o.items.map((i) => `${num(i.quantity)}× ${pick(i, 'name')}`).join(' · ')} — <span className="num">{money(o.total)}</span></p>
      {o.status === 'placed' && (
        <button className="btn btn--sm btn--danger" onClick={cancel} disabled={busy}>{busy ? <span className="spinner" /> : null}{t('guestCancelOrder')}</button>
      )}
    </article>
  );
}
