import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The marketplace catalogue, signed out (S4-API-17, ADR-0020), against the
 * real application.
 *
 * Must never happen: an unlisted, under-review or withdrawn course appearing;
 * a seller id, review note or listing id in a response; a school's rows being
 * reachable; a broken search ranking or a 500 on an empty result.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_market_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let app;
let base;
const id = {};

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
  process.env.MARKET_BROWSE_LIMIT = '1000';

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open]))
    .rows[0].id;
  id.sellerA = await seller('mk-seller-a', 'Greenwood Public');
  id.sellerB = await seller('mk-seller-b', 'Riverdale High');

  await entry(id.sellerA, 'Algebra Foundations', 'Equations and graphs for grade 9', 49900, 'listed', {
    category: 'school-subjects',
    subject: 'Mathematics',
  });
  await entry(id.sellerA, 'Geometry Basics', 'Triangles, circles and proofs', 29900, 'listed', {
    category: 'school-subjects',
    subject: 'Mathematics',
  });
  await entry(id.sellerB, 'Spoken Tamil', 'Conversation for beginners', 99900, 'listed', {
    category: 'languages',
    language: 'ta',
  });
  await entry(id.sellerB, 'Hidden Under Review Course', 'x', 10000, 'under_review');
  await entry(id.sellerB, 'Withdrawn Algebra Course', 'x', 10000, 'withdrawn');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function seller(slug, name) {
  const r = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]);
  return { id: r.rows[0].id, name };
}

