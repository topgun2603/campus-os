import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A guardian pays their own child's invoice (S2-PAY-08), over HTTP, with the
 * presets the product ships rather than cells a test authored.
 *
 * POST /v1/finance/invoices/{invoiceId}/payments needs W on fee_payments, a
 * cell only the parent preset holds, and names the invoice as a row the guard
 * walks back to its child. So a parent opens a payment for their own child's
 * bill and for nobody else's - and a refusal is the guard's, before the
 * invoice is read, so nothing is written and the aggregator is never asked.
 *
 * What happens after the guard is the office's path, and every S2-PAY-05 rule
 * is checked again here as a parent meets it: one transfer of the whole amount
 * to the school's own linked account, nothing opened for a school that cannot
 * collect, and the pending row, the order and the audit event in one
 * transaction.
 *
 * Razorpay is a fake HTTP server on a loopback port, as in
 * payments-api.test.mjs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_feepay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
/** When set, the fake aggregator refuses to open orders. */
const aggregator = { refuse: false };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        sentOrders.push(sent);
        if (aggregator.refuse) {
          response.statusCode = 500;
          response.end(JSON.stringify({ error: { description: 'the aggregator is down' } }));
          return;
        }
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
  process.env.AUTHZ_MATRIX = MATRIX;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  school = await buildSchool('feepay-school', 'feepay.example');
  rival = await buildSchool('rival-feepay', 'rival-feepay.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('feepay-school', `${who.toLowerCase()}@feepay.example`);
  }
  token.rival = await signIn('rival-feepay', 'principal@rival-feepay.example');
  token.rivalMum = await signIn('rival-feepay', 'ashamum@rival-feepay.example');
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

/** The family's route: pay what is owed on one invoice. */
const pay = (who, invoiceId) => call(who, 'POST', `/v1/finance/invoices/${invoiceId}/payments`);
/** The office's route, unchanged by this item. */
const officeOrder = (who, invoiceId) => call(who, 'POST', '/v1/payments/orders', { invoiceId });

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

// ============================================================ the presets

test('the presets: only the parent holds fee_payments, and the office keeps its own cell', async () => {
  const { rows } = await owner.query(
    `SELECT r.key,
            max(p.level) FILTER (WHERE p.module = 'fee_payments') AS pays,
            max(p.level) FILTER (WHERE p.module = 'invoicing_payments') AS office
       FROM role r LEFT JOIN role_permission p ON p.role_id = r.id
      WHERE r.tenant_id = $1
      GROUP BY r.key ORDER BY r.key`,
    [school.tenantId],
  );
  assert.deepEqual(
    rows.filter((r) => r.pays).map((r) => `${r.key} ${r.pays}`),
    ['parent W'],
  );
  // Nobody lost the office's cell, and the parent did not gain it.
  const office = Object.fromEntries(rows.map((r) => [r.key, r.office]));
  assert.equal(office.accounts, 'W');
  assert.equal(office.principal, 'A');
  assert.equal(office.parent, 'R');
  assert.equal(office.pupil, null);
});

// ============================================================== a guardian

