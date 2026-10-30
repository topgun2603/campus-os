import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A family pays part or all of a bill from any UPI app, and sees what is
 * still in progress (S2-PAY-12; owner answers B1, B4, D32, D33), over HTTP,
 * with the shipped presets.
 *
 *   - any amount from one rupee up to what is left on the bill; zero, too
 *     little, too much, a paid bill and a voided one refused before the
 *     aggregator is asked, with nothing written;
 *   - two part payments started at once on one bill never ask for more than
 *     it owes between them;
 *   - every order carries one transfer of the whole amount the family paid
 *     to the school's own linked account - the platform absorbs the charges;
 *   - the family's list of payments in progress shows the open checkouts and
 *     never a failed one, and a confirmed one moves to the receipts;
 *   - another family and another school get nothing, at the route and, under
 *     the route, zero rows.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in
 * fee-payment-permission-api.test.mjs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_upipay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';

let owner;
let app;
let base;
let fake;
let school;
let rival;
const token = {};

/** Every order the fake aggregator was asked to open, as it was sent. */
const sentOrders = [];
/** When set, the fake aggregator refuses to open orders, or answers slowly. */
const aggregator = { refuse: false, delayMs: 0 };

function answerOrder(response, sent) {
  response.end(
    JSON.stringify({
      id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
      amount: sent.amount,
      currency: 'INR',
      receipt: sent.receipt,
      status: 'created',
    }),
  );
}

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        sentOrders.push(sent);
        if (aggregator.delayMs) {
          setTimeout(() => answerOrder(response, sent), aggregator.delayMs);
          return;
        }
        if (aggregator.refuse) {
          response.statusCode = 500;
          response.end(JSON.stringify({ error: { description: 'the aggregator is down' } }));
          return;
        }
        answerOrder(response, sent);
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
  process.env.AUTHZ_MATRIX = MATRIX;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  school = await buildSchool('upipay-school', 'upipay.example');
  rival = await buildSchool('rival-upipay', 'rival-upipay.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('upipay-school', `${who.toLowerCase()}@upipay.example`);
  }
  token.rival = await signIn('rival-upipay', 'principal@rival-upipay.example');
  token.rivalMum = await signIn('rival-upipay', 'ashamum@rival-upipay.example');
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

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(who, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** The family's route: part or all of one invoice. */
const pay = (who, invoiceId, amountPaise) =>
  call(
    who,
    'POST',
    `/v1/finance/invoices/${invoiceId}/payments`,
    amountPaise === undefined ? undefined : { amountPaise },
  );
/** What the family is shown as still in progress for one child. */
const inProgress = (who, studentId) =>
  call(who, 'GET', `/v1/finance/payments-in-progress?studentId=${studentId}`);
const receipts = (who, studentId) => call(who, 'GET', `/v1/finance/receipts?studentId=${studentId}`);

/** The aggregator's signed word that an order was paid, or that a payment failed. */
async function webhook(event, orderId, amount) {
  const raw = JSON.stringify({
    event,
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          order_id: orderId,
          amount,
          status: event === 'payment.captured' ? 'captured' : 'failed',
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
  assert.equal(response.status, 200, await response.text());
}

/** What opening a payment writes, counted, so a refusal can be shown to write none of it. */
async function written(tenantId) {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*)::int FROM payment WHERE tenant_id = $1) AS payments,
            (SELECT count(*)::int FROM audit_event
              WHERE tenant_id = $1 AND entity_type = 'payment') AS audited`,
    [tenantId],
  );
  return { ...rows[0], aggregator: sentOrders.length };
}

/** Waits out the last seconds of a minute, so two taps fall in the same one. */
async function sameMinute() {
  const seconds = new Date().getUTCSeconds();
  if (seconds >= 50) await new Promise((resolve) => setTimeout(resolve, (61 - seconds) * 1000));
}

/**
 * One school, with the shipped presets applied by the code the seed and
 * authz:sync use, onboarded with an active linked account.
 *
 *   principal    no branch, no scope: the school
 *   accounts     the accounts preset on the campus, no scope
 *   teacherA     class teacher of 10-A, {"own_sections": true}
 *   ashaMum      parent, {"own_children": true}, guardian of Asha (10-A)
 *   vikramDad    parent, {"own_children": true}, guardian of Vikram (10-B)
 *   asha         pupil, {"own_record": true}, Asha's own login
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const linkedAccount = `acc_${slug.replaceAll('-', '_')}`;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, linkedAccount],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    accounts: await user('accounts'),
    teacherA: await user('teacherA'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
  };

  const section = {};
  for (const letter of ['A', 'B']) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, letter === 'A' ? people.teacherA : null],
    );
    section[letter] = s.rows[0].id;
  }
  const student = async (fullName, admissionNo, sectionId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId, userId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A, people.asha),
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  await grant(people.asha, roles.pupil, branchId, { own_record: true });

  const { rows: head } = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [tenantId],
  );
  const feeHead = head[0].id;

  let instalment = 0;
  const prefix = slug.slice(0, 3).toUpperCase();
  /** A bill for one child, with a line behind it so the trigger makes it owe something. */
  const invoice = async (studentId, paise, status = 'issued') => {
    instalment += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
       VALUES ($1, $2, $3, $4, $5, $6, current_date + 7, $7) RETURNING id`,
      [tenantId, branchId, studentId, `${prefix}-${instalment}`, YEAR, instalment, status],
    );
    await owner.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Tuition', $4)`,
      [tenantId, rows[0].id, feeHead, paise],
    );
    return rows[0].id;
  };

  return { tenantId, branchId, students, people, roles, linkedAccount, invoice };
}


