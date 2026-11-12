import test from 'node:test';
import { isSelectTrigger, optionsOf, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Facilities and hostel (S4-WEB-04): the console's half of S4-API-05.
 *
 * Held here: the five states on each of the three tabs and the two languages;
 * that a person sees only the tabs their cells allow, and above all that a
 * person without the hostel cell never even asks for the bed grid (who is in
 * which bed is child-safety data); that the controls follow the level a person
 * holds and never the name of their role; that allotting, vacating, raising,
 * assigning, closing, booking and cancelling send the right request and show
 * the API's own sentence when it refuses (a bed already taken, a pupil already
 * housed, a time already booked, a bed vacated twice).
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/facilities',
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
const { FacilitiesScreen, sectionStatus, writeFailure } = await import('../dist-test/facilities/FacilitiesScreen.js');
const { initials, fitsBlock, bedLabels, instantOf, isActive, span } = await import('../dist-test/facilities/facilities.js');
const { apiFacilitiesSource, FacilitiesError } = await import('../dist-test/facilities/facilities.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const bed = (over = {}) => ({ id: 'bed-1', label: 'B1', status: 'active', state: 'free', occupant: null, ...over });
const GRID = {
  totals: { beds: 4, occupied: 1, free: 2, maintenance: 1 },
  blocks: [
    {
      id: 'blk-1',
      branchId: 'branch-main',
      name: 'Boys block A',
      kind: 'boys',
      rooms: [
        {
          id: 'room-101',
          label: '101',
          floor: 1,
          inMaintenance: false,
          beds: [
            bed({
              id: 'bed-1',
              label: 'B1',
              state: 'occupied',
              occupant: { allotmentId: 'al-1', studentId: 's-1', name: 'Rohan Verma', label: 'Grade 8 A', allottedOn: '2026-10-01' },
            }),
            bed({ id: 'bed-2', label: 'B2' }),
            bed({ id: 'bed-3', label: 'B3', status: 'retired', state: 'retired' }),
          ],
        },
        {
          id: 'room-102',
          label: '102',
          floor: 1,
          inMaintenance: true,
          beds: [bed({ id: 'bed-4', label: 'C1', state: 'maintenance' })],
        },
      ],
    },
  ],
};
const EMPTY_GRID = { totals: { beds: 0, occupied: 0, free: 0, maintenance: 0 }, blocks: [] };

const ticket = (over = {}) => ({
  id: 'tk-1',
  branchId: 'branch-main',
  targetKind: 'room',
  targetId: 'room-102',
  targetLabel: 'Boys block A / 102',
  title: 'Ceiling fan will not start',
  detail: null,
  priority: 'urgent',
  closesRoom: true,
  status: 'open',
  assignedStaffId: null,
  assignedStaffName: null,
  resolution: null,
  raisedAt: '2026-10-28T04:00:00.000Z',
  closedAt: null,
  ...over,
});
const SPACE = { id: 'sp-1', branchId: 'branch-main', name: 'Auditorium', kind: 'Hall', capacity: 400, bookable: true, upcomingBookings: 1 };
const MAINT = {
  overview: { openTickets: 2, urgentTickets: 1, roomsInMaintenance: 1, spaces: 1, upcomingBookings: 1 },
  tickets: { items: [ticket(), ticket({ id: 'tk-2', title: 'Projector bulb', priority: 'low', closesRoom: false, targetKind: 'space', targetLabel: 'Auditorium', status: 'assigned', assignedStaffName: 'R. Iyer' })], total: 2 },
  rooms: [{ id: 'room-101', branchId: 'branch-main', label: 'Boys block A / 101' }, { id: 'room-102', branchId: 'branch-main', label: 'Boys block A / 102' }],
  spaces: [SPACE],
};
const EMPTY_MAINT = { overview: { openTickets: 0, urgentTickets: 0, roomsInMaintenance: 0, spaces: 0, upcomingBookings: 0 }, tickets: { items: [], total: 0 }, rooms: [], spaces: [] };
const booking = (over = {}) => ({
  id: 'bk-1',
  branchId: 'branch-main',
  spaceId: 'sp-1',
  spaceName: 'Auditorium',
  startsAt: '2026-10-30T04:30:00.000Z',
  endsAt: '2026-10-30T06:30:00.000Z',
  purpose: 'Annual day rehearsal',
  status: 'booked',
  bookedBy: 'Principal',
  ...over,
});
const SPACES = { spaces: [SPACE, { ...SPACE, id: 'sp-2', name: 'Old store', kind: null, capacity: null, bookable: false, upcomingBookings: 0 }], bookings: [booking()] };
const EMPTY_SPACES = { spaces: [], bookings: [] };

const PUPILS = [
  { id: 's-2', name: 'Arjun Rao', admissionNo: 'ADM-2', label: 'Grade 8 A', gender: 'male', branchId: 'branch-main', allotted: false },
  { id: 's-3', name: 'Ishita Sharma', admissionNo: 'ADM-3', label: 'Grade 8 B', gender: 'female', branchId: 'branch-main', allotted: false },
  { id: 's-4', name: 'Blank Gender', admissionNo: 'ADM-4', label: null, gender: null, branchId: 'branch-main', allotted: false },
];

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { grid: 0, pupils: [], addBlock: [], addRoom: [], allot: [], vacate: [], maintenance: [], tickets: [], staff: [], raise: [], assign: [], close: [], spaces: 0, addSpace: [], book: [], cancel: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async grid() {
      calls.grid += 1;
      fail('grid');
      return over.grid ?? GRID;
    },
    async pupils(q) {
      calls.pupils.push(q);
      fail('pupils');
      return over.pupils ?? PUPILS;
    },
    async addBlock(d) {
      calls.addBlock.push(d);
      fail('addBlock');
      return { id: 'blk-new', branchId: d.branchId, name: d.name, kind: d.kind, rooms: [] };
    },
    async addRoom(blockId, d) {
      calls.addRoom.push([blockId, d]);
      fail('addRoom');
      return { id: 'room-new', label: d.label, floor: d.floor, inMaintenance: false, beds: [] };
    },
    async allot(bedId, studentId) {
      calls.allot.push([bedId, studentId]);
      fail('allot');
      return { id: 'al-new', branchId: 'branch-main', bedId, bedLabel: 'Boys block A / 101 / B2', studentId, studentName: 'Arjun Rao', allottedOn: '2026-10-28', vacatedOn: null, vacateNote: null };
    },
    async vacate(id, note) {
      calls.vacate.push([id, note]);
      fail('vacate');
      return { id, branchId: 'branch-main', bedId: 'bed-1', bedLabel: 'Boys block A / 101 / B1', studentId: 's-1', studentName: 'Rohan Verma', allottedOn: '2026-10-01', vacatedOn: '2026-10-28', vacateNote: note || null };
    },
    async maintenance(filter) {
      calls.maintenance.push(filter);
      fail('maintenance');
      return over.maintenance ?? MAINT;
    },
    async tickets(filter) {
      calls.tickets.push(filter);
      return { items: filter === 'closed' ? [ticket({ id: 'tk-9', status: 'closed', resolution: 'Capacitor replaced', closesRoom: true })] : MAINT.tickets.items, total: 1 };
    },
    async staff(q) {
      calls.staff.push(q);
      fail('staff');
      return over.staff ?? [{ id: 'f-1', displayName: 'R. Iyer', staffCode: 'EMP-9', branchId: 'branch-main' }];
    },
    async raise(d) {
      calls.raise.push(d);
      fail('raise');
      return ticket({ id: 'tk-new', title: d.title });
    },
    async assign(id, staffId) {
      calls.assign.push([id, staffId]);
      fail('assign');
      return ticket({ id, status: 'assigned', assignedStaffName: 'R. Iyer' });
    },
    async close(id, resolution) {
      calls.close.push([id, resolution]);
      fail('close');
      return ticket({ id, status: 'closed', resolution });
    },
    async spaces() {
      calls.spaces += 1;
      fail('spaces');
      return over.spaces ?? SPACES;
    },
    async addSpace(d) {
      calls.addSpace.push(d);
      fail('addSpace');
      return { ...SPACE, id: 'sp-new', name: d.name };
    },
    async book(d) {
      calls.book.push(d);
      fail('book');
      return booking({ id: 'bk-new', purpose: d.purpose });
    },
    async cancelBooking(id) {
      calls.cancel.push(id);
      fail('cancel');
      return booking({ id, status: 'cancelled' });
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, 330))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(FacilitiesScreen, { source }));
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

