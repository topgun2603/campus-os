import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The careers data layer (S4-PUB-29): the query a URL makes, the reads against
 * the API and every way they can fail, the input checks, and the formatting a card relies on.
 */
const api = await import('../dist-test/careers-api.js');

const NOW = Date.parse('2026-11-03T06:00:00.000Z');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(new URL(url));
  };
  return { opts: { baseUrl: 'http://api.test', fetch }, calls };
}

// ------------------------------------------------------------------ query

test('a URL becomes a safe query: unknown values dropped, not sent', () => {
  const q = api.parseJobQuery({
    q: '  PGT   Physics ',
    role: 'pgt',
    board: 'ib',
    city: 'Pune',
    subject: '<script>',
    experience: '3-6',
    type: 'freelance',
    minSalary: '40000',
    sort: 'salary',
    cursor: '../../etc',
  });
  assert.equal(q.q, 'PGT Physics');
  assert.equal(q.role, 'pgt');
  assert.equal(q.board, null, 'IB is not a board on the network');
  assert.equal(q.city, 'Pune');
  assert.equal(q.subject, null);
  assert.equal(q.experience, '3-6');
  assert.equal(q.type, null);
  assert.equal(q.minSalary, 40000);
  assert.equal(q.sort, 'salary');
  assert.equal(q.cursor, null);
  assert.equal(api.parseJobQuery({ minSalary: '-5' }).minSalary, null);
  assert.equal(api.parseJobQuery({ minSalary: '99999999' }).minSalary, null);
  assert.equal(api.parseJobQuery({ role: ['tgt', 'pgt'] }).role, 'tgt');
});

test('jobsHref changes one filter and resets the page', () => {
  const q = { ...api.EMPTY_QUERY, role: 'pgt', city: 'Pune', cursor: 'o20' };
  assert.equal(api.jobsHref(q, { board: 'icse' }), '/jobs?role=pgt&board=icse&city=Pune');
  assert.equal(api.jobsHref(q, { role: null, city: null }), '/jobs');
  assert.equal(api.jobsHref(q, { cursor: 'o40' }), '/jobs?role=pgt&city=Pune&cursor=o40');
  assert.equal(api.activeFilterCount({ ...q, minSalary: 30000 }), 3);
  assert.equal(api.isFiltered(api.EMPTY_QUERY), false);
});

// ------------------------------------------------------------- the reads

test('listJobs asks the careers API with the query and a limit', async () => {
  const { opts, calls } = fakeApi(() => json({ items: [], total: 0, facets: {}, nextCursor: null }));
  const r = await api.listJobs({ ...api.EMPTY_QUERY, q: 'maths', board: 'cbse' }, opts, 12);
  assert.equal(r.kind, 'ok');
  const u = new URL(calls[0].url);
  assert.equal(u.pathname, '/v1/careers/jobs');
  assert.equal(u.searchParams.get('q'), 'maths');
  assert.equal(u.searchParams.get('board'), 'cbse');
  assert.equal(u.searchParams.get('limit'), '12');
  assert.equal(calls[0].init.headers.authorization, undefined, 'the board is read signed out');
});

test('every failure is a state, never a throw', async () => {
  const cases = [
    [404, { kind: 'notFound' }],
    [401, { kind: 'noPermission' }],
    [403, { kind: 'noPermission' }],
    [429, { kind: 'error', reason: 'busy' }],
    [400, { kind: 'error', reason: 'invalid' }],
    [500, { kind: 'error', reason: 'server' }],
    [503, { kind: 'error', reason: 'server' }],
  ];
  for (const [status, want] of cases) {
    const { opts } = fakeApi(() => json({ message: 'no' }, status));
    assert.deepEqual(await api.getJob('pgt-physics-lucknow-1', opts), want, `status ${status}`);
  }
  const down = { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } };
  assert.deepEqual(await api.listJobs(api.EMPTY_QUERY, down), { kind: 'error', reason: 'unreachable' });
  const html = { baseUrl: 'http://api.test', fetch: async () => new Response('<html>bad gateway</html>', { status: 200 }) };
  assert.deepEqual(await api.getSchool('kaveri-international-bengaluru', html), { kind: 'error', reason: 'server' });
});

test('a slug that could not be one is not found without asking', async () => {
  const { opts, calls } = fakeApi(() => json({}));
  assert.deepEqual(await api.getJob('../../admin', opts), { kind: 'notFound' });
  assert.deepEqual(await api.getSchool('A B', opts), { kind: 'notFound' });
  assert.equal(calls.length, 0);
});