// =========================================================== part payments

test('a family pays part of a bill: their amount, all of it to the school’s own account', async () => {
  const invoiceId = await school.invoice(school.students.asha, 500000);
  const before = await written(school.tenantId);

  const { status, body } = await pay('ashaMum', invoiceId, 120000);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.amountPaise, 120000, 'the family’s amount, not the bill’s');
  assert.equal(body.keyId, 'rzp_test_key', 'the publishable key, never the secret');
  assert.ok(body.orderId.startsWith('order_'));

  // Escrow, and the platform absorbs the charges (B1): one leg, for every
  // rupee the family pays, to this school's linked account. Nothing is
  // shaved off the school's leg and nothing is added to the family's order.
  const sent = sentOrders.at(-1);
  assert.equal(sent.amount, 120000);
  assert.deepEqual(
    sent.transfers.map(({ account, amount }) => ({ account, amount })),
    [{ account: school.linkedAccount, amount: 120000 }],
  );

  // The row and its audit event in one transaction, as the parent.
  const { rows } = await owner.query(
    'SELECT amount_paise, status, xmin::text AS xmin FROM payment WHERE id = $1',
    [body.paymentId],
  );
  assert.equal(Number(rows[0].amount_paise), 120000);
  assert.equal(rows[0].status, 'pending');
  const { rows: trail } = await owner.query(
    `SELECT actor_user_id, after, txid FROM audit_event
      WHERE entity_id = $1 AND action = 'payment.started'`,
    [body.paymentId],
  );
  assert.equal(trail.length, 1);
  assert.equal(trail[0].actor_user_id, school.people.ashaMum);
  assert.equal(BigInt(trail[0].txid) % 4294967296n, BigInt(rows[0].xmin));
  assert.deepEqual(await written(school.tenantId), {
    payments: before.payments + 1,
    audited: before.audited + 2,
    aggregator: before.aggregator + 1,
  });

  // And the rest of the bill can be paid while that one is still open.
  const rest = await pay('ashaMum', invoiceId, 380000);
  assert.equal(rest.status, 201, JSON.stringify(rest.body));
  assert.equal(rest.body.amountPaise, 380000);
});

test('one rupee is the floor: zero, paise below it and fractions are refused with nothing written', async () => {
  const invoiceId = await school.invoice(school.students.asha, 300000);
  const before = await written(school.tenantId);

  for (const amount of [0, 99, -100, 150.5, '100']) {
    const { status, body } = await pay('ashaMum', invoiceId, amount);
    assert.equal(status, 400, `${amount}: ${JSON.stringify(body)}`);
  }
  // An invoice id in the body cannot point the payment elsewhere.
  const smuggled = await call('ashaMum', 'POST', `/v1/finance/invoices/${invoiceId}/payments`, {
    invoiceId: randomUUID(),
  });
  assert.equal(smuggled.status, 400);
  assert.deepEqual(await written(school.tenantId), before, 'no row, no audit, no order asked for');

  const rupee = await pay('ashaMum', invoiceId, 100);
  assert.equal(rupee.status, 201, JSON.stringify(rupee.body));
  assert.equal(rupee.body.amountPaise, 100);
});

test('more than is owed is refused, not quietly reduced', async () => {
  const invoiceId = await school.invoice(school.students.asha, 200000);
  const before = await written(school.tenantId);
  const { status, body } = await pay('ashaMum', invoiceId, 200001);
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /more than/);
  assert.deepEqual(await written(school.tenantId), before);

  // Exactly what is owed is fine.
  assert.equal((await pay('ashaMum', invoiceId, 200000)).status, 201);
});

