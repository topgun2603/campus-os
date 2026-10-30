import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A transfer that fails, or a refund made in the dashboard, is noticed
 * (S2-PAY-07).
 *
 * Every order carries one Route transfer of its whole amount to the
 * school's linked account. Two ways for that money to end up in the wrong
 * place had no way of being seen here:
 *
 *   - the transfer failed, so the money stayed with the platform;
 *   - the payment was refunded at Razorpay's dashboard without reversing
 *     the transfer, so the platform repaid the family and the school kept
 *     the fee.
 *
 * Both are now heard - by signed webhook, and by the daily import for when
 * the webhook never came - written onto the payment, audited, and reported.
 * The tests are about the ways that could go wrong: an unsigned notice
 * believed, a replay counted twice, a late failure undoing a success, one
 * school's notice touching another's payment, and a refund quietly
 * un-paying a bill.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_trf_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const rival = {};

/** What the fake aggregator answers. */
const stub = {
  /** The import's window: GET /transfers. */
  window: [],
  /** Transfers by captured payment id: GET /payments/:id/transfers. */
  byPayment: {},
  calls: [],
};

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const url = request.url ?? '';
      stub.calls.push({ method: request.method, url, body });
      response.setHeader('content-type', 'application/json');

      if (request.method === 'POST' && url === '/orders') {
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
      if (url.startsWith('/transfers?')) {
        const query = new URLSearchParams(url.slice('/transfers?'.length));
        const settlement = query.get('recipient_settlement_id');
        const items =
          Number(query.get('skip') ?? 0) > 0
            ? []
            : stub.window.filter((t) => !settlement || t.recipient_settlement_id === settlement);
        response.end(JSON.stringify({ items }));
        return;
      }
      const transfers = /^\/payments\/([^/]+)\/transfers$/.exec(url);
      if (transfers) {
        response.end(JSON.stringify({ items: stub.byPayment[transfers[1]] ?? [] }));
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

  await buildOne(id, 'trf-school', 'bursar@trf.example', 'acc_trf');
  await buildOne(rival, 'trf-rival', 'bursar@trfrival.example', 'acc_trfrival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.bursar = await signIn('bursar@trf.example', 'trf-school');
  token.rival = await signIn('bursar@trfrival.example', 'trf-rival');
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

async function buildOne(into, slug, email, linkedAccount) {
  into.account = linkedAccount;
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
const webhook = async (event, { secret = WEBHOOK_SECRET, sign = true } = {}) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(sign ? { 'x-razorpay-signature': signature } : {}),
    },
    body: raw,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const transferEvent = (event, entity) => ({ event, payload: { transfer: { entity } } });
const transferOf = (paid, over = {}) => ({
  id: `trf_${randomUUID().slice(0, 12)}`,
  source: paid.orderId,
  recipient: paid.account,
  amount: paid.amount,
  currency: 'INR',
  ...over,
});

let instalment = 0;
async function invoiceFor(amountPaise, school = id) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [school.tenant, school.branch, school.student, `INV-T${instalment}`, instalment],
  );
  const invoiceId = rows[0].id;
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [school.tenant, invoiceId, school.feeHead, amountPaise],
  );
  return invoiceId;
}

