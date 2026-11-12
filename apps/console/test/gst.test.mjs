import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * GST registration (S3-WEB-09): the console's half of S3-API-19.
 *
 * Three things are held here. The GSTIN check is the API's, case for case,
 * because a console that accepts what the API refuses sends a person round a
 * loop and one that refuses what the API accepts blocks a real registration.
 * The five states and the two languages. And the controls: they follow the
 * grant the person holds on invoicing_payments - never the name of their
 * role - and what is sent is the right request, because the API is where the
 * GSTIN is finally checked.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/settings/gst',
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

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { GstScreen, gstStatus, problemText, saveFailure } = await import('../dist-test/settings/GstScreen.js');
const { GST_STATES, GST_STATE_OPTIONS, gstinCheckCharacter, gstinProblem, normaliseGstin, gstStateName } = await import(
  '../dist-test/settings/gst.js'
);
const { apiGstSource, GstError } = await import('../dist-test/settings/gst.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const dlg = (sel) => window.document.querySelector('[data-dialog="campus-gst"] ' + sel);
const noop = () => undefined;

// ------------------------------------------------------------------ data

/** A GSTIN that is valid: the first fourteen characters, and the check character they call for. */
function gstin(state, rest = 'AAATG0001A1Z') {
  const body = `${state}${rest}`;
  return body + gstinCheckCharacter(body + '0');
}
/** One digit of the numeric part changed: still shaped like a GSTIN, no longer checksummed. */
const mistype = (g) => g.slice(0, 7) + (g[7] === "1" ? "2" : "1") + g.slice(8);
const TN = gstin('33');
const MH = gstin('27', 'BBBPK1234C1Z');

const campus = (over = {}) => ({
  branchId: 'branch-main',
  code: 'MAIN',
  name: 'Anna Nagar Campus',
  gstin: null,
  stateCode: null,
  effectiveGstin: TN,
  effectiveStateCode: '33',
  effectiveStateName: 'Tamil Nadu',
  canInvoiceTaxable: true,
  ...over,
});
const NORTH = campus({
  branchId: 'branch-north',
  code: 'NORTH',
  name: 'Mogappair Campus',
  stateCode: '27',
  effectiveGstin: null,
  effectiveStateCode: '27',
  effectiveStateName: 'Maharashtra',
  canInvoiceTaxable: false,
});
const REGISTERED = {
  school: { gstin: TN, stateCode: '33', stateName: 'Tamil Nadu' },
  campuses: [campus(), NORTH],
};
const UNREGISTERED = {
  school: { gstin: null, stateCode: null, stateName: null },
  campuses: [campus({ effectiveGstin: null, effectiveStateCode: null, effectiveStateName: null, canInvoiceTaxable: false })],
};

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource({ read = REGISTERED, setSchool, setCampus } = {}) {
  const calls = { read: 0, school: [], campus: [] };
  return {
    calls,
    async read() {
      calls.read += 1;
      if (read instanceof Error) throw read;
      return read;
    },
    async setSchool(draft) {
      calls.school.push(draft);
      if (setSchool instanceof Error) throw setSchool;
      return setSchool ?? read;
    },
    async setCampus(id, draft) {
      calls.campus.push([id, draft]);
      if (setCampus instanceof Error) throw setCampus;
      return setCampus ?? read;
    },
  };
}

/** Long enough for a Framer Motion exit (150ms) to finish and the next element to mount. */
const settleMotion = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 260));
  });

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 40));
  });

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(GstScreen, { source }));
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
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    container,
    $,
    text: () => container.textContent,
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
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await settleMotion();
}

const blur = (el) =>
  act(async () => {
    el.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  });
  await settleMotion();

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const ADMIN = [{ key: 'invoicing_payments', level: 'A' }];
const READER = [{ key: 'invoicing_payments', level: 'R' }];

// ------------------------------------------------- the check is the API's

