import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * UPI AutoPay, end to end and without a network.
 *
 * Almost every test here is about something that must not happen. A
 * standing authorisation is the one part of this system that moves money
 * with nobody present, so the interesting assertions are the refusals:
 * a debit above the cap, a debit charged before the parent was told, a
 * debit taken after the family revoked, a collection run that repeats.
 *
 * Razorpay is a fake HTTP server on a loopback port, which is the whole
 * reason `razorpay.ts` uses `fetch` against a configurable base URL.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_mnd_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const token = {};
const id = {};

/** What the fake Razorpay was asked to do, and what it answered. */
const stub = {
  calls: [],
  recurringStatus: 'captured',
  recurringFails: null,
  // When set, a recurring charge is never answered (S2-PAY-07).
  recurringHangs: false,
  // What GET /orders/:id/payments answers, by order.
  orderPayments: {},
};
/** Charges the fake is holding open. */
const hung = new Set();

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const sent = body ? JSON.parse(body) : {};
      stub.calls.push({ method: request.method, url: request.url, sent });
      response.setHeader('content-type', 'application/json');

      if (request.method === 'POST' && request.url === '/customers') {
        response.end(JSON.stringify({ id: `cust_${randomUUID().slice(0, 12)}` }));
        return;
      }

      if (request.method === 'POST' && request.url === '/orders') {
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

      const forOrder = /^\/orders\/([^/]+)\/payments$/.exec(request.url ?? '');
      if (request.method === 'GET' && forOrder) {
        response.end(JSON.stringify({ items: stub.orderPayments[forOrder[1]] ?? [] }));
        return;
      }

      if (request.method === 'POST' && request.url === '/payments/create/recurring') {
        if (stub.recurringHangs) {
          hung.add(response);
          response.on('close', () => hung.delete(response));
          return;
        }
        if (stub.recurringFails) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { description: stub.recurringFails } }));
          return;
        }
        response.end(
          JSON.stringify({
            id: `pay_${randomUUID().slice(0, 12)}`,
            order_id: sent.order_id,
            amount: sent.amount,
            currency: 'INR',
            status: stub.recurringStatus,
            method: 'upi',
          }),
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
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  // Unset, so the notice is written to the log rather than to a phone.
  delete process.env.SMS_PROVIDER;

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.bursar = await signIn('bursar@autopay.example');
  token.clerk = await signIn('clerk@autopay.example');
  token.tutor = await signIn('tutor@autopay.example');
});

test.after(async () => {
  for (const response of hung) response.destroy();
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
    body: JSON.stringify({ tenantSlug: 'autopay-school', email, password: PASSWORD }),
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

/** A webhook exactly as Razorpay sends one: raw bytes, signed. */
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
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const captured = (orderId, amount, extra = {}) => ({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id: `pay_${randomUUID().slice(0, 12)}`,
        order_id: orderId,
        amount,
        status: 'captured',
        method: 'upi',
        ...extra,
      },
    },
  },
});

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('autopay-school', 'AutoPay School') RETURNING id",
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

  // Onboarded with the aggregator, so it can collect (S2-PAY-05).
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', 'acc_autopay', 'active', 'activated', 'acc_autopay', now())`,
    [id.tenant],
  );

  /*
   * A school that may actually send. Without an approved header and a
   * template with an operator id, `notifyDue` refuses - which is correct
   * and is tested on its own below, but it would make every other test
   * here fail for the wrong reason.
   */
  await owner.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header, approved) VALUES ($1, '1101', 'AISCHL', true)",
    [id.tenant],
  );
  await owner.query(
    `INSERT INTO sms_template (tenant_id, key, name, body, variables, dlt_template_id, category)
     VALUES ($1, 'autopay_notice', 'AutoPay notice',
             'Dear {#var#}, {#var#} will be debited on {#var#} by AutoPay. AISCHL',
             ARRAY['guardian','amount','dueDate'], '1107000000001', 'service_implicit')`,
    [id.tenant],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  // The bursar approves money. The clerk may raise and schedule, and may
  // not charge - which is the permission boundary this item draws.
  for (const [key, level] of [
    ['bursar', 'A'],
    ['clerk', 'W'],
  ]) {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.tenant, key, `${key}@autopay.example`],
    );
    await auth.setPassword(id.tenant, u.rows[0].id, PASSWORD);

    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'invoicing_payments', $3, NULL)`,
      [id.tenant, r.rows[0].id, level],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, u.rows[0].id, r.rows[0].id],
    );
  }

  await buildSections(auth);
  await buildRival();
}

/**
 * Two sections and a class teacher of one of them, for reach (S2-API-14).
 *
 * The tutor holds payments W - everything the clerk holds - but through a
 * grant narrowed to their own sections, so the only thing that can stop
 * them reaching section B's family is reach. Aarav, above, is in no section
 * at all: the school-wide roles reach him and no section grant does.
 */
async function buildSections(auth) {
  const u = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'tutor', 'tutor@autopay.example', 'active') RETURNING id`,
    [id.tenant],
  );
  const tutor = u.rows[0].id;
  await auth.setPassword(id.tenant, tutor, PASSWORD);

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [id.tenant, id.branch],
  );
  const section = {};
  for (const [letter, teacher] of [
    ['A', tutor],
    ['B', null],
  ]) {
    const sec = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, c.rows[0].id, letter, teacher],
    );
    section[letter] = sec.rows[0].id;
  }
  const pupil = async (admissionNo, name, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
      [id.tenant, id.branch, admissionNo, name, sectionId],
    );
    return rows[0].id;
  };
  id.asha = await pupil('ADM-81', 'Asha Menon', section.A);
  id.diya = await pupil('ADM-82', 'Diya Nair', section.B);

  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'tutor', 'tutor') RETURNING id",
    [id.tenant],
  );
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
     VALUES ($1, $2, 'invoicing_payments', 'W', NULL)`,
    [id.tenant, r.rows[0].id],
  );
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     VALUES ($1, $2, $3, $4, '{"own_sections": true}')`,
    [id.tenant, tutor, r.rows[0].id, id.branch],
  );
}

