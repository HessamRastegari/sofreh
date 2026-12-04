import { describe, expect, it } from 'vitest';
import { allowedTransitions, checkTransition } from '../../src/shared/orderStateMachine.ts';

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
});