test('the state list is the API’s, code for code and name for name', () => {
  const api = readFileSync(join(HERE, '..', '..', '..', 'services', 'api', 'src', 'tax', 'gstin.ts'), 'utf8');
  const block = api.slice(api.indexOf('GST_STATES'), api.indexOf('});', api.indexOf('GST_STATES')));
  const theirs = Object.fromEntries([...block.matchAll(/'(\d{2})':\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual({ ...GST_STATES }, theirs);
  assert.equal(GST_STATE_OPTIONS.length, Object.keys(theirs).length);
  assert.equal(gstStateName('25'), null, '25 was merged into 26 and issues no GSTIN');
  assert.equal(gstStateName(null), null);
});

test('a valid GSTIN passes, whatever the case and the spaces it was typed with', () => {
  assert.equal(gstinProblem(TN), null);
  assert.equal(gstinProblem(MH), null);
  assert.equal(normaliseGstin(` ${TN.slice(0, 5).toLowerCase()} ${TN.slice(5)}\t`), TN);
});

test('the four mistakes are told apart, in the API’s order', () => {
  assert.deepEqual(gstinProblem(TN.slice(0, 14)), { kind: 'length', length: 14 });
  assert.deepEqual(gstinProblem(''), { kind: 'length', length: 0 });
  assert.deepEqual(gstinProblem(`${TN}X`), { kind: 'length', length: 16 });
  // A PAN typed into the wrong box: the right length, the wrong shape.
  assert.deepEqual(gstinProblem('AAATG0001A00000'), { kind: 'shape' });
  assert.deepEqual(gstinProblem(TN.replace('Z', 'Y')), { kind: 'shape' }, 'the fourteenth character is Z');
  // State 25 is shaped like a GSTIN and is not a place.
  assert.deepEqual(gstinProblem(gstin('25')), { kind: 'state', code: '25' });
  // One character mistyped: the check character no longer fits.
  const wrong = mistype(TN);
  assert.deepEqual(gstinProblem(wrong), { kind: 'check' });
});

test('the check character is the standard checksum and a wrong one is always caught', () => {
  assert.throws(() => gstinCheckCharacter('33AAATG0001A1!'), RangeError);
  for (const state of ['01', '19', '24', '33', '37', '97']) {
    const ok = gstin(state);
    assert.equal(gstinProblem(ok), null, ok);
    const other = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.replace(ok[14], '')[0];
    assert.deepEqual(gstinProblem(ok.slice(0, 14) + other), { kind: 'check' });
  }
});

test('the English sentences are the API’s, word for word', () => {
  const api = readFileSync(join(HERE, '..', '..', '..', 'services', 'api', 'src', 'tax', 'gstin.ts'), 'utf8');
  const flat = api.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ');
  for (const sentence of [t.gst.problems.shape, t.gst.problems.check]) {
    assert.ok(flat.includes(sentence), sentence);
  }
  assert.ok(flat.includes('A GSTIN is 15 characters; that is ${gstin.length}.'));
  assert.equal(t.gst.problems.length(14), 'A GSTIN is 15 characters; that is 14.');
  assert.equal(t.gst.problems.state('25'), '25 is not a GST state code.');
  assert.equal(problemText(t, { kind: 'state', code: '25' }), '25 is not a GST state code.');
});

test('the check never says what the check character should have been', () => {
  for (const locale of ['en', 'hi']) {
    const s = stringsFor(locale).gst.problems;
    assert.ok(!/should be|चाहिए था/.test(s.check));
  }
});

// ------------------------------------------------------- the five states

test('loading: the skeleton mirrors the two cards, and nothing is offered yet', async () => {
  let release;
  const source = { ...fakeSource(), read: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: ADMIN });
  assert.ok($('[data-part="skeleton"]') ?? $('[aria-busy="true"]') ?? $('[data-state="loading"]'), 'a skeleton is drawn');
  assert.equal($('[data-panel="school"]'), null);
  assert.equal($('[data-action="save-school"]'), null);
  await act(async () => release(REGISTERED));
  await settle();
  assert.ok($('[data-panel="school"]'));
  await unmount();
});

test('ready: the school’s GSTIN and each campus’s, with whether it can invoice', async () => {
  const { $, container, unmount } = await mount(fakeSource(), { modules: ADMIN });
  assert.equal($('#school-gstin').value, TN);
  assert.equal($('#school-state').dataset.value, '33');
  const rows = [...container.querySelectorAll('[data-part="campus"]')];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelector('[data-part="effective-gstin"]').textContent, TN);
  assert.match(rows[0].querySelector('[data-part="effective-state"]').textContent, /33 · Tamil Nadu/);
  assert.equal(rows[0].querySelector('[data-part="can-invoice"]').textContent, t.gst.canInvoice);
  assert.equal(rows[1].querySelector('[data-part="effective-gstin"]').textContent, '—');
  assert.equal(rows[1].querySelector('[data-part="can-invoice"]').textContent, t.gst.cannotInvoice);
  assert.equal($('[data-part="not-registered"]'), null);
  await unmount();
});

test('a school with no GSTIN is told what that costs, and can still record one', async () => {
  const { $, unmount } = await mount(fakeSource({ read: UNREGISTERED }), { modules: ADMIN });
  assert.equal($('#school-gstin').value, '');
  assert.equal($('[data-part="not-registered"]').textContent, t.gst.notRegistered);
  assert.equal($('[data-action="save-school"]').disabled, true, 'nothing to save yet');
  await unmount();
});

test('empty: no campuses reached says so, and Refresh asks again', async () => {
  const source = fakeSource({ read: { school: REGISTERED.school, campuses: [] } });
  const { container, text, unmount } = await mount(source, { modules: ADMIN });
  assert.match(text(), new RegExp(t.gst.empty));
  assert.match(text(), new RegExp(t.gst.emptyLead));
  assert.equal(source.calls.read, 1);
  const refresh = [...container.querySelectorAll('button')].find((b) => b.textContent === t.gst.refresh);
  await click(refresh);
  await settle();
  assert.equal(source.calls.read, 2);
  await unmount();
});

test('error: a failed read says nothing was saved and Try again reads again', async () => {
  const source = fakeSource({ read: new GstError(500) });
  const { container, text, unmount } = await mount(source, { modules: ADMIN });
  assert.match(text(), new RegExp(t.gst.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal(container.querySelector('[data-panel="school"]'), null);
  const retry = [...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry);
  await click(retry);
  await settle();
  assert.equal(source.calls.read, 2);
  await unmount();
});

test('no permission: a 403 is the no-permission state, with the role named only to explain', async () => {
  const { text, $, unmount } = await mount(fakeSource({ read: new GstError(403) }), { modules: READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.gst.module)));
  assert.equal($('[data-panel="school"]'), null);
  assert.equal($('[data-action="save-school"]'), null);
  await unmount();
});

test('offline: with nothing loaded it is the error state; with the page loaded, a banner over what we had', async () => {
  online = false;
  const failed = await mount(fakeSource({ read: new GstError(0) }), { modules: ADMIN });
  assert.match(failed.text(), new RegExp(t.gst.offline));
  await failed.unmount();

  // Loaded, then the connection drops: content stays, the banner appears, writes are not offered.
  online = true;
  const { $, container, unmount } = await mount(fakeSource(), { modules: ADMIN });
  assert.equal($('[data-state="offline"]'), null);
  assert.equal($('#school-gstin').disabled, false);
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.equal($('#school-gstin').value, TN, 'what we had is still on screen');
  assert.equal($('#school-gstin').disabled, true);
  assert.equal($('[data-action="save-school"]'), null, 'no Save while offline');
  assert.equal($('[data-part="offline-write"]').textContent, t.gst.offlineWrite);
  assert.equal(container.querySelector('[data-action="edit-campus"]'), null);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.equal($('#school-gstin').disabled, false);
  await unmount();
});

test('gstStatus: which state each situation is in', () => {
  const base = { t, registration: null, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(gstStatus(base).kind, 'loading');
  assert.equal(gstStatus({ ...base, registration: REGISTERED }).kind, 'ready');
  assert.equal(gstStatus({ ...base, registration: { ...REGISTERED, campuses: [] } }).kind, 'empty');
  assert.equal(gstStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(gstStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(gstStatus({ ...base, failure: 0, offline: true }).what, t.gst.offline);
  assert.equal(gstStatus({ ...base, failure: 500, offline: false }).what, t.gst.failed);
  assert.equal(gstStatus({ ...base, failure: 500 }).wrote, 'nothing');
});

// --------------------------------------------- the grant decides, not a role

test('a reader (R) sees the registration and is offered nothing that writes', async () => {
  const { $, container, text, unmount } = await mount(fakeSource(), {
    modules: READER,
    // A principal by name: the screen must not care.
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'school_admin'] } },
  });
  assert.equal($('#school-gstin').value, TN);
  assert.equal($('#school-gstin').disabled, true);
  assert.equal($('[data-action="save-school"]'), null);
  assert.equal(container.querySelector('[data-action="edit-campus"]'), null);
  assert.match(text(), new RegExp(t.gst.readOnly));
  await unmount();
});

test('W is not enough: the API wants A, and so does the screen', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: [{ key: 'invoicing_payments', level: 'W' }] });
  assert.equal($('[data-action="save-school"]'), null);
  await unmount();
});

