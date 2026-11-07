import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A standing authorisation, and the notice before every debit under it.
 *
 * Two rules from NPCI shape this and both are worth a real database: a
 * debit above the authorised cap is refused by the payer's bank, and a
 * debit must be preceded by a notice. The second is the one that turns
 * a schedule into two rows and a gap, and these tests are mostly about
 * that gap staying describable.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_mandate_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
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
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `man-${stamp}`,
  ]);
  const tenant = t.rows[0].id;
  const b = await db.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const branch = b.rows[0].id;
  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
    [tenant, branch, `ADM-${stamp}`],
  );
  return { tenant, branch, student: s.rows[0].id, stamp };
}

const mandate = (s, over = {}) =>
  db.query(
    `INSERT INTO payment_mandate
       (tenant_id, branch_id, student_id, provider, provider_token_ref, max_amount_paise,
        frequency, starts_on, ends_on, status, ended_reason, payer_phone)
     VALUES ($1, $2, $3, 'razorpay', $4, $5, $6, current_date, $7, $8, $9, $10) RETURNING id`,
    [
      s.tenant,
      s.branch,
      s.student,
      over.token === undefined ? `tok_${randomUUID().slice(0, 12)}` : over.token,
      over.cap ?? 5000000,
      over.frequency ?? 'monthly',
      over.endsOn ?? null,
      over.status ?? 'active',
      over.endedReason ?? null,
      over.phone ?? '+919876543210',
    ],
  );

const debit = (s, mandateId, over = {}) =>
  db.query(
    `INSERT INTO mandate_debit
       (tenant_id, mandate_id, amount_paise, due_on, status, notified_at, payment_id, failure,
        idempotency_key)
     VALUES ($1, $2, $3, current_date + 7, $4, $5, $6, $7, $8) RETURNING id`,
    [
      s.tenant,
      mandateId,
      over.amount ?? 250000,
      over.status ?? 'scheduled',
      over.notifiedAt ?? null,
      over.paymentId ?? null,
      over.failure ?? null,
      over.key ?? `d-${randomUUID()}`,
    ],
  );

// ------------------------------------------------------------ the mandate

test('a mandate is a cap, a frequency and a window', async () => {
  const s = await school();
  const { rows } = await mandate(s, { cap: 5000000, frequency: 'monthly' });
  const got = await db.query(
    'SELECT max_amount_paise, frequency, status FROM payment_mandate WHERE id = $1',
    [rows[0].id],
  );
  assert.equal(Number(got.rows[0].max_amount_paise), 5000000);
  assert.equal(got.rows[0].frequency, 'monthly');
});

test('an active mandate has a token to charge against', async () => {
  /*
   * A registration that never completed has no token, and calling it
   * active would make every collection run fail at the last step -
   * after the parent had been notified.
   */
  const s = await school();
  await assert.rejects(
    mandate(s, { status: 'active', token: null }),
    /payment_mandate_active_has_a_token/,
  );
  // Pending without one is exactly right: that is a registration in flight.
  await mandate(s, { status: 'pending', token: null });
});

test('one token is one mandate', async () => {
  // Two rows sharing a token would be two schedules debiting the same
  // standing instruction, and the parent seeing twice what they agreed.
  const s = await school();
  await mandate(s, { token: 'tok_shared' });
  await assert.rejects(mandate(s, { token: 'tok_shared' }), /payment_mandate_token_unique/);
});

test('a mandate that ended says why', async () => {
  const s = await school();
  await assert.rejects(
    mandate(s, { status: 'revoked', endedReason: null }),
    /payment_mandate_ended_explained/,
  );
  await mandate(s, { status: 'revoked', endedReason: 'The family left the school.' });
});

