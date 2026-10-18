import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The remark that saves itself.
 *
 * Every test here is a way a teacher's words could be lost without anybody
 * seeing it go: a debounce that drops the last letters when the row goes away,
 * a failed save that looks like a successful one, two saves that cross on the
 * wire and leave the shorter text on file, a cleared box that leaves the remark
 * on file, a remark for an unmarked child that quietly marks them.
 *
 * The clock is mocked, so these are about the order of events rather than
 * about how fast the machine running them is.
 */
globalThis.SVGElement = class SVGElement {};
globalThis.HTMLElement = class HTMLElement {};

const { remarkSaver, DEBOUNCE_MS, RETRY_MS } = await import(
  '../dist-test/attendance/remark-saver.js'
);
const { RemarkStatus } = await import('../dist-test/attendance/RemarkCell.js');
const { writeRemark } = await import('../dist-test/attendance/AttendanceScreen.js');

/** Let settled promises run their callbacks. setImmediate is not mocked. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A save that answers when told to, and remembers what it was asked. */
function server() {
  const calls = [];
  const pending = [];
  return {
    calls,
    save: (text) => {
      calls.push(text);
      return new Promise((resolve) => pending.push(resolve));
    },
    answer: async (outcome = 'sent') => {
      const next = pending.shift();
      assert.ok(next, 'there was no save waiting for an answer');
      next(outcome);
      await settle();
    },
  };
}

function saver(overrides = {}) {
  const states = [];
  const api = server();
  const s = remarkSaver({
    initial: '',
    save: api.save,
    onState: (state) => states.push(state),
    ...overrides,
  });
  return { s, api, states, last: () => states.at(-1) };
}

test.beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
test.afterEach(() => mock.timers.reset());

test('a fast typist sends once, and it is the whole word', async () => {
  const { s, api } = saver();
  for (const text of ['s', 'si', 'sic', 'sick']) {
    s.change(text);
    mock.timers.tick(DEBOUNCE_MS - 1);
  }
  assert.deepEqual(api.calls, [], 'it saved before the typing stopped');
  mock.timers.tick(1);
  assert.deepEqual(api.calls, ['sick']);
});

test('the last keystroke is not dropped when the row goes away mid-debounce', async () => {
  /*
   * The cell unmounts when the page turns, the filter narrows or a sort moves
   * the child off the page - and a remark typed just before that is exactly
   * the one whose timer had not fired. Clearing the timer on unmount, which is
   * what an ordinary debounce does, threw it away.
   */
  const { s, api } = saver();
  s.change('Left at noon');
  mock.timers.tick(100);
  s.dispose();
  assert.deepEqual(api.calls, ['Left at noon']);
});

test('leaving the box saves without waiting out the debounce', async () => {
  const { s, api } = saver();
  s.change('dentist');
  s.flush();
  assert.deepEqual(api.calls, ['dentist']);
  // And the timer it replaced does not send it a second time.
  mock.timers.tick(DEBOUNCE_MS * 2);
  assert.deepEqual(api.calls, ['dentist']);
});

test('a saved remark says so, and only once the server has it', async () => {
  const { s, api, last } = saver();
  s.change('sick');
  assert.equal(last(), 'pending');
  mock.timers.tick(DEBOUNCE_MS);
  assert.equal(last(), 'saving');
  await api.answer('sent');
  assert.equal(last(), 'saved');
});

test('a failed save is shown as failed, not as saved and not as nothing', async () => {
  /*
   * The cell used to go back to idle on a failure - no tick, no warning - so a
   * remark the server never received looked exactly like one nobody had typed
   * a save for yet. "Try again on the next keystroke" is no comfort to a
   * teacher who has stopped typing.
   */
  const { s, api, states } = saver();
  s.change('sent home with fever');
  mock.timers.tick(DEBOUNCE_MS);
  await api.answer('unreachable');
  assert.equal(states.at(-1), 'failed');
  assert.ok(!states.includes('saved'));
});

test('a failed save keeps the text and sends that same text on the retry', async () => {
  const { s, api, last } = saver();
  s.change('sent home with fever');
  mock.timers.tick(DEBOUNCE_MS);
  await api.answer('unreachable');

  // Retried on its own once the network has had a moment.
  mock.timers.tick(RETRY_MS);
  assert.deepEqual(api.calls, ['sent home with fever', 'sent home with fever']);
  await api.answer('sent');
  assert.equal(last(), 'saved');
});

test('the person can retry a failure themselves, at once', async () => {
  const { s, api, last } = saver();
  s.change('fever');
  mock.timers.tick(DEBOUNCE_MS);
  await api.answer('refused');
  assert.equal(last(), 'failed');
  s.retry();
  assert.deepEqual(api.calls, ['fever', 'fever']);
});

