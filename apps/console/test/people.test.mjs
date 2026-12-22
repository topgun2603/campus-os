import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * People and access (S4-WEB-61), against a fake source that records what it
 * was asked.
 *
 * What matters: all five states; role chips carry their reach; search asks the
 * source with q; a role is given with exactly the reach chosen (nothing for the
 * whole school, a campus, classes, an end date); a role the API will not let
 * this person hand on is disabled and says why; the API's refusals read as
 * sentences; removal needs a confirm; a login needs a name and a phone or an
 * email; an existing person offers to be given a role instead; Hindi is whole.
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

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PeopleScreen, sayError, reachText, reachFrom, endOfDay } = await import('../dist-test/roles/PeopleScreen.js');
const { PeopleError } = await import('../dist-test/roles/people.source.js');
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

async function mount(source, { locale, level } = {}) {
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  const element = h(PeopleScreen, { source });
  const spoken = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  const screen = level
    ? h(ModulesProvider, { value: { modules: [{ key: 'roles_audit', level }], claudeAddon: null, signOut: noop, reload: noop } }, spoken)
    : spoken;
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

const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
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

const grant = (over = {}) => ({
  id: 'g1', roleId: 'r-teacher', roleKey: 'teacher', roleName: 'Teacher', campusId: null, campusName: null,
  classIds: [], subjectIds: [], ownSections: false, validUntil: null, grantedAt: '2026-10-01T00:00:00.000Z', ...over,
});
const person = (over = {}) => ({
  userId: 'u1', name: 'Asha Menon', phone: '+919876543210', email: 'asha@school.test', status: 'active',
  lastSignInAt: '2026-11-10T08:00:00.000Z', staffId: null, grants: [grant()], ...over,
});
const ROLES = [
  { id: 'r-teacher', key: 'teacher', name: 'Teacher', description: 'Takes attendance and marks', grantable: true, why: null },
  { id: 'r-principal', key: 'principal', name: 'Principal', description: 'Runs the school', grantable: false, why: 'Holds more than you do' },
  { id: 'r-accounts', key: 'accounts', name: 'Accounts', description: null, grantable: true, why: null },
];
const CLASSES = [
  { id: 'c1', name: 'Grade 6', branchId: 'branch-main' },
  { id: 'c2', name: 'Grade 7', branchId: 'branch-main' },
];

function fake({ people = [person(), person({ userId: 'u2', name: 'Ravi Kumar', phone: null, email: 'ravi@school.test', lastSignInAt: null, grants: [grant({ id: 'g2', roleId: 'r-accounts', roleKey: 'accounts', roleName: 'Accounts', campusId: 'branch-main', campusName: 'Anna Nagar Campus' }), grant({ id: 'g3', classIds: ['c1', 'c2'] })] })], list, grantErr, revokeErr, createErr, updateErr } = {}) {
  const calls = { list: [], grant: [], revoke: [], create: [], update: [] };
  return {
    calls,
    source: {
      async list(query) {
        calls.list.push(query);
        if (list) return list(query);
        return { items: query.q ? people.filter((p) => p.name.toLowerCase().includes(query.q.toLowerCase())) : people, nextCursor: null };
      },
      async grantableRoles() { return ROLES; },
      async classes() { return CLASSES; },
      async create(body) {
        calls.create.push(body);
        if (createErr) throw createErr;
        return person({ userId: 'u9', name: body.name });
      },
      async update(userId, body) {
        calls.update.push({ userId, body });
        if (updateErr) throw updateErr;
        return person({ userId, ...body });
      },
      async grant(userId, body) {
        calls.grant.push({ userId, body });
        if (grantErr) throw grantErr;
        return grant();
      },
      async revoke(userId, grantId) {
        calls.revoke.push({ userId, grantId });
        if (revokeErr) throw revokeErr;
      },
    },
  };
}

test('loading: a skeleton that mirrors the list', async () => {
  const f = fake({ list: () => new Promise(() => {}) });
  const view = await mount(f.source);
  assert.ok(view.q('[data-skeleton="people"]'));
  await view.unmount();
});

test('empty: no logins says so and offers the add', async () => {
  const f = fake({ people: [] });
  const view = await mount(f.source);
  assert.match(view.container.textContent, /No one has a login yet/);
  await view.unmount();
});

test('error and offline: a failed read is an error with a retry, never an empty list', async () => {
  const f = fake({ list: async () => { throw new PeopleError(500); } });
  const view = await mount(f.source);
  assert.ok(view.q('[data-state="error"]'));
  assert.match(view.container.textContent, /could not be loaded/);
  await view.unmount();
  const off = fake({ list: async () => { throw new PeopleError(0); } });
  const view2 = await mount(off.source);
  assert.match(view2.container.textContent, /You are offline/);
  await view2.unmount();
});

test('no permission: a 403 is not an error', async () => {
  const f = fake({ list: async () => { throw new PeopleError(403); } });
  const view = await mount(f.source);
  assert.ok(view.q('[data-state="noPermission"]'));
  assert.equal(view.q('[data-state="error"]'), null);
  await view.unmount();
});

test('the list shows names, contact, last sign-in and role chips with their reach', async () => {
  const view = await mount(fake().source);
  const cards = view.all('[data-person]');
  assert.equal(cards.length, 2);
  assert.match(cards[0].textContent, /Asha Menon/);
  assert.match(cards[0].textContent, /asha@school.test/);
  assert.match(cards[0].textContent, /Last signed in/);
  assert.match(cards[0].querySelector('[data-grant="g1"]').textContent, /Teacher.*Whole school/);
  assert.match(cards[1].textContent, /Never signed in/);
  assert.match(cards[1].querySelector('[data-grant="g2"]').textContent, /Accounts.*Anna Nagar Campus/);
  assert.match(cards[1].querySelector('[data-grant="g3"]').textContent, /2 classes/);
  assert.equal(reachText(grant({ ownSections: true }), t), 'own sections');
  await view.unmount();
});

test('search asks the source with q', async () => {
  const f = fake();
  const view = await mount(f.source);
  await type(view.q('[data-part="search"]'), 'ravi');
  await settle(300);
  assert.equal(f.calls.list.at(-1).q, 'ravi');
  assert.ok(view.q('[data-person="u2"]'));
  await type(view.q('[data-part="search"]'), 'zzz');
  await settle(300);
  assert.ok(view.q('[data-part="no-match"]'));
  await view.unmount();
});

async function openGive(view, index = 0) {
  await click(view.all('[data-part="give-role"]')[index]);
  await settle();
}

test('give a role: whole school sends no reach', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openGive(view);
  await click(d('[data-role-card="accounts"]'));
  await click(d('[data-part="submit-give"]'));
  await settle();
  assert.deepEqual(f.calls.grant, [{ userId: 'u1', body: { roleId: 'r-accounts' } }]);
  assert.match(view.container.textContent, /now has the role Accounts/);
  assert.equal(dialog('give-role'), null);
  await view.unmount();
});

