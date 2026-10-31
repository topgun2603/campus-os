import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Live tracking in the console (S4-WEB-02): the screen on top of S4-TRA-02.
 *
 * Held here: the map's arithmetic (distance, a projection that keeps every
 * stop inside the box, which stop is passed, here or next); the signals the
 * live view already carries (stale, overspeed, a late start) and that none
 * fire with nothing wrong; that the stream is parsed past pings and split
 * chunks, reconnects when it ends and gives up on a 403; the five states; that
 * a person without the transport cell never asks where a bus is; that a route
 * between trips shows no bus at all; and that choosing another route closes
 * the old stream before opening the new one.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/transport/live',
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
const { TransportLiveScreen, liveStatus } = await import('../dist-test/transport/TransportLiveScreen.js');
const { distanceM, project, stopStates, signals, coverOf, schoolMinutes, secondsSince } = await import(
  '../dist-test/transport/live.js'
);
const { apiLiveSource, parseEvent, read } = await import('../dist-test/transport/live.source.js');
const { TransportError } = await import('../dist-test/transport/transport.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const stop = (seq, name, lat, over = {}) => ({
  id: `stop-${seq}`,
  seq,
  name,
  lat,
  lng: 76.95,
  radiusM: 100,
  pickupAt: null,
  dropAt: null,
  ...over,
});
const route = (over = {}) => ({
  id: 'route-7',
  branchId: 'branch-main',
  code: 'R-7',
  name: 'Saibaba Colony',
  status: 'active',
  riders: 31,
  vehicle: { id: 'veh-1', registrationNo: 'TN37BX4410', capacity: 38, flags: [] },
  driver: { id: 'crew-d', name: 'Murugan S' },
  attendant: { id: 'crew-a', name: 'Lakshmi R' },
  // Out of order on purpose: the map and the timeline draw them by place.
  stops: [stop(3, 'School gate', 11.03), stop(1, 'NSR Road', 11.01), stop(2, 'Gandhi Park', 11.02)],
  ...over,
});
const ROUTES = [route(), route({ id: 'route-3', code: 'R-3', name: 'Peelamedu' })];

const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const trip = (over = {}) => ({
  id: 'trip-1',
  routeId: 'route-7',
  routeCode: 'R-7',
  direction: 'to_school',
  serviceDate: '2026-10-31',
  startedAt: minutesAgo(20),
  endedAt: null,
  ...over,
});
const position = (over = {}) => ({ lat: 11.0205, lng: 76.95, speedKmh: 32, heading: 0, recordedAt: minutesAgo(0.1), stale: false, ...over });
const running = (over = {}) => ({ routeId: 'route-7', trip: trip(), position: position(), ...over });
const parked = { routeId: 'route-7', trip: null, position: null };

