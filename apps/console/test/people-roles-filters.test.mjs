import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * S4-WEB-76: People & access and Roles filter by dates, page, and download what
 * is filtered. Against fake sources that record what they were asked.
 *
 * What matters: the date range reaches the source as instants (From the start
 * of its day, To the start of the day after); Next then Previous walks a cursor
 * stack without starting again; any filter or a new page size returns to page
 * one; the download is asked for with the same filters and its refusal is shown
 * inline; an empty list caused by a filter says so and offers Clear filters.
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

// A download is a blob URL on a link that is clicked; record it instead.
const saved = [];
URL.createObjectURL = () => 'blob:test';
URL.revokeObjectURL = () => undefined;
window.HTMLAnchorElement.prototype.click = function click() { saved.push(this.download); };

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PeopleScreen } = await import('../dist-test/roles/PeopleScreen.js');
const { PermissionDesigner } = await import('../dist-test/roles/PermissionDesigner.js');
const { PeopleError, rangeOf } = await import('../dist-test/roles/people.source.js');
const { RolesError } = await import('../dist-test/roles/PermissionDesigner.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const en = stringsFor('en');
const hi = stringsFor('hi');
const g = en.govList;
const noop = () => undefined;
const doc = window.document;

const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

async function mountElement(element, locale) {
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  const spoken = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, spoken));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
    // The calendar popover is portalled out of the container: clear it all, so the next test starts bare.
    unmount: async () => { await act(async () => root.unmount()); doc.body.innerHTML = ''; },
  };
}
const mountPeople = (source, locale) => mountElement(h(PeopleScreen, { source }), locale);
const mountRoles = (props, locale) => mountElement(h(PermissionDesigner, props), locale);

test.afterEach(() => { doc.body.innerHTML = ''; });

const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const d = (sel) => doc.querySelector(sel);

/** Picks a day of the month on show in the calendar the date button opens. */
async function pickDay(buttonId, day) {
  await click(d(`#${buttonId}`));
  await click(d(`[data-day="${day}"] button`));
}
const month = new Date().toISOString().slice(0, 7);
const DAY_10 = `${month}-10`;
const DAY_20 = `${month}-20`;
const FROM = new Date(`${DAY_10}T00:00:00+05:30`).toISOString();
const DAY_AFTER_20 = new Date(new Date(`${DAY_20}T00:00:00+05:30`).getTime() + 86_400_000).toISOString();

const grant = (over = {}) => ({
  id: 'g1', roleId: 'r-teacher', roleKey: 'teacher', roleName: 'Teacher', campusId: null, campusName: null,
  classIds: [], subjectIds: [], ownSections: false, validUntil: null, grantedAt: '2026-10-01T00:00:00.000Z', ...over,
});
const person = (userId, name) => ({
  userId, name, phone: null, email: `${userId}@school.test`, status: 'active', lastSignInAt: null, staffId: null, grants: [grant({ id: `g-${userId}` })],
});

/** Three pages of one person each, by cursor; `list` overrides. */
function fakePeople({ list, exportCsv } = {}) {
  const calls = { list: [], exportCsv: [] };
  const pages = { none: { items: [person('a', 'Asha')], nextCursor: 'c2' }, c2: { items: [person('b', 'Bala')], nextCursor: 'c3' }, c3: { items: [person('c', 'Chitra')], nextCursor: null } };
  return {
    calls,
    source: {
      async list(query) {
        calls.list.push(query);
        if (list) return list(query);
        return pages[query.cursor ?? 'none'];
      },
      async exportCsv(query) {
        calls.exportCsv.push(query);
        if (exportCsv) return exportCsv(query);
        return { blob: new Blob(['Name\r\n']), filename: 'people-2026-11-13.csv' };
      },
      async grantableRoles() { return []; },
      async classes() { return []; },
    },
  };
}
// A card leaving a page is still on show while it animates out, so a page is read by who has arrived.
const names = (view) => view.all('[data-person]').map((el) => el.textContent.match(/Asha|Bala|Chitra/)?.[0]);

// ------------------------------------------------------------------- people

