import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** Takes the pictures of the README again, from the built app and an invented practice. */
export default defineConfig({
  ...base,
  testDir: 'capture/readme',
  testMatch: 'pictures.ts',
  timeout: 300_000,
  projects: [
    {
      name: 'readme',
      use: {
        browserName: 'chromium',
        actionTimeout: 15_000,
        // Dates in the native fields follow the language of the browser, not the page.
        launchOptions: { args: ['--lang=ro-RO'] },
      },
    },
  ],
});
