import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/**
 * The admissions pipeline.
 *
 * Most of what is worth testing here is about *not* keeping a second copy
 * of something the database knows: the stages come from the server, and so
 * do the moves and whether each needs a reason. A test that hardcoded the
 * funnel would pass while the screen offered a button the trigger refuses.
 *
 * Effects do not run under react-dom/server, so the strip, the move panel,
 * the timeline and the state machine are exported and exercised directly.
 */
const {
  StageStrip,
  MovePanel,
  Timeline,
  listStatus,
  refusalWords,
  enrolRefusalWords,
  stageTone,
  onDay,
} = await import('../dist-test/admissions/AdmissionsScreen.js');
const { apiAdmissionsSource, AdmissionsError } = await import(
  '../dist-test/admissions/admissions.source.js'
);
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { NAV } = await import('../dist-test/shell/nav.js');

const t = stringsFor('en');

const pipeline = (over = {}) => ({
  total: 87,
  stages: [
    { stage: 'enquiry', label: 'Enquiry', count: 31, ordinal: 10 },
    { stage: 'applied', label: 'Applied', count: 24, ordinal: 20 },
    { stage: 'assessment', label: 'Assessment', count: 9, ordinal: 30 },
    { stage: 'waitlisted', label: 'Waitlisted', count: 0, ordinal: 40 },
    { stage: 'offered', label: 'Offered', count: 12, ordinal: 50 },
  ],
  ...over,
});

const strip = (selected = null, over) =>
  renderToStaticMarkup(
    h(StageStrip, { pipeline: pipeline(over), selected, onSelect: () => undefined, t }),
  );

const MOVES = [
  { stage: 'assessment', label: 'Assessment', needsReason: false, ordinal: 30 },
  { stage: 'waitlisted', label: 'Waitlisted', needsReason: true, ordinal: 40 },
  { stage: 'rejected', label: 'Rejected', needsReason: true, ordinal: 80 },
];

const detail = (over = {}) => ({
  id: 'a1',
  reference: 'ADM-2026-0042',
  fullName: 'Aarav Sharma',
  dateOfBirth: '2019-04-12',
  seekingClass: 'Grade 1',
  guardianName: 'Meera Sharma',
  guardianPhone: '+919876500000',
  stage: 'applied',
  source: 'website',
  createdAt: '2026-04-02T08:15:00.000Z',
  timeline: [
    {
      fromStage: null,
      toStage: 'enquiry',
      actor: null,
      reason: null,
      occurredAt: '2026-04-02T08:15:00.000Z',
    },
    {
      fromStage: 'enquiry',
      toStage: 'applied',
      actor: 'Lakshmi Raghavan',
      reason: null,
      occurredAt: '2026-04-09T05:30:00.000Z',
    },
  ],
  allowedNext: MOVES,
  ...over,
});

const noop = () => undefined;
const panel = (state, over) =>
  renderToStaticMarkup(
    h(MovePanel, { detail: detail(over), state, setState: noop, onSend: noop, t }),
  );

// ------------------------------------------------------------- the strip