/** A fee paid in full: an order opened, and its capture heard. */
async function paid(amount, school = id, who = 'bursar') {
  const invoiceId = await invoiceFor(amount, school);
  const opened = await post('payments/orders', who, { invoiceId });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const attempt = `pay_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  const capture = await webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: attempt,
          order_id: opened.body.orderId,
          amount,
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });
  assert.equal(capture.body.status, 'applied');
  return {
    invoiceId,
    paymentId: opened.body.paymentId,
    orderId: opened.body.orderId,
    attempt,
    amount,
    account: school.account,
  };
}

const paymentRow = async (paymentId) => {
  const { rows } = await owner.query(
    `SELECT status, transfer_status, transfer_ref, provider_payload FROM payment WHERE id = $1`,
    [paymentId],
  );
  return rows[0];
};

const auditFor = async (entityId, action) => {
  const { rows } = await owner.query(
    'SELECT summary, after, actor_label FROM audit_event WHERE entity_id = $1 AND action = $2',
    [entityId, action],
  );
  return rows;
};

// ---------------------------------------------------- the transfer webhook

test('a failed transfer is noticed the moment Route says so', async () => {
  const money = await paid(150000);
  id.failedPayment = money;
  const transfer = transferOf(money, { status: 'failed', error: { description: 'Account frozen' } });
  id.failedTransfer = transfer;

  const { status, body } = await webhook(transferEvent('transfer.failed', transfer));
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');

  const row = await paymentRow(money.paymentId);
  assert.equal(row.transfer_status, 'failed');
  assert.equal(row.transfer_ref, transfer.id);
  // The payment itself is untouched: the family paid, and the bill is paid.
  assert.equal(row.status, 'succeeded');

  const trail = await auditFor(money.paymentId, 'payment.transfer_failed');
  assert.equal(trail.length, 1);
  assert.match(trail[0].summary, /has not reached the school/);
  assert.equal(trail[0].after.reason, 'Account frozen');
  assert.equal(trail[0].actor_label, 'Razorpay webhook');

  // And the office can see it on the payment.
  const read = await get(`payments/${money.paymentId}`, 'bursar');
  assert.equal(read.status, 200);
  assert.equal(read.body.transferStatus, 'failed');
});

test('the same failure arriving again is not a second anything', async () => {
  const again = await webhook(transferEvent('transfer.failed', id.failedTransfer));
  assert.equal(again.status, 200);
  assert.equal(again.body.status, 'ignored');
  assert.equal((await auditFor(id.failedPayment.paymentId, 'payment.transfer_failed')).length, 1);
  assert.equal((await paymentRow(id.failedPayment.paymentId)).transfer_status, 'failed');
});

test('a transfer notice nobody signed is refused, and changes nothing', async () => {
  const money = await paid(70000);
  const forged = transferEvent('transfer.failed', transferOf(money, { status: 'failed' }));

  const unsigned = await webhook(forged, { sign: false });
  assert.equal(unsigned.status, 401);
  const wrongKey = await webhook(forged, { secret: 'not-the-secret' });
  assert.equal(wrongKey.status, 401);

  assert.equal((await paymentRow(money.paymentId)).transfer_status, null);
  assert.equal((await auditFor(money.paymentId, 'payment.transfer_failed')).length, 0);
});

test('a retried transfer that goes through clears the failure; a late failure does not undo it', async () => {
  const money = id.failedPayment;
  const retried = transferOf(money, { status: 'processed' });
  const done = await webhook(transferEvent('transfer.processed', retried));
  assert.equal(done.body.status, 'applied');
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'processed');
  const recovered = await auditFor(money.paymentId, 'payment.transfer_processed');
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].after.recovered, true);

  // Route's order is not guaranteed: the old failure, arriving now, is noted
  // and ignored rather than marking delivered money as stuck.
  const late = await webhook(transferEvent('transfer.failed', id.failedTransfer));
  assert.equal(late.body.status, 'ignored');
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'processed');
  // Two now: the replay earlier, and this late one - which says why.
  const ignored = await auditFor(money.paymentId, 'payment.transfer_failure_ignored');
  assert.equal(ignored.length, 2);
  assert.ok(ignored.some((e) => /already processed/.test(e.summary)), JSON.stringify(ignored));
});

test('a transfer named by the captured attempt rather than the order is found too', async () => {
  const money = await paid(90000);
  const transfer = transferOf(money, { source: money.attempt, status: 'processed' });
  const { body } = await webhook(transferEvent('transfer.processed', transfer));
  assert.equal(body.status, 'applied');
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'processed');
});

test('a transfer to an account the order did not name is reported, not recorded as delivered', async () => {
  const money = await paid(60000);
  const transfer = transferOf(money, { recipient: 'acc_somebody_else', status: 'processed' });
  const { status, body } = await webhook(transferEvent('transfer.processed', transfer));
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');
  assert.equal((await paymentRow(money.paymentId)).transfer_status, null);
  const trail = await auditFor(money.paymentId, 'payment.transfer_misdirected');
  assert.equal(trail.length, 1);
  assert.equal(trail[0].after.sentTo, 'acc_somebody_else');
});

test('a transfer for a payment nobody here made is answered, not retried for days', async () => {
  const { status, body } = await webhook(
    transferEvent('transfer.failed', {
      id: 'trf_nowhere',
      source: 'order_nobodys',
      recipient: 'acc_x',
      amount: 100,
      status: 'failed',
    }),
  );
  assert.equal(status, 200);
  assert.equal(body.status, 'unknown');
});

test('one school’s transfer notice touches nothing of another’s', async () => {
  const ours = await paid(110000);
  const theirs = await paid(110000, rival, 'rival');

  // A notice for our payment, naming the rival's account: misdirected here,
  // and nothing at all happens to the rival's payment.
  await webhook(
    transferEvent('transfer.failed', transferOf(ours, { recipient: rival.account, status: 'failed' })),
  );
  assert.equal((await paymentRow(ours.paymentId)).transfer_status, null);
  assert.equal((await paymentRow(theirs.paymentId)).transfer_status, null);

  // Their failure is theirs alone.
  await webhook(transferEvent('transfer.failed', transferOf(theirs, { status: 'failed' })));
  assert.equal((await paymentRow(theirs.paymentId)).transfer_status, 'failed');
  assert.equal((await paymentRow(ours.paymentId)).transfer_status, null);

  // Neither school reads the other's payment, or its trouble.
  const peek = await get(`payments/${theirs.paymentId}`, 'bursar');
  assert.ok([403, 404].includes(peek.status), `read another school's payment: ${peek.status}`);
  stub.window = [];
  const ourImport = await post('settlements/import', 'bursar');
  assert.equal(ourImport.status, 201, JSON.stringify(ourImport.body));
  assert.ok(!ourImport.body.transferFailed.includes(theirs.paymentId));
  const theirImport = await post('settlements/import', 'rival');
  assert.deepEqual(theirImport.body.transferFailed, [theirs.paymentId]);
  assert.ok(!theirImport.body.refundLeftTransfer.includes(ours.paymentId));
});

