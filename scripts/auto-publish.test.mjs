import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autoPublish, withLock } from './auto-publish.mjs';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const image = (c) => 'sha256:' + c.repeat(64);
const SECRET = 'smtp-password-123';

/** A computer that runs OLD while main is at NEW. `fail` names the commands that fail. */
function computer({ ci = 'completed success', fail = () => false, state = {}, dirty = '' } = {}) {
  const calls = [];
  const logs = [];
  let head = OLD;
  let saved = state;
  const answers = {
    'git rev-parse --abbrev-ref HEAD': () => 'main',
    'git status --porcelain --untracked-files=normal': () => dirty,
    'git rev-parse refs/remotes/origin/main': () => NEW,
    'git rev-parse HEAD': () => head,
    'docker inspect --format {{.Image}} terafolio-api': () => image('1'),
    'docker inspect --format {{.Image}} terafolio-caddy': () => image('2'),
    'docker inspect --format {{.Image}} terafolio-postgres': () => image('3'),
    'docker exec terafolio-api printenv PUBLIC_ORIGIN': () => 'https://site.example.ts.net',
  };
  return {
    calls,
    logs,
    head: () => head,
    saved: () => saved,
    deps: {
      run(command, args) {
        const line = [command === process.execPath ? 'node' : command, ...args].join(' ');
        calls.push(line);
        if (fail(line, calls)) return { status: 1, stdout: SECRET };
        if (line.startsWith('git merge --ff-only')) head = args.at(-1);
        if (line.startsWith('git reset --keep')) head = args.at(-1);
        if (command === 'gh') return { status: 0, stdout: `${NEW} ${ci}\n` };
        return { status: 0, stdout: (answers[line]?.() ?? SECRET) + '\n' };
      },
      state: { read: () => saved, write: (value) => (saved = value) },
      log: (message) => logs.push(message),
      wait: async () => {},
    },
  };
}
const at = (calls, part) => calls.findIndex((line) => line.includes(part));

test('publishes a commit with green CI: backup, kept images, build, start, smoke test', async () => {
  const pc = computer();
  assert.equal(await autoPublish(pc.deps), 'published');
  const order = [
    'backup.ps1',
    'docker tag',
    'git merge --ff-only',
    ' build',
    ' up -d',
    'smoke-docker',
  ];
  const seen = order.map((part) => at(pc.calls, part));
  assert.ok(seen.every((index) => index >= 0));
  assert.deepEqual(
    seen,
    seen.toSorted((a, b) => a - b),
  );
  assert.ok(pc.calls.includes(`docker tag ${image('1')} dosare-clienti-api:inainte`));
  assert.deepEqual(pc.saved(), { published: NEW });
  assert.equal(await autoPublish(pc.deps), 'current');
});

for (const ci of ['in_progress null', 'completed failure', 'completed cancelled'])
  test('does not touch the site while CI is ' + ci, async () => {
    const pc = computer({ ci });
    assert.equal(await autoPublish(pc.deps), 'waiting-for-ci');
    assert.equal(at(pc.calls, 'docker'), -1);
    assert.equal(at(pc.calls, 'git merge --ff-only'), -1);
  });

test('does not take the CI result of another commit', async () => {
  const pc = computer();
  const { run } = pc.deps;
  pc.deps.run = (command, args) =>
    command === 'gh' ? { status: 0, stdout: `${OLD} completed success` } : run(command, args);
  assert.equal(await autoPublish(pc.deps), 'waiting-for-ci');
});

test('leaves local changes and other branches alone', async () => {
  for (const status of [' M README.md', '?? apps/web/public/draft.png']) {
    const dirty = computer({ dirty: status });
    assert.equal(await autoPublish(dirty.deps), 'skipped');
    assert.equal(at(dirty.calls, 'git fetch'), -1);
  }
  const ahead = computer({ fail: (line) => line.startsWith('git merge-base') });
  assert.equal(await autoPublish(ahead.deps), 'skipped');
  assert.equal(at(ahead.calls, 'docker'), -1);
});

test('stops before any change when the backup fails', async () => {
  const pc = computer({ fail: (line) => line.includes('backup.ps1') });
  await assert.rejects(autoPublish(pc.deps), /backup/);
  assert.equal(at(pc.calls, 'docker tag'), -1);
  assert.equal(pc.head(), OLD);
  assert.deepEqual(pc.saved(), {});
});

