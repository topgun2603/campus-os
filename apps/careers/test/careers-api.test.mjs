import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The careers data layer (S4-PUB-29): the query a URL makes, the reads against
 * the API and every way they can fail, the demo fixture's search and facets,
 * the input checks, and the formatting a card relies on.
 */
const api = await import('../dist-test/careers-api.js');
const { fixtureJobs, fixtureSchools } = await import('../dist-test/fixtures/index.js');

const NOW = Date.parse('2026-11-03T06:00:00.000Z');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(new URL(url));
  };
  return { opts: { baseUrl: 'http://api.test', fetch, demo: false }, calls };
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
  const down = { baseUrl: 'http://api.test', demo: false, fetch: async () => { throw new TypeError('fetch failed'); } };
  assert.deepEqual(await api.listJobs(api.EMPTY_QUERY, down), { kind: 'error', reason: 'unreachable' });
  const html = { baseUrl: 'http://api.test', demo: false, fetch: async () => new Response('<html>bad gateway</html>', { status: 200 }) };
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

// ----------------------------------------------------------- the fixture

test('the fixture: forty jobs at twelve schools, three boards, every job at a real school', () => {
  const jobs = fixtureJobs(NOW);
  const schools = fixtureSchools();
  assert.equal(jobs.length, 40);
  assert.equal(schools.length, 12);
  assert.deepEqual(new Set(schools.map((s) => s.board)), new Set(['cbse', 'icse', 'state']));
  assert.equal(new Set(jobs.map((j) => j.slug)).size, 40, 'slugs are unique');
  assert.equal(new Set(jobs.map((j) => j.id)).size, 40, 'ids are unique');
  for (const j of jobs) {
    assert.ok(schools.some((s) => s.slug === j.school.slug), j.slug);
    assert.ok(j.salary.minMonthly <= j.salary.maxMonthly, j.slug);
    assert.ok(Date.parse(j.postedAt) <= NOW, `${j.slug} is not posted in the future`);
    assert.ok(j.questions.length > 0);
  }
});

test('demo mode answers from the fixture without touching the network', async () => {
  const opts = { demo: true, now: NOW, fetch: async () => assert.fail('no network in demo mode') };
  const page = await api.listJobs(api.EMPTY_QUERY, opts);
  assert.equal(page.kind, 'ok');
  assert.equal(page.data.total, 40);
  assert.equal(page.data.items.length, 20);
  assert.equal(page.data.nextCursor, 'o20');
  const next = await api.listJobs({ ...api.EMPTY_QUERY, cursor: 'o20' }, opts);
  assert.equal(next.data.items.length, 20);
  assert.equal(next.data.nextCursor, null);
  assert.equal(new Set([...page.data.items, ...next.data.items].map((j) => j.id)).size, 40);
  const school = await api.getSchool('kaveri-international-bengaluru', opts);
  assert.equal(school.kind, 'ok');
  assert.equal(school.data.jobs.length, 4);
  assert.deepEqual(await api.getJob('no-such-job', opts), { kind: 'notFound' });
});

test('the fixture search filters, sorts and counts facets without their own filter', () => {
  const pune = api.searchFixture({ ...api.EMPTY_QUERY, city: 'pune' }, NOW);
  assert.ok(pune.total > 0);
  assert.ok(pune.items.every((j) => j.school.city === 'Pune'));
  // The city facet ignores the city filter, so every other city still shows its count.
  assert.ok(pune.facets.city.length > 1);
  assert.equal(pune.facets.city.find((f) => f.value === 'Pune').count, pune.total);

  const pgt = api.searchFixture({ ...api.EMPTY_QUERY, role: 'pgt', board: 'icse' }, NOW);
  assert.ok(pgt.items.every((j) => j.role === 'pgt' && j.school.board === 'icse'));

  const rich = api.searchFixture({ ...api.EMPTY_QUERY, minSalary: 80000, sort: 'salary' }, NOW);
  assert.ok(rich.items.every((j) => j.salary.maxMonthly >= 80000));
  for (let i = 1; i < rich.items.length; i++) assert.ok(rich.items[i - 1].salary.maxMonthly >= rich.items[i].salary.maxMonthly);

  const text = api.searchFixture({ ...api.EMPTY_QUERY, q: 'pgt physics' }, NOW);
  assert.ok(text.total >= 2);
  assert.ok(text.items.every((j) => /physics/i.test(j.title + j.subject)));

  const none = api.searchFixture({ ...api.EMPTY_QUERY, q: 'astronaut' }, NOW);
  assert.equal(none.total, 0);
  assert.deepEqual(none.items, []);

  const newest = api.searchFixture(api.EMPTY_QUERY, NOW);
  for (let i = 1; i < newest.items.length; i++) assert.ok(newest.items[i - 1].postedAt >= newest.items[i].postedAt);
});

test('experience bands overlap the way a candidate expects', () => {
  assert.equal(api.inBand({ minYears: 2, maxYears: 6 }, '3-6'), true);
  assert.equal(api.inBand({ minYears: 10, maxYears: null }, '10+'), true);
  assert.equal(api.inBand({ minYears: 10, maxYears: null }, 'fresher'), false);
  assert.equal(api.inBand({ minYears: 0, maxYears: 3 }, 'fresher'), true);
});

test('stats count openings, schools, cities and the week', () => {
  const s = api.statsOf(fixtureJobs(NOW), NOW);
  assert.equal(s.schools, 12);
  assert.equal(s.cities, 12);
  assert.ok(s.openJobs >= 40);
  assert.ok(s.newThisWeek > 0 && s.newThisWeek <= 40);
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

test('a profile refuses a board that is not one, and an empty name', () => {
  const good = { fullName: 'Ananya', headline: 'PGT', city: 'Pune', experienceYears: 7, subjects: ['Physics'], boards: ['cbse'], qualifications: ['B.Ed.'], about: 'About', expectedMonthly: null, noticeDays: 30 };
  assert.equal(api.isInputError(api.checkProfile(good)), false);
  assert.deepEqual(api.checkProfile({ ...good, boards: ['cbse', 'ib'] }), { field: 'boards' });
  assert.deepEqual(api.checkProfile({ ...good, fullName: '   ' }), { field: 'fullName' });
  assert.deepEqual(api.checkProfile({ ...good, experienceYears: -1 }), { field: 'experienceYears' });
  assert.deepEqual(api.checkProfile({ ...good, subjects: 'Physics' }), { field: 'subjects' });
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
