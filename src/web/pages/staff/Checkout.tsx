// Cashier's till: served orders waiting to pay, grouped by table, with the bill.
import { useState } from 'react';
import { Modal } from '../../components/Modal.tsx';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { useNow } from '../../lib/hooks.ts';
import type { Order } from '../../lib/types.ts';
import { BillView } from './Bill.tsx';
import { PageHead, PayButtons } from './Floor.tsx';
import { useLiveOrders } from './useOrders.ts';

export function Checkout() {
  const { t, money, num, minutesAgo } = useI18n();
  const now = useNow(15_000);
  const { orders, stream, transition } = useLiveOrders();
  const [open, setOpen] = useState<Order | null>(null);

  const list = orders.data?.orders ?? [];
  const served = list.filter((o) => o.status === 'served');
  const upcoming = list.filter((o) => ['accepted', 'preparing', 'ready'].includes(o.status));
  const tables = [...new Set(served.map((o) => o.tableLabel))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('checkoutEyebrow')} title={t('checkoutTitle')} live={stream === 'live'} />
      {orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : !orders.data ? <Skeletons n={3} /> : (
        <>
          {tables.length === 0 && <p className="board__empty">{t('checkoutEmpty')}</p>}
          <div className="till">
            {tables.map((label) => {
              const os = served.filter((o) => o.tableLabel === label);
              return (
                <section key={label} className="till__table panel" data-testid={`till-${label}`}>
                  <header className="panel__head"><h2 className="panel__title serif">{t('checkoutTable', { label })}</h2><span className="serif num till__sum">{money(os.reduce((s, o) => s + o.total, 0))}</span></header>
                  {os.map((o) => (
                    <div key={o.id} className="till__row" data-testid={`till-order-${o.orderNo}`}>
                      <span className="num">#{num(o.orderNo)}</span>
                      <span className="muted">{minutesAgo(o.servedAt ?? o.placedAt, now)}</span>
                      <span className="num">{money(o.total)}</span>
                      <button className="btn btn--sm btn--gold" onClick={() => setOpen(o)}>{t('act_bill')}</button>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
          {upcoming.length > 0 && (
            <div className="muted till__upcoming"><span>{t('checkoutUpcoming')}:</span>{upcoming.map((o) => <span key={o.id} className="till__pill num">{t('checkoutTable', { label: o.tableLabel })} #{num(o.orderNo)}</span>)}</div>
          )}
        </>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? t('billTitle', { n: open.orderNo }) : ''}>
        {open && (
          <BillView orderId={open.id}>
            <PayButtons onPick={async (m) => { const ok = await transition(open, 'paid', { paymentMethod: m }); if (ok) setOpen(null); }} />
          </BillView>
        )}
      </Modal>
    </div>
  );
}
