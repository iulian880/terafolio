// A restore drill for the Windows/Funnel installation. No credentials or rows in output.
import { spawnSync } from 'node:child_process';
import { openSync, closeSync, statSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, basename, dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const source = 'terafolio-postgres';
const local = basename(dirname(fileURLToPath(import.meta.url))) === 'terafolio-server';
const dir = realpathSync(
  fileURLToPath(new URL(local ? './backups/' : '../terafolio-server/backups/', import.meta.url)),
);
const name = process.argv[2] ?? '';
if (!/^terafolio-\d{4}-\d{2}-\d{2}_\d{4,6}\.dump$/.test(name))
  throw Error('Provide a local backup file name');
const file = realpathSync(join(dir, name));
if (dirname(file) !== dir || basename(file) !== name || !statSync(file).isFile())
  throw Error('Invalid archive');
const token = () => randomBytes(24).toString('hex');
const container = 'terafolio-restore-' + token().slice(0, 12);
function run(args, step, stdin = 'ignore', env = process.env, output = 'pipe', bin = 'docker') {
  const result = spawnSync(bin, args, {
    windowsHide: true,
    env,
    stdio: [stdin, output, 'pipe'],
    encoding: 'utf8',
    timeout: 300000,
  });
  if (result.status !== 0) throw Error('Failed: ' + step);
  return result.stdout?.trim();
}
const image = run(['inspect', '--format', '{{.Image}}', source], 'locate image');
if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw Error('Invalid image');
const id = run(
  [
    'run',
    '-d',
    '--rm',
    '--name',
    container,
    '--network',
    'none',
    '--log-driver',
    'none',
    '--tmpfs',
    '/var/lib/postgresql/data:rw,nosuid,nodev,size=2g',
    '--tmpfs',
    '/tmp',
    '-e',
    'POSTGRES_PASSWORD',
    '-e',
    'TERAFOLIO_APP_PASSWORD',
    image,
  ],
  'start isolated database',
  'ignore',
  { ...process.env, POSTGRES_PASSWORD: token(), TERAFOLIO_APP_PASSWORD: token() },
);
if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid drill container id');
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    await delay(500);
    // TCP becomes available after bootstrap has finished.
    if (
      spawnSync('docker', ['exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 4000,
      }).status === 0
    ) {
      ready = true;
      break;
    }
  }
  if (!ready) throw Error('Drill database did not start');
  // A backup names the role that owned the access rules on its day: dc_app before 2026-12-24
  // (docs/redenumire-terafolio.md). The one this image did not create has to exist as well.
  run(
    [
      'exec',
      id,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `do $$ declare role text; begin
         foreach role in array array['terafolio_app', 'dc_app'] loop
           if not exists (select from pg_roles where rolname = role) then
             execute format('create role %I', role);
           end if;
         end loop;
       end $$`,
    ],
    'prepare roles',
  );
  const input = openSync(file, 'r');
  try {
    run(
      [
        'exec',
        '-i',
        id,
        'pg_restore',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '--exit-on-error',
        '--single-transaction',
      ],
      'restore',
      input,
    );
  } finally {
    closeSync(input);
  }
  const valid = run(
    [
      'exec',
      id,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-XAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `select (select count(*)=2 from pg_class where oid in ('records'::regclass,'blobs'::regclass) and relrowsecurity)
 and not exists(select 1 from records r left join users u on r.user_id=u.id where u.id is null)
 and not exists(select 1 from blobs b left join users u on b.user_id=u.id where u.id is null)
 and exists(select 1 from drizzle.__drizzle_migrations)`,
    ],
    'restore checks',
  );
  if (valid !== 't') throw Error('Invalid restored schema');
  console.log('Isolated restore, access policies and ownership checks passed.');
} finally {
  run(['rm', '-f', '-v', id], 'dispose of isolated database');
}

// Optional second copy, CMS envelope for a certificate whose private key stays off this host.
const { TERAFOLIO_BACKUP_SECONDARY, TERAFOLIO_BACKUP_CERT } = process.env;
if (TERAFOLIO_BACKUP_SECONDARY || TERAFOLIO_BACKUP_CERT) {
  if (!TERAFOLIO_BACKUP_SECONDARY || !TERAFOLIO_BACKUP_CERT)
    throw Error('Set both secondary directory and certificate');
  const folder = realpathSync(TERAFOLIO_BACKUP_SECONDARY);
  if (folder === dir) throw Error('Expected separate destination');
  const dest = join(folder, name + '.cms');
  const pending = dest + '.' + token() + '.tmp';
  const out = openSync(pending, 'wx', 0o600);
  try {
    try {
      run(
        [
          'cms',
          '-encrypt',
          '-aes-256-gcm',
          '-binary',
          '-outform',
          'DER',
          '-in',
          file,
          resolve(TERAFOLIO_BACKUP_CERT),
        ],
        'encrypt copy',
        'ignore',
        process.env,
        out,
        process.env.TERAFOLIO_OPENSSL ?? 'openssl',
      );
    } finally {
      closeSync(out);
    }
    if (statSync(pending).size <= statSync(file).size) throw Error('Secondary file too small');
    linkSync(pending, dest);
    console.log('Secondary encrypted archive written.');
  } finally {
    unlinkSync(pending);
  }
}
