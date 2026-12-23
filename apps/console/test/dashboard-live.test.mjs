import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The dashboard, mounted, with its effects run (S1-WEB-40).
 *
 * dashboard.test.mjs renders to a string, which never leaves the loading
 * state. These mount the screen in jsdom with fakes for its three sources -
 * the summary, the approval queue and the audit trail - so what is asserted
 * is what a reader sees once the answers land: the real KPIs in their own
 * faces, "not marked yet today" in words with a way to mark it, and recent
 * activity in each of its states without the rest of the screen moving.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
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

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { DashboardScreen } = await import('../dist-test/dash/DashboardScreen.js');
const { activityStatus, whatHappened, actorName } = await import('../dist-test/dash/RecentActivity.js');
const { apiActivitySource, ActivityError } = await import('../dist-test/dash/activity.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');

/** The summary the API returns for a principal on a morning with everything. */
const summary = (over = {}) => ({
  asOf: '2026-09-07',
  kpis: [
    {
      key: 'attendance_today',
      label: 'Attendance today',
      value: '80.0%',
      note: '4 of 5 marked present',
      delta: '-3.3%',
      deltaTone: 'bad',
    },
    { key: 'students_enrolled', label: 'Students on the roll', value: '8', note: 'Across the school', delta: null, deltaTone: null },
    { key: 'registers_unmarked', label: 'Not yet marked', value: '3', note: 'of 8 students, today', delta: null, deltaTone: 'neutral' },
    {
      key: 'fees_collected',
      label: 'Fees collected today',
      value: '₹1,27,256',
      note: '₹1,37,256 this month',
      delta: '+174.5% vs Aug',
      deltaTone: 'good',
    },
    {
      key: 'teachers_today',
      label: 'Teachers available today',
      value: '38',
      note: 'of 42 teachers',
      delta: null,
      deltaTone: null,
      parts: [
        { key: 'available', label: 'Available', value: '38', highlight: true },
        { key: 'on_leave', label: 'On leave', value: '4', highlight: false },
      ],
    },
    { key: 'staff_on_leave', label: 'Staff on leave today', value: '2', note: 'of 5 staff', delta: null, deltaTone: null },
  ],
  attendance: [
    { date: '2026-09-04', present: 5, marked: 6, rate: 83.3 },
    { date: '2026-09-07', present: 4, marked: 5, rate: 80 },
  ],
  unavailable: [{ key: 'at_risk_students', label: 'At-risk students', reason: 'no_data_yet', item: 'S4-AI-03' }],
  ...over,
});

const event = (over = {}) => ({
  id: `evt-${Math.random().toString(36).slice(2)}`,
  occurredAt: '2026-09-07T04:44:00.000Z',
  action: 'student.updated',
  entityType: 'student',
  entityId: 'stu-1',
  actorKind: 'user',
  actorLabel: 'Priya Nair',
  actorRole: 'office_admin',
  hasChanges: true,
  impersonatedBy: null,
  reason: null,
  summary: 'Updated the guardian phone for Aarav Sharma',
  ...over,
});

const approvals = { waiting: async () => [], decide: async () => ({}) };
const activityOf = (recent) => ({ recent });
const never = () => new Promise(() => {});

async function mount({ load = async () => summary(), activity = activityOf(async () => [event()]) } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(DashboardScreen, { load, approvals, activity })));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return { container, unmount: () => act(async () => root.unmount()) };
}

/** The tile whose label reads exactly this. */
const tile = (container, label) =>
  [...container.querySelectorAll('article')].find((a) => a.textContent?.includes(label));

/** The recent activity panel, found by its heading. */
const panel = (container) =>
  [...container.querySelectorAll('section')].find(
    (s) => s.querySelector('h2')?.textContent?.includes('Recent activity'),
  );

// --------------------------------------------------------------- the tiles

test('teachers today: available is highlighted, and on leave stands beside it', async () => {
  const { container, unmount } = await mount();
  const teachers = tile(container, 'Teachers available today');
  assert.ok(teachers, 'no teachers tile');
  assert.match(teachers.textContent, /of 42 teachers/);
  assert.ok(teachers.querySelector('svg.lucide-user-check'), 'teachers should carry the user-check icon');
  assert.match(teachers.innerHTML, /--cos-pill-paid-bg/);

  const available = teachers.querySelector('[data-part="available"]');
  const away = teachers.querySelector('[data-part="on_leave"]');
  assert.equal(available?.textContent, '38 Available');
  assert.equal(away?.textContent, '4 On leave');
  // Highlighted: marked, filled and ringed in the success colour, and the
  // value itself in that colour. On leave is quiet.
  assert.equal(available.dataset.highlight, 'true');
  assert.match(available.className, /--cos-pill-paid-ink/);
  assert.match(available.className, /font-bold/);
  assert.equal(away.dataset.highlight, undefined);
  assert.doesNotMatch(away.className, /--cos-pill-paid/);
  const value = [...teachers.querySelectorAll('span')].find((el) => el.textContent === '38' && el.className.includes('text-metric'));
  assert.match(value?.className ?? '', /--cos-pill-paid-ink/);
  await unmount();
});

