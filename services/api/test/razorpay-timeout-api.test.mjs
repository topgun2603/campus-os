import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A slow aggregator cannot starve the database pool (S2-PAY-06).
 *
 * The load model found it: opening a payment held one of the API's ten
 * pooled connections - and the bill's lock - for the whole Razorpay call,
 * and the call had no deadline. These tests point the API at a fake that
 * hangs, stalls half-way through a body, refuses, or answers late, with a
 * pool of two, and check what a family and the next request see:
 *
 *   - a clean 503 within the deadline, saying to try again, and nothing
 *     charged or left open;
 *   - no connection held, and no transaction open, while the aggregator is
 *     being waited on - other requests are served meanwhile;
 *   - trying again works, and a double tap still gets one checkout.
 *
 * The deadline is read per call from RAZORPAY_TIMEOUT_MS, so each test sets
 * the one it needs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_slow_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let fake;
const token = {};
const id = {};
const rival = {};

/**
 * How the fake aggregator behaves next.
 *
 *   ok      answers at once
 *   hang    never answers
 *   stall   sends its headers and half a body, then nothing
 *   refuse  answers 400 with a description
 *   delays  per-request delays in ms, taken in order, before answering ok
 */
const aggregator = { mode: 'ok', delays: [] };
/** Every request the fake received, in order. */
const seen = [];
/** Requests the fake is holding open, so the suite can let them go at the end. */
const held = new Set();

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, body });
      const answer = () => {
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
        if (request.method === 'POST' && request.url === '/customers') {
          response.end(JSON.stringify({ id: `cust_${randomUUID().slice(0, 8)}` }));
          return;
        }
        if (/^\/orders\/[^/]+\/payments$/.test(request.url ?? '')) {
          response.end(JSON.stringify({ items: [] }));
          return;
        }
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { description: 'no such thing' } }));
      };

      if (aggregator.mode === 'hang') {
        held.add(response);
        response.on('close', () => held.delete(response));
        return;
      }
      if (aggregator.mode === 'stall') {
        held.add(response);
        response.on('close', () => held.delete(response));
        response.writeHead(200, { 'content-type': 'application/json' });
        response.write('{"id":"order_half');
        return;
      }
      if (aggregator.mode === 'refuse') {
        response.statusCode = 400;
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({ error: { description: 'The receipt is not acceptable.' } }),
        );
        return;
      }
      const delay = aggregator.delays.shift() ?? 0;
      if (delay > 0) setTimeout(answer, delay);
      else answer();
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
  // Two, so that the old behaviour - a connection held for the whole call -
  // would starve the pool with the third request.
  process.env.DATABASE_POOL_MAX = '2';
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.RAZORPAY_TIMEOUT_MS = '1500';

  await buildOne(id, 'slow-school', 'bursar@slow.example', 'acc_slow');
  await buildOne(rival, 'slow-rival', 'bursar@slowrival.example', 'acc_slowrival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.bursar = await signIn('bursar@slow.example', 'slow-school');
  token.rival = await signIn('bursar@slowrival.example', 'slow-rival');
});

test.after(async () => {
  for (const response of held) response.destroy();
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildOne(into, slug, email, linkedAccount) {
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
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [into.tenant, linkedAccount],
  );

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

async function signIn(email, tenantSlug) {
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
  const started = Date.now();
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    ms: Date.now() - started,
  };
};
const post = (p, w, b) => call('POST', p, w, b);
const get = (p, w) => call('GET', p, w);

let instalment = 0;
async function invoiceFor(amountPaise, school = id) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [school.tenant, school.branch, school.student, `INV-S${instalment}`, instalment],
  );
  const invoiceId = rows[0].id;
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [school.tenant, invoiceId, school.feeHead, amountPaise],
  );
  return invoiceId;
}

const paymentsOn = async (invoiceId) => {
  const { rows } = await owner.query(
    `SELECT id, status, provider_ref, provider_payload -> 'orderFailed' AS order_failed
       FROM payment WHERE invoice_id = $1 ORDER BY created_at`,
    [invoiceId],
  );
  return rows;
};

const auditFor = async (entityId, action) => {
  const { rows } = await owner.query(
    'SELECT summary, after FROM audit_event WHERE entity_id = $1 AND action = $2',
    [entityId, action],
  );
  return rows;
};

