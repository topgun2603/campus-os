import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, h, mount as mountIn, settle, type, window } from './platform-harness.mjs';

/**
 * Careers in the console (S4-WEB-50): postings as a table with search, status
 * and a day range; the posting form's checks; the pipeline board and how the
 * API's eight statuses sit in its six columns; read-only holders seeing no
 * actions; and the API's own words when it says 409.
 */
const { CareersScreen } = await import('../dist-test/careers/CareersScreen.js');
const careers = await import('../dist-test/careers/careers.source.js');
const format = await import('../dist-test/careers/careers.format.js');
const { CareersError, validateDraft, blankDraft, bodyFrom, visiblePostings, groupApplicants, columnOf, moveTargets, isFinal, needsNewDate, isTakenDown } = careers;
const { stringsFor, LOCALES } = await import('../dist-test/i18n/strings.js');
const { reachableNav, NAV } = await import('../dist-test/shell/nav.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');

const en = stringsFor('en').careers;
const $ = (m, css) => m.container.querySelector(css);
const $$ = (m, css) => [...m.container.querySelectorAll(css)];
const body$ = (css) => window.document.body.querySelector(css);

const posting = (id, over = {}) => ({
  id, slug: id, title: `Job ${id}`, role: 'tgt', family: 'teaching', subject: 'Maths', level: null,
  school: { slug: 'greenwood', name: 'Greenwood', city: 'Chennai', state: 'TN', board: 'cbse', crest: { initials: 'G', palette: 0 } },
  type: 'full_time', salary: { minMonthly: 30000, maxMonthly: 45000 }, experience: { minYears: 1, maxYears: null },
  openings: 2, postedAt: '2026-10-20T06:00:00.000Z', closesAt: null, perks: [], urgent: false, summary: '', about: [],
  responsibilities: [], requirements: [], benefits: [], hours: '', startDate: '', questions: [],
  branchId: 'branch-main', status: 'published', applicants: 0, ...over,
});
const POSTINGS = [
  posting('p1', { title: 'Maths teacher', subject: 'Maths', postedAt: '2026-10-01T06:00:00.000Z', applicants: 4 }),
  posting('p2', { title: 'Physics PGT', role: 'pgt', subject: 'Physics', status: 'draft', postedAt: '2026-10-20T06:00:00.000Z' }),
  posting('p3', { title: 'Librarian', role: 'librarian', subject: null, status: 'closed', postedAt: '2026-11-03T06:00:00.000Z', applicants: 1 }),
];

const applicant = (id, status, over = {}) => ({
  id, postingId: 'p1', status, submittedAt: '2026-10-05T06:00:00.000Z', interviewAt: null, fullName: `Cand ${id}`,
  email: `${id}@x.in`, phone: '+919800000000', headline: 'Teacher', city: 'Chennai', experienceYears: 3, subjects: ['Maths'],
  boards: ['cbse'], qualifications: ['B.Ed'], about: 'About me', coverNote: 'Please consider', expectedMonthly: 40000,
  noticeDays: 30, answers: { Why: 'Love teaching' }, resumeFileName: `${id}.pdf`, hasPhoto: false,
  timeline: [{ status: 'submitted', at: '2026-10-05T06:00:00.000Z', note: null }],
  // As an application sent before the structured profile: empty lists and nulls.
  education: [], training: [], experience: [], gender: null, dateOfBirth: null, languages: [], skills: [], preferredCities: [],
  willingToRelocate: false, currentMonthly: null, currentSchool: null, currentTitle: null, highestEducation: null, trainingKinds: [],
  ...over,
});
const FULL = {
  gender: 'female', dateOfBirth: '1992-03-15', languages: ['English', 'Hindi'], skills: ['Smartboard'], preferredCities: ['Pune', 'Mumbai'],
  willingToRelocate: true, currentMonthly: 52000, currentSchool: 'Pune Public School', currentTitle: 'PGT Physics',
  highestEducation: 'master', trainingKinds: ['bed', 'ctet_2'],
  education: [
    { level: 'master', degree: 'M.Sc.', specialisation: 'Physics', institution: 'Fergusson', university: 'SPPU', year: 2016, pursuing: false, score: '72%', mode: 'regular' },
    { level: 'bachelor', degree: 'B.Sc.', specialisation: 'Physics', institution: 'Fergusson', university: 'SPPU', year: null, pursuing: true, score: '', mode: null },
  ],
  training: [
    { kind: 'bed', name: '', institution: 'IASE', year: 2018, pursuing: false, score: '', validUntil: null },
    { kind: 'ctet_2', name: '', institution: '', year: 2019, pursuing: false, score: '', validUntil: '2026-12' },
  ],
  experience: [
    { school: 'Old School', city: 'Nashik', title: 'TGT Physics', role: 'tgt', type: 'full_time', boards: ['cbse'], subjects: ['Physics'], classes: '9-10', from: '2016-06', to: '2020-05', current: false },
    { school: 'Pune Public School', city: 'Pune', title: 'PGT Physics', role: 'pgt', type: 'full_time', boards: ['cbse', 'icse'], subjects: ['Physics'], classes: '11-12', from: '2020-06', to: null, current: true },
  ],
};
const APPLICANTS = [
  applicant('a1', 'submitted'),
  applicant('a2', 'viewed'),
  applicant('a3', 'shortlisted'),
  applicant('a4', 'interview', { interviewAt: '2026-11-20T05:00:00.000Z' }),
  applicant('a5', 'offered'),
  applicant('a6', 'hired'),
  applicant('a7', 'not_selected'),
  applicant('a8', 'withdrawn', { resumeFileName: null }),
];

// What the API now answers: the list, how many applied, how many match, and the facets for the filter bar.
const page = (items, over = {}) => ({
  items, total: items.length, matching: items.length,
  facets: { status: [], training: [{ value: 'bed', count: 2 }, { value: 'ctet_2', count: 1 }], education: [{ value: 'master', count: 1 }], employed: 1, inBand: 2, relocate: 1 },
  ...over,
});