/** A second school with one mandate of its own, for the cross-school answers. */
async function buildRival() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('autopay-rival', 'Rival School') RETURNING id",
  );
  const tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'RIV-1', 'Rival Child', 'enrolled') RETURNING id`,
    [tenant, b.rows[0].id],
  );
  id.rivalStudent = s.rows[0].id;
  const m = await owner.query(
    `INSERT INTO payment_mandate
       (tenant_id, branch_id, student_id, payer_label, payer_phone, provider,
        max_amount_paise, frequency, starts_on, status)
     VALUES ($1, $2, $3, 'Rival Parent', '+919000000001', 'razorpay', 100000, 'monthly',
             current_date, 'pending')
     RETURNING id`,
    [tenant, b.rows[0].id, id.rivalStudent],
  );
  id.rivalMandate = m.rows[0].id;
  const d = await owner.query(
    `INSERT INTO mandate_debit (tenant_id, mandate_id, amount_paise, due_on, status, idempotency_key)
     VALUES ($1, $2, 50000, current_date + 5, 'scheduled', 'rival-debit') RETURNING id`,
    [tenant, id.rivalMandate],
  );
  id.rivalDebit = d.rows[0].id;
}

let instalment = 0;
async function invoiceFor(amountPaise, number) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, id.branch, id.student, number, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [id.tenant, rows[0].id, id.feeHead, amountPaise],
  );
  return rows[0].id;
}

const mandateRow = async (mandateId) => {
  const { rows } = await owner.query(
    `SELECT status, provider_token_ref, provider_customer_ref, ended_reason
       FROM payment_mandate WHERE id = $1`,
    [mandateId],
  );
  return rows[0];
};

const debitRow = async (debitId) => {
  const { rows } = await owner.query(
    'SELECT status, notified_at, payment_id, failure FROM mandate_debit WHERE id = $1',
    [debitId],
  );
  return rows[0];
};

/** Pretends the notice went out this long ago. */
const backdateNotice = (debitId, hours) =>
  owner.query(
    `UPDATE mandate_debit SET notified_at = now() - ($2 || ' hours')::interval WHERE id = $1`,
    [debitId, String(hours)],
  );

const register = (over = {}) =>
  post('mandates', 'bursar', {
    studentId: id.student,
    payerName: 'Meera Sharma',
    payerPhone: '+919876543210',
    maxAmountPaise: 5000000,
    ...over,
  });

/** Registers and confirms one, which is the state most tests start from. */
async function usableMandate() {
  const { body } = await register();
  await webhook(captured(body.orderId, 100, { token_id: `tok_${randomUUID().slice(0, 12)}` }));
  return body.mandateId;
}

let key = 0;
const schedule = (mandateId, over = {}) => {
  key += 1;
  return post('mandates/debits', 'clerk', {
    mandateId,
    amountPaise: 250000,
    dueOn: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10),
    idempotencyKey: `autopay-test-${key}`,
    ...over,
  });
};

// ---------------------------------------------------------- registration

test('registering asks for an authorisation and charges nothing but a rupee', async () => {
  const { status, body } = await register();
  assert.equal(status, 201);
  assert.match(body.orderId, /^order_/);
  assert.match(body.customerId, /^cust_/);
  // Not the fee. A bank wants a real transaction to prove the account
  // works, and that is all this is.
  assert.equal(body.amountPaise, 100);
  assert.equal(body.keyId, 'rzp_test_key');

  const order = stub.calls.findLast((c) => c.url === '/orders');
  assert.equal(order.sent.amount, 100);
  // The cap and the window travel with the order: they are what the
  // payer's bank shows the parent and then enforces.
  assert.equal(order.sent.token.max_amount, 5000000);
  assert.equal(order.sent.token.frequency, 'monthly');
  assert.ok(order.sent.token.expire_at > order.sent.token.start_at);
  // Even the rupee is the school's: one transfer of the whole of it.
  assert.deepEqual(
    order.sent.transfers.map((t) => [t.account, t.amount, t.on_hold]),
    [['acc_autopay', 100, false]],
  );

  id.pending = body.mandateId;
  id.pendingOrder = body.orderId;
});

test('a mandate is pending, and unusable, until the token arrives', async () => {
  /*
   * The half-finished registration. A collection run that picked this
   * up would notify a parent and then fail at the bank, which is the
   * worst of both.
   */
  const row = await mandateRow(id.pending);
  assert.equal(row.status, 'pending');
  assert.equal(row.provider_token_ref, null);

  const { body } = await get('mandates', 'bursar');
  const mine = body.find((m) => m.id === id.pending);
  assert.equal(mine.usable, false);
});

test('the registration rupee is recorded as a payment against the mandate', async () => {
  // Which is also the handle the webhook needs: an event arrives with no
  // tenant, and resolving the order to a payment is what finds the school.
  const { rows } = await owner.query(
    'SELECT invoice_id, mandate_id, amount_paise, status FROM payment WHERE provider_ref = $1',
    [id.pendingOrder],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].invoice_id, null);
  assert.equal(rows[0].mandate_id, id.pending);
  assert.equal(Number(rows[0].amount_paise), 100);
  assert.equal(rows[0].status, 'pending');
});

test('a signed webhook carrying a token is what activates a mandate', async () => {
  const tokenId = `tok_${randomUUID().slice(0, 12)}`;
  const { status, body } = await webhook(captured(id.pendingOrder, 100, { token_id: tokenId }));
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');

  const row = await mandateRow(id.pending);
  assert.equal(row.status, 'active');
  assert.equal(row.provider_token_ref, tokenId);

  // The rupee and the authorisation are one transaction, so the payment
  // it arrived on is settled too.
  const payment = await owner.query('SELECT status FROM payment WHERE provider_ref = $1', [
    id.pendingOrder,
  ]);
  assert.equal(payment.rows[0].status, 'succeeded');
});

test('a webhook replayed does not re-activate anything', async () => {
  // Razorpay retries until it gets a 2xx. The second one must be a
  // no-op, not a second authorisation.
  const { body } = await webhook(captured(id.pendingOrder, 100, { token_id: 'tok_second' }));
  assert.equal(body.status, 'ignored');
  const row = await mandateRow(id.pending);
  assert.notEqual(row.provider_token_ref, 'tok_second');
});

// -------------------------------------------------------------- the cap

test('a debit above the cap is refused here rather than at the bank', async () => {
  /*
   * NPCI has the payer's bank enforce this, so it would be refused
   * downstream anyway - but by then the notice has gone to the parent
   * for money that was never going to be taken.
   */
  const mandate = await usableMandate();
  const { status, body } = await schedule(mandate, { amountPaise: 9000000 });
  assert.equal(status, 422);
  assert.match(body.message, /authorised/);
});

test('nothing can be scheduled against a mandate that is not active', async () => {
  const { status } = await schedule(id.pending2 ?? (await registerPending()));
  assert.equal(status, 422);
});

async function registerPending() {
  const { body } = await register();
  id.pending2 = body.mandateId;
  return body.mandateId;
}

test('a debit past the mandate’s end date is refused', async () => {
  const { body } = await register({ endsOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) });
  await webhook(captured(body.orderId, 100, { token_id: `tok_${randomUUID().slice(0, 12)}` }));

  const { status } = await schedule(body.mandateId, {
    dueOn: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
  });
  assert.equal(status, 422);
});

test('a collection run that repeats schedules one debit, not two', async () => {
  const mandate = await usableMandate();
  const payload = {
    mandateId: mandate,
    amountPaise: 250000,
    dueOn: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10),
    idempotencyKey: 'autopay:2026-04:aarav',
  };
  const first = await post('mandates/debits', 'clerk', payload);
  const again = await post('mandates/debits', 'clerk', payload);

  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal(again.body.id, first.body.id);

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM mandate_debit WHERE mandate_id = $1',
    [mandate],
  );
  assert.equal(rows[0].n, 1);
});

// ------------------------------------------------- the notice, then the money

test('scheduling collects nothing', async () => {
  const mandate = await usableMandate();
  const { body } = await schedule(mandate);
  assert.equal(body.status, 'scheduled');
  assert.equal(body.notifiedAt, null);
  assert.equal(body.paymentId, null);
  id.scheduled = body.id;
  id.scheduledMandate = mandate;
});

test('an un-notified debit is not charged, however long it has been waiting', async () => {
  /*
   * The rule this whole design exists for. The charge pass reads
   * 'notified' and nothing else, so a debit nobody was told about
   * cannot be taken by any amount of waiting.
   */
  const { status, body } = await post('mandates/debits/charge?noticeHours=24', 'bursar');
  assert.equal(status, 201);
  assert.equal(body.charged, 0);

  const row = await debitRow(id.scheduled);
  assert.equal(row.status, 'scheduled');
  assert.equal(row.payment_id, null);
});

test('the notice goes out, and only then does the debit advance', async () => {
  const dueBy = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const { status, body } = await post(`mandates/debits/notify?dueBy=${dueBy}`, 'clerk');
  assert.equal(status, 201);
  assert.ok(body.notified >= 1);

  const row = await debitRow(id.scheduled);
  assert.equal(row.status, 'notified');
  assert.ok(row.notified_at);

  // The message says the amount and the date, because that is what a
  // pre-debit notice is for.
  const message = await owner.query(
    "SELECT body, to_phone, status FROM sms_message WHERE idempotency_key = $1",
    [`autopay-notice:${id.scheduled}`],
  );
  assert.equal(message.rows.length, 1);
  assert.equal(message.rows[0].to_phone, '+919876543210');
  assert.match(message.rows[0].body, /2,500/);
});

test('notified is not enough: the notice has to have been out long enough', async () => {
  const { body } = await post('mandates/debits/charge', 'bursar');
  assert.equal(body.charged, 0);
  assert.ok(body.waiting >= 1);
  assert.equal((await debitRow(id.scheduled)).status, 'notified');
});

test('a charge pass cannot ask for less than the notice period', async () => {
  // The floor is the point. A deployment may be stricter and never
  // quicker, so this is refused rather than clamped at the edge.
  const { status } = await post('mandates/debits/charge?noticeHours=0', 'bursar');
  assert.equal(status, 400);
});

test('once the notice has been out a day, the money moves', async () => {
  await backdateNotice(id.scheduled, 25);
  const { status, body } = await post('mandates/debits/charge', 'bursar');
  assert.equal(status, 201);
  assert.equal(body.charged, 1);

  const row = await debitRow(id.scheduled);
  assert.equal(row.status, 'charged');
  assert.ok(row.payment_id);

  const payment = await owner.query(
    'SELECT amount_paise, status, mandate_id, invoice_id FROM payment WHERE id = $1',
    [row.payment_id],
  );
  assert.equal(Number(payment.rows[0].amount_paise), 250000);
  assert.equal(payment.rows[0].mandate_id, id.scheduledMandate);
  // Scheduled without one, and S2-DAT-09 is what allows that to be
  // recorded rather than refused.
  assert.equal(payment.rows[0].invoice_id, null);

  const charge = stub.calls.findLast((c) => c.url === '/payments/create/recurring');
  // The field that makes it a debit under a mandate rather than a fresh
  // payment the bank expects a customer to be present for.
  assert.equal(charge.sent.recurring, '1');

  // The order the debit was charged against pays the school, in full.
  const order = stub.calls.findLast((c) => c.url === '/orders');
  assert.equal(order.sent.amount, 250000);
  assert.deepEqual(
    order.sent.transfers.map((t) => [t.account, t.amount, t.on_hold]),
    [['acc_autopay', 250000, false]],
  );
  const recorded = await owner.query('SELECT transfer_account_ref FROM payment WHERE id = $1', [
    row.payment_id,
  ]);
  assert.equal(recorded.rows[0].transfer_account_ref, 'acc_autopay');
});

test('a debit already charged is not charged again', async () => {
  const { body } = await post('mandates/debits/charge', 'bursar');
  assert.equal(body.charged, 0);
});

test('a debit against an invoice credits that invoice', async () => {
  const mandate = await usableMandate();
  const invoice = await invoiceFor(250000, 'INV-AUTO-1');
  const { body } = await schedule(mandate, { invoiceId: invoice });

  await post(`mandates/debits/notify?dueBy=${body.dueOn}`, 'clerk');
  await backdateNotice(body.id, 30);
  await post('mandates/debits/charge', 'bursar');

  const { rows } = await owner.query('SELECT paid_paise, status FROM invoice WHERE id = $1', [
    invoice,
  ]);
  // Nothing in the service credits it: the trigger recomputes totals
  // from payments that succeeded, so this is the proof that the AutoPay
  // path lands in the same place as a parent paying by hand.
  assert.equal(Number(rows[0].paid_paise), 250000);
  assert.equal(rows[0].status, 'paid');
});

test('a debit names only a bill of the mandate’s own child (S2-PAY-11)', async () => {
  /*
   * A mandate is one family's authorisation for one child. A debit under
   * it against another child's bill would take this family's money to pay
   * somebody else's.
   */
  const mandate = await usableMandate();
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'INV-DIYA-1', '2026-27', $4, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, id.branch, id.diya, instalment],
  );
  const before = await auditCount('mandate.debit_scheduled');

  const refused = await schedule(mandate, { invoiceId: rows[0].id });
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /not one of this child’s/);
  assert.equal(await auditCount('mandate.debit_scheduled'), before);
  assert.equal((await debitsUnder(mandate)), 0);

  // A bill that names nobody here is the guard's refusal, before the service.
  const nobody = await schedule(mandate, { invoiceId: randomUUID() });
  assert.equal(nobody.status, 403);
  assert.equal(nobody.body.message, 'Not permitted for this student.');

  // The child's own bill, as before.
  const own = await schedule(mandate, { invoiceId: await invoiceFor(1000, 'INV-AUTO-OWN') });
  assert.equal(own.status, 201);
});

test('a debit against a bill paid meanwhile is not taken (S2-PAY-11)', async () => {
  const mandate = await usableMandate();
  const invoice = await invoiceFor(250000, 'INV-AUTO-PAID');
  const { body: debit } = await schedule(mandate, { invoiceId: invoice });
  await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  await backdateNotice(debit.id, 30);

  // Paid at the counter between the notice and the charge.
  await owner.query(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status,
                          paid_at, idempotency_key, receipt_no)
     VALUES ($1, $2, $3, 250000, 'cash', 'succeeded', now(), 'counter-paid', 'R-COUNTER-1')`,
    [id.tenant, id.branch, invoice],
  );

  const charges = stub.calls.filter((c) => c.url === '/payments/create/recurring').length;
  const { body } = await post('mandates/debits/charge', 'bursar');
  assert.ok(body.needsAttention.includes(debit.id));
  const row = await debitRow(debit.id);
  assert.equal(row.status, 'failed');
  assert.equal(row.payment_id, null);
  assert.match(row.failure, /left to pay/);
  assert.equal(
    stub.calls.filter((c) => c.url === '/payments/create/recurring').length,
    charges,
    'the family was charged for a bill already paid',
  );
  const { rows } = await owner.query('SELECT paid_paise FROM invoice WHERE id = $1', [invoice]);
  assert.equal(Number(rows[0].paid_paise), 250000);
});

