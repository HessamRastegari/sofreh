// Realtime fan-out. Writers call pg_notify inside their transaction, so an
// event is only delivered if the change actually committed, and every app
// instance listening on the channel receives it (horizontal-scale safe).
// Payloads carry ids only; clients refetch through authorized endpoints.
import type { Sql, Tx } from '../db/client.ts';

export const CHANNEL = 'sofreh_events';

export interface DomainEvent {
  tenantId: string;
  type: 'order' | 'service' | 'menu' | 'model';
  tableId?: string;
  orderId?: string;
}

type Listener = (e: DomainEvent) => void;

export class EventHub {
  private listeners = new Map<string, Set<Listener>>();

  async start(sql: Sql): Promise<void> {
    await sql.listen(CHANNEL, (payload) => {
      try {
        const e = JSON.parse(payload) as DomainEvent;
        this.listeners.get(e.tenantId)?.forEach((l) => l(e));
      } catch {
        /* ignore malformed payloads */
      }
    });
  }

  subscribe(tenantId: string, l: Listener): () => void {
    let set = this.listeners.get(tenantId);
    if (!set) this.listeners.set(tenantId, (set = new Set()));
    set.add(l);
    return () => {
      set!.delete(l);
      if (set!.size === 0) this.listeners.delete(tenantId);
    };
  }
}

export async function publish(tx: Tx, e: DomainEvent): Promise<void> {
  await tx`SELECT pg_notify(${CHANNEL}, ${JSON.stringify(e)})`;
}
