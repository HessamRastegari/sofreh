// Behaviour behind the production reverse proxy (Cloudflare Tunnel).
// The app is only reachable through one trusted hop (cloudflared), so the
// client address is the right-most X-Forwarded-For entry; anything to the
// left of it was written by the client and must not be trusted.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { EventHub } from '../../src/server/lib/events.ts';
import { startHarness, type Harness } from './harness.ts';

let h: Harness;
let prod: FastifyInstance;
const PUBLIC = 'https://sofreh.test';
const TUNNEL = '172.18.0.5';

beforeAll(async () => {
  h = await startHarness();
  const config = loadConfig({ NODE_ENV: 'production', DATABASE_URL: h.appUrl, PUBLIC_ORIGIN: PUBLIC, RATE_LIMIT_FACTOR: '1' } as NodeJS.ProcessEnv);
  prod = await buildApp({ config, sql: h.sql, hub: new EventHub() });
  await prod.ready();
});
afterAll(async () => { await prod?.close(); await h?.close(); });

const badLogin = (xff: string) => prod.inject({
  method: 'POST', url: '/api/auth/login', remoteAddress: TUNNEL,
  headers: { 'x-forwarded-for': xff, 'x-forwarded-proto': 'https' },
  payload: { email: 'nobody@zarrin.example', password: 'guess' },
});

describe('behind the tunnel', () => {
  it('a spoofed X-Forwarded-For does not reset the login rate limit', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await badLogin(`10.0.0.${i}, 203.0.113.7`)).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });

  it('a different real client is not affected by someone else hitting the limit', async () => {
    expect((await badLogin('203.0.113.8')).statusCode).toBe(401);
  });

  it('redirects plain HTTP to the HTTPS public origin', async () => {
    const res = await prod.inject({ method: 'GET', url: '/login?x=1', remoteAddress: TUNNEL, headers: { host: 'evil.example', 'x-forwarded-proto': 'http' } });
    expect(res.statusCode).toBe(308);
    expect(res.headers.location).toBe(`${PUBLIC}/login?x=1`);
  });

  it('serves HTTPS requests normally with HSTS', async () => {
    const res = await prod.inject({ method: 'GET', url: '/api/health', remoteAddress: TUNNEL, headers: { 'x-forwarded-proto': 'https' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['strict-transport-security']).toContain('max-age=');
  });
});
