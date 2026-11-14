import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Events and the calendar (S4-WEB-05): the console's half of S4-API-04.
 *
 * Held here: the month grid and its arithmetic, the five states and the two
 * languages, that the controls follow the grant a person holds on `events` (and
 * on `attendance` for holidays) and never the name of their role, that
 * publishing asks first and says who will be told, that a double tap publishes
 * once, that cancelling a published event asks for a reason and shows the API's
 * own sentence when it refuses (an audience outside the person's reach, a
 * cancelled event published again), and that holidays go to the school
 * calendar rather than a second list.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/events',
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
// Radix's select and popover reach for these, which jsdom does not have.
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { EventsScreen, eventsStatus, writeFailure } = await import('../dist-test/events/EventsScreen.js');
const ev = await import('../dist-test/events/events.js');
const { apiEventsSource, EventsError } = await import('../dist-test/events/events.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const TODAY = '2026-10-28';

// ------------------------------------------------------------------ data

const event = (over = {}) => ({
  id: 'e1',
  branchId: 'branch-main',
  title: 'Annual sports day',
  description: 'Bring a water bottle.',
  location: 'Main ground',
  startsOn: '2026-10-30',
  endsOn: '2026-10-30',
  startsAt: '09:00',
  endsAt: '13:30',
  audience: { kind: 'campus', classId: null, sectionId: null, label: null },
  status: 'published',
  publishedAt: '2026-10-20T04:00:00.000Z',
  cancelledAt: null,
  cancelReason: null,
  updatedAt: '2026-10-20T04:00:00.000Z',
  ...over,
});
const trip = event({
  id: 'e2',
  title: 'Class 8A museum trip',
  description: null,
  location: null,
  startsOn: '2026-10-20',
  endsOn: '2026-10-21',
  startsAt: null,
  endsAt: null,
  audience: { kind: 'section', classId: null, sectionId: 'sec-8a', label: 'Grade 8 A' },
  status: 'draft',
  publishedAt: null,
});
const fair = event({
  id: 'e3',
  title: 'Science fair',
  startsOn: '2026-10-15',
  endsOn: '2026-10-15',
  audience: { kind: 'class', classId: 'class-8', sectionId: null, label: 'Grade 8' },
  status: 'cancelled',
  cancelledAt: '2026-10-16T04:00:00.000Z',
  cancelReason: 'Rain forecast',
});
const closure = {
  id: 'h1',
  branchId: 'branch-main',
  kind: 'holiday',
  title: 'Gandhi Jayanti',
  note: null,
  startsOn: '2026-10-02',
  endsOn: '2026-10-02',
  schoolClosed: true,
  updatedAt: '2026-09-01T04:00:00.000Z',
};
const examDay = { ...closure, id: 'h2', kind: 'exam', title: 'Unit test', startsOn: '2026-10-12', endsOn: '2026-10-12', schoolClosed: false };

const CAMPUSES = [
  { id: 'branch-main', name: 'Anna Nagar Campus' },
  { id: 'branch-north', name: 'Mogappair Campus' },
];
const CLASSES = [
  {
    id: 'class-8',
    branchId: 'branch-main',
    name: 'Grade 8',
    sections: [
      { id: 'sec-8a', name: 'A' },
      { id: 'sec-8b', name: 'B' },
    ],
  },
  { id: 'class-9', branchId: 'branch-north', name: 'Grade 9', sections: [{ id: 'sec-9a', name: 'A' }] },
];
const SNAP = {
  from: '2026-10-01',
  to: '2026-10-31',
  events: [event(), trip, fair],
  holidays: [closure, examDay],
  campuses: CAMPUSES,
  classes: CLASSES,
  eventsAllowed: true,
};
const NOTHING = { from: '2026-10-01', to: '2026-10-31', events: [], holidays: [], campuses: [], classes: [], eventsAllowed: true };

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { read: [], create: [], update: [], publish: [], cancel: [], holiday: [], holidayUpdate: [], holidayRemove: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async read(window) {
      calls.read.push(window);
      if (over.read instanceof Error) throw over.read;
      return over.read ?? { ...SNAP, from: window.from, to: window.to };
    },
    async create(draft) {
      calls.create.push(draft);
      fail('create');
      return event({ id: 'new', title: draft.title, status: 'draft', publishedAt: null });
    },
    async update(id, patch) {
      calls.update.push([id, patch]);
      fail('update');
      return event({ id, title: patch.title });
    },
    async publish(id) {
      calls.publish.push(id);
      await new Promise((r) => setTimeout(r, 30));
      fail('publish');
      return event({ id, status: 'published' });
    },
    async cancel(id, reason) {
      calls.cancel.push([id, reason]);
      fail('cancel');
      return event({ id, status: 'cancelled', cancelReason: reason });
    },
    async addHoliday(draft) {
      calls.holiday.push(draft);
      fail('holiday');
      return { ...closure, id: 'h-new', title: draft.title };
    },
    async updateHoliday(id, patch) {
      calls.holidayUpdate.push([id, patch]);
      fail('holidayUpdate');
      return { ...closure, id, ...patch };
    },
    async removeHoliday(id) {
      calls.holidayRemove.push(id);
      fail('holidayRemove');
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  // A sheet that closed in an earlier test can stay in the page: jsdom never
  // ends the close animation Radix waits for. Each test starts on a clean page.
  window.document.body.replaceChildren();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(EventsScreen, { source, today: TODAY }));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant(ctx) },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
  });
  await settle();
  // The forms open in a sheet portalled to the body (S4-WEB-27): what is
  // not in the screen's own box is looked for in the page.
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    container,
    $,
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

/** The Radix select labelled [label] inside [scope]: its trigger. */
const selectIn = (scope, label) => scope.querySelector(`[role="combobox"][aria-label="${label}"]`);

