import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DomainEvent, EventHub } from './events.ts';

/** Stream tenant events to a client as Server-Sent Events, filtered per subscriber. */
export function streamEvents(req: FastifyRequest, reply: FastifyReply, hub: EventHub, tenantId: string, filter: (e: DomainEvent) => boolean, map: (e: DomainEvent) => object) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const unsubscribe = hub.subscribe(tenantId, (e) => {
    if (filter(e)) res.write(`data: ${JSON.stringify(map(e))}\n\n`);
  });
  // heartbeat keeps proxies (Cloudflare) from closing idle streams
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.raw.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
}