test('a tile without parts draws no pills and keeps its plain value', async () => {
  const { container, unmount } = await mount();
  const leave = tile(container, 'Staff on leave today');
  assert.equal(leave.querySelector('[data-part]'), null);
  const value = [...leave.querySelectorAll('span')].find((el) => el.className.includes('text-metric'));
  assert.doesNotMatch(value.className, /--cos-pill-paid-ink/);
  await unmount();
});

test('teachers today, not yours to see, is a dash with no pills', async () => {
  const { container, unmount } = await mount({
    load: async () =>
      summary({
        kpis: [],
        unavailable: [{ key: 'teachers_today', label: 'Teachers available today', reason: 'no_permission', item: null }],
      }),
  });
  const teachers = tile(container, 'Teachers available today');
  assert.ok(teachers, 'the refused tile was dropped');
  assert.match(teachers.textContent, /–/);
  assert.equal(teachers.querySelector('[data-part]'), null);
  await unmount();
});

test('fees collected wears the rupee in the finance tint, not the students’ people icon', async () => {
  const { container, unmount } = await mount();
  const fees = tile(container, 'Fees collected today');
  assert.ok(fees, 'no fees tile');
  assert.match(fees.textContent, /₹1,27,256/);
  assert.match(fees.textContent, /₹1,37,256 this month/);
  assert.ok(fees.querySelector('svg.lucide-indian-rupee'), 'fees should carry the rupee icon');
  assert.ok(!fees.querySelector('svg.lucide-users'));
  assert.match(fees.innerHTML, /--cos-module-finance-bg/);
  await unmount();
});

test('staff on leave wears a calendar-off, not the people icon', async () => {
  const { container, unmount } = await mount();
  const leave = tile(container, 'Staff on leave today');
  assert.ok(leave, 'no staff tile');
  assert.match(leave.textContent, /of 5 staff/);
  assert.ok(leave.querySelector('svg.lucide-calendar-off'));
  assert.ok(!leave.querySelector('svg.lucide-users'));
  await unmount();
});

test('every KPI has its own face', async () => {
  // Six real tiles, six different icons (the one missing tile, at-risk
  // students, is set aside until S4-AI-03). By position this was the same
  // people icon on every real tile.
  const { container, unmount } = await mount();
  const icons = [...container.querySelectorAll('article')]
    .map((a) => a.querySelector('svg')?.getAttribute('class') ?? '')
    .filter(Boolean);
  assert.equal(icons.length, 6);
  assert.equal(new Set(icons).size, 6);
  await unmount();
});

test('a fall is a red pill and good news a green one', async () => {
  // The tile tested for "down" and the API says "bad", so a falling rate
  // wore the green pill of good news.
  const { container, unmount } = await mount();
  const bad = tile(container, 'Attendance today').querySelector('[data-tone="bad"]');
  assert.ok(bad);
  assert.match(bad.className, /high-risk/);
  const good = tile(container, 'Fees collected today').querySelector('[data-tone="good"]');
  assert.match(good.className, /pill-paid/);
  await unmount();
});

test('attendance not marked today says so, names the last register, and links to the register', async () => {
  // Reported by the owner: the tile read "Not built yet — no item." on a
  // morning nobody had marked.
  const load = async () =>
    summary({
      kpis: summary().kpis.filter((k) => k.key !== 'attendance_today'),
      attendance: [{ date: '2026-09-04', present: 5, marked: 6, rate: 83.3 }],
      unavailable: [
        { key: 'attendance_today', label: 'Attendance today', reason: 'not_marked_today', item: null },
        ...summary().unavailable,
      ],
    });
  const { container, unmount } = await mount({ load });
  const attendance = tile(container, 'Attendance today');
  assert.ok(attendance);
  assert.match(attendance.textContent, /Not marked yet today\. Last register: 4 Sept?\./);
  assert.ok(!/Not built/.test(attendance.textContent));
  assert.ok(!/no item/.test(attendance.textContent));
  // A dash, not 0%.
  assert.match(attendance.textContent, /–/);
  const link = attendance.querySelector('a[href="/attendance"]');
  assert.ok(link, 'the tile should link to the register');
  assert.match(link.textContent, /Mark attendance/);
  await unmount();
});

// ------------------------------------------------------- recent activity

test('recent activity shows who, what and when, each a link to the audit trail', async () => {
  const entries = [
    event(),
    event({ actorKind: 'system', actorLabel: null, actorRole: null, summary: null, action: 'invoice.voided' }),
    event({ actorKind: 'ai', actorLabel: null, actorRole: null, summary: 'Proposed a seating plan for 8-A' }),
  ];
  const { container, unmount } = await mount({ activity: activityOf(async () => entries) });
  const rows = panel(container).querySelectorAll('a[data-activity]');
  assert.equal(rows.length, 3);
  for (const row of rows) assert.equal(row.getAttribute('href'), '/governance');

  assert.match(rows[0].textContent, /Updated the guardian phone for Aarav Sharma/);
  assert.match(rows[0].textContent, /Priya Nair · office_admin · /);
  assert.ok(rows[0].querySelector('time[datetime="2026-09-07T04:44:00.000Z"]'));
  // No summary: the action read as words, not as a key from the code.
  assert.match(rows[1].textContent, /Invoice voided/);
  assert.match(rows[1].textContent, /system/);
  // A model's event is marked as one.
  assert.match(rows[2].textContent, /AI/);
  await unmount();
});

