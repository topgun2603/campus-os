import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, failing, h, mount, settle, type, window } from './platform-harness.mjs';

/**
 * Board templates (S4-PLT-38): the figures and a board's class-by-subject
 * grid; a ticked cell saved as the API wants it; a state's holidays added and
 * removed; a preview before an apply, which says what it added and that
 * terms are not applied; refusals and the five states.
 */
const { TemplatesScreen, TemplatesError, inputOf, toggle } = await import('../dist-test/platform/TemplatesScreen.js');
const { openFromDraft, EMPTY_DRAFT } = await import('../dist-test/platform/OpenSchoolForm.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const bands = [
  { label: 'A', minPct: 50, maxPct: 100, gradePoint: null, passes: true, remark: 'Good' },
  { label: 'E', minPct: 0, maxPct: 50, gradePoint: null, passes: false, remark: null },
];
const boardOf = (board, over = {}) => ({
  board,
  edited: false,
  updatedBy: null,
  updatedAt: null,
  subjects: [{ code: 'ENG', name: 'English' }, { code: 'MATH', name: 'Mathematics' }],
  classes: [{ name: 'Class 1', ordinal: 1, subjects: ['ENG'] }, { name: 'Class 2', ordinal: 2, subjects: ['ENG', 'MATH'] }],
  grading: { name: 'Two-band', bands },
  terms: ['Term 1', 'Term 2'],
  ...over,
});
const library = () => ({
  academicYear: '2026-27',
  boards: ['cbse', 'icse', 'state', 'ib', 'igcse', 'other'].map((b) => boardOf(b, b === 'icse' ? { edited: true, updatedBy: 'Ops', updatedAt: '2026-11-01T00:00:00Z' } : {})),
  states: [{ code: '33', name: 'Tamil Nadu', holidays: 1 }, { code: '32', name: 'Kerala', holidays: 0 }],
});
const calendar = (extra = []) => ({
  stateCode: '33',
  stateName: 'Tamil Nadu',
  academicYear: '2026-27',
  holidays: [{ id: null, date: '2026-08-15', title: 'Independence Day', national: true }, { id: 'h-1', date: '2027-01-15', title: 'Pongal', national: false }, ...extra],
});
const plan = (applied = false) => ({
  schoolId: 's-1',
  board: 'cbse',
  stateCode: '33',
  academicYear: '2026-27',
  campuses: 1,
  classes: { add: ['Class 2'], kept: ['Class 1'] },
  subjects: { add: ['MATH'], kept: ['ENG'] },
  links: 2,
  grading: 'add',
  gradingName: 'Two-band',
  holidaysToAdd: [{ date: '2027-01-15', title: 'Pongal' }],
  holidaysKept: [{ date: '2026-08-15', title: 'Independence Day' }],
  termsNotApplied: ['Term 1', 'Term 2'],
  applied,
});

window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;