test('people: the date range reaches the source as instants, with the search and the page size', async () => {
  const f = fakePeople();
  const view = await mountPeople(f.source);
  assert.deepEqual(f.calls.list.at(-1), { limit: 25 });

  await pickDay('people-from', DAY_10);
  await settle();
  assert.deepEqual(f.calls.list.at(-1), { from: FROM, limit: 25 });
  await pickDay('people-to', DAY_20);
  await settle();
  assert.deepEqual(f.calls.list.at(-1), { from: FROM, to: DAY_AFTER_20, limit: 25 });

  await type(view.q('[data-part="search"]'), 'bala');
  await settle(300);
  assert.deepEqual(f.calls.list.at(-1), { q: 'bala', from: FROM, to: DAY_AFTER_20, limit: 25 });
  await view.unmount();
});

test('people: To cannot be before From, and moving From past To clears To', async () => {
  const f = fakePeople();
  const view = await mountPeople(f.source);
  await pickDay('people-from', DAY_10);
  await pickDay('people-to', DAY_20);
  assert.equal(d('#people-to').getAttribute('data-value'), DAY_20);
  await pickDay('people-from', `${month}-25`);
  await settle();
  assert.equal(d('#people-to').getAttribute('data-value'), '', 'To was before the new From');
  assert.equal(f.calls.list.at(-1).to, undefined);
  await view.unmount();
});

test('people: Next then Previous walks the cursor stack and never starts again from page one', async () => {
  const f = fakePeople();
  const view = await mountPeople(f.source);
  assert.deepEqual(names(view), ['Asha']);
  assert.equal(view.q('[data-part="page-previous"]').disabled, true);
  assert.match(view.q('[data-part="page-label"]').textContent, /Page 1/);

  await click(view.q('[data-part="page-next"]'));
  await settle(500);
  assert.ok(names(view).includes('Bala'));
  await click(view.q('[data-part="page-next"]'));
  await settle(500);
  assert.ok(names(view).includes('Chitra'));
  assert.equal(view.q('[data-part="page-next"]').disabled, true, 'the last page has no cursor');
  assert.match(view.q('[data-part="page-label"]').textContent, /Page 3/);

  await click(view.q('[data-part="page-previous"]'));
  await settle(500);
  assert.ok(names(view).includes('Bala'));
  assert.deepEqual(f.calls.list.map((c) => c.cursor), [undefined, 'c2', 'c3', 'c2'], 'Previous asks for page two by its own cursor');
  await view.unmount();
});

test('people: a new page size or a new filter goes back to page one', async () => {
  const f = fakePeople();
  const view = await mountPeople(f.source);
  await click(view.q('[data-part="page-next"]'));
  await settle(500);
  assert.ok(names(view).includes('Bala'));

  await click(view.q('[data-page-size="50"]'));
  await settle(500);
  assert.deepEqual(f.calls.list.at(-1), { limit: 50 }, 'no cursor');
  assert.ok(names(view).includes('Asha'));

  await click(view.q('[data-part="page-next"]'));
  await settle(500);
  await pickDay('people-from', DAY_10);
  await settle(500);
  assert.deepEqual(f.calls.list.at(-1), { from: FROM, limit: 50 });
  assert.ok(names(view).includes('Asha'));
  assert.match(view.q('[data-part="page-label"]').textContent, /Page 1/);
  await view.unmount();
});

test('people: Download CSV asks the source for the same filters, and says it is working', async () => {
  let release;
  const f = fakePeople({ exportCsv: () => new Promise((resolve) => { release = () => resolve({ blob: new Blob(['x']), filename: 'people.csv' }); }) });
  const view = await mountPeople(f.source);
  await pickDay('people-from', DAY_10);
  await type(view.q('[data-part="search"]'), 'asha');
  await settle(300);
  await click(view.q('[data-part="download-csv"]'));
  assert.deepEqual(f.calls.exportCsv, [{ q: 'asha', from: FROM }], 'no paging in the download');
  assert.equal(view.q('[data-part="download-csv"]').disabled, true);
  assert.match(view.q('[data-part="download-csv"]').textContent, /Preparing the file/);
  await act(async () => { release(); });
  await settle();
  assert.equal(view.q('[data-part="download-csv"]').disabled, false);
  assert.equal(view.q('[data-part="download-problem"]'), null);
  assert.deepEqual(saved.splice(0), ['people.csv'], 'the file was saved under the name the API gave');
  await view.unmount();
});

