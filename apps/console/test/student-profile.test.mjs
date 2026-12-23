import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The student profile (S4-WEB-94).
 *
 * Held here: the header with its three figures, each absent when its read is
 * refused; a tab that reads nothing until it is opened; a 403 in one part of a
 * tab drawn as no access there while the rest of the tab works; withheld fields
 * reading "Hidden for your role" and a masked Aadhaar shown as given; a tab's
 * loading, empty, failed and offline states; the tab in the address; Edit only
 * for a writer; Hindi; and no role names in the screen's source.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/students/s-1',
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { StudentProfileScreen } = await import('../dist-test/students/profile/StudentProfileScreen.js');
const { ProfileError, FeeWriteError } = await import('../dist-test/students/profile/profile.source.js');
const { toPaise } = await import('../dist-test/students/profile/CounterPaymentDialog.js');
const { awardsByYear, byExam, examPercent, weekOf, isTab } = await import('../dist-test/students/profile/ProfileTabs.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const RECORD = {
  id: 's-1',
  admissionNo: 'ADM-0042',
  fullName: 'Asha Menon',
  status: 'enrolled',
  branchId: 'branch-main',
  campusName: 'Anna Nagar Campus',
  className: 'Grade 8',
  sectionName: 'A',
  rollNumber: '17',
  photoUpdatedAt: null,
  dateOfBirth: '2014-06-12',
  gender: 'female',
  enrolledOn: '2026-06-03',
  addressLine: '12 Second Avenue',
  city: 'Chennai',
  state: 'Tamil Nadu',
  pinCode: '600040',
  emergencyContactName: 'Ravi Menon',
  emergencyContactPhone: '+919840012345',
  aadhaar: 'XXXX-XXXX-1234',
  apaarId: 'AP-77',
  pen: null,
  religion: null,
  socialCategory: 'OBC',
  motherTongue: 'Malayalam',
  nationality: 'Indian',
  previousSchool: null,
  // medicalNotes, allergies and bloodGroup are absent, as the API sends them when withheld.
  withheldFields: ['medicalNotes', 'allergies', 'bloodGroup', 'aadhaar'],
};

const money = (paise) => ({ paise, display: `₹${(paise / 100).toLocaleString('en-IN')}` });
const invoice = (over = {}) => ({
  id: 'inv-1',
  studentId: 's-1',
  number: 'INV-1',
  title: 'Term 1 tuition',
  academicYear: '2026-27',
  instalmentNo: 1,
  issuedOn: '2026-06-01',
  dueOn: '2026-06-15',
  net: money(1500000),
  paid: money(300000),
  owed: money(1200000),
  status: 'part_paid',
  payable: true,
  ...over,
});
const result = (over = {}) => ({
  examId: 'ex-2',
  examName: 'Half yearly',
  academicYear: '2026-27',
  subjectId: 'sub-m',
  subjectName: 'Mathematics',
  marks: 80,
  absent: false,
  totalMarks: 100,
  percentage: 80,
  grade: 'A2',
  gradePoint: 9,
  passed: true,
  gradeRemark: null,
  gradingScale: null,
  gradeNote: null,
  remark: null,
  signedOffBy: 'Exam cell',
  publishedAt: '2026-10-10T05:00:00.000Z',
  ...over,
});
const award = (over = {}) => ({
  id: 'aw-1',
  studentId: 's-1',
  branchId: 'branch-main',
  title: 'Inter-school chess, first place',
  category: 'sports',
  level: 'district',
  awardedOn: '2026-09-12',
  academicYear: '2026-27',
  note: null,
  certificate: null,
  recordedBy: 'Office',
  recordedAt: '2026-09-13T05:00:00.000Z',
  updatedAt: '2026-09-13T05:00:00.000Z',
  ...over,
});

