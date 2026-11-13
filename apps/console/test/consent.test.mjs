import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Consent evidence (S4-WEB-11, S4-WEB-86): the console's half of S4-API-06
 * and S4-API-91.
 *
 * Held here: the register of every pupil per purpose, searched, filtered and
 * paged by the server for a school of a thousand pupils; a pupil opened in a
 * dialog with their history newest first; recording a grant (and that a
 * refused date shows the API's own sentence); withdrawing only after a confirm
 * that says AI processing stops immediately; ticking pupils and recording one
 * set of evidence for all of them, with who was skipped and why; and the five
 * states, in two languages, with no controls for a reader.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/consent',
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
// Radix dialogs and selects reach for these, which jsdom does not have.
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { ConsentScreen, consentStatus, writeFailure, SEARCH_REST_MS } = await import('../dist-test/consent/ConsentScreen.js');
const { decidedAtOf, todayOf, classOf, newKey, tickable, BULK_LIMIT } = await import('../dist-test/consent/consent.js');
const { apiConsentSource, ConsentError } = await import('../dist-test/consent/consent.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const row = (over = {}) => ({
  studentId: 's-1',
  admissionNo: 'ADM-1',
  fullName: 'Rohan Verma',
  sectionId: 'sec-8a',
  className: 'Grade 8',
  sectionName: 'A',
  state: 'none',
  since: null,
  guardianName: 'Meera Verma',
  guardianRelationship: 'Mother',
  ...over,
});
const ROWS = [
  row(),
  row({ studentId: 's-2', admissionNo: 'ADM-2', fullName: 'Ishita Sharma', sectionId: 'sec-8b', sectionName: 'B', state: 'withdrawn', since: '2026-10-20T05:00:00.000Z', guardianName: null, guardianRelationship: null }),
  row({ studentId: 's-3', admissionNo: 'ADM-3', fullName: 'Arjun Rao', sectionId: 'sec-9a', className: 'Grade 9', sectionName: 'A', guardianName: 'Ravi Rao', guardianRelationship: 'Father' }),
  row({ studentId: 's-4', admissionNo: 'ADM-4', fullName: 'Kavya Iyer', sectionId: 'sec-9a', className: 'Grade 9', sectionName: 'A', state: 'granted', since: '2026-04-02T05:00:00.000Z' }),
];
const SECTIONS = [
  { sectionId: 'sec-8a', label: 'Grade 8 A', pupils: 412, missing: 30 },
  { sectionId: 'sec-8b', label: 'Grade 8 B', pupils: 398, missing: 12 },
  { sectionId: 'sec-9a', label: 'Grade 9 A', pupils: 420, missing: 0 },
];
const page = (items, over = {}) => ({
  purpose: 'ai_answer_sheet_reading',
  items,
  page: 1,
  pageSize: 50,
  total: 1230,
  counts: { granted: 1188, withdrawn: 7, none: 35 },
  sections: SECTIONS,
  ...over,
});
const EMPTY = page([], { total: 0, counts: { granted: 1230, withdrawn: 0, none: 0 } });

const record = (over = {}) => ({
  id: 'r-1',
  studentId: 's-1',
  branchId: 'branch-main',
  purpose: 'ai_answer_sheet_reading',
  decision: 'granted',
  guardianUserId: null,
  givenByName: 'Meera Verma',
  relationship: 'Mother',
  method: 'signed_form',
  evidenceRef: 'Admission form 2026/0412',
  noticeVersion: '2026-04',
  decidedAt: '2026-04-02T05:00:00.000Z',
  note: null,
  recordedBy: 'Office Clerk',
  recordedAt: '2026-04-02T06:00:00.000Z',
  ...over,
});
const PUPIL = {
  studentId: 's-1',
  studentName: 'Rohan Verma',
  admissionNo: 'ADM-1',
  purposes: [
    { purpose: 'school_administration', state: 'granted', latest: record({ id: 'r-0', purpose: 'school_administration' }) },
    { purpose: 'ai_answer_sheet_reading', state: 'withdrawn', latest: record({ id: 'r-2', decision: 'withdrawn' }) },
    { purpose: 'classroom_recording', state: 'none', latest: null },
    { purpose: 'photo_publication', state: 'none', latest: null },
  ],
  // The API says newest first; the screen must keep that order.
  history: [
    record({ id: 'r-2', decision: 'withdrawn', givenByName: 'Meera Verma', decidedAt: '2026-10-20T05:00:00.000Z', method: 'phone', evidenceRef: null }),
    record({ id: 'r-1' }),
  ],
};
const NEW_PUPIL = { ...PUPIL, studentId: 's-3', studentName: 'Arjun Rao', admissionNo: 'ADM-3', purposes: PUPIL.purposes.map((p) => ({ ...p, state: 'none', latest: null })), history: [] };

