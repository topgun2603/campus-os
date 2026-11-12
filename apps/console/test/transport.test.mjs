import test from 'node:test';
import { isSelectTrigger, pickByValue, valuesOf } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Transport in the console (S4-WEB-13): the screen on top of S4-TRA-01.
 *
 * Held here: the five states; that stops are drawn in their order whatever
 * order they arrive in; that a vehicle paper past its date or due within 30
 * days is flagged; that a full vehicle's refusal is shown in the API's own
 * words and the pupil is not reported assigned; that a stop is typed as
 * numbers and a bad number is caught before asking; that a person without the
 * transport cell never asks for a route; and that controls follow the level
 * held, never a role name.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/transport',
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
const { TransportScreen } = await import('../dist-test/transport/TransportScreen.js');
const { inOrder, nextSeq, daysUntil, worstPaper, needingAttention, seatsLeft, isFull, stopFromForm, parseNumber, crewChoices, manifestCount } =
  await import('../dist-test/transport/transport.js');
const { TransportError, apiTransportSource } = await import('../dist-test/transport/transport.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const paper = (name, state, expiresOn) => ({ paper: name, state, expiresOn });
const vehicle = (over = {}) => ({
  id: 'veh-1',
  branchId: 'branch-main',
  registrationNo: 'KA01AB1234',
  kind: 'bus',
  capacity: 2,
  status: 'active',
  flags: [],
  papers: [paper('fitness', 'ok', '2027-06-01'), paper('permit', 'ok', '2027-06-01'), paper('insurance', 'ok', '2027-06-01')],
  ...over,
});
const EXPIRED = vehicle({
  id: 'veh-2',
  registrationNo: 'KA02CD5678',
  capacity: 20,
  flags: ['insurance_expired', 'fitness_due_soon'],
  papers: [paper('insurance', 'expired', '2026-10-20'), paper('fitness', 'due_soon', '2026-11-10'), paper('permit', 'ok', '2027-06-01')],
});
const stop = (seq, name, over = {}) => ({
  id: `stop-${seq}`,
  seq,
  name,
  lat: 12.97 + seq / 100,
  lng: 77.64,
  radiusM: 100,
  pickupAt: '07:10',
  dropAt: null,
  ...over,
});
const route = (over = {}) => ({
  id: 'route-1',
  branchId: 'branch-main',
  code: 'R-04',
  name: 'Indiranagar loop',
  status: 'active',
  riders: 2, warnings: [],
  vehicle: { id: 'veh-1', registrationNo: 'KA01AB1234', capacity: 2, flags: [] },
  driver: { id: 'crew-d', name: 'Mani Kumar' },
  attendant: null,
  // Deliberately out of order: the screen draws them by place.
  stops: [stop(3, 'School gate'), stop(1, '100ft Road'), stop(2, 'Metro station')],
  ...over,
});
const SNAPSHOT = { routes: [route()], vehicles: [vehicle(), EXPIRED] };
const EMPTY = { routes: [], vehicles: [] };

const manifest = (over = {}) => ({
  routeId: 'route-1',
  code: 'R-04',
  name: 'Indiranagar loop',
  serviceDate: '2026-10-28',
  vehicle: null,
  events: [
    { id: 'ev-1', kind: 'board', routeId: 'route-1', stopId: 'stop-2', stopName: 'Metro station', studentId: 'pu-2', serviceDate: '2026-10-28', occurredAt: '2026-10-28T01:40:00.000Z', insideGeofence: false },
  ],
  stops: [
    { ...stop(2, 'Metro station'), pupils: [{ studentId: 'pu-2', name: 'Ishita Sharma', label: 'Grade 8 B', lastToday: 'board' }] },
    { ...stop(1, '100ft Road'), pupils: [{ studentId: 'pu-1', name: 'Rohan Verma', label: 'Grade 8 A', lastToday: 'none' }] },
  ],
  ...over,
});

const PUPILS = [{ id: 'pu-9', fullName: 'Arjun Rao', admissionNo: 'ADM-9', className: 'Grade 8', status: 'enrolled' }];
const STAFF = [{ id: 'st-1', fullName: 'Ravi Iyer', employeeNo: 'E-11', designation: 'Driver', status: 'active', hasLogin: false, joinedOn: '2020-01-01' }];

// Who the crew list offers: not only the driver already on the route.
const CREW = [
  { id: 'crew-d', name: 'Mani Kumar', duty: 'driver', licenceExpiresOn: '2028-01-31', branchId: 'branch-main', branchName: 'Main' },
  { id: 'crew-d2', name: 'Bala Singh', duty: 'driver', licenceExpiresOn: '2027-05-01', branchId: 'branch-main', branchName: 'Main' },
  { id: 'crew-a', name: 'Sita Devi', duty: 'attendant', licenceExpiresOn: null, branchId: 'branch-main', branchName: 'Main' },
  { id: 'crew-e', name: 'Esther East', duty: 'attendant', licenceExpiresOn: null, branchId: 'branch-east', branchName: 'East' },
];

/** A source that remembers what it was asked, and answers from a script. */
const PAPER = {
  paperId: 'pa-1',
  subject: 'vehicle',
  subjectId: 've-1',
  subjectName: 'TN07AB1111',
  paper: 'fitness',
  number: 'FC-1',
  expiresOn: '2026-11-01',
  state: 'expired',
  hasScan: false,
};

const ASKED = {
  id: 'sc-1',
  studentId: 'pu-1',
  studentName: 'Ishita Sharma',
  fromRouteCode: 'R-7',
  fromStopName: 'Anna Nagar',
  toRouteId: 'ro-9',
  toRouteCode: 'R-9',
  toStopId: 'st-9',
  toStopName: 'Guindy Estate',
  kind: 'from_date',
  effectiveFrom: '2026-11-07',
  weekdays: null,
  reason: 'We are moving house',
  status: 'pending',
  decisionReason: null,
  requestedBy: 'Asha Sharma',
  requestedAt: '2026-11-04T09:00:00.000Z',
  seatsLeft: 4,
};

function fakeSource(over = {}) {
  const calls = { overview: 0, manifest: [], addRoute: [], updateRoute: [], addStop: [], addVehicle: [], addCrew: [], crew: [], staff: [], pupils: [], assign: [], unassign: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  const crewListed = [...(over.crewList ?? CREW)];
  calls.preTrip = [];
  calls.setItems = [];
  return {
    calls,
    async papers(filter) {
      calls.papers = [...(calls.papers ?? []), filter];
      fail('papers');
      return over.papers ?? { items: [], total: 0, page: 1, pageSize: 25, counts: { expired: 0, dueSoon: 0, missing: 0 } };
    },
    async setPaper(draft) {
      calls.setPaper = [...(calls.setPaper ?? []), draft];
      fail('setPaper');
      return { ...PAPER, ...draft, paperId: 'pa-1', state: 'ok', hasScan: false };
    },
    async setPaperScan(paperId, file) {
      calls.scans = [...(calls.scans ?? []), { paperId, file }];
      fail('setPaperScan');
    },
    async openPaperScan() {},
    async openPreTripPhoto(id) {
      calls.photos = [...(calls.photos ?? []), id];
    },
    async vehicleLog(vehicleId, filter) {
      calls.vehicleLog = [...(calls.vehicleLog ?? []), { vehicleId, filter }];
      fail('vehicleLog');
      return over.vehicleLog ?? { items: [], total: 0, page: 1, pageSize: 25, summary: { km: 0, litres: 0, costPaise: 0, costPerKmPaise: null, lastOdometerKm: null, nextServiceOn: null, nextServiceKm: null, serviceDue: false } };
    },
    async addLogEntry(vehicleId, draft) {
      calls.addLog = [...(calls.addLog ?? []), { vehicleId, draft }];
      fail('addLogEntry');
      return { id: 'lg-1', ...draft };
    },
    async stopChanges(filter) {
      calls.stopChanges = [...(calls.stopChanges ?? []), filter];
      fail('stopChanges');
      return over.stopChanges ?? { items: [], total: 0, page: 1, pageSize: 25, pending: 0 };
    },
    async notRiding(filter) {
      calls.notRiding = [...(calls.notRiding ?? []), filter];
      fail('notRiding');
      return over.notRidingList ?? { items: [], total: 0, page: 1, pageSize: 10 };
    },
    async markNotRiding(draft) {
      calls.marked = [...(calls.marked ?? []), draft];
      fail('markNotRiding');
      return { id: 'off-9', ...draft, studentName: 'Ishita Sharma', active: true, requestedBy: 'Desk', routeCode: 'R-7', reason: draft.reason ?? null };
    },
    async cancelNotRiding(id) {
      calls.calledOff = [...(calls.calledOff ?? []), id];
      return { id, active: false };
    },
    async approveStopChange(id) {
      calls.approved = [...(calls.approved ?? []), id];
      fail('approveStopChange');
      return { ...ASKED, id, status: 'approved' };
    },
    async rejectStopChange(id, reason) {
      calls.rejected = [...(calls.rejected ?? []), { id, reason }];
      return { ...ASKED, id, status: 'rejected', decisionReason: reason };
    },
    async endStopChange(id) {
      calls.ended = [...(calls.ended ?? []), id];
      return { ...ASKED, id, status: 'ended' };
    },
    async preTripChecks(query) {
      calls.preTrip.push(query);
      fail('preTripChecks');
      return over.preTripChecks ?? { items: [], total: 0, page: 1, pageSize: 25, byItem: [] };
    },
    async preTripItems() {
      fail('preTripItems');
      return over.preTripItems ?? { items: [{ key: 'first_aid', label: 'First-aid box' }], isPreset: true };
    },
    async setPreTripItems(items) {
      calls.setItems.push(items);
      fail('setPreTripItems');
      return { items, isPreset: false };
    },
    async crew(branchId) {
      calls.crew.push(branchId);
      fail('crew');
      return crewListed;
    },
    async overview() {
      calls.overview += 1;
      fail('overview');
      return over.overview ?? SNAPSHOT;
    },
    async manifest(id) {
      calls.manifest.push(id);
      fail('manifest');
      return over.manifest ?? manifest();
    },
    async addRoute(d) {
      calls.addRoute.push(d);
      fail('addRoute');
      return route({ id: 'route-new', code: d.code, name: d.name });
    },
    async updateRoute(id, c) {
      calls.updateRoute.push([id, c]);
      fail('updateRoute');
      return route();
    },
    async addStop(id, d) {
      calls.addStop.push([id, d]);
      fail('addStop');
      return { id: 'stop-new', ...d, pickupAt: d.pickupAt ?? null, dropAt: d.dropAt ?? null };
    },
    async addVehicle(d) {
      calls.addVehicle.push(d);
      fail('addVehicle');
      return vehicle({ id: 'veh-new', registrationNo: d.registrationNo });
    },
    async addCrew(d) {
      calls.addCrew.push(d);
      fail('addCrew');
      crewListed.push({ id: 'crew-new', name: 'Ravi Iyer', duty: d.duty, licenceExpiresOn: d.licenceExpiresOn ?? null, branchId: 'branch-main', branchName: 'Main' });
      return { id: 'crew-new', branchId: 'branch-main', staffId: d.staffId, name: 'Ravi Iyer', duty: d.duty, licenceNo: d.licenceNo ?? null, licenceExpiresOn: d.licenceExpiresOn ?? null };
    },
    async staff(q) {
      calls.staff.push(q);
      return STAFF;
    },
    async pupils(q) {
      calls.pupils.push(q);
      return over.pupils ?? PUPILS;
    },
    async assign(stopId, studentId) {
      calls.assign.push([stopId, studentId]);
      fail('assign');
      return { id: 'as-1', branchId: 'branch-main', routeId: 'route-1', routeCode: 'R-04', stopId, stopName: 'Metro station', studentId, studentName: 'Arjun Rao', startsOn: '2026-10-28', endsOn: null };
    },
    async unassign(studentId) {
      calls.unassign.push(studentId);
      fail('unassign');
      return { id: 'as-1', branchId: 'branch-main', routeId: 'route-1', routeCode: 'R-04', stopId: 'stop-1', stopName: '100ft Road', studentId, studentName: 'Rohan Verma', startsOn: '2026-10-01', endsOn: '2026-10-28' };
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
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(TransportScreen, { source }));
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

const openTab = async ($, name) => {
  await click($(`[data-tab="${name}"]`));
  await settleMotion();
  await settle();
};

const OFFICE = [{ key: 'transport', level: 'W' }];
const READER = [{ key: 'transport', level: 'R' }];
const NOTHING = [{ key: 'fees', level: 'A' }];

// ------------------------------------------------------------- helpers

test('stops come back in the order a bus meets them; the next place is one after the last', () => {
  assert.deepEqual(inOrder([{ seq: 3 }, { seq: 1 }, { seq: 2 }]).map((s) => s.seq), [1, 2, 3]);
  assert.equal(nextSeq([]), 1);
  assert.equal(nextSeq([{ seq: 3 }, { seq: 1 }]), 4);
});

test('days until a paper lapses, and the worst paper of a vehicle', () => {
  const today = new Date(2026, 9, 28);
  assert.equal(daysUntil('2026-10-28', today), 0);
  assert.equal(daysUntil('2026-11-27', today), 30);
  assert.equal(daysUntil('2026-10-20', today), -8);
  assert.equal(daysUntil('soon', today), null);
  assert.equal(worstPaper(vehicle()), 'ok');
  assert.equal(worstPaper(EXPIRED), 'expired');
  assert.equal(worstPaper(vehicle({ papers: [paper('fitness', 'due_soon', '2026-11-10')] })), 'due_soon');
  assert.equal(needingAttention([vehicle(), EXPIRED]), 1);
});

test('seats left, and whether a route is full', () => {
  assert.equal(seatsLeft({ vehicle: { capacity: 40 }, riders: 12 }), 28);
  assert.equal(seatsLeft({ vehicle: null, riders: 3 }), null);
  assert.equal(isFull({ vehicle: { capacity: 2 }, riders: 2 }), true);
  assert.equal(isFull({ vehicle: { capacity: 2 }, riders: 1 }), false);
  assert.equal(isFull({ vehicle: null, riders: 9 }), false);
  assert.equal(manifestCount(manifest().stops), 2);
});

test('a stop is read from typed numbers, and the first thing wrong is named', () => {
  const ok = { seq: '4', name: ' Park ', lat: '12.9716', lng: '77.6408', radiusM: '120', pickupAt: '07:10', dropAt: '' };
  assert.deepEqual(stopFromForm(ok), { stop: { seq: 4, name: 'Park', lat: 12.9716, lng: 77.6408, radiusM: 120, pickupAt: '07:10' } });
  assert.deepEqual(stopFromForm({ ...ok, name: ' ' }), { problem: 'name' });
  assert.deepEqual(stopFromForm({ ...ok, seq: '0' }), { problem: 'seq' });
  assert.deepEqual(stopFromForm({ ...ok, lat: '91' }), { problem: 'lat' });
  assert.deepEqual(stopFromForm({ ...ok, lat: 'north' }), { problem: 'lat' });
  assert.deepEqual(stopFromForm({ ...ok, lng: '-181' }), { problem: 'lng' });
  assert.deepEqual(stopFromForm({ ...ok, radiusM: '19' }), { problem: 'radius' });
  assert.deepEqual(stopFromForm({ ...ok, radiusM: '1001' }), { problem: 'radius' });
  assert.deepEqual(stopFromForm({ ...ok, pickupAt: '7:10' }), { problem: 'time' });
  assert.equal(parseNumber('-12.5'), -12.5);
  assert.equal(parseNumber('12.'), null);
  assert.equal(parseNumber(''), null);
});

test('crew choices: the listed crew at the route’s campus, plus whoever the route already names', () => {
  const crew = crewChoices(CREW, route());
  assert.deepEqual(crew.drivers, [
    { id: 'crew-d', name: 'Mani Kumar' },
    { id: 'crew-d2', name: 'Bala Singh' },
  ]);
  assert.deepEqual(crew.attendants, [{ id: 'crew-a', name: 'Sita Devi' }], 'another campus’s attendant is not offered');
  const gone = crewChoices([], route());
  assert.deepEqual(gone.drivers, [{ id: 'crew-d', name: 'Mani Kumar' }], 'a current assignment never vanishes');
});

test('the picker is fed by the crew list: a driver on no route is offered, and the list is asked per duty', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await settle();
  assert.deepEqual(source.calls.crew, ['branch-main']);
  assert.deepEqual(await valuesOf(window, act, $('#rt-driver')), ['', 'crew-d', 'crew-d2']);
  assert.deepEqual(await valuesOf(window, act, $('#rt-attendant')), ['', 'crew-a']);
  await type($('#rt-driver'), 'crew-d2');
  assert.deepEqual(source.calls.updateRoute[0], ['route-1', { driverId: 'crew-d2' }]);
  await unmount();

  const reader = fakeSource();
  const read = await mount(reader, { modules: READER });
  await settle();
  assert.deepEqual(reader.calls.crew, [], 'transport R alone does not ask for the crew list');
  await read.unmount();
});

test('the crew list failing says so, and the route keeps its current crew', async () => {
  const { $, unmount } = await mount(fakeSource({ crew: new TransportError(403) }), { modules: OFFICE });
  await settle();
  assert.ok($('[data-part="route-error"]'));
  assert.deepEqual(await valuesOf(window, act, $('#rt-driver')), ['', 'crew-d']);
  await unmount();
});

test('the rail names transport, and the API source reads the two lists', async () => {
  assert.ok(NAV.flatMap((g) => g.items).some((i) => i.to === '/transport' && i.module === 'transport'));
  const seen = [];
  const body = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  const client = {
    GET: async (path) => {
      seen.push(path);
      return { data: path.endsWith('routes') ? { items: [route()] } : { items: [vehicle()] }, response: body({}) };
    },
  };
  const out = await apiTransportSource(client).overview();
  assert.deepEqual(seen.sort(), ['/v1/transport/routes', '/v1/transport/vehicles']);
  assert.equal(out.routes.length, 1);
  const asked = [];
  const crewClient = {
    GET: async (path, init) => {
      asked.push([path, init.params.query]);
      return { data: { items: [{ id: init.params.query.duty }] }, response: body({}) };
    },
  };
  const crew = await apiTransportSource(crewClient).crew('branch-main');
  assert.deepEqual(asked, [
    ['/v1/transport/crew', { duty: 'driver', branchId: 'branch-main', pageSize: 25 }],
    ['/v1/transport/crew', { duty: 'attendant', branchId: 'branch-main', pageSize: 25 }],
  ]);
  assert.deepEqual(crew.map((c) => c.id), ['driver', 'attendant']);
  const refused = { GET: async () => ({ data: undefined, response: new Response('{}', { status: 403 }) }) };
  await assert.rejects(apiTransportSource(refused).overview(), (e) => e instanceof TransportError && e.status === 403);
});

// ---------------------------------------------------------- five states

test('loading: the skeleton mirrors the cards and nothing is offered', async () => {
  let release;
  const source = { ...fakeSource(), overview: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: OFFICE });
  assert.ok($('[data-part="skeleton"]'));
  assert.equal($('[data-panel="route"]'), null);
  assert.equal($('[data-action="route-open"]'), null);
  await act(async () => release(SNAPSHOT));
  await settle();
  assert.ok($('[data-panel="route"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('ready: the stats, the route list and the child-safety line', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: OFFICE });
  assert.equal($('[data-stat="routes"] [data-part="value"]').textContent, '1');
  assert.equal($('[data-stat="vehicles"] [data-part="value"]').textContent, '2');
  assert.equal($('[data-stat="riders"] [data-part="value"]').textContent, '2');
  assert.equal($('[data-stat="attention"] [data-part="value"]').textContent, '1');
  assert.ok($('[data-part="child-safety"]'));
  assert.match($('[data-route="route-1"]').textContent, /R-04/);
  await unmount();
});

test('empty: a reader is told there is nothing; the office can add a route', async () => {
  const reader = await mount(fakeSource({ overview: EMPTY }), { modules: READER });
  assert.match(reader.text(), new RegExp(t.transport.emptyRoutes));
  assert.equal(reader.$('[data-action="route-open"]'), null);
  await reader.unmount();

  const office = await mount(fakeSource({ overview: EMPTY }), { modules: OFFICE });
  assert.ok(office.$('[data-part="no-routes"]'));
  assert.ok(office.$('[data-action="route-open"]'));
  await office.unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ overview: new TransportError(500) });
  const { container, text, $, unmount } = await mount(source, { modules: OFFICE });
  assert.match(text(), new RegExp(t.transport.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal($('[data-panel="route"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.overview, 2);
  await unmount();
});

test('no permission: without the transport cell nothing is asked; a 403 is the same state', async () => {
  const source = fakeSource();
  const none = await mount(source, { modules: NOTHING });
  assert.match(none.text(), new RegExp(t.states.cannotOpen(t.transport.module)));
  assert.equal(source.calls.overview, 0, 'a person without the cell never asks for a route');
  assert.equal(none.$('[data-panel="route"]'), null);
  await none.unmount();

  const refused = await mount(fakeSource({ overview: new TransportError(403) }), { modules: READER });
  assert.match(refused.text(), new RegExp(t.states.cannotOpen(t.transport.module)));
  assert.ok(!refused.text().includes('R-04'));
  await refused.unmount();
});

test('offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ overview: new TransportError(0) }), { modules: OFFICE });
  assert.match(failed.text(), new RegExp(t.transport.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: OFFICE });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="route-open"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.ok($('[data-route="route-1"]'), 'what we had is still on screen');
  assert.equal($('[data-action="route-open"]'), null);
  assert.equal($('[data-action="stop-open"]'), null);
  assert.equal($('[data-part="offline-write"]').textContent, t.transport.offlineWrite);
  online = true;
  await unmount();
});

// ---------------------------------------------------------------- routes

test('stops are drawn in their order whatever order they arrive in', async () => {
  const { $$, unmount } = await mount(fakeSource(), { modules: OFFICE });
  const order = $$('[data-part="stops"] [data-stop]').map((li) => li.dataset.seq);
  assert.deepEqual(order, ['1', '2', '3']);
  assert.match($$('[data-part="stops"] [data-stop]')[0].textContent, /100ft Road/);
  assert.match($$('[data-part="stops"] [data-stop]')[0].textContent, /100 m geofence/);
  await unmount();
});

test('adding a stop sends the numbers typed, with the next place filled in', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await click($('[data-action="stop-open"]'));
  assert.equal($('#stop-seq').value, '4');
  await type($('#stop-name'), 'Park');
  await type($('#stop-lat'), '12.9716');
  await type($('#stop-lng'), '77.6408');
  await type($('#stop-radius'), '150');
  await submit($('[data-form="stop"]'));
  await settle();
  assert.deepEqual(source.calls.addStop, [['route-1', { seq: 4, name: 'Park', lat: 12.9716, lng: 77.6408, radiusM: 150 }]]);
  assert.match($('[data-part="notice"]').textContent, /Park/);
  await unmount();
});

test('a latitude out of range is caught before asking, in words', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await click($('[data-action="stop-open"]'));
  await type($('#stop-name'), 'Nowhere');
  await type($('#stop-lat'), '123');
  await type($('#stop-lng'), '77');
  await submit($('[data-form="stop"]'));
  assert.equal($('[data-part="stop-error"]').textContent, t.transport.routes.stopProblems.lat);
  assert.equal(source.calls.addStop.length, 0);
  await unmount();
});

test('a place already taken shows the API’s own sentence and keeps the form open', async () => {
  const source = fakeSource({ addStop: new TransportError(409, 'The route already has a stop at that place in its order.') });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await click($('[data-action="stop-open"]'));
  await type($('#stop-name'), 'Park');
  await type($('#stop-lat'), '12.9');
  await type($('#stop-lng'), '77.6');
  await submit($('[data-form="stop"]'));
  await settle();
  assert.equal($('[data-part="stop-error"]').textContent, 'The route already has a stop at that place in its order.');
  assert.ok($('[data-form="stop"]'));
  await unmount();
});

test('adding a route sends its campus, code and name', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE, ctx: { branch: { id: 'branch-north', code: 'N', name: 'Mogappair Campus' } } });
  await click($('[data-action="route-open"]'));
  assert.ok($('[data-form="route"]').closest('[role="dialog"]'), 'the route form opens in a dialog');
  await type($('#route-code'), 'R-09');
  await type($('#route-name'), 'Airport road');
  await submit($('[data-form="route"]'));
  await settle();
  assert.deepEqual(source.calls.addRoute, [{ branchId: 'branch-north', code: 'R-09', name: 'Airport road' }]);
  assert.match($('[data-part="notice"]').textContent, /R-09/);
  await unmount();
});

