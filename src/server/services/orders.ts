import { z } from 'zod';
import type { Sql, Tx } from '../db/client.ts';
import { one, withTenant } from '../db/client.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { publish } from '../lib/events.ts';
import { checkTransition, STATUS_TIMESTAMP, type Actor, type OrderStatus } from '../../shared/orderStateMachine.ts';
import { estimate } from './eta.ts';

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(80).regex(/^[A-Za-z0-9_-]+$/),
  guestSecret: z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/),
  note: z.string().trim().max(300).default(''),
  items: z
    .array(z.object({ menuItemId: z.string().uuid(), quantity: z.number().int().min(1).max(20), note: z.string().trim().max(140).default('') }))
    .min(1)
    .max(30),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const transitionSchema = z.object({
  to: z.enum(['accepted', 'preparing', 'ready', 'served', 'paid', 'cancelled']),
  version: z.number().int().positive(),
  paymentMethod: z.enum(['cash', 'card']).optional(),
  reason: z.string().trim().min(2).max(200).optional(),
});
export type TransitionInput = z.infer<typeof transitionSchema>;

export interface OrderDto {
  id: string;
  orderNo: number;
  businessDay: string;
  status: OrderStatus;
  version: number;
  tableId: string;
  tableLabel: string;
  total: number;
  note: string;
  paymentMethod: string | null;
  cancelReason: string | null;
  eta: { minutes: number; low: number; high: number; source: string } | null;
  placedAt: string;
  acceptedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  items: { id: string; menuItemId: string; nameFa: string; nameEn: string; unitPrice: number; quantity: number; note: string }[];
}

/**
 * Place an order from a table. Atomic and idempotent:
 *  - prices and availability are read from the database (never from the client),
 *    with FOR SHARE locks so an item cannot be marked unavailable mid-order;
 *  - the daily order number is allocated with a row-locked counter;
 *  - replaying the same idempotency key returns the original order (double-tap / retry safe).
 */
export async function placeOrder(sql: Sql, ctx: { tenantId: string; tableId: string; guestTokenHash: string }, input: PlaceOrderInput): Promise<{ order: OrderDto; replayed: boolean }> {
  const replay = await findByIdempotencyKey(sql, ctx, input.idempotencyKey);
  if (replay) return { order: replay, replayed: true };

  try {
    const order = await withTenant(sql, ctx.tenantId, async (tx) => {
      const ids = [...new Set(input.items.map((i) => i.menuItemId))];
      const menu = await tx`
        SELECT id, name_fa, name_en, price, prep_minutes, available
          FROM menu_items WHERE id IN ${tx(ids)} FOR SHARE`;
      const byId = new Map(menu.map((m) => [m.id as string, m]));
      const missing = ids.filter((id) => !byId.has(id));
      if (missing.length) throw new AppError(422, 'unknown_items', 'Some items are not on this menu', { itemIds: missing });
      const unavailable = ids.filter((id) => !byId.get(id)!.available);
      if (unavailable.length) throw new AppError(409, 'items_unavailable', 'Some items just became unavailable', { itemIds: unavailable });

      const [tenant] = await tx`SELECT timezone FROM tenants`;
      const tz = tenant!.timezone as string;
      const { day } = one(await tx`SELECT (now() AT TIME ZONE ${tz})::date::text AS day`);
      const { lastNo } = one(await tx`
        INSERT INTO order_counters (tenant_id, day, last_no) VALUES (${ctx.tenantId}, ${day}, 1)
        ON CONFLICT (tenant_id, day) DO UPDATE SET last_no = order_counters.last_no + 1
        RETURNING last_no`);

      const lines = input.items.map((i) => {
        const m = byId.get(i.menuItemId)!;
        return { m, quantity: i.quantity, note: i.note };
      });
      const total = lines.reduce((s, l) => s + Number(l.m.price) * l.quantity, 0);
      const eta = await estimate(tx, lines.map((l) => ({ prepMinutes: l.m.prepMinutes as number, quantity: l.quantity })), tz);

      const [o] = await tx`
        INSERT INTO orders ${tx({
          tenantId: ctx.tenantId, tableId: ctx.tableId, orderNo: lastNo, businessDay: day, total,
          guestNote: input.note, idempotencyKey: input.idempotencyKey, guestTokenHash: ctx.guestTokenHash,
          etaMinutes: eta.minutes, etaLow: eta.low, etaHigh: eta.high, etaSource: eta.source,
        })}
        RETURNING id`;
      await tx`INSERT INTO order_items ${tx(lines.map((l) => ({
        tenantId: ctx.tenantId, orderId: o!.id, menuItemId: l.m.id, nameFa: l.m.nameFa, nameEn: l.m.nameEn,
        unitPrice: l.m.price, prepMinutes: l.m.prepMinutes, quantity: l.quantity, note: l.note,
      })))}`;
      await tx`INSERT INTO order_events ${tx({ tenantId: ctx.tenantId, orderId: o!.id, toStatus: 'placed', actorKind: 'guest' })}`;
      await publish(tx, { tenantId: ctx.tenantId, type: 'order', orderId: o!.id, tableId: ctx.tableId });
      return (await loadOrders(tx, { ids: [o!.id] }))[0]!;
    });
    return { order, replayed: false };
  } catch (e) {
    // two concurrent submissions with the same key: the loser returns the winner's order
    if (isUniqueViolation(e, 'orders_tenant_id_idempotency_key_key')) {
      const winner = await findByIdempotencyKey(sql, ctx, input.idempotencyKey);
      if (winner) return { order: winner, replayed: true };
    }
    throw e;
  }
}