test('the candidate reads carry the bearer and are never cached', async () => {
  const { opts, calls } = fakeApi(() => json({ items: [] }));
  await api.listMyApplications('tok.en.x', opts);
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok.en.x');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(new URL(calls[0].url).pathname, '/v1/careers/me/applications');
});

test('the read shapes pass through as the API sent them, nulls and all', async () => {
  const school = { slug: 'kaveri', name: 'Kaveri', founded: null, students: null, staff: null, classes: '', jobs: [] };
  const { opts, calls } = fakeApi(() => json(school));
  const r = await api.getSchool('kaveri', opts);
  assert.deepEqual(r, { kind: 'ok', data: school });
  assert.equal(new URL(calls[0].url).pathname, '/v1/careers/schools/kaveri');
  const stats = fakeApi(() => json({ openJobs: 3, schools: 1, cities: 1, newThisWeek: 2 }));
  assert.equal((await api.getStats(stats.opts)).kind, 'ok');
  assert.equal(new URL(stats.calls[0].url).pathname, '/v1/careers/stats');
  const list = fakeApi(() => json({ items: [] }));
  await api.listSchools(list.opts);
  assert.equal(new URL(list.calls[0].url).pathname, '/v1/careers/schools');
});

// --------------------------------------------------------------- inputs

const goodApply = { coverNote: 'Hello', expectedMonthly: 60000, noticeDays: 30, answers: { demo: 'Optics', notice: 'Within 30 days' }, idempotencyKey: 'abcdef12-3456' };
const questions = [
  { id: 'demo', label: 'Demo topic', kind: 'text', required: true },
  { id: 'notice', label: 'When', kind: 'choice', options: ['Immediately', 'Within 30 days'], required: true },
];

test('an application is checked against the job’s own questions', () => {
  assert.deepEqual(api.checkApply(goodApply, questions), goodApply);
  assert.deepEqual(api.checkApply({ ...goodApply, answers: { notice: 'Within 30 days' } }, questions), { field: 'answers.demo' });
  assert.deepEqual(api.checkApply({ ...goodApply, answers: { demo: 'x', notice: 'Tomorrow' } }, questions), { field: 'answers.notice' });
  assert.deepEqual(api.checkApply({ ...goodApply, idempotencyKey: 'short' }, questions), { field: 'idempotencyKey' });
  assert.deepEqual(api.checkApply({ ...goodApply, noticeDays: 400 }, questions), { field: 'noticeDays' });
  assert.deepEqual(api.checkApply({ ...goodApply, expectedMonthly: 12.5 }, questions), { field: 'expectedMonthly' });
  assert.deepEqual(api.checkApply({ ...goodApply, coverNote: 'x'.repeat(2001) }, questions), { field: 'coverNote' });
  assert.equal(api.checkApply({ ...goodApply, expectedMonthly: null }, questions).expectedMonthly, null);
  assert.deepEqual(api.checkApply(null, questions), { field: 'coverNote' });
});

const GOOD_PROFILE = {
  fullName: 'Ananya',
  headline: 'PGT',
  city: 'Pune',
  subjects: ['Physics'],
  boards: ['cbse'],
  about: 'About',
  expectedMonthly: null,
  noticeDays: 30,
  education: [{ level: 'bachelor', degree: 'B.Sc.', specialisation: 'Physics', institution: 'FC', university: 'SPPU', year: 2015, pursuing: false, score: '78%', mode: 'regular' }],
  training: [{ kind: 'state_tet', name: 'MAHA TET Paper II', institution: '', year: 2019, pursuing: false, score: '', validUntil: '2030-01' }],
  experience: [
    { school: 'Greenfield', city: 'Pune', title: 'PGT Physics', role: 'pgt', type: 'full_time', boards: ['cbse'], subjects: ['Physics'], classes: '11-12', from: '2020-06', to: null, current: true },
    { school: 'Sunrise', city: 'Pune', title: 'TGT Science', role: null, type: 'full_time', boards: [], subjects: [], classes: '', from: '2016-06', to: '2020-05', current: false },
  ],
  gender: null,
  dateOfBirth: null,
  languages: ['English'],
  skills: [],
  preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Pune'], willingToRelocate: false },
  currentMonthly: null,
};
const AT = new Date('2026-11-08T00:00:00Z');

