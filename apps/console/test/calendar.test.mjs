import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The school calendar (S3-WEB-11): the console's half of S3-API-34.
 *
 * Held here: the day arithmetic the form checks before a request, the five
 * states and the two languages, and the controls - they follow the grant a
 * person holds on attendance, never the name of their role - and that what is
 * sent is the right request, because the API is where it is finally checked.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/calendar',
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
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { CalendarScreen, calendarStatus, problemText, writeFailure } = await import('../dist-test/calendar/CalendarScreen.js');
const { realDay, daysBetween, formProblem, byMonth, monthLabel, dayLabel, KINDS } = await import('../dist-test/calendar/calendar.js');
const { apiCalendarSource, CalendarError } = await import('../dist-test/calendar/calendar.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const { pickers } = await import('./pick.mjs');
const { pick, pickDay } = pickers({ act, window });
/** The screen opens on this day's month: November 2026, where Diwali is. */
const TODAY = '2026-11-05';
const noop = () => undefined;

// ------------------------------------------------------------------ data

const MAIN = { id: 'branch-main', name: 'Anna Nagar Campus' };
const NORTH = { id: 'branch-north', name: 'Mogappair Campus' };
const entry = (over = {}) => ({
  id: 'e1',
  branchId: MAIN.id,
  kind: 'holiday',
  title: 'Diwali',
  note: 'School reopens on Monday',
  startsOn: '2026-11-08',
  endsOn: '2026-11-10',
  schoolClosed: true,
  updatedAt: '2026-10-20T09:15:00.000Z',
  ...over,
});
const CAL = {
  from: '2026-06-25',
  to: '2027-10-23',
  campuses: [MAIN, NORTH],
  entries: [
    entry(),
    entry({ id: 'e2', kind: 'exam', title: 'Term 1 maths', note: null, startsOn: '2026-11-20', endsOn: '2026-11-20', schoolClosed: false }),
    entry({ id: 'e3', branchId: NORTH.id, kind: 'event', title: 'Sports day', note: null, startsOn: '2026-12-02', endsOn: '2026-12-02', schoolClosed: false }),
  ],
};
const EMPTY = { ...CAL, entries: [] };

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource({ read = CAL, create, update, remove } = {}) {
  const calls = { read: 0, create: [], update: [], remove: [] };
  return {
    calls,
    async read() {
      calls.read += 1;
      if (read instanceof Error) throw read;
      return read;
    },
    async create(draft) {
      calls.create.push(draft);
      if (create instanceof Error) throw create;
      return entry({ id: 'new', ...draft });
    },
    async update(id, patch) {
      calls.update.push([id, patch]);
      if (update instanceof Error) throw update;
      return entry({ id, ...patch });
    },
    async remove(id) {
      calls.remove.push(id);
      if (remove instanceof Error) throw remove;
    },
  };
}

const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(CalendarScreen, { source, today: TODAY }));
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
  const $ = (sel) => container.querySelector(sel);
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

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [{ key: 'attendance', level: 'W' }];
const READER = [{ key: 'attendance', level: 'R' }];

// ------------------------------------------------------------ the days

test('a day that does not exist is not accepted, and the span arithmetic is whole days', () => {
  assert.equal(realDay('2026-11-08'), true);
  assert.equal(realDay('2028-02-29'), true, 'a leap day');
  assert.equal(realDay('2026-02-29'), false);
  assert.equal(realDay('2026-13-01'), false);
  assert.equal(realDay('08-11-2026'), false);
  assert.equal(realDay(''), false);
  assert.equal(daysBetween('2026-11-08', '2026-11-10'), 2);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
});

