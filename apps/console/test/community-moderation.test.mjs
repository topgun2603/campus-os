import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Reviews and reported doubts, moderated by the platform (S4-WEB-23).
 *
 * Against a fake source that records what it was asked. What matters: every
 * filter, sort and page asks the server again rather than narrowing the page
 * the screen holds; a hide or a dismissal needs a reason before anything is
 * sent; a row decided elsewhere (404, 409) is shown as stale and not retried;
 * and the five screen states hold.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: "http://localhost/platform/community",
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
const { CommunityScreen } = await import('../dist-test/platform/CommunityScreen.js');
const { CommunityError } = await import('../dist-test/platform/community.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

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
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const doc = (sel) => window.document.querySelector(sel);

function report(over = {}) {
  return {
    id: 'rp1',
    doubtId: 'd1',
    commentId: null,
    courseTitle: 'Quadratics made easy',
    sellerName: 'Meera Iyer',
    text: 'Send me your number and I will give you the answers',
    reason: 'unsafe_for_children',
    details: 'Asks for a phone number',
    status: 'open',
    createdAt: '2026-10-28T10:00:00.000Z',
    ...over,
  };
}

function review(over = {}) {
  return {
    id: 'rv1',
    entryId: 'e1',
    courseTitle: 'Quadratics made easy',
    sellerName: 'Meera Iyer',
    reviewerName: 'Arun',
    stars: 1,
    body: 'Rubbish, buy my notes instead',
    status: 'visible',
    reply: null,
    hiddenReason: null,
    hiddenByLabel: null,
    createdAt: '2026-10-27T10:00:00.000Z',
    editedAt: null,
    ...over,
  };
}

const pageOf = (items, query, extra = {}) => ({ items, total: items.length, page: query.page, pageSize: query.pageSize, ...extra });

function fakeSource({ reports = [report()], reviews = [review()], fail = null, decideFail = null } = {}) {
  const calls = [];
  const decide = (name) => async (...args) => {
    calls.push([name, ...args]);
    if (decideFail !== null) throw new CommunityError(decideFail);
    return review({ status: name === 'showReview' ? 'visible' : 'hidden' });
  };
  return {
    calls,
    reports: async (query) => {
      calls.push(['reports', query]);
      if (fail !== null) throw new CommunityError(fail);
      return pageOf(query.pageSize === 1 ? [] : reports, query, { total: reports.length });
    },
    reviews: async (query) => {
      calls.push(['reviews', query]);
      if (fail !== null) throw new CommunityError(fail);
      return pageOf(query.pageSize === 1 ? [] : reviews, query, {
        total: reviews.length,
        facets: { stars: [3, 0, 1, 2, 9], replied: 4, unreplied: 11 },
      });
    },
    hideReview: decide('hideReview'),
    showReview: decide('showReview'),
    dismissReport: decide('dismissReport'),
    hideReported: decide('hideReported'),
  };
}

/** The list reads, without the four headline counts (pageSize 1). */
const listReads = (source, kind) => source.calls.filter((c) => c[0] === kind && c[1].pageSize !== 1).map((c) => c[1]);

test('reported doubts: the open reports, with what was said, why, and the numbers', async () => {
  const source = fakeSource();
  const ui = await mount(h(CommunityScreen, { source }));
  assert.match(ui.container.textContent, /Send me your number/);
  assert.match(ui.container.textContent, /Unsafe for children/);
  assert.match(ui.container.textContent, /Asks for a phone number/);
  assert.match(ui.container.textContent, /Quadratics made easy · Meera Iyer/);
  assert.equal(ui.all('[data-part="stat-card"]').length, 4);
  assert.deepEqual(listReads(source, 'reports').at(-1), { page: 1, pageSize: 20, q: '', status: 'open' });
  await ui.unmount();
});

test('a report status and a search ask the server again', async () => {
  const source = fakeSource();
  const ui = await mount(h(CommunityScreen, { source }));
  await click(ui.q('[data-chip="report-dismissed"]'));
  await settle();
  assert.equal(listReads(source, 'reports').at(-1).status, 'dismissed');
  await type(ui.q('[data-field="search"]'), 'number');
  await act(async () => new Promise((r) => setTimeout(r, 380)));
  assert.equal(listReads(source, 'reports').at(-1).q, 'number');
  await ui.unmount();
});

test('dismissing needs a reason before anything is sent, then sends it', async () => {
  const source = fakeSource();
  const ui = await mount(h(CommunityScreen, { source }));
  await click(ui.q('[data-part="dismiss"]'));
  await click(doc('[data-part="confirm"]'));
  assert.match(doc('[data-part="refused"]').textContent, /at least 3/);
  assert.equal(source.calls.filter((c) => c[0] === 'dismissReport').length, 0);
  await type(doc('[data-field="reason"]'), 'Not against the rules');
  await click(doc('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'dismissReport'), ['dismissReport', 'rp1', 'Not against the rules']);
  assert.match(ui.q('[data-part="community-message"]').textContent, /Report dismissed/);
  await ui.unmount();
});

test('a reported reply is hidden as a reply: the report goes up whole, with its comment', async () => {
  const source = fakeSource({ reports: [report({ commentId: 'c9' })] });
  const ui = await mount(h(CommunityScreen, { source }));
  assert.match(ui.q('[data-part="hide"]').textContent, /Hide reply/);
  await click(ui.q('[data-part="hide"]'));
  assert.match(doc('[data-dialog="hideReply"]').textContent, /Only this reply leaves the thread/);
  await type(doc('[data-field="reason"]'), 'Shares a phone number');
  await click(doc('[data-part="confirm"]'));
  await settle();
  const sent = source.calls.find((c) => c[0] === 'hideReported');
  assert.equal(sent[1].commentId, 'c9');
  assert.equal(sent[2], 'Shares a phone number');
  await ui.unmount();
});

test('a report decided by someone else (409) is shown as stale, not retried', async () => {
  const source = fakeSource({ decideFail: 409 });
  const ui = await mount(h(CommunityScreen, { source }));
  await click(ui.q('[data-part="hide"]'));
  await type(doc('[data-field="reason"]'), 'Unsafe');
  await click(doc('[data-part="confirm"]'));
  await settle();
  assert.equal(source.calls.filter((c) => c[0] === 'hideReported').length, 1);
  assert.match(ui.q('[data-part="community-message"]').textContent, /Someone else decided/);
  await ui.unmount();
});

test('reviews: stars, reply and status filter, sort and page by asking the server', async () => {
  const source = fakeSource({ reviews: Array.from({ length: 3 }, (_, i) => review({ id: `rv${i}` })) });
  const ui = await mount(h(CommunityScreen, { source }));
  await click(ui.q('[data-section="reviews"]'));
  await settle();
  assert.match(ui.container.textContent, /Rubbish, buy my notes/);
  assert.match(ui.q('[data-chip="stars-5"]').textContent, /9/, 'the server facet, not a count of the page');
  assert.deepEqual(listReads(source, 'reviews').at(-1), { page: 1, pageSize: 20, q: '', status: 'all', stars: [], sort: 'newest' });

  await click(ui.q('[data-chip="stars-1"]'));
  await click(ui.q('[data-chip="stars-2"]'));
  await click(ui.q('[data-chip="replied-no"]'));
  await click(ui.q('[data-chip="review-visible"]'));
  await settle();
  const asked = listReads(source, 'reviews').at(-1);
  assert.deepEqual(asked.stars, [1, 2]);
  assert.equal(asked.replied, false);
  assert.equal(asked.status, 'visible');

  const starsHeader = [...ui.all('th button')].find((b) => /Stars/.test(b.textContent));
  await click(starsHeader);
  await settle();
  assert.equal(listReads(source, 'reviews').at(-1).sort, 'lowest');
  await click(starsHeader);
  await settle();
  assert.equal(listReads(source, 'reviews').at(-1).sort, 'highest');
  await ui.unmount();
});

test('hiding a review needs a reason; a hidden one is shown again with one press', async () => {
  const source = fakeSource({ reviews: [review(), review({ id: 'rv2', status: 'hidden', hiddenReason: 'Advertising', hiddenByLabel: 'Ops' })] });
  const ui = await mount(h(CommunityScreen, { source }));
  await click(ui.q('[data-section="reviews"]'));
  await settle();
  assert.match(ui.q('[data-part="hidden-reason"]').textContent, /Hidden by Ops: Advertising/);
  await click(ui.q('[data-part="hide"]'));
  await click(doc('[data-part="confirm"]'));
  assert.equal(source.calls.filter((c) => c[0] === 'hideReview').length, 0);
  await type(doc('[data-field="reason"]'), 'Advertising another seller');
  await click(doc('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'hideReview'), ['hideReview', 'rv1', 'Advertising another seller']);
  await click(ui.q('[data-part="show"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'showReview'), ['showReview', 'rv2']);
  assert.match(ui.q('[data-part="community-message"]').textContent, /shows again/);
  await ui.unmount();
});

test('the five states: empty, filtered to nothing, error, offline and no permission', async () => {
  const empty = await mount(h(CommunityScreen, { source: fakeSource({ reports: [] }) }));
  assert.match(empty.container.textContent, /No open reports/);
  await empty.unmount();
  const refused = await mount(h(CommunityScreen, { source: fakeSource({ fail: 403 }) }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.equal(refused.q('[data-field="search"]'), null);
  await refused.unmount();
  const broken = await mount(h(CommunityScreen, { source: fakeSource({ fail: 500 }) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(CommunityScreen, { source: fakeSource({ fail: 0 }) }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const none = await mount(h(CommunityScreen, { source: fakeSource({ reviews: [] }) }));
  await click(none.q('[data-section="reviews"]'));
  await settle();
  assert.match(none.container.textContent, /No reviews yet/);
  await click(none.q('[data-chip="stars-3"]'));
  await settle();
  assert.match(none.container.textContent, /Nothing matches these filters/);
  await none.unmount();
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(CommunityScreen, { source: fakeSource() }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.community.title));
  await ui.unmount();
});