const WARDEN = [{ key: 'hostel', level: 'W' }];
const HOSTEL_READER = [{ key: 'hostel', level: 'R' }];
const ESTATES = [{ key: 'facilities', level: 'A' }];
const TEACHER = [{ key: 'facilities', level: 'W' }];
const FAC_READER = [{ key: 'facilities', level: 'R' }];
const BOTH = [{ key: 'hostel', level: 'A' }, { key: 'facilities', level: 'A' }];

const tabs = ($$) => $$('[data-tab]').map((b) => b.dataset.tab);
const openTab = async ($, name) => {
  await click($(`[data-tab="${name}"]`));
  await settleMotion();
  await settle();
};

// ------------------------------------------------------------- helpers

test('initials, fit, bed labels, instants, and a booking span', () => {
  assert.equal(initials('Rohan Verma'), 'RV');
  assert.equal(initials('Meera'), 'M');
  assert.equal(initials('  '), '');
  assert.equal(fitsBlock('boys', 'Male'), true);
  assert.equal(fitsBlock('boys', 'female'), false);
  assert.equal(fitsBlock('girls', 'F'), true);
  assert.equal(fitsBlock('girls', null), false, 'no gender recorded fits no single-gender block');
  assert.equal(fitsBlock('mixed', null), true);
  assert.deepEqual(bedLabels(3), ['B1', 'B2', 'B3']);
  assert.deepEqual(bedLabels(0), []);
  assert.equal(bedLabels(100).length, 40);
  assert.equal(instantOf('2026-10-30', '10:00'), new Date('2026-10-30T10:00:00').toISOString());
  assert.equal(instantOf('', '10:00'), null);
  assert.equal(instantOf('2026-10-30', '25'), null);
  assert.equal(isActive({ status: 'open' }), true);
  assert.equal(isActive({ status: 'closed' }), false);
  assert.match(span(booking(), 'en'), /–/);
});

