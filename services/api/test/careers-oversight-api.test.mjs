import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Our side of the careers network (S4-PLT-04): postings across schools, taking
 * one down, a candidate's report.
 *
 * Mostly refusals. The platform's routes refuse a school, a candidate and nobody;
 * a school sees none of another school's postings; a posting taken down leaves
 * the board and the apply route and the school cannot bring it back; and nothing
 * a school can read says who reported it, or that anybody did.
 *
 * TRUST_PROXY_HOPS is 1 so each call speaks from its own address, and the
 * address-keyed throttle does not spend one test's allowance on another.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_careersplt_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

let addresses = 0;
const address = () => {
  addresses += 1;
  return `203.1.${Math.floor(addresses / 250)}.${(addresses % 250) + 1}`;
};

const call = async (method, path, { bearer, body, from } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': from ?? address(),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

/** A statement as the API runs it: campus_os_app, inside one tenant, in a rolled back transaction. */
async function asTenant(tenantId, run) {
  await appDb.query('BEGIN');
  try {
    if (tenantId) await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await run(appDb);
  } finally {
    await appDb.query('ROLLBACK');
  }
}

async function buildSchool(into, slug, name, auth) {
  into.slug = slug;
  into.name = name;
  into.id = (await owner.query('INSERT INTO tenant (slug, name, city, board) VALUES ($1, $2, $3, $4) RETURNING id', [slug, name, 'Pune', 'cbse'])).rows[0].id;
  into.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [into.id])).rows[0].id;
  const email = `head@${slug}.example`;
  const head = await owner.query(`INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'A Head', $2, 'active') RETURNING id`, [into.id, email]);
  await auth.setPassword(into.id, head.rows[0].id, PASSWORD);
  const role = await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [into.id]);
  await owner.query(`INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'careers', 'W')`, [into.id, role.rows[0].id]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [into.id, head.rows[0].id, role.rows[0].id]);
  into.email = email;
  await owner.query(
    `INSERT INTO tenant_product_change
       (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'careers', true, now() - interval '1 second', 'A test', $4, 'Ops')`,
    [P.id, P.branch, into.id, randomUUID()],
  );
}

async function operator(auth, name, email, roleKey, cells) {
  const u = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [P.id, name, email]);
  await auth.setPassword(P.id, u.rows[0].id, PASSWORD);
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [P.id, roleKey]);
  for (const [module, level] of cells) {
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [P.id, r.rows[0].id, module, level]);
  }
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [P.id, u.rows[0].id, r.rows[0].id]);
  return u.rows[0].id;
}

async function signIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const PROFILE = (fullName) => ({
  fullName,
  headline: 'PGT Physics',
  city: 'Pune',
  subjects: ['Physics'],
  boards: ['cbse'],
  about: 'I teach physics.',
  expectedMonthly: 60000,
  noticeDays: 30,
  education: [],
  training: [],
  experience: [],
  gender: null,
  dateOfBirth: null,
  languages: [],
  skills: [],
  preferences: { roles: [], jobTypes: [], cities: [], willingToRelocate: false },
  currentMonthly: null,
});

let phones = 0;
async function candidate(name = 'Ananya Rao') {
  phones += 1;
  const phone = `+9197${String(10000000 + phones)}`;
  assert.equal((await call('POST', 'careers/auth/otp', { body: { phone } })).status, 202);
  const signedIn = await call('POST', 'careers/auth/signin', { body: { phone, code: LoggingOtpSender.lastCodeFor(phone), adultConfirmed: true } });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  const token = signedIn.body.accessToken;
  assert.equal((await call('PUT', 'careers/me/profile', { bearer: token, body: PROFILE(name) })).status, 200);
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [open.id, phone])).rows[0].id;
  return { phone, token, user, name };
}

