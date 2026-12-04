import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { DUMMY_HASH, randomToken, sha256, verifyPassword } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { requireStaff, SESSION_COOKIE } from '../lib/auth.ts';
import { withTenant } from '../db/client.ts';

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(1).max(200) });

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { sql, config } = app.deps;

  app.post('/login', { config: { rateLimit: { max: 10 * config.RATE_LIMIT_FACTOR, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { email, password } = loginSchema.parse(req.body);
    const [u] = await sql`SELECT * FROM auth_find_user(${email})`;
    // always run the hash check so response time does not reveal whether the email exists
    const valid = await verifyPassword(password, u?.passwordHash ?? DUMMY_HASH);
    if (!u || !valid || !u.active) throw new AppError(401, 'invalid_credentials', 'Email or password is incorrect');

    const token = randomToken();
    const expires = new Date(Date.now() + config.SESSION_TTL_HOURS * 3600_000);
    await withTenant(sql, u.tenantId, (tx) => tx`INSERT INTO sessions ${tx({ tokenHash: sha256(token), userId: u.userId, tenantId: u.tenantId, expiresAt: expires })}`);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      path: '/',
      expires,
    });
    req.log.info({ userId: u.userId, tenantId: u.tenantId }, 'staff login');
    return { ok: true };
  });

  app.post('/logout', async (req, reply) => {
    if (req.staff) await withTenant(sql, req.staff.tenantId, (tx) => tx`DELETE FROM sessions WHERE id = ${req.staff!.sessionId}`);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const s = requireStaff(req);
    const [tenant] = await withTenant(sql, s.tenantId, (tx) => tx`SELECT id, slug, name_fa, name_en, tagline_fa, tagline_en, city_fa, city_en FROM tenants`);
    return { user: { id: s.userId, fullName: s.fullName, email: s.email, role: s.role }, tenant };
  });
};
