import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A posting's applicants (S4-API-60): filters, facets, fit, moving several and the export.
 *
 * Mostly refusals. A school sees a candidate only through an application to its
 * own posting; another school sees zero rows, proven at the API and again at
 * the database as the role the API connects as. A posting reaches the public
 * board only while the school holds the product, and what the board returns
 * names nothing private.
 *
 * TRUST_PROXY_HOPS is 1 so each call speaks from its own address, and the
 * address-keyed throttle does not spend one test's allowance on another.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pipeline_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let appDb;
let app;
let base;
let LoggingOtpSender;
const P = {};
const open = {};
const A = {};
const B = {};
const C = {};

let addresses = 0;
const address = () => {
  addresses += 1;
  return `203.0.${Math.floor(addresses / 250)}.${(addresses % 250) + 1}`;
};

const call = async (method, path, { bearer, body, form } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': address(),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(form ? { body: form } : {}),
  });
  const text = await response.text();
  let parsed = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // A file, not JSON.
  }
  return { status: response.status, body: parsed, headers: response.headers };
};

/** A statement as the API runs it: campus_os_app, inside one tenant, in a rolled back transaction. */
async function asTenant(tenantId, run) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await run(appDb);
  } finally {
    await appDb.query('ROLLBACK');
  }
}

async function hold(school, held = true) {
  await owner.query(
    `INSERT INTO tenant_product_change
       (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'careers', $4, now() - interval '1 second', 'A test', $5, 'Ops')`,
    [P.id, P.branch, school.id, held, randomUUID()],
  );
}

async function buildSchool(into, slug, auth, { holds = true, sandbox = false } = {}) {
  into.slug = slug;
  into.id = (await owner.query('INSERT INTO tenant (slug, name, is_sandbox, city, board) VALUES ($1, $2, $3, $4, $5) RETURNING id', [slug, `${slug} School`, sandbox, 'Pune', 'cbse'])).rows[0].id;
  into.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [into.id])).rows[0].id;
  into.branch2 = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North') RETURNING id", [into.id])).rows[0].id;
  const email = `head@${slug}.example`;
  const head = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'A Head', $2, 'active') RETURNING id`,
    [into.id, email],
  );
  await auth.setPassword(into.id, head.rows[0].id, PASSWORD);
  const role = await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [into.id]);
  await owner.query(`INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'careers', 'W')`, [into.id, role.rows[0].id]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [into.id, head.rows[0].id, role.rows[0].id]);
  into.email = email;
  into.role = role.rows[0].id;
  if (holds) await hold(into);
}

async function staffSignIn(school, email = school.email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: school.slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
async function candidate({ name = 'Ananya Rao', profile = true } = {}) {
  phones += 1;
  const phone = `+9198${String(10000000 + phones)}`;
  assert.equal((await call('POST', 'careers/auth/otp', { body: { phone } })).status, 202);
  const signedIn = await call('POST', 'careers/auth/signin', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), adultConfirmed: true },
  });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const token = signedIn.body.accessToken;
  if (profile) {
    const saved = await call('PUT', 'careers/me/profile', { bearer: token, body: PROFILE(name) });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  }
  return { phone, token, created: signedIn.body.created };
}

const DEGREE = (over = {}) => ({
  level: 'master',
  degree: 'M.Sc.',
  specialisation: 'Physics',
  institution: 'Fergusson College',
  university: 'Savitribai Phule Pune University',
  year: 2016,
  pursuing: false,
  score: '78%',
  mode: 'regular',
  ...over,
});

const TRAINING = (over = {}) => ({ kind: 'bed', name: '', institution: 'Tilak College of Education', year: 2017, pursuing: false, score: '', validUntil: null, ...over });

const JOB = (over = {}) => ({
  school: 'Pune Public School',
  city: 'Pune',
  title: 'PGT Physics',
  role: 'pgt',
  type: 'full_time',
  boards: ['cbse'],
  subjects: ['Physics'],
  classes: 'Classes 11-12',
  from: '2018-06',
  to: null,
  current: true,
  ...over,
});

const PROFILE = (fullName, over = {}) => ({
  fullName,
  headline: 'PGT Physics',
  city: 'Pune',
  subjects: ['Physics'],
  boards: ['cbse'],
  about: 'I teach physics.',
  expectedMonthly: 60000,
  noticeDays: 30,
  education: [DEGREE()],
  training: [TRAINING()],
  experience: [JOB()],
  gender: null,
  dateOfBirth: null,
  languages: ['English', 'Marathi'],
  skills: ['Lab handling'],
  preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Pune'], willingToRelocate: false },
  currentMonthly: null,
  ...over,
});

let titles = 0;
const POSTING = (branchId, over = {}) => ({
  branchId,
  title: `PGT Physics ${(titles += 1)}`,
  role: 'pgt',
  family: 'teaching',
  subject: 'Physics',
  level: 'Classes 11-12',
  type: 'full_time',
  salaryMin: 48000,
  salaryMax: 62000,
  experienceMin: 3,
  experienceMax: 6,
  openings: 2,
  ...over,
});

async function published(school, token, over = {}) {
  const made = await call('POST', 'careers/postings', { bearer: token, body: POSTING(school.branch, over) });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const out = await call('POST', `careers/postings/${made.body.id}/publish`, { bearer: token });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  return out.body;
}

const APPLY = (over = {}) => ({
  coverNote: 'I would like this job.',
  expectedMonthly: 60000,
  noticeDays: 30,
  answers: {},
  idempotencyKey: randomUUID(),
  ...over,
});

async function applied(person, posting, over = {}) {
  const r = await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY(over) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), { send: () => Promise.resolve() });

  P.id = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Us', 'platform') RETURNING id")).rows[0].id;
  P.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'HQ') RETURNING id", [P.id])).rows[0].id;
  open.id = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;

  await buildSchool(A, 'alpha', auth);
  await buildSchool(B, 'bravo', auth);
  await buildSchool(C, 'charlie', auth, { holds: false });

  // Somebody at A who hires for the north campus only.
  const north = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'North Head', 'north@alpha.example', 'active') RETURNING id`,
    [A.id],
  );
  await auth.setPassword(A.id, north.rows[0].id, PASSWORD);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [A.id, north.rows[0].id, A.role, A.branch2]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  A.token = await staffSignIn(A);
  A.northToken = await staffSignIn(A, 'north@alpha.example');
  B.token = await staffSignIn(B);
  C.token = await staffSignIn(C);
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------- a posting's pipeline (S4-API-60)