test('a person with A is offered the controls whatever their roles are called', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ADMIN, ctx: { user: { id: 'u', name: 'Ravi', roles: ['librarian'] } } });
  assert.ok($('[data-action="save-school"]'));
  assert.equal($('[data-part="read-only"]'), null);
  await unmount();
});

test('the screen carries no role names: permissions are rows', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'settings', 'GstScreen.tsx'), 'utf8');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('the route and the rail agree on the module the API reads', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/settings/gst');
  assert.ok(item, 'in the rail');
  assert.equal(item.module, 'invoicing_payments');
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/settings\/gst'/);
  assert.match(routes, /<Gated path="\/settings\/gst">/);
});

// ------------------------------------------------------------- validation

test('typing a bad GSTIN shows the API’s sentence for it and keeps Save off', async () => {
  const source = fakeSource({ read: UNREGISTERED });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  const input = $('#school-gstin');

  await type(input, '33AAATG0001A1Z');
  assert.equal($('[data-part="problem"]'), null, 'not nagging before the field is left');
  await blur(input);
  assert.equal($('[data-part="problem"]').textContent, 'A GSTIN is 15 characters; that is 14.');
  assert.equal($('[data-action="save-school"]').disabled, true);

  await type(input, gstin('25'));
  assert.equal($('[data-part="problem"]').textContent, '25 is not a GST state code.');

  const wrong = mistype(TN);
  await type(input, wrong);
  assert.equal($('[data-part="problem"]').textContent, t.gst.problems.check);

  await type(input, 'AAATG0001A00000');
  assert.equal($('[data-part="problem"]').textContent, t.gst.problems.shape);

  await submit($('[data-panel="school"] form'));
  assert.equal(source.calls.school.length, 0, 'a bad GSTIN never reaches the API');

  await type(input, TN.toLowerCase());
  assert.equal($('[data-part="problem"]'), null);
  assert.equal($('#school-state').dataset.value, '33', 'the state is read from the GSTIN');
  assert.equal($('#school-state').disabled, true);
  assert.equal($('[data-action="save-school"]').disabled, false);
  await unmount();
});

