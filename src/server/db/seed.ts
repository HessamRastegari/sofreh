// Reproducible demo seed.
//   tsx src/server/db/seed.ts            → seeds only if the database has no tenants
//   tsx src/server/db/seed.ts --reset    → wipes all tenant data, then seeds
//
// History is SIMULATED (documented in SCOPE.md): 45 days of orders whose
// kitchen times depend on ticket size, kitchen load, rush hour and weekend,
// plus noise. That gives the ETA model something realistic to learn, and the
// e2e/integration tests a believable restaurant to work against.
import postgres from 'postgres';
import { one } from './client.ts';
import { hashPassword, randomToken, sha256 } from '../lib/crypto.ts';
import { buildFeatures, predictEta, trainEtaModel, type EtaFeatures, type TrainingSample } from '../ml/eta.ts';
import { mulberry32 } from './random.ts';
import { SEED_TENANTS, type SeedItem, type SeedTenant } from './seedData.ts';

const HISTORY_DAYS = 45;
const TEHRAN_OFFSET_MIN = 210; // Iran has no DST since 2022: UTC+03:30
const MIN = 60_000;

type Status = 'placed' | 'accepted' | 'preparing' | 'ready' | 'served' | 'paid' | 'cancelled';

interface SimOrder {
  id: string;
  tableId: string;
  placedAt: Date;
  acceptedAt: Date;
  preparingAt: Date;
  readyAt: Date;
  servedAt: Date;
  paidAt: Date;
  items: { item: SeedItem & { id: string }; quantity: number }[];
  features: EtaFeatures;
  cancel: null | { at: 'placed' | 'accepted'; reason: string };
}

export interface SeedSummary {
  tenants: { slug: string; tableTokens: string[]; staffEmails: string[]; orders: number; model: { maeModel: number; maeBaseline: number; active: boolean } | null }[];
}

