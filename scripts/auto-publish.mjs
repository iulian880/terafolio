#!/usr/bin/env node
// Publishes main on the Windows/Funnel installation, only when its CI run passed.
// Order: CI check, backup, build, start, smoke test. Any failure after the build brings back the
// previous images and the previous commit. Run by the scheduled task from deploy/windows.
//   node scripts/auto-publish.mjs            one check, publishes when there is something new
//   node scripts/auto-publish.mjs --dry-run  only says what it would do
// The log holds step names, commits and exit codes, never command output, so no secret gets in.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = 'iulian880/terafolio';
const COMMIT = /^[0-9a-f]{40}$/;
const IMAGE = /^sha256:[0-9a-f]{64}$/;
/** Container → the tag Compose starts it from. */
const IMAGES = {
  'terafolio-api': 'dosare-clienti-api:prod',
  'terafolio-caddy': 'dosare-clienti-caddy:funnel',
  'terafolio-postgres': 'dosare-clienti-postgres:funnel',
};
const previous = (tag) => tag.slice(0, tag.indexOf(':')) + ':inainte';
const COMPOSE = [
  'compose',
  '-f',
  'docker-compose.prod.yml',
  '-f',
  'docker-compose.funnel.yml',
  '--env-file',
  'dosare-clienti-server/.env',
  '-p',
  'terafolio',
];
const MINUTE = 60_000;
const LOG_LIMIT = 1_000_000;
const LOCK_MAX_AGE = 2 * 60 * MINUTE;

class StepError extends Error {}

/** Runs one check. `deps` is replaced in tests. Returns what happened, as a word. */
export async function autoPublish(deps, { dryRun = false } = {}) {
  const { run, state, wait } = deps;
  // A log or state file that is locked must never stop a rollback.
  const optional = (work) => {
    try {
      work();
    } catch {
      // Nothing else to do: the outcome is also in the task's exit code.
    }
  };
  const log = (message) => optional(() => deps.log(message));
  const attempt = (command, args, timeout = MINUTE) => run(command, args, timeout);
  const must = (step, command, args, timeout) => {
    const result = attempt(command, args, timeout);
    if (result.status !== 0) throw new StepError(`${step} (cod ${result.status ?? 'oprit'})`);
    return result.stdout.trim();
  };
  const git = (step, ...args) => must(step, 'git', args, 5 * MINUTE);

  if (git('citirea ramurii', 'rev-parse', '--abbrev-ref', 'HEAD') !== 'main') {
    log('Sar peste: folderul nu este pe ramura main.');
    return 'skipped';
  }

  const smoke = async (origin) => {
    for (let tries = 1; ; tries++) {
      const result = attempt(process.execPath, ['scripts/smoke-docker.mjs', origin], MINUTE);
      if (result.status === 0) return;
      if (tries === 6) throw new StepError('smoke test');
      await wait(10_000);
    }
  };
  /** Undoes an attempt. It stays recorded until this works, so the next check can repeat it. */
  const rollBack = async ({ pending, ...rest }) => {
    const { target, before, images, origin } = pending;
    try {
      for (const { id, tag } of images) must('refacerea imaginii', 'docker', ['tag', id, tag]);
      // --keep refuses instead of losing local changes.
      git('revenirea codului', 'reset', '--keep', before);
      must('repornirea', 'docker', [...COMPOSE, 'up', '-d', '--no-build'], 10 * MINUTE);
      await smoke(origin);
    } catch (error) {
      log(
        `ATENȚIE: revenirea a eșuat la ${reason(error)}. Încerc din nou la verificarea următoare.`,
      );
      return 'rollback-failed';
    }
    optional(() => state.write({ ...rest, failed: target }));
    log(`Versiunea ${before.slice(0, 7)} funcționează din nou. Baza de date nu a fost restaurată.`);
    return 'rolled-back';
  };

  // The computer stopped during a publish, or the rollback did not work last time.
  const { pending, ...known } = state.read();
  if (pending) {
    const now = git('citirea versiunii locale', 'rev-parse', 'HEAD');
    if (now === pending.target || now === pending.before) {
      log(`Publicarea versiunii ${pending.target.slice(0, 7)} a rămas neterminată. Revin.`);
      return dryRun ? 'would-roll-back' : rollBack({ ...known, pending });
    }
    log('Publicarea neterminată a fost rezolvată manual între timp.');
    if (!dryRun) state.write(known);
  }
  // Untracked files count too: the image is built from the whole folder.
  const hasLocalChanges = () =>
    git('citirea stării', 'status', '--porcelain', '--untracked-files=normal') !== '';
  const skipLocalChanges = () => {
    log('Sar peste: există modificări locale nesalvate sau fișiere noi.');
    return 'skipped';
  };
  if (hasLocalChanges()) return skipLocalChanges();
  git('git fetch', 'fetch', '--no-tags', 'origin', 'main');
  const target = git('citirea main', 'rev-parse', 'refs/remotes/origin/main');
  const before = git('citirea versiunii locale', 'rev-parse', 'HEAD');
  if (!COMMIT.test(target) || !COMMIT.test(before)) throw new StepError('commit nevalid');

  if (target === known.published) return 'current';
  // A commit that failed once is not tried again; the next commit is.
  if (target === known.failed) return 'failed-before';
  if (attempt('git', ['merge-base', '--is-ancestor', before, target]).status !== 0) {
    log('Sar peste: versiunea locală are commituri care nu sunt pe main.');
    return 'skipped';
  }

  // Same credentials as git, so it also works after the repository becomes private.
  const ci = must('citirea CI', 'gh', [
    'api',
    `repos/${REPO}/actions/workflows/verify.yml/runs?branch=main&event=push&head_sha=${target}&per_page=1`,
    '--jq',
    '.workflow_runs[0] | "\\(.head_sha) \\(.status) \\(.conclusion)"',
  ]);
  if (ci !== `${target} completed success`) {
    if (ci.startsWith(`${target} completed`) && known.refused !== target) {
      log(`Nu public ${target.slice(0, 7)}: CI nu a trecut.`);
      if (!dryRun) state.write({ ...known, refused: target });
    }
    return 'waiting-for-ci';
  }
  if (dryRun) {
    log(`Probă: aș publica ${target.slice(0, 7)} în locul ${before.slice(0, 7)}.`);
    return 'would-publish';
  }

  log(`Public ${target.slice(0, 7)} în locul ${before.slice(0, 7)}.`);
  // Nothing has changed until here, so a failed preparation needs no rollback.
  const running = Object.entries(IMAGES).map(([container, tag]) => {
    const id = must('citirea imaginii ' + container, 'docker', [
      'inspect',
      '--format',
      '{{.Image}}',
      container,
    ]);
    if (!IMAGE.test(id)) throw new StepError('imagine nevalidă pentru ' + container);
    return { id, tag };
  });
  const origin = must('citirea adresei', 'docker', [
    'exec',
    'terafolio-api',
    'printenv',
    'PUBLIC_ORIGIN',
  ]);
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin)) throw new StepError('adresă publică nevalidă');
  // Includes a trial restore of the new archive.
  must(
    'backup',
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      'dosare-clienti-server/backup.ps1',
    ],
    15 * MINUTE,
  );
  log('Backup făcut și verificat.');
  // The backup takes a while, and somebody may work in this folder meanwhile.
  if (hasLocalChanges()) return skipLocalChanges();
  for (const { id, tag } of running)
    must('păstrarea imaginii', 'docker', ['tag', id, previous(tag)]);

  // Before the first change, so a power cut from here on is undone by the next check.
  const started = { ...known, pending: { target, before, images: running, origin } };
  state.write(started);
  try {
    git('git merge', 'merge', '--ff-only', target);
    // The site stays up while the images are built.
    must('construirea', 'docker', [...COMPOSE, 'build'], 30 * MINUTE);
    if (hasLocalChanges()) throw new StepError('construire: folderul s-a schimbat între timp');
    must('pornirea', 'docker', [...COMPOSE, 'up', '-d', '--no-build'], 10 * MINUTE);
    await smoke(origin);
    state.write({ published: target });
  } catch (error) {
    log(`Eroare la ${reason(error)}. Revin la ${before.slice(0, 7)}.`);
    return rollBack(started);
  }
  log(`Publicat: ${target.slice(0, 7)}. Smoke testul a trecut.`);
  return 'published';
}

