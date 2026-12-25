import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
if (existsSync('../.env')) process.loadEnvFile('../.env');
if (
  process.env.LOCAL_SETUP !== 'true' ||
  !/^http:\/\/localhost:\d+$/.test(process.env.FRONTEND_ORIGIN || '')
)
  throw Error('Run against the local Compose stack only.');
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 240000,
  expect: { timeout: 20000 },
  use: {
    actionTimeout: 20000,
    baseURL: process.env.FRONTEND_ORIGIN,
    channel: process.env.CI ? 'chromium' : 'chrome',
    viewport: { width: 1440, height: 900 },
  },
});