function fakeSource(over = {}) {
  const calls = { register: [], pupil: [], grant: [], withdraw: [], bulk: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async register(query) {
      calls.register.push({ ...query });
      fail('register');
      return over.register ?? { ...page(ROWS), purpose: query.purpose, page: query.page, pageSize: query.pageSize };
    },
    async pupil(id) {
      calls.pupil.push(id);
      fail('pupil');
      return over.pupil ?? (id === 's-3' ? NEW_PUPIL : PUPIL);
    },
    async grant(id, d) {
      calls.grant.push([id, d]);
      fail('grant');
      return { replayed: false, record: record({ id: 'r-new' }), current: { purpose: d.purpose, state: 'granted', latest: null } };
    },
    async withdraw(id, d) {
      calls.withdraw.push([id, d]);
      fail('withdraw');
      return { replayed: false, record: record({ id: 'r-new', decision: 'withdrawn' }), current: { purpose: d.purpose, state: 'withdrawn', latest: null } };
    },
    async bulkGrant(d) {
      calls.bulk.push(d);
      fail('bulk');
      return over.bulk ?? { recorded: 1, replayed: 0, skipped: [{ studentId: 's-2', fullName: 'Ishita Sharma', reason: 'no_guardian' }] };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, SEARCH_REST_MS + 60))));

