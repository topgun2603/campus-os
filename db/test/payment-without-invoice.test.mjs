import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A payment with no invoice behind it.
 *
 * Relaxing a NOT NULL on the money table is the kind of change that is
 * one line to write and expensive to get wrong, so the tests are about
 * what replaced the guarantee rather than about the nullability itself:
 * a payment still belongs to something, and an invoice's totals still
 * only count money that was actually against that invoice.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_payorphan_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;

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
});

test.after(async () => {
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
    `orph-${stamp}`,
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
  const student = s.rows[0].id;

  const m = await db.query(
    `INSERT INTO payment_mandate
       (tenant_id, branch_id, student_id, provider, provider_token_ref, max_amount_paise,
        starts_on, status)
     VALUES ($1, $2, $3, 'razorpay', $4, 5000000, current_date, 'active') RETURNING id`,
    [tenant, branch, student, `tok_${randomUUID().slice(0, 12)}`],
  );

  return { tenant, branch, student, mandate: m.rows[0].id, stamp };
}

async function invoice(s, head) {
  const i = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [s.tenant, s.branch, s.student, `INV-${s.stamp}-${head}`],
  );
  return i.rows[0].id;
}

const payment = (s, over = {}) =>
  db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, mandate_id, amount_paise, method, status, provider,
        idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'upi', $6, 'razorpay', $7) RETURNING id`,
    [
      s.tenant,
      s.branch,
      over.invoiceId ?? null,
      'mandateId' in over ? over.mandateId : s.mandate,
      over.amountPaise ?? 100,
      over.status ?? 'pending',
      over.key ?? `k-${randomUUID()}`,
    ],
  );

test('the registration rupee is a payment with no invoice', async () => {
  // The whole point of the change: a bank wants a real transaction
  // before it will hold a standing authorisation, and that rupee is
  // against the mandate rather than against a bill.
  const s = await school();
  const { rows } = await payment(s, { amountPaise: 100 });

  const got = await db.query('SELECT invoice_id, mandate_id FROM payment WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].invoice_id, null);
  assert.equal(got.rows[0].mandate_id, s.mandate);
});

test('a payment belongs to an invoice or to a mandate, never to neither', async () => {
  /*
   * What replaced the NOT NULL. Without it the relaxed column allows a
   * payment attached to nothing, which is money nobody can account for -
   * and this is the one table whose rows a parent can be shown.
   */
  const s = await school();
  await assert.rejects(
    payment(s, { mandateId: null }),
    /payment_belongs_to_something/,
  );
});

test('an invoice payment still needs no mandate', async () => {
  const s = await school();
  const bill = await invoice(s, 'ordinary');
  await payment(s, { invoiceId: bill, mandateId: null, amountPaise: 250000 });
});

test("a mandate payment with no invoice leaves every invoice's totals alone", async () => {
  /*
   * The trigger used to recompute `coalesce(NEW.invoice_id, OLD.invoice_id)`,
   * which with both null recomputed a null invoice. It matched no rows
   * and so did no harm, and "does no harm" is not the same as "says what
   * it means" - this is the assertion that keeps it honest.
   */
  const s = await school();
  const bill = await invoice(s, 'untouched');

  const head = await db.query(
    `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id`,
    [s.tenant],
  );
  await db.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Term 1', 250000)`,
    [s.tenant, bill, head.rows[0].id],
  );

  const before = await db.query('SELECT paid_paise, status FROM invoice WHERE id = $1', [bill]);

  // A succeeded payment against the mandate and no invoice. If the
  // trigger credited anything it would show up here.
  await payment(s, { status: 'succeeded', amountPaise: 100 });

  const after = await db.query('SELECT paid_paise, status FROM invoice WHERE id = $1', [bill]);
  assert.equal(Number(after.rows[0].paid_paise), Number(before.rows[0].paid_paise));
  assert.equal(after.rows[0].status, before.rows[0].status);
  assert.equal(Number(after.rows[0].paid_paise), 0);
});

test('an invoice payment still credits its invoice', async () => {
  // The other half: relaxing the column must not have broken the
  // ordinary path, which is almost all of the money.
  const s = await school();
  const bill = await invoice(s, 'credited');

  const head = await db.query(
    `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id`,
    [s.tenant],
  );
  await db.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Term 1', 250000)`,
    [s.tenant, bill, head.rows[0].id],
  );

  await payment(s, {
    invoiceId: bill,
    mandateId: null,
    amountPaise: 250000,
    status: 'succeeded',
  });

  const { rows } = await db.query('SELECT paid_paise, status FROM invoice WHERE id = $1', [bill]);
  assert.equal(Number(rows[0].paid_paise), 250000);
  assert.equal(rows[0].status, 'paid');
});

test('a mandate payment is found by the index that exists for it', async () => {
  // "Which rupees did we charge to set these families up", the query a
  // school runs when it refunds them.
  const s = await school();
  await payment(s, { amountPaise: 100 });
  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM payment WHERE tenant_id = $1 AND invoice_id IS NULL',
    [s.tenant],
  );
  assert.equal(rows[0].n, 1);
});
