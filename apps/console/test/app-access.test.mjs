import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Parent app access and staff login phones (S3-API-13).
 *
 * The five states are held as the status functions' answers, then the
 * student's section is mounted against a fake source to hold what a person
 * does with it: give a guardian access with the form prefilled from the
 * admission, resend the welcome, remove one. Each of those is checked by what
 * was sent, because the server is where reach and permission are decided.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/students/s-1',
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
const { renderToStaticMarkup } = await import('react-dom/server');
const { ParentAccess, parentAccessStatus, GuardianRow, GrantForm, welcomeLine, writeRefusal } =
  await import('../dist-test/students/ParentAccess.js');
const { BulkBody } = await import('../dist-test/students/BulkParentAccess.js');
const { apiGuardianSource, GuardianError } = await import('../dist-test/students/guardians.source.js');
const { staffLoginStatus } = await import('../dist-test/staff/StaffLoginPhone.js');
const { apiStaffSource, StaffError } = await import('../dist-test/staff/staff.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

const guardian = (over = {}) => ({
  userId: 'u-meera',
  fullName: 'Meera Sharma',
  phone: '+919811100001',
  relationship: 'Mother',
  isPrimary: true,
  appStatus: 'invited',
  lastSignInAt: null,
  hasParentRole: true,
  ...over,
});

const base = {
  t,
  listed: null,
  failure: null,
  offline: false,
  roles: ['class_teacher'],
  onRetry: noop,
  onAdd: noop,
};

// --------------------------------------------------------- the five states

test('the access section has all five states', () => {
  assert.equal(parentAccessStatus(base).kind, 'loading');

  const empty = parentAccessStatus({ ...base, listed: { guardians: [], suggested: null } });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.what, t.appAccess.none);
  assert.equal(empty.action, t.appAccess.add, 'the one primary action is to give access');

  const refused = parentAccessStatus({ ...base, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, t.appAccess.module);
  assert.deepEqual(refused.roles, ['class_teacher']);

  const failed = parentAccessStatus({ ...base, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.what, t.appAccess.loadFailed);
  assert.equal(failed.wrote, 'nothing');

  // A request that never left the device says so, rather than blaming the server.
  const offline = parentAccessStatus({ ...base, failure: 0, offline: true });
  assert.equal(offline.kind, 'error');
  assert.equal(offline.what, t.appAccess.offline);

  const ready = parentAccessStatus({ ...base, listed: { guardians: [guardian()], suggested: null } });
  assert.equal(ready.kind, 'ready');
});

test('a guardian row says whether they ever signed in, and what is missing', () => {
  const invited = renderToStaticMarkup(h(GuardianRow, { guardian: guardian(), t, busy: null, onResend: noop, onRemove: noop }));
  assert.match(invited, /Meera Sharma/);
  assert.match(invited, /\+919811100001/);
  assert.match(invited, /Not signed in yet/);
  assert.match(invited, /Primary/);
  assert.ok(!invited.includes(t.appAccess.noParentRole));

  const signedIn = renderToStaticMarkup(
    h(GuardianRow, {
      guardian: guardian({ appStatus: 'signed_in', lastSignInAt: '2026-10-18T09:00:00Z', isPrimary: false, hasParentRole: false }),
      t,
      busy: null,
      onResend: noop,
      onRemove: noop,
    }),
  );
  assert.match(signedIn, /data-status="signed_in"/);
  assert.match(signedIn, /Last signed in/);
  // Linked without the role is a login that opens nothing, and the row says so.
  assert.match(signedIn, new RegExp(t.appAccess.noParentRole));
});

test('the form is prefilled from the admission, and the first guardian is primary', () => {
  const html = renderToStaticMarkup(
    h(GrantForm, {
      t,
      suggested: { fullName: 'Meera Sharma', phone: '+919811100001', source: 'admission' },
      firstGuardian: true,
      busy: false,
      onSubmit: noop,
      onCancel: noop,
    }),
  );
  assert.match(html, /value="Meera Sharma"/);
  assert.match(html, /value="\+919811100001"/);
  assert.match(html, new RegExp(t.appAccess.prefilled));
  assert.match(html, /type="checkbox" checked=""/);
});

test('the welcome is reported in words, and never as the grant failing', () => {
  assert.equal(welcomeLine(t, { status: 'sent', messageId: 'm', reason: null }), t.appAccess.welcome.sent);
  assert.match(
    welcomeLine(t, { status: 'not_sent', messageId: null, reason: 'No registered sender yet.' }),
    /No registered sender yet/,
  );
  assert.match(welcomeLine(t, { status: 'failed', messageId: 'm', reason: 'DLT rejected' }), /DLT rejected/);
  assert.equal(welcomeLine(t, { status: 'skipped', messageId: null, reason: null }), t.appAccess.welcome.skipped);
  assert.equal(writeRefusal(t, ''), t.appAccess.refusedPlain);
});

test('the bulk result reads as counts a school can check', () => {
  const html = renderToStaticMarkup(
    h(BulkBody, {
      t,
      result: { students: 5, created: 2, linked: 1, existing: 0, skippedNoPhone: 2, skippedDisabled: 0, welcomed: 2 },
      error: null,
      sendWelcome: true,
      onWelcome: noop,
    }),
  );
  assert.match(html, /5 pupils: 2 new logins, 1 linked to an existing login, 0 already had access, 2 without a mobile number\. 2 welcome SMS sent\./);
  const before = renderToStaticMarkup(h(BulkBody, { t, result: null, error: null, sendWelcome: true, onWelcome: noop }));
  assert.match(before, new RegExp(t.appAccess.bulkWelcome));
});

test('every string has a Hindi translation', () => {
  const hi = stringsFor('hi').appAccess;
  for (const key of Object.keys(t.appAccess)) {
    assert.ok(hi[key] !== undefined, key);
  }
  assert.notEqual(hi.title, t.appAccess.title);
});

// --------------------------------------------------------- the source

function fakeClient(answer) {
  const calls = [];
  const respond = (method) => async (path, init) => {
    calls.push({ method, path, init });
    return answer(method, path, init);
  };
  return {
    calls,
    client: {
      GET: respond('GET'),
      POST: respond('POST'),
      PUT: respond('PUT'),
      DELETE: respond('DELETE'),
    },
  };
}

test('the guardian source sends what the contract asks and keeps the refusal', async () => {
  const { client, calls } = fakeClient((method, path) => {
    if (method === 'POST' && path === '/v1/students/{id}/guardians') {
      return { error: { message: 'That number belongs to a login this school has disabled.' }, response: { status: 409 } };
    }
    if (method === 'DELETE') return { data: { removed: true, parentAccessRevoked: true, sessionsRevoked: true }, response: { status: 200 } };
    if (method === 'POST' && path === '/v1/students/guardians/bulk') {
      return { data: { students: 0 }, response: { status: 200 } };
    }
    throw new TypeError('Failed to fetch');
  });
  const source = apiGuardianSource(client);

  await assert.rejects(
    source.grant('s-1', { fullName: 'A', phone: '9811100001', relationship: 'Mother', isPrimary: true, sendWelcome: true }),
    (error) => error instanceof GuardianError && error.status === 409 && /disabled/.test(error.message),
  );
  assert.deepEqual(calls[0].init.params.path, { id: 's-1' });
  assert.equal(calls[0].init.body.phone, '9811100001');

  const removed = await source.remove('s-1', 'u-1');
  assert.equal(removed.parentAccessRevoked, true);
  assert.deepEqual(calls[1].init.params.path, { id: 's-1', userId: 'u-1' });

  await source.bulk({ sectionId: 'sec-c', sendWelcome: false });
  assert.deepEqual(calls[2].init.body, { sectionId: 'sec-c', sendWelcome: false });

  // A request that never reached the server is status 0: the offline state.
  await assert.rejects(source.list('s-1'), (error) => error instanceof GuardianError && error.status === 0);
});

// ------------------------------------------------------- add and remove

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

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
}

const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text));

