#!/usr/bin/env node
/**
 * Campus OS backlog tool - zero dependencies.
 *
 * The registry (backlog/items.json) is the plan. Git is the record.
 * Status is never stored - it is derived, so the two cannot drift:
 *
 *   done         a commit reachable from main carries the trailer "Item: <ID>"
 *   in progress  a local or remote branch name starts with "<ID>-"
 *   blocked      a dependency is not done, or a gating decision is open
 *   ready        everything it depends on is done
 *
 * Usage:
 *   node scripts/backlog.mjs status            progress by slice
 *   node scripts/backlog.mjs next [slice]      items that are ready to start
 *   node scripts/backlog.mjs show <ID>         one item in detail
 *   node scripts/backlog.mjs start <ID>        create and switch to its branch
 *   node scripts/backlog.mjs check             validate the current branch
 *   node scripts/backlog.mjs check <branch> <title>   validate explicitly (CI)
 *   node scripts/backlog.mjs render            regenerate BACKLOG.md
 */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Overridable so the guard below can be tested against a deliberately broken
// registry without breaking the real one.
const REGISTRY = process.env.BACKLOG_REGISTRY ?? join(ROOT, 'backlog', 'items.json');

// Work items must exist in the registry. META items cover repo, tooling and
// registry changes - real work that no product item describes.
//
// Two or three letters of area: every area code was three until AI, and an
// ID pattern that assumed it refused the first AI branch and would have read
// its Item trailer as nothing - S4-AI-01 found it. The tests check every area
// in the registry against this pattern, so the next short or long code fails
// there rather than on somebody's branch.
//
// Two digits or more. Areas passed 99 items in November 2026, and \d{2} read
// S4-WEB-129's trailer as no trailer and S4-WEB-130's branch as S4-WEB-13: every
// three-digit item reported "todo" after it shipped, and blocked whatever
// depended on it.
const ID_RE = /^(S[1-4]-[A-Z]{2,3}-\d{2,}|META-\d{2,})/;
const isMeta = (id) => id.startsWith('META-');