async function mount(source, { modules, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(ConsentScreen, { source }));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant() },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
  });
  await settle();
  // Dialogs render into a portal on the body, outside the screen's container.
  const doc = window.document;
  return {
    container,
    $: (sel) => doc.querySelector(sel),
    $$: (sel) => [...doc.querySelectorAll(sel)],
    text: () => doc.body.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [{ key: 'consent', level: 'W' }];
const READER = [{ key: 'consent', level: 'R' }];
const last = (calls) => calls.at(-1);

async function openPupil(m, id = 's-1') {
  await click(m.$(`[data-row="${id}"] [data-action="open-pupil"]`));
  await settleMotion();
  await settle();
}

async function openGrant(m, id = 's-1') {
  await openPupil(m, id);
  await click(m.$('[data-action="grant-open"]'));
  await settle();
}

async function fillGrant(m, over = {}) {
  const v = { guardian: 'Meera Verma', relationship: 'Mother', evidence: 'Form 2026/0412', notice: '2026-04', date: todayOf(), ...over };
  await type(m.$('#grant-guardian'), v.guardian);
  await type(m.$('#grant-relationship'), v.relationship);
  await type(m.$('#grant-evidence'), v.evidence);
  await type(m.$('#grant-notice'), v.notice);
  await type(m.$('#grant-date'), v.date);
}

// ------------------------------------------------------------- helpers

test('dates, classes, ticks and keys', () => {
  const morning = new Date(2026, 9, 28, 9, 0, 0);
  assert.equal(todayOf(morning), '2026-10-28');
  assert.equal(decidedAtOf('2026-10-28', morning), morning.toISOString(), 'today is now, never noon ahead of the clock');
  assert.equal(decidedAtOf('2026-10-20', morning), new Date(2026, 9, 20, 12).toISOString());
  assert.equal(decidedAtOf('2026-11-30', morning), new Date(2026, 10, 30, 12).toISOString(), 'a future day stays future for the API to refuse');
  assert.equal(decidedAtOf('', morning), null);
  assert.equal(decidedAtOf('28/10/2026', morning), null);
  assert.equal(classOf({ className: 'Grade 8', sectionName: 'A' }), 'Grade 8 A');
  assert.equal(classOf({ className: null, sectionName: null }), '-');
  assert.equal(tickable({ state: 'none' }), true);
  assert.equal(tickable({ state: 'withdrawn' }), true);
  assert.equal(tickable({ state: 'granted' }), false, 'consent in force needs no form');
  assert.equal(BULK_LIMIT, 200);
  assert.notEqual(newKey(), newKey());
});

test('status: loading, error, no-permission and ready; an empty register is still ready', () => {
  const base = { t, register: null, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(consentStatus(base).kind, 'loading');
  assert.equal(consentStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(consentStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(consentStatus({ ...base, register: EMPTY }).kind, 'ready');
});

test('writeFailure keeps the API sentence for a refused date and names the kind of refusal', () => {
  const f = writeFailure(t, new ConsentError(422, 'decidedAt cannot be in the future'));
  assert.equal(f.heading, t.consent.refused);
  assert.equal(f.said, 'decidedAt cannot be in the future');
  assert.equal(writeFailure(t, new ConsentError(409, 'A later record exists')).heading, t.consent.conflict);
  assert.equal(writeFailure(t, new ConsentError(0)).heading, t.consent.offlineWrite);
  assert.equal(writeFailure(t, new Error('x')).heading, t.consent.actionFailed);
});

test('the rail has a Consent entry gated on the consent cell, with an icon and both languages', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/consent');
  assert.ok(item);
  assert.equal(item.module, 'consent');
  assert.ok(ICON_NAMES.includes(item.icon));
  assert.equal(stringsFor('en').nav.items[item.label], 'Consent');
  assert.ok(stringsFor('hi').nav.items[item.label]);
});

test('the source asks the register with only the filters set, and posts bodies to the right routes', async () => {
  const seen = [];
  const reply = (data, ok = true, status = 200) => ({ data: ok ? data : undefined, error: ok ? undefined : { message: ['bad date', 'and more'] }, response: { ok, status } });
  const client = {
    GET: async (path, init) => (seen.push(['GET', path, init]), reply(path.includes('register') ? page(ROWS) : PUPIL)),
    POST: async (path, init) => (seen.push(['POST', path, init]), init.body.decidedAt === 'bad' ? reply(null, false, 422) : reply({ replayed: false, recorded: 2 })),
  };
  const source = apiConsentSource(client);
  await source.register({ purpose: 'photo_publication', state: 'all', q: '  ', sectionId: '', page: 1, pageSize: 50 });
  assert.equal(seen[0][1], '/v1/consent/register');
  assert.deepEqual(seen[0][2].params.query, { purpose: 'photo_publication', page: 1, pageSize: 50 });
  await source.register({ purpose: 'photo_publication', state: 'missing', q: ' rohan ', sectionId: 'sec-8a', page: 3, pageSize: 25 });
  assert.deepEqual(seen[1][2].params.query, { purpose: 'photo_publication', page: 3, pageSize: 25, state: 'missing', q: 'rohan', sectionId: 'sec-8a' });
  await source.pupil('s-1');
  assert.equal(seen[2][1], '/v1/consent/pupils/{studentId}');
  await source.grant('s-1', { decidedAt: 'ok' });
  assert.equal(seen[3][1], '/v1/consent/pupils/{studentId}/grants');
  await source.withdraw('s-1', {});
  assert.equal(seen[4][1], '/v1/consent/pupils/{studentId}/withdrawals');
  await source.bulkGrant({ studentIds: ['s-1'], decidedAt: 'ok' });
  assert.equal(seen[5][1], '/v1/consent/bulk-grants');
  assert.deepEqual(seen[5][2].body.studentIds, ['s-1']);
  await assert.rejects(source.grant('s-1', { decidedAt: 'bad' }), (e) => e instanceof ConsentError && e.status === 422 && e.said === 'bad date. and more');
  await assert.rejects(source.bulkGrant({ decidedAt: 'bad' }), (e) => e.status === 422);
  const down = apiConsentSource({ GET: async () => { throw new Error('net'); }, POST: noop });
  await assert.rejects(down.register({ purpose: 'photo_publication', state: 'all', q: '', sectionId: '', page: 1, pageSize: 50 }), (e) => e.status === 0);
});

// ------------------------------------------------------------- the register

test('register: opens on the pupils missing consent, with the whole school’s counts and each class’s gaps', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.deepEqual(source.calls.register, [
    { purpose: 'ai_answer_sheet_reading', state: 'missing', q: '', sectionId: '', page: 1, pageSize: 50 },
  ]);
  assert.equal(m.$$('[data-row]').length, 4);
  assert.equal(m.$('[data-row="s-1"] [data-state="none"]').textContent, t.consent.stateNone);
  assert.match(m.$('[data-row="s-2"] [data-state="withdrawn"]').textContent, /Withdrawn/);
  assert.match(m.$('[data-row="s-4"] [data-state="granted"]').textContent, /Granted/);
  assert.equal(m.$('[data-row="s-1"] [data-part="guardian"]').textContent, 'Meera Verma (Mother)');
  assert.equal(m.$('[data-row="s-2"] [data-part="guardian"]').textContent, t.consent.noGuardian);
  assert.equal(m.$('[data-part="register-count"]').textContent, t.consent.registerCount(1230));
  assert.match(m.$('[data-state-filter="missing"]').textContent, /Missing consent\s*42/);
  assert.match(m.$('[data-state-filter="granted"]').textContent, /1188/);
  assert.match(m.$('[data-state-filter="all"]').textContent, /1230/);
  assert.equal(m.$('[data-state-filter="missing"]').getAttribute('aria-pressed'), 'true');
  assert.match(m.text(), /1–50 of 1230|1–4 of 1230/, 'the pager counts the whole match, not the page');
  await m.unmount();
});

test('register: state, class, search and page each ask the server, and a new filter goes back to page one', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });

  await click(m.$('[data-state-filter="granted"]'));
  await settle();
  assert.equal(last(source.calls.register).state, 'granted');

  await click(m.$$('nav[aria-label="Pages"] button').find((b) => b.textContent === '2'));
  await settle();
  assert.equal(last(source.calls.register).page, 2);

  await type(m.$('#consent-class'), 'sec-8b');
  await settle();
  assert.deepEqual([last(source.calls.register).sectionId, last(source.calls.register).page], ['sec-8b', 1]);

  const before = source.calls.register.length;
  await type(m.$('[data-part="search"]'), 'Ro');
  await type(m.$('[data-part="search"]'), 'Rohan');
  await settle();
  assert.equal(source.calls.register.length, before, 'typing rests before asking');
  await settleSearch();
  await settle();
  assert.equal(source.calls.register.length, before + 1, 'one question for the whole word');
  assert.deepEqual([last(source.calls.register).q, last(source.calls.register).page], ['Rohan', 1]);

  await click(m.$('[data-purpose="photo_publication"]'));
  await settle();
  assert.equal(last(source.calls.register).purpose, 'photo_publication');
  await m.unmount();
});