let titles = 0;
const POSTING = (branchId, over = {}) => ({
  branchId,
  title: `Oversight PGT ${(titles += 1)}`,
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

async function published(school, over = {}) {
  const made = await call('POST', 'careers/postings', { bearer: school.token, body: POSTING(school.branch, over) });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const out = await call('POST', `careers/postings/${made.body.id}/publish`, { bearer: school.token });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  return out.body;
}

const APPLY = () => ({ coverNote: 'I would like this job.', expectedMonthly: 60000, noticeDays: 30, answers: {}, idempotencyKey: randomUUID() });
const applyTo = (person, posting) => call('POST', `careers/jobs/${posting.slug}/applications`, { bearer: person.token, body: APPLY() });
const reportOf = (person, posting, body = { reason: 'fake_job' }) => call('POST', `careers/jobs/${posting.slug}/reports`, { bearer: person.token, body });
const takeDown = (posting, reason = 'The salary shown is not what the school pays.', bearer = P.mod) =>
  call('POST', `platform/careers/postings/${posting.id}/take-down`, { bearer, body: { reason } });
const liveList = async (query = '') => (await call('GET', `platform/careers/postings?limit=50${query}`, { bearer: P.read })).body;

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

  P.slug = 'platform';
  P.id = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")).rows[0].id;
  P.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'HQ') RETURNING id", [P.id])).rows[0].id;
  open.id = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;

  P.modUser = await operator(auth, 'Moderator Mira', 'mod@campusos.example', 'moderator', [['careers_moderation', 'A']]);
  await operator(auth, 'Reader Rao', 'read@campusos.example', 'reader', [['careers_moderation', 'R']]);
  // The Learn marketplace's moderator: oversight is no longer theirs (S4-API-54).
  await operator(auth, 'Market Meera', 'market@campusos.example', 'market', [['market_moderation', 'A']]);
  await operator(auth, 'Billing Bina', 'billing@campusos.example', 'billing', [['network_review', 'R']]);

  await buildSchool(A, 'greenwood', 'Greenwood High', auth);
  await buildSchool(B, 'riverside', 'Riverside Public', auth);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  P.mod = await signIn('platform', 'mod@campusos.example');
  P.read = await signIn('platform', 'read@campusos.example');
  P.billing = await signIn('platform', 'billing@campusos.example');
  P.market = await signIn('platform', 'market@campusos.example');
  A.token = await signIn(A.slug, A.email);
  B.token = await signIn(B.slug, B.email);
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

// -------------------------------------------------------------- who may call

test('the platform’s routes refuse nobody, a school, a candidate and an operator without the cell', async () => {
  const posting = await published(A);
  const person = await candidate();
  const report = await reportOf(person, posting);
  assert.equal(report.status, 201);
  const routes = [
    ['GET', 'platform/careers/postings'],
    ['POST', `platform/careers/postings/${posting.id}/take-down`, { reason: 'Not permitted' }],
    ['GET', 'platform/careers/reports'],
    ['POST', `platform/careers/reports/${report.body.id}/close`, { outcome: 'dismissed', note: 'Not permitted' }],
  ];
  for (const [method, path, body] of routes) {
    assert.equal((await call(method, path, { body })).status, 401, `${path} with no token`);
    for (const [who, bearer] of [['a school', A.token], ['a candidate', person.token], ['the wrong cell', P.billing], ['market_moderation', P.market]]) {
      assert.equal((await call(method, path, { bearer, body })).status, 403, `${path} as ${who}`);
    }
  }
  // R reads and does not decide.
  assert.equal((await call('GET', 'platform/careers/postings', { bearer: P.read })).status, 200);
  assert.equal((await call('GET', 'platform/careers/reports', { bearer: P.read })).status, 200);
  assert.equal((await takeDown(posting, 'A reader cannot do this', P.read)).status, 403);
  assert.equal((await call('POST', `platform/careers/reports/${report.body.id}/close`, { bearer: P.read, body: { outcome: 'dismissed', note: 'A reader cannot' } })).status, 403);
  assert.equal((await call('GET', `careers/jobs/${posting.slug}`)).status, 200, 'none of those did anything');
});

test('at the database, a school and nobody get nothing from the definers, even as the API connects', async () => {
  const posting = await published(A);
  const person = await candidate();
  await reportOf(person, posting);
  for (const as of [A.id, B.id, open.id, null]) {
    await asTenant(as, async (db) => {
      assert.deepEqual((await db.query("SELECT id FROM app_platform_careers_postings(NULL, 'live', NULL, 50, 0, true)")).rows, [], `postings as ${as}`);
      assert.deepEqual((await db.query('SELECT id FROM app_platform_careers_postings($1, NULL, NULL, 50, 0, true)', [posting.id])).rows, [], `a posting as ${as}`);
      assert.deepEqual((await db.query("SELECT id FROM app_platform_careers_reports(NULL, 'open', 50, 0)")).rows, [], `reports as ${as}`);
    });
  }
  await asTenant(P.id, async (db) => {
    assert.equal((await db.query('SELECT id FROM app_platform_careers_postings($1, NULL, NULL, 50, 0, true)', [posting.id])).rows.length, 1);
  });
});

// ---------------------------------------------------------- across the schools

test('every live posting across schools, with its school and applicant count, searched and paged', async () => {
  const tag = `zz${randomUUID().slice(0, 6)}`;
  const mine = await published(A, { title: `${tag} physics` });
  const theirs = await published(B, { title: `${tag} chemistry`, subject: 'Chemistry' });
  await published(B, { title: `${tag} maths`, subject: 'Maths' });
  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch, { title: `${tag} draft` }) })).body;
  const closed = await published(A, { title: `${tag} closed` });
  await call('POST', `careers/postings/${closed.id}/close`, { bearer: A.token });

  const withdrawn = await candidate('Withdrawn Person');
  const made = await applyTo(withdrawn, mine);
  await applyTo(await candidate('Another Person'), mine);
  await call('POST', `careers/me/applications/${made.body.id}/withdraw`, { bearer: withdrawn.token });

  const all = await liveList(`&q=${tag}`);
  assert.equal(all.total, 3, 'neither a draft nor a closed posting is live');
  const ids = all.items.map((p) => p.id);
  assert.ok(ids.includes(mine.id) && ids.includes(theirs.id));
  assert.ok(!ids.includes(draft.id) && !ids.includes(closed.id));

  const row = all.items.find((p) => p.id === mine.id);
  assert.deepEqual(row.school, { id: A.id, slug: A.slug, name: A.name, city: 'Pune' });
  assert.equal(row.applicants, 1, 'a withdrawn application is not counted');
  assert.equal(row.onBoard, true);
  assert.equal(row.takenDown, null);
  assert.equal(all.items.find((p) => p.id === theirs.id).school.name, B.name);
  assert.ok(!JSON.stringify(all).includes('Another Person'), 'a count, not the people');

  const bySchool = await liveList(`&q=${tag}+riverside`);
  assert.equal(bySchool.total, 2);
  assert.equal((await liveList('&q=nothing+matches+this')).total, 0);
  assert.equal((await liveList(`&q=${encodeURIComponent('%_%')}`)).total, 0, 'a search is words, not a pattern');

  const first = await call('GET', `platform/careers/postings?q=${tag}&limit=2`, { bearer: P.read });
  assert.equal(first.body.items.length, 2);
  assert.equal(first.body.total, 3);
  assert.equal(first.body.nextCursor, 'o2');
  const rest = await call('GET', `platform/careers/postings?q=${tag}&limit=2&cursor=o2`, { bearer: P.read });
  assert.equal(rest.body.items.length, 1);
  assert.equal(rest.body.nextCursor, null);

  assert.equal((await call('GET', 'platform/careers/postings?status=draft', { bearer: P.read })).status, 400);
  assert.equal((await call('GET', 'platform/careers/postings?cursor=nonsense', { bearer: P.read })).status, 400);
  assert.equal((await call('GET', 'platform/careers/postings?limit=51', { bearer: P.read })).status, 400);
});

