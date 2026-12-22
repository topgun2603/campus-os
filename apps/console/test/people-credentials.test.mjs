import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Reset password, Disable / Enable and the sign-in to hand over (S4-WEB-65), and
 * Change my password in the profile menu, against fake sources that record what
 * they were asked.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/governance/people', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const copied = [];
Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PeopleScreen } = await import('../dist-test/roles/PeopleScreen.js');
const { PeopleError, platformSchoolPeopleSource } = await import('../dist-test/roles/people.source.js');
const { ProfileMenu, sayPasswordError } = await import('../dist-test/shell/ProfileMenu.js');
const { PasswordError } = await import('../dist-test/auth/change-password.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const en = stringsFor('en');
const hi = stringsFor('hi');
const t = en.people;
const noop = () => undefined;
const doc = window.document;
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
const press = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const d = (sel) => doc.querySelector(sel);
const dAll = (sel) => [...doc.querySelectorAll(sel)];
const dialog = (name) => d(`[data-dialog="${name}"]`);

async function mount(element, { locale, level, key = 'roles_audit' } = {}) {
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  const spoken = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  const screen = level
    ? h(ModulesProvider, { value: { modules: [{ key, level }], claudeAddon: null, signOut: noop, reload: noop } }, spoken)
    : spoken;
  await act(async () => { root.render(h(TenantProvider, { value: tenant() }, screen)); });
  await settle();
  return { container, q: (s) => container.querySelector(s), all: (s) => [...container.querySelectorAll(s)], unmount: () => act(async () => root.unmount()) };
}

const person = (over = {}) => ({
  userId: 'u1', name: 'Asha Menon', phone: null, email: 'asha@school.test', status: 'active', lastSignInAt: null, staffId: null, grants: [], ...over,
});
const ME = person({ userId: 'user-principal', name: 'Lakshmi Raghavan', email: 'lakshmi@school.test' });
const OFF = person({ userId: 'u3', name: 'Dev Rao', email: 'dev@school.test', status: 'disabled' });

function fake({ people = [person(), ME, OFF], resetErr, disableErr, enableErr, created } = {}) {
  const calls = { reset: [], disable: [], enable: [], create: [] };
  let list = people;
  return {
    calls,
    source: {
      async list() { return { items: list, nextCursor: null }; },
      async grantableRoles() { return []; },
      async classes() { return []; },
      async create(body) {
        calls.create.push(body);
        return created ?? { ...person({ userId: 'u9', name: body.name, email: body.email ?? null }), temporaryPassword: body.email ? 'Tmp-Pass-1234' : null };
      },
      async update(userId) { return person({ userId }); },
      async resetPassword(userId) {
        calls.reset.push(userId);
        if (resetErr) throw resetErr;
        return { temporaryPassword: 'Reset-Pass-9876', login: 'asha@school.test' };
      },
      async disable(userId) {
        calls.disable.push(userId);
        if (disableErr) throw disableErr;
        list = list.map((p) => (p.userId === userId ? { ...p, status: 'disabled' } : p));
        return list.find((p) => p.userId === userId);
      },
      async enable(userId) {
        calls.enable.push(userId);
        if (enableErr) throw enableErr;
        list = list.map((p) => (p.userId === userId ? { ...p, status: 'active' } : p));
        return list.find((p) => p.userId === userId);
      },
      async grant() { throw new Error('unused'); },
      async revoke() {},
    },
  };
}

const card = (view, id) => view.q(`[data-person="${id}"]`);
// The buttons are on the card itself: no menu to open.
const openMenu = async () => {};

// ----------------------------------------------------------- reset password

test('reset: the menu opens a confirm, the POST follows, and the handover shows with copy buttons', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="reset-password"]'));
  await settle();
  assert.ok(dialog('reset-password'));
  assert.match(dialog('reset-password').textContent, /Reset the password for Asha Menon\?/);
  assert.match(dialog('reset-password').textContent, /signed out of every device/);
  assert.deepEqual(f.calls.reset, []);
  await click(d('[data-part="confirm-reset"]'));
  await settle();
  assert.deepEqual(f.calls.reset, ['u1']);
  const dlg = dialog('reset-password');
  assert.ok(dlg.querySelector('[data-part="handover"]'));
  assert.equal(dlg.querySelector('[data-handover="password"] [data-part="handover-value"]').textContent, 'Reset-Pass-9876');
  assert.equal(dlg.querySelector('[data-handover="login"] [data-part="handover-value"]').textContent, 'asha@school.test');
  assert.equal(dlg.querySelector('[data-handover="code"] [data-part="handover-value"]').textContent, 'greenwood-public');
  assert.equal(dlg.querySelector('[data-handover="address"] [data-part="handover-value"]').textContent, 'http://localhost');
  assert.equal(dlg.querySelectorAll('[data-part="copy"]').length, 4);
  assert.match(dlg.textContent, /You will not see this password again/);
  copied.length = 0;
  await click(dlg.querySelector('[data-handover="password"] [data-part="copy"]'));
  assert.deepEqual(copied, ['Reset-Pass-9876']);
  await click(dlg.querySelector('[data-part="copy-all"]'));
  assert.equal(
    copied[1],
    'Realtime Schools sign-in for Asha Menon: http://localhost · School code greenwood-public · asha@school.test · Temporary password Reset-Pass-9876 — change it after signing in.',
  );
  await click(dlg.querySelector('[data-part="handover-done"]'));
  await settle();
  assert.equal(dialog('reset-password'), null);
  await view.unmount();
});

