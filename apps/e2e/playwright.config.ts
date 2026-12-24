import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';
process.env.TERAFOLIO_E2E_ADMIN ??= randomBytes(32).toString('base64url');
// TERAFOLIO_E2E_BASE_URL rulează testele pe o instanță deja pornită (de ex. containerul Docker);
// atunci nu se mai pornește serverul local, iar emailurile se citesc din Mailpit (TERAFOLIO_E2E_MAILPIT).
const external = process.env.TERAFOLIO_E2E_BASE_URL;
const localTls = !external && process.env.TERAFOLIO_WEBKIT === '1';
const baseURL = external ?? (localTls ? 'https://localhost:8791' : 'http://localhost:8787');
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 65000,
  expect: { timeout: 8000 },
  use: {
    baseURL,
    ignoreHTTPSErrors: localTls,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    actionTimeout: 9000,
  },
  projects: [
    ...(process.env.TERAFOLIO_WEBKIT === '1'
      ? [
          {
            name: 'webkit-mobile',
            use: {
              browserName: 'webkit' as const,
              viewport: { width: 375, height: 812 },
              isMobile: true,
              hasTouch: true,
            },
          },
        ]
      : []),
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
  webServer: external
    ? undefined
    : {
        ignoreHTTPSErrors: localTls,
        command: 'node server.mjs',
        url: baseURL + '/api/healthz',
        timeout: 45000,
        reuseExistingServer: false,
        gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      },
});