test('sectionStatus: which state each situation is in', () => {
  const base = { t, loaded: false, empty: false, failure: null, offline: false, roles: ['principal'], moduleName: 'hostel', emptyWhat: 'none', emptyNote: 'note', onRetry: noop };
  assert.equal(sectionStatus(base).kind, 'loading');
  assert.equal(sectionStatus({ ...base, loaded: true }).kind, 'ready');
  assert.equal(sectionStatus({ ...base, loaded: true, empty: true }).kind, 'empty');
  assert.equal(sectionStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(sectionStatus({ ...base, failure: 403 }).module, 'hostel');
  assert.equal(sectionStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(sectionStatus({ ...base, failure: 0, offline: true }).what, t.facilities.offline);
  assert.equal(sectionStatus({ ...base, failure: 500 }).wrote, 'nothing');
  assert.equal(writeFailure(t, new FacilitiesError(409, 'Bed is already allotted.')), 'Bed is already allotted.');
  assert.equal(writeFailure(t, new FacilitiesError(0)), t.facilities.offlineWrite);
  assert.equal(writeFailure(t, new FacilitiesError(500)), t.facilities.actionFailed);
});

// ---------------------------------------------------- child safety: tabs

test('a warden holding only hostel sees the hostel tab and nothing else', async () => {
  const source = fakeSource();
  const { $$, $, unmount } = await mount(source, { modules: WARDEN });
  assert.deepEqual(tabs($$), ['hostel']);
  assert.ok($('[data-panel="grid"]'));
  assert.equal(source.calls.maintenance.length, 0, 'the maintenance half is never asked for');
  assert.equal(source.calls.spaces, 0);
  await unmount();
});

test('an estates role holding only facilities never asks for the bed grid', async () => {
  const source = fakeSource();
  const { $$, $, text, unmount } = await mount(source, { modules: ESTATES });
  assert.deepEqual(tabs($$), ['maintenance', 'spaces']);
  assert.equal(source.calls.grid, 0, 'who is in which bed is never requested without the hostel cell');
  assert.equal($('[data-panel="grid"]'), null);
  assert.ok($('[data-panel="tickets"]'));
  assert.ok(!text().includes('Rohan Verma'));
  await openTab($, 'spaces');
  assert.equal(source.calls.grid, 0);
  await unmount();
});

test('someone holding both sees all three tabs; someone holding neither gets the no-permission state', async () => {
  const both = await mount(fakeSource(), { modules: BOTH });
  assert.deepEqual(tabs(both.$$), ['hostel', 'maintenance', 'spaces']);
  await both.unmount();

  const source = fakeSource();
  const none = await mount(source, { modules: [{ key: 'attendance', level: 'R' }] });
  assert.match(none.text(), new RegExp(t.states.cannotOpen(t.facilities.module)));
  assert.deepEqual(tabs(none.$$), []);
  assert.equal(source.calls.grid + source.calls.maintenance.length + source.calls.spaces, 0, 'nothing is asked for');
  await none.unmount();
});

// -------------------------------------------------------- hostel: states

test('hostel loading: the skeleton mirrors the cards and nothing is offered', async () => {
  let release;
  const source = { ...fakeSource(), grid: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: WARDEN });
  assert.ok($('[data-part="skeleton"]'));
  assert.equal($('[data-panel="grid"]'), null);
  await act(async () => release(GRID));
  await settle();
  assert.ok($('[data-panel="grid"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('hostel ready: the stats, the beds in their four states and the occupant', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WARDEN });
  assert.equal($('[data-stat="beds"] [data-part="value"]').textContent, '4');
  assert.equal($('[data-stat="occupied"] [data-part="value"]').textContent, '1');
  assert.equal($('[data-stat="maintenance"] [data-part="value"]').textContent, '1');
  assert.equal($('[data-bed="bed-1"]').dataset.state, 'occupied');
  assert.equal($('[data-bed="bed-1"] [data-part="initials"]').textContent, 'RV');
  assert.equal($('[data-bed="bed-2"]').dataset.state, 'free');
  assert.equal($('[data-bed="bed-3"]').dataset.state, 'retired');
  assert.equal($('[data-bed="bed-3"]').disabled, true);
  assert.equal($('[data-bed="bed-4"]').dataset.state, 'maintenance');
  assert.equal($('[data-room="room-102"]').dataset.inMaintenance, 'true');
  assert.ok($('[data-room="room-102"] [data-part="room-maintenance"]'));
  assert.match($('[data-bed="bed-1"]').getAttribute('aria-label'), /Rohan Verma/);
  assert.equal($$('[data-part="legend"] li').length, 4);
  assert.ok($('[data-part="child-safety"]'));
  await unmount();
});

test('hostel empty: a hostel with no blocks says so; the warden can add one, the reader cannot', async () => {
  const reader = await mount(fakeSource({ grid: EMPTY_GRID }), { modules: HOSTEL_READER });
  assert.match(reader.text(), new RegExp(t.facilities.hostel.empty));
  assert.equal(reader.$('[data-action="block-open"]'), null);
  await reader.unmount();

  const warden = await mount(fakeSource({ grid: EMPTY_GRID }), { modules: WARDEN });
  assert.ok(warden.$('[data-part="no-blocks"]'), 'the grid frame with its own empty line');
  assert.ok(warden.$('[data-action="block-open"]'));
  await warden.unmount();
});

test('hostel error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ grid: new FacilitiesError(500) });
  const { container, text, $, unmount } = await mount(source, { modules: WARDEN });
  assert.match(text(), new RegExp(t.facilities.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal($('[data-panel="grid"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.grid, 2);
  await unmount();
});

test('hostel no permission: a 403 is the no-permission state, with no beds drawn', async () => {
  const { text, $, unmount } = await mount(fakeSource({ grid: new FacilitiesError(403) }), { modules: HOSTEL_READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.facilities.hostelModule)));
  assert.equal($('[data-panel="grid"]'), null);
  assert.ok(!text().includes('Rohan Verma'));
  await unmount();
});

test('hostel offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ grid: new FacilitiesError(0) }), { modules: WARDEN });
  assert.match(failed.text(), new RegExp(t.facilities.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: WARDEN });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="block-open"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.ok($('[data-bed="bed-1"]'), 'what we had is still on screen');
  for (const action of ['block-open', 'room-open']) assert.equal($(`[data-action="${action}"]`), null, action);
  assert.equal($('[data-part="offline-write"]').textContent, t.facilities.offlineWrite);
  await click($('[data-bed="bed-2"]'));
  assert.equal($('[data-form="allot"]'), null, 'no allotting offline');
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="block-open"]'));
  await unmount();
});

// ----------------------------------------------------- hostel: allotting

const pick = async ($, id) => {
  await click($(`[data-bed="${id}"]`));
  await settleMotion();
};
const findPupil = async ($, q) => {
  await type($('[data-form="allot"] input'), q);
  await settleSearch();
};

test('allotting: tap a free bed, find a pupil, send that bed and pupil, then read the grid again', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: WARDEN });
  await pick($, 'bed-2');
  assert.equal($('[data-panel="bed"]').dataset.bedState, 'free');
  assert.equal($('[data-action="allot-confirm"]').disabled, true);
  await findPupil($, 'ar');
  assert.deepEqual(source.calls.pupils, ['ar']);
  await click($('[data-pupil="s-2"]'));
  assert.equal($('[data-action="allot-confirm"]').disabled, false);
  await submit($('[data-form="allot"]'));
  await settle();
  assert.deepEqual(source.calls.allot, [['bed-2', 's-2']]);
  assert.equal(source.calls.grid, 2, 'the grid is read again');
  assert.ok(text().includes(t.facilities.hostel.allotted('Arjun Rao', 'Boys block A / 101 / B2')));
  await settleMotion();
  assert.ok(!$('[data-panel="bed"]'), 'the panel closes');
  await unmount();
});

