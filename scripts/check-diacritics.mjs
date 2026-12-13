import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORBIDDEN_RE = /[\u015f\u0163\u015e\u0162]/;
const BINARY_EXTENSIONS = new Set([
  '.woff2',
  '.ttf',
  '.otf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.pdf',
  '.wasm',
]);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectFilesRecursively(dirPath, files) {
  if (!existsSync(dirPath)) {
    return;
  }

  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursively(fullPath, files);
    } else if (entry.isFile()) {
      if (BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }
      files.push(fullPath);
    }
  }
}

function collectTargetFiles() {
  const files = [];

  for (const group of ['apps', 'packages']) {
    const groupDir = path.join(rootDir, group);
    if (!existsSync(groupDir)) {
      continue;
    }

    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }

      const pkgDir = path.join(groupDir, entry.name);
      collectFilesRecursively(path.join(pkgDir, 'src'), files);

      if (group === 'apps') {
        const indexHtml = path.join(pkgDir, 'index.html');
        if (existsSync(indexHtml) && statSync(indexHtml).isFile()) {
          files.push(indexHtml);
        }
      }
    }
  }

  return files;
}

const violations = [];

for (const filePath of collectTargetFiles()) {
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const relativePath = path.relative(rootDir, filePath).split(path.sep).join('/');

  for (let i = 0; i < lines.length; i++) {
    if (FORBIDDEN_RE.test(lines[i])) {
      violations.push(`${relativePath}:${i + 1}`);
    }
  }
}

if (violations.length > 0) {
  process.stderr.write(`${violations.join('\n')}\n`);
  process.exit(1);
}