test('reset: no_email and above_your_own are sentences, and nothing is shown as done', async () => {
  const f = fake({ resetErr: new PeopleError(422, 'no_email') });
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="reset-password"]'));
  await click(d('[data-part="confirm-reset"]'));
  await settle();
  assert.equal(d('[data-part="problem"]').textContent, t.errors.no_email);
  assert.equal(dialog('reset-password').querySelector('[data-part="handover"]'), null);
  await view.unmount();
  const g = fake({ resetErr: new PeopleError(403, 'above_your_own') });
  const view2 = await mount(h(PeopleScreen, { source: g.source }));
  await openMenu(view2, 'u1');
  await click(card(view2, "u1").querySelector('[data-part="reset-password"]'));
  await click(d('[data-part="confirm-reset"]'));
  await settle();
  assert.equal(d('[data-part="problem"]').textContent, t.errors.above_your_own);
  await view2.unmount();
});

test('reset: a person with no email says so up front and the button is off', async () => {
  const f = fake({ people: [person({ email: null, phone: '+919876543210' })] });
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="reset-password"]'));
  await settle();
  assert.equal(d('[data-part="problem"]').textContent, t.resetNoEmail);
  assert.equal(d('[data-part="confirm-reset"]').disabled, true);
  assert.deepEqual(f.calls.reset, []);
  await view.unmount();
});

// ------------------------------------------------------- disable and enable

test('disable: a confirm that names them, one POST, then the card is muted with a Disabled badge and Enable', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  assert.equal(card(view, 'u1').querySelector('[data-part="disabled-badge"]'), null);
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="disable-login"]'));
  await settle();
  assert.match(dialog('switch-login').textContent, /Disable the login for Asha Menon\?/);
  assert.deepEqual(f.calls.disable, []);
  await click(d('[data-part="confirm-disable"]'));
  await settle();
  assert.deepEqual(f.calls.disable, ['u1']);
  assert.equal(dialog('switch-login'), null);
  assert.ok(card(view, 'u1').querySelector('[data-part="disabled-badge"]'));
  assert.ok(card(view, 'u1').querySelector('[data-status="disabled"]'));
  assert.ok(card(view, 'u1').querySelector('[data-part="enable-login"]'));
  assert.equal(card(view, 'u1').querySelector('[data-part="reset-password"]'), null);
  assert.match(view.q('[data-part="people-message"]').textContent, /Asha Menon can no longer sign in/);
  await view.unmount();
});

