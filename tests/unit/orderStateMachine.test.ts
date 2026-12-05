import { describe, expect, it } from 'vitest';
import { allowedTransitions, canEditOrder, canPlaceStaffOrder, checkTransition } from '../../src/shared/orderStateMachine.ts';

describe('order state machine', () => {
  it('follows the happy path placed → accepted → preparing → ready → served → paid', () => {
    expect(checkTransition('placed', 'accepted', 'waiter')).toEqual({ ok: true });
    expect(checkTransition('accepted', 'preparing', 'kitchen')).toEqual({ ok: true });
    expect(checkTransition('preparing', 'ready', 'kitchen')).toEqual({ ok: true });
    expect(checkTransition('ready', 'served', 'waiter')).toEqual({ ok: true });
    expect(checkTransition('served', 'paid', 'waiter')).toEqual({ ok: true });
  });

  it('rejects skipping stages', () => {
    expect(checkTransition('placed', 'ready', 'owner')).toEqual({ ok: false, reason: 'invalid_transition' });
    expect(checkTransition('accepted', 'paid', 'owner')).toEqual({ ok: false, reason: 'invalid_transition' });
  });

  it('never leaves a terminal state', () => {
    expect(allowedTransitions('paid', 'owner')).toEqual([]);
    expect(allowedTransitions('cancelled', 'owner')).toEqual([]);
  });

  it('enforces role separation between kitchen and floor', () => {
    expect(checkTransition('placed', 'accepted', 'kitchen')).toEqual({ ok: false, reason: 'forbidden' });
    expect(checkTransition('accepted', 'preparing', 'waiter')).toEqual({ ok: false, reason: 'forbidden' });
    expect(checkTransition('served', 'paid', 'kitchen')).toEqual({ ok: false, reason: 'forbidden' });
  });

  it('lets a guest cancel only before the restaurant accepts', () => {
    expect(checkTransition('placed', 'cancelled', 'guest')).toEqual({ ok: true });
    expect(checkTransition('accepted', 'cancelled', 'guest')).toEqual({ ok: false, reason: 'forbidden' });
    expect(allowedTransitions('placed', 'guest')).toEqual(['cancelled']);
  });

  it('only leads may cancel food already being prepared', () => {
    expect(checkTransition('preparing', 'cancelled', 'waiter')).toEqual({ ok: false, reason: 'forbidden' });
    expect(checkTransition('preparing', 'cancelled', 'manager')).toEqual({ ok: true });
  });

  it('lets a cashier take payment and nothing else', () => {
    expect(checkTransition('served', 'paid', 'cashier')).toEqual({ ok: true });
    expect(allowedTransitions('served', 'cashier')).toEqual(['paid']);
    expect(checkTransition('placed', 'accepted', 'cashier')).toEqual({ ok: false, reason: 'forbidden' });
    expect(checkTransition('ready', 'served', 'cashier')).toEqual({ ok: false, reason: 'forbidden' });
    expect(checkTransition('placed', 'cancelled', 'cashier')).toEqual({ ok: false, reason: 'forbidden' });
  });

  it('allows editing an order only before the kitchen starts, and only by the floor', () => {
    expect(canEditOrder('placed', 'waiter')).toBe(true);
    expect(canEditOrder('accepted', 'manager')).toBe(true);
    expect(canEditOrder('preparing', 'owner')).toBe(false);
    expect(canEditOrder('served', 'waiter')).toBe(false);
    expect(canEditOrder('placed', 'kitchen')).toBe(false);
    expect(canEditOrder('placed', 'cashier')).toBe(false);
    expect(canEditOrder('placed', 'guest')).toBe(false);
  });

  it('lets only floor staff enter an order for a table', () => {
    expect(canPlaceStaffOrder('waiter')).toBe(true);
    expect(canPlaceStaffOrder('owner')).toBe(true);
    expect(canPlaceStaffOrder('kitchen')).toBe(false);
    expect(canPlaceStaffOrder('cashier')).toBe(false);
  });
});