test('register: the class list names each class’s gaps', async () => {
  const { optionsOf } = await import('./select-driver.mjs');
  const m = await mount(fakeSource(), { modules: WRITER });
  const options = await optionsOf(window, act, m.$('#consent-class'));
  assert.ok(options.includes(t.consent.classOption('Grade 8 A', 30)));
  assert.ok(options.includes(t.consent.classOption('Grade 9 A', 0)));
  await m.unmount();
});

test('empty: with no gaps it says every pupil is covered; under a search it says nothing matches', async () => {
  const m = await mount(fakeSource({ register: EMPTY }), { modules: WRITER });
  assert.match(m.$('[data-part="no-rows"]').textContent, /Every pupil in your reach has consent/);
  assert.equal(m.$$('[data-row]').length, 0);
  assert.ok(m.$('[data-purpose="photo_publication"]'));
  await type(m.$('[data-part="search"]'), 'zzz');
  await settleSearch();
  await settle();
  assert.equal(m.$('[data-part="no-rows"]').textContent, t.consent.noMatches);
  await m.unmount();
});

test('loading: a skeleton of the final layout shows until the register lands', async () => {
  let release;
  const slow = fakeSource();
  slow.register = () => new Promise((resolve) => { release = () => resolve(page(ROWS)); });
  const m = await mount(slow, { modules: WRITER });
  assert.ok(m.$('[data-part="skeleton"]'));
  await act(async () => release());
  await settle();
  assert.ok(m.$('[data-part="skeleton"]') === null);
  assert.equal(m.$$('[data-row]').length, 4);
  await m.unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ register: new ConsentError(500) });
  const m = await mount(source, { modules: WRITER });
  assert.match(m.text(), new RegExp(t.consent.failed));
  assert.match(m.text(), new RegExp(t.states.wroteNothing));
  assert.ok(m.$('[data-panel="register"]') === null);
  await click(m.$$('button').find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.register.length, 2);
  await m.unmount();
});

