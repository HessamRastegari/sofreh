// Day-to-day operations for floor and kitchen staff.
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { one, withTenant } from '../db/client.ts';
import { requireRole, requireStaff } from '../lib/auth.ts';
import { notFound } from '../lib/errors.ts';
import { publish } from '../lib/events.ts';
import { streamEvents } from '../lib/sse.ts';
import { loadOrders, transitionOrder, transitionSchema } from '../services/orders.ts';
import { explainEta, retrain, shouldAutoRetrain } from '../services/eta.ts';

const idParam = z.object({ id: z.string().uuid() });

export const staffRoutes: FastifyPluginAsync = async (app) => {
  const { sql, hub, config } = app.deps;

  app.get('/orders', async (req) => {
    const s = requireStaff(req);
    const { scope } = z.object({ scope: z.enum(['active', 'today']).default('active') }).parse(req.query);
    return withTenant(sql, s.tenantId, async (tx) => {
      const { day } = one(await tx`SELECT (now() AT TIME ZONE timezone)::date::text AS day FROM tenants`);
      const orders = await loadOrders(tx, scope === 'active' ? { active: true } : { businessDay: day, limit: 300 });
      return { orders, serverTime: new Date().toISOString() };
    });
  });

  app.get('/orders/:id', async (req) => {
    const s = requireStaff(req);
    const { id } = idParam.parse(req.params);
    return withTenant(sql, s.tenantId, async (tx) => {
      const [order] = await loadOrders(tx, { ids: [id] });
      if (!order) throw notFound('Order');
      const events = await tx`
        SELECT e.from_status, e.to_status, e.actor_kind, e.detail, e.created_at, u.full_name AS actor_name
          FROM order_events e LEFT JOIN users u ON u.id = e.actor_user_id
         WHERE e.order_id = ${id} ORDER BY e.id`;
      const [f] = await tx`SELECT eta_features FROM orders WHERE id = ${id}`;
      const explanation = f?.etaFeatures ? await explainEta(tx, f.etaFeatures) : null;
      return { order, events, eta: { features: f?.etaFeatures ?? null, contributions: explanation } };
    });
  });

  app.post('/orders/:id/transition', async (req) => {
    const s = requireStaff(req);
    const { id } = idParam.parse(req.params);
    const input = transitionSchema.parse(req.body);
    const order = await withTenant(sql, s.tenantId, (tx) => transitionOrder(tx, { tenantId: s.tenantId, actor: s.role, actorUserId: s.userId }, id, input));

    // Closing the learning loop: each order that reaches "ready" is a new
    // training example. Retrain in the background once enough have accrued.
    if (input.to === 'ready') {
      setImmediate(() => {
        withTenant(sql, s.tenantId, async (tx) => {
          if (await shouldAutoRetrain(tx, config.ETA_AUTO_RETRAIN_EVERY)) {
            const r = await retrain(tx, s.tenantId, 'auto');
            req.log.info({ tenantId: s.tenantId, result: r }, 'eta auto-retrain');
          }
        }).catch((err) => req.log.error({ err }, 'eta auto-retrain failed'));
      });
    }
    return { order };
  });

  app.get('/service-requests', async (req) => {
    const s = requireStaff(req);
    return withTenant(sql, s.tenantId, async (tx) => ({
      requests: await tx`
        SELECT r.id, r.kind, r.created_at, t.label AS table_label, t.id AS table_id
          FROM service_requests r JOIN dining_tables t ON t.id = r.table_id
         WHERE r.resolved_at IS NULL ORDER BY r.created_at`,
    }));
  });

  app.post('/service-requests/:id/resolve', async (req) => {
    const s = requireRole(req, 'owner', 'manager', 'waiter');
    const { id } = idParam.parse(req.params);
    return withTenant(sql, s.tenantId, async (tx) => {
      const [row] = await tx`
        UPDATE service_requests SET resolved_at = now(), resolved_by = ${s.userId}
         WHERE id = ${id} AND resolved_at IS NULL RETURNING table_id`;
      if (row) await publish(tx, { tenantId: s.tenantId, type: 'service', tableId: row.tableId });
      return { ok: true, alreadyResolved: !row };
    });
  });

  app.get('/stream', async (req, reply) => {
    const s = requireStaff(req);
    streamEvents(req, reply, hub, s.tenantId, () => true, (e) => ({ type: e.type, orderId: e.orderId }));
  });
};
