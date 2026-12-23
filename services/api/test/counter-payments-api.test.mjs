import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-60: the office records money taken at the counter - cash, a cheque,
 * a bank transfer straight to the school - against one bill, and is given the
 * next receipt number from the campus's series (S4-API-136).
 *
 * Over HTTP with the shipped presets: the accounts clerk holds W on
 * invoicing_payments for one campus; a parent and a teacher do not.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_counter_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let school;
let rival;
const token = {};

test.before(async () => {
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
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = 'http://127.0.0.1:9';

  school = await buildSchool('counter-school', 'counter.example');
  rival = await buildSchool('rival-counter', 'rival-counter.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('counter-school', `${who.toLowerCase()}@counter.example`);
  }
  token.rival = await signIn('rival-counter', 'accounts@rival-counter.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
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
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: response.status, body: parsed };
}

const record = (who, invoiceId, body) =>
  call(who, 'POST', `/v1/finance/invoices/${invoiceId}/counter-payments`, {
    idempotencyKey: randomUUID(),
    ...body,
  });

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() + 330 * 60_000 - n * 86_400_000).toISOString().slice(0, 10);

async function invoiceRow(id) {
  const { rows } = await owner.query('SELECT status, net_paise, paid_paise FROM invoice WHERE id = $1', [id]);
  return rows[0];
}
async function counts(tenantId) {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*)::int FROM payment WHERE tenant_id = $1) AS payments,
            (SELECT count(*)::int FROM audit_event WHERE tenant_id = $1 AND action = 'payment.recorded') AS audited`,
    [tenantId],
  );
  return rows[0];
}

/**
 *   principal   the school, no campus
 *   accounts    the accounts preset on MAIN
 *   teacher     class teacher on MAIN
 *   mum         parent of Asha
 * and a second campus, NORTH, with its own pupil and bill.
 */
async function buildSchool(slug, domain) {
  const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
  const branch = async (code) =>
    (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code])).rows[0].id;
  const branchId = await branch('MAIN');
  const northId = await branch('NORTH');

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
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const user = async (key) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    accounts: await user('accounts'),
    teacher: await user('teacher'),
    mum: await user('mum'),
  };

  const classId = (
    await owner.query(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id",
      [tenantId, branchId, YEAR],
    )
  ).rows[0].id;
  const sectionId = (
    await owner.query(
      "INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'A', $3) RETURNING id",
      [tenantId, classId, people.teacher],
    )
  ).rows[0].id;
  const student = async (name, adm, branchOf, section) =>
    (
      await owner.query(
        'INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [tenantId, branchOf, adm, name, section],
      )
    ).rows[0].id;
  const asha = await student('Asha Menon', 'ADM-1', branchId, sectionId);
  const ravi = await student('Ravi Kumar', 'ADM-2', northId, null);
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, asha, people.mum],
  );

  const grant = (userId, roleId, branchOf, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      tenantId, userId, roleId, branchOf, scope,
    ]);
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.teacher, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.mum, roles.parent, branchId, { own_children: true });

  const feeHead = (
    await owner.query("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id", [tenantId])
  ).rows[0].id;
  let n = 0;
  const prefix = slug.slice(0, 3).toUpperCase();
  const invoice = async (paise, { status = 'issued', studentId = asha, branchOf = branchId } = {}) => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status, void_reason)
       VALUES ($1, $2, $3, $4, $5, $7, current_date + 7, $6, CASE WHEN $6 = 'void' THEN 'Raised in error' END) RETURNING id`,
      [tenantId, branchOf, studentId, `${prefix}-${n}`, YEAR, status, n],
    );
    await owner.query(
      "INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise) VALUES ($1, $2, $3, 'Tuition', $4)",
      [tenantId, rows[0].id, feeHead, paise],
    );
    return rows[0].id;
  };
  const northBill = () => invoice(500000, { studentId: ravi, branchOf: northId });
  return { tenantId, branchId, northId, people, invoice, northBill };
}

// ============================================================ recording

