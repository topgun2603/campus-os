import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Creators author and submit courses outside a school (S4-API-14, ADR-0020).
 *
 * The course, category, playlist, price and network-submission endpoints run
 * from a creator tenant unchanged: one synthetic branch, no classes. What the
 * creator adds is a category (S4-API-17's category_slug), set while authoring,
 * and a seller_kind that the platform's review queue shows and filters by.
 * Most of what follows is refusals: another creator's course is not there,
 * submission needs a category, an unknown category is refused.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_crauth_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let db;
let LoggingOtpSender;
const id = {};
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  db = new DatabaseService();
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  const op = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Reviewer Ravi', 'ops@aischool.example', 'active') RETURNING id",
    [id.platform],
  );
  await auth.setPassword(id.platform, op.rows[0].id, PASSWORD);
  const role = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'lms_operator', 'lms_operator') RETURNING id",
    [id.platform],
  );
  // Deciding a course review is asked of the cell, not the role's name (S4-PLT-06).
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'network_review', 'A')",
    [id.platform, role.rows[0].id],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [id.platform, op.rows[0].id, role.rows[0].id],
  );

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await passwordSignIn('platform', 'ops@aischool.example');
});

test.after(async () => {
  await app?.close();
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let addresses = 0;
const call = async (method, path, { bearer, body } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `198.51.${Math.floor(addresses / 250)}.${addresses % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function passwordSignIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
async function signUp() {
  phones += 1;
  const phone = `+9198222${String(10000 + phones).slice(-5)}`;
  const otp = await call('POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call('POST', 'creator/signup', {
    body: {
      phone,
      code: LoggingOtpSender.lastCodeFor(phone),
      displayName: 'Maths with Meera',
      legalName: 'Meera Krishnan',
      stateCode: '29',
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [r.body.tenantId])).rows[0].id;
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1', [r.body.tenantId])).rows[0].id;
  // One approved premium lesson, as the library would leave it.
  const lesson = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, 'video', 'Quadratics', 'staff', $3, 600, 'premium', 'approved', $3, now(), $4, 'video/mp4')
       RETURNING id`,
      [r.body.tenantId, branch, user, `${r.body.tenantId}/content/lesson`],
    )
  ).rows[0].id;
  return { tenantId: r.body.tenantId, branch, user, lesson, bearer: r.body.accessToken };
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

/**
 * The creator's KYC made active, as S4-PAY-01's flow would leave it: nothing
 * of a creator's reaches the network before that (migration 0160).
 */
async function kycActive(c) {
  await owner.query(
    `INSERT INTO creator_kyc (tenant_id, branch_id, state, legal_name, pan_masked, bank_ifsc,
                              bank_account_last4, state_changed_by_label)
     VALUES ($1, $2, 'submitted', 'Meera Krishnan', 'XXXXXX234F', 'HDFC0001234', '6789', 'test')`,
    [c.tenantId, c.branch],
  );
  await owner.query(
    `UPDATE creator_kyc SET route_account_id = $2, route_status = 'activated', state = 'active',
                            state_changed_by_label = 'test'
      WHERE tenant_id = $1`,
    [c.tenantId, `acc_${c.tenantId.replaceAll('-', '').slice(0, 14)}`],
  );
  // And a GST standing: these courses carry no GST, so the below-threshold
  // declaration (S4-PAY-04) is enough to sell them.
  const gst = await call('PUT', 'creator/gst', { bearer: c.bearer, body: { belowThreshold: true } });
  assert.equal(gst.status, 200, JSON.stringify(gst.body));
}
const events = async (tenantId, action) =>
  (await owner.query('SELECT summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action]))
    .rows;

const newCourse = (c, over = {}) =>
  call('POST', 'learning/courses', {
    bearer: c.bearer,
    body: { branchId: c.branch, title: 'Quadratics in a week', academicYear: '2026-27', ...over },
  });

/** A published, priced course with its one lesson, ready to offer. */
async function readyCourse(c, over = {}) {
  const made = await newCourse(c, over);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const courseId = made.body.id;
  const playlist = await call('PUT', `learning/courses/${courseId}/playlist`, {
    bearer: c.bearer,
    body: { items: [{ contentItemId: c.lesson }] },
  });
  assert.equal(playlist.status, 200, JSON.stringify(playlist.body));
  const published = await call('POST', `learning/courses/${courseId}/publish`, { bearer: c.bearer });
  assert.equal(published.status, 201, JSON.stringify(published.body));
  const priced = await call('PUT', `learning/courses/${courseId}/listing`, {
    bearer: c.bearer,
    body: { pricePaise: 49900, gstRateBp: 0, hsnSac: '999293', creatorUserId: c.user, creatorShareBp: 0 },
  });
  assert.ok([200, 201].includes(priced.status), JSON.stringify(priced.body));
  return courseId;
}

// ------------------------------------------------------------ authoring

test('a creator authors a course with a category, with no class and one synthetic branch', async () => {
  const meera = await signUp();
  const made = await newCourse(meera, { categorySlug: 'coding-technology' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.categorySlug, 'coding-technology');
  assert.equal(made.body.classId ?? null, null);
  assert.equal(
    (await owner.query('SELECT category_slug FROM course WHERE id = $1', [made.body.id])).rows[0].category_slug,
    'coding-technology',
  );

  // Moved, then cleared: each audited in the creator's tenant.
  const moved = await call('PUT', `learning/courses/${made.body.id}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: 'languages' },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.categorySlug, 'languages');
  const cleared = await call('PUT', `learning/courses/${made.body.id}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: null },
  });
  assert.equal(cleared.body.categorySlug, null);
  assert.equal((await events(meera.tenantId, 'course.category_set')).length, 2);
  assert.equal((await events(meera.tenantId, 'course.created')).length, 1);
});

test('an unknown or malformed category is refused, and nothing is stored', async () => {
  const meera = await signUp();
  const unknown = await newCourse(meera, { categorySlug: 'no-such-shelf' });
  assert.equal(unknown.status, 422);
  assert.equal(await count('SELECT count(*) FROM course WHERE tenant_id = $1', [meera.tenantId]), 0);
  assert.equal((await newCourse(meera, { categorySlug: 'Not A Slug' })).status, 400);

  const made = await newCourse(meera);
  const bad = await call('PUT', `learning/courses/${made.body.id}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: 'no-such-shelf' },
  });
  assert.equal(bad.status, 422);
  const missing = await call('PUT', `learning/courses/${made.body.id}/category`, { bearer: meera.bearer, body: {} });
  assert.equal(missing.status, 400);
  assert.equal(await count('SELECT count(*) FROM course WHERE id = $1 AND category_slug IS NOT NULL', [made.body.id]), 0);
  assert.equal((await events(meera.tenantId, 'course.category_set')).length, 0);
});

test("a creator cannot see or touch another creator's course: zero rows", async () => {
  const meera = await signUp();
  const ravi = await signUp();
  const hers = await readyCourse(meera, { categorySlug: 'languages' });

  for (const [method, path, body] of [
    ['GET', `learning/courses/${hers}`],
    ['PUT', `learning/courses/${hers}/category`, { categorySlug: 'arts-music' }],
    ['PUT', `learning/courses/${hers}/playlist`, { items: [{ contentItemId: ravi.lesson }] }],
    ['POST', `learning/courses/${hers}/publish`],
    ['GET', `learning/courses/${hers}/listing/network`],
    ['POST', `learning/courses/${hers}/listing/network`],
    ['POST', `learning/courses/${hers}/listing/network/withdraw`],
  ]) {
    const r = await call(method, path, { bearer: ravi.bearer, body });
    assert.ok([404, 422].includes(r.status), `${method} ${path} -> ${r.status}`);
  }
  const list = await call('GET', 'learning/courses', { bearer: ravi.bearer });
  assert.equal(list.body.items.length, 0);
  assert.equal(
    (await owner.query('SELECT category_slug FROM course WHERE id = $1', [hers])).rows[0].category_slug,
    'languages',
  );
  assert.equal(
    await db.withTenant(ravi.tenantId, async (client) => (await client.query('SELECT 1 FROM course')).rows.length),
    0,
  );
  assert.equal(await count('SELECT count(*) FROM network_review WHERE seller_tenant_id = $1', [meera.tenantId]), 0);
});

// ------------------------------------------------------------ submission

test('a creator cannot submit without a category; with one, it joins the platform queue as a creator', async () => {
  const meera = await signUp();
  const courseId = await readyCourse(meera);

  const refused = await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /category/i);
  assert.equal(await count('SELECT count(*) FROM network_review WHERE seller_tenant_id = $1', [meera.tenantId]), 0);
  assert.equal((await events(meera.tenantId, 'course.network_submitted')).length, 0);

  await call('PUT', `learning/courses/${courseId}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: 'coding-technology' },
  });
  // Not before the creator's KYC is active (S4-PAY-01).
  const noKyc = await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  assert.equal(noKyc.status, 422);
  assert.match(noKyc.body.message, /KYC/);
  await kycActive(meera);
  const offered = await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  assert.equal(offered.status, 200, JSON.stringify(offered.body));
  assert.equal(offered.body.reviewState, 'pending');

  // Audited in the creator's tenant and the open tenant, with who is selling.
  assert.equal((await events(meera.tenantId, 'course.network_submitted')).length, 1);
  const inOpen = await events(id.open, 'network_review.submitted');
  assert.ok(inOpen.some((e) => e.after?.sellerKind === 'creator' && e.after?.categorySlug === 'coding-technology'));

  const all = await call('GET', 'platform/network/reviews', { bearer: token.operator });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  const mine = all.body.find((r) => r.courseId === courseId);
  assert.equal(mine.sellerKind, 'creator');
  const creators = await call('GET', 'platform/network/reviews?sellerKind=creator', { bearer: token.operator });
  assert.ok(creators.body.some((r) => r.courseId === courseId));
  const schools = await call('GET', 'platform/network/reviews?sellerKind=school', { bearer: token.operator });
  assert.ok(!schools.body.some((r) => r.courseId === courseId));
  assert.equal((await call('GET', 'platform/network/reviews?sellerKind=bogus', { bearer: token.operator })).status, 400);

  // The creator is not the reviewer.
  const self = await call('POST', `platform/network/reviews/${mine.id}/approve`, { bearer: meera.bearer });
  assert.equal(self.status, 403);
  assert.equal(await count("SELECT count(*) FROM network_review WHERE id = $1 AND decision = 'pending'", [mine.id]), 1);
  assert.equal(
    (await owner.query('SELECT seller_kind FROM network_review WHERE id = $1', [mine.id])).rows[0].seller_kind,
    'creator',
  );
});

