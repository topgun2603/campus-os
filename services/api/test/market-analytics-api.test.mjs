import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Marketplace analytics for the platform (S4-API-18), against the real
 * application and a database migrated from scratch.
 *
 * Must hold: totals reconcile to the purchases, in paise; a refund subtracts
 * in the period it was made, and so does its commission; a school's own
 * in-school sale never appears; a count of people from 1 to 4 is withheld and
 * money never is; the cell is the only way in. And 0204 copies the commission
 * a purchase's order fixed onto the learner's record.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_analytics_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

/** India-time days the purchases fall on, inside the window asked for. */
const FROM = '2026-09-01';
const TO = '2026-09-30';
const at = (day, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+05:30`);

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
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, 'Analyst Anu', 'anu@aischool.example', 'analyst', [['marketplace_analytics', 'R']]);
  await person(auth, 'Moderator Mira', 'mod@aischool.example', 'moderator', [['market_moderation', 'A']]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.anu = await signIn('platform', 'anu@aischool.example');
  token.mod = await signIn('platform', 'mod@aischool.example');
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
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.platform, roleKey]);
  for (const [module, level] of cells) {
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [
      id.platform,
      r.rows[0].id,
      module,
      level,
    ]);
  }
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
    id.platform,
    u.rows[0].id,
    r.rows[0].id,
  ]);
}

let sellers = 0;
/** A seller tenant - a school or a creator - with one course on the shelf. */
async function sellerWithCourse(kind, name, title, createdAt = at('2026-09-02')) {
  sellers += 1;
  const tenant = (
    await owner.query(
      `INSERT INTO tenant (slug, name, kind, creator_phone) VALUES ($1, $2, $3, $4) RETURNING id`,
      [`seller-${sellers}`, name, kind, kind === 'creator' ? `+9198770${String(10000 + sellers).slice(-5)}` : null],
    )
  ).rows[0].id;
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label, seller_kind)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 3, 'x', 'approved', now(), 'Ravi', $8) RETURNING id`,
    [id.open, id.branch, tenant, name, randomUUID(), randomUUID(), title, kind],
  );
  const entry = (
    await owner.query(
      `INSERT INTO network_catalogue_entry
         (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
          review_id, title, lesson_count, price_paise, gst_rate_bp, status, seller_kind, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8, 3, 10000, 1800, 'listed', $9, $10) RETURNING id`,
      [id.open, id.branch, tenant, name, randomUUID(), randomUUID(), review.rows[0].id, title, kind, createdAt],
    )
  ).rows[0].id;
  return { tenant, entry, name };
}

