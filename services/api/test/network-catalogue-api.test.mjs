import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Open learners browse and buy a school's course (S3-API-16, ADR-0014),
 * against the real application.
 *
 * What must never happen:
 *
 * - an open learner reading anything of a school's but the copy we approved;
 * - a course sold to the network before our review, or after its lessons
 *   changed;
 * - a seller selling without a GSTIN, or without a payout account whose KYC
 *   is done;
 * - the seller learning who bought;
 * - money going anywhere but the seller's linked account;
 * - a buyer losing a paid course because the seller withdrew it or left;
 * - a refund promised outside 7 days or 20% watched;
 * - any of it without an audit row in the tenant it changed.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in
 * course-purchases-api.test.mjs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_netapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
// Synthetic, valid GSTINs: Tamil Nadu (33) and Karnataka (29).
const SELLER_GSTIN = '33AAATG0001A1ZZ';

let owner;
let app;
let base;
let fake;
let LoggingOtpSender;
const id = {};
const token = {};
const orders = [];

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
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
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url ?? '');
      if (request.method === 'POST' && refund) {
        response.end(
          JSON.stringify({ id: `rfnd_${randomUUID().slice(0, 8)}`, payment_id: refund[1], status: 'processed' }),
        );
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

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.seller = await school(auth, 'net-seller', 'Greenwood Public', { ready: true });
  id.unready = await school(auth, 'net-unready', 'Riverdale High', { ready: false });

  // The platform, with one operator and one person who is not.
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, id.platform, 'Reviewer Ravi', 'ops@aischool.example', 'platform_operator');
  await person(auth, id.platform, 'Billing Bina', 'billing@aischool.example', 'billing');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.seller = await signIn('net-seller', 'head@net-seller.example');
  token.unready = await signIn('net-unready', 'head@net-unready.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  token.billing = await signIn('platform', 'billing@aischool.example');
  token.learner = await openSignUp('+919822000001', 'Priya Learner');
  token.other = await openSignUp('+919822000002', 'Other Learner');
  id.learnerUser = (
    await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, '+919822000001'])
  ).rows[0].id;
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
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

