import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A creator's course sells (S4-PAY-04, ADR-0020).
 *
 * ADR-0014's checkout, with a creator as the seller: the order and payment in
 * the creator's tenant, the learner's record in the open tenant, the Route
 * transfer to the creator's own linked account and the platform's commission
 * on its own leg, refunded with reverse_all. What a creator adds:
 *
 *   - the seller check's creator branch: KYC active, and a GSTIN or the
 *     below-threshold declaration;
 *   - an unregistered creator's learner gets a bill of supply with no GST, on
 *     the creator's own series; a registered creator's gets a tax invoice;
 *   - a KYC that lapses mid-checkout refuses the sale, and charges nothing.
 *
 * Every figure is in paise. Route is a fake HTTP server.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_csale_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const PLATFORM_ACCOUNT = 'acc_platformcommission';
// A valid GSTIN in Karnataka (29), the state every creator here supplies from.
const RAVI_GSTIN = '29AAAPR1234C1Z4';

/*
 * 49900 paise at the platform's 30%: 14970 commission, 18% GST on it is
 * 2694.6, rounded half up to 2695, so the platform's leg is 17665.
 *
 * Unregistered: the learner pays 49900 - no GST - and the creator's leg is
 * 49900 - 17665 = 32235.
 * Registered at 18%: the learner pays 49900 + 8982 = 58882, and the creator's
 * leg is 58882 - 17665 = 41217. The commission is on the taxable value only.
 */
const PRICE = 49900;
const COMMISSION = 14970;
const COMMISSION_TAX = 2695;
const PLATFORM_LEG = COMMISSION + COMMISSION_TAX;
const UNREGISTERED_TOTAL = PRICE;
const REGISTERED_TAX = 8982;
const REGISTERED_TOTAL = PRICE + REGISTERED_TAX;

let owner;
let app;
let base;
let db;
let fake;
let LoggingOtpSender;
const id = {};
const token = {};
const orders = [];
const refunds = [];
/** Run once by the fake's next /orders, before it answers: a lapse mid-checkout. */
let beforeOrderAnswer = null;

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', async () => {
      response.setHeader('content-type', 'application/json');
      const url = request.url ?? '';
      if (request.method === 'POST' && url === '/orders') {
        const hook = beforeOrderAnswer;
        beforeOrderAnswer = null;
        if (hook) await hook();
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
        response.end(JSON.stringify({ id: `rfnd_${randomUUID().slice(0, 8)}`, payment_id: refund[1], status: 'processed' }));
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
  db = new DatabaseService();
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.openBranch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0]
    .id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  const op = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Reviewer Ravi', 'ops@campusos.example', 'active') RETURNING id",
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
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.platform,
    op.rows[0].id,
    role.rows[0].id,
  ]);

  // The creators' default (S4-PAY-02): the owner's 30%, its own GST at 18%,
  // to the platform's own linked account. Seeded here, not in a migration, so
  // the account constraint holds; on a deployment it is the first proposal.
  await owner.query(
    `INSERT INTO network_commission
       (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label,
        seller_kind)
     VALUES ($1, $2, 3000, 1800, $3, now() - interval '1 second', 'Test', 'creator')`,
    [id.open, id.openBranch, PLATFORM_ACCOUNT],
  );

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await passwordSignIn('platform', 'ops@campusos.example');
  for (const [who, phone] of [
    ['asha', '+919844000001'],
    ['bala', '+919844000002'],
    ['chitra', '+919844000003'],
    ['dev', '+919844000004'],
  ]) {
    token[who] = await openSignUp(phone, `Learner ${who}`);
  }
});