test('a posting whose school left the network is live and says it is not on the board', async () => {
  const school = {};
  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  await buildSchool(school, 'lapsed', 'Lapsed School', new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), { send: () => Promise.resolve() }));
  school.token = await signIn(school.slug, school.email);
  const posting = await published(school);
  await owner.query(
    `INSERT INTO tenant_product_change
       (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'careers', false, now(), 'A test', $4, 'Ops')`,
    [P.id, P.branch, school.id, randomUUID()],
  );
  const row = (await liveList('&q=lapsed')).items.find((p) => p.id === posting.id);
  assert.equal(row.onBoard, false);
});

test('school A cannot see school B: not at the API, and not at the database', async () => {
  const theirs = await published(B);
  const list = (await call('GET', 'careers/postings', { bearer: A.token })).body.items.map((p) => p.id);
  assert.ok(!list.includes(theirs.id));
  assert.equal((await call('GET', `careers/postings/${theirs.id}`, { bearer: A.token })).status, 403);
  await asTenant(A.id, async (db) => {
    assert.equal((await db.query('SELECT 1 FROM careers_posting WHERE id = $1', [theirs.id])).rows.length, 0);
  });
  // Nor can it write the take-down columns of another school's row.
  await asTenant(A.id, async (db) => {
    const { rowCount } = await db.query(
      `UPDATE careers_posting SET status = 'taken_down', taken_down_at = now(), taken_down_reason = 'x', taken_down_by_label = 'x' WHERE id = $1`,
      [theirs.id],
    );
    assert.equal(rowCount, 0);
  });
});

// --------------------------------------------------------------- the take-down

test('a reason is required, and neither a draft nor another school’s nothing can be taken down', async () => {
  const posting = await published(A);
  for (const body of [{}, { reason: '' }, { reason: '  a ' }, { reason: 'x'.repeat(501) }]) {
    assert.equal((await call('POST', `platform/careers/postings/${posting.id}/take-down`, { bearer: P.mod, body })).status, 400, JSON.stringify(body).slice(0, 40));
  }
  assert.equal((await call('GET', `careers/jobs/${posting.slug}`)).status, 200);

  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  assert.equal((await takeDown(draft)).status, 404, 'a draft is the school’s');
  assert.equal((await takeDown({ id: randomUUID() })).status, 404);
  assert.equal((await call('POST', 'platform/careers/postings/not-a-uuid/take-down', { bearer: P.mod, body: { reason: 'Nothing here' } })).status, 400);
});