/** Opens the select and picks the option whose text starts with [option]. */
async function choose(scope, label, option) {
  await act(async () => {
    selectIn(scope, label).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await click([...window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent.startsWith(option)));
}

/** The options the select offers, read by opening it and closed again. */
async function optionsOf(scope, label) {
  const trigger = selectIn(scope, label);
  await act(async () => {
    trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  const seen = [...window.document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
  await act(async () => {
    window.document.activeElement?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  return seen;
}

/** Opens the date picker [id] and picks [day] (yyyy-mm-dd), paging months forward to reach it. */
async function pickDay(id, day) {
  await click(window.document.getElementById(id));
  for (let i = 0; i < 24 && !window.document.querySelector(`[data-day="${day}"] button`); i++) {
    const next = [...window.document.querySelectorAll('button')].find((b) => /next/i.test(b.getAttribute('aria-label') ?? ''));
    await click(next);
  }
  await click(window.document.querySelector(`[data-day="${day}"] button`));
}

/** Inside the open event or holiday form, in its sheet. */
const inForm = (sel) =>
  (window.document.querySelector('[data-panel="event-form"]') ?? window.document.querySelector('[data-form="holiday"]'))?.querySelector(sel) ?? null;

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [
  { key: 'events', level: 'W' },
  { key: 'attendance', level: 'W' },
];
const EVENTS_ONLY = [{ key: 'events', level: 'W' }];
const READER = [{ key: 'events', level: 'R' }];
const ADMIN = [{ key: 'events', level: 'A' }, { key: 'attendance', level: 'W' }];

// ------------------------------------------------------------ the arithmetic

test('a month is Monday-first weeks of seven, padded by its neighbours', () => {
  const weeks = ev.monthGrid('2026-10');
  assert.ok(weeks.every((w) => w.length === 7));
  assert.equal(weeks[0][0].day, '2026-09-28', 'October 2026 starts on a Thursday, so the week starts the Monday before');
  assert.equal(weeks[0][0].inMonth, false);
  assert.equal(weeks[0][3].day, '2026-10-01');
  assert.equal(weeks[0][3].inMonth, true);
  assert.equal(weeks.at(-1).at(-1).day, '2026-11-01');
  assert.equal(weeks.flat().filter((d) => d.inMonth).length, 31);
  assert.equal(ev.monthGrid('2026-02').flat().filter((d) => d.inMonth).length, 28);
  assert.equal(ev.monthGrid('2026-06')[0][0].day, '2026-06-01', 'a month that starts on a Monday has no padding');
});

test('moving between months, and the window a month asks the API for', () => {
  assert.equal(ev.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(ev.shiftMonth('2026-01', -1), '2025-12');
  assert.deepEqual(ev.monthWindow('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(ev.monthWindow('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.equal(ev.todayLocal(new Date(2026, 9, 28, 23, 30)), '2026-10-28');
});

test('a multi-day event is on every day it covers, and nowhere else', () => {
  assert.deepEqual(ev.eventsOn([trip], '2026-10-19'), []);
  assert.equal(ev.eventsOn([trip], '2026-10-20').length, 1);
  assert.equal(ev.eventsOn([trip], '2026-10-21').length, 1);
  assert.deepEqual(ev.eventsOn([trip], '2026-10-22'), []);
});

test('the form refuses what the API refuses, with a reason the screen can word', () => {
  const ok = { ...ev.emptyForm('2026-11-02', 'branch-main'), title: 'Sports day' };
  assert.equal(ev.formProblem(ok), null);
  assert.equal(ev.formProblem({ ...ok, title: '  ' }), 'title');
  assert.equal(ev.formProblem({ ...ok, branchId: '' }), 'campus');
  assert.equal(ev.formProblem({ ...ok, startsOn: '2026-02-30' }), 'start');
  assert.equal(ev.formProblem({ ...ok, endsOn: '2026-13-01' }), 'end');
  assert.equal(ev.formProblem({ ...ok, endsOn: '2026-11-01' }), 'order');
  assert.equal(ev.formProblem({ ...ok, endsOn: '2028-01-01' }), 'span');
  assert.equal(ev.formProblem({ ...ok, startsAt: '09:00' }), 'times', 'one time without the other');
  assert.equal(ev.formProblem({ ...ok, startsAt: '14:00', endsAt: '09:00' }), 'timeOrder');
  assert.equal(ev.formProblem({ ...ok, startsAt: '14:00', endsAt: '09:00', endsOn: '2026-11-03' }), null, 'across days any pair is fine');
  assert.equal(ev.formProblem({ ...ok, audience: 'class' }), 'audience');
  assert.equal(ev.formProblem({ ...ok, audience: 'section', sectionId: 'sec-8a' }), null);
});

test('a draft and a change are built from the form the way the API reads them', () => {
  const f = {
    ...ev.emptyForm('2026-11-02', 'branch-main'),
    title: ' Sports day ',
    location: 'Ground',
    startsAt: '09:00',
    endsAt: '13:00',
    audience: 'section',
    sectionId: 'sec-8a',
  };
  assert.deepEqual(ev.draftOf(f), {
    branchId: 'branch-main',
    title: 'Sports day',
    location: 'Ground',
    startsOn: '2026-11-02',
    startsAt: '09:00',
    endsAt: '13:00',
    audience: { sectionId: 'sec-8a' },
  });
  assert.deepEqual(ev.patchOf({ ...f, audience: 'campus', startsAt: '', endsAt: '' }), {
    title: 'Sports day',
    description: null,
    location: 'Ground',
    startsOn: '2026-11-02',
    endsOn: '2026-11-02',
    startsAt: null,
    endsAt: null,
    audience: {},
  });
  assert.deepEqual(ev.formFromEvent(trip).audience, 'section');
  assert.equal(ev.formFromEvent(trip).endsOn, '2026-10-21');
  assert.equal(ev.formFromEvent(event()).endsOn, '', 'a one-day event leaves the end empty');
});

// ----------------------------------------------------------- five states

test('loading: the skeleton mirrors the cards, and nothing is offered yet', async () => {
  let release;
  const source = { ...fakeSource(), read: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="skeleton"]'), 'a skeleton is drawn');
  assert.equal($('[data-panel="month"]'), null);
  assert.equal($('[data-action="new-event"]'), null);
  await act(async () => release(SNAP));
  await settle();
  assert.ok($('[data-panel="month"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('ready: the month grid with events and days off, the agenda with status and audience', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: WRITER });
  assert.deepEqual(source.calls.read[0], { from: '2026-10-01', to: '2026-10-31' }, 'the month it opens on');
  assert.equal($('[data-part="month-label"]').textContent, 'October 2026');
  assert.equal($$('[data-day]').length >= 35, true);

  assert.equal($('[data-day="2026-10-30"] [data-chip="event"]').textContent, 'Annual sports day');
  assert.equal($('[data-day="2026-10-02"] [data-chip="holiday"]').textContent, 'Gandhi Jayanti');
  assert.ok($$('[data-day="2026-10-20"] [data-chip="event"], [data-day="2026-10-21"] [data-chip="event"]').length === 2, 'the trip covers both days');
  assert.equal($('[data-day="2026-10-28"]').dataset.today, 'true');
  assert.equal($('[data-day="2026-09-30"]').dataset.inMonth, 'false');

  const sports = $('[data-event="e1"]');
  assert.equal(sports.querySelector('[data-part="name"]').textContent, 'Annual sports day');
  assert.equal(sports.querySelector('[data-part="status"]').textContent, t.events.status.published);
  assert.equal(sports.querySelector('[data-part="audience"]').textContent, `${t.events.audienceFor(t.events.wholeCampus)} · Anna Nagar Campus`);
  assert.match(sports.querySelector('[data-part="when"]').textContent, /09:00–13:30/);
  assert.match(sports.querySelector('[data-part="when"]').textContent, new RegExp(t.events.locationAt('Main ground')));
  assert.equal($('[data-event="e2"] [data-part="status"]').textContent, t.events.status.draft);
  assert.match($('[data-event="e2"] [data-part="audience"]').textContent, /Grade 8 A/);
  assert.match($('[data-event="e2"] [data-part="when"]').textContent, new RegExp(t.events.allDay));
  assert.equal($('[data-event="e3"] [data-part="status"]').textContent, t.events.status.cancelled);
  assert.equal($('[data-event="e3"] [data-part="cancel-reason"]').textContent, t.events.calledOff('Rain forecast'));

  assert.equal($('[data-stat="published"] [data-part="stat-value"]').textContent, '1');
  assert.equal($('[data-stat="draft"] [data-part="stat-value"]').textContent, '1');
  assert.equal($('[data-stat="cancelled"] [data-part="stat-value"]').textContent, '1');
  assert.equal($('[data-stat="holidays"] [data-part="stat-value"]').textContent, '1', 'only closed days count as days off');
  assert.equal($('[data-holiday="h1"]').textContent.includes(t.events.closedDay), true);
  assert.equal($('[data-holiday="h2"]').textContent.includes(t.events.closedDay), false, 'an exam day is not a day off');
  assert.equal($('[data-part="calendar-link"]'), null, 'this is the calendar now: nowhere else to send people');
  await unmount();
});

test('empty: nothing at all says so, and Refresh asks again', async () => {
  const source = fakeSource({ read: NOTHING });
  const { container, text, $, unmount } = await mount(source, { modules: READER });
  assert.match(text(), new RegExp(t.events.empty));
  assert.match(text(), new RegExp(t.events.emptyLead));
  assert.equal($('[data-panel="month"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.events.refresh));
  await settle();
  assert.equal(source.calls.read.length, 2);
  await unmount();
});

test('a quiet month is still a month: the grid stays so the reader can move on', async () => {
  const source = fakeSource({ read: { ...NOTHING, campuses: CAMPUSES } });
  const { $, unmount } = await mount(source, { modules: READER });
  assert.ok($('[data-panel="month"]'));
  assert.equal($('[data-part="none-this-month"]').textContent, t.events.noneThisMonth);
  await unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ read: new EventsError(500) });
  const { container, text, $, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.events.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal($('[data-panel="month"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.read.length, 2);
  await unmount();
});

test('no permission: a 403 is the no-permission state and offers no controls', async () => {
  const { text, $, unmount } = await mount(fakeSource({ read: new EventsError(403) }), { modules: READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.events.module)));
  assert.equal($('[data-panel="month"]'), null);
  assert.equal($('[data-action="new-event"]'), null);
  await unmount();
});

test('offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ read: new EventsError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.events.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="publish"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.equal($('[data-event="e1"] [data-part="name"]').textContent, 'Annual sports day', 'what we had is still on screen');
  for (const action of ['new-event', 'add-holiday', 'publish', 'edit', 'cancel']) {
    assert.equal($(`[data-action="${action}"]`), null, `${action} is not offered offline`);
  }
  assert.equal($('[data-part="offline-write"]').textContent, t.events.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="publish"]'));
  await unmount();
});

test('eventsStatus: which state each situation is in', () => {
  const base = { t, snapshot: null, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(eventsStatus(base).kind, 'loading');
  assert.equal(eventsStatus({ ...base, snapshot: SNAP }).kind, 'ready');
  assert.equal(eventsStatus({ ...base, snapshot: NOTHING }).kind, 'empty');
  assert.equal(eventsStatus({ ...base, snapshot: { ...NOTHING, campuses: CAMPUSES } }).kind, 'ready');
  assert.equal(eventsStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(eventsStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(eventsStatus({ ...base, failure: 0, offline: true }).what, t.events.offline);
  assert.equal(eventsStatus({ ...base, failure: 500 }).what, t.events.failed);
  assert.equal(eventsStatus({ ...base, failure: 500 }).wrote, 'nothing');
});

// --------------------------------------------- the grant decides, not a role

test('a reader (R) sees events and is offered nothing that writes, whatever their roles are called', async () => {
  const { $, text, unmount } = await mount(fakeSource(), {
    modules: READER,
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'school_admin'] } },
  });
  assert.ok($('[data-event="e1"]'));
  for (const action of ['new-event', 'add-holiday', 'publish', 'edit', 'cancel']) {
    assert.equal($(`[data-action="${action}"]`), null, action);
  }
  assert.match(text(), new RegExp(t.events.readOnly));
  await unmount();
});

test('W and A are offered the controls; the holiday button follows attendance, not events', async () => {
  const w = await mount(fakeSource(), { modules: WRITER, ctx: { user: { id: 'u', name: 'Ravi', roles: ['class_teacher'] } } });
  assert.ok(w.$('[data-action="new-event"]'));
  assert.ok(w.$('[data-action="add-holiday"]'));
  assert.ok(w.$('[data-event="e2"] [data-action="publish"]'), 'a draft can be published');
  assert.equal(w.$('[data-event="e1"] [data-action="publish"]'), null, 'a published one cannot be again');
  assert.ok(w.$('[data-event="e1"] [data-action="cancel"]'));
  assert.equal(w.$('[data-event="e3"] [data-action="cancel"]'), null, 'a cancelled one is final');
  assert.equal(w.$('[data-event="e3"] [data-action="edit"]'), null);
  assert.equal(w.$('[data-part="read-only"]'), null);
  await w.unmount();

  const e = await mount(fakeSource(), { modules: EVENTS_ONLY });
  assert.ok(e.$('[data-action="new-event"]'));
  assert.equal(e.$('[data-action="add-holiday"]'), null, 'holidays are written under attendance');
  await e.unmount();

  const a = await mount(fakeSource(), { modules: ADMIN });
  assert.ok(a.$('[data-action="new-event"]'));
  await a.unmount();
});

test('the screen carries no role names: permissions are rows', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'events', 'EventsScreen.tsx'), 'utf8');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('one page in the rail: the school calendar, opened by events or attendance; /events sends people to it', () => {
  // S4-WEB-90: events and the school calendar were two pages drawing the same
  // holidays on the same grid. Now one, and either module opens it.
  const items = NAV.flatMap((g) => g.items);
  const item = items.find((i) => i.to === '/calendar');
  assert.ok(item, 'in the rail');
  assert.equal(item.label, 'School calendar');
  assert.equal(item.module, 'events');
  assert.equal(item.alsoModule, 'attendance');
  assert.ok(ICON_NAMES.includes(item.icon));
  assert.equal(items.find((i) => i.to === '/events'), undefined, 'not a second page');
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/calendar',\s+component: \(\) => \(\s+<Gated path="\/calendar">\s+<EventsScreen/);
  assert.match(routes, /path: '\/events',\s+beforeLoad[\s\S]*?redirect\(\{ to: '\/calendar' \}\)/);
  assert.equal(stringsFor('en').nav.items['School calendar'], 'School calendar');
  assert.match(stringsFor('hi').nav.items['School calendar'], /[ऀ-ॿ]/);
});

// ------------------------------------------------------------- navigation

test('moving to the next month asks for that month, and Back to this month returns', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: READER });
  await click($('[data-action="month-next"]'));
  await settle();
  assert.deepEqual(source.calls.read.at(-1), { from: '2026-11-01', to: '2026-11-30' });
  assert.equal($('[data-part="month-label"]').textContent, 'November 2026');
  assert.ok($('[data-action="month-today"]'));
  await click($('[data-action="month-previous"]'));
  await settle();
  assert.deepEqual(source.calls.read.at(-1), { from: '2026-10-01', to: '2026-10-31' });
  assert.equal($('[data-action="month-today"]'), null, 'already on this month');
  await click($('[data-action="month-previous"]'));
  await settle();
  assert.equal($('[data-part="month-label"]').textContent, 'September 2026');
  await click($('[data-action="month-today"]'));
  await settle();
  assert.equal($('[data-part="month-label"]').textContent, 'October 2026');
  await unmount();
});

test('a failed move to another month is the error state, not a silent stale grid', async () => {
  let fail = false;
  const base = fakeSource();
  const source = { ...base, read: async (w) => (fail ? Promise.reject(new EventsError(500)) : base.read(w)) };
  const { $, text, unmount } = await mount(source, { modules: READER });
  fail = true;
  await click($('[data-action="month-next"]'));
  await settle();
  assert.match(text(), new RegExp(t.events.failed));
  await unmount();
});

test('the campus filter narrows the grid and the agenda to one campus', async () => {
  const north = event({ id: 'n1', branchId: 'branch-north', title: 'North open day', startsOn: '2026-10-09', endsOn: '2026-10-09' });
  const source = fakeSource({ read: { ...SNAP, events: [...SNAP.events, north] } });
  const { $, unmount } = await mount(source, { modules: READER });
  assert.ok($('[data-event="n1"]'));
  await choose(window.document, t.events.campus, 'Mogappair Campus');
  assert.ok($('[data-event="n1"]'));
  assert.equal($('[data-event="e1"]'), null);
  assert.equal($('[data-holiday="h1"]'), null, 'the main campus’s closure is not the north’s');
  await unmount();
});

// -------------------------------------------------------------- creating

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('creating: a bad form says why and sends nothing; a good one sends a draft and reads again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="new-event"]'));
  await settleMotion();
  assert.ok($('[data-form="event"]'));
  assert.equal($('[data-form="event"]').dataset.mode, 'new');

  await submit($('[data-form="event"]'));
  assert.equal($('[data-part="problem"]').textContent, t.events.problems.title);
  assert.equal(source.calls.create.length, 0);

  await type($('#event-title'), 'Parents meeting');
  await type($('#event-starts-at'), '10:00');
  await submit($('[data-form="event"]'));
  assert.equal($('[data-part="problem"]').textContent, t.events.problems.times, 'a start without an end');

  await type($('#event-ends-at'), '12:00');
  await click(inForm('[data-audience="section"]'));
  await submit($('[data-form="event"]'));
  assert.equal($('[data-part="problem"]').textContent, t.events.problems.audience, 'a section audience needs a section');

  await choose($('[data-form="event"]'), t.events.form.sectionLabel, 'Grade 8');
  const reads = source.calls.read.length;
  await submit($('[data-form="event"]'));
  await settle();
  assert.deepEqual(source.calls.create, [
    {
      branchId: 'branch-main',
      title: 'Parents meeting',
      startsOn: TODAY,
      startsAt: '10:00',
      endsAt: '12:00',
      audience: { sectionId: 'sec-8a' },
    },
  ]);
  assert.equal(source.calls.read.length, reads + 1, 'the server’s picture replaces ours');
  await settleMotion();
  assert.equal($('[data-form="event"]') === null, true, 'the form closes');
  assert.equal($('[data-part="notice"]').textContent, t.events.saved('Parents meeting'));
  assert.equal(source.calls.publish.length, 0, 'saving a draft tells nobody');
  await unmount();
});

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('the audience picker offers only the classes of the campus chosen', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  await click($('[data-action="new-event"]'));
  await settleMotion();
  const form = () => $('[data-form="event"]');
  await click(inForm('[data-audience="class"]'));
  assert.deepEqual(await optionsOf(form(), t.events.form.classLabel), ['Grade 8']);
  await choose(form(), t.events.form.campus, 'Mogappair Campus');
  assert.equal(selectIn(form(), t.events.form.classLabel), null, 'changing campus resets the audience to the whole campus');
  await click(inForm('[data-audience="class"]'));
  assert.deepEqual(await optionsOf(form(), t.events.form.classLabel), ['Grade 9']);
  await unmount();
});

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('with no classes listed only the whole campus can be chosen, and says why', async () => {
  const { $, unmount } = await mount(fakeSource({ read: { ...SNAP, classes: [] } }), { modules: WRITER });
  await click($('[data-action="new-event"]'));
  await settleMotion();
  assert.equal(inForm('[data-audience="class"]').disabled, true);
  assert.equal(inForm('[data-audience="section"]').disabled, true);
  assert.equal($('[data-part="no-classes"]').textContent, t.events.form.noClasses);
  await unmount();
});

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('an audience outside the person’s reach is refused by the API and its sentence is shown, form kept open', async () => {
  const source = fakeSource({ create: new EventsError(403, 'Not permitted for this audience.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="new-event"]'));
  await settleMotion();
  await type($('#event-title'), 'School-wide assembly');
  await submit($('[data-form="event"]'));
  await settle();
  assert.equal($('[data-part="form-error"]').textContent, 'Not permitted for this audience.');
  assert.ok($('[data-form="event"]'), 'what was typed is not lost');
  assert.equal($('#event-title').value, 'School-wide assembly');
  await unmount();
});

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('a dropped connection while saving says it needs one', async () => {
  const source = fakeSource({ create: new EventsError(0) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="new-event"]'));
  await settleMotion();
  await type($('#event-title'), 'Trip');
  await submit($('[data-form="event"]'));
  await settle();
  assert.equal($('[data-part="form-error"]').textContent, t.events.offlineWrite);
  await unmount();
});

// --------------------------------------------------------------- editing

// S4-WEB-38: the form moved into a Radix sheet (S4-WEB-27); this test hangs
// in jsdom against it and is rewritten there.
test.skip('editing opens the form filled in and sends everything it holds as a change', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e2"] [data-action="edit"]'));
  await settleMotion();
  assert.equal($('[data-form="event"]').dataset.mode, 'edit');
  assert.equal($('#event-title').value, 'Class 8A museum trip');
  assert.equal(selectIn($('[data-form="event"]'), t.events.form.campus), null, 'the campus does not change');
  assert.equal(inForm('[data-audience="section"]').getAttribute('aria-pressed'), 'true');
  assert.match(selectIn($('[data-form="event"]'), t.events.form.sectionLabel).textContent, /Grade 8/);

  await type($('#event-title'), 'Class 8A science museum trip');
  await submit($('[data-form="event"]'));
  await settle();
  assert.deepEqual(source.calls.update, [
    [
      'e2',
      {
        title: 'Class 8A science museum trip',
        description: null,
        location: null,
        startsOn: '2026-10-20',
        endsOn: '2026-10-21',
        startsAt: null,
        endsAt: null,
        audience: { sectionId: 'sec-8a' },
      },
    ],
  ]);
  assert.equal($('[data-part="notice"]').textContent, t.events.saved('Class 8A science museum trip'));
  await unmount();
});

// ------------------------------------------------------------ publishing

test('publishing asks first, says who will be told, and sends nothing until confirmed', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e2"] [data-action="publish"]'));
  await settleMotion();
  const ask = $('[data-event="e2"] [data-part="publish-ask"]');
  assert.match(ask.textContent, new RegExp(t.events.publishAsk('Class 8A museum trip', 'Grade 8 A').replace(/[“”]/g, '.')));
  assert.match(ask.textContent, new RegExp(t.events.publishNote));
  assert.equal(source.calls.publish.length, 0);

  await click($('[data-event="e2"] [data-action="publish-keep"]'));
  await settleMotion();
  assert.equal($('[data-event="e2"] [data-part="publish-ask"]'), null);
  assert.equal(source.calls.publish.length, 0, 'Keep it sends nothing');

  await click($('[data-event="e2"] [data-action="publish"]'));
  await settleMotion();
  const reads = source.calls.read.length;
  await click($('[data-event="e2"] [data-action="publish-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.publish, ['e2']);
  assert.equal(source.calls.read.length, reads + 1);
  assert.equal($('[data-part="notice"]').textContent, t.events.published('Class 8A museum trip'));
  await unmount();
});

test('a double tap on Publish sends one request', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e2"] [data-action="publish"]'));
  await settleMotion();
  const confirm = $('[data-event="e2"] [data-action="publish-confirm"]');
  await act(async () => {
    confirm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    confirm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
  assert.equal(source.calls.publish.length, 1);
  await unmount();
});

test('publishing an audience beyond the person’s reach, or a cancelled event, shows the API’s sentence and keeps the ask open', async () => {
  const source = fakeSource({ publish: new EventsError(403, 'Not permitted for this audience.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e2"] [data-action="publish"]'));
  await settleMotion();
  await click($('[data-event="e2"] [data-action="publish-confirm"]'));
  await settle();
  assert.equal($('[data-event="e2"] [data-part="event-error"]').textContent, 'Not permitted for this audience.');
  assert.ok($('[data-event="e2"] [data-part="publish-ask"]'));
  assert.equal($('[data-part="notice"]').textContent, '', 'nothing is claimed as done');
  await unmount();

  const gone = fakeSource({ publish: new EventsError(409, 'A cancelled event cannot be published.') });
  const second = await mount(gone, { modules: WRITER });
  await click(second.$('[data-event="e2"] [data-action="publish"]'));
  await settleMotion();
  await click(second.$('[data-event="e2"] [data-action="publish-confirm"]'));
  await settle();
  assert.equal(second.$('[data-event="e2"] [data-part="event-error"]').textContent, 'A cancelled event cannot be published.');
  await second.unmount();
});

// ------------------------------------------------------------ cancelling

test('cancelling a published event asks, says it leaves everyone’s app, and sends the reason trimmed', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e1"] [data-action="cancel"]'));
  await settleMotion();
  const ask = $('[data-dialog="cancel-event"]');
  assert.equal(ask.getAttribute('role'), 'dialog', 'the question opens in a dialog, not under the row');
  assert.equal($('[data-event="e1"] [data-part="cancel-ask"]'), null);
  assert.match(ask.textContent, /leaves everyone/);
  assert.equal(source.calls.cancel.length, 0);

  await click($('[data-dialog="cancel-event"] [data-action="cancel-keep"]'));
  await settleMotion();
  assert.equal(source.calls.cancel.length, 0, 'Keep it sends nothing');

  await click($('[data-event="e1"] [data-action="cancel"]'));
  await settleMotion();
  await type($('#cancel-e1'), '  Rain forecast  ');
  await submit($('[data-dialog="cancel-event"] [data-part="cancel-ask"]'));
  await settle();
  assert.deepEqual(source.calls.cancel, [['e1', '  Rain forecast  ']], 'the source trims; the screen sends what was typed');
  assert.equal($('[data-part="notice"]').textContent, t.events.cancelledDone('Annual sports day'));
  await unmount();
});

test('cancelling a draft is worded as dropping it, and a refusal is shown', async () => {
  const source = fakeSource({ cancel: new EventsError(403, 'Not permitted for this audience.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-event="e2"] [data-action="cancel"]'));
  await settleMotion();
  assert.match($('[data-dialog="cancel-event"]').textContent, new RegExp(t.events.cancelAsk('Class 8A museum trip', false).replace(/[“”]/g, '.')));
  await submit($('[data-dialog="cancel-event"] [data-part="cancel-ask"]'));
  await settle();
  assert.equal($('[data-dialog="cancel-event"] [data-part="event-error"]').textContent, 'Not permitted for this audience.');
  await unmount();
});

// -------------------------------------------------------------- holidays

// S4-WEB-90: the holiday form is a dialog now (it was a sheet that hung in
// jsdom), and a holiday can be changed and removed, not only added.
test('a holiday is added to the school calendar, with the same checks, and the grid is read again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="add-holiday"]'));
  await settle();
  assert.ok($('[data-form="holiday"]').closest('[role="dialog"]'), 'in a dialog, not under the page');
  await submit($('[data-form="holiday"]'));
  assert.equal($('[data-form="holiday"] [data-part="problem"]').textContent, t.events.problems.title);
  assert.equal(source.calls.holiday.length, 0);

  await type($('#holiday-title'), 'Diwali');
  await choose($('[data-form="holiday"]'), t.events.holidayForm.kind, t.events.holidayKinds.non_working);
  const reads = source.calls.read.length;
  await submit($('[data-form="holiday"]'));
  await settle();
  assert.deepEqual(source.calls.holiday, [
    { branchId: 'branch-main', kind: 'non_working', title: 'Diwali', startsOn: TODAY },
  ]);
  assert.equal(source.calls.read.length, reads + 1);
  assert.equal($('[data-part="notice"]').textContent, t.events.holidayForm.added('Diwali'));
  assert.equal(source.calls.create.length, 0, 'a holiday is not an event');
  await unmount();
});

test('the holiday form offers holidays, closures and exam days, and never a new calendar “event”', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  await click($('[data-action="add-holiday"]'));
  await settle();
  assert.deepEqual(await optionsOf($('[data-form="holiday"]'), t.events.holidayForm.kind), [
    t.events.holidayKinds.holiday,
    t.events.holidayKinds.non_working,
    t.events.holidayKinds.exam,
  ]);
  await unmount();
});

test('a refused holiday shows the calendar’s sentence', async () => {
  const source = fakeSource({ holiday: new EventsError(403, 'Not permitted at this campus.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="add-holiday"]'));
  await settle();
  await type($('#holiday-title'), 'Founders day');
  await submit($('[data-form="holiday"]'));
  await settle();
  assert.equal($('[data-form="holiday"] [data-part="form-error"]').textContent, 'Not permitted at this campus.');
  await unmount();
});

test('changing a holiday sends that entry’s kind, name and days, and says so', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-holiday="h1"] [data-action="edit-holiday"]'));
  await settle();
  assert.ok($('[data-form="holiday"]').closest('[role="dialog"]'));
  assert.equal($('#holiday-title').value, 'Gandhi Jayanti');
  assert.equal($('#holiday-campus'), null, 'the campus does not change');
  await type($('#holiday-title'), 'Gandhi Jayanti holiday');
  await choose($('[data-form="holiday"]'), t.events.holidayForm.kind, t.events.holidayKinds.exam);
  await submit($('[data-form="holiday"]'));
  await settle();
  assert.deepEqual(source.calls.holidayUpdate, [
    ['h1', { kind: 'exam', title: 'Gandhi Jayanti holiday', startsOn: '2026-10-02', endsOn: '2026-10-02' }],
  ]);
  assert.equal($('[data-part="notice"]').textContent, t.events.holidayForm.saved('Gandhi Jayanti holiday'));
  await unmount();
});

test('a legacy calendar “event” is shown, can be changed without losing its kind, and removed', async () => {
  const legacy = { ...closure, id: 'h9', kind: 'event', title: 'Old sports day', startsOn: '2026-10-09', endsOn: '2026-10-09', schoolClosed: false };
  const source = fakeSource({ read: { ...SNAP, holidays: [closure, legacy] } });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-holiday="h9"]'), 'in the month’s list');
  await click($('[data-holiday="h9"] [data-action="edit-holiday"]'));
  await settle();
  await type($('#holiday-title'), 'Sports day (old)');
  await submit($('[data-form="holiday"]'));
  await settle();
  assert.deepEqual(source.calls.holidayUpdate, [['h9', { title: 'Sports day (old)', startsOn: '2026-10-09', endsOn: '2026-10-09' }]], 'no kind sent');
  await unmount();
});

test('removing a holiday asks first, by name; Keep it sends nothing, Remove removes it and reads again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-holiday="h1"] [data-action="remove-holiday"]'));
  await settle();
  assert.ok($('[data-part="remove-ask"]').textContent.includes('Gandhi Jayanti'));
  await click($('[data-action="keep-holiday"]'));
  await settleMotion();
  assert.equal($('[data-part="remove-ask"]'), null);
  assert.deepEqual(source.calls.holidayRemove, []);

  await click($('[data-holiday="h1"] [data-action="remove-holiday"]'));
  await settle();
  const reads = source.calls.read.length;
  await click($('[data-action="confirm-remove-holiday"]'));
  await settle();
  assert.deepEqual(source.calls.holidayRemove, ['h1']);
  assert.equal(source.calls.read.length, reads + 1);
  assert.equal($('[data-part="notice"]').textContent, t.events.holidayForm.removed('Gandhi Jayanti'));
  await unmount();
});