test('the form is checked as the API checks it, in the API’s order', () => {
  const ok = { title: 'Diwali', startsOn: '2026-11-08', endsOn: '' };
  assert.equal(formProblem(ok), null, 'an empty end is a single day');
  assert.equal(formProblem({ ...ok, title: '   ' }), 'title');
  assert.equal(formProblem({ ...ok, startsOn: '' }), 'start');
  assert.equal(formProblem({ ...ok, startsOn: '2026-02-30' }), 'start');
  assert.equal(formProblem({ ...ok, endsOn: '2026-11-31' }), 'end');
  assert.equal(formProblem({ ...ok, endsOn: '2026-11-07' }), 'order');
  assert.equal(formProblem({ ...ok, endsOn: '2026-11-08' }), null);
  assert.equal(formProblem({ ...ok, endsOn: '2027-11-08' }), 'span', 'a year or more');
  assert.equal(formProblem({ ...ok, endsOn: '2027-11-07' }), null, 'a day under a year');
  for (const p of ['title', 'start', 'end', 'order', 'span']) assert.ok(problemText(t, p));
});

test('entries are grouped by month, earliest first, and the months are named in the reader’s language', () => {
  const groups = byMonth([
    entry({ id: 'z', startsOn: '2026-12-02', endsOn: '2026-12-02' }),
    entry(),
    entry({ id: 'b', startsOn: '2026-11-01', endsOn: '2026-11-01', title: 'A' }),
  ]);
  assert.deepEqual(groups.map((g) => g.month), ['2026-11', '2026-12']);
  assert.deepEqual(groups[0].entries.map((e) => e.id), ['b', 'e1']);
  assert.match(monthLabel('2026-11', 'en'), /November 2026/);
  assert.match(monthLabel('2026-11', 'hi'), /[ऀ-ॿ]/);
  assert.match(dayLabel('2026-11-08', 'en'), /8/);
  assert.deepEqual([...KINDS], ['holiday', 'non_working', 'exam', 'event']);
});

// ------------------------------------------------------- the five states

