import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Courses that can be bought (0043): what the database refuses.
 *
 * The API tests drive the happy and unhappy paths. These pin the invariants
 * that must hold whatever a service does: the split meets to the paisa, the
 * total is the price plus the tax, a paid order has an invoice and an unpaid
 * one does not, a person holds one live seat per course, a refunded payment
 * keeps its payout, and none of it is visible from another school.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_commerce_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();

  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
async function school() {
  n += 1;
  const slug = `buy-${n}-${Date.now().toString(36)}`;
  const tenant = (await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]))
    .rows[0].id;
  const branch = (
    await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'M', 'Main') RETURNING id", [tenant])
  ).rows[0].id;
  const user = (
    await db.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Maker', $2, 'active') RETURNING id",
      [tenant, `${slug}@example.test`],
    )
  ).rows[0].id;
  const course = (
    await db.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, status, published_at)
       VALUES ($1, $2, 'Masterclass', '2026-27', 'published', now()) RETURNING id`,
      [tenant, branch],
    )
  ).rows[0].id;
  const listing = (
    await db.query(
      `INSERT INTO course_listing
         (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac, creator_user_id,
          creator_share_bp)
       VALUES ($1, $2, $3, 9999, 1800, '999293', $4, 3333) RETURNING id`,
      [tenant, branch, course, user],
    )
  ).rows[0].id;
  return { tenant, branch, user, course, listing };
}

/** A pending self order, with its numbers overridable to break one rule at a time. */
const order = (s, over = {}) => {
  const row = {
    seats: 1,
    unit: 9999,
    price: 9999,
    tax: 1800,
    total: 11799,
    creator: 3332,
    school: 6667,
    status: 'pending',
    split: 'none',
    ...over,
  };
  return db.query(
    `INSERT INTO course_order
       (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, seats,
        unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
        creator_user_id, creator_share_bp, creator_paise, school_paise, status, split_state,
        idempotency_key)
     VALUES ($1, $2, $3, $4, 'self', $5, $6, $7, $8, 1800, $9, $10, '999293', $5, 3333, $11, $12,
             $13, $14, $15)
     RETURNING id`,
    [
      s.tenant,
      s.branch,
      s.course,
      s.listing,
      s.user,
      row.seats,
      row.unit,
      row.price,
      row.tax,
      row.total,
      row.creator,
      row.school,
      row.status,
      row.split,
      randomUUID(),
    ],
  );
};

test('the financial year turns at midnight in India, not in UTC', async () => {
  const fy = async (at) =>
    (await db.query('SELECT app_financial_year($1::timestamptz) AS y', [at])).rows[0].y;
  assert.equal(await fy('2027-03-31T18:29:59Z'), '2026-27');
  assert.equal(await fy('2027-03-31T18:30:00Z'), '2027-28');
  assert.equal(await fy('2099-12-31T00:00:00Z'), '2099-00');
});

test('a well-formed order goes in', async () => {
  const s = await school();
  const { rows } = await order(s);
  assert.ok(rows[0].id);
});

test('the creator’s and the school’s shares must add up to the price, to the paisa', async () => {
  const s = await school();
  await assert.rejects(order(s, { creator: 3333 }), /course_order_split_is_exact/);
});

test('the total is the price plus the tax, and the price is the seats', async () => {
  const s = await school();
  await assert.rejects(order(s, { total: 11800 }), /course_order_total_is_price_and_tax/);
  await assert.rejects(order(s, { price: 10000, school: 6668 }), /course_order_price_is_seats/);
});

test('a paid order must carry its invoice, and the split must be held', async () => {
  const s = await school();
  await assert.rejects(order(s, { status: 'paid', split: 'held' }), /course_order_invoice_when_paid/);
  await assert.rejects(order(s, { split: 'held' }), /course_order_split_follows_status/);
});

test('a refund needs a reason', async () => {
  const s = await school();
  const id = (await order(s)).rows[0].id;
  await assert.rejects(
    db.query("UPDATE course_order SET status = 'refunded', split_state = 'reversed', refunded_at = now() WHERE id = $1", [id]),
    /course_order_refund_is_complete|course_order_invoice_when_paid/,
  );
});

test('one live seat per person per course, and a revoked one does not count', async () => {
  const s = await school();
  const id = (await order(s)).rows[0].id;
  const grant = () =>
    db.query(
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, holder_user_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [s.tenant, s.branch, s.course, id, s.user],
    );
  const first = (await grant()).rows[0].id;
  await assert.rejects(grant(), /course_entitlement_one_live_per_user/);

  await db.query(
    "UPDATE course_entitlement SET status = 'revoked', revoked_at = now(), revoke_reason = 'Refunded' WHERE id = $1",
    [first],
  );
  assert.ok((await grant()).rows[0].id, 'buying again after a refund is a new seat');
});

test('an entitlement has exactly one holder', async () => {
  const s = await school();
  const id = (await order(s)).rows[0].id;
  await assert.rejects(
    db.query(
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id) VALUES ($1, $2, $3, $4)`,
      [s.tenant, s.branch, s.course, id],
    ),
    /course_entitlement_one_holder/,
  );
});