const DATA = {
  student: RECORD,
  attendance: {
    studentId: 's-1',
    month: '2026-11',
    from: '2026-11-01',
    to: '2026-11-13',
    minimumOthers: 5,
    child: { daysMarked: 10, daysAttended: 9, ratePercent: 90 },
    wholeClass: { classId: 'c-8', className: 'Grade 8', ratePercent: 94, days: 10, withheld: null },
  },
  invoices: [invoice(), invoice({ id: 'inv-2', number: 'INV-2', status: 'paid', owed: money(0), paid: money(1500000) })],
  receipts: [],
  paymentsInProgress: [],
  mandates: [],
  results: [
    result(),
    result({ subjectId: 'sub-s', subjectName: 'Science', marks: 70, percentage: 70, grade: 'B1' }),
    result({ examId: 'ex-1', examName: 'Unit test 1', publishedAt: '2026-07-01T05:00:00.000Z', percentage: 50, marks: 25, totalMarks: 50 }),
  ],
  examComparison: { studentId: 's-1', minimumOthers: 5, subjects: [] },
  homework: [],
  streak: { studentId: 's-1', today: '2026-11-14', timeZone: 'Asia/Kolkata', current: 4, best: 9, learnedToday: true, lastLearnedOn: '2026-11-14', offDays: [0], days: [] },
  practice: { studentId: 's-1', attempts: 0, setsAttempted: 0, rightThisWeek: 0, rightLastWeek: 0, lastPractisedAt: null, days: [], sets: [] },
  awards: [
    award({ id: 'aw-old', title: 'Best handwriting', category: 'academic', level: 'class', awardedOn: '2025-12-01', academicYear: '2025-26' }),
    award(),
    award({ id: 'aw-new', title: 'State science fair', category: 'academic', level: 'state', awardedOn: '2026-11-01' }),
  ],
  transport: { studentId: 's-1', assignment: { id: 'as-1', branchId: 'branch-main', studentId: 's-1', studentName: 'Asha Menon', routeId: 'r-1', routeCode: 'R-7', stopId: 'st-1', stopName: 'Anna Nagar Roundtana', startsOn: '2026-06-03', endsOn: null }, stop: { id: 'st-1', seq: 3, name: 'Anna Nagar Roundtana', lat: 0, lng: 0, radiusM: 100, pickupAt: '07:25', dropAt: '15:40' }, routeCodeToday: 'R-7', notRidingToday: null, today: [] },
  riding: { notRiding: [], stopChanges: [], routes: [] },
  consent: { studentId: 's-1', studentName: 'Asha Menon', admissionNo: 'ADM-0042', purposes: [{ purpose: 'school_administration', state: 'granted', latest: null }], history: [] },
  certificates: [],
  loans: [],
  timetable: { as: 'guardian', studentId: 's-1', staffId: null, from: '2026-11-09', to: '2026-11-15', periods: [], days: [], holidays: [] },
  history: [
    { id: 'au-1', occurredAt: '2026-11-01T05:00:00.000Z', action: 'student.updated', entityType: 'student', entityId: 's-1', actorKind: 'user', actorLabel: 'Office Clerk', hasChanges: true, summary: 'Address changed' },
  ],
};

/**
 * A source that answers from DATA, counts every call, and fails or hangs on
 * request. `fail[method]` is a status to throw; `hang` holds a read open.
 */
function fakeSource({ fail = {}, hang = new Set(), data = {} } = {}) {
  const calls = {};
  const answers = { ...DATA, ...data };
  const source = { photoUrl: (id) => `/v1/students/${id}/photo` };
  for (const method of Object.keys(DATA)) {
    source[method] = async () => {
      calls[method] = (calls[method] ?? 0) + 1;
      if (hang.has(method)) return new Promise(() => undefined);
      if (method in fail) throw new ProfileError(fail[method]);
      return structuredClone(answers[method]);
    };
  }
  // S4-WEB-148: the printable page, as a little document naming what was asked.
  calls.printable = [];
  source.printable = async (doc, options) => {
    calls.printable.push({ doc, options });
    if (fail.printable !== undefined) throw new ProfileError(fail.printable);
    return `<!doctype html><html><body><h2 data-printed="${doc.kind}">${doc.label} ${options.lang} ${options.copies}</h2></body></html>`;
  };
  // S4-WEB-150: money at the counter, and a cheque taken back.
  calls.recorded = [];
  source.recordCounterPayment = async (invoiceId, body) => {
    calls.recorded.push({ invoiceId, body });
    if (fail.record !== undefined) throw new FeeWriteError(fail.record, fail.recordSaid ?? '');
    return {
      paymentId: `pay-new-${calls.recorded.length}`,
      receiptNo: 'RCT-MAIN/2627/00031',
      amountPaise: body.amountPaise,
      method: body.method,
      paidOn: body.paidOn,
      invoice: { id: invoiceId, number: 'INV-1', status: 'part_paid', outstandingPaise: 1200000 - body.amountPaise },
      replayed: false,
    };
  };
  calls.bounced = [];
  source.bounceCheque = async (paymentId, body) => {
    calls.bounced.push({ paymentId, body });
    if (fail.bounce !== undefined) throw new FeeWriteError(fail.bounce, '');
    return { paymentId, receiptNo: 'RCT-MAIN/2627/00020', returnedOn: body.returnedOn, invoice: { id: 'inv-1', number: 'INV-1', status: 'part_paid', outstandingPaise: 1500000 } };
  };
  return { source, calls, fail };
}

