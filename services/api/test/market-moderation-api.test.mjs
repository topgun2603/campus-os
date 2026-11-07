import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Flagged content (S4-API-19, ADR-0020), against the real application.
 *
 * Must never happen: a delisted course still on sale; a buyer losing a course
 * they paid for; a suspended creator making a new sale; a report decided by
 * somebody without the cell; two open reports from one person; a decision
 * missing from the open tenant's or the creator's audit trail.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_modapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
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
  process.env.MARKET_REPORT_LIMIT = '1000';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, 'Moderator Mira', 'mod@campusos.example', 'moderator', [['market_moderation', 'A']]);
  await person(auth, 'Reader Rao', 'read@campusos.example', 'reader', [['market_moderation', 'R']]);
  await person(auth, 'Billing Bina', 'billing@campusos.example', 'billing', [['network_review', 'R']]);

  id.creator = await seller('mod-creator', 'Asha Teaches');
  id.creator2 = await seller('mod-creator2', 'Other Teacher');
  id.school = await seller('mod-school', 'Greenwood Public');
  id.e1 = await entry(id.creator, 'Algebra Foundations', 'creator');
  id.e2 = await entry(id.creator, 'Geometry Basics', 'creator');
  id.e3 = await entry(id.school, 'School Science', 'school');
  id.e4 = await entry(id.creator2, 'Spoken Tamil', 'creator');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.mod = await signIn('platform', 'mod@campusos.example');
  token.read = await signIn('platform', 'read@campusos.example');
  token.billing = await signIn('platform', 'billing@campusos.example');
  token.mira = await openSignUp('+919833000001', 'Mira Parent');
  token.noor = await openSignUp('+919833000002', 'Noor Parent');
  token.buyer = await openSignUp('+919833000003', 'Buyer Parent');
  id.buyerUser = (
    await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, '+919833000003'])
  ).rows[0].id;
  await buy(id.buyerUser, id.e1, id.creator);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function person(auth, name, email, roleKey, cells) {
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [id.platform, name, email],
  );
  await auth.setPassword(id.platform, u.rows[0].id, PASSWORD);
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    id.platform,
    roleKey,
  ]);
  for (const [module, level] of cells) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.platform, r.rows[0].id, module, level],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [id.platform, u.rows[0].id, r.rows[0].id],
  );
}

async function seller(slug, name) {
  const r = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]);
  return { id: r.rows[0].id, name };
}

async function entry(s, title, kind) {
  const listing = randomUUID();
  const course = randomUUID();
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label, seller_kind)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 3, 'x', 'approved', now(), 'Ravi', $8) RETURNING id`,
    [id.open, id.branch, s.id, s.name, listing, course, title, kind],
  );
  const r = await owner.query(
    `INSERT INTO network_catalogue_entry
       (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
        review_id, title, lesson_count, price_paise, gst_rate_bp, status, seller_kind)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, 3, 49900, 1800, 'listed', $9) RETURNING id`,
    [id.open, id.branch, s.id, s.name, listing, course, review.rows[0].id, title, kind],
  );
  return { id: r.rows[0].id, course, seller: s };
}

/** A paid purchase, written as the checkout leaves it. */
async function buy(userId, e, s) {
  const alias = await owner.query(
    `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [id.open, id.branch, userId, s.id],
  );
  await owner.query(
    `INSERT INTO network_purchase
       (tenant_id, branch_id, user_id, entry_id, alias_id, seller_tenant_id, seller_order_id, seller_payment_id,
        course_title, seller_name, price_paise, tax_paise, total_paise, status, paid_at, refund_days,
        refund_watch_limit_bp, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'x', $9, 100, 18, 118, 'paid', now(), 7, 2000, $10)`,
    [id.open, id.branch, userId, e.id, alias.rows[0].id, s.id, randomUUID(), randomUUID(), s.name, randomUUID()],
  );
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.8.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body ?? {});

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

