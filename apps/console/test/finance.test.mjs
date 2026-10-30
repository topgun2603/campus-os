import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * Invoices and payments.
 *
 * Effects do not run under react-dom/server, so the three panels never
 * leave their loading state here - which is why the donut, the settlement
 * panel, the overdue tag and the two state machines are exported and
 * exercised directly.
 *
 * The donut gets the most attention because it is the part that can lie:
 * an arc is a picture of a number, and a picture that disagrees with the
 * number beside it is worse than no picture.
 */
const {
  CollectionDonut,
  SettlementPanel,
  OverdueTag,
  panelStatus,
  owingStatus,
  escrowTone,
  escrowName,
} = await import('../dist-test/finance/FinanceScreen.js');
const { apiFinanceSource, FinanceError } = await import('../dist-test/finance/finance.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

/** English, because these tests are about the decisions rather than the words. */
const t = stringsFor('en');

const money = (paise, display) => ({ paise, display });

const summary = (over = {}) => ({
  billed: money(184250000, '₹18,42,500'),
  collected: money(133400000, '₹13,34,000'),
  outstanding: money(50850000, '₹5,08,500'),
  collectedPercent: 72.4,
  invoices: 148,
  academicYear: '2026-27',
  ...over,
});

const donut = (over) => renderToStaticMarkup(h(CollectionDonut, { summary: summary(over), t }));

/** The circumference the component draws with: 2πr, r = 54. */
const CIRCUMFERENCE = 2 * Math.PI * 54;
const offsetOf = (html) => Number(/stroke-dashoffset="([\d.]+)"/.exec(html)?.[1] ?? NaN);

// ----------------------------------------------------------- the donut

test('the arc is drawn at the percentage, on the first paint', () => {
  /*
   * This is the bug this test exists for, and it was there twice.
   *
   * With `initial` set to a full offset the ring rendered empty and filled
   * only once an animation frame arrived - a chart that looks like it
   * failed. Removing `initial` rendered no offset at all, so the ring
   * defaulted to complete: every rupee collected, which is a far worse
   * thing for a finance screen to claim for a frame.
   */
  const html = donut();
  const drawn = ((CIRCUMFERENCE - offsetOf(html)) / CIRCUMFERENCE) * 100;
  assert.ok(Math.abs(drawn - 72.4) < 0.1, `the ring draws ${drawn.toFixed(1)}%, not 72.4%`);
});

test('a fully collected year draws a complete ring', () => {
  const html = donut({ collectedPercent: 100, outstanding: money(0, '₹0') });
  assert.equal(offsetOf(html), 0);
});

test('and a year with nothing collected draws none of it', () => {
  const html = donut({ collectedPercent: 0, collected: money(0, '₹0') });
  assert.ok(Math.abs(offsetOf(html) - CIRCUMFERENCE) < 0.01);
});

test('the figures are beside the arc, because nobody reads a percentage off a ring', () => {
  const html = donut();
  assert.match(html, /₹18,42,500/);
  assert.match(html, /₹13,34,000/);
  assert.match(html, /₹5,08,500/);
  assert.match(html, /148 invoices in 2026-27/);
});

test('the arc carries its claim for a screen reader, which cannot read an arc', () => {
  const html = donut();
  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="72\.4% collected — ₹13,34,000 of ₹18,42,500"/);
});

test('a school that has billed nothing is told so, not shown a 0% chart', () => {
  // An invisible arc beside a big "0.0%" reads as a chart that failed to
  // draw. A complete grey ring and a sentence is the honest version.
  const html = donut({
    billed: money(0, '₹0'),
    collected: money(0, '₹0'),
    outstanding: money(0, '₹0'),
    collectedPercent: 0,
    invoices: 0,
  });
  assert.ok(!html.includes('donut-fill'), 'an empty arc was drawn for a school with no invoices');
  assert.match(html, /Nothing has been billed for this year yet/);
  assert.match(html, />—</);
});