test('a profile refuses a board that is not one, and an empty name', () => {
  const good = GOOD_PROFILE;
  assert.equal(api.isInputError(api.checkProfile(good, AT)), false);
  assert.deepEqual(api.checkProfile({ ...good, boards: ['cbse', 'ib'] }, AT), { field: 'boards' });
  assert.deepEqual(api.checkProfile({ ...good, fullName: '   ' }, AT), { field: 'fullName' });
  assert.deepEqual(api.checkProfile({ ...good, subjects: 'Physics' }, AT), { field: 'subjects' });
});

test('a profile forwards the new shape and nothing the API no longer takes', () => {
  const out = api.checkProfile({ ...GOOD_PROFILE, experienceYears: 9, qualifications: ['B.Ed.'] }, AT);
  assert.equal('experienceYears' in out, false);
  assert.equal('qualifications' in out, false);
  assert.equal(out.experience.length, 2);
  assert.equal(out.preferences.willingToRelocate, false);
});

test('a refused entry is named the way the API names it', () => {
  const at = (patch) => api.checkProfile({ ...GOOD_PROFILE, ...patch }, AT);
  assert.deepEqual(at({ training: [{ ...GOOD_PROFILE.training[0], name: ' ' }] }), { field: 'training.0.name' });
  assert.deepEqual(at({ education: [{ ...GOOD_PROFILE.education[0], year: 1900 }] }), { field: 'education.0.year' });
  assert.deepEqual(at({ dateOfBirth: '1990-13-01' }), { field: 'dateOfBirth' });
  const two = [GOOD_PROFILE.experience[0], { ...GOOD_PROFILE.experience[1], to: null, current: true }];
  assert.deepEqual(at({ experience: two }), { field: 'experience.1' });
  const open = [{ ...GOOD_PROFILE.experience[1], to: null }];
  assert.deepEqual(at({ experience: open }), { field: 'experience.0' });
});

test('experience is counted in months, a month in two jobs once', () => {
  const job = (from, to) => ({ from, to });
  assert.equal(api.experienceMonths([job('2018-06', '2018-06')], AT), 1);
  assert.equal(api.experienceMonths([job('2018-06', '2020-05')], AT), 24);
  // Two schools at once: Jan-Dec 2020 and Jul 2020-Jun 2021 cover 18 months, not 24.
  assert.equal(api.experienceMonths([job('2020-01', '2020-12'), job('2020-07', '2021-06')], AT), 18);
  // A job inside another adds nothing.
  assert.equal(api.experienceMonths([job('2015-01', '2020-12'), job('2016-01', '2016-12')], AT), 72);
  // The current job runs to this month, inclusive: Jun 2020 to Nov 2026.
  assert.equal(api.experienceMonths([job('2020-06', null)], AT), 78);
  assert.equal(api.experienceMonths([], AT), 0);
  assert.equal(api.durationText(77), '6 yrs 5 mos');
  assert.equal(api.durationText(12), '1 yr');
  assert.equal(api.durationText(8), '8 mos');
  assert.equal(api.monthRangeText({ from: '2018-06', to: null, current: true }), 'Jun 2018 – Present');
});

test('an API older than the site is read as empty, never as a crash', () => {
  const old = api.normaliseCandidate({ id: 'c1', fullName: 'Ravi', email: null, phone: '+919800000000', headline: 'TGT', city: 'Pune', experienceYears: 4, subjects: ['English'], boards: ['cbse'], qualifications: ['B.Ed.'], about: '', expectedMonthly: null, noticeDays: 30, resume: null, photo: null });
  assert.deepEqual(old.preferences, { roles: [], jobTypes: [], cities: [], willingToRelocate: false });
  assert.deepEqual([old.education, old.training, old.experience, old.languages, old.skills, old.trainingKinds], [[], [], [], [], [], []]);
  assert.equal(old.gender, null);
  assert.equal(old.currentSchool, null);
  assert.equal(old.experienceYears, 4);
  assert.equal(api.completeness(old, AT).score >= 0, true);
  assert.equal(api.normaliseCandidate(null).fullName, '');
});

