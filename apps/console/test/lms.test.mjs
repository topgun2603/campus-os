import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Smart LMS: the library tabs and the classroom channel (S3-WEB-03).
 *
 * The pure parts - which of the five states each half is in, how a message is
 * drawn, when the composer is closed - are exercised directly. The rest is the
 * screen mounted in jsdom against a fake source, so what is asserted is what a
 * teacher sees once the answers land: a tab is a request to the server rather
 * than a filter on one page, a send carries a key minted once and kept across
 * a retry, and a message taken back stays in the thread as a tombstone.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/lms',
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { renderToStaticMarkup } = await import('react-dom/server');
const { LmsScreen } = await import('../dist-test/lms/LmsScreen.js');
const { libraryStatus, ContentCard, LibraryTabs } = await import('../dist-test/lms/LibraryPanel.js');
const { channelStatus, classroomChannels, moderatesChannel, markOf } = await import(
  '../dist-test/lms/ChannelPanel.js'
);
const { composerClosed, inReadingOrder, faceOf, MessageBubble, threadStatus } = await import(
  '../dist-test/lms/ChannelThread.js'
);
const { apiLmsSource, LmsError, LmsWriteError } = await import('../dist-test/lms/lms.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const noop = () => undefined;
const ME = 'user-principal';

// ------------------------------------------------------------------ data

const item = (over = {}) => ({
  id: `c-${Math.random().toString(36).slice(2, 8)}`,
  kind: 'video',
  title: 'Quadratic equations — full chapter',
  description: null,
  branchId: null,
  classId: null,
  subjectId: null,
  origin: 'staff',
  authorName: 'Ms. Bhatia',
  language: 'en',
  visibility: 'school',
  schoolReviewState: 'approved',
  networkReviewState: 'not_submitted',
  durationSeconds: 840,
  hasMedia: true,
  createdAt: '2026-10-18T06:15:00.000Z',
  ...over,
});

const page = (items, over = {}) => ({ items, page: 1, pageSize: 12, total: items.length, ...over });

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
  lastMessageAt: '2026-10-19T03:30:00.000Z',
  ...over,
});

const detail = (over = {}) => ({
  ...channel(over),
  members: [
    { userId: ME, label: 'Lakshmi Raghavan', partyKind: 'staff', memberRole: 'moderator', joinedAt: '2026-10-01T00:00:00.000Z', leftAt: null },
    { userId: 'u-aarav', label: 'Aarav K.', partyKind: 'student', memberRole: 'member', onBehalfOfStudentId: 's1', joinedAt: '2026-10-01T00:00:00.000Z', leftAt: null },
    { userId: 'u-diya', label: 'Diya S.', partyKind: 'student', memberRole: 'member', onBehalfOfStudentId: 's2', joinedAt: '2026-10-01T00:00:00.000Z', leftAt: null },
    { userId: 'u-left', label: 'Left', partyKind: 'student', memberRole: 'member', onBehalfOfStudentId: 's3', joinedAt: '2026-10-01T00:00:00.000Z', leftAt: '2026-10-05T00:00:00.000Z' },
  ],
  ...over,
});

const message = (over = {}) => ({
  id: `m-${Math.random().toString(36).slice(2, 8)}`,
  channelId: 'ch-9b',
  authorUserId: 'u-aarav',
  authorLabel: 'Aarav K.',
  body: "Ma'am, is Q7 part (b) in the syllabus for Term 2?",
  attachments: [],
  replyToMessageId: null,
  clientTs: '2026-10-19T03:20:00.000Z',
  receivedAt: '2026-10-19T03:20:00.000Z',
  deliverAfter: null,
  held: false,
  withdrawn: false,
  ...over,
});

