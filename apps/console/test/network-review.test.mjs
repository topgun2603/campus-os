import test from 'node:test';
import { optionsOf } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The course review queue and the school's network panel (S3-WEB-14).
 *
 * Both halves of ADR-0014's review flow, against a fake API that records what
 * it was asked. What matters here is the care around the decision: a rejection
 * with no note is refused before anything is sent, a stale review (409) is
 * shown as stale and the queue is refreshed rather than the decision retried,
 * a preview opens a read-only preview of that course alone (S3-API-53) with the
 * reason the school will read - never a support session - and a person without
 * the platform's door or the approver cell is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/reviews',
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
const { ReviewsScreen, reviewsStatus } = await import('../dist-test/platform/ReviewsScreen.js');
const { ReviewError } = await import('../dist-test/platform/reviews.source.js');
const { NetworkPanel, networkAction, networkStatus } = await import('../dist-test/lms/NetworkPanel.js');
const { LmsError, LmsWriteError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const noop = () => undefined;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(element, { locale } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: ['platform_operator'] } }) }, screen));
  });
  await settle();
  return {
    container,
    // A form opens in a dialog, which is a portal: look in the page first, then in the dialog (S4-PLT-65).
    q: (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`),
    all: (sel) => {
      const own = [...container.querySelectorAll(sel)];
      return own.length ? own : [...window.document.querySelectorAll(`[role="dialog"] ${sel}`)];
    },
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

// ------------------------------------------------------------ the queue

const review = (over = {}) => ({
  id: 'rv-1',
  sellerTenantId: 'tenant-greenwood',
  sellerName: 'Greenwood Public School',
  courseId: 'course-algebra',
  courseTitle: 'Algebra Foundations',
  lessonCount: 12,
  revision: 3,
  submittedAt: '2026-10-27T09:30:00.000Z',
  submittedBy: 'Meera Pillai',
  decision: 'pending',
  note: null,
  decidedAt: null,
  decidedBy: null,
  ...over,
});

const previewOf = (over = {}) => ({
  id: 'preview-1',
  reviewId: 'rv-1',
  courseId: 'course-algebra',
  courseTitle: 'Algebra Foundations',
  sellerName: 'Greenwood Public School',
  revision: 3,
  reason: 'Network review of Algebra Foundations, revision 3.',
  expiresAt: '2026-10-28T10:00:00.000Z',
  lessons: [
    {
      contentItemId: 'lesson-1',
      position: 1,
      sectionTitle: 'Foundations',
      title: 'Linear equations',
      description: null,
      kind: 'video',
      durationSeconds: 600,
      required: true,
      lockedUntilPreviousComplete: false,
      hasMedia: true,
      progress: null,
    },
    {
      contentItemId: 'lesson-2',
      position: 2,
      sectionTitle: null,
      title: 'Formula sheet',
      description: null,
      kind: 'notes',
      durationSeconds: null,
      required: false,
      lockedUntilPreviousComplete: true,
      hasMedia: false,
      progress: null,
    },
  ],
  ...over,
});

function fakeReviews({ rows = [review()], queue, approve, reject, preview } = {}) {
  const calls = { queue: [], approve: [], reject: [], preview: [] };
  return {
    calls,
    source: {
      async queue(decision) {
        calls.queue.push(decision);
        if (queue) return queue(calls.queue.length);
        return rows;
      },
      async approve(id, note) {
        calls.approve.push([id, note]);
        if (approve) return approve();
        return review({ decision: 'approved' });
      },
      async reject(id, note) {
        calls.reject.push([id, note]);
        if (reject) return reject();
        return review({ decision: 'rejected', note });
      },
      async preview(reviewId, reason, minutes) {
        calls.preview.push([reviewId, reason, minutes]);
        if (preview) return preview();
        return previewOf({ reviewId, reason });
      },
    },
  };
}

const queue = (source, onPreview = noop, opts) => mount(h(ReviewsScreen, { source, onPreview }), opts);

test('loading: the queue is a skeleton that mirrors the rows', async () => {
  const m = await queue({ queue: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="reviews"]'));
  await m.unmount();
});

test('empty: nothing waiting says so, and says what happens next', async () => {
  const { source } = fakeReviews({ rows: [] });
  const m = await queue(source);
  assert.match(m.container.textContent, /No courses are waiting for review/);
  assert.match(m.container.textContent, /They appear here as schools offer them/);
  await m.unmount();
});

test('no permission: a caller who is not a platform operator is told, not shown an error', async () => {
  const { source } = fakeReviews({
    queue: async () => {
      throw new ReviewError(403);
    },
  });
  const m = await queue(source);
  assert.match(m.container.textContent, /platform operations/);
  assert.equal(m.q('[data-review]'), null);
  assert.equal(m.q('[data-part="approve"]'), null);
  await m.unmount();
});

test('error: a failed load says nothing was written and retries', async () => {
  let n = 0;
  const { source } = fakeReviews({
    queue: async () => {
      n += 1;
      if (n === 1) throw new ReviewError(502);
      return [review()];
    },
  });
  const m = await queue(source);
  assert.match(m.container.textContent, /could not be loaded/);
  const retry = m.all('button').find((b) => b.textContent === 'Try again');
  await click(retry);
  await settle();
  assert.ok(m.q('[data-review="rv-1"]'));
  await m.unmount();
});

test('offline: a request that never reached the server says the person is offline', async () => {
  const { source } = fakeReviews({
    queue: async () => {
      throw new ReviewError(0);
    },
  });
  const m = await queue(source);
  assert.match(m.container.textContent, /You are offline/);
  await m.unmount();
});

test('offline: deciding is refused on the screen, and nothing is sent', async () => {
  const { source, calls } = fakeReviews();
  const m = await queue(source);
  await click(m.q('[data-part="approve"]'));
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="confirm"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.approve.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('a row names the course, the school, the revision and who offered it', async () => {
  const { source, calls } = fakeReviews();
  const m = await queue(source);
  assert.deepEqual(calls.queue, ['pending']);
  const text = m.q('[data-review="rv-1"]').textContent;
  assert.match(text, /Algebra Foundations/);
  assert.match(text, /Greenwood Public School/);
  assert.match(text, /12 lessons · revision 3/);
  assert.match(text, /Meera Pillai/);
  await m.unmount();
});

test('reject without a note is refused, and nothing is sent', async () => {
  const { source, calls } = fakeReviews();
  const m = await queue(source);
  await click(m.q('[data-part="reject"]'));
  assert.equal(m.container.querySelector('[data-form="reject"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="reject"]'), 'it is in a dialog');
  await click(m.q('[data-part="confirm"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /A rejection needs a note/);
  assert.equal(calls.reject.length, 0, 'the API was never asked');

  await type(m.q('[data-field="note"]'), '  ');
  await click(m.q('[data-part="confirm"]'));
  assert.equal(calls.reject.length, 0, 'whitespace is not a note');
  await m.unmount();
});

test('reject with a note sends the note, refreshes the queue and says so', async () => {
  let n = 0;
  const { source, calls } = fakeReviews({ queue: async () => (++n === 1 ? [review()] : []) });
  const m = await queue(source);
  await click(m.q('[data-part="reject"]'));
  await type(m.q('[data-field="note"]'), 'Lesson 4 has no captions.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.reject, [['rv-1', 'Lesson 4 has no captions.']]);
  assert.equal(calls.queue.length, 2);
  assert.match(m.q('[data-part="review-message"]').textContent, /Rejected, with your note/);
  await m.unmount();
});

test('approve needs no note, and sends none when there is none', async () => {
  const { source, calls } = fakeReviews();
  const m = await queue(source);
  await click(m.q('[data-part="approve"]'));
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.approve, [['rv-1', undefined]]);
  assert.match(m.q('[data-part="review-message"]').textContent, /Approved/);
  await m.unmount();
});

test('approve with a note sends it', async () => {
  const { source, calls } = fakeReviews();
  const m = await queue(source);
  await click(m.q('[data-part="approve"]'));
  await type(m.q('[data-field="note"]'), 'Lovely course.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.approve, [['rv-1', 'Lovely course.']]);
  await m.unmount();
});

test('409 on a stale review: it says stale, refreshes the queue, and does not claim a decision', async () => {
  const { source, calls } = fakeReviews({
    approve: () => {
      throw new ReviewError(409);
    },
  });
  const m = await queue(source);
  await click(m.q('[data-part="approve"]'));
  await click(m.q('[data-part="confirm"]'));
  await settle();
  const message = m.q('[data-part="review-message"]').textContent;
  assert.match(message, /out of date/);
  assert.doesNotMatch(message, /Approved/);
  assert.equal(calls.approve.length, 1, 'not retried');
  assert.equal(calls.queue.length, 2, 'the queue was read again');
  await m.unmount();
});

test('409 on a rejection is stale too', async () => {
  const { source, calls } = fakeReviews({
    reject: () => {
      throw new ReviewError(409);
    },
  });
  const m = await queue(source);
  await click(m.q('[data-part="reject"]'));
  await type(m.q('[data-field="note"]'), 'Fix the audio.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.match(m.q('[data-part="review-message"]').textContent, /out of date/);
  assert.equal(calls.queue.length, 2);
  await m.unmount();
});

test('any other failure on a decision keeps the form open, with the note', async () => {
  const { source } = fakeReviews({
    reject: () => {
      throw new ReviewError(500);
    },
  });
  const m = await queue(source);
  await click(m.q('[data-part="reject"]'));
  await type(m.q('[data-field="note"]'), 'Fix the audio.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /not recorded/);
  assert.equal(m.q('[data-field="note"]').value, 'Fix the audio.');
  await m.unmount();
});

test('a decided review offers neither a preview nor a decision', async () => {
  const { source } = fakeReviews({ rows: [review({ decision: 'rejected', note: 'Fix it.', decidedAt: '2026-10-28T00:00:00Z', decidedBy: 'Ops' })] });
  const m = await queue(source);
  await click(m.all('[data-tab="rejected"]')[0]);
  await settle();
  // The API refuses a preview of a review no longer waiting (S3-API-53).
  assert.equal(m.q('[data-part="preview"]'), null);
  assert.equal(m.q('[data-part="approve"]'), null);
  assert.equal(m.q('[data-part="reject"]'), null);
  assert.match(m.q('[data-part="review-note"]').textContent, /Fix it\./);
  await m.unmount();
});

// -------------------------------------------------------------- preview

test('preview opens a read-only, time-boxed preview of the review, with the reason the school reads', async () => {
  const seen = [];
  const { source, calls } = fakeReviews();
  const m = await queue(source, (preview, r) => seen.push([preview.id, r.id]));
  await click(m.q('[data-part="preview"]'));
  // The preview form is in a dialog, a portal (S4-PLT-65).
  const dialogText = window.document.querySelector('[data-dialog="review"]').textContent;
  assert.match(dialogText, /read-only, 30-minute preview of this course’s lessons, and nothing else/);
  assert.doesNotMatch(dialogText, /support session/);
  assert.match(dialogText, /audit trail/);
  assert.equal(m.q('[data-field="reason"]').value, 'Network review of Algebra Foundations, revision 3.');
  await click(m.q('[data-part="open-preview"]'));
  await settle();
  // By the review's id, not the school's: no door into the school is asked for.
  assert.deepEqual(calls.preview, [['rv-1', 'Network review of Algebra Foundations, revision 3.', 30]]);
  assert.deepEqual(seen, [['preview-1', 'rv-1']]);
  await m.unmount();
});

test('a preview refused as stale (409) refreshes the queue and says why', async () => {
  const seen = [];
  const { source, calls } = fakeReviews({
    preview: () => {
      throw new ReviewError(409, 'That submission is approved.');
    },
  });
  const m = await queue(source, (s) => seen.push(s));
  await click(m.q('[data-part="preview"]'));
  await click(m.q('[data-part="open-preview"]'));
  await settle();
  assert.equal(seen.length, 0);
  assert.equal(m.q('[data-part="refused"]'), null, 'not shown as a failure to retry');
  assert.match(m.q('[data-part="review-message"]')?.textContent ?? '', /no longer waiting for review/);
  assert.equal(calls.queue.length, 2, 'the queue is read again');
  await m.unmount();
});

test('a preview offline says nothing was sent', async () => {
  const { source } = fakeReviews({
    preview: () => {
      throw new ReviewError(0);
    },
  });
  const m = await queue(source);
  await click(m.q('[data-part="preview"]'));
  await click(m.q('[data-part="open-preview"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /offline/);
  await m.unmount();
});

test('preview without a real reason is refused before a session is opened', async () => {
  const seen = [];
  const { source, calls } = fakeReviews();
  const m = await queue(source, (s) => seen.push(s));
  await click(m.q('[data-part="preview"]'));
  await type(m.q('[data-field="reason"]'), 'look');
  await click(m.q('[data-part="open-preview"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /A reason is a sentence/);
  assert.equal(calls.preview.length, 0);
  assert.equal(seen.length, 0);
  await m.unmount();
});

test('a preview that fails records nothing and does not enter the school', async () => {
  const seen = [];
  const { source } = fakeReviews({
    preview: () => {
      throw new ReviewError(404);
    },
  });
  const m = await queue(source, (s) => seen.push(s));
  await click(m.q('[data-part="preview"]'));
  await click(m.q('[data-part="open-preview"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /Nothing has been recorded/);
  assert.equal(seen.length, 0);
  await m.unmount();
});

test('the queue speaks Hindi', async () => {
  const { source } = fakeReviews();
  const m = await queue(source, noop, { locale: 'hi' });
  assert.match(m.container.textContent, /पाठ्यक्रम समीक्षा/);
  assert.match(m.q('[data-part="approve"]').textContent, /स्वीकृत करें/);
  await m.unmount();
});

test('reviewsStatus covers the five states', () => {
  const base = { t, decision: 'pending', reviews: null, failure: null, roles: [], onRetry: noop };
  assert.equal(reviewsStatus(base).kind, 'loading');
  assert.equal(reviewsStatus({ ...base, reviews: [] }).kind, 'empty');
  assert.equal(reviewsStatus({ ...base, reviews: [review()] }).kind, 'ready');
  assert.equal(reviewsStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(reviewsStatus({ ...base, failure: 403 }).kind, 'noPermission');
});

// ---------------------------------------------------- the school's panel

const net = (over = {}) => ({
  courseId: 'c1',
  listingId: 'l1',
  reviewState: 'not_submitted',
  revision: 2,
  submittedAt: null,
  reviewedAt: null,
  reviewNote: null,
  ...over,
});

function fakeNetwork({ state = net(), status, offer, withdraw } = {}) {
  const calls = { status: 0, offer: 0, withdraw: 0 };
  let current = state;
  return {
    calls,
    source: {
      async status() {
        calls.status += 1;
        if (status) return status(calls.status);
        return current;
      },
      async offer() {
        calls.offer += 1;
        if (offer) return offer();
        current = net({ reviewState: 'pending', submittedAt: '2026-10-28T08:00:00Z' });
        return current;
      },
      async withdraw() {
        calls.withdraw += 1;
        if (withdraw) return withdraw();
        current = net({ reviewState: 'withdrawn' });
        return current;
      },
    },
  };
}

const panel = (source, mayApprove = true, opts) =>
  mount(h(NetworkPanel, { source, courseId: 'c1', mayApprove, t: opts?.locale === 'hi' ? hi : t }), opts);

test('network loading: a skeleton, not a spinner', async () => {
  const m = await panel({ status: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="network"]'));
  await m.unmount();
});

test('network empty: no listing yet says to set a price first, and can check again', async () => {
  const { source, calls } = fakeNetwork({ status: async () => null });
  const m = await panel(source);
  assert.match(m.container.textContent, /Set a price above/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.equal(calls.status, 2);
  await m.unmount();
});

test('network no-permission: a role without Smart LMS is told', async () => {
  const { source } = fakeNetwork({
    status: async () => {
      throw new LmsError(403);
    },
  });
  const m = await panel(source);
  assert.match(m.container.textContent, /Smart LMS/);
  assert.equal(m.q('[data-part="network-offer"]'), null);
  await m.unmount();
});

test('network error: says nothing was written; offline says offline', async () => {
  const { source } = fakeNetwork({
    status: async () => {
      throw new LmsError(500);
    },
  });
  const m = await panel(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await m.unmount();
  const { source: off } = fakeNetwork({
    status: async () => {
      throw new LmsError(0);
    },
  });
  const m2 = await panel(off);
  assert.match(m2.container.textContent, /You are offline/);
  await m2.unmount();
});

test('a course not yet offered can be offered, and then shows it is in review', async () => {
  const { source, calls } = fakeNetwork();
  const m = await panel(source);
  assert.match(m.q('[data-part="network-badge"]').textContent, /Not offered/);
  await click(m.q('[data-part="network-offer"]'));
  await settle();
  assert.equal(calls.offer, 1);
  assert.match(m.q('[data-part="network-badge"]').textContent, /In review/);
  assert.ok(m.q('[data-part="network-withdraw"]'));
  assert.equal(m.q('[data-part="network-offer"]'), null);
  await m.unmount();
});

test('a rejected course shows the reviewer’s note and offers a resubmit', async () => {
  const { source } = fakeNetwork({
    state: net({ reviewState: 'rejected', reviewNote: 'Lesson 4 has no captions.', reviewedAt: '2026-10-28T10:00:00Z' }),
  });
  const m = await panel(source);
  assert.match(m.q('[data-part="review-note"]').textContent, /Lesson 4 has no captions\./);
  assert.match(m.q('[data-part="review-note"]').textContent, /Reviewer’s note/);
  assert.match(m.q('[data-part="network-resubmit"]').textContent, /Resubmit for review/);
  await m.unmount();
});

test('a changed course says it came off the network and offers a resubmit', async () => {
  const { source } = fakeNetwork({ state: net({ reviewState: 'changed' }) });
  const m = await panel(source);
  assert.match(m.container.textContent, /came off the network/);
  assert.ok(m.q('[data-part="network-resubmit"]'));
  await m.unmount();
});

test('an approved course can be withdrawn', async () => {
  const { source, calls } = fakeNetwork({ state: net({ reviewState: 'approved', reviewedAt: '2026-10-28T10:00:00Z' }) });
  const m = await panel(source);
  assert.match(m.q('[data-part="network-badge"]').textContent, /Listed/);
  await click(m.q('[data-part="network-withdraw"]'));
  await settle();
  assert.equal(calls.withdraw, 1);
  assert.match(m.q('[data-part="network-badge"]').textContent, /Withdrawn/);
  assert.ok(m.q('[data-part="network-offer"]'), 'a withdrawn course can be offered again');
  await m.unmount();
});

test('a reader sees the state but cannot offer or withdraw', async () => {
  const { source, calls } = fakeNetwork();
  const m = await panel(source, false);
  assert.match(m.q('[data-part="network-needs-approver"]').textContent, /approver level/);
  const button = m.q('[data-part="network-offer"]');
  assert.equal(button.disabled, true);
  await click(button);
  assert.equal(calls.offer, 0);
  await m.unmount();
});

test('409 on an offer: the state is read again rather than guessed', async () => {
  const { source, calls } = fakeNetwork({
    offer: () => {
      throw new LmsWriteError(409, '');
    },
  });
  const m = await panel(source);
  await click(m.q('[data-part="network-offer"]'));
  await settle();
  assert.equal(calls.status, 2, 'the state was refreshed');
  assert.match(m.q('[data-part="network-refused"]').textContent, /just changed/);
  await m.unmount();
});

test('422 on an offer shows the API’s own sentence, such as the missing payout account', async () => {
  const { source } = fakeNetwork({
    offer: () => {
      throw new LmsWriteError(422, 'The payout account is not active yet.');
    },
  });
  const m = await panel(source);
  await click(m.q('[data-part="network-offer"]'));
  await settle();
  assert.match(m.q('[data-part="network-refused"]').textContent, /payout account is not active/);
  await m.unmount();
});

test('an offer that never reached the server says nothing was sent', async () => {
  const { source } = fakeNetwork({
    offer: () => {
      throw new LmsError(0);
    },
  });
  const m = await panel(source);
  await click(m.q('[data-part="network-offer"]'));
  await settle();
  assert.match(m.q('[data-part="network-refused"]').textContent, /Nothing was sent/);
  await m.unmount();
});

test('the panel speaks Hindi', async () => {
  const { source } = fakeNetwork();
  const m = await panel(source, true, { locale: 'hi' });
  assert.match(m.container.textContent, /नेटवर्क सूची/);
  await m.unmount();
});

test('what the panel offers follows the state, and only the state', () => {
  assert.equal(networkAction('not_submitted'), 'offer');
  assert.equal(networkAction('withdrawn'), 'offer');
  assert.equal(networkAction('rejected'), 'resubmit');
  assert.equal(networkAction('changed'), 'resubmit');
  assert.equal(networkAction('pending'), 'withdraw');
  assert.equal(networkAction('approved'), 'withdraw');
});

test('networkStatus covers the five states', () => {
  const base = { t, status: undefined, failure: null, roles: [], onRetry: noop };
  assert.equal(networkStatus(base).kind, 'loading');
  assert.equal(networkStatus({ ...base, status: null }).kind, 'empty');
  assert.equal(networkStatus({ ...base, status: net() }).kind, 'ready');
  assert.equal(networkStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(networkStatus({ ...base, failure: 403 }).kind, 'noPermission');
});

// ------------------------------------------- the preview's player (S3-API-53)

const { PlayerScreen, playerStatus } = await import('../dist-test/lms/PlayerScreen.js');
const { apiPreviewPlayerSource, previewCourse } = await import('../dist-test/platform/preview.source.js');

window.HTMLMediaElement.prototype.play = () => Promise.resolve();
window.HTMLMediaElement.prototype.pause = () => undefined;

function fakeClient(answer) {
  const asked = [];
  const handler = (method) => async (path, init) => {
    asked.push([method, path, init?.params?.path]);
    return answer(method, path, init);
  };
  return { asked, client: { GET: handler('GET'), POST: handler('POST') } };
}

const ok = (data) => ({ response: new Response(null, { status: 200 }), data });
const status = (code) => ({ response: new Response(null, { status: code }), error: { message: 'no' } });

const grantFor = (contentItemId) => ({
  contentItemId,
  url: `/v1/learning/media/grant-${contentItemId}`,
  expiresAt: '2026-10-28T10:10:00.000Z',
  expiresInSeconds: 600,
  contentType: 'video/mp4',
  provider: 'file',
  durationSeconds: 600,
});

test('the preview becomes the player’s course: its lessons in order, nothing of the school', () => {
  const course = previewCourse(previewOf());
  assert.equal(course.title, 'Algebra Foundations');
  assert.equal(course.itemCount, 2);
  assert.deepEqual(
    course.items.map((i) => [i.contentItemId, i.position, i.title, i.kind, i.isRequired, i.lockedUntilPreviousComplete]),
    [
      ['lesson-1', 1, 'Linear equations', 'video', true, false],
      ['lesson-2', 2, 'Formula sheet', 'notes', false, true],
    ],
  );
});

test('the preview source asks the review’s preview, and only it', async () => {
  const { client, asked } = fakeClient((method, path) => {
    if (path === '/v1/platform/network/reviews/{id}/preview') return ok(previewOf());
    if (path === '/v1/platform/network/reviews/{id}/preview/lessons/{lessonId}/playback') return ok(grantFor('lesson-1'));
    throw new Error(`unexpected ${method} ${path}`);
  });
  const source = apiPreviewPlayerSource(client, 'rv-1');
  assert.equal((await source.course('ignored')).title, 'Algebra Foundations');
  assert.equal((await source.playback('lesson-1')).url, '/v1/learning/media/grant-lesson-1');
  assert.deepEqual(await source.learners('rv-1'), []);
  assert.deepEqual((await source.transcript('lesson-1')).cues, []);
  await assert.rejects(source.sync([]), (e) => e.status === 403);
  assert.deepEqual(asked, [
    ['GET', '/v1/platform/network/reviews/{id}/preview', { id: 'rv-1' }],
    ['GET', '/v1/platform/network/reviews/{id}/preview/lessons/{lessonId}/playback', { id: 'rv-1', lessonId: 'lesson-1' }],
  ]);

  const ended = apiPreviewPlayerSource(fakeClient(() => status(410)).client, 'rv-1');
  await assert.rejects(ended.course('rv-1'), (e) => e.status === 410);
  await assert.rejects(ended.playback('lesson-1'), (e) => e.status === 410);
  const offline = apiPreviewPlayerSource(fakeClient(() => Promise.reject(new TypeError('Failed to fetch'))).client, 'rv-1');
  await assert.rejects(offline.course('rv-1'), (e) => e.status === 0);
});

const explain = (code) =>
  code === 410 ? t.reviews.previewEnded : code === 409 ? t.reviews.previewClosed : undefined;

const previewPlayer = (source, opts) =>
  mount(
    h(PlayerScreen, {
      source,
      courseId: 'rv-1',
      lead: (opts?.locale === 'hi' ? hi : t).reviews.previewPlayerLead,
      backLabel: t.reviews.previewBack,
      module: t.reviews.module,
      explain,
      resolveUrl: (p) => `http://api${p}`,
      onBack: noop,
    }),
    opts,
  );