test.after(async () => {
  await app?.close();
  await db?.onModuleDestroy();
  await owner?.end();
  fake?.closeAllConnections?.();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ helpers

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

async function openSignUp(phone, fullName) {
  const otp = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName, adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
async function signUp(name) {
  phones += 1;
  const phone = `+9198333${String(10000 + phones).slice(-5)}`;
  const otp = await call('POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call('POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName: `${name} teaches`, legalName: name, stateCode: '29' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [r.body.tenantId])).rows[0].id;
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1', [r.body.tenantId])).rows[0].id;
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
  return {
    name,
    tenantId: r.body.tenantId,
    branch,
    user,
    lesson,
    bearer: r.body.accessToken,
    account: `acc_${r.body.tenantId.replaceAll('-', '').slice(0, 14)}`,
  };
}

/** KYC active and the creator's own linked account on file, as S4-PAY-01 leaves them. */
async function kycActive(c) {
  await owner.query(
    `INSERT INTO creator_kyc (tenant_id, branch_id, state, legal_name, pan_masked, bank_ifsc,
                              bank_account_last4, state_changed_by_label)
     VALUES ($1, $2, 'submitted', $3, 'XXXXXX234F', 'HDFC0001234', '6789', 'test')`,
    [c.tenantId, c.branch, c.name],
  );
  await owner.query(
    `UPDATE creator_kyc SET route_account_id = $2, route_status = 'activated', state = 'active',
                            state_changed_by_label = 'test'
      WHERE tenant_id = $1`,
    [c.tenantId, c.account],
  );
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
     VALUES ($1, 'razorpay', $2, 'active')`,
    [c.tenantId, c.account],
  );
}

const suspend = (c) =>
  owner.query(
    `UPDATE creator_kyc SET state = 'suspended', reason = 'Bank account frozen', state_changed_by_label = 'test'
      WHERE tenant_id = $1`,
    [c.tenantId],
  );
const reinstate = (c) =>
  owner.query(
    "UPDATE creator_kyc SET state = 'active', state_changed_by_label = 'test' WHERE tenant_id = $1",
    [c.tenantId],
  );

const setGst = (c, body) => call('PUT', 'creator/gst', { bearer: c.bearer, body });

/** A published, priced, categorised course, offered and approved: on the shelf. Returns the entry id. */
async function onTheShelf(c, gstRateBp, title) {
  const made = await call('POST', 'learning/courses', {
    bearer: c.bearer,
    body: { branchId: c.branch, title, academicYear: '2026-27', categorySlug: 'coding-technology' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const courseId = made.body.id;
  c.courseId = courseId;
  assert.equal(
    (await call('PUT', `learning/courses/${courseId}/playlist`, { bearer: c.bearer, body: { items: [{ contentItemId: c.lesson }] } }))
      .status,
    200,
  );
  assert.equal((await call('POST', `learning/courses/${courseId}/publish`, { bearer: c.bearer })).status, 201);
  const priced = await call('PUT', `learning/courses/${courseId}/listing`, {
    bearer: c.bearer,
    body: { pricePaise: PRICE, gstRateBp, hsnSac: '999293', creatorUserId: c.user, creatorShareBp: 0 },
  });
  assert.ok([200, 201].includes(priced.status), JSON.stringify(priced.body));
  const offered = await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: c.bearer });
  assert.equal(offered.status, 200, JSON.stringify(offered.body));
  const queue = await call('GET', 'platform/network/reviews?sellerKind=creator', { bearer: token.operator });
  const review = queue.body.find((r) => r.courseId === courseId);
  const approved = await call('POST', `platform/network/reviews/${review.id}/approve`, {
    bearer: token.operator,
    body: { note: 'Fine' },
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  return (await owner.query('SELECT id FROM network_catalogue_entry WHERE seller_course_id = $1', [courseId])).rows[0].id;
}

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(response.status, 200);
  return response.json();
};

const capture = (orderId, amount) =>
  webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: { id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`, order_id: orderId, amount, status: 'captured', method: 'upi' },
      },
    },
  });

const events = async (tenantId, action) =>
  (await owner.query('SELECT summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action]))
    .rows;

const sellerOrder = async (purchaseId) =>
  (await owner.query('SELECT seller_order_id FROM network_purchase WHERE id = $1', [purchaseId])).rows[0].seller_order_id;

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].n);

