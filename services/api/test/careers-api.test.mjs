import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@campus-os/migrate';

/**
 * The careers network (S4-API-49).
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

const dbName = `campus_os_careers_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

// ---------------------------------------------------------------- the board

const onBoard = async (slug) => (await call('GET', `careers/jobs/${slug}`)).status === 200;

test('a draft is not on the board, publishing puts it there, closing takes it off', async () => {
  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  assert.equal(draft.status, 'draft');
  assert.equal(await onBoard(draft.slug), false);

  assert.equal((await call('POST', `careers/postings/${draft.id}/publish`, { bearer: A.token })).body.status, 'published');
  assert.equal(await onBoard(draft.slug), true);

  assert.equal((await call('POST', `careers/postings/${draft.id}/close`, { bearer: A.token })).body.status, 'closed');
  assert.equal(await onBoard(draft.slug), false);
});

test('a draft can be closed without ever being published', async () => {
  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  assert.equal((await call('POST', `careers/postings/${draft.id}/close`, { bearer: A.token })).status, 200);
});

test('a posting past its closing date is off the board and takes no application', async () => {
  const posting = await published(A, A.token, { closesAt: new Date(Date.now() + 3_600_000).toISOString() });
  assert.equal(await onBoard(posting.slug), true);
  await owner.query(`UPDATE careers_posting SET closes_at = now() - interval '1 minute' WHERE id = $1`, [posting.id]);
  assert.equal(await onBoard(posting.slug), false);
  const person = await candidate();
  assert.equal((await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() })).status, 404);
});

test('a closed posting past its date reopens with a new date, and only a future one (S4-API-54)', async () => {
  const posting = await published(A, A.token, { closesAt: new Date(Date.now() + 3_600_000).toISOString() });
  assert.equal((await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token })).status, 200);
  await owner.query(`UPDATE careers_posting SET closes_at = now() - interval '1 day' WHERE id = $1`, [posting.id]);

  const stuck = await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token });
  assert.equal(stuck.status, 409);
  assert.equal(stuck.body.reason, 'closing_date_passed');
  const past = await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token, body: { closesAt: new Date(Date.now() - 60_000).toISOString() } });
  assert.equal(past.status, 422);
  assert.equal((await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token, body: { closesAt: 'soon' } })).status, 400);
  assert.equal(await onBoard(posting.slug), false, 'none of those reopened it');

  const later = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const back = await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token, body: { closesAt: later } });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.status, 'published');
  assert.equal(back.body.closesAt, later);
  assert.equal(await onBoard(posting.slug), true);
  const person = await candidate();
  assert.equal((await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() })).status, 201);

  const { rows } = await owner.query(`SELECT before, after FROM audit_event WHERE action = 'careers_posting.reopened' AND entity_id = $1`, [posting.id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].before.status, 'closed');
  assert.equal(rows[0].after.closesAt, later);
});

test('reopening without a new date keeps the one it has, while it is still ahead', async () => {
  const ahead = new Date(Date.now() + 3_600_000).toISOString();
  const posting = await published(A, A.token, { closesAt: ahead });
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });
  const back = await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.closesAt, ahead);
});

test('a posting is on the board only while its school holds Careers', async () => {
  const posting = await published(B, B.token);
  assert.equal(await onBoard(posting.slug), true);

  await hold(B, false);
  assert.equal(await onBoard(posting.slug), false, 'letting the product go takes it off, with no write to the posting');
  const person = await candidate();
  assert.equal((await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() })).status, 404);

  await hold(B, true);
  assert.equal(await onBoard(posting.slug), true);
});

test('a school that never held Careers can draft and publish, and stays off the board', async () => {
  const posting = await published(C, C.token);
  assert.equal(await onBoard(posting.slug), false);
  assert.equal((await call('GET', `careers/schools/${C.slug}`)).status, 404);
});

test('a suspended school leaves the board', async () => {
  const posting = await published(A, A.token);
  await owner.query(`UPDATE tenant SET status = 'suspended' WHERE id = $1`, [A.id]);
  try {
    assert.equal(await onBoard(posting.slug), false);
  } finally {
    await owner.query(`UPDATE tenant SET status = 'active' WHERE id = $1`, [A.id]);
  }
});

test('a sandbox school is hidden from a production board', async () => {
  const { showsSandboxSchools } = await import('../dist/careers/careers-network.service.js');
  assert.equal(showsSandboxSchools({ NODE_ENV: 'test' }), true);
  assert.equal(showsSandboxSchools({ NODE_ENV: 'production' }), false);
  assert.equal(showsSandboxSchools({ NODE_ENV: 'development', APP_ENV: 'prod' }), false);

  await owner.query('UPDATE tenant SET is_sandbox = false WHERE id = $1', [A.id]);
  const { rows: real } = await asTenant(open.id, (db) => db.query('SELECT tenant_id FROM app_careers_schools(false)'));
  assert.ok(real.some((s) => s.tenant_id === A.id));
});

test('what the board returns names nothing private', async () => {
  await published(A, A.token, { title: 'Nothing private here' });
  const page = await call('GET', 'careers/jobs?q=nothing+private');
  assert.equal(page.status, 200);
  assert.equal(page.body.total, 1);
  const text = JSON.stringify(page.body);
  for (const forbidden of ['tenantId', 'tenant_id', 'branchId', 'branch_id', 'applicants', A.id, A.branch]) {
    assert.ok(!text.includes(forbidden), `the board names ${forbidden}`);
  }
  const job = await call('GET', `careers/jobs/${page.body.items[0].slug}`);
  assert.ok(!JSON.stringify(job.body).includes(A.id));
  assert.equal(job.body.tenantId, undefined);
});

test('search filters, counts each facet without its own filter, and pages', async () => {
  const tag = `zz${randomUUID().slice(0, 6)}`;
  await published(A, A.token, { title: `${tag} physics`, salaryMax: 90000, role: 'pgt' });
  await published(A, A.token, { title: `${tag} primary`, salaryMax: 50000, role: 'prt', subject: null });
  await published(A, A.token, { title: `${tag} counsellor`, salaryMax: 70000, role: 'counsellor', family: 'support', subject: null });

  const all = await call('GET', `careers/jobs?q=${tag}&limit=2`);
  assert.equal(all.body.total, 3);
  assert.equal(all.body.items.length, 2);
  assert.equal(all.body.nextCursor, 'o2');
  const rest = await call('GET', `careers/jobs?q=${tag}&limit=2&cursor=${all.body.nextCursor}`);
  assert.equal(rest.body.items.length, 1);
  assert.equal(rest.body.nextCursor, null);

  const pgt = await call('GET', `careers/jobs?q=${tag}&role=pgt`);
  assert.equal(pgt.body.total, 1);
  assert.deepEqual(pgt.body.facets.role.map((f) => f.value).sort(), ['counsellor', 'pgt', 'prt'], 'a facet ignores its own filter');

  const best = await call('GET', `careers/jobs?q=${tag}&sort=salary`);
  assert.equal(best.body.items[0].salary.maxMonthly, 90000);
  assert.equal((await call('GET', `careers/jobs?q=${tag}&minSalary=80000`)).body.total, 1);
  assert.equal((await call('GET', 'careers/jobs?role=astronaut')).status, 400);
  assert.equal((await call('GET', 'careers/jobs?tenant=x')).status, 400);
});

const DETAILS = {
  mediums: ['hindi', 'regional'],
  requiredTraining: ['bed', 'ctet_2'],
  campus: 'residential',
  pupils: 'girls',
  perkKeys: ['housing', 'meals', 'pf'],
};

test('a posting’s medium, campus, pupils, required training and perks round-trip and reach the board (S4-API-59)', async () => {
  const draft = await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch, DETAILS) });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  for (const [k, v] of Object.entries(DETAILS)) assert.deepEqual(draft.body[k], v, k);

  const plain = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  assert.deepEqual(
    [plain.mediums, plain.requiredTraining, plain.campus, plain.pupils, plain.perkKeys],
    [['english'], [], 'day', 'co_ed', []],
    'left out, they take the defaults',
  );

  const changed = await call('PUT', `careers/postings/${draft.body.id}`, {
    bearer: A.token,
    body: POSTING(A.branch, { ...DETAILS, title: draft.body.title, mediums: ['english'], campus: 'day_boarding', pupils: 'boys', perkKeys: [], requiredTraining: [] }),
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.deepEqual([changed.body.mediums, changed.body.campus, changed.body.pupils, changed.body.perkKeys, changed.body.requiredTraining], [['english'], 'day_boarding', 'boys', [], []]);
  assert.equal((await call('GET', `careers/postings/${draft.body.id}`, { bearer: A.token })).body.pupils, 'boys');

  const live = await published(A, A.token, DETAILS);
  const job = (await call('GET', `careers/jobs/${live.slug}`)).body;
  for (const [k, v] of Object.entries(DETAILS)) assert.deepEqual(job[k], v, `job page ${k}`);
  const listed = (await call('GET', `careers/jobs?q=${encodeURIComponent(live.title)}`)).body.items.find((i) => i.id === live.id);
  for (const [k, v] of Object.entries(DETAILS)) assert.deepEqual(listed[k], v, `board ${k}`);
});

test('a bad medium, campus, pupils, training or perk is refused on save and on search (S4-API-59)', async () => {
  const bad = [
    { mediums: [] },
    { mediums: ['english', 'hindi', 'regional', 'english'] },
    { mediums: ['klingon'] },
    { requiredTraining: ['wizardry'] },
    { campus: 'boarding' },
    { pupils: 'mixed' },
    { perkKeys: ['yacht'] },
  ];
  for (const over of bad) {
    const r = await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch, over) });
    assert.equal(r.status, 400, JSON.stringify(over));
  }
  for (const q of ['medium=klingon', 'campus=boarding', 'pupils=mixed', 'perk=yacht', 'posted=2', 'urgent=false', 'urgent=1']) {
    assert.equal((await call('GET', `careers/jobs?${q}`)).status, 400, q);
  }
});

test('each new filter narrows, and each facet counts without its own filter (S4-API-59)', async () => {
  const tag = `zy${randomUUID().slice(0, 6)}`;
  await published(A, A.token, { title: `${tag} a`, ...DETAILS, urgent: true });
  await published(A, A.token, { title: `${tag} b`, mediums: ['english'], campus: 'day', pupils: 'co_ed', perkKeys: ['pf'] });
  await published(A, A.token, { title: `${tag} c`, mediums: ['english', 'hindi'], campus: 'day_boarding', pupils: 'boys', perkKeys: ['meals', 'pf'], urgent: true });
  const get = async (q = '') => (await call('GET', `careers/jobs?q=${tag}${q}`)).body;
  const counts = (facet) => Object.fromEntries(facet.map((f) => [f.value, f.count]));

  assert.equal((await get()).total, 3);
  assert.equal((await get('&medium=hindi')).total, 2);
  assert.equal((await get('&medium=regional')).total, 1);
  assert.equal((await get('&campus=residential')).total, 1);
  assert.equal((await get('&pupils=boys')).total, 1);
  assert.equal((await get('&perk=pf')).total, 3);
  assert.equal((await get('&perk=housing')).total, 1);
  assert.equal((await get('&urgent=true')).total, 2);
  assert.equal((await get('&posted=1')).total, 3);
  assert.equal((await get('&medium=hindi&perk=pf&urgent=true')).total, 2);

  assert.deepEqual(counts((await get('&medium=hindi')).facets.medium), { english: 2, hindi: 2, regional: 1 }, 'medium ignores its own filter');
  assert.deepEqual(counts((await get('&campus=residential')).facets.campus), { day: 1, day_boarding: 1, residential: 1 });
  assert.deepEqual(counts((await get('&pupils=boys')).facets.pupils), { boys: 1, co_ed: 1, girls: 1 });
  assert.deepEqual(counts((await get('&perk=housing')).facets.perk), { housing: 1, meals: 2, pf: 3 });
  assert.equal((await get('&urgent=true')).facets.urgent, 2, 'urgent ignores its own filter');
  assert.equal((await get('&medium=regional')).facets.urgent, 1, 'but not the others');
  assert.equal((await get('&campus=day')).facets.medium.find((f) => f.value === 'hindi'), undefined, 'the others narrow it');
  assert.deepEqual(counts((await get('&posted=1')).facets.posted), { 1: 3, 7: 3, 30: 3 });
});

test('posted within reads the publish time (S4-API-59)', async () => {
  const tag = `zx${randomUUID().slice(0, 6)}`;
  const fresh = await published(A, A.token, { title: `${tag} fresh` });
  const week = await published(A, A.token, { title: `${tag} week` });
  const old = await published(A, A.token, { title: `${tag} old` });
  const age = (id, days) => owner.query(`UPDATE careers_posting SET published_at = now() - ($2::int * interval '1 day') - interval '1 hour' WHERE id = $1`, [id, days]);
  await age(week.id, 5);
  await age(old.id, 20);
  const get = async (q) => (await call('GET', `careers/jobs?q=${tag}${q}`)).body;
  assert.deepEqual((await get('&posted=1')).items.map((i) => i.id), [fresh.id]);
  assert.equal((await get('&posted=7')).total, 2);
  assert.equal((await get('&posted=30')).total, 3);
  assert.deepEqual((await get('&posted=7')).facets.posted.map((f) => [f.value, f.count]), [['1', 1], ['7', 2], ['30', 3]], 'posted ignores its own filter');
});

test('the board search counts against a pinned now, and a summary carries the details (S4-API-59)', async () => {
  const { searchJobs, summaryOf } = await import('../dist/careers/careers-board.js');
  const NOW = Date.parse('2026-11-08T12:00:00Z');
  const job = (id, hoursAgo, over = {}) => ({
    id, slug: id, title: id, role: 'pgt', family: 'teaching', subject: null, level: null,
    school: { slug: 's', name: 'S', city: 'Pune', state: 'MH', board: 'cbse', crest: { initials: 'S', palette: 0 } },
    type: 'full_time', salary: { minMonthly: 1, maxMonthly: 2 }, experience: { minYears: 0, maxYears: null }, openings: 1,
    postedAt: new Date(NOW - hoursAgo * 3600_000).toISOString(), closesAt: null, perks: [], urgent: false,
    mediums: ['english'], requiredTraining: ['bed'], campus: 'day', pupils: 'co_ed', perkKeys: ['pf'],
    summary: '', about: [], responsibilities: [], requirements: [], benefits: [], hours: '', startDate: '', questions: [], ...over,
  });
  const jobs = [job('a', 23), job('b', 25), job('c', 24 * 8), job('d', 24 * 31)];
  const ids = (f) => searchJobs(jobs, f, 20, NOW).items.map((i) => i.id).sort();
  assert.deepEqual(ids({ posted: '1' }), ['a']);
  assert.deepEqual(ids({ posted: '7' }), ['a', 'b']);
  assert.deepEqual(ids({ posted: '30' }), ['a', 'b', 'c']);
  assert.deepEqual(searchJobs(jobs, {}, 20, NOW).facets.posted, [{ value: '1', count: 1 }, { value: '7', count: 2 }, { value: '30', count: 3 }]);
  const s = summaryOf(jobs[0]);
  assert.deepEqual([s.mediums, s.requiredTraining, s.campus, s.pupils, s.perkKeys], [['english'], ['bed'], 'day', 'co_ed', ['pf']]);
});

test('the definer returns the new columns and never a draft; the database refuses unknown values (S4-API-59)', async () => {
  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch, DETAILS) })).body;
  const live = await published(A, A.token, DETAILS);
  await asTenant(open.id, async (db) => {
    const rows = (await db.query('SELECT * FROM app_careers_open_postings(true)')).rows;
    assert.ok(!rows.some((r) => r.id === draft.id), 'never a draft');
    const mine = rows.find((r) => r.id === live.id);
    assert.deepEqual(
      [mine.mediums, mine.required_training, mine.campus_kind, mine.pupils, mine.perk_keys],
      [DETAILS.mediums, DETAILS.requiredTraining, DETAILS.campus, DETAILS.pupils, DETAILS.perkKeys],
    );
  });

  const refused = async (column, value) => {
    await assert.rejects(owner.query(`UPDATE careers_posting SET ${column} = $2 WHERE id = $1`, [draft.id, value]), (e) => e.code === '23514', `${column} = ${value}`);
  };
  await refused('perk_keys', ['yacht']);
  await refused('pupils', 'mixed');
  await refused('campus_kind', 'boarding');
  await refused('mediums', []);
  await refused('mediums', ['english', 'hindi', 'regional', 'english']);
  await refused('mediums', ['klingon']);
  await refused('required_training', ['wizardry']);
});

test('a posting made before the details existed reads with the defaults (S4-API-59)', async () => {
  const slug = `old-posting-${randomUUID().slice(0, 6)}`;
  const { rows } = await owner.query(
    `INSERT INTO careers_posting (tenant_id, branch_id, slug, status, title, role, family, job_type, salary_min, salary_max, published_at)
     VALUES ($1, $2, $3, 'published', 'Old PGT', 'pgt', 'teaching', 'full_time', 40000, 50000, now()) RETURNING id`,
    [A.id, A.branch, slug],
  );
  const job = (await call('GET', `careers/jobs/${slug}`)).body;
  assert.deepEqual([job.mediums, job.requiredTraining, job.campus, job.pupils, job.perkKeys], [['english'], [], 'day', 'co_ed', []]);
  assert.equal((await call('GET', `careers/postings/${rows[0].id}`, { bearer: A.token })).body.campus, 'day');
});

test('a school page and the stats read the network', async () => {
  await call('PUT', 'careers/school-profile', {
    bearer: A.token,
    body: { tagline: 'Learning by doing', about: ['We teach.'], founded: 1999, students: 800, staff: 60, classes: 'I-XII', address: 'Pune', state: 'Maharashtra', facts: [{ label: 'Ratio', value: '1:13' }] },
  });
  const school = await call('GET', `careers/schools/${A.slug}`);
  assert.equal(school.status, 200);
  assert.equal(school.body.tagline, 'Learning by doing');
  assert.equal(school.body.state, 'Maharashtra');
  assert.ok(school.body.jobs.length > 0);
  assert.equal(school.body.tenant_id, undefined);

  const list = await call('GET', 'careers/schools');
  assert.ok(list.body.items.some((s) => s.slug === A.slug && s.openJobs > 0));
  assert.ok(!list.body.items.some((s) => s.slug === C.slug));
  assert.ok((await call('GET', 'careers/stats')).body.openJobs > 0);
});

// ------------------------------------------------------------------ sign-in

test('an adult confirmation is required, before the code is spent', async () => {
  const phone = '+919700000050';
  await call('POST', 'careers/auth/otp', { body: { phone } });
  const code = LoggingOtpSender.lastCodeFor(phone);
  assert.equal((await call('POST', 'careers/auth/signin', { body: { phone, code, adultConfirmed: false } })).status, 422);
  assert.equal((await call('POST', 'careers/auth/signin', { body: { phone, code } })).status, 400);
  assert.equal((await call('POST', 'careers/auth/signin', { body: { phone, code, adultConfirmed: true } })).status, 200, 'the code was not spent');
});

test('a wrong code signs nobody in and makes nobody', async () => {
  const phone = '+919700000051';
  await call('POST', 'careers/auth/otp', { body: { phone } });
  const r = await call('POST', 'careers/auth/signin', { body: { phone, code: '000000', adultConfirmed: true } });
  assert.equal(r.status, 401);
  const { rows } = await owner.query('SELECT 1 FROM app_user WHERE phone = $1', [phone]);
  assert.equal(rows.length, 0);
});

test('a candidate is the same account as the LMS, in the open tenant and not the platform', async () => {
  const person = await candidate({ profile: false });
  assert.equal(person.created, true);
  const { rows } = await owner.query('SELECT id, tenant_id FROM app_user WHERE phone = $1', [person.phone]);
  assert.equal(rows[0].tenant_id, open.id);

  await call('POST', 'open/signup/otp', { body: { phone: person.phone } });
  const lms = await call('POST', 'open/signup', {
    body: { phone: person.phone, code: LoggingOtpSender.lastCodeFor(person.phone), fullName: 'Someone Else', adultConfirmed: true },
  });
  assert.equal(lms.status, 200, JSON.stringify(lms.body));
  assert.equal(lms.body.created, false, 'signing up to the LMS found the same person');

  // And the other way about: an LMS account's name is kept by a careers sign-in.
  const count = await owner.query('SELECT count(*)::int AS n FROM app_user WHERE phone = $1', [person.phone]);
  assert.equal(count.rows[0].n, 1);
});

test('an existing LMS account keeps its name when it signs in to careers', async () => {
  const phone = '+919700000052';
  await call('POST', 'open/signup/otp', { body: { phone } });
  await call('POST', 'open/signup', { body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: 'Lata Menon', adultConfirmed: true } });
  await call('POST', 'careers/auth/otp', { body: { phone } });
  const r = await call('POST', 'careers/auth/signin', { body: { phone, code: LoggingOtpSender.lastCodeFor(phone), adultConfirmed: true } });
  assert.equal(r.body.created, false);
  assert.equal((await call('GET', 'careers/me', { bearer: r.body.accessToken })).body.fullName, 'Lata Menon');
});

test('sign-in methods say what this server offers', async () => {
  const r = await call('GET', 'careers/auth/methods');
  assert.equal(r.body.phone, true);
  assert.equal(typeof r.body.google, 'boolean');
  assert.equal(r.body.password, r.body.google, 'email and password rides on Firebase, as Google does');
  assert.equal(r.body.emailLink, undefined, 'the careers site offers no email link (S4-PUB-37)');
});

// -------------------------------------------------------------- who may call

test('nothing of a candidate’s answers without a token', async () => {
  for (const path of ['careers/me', 'careers/me/applications', 'careers/postings', 'careers/school-profile']) {
    assert.equal((await call('GET', path)).status, 401, path);
  }
});

test('a school’s token is refused on a candidate’s routes, whatever its roles', async () => {
  assert.equal((await call('GET', 'careers/me', { bearer: A.token })).status, 403);
  assert.equal((await call('PUT', 'careers/me/profile', { bearer: A.token, body: PROFILE('A Head') })).status, 403);
  const posting = await published(A, A.token);
  assert.equal((await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: A.token, body: APPLY() })).status, 403);
});

test('a candidate’s token is refused on a school’s routes', async () => {
  const person = await candidate();
  assert.equal((await call('GET', 'careers/postings', { bearer: person.token })).status, 403);
  assert.equal((await call('POST', 'careers/postings', { bearer: person.token, body: POSTING(A.branch) })).status, 403);
});

test('reading postings needs the module, and writing needs W', async () => {
  const reader = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'A Reader', 'reader@bravo.example', 'active') RETURNING id`,
    [B.id],
  );
  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  await new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), { send: () => Promise.resolve() }).setPassword(B.id, reader.rows[0].id, PASSWORD);
  const role = await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'hod', 'HOD') RETURNING id", [B.id]);
  await owner.query(`INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'careers', 'R')`, [B.id, role.rows[0].id]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [B.id, reader.rows[0].id, role.rows[0].id]);
  const token = await staffSignIn(B, 'reader@bravo.example');

  assert.equal((await call('GET', 'careers/postings', { bearer: token })).status, 200);
  assert.equal((await call('POST', 'careers/postings', { bearer: token, body: POSTING(B.branch) })).status, 403);

  // A reader opens an application and it stays as it was: a look that cannot act is not "viewed".
  const posting = await published(B, B.token);
  const person = await candidate();
  const made = await applied(person, posting);
  assert.equal((await call('GET', `careers/applications/${made.id}`, { bearer: token })).body.status, 'submitted');
  assert.equal((await call('PATCH', `careers/applications/${made.id}`, { bearer: token, body: { status: 'shortlisted' } })).status, 403);
});

test('a grant at one campus reaches that campus’s postings and no other', async () => {
  const main = await published(A, A.token);
  const north = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch2) })).body;

  const list = await call('GET', 'careers/postings', { bearer: A.northToken });
  const ids = list.body.items.map((p) => p.id);
  assert.ok(ids.includes(north.id));
  assert.ok(!ids.includes(main.id));

  assert.equal((await call('GET', `careers/postings/${main.id}`, { bearer: A.northToken })).status, 403);
  assert.equal((await call('POST', 'careers/postings', { bearer: A.northToken, body: POSTING(A.branch) })).status, 403);
  assert.equal((await call('GET', `careers/postings/${main.id}/applications`, { bearer: A.northToken })).status, 403);
});

// ------------------------------------------------------------- the isolation

test('another school sees none of a posting, an application or a resume', async () => {
  const posting = await published(A, A.token);
  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  const person = await candidate();
  const made = await applied(person, posting);

  for (const [method, path] of [
    ['GET', `careers/postings/${posting.id}`],
    ['GET', `careers/postings/${draft.id}`],
    ['GET', `careers/postings/${posting.id}/applications`],
    ['GET', `careers/applications/${made.id}`],
    ['GET', `careers/applications/${made.id}/resume`],
    ['POST', `careers/postings/${posting.id}/close`],
  ]) {
    assert.equal((await call(method, path, { bearer: B.token })).status, 403, path);
  }
  assert.equal((await call('PATCH', `careers/applications/${made.id}`, { bearer: B.token, body: { status: 'hired' } })).status, 403);
  const list = (await call('GET', 'careers/postings', { bearer: B.token })).body.items.map((p) => p.id);
  assert.ok(!list.includes(posting.id) && !list.includes(draft.id));
});

test('row level security: a school sees zero candidates, and another school’s rows are zero', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);

  await asTenant(B.id, async (db) => {
    for (const table of ['careers_candidate']) {
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0, table);
    }
    assert.equal((await db.query('SELECT 1 FROM careers_posting WHERE id = $1', [posting.id])).rows.length, 0);
    assert.equal((await db.query('SELECT 1 FROM careers_application WHERE id = $1', [made.id])).rows.length, 0);
    assert.equal((await db.query('SELECT 1 FROM careers_application_step WHERE application_id = $1', [made.id])).rows.length, 0);
  });

  await asTenant(A.id, async (db) => {
    assert.equal((await db.query('SELECT count(*)::int AS n FROM careers_candidate')).rows[0].n, 0, 'the school applied to reads no profile either');
    assert.equal((await db.query('SELECT 1 FROM careers_application WHERE id = $1', [made.id])).rows.length, 1);
  });

  // No tenant means no rows.
  await appDb.query('BEGIN');
  try {
    for (const table of ['careers_candidate', 'careers_posting', 'careers_application', 'careers_application_step', 'careers_school_profile']) {
      assert.equal((await appDb.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0, table);
    }
  } finally {
    await appDb.query('ROLLBACK');
  }

  // The open tenant sees applications, never a school's draft postings.
  await asTenant(open.id, async (db) => {
    assert.equal((await db.query('SELECT count(*)::int AS n FROM careers_posting')).rows[0].n, 0);
  });
});

test('the application guard holds at the database, whatever the service does', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);

  const refused = (promise, code) => assert.rejects(promise, (e) => e.code === code, `expected ${code}`);

  // A candidate cannot move their own application along.
  await asTenant(open.id, (db) =>
    refused(db.query(`UPDATE careers_application SET status = 'hired' WHERE id = $1`, [made.id]), '42501'),
  );
  await asTenant(open.id, (db) =>
    refused(db.query(`UPDATE careers_application SET status_note = 'I am great' WHERE id = $1`, [made.id]), '42501'),
  );
  // A school cannot withdraw for somebody.
  await asTenant(A.id, (db) =>
    refused(db.query(`UPDATE careers_application SET status = 'withdrawn' WHERE id = $1`, [made.id]), '42501'),
  );
  // What was sent never changes, for either side.
  await asTenant(A.id, (db) =>
    refused(db.query(`UPDATE careers_application SET applicant_name = 'Forged' WHERE id = $1`, [made.id]), '23514'),
  );
  await asTenant(open.id, (db) =>
    refused(db.query(`UPDATE careers_application SET cover_note = 'Forged' WHERE id = $1`, [made.id]), '23514'),
  );
  // A school cannot file an application.
  await asTenant(A.id, (db) =>
    refused(
      db.query(
        `INSERT INTO careers_application
           (tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, idempotency_key, applicant_name, job)
         SELECT tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, 'forged-key-1', 'Forged', job
           FROM careers_application WHERE id = $1`,
        [made.id],
      ),
      '42501',
    ),
  );
  // Nor can anybody delete one, or the timeline.
  await asTenant(A.id, (db) => refused(db.query('DELETE FROM careers_application WHERE id = $1', [made.id]), '42501'));
  await asTenant(open.id, (db) => refused(db.query('DELETE FROM careers_application_step WHERE application_id = $1', [made.id]), '42501'));
  await asTenant(open.id, (db) => refused(db.query('UPDATE careers_application_step SET note = $2 WHERE application_id = $1', [made.id, 'x']), '42501'));
});

test('the candidate’s reads name only their own, inside the shared open tenant', async () => {
  const posting = await published(A, A.token);
  const one = await candidate();
  const two = await candidate({ name: 'Another Person' });
  const mine = await applied(one, posting);

  assert.equal((await call('GET', 'careers/me/applications', { bearer: two.token })).body.items.length, 0);
  assert.equal((await call('POST', `careers/me/applications/${mine.id}/withdraw`, { bearer: two.token })).status, 404);
  assert.equal((await call('GET', 'careers/me', { bearer: two.token })).body.fullName, 'Another Person');
  assert.equal((await call('GET', 'careers/me/applications', { bearer: one.token })).body.items[0].status, 'submitted');
});

// --------------------------------------------------------------- applying

test('applying needs a finished profile', async () => {
  const posting = await published(A, A.token);
  const person = await candidate({ profile: false });
  const r = await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() });
  assert.equal(r.status, 422);
  assert.equal(r.body.reason, 'profile_incomplete');
  assert.equal((await call('GET', 'careers/me', { bearer: person.token })).body.fullName, '', 'the placeholder name is never shown');
});

test('the same key twice is one application; a new key on the same job is a conflict', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const key = randomUUID();
  const first = await applied(person, posting, { idempotencyKey: key });

  const again = await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY({ idempotencyKey: key }) });
  assert.equal(again.status, 201);
  assert.equal(again.body.id, first.id);
  assert.equal(again.body.replayed, true);

  const other = await call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() });
  assert.equal(other.status, 409);
  assert.equal(other.body.applicationId, first.id);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM careers_application WHERE posting_id = $1', [posting.id]);
  assert.equal(rows[0].n, 1);
});

test('a job’s own questions are held to, and answers it did not ask are dropped', async () => {
  const posting = await published(A, A.token, {
    questions: [
      { id: 'board', label: 'Which board?', kind: 'choice', options: ['CBSE', 'ICSE'], required: true },
      { id: 'why', label: 'Why us?', kind: 'text', required: false },
    ],
  });
  const person = await candidate();
  const post = (answers) => call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY({ answers }) });
  assert.equal((await post({})).status, 422);
  assert.equal((await post({ board: 'IB' })).status, 422);

  const ok = await post({ board: 'CBSE', extra: 'smuggled' });
  assert.equal(ok.status, 201);
  const seen = await call('GET', `careers/applications/${ok.body.id}`, { bearer: A.token });
  assert.deepEqual(seen.body.answers, { board: 'CBSE' });
});

test('a school reads what was sent; a later profile edit does not reach it', async () => {
  const posting = await published(A, A.token);
  const person = await candidate({ name: 'Original Name' });
  const made = await applied(person, posting);

  await call('PUT', 'careers/me/profile', { bearer: person.token, body: PROFILE('Changed Name') });

  const seen = await call('GET', `careers/applications/${made.id}`, { bearer: A.token });
  assert.equal(seen.body.fullName, 'Original Name');
  assert.equal(seen.body.phone, person.phone);
  assert.equal(seen.body.candidateId, undefined, 'a school is given no candidate id');
  assert.equal(seen.body.candidate_id, undefined);

  // Opening it told the candidate somebody looked, once.
  assert.equal(seen.body.status, 'viewed');
  await call('GET', `careers/applications/${made.id}`, { bearer: A.token });
  const timeline = (await call('GET', 'careers/me/applications', { bearer: person.token })).body.items[0].timeline.map((s) => s.status);
  assert.deepEqual(timeline, ['submitted', 'viewed']);
});

// ------------------------------------------------- a profile in entries (S4-API-58)

test('experience is counted from the jobs, an overlap once, and the current job names the school', async () => {
  const person = await candidate({ profile: false });
  const saved = await call('PUT', 'careers/me/profile', {
    bearer: person.token,
    body: PROFILE('Entries Person', {
      experience: [
        JOB({ school: 'Old School', current: false, from: '2010-06', to: '2014-05' }),
        // Weekend coaching overlapping the first job: those months count once.
        JOB({ school: 'Coaching Centre', type: 'part_time', current: false, from: '2012-01', to: '2015-05' }),
        JOB({ school: 'Now School', title: 'HOD Science', from: '2015-06', to: null, current: true }),
      ],
      training: [TRAINING(), TRAINING({ kind: 'ctet_2', name: '', year: 2019 }), TRAINING({ kind: 'state_tet', name: 'MAHA TET Paper II', year: null, pursuing: true })],
      education: [DEGREE({ level: 'bachelor', degree: 'B.Sc.', year: 2014 }), DEGREE()],
    }),
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const now = new Date();
  const months = (now.getUTCFullYear() * 12 + now.getUTCMonth()) - (2010 * 12 + 5) + 1;
  assert.equal(saved.body.experienceYears, Math.min(50, Math.floor(months / 12)), 'June 2010 to now, without counting 2012-2014 twice');
  assert.equal(saved.body.currentSchool, 'Now School');
  assert.equal(saved.body.currentTitle, 'HOD Science');
  assert.equal(saved.body.highestEducation, 'master');
  assert.deepEqual(saved.body.trainingKinds, ['bed', 'ctet_2'], 'a test still being taken is not counted as held');
  assert.equal(saved.body.experience.length, 3);
  assert.ok(saved.body.qualifications.includes('M.Sc. (Physics), Fergusson College, 2016'));
});

test('only one job is current, a past job has an end, and months run forwards', async () => {
  const person = await candidate({ profile: false });
  const save = (experience) => call('PUT', 'careers/me/profile', { bearer: person.token, body: PROFILE('Rules Person', { experience }) });

  const two = await save([JOB(), JOB({ school: 'Second' })]);
  assert.equal(two.status, 422);
  assert.equal(two.body.field, 'experience.1');

  assert.equal((await save([JOB({ current: false, to: null })])).status, 422, 'a past job needs its end month');
  assert.equal((await save([JOB({ current: true, to: '2020-01' })])).status, 422, 'a current job has no end');
  assert.equal((await save([JOB({ current: false, from: '2020-06', to: '2019-01' })])).status, 422);
  assert.equal((await save([JOB({ from: `${new Date().getUTCFullYear() + 1}-01` })])).status, 422, 'not in the future');
  assert.equal((await save([JOB({ from: '2020-13' })])).status, 400, 'not a month');
  assert.equal((await save([])).status, 200, 'a fresher has no jobs');
  assert.equal((await call('GET', 'careers/me', { bearer: person.token })).body.experienceYears, 0);
});

test('the database holds one current job too', async () => {
  const person = await candidate({ name: 'Database Rule' });
  const { rows } = await owner.query(
    `SELECT c.id FROM careers_candidate c JOIN app_user u ON u.id = c.user_id
      WHERE u.phone = $1 AND c.experience @> '[{"current": true}]'`,
    [person.phone],
  );
  assert.ok(rows[0], 'the profile has a current job');
  await assert.rejects(
    owner.query(`UPDATE careers_candidate SET experience = experience || '[{"current": true}]'::jsonb WHERE id = $1`, [rows[0].id]),
    /careers_candidate_one_current/,
  );
});

test('a state TET names its state, a completed course has a year, and a candidate is an adult', async () => {
  const person = await candidate({ profile: false });
  const save = (over) => call('PUT', 'careers/me/profile', { bearer: person.token, body: PROFILE('Checks Person', over) });

  const tet = await save({ training: [TRAINING({ kind: 'state_tet', name: '' })] });
  assert.equal(tet.status, 422);
  assert.equal(tet.body.field, 'training.0.name');

  const undated = await save({ education: [DEGREE({ year: null })] });
  assert.equal(undated.status, 422);
  assert.equal(undated.body.field, 'education.0.year');
  assert.equal((await save({ education: [DEGREE({ year: null, pursuing: true })] })).status, 200, 'pursuing needs no year');

  const young = new Date();
  young.setUTCFullYear(young.getUTCFullYear() - 17);
  const minor = await save({ dateOfBirth: young.toISOString().slice(0, 10) });
  assert.equal(minor.status, 422);
  assert.equal(minor.body.field, 'dateOfBirth');
  assert.equal((await save({ dateOfBirth: '1990-02-30' })).status, 422, 'no such day');
  assert.equal((await save({ gender: 'unknown' })).status, 400);
  assert.equal((await save({ preferences: { roles: ['astronaut'], jobTypes: [], cities: [], willingToRelocate: true } })).status, 400);

  const ok = await save({ gender: 'female', dateOfBirth: '1990-02-28' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.dateOfBirth, '1990-02-28', 'a date, not a moment in some time zone');
  assert.equal(ok.body.gender, 'female');
});

test('the school reads each entry as it was sent, gender and birth date with them', async () => {
  const posting = await published(A, A.token);
  const person = await candidate({ profile: false });
  await call('PUT', 'careers/me/profile', {
    bearer: person.token,
    body: PROFILE('Sent Entries', {
      gender: 'male',
      dateOfBirth: '1988-07-15',
      currentMonthly: 45000,
      preferences: { roles: ['pgt'], jobTypes: ['full_time'], cities: ['Pune', 'Mumbai'], willingToRelocate: true },
    }),
  });
  const made = await applied(person, posting);
  await call('PUT', 'careers/me/profile', { bearer: person.token, body: PROFILE('Sent Entries', { experience: [], training: [] }) });

  const seen = (await call('GET', `careers/applications/${made.id}`, { bearer: A.token })).body;
  assert.equal(seen.experience.length, 1, 'a later edit does not reach the school');
  assert.equal(seen.currentSchool, 'Pune Public School');
  assert.deepEqual(seen.trainingKinds, ['bed']);
  assert.equal(seen.highestEducation, 'master');
  assert.equal(seen.education[0].university, 'Savitribai Phule Pune University');
  assert.equal(seen.gender, 'male');
  assert.equal(seen.dateOfBirth, '1988-07-15');
  assert.equal(seen.currentMonthly, 45000);
  assert.deepEqual(seen.preferredCities, ['Pune', 'Mumbai']);
  assert.equal(seen.willingToRelocate, true);
  assert.deepEqual(seen.languages, ['English', 'Marathi']);

  // And at the database: what was sent does not change.
  await assert.rejects(
    owner.query("UPDATE careers_application SET applicant_training_kinds = '{ctet_1}' WHERE id = $1", [made.id]),
    /does not change|Not permitted/,
  );
});

test('the old free-text qualifications became education entries', async () => {
  const person = await candidate({ name: 'Old Text' });
  const { rows } = await owner.query(
    `UPDATE careers_candidate SET education = '[]'::jsonb, qualifications = '{"B.A. English","B.Ed."}'
      WHERE user_id = (SELECT id FROM app_user WHERE phone = $1) RETURNING id`,
    [person.phone],
  );
  // The migration's own statement, run again on this row.
  const sql = (await import('node:fs')).readFileSync(join(MIGRATIONS, '0273_careers_profile_entries.sql'), 'utf8');
  const update = sql.slice(sql.indexOf('UPDATE careers_candidate c'), sql.indexOf('WHERE cardinality(c.qualifications) > 0;'));
  await owner.query(`${update} WHERE c.id = $1`, [rows[0].id]);
  const me = (await call('GET', 'careers/me', { bearer: person.token })).body;
  assert.deepEqual(me.education.map((e) => [e.level, e.degree]), [['other', 'B.A. English'], ['other', 'B.Ed.']]);
});

test('a candidate still sees what they applied to after it closes', async () => {
  const posting = await published(A, A.token, { title: 'A job that will close' });
  const person = await candidate();
  await applied(person, posting);
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });
  const items = (await call('GET', 'careers/me/applications', { bearer: person.token })).body.items;
  assert.equal(items[0].job.title, 'A job that will close');
  assert.equal(items[0].job.salary.maxMonthly, 62000);
  assert.equal(items[0].job.tenantId, undefined);
});

// --------------------------------------------------------------- the pipeline

test('a school moves an applicant, and the candidate sees each step with its note', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);
  const move = (body) => call('PATCH', `careers/applications/${made.id}`, { bearer: A.token, body });

  assert.equal((await move({ status: 'interview' })).status, 422, 'an interview needs a date');
  assert.equal((await move({ status: 'withdrawn' })).status, 400, 'not one of a school’s moves');
  assert.equal((await move({ status: 'shortlisted', note: 'Strong physics' })).status, 200);
  const at = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal((await move({ status: 'interview', interviewAt: at })).body.interviewAt, at);
  assert.equal((await move({ status: 'offered' })).status, 200);
  assert.equal((await move({ status: 'hired' })).status, 200);
  assert.equal((await move({ status: 'not_selected' })).status, 409, 'hired does not move');

  const seen = (await call('GET', 'careers/me/applications', { bearer: person.token })).body.items[0];
  assert.equal(seen.status, 'hired');
  assert.deepEqual(seen.timeline.map((s) => s.status), ['submitted', 'shortlisted', 'interview', 'offered', 'hired']);
  assert.equal(seen.timeline[1].note, 'Strong physics');
});

test('withdrawing frees the place, is idempotent, and is refused past an offer', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);
  const withdraw = (id) => call('POST', `careers/me/applications/${id}/withdraw`, { bearer: person.token });

  assert.equal((await withdraw(made.id)).body.status, 'withdrawn');
  assert.equal((await withdraw(made.id)).status, 200);
  assert.equal((await call('PATCH', `careers/applications/${made.id}`, { bearer: A.token, body: { status: 'shortlisted' } })).status, 409, 'withdrawn does not move');

  const list = (await call('GET', `careers/postings/${posting.id}`, { bearer: A.token })).body;
  assert.equal(list.applicants, 0, 'a withdrawn application is not counted');

  const again = await applied(person, posting);
  assert.notEqual(again.id, made.id);
  await call('PATCH', `careers/applications/${again.id}`, { bearer: A.token, body: { status: 'offered' } });
  assert.equal((await withdraw(again.id)).status, 409);
});

test('a closed posting is not edited, and a posting stays at its campus', async () => {
  const posting = await published(A, A.token);
  const body = POSTING(A.branch, { title: 'Changed' });
  assert.equal((await call('PUT', `careers/postings/${posting.id}`, { bearer: A.token, body })).body.title, 'Changed');
  assert.equal((await call('PUT', `careers/postings/${posting.id}`, { bearer: A.token, body: POSTING(A.branch2) })).status, 409);
  assert.equal((await call('PUT', `careers/postings/${posting.id}`, { bearer: A.token, body: POSTING(A.branch, { salaryMin: 90000, salaryMax: 50000 }) })).status, 422);
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });
  assert.equal((await call('PUT', `careers/postings/${posting.id}`, { bearer: A.token, body })).status, 409);
});

// ---------------------------------------------------------------- the resume

const fileForm = (bytes, name, type) => {
  const form = new FormData();
  form.set('file', new Blob([bytes], { type }), name);
  return form;
};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('a resume is judged by its bytes, and a script in a document is refused', async () => {
  const person = await candidate();
  const upload = (bytes, name, type) => call('POST', 'careers/me/resume', { bearer: person.token, form: fileForm(bytes, name, type) });

  assert.equal((await upload(Buffer.from('<html><script>alert(1)</script></html>'), 'cv.pdf', 'application/pdf')).status, 415);
  assert.equal((await upload(Buffer.from('%PDF-1.4\n/JavaScript (app.alert(1))\n/OpenAction <<>>\n%%EOF'), 'cv.pdf', 'application/pdf')).status, 422);
  assert.equal((await call('POST', 'careers/me/resume', { bearer: person.token })).status, 422);
  assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1, 0x25), 'big.pdf', 'application/pdf')).status, 413);

  const ok = await upload(PDF, '../../my cv.pdf', 'application/pdf');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.resume.fileName, 'my cv.pdf');
});

test('the resume sent reaches that school alone, each download is recorded, and a new one stays with the candidate', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  await call('POST', 'careers/me/resume', { bearer: person.token, form: fileForm(PDF, 'first.pdf', 'application/pdf') });
  const made = await applied(person, posting);

  const newer = Buffer.from('%PDF-1.4\nnewer\n%%EOF\n');
  await call('POST', 'careers/me/resume', { bearer: person.token, form: fileForm(newer, 'second.pdf', 'application/pdf') });

  const got = await call('GET', `careers/applications/${made.id}/resume`, { bearer: A.token });
  assert.equal(got.status, 200);
  assert.equal(got.body, PDF.toString(), 'the resume that went with the application');
  assert.match(got.headers.get('content-disposition'), /^attachment; filename="first\.pdf"/);
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(got.headers.get('cache-control'), 'private, no-store');

  assert.equal((await call('GET', `careers/applications/${made.id}/resume`, { bearer: B.token })).status, 403);
  assert.equal((await call('GET', `careers/applications/${made.id}/resume`)).status, 401);

  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE action = 'careers_application.resume_read' AND entity_id = $1 AND tenant_id = $2`,
    [made.id, A.id],
  );
  assert.equal(rows[0].n, 1);
});

test('an application without a resume has none to download', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);
  assert.equal((await call('GET', `careers/applications/${made.id}/resume`, { bearer: A.token })).status, 404);
});

// ----------------------------------------------------------------- the photo

/** A phone photo: tall, with the photographer's home in its EXIF. */
const PHONE_PHOTO = () =>
  sharp({ create: { width: 900, height: 1200, channels: 3, background: '#3366aa' } })
    .jpeg()
    .withExif({ IFD0: { Artist: 'Ananya at 12 Lake Road', Copyright: 'GPS 13.0827N 80.2707E' } })
    .toBuffer();

