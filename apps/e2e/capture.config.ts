import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// UI review with synthetic data, separate from the functional tests.
const viewports = {
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 } },
} as const;
export default defineConfig({
  ...base,
  testDir: 'capture',
  testMatch: '**/*.capture.ts',
  timeout: 180000,
  projects: [
    ...(['light', 'dark'] as const).flatMap((colorScheme) =>
      (['mobile', 'desktop'] as const).map((size) => ({
        name: size + '-' + colorScheme,
        use: { browserName: 'chromium' as const, colorScheme, ...viewports[size] },
      })),
    ),
    ...(process.env.TERAFOLIO_EXTENDED
      ? [320, 768, 1024].map((width) => ({
          name: 'width-' + width,
          use: {
            browserName: 'chromium' as const,
            colorScheme: 'light' as const,
            isMobile: width < 1024,
            hasTouch: true,
            viewport: { width, height: 800 },
          },
        }))
      : []),
  ],
});