test('crew and vehicle on a route: choosing sends the change, and a vehicle with too few seats is refused in words', async () => {
  const source = fakeSource({ updateRoute: new TransportError(409, 'The vehicle has fewer seats than the route has riders.') });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await type($('#rt-vehicle'), 'veh-2');
  assert.equal(source.calls.updateRoute.length, 1);
  assert.deepEqual(source.calls.updateRoute[0], ['route-1', { vehicleId: 'veh-2' }]);
  await settle();
  assert.match($('[data-part="capacity-refusal"]').textContent, /fewer seats than the route has riders/);
  await unmount();

  const ok = fakeSource();
  const second = await mount(ok, { modules: OFFICE });
  await type(second.$('#rt-driver'), '');
  assert.deepEqual(ok.calls.updateRoute[0], ['route-1', { driverId: null }]);
  await settle();
  assert.match(second.$('[data-part="notice"]').textContent, new RegExp(t.transport.routes.changed));
  await second.unmount();
});

// ------------------------------------------------------ pupil assignment

async function findPupil($) {
  await type($('#finder-pupil'), 'Arj');
  await settleSearch();
  await click($('[data-match="pu-9"]'));
}

test('assigning a pupil sends the stop and the pupil, and says where they board', async () => {
  const source = fakeSource({ overview: { routes: [route({ riders: 1 })], vehicles: [vehicle()] } });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await findPupil($);
  await type($('#assign-stop'), 'stop-2');
  await submit($('[data-form="assign"]'));
  await settle();
  assert.deepEqual(source.calls.assign, [['stop-2', 'pu-9']]);
  assert.equal($('[data-part="capacity-refusal"]'), null);
  assert.match($('[data-part="notice"]').textContent, /Arjun Rao boards at Metro station/);
  await unmount();
});

