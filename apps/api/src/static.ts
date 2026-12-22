import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import type { AppEnv } from './auth/session.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * Returns false when the requested path resolves (after following symlinks)
 * to a location outside the dist root. A path that does not exist is "inside":
 * serveStatic then falls through to the SPA index or a 404 by itself.
 */
async function staysInsideRoot(rootReal: string, root: string, urlPath: string): Promise<boolean> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return false;
  }
  if (decoded.split(/[/\\]/).some((part) => part.toLowerCase() === '.vite')) return false;
  const candidate = resolve(join(root, decoded));
  let real: string;
  try {
    real = await realpath(candidate);
  } catch {
    return true;
  }
  const rel = relative(rootReal, real);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function mountStatic(app: Hono<AppEnv>, root: string): void {
  const files = serveStatic({ root });
  const index = serveStatic({ root, path: 'index.html' });
  let rootReal: Promise<string> | undefined;
  app.get('*', async (c, next) => {
    const path = c.req.path;
    if (path === '/api' || path.startsWith('/api/')) return next();
    rootReal ??= realpath(resolve(root));
    if (!(await staysInsideRoot(await rootReal, root, path))) {
      c.header('Cache-Control', 'no-store');
      return c.text('Not Found', 404);
    }
    c.header('Cache-Control', 'no-cache');
    if (path.startsWith('/assets/')) {
      const served = await files(c, async () => {});
      if (served) {
        served.headers.set('Cache-Control', IMMUTABLE);
        return served;
      }
      c.header('Cache-Control', 'no-store');
      return c.text('Not Found', 404);
    }
    return files(c, async () => {
      // Avoid soft 404s for arbitrary URLs. Only known client-side routes get the app shell.
      if (
        !/^\/(?:portal|login)\/?$/.test(path) &&
        !/^\/(?:autentificare|inregistrare|recuperare|2fa-pierdut|deblocare|offline-prima-autentificare|indisponibil|documente-actualizate|astazi|biblioteca|dosare|protocoale|calendar|rapoarte|financiar|setari)(?:\/|$)/.test(
          path,
        )
      ) {
        c.header('Cache-Control', 'no-store');
        c.res = c.text('Pagina nu a fost găsită.', 404);
        return;
      }
      const result = await index(c, next);
      if (result) c.res = result;
    });
  });
}