test('no permission: a 403 is the no-permission state and no pupil is named', async () => {
  const m = await mount(fakeSource({ register: new ConsentError(403) }), { modules: READER });
  assert.match(m.text(), new RegExp(t.states.cannotOpen(t.consent.module)));
  assert.ok(m.$('[data-panel="register"]') === null);
  assert.ok(!m.text().includes('Rohan Verma'));
  await m.unmount();
});

test('offline: nothing loaded is the error state; loaded, a banner over what we had and no ticks or forms', async () => {
  online = false;
  const failed = await mount(fakeSource({ register: new ConsentError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.consent.offline));
  await failed.unmount();

  online = true;
  const m = await mount(fakeSource(), { modules: WRITER });
  assert.ok(m.$('[data-action="tick"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok(m.$('[data-state="offline"]'), 'the banner');
  assert.ok(m.$('[data-row="s-1"]'), 'what we had is still on screen');
  assert.ok(m.$('[data-action="tick"]') === null);
  assert.equal(m.$('[data-part="offline-write"]').textContent, t.consent.offlineWrite);
  await openPupil(m);
  assert.ok(m.$('[data-action="grant-open"]') === null);
  online = true;
  await m.unmount();
});

test('a reader sees the register and the history but is offered no way to record', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  assert.equal(m.$('[data-part="read-only"]').textContent, t.consent.readOnly);
  assert.ok(m.$('[data-action="tick"]') === null, 'no ticks');
  assert.ok(m.$('[data-action="tick-page"]') === null);
  await openPupil(m);
  assert.ok(m.$('[data-part="history"]'));
  assert.ok(m.$('[data-action="grant-open"]') === null);
  assert.ok(m.$('[data-action="withdraw-open"]') === null);
  await m.unmount();
});

// ------------------------------------------------------------- one pupil

test('a pupil opens in a dialog: where each purpose stands, and the history newest first, append-only', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await click(m.$('[data-row="s-1"]'));
  await settleMotion();
  await settle();
  assert.deepEqual(source.calls.pupil, ['s-1'], 'a click anywhere on the row opens the pupil');
  const dialog = m.$('[data-dialog="pupil"]');
  assert.ok(dialog);
  assert.ok(!m.container.contains(dialog), 'over the list, not under it');
  assert.equal(m.$('[data-standing="school_administration"] [data-state]').dataset.state, 'granted');
  assert.equal(m.$('[data-standing="ai_answer_sheet_reading"] [data-state]').dataset.state, 'withdrawn');
  assert.deepEqual(m.$$('[data-record]').map((r) => r.dataset.record), ['r-2', 'r-1'], 'the API order is kept');
  assert.match(m.$('[data-record="r-1"]').textContent, /Admission form 2026\/0412/);
  assert.match(m.$('[data-record="r-2"]').textContent, new RegExp(t.consent.noEvidence));
  assert.ok(m.$('[data-record] [data-action]') === null, 'no edit or delete on a record');
  await m.unmount();
});

test('a pupil with no history says so; a pupil that fails to load says so and can retry', async () => {
  const m = await mount(fakeSource(), { modules: WRITER });
  await openPupil(m, 's-3');
  assert.equal(m.$('[data-part="history-empty"]').textContent, t.consent.historyEmpty);
  await m.unmount();

  const bad = await mount(fakeSource({ pupil: new ConsentError(500) }), { modules: WRITER });
  await openPupil(bad);
  assert.equal(bad.$('[data-part="pupil-failed"]').querySelector('p').textContent, t.consent.pupilFailed);
  await bad.unmount();
});

test('record a grant: the guardian on file is filled in, and the body carries every field; then both reload', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await openGrant(m);
  assert.equal(m.$('#grant-guardian').value, 'Meera Verma', 'the guardian on file, to correct if someone else signed');
  assert.equal(m.$('#grant-relationship').value, 'Mother');
  await type(m.$('#grant-method'), 'in_person');
  await fillGrant(m);
  await submit(m.$('[data-form="grant"]'));
  await settle();
  assert.equal(source.calls.grant.length, 1);
  const [id, body] = source.calls.grant[0];
  assert.equal(id, 's-1');
  assert.equal(body.purpose, 'ai_answer_sheet_reading');
  assert.equal(body.method, 'in_person');
  assert.equal(body.givenByName, 'Meera Verma');
  assert.equal(body.relationship, 'Mother');
  assert.equal(body.evidenceRef, 'Form 2026/0412');
  assert.equal(body.noticeVersion, '2026-04');
  assert.ok(!Number.isNaN(Date.parse(body.decidedAt)));
  assert.ok(Date.parse(body.decidedAt) <= Date.now(), 'today is never dated in the future');
  assert.match(body.idempotencyKey, /^consent-/);
  assert.match(m.$('[data-part="notice"]').textContent, /Consent recorded for Rohan Verma/);
  assert.equal(source.calls.pupil.length, 2, 'the pupil is re-read');
  assert.equal(source.calls.register.length, 2, 'and so is the register');
  await m.unmount();
});