// ------------------------------------------------- the seller check, refused

test('a creator with neither a GSTIN nor the declaration cannot offer a course, and the GST record refuses nonsense', async () => {
  const c = await signUp('Kavya Rao');
  await kycActive(c);
  const gst = await call('GET', 'creator/gst', { bearer: c.bearer });
  assert.equal(gst.status, 200, JSON.stringify(gst.body));
  assert.equal(gst.body.status, 'undeclared');
  assert.equal(gst.body.documentKind, null);

  const made = await call('POST', 'learning/courses', {
    bearer: c.bearer,
    body: { branchId: c.branch, title: 'Undeclared', academicYear: '2026-27', categorySlug: 'coding-technology' },
  });
  await call('PUT', `learning/courses/${made.body.id}/playlist`, { bearer: c.bearer, body: { items: [{ contentItemId: c.lesson }] } });
  await call('POST', `learning/courses/${made.body.id}/publish`, { bearer: c.bearer });
  await call('PUT', `learning/courses/${made.body.id}/listing`, {
    bearer: c.bearer,
    body: { pricePaise: PRICE, gstRateBp: 0, hsnSac: '999293', creatorUserId: c.user, creatorShareBp: 0 },
  });
  const refused = await call('POST', `learning/courses/${made.body.id}/listing/network`, { bearer: c.bearer });
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /GSTIN, or a declaration/);

  // Neither, both, a bad GSTIN, one from another state, and false: each refused, nothing recorded.
  assert.equal((await setGst(c, {})).status, 400);
  assert.equal((await setGst(c, { gstin: RAVI_GSTIN, belowThreshold: true })).status, 400);
  assert.equal((await setGst(c, { belowThreshold: false })).status, 400);
  const typo = await setGst(c, { gstin: '29AAAPR1234C1ZY' });
  assert.equal(typo.status, 422);
  assert.match(typo.body.message, /check character/);
  const elsewhere = await setGst(c, { gstin: '33AAATG0001A1ZZ' });
  assert.equal(elsewhere.status, 422);
  assert.match(elsewhere.body.message, /Tamil Nadu/);
  assert.equal((await owner.query('SELECT gstin FROM tenant WHERE id = $1', [c.tenantId])).rows[0].gstin, null);
  assert.equal((await events(c.tenantId, 'creator.gstin_recorded')).length, 0);
});

// ------------------------------------------------------ unregistered: sale

