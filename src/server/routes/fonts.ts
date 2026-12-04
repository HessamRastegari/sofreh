// Licensed web font delivery (IRANSansX, fontiran.com licence).
//
// A browser must download a font to render it, so no server can make a font
// impossible to copy. What we can do, and do:
//  * ship only a subset WOFF2 (never the original desktop TTF),
//  * answer only requests that a browser makes to render OUR pages
//    (Sec-Fetch-Dest: font from the same origin, or for older browsers a
//    Referer on our origin); address-bar downloads, curl and hotlinking get 403,
//  * mark responses private so Cloudflare / shared caches never hold a public copy.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

const FILE = /^[A-Za-z0-9-]+\.woff2$/;

export function isOwnFontRequest(req: FastifyRequest, publicOrigin: string): boolean {
  const dest = req.headers['sec-fetch-dest'];
  const site = req.headers['sec-fetch-site'];
  if (dest !== undefined || site !== undefined) return dest === 'font' && site === 'same-origin';
  const referer = req.headers.referer;
  if (!referer) return false;
  try {
    return new URL(referer).origin === publicOrigin;
  } catch {
    return false;
  }
}

export const fontRoutes: FastifyPluginAsync<{ dir: string; publicOrigin: string }> = async (app, opts) => {
  const dir = path.resolve(opts.dir);
  const cache = new Map<string, Buffer>();

  app.get('/fonts/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    if (!FILE.test(file)) return reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } });
    if (!isOwnFontRequest(req, opts.publicOrigin)) {
      return reply.status(403).header('cache-control', 'no-store').send({ error: { code: 'forbidden', message: 'Fonts are licensed for use on this site only' } });
    }
    let body = cache.get(file);
    if (!body) {
      try {
        body = await readFile(path.join(dir, file));
      } catch {
        return reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } });
      }
      cache.set(file, body);
    }
    return reply
      .type('font/woff2')
      .header('cache-control', 'private, max-age=604800')
      .header('vary', 'Sec-Fetch-Dest, Sec-Fetch-Site, Referer')
      .header('x-robots-tag', 'noindex')
      .send(body);
  });
};
