import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The data-table kit (S4-PUB-19): the list's state in the URL and in the
 * API's query, and the table and the feed in every state they draw.
 *
 * What must hold: a link reopens the same list; a filter, a search or a page
 * size goes back to page 1; anything malformed in the address is dropped, not
 * sent; the API is asked in its own words; the table is never empty without
 * saying why; the pager counts the whole list, not the page.
 */
const ls = await import('../dist-test/data/list-state.js');
const { DataTableView, fixedControls } = await import('../dist-test/data/data-table.js');
const { DataListView } = await import('../dist-test/data/data-list.js');

const SPEC = {
  pageSizes: [10, 20, 50],
  defaultPageSize: 20,
  defaultSort: { id: 'createdAt', desc: true },
  sorts: { createdAt: { asc: 'oldest', desc: 'newest' }, stars: { asc: 'lowest', desc: 'highest' } },
  filters: ['stars', 'replied', 'from', 'to'],
  single: ['replied', 'from', 'to'],
};
const P = (s) => new URLSearchParams(s);

test('the address reads into a state, and an untouched list has a clean one', () => {
  const s = ls.readListState(P('page=3&size=50&sort=stars.asc&q=slow&stars=1,2,2&replied=false'), SPEC);
  assert.deepEqual(s, {
    page: 3,
    pageSize: 50,
    sort: { id: 'stars', desc: false },
    q: 'slow',
    filters: { stars: ['1', '2'], replied: ['false'] },
  });
  assert.equal(ls.writeListState(s, SPEC, P('tab=reviews')).toString(), 'tab=reviews&page=3&size=50&sort=stars.asc&q=slow&stars=1%2C2&replied=false');
  assert.equal(ls.writeListState(ls.firstPage(SPEC), SPEC, P('')).toString(), '', 'defaults stay out of the URL');
});

test('anything malformed or unknown in the address is dropped', () => {
  const s = ls.readListState(P('page=-4&size=999&sort=price.desc&evil=1&stars='), SPEC);
  assert.deepEqual(s, ls.firstPage(SPEC));
  assert.equal(ls.readListState(P('sort=stars.sideways'), SPEC).sort.id, 'createdAt');
  assert.equal(ls.readListState(P(`q=${'x'.repeat(300)}`), SPEC).q.length, 100);
});

test('two lists on a page keep to their own keys', () => {
  const a = { ...SPEC, prefix: 'r.' };
  const s = ls.withPage(ls.firstPage(a), 2);
  const url = ls.writeListState(s, a, P('page=7'));
  assert.equal(url.get('page'), '7', 'the other list’s page is left alone');
  assert.equal(url.get('r.page'), '2');
  assert.equal(ls.readListState(url, a).page, 2);
});

test('a filter, a search, a sort or a page size starts again at page 1; a page keeps them', () => {
  const on5 = ls.withPage(ls.firstPage(SPEC), 5);
  assert.equal(ls.withFilter(on5, 'stars', ['5']).page, 1);
  assert.equal(ls.withQuery(on5, 'fast').page, 1);
  assert.equal(ls.withPageSize(on5, 50).page, 1);
  assert.equal(ls.withSort(on5, { id: 'stars', desc: true }).page, 1);
  const both = ls.withFilters(on5, { from: ['2026-10-01'], to: ['2026-10-29'] });
  assert.deepEqual(both.filters, { from: ['2026-10-01'], to: ['2026-10-29'] });
  assert.deepEqual(ls.withFilter(both, 'from', []).filters, { to: ['2026-10-29'] }, 'an emptied filter is gone');
  assert.equal(ls.isFiltered(ls.firstPage(SPEC)), false);
  assert.equal(ls.isFiltered(both), true);
  assert.deepEqual(ls.cleared(ls.withPageSize(both, 50), SPEC), { ...ls.firstPage(SPEC), pageSize: 50 }, 'reset keeps the page size');
});

test('the API is asked in its own words', () => {
  const s = { page: 2, pageSize: 50, sort: { id: 'stars', desc: true }, q: ' slow ', filters: { stars: ['1', '2'], replied: ['false'] } };
  assert.equal(ls.toApiQuery(s, SPEC).toString(), 'page=2&pageSize=50&sort=highest&q=slow&stars=1%2C2&replied=false');
  const both = { ...s, filters: { replied: ['true', 'false'] } };
  assert.equal(ls.toApiQuery(both, SPEC).get('replied'), null, 'yes and no is no filter');
});

test('the pager keeps its width: first, last, the current and its neighbours', () => {
  assert.deepEqual(ls.pageNumbers(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(ls.pageNumbers(10, 40), [1, null, 9, 10, 11, null, 40]);
  assert.deepEqual(ls.pageNumbers(2, 40), [1, 2, 3, 4, null, 40]);
  assert.deepEqual(ls.pageNumbers(39, 40), [1, null, 37, 38, 39, 40]);
  assert.equal(ls.lastPage(0, 20), 1);
  assert.equal(ls.lastPage(41, 20), 3);
});

// ----------------------------------------------------------------- the view

const columns = [
  { id: 'course', header: 'Course', accessorFn: (r) => r.course, cell: (c) => c.getValue(), enableHiding: false },
  { id: 'stars', header: 'Stars', accessorFn: (r) => r.stars, cell: (c) => `${c.getValue()}★` },
  { id: 'createdAt', header: 'Written', accessorFn: (r) => r.at, cell: (c) => c.getValue() },
  { id: 'secret', header: 'Internal', accessorFn: () => 'hidden-cell', cell: (c) => c.getValue(), hiddenByDefault: true },
];
const rows = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, course: `Algebra ${i}`, stars: (i % 5) + 1, at: '2026-10-29' }));

