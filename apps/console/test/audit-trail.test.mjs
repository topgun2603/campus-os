import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { tenant } from './fixture.mjs';

/**
 * The audit trail's dates, paging and download (S4-WEB-75).
 *
 * Effects do not run under react-dom/server, so what the screen decides is
 * kept in plain functions - the trail of pages, the date arithmetic, the
 * download outcome - and tested here directly.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { AuditScreen, AuditError, auditStatus, downloadTrail, exportQuery, initialFilters, lastDays, quickPick } =
  await import('../dist-test/audit/AuditScreen.js');
const { startTrail, nextTrail, previousTrail, currentPage, hasNext, hasPrevious, rangeQuery, addDays } = await import(
  '../dist-test/audit/trail.js'
);
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const NOW = new Date('2026-11-13T09:00:00Z');

const page = (label, nextCursor) => ({ items: [{ id: label }], ...(nextCursor ? { nextCursor } : {}) });

/** A loader over three pages that remembers what it was asked. */
function loader() {
  const calls = [];
  const pages = { null: page('p1', 'c2'), c2: page('p2', 'c3'), c3: page('p3') };
  const load = async (cursor, filters, size) => {
    calls.push({ cursor, filters, size });
    return pages[String(cursor)];
  };
  return { load, calls };
}

test('the screen opens on the last 30 days', () => {
  const f = initialFilters(NOW);
  assert.deepEqual(f, { entity: '', actor: '', from: '2026-10-15', to: '2026-11-13' });
  assert.equal(quickPick(f, NOW), '30');
  assert.deepEqual(lastDays(1, NOW), { from: '2026-11-13', to: '2026-11-13' });
  assert.equal(quickPick({ ...f, ...lastDays(7, NOW) }, NOW), '7');
  assert.equal(quickPick({ ...f, from: '2026-01-01' }, NOW), 'custom');
});

test('the date range reaches load() with the filters and the page size', async () => {
  const { load, calls } = loader();
  const filters = { ...initialFilters(NOW), entity: 'student' };
  await startTrail(load, filters, 25);
  assert.deepEqual(calls, [{ cursor: null, filters, size: 25 }]);
});

