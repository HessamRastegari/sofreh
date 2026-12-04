import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, availableItems, guest, login, ORIGIN, startHarness, type Harness } from './harness.ts';
import { withTenant } from '../../src/server/db/client.ts';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h?.close(); });

const zarrin = () => h.seed.tenants.find((t) => t.slug === 'zarrin-grill')!;
const naranj = () => h.seed.tenants.find((t) => t.slug === 'cafe-naranj')!;

describe('authentication', () => {
  it('rejects wrong passwords and unknown emails with the same error', async () => {
    const wrong = await h.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'owner@zarrin.example', password: 'nope' } });
    const unknown = await h.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ghost@zarrin.example', password: 'nope' } });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe(unknown.json().error.code);
  });

  it('issues an httpOnly SameSite session cookie and resolves the user', async () => {
    const res = await h.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'Waiter@Zarrin.Example', password: 'test-pass-123' } });
    const c = res.cookies.find((x) => x.name === 'sofreh_session')!;
    expect(c.httpOnly).toBe(true);
    expect(c.sameSite).toBe('Lax');
    const me = await as(h.app, `sofreh_session=${c.value}`).get('/api/auth/me');
    expect(me.json().user.role).toBe('waiter');
    expect(me.json().tenant.slug).toBe('zarrin-grill');
  });

  it('requires a session for staff endpoints', async () => {
    for (const url of ['/api/orders', '/api/menu', '/api/insights', '/api/service-requests', '/api/auth/me']) {
      expect((await h.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
    }
  });

  it('logout revokes the session server-side', async () => {
    const cookie = await login(h.app, 'manager@zarrin.example');
    expect((await as(h.app, cookie).post('/api/auth/logout')).statusCode).toBe(200);
    expect((await as(h.app, cookie).get('/api/orders')).statusCode).toBe(401);
  });

  it('rejects cookie-authenticated writes from a foreign origin (CSRF)', async () => {
    const cookie = await login(h.app, 'waiter@zarrin.example');
    const res = await h.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie, origin: 'https://evil.example' } });
    expect(res.statusCode).toBe(403);
  });

  it('does not store plaintext passwords or session tokens', async () => {
    const [u] = await h.adminSql`SELECT password_hash FROM users WHERE email = 'owner@zarrin.example'`;
    expect(u!.passwordHash).toMatch(/^scrypt\$/);
    const cookie = await login(h.app, 'owner@zarrin.example');
    const token = cookie.split('=')[1]!;
    const rows = await h.adminSql`SELECT 1 FROM sessions WHERE token_hash = ${token}`;
    expect(rows.length).toBe(0);
  });
});

describe('role-based access control (server-side)', () => {
  it('kitchen cannot accept orders; waiters cannot start cooking', async () => {
    const items = await availableItems(h, zarrin().tableTokens[0]!);
    const placed = (await guest(h.app, zarrin().tableTokens[0]!).order([{ menuItemId: items[0]!.id, quantity: 1 }])).json().order;
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    expect((await kitchen.post(`/api/orders/${placed.id}/transition`, { to: 'accepted', version: placed.version })).statusCode).toBe(403);
    const accepted = (await waiter.post(`/api/orders/${placed.id}/transition`, { to: 'accepted', version: placed.version })).json().order;
    expect((await waiter.post(`/api/orders/${placed.id}/transition`, { to: 'preparing', version: accepted.version })).statusCode).toBe(403);
    expect((await kitchen.post(`/api/orders/${placed.id}/transition`, { to: 'preparing', version: accepted.version })).statusCode).toBe(200);
  });

  it('only owners and managers see insights and tables', async () => {
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const manager = as(h.app, await login(h.app, 'manager@zarrin.example'));
    expect((await waiter.get('/api/insights')).statusCode).toBe(403);
    expect((await kitchen.get('/api/tables')).statusCode).toBe(403);
    expect((await waiter.post('/api/insights/eta/retrain')).statusCode).toBe(403);
    expect((await manager.get('/api/insights')).statusCode).toBe(200);
    expect((await manager.get('/api/tables')).statusCode).toBe(200);
  });

  it('kitchen may mark an item sold out but not change its price; waiters may do neither', async () => {
    const kitchen = as(h.app, await login(h.app, 'kitchen@zarrin.example'));
    const waiter = as(h.app, await login(h.app, 'waiter@zarrin.example'));
    const item = (await kitchen.get('/api/menu')).json().items[5];
    expect((await kitchen.patch(`/api/menu/items/${item.id}`, { version: item.version, price: 1 })).statusCode).toBe(400); // fails validation first
    expect((await kitchen.patch(`/api/menu/items/${item.id}`, { version: item.version, price: 999_000 })).statusCode).toBe(403);
    expect((await waiter.patch(`/api/menu/items/${item.id}`, { version: item.version, available: false })).statusCode).toBe(403);
    const ok = await kitchen.patch(`/api/menu/items/${item.id}`, { version: item.version, available: false });
    expect(ok.statusCode).toBe(200);
    await kitchen.patch(`/api/menu/items/${item.id}`, { version: ok.json().item.version, available: true });
  });
});

