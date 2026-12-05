// A page load pulls many static files (scripts, fonts, images); they must not
// use up the visitor's API rate limit, or the page itself starts answering 429.
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { EventHub } from '../../src/server/lib/events.ts';
import { startHarness, type Harness } from './harness.ts';

const built = existsSync('dist/web/index.html');
let h: Harness;
let app: FastifyInstance;

beforeAll(async () => {
  h = await startHarness();
  const config = loadConfig({ NODE_ENV: 'development', DATABASE_URL: h.appUrl, PUBLIC_ORIGIN: 'http://127.0.0.1:1', RATE_LIMIT_FACTOR: '1' } as NodeJS.ProcessEnv);
  app = await buildApp({ config, sql: h.sql, hub: new EventHub() });
  await app.ready();
});
afterAll(async () => { await app?.close(); await h?.close(); });

describe.skipIf(!built)('static files and the rate limit', () => {
  it('hundreds of static file requests leave the page and the API reachable', async () => {
    const codes = new Set<number>();
    for (let i = 0; i < 650; i++) {
      const r = await app.inject({ method: 'GET', url: ['/favicon.svg', '/media/landing/hero.jpg', '/media/landing/crown.jpg'][i % 3]! });
      codes.add(r.statusCode);
    }
    expect([...codes]).toEqual([200]);
    expect((await app.inject({ method: 'GET', url: '/' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
  });
});