const source = (over = {}) => {
  const calls = { saves: [], publishes: [], closes: [], moves: [], resumes: [], opened: [], asked: [], bulk: [], exports: [] };
  return {
    calls,
    postings: over.postings ?? (async () => POSTINGS),
    save: over.save ?? (async (id, b) => (calls.saves.push({ id, b }), posting(id ?? 'new', { title: b.title }))),
    publish: over.publish ?? (async (id) => (calls.publishes.push(id), posting(id, { status: 'published', title: 'Physics PGT' }))),
    close: over.close ?? (async (id) => (calls.closes.push(id), posting(id, { status: 'closed', title: 'Maths teacher' }))),
    applicants: over.applicants ?? (async (postingId, filter) => (calls.asked.push(filter), page(APPLICANTS))),
    applicant: over.applicant ?? (async (id) => (calls.opened.push(id), APPLICANTS.find((a) => a.id === id))),
    move: over.move ?? (async (id, b) => (calls.moves.push({ id, b }), { ...APPLICANTS.find((a) => a.id === id), status: b.status })),
    moveMany: over.moveMany ?? (async (postingId, b) => (calls.bulk.push({ postingId, b }), { moved: APPLICANTS.filter((a) => b.ids.includes(a.id)).map((a) => ({ ...a, status: b.status })), skipped: [] })),
    exportCsv: over.exportCsv ?? (async (postingId, filter) => (calls.exports.push({ postingId, filter }), { blob: new Blob(['name']), fileName: 'applicants.csv' })),
    resume: over.resume ?? (async (id, fileName) => (calls.resumes.push(id), { blob: new Blob(['%PDF']), fileName })),
  };
};

const mount = (s, level) =>
  mountIn(
    level
      ? h(ModulesProvider, { value: { modules: [{ key: 'careers', level }], signOut() {} } }, h(CareersScreen, { source: s }))
      : h(CareersScreen, { source: s }),
  );
const board = async (m, id) => {
  await click($(m, `[data-posting="${id}"] [data-action="applicants"]`));
  await settle();
};

test('the board: eight API statuses in six columns, withdrawn apart and never dropped', () => {
  assert.deepEqual(
    Object.fromEntries(['submitted', 'viewed', 'shortlisted', 'interview', 'offered', 'hired', 'not_selected', 'withdrawn'].map((s) => [s, columnOf(s)])),
    { submitted: 'applied', viewed: 'applied', shortlisted: 'shortlisted', interview: 'interview', offered: 'offer', hired: 'hired', not_selected: 'rejected', withdrawn: 'withdrawn' },
  );
  const lanes = groupApplicants(APPLICANTS);
  assert.deepEqual(Object.fromEntries(Object.entries(lanes).map(([k, v]) => [k, v.length])), {
    applied: 2, shortlisted: 1, interview: 1, offer: 1, hired: 1, rejected: 1, withdrawn: 1,
  });
  assert.equal(Object.values(lanes).flat().length, APPLICANTS.length, 'nobody is dropped');
  assert.deepEqual(moveTargets('hired'), []);
  assert.deepEqual(moveTargets('withdrawn'), []);
  assert.ok(!moveTargets('submitted').includes('submitted'), 'an application never moves back to applied');
  assert.ok(!moveTargets('interview').includes('interview'));
  assert.ok(isFinal('hired') && isFinal('withdrawn') && !isFinal('not_selected'));
});

test('the data state: stat cards, a table of postings, the status of each', async () => {
  const m = await mount(source());
  assert.equal($$(m, '[data-part="stat-card"]').length, 4);
  assert.equal($$(m, '[data-posting]').length, 3);
  assert.match($(m, '[data-posting="p2"]').textContent, /Draft/);
  assert.match($(m, '[data-posting="p3"]').textContent, /Closed/);
  assert.ok($(m, '[data-part="day-range"]'), 'a From and a To');
  assert.equal($$(m, '[data-part="day-range"] button').length >= 2, true);
  await m.unmount();
});

test('search and the status filter narrow the table', async () => {
  const m = await mount(source());
  await type($(m, '[data-part="search"]'), 'physics');
  assert.deepEqual($$(m, '[data-posting]').map((r) => r.dataset.posting), ['p2']);
  await type($(m, '[data-part="search"]'), 'zzz');
  assert.ok($(m, '[data-part="no-match"]'));
  await type($(m, '[data-part="search"]'), '');
  await click($(m, '[data-filter="closed"]'));
  assert.deepEqual($$(m, '[data-posting]').map((r) => r.dataset.posting), ['p3']);
  await click($(m, '[data-filter="published"]'));
  assert.deepEqual($$(m, '[data-posting]').map((r) => r.dataset.posting), ['p1']);
  await click($(m, '[data-filter="all"]'));
  assert.equal($$(m, '[data-posting]').length, 3);
  await m.unmount();
});

test('the date range is inclusive, either end open, by the day posted in India', () => {
  const ids = (f) => visiblePostings(POSTINGS, { search: '', status: 'all', from: '', to: '', ...f }).map((p) => p.id);
  assert.deepEqual(ids({}), ['p1', 'p2', 'p3']);
  assert.deepEqual(ids({ from: '2026-10-20' }), ['p2', 'p3']);
  assert.deepEqual(ids({ to: '2026-10-20' }), ['p1', 'p2']);
  assert.deepEqual(ids({ from: '2026-10-02', to: '2026-11-02' }), ['p2']);
  assert.deepEqual(ids({ from: '2026-10-20', to: '2026-10-20' }), ['p2']);
  assert.deepEqual(ids({ from: '2026-12-01' }), []);
  // 23:00 UTC is already the next morning in India.
  const late = posting('late', { postedAt: '2026-10-09T23:00:00.000Z' });
  assert.deepEqual(visiblePostings([late], { search: '', status: 'all', from: '2026-10-10', to: '2026-10-10' }).map((p) => p.id), ['late']);
});

test('the pipeline: six columns with their cards, withdrawn in a lane of its own, each card as its API status', async () => {
  const m = await mount(source());
  await board(m, 'p1');
  for (const lane of ['applied', 'shortlisted', 'interview', 'offer', 'hired', 'rejected', 'withdrawn']) assert.ok($(m, `[data-lane="${lane}"]`), lane);
  assert.equal($$(m, '[data-lane="applied"] [data-applicant]').length, 2);
  assert.equal($(m, '[data-lane="offer"] [data-applicant]').dataset.status, 'offered');
  assert.equal($(m, '[data-lane="rejected"] [data-applicant]').dataset.status, 'not_selected');
  assert.equal($(m, '[data-lane="withdrawn"] [data-applicant]').dataset.applicant, 'a8');
  assert.match($(m, '[data-lane="withdrawn"]').textContent, /withdrew/);
  await m.unmount();
});

test('a hired or withdrawn card offers no move; the others do', async () => {
  const m = await mount(source());
  await board(m, 'p1');
  assert.equal($(m, '[data-applicant="a6"] [data-action="move"]'), null, 'hired');
  assert.equal($(m, '[data-applicant="a8"] [data-action="move"]'), null, 'withdrawn');
  assert.ok($(m, '[data-applicant="a6"] [data-part="no-move"]'));
  assert.ok($(m, '[data-applicant="a8"] [data-part="no-move"]'));
  for (const id of ['a1', 'a3', 'a4', 'a5', 'a7']) assert.ok($(m, `[data-applicant="${id}"] [data-action="move"]`), id);
  // Even opened, a hired applicant has no move form.
  await click($(m, '[data-applicant="a6"] [data-action="open"]'));
  await settle();
  assert.ok(body$('[data-part="profile"]'));
  assert.equal(body$('[data-part="move-form"]'), null);
  await m.unmount();
});