test('loading: the skeleton mirrors the two cards, and nothing is offered yet', async () => {
  let release;
  const source = { ...fakeSource(), read: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="skeleton"]'), 'a skeleton is drawn');
  assert.equal($('[data-panel="entries"]'), null);
  assert.equal($('[data-form="add"]'), null);
  await act(async () => release(CAL));
  await settle();
  assert.ok($('[data-panel="entries"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('ready: entries by month with kind, dates and whether the school is shut', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.deepEqual($$('[data-panel="entries"] [data-month]').map((m) => m.dataset.month), ['2026-11', '2026-12']);
  const diwali = $('[data-entry="e1"]');
  assert.equal(diwali.querySelector('[data-part="title"]').textContent, 'Diwali');
  assert.match(diwali.querySelector('[data-part="when"]').textContent, /8 Nov.* to .*10 Nov/);
  assert.equal(diwali.querySelector('[data-part="kind"]').textContent, t.calendar.kinds.holiday);
  assert.equal(diwali.querySelector('[data-part="closed"]').textContent, t.calendar.closed);
  assert.equal($('[data-entry="e2"] [data-part="closed"]').textContent, t.calendar.open);
  assert.equal($('[data-entry="e1"] [data-part="campus"]').textContent, MAIN.name, 'campus named when there are several');
  await unmount();
});

test('empty: a reader with nothing on the calendar gets the empty state, and Refresh asks again', async () => {
  const source = fakeSource({ read: EMPTY });
  const { container, text, $, unmount } = await mount(source, { modules: READER });
  assert.match(text(), new RegExp(t.calendar.empty));
  assert.match(text(), new RegExp(t.calendar.emptyLead));
  assert.equal($('[data-panel="entries"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.calendar.refresh));
  await settle();
  assert.equal(source.calls.read, 2);
  await unmount();
});

test('empty: a writer with nothing yet is still given the form to add the first entry', async () => {
  const { $, unmount } = await mount(fakeSource({ read: EMPTY }), { modules: WRITER });
  assert.ok($('[data-form="add"]'));
  assert.equal($('[data-part="no-entries"]').textContent, t.calendar.empty);
  await unmount();
});

test('error: a failed read says nothing was saved and Try again reads again', async () => {
  const source = fakeSource({ read: new CalendarError(500) });
  const { container, text, $, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.calendar.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal($('[data-panel="entries"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.read, 2);
  await unmount();
});

test('no permission: a 403 is the no-permission state and offers no controls', async () => {
  const { text, $, unmount } = await mount(fakeSource({ read: new CalendarError(403) }), { modules: READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.calendar.module)));
  assert.equal($('[data-panel="entries"]'), null);
  assert.equal($('[data-form="add"]'), null);
  await unmount();
});

test('offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ read: new CalendarError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.calendar.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-form="add"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.equal($('[data-entry="e1"] [data-part="title"]').textContent, 'Diwali', 'what we had is still on screen');
  assert.equal($('[data-form="add"]'), null, 'no form while offline');
  assert.equal($('[data-action="edit-entry"]'), null);
  assert.equal($('[data-action="remove-entry"]'), null);
  assert.equal($('[data-part="offline-write"]').textContent, t.calendar.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-form="add"]'));
  await unmount();
});

test('calendarStatus: which state each situation is in', () => {
  const base = { t, calendar: null, failure: null, offline: false, roles: ['principal'], mayWrite: true, onRetry: noop };
  assert.equal(calendarStatus(base).kind, 'loading');
  assert.equal(calendarStatus({ ...base, calendar: CAL }).kind, 'ready');
  assert.equal(calendarStatus({ ...base, calendar: EMPTY }).kind, 'ready', 'a writer can add the first');
  assert.equal(calendarStatus({ ...base, calendar: EMPTY, mayWrite: false }).kind, 'empty');
  assert.equal(calendarStatus({ ...base, calendar: { ...EMPTY, campuses: [] } }).kind, 'empty');
  assert.equal(calendarStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(calendarStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(calendarStatus({ ...base, failure: 0, offline: true }).what, t.calendar.offline);
  assert.equal(calendarStatus({ ...base, failure: 500 }).what, t.calendar.failed);
  assert.equal(calendarStatus({ ...base, failure: 500 }).wrote, 'nothing');
});

// --------------------------------------------- the grant decides, not a role

test('a reader (R) sees the calendar and is offered nothing that writes, whatever their roles are called', async () => {
  const { $, text, unmount } = await mount(fakeSource(), {
    modules: READER,
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'school_admin'] } },
  });
  assert.ok($('[data-entry="e1"]'));
  assert.equal($('[data-form="add"]'), null);
  assert.equal($('[data-action="edit-entry"]'), null);
  assert.equal($('[data-action="remove-entry"]'), null);
  assert.match(text(), new RegExp(t.calendar.readOnly));
  await unmount();
});

test('W and A are offered the controls whatever their roles are called', async () => {
  for (const level of ['W', 'A']) {
    const { $, unmount } = await mount(fakeSource(), {
      modules: [{ key: 'attendance', level }],
      ctx: { user: { id: 'u', name: 'Ravi', roles: ['librarian'] } },
    });
    assert.ok($('[data-form="add"]'), level);
    assert.ok($('[data-action="edit-entry"]'), level);
    assert.equal($('[data-part="read-only"]'), null);
    await unmount();
  }
});

test('the screen carries no role names: permissions are rows', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'calendar', 'CalendarScreen.tsx'), 'utf8');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('the route and the rail agree on the module the API files writing under', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/calendar');
  assert.ok(item, 'in the rail');
  assert.equal(item.module, 'attendance');
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/calendar'/);
  assert.match(routes, /<Gated path="\/calendar">/);
});

// ------------------------------------------------------------- the month

test('the month draws each entry as a coloured chip on every day it covers', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: READER });
  assert.equal($('[data-part="month-label"]').textContent, 'November 2026');
  for (const day of ['2026-11-08', '2026-11-09', '2026-11-10']) {
    assert.equal($(`[data-panel="month"] [data-day="${day}"] [data-chip="holiday"]`).textContent, 'Diwali', day);
  }
  assert.equal($('[data-panel="month"] [data-day="2026-11-11"] [data-chip]'), null, 'and nowhere else');
  assert.match($('[data-panel="month"] [data-day="2026-11-20"] [data-chip]').className, /purple/, 'an exam day is purple');
  assert.equal($('[data-panel="month"] [data-day="2026-11-05"]').dataset.today, 'true');
  assert.deepEqual($$('[data-part="legend"] li').map((n) => n.textContent), ['holiday', 'non_working', 'exam', 'event'].map((k) => t.calendar.kinds[k]));
  await unmount();
});

