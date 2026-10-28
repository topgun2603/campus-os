import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Course authoring (S3-WEB-06).
 *
 * The console's half of building a course: sections and lessons, the review of a
 * lesson, the price, the publish. The pure functions come first - how a flat
 * playlist reads as sections, how a section moves, whether a price is money -
 * because those are where a wrong answer is silent. Then the screen against a
 * fake API, holding what it sends and what it refuses to, the five states, the
 * levels (read, write, approve) and Hindi.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/lms/author',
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

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const A = await import('../dist-test/lms/authoring.js');
const { CourseAuthoringScreen, authorListStatus, authorPaneStatus, authorRefusal } = await import(
  '../dist-test/lms/CourseAuthoringScreen.js'
);
const { LmsError, LmsWriteError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const ME = 'user-principal';

// ------------------------------------------------------------------ data

const lesson = (id, section = null, over = {}) => ({
  contentItemId: id,
  title: `Lesson ${id}`,
  kind: 'video',
  durationSeconds: 600,
  isRequired: true,
  lockedUntilPreviousComplete: false,
  sectionTitle: section,
  ...over,
});

const ids = (ls) => ls.map((l) => l.contentItemId);

// --------------------------------------------------------- sections, pure

test('a flat playlist reads as sections: a run of one title is one section', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'One'), lesson('c', 'Two'), lesson('d')];
  const runs = A.sectionsOf(ls);
  assert.deepEqual(
    runs.map((r) => [r.title, ids(r.lessons)]),
    [
      ['One', ['a', 'b']],
      ['Two', ['c']],
      [null, ['d']],
    ],
  );
  assert.equal(A.splitSection(ls), null);
});

test('reordering sections moves whole runs and keeps each one together', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'One'), lesson('c', 'Two'), lesson('d', 'Three')];
  const down = A.moveSection(ls, 0, 1);
  assert.deepEqual(ids(down), ['c', 'a', 'b', 'd']);
  assert.equal(A.splitSection(down), null, 'moving a section never splits it');
  const up = A.moveSection(ls, 2, -1);
  assert.deepEqual(ids(up), ['a', 'b', 'd', 'c']);
});

test('a section at the edge cannot be moved past it, and nothing is lost', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'Two')];
  assert.deepEqual(ids(A.moveSection(ls, 0, -1)), ['a', 'b']);
  assert.deepEqual(ids(A.moveSection(ls, 1, 1)), ['a', 'b']);
  assert.deepEqual(ids(A.moveSection(ls, 9, 1)), ['a', 'b'], 'an index that is not a section changes nothing');
});

test('a lesson moves within its own section and stops at the section edge', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'One'), lesson('c', 'Two')];
  assert.deepEqual(ids(A.moveLesson(ls, 'a', 1)), ['b', 'a', 'c']);
  assert.deepEqual(ids(A.moveLesson(ls, 'b', 1)), ['a', 'b', 'c'], 'it does not cross into the next section');
  assert.deepEqual(ids(A.moveLesson(ls, 'a', -1)), ['a', 'b', 'c']);
});

test('placing a lesson in a section puts it at the end of that section, and a new name makes a new one', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'One'), lesson('c', 'Two')];
  const into = A.placeLesson(ls, 'c', 'One');
  assert.deepEqual(ids(into), ['a', 'b', 'c']);
  assert.deepEqual(into.map((l) => l.sectionTitle), ['One', 'One', 'One']);
  const fresh = A.placeLesson(ls, 'a', 'Three');
  assert.equal(A.splitSection(fresh), null);
  assert.deepEqual(fresh.map((l) => l.sectionTitle), ['One', 'Two', 'Three']);
  assert.deepEqual(ids(fresh), ['b', 'c', 'a']);
  assert.equal(A.placeLesson(ls, 'a', '  ').find((l) => l.contentItemId === 'a').sectionTitle, null, 'blank means no section');
});

test('a section split in two is found, and named', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'Two'), lesson('c', 'One')];
  assert.equal(A.splitSection(ls), 'One');
});

test('adding a lesson lands at the end of its section; adding it twice does nothing', () => {
  const ls = [lesson('a', 'One'), lesson('c', 'Two')];
  const next = A.addLesson(ls, lesson('b', 'One'));
  assert.deepEqual(ids(next), ['a', 'b', 'c']);
  assert.deepEqual(ids(A.addLesson(next, lesson('b', 'Two'))), ['a', 'b', 'c']);
});