test('a parent pays their own child’s bill: the whole amount, to the school’s own account', async () => {
  const invoiceId = await school.invoice(school.students.asha, 1800000);
  const before = await written(school.tenantId);

  const { status, body } = await pay('ashaMum', invoiceId);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.amountPaise, 1800000, 'what is owed, computed by the server');
  assert.equal(body.currency, 'INR');
  assert.equal(body.keyId, 'rzp_test_key', 'the publishable key, never the secret');
  assert.ok(body.orderId.startsWith('order_'));

  // S2-PAY-05, as a parent meets it: one leg, the whole amount, to this
  // school's linked account, released on the ordinary cycle.
  const sent = sentOrders.at(-1);
  assert.equal(sent.amount, 1800000);
  assert.deepEqual(
    sent.transfers.map(({ account, amount, currency, on_hold }) => ({ account, amount, currency, on_hold })),
    [{ account: school.linkedAccount, amount: 1800000, currency: 'INR', on_hold: false }],
  );

  const { rows } = await owner.query(
    `SELECT invoice_id, amount_paise, status, provider, provider_ref, transfer_account_ref,
            xmin::text AS xmin
       FROM payment WHERE id = $1`,
    [body.paymentId],
  );
  const row = rows[0];
  assert.deepEqual(
    {
      invoice_id: row.invoice_id,
      amount_paise: Number(row.amount_paise),
      status: row.status,
      provider: row.provider,
      provider_ref: row.provider_ref,
      transfer_account_ref: row.transfer_account_ref,
    },
    {
      invoice_id: invoiceId,
      amount_paise: 1800000,
      status: 'pending',
      provider: 'razorpay',
      provider_ref: body.orderId,
      transfer_account_ref: school.linkedAccount,
    },
  );

  // Audited as the parent, in the same transaction that wrote the payment.
  const { rows: trail } = await owner.query(
    `SELECT actor_user_id, after, txid FROM audit_event
      WHERE entity_id = $1 AND action = 'payment.started'`,
    [body.paymentId],
  );
  assert.equal(trail.length, 1);
  assert.equal(trail[0].actor_user_id, school.people.ashaMum);
  assert.equal(trail[0].after.transferTo, school.linkedAccount);
  assert.equal(trail[0].after.invoiceId, invoiceId);
  assert.equal(
    BigInt(trail[0].txid) % 4294967296n,
    BigInt(row.xmin),
    'the audit event was written by the transaction that wrote the payment',
  );

  assert.deepEqual(await written(school.tenantId), {
    payments: before.payments + 1,
    // Two: the row opened, then the order written onto it - each in its own
    // short transaction, with the aggregator asked between them (S2-PAY-06).
    audited: before.audited + 2,
    aggregator: before.aggregator + 1,
  });

  // And the app's status check reads it back.
  const status2 = await call('ashaMum', 'GET', `/v1/payments/${body.paymentId}`);
  assert.equal(status2.status, 200);
  assert.equal(status2.body.status, 'pending');
});

test('a part-paid bill is paid for what is left, not what it was', async () => {
  const invoiceId = await school.invoice(school.students.asha, 1600000);
  await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key,
        receipt_no)
     VALUES ($1, $2, $3, 600000, 'cash', 'succeeded', now(), $4, $4)`,
    [school.tenantId, school.branchId, invoiceId, `counter:${invoiceId}`],
  );
  const { status, body } = await pay('ashaMum', invoiceId);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.amountPaise, 1000000);
  assert.equal(sentOrders.at(-1).transfers[0].amount, 1000000);
});

test('a second tap returns the order already open, not a second one', async () => {
  const invoiceId = await school.invoice(school.students.asha, 500000);
  await sameMinute();
  const first = await pay('ashaMum', invoiceId);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const before = await written(school.tenantId);

  const second = await pay('ashaMum', invoiceId);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.paymentId, first.body.paymentId);
  assert.equal(second.body.orderId, first.body.orderId, 'the checkout the phone already shows');
  assert.equal(second.body.amountPaise, 500000);

  const after = await written(school.tenantId);
  assert.equal(after.aggregator, before.aggregator, 'the aggregator was not asked again');
  assert.equal(after.payments, before.payments, 'no second row');

  // The row still names the first order, so a capture against it is found.
  const { rows } = await owner.query('SELECT provider_ref FROM payment WHERE id = $1', [
    first.body.paymentId,
  ]);
  assert.equal(rows[0].provider_ref, first.body.orderId);
  const { rows: trail } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE entity_id = $1 AND action = 'payment.start_replayed'",
    [first.body.paymentId],
  );
  assert.equal(trail[0].n, 1);
});

test('once the aggregator confirms it, the parent’s payment is the child’s receipt', async () => {
  const invoiceId = await school.invoice(school.students.asha, 250000);
  const opened = await pay('ashaMum', invoiceId);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));

  const raw = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().slice(0, 12)}`,
          order_id: opened.body.orderId,
          amount: 250000,
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });
  const hook = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(hook.status, 200, await hook.text());

  const bills = await call('ashaMum', 'GET', `/v1/finance/invoices?studentId=${school.students.asha}`);
  const bill = bills.body.find((i) => i.id === invoiceId);
  assert.equal(bill.status, 'paid');
  assert.equal(bill.owed.paise, 0);

  const receipts = await call('ashaMum', 'GET', `/v1/finance/receipts?studentId=${school.students.asha}`);
  const receipt = receipts.body.find((r) => r.id === opened.body.paymentId);
  assert.ok(receipt, 'the payment is listed as a receipt');
  assert.equal(receipt.status, 'succeeded');
  assert.equal(receipt.reference, opened.body.orderId);

  // A paid bill cannot be paid again.
  const again = await pay('ashaMum', invoiceId);
  assert.equal(again.status, 409);
});