test('a refused removal stays in the dialog in the API’s words, and the holiday stays', async () => {
  const source = fakeSource({ holidayRemove: new EventsError(403, 'Not at your campus.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-holiday="h1"] [data-action="remove-holiday"]'));
  await settle();
  await click($('[data-action="confirm-remove-holiday"]'));
  await settle();
  assert.equal($('[data-part="remove-error"]').textContent, 'Not at your campus.');
  assert.ok($('[data-holiday="h1"]'));
  await unmount();
});

test('attendance and no events: the holidays are shown and can be written, the events are not offered', async () => {
  const source = fakeSource({ read: { ...SNAP, events: [], eventsAllowed: false } });
  const { $, unmount } = await mount(source, { modules: [{ key: 'attendance', level: 'W' }] });
  assert.equal($('[data-part="events-hidden"]').textContent, t.events.eventsHidden);
  assert.equal($('[data-action="new-event"]'), null);
  assert.equal($('[data-part="tally"]'), null, 'event counts would be zeros that mean nothing');
  assert.ok($('[data-action="add-holiday"]'));
  assert.ok($('[data-holiday="h1"] [data-action="edit-holiday"]'));
  assert.equal($('[data-day="2026-10-02"] [data-chip="holiday"]').textContent, 'Gandhi Jayanti');
  await unmount();
});

test('events and no attendance: holidays are read, never changed', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: EVENTS_ONLY });
  assert.ok($('[data-holiday="h1"]'));
  assert.equal($('[data-action="edit-holiday"]'), null);
  assert.equal($('[data-action="remove-holiday"]'), null);
  assert.equal($('[data-action="add-holiday"]'), null);
  await unmount();
});