test('a grant with a missing field is stopped before the API is asked; Back returns to the history', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await openGrant(m);
  await fillGrant(m, { evidence: '' });
  await submit(m.$('[data-form="grant"]'));
  assert.equal(m.$('[data-part="invalid"]').textContent, t.consent.required);
  assert.equal(source.calls.grant.length, 0);
  await click(m.$('[data-action="grant-back"]'));
  assert.ok(m.$('[data-part="history"]'));
  assert.ok(m.$('[data-form="grant"]') === null);
  await m.unmount();
});

test('a date the API refuses is shown in its own words and nothing is recorded; the retry reuses the key', async () => {
  const source = fakeSource({ grant: new ConsentError(422, 'decidedAt cannot be in the future') });
  const m = await mount(source, { modules: WRITER });
  await openGrant(m);
  await fillGrant(m, { date: '2026-12-31' });
  await submit(m.$('[data-form="grant"]'));
  await settle();
  const alert = m.$('[data-part="form-error"]');
  assert.ok(alert);
  assert.equal(alert.dataset.status, '422');
  assert.match(alert.textContent, new RegExp(t.consent.refused));
  assert.match(alert.textContent, /decidedAt cannot be in the future/);
  await submit(m.$('[data-form="grant"]'));
  await settle();
  assert.equal(source.calls.grant.length, 2);
  assert.equal(source.calls.grant[0][1].idempotencyKey, source.calls.grant[1][1].idempotencyKey);
  await m.unmount();

  const back = await mount(fakeSource({ grant: new ConsentError(409, 'A later record is already on file') }), { modules: WRITER });
  await openGrant(back);
  await fillGrant(back, { date: '2026-01-01' });
  await submit(back.$('[data-form="grant"]'));
  await settle();
  assert.match(back.$('[data-part="form-error"]').textContent, new RegExp(t.consent.conflict));
  assert.match(back.$('[data-part="form-error"]').textContent, /A later record is already on file/);
  await back.unmount();
});