test('cash at the counter: credited, numbered from the campus series, settled, and audited', async () => {
  const bill = await school.invoice(1000000);
  const { status, body } = await record('accounts', bill, { amountPaise: 400000, method: 'cash' });
  assert.equal(status, 201, JSON.stringify(body));
  assert.match(body.receiptNo, /^RCT-MAIN\/\d{4}\/00001$/);
  assert.equal(body.amountPaise, 400000);
  assert.equal(body.paidOn, today());
  assert.equal(body.replayed, false);
  assert.deepEqual(body.invoice, { id: bill, number: body.invoice.number, status: 'part_paid', outstandingPaise: 600000 });

  const inv = await invoiceRow(bill);
  assert.equal(Number(inv.paid_paise), 400000);

  const { rows } = await owner.query(
    'SELECT status, escrow_state, provider, settled_at IS NOT NULL AS settled, receipt_no FROM payment WHERE id = $1',
    [body.paymentId],
  );
  assert.deepEqual(rows[0], { status: 'succeeded', escrow_state: 'settled', provider: null, settled: true, receipt_no: body.receiptNo });

  const audit = await owner.query(
    "SELECT summary, after, actor_user_id FROM audit_event WHERE entity_id = $1 AND action = 'payment.recorded'",
    [body.paymentId],
  );
  assert.equal(audit.rows.length, 1);
  assert.match(audit.rows[0].summary, /₹4,000 by cash .* receipt RCT-MAIN/);
  assert.equal(audit.rows[0].actor_user_id, school.people.accounts);
});

test('a cheque carries its number and bank onto the receipt, and a transfer its UTR', async () => {
  const bill = await school.invoice(1000000);
  const cheque = await record('accounts', bill, { amountPaise: 300000, method: 'cheque', chequeNo: '004512', bank: 'State Bank of India, Ooty' });
  assert.equal(cheque.status, 201, JSON.stringify(cheque.body));
  const transfer = await record('accounts', bill, { amountPaise: 700000, method: 'bank_transfer', reference: 'sbin226123456789' });
  assert.equal(transfer.status, 201, JSON.stringify(transfer.body));
  assert.equal(transfer.body.invoice.status, 'paid');
  assert.equal(transfer.body.invoice.outstandingPaise, 0);

  const { rows } = await owner.query('SELECT id, provider_ref FROM payment WHERE id = ANY($1) ORDER BY receipt_no', [
    [cheque.body.paymentId, transfer.body.paymentId],
  ]);
  assert.deepEqual(rows.map((r) => r.provider_ref), ['Cheque 004512, State Bank of India, Ooty', 'SBIN226123456789']);

  // The printed receipt says so.
  const paper = await call('accounts', 'GET', `/v1/finance/payments/${cheque.body.paymentId}/receipt`);
  assert.equal(paper.status, 200);
  assert.match(String(paper.body), /Cheque 004512, State Bank of India, Ooty/);
  assert.match(String(paper.body), new RegExp(cheque.body.receiptNo.replaceAll('/', '\\/')));
});

test('an earlier day is recorded on that day; a future day or one over a year ago is refused', async () => {
  const bill = await school.invoice(1000000);
  const earlier = await record('accounts', bill, { amountPaise: 100000, method: 'cash', paidOn: daysAgo(3) });
  assert.equal(earlier.status, 201, JSON.stringify(earlier.body));
  assert.equal(earlier.body.paidOn, daysAgo(3));
  const { rows } = await owner.query(
    "SELECT (paid_at AT TIME ZONE 'Asia/Kolkata')::date::text AS day FROM payment WHERE id = $1",
    [earlier.body.paymentId],
  );
  assert.equal(rows[0].day, daysAgo(3));

  const before = await counts(school.tenantId);
  assert.equal((await record('accounts', bill, { amountPaise: 100000, method: 'cash', paidOn: daysAgo(-2) })).status, 422);
  assert.equal((await record('accounts', bill, { amountPaise: 100000, method: 'cash', paidOn: daysAgo(400) })).status, 422);
  assert.equal((await record('accounts', bill, { amountPaise: 100000, method: 'cash', paidOn: '2026-02-30' })).status, 422);
  assert.deepEqual(await counts(school.tenantId), before);
});

test('more than is owed, a paid bill, a voided or draft bill: refused, nothing written', async () => {
  const bill = await school.invoice(500000);
  const before = await counts(school.tenantId);
  const over = await record('accounts', bill, { amountPaise: 500100, method: 'cash' });
  assert.equal(over.status, 422);
  assert.match(over.body.message, /more than the ₹5,000 outstanding/);
  assert.equal((await record('accounts', await school.invoice(500000, { status: 'void' }), { amountPaise: 100, method: 'cash' })).status, 422);
  assert.equal((await record('accounts', await school.invoice(500000, { status: 'draft' }), { amountPaise: 100, method: 'cash' })).status, 422);
  assert.deepEqual(await counts(school.tenantId), before);

  assert.equal((await record('accounts', bill, { amountPaise: 500000, method: 'cash' })).status, 201);
  assert.equal((await record('accounts', bill, { amountPaise: 100, method: 'cash' })).status, 409);
});

