// Guest (diner) API. Authentication is possession of the table's QR token
// (bearer capability for "order at this table") plus a per-device secret
// that scopes which orders the device can see or cancel.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { one, withTenant, type Sql } from '../db/client.ts';
import { sha256 } from '../lib/crypto.ts';
import { AppError, notFound } from '../lib/errors.ts';
import { publish } from '../lib/events.ts';
import { streamEvents } from '../lib/sse.ts';
import { loadOrders, placeOrder, placeOrderSchema, transitionOrder } from '../services/orders.ts';
import { estimate } from '../services/eta.ts';

const tokenParam = z.object({ token: z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/) });
const secretHeader = z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/);

async function resolveTable(sql: Sql, req: FastifyRequest) {
  const { token } = tokenParam.parse(req.params);
  const [t] = await sql`SELECT * FROM guest_resolve_table(${token})`;
  if (!t) throw notFound('Table');
  return { tenantId: t.tenantId as string, tableId: t.tableId as string };
}

function guestHash(req: FastifyRequest): string {
  const parsed = secretHeader.safeParse(req.headers['x-guest-secret']);
  if (!parsed.success) throw new AppError(401, 'guest_secret_required', 'Missing device secret');
  return sha256(parsed.data);
}

export const guestRoutes: FastifyPluginAsync = async (app) => {
  const { sql, hub, config } = app.deps;

  // Menu for the table the QR code belongs to.
  app.get('/:token', async (req) => {
    const { tenantId, tableId } = await resolveTable(sql, req);
    return withTenant(sql, tenantId, async (tx) => {
      const [tenant] = await tx`SELECT slug, name_fa, name_en, tagline_fa, tagline_en, city_fa, city_en FROM tenants`;
      const [table] = await tx`SELECT label, seats FROM dining_tables WHERE id = ${tableId}`;
      const categories = await tx`SELECT id, name_fa, name_en FROM menu_categories ORDER BY sort`;
      const items = await tx`
        SELECT id, category_id, name_fa, name_en, desc_fa, desc_en, price, prep_minutes, image, available, featured
          FROM menu_items ORDER BY sort`;
      const { open } = one(await tx`SELECT count(*)::int AS open FROM orders WHERE status IN ('accepted', 'preparing')`);
      return {
        tenant, table,
        categories,
        items: items.map((i) => ({ ...i, price: Number(i.price) })),
        kitchen: { openTickets: open },
      };
    });
  });

  // Live ETA quote for a basket before ordering.
  app.post('/:token/quote', async (req) => {
    const { tenantId } = await resolveTable(sql, req);
    const body = z.object({ items: z.array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(30) }).parse(req.body);
    return withTenant(sql, tenantId, async (tx) => {
      const rows = await tx`SELECT id, prep_minutes FROM menu_items WHERE id IN ${tx(body.items.map((i) => i.menuItemId))}`;
      const prep = new Map(rows.map((r) => [r.id as string, r.prepMinutes as number]));
      const [tenant] = await tx`SELECT timezone FROM tenants`;
      const eta = await estimate(tx, body.items.filter((i) => prep.has(i.menuItemId)).map((i) => ({ prepMinutes: prep.get(i.menuItemId)!, quantity: i.quantity })), tenant!.timezone);
      return { minutes: eta.minutes, low: eta.low, high: eta.high, source: eta.source };
    });
  });

  app.post('/:token/orders', { config: { rateLimit: { max: 20 * config.RATE_LIMIT_FACTOR, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ctx = await resolveTable(sql, req);
    const input = placeOrderSchema.parse(req.body);
    const { order, replayed } = await placeOrder(sql, { ...ctx, guestTokenHash: sha256(input.guestSecret) }, input);
    return reply.status(replayed ? 200 : 201).send({ order, replayed });
  });

  // Orders this device placed at this table (today).
  app.get('/:token/orders', async (req) => {
    const ctx = await resolveTable(sql, req);
    const hash = guestHash(req);
    return withTenant(sql, ctx.tenantId, async (tx) => {
      const { day } = one(await tx`SELECT (now() AT TIME ZONE timezone)::date::text AS day FROM tenants`);
      return { orders: await loadOrders(tx, { tableId: ctx.tableId, guestTokenHash: hash, businessDay: day, limit: 20 }) };
    });
  });

  app.post('/:token/orders/:orderId/cancel', async (req) => {
    const ctx = await resolveTable(sql, req);
    const hash = guestHash(req);
    const { orderId } = z.object({ orderId: z.string().uuid() }).parse({ orderId: (req.params as { orderId: string }).orderId });
    const { version } = z.object({ version: z.number().int().positive() }).parse(req.body);
    const order = await withTenant(sql, ctx.tenantId, (tx) =>
      transitionOrder(tx, { tenantId: ctx.tenantId, actor: 'guest', actorUserId: null, guestTokenHash: hash, tableId: ctx.tableId }, orderId, { to: 'cancelled', version, reason: 'Cancelled by guest' }),
    );
    return { order };
  });

  // "Call waiter" / "Ask for the bill". Idempotent per table and kind.
  app.post('/:token/service', { config: { rateLimit: { max: 10 * config.RATE_LIMIT_FACTOR, timeWindow: '1 minute' } } }, async (req) => {
    const ctx = await resolveTable(sql, req);
    const { kind } = z.object({ kind: z.enum(['waiter', 'bill']) }).parse(req.body);
    return withTenant(sql, ctx.tenantId, async (tx) => {
      const [row] = await tx`
        INSERT INTO service_requests ${tx({ tenantId: ctx.tenantId, tableId: ctx.tableId, kind })}
        ON CONFLICT (tenant_id, table_id, kind) WHERE resolved_at IS NULL DO NOTHING
        RETURNING id`;
      if (row) await publish(tx, { tenantId: ctx.tenantId, type: 'service', tableId: ctx.tableId });
      return { ok: true, alreadyOpen: !row };
    });
  });

  app.get('/:token/stream', async (req, reply) => {
    const ctx = await resolveTable(sql, req);
    streamEvents(req, reply, hub, ctx.tenantId, (e) => (e.type === 'order' && e.tableId === ctx.tableId) || e.type === 'menu', (e) => ({ type: e.type, orderId: e.orderId }));
  });
};