test('a mandate cannot end before it starts, and need not end at all', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO payment_mandate
         (tenant_id, branch_id, student_id, provider, provider_token_ref, max_amount_paise,
          starts_on, ends_on, status)
       VALUES ($1, $2, $3, 'razorpay', 'tok_backwards', 100, current_date, current_date - 1, 'pending')`,
      [s.tenant, s.branch, s.student],
    ),
    /payment_mandate_ends_after_it_starts/,
  );
  // Open-ended is ordinary: a mandate runs until it is revoked.
  await mandate(s, { endsOn: null });
});

test('a cap of nothing is not a cap', async () => {
  const s = await school();
  await assert.rejects(mandate(s, { cap: 0 }), /payment_mandate_cap_positive/);
});

test('as_presented is a frequency, because irregular instalments are normal', async () => {
  // NPCI's own term. A school billing three uneven terms has no fixed
  // period, and forcing it to claim one would be a lie to the bank.
  const s = await school();
  await mandate(s, { frequency: 'as_presented' });
  await assert.rejects(mandate(s, { frequency: 'whenever' }), /payment_mandate_frequency_known/);
});

// -------------------------------------------------------------- the debit

test('a scheduled debit has not been notified and has taken nothing', async () => {
  const s = await school();
  const m = await mandate(s);
  const { rows } = await debit(s, m.rows[0].id);
  const got = await db.query(
    'SELECT status, notified_at, payment_id FROM mandate_debit WHERE id = $1',
    [rows[0].id],
  );
  assert.equal(got.rows[0].status, 'scheduled');
  assert.equal(got.rows[0].notified_at, null);
  assert.equal(got.rows[0].payment_id, null);
});

test('notified means there is a time, and scheduled means there is not', async () => {
  /*
   * The pair that makes the notice period checkable at all. With a
   * timestamp on the row, "was this notified before it was charged"
   * is a question the data answers months later.
   */
  const s = await school();
  const m = await mandate(s);
  await assert.rejects(
    debit(s, m.rows[0].id, { status: 'notified', notifiedAt: null }),
    /mandate_debit_notified_has_a_time/,
  );
  // A debit nobody has told anybody about must not claim it was.
  await assert.rejects(
    debit(s, m.rows[0].id, { status: 'scheduled', notifiedAt: new Date().toISOString() }),
    /mandate_debit_notified_has_a_time/,
  );
  await debit(s, m.rows[0].id, { status: 'notified', notifiedAt: new Date().toISOString() });
});

test('a debit that was notified and then failed keeps its notice', async () => {
  /*
   * 0020 wrote this as an equivalence and so forbade it: a notified
   * debit refused by the bank becomes 'failed' while still holding its
   * time, and the update was rejected. The way out the constraint left
   * was clearing `notified_at`, which throws away the evidence that the
   * payer was told - the one fact an AutoPay dispute turns on.
   *
   * The states a debit is written in were all legal. A state machine is
   * wrong in the transitions, which is where this was missed.
   */
  const s = await school();
  const m = await mandate(s);
  const { rows } = await debit(s, m.rows[0].id, {
    status: 'notified',
    notifiedAt: new Date().toISOString(),
  });

  await db.query(
    `UPDATE mandate_debit SET status = 'failed', failure = 'Insufficient balance' WHERE id = $1`,
    [rows[0].id],
  );

  const got = await db.query('SELECT status, notified_at FROM mandate_debit WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].status, 'failed');
  assert.ok(got.rows[0].notified_at, 'the notice time survives the failure');
});

test('a debit notified and then cancelled keeps its notice too', async () => {
  // The family revoked between the notice and the charge, which is the
  // window they use when they change their mind. They were still told.
  const s = await school();
  const m = await mandate(s);
  const { rows } = await debit(s, m.rows[0].id, {
    status: 'notified',
    notifiedAt: new Date().toISOString(),
  });

  await db.query(`UPDATE mandate_debit SET status = 'cancelled' WHERE id = $1`, [rows[0].id]);

  const got = await db.query('SELECT status, notified_at FROM mandate_debit WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].status, 'cancelled');
  assert.ok(got.rows[0].notified_at);
});

test('a debit cancelled before anybody was told has no notice to keep', async () => {
  // The other half: 'ended' does not mean 'was notified', and a row
  // must not grow a notice it never had.
  const s = await school();
  const m = await mandate(s);
  const { rows } = await debit(s, m.rows[0].id);
  await db.query(`UPDATE mandate_debit SET status = 'cancelled' WHERE id = $1`, [rows[0].id]);

  const got = await db.query('SELECT status, notified_at FROM mandate_debit WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].status, 'cancelled');
  assert.equal(got.rows[0].notified_at, null);
});

test('a debit cannot be charged without having been notified', async () => {
  // The whole rule, held by the constraint: 'charged' requires a
  // notified_at, so money cannot move on a row nobody was told about.
  const s = await school();
  const m = await mandate(s);
  await assert.rejects(
    debit(s, m.rows[0].id, { status: 'charged', notifiedAt: null, paymentId: null }),
    /mandate_debit_(notified_has_a_time|charged_has_a_payment)/,
  );
});

test('a charged debit points at the payment it became', async () => {
  const s = await school();
  const m = await mandate(s);

  const inv = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [s.tenant, s.branch, s.student, `INV-${s.stamp}`],
  );
  const pay = await db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, idempotency_key)
     VALUES ($1, $2, $3, 250000, 'upi', 'succeeded', 'razorpay', $4) RETURNING id`,
    [s.tenant, s.branch, inv.rows[0].id, `k-${s.stamp}`],
  );

  await assert.rejects(
    debit(s, m.rows[0].id, {
      status: 'charged',
      notifiedAt: new Date().toISOString(),
      paymentId: null,
    }),
    /mandate_debit_charged_has_a_payment/,
  );

  await debit(s, m.rows[0].id, {
    status: 'charged',
    notifiedAt: new Date().toISOString(),
    paymentId: pay.rows[0].id,
  });
});

