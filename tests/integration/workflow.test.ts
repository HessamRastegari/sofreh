import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, availableItems, guest, login, startHarness, type Harness } from './harness.ts';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h?.close(); });

describe('primary workflow: QR order → kitchen → table → paid', () => {
  it('runs the full lifecycle with an audit trail and an ML-backed ETA', async () => {
    const token = h.seed.tenants.find((t) => t.slug === 'zarrin-grill')!.tableTokens[1]!;
    const g = guest(h.app, token, 'workflow-device-xxxxxxxxxxxxxxxxxxxxxxxxxx');
    const menu = (await g.menu()).json();
    expect(menu.tenant.nameEn).toBe('Zarrin Grill');
    expect(menu.table.label).toBe('2');
    const items = await availableItems(h, token);

    const quote = await h.app.inject({ method: 'POST', url: `/api/guest/${token}/quote`, payload: { items: [{ menuItemId: items[0]!.id, quantity: 1 }] } });
    expect(quote.json().source).toBe('model');

    const placedRes = await g.order([{ menuItemId: items[0]!.id, quantity: 2 }, { menuItemId: items[3]!.id, quantity: 1 }]);
    expect(placedRes.statusCode).toBe(201);
    let order = placedRes.json().order;
    expect(order.status).toBe('placed');
    expect(order.total).toBe(items[0]!.price * 2 + items[3]!.price);
    expect(order.eta.source).toBe('model');

    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const board = (await waiter.get('/api/orders')).json().orders;
    expect(board.some((o: { id: string }) => o.id === order.id)).toBe(true);

    const step = async (who: typeof waiter, to: string, extra: object = {}) => {
      const r = await who.post(`/api/orders/${order.id}/transition`, { to, version: order.version, ...extra });
      expect(r.statusCode, `${to}: ${r.body}`).toBe(200);
      order = r.json().order;
      expect(order.status).toBe(to);
    };
    await step(waiter, 'accepted');
    expect(order.acceptedAt).toBeTruthy();
    await step(kitchen, 'preparing');
    await step(kitchen, 'ready');
    await step(waiter, 'served');
    const noMethod = await waiter.post(`/api/orders/${order.id}/transition`, { to: 'paid', version: order.version });
    expect(noMethod.statusCode).toBe(400);
    await step(waiter, 'paid', { paymentMethod: 'card' });
    expect(order.paymentMethod).toBe('card');
    expect((await waiter.post(`/api/orders/${order.id}/transition`, { to: 'cancelled', version: order.version, reason: 'late' })).statusCode).toBe(422);

    const detail = (await waiter.get(`/api/orders/${order.id}`)).json();
    expect(detail.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(['placed', 'accepted', 'preparing', 'ready', 'served', 'paid']);
    expect(detail.events[1].actorName).toBeTruthy();
    // features captured at acceptance become the training example for the next model
    expect(detail.eta.features.quantity).toBe(3);
    expect(Object.keys(detail.eta.contributions)).toContain('openTickets');

    // the guest sees the same truth
    const mine = (await g.myOrders()).json().orders.find((o: { id: string }) => o.id === order.id);
    expect(mine.status).toBe('paid');
  });

  it('managers can retrain the ETA model and see its evaluation against the baseline', async () => {
    const manager = as(h.app, await login(h.app, 'manager@zarrin.example'));
    const res = await manager.post('/api/insights/eta/retrain');
    expect(res.statusCode).toBe(200);
    const r = res.json();
    expect(r.trained).toBe(true);
    expect(r.maeModel).toBeLessThan(r.maeBaseline);
    const insights = (await manager.get('/api/insights')).json();
    expect(insights.eta.models[0].trigger).toBe('manual');
    expect(insights.eta.models.filter((m: { active: boolean }) => m.active)).toHaveLength(1);
    expect(insights.today.orders).toBeGreaterThan(0);
  });

  it('falls back to the labelled baseline when no model is active', async () => {
    const [t] = await h.adminSql`SELECT id FROM tenants WHERE slug = 'cafe-naranj'`;
    await h.adminSql`UPDATE eta_models SET active = false WHERE tenant_id = ${t!.id}`;
    const token = h.seed.tenants.find((x) => x.slug === 'cafe-naranj')!.tableTokens[0]!;
    const items = await availableItems(h, token);
    const order = (await guest(h.app, token).order([{ menuItemId: items[0]!.id, quantity: 1 }])).json().order;
    expect(order.eta.source).toBe('baseline');
    expect(order.eta.minutes).toBe(items[0]!.prepMinutes);
  });
});
