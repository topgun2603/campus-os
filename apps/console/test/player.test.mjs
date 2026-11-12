import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The lesson player (S3-WEB-04).
 *
 * Three layers. The pure helpers (clock, which line is playing, the caption
 * file, the highlighted match). The progress queue, which has to survive a
 * dropped connection without ever writing a number that goes backwards. And
 * the screen against a fake API, for the five states, the keyboard, the
 * transcript jump and what is actually sent.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/lms/courses/c-alg/play',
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
// jsdom has no media pipeline: playing is something the test says happened.
window.HTMLMediaElement.prototype.play = function play() {
  Object.defineProperty(this, 'paused', { configurable: true, value: false });
  this.dispatchEvent(new window.Event('play'));
  return Promise.resolve();
};
window.HTMLMediaElement.prototype.pause = function pause() {
  Object.defineProperty(this, 'paused', { configurable: true, value: true });
  this.dispatchEvent(new window.Event('pause'));
};
window.URL.createObjectURL = () => 'blob:captions';
window.URL.revokeObjectURL = () => {};
globalThis.URL.createObjectURL = () => 'blob:captions';
globalThis.URL.revokeObjectURL = () => {};

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PlayerScreen, playerStatus } = await import('../dist-test/lms/PlayerScreen.js');
const { clock, cueAt, vttFrom, pieces, resumeAt, ProgressQueue } = await import('../dist-test/lms/player.js');
const { apiPlayerSource, ProgressError } = await import('../dist-test/lms/player.source.js');
const { LmsError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

// ------------------------------------------------------------------ data

const cue = (id, startsAtMs, endsAtMs, body, over = {}) => ({
  id,
  startsAtMs,
  endsAtMs,
  body,
  speaker: null,
  source: 'asr',
  confidence: 0.95,
  ...over,
});

const CUES = [
  cue('q1', 0, 4000, 'Today we solve quadratics.'),
  cue('q2', 4000, 9000, 'The discriminant tells you how many roots there are.', { speaker: 'Ms. Bhatia' }),
  cue('q3', 9000, 15000, 'If the discriminant is negative, there are no real roots.', { confidence: 0.4 }),
  cue('q4', 20000, 26000, 'Now factorise <x> & check.'),
];

const entry = (n, over = {}) => ({
  id: `pl-${n}`,
  contentItemId: `lesson-${n}`,
  position: n,
  title: `Lesson ${n}`,
  kind: 'video',
  durationSeconds: 100,
  isRequired: true,
  lockedUntilPreviousComplete: false,
  ...over,
});

const course = (over = {}) => ({
  id: 'c-alg',
  branchId: 'branch-main',
  title: 'Algebra foundations',
  academicYear: '2026-27',
  status: 'published',
  itemCount: 3,
  activeEnrolments: 2,
  ownerName: 'Lakshmi Raghavan',
  items: [entry(1), entry(2, { lockedUntilPreviousComplete: true }), entry(3, { kind: 'notes', durationSeconds: null })],
  discussion: null,
  ...over,
});

const record = (over = {}) => ({
  studentId: 'st-aarav',
  contentItemId: 'lesson-1',
  furthestPositionMs: 40000,
  watchedMs: 52000,
  firstOpenedAt: '2026-10-20T00:00:00.000Z',
  completedAt: null,
  scorePercent: null,
  attempts: 0,
  ...over,
});

const lessonRows = (over = {}) => ({
  courseId: 'c-alg',
  studentId: 'st-aarav',
  lessons: [
    { ...entry(1), open: true, progress: record() },
    { ...entry(2, { lockedUntilPreviousComplete: true }), open: false, progress: null },
    { ...entry(3, { kind: 'notes' }), open: true, progress: null },
  ],
  ...over,
});

const LEARNERS = [
  { studentId: 'st-aarav', studentName: 'Aarav Khanna', enrolmentStatus: 'active', requiredComplete: 0, requiredTotal: 3, watchedMs: 0, completedAt: null },
];

function fakeSource(over = {}) {
  const calls = { sync: [], transcript: [], playback: 0 };
  const source = {
    calls,
    course: async () => course(),
    learners: async () => LEARNERS,
    lessonsFor: async () => lessonRows(),
    lesson: async () => ({ id: 'lesson-1', language: 'en', title: 'Lesson 1' }),
    playback: async () => {
      calls.playback += 1;
      return {
        contentItemId: 'lesson-1',
        url: '/v1/learning/media/abc',
        expiresAt: new Date(Date.now() + 600000).toISOString(),
        expiresInSeconds: 600,
        contentType: 'video/mp4',
        durationSeconds: 100,
        provider: 'file',
      };
    },
    transcript: async (id, query) => {
      calls.transcript.push(query ?? null);
      const q = query?.trim().toLowerCase();
      const cues = q ? CUES.filter((c) => c.body.toLowerCase().includes(q)) : CUES;
      return { contentItemId: id, query: q ?? null, cues, totalCues: CUES.length };
    },
    sync: async (packets) => {
      calls.sync.push(packets);
      return { records: packets.map((p) => record({ furthestPositionMs: p.furthestPositionMs, watchedMs: p.watchedMs })), skipped: 0 };
    },
    ...over,
  };
  return source;
}

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

async function mount(source, { locale = 'en', props } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(
        LanguageProvider,
        { locale, setLocale: () => {} },
        h(
          TenantProvider,
          { value: tenant() },
          h(PlayerScreen, { source, courseId: 'c-alg', resolveUrl: (p) => `http://api${p}`, ...props }),
        ),
      ),
    );
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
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

async function choose(select, value) {
  if (isSelectTrigger(select)) return pickByValue(window, act, select, value);
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(select, value);
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

const key = (el, k) =>
  act(async () => {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });

// ------------------------------------------------------------ pure helpers

test('clock never goes negative or fractional, and grows an hour column only when needed', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65_900), '1:05');
  assert.equal(clock(3_725_000), '1:02:05');
  assert.equal(clock(-5), '0:00');
  assert.equal(clock(Number.NaN), '0:00');
});

