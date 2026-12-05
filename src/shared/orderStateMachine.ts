// Single source of truth for the order lifecycle.
// Used by the server to authorize transitions and by the UI to decide which
// actions to offer. The server never trusts the UI's decision.

export const ORDER_STATUSES = ['placed', 'accepted', 'preparing', 'ready', 'served', 'paid', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STAFF_ROLES = ['owner', 'manager', 'waiter', 'kitchen', 'cashier'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type Actor = StaffRole | 'guest';

export const ACTIVE_STATUSES: readonly OrderStatus[] = ['placed', 'accepted', 'preparing', 'ready', 'served'];
export const TERMINAL_STATUSES: readonly OrderStatus[] = ['paid', 'cancelled'];

interface TransitionRule {
  to: OrderStatus;
  actors: readonly Actor[];
}

const FRONT = ['owner', 'manager', 'waiter'] as const;
const KITCHEN = ['owner', 'manager', 'kitchen'] as const;
const LEADS = ['owner', 'manager'] as const;
const TILL = [...FRONT, 'cashier'] as const;

const RULES: Record<OrderStatus, readonly TransitionRule[]> = {
  placed: [
    { to: 'accepted', actors: FRONT },
    { to: 'cancelled', actors: [...FRONT, 'guest'] },
  ],
  accepted: [
    { to: 'preparing', actors: KITCHEN },
    { to: 'cancelled', actors: FRONT },
  ],
  preparing: [
    { to: 'ready', actors: KITCHEN },
    // food is already being cooked: only a lead may write it off
    { to: 'cancelled', actors: LEADS },
  ],
  ready: [{ to: 'served', actors: FRONT }],
  served: [{ to: 'paid', actors: TILL }],
  paid: [],
  cancelled: [],
};

export function allowedTransitions(from: OrderStatus, actor: Actor): OrderStatus[] {
  return RULES[from].filter((r) => r.actors.includes(actor)).map((r) => r.to);
}

export type TransitionCheck =
  | { ok: true }
  | { ok: false; reason: 'invalid_transition' | 'forbidden' };

export function checkTransition(from: OrderStatus, to: OrderStatus, actor: Actor): TransitionCheck {
  const rule = RULES[from].find((r) => r.to === to);
  if (!rule) return { ok: false, reason: 'invalid_transition' };
  if (!rule.actors.includes(actor)) return { ok: false, reason: 'forbidden' };
  return { ok: true };
}

/** Column that records when an order entered a status. */
export const STATUS_TIMESTAMP: Record<Exclude<OrderStatus, 'placed'>, string> = {
  accepted: 'accepted_at',
  preparing: 'preparing_at',
  ready: 'ready_at',
  served: 'served_at',
  paid: 'paid_at',
  cancelled: 'cancelled_at',
};

/** Orders can be changed only until the kitchen starts cooking. */
export const EDITABLE_STATUSES: readonly OrderStatus[] = ['placed', 'accepted'];

export function canEditOrder(status: OrderStatus, actor: Actor): boolean {
  return EDITABLE_STATUSES.includes(status) && (FRONT as readonly Actor[]).includes(actor);
}

/** Floor staff can take an order at the table for guests who don't use the QR code. */
export function canPlaceStaffOrder(actor: Actor): boolean {
  return (FRONT as readonly Actor[]).includes(actor);
}

export function isOrderStatus(v: unknown): v is OrderStatus {
  return typeof v === 'string' && (ORDER_STATUSES as readonly string[]).includes(v);
}