test('renaming a section onto another section’s name is refused, because it would merge two', () => {
  const ls = [lesson('a', 'One'), lesson('b', 'Two')];
  assert.equal(A.renameSection(ls, 'One', 'Two').ok, false);
  assert.equal(A.renameSection(ls, 'One', '   ').ok, false);
  const done = A.renameSection(ls, 'One', 'Foundations');
  assert.equal(done.ok, true);
  assert.equal(done.lessons[0].sectionTitle, 'Foundations');
});

test('the playlist body is the list in order, with the section labels and no positions', () => {
  const body = A.playlistBody([lesson('a', 'One', { isRequired: false }), lesson('b')]);
  assert.deepEqual(body, {
    items: [
      { contentItemId: 'a', isRequired: false, lockedUntilPreviousComplete: false, sectionTitle: 'One' },
      { contentItemId: 'b', isRequired: true, lockedUntilPreviousComplete: false, sectionTitle: null },
    ],
  });
});

test('lessonsOf reads the playlist by position, not by the order it arrived in', () => {
  const items = [
    { id: '2', contentItemId: 'b', position: 2, title: 'B', kind: 'notes', isRequired: true, lockedUntilPreviousComplete: false, sectionTitle: 'X' },
    { id: '1', contentItemId: 'a', position: 1, title: 'A', kind: 'video', durationSeconds: 60, isRequired: true, lockedUntilPreviousComplete: true },
  ];
  const ls = A.lessonsOf(items);
  assert.deepEqual(ids(ls), ['a', 'b']);
  assert.equal(ls[0].sectionTitle, null, 'an item with no section is in none');
  assert.equal(ls[0].lockedUntilPreviousComplete, true);
});

// ------------------------------------------------------------ price, pure

test('a price is rupees and paise: money is parsed exactly and nothing else is', () => {
  assert.deepEqual(A.parseRupees('499'), { ok: true, value: 49900 });
  assert.deepEqual(A.parseRupees('499.5'), { ok: true, value: 49950 });
  assert.deepEqual(A.parseRupees('₹1,499.05'), { ok: true, value: 149905 });
  assert.deepEqual(A.parseRupees('0.29'), { ok: true, value: 29 }, 'no floating point in the middle');
});

test('an invalid price is refused with the reason', () => {
  assert.deepEqual(A.parseRupees(''), { ok: false, reason: 'empty' });
  assert.deepEqual(A.parseRupees('free'), { ok: false, reason: 'format' });
  assert.deepEqual(A.parseRupees('-5'), { ok: false, reason: 'format' });
  assert.deepEqual(A.parseRupees('4.999'), { ok: false, reason: 'format' });
  assert.deepEqual(A.parseRupees('0'), { ok: false, reason: 'range' });
  assert.deepEqual(A.parseRupees('0.00'), { ok: false, reason: 'range' });
  assert.deepEqual(A.parseRupees('1000001'), { ok: false, reason: 'range' }, 'above the API’s ceiling');
  assert.deepEqual(A.parseRupees('1000000'), { ok: true, value: 100000000 });
});

test('GST is added on top and rounded half up, the way the API rounds it', () => {
  assert.equal(A.taxOf(49900, 1800), 8982);
  assert.equal(A.taxOf(49900, 0), 0);
  assert.equal(A.taxOf(1, 5000), 1, '0.5 paise rounds up');
  assert.equal(A.rupees(49900 + 8982), '₹588.82');
  assert.equal(A.rupees(12345678), '₹1,23,456.78');
});

test('the rate is the school’s to set: any rate to 50 percent, and nothing is assumed', () => {
  assert.deepEqual(A.parsePercent('18', 5000), { ok: true, value: 1800 });
  assert.deepEqual(A.parsePercent('12.5%', 5000), { ok: true, value: 1250 });
  assert.deepEqual(A.parsePercent('0', 5000), { ok: true, value: 0 }, 'zero is an exempt supply');
  assert.deepEqual(A.parsePercent('', 5000), { ok: false, reason: 'empty' });
  assert.deepEqual(A.parsePercent('51', 5000), { ok: false, reason: 'range' });
});

test('the whole price form: each wrong field is named, a right one becomes the API’s terms', () => {
  const bad = A.termsFrom({ price: 'abc', gst: '60', sac: '12', share: '101' });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors, { price: 'format', gst: 'rate', sac: 'sac', share: 'share' });

  const empty = A.termsFrom({ price: '', gst: '', sac: '', share: '' });
  assert.equal(empty.ok, false);
  assert.equal(empty.errors.price, 'empty');

  const good = A.termsFrom({ price: '499', gst: '18', sac: '999293', share: '70' });
  assert.deepEqual(good, { ok: true, pricePaise: 49900, gstRateBp: 1800, hsnSac: '999293', creatorShareBp: 7000 });
});