const students = {
  classes: async () => [],
  update: async (_id, draft) => ({ ...RECORD, ...draft }),
  setPhoto: async () => undefined,
  photoUrl: (id) => `/v1/students/${id}/photo`,
  admission: async () => null,
};
const guardians = { list: () => new Promise(() => undefined) };
const kits = { handouts: async () => [] };
const lookups = { list: async () => ({ key: 'gender', options: [] }), lists: async () => [] };

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

/** The route's job, played by a component: the tab is state, and every change is recorded. */
function Harness({ initialTab, onTabs, ...props }) {
  const [tab, setTab] = useState(initialTab);
  return h(StudentProfileScreen, {
    ...props,
    tab,
    onTab: (next) => {
      onTabs.push(next);
      setTab(next);
    },
  });
}

async function mount(fake, { tab = 'overview', modules, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const tabs = [];
  const screen = h(
    LanguageProvider,
    { locale, setLocale: noop },
    h(Harness, { initialTab: tab, onTabs: tabs, studentId: 's-1', source: fake.source, students, guardians, kits, lookups }),
  );
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant() }, modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen),
    );
  });
  await settle();
  return {
    container,
    tabs,
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    text: () => container.textContent,
    part: (id) => container.querySelector(`[data-part="${id}"]`),
    openTab: async (key) => {
      const trigger = [...container.querySelectorAll('[role="tab"]')].find((b) => b.id.endsWith(`-tab-${key}`));
      await act(async () => {
        trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });
      await settle();
    },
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

// ------------------------------------------------------------------ header

test('the header: photo, name, numbers, class, campus, status and three figures', async () => {
  const m = await mount(fakeSource());
  const header = m.part('profile-header');
  assert.ok(header, 'a header');
  assert.match(header.textContent, /Asha Menon/);
  assert.match(header.textContent, /ADM-0042/);
  assert.match(header.textContent, /Roll no\. 17/);
  assert.match(header.textContent, /Grade 8-A/);
  assert.match(header.textContent, /Anna Nagar Campus/);
  assert.equal(m.$('[data-part="status"]').textContent, t.students.statuses.enrolled);
  assert.match(m.$('[data-figure="attendance"]').textContent, /90%/);
  assert.match(m.$('[data-figure="attendance"]').textContent, /9 of 10 days/);
  assert.match(m.$('[data-figure="fees"]').textContent, /₹12,000/);
  assert.match(m.$('[data-figure="fees"]').textContent, /1 bill open/);
  // The latest exam published, the mean of the subjects sat: (80 + 70) / 2.
  assert.match(m.$('[data-figure="result"]').textContent, /75%/);
  assert.match(m.$('[data-figure="result"]').textContent, /Half yearly/);
  await m.unmount();
});

test('a figure whose read is refused is simply not there; one that failed says unavailable', async () => {
  const m = await mount(fakeSource({ fail: { invoices: 403, results: 500 } }));
  assert.equal(m.$('[data-figure="fees"]'), null, 'no fees figure, and no error for it');
  assert.ok(m.$('[data-figure="attendance"]'));
  assert.equal(m.$('[data-figure="result"]').dataset.state, 'failed');
  assert.match(m.$('[data-figure="result"]').textContent, new RegExp(t.look.unavailable));
  assert.equal(m.$('[data-screen="student-profile"]').dataset.state, 'ready');
  await m.unmount();
});

test('a record the reader may not open is the no-permission state; a missing one says so', async () => {
  const denied = await mount(fakeSource({ fail: { student: 403 } }));
  assert.equal(denied.$('[data-screen="student-profile"]').dataset.state, 'denied');
  assert.ok(denied.$('[data-state="noPermission"]'));
  assert.equal(denied.$('[role="tab"]'), null, 'no tabs without a record');
  await denied.unmount();

  const loading = await mount(fakeSource({ hang: new Set(['student']) }));
  assert.equal(loading.$('[data-screen="student-profile"]').dataset.state, 'loading');
  assert.ok(loading.$('[data-slot="skeleton"]'));
  await loading.unmount();
});

// -------------------------------------------------------------------- tabs

test('a tab reads nothing until it is opened, and opening it puts it in the address', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  for (const method of ['transport', 'riding', 'awards', 'history', 'loans', 'consent', 'mandates', 'homework']) {
    assert.equal(fake.calls[method], undefined, `${method} read before its tab was opened`);
  }
  await m.openTab('transport');
  assert.deepEqual(m.tabs, ['transport']);
  assert.equal(fake.calls.transport, 1);
  assert.equal(fake.calls.riding, 1);
  assert.match(m.part('transport').textContent, /R-7 · Anna Nagar Roundtana/);
  assert.match(m.part('transport').textContent, /Pickup 07:25/);
  assert.equal(fake.calls.awards, undefined, 'only the opened tab');
  await m.unmount();
});

