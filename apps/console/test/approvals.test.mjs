import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The approvals queue.
 *
 * Effects do not run under react-dom/server, so the queue itself never
 * leaves its loading state here - which is why the row and the state
 * machine are exported and rendered directly. What that leaves uncovered is
 * the wiring; what it covers is every decision in the screen: which of the
 * five states a response produces, what a row offers in each of its six
 * states, and that the request the button sends carries the reason.
 */
const { toStatus, ApprovalRow, moduleName } = await import(
  '../dist-test/approvals/ApprovalsQueue.js'
);
const { apiApprovalSource, ApprovalsError } = await import(
  '../dist-test/approvals/approvals.source.js'
);
const { stringsFor } = await import('../dist-test/i18n/strings.js');

/** English, because these tests are about the decisions rather than the words. */
const t = stringsFor('en');

const request = (over = {}) => ({
  id: 'appr-1',
  entityType: 'invoice_concession',
  entityId: 'inv-7',
  module: 'invoicing_payments',
  summary: 'Waive one term of tuition for Aarav Sharma',
  reason: 'Father lost his job in June.',
  amountPaise: 2500000,
  amount: '₹25,000',
  branchId: null,
  requestedByLabel: 'Priya Nair',
  requestedAt: '2026-09-12T09:41:00.000Z',
  status: 'pending',
  decidedByLabel: null,
  decidedAt: null,
  decisionNote: null,
  supersedesId: null,
  canDecide: true,
  ...over,
});

const row = (state, over = {}) =>
  renderToStaticMarkup(
    h(ApprovalRow, {
      entry: { request: request(over), state },
      t,
      onAsk: () => undefined,
      onReason: () => undefined,
      onCancel: () => undefined,
      onConfirm: () => undefined,
    }),
  );

const state = (over = {}) =>
  toStatus({ t, entries: null, failure: null, roles: ['principal'], onRetry: () => undefined, ...over });

const entries = (n) =>
  Array.from({ length: n }, (_, i) => ({
    request: request({ id: `appr-${i}` }),
    state: { kind: 'waiting' },
  }));

// ------------------------------------------------------------- five states

test('nothing loaded yet is the loading state', () => {
  assert.equal(state().kind, 'loading');
});

test('an empty queue is good news, and is written as good news', () => {
  // Not "no approvals found". An empty queue means somebody is up to date,
  // and a head of school reading their dashboard should be told that rather
  // than shown a grey box with nothing in it.
  const s = state({ entries: [] });
  assert.equal(s.kind, 'empty');
  assert.match(s.what, /Nothing is waiting on you/);
});

test('a refusal is not a failure', () => {
  // Sending somebody to the helpdesk when their principal is the one who can
  // fix it wastes both their days.
  const s = state({ failure: 403 });
  assert.equal(s.kind, 'noPermission');
  assert.deepEqual(s.roles, ['principal']);
});

test('a failure says nothing was written, because that is the first question', () => {
  const s = state({ failure: 500 });
  assert.equal(s.kind, 'error');
  assert.equal(s.wrote, 'nothing');
  assert.ok(s.traceId);
});

test('a queue with something in it is ready', () => {
  assert.equal(state({ entries: entries(2) }).kind, 'ready');
});

// ----------------------------------------------------------------- the row

test('a waiting row offers both decisions and neither is red-filled', () => {
  const html = row({ kind: 'waiting' });
  assert.match(html, /Approve/);
  assert.match(html, /Reject/);
  // The design system rules out a red-filled button: it is the easiest one
  // to hit by accident, and the word does the warning.
  assert.match(html, /data-variant="destructive"/);
  // Tinted, never filled: the destructive variant's background is the card,
  // and only its hover carries a wash of the danger colour.
  assert.ok(!/[\s"]bg-destructive[\s"]/.test(html));
});

test('the row says what it is about, who asked, and how much turns on it', () => {
  const html = row({ kind: 'waiting' });
  assert.match(html, /Waive one term of tuition for Aarav Sharma/);
  assert.match(html, /asked by Priya Nair/);
  assert.match(html, /₹25,000/);
  // The requester's own words are evidence, and they are on the row rather
  // than behind a click.
  assert.match(html, /Father lost his job in June/);
});