test('the figure in the hole takes its size from the type scale, not from a number', () => {
  // A type style is four values that travel together; picking two of them
  // in a stylesheet is the bug the token layer exists to prevent.
  assert.match(donut(), /class="donut-figure ais-type-metric"/);
});

// ------------------------------------------------------- the settlements

const settlement = (over = {}) => ({
  byState: [
    {
      escrowState: 'settled',
      amount: money(120000000, '₹12,00,000'),
      payments: 37,
      latestSettledOn: '2026-04-18',
    },
    { escrowState: 'held', amount: money(13400000, '₹1,34,000'), payments: 6, latestSettledOn: null },
  ],
  inEscrow: money(13400000, '₹1,34,000'),
  settled: money(120000000, '₹12,00,000'),
  provider: null,
  ...over,
});

const settle = (over) =>
  renderToStaticMarkup(h(SettlementPanel, { summary: settlement(over), t }));

test('the figure a bursar reconciles leads the panel', () => {
  // "Money never rests with the platform" is a non-negotiable, so what is
  // collected and not yet in the school's account is the number that
  // matters on a Monday.
  const html = settle();
  assert.match(html, /Collected, not yet in the school’s account/);
  assert.match(html, /settle-amount[^>]*>₹1,34,000/);
});

test('each escrow state says how much and how many', () => {
  const html = settle();
  assert.match(html, /Settled/);
  assert.match(html, /37 payments · latest 2026-04-18/);
  // Held money has never settled, so it carries no date rather than a blank
  // one that reads as a missing value.
  assert.match(html, /6 payments<\/span>/);
});

test('an undecided aggregator says so rather than naming one', () => {
  /*
   * DEC-02 is open - which aggregator, and what the split limits are - and
   * it is the owner's decision. A console that printed a provider name
   * would be answering it.
   */
  assert.match(settle({ provider: null }), /No payment aggregator is chosen yet — DEC-02/);
  assert.match(settle({ provider: 'Razorpay Route' }), /Through Razorpay Route\./);
});

test('no payments yet is an ordinary state, not a failure', () => {
  const html = settle({ byState: [], inEscrow: money(0, '₹0'), settled: money(0, '₹0') });
  assert.match(html, /No payments have come through yet/);
});

test('failed money is the only escrow state anybody has to act on', () => {
  assert.equal(escrowTone('failed'), 'highRisk');
  assert.equal(escrowTone('settled'), 'paid');
  assert.equal(escrowTone('held'), 'pending');
  // A state from a newer server still reads as words rather than as a key.
  assert.equal(escrowName('reversed', t), 'reversed');
});

// ---------------------------------------------------------- who still owes

const overdue = (days) => renderToStaticMarkup(h(OverdueTag, { days, t }));

test('a bill that is out and not yet late gets no badge', () => {
  // Nineteen hundred rows each wearing a badge hides the one that matters.
  // And zero days is not "owes nothing": those rows are not returned.
  const html = overdue(0);
  assert.match(html, /Not yet due/);
  assert.ok(!html.includes('pill'));
});

test('lateness is shown as days, which is a fact, not as a risk score', () => {
  /*
   * The item's title asks for "default risk" and there is no model -
   * S4-AI-03 builds one. A column called risk holding a number somebody
   * invented is the worst kind of number, because it looks like it came
   * from somewhere. docs/design/README.md records the gap.
   */
  assert.match(overdue(34), /34 days late/);
  assert.match(overdue(1), /1 day late/);
});

test('two months late is where a school starts telephoning', () => {
  assert.match(overdue(59), /data-tone="pending"/);
  assert.match(overdue(61), /data-tone="highRisk"/);
});

// --------------------------------------------------------------- states

const owing = (over = {}) =>
  owingStatus({ t, data: null, failure: null, roles: ['bursar'], onRetry: () => undefined, ...over });

const page = (items, over = {}) => ({
  items,
  page: 1,
  pageSize: 10,
  total: items.length,
  totalOutstanding: money(0, '₹0'),
  ...over,
});

