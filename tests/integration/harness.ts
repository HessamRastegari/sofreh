// Spins up the real application against a dedicated Postgres test database
// (migrated + seeded fresh), using Fastify's inject() for HTTP calls.
import postgres from 'postgres';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { createSql, type Sql } from '../../src/server/db/client.ts';
import { migrate } from '../../src/server/db/migrate.ts';
import { seed, type SeedSummary } from '../../src/server/db/seed.ts';
import { EventHub } from '../../src/server/lib/events.ts';

const ADMIN_BASE = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://sofreh:sofreh_dev_only@127.0.0.1:5434/sofreh';
const TEST_DB = 'sofreh_test';
export const PASSWORD = 'test-pass-123';
export const ORIGIN = 'http://sofreh.test';

export interface Harness {
  app: FastifyInstance;
  sql: Sql;
  adminSql: postgres.Sql;
  seed: SeedSummary;
  appUrl: string;
  close: () => Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const root = postgres(ADMIN_BASE, { max: 1, onnotice: () => {} });
  const [exists] = await root`SELECT 1 FROM pg_database WHERE datname = ${TEST_DB}`;
  if (!exists) await root.unsafe(`CREATE DATABASE ${TEST_DB}`);
  await root.end();

  const adminUrl = ADMIN_BASE.replace(/\/[^/]+$/, `/${TEST_DB}`);
  const appUrl = adminUrl.replace(/\/\/[^@]+@/, '//sofreh_app:app_dev_only@');
  await migrate(adminUrl, 'app_dev_only', () => {});
  const summary = await seed(adminUrl, { reset: true, demoPassword: PASSWORD, seed: 42 });
  if (!summary) throw new Error('seed did not run');

  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: appUrl, PUBLIC_ORIGIN: ORIGIN, RATE_LIMIT_FACTOR: '1000', DEMO_MODE: 'true', ETA_AUTO_RETRAIN_EVERY: '1000',
  } as NodeJS.ProcessEnv);
  const sql = createSql(appUrl);
  const hub = new EventHub();
  await hub.start(sql);
  const app = await buildApp({ config, sql, hub });
  await app.ready();
  const adminSql = postgres(adminUrl, { max: 2, transform: postgres.camel, onnotice: () => {} });
  return {
    app, sql, adminSql, seed: summary, appUrl,
    close: async () => {
      await app.close();
      await sql.end({ timeout: 1 });
      await adminSql.end({ timeout: 1 });
    },
  };
}

export async function login(app: FastifyInstance, email: string, password = PASSWORD): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed for ${email}: ${res.statusCode} ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'sofreh_session');
  return `sofreh_session=${cookie!.value}`;
}

export function as(app: FastifyInstance, cookie: string) {
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method, url, payload: payload as object, headers: { cookie, origin: ORIGIN } });
  return {
    get: (url: string) => call('GET', url),
    post: (url: string, body?: unknown) => call('POST', url, body ?? {}),
    patch: (url: string, body: unknown) => call('PATCH', url, body),
  };
}

export const secret = (n = 1) => `device-secret-${String(n).padStart(4, '0')}-abcdefghijklmnopqrstuvwxyz`;
export const key = () => `k-${crypto.randomUUID()}`;

export function guest(app: FastifyInstance, token: string, deviceSecret = secret()) {
  return {
    menu: () => app.inject({ method: 'GET', url: `/api/guest/${token}` }),
    order: (items: { menuItemId: string; quantity: number }[], idempotencyKey = key(), s = deviceSecret) =>
      app.inject({ method: 'POST', url: `/api/guest/${token}/orders`, payload: { idempotencyKey, guestSecret: s, items } }),
    myOrders: (s = deviceSecret) => app.inject({ method: 'GET', url: `/api/guest/${token}/orders`, headers: { 'x-guest-secret': s } }),
    cancel: (orderId: string, version: number, s = deviceSecret) =>
      app.inject({ method: 'POST', url: `/api/guest/${token}/orders/${orderId}/cancel`, payload: { version }, headers: { 'x-guest-secret': s } }),
    callWaiter: () => app.inject({ method: 'POST', url: `/api/guest/${token}/service`, payload: { kind: 'waiter' } }),
  };
}

export async function availableItems(h: Harness, token: string) {
  const res = await guest(h.app, token).menu();
  return (res.json().items as { id: string; available: boolean; price: number; prepMinutes: number }[]).filter((i) => i.available);
}