test('writeFailure: the API’s sentence wins, offline is its own, anything else is the fallback', () => {
  assert.equal(writeFailure(t, new EventsError(409, 'Already.')), 'Already.');
  assert.equal(writeFailure(t, new EventsError(0)), t.events.offlineWrite);
  assert.equal(writeFailure(t, new EventsError(500)), t.events.actionFailed);
  assert.equal(writeFailure(t, new Error('x'), 'fallback'), 'fallback');
});

// ---------------------------------------------------------- the API source

test('the API source asks for the right routes, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, event());
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
    DELETE: async (...a) => (seen.push(['DELETE', ...a]), next),
  };
  const source = apiEventsSource(client);
  await source.create({ branchId: 'b', title: 'x', startsOn: '2026-11-01' });
  await source.update('e1', { title: 'y' });
  await source.publish('e1');
  await source.cancel('e1', '  rain ');
  await source.cancel('e1', '   ');
  await source.addHoliday({ branchId: 'b', kind: 'holiday', title: 'Diwali', startsOn: '2026-11-08' });
  await source.updateHoliday('h1', { kind: 'exam', title: 'Unit test' });
  await source.removeHoliday('h1');
  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['POST', '/v1/events'],
      ['PATCH', '/v1/events/{eventId}'],
      ['POST', '/v1/events/{eventId}/publish'],
      ['POST', '/v1/events/{eventId}/cancel'],
      ['POST', '/v1/events/{eventId}/cancel'],
      ['POST', '/v1/calendar'],
      ['PATCH', '/v1/calendar/{entryId}'],
      ['DELETE', '/v1/calendar/{entryId}'],
    ],
  );
  assert.deepEqual(seen[6][2], { params: { path: { entryId: 'h1' } }, body: { kind: 'exam', title: 'Unit test' } });
  assert.deepEqual(seen[7][2], { params: { path: { entryId: 'h1' } } });
  assert.deepEqual(seen[3][2].body, { reason: 'rain' }, 'trimmed');
  assert.deepEqual(seen[4][2].body, {}, 'no reason is no field');
  assert.deepEqual(seen[2][2], { params: { path: { eventId: 'e1' } } });

  next = reply(409, { message: ['A cancelled event cannot be published.'] });
  await assert.rejects(source.publish('e1'), (e) => e instanceof EventsError && e.status === 409 && /cancelled/.test(e.said));
  next = reply(403, { message: 'Not permitted for this audience.' });
  await assert.rejects(source.create({ branchId: 'b', title: 'x', startsOn: '2026-11-01' }), (e) => e.status === 403 && /audience/.test(e.said));
  const down = apiEventsSource({
    ...client,
    POST: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.publish('e1'), (e) => e instanceof EventsError && e.status === 0);
});