test('a pupil who does not fit a boys block is listed but cannot be chosen', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: WARDEN });
  await pick($, 'bed-2');
  await findPupil($, 'ar');
  assert.equal($('[data-pupil="s-2"]').disabled, false);
  assert.equal($('[data-pupil="s-3"]').dataset.fits, 'false');
  assert.equal($('[data-pupil="s-3"]').disabled, true);
  assert.equal($('[data-pupil="s-4"]').disabled, true, 'no gender recorded');
  assert.match($('[data-pupil="s-3"]').textContent, new RegExp(t.facilities.hostel.wrongBlock));
  await unmount();
});

test('a bed already taken, or a pupil already housed, shows the API’s own sentence and keeps the panel open', async () => {
  const taken = new FacilitiesError(409, 'Bed Boys block A / 101 / B2 is already allotted.');
  const source = fakeSource({ allot: taken });
  const { $, unmount } = await mount(source, { modules: WARDEN });
  await pick($, 'bed-2');
  await findPupil($, 'ar');
  await click($('[data-pupil="s-2"]'));
  await submit($('[data-form="allot"]'));
  await settle();
  assert.equal($('[data-part="allot-error"]').textContent, taken.said);
  assert.ok($('[data-form="allot"]'), 'still open');
  assert.equal(source.calls.grid, 1, 'no re-read after a refusal');

  const housed = new FacilitiesError(409, 'Arjun Rao already holds bed Boys block A / 101 / B3.');
  const source2 = fakeSource({ allot: housed });
  const second = await mount(source2, { modules: WARDEN });
  await pick(second.$, 'bed-2');
  await findPupil(second.$, 'ar');
  await click(second.$('[data-pupil="s-2"]'));
  await submit(second.$('[data-form="allot"]'));
  await settle();
  assert.equal(second.$('[data-part="allot-error"]').textContent, housed.said);
  await second.unmount();
  await unmount();
});

test('a dropped connection while allotting says it needs one; a pupil search with no match says so', async () => {
  const { $, unmount } = await mount(fakeSource({ allot: new FacilitiesError(0), pupils: [] }), { modules: WARDEN });
  await pick($, 'bed-2');
  await findPupil($, 'zz');
  assert.ok($('[data-part="no-pupils"]'));
  await unmount();

  const drop = await mount(fakeSource({ allot: new FacilitiesError(0) }), { modules: WARDEN });
  await pick(drop.$, 'bed-2');
  await findPupil(drop.$, 'ar');
  await click(drop.$('[data-pupil="s-2"]'));
  await submit(drop.$('[data-form="allot"]'));
  await settle();
  assert.equal(drop.$('[data-part="allot-error"]').textContent, t.facilities.offlineWrite);
  await drop.unmount();
});

test('a bed in a room under maintenance explains itself and offers no allotting', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: WARDEN });
  await pick($, 'bed-4');
  assert.equal($('[data-panel="bed"]').dataset.bedState, 'maintenance');
  assert.equal($('[data-part="bed-maintenance"]').textContent, t.facilities.hostel.roomClosed);
  assert.equal($('[data-form="allot"]'), null);
  await unmount();
});

// ------------------------------------------------------ hostel: vacating

test('vacating: an occupied bed names its occupant; Keep sends nothing; confirming sends the allotment and the note', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: WARDEN });
  await pick($, 'bed-1');
  assert.equal($('[data-part="occupant-name"]').textContent, 'Rohan Verma · Grade 8 A');
  await click($('[data-action="vacate-open"]'));
  assert.ok($('[data-form="vacate"]').closest('[role="dialog"]'), 'the vacate form opens in a dialog, not under the page');
  await settleMotion();
  assert.ok($('[data-form="vacate"]'));
  await click($('[data-action="vacate-keep"]'));
  await settleMotion();
  assert.equal(source.calls.vacate.length, 0);

  await click($('[data-action="vacate-open"]'));
  await settleMotion();
  await type($('[data-form="vacate"] input'), 'Moved to day scholar');
  await submit($('[data-form="vacate"]'));
  await settle();
  assert.deepEqual(source.calls.vacate, [['al-1', 'Moved to day scholar']]);
  assert.equal(source.calls.grid, 2);
  assert.match(text(), new RegExp(t.facilities.hostel.vacated('Rohan Verma')));
  await unmount();
});

test('vacating twice: the API refuses and its sentence is shown, nothing re-read', async () => {
  const said = 'This bed was already vacated on 2026-10-28.';
  const source = fakeSource({ vacate: new FacilitiesError(409, said) });
  const { $, unmount } = await mount(source, { modules: WARDEN });
  await pick($, 'bed-1');
  await click($('[data-action="vacate-open"]'));
  await settleMotion();
  await submit($('[data-form="vacate"]'));
  await settle();
  assert.equal($('[data-part="vacate-error"]').textContent, said);
  assert.equal(source.calls.grid, 1);
  await unmount();
});

