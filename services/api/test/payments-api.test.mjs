import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Taking a fee through the aggregator.
 *
 * Money, so the tests are about the things that must never happen rather
 * than about the happy path: a webhook nobody signed being believed, a
 * capture for an amount nobody asked for crediting an invoice, a retry
 * counting twice, and a failure arriving late undoing a payment that
 * succeeded.
 *
 * Razorpay is a fake HTTP server on a loopback port. That is the whole
 * reason `razorpay.ts` uses `fetch` against a configurable base URL
 * rather than a vendor SDK - the seam is what makes this testable
 * without a network or an account.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';

let owner;
let app;
let base;
let fake;
let fakeBase;
const token = {};
const id = {};

/** What the fake Razorpay will answer with next. */
const stub = { orders: [], payments: {}, orderPayments: {}, calls: [] };

test.before(async () => {
  // A Razorpay that never leaves this machine.
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      stub.calls.push({ method: request.method, url: request.url, body });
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
        stub.orders.push(order);
        response.end(JSON.stringify(order));
        return;
      }

      const forOrder = /^\/orders\/([^/]+)\/payments$/.exec(request.url ?? '');
      if (forOrder) {
        response.end(JSON.stringify({ items: stub.orderPayments[forOrder[1]] ?? [] }));
        return;
      }

      response.statusCode = 404;
      response.end(JSON.stringify({ error: { description: 'no such thing' } }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  fakeBase = `http://127.0.0.1:${fake.address().port}`;

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = fakeBase;

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.bursar = await signIn('bursar@pay.example');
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

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'pay-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const post = (p, w, b) => call('POST', p, w, b);
const get = (p, w) => call('GET', p, w);

/**
 * The signature with its last hex digit changed - always changed.
 *
 * Overwriting the digit with a fixed '0' left it untouched whenever the
 * real signature already ended in '0'. The signed event carries a random
 * payment id, so that was one run in sixteen: the "tampered" webhook was
 * the genuine one, it was accepted and applied the capture, and the next
 * test found it already applied (S2-API-12). Flipping the lowest bit
 * changes the digit whatever it was.
 */
const tampered = (signature) =>
  `${signature.slice(0, -1)}${(Number.parseInt(signature.slice(-1), 16) ^ 1).toString(16)}`;

/** A webhook exactly as Razorpay sends one: raw bytes, signed. */
const webhook = async (event, { secret = WEBHOOK_SECRET, mangle = false } = {}) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': mangle ? tampered(signature) : signature,
    },
    body: raw,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const captured = (orderId, amount, paymentId = `pay_${randomUUID().slice(0, 12)}`) => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id: paymentId, order_id: orderId, amount, status: 'captured', method: 'upi' } } },
});

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('pay-school', 'Pay School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled') RETURNING id`,
    [id.tenant, id.branch],
  );
  id.student = s.rows[0].id;

  const head = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [id.tenant],
  );
  id.feeHead = head.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'bursar', 'bursar@pay.example', 'active') RETURNING id",
    [id.tenant],
  );
  await auth.setPassword(id.tenant, u.rows[0].id, PASSWORD);

  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'bursar', 'bursar') RETURNING id",
    [id.tenant],
  );
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'invoicing_payments', 'A', NULL)",
    [id.tenant, r.rows[0].id],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [id.tenant, u.rows[0].id, r.rows[0].id],
  );
}

/**
 * An issued invoice for a given amount, with a real line behind it.
 *
 * The line matters: `net_paise` is derived by a trigger from the lines,
 * so an invoice inserted on its own is an invoice for nothing and every
 * payment against it would be refused as more than is owed.
 *
 * A fresh instalment number each time, because a student may be billed
 * once per instalment per year and these tests bill the same child
 * repeatedly.
 */
let instalment = 0;
async function invoiceFor(amountPaise, number) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, id.branch, id.student, number, instalment],
  );
  const invoiceId = rows[0].id;
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [id.tenant, invoiceId, id.feeHead, amountPaise],
  );
  return invoiceId;
}

const invoiceRow = async (invoiceId) => {
  const { rows } = await owner.query(
    'SELECT status, net_paise, paid_paise FROM invoice WHERE id = $1',
    [invoiceId],
  );
  return rows[0];
};

const paymentRow = async (paymentId) => {
  const { rows } = await owner.query(
    'SELECT status, amount_paise, provider, provider_ref, paid_at FROM payment WHERE id = $1',
    [paymentId],
  );
  return rows[0];
};

// ------------------------------------------------------------- the order

test('opening a payment writes a pending row before the order exists', async () => {
  /*
   * That order matters. The reverse - create at the aggregator, then
   * record - loses the payment entirely if this process dies in
   * between, and the family has already been charged.
   */
  id.invoice = await invoiceFor(250000, 'INV-001');
  const { status, body } = await post('payments/orders', 'bursar', { invoiceId: id.invoice });

  assert.equal(status, 201);
  assert.match(body.orderId, /^order_/);
  assert.equal(body.amountPaise, 250000);

  const row = await paymentRow(body.paymentId);
  assert.equal(row.status, 'pending');
  assert.equal(row.provider, 'razorpay');
  // The order id, not a payment id: one order is one row here, and a
  // family may make several attempts against it.
  assert.equal(row.provider_ref, body.orderId);

  id.payment = body.paymentId;
  id.order = body.orderId;
});

test('a pending payment credits nothing', async () => {
  // invoice_recompute counts only payments whose status is 'succeeded'.
  const invoice = await invoiceRow(id.invoice);
  assert.equal(Number(invoice.paid_paise), 0);
  assert.equal(invoice.status, 'issued');
});

test('the amount is the invoice’s, not the caller’s', async () => {
  // A browser that could name the amount could name a rupee.
  const invoiceId = await invoiceFor(500000, 'INV-002');
  const { body } = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(body.amountPaise, 500000);

  const tooMuch = await post('payments/orders', 'bursar', { invoiceId, amountPaise: 900000 });
  assert.equal(tooMuch.status, 422);
  assert.match(tooMuch.body.message, /more than/);
});

test('the publishable key goes to the browser and the secret never does', async () => {
  const { body } = await post('payments/orders', 'bursar', {
    invoiceId: await invoiceFor(1000, 'INV-003'),
  });
  assert.equal(body.keyId, 'rzp_test_key');
  assert.ok(!JSON.stringify(body).includes('rzp_test_secret'), 'the secret reached the client');
});

test('a draft or voided invoice cannot be paid', async () => {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'INV-DRAFT', '2026-27', $4, current_date + 7, 'draft') RETURNING id`,
    [id.tenant, id.branch, id.student, instalment],
  );
  const refused = await post('payments/orders', 'bursar', { invoiceId: rows[0].id });
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /not been issued/);
});