test('a full vehicle: the route says Full beforehand, and the refusal is shown in the API’s words, not as success', async () => {
  const said = 'The vehicle is full: KA01AB1234 has 2 seats and 2 ride.';
  const source = fakeSource({ assign: new TransportError(409, said) });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  assert.ok($('[data-route="route-1"] [data-part="full"]'), 'Full on the list');
  assert.ok($('[data-panel="route"] [data-part="full"]'), 'Full on the route');
  assert.ok($('[data-part="full-note"]'));
  await findPupil($);
  await submit($('[data-form="assign"]'));
  await settle();
  const refusal = $('[data-part="capacity-refusal"]');
  assert.ok(refusal, 'drawn as a refusal');
  assert.equal(refusal.getAttribute('role'), 'alert');
  assert.equal(refusal.querySelector('[data-part="refusal-said"]').textContent, said);
  assert.match(refusal.textContent, new RegExp(t.transport.routes.refused));
  assert.equal($('[data-part="notice"]').textContent, '', 'not reported as assigned');
  assert.ok($('[data-form="assign"]'), 'the form stays open');
  await unmount();
});

test('a dropped connection while assigning says it needs one; a search with no match says so', async () => {
  const source = fakeSource({ assign: new TransportError(0), pupils: [] });
  const none = await mount(source, { modules: OFFICE });
  await type(none.$('#finder-pupil'), 'Zed');
  await settleSearch();
  assert.ok(none.$('[data-part="no-match"]'));
  await none.unmount();

  const dropped = await mount(fakeSource({ assign: new TransportError(0) }), { modules: OFFICE });
  await findPupil(dropped.$);
  await submit(dropped.$('[data-form="assign"]'));
  await settle();
  assert.equal(dropped.$('[data-part="assign-error"]').textContent, t.transport.offlineWrite);
  await dropped.unmount();
});

