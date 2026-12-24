import { build } from 'vite';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Render the actual React screens without opening a browser, a vault or a DB.
const outDir = 'node_modules/.cache/terafolio-ssr';
await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: ['@terafolio/shared'] },
  build: { ssr: 'src/prerender.tsx', outDir, emptyOutDir: true },
});
const { prerender } = await import(pathToFileURL(join(outDir, 'prerender.js')).href);
const pages = prerender();
const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'));
const template = await readFile('dist/index.html', 'utf8');
for (const page of Object.values(pages)) {
  const key =
    page.css === 'landing'
      ? 'src/features/landing/LandingScreen.tsx'
      : 'src/features/legal/LegalScreen.tsx';
  const css = new Set();
  const seen = new Set();
  function visit(id) {
    if (seen.has(id)) return;
    seen.add(id);
    const chunk = manifest[id];
    if (!chunk) throw new Error('Missing public chunk ' + id);
    for (const name of chunk.imports ?? []) visit(name);
    for (const path of chunk.css ?? []) if (!template.includes('/' + path)) css.add(path);
  }
  visit(key);
  const styles = [...css].map((path) => '<link rel="stylesheet" href="/' + path + '">').join('');
  const html = template
    .replace(/<meta\s+(?:name="(?:robots|description)"|property="og:[^"]+")\s+[^>]*>/g, '')
    .replace('<title>Terafolio</title>', () => page.head)
    .replace('</head>', () => styles + '</head>')
    .replace('<div id="root"></div>', () => '<div id="root">' + page.body + '</div>');
  if (!html.includes('<h1') || html.includes('noindex') || !html.includes('rel="canonical"'))
    throw new Error('Invalid public HTML');
  page.html = html;
  delete page.head;
  delete page.body;
  delete page.css;
}
await writeFile('dist/.vite/terafolio.json', JSON.stringify(pages));
