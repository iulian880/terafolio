import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Screenshots of every Phase 1 surface for the design finish review (not part of `pnpm test`).
const viewports = {
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 } },
} as const;
export default defineConfig({
  ...base,
  testDir: 'capture',
  testMatch: '**/*.capture.ts',
  timeout: 180000,
  projects: (['light', 'dark'] as const).flatMap((colorScheme) =>
    (['mobile', 'desktop'] as const).map((size) => ({
      name: size + '-' + colorScheme,
      use: { browserName: 'chromium' as const, colorScheme, ...viewports[size] },
    })),
  ),
});