test('cueAt finds the line being said, and nothing in the gaps', () => {
  assert.equal(cueAt(CUES, 0), 0);
  assert.equal(cueAt(CUES, 3999), 0);
  assert.equal(cueAt(CUES, 4000), 1);
  assert.equal(cueAt(CUES, 16000), -1, 'between q3 and q4 nobody is speaking');
  assert.equal(cueAt(CUES, 25999), 3);
  assert.equal(cueAt(CUES, 26000), -1);
  assert.equal(cueAt([], 100), -1);
});

test('the caption file is WebVTT with timestamps, and cue text cannot inject markup', () => {
  const vtt = vttFrom(CUES);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.match(vtt, /00:00:04\.000 --> 00:00:09\.000\nThe discriminant/);
  assert.match(vtt, /Now factorise &lt;x&gt; &amp; check\./);
  assert.ok(!vtt.includes('<x>'));
  // a blank line would end the cue early
  assert.ok(!vttFrom([cue('z', 0, 1000, 'one\n\ntwo')]).includes('one\n\ntwo'));
  // a zero-length cue is given a breath, or the browser drops it
  assert.match(vttFrom([cue('z', 1000, 1000, 'blink')]), /00:00:01\.000 --> 00:00:01\.500/);
});

test('pieces marks every match, case-insensitively, without losing text', () => {
  const out = pieces('The Discriminant and the discriminant', 'discriminant');
  assert.deepEqual(out.map((p) => p.hit), [false, true, false, true]);
  assert.equal(out.map((p) => p.text).join(''), 'The Discriminant and the discriminant');
  assert.deepEqual(pieces('plain', ''), [{ text: 'plain', hit: false }]);
  assert.deepEqual(pieces('plain', 'zzz'), [{ text: 'plain', hit: false }]);
});

test('resumeAt picks up shortly before where the learner left, and starts a finished lesson over', () => {
  assert.equal(resumeAt(null), 0);
  assert.equal(resumeAt(record({ furthestPositionMs: 40000 })), 35000);
  assert.equal(resumeAt(record({ furthestPositionMs: 2000 })), 0);
  assert.equal(resumeAt(record({ completedAt: '2026-10-21T00:00:00.000Z' })), 0);
});

// ----------------------------------------------------------- the progress queue

const queueOf = (sync, options = {}) =>
  new ProgressQueue({ sync }, { studentId: 'st-aarav', contentItemId: 'lesson-1', now: () => new Date('2026-10-27T10:00:00.000Z'), ...options });

test('a packet that did not arrive is sent again exactly as it was, with the same key', async () => {
  const sent = [];
  let fail = true;
  const q = queueOf(async (packets) => {
    sent.push(packets);
    if (fail) throw new ProgressError(0);
    return { records: [record()], skipped: 0 };
  });
  q.note(10000, 10000);
  assert.equal(await q.flush(), 'failed');
  assert.ok(q.waiting, 'kept for the next try');
  fail = false;
  assert.equal(await q.flush(), 'saved');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0], 'a retry is the same packet, key and all');
  assert.equal(q.waiting, false);
  assert.equal(await q.flush(), 'idle');
});

