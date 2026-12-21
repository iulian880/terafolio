// Windows / Tailscale Funnel. Import the OAuth file without a host bind mount,
// CLI secrets, environment credentials, or network access in the importer.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const container = 'dosare-clienti-api-1';
const volume = 'dosare-clienti_calendar_config';
const path = '/run/terafolio/calendar';
const filename = 'google-calendar.json';
const source = new URL('../dosare-clienti-server/integrations/' + filename, import.meta.url);

function docker(args, input) {
  const result = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  if (result.status !== 0) throw Error('docker');
  return result.stdout.trim();
}

export function googleFile(data, origin) {
  const web = data?.web;
  const redirect = origin + '/calendar/google';
  if (
    !origin.startsWith('https://') ||
    new URL(origin).origin !== origin ||
    typeof web?.client_id !== 'string' ||
    web.client_id.length > 512 ||
    !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(web.client_id) ||
    typeof web.client_secret !== 'string' ||
    web.client_secret.length < 8 ||
    web.client_secret.length > 512 ||
    !Array.isArray(web.redirect_uris) ||
    !web.redirect_uris.includes(redirect)
  )
    throw Error('client');
  return JSON.stringify({
    web: { client_id: web.client_id, client_secret: web.client_secret, redirect_uris: [redirect] },
  });
}

const importer = `
const fs=require('node:fs');
const temp='/config/.tmp-'+require('node:crypto').randomUUID();
const data=fs.readFileSync(0);
fs.writeFileSync(temp,data,{mode:0o400,flag:'wx'});
try{
  fs.chownSync(temp,1000,1000);
  fs.renameSync(temp,'/config/google-calendar.json');
} catch(err) {
  fs.unlinkSync(temp);
  throw err;
}
`;

export function importArgs(image, target) {
  return [
    'run',
    '--rm',
    '--pull=never',
    '-i',
    '--read-only',
    '--network=none',
    '--cap-drop=ALL',
    '--cap-add=CHOWN',
    '--security-opt=no-new-privileges',
    '--user=0:0',
    '--mount',
    'type=volume,source=' + target + ',target=/config',
    '--entrypoint=node',
    image,
    '-e',
    importer,
  ];
}

function configure() {
  const raw = readFileSync(source, 'utf8');
  const mounts = JSON.parse(docker(['inspect', '--format', '{{json .Mounts}}', container]));
  if (
    !mounts.some((m) => m.Type === 'volume' && m.Name === volume && m.Destination === path && !m.RW)
  )
    throw Error('mount');
  const image = docker(['inspect', '--format', '{{.Image}}', container]);
  if (!/^sha256:[a-f0-9]{64}$/.test(image)) throw Error('image');
  const origin = docker(['exec', container, 'node', '-p', 'process.env.PUBLIC_ORIGIN']);
  const content = googleFile(JSON.parse(raw.replace(/^\uFEFF/, '')), origin);
  docker(importArgs(image, volume), content);
  docker([
    'exec',
    container,
    'node',
    '-e',
    "require('node:fs').accessSync(process.env.GOOGLE_CALENDAR_CONFIG,4)",
  ]);
  console.log('Configurația Google Calendar este disponibilă. Redeschide panoul Sincronizare.');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    configure();
  } catch (e) {
    console.error(
      e?.code === 'ENOENT'
        ? 'Lipsește dosare-clienti-server/integrations/google-calendar.json.'
        : 'Import nereușit. Verifică serviciul Funnel, fișierul OAuth web și adresa de redirecționare.',
    );
    process.exitCode = 1;
  }
}