test('the last day is inclusive for the person and exclusive for the API', () => {
  // 13 Nov in India ends where 14 Nov begins: 2026-11-13T18:30:00Z.
  assert.deepEqual(rangeQuery('2026-11-01', '2026-11-13'), {
    from: '2026-10-31T18:30:00.000Z',
    to: '2026-11-13T18:30:00.000Z',
  });
  assert.deepEqual(rangeQuery('', ''), {});
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('Next then Previous returns the first page without fetching it again', async () => {
  const { load, calls } = loader();
  const filters = initialFilters(NOW);
  let trail = await startTrail(load, filters, 25);
  assert.equal(hasPrevious(trail), false);
  assert.equal(hasNext(trail), true);

  trail = await nextTrail(load, trail, filters, 25);
  assert.equal(currentPage(trail).items[0].id, 'p2');
  assert.equal(trail.index, 1);
  assert.equal(hasPrevious(trail), true);

  trail = previousTrail(trail);
  assert.equal(currentPage(trail).items[0].id, 'p1');
  assert.equal(calls.length, 2, 'one fetch for page 1, one for page 2, none for going back');

  // And forward again is from memory too.
  trail = await nextTrail(load, trail, filters, 25);
  assert.equal(currentPage(trail).items[0].id, 'p2');
  assert.equal(calls.length, 2);
});

test('the last page has no Next, and Next there does nothing', async () => {
  const { load, calls } = loader();
  const filters = initialFilters(NOW);
  let trail = await startTrail(load, filters, 25);
  trail = await nextTrail(load, trail, filters, 25);
  trail = await nextTrail(load, trail, filters, 25);
  assert.equal(currentPage(trail).items[0].id, 'p3');
  assert.equal(hasNext(trail), false);
  const again = await nextTrail(load, trail, filters, 25);
  assert.equal(again, trail);
  assert.equal(calls.length, 3);
});

test('a new page size starts again at page 1', async () => {
  const { load, calls } = loader();
  const filters = initialFilters(NOW);
  let trail = await startTrail(load, filters, 25);
  trail = await nextTrail(load, trail, filters, 25);
  assert.equal(trail.index, 1);

  // The screen answers a size or filter change by starting a new trail.
  trail = await startTrail(load, filters, 50);
  assert.equal(trail.index, 0);
  assert.deepEqual(calls.at(-1), { cursor: null, filters, size: 50 });
  assert.equal(hasPrevious(trail), false);
});

test('the download asks for what is filtered, in the API’s terms, and no cursor', () => {
  const query = new URLSearchParams(exportQuery({ entity: 'student', actor: '', from: '2026-11-01', to: '2026-11-13' }));
  assert.equal(query.get('entity'), 'student');
  assert.equal(query.get('from'), '2026-10-31T18:30:00.000Z');
  assert.equal(query.get('to'), '2026-11-13T18:30:00.000Z');
  assert.equal(query.has('cursor'), false);
  assert.equal(query.has('limit'), false);
  assert.equal(query.has('actor'), false);
});

test('a download hands the file over with the filters it was given', async () => {
  const seen = [];
  const saved = [];
  const blob = new Blob(['x']);
  const filters = initialFilters(NOW);
  const message = await downloadTrail(
    async (f) => {
      seen.push(f);
      return { blob, name: 'audit-a-b.csv' };
    },
    (b, name) => saved.push([b, name]),
    filters,
    t,
  );
  assert.equal(message, null);
  assert.deepEqual(seen, [filters]);
  assert.deepEqual(saved, [[blob, 'audit-a-b.csv']]);
});

test('a 422 shows the server’s sentence and saves nothing', async () => {
  const saved = [];
  const said = 'More than 50,000 events match. Narrow the dates and download again.';
  const message = await downloadTrail(
    async () => {
      throw new AuditError(422, said);
    },
    (...args) => saved.push(args),
    initialFilters(NOW),
    t,
  );
  assert.equal(message, said);
  assert.equal(saved.length, 0);
});

test('any other failure is a short line of ours, and offline says so', async () => {
  const fail = (error) => downloadTrail(async () => { throw error; }, () => {}, initialFilters(NOW), t);
  assert.equal(await fail(new AuditError(500)), t.audit.downloadFailed);
  assert.equal(await fail(new Error('boom')), t.audit.downloadFailed);
  assert.equal(await fail(new AuditError(0)), t.audit.downloadOffline);
});

test('a date filter is a filter: an empty range says nothing matched and offers to clear it', () => {
  const status = (filters) =>
    auditStatus({
      t,
      page: { items: [] },
      failure: null,
      filters,
      roles: ['principal'],
      onRetry: () => undefined,
      onClear: () => undefined,
    });
  const dated = status(initialFilters(NOW));
  assert.equal(dated.kind, 'empty');
  assert.equal(dated.what, t.audit.noMatch);
  assert.equal(dated.action, t.audit.clearFilters);
  assert.equal(status({ entity: '', actor: '', from: '', to: '' }).what, t.audit.nothingYet);
});

test('the screen draws the date range, the quick picks, the download and Previous / Next', () => {
  const html = renderToStaticMarkup(
    h(TenantProvider, { value: tenant() }, h(AuditScreen, { load: () => new Promise(() => {}) })),
  );
  assert.ok(html.includes('data-part="day-range"'));
  assert.ok(html.includes('data-quick="7"'));
  assert.ok(html.includes('data-part="download-csv"'));
  assert.ok(html.includes(t.audit.download));
});

test('Hindi has every new word', () => {
  const hi = stringsFor('hi');
  for (const key of ['dateFrom', 'dateTo', 'today', 'last7', 'last30', 'previous', 'next', 'rowsPerPage', 'download', 'downloadFailed']) {
    assert.ok(hi.audit[key] && hi.audit[key] !== t.audit[key], key);
  }
  assert.equal(hi.audit.page(2).includes('2'), true);
});
