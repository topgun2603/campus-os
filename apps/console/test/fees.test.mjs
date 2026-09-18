import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * Fee structure.
 *
 * Effects do not run under react-dom/server, so the screen itself never
 * leaves its loading state here. What is tested is the grid - which is
 * the whole screen once a structure is chosen - and the state machine
 * that decides which of the five faces the list shows.
 *
 * The grid gets the attention because it is the part that can lie. It
 * shows totals a person adds up by eye before making a decision about
 * money, and a column that does not agree with its cells is worse than
 * no total at all.
 */
const { Grid, plansStatus, statusWord, toneOf } = await import(
  '../dist-test/fees/FeeStructureScreen.js'
);
const { FeesError } = await import('../dist-test/fees/fees.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');

const head = (id, name, over = {}) => ({
  id,
  key: name.toLowerCase(),
  name,
  concessionable: true,
  ordinal: 0,
  inUse: false,
  ...over,
});

const line = (feeHeadId, instalmentNo, amountPaise) => ({
  id: `${feeHeadId}-${instalmentNo}`,
  feeHeadId,
  head: feeHeadId,
  label: feeHeadId,
  instalmentNo,
  amountPaise,
  amount: '',
  dueOn: null,
});

const structure = (over = {}) => ({
  id: 'str-1',
  branchId: 'b-1',
  academicYear: '2026-27',
  name: 'Class 6 - standard',
  classId: 'c-1',
  className: 'Class 6',
  instalments: 3,
  status: 'draft',
  totalPaise: 5050000,
  total: '₹50,500',
  editable: true,
  lines: [
    line('tuition', 1, 1600000),
    line('tuition', 2, 1600000),
    line('tuition', 3, 1600000),
    line('exam', 1, 250000),
  ],
  ...over,
});

const grid = (over = {}, heads = [head('tuition', 'Tuition'), head('exam', 'Board exam')]) =>
  renderToStaticMarkup(
    h(Grid, {
      structure: structure(over),
      heads,
      source: {},
      t,
      onChanged: () => {},
    }),
  );

// ------------------------------------------------------------ the grid

test('the totals agree with the cells they are under', () => {
  /*
   * The one thing a fee grid must not get wrong. Somebody checks the
   * year total against a figure they were given on paper, and a total
   * that does not match its own column is a number nobody can trust.
   */
  const html = grid();

  // Tuition ₹16,000 × 3 = ₹48,000, plus a ₹2,500 exam fee in the first
  // instalment: ₹50,500 for the year, ₹18,500 in instalment one.
  assert.match(html, /₹48,000/, 'the tuition row totals its three instalments');
  assert.match(html, /₹18,500/, 'the first instalment totals its two heads');
  assert.match(html, /₹50,500/, 'the year totals everything');
});

test('a draft can be typed into; anything else cannot', () => {
  const draft = grid({ status: 'draft', editable: true });
  assert.match(draft, /<input/, 'a draft has amount inputs');
  assert.match(draft, /Save amounts/);

  const active = grid({ status: 'active', editable: false });
  assert.doesNotMatch(active, /<input/, 'an active structure is read-only');
  assert.doesNotMatch(active, /Save amounts/);
  assert.match(active, /amounts are closed/);
});

test('putting it in force is offered only while it is a draft', () => {
  // Activating is the approval. Offering it on something already in
  // force would be a button that does nothing.
  assert.match(grid({ status: 'draft' }), /Put in force/);
  assert.doesNotMatch(grid({ status: 'active', editable: false }), /Put in force/);
  assert.match(grid({ status: 'active', editable: false }), /Reopen as draft/);
});

test('every head is a row, not only the ones already priced', () => {
  /*
   * A grid that showed only priced heads would make adding one a
   * separate act with its own button, when the thing somebody is doing
   * is filling in a table.
   */
  const html = grid({}, [
    head('tuition', 'Tuition'),
    head('exam', 'Board exam'),
    head('transport', 'Transport'),
  ]);
  assert.match(html, /Transport/);
});

test('a head that cannot be waived says so on its row', () => {
  // It matters at the moment somebody is deciding the amount: a
  // government examination fee the school only collects is not theirs
  // to discount.
  const html = grid({}, [head('exam', 'Board exam', { concessionable: false })]);
  assert.match(html, /not waivable/);
});

test('an empty cell reads as empty, not as zero', () => {
  /*
   * A grid of typed zeroes looks like a decision somebody made; a
   * blank is a question nobody has answered yet. The totals underneath
   * do say ₹0, and should - the sum of nothing is nothing.
   */
  const html = grid({ lines: [] });
  assert.match(html, /value=""/, 'an unpriced cell is blank');
  assert.match(html, /placeholder="0"/, 'and says what would go in it');

  const readOnly = grid({ lines: [], status: 'active', editable: false });
  assert.match(readOnly, /—/, 'read-only, an unpriced cell is a dash rather than ₹0');
});

test('every cell is labelled for somebody who cannot see the column', () => {
  const html = grid();
  assert.match(html, /aria-label="Tuition, instalment 2, in rupees"/);
});

// --------------------------------------------------------- the five states

test('loading, until the structures arrive', () => {
  assert.equal(
    plansStatus({ t, structures: null, failure: null, roles: [], onRetry: () => {} }).kind,
    'loading',
  );
});

test('empty says what to do, not that something went wrong', () => {
  const state = plansStatus({ t, structures: [], failure: null, roles: [], onRetry: () => {} });
  assert.equal(state.kind, 'empty');
  assert.match(state.action, /Create one/);
});

test('a 403 is no permission, and names the module a school would grant', () => {
  const state = plansStatus({
    t,
    structures: null,
    failure: new FeesError(403),
    roles: ['clerk'],
    onRetry: () => {},
  });
  assert.equal(state.kind, 'noPermission');
  assert.equal(state.module, 'fee structure');
});

test('any other failure is an error that says nothing was written', () => {
  const state = plansStatus({
    t,
    structures: null,
    failure: new FeesError(500),
    roles: [],
    onRetry: () => {},
  });
  assert.equal(state.kind, 'error');
  // A read that did not answer changed nothing, and saying so is the
  // difference between "try again" and "check what happened first".
  assert.equal(state.wrote, 'nothing');
});

// ------------------------------------------------------------- the words

test('a status the console has not learned still shows something', () => {
  assert.equal(statusWord(t, 'draft'), 'Draft');
  assert.equal(statusWord(t, 'paused'), 'paused', 'the API’s own word beats a blank pill');
});

test('the three statuses are told apart by tone', () => {
  assert.equal(toneOf('active'), 'paid');
  assert.equal(toneOf('draft'), 'pending');
  assert.equal(toneOf('archived'), 'skipped');
});
