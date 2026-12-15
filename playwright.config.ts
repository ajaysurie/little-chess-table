import { defineConfig, devices } from '@playwright/test';

// Keep the fixed desktop/iPad size assertions separate from phone touch checks.
const mobile = /mobile\.spec\.ts$/;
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
      testIgnore: mobile,
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: false },
    },
    {
      testIgnore: mobile,
      name: 'ipad-landscape',
      use: { ...ipad, browserName: 'webkit', viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true },
    },
    {
      testIgnore: mobile,
      name: 'ipad-portrait',
      use: { ...ipad, browserName: 'webkit', viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true },
    },
    {
      // Match the initial screen so a resize to 390x844 emits a viewport change in WebKit.
      name: 'iphone',
      testMatch: mobile,
      use: { ...devices['iPhone 14'], browserName: 'webkit', screen: { width: 390, height: 664 }, viewport: { width: 390, height: 664 } },
    },
    {
      name: 'android',
      testMatch: mobile,
      use: { ...devices['Pixel 5'], browserName: 'chromium', viewport: { width: 360, height: 740 } },
    },
  ],
});
