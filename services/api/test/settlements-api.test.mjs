import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Whether the money reached the school.
 *
 * One leg, per ADR-0009, so nothing here splits anything and nothing
 * here moves money. What is tested is the honesty of the comparison:
 * the aggregator's report is the fact and ours is the claim, a payout
 * imported twice is one payout, and a disagreement between the two
 * totals is reported rather than quietly resolved.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_setl_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

/** What the fake Razorpay will report next. */
const stub = { transfers: [], calls: [] };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      stub.calls.push({ method: request.method, url: request.url });
      response.setHeader('content-type', 'application/json');

      const url = request.url ?? '';
      if (url.startsWith('/settlements')) {
        // The platform's own payouts. Never a school's settlement, and
        // nothing in a school's import may ask for them (S2-PAY-05).
        response.statusCode = 500;
        response.end(JSON.stringify({ error: { description: 'the platform’s payouts were read' } }));
        return;
      }
      // Route's word about a linked account (S2-PAY-19): activated unless a
      // test says otherwise for that account.
      const asked = /^\/v2\/accounts\/(acc_[A-Za-z0-9_]+)$/.exec(request.url ?? '');
      if (request.method === 'GET' && asked) {
        response.end(JSON.stringify({ id: asked[1], status: stub.route?.[asked[1]] ?? 'activated' }));
        return;
      }
      if (request.method === 'GET' && url.startsWith('/transfers?')) {
        // Route's transfer list, platform-wide, as the real one is: every
        // school's transfers, filtered by settlement only when asked.
        const query = new URLSearchParams(url.slice('/transfers?'.length));
        const settlement = query.get('recipient_settlement_id');
        const items = Number(query.get('skip') ?? 0) > 0
          ? []
          : stub.transfers.filter((t) => !settlement || t.recipient_settlement_id === settlement);
        response.end(JSON.stringify({ items }));
        return;
      }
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
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.bursar = await signIn('bursar@settle.example');
  token.clerk = await signIn('clerk@settle.example');
  token.treasurer = await signIn('treasurer@settle.example');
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
    body: JSON.stringify({ tenantSlug: 'settle-school', email, password: PASSWORD }),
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
const put = (p, w, b) => call('PUT', p, w, b);
const get = (p, w) => call('GET', p, w);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('settle-school', 'Settle School') RETURNING id",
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

  for (const [key, level] of [
    ['bursar', 'A'],
    // A second approver: a school changes its payout account with two
    // people (S2-PAY-13).
    ['treasurer', 'A'],
    ['clerk', 'W'],
  ]) {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.tenant, key, `${key}@settle.example`],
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
}

/** This school's linked account, once it is recorded below. */
const OURS = 'acc_greenwood';

/** A succeeded payment against a real invoice, as the collection path leaves it. */
let instalment = 0;
async function collected(amountPaise, orderId) {
  instalment += 1;
  const invoice = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [id.tenant, id.branch, id.student, `INV-${instalment}`, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [id.tenant, invoice.rows[0].id, id.feeHead, amountPaise],
  );
  const payment = await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
        provider, provider_ref, idempotency_key, paid_at, transfer_account_ref)
     VALUES ($1, $2, $3, $4, 'upi', 'succeeded', 'held', 'razorpay', $5, $6, now(), $7)
     RETURNING id`,
    [id.tenant, id.branch, invoice.rows[0].id, amountPaise, orderId, `k-${orderId}`, OURS],
  );
  return payment.rows[0].id;
}

const paymentRow = async (paymentId) => {
  const { rows } = await owner.query(
    'SELECT escrow_state, settled_at, settlement_id, transfer_ref FROM payment WHERE id = $1',
    [paymentId],
  );
  return rows[0];
};

/** A linked-account settlement as Route reports one: net, with any cut already taken. */
const payout = (ref, net, fees = 1000, tax = 180) => ({
  id: ref,
  amount: net,
  fees,
  tax,
  status: 'processed',
  created_at: Math.floor(Date.now() / 1000),
  utr: 'HDFCN123456789',
});

/**
 * One Route transfer: an order's money moved to a linked account, and -
 * once it has gone out - the settlement it went out in.
 */
const transfer = (orderId, settlement, amount, recipient = OURS) => ({
  id: `trf_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
  source: orderId,
  recipient,
  amount,
  currency: 'INR',
  recipient_settlement_id: settlement?.id ?? null,
  recipient_settlement: settlement ?? null,
  created_at: Math.floor(Date.now() / 1000),
});

// ------------------------------------------------- where the money goes

test('a school with no payout account says so rather than reporting nothing', async () => {
  /*
   * Fees can be collected before anybody finishes onboarding, and they
   * sit with the aggregator until they cannot. "No settlements" and
   * "nowhere to settle to" are different answers and a bursar needs
   * the second one.
   */
  const { status, body } = await get('settlements/account', 'bursar');
  assert.equal(status, 200);
  assert.equal(body, null);

  const attempt = await post('settlements/import', 'bursar');
  assert.equal(attempt.status, 422);
  assert.match(attempt.body.message, /no payout account/i);
});

