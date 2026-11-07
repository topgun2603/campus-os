import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The network catalogue (0094) and network sales (0095), S3-API-16.
 *
 * The open tenant and a selling school stay as blind to each other as two
 * schools are - proven as the application role, which is neither superuser
 * nor owner. Then the floor under the API: a course we have not reviewed
 * cannot be ordered, a lesson or price change takes it back to review, a
 * network order names nobody of the seller's, and a network buyer's seat and
 * purchase are kept until a refund, whatever the seller does.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_net_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;
const id = {};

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
  appUrl.username = 'campus_os_app';
  appUrl.password = 'campus_os_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  const open = await db.query(
    "SELECT t.id, b.id AS branch_id FROM tenant t JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'open'",
  );
  id.open = open.rows[0].id;
  id.openBranch = open.rows[0].branch_id;
  id.learner = (
    await db.query(
      "INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'Priya', '+919800000009', 'active') RETURNING id",
      [id.open],
    )
  ).rows[0].id;

  id.school = (await db.query("INSERT INTO tenant (slug, name) VALUES ('net-seller', 'Seller School') RETURNING id")).rows[0].id;
  id.branch = (
    await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.school])
  ).rows[0].id;
  id.creator = (
    await db.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Creator', 'c@seller.example', 'active') RETURNING id",
      [id.school],
    )
  ).rows[0].id;
  id.content = (
    await db.query(
      `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, author_user_id, visibility,
                                 school_review_state, school_reviewed_by, school_reviewed_at, duration_seconds)
       VALUES ($1, $2, 'video', 'Lesson one', 'staff', $3, 'premium', 'approved', $3, now(), 600) RETURNING id`,
      [id.school, id.branch, id.creator],
    )
  ).rows[0].id;
  id.course = (
    await db.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, owner_user_id, status, published_at)
       VALUES ($1, $2, 'Algebra', '2026-27', $3, 'published', now()) RETURNING id`,
      [id.school, id.branch, id.creator],
    )
  ).rows[0].id;
  await db.query(
    'INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)',
    [id.school, id.course, id.content],
  );
  id.listing = (
    await db.query(
      `INSERT INTO course_listing (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
                                   creator_user_id, creator_share_bp)
       VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 5000) RETURNING id`,
      [id.school, id.branch, id.course, id.creator],
    )
  ).rows[0].id;

  // The open tenant's side, as the API writes it at approval.
  id.review = (
    await db.query(
      `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
                                   seller_course_id, revision, course_title, lesson_count, submitted_by_label)
       VALUES ($1, $2, $3, 'Seller School', $4, $5, 1, 'Algebra', 1, 'Head') RETURNING id`,
      [id.open, id.openBranch, id.school, id.listing, id.course],
    )
  ).rows[0].id;
  id.entry = (
    await db.query(
      `INSERT INTO network_catalogue_entry (tenant_id, branch_id, seller_tenant_id, seller_name,
         seller_listing_id, seller_course_id, revision, review_id, title, lesson_count, price_paise, gst_rate_bp)
       VALUES ($1, $2, $3, 'Seller School', $4, $5, 1, $6, 'Algebra', 1, 49900, 1800) RETURNING id`,
      [id.open, id.openBranch, id.school, id.listing, id.course, id.review],
    )
  ).rows[0].id;
  id.alias = (
    await db.query(
      `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id)
       VALUES ($1, $2, $3, $4) RETURNING id, ref`,
      [id.open, id.openBranch, id.learner, id.school],
    )
  ).rows[0];
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** One transaction as the application role, in one tenant. */
async function as(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn(app);
    await app.query('COMMIT');
    return result;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

const count = (client, table) => client.query(`SELECT count(*)::int AS n FROM ${table}`).then((r) => r.rows[0].n);

const approve = () =>
  db.query(
    `UPDATE course_listing SET network_review_state = 'approved', network_submitted_at = now(),
            network_reviewed_at = now(), network_reviewer_label = 'Reviewer' WHERE id = $1`,
    [id.listing],
  );

const networkOrder = (client, key, over = {}) =>
  client.query(
    `INSERT INTO course_order
       (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, network_buyer_ref, seats,
        unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac, creator_share_bp,
        creator_paise, school_paise, idempotency_key, supplier_gstin, place_of_supply)
     VALUES ($1, $2, $3, $4, 'network', $5, $6, 1, 49900, 49900, 1800, 8982, 58882, '999293', 0, 0,
             49900, $7, NULL, NULL)
     RETURNING id`,
    [id.school, id.branch, id.course, id.listing, over.buyer ?? null, over.ref ?? id.alias.ref, key],
  );

// ============================================================ isolation

test('the open tenant reads none of the seller’s courses, listings, orders or seats', async () => {
  await as(id.open, async (c) => {
    for (const table of ['course', 'course_item', 'content_item', 'course_listing', 'course_order', 'course_entitlement', 'payment']) {
      assert.equal(await count(c, table), 0, table);
    }
    // And its own catalogue, which is a copy.
    assert.equal(await count(c, 'network_catalogue_entry'), 1);
  });
});

test('the seller reads none of the open tenant’s catalogue, queue, aliases or purchases', async () => {
  await as(id.school, async (c) => {
    for (const table of ['network_catalogue_entry', 'network_review', 'network_buyer_alias', 'network_purchase', 'family', 'learner_profile']) {
      assert.equal(await count(c, table), 0, table);
    }
  });
});

test('nothing network-side can be written into a school, or pointed at another tenant’s row', async () => {
  await assert.rejects(
    as(id.school, (c) =>
      c.query(
        `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id)
         VALUES ($1, $2, $3, $4)`,
        [id.school, id.branch, id.creator, id.open],
      ),
    ),
    /tenant of kind open/,
  );
  // The open tenant cannot write a row claiming to be the school's.
  await assert.rejects(
    as(id.open, (c) =>
      c.query(
        `INSERT INTO course_listing (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
                                     creator_user_id, creator_share_bp)
         VALUES ($1, $2, $3, 100, 0, '9992', $4, 0)`,
        [id.school, id.branch, id.course, id.creator],
      ),
    ),
    /row-level security/,
  );
});

// ======================================================== review is the floor

test('an unreviewed course cannot be ordered by a network buyer', async () => {
  await assert.rejects(
    as(id.school, (c) => networkOrder(c, 'net:unreviewed')),
    /not approved for sale to the network/,
  );
  await db.query("UPDATE course_listing SET network_review_state = 'pending', network_submitted_at = now() WHERE id = $1", [id.listing]);
  await assert.rejects(as(id.school, (c) => networkOrder(c, 'net:pending')), /not approved/);
});

test('a network order names nobody of the seller’s', async () => {
  await approve();
  await assert.rejects(
    as(id.school, (c) => networkOrder(c, 'net:with-user', { buyer: id.creator })),
    /course_order_target_matches_kind/,
  );
  // And a school sale cannot carry a network number.
  await assert.rejects(
    as(id.school, (c) =>
      c.query(
        `INSERT INTO course_order
           (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, network_buyer_ref, seats,
            unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac, creator_share_bp,
            creator_paise, school_paise, idempotency_key)
         VALUES ($1, $2, $3, $4, 'self', $5, $6, 1, 100, 100, 0, 0, 100, '9992', 0, 0, 100, 'self:ref')`,
        [id.school, id.branch, id.course, id.listing, id.creator, id.alias.ref],
      ),
    ),
    /course_order_network_buyer_ref/,
  );
});

test('a lesson change sends an approved course back for review, and it cannot be ordered', async () => {
  await approve();
  const ok = await as(id.school, (c) => networkOrder(c, 'net:approved'));
  assert.ok(ok.rows[0].id);

  const before = (await db.query('SELECT network_revision FROM course_listing WHERE id = $1', [id.listing])).rows[0];
  await as(id.school, (c) => c.query("UPDATE content_item SET title = 'Lesson one, revised' WHERE id = $1", [id.content]));
  const after = (await db.query('SELECT network_review_state, network_revision FROM course_listing WHERE id = $1', [id.listing])).rows[0];
  assert.equal(after.network_review_state, 'changed');
  assert.equal(after.network_revision, before.network_revision + 1);
  await assert.rejects(as(id.school, (c) => networkOrder(c, 'net:after-change')), /not approved/);

  // A playlist edit does the same.
  await approve();
  await as(id.school, (c) =>
    c.query('UPDATE course_item SET is_required = NOT is_required WHERE course_id = $1', [id.course]),
  );
  assert.equal(
    (await db.query('SELECT network_review_state FROM course_listing WHERE id = $1', [id.listing])).rows[0].network_review_state,
    'changed',
  );

  // A review stamp on the lesson is not a change to it.
  await approve();
  await db.query("UPDATE content_item SET school_review_note = 'fine' WHERE id = $1", [id.content]);
  assert.equal(
    (await db.query('SELECT network_review_state FROM course_listing WHERE id = $1', [id.listing])).rows[0].network_review_state,
    'approved',
  );
});

test('a price change on an approved course sends it back for review', async () => {
  await approve();
  await as(id.school, (c) => c.query('UPDATE course_listing SET price_paise = 59900 WHERE id = $1', [id.listing]));
  assert.equal(
    (await db.query('SELECT network_review_state FROM course_listing WHERE id = $1', [id.listing])).rows[0].network_review_state,
    'changed',
  );
  await db.query('UPDATE course_listing SET price_paise = 49900 WHERE id = $1', [id.listing]);
});

// ===================================================== kept until refunded

test('a network seat is revoked only by its order’s refund, whatever the seller does', async () => {
  await approve();
  const order = (await as(id.school, (c) => networkOrder(c, 'net:seat'))).rows[0].id;
  const seat = (
    await as(id.school, (c) =>
      c.query(
        `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, network_buyer_ref)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.school, id.branch, id.course, order, id.alias.ref],
      ),
    )
  ).rows[0].id;

  // The seller withdraws and leaves. The seat stays.
  await db.query("UPDATE course_listing SET network_review_state = 'withdrawn', on_sale = false WHERE id = $1", [id.listing]);
  await db.query("UPDATE tenant SET status = 'closed' WHERE id = $1", [id.school]);
  await assert.rejects(
    as(id.school, (c) =>
      c.query(
        "UPDATE course_entitlement SET status = 'revoked', revoked_at = now(), revoke_reason = 'left' WHERE id = $1",
        [seat],
      ),
    ),
    /revoked only by refunding/,
  );
  // Nor handed to another buyer.
  await assert.rejects(
    as(id.school, (c) =>
      c.query('UPDATE course_entitlement SET network_buyer_ref = gen_random_uuid() WHERE id = $1', [seat]),
    ),
    /cannot be handed/,
  );
  await db.query("UPDATE tenant SET status = 'active' WHERE id = $1", [id.school]);

  // A seat with neither a person nor a number, or with two holders, is refused.
  await assert.rejects(
    as(id.school, (c) =>
      c.query(
        `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, network_buyer_ref, holder_user_id)
         VALUES ($1, $2, $3, $4, gen_random_uuid(), $5)`,
        [id.school, id.branch, id.course, order, id.creator],
      ),
    ),
    /course_entitlement_one_holder/,
  );
});

