import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * NPS (S4-PLT-41): the prompt shows only when the API says to ask, sends a
 * score with a comment and consent, or "not now" with nothing; the platform
 * screen shows the figures, the schools lowest first, and names a detractor
 * only when they agreed to a call.
 */
const { NpsPrompt, NpsScreen, NpsError, scoreTint } = await import('../dist-test/platform/NpsScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const fig = (nps, responses, promoters, passives, detractors) => ({ nps, responses, promoters, passives, detractors });
const answer = (over) => ({ id: 'a', schoolId: 's-1', schoolName: 'Lotus', audience: 'parent', score: 3, comment: '', contactName: null, contactPhone: null, at: '2026-11-01T05:00:00Z', ...over });
const overview = (over = {}) => ({
  since: '2025-11-01T00:00:00Z',
  all: fig(10, 10, 4, 3, 3),
  staff: fig(50, 4, 2, 2, 0),
  parents: fig(-17, 6, 2, 1, 3),
  trend: [{ quarter: '2026-Q3', ...fig(-20, 5, 1, 2, 2) }, { quarter: '2026-Q4', ...fig(40, 5, 3, 1, 1) }],
  schools: [
    { schoolId: 's-2', schoolName: 'Sunrise', all: fig(-50, 2, 0, 1, 1), staff: fig(null, 0, 0, 0, 0), parents: fig(-50, 2, 0, 1, 1), lastAt: '2026-11-01T05:00:00Z' },
    { schoolId: 's-1', schoolName: 'Lotus', all: fig(25, 8, 4, 2, 2), staff: fig(50, 4, 2, 2, 0), parents: fig(0, 4, 2, 0, 2), lastAt: '2026-11-02T05:00:00Z' },
  ],
  detractors: [answer({ id: 'd1', comment: 'Fees page is confusing', contactName: 'Meena', contactPhone: '+919800000003' }), answer({ id: 'd2', schoolName: 'Sunrise', audience: 'staff', score: 5 })],
  comments: [answer({ id: 'd1', comment: 'Fees page is confusing', contactName: 'Meena', contactPhone: '+919800000003' })],
  ...over,
});

test('a score is coloured as the scale reads', () => {
  assert.deepEqual([0, 6, 7, 8, 9, 10].map(scoreTint), ['rose', 'rose', 'amber', 'amber', 'green', 'green']);
});

test('the prompt: hidden unless asked; a score opens the comment; sent with consent', async () => {
  const quiet = await mount(h(NpsPrompt, { source: { mine: async () => ({ ask: false, quarter: '2026-Q4' }), answer: async () => ({}) } }));
  assert.ok(!quiet.q('[data-part="nps-prompt"]'));
  await quiet.unmount();

  const sent = [];
  const m = await mount(h(NpsPrompt, { source: { mine: async () => ({ ask: true, quarter: '2026-Q4' }), answer: async (b) => (sent.push(b), {}) } }));
  assert.match(m.q('[data-part="nps-prompt"]').textContent, /How likely are you to recommend/);
  assert.equal(m.all('[data-score]').length, 11);
  assert.ok(!m.q('[data-field="nps-comment"]'), 'no comment box before a score');
  await click(m.q('[data-score="4"]'));
  await type(m.q('[data-field="nps-comment"]'), ' Reports are slow ');
  await click(m.q('[data-field="nps-contact"]'));
  await click(m.q('[data-part="nps-send"]'));
  await settle();
  assert.deepEqual(sent, [{ score: 4, comment: 'Reports are slow', mayContact: true }]);
  assert.match(m.container.textContent, /Thank you/);
  await m.unmount();
});

test('the prompt: "not now" sends nothing but itself and goes away; a failure is said', async () => {
  const sent = [];
  const m = await mount(h(NpsPrompt, { source: { mine: async () => ({ ask: true, quarter: '2026-Q4' }), answer: async (b) => (sent.push(b), {}) } }));
  await click(m.q('[data-part="nps-not-now"]'));
  await settle();
  assert.deepEqual(sent, [{}]);
  // The prompt leaves through AnimatePresence, which needs its exit to run
  // out in jsdom; and a DOM node handed to assert.equal is printed whole on
  // failure, which is how this test once ran out of memory.
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(!m.q('[data-part="nps-prompt"]'), 'the prompt has gone');
  await m.unmount();

  const broken = await mount(h(NpsPrompt, { source: { mine: async () => ({ ask: true, quarter: '2026-Q4' }), answer: failing(NpsError, 500) } }));
  await click(broken.q('[data-score="9"]'));
  await click(broken.q('[data-part="nps-send"]'));
  await settle();
  assert.match(broken.q('[data-part="nps-refused"]').textContent, /did not go through/);
  await broken.unmount();
});

test('the platform view: figures, trend, schools lowest first, a detractor named only by consent', async () => {
  const months = [];
  const m = await mount(h(NpsScreen, { source: { overview: async (n) => (months.push(n), overview()) } }));
  assert.deepEqual(months, [12]);
  const cards = m.all('[data-part="stat-card"]').map((c) => c.textContent);
  assert.match(cards[0], /NPS.*\+10.*10 answers/);
  assert.match(cards[2], /Parents.*-17.*2 promoters, 1 passive, 3 detractors/);
  assert.match(cards[3], /Detractors.*2.*1 agreed to a call/);
  assert.match(m.q('[data-quarter="2026-Q4"]').textContent, /\+40/);
  assert.deepEqual(m.all('[data-school]').map((x) => x.getAttribute('data-school')), ['s-2', 's-1']);
  assert.match(m.q('[data-school="s-2"]').textContent, /None yet/, 'no principal answers is said, not zero');
  assert.match(m.q('[data-part="detractors"] [data-answer="d1"]').textContent, /May call: Meena, \+919800000003/);
  assert.match(m.q('[data-part="detractors"] [data-answer="d2"]').textContent, /Did not ask to be called/);
  await click(m.q('[data-months="24"]'));
  assert.deepEqual(months, [12, 24]);
  await m.unmount();
});

test('empty, no-permission, offline and error', async () => {
  const empty = await mount(h(NpsScreen, { source: { overview: async () => overview({ all: fig(null, 0, 0, 0, 0) }) } }));
  assert.match(empty.container.textContent, /No answers in this period yet/);
  await empty.unmount();
  for (const [status, words] of [[403, /platform tenants/], [0, /offline/], [500, /could not be read/]]) {
    const m = await mount(h(NpsScreen, { source: { overview: failing(NpsError, status) } }));
    assert.match(m.container.textContent, words);
    await m.unmount();
  }
});

test('Hindi has every key', () => {
  const en = stringsFor('en').nps;
  const hi = stringsFor('hi').nps;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.question, en.question);
});