test('completeness names what is missing and the weights add up to 100', () => {
  const empty = api.completeness(api.normaliseCandidate({}), AT);
  assert.equal(empty.score, 0);
  assert.equal(empty.missing.reduce((n, m) => n + m.weight, 0), 100);
  const done = { ...GOOD_PROFILE, id: 'c', email: 'a@b.in', phone: null, about: 'x'.repeat(50), expectedMonthly: 40000, photo: { updatedAt: '2026-01-01' } };
  const resume = { fileName: 'a.pdf', sizeBytes: 1, uploadedAt: '2026-01-01' };
  assert.deepEqual(api.completeness(api.normaliseCandidate({ ...done, resume }), AT), { score: 100, missing: [] });
  const noResume = api.completeness(api.normaliseCandidate(done), AT);
  assert.equal(noResume.score, 88);
  assert.deepEqual(noResume.missing.map((m) => [m.key, m.weight]), [['resume', 12]]);
  // A student with no jobs yet is not marked down for it.
  const fresher = api.completeness(api.normaliseCandidate({ education: [{ pursuing: true }] }), AT);
  assert.equal(fresher.missing.some((m) => m.key === 'experience'), false);
});

// ------------------------------------------------------------ formatting

test('money, experience and time read the Indian way', () => {
  assert.equal(api.rupees(152000), '₹1,52,000');
  assert.equal(api.shortRupees(48000), '₹48k');
  assert.equal(api.shortRupees(120000), '₹1.2L');
  assert.equal(api.shortRupees(100000), '₹1L');
  assert.equal(api.salaryText({ minMonthly: 52000, maxMonthly: 68000 }), '₹52k – ₹68k');
  assert.equal(api.experienceText({ minYears: 0, maxYears: 1 }), 'Freshers welcome');
  assert.equal(api.experienceText({ minYears: 10, maxYears: null }), '10+ yrs');
  assert.equal(api.experienceText({ minYears: 3, maxYears: 6 }), '3–6 yrs');
  assert.equal(api.postedAgo(new Date(NOW - 30_000).toISOString(), NOW), 'Just now');
  assert.equal(api.postedAgo(new Date(NOW - 3 * 3_600_000).toISOString(), NOW), '3h ago');
  assert.equal(api.postedAgo(new Date(NOW - 3 * 86_400_000).toISOString(), NOW), '3d ago');
  assert.equal(api.initials("St. Clare's Convent School"), 'CC');
  assert.equal(api.canWithdraw('interview'), true);
  assert.equal(api.canWithdraw('offered'), false);
});

// ------------------------------------------------------------- matching

const opening = (id, over = {}) => ({
  id,
  slug: id,
  title: id,
  role: 'tgt',
  family: 'teaching',
  subject: 'Mathematics',
  level: null,
  school: { slug: 's', name: 'School', city: 'Chennai', state: 'Tamil Nadu', board: 'state', crest: { initials: 'SC', palette: 0 } },
  type: 'full_time',
  salary: { minMonthly: 30000, maxMonthly: 40000 },
  experience: { minYears: 0, maxYears: null },
  openings: 1,
  postedAt: '2026-11-01T00:00:00.000Z',
  closesAt: null,
  perks: [],
  urgent: false,
  ...over,
});

test('the header shows openings that fit: a role or subject makes the match, the rest orders it', () => {
  const me = api.normaliseCandidate({
    fullName: 'T',
    city: 'Chennai',
    subjects: ['mathematics'],
    boards: ['state'],
    experienceYears: 5,
    preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Coimbatore'], willingToRelocate: false },
  });
  const jobs = [
    opening('accountant', { role: 'accountant', subject: null }),
    opening('maths-pune', { school: { ...opening('x').school, city: 'Pune', board: 'cbse' } }),
    opening('maths-chennai'),
    opening('pgt-physics-coimbatore', { role: 'pgt', subject: 'Physics', school: { ...opening('x').school, city: 'Coimbatore' } }),
  ];
  const out = api.matchJobs(me, jobs);
  assert.equal(out.matched, true);
  assert.deepEqual(out.items.map((m) => m.job.id), ['pgt-physics-coimbatore', 'maths-chennai', 'maths-pune'], 'the accountant fits nothing');
  const two = api.matchJobs(me, jobs, 4);
  assert.deepEqual(two.items.map((m) => [m.job.id, m.reasons.length > 0]).at(-1), ['accountant', false], 'a place left over goes to another opening, with no reasons');
  assert.deepEqual(out.items[1].reasons, ['Mathematics', 'Chennai'], 'subjects compare without case');
  assert.deepEqual(out.items[0].reasons, ['Coimbatore'], 'a preferred city counts as much as home');
});

