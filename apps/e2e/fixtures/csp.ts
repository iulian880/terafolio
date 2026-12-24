import { test as base, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
export { expect };
export const test = base.extend<{ csp: (page: Page) => Promise<void> }>({
  csp: [
    async ({ page }, use) => {
      // Pe o instanță externă (Docker) baza nu e publicată; limitele se golesc doar prin
      // `docker exec`, dacă TERAFOLIO_E2E_PG_CONTAINER numește containerul PostgreSQL.
      const pgContainer = process.env.TERAFOLIO_E2E_PG_CONTAINER;
      if (process.env.TERAFOLIO_E2E_BASE_URL && pgContainer) {
        execFileSync('docker', [
          'exec',
          pgContainer,
          'psql',
          '-U',
          'postgres',
          '-d',
          'postgres',
          '-qc',
          'TRUNCATE rate_limits',
        ]);
      } else if (!process.env.TERAFOLIO_E2E_BASE_URL) {
        const db = new pg.Client({
          host: '127.0.0.1',
          port: process.env.TERAFOLIO_WEBKIT === '1' ? 54339 : 54330,
          user: 'postgres',
          database: 'postgres',
          password: process.env.TERAFOLIO_E2E_ADMIN,
        });
        await db.connect();
        try {
          await db.query('TRUNCATE rate_limits');
        } finally {
          await db.end();
        }
      }
      const problems: string[] = [];
      async function observe(p: Page) {
        await p.exposeFunction('reportCsp', (directive: string) =>
          problems.push('CSP ' + directive),
        );
        await p.addInitScript(() =>
          document.addEventListener('securitypolicyviolation', (e) => {
            (window as unknown as { reportCsp: (s: string) => void }).reportCsp(
              e.effectiveDirective,
            );
          }),
        );
        p.on('pageerror', (e) => problems.push(e.name + ' ' + e.message.slice(0, 100)));
        p.on('console', (m) => {
          if (m.type() !== 'error') return;
          // Chromium reports expected HTTP rejections and simulated offline resource failures as console errors.
          if (
            m.text().startsWith('Failed to load resource:') &&
            /\/(api|sw\.js)/.test(m.location().url) &&
            /401|400|403|ERR_INTERNET_DISCONNECTED/.test(m.text())
          )
            return;
          problems.push(m.text().slice(0, 180));
        });
      }
      await observe(page);
      await use(observe);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