test('the details a method needs are asked for', async () => {
  const bill = await school.invoice(500000);
  for (const body of [
    { amountPaise: 100000, method: 'cheque', bank: 'SBI' },
    { amountPaise: 100000, method: 'cheque', chequeNo: '12', bank: 'SBI' },
    { amountPaise: 100000, method: 'cheque', chequeNo: '123456' },
    { amountPaise: 100000, method: 'bank_transfer' },
    { amountPaise: 100000, method: 'upi' },
    { amountPaise: 50, method: 'cash' },
    { amountPaise: 100000, method: 'cash', idempotencyKey: 'not-a-uuid' },
  ]) {
    const { status } = await record('accounts', bill, body);
    assert.equal(status, 400, JSON.stringify(body));
  }
});

test('the same key twice records one payment, and a key reused for another payment is refused', async () => {
  const bill = await school.invoice(800000);
  const idempotencyKey = randomUUID();
  const first = await record('accounts', bill, { amountPaise: 200000, method: 'cash', idempotencyKey });
  const again = await record('accounts', bill, { amountPaise: 200000, method: 'cash', idempotencyKey });
  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.paymentId, first.body.paymentId);
  assert.equal(again.body.receiptNo, first.body.receiptNo);
  assert.equal(Number((await invoiceRow(bill)).paid_paise), 200000);

  const other = await record('accounts', bill, { amountPaise: 300000, method: 'cash', idempotencyKey });
  assert.equal(other.status, 409);
});

test('two clerks on one bill at once never take more than it owes', async () => {
  const bill = await school.invoice(300000);
  const both = await Promise.all([
    record('accounts', bill, { amountPaise: 200000, method: 'cash' }),
    record('principal', bill, { amountPaise: 200000, method: 'cash' }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 422]);
  assert.equal(Number((await invoiceRow(bill)).paid_paise), 200000);
});

// ============================================================ who may

test('a parent, a teacher and nobody signed in record nothing', async () => {
  const bill = await school.invoice(500000);
  const before = await counts(school.tenantId);
  assert.equal((await record('mum', bill, { amountPaise: 100000, method: 'cash' })).status, 403);
  assert.equal((await record('teacher', bill, { amountPaise: 100000, method: 'cash' })).status, 403);
  assert.equal((await record(null, bill, { amountPaise: 100000, method: 'cash' })).status, 401);
  assert.deepEqual(await counts(school.tenantId), before);
});

test('a clerk on one campus cannot record on another campus’s bill; the principal can', async () => {
  const north = await school.northBill();
  const refused = await record('accounts', north, { amountPaise: 100000, method: 'cash' });
  assert.equal(refused.status, 403);
  const done = await record('principal', north, { amountPaise: 100000, method: 'cash' });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  // The other campus's own series.
  assert.match(done.body.receiptNo, /^RCT-NORTH\/\d{4}\/00001$/);
});

test('another school’s bill is refused as if it did not exist, and nothing is written there', async () => {
  const theirs = await rival.invoice(500000);
  const before = await counts(rival.tenantId);
  const theirsToMe = await record('accounts', theirs, { amountPaise: 100000, method: 'cash' });
  const nothing = await record('accounts', randomUUID(), { amountPaise: 100000, method: 'cash' });
  assert.equal(theirsToMe.status, 403);
  assert.equal(nothing.status, 403);
  assert.deepEqual(await counts(rival.tenantId), before);
  // And their clerk sees none of this school's receipts.
  const mine = await school.invoice(500000);
  const paid = await record('accounts', mine, { amountPaise: 100000, method: 'cash' });
  assert.equal((await call('rival', 'GET', `/v1/finance/payments/${paid.body.paymentId}/receipt`)).status, 403);
});

test('counter money is collection, not escrow: the settlements summary leaves it out', async () => {
  const before = await call('principal', 'GET', '/v1/finance/settlements');
  assert.equal(before.status, 200, JSON.stringify(before.body));
  await record('principal', await school.invoice(500000), { amountPaise: 500000, method: 'cash' });
  const after = await call('principal', 'GET', '/v1/finance/settlements');
  assert.deepEqual(after.body, before.body);
});

// ============================================================ a cheque that bounces (S4-API-140)

const bounce = (who, paymentId, body) => call(who, 'POST', `/v1/finance/payments/${paymentId}/bounce`, body);

test('S4-API-140: a bounced cheque takes its credit back, keeps its receipt number, and is audited', async () => {
  const bill = await school.invoice(1000000);
  const cheque = await record('accounts', bill, { amountPaise: 600000, method: 'cheque', chequeNo: '778899', bank: 'Canara Bank', paidOn: daysAgo(5) });
  assert.equal(cheque.status, 201);
  assert.equal(cheque.body.invoice.outstandingPaise, 400000);

  const { status, body } = await bounce('accounts', cheque.body.paymentId, { reason: 'Insufficient funds', returnedOn: daysAgo(2) });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.receiptNo, cheque.body.receiptNo);
  assert.equal(body.returnedOn, daysAgo(2));
  assert.equal(body.invoice.outstandingPaise, 1000000);

  const { rows } = await owner.query('SELECT status, receipt_no, provider_payload FROM payment WHERE id = $1', [cheque.body.paymentId]);
  assert.equal(rows[0].status, 'failed');
  assert.equal(rows[0].receipt_no, cheque.body.receiptNo);
  assert.deepEqual(rows[0].provider_payload.bounce, { reason: 'Insufficient funds', returnedOn: daysAgo(2) });
  assert.equal(Number((await invoiceRow(bill)).paid_paise), 0);

  const audit = await owner.query(
    "SELECT summary, actor_user_id FROM audit_event WHERE entity_id = $1 AND action = 'payment.bounced'",
    [cheque.body.paymentId],
  );
  assert.equal(audit.rows.length, 1);
  assert.match(audit.rows[0].summary, /₹6,000 returned by the bank.*Insufficient funds/);

  // Not a receipt any more, but still on the bill's printed history, struck through.
  assert.equal((await call('accounts', 'GET', `/v1/finance/payments/${cheque.body.paymentId}/receipt`)).status, 404);
  const paper = await call('accounts', 'GET', `/v1/finance/invoices/${bill}/document`);
  assert.equal(paper.status, 200);
  assert.match(String(paper.body), /Returned by the bank, not counted/);
  assert.match(String(paper.body), new RegExp(cheque.body.receiptNo.replaceAll('/', '\\/')));

  // Marked twice is refused; the next receipt is the next number, not the bounced one's.
  assert.equal((await bounce('accounts', cheque.body.paymentId, { reason: 'Again' })).status, 409);
  const next = await record('accounts', bill, { amountPaise: 600000, method: 'cash' });
  assert.notEqual(next.body.receiptNo, cheque.body.receiptNo);
});

