import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The platform's commission on a network sale (S2-PAY-14, ADR-0015), against
 * the real application and a fake Razorpay.
 *
 * What must never happen:
 *
 * - a commission taken at a rate nobody set, or on the GST the learner paid;
 * - the two legs of an order summing to anything but the order;
 * - the commission resting in the platform's parent balance, or landing in
 *   the seller's settlement;
 * - a refund that leaves either leg standing without saying so;
 * - a commission larger than what the seller keeps;
 * - a school reading, or writing, the platform's terms;
 * - any of it without an audit row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_commission_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
const SELLER_GSTIN = '33AAATG0001A1ZZ';
const PLATFORM_ACCOUNT = 'acc_platform_commission';
const SELLER_ACCOUNT = 'acc_comm_seller';

// 49900 paise at 18% GST is 58882. 10% of the taxable 49900 is 4990, and 18%
// GST on 4990 is 898.2, which rounds to 898: a platform leg of 5888.
const TOTAL = 58882;
const COMMISSION = 4990;
const COMMISSION_TAX = 898;
const PLATFORM_LEG = COMMISSION + COMMISSION_TAX;
const SELLER_LEG = TOTAL - PLATFORM_LEG;

let owner;
let appDb;
let app;
let base;
let fake;
let LoggingOtpSender;
let split;
let razorpay;
let settlements;
const id = {};
const token = {};
const orders = [];
const refunds = [];
/** What the fake reports: transfers in the window, and each payment's transfers. */
const stub = { transfers: [], byPayment: new Map() };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      const url = request.url ?? '';
      if (request.method === 'POST' && url === '/orders') {
        const sent = JSON.parse(body);
        const order = {
          id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          amount: sent.amount,
          currency: 'INR',
          receipt: sent.receipt,
          status: 'created',
        };
        orders.push({ ...order, transfers: sent.transfers });
        response.end(JSON.stringify(order));
        return;
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(url);
      if (request.method === 'POST' && refund) {
        refunds.push({ paymentId: refund[1], body: JSON.parse(body) });
        response.end(
          JSON.stringify({ id: `rfnd_${randomUUID().slice(0, 8)}`, payment_id: refund[1], status: 'processed' }),
        );
        return;
      }
      const legs = /^\/payments\/([^/]+)\/transfers$/.exec(url);
      if (request.method === 'GET' && legs) {
        response.end(JSON.stringify({ items: stub.byPayment.get(legs[1]) ?? [] }));
        return;
      }
      if (request.method === 'GET' && url.startsWith('/transfers?')) {
        const query = new URLSearchParams(url.slice('/transfers?'.length));
        const settlement = query.get('recipient_settlement_id');
        const items =
          Number(query.get('skip') ?? 0) > 0
            ? []
            : stub.transfers.filter((t) => !settlement || t.recipient_settlement_id === settlement);
        response.end(JSON.stringify({ items }));
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { description: 'no such thing' } }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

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
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  split = await import('../dist/payments/sale-split.js');
  razorpay = await import('../dist/payments/razorpay.js');
  settlements = await import('../dist/payments/settlements.service.js');
  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.openBranch = (
    await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])
  ).rows[0].id;
  id.seller = await school(auth, 'comm-seller', 'Greenwood Public');
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, id.platform, 'Reviewer Ravi', 'ops@aischool.example', 'platform_operator');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.seller = await signIn('comm-seller', 'head@comm-seller.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  for (const [who, phone] of [
    ['zero', '+919833000001'],
    ['buyer', '+919833000002'],
    ['third', '+919833000003'],
  ]) {
    token[who] = await openSignUp(phone, `Learner ${who}`);
  }

  // Listed, offered and approved: on the shelf.
  const listed = await put('seller', `learning/courses/${id.seller.course}/listing`, LISTING(5000));
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal((await post('seller', `learning/courses/${id.seller.course}/listing/network`)).status, 200);
  const review = (await get('operator', 'platform/network/reviews')).body[0].id;
  assert.equal((await post('operator', `platform/network/reviews/${review}/approve`, { note: 'Looks good' })).status, 200);
  id.entry = (await get('zero', 'open/courses')).body[0].id;
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const LISTING = (creatorShareBp) => ({
  pricePaise: 49900,
  gstRateBp: 1800,
  hsnSac: '999293',
  creatorUserId: id.seller.head,
  creatorShareBp,
});