/** A school with a published course holding a premium lesson. Ready to sell, or not. */
async function school(auth, slug, name, { ready }) {
  const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]))
    .rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  if (ready) {
    await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [tenantId, SELLER_GSTIN]);
  } else {
    await owner.query("UPDATE tenant SET state_code = '33' WHERE id = $1", [tenantId]);
  }
  // KYC not finished: the aggregator has not activated the account.
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, $3, 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`, ready ? 'active' : 'pending'],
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
  return { tenantId, branchId, head, lesson, course, linkedAccount: `acc_${slug.replaceAll('-', '_')}` };
}

let ips = 0;
const call = async (who, method, path, payload) => {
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

const capture = (orderId, amount) =>
  webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
          order_id: orderId,
          amount,
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });

const LISTING = (creatorUserId) => ({
  pricePaise: 49900,
  gstRateBp: 1800,
  hsnSac: '999293',
  creatorUserId,
  creatorShareBp: 5000,
});

const events = async (tenantId, action) =>
  (
    await owner.query(
      'SELECT actor_user_id, actor_label, summary, reason, after FROM audit_event WHERE tenant_id = $1 AND action = $2',
      [tenantId, action],
    )
  ).rows;

// ===================================================== before any review

test('an open learner sees an empty catalogue, and no school’s own courses', async () => {
  const listed = await put('seller', `learning/courses/${id.seller.course}/listing`, LISTING(id.seller.head));
  assert.equal(listed.status, 200, JSON.stringify(listed.body));

  const shelf = await get('learner', 'open/courses');
  assert.equal(shelf.status, 200);
  assert.deepEqual(shelf.body, []);

  // The school's own routes refuse an open learner outright: the open tenant
  // has no modules, so every school cell fails closed there.
  for (const path of ['learning/courses', 'learning/store', `learning/courses/${id.seller.course}/listing`]) {
    const r = await get('learner', path);
    assert.ok([403, 404].includes(r.status), `${path}: ${r.status}`);
  }
  // And an open learner is not a reviewer.
  assert.equal((await get('learner', 'platform/network/reviews')).status, 403);
});

test('a seller without a GSTIN, or whose KYC is not done, cannot offer a course', async () => {
  const listed = await put('unready', `learning/courses/${id.unready.course}/listing`, LISTING(id.unready.head));
  assert.equal(listed.status, 200, JSON.stringify(listed.body));

  const noGst = await post('unready', `learning/courses/${id.unready.course}/listing/network`);
  assert.equal(noGst.status, 422);
  assert.match(noGst.body.message, /GSTIN/);
  assert.match(noGst.body.message, /KYC/);

  // Registered for GST now; the linked account is still in KYC.
  await owner.query("UPDATE tenant SET gstin = '33AAATG0001A1ZZ' WHERE id = $1", [id.unready.tenantId]);
  const noKyc = await post('unready', `learning/courses/${id.unready.course}/listing/network`);
  assert.equal(noKyc.status, 422);
  assert.doesNotMatch(noKyc.body.message, /GSTIN/);
  assert.match(noKyc.body.message, /KYC/);

  const state = await get('unready', `learning/courses/${id.unready.course}/listing/network`);
  assert.equal(state.body.reviewState, 'not_submitted');
  assert.equal(
    Number((await owner.query('SELECT count(*) FROM network_review')).rows[0].count),
    0,
    'nothing was queued',
  );
});

test('a ready seller offers a course; it waits for our review and is not on the shelf', async () => {
  const offered = await post('seller', `learning/courses/${id.seller.course}/listing/network`);
  assert.equal(offered.status, 200, JSON.stringify(offered.body));
  assert.equal(offered.body.reviewState, 'pending');
  assert.equal(offered.body.revision, 1);

  assert.deepEqual((await get('learner', 'open/courses')).body, []);
  assert.equal((await events(id.seller.tenantId, 'course.network_submitted')).length, 1);
  assert.equal((await events(id.open, 'network_review.submitted')).length, 1);

  // Not a reviewer: the school, and a platform user who is not an operator.
  const queue = await get('operator', 'platform/network/reviews');
  assert.equal(queue.status, 200);
  assert.equal(queue.body.length, 1);
  id.review = queue.body[0].id;
  assert.equal(queue.body[0].sellerName, 'Greenwood Public');
  for (const who of ['seller', 'billing']) {
    assert.equal((await post(who, `platform/network/reviews/${id.review}/approve`)).status, 403, who);
  }

  // A rejection says why.
  assert.equal((await post('operator', `platform/network/reviews/${id.review}/reject`, {})).status, 422);
});

test('approval lists it, audited in the seller, the open tenant and the platform', async () => {
  const approved = await post('operator', `platform/network/reviews/${id.review}/approve`, { note: 'Looks good' });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.decision, 'approved');

  // Again is safe.
  assert.equal((await post('operator', `platform/network/reviews/${id.review}/approve`)).status, 200);

  const shelf = await get('learner', 'open/courses');
  assert.equal(shelf.body.length, 1);
  const course = shelf.body[0];
  id.entry = course.id;
  assert.equal(course.title, 'Quadratics masterclass');
  assert.equal(course.classLabel, 'Grade 10');
  assert.equal(course.sellerName, 'Greenwood Public');
  assert.equal(course.pricePaise, 49900);
  assert.equal(course.totalPaise, 49900 + 8982);
  assert.equal(course.held, false);
  assert.match(course.refundPolicy, /7 days/);
  assert.match(course.refundPolicy, /20%/);

  assert.equal((await events(id.seller.tenantId, 'course.network_approved')).length, 1);
  assert.equal((await events(id.open, 'network_review.approved')).length, 2);
  assert.equal((await events(id.platform, 'network_review.approved')).length, 2);
});

// ============================================================ buying

test('an open learner buys: the seller supplies, the seller is paid, the seller learns a number', async () => {
  const opened = await post('learner', `open/courses/${id.entry}/purchases`, { buyerStateCode: '29' });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.amountPaise, 58882);
  assert.equal(opened.body.sellerName, 'Greenwood Public');
  id.purchase = opened.body.purchaseId;
  id.providerOrder = opened.body.orderId;

  // The whole amount, one leg, to the seller's linked account (ADR-0009).
  const asked = orders.find((o) => o.id === opened.body.orderId);
  assert.deepEqual(
    asked.transfers.map((t) => [t.account, t.amount]),
    [[id.seller.linkedAccount, 58882]],
  );

  // The sale is the seller's, on the seller's GSTIN, to a number.
  const order = (await owner.query("SELECT * FROM course_order WHERE tenant_id = $1 AND kind = 'network'", [
    id.seller.tenantId,
  ])).rows[0];
  const alias = (await owner.query('SELECT ref FROM network_buyer_alias WHERE user_id = $1', [id.learnerUser])).rows[0];
  assert.equal(order.buyer_user_id, null);
  assert.equal(order.network_buyer_ref, alias.ref);
  assert.equal(order.supplier_gstin, SELLER_GSTIN);
  assert.equal(order.place_of_supply, '29');

  // Nothing identifying in anything the seller holds (C6).
  const leaked = await owner.query(
    `SELECT count(*)::int AS n FROM (
       SELECT to_jsonb(a)::text AS t FROM audit_event a WHERE a.tenant_id = $1
       UNION ALL SELECT to_jsonb(o)::text FROM course_order o WHERE o.tenant_id = $1
       UNION ALL SELECT to_jsonb(p)::text FROM payment p WHERE p.tenant_id = $1) x
      WHERE t ILIKE '%Priya%' OR t LIKE '%9822000001%' OR t LIKE '%' || $2 || '%'`,
    [id.seller.tenantId, id.learnerUser],
  );
  assert.equal(leaked.rows[0].n, 0);
  const opening = await events(id.seller.tenantId, 'course_order.opened');
  assert.equal(opening.length, 1);
  assert.equal(opening[0].actor_user_id, null);

  const mine = (await get('learner', 'open/purchases')).body;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status, 'pending');
  assert.equal(mine[0].access, false);
});

test('the capture grants the seat at the seller, and the learner’s record follows it', async () => {
  const hook = await capture(id.providerOrder, 58882);
  assert.equal(hook.status, 200);
  assert.equal(hook.body.status, 'applied');

  const seat = (await owner.query("SELECT * FROM course_entitlement WHERE tenant_id = $1", [id.seller.tenantId])).rows;
  assert.equal(seat.length, 1);
  assert.equal(seat[0].status, 'active');
  assert.ok(seat[0].network_buyer_ref);
  assert.equal(seat[0].holder_user_id, null);
  assert.equal(seat[0].student_id, null);

  const mine = (await get('learner', 'open/purchases')).body;
  assert.equal(mine[0].status, 'paid');
  assert.equal(mine[0].access, true);
  assert.match(mine[0].invoiceNumber, /^TX/);
  assert.equal(mine[0].refundable, true);
  assert.equal((await events(id.open, 'network_purchase.paid')).length, 1);
  // Reading again changes nothing, and audits nothing new.
  await get('learner', 'open/purchases');
  assert.equal((await events(id.open, 'network_purchase.paid')).length, 1);

  // Bought once.
  assert.equal((await post('learner', `open/courses/${id.entry}/purchases`, {})).status, 409);
  assert.equal((await get('learner', 'open/courses')).body[0].held, true);

  // Another learner sees none of it.
  assert.deepEqual((await get('other', 'open/purchases')).body, []);
  assert.equal((await get('other', 'open/courses')).body[0].held, false);

  // The seller's books say "network", and nothing about who.
  const sales = await get('seller', 'learning/sales');
  assert.equal(sales.status, 200);
  const sale = sales.body.items.find((s) => s.kind === 'network');
  assert.ok(sale);
  assert.equal(sale.studentId, null);
});

test('the refund promise: not after 7 days, not past 20% watched', async () => {
  await owner.query('UPDATE network_purchase SET watched_bp = 2000 WHERE id = $1', [id.purchase]);
  let mine = (await get('learner', 'open/purchases')).body[0];
  assert.equal(mine.refundable, false);
  assert.equal(mine.refundRefusal, 'watched_too_much');

  await owner.query('UPDATE network_purchase SET watched_bp = 1999 WHERE id = $1', [id.purchase]);
  assert.equal((await get('learner', 'open/purchases')).body[0].refundable, true);

  await owner.query(
    "UPDATE network_purchase SET paid_at = now() - interval '7 days 1 minute', watched_bp = 0 WHERE id = $1",
    [id.purchase],
  );
  mine = (await get('learner', 'open/purchases')).body[0];
  assert.equal(mine.refundable, false);
  assert.equal(mine.refundRefusal, 'window_closed');
});

// ====================================================== review is kept

test('a lesson change takes the course off sale until it is reviewed again', async () => {
  await owner.query("UPDATE content_item SET title = 'Quadratics, revised' WHERE id = $1", [id.seller.lesson]);
  const state = await get('seller', `learning/courses/${id.seller.course}/listing/network`);
  assert.equal(state.body.reviewState, 'changed');

  const refused = await post('other', `open/courses/${id.entry}/purchases`, {});
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /reviewed again/);
  assert.deepEqual((await get('other', 'open/courses')).body, [], 'off the shelf');
  assert.equal(
    Number((await owner.query("SELECT count(*) FROM course_order WHERE kind = 'network'")).rows[0].count),
    1,
    'no second order was opened',
  );

  // An approval of the old revision is refused; the resubmission is reviewed.
  const resubmitted = await post('seller', `learning/courses/${id.seller.course}/listing/network`);
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.body.revision, 3);
  assert.equal((await post('operator', `platform/network/reviews/${id.review}/approve`)).status, 409,
    'an approval of the old lessons does not list the new ones');
  const queue = (await get('operator', 'platform/network/reviews')).body;
  assert.equal(queue.length, 1);
  assert.equal((await post('operator', `platform/network/reviews/${queue[0].id}/approve`)).status, 200);
  assert.equal((await get('other', 'open/courses')).body.length, 1);
});

// ======================================================= seller leaves

test('the seller withdraws and leaves; the buyer keeps the course', async () => {
  const withdrawn = await post('seller', `learning/courses/${id.seller.course}/listing/network/withdraw`);
  assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.body));
  assert.equal(withdrawn.body.reviewState, 'withdrawn');
  await owner.query("UPDATE tenant SET status = 'closed' WHERE id = $1", [id.seller.tenantId]);

  assert.deepEqual((await get('other', 'open/courses')).body, []);
  assert.equal((await get('other', `open/courses/${id.entry}`)).status, 404);
  assert.equal((await post('other', `open/courses/${id.entry}/purchases`, {})).status, 404);

  // The buyer still has it, and can still open its page.
  const mine = (await get('learner', 'open/purchases')).body[0];
  assert.equal(mine.status, 'paid');
  assert.equal(mine.access, true);
  assert.equal((await get('learner', `open/courses/${id.entry}`)).status, 200);
  const seat = (await owner.query('SELECT status FROM course_entitlement WHERE tenant_id = $1', [id.seller.tenantId]))
    .rows[0];
  assert.equal(seat.status, 'active');
  await owner.query("UPDATE tenant SET status = 'active' WHERE id = $1", [id.seller.tenantId]);
});

test('a refund at the seller reaches the learner’s record', async () => {
  const order = (await owner.query("SELECT id FROM course_order WHERE kind = 'network'")).rows[0].id;
  const refunded = await post('seller', `learning/purchases/${order}/refund`, { reason: 'Bought by mistake' });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));

  const mine = (await get('learner', 'open/purchases')).body[0];
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.access, false);
  assert.equal((await events(id.open, 'network_purchase.refunded')).length, 1);
});
