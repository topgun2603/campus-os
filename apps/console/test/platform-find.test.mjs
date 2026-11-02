import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Find a person (S4-PLT-31): an exact phone or email and a reason, or nothing
 * is sent; the matches with their kind and state; nobody found said plainly;
 * a refusal turns into the no-permission state.
 */
const { FindPersonScreen, FindError, termFrom } = await import('../dist-test/platform/FindPersonScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

test('a term: an email, a phone, or neither', () => {
  assert.deepEqual(termFrom(' parent@example.in '), { email: 'parent@example.in' });
  assert.deepEqual(termFrom('98765 00011'), { phone: '98765 00011' });
  assert.deepEqual(termFrom('+91-98765-00011'), { phone: '+91-98765-00011' });
  assert.equal(termFrom('Lakshmi'), null, 'never a name');
  assert.equal(termFrom('9876'), null, 'never part of a number');
});

const found = () => ({
  searched: '+91 98•••••011',
  matches: [
    { schoolId: 's-1', school: 'Greenwood', name: 'Iyer P.', kind: 'parent', children: 2, roles: 'Parent', status: 'active', lastSignInAt: null },
    { schoolId: 's-2', school: 'Lotus Valley', name: 'Iyer P.', kind: 'staff', children: 0, roles: 'Teacher', status: 'disabled', lastSignInAt: '2026-10-30T05:00:00.000Z' },
  ],
});

test('nothing is sent without a whole number and a reason', async () => {
  const calls = [];
  const m = await mount(h(FindPersonScreen, { source: { find: async (...a) => (calls.push(a), found()) } }));
  await type(m.q('[data-field="term"]'), 'Lakshmi');
  await click(m.q('[data-part="find"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /whole phone number/);
  await type(m.q('[data-field="term"]'), '98765 00011');
  await click(m.q('[data-part="find"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  assert.equal(calls.length, 0);
  await m.unmount();
});

test('matches: school, masked name, kind, state and last sign-in', async () => {
  const calls = [];
  const m = await mount(h(FindPersonScreen, { source: { find: async (...a) => (calls.push(a), found()) } }));
  await type(m.q('[data-field="term"]'), '98765 00011');
  await type(m.q('[data-field="reason"]'), 'Ticket 419: parent cannot see fees');
  await click(m.q('[data-part="find"]'));
  await settle();
  assert.deepEqual(calls, [[{ phone: '98765 00011' }, 'Ticket 419: parent cannot see fees']]);
  assert.match(m.q('[data-part="searched"]').textContent, /2 accounts with \+91 98•••••011/);
  const parent = m.q('[data-match="s-1"]');
  assert.match(parent.textContent, /Greenwood.*Iyer P\./);
  assert.match(parent.querySelector('[data-part="kind"]').textContent, /Parent of 2 children/);
  assert.match(parent.querySelector('[data-part="last-sign-in"]').textContent, /never signed in/);
  assert.match(m.q('[data-match="s-2"] [data-part="status"]').textContent, /Disabled/);
  assert.equal(m.q('[data-match="s-1"] a').getAttribute('href'), '/platform/schools/s-1');
  await m.unmount();
});

test('nobody found, a refusal by the server, and no permission', async () => {
  const m = await mount(h(FindPersonScreen, { source: { find: async () => ({ searched: 'p•••@x.in', matches: [] }) } }));
  await type(m.q('[data-field="term"]'), 'p@x.in');
  await type(m.q('[data-field="reason"]'), 'Ticket 420: who is this');
  await click(m.q('[data-part="find"]'));
  await settle();
  assert.match(m.q('[data-part="none"]').textContent, /No school holds an account/);
  await m.unmount();

  const bad = await mount(h(FindPersonScreen, { source: { find: failing(FindError, 400, 'That is not a phone number.') } }));
  await type(bad.q('[data-field="term"]'), '00000000');
  await type(bad.q('[data-field="reason"]'), 'Ticket 421: testing');
  await click(bad.q('[data-part="find"]'));
  await settle();
  assert.match(bad.q('[data-part="refused"]').textContent, /not a phone number/);
  await bad.unmount();

  const denied = await mount(h(FindPersonScreen, { source: { find: failing(FindError, 403) } }));
  await type(denied.q('[data-field="term"]'), 'p@x.in');
  await type(denied.q('[data-field="reason"]'), 'Ticket 422: who is this');
  await click(denied.q('[data-part="find"]'));
  await settle();
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').findPerson;
  const hi = stringsFor('hi').findPerson;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
});