/** The API's connections that are inside a transaction right now. */
const openTransactions = async () => {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database()
        AND application_name = 'ai-school-api'
        AND xact_start IS NOT NULL`,
  );
  return rows[0].n;
};

const ordersSeen = () => seen.filter((r) => r.method === 'POST' && r.url === '/orders').length;

async function until(condition, what, ms = 5000) {
  const deadline = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Waits out the last seconds of a minute, so two taps fall in the same one. */
async function sameMinute() {
  const seconds = new Date().getUTCSeconds();
  if (seconds >= 50) await new Promise((resolve) => setTimeout(resolve, (61 - seconds) * 1000));
}

// --------------------------------------------------------------------- hung

test('a hung aggregator holds no connection: other requests are served while it is waited on', async () => {
  process.env.RAZORPAY_TIMEOUT_MS = '3000';
  // Something to read back while the aggregator is stuck.
  const readable = await post('payments/orders', 'bursar', { invoiceId: await invoiceFor(1000) });
  assert.equal(readable.status, 201, JSON.stringify(readable.body));

  const bills = [];
  for (let i = 0; i < 4; i += 1) bills.push(await invoiceFor(100000 + i));

  aggregator.mode = 'hang';
  const before = ordersSeen();
  let answers;
  try {
    // Twice the pool. Held connections would leave nothing for anybody else.
    const pending = bills.map((invoiceId) => post('payments/orders', 'bursar', { invoiceId }));
    await until(async () => ordersSeen() === before + 4, 'all four orders to reach the aggregator');

    // Every one of them is now waiting on the aggregator, and none of them
    // is inside a transaction. Polled for a moment rather than read once, so
    // a loaded machine finishing a COMMIT is not mistaken for a held one;
    // the calls hang for three seconds, which is what a held one would show.
    await until(
      async () => (await openTransactions()) === 0,
      'no transaction to be open while the aggregator is waited on',
      1000,
    );

    // The pool is free: a read and another write are served at once.
    const read = await get(`payments/${readable.body.paymentId}`, 'bursar');
    assert.equal(read.status, 200);
    assert.ok(read.ms < 1000, `a read waited ${read.ms} ms behind the aggregator`);
    assert.equal(held.size, 4, 'the hung calls were still waiting when the read was served');

    answers = await Promise.all(pending);
  } finally {
    aggregator.mode = 'ok';
  }

  for (const answer of answers) {
    // Clean and retryable: a 503 that says what happened, within the deadline.
    assert.equal(answer.status, 503, JSON.stringify(answer.body));
    assert.match(answer.body.message, /did not answer in time/);
    assert.match(answer.body.message, /nothing was charged/i);
    assert.ok(answer.ms < 3000 + 2000, `answered after ${answer.ms} ms`);
  }

  // Each attempt is on record, closed, and holds nothing of its bill.
  for (const invoiceId of bills) {
    const rows = await paymentsOn(invoiceId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'failed');
    assert.equal(rows[0].provider_ref, null);
    assert.equal(rows[0].order_failed.timedOut, true);
    const audited = await auditFor(rows[0].id, 'payment.order_failed');
    assert.equal(audited.length, 1);
    assert.match(audited[0].summary, /did not answer in time/);
  }
  // The calls were abandoned at the deadline, not left open.
  await until(async () => held.size === 0, 'the hung calls to be let go');
});

test('trying again after a timeout opens the whole bill, once', async () => {
  process.env.RAZORPAY_TIMEOUT_MS = '500';
  const invoiceId = await invoiceFor(250000);

  aggregator.mode = 'hang';
  let first;
  try {
    first = await post('payments/orders', 'bursar', { invoiceId });
  } finally {
    aggregator.mode = 'ok';
  }
  assert.equal(first.status, 503);

  // Within the same minute, under the same key: a fresh attempt, not a refusal.
  const again = await post('payments/orders', 'bursar', { invoiceId });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.amountPaise, 250000, 'the failed attempt held none of the bill');
  assert.match(again.body.orderId, /^order_/);

  const rows = await paymentsOn(invoiceId);
  assert.deepEqual(
    rows.map((r) => r.status),
    ['failed', 'pending'],
  );
  assert.equal(rows[1].provider_ref, again.body.orderId);
  assert.equal((await auditFor(again.body.paymentId, 'payment.started')).length, 1);
});

test('an aggregator that sends half an answer and stops is cut off at the same deadline', async () => {
  process.env.RAZORPAY_TIMEOUT_MS = '500';
  const invoiceId = await invoiceFor(90000);
  aggregator.mode = 'stall';
  let answer;
  try {
    answer = await post('payments/orders', 'bursar', { invoiceId });
  } finally {
    aggregator.mode = 'ok';
  }
  assert.equal(answer.status, 503, JSON.stringify(answer.body));
  assert.ok(answer.ms < 2500, `answered after ${answer.ms} ms`);
  assert.equal((await paymentsOn(invoiceId))[0].status, 'failed');
});

test('a refusal is a 502, not a retry: the same request would meet it again', async () => {
  const invoiceId = await invoiceFor(70000);
  aggregator.mode = 'refuse';
  let answer;
  try {
    answer = await post('payments/orders', 'bursar', { invoiceId });
  } finally {
    aggregator.mode = 'ok';
  }
  assert.equal(answer.status, 502, JSON.stringify(answer.body));
  assert.match(answer.body.message, /The receipt is not acceptable/);
  const rows = await paymentsOn(invoiceId);
  assert.equal(rows[0].status, 'failed');
  assert.equal(rows[0].order_failed.timedOut, false);
});

// ------------------------------------------------------------ the bill's hold

test('an attempt still waiting on the aggregator counts against its bill', async () => {
  /*
   * The bill's lock is no longer held across the call, so the pending row
   * must do its work: a second checkout opened while the first is still
   * asking may not take the same money.
   */
  process.env.RAZORPAY_TIMEOUT_MS = '3000';
  const invoiceId = await invoiceFor(300000);
  aggregator.mode = 'hang';
  const before = ordersSeen();
  try {
    const first = post('payments/orders', 'bursar', { invoiceId });
    await until(async () => ordersSeen() === before + 1, 'the first order to reach the aggregator');

    const second = await post('payments/orders', 'bursar', { invoiceId, amountPaise: 300000 });
    assert.equal(second.status, 409, JSON.stringify(second.body));
    assert.match(second.body.message, /already open/);
    assert.equal(ordersSeen(), before + 1, 'the second checkout reached the aggregator');

    assert.equal((await first).status, 503);
  } finally {
    aggregator.mode = 'ok';
  }
});

test('a double tap while the first is still waiting gets one checkout, not two', async () => {
  process.env.RAZORPAY_TIMEOUT_MS = '3000';
  await sameMinute();
  const invoiceId = await invoiceFor(120000);
  // The first press's order comes back late; the second's at once.
  aggregator.delays = [800, 0];
  const before = ordersSeen();
  const first = post('payments/orders', 'bursar', { invoiceId });
  await until(async () => ordersSeen() === before + 1, 'the first order to reach the aggregator');
  const second = await post('payments/orders', 'bursar', { invoiceId });
  const late = await first;
  aggregator.delays = [];

  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(late.status, 201, JSON.stringify(late.body));
  assert.equal(late.body.paymentId, second.body.paymentId, 'two payments for one tap');
  assert.equal(late.body.orderId, second.body.orderId, 'two checkouts for one payment');

  const rows = await paymentsOn(invoiceId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].provider_ref, second.body.orderId);
  // Every order asked for carried the same receipt, so a spare is traceable
  // there. (On a loaded machine the second press may find the first's order
  // already written, and ask for none.)
  const receipts = seen
    .filter((r) => r.url === '/orders')
    .slice(before)
    .map((r) => JSON.parse(r.body).receipt);
  assert.ok(receipts.length >= 1);
  assert.equal(new Set(receipts).size, 1, JSON.stringify(receipts));
  const replayed = await auditFor(rows[0].id, 'payment.start_replayed');
  assert.equal(replayed.length, 1);
  if (receipts.length === 2) {
    assert.ok(replayed[0].after.unusedOrderId, 'the spare order is on record');
  }
});

// -------------------------------------------------- left behind by a crash

test('reconciliation closes a row whose order never came back, and only this school’s', async () => {
  /*
   * A process that dies mid-call leaves a pending row with no order. It
   * stops holding the bill within minutes (owed.ts), and the reconcile pass
   * closes it. Another school's identical row is not this school's to close.
   */
  const ours = await invoiceFor(80000);
  const theirs = await invoiceFor(80000, rival);
  const orphan = async (school, invoiceId) => {
    const { rows } = await owner.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status,
                            escrow_state, provider, idempotency_key, transfer_account_ref,
                            created_at)
       VALUES ($1, $2, $3, 80000, 'upi', 'pending', 'held', 'razorpay', $4, 'acc_x',
               now() - interval '10 minutes')
       RETURNING id`,
      [school.tenant, school.branch, invoiceId, `orphan:${invoiceId}`],
    );
    return rows[0].id;
  };
  const mine = await orphan(id, ours);
  const notMine = await orphan(rival, theirs);

  // Already not holding the bill: the whole of it can be opened.
  const fresh = await post('payments/orders', 'bursar', { invoiceId: ours });
  assert.equal(fresh.status, 201, JSON.stringify(fresh.body));
  assert.equal(fresh.body.amountPaise, 80000);

  const run = await post('payments/reconcile', 'bursar', {});
  assert.equal(run.status, 201, JSON.stringify(run.body));
  assert.ok(run.body.failed >= 1);

  const { rows } = await owner.query('SELECT id, status FROM payment WHERE id = ANY($1)', [
    [mine, notMine],
  ]);
  const status = Object.fromEntries(rows.map((r) => [r.id, r.status]));
  assert.equal(status[mine], 'failed');
  assert.equal(status[notMine], 'pending', 'one school’s reconcile closed another’s payment');
  assert.equal((await auditFor(mine, 'payment.order_failed')).length, 1);
  assert.equal((await auditFor(notMine, 'payment.order_failed')).length, 0);

  // And the other school cannot read ours.
  const peek = await get(`payments/${mine}`, 'rival');
  assert.ok([403, 404].includes(peek.status), `the other school read it: ${peek.status}`);
  assert.ok(!JSON.stringify(peek.body).includes(mine));
});

