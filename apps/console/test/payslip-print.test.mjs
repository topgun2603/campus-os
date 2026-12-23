import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Printing payslips from a payroll run (S4-WEB-158, on S4-API-143).
 *
 * Held here: the API path for one payslip and for a whole run; a Print button
 * on every row only where the run offers printing; the dialog showing the
 * API's page in a frame that runs nothing, re-reading it when the language or
 * copies change; its failure states; and the new words in Tamil and Hindi.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/staff', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PayslipPrintDialog } = await import('../dist-test/staff/PayslipPrintDialog.js');
const { payslipPrintPath } = await import('../dist-test/staff/payslip-print.js');
const { PayslipTable } = await import('../dist-test/staff/StaffScreen.js');
const { StaffError } = await import('../dist-test/staff/staff.source.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
const doc$ = (sel) => window.document.querySelector(sel);
const frameHtml = () => doc$('[data-dialog="payslip-print"] iframe')?.getAttribute('srcdoc') ?? '';

function fakeSource({ refuse } = {}) {
  const calls = [];
  return {
    calls,
    source: {
      printPayslips: (target, options) => {
        calls.push({ target, options });
        if (refuse !== undefined) return Promise.reject(new StaffError(refuse));
        const who = target.kind === 'one' ? target.payslipId : `run ${target.runId}`;
        return Promise.resolve(`<p>${who} ${options.lang} ${options.copies}</p>`);
      },
    },
  };
}

async function mount(target, fake, onClose = noop) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(LanguageProvider, { locale: 'en', setLocale: noop }, h(PayslipPrintDialog, { target, source: fake.source, onClose })));
  });
  await settle();
  return {
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const slip = (over = {}) => ({
  id: 'slip-1',
  staffId: 'st-1',
  staffName: 'Asha Rao',
  employeeNo: 'E-1',
  grossPaise: 4_000_000,
  deductionPaise: 480_000,
  netPaise: 3_520_000,
  lopDays: 0,
  lines: [],
  ...over,
});

test('the paths: one payslip under its run, and the whole run', () => {
  const options = { lang: 'ta', copies: 'both' };
  assert.equal(
    payslipPrintPath({ kind: 'one', runId: 'r 1', payslipId: 'p/1', label: 'Asha' }, options),
    '/v1/staff/payroll/r%201/payslips/p%2F1/document?lang=ta&copies=both',
  );
  assert.equal(
    payslipPrintPath({ kind: 'run', runId: 'r1', label: 'November 2026' }, { lang: 'en', copies: 'one' }),
    '/v1/staff/payroll/r1/document?lang=en&copies=one',
  );
});

test('each payslip row has a Print button naming the person, and only when the run offers it', () => {
  const printed = [];
  const html = renderToStaticMarkup(h(PayslipTable, { slips: [slip(), slip({ id: 'slip-2', staffName: 'Bala' })], t, onPrint: (s) => printed.push(s) }));
  assert.equal((html.match(/data-action="print-payslip"/g) ?? []).length, 2);
  assert.match(html, /aria-label="Print Asha Rao&#x27;s payslip"/);
  const without = renderToStaticMarkup(h(PayslipTable, { slips: [slip()], t }));
  assert.ok(!without.includes('print-payslip'), 'no column without a handler');
});

test('the run offers Print all payslips once it has anybody on it, and every row a Print', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'staff', 'StaffScreen.tsx'), 'utf8');
  const detail = src.slice(src.indexOf('function RunDetail('), src.indexOf('function AddToRun(') > 0 ? src.indexOf('function AddToRun(') : undefined);
  assert.match(detail, /run\.slips\.length > 0 \? \([\s\S]*?data-action="print-run"/);
  assert.match(detail, /setPrinting\(\{ kind: 'run', runId: run\.id, label: monthOf\(run\.period\) \}\)/);
  assert.match(detail, /onPrint=\{\(slip\) => setPrinting\(\{ kind: 'one', runId: run\.id, payslipId: slip\.id, label: slip\.staffName \}\)\}/);
  assert.match(detail, /<PayslipPrintDialog target=\{printing\}/);
  // Printing is reading: offered outside the editable branch, so a paid run prints too.
  const editable = detail.indexOf('{run.editable ? (');
  assert.ok(detail.indexOf('data-action="print-run"') < editable, 'Print all is not behind run.editable');
});

