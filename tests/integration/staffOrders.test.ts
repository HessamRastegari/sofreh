// Waiter-entered orders, editing an order before the kitchen starts, and the
// cashier's checkout (bill + payment).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, availableItems, guest, key, login, startHarness, type Harness } from './harness.ts';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h?.close(); });

type Item = { id: string; price: number; prepMinutes: number };
type Line = { id: string; menuItemId: string; unitPrice: number; quantity: number };

const zarrin = () => h.seed.tenants.find((t) => t.slug === 'zarrin-grill')!;
const naranj = () => h.seed.tenants.find((t) => t.slug === 'cafe-naranj')!;

async function floorTables(who: ReturnType<typeof as>) {
  const r = await who.get('/api/floor/tables');
  expect(r.statusCode, r.body).toBe(200);
  return r.json().tables as { id: string; label: string; seats: number; openOrders: number }[];
}

describe('waiter enters an order for a table', () => {
  it('lists the tables for floor staff only', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const tables = await floorTables(waiter);
    expect(tables.length).toBe(12);
    expect(tables[0]).toMatchObject({ label: expect.any(String), seats: expect.any(Number), openOrders: expect.any(Number) });
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    expect((await kitchen.get('/api/floor/tables')).statusCode).toBe(403);
  });

  it('creates an order that goes straight to the kitchen, priced by the server, with an audit trail', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const table = (await floorTables(waiter)).find((t) => t.label === '5')!;
    const items = (await availableItems(h, zarrin().tableTokens[0]!)) as Item[];
    const res = await waiter.post('/api/orders', {
      tableId: table.id, idempotencyKey: key(), note: 'birthday',
      items: [{ menuItemId: items[0]!.id, quantity: 2 }, { menuItemId: items[1]!.id, quantity: 1, note: 'no onion' }],
    });
    expect(res.statusCode, res.body).toBe(201);
    const order = res.json().order;
    // the waiter is the human who confirms: no separate accept step
    expect(order.status).toBe('accepted');
    expect(order.source).toBe('staff');
    expect(order.tableLabel).toBe('5');
    expect(order.total).toBe(items[0]!.price * 2 + items[1]!.price);
    expect(order.eta).toBeTruthy();

    const detail = (await waiter.get(`/api/orders/${order.id}`)).json();
    expect(detail.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(['placed', 'accepted']);
    expect(detail.events[0].actorName).toBeTruthy();
    expect(detail.eta.features.quantity).toBe(3);

    // the kitchen sees it immediately
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const board = (await kitchen.get('/api/orders')).json().orders;
    expect(board.some((o: { id: string }) => o.id === order.id)).toBe(true);
  });

  it('is idempotent per staff member, and never reveals another user’s order', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const waiter2 = as(h.app, await login(h.app, 'waiter2@zarrin.example'));
    const table = (await floorTables(waiter))[0]!;
    const items = (await availableItems(h, zarrin().tableTokens[0]!)) as Item[];
    const body = { tableId: table.id, idempotencyKey: key(), items: [{ menuItemId: items[0]!.id, quantity: 1 }] };
    const [a, b] = await Promise.all([waiter.post('/api/orders', body), waiter.post('/api/orders', body)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(a.json().order.id).toBe(b.json().order.id);
    expect((await waiter2.post('/api/orders', body)).statusCode).toBe(409);
  });

  it('rejects kitchen and cashier roles, other restaurants’ tables and items, and sold-out items', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const table = (await floorTables(waiter))[0]!;
    const items = (await availableItems(h, zarrin().tableTokens[0]!)) as Item[];
    const line = [{ menuItemId: items[0]!.id, quantity: 1 }];

    for (const email of ['kitchen@zarrin.example', 'cashier@zarrin.example']) {
      const who = as(h.app, await login(h.app, email));
      expect((await who.post('/api/orders', { tableId: table.id, idempotencyKey: key(), items: line })).statusCode).toBe(403);
    }

    const naranjWaiter = as(h.app, await login(h.app, 'waiter@naranj.example'));
    expect((await naranjWaiter.post('/api/orders', { tableId: table.id, idempotencyKey: key(), items: [{ menuItemId: ((await availableItems(h, naranj().tableTokens[0]!)) as Item[])[0]!.id, quantity: 1 }] })).statusCode).toBe(404);
    const naranjTable = (await floorTables(naranjWaiter))[0]!;
    expect((await naranjWaiter.post('/api/orders', { tableId: naranjTable.id, idempotencyKey: key(), items: line })).statusCode).toBe(422);

    await h.adminSql`UPDATE menu_items SET available = false WHERE id = ${items[2]!.id}`;
    const sold = await waiter.post('/api/orders', { tableId: table.id, idempotencyKey: key(), items: [{ menuItemId: items[2]!.id, quantity: 1 }] });
    expect(sold.statusCode).toBe(409);
    await h.adminSql`UPDATE menu_items SET available = true WHERE id = ${items[2]!.id}`;
  });
});

