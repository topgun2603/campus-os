import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * White-label brands (S4-PLT-08), against a fake API that records what it was
 * asked. What matters: each brand's state is plain (live, waiting for DNS, no
 * domain, paused); the TXT record to add is shown for a brand still waiting;
 * a check that finds no record says so in the API's own words and changes
 * nothing; a form refuses a missing seller and a malformed colour before
 * anything is sent; the API's 422 and 409 reach the form; pausing sends the
 * state; and a person without white_label is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/brands',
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
const { BrandsScreen, brandState, inkOn } = await import('../dist-test/platform/BrandsScreen.js');
const { BrandsError } = await import('../dist-test/platform/brands.source.js');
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
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'lms', name: 'Kavya', roles: ['lms_operator'] } }) }, screen));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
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

async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const COLOURS = { primary: '#2563EB', deep: '#1E3A8A', cta: '#F97316', ink: '#0F172A' };

function brand(over = {}) {
  return {
    id: 'b1',
    name: 'Meenakshi Academy',
    logoUrl: null,
    colours: COLOURS,
    domain: 'learn.meenakshi.example',
    verification: { recordName: '_ai-school.learn.meenakshi.example', recordValue: 'ai-school-verify=abc123' },
    domainVerifiedAt: '2026-10-31T10:00:00.000Z',
    showMarketplace: false,
    state: 'active',
    seller: { tenantId: 't1', name: 'Meenakshi Iyer', slug: 'meenakshi-iyer-34163d' },
    live: true,
    updatedAt: '2026-10-31T10:00:00.000Z',
    ...over,
  };
}

const BRANDS = [
  brand(),
  brand({
    id: 'b2',
    name: 'Bright Coaching',
    domain: 'learn.bright.example',
    verification: { recordName: '_ai-school.learn.bright.example', recordValue: 'ai-school-verify=def456' },
    domainVerifiedAt: null,
    live: false,
    seller: { tenantId: 't2', name: 'Bright Coaching', slug: 'bright-coaching-1a2b3c' },
  }),
  brand({
    id: 'b3',
    name: 'Riverdale',
    domain: null,
    verification: { recordName: null, recordValue: 'ai-school-verify=x' },
    domainVerifiedAt: null,
    live: false,
    seller: { tenantId: 't3', name: 'Riverdale High', slug: 'riverdale-high-9a9a9a' },
  }),
  brand({ id: 'b4', name: 'Paused One', state: 'paused', live: false, seller: { tenantId: 't4', name: 'Arjun Verma', slug: 'arjun-verma-b3f171' } }),
];

function fakeSource({ rows = BRANDS, fail = null, verifyFail = null, updateFail = null } = {}) {
  const calls = [];
  return {
    calls,
    list: async () => {
      calls.push(['list']);
      if (fail !== null) throw new BrandsError(fail);
      return rows;
    },
    create: async (body) => {
      calls.push(['create', body]);
      return brand({ id: 'b9', ...body, live: false, domainVerifiedAt: null });
    },
    update: async (id, body) => {
      calls.push(['update', id, body]);
      if (updateFail) throw updateFail;
      return { ...rows.find((b) => b.id === id), ...body, ...(body.state === 'paused' ? { live: false } : {}) };
    },
    verify: async (id) => {
      calls.push(['verify', id]);
      if (verifyFail) throw verifyFail;
      return { ...rows.find((b) => b.id === id), live: true, domainVerifiedAt: '2026-10-31T12:00:00.000Z' };
    },
    sellers: async () => [{ slug: 'meenakshi-iyer-34163d', name: 'Meenakshi Iyer' }],
  };
}

const rowOf = (ui, name) => ui.all('tr').find((tr) => tr.textContent.includes(name));

test('a brand is live, waiting for DNS, without a domain, or paused', () => {
  assert.deepEqual(BRANDS.map(brandState), ['live', 'waiting', 'noDomain', 'paused']);
});