/** A source that remembers what it was asked; a test pushes live views and stream states into it. */
function fakeSource({ routes = ROUTES, routesError } = {}) {
  const calls = { routes: 0, watch: [], closed: [] };
  const watchers = new Map();
  return {
    calls,
    async routes() {
      calls.routes += 1;
      if (routesError) throw routesError;
      return routes;
    },
    async live() {
      throw new Error('the screen reads the stream, not the one-off view');
    },
    watch(routeId, onLive, onState) {
      calls.watch.push(routeId);
      watchers.set(routeId, { onLive, onState });
      return () => {
        calls.closed.push(routeId);
        watchers.delete(routeId);
      };
    },
    push: (routeId, live) =>
      act(async () => {
        const w = watchers.get(routeId);
        w?.onState('live');
        w?.onLive(live);
      }),
    state: (routeId, state) =>
      act(async () => {
        watchers.get(routeId)?.onState(state);
      }),
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale: 'en', setLocale: noop }, h(TransportLiveScreen, { source }));
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant() }, modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen),
    );
  });
  await settle();
  return {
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

const READER = [{ key: 'transport', level: 'R' }];
const NOTHING = [{ key: 'fees', level: 'A' }];

// ------------------------------------------------------------- the maths

test('distance is the haversine, and a projection keeps every stop inside the box', () => {
  // One hundredth of a degree of latitude is about 1.11 km anywhere.
  const d = distanceM({ lat: 11.01, lng: 76.95 }, { lat: 11.02, lng: 76.95 });
  assert.ok(Math.abs(d - 1112) < 5, `got ${d}`);

  const stops = route().stops;
  const view = project(stops, 800, 480, 56);
  for (const s of stops) {
    const p = view.at(s);
    assert.ok(p.x >= 55 && p.x <= 745 && p.y >= 55 && p.y <= 425, `${s.name} at ${p.x},${p.y}`);
  }
  // North is up.
  assert.ok(view.at(stops[0]).y < view.at(stops[1]).y, 'the northern stop is drawn higher');
  // One point alone is centred, not divided by zero.
  const one = project([{ lat: 11, lng: 77 }], 800, 480, 56).at({ lat: 11, lng: 77 });
  assert.deepEqual([Math.round(one.x), Math.round(one.y)], [400, 240]);
});

test('a bus just past a stop has passed it: the end of its leg is next, or here inside a geofence', () => {
  const stops = route().stops; // NSR Road 11.01, Gandhi Park 11.02, School gate 11.03, northwards
  assert.deepEqual(stopStates(stops, null), ['ahead', 'ahead', 'ahead']);
  // 170 m past Gandhi Park: nearer the park than the gate, but the park is behind it.
  assert.deepEqual(stopStates(stops, { lat: 11.0215, lng: 76.95 }), ['passed', 'passed', 'next']);
  // Halfway between NSR Road and Gandhi Park.
  assert.deepEqual(stopStates(stops, { lat: 11.015, lng: 76.95 }), ['passed', 'next', 'ahead']);
  // Inside Gandhi Park's geofence, either side of it.
  assert.deepEqual(stopStates(stops, { lat: 11.0196, lng: 76.95 }), ['passed', 'here', 'ahead']);
  assert.deepEqual(stopStates(stops, { lat: 11.0203, lng: 76.95 }), ['passed', 'here', 'ahead']);
  // Short of the first stop: nothing is passed yet.
  assert.deepEqual(stopStates(stops, { lat: 11.005, lng: 76.95 }), ['next', 'ahead', 'ahead']);
  // A one-stop route.
  const nsr = stops.find((s) => s.name === 'NSR Road');
  assert.deepEqual(stopStates([nsr], { lat: 11.0101, lng: 76.95 }), ['here']);
  assert.deepEqual(stopStates([nsr], { lat: 11.02, lng: 76.95 }), ['next']);
});

test('signals: stale, overspeed and a late start fire; nothing fires when nothing is wrong', () => {
  const now = new Date('2026-10-31T02:30:00Z'); // 08:00 in Coimbatore
  assert.equal(schoolMinutes(now), 8 * 60);
  assert.deepEqual(signals(running(), route().stops, now), []);

  const stale = signals(running({ position: position({ stale: true, recordedAt: '2026-10-31T02:25:00Z' }) }), [], now);
  assert.deepEqual(stale, [{ kind: 'stale', seconds: 300 }]);

  const fast = signals(running({ position: position({ speedKmh: 52.4 }) }), [], now);
  assert.deepEqual(fast, [{ kind: 'overspeed', kmh: 52 }]);
  assert.deepEqual(signals(running({ position: position({ speedKmh: 40 }) }), [], now), [], 'the limit itself is not over it');

  const timed = [stop(1, 'NSR Road', 11.01, { pickupAt: '07:40' })];
  assert.deepEqual(signals(parked, timed, now), [{ kind: 'lateStart', minutes: 20 }]);
  const early = [stop(1, 'NSR Road', 11.01, { pickupAt: '08:30' })];
  assert.deepEqual(signals(parked, early, now), [], 'not late before the first pickup');
  const longAgo = [stop(1, 'NSR Road', 11.01, { pickupAt: '06:00' })];
  assert.deepEqual(signals(parked, longAgo, now), [], 'a run long past is not a late start');

  assert.equal(secondsSince(new Date(now.getTime() + 5000).toISOString(), now), 0, 'a clock ahead reads as now');
  assert.deepEqual([0, 5, 6, 13].map(coverOf), [0, 5, 0, 1]);
});

// ------------------------------------------------------------ the stream

test('a stream is read past pings, across split chunks, and only its live events', async () => {
  assert.equal(parseEvent(': ping'), null);
  assert.deepEqual(parseEvent('event: live\ndata: {"a":1}'), { type: 'live', data: { a: 1 } });
  assert.equal(parseEvent('event: live\ndata: {broken'), null);

  const enc = new TextEncoder();
  const parts = [': ping\n\nevent: li', 've\ndata: {"routeId":"r","trip":null,', '"position":null}\n\nevent: other\ndata: {}\n\n'];
  const body = new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
  const heard = [];
  await read(body, (live) => heard.push(live));
  assert.deepEqual(heard, [{ routeId: 'r', trip: null, position: null }]);
});

test('the source reconnects when a stream ends, and gives up on a 403', async () => {
  const realFetch = globalThis.fetch;
  const asked = [];
  const answers = [
    () => new Response('event: live\ndata: {"routeId":"route-7","trip":null,"position":null}\n\n', { status: 200 }),
    () => new Response('{"message":"Not permitted on this route."}', { status: 403 }),
  ];
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), auth: init.headers.authorization });
    return (answers.shift() ?? answers[0])();
  };
  try {
    const states = [];
    const lives = [];
    const source = apiLiveSource({}, 'https://api.example', async () => 'tok');
    const stop = source.watch('route-7', (l) => lives.push(l), (s) => states.push(s));
    await new Promise((r) => setTimeout(r, 1300));
    stop();
    assert.equal(asked[0].url, 'https://api.example/v1/transport/routes/route-7/live/stream');
    assert.equal(asked[0].auth, 'Bearer tok');
    assert.equal(lives.length, 1);
    assert.deepEqual(states, ['live', 'reconnecting', 'refused']);
    assert.equal(asked.length, 2, 'nothing more is asked after a refusal');
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ------------------------------------------------------------ the states

test('the five states, from what the routes read said', () => {
  const base = { t, offline: false, roles: ['principal'], onRetry: noop, onOpenRoutes: noop };
  assert.equal(liveStatus({ ...base, routes: null, failure: null }).kind, 'loading');
  assert.equal(liveStatus({ ...base, routes: [], failure: null }).kind, 'empty');
  assert.equal(liveStatus({ ...base, routes: ROUTES, failure: null }).kind, 'ready');
  assert.equal(liveStatus({ ...base, routes: null, failure: 403 }).kind, 'noPermission');
  const failed = liveStatus({ ...base, routes: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing');
  assert.equal(liveStatus({ ...base, routes: null, failure: 0, offline: true }).what, t.transportLive.offline);
});

test('loading draws the layout in grey, then the routes and the map', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const source = fakeSource();
  const slow = { ...source, routes: async () => (await gate, ROUTES) };
  const ui = await mount(slow);
  assert.ok(ui.$('[data-part="skeleton"]'), 'a skeleton, not a spinner');
  await act(async () => release());
  await settle();
  assert.equal(ui.$('[data-part="skeleton"]'), null);
  assert.deepEqual(ui.$$('[data-route]').map((b) => b.dataset.route), ['R-7', 'R-3']);
  assert.ok(ui.$('svg[role="img"]').getAttribute('aria-label').includes('R-7'));
  await ui.unmount();
});

test('with no routes, the empty state points at the routes screen', async () => {
  const ui = await mount(fakeSource({ routes: [] }));
  assert.match(ui.text(), new RegExp(t.transportLive.emptyRoutes));
  assert.match(ui.text(), new RegExp(t.transportLive.openRoutes));
  await ui.unmount();
});

test('a failed read says nothing was written; a 403 is the no-permission state', async () => {
  const failed = await mount(fakeSource({ routesError: new TransportError(500) }));
  assert.match(failed.text(), new RegExp(t.transportLive.failed));
  await failed.unmount();
  const refused = await mount(fakeSource({ routesError: new TransportError(403) }));
  assert.equal(refused.$('[data-part="map"]'), null);
  assert.match(refused.text(), /transport/);
  await refused.unmount();
});

test('without the transport cell nothing is asked and no stream is opened', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: NOTHING });
  assert.equal(source.calls.routes, 0);
  assert.deepEqual(source.calls.watch, []);
  assert.equal(ui.$('[data-part="map"]'), null);
  await ui.unmount();
});

