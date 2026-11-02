import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type, window } from './platform-harness.mjs';

/**
 * The sales pipeline (S4-PLT-37): the four figures, the funnel and time in
 * stage; a board column per stage and a list with filters; a lead opened
 * with its next step, owner and history; moves sent as the API wants them,
 * lost only with a reason; refusals said; the five states.
 */
const { SalesPipelineScreen, LeadsError, leadFromDraft, EMPTY_LEAD } = await import('../dist-test/platform/LeadsScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const lead = (over = {}) => ({
  id: 'l-1',
  schoolName: 'Lotus Valley',
  city: 'Coimbatore',
  board: 'cbse',
  students: 900,
  contactName: 'Meena R',
  contactPhone: '+919876500000',
  contactEmail: '',
  source: 'referral',
  stage: 'demo_booked',
  stageSince: '2026-10-30T05:00:00.000Z',
  daysInStage: 3,
  lostReason: null,
  lostNote: '',
  nextStep: 'Demo on Friday',
  nextStepOn: '2026-11-06',
  stale: false,
  ownerId: 'u-1',
  ownerName: 'Gowtham',
  schoolId: null,
  createdAt: '2026-10-28T05:00:00.000Z',
  moves: [
    { from: null, to: 'enquiry', note: '', by: 'Gowtham', at: '2026-10-28T05:00:00.000Z' },
    { from: 'enquiry', to: 'demo_booked', note: '', by: 'Gowtham', at: '2026-10-30T05:00:00.000Z' },
  ],
  ...over,
});

const pipeline = (items = [lead(), lead({ id: 'l-2', schoolName: 'Sunrise', stage: 'enquiry', nextStep: '', nextStepOn: null, stale: true, ownerId: null, ownerName: null }), lead({ id: 'l-3', schoolName: 'Oak Ridge', stage: 'lost', lostReason: 'price' })]) => ({
  stages: ['enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost'].map((stage) => ({
    stage,
    leads: items.filter((i) => i.stage === stage).length,
    students: 0,
  })),
  conversion: [
    { stage: 'enquiry', reached: 3, rate: 1 },
    { stage: 'demo_booked', reached: 2, rate: 0.67 },
    { stage: 'demo_done', reached: 0, rate: 0 },
    { stage: 'trial', reached: 0, rate: 0 },
    { stage: 'won', reached: 0, rate: 0 },
  ],
  winRate: items.some((i) => i.stage === 'lost') ? 0 : null,
  timeInStage: [
    { stage: 'enquiry', medianDays: 2, samples: 2 },
    { stage: 'demo_booked', medianDays: null, samples: 0 },
    { stage: 'demo_done', medianDays: null, samples: 0 },
    { stage: 'trial', medianDays: null, samples: 0 },
  ],
  stale: items.filter((i) => i.stale).length,
  owners: [{ id: 'u-1', name: 'Gowtham' }],
  items,
});

function fake(over = {}) {
  const calls = { pipeline: 0, create: [], update: [], move: [] };
  return {
    calls,
    source: {
      pipeline: async () => (calls.pipeline++, over.pipeline ? over.pipeline() : pipeline()),
      create: async (body) => (calls.create.push(body), lead({ id: 'l-new', ...body, stage: 'enquiry' })),
      update: async (id, body) => (calls.update.push([id, body]), lead(body)),
      move: async (id, body) => {
        calls.move.push([id, body]);
        if (over.move) return over.move();
        return lead({ stage: body.stage, lostReason: body.lostReason ?? null });
      },
    },
  };
}

const body = () => window.document.body;

test('ready: the figures, the funnel, time in stage, and a column per stage', async () => {
  const { source, calls } = fake();
  const m = await mount(h(SalesPipelineScreen, { source }));
  assert.equal(calls.pipeline, 1);
  const cards = m.all('[data-part="stat-card"]').map((c) => c.textContent);
  assert.match(cards[0], /Open leads.*2/);
  assert.match(cards[2], /Win rate.*0%.*0 won, 1 lost/);
  assert.match(cards[3], /Next step overdue.*1/);
  assert.match(m.q('[data-stage-time="enquiry"]').textContent, /2 days \(median of 2\)/);
  assert.match(m.q('[data-stage-time="trial"]').textContent, /No lead has moved on yet/);
  assert.equal(m.all('[data-column]').length, 6);
  assert.ok(m.q('[data-column="demo_booked"] [data-lead="l-1"]'));
  const sunrise = m.q('[data-column="enquiry"] [data-lead="l-2"]');
  assert.match(sunrise.textContent, /No next step/);
  assert.match(sunrise.textContent, /Nobody yet/);
  assert.match(m.q('[data-column="lost"] [data-lead="l-3"]').textContent, /Price/);
  await m.unmount();
});