async function entry(s, title, summary, price, status, o = {}) {
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 3, 'x', 'approved', now(), 'Ravi') RETURNING id`,
    [id.open, id.branch, s.id, s.name, randomUUID(), randomUUID(), title],
  );
  const r = await owner.query(
    `INSERT INTO network_catalogue_entry
       (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
        review_id, title, summary, subject_label, lesson_count, price_paise, gst_rate_bp, status,
        category_slug, language)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, $9, $10, 3, $11, 1800, $12, $13, $14) RETURNING id`,
    [
      id.open,
      id.branch,
      s.id,
      s.name,
      randomUUID(),
      randomUUID(),
      review.rows[0].id,
      title,
      summary,
      o.subject ?? null,
      price,
      status,
      o.category ?? null,
      o.language ?? 'en',
    ],
  );
  return r.rows[0].id;
}

const get = async (path) => {
  const res = await fetch(`${base}/v1/market/${path}`);
  return { status: res.status, body: await res.json() };
};
const titles = (page) => page.items.map((i) => i.title);

test('lists only on-sale courses, signed out', async () => {
  const { status, body } = await get('courses');
  assert.equal(status, 200);
  assert.deepEqual(titles(body).sort(), ['Algebra Foundations', 'Geometry Basics', 'Spoken Tamil']);
  assert.equal(body.nextCursor, null);
});

test('under review and withdrawn courses never appear, by list or by slug', async () => {
  const hidden = (await owner.query("SELECT slug FROM network_catalogue_entry WHERE status <> 'listed'")).rows;
  assert.equal(hidden.length, 2);
  for (const { slug } of hidden) assert.equal((await get(`courses/${slug}`)).status, 404);
  // a withdrawn course's words do not surface in search either
  const found = await get('courses?q=withdrawn');
  assert.deepEqual(titles(found.body), []);
});

test('no private field leaks', async () => {
  const { body } = await get('courses');
  const allowed = new Set([
    'id', 'slug', 'title', 'summary', 'classLabel', 'subjectLabel', 'categorySlug', 'language',
    'lessonCount', 'pricePaise', 'gstRateBp', 'taxPaise', 'totalPaise', 'seller', 'listedAt',
    // S4-API-34: the card's rating, from visible reviews.
    'ratingAverage', 'ratingCount',
  ]);
  for (const item of body.items) {
    for (const key of Object.keys(item)) assert.ok(allowed.has(key), `unexpected field ${key}`);
    assert.deepEqual(Object.keys(item.seller).sort(), ['name', 'slug']);
  }
  const text = JSON.stringify(body);
  for (const secret of [id.sellerA.id, id.sellerB.id, id.open]) assert.ok(!text.includes(secret));
});

test('a course page by slug, with tax worked out', async () => {
  const { body: list } = await get('courses?q=geometry');
  const { status, body } = await get(`courses/${list.items[0].slug}`);
  assert.equal(status, 200);
  assert.equal(body.title, 'Geometry Basics');
  assert.equal(body.pricePaise, 29900);
  assert.equal(body.totalPaise, body.pricePaise + body.taxPaise);
  assert.equal((await get('courses/no-such-course')).status, 404);
  assert.equal((await get('courses/NOT%20A%20SLUG')).status, 404);
});

test('search ranks the better match first and an empty result is an empty list', async () => {
  await entry(id.sellerA, 'Advanced Mathematics', 'Includes a short algebra revision', 59900, 'listed');
  const { body } = await get('courses?q=algebra');
  assert.equal(body.items[0].title, 'Algebra Foundations');
  assert.ok(titles(body).includes('Advanced Mathematics'));
  assert.ok(!titles(body).includes('Spoken Tamil'));

  const typo = await get('courses?q=algbra');
  assert.ok(titles(typo.body).includes('Algebra Foundations'));

  const none = await get('courses?q=zzzzqqqq');
  assert.equal(none.status, 200);
  assert.deepEqual(none.body, { items: [], nextCursor: null });
});

test('filters: category, language, price range, sort', async () => {
  assert.deepEqual(titles((await get('courses?category=languages')).body), ['Spoken Tamil']);
  assert.deepEqual(titles((await get('courses?language=ta')).body), ['Spoken Tamil']);
  const cheap = await get('courses?maxPricePaise=30000');
  assert.deepEqual(titles(cheap.body), ['Geometry Basics']);
  const asc = await get('courses?sort=price_asc');
  const prices = asc.body.items.map((i) => i.pricePaise);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal((await get('courses?minPricePaise=500&maxPricePaise=100')).status, 400);
  assert.equal((await get('courses?sort=bogus')).status, 400);
});

test('paging by cursor, and a forged cursor is refused', async () => {
  const first = await get('courses?limit=2');
  assert.equal(first.body.items.length, 2);
  assert.ok(first.body.nextCursor);
  const second = await get(`courses?limit=2&cursor=${first.body.nextCursor}`);
  const seen = new Set([...titles(first.body), ...titles(second.body)]);
  assert.equal(seen.size, first.body.items.length + second.body.items.length);
  assert.equal((await get('courses?cursor=garbage')).status, 400);
});

test('categories carry their on-sale counts', async () => {
  const { status, body } = await get('categories');
  assert.equal(status, 200);
  const by = Object.fromEntries(body.items.map((c) => [c.slug, c.courseCount]));
  assert.equal(by['school-subjects'], 2);
  assert.equal(by.languages, 1);
  assert.equal(by['exam-preparation'], 0);
});

test('a creator page lists only their on-sale courses', async () => {
  const { body: list } = await get('courses?q=tamil');
  const slug = list.items[0].seller.slug;
  const { status, body } = await get(`creators/${slug}`);
  assert.equal(status, 200);
  assert.equal(body.name, 'Riverdale High');
  assert.deepEqual(body.courses.map((c) => c.title), ['Spoken Tamil']);
  assert.equal(body.courseCount, 1);
  assert.equal((await get('creators/nobody')).status, 404);
});

test('slugs survive a retitle and a seller keeps one slug', async () => {
  const before = (await owner.query("SELECT slug, seller_slug FROM network_catalogue_entry WHERE title = 'Spoken Tamil'")).rows[0];
  await owner.query("UPDATE network_catalogue_entry SET title = 'Spoken Tamil Two' WHERE title = 'Spoken Tamil'");
  const after = (await owner.query("SELECT slug FROM network_catalogue_entry WHERE title = 'Spoken Tamil Two'")).rows[0];
  assert.equal(after.slug, before.slug);
  const sellers = (await owner.query('SELECT DISTINCT seller_slug FROM network_catalogue_entry WHERE seller_tenant_id = $1', [id.sellerB.id])).rows;
  assert.equal(sellers.length, 1);
});

test('the app role sees no other tenant: categories and entries are open-tenant rows only', async () => {
  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    // no tenant set: zero rows, never someone else's
    assert.equal((await appDb.query('SELECT 1 FROM network_catalogue_entry')).rowCount, 0);
    assert.equal((await appDb.query('SELECT 1 FROM market_category')).rowCount, 0);
    // a school tenant sees none of the open tenant's catalogue
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.sellerA.id]);
    assert.equal((await appDb.query('SELECT 1 FROM network_catalogue_entry')).rowCount, 0);
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});