test('enable: the button on a disabled card confirms, POSTs and the badge goes', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  assert.ok(card(view, 'u3').querySelector('[data-part="disabled-badge"]'));
  await click(card(view, 'u3').querySelector('[data-part="enable-login"]'));
  await settle();
  await click(d('[data-part="confirm-enable"]'));
  await settle();
  assert.deepEqual(f.calls.enable, ['u3']);
  assert.equal(card(view, 'u3').querySelector('[data-part="disabled-badge"]'), null);
  await view.unmount();
});

test('disable: last_admin and not_yourself read as sentences and the dialog stays open', async () => {
  const f = fake({ disableErr: new PeopleError(409, 'last_admin') });
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="disable-login"]'));
  await click(d('[data-part="confirm-disable"]'));
  await settle();
  assert.equal(d('[data-part="problem"]').textContent, t.errors.last_admin);
  assert.ok(dialog('switch-login'));
  assert.equal(card(view, 'u1').querySelector('[data-part="disabled-badge"]'), null);
  await view.unmount();
  const g = fake({ disableErr: new PeopleError(403, 'not_yourself') });
  const view2 = await mount(h(PeopleScreen, { source: g.source }));
  await openMenu(view2, 'u1');
  await click(card(view2, "u1").querySelector('[data-part="disable-login"]'));
  await click(d('[data-part="confirm-disable"]'));
  await settle();
  assert.equal(d('[data-part="problem"]').textContent, t.errors.not_yourself);
  await view2.unmount();
});

test('your own card has no reset or disable, and a disabled card has no reset', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  assert.equal(card(view, 'user-principal').querySelector('[data-part="reset-password"]'), null);
  assert.equal(card(view, 'user-principal').querySelector('[data-part="enable-login"]'), null);
  assert.ok(card(view, 'u1').querySelector('[data-part="reset-password"]'));
  assert.equal(card(view, 'u3').querySelector('[data-part="reset-password"]'), null);
  await view.unmount();
});

test('read-only viewers see none of the new buttons', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }), { level: 'R' });
  assert.ok(view.q('[data-part="people-list"]'));
  assert.equal(view.q('[data-part="reset-password"]'), null);
  assert.equal(view.q('[data-part="enable-login"]'), null);
  assert.ok(view.q('[data-part="disabled-badge"]'));
  await view.unmount();
});

// ------------------------------------------------------- add by email

test('add by email: the dialog turns into the handover instead of closing', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await click(view.q('[data-part="add-login"]'));
  await settle();
  await type(d('[data-dialog="add-login"] [data-field="name"]'), 'Meena Iyer');
  await type(d('[data-dialog="add-login"] [data-field="email"]'), 'meena@school.test');
  await click(d('[data-part="submit-add"]'));
  await settle();
  const dlg = dialog('add-login');
  assert.ok(dlg, 'still open');
  assert.equal(dlg.querySelector('[data-handover="password"] [data-part="handover-value"]').textContent, 'Tmp-Pass-1234');
  assert.equal(dlg.querySelector('[data-handover="login"] [data-part="handover-value"]').textContent, 'meena@school.test');
  assert.match(dlg.textContent, /Sign-in for Meena Iyer/);
  assert.match(view.q('[data-part="people-message"]').textContent, /Meena Iyer/);
  await click(dlg.querySelector('[data-part="handover-done"]'));
  await settle();
  assert.equal(dialog('add-login'), null);
  await view.unmount();
});

test('add by mobile only: no password was made, so the dialog closes as before', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }));
  await click(view.q('[data-part="add-login"]'));
  await type(d('[data-dialog="add-login"] [data-field="name"]'), 'Ravi Kumar');
  await type(d('[data-dialog="add-login"] [data-field="phone"]'), '+919876543210');
  await click(d('[data-part="submit-add"]'));
  await settle();
  assert.equal(dialog('add-login'), null);
  await view.unmount();
});