test('a payment may pay a course order, and only one payment per order', async () => {
  const s = await school();
  const id = (await order(s)).rows[0].id;
  const pay = (key) =>
    db.query(
      `INSERT INTO payment (tenant_id, branch_id, course_order_id, amount_paise, method, status,
                            escrow_state, provider, idempotency_key)
       VALUES ($1, $2, $3, 11799, 'upi', 'pending', 'held', 'razorpay', $4) RETURNING id`,
      [s.tenant, s.branch, id, key],
    );
  const payment = (await pay('a')).rows[0].id;
  await assert.rejects(pay('b'), /payment_one_per_course_order/);

  // Settled into a payout, then refunded: it keeps the payout it arrived in.
  const settlement = (
    await db.query(
      `INSERT INTO settlement (tenant_id, provider, provider_ref, gross_paise, net_paise, settled_on)
       VALUES ($1, 'razorpay', 'setl_x', 11799, 11799, current_date) RETURNING id`,
      [s.tenant],
    )
  ).rows[0].id;
  await db.query(
    `UPDATE payment SET status = 'succeeded', paid_at = now(), escrow_state = 'settled',
                        settled_at = now(), settlement_id = $2 WHERE id = $1`,
    [payment, settlement],
  );
  await db.query("UPDATE payment SET status = 'refunded', escrow_state = 'refunded' WHERE id = $1", [
    payment,
  ]);
  const { rows } = await db.query('SELECT settlement_id FROM payment WHERE id = $1', [payment]);
  assert.equal(rows[0].settlement_id, settlement);
});

test('another school reads none of it, and its entitlement answers no', async () => {
  const mine = await school();
  const theirs = await school();
  const id = (await order(mine)).rows[0].id;
  await db.query(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, visibility,
                               school_review_state, school_reviewed_by, school_reviewed_at)
     VALUES ($1, $2, 'notes', 'Premium notes', 'staff', 'premium', 'approved', $3, now())`,
    [mine.tenant, mine.branch, mine.user],
  );
  const content = (
    await db.query("SELECT id FROM content_item WHERE tenant_id = $1 AND title = 'Premium notes'", [
      mine.tenant,
    ])
  ).rows[0].id;
  await db.query(
    'INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)',
    [mine.tenant, mine.course, content],
  );
  await db.query(
    `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, holder_user_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [mine.tenant, mine.branch, mine.course, id, mine.user],
  );

  const as = async (tenant, sql, params = []) => {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      return (await app.query(sql, params)).rows;
    } finally {
      await app.query('ROLLBACK');
    }
  };

  const entitled = 'SELECT course_content_entitled($1, $2) AS yes';
  assert.equal((await as(mine.tenant, entitled, [content, mine.user]))[0].yes, true);
  assert.equal((await as(theirs.tenant, entitled, [content, mine.user]))[0].yes, false);

  for (const table of ['course_listing', 'course_order', 'course_entitlement']) {
    const own = await as(mine.tenant, `SELECT count(*) FROM ${table}`);
    assert.ok(Number(own[0].count) >= 1, `${table} hid a school's own rows`);
    const other = await as(theirs.tenant, `SELECT count(*) FROM ${table} WHERE tenant_id = $1`, [
      mine.tenant,
    ]);
    assert.equal(Number(other[0].count), 0, `${table} leaked across schools`);
  }

  // And it cannot write one into the other school either.
  await assert.rejects(
    as(
      theirs.tenant,
      `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, holder_user_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [mine.tenant, mine.branch, mine.course, id, mine.user],
    ),
    /row-level security/,
  );
});
