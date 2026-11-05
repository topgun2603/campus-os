import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, h, mount, settle, window } from './platform-harness.mjs';

/**
 * Promote a class (S4-WEB-46): the suggested mapping, the steps, what a preview
 * says, a changed class refusing the move, and the five states in two languages.
 */
const { PromoteScreen } = await import('../dist-test/promote/PromoteScreen.js');
const { PromoteError, planFrom, suggestMappings, targetsFor } = await import('../dist-test/promote/promote.source.js');
const { stringsFor, LOCALES } = await import('../dist-test/i18n/strings.js');
const { reachableNav, NAV } = await import('../dist-test/shell/nav.js');

const en = stringsFor('en').promote;

const section = (id, name, klass, children = 0, capacity = null) => ({ id, name, label: `${klass} ${name}`, children, capacity });
const klass = (id, name, ordinal, branchId, sections, over = {}) => ({
  id, name, ordinal, branchId, branchName: branchId, children: sections.reduce((n, s) => n + s.children, 0), owing: 1, sections, ...over,
});
const seven = klass('c7', 'Grade 7', 7, 'main', [section('7a', 'A', 'Grade 7', 2), section('7b', 'B', 'Grade 7', 1)]);
const eight = klass('c8', 'Grade 8', 8, 'main', [section('8a', 'A', 'Grade 8', 0, 40), section('8c', 'C', 'Grade 8', 0, 40)]);
const nine = klass('c9', 'Grade 9', 9, 'main', [section('9a', 'A', 'Grade 9', 0)]);
const eastEight = klass('e8', 'Grade 8', 8, 'east', [section('e8a', 'A', 'Grade 8', 0)]);
const board = (over = {}) => ({
  year: '2026-27', nextYear: '2027-28', years: ['2026-27'], waiting: 3, moved: 0, owing: 1,
  classes: [seven], nextClasses: [eight, nine, eastEight], ...over,
});
const child = (id, fullName, owingPaise = 0) => ({ id, admissionNo: `ADM-${id}`, fullName, sectionId: '7a', sectionLabel: 'Grade 7 A', owingPaise });
const page = () => ({ items: [child('k1', 'Asha Menon', 1250000), child('k2', 'Rohan Iyer')], total: 2, page: 1, pageSize: 10, owingIds: ['k1'] });
const preview = (over = {}) => ({
  classId: 'c7', className: 'Grade 7', year: '2026-27', nextYear: '2027-28', moving: 1, held: 1, staying: 1, suspended: 0,
  rows: [{ fromSectionId: '7a', fromLabel: 'Grade 7 A', toSectionId: '8a', toLabel: 'Grade 8 A', moving: 1, held: 1 }],
  targets: [{ sectionId: '8a', label: 'Grade 8 A', already: 0, arriving: 1, capacity: 40, over: false }],
  children: [
    { id: 'k1', admissionNo: 'ADM-k1', fullName: 'Asha Menon', fromLabel: 'Grade 7 A', toLabel: null, outcome: 'held', reason: 'fees_owing' },
    { id: 'k2', admissionNo: 'ADM-k2', fullName: 'Rohan Iyer', fromLabel: 'Grade 7 A', toLabel: 'Grade 8 A', outcome: 'moves', reason: null },
  ],
  fingerprint: 'fp',
  ...over,
});
const source = (over = {}) => {
  const calls = { previews: [], moves: [] };
  return {
    calls,
    board: over.board ?? (async () => board()),
    children: over.children ?? (async () => page()),
    preview: over.preview ?? (async (plan) => (calls.previews.push(plan), preview())),
    move: over.move ?? (async (plan, fingerprint) => (calls.moves.push({ plan, fingerprint }), { classId: 'c7', className: 'Grade 7', nextYear: '2027-28', moved: 1, held: 1, staying: 1 })),
  };
};
const $ = (m, css) => m.container.querySelector(css);

test('the suggestion: next class up on this campus, the section of the same name, and nothing invented', () => {
  assert.deepEqual(suggestMappings(seven, [nine, eight, eastEight]), { '7a': '8a' }, 'B has no namesake in Grade 8');
  assert.deepEqual(suggestMappings(seven, [eastEight]), {}, 'never across campuses');
  assert.deepEqual(suggestMappings(nine, [eight]), {}, 'never down a class');
  assert.deepEqual(targetsFor(seven, [eight, eastEight]).map((s) => s.id), ['8a', '8c']);
  assert.deepEqual(planFrom('c7', { '7a': '8a' }, new Map([['k1', 'detained']])), {
    classId: 'c7',
    mappings: [{ fromSectionId: '7a', toSectionId: '8a' }],
    holdBack: [{ studentId: 'k1', reason: 'detained' }],
  });
});