test('a hostel reader sees who is in a bed but is offered nothing that writes, whatever their roles are called', async () => {
  const { $, text, unmount } = await mount(fakeSource(), {
    modules: HOSTEL_READER,
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'warden'] } },
  });
  await pick($, 'bed-1');
  assert.equal($('[data-part="occupant-name"]').textContent, 'Rohan Verma · Grade 8 A');
  for (const action of ['vacate-open', 'block-open', 'room-open']) assert.equal($(`[data-action="${action}"]`), null, action);
  await pick($, 'bed-2');
  assert.equal($('[data-form="allot"]'), null);
  assert.match(text(), new RegExp(t.facilities.readOnly));
  await unmount();
});

test('adding a block sends the campus, name and kind; adding a room sends its label, floor and bed labels', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WARDEN });
  await click($('[data-action="block-open"]'));
  assert.ok($('[data-form="block"]').closest('[role="dialog"]'), 'the block form opens in a dialog, not under the page');
  await type($('#block-name'), 'Girls block B');
  await type($('#block-kind'), 'girls');
  await submit($('[data-form="block"]'));
  await settle();
  assert.equal(source.calls.addBlock.length, 1);
  assert.deepEqual(
    { name: source.calls.addBlock[0].name, kind: source.calls.addBlock[0].kind, branch: Boolean(source.calls.addBlock[0].branchId) },
    { name: 'Girls block B', kind: 'girls', branch: true },
  );
  assert.equal(source.calls.grid, 2);

  await click($('[data-block="blk-1"] [data-action="room-open"]'));
  assert.ok($('[data-form="room"]').closest('[role="dialog"]'), 'the room form opens in a dialog, not under the page');
  await settleMotion();
  await type($('[data-form="room"] input'), '103');
  const [, floor, beds] = [...$('[data-form="room"]').querySelectorAll('input')];
  await type(floor, '2');
  await type(beds, '3');
  await submit($('[data-form="room"]'));
  await settle();
  assert.deepEqual(source.calls.addRoom, [['blk-1', { label: '103', floor: 2, beds: ['B1', 'B2', 'B3'] }]]);
  await unmount();
});

// ------------------------------------------------------------ maintenance

test('maintenance ready: the stats and the jobs with their priority, status, who has it and the closed room', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ESTATES });
  assert.equal($('[data-stat="open"] [data-part="value"]').textContent, '2');
  assert.equal($('[data-stat="urgent"] [data-part="value"]').textContent, '1');
  assert.equal($('[data-stat="closed-rooms"] [data-part="value"]').textContent, '1');
  const first = $('[data-ticket="tk-1"]');
  assert.equal(first.querySelector('[data-part="title"]').textContent, 'Ceiling fan will not start');
  assert.equal(first.querySelector('[data-part="target"]').textContent, 'Boys block A / 102');
  assert.equal(first.querySelector('[data-part="priority"]').textContent, t.facilities.maintenance.priority.urgent);
  assert.ok(first.querySelector('[data-part="closes-room"]'));
  assert.match($('[data-ticket="tk-2"] [data-part="target"]').textContent, /R\. Iyer/);
  await unmount();
});

test('maintenance loading, empty, error, no permission and offline', async () => {
  let release;
  const loading = await mount({ ...fakeSource(), maintenance: () => new Promise((r) => (release = r)) }, { modules: ESTATES });
  assert.ok(loading.$('[data-part="skeleton"]'));
  await act(async () => release(MAINT));
  await settle();
  assert.ok(loading.$('[data-panel="tickets"]'));
  await loading.unmount();

  const empty = await mount(fakeSource({ maintenance: EMPTY_MAINT }), { modules: FAC_READER });
  assert.match(empty.text(), new RegExp(t.facilities.maintenance.empty));
  await empty.unmount();

  const source = fakeSource({ maintenance: new FacilitiesError(500) });
  const error = await mount(source, { modules: ESTATES });
  assert.match(error.text(), new RegExp(t.facilities.failed));
  await click([...error.container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.maintenance.length, 2);
  await error.unmount();

  const denied = await mount(fakeSource({ maintenance: new FacilitiesError(403) }), { modules: FAC_READER });
  assert.match(denied.text(), new RegExp(t.states.cannotOpen(t.facilities.facilitiesModule)));
  await denied.unmount();

  online = false;
  const off = await mount(fakeSource({ maintenance: new FacilitiesError(0) }), { modules: ESTATES });
  assert.match(off.text(), new RegExp(t.facilities.offline));
  await off.unmount();
  online = true;
});

test('the job filter asks for that filter and shows only what comes back', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: ESTATES });
  await click($('[data-filter="closed"]'));
  await settle();
  assert.deepEqual(source.calls.tickets, ['closed']);
  assert.ok($('[data-ticket="tk-9"]'));
  assert.equal($('[data-ticket="tk-1"]'), null);
  assert.equal($('[data-ticket="tk-9"] [data-part="resolution"]').textContent, t.facilities.maintenance.resolution('Capacitor replaced'));
  assert.equal($('[data-ticket="tk-9"] [data-action="assign-open"]'), null, 'a closed job offers nothing');
  await unmount();
});

test('raising a job on a room sends the room, the title, the priority and closesRoom', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: TEACHER });
  await click($('[data-action="raise-open"]'));
  assert.ok($('[data-form="raise"]').closest('[role="dialog"]'), 'the raise form opens in a dialog, not under the page');
  await settleMotion();
  assert.equal($('#raise-closes'), null, 'closing is offered only for a room');
  await type($('#raise-target'), 'room:room-101');
  assert.ok($('#raise-closes'));
  await type($('#raise-title'), 'Water leak');
  await type($('#raise-priority'), 'urgent');
  await click($('#raise-closes'));
  await submit($('[data-form="raise"]'));
  await settle();
  assert.deepEqual(source.calls.raise, [
    { target: { kind: 'room', id: 'room-101' }, title: 'Water leak', priority: 'urgent', closesRoom: true },
  ]);
  assert.equal(source.calls.maintenance.length, 2);
  assert.match(text(), new RegExp(t.facilities.maintenance.raised('Water leak')));
  await unmount();
});