/**
 * The school's own path to a linked account: one person proposes, another
 * approves (S2-PAY-13). The refusals are in payout-proposals-api.test.mjs.
 */
async function record(providerAccountRef, accountLabel) {
  const proposed = await post('settlements/account/proposal', 'bursar', {
    providerAccountRef,
    accountLabel,
    status: 'active',
  });
  assert.equal(proposed.status, 201, JSON.stringify(proposed.body));
  return post(`settlements/account/proposal/${proposed.body.id}/approve`, 'treasurer');
}

test('recording the linked account is an approval, not a write', async () => {
  // Changing where a school's fees are paid is the most valuable thing
  // an attacker could do in this API.
  const refused = await put('settlements/account', 'clerk', {
    providerAccountRef: 'acc_attacker',
  });
  assert.equal(refused.status, 403);

  // Nor can one approver do it alone.
  const alone = await put('settlements/account', 'bursar', {
    providerAccountRef: 'acc_greenwood',
    status: 'active',
  });
  assert.equal(alone.status, 403);

  const { status, body } = await record('acc_greenwood', 'Greenwood Public School - HDFC ****4471');
  assert.equal(status, 200);
  assert.equal(body.providerAccountRef, 'acc_greenwood');
  assert.equal(body.payingOut, true);
});

test('the audit trail names the account before and after', async () => {
  await record('acc_moved', 'A different bank');

  const { rows } = await owner.query(
    `SELECT before, after FROM audit_event
      WHERE action = 'settlement.account_set' ORDER BY occurred_at DESC LIMIT 1`,
  );
  // "Somebody changed the payout account" is not an audit trail.
  assert.equal(rows[0].before.providerAccountRef, 'acc_greenwood');
  assert.equal(rows[0].after.providerAccountRef, 'acc_moved');

  // Put it back, so the rest of the tests read naturally.
  await record('acc_greenwood', 'Greenwood Public School - HDFC ****4471');
});

test('a school has one payout account however many times it is set', async () => {
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM payout_account');
  assert.equal(rows[0].n, 1);
});

// --------------------------------------------------- what actually landed

test('importing a payout records what arrived and what the aggregator kept', async () => {
  id.paymentA = await collected(250000, 'order_aaa');
  id.paymentB = await collected(250000, 'order_bbb');

  const first = payout('setl_first', 498820, 1000, 180);
  stub.transfers = [
    transfer('order_aaa', first, 250000),
    transfer('order_bbb', first, 250000),
  ];

  const { status, body } = await post('settlements/import', 'bursar');
  assert.equal(status, 201);
  assert.equal(body.fetched, 1);
  assert.equal(body.recorded, 1);
  assert.equal(body.matched, 2);

  const list = await get('settlements', 'bursar');
  const one = list.body[0];
  assert.equal(one.providerRef, 'setl_first');
  // Their four numbers, kept as four. What reached the bank is never
  // the sum of the payments, and nothing here works one out from the
  // others.
  assert.equal(one.netPaise, 498820);
  assert.equal(one.feePaise, 1000);
  assert.equal(one.taxPaise, 180);
  assert.equal(one.grossPaise, 500000);
  assert.equal(one.payments, 2);
  assert.equal(one.matchedPaise, 500000);
  assert.equal(one.reconciled, true);

  id.settlement = one.id;
});

test('a matched payment moves from held to settled and names its batch and its transfer', async () => {
  const row = await paymentRow(id.paymentA);
  assert.equal(row.escrow_state, 'settled');
  assert.ok(row.settled_at);
  assert.ok(row.settlement_id);
  assert.equal(row.transfer_ref, stub.transfers[0].id);
});

test('a school’s import reads its own transfers and never the platform’s payouts', async () => {
  // The fake answers GET /settlements with a 500 precisely so that reading
  // it would fail the import above; this says so in so many words.
  assert.ok(stub.calls.some((c) => c.url.startsWith('/transfers?')));
  assert.ok(!stub.calls.some((c) => c.url.startsWith('/settlements')));
});

test('importing the same window again records nothing twice', async () => {
  /*
   * The window is days wide precisely so nothing is missed, which
   * means most of what any run fetches has been seen. A payout
   * recorded twice is a school believing it was paid twice.
   */
  const { body } = await post('settlements/import', 'bursar');
  assert.equal(body.fetched, 1);
  assert.equal(body.recorded, 0);
  // Nothing left to match either: the payments already name their batch.
  assert.equal(body.matched, 0);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM settlement');
  assert.equal(rows[0].n, 1);
});

