import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * A course's sales and their GST documents, on the seller's side (S2-PAY-17).
 *
 * The panel's one job is to put the right document beside each sale: the tax
 * invoice or the bill of supply it was billed on, and - once refunded - the
 * credit note that reversed a tax invoice, or a plain statement that an
 * exempt sale has none. Five states, in English and Hindi.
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

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { SalesPanel, documentLine, salesStatus, SALES_SHOWN } = await import('../dist-test/lms/SalesPanel.js');
const { LmsError } = await import('../dist-test/lms/lms.source.js');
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
    root.render(h(TenantProvider, { value: tenant() }, screen));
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

const sale = (over = {}) => ({
  id: 's1',
  courseId: 'c1',
  courseTitle: 'Quadratics masterclass',
  kind: 'student',
  studentId: 'st1',
  sectionId: null,
  classId: null,
  seats: 1,
  status: 'paid',
  unitPricePaise: 49900,
  pricePaise: 49900,
  gstRateBp: 1800,
  taxPaise: 8982,
  totalPaise: 58882,
  total: '₹588.82',
  hsnSac: '999293',
  invoiceNumber: 'TX/2627/00001',
  invoicedOn: '2026-10-20',
  supplierGstin: '33AAATG0001A1ZZ',
  placeOfSupply: '33',
  placeOfSupplyState: 'Tamil Nadu',
  interState: false,
  paidAt: '2026-10-20T05:00:00.000Z',
  refundedAt: null,
  refundReason: null,
  creditNoteNumber: null,
  creditNoteIssuedOn: null,
  createdAt: '2026-10-20T04:59:00.000Z',
  creatorUserId: 'u1',
  creatorName: 'Meera',
  creatorShareBp: 7000,
  creatorPaise: 34930,
  schoolPaise: 14970,
  splitState: 'held',
  ...over,
});

const report = (items) => ({ items, creatorHeldPaise: 0, creatorOwedPaise: 0 });

function fake(answer) {
  const calls = [];
  return {
    calls,
    source: {
      async sales(courseId) {
        calls.push(courseId);
        return answer(calls.length);
      },
    },
  };
}

const panel = (source, opts) =>
  mount(h(SalesPanel, { source, courseId: 'c1', t: opts?.locale === 'hi' ? hi : t }), opts);

// ------------------------------------------------------------ the rule

test('which line a sale gets: a note on a refunded tax invoice, a plain "none" on a bill of supply', () => {
  assert.equal(documentLine(sale()), null, 'a paid sale has nothing reversed');
  assert.equal(documentLine(sale({ status: 'pending', invoiceNumber: null })), null);
  assert.equal(
    documentLine(sale({ status: 'refunded', creditNoteNumber: 'CN/2627/00001', creditNoteIssuedOn: '2026-10-28' })),
    'creditNote',
  );
  assert.equal(documentLine(sale({ status: 'refunded', gstRateBp: 0, taxPaise: 0 })), 'exemptNoNote');
  // Refunded before 0118 widened the note to school sales.
  assert.equal(documentLine(sale({ status: 'refunded' })), 'awaitingNote');
  // Never invoiced, never reversed.
  assert.equal(documentLine(sale({ status: 'refunded', invoiceNumber: null })), null);
});

// ------------------------------------------------------- the five states