test('taken down: it leaves the board and the apply route, the school cannot bring it back, and applications stay', async () => {
  const posting = await published(A, { title: 'A job to take down' });
  const person = await candidate('Kept Applicant');
  const kept = await applyTo(person, posting);
  assert.equal(kept.status, 201);
  assert.ok((await call('GET', `careers/schools/${A.slug}`)).body.jobs.some((j) => j.id === posting.id));

  const done = await takeDown(posting);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'taken_down');
  assert.equal(done.body.takenDown.reason, 'The salary shown is not what the school pays.');
  assert.equal(done.body.takenDown.by, 'Moderator Mira');
  assert.equal(done.body.onBoard, false);
  assert.equal(done.body.applicants, 1);

  // Off the board, everywhere the board is read.
  assert.equal((await call('GET', `careers/jobs/${posting.slug}`)).status, 404);
  assert.equal((await call('GET', 'careers/jobs?q=take+down')).body.total, 0);
  assert.ok(!(await call('GET', `careers/schools/${A.slug}`)).body.jobs.some((j) => j.id === posting.id));

  // Off the apply route, and the database's guard refuses it too.
  assert.equal((await applyTo(await candidate('Too Late'), posting)).status, 404);
  await asTenant(open.id, async (db) => {
    const copy = db.query(
      `INSERT INTO careers_application
         (tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, idempotency_key, applicant_name, job)
       SELECT tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, 'forced-after-take-down', 'Forced', job
         FROM careers_application WHERE id = $1`,
      [kept.body.id],
    );
    await assert.rejects(copy, (e) => e.code === '23514');
  });

  // The school cannot republish, edit or close past it.
  for (const [method, path, body] of [
    ['POST', `careers/postings/${posting.id}/publish`],
    ['PUT', `careers/postings/${posting.id}`, POSTING(A.branch, { title: 'Back again' })],
    ['POST', `careers/postings/${posting.id}/close`],
  ]) {
    const refused = await call(method, path, { bearer: A.token, body });
    assert.equal(refused.status, 409, `${method} ${path}: ${JSON.stringify(refused.body)}`);
    assert.equal(refused.body.reason, 'taken_down');
  }
  // Nor around the service: the database refuses whoever writes.
  await assert.rejects(
    asTenant(A.id, (db) => db.query(`UPDATE careers_posting SET status = 'published' WHERE id = $1`, [posting.id])),
    (e) => e.constraint === 'careers_posting_taken_down',
  );
  await assert.rejects(
    asTenant(A.id, (db) => db.query(`UPDATE careers_posting SET title = 'Back again' WHERE id = $1`, [posting.id])),
    (e) => e.constraint === 'careers_posting_taken_down',
  );

  // The school still reads it, says why, and keeps the applicant.
  const seen = await call('GET', `careers/postings/${posting.id}`, { bearer: A.token });
  assert.equal(seen.body.status, 'closed', 'a school reads closed, as its screens know, with takenDown saying why');
  assert.equal(seen.body.takenDown.reason, 'The salary shown is not what the school pays.');
  assert.equal(seen.body.applicants, 1);
  assert.equal(seen.body.takenDown.by, undefined, 'the operator is on the trail, not on the posting');
  const applicants = await call('GET', `careers/postings/${posting.id}/applications`, { bearer: A.token });
  assert.deepEqual(applicants.body.items.map((a) => a.id), [kept.body.id]);
  assert.equal((await call('PATCH', `careers/applications/${kept.body.id}`, { bearer: A.token, body: { status: 'not_selected', note: 'The job was withdrawn.' } })).status, 200, 'the school can still answer who applied');
  const theirs = (await call('GET', 'careers/me/applications', { bearer: person.token })).body.items[0];
  assert.equal(theirs.job.title, 'A job to take down', 'the candidate still sees what they applied to');
  assert.ok(theirs.postingRemovedAt, 'and that Campus OS took it down (S4-API-54)');

  // Twice is a conflict and one record.
  assert.equal((await takeDown(posting, 'A second time')).status, 409);
  const { rows } = await owner.query(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'careers_posting.taken_down' AND entity_id = $1`, [posting.id]);
  assert.equal(rows[0].n, 2, 'one row in the school’s trail and one in ours');

  // It moves to the other view of the list.
  assert.ok(!(await liveList()).items.some((p) => p.id === posting.id));
  assert.ok((await liveList('&status=taken_down')).items.some((p) => p.id === posting.id));
});

test('a take-down tells live applicants only, once, and nobody else can say a posting was removed', async () => {
  const posting = await published(A, { title: 'A job with a crowd' });
  const live = await candidate('Live Applicant');
  const gone = await candidate('Gone Applicant');
  const stays = await applyTo(live, posting);
  const left = await applyTo(gone, posting);
  assert.equal((await call('POST', `careers/me/applications/${left.body.id}/withdraw`, { bearer: gone.token })).status, 200);
  assert.equal((await applyTo(live, await published(A))).status, 201);
  const fresh = (await call('GET', 'careers/me/applications', { bearer: live.token })).body.items;
  assert.ok(fresh.every((a) => a.postingRemovedAt === null), 'nothing is removed before a take-down');

  // Before the take-down, neither the school nor the candidate can set it.
  for (const tenant of [A.id, open.id]) {
    await assert.rejects(
      asTenant(tenant, (db) => db.query('UPDATE careers_application SET posting_removed_at = now() WHERE id = $1', [stays.body.id])),
      (e) => e.code === '42501',
      `as ${tenant}`,
    );
  }

  assert.equal((await takeDown(posting)).status, 200);
  const mine = (await call('GET', 'careers/me/applications', { bearer: live.token })).body.items;
  assert.ok(mine.find((a) => a.id === stays.body.id).postingRemovedAt);
  assert.equal(mine.filter((a) => a.postingRemovedAt).length, 1, 'their other application is untouched');
  const withdrawn = (await call('GET', 'careers/me/applications', { bearer: gone.token })).body.items[0];
  assert.equal(withdrawn.postingRemovedAt, null, 'a withdrawn application is not live');

  // Never cleared, and the candidate cannot touch it.
  await assert.rejects(
    asTenant(A.id, (db) => db.query('UPDATE careers_application SET posting_removed_at = NULL WHERE id = $1', [stays.body.id])),
    (e) => e.code === '42501',
  );
  await assert.rejects(
    asTenant(open.id, (db) => db.query("UPDATE careers_application SET posting_removed_at = now() - interval '1 day' WHERE id = $1", [stays.body.id])),
    (e) => e.code === '42501',
  );
  const { rows } = await owner.query(`SELECT after FROM audit_event WHERE tenant_id = $1 AND action = 'careers_posting.taken_down' AND entity_id = $2`, [A.id, posting.id]);
  assert.equal(rows[0].after.applicantsTold, 1);
});

test('a closed posting can be taken down, so closing does not dodge it and reopening cannot undo it', async () => {
  const posting = await published(A);
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });
  const done = await takeDown(posting, 'Closed before we reached it');
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal((await call('POST', `careers/postings/${posting.id}/publish`, { bearer: A.token })).status, 409);
});

test('it is audited with who and why, in the school’s trail and ours', async () => {
  const posting = await published(A, { title: 'An audited job' });
  const before = await published(B);
  assert.equal((await takeDown(posting, 'Asks candidates for a deposit.')).status, 200);

  const audit = async (tenant) =>
    (await owner.query(`SELECT * FROM audit_event WHERE tenant_id = $1 AND action = 'careers_posting.taken_down' AND entity_id = $2`, [tenant, posting.id])).rows;

  const school = await audit(A.id);
  assert.equal(school.length, 1);
  assert.equal(school[0].reason, 'Asks candidates for a deposit.');
  assert.equal(school[0].actor_label, 'Realtime Schools moderation: Moderator Mira');
  assert.equal(school[0].branch_id, A.branch);

  const ours = await audit(P.id);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].reason, 'Asks candidates for a deposit.');
  assert.equal(ours[0].actor_user_id, P.modUser, 'ours names the operator by id');
  assert.equal(ours[0].actor_label, 'Moderator Mira');

  assert.equal((await audit(B.id)).length, 0);
  assert.equal(
    (await owner.query(`SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'careers_posting.taken_down'`, [B.id])).rows[0].n,
    0,
    `${before.id} is another school’s, and its trail is untouched`,
  );
});

test('the school is told, on its own banner and no other school’s', async () => {
  const posting = await published(A, { title: 'A job for the banner' });
  const reason = 'The closing date and the salary are both false.';
  assert.equal((await takeDown(posting, reason)).status, 200);

  const banner = (await call('GET', 'me/announcements', { bearer: A.token })).body.find((a) => a.body.includes('A job for the banner'));
  assert.ok(banner, 'the school reads a banner');
  assert.equal(banner.title, 'A careers posting was taken down');
  assert.ok(!banner.body.includes(reason), 'without the reason: this banner reaches parents and pupils');
  const own = (await call('GET', `careers/postings/${posting.id}`, { bearer: A.token })).body;
  assert.equal(own.takenDown.reason, reason, 'the reason is on the posting');
  assert.ok(banner.endsAt, 'and it ends');

  const other = (await call('GET', 'me/announcements', { bearer: B.token })).body;
  assert.ok(!other.some((a) => a.body.includes('A job for the banner')), 'another school is not told');
  const { rows } = await owner.query(`SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'announcement.school_notice'`, [P.id]);
  assert.ok(rows[0].n >= 1, 'telling them is on our trail');
});

test('if the school cannot be told, the posting stays up and nothing is recorded', async () => {
  const posting = await published(A, { title: 'Stays up' });
  await owner.query('ALTER TABLE platform_announcement ADD CONSTRAINT refuse_for_this_test CHECK (false) NOT VALID');
  try {
    const refused = await takeDown(posting, 'This one will fail to tell them');
    assert.equal(refused.status, 500);
  } finally {
    await owner.query('ALTER TABLE platform_announcement DROP CONSTRAINT refuse_for_this_test');
  }
  assert.equal((await call('GET', `careers/jobs/${posting.slug}`)).status, 200, 'it is still on the board');
  const { rows } = await owner.query(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'careers_posting.taken_down' AND entity_id = $1`, [posting.id]);
  assert.equal(rows[0].n, 0);
  assert.equal((await takeDown(posting, 'And now it can be tried again')).status, 200);
});