test('give a role: one campus, particular classes and an end date', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openGive(view);
  await click(d('[data-role-card="teacher"]'));
  await click(d('[data-reach="campus"]'));
  await click(d('[data-campus="branch-north"]'));
  await click(d('[data-part="submit-give"]'));
  await settle();
  assert.deepEqual(f.calls.grant[0].body, { roleId: 'r-teacher', reach: { campusId: 'branch-north' } });

  await openGive(view, 1);
  await click(d('[data-role-card="teacher"]'));
  await click(d('[data-reach="classes"]'));
  await settle();
  await click(d('[data-part="submit-give"]'));
  assert.match(d('[data-part="problem"]').textContent, /Tick at least one class/);
  await click(d('[data-class="c1"]'));
  await click(d('[data-class="c2"]'));
  await type(d('[data-field="until"]'), '31/12/2026');
  await click(d('[data-part="submit-give"]'));
  await settle();
  const body = f.calls.grant[1].body;
  assert.deepEqual(body.reach, { classIds: ['c1', 'c2'] });
  assert.equal(body.validUntil, endOfDay('2026-12-31'));
  await view.unmount();
});

test('give a role: a role needs choosing, and one the API will not hand on is disabled with its reason', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openGive(view);
  const locked = d('[data-role-card="principal"]');
  assert.equal(locked.disabled, true);
  assert.match(locked.textContent, /Holds more than you do/);
  await click(d('[data-part="submit-give"]'));
  assert.match(d('[data-part="problem"]').textContent, /Choose a role/);
  assert.equal(f.calls.grant.length, 0);
  await view.unmount();
});