// ---------------------------------------------------------------- mandates

test('a mandate registration the aggregator does not answer fails cleanly, and is recorded', async () => {
  process.env.RAZORPAY_TIMEOUT_MS = '500';
  aggregator.mode = 'hang';
  let answer;
  try {
    answer = await post('mandates', 'bursar', {
      studentId: id.student,
      payerName: 'Meera Sharma',
      payerPhone: '+919876543210',
      maxAmountPaise: 5000000,
    });
  } finally {
    aggregator.mode = 'ok';
  }
  assert.equal(answer.status, 503, JSON.stringify(answer.body));
  assert.match(answer.body.message, /did not answer in time/);

  const { rows } = await owner.query(
    `SELECT id, status, ended_reason FROM payment_mandate
      WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [id.student],
  );
  assert.equal(rows[0].status, 'failed');
  assert.match(rows[0].ended_reason, /did not answer in time/);
  assert.equal((await auditFor(rows[0].id, 'mandate.registration_failed')).length, 1);
  const { rows: rupee } = await owner.query('SELECT 1 FROM payment WHERE mandate_id = $1', [
    rows[0].id,
  ]);
  assert.equal(rupee.length, 0, 'a registration rupee was recorded with no order behind it');

  // The aggregator back: registering again works.
  const again = await post('mandates', 'bursar', {
    studentId: id.student,
    payerName: 'Meera Sharma',
    payerPhone: '+919876543210',
    maxAmountPaise: 5000000,
  });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.match(again.body.orderId, /^order_/);
});

// ----------------------------------------------------------------- the knob

test('the deadline cannot be configured away', async () => {
  const { readConfig, DEFAULT_TIMEOUT_MS } = await import('../dist/payments/razorpay.js');
  const env = {
    RAZORPAY_KEY_ID: 'k',
    RAZORPAY_KEY_SECRET: 's',
    RAZORPAY_WEBHOOK_SECRET: 'w',
  };
  assert.equal(readConfig(env).timeoutMs, DEFAULT_TIMEOUT_MS);
  for (const bad of ['0', '-5', 'never', '', 'Infinity', '1.5']) {
    assert.equal(
      readConfig({ ...env, RAZORPAY_TIMEOUT_MS: bad }).timeoutMs,
      DEFAULT_TIMEOUT_MS,
      `"${bad}" turned into a deadline of its own`,
    );
  }
  assert.equal(readConfig({ ...env, RAZORPAY_TIMEOUT_MS: '2500' }).timeoutMs, 2500);
});