export async function seed(adminUrl: string, opts: { reset: boolean; demoPassword: string; seed?: number; now?: Date }): Promise<SeedSummary | null> {
  const sql = postgres(adminUrl, { max: 2, transform: postgres.camel, onnotice: () => {} });
  try {
    if (!opts.reset) {
      const { n } = one(await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tenants`);
      if (n! > 0) return null;
    }
    const now = opts.now ?? new Date();
    const rnd = mulberry32(opts.seed ?? 20261204);
    const passwordHash = await hashPassword(opts.demoPassword);
    const summary: SeedSummary = { tenants: [] };

    await sql.begin(async (tx) => {
      if (opts.reset) await tx`TRUNCATE tenants CASCADE`;
      for (const t of SEED_TENANTS) summary.tenants.push(await seedTenant(tx, t, rnd, passwordHash, now));
    });
    return summary;
  } finally {
    await sql.end();
  }
}

async function seedTenant(tx: postgres.TransactionSql, t: SeedTenant, rnd: () => number, passwordHash: string, now: Date) {
  const [tenant] = await tx`INSERT INTO tenants ${tx({ slug: t.slug, nameFa: t.nameFa, nameEn: t.nameEn, taglineFa: t.taglineFa, taglineEn: t.taglineEn, cityFa: t.cityFa, cityEn: t.cityEn })} RETURNING id`;
  const tenantId: string = tenant!.id;

  const staffRows = t.staff.map((s) => ({ tenantId, email: `${s.local}@${t.emailDomain}`, passwordHash, fullName: s.nameFa, role: s.role }));
  const staff = await tx`INSERT INTO users ${tx(staffRows)} RETURNING id, role`;
  const staffBy = (role: string) => staff.filter((s) => s.role === role).map((s) => s.id as string);
  const front = [...staffBy('waiter'), ...staffBy('manager'), ...staffBy('owner')];
  const kitchen = [...staffBy('kitchen'), ...staffBy('manager')];

  const tableRows = Array.from({ length: t.tables }, (_, i) => ({ tenantId, label: String(i + 1), seats: [2, 2, 4, 4, 4, 6][i % 6]!, qrToken: randomToken(18) }));
  const tables = await tx`INSERT INTO dining_tables ${tx(tableRows)} RETURNING id, qr_token`;

  const items: (SeedItem & { id: string })[] = [];
  for (const [ci, c] of t.categories.entries()) {
    const [cat] = await tx`INSERT INTO menu_categories ${tx({ tenantId, nameFa: c.nameFa, nameEn: c.nameEn, sort: ci })} RETURNING id`;
    const rows = c.items.map((it, ii) => ({
      tenantId, categoryId: cat!.id, nameFa: it.nameFa, nameEn: it.nameEn, descFa: it.descFa, descEn: it.descEn,
      price: it.price, prepMinutes: it.prepMinutes, featured: it.featured ?? false, sort: ii, image: `/media/${t.slug}/${it.key}.jpg`,
    }));
    const inserted = await tx`INSERT INTO menu_items ${tx(rows)} RETURNING id`;
    c.items.forEach((it, i) => items.push({ ...it, id: inserted[i]!.id }));
  }

  const pick = weightedPicker(items, (i) => i.popularity, rnd);
  const simulateDay = (dayStartUtc: Date, until: Date | null): SimOrder[] => {
    const [lo, hi] = t.dailyOrders;
    const weekend = isWeekend(dayStartUtc);
    const count = Math.round((lo + rnd() * (hi - lo)) * (weekend ? 1.25 : 1));
    const openHour = t.slug === 'cafe-naranj' ? 8 : 12;
    const arrivals = Array.from({ length: count }, () => sampleArrivalMinute(rnd, openHour)).sort((a, b) => a - b);
    const orders: SimOrder[] = [];
    for (const m of arrivals) {
      const placedAt = new Date(dayStartUtc.getTime() + m * MIN);
      if (until && placedAt > until) break;
      const lines = new Map<string, { item: SeedItem & { id: string }; quantity: number }>();
      const nLines = 1 + Math.floor(rnd() ** 1.6 * 4);
      for (let i = 0; i < nLines; i++) {
        const it = pick();
        const cur = lines.get(it.id);
        if (cur) cur.quantity += 1;
        else lines.set(it.id, { item: it, quantity: rnd() < 0.2 ? 2 : 1 });
      }
      const acceptedAt = new Date(placedAt.getTime() + (0.5 + rnd() * 2.5) * MIN);
      const openTickets = orders.filter((o) => !o.cancel && o.acceptedAt <= acceptedAt && o.readyAt > acceptedAt).length;
      const features = buildFeatures({ items: [...lines.values()].map((l) => ({ prepMinutes: l.item.prepMinutes, quantity: l.quantity })), openTickets, acceptedAt, timezone: 'Asia/Tehran' });
      const truth = 2 + 0.85 * features.maxPrep + 0.12 * features.extraPrep + 1.7 * features.openTickets + 3 * features.peak + 1.2 * features.weekend + gaussian(rnd) * 2.2;
      const readyAt = new Date(acceptedAt.getTime() + Math.max(2, truth) * MIN);
      const servedAt = new Date(readyAt.getTime() + (1 + rnd() * 4) * MIN);
      const r = rnd();
      orders.push({
        id: crypto.randomUUID(),
        tableId: tables[Math.floor(rnd() * tables.length)]!.id,
        placedAt, acceptedAt, readyAt, servedAt,
        preparingAt: new Date(acceptedAt.getTime() + (0.3 + rnd() * 1.5) * MIN),
        paidAt: new Date(servedAt.getTime() + (15 + rnd() * 45) * MIN),
        items: [...lines.values()],
        features,
        cancel: r < 0.02 ? { at: 'placed', reason: 'Guest changed their mind' } : r < 0.035 ? { at: 'accepted', reason: 'Item ran out' } : null,
      });
    }
    return orders;
  };

  // ---- history (completed days) -------------------------------------------------
  const todayStart = localDayStartUtc(now);
  const history: SimOrder[] = [];
  for (let d = HISTORY_DAYS; d >= 1; d--) history.push(...simulateDay(new Date(todayStart.getTime() - d * 1440 * MIN), null));

  const samples: TrainingSample[] = history.filter((o) => !o.cancel).map((o) => ({ features: o.features, minutes: (o.readyAt.getTime() - o.acceptedAt.getTime()) / MIN, at: o.acceptedAt }));
  const trained = trainEtaModel(samples);
  let modelInfo: SeedSummary['tenants'][number]['model'] = null;
  if (trained.ok) {
    const m = trained.model;
    await tx`INSERT INTO eta_models ${tx({ tenantId, nTrain: m.nTrain, nTest: m.nTest, maeModel: m.maeModel, maeBaseline: m.maeBaseline, params: tx.json(m.params as never), active: m.activate, trigger: 'seed', trainedAt: now })}`;
    modelInfo = { maeModel: m.maeModel, maeBaseline: m.maeBaseline, active: m.activate };
  }
  const modelParams = trained.ok && trained.model.activate ? trained.model.params : null;

  // ---- today: simulated up to "now", so the live boards have real in-flight orders ----
  const today = simulateDay(todayStart, now);
  // guarantee a visible live board whatever the time of day the seed runs
  for (const ago of [1, 4, 9, 15, 22]) {
    const sim = simulateDay(new Date(now.getTime() - ago * MIN - 13 * 60 * MIN), null)[0];
    if (!sim) continue;
    const shift = now.getTime() - ago * MIN - sim.placedAt.getTime();
    const s = (d: Date) => new Date(d.getTime() + shift);
    today.push({ ...sim, cancel: null, placedAt: s(sim.placedAt), acceptedAt: s(sim.acceptedAt), preparingAt: s(sim.preparingAt), readyAt: s(sim.readyAt), servedAt: s(sim.servedAt), paidAt: s(sim.paidAt) });
  }

  const all = [...history.map((o) => ({ o, live: false })), ...today.map((o) => ({ o, live: true }))];
  const orderRows: Record<string, unknown>[] = [];
  const itemRows: Record<string, unknown>[] = [];
  const eventRows: Record<string, unknown>[] = [];
  const counters = new Map<string, number>();

  for (const { o, live } of all) {
    const day = localDateString(o.placedAt);
    const no = (counters.get(day) ?? 0) + 1;
    counters.set(day, no);
    const status = statusAt(o, live ? now : null);
    const pred = live && modelParams ? predictEta(modelParams, o.features) : null;
    const reached = (s: Status) => STAGES.indexOf(status) >= STAGES.indexOf(s) && status !== 'cancelled';
    const total = o.items.reduce((s, l) => s + l.item.price * l.quantity, 0);
    orderRows.push({
      id: o.id, tenantId, tableId: o.tableId, orderNo: no, businessDay: day, status,
      version: 1 + (status === 'cancelled' ? (o.cancel!.at === 'accepted' ? 2 : 1) : STAGES.indexOf(status)),
      total, idempotencyKey: `seed-${o.id}`, guestTokenHash: sha256(randomToken()),
      paymentMethod: status === 'paid' ? (rnd() < 0.82 ? 'card' : 'cash') : null,
      cancelReason: status === 'cancelled' ? o.cancel!.reason : null,
      etaMinutes: pred ? pred.minutes : o.features.maxPrep, etaLow: pred ? pred.low : o.features.maxPrep, etaHigh: pred ? pred.high : o.features.maxPrep,
      etaSource: pred ? 'model' : 'baseline', etaFeatures: reached('accepted') || o.cancel?.at === 'accepted' ? o.features : null,
      placedAt: o.placedAt,
      acceptedAt: reached('accepted') || o.cancel?.at === 'accepted' ? o.acceptedAt : null,
      preparingAt: reached('preparing') ? o.preparingAt : null,
      readyAt: reached('ready') ? o.readyAt : null,
      servedAt: reached('served') ? o.servedAt : null,
      paidAt: reached('paid') ? o.paidAt : null,
      cancelledAt: status === 'cancelled' ? new Date((o.cancel!.at === 'placed' ? o.placedAt : o.acceptedAt).getTime() + 2 * MIN) : null,
      updatedAt: now,
    });
    for (const l of o.items) itemRows.push({ tenantId, orderId: o.id, menuItemId: l.item.id, nameFa: l.item.nameFa, nameEn: l.item.nameEn, unitPrice: l.item.price, prepMinutes: l.item.prepMinutes, quantity: l.quantity });
    eventRows.push({ tenantId, orderId: o.id, fromStatus: null, toStatus: 'placed', actorKind: 'guest', createdAt: o.placedAt });
    let prev: Status = 'placed';
    for (const s of STAGES.slice(1)) {
      if (!reached(s)) break;
      const by = s === 'preparing' || s === 'ready' ? kitchen : front;
      eventRows.push({ tenantId, orderId: o.id, fromStatus: prev, toStatus: s, actorKind: 'staff', actorUserId: by[Math.floor(rnd() * by.length)], createdAt: tsFor(o, s) });
      prev = s;
    }
    if (status === 'cancelled') eventRows.push({ tenantId, orderId: o.id, fromStatus: o.cancel!.at, toStatus: 'cancelled', actorKind: o.cancel!.at === 'placed' ? 'guest' : 'staff', actorUserId: o.cancel!.at === 'placed' ? null : front[0], detail: o.cancel!.reason, createdAt: o.acceptedAt });
  }

  for (const rows of chunks(orderRows, 400)) await tx`INSERT INTO orders ${tx(rows.map((r) => ({ ...r, etaFeatures: r.etaFeatures ? tx.json(r.etaFeatures as never) : null })) as never)}`;
  for (const rows of chunks(itemRows, 800)) await tx`INSERT INTO order_items ${tx(rows as never)}`;
  for (const rows of chunks(eventRows.map((e) => ({ actorUserId: null, detail: null, ...e })), 800)) await tx`INSERT INTO order_events ${tx(rows as never)}`;
  const counterRows = [...counters.entries()].map(([day, lastNo]) => ({ tenantId, day, lastNo }));
  for (const rows of chunks(counterRows, 400)) await tx`INSERT INTO order_counters ${tx(rows)}`;

  // one open "call waiter" so the floor board shows a service request
  await tx`INSERT INTO service_requests ${tx({ tenantId, tableId: tables[2]!.id, kind: 'waiter', createdAt: new Date(now.getTime() - 2 * MIN) })}`;

  return {
    slug: t.slug,
    tableTokens: tables.map((r) => r.qrToken as string),
    staffEmails: staffRows.map((s) => s.email),
    orders: orderRows.length,
    model: modelInfo,
  };
}

const STAGES: Status[] = ['placed', 'accepted', 'preparing', 'ready', 'served', 'paid'];

function statusAt(o: SimOrder, now: Date | null): Status {
  if (o.cancel) {
    const at = o.cancel.at === 'placed' ? o.placedAt : o.acceptedAt;
    if (!now || at.getTime() + 2 * MIN <= now.getTime()) return 'cancelled';
  }
  if (!now) return 'paid';
  let s: Status = 'placed';
  for (const st of STAGES.slice(1)) if (tsFor(o, st) <= now) s = st;
  return s;
}

function tsFor(o: SimOrder, s: Status): Date {
  return { placed: o.placedAt, accepted: o.acceptedAt, preparing: o.preparingAt, ready: o.readyAt, served: o.servedAt, paid: o.paidAt, cancelled: o.placedAt }[s];
}

function sampleArrivalMinute(rnd: () => number, openHour: number): number {
  // mixture: lunch rush, dinner rush, background traffic (local minutes since midnight)
  const r = rnd();
  const mean = r < 0.35 ? 13.5 * 60 : r < 0.75 ? 20.75 * 60 : openHour * 60 + rnd() * (23 - openHour) * 60;
  const m = r < 0.75 ? mean + gaussian(rnd) * 45 : mean;
  return Math.min(23.4 * 60, Math.max(openHour * 60, m));
}

function gaussian(rnd: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
}

function weightedPicker<T>(xs: T[], w: (x: T) => number, rnd: () => number): () => T {
  const total = xs.reduce((s, x) => s + w(x), 0);
  return () => {
    let r = rnd() * total;
    for (const x of xs) if ((r -= w(x)) <= 0) return x;
    return xs[xs.length - 1]!;
  };
}

function localDayStartUtc(d: Date): Date {
  const local = new Date(d.getTime() + TEHRAN_OFFSET_MIN * MIN);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - TEHRAN_OFFSET_MIN * MIN);
}

function localDateString(d: Date): string {
  return new Date(d.getTime() + TEHRAN_OFFSET_MIN * MIN).toISOString().slice(0, 10);
}

function isWeekend(dayStartUtc: Date): boolean {
  const wd = new Date(dayStartUtc.getTime() + TEHRAN_OFFSET_MIN * MIN + 12 * 60 * MIN).getUTCDay();
  return wd === 4 || wd === 5; // Thu, Fri
}

function* chunks<T>(xs: T[], n: number): Generator<T[]> {
  for (let i = 0; i < xs.length; i += n) yield xs.slice(i, i + n);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!adminUrl || !demoPassword) {
    console.error('DATABASE_ADMIN_URL and SEED_DEMO_PASSWORD are required');
    process.exit(1);
  }
  seed(adminUrl, { reset: process.argv.includes('--reset'), demoPassword })
    .then((s) => {
      if (!s) return console.log('database already has tenants; skipped (use --reset to wipe)');
      for (const t of s.tenants) {
        console.log(`${t.slug}: ${t.orders} orders, staff ${t.staffEmails.join(', ')}`);
        console.log(`  ETA model: ${t.model ? `MAE ${t.model.maeModel} min vs baseline ${t.model.maeBaseline} min, active=${t.model.active}` : 'not trained'}`);
      }
    })
    .catch((e) => {
      console.error('seed failed:', e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