test('the numbers only grow, one packet is queued per lesson, and the key changes when they do', async () => {
  const sent = [];
  const q = queueOf(async (p) => (sent.push(p), { records: [record()], skipped: 0 }), { watchedBaseMs: 5000, furthestBaseMs: 30000 });
  q.note(32000, 2000);
  q.note(31000, 1000); // seeking back: watched adds, furthest does not drop
  q.note(31000, 0); // nothing moved: no new packet
  await q.flush();
  assert.equal(sent[0].length, 1, 'never two packets for one lesson in a batch');
  assert.equal(sent[0][0].furthestPositionMs, 32000);
  assert.equal(sent[0][0].watchedMs, 8000);
  assert.equal(sent[0][0].completed, false);
  assert.equal(sent[0][0].studentId, 'st-aarav');
  assert.match(sent[0][0].idempotencyKey, /^st-aarav:lesson-1:\d+$/);
  q.note(40000, 8000);
  await q.flush();
  assert.notEqual(sent[1][0].idempotencyKey, sent[0][0].idempotencyKey);
  assert.ok(sent[1][0].watchedMs > sent[0][0].watchedMs);
});

test('finished stays finished, and a late note does not erase what was noted while sending', async () => {
  const sent = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const q = queueOf(async (p) => {
    sent.push(p);
    await gate;
    return { records: [record()], skipped: 0 };
  });
  q.note(90000, 1000, true);
  const first = q.flush();
  assert.equal(await q.flush(), 'busy', 'one request in the air at a time');
  q.note(91000, 1000); // arrives mid-flight
  release();
  assert.equal(await first, 'saved');
  assert.ok(q.waiting, 'the newer numbers are still queued');
  await q.flush();
  assert.equal(sent[1][0].completed, true, 'a later packet cannot un-finish it');
});

test('a refusal is not retried forever, and says why; a server error is retried', async () => {
  const q403 = queueOf(async () => {
    throw new ProgressError(403);
  });
  q403.note(1000, 1000);
  assert.equal(await q403.flush(), 'refused');
  assert.equal(q403.lastStatus, 403);
  assert.equal(q403.waiting, false);

  const q500 = queueOf(async () => {
    throw new ProgressError(503);
  });
  q500.note(1000, 1000);
  assert.equal(await q500.flush(), 'failed');
  assert.equal(q500.waiting, true);

  const skipped = queueOf(async () => ({ records: [], skipped: 1 }));
  skipped.note(1000, 1000);
  assert.equal(await skipped.flush(), 'refused', 'a child outside reach cannot be fixed by retrying');
  assert.equal(skipped.waiting, false);
});

// ------------------------------------------------------------- the source

test('the API source asks for the right endpoints and sends the packets as given', async () => {
  const seen = [];
  const client = {
    GET: async (path, init) => {
      seen.push(['GET', path, init]);
      return { data: path.includes('transcript') ? { cues: [], totalCues: 0 } : { ok: true }, response: { ok: true, status: 200 } };
    },
    POST: async (path, init) => {
      seen.push(['POST', path, init]);
      return { data: { records: [], skipped: 0 }, response: { ok: true, status: 201 } };
    },
  };
  const source = apiPlayerSource(client);
  await source.transcript('lesson-1', '  roots ');
  await source.transcript('lesson-1');
  await source.sync([{ studentId: 's', contentItemId: 'l', clientTs: 'x', idempotencyKey: 'k' }]);
  assert.deepEqual(seen[0][2].params.query, { q: 'roots' }, 'trimmed');
  assert.deepEqual(seen[1][2].params.query, {}, 'no empty q');
  assert.equal(seen[2][1], '/v1/learning/progress');
  assert.equal(seen[2][2].body.packets[0].idempotencyKey, 'k');
});