test('opening an applicant reads them; moving sends the status, the note and an interview time', async () => {
  const s = source();
  const m = await mount(s);
  await board(m, 'p1');
  await click($(m, '[data-applicant="a1"] [data-action="move"]'));
  await settle();
  assert.deepEqual(s.calls.opened, ['a1']);
  assert.match(body$('[data-part="profile"]').textContent, /Please consider/);
  assert.match(body$('[data-part="move-form"]').textContent, /visible to the candidate/);

  // Nothing chosen: refused here, nothing sent.
  await click(body$('[data-action="send-move"]'));
  assert.ok(body$('[data-error="target"]'));
  assert.equal(s.calls.moves.length, 0);

  // An interview needs its time.
  await click(body$('[data-move-to="interview"]'));
  await click(body$('[data-action="send-move"]'));
  assert.ok(body$('[data-error="interviewAt"]'));
  assert.equal(s.calls.moves.length, 0);

  await click(body$('[data-move-to="shortlisted"]'));
  await type(body$('[data-field="note"]'), '  Well done  ');
  await click(body$('[data-action="send-move"]'));
  await settle();
  assert.deepEqual(s.calls.moves, [{ id: 'a1', b: { status: 'shortlisted', note: 'Well done' } }]);
  assert.match($(m, '[data-part="moved"]').textContent, /Cand a1 is now: Shortlisted/);
  assert.equal($(m, '[data-applicant="a1"]').closest('[data-lane]').dataset.lane, 'shortlisted');
  await m.unmount();
});

test('a 409 on a move shows the API’s own words and moves nothing', async () => {
  const said = 'This application can no longer move.';
  const s = source({ move: async () => { throw new CareersError(409, said); } });
  const m = await mount(s);
  await board(m, 'p1');
  await click($(m, '[data-applicant="a3"] [data-action="move"]'));
  await settle();
  await click(body$('[data-move-to="offered"]'));
  await click(body$('[data-action="send-move"]'));
  await settle();
  assert.ok(body$('[data-part="problem"]').textContent.includes(said));
  assert.equal($(m, '[data-applicant="a3"]').closest('[data-lane]').dataset.lane, 'shortlisted');
  assert.equal($(m, '[data-part="moved"]'), null);
  await m.unmount();
});

test('the form holds the API’s limits on the long fields, line by line', () => {
  const ok = { ...blankDraft('b'), title: 'T', salaryMin: '40000', salaryMax: '50000' };
  assert.deepEqual(validateDraft({ ...ok, responsibilities: 'one\ntwo', hours: 'x'.repeat(120), startDate: 'y'.repeat(120) }), {});
  assert.equal(validateDraft({ ...ok, hours: 'x'.repeat(121) }).hours, 'hours');
  assert.equal(validateDraft({ ...ok, startDate: 'x'.repeat(121) }).startDate, 'startDate');
  for (const field of ['responsibilities', 'requirements', 'benefits']) {
    assert.equal(validateDraft({ ...ok, [field]: 'x'.repeat(301) })[field], 'lines', `${field}: a long line`);
    assert.equal(validateDraft({ ...ok, [field]: Array(21).fill('x').join('\n') })[field], 'lines', `${field}: too many lines`);
  }
});

