import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Consent evidence (S4-WEB-11): the console's half of S4-API-06.
 *
 * Held here: the gap list per purpose and class, a pupil's history newest first,
 * recording a grant (and that a refused date shows the API's own sentence),
 * withdrawing only after a confirm that says AI processing stops immediately,
 * and the five states, in two languages, with no controls for a reader.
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { pickers } = await import('./pick.mjs');
const { pickDay } = pickers({ act, window });
const { ConsentScreen, consentStatus, writeFailure } = await import('../dist-test/consent/ConsentScreen.js');
const { decidedAtOf, todayOf, classOf, classesIn, newKey } = await import('../dist-test/consent/consent.js');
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

const gap = (over = {}) => ({
  studentId: 's-1',
  admissionNo: 'ADM-1',
  fullName: 'Rohan Verma',
  className: 'Grade 8',
  sectionName: 'A',
  state: 'none',
  since: null,
  ...over,
});
const GAPS = {
  purpose: 'ai_answer_sheet_reading',
  page: 1,
  pageSize: 200,
  total: 3,
  items: [
    gap(),
    gap({ studentId: 's-2', admissionNo: 'ADM-2', fullName: 'Ishita Sharma', sectionName: 'B', state: 'withdrawn', since: '2026-10-20T05:00:00.000Z' }),
    gap({ studentId: 's-3', admissionNo: 'ADM-3', fullName: 'Arjun Rao', className: 'Grade 9', sectionName: 'A' }),
  ],
};
const EMPTY_GAPS = { purpose: 'ai_answer_sheet_reading', page: 1, pageSize: 200, total: 0, items: [] };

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
  const calls = { gaps: [], pupil: [], grant: [], withdraw: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async gaps(purpose) {
      calls.gaps.push(purpose);
      fail('gaps');
      return over.gaps ?? { ...GAPS, purpose };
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
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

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
  return {
    container,
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    text: () => container.textContent,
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

async function openPupil(m, id = 's-1') {
  await click(m.$(`[data-gap="${id}"] [data-action="open-pupil"]`));
  await settleMotion();
  await settle();
}

async function fillGrant(m, over = {}) {
  const v = { guardian: 'Meera Verma', relationship: 'Mother', evidence: 'Form 2026/0412', notice: '2026-04', date: todayOf(), ...over };
  await type(m.$('#grant-guardian'), v.guardian);
  await type(m.$('#grant-relationship'), v.relationship);
  await type(m.$('#grant-evidence'), v.evidence);
  await type(m.$('#grant-notice'), v.notice);
  await pickDay(m.$('#grant-date'), v.date);
}

// ------------------------------------------------------------- helpers

test('dates, classes and keys', () => {
  const morning = new Date(2026, 9, 28, 9, 0, 0);
  assert.equal(todayOf(morning), '2026-10-28');
  assert.equal(decidedAtOf('2026-10-28', morning), morning.toISOString(), 'today is now, never noon ahead of the clock');
  assert.equal(decidedAtOf('2026-10-20', morning), new Date(2026, 9, 20, 12).toISOString());
  assert.equal(decidedAtOf('2026-11-30', morning), new Date(2026, 10, 30, 12).toISOString(), 'a future day stays future for the API to refuse');
  assert.equal(decidedAtOf('', morning), null);
  assert.equal(decidedAtOf('28/10/2026', morning), null);
  assert.equal(classOf({ className: 'Grade 8', sectionName: 'A' }), 'Grade 8 A');
  assert.equal(classOf({ className: null, sectionName: null }), '-');
  assert.deepEqual(classesIn(GAPS.items), ['Grade 8 A', 'Grade 8 B', 'Grade 9 A']);
  assert.notEqual(newKey(), newKey());
});

test('status: loading, error, no-permission and ready; an empty list is still ready', () => {
  const base = { t, gaps: null, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(consentStatus(base).kind, 'loading');
  assert.equal(consentStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(consentStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(consentStatus({ ...base, gaps: EMPTY_GAPS }).kind, 'ready');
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

test('the source reads the gap list and the pupil, and posts bodies to the right routes', async () => {
  const seen = [];
  const reply = (data, ok = true, status = 200) => ({ data: ok ? data : undefined, error: ok ? undefined : { message: ['bad date', 'and more'] }, response: { ok, status } });
  const client = {
    GET: async (path, init) => (seen.push(['GET', path, init]), reply(path.includes('gaps') ? GAPS : PUPIL)),
    POST: async (path, init) => (seen.push(['POST', path, init]), init.body.decidedAt === 'bad' ? reply(null, false, 422) : reply({ replayed: false })),
  };
  const source = apiConsentSource(client);
  await source.gaps('photo_publication');
  assert.deepEqual(seen[0][2].params.query, { purpose: 'photo_publication', pageSize: 200 });
  await source.pupil('s-1');
  assert.equal(seen[1][1], '/v1/consent/pupils/{studentId}');
  await source.grant('s-1', { decidedAt: 'ok' });
  assert.equal(seen[2][1], '/v1/consent/pupils/{studentId}/grants');
  await source.withdraw('s-1', {});
  assert.equal(seen[3][1], '/v1/consent/pupils/{studentId}/withdrawals');
  await assert.rejects(source.grant('s-1', { decidedAt: 'bad' }), (e) => e instanceof ConsentError && e.status === 422 && e.said === 'bad date. and more');
  const down = apiConsentSource({ GET: async () => { throw new Error('net'); }, POST: noop });
  await assert.rejects(down.gaps('photo_publication'), (e) => e.status === 0);
});

// ------------------------------------------------------------- screen

test('gap list: pupils lacking consent for the purpose, withdrawn vs none, narrowed by class and section', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.deepEqual(source.calls.gaps, ['ai_answer_sheet_reading']);
  assert.equal(m.$$('[data-gap]').length, 3);
  assert.equal(m.$('[data-gap="s-1"] [data-state="none"]').textContent, t.consent.stateNone);
  assert.match(m.$('[data-gap="s-2"] [data-state="withdrawn"]').textContent, /Withdrawn/);
  assert.equal(m.$('[data-part="gap-count"]').textContent, t.consent.gapsCount(3, 3));

  await type(m.$('#consent-class'), 'Grade 8 A');
  assert.deepEqual(m.$$('[data-gap]').map((r) => r.dataset.gap), ['s-1']);
  assert.equal(m.$('[data-part="gap-count"]').textContent, t.consent.gapsCount(1, 3));

  await click(m.$('[data-purpose="photo_publication"]'));
  await settle();
  assert.deepEqual(source.calls.gaps, ['ai_answer_sheet_reading', 'photo_publication']);
  await m.unmount();
});

test('empty gap list: says every pupil is covered, and the purposes stay usable', async () => {
  const m = await mount(fakeSource({ gaps: EMPTY_GAPS }), { modules: WRITER });
  assert.match(m.$('[data-part="no-gaps"]').textContent, /Every pupil in your reach has consent/);
  assert.equal(m.$$('[data-gap]').length, 0);
  assert.ok(m.$('[data-purpose="photo_publication"]'));
  await m.unmount();
});

test('loading: a skeleton of the final layout shows until the list lands', async () => {
  let release;
  const slow = fakeSource();
  slow.gaps = () => new Promise((resolve) => { release = () => resolve(GAPS); });
  const m = await mount(slow, { modules: WRITER });
  assert.ok(m.$('[data-part="skeleton"]'));
  await act(async () => release());
  await settle();
  assert.ok(m.$('[data-part="skeleton"]') === null);
  assert.equal(m.$$('[data-gap]').length, 3);
  await m.unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ gaps: new ConsentError(500) });
  const m = await mount(source, { modules: WRITER });
  assert.match(m.text(), new RegExp(t.consent.failed));
  assert.match(m.text(), new RegExp(t.states.wroteNothing));
  assert.ok(m.$('[data-panel="gaps"]') === null);
  await click(m.$$('button').find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.gaps.length, 2);
  await m.unmount();
});

test('no permission: a 403 is the no-permission state and no pupil is named', async () => {
  const m = await mount(fakeSource({ gaps: new ConsentError(403) }), { modules: READER });
  assert.match(m.text(), new RegExp(t.states.cannotOpen(t.consent.module)));
  assert.ok(m.$('[data-panel="gaps"]') === null);
  assert.ok(!m.text().includes('Rohan Verma'));
  await m.unmount();
});

test('offline: nothing loaded is the error state; loaded, a banner over what we had and no forms', async () => {
  online = false;
  const failed = await mount(fakeSource({ gaps: new ConsentError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.consent.offline));
  await failed.unmount();

  online = true;
  const m = await mount(fakeSource(), { modules: WRITER });
  await openPupil(m);
  assert.ok(m.$('[data-form="grant"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok(m.$('[data-state="offline"]'), 'the banner');
  assert.ok(m.$('[data-gap="s-1"]'), 'what we had is still on screen');
  assert.ok(m.$('[data-form="grant"]') === null);
  assert.equal(m.$('[data-part="offline-write"]').textContent, t.consent.offlineWrite);
  online = true;
  await m.unmount();
});

test('a reader sees the list and the history but is offered no way to record', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  assert.equal(m.$('[data-part="read-only"]').textContent, t.consent.readOnly);
  await openPupil(m);
  assert.ok(m.$('[data-part="history"]'));
  assert.ok(m.$('[data-form="grant"]') === null);
  assert.ok(m.$('[data-action="withdraw-open"]') === null);
  await m.unmount();
});

test('a pupil: where each purpose stands, and the history newest first, append-only', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.ok(m.$('[data-part="pick-pupil"]'));
  await openPupil(m);
  assert.deepEqual(source.calls.pupil, ['s-1']);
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

test('record a grant: sends the guardian, method, evidence, notice version and date, then reloads', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await openPupil(m);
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
  assert.equal(source.calls.gaps.length, 2, 'and so is the gap list');
  await m.unmount();
});

test('a grant with a missing field is stopped before the API is asked', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await openPupil(m);
  await fillGrant(m, { evidence: '' });
  await submit(m.$('[data-form="grant"]'));
  assert.equal(m.$('[data-part="invalid"]').textContent, t.consent.required);
  assert.equal(source.calls.grant.length, 0);
  await m.unmount();
});

test('a date the API refuses is shown in its own words and nothing is recorded; the retry reuses the key', async () => {
  const source = fakeSource({ grant: new ConsentError(422, 'decidedAt cannot be in the future') });
  const m = await mount(source, { modules: WRITER });
  await openPupil(m);
  // The picker offers no day after today; the API's own refusal is still shown when it has one.
  await click(m.$('#grant-date'));
  const panel = window.document.getElementById(m.$('#grant-date').getAttribute('aria-controls'));
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const later = panel.querySelector(`[data-day="${todayOf(tomorrow)}"] button`);
  assert.equal(later.disabled, true, 'tomorrow cannot be chosen');
  await click(m.$('#grant-date'));
  await fillGrant(m, { date: '2026-01-15' });
  await submit(m.$('[data-form="grant"]'));
  await settle();
  const alert = m.$('[data-part="form-error"]');
  assert.ok(alert);
  assert.equal(alert.dataset.status, '422');
  assert.match(alert.textContent, new RegExp(t.consent.refused));
  assert.match(alert.textContent, /decidedAt cannot be in the future/);
  assert.equal(m.$('[data-part="notice"]').textContent, '', 'no success notice');
  await submit(m.$('[data-form="grant"]'));
  await settle();
  assert.equal(source.calls.grant.length, 2);
  assert.equal(source.calls.grant[0][1].idempotencyKey, source.calls.grant[1][1].idempotencyKey);

  await m.unmount();
  const back = await mount(fakeSource({ grant: new ConsentError(409, 'A later record is already on file') }), { modules: WRITER });
  await openPupil(back);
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
  await type(m.$('#withdraw-guardian'), 'Meera Verma');
  await type(m.$('#withdraw-relationship'), 'Mother');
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
  await type(m.$('#withdraw-guardian'), 'Meera Verma');
  await type(m.$('#withdraw-relationship'), 'Mother');
  await submit(m.$('[data-form="withdraw"]'));
  await settleMotion();
  await click(m.$('[data-action="confirm-withdraw"]'));
  await settleMotion();
  assert.match(m.$('[data-part="form-error"]').textContent, /A later record is already on file/);
  assert.ok(m.$('[data-part="confirm"]') === null, 'the confirm has gone');
  await m.unmount();
});

test('Hindi: the screen, the purposes and the confirm are translated, with the same keys', async () => {
  const en = stringsFor('en').consent;
  const hi = stringsFor('hi').consent;
  assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(hi.purposes).sort(), Object.keys(en.purposes).sort());
  assert.deepEqual(Object.keys(hi.methods).sort(), Object.keys(en.methods).sort());
  const m = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.title));
  assert.match(m.text(), new RegExp(hi.purposes.ai_answer_sheet_reading));
  assert.notEqual(hi.confirmBody, en.confirmBody);
  await m.unmount();
});
