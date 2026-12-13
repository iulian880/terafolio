import type { MiddlewareHandler } from 'hono';
import type { Config } from '../config.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function requireSameOrigin(config: Pick<Config, 'publicOrigin'>): MiddlewareHandler {
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method.toUpperCase())) {
      await next();
      return;
    }

    const origin = c.req.header('origin');
    if (!origin || origin !== config.publicOrigin) {
      return c.json({ error: 'forbidden' }, 403);
    }

    await next();
  };
}