test('a job on a space cannot close a room, and a refusal shows the API’s sentence', async () => {
  const source = fakeSource({ raise: new FacilitiesError(403, 'Not permitted at this campus.') });
  const { $, unmount } = await mount(source, { modules: TEACHER });
  await click($('[data-action="raise-open"]'));
  await settleMotion();
  await type($('#raise-target'), 'space:sp-1');
  assert.equal($('#raise-closes'), null);
  await type($('#raise-title'), 'Projector broken');
  await submit($('[data-form="raise"]'));
  await settle();
  assert.equal(source.calls.raise[0].closesRoom, false);
  assert.equal($('[data-part="raise-error"]').textContent, 'Not permitted at this campus.');
  await unmount();
});

test('only facilities A assigns or closes: W raises but is offered neither', async () => {
  const w = await mount(fakeSource(), { modules: TEACHER });
  assert.ok(w.$('[data-action="raise-open"]'));
  assert.equal(w.$('[data-action="assign-open"]'), null);
  assert.equal(w.$('[data-action="close-open"]'), null);
  await w.unmount();

  const r = await mount(fakeSource(), { modules: FAC_READER });
  assert.equal(r.$('[data-action="raise-open"]'), null);
  assert.match(r.text(), new RegExp(t.facilities.readOnly));
  await r.unmount();

  const a = await mount(fakeSource(), { modules: ESTATES });
  assert.ok(a.$('[data-ticket="tk-1"] [data-action="assign-open"]'));
  assert.ok(a.$('[data-ticket="tk-1"] [data-action="close-open"]'));
  await a.unmount();
});

test('assigning: search the staff, pick one, send that job and person', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: ESTATES });
  await click($('[data-ticket="tk-1"] [data-action="assign-open"]'));
  assert.ok($('[data-part="assign-ask"]').closest('[role="dialog"]'), 'the assign panel opens in a dialog, not under the page');
  await settleMotion();
  assert.equal($('[data-action="assign-confirm"]').disabled, true);
  await type($('[data-part="assign-ask"] input'), 'iy');
  await settleSearch();
  assert.deepEqual(source.calls.staff, ['iy']);
  await click($('[data-staff="f-1"]'));
  await click($('[data-action="assign-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.assign, [['tk-1', 'f-1']]);
  assert.match(text(), new RegExp(t.facilities.maintenance.assigned('R. Iyer')));
  await unmount();
});

test('closing needs three characters, sends them trimmed, and a second close shows the API’s refusal', async () => {
  const source = fakeSource({ close: new FacilitiesError(409, 'This job was already closed.') });
  const { $, unmount } = await mount(source, { modules: ESTATES });
  await click($('[data-ticket="tk-1"] [data-action="close-open"]'));
  assert.ok($('[data-part="close-ask"]').closest('[role="dialog"]'), 'the close panel opens in a dialog, not under the page');
  await settleMotion();
  await type($('[data-part="close-ask"] input'), 'ok');
  assert.equal($('[data-action="close-confirm"]').disabled, true);
  await type($('[data-part="close-ask"] input'), '  Capacitor replaced ');
  await submit($('[data-part="close-ask"]'));
  await settle();
  assert.deepEqual(source.calls.close, [['tk-1', 'Capacitor replaced']]);
  assert.equal($('[data-part="ticket-error"]').textContent, 'This job was already closed.');
  assert.equal(source.calls.maintenance.length, 1, 'no re-read after a refusal');
  await unmount();
});

// ----------------------------------------------------------------- spaces

test('spaces ready: the spaces with capacity and bookings ahead, and the bookings with their time', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ESTATES });
  await openTab($, 'spaces');
  assert.equal($('[data-space="sp-1"] [data-part="name"]').textContent, 'Auditorium');
  assert.equal($('[data-space="sp-1"] [data-part="upcoming"]').textContent, t.facilities.spaces.upcoming(1));
  assert.match($('[data-space="sp-1"]').textContent, /Hall · Holds 400/);
  assert.ok($('[data-space="sp-2"] [data-part="not-bookable"]'));
  assert.equal($('[data-booking="bk-1"] [data-part="purpose"]').textContent, 'Annual day rehearsal');
  assert.match($('[data-booking="bk-1"] [data-part="when"]').textContent, /Auditorium · /);
  await unmount();
});

test('spaces loading, empty, error, no permission and offline', async () => {
  const states = [
    [EMPTY_SPACES, FAC_READER, t.facilities.spaces.empty],
  ];
  let release;
  const loading = await mount({ ...fakeSource(), spaces: () => new Promise((r) => (release = r)) }, { modules: ESTATES });
  await openTab(loading.$, 'spaces');
  assert.ok(loading.$('[data-part="skeleton"]'));
  await act(async () => release(SPACES));
  await settle();
  assert.ok(loading.$('[data-panel="spaces"]'));
  await loading.unmount();

  for (const [data, modules, text] of states) {
    const m = await mount(fakeSource({ spaces: data }), { modules });
    await openTab(m.$, 'spaces');
    assert.match(m.text(), new RegExp(text));
    await m.unmount();
  }

  const failing = fakeSource({ spaces: new FacilitiesError(500) });
  const error = await mount(failing, { modules: ESTATES });
  await openTab(error.$, 'spaces');
  assert.match(error.text(), new RegExp(t.facilities.failed));
  await error.unmount();

  const denied = await mount(fakeSource({ spaces: new FacilitiesError(403) }), { modules: FAC_READER });
  await openTab(denied.$, 'spaces');
  assert.match(denied.text(), new RegExp(t.states.cannotOpen(t.facilities.facilitiesModule)));
  await denied.unmount();

  online = false;
  const off = await mount(fakeSource({ spaces: new FacilitiesError(0) }), { modules: ESTATES });
  await openTab(off.$, 'spaces');
  assert.match(off.text(), new RegExp(t.facilities.offline));
  await off.unmount();
  online = true;
});

