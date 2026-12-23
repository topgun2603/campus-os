import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';


/**
 * The library's Reports and Stock check tabs (S4-WEB-147), on S4-API-130: the
 * figures over a range, the overdue list as a file, and a walk of the shelves -
 * start, scan with each answer said at once, the missing list, and close with
 * or without recording the missing as lost. The five states of each, and the
 * controls following the library grant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/library',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
});
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LibraryScreen } = await import('../dist-test/library/LibraryScreen.js');
const { ReportsPanel, rangeOk, daysBefore } = await import('../dist-test/library/ReportsPanel.js');
const { StockCheckPanel } = await import('../dist-test/library/StockCheckPanel.js');
const { apiLibraryReportsSource } = await import('../dist-test/library/library-reports.source.js');
const { LibraryError } = await import('../dist-test/library/library.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const rs = t.libraryReports;
const noop = () => undefined;

const REPORT = {
  from: '2026-11-23',
  to: '2026-12-22',
  issued: 12,
  returned: 9,
  lost: 1,
  staffLoans: 2,
  returnedLate: 3,
  overdueNow: 4,
  mostBorrowed: [
    { titleId: 't1', title: 'Malgudi Days', author: 'R. K. Narayan', loans: 5 },
    { titleId: 't2', title: 'Wings of Fire', author: null, loans: 1 },
  ],
  byClass: [
    { classId: 'k8', className: 'Grade 8', loans: 7, borrowers: 4 },
    { classId: null, className: null, loans: 1, borrowers: 1 },
  ],
  fines: { chargedPaise: 25300, settledPaise: 300, waivedPaise: 25000, owedPaise: 0 },
};
const NOTHING = { ...REPORT, issued: 0, returned: 0, lost: 0, staffLoans: 0, returnedLate: 0, overdueNow: 0, mostBorrowed: [], byClass: [] };

const check = (over = {}) => ({
  id: 'k1',
  branchId: 'branch-main',
  state: 'open',
  startedAt: '2026-12-22T04:30:00.000Z',
  startedBy: 'Asha (Librarian)',
  closedAt: null,
  closedBy: null,
  markedLost: null,
  note: null,
  seen: 1,
  expected: 3,
  onLoan: 2,
  missing: 2,
  missingCopies: [
    { copyId: 'c2', accessionNo: 'MD-2', titleId: 't1', title: 'Malgudi Days', status: 'on_hold' },
    { copyId: 'c3', accessionNo: 'WF-2', titleId: 't2', title: 'Wings of Fire', status: 'available' },
  ],
  ...over,
});
const OLD = check({ id: 'k0', state: 'closed', closedAt: '2026-04-02T10:00:00.000Z', closedBy: 'Asha', markedLost: 1, note: 'Annual', seen: 90, missing: 3, missingCopies: [] });

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { report: [], overdue: [], checks: [], check: [], start: [], scan: [], close: [] };
  const answer = async (key, fallback) => {
    const value = over[key];
    if (value instanceof Error) throw value;
    if (typeof value === 'function') return value();
    return value ?? fallback;
  };
  return {
    calls,
    async report(range) {
      calls.report.push(range);
      return answer('report', REPORT);
    },
    async overdueCsv(branchId) {
      calls.overdue.push(branchId);
      return answer('overdue', { blob: new Blob(['x']), fileName: 'library-overdue-2026-12-22.csv' });
    },
    async checks(branchId) {
      calls.checks.push(branchId);
      return answer('checks', { items: [{ ...check(), missingCopies: [] }, OLD] });
    },
    async check(id) {
      calls.check.push(id);
      return answer('check', check());
    },
    async startCheck(branchId) {
      calls.start.push(branchId);
      return answer('start', check({ seen: 0, missing: 3 }));
    },
    async scan(checkId, accessionNo) {
      calls.scan.push([checkId, accessionNo]);
      return answer('scan', {
        result: 'seen',
        copy: { copyId: 'c3', accessionNo: 'WF-2', titleId: 't2', title: 'Wings of Fire', status: 'available' },
        check: { ...check({ seen: 2, missing: 1 }), missingCopies: [] },
      });
    },
    async closeCheck(checkId, markMissingLost, note) {
      calls.close.push([checkId, markMissingLost, note]);
      return answer('close', check({ state: 'closed', closedAt: '2026-12-22T09:00:00.000Z', closedBy: 'Asha', markedLost: markMissingLost ? 1 : 0, missingCopies: [] }));
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

const WRITER = [{ key: 'library', level: 'W' }];

async function mountPanel(element, { ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant(ctx) }, h(ModulesProvider, { value: { modules: WRITER, signOut: noop } }, h(LanguageProvider, { locale, setLocale: noop }, element))),
    );
  });
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    $,
    $$: (sel) => [...container.querySelectorAll(sel)],
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
const reportsPanel = (source, save = noop) => h(ReportsPanel, { source, t, save });
const stockPanel = (source, write = true) => h(StockCheckPanel, { source, t, locale: 'en', write });

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

// ------------------------------------------------------------- the tabs

test('with the reports source the screen has Desk, Reports and Stock check tabs; without it, the desk alone', async () => {
  const empty = { items: [], page: 1, pageSize: 25, total: 0 };
  const library = {
    read: async () => ({
      overview: { titles: 0, copies: 0, onLoan: 0, overdue: 0, accruingFinesPaise: 0, owedFinesPaise: 0, holdsWaiting: 0, holdsReady: 0 },
      titles: empty,
      loans: empty,
      holds: empty,
    }),
    titles: async () => empty,
    loans: async () => empty,
    holds: async () => empty,
  };
  const reports = fakeSource();
  const withTabs = await mountPanel(h(LibraryScreen, { source: library, reports }));
  const tabs = withTabs.$$('[role="tab"]').map((tab) => tab.textContent);
  assert.deepEqual(tabs, [rs.tabs.desk, rs.tabs.reports, rs.tabs.stock]);
  assert.equal(reports.calls.report.length, 0, 'a tab reads nothing until opened');
  await click(withTabs.$$('[role="tab"]')[1]);
  await settle();
  assert.ok(withTabs.$('[data-panel="reports"]'));
  assert.equal(reports.calls.report.length, 1);
  await click(withTabs.$$('[role="tab"]')[2]);
  await settle();
  assert.ok(withTabs.$('[data-panel="stock-check"]'));
  await withTabs.unmount();

  const alone = await mountPanel(h(LibraryScreen, { source: library }));
  assert.equal(alone.$$('[role="tab"]').length, 0);
  await alone.unmount();
});

// ---------------------------------------------------------------- reports

test('reports: the skeleton, then the figures, the titles borrowed most, by class, and the fines', async () => {
  let release;
  const source = fakeSource({ report: () => new Promise((r) => (release = () => r(REPORT))) });
  const { $, $$, unmount } = await mountPanel(reportsPanel(source));
  assert.ok($('[data-part="report-skeleton"]'), 'loading');
  await act(async () => release());
  await settleMotion();
  assert.equal($('[data-figure="issued"] [data-part="value"]').textContent, '12');
  assert.equal($('[data-figure="overdueNow"] [data-part="value"]').className.includes('text-destructive'), true);
  assert.deepEqual($$('[data-part="most-borrowed"] li').map((li) => li.dataset.title), ['t1', 't2']);
  assert.match($('[data-title="t1"]').textContent, /Malgudi Days · R\. K\. Narayan · 5 loans/);
  assert.match($('[data-class="none"]').textContent, new RegExp(rs.noClass));
  assert.equal($('[data-fine="charged"] [data-part="value"]').textContent, '₹253');
  assert.equal($('[data-fine="waived"] [data-part="value"]').textContent, '₹250');
  const asked = source.calls.report[0];
  assert.equal(asked.to, asked.to.slice(0, 10));
  assert.equal(asked.from, daysBefore(asked.to, 29), 'the last thirty days to start');
  assert.equal(asked.branchId, undefined, 'every campus to start');
  await unmount();
});

test('reports: the range and the campus ask again; a backwards range is refused before asking', async () => {
  const source = fakeSource();
  const { $, unmount } = await mountPanel(reportsPanel(source));
  await type($('[data-field="from"]'), '2026-04-01');
  await settle();
  assert.equal(source.calls.report.at(-1).from, '2026-04-01');
  await type($('[data-field="campus"]'), 'branch-north');
  await settle();
  assert.equal(source.calls.report.at(-1).branchId, 'branch-north');
  const before = source.calls.report.length;
  await type($('[data-field="from"]'), '2027-12-01');
  await settle();
  assert.equal(source.calls.report.length, before, 'not asked');
  assert.equal($('[data-part="bad-range"]').textContent, rs.badRange);
  assert.equal(rangeOk('2026-01-01', '2026-12-31'), true);
  assert.equal(rangeOk('2025-01-01', '2026-06-01'), false, 'over a year');
  assert.equal(rangeOk('2026-13-01', '2026-12-01'), false);
  await unmount();
});

test('reports: empty when nothing moved, error with a retry, offline, and no permission', async () => {
  const empty = await mountPanel(reportsPanel(fakeSource({ report: NOTHING })));
  assert.match(empty.$('[data-panel="reports"]').textContent, new RegExp(rs.noBorrowing));
  await empty.unmount();

  let fail = true;
  const flaky = fakeSource({ report: () => (fail ? Promise.reject(new LibraryError(500)) : Promise.resolve(REPORT)) });
  const error = await mountPanel(reportsPanel(flaky));
  assert.match(error.$('[data-panel="reports"]').textContent, new RegExp(rs.failed));
  fail = false;
  const retry = [...error.$$('button')].find((b) => /try again/i.test(b.textContent));
  assert.ok(retry, 'a retry button');
  await click(retry);
  await settleMotion();
  assert.ok(error.$('[data-figure="issued"]'));
  await error.unmount();

  const offline = await mountPanel(reportsPanel(fakeSource({ report: new LibraryError(0) })));
  assert.match(offline.$('[data-panel="reports"]').textContent, new RegExp(rs.offline));
  await offline.unmount();

  const refused = await mountPanel(reportsPanel(fakeSource({ report: new LibraryError(403) })));
  assert.ok(refused.$('[data-panel="reports"] [data-state="noPermission"]'), 'the no-permission state');
  await refused.unmount();
});

test('the overdue list downloads as the file the server named, and says so; a failure says why', async () => {
  const saved = [];
  const source = fakeSource();
  const { $, unmount } = await mountPanel(reportsPanel(source, (blob, name) => saved.push(name)));
  await click($('[data-action="download-overdue"]'));
  await settle();
  assert.deepEqual(saved, ['library-overdue-2026-12-22.csv']);
  assert.equal($('[data-part="notice"]').textContent, rs.downloaded);
  await unmount();

  const down = await mountPanel(reportsPanel(fakeSource({ overdue: new LibraryError(0) })));
  await click(down.$('[data-action="download-overdue"]'));
  await settle();
  assert.equal(down.$('[data-part="notice"]').textContent, rs.offline);
  await down.unmount();
});

// ------------------------------------------------------------ stock check

test('stock check: a campus must be chosen first where there are two, then the open check shows', async () => {
  const source = fakeSource();
  const { $, unmount } = await mountPanel(stockPanel(source));
  assert.equal($('[data-part="pick-campus"]').textContent, rs.pickCampus);
  assert.equal(source.calls.checks.length, 0);
  await type($('#library-stock-campus'), 'branch-main');
  await settle();
  assert.deepEqual(source.calls.checks, ['branch-main']);
  assert.deepEqual(source.calls.check, ['k1']);
  assert.equal($('[data-count="missing"] [data-part="value"]').textContent, '2');
  assert.deepEqual([...window.document.querySelectorAll('[data-missing]')].map((li) => li.dataset.missing), ['MD-2', 'WF-2']);
  assert.match($('[data-missing="MD-2"]').textContent, new RegExp(rs.statuses.on_hold));
  assert.match($('[data-part="history"]').textContent, /90 seen, 3 missing, 1 recorded lost · Annual/);
  await unmount();
});

const oneCampus = { branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' } };

test('stock check: each scan is said at once, the box clears, and the counts follow', async () => {
  const source = fakeSource();
  const { $, unmount } = await mountPanel(stockPanel(source), { ctx: oneCampus });
  const box = $('[data-field="accession"]');
  await type(box, 'wf-2');
  await submit($('[data-form="scan"]'));
  await settleMotion();
  assert.deepEqual(source.calls.scan, [['k1', 'wf-2']]);
  assert.equal($('[data-part="scan-result"]').dataset.result, 'seen');
  assert.equal($('[data-part="scan-result"]').textContent, rs.results.seen('WF-2', 'Wings of Fire'));
  assert.equal(box.value, '', 'ready for the next');
  await unmount();

  for (const [result, said] of [
    ['again', rs.results.again('MD-1')],
    ['on_loan', rs.results.on_loan('MD-1')],
    ['lost', rs.results.lost('MD-1')],
    ['unknown', rs.results.unknown('ZZ-1')],
  ]) {
    const copy = result === 'unknown' ? null : { copyId: 'c1', accessionNo: 'MD-1', titleId: 't1', title: 'Malgudi Days', status: 'available' };
    const s = fakeSource({ scan: { result, copy, check: { ...check(), missingCopies: [] } } });
    const m = await mountPanel(stockPanel(s), { ctx: oneCampus });
    await type(m.$('[data-field="accession"]'), result === 'unknown' ? 'ZZ-1' : 'MD-1');
    await submit(m.$('[data-form="scan"]'));
    await settleMotion();
    assert.equal(m.$('[data-part="scan-result"]').textContent, said, result);
    await m.unmount();
  }
});

test('stock check: a refused scan says the API’s sentence', async () => {
  const source = fakeSource({ scan: new LibraryError(409, 'This stock check is closed.') });
  const { $, unmount } = await mountPanel(stockPanel(source), { ctx: oneCampus });
  await type($('[data-field="accession"]'), 'MD-1');
  await submit($('[data-form="scan"]'));
  await settleMotion();
  assert.equal($('[data-part="scan-result"]').textContent, 'This stock check is closed.');
  await unmount();
});

test('stock check: close in a dialog, recording the missing as lost, with a note', async () => {
  const source = fakeSource();
  const { $, unmount } = await mountPanel(stockPanel(source), { ctx: oneCampus });
  await click($('[data-action="close-check"]'));
  await settleMotion();
  const dialog = $('[data-dialog="close-check"]');
  assert.ok(dialog, 'a dialog, not the page');
  assert.match(dialog.textContent, new RegExp(rs.closeLead(2).replace(/[.]/g, '\\.')));
  await click(dialog.querySelector('[data-field="mark-lost"]'));
  await type(dialog.querySelector('[data-field="note"]'), 'Annual check');
  await submit(dialog.querySelector('[data-part="close-ask"]'));
  await settleMotion();
  assert.deepEqual(source.calls.close, [['k1', true, 'Annual check']]);
  assert.equal($('[data-part="notice"]').textContent, rs.closed(2, 1));
  await unmount();
});

test('stock check: none ever run offers the start to W, and starting shows the open check', async () => {
  let started = false;
  const source = fakeSource({
    checks: () => ({ items: started ? [{ ...check({ seen: 0, missing: 3 }), missingCopies: [] }] : [] }),
    start: () => ((started = true), check({ seen: 0, missing: 3 })),
  });
  const { $, unmount } = await mountPanel(stockPanel(source), { ctx: oneCampus });
  assert.match($('[data-panel="stock-check"]').textContent, new RegExp(rs.noCheck));
  const start = [...window.document.querySelectorAll('button')].find((b) => b.textContent === rs.start);
  assert.ok(start, 'the empty state offers the start');
  await click(start);
  await settle();
  assert.deepEqual(source.calls.start, ['branch-main']);
  assert.ok($('[data-part="open-check"]'));
  assert.equal($('[data-part="notice"]').textContent, rs.started);
  await unmount();
});

test('stock check: a reader sees the check and the missing, but no scan, no close and no start', async () => {
  const source = fakeSource();
  const { $, unmount } = await mountPanel(stockPanel(source, false), { ctx: oneCampus });
  assert.ok($('[data-part="open-check"]'));
  assert.equal($('[data-form="scan"]'), null);
  assert.equal($('[data-action="close-check"]'), null);
  assert.equal($('[data-part="read-only"]').textContent, rs.readOnly);
  await unmount();

  const none = await mountPanel(stockPanel(fakeSource({ checks: { items: [] } }), false), { ctx: oneCampus });
  assert.equal([...window.document.querySelectorAll('button')].some((b) => b.textContent === rs.start), false);
  await none.unmount();
});

test('stock check: error with a retry, offline, and no permission', async () => {
  const error = await mountPanel(stockPanel(fakeSource({ checks: new LibraryError(500) })), { ctx: oneCampus });
  assert.match(error.$('[data-panel="stock-check"]').textContent, new RegExp(rs.stockFailed));
  await error.unmount();
  const offline = await mountPanel(stockPanel(fakeSource({ checks: new LibraryError(0) })), { ctx: oneCampus });
  assert.match(offline.$('[data-panel="stock-check"]').textContent, new RegExp(rs.offline));
  await offline.unmount();
  const refused = await mountPanel(stockPanel(fakeSource({ checks: new LibraryError(403) })), { ctx: oneCampus });
  assert.ok(refused.$('[data-panel="stock-check"] [data-state="noPermission"]'), 'the no-permission state');
  assert.equal(refused.$('[data-part="open-check"]'), null);
  await refused.unmount();
});

// ------------------------------------------------------------- the client

test('the API source asks the report, the file, and each stock-check route', async () => {
  const seen = [];
  const ok = (body) => ({ data: body, error: undefined, response: { ok: true, status: 200, headers: new Map([['content-disposition', 'attachment; filename="library-overdue-2026-12-22.csv"']]) } });
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), ok(a[0].endsWith('.csv') ? new Blob(['x']) : {})),
    POST: async (...a) => (seen.push(['POST', ...a]), ok({})),
  };
  const source = apiLibraryReportsSource(client);
  await source.report({ from: '2026-12-01', to: '2026-12-22', branchId: 'b1' });
  const file = await source.overdueCsv();
  await source.checks('b1');
  await source.check('k1');
  await source.startCheck('b1');
  await source.scan('k1', 'MD-1');
  await source.closeCheck('k1', true, '  ');
  assert.deepEqual(seen.map((s) => [s[0], s[1]]), [
    ['GET', '/v1/library/reports'],
    ['GET', '/v1/library/reports/overdue.csv'],
    ['GET', '/v1/library/stock-checks'],
    ['GET', '/v1/library/stock-checks/{checkId}'],
    ['POST', '/v1/library/stock-checks'],
    ['POST', '/v1/library/stock-checks/{checkId}/scan'],
    ['POST', '/v1/library/stock-checks/{checkId}/close'],
  ]);
  assert.deepEqual(seen[0][2].params.query, { from: '2026-12-01', to: '2026-12-22', branchId: 'b1' });
  assert.equal(file.fileName, 'library-overdue-2026-12-22.csv');
  assert.deepEqual(seen[6][2].body, { markMissingLost: true }, 'a blank note is not sent');

  const down = apiLibraryReportsSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.report({ from: '2026-12-01', to: '2026-12-22' }), (e) => e instanceof LibraryError && e.status === 0);
});

test('every report string exists in Hindi and Tamil, and a function is a function in each', () => {
  const en = stringsFor('en').libraryReports;
  for (const locale of ['hi', 'ta']) {
    const other = stringsFor(locale).libraryReports;
    const walk = (a, b, path) => {
      assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
      for (const key of Object.keys(a)) {
        assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
        if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
        if (typeof a[key] === 'string') assert.notEqual(b[key], a[key], `${locale} ${path}.${key}`);
      }
    };
    walk(en, other, `${locale}.libraryReports`);
  }
});

test('the two panels move through Framer Motion and name no role', () => {
  for (const file of ['ReportsPanel.tsx', 'StockCheckPanel.tsx']) {
    const code = readFileSync(join(HERE, '..', 'src', 'library', file), 'utf8');
    assert.doesNotMatch(code, /transition\s*:/i, file);
    assert.doesNotMatch(code, /'(teacher|principal|librarian|admin)'/, file);
  }
});