test('text on a colour is whichever of black and white reads better', () => {
  assert.equal(inkOn('#F97316'), '#000000');
  assert.equal(inkOn('#1E3A8A'), '#FFFFFF');
  assert.equal(inkOn('#FFC83D'), '#000000');
});

test('every brand shows with its state, and the headline counts them', async () => {
  const ui = await mount(h(BrandsScreen, { source: fakeSource() }));
  const stats = ui.all('[data-part="stat-card"]').map((c) => c.textContent);
  assert.equal(stats.length, 4);
  assert.match(stats[0], /4/);
  assert.match(stats[1], /1/);
  assert.match(stats[2], /1/);
  assert.match(stats[3], /1/);
  assert.deepEqual(
    ui.all('[data-part="state"]').map((b) => b.dataset.state),
    ['live', 'waiting', 'noDomain', 'paused'],
  );
  // Only the brand waiting for DNS offers a check.
  assert.equal(ui.all('[data-part="check"]').length, 1);
  assert.ok(rowOf(ui, 'Bright Coaching').querySelector('[data-part="check"]'));
  await ui.unmount();
});

test('checking DNS serves the brand; a record not there yet is shown in the API’s own words', async () => {
  const said = 'No TXT record _ai-school.learn.bright.example with the value ai-school-verify=def456 was found yet.';
  const missing = fakeSource({ verifyFail: new BrandsError(422, said) });
  const ui = await mount(h(BrandsScreen, { source: missing }));
  await click(ui.q('[data-part="check"]'));
  await settle();
  assert.equal(ui.q('[data-part="brands-message"]').textContent, said);
  assert.equal(rowOf(ui, 'Bright Coaching').querySelector('[data-part="state"]').dataset.state, 'waiting');
  await ui.unmount();

  const ok = fakeSource();
  const ui2 = await mount(h(BrandsScreen, { source: ok }));
  await click(ui2.q('[data-part="check"]'));
  await settle();
  assert.deepEqual(ok.calls.find((c) => c[0] === 'verify'), ['verify', 'b2']);
  assert.match(ui2.q('[data-part="brands-message"]').textContent, /learn\.bright\.example is proven/);
  assert.equal(rowOf(ui2, 'Bright Coaching').querySelector('[data-part="state"]').dataset.state, 'live');
  await ui2.unmount();
});

test('pausing sends the state, and the row says paused', async () => {
  const source = fakeSource();
  const ui = await mount(h(BrandsScreen, { source }));
  await click(rowOf(ui, 'Meenakshi Academy').querySelector('[data-part="pause"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'update'), ['update', 'b1', { state: 'paused' }]);
  assert.equal(rowOf(ui, 'Meenakshi Academy').querySelector('[data-part="state"]').dataset.state, 'paused');
  assert.ok(rowOf(ui, 'Meenakshi Academy').querySelector('[data-part="resume"]'));
  await ui.unmount();
});

test('a new brand needs a seller before anything is sent', async () => {
  const source = fakeSource();
  const ui = await mount(h(BrandsScreen, { source }));
  await click(ui.q('[data-part="add"]'));
  await settle();
  assert.ok(ui.q('[data-form="brand"]'));
  await click(ui.q('[data-form="brand"] [data-part="save"]'));
  assert.match(ui.q('[data-part="refused"]').textContent, /Choose the seller/);
  assert.equal(source.calls.filter((c) => c[0] === 'create').length, 0);
  await ui.unmount();
});

test('editing checks the colours before sending, then sends what changed', async () => {
  const source = fakeSource();
  const ui = await mount(h(BrandsScreen, { source }));
  await click(rowOf(ui, 'Bright Coaching').querySelector('[data-part="edit"]'));
  await settle();
  // The TXT record to add, for the brand still waiting.
  assert.deepEqual(
    ui.all('[data-part="record-value"]').map((c) => c.textContent),
    ['_ai-school.learn.bright.example', 'ai-school-verify=def456'],
  );
  await type(ui.q('[data-field="colour-cta"]'), 'orange');
  await click(ui.q('[data-form="brand"] [data-part="save"]'));
  assert.match(ui.q('[data-part="refused"]').textContent, /Call to action must be a colour/);
  assert.equal(source.calls.filter((c) => c[0] === 'update').length, 0);
  await type(ui.q('[data-field="colour-cta"]'), '#FF8800');
  await type(ui.q('[data-field="name"]'), 'Bright Learn');
  await click(ui.q('[data-form="brand"] [data-part="save"]'));
  await settle();
  const [, id, body] = source.calls.find((c) => c[0] === 'update');
  assert.equal(id, 'b2');
  assert.equal(body.name, 'Bright Learn');
  assert.equal(body.colours.cta, '#FF8800');
  assert.equal(body.domain, 'learn.bright.example');
  assert.match(ui.q('[data-part="brands-message"]').textContent, /Bright Learn was saved/);
  // The form folds away once its exit animation has run.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 600));
  });
  assert.ok(!ui.q('[data-form="brand"]'), 'the form closed');
  await ui.unmount();
});