test('the reviewer’s player: the preview’s lessons, read-only, and no learner to record for', async () => {
  const { client } = fakeClient((method, path) =>
    path.endsWith('/playback') ? ok(grantFor('lesson-1')) : ok(previewOf()),
  );
  const m = await previewPlayer(apiPreviewPlayerSource(client, 'rv-1'));
  assert.match(m.q('[data-part="player-lead"]').textContent, /read-only preview of this course for the network review/);
  assert.match(m.container.textContent, /Back to the review queue/);
  assert.deepEqual(
    m.all('[data-chapter]').map((b) => b.getAttribute('data-chapter')),
    ['lesson-1', 'lesson-2'],
  );
  // Nobody to record progress for: the only choice is the preview itself.
  const learner = m.q('#player-learner');
  assert.equal(learner.dataset.value, '', 'nobody is chosen');
  assert.match(learner.textContent, /preview/i, 'and the preview is what it says');
  assert.deepEqual((await optionsOf(window, act, learner)).length, 1, 'with no one else on offer');
  assert.ok(m.container.innerHTML.includes('http://api/v1/learning/media/grant-lesson-1'), 'the grant is what plays');
  await m.unmount();
});

test('the reviewer’s player: an ended preview says so; a closed review says so; a refusal is no-permission', async () => {
  for (const [code, words] of [
    [410, /This preview has ended/],
    [409, /no longer waiting for review/],
  ]) {
    const m = await previewPlayer(apiPreviewPlayerSource(fakeClient(() => status(code)).client, 'rv-1'));
    assert.match(m.container.textContent, words);
    await m.unmount();
  }
  const refused = await previewPlayer(apiPreviewPlayerSource(fakeClient(() => status(403)).client, 'rv-1'));
  assert.match(refused.container.textContent, /platform operations/);
  await refused.unmount();
});

