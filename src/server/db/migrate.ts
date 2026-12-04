// Applies db/migrations/*.sql in order (each in its own transaction), then
// (re)provisions the runtime role `sofreh_app`, which is NOT the table owner
// and has no BYPASSRLS, so Row-Level Security applies to every request.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postgres from 'postgres';
import { one } from './client.ts';

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../db/migrations');
const MIGRATIONS_DIR_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../db/migrations');

export async function migrate(adminUrl: string, appPassword: string, log: (m: string) => void = console.log): Promise<void> {
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    // serialize concurrent migrators (e.g. two containers starting at once)
    await sql`SELECT pg_advisory_lock(727274)`;
    const dir = await readdir(MIGRATIONS_DIR).then(() => MIGRATIONS_DIR, () => MIGRATIONS_DIR_DIST);
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    const applied = new Set((await sql<{ name: string }[]>`SELECT name FROM schema_migrations`).map((r) => r.name));
    for (const f of files) {
      if (applied.has(f)) continue;
      const body = await readFile(path.join(dir, f), 'utf8');
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`INSERT INTO schema_migrations (name) VALUES (${f})`;
      });
      log(`applied ${f}`);
    }

    const [role] = await sql`SELECT 1 FROM pg_roles WHERE rolname = 'sofreh_app'`;
    // password is passed as a literal via format(%L) to avoid any injection
    const { stmt } = one(await sql<{ stmt: string }[]>`
      SELECT format(${role ? 'ALTER ROLE sofreh_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD %L' : 'CREATE ROLE sofreh_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD %L'}, ${appPassword}::text) AS stmt`);
    await sql.unsafe(stmt!);
    const { db } = one(await sql<{ db: string }[]>`SELECT current_database() AS db`);
    await sql.unsafe(`
      GRANT CONNECT ON DATABASE "${db!.replace(/"/g, '""')}" TO sofreh_app;
      GRANT USAGE ON SCHEMA public TO sofreh_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sofreh_app;
      REVOKE ALL ON tenants, schema_migrations FROM sofreh_app;
      GRANT SELECT ON tenants TO sofreh_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sofreh_app;
      REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO sofreh_app;
    `);
    log('runtime role sofreh_app provisioned');
    await sql`SELECT pg_advisory_unlock(727274)`;
  } finally {
    await sql.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const appPassword = process.env.APP_DB_PASSWORD;
  if (!adminUrl || !appPassword) {
    console.error('DATABASE_ADMIN_URL and APP_DB_PASSWORD are required');
    process.exit(1);
  }
  migrate(adminUrl, appPassword).catch((e) => {
    console.error('migration failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