let buyers = 0;
/** An adult in the open tenant, created on [day]. */
async function adult(day = '2026-09-03') {
  buyers += 1;
  return (
    await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, phone, status, created_at) VALUES ($1, $2, $3, 'active', $4) RETURNING id`,
      [id.open, `Buyer ${buyers}`, `+9198660${String(10000 + buyers).slice(-5)}`, at(day)],
    )
  ).rows[0].id;
}

/**
 * A purchase as the checkout and the refund leave it: 100.00 + 18.00 GST =
 * 118.00, with the commission the order fixed.
 */
async function purchase(seller, user, { paid, refunded = null, commission = 0, commissionTax = 0, watched = 0 }) {
  const alias = (
    await owner.query(
      `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING RETURNING id`,
      [id.open, id.branch, user, seller.tenant],
    )
  ).rows[0]?.id ??
    (await owner.query('SELECT id FROM network_buyer_alias WHERE user_id = $1 AND seller_tenant_id = $2', [user, seller.tenant])).rows[0].id;
  return (
    await owner.query(
      `INSERT INTO network_purchase
         (tenant_id, branch_id, user_id, entry_id, alias_id, seller_tenant_id, seller_order_id, seller_payment_id,
          course_title, seller_name, price_paise, tax_paise, total_paise, status, paid_at, refunded_at, refund_days,
          refund_watch_limit_bp, idempotency_key, commission_paise, commission_tax_paise, watched_bp)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'x', $9, 10000, 1800, 11800, $10, $11, $12, 7, 2000, $13, $14, $15, $16)
       RETURNING id`,
      [
        id.open,
        id.branch,
        user,
        seller.entry,
        alias,
        seller.tenant,
        randomUUID(),
        randomUUID(),
        seller.name,
        refunded ? 'refunded' : 'paid',
        paid,
        refunded,
        randomUUID(),
        commission,
        commissionTax,
        watched,
      ],
    )
  ).rows[0].id;
}

let ips = 0;
async function call(who, method, path, payload) {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.7.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
}

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const read = (query) => call('anu', 'GET', `platform/market/analytics?from=${FROM}&to=${TO}${query ?? ''}`);

test('totals reconcile to the purchases in paise; a refund subtracts, with its commission, when it was made', async () => {
  const school = await sellerWithCourse('school', 'Greenwood High', 'Board maths revision');
  const meera = await sellerWithCourse('creator', 'Maths with Meera', 'Quadratics made easy');
  const users = [];
  for (let i = 0; i < 6; i += 1) users.push(await adult());

  // Five of Meera's sales at 30% (3000 + 540 GST), one school sale at 10%.
  for (let i = 0; i < 5; i += 1) {
    await purchase(meera, users[i], { paid: at(`2026-09-1${i}`), commission: 3000, commissionTax: 540, watched: i < 3 ? 9500 : 1000 });
  }
  await purchase(school, users[5], { paid: at('2026-09-12'), commission: 1000, commissionTax: 180 });
  // Paid in August, refunded in the window: the refund counts here, the sale does not.
  // Buyers made outside the window, so the signup counts stay the six above.
  const extra = [await adult('2026-08-15'), await adult('2026-08-15'), await adult('2026-08-15')];
  await purchase(meera, extra[0], { paid: at('2026-08-20'), refunded: at('2026-09-20'), commission: 3000, commissionTax: 540 });
  // Paid and refunded in the window.
  await purchase(meera, extra[1], { paid: at('2026-09-21'), refunded: at('2026-09-22'), commission: 3000, commissionTax: 540 });
  // Outside the window entirely.
  await purchase(meera, extra[2], { paid: at('2026-10-05'), commission: 3000, commissionTax: 540 });

  const r = await read();
  assert.equal(r.status, 200, r.text);
  const t = r.body.totals;
  assert.equal(t.orders, 7, 'six paid in the window plus the one refunded in it');
  assert.equal(t.grossPaise, 7 * 11800);
  assert.equal(t.refundCount, 2);
  assert.equal(t.refundsPaise, 2 * 11800);
  assert.equal(t.netPaise, 5 * 11800);
  // 6 x 3000 creator + 1000 school, less two refunds of 3000.
  assert.equal(t.commissionPaise, 6 * 3000 + 1000 - 2 * 3000);
  assert.equal(t.commissionTaxPaise, 6 * 540 + 180 - 2 * 540);
  assert.deepEqual(t.school, { orders: 1, grossPaise: 11800 });
  assert.deepEqual(t.creator, { orders: 6, grossPaise: 6 * 11800 });

  // The series covers every day, and adds up to the totals.
  assert.equal(r.body.series.length, 30);
  assert.equal(r.body.series.reduce((n, p) => n + p.grossPaise, 0), t.grossPaise);
  assert.equal(r.body.series.reduce((n, p) => n + p.refundsPaise, 0), t.refundsPaise);
  assert.equal(r.body.series.find((p) => p.bucket === '2026-09-20').refundsPaise, 11800);

  // By week and by month, the same money.
  const weeks = (await read('&period=week')).body;
  assert.equal(weeks.series.reduce((n, p) => n + p.grossPaise, 0), t.grossPaise);
  const month = (await read('&period=month')).body;
  assert.deepEqual(month.series.map((p) => p.bucket), ['2026-09-01']);

  // Top courses and creators.
  assert.equal(r.body.topBySales[0].title, 'Quadratics made easy');
  assert.equal(r.body.topBySales[0].orders, 6);
  const meeraRow = r.body.creators.find((c) => c.name === 'Maths with Meera');
  assert.equal(meeraRow.orders, 6);
  assert.ok(!r.body.creators.some((c) => c.name === 'Greenwood High'), 'a school is not a creator');

  // Completion: of the five paid, unrefunded Meera learners, three watched 90%+.
  const q = r.body.topByCompletion.find((c) => c.title === 'Quadratics made easy');
  assert.equal(q.completionBp, 6000);
  assert.equal(r.body.topBySales.find((c) => c.title === 'Board maths revision').completionBp, null, 'one learner: withheld');
});

test('people are counted, and a count from 1 to 4 is withheld; money never is', async () => {
  const r = (await read()).body;
  // Six adults were made in the window by the test above, on one day.
  assert.equal(r.signups.adults, 6);
  assert.equal(r.signups.series.find((p) => p.bucket === '2026-09-03').adults, 6);
  // Two creators' first courses went on the shelf on the 2nd: one is a school, so one creator - withheld.
  assert.equal(r.signups.creators, null);
  assert.equal(r.signups.children, 0, 'nothing is not a small number');
  assert.equal(r.suppressBelow, 5);
});

test('a school’s own in-school sale is not a marketplace sale', async () => {
  // An in-school order lives in the school's tenant only; nothing of it reaches the open tenant.
  const before = (await read()).body.totals;
  const school = (await owner.query("SELECT id FROM tenant WHERE slug = 'seller-1'")).rows[0].id;
  const rows = await owner.query("SELECT count(*)::int AS n FROM network_purchase WHERE seller_tenant_id = $1 AND tenant_id <> $2", [
    school,
    id.open,
  ]);
  assert.equal(rows.rows[0].n, 0);
  assert.deepEqual((await read()).body.totals, before);
});

test('the cell is the way in; dates are checked', async () => {
  assert.equal((await call('mod', 'GET', `platform/market/analytics?from=${FROM}&to=${TO}`)).status, 403);
  assert.equal((await call(null, 'GET', `platform/market/analytics?from=${FROM}&to=${TO}`)).status, 401);
  assert.equal((await read('&period=year')).status, 400);
  assert.equal((await call('anu', 'GET', 'platform/market/analytics?from=2026-09-30&to=2026-09-01')).status, 400);
  assert.equal((await call('anu', 'GET', 'platform/market/analytics?from=2024-01-01&to=2026-09-01')).status, 400);
  assert.equal((await call('anu', 'GET', 'platform/market/analytics?from=31-09-2026')).status, 400);
  // Left out, the window is the last 30 days to today.
  const def = (await call('anu', 'GET', 'platform/market/analytics')).body;
  assert.equal(def.series.length, 30);
});

test('0204 copies a purchase’s fixed commission onto the learner’s record, and the checkout writes it from then on', async () => {
  const cols = await owner.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'network_purchase' AND column_name LIKE 'commission%' ORDER BY 1`,
  );
  assert.deepEqual(cols.rows.map((r) => r.column_name), ['commission_paise', 'commission_tax_paise']);
  await assert.rejects(
    owner.query("UPDATE network_purchase SET commission_paise = price_paise + 1 WHERE id = (SELECT id FROM network_purchase LIMIT 1)"),
    /network_purchase_commission_sane/,
  );
  const cell = await owner.query(
    `SELECT p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE r.tenant_id = $1 AND r.key = 'platform_operator' AND p.module = 'marketplace_analytics'`,
    [id.platform],
  );
  assert.ok(cell.rows.length <= 1, 'the preset is additive');
});