test('the header and the tabs share a read: Attendance does not ask twice', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await m.openTab('attendance');
  assert.equal(fake.calls.attendance, 1);
  assert.match(m.part('attendance').textContent, /94%/);
  await m.unmount();
});

test('a 403 in one part of a tab is no access there, and the rest of the tab works', async () => {
  const m = await mount(fakeSource({ fail: { mandates: 403 } }), { tab: 'fees' });
  assert.equal(m.part('mandates').dataset.state, 'denied');
  assert.match(m.part('mandates').textContent, new RegExp(t.profile.part.denied));
  assert.equal(m.part('invoices').dataset.state, 'ready');
  assert.ok(m.$('[data-invoice="inv-1"]'));
  assert.equal(m.part('receipts').dataset.state, 'empty');
  assert.match(m.part('receipts').textContent, new RegExp(t.profile.fees.noReceipts));
  assert.equal(m.$('[data-screen="student-profile"]').dataset.state, 'ready', 'the page is not broken');
  await m.unmount();
});

test('withheld fields say Hidden for your role; a masked Aadhaar is shown as given', async () => {
  const m = await mount(fakeSource());
  const field = (key) => m.$(`[data-field="${key}"]`);
  for (const key of ['medicalNotes', 'allergies', 'bloodGroup']) {
    assert.equal(field(key).textContent, 'Hidden for your role', key);
    assert.equal(field(key).dataset.withheld, 'true');
  }
  assert.equal(field('aadhaar').textContent, 'XXXX-XXXX-1234');
  assert.equal(field('aadhaar').dataset.withheld, undefined);
  assert.equal(field('previousSchool').textContent, t.profile.notRecorded, 'absent and not withheld is not recorded');
  assert.equal(field('motherTongue').textContent, 'Malayalam');
  assert.equal(field('campusName').textContent, 'Anna Nagar Campus');
  await m.unmount();
});

test('a tab draws loading, empty, failed and offline in its own card, and Try again reads afresh', async () => {
  const loading = await mount(fakeSource({ hang: new Set(['history']) }), { tab: 'history' });
  assert.equal(loading.part('history').dataset.state, 'loading');
  assert.ok(loading.part('history').querySelector('[data-slot="skeleton"]'));
  await loading.unmount();

  const empty = await mount(fakeSource({ data: { history: [] } }), { tab: 'history' });
  assert.equal(empty.part('history').dataset.state, 'empty');
  assert.match(empty.part('history').textContent, new RegExp(t.profile.history.none));
  await empty.unmount();

  const fake = fakeSource({ fail: { history: 500 } });
  const failed = await mount(fake, { tab: 'history' });
  assert.equal(failed.part('history').dataset.state, 'failed');
  assert.match(failed.part('history').textContent, new RegExp(t.profile.part.failed));
  delete fake.fail.history;
  await click(failed.part('history').querySelector('[data-action="retry"]'));
  await settle();
  assert.equal(failed.part('history').dataset.state, 'ready');
  assert.match(failed.part('history').textContent, /Address changed/);
  assert.match(failed.part('history').textContent, /by Office Clerk/);
  assert.equal(fake.calls.history, 2);
  await failed.unmount();

  const offline = await mount(fakeSource({ fail: { history: 0 } }), { tab: 'history' });
  assert.equal(offline.part('history').dataset.state, 'offline');
  assert.match(offline.part('history').textContent, new RegExp(t.profile.part.offline));
  await offline.unmount();
});

test('opened at ?tab=awards: the awards, newest first, grouped by year, level as a badge', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'awards' });
  assert.equal(m.$('[role="tab"][aria-selected="true"]').textContent, t.profile.tabs.awards);
  assert.equal(fake.calls.awards, 1);
  const years = m.$$('[data-year]').map((s) => s.dataset.year);
  assert.deepEqual(years, ['2026-27', '2025-26']);
  const order = m.$$('[data-award]').map((a) => a.dataset.award);
  assert.deepEqual(order, ['aw-new', 'aw-1', 'aw-old']);
  assert.match(m.$('[data-award="aw-new"]').textContent, /State/);
  // Writing awards is held in student-awards.test.mjs (S4-WEB-95).
  await m.unmount();
});