test('moving month needs no request, and a chosen day lists what is on it', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: READER });
  await click($('[data-action="month-next"]'));
  await settleMotion();
  assert.equal($('[data-part="month-label"]').textContent, 'December 2026');
  assert.equal($('[data-panel="month"] [data-day="2026-12-02"] [data-chip="holiday"]').textContent, 'Sports day');
  assert.equal(source.calls.read, 1, 'the calendar was read whole');
  await click($('[data-panel="month"] [data-day="2026-12-02"] button'));
  assert.equal($('[data-day-entry="e3"]').textContent.includes('Sports day'), true);
  await click($('[data-panel="month"] [data-day="2026-12-03"] button'));
  assert.equal($('[data-part="nothing-on-day"]').textContent, t.calendarsUi.nothingOnDay);
  await click($('[data-action="month-today"]'));
  await settleMotion();
  assert.equal($('[data-part="month-label"]').textContent, 'November 2026');
  await unmount();
});

test('the campus filter narrows the month as well as the list', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: READER });
  await pick($('#calendar-campus'), NORTH.name);
  assert.equal($('[data-panel="month"] [data-day="2026-11-08"] [data-chip]'), null, 'Diwali is the main campus’s');
  await pick($('#calendar-campus'), t.calendar.allCampuses);
  assert.ok($('[data-panel="month"] [data-day="2026-11-08"] [data-chip]'), 'all campuses again');
  await unmount();
});

// ------------------------------------------------------------- filtering

test('one campus can be looked at alone, and an empty campus says so', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: READER });
  await pick($('#calendar-campus'), NORTH.name);
  assert.equal($$('[data-part="entry"]').length, 1);
  assert.equal($('[data-entry="e3"] [data-part="title"]').textContent, 'Sports day');
  await unmount();
  const none = await mount(fakeSource({ read: { ...CAL, entries: [entry()] } }), { modules: READER });
  await pick(none.$('#calendar-campus'), NORTH.name);
  assert.equal(none.$('[data-part="no-entries"]').textContent, t.calendar.filteredEmpty);
  await none.unmount();
});

// ------------------------------------------------------------------ adding

test('an invalid form never reaches the API and says which mistake it is', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await submit($('[data-form="add"]'));
  assert.equal($('[data-part="problem"]').textContent, t.calendar.problems.title);
  await type($('#add-title'), 'Rain day');
  await settleMotion();
  await submit($('[data-form="add"]'));
  assert.equal($('[data-part="problem"]').textContent, t.calendar.problems.start);
  await pickDay($('#add-starts'), '2026-11-10');
  await pickDay($('#add-ends'), '2026-11-09');
  await settleMotion();
  await submit($('[data-form="add"]'));
  assert.equal($('[data-part="problem"]').textContent, t.calendar.problems.order);
  assert.equal(source.calls.create.length, 0);
  await unmount();
});

test('adding sends the campus, kind, trimmed title, optional note and days, then reads the calendar again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await pick($('#add-campus'), NORTH.name);
  await pick($('#add-kind'), t.calendar.kinds.non_working);
  await type($('#add-title'), '  Heavy rain  ');
  await pickDay($('#add-starts'), '2026-11-12');
  await submit($('[data-form="add"]'));
  await settle();
  assert.deepEqual(source.calls.create, [
    { branchId: NORTH.id, kind: 'non_working', title: 'Heavy rain', startsOn: '2026-11-12' },
  ]);
  assert.equal(source.calls.read, 2, 'the list is the server’s, not a guess');
  assert.equal($('[data-part="saved"]').textContent, t.calendar.saved);
  assert.equal($('#add-title').value, '', 'ready for the next');
  assert.equal($('#add-campus').textContent, NORTH.name, 'the campus stays for the next one');
  assert.equal($('#add-starts').dataset.value, '', 'and the days are cleared');

  await type($('#add-title'), 'Sports meet');
  await type($('#add-note'), ' Bring water ');
  await pickDay($('#add-starts'), '2026-12-01');
  await pickDay($('#add-ends'), '2026-12-03');
  await submit($('[data-form="add"]'));
  await settle();
  assert.deepEqual(source.calls.create[1], {
    branchId: NORTH.id,
    kind: 'non_working',
    title: 'Sports meet',
    note: 'Bring water',
    startsOn: '2026-12-01',
    endsOn: '2026-12-03',
  });
  await unmount();
});

