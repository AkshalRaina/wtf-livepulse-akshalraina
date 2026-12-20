// Playwright E2E config. Tests run headless against the app started by
// `docker compose up` (http://localhost:3000). Run: cd frontend && npx playwright test
//
// Zero setup: on a fresh clone there is no node_modules yet, so `npx` runs a
// downloaded copy of Playwright. In that case this file installs the frontend's
// dependencies, re-runs the same command with the local Playwright, and exits.
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// (fileURLToPath instead of import.meta.dirname, which needs Node 20.11+)
const here = fs.realpathSync(path.dirname(fileURLToPath(import.meta.url)));
// Run Playwright's CLI through node itself, so this also works on Windows.
const localCli = path.join(here, 'node_modules', '@playwright', 'test', 'cli.js');
const playwright = (args) => spawnSync(process.execPath, [localCli, ...args], { cwd: here, stdio: 'inherit' });
const runningLocalCopy = fs.realpathSync(process.argv[1]).startsWith(here);

if (!runningLocalCopy) {
  if (!fs.existsSync(localCli)) {
    console.log('[e2e] First run: installing frontend dependencies (npm install)...');
    execSync('npm install --no-audit --no-fund --loglevel=error', { cwd: here, stdio: 'inherit' });
  }
  process.exit(playwright(process.argv.slice(2)).status ?? 1);
}

// Browser: Playwright's own Chromium if installed, else the Google Chrome already
// on the machine. If neither exists, download Chromium once.
const { defineConfig, chromium } = await import('@playwright/test');
const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const hasChrome = CHROME_PATHS.some((p) => fs.existsSync(p));
if (!fs.existsSync(chromium.executablePath()) && !hasChrome) {
  console.log('[e2e] No browser found: downloading Chromium (one time)...');
  playwright(['install', 'chromium']);
}
const useBundled = fs.existsSync(chromium.executablePath());

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1, // tests share one live database and simulator, so run them one at a time
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    headless: true,
    viewport: { width: 1280, height: 900 }, // the width the spec checks layouts at
    ...(useBundled ? {} : { channel: 'chrome' }),
  },
});
