// The waiter's working copy of an order while composing or editing it.
// Existing lines keep their id and the price they were ordered at (the server
// keeps that snapshot too); new lines show today's menu price.

export interface DraftLine { lineId?: string; menuItemId: string; quantity: number; note: string; unitPrice: number }

const MAX_QTY = 20;

export function draftFromOrder(order: { items: { id: string; menuItemId: string; unitPrice: number; quantity: number; note: string }[] }): DraftLine[] {
  return order.items.map((i) => ({ lineId: i.id, menuItemId: i.menuItemId, quantity: i.quantity, note: i.note, unitPrice: i.unitPrice }));
}

/** Sets the quantity of an item (adding it at today's price if new); 0 or less removes it. */
export function setQty(draft: DraftLine[], menuItemId: string, quantity: number, priceOf: (id: string) => number): DraftLine[] {
  const q = Math.min(MAX_QTY, Math.floor(quantity));
  const exists = draft.some((l) => l.menuItemId === menuItemId);
  if (q <= 0) return draft.filter((l) => l.menuItemId !== menuItemId);
  if (exists) return draft.map((l) => (l.menuItemId === menuItemId ? { ...l, quantity: q } : l));
  return [...draft, { menuItemId, quantity: q, note: '', unitPrice: priceOf(menuItemId) }];
}

export function draftTotal(draft: DraftLine[]): number {
  return draft.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
}

export function editPayload(draft: DraftLine[], version: number) {
  return {
    version,
    lines: draft.map((l) => (l.lineId ? { id: l.lineId, menuItemId: l.menuItemId, quantity: l.quantity, note: l.note } : { menuItemId: l.menuItemId, quantity: l.quantity, note: l.note })),
  };
}

export function createPayload(draft: DraftLine[], tableId: string, idempotencyKey: string, note: string) {
  return { tableId, idempotencyKey, note, items: draft.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note })) };
}