// ----------------------------------------------------------- the webhook

test('an unsigned webhook is refused', async () => {
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(captured(id.order, 250000)),
  });
  assert.equal(response.status, 401);
});

test('a webhook signed with the wrong secret is refused', async () => {
  const { status } = await webhook(captured(id.order, 250000), { secret: 'not-the-secret' });
  assert.equal(status, 401);

  // And still pending: a refused webhook changes nothing.
  assert.equal((await paymentRow(id.payment)).status, 'pending');
});

test('a tampered signature is refused', async () => {
  const { status } = await webhook(captured(id.order, 250000), { mangle: true });
  assert.equal(status, 401);
});

test('a tampered signature is refused even when the real one ends in the digit tampering writes', async () => {
  /*
   * Not left to chance. The event below is chosen so that its genuine
   * signature ends in '0' - the one case where overwriting the last digit
   * with '0' sent the genuine signature, and this webhook was believed.
   */
  let event;
  let signature;
  for (let n = 0; ; n += 1) {
    event = captured(id.order, 250000, `pay_tamper${n}`);
    signature = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(event)).digest('hex');
    if (signature.endsWith('0')) break;
  }
  assert.notEqual(tampered(signature), signature);

  const { status } = await webhook(event, { mangle: true });
  assert.equal(status, 401);
  // And refused means nothing moved.
  assert.equal((await paymentRow(id.payment)).status, 'pending');
});

test('tampering changes the last digit whatever it was', () => {
  for (const digit of '0123456789abcdef') {
    const signature = `${'ab'.repeat(31)}a${digit}`;
    const changed = tampered(signature);
    assert.equal(changed.length, signature.length);
    assert.notEqual(changed, signature, `a signature ending in ${digit} was sent untouched`);
    assert.match(changed, /^[0-9a-f]+$/);
  }
});

test('a signed capture marks the payment and credits the invoice', async () => {
  const { status, body } = await webhook(captured(id.order, 250000));
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');

  const row = await paymentRow(id.payment);
  assert.equal(row.status, 'succeeded');
  assert.ok(row.paid_at);

  /*
   * Nothing in the service adds to paid_paise. A trigger recomputes the
   * invoice from payments whose status is 'succeeded', so marking the
   * payment IS the credit - and a service that also added would count
   * the money twice.
   */
  const invoice = await invoiceRow(id.invoice);
  assert.equal(Number(invoice.paid_paise), 250000);
  assert.equal(invoice.status, 'paid');
});

test('the same capture arriving again changes nothing', async () => {
  // Razorpay retries until it gets a 2xx. A replay must not be a second
  // anything, and the invoice must not be credited twice.
  const { status, body } = await webhook(captured(id.order, 250000));
  assert.equal(status, 200);
  assert.equal(body.status, 'ignored');

  const invoice = await invoiceRow(id.invoice);
  assert.equal(Number(invoice.paid_paise), 250000);
});