// ------------------------------------------------------------- revoking

test('revoking a mandate cancels what was queued under it', async () => {
  /*
   * A revoked authorisation with debits still queued is the arrangement
   * that takes money a family has withdrawn permission for.
   */
  const mandate = await usableMandate();
  const { body: debit } = await schedule(mandate);

  const { status, body } = await post(`mandates/${mandate}/revoke`, 'clerk', {
    reason: 'The family has left the school.',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'revoked');
  assert.equal(body.usable, false);

  assert.equal((await debitRow(debit.id)).status, 'cancelled');
});

test('a mandate revoked between the notice and the charge takes nothing', async () => {
  // The window a family uses when they change their mind, and the one
  // place a race here would cost somebody real money.
  const mandate = await usableMandate();
  const { body: debit } = await schedule(mandate);
  await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  await backdateNotice(debit.id, 48);

  // Straight to the table, so the debit stays 'notified' rather than
  // being cancelled with the rest - which is exactly the race.
  await owner.query(
    `UPDATE payment_mandate SET status = 'revoked', ended_reason = 'Changed their mind.'
      WHERE id = $1`,
    [mandate],
  );

  const { body } = await post('mandates/debits/charge', 'bursar');
  assert.ok(body.failed >= 1);

  const row = await debitRow(debit.id);
  assert.equal(row.status, 'failed');
  assert.equal(row.payment_id, null);
  assert.match(row.failure, /no longer active/);
});

test('revoking twice is refused rather than silently repeated', async () => {
  const mandate = await usableMandate();
  await post(`mandates/${mandate}/revoke`, 'clerk', { reason: 'Left.' });
  const { status } = await post(`mandates/${mandate}/revoke`, 'clerk', { reason: 'Left again.' });
  assert.equal(status, 409);
});

// --------------------------------------------------------- when it fails

test('a refused charge fails the debit and says why, rather than retrying blindly', async () => {
  const mandate = await usableMandate();
  const { body: debit } = await schedule(mandate);
  await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  await backdateNotice(debit.id, 26);

  stub.recurringFails = 'insufficient funds';
  try {
    const { body } = await post('mandates/debits/charge', 'bursar');
    assert.ok(body.failed >= 1);
    assert.ok(body.needsAttention.includes(debit.id));
  } finally {
    stub.recurringFails = null;
  }

  const row = await debitRow(debit.id);
  assert.equal(row.status, 'failed');
  assert.match(row.failure, /insufficient funds/);
  assert.equal(row.payment_id, null);
});

test('a debit’s payment is written before the money is asked for (S2-PAY-07)', async () => {
  /*
   * It used to be written after the charge, so a failure between the bank
   * taking the money and the row being written left a real charge with no
   * record here. A charge the aggregator never answers is the sharpest form
   * of that: the money may well have moved.
   */
  const mandate = await usableMandate();
  const { body: debit } = await schedule(mandate);
  await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  await backdateNotice(debit.id, 26);

  const deadline = process.env.RAZORPAY_TIMEOUT_MS;
  process.env.RAZORPAY_TIMEOUT_MS = '400';
  stub.recurringHangs = true;
  let run;
  try {
    run = await post('mandates/debits/charge', 'bursar');
  } finally {
    stub.recurringHangs = false;
    if (deadline === undefined) delete process.env.RAZORPAY_TIMEOUT_MS;
    else process.env.RAZORPAY_TIMEOUT_MS = deadline;
  }
  assert.equal(run.status, 201, JSON.stringify(run.body));

  // Not failed, and not to be tried again: it may have been taken.
  const row = await debitRow(debit.id);
  assert.equal(row.status, 'charged');
  assert.ok(row.payment_id);
  const { rows } = await owner.query(
    'SELECT status, provider_ref, idempotency_key FROM payment WHERE id = $1',
    [row.payment_id],
  );
  assert.equal(rows[0].status, 'pending');
  assert.match(rows[0].provider_ref, /^order_/);
  assert.equal(rows[0].idempotency_key, `autopay:${debit.id}`);

  const charges = () => stub.calls.filter((c) => c.url === '/payments/create/recurring').length;
  const before = charges();
  await post('mandates/debits/charge', 'bursar');
  assert.equal(charges(), before, 'a debit whose charge went unanswered was charged again');

  // The aggregator's notice finds the row by its order, and says it moved.
  const heard = await webhook(captured(rows[0].provider_ref, 250000));
  assert.equal(heard.body.status, 'applied');
  const after = await owner.query('SELECT status FROM payment WHERE id = $1', [row.payment_id]);
  assert.equal(after.rows[0].status, 'succeeded');
});

test('a run interrupted after its order asks the aggregator before charging again', async () => {
  const resumable = async () => {
    const mandate = await usableMandate();
    const { body: debit } = await schedule(mandate);
    await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
    await backdateNotice(debit.id, 26);
    const order = `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
    // What an earlier run left: the row and its order, the debit still notified.
    const { rows } = await owner.query(
      `INSERT INTO payment (tenant_id, branch_id, amount_paise, method, status, escrow_state,
                            provider, provider_ref, idempotency_key, mandate_id, transfer_account_ref)
       VALUES ($1, $2, 250000, 'upi', 'pending', 'held', 'razorpay', $3, $4, $5, 'acc_autopay')
       RETURNING id`,
      [id.tenant, id.branch, order, `autopay:${debit.id}`, mandate],
    );
    return { debit, order, paymentId: rows[0].id };
  };
  const charges = () => stub.calls.filter((c) => c.url === '/payments/create/recurring');
  const orders = () => stub.calls.filter((c) => c.url === '/orders').length;

  // It got as far as charging: the aggregator has an attempt on the order.
  const charged = await resumable();
  stub.orderPayments[charged.order] = [
    { id: 'pay_earlier', order_id: charged.order, amount: 250000, status: 'created' },
  ];
  const before = charges().length;
  await post('mandates/debits/charge', 'bursar');
  assert.equal(charges().length, before, 'charged a second time');
  const linked = await debitRow(charged.debit.id);
  assert.equal(linked.status, 'charged');
  assert.equal(linked.payment_id, charged.paymentId);

  // It stopped before charging: charged now, once, against the same order.
  const notYet = await resumable();
  const ordersBefore = orders();
  await post('mandates/debits/charge', 'bursar');
  const made = charges().filter((c) => c.sent.order_id === notYet.order);
  assert.equal(made.length, 1);
  assert.equal(orders(), ordersBefore, 'a second order was opened for the same debit');
  assert.equal((await debitRow(notYet.debit.id)).payment_id, notYet.paymentId);
});

test('a school whose linked account is suspended takes no debit and registers no mandate', async () => {
  /*
   * The debit was notified while the school could collect; by the charge
   * the account has been suspended. Nothing may be taken - an order with
   * nowhere to settle would pay the platform - so the debit fails with the
   * reason, and the aggregator is never asked.
   */
  const mandate = await usableMandate();
  const { body: debit } = await schedule(mandate);
  await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  await backdateNotice(debit.id, 26);

  const calls = stub.calls.length;
  await owner.query("UPDATE payout_account SET status = 'suspended' WHERE tenant_id = $1", [
    id.tenant,
  ]);
  try {
    const { body } = await post('mandates/debits/charge', 'bursar');
    assert.ok(body.needsAttention.includes(debit.id));
    const row = await debitRow(debit.id);
    assert.equal(row.status, 'failed');
    assert.match(row.failure, /linked account is suspended/);
    assert.equal(row.payment_id, null);

    const mandatesBefore = (await owner.query('SELECT count(*)::int AS n FROM payment_mandate'))
      .rows[0].n;
    const refused = await register();
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.equal(
      (await owner.query('SELECT count(*)::int AS n FROM payment_mandate')).rows[0].n,
      mandatesBefore,
      'a mandate was left behind by a refused registration',
    );

    assert.equal(
      stub.calls.slice(calls).filter((c) => c.url === '/orders' || c.url === '/customers').length,
      0,
      'the aggregator was asked to open something for a school that cannot collect',
    );
  } finally {
    await owner.query("UPDATE payout_account SET status = 'active' WHERE tenant_id = $1", [
      id.tenant,
    ]);
  }
});

test('a debit to a mandate with no phone is reported rather than charged', async () => {
  const mandate = await usableMandate();
  await owner.query('UPDATE payment_mandate SET payer_phone = NULL WHERE id = $1', [mandate]);
  const { body: debit } = await schedule(mandate);

  const { body } = await post(`mandates/debits/notify?dueBy=${debit.dueOn}`, 'clerk');
  assert.ok(body.failed >= 1);
  assert.ok(body.needsAttention.includes(debit.id));
  // Still scheduled, so the charge pass will not pick it up. A parent
  // not told is a debit not taken, which is the safe direction.
  assert.equal((await debitRow(debit.id)).status, 'scheduled');
});

// ----------------------------------------------------------- permission

test('taking money needs approval, not write', async () => {
  /*
   * Charging is the most consequential thing this API does: money leaves
   * a family's account with nobody present. It sits with whoever holds
   * approval on money rather than with everyone who can raise a bill.
   */
  const { status } = await post('mandates/debits/charge', 'clerk');
  assert.equal(status, 403);
});

test('reading and scheduling do not', async () => {
  assert.equal((await get('mandates', 'clerk')).status, 200);
  assert.equal((await get('mandates/debits', 'clerk')).status, 200);
});

test('no token, nothing', async () => {
  assert.equal((await get('mandates', undefined)).status, 401);
  assert.equal((await post('mandates/debits/charge', undefined)).status, 401);
});

// ------------------------------------------------------------------ reach

/*
 * S2-API-14. A mandate is a family's bank authorisation for one child, so it
 * is reached as the child is. Out of reach is the guard's 403, word for word
 * the same for a child in another section, a child at another school and an
 * id that names nobody.
 */

const refusal = (response) => ({ status: response.status, body: response.body });
const mandatesOf = async (studentId) =>
  (
    await owner.query('SELECT count(*)::int AS n FROM payment_mandate WHERE student_id = $1', [
      studentId,
    ])
  ).rows[0].n;
const auditCount = async (action) =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE action = $1', [action]))
    .rows[0].n;

test('a class teacher cannot register a mandate for a child outside their sections', async () => {
  const startedBefore = await auditCount('mandate.registration_started');
  const diyaBefore = await mandatesOf(id.diya);
  const callsBefore = stub.calls.length;

  const asked = (studentId) =>
    post('mandates', 'tutor', {
      studentId,
      payerName: 'Somebody Else',
      payerPhone: '+919876543299',
      maxAmountPaise: 5000000,
    });

  const elsewhere = refusal(await asked(id.diya));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await asked(id.rivalStudent)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);
  // Unplaced Aarav is in nobody's section, including theirs.
  assert.deepEqual(refusal(await asked(id.student)), elsewhere);

  // Nothing written, nothing audited, and the gateway was never asked to
  // charge anybody the registration rupee.
  assert.equal(await mandatesOf(id.diya), diyaBefore);
  assert.equal(await auditCount('mandate.registration_started'), startedBefore);
  assert.equal(stub.calls.length, callsBefore);
});

test('the same class teacher registers one for their own section', async () => {
  const { status, body } = await post('mandates', 'tutor', {
    studentId: id.asha,
    payerName: 'Lakshmi Menon',
    payerPhone: '+919876543211',
    maxAmountPaise: 5000000,
  });
  assert.equal(status, 201, JSON.stringify(body));
  id.ashaMandate = body.mandateId;
});

test('a class teacher lists only their own sections’ mandates', async () => {
  const diya = await post('mandates', 'bursar', {
    studentId: id.diya,
    payerName: 'Priya Nair',
    payerPhone: '+919876543212',
    maxAmountPaise: 5000000,
  });
  assert.equal(diya.status, 201);
  id.diyaMandate = diya.body.mandateId;

  const { status, body } = await get('mandates', 'tutor');
  assert.equal(status, 200);
  assert.deepEqual([...new Set(body.map((m) => m.studentId))], [id.asha]);
  assert.ok(body.some((m) => m.id === id.ashaMandate));
  assert.ok(!body.some((m) => m.id === id.diyaMandate), 'another section’s mandate was listed');

  // Naming a child is checked, not filtered to nothing.
  const elsewhere = refusal(await get(`mandates?studentId=${id.diya}`, 'tutor'));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await get(`mandates?studentId=${id.rivalStudent}`, 'tutor')), elsewhere);
  assert.deepEqual(refusal(await get(`mandates?studentId=${randomUUID()}`, 'tutor')), elsewhere);

  const own = await get(`mandates?studentId=${id.asha}`, 'tutor');
  assert.equal(own.status, 200);
  assert.deepEqual(
    own.body.map((m) => m.id),
    [id.ashaMandate],
  );
});

test('a school-wide role lists every family’s mandate, and no other school’s', async () => {
  const { status, body } = await get('mandates', 'clerk');
  assert.equal(status, 200);
  const listed = new Set(body.map((m) => m.id));
  assert.ok(listed.has(id.ashaMandate));
  assert.ok(listed.has(id.diyaMandate));
  assert.ok(body.some((m) => m.studentId === id.student), 'unplaced Aarav’s mandates are missing');
  assert.ok(!listed.has(id.rivalMandate));

  assert.equal((await get(`mandates?studentId=${id.diya}`, 'clerk')).status, 200);
  // Another school's child is out of reach for the school-wide role too.
  assert.equal((await get(`mandates?studentId=${id.rivalStudent}`, 'clerk')).status, 403);
});

test('a student id that is not a uuid is a 400, not a 500', async () => {
  assert.equal((await get('mandates?studentId=not-a-uuid', 'tutor')).status, 400);
});

/*
 * S2-API-18. Revoking a mandate, scheduling a debit under one, and listing or
 * reading debits name a mandate or a debit rather than a child. The guard
 * walks each back to the mandate's student and answers as it does for the
 * child: one 403 for another section, another school and an id that names
 * nothing, before anything is written.
 */

/** An active mandate straight into the table, so these tests need no webhook. */
async function activeMandateFor(studentId) {
  const { rows } = await owner.query(
    `INSERT INTO payment_mandate
       (tenant_id, branch_id, student_id, payer_label, payer_phone, provider,
        provider_token_ref, max_amount_paise, frequency, starts_on, status)
     VALUES ($1, $2, $3, 'A Parent', '+919000000002', 'razorpay', $4, 5000000, 'monthly',
             current_date, 'active')
     RETURNING id`,
    [id.tenant, id.branch, studentId, `tok_${randomUUID().slice(0, 12)}`],
  );
  return rows[0].id;
}

async function debitUnder(mandateId) {
  const { rows } = await owner.query(
    `INSERT INTO mandate_debit (tenant_id, mandate_id, amount_paise, due_on, status, idempotency_key)
     VALUES ($1, $2, 250000, current_date + 30, 'scheduled', $3) RETURNING id`,
    [id.tenant, mandateId, `reach-${randomUUID()}`],
  );
  return rows[0].id;
}

const debitsUnder = async (mandateId) =>
  (
    await owner.query('SELECT count(*)::int AS n FROM mandate_debit WHERE mandate_id = $1', [
      mandateId,
    ])
  ).rows[0].n;

test('reach fixture: an active mandate and a debit for each family', async () => {
  id.ashaActive = await activeMandateFor(id.asha);
  id.diyaActive = await activeMandateFor(id.diya);
  id.aaravActive = await activeMandateFor(id.student);
  id.ashaDebit = await debitUnder(id.ashaActive);
  id.diyaDebit = await debitUnder(id.diyaActive);
  id.aaravDebit = await debitUnder(id.aaravActive);
});

test('a class teacher cannot revoke a mandate outside their sections', async () => {
  const revokedBefore = await auditCount('mandate.revoked');
  const asked = (mandateId) =>
    post(`mandates/${mandateId}/revoke`, 'tutor', { reason: 'Not theirs to end.' });

  const elsewhere = refusal(await asked(id.diyaActive));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await asked(id.rivalMandate)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);
  assert.deepEqual(refusal(await asked(id.aaravActive)), elsewhere);

  // Nothing revoked, nothing queued cancelled, nothing audited.
  assert.equal((await mandateRow(id.diyaActive)).status, 'active');
  assert.equal((await mandateRow(id.aaravActive)).status, 'active');
  assert.equal((await mandateRow(id.rivalMandate)).status, 'pending');
  assert.equal((await debitRow(id.diyaDebit)).status, 'scheduled');
  assert.equal((await debitRow(id.rivalDebit)).status, 'scheduled');
  assert.equal(await auditCount('mandate.revoked'), revokedBefore);
});

test('a class teacher cannot schedule a debit outside their sections', async () => {
  const scheduledBefore = await auditCount('mandate.debit_scheduled');
  const diyaBefore = await debitsUnder(id.diyaActive);
  const rivalBefore = await debitsUnder(id.rivalMandate);
  const asked = (mandateId) =>
    post('mandates/debits', 'tutor', {
      mandateId,
      amountPaise: 100000,
      dueOn: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
      idempotencyKey: `tutor-${randomUUID()}`,
    });

  const elsewhere = refusal(await asked(id.diyaActive));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await asked(id.rivalMandate)), elsewhere);
  assert.deepEqual(refusal(await asked(randomUUID())), elsewhere);

  assert.equal(await debitsUnder(id.diyaActive), diyaBefore);
  assert.equal(await debitsUnder(id.rivalMandate), rivalBefore);
  assert.equal(await auditCount('mandate.debit_scheduled'), scheduledBefore);
});

test('the same class teacher schedules under, and revokes, their own section’s mandate', async () => {
  const scheduled = await post('mandates/debits', 'tutor', {
    mandateId: id.ashaActive,
    amountPaise: 100000,
    dueOn: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
    idempotencyKey: `tutor-own-${randomUUID()}`,
  });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.body));
  id.ashaScheduled = scheduled.body.id;

  const own = await activeMandateFor(id.asha);
  const revoked = await post(`mandates/${own}/revoke`, 'tutor', { reason: 'Family asked.' });
  assert.equal(revoked.status, 201, JSON.stringify(revoked.body));
  assert.equal(revoked.body.status, 'revoked');
});

test('a class teacher lists only their own sections’ debits', async () => {
  const { status, body } = await get('mandates/debits', 'tutor');
  assert.equal(status, 200);
  const listed = new Set(body.map((d) => d.id));
  assert.ok(listed.has(id.ashaDebit));
  assert.ok(listed.has(id.ashaScheduled));
  assert.ok(!listed.has(id.diyaDebit), 'another section’s debit was listed');
  assert.ok(!listed.has(id.aaravDebit), 'an unplaced child’s debit was listed');
  assert.ok(!listed.has(id.rivalDebit));
  // Every debit listed is under a mandate of Asha's.
  const { rows } = await owner.query(
    'SELECT id FROM payment_mandate WHERE student_id = $1',
    [id.asha],
  );
  const ashas = new Set(rows.map((r) => r.id));
  assert.ok(body.every((d) => ashas.has(d.mandateId)));

  // Naming a mandate is checked, not filtered to nothing.
  const elsewhere = refusal(await get(`mandates/debits?mandateId=${id.diyaActive}`, 'tutor'));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(
    refusal(await get(`mandates/debits?mandateId=${id.rivalMandate}`, 'tutor')),
    elsewhere,
  );
  assert.deepEqual(refusal(await get(`mandates/debits?mandateId=${randomUUID()}`, 'tutor')), elsewhere);

  const named = await get(`mandates/debits?mandateId=${id.ashaActive}`, 'tutor');
  assert.equal(named.status, 200);
  assert.deepEqual(
    named.body.map((d) => d.id).sort(),
    [id.ashaDebit, id.ashaScheduled].sort(),
  );
});

test('a class teacher cannot read a debit outside their sections', async () => {
  const elsewhere = refusal(await get(`mandates/debits/${id.diyaDebit}`, 'tutor'));
  assert.equal(elsewhere.status, 403);
  assert.equal(elsewhere.body.message, 'Not permitted for this student.');
  assert.deepEqual(refusal(await get(`mandates/debits/${id.rivalDebit}`, 'tutor')), elsewhere);
  assert.deepEqual(refusal(await get(`mandates/debits/${randomUUID()}`, 'tutor')), elsewhere);
  assert.deepEqual(refusal(await get(`mandates/debits/${id.aaravDebit}`, 'tutor')), elsewhere);

  const own = await get(`mandates/debits/${id.ashaDebit}`, 'tutor');
  assert.equal(own.status, 200);
  assert.equal(own.body.id, id.ashaDebit);
});

test('a school-wide role reaches every family’s debits, and no other school’s', async () => {
  const { status, body } = await get('mandates/debits', 'clerk');
  assert.equal(status, 200);
  const listed = new Set(body.map((d) => d.id));
  for (const debit of [id.ashaDebit, id.diyaDebit, id.aaravDebit]) assert.ok(listed.has(debit));
  assert.ok(!listed.has(id.rivalDebit));

  assert.equal((await get(`mandates/debits/${id.diyaDebit}`, 'clerk')).status, 200);
  assert.equal((await get(`mandates/debits?mandateId=${id.diyaActive}`, 'clerk')).status, 200);
  // Another school's rows are out of reach for the school-wide role too.
  assert.equal((await get(`mandates/debits/${id.rivalDebit}`, 'clerk')).status, 403);
  assert.equal((await get(`mandates/debits?mandateId=${id.rivalMandate}`, 'clerk')).status, 403);
  assert.equal(
    (await post(`mandates/${id.rivalMandate}/revoke`, 'clerk', { reason: 'Not ours.' })).status,
    403,
  );

  // And what the class teacher was refused, the clerk may do.
  const scheduled = await post('mandates/debits', 'clerk', {
    mandateId: id.diyaActive,
    amountPaise: 100000,
    dueOn: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
    idempotencyKey: `clerk-diya-${randomUUID()}`,
  });
  assert.equal(scheduled.status, 201);
  const revoked = await post(`mandates/${id.diyaActive}/revoke`, 'clerk', { reason: 'Left.' });
  assert.equal(revoked.status, 201);
  assert.equal((await debitRow(id.diyaDebit)).status, 'cancelled');
});

test('a mandate or debit id that is not a uuid is a 400, not a 500', async () => {
  assert.equal((await get('mandates/debits?mandateId=not-a-uuid', 'tutor')).status, 400);
  assert.equal((await get('mandates/debits/not-a-uuid', 'tutor')).status, 400);
  assert.equal(
    (await post('mandates/not-a-uuid/revoke', 'tutor', { reason: 'x' })).status,
    400,
  );
});
