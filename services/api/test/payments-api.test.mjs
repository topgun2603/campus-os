import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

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
const stub = { orders: [], payments: {}, orderPayments: {}, calls: [], refundFails: null };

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

      const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url ?? '');
      if (request.method === 'POST' && refund) {
        if (stub.refundFails) {
          response.statusCode = 502;
          response.end(JSON.stringify({ error: { description: stub.refundFails } }));
          return;
        }
        const sent = JSON.parse(body);
        response.end(
          JSON.stringify({
            id: `rfnd_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            payment_id: refund[1],
            amount: sent.amount,
            status: 'processed',
          }),
        );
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
  token.rival = await signIn('bursar@rival.example', 'rival-school');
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

async function signIn(email, tenantSlug = 'pay-school') {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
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

/** The school these tests are about, and a second one that must never see its money. */
const rival = {};

async function buildSchool() {
  await buildOne(id, 'pay-school', 'bursar@pay.example');
  await buildOne(rival, 'rival-school', 'bursar@rival.example');
  // The rival is onboarded from the start; the school under test is not,
  // because the first thing tested is that it cannot collect.
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
     VALUES ($1, 'razorpay', 'acc_rival', 'active')`,
    [rival.tenant],
  );
}

async function buildOne(into, slug, email) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  into.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [into.tenant],
  );
  into.branch = b.rows[0].id;

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled') RETURNING id`,
    [into.tenant, into.branch],
  );
  into.student = s.rows[0].id;

  const head = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [into.tenant],
  );
  into.feeHead = head.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'bursar', $2, 'active') RETURNING id",
    [into.tenant, email],
  );
  await auth.setPassword(into.tenant, u.rows[0].id, PASSWORD);

  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'bursar', 'bursar') RETURNING id",
    [into.tenant],
  );
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'invoicing_payments', 'A', NULL)",
    [into.tenant, r.rows[0].id],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [into.tenant, u.rows[0].id, r.rows[0].id],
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
async function invoiceFor(amountPaise, number, school = id) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [school.tenant, school.branch, school.student, number, instalment],
  );
  const invoiceId = rows[0].id;
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [school.tenant, invoiceId, school.feeHead, amountPaise],
  );
  return invoiceId;
}

/** The body of the last order sent to the fake aggregator. */
const lastOrderSent = () => {
  const sent = stub.calls.findLast((c) => c.method === 'POST' && c.url === '/orders');
  return sent ? JSON.parse(sent.body) : undefined;
};
const ordersSent = () => stub.calls.filter((c) => c.method === 'POST' && c.url === '/orders').length;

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

// ------------------------------------------- where the money goes (S2-PAY-05)

test('a school with no linked account can be invoiced and cannot collect', async () => {
  /*
   * ADR-0007, word for word. Without an account there is nowhere for the
   * order's transfer to go, and an order without a transfer settles into
   * the platform's own account. So: refused before anything is written,
   * and before the aggregator is asked for anything.
   */
  const invoiceId = await invoiceFor(100000, 'INV-NOACC');
  const before = ordersSent();

  const refused = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.match(refused.body.message, /no linked account/i);

  assert.equal(ordersSent(), before, 'an order was created for a school that cannot be paid');
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM payment WHERE invoice_id = $1', [
    invoiceId,
  ]);
  assert.equal(rows[0].n, 0, 'a refused order left a payment row behind');
  // The invoice itself is untouched and still owed: invoiced, not collected.
  assert.equal((await invoiceRow(invoiceId)).status, 'issued');
});