const C = process.stdout.isTTY
  ? { d: '\x1b[2m', b: '\x1b[1m', g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', c: '\x1b[36m', x: '\x1b[0m' }
  : { d: '', b: '', g: '', y: '', r: '', c: '', x: '' };

/*
 * execSync keeps 1 MB of output by default and throws past it. The messages on
 * main passed 1 MB on 2026-10-30, the log read fell back to '', and `status`
 * reported 0 of 433 items shipped. 256 MB is far more than this history will
 * ever need; doneIds() also refuses an empty read rather than trusting it.
 */
const MAX_OUTPUT = 256 * 1024 * 1024;

function sh(cmd, fallback = '') {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: MAX_OUTPUT, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return fallback;
  }
}

const registry = JSON.parse(readFileSync(REGISTRY, 'utf8'));
const items = registry.items;

/**
 * Refuses a registry with two items under one id.
 *
 * A Map keeps the last of a duplicated key and drops the first without saying
 * so - which is how one item quietly replaced another here, taking its
 * dependencies and its branch name with it. Progress is derived from ids, so
 * two items sharing one is not a tidiness problem: it is one item that can
 * never be reported as done and another that is reported as done when it is
 * not.
 *
 * Checked at load, so every command refuses, not only the one that noticed.
 */
function assertUniqueIds(list, kind, seen = new Map()) {
  for (const entry of list) {
    const first = seen.get(entry.id);
    if (first) {
      fail(
        `Two ${kind} share the id "${entry.id}":\n` +
          `    ${first}\n    ${entry.title ?? entry.question}\n\n` +
          '  Ids are how work is tracked. Give the newer one the next free number.',
      );
    }
    seen.set(entry.id, entry.title ?? entry.question);
  }
}

assertUniqueIds(items, 'items');
assertUniqueIds(registry.decisions, 'decisions');

const byId = new Map(items.map((i) => [i.id, i]));
const decisions = new Map(registry.decisions.map((d) => [d.id, d]));

/** IDs whose work has landed on main, read from commit trailers. */
function doneIds() {
  /*
   * Both `main` and `origin/main`, whichever exist, and the union of the two.
   *
   * It used to be the local `main` when there was one, and the remote-tracking
   * ref only as a fallback. Nobody commits to a local `main` here - every change
   * lands through a pull request - so a local `main` is only ever a copy of the
   * remote that is as old as the last time somebody pulled it. On 2026-10-18 it
   * was seven merges behind: items that had shipped were reported in flight,
   * and `start` refused three unblocked items until an agent forced past it.
   * An item that shipped is shipped on whichever ref has seen it.
   *
   * A CI checkout is a detached HEAD with neither ref, and falls through to
   * HEAD rather than reporting an empty set, which would silently claim
   * nothing had ever shipped.
   *
   * For the same reason a log that cannot be read is an error, not an empty
   * history: the 1 MB output limit once turned every item back to not started
   * without a word.
   */
  const refs = ['main', 'origin/main'].filter((ref) =>
    sh(`git rev-parse --verify --quiet ${ref}`),
  );
  if (!refs.length) refs.push('HEAD');
  const found = new Set();
  for (const ref of refs) {
    const log = sh(`git log ${ref} --pretty=format:%B`, null);
    if (log === null) fail(`Could not read the history of ${ref}, so nothing can be reported as shipped.`);
    for (const line of log.split('\n')) {
      const m = line.match(/^\s*Item:\s*(S[1-4]-[A-Z]{2,3}-\d{2,})\s*$/);
      if (m) found.add(m[1]);
    }
  }
  return found;
}

/**
 * Drop remote-tracking refs for branches that no longer exist on the remote.
 *
 * We squash-merge, so a merged branch's tip never becomes an ancestor of main -
 * `git branch --merged` cannot see that it is finished. Without a prune, every
 * branch GitHub deleted on merge lingers locally and its item reports as in
 * flight forever. Network failure is fine; the report is merely stale then.
 *
 * A shallow clone is deepened first. Cloud sessions start with the last fifty
 * commits, and every item that shipped before them read as not started:
 * `start` refused ten of twelve unblocked items on 2026-10-30. The full
 * history is a few hundred commits, so fetching it costs nothing.
 */
function refresh() {
  if (sh('git rev-parse --is-shallow-repository') === 'true') {
    sh('git fetch --unshallow --quiet origin');
  }
  sh('git fetch --prune --quiet origin');
}

/** IDs with a branch open somewhere. */
function branchIds() {
  const out = sh('git branch -a --format=%(refname:short)', '');
  const found = new Set();
  for (const raw of out.split('\n')) {
    const name = raw.replace(/^origin\//, '').trim();
    const m = name.match(ID_RE);
    if (m) found.add(m[1]);
  }
  return found;
}

function classify() {
  const done = doneIds();
  const open = branchIds();
  const state = new Map();
  for (const it of items) {
    if (done.has(it.id)) state.set(it.id, 'done');
    else if (open.has(it.id)) state.set(it.id, 'wip');
    else state.set(it.id, 'todo');
  }
  return { state, done, open };
}

function blockers(it, done) {
  const out = [];
  for (const d of it.deps || []) if (!done.has(d)) out.push(d);
  if (it.blocked_by_decision) {
    const dec = decisions.get(it.blocked_by_decision);
    if (dec && (!dec.resolved || dec.resolved === false)) out.push(it.blocked_by_decision);
  }
  return out;
}

function slug(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-');
}

function branchName(it) {
  return `${it.id}-${slug(it.title)}`;
}

function bar(done, total, width = 22) {
  const filled = total === 0 ? 0 : Math.round((done / total) * width);
  return '#'.repeat(filled) + '.'.repeat(width - filled);
}

// ---------------------------------------------------------------- commands

function cmdStatus() {
  refresh();
  const { state } = classify();
  let gDone = 0, gTotal = 0, gDaysLeft = 0;

  console.log(`\n${C.b}Campus OS ERP - build progress${C.x}\n`);

  for (const s of registry.slices) {
    const mine = items.filter((i) => i.slice === s.id);
    const d = mine.filter((i) => state.get(i.id) === 'done').length;
    const w = mine.filter((i) => state.get(i.id) === 'wip').length;
    const daysLeft = mine.filter((i) => state.get(i.id) !== 'done').reduce((a, i) => a + (i.days || 0), 0);
    gDone += d; gTotal += mine.length; gDaysLeft += daysLeft;

    const pct = mine.length ? Math.round((d / mine.length) * 100) : 0;
    console.log(
      `  ${C.c}Slice ${s.id}${C.x}  ${s.name.padEnd(26)} ${C.d}W${s.weeks}${C.x}`
    );
    console.log(
      `           [${bar(d, mine.length)}] ${String(pct).padStart(3)}%   ` +
        `${C.g}${d} done${C.x}  ${w ? C.y : C.d}${w} in flight${C.x}  ${C.d}${mine.length - d - w} to do  ~${daysLeft}d left${C.x}\n`
    );
  }

  const pct = gTotal ? Math.round((gDone / gTotal) * 100) : 0;
  console.log(`  ${C.b}Overall${C.x}  [${bar(gDone, gTotal)}] ${pct}%   ${gDone}/${gTotal} items   ~${gDaysLeft} engineer-days remaining\n`);

  const openDec = registry.decisions.filter((d) => !d.resolved);
  if (openDec.length) {
    console.log(`  ${C.y}Open decisions${C.x} ${C.d}(each blocks work - see backlog.mjs show)${C.x}`);
    for (const d of openDec) {
      console.log(`    ${C.y}${d.id}${C.x} ${C.d}blocks slice ${d.blocks_slice}${C.x}  ${d.question}`);
    }
    console.log('');
  }

  const wip = items.filter((i) => state.get(i.id) === 'wip');
  if (wip.length) {
    console.log(`  ${C.b}In flight${C.x}`);
    for (const i of wip) console.log(`    ${C.y}${i.id}${C.x}  ${i.title}`);
    console.log('');
  }
}

function cmdNext(sliceArg) {
  refresh();
  const { state, done } = classify();
  const want = sliceArg ? Number(sliceArg) : null;

  const ready = items.filter((i) => {
    if (state.get(i.id) !== 'todo') return false;
    if (want && i.slice !== want) return false;
    if (i.parked) return false;
    return blockers(i, done).length === 0;
  });

  if (!ready.length) {
    console.log(`\n  ${C.d}Nothing is ready.${C.x} Either everything is in flight, or dependencies and decisions are blocking.\n`);
    const blocked = items.filter((i) => state.get(i.id) === 'todo' && (!want || i.slice === want)).slice(0, 6);
    for (const i of blocked) {
      console.log(`    ${C.d}${i.id}  waiting on ${blockers(i, done).join(', ')}${C.x}`);
    }
    console.log('');
    printParked(want);
    return;
  }

  console.log(`\n  ${C.b}Ready to start${C.x} ${C.d}(no unmet dependency)${C.x}\n`);
  const bySlice = new Map();
  for (const i of ready) {
    if (!bySlice.has(i.slice)) bySlice.set(i.slice, []);
    bySlice.get(i.slice).push(i);
  }
  for (const [s, list] of [...bySlice].sort((a, b) => a[0] - b[0])) {
    console.log(`  ${C.c}Slice ${s}${C.x}`);
    for (const i of list) {
      console.log(`    ${C.g}${i.id}${C.x}  ${C.d}${String(i.days).padStart(2)}d${C.x}  ${i.title}`);
    }
    console.log('');
  }

  printParked(want);
  console.log(`  ${C.d}Start one:  node scripts/backlog.mjs start ${ready[0].id}${C.x}\n`);
}

/**
 * Parked work is blocked by something outside this repository - an account that
 * does not exist yet, a vendor contract, a decision someone else owns.
 *
 * It is printed on every `next` so that it stays visible. The failure mode for
 * parked work is not that someone starts it too early; it is that everyone
 * forgets it until something downstream needs it and the delay is a surprise.
 */
function printParked(want) {
  const parked = items.filter((i) => i.parked && (!want || i.slice === want));
  if (!parked.length) return;
  console.log(`  ${C.y}Parked${C.x} ${C.d}(waiting on something outside this repository)${C.x}\n`);
  for (const i of parked) {
    console.log(`    ${C.y}${i.id}${C.x}  ${i.title}`);
    console.log(`    ${C.d}            ${i.parked.reason}${C.x}`);
    if (i.parked.unpark_when) {
      console.log(`    ${C.d}            Unpark when: ${i.parked.unpark_when}${C.x}`);
    }
  }
  console.log('');
}

function cmdShow(id) {
  const it = byId.get(id);
  if (!it) return fail(`Unknown item "${id}". Run: node scripts/backlog.mjs next`);
  const { state, done } = classify();
  const bl = blockers(it, done);

  console.log(`\n  ${C.b}${it.id}${C.x}  ${it.title}\n`);
  console.log(`    slice      ${it.slice} - ${registry.slices.find((s) => s.id === it.slice).name}`);
  console.log(`    area       ${it.area} - ${registry.areas[it.area]}`);
  console.log(`    estimate   ${it.days} day${it.days === 1 ? '' : 's'}`);
  console.log(`    status     ${state.get(it.id)}`);
  console.log(`    branch     ${branchName(it)}`);
  if (it.deps?.length) console.log(`    depends on ${it.deps.join(', ')}`);
  if (it.blocked_by_decision) {
    const d = decisions.get(it.blocked_by_decision);
    console.log(`    decision   ${it.blocked_by_decision} - ${d.question}`);
  }
  if (bl.length) console.log(`    ${C.r}blocked by ${bl.join(', ')}${C.x}`);
  if (it.parked) {
    console.log(`    ${C.y}parked${C.x}     since ${it.parked.since} - ${it.parked.reason}`);
    if (it.parked.unpark_when) console.log(`               unpark when: ${it.parked.unpark_when}`);
  }
  if (it.notes) console.log(`\n    ${C.d}${it.notes}${C.x}`);
  console.log('');
}

function cmdStart(id) {
  const it = byId.get(id);
  if (!it) return fail(`Unknown item "${id}".`);
  const { state, done } = classify();
  if (state.get(id) === 'done') return fail(`${id} has already landed on main.`);

  // Parked work is refused rather than warned about. --force exists for a
  // dependency you have judged satisfied in practice; it should not become a
  // way to start work whose external blocker has not actually moved. If it
  // has moved, remove `parked` in a META PR so the reason is recorded.
  if (it.parked) {
    console.error(`
  ${C.r}${id} is parked since ${it.parked.since}.${C.x}`);
    console.error(`  ${it.parked.reason}`);
    console.error(`
  ${C.d}Unpark when: ${it.parked.unpark_when ?? "the blocker above is resolved"}${C.x}`);
    return fail("Remove `parked` from backlog/items.json in a META PR first.");
  }

  const bl = blockers(it, done);
  if (bl.length) {
    console.error(`\n  ${C.r}${id} is blocked by: ${bl.join(', ')}${C.x}`);
    console.error(`  ${C.d}Start it anyway with --force if you have a reason.${C.x}\n`);
    if (!process.argv.includes('--force')) process.exit(1);
  }

  const dirty = sh('git status --porcelain');
  if (dirty) return fail('Working tree is not clean. Commit or stash first.');

  const branch = branchName(it);
  refresh();

  // Branch from origin/main when we can reach it, otherwise local main. The
  // choice is made here rather than with a shell `||` because cmd.exe has no
  // /dev/null and would print an error on every Windows run.
  const base = sh('git rev-parse --verify --quiet origin/main') ? 'origin/main' : 'main';
  execSync(`git switch -c ${branch} ${base}`, { cwd: ROOT, stdio: 'inherit' });

  console.log(`\n  ${C.g}On branch${C.x} ${branch}\n`);
  console.log(`  ${C.d}When you commit, keep the trailer on the last line:${C.x}\n`);
  console.log(`    git commit -m "${it.title}" -m "Item: ${it.id}"\n`);
  console.log(`  ${C.d}Then:${C.x}  gh pr create --fill --base main\n`);
}

function cmdCheck(argBranch, argTitle) {
  const branch = argBranch || sh('git rev-parse --abbrev-ref HEAD');
  const errors = [];

  const bm = branch.match(ID_RE);
  if (!bm) {
    errors.push(`Branch "${branch}" does not start with a work-item ID (e.g. S1-DAT-03-rls-tenant-policies, or META-01-... for repo and tooling changes).`);
  } else if (!isMeta(bm[1]) && !byId.has(bm[1])) {
    errors.push(`Branch references "${bm[1]}", which is not in backlog/items.json. Add it to backlog/items.json - in this PR is fine.`);
  }

  if (argTitle) {
    const tm = argTitle.match(ID_RE);
    if (!tm) errors.push(`PR title must begin with the work-item ID. Got: "${argTitle}"`);
    else if (bm && tm[1] !== bm[1]) errors.push(`PR title says ${tm[1]} but the branch says ${bm[1]}.`);
  }

  if (bm && byId.has(bm[1])) {
    const { done } = classify();
    if (done.has(bm[1])) errors.push(`${bm[1]} already landed on main. Open a new item instead of reworking a closed one.`);
    const bl = blockers(byId.get(bm[1]), done);
    if (bl.length) console.log(`  ${C.y}warning${C.x} ${bm[1]} depends on ${bl.join(', ')}, which have not landed.`);
  }

  if (errors.length) {
    console.error(`\n  ${C.r}Traceability check failed${C.x}\n`);
    for (const e of errors) console.error(`    - ${e}`);
    console.error(`\n  ${C.d}Every branch traces to one item in backlog/items.json. See CONTRIBUTING.md.${C.x}\n`);
    process.exit(1);
  }

  if (isMeta(bm[1])) {
    console.log(`\n  ${C.g}OK${C.x}  ${bm[1]}  ${C.d}repo / tooling change${C.x}\n`);
    return;
  }
  const it = byId.get(bm[1]);
  console.log(`\n  ${C.g}OK${C.x}  ${it.id}  ${it.title}\n`);
}

function cmdRender() {
  const L = [];

  L.push('# Backlog');
  L.push('');
  L.push('> Generated by `node scripts/backlog.mjs render`. Do not edit by hand -');
  L.push('> edit `backlog/items.json` and re-render.');
  L.push('');
  L.push('This is the plan, and nothing else. Progress is never written down: it is');
  L.push('derived from commit trailers on `main` and open branch names, so it cannot');
  L.push('drift from what actually shipped. Ask for it with:');
  L.push('');
  L.push('```');
  L.push('node scripts/backlog.mjs status');
  L.push('```');
  L.push('');

  L.push('## Decisions');
  L.push('');
  L.push('| ID | Blocks | Question | Status | Owner |');
  L.push('| --- | --- | --- | --- | --- |');
  for (const d of registry.decisions) {
    const status = d.resolved ? `**${d.chose}**` : `open - assumed ${d.assumed}`;
    L.push(`| ${d.id} | Slice ${d.blocks_slice} | ${d.question} | ${status} | ${d.owner} |`);
  }
  L.push('');

  for (const s of registry.slices) {
    const mine = items.filter((i) => i.slice === s.id);
    const days = mine.reduce((a, i) => a + (i.days || 0), 0);
    L.push(`## Slice ${s.id} - ${s.name}`);
    L.push('');
    L.push(`Weeks ${s.weeks} - ${mine.length} items, ${days} engineer-days`);
    L.push('');
    L.push(`**Done when:** ${s.done_when}`);
    L.push('');
    L.push('| ID | Area | Days | Item | Depends on |');
    L.push('| --- | --- | --- | --- | --- |');
    for (const i of mine) {
      const dep = [...(i.deps || []), i.blocked_by_decision].filter(Boolean).join(', ') || '-';
      // Parked is a property of the plan and lives in the registry, not in
      // git, so rendering it here keeps BACKLOG.md deterministic.
      const title = i.parked ? `${i.title} **(parked: ${i.parked.reason})**` : i.title;
      L.push(`| \`${i.id}\` | ${i.area} | ${i.days} | ${title} | ${dep} |`);
    }
    L.push('');
  }

  writeFileSync(join(ROOT, 'BACKLOG.md'), L.join('\n'));
  console.log(`  wrote BACKLOG.md  (${items.length} items)`);
}

function fail(msg) {
  console.error(`\n  ${C.r}${msg}${C.x}\n`);
  process.exit(1);
}

const [, , cmd, ...rest] = process.argv;
switch (cmd) {
  case 'status': cmdStatus(); break;
  case 'next': cmdNext(rest[0]); break;
  case 'show': cmdShow(rest[0]); break;
  case 'start': cmdStart(rest[0]); break;
  case 'check': cmdCheck(rest[0], rest[1]); break;
  case 'render': cmdRender(); break;
  default:
    console.log(`
  ${C.b}Campus OS backlog${C.x}

    status              progress by slice
    next [slice]        items ready to start
    show <ID>           one item in detail
    start <ID>          create and switch to its branch
    check [branch] [title]   validate traceability
    render              regenerate BACKLOG.md
`);
}