test('the same collection run twice does not debit a family twice', async () => {
  // This one takes money, so it is the idempotency key that matters most.
  const s = await school();
  const m = await mandate(s);
  await debit(s, m.rows[0].id, { key: 'run:2026-04:student-1' });
  await assert.rejects(
    debit(s, m.rows[0].id, { key: 'run:2026-04:student-1' }),
    /mandate_debit_idempotency_unique/,
  );
});

test('a failed debit says why', async () => {
  const s = await school();
  const m = await mandate(s);
  await assert.rejects(debit(s, m.rows[0].id, { status: 'failed' }), /mandate_debit_failure_explained/);
  await debit(s, m.rows[0].id, { status: 'failed', failure: 'Insufficient balance' });
});

test('a mandate with debits against it cannot be deleted out from under them', async () => {
  const s = await school();
  const m = await mandate(s);
  await debit(s, m.rows[0].id);
  await assert.rejects(
    db.query('DELETE FROM payment_mandate WHERE id = $1', [m.rows[0].id]),
    /violates foreign key constraint/,
  );
});

// ---------------------------------------------------------- the payment link

test('a payment says whether it was taken automatically', async () => {
  /*
   * Asked of the payment, by a parent reading a receipt and a clerk
   * reading the day's collection - so it is a column there rather than
   * a join through the debit.
   */
  const s = await school();
  const m = await mandate(s);
  const inv = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [s.tenant, s.branch, s.student, `INV-auto-${s.stamp}`],
  );
  const { rows } = await db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider,
        idempotency_key, mandate_id)
     VALUES ($1, $2, $3, 250000, 'upi', 'succeeded', 'razorpay', $4, $5) RETURNING id`,
    [s.tenant, s.branch, inv.rows[0].id, `k-auto-${s.stamp}`, m.rows[0].id],
  );

  const got = await db.query('SELECT mandate_id FROM payment WHERE id = $1', [rows[0].id]);
  assert.equal(got.rows[0].mandate_id, m.rows[0].id);
});

test('a payment cannot borrow another school’s mandate', async () => {
  // The composite key carries the tenant through, which is the reason
  // payment needed UNIQUE (tenant_id, id) before anything could point
  // at it.
  const mine = await school();
  const theirs = await school();
  const m = await mandate(theirs);
  const inv = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [mine.tenant, mine.branch, mine.student, `INV-x-${mine.stamp}`],
  );
  await assert.rejects(
    db.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider,
          idempotency_key, mandate_id)
       VALUES ($1, $2, $3, 100, 'upi', 'pending', 'razorpay', $4, $5)`,
      [mine.tenant, mine.branch, inv.rows[0].id, `k-x-${mine.stamp}`, m.rows[0].id],
    ),
    /payment_mandate_fk/,
  );
});

// -------------------------------------------------------------------- RLS

test('the application cannot delete a mandate or a debit', async () => {
  /*
   * "Show me that you were allowed to take this" is the whole question
   * an AutoPay dispute asks, and a deleted authorisation is the one
   * answer that cannot be given. Revoking and cancelling are statuses.
   */
  const s = await school();
  const m = await mandate(s);
  const d = await debit(s, m.rows[0].id);

  /*
   * One transaction each. A refused statement aborts its transaction,
   * so a second attempt inside the same one fails with "transaction is
   * aborted" and would pass a looser assertion while proving nothing.
   */
  const refused = async (sql, id) => {
    await app.query('BEGIN');
    try {
      await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
      await assert.rejects(app.query(sql, [id]), /permission denied/);
    } finally {
      await app.query('ROLLBACK');
    }
  };

  await refused('DELETE FROM payment_mandate WHERE id = $1', m.rows[0].id);
  await refused('DELETE FROM mandate_debit WHERE id = $1', d.rows[0].id);
});

test('a school sees its own mandates and no other', async () => {
  const mine = await school();
  const theirs = await school();
  const a = await mandate(mine);
  await mandate(theirs);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
    const { rows } = await app.query('SELECT id, tenant_id FROM payment_mandate');
    assert.ok(rows.some((r) => r.id === a.rows[0].id), 'a school cannot see its own mandate');
    assert.ok(rows.every((r) => r.tenant_id === mine.tenant), 'another school leaked');
  } finally {
    await app.query('ROLLBACK');
  }
});
