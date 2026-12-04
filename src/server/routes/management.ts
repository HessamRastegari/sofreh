// Menu, tables and insights. Read access to the menu is for every staff role
// (the kitchen needs it to mark items sold out); changing prices, tables and
// models is reserved to owners and managers.
import type { FastifyPluginAsync } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { one, withTenant } from '../db/client.ts';
import { requireRole, requireStaff } from '../lib/auth.ts';
import { randomToken } from '../lib/crypto.ts';
import { AppError, forbidden, notFound } from '../lib/errors.ts';
import { publish } from '../lib/events.ts';
import { retrain } from '../services/eta.ts';

const idParam = z.object({ id: z.string().uuid() });
const itemPatch = z.object({
  version: z.number().int().positive(),
  available: z.boolean().optional(),
  price: z.number().int().min(1000).max(1_000_000_000).optional(),
  prepMinutes: z.number().int().min(1).max(180).optional(),
}).refine((v) => v.available !== undefined || v.price !== undefined || v.prepMinutes !== undefined, 'Nothing to update');

export const managementRoutes: FastifyPluginAsync = async (app) => {
  const { sql, config } = app.deps;

  app.get('/demo', async () => {
    if (!config.DEMO_MODE) throw notFound();
    const rows = await sql`SELECT * FROM demo_tables()`;
    return { demoPassword: config.SEED_DEMO_PASSWORD ?? null, restaurants: rows.map((r) => ({ slug: r.slug, nameFa: r.nameFa, nameEn: r.nameEn, tableLabel: r.tableLabel, path: `/t/${r.qrToken}`, model: r.maeModel != null ? { maeModel: r.maeModel, maeBaseline: r.maeBaseline } : null })) };
  });

  app.get('/menu', async (req) => {
    const s = requireStaff(req);
    return withTenant(sql, s.tenantId, async (tx) => {
      const categories = await tx`SELECT id, name_fa, name_en FROM menu_categories ORDER BY sort`;
      const items = await tx`SELECT id, category_id, name_fa, name_en, price, prep_minutes, image, available, featured, version FROM menu_items ORDER BY sort`;
      return { categories, items: items.map((i) => ({ ...i, price: Number(i.price) })) };
    });
  });

  app.patch('/menu/items/:id', async (req) => {
    const s = requireRole(req, 'owner', 'manager', 'kitchen');
    const { id } = idParam.parse(req.params);
    const patch = itemPatch.parse(req.body);
    if (s.role === 'kitchen' && (patch.price !== undefined || patch.prepMinutes !== undefined)) throw forbidden('Kitchen staff can only change availability');
    return withTenant(sql, s.tenantId, async (tx) => {
      const set: Record<string, unknown> = {};
      if (patch.available !== undefined) set.available = patch.available;
      if (patch.price !== undefined) set.price = patch.price;
      if (patch.prepMinutes !== undefined) set.prep_minutes = patch.prepMinutes;
      const [row] = await tx`
        UPDATE menu_items SET ${tx(set, Object.keys(set))}, version = version + 1, updated_at = now()
         WHERE id = ${id} AND version = ${patch.version}
         RETURNING id, category_id, name_fa, name_en, price, prep_minutes, image, available, featured, version`;
      if (!row) {
        const [cur] = await tx`SELECT id, available, price, prep_minutes, version FROM menu_items WHERE id = ${id}`;
        if (!cur) throw notFound('Menu item');
        throw new AppError(409, 'stale_item', 'This item was changed by someone else', { current: { ...cur, price: Number(cur.price) } });
      }
      await publish(tx, { tenantId: s.tenantId, type: 'menu' });
      return { item: { ...row, price: Number(row.price) } };
    });
  });

  app.get('/tables', async (req) => {
    const s = requireRole(req, 'owner', 'manager');
    return withTenant(sql, s.tenantId, async (tx) => {
      const tables = await tx`SELECT id, label, seats, qr_token, active FROM dining_tables ORDER BY length(label), label`;
      return { tables: tables.map((t) => ({ id: t.id, label: t.label, seats: t.seats, active: t.active, url: `${config.PUBLIC_ORIGIN}/t/${t.qrToken}` })) };
    });
  });

  app.get('/tables/:id/qr.svg', async (req, reply) => {
    const s = requireRole(req, 'owner', 'manager');
    const { id } = idParam.parse(req.params);
    const [t] = await withTenant(sql, s.tenantId, (tx) => tx`SELECT qr_token FROM dining_tables WHERE id = ${id}`);
    if (!t) throw notFound('Table');
    const svg = await QRCode.toString(`${config.PUBLIC_ORIGIN}/t/${t.qrToken}`, { type: 'svg', margin: 1, color: { dark: '#2a0f14', light: '#f6f0e6' } });
    return reply.type('image/svg+xml').header('cache-control', 'no-store').send(svg);
  });

  // Invalidate a leaked/photographed QR code: the old link stops working immediately.
  app.post('/tables/:id/rotate-qr', async (req) => {
    const s = requireRole(req, 'owner', 'manager');
    const { id } = idParam.parse(req.params);
    const [t] = await withTenant(sql, s.tenantId, (tx) => tx`UPDATE dining_tables SET qr_token = ${randomToken(18)} WHERE id = ${id} RETURNING id, qr_token`);
    if (!t) throw notFound('Table');
    return { ok: true, url: `${config.PUBLIC_ORIGIN}/t/${t.qrToken}` };
  });

  app.get('/insights', async (req) => {
    const s = requireRole(req, 'owner', 'manager');
    return withTenant(sql, s.tenantId, async (tx) => {
      const { day, tz } = one(await tx`SELECT (now() AT TIME ZONE timezone)::date::text AS day, timezone AS tz FROM tenants`);
      const [today] = await tx`
        SELECT count(*)::int AS orders,
               count(*) FILTER (WHERE status = 'paid')::int AS paid,
               count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
               count(*) FILTER (WHERE status IN ('placed','accepted','preparing','ready','served'))::int AS active,
               coalesce(sum(total) FILTER (WHERE status = 'paid'), 0)::float8 AS revenue,
               round(avg(extract(epoch FROM ready_at - accepted_at) / 60) FILTER (WHERE ready_at IS NOT NULL)::numeric, 1)::float8 AS avg_prep
          FROM orders WHERE business_day = ${day}`;
      const daily = await tx`
        SELECT business_day::text AS day, coalesce(sum(total) FILTER (WHERE status = 'paid'), 0)::float8 AS revenue, count(*)::int AS orders
          FROM orders WHERE business_day > ${day}::date - 14 GROUP BY business_day ORDER BY business_day`;
      const topItems = await tx`
        SELECT i.menu_item_id, max(i.name_fa) AS name_fa, max(i.name_en) AS name_en, sum(i.quantity)::int AS qty, sum(i.quantity * i.unit_price)::float8 AS revenue
          FROM order_items i JOIN orders o ON o.id = i.order_id
         WHERE o.business_day > ${day}::date - 7 AND o.status <> 'cancelled'
         GROUP BY i.menu_item_id ORDER BY qty DESC LIMIT 6`;
      const hourly = await tx`
        SELECT extract(hour FROM placed_at AT TIME ZONE ${tz})::int AS hour, count(*)::int AS orders
          FROM orders WHERE business_day > ${day}::date - 28 GROUP BY 1 ORDER BY 1`;
      const models = await tx`
        SELECT id, trained_at, n_train, n_test, mae_model::float8, mae_baseline::float8, active, trigger
          FROM eta_models ORDER BY trained_at DESC LIMIT 8`;
      // live monitoring: how good were the promises we actually made at acceptance (last 7 days)?
      const [live] = await tx`
        SELECT count(*)::int AS n,
               round(avg(abs(extract(epoch FROM ready_at - accepted_at) / 60 - eta_minutes))::numeric, 2)::float8 AS mae,
               round(avg(abs(extract(epoch FROM ready_at - accepted_at) / 60 - (eta_features->>'maxPrep')::numeric))::numeric, 2)::float8 AS mae_baseline,
               round(100.0 * avg(CASE WHEN extract(epoch FROM ready_at - accepted_at) / 60 BETWEEN eta_low - 0.5 AND eta_high + 0.5 THEN 1 ELSE 0 END)::numeric, 0)::float8 AS within_band_pct
          FROM orders
         WHERE eta_source = 'model' AND ready_at IS NOT NULL AND accepted_at IS NOT NULL AND eta_features IS NOT NULL
           AND accepted_at > now() - interval '7 days'`;
      const { sinceTraining } = one(await tx`
        SELECT count(*)::int AS since_training FROM orders
         WHERE ready_at IS NOT NULL AND ready_at > coalesce((SELECT max(trained_at) FROM eta_models), '-infinity')`);
      return {
        businessDay: day, today, daily,
        topItems, hourly,
        eta: { models, live, sinceTraining, autoRetrainEvery: config.ETA_AUTO_RETRAIN_EVERY },
      };
    });
  });

  app.post('/insights/eta/retrain', { config: { rateLimit: { max: 6 * config.RATE_LIMIT_FACTOR, timeWindow: '1 minute' } } }, async (req) => {
    const s = requireRole(req, 'owner', 'manager');
    return withTenant(sql, s.tenantId, (tx) => retrain(tx, s.tenantId, 'manual'));
  });
};
