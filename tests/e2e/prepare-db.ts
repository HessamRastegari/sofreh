import postgres from 'postgres';
import { migrate } from '../../src/server/db/migrate.ts';
import { seed } from '../../src/server/db/seed.ts';

// Creates, migrates and seeds the dedicated e2e database (run before the e2e server starts).
async function prepare() {
  const admin = process.env.E2E_DATABASE_ADMIN_URL ?? 'postgres://sofreh:sofreh_dev_only@127.0.0.1:5434/sofreh_e2e';
  const root = postgres(admin.replace(/\/[^/]+$/, '/sofreh'), { max: 1, onnotice: () => {} });
  const [exists] = await root`SELECT 1 FROM pg_database WHERE datname = 'sofreh_e2e'`;
  if (!exists) await root.unsafe('CREATE DATABASE sofreh_e2e');
  await root.end();
  await migrate(admin, 'app_dev_only', () => {});
  await seed(admin, { reset: true, demoPassword: 'e2e-demo-pass', seed: 7 });
}

prepare().catch((e) => { console.error(e); process.exit(1); });