test('the API’s refusals reach the form: its words for a 422, and a conflict for a 409', async () => {
  for (const [fail, expected] of [
    [new BrandsError(422, 'The text colour is too light to read on white: it needs 4.5:1.'), /too light to read on white/],
    [new BrandsError(409), /already has a brand, or another brand has that domain/],
  ]) {
    const ui = await mount(h(BrandsScreen, { source: fakeSource({ updateFail: fail }) }));
    await click(rowOf(ui, 'Meenakshi Academy').querySelector('[data-part="edit"]'));
    await settle();
    await click(ui.q('[data-form="brand"] [data-part="save"]'));
    await settle();
    assert.match(ui.q('[data-part="refused"]').textContent, expected);
    assert.ok(ui.q('[data-form="brand"]'), 'the form stays open with what was typed');
    await ui.unmount();
  }
});

test('the preview wears the colours, with readable text on the call to action', async () => {
  const ui = await mount(h(BrandsScreen, { source: fakeSource() }));
  await click(rowOf(ui, 'Meenakshi Academy').querySelector('[data-part="edit"]'));
  await settle();
  const cta = ui.q('[data-part="preview-cta"]');
  assert.match(cta.getAttribute('style'), /background: (rgb\(249, 115, 22\)|#F97316)/i);
  assert.match(cta.getAttribute('style'), /color: (rgb\(0, 0, 0\)|#000000)/i);
  // A proven domain shows when, not the record to add.
  assert.match(ui.q('[data-part="record"]').textContent, /Proven on 2026-10-31/);
  await ui.unmount();
});

test('the five states: loading, empty, error, offline and no permission', async () => {
  const empty = await mount(h(BrandsScreen, { source: fakeSource({ rows: [] }) }));
  assert.match(empty.container.textContent, /No white-label brands yet/);
  await empty.unmount();
  const refused = await mount(h(BrandsScreen, { source: fakeSource({ fail: 403 }) }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.ok(!refused.q('[data-part="add"]'), 'no New brand button');
  assert.match(refused.container.textContent, /White-label brands/);
  await refused.unmount();
  const broken = await mount(h(BrandsScreen, { source: fakeSource({ fail: 500 }) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(BrandsScreen, { source: fakeSource({ fail: 0 }) }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const loading = await mount(h(BrandsScreen, { source: { ...fakeSource(), list: () => new Promise(() => {}) } }));
  assert.equal(loading.all('[data-part="state"]').length, 0);
  await loading.unmount();
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(BrandsScreen, { source: fakeSource() }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.brands.title));
  assert.match(ui.container.textContent, new RegExp(hi.brands.states.live));
  await ui.unmount();
});
