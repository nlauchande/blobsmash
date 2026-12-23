import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'checks',
  // Not *.test.* or *.spec.*, and not TypeScript, so the repo's Vitest and tsc runs never pick these up.
  testMatch: '**/*.checks.mjs',
  outputDir: process.env.CHECKS_OUT ?? join(import.meta.dirname, '.out', 'artifacts'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['./lib/reporter.mjs']],
  use: { locale: 'en-US', timezoneId: 'UTC', trace: 'off', viewport: { width: 1280, height: 900 }, actionTimeout: 20_000 },
  projects: ['chromium', 'firefox', 'webkit'].map((name) => ({ name, use: { browserName: name } })),
});