test('a parent cannot pay, or even open an order for, another family’s bill', async () => {
  const vikrams = await school.invoice(school.students.vikram, 1500000);
  const before = await written(school.tenantId);

  const { status, body } = await pay('ashaMum', vikrams);
  assert.equal(status, 403, JSON.stringify(body));
  assert.equal(body.message, 'Not permitted for this student.');
  assert.equal(body.orderId, undefined, 'no checkout in a refusal');

  // An id that names no bill gets the same answer, so the route says nothing
  // about which bills exist; one that is not an id at all is malformed.
  const nobody = await pay('ashaMum', randomUUID());
  assert.equal(nobody.status, 403);
  assert.equal(nobody.body.message, 'Not permitted for this student.');
  assert.equal((await pay('ashaMum', 'not-an-id')).status, 400);

  // Not a row here, not an order at the aggregator, not an audit event.
  assert.deepEqual(await written(school.tenantId), before);

  // Vikram's father pays it.
  assert.equal((await pay('vikramDad', vikrams)).status, 201);
});

test('the office’s route is still the office’s: a parent is refused it, and nothing is written', async () => {
  const invoiceId = await school.invoice(school.students.asha, 400000);
  const before = await written(school.tenantId);
  const { status } = await officeOrder('ashaMum', invoiceId);
  assert.equal(status, 403);
  assert.deepEqual(await written(school.tenantId), before);

  // And the accounts office opens payments there as it did, with the transfer.
  const office = await officeOrder('accounts', invoiceId);
  assert.equal(office.status, 201, JSON.stringify(office.body));
  assert.equal(sentOrders.at(-1).transfers[0].account, school.linkedAccount);
});

// ===================================================== nobody else pays

test('a pupil, a class teacher and the office cannot use the family’s route', async () => {
  const invoiceId = await school.invoice(school.students.asha, 300000);
  const before = await written(school.tenantId);
  // The pupil reaches their own record and the class teacher their section,
  // but neither holds the cell; the office holds its own cell, not this one.
  for (const who of ['asha', 'teacherA', 'accounts', 'principal']) {
    const { status } = await pay(who, invoiceId);
    assert.equal(status, 403, who);
  }
  assert.deepEqual(await written(school.tenantId), before);
});