async function sign(name, profile, apply = {}) {
  const person = await candidate({ profile: false });
  const saved = await call('PUT', 'careers/me/profile', { bearer: person.token, body: PROFILE(name, profile) });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  return { person, apply };
}

/** Everybody applies to the posting, in the order given, so "newest" is the last. */
async function pipelineOf(school, token, people, over = {}) {
  const posting = await published(school, token, {
    subject: 'Physics',
    experienceMin: 3,
    experienceMax: 6,
    salaryMin: 40000,
    salaryMax: 60000,
    requiredTraining: ['bed', 'ctet_2'],
    ...over,
  });
  const made = {};
  for (const [key, { person, apply }] of Object.entries(people)) {
    made[key] = (await applied(person, posting, apply)).id;
    await new Promise((r) => setTimeout(r, 15));
  }
  return { posting, made };
}

const FIVE_YEARS_NOW = [JOB({ school: 'Now School', title: 'HOD Physics', from: '2021-06', to: null, current: true })];
const PAST = (from, to) => [JOB({ school: 'Gone School', title: 'TGT', from, to, current: false })];

const roster = async () => ({
  asha: await sign('Asha Verma', { experience: FIVE_YEARS_NOW, training: [TRAINING(), TRAINING({ kind: 'ctet_2', year: 2019 })] }, { expectedMonthly: 55000, noticeDays: 30 }),
  bala: await sign(
    'Bala Iyer',
    {
      headline: 'TGT Chemistry',
      city: 'Mumbai',
      subjects: ['Chemistry'],
      boards: ['icse'],
      education: [DEGREE({ level: 'bachelor', degree: 'B.Sc.' })],
      training: [TRAINING()],
      experience: PAST('2020-01', '2024-12'),
      preferences: { roles: ['tgt'], jobTypes: ['full_time'], cities: ['Nashik'], willingToRelocate: false },
    },
    { expectedMonthly: 80000, noticeDays: 60 },
  ),
  chitra: await sign(
    'Chitra Nair',
    {
      education: [DEGREE({ level: 'phd', degree: 'Ph.D.' })],
      training: [TRAINING(), TRAINING({ kind: 'ctet_2', year: 2019 }), TRAINING({ kind: 'net', year: 2020 })],
      experience: PAST('2022-01', '2023-12'),
      preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Pune'], willingToRelocate: true },
    },
    { expectedMonthly: null, noticeDays: 15 },
  ),
  dev: await sign(
    'Dev Menon',
    {
      city: 'Delhi',
      education: [DEGREE({ level: 'mphil', degree: 'M.Phil.' })],
      training: [],
      experience: [],
      preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Delhi'], willingToRelocate: true },
    },
    { expectedMonthly: 50000, noticeDays: 90 },
  ),
});