const fillBooking = async ($, { date = '2026-12-01', start = '10:00', end = '12:00', purpose = 'Rehearsal' } = {}) => {
  await click($('[data-action="book-open"]'));
  await settleMotion();
  await type($('#book-date'), date);
  await type($('#book-start'), start);
  await type($('#book-end'), end);
  await type($('#book-purpose'), purpose);
};

test('booking sends the space, the two instants and the purpose, then reads again', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: TEACHER });
  await openTab($, 'spaces');
  await fillBooking($);
  await submit($('[data-form="book"]'));
  await settle();
  assert.equal(source.calls.book.length, 1);
  assert.deepEqual(source.calls.book[0], {
    spaceId: 'sp-1',
    startsAt: new Date('2026-12-01T10:00:00').toISOString(),
    endsAt: new Date('2026-12-01T12:00:00').toISOString(),
    purpose: 'Rehearsal',
  });
  assert.equal(source.calls.spaces, 2);
  assert.match(text(), new RegExp(t.facilities.spaces.booked('Auditorium')));
  await unmount();
});

test('an overlapping booking shows the API’s own sentence and keeps the form open; a backwards time is stopped here', async () => {
  const clash = new FacilitiesError(409, 'Auditorium is already booked at that time.');
  const source = fakeSource({ book: clash });
  const { $, unmount } = await mount(source, { modules: TEACHER });
  await openTab($, 'spaces');
  await fillBooking($);
  await submit($('[data-form="book"]'));
  await settle();
  assert.equal($('[data-part="book-error"]').textContent, clash.said);
  assert.ok($('[data-form="book"]'), 'still open');
  assert.equal(source.calls.spaces, 1, 'no re-read after a refusal');

  await type($('#book-end'), '09:00');
  await submit($('[data-form="book"]'));
  await settle();
  assert.equal(source.calls.book.length, 1, 'nothing sent for a booking that ends before it starts');
  assert.equal($('[data-part="book-error"]').textContent, t.facilities.spaces.badTimes);
  await unmount();
});

test('only a bookable space is offered; cancelling a booking sends its id, and a second cancel shows the refusal', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: TEACHER });
  await openTab($, 'spaces');
  await click($('[data-action="book-open"]'));
  await settleMotion();
  assert.deepEqual(await optionsOf(window, act, $('#book-space')), ['Auditorium'], 'the store is not bookable');
  // Escape closes the select and, in jsdom, the dialog under it too; the form is then already gone.
  if ($('[data-action="book-cancel"]')) await click($('[data-action="book-cancel"]'));
  await settleMotion();

  await click($('[data-booking="bk-1"] [data-action="cancel-booking"]'));
  await settle();
  assert.deepEqual(source.calls.cancel, ['bk-1']);

  const refusing = fakeSource({ cancel: new FacilitiesError(409, 'This booking was already cancelled.') });
  const second = await mount(refusing, { modules: TEACHER });
  await openTab(second.$, 'spaces');
  await click(second.$('[data-booking="bk-1"] [data-action="cancel-booking"]'));
  await settle();
  assert.equal(second.$('[data-part="cancel-error"]').textContent, 'This booking was already cancelled.');
  await second.unmount();
  await unmount();
});

test('adding a space is for facilities A only; a reader books and adds nothing', async () => {
  const w = await mount(fakeSource(), { modules: TEACHER });
  await openTab(w.$, 'spaces');
  assert.equal(w.$('[data-action="space-open"]'), null);
  assert.ok(w.$('[data-action="book-open"]'));
  await w.unmount();

  const r = await mount(fakeSource(), { modules: FAC_READER });
  await openTab(r.$, 'spaces');
  assert.equal(r.$('[data-action="space-open"]'), null);
  assert.equal(r.$('[data-action="book-open"]'), null);
  assert.equal(r.$('[data-action="cancel-booking"]'), null);
  await r.unmount();

  const source = fakeSource();
  const a = await mount(source, { modules: ESTATES });
  await openTab(a.$, 'spaces');
  await click(a.$('[data-action="space-open"]'));
  assert.ok(a.$('[data-form="space"]').closest('[role="dialog"]'), 'the space form opens in a dialog, not under the page');
  await settleMotion();
  await type(a.$('#space-name'), 'Main hall');
  await type(a.$('#space-kind'), 'Hall');
  await type(a.$('#space-capacity'), '300');
  await submit(a.$('[data-form="space"]'));
  await settle();
  assert.equal(source.calls.addSpace.length, 1);
  assert.deepEqual(
    { name: source.calls.addSpace[0].name, kind: source.calls.addSpace[0].kind, capacity: source.calls.addSpace[0].capacity, bookable: source.calls.addSpace[0].bookable },
    { name: 'Main hall', kind: 'Hall', capacity: 300, bookable: true },
  );
  await a.unmount();
});

// --------------------------------------------------------- wiring and i18n

test('the screen carries no role names: permissions are rows', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'facilities', 'FacilitiesScreen.tsx'), 'utf8');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('the route and the rail agree on the two modules, and the icon exists', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/facilities');
  assert.ok(item, 'in the rail');
  assert.equal(item.module, 'facilities');
  assert.equal(item.alsoModule, 'hostel', 'a warden who holds only hostel still sees the section');
  assert.ok(ICON_NAMES.includes(item.icon));
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/facilities'/);
  assert.match(routes, /<Gated path="\/facilities">/);
  assert.match(routes, /ALSO_MODULE_OF/);
  assert.equal(stringsFor('en').nav.items['Facilities & hostel'], 'Facilities & hostel');
  assert.match(stringsFor('hi').nav.items['Facilities & hostel'], /[ऀ-ॿ]/);
});