test('an unregistered creator sells on a bill of supply: no GST, their own series, their own leg', async () => {
  const meera = await signUp('Meera Krishnan');
  id.meera = meera;
  await kycActive(meera);
  const declared = await setGst(meera, { belowThreshold: true });
  assert.equal(declared.status, 200, JSON.stringify(declared.body));
  assert.equal(declared.body.status, 'below_threshold');
  assert.equal(declared.body.documentKind, 'bill_of_supply');
  assert.equal(declared.body.declarationVersion, 'turnover-below-threshold-v1');
  const audited = await events(meera.tenantId, 'creator.turnover_declared_below_threshold');
  assert.equal(audited.length, 1);
  assert.match(audited[0].after.declarationText, /below the GST registration threshold/);

  id.meeraEntry = await onTheShelf(meera, 0, 'Python for beginners');
  const opened = await call('POST', `open/courses/${id.meeraEntry}/purchases`, { bearer: token.asha, body: {} });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.amountPaise, UNREGISTERED_TOTAL, 'the learner pays the price and no GST');

  const asked = orders.find((o) => o.id === opened.body.orderId);
  assert.deepEqual(
    asked.transfers.map((t) => [t.account, t.amount, t.on_hold]),
    [
      [meera.account, UNREGISTERED_TOTAL - PLATFORM_LEG, false],
      [PLATFORM_ACCOUNT, PLATFORM_LEG, false],
    ],
    'every paisa is named: the creator’s leg to their own account, the commission to the platform’s',
  );

  const orderId = await sellerOrder(opened.body.purchaseId);
  id.meeraOrder = orderId;
  let order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [orderId])).rows[0];
  assert.equal(order.tenant_id, meera.tenantId, 'the creator’s tenant keeps the sale');
  assert.equal(order.supplier_unregistered, true);
  assert.equal(order.supplier_gstin, null);
  assert.equal(Number(order.tax_paise), 0);
  assert.equal(Number(order.commission_paise), COMMISSION);
  assert.equal(Number(order.commission_tax_paise), COMMISSION_TAX);
  const series = await owner.query("SELECT prefix FROM invoice_series WHERE tenant_id = $1 AND supply = 'bill_of_supply'", [
    meera.tenantId,
  ]);
  assert.deepEqual(series.rows.map((r) => r.prefix), ['BOS'], 'the creator’s series, opened by the first sale');
  assert.equal((await events(meera.tenantId, 'invoice_series.opened')).length, 1);

  const applied = await capture(opened.body.orderId, UNREGISTERED_TOTAL);
  assert.equal(applied.status, 'applied');
  order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [orderId])).rows[0];
  assert.equal(order.status, 'paid');
  assert.match(order.invoice_number, /^BOS\/\d{4}\/00001$/);
  assert.equal(order.supplier_gstin, null);
  const paid = (await events(meera.tenantId, 'course_order.paid')).at(-1);
  assert.match(paid.summary, /bill of supply BOS\//);
  assert.equal(paid.after.documentKind, 'bill_of_supply');

  const read = await call('GET', `learning/purchases/${orderId}`, { bearer: meera.bearer });
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.documentKind, 'bill_of_supply');
  assert.equal(read.body.supplierUnregistered, true);
  assert.equal(read.body.taxPaise, 0);

  const mine = (await call('GET', 'open/purchases', { bearer: token.asha })).body.find((p) => p.id === opened.body.purchaseId);
  assert.equal(mine.status, 'paid');
  assert.equal(mine.invoiceNumber, order.invoice_number);
  id.ashaPurchase = opened.body.purchaseId;
});

test('the bill of supply is refunded from both legs, with no credit note: there was no tax to reverse', async () => {
  const r = await call('POST', `open/purchases/${id.ashaPurchase}/refund`, {
    bearer: token.asha,
    body: { reason: 'Not what I expected' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'refunded');

  const sent = refunds.at(-1);
  assert.equal(sent.body.amount, UNREGISTERED_TOTAL, 'everything the learner paid');
  assert.equal(sent.body.reverse_all, 1, 'the creator’s leg and the platform’s both come back');

  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [id.meeraOrder])).rows[0];
  assert.equal(order.status, 'refunded');
  assert.equal(await count('SELECT count(*)::int AS n FROM course_credit_note WHERE order_id = $1', [id.meeraOrder]), 0);
  const none = (await events(id.meera.tenantId, 'course_credit_note.not_required')).at(-1);
  assert.match(none.summary, /unregistered creator/);
  const reversed = (await events(id.meera.tenantId, 'course_order.refunded')).at(-1);
  assert.equal(reversed.after.commissionPaiseReversed, COMMISSION);
  assert.equal(reversed.after.commissionTaxPaiseReversed, COMMISSION_TAX);
  const payment = (await events(id.meera.tenantId, 'payment.refunded')).at(-1);
  assert.equal(payment.after.platformLegReversedPaise, PLATFORM_LEG);
  assert.equal(
    (await owner.query('SELECT status FROM course_entitlement WHERE order_id = $1', [id.meeraOrder])).rows[0].status,
    'revoked',
  );
});

// ------------------------------------------------------ registered: sale