describe('tenant isolation', () => {
  it("a restaurant's staff cannot read or change another restaurant's orders", async () => {
    const zOrders = (await as(h.app, await login(h.app, 'owner@zarrin.example')).get('/api/orders?scope=today')).json().orders;
    const target = zOrders.find((o: { status: string }) => o.status === 'placed') ?? zOrders[0];
    const naranjOwner = as(h.app, await login(h.app, 'owner@naranj.example'));
    expect((await naranjOwner.get(`/api/orders/${target.id}`)).statusCode).toBe(404);
    expect((await naranjOwner.post(`/api/orders/${target.id}/transition`, { to: 'cancelled', version: target.version, reason: 'attack' })).statusCode).toBe(404);
    const nOrders = (await naranjOwner.get('/api/orders?scope=today')).json().orders;
    expect(nOrders.some((o: { id: string }) => zOrders.some((z: { id: string }) => z.id === o.id))).toBe(false);
  });

  it("cannot change another restaurant's menu or read its QR codes", async () => {
    const zItem = (await as(h.app, await login(h.app, 'owner@zarrin.example')).get('/api/menu')).json().items[0];
    const zTable = (await as(h.app, await login(h.app, 'owner@zarrin.example')).get('/api/tables')).json().tables[0];
    const naranjOwner = as(h.app, await login(h.app, 'owner@naranj.example'));
    expect((await naranjOwner.patch(`/api/menu/items/${zItem.id}`, { version: zItem.version, price: 5000 })).statusCode).toBe(404);
    expect((await naranjOwner.get(`/api/tables/${zTable.id}/qr.svg`)).statusCode).toBe(404);
    expect((await naranjOwner.post(`/api/tables/${zTable.id}/rotate-qr`)).statusCode).toBe(404);
  });

  it("a guest at one restaurant cannot order another restaurant's dishes", async () => {
    const naranjItem = (await availableItems(h, naranj().tableTokens[0]!))[0]!;
    const res = await guest(h.app, zarrin().tableTokens[0]!).order([{ menuItemId: naranjItem.id, quantity: 1 }]);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('unknown_items');
  });

  it('the database itself enforces isolation for the application role (RLS)', async () => {
    // no tenant bound → nothing visible
    const [none] = await h.sql`SELECT count(*)::int AS n FROM orders`;
    expect(none!.n).toBe(0);
    const [{ id: zarrinId }] = (await h.adminSql`SELECT id FROM tenants WHERE slug = 'zarrin-grill'`) as unknown as [{ id: string }];
    const [{ id: naranjId }] = (await h.adminSql`SELECT id FROM tenants WHERE slug = 'cafe-naranj'`) as unknown as [{ id: string }];
    // bound to Zarrin: even an explicit filter on Naranj returns nothing
    const leaked = await withTenant(h.sql, zarrinId, (tx) => tx`SELECT count(*)::int AS n FROM orders WHERE tenant_id = ${naranjId}`);
    expect(leaked[0]!.n).toBe(0);
    // ...and writing a row for another tenant is refused by the WITH CHECK policy
    await expect(withTenant(h.sql, zarrinId, (tx) => tx`UPDATE menu_items SET tenant_id = ${naranjId} WHERE true`)).rejects.toThrow(/row-level security/);
    await expect(withTenant(h.sql, zarrinId, (tx) => tx`INSERT INTO menu_categories (tenant_id, name_fa, name_en) VALUES (${naranjId}, 'x', 'x')`)).rejects.toThrow(/row-level security/);
  });

  it('the tenant binding does not leak across pooled connections', async () => {
    const [{ id: zarrinId }] = (await h.adminSql`SELECT id FROM tenants WHERE slug = 'zarrin-grill'`) as unknown as [{ id: string }];
    await withTenant(h.sql, zarrinId, (tx) => tx`SELECT 1`);
    const after = await Promise.all(Array.from({ length: 12 }, () => h.sql`SELECT current_setting('app.tenant_id', true) AS t, (SELECT count(*)::int FROM orders) AS n`));
    for (const r of after) expect(r[0]!.n).toBe(0);
  });
});