let shared;
const fixture = async () => {
  shared ??= await pipelineOf(A, A.token, await roster());
  return shared;
};

const listOf = async (path, token = A.token) => {
  const r = await call('GET', path, { bearer: token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r;
};
const namesOf = (r) => r.body.items.map((i) => i.fullName.split(' ')[0]);
const facet = (list, value) => list.find((f) => f.value === value)?.count ?? 0;

test('with no filter everybody is listed, ranked by fit, and the facets count them all', async () => {
  const { posting } = await fixture();
  const r = await listOf(`careers/postings/${posting.id}/applications`);
  assert.deepEqual(namesOf(r), ['Asha', 'Chitra', 'Dev', 'Bala']);
  assert.equal(r.body.total, 4);
  assert.equal(r.body.matching, 4);
  assert.deepEqual(r.body.facets.status, [{ value: 'submitted', count: 4 }]);
  assert.deepEqual(r.body.facets.education, [
    { value: 'bachelor', count: 4 },
    { value: 'master', count: 3 },
    { value: 'mphil', count: 2 },
    { value: 'phd', count: 1 },
  ]);
  assert.equal(facet(r.body.facets.training, 'bed'), 3);
  assert.equal(facet(r.body.facets.training, 'ctet_2'), 2);
  assert.equal(facet(r.body.facets.training, 'net'), 1);
  assert.equal(r.body.facets.employed, 1);
  assert.equal(r.body.facets.inBand, 3);
  assert.equal(r.body.facets.relocate, 2);
});

test('fit scores an applicant against the posting, with what was met and what was missed', async () => {
  const { posting, made } = await fixture();
  const r = await listOf(`careers/postings/${posting.id}/applications`);
  const fit = (name) => r.body.items.find((i) => i.fullName.startsWith(name)).fit;
  assert.deepEqual(fit('Asha'), { score: 100, met: ['training', 'experience', 'subject', 'pay', 'city', 'board'], missed: [] });
  // Two years against a band of three to six, and the posting wants two trainings.
  assert.deepEqual(fit('Chitra'), { score: 75, met: ['training', 'subject', 'pay', 'city', 'board'], missed: ['experience'] });
  assert.deepEqual(fit('Dev'), { score: 45, met: ['subject', 'pay', 'city', 'board'], missed: ['training', 'experience'] });
  // Bala: right years only. Chemistry, Mumbai and Nashik, icse, and asking above the band.
  assert.deepEqual(fit('Bala'), { score: 25, met: ['experience'], missed: ['training', 'subject', 'pay', 'city', 'board'] });

  const one = await listOf(`careers/applications/${made.bala}`);
  assert.equal(one.body.fit.score, 25);
  assert.deepEqual(one.body.fit.met, ['experience']);
});

test('a posting that asks for no training and names no subject is met by everybody on both', async () => {
  const { posting } = await pipelineOf(A, A.token, { dev: await sign('Dev Menon', { training: [], experience: [], subjects: ['Maths'] }) }, { subject: null, requiredTraining: [] });
  const r = await listOf(`careers/postings/${posting.id}/applications`);
  assert.ok(r.body.items[0].fit.met.includes('training'));
  assert.ok(r.body.items[0].fit.met.includes('subject'));
});

test('each filter narrows, and each facet is counted without its own filter', async () => {
  const { posting } = await fixture();
  const by = (q) => listOf(`careers/postings/${posting.id}/applications?${q}`);

  // Training: all of what is listed.
  let r = await by('training=bed&training=ctet_2');
  assert.deepEqual(namesOf(r).sort(), ['Asha', 'Chitra']);
  assert.equal(r.body.matching, 2);
  assert.equal(r.body.total, 4);
  assert.equal(facet(r.body.facets.training, 'bed'), 3, 'the training facet ignores the training filter');
  assert.deepEqual(r.body.facets.status, [{ value: 'submitted', count: 2 }], 'the others see it');
  assert.deepEqual(namesOf(await by('training=net')), ['Chitra'], 'a single value is accepted as a string');
  assert.deepEqual(namesOf(await by('training=bed&training=net')), ['Chitra']);

  // Education: at or above.
  r = await by('education=master');
  assert.deepEqual(namesOf(r).sort(), ['Asha', 'Chitra', 'Dev']);
  assert.equal(facet(r.body.facets.education, 'bachelor'), 4, 'the education facet ignores the education filter');
  assert.equal(facet(r.body.facets.education, 'phd'), 1);
  assert.equal(facet(r.body.facets.training, 'bed'), 2, 'training is counted among those it leaves');
  assert.deepEqual(namesOf(await by('education=phd')), ['Chitra']);

  // Pay against the posting's band.
  r = await by('inBand=true');
  assert.deepEqual(namesOf(r).sort(), ['Asha', 'Chitra', 'Dev']);
  assert.equal(r.body.facets.inBand, 3);
  assert.equal(r.body.facets.employed, 1);

  r = await by('employed=true');
  assert.deepEqual(namesOf(r), ['Asha']);
  assert.equal(r.body.facets.employed, 1, 'its own facet is not narrowed by it');
  assert.equal(r.body.facets.relocate, 0);
  assert.deepEqual(namesOf(await by('employed=false')).sort(), ['Bala', 'Chitra', 'Dev']);

  r = await by('relocate=true');
  assert.deepEqual(namesOf(r).sort(), ['Chitra', 'Dev']);
  assert.equal(r.body.facets.relocate, 2);

  assert.deepEqual(namesOf(await by('q=asha')), ['Asha']);
  assert.deepEqual(namesOf(await by('q=verma+hod')), ['Asha'], 'every word, across name and title');
  assert.deepEqual(namesOf(await by('q=verma+nair')), []);
  assert.deepEqual(namesOf(await by('minYears=3&maxYears=5')).sort(), ['Asha', 'Bala']);
  assert.deepEqual(namesOf(await by('maxYears=0')), ['Dev']);
  assert.deepEqual(namesOf(await by('maxNotice=60')).sort(), ['Asha', 'Bala', 'Chitra']);
  assert.deepEqual(namesOf(await by('city=MUMBAI')), ['Bala']);
  assert.deepEqual(namesOf(await by('city=nashik')), ['Bala'], 'a preferred city counts');
  assert.deepEqual(namesOf(await by('board=icse')), ['Bala']);
  assert.deepEqual(namesOf(await by('subject=chemistry')), ['Bala']);
  assert.equal((await by('subject=PHYSICS')).body.matching, 3);
  assert.deepEqual(namesOf(await by('education=master&inBand=true&employed=false')).sort(), ['Chitra', 'Dev']);
  assert.deepEqual(namesOf(await by('status=shortlisted')), []);
});

test('the sorts, with the unstated pay last', async () => {
  const { posting } = await fixture();
  const url = (sort) => `careers/postings/${posting.id}/applications?sort=${sort}`;
  assert.deepEqual(namesOf(await listOf(url('fit'))), ['Asha', 'Chitra', 'Dev', 'Bala']);
  assert.deepEqual(namesOf(await listOf(url('newest'))), ['Dev', 'Chitra', 'Bala', 'Asha']);
  assert.deepEqual(namesOf(await listOf(url('experience'))), ['Bala', 'Asha', 'Chitra', 'Dev']);
  assert.deepEqual(namesOf(await listOf(url('expected'))), ['Dev', 'Asha', 'Bala', 'Chitra']);
  assert.equal((await call('GET', url('salary'), { bearer: A.token })).status, 400);
});

test('a bad filter is a 400, and gender, age and birth date are not filters at all', async () => {
  const { posting } = await fixture();
  for (const q of ['gender=female', 'age=30', 'dateOfBirth=1990-01-01', 'minYears=-1', 'maxYears=51', 'maxNotice=181', 'training=nope', 'education=other', 'education=secondary', 'employed=maybe', 'inBand=false', 'board=ib', `q=${'x'.repeat(101)}`]) {
    assert.equal((await call('GET', `careers/postings/${posting.id}/applications?${q}`, { bearer: A.token })).status, 400, q);
    assert.equal((await call('GET', `careers/postings/${posting.id}/applications.csv?${q}`, { bearer: A.token })).status, 400, `csv ${q}`);
  }
});

test('a status filter follows a move, and the facet keeps counting the others', async () => {
  const { posting, made } = await pipelineOf(A, A.token, { a: await sign('Eshan One', {}), b: await sign('Farah Two', {}) });
  assert.equal((await call('PATCH', `careers/applications/${made.b}`, { bearer: A.token, body: { status: 'shortlisted' } })).status, 200);
  const r = await listOf(`careers/postings/${posting.id}/applications?status=shortlisted`);
  assert.deepEqual(namesOf(r), ['Farah']);
  assert.equal(r.body.total, 2);
  assert.deepEqual(r.body.facets.status, [
    { value: 'shortlisted', count: 1 },
    { value: 'submitted', count: 1 },
  ]);
});

// -------------------------------------------------------------- who may

test('another school and the other campus get nothing from the three routes', async () => {
  const { posting, made } = await fixture();
  const body = { ids: [made.asha], status: 'shortlisted' };
  for (const [method, path, payload] of [
    ['GET', `careers/postings/${posting.id}/applications`],
    ['GET', `careers/postings/${posting.id}/applications.csv`],
    ['POST', `careers/postings/${posting.id}/applications/move`, body],
  ]) {
    assert.equal((await call(method, path, { bearer: B.token, body: payload })).status, 403, `another school: ${path}`);
    assert.equal((await call(method, path, { bearer: A.northToken, body: payload })).status, 403, `the north campus: ${path}`);
  }
  const rows = await asTenant(B.id, (db) => db.query('SELECT id FROM careers_application WHERE posting_id = $1', [posting.id]));
  assert.deepEqual(rows.rows, [], 'and at the database another school reads none of them');
  assert.equal((await owner.query('SELECT status FROM careers_application WHERE id = $1', [made.asha])).rows[0].status, 'submitted');
});

test('a reader may list, and may neither move several nor export', async () => {
  const reader = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'A Reader', 'reader@alpha.example', 'active') RETURNING id`,
    [A.id],
  );
  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  await new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), { send: () => Promise.resolve() }).setPassword(A.id, reader.rows[0].id, PASSWORD);
  const role = await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'hod', 'HOD') RETURNING id", [A.id]);
  await owner.query(`INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'careers', 'R')`, [A.id, role.rows[0].id]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [A.id, reader.rows[0].id, role.rows[0].id]);
  const token = await staffSignIn(A, 'reader@alpha.example');

  const { posting, made } = await fixture();
  assert.equal((await call('GET', `careers/postings/${posting.id}/applications?education=master`, { bearer: token })).status, 200);
  assert.equal((await call('POST', `careers/postings/${posting.id}/applications/move`, { bearer: token, body: { ids: [made.asha], status: 'shortlisted' } })).status, 403);
  assert.equal((await call('GET', `careers/postings/${posting.id}/applications.csv`, { bearer: token })).status, 403);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'careers_application.exported' AND entity_id = $1", [posting.id])).rows[0].n, 0);
});

// ----------------------------------------------------------- moving several

const stepsOf = async (id, status) =>
  (await owner.query('SELECT count(*)::int AS n FROM careers_application_step WHERE application_id = $1 AND status = $2', [id, status])).rows[0].n;
const movedAudits = async (id) =>
  (await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE entity_id = $1 AND action = 'careers_application.moved'", [id])).rows[0].n;

test('several move together: one step and one audit each, and a withdrawn one is skipped with a reason', async () => {
  const people = { a: await sign('Gita One', {}), b: await sign('Hari Two', {}), c: await sign('Indu Three', {}), w: await sign('Jai Withdrawn', {}) };
  const { posting, made } = await pipelineOf(A, A.token, people);
  assert.equal((await call('POST', `careers/me/applications/${made.w}/withdraw`, { bearer: people.w.person.token })).status, 200);

  const r = await call('POST', `careers/postings/${posting.id}/applications/move`, {
    bearer: A.token,
    body: { ids: [made.a, made.b, made.w], status: 'shortlisted', note: 'Good fit' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.moved.map((m) => m.id).sort(), [made.a, made.b].sort());
  assert.ok(r.body.moved.every((m) => m.status === 'shortlisted' && typeof m.fit.score === 'number'));
  assert.equal(r.body.skipped.length, 1);
  assert.equal(r.body.skipped[0].id, made.w);
  assert.match(r.body.skipped[0].reason, /withdrawn/);

  for (const id of [made.a, made.b]) {
    assert.equal(await stepsOf(id, 'shortlisted'), 1);
    assert.equal(await movedAudits(id), 1);
  }
  assert.equal(await stepsOf(made.w, 'shortlisted'), 0);
  assert.equal(await movedAudits(made.w), 0);
  assert.equal((await owner.query('SELECT status FROM careers_application WHERE id = $1', [made.w])).rows[0].status, 'withdrawn');
  assert.equal((await owner.query('SELECT status FROM careers_application WHERE id = $1', [made.c])).rows[0].status, 'submitted', 'one left out stays');

  const seen = (await call('GET', 'careers/me/applications', { bearer: people.a.person.token })).body.items[0];
  assert.equal(seen.timeline[1].note, 'Good fit');

  // A hired one is skipped too, and the rest still move.
  assert.equal((await call('PATCH', `careers/applications/${made.c}`, { bearer: A.token, body: { status: 'hired' } })).status, 200);
  const again = await call('POST', `careers/postings/${posting.id}/applications/move`, { bearer: A.token, body: { ids: [made.c, made.a], status: 'offered' } });
  assert.deepEqual(again.body.moved.map((m) => m.id), [made.a]);
  assert.deepEqual(again.body.skipped.map((s) => s.id), [made.c]);
});

test('an id from another posting refuses the whole call and moves nothing', async () => {
  const one = await pipelineOf(A, A.token, { a: await sign('Kiran One', {}), b: await sign('Lata Two', {}) });
  const two = await pipelineOf(A, A.token, { c: await sign('Manoj Three', {}) });
  const move = (ids, status = 'shortlisted', extra = {}) => call('POST', `careers/postings/${one.posting.id}/applications/move`, { bearer: A.token, body: { ids, status, ...extra } });

  assert.equal((await move([one.made.a, two.made.c])).status, 404);
  assert.equal((await move([one.made.a, randomUUID()])).status, 404);
  for (const id of [one.made.a, two.made.c]) assert.equal((await owner.query('SELECT status FROM careers_application WHERE id = $1', [id])).rows[0].status, 'submitted');
  assert.equal(await movedAudits(one.made.a), 0);

  assert.equal((await move([])).status, 400, 'at least one');
  assert.equal((await move([one.made.a, one.made.a])).status, 400, 'no repeats');
  assert.equal((await move(Array.from({ length: 101 }, () => randomUUID()))).status, 400, 'at most a hundred');
  assert.equal((await move(['nope'])).status, 400);
  assert.equal((await move([one.made.a], 'withdrawn')).status, 400, 'not one of a school’s moves');
  assert.equal((await move([one.made.a], 'shortlisted', { note: 'x'.repeat(501) })).status, 400);
});

test('an interview needs its date, and every one moved carries it', async () => {
  const { posting, made } = await pipelineOf(A, A.token, { a: await sign('Nisha One', {}), b: await sign('Omar Two', {}) });
  const move = (extra) => call('POST', `careers/postings/${posting.id}/applications/move`, { bearer: A.token, body: { ids: [made.a, made.b], status: 'interview', ...extra } });
  assert.equal((await move({})).status, 422);
  assert.equal((await owner.query('SELECT status FROM careers_application WHERE id = $1', [made.a])).rows[0].status, 'submitted');
  const at = new Date(Date.now() + 86_400_000).toISOString();
  const r = await move({ interviewAt: at });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.moved.map((m) => m.interviewAt), [at, at]);
});

// ------------------------------------------------------------------ the file

const download = async (path, token = A.token) => {
  const response = await fetch(`${base}/v1/${path}`, { headers: { 'x-forwarded-for': address(), authorization: `Bearer ${token}` } });
  const bytes = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, bytes, text: bytes.toString('utf8') };
};

test('the export is a UTF-8 file with a header, quoting and nothing about gender or birth', async () => {
  const people = {
    ok: await sign('Priya, "PK" Sharma', { gender: 'female', dateOfBirth: '1990-03-04' }, { expectedMonthly: 52000 }),
    evil: await sign('=HYPERLINK("http://x.example","click")', {}),
    plus: await sign('+91 Dialler', {}),
  };
  const { posting } = await pipelineOf(A, A.token, people);
  const file = await download(`careers/postings/${posting.id}/applications.csv`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'text/csv; charset=utf-8');
  assert.equal(file.headers.get('content-disposition'), `attachment; filename="applicants-${posting.slug}.csv"`);
  assert.deepEqual([...file.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'a byte order mark, for Excel');

  const lines = file.text.slice(1).split('\r\n');
  assert.equal(lines[0], 'Name,Email,Phone,Current title,Current school,Years,Highest education,Training,City,Willing to relocate,Expected monthly,Notice days,Status,Applied on,Fit');
  assert.ok(file.text.includes('"Priya, ""PK"" Sharma"'), 'quoted as RFC 4180 asks');
  assert.ok(file.text.includes(`"'=HYPERLINK(""http://x.example"",""click"")"`), 'a formula is made text');
  assert.ok(!file.text.includes(',=HYPERLINK') && !file.text.includes('\n=HYPERLINK'));
  assert.ok(file.text.includes("'+91 Dialler"));
  assert.equal(lines.filter((l) => l).length, 4);
  assert.doesNotMatch(lines[0], /gender|birth|age/i);
  assert.ok(!file.text.includes('1990-03-04') && !file.text.includes('female'), 'nothing of either leaks into a cell');
});

test('the export follows the filters, and is recorded without a name in it', async () => {
  const { posting } = await fixture();
  const file = await download(`careers/postings/${posting.id}/applications.csv?education=master&training=bed&training=ctet_2&sort=experience`);
  const rows = file.text.slice(1).split('\r\n').filter(Boolean);
  assert.equal(rows.length, 3, 'a header and the two it leaves');
  assert.match(rows[1], /^Asha Verma,/);
  assert.match(rows[2], /^Chitra Nair,/);
  assert.match(rows[1], /,100$/, 'the fit score closes the row');

  const { rows: events } = await owner.query(
    "SELECT tenant_id, after, to_jsonb(a)::text AS everything FROM audit_event a WHERE action = 'careers_application.exported' AND entity_id = $1 ORDER BY occurred_at DESC",
    [posting.id],
  );
  assert.equal(events[0].tenant_id, A.id);
  assert.equal(events[0].after.postingId, posting.id);
  assert.equal(events[0].after.count, 2);
  assert.deepEqual(events[0].after.filters, { education: 'master', training: ['bed', 'ctet_2'], sort: 'experience' });
  assert.doesNotMatch(events[0].everything, /Asha|Chitra/);
});
