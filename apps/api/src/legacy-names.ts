import type { Context } from 'hono';

/**
 * Names from before 2026-12-24, when everything internal was renamed to Terafolio. An installed
 * app runs its cached version until the user accepts the update, and a session cookie can live
 * for a year, so the server still understands them. Nothing new is ever written under these names.
 * When this file can go: docs/redenumire-terafolio.md.
 */
export const LEGACY_SESSION_COOKIE = '__Host-dc_session';
export const LEGACY_BLOB_IV_HEADER = 'X-DC-Blob-IV';

/** `X-Terafolio-<name>`, or what an app that has not been updated yet sends instead. */
export function appHeader(c: Context, name: 'User' | 'Blob-IV' | 'Blob-Kind'): string | undefined {
  return c.req.header(`X-Terafolio-${name}`) ?? c.req.header(`X-DC-${name}`);
}