test('a paid network purchase moves only to refunded, and a closed one never reopens', async () => {
  const purchase = (
    await as(id.open, (c) =>
      c.query(
        `INSERT INTO network_purchase
           (tenant_id, branch_id, user_id, entry_id, alias_id, seller_tenant_id, seller_order_id,
            seller_payment_id, course_title, seller_name, price_paise, tax_paise, total_paise,
            refund_days, refund_watch_limit_bp, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, gen_random_uuid(), gen_random_uuid(), 'Algebra', 'Seller School',
                 49900, 8982, 58882, 7, 2000, 'order:x')
         RETURNING id`,
        [id.open, id.openBranch, id.learner, id.entry, id.alias.id, id.school],
      ),
    )
  ).rows[0].id;

  await as(id.open, (c) => c.query("UPDATE network_purchase SET status = 'paid', paid_at = now() WHERE id = $1", [purchase]));
  for (const status of ['pending', 'failed']) {
    await assert.rejects(
      as(id.open, (c) => c.query('UPDATE network_purchase SET status = $2 WHERE id = $1', [purchase, status])),
      /cannot move from paid/,
    );
  }
  await as(id.open, (c) =>
    c.query("UPDATE network_purchase SET status = 'refunded', refunded_at = now() WHERE id = $1", [purchase]),
  );
  await assert.rejects(
    as(id.open, (c) => c.query("UPDATE network_purchase SET status = 'paid', refunded_at = NULL WHERE id = $1", [purchase])),
    /cannot move from refunded/,
  );

  // Refund terms outside the policy's sane range are refused.
  await assert.rejects(
    as(id.open, (c) => c.query('UPDATE network_purchase SET refund_watch_limit_bp = 20000 WHERE id = $1', [purchase])),
    /refund_terms_sane/,
  );
});

test('a rejection is explained, and one pending review per listing', async () => {
  await assert.rejects(
    as(id.open, (c) =>
      c.query(
        "UPDATE network_review SET decision = 'rejected', decided_at = now(), decided_by_label = 'R' WHERE id = $1",
        [id.review],
      ),
    ),
    /rejection_explained/,
  );
  await assert.rejects(
    as(id.open, (c) =>
      c.query(
        `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
                                     seller_course_id, revision, course_title, lesson_count, submitted_by_label)
         VALUES ($1, $2, $3, 'Seller School', $4, $5, 2, 'Algebra', 1, 'Head')`,
        [id.open, id.openBranch, id.school, id.listing, id.course],
      ),
    ),
    /network_review_one_pending/,
  );
});