test('Edit is offered to a writer and opens the student dialog; a reader sees no Edit', async () => {
  const reader = await mount(fakeSource(), { modules: [{ key: 'student_records', level: 'R' }] });
  assert.equal(reader.$('[data-action="edit-student"]'), null);
  await reader.unmount();

  const writer = await mount(fakeSource(), { modules: [{ key: 'student_records', level: 'W' }] });
  await click(writer.$('[data-action="edit-student"]'));
  await settle();
  assert.ok(window.document.querySelector('[role="dialog"]'), 'the student dialog');
  await writer.unmount();
});

// --------------------------------------------------------------- the rules

test('the helpers: exams newest first, awards by year, the week, the tab names', () => {
  const exams = byExam(DATA.results);
  assert.deepEqual(exams.map((e) => e.examId), ['ex-2', 'ex-1']);
  assert.equal(examPercent(exams[0].lines), 75);
  assert.equal(examPercent([result({ absent: true, percentage: null })]), null);
  assert.deepEqual(awardsByYear(DATA.awards).map((y) => y.items.length), [2, 1]);
  assert.deepEqual(weekOf(new Date(2026, 10, 14)), { from: '2026-11-09', to: '2026-11-15' });
  assert.ok(isTab('history'));
  assert.ok(!isTab('marks'));
});

test('Hindi: the profile is in Hindi and every key has both', async () => {
  const m = await mount(fakeSource(), { locale: 'hi' });
  const hi = stringsFor('hi').profile;
  assert.match(m.text(), new RegExp(hi.tabs.overview));
  assert.match(m.text(), new RegExp(hi.figures.fees));
  assert.match(m.text(), new RegExp(hi.hiddenForRole));
  await m.unmount();
  const walk = (en, other, path) => {
    for (const [k, v] of Object.entries(en)) {
      assert.equal(typeof other[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, other[k], `${path}.${k}`);
    }
  };
  walk(t.profile, hi, 'profile');
});

test('the profile files carry no role names and no hand-rolled transitions', () => {
  for (const file of ['StudentProfileScreen.tsx', 'ProfileTabs.tsx', 'Part.tsx', 'profile.source.ts', 'Awards.tsx', 'PrintDialog.tsx', 'CounterPaymentDialog.tsx']) {
    const src = readFileSync(join(HERE, '..', 'src', 'students', 'profile', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[|'(teacher|principal|accountant|parent|admin)'/.test(src), file);
    assert.ok(!/transition-|animate-|@keyframes/.test(src), file);
  }
});

// ------------------------------------------------------------------ printing (S4-WEB-148)

const doc$ = (sel) => window.document.querySelector(sel);
const printDialog = () => doc$('[data-dialog="print"]');
const frameHtml = () => doc$('[data-dialog="print"] iframe')?.getAttribute('srcdoc') ?? '';
const RECEIPTS = [
  { id: 'pay-1', receiptNo: 'RCT/2627/00012', amount: money(300000), method: 'cash', status: 'succeeded', invoiceNumber: 'INV-1', invoiceTitle: 'Term 1 tuition', paidAt: '2026-06-10T10:30:00+05:30' },
  { id: 'pay-2', receiptNo: null, amount: money(100000), method: 'upi', status: 'succeeded', invoiceNumber: 'INV-1', invoiceTitle: 'Term 1 tuition', paidAt: '2026-06-11T10:30:00+05:30' },
];
const closePrint = async () => {
  await click(doc$('[data-action="print-close"]'));
  await settle();
};

test('every bill has Print, which opens the preview of the very page that prints', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'fees' });
  const buttons = m.$$('[data-part="invoices"] [data-action="print-bill"]');
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].getAttribute('aria-label'), 'Print bill INV-1');
  assert.equal(printDialog(), null);
  await click(buttons[0]);
  await settle();
  assert.ok(printDialog(), 'the print dialog opens over the page');
  assert.match(printDialog().textContent, /Bill INV-1/);
  assert.deepEqual(fake.calls.printable.at(-1), { doc: { kind: 'bill', invoiceId: 'inv-1', label: 'INV-1' }, options: { lang: 'en', copies: 'one' } });
  // A frame that runs nothing: same origin and modals, so this page can call its print; no scripts.
  const frame = doc$('[data-dialog="print"] iframe');
  assert.equal(frame.getAttribute('sandbox'), 'allow-same-origin allow-modals');
  assert.match(frameHtml(), /INV-1 en one/);
  await closePrint();
  assert.equal(printDialog(), null);
  await m.unmount();
});

