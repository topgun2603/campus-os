import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * 0053: every order names the school it pays, and one linked account is
 * one school's.
 *
 * The service refuses to open an order without a destination and puts the
 * school's linked account on every order (S2-PAY-05). These are the floors
 * under that: the shapes the database itself will not hold, whatever a
 * future caller forgets.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_route_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
    `route-${stamp}`,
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
  const i = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [tenant, branch, s.rows[0].id, `INV-${stamp}`],
  );
  return { tenant, branch, invoice: i.rows[0].id, stamp };
}

/** Runs `fn` as the application role inside one school's tenant. */
async function asSchool(tenant, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

const payment = (s, { orderRef = null, account = null, transferRef = null } = {}) =>
  db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, provider_ref,
        idempotency_key, transfer_account_ref, transfer_ref)
     VALUES ($1, $2, $3, 100000, 'upi', 'pending', 'razorpay', $4, $5, $6, $7) RETURNING id`,
    [s.tenant, s.branch, s.invoice, orderRef, `k-${randomUUID()}`, account, transferRef],
  );

// ---------------------------------------------------- an order names its school

test('an aggregator order with no destination is refused', async () => {
  const s = await school();
  await assert.rejects(
    payment(s, { orderRef: `order_${s.stamp}` }),
    /payment_order_names_its_school/,
  );
});

test('an order naming the school’s account is accepted', async () => {
  const s = await school();
  const { rows } = await payment(s, { orderRef: `order_ok_${s.stamp}`, account: 'acc_ok' });
  assert.equal(rows.length, 1);
});

test('the pending row written before the order exists is not constrained', async () => {
  // The service writes the row, then asks the aggregator; until then there
  // is no order and so nothing yet to name a destination for.
  const s = await school();
  const { rows } = await payment(s);
  assert.equal(rows.length, 1);
});

test('nor are payments that never went through the aggregator', async () => {
  const s = await school();
  const { rows } = await db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, provider_ref,
        idempotency_key)
     VALUES ($1, $2, $3, 5000, 'cash', 'pending', 'counter', 'receipt-17', $4) RETURNING id`,
    [s.tenant, s.branch, s.invoice, `k-${randomUUID()}`],
  );
  assert.equal(rows.length, 1);
});

test('a blank destination or transfer id is not a destination', async () => {
  const s = await school();
  await assert.rejects(
    payment(s, { orderRef: `order_blank_${s.stamp}`, account: '   ' }),
    /payment_transfer_refs_present/,
  );
  await assert.rejects(
    payment(s, { orderRef: `order_blank2_${s.stamp}`, account: 'acc_x', transferRef: ' ' }),
    /payment_transfer_refs_present/,
  );
});

test('one transfer is one payment', async () => {
  const s = await school();
  await payment(s, { orderRef: `order_t1_${s.stamp}`, account: 'acc_t', transferRef: 'trf_once' });
  await assert.rejects(
    payment(s, { orderRef: `order_t2_${s.stamp}`, account: 'acc_t', transferRef: 'trf_once' }),
    /payment_transfer_ref_key/,
  );
});

// ------------------------------------------------ one account, one school

test('a second school cannot record a linked account another school holds', async () => {
  /*
   * As the application role, inside the second school's tenant: it cannot
   * see the first school's row, and is refused anyway. Row level security
   * hides rows; it does not make a bank account two schools'.
   */
  const first = await school();
  const second = await school();
  await asSchool(first.tenant, () =>
    app.query(
      `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
       VALUES ($1, 'razorpay', 'acc_shared_attempt', 'active', 'activated', 'acc_shared_attempt', now())`,
      [first.tenant],
    ),
  );
  // Rolled back above, so write it for real as the owner.
  await db.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', 'acc_shared', 'active', 'activated', 'acc_shared', now())`,
    [first.tenant],
  );

  await asSchool(second.tenant, async () => {
    const visible = await app.query('SELECT provider_account_ref FROM payout_account');
    assert.equal(visible.rows.length, 0, 'the second school can see the first school’s account');
    await assert.rejects(
      app.query(
        `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
         VALUES ($1, 'razorpay', 'acc_shared', 'active', 'activated', 'acc_shared', now())`,
        [second.tenant],
      ),
      /payout_account_ref_one_school/,
    );
  });
});

test('a school changing its account to another school’s is refused too', async () => {
  const first = await school();
  const second = await school();
  await db.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now()), ($3, 'razorpay', $4, 'active', 'activated', $4, now())`,
    [first.tenant, `acc_first_${first.stamp}`, second.tenant, `acc_second_${second.stamp}`],
  );
  await asSchool(second.tenant, () =>
    assert.rejects(
      // Pending: an active account moved off the account Route activated is
      // refused before the uniqueness check is reached (S2-PAY-19).
      app.query("UPDATE payout_account SET provider_account_ref = $1, status = 'pending'", [
        `acc_first_${first.stamp}`,
      ]),
      /payout_account_ref_one_school/,
    ),
  );
});

// ------------------------------------------------------------ isolation

test('another school reads none of this school’s destinations', async () => {
  const mine = await school();
  const theirs = await school();
  await payment(mine, { orderRef: `order_iso_${mine.stamp}`, account: 'acc_mine_iso' });

  const seen = await asSchool(theirs.tenant, () =>
    app.query("SELECT id FROM payment WHERE transfer_account_ref = 'acc_mine_iso'"),
  );
  assert.equal(seen.rows.length, 0);

  const own = await asSchool(mine.tenant, () =>
    app.query("SELECT id FROM payment WHERE transfer_account_ref = 'acc_mine_iso'"),
  );
  assert.equal(own.rows.length, 1);
});
