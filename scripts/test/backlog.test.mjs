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
  const dir = await mkdtemp(join(tmpdir(), 'ai-school-registry-'));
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
  const dir = await mkdtemp(join(tmpdir(), 'ai-school-trailer-'));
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
 * Shipped is read from both main and origin/main.
 *
 * Nobody commits to a local `main` in this repository, so it is only ever a
 * copy of the remote as old as the last pull. On 2026-10-18 it was seven
 * merges behind, and the tool reported shipped items as in flight and refused
 * to start three unblocked ones. This builds a throwaway repository with the
 * same shape: a local main one merge behind origin/main.
 */
test('an item that shipped on origin/main is done, however old the local main is', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-school-refs-'));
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