test('the module is set as the school’s word, not as the permission key', () => {
  const html = row({ kind: 'waiting' });
  assert.match(html, /Invoices and payments/);
  assert.ok(!html.includes('invoicing_payments'));
});

test('an approval about nothing financial shows no amount at all', () => {
  // Zero would be a lie about a request that has no amount: a role change is
  // not a nil-value payment.
  const html = row({ kind: 'waiting' }, { amountPaise: null, amount: null });
  assert.ok(!html.includes('data-part="amount"'));
  assert.ok(!html.includes('₹'));
});

test('a request with no stated reason does not draw an empty paragraph', () => {
  const html = row({ kind: 'waiting' }, { reason: null });
  assert.ok(!html.includes('data-part="why"'));
  assert.ok(!html.includes('<p'));
});

// ------------------------------------------------------- resolving in place

test('asking for a reason happens in the row, not on another page', () => {
  const html = row({ kind: 'asking', verdict: 'approved', reason: '' });
  assert.match(html, /Why you are approving this/);
  assert.match(html, /<textarea/);
  // The row itself changes shape; nothing navigates.
  assert.match(html, /data-state="asking"/);
});

test('confirming is refused until there is a reason', () => {
  /*
   * The reason is the point of this screen, not a formality. A decision is
   * taken once, so it is the only record of why it went the way it did -
   * and a disabled button is a better teacher than a validation message
   * after the press.
   */
  const empty = row({ kind: 'asking', verdict: 'approved', reason: '' });
  assert.match(empty, /<button[^>]*disabled=""[^>]*>Confirm approval<\/button>/);

  const written = row({ kind: 'asking', verdict: 'approved', reason: 'Minuted on 12 September.' });
  assert.match(written, /Confirm approval<\/button>/);
  assert.ok(!written.includes('disabled=""'));
});

test('whitespace is not a reason', () => {
  const html = row({ kind: 'asking', verdict: 'rejected', reason: '    ' });
  assert.match(html, /disabled=""/);
});

test('the row says the decision is final before the press, not after', () => {
  // Somebody about to press a button they cannot undo should be told that
  // while they can still stop.
  const html = row({ kind: 'asking', verdict: 'rejected', reason: 'Already on a scholarship.' });
  assert.match(html, /recorded once and cannot be edited/);
});

test('a confirmed decision becomes its own done state, in place', () => {
  // The design system: "Confirmed actions become their own done state in
  // place - no toasts." A message that appears somewhere else and then
  // leaves takes the answer with it.
  const html = row({ kind: 'done', verdict: 'approved' });
  assert.match(html, /Approved/);
  assert.ok(!html.includes('<button'));
});

test('a rejection is decided, not dangerous, so it is not drawn in red', () => {
  const html = row({ kind: 'done', verdict: 'rejected' });
  assert.match(html, /data-tone="skipped"/);
  assert.ok(!html.includes('data-tone="highRisk"'));
});

test('while it is in flight the row says so and offers no second press', () => {
  const html = row({ kind: 'sending', verdict: 'approved' });
  assert.match(html, /Approving…/);
  assert.ok(!html.includes('<button'));
  assert.match(html, /role="status"/);
});

// --------------------------------------------------- two heads, one request

test('being beaten to it is shown, not swallowed', () => {
  /*
   * Two people pressing approve at the same moment is ordinary in a school,
   * and the API refuses the second with a 409. Flashing an error would leave
   * the reader guessing whether their press counted; this says who decided
   * it and stops offering the button.
   */
  const html = row({ kind: 'taken', by: 'Meena Iyer' });
  assert.match(html, /Meena Iyer decided this a moment ago/);
  assert.ok(!html.includes('<button'));
  assert.match(html, /data-state="taken"/);
});

test('and if the server did not say who, the row still does not pretend', () => {
  const html = row({ kind: 'taken', by: null }, { decidedByLabel: null });
  assert.match(html, /Somebody else decided this a moment ago/);
});

