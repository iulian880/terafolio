import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = path.join(rootDir, 'scripts', 'check-diacritics.mjs');
const sharedSrcDir = path.join(rootDir, 'packages', 'shared', 'src');
const tmpFile = path.join(sharedSrcDir, '__tmp__.ts');

test('check-diacritics exits 1 and reports filename:line on cedilla characters', () => {
  mkdirSync(sharedSrcDir, { recursive: true });
  writeFileSync(
    tmpFile,
    `export const ok = 'a\u0219a';\nexport const bad1 = 'a\u015fa';\nexport const bad2 = '\u0163\u015e\u0162';\n`,
    'utf8',
  );

  try {
    const res = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    assert.equal(res.status, 1, `expected exit code 1, got ${res.status}; stderr=${res.stderr}`);
    assert.match(res.stderr, /packages\/shared\/src\/__tmp__\.ts:2/);
    assert.match(res.stderr, /packages\/shared\/src\/__tmp__\.ts:3/);
    assert.doesNotMatch(res.stderr, /packages\/shared\/src\/__tmp__\.ts:1/);
  } finally {
    rmSync(tmpFile, { force: true });
  }
});

test('check-diacritics exits 0 when only valid comma-below diacritics are present', () => {
  mkdirSync(sharedSrcDir, { recursive: true });
  writeFileSync(tmpFile, `export const good = 'a\u0219a \u021ba \u0218 \u021A';\n`, 'utf8');

  try {
    const res = spawnSync(process.execPath, [scriptPath], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `expected exit code 0, got ${res.status}; stderr=${res.stderr}`);
    assert.equal(res.stderr, '');
  } finally {
    rmSync(tmpFile, { force: true });
  }
});
