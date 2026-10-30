import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A network buyer gets their money back (S3-API-51, ADR-0014, owner decision
 * C7), against the real application.
 *
 * What must never happen:
 *
 * - two refunds of one purchase, from a double press, a retry or a second
 *   decision;
 * - money claimed back that the aggregator did not return: a refused refund
 *   changes nothing at the seller;
 * - a refund outside the promise without AI School deciding it, or decided by
 *   anybody who does not hold the network_disputes cell - including the
 *   operator role that opens schools;
 * - a refund without the seller's GST credit note against their invoice;
 * - the seller learning who asked, or why (C6);
 * - a refunded course still playing;
 * - any of it unaudited, or visible from another tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_netrefund_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
const SELLER_GSTIN = '33AAATG0001A1ZZ';
const FILM = Buffer.from('not really an mp4, but bytes all the same');
const SECRET_REASON = 'Priya here, my son Arjun did not like the teacher';

let owner;
let app;
let base;
let fake;
let storageDir;
let LoggingOtpSender;
const id = {};
const token = {};

/** How the fake aggregator answers a refund: 'ok' or 'refuse'. */
let refundAnswer = 'ok';
const refundCalls = [];

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        response.end(
          JSON.stringify({
            id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            amount: sent.amount,
            currency: 'INR',
            receipt: sent.receipt,
            status: 'created',
          }),
        );
        return;
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url ?? '');
      if (request.method === 'POST' && refund) {
        refundCalls.push({ paymentId: refund[1], answer: refundAnswer, body: JSON.parse(body) });
        if (refundAnswer === 'refuse') {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { description: 'The balance is insufficient' } }));
          return;
        }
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

  storageDir = await mkdtemp(join(tmpdir(), 'ais-netrefund-'));
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.STORAGE_DIR = storageDir;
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
  id.seller = await school(auth, 'refund-seller', 'Greenwood Public');
  id.elsewhere = await school(auth, 'refund-elsewhere', 'Riverdale High');
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, id.platform, 'Reviewer Ravi', 'ops@aischool.example', 'platform_operator');
  await person(auth, id.platform, 'Desk Divya', 'desk@aischool.example', 'refund_desk', [['network_disputes', 'A']]);
  await person(auth, id.platform, 'Reader Rekha', 'reader@aischool.example', 'refund_reader', [
    ['network_disputes', 'R'],
  ]);

  // A 10% commission (S2-PAY-14, ADR-0015): every sale here has a second
  // Route leg to the platform, which a refund must reverse too.
  await owner.query(
    `INSERT INTO network_commission
       (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label)
     SELECT $1, id, 1000, 1800, 'acc_platform_commission', now() - interval '1 minute', 'Test'
       FROM branch WHERE tenant_id = $1 AND code = 'OPEN'`,
    [id.open],
  );

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.seller = await signIn('refund-seller', 'head@refund-seller.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  token.desk = await signIn('platform', 'desk@aischool.example');
  token.reader = await signIn('platform', 'reader@aischool.example');
  token.priya = await openSignUp('+919822200001', 'Priya Learner');
  token.other = await openSignUp('+919822200002', 'Omar Learner');
  token.third = await openSignUp('+919822200003', 'Tara Learner');
  token.fourth = await openSignUp('+919822200004', 'Farah Learner');
  token.fifth = await openSignUp('+919822200005', 'Fatima Learner');
  token.sixth = await openSignUp('+919822200006', 'Sana Learner');
  id.priyaUser = (
    await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, '+919822200001'])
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
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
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