// ----------------------------------------------------------------- saving

test('saving the school sends the normalised GSTIN, and no state: the API reads it from the GSTIN', async () => {
  const saved = { ...REGISTERED, school: { gstin: MH, stateCode: '27', stateName: 'Maharashtra' } };
  const source = fakeSource({ setSchool: saved });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await type($('#school-gstin'), ` ${MH.slice(0, 7).toLowerCase()} ${MH.slice(7)} `);
  await submit($('[data-panel="school"] form'));
  await settle();
  assert.deepEqual(source.calls.school, [{ gstin: MH }]);
  assert.equal($('[data-part="saved"]').textContent, t.gst.saved);
  assert.equal($('#school-gstin').value, MH, 'the screen follows what the API returned');
  assert.equal($('#school-state').dataset.value, '27');
  await unmount();
});

test('clearing the GSTIN records only where the school is', async () => {
  const source = fakeSource({ setSchool: UNREGISTERED });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await type($('#school-gstin'), '');
  await pickByValue(window, act, $('#school-state'), '29');
  await submit($('[data-panel="school"] form'));
  await settle();
  assert.deepEqual(source.calls.school, [{ gstin: null, stateCode: '29' }]);
  await unmount();
});

test('a 422 from the API is shown in the API’s own words, and nothing is claimed saved', async () => {
  const said = 'That GSTIN’s check character does not match the rest of it.';
  const source = fakeSource({ setSchool: new GstError(422, said) });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await type($('#school-gstin'), MH);
  await submit($('[data-panel="school"] form'));
  await settle();
  assert.equal($('[data-part="save-error"]').textContent, said);
  assert.equal($('[data-part="saved"]'), null);
  assert.equal($('[data-action="save-school"]').disabled, false, 'free to correct and try again');
  await unmount();
});