test('people: the API’s sentence for too many rows is shown inline, and a plain failure says so', async () => {
  const sentence = 'That is 60000 people; a download holds at most 50000. Narrow the dates or the search and download again.';
  const f = fakePeople({ exportCsv: async () => { throw new PeopleError(422, 'too_many_rows', null, sentence); } });
  const view = await mountPeople(f.source);
  await click(view.q('[data-part="download-csv"]'));
  await settle();
  assert.equal(view.q('[data-part="download-problem"]').textContent, sentence);
  assert.ok(view.q('[data-part="people-list"]'), 'the list stays');
  await view.unmount();

  const noSentence = fakePeople({ exportCsv: async () => { throw new PeopleError(422, 'too_many_rows'); } });
  const v2 = await mountPeople(noSentence.source);
  await click(v2.q('[data-part="download-csv"]'));
  await settle();
  assert.equal(v2.q('[data-part="download-problem"]').textContent, g.tooMany);
  await v2.unmount();

  const broken = fakePeople({ exportCsv: async () => { throw new PeopleError(500); } });
  const v3 = await mountPeople(broken.source);
  await click(v3.q('[data-part="download-csv"]'));
  await settle();
  assert.equal(v3.q('[data-part="download-problem"]').textContent, g.downloadFailed);
  await v3.unmount();
});

test('people: nothing in these dates is not "nothing yet", and Clear filters brings the list back', async () => {
  const f = fakePeople({ list: async (query) => (query.from ? { items: [], nextCursor: null } : { items: [person('a', 'Asha')], nextCursor: null }) });
  const view = await mountPeople(f.source);
  await pickDay('people-from', DAY_10);
  await settle();
  assert.ok(view.q('[data-part="no-match"]'));
  assert.match(view.q('[data-part="no-match"]').textContent, new RegExp(g.nothingInRange));
  assert.ok(!view.container.textContent.includes('No one has a login yet'));

  await click(view.q('[data-part="clear-filters"]'));
  await settle();
  assert.deepEqual(f.calls.list.at(-1), { limit: 25 });
  assert.equal(d('#people-from').getAttribute('data-value'), '');
  assert.deepEqual(names(view), ['Asha']);
  await view.unmount();
});

test('people: with no filters an empty school still says nobody has a login yet', async () => {
  const f = fakePeople({ list: async () => ({ items: [], nextCursor: null }) });
  const view = await mountPeople(f.source);
  assert.match(view.container.textContent, /No one has a login yet/);
  assert.equal(view.q('[data-part="no-match"]'), null);
  await view.unmount();
});

test('people: loading, offline, error and no-permission still read as themselves', async () => {
  const loading = await mountPeople(fakePeople({ list: () => new Promise(() => {}) }).source);
  assert.ok(loading.q('[data-skeleton="people"]'));
  await loading.unmount();
  const off = await mountPeople(fakePeople({ list: async () => { throw new PeopleError(0); } }).source);
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
  const bad = await mountPeople(fakePeople({ list: async () => { throw new PeopleError(500); } }).source);
  assert.ok(bad.q('[data-state="error"]'));
  await bad.unmount();
  const denied = await mountPeople(fakePeople({ list: async () => { throw new PeopleError(403); } }).source);
  assert.ok(denied.q('[data-state="noPermission"]'));
  await denied.unmount();
});

test('rangeOf: From is the start of its day in India and To the start of the next', () => {
  assert.deepEqual(rangeOf('2026-06-01', '2026-06-30'), { from: '2026-05-31T18:30:00.000Z', to: '2026-06-30T18:30:00.000Z' });
  assert.deepEqual(rangeOf('', ''), {});
  assert.deepEqual(rangeOf('2026-06-01', ''), { from: '2026-05-31T18:30:00.000Z' });
});

// -------------------------------------------------------------------- roles

const role = (n) => ({
  id: `role-${n}`, key: `role_${n}`, name: `Role ${n}`, grantCount: n, isSystem: false,
  createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z', permissions: [{ module: 'attendance', level: 'W' }],
});