test('the rail: only a person who can write student records is offered it', () => {
  const has = (nav) => nav.flatMap((g) => g.items).some((i) => i.to === '/promote');
  assert.equal(has(reachableNav(new Set(['student_records']), new Set())), false, 'read only');
  assert.equal(has(reachableNav(new Set(['student_records']), new Set(['student_records']))), true);
  assert.equal(has(reachableNav(null)), true, 'nobody has said');
  for (const group of NAV) assert.ok(group.items.length <= 10, `${group.pillar} holds at most 10`);
});

test('the steps: stat cards, a class opens the mapping and the children, a preview lists what happens, the move sends the fingerprint', async () => {
  const s = source();
  const m = await mount(h(PromoteScreen, { source: s }));
  await settle();
  assert.equal(m.container.querySelectorAll('[data-part="stat-card"]').length, 4);
  assert.equal($(m, '[data-part="mapping"]'), null, 'nothing to map until a class is chosen');
  await click($(m, '[data-class="c7"]'));
  await settle();
  assert.ok($(m, '[data-part="mapping"]'));
  assert.ok($(m, '[data-child="k1"]'));
  assert.match($(m, '[data-child="k1"]').textContent, /12,500/);

  await click($(m, '[data-action="hold-owing"]'));
  assert.match($(m, '[data-part="held-count"]').textContent, /1 held back/);

  await click($(m, '[data-action="preview"]'));
  await settle();
  assert.deepEqual(s.calls.previews[0].holdBack, [{ studentId: 'k1', reason: 'fees_owing' }]);
  assert.deepEqual(s.calls.previews[0].mappings, [{ fromSectionId: '7a', toSectionId: '8a' }], 'an unmapped section is not sent');
  assert.equal(s.calls.moves.length, 0);
  assert.match($(m, '[data-preview-child="k1"]').textContent, /Fees owing/);
  assert.match($(m, '[data-part="caution"]').textContent, /registers/);

  await click($(m, '[data-action="move"]'));
  await settle();
  assert.equal(s.calls.moves[0].fingerprint, 'fp');
  assert.match($(m, '[data-part="done"]').textContent, /1 child of Grade 7 moved to 2027-28/);
  await m.unmount();
});

test('changing anything after the preview throws the preview away', async () => {
  const m = await mount(h(PromoteScreen, { source: source() }));
  await settle();
  await click($(m, '[data-class="c7"]'));
  await settle();
  await click($(m, '[data-action="preview"]'));
  await settle();
  assert.ok($(m, '[data-part="preview"]'));
  await click($(m, '[data-action="hold-owing"]'));
  assert.equal($(m, '[data-part="preview"]'), null);
  await m.unmount();
});

test('over its seats: said, and the move cannot be pressed', async () => {
  const s = source({
    preview: async () =>
      preview({ targets: [{ sectionId: '8a', label: 'Grade 8 A', already: 39, arriving: 2, capacity: 40, over: true }] }),
  });
  const m = await mount(h(PromoteScreen, { source: s }));
  await settle();
  await click($(m, '[data-class="c7"]'));
  await settle();
  await click($(m, '[data-action="preview"]'));
  await settle();
  assert.match($(m, '[data-part="problem"]').textContent, /Grade 8 A would be over its seats/);
  assert.equal($(m, '[data-action="move"]').disabled, true);
  await m.unmount();
});

test('the failure paths of the move each say nothing moved, and a changed class needs a new preview', async () => {
  for (const [error, words, keepsPreview] of [
    [new PromoteError(409), /changed after the preview/, false],
    [new PromoteError(422, 'Grade 8 A would hold 41 with 40 seats. Nothing was moved.'), /refused.*41 with 40/, true],
    [new PromoteError(0), /offline\. Nothing was moved/, true],
    [new PromoteError(500), /nothing was moved/, true],
  ]) {
    const s = source({ move: async () => { throw error; } });
    const m = await mount(h(PromoteScreen, { source: s }));
    await settle();
    await click($(m, '[data-class="c7"]'));
    await settle();
    await click($(m, '[data-action="preview"]'));
    await settle();
    await click($(m, '[data-action="move"]'));
    await settle();
    assert.match($(m, '[data-part="problem"]').textContent, words);
    assert.equal($(m, '[data-part="done"]'), null);
    assert.equal(Boolean($(m, '[data-part="preview"]')), keepsPreview);
    await m.unmount();
  }
});