test('nothing fits, and the newest openings come back marked as not matched', () => {
  const me = api.normaliseCandidate({ fullName: 'T', subjects: ['Art'] });
  const out = api.matchJobs(me, [opening('old', { postedAt: '2026-10-01T00:00:00.000Z' }), opening('new', { postedAt: '2026-11-05T00:00:00.000Z' })], 1);
  assert.equal(out.matched, false);
  assert.deepEqual(out.items.map((m) => m.job.id), ['new']);
  assert.deepEqual(api.matchJobs(me, []).items, [], 'an empty board shows nothing');
});

// ------------------------------------------- school and perks (S4-API-59)

test('the school-and-perks filters round-trip through the URL and the API params', () => {
  const q = api.parseJobQuery({ medium: 'hindi', campus: 'residential', pupils: 'girls', perk: 'housing', posted: '7', urgent: 'true' });
  assert.deepEqual([q.medium, q.campus, q.pupils, q.perk, q.posted, q.urgent], ['hindi', 'residential', 'girls', 'housing', '7', true]);
  const href = api.jobsHref(q);
  assert.equal(href, '/jobs?medium=hindi&campus=residential&pupils=girls&perk=housing&posted=7&urgent=true');
  const back = api.parseJobQuery(Object.fromEntries(new URL(href, 'http://x').searchParams));
  assert.deepEqual(back, q);
  const p = api.apiJobParams(q, 10);
  assert.equal(p.get('medium'), 'hindi');
  assert.equal(p.get('urgent'), 'true');
  assert.equal(p.get('posted'), '7');
  assert.equal(api.activeFilterCount(q), 6);
  assert.equal(api.isFiltered({ ...api.EMPTY_QUERY, urgent: true }), true);
  assert.equal(api.jobsHref(q, { urgent: false, perk: null }), '/jobs?medium=hindi&campus=residential&pupils=girls&posted=7');
});

test('values the API would refuse are dropped; urgent is only ever "true"', () => {
  const q = api.parseJobQuery({ medium: 'french', campus: 'hostel', pupils: 'mixed', perk: 'car', posted: '365', urgent: 'yes' });
  assert.deepEqual([q.medium, q.campus, q.pupils, q.perk, q.posted, q.urgent], [null, null, null, null, null, false]);
  assert.equal(api.apiJobParams(q).has('urgent'), false);
});

test('a job from an API before S4-API-59 reads as an English-medium, co-ed day school with nothing stated', () => {
  const old = { id: 'j1', slug: 's', title: 'PGT', perks: ['PF'], urgent: false };
  const j = api.normaliseJob(old);
  assert.deepEqual([j.mediums, j.requiredTraining, j.campus, j.pupils, j.perkKeys], [['english'], [], 'day', 'co_ed', []]);
  assert.deepEqual(j.perks, ['PF'], 'what it sent is kept');
  const full = { ...old, mediums: ['hindi', 'english'], requiredTraining: ['bed'], campus: 'residential', pupils: 'boys', perkKeys: ['pf'] };
  assert.deepEqual(api.normaliseJob(full), full);
  assert.deepEqual(api.normaliseJob({ ...old, mediums: [] }).mediums, ['english'], 'a posting always has a medium');
});

test('the board, the school page and applications are normalised where they are read', async () => {
  const job = { id: 'j1', slug: 's', title: 'PGT' };
  const board = fakeApi(() => json({ items: [job], total: 1, facets: { role: [] }, nextCursor: null }));
  const r = await api.listJobs(api.EMPTY_QUERY, board.opts);
  assert.equal(r.kind, 'ok');
  assert.equal(r.data.items[0].campus, 'day');
  assert.deepEqual(r.data.facets.medium, []);
  assert.deepEqual(r.data.facets.perk, []);
  assert.equal(r.data.facets.urgent, 0);
  const withFacets = fakeApi(() => json({ items: [], total: 0, facets: { medium: [{ value: 'hindi', count: 2 }], urgent: 3 }, nextCursor: null }));
  const f = (await api.listJobs(api.EMPTY_QUERY, withFacets.opts)).data.facets;
  assert.deepEqual(f.medium, [{ value: 'hindi', count: 2 }]);
  assert.equal(f.urgent, 3);
  const school = fakeApi(() => json({ slug: 'k', jobs: [job] }));
  assert.deepEqual((await api.getSchool('k', school.opts)).data.jobs[0].mediums, ['english']);
  const detail = fakeApi(() => json(job));
  assert.equal((await api.getJob('s', detail.opts)).data.pupils, 'co_ed');
  const apps = fakeApi(() => json({ items: [{ id: 'a1', job }] }));
  assert.equal((await api.listMyApplications('tok', apps.opts)).data.items[0].job.campus, 'day');
});