test('language and copies re-read the page; Print prints the frame and Download saves it', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'fees' });
  await click(m.$('[data-action="print-bill"]'));
  await settle();
  await click(doc$('[data-print-lang="ta"]'));
  await settle();
  assert.match(frameHtml(), /INV-1 ta one/);
  await click(doc$('[data-print-copies="both"]'));
  await settle();
  assert.match(frameHtml(), /INV-1 ta both/);
  assert.equal(doc$('[data-print-copies="both"]').getAttribute('aria-pressed'), 'true');

  let printed = 0;
  // The frame's own window prints; stand one in that counts.
  Object.defineProperty(doc$('[data-dialog="print"] iframe'), 'contentWindow', {
    configurable: true,
    value: { focus: () => undefined, print: () => { printed += 1; } },
  });
  await click(doc$('[data-action="print-now"]'));
  assert.equal(printed, 1);

  const saved = [];
  const createObjectURL = globalThis.URL.createObjectURL;
  const revokeObjectURL = globalThis.URL.revokeObjectURL;
  globalThis.URL.createObjectURL = (blob) => {
    saved.push(blob);
    return 'blob:print';
  };
  globalThis.URL.revokeObjectURL = () => undefined;
  const anchorClick = window.HTMLAnchorElement.prototype.click;
  let downloadName = null;
  window.HTMLAnchorElement.prototype.click = function () {
    downloadName = this.download;
  };
  try {
    await click(doc$('[data-action="print-download"]'));
  } finally {
    globalThis.URL.createObjectURL = createObjectURL;
    globalThis.URL.revokeObjectURL = revokeObjectURL;
    window.HTMLAnchorElement.prototype.click = anchorClick;
  }
  assert.equal(saved.length, 1);
  assert.equal(saved[0].type, 'text/html;charset=utf-8');
  assert.equal(downloadName, 'INV-1-both.html');
  await closePrint();
  await m.unmount();
});

test('Print all bills prints the pupil’s newest year as one document', async () => {
  const fake = fakeSource({ data: { invoices: [invoice(), invoice({ id: 'inv-9', number: 'INV-9', academicYear: '2025-26' })] } });
  const m = await mount(fake, { tab: 'fees' });
  await click(m.$('[data-part="invoices"] [data-action="print-all-bills"]'));
  await settle();
  assert.deepEqual(fake.calls.printable.at(-1).doc, { kind: 'year', studentId: 's-1', academicYear: '2026-27', label: '2026-27' });
  assert.match(printDialog().textContent, /All bills, 2026-27/);
  await closePrint();
  await m.unmount();
  // No bills, no Print all.
  const none = await mount(fakeSource({ data: { invoices: [] } }), { tab: 'fees' });
  assert.equal(none.$('[data-action="print-all-bills"]'), null);
  await none.unmount();
});

test('a receipt with a number prints; one without has no Print', async () => {
  const fake = fakeSource({ data: { receipts: RECEIPTS } });
  const m = await mount(fake, { tab: 'fees' });
  const buttons = m.$$('[data-part="receipts"] [data-action="print-receipt"]');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].getAttribute('aria-label'), 'Print receipt RCT/2627/00012');
  await click(buttons[0]);
  await settle();
  assert.deepEqual(fake.calls.printable.at(-1).doc, { kind: 'receipt', paymentId: 'pay-1', label: 'RCT/2627/00012' });
  assert.match(printDialog().textContent, /Receipt RCT\/2627\/00012/);
  await closePrint();
  await m.unmount();
});

test('offline says so with Try again; a refusal says so with no retry, and Print waits for a page', async () => {
  const fake = fakeSource({ fail: { printable: 0 } });
  const m = await mount(fake, { tab: 'fees' });
  await click(m.$('[data-action="print-bill"]'));
  await settle();
  assert.equal(doc$('[data-part="print-preview"]').getAttribute('data-state'), 'failed');
  assert.match(doc$('[data-part="print-preview"]').textContent, /You are offline/);
  assert.equal(doc$('[data-action="print-now"]').disabled, true);
  assert.equal(doc$('[data-action="print-download"]').disabled, true);
  const asked = fake.calls.printable.length;
  fake.fail.printable = undefined;
  await click(doc$('[data-action="print-retry"]'));
  await settle();
  assert.equal(fake.calls.printable.length, asked + 1);
  assert.equal(doc$('[data-part="print-preview"]').getAttribute('data-state'), 'ready');
  assert.equal(doc$('[data-action="print-now"]').disabled, false);
  await closePrint();
  await m.unmount();

  const refused = await mount(fakeSource({ fail: { printable: 403 } }), { tab: 'fees' });
  await click(refused.$('[data-action="print-bill"]'));
  await settle();
  assert.match(doc$('[data-part="print-preview"]').textContent, /not allowed to print this/);
  assert.equal(doc$('[data-action="print-retry"]'), null);
  await closePrint();
  await refused.unmount();
});