test('an account the aggregator has not activated cannot collect either', async () => {
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
     VALUES ($1, 'razorpay', 'acc_payschool', 'pending')`,
    [id.tenant],
  );
  const before = ordersSent();
  for (const status of ['pending', 'suspended']) {
    await owner.query('UPDATE payout_account SET status = $2 WHERE tenant_id = $1', [
      id.tenant,
      status,
    ]);
    const refused = await post('payments/orders', 'bursar', {
      invoiceId: await invoiceFor(100000, `INV-${status}`),
    });
    assert.equal(refused.status, 422, `${status}: ${JSON.stringify(refused.body)}`);
    assert.match(refused.body.message, new RegExp(status));
  }
  assert.equal(ordersSent(), before);

  // Active from here on, so the rest of the file reads as an onboarded school.
  await owner.query("UPDATE payout_account SET status = 'active' WHERE tenant_id = $1", [
    id.tenant,
  ]);
});

test('every order carries one transfer of its whole amount to the school’s own account', async () => {
  const invoiceId = await invoiceFor(123457, 'INV-TRANSFER');
  const { status, body } = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(status, 201, JSON.stringify(body));

  const sent = lastOrderSent();
  assert.equal(sent.amount, 123457);
  // One leg (ADR-0009): the whole amount, to this school, nothing held back
  // for anybody - so nothing is left to rest with the platform.
  assert.deepEqual(
    sent.transfers.map(({ account, amount, currency, on_hold }) => ({
      account,
      amount,
      currency,
      on_hold,
    })),
    [{ account: 'acc_payschool', amount: 123457, currency: 'INR', on_hold: false }],
  );

  // And the row remembers where its money was sent, for reconciliation
  // and refunds - not looked up later from an account that may change.
  const { rows } = await owner.query('SELECT transfer_account_ref FROM payment WHERE id = $1', [
    body.paymentId,
  ]);
  assert.equal(rows[0].transfer_account_ref, 'acc_payschool');

  const trail = await owner.query(
    "SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'payment.started'",
    [body.paymentId],
  );
  assert.equal(trail.rows[0].after.transferTo, 'acc_payschool');
});

test('one school’s payment never names another school’s account', async () => {
  /*
   * Both schools open an order in turn. Each order's transfer names its
   * own school's account and no other - the account is read under the
   * caller's tenant, so another school's cannot be read at all.
   */
  const ours = await post('payments/orders', 'bursar', {
    invoiceId: await invoiceFor(40000, 'INV-OURS'),
  });
  assert.equal(ours.status, 201);
  assert.deepEqual(
    lastOrderSent().transfers.map((t) => t.account),
    ['acc_payschool'],
  );

  const theirs = await post('payments/orders', 'rival', {
    invoiceId: await invoiceFor(40000, 'INV-THEIRS', rival),
  });
  assert.equal(theirs.status, 201, JSON.stringify(theirs.body));
  assert.deepEqual(
    lastOrderSent().transfers.map((t) => t.account),
    ['acc_rival'],
  );

  // Cross-tenant: neither school can read the other's payment. The guard
  // refuses it as a row out of reach (S2-PAY-10) - the same 403 as another
  // family's payment and an id that names none, so it cannot be used to ask
  // which payments exist.
  for (const [id, who] of [
    [theirs.body.paymentId, 'bursar'],
    [ours.body.paymentId, 'rival'],
  ]) {
    const refused = await get(`payments/${id}`, who);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.message, 'Not permitted for this student.');
  }
});

test('a school cannot claim another school’s linked account', async () => {
  /*
   * Two schools naming one linked account is how one school's fees land in
   * the other's bank, and row level security on payments cannot stop it -
   * each school would see only its own rows while the money went to one
   * place. 0053 makes the account unique across schools.
   */
  const refused = await call('PUT', 'settlements/account', 'rival', {
    providerAccountRef: 'acc_payschool',
    status: 'active',
  });
  // One person cannot name a different account at all (S2-PAY-13); the
  // database's refusal of another school's account, through the two-person
  // path, is in payout-proposals-api.test.mjs.
  assert.equal(refused.status, 403, JSON.stringify(refused.body));

  const { rows } = await owner.query(
    'SELECT provider_account_ref FROM payout_account WHERE tenant_id = $1',
    [rival.tenant],
  );
  assert.equal(rows[0].provider_account_ref, 'acc_rival', 'the rival’s account was changed');
});

test('the database refuses an order recorded with no destination', async () => {
  // The floor under the service: a future caller that forgets the transfer
  // fails at the insert rather than in a bank statement.
  const invoiceId = await invoiceFor(100, 'INV-NOWHERE');
  await assert.rejects(
    owner.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status,
                            escrow_state, provider, provider_ref, idempotency_key)
       VALUES ($1, $2, $3, 100, 'upi', 'pending', 'held', 'razorpay', 'order_nowhere', 'k-nowhere')`,
      [id.tenant, id.branch, invoiceId],
    ),
    /payment_order_names_its_school/,
  );
});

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