test('the academic year turns over in April', () => {
  assert.equal(A.academicYearFor(new Date(2026, 9, 27)), '2026-27');
  assert.equal(A.academicYearFor(new Date(2027, 1, 3)), '2026-27');
  assert.equal(A.academicYearFor(new Date(2099, 3, 1)), '2099-00');
});

// --------------------------------------------------------------- the API

test('the source sends the playlist PUT with sections, and tells a 404 listing from a failure', async () => {
  const { apiAuthoringSource } = await import('../dist-test/lms/authoring.source.js');
  const sent = [];
  const client = {
    PUT: async (path, init) => {
      sent.push([path, init.body]);
      return { data: { id: 'c1', items: [] }, response: { ok: true, status: 200 } };
    },
    GET: async (path) => {
      if (path.endsWith('/listing')) return { data: undefined, response: { ok: false, status: 404 } };
      return { data: undefined, response: { ok: false, status: 500 } };
    },
  };
  const source = apiAuthoringSource(client);
  await source.savePlaylist('c1', [lesson('a', 'One'), lesson('b', 'One')]);
  assert.equal(sent[0][0], '/v1/learning/courses/{id}/playlist');
  assert.deepEqual(sent[0][1].items.map((i) => i.sectionTitle), ['One', 'One']);
  assert.equal(await source.listing('c1'), null, 'never priced is a fact, not a fault');
  await assert.rejects(source.lessons(), (e) => e instanceof LmsError && e.status === 500);
});