test('in Hindi the page starts in Hindi and the dialog speaks it', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'fees', locale: 'hi' });
  await click(m.$('[data-action="print-bill"]'));
  await settle();
  assert.equal(fake.calls.printable.at(-1).options.lang, 'hi');
  assert.match(printDialog().textContent, /बिल INV-1/);
  assert.match(printDialog().textContent, /दोनों प्रतियाँ/);
  await closePrint();
  await m.unmount();
});

// ------------------------------------------------------------------ the counter (S4-WEB-150)

const typeIn = async (el, v) => {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};
const recordDialog = () => doc$('[data-dialog="record-payment"]');
const inRecord = (sel) => doc$(`[data-dialog="record-payment"] ${sel}`);
const CHEQUES = [
  { id: 'pay-c', receiptNo: 'RCT-MAIN/2627/00020', amount: money(300000), method: 'cheque', status: 'succeeded', invoiceNumber: 'INV-1', invoiceTitle: 'Term 1 tuition', paidAt: '2026-06-10T10:30:00+05:30' },
  { id: 'pay-k', receiptNo: 'RCT-MAIN/2627/00021', amount: money(100000), method: 'cash', status: 'succeeded', invoiceNumber: 'INV-1', invoiceTitle: 'Term 1 tuition', paidAt: '2026-06-11T10:30:00+05:30' },
];

test('rupees typed are paise sent: commas, a point, and nonsense', () => {
  assert.equal(toPaise('12,000'), 1200000);
  assert.equal(toPaise('7700.5'), 770050);
  assert.equal(toPaise('₹ 99.99'), 9999);
  assert.equal(toPaise('12.345'), null);
  assert.equal(toPaise('twelve'), null);
  assert.equal(toPaise(''), null);
});

test('a bill still owed has Record payment, a paid one has not, and a reader sees neither', async () => {
  const m = await mount(fakeSource(), { tab: 'fees' });
  const buttons = m.$$('[data-part="invoices"] [data-action="record-payment"]');
  assert.equal(buttons.length, 1, 'only the bill that still owes');
  assert.equal(buttons[0].closest('[data-invoice]').getAttribute('data-invoice'), 'inv-1');
  await m.unmount();

  const reader = await mount(fakeSource(), { tab: 'fees', modules: [{ key: 'invoicing_payments', level: 'R' }] });
  assert.equal(reader.$$('[data-action="record-payment"]').length, 0);
  await reader.unmount();
  const writer = await mount(fakeSource(), { tab: 'fees', modules: [{ key: 'invoicing_payments', level: 'W' }] });
  assert.equal(writer.$$('[data-action="record-payment"]').length, 1);
  await writer.unmount();
});

test('cash: the dialog starts at what is owed, records it, reads the bills again, and prints the new receipt', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'fees' });
  const readsBefore = fake.calls.invoices;
  await click(m.$('[data-action="record-payment"]'));
  await settle();
  assert.ok(recordDialog(), 'a dialog, not the page growing');
  assert.match(recordDialog().textContent, /Still owed on this bill: ₹12,000/);
  assert.equal(inRecord('[data-field="amount"]').value, '12000');
  await typeIn(inRecord('[data-field="amount"]'), '7,700');
  await click(inRecord('[data-action="save"]'));
  await settle();

  assert.equal(fake.calls.recorded.length, 1);
  const sent = fake.calls.recorded[0];
  assert.equal(sent.invoiceId, 'inv-1');
  assert.equal(sent.body.amountPaise, 770000);
  assert.equal(sent.body.method, 'cash');
  assert.match(sent.body.idempotencyKey, /^[0-9a-f-]{36}$/);
  assert.equal(sent.body.chequeNo, undefined);
  assert.match(recordDialog().textContent, /Recorded as receipt RCT-MAIN\/2627\/00031\. Still owed on the bill: ₹4,300/);
  assert.equal(fake.calls.invoices, readsBefore + 1, 'the bills are read again');

  await click(inRecord('[data-action="print-new-receipt"]'));
  await settle();
  assert.equal(recordDialog(), null);
  assert.deepEqual(fake.calls.printable.at(-1).doc, { kind: 'receipt', paymentId: 'pay-new-1', label: 'RCT-MAIN/2627/00031' });
  await closePrint();
  await m.unmount();
});

