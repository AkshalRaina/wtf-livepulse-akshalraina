// Playwright E2E config. Tests run headless against the app started by
// `docker compose up` (http://localhost:3000). Run: cd frontend && npx playwright test
import fs from 'node:fs';
import { defineConfig, chromium } from '@playwright/test';

// Use Playwright's own Chromium if it is installed; otherwise fall back to the
// Google Chrome already on the machine, so no browser download is needed.
const hasBundledChromium = fs.existsSync(chromium.executablePath());

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1, // tests share one live database and simulator, so run them one at a time
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    headless: true,
    viewport: { width: 1280, height: 900 }, // the width the spec checks layouts at
    ...(hasBundledChromium ? {} : { channel: 'chrome' }),
  },
});