test('a refusal is shown in the API’s own words, nothing is claimed saved, and the form keeps what was typed', async () => {
  const said = 'The calendar of a campus can be changed only by a grant that reaches the whole campus.';
  const source = fakeSource({ create: new CalendarError(403, said) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await type($('#add-title'), 'Holiday');
  await pickDay($('#add-starts'), '2026-11-12');
  await submit($('[data-form="add"]'));
  await settle();
  assert.equal($('[data-part="save-error"]').textContent, said);
  assert.equal($('[data-part="saved"]'), null);
  assert.equal($('#add-title').value, 'Holiday');
  assert.equal(source.calls.read, 1, 'nothing changed, so nothing is re-read');
  assert.equal($('[data-action="add-entry"]').disabled, false, 'free to correct and try again');
  await unmount();
});

test('a 500 and a dropped connection each say something true', async () => {
  assert.equal(writeFailure(t, new CalendarError(403, 'No.'), 'x'), 'No.');
  assert.equal(writeFailure(t, new CalendarError(0), 'x'), t.calendar.offlineWrite);
  assert.equal(writeFailure(t, new CalendarError(500), t.calendar.saveFailed), t.calendar.saveFailed);
  assert.equal(writeFailure(t, new Error('boom'), t.calendar.saveFailed), t.calendar.saveFailed);
  assert.match(t.calendar.saveFailed, /Nothing changed/);
  assert.match(t.calendar.removeFailed, /Nothing changed/);

  const source = fakeSource({ create: new CalendarError(500) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await type($('#add-title'), 'Holiday');
  await pickDay($('#add-starts'), '2026-11-12');
  await submit($('[data-form="add"]'));
  await settle();
  assert.equal($('[data-part="save-error"]').textContent, t.calendar.saveFailed);
  await unmount();
});

// ----------------------------------------------------- editing and removing

test('editing sends the changed fields for that entry only; a cleared note is null, an empty end is one day', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-entry="e1"] [data-action="edit-entry"]'));
  await settle();
  assert.equal($('#edit-title').value, 'Diwali');
  assert.equal($('#edit-starts').dataset.value, '2026-11-08');
  assert.equal($('#edit-ends').dataset.value, '2026-11-10');
  assert.equal($('#edit-campus'), null, 'the campus does not change');
  await type($('#edit-title'), 'Deepavali');
  await type($('#edit-note'), '');
  await click($('#edit-ends'));
  await click($('[data-action="clear-date"]'));
  assert.equal($('#edit-ends').dataset.value, '', 'an optional end can be cleared');
  await submit($('[data-form="edit"]'));
  await settle();
  assert.deepEqual(source.calls.update, [
    ['e1', { kind: 'holiday', title: 'Deepavali', note: null, startsOn: '2026-11-08', endsOn: '2026-11-08' }],
  ]);
  assert.equal(source.calls.read, 2);
  await settleMotion();
  assert.equal($('[data-form="edit"]'), null, 'closed once saved');
  await unmount();
});

test('a refused edit stays open with the API’s sentence, and Cancel closes it', async () => {
  const said = 'The entry is at a campus your grants do not reach whole.';
  const { $, unmount } = await mount(fakeSource({ update: new CalendarError(403, said) }), { modules: WRITER });
  await click($('[data-entry="e1"] [data-action="edit-entry"]'));
  await settle();
  await type($('#edit-title'), 'Deepavali');
  await submit($('[data-form="edit"]'));
  await settle();
  assert.equal($('[data-part="save-error"]').textContent, said);
  assert.ok($('[data-form="edit"]'), 'still open to correct');
  await click($('[data-action="cancel-edit"]'));
  await settleMotion();
  assert.equal($('[data-form="edit"]'), null);
  await unmount();
});

test('removing asks first by name, and Keep it sends nothing', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-entry="e1"] [data-action="remove-entry"]'));
  await settle();
  assert.ok($('[data-part="remove-ask"]').textContent.includes(t.calendar.removeAsk('Diwali')));
  await click($('[data-action="keep-entry"]'));
  await settleMotion();
  assert.equal($('[data-part="remove-ask"]'), null);
  assert.deepEqual(source.calls.remove, []);
  await unmount();
});

