import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The platform home (S4-PLT-13), against fake reads.
 *
 * What matters: alerts say only what the numbers hold, worst first; a read
 * that fails empties its tile, not the page.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/tenants',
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
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PlatformHomeScreen, homeAlerts } = await import('../dist-test/platform/PlatformHomeScreen.js');
const { PlatformAuditScreen, auditKind } = await import('../dist-test/platform/PlatformAuditScreen.js');
const { PlatformTeamScreen } = await import('../dist-test/platform/PlatformTeamScreen.js');
const { TeamError } = await import('../dist-test/platform/team.source.js');
const { PlatformAnnouncementsScreen, announcementFromDraft } = await import('../dist-test/platform/PlatformAnnouncementsScreen.js');
const { BillingScreen, periodSpan } = await import('../dist-test/platform/BillingScreen.js');
const { FlagsScreen } = await import('../dist-test/platform/FlagsScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const NOW = Date.parse('2026-11-10T06:00:00Z');

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

const states = [
  { id: 'a', name: 'Greenwood', status: 'active', createdAt: '2026-10-01T00:00:00Z', trialEndsAt: null },
  { id: 'b', name: 'Lotus Valley', status: 'active', createdAt: '2026-11-01T00:00:00Z', trialEndsAt: '2026-11-13T00:00:00Z' },
  { id: 'c', name: 'Sunrise', status: 'suspended', createdAt: '2026-11-02T00:00:00Z', trialEndsAt: null },
  { id: 'd', name: 'Old Trial', status: 'active', createdAt: '2026-09-01T00:00:00Z', trialEndsAt: '2026-10-01T00:00:00Z' },
];
const overview = {
  items: [{ id: 'b', plan: { id: 'p' } }, { id: 'a', plan: null }, { id: 'c', plan: null }, { id: 'd', plan: null }],
  mrr: { currentPaise: 1_234_500, currentAnnualPaise: 14_814_000, afterScheduledPaise: 0, afterScheduledAnnualPaise: 0, schoolsOnPlan: 1, schoolsWithoutPlan: 3, byPlan: [], basis: '' },
};

test('alerts: suspended first, then trials ending or over without a plan, then no plan and tickets', () => {
  const said = homeAlerts({ overview, states, usage: null, support: { open: 2, inProgress: 0, waitingOnSchool: 0, closed: 0 } }, t, NOW);
  assert.deepEqual(
    said.map((a) => a.key),
    ['sus-c', 'over-d', 'trial-b', 'no-plan', 'tickets'],
  );
  assert.match(said[2].text, /Lotus Valley: trial ends in 3 days/);
  assert.equal(said[0].go, '/platform/schools/c');
});

test('the page: revenue, the four tiles, and a failed read leaves its tile empty', async () => {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const went = [];
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant({ user: { id: 'op', name: 'Priya Venkatesh', roles: ['platform_operator'] } }) },
        h(PlatformHomeScreen, {
          plans: { tenants: async () => overview },
          schools: { states: async () => states },
          support: { queue: async () => { throw new Error('down'); } },
          onGo: (p) => went.push(p),
          now: NOW,
        }),
      ),
    );
  });
  await settle();
  const q = (s) => container.querySelector(s);
  assert.match(q('[data-part="home-band"]').textContent, /Good to see you, Priya/);
  assert.match(q('[data-part="home-mrr"]').textContent, /₹1,48,140/);
  assert.match(q('[data-part="home-mrr"]').textContent, /Annual recurring revenue/);
  assert.match(q('[data-part="tile-schools"] [data-part="value"]').textContent, /^4$/);
  assert.match(q('[data-part="tile-new"] [data-part="value"]').textContent, /^2$/);
  assert.equal(q('[data-part="tile-support"] [data-part="value"]').textContent, '-');
  await act(async () => {
    q('[data-alert="sus-c"] button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  assert.deepEqual(went, ['/platform/schools/c']);
  await act(async () => root.unmount());
});

test('audit: each action finds its kind; acting as someone is access', () => {
  assert.equal(auditKind({ action: 'school.suspended', actor: 'Priya' }), 'schools');
  assert.equal(auditKind({ action: 'tenant.plan_changed', actor: 'Priya' }), 'plans');
  assert.equal(auditKind({ action: 'claude_addon.switched_on', actor: 'Priya (platform)' }), 'claude');
  assert.equal(auditKind({ action: 'student.updated', actor: 'Priya as Lakshmi' }), 'access');
  assert.equal(auditKind({ action: 'role_grant.created', actor: 'Priya' }), 'team');
  assert.equal(auditKind({ action: 'auth.signed_in', actor: 'Priya' }), 'signins');
});

test('audit: the trail by day, filtered by kind and by a search, with what was asked', async () => {
  const entries = [
    { id: '1', at: '2026-11-01T10:00:00Z', action: 'school.suspended', summary: 'Suspended the school', reason: 'Fees unpaid', actor: 'Priya', trail: 'platform', schoolId: 's1', schoolName: 'Lotus Valley' },
    { id: '2', at: '2026-11-01T09:00:00Z', action: 'plan.created', summary: 'Created plan Basic', reason: null, actor: 'Priya', trail: 'platform', schoolId: null, schoolName: null },
    { id: '3', at: '2026-10-30T09:00:00Z', action: 'claude_addon.switched_on', summary: 'Switched the Claude add-on on', reason: 'Order form', actor: 'Ravi (platform)', trail: 'school', schoolId: 's2', schoolName: 'Sunrise' },
  ];
  const asked = [];
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant({ user: { id: 'op', name: 'Priya', roles: ['platform_operator'] } }) },
        h(PlatformAuditScreen, { schools: { audit: async (days, signIns) => (asked.push([days, signIns]), entries) } }),
      ),
    );
  });
  await settle();
  const q = (s) => container.querySelector(s);
  const all = (s) => [...container.querySelectorAll(s)];
  assert.deepEqual(asked, [[{ days: 30 }, false]]);
  assert.equal(all('[data-entry]').length, 3);
  assert.equal(all('[data-day]').length, 2);
  assert.match(q('[data-entry="1"]').textContent, /Fees unpaid/);
  await act(async () => q('[data-part="kinds"] [data-kind="claude"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(all('[data-entry]').length, 1);
  await act(async () => q('[data-field="sign-ins"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await settle();
  assert.deepEqual(asked.at(-1), [{ days: 30 }, true]);
  await act(async () => q('[data-part="window"] [data-days="custom"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await settle();
  assert.ok(q('[data-part="custom-range"]'), 'Custom shows a picker for each end');
  const [range] = asked.at(-1);
  assert.ok(range.from && range.to && range.from <= range.to, 'and asks for that span');
  await act(async () => root.unmount());
});

test('team: your own card has no actions; disabling needs a reason and sends it; inviting shows the password once', async () => {
  const ROLES = [{ key: 'lms_operator', name: 'LMS operator' }, { key: 'platform_operator', name: 'Operator' }];
  let members = [
    { id: 'me', name: 'Priya Venkatesh', email: 'p@x', phone: null, status: 'active', roles: ['platform_operator'], lastSignInAt: null, joinedAt: '2026-10-01T00:00:00Z', isYou: true },
    { id: 'k', name: 'Kavya Raman', email: 'k@x', phone: null, status: 'active', roles: ['lms_operator'], lastSignInAt: '2026-11-01T00:00:00Z', joinedAt: '2026-10-02T00:00:00Z', isYou: false },
  ];
  const calls = [];
  const source = {
    list: async () => ({ members, roles: ROLES }),
    invite: async (body) => (calls.push(['invite', body]), { member: { ...members[1], id: 'n', name: body.name, email: body.email }, temporaryPassword: 'abcd-efgh-jkmn' }),
    setRoles: async (id, roles) => (calls.push(['roles', id, roles]), members[1]),
    setStatus: async (id, status, reason) => {
      calls.push(['status', id, status, reason]);
      members = members.map((m) => (m.id === id ? { ...m, status } : m));
      return members[1];
    },
  };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'me', name: 'Priya', roles: ['platform_operator'] } }) }, h(PlatformTeamScreen, { source })));
  });
  await settle();
  // The forms open in dialogs, which are portals: the page first, then the dialog (S4-PLT-65).
  const q = (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`);
  const click = (el) => act(async () => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  const type = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  };
  assert.equal(q('[data-member="me"] [data-part="toggle-status"]'), null, 'no actions on your own card');
  await click(q('[data-member="k"] [data-part="toggle-status"]'));
  assert.equal(container.querySelector('[data-form="member-status"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="member-status"]'), 'it is in a dialog');
  await click(q('[data-member="k"] [data-part="confirm-status"]'));
  assert.match(q('[data-member="k"] [data-part="refused"]').textContent, /Say why/);
  await type(q('[data-member="k"] [data-field="member-reason"]'), 'Left the company');
  await click(q('[data-member="k"] [data-part="confirm-status"]'));
  await settle();
  assert.deepEqual(calls.at(-1), ['status', 'k', 'disabled', 'Left the company']);
  assert.match(q('[data-member="k"] [data-part="member-status"]').textContent, /Disabled/);

  await click(q('[data-part="add-member"]'));
  assert.equal(container.querySelector('[data-form="invite"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="invite"]'), 'it is in a dialog');
  await type(q('[data-form="invite"] [data-field="name"]'), 'Arjun Pillai');
  await type(q('[data-form="invite"] [data-field="email"]'), 'arjun@x.example');
  await click(q('[data-part="invite"]'));
  await settle();
  assert.deepEqual(calls.at(-1), ['invite', { name: 'Arjun Pillai', email: 'arjun@x.example', roles: ['platform_operator'] }]);
  assert.equal(q('[data-part="invited-password"]').textContent, 'abcd-efgh-jkmn');
  void TeamError;
  await act(async () => root.unmount());
});

test('announcements: a draft is checked, then published with only what was typed, and the list shows its state', async () => {
  assert.equal(announcementFromDraft({ title: 'ab', body: 'Body', tone: 'info', starts: '', ends: '' }).problem, 'heading');
  assert.equal(announcementFromDraft({ title: 'Title', body: '', tone: 'info', starts: '', ends: '' }).problem, 'body');
  assert.equal(announcementFromDraft({ title: 'Title', body: 'Body', tone: 'info', starts: '2026-11-05T10:00', ends: '2026-11-04T10:00' }).problem, 'ends');
  assert.deepEqual(announcementFromDraft({ title: ' Title ', body: 'Body', tone: 'maintenance', starts: '', ends: '' }).body, { title: 'Title', body: 'Body', tone: 'maintenance' });

  let list = [];
  const sent = [];
  const source = {
    live: async () => [],
    list: async () => list,
    create: async (body) => {
      sent.push(body);
      list = [{ id: 'n1', ...body, startsAt: '2026-11-01T00:00:00Z', endsAt: null, state: 'live', createdBy: 'Priya', createdAt: '2026-11-01T00:00:00Z' }];
      return list[0];
    },
    withdraw: async () => list[0],
  };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Priya', roles: ['platform_operator'] } }) }, h(PlatformAnnouncementsScreen, { source })));
  });
  await settle();
  const q = (sel) => container.querySelector(sel);
  const type = async (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  };
  assert.ok(q('[data-part="none"]'));
  await type(q('[data-field="title"]'), 'Maintenance on Sunday');
  await type(q('[data-field="body"]'), 'The console is down 2 to 4 am.');
  assert.match(q('[data-part="preview"]').textContent, /Maintenance on Sunday/);
  await act(async () => q('[data-part="publish"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await settle();
  assert.deepEqual(sent, [{ title: 'Maintenance on Sunday', body: 'The console is down 2 to 4 am.', tone: 'info' }]);
  assert.match(q('[data-announcement="n1"] [data-part="state"]').textContent, /Live/);
  await act(async () => root.unmount());
});

test('billing: periods mean India-time spans, the year by default; paying needs a reference and sends it', async () => {
  const at = new Date('2026-11-10T20:00:00Z'); // 11 Nov in India
  assert.deepEqual(periodSpan('month', at), { from: '2026-11-01', to: '2026-11-11' });
  assert.deepEqual(periodSpan('quarter', at), { from: '2026-09-01', to: '2026-11-11' });
  assert.deepEqual(periodSpan('year', at), { from: '2026-01-01', to: '2026-11-11' });

  const inv = {
    id: 'i1', number: 'CO-2026-10-0001', schoolId: 's', schoolName: 'Greenwood', schoolState: null, month: '2026-10-01',
    planName: 'Premium', priceBasis: 'per_student_year', students: 156, unitPaise: 119_900, taxablePaise: 1_558_700,
    cgstPaise: 0, sgstPaise: 0, igstPaise: 280_566, totalPaise: 1_839_266, status: 'issued', overdue: true,
    issuedAt: '2026-10-01T00:00:00Z', dueAt: '2026-10-16T00:00:00Z', paidAt: null, paidReference: null, voidReason: null,
  };
  const asked = [];
  const paid = [];
  const source = {
    list: async (from, to) => (asked.push([from, to]), {
      from, to, invoices: [inv],
      totals: { invoices: 1, billedPaise: 1_839_266, collectedPaise: 0, outstandingPaise: 1_839_266, overduePaise: 1_839_266, overdueSchools: 1, gstPaise: 280_566 },
    }),
    run: async () => ({ made: 0, alreadyBilled: 1, inTrial: 0, noPlan: 0, nothingDue: 0 }),
    markPaid: async (id, ref) => (paid.push([id, ref]), { ...inv, status: 'paid' }),
    void: async () => inv,
    gst: async () => new Blob(['x']),
  };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Priya', roles: ['platform_operator'] } }) }, h(BillingScreen, { source })));
  });
  await settle();
  // Marking paid opens in a dialog, a portal: the page first, then the dialog (S4-PLT-65).
  const q = (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`);
  const click = (el) => act(async () => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(asked[0][0].slice(5), '01-01', 'this year by default');
  assert.match(q('[data-part="tile-overdue"]').textContent, /1 school overdue/);
  assert.match(q('[data-invoice="i1"] [data-part="status"]').textContent, /Overdue/);
  await click(q('[data-part="mark-paid"]'));
  assert.equal(container.querySelector('[data-form="mark-paid"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="mark-paid"]'), 'it is in a dialog');
  await click(q('[data-part="confirm"]'));
  assert.match(q('[data-part="refused"]').textContent, /payment reference/);
  await act(async () => {
    const el = q('[data-field="reference"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, 'UTR 4521');
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await click(q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(paid, [['i1', 'UTR 4521']]);
  await click(q('[data-part="period"] [data-period="custom"]'));
  assert.ok(q('[data-part="custom-range"]'), 'Custom from/to, always');
  await act(async () => root.unmount());
});

test('flags: a school switched on sends exactly that, and the count follows', async () => {
  let flag = {
    key: 'new_report_card', name: 'New report card', description: 'NEP holistic card', defaultOn: false, onFor: 0, createdAt: '2026-11-01T00:00:00Z',
    schools: [{ schoolId: 'a', schoolName: 'Greenwood', setting: 'default', enabled: false }, { schoolId: 'b', schoolName: 'Lotus', setting: 'default', enabled: false }],
  };
  const sent = [];
  const source = {
    list: async () => [flag],
    create: async () => flag,
    setDefault: async () => flag,
    setForSchool: async (key, id, setting) => {
      sent.push([key, id, setting]);
      flag = { ...flag, onFor: 1, schools: flag.schools.map((s) => (s.schoolId === id ? { ...s, setting, enabled: true } : s)) };
      return flag;
    },
  };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Priya', roles: ['platform_operator'] } }) }, h(FlagsScreen, { source })));
  });
  await settle();
  const q = (sel) => container.querySelector(sel);
  assert.match(q('[data-part="on-for"]').textContent, /On for 0 of 2/);
  await act(async () => q('[data-school="b"] [data-setting="on"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  await settle();
  assert.deepEqual(sent, [['new_report_card', 'b', 'on']]);
  assert.match(q('[data-part="on-for"]').textContent, /On for 1 of 2/);
  await act(async () => root.unmount());
});

test('flags: the new-flag form opens in a dialog over the list, not in the page under it', async () => {
  const flag = { key: 'k', name: 'K', description: '', defaultOn: false, onFor: 0, createdAt: '2026-11-01T00:00:00Z', schools: [] };
  const source = { list: async () => [flag], create: async () => flag, setDefault: async () => flag, setForSchool: async () => flag };
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Priya', roles: ['platform_operator'] } }) }, h(FlagsScreen, { source })));
  });
  await settle();
  await act(async () => container.querySelector('[data-part="add-flag"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
  assert.equal(container.querySelector('[data-form="flag"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="flag"]'), 'it is in a dialog');
  await act(async () => root.unmount());
});