// -------------------------------------------------------------- vehicles

test('vehicles: a paper past its date is flagged expired, one within 30 days due soon, the rest in date', async () => {
  const { $, $$, text, unmount } = await mount(fakeSource(), { modules: OFFICE });
  await openTab($, 'vehicles');
  assert.equal($('[data-vehicle="veh-1"]').dataset.state, 'ok');
  assert.equal($('[data-vehicle="veh-2"]').dataset.state, 'expired');
  assert.equal($('[data-vehicle="veh-2"] [data-paper="insurance"]').dataset.state, 'expired');
  assert.equal($('[data-vehicle="veh-2"] [data-paper="fitness"]').dataset.state, 'due_soon');
  assert.equal($('[data-vehicle="veh-2"] [data-paper="permit"]').dataset.state, 'ok');
  assert.match($('[data-vehicle="veh-2"] [data-paper="insurance"]').textContent, new RegExp(t.transport.vehicles.expired));
  assert.match($('[data-vehicle="veh-2"] [data-paper="fitness"]').textContent, new RegExp(t.transport.vehicles.dueSoon));
  assert.match($('[data-vehicle="veh-2"] [data-paper="insurance"]').textContent, /past/, 'how long ago');
  assert.ok($('[data-vehicle="veh-2"]').className.includes('border-destructive'), 'drawn in the danger colour');
  assert.ok(!$('[data-vehicle="veh-1"]').className.includes('border-destructive'));
  assert.equal($$('[data-vehicle="veh-2"] [data-paper]').map((p) => p.dataset.paper).join(), 'fitness,permit,insurance');
  assert.match($('[data-part="attention"]').textContent, new RegExp(t.transport.vehicles.attention(1)));
  assert.ok(text().includes('KA02CD5678'));
  await unmount();
});