test('a refused write carries the server’s sentence; offline says nothing was sent', async () => {
  const { apiAuthoringSource } = await import('../dist-test/lms/authoring.source.js');
  const refused = apiAuthoringSource({
    PUT: async () => ({ error: { message: 'The section "One" appears in two separate places' }, response: { ok: false, status: 400 } }),
    POST: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(refused.savePlaylist('c', []), (e) => e instanceof LmsWriteError && /two separate/.test(e.said));
  await assert.rejects(refused.publish('c'), (e) => e instanceof LmsError && e.status === 0);
  assert.match(authorRefusal(new LmsWriteError(400, 'no'), t), /Not saved: no/);
  assert.match(authorRefusal(new LmsError(0), t), /offline/);
  assert.match(authorRefusal(new Error('x'), t), /Nothing was changed/);
});

// ------------------------------------------------------------- the screen

const summary = (over = {}) => ({
  id: 'c-alg',
  branchId: 'branch-main',
  title: 'Algebra foundations',
  academicYear: '2026-27',
  status: 'draft',
  itemCount: 2,
  activeEnrolments: 0,
  classId: null,
  subjectId: null,
  summary: null,
  publishedAt: null,
  ...over,
});

const item = (id, position, section, over = {}) => ({
  id: `i-${id}`,
  contentItemId: id,
  position,
  title: `Lesson ${id}`,
  kind: 'video',
  durationSeconds: 600,
  isRequired: true,
  lockedUntilPreviousComplete: false,
  sectionTitle: section,
  ...over,
});

const detail = (over = {}) => ({
  ...summary(),
  ownerName: 'Lakshmi Raghavan',
  items: [item('a', 1, 'Foundations'), item('b', 2, 'Foundations'), item('c', 3, 'Practice')],
  itemCount: 3,
  discussion: null,
  ...over,
});

const libItem = (id, state, over = {}) => ({
  id,
  kind: 'video',
  title: `Library ${id}`,
  origin: 'staff',
  language: 'en',
  visibility: 'school',
  schoolReviewState: state,
  networkReviewState: 'not_submitted',
  hasMedia: false,
  createdAt: '2026-10-20T00:00:00.000Z',
  durationSeconds: 300,
  ...over,
});

function fakeSource(over = {}) {
  const calls = { courses: [], saved: [], created: [], lessons: [], reviews: [], published: [], listings: [] };
  let current = over.course ?? detail();
  const source = {
    courses:
      over.coursesCall ??
      (async (query) => {
        calls.courses.push(query);
        const items = over.courses ?? [summary()];
        return { items, page: 1, pageSize: 50, total: items.length };
      }),
    course: over.courseCall ?? (async () => current),
    colleagues: async () => [{ userId: 'u-iyer', name: 'Meera Iyer' }],
    createCourse: async (c) => {
      calls.created.push(c);
      if (over.createCall) return over.createCall(c);
      current = detail({ id: 'c-new', title: c.title, items: [], itemCount: 0 });
      return current;
    },
    lessons: over.lessonsCall ?? (async () => over.library ?? [libItem('x', 'approved'), libItem('p', 'pending')]),
    createLesson: async (l) => {
      calls.lessons.push(l);
      if (over.createLessonCall) return over.createLessonCall(l);
      return libItem('new', 'pending', { title: l.title });
    },
    review: async (id, decision) => {
      calls.reviews.push({ id, ...decision });
      if (over.reviewCall) return over.reviewCall(id, decision);
      return libItem(id, decision.decision === 'approve' ? 'approved' : 'rejected');
    },
    savePlaylist: async (courseId, lessons) => {
      calls.saved.push({ courseId, lessons });
      if (over.saveCall) return over.saveCall(courseId, lessons);
      current = detail({
        items: lessons.map((l, i) => item(l.contentItemId, i + 1, l.sectionTitle, { title: l.title })),
        itemCount: lessons.length,
      });
      return current;
    },
    publish: async (id) => {
      calls.published.push(id);
      if (over.publishCall) return over.publishCall(id);
      current = { ...current, status: 'published' };
      return current;
    },
    listing: over.listingCall ?? (async () => over.listing ?? null),
    setListing: async (id, terms) => {
      calls.listings.push({ id, ...terms });
      if (over.setListingCall) return over.setListingCall(id, terms);
      const tax = Math.floor((terms.pricePaise * terms.gstRateBp + 5000) / 10000);
      return { id: 'l1', courseId: id, ...terms, creatorName: null, taxPaise: tax, totalPaise: terms.pricePaise + tax };
    },
  };
  return { calls, source };
}

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

const WRITER = [{ key: 'smart_lms', level: 'W' }];
const READER = [{ key: 'smart_lms', level: 'R' }];
const APPROVER = [{ key: 'smart_lms', level: 'A' }];

async function mount(source, { modules, ctx, locale, courseId = 'c-alg' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  let screen = h(CourseAuthoringScreen, { source, initialCourseId: courseId });
  if (locale) screen = h(LanguageProvider, { locale, setLocale: noop }, screen);
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant({ branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' }, ...ctx }) },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
  });
  await settle();
  return { container, q: (sel) => container.querySelector(sel), all: (sel) => [...container.querySelectorAll(sel)], unmount: () => act(async () => root.unmount()) };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const setValue = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const sectionNames = (m) => m.all('[data-part="section-title"]').map((e) => e.textContent);

test('the outline draws the course’s sections, and a reader is offered nothing that writes', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { modules: READER });
  assert.deepEqual(sectionNames(m), ['Foundations', 'Practice']);
  assert.equal(m.all('[data-lesson]').length, 3);
  assert.equal(m.q('[data-part="read-only"]') !== null, true);
  assert.equal(m.q('[data-part="save-outline"]'), null);
  assert.equal(m.q('[data-part="lesson-up"]'), null);
  assert.equal(m.q('[data-part="new-course"]'), null);
  assert.equal(m.q('[data-panel="picker"]'), null);
  assert.equal(m.q('[data-panel="new-lesson"]'), null);
  await m.unmount();
});

test('moving a section reorders its lessons as a block, and saving sends the whole list', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.equal(m.q('[data-part="save-outline"]').disabled, true, 'nothing to save yet');

  await click(m.q('[data-section="Foundations"] [data-part="section-down"]'));
  assert.deepEqual(sectionNames(m), ['Practice', 'Foundations']);
  assert.match(m.q('[data-part="outline-state"]').textContent, /not saved/i);

  await click(m.q('[data-part="save-outline"]'));
  assert.equal(calls.saved.length, 1);
  assert.deepEqual(
    calls.saved[0].lessons.map((l) => [l.contentItemId, l.sectionTitle]),
    [
      ['c', 'Practice'],
      ['a', 'Foundations'],
      ['b', 'Foundations'],
    ],
  );
  assert.match(m.q('[data-part="outline-state"]').textContent, /Saved/);
  await m.unmount();
});

test('the first section cannot move up and the last cannot move down', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.equal(m.q('[data-section="Foundations"] [data-part="section-up"]').disabled, true);
  assert.equal(m.q('[data-section="Practice"] [data-part="section-down"]').disabled, true);
  await m.unmount();
});

test('adding an approved lesson to a named section puts it at the end of that section; pending ones are not offered', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.ok(m.q('[data-pick="x"]'));
  assert.equal(m.q('[data-pick="p"]'), null, 'a pending lesson cannot be put in a playlist');

  await type(m.q('[data-field="into-section"]'), 'Practice');
  await click(m.q('[data-pick="x"] button'));
  assert.equal(m.q('[data-pick="x"]'), null, 'it is in the outline now');
  await click(m.q('[data-part="save-outline"]'));
  assert.deepEqual(
    calls.saved[0].lessons.map((l) => [l.contentItemId, l.sectionTitle]),
    [
      ['a', 'Foundations'],
      ['b', 'Foundations'],
      ['c', 'Practice'],
      ['x', 'Practice'],
    ],
  );
  await m.unmount();
});