test('the dialog shows the API page in a frame that runs nothing, in the reader’s language, one copy', async () => {
  const fake = fakeSource();
  const m = await mount({ kind: 'one', runId: 'run-1', payslipId: 'slip-1', label: 'Asha Rao' }, fake);
  const dialog = doc$('[data-dialog="payslip-print"]');
  assert.ok(dialog, 'opens as a dialog');
  assert.match(dialog.textContent, /Payslip · Asha Rao/);
  assert.deepEqual(fake.calls.at(-1).options, { lang: 'en', copies: 'one' });
  assert.equal(doc$('[data-dialog="payslip-print"] iframe').getAttribute('sandbox'), 'allow-same-origin allow-modals');
  assert.match(frameHtml(), /slip-1 en one/);
  await m.unmount();
});

test('language and copies re-read the page, and Print prints the frame', async () => {
  const fake = fakeSource();
  const m = await mount({ kind: 'run', runId: 'run-1', label: 'November 2026' }, fake);
  assert.match(doc$('[data-dialog="payslip-print"]').textContent, /All payslips · November 2026/);
  await click(doc$('[data-payslip-lang="hi"]'));
  await settle();
  assert.match(frameHtml(), /run run-1 hi one/);
  await click(doc$('[data-payslip-copies="both"]'));
  await settle();
  assert.match(frameHtml(), /run run-1 hi both/);

  let printed = 0;
  Object.defineProperty(doc$('[data-dialog="payslip-print"] iframe'), 'contentWindow', {
    configurable: true,
    value: { focus: noop, print: () => (printed += 1) },
  });
  await click(doc$('[data-action="payslip-print-now"]'));
  assert.equal(printed, 1);
  await m.unmount();
});

test('a refusal, a missing payslip and no connection each say their own thing; only the last two can retry', async () => {
  for (const [status, said, retry] of [
    [403, t.hr.payslipPrint.refused, false],
    [404, t.hr.payslipPrint.missing, false],
    [0, t.hr.payslipPrint.offline, true],
    [500, t.hr.payslipPrint.failed, true],
  ]) {
    const m = await mount({ kind: 'one', runId: 'run-1', payslipId: 'slip-1', label: 'Asha' }, fakeSource({ refuse: status }));
    const alert = doc$('[data-dialog="payslip-print"] [role="alert"]');
    assert.ok(alert.textContent.includes(said), `${status}`);
    assert.equal(Boolean(doc$('[data-action="payslip-print-retry"]')), retry, `${status} retry`);
    assert.equal(doc$('[data-action="payslip-print-now"]').disabled, true, 'nothing to print');
    await m.unmount();
  }
});

test('Close closes it', async () => {
  let closed = 0;
  const m = await mount({ kind: 'one', runId: 'run-1', payslipId: 'slip-1', label: 'Asha' }, fakeSource(), () => (closed += 1));
  await click(doc$('[data-action="payslip-print-close"]'));
  assert.equal(closed, 1);
  await m.unmount();
});

test('Tamil and Hindi say the new words, Tamil in Tamil script', () => {
  const en = t.hr.payslipPrint;
  for (const locale of ['ta', 'hi']) {
    const other = stringsFor(locale).hr.payslipPrint;
    for (const key of ['printOne', 'printAll', 'lead', 'refused', 'missing', 'offline', 'failed']) {
      assert.ok(other[key] && other[key] !== en[key], `${locale} ${key}`);
    }
    assert.notEqual(other.oneTitle('X'), en.oneTitle('X'));
  }
  const ta = JSON.stringify(stringsFor('ta').hr.payslipPrint);
  assert.ok(!/[\u0900-\u097F]/.test(ta), 'no Devanagari in the Tamil words');
});
