import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The table every list uses.
 *
 * TanStack Table is headless, so what is worth testing is not that it renders
 * rows - it is the pager, which is the part that can lie. A count that
 * described the page rather than the result set would say "1-10 of 10" while a
 * hundred and forty-six students nobody fetched sat behind it.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { DataTable } = await import('../dist-test/ui/data-table.js');

const columns = [
  { id: 'name', header: 'Name', cell: ({ row }) => row.original.name },
  { id: 'form', header: 'Form', cell: ({ row }) => row.original.form },
];

const rows = (n, from = 1) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${from + i}`, name: `Child ${from + i}`, form: '9-A' }));

const render = (props) =>
  renderToStaticMarkup(h(DataTable, { label: 'Students', columns, data: rows(10), ...props }));

// ---------------------------------------------------------------- the table

test('the headers a screen declares are the headers it gets', async () => {
  const html = render({});
  assert.match(html, />Name</);
  assert.match(html, />Form</);
  assert.match(html, /aria-label="Students"/);
});

test('one row per record, and no more', async () => {
  // manualPagination: the server has already paged, and the table must not
  // slice what it was handed.
  const html = render({ data: rows(7) });
  // Counted as <tr>s in the body rather than by a class name: since S1-WEB-30
  // the row is `ui/table.tsx`'s TableRow and its classes are the design
  // system's, not this component's to assert on.
  const body = html.slice(html.indexOf('<tbody'));
  assert.equal((body.match(/<tr\b/g) ?? []).length, 7);
});

test('a row can say what state it is in, and says nothing when it is ordinary', async () => {
  /*
   * For lists whose rows are not all alike where the difference is the
   * point - a register in which three children out of forty are absent,
   * and finding those three by reading every row is what makes it a
   * wall. The component assigns no meaning and no colour: it puts the
   * screen's own word on the element and the screen's stylesheet
   * decides what that looks like.
   *
   * Nothing at all on an ordinary row, so a stylesheet can target
   * `[data-tone]` and catch exactly the exceptions.
   */
  const html = render({
    data: rows(3),
    rowTone: (row) => (row.id === 'r2' ? 'absent' : undefined),
  });
  assert.equal((html.match(/data-tone="absent"/g) ?? []).length, 1);
  assert.ok(!html.includes('data-tone="undefined"'), 'an ordinary row was given a tone');
});

test('a table with somewhere to go makes the whole row the target', async () => {
  // The design system's rule for a data row: "whole row is the hit target".
  // A row where only the name is clickable misses on a phone.
  const html = render({ onRow: () => {} });
  assert.match(html, /data-clickable="true"/);
  assert.match(html, /role="button"/);
  assert.match(html, /tabindex="0"/);
  // The 44px floor is on the row, not on a control inside it.
  assert.match(html, /--cos-layout-touch-target/);
});

test('a table with nowhere to go is not pretending to be clickable', async () => {
  const html = render({});
  assert.ok(!html.includes('data-clickable'));
  assert.ok(!html.includes('role="button"'));
});

// ---------------------------------------------------------------- the pager

test('the count is of everything that matches, not of what fitted on the page', async () => {
  // The whole reason paging is the server's. A table that counted its own rows
  // would quietly lose a hundred and forty-six students.
  const html = render({
    pager: { kind: 'pages', page: 1, pageSize: 10, total: 156, onPage: () => {} },
  });
  assert.match(html, /1–10 of 156/);
});

test('a later page counts from where it starts', async () => {
  const html = render({
    data: rows(10, 11),
    pager: { kind: 'pages', page: 2, pageSize: 10, total: 156, onPage: () => {} },
  });
  assert.match(html, /11–20 of 156/);
});

test('a partial last page counts what is actually on it', async () => {
  // Twenty-three against ten. Saying "21-30 of 23" is the arithmetic mistake
  // every hand-rolled pager makes once.
  const html = render({
    data: rows(3, 21),
    pager: { kind: 'pages', page: 3, pageSize: 10, total: 23, onPage: () => {} },
  });
  assert.match(html, /21–23 of 23/);
});

test('the ends of the range are dead ends, not wrapping ones', async () => {
  const first = render({
    pager: { kind: 'pages', page: 1, pageSize: 10, total: 23, onPage: () => {} },
  });
  // The steppers are arrows with their names in aria-label since the pager
  // gained numbered pages: the word "Previous" beside "1 2 3 … 16" is the
  // widest thing in the row and says least.
  assert.match(first, /aria-label="Previous page"/);
  assert.equal((first.match(/disabled=""/g) ?? []).length, 1);

  const last = render({
    data: rows(3, 21),
    pager: { kind: 'pages', page: 3, pageSize: 10, total: 23, onPage: () => {} },
  });
  assert.equal((last.match(/disabled=""/g) ?? []).length, 1);
});

test('one page of results has both ends disabled and still says the total', async () => {
  const html = render({
    data: rows(2),
    pager: { kind: 'pages', page: 1, pageSize: 10, total: 2, onPage: () => {} },
  });
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
  assert.match(html, /1–2 of 2/);
});

test('nothing at all says so rather than showing a range', async () => {
  const html = render({
    data: [],
    pager: { kind: 'pages', page: 1, pageSize: 10, total: 0, onPage: () => {} },
  });
  assert.match(html, /Nothing to show/);
  assert.ok(!html.includes('–'));
});

// -------------------------------------------------------------- the cursor

test('a walked list offers to show older, and nothing else', async () => {
  // An append-only trail is walked rather than jumped around, and a total for
  // it would be a count over a partitioned table that changes while you read.
  const html = render({ pager: { kind: 'more', hasMore: true, onMore: () => {} } });
  assert.match(html, /Show older/);
  assert.ok(!html.includes('Previous'));
  assert.ok(!html.includes(' of '));
});

test('the end of a walked list has no control at all', async () => {
  // A greyed-out "show older" at the bottom of a trail is a control that
  // exists to be disabled.
  const html = render({ pager: { kind: 'more', hasMore: false, onMore: () => {} } });
  assert.ok(!html.includes('Show older'));
  assert.ok(!html.includes('table-pager'));
});

test('a list with no pager shows no pager', async () => {
  assert.ok(!render({}).includes('table-pager'));
});

// --------------------------------------------------------------- sorting

const sortable = (over = {}) => ({
  by: null,
  descending: false,
  sortable: ['name'],
  onSort: () => {},
  ...over,
});

test('only the columns the server can order by become buttons', async () => {
  // A header that sorts nothing is the filter-chip problem again, wearing a
  // caret: a control that looks like it does something and does not.
  const html = render({ sort: sortable() });
  // One header is a button; the other is plain text in its cell.
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  assert.equal((head.match(/<button\b/g) ?? []).length, 1);
});

test('a sortable header says which way it is sorted, as a property not a caret', async () => {
  // aria-sort is what a screen reader reads. An arrow it cannot see is not an
  // answer to "which way is this ordered".
  const ascending = render({ sort: sortable({ by: 'name' }) });
  assert.match(ascending, /aria-sort="ascending"/);

  const descending = render({ sort: sortable({ by: 'name', descending: true }) });
  assert.match(descending, /aria-sort="descending"/);
});

test('only the sorted column claims an order', async () => {
  const html = render({ sort: sortable({ by: 'name', sortable: ['name', 'form'] }) });
  assert.equal((html.match(/aria-sort=/g) ?? []).length, 1);
});

test('an unsorted column still shows it can be sorted', async () => {
  // A control that appears on hover is a control nobody knows is there.
  const html = render({ sort: sortable({ by: null }) });
  assert.match(html, /↕/);
});

test('a table with no sort has no sort controls at all', async () => {
  const html = render({});
  assert.ok(!html.slice(0, html.indexOf('</thead>')).includes('<button'));
  assert.ok(!html.includes('aria-sort'));
});

// ------------------------------------------------------------- the wrapping

test('a wide table scrolls inside itself', async () => {
  // Otherwise it pushes the 238px nav rail off the screen, which is the one
  // thing the shell grid exists to prevent.
  // `TableWrapper` from src/ui is what scrolls, and overflow-x-auto is the
  // whole reason it exists.
  assert.match(render({}), /class="[^"]*overflow-x-auto/);
});

// ----------------------------------------------------------- the grid view

/*
 * The same table instance, drawn as cards.
 *
 * TanStack Table is headless: it owns the row model, the page and the sort,
 * and has no opinion about the markup. These tests are about that claim
 * holding - that the grid is the same list, paged and sorted the same way,
 * rather than a second list that happens to look similar.
 */
const card = (row) => h('article', { className: 'test-card' }, row.name);

test('the grid draws the same rows the table would', () => {
  const html = render({ view: 'grid', card });

  assert.equal(html.split('class="test-card"').length - 1, 10);
  // Not a table at all.
  assert.ok(!html.includes('<table'));
  // A list, because the cards are one column of records that happens to
  // wrap. Calling it a grid would promise two-dimensional navigation.
  assert.match(html, /role="list"[^>]*aria-label="Students"|aria-label="Students"[^>]*role="list"/);
});

test('the grid pages with the same pager the table uses', () => {
  // The reason the grid is a view of this component rather than its own: two
  // pagers is two things that know how this list pages, and they disagree the
  // first time either changes.
  const html = render({
    view: 'grid',
    card,
    pager: { kind: 'pages', page: 2, pageSize: 10, total: 156, onPage: () => {} },
  });
  assert.match(html, /11–20 of 156/);
  assert.match(html, /aria-label="Pages"/);
});

test('the grid can be sorted, because it has no headers to click', () => {
  // A grid that could not be ordered would be a worse list rather than a
  // different one.
  const html = render({
    view: 'grid',
    card,
    sort: { by: 'name', descending: false, sortable: ['name'], onSort: () => {} },
  });

  assert.match(html, /Sort by/);
  // The column's own header, not its id: "Name" is the word on the table, and
  // "name" is only what the API orders by.
  assert.match(html, /<button[^>]*data-slot="select-trigger"[^>]*aria-label="Sort by"[^>]*>(?:<span[^>]*>)?Name</);
  // And a column the server cannot order by is not offered here either - the
  // same rule the headers follow.
  assert.ok(!html.includes('value="form"'));
});

test('a card with somewhere to go is a button, not a div that listens', () => {
  const html = render({ view: 'grid', card, onRow: () => {} });
  assert.match(html, /<button[^>]*>\s*<article class="test-card"/);
});

test('a grid with no card renderer fails loudly rather than drawing nothing', () => {
  // Same reasoning as Screen's missing skeleton: an empty box reads as a
  // broken screen, and the mistake is in the call rather than in the data.
  assert.throws(() => render({ view: 'grid' }), /needs a `card` renderer/);
});