test('a payout that does not agree with what we collected is reported, not resolved', async () => {
  /*
   * The whole point of keeping both numbers. Their report says one
   * thing, our payments say another, and the honest answer is to show
   * both and name the payout - not to adjust one until they match.
   */
  id.paymentC = await collected(100000, 'order_ccc');

  stub.transfers = [transfer('order_ccc', payout('setl_odd', 399000, 1000, 0), 100000)];

  const { body } = await post('settlements/import', 'bursar');
  assert.equal(body.recorded, 1);
  assert.equal(body.matched, 1);

  const list = await get('settlements', 'bursar');
  const odd = list.body.find((s) => s.providerRef === 'setl_odd');
  // They paid out ₹4,000 gross; we can only account for ₹1,000 of it.
  assert.equal(odd.grossPaise, 400000);
  assert.equal(odd.matchedPaise, 100000);
  assert.equal(odd.reconciled, false);
  assert.ok(body.needsAttention.includes(odd.id));
});

test('a transfer for a payment we never recorded is counted, not invented', async () => {
  // Money the aggregator paid this school that we have no record of
  // collecting, which is a person's problem rather than a service's.
  stub.transfers = [transfer('order_nobody_has_ever_seen', payout('setl_ghost', 50000, 0, 0), 50000)];

  const { body } = await post('settlements/import', 'bursar');
  assert.equal(body.matched, 0);
  assert.equal(body.unmatched, 1);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM payment');
  assert.equal(rows[0].n, 3, 'no payment was conjured out of a transfer');
});

test('another school’s settlement is never recorded as this school’s', async () => {
  /*
   * The transfer list is platform-wide. A settlement from somebody else's
   * linked account - even one naming an order id that looks like ours - is
   * not this school's money and must not appear in its ledger.
   */
  const settlementsBefore = (await owner.query('SELECT count(*)::int AS n FROM settlement')).rows[0].n;
  stub.transfers = [
    transfer('order_theirs', payout('setl_theirs', 900000, 0, 0), 900000, 'acc_another_school'),
  ];

  const { body } = await post('settlements/import', 'bursar');
  assert.equal(body.fetched, 0);
  assert.equal(body.recorded, 0);
  assert.equal(body.unmatched, 0);

  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM settlement WHERE provider_ref = 'setl_theirs'",
  );
  assert.equal(rows[0].n, 0);
  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM settlement')).rows[0].n,
    settlementsBefore,
  );
});

test('a payment whose transfer went to another account is flagged, not settled', async () => {
  /*
   * The case S2-PAY-05 exists for, seen from reconciliation: this school's
   * order named this school's account, and the aggregator says the money
   * went elsewhere. Nothing is moved, the payment stays held, and the
   * payment's own trail says where its money went.
   */
  id.paymentD = await collected(70000, 'order_ddd');
  stub.transfers = [
    transfer('order_ddd', payout('setl_wrong', 70000, 0, 0), 70000, 'acc_another_school'),
  ];

  const { body } = await post('settlements/import', 'bursar');
  assert.deepEqual(body.misdirected, [id.paymentD]);
  assert.equal(body.matched, 0);
  // Somebody else's settlement is still not recorded here.
  assert.equal(body.recorded, 0);

  const row = await paymentRow(id.paymentD);
  assert.equal(row.escrow_state, 'held');
  assert.equal(row.settlement_id, null);

  const { rows } = await owner.query(
    `SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'payment.transfer_misdirected'`,
    [id.paymentD],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].after.sentTo, 'acc_another_school');
  assert.equal(rows[0].after.orderNamed, OURS);
});

test('a transfer for less than the payment is not settled', async () => {
  // One leg of the whole amount was asked for. A smaller transfer means
  // part of a family's payment is somewhere else.
  id.paymentE = await collected(80000, 'order_eee');
  stub.transfers = [transfer('order_eee', payout('setl_short', 79000, 0, 0), 79000)];

  const { body } = await post('settlements/import', 'bursar');
  assert.equal(body.matched, 0);
  assert.equal(body.unmatched, 1);
  assert.equal((await paymentRow(id.paymentE)).escrow_state, 'held');
});

test('a payout still being created is not recorded as processed', async () => {
  // 'created' means the money has not left. Calling it processed would
  // be a lie about money on a screen a bursar trusts.
  stub.transfers = [
    transfer('order_unseen', { ...payout('setl_pending', 10000), status: 'created' }, 10000),
  ];

  await post('settlements/import', 'bursar');
  const { rows } = await owner.query(
    "SELECT status FROM settlement WHERE provider_ref = 'setl_pending'",
  );
  assert.notEqual(rows[0].status, 'processed');
});

// ----------------------------------------------------------- permission

test('reading settlements needs only read', async () => {
  assert.equal((await get('settlements', 'clerk')).status, 200);
  assert.equal((await get('settlements/account', 'clerk')).status, 200);
});

test('importing needs approval', async () => {
  assert.equal((await post('settlements/import', 'clerk')).status, 403);
});

test('no token, nothing', async () => {
  assert.equal((await get('settlements', undefined)).status, 401);
  assert.equal((await put('settlements/account', undefined, { providerAccountRef: 'x' })).status, 401);
});

test('one settlement can be read on its own', async () => {
  const { status, body } = await get(`settlements/${id.settlement}`, 'bursar');
  assert.equal(status, 200);
  assert.equal(body.providerRef, 'setl_first');
  assert.equal(body.payments, 2);
});