// ------------------------------------------------------------------ platform

test('platform: the new calls go to the platform paths and the handover uses the school code and address passed in', async () => {
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetcher = async (path, init = {}) => {
    calls.push({ path, method: init.method ?? 'GET' });
    if (path.endsWith('/password-reset')) return json({ temporaryPassword: 'Plat-Pass-1', login: 'asha@school.test' });
    if (path.endsWith('/disable')) return json(person({ status: 'disabled' }));
    if (path.endsWith('/enable')) return json(person());
    return json({ items: [person()], nextCursor: null });
  };
  const source = platformSchoolPeopleSource(fetcher, 's-1');
  const view = await mount(h(PeopleScreen, { source, mayWrite: true, signIn: { address: 'https://campus-erp.example.com', code: 'lotus-valley' } }));
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="reset-password"]'));
  await click(d('[data-part="confirm-reset"]'));
  await settle();
  assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/platform/schools/s-1/people/u1/password-reset'));
  const dlg = dialog('reset-password');
  assert.equal(dlg.querySelector('[data-handover="code"] [data-part="handover-value"]').textContent, 'lotus-valley');
  assert.equal(dlg.querySelector('[data-handover="address"] [data-part="handover-value"]').textContent, 'https://campus-erp.example.com');
  await click(dlg.querySelector('[data-part="handover-done"]'));
  await settle();
  await openMenu(view, 'u1');
  await click(card(view, "u1").querySelector('[data-part="disable-login"]'));
  await click(d('[data-part="confirm-disable"]'));
  await settle();
  assert.ok(calls.some((c) => c.method === 'POST' && c.path === '/v1/platform/schools/s-1/people/u1/disable'));
  assert.ok(calls.every((c) => !c.path.startsWith('/v1/people')));
  await view.unmount();
});