test('a 403 on save, a network failure and a silent 500 each say something true', async () => {
  assert.equal(saveFailure(t, new GstError(403, 'The caller acts for a campus, not the school.')), 'The caller acts for a campus, not the school.');
  assert.equal(saveFailure(t, new GstError(0)), t.gst.offlineWrite);
  assert.equal(saveFailure(t, new GstError(500)), t.gst.saveFailed);
  assert.equal(saveFailure(t, new Error('boom')), t.gst.saveFailed);

  const source = fakeSource({ setSchool: new GstError(500) });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await type($('#school-gstin'), MH);
  await submit($('[data-panel="school"] form'));
  await settle();
  assert.equal($('[data-part="save-error"]').textContent, t.gst.saveFailed);
  assert.match(t.gst.saveFailed, /Nothing changed/);
  await unmount();
});

test('a campus registered separately: edit, save, and what is sent is that campus and that GSTIN', async () => {
  const source = fakeSource({ setCampus: REGISTERED });
  const { $, container, unmount } = await mount(source, { modules: ADMIN });
  const north = container.querySelector('[data-campus="branch-north"]');
  assert.equal(north.querySelector('form'), null, 'closed until asked for');
  await click(north.querySelector('[data-action="edit-campus"]'));
  await settle();
  assert.ok(dlg('form').closest('[role="dialog"]'), 'the editor opens in a dialog');
  assert.equal(north.querySelector('form'), null, 'not inside the campus row');
  const input = dlg('input');
  assert.equal(input.value, '');
  assert.match(dlg('[data-slot="select-trigger"]').textContent, /27/, 'the campus state shows as chosen');
  await type(input, MH);
  await submit(dlg('form'));
  await settle();
  assert.deepEqual(source.calls.campus, [['branch-north', { gstin: MH }]]);
  assert.equal(source.calls.school.length, 0);
  assert.ok(dlg('[data-part="saved"]'));
  await unmount();
});