test('the reviewer’s player speaks Hindi', async () => {
  const { client } = fakeClient((method, path) =>
    path.endsWith('/playback') ? ok(grantFor('lesson-1')) : ok(previewOf()),
  );
  const m = await previewPlayer(apiPreviewPlayerSource(client, 'rv-1'), { locale: 'hi' });
  assert.match(m.q('[data-part="player-lead"]').textContent, /केवल-पढ़ने वाला पूर्वावलोकन/);
  await m.unmount();
});

test('the preview’s player covers the five states, with the preview’s own words', () => {
  const base = { t, course: null, failure: null, offline: false, roles: [], onRetry: noop, explain, module: t.reviews.module };
  assert.equal(playerStatus(base).kind, 'loading');
  assert.equal(playerStatus({ ...base, course: previewCourse(previewOf()) }).kind, 'ready');
  assert.equal(playerStatus({ ...base, course: previewCourse(previewOf({ lessons: [] })) }).kind, 'empty');
  assert.equal(playerStatus({ ...base, failure: 410 }).what, t.reviews.previewEnded);
  assert.equal(playerStatus({ ...base, failure: 409 }).what, t.reviews.previewClosed);
  assert.equal(playerStatus({ ...base, failure: 0, offline: true }).what, t.player.offline);
  assert.equal(playerStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(playerStatus({ ...base, failure: 403 }).module, t.reviews.module);
});

test('the preview’s words are in Hindi too', () => {
  for (const key of ['previewClosed', 'previewPlayerLead', 'previewBack', 'previewEnded']) {
    assert.ok(hi.reviews[key] && hi.reviews[key] !== t.reviews[key], key);
  }
  assert.match(hi.reviews.previewLead(30), /केवल-पढ़ने वाला/);
});