test('withdraw: records nothing until confirmed, and the confirm says AI processing stops immediately', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await openPupil(m);
  await click(m.$('[data-action="withdraw-open"]'));
  assert.equal(m.$('#withdraw-guardian').value, 'Meera Verma');
  await submit(m.$('[data-form="withdraw"]'));
  await settleMotion();
  assert.equal(source.calls.withdraw.length, 0, 'asking is not recording');
  assert.match(m.$('[data-part="confirm-body"]').textContent, /AI processing .* stops immediately/);

  await click(m.$('[data-action="cancel-withdraw"]'));
  await settleMotion();
  assert.ok(m.$('[data-part="confirm"]') === null, 'the confirm has gone');
  assert.equal(source.calls.withdraw.length, 0, 'cancel records nothing');

  await submit(m.$('[data-form="withdraw"]'));
  await settleMotion();
  await click(m.$('[data-action="confirm-withdraw"]'));
  await settle();
  assert.equal(source.calls.withdraw.length, 1);
  const [id, body] = source.calls.withdraw[0];
  assert.equal(id, 's-1');
  assert.equal(body.purpose, 'ai_answer_sheet_reading');
  assert.equal(body.givenByName, 'Meera Verma');
  assert.match(m.$('[data-part="notice"]').textContent, /Withdrawal recorded for Rohan Verma/);
  await m.unmount();
});

test('a refused withdrawal returns to the form with the API sentence', async () => {
  const m = await mount(fakeSource({ withdraw: new ConsentError(409, 'A later record is already on file') }), { modules: WRITER });
  await openPupil(m);
  await click(m.$('[data-action="withdraw-open"]'));
  await submit(m.$('[data-form="withdraw"]'));
  await settleMotion();
  await click(m.$('[data-action="confirm-withdraw"]'));
  await settleMotion();
  assert.match(m.$('[data-part="form-error"]').textContent, /A later record is already on file/);
  assert.ok(m.$('[data-part="confirm"]') === null, 'the confirm has gone');
  await m.unmount();
});

// ------------------------------------------------------------- many pupils

test('ticking: only pupils without consent in force can be ticked; the page box ticks just those', async () => {
  const m = await mount(fakeSource(), { modules: WRITER });
  assert.deepEqual(
    m.$$('[data-row]').filter((r) => r.querySelector('[data-action="tick"]')).map((r) => r.dataset.row),
    ['s-1', 's-2', 's-3'],
    'Kavya’s consent is in force',
  );
  assert.ok(m.$('[data-part="bulk-bar"]') === null);
  await click(m.$('[data-action="tick-page"]'));
  await settleMotion();
  assert.equal(m.$('[data-part="ticked"]').textContent, t.consent.ticked(3));
  await click(m.$('[data-row="s-2"] [data-action="tick"]'));
  assert.equal(m.$('[data-part="ticked"]').textContent, t.consent.ticked(2));
  assert.equal(m.$$('[data-dialog]').length, 0, 'a tick does not open the pupil');
  await click(m.$('[data-action="clear-ticks"]'));
  await settleMotion();
  assert.ok(m.$('[data-part="bulk-bar"]') === null);
  await m.unmount();
});

test('ticks survive a page and a search, and a new purpose clears them', async () => {
  const m = await mount(fakeSource(), { modules: WRITER });
  await click(m.$('[data-row="s-1"] [data-action="tick"]'));
  await click(m.$$('nav[aria-label="Pages"] button').find((b) => b.textContent === '2'));
  await settle();
  await type(m.$('[data-part="search"]'), 'Arjun');
  await settleSearch();
  await settle();
  assert.equal(m.$('[data-part="ticked"]').textContent, t.consent.ticked(1));
  await click(m.$('[data-purpose="photo_publication"]'));
  await settle();
  await settleMotion();
  assert.ok(m.$('[data-part="bulk-bar"]') === null);
  await m.unmount();
});