test('"Use the school’s" returns a campus to the school’s registration with both fields null', async () => {
  const source = fakeSource({ setCampus: REGISTERED });
  const { container, unmount } = await mount(source, { modules: ADMIN });
  const north = container.querySelector('[data-campus="branch-north"]');
  await click(north.querySelector('[data-action="edit-campus"]'));
  await settle();
  await click(dlg('[data-action="use-schools"]'));
  await settle();
  assert.deepEqual(source.calls.campus, [['branch-north', { gstin: null, stateCode: null }]]);
  await unmount();
});

test('a campus that is already the school’s offers no way back to it', async () => {
  const { container, unmount } = await mount(fakeSource(), { modules: ADMIN });
  const main = container.querySelector('[data-campus="branch-main"]');
  await click(main.querySelector('[data-action="edit-campus"]'));
  await settle();
  assert.equal(dlg('[data-action="use-schools"]'), null);
  await unmount();
});

test('a campus refused by the API (another state’s GSTIN) shows why, beside the control', async () => {
  const said = 'That GSTIN is from state 27, not 33.';
  const source = fakeSource({ setCampus: new GstError(422, said) });
  const { container, unmount } = await mount(source, { modules: ADMIN });
  const main = container.querySelector('[data-campus="branch-main"]');
  await click(main.querySelector('[data-action="edit-campus"]'));
  await settle();
  await type(dlg('input'), MH);
  await submit(dlg('form'));
  await settle();
  assert.equal(dlg('[data-part="save-error"]').textContent, said);
  await unmount();
});

// ------------------------------------------------------------ the source

test('the API source: reads once, writes the right verbs, and carries the API’s sentence', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 400 ? body : undefined,
    error: status >= 400 ? body : undefined,
    response: { ok: status < 400, status },
  });
  let next = reply(200, REGISTERED);
  const client = {
    GET: async (path) => (seen.push(['GET', path]), next),
    PUT: async (path, init) => (seen.push(['PUT', path, init.params?.path?.branchId, init.body]), next),
  };
  const source = apiGstSource(client);
  assert.deepEqual(await source.read(), REGISTERED);
  await source.setSchool({ gstin: TN });
  await source.setCampus('branch-north', { gstin: null, stateCode: null });
  assert.deepEqual(seen, [
    ['GET', '/v1/settings/gst'],
    ['PUT', '/v1/settings/gst', undefined, { gstin: TN }],
    ['PUT', '/v1/settings/gst/campuses/{branchId}', 'branch-north', { gstin: null, stateCode: null }],
  ]);

  next = reply(422, { message: ['Not a GSTIN', 'Try again'] });
  await assert.rejects(source.setSchool({ gstin: 'x' }), (e) => e instanceof GstError && e.status === 422 && e.said === 'Not a GSTIN. Try again');
  next = reply(403, {});
  await assert.rejects(source.read(), (e) => e instanceof GstError && e.status === 403);
  const down = apiGstSource({ GET: async () => Promise.reject(new TypeError('fetch failed')), PUT: noop });
  await assert.rejects(down.read(), (e) => e instanceof GstError && e.status === 0);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the whole screen is in Hindi, including the sentence for a mistake', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource({ read: UNREGISTERED }), { modules: ADMIN, locale: 'hi' });
  assert.match(text(), new RegExp(hi.gst.title));
  assert.match(text(), new RegExp(hi.gst.notRegistered));
  await type($('#school-gstin'), '33AAATG');
  await blur($('#school-gstin'));
  assert.equal($('[data-part="problem"]').textContent, hi.gst.problems.length(7));
  assert.match($('[data-part="problem"]').textContent, /[ऀ-ॿ]/);
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').gst;
  const hi = stringsFor('hi').gst;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'gst');
  assert.match(hi.title, /[ऀ-ॿ]/);
  assert.match(stringsFor('hi').nav.items['GST registration'], /[ऀ-ॿ]/);
  assert.equal(stringsFor('en').nav.items['GST registration'], 'GST registration');
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'settings', 'GstScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|setTimeout\(|requestAnimationFrame/.test(src));
});