// ------------------------------------------------------- the daily import

test('a failure whose webhook never came is found by the import, and reported every day', async () => {
  const money = await paid(130000);
  stub.window = [transferOf(money, { status: 'failed', recipient_settlement: null })];
  try {
    const { status, body } = await post('settlements/import', 'bursar');
    assert.equal(status, 201, JSON.stringify(body));
    assert.ok(body.transferFailed.includes(money.paymentId), JSON.stringify(body));
    // Only what is still failed: the one Route retried is not reported.
    assert.ok(!body.transferFailed.includes(id.failedPayment.paymentId));
  } finally {
    stub.window = [];
  }
  const row = await paymentRow(money.paymentId);
  assert.equal(row.transfer_status, 'failed');
  const trail = await auditFor(money.paymentId, 'payment.transfer_failed');
  assert.equal(trail.length, 1);
  assert.equal(trail[0].after.from, 'import');

  // Seen again tomorrow: reported again, recorded once.
  stub.window = [transferOf(money, { status: 'failed' })];
  try {
    const { body } = await post('settlements/import', 'bursar');
    assert.ok(body.transferFailed.includes(money.paymentId));
  } finally {
    stub.window = [];
  }
  assert.equal((await auditFor(money.paymentId, 'payment.transfer_failed')).length, 1);
});

// --------------------------------------------------- a dashboard refund

