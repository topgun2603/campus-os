import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { tenant } from './fixture.mjs';

/**
 * The register, and the queue behind it.
 *
 * The screen is the easy half. The queue is where a teacher's morning is lost
 * if it is wrong: marks taken in a corridor with no signal, a tab closed
 * between pressing submit and the request leaving, a batch the server will
 * refuse identically forever.
 */
const store = new Map();
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};

const queue = await import('../dist-test/attendance/queue.js');
const {
  AttendanceScreen,
  Toggle,
  DayRecord,
  RosterError,
  fetchRoster,
  localDay,
  openingMarks,
  tally,
} = await import('../dist-test/attendance/AttendanceScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

/**
 * A client that answers with one status.
 *
 * Injected rather than mocking the global fetch: openapi-fetch binds fetch
 * when the client is built, so replacing the global afterwards reaches the
 * real API instead - which is how the first version of these tests passed
 * against a development server that happened to be running.
 */
const clientReturning = (status, onCall = () => {}) => ({
  POST: (path) => {
    onCall(path);
    if (status === 0) return Promise.reject(new Error('offline'));
    return Promise.resolve({ response: { ok: status < 400, status } });
  },
});

const batch = (date = '2026-09-07') => ({
  date,
  source: 'teacher',
  marks: [
    {
      studentId: 'student-001',
      state: 'present',
      clientTs: `${date}T09:00:00.000Z`,
      idempotencyKey: `${date}-student-001`,
    },
  ],
});

// ---------------------------------------------------------------- the queue

test('a register is kept on the device the moment it is submitted', async () => {
  // Queued before it is sent. If the tab closes between the two the marks
  // survive; the other way round, a teacher who walked away at the wrong
  // moment loses the register.
  store.clear();
  queue.enqueue(batch());
  assert.equal(queue.queued().length, 1);
  assert.equal(queue.queued()[0].batch.marks[0].idempotencyKey, '2026-09-07-student-001');
});

test('re-submitting the same day replaces rather than stacks', async () => {
  // The teacher's latest register is the one they mean. Sending both is two
  // writes where the second wins anyway.
  store.clear();
  queue.enqueue(batch());
  queue.enqueue(batch());
  assert.equal(queue.queued().length, 1);
});

test('a different day is a different register', async () => {
  store.clear();
  queue.enqueue(batch('2026-09-07'));
  queue.enqueue(batch('2026-09-08'));
  assert.equal(queue.queued().length, 2);
});

test('the idempotency key is generated once and kept across retries', async () => {
  // This is what makes a retry a replay. A queue that regenerated keys would
  // lean entirely on the server's natural key and could tell the teacher
  // nothing about which marks were new.
  store.clear();
  const item = queue.enqueue(batch());
  const first = queue.queued()[0].batch.marks[0].idempotencyKey;
  const again = queue.queued()[0].batch.marks[0].idempotencyKey;
  assert.equal(first, again);
  queue.dequeue(item.id);
  assert.equal(queue.queued().length, 0);
});

test('storage that will not read leaves an empty queue rather than a broken console', async () => {
  const good = globalThis.window.localStorage;
  globalThis.window.localStorage = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
    removeItem: () => {},
  };
  assert.deepEqual(queue.queued(), []);
  assert.doesNotThrow(() => queue.enqueue(batch()));
  globalThis.window.localStorage = good;
});

// --------------------------------------------------------------- the screen

const render = (props = {}) =>
  renderToStaticMarkup(
    h(
      TenantProvider,
      { value: tenant() },
      h(AttendanceScreen, {
        loadRoster: () => new Promise(() => {}),
        submit: () => Promise.resolve('sent'),
        online: () => true,
        ...props,
      }),
    ),
  );

const STUDENT = {
  id: 's1',
  admissionNo: 'ADM-0001',
  fullName: 'Asha Menon',
  status: 'enrolled',
};

const row = (state) =>
  renderToStaticMarkup(h(Toggle, { student: STUDENT, state, onState: () => {} }));

test('a row shows all three states, not a dropdown', async () => {
  // A select is two taps and a scroll before you can even see the options, and
  // this is used one-handed while the other hand holds a book. The words are
  // the reader's language now, so the test asks for the capitalised ones the
  // strings table carries rather than the enum values behind them.
  const html = row('present');
  assert.match(html, /Present/);
  assert.match(html, /Absent/);
  assert.match(html, /Late/);
  assert.ok(!html.includes('<select'));
});