test('each panel fails on its own, and says nothing was written', () => {
  // Three calls, three retries. A settlements call that times out must not
  // take down the list an accounts clerk works from all day.
  const s = panelStatus({
    t,
    data: null,
    failure: 500,
    roles: ['bursar'],
    onRetry: () => undefined,
    what: t.finance.failedSettlements,
  });
  assert.equal(s.kind, 'error');
  assert.equal(s.what, 'The settlement figures could not be loaded.');
  assert.equal(s.wrote, 'nothing');
});

test('a refusal sends the reader to their principal, not to the helpdesk', () => {
  const s = owing({ failure: 403 });
  assert.equal(s.kind, 'noPermission');
  assert.deepEqual(s.roles, ['bursar']);
});

test('nobody owing anything is the best news on the screen, and reads like it', () => {
  const s = owing({ data: page([]) });
  assert.equal(s.kind, 'empty');
  assert.match(s.what, /Nobody owes anything/);
});

test('an empty page of a non-empty list says something different', () => {
  // "Nobody owes anything" would be a lie on page nine of a list of eighty.
  const s = owing({ data: page([], { total: 80, page: 9 }) });
  assert.match(s.what, /nothing on this page/);
});

test('rows to show is ready', () => {
  const s = owing({ data: page([{ studentId: 'a' }]) });
  assert.equal(s.kind, 'ready');
});

// --------------------------------------------------------------- the source

test('the campus and the year travel with every one of the three calls', async () => {
  const asked = [];
  const client = {
    GET: (path, options) => {
      asked.push({ path, query: options.params.query });
      return Promise.resolve({ data: {}, response: { ok: true, status: 200 } });
    },
  };
  const source = apiFinanceSource(client);
  const scope = { branchId: 'branch-main', academicYear: '2026-27' };

  await source.collection(scope);
  await source.settlements(scope);
  await source.outstanding({ ...scope, page: 2, pageSize: 10, sort: 'overdue' });

  assert.deepEqual(
    asked.map((a) => a.path),
    ['/v1/finance/collection', '/v1/finance/settlements', '/v1/finance/outstanding'],
  );
  for (const call of asked) {
    assert.equal(call.query.branchId, 'branch-main');
    assert.equal(call.query.academicYear, '2026-27');
  }
  assert.equal(asked[2].query.page, 2);
  // Sorting is the server's: ordering one page of twenty out of ninety-six
  // would look like a sort and not be one.
  assert.equal(asked[2].query.sort, 'overdue');
});

test('an unset campus is left out rather than sent empty', async () => {
  let query = null;
  const client = {
    GET: (_path, options) => {
      query = options.params.query;
      return Promise.resolve({ data: {}, response: { ok: true, status: 200 } });
    },
  };
  await apiFinanceSource(client).collection({});
  assert.deepEqual(query, {});
});

test('the status is carried through, so the screen can tell refusal from failure', async () => {
  const client = {
    GET: () => Promise.resolve({ data: undefined, response: { ok: false, status: 403 } }),
  };
  await assert.rejects(apiFinanceSource(client).collection({}), (error) => {
    assert.ok(error instanceof FinanceError);
    assert.equal(error.status, 403);
    return true;
  });
});

// ----------------------------------------------------------------- words

test('one student is not "1 students"', () => {
  assert.equal(t.finance.owedBy('₹4,000', 1), '₹4,000 from 1 student');
  assert.equal(t.finance.owedBy('₹4,000', 2), '₹4,000 from 2 students');
  assert.equal(t.finance.invoiceCount(1, '2026-27'), '1 invoice in 2026-27');
});

test('Hindi has every key English has', () => {
  const hi = stringsFor('hi');
  assert.notEqual(hi.finance.title, t.finance.title);
  assert.equal(Object.keys(hi.finance.escrow).length, Object.keys(t.finance.escrow).length);
  assert.match(hi.finance.daysLate(34), /34/);
});