async function findByIdempotencyKey(sql: Sql, ctx: { tenantId: string; guestTokenHash: string }, key: string): Promise<OrderDto | null> {
  return withTenant(sql, ctx.tenantId, async (tx) => {
    const [o] = await tx`SELECT id, guest_token_hash FROM orders WHERE idempotency_key = ${key}`;
    if (!o) return null;
    // a key reused by a different device must not reveal someone else's order
    if (o.guestTokenHash !== ctx.guestTokenHash) throw conflict('Idempotency key already used');
    return (await loadOrders(tx, { ids: [o.id] }))[0] ?? null;
  });
}

/**
 * Move an order to a new status with optimistic concurrency control.
 * The caller must send the version it last saw. If someone else changed the
 * order in the meantime, nothing is written and a 409 with the current order
 * is returned, so the UI can show what happened instead of silently overwriting.
 */
export async function transitionOrder(
  tx: Tx,
  ctx: { tenantId: string; actor: Actor; actorUserId: string | null; guestTokenHash?: string; tableId?: string },
  orderId: string,
  input: TransitionInput,
): Promise<OrderDto> {
  const [current] = await tx`SELECT id, status, version, table_id, guest_token_hash FROM orders WHERE id = ${orderId}`;
  if (!current) throw notFound('Order');
  if (ctx.actor === 'guest' && (current.guestTokenHash !== ctx.guestTokenHash || current.tableId !== ctx.tableId)) throw notFound('Order');

  const from = current.status as OrderStatus;
  const check = checkTransition(from, input.to, ctx.actor);
  if (!check.ok) {
    if (check.reason === 'forbidden') throw forbidden(`Your role cannot move an order from ${from} to ${input.to}`);
    // most "invalid" transitions in practice are someone else having acted first
    if (current.version !== input.version) throw staleConflict((await loadOrders(tx, { ids: [orderId] }))[0]!);
    throw new AppError(422, 'invalid_transition', `An order cannot go from ${from} to ${input.to}`);
  }
  if (input.to === 'paid' && !input.paymentMethod) throw badRequest('paymentMethod is required to mark an order paid');
  if (input.to === 'cancelled' && !input.reason) throw badRequest('A reason is required to cancel an order');

  const tsCol = STATUS_TIMESTAMP[input.to];
  let etaPatch: Record<string, unknown> = {};
  if (input.to === 'accepted') {
    // re-estimate at acceptance: this is the moment the kitchen commits, and the features captured here become the training example
    const items = await tx`SELECT prep_minutes, quantity FROM order_items WHERE order_id = ${orderId}`;
    const [tenant] = await tx`SELECT timezone FROM tenants`;
    const eta = await estimate(tx, items.map((i) => ({ prepMinutes: i.prepMinutes as number, quantity: i.quantity as number })), tenant!.timezone, new Date(), orderId);
    etaPatch = { eta_minutes: eta.minutes, eta_low: eta.low, eta_high: eta.high, eta_source: eta.source, eta_features: tx.json(eta.features as never) };
  }

  const patch: Record<string, unknown> = {
    status: input.to,
    ...etaPatch,
    ...(input.to === 'paid' ? { payment_method: input.paymentMethod } : {}),
    ...(input.to === 'cancelled' ? { cancel_reason: input.reason } : {}),
  };
  const cols = Object.keys(patch);
  const updated = await tx`
    UPDATE orders
       SET ${tx(patch, cols)}, ${tx(tsCol)} = now(), version = version + 1, updated_at = now()
     WHERE id = ${orderId} AND version = ${input.version} AND status = ${from}
     RETURNING id`;
  if (updated.length === 0) throw staleConflict((await loadOrders(tx, { ids: [orderId] }))[0]!);

  await tx`INSERT INTO order_events ${tx({
    tenantId: ctx.tenantId, orderId, fromStatus: from, toStatus: input.to,
    actorUserId: ctx.actorUserId, actorKind: ctx.actor === 'guest' ? 'guest' : 'staff', detail: input.reason ?? null,
  })}`;
  await publish(tx, { tenantId: ctx.tenantId, type: 'order', orderId, tableId: current.tableId });
  return (await loadOrders(tx, { ids: [orderId] }))[0]!;
}