test('the strip is the server’s stages, in the server’s order, with its words', () => {
  /*
   * Nothing in the screen lists the stages. A school that adds one gets it
   * here without a deploy, and this asserts the order comes from ordinal
   * rather than from the array happening to arrive sorted.
   */
  const html = strip(null, {
    stages: [
      { stage: 'offered', label: 'Offered', count: 12, ordinal: 50 },
      { stage: 'enquiry', label: 'Enquiry', count: 31, ordinal: 10 },
      { stage: 'applied', label: 'Applied', count: 24, ordinal: 20 },
    ],
  });
  const order = [...html.matchAll(/data-part="stage-label"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(order, ['Every stage', 'Enquiry', 'Applied', 'Offered']);
});

test('an empty stage is still a stage', () => {
  // "Nobody is at assessment" is a fact about the funnel. A chip that
  // vanishes when it empties makes the pipeline change shape week to week.
  const html = strip();
  assert.match(html, /Waitlisted/);
  assert.match(html, /data-part="stage-count"[^>]*>0</);
});

test('the chosen stage is said in a property, not only in a colour', () => {
  const html = strip('applied');
  assert.match(html, /aria-pressed="true"[^]*?Applied/);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
});

test('the marker travels rather than each chip growing a border', () => {
  // The console's vocabulary wherever one choice of several moves.
  assert.match(strip('applied'), /data-part="stage-marker"/);
  assert.equal((strip('applied').match(/data-part="stage-marker"/g) ?? []).length, 1);
});

test('every stage is a chip too, and it carries the whole funnel', () => {
  assert.match(strip(), /Every stage/);
  assert.match(strip(), /data-part="stage-count"[^>]*>87</);
});

// -------------------------------------------------------------- the moves

test('the buttons are the moves the database allows, and nothing else', () => {
  /*
   * The point of the screen. allowedNext is read from the transition table
   * the trigger reads, so there is no list here of which stage follows
   * which - and therefore no button that always errors.
   */
  const html = panel({ kind: 'idle' });
  assert.match(html, /Assessment/);
  assert.match(html, /Waitlisted/);
  assert.match(html, /Rejected/);
  // 'offered' is not reachable from 'applied' in this fixture's allowedNext.
  assert.ok(!html.includes('>Offered<'));
});

test('one button is primary, and it is the natural next step', () => {
  // Three filled buttons side by side would weigh rejecting a child the
  // same as advancing them, which is not a thing a screen is neutral about.
  const html = panel({ kind: 'idle' });
  // `bg-primary` is the design system's one filled button, and the
  // destructive variant is deliberately not a filled red - the word does the
  // warning and the colour only tints.
  assert.equal((html.match(/\bbg-primary\b/g) ?? []).length, 1);
  assert.match(html, /bg-primary[^]*?Assessment/);
  assert.match(html, /border-destructive[^]*?Rejected/);
});

test('a terminal stage says so rather than drawing an empty row of buttons', () => {
  const html = panel({ kind: 'idle' }, { stage: 'enrolled', allowedNext: [] });
  assert.match(html, /Nothing moves out of enrolled/);
  assert.ok(!html.includes('<button'));
});

test('a move that needs a reason will not confirm without one', () => {
  /*
   * needsReason comes from admission_transition, so this is the database's
   * rule rather than a copy of it - S2-API-06 put it on the wire for
   * exactly this. Without it the screen would either hardcode the pair of
   * stages or find out from a 422 after the press.
   */
  const html = panel({ kind: 'asking', move: MOVES[2], reason: '' });
  assert.match(html, /Why — required to move to Rejected/);
  assert.match(html, /disabled=""/);
});

test('and a move that does not need one confirms straight away', () => {
  const html = panel({ kind: 'asking', move: MOVES[0], reason: '' });
  assert.match(html, /Why — optional for Assessment/);
  assert.ok(!html.includes('disabled=""'));
});

test('whitespace is not a reason', () => {
  assert.match(panel({ kind: 'asking', move: MOVES[1], reason: '   ' }), /disabled=""/);
});

test('the confirm says the same word as the button that opened it', () => {
  // "Confirm rejected" was what bending the server's label into grammar
  // produced. The label may be anything a school writes, so it is set.
  assert.match(panel({ kind: 'asking', move: MOVES[2], reason: 'No place.' }), /Confirm: Rejected/);
});

test('while it is in flight the panel offers no second press', () => {
  const html = panel({ kind: 'sending', move: MOVES[0] });
  assert.match(html, /Moving to Assessment…/);
  assert.ok(!html.includes('<button'));
  assert.match(html, /role="status"/);
});

// --------------------------------------------- somebody else got there first

test('a 409 puts the form away and offers the moves that are left', () => {
  /*
   * A 409 means the pipeline moved under them. Keeping the confirm up
   * offers a press guaranteed to fail again, which is how a screen teaches
   * somebody it is broken. The detail is re-read, so the buttons under the
   * message are the ones that actually exist now.
   */
  const html = panel({ kind: 'refused', move: MOVES[0], reason: '', status: 409 });
  assert.match(html, /Somebody else moved this application/);
  assert.ok(!html.includes('<textarea'), 'the reason form survived a 409');
  assert.match(html, /Assessment/);
});

test('a 422 keeps the form, because that one is the reader’s to fix', () => {
  const html = panel({ kind: 'refused', move: MOVES[2], reason: '', status: 422 });
  assert.match(html, /That move needs a reason/);
  assert.match(html, /<textarea/);
});

test('three refusals, three sentences', () => {
  // Only one of the three is the reader's to fix, and sending all of them
  // to the same grey box would send every reader to the wrong person.
  assert.match(refusalWords(409, MOVES[0], t), /Somebody else moved/);
  assert.match(refusalWords(422, MOVES[0], t), /needs a reason/);
  assert.match(refusalWords(403, MOVES[0], t), /not move anybody along/);
  assert.match(refusalWords(500, MOVES[0], t), /did not reach the server/);
});

test('when the server says why, the screen does not guess', () => {
  /*
   * 422 used to mean exactly one thing to this screen: "you have to say
   * why". It does not. Enrolment is also refused with 422, because an
   * application can only be enrolled alongside the student record it
   * creates - and somebody who had written a reason was then told to
   * write a reason, by a screen arguing with what they had just typed.
   */
  const said = 'An application can only be enrolled together with the student record it creates.';
  assert.equal(refusalWords(422, MOVES[0], t, said), said);
  // With nothing said, the old sentences stand.
  assert.match(refusalWords(422, MOVES[0], t, ''), /needs a reason/);
});

// ----------------------------------------------------------- the timeline

test('the history is the database’s, with the reason on the move that carried it', () => {
  // A rejection whose reason lives somewhere else is a rejection nobody can
  // explain to a parent on the telephone.
  const html = renderToStaticMarkup(
    h(Timeline, {
      detail: detail({
        timeline: [
          {
            fromStage: 'applied',
            toStage: 'rejected',
            actor: 'Lakshmi Raghavan',
            reason: 'No place in this year group.',
            occurredAt: '2026-04-20T05:30:00.000Z',
          },
        ],
      }),
      t,
    }),
  );
  assert.match(html, /applied → rejected/);
  assert.match(html, /Lakshmi Raghavan/);
  assert.match(html, /No place in this year group/);
});

test('the first entry is an arrival, not a move from nowhere', () => {
  const html = renderToStaticMarkup(h(Timeline, { detail: detail(), t }));
  assert.match(html, /Entered as enquiry/);
  assert.ok(!html.includes('null →'));
});

test('the day is what anybody asks about; the minute is not', () => {
  assert.equal(onDay('2026-04-09T05:30:00.000Z'), '2026-04-09');
});

// -------------------------------------------------------------- the states

const list = (over = {}) =>
  listStatus({
    t,
    listed: null,
    failure: null,
    filtered: false,
    roles: ['registrar'],
    onRetry: () => undefined,
    onClear: () => undefined,
    ...over,
  });

const page = (items) => ({ items, page: 1, pageSize: 10, total: items.length });

test('nobody has applied and nobody matches are two different sentences', () => {
  // One sends the reader to their website, the other to the filter they
  // just set, and a single grey box would send both to neither.
  assert.match(list({ listed: page([]) }).what, /Nobody has applied yet/);
  assert.match(list({ listed: page([]), filtered: true }).what, /Nobody matches that/);
});

test('a refusal is not a failure', () => {
  const s = list({ failure: 403 });
  assert.equal(s.kind, 'noPermission');
  assert.deepEqual(s.roles, ['registrar']);
});

test('a failure says nothing was written', () => {
  const s = list({ failure: 500 });
  assert.equal(s.kind, 'error');
  assert.equal(s.wrote, 'nothing');
});

test('only the three terminal stages are remarkable', () => {
  // enrolled is a win, rejected is the school's decision, withdrawn is the
  // family's. Everything between is somebody's ordinary Tuesday.
  assert.equal(stageTone('enrolled'), 'paid');
  assert.equal(stageTone('rejected'), 'highRisk');
  assert.equal(stageTone('withdrawn'), 'skipped');
  assert.equal(stageTone('assessment'), 'pending');
});

// -------------------------------------------------------------- the source

test('the strip is never narrowed by the filter under it', async () => {
  /*
   * The counts and the list are separate calls on purpose. A funnel that
   * redrew itself to describe whatever was on screen would stop being a
   * funnel - every stage but the chosen one would read zero.
   */
  const asked = [];
  const client = {
    GET: (path, options) => {
      asked.push({ path, query: options.params.query });
      return Promise.resolve({ data: {}, response: { ok: true, status: 200 } });
    },
  };
  const source = apiAdmissionsSource(client);

  await source.pipeline({ branchId: 'branch-main' });
  await source.list({ branchId: 'branch-main', stage: 'offered', q: 'Aarav', page: 2 });

  assert.deepEqual(asked[0].query, { branchId: 'branch-main' });
  assert.equal(asked[0].query.stage, undefined, 'the stage filter reached the counts');
  assert.equal(asked[1].query.stage, 'offered');
  assert.equal(asked[1].query.q, 'Aarav');
  assert.equal(asked[1].query.page, 2);
});

test('a move sends the stage, and the reason only when there is one', async () => {
  const sent = [];
  const client = {
    POST: (path, options) => {
      sent.push({ path, params: options.params, body: options.body });
      return Promise.resolve({ data: detail(), response: { ok: true, status: 201 } });
    },
  };
  const source = apiAdmissionsSource(client);

  await source.advance('a1', 'assessment');
  await source.advance('a1', 'rejected', 'No place in this year group.');

  assert.equal(sent[0].path, '/v1/admissions/{id}/stage');
  assert.equal(sent[0].params.path.id, 'a1');
  // Not `reason: undefined`, which serialises to a key the server strips.
  assert.deepEqual(sent[0].body, { stage: 'assessment' });
  assert.deepEqual(sent[1].body, { stage: 'rejected', reason: 'No place in this year group.' });
});

test('the status is carried through, because three of them mean different things', async () => {
  const client = {
    POST: () => Promise.resolve({ data: undefined, response: { ok: false, status: 409 } }),
  };
  await assert.rejects(apiAdmissionsSource(client).advance('a1', 'offered'), (error) => {
    assert.ok(error instanceof AdmissionsError);
    assert.equal(error.status, 409);
    return true;
  });
});

// ----------------------------------------------------------------- the rail

test('admissions reads the same module the roster does', () => {
  /*
   * Not a module of its own. An application becomes a student, and a
   * school that let somebody run admissions without seeing the roll would
   * have a registrar who cannot check whether a sibling is already
   * enrolled. The API agrees: every admissions route is gated on
   * student_records.
   */
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/admissions');
  assert.ok(item, 'admissions is not in the rail');
  assert.equal(item.module, 'student_records');
  assert.equal(item.icon, 'admissions');
  // An application sitting at "offered" is waiting on a human, which is
  // what the badge rule means.
  assert.equal(item.canAwait, true);
});

test('Hindi has every key English has', () => {
  const hi = stringsFor('hi');
  assert.notEqual(hi.admissions.title, t.admissions.title);
  assert.match(hi.admissions.confirmMove('अस्वीकृत'), /अस्वीकृत/);
  assert.match(hi.admissions.inFunnel(1), /1/);
});

test('an enrolment refused for reach says so, rather than repeating the guard', () => {
  /*
   * S2-API-16: enrolling into a section, or at a campus, outside the role's
   * reach is the guard's 403 - one sentence for both, so the screen names
   * what is left to do instead of echoing it. Everything else keeps the
   * server's own words, which a registrar can act on.
   */
  const refused = enrolRefusalWords(403, 'Not permitted to place a student there.', t);
  assert.equal(refused, t.admissions.enrolNotAllowed);
  assert.match(refused, /outside what it covers/);
  assert.notEqual(refused, t.admissions.enrolFailed);

  const taken = 'Admission number ADM-1 is already in use at this school.';
  assert.equal(enrolRefusalWords(409, taken, t), taken);
  assert.equal(enrolRefusalWords(500, '', t), t.admissions.enrolFailed);
  assert.equal(enrolRefusalWords(0, '', t), t.admissions.enrolFailed);

  const hi = stringsFor('hi');
  assert.ok(hi.admissions.enrolNotAllowed);
  assert.notEqual(hi.admissions.enrolNotAllowed, t.admissions.enrolNotAllowed);
});

// ------------------------------------------------- where the child can sit

/*
 * S2-WEB-16. The enrol form used to list every section in the school, and the
 * server refuses the ones outside the caller's reach - so it offered choices
 * that could only fail. It now asks for the application's campus, narrowed to
 * the sections the caller may place into, and says so when there are none.
 */
const { PlaceField } = await import('../dist-test/admissions/EnrolForm.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');

const place = (places, locale = 'en') =>
  renderToStaticMarkup(
    h(
      LanguageProvider,
      { locale, setLocale: noop },
      h(PlaceField, { places, seekingClass: 'Grade 1', value: '', onChange: noop }),
    ),
  );

test('the form asks for the sections at the application’s campus the caller may place into', async () => {
  const asked = [];
  const client = {
    GET: (path, options) => {
      asked.push({ path, query: options.params.query });
      return Promise.resolve({
        data: {
          classes: [
            {
              id: 'k1',
              name: 'Grade 1',
              active: true,
              sections: [
                { id: 's-b', name: 'B', active: true },
                { id: 's-old', name: 'Z', active: false },
              ],
            },
            { id: 'k-old', name: 'Grade 0', active: false, sections: [{ id: 's-x', name: 'A', active: true }] },
          ],
        },
        response: { ok: true, status: 200 },
      });
    },
  };

  const sections = await apiAdmissionsSource(client).placeableSections('branch-main');
  assert.equal(asked[0].path, '/v1/academic');
  // The server narrows, by the rule the enrolment is refused by; the console
  // only names what it was given.
  assert.deepEqual(asked[0].query, { branchId: 'branch-main', placeable: true });
  // Retired rooms are not offered either.
  assert.deepEqual(sections, [{ id: 's-b', label: 'Grade 1 B' }]);
});

test('with sections to offer, the form offers them', () => {
  const html = place({ kind: 'ready', sections: [{ id: 's-b', label: 'Grade 1 B' }] });
  assert.match(html, new RegExp(t.admissions.placeIn));
  assert.match(html, /They applied for Grade 1/);
  // The picker itself; its options open in a portal, so which sections it
  // holds is asserted on the source above, which is where they are narrowed.
  assert.match(html, /role="combobox"/);
  assert.doesNotMatch(html, /data-place="none"/);
});

test('with none, the form says so rather than offering an empty picker', () => {
  const html = place({ kind: 'ready', sections: [] });
  assert.match(html, /data-place="none"/);
  assert.ok(html.includes(t.admissions.placeNone));
  assert.doesNotMatch(html, /role="combobox"/, 'a picker was drawn anyway');

  // And in Hindi, in Hindi.
  const hi = stringsFor('hi');
  assert.notEqual(hi.admissions.placeNone, t.admissions.placeNone);
  assert.ok(place({ kind: 'ready', sections: [] }, 'hi').includes(hi.admissions.placeNone));
});

test('while it asks, and if asking fails, the form says that instead', () => {
  assert.ok(place({ kind: 'loading' }).includes(t.admissions.placeLoading));
  assert.ok(place({ kind: 'failed' }).includes(t.admissions.placeFailed));
});

// ------------------------------------------- the next admission number (S4-WEB-153)

const { AdmissionNoField, enrolBody } = await import('../dist-test/admissions/EnrolForm.js');

const numberField = (suggested, value) =>
  renderToStaticMarkup(
    h(LanguageProvider, { locale: 'en', setLocale: noop }, h(AdmissionNoField, { suggested, value, onChange: noop })),
  );

test('the source asks the school for its next number', async () => {
  const asked = [];
  const client = {
    GET: (path) => {
      asked.push(path);
      return Promise.resolve({ data: { admissionNo: 'KRS/0103' }, response: { ok: true, status: 200 } });
    },
  };
  assert.equal(await apiAdmissionsSource(client).nextAdmissionNo(), 'KRS/0103');
  assert.deepEqual(asked, ['/v1/admissions/next-admission-number']);

  const refused = { GET: () => Promise.resolve({ data: undefined, response: { ok: false, status: 403 } }) };
  await assert.rejects(apiAdmissionsSource(refused).nextAdmissionNo(), (e) => e instanceof AdmissionsError && e.status === 403);
});

test('the number field opens on the suggestion and says it is the next in the series', () => {
  const html = numberField({ kind: 'ready', admissionNo: 'KRS/0103' }, 'KRS/0103');
  assert.match(html, /value="KRS\/0103"/);
  assert.match(html, new RegExp(t.admissions.admissionNoSuggested.slice(0, 30)));
  // Never required: an empty field is "the next one", not a mistake.
  assert.doesNotMatch(html, /required/);
});

test('a changed number gets the plain hint, and an empty one says it will be given', () => {
  assert.match(numberField({ kind: 'ready', admissionNo: 'KRS/0103' }, 'OLD-7'), new RegExp(t.admissions.admissionNoHint.slice(0, 30)));
  assert.match(numberField({ kind: 'failed' }, ''), new RegExp(`placeholder="${t.admissions.admissionNoAuto}"`));
  assert.match(numberField({ kind: 'loading' }, ''), new RegExp(`placeholder="${t.admissions.admissionNoLoading}"`));
});

test('left as suggested, or cleared, the number is the server’s to give', () => {
  const ready = { kind: 'ready', admissionNo: 'KRS/0103' };
  // So a registrar beaten to 0103 by a colleague gets 0104, not a refusal.
  assert.deepEqual(enrolBody('KRS/0103', ready, 's-a'), { sectionId: 's-a' });
  assert.deepEqual(enrolBody(' KRS/0103 ', ready, ''), {});
  assert.deepEqual(enrolBody('', ready, ''), {});
  assert.deepEqual(enrolBody('   ', { kind: 'failed' }, 's-a'), { sectionId: 's-a' });
  // Typed is typed.
  assert.deepEqual(enrolBody(' OLD-7 ', ready, 's-a'), { admissionNo: 'OLD-7', sectionId: 's-a' });
  assert.deepEqual(enrolBody('KRS/0103', { kind: 'loading' }, ''), { admissionNo: 'KRS/0103' });
});

test('every language says the new words', () => {
  for (const locale of ['hi', 'ta']) {
    const other = stringsFor(locale).admissions;
    for (const key of ['admissionNoSuggested', 'admissionNoAuto', 'admissionNoLoading']) {
      assert.ok(other[key], `${locale} ${key}`);
      assert.notEqual(other[key], t.admissions[key], `${locale} ${key}`);
    }
  }
});

test('S4-WEB-153: the applicant opens in a dialog, never as a panel drawn below the page', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/admissions/AdmissionsScreen.tsx', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const detail = src.slice(src.indexOf('function Detail('), src.indexOf('export function MovePanel('));
  assert.match(detail, /<FormDialog[\s\S]*?name="applicant"/, 'the detail is a FormDialog');
  assert.ok(!/<aside\b/.test(detail), 'no aside left on the page');
  assert.ok(!/sticky/.test(src), 'no sticky column waiting below the list');
  assert.match(detail, /if \(!id\) return null;/, 'nobody chosen, no dialog');
});

test('S4-WEB-156: View all shows only while the list is narrowed, and clears the stage and the search', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/admissions/AdmissionsScreen.tsx', import.meta.url), 'utf8').replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '');
  const at = src.indexOf('data-action="view-all"');
  assert.ok(at > 0, 'the button is there');
  const around = src.slice(src.lastIndexOf('?', at) - 40, src.indexOf('</Button>', at));
  assert.match(around, /stage !== null \|\| text !== ''/, 'drawn only when a stage or a search narrows the list');
  for (const reset of ['setStage(null)', "setText('')", "setQ('')", 'setPage(1)']) {
    assert.ok(around.includes(reset), `View all calls ${reset}`);
  }
});