test('the cell is the rule: a school that takes it off the parent row stops parents, with no code change', async () => {
  const invoiceId = await school.invoice(school.students.asha, 350000);
  const before = await written(school.tenantId);
  await owner.query(`DELETE FROM role_permission WHERE role_id = $1 AND module = 'fee_payments'`, [
    school.roles.parent,
  ]);
  try {
    assert.equal((await pay('ashaMum', invoiceId)).status, 403);
    assert.deepEqual(await written(school.tenantId), before, 'and nothing is written');
  } finally {
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'fee_payments', 'W')`,
      [school.tenantId, school.roles.parent],
    );
  }
  const restored = await pay('ashaMum', invoiceId);
  assert.equal(restored.status, 201, JSON.stringify(restored.body));
});

// ================================================== bills that cannot be paid

test('a voided bill and a draft cannot be paid, and nothing is written', async () => {
  const voided = await school.invoice(school.students.asha, 200000);
  await owner.query("UPDATE invoice SET status = 'void', void_reason = 'Raised twice' WHERE id = $1", [
    voided,
  ]);
  const draft = await school.invoice(school.students.asha, 200000, 'draft');
  const before = await written(school.tenantId);

  assert.equal((await pay('ashaMum', voided)).status, 422);
  assert.equal((await pay('ashaMum', draft)).status, 422);
  assert.deepEqual(await written(school.tenantId), before);
});

test('a school that cannot collect opens nothing for a parent either', async () => {
  const invoiceId = await school.invoice(school.students.asha, 450000);
  await owner.query("UPDATE payout_account SET status = 'suspended' WHERE tenant_id = $1", [
    school.tenantId,
  ]);
  try {
    const before = await written(school.tenantId);
    const { status } = await pay('ashaMum', invoiceId);
    assert.equal(status, 422);
    assert.deepEqual(await written(school.tenantId), before, 'no row, no audit, no order asked for');
  } finally {
    await owner.query("UPDATE payout_account SET status = 'active' WHERE tenant_id = $1", [
      school.tenantId,
    ]);
  }
});

test('an order the aggregator refuses leaves a closed attempt behind, and nothing open', async () => {
  /*
   * The row is committed before the aggregator is asked (S2-PAY-06), so a
   * refusal cannot roll it back. It is closed instead - failed, with the
   * reason, audited - and holds nothing of the bill.
   */
  const invoiceId = await school.invoice(school.students.asha, 550000);
  const before = await written(school.tenantId);
  aggregator.refuse = true;
  let refused;
  try {
    refused = await pay('ashaMum', invoiceId);
  } finally {
    aggregator.refuse = false;
  }
  assert.equal(refused.status, 502, JSON.stringify(refused.body));
  assert.match(refused.body.message, /Nothing was charged/);

  const after = await written(school.tenantId);
  assert.equal(after.payments, before.payments + 1, 'the attempt is on record');
  assert.equal(after.audited, before.audited + 2, 'opened, and closed with the reason');
  assert.equal(after.aggregator, before.aggregator + 1, 'the aggregator was asked, and said no');
  const { rows } = await owner.query(
    `SELECT status, provider_ref FROM payment WHERE invoice_id = $1`,
    [invoiceId],
  );
  assert.deepEqual(
    rows.map((r) => ({ ...r })),
    [{ status: 'failed', provider_ref: null }],
    'closed, with no order anybody could pay',
  );

  // And the bill is whole again: paying it now is a fresh checkout for all of it.
  const again = await pay('ashaMum', invoiceId);
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.amountPaise, 550000);
});

// ========================================================== another school

test('another school’s parent holds the cell and still pays nothing here', async () => {
  const ours = await school.invoice(school.students.asha, 600000);
  const before = await written(school.tenantId);
  const rivalBefore = await written(rival.tenantId);

  // A guardian at the other school - of their own Asha - and its principal.
  for (const who of ['rivalMum', 'rival']) {
    const { status, body } = await pay(who, ours);
    assert.equal(status, 403, `${who}: ${JSON.stringify(body)}`);
  }
  assert.deepEqual(await written(school.tenantId), before);
  assert.equal((await written(rival.tenantId)).payments, rivalBefore.payments);

  // Their own child's bill is theirs, and its money goes to their school.
  const theirs = await rival.invoice(rival.students.asha, 700000);
  const { status, body } = await pay('rivalMum', theirs);
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(
    sentOrders.at(-1).transfers.map((t) => t.account),
    [rival.linkedAccount],
    'one school’s payment never names another school’s account',
  );
});