async function choose(scope, label, option) {
  const trigger = scope.querySelector(`[role="combobox"][aria-label="${label}"]`);
  await act(async () => {
    trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await click([...window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent.startsWith(option)));
}

function fake(over = {}) {
  const calls = { save: [], add: [], remove: [], preview: [], apply: [] };
  return {
    calls,
    source: {
      library: async () => (over.library ? over.library() : library()),
      save: async (board, body) => (calls.save.push([board, body]), over.save ? over.save() : boardOf(board, { ...body, edited: true, updatedBy: 'Ops', updatedAt: '2026-11-02T00:00:00Z' })),
      holidays: async () => calendar(),
      addHoliday: async (state, date, title) => (calls.add.push([state, date, title]), calendar([{ id: 'h-2', date, title, national: false }])),
      removeHoliday: async (state, id) => (calls.remove.push([state, id]), { ...calendar(), holidays: calendar().holidays.filter((x) => x.id !== id) }),
      preview: async (id, body) => (calls.preview.push([id, body]), plan()),
      apply: async (id, body) => (calls.apply.push([id, body]), over.apply ? over.apply() : plan(true)),
      schools: async () => [{ id: 's-1', name: 'Lotus Valley' }],
      school: async () => ({ board: 'cbse', stateCode: '33' }),
    },
  };
}

test('pure: inputOf drops the bookkeeping and an empty remark; toggle adds and removes a subject', () => {
  const input = inputOf(boardOf('cbse'));
  assert.deepEqual(Object.keys(input), ['subjects', 'classes', 'grading', 'terms']);
  assert.equal('remark' in input.grading.bands[1], false);
  assert.deepEqual(toggle(input, 'Class 1', 'MATH').classes[0].subjects, ['ENG', 'MATH']);
  assert.deepEqual(toggle(input, 'Class 2', 'ENG').classes[1].subjects, ['MATH']);
});

test('ready: figures, the board pills and the grid; another board shows who edited it', async () => {
  const m = await mount(h(TemplatesScreen, { source: fake().source }));
  const cards = m.all('[data-part="stat-card"]').map((c) => c.textContent);
  assert.match(cards[0], /Boards.*6.*1 edited/);
  assert.match(cards[1], /Classes.*2/);
  assert.match(cards[3], /States with holidays.*1/);
  assert.equal(m.q('[data-cell="Class 1|ENG"]').getAttribute('data-state'), 'checked');
  assert.equal(m.q('[data-cell="Class 1|MATH"]').getAttribute('data-state'), 'unchecked');
  assert.match(m.q('[data-part="edited"]').textContent, /built-in/);
  await click(m.q('[data-board="icse"]'));
  assert.match(m.q('[data-part="edited"]').textContent, /Edited by Ops/);
  assert.match(m.q('[data-part="terms"]').textContent, /Not applied to schools yet/);
  await m.unmount();
});

test('a ticked cell is saved whole; a refusal is said', async () => {
  const { source, calls } = fake();
  const m = await mount(h(TemplatesScreen, { source }));
  assert.ok(m.q('[data-part="save"]').disabled, 'nothing to save yet');
  await click(m.q('[data-cell="Class 1|MATH"]'));
  assert.match(m.q('[data-part="save-note"]').textContent, /not saved yet/);
  await click(m.q('[data-part="save"]'));
  await settle();
  assert.equal(calls.save[0][0], 'cbse');
  assert.deepEqual(calls.save[0][1].classes[0], { name: 'Class 1', ordinal: 1, subjects: ['ENG', 'MATH'] });
  assert.match(m.q('[data-part="save-note"]').textContent, /Saved/);
  await m.unmount();

  const refused = await mount(h(TemplatesScreen, { source: fake({ save: failing(TemplatesError, 400, 'Class 1 takes LATIN, which is not one of the template’s subjects.') }).source }));
  await click(refused.q('[data-cell="Class 2|ENG"]'));
  await click(refused.q('[data-part="save"]'));
  await settle();
  assert.match(refused.q('[data-part="save-note"]').textContent, /LATIN/);
  await refused.unmount();
});

test('a state holiday is added and removed; a national one cannot be', async () => {
  const { source, calls } = fake();
  const m = await mount(h(TemplatesScreen, { source }));
  assert.match(m.q('[data-holiday="2026-08-15"]').textContent, /National/);
  assert.equal(m.q('[data-holiday="2026-08-15"] [data-part="remove-holiday"]'), null);
  await click(m.q('[data-holiday="2027-01-15"] [data-part="remove-holiday"]'));
  await settle();
  assert.deepEqual(calls.remove, [['33', 'h-1']]);
  assert.equal(m.q('[data-holiday="2027-01-15"]'), null);
  await type(m.q('[data-field="holiday-title"]'), 'Deepavali');
  assert.ok(m.q('[data-part="add-holiday"]').disabled, 'no date chosen yet');
  await m.unmount();
});

test('apply: preview first, then apply; what was added and that terms were not', async () => {
  const { source, calls } = fake();
  const m = await mount(h(TemplatesScreen, { source }));
  assert.ok(m.q('[data-part="apply-now"]').disabled, 'no preview yet');
  await choose(m.q('[data-part="apply"]'), 'School', 'Lotus Valley');
  await settle();
  await click(m.q('[data-part="preview"]'));
  await settle();
  assert.deepEqual(calls.preview, [['s-1', { board: 'cbse', academicYear: '2026-27', stateCode: '33' }]], 'the school’s own board and state');
  assert.match(m.q('[data-plan="classes"]').textContent, /1 class to add, 1 already there.*Class 2/);
  assert.match(m.q('[data-plan="holidays"]').textContent, /1 holiday to add, 1 already closed.*Pongal/);
  assert.match(m.q('[data-plan="terms"]').textContent, /Not applied: the terms \(Term 1, Term 2\)/);
  await click(m.q('[data-part="apply-now"]'));
  await settle();
  assert.equal(calls.apply.length, 1);
  assert.match(m.q('[data-part="plan-head"]').textContent, /Applied/);
  assert.ok(m.q('[data-part="apply-now"]').disabled, 'not twice from one preview');
  await m.unmount();
});

test('the add-a-school form sends applyTemplate only when it is turned off', () => {
  const good = { ...EMPTY_DRAFT, name: 'Sunrise School', slug: 'sunrise', adminName: 'Anita', adminPhone: '+919876543210', planId: 'plan-1' };
  assert.equal('applyTemplate' in openFromDraft(good).body, false);
  assert.equal(openFromDraft({ ...good, applyTemplate: false }).body.applyTemplate, false);
});

test('no-permission, offline and error', async () => {
  const denied = await mount(h(TemplatesScreen, { source: { ...fake().source, library: failing(TemplatesError, 403) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(TemplatesScreen, { source: { ...fake().source, library: failing(TemplatesError, 0) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const broken = await mount(h(TemplatesScreen, { source: { ...fake().source, library: failing(TemplatesError, 500) } }));
  assert.match(broken.container.textContent, /could not be read/);
  await broken.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').templates;
  const hi = stringsFor('hi').templates;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
  assert.ok(stringsFor('hi').platformSchool.applyTemplate);
});