describe('guest privacy and abuse protection', () => {
  it('an unknown or rotated QR token does not resolve', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/api/guest/not-a-real-token-xxxxxxxx' })).statusCode).toBe(404);
    const owner = as(h.app, await login(h.app, 'owner@zarrin.example'));
    const table = (await owner.get('/api/tables')).json().tables[11];
    const oldToken = table.url.split('/t/')[1];
    expect((await guest(h.app, oldToken).menu()).statusCode).toBe(200);
    const rotated = await owner.post(`/api/tables/${table.id}/rotate-qr`);
    expect(rotated.statusCode).toBe(200);
    expect((await guest(h.app, oldToken).menu()).statusCode).toBe(404);
  });

  it("a guest device sees and cancels only its own orders", async () => {
    const token = zarrin().tableTokens[3]!;
    const items = await availableItems(h, token);
    const mine = (await guest(h.app, token, 'device-a-secret-xxxxxxxxxxxxxxxxxxxxxxxxxx').order([{ menuItemId: items[0]!.id, quantity: 1 }])).json().order;
    const other = guest(h.app, token, 'device-b-secret-xxxxxxxxxxxxxxxxxxxxxxxxxx');
    expect((await other.myOrders()).json().orders.find((o: { id: string }) => o.id === mine.id)).toBeUndefined();
    expect((await other.cancel(mine.id, mine.version)).statusCode).toBe(404);
    const own = guest(h.app, token, 'device-a-secret-xxxxxxxxxxxxxxxxxxxxxxxxxx');
    expect((await own.cancel(mine.id, mine.version)).statusCode).toBe(200);
  });

  it('never trusts client prices: totals are computed from the database', async () => {
    const token = zarrin().tableTokens[4]!;
    const [a] = await availableItems(h, token);
    const res = await h.app.inject({ method: 'POST', url: `/api/guest/${token}/orders`, payload: { idempotencyKey: `k-${crypto.randomUUID()}`, guestSecret: 'device-price-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', items: [{ menuItemId: a!.id, quantity: 2, price: 1 }], total: 1 } });
    expect(res.statusCode).toBe(201);
    expect(res.json().order.total).toBe(a!.price * 2);
  });

  it('validates input and rejects oversized bodies', async () => {
    const token = zarrin().tableTokens[0]!;
    const bad = await h.app.inject({ method: 'POST', url: `/api/guest/${token}/orders`, payload: { idempotencyKey: 'short', guestSecret: 'x', items: [] } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('validation_error');
    const huge = await h.app.inject({ method: 'POST', url: `/api/guest/${token}/orders`, payload: { note: 'x'.repeat(100_000) } });
    expect(huge.statusCode).toBe(413);
  });

  it('demo entry lists one table per restaurant only in demo mode', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/demo', headers: { origin: ORIGIN } });
    expect(res.json().restaurants).toHaveLength(2);
  });
});