test('a section the server refuses is shown in the server’s words, and the draft is kept', async () => {
  const { source } = fakeSource({
    saveCall: async () => {
      throw new LmsWriteError(400, 'The section "Foundations" appears in two separate places in this playlist.');
    },
  });
  const m = await mount(source, { modules: WRITER });
  await click(m.q('[data-lesson="a"] [data-part="lesson-remove"]'));
  await click(m.q('[data-part="save-outline"]'));
  assert.match(m.q('[data-part="said"]').textContent, /two separate places/);
  // The removed row leaves with a 160ms exit animation; count once it has gone.
  await settle(400);
  assert.equal(m.all('[data-lesson]').length, 2, 'the draft stands for another try');
  assert.equal(m.q('[data-part="save-outline"]').disabled, false);
  await m.unmount();
});

test('a section split in two is stopped before anything is sent', async () => {
  const { source, calls } = fakeSource({
    course: detail({ items: [item('a', 1, 'One'), item('b', 2, 'Two'), item('c', 3, 'One')] }),
  });
  const m = await mount(source, { modules: WRITER });
  // The course as held reads three runs, 'One' twice.
  assert.match(m.q('[data-part="split"]').textContent, /"One"/);
  // Any other edit leaves it split, so saving is refused here, in words.
  await click(m.q('[data-lesson="b"] [data-part="lesson-remove"]'));
  assert.equal(m.q('[data-part="split"]'), null, 'removing the middle one joined them');
  await click(m.q('[data-part="save-outline"]'));
  assert.equal(calls.saved.length, 1, 'now it is one section, and it saves');
  await m.unmount();

  const again = fakeSource({ course: detail({ items: [item('a', 1, 'One'), item('b', 2, 'Two'), item('c', 3, 'One')] }) });
  const m2 = await mount(again.source, { modules: WRITER });
  await click(m2.q('[data-lesson="c"] [data-part="lesson-remove"]'));
  await click(m2.q('[data-part="outline-state"]'));
  assert.equal(again.calls.saved.length, 0);
  await m2.unmount();
});

test('a new lesson is sent for review as pending staff content, and a video needs its length', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await type(m.q('[data-field="lesson-title"]'), 'Completing the square');
  await submit(m.q('[data-panel="new-lesson"] form'));
  assert.match(m.q('[data-panel="new-lesson"] [data-part="said"]').textContent, /length in seconds/);
  assert.equal(calls.lessons.length, 0);

  await type(m.q('[data-field="lesson-seconds"]'), '842');
  await submit(m.q('[data-panel="new-lesson"] form'));
  assert.deepEqual(calls.lessons[0], {
    kind: 'video',
    title: 'Completing the square',
    language: 'en',
    origin: 'staff',
    durationSeconds: 842,
  });
  assert.ok(m.q('[data-part="created"]'));
  assert.ok(m.q('[data-review="new"]'), 'it waits in the review list');
  await m.unmount();
});

test('review: a writer sees what is waiting but cannot decide; an approver can, and a rejection needs a reason', async () => {
  const writer = await mount(fakeSource().source, { modules: WRITER });
  assert.ok(writer.q('[data-review="p"]'));
  assert.equal(writer.q('[data-part="approve"]'), null);
  assert.ok(writer.q('[data-part="reviewer-only"]'));
  assert.equal(writer.q('[data-part="publish"]').disabled, true);
  assert.match(writer.q('[data-part="publish-note"]').textContent, /approve access/);
  await writer.unmount();

  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: APPROVER });
  await click(m.q('[data-review="p"] [data-part="reject"]'));
  await click(m.q('[data-part="confirm-reject"]'));
  assert.equal(calls.reviews.length, 0, 'a rejection with no reason is not sent');
  assert.match(m.q('[data-panel="review"] [data-part="said"]').textContent, /Say why/);

  await type(m.q('[data-field="reject-note"]'), 'Audio drops out at 6:10');
  await click(m.q('[data-part="confirm-reject"]'));
  assert.deepEqual(calls.reviews[0], { id: 'p', decision: 'reject', note: 'Audio drops out at 6:10' });
  assert.equal(m.q('[data-review="p"]'), null);
  await m.unmount();
});

test('approving a lesson sends the decision and nothing else', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: APPROVER });
  await click(m.q('[data-review="p"] [data-part="approve"]'));
  assert.deepEqual(calls.reviews[0], { id: 'p', decision: 'approve' });
  assert.ok(m.q('[data-pick="p"]'), 'once approved it can be added to the course');
  await m.unmount();
});