test('record for many: one dialog, the guardian gap said up front, then who was recorded and who was skipped', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await click(m.$('[data-row="s-1"] [data-action="tick"]'));
  await click(m.$('[data-row="s-2"] [data-action="tick"]'));
  await click(m.$('[data-action="bulk-open"]'));
  await settleMotion();
  const dialog = m.$('[data-dialog="bulk"]');
  assert.ok(dialog);
  assert.match(dialog.textContent, new RegExp(t.consent.bulkTitle(2, t.consent.purposes.ai_answer_sheet_reading).replace(/[()]/g, '.')));
  assert.equal(m.$('[data-part="bulk-who"]').textContent, 'Rohan Verma, Ishita Sharma.');
  assert.equal(m.$('[data-part="bulk-unguarded"]').textContent, t.consent.bulkNoGuardian(1));

  await submit(m.$('[data-form="bulk"]'));
  assert.equal(m.$('[data-part="invalid"]').textContent, t.consent.required);
  assert.equal(source.calls.bulk.length, 0);

  await type(m.$('#bulk-evidence'), 'Consent forms 2026, Grade 8 file');
  await type(m.$('#bulk-notice'), '2026-04');
  await submit(m.$('[data-form="bulk"]'));
  await settle();
  assert.equal(source.calls.bulk.length, 1);
  const body = source.calls.bulk[0];
  assert.deepEqual(body.studentIds, ['s-1', 's-2']);
  assert.equal(body.purpose, 'ai_answer_sheet_reading');
  assert.equal(body.method, 'signed_form');
  assert.equal(body.evidenceRef, 'Consent forms 2026, Grade 8 file');
  assert.equal(body.noticeVersion, '2026-04');
  assert.ok(Date.parse(body.decidedAt) <= Date.now());
  assert.match(body.idempotencyKey, /^consent-/);
  assert.ok(!('givenByName' in body), 'who consented comes from the guardian on file');

  assert.equal(m.$('[data-part="bulk-recorded"]').textContent, t.consent.bulkDone(1));
  const skipped = m.$('[data-skipped="s-2"]');
  assert.equal(skipped.dataset.reason, 'no_guardian');
  assert.match(skipped.textContent, /Ishita Sharma/);
  assert.match(skipped.textContent, new RegExp(t.consent.skipReasons.no_guardian));
  assert.equal(source.calls.register.length, 2, 'the register is re-read');
  await click(m.$('[data-action="bulk-done"]'));
  await settleMotion();
  assert.ok(m.$('[data-dialog="bulk"]') === null);
  assert.ok(m.$('[data-part="bulk-bar"]') === null, 'the ticks are cleared');
  await m.unmount();
});

test('a refused bulk grant keeps the dialog with the API sentence; the retry reuses the key', async () => {
  const source = fakeSource({ bulk: new ConsentError(422, 'Consent cannot be recorded as given in the future.') });
  const m = await mount(source, { modules: WRITER });
  await click(m.$('[data-row="s-3"] [data-action="tick"]'));
  await click(m.$('[data-action="bulk-open"]'));
  await settleMotion();
  assert.ok(m.$('[data-part="bulk-unguarded"]') === null, 'Arjun has a guardian on file');
  await type(m.$('#bulk-evidence'), 'File 9A');
  await type(m.$('#bulk-notice'), '2026-04');
  await submit(m.$('[data-form="bulk"]'));
  await settle();
  assert.match(m.$('[data-part="form-error"]').textContent, /cannot be recorded as given in the future/);
  await submit(m.$('[data-form="bulk"]'));
  await settle();
  assert.equal(source.calls.bulk[0].idempotencyKey, source.calls.bulk[1].idempotencyKey);
  await m.unmount();
});

// ------------------------------------------------------------- languages

test('Hindi: the screen, the purposes and the confirm are translated, with the same keys', async () => {
  const en = stringsFor('en').consent;
  const hi = stringsFor('hi').consent;
  assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(hi.purposes).sort(), Object.keys(en.purposes).sort());
  assert.deepEqual(Object.keys(hi.methods).sort(), Object.keys(en.methods).sort());
  assert.deepEqual(Object.keys(hi.stateFilters).sort(), Object.keys(en.stateFilters).sort());
  assert.deepEqual(Object.keys(hi.skipReasons).sort(), Object.keys(en.skipReasons).sort());
  const m = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.title));
  assert.match(m.text(), new RegExp(hi.purposes.ai_answer_sheet_reading));
  assert.match(m.text(), new RegExp(hi.stateFilters.missing));
  assert.notEqual(hi.confirmBody, en.confirmBody);
  assert.notEqual(hi.bulkLead, en.bulkLead);
  await m.unmount();
});