test('a registered creator sells on a tax invoice under their GSTIN, and a refund issues a credit note', async () => {
  const ravi = await signUp('Ravi Shankar');
  id.ravi = ravi;
  await kycActive(ravi);
  const recorded = await setGst(ravi, { gstin: RAVI_GSTIN.toLowerCase() });
  assert.equal(recorded.status, 200, JSON.stringify(recorded.body));
  assert.equal(recorded.body.status, 'registered');
  assert.equal(recorded.body.gstin, RAVI_GSTIN);
  assert.equal(recorded.body.documentKind, 'tax_invoice');
  assert.equal((await events(ravi.tenantId, 'creator.gstin_recorded')).length, 1);

  id.raviEntry = await onTheShelf(ravi, 1800, 'Calculus, slowly');
  const opened = await call('POST', `open/courses/${id.raviEntry}/purchases`, {
    bearer: token.bala,
    body: { buyerStateCode: '33' },
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.amountPaise, REGISTERED_TOTAL);
  const asked = orders.find((o) => o.id === opened.body.orderId);
  assert.deepEqual(
    asked.transfers.map((t) => [t.account, t.amount]),
    [
      [ravi.account, REGISTERED_TOTAL - PLATFORM_LEG],
      [PLATFORM_ACCOUNT, PLATFORM_LEG],
    ],
    'the commission is on the taxable value; the GST stays on the creator’s leg for them to remit',
  );

  await capture(opened.body.orderId, REGISTERED_TOTAL);
  const orderId = await sellerOrder(opened.body.purchaseId);
  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [orderId])).rows[0];
  assert.equal(order.status, 'paid');
  assert.equal(order.supplier_unregistered, false);
  assert.equal(order.supplier_gstin, RAVI_GSTIN);
  assert.equal(order.place_of_supply, '33');
  assert.equal(Number(order.tax_paise), REGISTERED_TAX);
  assert.match(order.invoice_number, /^INV\/\d{4}\/00001$/);
  const read = await call('GET', `learning/purchases/${orderId}`, { bearer: ravi.bearer });
  assert.equal(read.body.documentKind, 'tax_invoice');
  assert.equal(read.body.interState, true);

  const r = await call('POST', `open/purchases/${opened.body.purchaseId}/refund`, {
    bearer: token.bala,
    body: { reason: 'Bought the wrong course' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(refunds.at(-1).body.reverse_all, 1);
  const note = (await owner.query('SELECT * FROM course_credit_note WHERE order_id = $1', [orderId])).rows[0];
  assert.ok(note, 'a tax invoice is reversed by a credit note');
  assert.equal(Number(note.tax_paise), REGISTERED_TAX);
  assert.equal(note.supplier_gstin, RAVI_GSTIN);
});

test('an unregistered creator cannot charge GST: a course priced with it is refused at checkout, and nothing is ordered', async () => {
  // Ravi gives up his registration for the declaration; his course is priced at 18%.
  const declared = await setGst(id.ravi, { belowThreshold: true });
  assert.equal(declared.body.status, 'below_threshold');
  assert.equal(declared.body.gstin, null);
  const before = orders.length;
  const refused = await call('POST', `open/courses/${id.raviEntry}/purchases`, { bearer: token.chitra, body: {} });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'creator_unregistered_charges_gst');
  assert.equal(orders.length, before);
  assert.equal(
    await count("SELECT count(*)::int AS n FROM course_order WHERE tenant_id = $1 AND status = 'pending'", [id.ravi.tenantId]),
    0,
  );
});

// ------------------------------------------------------ KYC lapses mid-checkout

test('a creator suspended before the checkout: refused in words, no order, no payment, no learner record', async () => {
  await suspend(id.meera);
  const before = await count('SELECT count(*)::int AS n FROM course_order WHERE tenant_id = $1', [id.meera.tenantId]);
  const records = await count('SELECT count(*)::int AS n FROM network_purchase WHERE entry_id = $1', [id.meeraEntry]);
  const refused = await call('POST', `open/courses/${id.meeraEntry}/purchases`, { bearer: token.chitra, body: {} });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'creator_kyc_not_active');
  assert.equal(refused.body.kycState, 'suspended');
  assert.equal(await count('SELECT count(*)::int AS n FROM course_order WHERE tenant_id = $1', [id.meera.tenantId]), before);
  assert.equal(await count('SELECT count(*)::int AS n FROM network_purchase WHERE entry_id = $1', [id.meeraEntry]), records);
  await reinstate(id.meera);
});