async function openSignUp(phone, fullName) {
  const otp = await call(null, 'POST', 'open/signup/otp', { phone });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call(null, 'POST', 'open/signup', {
    phone,
    code: LoggingOtpSender.lastCodeFor(phone),
    fullName,
    adultConfirmed: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const audits = async (tenantId, action) =>
  (await owner.query('SELECT reason, summary FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action]))
    .rows;

test('an adult reports a course; one open report per person; bad input and unknown courses refused', async () => {
  const first = await post('mira', `open/courses/${id.e1.id}/reports`, { reason: 'misleading', details: 'Not what it says' });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.status, 'open');
  id.report1 = first.body.id;

  const again = await post('mira', `open/courses/${id.e1.id}/reports`, { reason: 'spam' });
  assert.equal(again.status, 409);
  assert.equal((await post('noor', `open/courses/${id.e1.id}/reports`, { reason: 'spam' })).status, 201);

  assert.equal((await post('mira', `open/courses/${id.e2.id}/reports`, { reason: 'nonsense' })).status, 400);
  assert.equal((await post('mira', `open/courses/${randomUUID()}/reports`, { reason: 'spam' })).status, 404);
  assert.equal((await post(null, `open/courses/${id.e2.id}/reports`, { reason: 'spam' })).status, 401);
  // A platform person is not an open learner.
  assert.equal((await post('mod', `open/courses/${id.e2.id}/reports`, { reason: 'spam' })).status, 403);

  assert.equal((await audits(id.open, 'market_report.filed')).length, 2);
});

test('a withdrawn course cannot be reported by a stranger to it', async () => {
  await owner.query("UPDATE network_catalogue_entry SET status = 'withdrawn' WHERE id = $1", [id.e4.id]);
  assert.equal((await post('mira', `open/courses/${id.e4.id}/reports`, { reason: 'spam' })).status, 404);
  await owner.query("UPDATE network_catalogue_entry SET status = 'listed' WHERE id = $1", [id.e4.id]);
});

test('the queue and a report’s detail need market_moderation; deciding needs A', async () => {
  for (const who of ['billing', 'mira']) {
    assert.equal((await get(who, 'platform/market/reports')).status, 403, who);
  }
  const queue = await get('read', 'platform/market/reports');
  assert.equal(queue.status, 200);
  assert.equal(queue.body.length, 2);
  assert.equal(queue.body[0].courseTitle, 'Algebra Foundations');
  assert.equal(queue.body[0].sellerKind, 'creator');

  const detail = await get('read', `platform/market/reports/${id.report1}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.reportsOnCourse, 2);
  assert.equal(detail.body.sellerSuspended, false);
  assert.equal(detail.body.reviewHistory.length, 1);
  assert.equal(detail.body.reviewHistory[0].decision, 'approved');

  const denied = await post('read', `platform/market/reports/${id.report1}/dismiss`, { reason: 'looks fine' });
  assert.equal(denied.status, 403);
  assert.equal((await post('mod', `platform/market/reports/${id.report1}/dismiss`, {})).status, 400);
});

test('dismissing keeps the course on sale and is audited in both tenants', async () => {
  const filed = await post('mira', `open/courses/${id.e2.id}/reports`, { reason: 'copyright' });
  const done = await post('mod', `platform/market/reports/${filed.body.id}/dismiss`, { reason: 'Original work' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'dismissed');
  assert.equal(done.body.entryStatus, 'listed');
  assert.equal((await post('mod', `platform/market/reports/${filed.body.id}/dismiss`, { reason: 'again' })).status, 409);

  assert.equal((await audits(id.open, 'market_report.dismissed'))[0].reason, 'Original work');
  assert.equal((await audits(id.creator.id, 'course.report_dismissed')).length, 1);
  // Mira may report the course again now the first is decided.
  assert.equal((await post('mira', `open/courses/${id.e2.id}/reports`, { reason: 'spam' })).status, 201);
});

test('delisting removes the catalogue copy and checkout; the buyer keeps the course', async () => {
  const done = await post('mod', `platform/market/reports/${id.report1}/delist`, { reason: 'Misleading claims' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'actioned');
  assert.equal(done.body.entryStatus, 'delisted');

  // The other open report on the same course closed with it.
  const open = await get('read', 'platform/market/reports');
  assert.ok(open.body.every((r) => r.entryId !== id.e1.id));

  const shelf = await get('noor', 'open/courses');
  assert.ok(!shelf.body.some((c) => c.id === id.e1.id));
  assert.equal((await get('noor', `open/courses/${id.e1.id}`)).status, 404);
  assert.equal((await post('noor', `open/courses/${id.e1.id}/purchases`, {})).status, 404);
  const publicList = await fetch(`${base}/v1/market/courses`).then((r) => r.json());
  assert.ok(!publicList.items.some((c) => c.title === 'Algebra Foundations'));

  // The buyer still reads the course and still sees the purchase.
  const held = await get('buyer', `open/courses/${id.e1.id}`);
  assert.equal(held.status, 200);
  const mine = await get('buyer', 'open/purchases');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].status, 'paid');

  assert.equal((await audits(id.open, 'network_catalogue.delisted'))[0].reason, 'Misleading claims');
  assert.equal((await audits(id.creator.id, 'course.delisted_by_platform')).length, 1);
  // Decided already.
  assert.equal((await post('mod', `platform/market/reports/${id.report1}/delist`, { reason: 'twice' })).status, 409);
});

test('suspending a creator delists everything, refuses checkout and approval, and is audited', async () => {
  assert.equal((await post('read', `platform/market/creators/${id.creator.id}/suspend`, { reason: 'fraud' })).status, 403);
  assert.equal((await post('mod', `platform/market/creators/${randomUUID()}/suspend`, { reason: 'fraud' })).status, 404);
  // A school is not a creator.
  assert.equal((await post('mod', `platform/market/creators/${id.school.id}/suspend`, { reason: 'x1x' })).status, 404);

  // A live short of theirs (ADR-0024), to see it leave the feed with the courses.
  const short = await owner.query(
    `INSERT INTO market_short (tenant_id, branch_id, seller_tenant_id, seller_short_id, seller_name, caption, playback_id,
       duration_seconds, width, height, status, submitted_by_label, listed_at)
     VALUES ($1, $2, $3, gen_random_uuid(), 'Asha Teaches', 'A live short', 'p', 30, 1080, 1920, 'listed', 'x', now())
     RETURNING id`,
    [id.open, id.branch, id.creator.id],
  );

  const done = await post('mod', `platform/market/creators/${id.creator.id}/suspend`, { reason: 'Repeated copyright claims' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.delisted, 1, 'e2 was still listed; e1 was delisted already');
  assert.equal((await owner.query('SELECT status FROM market_short WHERE id = $1', [short.rows[0].id])).rows[0].status, 'delisted');

  const rows = await owner.query('SELECT status FROM network_catalogue_entry WHERE seller_tenant_id = $1', [
    id.creator.id,
  ]);
  assert.ok(rows.rows.every((r) => r.status === 'delisted'));

  // Even an entry that is somehow listed again cannot be bought from a suspended creator.
  await owner.query("UPDATE network_catalogue_entry SET status = 'listed' WHERE id = $1", [id.e2.id]);
  const refused = await post('noor', `open/courses/${id.e2.id}/purchases`, {});
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  await owner.query("UPDATE network_catalogue_entry SET status = 'delisted' WHERE id = $1", [id.e2.id]);

  assert.equal((await post('mod', `platform/market/creators/${id.creator.id}/suspend`, { reason: 'again' })).status, 409);
  assert.equal((await audits(id.open, 'market_creator.suspended')).length, 1);
  const theirs = await audits(id.creator.id, 'creator.suspended_by_platform');
  assert.equal(theirs.length, 1);
  assert.equal(theirs[0].reason, 'Repeated copyright claims');

  // The buyer's purchase is untouched.
  assert.equal((await get('buyer', 'open/purchases')).body[0].status, 'paid');
});

test('another creator is not affected by the suspension', async () => {
  const shelf = await get('noor', 'open/courses');
  assert.ok(shelf.body.some((c) => c.id === id.e4.id));
  assert.ok(shelf.body.some((c) => c.id === id.e3.id));
});

test('cross-tenant: reports and suspensions are visible to the open tenant alone', async () => {
  const db = new pg.Client({ connectionString: appUrl.toString() });
  await db.connect();
  try {
    for (const table of ['market_report', 'market_creator_suspension']) {
      await db.query('BEGIN');
      await db.query("SELECT set_config('app.tenant_id', $1, true)", [id.creator2.id]);
      assert.equal((await db.query(`SELECT * FROM ${table}`)).rowCount, 0, `${table}: another tenant`);
      await db.query('ROLLBACK');

      await db.query('BEGIN');
      assert.equal((await db.query(`SELECT * FROM ${table}`)).rowCount, 0, `${table}: no tenant`);
      await db.query('ROLLBACK');

      await db.query('BEGIN');
      await db.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
      assert.ok((await db.query(`SELECT * FROM ${table}`)).rowCount > 0, `${table}: the open tenant`);
      await db.query('ROLLBACK');
    }
  } finally {
    await db.end();
  }
});