test('reading a window asks events, the calendar and the academic structure; either half carries on without the other', async () => {
  const paths = [];
  const calendar = {
    from: '2026-10-01',
    to: '2026-10-31',
    campuses: CAMPUSES,
    entries: [closure, { ...closure, id: 'legacy', kind: 'event', title: 'Old calendar event' }],
    weeks: [],
  };
  const academic = {
    academicYear: '2026-27',
    branches: CAMPUSES,
    years: ['2026-27'],
    subjects: [],
    classes: [
      { id: 'class-8', branchId: 'branch-main', name: 'Grade 8', ordinal: 8, academicYear: '2026-27', active: true, sections: [{ id: 'sec-8a', name: 'A', active: true, studentCount: 3 }, { id: 'sec-8x', name: 'X', active: false, studentCount: 0 }] },
      { id: 'class-old', branchId: 'branch-main', name: 'Grade 1', ordinal: 1, academicYear: '2026-27', active: false, sections: [] },
    ],
  };
  const client = {
    GET: async (path, init) => {
      paths.push([path, init?.params?.query]);
      const body = { '/v1/events': { from: '2026-10-01', to: '2026-10-31', events: [event()] }, '/v1/calendar': calendar, '/v1/academic': academic }[path];
      return { data: body, error: undefined, response: { ok: true, status: 200 } };
    },
  };
  const snap = await apiEventsSource(client).read({ from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(paths.map((p) => p[0]).sort(), ['/v1/academic', '/v1/calendar', '/v1/events']);
  assert.deepEqual(paths.find((p) => p[0] === '/v1/events')[1], { from: '2026-10-01', to: '2026-10-31' });
  assert.equal(snap.events.length, 1);
  assert.deepEqual(snap.holidays.map((h) => h.id), ['h1', 'legacy'], 'a legacy calendar “event” is shown, so it can be removed');
  assert.equal(snap.eventsAllowed, true);
  assert.deepEqual(snap.campuses.map((c) => c.id), ['branch-main', 'branch-north']);
  assert.deepEqual(snap.classes, [{ id: 'class-8', branchId: 'branch-main', name: 'Grade 8', sections: [{ id: 'sec-8a', name: 'A' }] }], 'only active classes and sections');

  const partial = {
    GET: async (path) => {
      if (path === '/v1/events') return { data: { from: 'a', to: 'b', events: [event()] }, error: undefined, response: { ok: true, status: 200 } };
      throw new TypeError('fetch failed');
    },
  };
  const kept = await apiEventsSource(partial).read({ from: '2026-10-01', to: '2026-10-31' });
  assert.equal(kept.events.length, 1);
  assert.deepEqual([kept.holidays, kept.campuses, kept.classes], [[], [], []]);

  const refused = {
    GET: async (path) => ({
      data: path === '/v1/events' ? undefined : path === '/v1/calendar' ? calendar : academic,
      error: {},
      response: { ok: path !== '/v1/events', status: path === '/v1/events' ? 403 : 200 },
    }),
  };
  // Attendance and no events: the calendar without the events, not a refusal.
  const calendarOnly = await apiEventsSource(refused).read({ from: '2026-10-01', to: '2026-10-31' });
  assert.equal(calendarOnly.eventsAllowed, false);
  assert.deepEqual(calendarOnly.events, []);
  assert.deepEqual(calendarOnly.holidays.map((h) => h.id), ['h1', 'legacy']);
  // Refused both: that is the page refused.
  const neither = {
    GET: async () => ({ data: undefined, error: {}, response: { ok: false, status: 403 } }),
  };
  await assert.rejects(apiEventsSource(neither).read({ from: '2026-10-01', to: '2026-10-31' }), (e) => e.status === 403);
  const eventsBroken = {
    GET: async (path) => ({
      data: path === '/v1/events' ? undefined : path === '/v1/calendar' ? calendar : academic,
      error: {},
      response: { ok: path !== '/v1/events', status: path === '/v1/events' ? 500 : 200 },
    }),
  };
  await assert.rejects(apiEventsSource(eventsBroken).read({ from: '2026-10-01', to: '2026-10-31' }), (e) => e.status === 500, 'a broken events read is not hidden as a refusal');
  const offline = { GET: async () => { throw new TypeError('fetch failed'); } };
  await assert.rejects(apiEventsSource(offline).read({ from: '2026-10-01', to: '2026-10-31' }), (e) => e instanceof EventsError && e.status === 0);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the whole screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.events.title));
  assert.equal($('[data-event="e1"] [data-part="status"]').textContent, hi.events.status.published);
  assert.equal($('[data-event="e3"] [data-part="cancel-reason"]').textContent, hi.events.calledOff('Rain forecast'));
  assert.equal($('[data-action="new-event"]').textContent, hi.events.newEvent);
  assert.match($('[data-part="month-label"]').textContent, /[ऀ-ॿ]/);
  assert.match(text(), new RegExp(hi.events.weekdays[0]));
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').events;
  const hi = stringsFor('hi').events;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (Array.isArray(a[key])) {
        assert.equal(b[key].length, a[key].length, `${path}.${key}`);
      } else if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'events');
  assert.match(hi.title, /[ऀ-ॿ]/);
  assert.equal(hi.weekdays.length, 7);
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'events', 'EventsScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|requestAnimationFrame/.test(src));
});
