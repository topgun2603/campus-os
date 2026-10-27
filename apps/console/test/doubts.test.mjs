import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Doubts and study groups, teacher-moderated (S3-WEB-05).
 *
 * A doubt is not a table: it is a pupil's question in a class channel or a
 * study group, and its answers are the replies to it. These hold that reading
 * - who counts as asking, what closes a doubt - and then mount the screen
 * against a fake chat API to hold what a teacher does with it: answer in the
 * channel it was asked in, take on a group pupils asked for, open one of
 * their own. Each of those is a request to the server, checked here by what
 * was sent, because the server is where "teacher-moderated" is enforced.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/lms/doubts',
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
const { DoubtsScreen, doubtsStatus } = await import('../dist-test/lms/DoubtsScreen.js');
const { doubtsIn, allDoubts, countsOf, ago, moderatorOf } = await import('../dist-test/lms/doubts.js');
const { LmsError, LmsWriteError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { NAV, isExactPath } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const ME = 'user-principal';

// ------------------------------------------------------------------ data

const seat = (userId, label, partyKind, extra = {}) => ({
  userId,
  label,
  partyKind,
  memberRole: partyKind === 'staff' ? 'moderator' : 'member',
  joinedAt: '2026-10-01T00:00:00.000Z',
  leftAt: null,
  ...(partyKind === 'staff' ? {} : { onBehalfOfStudentId: `s-${userId}` }),
  ...extra,
});

const ROSTER = [
  seat(ME, 'Lakshmi Raghavan', 'staff'),
  seat('u-aarav', 'Aarav K.', 'student'),
  seat('u-diya', 'Diya S.', 'student'),
  seat('u-mum', 'Mrs Khanna', 'guardian', { memberRole: 'observer' }),
];

const channel = (over = {}) => ({
  id: 'ch-9b',
  kind: 'section',
  branchId: 'branch-main',
  sectionId: 'sec-9b',
  name: '9-B · Mathematics',
  topic: null,
  status: 'open',
  moderatorUserId: ME,
  myRole: 'moderator',
  unreadCount: 0,
  lastMessageAt: null,
  members: ROSTER,
  ...over,
});

let n = 0;
const message = (over = {}) => {
  n += 1;
  return {
    id: `m-${n}`,
    channelId: 'ch-9b',
    authorUserId: 'u-aarav',
    authorLabel: 'Aarav K.',
    body: 'Why does the discriminant decide the number of roots?',
    attachments: [],
    replyToMessageId: null,
    clientTs: `2026-10-19T03:${String(n).padStart(2, '0')}:00.000Z`,
    receivedAt: `2026-10-19T03:${String(n).padStart(2, '0')}:00.000Z`,
    deliverAfter: null,
    held: false,
    withdrawn: false,
    ...over,
  };
};

const thread = (messages, over = {}) => ({ channel: channel(over), messages, withheld: [] });

/** A chat API in memory, recording what it was asked. */
function fakeSource({
  channels = [channel()],
  feeds = {},
  requests = [],
  channelsCall,
  awaiting,
  nameModerator,
} = {}) {
  const calls = { send: [], nameModerator: [], archive: [], createGroup: [], awaiting: 0, channels: 0 };
  const state = { feeds: { ...feeds }, requests: [...requests] };
  return {
    calls,
    source: {
      library: async () => ({ items: [], page: 1, pageSize: 12, total: 0 }),
      channels:
        channelsCall ??
        (async () => {
          calls.channels += 1;
          // The list carries summaries; the roster comes with the detail.
          return channels.map((c) => {
            const summary = { ...c };
            delete summary.members;
            return summary;
          });
        }),
      channel: async (id) => channels.find((c) => c.id === id),
      feed: async (id) => ({ channelId: id, messages: [...(state.feeds[id] ?? [])].reverse(), withheldFields: [], nextBefore: null }),
      send: async (id, body) => {
        calls.send.push({ id, ...body });
        const landed = message({
          id: `sent-${calls.send.length}`,
          channelId: id,
          authorUserId: ME,
          authorLabel: 'Lakshmi Raghavan',
          body: body.body,
          replyToMessageId: body.replyToMessageId ?? null,
          receivedAt: '2026-10-19T05:00:00.000Z',
        });
        return { message: landed, replayed: false, held: false };
      },
      withdraw: async (id, reason) => ({ ...message({ id }), withdrawn: true, withdrawnReason: reason }),
      markRead: async () => undefined,
      awaitingModerator:
        awaiting ??
        (async () => {
          calls.awaiting += 1;
          return state.requests;
        }),
      nameModerator:
        nameModerator ??
        (async (id, userId) => {
          calls.nameModerator.push({ id, userId });
          state.requests = state.requests.filter((r) => r.id !== id);
          return channel({ id, kind: 'group' });
        }),
      archive: async (id) => {
        calls.archive.push(id);
        return channel({ id, status: 'archived' });
      },
      createGroup: async (group) => {
        calls.createGroup.push(group);
        return channel({ id: 'new', kind: 'group', name: group.name });
      },
    },
  };
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(source, { modules, ctx } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(DoubtsScreen, { source });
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
  return {
    container,
    list: () => container.querySelector('[data-panel="doubts"]'),
    detail: () => container.querySelector('[data-panel="doubt"]'),
    groups: () => container.querySelector('[data-panel="groups"]'),
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text));

// ------------------------------------------------------- what a doubt is

test('a doubt is a pupil’s question; a teacher’s notice and a reply are not', () => {
  const q = message();
  const notice = message({ authorUserId: ME, authorLabel: 'Lakshmi Raghavan', body: 'Exercise 4.3 due tonight.' });
  const reply = message({ authorUserId: 'u-diya', replyToMessageId: q.id, body: 'Sketch the three cases.' });
  const doubts = doubtsIn(thread([q, notice, reply]));
  assert.deepEqual(doubts.map((d) => d.message.id), [q.id]);
  assert.deepEqual(doubts[0].answers.map((a) => a.id), [reply.id]);
});

test('a classmate’s answer is drawn but does not close a doubt; a teacher’s does', () => {
  const q = message();
  const classmate = message({ authorUserId: 'u-diya', replyToMessageId: q.id });
  assert.equal(doubtsIn(thread([q, classmate]))[0].state, 'open');

  const teacher = message({ authorUserId: ME, replyToMessageId: q.id });
  assert.equal(doubtsIn(thread([q, classmate, teacher]))[0].state, 'answered');
});

test('a teacher’s answer that was taken back leaves the doubt open again', () => {
  const q = message();
  const gone = message({ authorUserId: ME, replyToMessageId: q.id, withdrawn: true, withdrawnReason: 'Wrong chapter' });
  const [doubt] = doubtsIn(thread([q, gone]));
  assert.equal(doubt.state, 'open');
  assert.equal(doubt.answers.length, 1, 'still drawn, as a tombstone');
});

test('a withdrawn question is no longer a doubt, and a guardian is not a pupil', () => {
  const gone = message({ withdrawn: true, withdrawnReason: 'A phone number' });
  const parent = message({ authorUserId: 'u-mum', authorLabel: 'Mrs Khanna' });
  assert.deepEqual(doubtsIn(thread([gone, parent])), []);
});

test('doubts from every class channel, newest first, and the three counts', () => {
  const older = message({ receivedAt: '2026-10-18T03:00:00.000Z' });
  const newer = message({ channelId: 'ch-10a', receivedAt: '2026-10-19T09:00:00.000Z' });
  const answered = message({ authorUserId: ME, replyToMessageId: older.id });
  const all = allDoubts([thread([older, answered]), thread([newer], { id: 'ch-10a', kind: 'section' })]);
  assert.deepEqual(all.map((d) => d.message.id), [newer.id, older.id]);
  assert.deepEqual(countsOf(all, [channel({ id: 'r', status: 'pending_moderator' })]), { open: 1, answered: 1, escalated: 1 });
  assert.deepEqual(countsOf(all, null), { open: 1, answered: 1, escalated: 0 });
});

test('a question in a study group is not a doubt: not queued, not counted (D29)', () => {
  const inClass = message({ id: 'm-class' });
  const inGroup = message({ id: 'm-group', channelId: 'ch-g', receivedAt: '2026-10-20T09:00:00.000Z' });
  const group = thread([inGroup], { id: 'ch-g', kind: 'group' });
  assert.deepEqual(doubtsIn(group), []);
  const all = allDoubts([thread([inClass]), group]);
  assert.deepEqual(all.map((d) => d.message.id), ['m-class']);
  assert.deepEqual(countsOf(all, null), { open: 1, answered: 0, escalated: 0 });
});

test('how long ago is short, and the moderator is named from the roster', () => {
  const now = new Date('2026-10-19T12:00:00.000Z');
  assert.equal(ago('2026-10-19T11:48:00.000Z', now), '12 m');
  assert.equal(ago('2026-10-19T09:00:00.000Z', now), '3 h');
  assert.equal(ago('2026-10-17T12:00:00.000Z', now), '2 d');
  assert.equal(moderatorOf(channel()), 'Lakshmi Raghavan');
  assert.equal(moderatorOf(channel({ moderatorUserId: 'gone' })), null);
});

// ------------------------------------------------------- the five states

test('the doubt list walks its states, and an empty filter points at the other one', () => {
  const base = { t, failure: null, offline: false, roles: ['teacher'], filter: 'open', shown: 0, total: 0, onRetry: noop, onFilter: noop };
  assert.equal(doubtsStatus({ ...base, threads: null }).kind, 'loading');
  assert.equal(doubtsStatus({ ...base, threads: [] }).what, 'No doubts asked yet');
  const allAnswered = doubtsStatus({ ...base, threads: [], total: 3 });
  assert.equal(allAnswered.what, 'Every doubt has an answer');
  assert.equal(allAnswered.action, 'See answered doubts');
  assert.equal(doubtsStatus({ ...base, threads: [], total: 3, filter: 'escalated' }).what, 'No group is waiting for a teacher');
  assert.equal(doubtsStatus({ ...base, threads: [], total: 3, shown: 2 }).kind, 'ready');
  const refused = doubtsStatus({ ...base, threads: null, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, 'doubts and study groups');
  const failed = doubtsStatus({ ...base, threads: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing');
  assert.equal(doubtsStatus({ ...base, threads: null, failure: 0, offline: true }).what, t.doubts.offline);
});

test('while it loads, the list’s skeleton is rows in the doubt row’s shape', async () => {
  const { source } = fakeSource({ channelsCall: () => new Promise(() => {}) });
  const { list, unmount } = await mount(source);
  assert.equal(list().querySelectorAll('[data-skeleton="doubts"] li').length, 4);
  await unmount();
});

test('a role without smart_lms is told what was refused', async () => {
  const { source } = fakeSource({
    channelsCall: async () => {
      throw new LmsError(403);
    },
  });
  const { list, unmount } = await mount(source);
  assert.ok(list().querySelector('[data-state="noPermission"]'));
  assert.match(list().textContent, /doubts and study groups/);
  await unmount();
});

// ------------------------------------------------------------ answering

test('the open doubt is shown with its asker, and answering replies to it in its own channel', async () => {
  const q = message({ body: 'Is Q7 (b) inside the Term 2 blueprint?' });
  const { source, calls } = fakeSource({ feeds: { 'ch-9b': [q] } });
  const { list, detail, unmount } = await mount(source);

  const row = list().querySelector(`[data-doubt="${q.id}"]`);
  assert.ok(row);
  assert.equal(row.dataset.state, 'open');
  assert.match(row.textContent, /Aarav K\. · 0 replies/);
  assert.match(detail().querySelector('[data-part="question"]').textContent, /Q7 \(b\)/);
  assert.match(detail().querySelector('[data-part="note"]').textContent, /visible to everyone in 9-B · Mathematics/);

  await type(detail().querySelector('[data-part="composer"] textarea'), 'Yes — surds and radicals, 3 marks.');
  await submit(detail().querySelector('[data-part="composer"] form'));
  await settle();

  assert.equal(calls.send.length, 1);
  assert.equal(calls.send[0].id, 'ch-9b', 'answered in the channel it was asked in');
  assert.equal(calls.send[0].replyToMessageId, q.id);
  assert.match(calls.send[0].idempotencyKey, /^web-/);

  // It is answered now, so it leaves Open and the counts move.
  const filters = list().querySelectorAll('[data-filter] [data-part="count"]');
  assert.deepEqual([...filters].map((f) => f.textContent), ['0', '1', '0']);
  await click(list().querySelector('[data-filter="answered"]'));
  const answers = detail().querySelector('[data-part="answers"]');
  assert.match(answers.textContent, /surds and radicals/);
  assert.match(answers.textContent, /Teacher/);
  await unmount();
});

test('a classmate’s reply is labelled as one', async () => {
  const q = message();
  const reply = message({ authorUserId: 'u-diya', authorLabel: 'Diya S.', replyToMessageId: q.id, body: 'Sketch it.' });
  const { source } = fakeSource({ feeds: { 'ch-9b': [q, reply] } });
  const { detail, unmount } = await mount(source);
  assert.match(detail().querySelector('[data-part="answers"]').textContent, /Diya S\.Classmate/);
  await unmount();
});

test('a moderator can take down the question itself, with a reason', async () => {
  const q = message({ body: 'call me 98765 43210' });
  const { source } = fakeSource({ feeds: { 'ch-9b': [q] } });
  const { list, detail, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  await click(detail().querySelector('[data-part="withdraw-question"]'));
  const form = detail().querySelector('[data-part="withdraw-form"]');
  await type(form.querySelector('input'), 'A phone number');
  await submit(form);
  await settle();
  assert.ok(!list().querySelector(`[data-doubt="${q.id}"]`), 'a withdrawn question is no longer a doubt');
  await unmount();
});

test('a reader at R is not offered to withdraw a pupil’s question', async () => {
  const q = message();
  const { source } = fakeSource({ feeds: { 'ch-9b': [q] }, channels: [channel({ myRole: 'member', moderatorUserId: 'someone' })] });
  const { detail, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'R' }] });
  assert.ok(!detail().querySelector('[data-part="withdraw-question"]'));
  await unmount();
});

// ------------------------------------------------------- study groups

const request = channel({ id: 'req-1', kind: 'group', name: 'Board practice · Class 10', topic: 'Weekend board practice', status: 'pending_moderator', moderatorUserId: null, myRole: null, members: [] });

test('escalated is the groups waiting for a teacher, and taking one on names this person', async () => {
  const { source, calls } = fakeSource({ feeds: { 'ch-9b': [message()] }, requests: [request] });
  const { list, container, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  await click(list().querySelector('[data-filter="escalated"]'));
  assert.ok(list().querySelector('[data-request="req-1"]'));
  const panel = container.querySelector('[data-panel="request"]');
  assert.match(panel.textContent, /Needs a teacher owner/);
  assert.match(panel.textContent, /carries no messages/);

  await click(button(panel, 'Take this group on'));
  await settle();
  assert.deepEqual(calls.nameModerator, [{ id: 'req-1', userId: ME }]);
  assert.equal(calls.channels, 2, 'the screen is read again, so the group appears as open');
  await unmount();
});

test('a refused take-on says the server’s sentence', async () => {
  const { source } = fakeSource({
    feeds: { 'ch-9b': [message()] },
    requests: [request],
    nameModerator: async () => {
      throw new LmsWriteError(403, 'You are not accountable for this conversation.');
    },
  });
  const { list, container, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  await click(list().querySelector('[data-filter="escalated"]'));
  await click(button(container.querySelector('[data-panel="request"]'), 'Take this group on'));
  await settle();
  assert.match(container.querySelector('[data-panel="request"] [role="alert"]').textContent, /Not done\. You are not accountable/);
  await unmount();
});

test('the study groups show who moderates them, and requests sit beside them as needing a teacher', async () => {
  const group = channel({ id: 'g-1', kind: 'group', sectionId: null, name: 'Quadratics revision', topic: 'Tue & Thu, 4 PM' });
  const { source } = fakeSource({ channels: [channel(), group], feeds: { 'ch-9b': [message()] }, requests: [request] });
  const { groups, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  const active = groups().querySelector('[data-group="g-1"]');
  assert.equal(active.dataset.status, 'open');
  assert.match(active.textContent, /Active/);
  assert.match(active.textContent, /Tue & Thu, 4 PM · Lakshmi Raghavan moderates/);
  assert.match(active.textContent, /4 members/);
  const waiting = groups().querySelector('[data-group="req-1"]');
  assert.equal(waiting.dataset.status, 'pending_moderator');
  assert.match(waiting.textContent, /Needs a teacher/);
  await unmount();
});

test('a group this person moderates can be archived; the request goes to the server', async () => {
  const group = channel({ id: 'g-1', kind: 'group', sectionId: null, name: 'Quadratics revision' });
  const { source, calls } = fakeSource({ channels: [channel(), group], feeds: { 'ch-9b': [message()] } });
  const { groups, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  await click(button(groups().querySelector('[data-group="g-1"]'), 'Archive'));
  await settle();
  assert.deepEqual(calls.archive, ['g-1']);
  await unmount();
});

test('a new study group opens with its creator as the moderator, on the chosen campus', async () => {
  const { source, calls } = fakeSource({ feeds: { 'ch-9b': [message()] } });
  const { groups, unmount } = await mount(source, {
    modules: [{ key: 'smart_lms', level: 'W' }],
    ctx: { branch: { id: 'branch-north', code: 'NORTH', name: 'Mogappair Campus' } },
  });
  await click(button(groups(), 'New study group'));
  const form = groups().querySelector('[data-part="new-group"]');
  const [name, topic] = form.querySelectorAll('input');
  assert.ok(button(form, 'Create group').disabled, 'a group needs a name');
  await type(name, 'Board practice · Class 10');
  await type(topic, 'Saturdays, 10 AM');
  await submit(form);
  await settle();
  assert.deepEqual(calls.createGroup, [
    { branchId: 'branch-north', name: 'Board practice · Class 10', topic: 'Saturdays, 10 AM', moderatorUserId: ME },
  ]);
  assert.ok(!groups().querySelector('[data-part="new-group"]'), 'the form closes once it is made');
  await unmount();
});

test('a reader at R sees groups and is offered nothing that moderates', async () => {
  const group = channel({ id: 'g-1', kind: 'group', sectionId: null, name: 'Quadratics revision', myRole: 'member', moderatorUserId: 'someone' });
  const { source, calls } = fakeSource({ channels: [channel({ myRole: 'member' }), group], feeds: { 'ch-9b': [message()] } });
  const { groups, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'R' }] });
  assert.equal(calls.awaiting, 0, 'the queue needs W, so it is not asked for');
  assert.ok(!button(groups(), 'New study group'));
  assert.ok(!button(groups(), 'Archive'));
  assert.ok(groups().querySelector('[data-group="g-1"]'));
  await unmount();
});

// ---------------------------------------------------------------- the rail

test('doubts are a section of their own under Academics, and Learning lights only on /lms', () => {
  const academics = NAV.find((g) => g.pillar === 'Academics');
  const item = academics.items.find((i) => i.to === '/lms/doubts');
  assert.ok(item);
  assert.equal(item.module, 'smart_lms');
  assert.equal(item.icon, 'doubts');
  assert.equal(isExactPath('/lms'), true);
  assert.equal(t.nav.items[item.label], 'Doubts & groups');
  assert.ok(stringsFor('hi').nav.items[item.label]);
});

test('every doubts string exists in Hindi as well', () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(stringsFor('hi').doubts), keys(t.doubts));
});