test("approval puts the creator's course on the shelf in its category; a later change sends it back", async () => {
  const meera = await signUp();
  const courseId = await readyCourse(meera, { categorySlug: 'arts-music', title: 'Watercolour basics' });
  await kycActive(meera);
  await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  const queue = await call('GET', 'platform/network/reviews?sellerKind=creator', { bearer: token.operator });
  const review = queue.body.find((r) => r.courseId === courseId);
  const approved = await call('POST', `platform/network/reviews/${review.id}/approve`, {
    bearer: token.operator,
    body: { note: 'Fine' },
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));

  const entry = (
    await owner.query(
      'SELECT seller_kind, category_slug, status FROM network_catalogue_entry WHERE seller_course_id = $1',
      [courseId],
    )
  ).rows[0];
  assert.deepEqual({ ...entry }, { seller_kind: 'creator', category_slug: 'arts-music', status: 'listed' });

  // Moving it to another category is a change the reviewer has not seen.
  await call('PUT', `learning/courses/${courseId}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: 'languages' },
  });
  const state = await call('GET', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  assert.equal(state.body.reviewState, 'changed');
});

// ------------------------------------------------- S4-PUB-06: the studio's needs

test('a course carries a language: set on create, changed by PATCH, audited', async () => {
  const meera = await signUp();
  const made = await newCourse(meera, { categorySlug: 'languages', language: 'hi', summary: 'Speak from day one' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.language, 'hi');
  // Unsaid is English, which is what the catalogue assumed before.
  assert.equal((await newCourse(meera, { title: 'Another course' })).body.language, 'en');

  const patched = await call('PATCH', `learning/courses/${made.body.id}`, {
    bearer: meera.bearer,
    body: { title: '  Spoken Hindi in 30 days ', summary: '', language: 'kn' },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.title, 'Spoken Hindi in 30 days');
  assert.equal(patched.body.summary, null);
  assert.equal(patched.body.language, 'kn');
  const updated = await events(meera.tenantId, 'course.updated');
  assert.equal(updated.length, 1);
  assert.deepEqual(updated[0].after, { title: 'Spoken Hindi in 30 days', summary: null, language: 'kn' });

  // The same values again write nothing, not even an audit row.
  const again = await call('PATCH', `learning/courses/${made.body.id}`, {
    bearer: meera.bearer,
    body: { title: 'Spoken Hindi in 30 days', language: 'kn' },
  });
  assert.equal(again.status, 200);
  assert.equal((await events(meera.tenantId, 'course.updated')).length, 1);

  // So does the category it already has: a studio saving on change is not a 500.
  const same = await call('PUT', `learning/courses/${made.body.id}/category`, {
    bearer: meera.bearer,
    body: { categorySlug: 'languages' },
  });
  assert.equal(same.status, 200, JSON.stringify(same.body));
  assert.equal((await events(meera.tenantId, 'course.category_set')).length, 0);
});

test('a PATCH that is not a course change is refused, and nothing is written', async () => {
  const meera = await signUp();
  const made = await newCourse(meera);
  for (const body of [{ title: '   ' }, { language: 'Hindi' }, { language: 'h' }, { title: 'x'.repeat(201) }]) {
    const r = await call('PATCH', `learning/courses/${made.body.id}`, { bearer: meera.bearer, body });
    assert.equal(r.status, 400, `${JSON.stringify(body)} -> ${r.status}`);
  }
  assert.equal((await newCourse(meera, { language: 'english' })).status, 400);
  const row = (await owner.query('SELECT title, language FROM course WHERE id = $1', [made.body.id])).rows[0];
  assert.deepEqual({ ...row }, { title: 'Quadratics in a week', language: 'en' });
  assert.equal((await events(meera.tenantId, 'course.updated')).length, 0);

  // Another creator's course is not there: zero rows, and it is unchanged.
  const ravi = await signUp();
  const theirs = await call('PATCH', `learning/courses/${made.body.id}`, {
    bearer: ravi.bearer,
    body: { title: 'Mine now' },
  });
  assert.equal(theirs.status, 404);
  assert.equal(
    (await owner.query('SELECT title FROM course WHERE id = $1', [made.body.id])).rows[0].title,
    'Quadratics in a week',
  );
  assert.equal((await events(ravi.tenantId, 'course.updated')).length, 0);
});

test('the shelf takes the course language on approval, and a retitle sends it back for review', async () => {
  const meera = await signUp();
  const courseId = await readyCourse(meera, { categorySlug: 'languages', language: 'ta', title: 'Tamil for beginners' });
  await kycActive(meera);
  await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  const queue = await call('GET', 'platform/network/reviews?sellerKind=creator', { bearer: token.operator });
  const review = queue.body.find((r) => r.courseId === courseId);
  const approved = await call('POST', `platform/network/reviews/${review.id}/approve`, {
    bearer: token.operator,
    body: {},
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(
    (await owner.query('SELECT language FROM network_catalogue_entry WHERE seller_course_id = $1', [courseId])).rows[0]
      .language,
    'ta',
  );

  await call('PATCH', `learning/courses/${courseId}`, { bearer: meera.bearer, body: { title: 'Tamil, gently' } });
  const state = await call('GET', `learning/courses/${courseId}/listing/network`, { bearer: meera.bearer });
  assert.equal(state.body.reviewState, 'changed');
});

test('a playlist entry says where its film stands, and why it failed when it did', async () => {
  const meera = await signUp();
  const courseId = await readyCourse(meera);
  const before = await call('GET', `learning/courses/${courseId}`, { bearer: meera.bearer });
  // A lesson whose bytes are in our own store is not on the video service.
  assert.equal(before.body.items[0].videoStatus, null);

  await owner.query(
    `INSERT INTO content_video (tenant_id, content_item_id, upload_id, status, failure_reason)
     VALUES ($1, $2, 'up_test', 'errored', 'The file is not a video Mux can read')`,
    [meera.tenantId, meera.lesson],
  );
  const after = await call('GET', `learning/courses/${courseId}`, { bearer: meera.bearer });
  assert.equal(after.body.items[0].videoStatus, 'errored');
  assert.equal(after.body.items[0].videoFailureReason, 'The file is not a video Mux can read');
});