test('vehicles: nothing needing attention shows no banner; an empty fleet says so', async () => {
  const fine = await mount(fakeSource({ overview: { routes: [route()], vehicles: [vehicle()] } }), { modules: OFFICE });
  await openTab(fine.$, 'vehicles');
  assert.equal(fine.$('[data-part="attention"]'), null);
  await fine.unmount();

  const none = await mount(fakeSource({ overview: { routes: [route()], vehicles: [] } }), { modules: READER });
  await openTab(none.$, 'vehicles');
  assert.ok(none.$('[data-part="no-vehicles"]'));
  assert.equal(none.$('[data-action="vehicle-open"]'), null);
  await none.unmount();
});

test('adding a vehicle sends its dates', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE, ctx: { branch: { id: 'branch-main', code: 'M', name: 'Anna Nagar Campus' } } });
  await openTab($, 'vehicles');
  await click($('[data-action="vehicle-open"]'));
  assert.ok($('[data-form="vehicle"]').closest('[role="dialog"]'), 'the vehicle form opens in a dialog');
  assert.equal($('[data-action="vehicle-save"]').disabled, true, 'dates are required');
  await type($('#veh-reg'), 'KA09ZZ0001');
  await type($('#veh-capacity'), '32');
  await type($('#veh-fitness'), '2027-01-01');
  await type($('#veh-permit'), '2027-02-01');
  await type($('#veh-insurance'), '2027-03-01');
  await submit($('[data-form="vehicle"]'));
  await settle();
  assert.deepEqual(source.calls.addVehicle, [
    { branchId: 'branch-main', registrationNo: 'KA09ZZ0001', kind: 'bus', capacity: 32, fitnessExpiresOn: '2027-01-01', permitExpiresOn: '2027-02-01', insuranceExpiresOn: '2027-03-01' },
  ]);
  await unmount();
});

// ------------------------------------------------------------------ crew