test('KYC lapsing while the aggregator makes the order: the order is never handed out, and the sale closes failed', async () => {
  beforeOrderAnswer = () => suspend(id.meera);
  const refused = await call('POST', `open/courses/${id.meeraEntry}/purchases`, { bearer: token.chitra, body: {} });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(refused.body.code, 'creator_kyc_not_active');
  assert.match(refused.body.message, /Nothing was charged/);

  const order = (
    await owner.query(
      "SELECT o.id, o.status, p.status AS payment_status, p.provider_ref FROM course_order o JOIN payment p ON p.course_order_id = o.id WHERE o.tenant_id = $1 ORDER BY o.created_at DESC LIMIT 1",
      [id.meera.tenantId],
    )
  ).rows[0];
  assert.equal(order.status, 'failed');
  assert.equal(order.payment_status, 'failed');
  assert.equal(order.provider_ref, null, 'the aggregator’s order is not on the payment, so it is never shown');
  const why = (await events(id.meera.tenantId, 'payment.order_refused_creator_kyc')).at(-1);
  assert.equal(why.after.kycState, 'suspended');
  assert.equal(why.after.closed, true);
  assert.equal(
    await count('SELECT count(*)::int AS n FROM network_purchase WHERE seller_order_id = $1', [order.id]),
    0,
    'no learner record for a sale that never opened',
  );
  await reinstate(id.meera);
});

test('KYC lapsing after the order was handed out: the capture is kept, and flagged for a person', async () => {
  const opened = await call('POST', `open/courses/${id.meeraEntry}/purchases`, { bearer: token.dev, body: {} });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  await suspend(id.meera);
  await capture(opened.body.orderId, UNREGISTERED_TOTAL);
  const orderId = await sellerOrder(opened.body.purchaseId);
  assert.equal((await owner.query('SELECT status FROM course_order WHERE id = $1', [orderId])).rows[0].status, 'paid');
  const flagged = (await events(id.meera.tenantId, 'course_order.paid_while_creator_kyc_lapsed')).at(-1);
  assert.equal(flagged.after.kycState, 'suspended');
  await reinstate(id.meera);
});

// ------------------------------------------------------ tenants and the floor

test('another creator, a learner and the open tenant read none of a creator’s sales: zero rows', async () => {
  const other = await signUp('Other Creator');
  assert.equal((await call('GET', `learning/purchases/${id.meeraOrder}`, { bearer: other.bearer })).status, 404);
  const seen = await db.withTenant(other.tenantId, async (client) => ({
    orders: (await client.query('SELECT 1 FROM course_order')).rows.length,
    series: (await client.query('SELECT 1 FROM invoice_series')).rows.length,
    profiles: (await client.query('SELECT 1 FROM creator_profile WHERE turnover_below_threshold_at IS NOT NULL')).rows.length,
  }));
  assert.deepEqual(seen, { orders: 0, series: 0, profiles: 0 });
  const fromOpen = await db.withTenant(id.open, async (client) => (await client.query('SELECT 1 FROM course_order')).rows.length);
  assert.equal(fromOpen, 0);
  const otherGst = await call('GET', 'creator/gst', { bearer: other.bearer });
  assert.equal(otherGst.body.status, 'undeclared', 'Meera’s declaration is hers alone');
  assert.equal((await call('GET', 'creator/gst', { bearer: token.asha })).status, 403);
  assert.equal((await setGst({ bearer: token.asha }, { belowThreshold: true })).status, 403);
});

