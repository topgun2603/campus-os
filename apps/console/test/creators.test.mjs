import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Creators and their KYC in the platform console (S4-WEB-14, on S4-PAY-01 and
 * S4-API-14).
 *
 * Against fake sources that record what they were asked. What matters: the
 * list's five states and its per-state counts; a profile that shows the PAN and
 * bank only as the API masked them; a reason required before asking for
 * information, rejecting or suspending, refused before anything is sent;
 * approve held back until Route has activated the account; the revision sent
 * with the decision and a 409 reloaded rather than retried; and the review
 * queue's seller-kind filter with a creator's KYC state beside their course.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/creators',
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
const { CreatorsScreen, CreatorProfileScreen } = await import('../dist-test/platform/CreatorsScreen.js');
const { CreatorKycError, movesFrom, kycByCreator, mayConnect, routeNotConfigured, apiCreatorKycSource } = await import('../dist-test/platform/creators.source.js');
const { ReviewsScreen } = await import('../dist-test/platform/ReviewsScreen.js');
const { ReviewError } = await import('../dist-test/platform/reviews.source.js');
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
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const entry = (over = {}) => ({
  id: 'kyc-1',
  creatorTenantId: 'tenant-meera',
  displayName: 'Meera Teaches Maths',
  legalName: 'Meera Krishnan',
  stateCode: '29',
  state: 'submitted',
  revision: 2,
  panMasked: 'XXXXXX234F',
  bankIfsc: 'HDFC0001234',
  bankAccountLast4: '6789',
  routeAccountId: 'acc_Hn3lK8fZ2q1aBc',
  routeStatus: 'activated',
  routeError: null,
  reason: null,
  submittedAt: '2026-10-27T09:30:00.000Z',
  stateChangedAt: '2026-10-27T09:30:00.000Z',
  ...over,
});

const DETAILS = {
  revision: 2,
  legalName: 'Meera Krishnan',
  pan: 'ABCPK1234F',
  accountNumber: '50100123456789',
  ifsc: 'HDFC0001234',
  email: 'meera@example.com',
  address: { street: '12 MG Road', city: 'Bengaluru', postalCode: '560001' },
};

function fakeKyc({ lists = { submitted: [entry()] }, queue, read, decide, reveal, connect } = {}) {
  const calls = { queue: [], read: [], decide: [], reveal: [], connect: [] };
  return {
    calls,
    source: {
      async queue(state) {
        calls.queue.push(state);
        if (queue) return queue(state, calls.queue.length);
        return lists[state] ?? [];
      },
      async read(id) {
        calls.read.push(id);
        if (read) return read(calls.read.length);
        return entry({ id });
      },
      async decide(id, body) {
        calls.decide.push([id, body]);
        if (decide) return decide(body);
        const to = { approve: 'active', ask_for_info: 'needs_info', reject: 'rejected', suspend: 'suspended' }[body.decision];
        return entry({ id, state: to, reason: body.reason ?? null });
      },
      async reveal(id) {
        calls.reveal.push(id);
        if (reveal) return reveal();
        return DETAILS;
      },
      async connect(id) {
        calls.connect.push(id);
        if (connect) return connect();
        return entry({ id, routeAccountId: 'acc_new', routeStatus: 'under_review', routeError: null });
      },
    },
  };
}

const list = (source, onOpen = noop, opts) => mount(h(CreatorsScreen, { source, onOpen }), opts);
const profile = (source, extra = {}, opts) =>
  mount(h(CreatorProfileScreen, { source, id: 'kyc-1', onBack: noop, ...extra }), opts);

// ------------------------------------------------------------------ the list

