import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, afterAll, it, expect } from 'vitest';
import { createTestApp, type TestApp } from './helpers/test-app.js';
import { mountStatic } from '../src/static.js';
import { EXACT_CSP } from '../src/security/headers.js';

let app: TestApp;
let dir: string;
let outside: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tf-fixture-'));
  outside = await mkdtemp(join(tmpdir(), 'tf-outside-'));
  await writeFile(join(outside, 'secret.txt'), 'top secret');
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<html lang="ro"></html>');
  await writeFile(join(dir, 'assets/app-abc123.js'), 'function app(){}');
  await writeFile(join(dir, 'sw.js'), '// worker');
  // A junction needs no admin rights on Windows and is a plain dir symlink elsewhere.
  await symlink(outside, join(dir, 'assets', 'leak'), 'junction');
  await symlink(outside, join(dir, 'leak'), 'junction');
  app = await createTestApp();
  mountStatic(app.app, dir);
});
afterAll(async () => {
  await app?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
  if (outside) await rm(outside, { recursive: true, force: true });
});

it.each(['/setari/profil', '/', '/index.html'])(
  'serves the SPA with exact CSP for %s',
  async (path) => {
    const res = await app.get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('Content-Security-Policy')).toBe(EXACT_CSP);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(await res.text()).toContain('lang="ro"');
  },
);
it('caches hashed assets immutably', async () => {
  const res = await app.get('/assets/app-abc123.js');
  expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  expect(await res.text()).toContain('function app');
});
it('requires revalidation of sw.js', async () => {
  const res = await app.get('/sw.js');
  expect(res.headers.get('Cache-Control')).toBe('no-cache');
  expect(await res.text()).toBe('// worker');
});
it.each(['/api/nope', '/api'])('preserves API 404 JSON at %s', async (path) => {
  const res = await app.get(path);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'not_found' });
});
it('does not cache a missing asset immutably', async () => {
  const res = await app.get('/assets/missing-zzz.js');
  expect(res.status).toBe(404);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
});
it.each(['/assets/leak/secret.txt', '/leak/secret.txt'])(
  'refuses files reached through a symlink out of dist at %s',
  async (path) => {
    const res = await app.get(path);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('top secret');
  },
);
