import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { pageIds, PUBLIC_PAGES, type PageId } from '@terafolio/shared';
import type { AppEnv } from './auth/session.js';

type Page = { html: string; title: string; description: string };

export function mountDiscovery(app: Hono<AppEnv>, root: string, origin: string) {
  const base = new URL(origin).origin;
  const pages = JSON.parse(readFileSync(join(root, '.vite', 'terafolio.json'), 'utf8')) as Record<
    PageId,
    Page
  >;
  const urls = pageIds.map((id) => base + PUBLIC_PAGES[id]);
  const sitemap =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((url) => '  <url><loc>' + url + '</loc></url>').join('\n') +
    '\n</urlset>\n';
  const llms = [
    '# Terafolio',
    '',
    '> ' + pages.home.description,
    '',
    '## Prezentare și ghiduri',
    '',
    ...pageIds.map(
      (id, i) =>
        (id === 'terms' ? '\n## Documente publice\n\n' : '') +
        '- [' +
        pages[id].title +
        '](' +
        urls[i] +
        '): ' +
        pages[id].description,
    ),
    '',
  ].join('\n');
  // Search access is separate from permission to collect a training corpus.
  const robots = [
    'User-agent: GPTBot',
    'User-agent: ClaudeBot',
    'User-agent: CCBot',
    'Disallow: /',
    '',
    'User-agent: OAI-SearchBot',
    'User-agent: Claude-SearchBot',
    'User-agent: PerplexityBot',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /astazi',
    'Disallow: /biblioteca',
    'Disallow: /dosare/',
    'Disallow: /protocoale/',
    'Disallow: /setari',
    'Disallow: /calendar',
    'Disallow: /rapoarte',
    'Disallow: /financiar',
    '',
    'Sitemap: ' + base + '/sitemap.xml',
    '',
  ].join('\n');
  for (const id of pageIds) {
    const html = pages[id].html.replaceAll('https://terafolio.invalid', () => base);
    const routes = id === 'home' ? ['/', PUBLIC_PAGES[id]] : [PUBLIC_PAGES[id]];
    for (const path of routes) {
      app.get(path, (c) => {
        c.header('Cache-Control', 'no-cache');
        return c.html(html);
      });
    }
  }
  for (const [path, body] of [
    ['/robots.txt', robots],
    ['/sitemap.xml', sitemap],
    ['/llms.txt', llms],
  ] as const) {
    app.get(path, (c) =>
      c.body(body, 200, {
        'Content-Type':
          (path === '/sitemap.xml' ? 'application/xml' : 'text/plain') + '; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      }),
    );
  }
}
