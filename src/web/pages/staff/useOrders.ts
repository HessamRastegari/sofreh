import { useCallback } from 'react';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useDebounced, useEventStream, useLoader } from '../../lib/hooks.ts';
import type { Order } from '../../lib/types.ts';

/** Live list of active orders + a transition helper with conflict handling. */
export function useLiveOrders() {
  const { t } = useI18n();
  const toast = useToast();
  const orders = useLoader((signal) => api<{ orders: Order[] }>('/api/orders?scope=active', { signal }), []);
  const service = useLoader((signal) => api<{ requests: { id: string; kind: 'waiter' | 'bill'; tableLabel: string; createdAt: string }[] }>('/api/service-requests', { signal }), []);
  const refresh = useDebounced(() => { void orders.reload(); void service.reload(); });
  const stream = useEventStream('/api/stream', refresh);

  const transition = useCallback(async (o: Order, to: string, extra: { paymentMethod?: string; reason?: string } = {}) => {
    try {
      const r = await api<{ order: Order }>(`/api/orders/${o.id}/transition`, { body: { to, version: o.version, ...extra } });
      // optimistic local merge; the realtime event will confirm
      orders.setData((d) => d && { orders: d.orders.map((x) => (x.id === o.id ? r.order : x)).filter((x) => !['paid', 'cancelled'].includes(x.status)) });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) toast(t('stale', { n: o.orderNo }), 'error');
      else if (e instanceof ApiError && e.status === 403) toast(e.message, 'error');
      else toast(t('errorGeneric'), 'error');
      void orders.reload();
      return false;
    }
  }, [orders, t, toast]);

  return { orders, service, stream, transition };
}
