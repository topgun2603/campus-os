import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The support desk, adoption health and the sandbox reset screens (S4-PLT-02),
 * against fake sources that record what they were asked.
 *
 * What matters: all five states on each screen; a school's raise and reply and
 * the platform's assign, reply and close send what was asked; a ticket closed
 * in the meantime (409) reloads rather than retrying; offline refuses on the
 * screen with nothing sent; each adoption component is shown with its figures
 * and one with nothing to measure says so; the reset is offered only on a
 * sandbox, and only goes out once the slug is typed; and Hindi is whole.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/support',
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
const { SchoolSupportScreen, schoolSupportStatus, schoolTickets } = await import('../dist-test/support/SchoolSupportScreen.js');
const { deskTickets, SupportDeskScreen, supportDeskStatus, visibleTickets } = await import('../dist-test/platform/SupportDeskScreen.js');
const { AdoptionScreen, adoptionStatus, componentFigure, weakestSignal } = await import('../dist-test/platform/AdoptionScreen.js');
const { SupportError } = await import('../dist-test/platform/support.source.js');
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
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'u', name: 'U', roles: ['principal'] } }) }, screen));
  });
  await settle();
  return {
    container,
    // A form opens in a dialog, which is a portal: look in the page first, then in the dialog (S4-PLT-65).
    q: (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`),
    all: (sel) => {
      const own = [...container.querySelectorAll(sel)];
      return own.length ? own : [...window.document.querySelectorAll(`[role="dialog"] ${sel}`)];
    },
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const offline = async (fn) => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await fn();
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
};

// ----------------------------------------------------------------- fixtures

const summary = (over = {}) => ({
  id: 'tk-1',
  number: 1,
  subject: 'Receipts show the wrong campus',
  category: 'bug',
  priority: 'urgent',
  status: 'open',
  raisedBy: 'A Head',
  assignedTo: null,
  lastActivityAt: '2026-10-28T09:30:00.000Z',
  createdAt: '2026-10-28T09:00:00.000Z',
  ...over,
});
const message = (over = {}) => ({
  id: 'm-1',
  side: 'school',
  author: 'A Head',
  body: 'Since Monday every receipt says North.',
  createdAt: '2026-10-28T09:00:00.000Z',
  ...over,
});
const ticket = (over = {}) => ({ ...summary(), closedAt: null, closedBy: null, messages: [message()], ...over });
const queued = (over = {}) => ({
  ...summary(),
  schoolId: 'sch-1',
  schoolName: 'Greenwood Public',
  schoolSlug: 'greenwood',
  assignedToId: null,
  ...over,
});
const counts = { open: 1, inProgress: 0, waitingOnSchool: 0, closed: 0 };

function fakeSchool({ list, get, raise, reply } = {}) {
  const calls = { list: 0, raise: [], reply: [] };
  return {
    calls,
    source: {
      list: async () => {
        calls.list += 1;
        return list ? list(calls.list) : [summary()];
      },
      get: async (id) => (get ? get(id) : ticket({ id })),
      raise: async (body) => {
        calls.raise.push(body);
        return raise ? raise(body) : ticket({ id: 'tk-new', number: 2, subject: body.subject });
      },
      reply: async (id, body) => {
        calls.reply.push([id, body]);
        return reply ? reply(id, body) : ticket({ id, messages: [message(), message({ id: 'm-2', body })] });
      },
    },
  };
}

function fakeDesk({ queue, get, assign, reply, close } = {}) {
  const calls = { queue: 0, assign: [], reply: [], close: [] };
  const platform = (over = {}) => ({ ...ticket(), schoolId: 'sch-1', schoolName: 'Greenwood Public', ...over });
  return {
    calls,
    source: {
      queue: async () => {
        calls.queue += 1;
        return queue ? queue(calls.queue) : { items: [queued()], counts };
      },
      get: async (schoolId, id) => (get ? get(schoolId, id) : platform()),
      assign: async (s, id) => {
        calls.assign.push([s, id]);
        return assign ? assign() : platform({ status: 'in_progress', assignedTo: 'Gowtham (platform)' });
      },
      reply: async (s, id, body) => {
        calls.reply.push([s, id, body]);
        return reply ? reply() : platform({ status: 'waiting_on_school' });
      },
      close: async (s, id, note) => {
        calls.close.push([s, id, note]);
        if (close) return close();
        return platform({ status: 'closed', closedAt: '2026-10-28T10:00:00.000Z', closedBy: 'Gowtham (platform)' });
      },
    },
  };
}

const component = (key, score, numerator, denominator) => ({ key, score, numerator, denominator, basis: `basis ${key}` });
const school = (over = {}) => ({
  schoolId: 'sch-1',
  schoolName: 'Greenwood Public',
  schoolSlug: 'greenwood',
  isSandbox: false,
  score: 55,
  band: 'watch',
  components: [
    component('logins', 80, 8, 10),
    component('attendance', 50, 10, 20),
    component('online_fees', 40, 400000, 1000000),
    component('homework', null, 0, 0),
  ],
  ...over,
});
const overview = (items) => ({ windowDays: 30, asOf: '2026-10-28T00:00:00.000Z', basis: 'The mean of four components.', items });

function fakeAdoption({ overviewOf, reset } = {}) {
  const calls = { overview: 0, reset: [] };
  return {
    calls,
    source: {
      overview: async () => {
        calls.overview += 1;
        return overviewOf ? overviewOf(calls.overview) : overview([school(), school({ schoolId: 'sch-2', schoolName: 'Demo', schoolSlug: 'demo', isSandbox: true })]);
      },
      reset: async (id, confirm) => {
        calls.reset.push([id, confirm]);
        if (reset) return reset();
        return { schoolId: id, schoolSlug: confirm, tablesCleared: 3, rowsDeleted: 42, restored: {} };
      },
    },
  };
}

// ----------------------------------------------------------- the school's desk

test('school: skeleton while loading, then the tickets with their status', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const m = await mount(h(SchoolSupportScreen, { source: fakeSchool({ list: async () => (await gate, [summary()]) }).source }));
  assert.ok(m.q('[data-skeleton="school-support"]'), 'loading draws the skeleton');
  release();
  await settle();
  assert.match(m.q('[data-ticket="tk-1"]').textContent, /Receipts show the wrong campus/);
  assert.match(m.q('[data-ticket="tk-1"]').textContent, /Open/);
  await m.unmount();
});

test('school: empty offers to raise one; no permission names the module; error retries; offline says so', async () => {
  const empty = await mount(h(SchoolSupportScreen, { source: fakeSchool({ list: async () => [] }).source }));
  assert.match(empty.container.textContent, /You have not raised any tickets/);
  await empty.unmount();

  const denied = await mount(
    h(SchoolSupportScreen, {
      source: fakeSchool({
        list: async () => {
          throw new SupportError(403);
        },
      }).source,
    }),
  );
  assert.equal(schoolSupportStatus({ t, tickets: null, failure: 403, roles: [], onRetry: noop, onRaise: noop }).kind, 'noPermission');
  assert.doesNotMatch(denied.container.textContent, /Receipts/);
  await denied.unmount();

  const failing = await mount(
    h(SchoolSupportScreen, {
      source: fakeSchool({
        list: async (n) => {
          if (n === 1) throw new SupportError(502);
          return [summary()];
        },
      }).source,
    }),
  );
  assert.match(failing.container.textContent, /could not be loaded/);
  await click(failing.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(failing.q('[data-ticket="tk-1"]'));
  await failing.unmount();

  const off = await mount(
    h(SchoolSupportScreen, {
      source: fakeSchool({
        list: async () => {
          throw new SupportError(0);
        },
      }).source,
    }),
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

test('school: raising sends the subject, body, category and priority; offline sends nothing', async () => {
  const { source, calls } = fakeSchool();
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="raise"]'));
  await type(m.q('[data-field="subject"]'), 'Marks will not publish');
  await type(m.q('[data-field="body"]'), 'The button does nothing.');

  await offline(async () => {
    await click(m.q('[data-part="send"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.raise.length, 0);
  });

  await click(m.q('[data-part="send"]'));
  await settle();
  assert.deepEqual(calls.raise, [
    { subject: 'Marks will not publish', body: 'The button does nothing.', category: 'other', priority: 'normal' },
  ]);
  assert.match(m.q('[data-part="support-message"]').textContent, /Your ticket was sent/);
  await m.unmount();
});

test('school: an empty subject is not sent', async () => {
  const { source, calls } = fakeSchool();
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="raise"]'));
  await click(m.q('[data-part="send"]'));
  assert.equal(calls.raise.length, 0);
  assert.ok(m.q('[data-part="refused"]'));
  await m.unmount();
});

test('school: opening a ticket shows the thread; a reply is sent; a closed ticket takes none', async () => {
  const { source, calls } = fakeSchool();
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="open-ticket"]'));
  await settle();
  assert.match(m.q('[data-part="thread"]').textContent, /Since Monday every receipt says North/);
  await type(m.q('[data-field="reply"]'), 'Any news?');
  await click(m.q('[data-part="reply"]'));
  await settle();
  assert.deepEqual(calls.reply, [['tk-1', 'Any news?']]);
  assert.match(m.q('[data-part="support-message"]').textContent, /Your reply was sent/);
  await m.unmount();

  const closed = await mount(
    h(SchoolSupportScreen, {
      source: fakeSchool({
        list: async () => [summary({ status: 'closed' })],
        get: (id) => ticket({ id, status: 'closed', closedAt: '2026-10-28T10:00:00.000Z' }),
      }).source,
    }),
  );
  await click(closed.q('[data-part="open-ticket"]'));
  await settle();
  assert.ok(closed.q('[data-part="closed-note"]'));
  assert.equal(closed.q('[data-part="reply"]'), null, 'no reply box on a closed ticket');
  await closed.unmount();
});

test('school: a closed ticket is rated 1 to 5 once, and the rating is shown after (S4-PLT-33)', async () => {
  const rated = [];
  const { source } = fakeSchool({
    list: async () => [summary({ status: 'closed' })],
    get: (id) => ticket({ id, status: 'closed', closedAt: '2026-10-28T10:00:00.000Z', rating: null, ratingComment: null }),
  });
  source.rate = async (id, rating, comment) => {
    rated.push([id, rating, comment]);
    return ticket({ id, status: 'closed', closedAt: '2026-10-28T10:00:00.000Z', rating, ratingComment: comment || null });
  };
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="open-ticket"]'));
  await settle();
  assert.equal(m.q('[data-part="send-rating"]').disabled, true, 'no rating without stars');
  await click(m.q('[data-star="4"]'));
  await type(m.q('[data-field="rate-comment"]'), 'Quick and clear.');
  await click(m.q('[data-part="send-rating"]'));
  await settle();
  assert.deepEqual(rated, [['tk-1', 4, 'Quick and clear.']]);
  assert.match(m.q('[data-part="rated"]').textContent, /You rated this 4 of 5: Quick and clear\./);
  assert.equal(m.q('[data-part="rate"]'), null, 'asked once');
  await m.unmount();

  const open = await mount(h(SchoolSupportScreen, { source: fakeSchool().source }));
  await click(open.q('[data-part="open-ticket"]'));
  await settle();
  assert.equal(open.q('[data-part="rate"]'), null, 'an open ticket is not rated');
  await open.unmount();
});

test('school: a reply to a ticket closed in the meantime reloads rather than retrying', async () => {
  const { source, calls } = fakeSchool({
    reply: async () => {
      throw new SupportError(409, 'closed', 'ticket_closed');
    },
  });
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="open-ticket"]'));
  await settle();
  await type(m.q('[data-field="reply"]'), 'Hello?');
  await click(m.q('[data-part="reply"]'));
  await settle();
  assert.equal(calls.reply.length, 1, 'sent once, not retried');
  assert.equal(calls.list, 2, 'the list was reloaded');
  assert.match(m.q('[data-part="support-message"]').textContent, /closed in the meantime/);
  await m.unmount();
});

// ------------------------------------------------------- the platform's desk

test('desk: the queue with counts, open work shown, and a filter by status', async () => {
  const items = [
    queued(),
    queued({ id: 'tk-2', number: 2, subject: 'Waiting one', status: 'waiting_on_school', assignedTo: 'Meena (platform)' }),
    queued({ id: 'tk-3', number: 3, subject: 'Done one', status: 'closed' }),
  ];
  const { source } = fakeDesk({ queue: async () => ({ items, counts: { open: 1, inProgress: 0, waitingOnSchool: 1, closed: 1 } }) });
  const m = await mount(h(SupportDeskScreen, { source }));
  assert.equal(m.all('[data-ticket]').length, 3);
  assert.match(m.q('[data-part="counts"]').textContent, /1 open, 0 in progress, 1 waiting on the school/);
  assert.match(m.q('[data-ticket="tk-1"]').textContent, /Nobody yet/);
  await click(m.q('[data-filter="closed"]'));
  assert.deepEqual(m.all('[data-ticket]').map((r) => r.getAttribute('data-ticket')), ['tk-3']);
  assert.deepEqual(visibleTickets(items, 'all').length, 3);
  await m.unmount();
});

test('desk: search, priority, whose and the day raised narrow the list; it pages past ten (S4-WEB-48)', async () => {
  const items = Array.from({ length: 14 }, (_, i) =>
    queued({
      id: `tk-${i + 1}`,
      number: i + 1,
      subject: i === 4 ? 'Fee receipt wrong term' : `Question ${i + 1}`,
      schoolName: i % 2 ? 'Lotus Valley' : 'Greenwood Public',
      priority: i < 3 ? 'urgent' : 'normal',
      assignedToId: i === 1 ? 'u' : null, // the signed-in operator in mount()
      assignedTo: i === 1 ? 'Ops (platform)' : null,
      createdAt: `2026-10-${String(10 + i).padStart(2, '0')}T06:00:00.000Z`,
    }),
  );
  const f = { filter: 'all', priority: 'any', assignee: 'any', search: '', from: '', to: '', me: 'u' };
  assert.equal(deskTickets(items, { ...f, priority: 'urgent' }).length, 3);
  assert.deepEqual(deskTickets(items, { ...f, assignee: 'mine' }).map((i) => i.id), ['tk-2']);
  assert.equal(deskTickets(items, { ...f, assignee: 'none' }).length, 13);
  assert.deepEqual(deskTickets(items, { ...f, search: 'receipt' }).map((i) => i.id), ['tk-5']);
  assert.deepEqual(deskTickets(items, { ...f, search: '#12' }).map((i) => i.id), ['tk-12']);
  assert.equal(deskTickets(items, { ...f, search: 'lotus' }).length, 7);
  assert.deepEqual(deskTickets(items, { ...f, from: '2026-10-20', to: '2026-10-21' }).map((i) => i.id), ['tk-11', 'tk-12']);

  const { source } = fakeDesk({ queue: async () => ({ items, counts: { open: 14, inProgress: 0, waitingOnSchool: 0, closed: 0 } }) });
  const m = await mount(h(SupportDeskScreen, { source }));
  assert.equal(m.all('[data-ticket]').length, 10, 'ten a page');
  await click(m.q('[data-priority-filter="urgent"]'));
  assert.equal(m.all('[data-ticket]').length, 3);
  await click(m.q('[data-priority-filter="any"]'));
  await click(m.q('[data-assignee-filter="mine"]'));
  assert.deepEqual(m.all('[data-ticket]').map((r) => r.getAttribute('data-ticket')), ['tk-2']);
  await click(m.q('[data-assignee-filter="any"]'));
  await type(m.q('[data-part="search"]'), 'nothing like this');
  assert.match(m.q('[data-part="no-match"]').textContent, /No ticket matches/);
  await m.unmount();
});

test('desk: assign, reply and close send what was asked, for the right school and ticket', async () => {
  const { source, calls } = fakeDesk();
  const m = await mount(h(SupportDeskScreen, { source }));
  // 'View', not 'Open': a ticket's status is Open, and the button beside it read the same (S4-WEB-47).
  assert.match(m.q('[data-part="open"]').textContent, /^View$/);
  assert.ok(m.q('[data-part="open"] svg'), 'with its icon');
  await click(m.q('[data-part="open"]'));
  await settle();
  assert.match(m.q('[data-part="thread"]').textContent, /Greenwood Public/);
  assert.equal(m.container.querySelector('[data-part="thread"]'), null, 'the ticket is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-part="thread"]'), 'the ticket is in a dialog');

  await click(m.q('[data-part="assign"]'));
  await settle();
  assert.deepEqual(calls.assign, [['sch-1', 'tk-1']]);
  assert.match(m.q('[data-part="desk-message"]').textContent, /Assigned to you/);

  await type(m.q('[data-field="reply"]'), 'Looking now.');
  await click(m.q('[data-part="reply"]'));
  await settle();
  assert.deepEqual(calls.reply, [['sch-1', 'tk-1', 'Looking now.']]);

  await type(m.q('[data-field="note"]'), 'Fixed in 1.4.');
  await click(m.q('[data-part="close"]'));
  await settle();
  assert.deepEqual(calls.close, [['sch-1', 'tk-1', 'Fixed in 1.4.']]);
  assert.match(m.q('[data-part="closed-note"]').textContent, /Closed by Gowtham/);
  assert.equal(m.q('[data-part="close"]'), null, 'a closed ticket offers no more actions');
  await m.unmount();
});

test('desk: closing a closed ticket (409) reloads the queue; offline sends nothing', async () => {
  const { source, calls } = fakeDesk({
    close: async () => {
      throw new SupportError(409, 'closed', 'ticket_closed');
    },
  });
  const m = await mount(h(SupportDeskScreen, { source }));
  await click(m.q('[data-part="open"]'));
  await settle();
  await offline(async () => {
    await click(m.q('[data-part="close"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.close.length, 0);
  });
  await click(m.q('[data-part="close"]'));
  await settle();
  assert.equal(calls.close.length, 1);
  assert.equal(calls.queue, 2, 'reloaded');
  assert.match(m.q('[data-part="desk-message"]').textContent, /already closed/);
  await m.unmount();
});

test('desk: empty, no permission, error with retry, and offline', async () => {
  const empty = await mount(h(SupportDeskScreen, { source: fakeDesk({ queue: async () => ({ items: [], counts: { open: 0, inProgress: 0, waitingOnSchool: 0, closed: 0 } }) }).source }));
  assert.match(empty.container.textContent, /No school has raised a ticket/);
  await empty.unmount();

  assert.equal(supportDeskStatus({ t, queue: null, failure: 403, roles: [], onRetry: noop }).kind, 'noPermission');
  const denied = await mount(
    h(SupportDeskScreen, {
      source: fakeDesk({
        queue: async () => {
          throw new SupportError(403);
        },
      }).source,
    }),
  );
  assert.doesNotMatch(denied.container.textContent, /Greenwood/);
  await denied.unmount();

  const failing = await mount(
    h(SupportDeskScreen, {
      source: fakeDesk({
        queue: async (n) => {
          if (n === 1) throw new SupportError(500);
          return { items: [queued()], counts };
        },
      }).source,
    }),
  );
  assert.match(failing.container.textContent, /could not be loaded/);
  await click(failing.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(failing.q('[data-ticket="tk-1"]'));
  await failing.unmount();

  const off = await mount(
    h(SupportDeskScreen, {
      source: fakeDesk({
        queue: async () => {
          throw new SupportError(0);
        },
      }).source,
    }),
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

// ------------------------------------------------------------- adoption health

test('adoption: each component is shown with its figures, and one with nothing to measure says so', async () => {
  const { source } = fakeAdoption();
  const m = await mount(h(AdoptionScreen, { source }));
  const row = m.q('[data-school="sch-1"]');
  assert.match(row.querySelector('[data-part="score"]').textContent, /55/);
  assert.match(row.querySelector('[data-component="logins"]').textContent, /80% \(8 of 10\)/);
  assert.match(row.querySelector('[data-component="attendance"]').textContent, /50% \(10 of 20\)/);
  assert.match(row.querySelector('[data-component="online_fees"]').textContent, /40% \(4000 of 10000\)/, 'fees in rupees');
  assert.match(row.querySelector('[data-component="homework"]').textContent, /nothing to measure/);
  assert.match(m.q('[data-part="basis"]').textContent, /Last 30 days/);
  await m.unmount();
});

test('adoption: a school with no data has no score, not a zero', async () => {
  const none = school({ score: null, band: 'no_data', components: ['logins', 'attendance', 'online_fees', 'homework'].map((k) => component(k, null, 0, 0)) });
  const m = await mount(h(AdoptionScreen, { source: fakeAdoption({ overviewOf: () => overview([none]) }).source }));
  const row = m.q('[data-school="sch-1"]');
  assert.match(row.querySelector('[data-part="score"]').textContent, /No score yet/);
  assert.match(row.textContent, /No data/);
  assert.doesNotMatch(row.querySelector('[data-part="score"]').textContent, /^0$/);
  assert.equal(componentFigure(t, component('logins', null, 0, 0)), 'nothing to measure');
  await m.unmount();
});

test('adoption: the reset is offered on a sandbox only, and goes out only once the slug is typed', async () => {
  const { source, calls } = fakeAdoption();
  const m = await mount(h(AdoptionScreen, { source }));
  assert.equal(m.q('[data-school="sch-1"] [data-part="reset"]'), null, 'a real school has no reset');
  await click(m.q('[data-school="sch-2"] [data-part="reset"]'));
  await settle();

  const dialog = window.document.body;
  const input = dialog.querySelector('[role="dialog"] input');
  const confirm = [...dialog.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Reset sandbox');
  assert.ok(input && confirm);
  assert.equal(confirm.disabled, true, 'disarmed until the slug is typed');
  await type(input, 'wrong');
  assert.equal(confirm.disabled, true);
  assert.equal(calls.reset.length, 0);

  await type(input, 'demo');
  assert.equal(confirm.disabled, false);
  await click(confirm);
  await settle();
  assert.deepEqual(calls.reset, [['sch-2', 'demo']]);
  assert.match(m.q('[data-part="adoption-message"]').textContent, /42 rows were replaced/);
  assert.equal(calls.overview, 2, 'health is read again after a reset');
  await m.unmount();
});

test('adoption: a refused reset says why and changes nothing on screen', async () => {
  for (const [code, pattern] of [
    ['not_a_sandbox', /not a sandbox/],
    ['reset_blocked', /cannot be deleted/],
    ['confirmation_mismatch', /not the school’s slug/],
  ]) {
    const { source } = fakeAdoption({
      reset: async () => {
        throw new SupportError(code === 'not_a_sandbox' ? 403 : code === 'reset_blocked' ? 409 : 422, '', code);
      },
    });
    const m = await mount(h(AdoptionScreen, { source }));
    await click(m.q('[data-school="sch-2"] [data-part="reset"]'));
    await settle();
    await type(window.document.body.querySelector('[role="dialog"] input'), 'demo');
    await click([...window.document.body.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Reset sandbox'));
    await settle();
    assert.match(window.document.body.querySelector('[role="dialog"] [role="alert"]').textContent, pattern, code);
    await m.unmount();
  }
});

test('adoption: empty, no permission, error with retry, and offline', async () => {
  const empty = await mount(h(AdoptionScreen, { source: fakeAdoption({ overviewOf: () => overview([]) }).source }));
  assert.match(empty.container.textContent, /There are no schools yet/);
  await empty.unmount();

  assert.equal(adoptionStatus({ t, data: null, failure: 403, roles: [], onRetry: noop }).kind, 'noPermission');

  const failing = await mount(
    h(AdoptionScreen, {
      source: fakeAdoption({
        overviewOf: async (n) => {
          if (n === 1) throw new SupportError(500);
          return overview([school()]);
        },
      }).source,
    }),
  );
  assert.match(failing.container.textContent, /could not be loaded/);
  await click(failing.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(failing.q('[data-school="sch-1"]'));
  await failing.unmount();

  const off = await mount(
    h(AdoptionScreen, {
      source: fakeAdoption({
        overviewOf: async () => {
          throw new SupportError(0);
        },
      }).source,
    }),
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

// -------------------------------------------------------------------- Hindi

function leaves(value, path = '') {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return [[path, value]];
  return Object.entries(value).flatMap(([k, v]) => leaves(v, `${path}.${k}`));
}

test('Hindi covers every string of the three screens, and the screens draw it', async () => {
  for (const ns of ['schoolSupport', 'supportDesk', 'adoption']) {
    const en = leaves(t[ns]);
    const hindi = new Map(leaves(hi[ns]));
    for (const [path, value] of en) {
      assert.ok(hindi.has(path), `${ns}${path} has a Hindi string`);
      if (typeof value === 'string') assert.notEqual(hindi.get(path), value, `${ns}${path} is translated`);
    }
  }
  const m = await mount(h(SchoolSupportScreen, { source: fakeSchool().source }), { locale: 'hi' });
  assert.match(m.container.textContent, /सहायता/);
  assert.match(m.container.textContent, /खुला/);
  await m.unmount();
  const a = await mount(h(AdoptionScreen, { source: fakeAdoption().source }), { locale: 'hi' });
  assert.match(a.container.textContent, /अपनाने का स्वास्थ्य/);
  await a.unmount();
});

test('adoption: how to read it, the bands with their ranges, and each signal with what a low one means (S4-WEB-49)', async () => {
  const { source } = fakeAdoption();
  const m = await mount(h(AdoptionScreen, { source }));
  assert.match(m.q('[data-part="how"]').textContent, /score from 0 to 100.*average of four signals/);
  assert.match(m.q('[data-band-range="healthy"]').textContent, /Healthy.*70 to 100/);
  assert.match(m.q('[data-band-range="at_risk"]').textContent, /Below 40/);
  assert.match(m.q('[data-signal="online_fees"]').textContent, /paying cash/);
  await m.unmount();
});

test('adoption: the weakest signal and what to do; band tiles and search narrow the list', async () => {
  assert.equal(weakestSignal(school()).key, 'online_fees');
  assert.equal(weakestSignal(school({ components: [component('logins', 90, 9, 10)] })), null, 'all strong');
  const items = [
    school(),
    school({ schoolId: 'sch-3', schoolName: 'Lotus Valley', score: 82, band: 'healthy', components: [component('logins', 82, 82, 100)] }),
  ];
  const { source } = fakeAdoption({ overviewOf: () => overview(items) });
  const m = await mount(h(AdoptionScreen, { source }));
  assert.match(m.q('[data-school="sch-1"] [data-part="weakest"]').textContent, /Fees collected online: 40%.*switch on online payment/);
  assert.match(m.q('[data-school="sch-3"] [data-part="weakest"]').textContent, /Every signal is strong/);
  assert.match(m.q('[data-tile="average"]').textContent, /69/);
  await click(m.q('[data-tile="healthy"]'));
  assert.deepEqual(m.all('[data-school]').map((e) => e.getAttribute('data-school')), ['sch-3']);
  await click(m.q('[data-filter="all"]'));
  await type(m.q('[data-part="search"]'), 'green');
  assert.deepEqual(m.all('[data-school]').map((e) => e.getAttribute('data-school')), ['sch-1']);
  await m.unmount();
});

// ------------------------------------------------------------- desk actions (S4-PLT-35)

function fullDesk(over = {}) {
  const { source, calls } = fakeDesk(over);
  const platform = (o = {}) => ({ ...ticket(), schoolId: 'sch-1', schoolName: 'Greenwood Public', ...o });
  Object.assign(calls, { note: [], priority: [], waiting: [], reopen: [], assignTo: [], saveReply: [], deleteReply: [] });
  let saved = [{ id: 'r-1', title: 'Add a section', body: 'Go to Settings > Academic year.', updatedBy: 'Ops', updatedAt: '2026-11-02T00:00:00.000Z' }];
  Object.assign(source, {
    note: async (s, id, body) => (calls.note.push([id, body]), platform({ messages: [message(), message({ id: 'm-9', side: 'operator', body, internal: true })] })),
    setPriority: async (s, id, p) => (calls.priority.push([id, p]), platform({ priority: p })),
    waiting: async (s, id) => (calls.waiting.push(id), platform({ status: 'waiting_on_school' })),
    reopen: async (s, id, reason) => (calls.reopen.push([id, reason]), platform({ status: 'open' })),
    assignTo: async (s, id, who) => (calls.assignTo.push([id, who]), platform({ status: 'in_progress', assignedTo: 'Meena (platform)' })),
    operators: async () => [{ id: 'op-2', name: 'Meena' }],
    replies: async () => saved,
    saveReply: async (id, title, body) => (calls.saveReply.push([id, title, body]), (saved = [...saved, { id: 'r-2', title, body, updatedBy: 'Ops', updatedAt: '2026-11-02T00:00:00.000Z' }])),
    deleteReply: async (id) => (calls.deleteReply.push(id), (saved = saved.filter((r) => r.id !== id))),
    late: async () => [{ ticketId: 'tk-1', breach: 'no_reply', minutesOver: 140 }],
  });
  return { source, calls };
}

test('desk: an internal note, priority, waiting on the school, and a saved reply put into the reply box', async () => {
  const { source, calls } = fullDesk();
  const m = await mount(h(SupportDeskScreen, { source }));
  await settle();
  await click(m.q('[data-part="open"]'));
  await settle();
  await type(m.q('[data-field="reply"]'), 'Checked their fee head; label cached.');
  await click(m.q('[data-part="add-note"]'));
  await settle();
  assert.deepEqual(calls.note, [['tk-1', 'Checked their fee head; label cached.']]);
  assert.ok(m.q('[data-internal="true"]'), 'the note is marked internal in the thread');
  assert.match(m.q('[data-internal="true"]').textContent, /school does not see this/);
  assert.equal(calls.reply.length, 0, 'a note is not a reply');
  await click(m.q('[data-set-priority="low"]'));
  await settle();
  assert.deepEqual(calls.priority, [['tk-1', 'low']]);
  await click(m.q('[data-part="waiting"]'));
  await settle();
  assert.deepEqual(calls.waiting, ['tk-1']);
  await m.unmount();
});

test('desk: a closed ticket is reopened only with a reason', async () => {
  const { source, calls } = fullDesk({ get: () => ({ ...ticket({ status: 'closed', closedAt: '2026-10-28T10:00:00.000Z', closedBy: 'Ops' }), schoolId: 'sch-1', schoolName: 'Greenwood Public' }) });
  const m = await mount(h(SupportDeskScreen, { source }));
  await click(m.q('[data-part="open"]'));
  await settle();
  await click(m.q('[data-part="reopen"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  assert.equal(calls.reopen.length, 0);
  await type(m.q('[data-field="reopen-reason"]'), 'Receipts wrong again after the fix');
  await click(m.q('[data-part="reopen"]'));
  await settle();
  assert.deepEqual(calls.reopen, [['tk-1', 'Receipts wrong again after the fix']]);
  await m.unmount();
});

test('desk: a late ticket is flagged and the late-only filter keeps it; saved replies are added and deleted', async () => {
  const items = [queued(), queued({ id: 'tk-2', number: 2, subject: 'Fine one' })];
  const { source, calls } = fullDesk({ queue: async () => ({ items, counts: { open: 2, inProgress: 0, waitingOnSchool: 0, closed: 0 } }) });
  const m = await mount(h(SupportDeskScreen, { source }));
  await settle();
  assert.match(m.q('[data-ticket="tk-1"] [data-part="late"]').textContent, /Late · 2 h/);
  assert.equal(m.q('[data-ticket="tk-2"] [data-part="late"]'), null);
  await click(m.q('[data-part="late-only"]'));
  assert.deepEqual(m.all('[data-ticket]').map((r) => r.getAttribute('data-ticket')), ['tk-1']);

  await click(m.q('[data-part="toggle-replies"]'));
  await settle();
  assert.ok(m.q('[data-reply="r-1"]'));
  await click(m.q('[data-part="new-reply"]'));
  await type(m.q('[data-field="reply-title"]'), 'Receipt reprint');
  await type(m.q('[data-field="reply-body"]'), 'Open Fees > Receipts and press Reprint.');
  await click(m.q('[data-part="save-reply"]'));
  await settle();
  assert.deepEqual(calls.saveReply, [[null, 'Receipt reprint', 'Open Fees > Receipts and press Reprint.']]);
  assert.ok(m.q('[data-reply="r-2"]'));
  await click(m.q('[data-reply="r-1"] [data-part="delete-reply"]'));
  await settle();
  assert.deepEqual(calls.deleteReply, ['r-1']);
  await m.unmount();
});


test('?ticket= opens that ticket on the school screen and on the desk (S4-WEB-70)', async () => {
  window.history.pushState({}, '', '/support?ticket=tk-2');
  try {
    const seen = [];
    const { source } = fakeSchool({ list: async () => [summary(), summary({ id: 'tk-2', number: 2 })], get: async (id) => (seen.push(id), ticket({ id })) });
    const m = await mount(h(SchoolSupportScreen, { source }));
    await settle();
    assert.deepEqual(seen, ['tk-2']);
    assert.ok(window.document.querySelector('[data-dialog="ticket"]'));
    await m.unmount();

    const asked = [];
    const desk = fakeDesk({
      queue: async () => ({ items: [queued(), queued({ id: 'tk-2', number: 2, schoolId: 'sch-9' })], counts }),
      get: async (schoolId, id) => (asked.push([schoolId, id]), { ...ticket({ id }), schoolId, schoolName: 'Other School' }),
    });
    const d = await mount(h(SupportDeskScreen, { source: desk.source }));
    await settle();
    assert.deepEqual(asked, [['sch-9', 'tk-2']]);
    await d.unmount();
  } finally {
    window.history.pushState({}, '', '/support');
  }
});

// ------------------------------------------- the school's filters and paging (S4-WEB-78)

test('school filters: status, search by subject or number, and the day range is inclusive in India', () => {
  const items = [
    summary({ id: 'a', number: 1, subject: 'Receipts wrong', status: 'open', createdAt: '2026-10-28T09:00:00.000Z' }),
    summary({ id: 'b', number: 2, subject: 'Fee report slow', status: 'closed', createdAt: '2026-10-30T20:00:00.000Z' }),
    summary({ id: 'c', number: 12, subject: 'Login help', status: 'waiting_on_school', createdAt: '2026-11-02T01:00:00.000Z' }),
  ];
  const none = { filter: 'all', search: '', from: '', to: '' };
  const ids = (f) => schoolTickets(items, { ...none, ...f }).map((i) => i.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c']);
  assert.deepEqual(ids({ filter: 'closed' }), ['b']);
  assert.deepEqual(ids({ filter: 'waiting_on_school' }), ['c']);
  assert.deepEqual(ids({ search: 'FEE' }), ['b']);
  assert.deepEqual(ids({ search: '#2' }), ['b'], 'a number matches exactly, not 12');
  assert.deepEqual(ids({ from: '2026-10-29', to: '2026-10-31' }), ['b'], 'inclusive both ends');
  // 20:00 UTC on 30 Oct is 01:30 IST on 31 Oct.
  assert.deepEqual(ids({ from: '2026-10-31', to: '2026-10-31' }), ['b']);
  assert.deepEqual(ids({ filter: 'open', search: 'login' }), []);
});

const many = (n) =>
  Array.from({ length: n }, (_, i) => summary({ id: `t-${i + 1}`, number: i + 1, subject: `Ticket ${i + 1}`, status: i < 3 ? 'closed' : 'open' }));

test('school: pages of ten, a filter returns to page one, and counts sit on the pills', async () => {
  const m = await mount(h(SchoolSupportScreen, { source: fakeSchool({ list: async () => many(25) }).source }));
  assert.equal(m.all('tbody tr').length, 10, 'ten rows on the first page');
  assert.match(m.q('[data-filter="closed"]').textContent, /Closed\s*3/);
  assert.match(m.q('[data-filter="all"]').textContent, /All\s*25/);
  const next = m.all('button').find((b) => /next/i.test(b.getAttribute('aria-label') ?? b.textContent));
  await click(next);
  assert.match(m.q('tbody tr').textContent, /Ticket 11(?!\d)/, 'page two starts at the eleventh');
  await click(m.q('[data-filter="closed"]'));
  assert.equal(m.all('tbody tr').length, 3);
  assert.match(m.q('tbody tr').textContent, /Ticket 1(?!\d)/, 'back on page one');
  await m.unmount();
});

test('school: search narrows, no match says so, and Clear filters brings the list back', async () => {
  const m = await mount(h(SchoolSupportScreen, { source: fakeSchool({ list: async () => many(4) }).source }));
  await type(m.q('[data-part="search"]'), 'nothing like this');
  assert.match(m.q('[data-part="no-match"]').textContent, /No ticket matches these filters/);
  assert.equal(m.all('tbody tr').length, 0);
  await click(m.q('[data-part="clear-filters"]'));
  assert.equal(m.q('[data-part="no-match"]'), null);
  assert.equal(m.all('tbody tr').length, 4);
  await m.unmount();
});

test('school: the filter strings are in Hindi and the toolbar draws them', async () => {
  for (const k of ['listSearch', 'raisedFrom', 'raisedTo', 'filterAll', 'listNoMatch', 'clearFilters']) {
    assert.ok(hi.schoolSupport[k] && hi.schoolSupport[k] !== t.schoolSupport[k], `${k} is translated`);
  }
  const m = await mount(h(SchoolSupportScreen, { source: fakeSchool().source }), { locale: 'hi' });
  assert.match(m.q('[data-part="support-toolbar"]').textContent, /सभी/);
  await m.unmount();
});

// ------------------------------------------- images on a message (S4-WEB-79)

const objectUrls = [];
const revokedUrls = [];
globalThis.URL.createObjectURL = () => {
  const url = `blob:test-${objectUrls.length}`;
  objectUrls.push(url);
  return url;
};
globalThis.URL.revokeObjectURL = (url) => revokedUrls.push(url);

const image = (name, type = 'image/png') => new window.File(['x'], name, { type });
const chooseFiles = (input, files) =>
  act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 10));
  });
const fire = (el, type, extra) =>
  act(async () => {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries(extra)) Object.defineProperty(event, key, { value });
    el.dispatchEvent(event);
    await new Promise((r) => setTimeout(r, 10));
  });
const pictures = (m) => m.all('[data-part="picked-image"]');
const attachment = (id, fileName) => ({ id, fileName, contentType: 'image/png', byteSize: 1200, width: 10, height: 10 });

function imageSchool({ get, attachmentOf } = {}) {
  const base = fakeSchool({ get });
  const sent = { raise: [], reply: [], fetched: [] };
  return {
    sent,
    source: {
      ...base.source,
      raise: async (body, images) => {
        sent.raise.push([body, images]);
        return ticket({ id: 'tk-new', number: 2, subject: body.subject });
      },
      reply: async (id, body, images) => {
        sent.reply.push([id, body, images]);
        return ticket({ id, messages: [message(), message({ id: 'm-2', body })] });
      },
      attachment: async (ticketId, attachmentId) => {
        sent.fetched.push([ticketId, attachmentId]);
        return attachmentOf ? attachmentOf(attachmentId) : new window.Blob(['x'], { type: 'image/png' });
      },
    },
  };
}

test('school: images are attached by button, paste and drop, shown as thumbnails, removed, and capped at five', async () => {
  const { source, sent } = imageSchool();
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="raise"]'));
  await type(m.q('[data-field="subject"]'), 'Marks will not publish');
  await type(m.q('[data-field="body"]'), 'See the screenshots.');
  assert.ok(m.q('[data-part="attach-image"]'), 'an Attach image button');
  assert.equal(m.q('input[data-field="images"]').accept, 'image/jpeg,image/png,image/webp');
  assert.equal(m.q('input[data-field="images"]').multiple, true);

  await chooseFiles(m.q('input[data-field="images"]'), [image('one.png'), image('two.jpg', 'image/jpeg')]);
  assert.equal(pictures(m).length, 2);
  assert.match(m.q('[data-part="image-hint"]').textContent, /2 of 5 images/);

  await click(m.all('[data-part="remove-image"]')[0]);
  assert.deepEqual(pictures(m).map((p) => p.getAttribute('data-name')), ['two.jpg']);
  assert.ok(revokedUrls.length >= 1, 'a removed picture’s object URL is let go');

  // Pasted from the clipboard into the message box; plain text pastes are left alone.
  await fire(m.q('[data-field="body"]'), 'paste', { clipboardData: { files: [image('pasted.png')] } });
  assert.equal(pictures(m).length, 2);
  const textPaste = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(textPaste, 'clipboardData', { value: { files: [] } });
  await act(async () => void m.q('[data-field="body"]').dispatchEvent(textPaste));
  assert.equal(textPaste.defaultPrevented, false, 'a text paste is not taken');

  // Dropped onto the composer.
  await fire(m.q('[data-part="drop-zone"]'), 'drop', { dataTransfer: { files: [image('dropped.webp', 'image/webp')], types: ['Files'] } });
  assert.equal(pictures(m).length, 3);

  // A sixth is refused, with a sentence; so is a file that is not a picture.
  await chooseFiles(m.q('input[data-field="images"]'), [image('a.png'), image('b.png'), image('c.png')]);
  assert.equal(pictures(m).length, 5, 'room for five only');
  assert.match(m.q('[data-part="image-problem"]').textContent, /Only 5 images/);
  assert.equal(m.q('[data-part="attach-image"]').disabled, true, 'full: no more to attach');
  await click(m.all('[data-part="remove-image"]')[0]);
  await chooseFiles(m.q('input[data-field="images"]'), [image('notes.pdf', 'application/pdf')]);
  assert.equal(pictures(m).length, 4);
  assert.match(m.q('[data-part="image-problem"]').textContent, /notes\.pdf is not a JPEG, PNG or WebP/);

  await click(m.q('[data-part="send"]'));
  await settle();
  assert.equal(sent.raise.length, 1);
  assert.equal(sent.raise[0][1].length, 4, 'every chosen picture goes with the ticket');
  assert.ok(sent.raise[0][1].every((f) => f instanceof window.File));
  await m.unmount();
  assert.ok(revokedUrls.length >= 5, 'object URLs are revoked when the composer goes');
});

test('school: with no pictures the send carries none; a refused picture says so and sends nothing new', async () => {
  const none = imageSchool();
  const m = await mount(h(SchoolSupportScreen, { source: none.source }));
  await click(m.q('[data-part="raise"]'));
  await type(m.q('[data-field="subject"]'), 'Plain');
  await type(m.q('[data-field="body"]'), 'Only words.');
  await click(m.q('[data-part="send"]'));
  await settle();
  assert.deepEqual(none.sent.raise[0][1], []);
  await m.unmount();

  const refusing = imageSchool();
  refusing.source.reply = async () => {
    throw new SupportError(415, 'Only JPEG, PNG or WebP images can be attached.');
  };
  const r = await mount(h(SchoolSupportScreen, { source: refusing.source }));
  await click(r.q('[data-part="open-ticket"]'));
  await settle();
  await chooseFiles(r.q('input[data-field="images"]'), [image('x.png')]);
  await type(r.q('[data-field="reply"]'), 'With a picture');
  await click(r.q('[data-part="reply"]'));
  await settle();
  assert.match(r.q('[data-part="refused"]').textContent, /did not accept one of the pictures/);
  assert.equal(pictures(r).length, 1, 'the picture is still there to remove or retry');
  await r.unmount();
});

test('school: offline, attaching is switched off with a short line', async () => {
  const { source } = imageSchool();
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="raise"]'));
  await offline(async () => {
    await act(async () => void window.dispatchEvent(new window.Event('offline')));
    assert.equal(m.q('[data-part="attach-image"]').disabled, true);
    assert.match(m.q('[data-part="image-hint"]').textContent, /You are offline, so pictures cannot be attached/);
    await chooseFiles(m.q('input[data-field="images"]'), [image('x.png')]);
    assert.equal(pictures(m).length, 0, 'nothing is gathered offline');
  });
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  assert.equal(m.q('[data-part="attach-image"]').disabled, false);
  await m.unmount();
});

test('school: a message shows its pictures as thumbnails - skeleton first, retry on a failure - and one opens full size', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  let failed = false;
  const { source, sent } = imageSchool({
    get: (id) =>
      ticket({
        id,
        messages: [message({ attachments: [attachment('att-1', 'receipt.png'), attachment('att-2', 'phone.png')] }), message({ id: 'm-2', body: 'No pictures here', attachments: [] })],
      }),
    attachmentOf: async (attachmentId) => {
      if (attachmentId === 'att-1') {
        await gate;
        return new window.Blob(['x'], { type: 'image/png' });
      }
      if (!failed) {
        failed = true;
        throw new SupportError(500);
      }
      return new window.Blob(['y'], { type: 'image/png' });
    },
  });
  const m = await mount(h(SchoolSupportScreen, { source }));
  await click(m.q('[data-part="open-ticket"]'));
  await settle();
  assert.equal(m.all('[data-part="message-images"] > li').length, 2);
  assert.ok(m.q('[data-attachment="att-1"] [data-part="thumb-loading"]'), 'a skeleton while it loads');
  assert.ok(m.q('[data-attachment="att-2"] [data-part="thumb-error"]'), 'an error tile when one fails');
  await act(async () => release());
  await settle();
  assert.ok(m.q('[data-attachment="att-1"] [data-part="open-image"]'), 'the thumbnail once it has loaded');
  await click(m.q('[data-attachment="att-2"] [data-part="thumb-retry"]'));
  await settle();
  assert.ok(m.q('[data-attachment="att-2"] [data-part="open-image"]'), 'retry fetched it again');
  assert.deepEqual(sent.fetched.map((f) => f.join('/')), ['tk-1/att-1', 'tk-1/att-2', 'tk-1/att-2']);

  assert.equal(window.document.querySelector('[data-dialog="staff-preview"]'), null);
  await click(m.q('[data-attachment="att-1"] [data-part="open-image"]'));
  await settle();
  const preview = window.document.querySelector('[data-dialog="staff-preview"]');
  assert.ok(preview, 'the preview dialog opened');
  assert.ok(preview.querySelector('[data-part="preview-image"]'), 'the picture, full size');
  assert.match(preview.textContent, /receipt\.png/);
  await click(preview.querySelector('[data-part="preview-close"]'));
  await settle();
  assert.equal(window.document.querySelector('[data-dialog="staff-preview"]'), null);
  await m.unmount();
});

test('desk: a reply carries the pictures chosen, a note does not, and the school’s pictures are thumbnails', async () => {
  const base = fakeDesk({
    get: async () => ({ ...ticket({ messages: [message({ attachments: [attachment('att-9', 'error.png')] })] }), schoolId: 'sch-1', schoolName: 'Greenwood Public' }),
  });
  const sent = { reply: [], fetched: [] };
  const source = {
    ...base.source,
    note: async () => ({ ...ticket(), schoolId: 'sch-1', schoolName: 'Greenwood Public' }),
    reply: async (s, id, body, images) => {
      sent.reply.push([s, id, body, images]);
      return { ...ticket(), schoolId: 'sch-1', schoolName: 'Greenwood Public', status: 'waiting_on_school' };
    },
    attachment: async (s, id, attachmentId) => {
      sent.fetched.push([s, id, attachmentId]);
      return new window.Blob(['x'], { type: 'image/png' });
    },
  };
  const m = await mount(h(SupportDeskScreen, { source }));
  await click(m.q('[data-part="open"]'));
  await settle();
  assert.ok(m.q('[data-attachment="att-9"] [data-part="open-image"]'), 'the school’s picture is a thumbnail');
  assert.deepEqual(sent.fetched, [['sch-1', 'tk-1', 'att-9']]);

  await type(m.q('[data-field="reply"]'), 'Try this.');
  assert.equal(m.q('[data-part="add-note"]').disabled, false);
  await chooseFiles(m.q('input[data-field="images"]'), [image('fix.png')]);
  assert.equal(pictures(m).length, 1);
  assert.equal(m.q('[data-part="add-note"]').disabled, true, 'an internal note carries no pictures');
  await click(m.q('[data-part="reply"]'));
  await settle();
  assert.equal(sent.reply.length, 1);
  assert.deepEqual(sent.reply[0].slice(0, 3), ['sch-1', 'tk-1', 'Try this.']);
  assert.equal(sent.reply[0][3].length, 1);
  assert.equal(pictures(m).length, 0, 'cleared once sent');
  await m.unmount();
});

test('the real sources send multipart when there are pictures and JSON when there are none', async () => {
  const session = await import('../dist-test/auth/session.js');
  const { apiSchoolSupportSource, apiPlatformSupportSource } = await import('../dist-test/platform/support.source.js');
  session.setSession({ accessToken: 'tok', expiresIn: 900, tenantSlug: 'g' }, 'r');
  const sentJson = [];
  const client = {
    POST: async (path, init) => {
      sentJson.push([path, init.body]);
      return { response: { ok: true, status: 201 }, data: ticket() };
    },
  };
  const wire = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    wire.push([String(url), init.method, init.body, init.headers.get('authorization')]);
    return new Response(JSON.stringify(ticket()), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    const school = apiSchoolSupportSource(client);
    const pic = (name) => new File(['abc'], name, { type: 'image/png' });
    await school.raise({ subject: 'S', body: 'B', category: 'bug', priority: 'urgent' }, [pic('a.png'), pic('b.png')]);
    await school.reply('tk-1', 'More', [pic('c.png')]);
    assert.equal(wire.length, 2);
    assert.equal(wire[0][0].endsWith('/v1/support/tickets'), true);
    assert.ok(wire[0][2] instanceof FormData, 'multipart');
    assert.equal(wire[0][2].get('subject'), 'S');
    assert.equal(wire[0][2].get('priority'), 'urgent');
    assert.deepEqual(wire[0][2].getAll('images').map((f) => f.name), ['a.png', 'b.png']);
    assert.equal(wire[0][3], 'Bearer tok');
    assert.equal(wire[1][0].endsWith('/v1/support/tickets/tk-1/replies'), true);
    assert.equal(wire[1][2].get('body'), 'More');

    // No pictures: the existing JSON call, nothing on the wire by hand.
    await school.raise({ subject: 'S', body: 'B' }, []);
    await school.raise({ subject: 'S', body: 'B' });
    await school.reply('tk-1', 'Words');
    assert.equal(wire.length, 2, 'no multipart for a text-only message');
    assert.equal(sentJson.length, 3);

    const desk = apiPlatformSupportSource({ POST: client.POST });
    await desk.reply('sch-1', 'tk-1', 'Answer', [pic('d.png')]);
    assert.equal(wire[2][0].endsWith('/v1/platform/support/schools/sch-1/tickets/tk-1/replies'), true);
    assert.deepEqual(wire[2][2].getAll('images').map((f) => f.name), ['d.png']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Hindi has the picture strings, and the composer draws them', async () => {
  assert.notEqual(hi.supportImages.attach, t.supportImages.attach);
  assert.match(hi.supportImages.hint(2, 5), /2/);
  const { source } = imageSchool();
  const m = await mount(h(SchoolSupportScreen, { source }), { locale: 'hi' });
  await click(m.q('[data-part="raise"]'));
  assert.match(m.q('[data-part="attach-image"]').textContent, new RegExp(hi.supportImages.attach));
  await m.unmount();
});