const bytesOf = async (path, token) => {
  const response = await fetch(`${base}/v1/${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
};

test('a photo is judged by its bytes and stored as a clean square, with nothing the phone wrote into it', async () => {
  const person = await candidate();
  const upload = (bytes, name, type) => call('POST', 'careers/me/photo', { bearer: person.token, form: fileForm(bytes, name, type) });

  assert.equal((await upload(Buffer.from('<svg onload="alert(1)"/>'), 'me.png', 'image/png')).status, 415);
  assert.equal((await upload(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]), 'me.jpg', 'image/jpeg')).status, 415, 'starts like a JPEG and is not one');
  assert.equal((await call('POST', 'careers/me/photo', { bearer: person.token })).status, 422);
  assert.equal((await upload(Buffer.alloc(8 * 1024 * 1024 + 1, 0xff), 'big.jpg', 'image/jpeg')).status, 413);
  assert.equal((await bytesOf('careers/me/photo', person.token)).status, 404);

  const original = await PHONE_PHOTO();
  assert.ok((await sharp(original).metadata()).exif, 'the test photo does carry EXIF');
  const ok = await upload(original, 'me.jpg', 'application/octet-stream');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.body.photo?.updatedAt);

  const mine = await bytesOf('careers/me/photo', person.token);
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get('content-type'), 'image/jpeg');
  assert.equal(mine.headers.get('cache-control'), 'private, max-age=300');
  const meta = await sharp(mine.bytes).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 600, 600]);
  assert.equal(meta.exif, undefined);
  assert.ok(!mine.bytes.includes('Lake Road') && !mine.bytes.includes('GPS'), 'no trace of the EXIF');
  assert.equal((await bytesOf('careers/me/photo')).status, 401);

  const removed = await call('DELETE', 'careers/me/photo', { bearer: person.token });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.photo, null);
  assert.equal((await bytesOf('careers/me/photo', person.token)).status, 404);
  assert.equal((await call('DELETE', 'careers/me/photo', { bearer: person.token })).status, 200, 'removing twice is one removal');

  const { rows } = await owner.query(
    `SELECT action FROM audit_event WHERE action LIKE 'careers_candidate.photo_%' AND actor_user_id = $1 ORDER BY occurred_at`,
    [ok.body.id],
  );
  assert.deepEqual(rows.map((r) => r.action), ['careers_candidate.photo_added', 'careers_candidate.photo_removed']);
});

test('the photo is live on every application: added after applying it shows, replaced it changes, removed it goes', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);
  assert.equal((await call('GET', `careers/applications/${made.id}`, { bearer: A.token })).body.hasPhoto, false);
  assert.equal((await bytesOf(`careers/applications/${made.id}/photo`, A.token)).status, 404);

  await call('POST', 'careers/me/photo', { bearer: person.token, form: fileForm(await PHONE_PHOTO(), 'me.jpg', 'image/jpeg') });
  const first = await bytesOf('careers/me/photo', person.token);
  assert.equal((await call('GET', `careers/applications/${made.id}`, { bearer: A.token })).body.hasPhoto, true, 'added after applying');
  assert.ok((await bytesOf(`careers/applications/${made.id}/photo`, A.token)).bytes.equals(first.bytes));

  const red = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#cc2222' } }).png().toBuffer();
  await call('POST', 'careers/me/photo', { bearer: person.token, form: fileForm(red, 'new.png', 'image/png') });
  const second = await bytesOf('careers/me/photo', person.token);
  assert.ok(!second.bytes.equals(first.bytes));
  assert.ok((await bytesOf(`careers/applications/${made.id}/photo`, A.token)).bytes.equals(second.bytes), 'the new face');

  assert.equal((await bytesOf(`careers/applications/${made.id}/photo`, B.token)).status, 403);
  assert.equal((await bytesOf(`careers/applications/${made.id}/photo`)).status, 401);

  await call('DELETE', 'careers/me/photo', { bearer: person.token });
  assert.equal((await call('GET', `careers/applications/${made.id}`, { bearer: A.token })).body.hasPhoto, false, 'removed from the school too');
  assert.equal((await bytesOf(`careers/applications/${made.id}/photo`, A.token)).status, 404);
});

test('only the candidate changes the photo on an application, and only to their own file', async () => {
  const posting = await published(A, A.token);
  const person = await candidate();
  const made = await applied(person, posting);
  const { rows } = await owner.query('SELECT candidate_tenant_id FROM careers_application WHERE id = $1', [made.id]);
  const open = rows[0].candidate_tenant_id;

  await assert.rejects(
    asTenant(A.id, (db) => db.query(`UPDATE careers_application SET photo_key = $2, photo_type = 'image/jpeg' WHERE id = $1`, [made.id, `${open}/careers-photo/x/y`])),
    /Only the candidate changes their photo/,
  );
  await assert.rejects(
    asTenant(open, (db) => db.query(`UPDATE careers_application SET photo_key = $2, photo_type = 'image/jpeg' WHERE id = $1`, [made.id, `${A.id}/student-photo/x/y`])),
    /Only the candidate changes their photo/,
  );
  await asTenant(open, (db) => db.query(`UPDATE careers_application SET photo_key = $2, photo_type = 'image/jpeg' WHERE id = $1`, [made.id, `${open}/careers-photo/x/y`]));
  await assert.rejects(
    asTenant(open, (db) => db.query(`UPDATE careers_application SET applicant_name = 'Someone else' WHERE id = $1`, [made.id])),
    /What an applicant sent does not change/,
  );
});

// ----------------------------------------------------------------- the record

test('every mutation is audited in the acting tenant, and a profile is not copied into the trail', async () => {
  const posting = await published(A, A.token);
  const person = await candidate({ name: 'Unmistakable Name' });
  const made = await applied(person, posting);
  await call('PATCH', `careers/applications/${made.id}`, { bearer: A.token, body: { status: 'shortlisted' } });
  await call('POST', `careers/me/applications/${made.id}/withdraw`, { bearer: person.token });
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });

  const actions = async (tenant, entity) =>
    (await owner.query('SELECT action FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 ORDER BY occurred_at, id', [tenant, entity])).rows.map((r) => r.action);
  assert.deepEqual(await actions(A.id, posting.id), ['careers_posting.drafted', 'careers_posting.published', 'careers_posting.closed']);
  assert.deepEqual(await actions(A.id, made.id), ['careers_application.moved']);
  assert.deepEqual(await actions(open.id, made.id), ['careers_application.submitted', 'careers_application.withdrawn']);

  const leak = await owner.query(
    `SELECT action FROM audit_event a WHERE a.action LIKE 'careers%' AND to_jsonb(a)::text LIKE '%Unmistakable Name%'`,
  );
  assert.deepEqual(leak.rows, [], 'a careers audit row carries the candidate’s name');
});

test('the migration gave the open tenant the cell and the preset holds it', async () => {
  const { rows } = await owner.query(
    `SELECT t.modules_enabled ? 'open_careers' AS enabled,
            EXISTS (SELECT 1 FROM role_permission p JOIN role r ON r.id = p.role_id
                     WHERE r.tenant_id = t.id AND r.key = 'open_adult' AND p.module = 'open_careers' AND p.level = 'W') AS held
       FROM tenant t WHERE t.id = $1`,
    [open.id],
  );
  assert.deepEqual(rows[0], { enabled: true, held: true });
  assert.deepEqual((await owner.query(`SELECT app_product_modules('careers') AS m`)).rows[0].m, ['careers']);
});