test('publishing needs approve access, a saved outline and a lesson in it', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: APPROVER });
  assert.equal(m.q('[data-part="publish"]').disabled, false);
  await click(m.q('[data-lesson="a"] [data-part="lesson-remove"]'));
  assert.equal(m.q('[data-part="publish"]').disabled, true);
  assert.match(m.q('[data-part="publish-note"]').textContent, /Save the outline/);
  await click(m.q('[data-part="save-outline"]'));
  await click(m.q('[data-part="publish"]'));
  assert.deepEqual(calls.published, ['c-alg']);
  assert.ok(m.q('[data-part="published"]'));
  await m.unmount();

  const empty = await mount(fakeSource({ course: detail({ items: [], itemCount: 0 }) }).source, { modules: APPROVER });
  assert.equal(empty.q('[data-part="publish"]').disabled, true);
  assert.match(empty.q('[data-part="publish-note"]').textContent, /at least one lesson/);
  await empty.unmount();
});

const fillPrice = async (m, { price, gst, sac, share }) => {
  await type(m.q('[data-field="price"]'), price);
  await type(m.q('[data-field="gst"]'), gst);
  await type(m.q('[data-field="sac"]'), sac);
  await type(m.q('[data-field="share"]'), share);
};

test('the price shows what one seat costs with the GST on top, and sends paise and basis points', async () => {
  const { source, calls } = fakeSource({ course: detail({ status: 'published' }) });
  const m = await mount(source, { modules: APPROVER });
  await fillPrice(m, { price: '499', gst: '18', sac: '999293', share: '70' });
  assert.match(m.q('[data-part="preview"]').textContent, /₹499\.00 \+ GST ₹89\.82 = ₹588\.82 per seat/);

  await submit(m.q('[data-panel="price"] form'));
  assert.deepEqual(calls.listings[0], {
    id: 'c-alg',
    pricePaise: 49900,
    gstRateBp: 1800,
    hsnSac: '999293',
    creatorUserId: ME,
    creatorShareBp: 7000,
    onSale: true,
  });
  assert.ok(m.q('[data-part="saved"]'));
  await m.unmount();
});

test('an invalid price is not sent: each wrong field says what is wrong', async () => {
  const { source, calls } = fakeSource({ course: detail({ status: 'published' }) });
  const m = await mount(source, { modules: APPROVER });
  await fillPrice(m, { price: 'free', gst: '99', sac: '1', share: '120' });
  await submit(m.q('[data-panel="price"] form'));
  assert.equal(calls.listings.length, 0);
  assert.match(m.q('[data-error="price"]').textContent, /in rupees/);
  assert.match(m.q('[data-error="gst"]').textContent, /between 0 and 50/);
  assert.match(m.q('[data-error="sac"]').textContent, /four to eight digits/);
  assert.match(m.q('[data-error="share"]').textContent, /between 0 and 100/);
  assert.equal(m.q('[data-part="preview"]'), null, 'no preview of a price that is not one');

  await fillPrice(m, { price: '0', gst: '18', sac: '999293', share: '70' });
  await submit(m.q('[data-panel="price"] form'));
  assert.match(m.q('[data-error="price"]').textContent, /above zero/);
  assert.equal(calls.listings.length, 0);
  await m.unmount();
});

test('a price the server refuses is shown in its words, e.g. a course that is not published', async () => {
  const { source } = fakeSource({
    setListingCall: async () => {
      throw new LmsWriteError(422, 'Publish the course first.');
    },
  });
  const m = await mount(source, { modules: APPROVER });
  assert.ok(m.q('[data-part="price-not-published"]'));
  await fillPrice(m, { price: '499', gst: '18', sac: '999293', share: '70' });
  await submit(m.q('[data-panel="price"] form'));
  assert.match(m.q('[data-panel="price"] [data-part="said"]').textContent, /Publish the course first/);
  await m.unmount();
});

test('without approve access the price is read-only and says why; the form cannot be sent', async () => {
  const { source, calls } = fakeSource({ course: detail({ status: 'published' }) });
  const m = await mount(source, { modules: WRITER });
  assert.ok(m.q('[data-part="price-needs-reviewer"]'));
  assert.equal(m.q('[data-field="price"]').disabled, true);
  assert.equal(m.q('[data-part="save-price"]').disabled, true);
  await submit(m.q('[data-panel="price"] form'));
  assert.equal(calls.listings.length, 0, 'the screen declines to ask; the API would refuse anyway');
  await m.unmount();
});