test('S4-API-136: a capture is given its receipt number, and the audit says which', async () => {
  // Numbered by the same statement that marked it succeeded, from the campus's series.
  const { rows } = await owner.query('SELECT receipt_no FROM payment WHERE id = $1', [id.payment]);
  assert.match(rows[0].receipt_no, /^RCT-MAIN\/\d{4}\/00001$/);
  const audit = await owner.query(
    "SELECT summary, after FROM audit_event WHERE entity_id = $1 AND action = 'payment.captured'",
    [id.payment],
  );
  assert.equal(audit.rows.length, 1);
  assert.ok(audit.rows[0].summary.endsWith(`receipt ${rows[0].receipt_no}`), audit.rows[0].summary);
  assert.equal(audit.rows[0].after.receiptNo, rows[0].receipt_no);
});

test('the same capture arriving again changes nothing', async () => {
  // Razorpay retries until it gets a 2xx. A replay must not be a second
  // anything, and the invoice must not be credited twice.
  const { status, body } = await webhook(captured(id.order, 250000));
  assert.equal(status, 200);
  assert.equal(body.status, 'ignored');

  const invoice = await invoiceRow(id.invoice);
  assert.equal(Number(invoice.paid_paise), 250000);
  // Nor a second receipt number.
  const { rows } = await owner.query('SELECT receipt_no FROM payment WHERE id = $1', [id.payment]);
  assert.match(rows[0].receipt_no, /\/00001$/);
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
  // Found by reconciliation, numbered all the same.
  const { rows } = await owner.query('SELECT receipt_no FROM payment WHERE id = $1', [opened.body.paymentId]);
  assert.match(rows[0].receipt_no ?? '', /^RCT-MAIN\/\d{4}\/\d{5}$/);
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

// ------------------------------------- whose bill, and paid once (S2-PAY-11)

const pendingOn = async (invoiceId) => {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS n, coalesce(sum(amount_paise), 0)::int AS paise
       FROM payment WHERE invoice_id = $1 AND status = 'pending'`,
    [invoiceId],
  );
  return rows[0];
};

/** Moves an open order out of the live window, and out of its minute's key. */
const ageOrder = (paymentId) =>
  owner.query(
    `UPDATE payment SET created_at = now() - interval '2 hours',
                        idempotency_key = 'aged:' || idempotency_key
      WHERE id = $1`,
    [paymentId],
  );

const auditFor = async (paymentId, action) => {
  const { rows } = await owner.query(
    'SELECT summary FROM audit_event WHERE entity_id = $1 AND action = $2',
    [paymentId, action],
  );
  return rows;
};

const refundsSent = () => stub.calls.filter((c) => /\/refund$/.test(c.url ?? ''));

test('a bursar whose grant is one campus opens no order on another campus’s bill', async () => {
  /*
   * The office's route used to check the module and not whose bill: a
   * bursar limited to one campus could open an order on any bill in the
   * school. Now the bill is a row the guard asks about.
   */
  const east = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id",
    [id.tenant],
  );
  const eastChild = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-E1', 'Kabir East', 'enrolled') RETURNING id`,
    [id.tenant, east.rows[0].id],
  );
  instalment += 1;
  const eastBill = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'INV-EAST-1', '2026-27', $4, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, east.rows[0].id, eastChild.rows[0].id, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', 70000)`,
    [id.tenant, eastBill.rows[0].id, id.feeHead],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const u = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'main bursar', 'main-bursar@pay.example', 'active') RETURNING id`,
    [id.tenant],
  );
  await auth.setPassword(id.tenant, u.rows[0].id, PASSWORD);
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     SELECT $1, $2, r.id, $3, NULL FROM role r WHERE r.tenant_id = $1 AND r.key = 'bursar'`,
    [id.tenant, u.rows[0].id, id.branch],
  );
  token.mainBursar = await signIn('main-bursar@pay.example');

  const orders = ordersSent();
  const refused = await post('payments/orders', 'mainBursar', { invoiceId: eastBill.rows[0].id });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, 'Not permitted for this student.');
  // The same answer for another school's bill and for an id that names none.
  for (const invoiceId of [await invoiceFor(1000, 'INV-RIVAL-9', rival), randomUUID()]) {
    const other = await post('payments/orders', 'mainBursar', { invoiceId });
    assert.equal(other.status, 403);
    assert.equal(other.body.message, refused.body.message);
  }
  assert.equal((await pendingOn(eastBill.rows[0].id)).n, 0);
  assert.equal(ordersSent(), orders, 'the aggregator was asked for an order');

  // Their own campus's bill, as before.
  const own = await post('payments/orders', 'mainBursar', {
    invoiceId: await invoiceFor(40000, 'INV-MAIN-9'),
  });
  assert.equal(own.status, 201);
  // And the school-wide bursar still reaches the other campus.
  const school = await post('payments/orders', 'bursar', { invoiceId: eastBill.rows[0].id });
  assert.equal(school.status, 201);
});

