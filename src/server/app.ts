import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import type { Sql } from './db/client.ts';
import { AppError } from './lib/errors.ts';
import { EventHub } from './lib/events.ts';
import { sha256, randomToken } from './lib/crypto.ts';
import { SESSION_COOKIE } from './lib/auth.ts';
import { authRoutes } from './routes/auth.ts';
import { guestRoutes } from './routes/guest.ts';
import { staffRoutes } from './routes/staff.ts';
import { managementRoutes } from './routes/management.ts';
import { fontRoutes } from './routes/fonts.ts';

export interface AppDeps {
  config: Config;
  sql: Sql;
  hub: EventHub;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const isProd = deps.config.NODE_ENV === 'production';
  const app = Fastify({
    // trust only the known proxy hops; `true` would take the left-most
    // X-Forwarded-For entry, which a client can forge to dodge rate limits
    trustProxy: (_addr: string, hop: number) => hop < deps.config.TRUST_PROXY_HOPS,
    bodyLimit: 64 * 1024,
    genReqId: () => randomToken(9),
    logger: deps.config.NODE_ENV === 'test' ? false : {
      level: deps.config.LOG_LEVEL,
      redact: {
        paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-guest-secret"]', 'res.headers["set-cookie"]', '*.password', '*.guestSecret'],
        censor: '[redacted]',
      },
      // QR tokens are bearer credentials for a table: never log them
      serializers: { req: (req) => ({ method: req.method, url: req.url.replace(/\/api\/guest\/[^/?]+/, '/api/guest/:token'), id: req.id }) },
    },
  });
  app.decorate('deps', deps);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  // HSTS only helps after a first HTTPS visit: also redirect plain HTTP that
  // reaches us through the proxy. Target is the configured origin, never the
  // client's Host header (no open redirect). 308 keeps the method.
  if (isProd) {
    const publicOrigin = new URL(deps.config.PUBLIC_ORIGIN).origin;
    app.addHook('onRequest', async (req, reply) => {
      if (req.headers['x-forwarded-proto'] === 'http') return reply.redirect(publicOrigin + req.url, 308);
    });
  }

  await app.register(cookie);
  // Global limit is for the API; the page's own static files must not use it up.
  // Per-route limits (login, orders) still apply.
  await app.register(rateLimit, {
    global: true, max: 600 * deps.config.RATE_LIMIT_FACTOR, timeWindow: '1 minute',
    allowList: (req) => !req.url.startsWith('/api/'),
  });

  // CSRF defence for cookie-authenticated writes: SameSite=Lax cookie + Origin check.
  const allowedOrigin = new URL(deps.config.PUBLIC_ORIGIN).origin;
  app.addHook('onRequest', async (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin && origin !== allowedOrigin && !(deps.config.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
      throw new AppError(403, 'bad_origin', 'Cross-origin request rejected');
    }
  });

  // Resolve staff session (if any) for every API request.
  app.addHook('preHandler', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token || !req.url.startsWith('/api/')) return;
    const [s] = await deps.sql`SELECT * FROM auth_resolve_session(${sha256(token)})`;
    if (s) req.staff = { sessionId: s.sessionId, userId: s.userId, tenantId: s.tenantId, role: s.role, fullName: s.fullName, email: s.email };
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof ZodError) return reply.status(400).send({ error: { code: 'validation_error', message: 'Invalid request', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
    const e = err as { statusCode?: number; code?: string; message: string };
    if (e.statusCode === 429) return reply.status(429).send({ error: { code: 'rate_limited', message: 'Too many requests, slow down' } });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: { code: e.code ?? 'bad_request', message: e.message } });
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } });
  });

  app.get('/api/health', async () => {
    await deps.sql`SELECT 1`;
    return { ok: true };
  });

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(guestRoutes, { prefix: '/api/guest' });
  await app.register(staffRoutes, { prefix: '/api' });
  await app.register(managementRoutes, { prefix: '/api' });
  await app.register(fontRoutes, { dir: deps.config.FONTS_DIR, publicOrigin: allowedOrigin });

  // Serve the built SPA in production.
  const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), isProd ? '../../web' : '../../dist/web');
  if (existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir, wildcard: false, maxAge: '1h', setHeaders: (res, p) => { if (/\/assets\//.test(p)) res.header('cache-control', 'public, max-age=31536000, immutable'); } });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } });
      return reply.type('text/html').sendFile('index.html', { maxAge: 0 });
    });
  }

  return app;
}