function staleConflict(current: OrderDto) {
  return new AppError(409, 'stale_order', 'This order was updated by someone else. Review the latest state and try again.', { current });
}

export async function loadOrders(tx: Tx, filter: { ids?: string[]; active?: boolean; businessDay?: string; tableId?: string; guestTokenHash?: string; limit?: number }): Promise<OrderDto[]> {
  const rows = await tx`
    SELECT o.*, t.label AS table_label
      FROM orders o JOIN dining_tables t ON t.id = o.table_id
     WHERE true
       ${filter.ids ? tx`AND o.id IN ${tx(filter.ids)}` : tx``}
       ${filter.active ? tx`AND o.status IN ('placed','accepted','preparing','ready','served')` : tx``}
       ${filter.businessDay ? tx`AND o.business_day = ${filter.businessDay}` : tx``}
       ${filter.tableId ? tx`AND o.table_id = ${filter.tableId}` : tx``}
       ${filter.guestTokenHash ? tx`AND o.guest_token_hash = ${filter.guestTokenHash}` : tx``}
     ORDER BY o.placed_at DESC
     LIMIT ${filter.limit ?? 200}`;
  if (rows.length === 0) return [];
  const items = await tx`
    SELECT id, order_id, menu_item_id, name_fa, name_en, unit_price, quantity, note
      FROM order_items WHERE order_id IN ${tx(rows.map((r) => r.id))} ORDER BY id`;
  const byOrder = new Map<string, OrderDto['items']>();
  for (const i of items) {
    const list = byOrder.get(i.orderId) ?? [];
    list.push({ id: i.id, menuItemId: i.menuItemId, nameFa: i.nameFa, nameEn: i.nameEn, unitPrice: Number(i.unitPrice), quantity: i.quantity, note: i.note });
    byOrder.set(i.orderId, list);
  }
  const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
  return rows.map((r) => ({
    id: r.id, orderNo: r.orderNo, businessDay: String(r.businessDay instanceof Date ? r.businessDay.toISOString().slice(0, 10) : r.businessDay),
    status: r.status, version: r.version, tableId: r.tableId, tableLabel: r.tableLabel, total: Number(r.total), note: r.guestNote,
    paymentMethod: r.paymentMethod, cancelReason: r.cancelReason,
    eta: r.etaMinutes != null ? { minutes: Number(r.etaMinutes), low: Number(r.etaLow), high: Number(r.etaHigh), source: r.etaSource } : null,
    placedAt: iso(r.placedAt)!, acceptedAt: iso(r.acceptedAt), preparingAt: iso(r.preparingAt), readyAt: iso(r.readyAt),
    servedAt: iso(r.servedAt), paidAt: iso(r.paidAt), cancelledAt: iso(r.cancelledAt),
    items: byOrder.get(r.id) ?? [],
  }));
}

function isUniqueViolation(e: unknown, constraint: string): boolean {
  const err = e as { code?: string; constraint_name?: string };
  return err?.code === '23505' && err.constraint_name === constraint;
}