/** `total` roles in all, served by limit and offset. */
function fakeRoles({ total = 30, load, exportCsv } = {}) {
  const calls = { load: [], exportCsv: [] };
  return {
    calls,
    props: {
      async load(query) {
        calls.load.push(query);
        if (load) return load(query);
        const items = Array.from({ length: Math.max(0, Math.min(query.limit, total - query.offset)) }, (_, i) => role(query.offset + i + 1));
        return { items, modules: ['attendance'], total };
      },
      async exportCsv(query) {
        calls.exportCsv.push(query);
        if (exportCsv) return exportCsv(query);
        return { blob: new Blob(['Name\r\n']), filename: 'roles-2026-11-13.csv' };
      },
      save: async () => role(1),
    },
  };
}
const roleNames = (view) => view.all('h2').map((el) => el.textContent);

test('roles: pages above the grid, with the total and Page N of M', async () => {
  const f = fakeRoles();
  const view = await mountRoles(f.props);
  assert.deepEqual(f.calls.load.at(-1), { limit: 12, offset: 0 });
  assert.equal(roleNames(view).length, 12);
  assert.match(view.q('[data-part="roles-total"]').textContent, /30 matches/);
  assert.match(view.q('[data-part="page-label"]').textContent, /Page 1 of 3/);
  assert.equal(view.q('[data-part="page-previous"]').disabled, true);

  await click(view.q('[data-part="page-next"]'));
  await settle();
  assert.deepEqual(f.calls.load.at(-1), { limit: 12, offset: 12 });
  assert.equal(roleNames(view)[0], 'Role 13');
  assert.match(view.q('[data-part="page-label"]').textContent, /Page 2 of 3/);
  await click(view.q('[data-part="page-next"]'));
  await settle();
  assert.equal(roleNames(view).length, 6);
  assert.equal(view.q('[data-part="page-next"]').disabled, true);
  await click(view.q('[data-part="page-previous"]'));
  await settle();
  assert.deepEqual(f.calls.load.at(-1), { limit: 12, offset: 12 });
  await view.unmount();
});

test('roles: search and the created range go to the source and return to page one', async () => {
  const f = fakeRoles();
  const view = await mountRoles(f.props);
  await click(view.q('[data-part="page-next"]'));
  await settle();
  await type(view.q('[data-part="search"]'), 'teach');
  await settle(300);
  assert.deepEqual(f.calls.load.at(-1), { q: 'teach', limit: 12, offset: 0 });
  await pickDay('roles-from', DAY_10);
  await pickDay('roles-to', DAY_20);
  await settle();
  assert.deepEqual(f.calls.load.at(-1), { q: 'teach', from: FROM, to: DAY_AFTER_20, limit: 12, offset: 0 });
  await view.unmount();
});

test('roles: a short list has no pager', async () => {
  const f = fakeRoles({ total: 5 });
  const view = await mountRoles(f.props);
  assert.equal(roleNames(view).length, 5);
  assert.equal(view.q('[data-part="page-steps"]'), null);
  await view.unmount();
});

test('roles: Download CSV carries the filters, and a 422 is shown inline', async () => {
  const f = fakeRoles();
  const view = await mountRoles(f.props);
  await pickDay('roles-from', DAY_10);
  await settle();
  await click(view.q('[data-part="download-csv"]'));
  await settle();
  assert.deepEqual(f.calls.exportCsv, [{ from: FROM }]);
  assert.equal(view.q('[data-part="download-problem"]'), null);
  assert.deepEqual(saved.splice(0), ['roles-2026-11-13.csv']);
  await view.unmount();

  const sentence = 'That is 60000 roles; a download holds at most 50000. Narrow the dates or the search and download again.';
  const refused = fakeRoles({ exportCsv: async () => { throw new RolesError(422, sentence); } });
  const v2 = await mountRoles(refused.props);
  await click(v2.q('[data-part="download-csv"]'));
  await settle();
  assert.equal(v2.q('[data-part="download-problem"]').textContent, sentence);
  await v2.unmount();
});

