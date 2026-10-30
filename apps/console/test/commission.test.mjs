import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The network commission screen (S2-PAY-16), against a fake API that records
 * what it was asked.
 *
 * What matters: all five states; a proposal's own author is not offered
 * approve; a draft out of bounds is refused before anything is sent; a 409 is
 * shown as stale and the screen reloads rather than retrying; and Hindi is
 * whole.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/commission',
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
const { CommissionScreen, commissionStatus, proposalFromDraft, pct, overlapping, appliesTo, PreviewResult } = await import(
  '../dist-test/platform/CommissionScreen.js'
);
const { CommissionError } = await import('../dist-test/platform/commission.source.js');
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

async function mount(source, { locale } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const element = h(CommissionScreen, { source });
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

const rate = (over = {}) => ({
  id: 'r0',
  rateBp: 0,
  gstRateBp: 1800,
  platformAccountRef: null,
  effectiveFrom: '2026-10-26T18:30:00.000Z',
  decidedBy: 'Migration 0100',
  note: null,
  status: 'in_force',
  ...over,
});

const proposal = (over = {}) => ({
  id: 'p1',
  rateBp: 1000,
  gstRateBp: 1800,
  platformAccountRef: 'acc_platform',
  effectiveFrom: '2026-11-15T00:00:00.000Z',
  note: 'Owner decision C3',
  state: 'pending',
  proposedBy: 'Asha (platform)',
  proposedAt: '2026-10-28T00:00:00.000Z',
  expiresAt: '2026-11-04T00:00:00.000Z',
  decidedBy: null,
  decidedAt: null,
  canApprove: true,
  ...over,
});

const overview = (over = {}) => ({
  inForce: rate(),
  rates: [rate({ id: 'r1', rateBp: 750, status: 'scheduled', effectiveFrom: '2026-12-01T00:00:00.000Z', decidedBy: 'Proposed by A, approved by B' }), rate()],
  pending: proposal(),
  proposals: [proposal()],
  ...over,
});

const targetsFixture = {
  courses: [{ entryId: 'e1', title: 'Quadratics made easy', sellerKind: 'creator', sellerName: 'Maths with Meera', sellerTenantId: 't1', categorySlug: 'maths' }],
  creators: [{ sellerTenantId: 't1', name: 'Maths with Meera', courseCount: 1 }],
  categories: [{ slug: 'maths', name: 'Mathematics' }],
};
const previewFixture = {
  course: targetsFixture.courses[0],
  categoryName: 'Mathematics',
  at: '2026-10-30T00:00:00.000Z',
  applies: rate({ id: 'cat', sellerKind: 'creator', scope: 'category', scopeRef: 'maths', scopeName: 'Mathematics', rateBp: 2000 }),
  chain: [
    { scope: 'course', scopeRef: 'e1', scopeName: 'Quadratics made easy', rule: null },
    { scope: 'creator', scopeRef: 't1', scopeName: 'Maths with Meera', rule: null },
    { scope: 'category', scopeRef: 'maths', scopeName: 'Mathematics', rule: rate({ id: 'cat', rateBp: 2000 }) },
    { scope: 'default', scopeRef: null, scopeName: null, rule: rate({ id: 'cdef', rateBp: 3000 }) },
  ],
};

function fake({ load, approve, withdraw, propose } = {}) {
  const calls = { overview: 0, approve: [], withdraw: [], propose: [] };
  return {
    calls,
    source: {
      async overview() {
        calls.overview += 1;
        if (load) return load(calls.overview);
        return overview();
      },
      async approve(id) {
        calls.approve.push(id);
        if (approve) return approve();
        return proposal({ state: 'approved' });
      },
      async withdraw(id) {
        calls.withdraw.push(id);
        if (withdraw) return withdraw();
        return proposal({ state: 'withdrawn' });
      },
      async targets(kind, q) {
        calls.targets = (calls.targets ?? []).concat([[kind, q]]);
        return targetsFixture;
      },
      async preview(entryId, at) {
        calls.preview = (calls.preview ?? []).concat([[entryId, at]]);
        return previewFixture;
      },
      async propose(body) {
        calls.propose.push(body);
        if (propose) return propose();
        return proposal();
      },
    },
  };
}

test('loading: a skeleton that mirrors the cards', async () => {
  const m = await mount({ overview: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="commission"]'));
  await m.unmount();
});

test('empty: no terms at all says so', async () => {
  const { source } = fake({ load: () => overview({ inForce: null, rates: [], pending: null, proposals: [] }) });
  const m = await mount(source);
  assert.match(m.container.textContent, /No commission terms are recorded/);
  await m.unmount();
});

test('no permission: a caller without the platform cell is told, not shown an error', async () => {
  const { source } = fake({
    load: async () => {
      throw new CommissionError(403);
    },
  });
  const m = await mount(source);
  assert.match(m.container.textContent, /network commission/);
  assert.equal(m.q('[data-form="propose"]'), null);
  await m.unmount();
});

test('error, then retry; and offline says offline', async () => {
  const { source } = fake({
    load: async (n) => {
      if (n === 1) throw new CommissionError(502);
      return overview();
    },
  });
  const m = await mount(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(m.q('[data-part="in-force"]'));
  await m.unmount();

  const off = await mount(
    fake({
      load: async () => {
        throw new CommissionError(0);
      },
    }).source,
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

test('ready: the rate in force, the proposal waiting, and every rate', async () => {
  const m = await mount(fake().source);
  // The schools' default leads the tinted stat cards (S4-WEB-15).
  assert.equal(m.q('[data-part="in-force"] [data-part="stat-value"]').textContent, '0.00%');
  assert.match(m.q('[data-part="pending"]').textContent, /10\.00%/);
  assert.match(m.q('[data-part="pending"]').textContent, /Owner decision C3/);
  assert.equal(m.all('[data-rate]').length, 2);
  assert.match(m.q('[data-rate="r1"]').textContent, /Scheduled/);
  await m.unmount();
});

test('the proposer is not offered approve, only withdraw', async () => {
  const { source } = fake({ load: () => overview({ pending: proposal({ canApprove: false }) }) });
  const m = await mount(source);
  assert.equal(m.q('[data-part="approve"]'), null);
  assert.ok(m.q('[data-part="withdraw"]'));
  assert.match(m.q('[data-part="yours"]').textContent, /different operator/);
  await m.unmount();
});

test('approve sends the id and reloads; a 409 is stale and reloads without retrying', async () => {
  const ok = fake();
  const m = await mount(ok.source);
  await click(m.q('[data-part="approve"]'));
  await settle();
  assert.deepEqual(ok.calls.approve, ['p1']);
  assert.equal(ok.calls.overview, 2);
  assert.match(m.q('[data-part="commission-message"]').textContent, /Approved/);
  await m.unmount();

  const stale = fake({
    approve: async () => {
      throw new CommissionError(409, 'That proposal is already approved.');
    },
  });
  const s = await mount(stale.source);
  await click(s.q('[data-part="approve"]'));
  await settle();
  assert.equal(stale.calls.approve.length, 1);
  assert.equal(stale.calls.overview, 2);
  assert.match(s.q('[data-part="commission-message"]').textContent, /Somebody decided this first/);
  await s.unmount();
});

test('offline: approving is refused on the screen, and nothing is sent', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="approve"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.approve.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('a draft out of bounds is refused before anything is sent', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  const form = m.q('[data-form="propose"]');
  await type(form.querySelector('[data-field="rate"]'), '51');
  await click(form.querySelector('[data-part="propose"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /0 to 50/);
  await type(form.querySelector('[data-field="rate"]'), '10');
  await click(form.querySelector('[data-part="propose"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /linked account/);
  assert.equal(calls.propose.length, 0);
  await m.unmount();
});

test('a good draft is sent in basis points, from the moment chosen', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  const form = m.q('[data-form="propose"]');
  await type(form.querySelector('[data-field="rate"]'), '10.5');
  await type(form.querySelector('[data-field="account"]'), 'acc_platform');
  await type(form.querySelector('[data-field="start"]'), '2099-01-01T00:00');
  await type(form.querySelector('[data-field="note"]'), 'Owner decision C3');
  await click(form.querySelector('[data-part="propose"]'));
  await settle();
  assert.equal(calls.propose.length, 1);
  const [body] = calls.propose;
  assert.equal(body.rateBp, 1050);
  assert.equal(body.gstRateBp, 1800);
  assert.equal(body.platformAccountRef, 'acc_platform');
  assert.equal(new Date(body.effectiveFrom).getFullYear(), 2099);
  assert.match(m.q('[data-part="commission-message"]').textContent, /Proposed/);
  await m.unmount();
});

test('proposalFromDraft: each problem in turn, and 0% needs no account', () => {
  const now = Date.parse('2026-10-28T00:00:00Z');
  const ok = { ratePercent: '0', gstPercent: '18', account: '', effectiveFrom: '2026-11-01T00:00', note: 'why not' };
  assert.equal(proposalFromDraft(ok, now).body.rateBp, 0);
  assert.equal(proposalFromDraft({ ...ok, ratePercent: '' }, now).problem, 'rate');
  assert.equal(proposalFromDraft({ ...ok, ratePercent: '-1' }, now).problem, 'rate');
  assert.equal(proposalFromDraft({ ...ok, gstPercent: '29' }, now).problem, 'gst');
  assert.equal(proposalFromDraft({ ...ok, account: 'bank' }, now).problem, 'account');
  assert.equal(proposalFromDraft({ ...ok, ratePercent: '5' }, now).problem, 'needsAccount');
  assert.equal(proposalFromDraft({ ...ok, effectiveFrom: '2026-10-01T00:00' }, now).problem, 'start');
  assert.equal(proposalFromDraft({ ...ok, note: ' ' }, now).problem, 'note');
  assert.equal(pct(1050), '10.50%');
});

test('commissionStatus maps every failure to its state', () => {
  const base = { t, overview: null, roles: [], onRetry: noop };
  assert.equal(commissionStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(commissionStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(commissionStatus({ ...base, failure: null }).kind, 'loading');
  assert.equal(commissionStatus({ ...base, failure: null, overview: overview() }).kind, 'ready');
});

test('Hindi: the screen and every problem are translated', async () => {
  const m = await mount(fake().source, { locale: 'hi' });
  assert.match(m.container.textContent, /नेटवर्क कमीशन/);
  assert.match(m.container.textContent, /सभी दरें/);
  for (const key of Object.keys(t.commission.problems)) {
    assert.ok(hi.commission.problems[key] && hi.commission.problems[key] !== t.commission.problems[key], key);
  }
  await m.unmount();
});

// --------------------------------------------- rules beyond the default (S4-WEB-15)


test('a promotion is sent whole: kind, scope, its target, its end and its name; a missing target is refused', () => {
  const now = Date.parse('2026-10-28T00:00:00Z');
  const ok = { ratePercent: '15', gstPercent: '18', account: 'acc_platform', effectiveFrom: '2026-11-01T00:00', note: 'Diwali offer' };
  const promo = proposalFromDraft(
    { ...ok, sellerKind: 'creator', scope: 'category', scopeRef: 'maths', effectiveTo: '2026-11-08T00:00', promoLabel: ' Diwali 2026 ' },
    now,
  ).body;
  assert.equal(promo.sellerKind, 'creator');
  assert.equal(promo.scope, 'category');
  assert.equal(promo.scopeRef, 'maths');
  assert.equal(new Date(promo.effectiveTo).getDate(), 8);
  assert.equal(promo.promoLabel, 'Diwali 2026');

  assert.equal(proposalFromDraft({ ...ok, scope: 'course', scopeRef: '' }, now).problem, 'target');
  assert.equal(proposalFromDraft({ ...ok, scope: 'category', scopeRef: 'maths', effectiveTo: '2026-10-31T00:00' }, now).problem, 'end');
  assert.equal(proposalFromDraft({ ...ok, effectiveTo: '2026-12-01T00:00' }, now).problem, 'end', 'a default never ends');
  // The old form's draft still means the schools' default, with no scope sent.
  const plain = proposalFromDraft(ok, now).body;
  assert.equal(plain.sellerKind, 'school');
  assert.equal('scope' in plain, false);
});

test('two promotions over one target are flagged; a rule is named in words', () => {
  const r = (id, from, to, over = {}) =>
    ({ id, rateBp: 1000, gstRateBp: 1800, platformAccountRef: 'acc_p', effectiveFrom: from, effectiveTo: to, decidedBy: 'x', note: null, status: 'scheduled', sellerKind: 'creator', scope: 'category', scopeRef: 'maths', scopeName: 'Mathematics', promoLabel: 'P', ...over });
  const flagged = overlapping([
    r('a', '2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'),
    r('b', '2026-11-05T00:00:00Z', '2026-11-15T00:00:00Z'),
    r('c', '2026-11-15T00:00:00Z', '2026-11-20T00:00:00Z'), // back to back with b: not an overlap
    r('d', '2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z', { scopeRef: 'science' }), // another category
  ]);
  assert.deepEqual([...flagged].sort(), ['a', 'b']);
  assert.equal(appliesTo(r('a', '', null), t), 'Category: Mathematics');
  assert.equal(appliesTo({ scope: 'default', sellerKind: 'creator' }, t), 'Every creator');
  assert.equal(appliesTo({}, t), 'Every school', 'an old row with no kind is the schools’ default');
});

test('the screen leads with the defaults, says past sales keep their rate, and filters the rules', async () => {
  const promo = { ...rate({ id: 'p9', sellerKind: 'creator', scope: 'course', scopeRef: 'e1', scopeName: 'Quadratics made easy', promoLabel: 'Launch', effectiveTo: '2026-12-10T00:00:00.000Z', status: 'in_force', rateBp: 1000 }) };
  const { source } = fake({
    load: () => overview({ creatorDefault: rate({ id: 'cd', sellerKind: 'creator', rateBp: 3000 }), rates: [promo, rate({ id: 'r1', status: 'scheduled', rateBp: 750 }), rate()] }),
  });
  const m = await mount(source);
  const stats = m.all('[data-part="in-force"] [data-part="stat-value"]').map((e) => e.textContent);
  assert.deepEqual(stats, ['0.00%', '30.00%', '1', '1'], 'schools’, creators’, overrides in force, promotions running');
  assert.match(m.q('[data-part="past-sales"]').textContent, /keep the rate they were sold at/);
  assert.equal(m.all('[data-rate]').length, 3);
  assert.match(m.container.textContent, /Course: Quadratics made easy/);

  await click(m.q('[data-part="filter-kind"] [data-value="creator"]'));
  assert.deepEqual(m.all('[data-rate]').map((e) => e.getAttribute('data-rate')), ['p9']);
  await click(m.q('[data-part="filter-kind"] [data-value="all"]'));
  await click(m.q('[data-part="filter-status"] [data-value="scheduled"]'));
  assert.deepEqual(m.all('[data-rate]').map((e) => e.getAttribute('data-rate')), ['r1']);
  await m.unmount();
});

test('choosing a scope asks for what it names; schools have no creator scope', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  const form = m.q('[data-form="propose"]');
  assert.equal(form.querySelector('[data-part="scope"] [data-value="creator"]'), null, 'schools: no creator scope');
  await click(form.querySelector('[data-part="kind"] [data-value="creator"]'));
  await click(form.querySelector('[data-part="scope"] [data-value="course"]'));
  await act(async () => new Promise((r) => setTimeout(r, 320)));
  assert.ok(form.querySelector('[data-part="target"]'));
  assert.ok((calls.targets ?? []).some(([kind]) => kind === 'creator'));
  // Proposing without choosing the course is refused before anything is sent.
  await type(form.querySelector('[data-field="rate"]'), '10');
  await type(form.querySelector('[data-field="account"]'), 'acc_platform');
  await type(form.querySelector('[data-field="start"]'), '2099-01-01T00:00');
  await type(form.querySelector('[data-field="note"]'), 'Launch offer');
  await click(form.querySelector('[data-part="propose"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /Choose the category, creator or course/);
  assert.equal(calls.propose.length, 0);
  await m.unmount();
});

test('the preview marks the rule that applies and what each scope offers', async () => {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(PreviewResult, { preview: previewFixture, t })));
  assert.equal(container.querySelector('[data-part="preview-rate"]').textContent, '20.00%');
  const offers = [...container.querySelectorAll('[data-scope]')].map((li) => [li.getAttribute('data-scope'), li.textContent]);
  assert.match(offers[0][1], /Nothing here/);
  assert.match(offers[2][1], /20\.00%/);
  assert.match(offers[3][1], /Every creator.*30\.00%/);
  await act(async () => root.unmount());
  const again = createRoot(container);
  await act(async () => again.render(h(PreviewResult, { preview: { ...previewFixture, applies: null }, t })));
  assert.match(container.textContent, /the checkout would refuse the sale/);
  await act(async () => again.unmount());
});
