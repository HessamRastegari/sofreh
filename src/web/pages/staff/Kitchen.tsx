import { EmptyState, ErrorState, Skeletons } from '../../components/States.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { useNow } from '../../lib/hooks.ts';
import { allowedTransitions } from '../../../shared/orderStateMachine.ts';
import { PageHead } from './Floor.tsx';
import { OrderCard, etaProgress } from './OrderCard.tsx';
import { useMe } from './StaffApp.tsx';
import { useLiveOrders } from './useOrders.ts';

export function Kitchen() {
  const { t } = useI18n();
  const me = useMe();
  const now = useNow(10_000);
  const { orders, stream, transition } = useLiveOrders();

  const tickets = (orders.data?.orders ?? [])
    .filter((o) => o.status === 'accepted' || o.status === 'preparing')
    // most at-risk first: furthest through (or past) their promised time
    .sort((a, b) => (etaProgress(b, now)?.ratio ?? 0) - (etaProgress(a, now)?.ratio ?? 0));
  const waiting = tickets.filter((o) => o.status === 'accepted');
  const cooking = tickets.filter((o) => o.status === 'preparing');

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('kitchenEyebrow')} title={t('kitchenTitle')} live={stream === 'live'} />
      {orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : !orders.data ? <Skeletons n={2} h={200} /> : tickets.length === 0 ? (
        <EmptyState title={t('kitchenEmpty')} />
      ) : (
        <div className="kitchen">
          {[{ label: t('kitchenToStart'), list: waiting }, { label: t('kitchenCooking'), list: cooking }].map((g) => (
            <section key={g.label}>
              <header className="board__head"><span>{g.label}</span><span className="board__count num">{g.list.length}</span></header>
              {g.list.length === 0 && <p className="kitchen__none">—</p>}
              <div className="kitchen__grid">
                {g.list.map((o) => (
                  <OrderCard key={o.id} big order={o} now={now} actions={allowedTransitions(o.status, me.user.role).filter((s) => s === 'preparing' || s === 'ready')} onAct={(to) => transition(o, to)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