test('a closed posting past its closing date reopens with a new date picked on the row (S4-API-54)', async () => {
  const past = posting('p9', { status: 'closed', closesAt: '2020-01-01T00:00:00.000Z' });
  const later = posting('p8', { status: 'closed', closesAt: '2999-01-01T00:00:00.000Z' });
  assert.ok(needsNewDate(past) && !needsNewDate(later));
  const published = [];
  const s = source({
    postings: async () => [past, later],
    publish: async (id, closesAt) => (published.push({ id, closesAt }), posting(id, { status: 'published', closesAt })),
  });
  const m = await mount(s);
  const row = '[data-posting="p9"]';
  assert.equal($(m, `${row} [data-action="publish"]`), null, 'a plain publish would be refused');
  assert.equal($(m, `${row} [data-action="edit"]`), null);
  assert.match($(m, `${row} [data-part="needs-new-date"]`).textContent, /Reopen it with a new one/);
  assert.ok($(m, '[data-posting="p8"] [data-action="publish"]'), 'still before its date: it reopens as it is');
  assert.equal($(m, '[data-posting="p8"] [data-part="needs-new-date"]'), null);

  await click($(m, `${row} [data-action="reopen"]`));
  assert.ok($(m, `${row} [data-part="reopen-with-date"]`));
  assert.equal($(m, `${row} [data-action="confirm-reopen"]`).disabled, true, 'no date yet');
  await click($(m, `${row} [data-action="cancel-reopen"]`));
  assert.equal($(m, `${row} [data-part="reopen-with-date"]`), null);

  await click($(m, `${row} [data-action="reopen"]`));
  const day = new Date(Date.now() + 40 * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
  await click(window.document.getElementById('reopen-p9'));
  for (let i = 0; i < 24 && !window.document.querySelector(`[data-day="${day}"] button`); i++) {
    await click([...window.document.querySelectorAll('button')].find((b) => /next/i.test(b.getAttribute('aria-label') ?? '')));
  }
  await click(window.document.querySelector(`[data-day="${day}"] button`));
  await click($(m, `${row} [data-action="confirm-reopen"]`));
  await settle();
  assert.deepEqual(published, [{ id: 'p9', closesAt: `${day}T23:59:59+05:30` }]);
  assert.equal($(m, `${row} [data-part="needs-new-date"]`), null);
  await m.unmount();
});

test('a posting Campus OS took down says so with its reason, and offers no publish, edit or close', async () => {
  const takenDown = { at: '2026-11-02T10:00:00.000Z', reason: 'Asked candidates for a fee.' };
  const down = posting('p7', { status: 'closed', takenDown, closesAt: '2020-01-01T00:00:00.000Z' });
  const live = posting('p6', { status: 'published' });
  assert.ok(isTakenDown(down) && !isTakenDown(live));
  assert.equal(needsNewDate(down), false, 'taken down is its own state, not a passed closing date');
  const m = await mount(source({ postings: async () => [down, live] }), 'W');
  const row = '[data-posting="p7"]';
  assert.match($(m, `${row} [data-part="taken-down"]`).textContent, /Taken down by Realtime Schools/);
  assert.match($(m, `${row} [data-part="taken-down"]`).textContent, /Asked candidates for a fee\./);
  assert.match($(m, `${row} [data-part="status"]`).textContent, /Taken down/);
  assert.equal($(m, `${row} [data-part="needs-new-date"]`), null);
  for (const a of ['edit', 'publish', 'close']) assert.equal($(m, `${row} [data-action="${a}"]`), null, a);
  assert.ok($(m, `${row} [data-action="applicants"]`), 'its applicants can still be read');
  assert.equal($(m, '[data-posting="p6"] [data-part="taken-down"]'), null);
  assert.ok($(m, '[data-posting="p6"] [data-action="close"]'), 'a live one is untouched');
  await board(m, 'p7');
  assert.match($(m, '[data-part="board"] [data-part="taken-down"]').textContent, /Asked candidates for a fee\./);
  assert.equal($(m, '[data-action="edit-posting"]'), null);
  await m.unmount();
});

test('a 409 because Campus OS took the posting down shows the API’s words', async () => {
  const said = 'Campus OS took this posting down. It cannot be changed.';
  const m = await mount(source({ publish: async () => { throw new CareersError(409, said); } }));
  await click($(m, '[data-posting="p2"] [data-action="publish"]'));
  await settle();
  assert.ok($(m, '[data-part="problem"]').textContent.includes(said));
  await m.unmount();
});

test('a 409 on publish (closing date passed) shows its words', async () => {
  const said = 'This posting’s closing date has passed. Change it first.';
  const m = await mount(source({ publish: async () => { throw new CareersError(409, said); } }));
  await click($(m, '[data-posting="p2"] [data-action="publish"]'));
  await settle();
  assert.ok($(m, '[data-part="problem"]').textContent.includes(said));
  assert.match($(m, '[data-posting="p2"]').textContent, /Draft/);
  await m.unmount();
});

test('publish, close and reopen call the API and update the row', async () => {
  const s = source();
  const m = await mount(s);
  await click($(m, '[data-posting="p2"] [data-action="publish"]'));
  await settle();
  assert.deepEqual(s.calls.publishes, ['p2']);
  assert.match($(m, '[data-posting="p2"]').textContent, /Published/);
  await click($(m, '[data-posting="p1"] [data-action="close"]'));
  await settle();
  assert.deepEqual(s.calls.closes, ['p1']);
  assert.match($(m, '[data-posting="p1"]').textContent, /Closed/);
  // A closed posting is reopened, not edited.
  assert.equal($(m, '[data-posting="p3"] [data-action="edit"]'), null);
  assert.match($(m, '[data-posting="p3"] [data-action="publish"]').textContent, /Reopen/);
  await m.unmount();
});

test('the resume comes through the client, never a bare link', async () => {
  const s = source();
  const m = await mount(s);
  await board(m, 'p1');
  await click($(m, '[data-applicant="a3"] [data-action="open"]'));
  await settle();
  assert.equal(body$('[data-part="resume"] a'), null, 'no link to the route');
  await click(body$('[data-action="resume"]'));
  await settle();
  assert.deepEqual(s.calls.resumes, ['a3']);
  await click(body$('[role="dialog"] button.absolute'));
  await click($(m, '[data-applicant="a8"] [data-action="open"]'));
  await settle();
  assert.equal(body$('[data-action="resume"]'), null);
  assert.match(body$('[data-part="resume"]').textContent, /No resume/);
  await m.unmount();
});

test('the form: every rule is checked before anything is sent, and a good one saves a draft', async () => {
  const bad = validateDraft(blankDraft('branch-main'));
  assert.deepEqual(Object.keys(bad).sort(), ['salaryMax', 'salaryMin', 'title']);
  assert.equal(validateDraft({ ...blankDraft('b'), title: 'T', salaryMin: '4999', salaryMax: '9000' }).salaryMin, 'salary');
  assert.equal(validateDraft({ ...blankDraft('b'), title: 'T', salaryMin: '40000', salaryMax: '30000' }).salaryMax, 'salaryOrder');
  assert.equal(validateDraft({ ...blankDraft('b'), title: 'T', salaryMin: '40000', salaryMax: '50000', experienceMin: '5', experienceMax: '2' }).experienceMax, 'experienceOrder');
  assert.equal(validateDraft({ ...blankDraft('b'), title: 'T', salaryMin: '40000', salaryMax: '50000', openings: '0' }).openings, 'openings');
  assert.equal(validateDraft({ ...blankDraft('b'), title: 'T', salaryMin: '40000', salaryMax: '50000', perks: 'a,b,c,d,e,f,g' }).perks, 'perks');
  assert.equal(validateDraft({ ...blankDraft(''), title: 'T', salaryMin: '40000', salaryMax: '50000' }).branchId, 'branch');

  const s = source();
  const m = await mount(s);
  await click($(m, '[data-action="new"]'));
  await click($(m, '[data-action="save"]'));
  assert.ok($(m, '[data-error="title"]'));
  assert.ok($(m, '[data-error="salaryMin"]'));
  assert.ok($(m, '[data-part="fix-these"]'));
  assert.equal(s.calls.saves.length, 0, 'nothing sent');

  await type($(m, '[data-field="title"]'), '  Chemistry teacher ');
  await type($(m, '[data-field="salaryMin"]'), '35000');
  await type($(m, '[data-field="salaryMax"]'), '30000');
  await click($(m, '[data-action="save"]'));
  assert.ok($(m, '[data-error="salaryMax"]'));
  assert.equal(s.calls.saves.length, 0);

  await type($(m, '[data-field="salaryMax"]'), '50000');
  await click($(m, '[data-action="save"]'));
  await settle();
  assert.equal(s.calls.saves.length, 1);
  const { id, b } = s.calls.saves[0];
  assert.equal(id, null);
  assert.equal(b.title, 'Chemistry teacher');
  assert.equal(b.salaryMin, 35000);
  assert.equal(b.salaryMax, 50000);
  assert.equal(b.family, 'teaching');
  assert.equal(b.experienceMax, null);
  assert.equal(b.closesAt, null);
  assert.match($(m, '[data-part="notice"]').textContent, /Chemistry teacher is saved/);
  assert.ok($(m, '[data-posting="new"]'), 'back on the list with the new draft');
  await m.unmount();
});

test('editing keeps the campus fixed and what the form does not edit; a 409 on save shows its words', async () => {
  const said = 'A posting stays at its campus. Close it and post again.';
  const kept = posting('p9', { title: 'Kept', about: ['Who we are'], questions: [{ id: 'q1', label: 'Why?', kind: 'text', required: true }], closesAt: '2026-12-31T18:29:59.000Z' });
  const body = bodyFrom(careers.draftFrom(kept), kept);
  assert.deepEqual(body.about, ['Who we are']);
  assert.equal(body.questions.length, 1);
  assert.equal(body.closesAt, '2026-12-31T23:59:59+05:30', 'the closing day, read in India');
  const s = source({ postings: async () => [kept], save: async () => { throw new CareersError(409, said); } });
  const m = await mount(s);
  await click($(m, '[data-posting="p9"] [data-action="edit"]'));
  assert.equal($(m, '[role="combobox"][aria-label="Campus"]').disabled, true);
  await click($(m, '[data-action="save"]'));
  await settle();
  assert.ok($(m, '[data-part="problem"]').textContent.includes(said));
  await m.unmount();
});

test('read-only (careers R): everything is shown and no action is', async () => {
  const m = await mount(source(), 'R');
  assert.equal($$(m, '[data-posting]').length, 3);
  assert.ok($(m, '[data-part="read-only"]'));
  for (const a of ['new', 'edit', 'publish', 'close']) assert.equal($(m, `[data-action="${a}"]`), null, a);
  assert.ok($(m, '[data-action="applicants"]'), 'the pipeline can be read');
  await board(m, 'p1');
  assert.equal($$(m, '[data-applicant]').length, 8);
  assert.equal($(m, '[data-action="move"]'), null);
  assert.equal($(m, '[data-action="edit-posting"]'), null);
  await click($(m, '[data-applicant="a1"] [data-action="open"]'));
  await settle();
  assert.ok(body$('[data-part="profile"]'));
  assert.equal(body$('[data-part="move-form"]'), null);
  assert.ok(body$('[data-action="resume"]'), 'the resume is still readable');
  await m.unmount();
});

test('the five states', async () => {
  const loading = await mount(source({ postings: () => new Promise(() => {}) }));
  assert.ok($(loading, '[data-skeleton="careers"]'));
  await loading.unmount();

  const empty = await mount(source({ postings: async () => [] }));
  assert.ok(empty.container.textContent.includes(en.empty));
  assert.ok(empty.container.textContent.includes(en.emptyAction));
  await empty.unmount();

  const emptyRead = await mount(source({ postings: async () => [] }), 'R');
  assert.equal(emptyRead.container.textContent.includes(en.emptyAction), false, 'a reader is not offered to post');
  await emptyRead.unmount();

  const denied = await mount(source({ postings: async () => { throw new CareersError(403); } }));
  assert.ok(denied.container.textContent.includes(en.module));
  assert.equal($(denied, '[data-part="stats"]'), null);
  await denied.unmount();

  const broken = await mount(source({ postings: async () => { throw new CareersError(500); } }));
  assert.ok(broken.container.textContent.includes(en.failed));
  await broken.unmount();

  const gone = await mount(source({ postings: async () => { throw new CareersError(0); } }));
  assert.ok(gone.container.textContent.includes(en.offline));
  await gone.unmount();

  // The board has its own five.
  const bl = await mount(source({ applicants: () => new Promise(() => {}) }));
  await click($(bl, '[data-posting="p1"] [data-action="applicants"]'));
  assert.ok($(bl, '[data-skeleton="careers-board"]'));
  await bl.unmount();
  const be = await mount(source({ applicants: async () => page([]) }));
  await board(be, 'p1');
  assert.ok(be.container.textContent.includes(en.board.none));
  await be.unmount();
  const bx = await mount(source({ applicants: async () => { throw new CareersError(500); } }));
  await board(bx, 'p1');
  assert.ok(bx.container.textContent.includes(en.board.loadFailed));
  await bx.unmount();
  const bf = await mount(source({ applicants: async () => { throw new CareersError(403); } }));
  await board(bf, 'p1');
  assert.ok(bf.container.textContent.includes(en.module));
  await bf.unmount();

  // Offline with the page loaded: the page stays, the writes do not.
  const m = await mount(source());
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  await settle();
  assert.ok($(m, '[data-part="offline-note"]'));
  assert.equal($(m, '[data-action="new"]').disabled, true);
  assert.equal($(m, '[data-posting="p2"] [data-action="publish"]').disabled, true);
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  await m.unmount();
});

test('the rail offers Careers to a holder of careers, read-only included', () => {
  const has = (nav) => nav.flatMap((g) => g.items).some((i) => i.to === '/careers');
  assert.equal(has(reachableNav(new Set(['careers']), new Set())), true, 'read only still reads');
  assert.equal(has(reachableNav(new Set(['student_records']))), false);
  assert.equal(NAV.flatMap((g) => g.items).find((i) => i.to === '/careers').module, 'careers');
  for (const group of NAV) assert.ok(group.items.length <= 10, `${group.pillar} holds at most 10`);
});

test('every word exists in both languages', () => {
  const walk = (a, b, at = '') => {
    for (const key of Object.keys(a)) {
      if (typeof a[key] === 'object') walk(a[key], b[key], `${at}${key}.`);
      else assert.equal(typeof b[key], typeof a[key], `${at}${key}`);
    }
  };
  for (const locale of LOCALES) walk(en, stringsFor(locale).careers);
  const hi = stringsFor('hi').careers;
  assert.notEqual(hi.title, en.title);
  assert.match(hi.lead, /[ऀ-ॿ]/);
  assert.match(hi.board.columns.shortlisted, /[ऀ-ॿ]/);
  assert.match(stringsFor('hi').nav.items.Careers, /[ऀ-ॿ]/);
  assert.equal(stringsFor('en').nav.items.Careers, 'Careers');
  assert.match(en.moveForm.note, /visible to the candidate/);
  assert.match(hi.moveForm.note, /उम्मीदवार/);
});

test('an applicant’s photo is fetched only when one came with the application', () => {
  assert.equal(careers.applicantPhotoUrl({ id: 'a1', hasPhoto: false }), undefined);
  assert.equal(careers.applicantPhotoUrl({ id: 'a1', hasPhoto: true }), '/v1/careers/applications/a1/photo');
});

test('the card shows the current post and training chips; the detail shows the whole profile, with no gender or age filter', async () => {
  const s = source({ applicants: async () => page([applicant('a1', 'submitted', FULL), applicant('a2', 'viewed')]), applicant: async (id) => (id === 'a1' ? applicant('a1', 'submitted', FULL) : applicant('a2', 'viewed')) });
  const m = await mount(s);
  await board(m, 'p1');
  const card = $(m, '[data-applicant="a1"]');
  assert.equal(card.querySelector('[data-part="current"]').textContent, 'PGT Physics · Pune Public School');
  assert.deepEqual([...card.querySelectorAll('[data-part="training-chips"] span')].map((x) => x.textContent), ['B.Ed.', 'CTET Paper II']);
  assert.equal($(m, '[data-applicant="a2"] [data-part="current"]'), null);
  assert.equal($(m, '[data-applicant="a2"] [data-part="training-chips"]'), null);
  await click(card.querySelector('[data-action="open"]'));
  await settle();
  const profile = body$('[data-part="profile"]').textContent;
  assert.match(profile, /Female/);
  assert.match(profile, /Age [0-9]+/);
  assert.doesNotMatch(profile, /1992/);
  assert.match(profile, /Current.*PGT Physics · Pune Public School/);
  assert.match(profile, /₹52,000/);
  assert.match(profile, /₹40,000/);
  const jobs = [...window.document.body.querySelectorAll('[data-job]')];
  assert.deepEqual(jobs.map((j) => j.dataset.job), ['current', 'past']);
  assert.match(jobs[0].textContent, /Jun 2020 – Present/);
  assert.match(jobs[1].textContent, /Jun 2016 – May 2020 · 4 yrs/);
  assert.match(body$('[data-part="education"]').textContent, /Pursuing/);
  assert.match(body$('[data-part="training"]').textContent, /Valid until Dec 2026/);
  assert.match(body$('[data-part="languages"]').textContent, /Hindi/);
  assert.match(body$('[data-part="preferences"]').textContent, /Pune, Mumbai/);
  // The structured lists replace the old text.
  assert.doesNotMatch(profile, /Qualifications/);
  await m.unmount();
});

test('an application from before the structured profile still shows its qualifications text', async () => {
  const m = await mount(source());
  await board(m, 'p1');
  await click($(m, '[data-applicant="a1"] [data-action="open"]'));
  await settle();
  const profile = body$('[data-part="profile"]').textContent;
  assert.match(profile, /Qualifications.*B[.]Ed/);
  assert.doesNotMatch(profile, /Age |Female/);
  assert.equal(body$('[data-part="experience"]'), null);
  await m.unmount();
});

test('month ranges, tenure and age', () => {
  const at = Date.parse('2026-11-08T06:00:00Z');
  assert.equal(format.monthText('2024-06', 'en'), 'Jun 2024');
  assert.equal(format.monthRange({ from: '2020-06', to: null, current: true }, 'en', 'Present'), 'Jun 2020 – Present');
  assert.equal(format.monthRange({ from: '2016-06', to: '2020-05', current: false }, 'en', 'Present'), 'Jun 2016 – May 2020');
  assert.deepEqual(format.tenure({ from: '2020-06', to: '2020-06', current: false }), { years: 0, months: 1 });
  assert.deepEqual(format.tenure({ from: '2016-06', to: '2020-05', current: false }), { years: 4, months: 0 });
  assert.deepEqual(format.tenure({ from: '2024-01', to: null, current: true }, at), { years: 2, months: 11 });
  assert.equal(en.person.duration(2, 11), '2 yrs 11 mos');
  assert.equal(en.person.duration(1, 0), '1 yr');
  assert.deepEqual(format.newestFirst([{ from: '2010-01', current: false }, { from: '2015-01', current: true }, { from: '2012-01', current: false }]).map((e) => e.from), ['2015-01', '2012-01', '2010-01']);
  assert.equal(format.ageFrom('1992-03-15', at), 34);
  assert.equal(format.ageFrom('1992-11-08', at), 34);
  assert.equal(format.ageFrom('1992-11-09', at), 33);
  assert.equal(format.ageFrom(null, at), null);
  assert.equal(format.ageFrom('not a date', at), null);
});

// ------------------------------------------- school and perks (S4-API-59)

test('the school-and-perks fields: defaults, a medium is required, and an older posting reads as a day school', () => {
  const blank = blankDraft('b');
  assert.deepEqual([blank.mediums, blank.campusKind, blank.pupils, blank.requiredTraining, blank.perkKeys], [['english'], 'day', 'co_ed', [], []]);
  const ok = { ...blank, title: 'T', salaryMin: '40000', salaryMax: '50000' };
  assert.equal(validateDraft({ ...ok, mediums: [] }).mediums, 'mediums');
  assert.deepEqual(validateDraft(ok), {});
  const older = careers.draftFrom(posting('old'));
  assert.deepEqual([older.mediums, older.campusKind, older.pupils, older.requiredTraining, older.perkKeys], [['english'], 'day', 'co_ed', [], []]);
  const full = careers.draftFrom(posting('new', { mediums: ['hindi', 'english'], campus: 'residential', pupils: 'girls', requiredTraining: ['bed', 'ctet_1'], perkKeys: ['pf', 'housing'] }));
  const b = bodyFrom(full);
  assert.deepEqual([b.mediums, b.campus, b.pupils, b.requiredTraining, b.perkKeys], [['hindi', 'english'], 'residential', 'girls', ['bed', 'ctet_1'], ['pf', 'housing']]);
  assert.deepEqual(careers.schoolNotes(posting('x')), { campus: null, pupils: null, mediums: [] });
});

test('the form: medium, campus kind, pupils, training and perks are chosen and sent', async () => {
  const s = source();
  const m = await mount(s);
  await click($(m, '[data-action="new"]'));
  assert.ok($(m, '[data-part="school-and-perks"]'));
  assert.equal($(m, '[data-field="mediums"] [data-option="english"]').getAttribute('aria-pressed'), 'true');
  await click($(m, '[data-field="mediums"] [data-option="hindi"]'));
  await click($(m, '[data-field="mediums"] [data-option="english"]'));
  await click($(m, '[data-field="requiredTraining"] [data-option="bed"]'));
  await click($(m, '[data-field="perkKeys"] [data-option="housing"]'));
  await click($(m, '[data-field="perkKeys"] [data-option="pf"]'));
  await click($(m, '[data-field="perkKeys"] [data-option="pf"]'));
  await type($(m, '[data-field="title"]'), 'Hindi teacher');
  await type($(m, '[data-field="salaryMin"]'), '30000');
  await type($(m, '[data-field="salaryMax"]'), '40000');
  await click($(m, '[data-action="save"]'));
  await settle();
  const sent = s.calls.saves[0].b;
  assert.deepEqual([sent.mediums, sent.requiredTraining, sent.perkKeys, sent.campus, sent.pupils], [['hindi'], ['bed'], ['housing'], 'day', 'co_ed']);
  await m.unmount();
});

test('a medium cannot be switched off to none: the form says so and sends nothing', async () => {
  const s = source();
  const m = await mount(s);
  await click($(m, '[data-action="new"]'));
  await click($(m, '[data-field="mediums"] [data-option="english"]'));
  await type($(m, '[data-field="title"]'), 'T');
  await type($(m, '[data-field="salaryMin"]'), '30000');
  await type($(m, '[data-field="salaryMax"]'), '40000');
  await click($(m, '[data-action="save"]'));
  assert.ok($(m, '[data-error="mediums"]'));
  assert.equal(s.calls.saves.length, 0);
  await m.unmount();
});

test('the list says what is not the default about a school, and nothing about an ordinary one', async () => {
  const m = await mount(source({ postings: async () => [posting('plain'), posting('boarding', { campus: 'residential', pupils: 'girls', mediums: ['hindi'] })] }));
  assert.equal($(m, '[data-posting="plain"] [data-part="school-line"]'), null);
  assert.equal($(m, '[data-posting="boarding"] [data-part="school-line"]').textContent, 'Residential · Girls’ school · Hindi medium');
  await m.unmount();
});

// ------------------------------------------- filter, fit and bulk moves (S4-API-60)

const filt = await import('../dist-test/careers/careers.filter.js');
const hi = stringsFor('hi').careers;
const fit = (score, met, missed) => ({ score, met, missed });
const sleep = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

test('the filter becomes a query string; training repeats, empty and non-numeric values are left out', () => {
  assert.equal(filt.filterQuery(filt.blankFilter()), '');
  const f = {
    ...filt.blankFilter(), q: ' ctet ', minYears: '2', maxYears: '10', training: ['bed', 'ctet_2'], education: 'master',
    employed: 'false', maxNotice: '30', inBand: true, city: 'Pune', relocate: true, board: 'cbse', subject: 'Physics', sort: 'experience',
  };
  assert.equal(
    filt.filterQuery(f),
    'q=ctet&minYears=2&maxYears=10&training=bed&training=ctet_2&education=master&employed=false&maxNotice=30&inBand=true&city=Pune&relocate=true&board=cbse&subject=Physics&sort=experience',
  );
  assert.equal(filt.filterQuery({ ...filt.blankFilter(), minYears: 'abc', maxNotice: '-4', inBand: false, sort: 'fit' }), '', 'best fit is the default and says nothing');
  assert.equal(filt.filterQuery({ ...filt.blankFilter(), sort: 'newest' }), 'sort=newest');
  assert.equal(filt.activeCount({ ...f, sort: 'fit' }), 13, 'the sort is not a filter');
  assert.equal(filt.activeCount({ ...filt.blankFilter(), sort: 'newest' }), 0);
});

test('there is no gender, age or birth-date filter in the model, the query or the chips', () => {
  const f = filt.blankFilter();
  for (const key of Object.keys(f)) assert.doesNotMatch(key, /gender|age|birth|dob/i, key);
  const everything = { ...f, q: 'x', minYears: '1', maxYears: '2', training: ['bed'], education: 'bachelor', employed: 'true', maxNotice: '1', inBand: true, city: 'c', relocate: true, board: 'cbse', subject: 's', sort: 'newest' };
  for (const [name] of filt.filterParams(everything)) assert.doesNotMatch(name, /gender|age|birth|dob/i, name);
  for (const chip of filt.chipsFor(en, everything)) assert.doesNotMatch(chip.key, /gender|age|birth|dob/i);
  assert.deepEqual(Object.keys(en.pipeline.chip).filter((k) => /gender|age|birth|dob/i.test(k)), []);
});

test('chips say each filter in words and each removes only itself', () => {
  const f = { ...filt.blankFilter(), minYears: '2', training: ['bed', 'ctet_2'], education: 'master', inBand: true };
  const chips = filt.chipsFor(en, f);
  assert.deepEqual(chips.map((c) => c.label), ['2+ years', 'Holds B.Ed.', 'Holds CTET Paper II', 'Master’s or above', 'Pay within band']);
  const less = filt.withoutChip(f, chips[1]);
  assert.deepEqual(less.training, ['ctet_2']);
  assert.equal(less.inBand, true);
  assert.equal(filt.withoutChip(f, chips[0]).minYears, '');
  assert.deepEqual(filt.clearedFilter({ ...f, sort: 'newest' }), { ...filt.blankFilter(), sort: 'newest' });
  assert.equal(filt.chipsFor(hi, f)[1].label, 'बी.एड. प्राप्त');
});

test('fit in words: what is met, what is missing, and the training named when the posting’s list is known', () => {
  const f = fit(62, ['experience', 'subject'], ['training', 'pay']);
  assert.deepEqual(filt.fitWords(en, f), { meets: 'Meets: experience, subject', missing: 'Missing: required training, pay above band' });
  assert.deepEqual(filt.fitWords(en, f, ['ctet_2']), { meets: 'Meets: experience, subject', missing: 'Missing: CTET Paper II, pay above band' });
  assert.equal(filt.fitWords(en, fit(100, ['training', 'experience', 'subject', 'pay', 'city', 'board'], [])).missing, '');
  assert.equal(filt.fitWords(en, fit(0, [], ['city'])).meets, '');
  assert.deepEqual(filt.lackingTraining(['bed', 'ctet_2'], { trainingKinds: ['bed'] }), ['ctet_2']);
  assert.deepEqual(filt.lackingTraining(undefined, { trainingKinds: [] }), []);
  assert.deepEqual([90, 75, 74, 50, 49, 0].map(filt.fitBand), ['good', 'good', 'fair', 'fair', 'low', 'low']);
  assert.match(filt.fitWords(hi, f).missing, /^कमी: /);
});

test('the bulk result says how many moved and each one skipped, with the API’s reason', () => {
  const names = { a1: 'Asha', a2: 'Ravi' };
  const nameOf = (id) => names[id] ?? '?';
  const some = filt.bulkSummary(en, 'shortlisted', { moved: [{ id: 'a3' }, { id: 'a4' }, { id: 'a5' }], skipped: [{ id: 'a1', reason: 'Already shortlisted' }, { id: 'a2', reason: 'Withdrawn' }] }, nameOf);
  assert.equal(some.moved, '3 applicants moved to Shortlisted.');
  assert.deepEqual(some.skipped, ['2 were skipped:', 'Asha: Already shortlisted', 'Ravi: Withdrawn']);
  const one = filt.bulkSummary(en, 'not_selected', { moved: [{ id: 'a3' }], skipped: [{ id: 'a1', reason: 'x' }] }, nameOf);
  assert.equal(one.moved, '1 applicant moved to Rejected.');
  assert.equal(one.skipped[0], '1 was skipped:');
  assert.deepEqual(filt.bulkSummary(en, 'interview', { moved: [{ id: 'a3' }], skipped: [] }, nameOf).skipped, []);
});

const FITTED = [
  applicant('a1', 'submitted', { fit: fit(88, ['experience', 'subject'], []), trainingKinds: ['bed'] }),
  applicant('a2', 'viewed', { fit: fit(41, ['city'], ['training', 'pay']), trainingKinds: ['bed'] }),
  applicant('a3', 'shortlisted'),
  applicant('a6', 'hired'),
];
const fittedSource = (over = {}) =>
  source({ postings: async () => [posting('p1', { requiredTraining: ['bed', 'ctet_2'], applicants: 4 })], applicants: async () => page(FITTED), applicant: async (id) => FITTED.find((a) => a.id === id), ...over });

test('a card shows the fit number with its colour band, and the words for what is missing', async () => {
  const m = await mount(fittedSource());
  await board(m, 'p1');
  const high = $(m, '[data-applicant="a1"] [data-part="fit"]');
  const low = $(m, '[data-applicant="a2"] [data-part="fit"]');
  assert.equal(high.dataset.band, 'good');
  assert.equal(high.querySelector('button').textContent, '88');
  assert.equal(low.dataset.band, 'low');
  assert.equal(low.querySelector('button').getAttribute('aria-label'), 'Fit 41 out of 100. Meets: city. Missing: CTET Paper II, pay above band');
  assert.equal($(m, '[data-applicant="a3"] [data-part="fit"]'), null, 'no fit from an older API shows no badge');
  await click($(m, '[data-applicant="a2"] [data-action="open"]'));
  await settle();
  assert.match(body$('[data-part="fit-detail"]').textContent, /Fit 41 out of 100.*Meets: city.*Missing: CTET Paper II, pay above band/);
  await m.unmount();
});

test('the filter bar asks again after a pause, keeps itself on screen, and clears', async () => {
  const asked = [];
  const s = fittedSource({
    applicants: async (id, filter) => (asked.push(filter), filter.q ? page([], { total: 4, matching: 0 }) : page(FITTED)),
  });
  const m = await mount(s);
  await board(m, 'p1');
  assert.ok($(m, '[data-part="filters"]'));
  assert.match($(m, '[data-part="showing"]').textContent, /Showing 4 of 4/);
  assert.equal(asked.length, 1);
  await type($(m, '[data-filter="q"]'), 'physics');
  assert.equal(asked.length, 1, 'not asked on every key');
  assert.ok($(m, '[data-chip="q"]'), 'the chip is there at once');
  await sleep(400);
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].q, 'physics');
  assert.ok($(m, '[data-part="filters"]'), 'the bar stays while and after the list is asked for');
  assert.match($(m, '[data-part="no-match"]').textContent, /No applicants match these filters/);
  assert.match($(m, '[data-part="showing"]').textContent, /Showing 0 of 4/);
  await click($(m, '[data-action="clear-filters-empty"]'));
  await sleep(400);
  await settle();
  assert.equal(asked.at(-1).q, '');
  assert.equal($(m, '[data-part="no-match"]'), null);
  assert.equal($$(m, '[data-applicant]').length, 4);
  await m.unmount();
});