test('give a role: above_your_own, already_granted and a bad class read as sentences, and nothing closes', async () => {
  for (const [err, re] of [
    [new PeopleError(403, 'above_your_own'), /more than your own access/],
    [new PeopleError(409, 'already_granted'), /already hold this role/],
    [new PeopleError(422, ''), /not part of this school/],
  ]) {
    const view = await mount(fake({ grantErr: err }).source);
    await openGive(view);
    await click(d('[data-role-card="teacher"]'));
    await click(d('[data-part="submit-give"]'));
    await settle();
    assert.match(d('[data-part="problem"]').textContent, re);
    assert.ok(dialog('give-role'));
    await click(d('[data-part="cancel"]'));
    await settle();
    await view.unmount();
  }
});

test('remove: nothing is sent until the confirm, then DELETE', async () => {
  const f = fake();
  const view = await mount(f.source);
  await click(view.q('[data-grant="g1"] [data-part="remove-grant"]'));
  await settle();
  assert.equal(f.calls.revoke.length, 0);
  assert.match(dialog('remove-role').textContent, /Remove Teacher from Asha Menon/);
  await click(d('[data-part="confirm-remove"]'));
  await settle();
  assert.deepEqual(f.calls.revoke, [{ userId: 'u1', grantId: 'g1' }]);
  assert.match(view.container.textContent, /no longer has the role Teacher/);
  await view.unmount();
});

test('remove: last_admin and own_admin are sentences', async () => {
  for (const [code, re] of [['last_admin', /last administrator/], ['own_admin', /your own administrator role/]]) {
    const view = await mount(fake({ revokeErr: new PeopleError(code === 'own_admin' ? 403 : 409, code) }).source);
    await click(view.q('[data-part="remove-grant"]'));
    await settle();
    await click(d('[data-part="confirm-remove"]'));
    await settle();
    assert.match(d('[data-part="problem"]').textContent, re);
    await click(d('[data-part="cancel"]'));
    await settle();
    await view.unmount();
  }
});

async function openAdd(view) {
  await click(view.q('[data-part="add-login"]'));
  await settle();
}

test('S4-WEB-144: picking a role opens "Where it applies" whole, scrolled into view in a body that scrolls', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openAdd(view);
  const body = d('[data-dialog] [data-part="dialog-body"]');
  assert.ok(body, 'the dialog has a scrolling body');
  // A child that clips its overflow must not shrink to the room left: the body scrolls instead.
  assert.match(body.className, /overflow-y-auto/);
  assert.match(body.className, /\[&>\*\]:shrink-0/);
  const seen = [];
  const original = window.HTMLElement.prototype.scrollIntoView;
  window.HTMLElement.prototype.scrollIntoView = function (options) { seen.push({ part: this.getAttribute('data-part'), options }); };
  try {
    await click(d('[data-role-card="teacher"]'));
    await settle(800);
    const section = d('[data-part="reach-section"]');
    assert.ok(section, 'the reach section opens');
    assert.equal(section.parentElement, body, 'it sits directly in the scrolling body');
    assert.ok(section.querySelector('[data-reach="campus"]'), 'its choices are inside it');
    assert.deepEqual(seen.filter((x) => x.part === 'reach-section').map((x) => x.options.block), ['nearest']);
  } finally {
    window.HTMLElement.prototype.scrollIntoView = original;
  }
  await click(d('[data-part="cancel"]'));
  await settle();
  await view.unmount();
});