test('crew: a driver needs a licence; the crew added is then offered on routes', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'crew');
  assert.match($('[data-crew="crew-d"]').textContent, /Mani Kumar/);
  await click($('[data-action="crew-open"]'));
  assert.ok($('[data-form="crew"]').closest('[role="dialog"]'), 'the crew form opens in a dialog');
  await type($('#finder-staff'), 'Rav');
  await settleSearch();
  await click($('[data-match="st-1"]'));
  assert.equal($('[data-action="crew-save"]').disabled, true, 'a driver with no licence');
  await type($('#crew-licence'), 'KA0120200001');
  await type($('#crew-licence-expiry'), '2030-01-01');
  await submit($('[data-form="crew"]'));
  await settle();
  assert.deepEqual(source.calls.addCrew, [{ staffId: 'st-1', duty: 'driver', licenceNo: 'KA0120200001', licenceExpiresOn: '2030-01-01' }]);
  assert.ok($('[data-crew="crew-new"]'));
  await openTab($, 'routes');
  assert.ok((await valuesOf(window, act, $('#rt-driver'))).includes('crew-new'), 'offered as a driver');
  await unmount();
});

// -------------------------------------------------------------- manifest

test('today’s manifest: stops in order, who boards, what was recorded and where outside the geofence', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'manifest');
  await type($('#manifest-route'), 'route-1');
  await settle();
  assert.deepEqual(source.calls.manifest, ['route-1']);
  assert.deepEqual($$('[data-manifest-stop]').map((s) => s.dataset.seq), ['1', '2']);
  assert.match($('[data-part="service-date"]').textContent, /2026-10-28/);
  assert.match($('[data-pupil="pu-2"]').textContent, /Boarded/);
  assert.ok($('[data-pupil="pu-2"] [data-part="outside"]'));
  assert.match($('[data-pupil="pu-1"]').textContent, /Not yet/);
  assert.equal($('[data-pupil="pu-1"] [data-part="outside"]'), null);
  await unmount();
});

test('manifest: before a route is picked it asks for one; a refused manifest is the no-permission state; taking a pupil off asks the API', async () => {
  const none = await mount(fakeSource(), { modules: READER });
  await openTab(none.$, 'manifest');
  assert.ok(none.$('[data-part="manifest-empty"]') || none.$('[data-panel="manifest"]'));
  await none.unmount();

  const refused = await mount(fakeSource({ manifest: new TransportError(403) }), { modules: READER });
  await openTab(refused.$, 'manifest');
  await type(refused.$('#manifest-route'), 'route-1');
  await settle();
  assert.match(refused.text(), new RegExp(t.states.cannotOpen(t.transport.module)));
  assert.equal(refused.$('[data-panel="manifest"]'), null);
  await refused.unmount();

  const source = fakeSource();
  const office = await mount(source, { modules: OFFICE });
  await openTab(office.$, 'manifest');
  await type(office.$('#manifest-route'), 'route-1');
  await settle();
  await click(office.$('[data-pupil="pu-1"] [data-action="unassign"]'));
  await settle();
  assert.deepEqual(source.calls.unassign, ['pu-1']);
  assert.match(office.$('[data-part="notice"]').textContent, /Rohan Verma is off this route/);
  await office.unmount();
});

// ----------------------------------------------------------- permissions

test('a reader sees every route but is offered nothing that writes, whatever their roles are called', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: READER, ctx: { user: { id: 'u', name: 'Principal', roles: ['principal', 'transport'] } } });
  assert.ok($('[data-part="read-only"]'));
  for (const action of ['route-open', 'stop-open', 'assign']) assert.equal($(`[data-action="${action}"]`), null, action);
  assert.equal($('[data-form="assign"]'), null);
  assert.equal($('#rt-vehicle').disabled, true);
  assert.equal($('#rt-driver').disabled, true);
  await openTab($, 'vehicles');
  assert.equal($('[data-action="vehicle-open"]'), null);
  await openTab($, 'crew');
  assert.equal($('[data-action="crew-open"]'), null);
  await unmount();
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the title, tabs and a vehicle paper are translated', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: OFFICE, locale: 'hi' });
  assert.match(text(), new RegExp(hi.transport.title));
  assert.equal($('[data-tab="vehicles"]').textContent, hi.transport.tabs.vehicles);
  await openTab($, 'vehicles');
  assert.match($('[data-vehicle="veh-2"] [data-paper="insurance"]').textContent, new RegExp(hi.transport.vehicles.expired));
  assert.notEqual(hi.transport.title, t.transport.title);
  await unmount();
});

test('every English string has a Hindi counterpart of the same shape', () => {
  const hi = stringsFor('hi').transport;
  const walk = (en, other, path) => {
    for (const [k, v] of Object.entries(en)) {
      assert.ok(k in other, `${path}.${k} missing in Hindi`);
      if (typeof v === 'object') walk(v, other[k], `${path}.${k}`);
      else assert.equal(typeof other[k], typeof v, `${path}.${k}`);
    }
  };
  walk(t.transport, hi, 'transport');
});

const FAILED_CHECK = {
  id: 'check-1',
  routeId: 'route-1',
  routeCode: 'R-7',
  vehicle: 'TN01AB1234',
  direction: 'to_school',
  serviceDate: '2026-11-04',
  checkedAt: '2026-11-04T01:30:00.000Z',
  results: [
    { key: 'first_aid', label: 'First-aid box', passed: false, note: 'Box is empty' },
    { key: 'cctv', label: 'CCTV working', passed: true },
  ],
  failedCount: 1,
  checkedBy: 'Ramesh',
};

test('pre-trip: a failed item reaches the desk, with what the crew said and how each item fared', async () => {
  const source = fakeSource({
    preTripChecks: { items: [FAILED_CHECK], total: 1, page: 1, pageSize: 25, byItem: [{ key: 'first_aid', label: 'First-aid box', passed: 3, failed: 1 }] },
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'preTrip');
  await settle();
  assert.equal(source.calls.preTrip[0].failedOnly, true, 'the desk opens on what needs it');
  assert.ok(source.calls.preTrip[0].from && source.calls.preTrip[0].to, 'always a date range');
  const view = $('[data-view="pre-trip"]');
  assert.match(view.textContent, /R-7/);
  assert.match(view.textContent, /Box is empty/);
  assert.doesNotMatch(view.textContent, /CCTV working/, 'only what failed is shown on the row');
  assert.match($('[data-item="first_aid"]').textContent, /1 failed/);
  assert.match($('[data-item="first_aid"]').textContent, /3 passed/);
  await unmount();
});

test('pre-trip: empty says nothing failed; a refused read says so; failed-only can be turned off', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'preTrip');
  await settle();
  assert.match($('[data-view="pre-trip"] [data-state="empty"]').textContent, /Nothing failed/);
  await click($('[data-action="failed-only"]'));
  await settle();
  assert.equal(source.calls.preTrip.at(-1).failedOnly, false);
  await unmount();

  const refused = fakeSource({ preTripChecks: new TransportError(403) });
  const second = await mount(refused, { modules: OFFICE });
  await openTab(second.$, 'preTrip');
  await settle();
  assert.match(second.$('[data-view="pre-trip"] [role="alert"]').textContent, /cannot see/);
  await second.unmount();
});