test('the source posts to the school paths too', async () => {
  const { apiPeopleSource } = await import('../dist-test/roles/people.source.js');
  const calls = [];
  const fetcher = async (path, init = {}) => {
    calls.push({ path, method: init.method });
    return new Response(JSON.stringify({ temporaryPassword: 'x', login: 'a@b.c' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const s = apiPeopleSource(fetcher);
  await s.resetPassword('u 1');
  await s.disable('u1');
  await s.enable('u1');
  assert.deepEqual(calls, [
    { path: '/v1/people/u%201/password-reset', method: 'POST' },
    { path: '/v1/people/u1/disable', method: 'POST' },
    { path: '/v1/people/u1/enable', method: 'POST' },
  ]);
});

// ------------------------------------------------------------------- Hindi

test('Hindi: the menu, the confirm and the handover are all in Hindi', async () => {
  const f = fake();
  const view = await mount(h(PeopleScreen, { source: f.source }), { locale: 'hi' });
  const p = hi.people;
  assert.notEqual(p.resetPassword, t.resetPassword);
  await openMenu(view, 'u1');
  assert.equal(card(view, "u1").querySelector('[data-part="reset-password"]').textContent, p.resetPassword);
  assert.equal(card(view, "u1").querySelector('[data-part="disable-login"]').textContent, p.disableLogin);
  await click(card(view, "u1").querySelector('[data-part="reset-password"]'));
  await settle();
  assert.match(dialog('reset-password').textContent, new RegExp(p.resetTitle('Asha Menon')));
  await click(d('[data-part="confirm-reset"]'));
  await settle();
  const dlg = dialog('reset-password');
  assert.match(dlg.textContent, new RegExp(p.handoverOnce));
  assert.match(dlg.textContent, new RegExp(p.handoverPassword));
  assert.equal(dlg.querySelector('[data-part="copy"]').textContent, p.copy);
  assert.equal(p.errors.no_email.includes('ईमेल'), true);
  assert.equal(hi.shell.password.errors.wrong_current.includes('पासवर्ड'), true);
  await view.unmount();
});

// -------------------------------------------------------- change my password

async function openChange(change, opts) {
  const view = await mount(h(ProfileMenu, { changePassword: change }), opts);
  await press(view.q('.profile-trigger'));
  await settle();
  await click(d('[data-part="change-password"]'));
  await settle(320);
  return view;
}
const fill = async ({ current, next, again }) => {
  if (current !== undefined) await type(d('[data-field="current"]'), current);
  if (next !== undefined) await type(d('[data-field="next"]'), next);
  if (again !== undefined) await type(d('[data-field="confirm"]'), again);
};

test('change password: too short, mismatch and same are sentences and nothing is sent', async () => {
  const sent = [];
  const view = await openChange(async (body) => { sent.push(body); });
  const p = en.shell.password;
  assert.ok(dialog('change-password'));
  assert.match(dialog('change-password').textContent, /Leave blank if you have never set a password/);
  await fill({ current: 'old-password-1', next: 'short', again: 'short' });
  await click(d('[data-part="submit-password"]'));
  assert.equal(d('[data-part="problem"]').textContent, p.errors.too_short);
  await fill({ next: 'a-long-new-password', again: 'a-different-one-1' });
  await click(d('[data-part="submit-password"]'));
  assert.equal(d('[data-part="problem"]').textContent, p.errors.mismatch);
  await fill({ current: 'a-long-new-password', again: 'a-long-new-password' });
  await click(d('[data-part="submit-password"]'));
  assert.equal(d('[data-part="problem"]').textContent, p.errors.same);
  assert.deepEqual(sent, []);
  await view.unmount();
});

test('change password: success sends current and next, and says other devices are signed out', async () => {
  const sent = [];
  const view = await openChange(async (body) => { sent.push(body); });
  await fill({ current: 'old-password-1', next: 'a-long-new-password', again: 'a-long-new-password' });
  await click(d('[data-part="submit-password"]'));
  await settle();
  assert.deepEqual(sent, [{ current: 'old-password-1', next: 'a-long-new-password' }]);
  assert.equal(d('[data-part="password-changed"]').textContent, 'Password changed. Other devices are signed out.');
  assert.equal(d('[data-field="next"]'), null);
  await click(d('[data-part="password-done"]'));
  await settle();
  assert.equal(dialog('change-password'), null);
  await view.unmount();
});

test('change password: a blank current is left out; wrong_current is a sentence and the fields stay', async () => {
  const sent = [];
  const view = await openChange(async (body) => { sent.push(body); throw new PasswordError(422, 'wrong_current'); });
  await fill({ next: 'a-long-new-password', again: 'a-long-new-password' });
  await click(d('[data-part="submit-password"]'));
  await settle();
  assert.deepEqual(sent, [{ next: 'a-long-new-password' }]);
  assert.equal(d('[data-part="problem"]').textContent, en.shell.password.errors.wrong_current);
  assert.equal(d('[data-field="next"]').value, 'a-long-new-password');
  await view.unmount();
});

test('change password: refusals and offline map to sentences', () => {
  const p = en.shell.password;
  assert.equal(sayPasswordError(new PasswordError(422, 'wrong_current'), p), p.errors.wrong_current);
  assert.equal(sayPasswordError(new PasswordError(422, 'too_short'), p), p.errors.too_short);
  assert.equal(sayPasswordError(new PasswordError(422, 'same'), p), p.errors.same);
  assert.equal(sayPasswordError(new PasswordError(0), p), p.errors.offline);
  assert.equal(sayPasswordError(new PasswordError(500), p), p.errors.generic);
});

test('change password: the dialog is in Hindi', async () => {
  const view = await openChange(async () => {}, { locale: 'hi' });
  const p = hi.shell.password;
  assert.match(dialog('change-password').textContent, new RegExp(p.title));
  assert.match(dialog('change-password').textContent, new RegExp(p.currentHint));
  await view.unmount();
});
