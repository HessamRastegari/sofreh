import { describe, expect, it } from 'vitest';
import { draftFromOrder, draftTotal, editPayload, setQty } from '../../src/web/lib/orderDraft.ts';

const order = {
  items: [
    { id: 'l1', menuItemId: 'steak', unitPrice: 500_000, quantity: 1, note: 'rare', nameFa: '', nameEn: '' },
    { id: 'l2', menuItemId: 'cola', unitPrice: 60_000, quantity: 2, note: '', nameFa: '', nameEn: '' },
  ],
};
const menuPrice = (id: string) => ({ steak: 600_000, cola: 70_000, salad: 200_000 } as Record<string, number>)[id]!;

describe('order draft', () => {
  it('starts from the order, keeping line ids and snapshot prices', () => {
    const d = draftFromOrder(order);
    expect(d).toEqual([
      { lineId: 'l1', menuItemId: 'steak', quantity: 1, note: 'rare', unitPrice: 500_000 },
      { lineId: 'l2', menuItemId: 'cola', quantity: 2, note: '', unitPrice: 60_000 },
    ]);
  });

  it('adds new items at today’s price, changes quantities, and drops lines at zero', () => {
    let d = draftFromOrder(order);
    d = setQty(d, 'salad', 1, menuPrice);
    d = setQty(d, 'steak', 2, menuPrice);
    d = setQty(d, 'cola', 0, menuPrice);
    expect(d.map((l) => [l.menuItemId, l.quantity, l.unitPrice])).toEqual([['steak', 2, 500_000], ['salad', 1, 200_000]]);
    expect(draftTotal(d)).toBe(2 * 500_000 + 200_000);
  });

  it('builds the edit payload: existing lines carry their id, new lines do not', () => {
    let d = draftFromOrder(order);
    d = setQty(d, 'salad', 3, menuPrice);
    expect(editPayload(d, 7)).toEqual({
      version: 7,
      lines: [
        { id: 'l1', menuItemId: 'steak', quantity: 1, note: 'rare' },
        { id: 'l2', menuItemId: 'cola', quantity: 2, note: '' },
        { menuItemId: 'salad', quantity: 3, note: '' },
      ],
    });
  });

  it('caps quantity at 20 and ignores negative values', () => {
    let d = setQty([], 'salad', 25, menuPrice);
    expect(d[0]!.quantity).toBe(20);
    d = setQty(d, 'salad', -3, menuPrice);
    expect(d).toEqual([]);
  });
});