test('the API source turns refusals and a dead network into typed errors', async () => {
  const refused = apiPlayerSource({
    GET: async () => ({ data: undefined, response: { ok: false, status: 403 } }),
    POST: async () => ({ data: undefined, response: { ok: false, status: 403 } }),
  });
  await assert.rejects(refused.playback('l'), (e) => e instanceof LmsError && e.status === 403);
  await assert.rejects(refused.sync([]), (e) => e instanceof ProgressError && e.status === 403);
  const dead = apiPlayerSource({
    GET: async () => {
      throw new TypeError('fetch failed');
    },
    POST: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(dead.course('c'), (e) => e instanceof LmsError && e.status === 0);
  await assert.rejects(dead.sync([]), (e) => e instanceof ProgressError && e.status === 0);
});

// ------------------------------------------------------------ the states

test('playerStatus names each of the five states', () => {
  const base = { t, course: null, failure: null, offline: false, roles: ['teacher'], onRetry: () => {} };
  assert.equal(playerStatus(base).kind, 'loading');
  assert.equal(playerStatus({ ...base, course: course() }).kind, 'ready');
  assert.equal(playerStatus({ ...base, course: course({ items: [] }) }).kind, 'empty');
  assert.equal(playerStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(playerStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(playerStatus({ ...base, failure: 404 }).what, t.player.gone);
  assert.equal(playerStatus({ ...base, failure: 0, offline: true }).what, t.player.offline);
});

test('loading draws the skeleton of the loaded layout, then the chapters', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const source = fakeSource({
    course: async () => {
      await gate;
      return course();
    },
  });
  const view = await mount(source);
  assert.ok(view.q('[data-slot="skeleton"]'), 'skeletons while the course loads');
  assert.equal(view.all('[data-chapter]').length, 0);
  release();
  await settle();
  assert.equal(view.q('[data-slot="skeleton"]'), null);
  assert.equal(view.all('[data-chapter]').length, 3);
  await view.unmount();
});

test('a course with no lessons is an empty state, not a blank player', async () => {
  const view = await mount(fakeSource({ course: async () => course({ items: [] }) }));
  assert.match(view.container.textContent, new RegExp(t.player.emptyCourse));
  assert.equal(view.q('[data-part="player"]'), null);
  await view.unmount();
});

test('a failed load is an error that says nothing was changed and can be retried', async () => {
  let fail = true;
  const view = await mount(
    fakeSource({
      course: async () => {
        if (fail) throw new LmsError(500);
        return course();
      },
    }),
  );
  assert.match(view.container.textContent, new RegExp(t.player.failed));
  fail = false;
  const retry = view.all('button').find((b) => /try again|retry/i.test(b.textContent));
  assert.ok(retry, 'a retry action');
  await click(retry);
  await settle();
  assert.equal(view.all('[data-chapter]').length, 3);
  await view.unmount();
});

test('offline says so, and the course loads again when the connection returns', async () => {
  online = false;
  let fail = true;
  const view = await mount(
    fakeSource({
      course: async () => {
        if (fail) throw new LmsError(0);
        return course();
      },
    }),
  );
  assert.match(view.container.textContent, new RegExp(t.player.offline));
  online = true;
  fail = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  await settle();
  assert.equal(view.all('[data-chapter]').length, 3);
  await view.unmount();
});

test('a refused course names the module and draws no player', async () => {
  const view = await mount(
    fakeSource({
      course: async () => {
        throw new LmsError(403);
      },
    }),
  );
  assert.equal(view.q('[data-part="player"]'), null);
  assert.match(view.container.textContent, /cannot open/i);
  await view.unmount();
});

test('a course gone from the school says so', async () => {
  const view = await mount(
    fakeSource({
      course: async () => {
        throw new LmsError(404);
      },
    }),
  );
  assert.match(view.container.textContent, new RegExp(t.player.gone));
  await view.unmount();
});

// ------------------------------------------------------- the player itself

test('the video has a signed source, a caption track from the transcript, and labelled controls', async () => {
  const view = await mount(fakeSource());
  const video = view.q('video');
  assert.equal(video.getAttribute('src'), 'http://api/v1/learning/media/abc');
  const track = view.q('video track');
  assert.equal(track.getAttribute('kind'), 'captions');
  assert.equal(track.getAttribute('srclang'), 'en');
  assert.equal(track.getAttribute('src'), 'blob:captions');
  for (const label of [t.player.play, t.player.back10, t.player.forward10, t.player.mute, t.player.fullscreen, t.player.captionsOff]) {
    assert.ok(view.q(`button[aria-label="${label}"]`), `a button named ${label}`);
  }
  assert.ok(view.q(`input[type="range"][aria-label="${t.player.seek}"]`), 'a labelled seek slider');
  assert.ok(view.q('[role="group"][aria-label]'), 'the controls are a named group');
  assert.ok(view.q('[data-part="player"]').getAttribute('tabindex') === '0', 'focusable, so shortcuts work');
  await view.unmount();
});

test('the keyboard plays, seeks, mutes and toggles captions', async () => {
  const view = await mount(fakeSource());
  const group = view.q('[data-part="player"]');
  const video = view.q('video');
  Object.defineProperty(video, 'duration', { configurable: true, value: 100 });
  video.currentTime = 20;
  await key(group, ' ');
  assert.equal(video.paused, false, 'space plays');
  await key(group, ' ');
  assert.equal(video.paused, true, 'and pauses');
  await key(group, 'ArrowRight');
  assert.equal(video.currentTime, 25);
  await key(group, 'j');
  assert.equal(video.currentTime, 15);
  await key(group, 'l');
  assert.equal(video.currentTime, 25);
  await key(group, '5');
  assert.equal(video.currentTime, 50, 'a digit jumps to that tenth');
  await key(group, 'ArrowLeft');
  assert.equal(video.currentTime, 45);
  await key(group, 'm');
  assert.equal(video.muted, true);
  assert.ok(view.q(`button[aria-label="${t.player.unmute}"]`));
  assert.ok(view.q(`button[aria-label="${t.player.captionsOff}"]`));
  await key(group, 'c');
  assert.ok(view.q(`button[aria-label="${t.player.captionsOn}"]`), 'c turns captions off');
  await key(group, 'ArrowLeft'); // clamped, not negative
  video.currentTime = 2;
  await key(group, 'ArrowLeft');
  assert.equal(video.currentTime, 0);
  await view.unmount();
});

test('typing in the search box is not a shortcut', async () => {
  const view = await mount(fakeSource());
  const video = view.q('video');
  const box = view.q('input[type="search"]');
  await act(async () => {
    box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
  });
  assert.notEqual(video.muted, true, 'm in a text field does not mute');
  await view.unmount();
});

test('every transcript line is a button that jumps the video to its time and plays', async () => {
  const view = await mount(fakeSource());
  const video = view.q('video');
  const line = view.q('[data-cue="q3"]');
  assert.match(line.getAttribute('aria-label'), /0:09/);
  await click(line);
  assert.equal(video.currentTime, 9);
  assert.equal(video.paused, false);
  await view.unmount();
});

test('the line being said is marked as current while the video plays', async () => {
  const view = await mount(fakeSource());
  const video = view.q('video');
  video.currentTime = 5;
  await act(async () => {
    video.dispatchEvent(new window.Event('timeupdate'));
  });
  assert.equal(view.q('[data-cue="q2"]').getAttribute('aria-current'), 'true');
  assert.equal(view.q('[data-cue="q1"]').getAttribute('aria-current'), null);
  await view.unmount();
});

test('searching asks the server, marks the match, jumps on click, and clears', async () => {
  const source = fakeSource();
  const view = await mount(source);
  const box = view.q('input[type="search"]');
  await type(box, 'discriminant');
  await settle(400);
  assert.ok(source.calls.transcript.includes('discriminant'), 'the database does the matching');
  assert.deepEqual(view.all('[data-cue]').map((c) => c.getAttribute('data-cue')), ['q2', 'q3']);
  assert.equal(view.all('mark').length, 2);
  assert.match(view.q('[data-part="result-count"]').textContent, /2 of 4/);
  await click(view.q('[data-cue="q3"]'));
  assert.equal(view.q('video').currentTime, 9);
  await click(view.q(`button[aria-label="${t.player.clearSearch}"]`));
  await settle(50);
  assert.equal(view.all('[data-cue]').length, 4);
  assert.equal(view.all('mark').length, 0);
  await view.unmount();
});

test('a search with no match says what was searched and how many lines there are', async () => {
  const view = await mount(fakeSource());
  await type(view.q('input[type="search"]'), 'photosynthesis');
  await settle(400);
  assert.equal(view.all('[data-cue]').length, 0);
  assert.match(view.q('[data-part="result-count"]').textContent, /photosynthesis/);
  assert.match(view.q('[data-part="result-count"]').textContent, /4 lines/);
  await view.unmount();
});

test('an older search that answers late cannot overwrite a newer one', async () => {
  const resolvers = {};
  const source = fakeSource({
    transcript: async (id, q) => {
      if (!q) return { contentItemId: id, cues: CUES, totalCues: 4, query: null };
      return new Promise((resolve) => {
        resolvers[q] = () => resolve({ contentItemId: id, cues: CUES.filter((c) => c.body.includes(q)), totalCues: 4, query: q });
      });
    },
  });
  const view = await mount(source);
  await type(view.q('input[type="search"]'), 'roots');
  await settle(300);
  await type(view.q('input[type="search"]'), 'Today');
  await settle(300);
  await act(async () => {
    resolvers['Today']();
    await Promise.resolve();
  });
  await act(async () => {
    resolvers['roots']();
    await Promise.resolve();
  });
  await settle();
  assert.deepEqual(view.all('[data-cue]').map((c) => c.getAttribute('data-cue')), ['q1']);
  await view.unmount();
});

test('a lesson with no transcript says so, and has no search box or captions', async () => {
  const view = await mount(fakeSource({ transcript: async (id) => ({ contentItemId: id, cues: [], totalCues: 0, query: null }) }));
  assert.ok(view.q('[data-part="no-transcript"]'));
  assert.equal(view.q('input[type="search"]'), null);
  assert.equal(view.q('video track'), null);
  assert.equal(view.q(`button[aria-label="${t.player.noCaptions}"]`).disabled, true);
  await view.unmount();
});

test('a transcript that fails to load can be retried, and the video still plays', async () => {
  let fail = true;
  const view = await mount(
    fakeSource({
      transcript: async (id) => {
        if (fail) throw new LmsError(500);
        return { contentItemId: id, cues: CUES, totalCues: 4, query: null };
      },
    }),
  );
  assert.ok(view.q('[data-part="transcript-failed"]'));
  assert.ok(view.q('video'), 'the lesson is not hidden because its words are');
  fail = false;
  await click(view.q('[data-part="transcript-failed"] button'));
  await settle();
  assert.equal(view.all('[data-cue]').length, 4);
  await view.unmount();
});

test('no media yet, a failed link, and a stream this browser cannot play each say so', async () => {
  const none = await mount(fakeSource({ playback: async () => { throw new LmsError(404); } }));
  assert.ok(none.q('[data-part="no-media"]'));
  assert.equal(none.q('video'), null);
  await none.unmount();

  const failed = await mount(fakeSource({ playback: async () => { throw new LmsError(500); } }));
  assert.ok(failed.q('[data-part="media-failed"]'));
  await failed.unmount();

  const hls = await mount(fakeSource({ playback: muxGrant }), { props: { loadHls: async () => fakeHls().Hls } });
  assert.equal(hls.q('[data-part="hls-unsupported"]'), null, 'hls.js is the fallback now, not a dead end');
  await hls.unmount();

  const noMse = fakeHls({ supported: false });
  const stuck = await mount(fakeSource({ playback: muxGrant }), { props: { loadHls: async () => noMse.Hls } });
  assert.ok(stuck.q('[data-part="hls-unsupported"]'), 'a browser with neither native HLS nor Media Source says so');
  assert.equal(noMse.instances.length, 0);
  await stuck.unmount();
});

const muxGrant = async () => ({
  contentItemId: 'lesson-1',
  url: 'https://stream.mux.com/x.m3u8',
  expiresAt: new Date(Date.now() + 600000).toISOString(),
  expiresInSeconds: 600,
  contentType: 'application/x-mpegURL',
  provider: 'mux',
});

/** A stand-in for hls.js that records what the player asked of it. */
function fakeHls({ supported = true } = {}) {
  const instances = [];
  class Hls {
    static isSupported() {
      return supported;
    }
    static Events = { ERROR: 'hlsError' };
    static ErrorTypes = { MEDIA_ERROR: 'mediaError' };
    constructor() {
      this.handlers = {};
      this.loaded = [];
      this.destroyed = false;
      this.recovered = 0;
      instances.push(this);
    }
    on(event, handler) {
      this.handlers[event] = handler;
    }
    attachMedia(el) {
      this.media = el;
    }
    loadSource(url) {
      this.loaded.push(url);
    }
    recoverMediaError() {
      this.recovered += 1;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { Hls, instances };
}

/** Pretend to be Safari for the length of one test: the element plays HLS itself. */
function nativeHls(on) {
  const proto = window.HTMLMediaElement.prototype;
  const was = proto.canPlayType;
  proto.canPlayType = on ? (type) => (type === 'application/vnd.apple.mpegurl' ? 'maybe' : '') : was;
  return () => {
    proto.canPlayType = was;
  };
}

test('hls.js plays a Mux stream where the browser cannot: attached to the same video, captions and keys intact', async () => {
  const lib = fakeHls();
  const view = await mount(fakeSource({ playback: muxGrant }), { props: { loadHls: async () => lib.Hls, resolveUrl: (p) => p } });
  const video = view.q('video');
  assert.equal(lib.instances.length, 1);
  const [hls] = lib.instances;
  assert.equal(hls.media, video, 'attached to the player’s own element');
  assert.deepEqual(hls.loaded, ['https://stream.mux.com/x.m3u8']);
  assert.equal(video.getAttribute('src'), null, 'the stream goes through hls.js, not the src attribute');
  assert.equal(view.q('video track').getAttribute('kind'), 'captions', 'the caption track is still there');

  const group = view.q('[data-part="player"]');
  Object.defineProperty(video, 'duration', { configurable: true, value: 100 });
  video.currentTime = 20;
  await key(group, 'ArrowRight');
  assert.equal(video.currentTime, 25, 'keyboard seeking works');
  await key(group, 'c');
  assert.ok(view.q(`button[aria-label="${t.player.captionsOn}"]`), 'and so do captions');

  await view.unmount();
  assert.equal(hls.destroyed, true, 'leaving the lesson releases the stream');
});

test('hls.js: progress is still saved for a chosen learner', async () => {
  const lib = fakeHls();
  const source = fakeSource({ playback: muxGrant });
  const view = await mount(source, { props: { loadHls: async () => lib.Hls, resolveUrl: (p) => p } });
  await choose(view.q('#player-learner'), 'st-aarav');
  await settle();
  const video = view.q('video');
  await act(async () => video.dispatchEvent(new window.Event('play')));
  await new Promise((r) => setTimeout(r, 15));
  video.currentTime = 60;
  await act(async () => video.dispatchEvent(new window.Event('timeupdate')));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await settle();
  assert.equal(source.calls.sync.length, 1);
  assert.equal(source.calls.sync[0][0].studentId, 'st-aarav');
  assert.ok(source.calls.sync[0][0].furthestPositionMs >= 60000);
  await view.unmount();
});

test('hls.js: a fatal stream error is a failed video with a retry, and a media glitch is tried once first', async () => {
  const lib = fakeHls();
  const view = await mount(fakeSource({ playback: muxGrant }), { props: { loadHls: async () => lib.Hls, resolveUrl: (p) => p } });
  const [hls] = lib.instances;
  await act(async () => hls.handlers.hlsError('hlsError', { fatal: false, type: 'networkError' }));
  assert.equal(view.q('[data-part="media-failed"]'), null, 'a non-fatal error is ignored');
  await act(async () => hls.handlers.hlsError('hlsError', { fatal: true, type: 'mediaError' }));
  assert.equal(hls.recovered, 1);
  assert.equal(view.q('[data-part="media-failed"]'), null);
  await act(async () => hls.handlers.hlsError('hlsError', { fatal: true, type: 'networkError' }));
  assert.ok(view.q('[data-part="media-failed"]'));
  await view.unmount();
});

test('where the browser plays HLS itself (Safari), hls.js is never loaded and the element gets the url', async () => {
  const restore = nativeHls(true);
  try {
    let loads = 0;
    const view = await mount(fakeSource({ playback: muxGrant }), {
      props: {
        resolveUrl: (p) => p,
        loadHls: async () => {
          loads += 1;
          return fakeHls().Hls;
        },
      },
    });
    assert.equal(view.q('video').getAttribute('src'), 'https://stream.mux.com/x.m3u8');
    assert.equal(loads, 0);
    assert.equal(view.q('[data-part="hls-unsupported"]'), null);
    await view.unmount();
  } finally {
    restore();
  }
});

test('the real hls.js is bundled at a pinned version and reports no Media Source here', async () => {
  const { default: Hls } = await import('hls.js');
  assert.equal(Hls.isSupported(), false);
  const { dependencies } = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(dependencies['hls.js'], /^\d+\.\d+\.\d+$/, 'an exact version, no range');
});

test('a link that ran out is fetched again and the lesson goes on from the same place', async () => {
  const source = fakeSource();
  let n = 0;
  source.playback = async () => {
    n += 1;
    return {
      contentItemId: 'lesson-1',
      url: `/v1/learning/media/g${n}`,
      expiresAt: new Date(Date.now() + (n === 1 ? -1000 : 600000)).toISOString(),
      expiresInSeconds: 600,
      contentType: 'video/mp4',
      provider: 'file',
    };
  };
  const view = await mount(source);
  assert.match(view.q('video').getAttribute('src'), /g1$/);
  await act(async () => {
    view.q('video').dispatchEvent(new window.Event('error'));
  });
  await settle();
  assert.match(view.q('video').getAttribute('src'), /g2$/);
  assert.equal(n, 2);
  await view.unmount();
});

test('a chapter that is not a video says what it is instead of drawing a dead player', async () => {
  const view = await mount(fakeSource(), { props: { initialLessonId: 'lesson-3' } });
  assert.ok(view.q('[data-part="not-video"]'));
  assert.equal(view.q('video'), null);
  assert.equal(view.q('[data-panel="transcript"]'), null);
  await view.unmount();
});

// ------------------------------------------------------- chapters & progress

test('chapters list the playlist in order, marking the open one', async () => {
  const view = await mount(fakeSource());
  const chapters = view.all('[data-chapter]');
  assert.deepEqual(chapters.map((c) => c.getAttribute('data-chapter')), ['lesson-1', 'lesson-2', 'lesson-3']);
  assert.equal(chapters[0].getAttribute('aria-current'), 'true');
  await click(chapters[2]);
  assert.equal(view.q('[data-chapter="lesson-3"]').getAttribute('aria-current'), 'true');
  await view.unmount();
});

test('with no learner chosen it is a preview: nothing is locked and nothing is ever sent', async () => {
  const source = fakeSource();
  const view = await mount(source);
  assert.match(view.q('[data-part="preview-note"]').textContent, new RegExp(t.player.previewNote));
  assert.equal(view.q('[data-chapter="lesson-2"]').disabled, false);
  const video = view.q('video');
  await act(async () => video.dispatchEvent(new window.Event('play')));
  await new Promise((r) => setTimeout(r, 10));
  video.currentTime = 30;
  await act(async () => video.dispatchEvent(new window.Event('timeupdate')));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await view.unmount();
  assert.equal(source.calls.sync.length, 0);
});

test('choosing a learner locks what they have not earned and shows where they are', async () => {
  const view = await mount(fakeSource());
  await choose(view.q('#player-learner'), 'st-aarav');
  await settle();
  assert.equal(view.q('[data-chapter="lesson-2"]').disabled, true);
  assert.match(view.q('[data-chapter="lesson-2"]').textContent, new RegExp(t.player.lockedWhy));
  assert.equal(view.q('[data-chapter="lesson-3"]').disabled, false);
  await view.unmount();
});

test('with a learner chosen, the lesson resumes, and pausing sends one idempotent packet', async () => {
  const source = fakeSource();
  const view = await mount(source);
  await choose(view.q('#player-learner'), 'st-aarav');
  await settle();
  const video = view.q('video');
  Object.defineProperty(video, 'duration', { configurable: true, value: 100 });
  Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
  await act(async () => video.dispatchEvent(new window.Event('loadedmetadata')));
  assert.equal(video.currentTime, 35, 'five seconds before the furthest point on file');
  assert.match(view.q('[data-part="save"]').textContent, /0:35/);

  await act(async () => video.dispatchEvent(new window.Event('play')));
  await new Promise((r) => setTimeout(r, 15));
  video.currentTime = 36;
  await act(async () => video.dispatchEvent(new window.Event('timeupdate')));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await settle();

  assert.equal(source.calls.sync.length, 1);
  const [packet] = source.calls.sync[0];
  assert.equal(packet.studentId, 'st-aarav');
  assert.equal(packet.contentItemId, 'lesson-1');
  assert.equal(packet.furthestPositionMs, 40000, 'the high-water mark does not drop to the resume point');
  assert.ok(packet.watchedMs > 52000, 'adds to the time already on file');
  assert.ok(packet.idempotencyKey);
  assert.match(view.q('[data-part="save"]').textContent, new RegExp(t.player.saveSaved));
  await view.unmount();
});

test('a dropped connection keeps the place and says so, then sends it when the network is back', async () => {
  let down = true;
  const source = fakeSource({
    sync: async (packets) => {
      source.calls.sync.push(packets);
      if (down) throw new ProgressError(0);
      return { records: [record()], skipped: 0 };
    },
  });
  const view = await mount(source);
  await choose(view.q('#player-learner'), 'st-aarav');
  await settle();
  const video = view.q('video');
  await act(async () => video.dispatchEvent(new window.Event('play')));
  await new Promise((r) => setTimeout(r, 15));
  video.currentTime = 60;
  await act(async () => video.dispatchEvent(new window.Event('timeupdate')));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await settle();
  assert.match(view.q('[data-part="save"]').textContent, /not saved|offline/i);
  down = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  await settle();
  assert.equal(source.calls.sync.length, 2);
  assert.deepEqual(source.calls.sync[1], source.calls.sync[0], 'the same packet, the same key');
  assert.match(view.q('[data-part="save"]').textContent, new RegExp(t.player.saveSaved));
  await view.unmount();
});

test('a learner the caller may not record for is told, and the packet is not retried', async () => {
  const source = fakeSource({
    sync: async (packets) => {
      source.calls.sync.push(packets);
      throw new ProgressError(403);
    },
  });
  const view = await mount(source);
  await choose(view.q('#player-learner'), 'st-aarav');
  await settle();
  const video = view.q('video');
  await act(async () => video.dispatchEvent(new window.Event('play')));
  await new Promise((r) => setTimeout(r, 15));
  video.currentTime = 60;
  await act(async () => video.dispatchEvent(new window.Event('timeupdate')));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await settle();
  assert.match(view.q('[data-part="save"]').textContent, new RegExp(t.player.saveNoPermission));
  await act(async () => video.dispatchEvent(new window.Event('pause')));
  await settle();
  assert.equal(source.calls.sync.length, 1, 'not sent again');
  await view.unmount();
});

test('if the learners cannot be listed it stays a preview and says why', async () => {
  const view = await mount(fakeSource({ learners: async () => { throw new LmsError(500); } }));
  assert.match(view.q('[data-part="preview-note"]').textContent, new RegExp(t.player.learnersFailed));
  assert.ok(view.q('video'), 'the lesson still plays');
  await view.unmount();
});

// ---------------------------------------------------------------- Hindi

test('Hindi draws the whole player in Hindi', async () => {
  const view = await mount(fakeSource(), { locale: 'hi' });
  const text = view.container.textContent;
  assert.match(text, new RegExp(hi.player.chapters));
  assert.match(text, new RegExp(hi.player.transcript));
  assert.ok(view.q(`button[aria-label="${hi.player.play}"]`));
  assert.ok(view.q(`input[aria-label="${hi.player.search}"]`));
  assert.ok(view.q(`input[aria-label="${hi.player.seek}"]`));
  assert.notEqual(hi.player.play, t.player.play);
  await view.unmount();
});

test('every player string exists in Hindi and none is left in English', () => {
  const flat = (o, p = '') =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, typeof v === 'function' ? v('Video', 3, 4) : v]],
    );
  const en = new Map(flat(t.player));
  for (const [path, value] of flat(hi.player)) {
    assert.ok(en.has(path), `${path} is in both`);
    assert.ok(String(value).length > 0, `${path} is not empty`);
    // The product names and key letters may stay Latin; a sentence may not.
    if (!/^(Safari|LMS)/.test(String(value)) && String(value).split(' ').length > 3) {
      assert.match(String(value), /[ऀ-ॿ]/, `${path} is Hindi`);
    }
  }
  assert.equal(flat(hi.player).length, en.size, 'the same keys');
});