test('a running trip draws the bus, the stops in order and the crew; the timeline marks next', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: READER });
  assert.deepEqual(source.calls.watch, ['route-7']);
  assert.ok(ui.$('[data-part="connecting"]'), 'connecting until the first event');
  await source.push('route-7', running());
  await settle();

  assert.ok(ui.$('[data-part="bus"]'));
  assert.equal(ui.$('[data-part="bus"]').dataset.stale, 'false');
  assert.equal(ui.$('[data-part="watch"]').dataset.watch, 'live');
  assert.deepEqual(
    ui.$$('[data-part="timeline"] li').map((li) => li.dataset.stopState),
    ['passed', 'here', 'ahead'],
    'NSR Road, Gandhi Park, School gate - drawn by place',
  );
  assert.match(ui.$('[data-part="trip"]').textContent, /To school/);
  assert.match(ui.$('[data-part="trip"]').textContent, /32 km\/h/);
  assert.match(ui.text(), /Murugan S/);
  assert.match(ui.text(), /31 of 38 seats taken/);
  assert.ok(ui.$('[data-part="all-clear"]'));
  await ui.unmount();
});

test('between trips there is no bus at all, not the last place it was', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: READER });
  await source.push('route-7', parked);
  await settle();
  assert.equal(ui.$('[data-part="bus"]'), null);
  assert.ok(ui.$('[data-part="not-running"]'));
  assert.ok(ui.$$('[data-part="timeline"] li').every((li) => li.dataset.stopState === 'ahead'));
  await ui.unmount();
});

