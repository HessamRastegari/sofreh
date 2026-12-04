import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url(),
  DATABASE_ADMIN_URL: z.string().url().optional(),
  APP_DB_PASSWORD: z.string().min(8).optional(),
  PUBLIC_ORIGIN: z.string().url(),
  SEED_DEMO_PASSWORD: z.string().min(8).optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  ETA_AUTO_RETRAIN_EVERY: z.coerce.number().int().min(5).default(25),
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // multiplies every rate limit; tests raise it, production keeps 1
  RATE_LIMIT_FACTOR: z.coerce.number().min(1).default(1),
  // reverse-proxy hops in front of the app (production: cloudflared = 1). The
  // client IP is read this many entries from the right of X-Forwarded-For;
  // entries further left are client-controlled and ignored.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  // folder with the licensed subset WOFF2 fonts (git-ignored, added at image build)
  FONTS_DIR: z.string().default('private-assets/fonts'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // print only variable names, never values
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid or missing environment configuration: ${names}`);
  }
  return parsed.data;
}