test('the database refuses a bill of supply outside a creator, and a sale that changes what it was opened as', async () => {
  const school = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('csale-school', 'Greenwood') RETURNING id")).rows[0].id;
  const branch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [school])
  ).rows[0].id;
  await assert.rejects(
    owner.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, 'bill_of_supply', app_financial_year(now()), 'BOS')`,
      [school, branch],
    ),
    /unregistered creator/,
  );
  await assert.rejects(
    owner.query('UPDATE course_order SET supplier_unregistered = false WHERE id = $1', [id.meeraOrder]),
    /fixed when its order is opened/,
  );
  const copy = (key, unregistered, taxPaise = 0) =>
    owner.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, network_buyer_ref, seats, unit_price_paise,
          price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac, creator_user_id, creator_share_bp,
          creator_paise, school_paise, idempotency_key, supplier_unregistered)
       SELECT tenant_id, branch_id, course_id, listing_id, kind, network_buyer_ref, seats, unit_price_paise,
              price_paise, CASE WHEN $3::bigint > 0 THEN 1800 ELSE 0 END, $3, price_paise + $3, hsn_sac,
              creator_user_id, creator_share_bp, creator_paise, school_paise, $2, $4
         FROM course_order WHERE id = $1`,
      [id.meeraOrder, key, taxPaise, unregistered],
    );
  // Unregistered never charges GST; registered needs a GSTIN the creator has not got.
  await assert.rejects(copy('floor-gst', true, 8982), /course_order_unregistered_charges_no_gst/);
  await assert.rejects(copy('floor-registered', false), /names their GSTIN/);

  // A creator who withdrew both their GSTIN and declaration opens nothing, beneath the API too.
  await owner.query(
    'UPDATE creator_profile SET turnover_below_threshold_at = NULL, turnover_declaration_version = NULL WHERE tenant_id = $1',
    [id.meera.tenantId],
  );
  await assert.rejects(copy('floor-undeclared', true), /declared their turnover/);
  const refused = await call('POST', `open/courses/${id.meeraEntry}/purchases`, { bearer: token.chitra, body: {} });
  assert.equal(refused.status, 422);
  assert.equal(refused.body.code, 'creator_gst_undeclared');
});

// ======================================================= a dynamic commission

/** A rule written as an approved proposal leaves it, in force from a moment ago (S4-PAY-02). */
const rule = async ({ scope, scopeRef = null, rateBp, effectiveTo = null, promoLabel = null, ago = '1 second' }) =>
  (
    await owner.query(
      `INSERT INTO network_commission
         (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label,
          seller_kind, scope, scope_ref, effective_to, promo_label)
       VALUES ($1, $2, $3, 1800, $4, now() - $5::interval, 'Test', 'creator', $6, $7, $8, $9)
       RETURNING id`,
      [id.open, id.openBranch, rateBp, PLATFORM_ACCOUNT, ago, scope, scopeRef, effectiveTo, promoLabel],
    )
  ).rows[0].id;

const orderOf = async (purchaseId) =>
  (await owner.query('SELECT * FROM course_order WHERE id = $1', [await sellerOrder(purchaseId)])).rows[0];

test('every sale snapshots the rule that priced it: the creators’ default here', async () => {
  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [id.meeraOrder])).rows[0];
  const creatorDefault = (
    await owner.query(
      `SELECT id FROM network_commission
        WHERE tenant_id = $1 AND seller_kind = 'creator' AND scope = 'default' AND rate_bp = 3000`,
      [id.open],
    )
  ).rows[0].id;
  assert.equal(order.commission_scope, 'default');
  assert.equal(order.commission_rule_id, creatorDefault);
  const opened = (await events(id.meera.tenantId, 'course_order.opened')).at(0);
  assert.equal(opened.after.commissionRuleId, creatorDefault, 'and the audit row names it');
});