test('someone who cannot read fees is not told who owes', async () => {
  const hidden = { ...page(), owingIds: [], items: page().items.map((i) => ({ ...i, owingPaise: null })) };
  const m = await mount(
    h(PromoteScreen, {
      source: source({ board: async () => board({ owing: null, classes: [{ ...seven, owing: null }] }), children: async () => hidden }),
    }),
  );
  await settle();
  await click($(m, '[data-class="c7"]'));
  await settle();
  assert.equal($(m, '[data-action="hold-owing"]'), null);
  assert.ok(!$(m, '[data-part="holds"]').textContent.includes(en.col.fees));
  assert.ok($(m, '[data-part="holds"]').textContent.includes(en.feesHidden));
  await m.unmount();
});

test('no next year yet, and no sections on this campus: said, with the way to fix it', async () => {
  const m = await mount(h(PromoteScreen, { source: source({ board: async () => board({ nextClasses: [] }) }) }));
  await settle();
  assert.match($(m, '[data-part="no-next-year"]').textContent, /no 2027-28 classes/);
  await click($(m, '[data-class="c7"]'));
  await settle();
  assert.ok($(m, '[data-part="no-targets"]'));
  assert.equal($(m, '[data-action="preview"]').disabled, true);
  await m.unmount();
});

test('the five states', async () => {
  const loading = await mount(h(PromoteScreen, { source: source({ board: () => new Promise(() => {}) }) }));
  assert.ok($(loading, '[data-skeleton="promote"]'));
  await loading.unmount();

  const empty = await mount(h(PromoteScreen, { source: source({ board: async () => board({ classes: [], nextClasses: [] }) }) }));
  await settle();
  assert.match(empty.container.textContent, /No classes for 2026-27/);
  assert.ok(empty.container.textContent.includes(en.openAcademic));
  await empty.unmount();

  const denied = await mount(h(PromoteScreen, { source: source({ board: async () => { throw new PromoteError(403); } }) }));
  await settle();
  assert.ok(denied.container.textContent.includes(en.module));
  assert.equal($(denied, '[data-part="stats"]'), null);
  await denied.unmount();

  const broken = await mount(h(PromoteScreen, { source: source({ board: async () => { throw new PromoteError(500); } }) }));
  await settle();
  assert.ok(broken.container.textContent.includes(en.failed));
  await broken.unmount();

  const gone = await mount(h(PromoteScreen, { source: source({ board: async () => { throw new PromoteError(0); } }) }));
  await settle();
  assert.ok(gone.container.textContent.includes(en.offline));
  await gone.unmount();

  // Offline with the page loaded: the page stays, the writes do not.
  const m = await mount(h(PromoteScreen, { source: source() }));
  await settle();
  await click($(m, '[data-class="c7"]'));
  await settle();
  await act_offline();
  assert.ok($(m, '[data-part="stats"]'));
  assert.ok($(m, '[data-part="offline-note"]'));
  assert.equal($(m, '[data-action="preview"]').disabled, true);
  await m.unmount();
});

async function act_offline() {
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  await settle();
}

test('every word exists in both languages', () => {
  const walk = (a, b, at = '') => {
    for (const key of Object.keys(a)) {
      if (typeof a[key] === 'object') walk(a[key], b[key], `${at}${key}.`);
      else assert.equal(typeof b[key], typeof a[key], `${at}${key}`);
    }
  };
  for (const locale of LOCALES) walk(en, stringsFor(locale).promote);
  const hi = stringsFor('hi').promote;
  assert.notEqual(hi.title, en.title);
  assert.match(hi.lead, /[ऀ-ॿ]/);
  assert.match(stringsFor('hi').nav.items['Promote a class'], /[ऀ-ॿ]/);
  assert.equal(stringsFor('en').nav.items['Promote a class'], 'Promote a class');
});
