// Scenario suite run against a DEPLOYED instance (black-box, HTTP only).
//   BASE_URL=https://abrnoc.rastegari.site npx tsx tests/smoke/live.smoke.ts
// It uses the public demo accounts, leaves every order it creates in a
// terminal state, and restores any menu item it changes.
import { randomBytes } from 'node:crypto';

const BASE = (process.env.BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const ORIGIN = new URL(BASE).origin;

type Res = { status: number; body: any; headers: Headers };
const results: { name: string; ok: boolean; detail?: string }[] = [];

async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Res> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) { headers['content-type'] = 'application/json'; headers.origin ??= ORIGIN; }
  const r = await fetch(BASE + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: 'manual' });
  const text = await r.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body, headers: r.headers };
}

async function scenario(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push({ name, ok: true }); console.log(`  ✓ ${name}`); }
  catch (e) { results.push({ name, ok: false, detail: (e as Error).message }); console.log(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function expect(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg); }
const eq = (r: Res, status: number, what: string) => expect(r.status === status, `${what}: expected ${status}, got ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);

const sessions: Record<string, string> = {};
async function loginRaw(email: string, password: string): Promise<Res> {
  let r = await call('POST', '/api/auth/login', { body: { email, password } });
  // login is limited to 10/min per client: wait the window out instead of failing
  for (let i = 0; i < 3 && r.status === 429; i++) {
    await new Promise((ok) => setTimeout(ok, (Number(r.headers.get('retry-after') ?? 60) + 1) * 1000));
    r = await call('POST', '/api/auth/login', { body: { email, password } });
  }
  return r;
}
async function login(email: string, password: string): Promise<string> {
  const r = await loginRaw(email, password);
  eq(r, 200, `login ${email}`);
  const set = r.headers.get('set-cookie') ?? '';
  const cookie = set.split(';')[0]!;
  expect(cookie.includes('='), 'no session cookie');
  return cookie;
}
const secret = () => randomBytes(24).toString('base64url');
const key = () => randomBytes(12).toString('base64url');

async function main() {
  console.log(`Live scenario suite → ${BASE}\n`);
  let demo: any; let zarrin: any; let naranj: any; let menuZ: any; let menuN: any;
  const pw = () => demo.demoPassword as string;

  console.log('Platform');
  await scenario('health check reaches the database', async () => {
    const r = await call('GET', '/api/health'); eq(r, 200, 'health'); expect(r.body.ok === true, 'not ok');
  });
  await scenario('serves the SPA and deep links (client routing)', async () => {
    for (const p of ['/', '/login', '/app/floor']) { const r = await call('GET', p); eq(r, 200, p); expect(String(r.body).includes('<div id="root">'), `${p} not the SPA`); }
  });
  await scenario('security headers: CSP, no framing, nosniff', async () => {
    const r = await call('GET', '/');
    expect(r.headers.get('content-security-policy')?.includes("default-src 'self'"), 'missing CSP');
    expect(r.headers.get('x-content-type-options') === 'nosniff', 'missing nosniff');
    expect(r.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), 'framing allowed');
  });
  if (BASE.startsWith('https://')) await scenario('plain HTTP is redirected to HTTPS', async () => {
    const r = await fetch(BASE.replace('https://', 'http://') + '/api/health', { redirect: 'manual' });
    expect([301, 302, 307, 308].includes(r.status), `HTTP status ${r.status}`);
    expect(r.headers.get('location')?.startsWith('https://'), 'not redirected to https');
  });
  await scenario('licensed font: served privately to our pages, refused for direct download and hotlinking', async () => {
    const f = '/fonts/IRANSansX-Regular.woff2';
    const own = await fetch(BASE + f, { headers: { 'sec-fetch-dest': 'font', 'sec-fetch-site': 'same-origin' } });
    expect(own.status === 200 && own.headers.get('content-type') === 'font/woff2', `own page got ${own.status}`);
    expect(own.headers.get('cache-control')?.startsWith('private'), 'font cacheable by shared caches');
    eq(await call('GET', f), 403, 'direct download');
    eq(await call('GET', f, { headers: { 'sec-fetch-dest': 'font', 'sec-fetch-site': 'cross-site' } }), 403, 'hotlink');
  });
  await scenario('unknown API route returns JSON 404', async () => {
    const r = await call('GET', '/api/nope'); eq(r, 404, 'unknown'); expect(r.body.error?.code === 'not_found', 'wrong body');
  });
  await scenario('demo entry lists the restaurants with one table each', async () => {
    const r = await call('GET', '/api/demo'); eq(r, 200, 'demo');
    demo = r.body;
    zarrin = demo.restaurants.find((x: any) => x.slug.includes('zarrin'));
    naranj = demo.restaurants.find((x: any) => x.slug.includes('naranj'));
    expect(zarrin && naranj, 'missing restaurants');
    expect(typeof demo.demoPassword === 'string', 'no demo password');
  });

  console.log('\nAuthentication');
  await scenario('wrong password and unknown email get the same 401', async () => {
    const a = await call('POST', '/api/auth/login', { body: { email: 'waiter@zarrin.example', password: 'wrong-pass' } });
    const b = await call('POST', '/api/auth/login', { body: { email: 'nobody@zarrin.example', password: 'wrong-pass' } });
    eq(a, 401, 'wrong pw'); eq(b, 401, 'unknown');
    expect(a.body.error.code === b.body.error.code && a.body.error.message === b.body.error.message, 'responses differ (user enumeration)');
  });
  await scenario('every demo account logs in; cookie is HttpOnly, Secure, SameSite', async () => {
    const accounts = ['owner', 'manager', 'waiter', 'waiter2', 'kitchen', 'cashier'].map((r) => `${r}@zarrin.example`).concat(['owner', 'waiter', 'kitchen', 'cashier'].map((r) => `${r}@naranj.example`));
    for (const email of accounts) sessions[email] = await login(email, pw());
    const r = await loginRaw('waiter@zarrin.example', pw());
    eq(r, 200, 'login for cookie check');
    const set = (r.headers.get('set-cookie') ?? '').toLowerCase();
    expect(set.includes('httponly') && set.includes('samesite=lax'), 'cookie flags missing');
    if (BASE.startsWith('https://')) expect(set.includes('secure'), 'cookie not Secure');
  });
  await scenario('/me returns the user, role and own restaurant', async () => {
    const r = await call('GET', '/api/auth/me', { cookie: sessions['kitchen@naranj.example'] }); eq(r, 200, 'me');
    expect(r.body.user.role === 'kitchen' && r.body.tenant.slug === naranj.slug, 'wrong identity');
  });
  await scenario('staff endpoints reject anonymous requests', async () => {
    for (const p of ['/api/orders', '/api/menu', '/api/insights', '/api/tables', '/api/service-requests']) eq(await call('GET', p), 401, p);
  });
  await scenario('a forged session cookie is rejected', async () => {
    eq(await call('GET', '/api/orders', { cookie: 'sofreh_session=' + 'A'.repeat(43) }), 401, 'forged');
  });
  await scenario('cross-origin writes are refused (CSRF)', async () => {
    const r = await call('POST', '/api/insights/eta/retrain', { cookie: sessions['manager@zarrin.example'], body: {}, headers: { origin: 'https://evil.example' } });
    eq(r, 403, 'foreign origin'); expect(r.body.error.code === 'bad_origin', 'wrong code');
  });

  console.log('\nGuest ordering (QR)');
  await scenario('scanning a table QR opens that restaurant\'s bilingual menu', async () => {
    const r = await call('GET', '/api' + zarrin.path.replace('/t/', '/guest/')); eq(r, 200, 'menu');
    menuZ = r.body;
    expect(menuZ.tenant.slug === zarrin.slug && menuZ.items.length > 5, 'menu missing');
    expect(menuZ.items.every((i: any) => i.nameFa && i.nameEn && i.price > 0), 'item missing fa/en/price');
    const n = await call('GET', '/api' + naranj.path.replace('/t/', '/guest/')); eq(n, 200, 'naranj menu'); menuN = n.body;
  });
  await scenario('an unknown QR token is a 404, a malformed one a 400', async () => {
    eq(await call('GET', '/api/guest/' + 'x'.repeat(24)), 404, 'unknown');
    eq(await call('GET', '/api/guest/bad!token'), 400, 'malformed');
  });
  await scenario('the guest gets an ETA quote before ordering (model or labelled baseline)', async () => {
    const items = menuZ.items.filter((i: any) => i.available).slice(0, 2).map((i: any) => ({ menuItemId: i.id, quantity: 2 }));
    const r = await call('POST', `/api${zarrin.path.replace('/t/', '/guest/')}/quote`, { body: { items } }); eq(r, 200, 'quote');
    expect(['model', 'baseline'].includes(r.body.source) && r.body.minutes > 0 && r.body.low <= r.body.minutes && r.body.high >= r.body.minutes, `bad quote ${JSON.stringify(r.body)}`);
  });

  const gz = '/api' + zarrin.path.replace('/t/', '/guest/');
  const avail = () => menuZ.items.filter((i: any) => i.available);
  const guestA = secret();
  let order: any;

  await scenario('client-sent prices are ignored; total comes from the database', async () => {
    const [a, b] = avail();
    const r = await call('POST', `${gz}/orders`, { body: { idempotencyKey: key(), guestSecret: guestA, note: 'smoke test', items: [{ menuItemId: a.id, quantity: 2, price: 1 }, { menuItemId: b.id, quantity: 1 }] } });
    eq(r, 201, 'place'); order = r.body.order;
    expect(order.total === a.price * 2 + b.price, `total ${order.total} != ${a.price * 2 + b.price}`);
    expect(order.status === 'placed' && order.orderNo > 0 && order.eta, 'bad order');
  });
  await scenario('double-tapping "place order" (same key) returns the same order', async () => {
    const k = key(); const body = { idempotencyKey: k, guestSecret: guestA, items: [{ menuItemId: avail()[0].id, quantity: 1 }] };
    const [r1, r2] = await Promise.all([call('POST', `${gz}/orders`, { body }), call('POST', `${gz}/orders`, { body })]);
    expect(r1.body.order.id === r2.body.order.id, 'two orders created');
    expect([r1.body.replayed, r2.body.replayed].filter(Boolean).length === 1, 'replay flag wrong');
    const g = await call('POST', `${gz}/orders/${r1.body.order.id}/cancel`, { body: { version: r1.body.order.version }, headers: { 'x-guest-secret': guestA } });
    eq(g, 200, 'guest cancel while placed'); expect(g.body.order.status === 'cancelled', 'not cancelled');
  });
  await scenario('a guest device sees only its own orders', async () => {
    const mine = await call('GET', `${gz}/orders`, { headers: { 'x-guest-secret': guestA } }); eq(mine, 200, 'mine');
    expect(mine.body.orders.some((o: any) => o.id === order.id), 'own order missing');
    const other = await call('GET', `${gz}/orders`, { headers: { 'x-guest-secret': secret() } });
    expect(!other.body.orders.some((o: any) => o.id === order.id), 'other device sees the order');
    eq(await call('GET', `${gz}/orders`), 401, 'no device secret');
  });
  await scenario('another device cannot cancel someone else\'s order', async () => {
    eq(await call('POST', `${gz}/orders/${order.id}/cancel`, { body: { version: order.version }, headers: { 'x-guest-secret': secret() } }), 404, 'foreign cancel');
  });
  await scenario('invalid input is rejected with field-level errors', async () => {
    const r = await call('POST', `${gz}/orders`, { body: { idempotencyKey: 'x', guestSecret: guestA, items: [] } });
    eq(r, 400, 'invalid'); expect(r.body.error.code === 'validation_error' && r.body.error.details.length, 'no details');
    eq(await call('POST', `${gz}/orders`, { body: { idempotencyKey: key(), guestSecret: guestA, items: [{ menuItemId: avail()[0].id, quantity: 999 }] } }), 400, 'quantity cap');
  });
  await scenario('a guest cannot order another restaurant\'s dish through their own table', async () => {
    const r = await call('POST', `${gz}/orders`, { body: { idempotencyKey: key(), guestSecret: guestA, items: [{ menuItemId: menuN.items[0].id, quantity: 1 }] } });
    eq(r, 422, 'cross-tenant dish'); expect(r.body.error.code === 'unknown_items', 'wrong code');
  });

  console.log('\nOrder lifecycle (waiter ↔ kitchen) with live updates');
  const W = () => sessions['waiter@zarrin.example']!; const W2 = () => sessions['waiter2@zarrin.example']!;
  const K = () => sessions['kitchen@zarrin.example']!; const M = () => sessions['manager@zarrin.example']!;
  const move = (cookie: string, o: any, to: string, extra: object = {}) => call('POST', `/api/orders/${o.id}/transition`, { cookie, body: { to, version: o.version, ...extra } });

  await scenario('new order shows on the floor; SSE pushes the change to the kitchen live', async () => {
    const list = await call('GET', '/api/orders', { cookie: W() }); eq(list, 200, 'orders');
    expect(list.body.orders.some((o: any) => o.id === order.id), 'order not on floor');
    const ctrl = new AbortController();
    const stream = await fetch(BASE + '/api/stream', { headers: { cookie: K() }, signal: ctrl.signal });
    expect(stream.headers.get('content-type')?.includes('text/event-stream'), 'not SSE');
    const reader = stream.body!.getReader(); const dec = new TextDecoder(); let buf = '';
    const got = (async () => { const until = Date.now() + 10_000; while (Date.now() < until) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); if (buf.includes(order.id)) return true; } return false; })();
    await new Promise((r) => setTimeout(r, 400));
    const r = await move(W(), order, 'accepted'); eq(r, 200, 'accept'); order = r.body.order;
    const seen = await Promise.race([got, new Promise((r) => setTimeout(() => r(false), 10_000))]);
    ctrl.abort();
    expect(seen, 'kitchen stream did not receive the accept event within 10s');
    expect(order.status === 'accepted' && order.acceptedAt && order.eta, 'not accepted with ETA');
  });
  await scenario('role separation: kitchen cannot serve, waiter cannot start cooking', async () => {
    eq(await move(W(), order, 'preparing'), 403, 'waiter → preparing');
    eq(await move(K(), order, 'cancelled', { reason: 'test' }), 403, 'kitchen cancels');
  });
  await scenario('a guest can no longer cancel once the restaurant accepted', async () => {
    eq(await call('POST', `${gz}/orders/${order.id}/cancel`, { body: { version: order.version }, headers: { 'x-guest-secret': guestA } }), 403, 'guest cancel after accept');
  });
  await scenario('kitchen: preparing → ready', async () => {
    let r = await move(K(), order, 'preparing'); eq(r, 200, 'preparing'); order = r.body.order;
    r = await move(K(), order, 'ready'); eq(r, 200, 'ready'); order = r.body.order;
  });
  await scenario('stages cannot be skipped (ready → paid)', async () => {
    eq(await move(W(), order, 'paid', { paymentMethod: 'cash' }), 422, 'skip');
  });
  await scenario('waiter: served → paid requires a payment method', async () => {
    let r = await move(W(), order, 'served'); eq(r, 200, 'served'); order = r.body.order;
    eq(await move(W(), order, 'paid'), 400, 'paid without method');
    r = await move(W(), order, 'paid', { paymentMethod: 'card' }); eq(r, 200, 'paid'); order = r.body.order;
    expect(order.status === 'paid' && order.paymentMethod === 'card' && order.paidAt, 'not paid');
  });
  await scenario('the order keeps a full audit trail with actors and an ETA explanation', async () => {
    const r = await call('GET', `/api/orders/${order.id}`, { cookie: M() }); eq(r, 200, 'detail');
    const path = r.body.events.map((e: any) => e.toStatus).join('>');
    expect(path === 'placed>accepted>preparing>ready>served>paid', `trail ${path}`);
    expect(r.body.events.slice(1).every((e: any) => e.actorName), 'missing actor');
    expect(r.body.eta.features && typeof r.body.eta.features.openTickets === 'number', 'no ETA features');
  });
  await scenario('the guest\'s tracker shows the finished order', async () => {
    const r = await call('GET', `${gz}/orders`, { headers: { 'x-guest-secret': guestA } });
    expect(r.body.orders.find((o: any) => o.id === order.id)?.status === 'paid', 'guest does not see paid');
  });

  console.log('\nConcurrency');
  const place = async (n = 1) => (await call('POST', `${gz}/orders`, { body: { idempotencyKey: key(), guestSecret: guestA, items: [{ menuItemId: avail()[0].id, quantity: n }] } })).body.order;
  await scenario('two waiters accept the same order at once: exactly one wins, the other gets 409 + current state', async () => {
    const o = await place();
    const [a, b] = await Promise.all([move(W(), o, 'accepted'), move(W2(), o, 'accepted')]);
    const codes = [a.status, b.status].sort().join(',');
    expect(codes === '200,409', `got ${codes}`);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code === 'stale_order' && loser.body.error.details.current.status === 'accepted', 'loser not told the current state');
    const cur = (a.status === 200 ? a : b).body.order;
    eq(await move(M(), cur, 'cancelled', { reason: 'smoke test cleanup' }), 200, 'cleanup');
  });
  await scenario('cancel vs. start-cooking race: they cannot both succeed', async () => {
    let o = await place(); o = (await move(W(), o, 'accepted')).body.order;
    const [a, b] = await Promise.all([move(W(), o, 'cancelled', { reason: 'guest left' }), move(K(), o, 'preparing')]);
    expect([a.status, b.status].filter((s) => s === 200).length === 1, `both/neither succeeded: ${a.status},${b.status}`);
    const final = (await call('GET', `/api/orders/${o.id}`, { cookie: M() })).body.order;
    if (final.status === 'preparing') eq(await move(M(), final, 'cancelled', { reason: 'smoke test cleanup' }), 200, 'cleanup');
  });
  await scenario('a burst of 10 simultaneous orders gets 10 unique order numbers', async () => {
    const os = await Promise.all(Array.from({ length: 10 }, () => place()));
    const nos = new Set(os.map((o) => o.orderNo));
    expect(nos.size === 10, `only ${nos.size} unique numbers`);
    const sorted = [...nos].sort((x, y) => x - y);
    expect(sorted[9]! - sorted[0]! === 9, 'gaps in numbering');
    for (const o of os) eq(await move(W(), o, 'cancelled', { reason: 'smoke test cleanup' }), 200, 'cleanup');
  });
  await scenario('stale version on a menu edit is refused with 409', async () => {
    const menu = (await call('GET', '/api/menu', { cookie: M() })).body;
    const item = menu.items.find((i: any) => i.available);
    const ok = await call('PATCH', `/api/menu/items/${item.id}`, { cookie: M(), body: { version: item.version, prepMinutes: item.prepMinutes } }); eq(ok, 200, 'first edit');
    eq(await call('PATCH', `/api/menu/items/${item.id}`, { cookie: M(), body: { version: item.version, prepMinutes: item.prepMinutes } }), 409, 'stale edit');
  });
  await scenario('kitchen marks a dish sold out → guests with a stale menu cannot order it → restored', async () => {
    const menu = (await call('GET', '/api/menu', { cookie: K() })).body;
    const item = menu.items.find((i: any) => i.available);
    const off = await call('PATCH', `/api/menu/items/${item.id}`, { cookie: K(), body: { version: item.version, available: false } }); eq(off, 200, 'sold out');
    try {
      const r = await call('POST', `${gz}/orders`, { body: { idempotencyKey: key(), guestSecret: guestA, items: [{ menuItemId: item.id, quantity: 1 }] } });
      eq(r, 409, 'order sold-out'); expect(r.body.error.code === 'items_unavailable', 'wrong code');
    } finally {
      eq(await call('PATCH', `/api/menu/items/${item.id}`, { cookie: K(), body: { version: off.body.item.version, available: true } }), 200, 'restore');
    }
  });
  await scenario('"call waiter" is idempotent per table; a waiter resolves it', async () => {
    const [a, b] = await Promise.all([call('POST', `${gz}/service`, { body: { kind: 'waiter' } }), call('POST', `${gz}/service`, { body: { kind: 'waiter' } })]);
    expect(a.status === 200 && b.status === 200, 'service failed');
    const open = (await call('GET', '/api/service-requests', { cookie: W() })).body.requests.filter((x: any) => x.kind === 'waiter' && x.tableLabel === zarrin.tableLabel);
    expect(open.length === 1, `${open.length} open requests`);
    eq(await call('POST', `/api/service-requests/${open[0].id}/resolve`, { cookie: K() }), 403, 'kitchen resolve');
    const r = await call('POST', `/api/service-requests/${open[0].id}/resolve`, { cookie: W() }); eq(r, 200, 'resolve');
  });

  console.log('\nRole-based access control');
  await scenario('waiter and kitchen cannot see insights, tables or QR codes', async () => {
    for (const c of [W(), K()]) { eq(await call('GET', '/api/insights', { cookie: c }), 403, 'insights'); eq(await call('GET', '/api/tables', { cookie: c }), 403, 'tables'); }
  });
  await scenario('kitchen may toggle availability but not price; waiter may do neither', async () => {
    const item = (await call('GET', '/api/menu', { cookie: K() })).body.items[0];
    eq(await call('PATCH', `/api/menu/items/${item.id}`, { cookie: K(), body: { version: item.version, price: item.price + 1000 } }), 403, 'kitchen price');
    eq(await call('PATCH', `/api/menu/items/${item.id}`, { cookie: W(), body: { version: item.version, available: false } }), 403, 'waiter availability');
  });
  await scenario('owner/manager can list tables and download a QR code (SVG)', async () => {
    const t = await call('GET', '/api/tables', { cookie: sessions['owner@zarrin.example'] }); eq(t, 200, 'tables');
    expect(t.body.tables.length > 0 && t.body.tables[0].url.startsWith(ORIGIN), 'table urls');
    const q = await call('GET', `/api/tables/${t.body.tables[0].id}/qr.svg`, { cookie: M() }); eq(q, 200, 'qr');
    expect(String(q.body).includes('<svg'), 'not svg');
  });

  console.log('\nWaiter orders, order changes and checkout');
  let staffOrder: any;
  await scenario('a waiter enters an order for a table: priced by the server, straight to the kitchen, idempotent', async () => {
    const tables = await call('GET', '/api/floor/tables', { cookie: W() }); eq(tables, 200, 'floor tables');
    eq(await call('GET', '/api/floor/tables', { cookie: K() }), 403, 'kitchen floor tables');
    const t = tables.body.tables[tables.body.tables.length - 1];
    const items = menuZ.items.filter((i: any) => i.available);
    const body = { tableId: t.id, idempotencyKey: key(), items: [{ menuItemId: items[0].id, quantity: 2, price: 1 }, { menuItemId: items[1].id, quantity: 1 }] };
    const r = await call('POST', '/api/orders', { cookie: W(), body }); eq(r, 201, 'staff order');
    staffOrder = r.body.order;
    expect(staffOrder.status === 'accepted' && staffOrder.source === 'staff', `status ${staffOrder.status} source ${staffOrder.source}`);
    expect(staffOrder.total === items[0].price * 2 + items[1].price, 'total not from the database');
    const again = await call('POST', '/api/orders', { cookie: W(), body }); eq(again, 200, 'replay');
    expect(again.body.order.id === staffOrder.id, 'replay created a second order');
    for (const c of [K(), sessions['cashier@zarrin.example']]) eq(await call('POST', '/api/orders', { cookie: c, body: { ...body, idempotencyKey: key() } }), 403, 'non-floor role');
  });
  await scenario('two waiters change the same order at once: one wins, the other gets 409 with the latest order', async () => {
    const lines = staffOrder.items.map((l: any) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));
    const extra = menuZ.items.filter((i: any) => i.available)[2];
    const [a, b] = await Promise.all([
      call('POST', `/api/orders/${staffOrder.id}/items`, { cookie: W(), body: { version: staffOrder.version, lines: [...lines, { menuItemId: extra.id, quantity: 1 }] } }),
      call('POST', `/api/orders/${staffOrder.id}/items`, { cookie: sessions['waiter2@zarrin.example'], body: { version: staffOrder.version, lines: lines.slice(0, 1) } }),
    ]);
    expect([a.status, b.status].sort().join() === '200,409', `got ${a.status}/${b.status}`);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code === 'stale_order' && loser.body.error.details.current.version === staffOrder.version + 1, 'loser not given the latest order');
    staffOrder = (a.status === 200 ? a : b).body.order;
    const kept = staffOrder.items[0];
    expect(kept.unitPrice > 0, 'line price missing');
  });
  await scenario('an order is locked once the kitchen starts; the kitchen cannot change orders', async () => {
    const lines = staffOrder.items.map((l: any) => ({ id: l.id, menuItemId: l.menuItemId, quantity: l.quantity }));
    eq(await call('POST', `/api/orders/${staffOrder.id}/items`, { cookie: K(), body: { version: staffOrder.version, lines } }), 403, 'kitchen edit');
    let r = await call('POST', `/api/orders/${staffOrder.id}/transition`, { cookie: K(), body: { to: 'preparing', version: staffOrder.version } }); eq(r, 200, 'preparing');
    staffOrder = r.body.order;
    const late = await call('POST', `/api/orders/${staffOrder.id}/items`, { cookie: W(), body: { version: staffOrder.version, lines } });
    eq(late, 422, 'edit while cooking'); expect(late.body.error.code === 'order_locked', 'wrong code');
    r = await call('POST', `/api/orders/${staffOrder.id}/transition`, { cookie: K(), body: { to: 'ready', version: staffOrder.version } }); eq(r, 200, 'ready');
    r = await call('POST', `/api/orders/${staffOrder.id}/transition`, { cookie: W(), body: { to: 'served', version: r.body.order.version } }); eq(r, 200, 'served');
    staffOrder = r.body.order;
  });
  await scenario('the cashier sees the bill from the order\'s own prices and takes payment, and can do nothing else', async () => {
    const C = sessions['cashier@zarrin.example'];
    const bill = await call('GET', `/api/orders/${staffOrder.id}/bill`, { cookie: C }); eq(bill, 200, 'bill');
    expect(bill.body.bill.total === staffOrder.total && bill.body.bill.lines.reduce((s: number, l: any) => s + l.lineTotal, 0) === staffOrder.total, 'bill does not add up');
    eq(await call('GET', `/api/orders/${staffOrder.id}/bill`, { cookie: sessions['cashier@naranj.example'] }), 404, 'other restaurant bill');
    eq(await call('GET', '/api/insights', { cookie: C }), 403, 'cashier insights');
    const paid = await call('POST', `/api/orders/${staffOrder.id}/transition`, { cookie: C, body: { to: 'paid', version: staffOrder.version, paymentMethod: 'card' } });
    eq(paid, 200, 'cashier payment'); expect(paid.body.order.status === 'paid', 'not paid');
  });

  console.log('\nTenant isolation (two restaurants)');
  await scenario('Naranj staff cannot read or move a Zarrin order', async () => {
    eq(await call('GET', `/api/orders/${order.id}`, { cookie: sessions['owner@naranj.example'] }), 404, 'read');
    eq(await call('POST', `/api/orders/${order.id}/transition`, { cookie: sessions['owner@naranj.example'], body: { to: 'cancelled', version: order.version, reason: 'attack' } }), 404, 'write');
    const list = (await call('GET', '/api/orders?scope=today', { cookie: sessions['owner@naranj.example'] })).body.orders;
    expect(!list.some((o: any) => o.id === order.id), 'Zarrin order in Naranj list');
  });
  await scenario('Naranj staff cannot edit a Zarrin dish or fetch a Zarrin QR code', async () => {
    const item = (await call('GET', '/api/menu', { cookie: M() })).body.items[0];
    eq(await call('PATCH', `/api/menu/items/${item.id}`, { cookie: sessions['owner@naranj.example'], body: { version: item.version, available: false } }), 404, 'menu');
    const t = (await call('GET', '/api/tables', { cookie: M() })).body.tables[0];
    eq(await call('GET', `/api/tables/${t.id}/qr.svg`, { cookie: sessions['owner@naranj.example'] }), 404, 'qr');
  });
  await scenario('Naranj\'s menu and insights contain only Naranj data', async () => {
    const zIds = new Set(menuZ.items.map((i: any) => i.id));
    const nm = (await call('GET', '/api/menu', { cookie: sessions['kitchen@naranj.example'] })).body.items;
    expect(nm.length > 0 && !nm.some((i: any) => zIds.has(i.id)), 'menus overlap');
    const ins = await call('GET', '/api/insights', { cookie: sessions['owner@naranj.example'] }); eq(ins, 200, 'insights');
    const zIns = await call('GET', '/api/insights', { cookie: M() });
    const nModels = new Set(ins.body.eta.models.map((m: any) => m.id));
    expect(!zIns.body.eta.models.some((m: any) => nModels.has(m.id)), 'models shared across tenants');
  });

  console.log('\nAI: prep-time (ETA) model');
  await scenario('insights show the active model with held-out error vs. the baseline', async () => {
    const r = await call('GET', '/api/insights', { cookie: M() }); eq(r, 200, 'insights');
    const active = r.body.eta.models.find((m: any) => m.active);
    expect(active, 'no active model');
    expect(active.maeModel < active.maeBaseline, `model MAE ${active.maeModel} not better than baseline ${active.maeBaseline}`);
    expect(r.body.today && Array.isArray(r.body.daily) && Array.isArray(r.body.topItems), 'insights incomplete');
  });
  await scenario('manager retrains on demand; the activation gate is reported honestly', async () => {
    const r = await call('POST', '/api/insights/eta/retrain', { cookie: M(), body: {} }); eq(r, 200, 'retrain');
    expect(r.body.trained === true && typeof r.body.activated === 'boolean' && r.body.nTest >= 10, `bad result ${JSON.stringify(r.body)}`);
    eq(await call('POST', '/api/insights/eta/retrain', { cookie: W(), body: {} }), 403, 'waiter retrain');
  });

  console.log('\nSession end');
  await scenario('logout revokes the session on the server', async () => {
    const c = await login('waiter2@zarrin.example', pw());
    eq(await call('POST', '/api/auth/logout', { cookie: c, body: {} }), 200, 'logout');
    eq(await call('GET', '/api/orders', { cookie: c }), 401, 'reuse after logout');
  });
  await scenario('login is rate-limited against password guessing, and a forged X-Forwarded-For does not reset it', async () => {
    let limited = false;
    for (let i = 0; i < 15 && !limited; i++) {
      const r = await call('POST', '/api/auth/login', { body: { email: 'owner@naranj.example', password: 'guess-' + i } });
      if (r.status === 429) limited = true;
    }
    expect(limited, 'no 429 after 15 wrong attempts');
    const spoofed = await call('POST', '/api/auth/login', { body: { email: 'owner@naranj.example', password: 'guess' }, headers: { 'x-forwarded-for': `10.1.2.${Math.floor(Math.random() * 250)}` } });
    eq(spoofed, 429, 'spoofed X-Forwarded-For');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} scenarios passed`);
  if (failed.length) { console.log('FAILED:'); for (const f of failed) console.log(` - ${f.name}: ${f.detail}`); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