async function person(auth, tenantId, name, email, roleKey, cells = []) {
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, email],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    roleKey,
  ]);
  for (const [module, level] of cells) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, r.rows[0].id, module, level],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u.rows[0].id, r.rows[0].id],
  );
  return u.rows[0].id;
}

async function school(auth, slug, name) {
  const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]))
    .rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [tenantId, SELLER_GSTIN]);
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, SELLER_ACCOUNT],
  );
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );
  const classId = (
    await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
      [tenantId, branchId, YEAR],
    )
  ).rows[0].id;
  const head = await person(auth, tenantId, `Head of ${name}`, `head@${slug}.example`, 'principal', [
    ['smart_lms', 'A'],
    ['course_purchases', 'W'],
    ['invoicing_payments', 'A'],
  ]);
  const lesson = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, 'video', 'Quadratics', $3, 'staff', $4, 600, 'premium', 'approved', $4, now(),
               $5, 'video/mp4')
       RETURNING id`,
      [tenantId, branchId, classId, head, `${tenantId}/content/lesson`],
    )
  ).rows[0].id;
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, summary, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, 'Quadratics masterclass', 'Every method, worked.', $4, $5, 'published', now())
       RETURNING id`,
      [tenantId, branchId, classId, YEAR, head],
    )
  ).rows[0].id;
  await owner.query(
    'INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)',
    [tenantId, course, lesson],
  );
  return { tenantId, branchId, head, course };
}

let ips = 0;
const call = async (who, method, path, payload) => {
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
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body ?? {});
const put = (who, path, body) => call(who, 'PUT', path, body);

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

async function openSignUp(phone, fullName) {
  const otp = await call(null, 'POST', 'open/signup/otp', { phone });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call(null, 'POST', 'open/signup', { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName, adultConfirmed: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature },
    body: raw,
  });
  return { status: response.status, body: await response.json() };
};

const events = async (tenantId, action) =>
  (
    await owner.query('SELECT summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [
      tenantId,
      action,
    ])
  ).rows;

/** The seller's order behind a learner's purchase record. */
const sellerOrder = async (purchaseId) =>
  (await owner.query('SELECT seller_order_id FROM network_purchase WHERE id = $1', [purchaseId])).rows[0].seller_order_id;

/** New terms from a moment just past, as a migration or S2-PAY-16 would add them. */
const setRate = (rateBp, account, offsetSeconds) =>
  owner.query(
    `INSERT INTO network_commission
       (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label)
     VALUES ($1, $2, $3, 1800, $4, now() - make_interval(secs => $5), 'Test')`,
    [id.open, id.openBranch, rateBp, account, offsetSeconds],
  );

// ============================================================ arithmetic

