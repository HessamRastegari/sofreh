import { defineConfig } from '@playwright/test';

const PORT = 8091;
const ADMIN = process.env.E2E_DATABASE_ADMIN_URL ?? 'postgres://sofreh:sofreh_dev_only@127.0.0.1:5434/sofreh_e2e';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`,
    channel: process.env.E2E_CHANNEL ?? 'chrome', // uses the locally installed Chrome
    trace: 'retain-on-failure',
  },
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'tsx tests/e2e/prepare-db.ts && npm run build:web && tsx src/server/main.ts',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: 'development',
      PORT: String(PORT),
      DATABASE_URL: ADMIN.replace(/\/\/[^@]+@/, '//sofreh_app:app_dev_only@'),
      PUBLIC_ORIGIN: `http://127.0.0.1:${PORT}`,
      DEMO_MODE: 'true',
      SEED_DEMO_PASSWORD: 'e2e-demo-pass',
      LOG_LEVEL: 'warn',
    },
  },
});
