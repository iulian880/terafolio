import type { MiddlewareHandler } from 'hono';
import { publicPage } from '@terafolio/shared';
import type { Config } from '../config.js';

export const EXACT_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export function applySecurityHeaders(headers: Headers, config: Pick<Config, 'publicOrigin'>): void {
  headers.set('Content-Security-Policy', EXACT_CSP);
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('X-Frame-Options', 'DENY');
  if (config.publicOrigin.startsWith('https://')) {
    headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  }
}

export function securityHeaders(config: Pick<Config, 'publicOrigin'>): MiddlewareHandler {
  return async (c, next) => {
    await next();
    applySecurityHeaders(c.res.headers, config);
    // SPA navigation can begin on the sign-in screen. Keep public pages, the
    // proposal, and API responses out of the microphone permission scope.
    if (
      c.res.headers.get('Content-Type')?.includes('text/html') &&
      c.res.status === 200 &&
      !publicPage(c.req.path) &&
      !/^\/calendar\/(?:propunere|google)\/*$/i.test(c.req.path) &&
      /^\/(?:autentificare|inregistrare|recuperare|2fa-pierdut|deblocare|offline-prima-autentificare|documente-actualizate|astazi|biblioteca|dosare|protocoale|calendar|rapoarte|financiar|setari)(?:\/|$)/.test(
        c.req.path,
      )
    ) {
      c.res.headers.set(
        'Permissions-Policy',
        'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
      );
    }
    if (
      c.res.status >= 400 ||
      (!publicPage(c.req.path) &&
        (c.req.path.startsWith('/api') || c.res.headers.get('Content-Type')?.includes('text/html')))
    ) {
      c.res.headers.set('X-Robots-Tag', 'noindex, nofollow, nosnippet');
    }
  };
}