test('pre-trip: the school edits its own list, starting from the preset', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'preTrip');
  await settle();
  const list = $('[data-view="pre-trip-list"]');
  assert.match(list.textContent, /starting list/);
  await type(list.querySelector('[aria-label="A new item"]'), 'Seat belts');
  await click($('[data-action="add-item"]'));
  await click($('[data-action="save-list"]'));
  await settle();
  assert.deepEqual(source.calls.setItems[0], [
    { key: 'first_aid', label: 'First-aid box' },
    { key: 'seat_belts', label: 'Seat belts' },
  ]);
  await unmount();
});

test('requests: the desk sees what waits and the seats left, and approving asks the source once', async () => {
  const source = fakeSource({
    stopChanges: { items: [ASKED], total: 1, page: 1, pageSize: 25, pending: 1 },
    notRidingList: {
      items: [{ id: 'off-1', studentId: 'pu-2', studentName: 'Rohan Das', from: '2026-11-05', to: '2026-11-05', session: 'morning', reason: 'Fever', requestedBy: 'Asha', active: true, routeCode: 'R-7' }],
      total: 1,
      page: 1,
      pageSize: 10,
    },
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'requests');
  await settle();
  assert.equal(source.calls.stopChanges[0].status, 'pending', 'the tab opens on what needs somebody');
  assert.ok(source.calls.notRiding[0].from && source.calls.notRiding[0].to, 'always a date range');
  const view = $('[data-view="requests"]');
  assert.match($('[data-part="waiting"]').textContent, /1 stop change is waiting/);
  assert.match(view.textContent, /Guindy Estate/);
  assert.match(view.textContent, /4 seats/);
  assert.match($('[data-part="not-riding"]').textContent, /Rohan Das/);
  assert.match($('[data-part="not-riding"]').textContent, /Morning/);
  await click($('[data-action="approve"]'));
  await settle();
  assert.deepEqual(source.calls.approved, ['sc-1']);
  await unmount();
});

test('requests: declining needs words, and they reach the source', async () => {
  const source = fakeSource({ stopChanges: { items: [ASKED], total: 1, page: 1, pageSize: 25, pending: 1 } });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'requests');
  await settle();
  await click($('[data-action="decline"]'));
  await settle();
  assert.equal($('[data-action="decline-confirm"]').disabled, true);
  {
    const area = $('#decline-reason');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area, 'That route is full.');
      area.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  }
  await settle();
  await click($('[data-action="decline-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.rejected, [{ id: 'sc-1', reason: 'That route is full.' }]);
  assert.equal($('[data-part="decline"]'), null);
  await unmount();
});

test('requests: a refusal says the server’s words and keeps the request; empty and no-access say so; a reader decides nothing', async () => {
  const refused = fakeSource({
    stopChanges: { items: [ASKED], total: 1, page: 1, pageSize: 25, pending: 1 },
    approveStopChange: new TransportError(409, 'The route’s vehicle is full.'),
  });
  const one = await mount(refused, { modules: OFFICE });
  await openTab(one.$, 'requests');
  await settle();
  await click(one.$('[data-action="approve"]'));
  await settle();
  assert.match(one.$('[data-view="requests"] [role="alert"]').textContent, /vehicle is full/);
  assert.ok(one.$('[data-action="approve"]'), 'still waiting');
  await one.unmount();

  const empty = await mount(fakeSource(), { modules: OFFICE });
  await openTab(empty.$, 'requests');
  await settle();
  assert.match(empty.$('[data-view="requests"] [data-state="empty"]').textContent, /No stop change is waiting/);
  await empty.unmount();

  const denied = await mount(fakeSource({ stopChanges: new TransportError(403) }), { modules: OFFICE });
  await openTab(denied.$, 'requests');
  await settle();
  assert.match(denied.$('[data-view="requests"] [role="alert"]').textContent, /do not have access/);
  await denied.unmount();

  const reader = await mount(fakeSource({ stopChanges: { items: [ASKED], total: 1, page: 1, pageSize: 25, pending: 1 } }), { modules: [{ key: 'transport', level: 'R' }] });
  await openTab(reader.$, 'requests');
  await settle();
  assert.equal(reader.$('[data-action="approve"]'), null);
  await reader.unmount();
});

test('papers: worst first with the counts, and a paper never recorded offers to record it', async () => {
  const source = fakeSource({
    papers: {
      items: [PAPER, { ...PAPER, paperId: null, paper: 'puc', number: null, expiresOn: null, state: 'missing' }],
      total: 2,
      page: 1,
      pageSize: 25,
      counts: { expired: 1, dueSoon: 0, missing: 1 },
    },
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'papers');
  await settle();
  const view = $('[data-view="papers"]');
  assert.match(view.textContent, /Fitness certificate/);
  assert.match(view.textContent, /Not recorded/);
  assert.match($('[data-count="expired"]').textContent, /1/);
  await click($('[data-count="expired"]'));
  await settle();
  assert.equal(source.calls.papers.at(-1).state, 'expired');
  await unmount();
});

test('papers: renewing sends the dates, then the scan; a scan that fails says the dates are in', async () => {
  const source = fakeSource({
    papers: { items: [PAPER], total: 1, page: 1, pageSize: 25, counts: { expired: 1, dueSoon: 0, missing: 0 } },
    setPaperScan: new TransportError(415, 'A scan must be a photo or a PDF.'),
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'papers');
  await settle();
  await click($('[data-action="edit-paper"]'));
  assert.ok($('[data-part="paper-editor"]').closest('[role="dialog"]'), 'the paper editor opens in a dialog');
  await settle();
  const input = $('#paper-scan');
  const file = new window.File(['nope'], 'x.txt');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await click($('[data-action="save-paper"]'));
  await settle();
  assert.equal(source.calls.setPaper[0].paper, 'fitness');
  assert.equal(source.calls.setPaper[0].expiresOn, '2026-11-01');
  assert.match($('[data-part="paper-editor"] [role="alert"]').textContent, /dates are saved/);
  assert.match($('[data-part="paper-editor"] [role="alert"]').textContent, /photo or a PDF/);
  await unmount();
});

test('papers: empty and no-access say so; a reader changes nothing', async () => {
  const empty = await mount(fakeSource(), { modules: OFFICE });
  await openTab(empty.$, 'papers');
  await settle();
  assert.ok(empty.$('[data-view="papers"] [data-state="empty"]'));
  await empty.unmount();
  const denied = await mount(fakeSource({ papers: new TransportError(403) }), { modules: OFFICE });
  await openTab(denied.$, 'papers');
  await settle();
  assert.match(denied.$('[data-view="papers"] [role="alert"]').textContent, /do not have access/);
  await denied.unmount();
  const reader = await mount(fakeSource({ papers: { items: [PAPER], total: 1, page: 1, pageSize: 25, counts: { expired: 1, dueSoon: 0, missing: 0 } } }), { modules: [{ key: 'transport', level: 'R' }] });
  await openTab(reader.$, 'papers');
  await settle();
  assert.equal(reader.$('[data-action="edit-paper"]'), null);
  await reader.unmount();
});

test('the log: what it adds up to, bad numbers are caught, and an entry reaches the source in paise', async () => {
  const source = fakeSource({
    vehicleLog: {
      items: [{ id: 'lg-1', kind: 'fuel', onDate: '2026-11-01', odometerKm: 1200, litres: 40, costPaise: 400000, note: null, nextServiceOn: null, nextServiceKm: null, recordedBy: 'Joseph' }],
      total: 1,
      page: 1,
      pageSize: 25,
      summary: { km: 500, litres: 40, costPaise: 750000, costPerKmPaise: 1500, lastOdometerKm: 1500, nextServiceOn: '2027-01-01', nextServiceKm: null, serviceDue: true },
    },
    addLogEntry: undefined,
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'fleetLog');
  await settle();
  assert.ok(source.calls.vehicleLog[0].filter.from && source.calls.vehicleLog[0].filter.to, 'always a date range');
  assert.match($('[data-part="cost-per-km"]').textContent, /15/);
  assert.match($('[data-part="next-service"]').textContent, /Service due/);

  await click($('[data-action="add-entry"]'));
  await settle();
  assert.match($('[data-part="log-form"] [role="alert"]').textContent, /Check the numbers/);
  assert.equal(source.calls.addLog, undefined, 'nothing sent');

  await type($('#log-kind'), 'fuel');
  await settle();
  await type($('#log-km'), '1600');
  await type($('#log-litres'), '12.5');
  await type($('#log-amount'), '1250.50');
  await click($('[data-action="add-entry"]'));
  await settle();

  assert.equal(source.calls.addLog[0].draft.kind, 'fuel');
  assert.equal(source.calls.addLog[0].draft.odometerKm, 1600);
  assert.equal(source.calls.addLog[0].draft.litres, 12.5);
  assert.equal(source.calls.addLog[0].draft.costPaise, 125050);
  await unmount();
});

test('an expired fitness or licence warns on the route, and the route can still be changed', async () => {
  const source = fakeSource();
  const overview = await source.overview();
  const warned = { ...overview, routes: overview.routes.map((r, i) => (i === 0 ? { ...r, warnings: ['fitness_expired', 'licence_expired'] } : r)) };
  const warnedSource = { ...source, overview: async () => warned };
  const { $, unmount } = await mount(warnedSource, { modules: OFFICE });
  await settle();
  const first = warned.routes[0];
  const pick = $(`[data-route="${first.id}"]`);
  if (pick) await click(pick);
  await settle();
  const part = $('[data-part="route-warnings"]');
  assert.ok(part, 'the warning is on the route');
  assert.match(part.textContent, /Fitness certificate has expired/);
  assert.match(part.textContent, /licence has expired/);
  assert.equal($('#rt-vehicle').disabled, false, 'a warning, not a block');
  await unmount();
});

test('pre-trip: a photo opens when there is one, and says none when there is not', async () => {
  const source = fakeSource({
    preTripChecks: {
      items: [{ ...FAILED_CHECK, id: 'ch-photo', hasPhoto: true }, { ...FAILED_CHECK, id: 'ch-none', hasPhoto: false }],
      total: 2,
      page: 1,
      pageSize: 25,
      byItem: [],
    },
  });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'preTrip');
  await settle();
  await click($('[data-action="open-photo"]'));
  await settle();
  assert.deepEqual(source.calls.photos, ['ch-photo']);
  assert.match($('[data-view="pre-trip"]').textContent, /None/);
  await unmount();
});

test('a parent phoned: the desk finds the pupil and marks them; a refusal keeps the form and says why', async () => {
  const source = fakeSource({ markNotRiding: new TransportError(409, 'Some of those days are already marked.') });
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await openTab($, 'requests');
  await settle();
  assert.equal($('[data-action="phoned-save"]').disabled, true, 'nobody chosen yet');
  await type($('#phoned-pupil'), 'Ish');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await settle();
  await click($('[data-action="phoned-pick"]'));
  await settle();
  await click($('[data-action="phoned-save"]'));
  await settle();
  assert.ok(source.calls.marked[0].studentId);
  assert.ok(source.calls.marked[0].idempotencyKey.startsWith('phoned:'));
  assert.match($('[data-part="phoned-error"]').textContent, /already marked/);
  await click($('[data-action="phoned-save"]'));
  await settle();
  assert.equal(source.calls.marked[1].idempotencyKey, source.calls.marked[0].idempotencyKey, 'a retry keeps its key');
  await unmount();
});

test('riding after all: a live mark can be called off; a reader sees neither form nor button', async () => {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const list = { items: [{ id: 'off-1', studentId: 'pu-2', studentName: 'Rohan Das', from: iso, to: iso, session: 'both', reason: null, requestedBy: 'Asha', active: true, routeCode: 'R-7' }], total: 1, page: 1, pageSize: 10 };
  const source = fakeSource({ notRidingList: list });
  const one = await mount(source, { modules: OFFICE });
  await openTab(one.$, 'requests');
  await settle();
  await click(one.$('[data-action="call-off"]'));
  await settle();
  assert.deepEqual(source.calls.calledOff, ['off-1']);
  await one.unmount();
  const reader = await mount(fakeSource({ notRidingList: list }), { modules: [{ key: 'transport', level: 'R' }] });
  await openTab(reader.$, 'requests');
  await settle();
  assert.equal(reader.$('[data-part="phoned-in"]'), null);
  assert.equal(reader.$('[data-action="call-off"]'), null);
  await reader.unmount();
});