describe('editing an order before the kitchen starts', () => {
  async function freshGuestOrder(tableIdx: number) {
    const token = zarrin().tableTokens[tableIdx]!;
    const items = (await availableItems(h, token)) as Item[];
    const order = (await guest(h.app, token).order([{ menuItemId: items[0]!.id, quantity: 1 }, { menuItemId: items[1]!.id, quantity: 2 }])).json().order;
    return { order, items };
  }

  it('adds and removes lines, recomputes the total and keeps the original price of kept lines', async () => {
    const { order, items } = await freshGuestOrder(3);
    const manager = as(h.app, await login(h.app, 'manager@zarrin.example'));
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kept = order.items.find((l: Line) => l.menuItemId === items[0]!.id) as Line;

    // the menu price changes after the guest ordered
    const menu = (await manager.get('/api/menu')).json().items as { id: string; version: number; price: number }[];
    const m0 = menu.find((m) => m.id === items[0]!.id)!;
    expect((await manager.patch(`/api/menu/items/${m0.id}`, { version: m0.version, price: m0.price + 50_000 })).statusCode).toBe(200);

    const res = await waiter.post(`/api/orders/${order.id}/items`, {
      version: order.version,
      lines: [
        { id: kept.id, menuItemId: kept.menuItemId, quantity: 3 },            // kept, quantity changed
        { menuItemId: items[4]!.id, quantity: 1, note: 'extra sauce' },       // added
      ],                                                                        // items[1] removed
    });
    expect(res.statusCode, res.body).toBe(200);
    const edited = res.json().order;
    expect(edited.version).toBe(order.version + 1);
    const keptAfter = edited.items.find((l: Line) => l.id === kept.id) as Line;
    expect(keptAfter.quantity).toBe(3);
    expect(keptAfter.unitPrice).toBe(kept.unitPrice);        // price snapshot survives the menu change
    expect(edited.items.some((l: Line) => l.menuItemId === items[1]!.id)).toBe(false);
    const added = edited.items.find((l: Line) => l.menuItemId === items[4]!.id) as Line;
    expect(added.unitPrice).toBe(items[4]!.price);
    expect(edited.total).toBe(kept.unitPrice * 3 + items[4]!.price);

    const detail = (await waiter.get(`/api/orders/${order.id}`)).json();
    const last = detail.events.at(-1);
    expect(last.toStatus).toBe('placed');
    expect(last.detail).toMatch(/^edited/);

    await manager.patch(`/api/menu/items/${m0.id}`, { version: m0.version + 1, price: m0.price });
  });

  it('two waiters editing the same order: one wins, the other gets 409 with the latest order, nothing is lost silently', async () => {
    const { order, items } = await freshGuestOrder(4);
    const w1 = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const w2 = as(h.app, await login(h.app, 'waiter2@zarrin.example'));
    const base = order.items.map((l: Line) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));
    const addSalad = { version: order.version, lines: [...base, { menuItemId: items[5]!.id, quantity: 1 }] };
    const dropDrink = { version: order.version, lines: base.filter((l: { menuItemId: string }) => l.menuItemId !== items[1]!.id) };

    const [a, b] = await Promise.all([w1.post(`/api/orders/${order.id}/items`, addSalad), w2.post(`/api/orders/${order.id}/items`, dropDrink)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const loser = a.statusCode === 409 ? a : b;
    expect(loser.json().error.code).toBe('stale_order');
    expect(loser.json().error.details.current.version).toBe(order.version + 1);

    // the loser retries on top of the latest version: both changes end up in the order
    const latest = loser.json().error.details.current;
    const latestLines = latest.items.map((l: Line) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));
    const retry = a.statusCode === 409
      ? { version: latest.version, lines: [...latestLines, { menuItemId: items[5]!.id, quantity: 1 }] }
      : { version: latest.version, lines: latestLines.filter((l: { menuItemId: string }) => l.menuItemId !== items[1]!.id) };
    const r = await (a.statusCode === 409 ? w1 : w2).post(`/api/orders/${order.id}/items`, retry);
    expect(r.statusCode, r.body).toBe(200);
    const ids = r.json().order.items.map((l: Line) => l.menuItemId);
    expect(ids).toContain(items[5]!.id);
    expect(ids).not.toContain(items[1]!.id);
  });

  it('refuses edits once cooking starts, by the wrong role, to an empty order, or with a sold-out item', async () => {
    const { order, items } = await freshGuestOrder(5);
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const lines = order.items.map((l: Line) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));

    expect((await kitchen.post(`/api/orders/${order.id}/items`, { version: order.version, lines })).statusCode).toBe(403);
    expect((await waiter.post(`/api/orders/${order.id}/items`, { version: order.version, lines: [] })).statusCode).toBe(400);

    await h.adminSql`UPDATE menu_items SET available = false WHERE id = ${items[6]!.id}`;
    const sold = await waiter.post(`/api/orders/${order.id}/items`, { version: order.version, lines: [...lines, { menuItemId: items[6]!.id, quantity: 1 }] });
    expect(sold.statusCode).toBe(409);
    expect(sold.json().error.code).toBe('items_unavailable');
    await h.adminSql`UPDATE menu_items SET available = true WHERE id = ${items[6]!.id}`;

    // a line id from another order is rejected
    const other = await freshGuestOrder(6);
    const foreign = await waiter.post(`/api/orders/${order.id}/items`, { version: order.version, lines: [{ id: other.order.items[0].id, menuItemId: other.order.items[0].menuItemId, quantity: 1 }] });
    expect(foreign.statusCode).toBe(422);

    let o = (await waiter.post(`/api/orders/${order.id}/transition`, { to: 'accepted', version: order.version })).json().order;
    o = (await kitchen.post(`/api/orders/${order.id}/transition`, { to: 'preparing', version: o.version })).json().order;
    const late = await waiter.post(`/api/orders/${order.id}/items`, { version: o.version, lines });
    expect(late.statusCode).toBe(422);
    expect(late.json().error.code).toBe('order_locked');
  });

  it('re-estimates the ETA when an accepted order changes', async () => {
    const { order, items } = await freshGuestOrder(7);
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const o = (await waiter.post(`/api/orders/${order.id}/transition`, { to: 'accepted', version: order.version })).json().order;
    const lines = o.items.map((l: Line) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));
    const r = await waiter.post(`/api/orders/${order.id}/items`, { version: o.version, lines: [...lines, { menuItemId: items[0]!.id, quantity: 6 }] });
    expect(r.statusCode, r.body).toBe(200);
    const detail = (await waiter.get(`/api/orders/${order.id}`)).json();
    expect(detail.eta.features.quantity).toBe(1 + 2 + 6);
  });
});