test('confirming removes that entry and reads the calendar again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-entry="e2"] [data-action="remove-entry"]'));
  await settle();
  await click($('[data-action="confirm-remove"]'));
  await settle();
  assert.deepEqual(source.calls.remove, ['e2']);
  assert.equal(source.calls.read, 2);
  await unmount();
});

test('a failed removal says nothing changed, in the API’s words when it has them', async () => {
  const source = fakeSource({ remove: new CalendarError(500) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-entry="e1"] [data-action="remove-entry"]'));
  await settle();
  await click($('[data-action="confirm-remove"]'));
  await settle();
  assert.equal($('[data-part="remove-error"]').textContent, t.calendar.removeFailed);
  assert.equal(source.calls.read, 1);
  assert.ok($('[data-entry="e1"]'), 'still on the calendar');
  await unmount();

  const refused = fakeSource({ remove: new CalendarError(403, 'Not at your campus.') });
  const second = await mount(refused, { modules: WRITER });
  await click(second.$('[data-entry="e1"] [data-action="remove-entry"]'));
  await settle();
  await click(second.$('[data-action="confirm-remove"]'));
  await settle();
  assert.equal(second.$('[data-part="remove-error"]').textContent, 'Not at your campus.');
  await second.unmount();
});

// ----------------------------------------------------------------- source

test('the API source asks for the right routes, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, CAL);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
    DELETE: async (...a) => (seen.push(['DELETE', ...a]), next),
  };
  const source = apiCalendarSource(client);
  assert.deepEqual(await source.read(), CAL);
  await source.create({ branchId: 'b', kind: 'event', title: 'x', startsOn: '2026-11-01' });
  await source.update('e1', { title: 'y' });
  next = { data: undefined, error: undefined, response: { ok: true, status: 204 } };
  await source.remove('e1');
  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['GET', '/v1/calendar'],
      ['POST', '/v1/calendar'],
      ['PATCH', '/v1/calendar/{entryId}'],
      ['DELETE', '/v1/calendar/{entryId}'],
    ],
  );
  assert.deepEqual(seen[2][2].params.path, { entryId: 'e1' });

  next = reply(403, { message: ['Nope', 'Really'] });
  await assert.rejects(source.read(), (e) => e instanceof CalendarError && e.status === 403);
  await assert.rejects(
    source.create({ branchId: 'b', kind: 'event', title: 'x', startsOn: '2026-11-01' }),
    (e) => e.status === 403 && e.said === 'Nope. Really',
  );
  await assert.rejects(source.remove('e1'), (e) => e.status === 403);
  const down = apiCalendarSource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.read(), (e) => e instanceof CalendarError && e.status === 0);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the whole screen is in Hindi, months and kinds included', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.calendar.title));
  assert.equal($('[data-entry="e1"] [data-part="kind"]').textContent, hi.calendar.kinds.holiday);
  assert.match($('[data-panel="entries"] [data-month]').querySelector('h2').textContent, /[ऀ-ॿ]/);
  assert.match($('[data-part="month-label"]').textContent, /[ऀ-ॿ]/, 'the month above the grid too');
  await submit($('[data-form="add"]'));
  assert.equal($('[data-part="problem"]').textContent, hi.calendar.problems.title);
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').calendar;
  const hi = stringsFor('hi').calendar;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'calendar');
  assert.match(hi.title, /[ऀ-ॿ]/);
  assert.match(stringsFor('hi').nav.items['School calendar'], /[ऀ-ॿ]/);
  assert.equal(stringsFor('en').nav.items['School calendar'], 'School calendar');
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'calendar', 'CalendarScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|setTimeout\(|requestAnimationFrame/.test(src));
});