test('recent activity asks for the latest six', async () => {
  let asked = null;
  const { unmount } = await mount({
    activity: activityOf(async (limit) => {
      asked = limit;
      return [];
    }),
  });
  assert.equal(asked, 6);
  await unmount();
});

test('while the trail loads, the panel shows skeleton rows and the KPIs do not wait', async () => {
  const { container, unmount } = await mount({ activity: activityOf(never) });
  assert.equal(panel(container).querySelectorAll('[data-skeleton="activity"]').length, 6);
  assert.ok(tile(container, 'Fees collected today'));
  await unmount();
});

test('an empty trail says what will appear', async () => {
  const { container, unmount } = await mount({ activity: activityOf(async () => []) });
  assert.match(panel(container).textContent, /Nothing has happened yet/);
  assert.match(panel(container).textContent, /Check again/);
  await unmount();
});

test('a trail that fails takes only its own panel down', async () => {
  const { container, unmount } = await mount({
    activity: activityOf(async () => {
      throw new ActivityError(500);
    }),
  });
  assert.match(panel(container).textContent, /Recent activity could not be loaded/);
  // The rest of the dashboard is untouched.
  assert.ok(tile(container, 'Fees collected today'));
  assert.ok(container.querySelector('[data-part="bar-chart"]'), 'the chart should still be drawn');
  await unmount();
});

test('a reader without the audit module is told so in the panel, and keeps the dashboard', async () => {
  const { container, unmount } = await mount({
    activity: activityOf(async () => {
      throw new ActivityError(403);
    }),
  });
  const text = panel(container).textContent;
  assert.ok(!/could not be loaded/.test(text));
  assert.match(text, /audit trail/i);
  assert.ok(tile(container, 'Staff on leave today'));
  await unmount();
});

// ---------------------------------------------------- the state, directly

const state = (over = {}) =>
  activityStatus({ t, entries: null, failure: null, offline: false, roles: ['principal'], onRetry: () => undefined, ...over });

test('the five states of recent activity', () => {
  assert.equal(state().kind, 'loading');
  assert.equal(state({ entries: [] }).kind, 'empty');
  assert.equal(state({ entries: [event()] }).kind, 'ready');
  assert.equal(state({ failure: 403 }).kind, 'noPermission');
  const failed = state({ failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing');
  // Offline is said as offline, not as a fault to report.
  const offline = state({ failure: 0, offline: true });
  assert.equal(offline.kind, 'error');
  assert.match(offline.what, /offline/);
});

test('an event is put into words', () => {
  assert.equal(whatHappened(event({ summary: '  ', action: 'role_grant.revoked' })), 'Role grant revoked');
  assert.equal(actorName(event({ actorLabel: null, actorKind: 'user' }), t), 'Someone');
  assert.equal(actorName(event({ actorLabel: null, actorKind: 'system' }), t), 'system');
});

test('the source asks the audit trail for a page of the given size, and carries a refusal', async () => {
  let query = null;
  const client = {
    GET: async (_path, init) => {
      query = init.params.query;
      return { data: { items: [event()], nextCursor: null }, response: { ok: true, status: 200 } };
    },
  };
  const items = await apiActivitySource(client).recent(6);
  assert.deepEqual(query, { limit: 6 });
  assert.equal(items.length, 1);

  const refusing = { GET: async () => ({ data: undefined, response: { ok: false, status: 403 } }) };
  await assert.rejects(apiActivitySource(refusing).recent(6), (e) => e instanceof ActivityError && e.status === 403);
});

test('Hindi has every recent-activity sentence', () => {
  const hi = stringsFor('hi');
  for (const key of ['activityFailed', 'activityOffline', 'activityRefresh', 'someone', 'notYet']) {
    assert.ok(hi.dash[key] && hi.dash[key] !== t.dash[key], key);
  }
  assert.ok(hi.dash.notMarkedToday('4 Sep').includes('4 Sep'));
});

test('S4-WEB-155: the at-risk tile is set aside until S4-AI-03, and the other missing panels still say why', async () => {
  const { SET_ASIDE } = await import('../dist-test/dash/DashboardScreen.js');
  assert.deepEqual([...SET_ASIDE], ['at_risk_students']);
  const load = async () =>
    summary({
      unavailable: [
        ...summary().unavailable,
        { key: 'library_loans', label: 'Library loans', reason: 'no_data_yet', item: 'S9-API-99' },
      ],
    });
  const { container, unmount } = await mount({ load });
  assert.equal(tile(container, 'At-risk students'), undefined, 'the at-risk tile is not drawn');
  assert.ok(!/S4-AI-03/.test(container.textContent));
  const other = tile(container, 'Library loans');
  assert.ok(other, 'another missing panel is still drawn');
  assert.match(other.textContent, /Not built yet — S9-API-99/);
  await unmount();
});