test('selecting applicants raises the bulk bar; shortlisting sends their ids and shows moved and skipped', async () => {
  const sent = [];
  const s = fittedSource({
    moveMany: async (id, b) => (sent.push({ id, b }), { moved: [{ ...FITTED[0], status: 'shortlisted' }], skipped: [{ id: 'a2', reason: 'Not ready' }] }),
  });
  const m = await mount(s, 'W');
  await board(m, 'p1');
  assert.equal($(m, '[data-part="bulk-bar"]'), null);
  assert.equal($(m, '[data-applicant="a6"] [data-action="select"]'), null, 'a hired applicant does not move, so is not selectable');
  await click($(m, '[data-applicant="a1"] [data-action="select"]'));
  await click($(m, '[data-applicant="a2"] [data-action="select"]'));
  assert.match($(m, '[data-part="bulk-count"]').textContent, /2 selected/);
  await type($(m, '[data-field="bulk-note"]'), 'Well done');
  await click($(m, '[data-action="bulk-shortlisted"]'));
  await settle();
  assert.deepEqual(sent[0], { id: 'p1', b: { ids: ['a1', 'a2'], status: 'shortlisted', note: 'Well done' } });
  assert.match($(m, '[data-part="bulk-moved"]').textContent, /1 applicant moved to Shortlisted/);
  assert.match($(m, '[data-part="bulk-skipped"]').textContent, /Cand a2: Not ready/);
  assert.match($(m, '[data-part="bulk-count"]').textContent, /1 selected/, 'the skipped one stays selected');
  await m.unmount();
});