test('a cheque asks for its number and bank, a transfer for its UTR, and too much is stopped before sending', async () => {
  const fake = fakeSource();
  const m = await mount(fake, { tab: 'fees' });
  await click(m.$('[data-action="record-payment"]'));
  await settle();

  await typeIn(inRecord('[data-field="amount"]'), '12001');
  await click(inRecord('[data-action="save"]'));
  await settle();
  assert.match(inRecord('[data-state="invalid"]').textContent, /more than the ₹12,000 still owed/);

  await typeIn(inRecord('[data-field="amount"]'), '3000');
  await click(inRecord('[data-method="cheque"]'));
  await settle();
  assert.match(inRecord('[data-state="invalid"]').textContent, /six-digit cheque number and the bank/);
  await typeIn(inRecord('[data-field="chequeNo"]'), '004512');
  await typeIn(inRecord('[data-field="bank"]'), 'Canara Bank, Ooty');

  await click(inRecord('[data-method="bank_transfer"]'));
  await settle();
  assert.match(inRecord('[data-state="invalid"]').textContent, /transfer reference/);
  assert.equal(fake.calls.recorded.length, 0, 'nothing sent while the form is wrong');

  await click(inRecord('[data-method="cheque"]'));
  await settle();
  await click(inRecord('[data-action="save"]'));
  await settle();
  assert.equal(fake.calls.recorded.length, 1);
  assert.deepEqual(
    { ...fake.calls.recorded[0].body, idempotencyKey: 'k', paidOn: 'd' },
    { amountPaise: 300000, method: 'cheque', chequeNo: '004512', bank: 'Canara Bank, Ooty', idempotencyKey: 'k', paidOn: 'd' },
  );
  await m.unmount();
});

test('a refusal shows the API’s sentence; offline says so; trying again sends the same key', async () => {
  const fake = fakeSource({ fail: { record: 422, recordSaid: 'That invoice was voided and cannot be paid.' } });
  const m = await mount(fake, { tab: 'fees' });
  await click(m.$('[data-action="record-payment"]'));
  await settle();
  await click(inRecord('[data-action="save"]'));
  await settle();
  assert.match(inRecord('[data-state="refused"]').textContent, /not recorded\. That invoice was voided and cannot be paid\./);

  fake.fail.record = 0;
  await click(inRecord('[data-action="save"]'));
  await settle();
  assert.match(inRecord('[data-state="refused"]').textContent, /You are offline\. Nothing was recorded/);

  fake.fail.record = undefined;
  await click(inRecord('[data-action="save"]'));
  await settle();
  assert.equal(fake.calls.recorded.length, 3);
  assert.equal(new Set(fake.calls.recorded.map((c) => c.body.idempotencyKey)).size, 1, 'one payment, one key');
  assert.ok(inRecord('[data-state="recorded"]'));
  await m.unmount();
});

test('a counter cheque can be marked bounced, with the bank’s reason; cash cannot', async () => {
  const fake = fakeSource({ data: { receipts: CHEQUES } });
  const m = await mount(fake, { tab: 'fees' });
  const buttons = m.$$('[data-part="receipts"] [data-action="bounce-cheque"]');
  assert.equal(buttons.length, 1, 'only the cheque');
  assert.equal(buttons[0].getAttribute('aria-label'), 'Cheque returned by the bank: RCT-MAIN/2627/00020');
  const reads = fake.calls.receipts;
  await click(buttons[0]);
  await settle();
  const inBounce = (sel) => doc$(`[data-dialog="bounce-cheque"] ${sel}`);
  assert.ok(doc$('[data-dialog="bounce-cheque"]'));
  assert.equal(inBounce('[data-field="returnedOn"]').getAttribute('min'), '2026-06-10');
  await click(inBounce('[data-action="save"]'));
  await settle();
  assert.match(inBounce('[data-state="invalid"]').textContent, /Say why the bank returned it/);
  assert.equal(fake.calls.bounced.length, 0);

  await typeIn(inBounce('[data-field="reason"]'), 'Insufficient funds');
  await click(inBounce('[data-action="save"]'));
  await settle();
  assert.equal(fake.calls.bounced.length, 1);
  assert.equal(fake.calls.bounced[0].paymentId, 'pay-c');
  assert.equal(fake.calls.bounced[0].body.reason, 'Insufficient funds');
  assert.match(inBounce('[data-state="bounced"]').textContent, /The bill now owes ₹15,000/);
  assert.equal(fake.calls.receipts, reads + 1, 'the receipts are read again');
  await click(inBounce('[data-action="close"]'));
  await settle();
  assert.equal(doc$('[data-dialog="bounce-cheque"]'), null);
  await m.unmount();
});