test('a fee refunded at the dashboard is recorded, and the bill is left for a person', async () => {
  const money = await paid(200000);
  id.dashboardRefund = money;
  const refunded = {
    event: 'payment.refunded',
    payload: {
      payment: {
        entity: {
          id: money.attempt,
          order_id: money.orderId,
          amount: money.amount,
          amount_refunded: money.amount,
          status: 'refunded',
        },
      },
    },
  };
  const { status, body } = await webhook(refunded);
  assert.equal(status, 200);
  assert.equal(body.status, 'applied');

  const row = await paymentRow(money.paymentId);
  // Not un-paid by a webhook: that is the school's call.
  assert.equal(row.status, 'succeeded');
  assert.equal(row.provider_payload.refundedAtAggregator.amountRefunded, money.amount);
  const trail = await auditFor(money.paymentId, 'payment.refunded_at_aggregator');
  assert.equal(trail.length, 1);
  assert.match(trail[0].summary, /check the bill/);

  // The same notice again is a replay.
  const again = await webhook(refunded);
  assert.equal(again.body.status, 'ignored');
  assert.equal((await auditFor(money.paymentId, 'payment.refunded_at_aggregator')).length, 1);
});

test('a refund that left the transfer standing is found and reported, until it is reversed', async () => {
  const money = id.dashboardRefund;
  // Route: the transfer to the school, nothing taken back.
  stub.byPayment[money.attempt] = [
    transferOf(money, { status: 'processed', amount_reversed: 0 }),
  ];
  let first;
  try {
    first = await post('settlements/import', 'bursar');
  } finally {
    stub.window = [];
  }
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.deepEqual(first.body.refundLeftTransfer, [money.paymentId]);
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'not_reversed');
  const left = await auditFor(money.paymentId, 'payment.refund_left_transfer');
  assert.equal(left.length, 1);
  assert.equal(left[0].after.refundedPaise, money.amount);
  assert.equal(left[0].after.reversedPaise, 0);

  // Asked again tomorrow: still reported, not recorded twice.
  const second = await post('settlements/import', 'bursar');
  assert.deepEqual(second.body.refundLeftTransfer, [money.paymentId]);
  assert.equal((await auditFor(money.paymentId, 'payment.refund_left_transfer')).length, 1);

  // Somebody reverses it at the dashboard: the next pass sees it put right.
  stub.byPayment[money.attempt] = [
    transferOf(money, { status: 'reversed', amount_reversed: money.amount }),
  ];
  const third = await post('settlements/import', 'bursar');
  assert.deepEqual(third.body.refundLeftTransfer, []);
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'reversed');
  assert.equal((await auditFor(money.paymentId, 'payment.transfer_reversed')).length, 1);

  // And it is not asked about again.
  const before = stub.calls.filter((c) => c.url === `/payments/${money.attempt}/transfers`).length;
  await post('settlements/import', 'bursar');
  assert.equal(
    stub.calls.filter((c) => c.url === `/payments/${money.attempt}/transfers`).length,
    before,
  );
});

test('a refund that cannot be checked today is asked about again tomorrow, not dropped', async () => {
  const money = await paid(40000);
  await webhook({
    event: 'payment.refunded',
    payload: {
      payment: {
        entity: {
          id: money.attempt,
          order_id: money.orderId,
          amount: money.amount,
          amount_refunded: 10000,
          status: 'captured',
        },
      },
    },
  });
  // The aggregator has nothing to say about its transfers yet.
  delete stub.byPayment[money.attempt];
  const quiet = await post('settlements/import', 'bursar');
  assert.equal(quiet.status, 201);
  assert.ok(!quiet.body.refundLeftTransfer.includes(money.paymentId));
  assert.equal((await paymentRow(money.paymentId)).transfer_status, null);

  // A partial refund partly reversed is put right; anything less is not.
  stub.byPayment[money.attempt] = [transferOf(money, { amount_reversed: 5000 })];
  const short = await post('settlements/import', 'bursar');
  assert.ok(short.body.refundLeftTransfer.includes(money.paymentId));
  stub.byPayment[money.attempt] = [transferOf(money, { amount_reversed: 10000 })];
  const right = await post('settlements/import', 'bursar');
  assert.ok(!right.body.refundLeftTransfer.includes(money.paymentId));
  assert.equal((await paymentRow(money.paymentId)).transfer_status, 'reversed');
});