for (const [step, broken] of [
  ['build', (line) => line.endsWith(' build')],
  [
    'start',
    (line, calls) =>
      line.includes(' up -d') && calls.filter((l) => l.includes(' up -d')).length === 1,
  ],
  [
    'smoke test',
    (line, calls) =>
      line.includes('smoke') && calls.filter((l) => l.includes(' up -d')).length === 1,
  ],
])
  test(
    'returns to the previous version when the ' + step + ' fails, and does not retry it',
    async () => {
      const pc = computer({ fail: broken });
      assert.equal(await autoPublish(pc.deps), 'rolled-back');
      assert.equal(pc.head(), OLD);
      assert.ok(pc.calls.includes(`docker tag ${image('1')} dosare-clienti-api:prod`));
      assert.ok(pc.calls.includes(`docker tag ${image('2')} dosare-clienti-caddy:funnel`));
      assert.match(pc.calls.at(-1), /smoke-docker/);
      assert.deepEqual(pc.saved(), { failed: NEW });
      assert.equal(await autoPublish(pc.deps), 'failed-before');
    },
  );

test('says so when the previous version does not start either', async () => {
  const pc = computer({ fail: (line) => line.includes(' up -d') });
  assert.equal(await autoPublish(pc.deps), 'rollback-failed');
  assert.match(pc.logs.at(-1), /ATENȚIE/);
});

test('a dry run changes nothing', async () => {
  const pc = computer();
  assert.equal(await autoPublish(pc.deps, { dryRun: true }), 'would-publish');
  assert.equal(at(pc.calls, 'docker'), -1);
  assert.equal(at(pc.calls, 'backup'), -1);
  assert.deepEqual(pc.saved(), {});
});

test('never removes volumes and never logs command output', async () => {
  const runs = [
    computer(),
    computer({ fail: (line) => line.endsWith(' build') }),
    computer({ fail: (line) => line.includes(' up -d') }),
  ];
  for (const pc of runs) {
    await autoPublish(pc.deps);
    assert.ok(pc.logs.length > 0);
    assert.doesNotMatch(pc.logs.join('\n'), new RegExp(SECRET));
    assert.doesNotMatch(pc.calls.join('\n'), / down| -v\b|volume|prune|docker rm|--hard|--force/);
  }
});

test('one check at a time; a forgotten lock expires', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dc-lock-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const lock = join(dir, 'lock');
  assert.equal(await withLock(lock, () => withLock(lock, () => 'second')), 'locked');
  assert.equal(existsSync(lock), false);
  await writeFile(lock, '1');
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
  await utimes(lock, old, old);
  assert.equal(await withLock(lock, () => 'ran'), 'ran');
});

test('returns to the old version even when the log and the state cannot be written', async () => {
  const pc = computer({ fail: (line) => line.endsWith(' build') });
  const { run, state } = pc.deps;
  let locked = false;
  const locking = (work) => {
    if (locked) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    return work();
  };
  pc.deps.run = (command, args, timeout) => {
    if (args.includes('--ff-only')) locked = true;
    return run(command, args, timeout);
  };
  pc.deps.log = () => locking(() => {});
  pc.deps.state = { read: state.read, write: (value) => locking(() => state.write(value)) };
  assert.equal(await autoPublish(pc.deps), 'rolled-back');
  assert.equal(pc.head(), OLD);
  assert.ok(pc.calls.includes(`docker tag ${image('1')} dosare-clienti-api:prod`));
  // Remembered before the first change, so the same commit is not tried every 15 minutes.
  assert.equal(pc.saved().failed, NEW);
});

test('changes nothing when the attempt cannot be remembered', async () => {
  const pc = computer();
  pc.deps.state.write = () => {
    throw Object.assign(new Error('locked'), { code: 'EBUSY' });
  };
  await assert.rejects(autoPublish(pc.deps));
  assert.equal(at(pc.calls, 'git merge --ff-only'), -1);
  assert.equal(at(pc.calls, ' up -d'), -1);
});

test('a version that works stays published when the state cannot be updated', async () => {
  const pc = computer();
  const { write } = pc.deps.state;
  let writes = 0;
  pc.deps.state.write = (value) => {
    if (++writes > 1) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    write(value);
  };
  assert.equal(await autoPublish(pc.deps), 'published');
  assert.equal(pc.head(), NEW);
});
