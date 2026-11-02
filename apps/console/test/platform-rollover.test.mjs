import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Year rollover (S4-PLT-28): the countdown and the children moved; each school
 * with its state, the split of its children and what holds it; a state filters;
 * another year reloads; and the states.
 */
const { RolloverScreen, shiftYear } = await import('../dist-test/platform/RolloverScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const school = (id, name, state, over = {}) => ({
  id, name, state, classesNow: 10, classesNext: 0, sectionsNext: 0, enrolled: 200, moved: 0, waiting: 200, unplaced: 0, owing: 0,
  share: 0, blockers: [], startedAt: null, ...over,
});
const board = (year = '2026-27') => ({
  year,
  nextYear: shiftYear(year, 1),
  nextYearStarts: `${Number(year.slice(0, 4)) + 1}-04-01`,
  daysToNextYear: 150,
  counts: { not_started: 1, classes_ready: 0, in_progress: 1, done: 0, no_students: 0 },
  childrenMoved: 120,
  childrenEnrolled: 400,
  items: [
    school('a', 'Greenwood', 'not_started', { owing: 66, blockers: ['No classes made for 2027-28', '66 children owe fees for 2026-27'] }),
    school('b', 'Lotus Valley', 'in_progress', { classesNext: 10, sectionsNext: 20, moved: 120, waiting: 70, unplaced: 10, share: 0.6 }),
  ],
});

test('years either side', () => {
  assert.equal(shiftYear('2026-27', -1), '2025-26');
  assert.equal(shiftYear('2099-00', 1), '2100-01');
});

test('ready: the countdown, each school with its split and its blockers', async () => {
  const asked = [];
  const m = await mount(h(RolloverScreen, { source: { board: async (y) => (asked.push(y), board()) } }));
  assert.deepEqual(asked, [null], 'the current year, chosen by the server');
  assert.match(m.q('[data-part="countdown"]').textContent, /In 150 days/);
  assert.match(m.q('[data-part="rollover-band"]').textContent, /120 of 400 children moved/);
  assert.match(m.q('[data-school="a"] [data-part="state"]').textContent, /Not started/);
  assert.match(m.q('[data-school="a"] [data-part="blockers"]').textContent, /No classes made for 2027-28.*66 children owe fees/);
  assert.match(m.q('[data-school="b"] [data-part="moved"]').textContent, /120 \/ 200/);
  assert.match(m.q('[data-school="b"] [data-part="bar"]').getAttribute('aria-label'), /120 moved, 70 still to move, 10 in no section/);
  assert.equal(m.q('[data-school="b"] [data-part="blockers"]'), null);
  await m.unmount();
});

test('a state filters; another year reloads with that year', async () => {
  const asked = [];
  const m = await mount(h(RolloverScreen, { source: { board: async (y) => (asked.push(y), board(y ?? '2026-27')) } }));
  await click(m.q('[data-state-count="in_progress"]'));
  assert.deepEqual(m.all('[data-school]').map((e) => e.getAttribute('data-school')), ['b']);
  await type(m.q('[data-field="search"]'), 'zzz');
  assert.match(m.q('[data-part="none-match"]').textContent, /No school matches/);
  await click(m.q('[data-year="2025-26"]'));
  await settle();
  assert.deepEqual(asked, [null, '2025-26']);
  assert.ok(m.q('[data-year="2025-26"][aria-pressed="true"]'));
  await m.unmount();
});

test('empty, loading, no permission, error', async () => {
  const empty = await mount(h(RolloverScreen, { source: { board: async () => ({ ...board(), items: [] }) } }));
  assert.match(empty.container.textContent, /No active school yet/);
  await empty.unmount();
  const loading = await mount(h(RolloverScreen, { source: { board: () => new Promise(() => {}) } }));
  assert.ok(loading.q('[data-skeleton="rollover"]'));
  await loading.unmount();
  const fail = (status) => ({
    board: async () => {
      throw Object.assign(new Error('x'), { status });
    },
  });
  const denied = await mount(h(RolloverScreen, { source: fail(403) }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const broken = await mount(h(RolloverScreen, { source: fail(500) }));
  assert.match(broken.container.textContent, /could not be read/);
  await broken.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').rollover;
  const hi = stringsFor('hi').rollover;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  for (const key of Object.keys(en.states)) assert.notEqual(hi.states[key], en.states[key]);
});
