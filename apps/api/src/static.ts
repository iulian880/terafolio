import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import type { AppEnv } from './auth/session.js';

export function mountStatic(app: Hono<AppEnv>, root: string): void {
  const files = serveStatic({ root });
  const index = serveStatic({ root, path: 'index.html' });
  app.get('*', async (c, next) => {
    const path = c.req.path;
    if (path === '/api' || path.startsWith('/api/')) return next();
    c.header('Cache-Control', 'no-cache');
    if (path.startsWith('/assets/')) {
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
      return files(c, next);
    }
    return files(c, async () => {
      const result = await index(c, next);
      if (result) c.res = result;
    });
  });
}
