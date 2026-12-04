import { loadConfig } from './config.ts';
import { createSql } from './db/client.ts';
import { migrate } from './db/migrate.ts';
import { seed } from './db/seed.ts';
import { EventHub } from './lib/events.ts';
import { buildApp } from './app.ts';

const config = loadConfig();

// In containers the app can migrate (and seed an empty DB) on boot.
if (process.env.MIGRATE_ON_BOOT === 'true' && config.DATABASE_ADMIN_URL && config.APP_DB_PASSWORD) {
  await migrate(config.DATABASE_ADMIN_URL, config.APP_DB_PASSWORD);
  if (process.env.SEED_IF_EMPTY === 'true' && config.SEED_DEMO_PASSWORD) {
    const r = await seed(config.DATABASE_ADMIN_URL, { reset: false, demoPassword: config.SEED_DEMO_PASSWORD });
    console.log(r ? 'seeded demo data' : 'database already seeded');
  }
}

const sql = createSql(config.DATABASE_URL);
const hub = new EventHub();
await hub.start(sql);
const app = await buildApp({ config, sql, hub });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: config.PORT, host: config.HOST });