test('the commission is floored on the taxable value, its GST rounds half up, and the legs sum', () => {
  const sale = split.saleAmounts({ unitPricePaise: 49900, seats: 1, gstRateBp: 1800, creatorShareBp: 5000 });
  const ten = split.commissionAmounts(sale, { rateBp: 1000, gstRateBp: 1800 });
  assert.deepEqual(ten, {
    commissionPaise: COMMISSION,
    commissionTaxPaise: COMMISSION_TAX,
    platformLegPaise: PLATFORM_LEG,
    sellerLegPaise: SELLER_LEG,
  });

  // 3.33% of 99.99 is 332.9667 paise: floored to 332, the fraction stays with
  // the seller. 18% of 332 is 59.76: rounded up to 60.
  const odd = split.saleAmounts({ unitPricePaise: 9999, seats: 1, gstRateBp: 0, creatorShareBp: 0 });
  const awkward = split.commissionAmounts(odd, { rateBp: 333, gstRateBp: 1800 });
  assert.equal(awkward.commissionPaise, 332);
  assert.equal(awkward.commissionTaxPaise, 60);
  assert.equal(awkward.platformLegPaise + awkward.sellerLegPaise, odd.totalPaise);

  // Exactly half a paisa of GST rounds up: 25 paise at 18% is 4.5.
  const half = split.saleAmounts({ unitPricePaise: 250, seats: 1, gstRateBp: 0, creatorShareBp: 0 });
  assert.equal(split.commissionAmounts(half, { rateBp: 1000, gstRateBp: 1800 }).commissionTaxPaise, 5);

  // Zero rate, and a rate that rounds to nothing on a one-rupee course: no leg.
  assert.equal(split.commissionAmounts(sale, { rateBp: 0, gstRateBp: 1800 }).platformLegPaise, 0);
  const rupee = split.saleAmounts({ unitPricePaise: 100, seats: 1, gstRateBp: 1800, creatorShareBp: 0 });
  const tiny = split.commissionAmounts(rupee, { rateBp: 99, gstRateBp: 1800 });
  assert.equal(tiny.platformLegPaise, 0);
  assert.equal(tiny.sellerLegPaise, rupee.totalPaise);

  // Never more than the seller keeps after the creator: a 100% creator share
  // leaves nothing to take a commission from.
  const allCreator = split.saleAmounts({ unitPricePaise: 49900, seats: 1, gstRateBp: 1800, creatorShareBp: 10000 });
  assert.throws(
    () => split.commissionAmounts(allCreator, { rateBp: 100, gstRateBp: 1800 }),
    split.CommissionExceedsSellerShare,
  );
  assert.throws(() => split.commissionAmounts(sale, { rateBp: 5001, gstRateBp: 1800 }), RangeError);
  assert.throws(() => split.commissionAmounts(sale, { rateBp: 10.5, gstRateBp: 1800 }), RangeError);
  assert.throws(() => split.commissionAmounts(sale, { rateBp: -1, gstRateBp: 1800 }), RangeError);
});

test('an order’s transfers: one leg with no commission, two that sum to the order with one', () => {
  const seller = { linkedAccount: SELLER_ACCOUNT };
  assert.deepEqual(
    razorpay.orderTransfers(seller, TOTAL, undefined, null).map((t) => [t.account, t.amount, t.on_hold]),
    [[SELLER_ACCOUNT, TOTAL, false]],
  );
  assert.equal(
    razorpay.orderTransfers(seller, TOTAL, undefined, { linkedAccount: PLATFORM_ACCOUNT, amountPaise: 0 }).length,
    1,
    'a leg of nothing is no leg',
  );
  const two = razorpay.orderTransfers(seller, TOTAL, { receipt: 'r' }, {
    linkedAccount: PLATFORM_ACCOUNT,
    amountPaise: PLATFORM_LEG,
  });
  assert.deepEqual(
    two.map((t) => [t.account, t.amount, t.on_hold]),
    [
      [SELLER_ACCOUNT, SELLER_LEG, false],
      [PLATFORM_ACCOUNT, PLATFORM_LEG, false],
    ],
  );
  assert.equal(two.reduce((sum, t) => sum + t.amount, 0), TOTAL);

  assert.throws(() =>
    razorpay.orderTransfers(seller, TOTAL, undefined, { linkedAccount: SELLER_ACCOUNT, amountPaise: 1 }),
  );
  assert.throws(() =>
    razorpay.orderTransfers(seller, TOTAL, undefined, { linkedAccount: PLATFORM_ACCOUNT, amountPaise: TOTAL }),
  );
  assert.throws(() =>
    razorpay.orderTransfers(seller, TOTAL, undefined, { linkedAccount: ' ', amountPaise: 1 }),
  );
});

test('a refund is reversed only when every leg is', () => {
  const full = { amountPaise: TOTAL, platformLegPaise: PLATFORM_LEG, refundedPaise: TOTAL };
  assert.equal(
    settlements.legsReversed({ ...full, schoolReversedPaise: SELLER_LEG, platformReversedPaise: PLATFORM_LEG }),
    'reversed',
  );
  assert.equal(
    settlements.legsReversed({ ...full, schoolReversedPaise: SELLER_LEG, platformReversedPaise: 0 }),
    'not_reversed',
    'the platform kept its commission',
  );
  assert.equal(
    settlements.legsReversed({ ...full, schoolReversedPaise: 0, platformReversedPaise: PLATFORM_LEG }),
    'not_reversed',
    'the school kept the fee',
  );
  // One leg, as ADR-0009 left it.
  assert.equal(
    settlements.legsReversed({
      amountPaise: TOTAL,
      platformLegPaise: 0,
      refundedPaise: TOTAL,
      schoolReversedPaise: TOTAL,
      platformReversedPaise: 0,
    }),
    'reversed',
  );
  // A partial refund at the aggregator: the legs together cover it.
  assert.equal(
    settlements.legsReversed({ ...full, refundedPaise: 1000, schoolReversedPaise: 600, platformReversedPaise: 400 }),
    'reversed',
  );
  assert.equal(
    settlements.legsReversed({ ...full, refundedPaise: 1000, schoolReversedPaise: 600, platformReversedPaise: 0 }),
    'not_reversed',
  );
});

