import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Courses and their moderated discussions (S3-WEB-08).
 *
 * The console's half of S3-API-17: a member of staff with W on smart_lms opens
 * a course's discussion and names its moderator, and everybody on the course
 * sees who is seated and who is waiting. These hold the reading of the roster
 * (seated by what they are, waiting by the children with no seat of their
 * own), the five states, and then mount the screen against a fake API to hold
 * what is sent - because the server is where "a moderator from the staff
 * register" is enforced, and what the console owes it is the right request.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/lms/courses',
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
const { CoursesScreen, coursesStatus, courseStatus, rosterStatus, discussionFrom, refusal } = await import(
  '../dist-test/lms/CoursesScreen.js'
);
const { seatsOf, waitingOf, moderatorChoices } = await import('../dist-test/lms/discussion.js');
const { apiCoursesSource, staffIn } = await import('../dist-test/lms/courses.source.js');
const { LmsError, LmsWriteError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const ME = 'user-principal';

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

// ------------------------------------------------------------------ data

const seat = (userId, label, partyKind, extra = {}) => ({
  userId,
  label,
  partyKind,
  memberRole: partyKind === 'guardian' ? 'observer' : 'member',
  onBehalfOfStudentId: null,
  joinedAt: '2026-10-20T00:00:00.000Z',
  leftAt: null,
  ...extra,
});

const ROSTER = [
  seat('u-iyer', 'Meera Iyer', 'staff', { memberRole: 'moderator' }),
  seat('u-aarav', 'Aarav K.', 'student', { onBehalfOfStudentId: 'st-aarav' }),
  seat('u-gone', 'Kabir A.', 'student', { onBehalfOfStudentId: 'st-kabir', leftAt: '2026-10-21T00:00:00.000Z' }),
  seat('u-mrs-s', 'Mrs Srinivasan', 'guardian', { onBehalfOfStudentId: 'st-diya' }),
];

const learner = (studentId, studentName, enrolmentStatus = 'active') => ({
  studentId,
  studentName,
  enrolmentStatus,
  requiredComplete: 0,
  requiredTotal: 4,
  completedAt: null,
  watchedMs: 0,
});

const LEARNERS = [
  learner('st-aarav', 'Aarav Khanna'),
  learner('st-diya', 'Diya Srinivasan'),
  learner('st-myra', 'Myra Joseph'),
  learner('st-ira', 'Ira Thomas', 'withdrawn'),
];

const summary = (over = {}) => ({
  id: 'c-alg',
  branchId: 'branch-main',
  title: 'Algebra foundations',
  academicYear: '2026-27',
  status: 'published',
  itemCount: 4,
  activeEnrolments: 3,
  classId: null,
  subjectId: null,
  summary: null,
  publishedAt: '2026-10-01T00:00:00.000Z',
  ...over,
});

const detail = (over = {}) => ({
  ...summary(),
  ownerName: 'Lakshmi Raghavan',
  summary: 'Linear equations to quadratics, in four lessons.',
  items: [],
  discussion: null,
  ...over,
});

const channelDetail = (over = {}) => ({
  id: 'ch-alg',
  kind: 'group',
  branchId: 'branch-main',
  sectionId: null,
  name: 'Algebra foundations · Discussion',
  topic: null,
  status: 'open',
  moderatorUserId: 'u-iyer',
  myRole: null,
  unreadCount: 0,
  lastMessageAt: null,
  members: ROSTER,
  ...over,
});

const OPENED = {
  channelId: 'ch-alg',
  name: 'Algebra foundations · Discussion',
  status: 'open',
  moderatorUserId: 'u-iyer',
  moderatorName: 'Meera Iyer',
  mySeat: null,
};

/** The courses API in memory, recording what it was asked. */
function fakeSource({
  courses = [summary()],
  course = detail(),
  coursesCall,
  courseCall,
  learnersCall,
  rosterCall,
  colleaguesCall,
  openCall,
} = {}) {
  const calls = { courses: [], course: 0, roster: [], colleagues: 0, open: [] };
  return {
    calls,
    source: {
      courses:
        coursesCall ??
        (async (query) => {
          calls.courses.push(query);
          return { items: courses, page: 1, pageSize: 50, total: courses.length };
        }),
      course: async (id) => {
        calls.course += 1;
        return courseCall ? courseCall(id, calls.course) : { ...course, id };
      },
      learners: learnersCall ?? (async () => LEARNERS),
      roster:
        rosterCall ??
        (async (id) => {
          calls.roster.push(id);
          return channelDetail({ id });
        }),
      colleagues:
        colleaguesCall ??
        (async () => {
          calls.colleagues += 1;
          return [
            { userId: 'u-iyer', name: 'Meera Iyer' },
            { userId: ME, name: 'Lakshmi Raghavan' },
          ];
        }),
      openDiscussion:
        openCall ??
        (async (courseId, body) => {
          calls.open.push({ courseId, ...body });
          return channelDetail({ moderatorUserId: body.moderatorUserId });
        }),
    },
  };
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(source, { modules, ctx } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(CoursesScreen, { source });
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
  return {
    container,
    list: () => container.querySelector('[data-panel="courses"]'),
    course: () => container.querySelector('[data-panel="course"]'),
    discussion: () => container.querySelector('[data-panel="discussion"]'),
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [{ key: 'smart_lms', level: 'W' }];
const READER = [{ key: 'smart_lms', level: 'R' }];

// ------------------------------------------------------ reading a roster

test('seated is the current seats by what they are; an ended seat is not one', () => {
  const seats = seatsOf(ROSTER);
  assert.deepEqual(seats.moderators.map((m) => m.userId), ['u-iyer']);
  assert.deepEqual(seats.learners.map((m) => m.userId), ['u-aarav'], 'the refunded child has left');
  assert.deepEqual(seats.guardians.map((m) => m.userId), ['u-mrs-s']);
  assert.deepEqual(seats.staff, []);
});

test('waiting is an enrolled child with no seat of their own, and says whether a guardian reads for them', () => {
  const waiting = waitingOf(LEARNERS, ROSTER);
  assert.deepEqual(
    waiting.map((w) => [w.learner.studentId, w.guardianSeated]),
    [
      ['st-diya', true],
      ['st-myra', false],
    ],
  );
  assert.ok(!waiting.some((w) => w.learner.studentId === 'st-aarav'), 'seated');
  assert.ok(!waiting.some((w) => w.learner.studentId === 'st-ira'), 'withdrawn is not waiting');
});

test('a child whose own seat ended is waiting again', () => {
  const waiting = waitingOf([learner('st-kabir', 'Kabir Ahluwalia', 'completed')], ROSTER);
  assert.deepEqual(waiting.map((w) => w.learner.studentId), ['st-kabir']);
});

test('the person opening it is offered first, and once', () => {
  const me = { userId: ME, name: 'Lakshmi Raghavan' };
  const choices = moderatorChoices(me, [
    { userId: 'u-iyer', name: 'Meera Iyer' },
    { userId: ME, name: 'Lakshmi Raghavan' },
  ]);
  assert.deepEqual(choices.map((c) => c.userId), [ME, 'u-iyer']);
});

test('colleagues are the staff with a current, named seat, once each, by name', () => {
  const found = staffIn([
    seat('u-iyer', 'Meera Iyer', 'staff'),
    seat('u-bhatia', 'Anita Bhatia', 'staff'),
    seat('u-iyer', 'Meera Iyer', 'staff'),
    seat('u-left', 'Gone Teacher', 'staff', { leftAt: '2026-01-01T00:00:00.000Z' }),
    seat('u-nameless', null, 'staff'),
    seat('u-aarav', 'Aarav K.', 'student'),
  ]);
  assert.deepEqual(found, [
    { userId: 'u-bhatia', name: 'Anita Bhatia' },
    { userId: 'u-iyer', name: 'Meera Iyer' },
  ]);
});

test('the channel the open answered with becomes the course’s discussion', () => {
  const d = discussionFrom(channelDetail({ members: [...ROSTER, seat(ME, 'Lakshmi Raghavan', 'staff')] }), ME);
  assert.deepEqual(d, { ...OPENED, mySeat: 'member' });
  assert.equal(discussionFrom(channelDetail(), 'nobody').mySeat, null);
});

// ------------------------------------------------------- the five states

test('the course list walks its states', () => {
  const base = { t, failure: null, offline: false, roles: ['teacher'], onRetry: noop };
  assert.equal(coursesStatus({ ...base, listed: null }).kind, 'loading');
  const empty = coursesStatus({ ...base, listed: { items: [], page: 1, pageSize: 50, total: 0 } });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.what, 'No courses on this campus yet');
  assert.equal(coursesStatus({ ...base, listed: { items: [summary()], page: 1, pageSize: 50, total: 1 } }).kind, 'ready');
  const refused = coursesStatus({ ...base, listed: null, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, 'courses');
  const failed = coursesStatus({ ...base, listed: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing');
  assert.equal(coursesStatus({ ...base, listed: null, failure: 0, offline: true }).what, t.courses.offline);
});

test('one course, and its roster, say gone, offline and failed apart', () => {
  const base = { t, failure: null, offline: false, roles: ['teacher'], onRetry: noop };
  assert.equal(courseStatus({ ...base, course: null }).kind, 'loading');
  assert.equal(courseStatus({ ...base, course: null, failure: 404 }).what, t.courses.gone);
  assert.equal(courseStatus({ ...base, course: null, failure: 0 }).what, t.courses.offline);
  assert.equal(courseStatus({ ...base, course: null, failure: 403 }).kind, 'noPermission');
  assert.equal(courseStatus({ ...base, course: detail() }).kind, 'ready');
  const rbase = { t, failure: null, offline: false, onRetry: noop };
  assert.equal(rosterStatus({ ...rbase, channel: null }).kind, 'loading');
  assert.equal(rosterStatus({ ...rbase, channel: null, failure: 0 }).what, t.courses.rosterOffline);
  assert.equal(rosterStatus({ ...rbase, channel: null, failure: 500 }).what, t.courses.rosterFailed);
});

test('a refusal says the server’s sentence, and offline is said as offline', () => {
  assert.equal(
    refusal(new LmsWriteError(403, 'The moderator is not on the staff register.'), t),
    'Not opened. The moderator is not on the staff register.',
  );
  assert.equal(refusal(new LmsWriteError(0, ''), t), t.courses.notSentOffline);
  assert.equal(refusal(new LmsWriteError(500, ''), t), t.courses.refusedPlain);
});

test('while it loads, the list’s skeleton is rows in the course row’s shape', async () => {
  const { source } = fakeSource({ coursesCall: () => new Promise(() => {}) });
  const { list, unmount } = await mount(source);
  assert.equal(list().querySelectorAll('[data-skeleton="courses"] li').length, 5);
  await unmount();
});

test('a role without smart_lms is told what was refused', async () => {
  const { source } = fakeSource({
    coursesCall: async () => {
      throw new LmsError(403);
    },
  });
  const { list, unmount } = await mount(source);
  assert.ok(list().querySelector('[data-state="noPermission"]'));
  assert.match(list().textContent, /courses/);
  await unmount();
});

test('no courses is an empty state with a way to look again', async () => {
  const { source, calls } = fakeSource({ courses: [] });
  const { list, container, unmount } = await mount(source);
  assert.match(list().textContent, /No courses on this campus yet/);
  assert.ok(!container.querySelector('[data-panel="discussion"]'));
  const refresh = [...list().querySelectorAll('button')].find((b) => b.textContent.includes('Refresh'));
  await click(refresh);
  await settle();
  assert.equal(calls.courses.length, 2);
  await unmount();
});

test('offline, the list says so instead of reporting a fault', async () => {
  online = false;
  const { source } = fakeSource({
    coursesCall: async () => {
      throw new LmsError(0);
    },
  });
  const { list, unmount } = await mount(source);
  assert.match(list().textContent, /offline/);
  await unmount();
  online = true;
});

test('a connection lost after loading keeps the courses on screen, under a banner', async () => {
  const { source } = fakeSource();
  const { list, unmount } = await mount(source);
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok(list().querySelector('[data-state="offline"]'));
  assert.ok(list().querySelector('[data-course="c-alg"]'), 'the list stays');
  online = true;
  await unmount();
});

test('the list is narrowed to the chosen campus', async () => {
  const { source, calls } = fakeSource();
  const { unmount } = await mount(source, { ctx: { branch: { id: 'branch-north', code: 'NORTH', name: 'Mogappair Campus' } } });
  assert.equal(calls.courses[0].branchId, 'branch-north');
  await unmount();
});

// ------------------------------------------------------- opening it

// The form opens in a dialog over the page (S4-WEB-62), so it is found in the portal.
const dlg = (sel) => window.document.querySelector(`[data-dialog="open-discussion"] ${sel}`);
const dlgAll = (sel) => [...window.document.querySelectorAll(`[data-dialog="open-discussion"] ${sel}`)];

test('the open-discussion form is in a dialog over the page, not in the course panel', async () => {
  const { source } = fakeSource();
  const { container, discussion, unmount } = await mount(source, { modules: WRITER });
  assert.equal(dlg('[data-part="open-form"]'), null, 'closed until asked for');
  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  const form = dlg('[data-part="open-form"]');
  assert.ok(form, 'the form is in the dialog');
  assert.ok(form.closest('[role="dialog"]'), 'inside a role=dialog');
  assert.equal(container.querySelector('[data-part="open-form"]'), null, 'and not in the page container');
  await unmount();
});

test('a writer opens the discussion naming a colleague as moderator, and sees who was seated and who waits', async () => {
  const { source, calls } = fakeSource();
  const { list, course, discussion, unmount } = await mount(source, { modules: WRITER });
  assert.ok(list().querySelector('[data-course="c-alg"][aria-current="true"]'), 'the first course is open');
  assert.match(course().textContent, /Algebra foundations/);
  assert.match(course().querySelector('[data-part="course-meta"]').textContent, /by Lakshmi Raghavan · 3 learners · 4 lessons/);
  assert.match(discussion().querySelector('[data-part="discussion-status"]').textContent, /Not opened/);
  assert.match(discussion().querySelector('[data-part="seating-rule"]').textContent, /login of their own/);

  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  assert.equal(calls.colleagues, 1, 'colleagues are read when the form opens, not before');
  const choices = [...dlgAll('[data-moderator]')];
  assert.deepEqual(choices.map((c) => c.dataset.moderator), [ME, 'u-iyer']);
  assert.match(choices[0].textContent, /Lakshmi Raghavan \(you\)/);
  assert.equal(choices[0].getAttribute('aria-checked'), 'true', 'the person opening it is the default');

  await click(dlg('[data-moderator="u-iyer"]'));
  const form = dlg('[data-part="open-form"]');
  const [name, topic] = form.querySelectorAll('input');
  assert.equal(name.placeholder, 'Algebra foundations · Discussion', 'the name the server will give it');
  await type(topic, 'Questions on this week’s lessons');
  await submit(form);
  await settle();

  assert.deepEqual(calls.open, [
    { courseId: 'c-alg', moderatorUserId: 'u-iyer', name: undefined, topic: 'Questions on this week’s lessons' },
  ]);
  assert.deepEqual(calls.roster, [], 'the roster the open answered with is drawn without asking again');

  const panel = discussion();
  assert.match(panel.querySelector('[data-part="discussion-status"]').textContent, /Open/);
  assert.match(panel.querySelector('[data-part="discussion-meta"]').textContent, /Meera Iyer moderates · Your seat: none/);
  const seated = panel.querySelector('[data-part="seated"]');
  assert.match(seated.querySelector('[data-seats="moderators"]').textContent, /Meera Iyer/);
  assert.match(seated.querySelector('[data-seats="learners"]').textContent, /Aarav K\./);
  assert.doesNotMatch(seated.textContent, /Kabir/, 'a seat that ended is not drawn as seated');
  assert.match(seated.querySelector('[data-seats="guardians"]').textContent, /Mrs Srinivasan/);
  const waiting = panel.querySelector('[data-part="waiting"]');
  assert.match(waiting.querySelector('[data-waiting="st-diya"]').textContent, /No login of their own · a guardian reads for them/);
  assert.match(waiting.querySelector('[data-waiting="st-myra"]').textContent, /no guardian seated/);
  assert.ok(!waiting.querySelector('[data-waiting="st-aarav"]'));
  await unmount();
});

test('a reader at R sees that there is no discussion and is offered nothing that opens one', async () => {
  const { source, calls } = fakeSource();
  const { discussion, unmount } = await mount(source, { modules: READER });
  assert.match(discussion().querySelector('[data-part="no-discussion"]').textContent, /A teacher who can write on Smart LMS opens it/);
  assert.ok(!discussion().querySelector('[data-part="open-discussion"]'));
  assert.equal(calls.colleagues, 0);
  assert.deepEqual(calls.open, []);
  await unmount();
});

test('a refused open says the server’s sentence and keeps the form', async () => {
  const { source } = fakeSource({
    openCall: async () => {
      throw new LmsWriteError(403, 'The moderator is not on the staff register.');
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  await submit(dlg('[data-part="open-form"]'));
  await settle();
  assert.match(dlg('[role="alert"]').textContent, /Not opened\. The moderator is not on the staff register\./);
  assert.ok(dlg('[data-part="open-form"]'), 'nothing was opened, so the form stays');
  assert.equal(dlg('[data-part="confirm-open"]').disabled, false, 'and can be sent again');
  await unmount();
});

test('an open sent with no connection says nothing was sent', async () => {
  const { source } = fakeSource({
    openCall: async () => {
      throw new LmsWriteError(0, '');
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  await submit(dlg('[data-part="open-form"]'));
  await settle();
  assert.match(dlg('[role="alert"]').textContent, /offline; nothing was sent/);
  await unmount();
});

test('somebody else opened it first: the course is read again and shows theirs', async () => {
  const { source, calls } = fakeSource({
    courseCall: (id, n) => detail({ id, discussion: n > 1 ? OPENED : null }),
    openCall: async () => {
      throw new LmsWriteError(409, 'That course already has its discussion.');
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  await submit(dlg('[data-part="open-form"]'));
  await settle();
  assert.equal(calls.course, 2);
  assert.match(discussion().querySelector('[data-part="discussion-status"]').textContent, /Open/);
  assert.deepEqual(calls.roster, ['ch-alg']);
  await unmount();
});

test('when colleagues cannot be listed, the person opening it can still name themselves', async () => {
  const { source, calls } = fakeSource({
    colleaguesCall: async () => {
      throw new LmsError(500);
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  await click(discussion().querySelector('[data-part="open-discussion"]'));
  await settle();
  assert.deepEqual([...dlgAll('[data-moderator]')].map((c) => c.dataset.moderator), [ME]);
  assert.match(dlg('[data-part="moderator-note"]').textContent, /could not be listed/);
  await submit(dlg('[data-part="open-form"]'));
  await settle();
  assert.equal(calls.open[0].moderatorUserId, ME);
  await unmount();
});

// ------------------------------------------------------- an opened one

test('an opened discussion reads its roster; a reader at R sees it too', async () => {
  const { source, calls } = fakeSource({ course: detail({ discussion: { ...OPENED, mySeat: 'observer' } }) });
  const { discussion, unmount } = await mount(source, { modules: READER });
  assert.deepEqual(calls.roster, ['ch-alg']);
  assert.match(discussion().querySelector('[data-part="discussion-meta"]').textContent, /Your seat: observer/);
  assert.ok(discussion().querySelector('[data-seats="learners"]'));
  assert.ok(discussion().querySelector('[data-waiting="st-myra"]'));
  assert.ok(!discussion().querySelector('[data-part="open-discussion"]'));
  await unmount();
});

test('a roster this person may not see is said as not seated, not as a fault', async () => {
  const { source } = fakeSource({
    course: detail({ discussion: OPENED }),
    rosterCall: async () => {
      throw new LmsError(404);
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  assert.match(discussion().querySelector('[data-part="not-seated"]').textContent, /You are not seated in this discussion/);
  assert.ok(!discussion().querySelector('[data-state="error"]'));
  await unmount();
});

test('a roster that fails to load offers to try again', async () => {
  let tries = 0;
  const { source } = fakeSource({
    course: detail({ discussion: OPENED }),
    rosterCall: async (id) => {
      tries += 1;
      if (tries === 1) throw new LmsError(500);
      return channelDetail({ id });
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  assert.ok(discussion().querySelector('[data-state="error"]'));
  const retry = [...discussion().querySelectorAll('button')].find((b) => /try again|retry/i.test(b.textContent));
  assert.ok(retry, 'a way to try again');
  await click(retry);
  await settle();
  assert.ok(discussion().querySelector('[data-seats="learners"]'));
  await unmount();
});

test('when the children on the course cannot be read, waiting says so rather than "nobody"', async () => {
  const { source } = fakeSource({
    course: detail({ discussion: OPENED }),
    learnersCall: async () => {
      throw new LmsError(500);
    },
  });
  const { discussion, unmount } = await mount(source, { modules: WRITER });
  assert.ok(discussion().querySelector('[data-part="learners-unavailable"]'));
  assert.ok(!discussion().querySelector('[data-part="none-waiting"]'));
  assert.ok(discussion().querySelector('[data-seats="learners"]'), 'the seated half still draws');
  await unmount();
});

test('choosing another course opens that one', async () => {
  const { source } = fakeSource({ courses: [summary(), summary({ id: 'c-geo', title: 'Geometry in practice', status: 'draft' })] });
  const { list, course, unmount } = await mount(source, { modules: WRITER });
  assert.match(list().querySelector('[data-course="c-geo"]').textContent, /Draft/);
  await click(list().querySelector('[data-course="c-geo"]'));
  await settle();
  assert.ok(list().querySelector('[data-course="c-geo"][aria-current="true"]'));
  assert.ok(course());
  await unmount();
});

// ------------------------------------------------------------- source

test('the source opens the discussion at the course’s address and carries the server’s refusal', async () => {
  const asked = [];
  const client = {
    POST: async (path, init) => {
      asked.push({ path, init });
      return { data: undefined, error: { message: 'That course already has its discussion.' }, response: { ok: false, status: 409 } };
    },
  };
  await assert.rejects(
    apiCoursesSource(client).openDiscussion('c-alg', { moderatorUserId: 'u-iyer', topic: 'Week 1' }),
    (e) => e instanceof LmsWriteError && e.status === 409 && e.said === 'That course already has its discussion.',
  );
  assert.equal(asked[0].path, '/v1/learning/courses/{id}/discussion');
  assert.deepEqual(asked[0].init.params.path, { id: 'c-alg' });
  assert.deepEqual(asked[0].init.body, { moderatorUserId: 'u-iyer', topic: 'Week 1' }, 'no empty name is sent');
});

test('the source reads colleagues from classroom channels only, and no network is status 0', async () => {
  const asked = [];
  const client = {
    GET: async (path, init) => {
      asked.push(path === '/v1/chat/channels/{id}' ? init.params.path.id : path);
      if (path === '/v1/chat/channels') {
        return {
          data: { items: [{ id: 'sec', kind: 'section' }, { id: 'dm', kind: 'direct' }, { id: 'grp', kind: 'group' }] },
          response: { ok: true, status: 200 },
        };
      }
      return {
        data: channelDetail({ members: [seat(`t-${init.params.path.id}`, `Teacher ${init.params.path.id}`, 'staff')] }),
        response: { ok: true, status: 200 },
      };
    },
  };
  const found = await apiCoursesSource(client).colleagues();
  assert.deepEqual(asked, ['/v1/chat/channels', 'sec', 'grp'], 'a one-to-one line is nobody’s classroom');
  assert.deepEqual(found.map((c) => c.userId), ['t-grp', 't-sec']);

  const down = {
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  };
  await assert.rejects(apiCoursesSource(down).courses({}), (e) => e instanceof LmsError && e.status === 0);
});

// ---------------------------------------------------------------- the rail

test('courses are a section under Academics, on smart_lms, in both languages', () => {
  const academics = NAV.find((g) => g.pillar === 'Academics');
  const item = academics.items.find((i) => i.to === '/lms/courses');
  assert.ok(item);
  assert.equal(item.module, 'smart_lms');
  assert.equal(item.icon, 'courses');
  assert.equal(t.nav.items[item.label], 'Courses');
  assert.equal(stringsFor('hi').nav.items[item.label], 'पाठ्यक्रम');
});

test('every courses string exists in Hindi as well', () => {
  const keys = (o) => Object.keys(o).sort();
  const hi = stringsFor('hi').courses;
  assert.deepEqual(keys(hi), keys(t.courses));
  for (const k of ['status', 'discussionStatus', 'seats', 'seatGroups']) assert.deepEqual(keys(hi[k]), keys(t.courses[k]));
});