test('an order still open counts against the bill: a second checkout asks only for what is left', async () => {
  const invoiceId = await invoiceFor(400000, 'INV-ONCE-1');
  const first = await post('payments/orders', 'bursar', { invoiceId, amountPaise: 150000 });
  assert.equal(first.status, 201);

  // More than is left once the open order is counted, though not more than
  // the bill: refused, and it says why.
  const tooMuch = await post('payments/orders', 'bursar', { invoiceId, amountPaise: 300000 });
  assert.equal(tooMuch.status, 422);
  assert.match(tooMuch.body.message, /left to pay/);

  // Naming no amount asks for the rest, not the whole bill.
  const rest = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(rest.status, 201);
  assert.equal(rest.body.amountPaise, 250000);

  // Nothing is left, so a third checkout is refused - and writes nothing.
  const third = await post('payments/orders', 'bursar', { invoiceId, amountPaise: 1000 });
  assert.equal(third.status, 409);
  assert.match(third.body.message, /already open/);
  assert.deepEqual(await pendingOn(invoiceId), { n: 2, paise: 400000 });

  // Pressing "pay" again for the rest returns the checkout already open.
  const again = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(again.status, 201);
  assert.equal(again.body.paymentId, rest.body.paymentId);
  assert.equal(again.body.orderId, rest.body.orderId);
});

test('checkouts opened at the same moment on one bill never add up to more than it owes', async () => {
  /*
   * The race the lock is for. Without it each request reads the whole
   * balance as available and every one of them opens an order.
   */
  const invoiceId = await invoiceFor(300000, 'INV-RACE-1');
  const amounts = [100000, 120000, 140000, 160000, 180000, 200000];
  const answers = await Promise.all(
    amounts.map((amountPaise) => post('payments/orders', 'bursar', { invoiceId, amountPaise })),
  );
  for (const answer of answers) {
    assert.ok([201, 409, 422].includes(answer.status), JSON.stringify(answer));
  }
  const opened = answers.filter((a) => a.status === 201);
  assert.ok(opened.length >= 1);
  assert.ok(opened.length < amounts.length, 'every checkout was opened');
  const pending = await pendingOn(invoiceId);
  assert.equal(pending.n, opened.length);
  assert.ok(pending.paise <= 300000, `${pending.paise} is open against a bill of 300000`);
  assert.equal(
    pending.paise,
    opened.reduce((sum, a) => sum + a.body.amountPaise, 0),
  );
});