async function lessonRow(tenantId, branchId, classId, head, title, durationSeconds) {
  const key = `${tenantId}/content/${randomUUID()}`;
  await mkdir(dirname(join(storageDir, key)), { recursive: true });
  await writeFile(join(storageDir, key), FILM);
  await writeFile(join(storageDir, `${key}.type`), 'video/mp4', 'utf8');
  return (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, 'video', $3, $4, 'staff', $5, $6, 'premium', 'approved', $5, now(), $7, 'video/mp4')
       RETURNING id`,
      [tenantId, branchId, title, classId, head, durationSeconds, key],
    )
  ).rows[0].id;
}

/** A ready seller with a published course of two films (600 s and 400 s). */
async function school(auth, slug, name) {
  const tenantId = (
    await owner.query("INSERT INTO tenant (slug, name, gstin, state_code) VALUES ($1, $2, $3, '33') RETURNING id", [
      slug,
      name,
      SELLER_GSTIN,
    ])
  ).rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`],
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
  const first = await lessonRow(tenantId, branchId, classId, head, 'Quadratics', 600);
  const second = await lessonRow(tenantId, branchId, classId, head, 'Completing the square', 400);
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, summary, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, 'Quadratics masterclass', 'Every method, worked.', $4, $5, 'published', now())
       RETURNING id`,
      [tenantId, branchId, classId, YEAR, head],
    )
  ).rows[0].id;
  for (const [position, lesson] of [first, second].entries()) {
    await owner.query(
      `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
       VALUES ($1, $2, $3, $4, 'Foundations')`,
      [tenantId, course, lesson, position + 1],
    );
  }
  return { tenantId, branchId, head, first, second, course };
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
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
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

const capture = async (orderId, amount) => {
  const raw = JSON.stringify({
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
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(response.status, 200);
};

/** A learner buys the course and the capture arrives. Returns their purchase id. */
async function bought(who) {
  const opened = await post(who, `open/courses/${id.entry}/purchases`, {});
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  await capture(opened.body.orderId, opened.body.amountPaise);
  const mine = (await get(who, 'open/purchases')).body.find((p) => p.id === opened.body.purchaseId);
  assert.equal(mine.status, 'paid');
  return opened.body.purchaseId;
}

const sellerOrderOf = async (purchaseId) =>
  (await owner.query('SELECT seller_order_id FROM network_purchase WHERE id = $1', [purchaseId])).rows[0]
    .seller_order_id;

/** Everything about one sale at the seller, as the owner sees it. */
async function atSeller(purchaseId) {
  const orderId = await sellerOrderOf(purchaseId);
  const order = (await owner.query('SELECT * FROM course_order WHERE id = $1', [orderId])).rows[0];
  const payment = (await owner.query('SELECT status, escrow_state FROM payment WHERE course_order_id = $1', [orderId]))
    .rows[0];
  const seat = (await owner.query('SELECT status FROM course_entitlement WHERE order_id = $1', [orderId])).rows[0];
  const notes = (await owner.query('SELECT * FROM course_credit_note WHERE order_id = $1', [orderId])).rows;
  return { orderId, order, payment, seat, notes };
}

const openAudit = async (action, entityId) =>
  (
    await owner.query(
      'SELECT * FROM audit_event WHERE tenant_id = $1 AND action = $2 AND ($3::uuid IS NULL OR entity_id = $3)',
      [id.open, action, entityId ?? null],
    )
  ).rows;

const sellerAudit = async (action, orderId) =>
  (
    await owner.query('SELECT * FROM audit_event WHERE tenant_id = $1 AND action = $2 AND entity_id = $3', [
      id.seller.tenantId,
      action,
      orderId,
    ])
  ).rows;

const successfulRefunds = () => refundCalls.filter((c) => c.answer === 'ok').length;

// ================================================================ setup

test('a seller’s course is approved for the network, and Priya buys it', async () => {
  const listed = await put('seller', `learning/courses/${id.seller.course}/listing`, {
    pricePaise: 49900,
    gstRateBp: 1800,
    hsnSac: '999293',
    creatorUserId: id.seller.head,
    creatorShareBp: 5000,
  });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal((await post('seller', `learning/courses/${id.seller.course}/listing/network`)).status, 200);
  const queue = (await get('operator', 'platform/network/reviews')).body;
  assert.equal((await post('operator', `platform/network/reviews/${queue[0].id}/approve`, {})).status, 200);
  id.entry = (await get('priya', 'open/courses')).body[0].id;
  id.priyaPurchase = await bought('priya');

  const mine = (await get('priya', 'open/purchases')).body[0];
  assert.equal(mine.refundable, true);
  assert.equal(mine.refundRequestStatus, null);
  assert.equal(mine.creditNoteNumber, null);
});

// ============================================================ refusals

test('another learner’s purchase, a school user and nobody are all refused, and nothing is written', async () => {
  const r = await post('other', `open/purchases/${id.priyaPurchase}/refund`, { reason: 'Not mine but why not' });
  assert.equal(r.status, 404, JSON.stringify(r.body));
  assert.equal((await get('other', `open/purchases/${id.priyaPurchase}/refund`)).status, 404);
  assert.equal((await post('seller', `open/purchases/${id.priyaPurchase}/refund`, { reason: 'abc' })).status, 403);
  assert.equal((await post(null, `open/purchases/${id.priyaPurchase}/refund`, { reason: 'abc' })).status, 401);
  assert.equal((await post('priya', `open/purchases/${randomUUID()}/refund`, { reason: 'No such thing' })).status, 404);
  assert.equal((await post('priya', `open/purchases/${id.priyaPurchase}/refund`, { reason: 'x' })).status, 400);
  assert.equal(Number((await owner.query('SELECT count(*) FROM network_refund_request')).rows[0].count), 0);
  assert.equal(refundCalls.length, 0);
});

test('a purchase that was never paid has nothing to refund', async () => {
  const opened = await post('other', `open/courses/${id.entry}/purchases`, {});
  assert.equal(opened.status, 201);
  id.otherPending = opened.body;
  const r = await post('other', `open/purchases/${opened.body.purchaseId}/refund`, { reason: 'Changed my mind' });
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(refundCalls.length, 0);
});

// ====================================================== inside the promise

test('the aggregator refuses: nothing changes at the seller, and the request says it failed', async () => {
  refundAnswer = 'refuse';
  const r = await post('priya', `open/purchases/${id.priyaPurchase}/refund`, { reason: SECRET_REASON });
  assert.equal(r.status, 502, JSON.stringify(r.body));
  refundAnswer = 'ok';

  const seller = await atSeller(id.priyaPurchase);
  assert.equal(seller.order.status, 'paid');
  assert.equal(seller.payment.status, 'succeeded');
  assert.equal(seller.seat.status, 'active');
  assert.equal(seller.notes.length, 0, 'no credit note for money that did not go back');
  assert.equal((await sellerAudit('course_order.refunded', seller.orderId)).length, 0);

  const request = await get('priya', `open/purchases/${id.priyaPurchase}/refund`);
  assert.equal(request.status, 200);
  assert.equal(request.body.status, 'failed');
  assert.equal(request.body.route, 'policy');
  const purchase = (await get('priya', 'open/purchases')).body[0];
  assert.equal(purchase.status, 'paid');
  assert.equal(purchase.access, true);
  assert.equal((await get('priya', `open/purchases/${id.priyaPurchase}/lessons`)).status, 200, 'still plays');
  assert.equal((await openAudit('network_refund.failed', request.body.id)).length, 1);
});

test('asking again refunds it at once: from the seller, with a credit note, audited in both tenants', async () => {
  const r = await post('priya', `open/purchases/${id.priyaPurchase}/refund`, { reason: SECRET_REASON });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.route, 'policy');
  assert.equal(r.body.status, 'refunded');
  assert.equal(r.body.policyRefusal, null);
  assert.match(r.body.creditNoteNumber, /^CN\/\d{4}\/00001$/);
  assert.ok(r.body.refundedAt);
  assert.equal(successfulRefunds(), 1);
  // Out of the seller's linked account, every leg reversed: nothing rests with the platform.
  assert.equal(refundCalls.at(-1).body.reverse_all, 1);
  assert.equal(refundCalls.at(-1).body.amount, r.body.totalPaise);

  // The seller's books: refunded, the seat gone, and the credit note reversing the invoice.
  const seller = await atSeller(id.priyaPurchase);
  assert.equal(seller.order.status, 'refunded');
  assert.equal(seller.payment.status, 'refunded');
  assert.equal(seller.payment.escrow_state, 'refunded');
  assert.equal(seller.seat.status, 'revoked');
  assert.equal(seller.order.refunded_by_user_id, null);
  assert.equal(seller.notes.length, 1);
  const note = seller.notes[0];
  assert.equal(note.number, r.body.creditNoteNumber);
  assert.equal(note.against_invoice_number, seller.order.invoice_number);
  assert.equal(note.supplier_gstin, SELLER_GSTIN);
  assert.equal(note.hsn_sac, '999293');
  assert.equal(note.gst_rate_bp, 1800);
  assert.equal(Number(note.price_paise), Number(seller.order.price_paise));
  assert.equal(Number(note.tax_paise), Number(seller.order.tax_paise));
  assert.equal(Number(note.total_paise), Number(seller.order.total_paise));
  const series = (await owner.query('SELECT supply, prefix FROM invoice_series WHERE id = $1', [note.series_id]))
    .rows[0];
  assert.deepEqual(series, { supply: 'credit_note', prefix: 'CN' });

  // Both Route legs went back - the seller's and the platform's commission -
  // through S2-PAY-14's own record of the reversal, not a path of ours.
  assert.ok(Number(seller.order.commission_paise) > 0, 'the sale carried a commission leg');
  const reversal = (await sellerAudit('course_order.refunded', seller.orderId))[0].after;
  assert.equal(reversal.commissionPaiseReversed, Number(seller.order.commission_paise));
  assert.equal(reversal.commissionTaxPaiseReversed, Number(seller.order.commission_tax_paise));

  // Audited where each change is: the seller's trail, as AI School ...
  for (const action of ['course_order.refunded', 'course_credit_note.issued']) {
    const rows = await sellerAudit(action, seller.orderId);
    assert.equal(rows.length, 1, action);
    assert.match(rows[0].actor_label, /AI School/);
    assert.equal(rows[0].actor_user_id, null);
  }
  // ... and the open tenant's, as Priya.
  for (const action of ['network_refund.retried', 'network_refund.refunded']) {
    const rows = await openAudit(action, r.body.id);
    assert.equal(rows.length, 1, action);
    assert.equal(rows[0].actor_user_id, id.priyaUser);
  }
  assert.equal((await openAudit('network_purchase.refunded', id.priyaPurchase)).length, 1);

  // Her record moved, with the credit note on it.
  const mine = (await get('priya', 'open/purchases')).body[0];
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.access, false);
  assert.equal(mine.creditNoteNumber, r.body.creditNoteNumber);
  assert.equal(mine.refundRequestStatus, 'refunded');
});

test('a refunded course stops playing (the S3-API-52 grant refuses it)', async () => {
  assert.equal((await get('priya', `open/purchases/${id.priyaPurchase}/lessons`)).status, 402);
  assert.equal(
    (await get('priya', `open/purchases/${id.priyaPurchase}/lessons/${id.seller.first}/playback`)).status,
    402,
  );
});

test('asking a second time is a 409, and the money goes back once', async () => {
  const before = successfulRefunds();
  const r = await post('priya', `open/purchases/${id.priyaPurchase}/refund`, { reason: 'Again please' });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(successfulRefunds(), before);
  assert.equal((await atSeller(id.priyaPurchase)).notes.length, 1);
});

test('two presses at once are one refund and one 409', async () => {
  id.fourthPurchase = await bought('fourth');
  const before = successfulRefunds();
  const answers = await Promise.all([
    post('fourth', `open/purchases/${id.fourthPurchase}/refund`, { reason: 'Pressed twice' }),
    post('fourth', `open/purchases/${id.fourthPurchase}/refund`, { reason: 'Pressed twice' }),
  ]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 409], JSON.stringify(answers.map((a) => a.body)));
  assert.equal(successfulRefunds(), before + 1);
  const seller = await atSeller(id.fourthPurchase);
  assert.equal(seller.order.status, 'refunded');
  assert.equal(seller.notes.length, 1);
  assert.match(seller.notes[0].number, /\/00002$/, 'the next number in the series, no gap');
});

test('the seller is told nothing about who asked, or why (C6)', async () => {
  const leaked = await owner.query(
    `SELECT count(*)::int AS n FROM (
       SELECT to_jsonb(a)::text AS t FROM audit_event a WHERE a.tenant_id = $1
       UNION ALL SELECT to_jsonb(o)::text FROM course_order o WHERE o.tenant_id = $1
       UNION ALL SELECT to_jsonb(c)::text FROM course_credit_note c WHERE c.tenant_id = $1
       UNION ALL SELECT to_jsonb(p)::text FROM payment p WHERE p.tenant_id = $1) x
      WHERE t ILIKE '%Priya%' OR t ILIKE '%Arjun%' OR t LIKE '%9822200001%' OR t LIKE '%' || $2 || '%'`,
    [id.seller.tenantId, id.priyaUser],
  );
  assert.equal(leaked.rows[0].n, 0);
  // Nor the aggregator, which the seller can read in their own dashboard.
  assert.ok(refundCalls.every((c) => !JSON.stringify(c.body).includes('Arjun')));
});

// ====================================================== outside the promise

test('out of the window: a dispute for AI School, and no money moves', async () => {
  await capture(id.otherPending.orderId, id.otherPending.amountPaise);
  id.otherPurchase = id.otherPending.purchaseId;
  assert.equal((await get('other', 'open/purchases')).body[0].status, 'paid');
  await owner.query("UPDATE network_purchase SET paid_at = now() - interval '8 days' WHERE id = $1", [
    id.otherPurchase,
  ]);
  const before = refundCalls.length;

  const r = await post('other', `open/purchases/${id.otherPurchase}/refund`, { reason: 'I was travelling' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.route, 'dispute');
  assert.equal(r.body.status, 'open');
  assert.equal(r.body.policyRefusal, 'window_closed');
  assert.equal(r.body.creditNoteNumber, null);
  assert.equal(refundCalls.length, before);
  assert.equal((await atSeller(id.otherPurchase)).order.status, 'paid');
  assert.equal((await get('other', `open/purchases/${id.otherPurchase}/lessons`)).status, 200, 'still theirs');
  assert.equal((await openAudit('network_refund.disputed', r.body.id)).length, 1);
  id.otherDispute = r.body.id;

  // Asking again while it waits is the same 409.
  assert.equal((await post('other', `open/purchases/${id.otherPurchase}/refund`, { reason: 'Hello?' })).status, 409);
});

test('over the watch limit: a dispute too', async () => {
  id.thirdPurchase = await bought('third');
  // 300 s of the 1000 s course: 30%, over the 20% limit.
  const progress = await post('third', `open/purchases/${id.thirdPurchase}/progress`, {
    packets: [
      {
        contentItemId: id.seller.first,
        furthestPositionMs: 300000,
        clientTs: new Date().toISOString(),
        idempotencyKey: `p-${randomUUID()}`,
      },
    ],
  });
  assert.equal(progress.body.watchedBp, 3000);
  const before = refundCalls.length;

  const r = await post('third', `open/purchases/${id.thirdPurchase}/refund`, { reason: 'Too hard for me' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.route, 'dispute');
  assert.equal(r.body.policyRefusal, 'watched_too_much');
  assert.equal(r.body.watchedBp, 3000);
  assert.equal(refundCalls.length, before);
  id.thirdDispute = r.body.id;
});

test('who decides is a permission row: not the seller, not the operator role, not a reader', async () => {
  // The seller is a school user; the endpoints are the platform's.
  assert.equal((await get('seller', 'platform/network/refunds')).status, 403);
  // The operator role opens schools for support; it is not the network_disputes cell.
  assert.equal((await get('operator', 'platform/network/refunds')).status, 403);
  assert.equal((await post('operator', `platform/network/refunds/${id.otherDispute}/approve`, {})).status, 403);
  assert.equal((await get('priya', 'platform/network/refunds')).status, 403);
  // R reads the queue and cannot decide.
  const queue = await get('reader', 'platform/network/refunds');
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  assert.deepEqual(queue.body.map((d) => d.id), [id.otherDispute, id.thirdDispute]);
  assert.equal((await post('reader', `platform/network/refunds/${id.otherDispute}/approve`, {})).status, 403);
  assert.equal(
    (await post('reader', `platform/network/refunds/${id.thirdDispute}/decline`, { note: 'No' })).status,
    403,
  );
  assert.equal((await atSeller(id.otherPurchase)).order.status, 'paid');
});

test('AI School declines a dispute with a note; deciding again is a 409', async () => {
  assert.equal((await post('desk', `platform/network/refunds/${id.thirdDispute}/decline`, {})).status, 422);
  const r = await post('desk', `platform/network/refunds/${id.thirdDispute}/decline`, {
    note: 'Most of the course was watched before asking.',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'declined');
  assert.equal(r.body.decidedBy, 'Desk Divya');
  assert.equal((await post('desk', `platform/network/refunds/${id.thirdDispute}/decline`, { note: 'Again' })).status, 409);
  assert.equal((await post('desk', `platform/network/refunds/${id.thirdDispute}/approve`, {})).status, 409);

  const mine = (await get('third', `open/purchases/${id.thirdPurchase}/refund`)).body;
  assert.equal(mine.status, 'declined');
  assert.equal(mine.decisionNote, 'Most of the course was watched before asking.');
  assert.equal((await atSeller(id.thirdPurchase)).order.status, 'paid');
  assert.equal((await get('third', `open/purchases/${id.thirdPurchase}/lessons`)).status, 200);
  assert.equal((await openAudit('network_refund.dispute_declined', id.thirdDispute)).length, 1);
  const ours = await owner.query(
    "SELECT actor_user_id FROM audit_event WHERE tenant_id = $1 AND action = 'network_refund.dispute_declined'",
    [id.platform],
  );
  assert.equal(ours.rows.length, 1, 'our own trail, in the platform tenant');
});

test('approving a dispute: a refusal puts it back in the queue; then it is refunded once, as the seller', async () => {
  refundAnswer = 'refuse';
  const refused = await post('desk', `platform/network/refunds/${id.otherDispute}/approve`, { note: 'Fair enough' });
  assert.equal(refused.status, 502, JSON.stringify(refused.body));
  refundAnswer = 'ok';
  let queue = (await get('desk', 'platform/network/refunds')).body;
  assert.deepEqual(queue.map((d) => d.id), [id.otherDispute]);
  assert.match(queue[0].lastFailure, /did not accept/);
  assert.equal(queue[0].attempts, 1);
  assert.equal((await atSeller(id.otherPurchase)).order.status, 'paid');
  assert.equal((await atSeller(id.otherPurchase)).notes.length, 0);

  const before = successfulRefunds();
  const r = await post('desk', `platform/network/refunds/${id.otherDispute}/approve`, { note: 'Fair enough' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'refunded');
  assert.equal(r.body.decidedBy, 'Desk Divya');
  assert.match(r.body.creditNoteNumber, /\/00003$/);
  assert.equal(successfulRefunds(), before + 1);

  // Decided once: approving or declining again is a 409, and no second refund.
  assert.equal((await post('desk', `platform/network/refunds/${id.otherDispute}/approve`, {})).status, 409);
  assert.equal(
    (await post('desk', `platform/network/refunds/${id.otherDispute}/decline`, { note: 'Changed mind' })).status,
    409,
  );
  assert.equal(successfulRefunds(), before + 1);

  const seller = await atSeller(id.otherPurchase);
  assert.equal(seller.order.status, 'refunded');
  assert.equal(seller.notes.length, 1);
  const refunded = await sellerAudit('course_order.refunded', seller.orderId);
  assert.match(refunded[0].actor_label, /^AI School refund dispute: Desk Divya/);
  assert.match(refunded[0].reason, /AI School’s decision/);

  const mine = (await get('other', 'open/purchases')).body.find((p) => p.id === id.otherPurchase);
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.creditNoteNumber, r.body.creditNoteNumber);
  assert.equal((await get('other', `open/purchases/${id.otherPurchase}/lessons`)).status, 402);
  queue = (await get('desk', 'platform/network/refunds')).body;
  assert.deepEqual(queue, []);
});

// ====================================================== the seller's own refund

test('the seller’s own refund issues the credit note too, and the learner sees it', async () => {
  id.fifthPurchase = await bought('fifth');
  const orderId = await sellerOrderOf(id.fifthPurchase);
  const refunded = await post('seller', `learning/purchases/${orderId}/refund`, { reason: 'Course withdrawn' });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));
  const seller = await atSeller(id.fifthPurchase);
  assert.equal(seller.notes.length, 1);
  assert.equal(seller.notes[0].reason, 'Course withdrawn');

  const mine = (await get('fifth', 'open/purchases')).body[0];
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.creditNoteNumber, seller.notes[0].number);
  // And asking now finds it refunded.
  assert.equal((await post('fifth', `open/purchases/${id.fifthPurchase}/refund`, { reason: 'Me too' })).status, 409);
});

// ============================================ any operator decides (G2, S3-API-57)

test('a platform operator granted by the preset decides a dispute, audited with who decided', async () => {
  // The platform's operator role as a platform bootstrap leaves it: the preset applied, additively.
  process.env.PLATFORM_PRESET = join(HERE, '..', '..', '..', 'authz', 'platform-preset.json');
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');
  await owner.query('BEGIN');
  try {
    await applyPlatformPreset(owner, id.platform, readPlatformPreset());
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }

  const purchase = await bought('sixth');
  await owner.query("UPDATE network_purchase SET paid_at = now() - interval '8 days' WHERE id = $1", [purchase]);
  const asked = await post('sixth', `open/purchases/${purchase}/refund`, { reason: 'Past the window' });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.equal(asked.body.route, 'dispute');

  // A reader (R) still cannot decide; the operator can read the queue and decide.
  assert.equal((await post('reader', `platform/network/refunds/${asked.body.id}/decline`, { note: 'No' })).status, 403);
  assert.equal((await get('operator', 'platform/network/refunds')).status, 200);
  const r = await post('operator', `platform/network/refunds/${asked.body.id}/decline`, {
    note: 'Outside the seven days.',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'declined');
  assert.equal(r.body.decidedBy, 'Reviewer Ravi');

  assert.equal((await openAudit('network_refund.dispute_declined', asked.body.id)).length, 1);
  const ours = await owner.query(
    "SELECT actor_user_id FROM audit_event WHERE tenant_id = $1 AND action = 'network_refund.dispute_declined' AND entity_id = $2",
    [id.platform, asked.body.id],
  );
  assert.equal(ours.rows.length, 1, 'our own trail, in the platform tenant');
  const ravi = (
    await owner.query("SELECT id FROM app_user WHERE tenant_id = $1 AND email = 'ops@aischool.example'", [id.platform])
  ).rows[0].id;
  assert.equal(ours.rows[0].actor_user_id, ravi, 'the decider is on the audit row');
  const row = await owner.query('SELECT decided_by_user_id FROM network_refund_request WHERE id = $1', [asked.body.id]);
  assert.equal(row.rows[0].decided_by_user_id, ravi);
});

test('an already noted network refund is not noted again when the aggregator’s notice arrives (S2-PAY-17)', async () => {
  // Widening the note to every in-school sale must not give a network sale a
  // second one: the aggregator's own refund notice, arriving after the
  // seller's refund, finds the order refunded and issues nothing.
  const orderId = await sellerOrderOf(id.fifthPurchase);
  const before = await atSeller(id.fifthPurchase);
  assert.equal(before.notes.length, 1);
  const payment = (
    await owner.query('SELECT provider_ref, amount_paise FROM payment WHERE course_order_id = $1', [orderId])
  ).rows[0];
  const raw = JSON.stringify({
    event: 'payment.refunded',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
          order_id: payment.provider_ref,
          amount: Number(payment.amount_paise),
          amount_refunded: Number(payment.amount_paise),
          status: 'refunded',
          method: 'upi',
        },
      },
    },
  });
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ignored');

  const after = await atSeller(id.fifthPurchase);
  assert.equal(after.notes.length, 1);
  assert.equal(after.notes[0].number, before.notes[0].number);
  assert.equal((await sellerAudit('course_credit_note.issued', orderId)).length, 1);

  // The seller's own sales list shows the note beside the invoice.
  const sales = await get('seller', 'learning/sales');
  const sale = sales.body.items.find((s) => s.id === orderId);
  assert.equal(sale.creditNoteNumber, before.notes[0].number);
});

// ====================================================== isolation and the floor

test('requests and credit notes are invisible from every other tenant', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  const count = async (tenant, table) => {
    await appClient.query('BEGIN');
    if (tenant) await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
    const { rows } = await appClient.query(`SELECT count(*)::int AS n FROM ${table}`);
    await appClient.query('ROLLBACK');
    return rows[0].n;
  };
  try {
    assert.ok((await count(id.open, 'network_refund_request')) >= 4);
    assert.ok((await count(id.seller.tenantId, 'course_credit_note')) >= 4);
    for (const tenant of [id.seller.tenantId, id.elsewhere.tenantId, id.platform, null]) {
      assert.equal(await count(tenant, 'network_refund_request'), 0, `requests from ${tenant}`);
    }
    for (const tenant of [id.open, id.elsewhere.tenantId, id.platform, null]) {
      assert.equal(await count(tenant, 'course_credit_note'), 0, `credit notes from ${tenant}`);
    }
  } finally {
    await appClient.end();
  }
});

test('the floor: no request on somebody else’s purchase, no credit note on an unrefunded sale', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    // Priya's user, Tara's paid purchase.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    await assert.rejects(
      appClient.query(
        `INSERT INTO network_refund_request
           (tenant_id, branch_id, user_id, purchase_id, route, status, reason, watched_bp, paid_at, refund_until)
         SELECT tenant_id, branch_id, $2, id, 'policy', 'refunding', 'Not mine', 0, paid_at, now()
           FROM network_purchase WHERE id = $1`,
        [id.thirdPurchase, id.priyaUser],
      ),
      /own paid purchase/,
    );
    await appClient.query('ROLLBACK');

    // A refunded request cannot be reopened.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    await assert.rejects(
      appClient.query("UPDATE network_refund_request SET status = 'open' WHERE purchase_id = $1", [
        id.priyaPurchase,
      ]),
      /cannot move from refunded/,
    );
    await appClient.query('ROLLBACK');

    // A credit note against a sale that is still paid.
    const paidOrder = await sellerOrderOf(id.thirdPurchase);
    const series = (
      await owner.query("SELECT id FROM invoice_series WHERE tenant_id = $1 AND supply = 'credit_note'", [
        id.seller.tenantId,
      ])
    ).rows[0].id;
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.seller.tenantId]);
    await assert.rejects(
      appClient.query(
        `INSERT INTO course_credit_note
           (tenant_id, branch_id, order_id, series_id, serial, number, reason, against_invoice_number,
            against_invoiced_on, hsn_sac, gst_rate_bp, price_paise, tax_paise, total_paise)
         VALUES ($1, $2, $3, $4, 99, 'CN/X/99', 'Not refunded', '', now()::date, '', 0, 1, 0, 1)`,
        [id.seller.tenantId, id.seller.branchId, paidOrder, series],
      ),
      /refunded, invoiced course sale/,
    );
    await appClient.query('ROLLBACK');
    // And an issued one is never edited.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.seller.tenantId]);
    await assert.rejects(appClient.query("UPDATE course_credit_note SET reason = 'Edited'"), /permission denied/);
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});