test('a decision that never reached the server can be sent again', () => {
  // Distinct from being beaten to it: nothing was recorded, so the press is
  // still available - and it keeps the reason rather than asking twice.
  const html = row({ kind: 'failed', verdict: 'approved', reason: 'Minuted.' });
  assert.match(html, /did not reach the server/);
  assert.match(html, /Try again/);
});

test('a failed send is not drawn as being beaten to it, nor as done', () => {
  // The failure path has to stay distinct from the other two endings: a row
  // that read "decided" after a 500 would tell somebody their press counted
  // when nothing was recorded.
  const html = row({ kind: 'failed', verdict: 'rejected', reason: 'Already on a scholarship.' });
  assert.match(html, /data-state="failed"/);
  assert.ok(!html.includes('decided this a moment ago'));
  assert.ok(!html.includes('data-tone='));
  assert.match(html, /<button[^>]*>Try again<\/button>/);
});

test('a failed load keeps a retry, and the retry is the load', () => {
  let retried = 0;
  const s = state({ failure: 0, onRetry: () => (retried += 1) });
  assert.equal(s.kind, 'error');
  assert.equal(s.wrote, 'nothing');
  assert.match(s.traceId, /^web_/);
  s.onRetry();
  assert.equal(retried, 1);
});

// -------------------------------------------------------------- the source

test('the queue asks the server its own question', async () => {
  let asked = null;
  const client = {
    GET: (path, options) => {
      asked = { path, options };
      return Promise.resolve({ data: [request()], response: { ok: true, status: 200 } });
    },
  };

  const list = await apiApprovalSource(client).waiting();
  assert.equal(asked.path, '/v1/approvals');
  // Not a full queue filtered here. The console deciding what "waiting on
  // me" means would decide it differently from the endpoint the button
  // then calls.
  assert.deepEqual(asked.options.params.query, { waitingOnMe: true });
  assert.equal(list.length, 1);
});

test('deciding sends the verdict and the reason to that request', async () => {
  let sent = null;
  const client = {
    POST: (path, options) => {
      sent = { path, options };
      return Promise.resolve({
        data: request({ status: 'approved' }),
        response: { ok: true, status: 201 },
      });
    },
  };

  await apiApprovalSource(client).decide('appr-9', 'approved', 'Minuted on 12 September.');
  assert.equal(sent.path, '/v1/approvals/{id}/decide');
  assert.equal(sent.options.params.path.id, 'appr-9');
  assert.deepEqual(sent.options.body, {
    status: 'approved',
    reason: 'Minuted on 12 September.',
  });
});

test('the status is carried through, because three of them mean different things', async () => {
  const client = {
    POST: () => Promise.resolve({ data: undefined, response: { ok: false, status: 409 } }),
  };

  await assert.rejects(
    apiApprovalSource(client).decide('appr-9', 'approved', 'Minuted.'),
    (error) => {
      assert.ok(error instanceof ApprovalsError);
      // 409 is somebody else having got there first, and the row shows
      // something quite different for it than for a 500.
      assert.equal(error.status, 409);
      return true;
    },
  );
});

// ------------------------------------------------------------------- words

test('a module nobody has named still reads as words', () => {
  // A key that arrives from a newer server than this console should not
  // render as snake case in front of a head of school.
  assert.equal(moduleName('library_inventory', t), 'library inventory');
  assert.equal(moduleName('staff_hr_payroll', t), 'Staff and payroll');
});

test('one decision is not "1 decisions"', () => {
  assert.equal(t.approvals.counted(1), '1 decision');
  assert.equal(t.approvals.counted(4), '4 decisions');
  assert.equal(t.approvals.andMore(1), 'And one more.');
});

test('Hindi has every key English has', async () => {
  // The table is a Record keyed by a literal type, so this is already a
  // compile error - asserted anyway, because the functions are where a
  // language quietly falls back to English.
  const hi = stringsFor('hi');
  assert.notEqual(hi.approvals.title, t.approvals.title);
  assert.match(hi.approvals.alreadyDecided('मीना'), /मीना/);
  assert.equal(Object.keys(hi.approvals.modules).length, Object.keys(t.approvals.modules).length);
});