test('an interview move asks for a date and time first', async () => {
  const sent = [];
  const m = await mount(fittedSource({ moveMany: async (id, b) => (sent.push(b), { moved: [], skipped: [] }) }), 'W');
  await board(m, 'p1');
  await click($(m, '[data-applicant="a3"] [data-action="select"]'));
  await click($(m, '[data-action="bulk-interview"]'));
  await click($(m, '[data-action="bulk-confirm-interview"]'));
  assert.ok($(m, '[data-error="bulk-interviewAt"]'));
  assert.equal(sent.length, 0);
  await m.unmount();
});

test('select-all in a lane picks everyone in it who can move', async () => {
  const m = await mount(fittedSource(), 'W');
  await board(m, 'p1');
  await click($(m, '[data-lane="applied"] [data-action="select-lane"]'));
  assert.match($(m, '[data-part="bulk-count"]').textContent, /2 selected/);
  assert.equal($(m, '[data-lane="hired"] [data-action="select-lane"]'), null);
  await click($(m, '[data-action="clear-selection"]'));
  await sleep(400);
  assert.equal($$(m, '[data-part="bulk-bar"]').length, 0);
  await m.unmount();
});

test('export applies the current filters; a failure is said', async () => {
  const exported = [];
  const m = await mount(fittedSource({ exportCsv: async (id, filter) => (exported.push({ id, filter }), { blob: new Blob(['name']), fileName: 'applicants.csv' }) }), 'W');
  await board(m, 'p1');
  await click($(m, '[data-action="export"]'));
  await settle();
  assert.equal(exported.length, 1);
  assert.equal(exported[0].id, 'p1');
  assert.equal(exported[0].filter.sort, 'fit');
  await m.unmount();
  const bad = await mount(fittedSource({ exportCsv: async () => { throw new CareersError(500); } }), 'W');
  await board(bad, 'p1');
  await click($(bad, '[data-action="export"]'));
  await settle();
  assert.match($(bad, '[data-part="export-problem"]').textContent, /could not be exported/);
  await bad.unmount();
});

test('read-only holders see the filters and fit but no checkbox, bulk bar or export', async () => {
  const m = await mount(fittedSource(), 'R');
  await board(m, 'p1');
  assert.ok($(m, '[data-part="filters"]'));
  assert.ok($(m, '[data-applicant="a1"] [data-part="fit"]'));
  assert.equal($$(m, '[data-action="select"], [data-action="select-lane"]').length, 0);
  assert.equal($(m, '[data-action="export"]'), null);
  assert.equal($(m, '[data-part="bulk-bar"]'), null);
  await m.unmount();
});

test('no applicants at all is the empty state; the filter bar is not drawn over it', async () => {
  const m = await mount(source({ applicants: async () => page([]) }));
  await board(m, 'p1');
  assert.ok(m.container.textContent.includes(en.board.none));
  assert.equal($(m, '[data-part="filters"]'), null);
  await m.unmount();
});