test('an existing listing is shown and can be taken off sale', async () => {
  const listing = {
    id: 'l1', courseId: 'c-alg', pricePaise: 49900, gstRateBp: 1800, taxPaise: 8982, totalPaise: 58882,
    hsnSac: '999293', creatorUserId: ME, creatorShareBp: 7000, creatorName: null, onSale: true,
  };
  const { source, calls } = fakeSource({ course: detail({ status: 'published' }), listing });
  const m = await mount(source, { modules: APPROVER });
  assert.equal(m.q('[data-field="price"]').value, '499');
  assert.equal(m.q('[data-field="gst"]').value, '18');
  assert.equal(m.q('[data-field="share"]').value, '70');
  await click(m.q('[data-part="take-off"]'));
  assert.equal(calls.listings[0].onSale, false);
  await m.unmount();
});

test('a new course is a draft on the chosen campus in the right year; no campus, no course', async () => {
  const { source, calls } = fakeSource();
  const m = await mount(source, { modules: WRITER, courseId: undefined });
  await click(m.q('[data-part="new-course"]'));
  await type(m.q('[data-field="title"]'), '  Quadratics  ');
  await type(m.q('[data-field="year"]'), '26-27');
  await submit(m.q('[data-panel="new-course"] form'));
  assert.equal(calls.created.length, 0);
  assert.match(m.q('[data-panel="new-course"] [data-part="said"]').textContent, /2026-27/);

  await type(m.q('[data-field="year"]'), '2026-27');
  await submit(m.q('[data-panel="new-course"] form'));
  assert.deepEqual(calls.created[0], { branchId: 'branch-main', title: 'Quadratics', academicYear: '2026-27' });
  assert.equal(m.q('[data-panel="new-course"]'), null);
  await m.unmount();

  const noCampus = await mount(fakeSource().source, { modules: WRITER, courseId: undefined, ctx: { branch: null } });
  await click(noCampus.q('[data-part="new-course"]'));
  assert.ok(noCampus.q('[data-part="no-campus"]'));
  assert.equal(noCampus.q('[data-part="create-course"]').disabled, true);
  await noCampus.unmount();
});

test('the Courses screen and this one link to each other', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.equal(m.q('[data-part="learners-link"]').getAttribute('href'), '/lms/courses');
  await m.unmount();

  const { CoursesScreen } = await import('../dist-test/lms/CoursesScreen.js');
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const courses = {
    courses: async () => ({ items: [summary()], page: 1, pageSize: 50, total: 1 }),
    course: async () => detail(),
    learners: async () => [],
    roster: async () => ({}),
    colleagues: async () => [],
    openDiscussion: async () => ({}),
  };
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(CoursesScreen, { source: courses })));
  });
  await settle();
  assert.equal(container.querySelector('[data-part="edit-link"]').getAttribute('href'), '/lms/author?course=c-alg');
  await act(async () => root.unmount());
});

// ---------------------------------------------------------- the five states

test('loading: the list and the course are skeletons that mirror their layout', async () => {
  const never = new Promise(() => {});
  const list = fakeSource({ coursesCall: () => never });
  const m = await mount(list.source, { modules: WRITER });
  assert.ok(m.q('[data-skeleton="courses"]'));
  await m.unmount();

  const pane = fakeSource({ courseCall: () => never, lessonsCall: () => never });
  const m2 = await mount(pane.source, { modules: WRITER });
  assert.ok(m2.q('[data-skeleton="author-course"]'));
  await m2.unmount();
});

test('empty: no courses fills the screen with one way to start, and no Refresh', async () => {
  /*
   * S4-WEB-20. The empty list was a small card in the left column, a blank
   * right column, and a Refresh button that gave back the same empty list.
   */
  const { source } = fakeSource({ courses: [] });
  const m = await mount(source, { modules: WRITER, courseId: undefined });
  assert.match(m.container.textContent, /No courses to author yet/);
  const empty = m.q('[data-part="author-empty"]');
  assert.ok(empty, 'the whole-width empty state is drawn');
  assert.equal(m.q('[data-panel="author-courses"]'), null, 'the two-column layout is dropped');
  assert.equal(m.q('[data-part="new-course"]'), null, 'the header does not offer a second New course');
  const buttons = [...empty.querySelectorAll('button')];
  assert.equal(buttons.length, 1, 'exactly one action');
  assert.match(buttons[0].textContent, /New course/);
  assert.ok(!/refresh/i.test(m.container.textContent), 'no Refresh anywhere');

  // The one action does what it says: the new-course form, full width.
  await click(buttons[0]);
  await settle();
  assert.equal(m.q('[data-part="author-empty"]'), null);
  assert.ok(m.all('input').length > 0, 'the new course form is open');
  assert.equal(m.q('[data-panel="author-courses"]'), null, 'still no empty list column beside the form');
  await m.unmount();
});