test('a stale fix greys the bus and raises a signal; speed over the limit is a signal too', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: READER });
  await source.push('route-7', running({ position: position({ stale: true, recordedAt: minutesAgo(4), speedKmh: 55 }) }));
  await settle();
  assert.equal(ui.$('[data-part="bus"]').dataset.stale, 'true');
  assert.deepEqual(ui.$$('[data-signal]').map((s) => s.dataset.signal), ['stale', 'overspeed']);
  assert.match(ui.$('[data-signal="overspeed"]').textContent, /55 km\/h/);
  await ui.unmount();
});

test('choosing another route closes the old stream first; a refused stream says so', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: READER });
  await click(ui.$('[data-route="R-3"]'));
  await settle();
  assert.deepEqual(source.calls.watch, ['route-7', 'route-3']);
  assert.deepEqual(source.calls.closed, ['route-7']);
  assert.equal(ui.$('[data-route="R-3"]').getAttribute('aria-pressed'), 'true');
  await source.state('route-3', 'refused');
  await settle();
  assert.ok(ui.$('[data-part="refused"]'));
  await ui.unmount();
  assert.deepEqual(source.calls.closed, ['route-7', 'route-3'], 'leaving the screen closes its stream');
});

test('offline keeps the last position on screen under the banner', async () => {
  const source = fakeSource();
  const ui = await mount(source, { modules: READER });
  await source.push('route-7', running());
  await settle();
  online = false;
  await act(async () => window.dispatchEvent(new window.Event('offline')));
  await settle();
  assert.ok(ui.$('[data-part="bus"]'), 'the last position stays');
  assert.match(ui.text(), /offline/i);
  online = true;
  await act(async () => window.dispatchEvent(new window.Event('online')));
  await ui.unmount();
});

test('Hindi has every live string', () => {
  const hi = stringsFor('hi').transportLive;
  for (const [key, value] of Object.entries(t.transportLive)) {
    assert.equal(typeof hi[key], typeof value, key);
  }
});