test('a family paying a bill twice is refunded the second payment, not credited it', async () => {
  /*
   * An order older than the live window no longer holds the bill, so a
   * second one can be opened - and then both are paid. The second capture
   * to arrive is more than the bill owes. It is returned in full and the
   * bill is credited once.
   */
  const invoiceId = await invoiceFor(200000, 'INV-TWICE-1');
  const stale = await post('payments/orders', 'bursar', { invoiceId });
  await ageOrder(stale.body.paymentId);
  const fresh = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(fresh.status, 201);
  assert.notEqual(fresh.body.paymentId, stale.body.paymentId);

  assert.equal((await webhook(captured(fresh.body.orderId, 200000))).body.status, 'applied');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 200000);

  const before = refundsSent().length;
  const late = await webhook(captured(stale.body.orderId, 200000, 'pay_secondtime'));
  assert.equal(late.status, 200);
  assert.equal(late.body.status, 'applied');

  assert.equal(refundsSent().length, before + 1);
  const sent = refundsSent().at(-1);
  assert.equal(sent.url, '/payments/pay_secondtime/refund');
  assert.equal(JSON.parse(sent.body).amount, 200000);
  assert.equal(JSON.parse(sent.body).reverse_all, 1);

  const { rows } = await owner.query('SELECT status, escrow_state FROM payment WHERE id = $1', [
    stale.body.paymentId,
  ]);
  assert.deepEqual({ ...rows[0] }, { status: 'refunded', escrow_state: 'refunded' });
  const invoice = await invoiceRow(invoiceId);
  assert.equal(Number(invoice.paid_paise), 200000, 'the bill was credited twice');
  assert.equal(invoice.status, 'paid');
  assert.equal((await auditFor(stale.body.paymentId, 'payment.overpaid_refunded')).length, 1);

  // The same capture again is not a second refund.
  await webhook(captured(stale.body.orderId, 200000, 'pay_secondtime'));
  assert.equal(refundsSent().length, before + 1);
});

test('an overpayment that cannot be returned is held for the office, never credited', async () => {
  const invoiceId = await invoiceFor(180000, 'INV-HELD-1');
  const stale = await post('payments/orders', 'bursar', { invoiceId });
  await ageOrder(stale.body.paymentId);
  const fresh = await post('payments/orders', 'bursar', { invoiceId });
  await webhook(captured(fresh.body.orderId, 180000));

  stub.refundFails = 'the aggregator is down';
  try {
    const late = await webhook(captured(stale.body.orderId, 180000, 'pay_heldback'));
    // Answered, so it is not retried for days; the reconcile pass meets it.
    assert.equal(late.status, 200);
    assert.equal(late.body.status, 'ignored');
  } finally {
    stub.refundFails = null;
  }

  assert.equal((await paymentRow(stale.body.paymentId)).status, 'pending');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 180000);
  const held = await auditFor(stale.body.paymentId, 'payment.overpaid_held');
  assert.equal(held.length, 1);
  assert.match(held[0].summary, /held for the office/);

  // The reconcile pass finds the capture again, and this time returns it.
  stub.orderPayments[stale.body.orderId] = [
    { id: 'pay_heldback', order_id: stale.body.orderId, amount: 180000, status: 'captured' },
  ];
  const { body } = await post('payments/reconcile', 'bursar', {});
  assert.ok(body.needsAttention.includes(stale.body.paymentId));
  assert.equal((await paymentRow(stale.body.paymentId)).status, 'refunded');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 180000);
});

test('a capture for a bill voided meanwhile is returned', async () => {
  const invoiceId = await invoiceFor(60000, 'INV-VOID-9');
  const opened = await post('payments/orders', 'bursar', { invoiceId });
  await owner.query(
    "UPDATE invoice SET status = 'void', void_reason = 'Raised in error' WHERE id = $1",
    [invoiceId],
  );

  await webhook(captured(opened.body.orderId, 60000));
  assert.equal((await paymentRow(opened.body.paymentId)).status, 'refunded');
  assert.equal(Number((await invoiceRow(invoiceId)).paid_paise), 0);
});