test('empty, for somebody who may only read: the one action goes to the courses, not to a form', async () => {
  const { source } = fakeSource({ courses: [] });
  const m = await mount(source, { modules: READER, courseId: undefined });
  const empty = m.q('[data-part="author-empty"]');
  assert.ok(empty);
  const buttons = [...empty.querySelectorAll('button')];
  assert.equal(buttons.length, 1);
  assert.match(buttons[0].textContent, /See the courses/);
  await m.unmount();
});

test('empty outline: a course with no lessons says what to do', async () => {
  const { source } = fakeSource({ course: detail({ items: [], itemCount: 0 }) });
  const m = await mount(source, { modules: WRITER });
  assert.ok(m.q('[data-part="outline-empty"]'));
  await m.unmount();
});

test('error and offline: a failed list says so and retries; offline says it is offline', async () => {
  let n = 0;
  const { source } = fakeSource({
    coursesCall: async () => {
      n += 1;
      if (n === 1) throw new LmsError(500);
      return { items: [summary()], page: 1, pageSize: 50, total: 1 };
    },
  });
  const m = await mount(source, { modules: WRITER });
  assert.match(m.container.textContent, /could not be loaded/);
  const retry = m.all('button').find((b) => /try again|retry/i.test(b.textContent));
  assert.ok(retry, 'an error offers a retry');
  await click(retry);
  await settle();
  assert.equal(m.all('[data-course]').length, 1);
  await m.unmount();

  const off = authorListStatus({ t, listed: null, failure: 0, offline: true, roles: [], onRetry: noop });
  assert.equal(off.kind, 'error');
  assert.equal(off.what, t.authoring.offline);
  assert.equal(off.wrote, 'nothing');
});

test('a write while offline says nothing was sent and keeps the draft', async () => {
  const { source } = fakeSource({
    saveCall: async () => {
      throw new LmsError(0);
    },
  });
  const m = await mount(source, { modules: WRITER });
  await click(m.q('[data-lesson="a"] [data-part="lesson-remove"]'));
  await click(m.q('[data-part="save-outline"]'));
  assert.match(m.q('[data-part="said"]').textContent, /offline/);
  await settle(400);
  assert.equal(m.all('[data-lesson]').length, 2);
  await m.unmount();
});

test('no permission: a 403 on the list or the course is the no-permission state, not an error', () => {
  const list = authorListStatus({ t, listed: null, failure: 403, offline: false, roles: ['parent'], onRetry: noop });
  assert.equal(list.kind, 'noPermission');
  assert.equal(list.module, t.authoring.module);
  const pane = authorPaneStatus({ t, course: null, failure: 403, offline: false, roles: ['parent'], onRetry: noop });
  assert.equal(pane.kind, 'noPermission');
  assert.equal(authorPaneStatus({ t, course: null, failure: 404, offline: false, roles: [], onRetry: noop }).what, t.authoring.gone);
});

test('no permission on the screen: a role with no Smart LMS grant sees the refusal and no editor', async () => {
  const { source } = fakeSource({
    coursesCall: async () => {
      throw new LmsError(403);
    },
  });
  const m = await mount(source, { modules: WRITER, courseId: undefined });
  assert.equal(m.q('[data-panel="outline"]'), null);
  assert.match(m.container.textContent, /course authoring/i);
  await m.unmount();
});

// ------------------------------------------------------------ the rail, l10n

test('the screen is on the rail under Learning’s group, on smart_lms, in both languages', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/lms/author');
  assert.ok(item);
  assert.equal(item.module, 'smart_lms');
  assert.equal(t.nav.items[item.label], 'Author courses');
  assert.equal(stringsFor('hi').nav.items[item.label], 'पाठ्यक्रम बनाएँ');
});

test('every authoring string exists in Hindi too, with the same shape', () => {
  const shape = (o) =>
    Object.fromEntries(
      Object.entries(o)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v]),
    );
  assert.deepEqual(shape(stringsFor('hi').authoring), shape(t.authoring));
  const hi = stringsFor('hi').authoring;
  assert.notEqual(hi.title, t.authoring.title);
  assert.match(hi.price.preview('₹1', '₹2', '₹3'), /₹1/);
});

test('in Hindi the screen is in Hindi', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { modules: WRITER, locale: 'hi' });
  const hi = stringsFor('hi').authoring;
  assert.match(m.container.textContent, new RegExp(hi.title));
  assert.match(m.container.textContent, new RegExp(hi.outline.heading));
  assert.match(m.container.textContent, new RegExp(hi.price.heading));
  assert.doesNotMatch(m.q('[data-panel="outline"]').textContent, /Sections and lessons/);
  await m.unmount();
});
