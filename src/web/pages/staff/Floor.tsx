import { useState } from 'react';
import { Modal } from '../../components/Modal.tsx';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { api } from '../../lib/api.ts';
import { useNow } from '../../lib/hooks.ts';
import type { Order } from '../../lib/types.ts';
import { allowedTransitions, canEditOrder, canPlaceStaffOrder, type OrderStatus } from '../../../shared/orderStateMachine.ts';
import { BillView } from './Bill.tsx';
import { OrderComposer } from './OrderComposer.tsx';
import { useMe } from './StaffApp.tsx';
import { OrderCard } from './OrderCard.tsx';
import { useLiveOrders } from './useOrders.ts';

const COLUMNS: { key: MessageKey; statuses: OrderStatus[] }[] = [
  { key: 'colNew', statuses: ['placed'] },
  { key: 'colKitchen', statuses: ['accepted', 'preparing'] },
  { key: 'colReady', statuses: ['ready'] },
  { key: 'colTable', statuses: ['served'] },
];

export function Floor() {
  const { t, minutesAgo } = useI18n();
  const toast = useToast();
  const me = useMe();
  const now = useNow(15_000);
  const { orders, service, stream, transition } = useLiveOrders();
  const [paying, setPaying] = useState<Order | null>(null);
  const [cancelling, setCancelling] = useState<Order | null>(null);
  const [composing, setComposing] = useState<{ editing: Order | null } | null>(null);
  const role = me.user.role;

  const act = (o: Order, to: OrderStatus) => {
    if (to === 'paid') return setPaying(o);
    if (to === 'cancelled') return setCancelling(o);
    void transition(o, to);
  };

  const resolve = async (id: string) => {
    try {
      await api(`/api/service-requests/${id}/resolve`, { method: 'POST' });
      void service.reload();
    } catch { toast(t('errorGeneric'), 'error'); }
  };

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('floorEyebrow')} title={t('floorTitle')} live={stream === 'live'}
        right={canPlaceStaffOrder(role) ? <button className="btn btn--gold" onClick={() => setComposing({ editing: null })} data-testid="new-order">+ {t('composeNew')}</button> : undefined} />

      {service.data && service.data.requests.length > 0 && (
        <div className="svc-strip" role="region" aria-live="polite">
          {service.data.requests.map((r) => (
            <div key={r.id} className={`svc svc--${r.kind}`}>
              <span className="svc__bell" aria-hidden>●</span>
              <span>{t(r.kind === 'bill' ? 'serviceBill' : 'serviceWaiter', { label: r.tableLabel })}</span>
              <span className="muted" style={{ fontSize: 12 }}>{minutesAgo(r.createdAt, now)}</span>
              <button className="btn btn--sm btn--gold" onClick={() => resolve(r.id)}>{t('serviceDone')}</button>
            </div>
          ))}
        </div>
      )}

      {orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : !orders.data ? <Skeletons n={3} /> : (
        <div className="board">
          {COLUMNS.map((c) => {
            const list = orders.data!.orders.filter((o) => c.statuses.includes(o.status)).sort((a, b) => a.placedAt.localeCompare(b.placedAt));
            return (
              <section key={c.key} className="board__col" aria-label={t(c.key)}>
                <header className="board__head"><span>{t(c.key)}</span><span className="board__count num">{list.length}</span></header>
                {list.length === 0 ? <p className="board__empty">{t('colEmpty')}</p> : list.map((o) => (
                  <OrderCard key={o.id} order={o} now={now} actions={allowedTransitions(o.status, role).filter((s) => s !== 'preparing' && s !== 'ready')} onAct={(to) => act(o, to)}
                    extra={canEditOrder(o.status, role) ? <button className="btn btn--sm btn--ghost-light" onClick={() => setComposing({ editing: o })}>{t('act_edit')}</button> : undefined} />
                ))}
              </section>
            );
          })}
        </div>
      )}

      <Modal open={!!paying} onClose={() => setPaying(null)} title={paying ? t('payTitle', { n: paying.orderNo }) : ''}>
        {paying && <BillView orderId={paying.id}><PayButtons onPick={async (m) => { const ok = await transition(paying, 'paid', { paymentMethod: m }); if (ok) setPaying(null); }} /></BillView>}
      </Modal>
      <Modal open={!!composing} onClose={() => setComposing(null)} variant="sheet"
        title={composing?.editing ? t('composeTitleEdit', { n: composing.editing.orderNo }) : t('composeTitleNew')}>
        {composing && <OrderComposer key={composing.editing?.id ?? 'new'} editing={composing.editing} onDone={() => { setComposing(null); void orders.reload(); }} />}
      </Modal>
      <Modal open={!!cancelling} onClose={() => setCancelling(null)} title={cancelling ? t('cancelTitle', { n: cancelling.orderNo }) : ''}>
        {cancelling && <CancelForm onDone={async (reason) => { const ok = await transition(cancelling, 'cancelled', { reason }); if (ok) setCancelling(null); }} />}
      </Modal>
    </div>
  );
}

export function PageHead({ eyebrow, title, live, right }: { eyebrow: string; title: string; live?: boolean; right?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="page-head">
      <div>
        <p className="eyebrow" style={{ margin: 0 }}>{eyebrow}</p>
        <h1 className="display page-head__title">{title}</h1>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        {right}
        {live !== undefined && <span className={`live-dot ${live ? 'is-live' : ''}`}>{live ? t('live') : t('reconnecting')}</span>}
      </div>
    </div>
  );
}

export function PayButtons({ onPick }: { onPick: (m: 'cash' | 'card') => Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const go = async (m: 'cash' | 'card') => { setBusy(true); try { await onPick(m); } finally { setBusy(false); } };
  return (
    <>
      <button className="btn btn--gold btn--lg" disabled={busy} onClick={() => go('card')} data-testid="pay-card">{t('payCard')}</button>
      <button className="btn btn--ghost-light btn--lg" disabled={busy} onClick={() => go('cash')} data-testid="pay-cash">{t('payCash')}</button>
    </>
  );
}

function CancelForm({ onDone }: { onDone: (reason: string) => Promise<void> }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form style={{ display: 'grid', gap: 14 }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onDone(reason.trim()); setBusy(false); }}>
      <div className="field">
        <label htmlFor="reason">{t('cancelReason')}</label>
        <input id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('cancelReasonPh')} maxLength={200} autoFocus />
      </div>
      <button className="btn btn--danger btn--lg" disabled={busy || reason.trim().length < 2}>{t('act_cancelled')}</button>
    </form>
  );
}