test('Hindi: the whole screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: BOTH, locale: 'hi' });
  assert.match(text(), new RegExp(hi.facilities.title));
  assert.equal($('[data-tab="maintenance"]').textContent, hi.facilities.tabs.maintenance);
  assert.equal($('[data-stat="occupied"]').textContent.startsWith(hi.facilities.hostel.stats.occupied), true);
  assert.equal($('[data-part="child-safety"]').textContent, hi.facilities.hostel.childSafety);
  await openTab($, 'maintenance');
  assert.equal($('[data-ticket="tk-1"] [data-part="priority"]').textContent, hi.facilities.maintenance.priority.urgent);
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').facilities;
  const hi = stringsFor('hi').facilities;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'facilities');
  assert.match(hi.title, /[ऀ-ॿ]/);
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'facilities', 'FacilitiesScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|requestAnimationFrame/.test(src));
});

// --------------------------------------------------------------- the API

test('the API source asks for the right routes, sends the right bodies, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, GRID);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
  };
  const source = apiFacilitiesSource(client);
  await source.grid();
  next = reply(200, { items: PUPILS });
  await source.pupils('ar');
  next = reply(200, { id: 'x' });
  await source.addBlock({ branchId: 'b', name: 'N', kind: 'boys' });
  await source.addRoom('blk-1', { label: '1', floor: 0, beds: ['B1'] });
  await source.allot('bed-2', 's-2');
  await source.vacate('al-1', '  moved ');
  await source.vacate('al-1', '');
  await source.raise({ target: { kind: 'room', id: 'r' }, title: 'Leak', priority: 'urgent', closesRoom: true });
  await source.raise({ target: { kind: 'space', id: 'sp' }, title: 'Bulb', priority: 'low', closesRoom: false, detail: 'd' });
  await source.assign('tk-1', 'f-1');
  await source.close('tk-1', 'Done');
  await source.addSpace({ branchId: 'b', name: 'Hall', bookable: true });
  await source.book({ spaceId: 'sp-1', startsAt: 'a', endsAt: 'b', purpose: 'p' });
  await source.cancelBooking('bk-1');

  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['GET', '/v1/hostel/grid'],
      ['GET', '/v1/hostel/pupils'],
      ['POST', '/v1/hostel/blocks'],
      ['POST', '/v1/hostel/blocks/{blockId}/rooms'],
      ['POST', '/v1/hostel/allotments'],
      ['POST', '/v1/hostel/allotments/{allotmentId}/vacate'],
      ['POST', '/v1/hostel/allotments/{allotmentId}/vacate'],
      ['POST', '/v1/facilities/tickets'],
      ['POST', '/v1/facilities/tickets'],
      ['POST', '/v1/facilities/tickets/{ticketId}/assign'],
      ['POST', '/v1/facilities/tickets/{ticketId}/close'],
      ['POST', '/v1/facilities/spaces'],
      ['POST', '/v1/facilities/bookings'],
      ['POST', '/v1/facilities/bookings/{bookingId}/cancel'],
    ],
  );
  assert.deepEqual(seen[1][2].params.query, { query: 'ar', unallottedOnly: true, pageSize: 6 });
  assert.deepEqual(seen[4][2].body, { bedId: 'bed-2', studentId: 's-2' });
  assert.deepEqual(seen[5][2].body, { note: 'moved' }, 'trimmed');
  assert.deepEqual(seen[6][2].body, {}, 'no note, no note');
  assert.deepEqual(seen[7][2].body, { roomId: 'r', title: 'Leak', priority: 'urgent', closesRoom: true });
  assert.deepEqual(seen[8][2].body, { spaceId: 'sp', title: 'Bulb', detail: 'd', priority: 'low', closesRoom: false });
  assert.deepEqual(seen[9][2].body, { staffId: 'f-1' });
  assert.deepEqual(seen[10][2].body, { resolution: 'Done' });

  next = reply(409, { message: ['Bed Boys block A / 101 / B2 is already allotted.'] });
  await assert.rejects(source.allot('bed-2', 's-2'), (e) => e instanceof FacilitiesError && e.status === 409 && /already allotted/.test(e.said));
  next = reply(409, { message: 'Auditorium is already booked at that time.' });
  await assert.rejects(source.book({ spaceId: 's', startsAt: 'a', endsAt: 'b', purpose: 'p' }), (e) => e.status === 409 && /already booked/.test(e.said));
  next = reply(403, { message: 'Nope' });
  await assert.rejects(source.grid(), (e) => e.status === 403);
  const down = apiFacilitiesSource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.grid(), (e) => e instanceof FacilitiesError && e.status === 0);
});

test('reading maintenance and spaces asks every route they need and returns one snapshot', async () => {
  const paths = [];
  const client = {
    GET: async (path, args) => {
      paths.push([path, args?.params?.query?.status]);
      const body = {
        '/v1/facilities/overview': MAINT.overview,
        '/v1/facilities/tickets': MAINT.tickets,
        '/v1/facilities/rooms': { items: MAINT.rooms },
        '/v1/facilities/spaces': { items: [SPACE] },
        '/v1/facilities/bookings': { items: [booking()] },
      }[path];
      return { data: body, response: { ok: true, status: 200 } };
    },
  };
  const source = apiFacilitiesSource(client);
  const m = await source.maintenance('closed');
  assert.equal(m.tickets.total, 2);
  assert.equal(m.rooms.length, 2);
  assert.equal(m.spaces[0].name, 'Auditorium');
  assert.ok(paths.some(([p, s]) => p === '/v1/facilities/tickets' && s === 'closed'));
  const s = await source.spaces();
  assert.equal(s.bookings[0].purpose, 'Annual day rehearsal');
  assert.ok(!paths.some(([p]) => p.startsWith('/v1/hostel')), 'no hostel route is touched by the facilities half');
});