// -------------------------------------------------------------------- fit

const fitJob = (over = {}) => ({
  requiredTraining: [],
  experience: { minYears: 0, maxYears: null },
  salary: { maxMonthly: 62000 },
  subject: null,
  school: { city: 'Pune', board: 'cbse' },
  ...over,
});
const fitMe = (over = {}) => api.normaliseCandidate({ fullName: 'T', city: 'Pune', experienceYears: 4, trainingKinds: ['bed'], ...over });

test('a job that asks nothing of a candidate is a strong fit with nothing to list', () => {
  const fit = api.jobFit(fitMe(), fitJob());
  assert.equal(fit.level, 'strong');
  assert.equal(fit.missing.length, 0);
  assert.equal(api.fitLabel(fit), 'Strong fit');
});

test('a missing training kind is named, and a test only being pursued is not held', () => {
  const job = fitJob({ requiredTraining: ['bed', 'ctet_2'] });
  const pursuing = fitMe({ training: [{ kind: 'ctet_2', pursuing: true }] });
  const fit = api.jobFit(pursuing, job);
  assert.equal(fit.level, 'partial');
  assert.deepEqual(fit.missing.map((p) => p.short), ['CTET Paper II']);
  assert.ok(fit.met.some((p) => p.key === 'training:bed'));
  assert.equal(api.fitLabel(fit), 'Missing: CTET Paper II');
  const holds = api.jobFit(fitMe({ trainingKinds: ['bed', 'ctet_2'] }), job);
  assert.equal(holds.level, 'strong');
  const two = api.jobFit(fitMe({ trainingKinds: [] }), job);
  assert.equal(api.fitLabel(two), 'Missing: B.Ed. +1');
});

test('experience outside the range is a partial fit, in words', () => {
  const needs = api.jobFit(fitMe({ experienceYears: 2 }), fitJob({ experience: { minYears: 5, maxYears: null } }));
  assert.equal(needs.level, 'partial');
  assert.equal(needs.missing[0].text, 'Asks for 5+ years');
  const over = api.jobFit(fitMe({ experienceYears: 6 }), fitJob({ experience: { minYears: 0, maxYears: 3 } }));
  assert.equal(over.missing[0].text, 'Up to 3 years');
  const inside = api.jobFit(fitMe({ experienceYears: 4 }), fitJob({ experience: { minYears: 3, maxYears: 6 } }));
  assert.equal(inside.level, 'strong');
});

test('pay, city, subject and board misses are a good fit, not a partial one', () => {
  const me = fitMe({ expectedMonthly: 70000, city: 'Chennai', subjects: ['History'], boards: ['icse'] });
  const fit = api.jobFit(me, fitJob({ subject: 'Physics' }));
  assert.equal(fit.level, 'good');
  const words = fit.missing.map((p) => p.text);
  assert.ok(words.includes('Pays up to ₹62k, you expect ₹70k'));
  assert.ok(words.includes('In Pune, outside your cities'));
  assert.equal(fit.missing.length, 4);
  assert.equal(api.fitLabel(fit), 'Good fit');
});

test('a preferred city, a willingness to move and a subject in any case all count as met', () => {
  const cities = api.jobFit(fitMe({ city: 'Chennai', preferences: { cities: ['pune'] } }), fitJob());
  assert.equal(cities.level, 'strong');
  const moves = api.jobFit(fitMe({ city: 'Chennai', preferences: { willingToRelocate: true } }), fitJob());
  assert.equal(moves.level, 'strong');
  const subject = api.jobFit(fitMe({ subjects: ['physics'], boards: ['cbse'], expectedMonthly: 60000 }), fitJob({ subject: 'Physics' }));
  assert.equal(subject.level, 'strong');
  assert.equal(subject.met.length, 4);
});

test('an empty profile counts nothing blank against a job, and says it is bare', () => {
  const bare = api.normaliseCandidate({});
  assert.equal(api.profileIsBare(bare), true);
  const fit = api.jobFit(bare, fitJob({ subject: 'Physics' }));
  assert.equal(fit.level, 'strong');
  const asks = api.jobFit(bare, fitJob({ requiredTraining: ['bed'], experience: { minYears: 2, maxYears: null } }));
  assert.equal(asks.level, 'partial');
  assert.equal(api.profileIsBare(fitMe()), false);
});
