import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FONT_DIRS = [
  path.join(rootDir, 'apps', 'web', 'src', 'assets', 'fonts'),
  path.join(rootDir, 'apps', 'web', 'src', 'pdf', 'fonts'),
];

const PDF_FONTS_DIR = path.join(rootDir, 'apps', 'web', 'src', 'pdf', 'fonts');

const FONT_EXTENSIONS = new Set(['.ttf', '.woff2']);

const ROMANIAN_CODEPOINTS = [
  [0x0219, '\u0219'], // ș
  [0x021b, '\u021b'], // ț
  [0x0218, '\u0218'], // Ș
  [0x021a, '\u021a'], // Ț
  [0x0103, '\u0103'], // ă
  [0x00e2, '\u00e2'], // â
  [0x00ee, '\u00ee'], // î
  [0x0102, '\u0102'], // Ă
  [0x00c2, '\u00c2'], // Â
  [0x00ce, '\u00ce'], // Î
];

const BASIC_LATIN_SANITY = [
  [0x0041, 'A'],
  [0x0061, 'a'],
  [0x0030, '0'],
  [0x0039, '9'],
];

function collectFontFiles() {
  const files = [];

  for (const dirPath of FONT_DIRS) {
    if (!existsSync(dirPath)) {
      continue;
    }

    const entries = readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (FONT_EXTENSIONS.has(ext)) {
        files.push(path.join(dirPath, entry.name));
      }
    }
  }

  return files;
}

function formatCodePoint(cp, label) {
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')} (${label})`;
}

const fontFiles = collectFontFiles();

if (fontFiles.length === 0) {
  process.stderr.write(
    'No .ttf or .woff2 font files found in apps/web/src/assets/fonts or apps/web/src/pdf/fonts.\n',
  );
  process.exit(1);
}

let hasErrors = false;

for (const filePath of fontFiles) {
  const relativePath = path.relative(rootDir, filePath).split(path.sep).join('/');
  const errors = [];

  try {
    const raw = readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.ttf' && path.dirname(filePath) === PDF_FONTS_DIR) {
      const sfntVersion = raw.length >= 4 ? raw.readUInt32BE(0) : 0;
      if (sfntVersion !== 0x00010000) {
        errors.push(
          `expected static TrueType sfntVersion 0x00010000, got 0x${sfntVersion.toString(16).padStart(8, '0')}`,
        );
      }
    }

    const font = openSync(filePath);
    if ('fonts' in font) {
      errors.push('font collections are not supported; provide a single font file');
    } else {
      if (ext === '.ttf' && path.dirname(filePath) === PDF_FONTS_DIR) {
        const axes = Object.keys(font.variationAxes ?? {});
        if (axes.length > 0) {
          errors.push(`variable font not allowed for PDF (${axes.join(', ')})`);
        }
      }

      const missingRomanian = ROMANIAN_CODEPOINTS.filter(([cp]) => !font.hasGlyphForCodePoint(cp));
      if (missingRomanian.length > 0) {
        errors.push(
          `missing Romanian glyphs: ${missingRomanian.map(([cp, ch]) => formatCodePoint(cp, ch)).join(', ')}`,
        );
      }

      const missingBasic = BASIC_LATIN_SANITY.filter(([cp]) => !font.hasGlyphForCodePoint(cp));
      if (missingBasic.length > 0) {
        errors.push(
          `missing basic Latin glyphs: ${missingBasic.map(([cp, ch]) => formatCodePoint(cp, ch)).join(', ')}`,
        );
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  if (errors.length > 0) {
    hasErrors = true;
    process.stderr.write(`FAIL ${relativePath}: ${errors.join('; ')}\n`);
  } else {
    process.stdout.write(`OK ${relativePath}\n`);
  }
}

if (hasErrors) {
  process.exit(1);
}
