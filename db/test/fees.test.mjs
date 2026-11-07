import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Fees, invoices, concessions and payments — tested for what the database
 * refuses, and for the one thing it insists on: that an invoice's totals are
 * the sum of its own rows.
 *
 * This is the first schema where being wrong costs a parent money rather than
 * costing a teacher time, so most of these are about arithmetic that cannot
 * drift and about waivers that cannot be untraceable.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_fees_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();

  const appUrl = new URL(url.toString());
  appUrl.username = 'campus_os_app';
  appUrl.password = 'campus_os_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
/** A school with a student, two fee heads and one issued invoice. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `school-${stamp}`,
  ]);
  const tenantId = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenantId, 'MAIN'],
  );
  const branchId = b.rows[0].id;

  const st = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, $3, 'Asha Menon') RETURNING id`,
    [tenantId, branchId, `ADM-${stamp}`],
  );
  const studentId = st.rows[0].id;

  const head = async (key, concessionable = true) => {
    const { rows } = await db.query(
      'INSERT INTO fee_head (tenant_id, key, name, concessionable) VALUES ($1, $2, $2, $3) RETURNING id',
      [tenantId, key, concessionable],
    );
    return rows[0].id;
  };
  const heads = {
    // Money the school owns and may waive.
    tuition: await head('tuition'),
    // Money the school collects for a board and must remit whole.
    board: await head('board_exam', false),
  };

  const clerk = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, 'Fatima Sheikh', `accounts-${stamp}@school.example`],
  );

  const inv = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', '2026-10-01', 'issued') RETURNING id`,
    [tenantId, branchId, studentId, `INV-${stamp}`],
  );

  return {
    tenantId,
    branchId,
    studentId,
    heads,
    clerkId: clerk.rows[0].id,
    invoiceId: inv.rows[0].id,
    stamp,
  };
}

const line = (s, headId, paise, description = 'Term 1') =>
  db.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, $4, $5)`,
    [s.tenantId, s.invoiceId, headId, description, paise],
  );

const concession = (s, headId, paise, over = {}) =>
  db.query(
    `INSERT INTO invoice_concession
       (tenant_id, invoice_id, fee_head_id, kind, amount_paise, reason, granted_by_user_id, granted_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      s.tenantId,
      s.invoiceId,
      headId,
      over.kind ?? 'sibling',
      paise,
      over.reason ?? 'Second child at this school',
      over.grantedBy === null ? null : (over.grantedBy ?? s.clerkId),
      over.label ?? 'Fatima Sheikh',
    ],
  );

const payment = (s, paise, over = {}) =>
  db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
        provider, provider_ref, paid_at, settled_at, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10, $11)`,
    [
      s.tenantId,
      s.branchId,
      s.invoiceId,
      paise,
      over.method ?? 'upi',
      over.status ?? 'succeeded',
      over.escrow ?? 'held',
      over.provider === null ? null : (over.provider ?? 'aggregator'),
      over.ref ?? `ref-${randomUUID()}`,
      over.settledAt ?? null,
      over.key ?? `pay-${randomUUID()}`,
    ],
  );

const invoice = async (s) => {
  const { rows } = await db.query(
    'SELECT gross_paise, concession_paise, net_paise, paid_paise, status FROM invoice WHERE id = $1',
    [s.invoiceId],
  );
  return rows[0];
};

async function rejects(promise, constraint) {
  await assert.rejects(
    () => promise,
    (e) => {
      assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}`);
      return true;
    },
  );
}

// ----------------------------------------------------------- the arithmetic

test('an invoice totals its own lines, without anybody adding them up', async () => {
  // A total somebody typed is a total that can disagree with the rows under
  // it, and the disagreement is discovered by a parent.
  const s = await school();
  await line(s, s.heads.tuition, 4500000);
  await line(s, s.heads.board, 120000);

  const i = await invoice(s);
  assert.equal(Number(i.gross_paise), 4620000);
  assert.equal(Number(i.net_paise), 4620000);
  assert.equal(i.status, 'issued');
});

test('a concession comes off the net and leaves the gross alone', async () => {
  // The school still charged it. What it did not do is collect it, and the two
  // are different facts on a fee report.
  const s = await school();
  await line(s, s.heads.tuition, 4500000);
  await concession(s, s.heads.tuition, 500000);

  const i = await invoice(s);
  assert.equal(Number(i.gross_paise), 4500000);
  assert.equal(Number(i.concession_paise), 500000);
  assert.equal(Number(i.net_paise), 4000000);
});

test('removing a line puts the total back', async () => {
  // Recomputed rather than adjusted: an adjustment is right until one is
  // missed, and then the ledger is quietly wrong with nothing to say when it
  // started.
  const s = await school();
  await line(s, s.heads.tuition, 4500000);
  await line(s, s.heads.board, 120000);
  await db.query('DELETE FROM invoice_line WHERE invoice_id = $1 AND fee_head_id = $2', [
    s.invoiceId,
    s.heads.board,
  ]);

  assert.equal(Number((await invoice(s)).gross_paise), 4500000);
});

test('a part payment says part paid, and the last one says paid', async () => {
  // Nobody sets the status by hand, so nobody can set it on a bill that is not
  // settled.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);

  await payment(s, 400000);
  let i = await invoice(s);
  assert.equal(Number(i.paid_paise), 400000);
  assert.equal(i.status, 'part_paid');

  await payment(s, 600000);
  i = await invoice(s);
  assert.equal(Number(i.paid_paise), 1000000);
  assert.equal(i.status, 'paid');
});

test('a pending payment is not money', async () => {
  // A gateway that has taken the request and not confirmed it has not paid
  // anybody, and an invoice that says otherwise stops a reminder going out.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await payment(s, 1000000, { status: 'pending' });

  const i = await invoice(s);
  assert.equal(Number(i.paid_paise), 0);
  assert.equal(i.status, 'issued');
});

test('a failed payment is not money either', async () => {
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await payment(s, 1000000, { status: 'failed' });
  assert.equal((await invoice(s)).status, 'issued');
});

test('a bill fully waived is paid without anybody paying', async () => {
  // A hundred per cent concession leaves nothing to collect, and an invoice
  // that sat at "issued" forever would chase a parent for zero rupees.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await concession(s, s.heads.tuition, 1000000);

  const i = await invoice(s);
  assert.equal(Number(i.net_paise), 0);
  assert.equal(i.status, 'paid');
});

test('a voided invoice stays voided whatever arrives', async () => {
  // Its status is a decision somebody made, not arithmetic.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await db.query(
    "UPDATE invoice SET status = 'void', void_reason = 'Raised against the wrong child' WHERE id = $1",
    [s.invoiceId],
  );
  await payment(s, 1000000);

  assert.equal((await invoice(s)).status, 'void');
});

// ------------------------------------------------------------ the refusals

test('a bill cannot be voided without saying why', async () => {
  // The one row an auditor asks about.
  const s = await school();
  await rejects(
    db.query("UPDATE invoice SET status = 'void' WHERE id = $1", [s.invoiceId]),
    'invoice_void_has_a_reason',
  );
});

test('a concession cannot exceed the bill', async () => {
  // Money the school never charged is not money it can waive.
  const s = await school();
  await line(s, s.heads.tuition, 100000);
  await rejects(concession(s, s.heads.tuition, 500000), 'invoice_concession_within_gross');
});

test('money the school does not own cannot be waived', async () => {
  // A board examination fee waived by a clerk is money the school still has to
  // remit.
  const s = await school();
  await line(s, s.heads.board, 120000);
  await assert.rejects(() => concession(s, s.heads.board, 50000), /may not be waived/);
});

test('a waiver must name who granted it and why', async () => {
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await rejects(concession(s, s.heads.tuition, 1000, { reason: '   ' }), 'invoice_concession_reason_present');
  await rejects(concession(s, s.heads.tuition, 1000, { label: '' }), 'invoice_concession_granter_named');
});

test('a waiver outlives the person who granted it', async () => {
  // The head who approved it leaves; the authorisation does not.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await concession(s, s.heads.tuition, 100000);
  await db.query('DELETE FROM app_user WHERE id = $1', [s.clerkId]);

  const { rows } = await db.query(
    'SELECT granted_by_user_id, granted_by_label FROM invoice_concession WHERE invoice_id = $1',
    [s.invoiceId],
  );
  assert.equal(rows[0].granted_by_user_id, null);
  assert.equal(rows[0].granted_by_label, 'Fatima Sheikh');
});

test('a student is not billed twice for the same instalment', async () => {
  // The classic duplicate, and it arrives when a fee run is triggered twice.
  const s = await school();
  await rejects(
    db.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on)
       VALUES ($1, $2, $3, $4, '2026-27', '2026-10-01')`,
      [s.tenantId, s.branchId, s.studentId, `INV-second-${s.stamp}`],
    ),
    'invoice_one_per_instalment',
  );
});

test('the same payment posted twice is refused', async () => {
  // A parent's money counted twice. Same rule as attendance: the caller names
  // the attempt, and a replay is not a second payment.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await payment(s, 500000, { key: 'once' });
  await rejects(payment(s, 500000, { key: 'once' }), 'payment_idempotency_unique');
});

test('the same gateway reference cannot arrive twice', async () => {
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await payment(s, 500000, { ref: 'txn_1' });
  await rejects(payment(s, 500000, { ref: 'txn_1' }), 'payment_provider_ref_unique');
});

test('a negative or zero payment is not a payment', async () => {
  const s = await school();
  await rejects(payment(s, 0), 'payment_amount_positive');
  await rejects(payment(s, -100), 'payment_amount_positive');
});

test('a gateway payment names its gateway; cash does not need one', async () => {
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await rejects(payment(s, 100, { provider: null }), 'payment_gateway_names_provider');
  // The office still takes cash, and a ledger that only models the gateway is
  // one the office keeps a second copy of on paper.
  await payment(s, 100, { method: 'cash', provider: null });
  assert.equal(Number((await invoice(s)).paid_paise), 100);
});

// --------------------------------------------------------------- the escrow

test('settled money has a settlement date, and held money has none', async () => {
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await rejects(
    payment(s, 100, { escrow: 'settled', settledAt: null }),
    'payment_settled_has_a_date',
  );
  await rejects(
    payment(s, 100, { escrow: 'held', settledAt: new Date().toISOString() }),
    'payment_settled_has_a_date',
  );
});

test('money that never arrived cannot settle', async () => {
  const s = await school();
  await rejects(
    payment(s, 100, { status: 'pending', escrow: 'settled', settledAt: new Date().toISOString() }),
    'payment_only_succeeded_settles',
  );
});

test('an escrow state nobody defined is refused', async () => {
  const s = await school();
  await rejects(payment(s, 100, { escrow: 'with_the_platform' }), 'payment_escrow_state_known');
});

// ---------------------------------------------------- isolation and grants

test("one school cannot bill another school's student", async () => {
  const a = await school();
  const b = await school();
  await rejects(
    db.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on)
       VALUES ($1, $2, $3, 'INV-X', '2026-27', '2026-10-01')`,
      [a.tenantId, a.branchId, b.studentId],
    ),
    'invoice_student_same_tenant',
  );
});

test("one school cannot read another school's ledger", async () => {
  const a = await school();
  const b = await school();
  await line(a, a.heads.tuition, 1000000);
  await line(b, b.heads.tuition, 2000000);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', a.tenantId]);
    const { rows } = await app.query('SELECT tenant_id FROM invoice');
    assert.ok(rows.length > 0, 'the policy hid the school its own invoices');
    for (const row of rows) assert.equal(row.tenant_id, a.tenantId);
  } finally {
    await app.query('ROLLBACK');
  }
});

test('the application cannot delete a payment', async () => {
  // Money that arrived is a fact; money that arrived wrongly is refunded,
  // which is another fact. Deleting the row leaves a reconciliation that does
  // not balance and nothing to say why.
  const s = await school();
  await line(s, s.heads.tuition, 1000000);
  await payment(s, 100000);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenantId]);
    await assert.rejects(
      () => app.query('DELETE FROM payment WHERE tenant_id = $1', [s.tenantId]),
      /permission denied/i,
    );
  } finally {
    await app.query('ROLLBACK');
  }
});

// ------------------------------------------------------------- the structure

test('a fee head key is unique in a school and reusable across schools', async () => {
  const a = await school();
  const b = await school();
  await rejects(
    db.query('INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, $2, $2)', [
      a.tenantId,
      'tuition',
    ]),
    'fee_head_key_unique',
  );
  // The same word in another school is another school's business.
  await db.query('INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, $2, $2)', [
    b.tenantId,
    'hostel',
  ]);
});

test('a structure charges a head once per instalment', async () => {
  const s = await school();
  const { rows } = await db.query(
    `INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name)
     VALUES ($1, $2, '2026-27', 'Grade 8 standard') RETURNING id`,
    [s.tenantId, s.branchId],
  );
  const structureId = rows[0].id;

  const add = () =>
    db.query(
      `INSERT INTO fee_structure_line (tenant_id, structure_id, fee_head_id, instalment_no, amount_paise)
       VALUES ($1, $2, $3, 1, 4500000)`,
      [s.tenantId, structureId, s.heads.tuition],
    );
  await add();
  await rejects(add(), 'fee_structure_line_one_per_head');
});

test('a school cannot bill twelve times a year and then some', async () => {
  const s = await school();
  await rejects(
    db.query(
      `INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name, instalments)
       VALUES ($1, $2, '2026-27', 'Weekly', 52)`,
      [s.tenantId, s.branchId],
    ),
    'fee_structure_instalments_sane',
  );
});
