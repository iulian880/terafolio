import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';
process.env.DC_E2E_ADMIN ??= randomBytes(32).toString('base64url');
const baseURL = 'http://localhost:8787';
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 65000,
  expect: { timeout: 8000 },
  use: { baseURL, trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 9000 },
  projects: [
    {
      name: 'chromium-mobile',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'chromium-desktop',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'node server.mjs',
    url: baseURL + '/api/healthz',
    timeout: 45000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
