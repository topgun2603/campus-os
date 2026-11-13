import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * A school's page in the platform has People and Roles (S4-PLT-66), against a
 * fake fetcher that records the paths and bodies it was asked for.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/platform/schools/s-1', pretendToBeVisual: true });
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
const { SchoolDetailScreen } = await import('../dist-test/platform/SchoolDetailScreen.js');
const { platformSchoolPeopleSource } = await import('../dist-test/roles/people.source.js');
const { platformSchoolRolesSource } = await import('../dist-test/platform/school-roles.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const noop = () => undefined;
const doc = window.document;
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
const d = (sel) => doc.querySelector(sel);

const PROFILE = {
  id: 's-1', slug: 'lotus-valley', name: 'Lotus Valley School', status: 'active', createdAt: '2026-11-01T10:00:00.000Z',
  board: 'icse', city: 'Bengaluru', stateCode: '29', trialEndsAt: null, isSandbox: false,
  counts: { students: 120, staff: 14, users: 140, campuses: 1, classes: 8 }, admins: [], lastActivityAt: null,
};
const schools = { open: async () => null, profile: async () => PROFILE, setStatus: async () => PROFILE };
const plans = { tenants: async () => ({ items: [], mrr: {} }), plans: async () => ({ items: [], modules: [] }) };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const person = { userId: 'u1', name: 'Asha Menon', phone: null, email: 'asha@school.test', status: 'active', lastSignInAt: null, staffId: null, grants: [] };
const ROLES = [{ id: 'r-teacher', key: 'teacher', name: 'Teacher', description: null, grantable: true, why: null }];

function fakeFetch() {
  const calls = [];
  const fetcher = async (path, init = {}) => {
    calls.push({ path, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    if (path.includes('/grantable-roles')) return json({ items: ROLES });
    if (init.method === 'PATCH') return json({ ...person, ...JSON.parse(init.body) });
    if (path.includes('/grants')) {
      return json({ id: 'g1', roleId: 'r-teacher', roleKey: 'teacher', roleName: 'Teacher', campusId: null, campusName: null, classIds: [], subjectIds: [], ownSections: false, validUntil: null, grantedAt: '2026-11-12T00:00:00.000Z' }, 201);
    }
    if (path.includes('/people')) return json({ items: [person], nextCursor: null });
    if (path.split('?')[0].endsWith('/roles')) return json({ items: [{ id: 'r1', key: 'class_teacher', name: 'Class teacher', grantCount: 2, permissions: [] }], modules: ['attendance'] });
    return json({}, 404);
  };
  return { calls, fetcher };
}

async function mount({ locale, level, fetcher = fakeFetch().fetcher } = {}) {
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  const element = h(SchoolDetailScreen, {
    schoolId: 's-1', schools, plans,
    people: platformSchoolPeopleSource(fetcher, 's-1'),
    roles: platformSchoolRolesSource(fetcher, 's-1'),
  });
  const spoken = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  const screen = level
    ? h(ModulesProvider, { value: { modules: [{ key: 'platform_tenants', level }], claudeAddon: null, signOut: noop, reload: noop } }, spoken)
    : spoken;
  await act(async () => { root.render(h(TenantProvider, { value: tenant() }, screen)); });
  await settle();
  return { container, q: (s) => container.querySelector(s), unmount: () => act(async () => root.unmount()) };
}

test('the tabs switch between the overview, people and roles', async () => {
  const view = await mount();
  assert.equal(view.container.querySelectorAll('[role="tab"]').length, 3);
  assert.ok(view.q('[data-part="school-band"]'));
  await click(view.q('[data-tab="people"]'));
  await settle();
  assert.ok(view.q('[data-part="people-list"]'));
  assert.equal(view.q('[data-part="school-band"]'), null);
  await click(view.q('[data-tab="roles"]'));
  await settle();
  assert.match(view.container.textContent, /Class teacher/);
  await click(view.q('[data-tab="overview"]'));
  assert.ok(view.q('[data-part="school-band"]'));
  await view.unmount();
});

test('People calls the platform paths and a role is given with its body', async () => {
  const f = fakeFetch();
  const view = await mount({ fetcher: f.fetcher });
  await click(view.q('[data-tab="people"]'));
  await settle();
  assert.ok(f.calls.some((c) => c.path.startsWith('/v1/platform/schools/s-1/people') && c.method === 'GET'));
  await click(view.q('[data-part="give-role"]'));
  await settle();
  assert.ok(f.calls.some((c) => c.path === '/v1/platform/schools/s-1/people/grantable-roles'));
  await click(d('[data-role-card="teacher"]'));
  await click(d('[data-part="submit-give"]'));
  await settle();
  const post = f.calls.find((c) => c.method === 'POST');
  assert.equal(post.path, '/v1/platform/schools/s-1/people/u1/grants');
  assert.deepEqual(post.body, { roleId: 'r-teacher' });
  assert.ok(f.calls.every((c) => !c.path.startsWith('/v1/people')));
  await view.unmount();
});

test('Roles loads through the platform path', async () => {
  const f = fakeFetch();
  const view = await mount({ fetcher: f.fetcher });
  await click(view.q('[data-tab="roles"]'));
  await settle();
  assert.ok(f.calls.some((c) => c.path.split('?')[0] === '/v1/platform/schools/s-1/roles' && c.method === 'GET'));
  await view.unmount();
});

test('read-only on the platform: no add or give buttons', async () => {
  const view = await mount({ level: 'R' });
  await click(view.q('[data-tab="people"]'));
  await settle();
  assert.ok(view.q('[data-part="people-list"]'));
  assert.equal(view.q('[data-part="add-login"]'), null);
  assert.equal(view.q('[data-part="give-role"]'), null);
  assert.equal(view.q('[data-part="edit-details"]'), null);
  await view.unmount();
  const writer = await mount({ level: 'W' });
  await click(writer.q('[data-tab="people"]'));
  await settle();
  assert.ok(writer.q('[data-part="add-login"]'));
  assert.ok(writer.q('[data-part="edit-details"]'));
  await writer.unmount();
});

test('the tab names are in Hindi', async () => {
  const hi = stringsFor('hi').platformSchool;
  const view = await mount({ locale: 'hi' });
  const names = [...view.container.querySelectorAll('[role="tab"]')].map((x) => x.textContent);
  assert.deepEqual(names, [hi.tabs.overview, hi.tabs.people, hi.tabs.roles]);
  assert.notEqual(hi.tabs.people, stringsFor('en').platformSchool.tabs.people);
  await view.unmount();
});

test('Edit details PATCHes the platform path with only what changed', async () => {
  const f = fakeFetch();
  const view = await mount({ fetcher: f.fetcher });
  await click(view.q('[data-tab="people"]'));
  await settle();
  await click(view.q('[data-part="edit-details"]'));
  await settle();
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(d('[data-field="phone"]'), '+919000000002');
    d('[data-field="phone"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await click(d('[data-part="submit-edit"]'));
  await settle();
  const patch = f.calls.find((c) => c.method === 'PATCH');
  assert.equal(patch.path, '/v1/platform/schools/s-1/people/u1');
  assert.deepEqual(patch.body, { phone: '+919000000002' });
  assert.ok(f.calls.every((c) => !c.path.startsWith('/v1/people')));
  await view.unmount();
});