test('roles: nothing in these dates differs from no roles at all, and Clear filters restores them', async () => {
  const f = fakeRoles({ load: async (query) => (query.q ? { items: [], modules: [], total: 0 } : { items: [role(1)], modules: ['attendance'], total: 1 }) });
  const view = await mountRoles(f.props);
  await type(view.q('[data-part="search"]'), 'zzz');
  await settle(300);
  assert.ok(view.q('[data-part="no-match"]'));
  assert.equal(view.q('[data-state="empty"]'), null);
  await click(view.q('[data-part="clear-filters"]'));
  await settle();
  assert.deepEqual(f.calls.load.at(-1), { limit: 12, offset: 0 });
  assert.equal(roleNames(view)[0], 'Role 1');
  await view.unmount();

  const none = fakeRoles({ load: async () => ({ items: [], modules: [], total: 0 }) });
  const v2 = await mountRoles(none.props);
  assert.ok(v2.q('[data-state="empty"]'), 'a school with no roles at all');
  await v2.unmount();
});

test('roles: loading, error and no-permission still read as themselves', async () => {
  const loading = await mountRoles({ load: () => new Promise(() => {}) });
  assert.equal(loading.all('h2').length, 0);
  assert.equal(loading.q('[data-state]'), null, 'a skeleton, not an empty or error state');
  await loading.unmount();
  const bad = await mountRoles({ load: async () => { throw new RolesError(500); } });
  assert.ok(bad.q('[data-state="error"]'));
  await bad.unmount();
  const denied = await mountRoles({ load: async () => { throw new RolesError(403); } });
  assert.ok(denied.q('[data-state="noPermission"]'));
  await denied.unmount();
});

// ---------------------------------------------------------------------- Hindi

test('Hindi: every new string is spoken, and the screens use it', async () => {
  const keys = Object.keys(g);
  assert.deepEqual(Object.keys(hi.govList), keys);
  for (const key of keys) {
    const value = hi.govList[key];
    if (typeof value === 'string') assert.notEqual(value, g[key], key);
    else assert.notEqual(value(2, 3), g[key](2, 3), key);
  }
  const f = fakePeople();
  const view = await mountPeople(f.source, 'hi');
  assert.match(view.q('[data-part="download-csv"]').textContent, new RegExp(hi.govList.download));
  assert.equal(view.q('[data-part="page-next"]').textContent, hi.govList.next);
  await view.unmount();
  const roles = await mountRoles(fakeRoles().props, 'hi');
  assert.match(roles.q('[data-part="page-label"]').textContent, /पृष्ठ 1 \/ 3/);
  await roles.unmount();
});

// ------------------------------------------------------- the platform's sources

test('platform sources: the same filters under the school’s id, the file named by the API, and a 422 sentence kept', async () => {
  const { platformSchoolPeopleSource } = await import('../dist-test/roles/people.source.js');
  const { platformSchoolRolesSource } = await import('../dist-test/platform/school-roles.source.js');
  const paths = [];
  const csv = (path) => {
    paths.push(path);
    return Promise.resolve(new Response('Name\r\n', { status: 200, headers: { 'content-disposition': 'attachment; filename="roles-2026-11-13.csv"' } }));
  };
  const roles = platformSchoolRolesSource(csv, 's-1');
  const file = await roles.exportCsv({ q: 'tea', from: FROM });
  assert.equal(file.filename, 'roles-2026-11-13.csv');
  assert.equal(paths.at(-1), `/v1/platform/schools/s-1/roles/export?q=tea&from=${encodeURIComponent(FROM)}`);
  await platformSchoolPeopleSource(csv, 's-1').exportCsv({ to: FROM });
  assert.equal(paths.at(-1), `/v1/platform/schools/s-1/people/export?to=${encodeURIComponent(FROM)}`);
  await assert.rejects(() => roles.load({ limit: 12, offset: 24 }), () => true);
  assert.equal(paths.at(-1), '/v1/platform/schools/s-1/roles?limit=12&offset=24');

  const refuse = () => Promise.resolve(new Response(JSON.stringify({ code: 'too_many_rows', message: 'Too many.' }), { status: 422 }));
  await assert.rejects(() => platformSchoolRolesSource(refuse, 's-1').exportCsv({}), (e) => e.status === 422 && e.detail === 'Too many.');
  await assert.rejects(() => platformSchoolPeopleSource(refuse, 's-1').exportCsv({}), (e) => e.status === 422 && e.detail === 'Too many.' && e.code === 'too_many_rows');
});