const view = (over = {}) =>
  renderToString(
    createElement(DataTableView, {
      label: 'Reviews',
      columns,
      spec: SPEC,
      controls: fixedControls(ls.withPage(ls.firstPage(SPEC), 2)),
      status: { kind: 'ready', updating: false },
      data: { items: rows, total: 132, page: 2, pageSize: 20, facets: { stars: [1, 2, 3, 4, 5] } },
      rowId: (r) => r.id,
      facets: [
        {
          name: 'stars',
          title: 'Stars',
          options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}★` })),
          counts: (p) => Object.fromEntries((p.facets?.stars ?? []).map((n, i) => [String(i + 1), n])),
        },
      ],
      dates: true,
      empty: { title: 'No reviews yet', body: 'They come once learners rate a course.' },
      hidden: { secret: true },
      onHidden: () => undefined,
      density: 'comfortable',
      onDensity: () => undefined,
      onRetry: () => undefined,
      ...over,
    }),
  );

test('a page of rows: the pager counts the whole list, the sorted column says so, hidden columns are gone', () => {
  const html = view();
  assert.match(html, /Showing 21–40 of 132/);
  assert.match(html, /Page 2 of 7/);
  assert.equal((html.match(/data-row="/g) ?? []).length, 20);
  assert.match(html, /Algebra 7/);
  assert.match(html, /aria-sort="descending"/, 'the default sort is shown on its column');
  assert.doesNotMatch(html, /hidden-cell/);
  assert.match(html, /data-facet="stars"/);
  assert.match(html, /data-facet="dates"/);
  assert.doesNotMatch(html, /data-part="reset"/, 'nothing to reset');
});

test('loading draws skeleton rows in the table’s shape, and no pager', () => {
  const html = view({ status: { kind: 'loading' }, data: undefined });
  assert.equal((html.match(/data-state="loading"/g) ?? []).length, 8);
  assert.doesNotMatch(html, /data-part="pager"/);
  assert.match(html, /aria-busy="true"/);
});

test('empty says why: nothing yet, or nothing matching with a Reset', () => {
  const none = view({ data: { items: [], total: 0, page: 1, pageSize: 20 } });
  assert.match(none, /data-state="empty"/);
  assert.match(none, /No reviews yet/);
  const narrowed = view({
    controls: fixedControls(ls.withFilter(ls.firstPage(SPEC), 'stars', ['1'])),
    data: { items: [], total: 0, page: 1, pageSize: 20 },
  });
  assert.match(narrowed, /data-state="filtered"/);
  assert.match(narrowed, /data-part="reset"/);
});

test('each failure is its own state', () => {
  for (const [error, state] of [
    ['offline', 'offline'],
    ['forbidden', 'no-permission'],
    ['signed-out', 'signed-out'],
    ['server', 'error'],
  ]) {
    const html = view({ status: { kind: 'error', error }, data: undefined });
    assert.match(html, new RegExp(`data-state="${state}"`), error);
    assert.doesNotMatch(html, /data-row=/);
  }
  assert.match(view({ status: { kind: 'error', error: 'server' } }), /Try again/);
});

test('updating keeps the last page on screen, dimmed', () => {
  const html = view({ status: { kind: 'ready', updating: true } });
  assert.equal((html.match(/data-row="/g) ?? []).length, 20);
  assert.match(html, /opacity-60/);
});

test('a phone gets cards when the page gives a card', () => {
  const html = view({ card: (r) => createElement('strong', null, `card ${r.id}`) });
  assert.match(html, /data-card="r0"/);
  assert.match(html, /card r19/);
});

test('the feed: items, how many of how many, and Show more while there are more', () => {
  const page = (n, items) => ({ items, total: 5, page: n, pageSize: 2 });
  const html = renderToString(
    createElement(DataListView, {
      label: 'Reviews',
      itemKey: (x) => x.id,
      item: (x) => createElement('p', null, x.body),
      empty: { title: 'No reviews yet', body: 'Be the first.' },
      controls: fixedControls(ls.firstPage(SPEC)),
      status: { kind: 'ready', updating: false, more: true, loadingMore: false },
      pages: [page(1, [{ id: 'a', body: 'Clear' }, { id: 'b', body: 'Patient' }]), page(2, [{ id: 'c', body: 'Fun' }, { id: 'd', body: 'Slow' }])],
    }),
  );
  assert.match(html, /Patient/);
  assert.match(html, /4 of 5/);
  assert.match(html, /data-part="more"/);
  const empty = renderToString(
    createElement(DataListView, {
      label: 'Reviews',
      itemKey: (x) => x.id,
      item: () => null,
      empty: { title: 'No reviews yet', body: 'Be the first.' },
      controls: fixedControls(ls.firstPage(SPEC)),
      status: { kind: 'ready', updating: false, more: false, loadingMore: false },
      pages: [page(1, [])],
    }),
  );
  assert.match(empty, /data-state="empty"/);
});