test('loading: a skeleton shaped like the list, not a spinner', async () => {
  const m = await panel({ sales: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="sales"]'));
  assert.equal(m.q('[data-part="sales-list"]'), null);
  await m.unmount();
});

test('empty: nobody has bought it yet, and it can look again', async () => {
  const { source, calls } = fake(() => report([]));
  const m = await panel(source);
  assert.match(m.container.textContent, /Nobody has bought this course yet/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.equal(calls.length, 2);
  await m.unmount();
});

test('no permission: a 403 names the module and lists nothing', async () => {
  const { source } = fake(() => {
    throw new LmsError(403);
  });
  const m = await panel(source);
  assert.match(m.container.textContent, /Smart LMS/);
  assert.equal(m.q('[data-part="sale"]'), null);
  await m.unmount();
});

test('error says nothing was written; unreachable says offline', async () => {
  const { source } = fake(() => {
    throw new LmsError(500);
  });
  const m = await panel(source);
  assert.match(m.container.textContent, /The sales could not be loaded/);
  await m.unmount();

  const { source: off } = fake(() => {
    throw new LmsError(0);
  });
  const o = await panel(off);
  assert.match(o.container.textContent, /You are offline, so the sales could not be loaded/);
  await o.unmount();

  const status = salesStatus({ t, report: undefined, failure: 0, roles: [], onRetry: noop });
  assert.equal(status.kind, 'error');
  assert.equal(status.wrote, 'nothing');
});

test('offline after loading: the list stays, with the offline notice', async () => {
  const { source } = fake(() => report([sale()]));
  const m = await panel(source);
  assert.ok(m.q('[data-part="sale"]'));
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  await settle();
  assert.ok(m.q('[data-part="sale"]'), 'what was loaded is still shown');
  assert.match(m.container.textContent.toLowerCase(), /offline/);
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  await m.unmount();
});

// ------------------------------------------------------------- ready

test('ready: each sale beside its document, and the credit note beside a refunded tax invoice', async () => {
  const { source, calls } = fake(() =>
    report([
      sale({
        id: 'refunded',
        status: 'refunded',
        kind: 'class',
        seats: 3,
        totalPaise: 176646,
        creditNoteNumber: 'CN/2627/00003',
        creditNoteIssuedOn: '2026-10-28',
      }),
      sale({ id: 'exempt', status: 'refunded', gstRateBp: 0, taxPaise: 0, totalPaise: 49900, invoiceNumber: 'BS/2627/00001' }),
      sale({ id: 'paid' }),
      sale({ id: 'pending', status: 'pending', invoiceNumber: null, invoicedOn: null }),
    ]),
  );
  const m = await panel(source);
  assert.deepEqual(calls, ['c1'], 'asked for this course’s sales');

  const row = (id) => m.q(`[data-sale="${id}"]`);
  assert.match(row('refunded').textContent, /Tax invoice TX\/2627\/00001/);
  assert.match(row('refunded').textContent, /For a class · 3 seats · ₹1,766.46/);
  const note = row('refunded').querySelector('[data-part="credit-note"]');
  assert.equal(note.dataset.document, 'creditNote');
  assert.match(note.textContent, /Credit note CN\/2627\/00003, issued 2026-10-28, for ₹1,766.46/);

  assert.match(row('exempt').textContent, /Bill of supply BS\/2627\/00001/);
  assert.match(
    row('exempt').querySelector('[data-part="credit-note"]').textContent,
    /bill of supply charged no tax to reverse/,
  );

  assert.equal(row('paid').querySelector('[data-part="credit-note"]'), null);
  assert.match(row('pending').textContent, /Not invoiced: never paid/);
  await m.unmount();
});

test('a long list says how many it is not showing', async () => {
  const many = Array.from({ length: SALES_SHOWN + 5 }, (_, i) => sale({ id: `s${i}` }));
  const { source } = fake(() => report(many));
  const m = await panel(source);
  assert.equal(m.all('[data-part="sale"]').length, SALES_SHOWN);
  assert.match(m.q('[data-part="sales-more"]').textContent, new RegExp(`latest ${SALES_SHOWN} of ${SALES_SHOWN + 5}`));
  await m.unmount();
});

test('in Hindi: the documents and the empty state', async () => {
  const { source } = fake(() =>
    report([
      sale({ id: 'r', status: 'refunded', creditNoteNumber: 'CN/2627/00001', creditNoteIssuedOn: '2026-10-28' }),
      sale({ id: 'e', status: 'refunded', gstRateBp: 0, taxPaise: 0, invoiceNumber: 'BS/2627/00001' }),
    ]),
  );
  const m = await panel(source, { locale: 'hi' });
  assert.match(m.container.textContent, /बिक्री और GST दस्तावेज़/);
  assert.match(m.container.textContent, /क्रेडिट नोट CN\/2627\/00001/);
  assert.match(m.container.textContent, /बिल ऑफ़ सप्लाई BS\/2627\/00001/);
  assert.match(m.container.textContent, /कोई क्रेडिट नोट नहीं/);
  await m.unmount();

  const { source: none } = fake(() => report([]));
  const e = await panel(none, { locale: 'hi' });
  assert.match(e.container.textContent, /अभी तक किसी ने यह पाठ्यक्रम नहीं खरीदा/);
  await e.unmount();
});
