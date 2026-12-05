// Printable bill. Built only from the order's own lines (prices as ordered).
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { api } from '../../lib/api.ts';
import { useLoader } from '../../lib/hooks.ts';
import type { Bill } from '../../lib/types.ts';

export function BillView({ orderId, children }: { orderId: string; children?: React.ReactNode }) {
  const { t, pick, money, num, lang } = useI18n();
  const bill = useLoader((signal) => api<{ bill: Bill }>(`/api/orders/${orderId}/bill`, { signal }), [orderId]);
  if (bill.error) return <ErrorState error={bill.error} onRetry={bill.reload} />;
  if (!bill.data) return <Skeletons n={3} h={32} />;
  const b = bill.data.bill;
  const when = new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(b.placedAt));
  return (
    <div className="bill" data-testid="bill">
      <div className="bill__paper">
        <header className="bill__head">
          <div className="serif bill__rest">{pick(b.restaurant, 'name')}</div>
          <div className="muted bill__meta"><span>{t('checkoutTable', { label: b.tableLabel })}</span><span className="num">#{num(b.orderNo)}</span><span>{when}</span></div>
        </header>
        <table className="bill__table">
          <thead><tr><th>{t('billItem')}</th><th>{t('billQty')}</th><th>{t('billUnit')}</th><th>{t('billLine')}</th></tr></thead>
          <tbody>
            {b.lines.map((l, i) => (
              <tr key={i}>
                <td>{pick(l, 'name')}{l.note && <em className="muted"> — {l.note}</em>}</td>
                <td className="num">{num(l.quantity)}</td>
                <td className="num">{money(l.unitPrice)}</td>
                <td className="num">{money(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th colSpan={3}>{t('billTotal')}</th><th className="num">{money(b.total)}</th></tr></tfoot>
        </table>
        {b.status === 'paid' && b.paymentMethod && <p className="bill__paid">{t('billPaid', { m: t(b.paymentMethod === 'card' ? 'payCard' : 'payCash' as MessageKey) })}</p>}
        <p className="muted bill__fine">{t('billNoTax')}</p>
      </div>
      <div className="bill__actions">
        <button type="button" className="btn btn--ghost-light" onClick={() => window.print()}>{t('billPrint')}</button>
        {children}
      </div>
    </div>
  );
}