test('more than is left once a checkout is open is refused, and says why', async () => {
  const invoiceId = await school.invoice(school.students.asha, 400000);
  assert.equal((await pay('ashaMum', invoiceId, 300000)).status, 201);
  const before = await written(school.tenantId);

  const over = await pay('ashaMum', invoiceId, 100001);
  assert.equal(over.status, 422, JSON.stringify(over.body));
  assert.match(over.body.message, /has not finished/);
  assert.deepEqual(await written(school.tenantId), before);

  // The rest is open now too: nothing more is left to ask for.
  assert.equal((await pay('ashaMum', invoiceId, 100000)).status, 201);
  const full = await pay('ashaMum', invoiceId);
  assert.equal(full.status, 409, JSON.stringify(full.body));
});

test('a paid bill and a voided one cannot be paid in part either', async () => {
  const paid = await school.invoice(school.students.asha, 150000);
  await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key,
        receipt_no)
     VALUES ($1, $2, $3, 150000, 'cash', 'succeeded', now(), $4, $4)`,
    [school.tenantId, school.branchId, paid, `counter:${paid}`],
  );
  const voided = await school.invoice(school.students.asha, 150000);
  await owner.query("UPDATE invoice SET status = 'void', void_reason = 'Raised twice' WHERE id = $1", [
    voided,
  ]);
  const before = await written(school.tenantId);

  assert.equal((await pay('ashaMum', paid, 100)).status, 409);
  assert.equal((await pay('ashaMum', voided, 100)).status, 422);
  assert.deepEqual(await written(school.tenantId), before);
});

// ============================================================= concurrency

test('part payments started at once on several phones never ask for more than is owed', async () => {
  const invoiceId = await school.invoice(school.students.asha, 100000);
  // A slow aggregator, so the requests are in flight together and the later
  // ones reach the bill while the first is still at the aggregator.
  aggregator.delayMs = 300;
  let results;
  try {
    results = await Promise.all([
      pay('ashaMum', invoiceId, 70000),
      pay('ashaMum', invoiceId, 60000),
      pay('ashaMum', invoiceId, 50000),
    ]);
  } finally {
    aggregator.delayMs = 0;
  }
  const opened = results.filter((r) => r.status === 201);
  const refused = results.filter((r) => r.status !== 201);
  assert.ok(opened.length >= 1, JSON.stringify(results.map((r) => r.body)));
  assert.ok(refused.length >= 1, 'at least one must be refused: 70k + 60k + 50k > 100k');
  for (const r of refused) assert.equal(r.status, 422, JSON.stringify(r.body));

  const asked = opened.reduce((sum, r) => sum + r.body.amountPaise, 0);
  assert.ok(asked <= 100000, `${asked} paise asked for on a ₹1,000 bill`);
  const { rows } = await owner.query(
    `SELECT coalesce(sum(amount_paise), 0)::int AS open FROM payment
      WHERE invoice_id = $1 AND status = 'pending'`,
    [invoiceId],
  );
  assert.ok(rows[0].open <= 100000, `${rows[0].open} paise open against a ₹1,000 bill`);
});

test('two full payments raced from two phones open one checkout, not two', async () => {
  const invoiceId = await school.invoice(school.students.asha, 90000);
  aggregator.delayMs = 300;
  let results;
  try {
    results = await Promise.all([pay('ashaMum', invoiceId), pay('ashaMum', invoiceId, 90000)]);
  } finally {
    aggregator.delayMs = 0;
  }
  const opened = results.filter((r) => r.status === 201);
  assert.equal(opened.length, 1, JSON.stringify(results.map((r) => [r.status, r.body])));
  assert.ok([409, 422].includes(results.find((r) => r.status !== 201).status));
});

// ======================================================= what the family sees

test('the family sees checkouts in progress, never a failed one, and a confirmed one as a receipt', async () => {
  const invoiceId = await school.invoice(school.students.asha, 600000);

  // One the aggregator refused: a closed attempt, not something in progress.
  aggregator.refuse = true;
  try {
    assert.equal((await pay('ashaMum', invoiceId, 100000)).status, 502);
  } finally {
    aggregator.refuse = false;
  }
  const a = await pay('ashaMum', invoiceId, 200000);
  const b = await pay('ashaMum', invoiceId, 150000);
  const c = await pay('ashaMum', invoiceId, 50000);
  for (const r of [a, b, c]) assert.equal(r.status, 201, JSON.stringify(r.body));

  // The bank refuses c.
  await webhook('payment.failed', c.body.orderId, 50000);

  const listed = await inProgress('ashaMum', school.students.asha);
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  const mine = listed.body.filter((p) => p.invoiceId === invoiceId);
  assert.deepEqual(
    mine.map((p) => [p.id, p.amount.paise]),
    [
      [a.body.paymentId, 200000],
      [b.body.paymentId, 150000],
    ],
    'the open ones, oldest first, and neither failed attempt',
  );
  for (const p of mine) {
    assert.equal(p.method, 'upi');
    assert.ok(Date.parse(p.holdsUntil) > Date.parse(p.startedAt));
    assert.equal(p.invoiceTitle, 'Tuition');
    assert.ok(p.invoiceNumber);
  }

  // The bank confirms a. It leaves the list for the receipts, and the bill
  // is part paid by exactly that much.
  await webhook('payment.captured', a.body.orderId, 200000);
  const after = await inProgress('ashaMum', school.students.asha);
  assert.deepEqual(
    after.body.filter((p) => p.invoiceId === invoiceId).map((p) => p.id),
    [b.body.paymentId],
  );
  const got = await receipts('ashaMum', school.students.asha);
  const ids = got.body.map((r) => r.id);
  assert.ok(ids.includes(a.body.paymentId), 'a confirmed payment is a receipt');
  assert.ok(!ids.includes(b.body.paymentId), 'one in progress is not');
  assert.ok(!ids.includes(c.body.paymentId), 'a failed one never is');

  const bills = await call('ashaMum', 'GET', `/v1/finance/invoices?studentId=${school.students.asha}`);
  const bill = bills.body.find((i) => i.id === invoiceId);
  assert.equal(bill.status, 'part_paid');
  assert.equal(bill.owed.paise, 400000);
});

test('an abandoned checkout stops holding the bill and leaves the list together', async () => {
  const invoiceId = await school.invoice(school.students.asha, 80000);
  const opened = await pay('ashaMum', invoiceId, 80000);
  assert.equal(opened.status, 201);
  assert.equal((await pay('ashaMum', invoiceId, 100)).status, 409, 'all of it is spoken for');

  // Older than the window an open order holds a bill for.
  await owner.query("UPDATE payment SET created_at = now() - interval '31 minutes' WHERE id = $1", [
    opened.body.paymentId,
  ]);
  const listed = await inProgress('ashaMum', school.students.asha);
  assert.ok(!listed.body.some((p) => p.id === opened.body.paymentId));
  const again = await pay('ashaMum', invoiceId, 79900);
  assert.equal(again.status, 201, JSON.stringify(again.body));
});

// ===================================================== nobody else's family

test('another family can neither pay part of a bill nor see what is in progress on it', async () => {
  const ashas = await school.invoice(school.students.asha, 250000);
  const open = await pay('ashaMum', ashas, 50000);
  assert.equal(open.status, 201);
  const before = await written(school.tenantId);

  const paid = await pay('vikramDad', ashas, 100);
  assert.equal(paid.status, 403, JSON.stringify(paid.body));
  assert.equal(paid.body.orderId, undefined);
  assert.deepEqual(await written(school.tenantId), before, 'nothing written, nothing asked');

  const seen = await inProgress('vikramDad', school.students.asha);
  assert.equal(seen.status, 403, JSON.stringify(seen.body));
  assert.ok(!JSON.stringify(seen.body).includes(open.body.paymentId));

  // Their own child's list has nothing of Asha's in it.
  const own = await inProgress('vikramDad', school.students.vikram);
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.filter((p) => p.invoiceId === ashas), []);

  // A pupil reaches their own record but holds no payment cell; a class
  // teacher reaches the section but not a family's checkout.
  assert.equal((await pay('asha', ashas, 100)).status, 403);
  assert.equal((await pay('teacherA', ashas, 100)).status, 403);
  assert.deepEqual(await written(school.tenantId), before);
});

test('another school gets nothing: refused at the route, and zero rows under its own tenant', async () => {
  const ashas = await school.invoice(school.students.asha, 270000);
  const open = await pay('ashaMum', ashas, 70000);
  assert.equal(open.status, 201);
  const before = await written(school.tenantId);

  for (const who of ['rivalMum', 'rival']) {
    assert.equal((await pay(who, ashas, 100)).status, 403, who);
    const seen = await inProgress(who, school.students.asha);
    assert.equal(seen.status, 403, `${who}: ${JSON.stringify(seen.body)}`);
    assert.ok(!JSON.stringify(seen.body).includes(open.body.paymentId));
  }
  assert.deepEqual(await written(school.tenantId), before);

  // Underneath the route, as the application role: this school's open
  // payment is a row at home and zero rows inside the rival's tenant.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    for (const [tenantId, expected] of [
      [school.tenantId, 1],
      [rival.tenantId, 0],
    ]) {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const { rows } = await client.query(
        `SELECT count(*)::int AS n FROM payment p JOIN invoice i ON i.id = p.invoice_id
          WHERE p.id = $1 AND p.status = 'pending'`,
        [open.body.paymentId],
      );
      assert.equal(rows[0].n, expected, tenantId === rival.tenantId ? 'the rival' : 'home');
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
  }

  // Their own family's part payment goes to their own school's account.
  const theirs = await rival.invoice(rival.students.asha, 90000);
  const r = await pay('rivalMum', theirs, 40000);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(
    sentOrders.at(-1).transfers.map((t) => [t.account, t.amount]),
    [[rival.linkedAccount, 40000]],
  );
});