/** A source that answers from memory and records what it was asked. */
function fakeSource({
  items = [item(), item({ title: 'Term 2 Maths question bank', kind: 'question_bank', durationSeconds: null })],
  channels = [channel()],
  chDetail = detail(),
  messages = [message()],
  library,
  send,
  withdraw,
  channelsCall,
} = {}) {
  const calls = { library: [], send: [], withdraw: [], read: [] };
  return {
    calls,
    source: {
      library: async (q) => {
        calls.library.push(q);
        if (library) return library(q);
        const shown = items.filter((i) => !q.visibility || i.visibility === q.visibility);
        return page(shown);
      },
      channels: channelsCall ?? (async () => channels),
      channel: async () => chDetail,
      // Newest first, as the API pages it.
      feed: async () => ({ channelId: chDetail.id, messages: [...messages].reverse(), withheldFields: [], nextBefore: null }),
      send: async (id, body) => {
        calls.send.push({ id, ...body });
        if (send) return send(id, body, calls.send.length);
        return {
          message: message({ id: `sent-${body.idempotencyKey}`, authorUserId: ME, authorLabel: 'Lakshmi Raghavan', body: body.body, receivedAt: '2026-10-19T04:00:00.000Z' }),
          replayed: false,
          held: false,
        };
      },
      withdraw: async (id, reason) => {
        calls.withdraw.push({ id, reason });
        if (withdraw) return withdraw(id, reason);
        const was = messages.find((m) => m.id === id);
        return { ...was, withdrawn: true, withdrawnReason: reason, withdrawnAt: '2026-10-19T04:01:00.000Z', withdrawnByUserId: ME };
      },
      markRead: async (id, messageId) => {
        calls.read.push({ id, messageId });
      },
    },
  };
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(source, { modules } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LmsScreen, { source });
  const tree = h(
    TenantProvider,
    { value: tenant() },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
  );
  await act(async () => {
    root.render(tree);
  });
  await settle();
  return {
    container,
    library: () => container.querySelector('[data-panel="library"]'),
    channelPanel: () => container.querySelector('[data-panel="channel"]'),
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

async function submit(form) {
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
}

function setOnline(online) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

// ------------------------------------------------------- the five states

test('the library walks its five states in order', () => {
  const base = { t, failure: null, offline: false, tab: 'all', q: '', roles: ['teacher'], onRetry: noop, onShowAll: noop };
  assert.equal(libraryStatus({ ...base, listed: null }).kind, 'loading');
  assert.equal(libraryStatus({ ...base, listed: page([item()]) }).kind, 'ready');

  const empty = libraryStatus({ ...base, listed: page([]) });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.what, 'Nothing in the library yet');

  const refused = libraryStatus({ ...base, listed: null, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, 'the content library');
  assert.deepEqual(refused.roles, ['teacher']);

  const failed = libraryStatus({ ...base, listed: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing', 'a failed read wrote nothing, and says so');
  assert.equal(failed.what, 'The library could not be loaded.');

  // Offline is said as offline, never as a fault somebody should report.
  const offline = libraryStatus({ ...base, listed: null, failure: 0, offline: true });
  assert.equal(offline.what, 'The library cannot be reached while this device is offline.');
});

test('an empty tab says which tab, and offers the way back to everything', () => {
  const base = { t, failure: null, offline: false, q: '', roles: [], onRetry: noop, onShowAll: noop };
  const tab = libraryStatus({ ...base, tab: 'premium', listed: page([]) });
  assert.equal(tab.what, 'Nothing shared as Premium yet');
  assert.equal(tab.action, 'Show everything');
  const search = libraryStatus({ ...base, tab: 'all', q: 'surds', listed: page([]) });
  assert.match(search.what, /surds/);
});

test('the channel panel and the thread have their states too', () => {
  const base = { t, failure: null, offline: false, roles: ['teacher'], onRetry: noop };
  assert.equal(channelStatus({ ...base, channels: null }).kind, 'loading');
  assert.equal(channelStatus({ ...base, channels: [] }).kind, 'empty');
  assert.equal(channelStatus({ ...base, channels: [], failure: 403 }).kind, 'noPermission');
  assert.equal(channelStatus({ ...base, channels: null, failure: 0, offline: true }).what, t.lms.channelOffline);
  assert.equal(channelStatus({ ...base, channels: [channel()] }).kind, 'ready');
  assert.equal(threadStatus({ t, messages: null, failure: null, offline: false, onRetry: noop }).kind, 'loading');
  assert.equal(threadStatus({ t, messages: [], failure: 500, offline: false, onRetry: noop }).kind, 'error');
});

// ----------------------------------------------------------- the library

test('the tabs are the handoff’s four, and the chosen one is said in a property', () => {
  const html = renderToStaticMarkup(h(LibraryTabs, { tab: 'network', t, onSelect: noop }));
  const labels = [...html.matchAll(/data-tab="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(labels, ['all', 'network', 'school', 'premium']);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.match(html, /aria-pressed="true" data-tab="network"/);
  assert.equal((html.match(/data-part="tab-marker"/g) ?? []).length, 1);
});

test('a card says what it is, whose it is, how long and who may see it', () => {
  const html = renderToStaticMarkup(h(ContentCard, { item: item({ visibility: 'network' }), t }));
  assert.match(html, /Video/);
  assert.match(html, /Ms\. Bhatia · 14 min/);
  assert.match(html, /data-part="visibility"[^>]*>Network</);
  // Approved is the ordinary case and carries no badge of its own.
  assert.ok(!html.includes('data-part="review"'));
});

test('content waiting for review or turned down says so, and AI notes are marked as the model’s', () => {
  const pending = renderToStaticMarkup(h(ContentCard, { item: item({ schoolReviewState: 'pending', origin: 'ai', kind: 'notes', durationSeconds: null }), t }));
  assert.match(pending, /Awaiting review/);
  assert.match(pending, /AI notes/);
  assert.ok(!/min/.test(pending), 'notes have no length');
  const rejected = renderToStaticMarkup(h(ContentCard, { item: item({ schoolReviewState: 'rejected' }), t }));
  assert.match(rejected, /Turned down/);
});

test('choosing a tab asks the server for that tab, rather than filtering one page', async () => {
  const { source, calls } = fakeSource({
    items: [item({ title: 'A premium pack', visibility: 'premium', kind: 'pack', durationSeconds: null }), item({ title: 'A school lesson' })],
  });
  const { library, unmount } = await mount(source);
  assert.equal(calls.library[0].visibility, undefined, 'All asks for everything');
  assert.match(library().textContent, /A premium pack/);
  assert.match(library().textContent, /A school lesson/);

  await click(library().querySelector('[data-tab="premium"]'));
  await settle();
  assert.equal(calls.library.at(-1).visibility, 'premium');
  assert.equal(calls.library.at(-1).page, 1);
  assert.match(library().textContent, /A premium pack/);
  assert.ok(!library().textContent.includes('A school lesson'));
  await unmount();
});

test('while the library loads, its skeleton is the grid of cards it stands in for', async () => {
  const { source } = fakeSource({ library: () => new Promise(() => {}) });
  const { library, unmount } = await mount(source);
  assert.ok(library().querySelector('[data-skeleton="library"]'));
  assert.equal(library().querySelectorAll('[data-skeleton="library"] li').length, 6);
  await unmount();
});

test('a role without smart_lms is told what was refused, in the panel', async () => {
  const { source } = fakeSource({
    library: async () => {
      throw new LmsError(403);
    },
    channelsCall: async () => {
      throw new LmsError(403);
    },
  });
  const { library, channelPanel, unmount } = await mount(source);
  assert.ok(library().querySelector('[data-state="noPermission"]'));
  assert.match(library().textContent, /the content library/);
  assert.ok(channelPanel().querySelector('[data-state="noPermission"]'));
  await unmount();
});

test('one half failing leaves the other standing', async () => {
  const { source } = fakeSource({
    library: async () => {
      throw new LmsError(500);
    },
  });
  const { library, channelPanel, unmount } = await mount(source);
  assert.ok(library().querySelector('[data-state="error"]'));
  assert.ok(library().textContent.includes(t.states.wroteNothing), 'it says nothing was written');
  assert.ok(channelPanel().querySelector('[data-part="feed"]'), 'the channel still loads');
  await unmount();
});

// ----------------------------------------------------------- the channel

test('the channel is a class channel, named, with its current members counted', async () => {
  const { source } = fakeSource();
  const { channelPanel, unmount } = await mount(source);
  const panel = channelPanel();
  assert.match(panel.textContent, /9-B · Mathematics/);
  // Four seats, one of them ended: three members now.
  assert.match(panel.querySelector('[data-part="channel-meta"]').textContent, /Class channel · 3 members/);
  assert.match(panel.textContent, /Q7 part \(b\)/);
  assert.match(panel.querySelector('[data-part="rules"]').textContent, /No cross-school DMs/);
  await unmount();
});

test('a one-to-one thread is not a classroom, and class channels come first', () => {
  const list = classroomChannels([
    channel({ id: 'g', kind: 'group' }),
    channel({ id: 'd', kind: 'direct' }),
    channel({ id: 'a', kind: 'announcement' }),
    channel({ id: 's', kind: 'section' }),
  ]);
  assert.deepEqual(list.map((c) => c.id), ['s', 'g', 'a']);
});

test('nobody seated in a classroom channel is told so, with the office as the way forward', async () => {
  const { source } = fakeSource({ channels: [channel({ kind: 'direct' })] });
  const { channelPanel, unmount } = await mount(source);
  assert.ok(channelPanel().querySelector('[data-state="empty"]'));
  assert.match(channelPanel().textContent, /not in a classroom channel yet/);
  await unmount();
});

test('the thread reads oldest first, though the feed arrives newest first', () => {
  const a = message({ id: 'a', receivedAt: '2026-10-19T03:00:00.000Z' });
  const b = message({ id: 'b', receivedAt: '2026-10-19T03:05:00.000Z' });
  assert.deepEqual(inReadingOrder([b, a]).map((m) => m.id), ['a', 'b']);
});

test('a withdrawn message is a tombstone with its reason, not a hole', () => {
  const gone = message({ withdrawn: true, withdrawnReason: 'Posted a phone number', body: undefined });
  assert.equal(faceOf(gone), 'withdrawn');
  const html = renderToStaticMarkup(h(MessageBubble, { message: gone, mine: false, withheld: ['withdrawnBody'], t }));
  assert.match(html, /data-part="tombstone"/);
  assert.match(html, /Withdrawn · Posted a phone number/);
  assert.match(html, /not shown to your role/);

  // A role holding the field grant is sent the text, and it is drawn as kept for review.
  const kept = message({ withdrawn: true, withdrawnReason: 'Wrong child', body: 'Aarav was absent' });
  const shown = renderToStaticMarkup(h(MessageBubble, { message: kept, mine: false, withheld: [], t }));
  assert.match(shown, /kept for review/);
  assert.match(shown, /line-through[^>]*>Aarav was absent/);
});

test('a message held for quiet hours says when it goes out', () => {
  const held = message({ held: true, deliverAfter: '2026-10-20T01:30:00.000Z' });
  assert.equal(faceOf(held), 'held');
  const html = renderToStaticMarkup(h(MessageBubble, { message: held, mine: true, withheld: [], t }));
  assert.match(html, /data-part="held"/);
  assert.match(html, /Held for quiet hours · goes out at/);
});

test('the composer is closed for a group waiting for a teacher, an archive and an observer', () => {
  assert.equal(composerClosed({ status: 'pending_moderator', myRole: 'member' }), 'pendingModerator');
  assert.equal(composerClosed({ status: 'archived', myRole: 'moderator' }), 'archived');
  assert.equal(composerClosed({ status: 'open', myRole: 'observer' }), 'observer');
  assert.equal(composerClosed({ status: 'open', myRole: 'member' }), null);
});

test('an observer’s seat draws no composer, and says why', async () => {
  const { source } = fakeSource({ chDetail: detail({ myRole: 'observer' }) });
  const { channelPanel, unmount } = await mount(source);
  assert.ok(!channelPanel().querySelector('[data-part="composer"]'));
  assert.equal(channelPanel().querySelector('[data-part="closed"]').dataset.closed, 'observer');
  await unmount();
});

test('moderating is offered by level and seat, never by role name', () => {
  const seat = { moderatorUserId: 'someone', myRole: 'member' };
  assert.equal(moderatesChannel('R', { ...seat, myRole: 'moderator' }, ME), false, 'R takes part and does not moderate');
  assert.equal(moderatesChannel('W', seat, ME), false, 'W moderates only where they are accountable');
  assert.equal(moderatesChannel('W', { ...seat, myRole: 'moderator' }, ME), true);
  assert.equal(moderatesChannel('W', { moderatorUserId: ME, myRole: null }, ME), true);
  assert.equal(moderatesChannel('A', seat, ME), true, 'A reads every thread on its campus');
  assert.equal(moderatesChannel(undefined, seat, ME), true, 'no modules context: the API decides');
});

test('the mark is two or three characters a teacher recognises', () => {
  assert.equal(markOf('9-B · Mathematics'), '9B');
  assert.equal(markOf('Grade 10-A · Mathematics'), '10A');
  assert.equal(markOf('Class 10'), '10');
  assert.equal(markOf('Board practice · Class 10'), 'BP');
  assert.equal(markOf('Announcements'), 'AN');
});

// ------------------------------------------------------------- sending

test('a send carries a key and the device’s time, and lands in the thread once', async () => {
  const { source, calls } = fakeSource();
  const { channelPanel, unmount } = await mount(source);
  const box = channelPanel().querySelector('[data-part="composer"] textarea');
  await type(box, 'Exercise 4.3 is due tonight.');
  await submit(channelPanel().querySelector('[data-part="composer"] form'));
  await settle();

  assert.equal(calls.send.length, 1);
  assert.equal(calls.send[0].id, 'ch-9b');
  assert.equal(calls.send[0].body, 'Exercise 4.3 is due tonight.');
  assert.match(calls.send[0].idempotencyKey, /^web-/);
  assert.ok(!Number.isNaN(Date.parse(calls.send[0].clientTs)));
  const mine = [...channelPanel().querySelectorAll('[data-mine="true"]')];
  assert.equal(mine.length, 1);
  assert.match(mine[0].textContent, /Exercise 4\.3 is due tonight\./);
  assert.equal(box.value, '', 'the draft clears');
  await unmount();
});

test('a quick reply is a send of its own words', async () => {
  const { source, calls } = fakeSource();
  const { channelPanel, unmount } = await mount(source);
  const chip = [...channelPanel().querySelectorAll('[data-part="composer"] button')].find((b) => b.textContent === 'Class test on Friday');
  await click(chip);
  await settle();
  assert.equal(calls.send[0].body, 'Class test on Friday');
  await unmount();
});

test('a send that never reached the server is queued, counted, and replayed with the same key', async () => {
  let attempt = 0;
  const { source, calls } = fakeSource({
    send: async (id, body) => {
      attempt += 1;
      if (attempt === 1) throw new LmsError(0);
      return { message: message({ id: 'landed', authorUserId: ME, body: body.body, receivedAt: '2026-10-19T04:00:00.000Z' }), replayed: true, held: false };
    },
  });
  const { channelPanel, unmount } = await mount(source);
  await type(channelPanel().querySelector('[data-part="composer"] textarea'), 'Bring geometry boxes');
  await submit(channelPanel().querySelector('[data-part="composer"] form'));
  await settle();
  assert.ok(channelPanel().querySelector('[data-outgoing="queued"]'));
  assert.match(channelPanel().textContent, /Queued on this device/);

  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  await settle();
  assert.equal(calls.send.length, 2);
  assert.equal(calls.send[1].idempotencyKey, calls.send[0].idempotencyKey, 'a retry is the same send, not a new one');
  assert.ok(!channelPanel().querySelector('[data-outgoing]'));
  assert.equal(channelPanel().querySelectorAll('[data-message="landed"]').length, 1);
  await unmount();
});

test('offline, a send waits on the device rather than being attempted', async () => {
  setOnline(false);
  try {
    const { source, calls } = fakeSource();
    const { channelPanel, unmount } = await mount(source);
    await type(channelPanel().querySelector('[data-part="composer"] textarea'), 'Doubt session at 2 PM');
    await submit(channelPanel().querySelector('[data-part="composer"] form'));
    await settle();
    assert.equal(calls.send.length, 0);
    assert.ok(channelPanel().querySelector('[data-state="offline"]'), 'the banner is up, above the readable thread');
    assert.match(channelPanel().querySelector('[data-state="offline"]').textContent, /1/);
    assert.match(channelPanel().textContent, /Q7 part \(b\)/, 'what was read stays readable');
    await unmount();
  } finally {
    setOnline(true);
  }
});

test('a refused send says the server’s sentence and keeps the words for a retry', async () => {
  const { source } = fakeSource({
    send: async () => {
      throw new LmsWriteError(409, 'That conversation is still waiting for a teacher.');
    },
  });
  const { channelPanel, unmount } = await mount(source);
  await type(channelPanel().querySelector('[data-part="composer"] textarea'), 'Hello');
  await submit(channelPanel().querySelector('[data-part="composer"] form'));
  await settle();
  const failed = channelPanel().querySelector('[data-outgoing="failed"]');
  assert.ok(failed);
  assert.match(failed.textContent, /Not sent\. That conversation is still waiting for a teacher\./);
  assert.match(failed.textContent, /Hello/);
  await unmount();
});

test('opening a thread with unread messages moves the watermark to the newest', async () => {
  const last = message({ id: 'newest', receivedAt: '2026-10-19T03:59:00.000Z' });
  const { source, calls } = fakeSource({ chDetail: detail({ unreadCount: 2 }), messages: [message(), last] });
  const { unmount } = await mount(source);
  assert.deepEqual(calls.read, [{ id: 'ch-9b', messageId: 'newest' }]);
  await unmount();
});

// ---------------------------------------------------------- moderating

test('a moderator withdraws a message with a reason, and it stays as a tombstone', async () => {
  const target = message({ id: 'target', body: 'Call me on 98765 43210' });
  const { source, calls } = fakeSource({ messages: [target] });
  const { channelPanel, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'W' }] });
  await click(channelPanel().querySelector('[data-message="target"] [data-part="withdraw"]'));
  const form = channelPanel().querySelector('[data-part="withdraw-form"]');
  assert.ok(form);
  const confirm = [...form.querySelectorAll('button')].find((b) => b.textContent === 'Withdraw message');
  assert.ok(confirm.disabled, 'no reason, no withdrawal - the database refuses one too');

  await type(form.querySelector('input'), 'A phone number in a class group');
  await submit(form);
  await settle();
  assert.deepEqual(calls.withdraw, [{ id: 'target', reason: 'A phone number in a class group' }]);
  const tomb = channelPanel().querySelector('[data-message="target"]');
  assert.equal(tomb.dataset.face, 'withdrawn');
  assert.match(tomb.textContent, /Withdrawn · A phone number in a class group/);
  await unmount();
});

test('a reader at R is offered withdraw on their own message only', async () => {
  const theirs = message({ id: 'theirs' });
  const mine = message({ id: 'mine', authorUserId: ME, authorLabel: 'Lakshmi Raghavan', receivedAt: '2026-10-19T03:25:00.000Z' });
  const { source } = fakeSource({ messages: [theirs, mine], chDetail: detail({ myRole: 'member', moderatorUserId: 'someone' }) });
  const { channelPanel, unmount } = await mount(source, { modules: [{ key: 'smart_lms', level: 'R' }] });
  assert.ok(!channelPanel().querySelector('[data-message="theirs"] [data-part="withdraw"]'));
  assert.ok(channelPanel().querySelector('[data-message="mine"] [data-part="withdraw"]'));
  await unmount();
});

// ------------------------------------------------------------- source

test('the source sends the tab to the server and reports no network as status 0', async () => {
  const asked = [];
  const client = {
    GET: async (path, init) => {
      asked.push({ path, init });
      return { data: page([]), response: { ok: true, status: 200 } };
    },
  };
  await apiLmsSource(client).library({ visibility: 'network', q: 'roots', page: 2, pageSize: 12 });
  assert.equal(asked[0].path, '/v1/learning/content');
  assert.deepEqual(asked[0].init.params.query, { visibility: 'network', q: 'roots', page: 2, pageSize: 12 });

  const down = {
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  };
  await assert.rejects(apiLmsSource(down).channels(), (e) => e instanceof LmsError && e.status === 0);
});

test('a refused send carries the server’s own sentence', async () => {
  const client = {
    POST: async () => ({
      data: undefined,
      error: { message: 'An observer reads and does not post.' },
      response: { ok: false, status: 403 },
    }),
  };
  await assert.rejects(
    apiLmsSource(client).send('ch', { body: 'x', idempotencyKey: 'k', clientTs: new Date().toISOString() }),
    (e) => e instanceof LmsWriteError && e.status === 403 && e.said === 'An observer reads and does not post.',
  );
});

test('every LMS string exists in Hindi as well', () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(hi.lms), keys(t.lms));
  assert.equal(hi.lms.quick.length, t.lms.quick.length);
});