/** Only our own messages reach the log; anything else is reduced to its error code. */
function reason(error) {
  return error instanceof StepError
    ? error.message
    : `un pas neașteptat (${error?.code ?? 'fără cod'})`;
}

function systemDeps(root) {
  const server = join(root, 'dosare-clienti-server');
  if (!existsSync(join(server, 'backup.ps1'))) throw Error('Lipsește dosare-clienti-server');
  const logs = join(server, 'logs');
  mkdirSync(logs, { recursive: true });
  const logFile = join(logs, 'auto-publish.log');
  const stateFile = join(server, 'auto-publish.json');
  return {
    lockFile: join(server, 'auto-publish.lock'),
    run(command, args, timeout) {
      const { status, stdout } = spawnSync(command, args, {
        cwd: root,
        encoding: 'utf8',
        // Nobody is there to answer a sign-in window: fail and write it in the log instead.
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout,
        windowsHide: true,
      });
      return { status, stdout: stdout ?? '' };
    },
    state: {
      read: () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}),
      // Renamed into place, so a power cut cannot leave half a file.
      write(value) {
        writeFileSync(stateFile + '.tmp', JSON.stringify(value, null, 2) + '\n', { flush: true });
        renameSync(stateFile + '.tmp', stateFile);
      },
    },
    log(message) {
      if (existsSync(logFile) && statSync(logFile).size > LOG_LIMIT)
        renameSync(logFile, logFile + '.1');
      const line = `${new Date().toLocaleString('sv-SE')} ${message}\n`;
      appendFileSync(logFile, line);
      process.stdout.write(line);
    },
    wait: delay,
  };
}

function isRunning(pid) {
  try {
    process.kill(pid, 0); // Signal 0 only asks whether the process exists.
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** One check at a time. A lock left by a crash is ignored, at the latest after two hours. */
export async function withLock(file, work) {
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'));
    const isOld = Date.now() - statSync(file).mtimeMs > LOCK_MAX_AGE;
    if (isOld || (pid > 0 && !isRunning(pid))) rmSync(file);
  }
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return 'locked';
    throw error;
  }
  try {
    return await work();
  } finally {
    rmSync(file, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const deps = systemDeps(resolve(fileURLToPath(new URL('..', import.meta.url))));
  const dryRun = process.argv.includes('--dry-run');
  try {
    const outcome = await withLock(deps.lockFile, () => autoPublish(deps, { dryRun }));
    if (dryRun) console.log('Rezultat: ' + outcome);
    if (outcome === 'rolled-back' || outcome === 'rollback-failed') process.exitCode = 1;
  } catch (error) {
    deps.log(`Oprit înainte de publicare: ${reason(error)}. Site-ul nu a fost schimbat.`);
    process.exitCode = 1;
  }
}