// ================================================================ the terms

test('the terms are history: seeded at 0%, never changed, and a rate needs an account', async () => {
  const seeded = (
    await owner.query('SELECT * FROM network_commission WHERE tenant_id = $1 ORDER BY seller_kind', [id.open])
  ).rows;
  // A default for each kind of seller (0100, 0162), both taking nothing.
  assert.deepEqual(
    seeded.map((r) => [r.seller_kind, r.scope, r.rate_bp, r.platform_account_ref]),
    [
      ['creator', 'default', 0, null],
      ['school', 'default', 0, null],
    ],
  );

  await assert.rejects(owner.query('UPDATE network_commission SET rate_bp = 500'), /not changed or removed/);
  await assert.rejects(owner.query('DELETE FROM network_commission'), /not changed or removed/);
  await assert.rejects(setRate(1000, null, 1), /network_commission_rate_has_an_account/);
  await assert.rejects(setRate(5001, PLATFORM_ACCOUNT, 1), /network_commission_rate_sane/);
  await assert.rejects(setRate(1000, 'not-an-account', 1), /network_commission_account_shape/);
});

test('a school reads none of the platform’s terms and cannot write any (cross-tenant)', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.seller.tenantId]);
    const seen = await appDb.query('SELECT count(*)::int AS n FROM network_commission');
    assert.equal(seen.rows[0].n, 0, 'the seller sees no terms');
    await assert.rejects(
      appDb.query(
        `INSERT INTO network_commission (tenant_id, branch_id, rate_bp, decided_by_label)
         VALUES ($1, $2, 0, 'A school')`,
        [id.seller.tenantId, id.seller.branchId],
      ),
    );
  } finally {
    await appDb.query('ROLLBACK');
  }

  // With no tenant at all, nothing; in the open tenant, the terms.
  await appDb.query('BEGIN');
  try {
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM network_commission')).rows[0].n, 0);
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM network_commission')).rows[0].n, 2);
    await assert.rejects(appDb.query('UPDATE network_commission SET rate_bp = 900'), /permission denied/);
  } finally {
    await appDb.query('ROLLBACK');
  }

  // And the open tenant reads none of the seller's orders, commission or not.
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM course_order')).rows[0].n, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
});

// ============================================================ zero rate

test('at the seeded 0% a network sale is one leg to the seller, and records the rate', async () => {
  const opened = await post('zero', `open/courses/${id.entry}/purchases`, {});
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.amountPaise, TOTAL);

  const asked = orders.find((o) => o.id === opened.body.orderId);
  assert.deepEqual(asked.transfers.map((t) => [t.account, t.amount]), [[SELLER_ACCOUNT, TOTAL]]);

  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [await sellerOrder(opened.body.purchaseId)]))
    .rows[0];
  assert.equal(order.commission_rate_bp, 0);
  assert.equal(Number(order.commission_paise), 0);
  assert.equal(order.commission_account_ref, null);
  const payment = (await owner.query('SELECT * FROM payment WHERE course_order_id = $1', [order.id])).rows[0];
  assert.equal(Number(payment.platform_leg_paise), 0);
  assert.equal(payment.platform_leg_account_ref, null);
});

// ======================================================== with a commission

