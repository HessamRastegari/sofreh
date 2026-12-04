// The licensed UI font may only be fetched by a browser rendering our own
// pages. Direct downloads (address bar, curl, hotlinking sites) get 403, and
// responses are private so a CDN never keeps a public copy.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { EventHub } from '../../src/server/lib/events.ts';
import { startHarness, type Harness } from './harness.ts';

let h: Harness;
let app: FastifyInstance;
const ORIGIN = 'https://sofreh.test';
const FONT = Buffer.from('wOF2-fake-font-bytes');

beforeAll(async () => {
  h = await startHarness();
  const dir = mkdtempSync(path.join(tmpdir(), 'sofreh-fonts-'));
  writeFileSync(path.join(dir, 'IRANSansX-Regular.woff2'), FONT);
  writeFileSync(path.join(dir, 'secret.txt'), 'not a font');
  const config = loadConfig({ NODE_ENV: 'production', DATABASE_URL: h.appUrl, PUBLIC_ORIGIN: ORIGIN, FONTS_DIR: dir } as NodeJS.ProcessEnv);
  app = await buildApp({ config, sql: h.sql, hub: new EventHub() });
  await app.ready();
});
afterAll(async () => { await app?.close(); await h?.close(); });

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers: { 'x-forwarded-proto': 'https', ...headers } });
const asBrowserFont = { 'sec-fetch-dest': 'font', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' };

describe('licensed font delivery', () => {
  it('serves the font to our own pages, privately (not cacheable by a CDN)', async () => {
    const res = await get('/fonts/IRANSansX-Regular.woff2', asBrowserFont);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('font/woff2');
    expect(res.headers['cache-control']).toMatch(/^private/);
    expect(res.headers['cache-control']).not.toMatch(/public/);
    expect(res.rawPayload.equals(FONT)).toBe(true);
  });

  it('refuses a direct download (address bar / curl)', async () => {
    expect((await get('/fonts/IRANSansX-Regular.woff2')).statusCode).toBe(403);
    expect((await get('/fonts/IRANSansX-Regular.woff2', { 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none' })).statusCode).toBe(403);
  });

  it('refuses other sites embedding our font', async () => {
    expect((await get('/fonts/IRANSansX-Regular.woff2', { ...asBrowserFont, 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await get('/fonts/IRANSansX-Regular.woff2', { referer: 'https://other.example/page' })).statusCode).toBe(403);
  });

  it('older browsers without Sec-Fetch headers are allowed only from our own pages', async () => {
    expect((await get('/fonts/IRANSansX-Regular.woff2', { referer: `${ORIGIN}/assets/index.css` })).statusCode).toBe(200);
  });

  it('serves only .woff2 files from the font folder, no traversal', async () => {
    for (const url of ['/fonts/secret.txt', '/fonts/..%2Fpackage.json', '/fonts/missing.woff2', '/fonts/licensed/IRANSansXFaNum-Regular.ttf']) {
      expect([403, 404], url).toContain((await get(url, asBrowserFont)).statusCode);
    }
  });
});