test('only a counter cheque can bounce, with a reason, and not before it was handed in', async () => {
  const bill = await school.invoice(1000000);
  const cash = await record('accounts', bill, { amountPaise: 100000, method: 'cash' });
  assert.equal((await bounce('accounts', cash.body.paymentId, { reason: 'No' })).status, 422);

  const cheque = await record('accounts', bill, { amountPaise: 100000, method: 'cheque', chequeNo: '123456', bank: 'SBI', paidOn: daysAgo(1) });
  assert.equal((await bounce('accounts', cheque.body.paymentId, { reason: '   ' })).status, 400);
  assert.equal((await bounce('accounts', cheque.body.paymentId, { reason: 'Signature differs', returnedOn: daysAgo(3) })).status, 422);
  assert.equal((await bounce('accounts', cheque.body.paymentId, { reason: 'Signature differs', returnedOn: daysAgo(-1) })).status, 422);
  assert.equal((await invoiceRow(bill)).paid_paise, '200000');
});

test('a parent, a teacher, another campus’s clerk and another school cannot mark a cheque returned', async () => {
  const bill = await school.invoice(1000000);
  const cheque = await record('accounts', bill, { amountPaise: 100000, method: 'cheque', chequeNo: '654321', bank: 'SBI' });
  for (const who of ['mum', 'teacher', 'rival']) {
    assert.equal((await bounce(who, cheque.body.paymentId, { reason: 'Insufficient funds' })).status, 403, who);
  }
  const north = await school.northBill();
  const northCheque = await record('principal', north, { amountPaise: 100000, method: 'cheque', chequeNo: '111222', bank: 'SBI' });
  assert.equal((await bounce('accounts', northCheque.body.paymentId, { reason: 'Insufficient funds' })).status, 403);
  assert.equal((await bounce('accounts', randomUUID(), { reason: 'Insufficient funds' })).status, 403);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM payment WHERE id = ANY($1) AND status = $2', [
    [cheque.body.paymentId, northCheque.body.paymentId], 'succeeded',
  ]);
  assert.equal(rows[0].n, 2);
});