test('at 10% the order carries a second leg to the platform, and the learner pays the same', async () => {
  await setRate(1000, PLATFORM_ACCOUNT, 1);

  const opened = await post('buyer', `open/courses/${id.entry}/purchases`, { buyerStateCode: '29' });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.amountPaise, TOTAL, 'the learner is never charged the commission');
  id.order = await sellerOrder(opened.body.purchaseId);
  id.providerOrder = opened.body.orderId;

  const asked = orders.find((o) => o.id === opened.body.orderId);
  assert.equal(asked.amount, TOTAL);
  assert.deepEqual(
    asked.transfers.map((t) => [t.account, t.amount, t.on_hold]),
    [
      [SELLER_ACCOUNT, SELLER_LEG, false],
      [PLATFORM_ACCOUNT, PLATFORM_LEG, false],
    ],
  );

  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [id.order])).rows[0];
  assert.equal(order.commission_rate_bp, 1000);
  assert.equal(order.commission_gst_rate_bp, 1800);
  assert.equal(Number(order.commission_paise), COMMISSION);
  assert.equal(Number(order.commission_tax_paise), COMMISSION_TAX);
  assert.equal(order.commission_account_ref, PLATFORM_ACCOUNT);
  // The learner's record in the open tenant carries the same take, for the
  // platform's analytics to read without opening the seller's tenant (S4-API-18).
  const copy = (await owner.query('SELECT commission_paise, commission_tax_paise FROM network_purchase WHERE seller_order_id = $1', [id.order])).rows[0];
  assert.equal(Number(copy.commission_paise), COMMISSION);
  assert.equal(Number(copy.commission_tax_paise), COMMISSION_TAX);
  // The seller's invoice is untouched: its price, its GST.
  assert.equal(Number(order.price_paise), 49900);
  assert.equal(Number(order.tax_paise), 8982);

  const payment = (await owner.query('SELECT * FROM payment WHERE course_order_id = $1', [id.order])).rows[0];
  id.payment = payment.id;
  assert.equal(Number(payment.platform_leg_paise), PLATFORM_LEG);
  assert.equal(payment.platform_leg_account_ref, PLATFORM_ACCOUNT);
  assert.equal(payment.transfer_account_ref, SELLER_ACCOUNT);

  const opening = (await events(id.seller.tenantId, 'course_order.opened')).find(
    (e) => e.after.commissionPaise === COMMISSION,
  );
  assert.ok(opening, 'the commission is in the seller’s trail');
  const started = (await events(id.seller.tenantId, 'payment.started')).find(
    (e) => e.after.platformLegPaise === PLATFORM_LEG,
  );
  assert.equal(started.after.sellerLegPaise, SELLER_LEG);
  assert.equal(started.after.platformLegTo, PLATFORM_ACCOUNT);
  const learnerSide = (await events(id.open, 'network_purchase.opened')).find(
    (e) => e.after.commissionRateBp === 1000,
  );
  assert.ok(learnerSide);

  // A later rate changes nothing already opened.
  await setRate(2000, PLATFORM_ACCOUNT, 0);
  const after = (await owner.query('SELECT commission_paise FROM course_order WHERE id = $1', [id.order])).rows[0];
  assert.equal(Number(after.commission_paise), COMMISSION);
});

test('the database refuses a leg its order does not say, or one to the seller', async () => {
  await assert.rejects(
    owner.query('UPDATE payment SET platform_leg_paise = platform_leg_paise + 1 WHERE id = $1', [id.payment]),
    /platform leg/,
  );
  await assert.rejects(
    owner.query('UPDATE payment SET platform_leg_account_ref = $2 WHERE id = $1', [id.payment, SELLER_ACCOUNT]),
  );
  await assert.rejects(
    owner.query('UPDATE course_order SET commission_paise = commission_paise + 1 WHERE id = $1', [id.order]),
    /course_order_commission_is_the_rate/,
  );
});