test('list: open leads by default, a stage pill narrows, search finds a school', async () => {
  const { source } = fake();
  const m = await mount(h(SalesPipelineScreen, { source }));
  await click(m.q('[data-view="list"]'));
  assert.deepEqual(m.all('[data-row]').map((r) => r.getAttribute('data-row')), ['l-1', 'l-2']);
  await click(m.q('[data-stage-filter="lost"]'));
  assert.deepEqual(m.all('[data-row]').map((r) => r.getAttribute('data-row')), ['l-3']);
  await click(m.q('[data-stage-filter="all"]'));
  await type(m.q('[data-part="search"]'), 'sunrise');
  assert.deepEqual(m.all('[data-row]').map((r) => r.getAttribute('data-row')), ['l-2']);
  await type(m.q('[data-part="search"]'), 'nowhere');
  assert.match(m.q('[data-part="none-match"]').textContent, /No lead matches/);
  await m.unmount();
});

test('a lead opens with its contact and history; a move is sent; lost needs a reason chosen', async () => {
  const { source, calls } = fake();
  const m = await mount(h(SalesPipelineScreen, { source }));
  await click(m.q('[data-lead="l-1"]'));
  const panel = body().querySelector('[data-lead-panel="l-1"]');
  assert.ok(panel, 'the lead opened');
  assert.match(panel.querySelector('[data-part="contact"]').textContent, /Meena R · \+919876500000/);
  assert.match(panel.querySelector('[data-part="history"]').textContent, /Enquiry to Demo booked.*Added at enquiry/);
  assert.ok(panel.querySelector('[data-move="trial"]').disabled, 'no school source: a trial cannot be opened here');
  await click(panel.querySelector('[data-move="demo_done"]'));
  await settle();
  assert.deepEqual(calls.move[0], ['l-1', { stage: 'demo_done' }]);

  await click(body().querySelector('[data-lead-panel] [data-move="lost"]'));
  assert.equal(calls.move.length, 1, 'mark lost asks why first');
  await click(body().querySelector('[data-reason="competitor"]'));
  await type(body().querySelector('[data-field="lost-note"]'), 'Signed with another vendor');
  await click(body().querySelector('[data-part="confirm-lost"]'));
  await settle();
  assert.deepEqual(calls.move[1], ['l-1', { stage: 'lost', lostReason: 'competitor', note: 'Signed with another vendor' }]);
  await m.unmount();
});

test('a refused move is said, and nothing changes', async () => {
  const { source } = fake({ move: failing(LeadsError, 403) });
  const m = await mount(h(SalesPipelineScreen, { source }));
  await click(m.q('[data-lead="l-1"]'));
  await click(body().querySelector('[data-lead-panel] [data-move="won"]'));
  await settle();
  assert.match(body().querySelector('[data-lead-panel] [data-part="refused"]').textContent, /read the pipeline but not change it/);
  assert.ok(m.q('[data-column="demo_booked"] [data-lead="l-1"]'), 'still where it was');
  await m.unmount();
});

test('the form: a name is needed; numbers and contacts are checked; empty fields stay empty', () => {
  assert.deepEqual(leadFromDraft(EMPTY_LEAD), { problem: 'name' });
  assert.deepEqual(leadFromDraft({ ...EMPTY_LEAD, schoolName: 'Lotus', students: '12.5' }), { problem: 'students' });
  assert.deepEqual(leadFromDraft({ ...EMPTY_LEAD, schoolName: 'Lotus', contactPhone: 'call me' }), { problem: 'phone' });
  assert.deepEqual(leadFromDraft({ ...EMPTY_LEAD, schoolName: 'Lotus', contactEmail: 'nope' }), { problem: 'email' });
  const ok = leadFromDraft({ ...EMPTY_LEAD, schoolName: ' Lotus ', students: '900', nextStepOn: '2026-11-06', ownerId: 'u-1' });
  assert.deepEqual(ok.body, {
    schoolName: 'Lotus',
    city: '',
    board: 'cbse',
    students: 900,
    contactName: '',
    contactPhone: '',
    contactEmail: '',
    source: 'website',
    nextStep: '',
    nextStepOn: '2026-11-06',
    ownerId: 'u-1',
  });
  assert.equal(leadFromDraft({ ...EMPTY_LEAD, schoolName: 'Lotus' }).body.ownerId, null, 'nobody, said as null');
});

test('empty, no-permission, offline and error', async () => {
  const empty = await mount(h(SalesPipelineScreen, { source: fake({ pipeline: async () => pipeline([]) }).source }));
  assert.match(empty.container.textContent, /No leads yet/);
  await empty.unmount();
  const denied = await mount(h(SalesPipelineScreen, { source: { ...fake().source, pipeline: failing(LeadsError, 403) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(SalesPipelineScreen, { source: { ...fake().source, pipeline: failing(LeadsError, 0) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const broken = await mount(h(SalesPipelineScreen, { source: { ...fake().source, pipeline: failing(LeadsError, 500) } }));
  assert.match(broken.container.textContent, /could not be read/);
  await broken.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').sales;
  const hi = stringsFor('hi').sales;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
});
