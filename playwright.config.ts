import { defineConfig, devices } from '@playwright/test';

// Three projects (DESIGN.md 10.2): desktop with a mouse, and the iPad in both orientations with touch at
// device scale 2. The iPad projects run in WebKit, the engine Safari uses.
const ipad = devices['iPad Pro 11 landscape'];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: false },
    },
    {
      name: 'ipad-landscape',
      use: { ...ipad, browserName: 'webkit', viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true },
    },
    {
      name: 'ipad-portrait',
      use: { ...ipad, browserName: 'webkit', viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true },
    },
  ],
});
