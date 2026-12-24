#!/usr/bin/env node
// Smoke test pentru o instanță pornită în Docker (dev sau producție).
// Folosire: node scripts/smoke-docker.mjs <baseUrl>
//   ex.: node scripts/smoke-docker.mjs http://localhost:8787
//        NODE_TLS_REJECT_UNAUTHORIZED=0 node scripts/smoke-docker.mjs https://localhost  (doar local)
// Iese cu cod nenul la prima abatere. Nu trimite date reale: doar un email inexistent la prelogin.
import { readFile } from 'node:fs/promises';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Folosire: node scripts/smoke-docker.mjs <baseUrl>');
  process.exit(2);
}

// Sursa unică a CSP-ului este API-ul; o citim din cod ca să nu existe două copii.
const headersSrc = await readFile(
  new URL('../apps/api/src/security/headers.ts', import.meta.url),
  'utf8',
);
const cspMatch = /export const EXACT_CSP =\s*"([^"]+)"/.exec(headersSrc);
if (!cspMatch) {
  console.error('FAIL: nu am găsit EXACT_CSP în apps/api/src/security/headers.ts');
  process.exit(1);
}
const EXACT_CSP = cspMatch[1];

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function expectHeader(res, name, expected, where) {
  const value = res.headers.get(name);
  if (value === null) fail(`${where}: lipsește antetul ${name}`);
  if (expected !== undefined && value !== expected)
    fail(`${where}: ${name} = ${JSON.stringify(value)}, așteptat ${JSON.stringify(expected)}`);
}

function expectSecurityHeaders(res, where) {
  expectHeader(res, 'Content-Security-Policy', EXACT_CSP, where);
  expectHeader(res, 'X-Content-Type-Options', 'nosniff', where);
  expectHeader(res, 'Referrer-Policy', 'no-referrer', where);
  expectHeader(res, 'Permissions-Policy', undefined, where);
  expectHeader(res, 'Cross-Origin-Opener-Policy', 'same-origin', where);
  if (base.startsWith('https://')) {
    const hsts = res.headers.get('Strict-Transport-Security') ?? '';
    if (!/max-age=\d+/.test(hsts)) fail(`${where}: lipsește HSTS pe HTTPS`);
  }
}

const health = await fetch(`${base}/api/healthz`);
if (health.status !== 200) fail(`GET /api/healthz = ${health.status}`);
expectSecurityHeaders(health, 'GET /api/healthz');

const home = await fetch(`${base}/`);
if (home.status !== 200) fail(`GET / = ${home.status}`);
expectSecurityHeaders(home, 'GET /');
const html = await home.text();
if (!html.includes('<div id="root">')) fail('GET / nu conține <div id="root">');

const origin = new URL(base).origin;
const prelogin = await fetch(`${base}/api/auth/prelogin`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Terafolio-CSRF': '1' },
  body: JSON.stringify({ email: `smoke-${Date.now()}@example.invalid` }),
});
if (prelogin.status !== 200) fail(`POST /api/auth/prelogin = ${prelogin.status}`);
const body = await prelogin.json();
if (typeof body.kdfSalt !== 'string' || body.kdfSalt.length < 16)
  fail('POST /api/auth/prelogin nu a întors un kdfSalt');
if (body.kdfParams?.alg !== 'argon2id')
  fail('POST /api/auth/prelogin nu a întors kdfParams argon2id');

console.log(`OK ${base}`);