test('a remark the server refuses is not retried behind the teacher’s back', async () => {
  // A 4xx will be refused identically forever. Retrying it every minute is a
  // stream of requests and a spinner that never settles.
  const { s, api, last } = saver();
  s.change('x'.repeat(10));
  mock.timers.tick(DEBOUNCE_MS);
  await api.answer('refused');
  mock.timers.tick(RETRY_MS * 20);
  assert.equal(api.calls.length, 1);
  assert.equal(last(), 'failed');
});

test('a save that throws is a failure, not an unhandled rejection', async () => {
  const states = [];
  const s = remarkSaver({
    initial: '',
    save: () => Promise.reject(new Error('network')),
    onState: (state) => states.push(state),
  });
  s.change('fever');
  mock.timers.tick(DEBOUNCE_MS);
  await settle();
  assert.equal(states.at(-1), 'failed');
});

test('two saves never cross: the newer text waits for the older one', async () => {
  /*
   * Two requests from one box can land in either order, and the server keeps
   * whichever lands last. "sick" overtaking "sick, sent home" would leave the
   * shorter remark on file with a tick beside the longer one.
   */
  const { s, api, last } = saver();
  s.change('sick');
  mock.timers.tick(DEBOUNCE_MS);
  s.change('sick, sent home');
  mock.timers.tick(DEBOUNCE_MS);
  assert.deepEqual(api.calls, ['sick'], 'a second save went out while the first was open');

  await api.answer('sent');
  assert.deepEqual(api.calls, ['sick', 'sick, sent home']);
  assert.equal(last(), 'saving', 'it said saved while the newer text was still on its way');
  await api.answer('sent');
  assert.equal(last(), 'saved');
});

test('the remark read from the server is not written straight back', async () => {
  // Forty students, forty pointless round trips every time the register opens.
  const { s, api } = saver({ initial: 'dentist' });
  mock.timers.tick(DEBOUNCE_MS * 2);
  s.flush();
  s.dispose();
  assert.deepEqual(api.calls, []);
});

test('typing back to what is on file sends nothing', async () => {
  const { s, api, last } = saver({ initial: 'dentist' });
  s.change('dentis');
  s.change('dentist');
  mock.timers.tick(DEBOUNCE_MS);
  assert.deepEqual(api.calls, []);
  assert.equal(last(), 'idle');
});

test('emptying the box deletes the remark', async () => {
  /*
   * It used to say "the saved one stays", because the batch reads a blank
   * remark as "leave it alone" and the box had no other way to the server.
   * The remark has its own write now, and a blank one is a removal - sent like
   * any other save, and ticked only once the server has done it.
   */
  const { s, api, last } = saver({ initial: 'dentist' });
  s.change('');
  mock.timers.tick(DEBOUNCE_MS);
  assert.deepEqual(api.calls, ['']);
  assert.equal(last(), 'saving');
  await api.answer('sent');
  assert.equal(last(), 'saved');

  // And it stays deleted: an empty box over an empty remark sends nothing.
  s.change(' ');
  mock.timers.tick(DEBOUNCE_MS);
  assert.deepEqual(api.calls, ['']);
});

test('a removal that fails says so and keeps trying, like any other save', async () => {
  const { s, api, last } = saver({ initial: 'dentist' });
  s.change('');
  s.flush();
  await api.answer('unreachable');
  assert.equal(last(), 'failed');
  mock.timers.tick(RETRY_MS);
  assert.deepEqual(api.calls, ['', '']);
});

test('a remark for a child with no mark is held for the register, not failed', async () => {
  /*
   * A remark is written beside a mark, and saving one no longer marks the
   * child - that is what made a note count them as taken. The server says
   * "not yet", the box keeps the text and says it goes with the register, and
   * nothing retries on a timer: the answer is the same until somebody marks.
   */
  const { s, api, last } = saver();
  s.change('Bus late');
  mock.timers.tick(DEBOUNCE_MS);
  await api.answer('held');
  assert.equal(last(), 'held');
  mock.timers.tick(RETRY_MS * 20);
  assert.deepEqual(api.calls, ['Bus late']);
});

test('a held remark is saved once the child is marked', async () => {
  // The register landed. The register carried the text, so this save comes
  // back unchanged - and it is what puts a tick in the box.
  const { s, api, last } = saver();
  s.change('Bus late');
  s.flush();
  await api.answer('held');

  s.marked();
  assert.deepEqual(api.calls, ['Bus late', 'Bus late']);
  await api.answer('sent');
  assert.equal(last(), 'saved');
});

test('being marked sends nothing from a box that was not waiting for it', async () => {
  const { s, api } = saver({ initial: 'dentist' });
  s.marked();
  s.change('dentist, then home');
  s.flush();
  await api.answer('sent');
  s.marked();
  assert.deepEqual(api.calls, ['dentist, then home']);
});