test('a course override prices its sales; a later change reaches later sales only, never the order or its refund', async () => {
  const nila = await signUp('Nila Raman');
  await kycActive(nila);
  assert.equal((await setGst(nila, { belowThreshold: true })).status, 200);
  const entry = await onTheShelf(nila, 0, 'Scratch for kids');

  const tenPercent = await rule({ scope: 'course', scopeRef: entry, rateBp: 1000 });
  // A creator rule for Nila, older and broader: the course rule still wins.
  await rule({ scope: 'creator', scopeRef: nila.tenantId, rateBp: 2000, ago: '1 minute' });

  const first = await call('POST', `open/courses/${entry}/purchases`, { bearer: token.dev, body: {} });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const order = await orderOf(first.body.purchaseId);
  assert.equal(order.commission_rate_bp, 1000);
  assert.equal(Number(order.commission_paise), 4990, 'floor(49900 × 10%)');
  assert.equal(Number(order.commission_tax_paise), 898, '18% of 4990, half up');
  assert.equal(order.commission_scope, 'course');
  assert.equal(order.commission_rule_id, tenPercent);
  const asked = orders.find((o) => o.id === first.body.orderId);
  assert.deepEqual(
    asked.transfers.map((t) => [t.account, t.amount]),
    [
      [nila.account, PRICE - 4990 - 898],
      [PLATFORM_ACCOUNT, 4990 + 898],
    ],
  );

  // The operators raise the course to 20% after the sale.
  const twenty = await rule({ scope: 'course', scopeRef: entry, rateBp: 2000, ago: '0 seconds' });
  const after = await orderOf(first.body.purchaseId);
  assert.equal(after.commission_rate_bp, 1000, 'the order keeps the terms it was opened under');
  assert.equal(after.commission_rule_id, tenPercent);

  // Its refund reverses what was taken, not what would be taken now.
  assert.equal((await capture(first.body.orderId, PRICE)).status, 'applied');
  const refunded = await call('POST', `open/purchases/${first.body.purchaseId}/refund`, {
    bearer: token.dev,
    body: { reason: 'Bought by mistake' },
  });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));
  assert.equal(refunds.at(-1).body.amount, PRICE, 'everything the learner paid');
  const reversed = (await events(nila.tenantId, 'course_order.refunded')).at(-1);
  assert.equal(reversed.after.commissionPaiseReversed, 4990, 'the 10% taken, not the 20% in force now');
  assert.equal(reversed.after.commissionTaxPaiseReversed, 898);

  // And the creator is told what a sale takes now, and why.
  const mine = await call('GET', 'creator/commission', { bearer: nila.bearer });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.defaultRateBp, 3000);
  assert.deepEqual(
    mine.body.courses.map((c) => [c.entryId, c.rateBp, c.scope]),
    [[entry, 2000, 'course']],
  );
  assert.ok(twenty);
  id.nila = nila;
  id.nilaEntry = entry;
});

test('a category promotion prices a creator’s course while it runs, and names itself; another creator sees none of it', async () => {
  // Meera's course is in coding-technology, with no course or creator rule.
  const end = new Date(Date.now() + 86_400_000).toISOString();
  await rule({ scope: 'category', scopeRef: 'coding-technology', rateBp: 1500, effectiveTo: end, promoLabel: 'Code week' });
  const meera = await call('GET', 'creator/commission', { bearer: id.meera.bearer });
  assert.equal(meera.status, 200, JSON.stringify(meera.body));
  assert.deepEqual(
    meera.body.courses.map((c) => [c.entryId, c.rateBp, c.scope, c.promoLabel, c.until]),
    [[id.meeraEntry, 1500, 'category', 'Code week', end]],
    'only her own course, priced by the promotion',
  );
  // Nila's course rule still beats the category promotion.
  const nila = await call('GET', 'creator/commission', { bearer: id.nila.bearer });
  assert.deepEqual(nila.body.courses.map((c) => [c.rateBp, c.scope]), [[2000, 'course']]);
  assert.ok(!nila.body.courses.some((c) => c.entryId === id.meeraEntry), 'cross-tenant: none of Meera’s courses');
});

test('a learner and a school cannot read a creator’s commission', async () => {
  const learner = await call('GET', 'creator/commission', { bearer: token.asha });
  assert.equal(learner.status, 403);
  const nobody = await call('GET', 'creator/commission');
  assert.equal(nobody.status, 401);
});