test('add a login: a name and a phone or an email are required before anything is sent', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openAdd(view);
  await click(d('[data-part="submit-add"]'));
  assert.match(d('[data-part="problem"]').textContent, /Enter a name/);
  await type(d('[data-field="name"]'), 'Meena Iyer');
  await click(d('[data-part="submit-add"]'));
  assert.match(d('[data-part="problem"]').textContent, /phone number or an email/);
  assert.equal(f.calls.create.length, 0);
  await type(d('[data-field="phone"]'), '+919000000001');
  await click(d('[data-role-card="teacher"]'));
  await click(d('[data-reach="campus"]'));
  await click(d('[data-campus="branch-main"]'));
  await click(d('[data-part="submit-add"]'));
  await settle();
  assert.deepEqual(f.calls.create, [
    { name: 'Meena Iyer', phone: '+919000000001', roleId: 'r-teacher', reach: { campusId: 'branch-main' } },
  ]);
  assert.match(view.container.textContent, /Meena Iyer can now sign in/);
  await view.unmount();
});

test('add a login: person_exists offers a role for the existing person instead', async () => {
  const f = fake({ createErr: new PeopleError(409, 'person_exists', 'u2') });
  const view = await mount(f.source);
  await openAdd(view);
  await type(d('[data-field="name"]'), 'Ravi K');
  await type(d('[data-field="email"]'), 'ravi@school.test');
  await click(d('[data-part="submit-add"]'));
  await settle();
  assert.match(d('[data-part="problem"]').textContent, /already has a login/);
  await click(d('[data-part="give-existing"]'));
  await settle();
  assert.match(dialog('give-role').textContent, /Give Ravi Kumar a role/);
  await view.unmount();
});

test('errors map to sentences', () => {
  assert.equal(sayError(new PeopleError(409, 'last_admin'), t), t.errors.last_admin);
  assert.equal(sayError(new PeopleError(0), t), t.errors.offline);
  assert.equal(sayError(new PeopleError(403, 'weird'), t), t.errors.forbidden);
  assert.equal(sayError(new PeopleError(500), t), t.errors.generic);
  assert.deepEqual(reachFrom({ mode: 'whole', campusId: '', classIds: [] }, t), {});
});

test('Hindi: every string is present and the screen renders in it', async () => {
  const keys = Object.keys(t);
  assert.deepEqual(Object.keys(hi.people).sort(), keys.sort());
  assert.deepEqual(Object.keys(hi.people.errors).sort(), Object.keys(t.errors).sort());
  assert.deepEqual(Object.keys(hi.people.editErrors).sort(), Object.keys(t.editErrors).sort());
  assert.equal(hi.nav.items['People & access'] !== undefined, true);
  const view = await mount(fake().source, { locale: 'hi' });
  assert.match(view.container.textContent, /लोग और पहुँच/);
  assert.match(view.container.textContent, /आख़िरी साइन-इन/);
  await view.unmount();
});

test('somebody who may only read roles sees everyone and their roles, and no button the API would refuse', async () => {
  const m = await mount(fake().source, { level: 'R' });
  assert.ok(m.all('[data-grant]').length > 0, 'the roles are shown');
  assert.equal(m.q('[data-part="add-login"]'), null);
  assert.equal(m.q('[data-part="give-role"]'), null);
  assert.equal(m.q('[data-part="edit-details"]'), null);
  assert.equal(m.q('[data-part="remove-grant"]'), null);
  await m.unmount();
  const w = await mount(fake().source, { level: 'W' });
  assert.ok(w.q('[data-part="add-login"]'));
  assert.ok(w.q('[data-part="give-role"]'));
  assert.ok(w.q('[data-part="edit-details"]'));
  await w.unmount();
});

test('the API’s other refusals each have a sentence', () => {
  assert.equal(sayError(new PeopleError(409, 'staff_has_login'), t), t.errors.staff_has_login);
  assert.equal(sayError(new PeopleError(422, 'not_grantable_here'), t), t.errors.not_grantable_here);
  assert.equal(sayError(new PeopleError(422, 'unknown_class'), t), t.errors.bad_reach);
  assert.equal(sayError(new PeopleError(404, null), t), t.errors.gone);
});

async function openEdit(view, i = 0) {
  await click(view.all('[data-part="edit-details"]')[i]);
  await settle();
}

