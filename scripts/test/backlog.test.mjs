import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The registry tool's first tests, written the day a duplicate id got past it.
 *
 * Two items shared S1-API-06 for three merged pull requests. A Map keeps the
 * last of a duplicated key and drops the first silently, so one item took the
 * other's dependencies and branch name with it and nothing said a word.
 */
const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = join(ROOT, 'scripts', 'backlog.mjs');

const backlog = (registry, ...args) =>
  run(process.execPath, [TOOL, ...args], {
    cwd: ROOT,
    env: { ...process.env, BACKLOG_REGISTRY: registry },
  });

async function withRegistry(mutate) {
  const dir = await mkdtemp(join(tmpdir(), 'campus-os-registry-'));
  const path = join(dir, 'items.json');
  const real = JSON.parse(await readFile(join(ROOT, 'backlog', 'items.json'), 'utf8'));
  mutate(real);
  await writeFile(path, JSON.stringify(real, null, 2));
  try {
    return await backlog(path, 'render');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('the real registry has no duplicate ids', async () => {
  // The regression itself: this is what was false for three merged PRs.
  const { stdout } = await backlog(join(ROOT, 'backlog', 'items.json'), 'render');
  assert.match(stdout, /wrote BACKLOG.md/);
});

test('two items with one id are refused, naming both', async () => {
  await assert.rejects(
    () =>
      withRegistry((r) => {
        r.items.push({ ...r.items[0], title: 'A different piece of work entirely' });
      }),
    (error) => {
      const output = String(error.stderr ?? error);
      assert.match(output, /share the id/);
      // Naming both is the point: knowing there is a collision without knowing
      // what collided leaves you diffing the file by hand.
      assert.match(output, /A different piece of work entirely/);
      return true;
    },
  );
});

test('two decisions with one id are refused too', async () => {
  await assert.rejects(
    () =>
      withRegistry((r) => {
        r.decisions.push({ ...r.decisions[0], question: 'Something else again?' });
      }),
    (error) => {
      assert.match(String(error.stderr ?? error), /share the id/);
      return true;
    },
  );
});

test('every dependency names an item that exists', async () => {
  // The other way a renumbering goes wrong: the item moves and something that
  // depended on it keeps pointing at the number, which now means something
  // else - or nothing.
  const registry = JSON.parse(await readFile(join(ROOT, 'backlog', 'items.json'), 'utf8'));
  const ids = new Set(registry.items.map((i) => i.id));
  const decisions = new Set(registry.decisions.map((d) => d.id));

  for (const item of registry.items) {
    for (const dep of item.deps ?? []) {
      assert.ok(ids.has(dep), `${item.id} depends on "${dep}", which is not an item`);
    }
    if (item.blocked_by_decision) {
      assert.ok(
        decisions.has(item.blocked_by_decision),
        `${item.id} is blocked by "${item.blocked_by_decision}", which is not a decision`,
      );
    }
  }
});

test('no item depends on itself', async () => {
  const registry = JSON.parse(await readFile(join(ROOT, 'backlog', 'items.json'), 'utf8'));
  for (const item of registry.items) {
    assert.ok(!(item.deps ?? []).includes(item.id), `${item.id} depends on itself`);
  }
});

/*
 * Every area's ids are ids the tool recognises.
 *
 * The ID pattern said three capital letters of area, and every area was three
 * letters - until AI. S4-AI-01's own branch, named by `start`, was refused by
 * `check`, and its Item trailer would have been read as no trailer at all, so
 * the item would have reported "not started" forever after it merged. One
 * item per area is enough: the pattern only cares about the shape.
 */
test("every area's item ids pass the branch and title check", async () => {
  const registry = JSON.parse(await readFile(join(ROOT, 'backlog', 'items.json'), 'utf8'));
  const oneEach = new Map();
  for (const item of registry.items) if (!oneEach.has(item.area)) oneEach.set(item.area, item);
  assert.ok(oneEach.has('AI'), 'the two-letter area this test was written for');

  for (const item of oneEach.values()) {
    let output = '';
    try {
      const r = await backlog(
        join(ROOT, 'backlog', 'items.json'),
        'check',
        `${item.id}-some-branch`,
        `${item.id}: ${item.title}`,
      );
      output = r.stdout + r.stderr;
    } catch (error) {
      // An item that already landed fails check for that reason, which is
      // not the question here.
      output = String(error.stdout ?? '') + String(error.stderr ?? error);
    }
    assert.doesNotMatch(output, /does not start with a work-item ID/, `${item.id}'s branch`);
    assert.doesNotMatch(output, /PR title must begin/, `${item.id}'s title`);
  }
});

test('an Item trailer for a two-letter area counts as shipped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'campus-os-trailer-'));
  const git = (...args) =>
    run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  try {
    await git('init', '-q', '-b', 'main');
    const { mkdir, copyFile } = await import('node:fs/promises');
    await mkdir(join(dir, 'scripts'));
    await mkdir(join(dir, 'backlog'));
    await copyFile(TOOL, join(dir, 'scripts', 'backlog.mjs'));
    await copyFile(join(ROOT, 'backlog', 'items.json'), join(dir, 'backlog', 'items.json'));
    await git('add', '-A');
    await git('commit', '-q', '-m', 'the gateway\n\nItem: S4-AI-01');

    const { stdout } = await run(
      process.execPath,
      [join(dir, 'scripts', 'backlog.mjs'), 'show', 'S4-AI-01'],
      { cwd: dir },
    );
    assert.match(stdout, /status\s+done/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * A three-digit item is its whole number, in a trailer and in a branch name.
 *
 * With \d{2} the trailer "Item: S4-WEB-129" matched nothing, so every item
 * past 99 read "todo" after it shipped; and a branch S4-WEB-130-... read as
 * S4-WEB-13, a different item that had landed long before.
 */
test('a three-digit item counts as shipped, and its branch names it and not a two-digit one', async () => {
  const registry = JSON.parse(await readFile(join(ROOT, 'backlog', 'items.json'), 'utf8'));
  const long = registry.items.find((i) => /-\d{3}$/.test(i.id));
  assert.ok(long, 'the registry has an item past 99');
  const short = long.id.slice(0, -1);
  assert.ok(registry.items.some((i) => i.id === short), `${short} exists, so a misread would be silent`);

  const dir = await mkdtemp(join(tmpdir(), 'campus-os-three-'));
  const git = (...args) =>
    run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  try {
    await git('init', '-q', '-b', 'main');
    const { mkdir, copyFile } = await import('node:fs/promises');
    await mkdir(join(dir, 'scripts'));
    await mkdir(join(dir, 'backlog'));
    await copyFile(TOOL, join(dir, 'scripts', 'backlog.mjs'));
    await copyFile(join(ROOT, 'backlog', 'items.json'), join(dir, 'backlog', 'items.json'));
    await git('add', '-A');
    await git('commit', '-q', '-m', `the work\n\nItem: ${long.id}`);
    const tool = join(dir, 'scripts', 'backlog.mjs');

    const { stdout } = await run(process.execPath, [tool, 'show', long.id], { cwd: dir });
    assert.match(stdout, /status\s+done/);

    // Its branch is checked as itself: "already landed", not a word about the shorter id.
    const output = await run(process.execPath, [tool, 'check', `${long.id}-more-work`], { cwd: dir }).then(
      (r) => r.stdout + r.stderr,
      (error) => String(error.stdout ?? '') + String(error.stderr ?? error),
    );
    assert.match(output, new RegExp(`${long.id} already landed`));
    assert.doesNotMatch(output, new RegExp(`${short}\\b(?!\\d)`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * Shipped is read from both main and origin/main.
 *
 * Nobody commits to a local `main` in this repository, so it is only ever a
 * copy of the remote as old as the last pull. On 2026-10-18 it was seven
 * merges behind, and the tool reported shipped items as in flight and refused
 * to start three unblocked ones. This builds a throwaway repository with the
 * same shape: a local main one merge behind origin/main.
 */
test('an item that shipped on origin/main is done, however old the local main is', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'campus-os-refs-'));
  const git = (...args) =>
    run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  try {
    await git('init', '-q', '-b', 'main');
    const { mkdir, copyFile } = await import('node:fs/promises');
    await mkdir(join(dir, 'scripts'));
    await mkdir(join(dir, 'backlog'));
    await copyFile(TOOL, join(dir, 'scripts', 'backlog.mjs'));
    await copyFile(join(ROOT, 'backlog', 'items.json'), join(dir, 'backlog', 'items.json'));
    await git('add', '-A');
    await git('commit', '-q', '-m', 'first\n\nItem: S1-INF-01');
    await git('commit', '-q', '--allow-empty', '-m', 'second\n\nItem: S1-INF-02');
    // origin/main has the second merge; the local main is put back before it.
    await git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    await git('reset', '-q', '--hard', 'HEAD~1');

    const show = async (id) =>
      (await run(process.execPath, [join(dir, 'scripts', 'backlog.mjs'), 'show', id], { cwd: dir }))
        .stdout;
    assert.match(await show('S1-INF-01'), /status\s+done/);
    assert.match(await show('S1-INF-02'), /status\s+done/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * The messages on main passed 1 MB on 2026-10-30. execSync throws past its
 * default output limit, the log read fell back to nothing, and `status`
 * reported 0 of 433 items shipped. This builds a history just over that size.
 */
test('a history over 1 MB still reads as shipped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'campus-os-big-'));
  const git = (...args) =>
    run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  try {
    await git('init', '-q', '-b', 'main');
    const { mkdir, copyFile } = await import('node:fs/promises');
    await mkdir(join(dir, 'scripts'));
    await mkdir(join(dir, 'backlog'));
    await copyFile(TOOL, join(dir, 'scripts', 'backlog.mjs'));
    await copyFile(join(ROOT, 'backlog', 'items.json'), join(dir, 'backlog', 'items.json'));
    await git('add', '-A');
    await git('commit', '-q', '-m', 'first\n\nItem: S1-INF-01');
    const body = join(dir, '..', `${dir.split(/[\\/]/).pop()}-msg.txt`);
    await writeFile(body, `second\n\n${'a long pull request body\n'.repeat(60_000)}\nItem: S1-INF-02\n`);
    try {
      await git('commit', '-q', '--allow-empty', '-F', body);
    } finally {
      await rm(body, { force: true });
    }

    const show = async (id) =>
      (await run(process.execPath, [join(dir, 'scripts', 'backlog.mjs'), 'show', id], { cwd: dir }))
        .stdout;
    assert.match(await show('S1-INF-01'), /status\s+done/);
    assert.match(await show('S1-INF-02'), /status\s+done/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * Cloud sessions start from a clone of the last fifty commits. Everything that
 * shipped before them read as not started, and `start` refused ten of twelve
 * unblocked items. The tool deepens a shallow clone before it reads.
 */
test('a shallow clone is deepened, so older items still read as shipped', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'campus-os-shallow-'));
  const origin = join(dir, 'origin');
  const clone = join(dir, 'clone');
  const git = (cwd, ...args) =>
    run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd });
  try {
    const { mkdir, copyFile } = await import('node:fs/promises');
    await mkdir(join(origin, 'scripts'), { recursive: true });
    await mkdir(join(origin, 'backlog'));
    await git(origin, 'init', '-q', '-b', 'main');
    await copyFile(TOOL, join(origin, 'scripts', 'backlog.mjs'));
    await copyFile(join(ROOT, 'backlog', 'items.json'), join(origin, 'backlog', 'items.json'));
    await git(origin, 'add', '-A');
    await git(origin, 'commit', '-q', '-m', 'first\n\nItem: S1-INF-01');
    await git(origin, 'commit', '-q', '--allow-empty', '-m', 'second\n\nItem: S1-INF-02');
    await git(dir, 'clone', '-q', '--depth', '1', `file://${origin.replace(/\\/g, '/')}`, clone);

    const { stdout } = await run(process.execPath, [join(clone, 'scripts', 'backlog.mjs'), 'next'], {
      cwd: clone,
    });
    // S1-INF-01 shipped before the one commit the clone holds.
    assert.doesNotMatch(stdout, /S1-INF-01\s/);
    const shallow = await git(clone, 'rev-parse', '--is-shallow-repository');
    assert.equal(shallow.stdout.trim(), 'false');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