test('the capture pays the seller, and each leg’s transfer notice lands on its own leg', async () => {
  id.captured = `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const hook = await webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: { id: id.captured, order_id: id.providerOrder, amount: TOTAL, status: 'captured', method: 'upi' },
      },
    },
  });
  assert.equal(hook.status, 200);
  assert.equal(hook.body.status, 'applied');
  const paid = (await events(id.seller.tenantId, 'course_order.paid')).find((e) => e.after.commissionPaise);
  assert.equal(paid.after.commissionTaxPaise, COMMISSION_TAX);

  const transferEvent = (event, recipient, amount) =>
    webhook({
      event,
      payload: {
        transfer: {
          entity: { id: `trf_${randomUUID().slice(0, 8)}`, source: id.providerOrder, recipient, amount },
        },
      },
    });

  // The platform leg: its own status, not misdirection, not the seller's.
  assert.equal((await transferEvent('transfer.failed', PLATFORM_ACCOUNT, PLATFORM_LEG)).body.status, 'applied');
  let row = (await owner.query('SELECT * FROM payment WHERE id = $1', [id.payment])).rows[0];
  assert.equal(row.platform_leg_status, 'failed');
  assert.equal(row.transfer_status, null, 'the seller’s transfer is not the platform’s');
  assert.equal((await transferEvent('transfer.processed', PLATFORM_ACCOUNT, PLATFORM_LEG)).body.status, 'applied');
  row = (await owner.query('SELECT * FROM payment WHERE id = $1', [id.payment])).rows[0];
  assert.equal(row.platform_leg_status, 'processed', 'a retried leg recovers');
  assert.equal((await transferEvent('transfer.processed', PLATFORM_ACCOUNT, PLATFORM_LEG)).body.status, 'ignored');

  // The seller's leg, for the seller's amount.
  assert.equal((await transferEvent('transfer.processed', SELLER_ACCOUNT, SELLER_LEG)).body.status, 'applied');
  row = (await owner.query('SELECT * FROM payment WHERE id = $1', [id.payment])).rows[0];
  assert.equal(row.transfer_status, 'processed');
  const processed = (await events(id.seller.tenantId, 'payment.transfer_processed')).at(-1);
  assert.equal(processed.after.expectedPaise, undefined, 'the seller’s leg is the amount expected');

  // A transfer to anybody else is still misdirection.
  await transferEvent('transfer.processed', 'acc_somebody_else', PLATFORM_LEG);
  assert.equal((await events(id.seller.tenantId, 'payment.transfer_misdirected')).length, 1);
  assert.equal((await events(id.seller.tenantId, 'payment.platform_leg_failed')).length, 1);
  assert.equal((await events(id.seller.tenantId, 'payment.platform_leg_processed')).length, 1);
});

test('the seller’s settlement holds the seller’s leg; the platform’s leg is never in it', async () => {
  const settlement = { id: 'setl_comm_1', amount: SELLER_LEG, status: 'processed', fees: 0, tax: 0, created_at: Math.floor(Date.now() / 1000) };
  stub.transfers = [
    {
      id: 'trf_seller_leg',
      source: id.providerOrder,
      recipient: SELLER_ACCOUNT,
      amount: SELLER_LEG,
      status: 'processed',
      recipient_settlement_id: settlement.id,
      recipient_settlement: settlement,
    },
    {
      id: 'trf_platform_leg',
      source: id.providerOrder,
      recipient: PLATFORM_ACCOUNT,
      amount: PLATFORM_LEG,
      status: 'processed',
      recipient_settlement_id: 'setl_platform_own',
      recipient_settlement: { id: 'setl_platform_own', amount: PLATFORM_LEG, status: 'processed', created_at: 1 },
    },
  ];
  const imported = await post('seller', 'settlements/import', {});
  assert.ok([200, 201].includes(imported.status), JSON.stringify(imported.body));
  assert.equal(imported.body.fetched, 1, 'only the seller’s own settlement');
  assert.equal(imported.body.matched, 1);
  assert.equal(imported.body.unmatched, 0);
  assert.deepEqual(imported.body.misdirected, []);

  const row = (await owner.query('SELECT settlement_id, escrow_state FROM payment WHERE id = $1', [id.payment]))
    .rows[0];
  assert.ok(row.settlement_id);
  assert.equal(row.escrow_state, 'settled');
  const recorded = (await owner.query('SELECT provider_ref FROM settlement WHERE tenant_id = $1', [id.seller.tenantId]))
    .rows.map((r) => r.provider_ref);
  assert.deepEqual(recorded, [settlement.id]);

  const listed = (await get('seller', 'settlements')).body;
  const mine = (Array.isArray(listed) ? listed : listed.items).find((s) => s.providerRef === settlement.id);
  assert.equal(mine.matchedPaise, SELLER_LEG);
  assert.equal(mine.reconciled, true);
  stub.transfers = [];
});

test('a refund reverses both legs, and says so on the payment and the order', async () => {
  const refunded = await post('seller', `learning/purchases/${id.order}/refund`, { reason: 'Bought by mistake' });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));

  const sent = refunds.at(-1);
  assert.equal(sent.paymentId, id.captured);
  assert.equal(sent.body.amount, TOTAL, 'the learner gets back everything they paid');
  assert.equal(sent.body.reverse_all, 1, 'both legs are reversed, not the platform’s balance');

  const paymentAudit = (await events(id.seller.tenantId, 'payment.refunded')).at(-1);
  assert.equal(paymentAudit.after.sellerLegReversedPaise, SELLER_LEG);
  assert.equal(paymentAudit.after.platformLegReversedPaise, PLATFORM_LEG);
  assert.equal(paymentAudit.after.platformLegReversedFrom, PLATFORM_ACCOUNT);
  const orderAudit = (await events(id.seller.tenantId, 'course_order.refunded')).at(-1);
  assert.equal(orderAudit.after.commissionPaiseReversed, COMMISSION);
  assert.equal(orderAudit.after.commissionTaxPaiseReversed, COMMISSION_TAX);
});

test('a refund that left the commission standing is caught, and then cleared when it is reversed', async () => {
  // Route reversed the seller's leg and not the platform's.
  stub.byPayment.set(id.captured, [
    { id: 'trf_seller_leg', source: id.captured, recipient: SELLER_ACCOUNT, amount: SELLER_LEG, amount_reversed: SELLER_LEG },
    { id: 'trf_platform_leg', source: id.captured, recipient: PLATFORM_ACCOUNT, amount: PLATFORM_LEG, amount_reversed: 0 },
  ]);
  let imported = await post('seller', 'settlements/import', {});
  assert.ok([200, 201].includes(imported.status), JSON.stringify(imported.body));
  assert.deepEqual(imported.body.refundLeftTransfer, [id.payment]);
  let row = (await owner.query('SELECT transfer_status, platform_leg_status FROM payment WHERE id = $1', [id.payment]))
    .rows[0];
  assert.equal(row.transfer_status, 'not_reversed');
  assert.equal(row.platform_leg_status, 'not_reversed');
  const left = (await events(id.seller.tenantId, 'payment.refund_left_transfer')).at(-1);
  assert.match(left.summary, /commission/);
  assert.equal(left.after.platformReversedPaise, 0);

  // Asked again with nothing new: nothing new written.
  const before = (await events(id.seller.tenantId, 'payment.refund_left_transfer')).length;
  await post('seller', 'settlements/import', {});
  assert.equal((await events(id.seller.tenantId, 'payment.refund_left_transfer')).length, before);

  // The platform's leg is reversed too.
  stub.byPayment.set(id.captured, [
    { id: 'trf_seller_leg', source: id.captured, recipient: SELLER_ACCOUNT, amount: SELLER_LEG, amount_reversed: SELLER_LEG },
    { id: 'trf_platform_leg', source: id.captured, recipient: PLATFORM_ACCOUNT, amount: PLATFORM_LEG, amount_reversed: PLATFORM_LEG },
  ]);
  imported = await post('seller', 'settlements/import', {});
  assert.deepEqual(imported.body.refundLeftTransfer, []);
  row = (await owner.query('SELECT transfer_status, platform_leg_status FROM payment WHERE id = $1', [id.payment]))
    .rows[0];
  assert.equal(row.transfer_status, 'reversed');
  assert.equal(row.platform_leg_status, 'reversed');
  const cleared = (await events(id.seller.tenantId, 'payment.transfer_reversed')).at(-1);
  assert.match(cleared.summary, /commission leg/);
});

test('a commission larger than what the seller keeps refuses the sale, and opens nothing', async () => {
  // Every rupee of the price goes to the creator: nothing to take a cut from.
  const relisted = await put('seller', `learning/courses/${id.seller.course}/listing`, LISTING(10000));
  assert.equal(relisted.status, 200, JSON.stringify(relisted.body));
  const before = (await owner.query("SELECT count(*)::int AS n FROM course_order WHERE kind = 'network'")).rows[0].n;

  const refused = await post('third', `open/courses/${id.entry}/purchases`, {});
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.match(refused.body.message, /commission/);
  assert.equal(
    (await owner.query("SELECT count(*)::int AS n FROM course_order WHERE kind = 'network'")).rows[0].n,
    before,
  );
  assert.equal(orders.filter((o) => o.transfers.length === 2).length, 1, 'no second order reached the aggregator');
});