test('loading: the list is a skeleton that mirrors the rows', async () => {
  const m = await list({ queue: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="creators"]'));
  await m.unmount();
});

test('empty: no creator waiting says so, and says where they come from', async () => {
  const { source } = fakeKyc({ lists: {} });
  const m = await list(source);
  assert.match(m.container.textContent, /No creators are waiting for a KYC decision/);
  assert.match(m.container.textContent, /submit their PAN and bank account in the studio/);
  await m.unmount();
});

test('no permission: a caller without creator_kyc is told, not shown an error or the tabs', async () => {
  const { source } = fakeKyc({
    queue: async () => {
      throw new CreatorKycError(403);
    },
  });
  const m = await list(source);
  assert.match(m.container.textContent, /creator KYC/);
  assert.equal(m.q('[data-creator]'), null);
  assert.equal(m.q('[role="tablist"]'), null);
  await m.unmount();
});

test('error: a failed load says nothing was written and retries', async () => {
  let first = true;
  const { source } = fakeKyc({
    queue: async (state) => {
      if (first) {
        first = false;
        throw new CreatorKycError(502);
      }
      return state === 'submitted' ? [entry()] : [];
    },
  });
  const m = await list(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(m.q('[data-creator="kyc-1"]'));
  await m.unmount();
});

test('offline: a list that never reached the server says the person is offline', async () => {
  const { source } = fakeKyc({
    queue: async () => {
      throw new CreatorKycError(0);
    },
  });
  const m = await list(source);
  assert.match(m.container.textContent, /You are offline/);
  await m.unmount();
});

test('every state is read once, the tabs carry counts, and switching tab asks nothing more', async () => {
  const { source, calls } = fakeKyc({
    lists: { submitted: [entry()], active: [entry({ id: 'kyc-2', state: 'active' }), entry({ id: 'kyc-3', state: 'active' })] },
  });
  const m = await list(source);
  assert.deepEqual([...calls.queue].sort(), ['active', 'draft', 'needs_info', 'rejected', 'submitted', 'suspended']);
  assert.equal(m.q('[data-tab="submitted"] [data-part="count"]').textContent, '1');
  assert.equal(m.q('[data-tab="active"] [data-part="count"]').textContent, '2');
  await click(m.q('[data-tab="active"]'));
  assert.equal(m.all('[data-creator]').length, 2);
  assert.equal(calls.queue.length, 6, 'no second round of reads');
  await m.unmount();
});

test('a row shows the creator, the masked PAN and bank, and Route - and opens the profile', async () => {
  const opened = [];
  const { source } = fakeKyc();
  const m = await list(source, (c) => opened.push(c.id));
  const row = m.q('[data-creator="kyc-1"]');
  assert.match(row.textContent, /Meera Teaches Maths/);
  assert.match(row.textContent, /Meera Krishnan/);
  assert.match(row.textContent, /XXXXXX234F/);
  assert.match(row.textContent, /•••• 6789/);
  assert.match(row.textContent, /activated/);
  assert.match(row.textContent, /Waiting/);
  await click(row.querySelector('[data-part="open"]'));
  assert.deepEqual(opened, ['kyc-1']);
  await m.unmount();
});

// --------------------------------------------------------------- one profile

test('profile: loading is a skeleton of the page to come', async () => {
  const m = await profile({ read: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="creator-profile"]'));
  await m.unmount();
});

test('profile: a 404 is an empty state that goes back to the list', async () => {
  const { source } = fakeKyc({
    read: async () => {
      throw new CreatorKycError(404);
    },
  });
  const m = await profile(source);
  assert.match(m.container.textContent, /No such creator/);
  assert.equal(m.q('[data-part="actions"]'), null);
  await m.unmount();
});

test('profile: 403 is no permission, and offline says so', async () => {
  const denied = fakeKyc({
    read: async () => {
      throw new CreatorKycError(403);
    },
  });
  const m = await profile(denied.source);
  assert.match(m.container.textContent, /creator KYC/);
  assert.equal(m.q('[data-part="actions"]'), null);
  await m.unmount();
  const off = fakeKyc({
    read: async () => {
      throw new CreatorKycError(0);
    },
  });
  const n = await profile(off.source);
  assert.match(n.container.textContent, /You are offline, so this creator could not be loaded/);
  await n.unmount();
});

test('profile: facts as the API masked them, Route’s state and its last refusal - never more', async () => {
  const { source } = fakeKyc({ read: async () => entry({ routeError: 'The IFSC does not match the bank.' }) });
  const m = await profile(source);
  const facts = m.q('[data-part="kyc-facts"]').textContent;
  assert.match(facts, /XXXXXX234F/);
  assert.match(facts, /•••• 6789/);
  assert.match(facts, /HDFC0001234/);
  assert.match(facts, /Meera Krishnan/);
  assert.match(m.q('[data-part="route"]').textContent, /acc_Hn3lK8fZ2q1aBc/);
  assert.match(m.q('[data-part="route-error"]').textContent, /IFSC does not match/);
  // Nothing on the page looks like an unmasked PAN or a long account number.
  const text = m.container.textContent;
  assert.ok(!/[A-Z]{5}[0-9]{4}[A-Z]/.test(text), 'an unmasked PAN was rendered');
  assert.ok(!/[0-9]{9,}/.test(text), 'a full account number was rendered');
  await m.unmount();
});

test('profile: only the moves the state machine allows are offered', async () => {
  assert.deepEqual(movesFrom('submitted'), ['approve', 'ask_for_info', 'reject', 'suspend']);
  assert.deepEqual(movesFrom('active'), ['ask_for_info', 'suspend']);
  assert.deepEqual(movesFrom('suspended'), ['approve']);
  assert.deepEqual(movesFrom('rejected'), []);
  const { source } = fakeKyc({ read: async () => entry({ state: 'rejected', reason: 'PAN name does not match.' }) });
  const m = await profile(source);
  assert.equal(m.q('[data-part^="decide-"]'), null);
  assert.match(m.q('[data-part="no-actions"]').textContent, /rejected/);
  assert.match(m.q('[data-part="kyc-reason"]').textContent, /PAN name does not match/);
  await m.unmount();
});

for (const kind of ['ask_for_info', 'reject', 'suspend']) {
  test(`${kind} without a reason is refused on the screen, and nothing is sent`, async () => {
    const { source, calls } = fakeKyc();
    const m = await profile(source);
    await click(m.q(`[data-part="decide-${kind}"]`));
    await click(m.q('[data-part="confirm"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /needs a reason/);
    await type(m.q('[data-field="reason"]'), '  ok  ');
    await click(m.q('[data-part="confirm"]'));
    assert.equal(calls.decide.length, 0, 'a word is not a reason');
    await m.unmount();
  });
}

test('reject with a reason sends it with the revision read, and shows the new state', async () => {
  const { source, calls } = fakeKyc();
  const m = await profile(source);
  await click(m.q('[data-part="decide-reject"]'));
  assert.equal(m.container.querySelector('[data-form="reject"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="reject"]'), 'it is in a dialog');
  await type(m.q('[data-field="reason"]'), 'The PAN is not in the name on the bank account.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.decide, [
    ['kyc-1', { decision: 'reject', revision: 2, reason: 'The PAN is not in the name on the bank account.' }],
  ]);
  assert.match(m.q('[data-part="creator-message"]').textContent, /Rejected, with your reason/);
  assert.match(m.q('[data-part="hero"] [data-part="state"]').textContent, /Rejected/);
  await m.unmount();
});

test('suspend sends no revision; approve sends no reason', async () => {
  const { source, calls } = fakeKyc();
  const m = await profile(source);
  await click(m.q('[data-part="decide-suspend"]'));
  await type(m.q('[data-field="reason"]'), 'Learners reported copied course material.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.decide[0], ['kyc-1', { decision: 'suspend', reason: 'Learners reported copied course material.' }]);
  await m.unmount();

  const second = fakeKyc();
  const n = await profile(second.source);
  await click(n.q('[data-part="decide-approve"]'));
  await click(n.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(second.calls.decide[0], ['kyc-1', { decision: 'approve', revision: 2 }]);
  assert.match(n.q('[data-part="creator-message"]').textContent, /on sale/);
  assert.match(n.q('[data-part="on-sale"]').textContent, /On sale/);
  await n.unmount();
});

test('approve is held back until Route has activated the account, and says why', async () => {
  const { source } = fakeKyc({ read: async () => entry({ routeStatus: 'under_review' }) });
  const m = await profile(source);
  assert.equal(m.q('[data-part="decide-approve"]').disabled, true);
  assert.match(m.q('[data-part="approve-blocked"]').textContent, /Route has not activated/);
  assert.equal(m.q('[data-part="decide-ask_for_info"]').disabled, false);
  await m.unmount();
});

test('409: a stale revision reloads the profile and says so, not retried', async () => {
  const { source, calls } = fakeKyc({
    decide: async () => {
      throw new CreatorKycError(409);
    },
  });
  const m = await profile(source);
  await click(m.q('[data-part="decide-approve"]'));
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.match(m.q('[data-part="creator-message"]').textContent, /changed since you opened it/);
  assert.equal(calls.decide.length, 1, 'not retried');
  assert.equal(calls.read.length, 2, 'reloaded');
  await m.unmount();
});

test('422 shows the API’s own sentence and keeps the form', async () => {
  const { source } = fakeKyc({
    decide: async () => {
      throw new CreatorKycError(422, 'Route has not activated this creator’s linked account yet.');
    },
  });
  const m = await profile(source);
  await click(m.q('[data-part="decide-approve"]'));
  await click(m.q('[data-part="confirm"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Route has not activated/);
  assert.ok(m.q('[data-form="approve"]'));
  await m.unmount();
});

test('offline: deciding is refused on the screen, and nothing is sent', async () => {
  const { source, calls } = fakeKyc();
  const m = await profile(source);
  await click(m.q('[data-part="decide-approve"]'));
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="confirm"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.decide.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

const course = (over = {}) => ({
  id: 'rv-9',
  sellerTenantId: 'tenant-meera',
  sellerName: 'Meera Teaches Maths',
  sellerKind: 'creator',
  courseId: 'course-ratio',
  courseTitle: 'Ratios Made Simple',
  lessonCount: 8,
  revision: 1,
  submittedAt: '2026-10-26T09:30:00.000Z',
  submittedBy: 'Meera Krishnan',
  decision: 'pending',
  note: null,
  decidedAt: null,
  decidedBy: null,
  ...over,
});

test('profile: the creator’s own courses from the review queue, and only theirs', async () => {
  const asked = [];
  const reviews = {
    async queue(decision, sellerKind) {
      asked.push([decision, sellerKind]);
      return decision === 'pending'
        ? [course(), course({ id: 'rv-x', sellerTenantId: 'tenant-other', courseTitle: 'Someone Else' })]
        : [];
    },
  };
  const { source } = fakeKyc();
  const m = await profile(source, { reviews });
  assert.deepEqual(asked.map(([, k]) => k), ['creator', 'creator', 'creator']);
  assert.ok(m.q('[data-course="rv-9"]'));
  assert.equal(m.q('[data-course="rv-x"]'), null);
  await m.unmount();
});

test('profile: without the course review cell the courses section says why it is empty', async () => {
  const reviews = {
    async queue() {
      throw new ReviewError(403);
    },
  };
  const { source } = fakeKyc();
  const m = await profile(source, { reviews });
  assert.match(m.q('[data-part="courses-hidden"]').textContent, /Course review is not one of your cells/);
  assert.ok(m.q('[data-part="actions"]'), 'the KYC still works');
  await m.unmount();
});

// ------------------------------------------------- the course review queue

function fakeReviews(rows) {
  const asked = [];
  return {
    asked,
    source: {
      async queue(decision, sellerKind) {
        asked.push([decision, sellerKind]);
        return sellerKind === 'school' ? rows.filter((r) => r.sellerKind === 'school') : rows;
      },
      approve: async () => rows[0],
      reject: async () => rows[0],
      preview: async () => ({}),
    },
  };
}

test('review queue: the seller-kind filter asks the API for schools or creators', async () => {
  const { source, asked } = fakeReviews([course()]);
  const m = await mount(h(ReviewsScreen, { source, onPreview: noop }));
  assert.deepEqual(asked, [['pending', undefined]]);
  await click(m.q('[data-seller="creator"]'));
  await settle();
  await click(m.q('[data-seller="school"]'));
  await settle();
  assert.deepEqual(asked.slice(1), [
    ['pending', 'creator'],
    ['pending', 'school'],
  ]);
  await m.unmount();
});

test('review queue: a creator’s course carries the seller kind and their KYC state, linked to the profile', async () => {
  const { source } = fakeReviews([course(), course({ id: 'rv-s', sellerKind: 'school', sellerTenantId: 'tenant-gw' })]);
  const kyc = fakeKyc({ lists: { needs_info: [entry({ state: 'needs_info' })] } });
  const opened = [];
  const m = await mount(
    h(ReviewsScreen, { source, onPreview: noop, kyc: kyc.source, onCreator: (e) => opened.push(e.id) }),
  );
  await settle();
  const row = m.q('[data-review="rv-9"]');
  assert.match(row.querySelector('[data-part="seller-kind"]').textContent, /Independent creator/);
  assert.match(row.querySelector('[data-part="creator-kyc"]').textContent, /KYC: Needs info/);
  await click(row.querySelector('[data-part="open-creator"]'));
  assert.deepEqual(opened, ['kyc-1']);
  const school = m.q('[data-review="rv-s"]');
  assert.equal(school.querySelector('[data-part="seller-kind"]'), null);
  assert.equal(school.querySelector('[data-part="creator-kyc"]'), null);
  await m.unmount();
});

test('review queue: without creator_kyc the course still shows, with no KYC state', async () => {
  const { source } = fakeReviews([course()]);
  const kyc = fakeKyc({
    queue: async () => {
      throw new CreatorKycError(403);
    },
  });
  const m = await mount(h(ReviewsScreen, { source, onPreview: noop, kyc: kyc.source }));
  await settle();
  assert.ok(m.q('[data-review="rv-9"] [data-part="seller-kind"]'));
  assert.equal(m.q('[data-part="creator-kyc"]'), null);
  assert.ok(m.q('[data-part="approve"]'), 'the review itself still works');
  await m.unmount();
});

test('kycByCreator: null when every state is refused, partial when some are', async () => {
  assert.equal(await kycByCreator({ queue: async () => Promise.reject(new CreatorKycError(403)) }), null);
  const map = await kycByCreator({
    queue: async (s) => (s === 'active' ? [entry({ state: 'active' })] : Promise.reject(new CreatorKycError(500))),
  });
  assert.equal(map.get('tenant-meera').state, 'active');
});

test('Hindi: the list, the profile and the reason refusal are translated', async () => {
  const { source } = fakeKyc();
  const m = await list(source, noop, { locale: 'hi' });
  assert.match(m.container.textContent, new RegExp(hi.creators.title));
  assert.match(m.container.textContent, new RegExp(hi.creators.states.submitted));
  await m.unmount();
  const n = await profile(source, {}, { locale: 'hi' });
  await click(n.q('[data-part="decide-reject"]'));
  await click(n.q('[data-part="confirm"]'));
  assert.equal(n.q('[data-part="refused"]').textContent, hi.creators.reasonRequired);
  await n.unmount();
});

// ------------------------------------------------- reveal and send to Razorpay

const body = () => window.document.body;
const dialogButton = (part) => body().querySelector(`[data-part="${part}"]`);

test('pure: mayConnect and routeNotConfigured', () => {
  assert.equal(mayConnect(entry({ routeAccountId: null, routeStatus: null })), true);
  assert.equal(mayConnect(entry()), false, 'already has a Route account');
  assert.equal(mayConnect(entry({ state: 'active', routeAccountId: null })), false, 'not submitted');
  assert.equal(mayConnect(entry({ routeError: 'Route is not configured on this deployment' })), true);
  assert.equal(mayConnect(entry({ routeError: 'Route did not answer' })), true);
  assert.equal(mayConnect(entry({ routeError: 'The IFSC does not match the bank.' })), false);
  assert.equal(routeNotConfigured('Route is not configured on this deployment'), true);
  assert.equal(routeNotConfigured(null), false);
});

test('source: reveal and connect call the right routes and carry the 409 code', async () => {
  const seen = [];
  const reply = (status, json) => ({
    data: status < 300 ? json : undefined,
    error: status < 300 ? undefined : json,
    response: { ok: status < 300, status },
  });
  let next = reply(200, DETAILS);
  const client = {
    GET: async () => reply(200, []),
    POST: async (path, init) => {
      seen.push([path, init.params.path.id]);
      return next;
    },
  };
  const src = apiCreatorKycSource(client);
  assert.deepEqual(await src.reveal('kyc-1'), DETAILS);
  next = reply(200, entry());
  await src.connect('kyc-1');
  assert.deepEqual(seen, [
    ['/v1/platform/creators/kyc/{id}/reveal', 'kyc-1'],
    ['/v1/platform/creators/kyc/{id}/connect', 'kyc-1'],
  ]);
  next = reply(409, { message: 'no', code: 'creator_kyc_details_not_kept' });
  await assert.rejects(src.reveal('kyc-1'), (e) => e.status === 409 && e.code === 'creator_kyc_details_not_kept');
  next = reply(502, { message: 'Bad IFSC' });
  await assert.rejects(src.connect('kyc-1'), (e) => e.status === 502 && e.said === 'Bad IFSC');
});

test('reveal: nothing is read until the reviewer confirms the recorded-name warning', async () => {
  const { source, calls } = fakeKyc();
  const m = await profile(source);
  assert.ok(!/50100123456789/.test(m.container.textContent));
  await click(m.q('[data-part="reveal"]'));
  assert.match(body().textContent, /Your name is recorded each time you view a creator’s full PAN and bank account\./);
  assert.equal(calls.reveal.length, 0, 'asked first');
  await click(dialogButton('reveal-confirm-yes'));
  await settle();
  assert.deepEqual(calls.reveal, ['kyc-1']);
  const shown = m.q('[data-part="details-values"]').textContent;
  assert.match(shown, /ABCPK1234F/);
  assert.match(shown, /50100123456789/);
  assert.match(shown, /12 MG Road, Bengaluru, 560001/);
  await m.unmount();
});

test('reveal: Hide drops the details from the page', async () => {
  const m = await profile(fakeKyc().source);
  await click(m.q('[data-part="reveal"]'));
  await click(dialogButton('reveal-confirm-yes'));
  await settle();
  await click(m.q('[data-part="hide-details"]'));
  assert.equal(m.q('[data-part="details-values"]'), null);
  assert.ok(!/ABCPK1234F|50100123456789/.test(m.container.textContent));
  await m.unmount();
});

test('reveal: 409 details_not_kept says the creator must submit once more', async () => {
  const { source } = fakeKyc({
    reveal: async () => {
      throw new CreatorKycError(409, '', 'creator_kyc_details_not_kept');
    },
  });
  const m = await profile(source);
  await click(m.q('[data-part="reveal"]'));
  await click(dialogButton('reveal-confirm-yes'));
  await settle();
  assert.match(m.q('[data-part="details-refused"]').textContent, /must submit once more/);
  assert.equal(m.q('[data-part="details-values"]'), null);
  await m.unmount();
});

test('connect: offered for a submitted entry with no Route account, and the row it returns replaces the page', async () => {
  const { source, calls } = fakeKyc({ read: async () => entry({ routeAccountId: null, routeStatus: null }) });
  const m = await profile(source);
  await click(m.q('[data-part="connect-send"]'));
  await settle();
  assert.deepEqual(calls.connect, ['kyc-1']);
  assert.match(m.q('[data-part="creator-message"]').textContent, /Sent to Razorpay/);
  assert.match(m.q('[data-part="route"]').textContent, /acc_new/);
  assert.equal(m.q('[data-part="connect"]'), null, 'no longer needed');
  await m.unmount();
});

test('connect: not shown once the creator has a Route account', async () => {
  const m = await profile(fakeKyc().source);
  assert.equal(m.q('[data-part="connect"]'), null);
  await m.unmount();
});

test('connect: 502 shows the refusal, 503 says retry is safe, details_not_kept says submit again', async () => {
  for (const [err, re] of [
    [new CreatorKycError(502, 'Razorpay says the IFSC is invalid.'), /IFSC is invalid/],
    [new CreatorKycError(503), /did not answer/],
    [new CreatorKycError(409, '', 'creator_kyc_details_not_kept'), /must submit once more/],
  ]) {
    const { source } = fakeKyc({
      read: async () => entry({ routeAccountId: null }),
      connect: async () => {
        throw err;
      },
    });
    const m = await profile(source);
    await click(m.q('[data-part="connect-send"]'));
    await settle();
    assert.match(m.q('[data-part="connect-refused"]').textContent, re);
    assert.ok(m.q('[data-part="connect-send"]'), 'can try again');
    await m.unmount();
  }
});

test('"Route is not configured" is a calm notice, not an error, and still offers Send', async () => {
  const { source } = fakeKyc({
    read: async () => entry({ routeAccountId: null, routeError: 'Route is not configured on this deployment' }),
  });
  const m = await profile(source);
  assert.match(m.q('[data-part="route-notice"]').textContent, /Razorpay isn’t set up on Realtime Schools yet/);
  assert.equal(m.q('[data-part="route-error"]'), null);
  assert.ok(m.q('[data-part="connect-send"]'));
  await m.unmount();
});

test('hi: the reveal and send strings are in Hindi', async () => {
  const m = await profile(fakeKyc({ read: async () => entry({ routeAccountId: null }) }).source, {}, { locale: 'hi' });
  assert.match(m.q('[data-part="reveal"]').textContent, /पूरा विवरण देखें/);
  assert.match(m.q('[data-part="connect-send"]').textContent, /Razorpay को भेजें/);
  await m.unmount();
});