// ----------------------------------------------------------------- the report

test('a report needs a signed-in candidate and a reason from the fixed set', async () => {
  const posting = await published(A);
  const person = await candidate();
  assert.equal((await call('POST', `careers/jobs/${posting.slug}/reports`, { body: { reason: 'fake_job' } })).status, 401);
  assert.equal((await reportOf({ token: A.token }, posting)).status, 403, 'a school’s token');
  assert.equal((await reportOf({ token: P.mod }, posting)).status, 403, 'a platform token');
  assert.equal((await reportOf(person, posting, { reason: 'i do not like them' })).status, 400);
  assert.equal((await reportOf(person, posting, {})).status, 400);
  assert.equal((await reportOf(person, posting, { reason: 'other', details: 'x'.repeat(1001) })).status, 400);
  assert.equal((await reportOf(person, { slug: 'no-such-job' })).status, 404);

  const draft = (await call('POST', 'careers/postings', { bearer: A.token, body: POSTING(A.branch) })).body;
  assert.equal((await reportOf(person, draft)).status, 404, 'a draft is not there to report');

  const ok = await reportOf(person, posting, { reason: 'asks_for_money', details: '  They asked for a deposit.  ' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'open');
  const row = (await owner.query('SELECT * FROM careers_posting_report WHERE id = $1', [ok.body.id])).rows[0];
  assert.equal(row.tenant_id, open.id, 'the row is in the open tenant');
  assert.equal(row.school_tenant_id, A.id);
  assert.equal(row.details, 'They asked for a deposit.');
});

test('one open report per candidate per posting; another candidate, or a closed report, is a new one', async () => {
  const posting = await published(A);
  const one = await candidate('One Reporter');
  const two = await candidate('Two Reporter');
  const first = await reportOf(one, posting);
  assert.equal(first.status, 201);
  assert.equal((await reportOf(one, posting, { reason: 'misleading' })).status, 409);
  assert.equal((await reportOf(two, posting)).status, 201);
  const other = await published(A);
  assert.equal((await reportOf(one, other)).status, 201, 'another posting');

  const closed = await call('POST', `platform/careers/reports/${first.body.id}/close`, { bearer: P.mod, body: { outcome: 'dismissed', note: 'Not borne out.' } });
  assert.equal(closed.status, 200);
  assert.equal((await reportOf(one, posting)).status, 201, 'their open report is closed, so they can report again');
  await asTenant(open.id, async (db) => {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM careers_posting_report WHERE posting_id = $1 AND reporter_user_id = $2 AND status = 'open'`,
      [posting.id, one.user],
    );
    assert.equal(rows[0].n, 1);
  });
});

test('a candidate who applied can still report a job that has left the board; a stranger cannot', async () => {
  const posting = await published(A);
  const person = await candidate();
  await applyTo(person, posting);
  await call('POST', `careers/postings/${posting.id}/close`, { bearer: A.token });
  assert.equal((await reportOf(person, posting)).status, 201);
  assert.equal((await reportOf(await candidate('A Stranger'), posting)).status, 404);
});

test('reporting is limited per address, like the reports of a course', async () => {
  const posting = await published(A);
  const person = await candidate();
  const from = '198.51.100.7';
  let last;
  for (let i = 0; i < 11; i += 1) {
    last = await call('POST', `careers/jobs/${posting.slug}/reports`, { bearer: person.token, from, body: { reason: 'unknown' } });
  }
  assert.equal(last.status, 429);
});

// --------------------------------------------------------------- what a school learns

test('a school cannot learn who reported, or that anybody did', async () => {
  const name = 'Unmistakable Person';
  const details = 'Unmistakable details of the complaint';
  const posting = await published(A, { title: 'A flagged job' });
  const person = await candidate(name);
  await applyTo(person, posting);
  const filed = await reportOf(person, posting, { reason: 'discriminatory', details });
  assert.equal(filed.status, 201);
  const reportId = filed.body.id;

  const reason = 'The wording breaks our rules.';
  const done = await takeDown(posting, reason);
  assert.equal(done.status, 200);

  const secrets = [person.user, reportId, details, 'discriminatory', 'report'];

  // Everything a school's own routes answer about that posting, the applicant list aside.
  const reads = {
    posting: await call('GET', `careers/postings/${posting.id}`, { bearer: A.token }),
    list: await call('GET', 'careers/postings', { bearer: A.token }),
    banner: await call('GET', 'me/announcements', { bearer: A.token }),
  };
  for (const [what, read] of Object.entries(reads)) {
    assert.equal(read.status, 200, what);
    const text = JSON.stringify(read.body);
    for (const secret of secrets) assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), `${what} says "${secret}"`);
    assert.ok(!text.includes(name), `${what} names the reporter`);
  }
  // They applied, so the school knows their name as an applicant's, and nothing ties that to the report.
  const applicants = JSON.stringify((await call('GET', `careers/postings/${posting.id}/applications`, { bearer: A.token })).body);
  for (const secret of secrets) assert.ok(!applicants.toLowerCase().includes(secret.toLowerCase()), `the applicants say "${secret}"`);

  // The school's own audit trail, as the school reads it: every row, every column.
  const trail = await asTenant(A.id, (db) => db.query('SELECT * FROM audit_event'));
  const written = JSON.stringify(trail.rows);
  for (const secret of [person.user, reportId, details, name, 'careers_posting_report', 'discriminatory']) {
    assert.ok(!written.includes(secret), `the school’s trail says "${secret}"`);
  }

  // No school's session reads a report row, its own posting's included.
  for (const as of [A.id, B.id]) {
    await asTenant(as, async (db) => {
      assert.equal((await db.query('SELECT count(*)::int AS n FROM careers_posting_report')).rows[0].n, 0, as);
      assert.equal((await db.query('SELECT 1 FROM careers_posting_report WHERE id = $1', [reportId])).rows.length, 0, as);
      assert.equal((await db.query('SELECT 1 FROM careers_posting_report WHERE school_tenant_id = $1', [A.id])).rows.length, 0, as);
      // The table holds rows of the open tenant alone, so a school cannot file one either.
      await assert.rejects(
        db.query(`INSERT INTO careers_posting_report (tenant_id, branch_id, reporter_user_id, school_tenant_id, posting_id, reason)
                  VALUES ($1, $2, $3, $4, $5, 'other')`, [as, as === A.id ? A.branch : B.branch, person.user, A.id, posting.id]),
      );
    });
  }

  // Nor can a school open or edit the queue through a route.
  assert.equal((await call('GET', 'platform/careers/reports?status=actioned', { bearer: A.token })).status, 403);
});

test('a dismissal says nothing to the school at all', async () => {
  const posting = await published(A, { title: 'A job left up' });
  const person = await candidate();
  const report = (await reportOf(person, posting)).body;
  const before = (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [A.id])).rows[0].n;

  const closed = await call('POST', `platform/careers/reports/${report.id}/close`, { bearer: P.mod, body: { outcome: 'dismissed', note: 'Looked at it; nothing wrong.' } });
  assert.equal(closed.status, 200);

  const after = (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [A.id])).rows[0].n;
  assert.equal(after, before, 'nothing in the school’s trail');
  assert.ok(!(await call('GET', 'me/announcements', { bearer: A.token })).body.some((a) => a.body.includes('A job left up')));
  assert.equal((await call('GET', `careers/jobs/${posting.slug}`)).status, 200, 'and the posting stays up');
});

// ---------------------------------------------------------------- the queue

test('the queue shows the posting and reasons and never the reporter; a take-down closes what is open', async () => {
  const name = 'Queue Reporter';
  const posting = await published(B, { title: 'A job in the queue' });
  const one = await candidate(name);
  const two = await candidate('Second Reporter');
  const first = (await reportOf(one, posting, { reason: 'misleading', details: 'Not the real salary' })).body;
  const second = (await reportOf(two, posting, { reason: 'fake_job' })).body;

  const queue = await call('GET', 'platform/careers/reports?limit=50', { bearer: P.read });
  assert.equal(queue.status, 200);
  const row = queue.body.items.find((r) => r.id === first.id);
  assert.deepEqual(row.posting, { id: posting.id, slug: posting.slug, title: 'A job in the queue', status: 'published' });
  assert.deepEqual(row.school, { id: B.id, name: B.name });
  assert.equal(row.reason, 'misleading');
  assert.equal(row.details, 'Not the real salary');
  assert.equal(row.status, 'open');
  assert.equal(row.decidedBy, null);
  assert.ok(queue.body.total >= 2);
  const text = JSON.stringify(queue.body);
  assert.ok(!text.includes(one.user) && !text.includes(name), 'the queue names no reporter');
  assert.deepEqual(Object.keys(row).filter((k) => /user|reporter/i.test(k)), []);

  const times = queue.body.items.map((r) => r.createdAt);
  assert.deepEqual(times, [...times].sort(), 'oldest first');
  const onPosting = (await liveList(`&q=${encodeURIComponent('A job in the queue')}`)).items[0];
  assert.equal(onPosting.openReports, 2);

  // Actioned before there is a take-down is refused: the route that does it says why.
  const early = await call('POST', `platform/careers/reports/${first.id}/close`, { bearer: P.mod, body: { outcome: 'actioned', note: 'Too early' } });
  assert.equal(early.status, 409);

  assert.equal((await takeDown(posting, 'Reports were borne out.')).status, 200);
  const actioned = (await call('GET', 'platform/careers/reports?status=actioned&limit=50', { bearer: P.read })).body.items;
  for (const id of [first.id, second.id]) {
    const closed = actioned.find((r) => r.id === id);
    assert.equal(closed.status, 'actioned');
    assert.equal(closed.decidedBy, 'Moderator Mira');
    assert.ok(closed.decidedAt);
    assert.equal(closed.posting.status, 'taken_down');
  }
  assert.ok(!(await call('GET', 'platform/careers/reports?limit=50', { bearer: P.read })).body.items.some((r) => r.id === first.id));

  const again = await call('POST', `platform/careers/reports/${first.id}/close`, { bearer: P.mod, body: { outcome: 'dismissed', note: 'Too late' } });
  assert.equal(again.status, 409);
});

test('a report filed after the take-down closes as actioned, and closing is audited in the open tenant', async () => {
  const posting = await published(A);
  const person = await candidate();
  await applyTo(person, posting);
  await takeDown(posting, 'Already gone');
  const late = await reportOf(person, posting);
  assert.equal(late.status, 201);

  for (const body of [{ outcome: 'actioned' }, { outcome: 'actioned', note: 'x' }, { outcome: 'reinstated', note: 'Not a thing' }]) {
    assert.equal((await call('POST', `platform/careers/reports/${late.body.id}/close`, { bearer: P.mod, body })).status, 400);
  }
  assert.equal((await call('POST', `platform/careers/reports/${randomUUID()}/close`, { bearer: P.mod, body: { outcome: 'dismissed', note: 'Nothing there' } })).status, 404);

  const closed = await call('POST', `platform/careers/reports/${late.body.id}/close`, { bearer: P.mod, body: { outcome: 'actioned', note: 'The posting is down already.' } });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'actioned');
  assert.equal(closed.body.decisionNote, 'The posting is down already.');

  const { rows } = await owner.query(
    `SELECT tenant_id, reason, actor_label FROM audit_event WHERE action = 'careers_posting_report.actioned' AND entity_id = $1`,
    [late.body.id],
  );
  assert.deepEqual(rows, [{ tenant_id: open.id, reason: 'The posting is down already.', actor_label: 'Moderator Mira' }]);
  const filed = await owner.query(`SELECT tenant_id, actor_user_id FROM audit_event WHERE action = 'careers_posting_report.filed' AND entity_id = $1`, [late.body.id]);
  assert.deepEqual(filed.rows, [{ tenant_id: open.id, actor_user_id: person.user }], 'filing is recorded where no school reads');
});

test('there is no route that puts a posting back', async () => {
  const posting = await published(A);
  await takeDown(posting);
  for (const path of ['reinstate', 'restore', 'put-back']) {
    assert.equal((await call('POST', `platform/careers/postings/${posting.id}/${path}`, { bearer: P.mod, body: { reason: 'Back it goes' } })).status, 404, path);
  }
});

test('a new table is held to row level security as the catalogue sees it', async () => {
  const { rows } = await owner.query(
    `SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced FROM pg_class c WHERE c.relname = 'careers_posting_report'`,
  );
  assert.deepEqual(rows, [{ enabled: true, forced: true }]);
  await assert.rejects(
    asTenant(open.id, (db) => db.query('DELETE FROM careers_posting_report')),
    (e) => e.code === '42501',
    'a report is a record',
  );
});