test('emptying a box that never had a remark says nothing at all', async () => {
  const { s, api, last } = saver();
  s.change('a');
  s.change('');
  mock.timers.tick(DEBOUNCE_MS);
  assert.deepEqual(api.calls, []);
  assert.equal(last(), 'idle');
});

test('a gone cell does not keep retrying where nobody can see it', async () => {
  // The register the teacher submits still carries the text; a timer that
  // outlives its row would be requests with no one to tell.
  const { s, api } = saver();
  s.change('fever');
  s.dispose();
  await api.answer('unreachable');
  mock.timers.tick(RETRY_MS * 20);
  assert.equal(api.calls.length, 1);
});

// ------------------------------------------------------------ what is shown

const LABELS = {
  saved: 'Saved',
  saving: 'Saving',
  failed: 'Not saved yet.',
  retry: 'Try again',
  held: 'Not marked yet, so this goes with the register.',
};

const status = (state) =>
  renderToStaticMarkup(h(RemarkStatus, { state, labels: LABELS, onRetry: () => {} }));

test('a failure is said in words with a retry beside it, not only an icon', async () => {
  const html = status('failed');
  assert.match(html, /Not saved yet\./);
  assert.match(html, /<button[^>]*>Try again<\/button>/);
});

test('the save is announced to somebody not watching the box', async () => {
  // The live region is there in every state, so it exists before there is
  // anything to announce - a region that arrives with its message often is
  // not read.
  for (const state of ['idle', 'pending', 'saving', 'saved', 'failed', 'held']) {
    assert.match(status(state), /aria-live="polite"/, state);
  }
  assert.match(status('saved'), /Saved/);
});

test('a held remark says it goes with the register, and does not say saved', async () => {
  assert.match(status('held'), /goes with the register/);
  assert.ok(!/Saved</.test(status('held')));
});

test('nothing on the screen says a cleared remark stays any more', async () => {
  // The line S1-WEB-26 had to show, because a blank box could not delete. It
  // can now, so the words have gone from both languages.
  const { LOCALES, stringsFor } = await import('../dist-test/i18n/strings.js');
  for (const language of LOCALES) {
    const table = stringsFor(language);
    assert.equal(table.register.remarkKept, undefined, language);
    assert.ok(table.register.remarkHeld, language);
  }
});

test('an ordinary row carries no line under its box', async () => {
  // Only the two answers a tick cannot give grow the row.
  // `data-part`, because the classes are the design system's: a test that
  // reads them passes vacuously the day a class is renamed.
  assert.ok(!/data-part="remark-note"/.test(status('idle')));
  assert.ok(!/data-part="remark-note"/.test(status('saved')));
  // And the two that do grow it say so, so the negatives above mean something.
  assert.match(status('failed'), /data-part="remark-note"/);
  assert.match(status('held'), /data-part="remark-note"/);
});

// ------------------------------------------------------------- the request

/** A client that answers PUT and DELETE with one status, and remembers the calls. */
const remarkClient = (status) => {
  const calls = [];
  const answer = (method) => (path, init) => {
    calls.push({ method, path, params: init.params, body: init.body });
    if (status === 0) return Promise.reject(new Error('offline'));
    return Promise.resolve({ response: { ok: status < 400, status } });
  };
  return { calls, client: { PUT: answer('PUT'), DELETE: answer('DELETE') } };
};

const PATH = '/v1/attendance/{date}/students/{studentId}/remark';

test('a remark goes to its own endpoint, and never through the register', async () => {
  /*
   * Through the batch, a remark recorded a mark with it - whatever the screen
   * showed - and the heading's "taken today for N" counted a child whose only
   * change was a note. The client is given no POST at all, so a remark that
   * reached for the batch would throw rather than pass.
   */
  const { calls, client } = remarkClient(200);
  assert.equal(await writeRemark('s1', '2026-10-18', 'Fever', client), 'sent');
  assert.deepEqual(calls, [
    {
      method: 'PUT',
      path: PATH,
      params: { path: { date: '2026-10-18', studentId: 's1' } },
      body: { note: 'Fever' },
    },
  ]);
});

test('an empty box is a DELETE, which is what clears the remark', async () => {
  const { calls, client } = remarkClient(204);
  assert.equal(await writeRemark('s1', '2026-10-18', '  ', client), 'sent');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'DELETE');
  assert.equal(calls[0].path, PATH);
  assert.equal(calls[0].body, undefined);
});

test('the server’s answers are read the way the register reads them', async () => {
  const outcome = async (status) => writeRemark('s1', '2026-10-18', 'x', remarkClient(status).client);
  // No mark yet: held for the register, not a failure.
  assert.equal(await outcome(409), 'held');
  // Ours to fix, worth another try.
  assert.equal(await outcome(503), 'unreachable');
  // About this remark, and the same every time.
  assert.equal(await outcome(403), 'refused');
  assert.equal(await outcome(400), 'refused');
  // No answer at all.
  assert.equal(await outcome(0), 'unreachable');
});