function fakeSource() {
  let guardians = [];
  const calls = { grant: [], remove: [], resend: [] };
  return {
    calls,
    source: {
      list: async () => ({
        guardians,
        suggested: guardians.length ? null : { fullName: 'Meera Sharma', phone: '+919811100001', source: 'admission' },
      }),
      grant: async (studentId, draft) => {
        calls.grant.push({ studentId, draft });
        const g = guardian({ fullName: draft.fullName, phone: '+919811100001', relationship: draft.relationship });
        guardians = [g];
        return { guardian: g, userCreated: true, linked: true, welcome: { status: 'not_sent', messageId: null, reason: 'No sender.' } };
      },
      remove: async (studentId, userId) => {
        calls.remove.push({ studentId, userId });
        guardians = [];
        return { removed: true, parentAccessRevoked: true, sessionsRevoked: true };
      },
      resend: async (studentId, userId) => {
        calls.resend.push({ studentId, userId });
        return { status: 'sent', messageId: 'm-1', reason: null };
      },
      bulk: async () => ({}),
    },
  };
}

test('a guardian is given access from the prefilled form, welcomed again, and removed', async () => {
  const { source, calls } = fakeSource();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(ParentAccess, { source, studentId: 's-1' })));
  });
  await settle();

  // Empty, with one way forward.
  assert.match(container.textContent, new RegExp(t.appAccess.none));
  await click(button(container, t.appAccess.add));

  const inputs = [...window.document.querySelectorAll('[data-dialog="parent-access"] form input:not([type=checkbox])')];
  assert.ok(inputs[0].closest('[role="dialog"]'), 'the form is in a dialog');
  assert.equal(container.querySelector('form'), null, 'and not in the page container');
  assert.equal(inputs[0].value, 'Meera Sharma');
  assert.equal(inputs[1].value, '+919811100001');
  await type(inputs[2], 'Mother');
  await act(async () => {
    window.document.querySelector('[data-dialog="parent-access"] form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();

  assert.deepEqual(calls.grant, [
    {
      studentId: 's-1',
      draft: { fullName: 'Meera Sharma', phone: '+919811100001', relationship: 'Mother', isPrimary: true, sendWelcome: true },
    },
  ]);
  assert.match(container.textContent, /can now sign in to the parent app/);
  assert.match(container.textContent, /The welcome SMS was not sent\. No sender\./);
  assert.match(container.textContent, /Not signed in yet/);

  await click(button(container, t.appAccess.resend));
  await settle();
  assert.deepEqual(calls.resend, [{ studentId: 's-1', userId: 'u-meera' }]);
  assert.match(container.textContent, new RegExp(t.appAccess.welcome.sent));

  // Removing asks once, then sends.
  await click(button(container, t.appAccess.remove));
  assert.equal(calls.remove.length, 0);
  assert.match(container.textContent, /Remove Meera Sharma's access/);
  const confirm = [...container.querySelectorAll('button')].filter((b) => b.textContent === t.appAccess.remove).pop();
  await click(confirm);
  await settle();
  assert.deepEqual(calls.remove, [{ studentId: 's-1', userId: 'u-meera' }]);
  assert.match(container.textContent, new RegExp(t.appAccess.revoked));
  assert.match(container.textContent, new RegExp(t.appAccess.none));

  await act(async () => root.unmount());
});

test('a refused write shows the server’s sentence and leaves the list as it was', async () => {
  const { source } = fakeSource();
  source.grant = async () => {
    throw new GuardianError(403, 'Not permitted.');
  };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(ParentAccess, { source, studentId: 's-1' })));
  });
  await settle();
  await click(button(container, t.appAccess.add));
  const inputs = [...window.document.querySelectorAll('[data-dialog="parent-access"] form input:not([type=checkbox])')];
  await type(inputs[2], 'Father');
  await act(async () => {
    window.document.querySelector('[data-dialog="parent-access"] form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();
  assert.match(container.querySelector('[role=alert]').textContent, /Not done\. Not permitted\./);
  await act(async () => root.unmount());
});

// ------------------------------------------------------------- staff

test('a staff login phone has the five states, and empty is somebody with no login', () => {
  const s = { t, login: null, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(staffLoginStatus(s).kind, 'loading');
  assert.equal(staffLoginStatus({ ...s, failure: 403 }).kind, 'noPermission');
  assert.equal(staffLoginStatus({ ...s, failure: 500 }).what, t.appAccess.staffLoadFailed);
  assert.equal(staffLoginStatus({ ...s, failure: 0, offline: true }).what, t.appAccess.offline);
  const login = { staffId: 'st-1', userId: null, phone: null, appStatus: 'none', lastSignInAt: null, userCreated: false, welcome: { status: 'skipped', messageId: null, reason: null } };
  const empty = staffLoginStatus({ ...s, login });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.what, t.appAccess.staffNone);
  assert.equal(staffLoginStatus({ ...s, login: { ...login, phone: '+919811100009' } }).kind, 'ready');
});

test('setting a staff phone sends it and carries a conflict back in words', async () => {
  const { client, calls } = fakeClient((method) => {
    if (method === 'PUT') {
      return {
        error: { message: 'That number is already the login of somebody else at this school.' },
        response: { ok: false, status: 409 },
      };
    }
    return { data: undefined, response: { ok: false, status: 500 } };
  });
  const source = apiStaffSource(client);
  await assert.rejects(
    source.setLoginPhone('st-1', '98111 00009', true),
    (error) => error instanceof StaffError && error.status === 409 && /somebody else/.test(error.message),
  );
  assert.equal(calls[0].path, '/v1/staff/{id}/login-phone');
  assert.deepEqual(calls[0].init.body, { phone: '98111 00009', sendWelcome: true });
});