test('edit details: the dialog is prefilled and says a change signs them out', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openEdit(view);
  assert.ok(dialog('edit-details'));
  assert.equal(d('[data-field="name"]').value, 'Asha Menon');
  assert.equal(d('[data-field="phone"]').value, '+919876543210');
  assert.equal(d('[data-field="email"]').value, 'asha@school.test');
  assert.match(d('[data-part="sign-out-note"]').textContent, /signed out of every device/);
  await view.unmount();
});

test('edit details: only the changed fields are sent, then the list reloads with a message', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openEdit(view);
  await type(d('[data-field="name"]'), 'Asha M. Menon');
  const loads = f.calls.list.length;
  await click(d('[data-part="submit-edit"]'));
  await settle();
  assert.deepEqual(f.calls.update, [{ userId: 'u1', body: { name: 'Asha M. Menon' } }]);
  assert.equal(dialog('edit-details'), null);
  assert.match(view.container.textContent, /Details saved for Asha M\. Menon\./);
  assert.ok(f.calls.list.length > loads);
  await view.unmount();
});

test('edit details: clearing the email sends null; nothing changed sends nothing', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openEdit(view);
  await click(d('[data-part="submit-edit"]'));
  assert.match(d('[data-part="problem"]').textContent, /Nothing has changed/);
  assert.equal(f.calls.update.length, 0);
  await type(d('[data-field="email"]'), '');
  await click(d('[data-part="submit-edit"]'));
  await settle();
  assert.deepEqual(f.calls.update, [{ userId: 'u1', body: { email: null } }]);
  await view.unmount();
});

test('edit details: a short name, or both mobile and email empty, is refused with no request', async () => {
  const f = fake();
  const view = await mount(f.source);
  await openEdit(view);
  await type(d('[data-field="name"]'), 'A');
  await click(d('[data-part="submit-edit"]'));
  assert.match(d('[data-part="problem"]').textContent, /2 to 120/);
  await type(d('[data-field="name"]'), 'Asha');
  await type(d('[data-field="phone"]'), '');
  await type(d('[data-field="email"]'), '');
  await click(d('[data-part="submit-edit"]'));
  assert.match(d('[data-part="problem"]').textContent, /at least a mobile number or an email/);
  assert.equal(f.calls.update.length, 0);
  await view.unmount();
});

test('edit details: every refusal reads as its own sentence', async () => {
  const cases = [
    [new PeopleError(409, 'phone_taken'), t.editErrors.phone_taken],
    [new PeopleError(409, 'email_taken'), t.editErrors.email_taken],
    [new PeopleError(422, 'needs_phone_or_email'), t.editErrors.needs_phone_or_email],
    [new PeopleError(403, 'above_your_own'), t.editErrors.above_your_own],
    [new PeopleError(422, 'not_editable_here'), t.editErrors.not_editable_here],
    [new PeopleError(400, ''), t.editErrors.bad_format],
    [new PeopleError(0), t.errors.offline],
  ];
  for (const [updateErr, sentence] of cases) {
    const view = await mount(fake({ updateErr }).source);
    await openEdit(view);
    await type(d('[data-field="name"]'), 'Asha Menon Jr');
    await click(d('[data-part="submit-edit"]'));
    await settle();
    assert.equal(d('[data-part="problem"]').textContent, sentence);
    assert.ok(dialog('edit-details'), 'the dialog stays open');
    await view.unmount();
  }
});

test('edit details: a 404 closes the dialog and refreshes the list', async () => {
  const f = fake({ updateErr: new PeopleError(404, '') });
  const view = await mount(f.source);
  await openEdit(view);
  const loads = f.calls.list.length;
  await type(d('[data-field="name"]'), 'Asha Menon Jr');
  await click(d('[data-part="submit-edit"]'));
  await settle();
  assert.equal(dialog('edit-details'), null);
  assert.ok(f.calls.list.length > loads);
  await view.unmount();
});

test('edit details: the dialog speaks Hindi', async () => {
  const view = await mount(fake().source, { locale: 'hi' });
  assert.equal(view.q('[data-part="edit-details"]').textContent, hi.people.editDetails);
  await openEdit(view);
  assert.match(d('[data-part="sign-out-note"]').textContent, /साइन आउट/);
  assert.notEqual(hi.people.editDetails, t.editDetails);
  await view.unmount();
});
