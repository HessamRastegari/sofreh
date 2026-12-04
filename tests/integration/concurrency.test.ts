import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, availableItems, guest, key, login, startHarness, type Harness } from './harness.ts';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h?.close(); });

const token = (i = 0) => h.seed.tenants.find((t) => t.slug === 'zarrin-grill')!.tableTokens[i]!;

describe('concurrent operations', () => {
  it('two waiters accepting the same order at once: exactly one wins, the other gets a 409 with the current state', async () => {
    const items = await availableItems(h, token());
    const order = (await guest(h.app, token()).order([{ menuItemId: items[0]!.id, quantity: 1 }])).json().order;
    const w1 = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const w2 = as(h.app, await login(h.app, 'waiter2@zarrin.example'));
    const results = await Promise.all([
      w1.post(`/api/orders/${order.id}/transition`, { to: 'accepted', version: order.version }),
      w2.post(`/api/orders/${order.id}/transition`, { to: 'accepted', version: order.version }),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    const loser = results.find((r) => r.statusCode === 409)!.json();
    expect(loser.error.code).toBe('stale_order');
    expect(loser.error.details.current.status).toBe('accepted');
    const events = await h.adminSql`SELECT count(*)::int AS n FROM order_events WHERE order_id = ${order.id} AND to_status = 'accepted'`;
    expect(events[0]!.n).toBe(1);
  });

  it('a waiter cancelling while the kitchen starts cooking cannot both succeed', async () => {
    const items = await availableItems(h, token());
    const placed = (await guest(h.app, token()).order([{ menuItemId: items[1]!.id, quantity: 1 }])).json().order;
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const accepted = (await waiter.post(`/api/orders/${placed.id}/transition`, { to: 'accepted', version: placed.version })).json().order;
    const [cancel, cook] = await Promise.all([
      waiter.post(`/api/orders/${placed.id}/transition`, { to: 'cancelled', version: accepted.version, reason: 'Guest left' }),
      kitchen.post(`/api/orders/${placed.id}/transition`, { to: 'preparing', version: accepted.version }),
    ]);
    expect([cancel.statusCode, cook.statusCode].sort()).toEqual([200, 409]);
    const [row] = await h.adminSql`SELECT status, version FROM orders WHERE id = ${placed.id}`;
    expect(['cancelled', 'preparing']).toContain(row!.status);
    expect(row!.version).toBe(accepted.version + 1);
  });

  it('allocates unique, gap-free order numbers under a burst of simultaneous orders', async () => {
    const items = await availableItems(h, token());
    const responses = await Promise.all(Array.from({ length: 25 }, (_, i) =>
      guest(h.app, token(i % 10), `burst-device-${String(i).padStart(3, '0')}-xxxxxxxxxxxxxxxxxxxxxxx`).order([{ menuItemId: items[i % items.length]!.id, quantity: 1 }])));
    expect(responses.every((r) => r.statusCode === 201)).toBe(true);
    const nos = responses.map((r) => r.json().order.orderNo as number).sort((a, b) => a - b);
    expect(new Set(nos).size).toBe(25);
    expect(nos[24]! - nos[0]!).toBe(24);
  });

  it('a double-tapped "place order" (same idempotency key, concurrently) creates one order', async () => {
    const items = await availableItems(h, token(2));
    const k = key();
    const g = guest(h.app, token(2), 'double-tap-device-xxxxxxxxxxxxxxxxxxxxxxxx');
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => g.order([{ menuItemId: items[0]!.id, quantity: 1 }], k)));
    const ids = new Set([a, b, c].map((r) => r!.json().order.id));
    expect(ids.size).toBe(1);
    expect([a, b, c].filter((r) => r!.statusCode === 201)).toHaveLength(1);
    const rows = await h.adminSql`SELECT count(*)::int AS n FROM orders WHERE idempotency_key = ${k}`;
    expect(rows[0]!.n).toBe(1);
  });

  it('an item marked sold out cannot be ordered, even by a guest whose menu is stale', async () => {
    const items = await availableItems(h, token(5));
    const target = items[2]!;
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const menu = (await kitchen.get('/api/menu')).json().items.find((i: { id: string }) => i.id === target.id);
    const off = await kitchen.patch(`/api/menu/items/${target.id}`, { version: menu.version, available: false });
    expect(off.statusCode).toBe(200);
    const res = await guest(h.app, token(5)).order([{ menuItemId: target.id, quantity: 1 }]);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('items_unavailable');
    // and two managers editing the same item: the stale edit is rejected
    const stale = await kitchen.patch(`/api/menu/items/${target.id}`, { version: menu.version, available: true });
    expect(stale.statusCode).toBe(409);
    await kitchen.patch(`/api/menu/items/${target.id}`, { version: off.json().item.version, available: true });
  });

  it('"call waiter" is idempotent per table', async () => {
    const g = guest(h.app, token(7));
    const [a, b] = await Promise.all([g.callWaiter(), g.callWaiter()]);
    expect([a.json().alreadyOpen, b.json().alreadyOpen].sort()).toEqual([false, true]);
  });
});