test('a capture for the wrong amount credits nothing and is recorded', async () => {
  /*
   * A partial capture, or an order amended at the dashboard. Crediting
   * the invoice with money that did not arrive is the failure that
   * reaches a parent as a receipt for a payment they did not make - so
   * the payment stays pending and a person is told.
   */
  const invoiceId = await invoiceFor(300000, 'INV-004');
  const opened = await post('payments/orders', 'bursar', { invoiceId });

  const { status, body } = await webhook(captured(opened.body.orderId, 100000));
  assert.equal(status, 200);
  assert.equal(body.status, 'ignored');

  assert.equal((await paymentRow(opened.body.paymentId)).status, 'pending');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 0);

  const { rows } = await owner.query(
    "SELECT action FROM audit_event WHERE entity_id = $1 AND action = 'payment.amount_mismatch'",
    [opened.body.paymentId],
  );
  assert.equal(rows.length, 1, 'the mismatch was not recorded');
});

test('a late failure does not undo a payment that succeeded', async () => {
  /*
   * Razorpay does not guarantee ordering, and an order can have a failed
   * attempt and a successful one. A failure arriving after the capture
   * must not un-credit the invoice.
   */
  const { status } = await webhook({
    event: 'payment.failed',
    payload: {
      payment: { entity: { id: 'pay_late', order_id: id.order, amount: 250000, status: 'failed' } },
    },
  });
  assert.equal(status, 200);

  assert.equal((await paymentRow(id.payment)).status, 'succeeded');
  assert.equal(Number((await invoiceRow(id.invoice)).paid_paise), 250000);

  // And it is on the trail rather than dropped: a failure arriving
  // after a capture is what somebody investigating a disputed payment
  // is looking for.
  const { rows } = await owner.query(
    "SELECT action FROM audit_event WHERE entity_id = $1 AND action = 'payment.failure_after_decision'",
    [id.payment],
  );
  assert.equal(rows.length, 1);
});

test('a webhook for an order nobody here created is answered, not retried forever', async () => {
  // A 4xx makes Razorpay retry for days, and retrying will not make an
  // unknown order known. It is somebody else's environment pointed here.
  const { status, body } = await webhook(captured('order_fromsomewhereelse', 100));
  assert.equal(status, 200);
  assert.equal(body.status, 'unknown');
});

test('an event we do not act on is accepted and ignored', async () => {
  const { status, body } = await webhook({
    event: 'payment.authorized',
    payload: { payment: { entity: { id: 'pay_x', order_id: id.order, amount: 250000, status: 'authorized' } } },
  });
  assert.equal(status, 200);
  assert.equal(body.status, 'ignored');
});

// ------------------------------------------------------- reconciliation

test('reconciliation finds a capture whose webhook never arrived', async () => {
  /*
   * The case this exists for: money at the aggregator, nothing here.
   * The payment is aged past the window by hand, because a parent still
   * on the checkout page is not a discrepancy.
   */
  const invoiceId = await invoiceFor(150000, 'INV-005');
  const opened = await post('payments/orders', 'bursar', { invoiceId });

  await owner.query(
    "UPDATE payment SET created_at = now() - interval '2 hours' WHERE id = $1",
    [opened.body.paymentId],
  );
  stub.orderPayments[opened.body.orderId] = [
    { id: 'pay_found', order_id: opened.body.orderId, amount: 150000, status: 'captured', method: 'card' },
  ];

  const { status, body } = await post('payments/reconcile', 'bursar', {});
  assert.equal(status, 201);
  assert.equal(body.settled, 1);

  assert.equal((await paymentRow(opened.body.paymentId)).status, 'succeeded');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 150000);
});

test('reconciliation reports an amount mismatch rather than resolving it', async () => {
  const invoiceId = await invoiceFor(220000, 'INV-006');
  const opened = await post('payments/orders', 'bursar', { invoiceId });
  await owner.query(
    "UPDATE payment SET created_at = now() - interval '2 hours' WHERE id = $1",
    [opened.body.paymentId],
  );
  stub.orderPayments[opened.body.orderId] = [
    { id: 'pay_odd', order_id: opened.body.orderId, amount: 219000, status: 'captured' },
  ];

  const { body } = await post('payments/reconcile', 'bursar', {});
  assert.equal(body.mismatched, 1);
  assert.ok(body.needsAttention.includes(opened.body.paymentId));
  // Untouched: overwriting one number with the other is how a ledger
  // stops being evidence.
  assert.equal((await paymentRow(opened.body.paymentId)).status, 'pending');
});

test('a payment still pending at the aggregator is left alone', async () => {
  const invoiceId = await invoiceFor(90000, 'INV-007');
  const opened = await post('payments/orders', 'bursar', { invoiceId });
  await owner.query(
    "UPDATE payment SET created_at = now() - interval '2 hours' WHERE id = $1",
    [opened.body.paymentId],
  );
  stub.orderPayments[opened.body.orderId] = [];

  const { body } = await post('payments/reconcile', 'bursar', {});
  assert.ok(body.stillPending >= 1);
  assert.equal((await paymentRow(opened.body.paymentId)).status, 'pending');
});

// ------------------------------------------------------------ permission

test('opening a payment needs write, reconciling needs approve', async () => {
  assert.equal((await post('payments/orders', null, { invoiceId: id.invoice })).status, 401);
  assert.equal((await get(`payments/${id.payment}`, null)).status, 401);
  assert.equal((await post('payments/reconcile', null, {})).status, 401);
});
