import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Course reviews (S4-API-34), against the real application.
 *
 * Must never happen: a review from someone who did not buy the course; two
 * reviews on one purchase; a review of a refunded purchase; a hidden review
 * on the course page or in its average; one creator reading or replying to
 * another's reviews; a write missing from the open tenant's audit trail; a
 * list that ignores its page, its filters or its sort.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_revapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';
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
  process.env.MARKET_BROWSE_LIMIT = '10000';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, 'Moderator Mira', 'mod@aischool.example', 'moderator', [['market_moderation', 'A']]);
  await person(auth, 'Reader Rao', 'read@aischool.example', 'reader', [['market_moderation', 'R']]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.mod = await signIn('platform', 'mod@aischool.example');
  token.read = await signIn('platform', 'read@aischool.example');

  id.asha = await creator('Asha');
  id.ravi = await creator('Ravi');
  id.algebra = await entry(id.asha, 'Algebra Foundations', 'algebra-foundations');
  id.geometry = await entry(id.asha, 'Geometry Basics', 'geometry-basics');
  id.tamil = await entry(id.ravi, 'Spoken Tamil', 'spoken-tamil');

  token.meena = await openSignUp('+919833100001', 'Meena Krishnan');
  token.arun = await openSignUp('+919833100002', 'Arun Rao');
  token.dev = await openSignUp('+919833100003', 'Dev Shah');
  token.stranger = await openSignUp('+919833100004', 'Sam Stranger');
  id.meenaAlgebra = await buy('+919833100001', id.algebra, id.asha);
  id.meenaGeometry = await buy('+919833100001', id.geometry, id.asha);
  id.arunAlgebra = await buy('+919833100002', id.algebra, id.asha);
  id.devAlgebra = await buy('+919833100003', id.algebra, id.asha);
  id.devTamil = await buy('+919833100003', id.tamil, id.ravi);
  id.devRefunded = await buy('+919833100003', id.geometry, id.asha, 'refunded');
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

let phones = 0;
async function creator(name) {
  phones += 1;
  const phone = `+9198445${String(10000 + phones).slice(-5)}`;
  assert.equal((await call(null, 'POST', 'creator/signup/otp', { phone })).status, 202);
  const r = await call(null, 'POST', 'creator/signup', {
    phone,
    code: LoggingOtpSender.lastCodeFor(phone),
    displayName: `${name} teaches`,
    legalName: name,
    stateCode: '29',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  token[name.toLowerCase()] = r.body.accessToken;
  return { id: r.body.tenantId, name: `${name} teaches` };
}

async function entry(s, title, slug) {
  const listing = randomUUID();
  const course = randomUUID();
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label, seller_kind)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 3, 'x', 'approved', now(), 'Ravi', 'creator') RETURNING id`,
    [id.open, id.branch, s.id, s.name, listing, course, title],
  );
  const r = await owner.query(
    `INSERT INTO network_catalogue_entry
       (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
        review_id, title, lesson_count, price_paise, gst_rate_bp, status, seller_kind, slug, seller_slug)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, 3, 49900, 1800, 'listed', 'creator', $9, $10) RETURNING id`,
    [id.open, id.branch, s.id, s.name, listing, course, review.rows[0].id, title, slug, `${slug}-seller`],
  );
  return { id: r.rows[0].id, slug, seller: s };
}

/** A purchase, written as the checkout leaves it. Returns its id. */
async function buy(phone, e, s, status = 'paid') {
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, phone]))
    .rows[0].id;
  const alias = await owner.query(
    `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING RETURNING id`,
    [id.open, id.branch, user, s.id],
  );
  const aliasId =
    alias.rows[0]?.id ??
    (
      await owner.query('SELECT id FROM network_buyer_alias WHERE user_id = $1 AND seller_tenant_id = $2', [
        user,
        s.id,
      ])
    ).rows[0].id;
  const p = await owner.query(
    `INSERT INTO network_purchase
       (tenant_id, branch_id, user_id, entry_id, alias_id, seller_tenant_id, seller_order_id, seller_payment_id,
        course_title, seller_name, price_paise, tax_paise, total_paise, status, paid_at, refunded_at, refund_days,
        refund_watch_limit_bp, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'x', $9, 100, 18, 118, $10, now(),
             CASE WHEN $10 = 'refunded' THEN now() END, 7, 2000, $11)
     RETURNING id`,
    [id.open, id.branch, user, e.id, aliasId, s.id, randomUUID(), randomUUID(), s.name, status, randomUUID()],
  );
  return p.rows[0].id;
}

let ips = 0;
async function call(who, method, path, payload) {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const get = (who, path) => call(who, 'GET', path);
const put = (who, path, body) => call(who, 'PUT', path, body);
const post = (who, path, body) => call(who, 'POST', path, body ?? {});

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

async function openSignUp(phone, fullName) {
  assert.equal((await call(null, 'POST', 'open/signup/otp', { phone })).status, 202);
  const r = await call(null, 'POST', 'open/signup', {
    phone,
    code: LoggingOtpSender.lastCodeFor(phone),
    fullName,
    adultConfirmed: true,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const audits = async (action) =>
  (await owner.query('SELECT reason FROM audit_event WHERE tenant_id = $1 AND action = $2', [id.open, action])).rows;
const rating = async (e) =>
  (await owner.query('SELECT rating_count, rating_total FROM network_catalogue_entry WHERE id = $1', [e.id])).rows[0];

test('a buyer rates a course they hold; editing keeps one review; a first name is all it shows', async () => {
  const before = await get('meena', `open/purchases/${id.meenaAlgebra}/review`);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.deepEqual([before.body.mayReview, before.body.review], [true, null]);

  const first = await put('meena', `open/purchases/${id.meenaAlgebra}/review`, { stars: 4, body: '  Clear and patient. ' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.body, 'Clear and patient.');
  assert.equal(first.body.reviewerName, 'Meena');
  assert.equal(first.body.editedAt, null);

  const edited = await put('meena', `open/purchases/${id.meenaAlgebra}/review`, { stars: 5, body: 'Even better on a second pass.' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.id, first.body.id, 'the same review');
  assert.ok(edited.body.editedAt);
  assert.deepEqual(await rating(id.algebra), { rating_count: 1, rating_total: 5 });
  assert.equal((await audits('market_review.written')).length, 1);
  assert.equal((await audits('market_review.edited')).length, 1);

  assert.equal((await put('arun', `open/purchases/${id.arunAlgebra}/review`, { stars: 2 })).status, 200);
  assert.equal((await put('dev', `open/purchases/${id.devAlgebra}/review`, { stars: 3, body: 'Fine.' })).status, 200);
  assert.equal((await put('meena', `open/purchases/${id.meenaGeometry}/review`, { stars: 1, body: 'Too fast.' })).status, 200);
  assert.equal((await put('dev', `open/purchases/${id.devTamil}/review`, { stars: 5, body: 'Vanakkam!' })).status, 200);
});

test('no review without the purchase: another’s, a refunded one, bad stars, signed out', async () => {
  assert.equal((await put('stranger', `open/purchases/${id.meenaAlgebra}/review`, { stars: 1 })).status, 404);
  assert.equal((await get('stranger', `open/purchases/${id.meenaAlgebra}/review`)).status, 404);
  assert.equal((await put('dev', `open/purchases/${id.devRefunded}/review`, { stars: 1 })).status, 409);
  assert.equal((await get('dev', `open/purchases/${id.devRefunded}/review`)).body.mayReview, false);
  assert.equal((await put('meena', `open/purchases/${id.meenaAlgebra}/review`, { stars: 6 })).status, 400);
  assert.equal((await put('meena', `open/purchases/${id.meenaAlgebra}/review`, { stars: 3, body: 'x'.repeat(2001) })).status, 400);
  assert.equal((await put(null, `open/purchases/${id.meenaAlgebra}/review`, { stars: 3 })).status, 401);
  // A creator is not an open learner.
  assert.equal((await put('asha', `open/purchases/${id.meenaAlgebra}/review`, { stars: 5 })).status, 403);
});

test('the course page: signed out, its summary, filters, sorts and pages', async () => {
  const all = await get(null, `market/courses/${id.algebra.slug}/reviews`);
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.deepEqual(all.body.summary, { average: 3.3, count: 3, byStars: [0, 1, 1, 0, 1] });
  assert.equal(all.body.total, 3);
  assert.deepEqual(all.body.items.map((r) => r.stars), [3, 2, 5], 'newest first');

  const high = await get(null, `market/courses/${id.algebra.slug}/reviews?sort=highest&pageSize=2`);
  assert.deepEqual(high.body.items.map((r) => r.stars), [5, 3]);
  assert.deepEqual([high.body.total, high.body.page, high.body.pageSize], [3, 1, 2]);
  const second = await get(null, `market/courses/${id.algebra.slug}/reviews?sort=highest&pageSize=2&page=2`);
  assert.deepEqual(second.body.items.map((r) => r.stars), [2]);

  const words = await get(null, `market/courses/${id.algebra.slug}/reviews?withWords=true`);
  assert.equal(words.body.total, 2, 'Arun wrote no words');
  const some = await get(null, `market/courses/${id.algebra.slug}/reviews?stars=2,3`);
  assert.deepEqual(some.body.items.map((r) => r.stars).sort(), [2, 3]);
  assert.equal(some.body.summary.count, 3, 'the summary ignores the filters');
  const found = await get(null, `market/courses/${id.algebra.slug}/reviews?q=second%20pass`);
  assert.equal(found.body.total, 1);

  assert.equal((await get(null, `market/courses/${id.algebra.slug}/reviews?stars=9`)).status, 400);
  assert.equal((await get(null, `market/courses/${id.algebra.slug}/reviews?pageSize=101`)).status, 400);
  assert.equal((await get(null, 'market/courses/no-such-course/reviews')).status, 404);

  const card = (await get(null, `market/courses/${id.algebra.slug}`)).body;
  assert.deepEqual([card.ratingAverage, card.ratingCount], [3.3, 3]);
  const best = await get(null, 'market/courses?sort=rating');
  assert.equal(best.body.items[0].slug, 'spoken-tamil', 'five stars from one review sorts first');
});

test('the creator: only their courses, filtered and counted per facet; a reply shows on the page', async () => {
  const mine = await get('asha', 'creator/reviews');
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.total, 4, 'Algebra three and Geometry one; not Ravi’s');
  assert.deepEqual(mine.body.facets.stars, [1, 1, 1, 0, 1]);
  assert.deepEqual([mine.body.facets.replied, mine.body.facets.unreplied], [0, 4]);

  const one = await get('asha', `creator/reviews?entryId=${id.geometry.id}`);
  assert.deepEqual(one.body.items.map((r) => r.courseTitle), ['Geometry Basics']);
  const low = await get('asha', 'creator/reviews?stars=1,2&sort=lowest');
  assert.deepEqual(low.body.items.map((r) => r.stars), [1, 2]);
  assert.deepEqual(low.body.facets.stars, [1, 1, 1, 0, 1], 'a facet ignores its own filter');
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await get('asha', `creator/reviews?from=${today}&to=${today}`)).body.total, 4);
  assert.equal((await get('asha', 'creator/reviews?from=2020-01-01&to=2020-01-02')).body.total, 0);

  const target = low.body.items[0];
  const replied = await put('asha', `creator/reviews/${target.id}/reply`, { body: 'Thank you - slower videos are coming.' });
  assert.equal(replied.status, 200, JSON.stringify(replied.body));
  assert.equal(replied.body.reply.sellerName, 'Asha teaches');
  assert.equal((await get('asha', 'creator/reviews?replied=true')).body.total, 1);
  assert.equal((await audits('market_review.replied')).length, 1);

  const page = await get(null, `market/courses/${id.geometry.slug}/reviews`);
  assert.equal(page.body.items[0].reply.body, 'Thank you - slower videos are coming.');

  // Another creator cannot see or answer them.
  assert.equal((await get('ravi', 'creator/reviews')).body.total, 1);
  assert.equal((await put('ravi', `creator/reviews/${target.id}/reply`, { body: 'Hi' })).status, 404);
  assert.equal((await put('asha', `creator/reviews/${target.id}/reply`, { body: '' })).status, 400);
  assert.equal((await get('meena', 'creator/reviews')).status, 403);
});

test('the platform hides a review with a reason: off the page and the average, and back', async () => {
  assert.equal((await get('meena', 'platform/market/reviews')).status, 403);
  const list = await get('read', `platform/market/reviews?entryId=${id.algebra.id}&sort=lowest`);
  assert.equal(list.status, 200);
  const two = list.body.items[0];
  assert.equal(two.stars, 2);
  assert.equal(two.sellerName, 'Asha teaches');

  assert.equal((await post('read', `platform/market/reviews/${two.id}/hide`, { reason: 'Abusive' })).status, 403);
  assert.equal((await post('mod', `platform/market/reviews/${two.id}/hide`, {})).status, 400);
  const hidden = await post('mod', `platform/market/reviews/${two.id}/hide`, { reason: 'Personal attack on the teacher' });
  assert.equal(hidden.status, 200, JSON.stringify(hidden.body));
  assert.equal(hidden.body.status, 'hidden');
  assert.equal((await post('mod', `platform/market/reviews/${two.id}/hide`, { reason: 'again' })).status, 409);

  const page = await get(null, `market/courses/${id.algebra.slug}/reviews`);
  assert.equal(page.body.total, 2);
  assert.deepEqual(page.body.summary, { average: 4, count: 2, byStars: [0, 0, 1, 0, 1] });
  assert.deepEqual(await rating(id.algebra), { rating_count: 2, rating_total: 8 });
  assert.equal((await get('read', 'platform/market/reviews?status=hidden')).body.total, 1);
  assert.equal((await get('asha', 'creator/reviews?stars=2')).body.items[0].status, 'hidden', 'the creator sees why it went');
  assert.equal((await get('arun', `open/purchases/${id.arunAlgebra}/review`)).body.review.status, 'hidden');
  assert.equal((await audits('market_review.hidden'))[0].reason, 'Personal attack on the teacher');

  assert.equal((await post('mod', `platform/market/reviews/${two.id}/show`)).status, 200);
  assert.deepEqual(await rating(id.algebra), { rating_count: 3, rating_total: 10 });
  assert.equal((await post('mod', `platform/market/reviews/${randomUUID()}/show`)).status, 404);
});

test('a writer takes their review down, and the average follows', async () => {
  assert.equal((await call('dev', 'DELETE', `open/purchases/${id.devAlgebra}/review`)).status, 204);
  assert.equal((await call('dev', 'DELETE', `open/purchases/${id.devAlgebra}/review`)).status, 404);
  assert.deepEqual(await rating(id.algebra), { rating_count: 2, rating_total: 7 });
  assert.equal((await audits('market_review.removed')).length, 1);
});

test('reviews stay in the open tenant: a seller tenant reads none of them directly', async () => {
  const c = new pg.Client({ connectionString: appUrl.toString() });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [id.asha.id]);
    assert.equal((await c.query('SELECT count(*)::int AS n FROM market_review')).rows[0].n, 0);
    await c.query('ROLLBACK');
  } finally {
    await c.end();
  }
});