test('exactly one state is pressed at a time', async () => {
  const html = row('absent');
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
  // And it is the one asked for, said in a property rather than a colour.
  assert.match(html, /data-state="absent"[^>]*aria-pressed="true"/);
});

test('the colour is the meaning, so each segment says which one it is', async () => {
  /*
   * Present is the answer on almost every row, so filling its segment
   * with the darkest ink in the product made the unremarkable answer
   * the loudest thing on screen, forty times over - which is what made
   * the register read as flat. Absent and late carry a tint and present
   * does not, and the stylesheet needs the state on the element to do
   * that.
   */
  const html = row('absent');
  assert.match(html, /data-state="present"/);
  assert.match(html, /data-state="absent"/);
  assert.match(html, /data-state="late"/);
});

test('the toggle says whose it is, for a reader who cannot see the row', async () => {
  /*
   * The name moved into its own column when the register became a
   * table, so the buttons no longer sit beside it in the markup. A
   * screen reader going down a column of identical three-button groups
   * would otherwise hear "present, absent, late" forty times with
   * nothing to say which child.
   */
  const html = row('present');
  assert.match(html, /role="group"/);
  assert.match(html, /aria-label="Asha Menon"/);
});

test('the register shows the day it is for, before anything loads', async () => {
  // A teacher marking the wrong day is the mistake this prevents, and it is
  // one nobody notices until a parent asks.
  const html = render();
  assert.match(html, /Attendance/);
  assert.match(html, /\d{4}-\d{2}-\d{2}/);
});

test('the loading state mirrors the table it is about to become', async () => {
  /*
   * "Skeletons mirror the final layout so nothing shifts when data
   * lands." Now that the register is a table, that means the real
   * column headers are already drawn and only the cells are grey - the
   * header row used to arrive with the data and step the page down.
   */
  const html = render();
  assert.match(html, /data-slot="skeleton"/);
  assert.match(html, /<th[^>]*>Student<\/th>/);
  assert.match(html, /<th[^>]*>Mark<\/th>/);
  assert.ok(!/spinner/i.test(html));
});

test('a waiting register is announced on the screen that made it', async () => {
  // The teacher needs to know their morning is still on the phone, and they
  // need to know it here rather than in a notification they have dismissed.
  store.clear();
  queue.enqueue(batch());
  const html = render();
  assert.match(html, /saved on this device/);
  store.clear();
});

// ------------------------------------------------------------- what is sent

test('a batch the server refuses is dropped rather than retried forever', async () => {
  // A queue that never empties is a banner that never clears, and the teacher
  // can see nothing about why.
  store.clear();
  queue.enqueue(batch());
  const result = await queue.flush(clientReturning(403));
  assert.equal(result.dropped, 1);
  assert.equal(queue.queued().length, 0);
});

test('a server error keeps its place in the queue', async () => {
  // 5xx is ours to fix and worth retrying; 4xx is about this batch and will be
  // refused identically forever.
  store.clear();
  queue.enqueue(batch());
  await queue.flush(clientReturning(503));
  assert.equal(queue.queued().length, 1);
  store.clear();
});

test('no network keeps the register and stops trying the rest', async () => {
  // Each attempt is a request the device paid for, and they would all fail the
  // same way.
  store.clear();
  queue.enqueue(batch('2026-09-07'));
  queue.enqueue(batch('2026-09-08'));
  let calls = 0;
  const result = await queue.flush(clientReturning(0, () => (calls += 1)));
  assert.equal(result.sent, 0);
  assert.equal(calls, 1, 'it worked through a queue it already knew would fail');
  assert.equal(queue.queued().length, 2);
  store.clear();
});

test('a register that goes out leaves the queue', async () => {
  store.clear();
  queue.enqueue(batch());
  const result = await queue.flush(clientReturning(201));
  assert.equal(result.sent, 1);
  assert.equal(queue.queued().length, 0);
});

// ------------------------------------------------- the day, as it was marked

const pupil = (id, fullName = id) => ({
  id,
  admissionNo: `ADM-${id}`,
  fullName,
  status: 'enrolled',
});

test('a reopened register opens onto what was marked, not onto everyone present', async () => {
  // Absentees recorded before lunch stay absent after it. Only a child with
  // nothing on file takes the default.
  const roster = {
    sections: [],
    students: [pupil('a'), pupil('b'), pupil('c')],
    marks: { b: 'absent', c: 'late' },
  };
  assert.deepEqual(openingMarks(roster), { a: 'present', b: 'absent', c: 'late' });
});