describe('cashier checkout', () => {
  it('sees served orders, prints a bill from the order’s own prices, and records payment', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const cashier = as(h.app, await login(h.app, 'cashier@zarrin.example'));
    const table = (await floorTables(waiter)).find((t) => t.label === '9')!;
    const items = (await availableItems(h, zarrin().tableTokens[0]!)) as Item[];
    let o = (await waiter.post('/api/orders', { tableId: table.id, idempotencyKey: key(), items: [{ menuItemId: items[0]!.id, quantity: 2 }] })).json().order;

    // the cashier cannot run the floor or the kitchen
    expect((await cashier.post(`/api/orders/${o.id}/transition`, { to: 'preparing', version: o.version })).statusCode).toBe(403);
    expect((await cashier.get('/api/floor/tables')).statusCode).toBe(403);

    o = (await kitchen.post(`/api/orders/${o.id}/transition`, { to: 'preparing', version: o.version })).json().order;
    o = (await kitchen.post(`/api/orders/${o.id}/transition`, { to: 'ready', version: o.version })).json().order;
    o = (await waiter.post(`/api/orders/${o.id}/transition`, { to: 'served', version: o.version })).json().order;

    const bill = await cashier.get(`/api/orders/${o.id}/bill`);
    expect(bill.statusCode, bill.body).toBe(200);
    const b = bill.json().bill;
    expect(b).toMatchObject({ orderNo: o.orderNo, tableLabel: '9', total: items[0]!.price * 2, status: 'served' });
    expect(b.restaurant.nameEn).toBe('Zarrin Grill');
    expect(b.lines[0]).toMatchObject({ quantity: 2, unitPrice: items[0]!.price, lineTotal: items[0]!.price * 2 });
    expect(b.lines.reduce((s: number, l: { lineTotal: number }) => s + l.lineTotal, 0)).toBe(b.total);

    const paid = await cashier.post(`/api/orders/${o.id}/transition`, { to: 'paid', version: o.version, paymentMethod: 'cash' });
    expect(paid.statusCode, paid.body).toBe(200);
    const detail = (await waiter.get(`/api/orders/${o.id}`)).json();
    expect(detail.events.at(-1).actorName).toBeTruthy();
    expect((await cashier.get(`/api/orders/${o.id}/bill`)).json().bill).toMatchObject({ status: 'paid', paymentMethod: 'cash' });
  });

  it('cannot read another restaurant’s bill', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const table = (await floorTables(waiter))[0]!;
    const items = (await availableItems(h, zarrin().tableTokens[0]!)) as Item[];
    const o = (await waiter.post('/api/orders', { tableId: table.id, idempotencyKey: key(), items: [{ menuItemId: items[0]!.id, quantity: 1 }] })).json().order;
    const naranjCashier = as(h.app, await login(h.app, 'cashier@naranj.example'));
    expect((await naranjCashier.get(`/api/orders/${o.id}/bill`)).statusCode).toBe(404);
  });
});