test('a day read back with a late child counts that child in the rate', async () => {
  /*
   * "How many were here" does not mean "how many were punctual". Four on the
   * roll, one absent and one late: three were in the room, so 75%, and the
   * Present tile still says two because Late has a tile of its own.
   */
  const students = [pupil('a'), pupil('b'), pupil('c'), pupil('d')];
  const marks = openingMarks({ sections: [], students, marks: { b: 'absent', c: 'late' } });
  const counts = tally(students, marks);
  assert.equal(counts.rate, 75);
  assert.equal(counts.present, 2);
  assert.equal(counts.late, 1);
  assert.equal(counts.absent, 1);
  assert.equal(counts.total, 4);
});

test('a register of only late children is a full room', async () => {
  const students = [pupil('a'), pupil('b')];
  assert.equal(tally(students, { a: 'late', b: 'late' }).rate, 100);
});

test('an empty register has a rate of nothing rather than a division by zero', async () => {
  assert.equal(tally([], {}).rate, 0);
});

/** A client that answers each path the way a test says. */
const reading = (answers, seen = []) => ({
  GET: (path, init) => {
    seen.push({ path, query: init?.params?.query });
    const answer = answers[path];
    if (typeof answer === 'number') {
      return Promise.resolve({ error: { message: 'no' }, response: { status: answer } });
    }
    return Promise.resolve({ data: answer, response: { status: 200 } });
  },
});

const ROLL = {
  '/v1/classes': { items: [{ sections: [{ id: 'sec-6b', label: '6-B' }] }] },
  '/v1/students': { items: [pupil('a', 'Asha'), pupil('b', 'Bala'), pupil('c', 'Chitra')] },
};

test('the roster carries the day’s marks and remarks, read for the day it is for', async () => {
  const seen = [];
  const roster = await fetchRoster(
    'sec-6b',
    '2026-10-18',
    reading(
      {
        ...ROLL,
        '/v1/attendance': {
          date: '2026-10-18',
          marks: [
            { studentId: 'b', periodId: null, state: 'absent', note: 'fever', source: 'teacher' },
            { studentId: 'c', periodId: null, state: 'late', note: null, source: 'teacher' },
          ],
        },
      },
      seen,
    ),
  );
  assert.deepEqual(roster.marks, { b: 'absent', c: 'late' });
  assert.deepEqual(roster.notes, { b: 'fever' });
  const read = seen.find((s) => s.path === '/v1/attendance');
  assert.deepEqual(read.query, { date: '2026-10-18', sectionId: 'sec-6b' });
});

test('a period’s mark is not laid over the day', async () => {
  // A first-period absence is the timetable's fact, not the day's.
  const roster = await fetchRoster(
    null,
    '2026-10-18',
    reading({
      ...ROLL,
      '/v1/attendance': {
        date: '2026-10-18',
        marks: [{ studentId: 'a', periodId: 'p1', state: 'absent', note: null, source: 'teacher' }],
      },
    }),
  );
  assert.deepEqual(roster.marks, {});
});

test('marks that cannot be read stop the register rather than defaulting it to present', async () => {
  /*
   * This used to carry on with nothing on file, so a morning's absentees
   * opened as present - one Submit away from being overwritten. Not knowing
   * what is recorded is an error with a retry, not an empty register.
   */
  await assert.rejects(
    fetchRoster(null, '2026-10-18', reading({ ...ROLL, '/v1/attendance': 503 })),
    (error) => error instanceof RosterError && error.part === 'marks' && error.status === 503,
  );
});

test('no permission to read the marks is a no-permission screen, not a guess', async () => {
  await assert.rejects(
    fetchRoster(null, '2026-10-18', reading({ ...ROLL, '/v1/attendance': 403 })),
    (error) => error instanceof RosterError && error.status === 403,
  );
});

test('the heading says whether the day was taken, and for how many', async () => {
  // "38 present" means the teacher counted them, or nobody has looked yet.
  // The screen must say which.
  const fresh = renderToStaticMarkup(h(DayRecord, { marked: 0, of: 40 }));
  assert.match(fresh, /Not taken yet today/);
  const part = renderToStaticMarkup(h(DayRecord, { marked: 38, of: 40 }));
  assert.match(part, /38 of 40/);
  const whole = renderToStaticMarkup(h(DayRecord, { marked: 40, of: 40 }));
  assert.match(whole, /as it was marked/);
});

test('today is the school’s day, not Greenwich’s', async () => {
  // At two in the morning in India the ISO string is still yesterday.
  assert.equal(localDay(new Date(2026, 9, 18, 2, 0)), '2026-10-18');
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
