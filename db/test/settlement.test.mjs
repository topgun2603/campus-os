import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Where a school's money settles, and the batch it arrived in.
 *
 * The tests worth having are about the two places this could quietly
 * lie: a settlement counted twice, which is a school believing it was
 * paid twice, and a payment that claims to be in a batch without having
 * settled. Everything else here is a table.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_settle_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
    `set-${stamp}`,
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

const account = (s, over = {}) =>
  db.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, $3, $4, 'activated', $2, now()) RETURNING id`,
    [
      s.tenant,
      'ref' in over ? over.ref : `acc_${randomUUID().slice(0, 12)}`,
      over.label ?? 'Greenwood Public School - HDFC ****4471',
      over.status ?? 'active',
    ],
  );

const settlement = (s, over = {}) =>
  db.query(
    `INSERT INTO settlement
       (tenant_id, provider, provider_ref, gross_paise, fee_paise, tax_paise, net_paise,
        settled_on, status)
     VALUES ($1, 'razorpay', $2, $3, $4, $5, $6, current_date, $7) RETURNING id`,
    [
      s.tenant,
      over.ref ?? `setl_${randomUUID().slice(0, 12)}`,
      over.gross ?? 500000,
      over.fee ?? 10000,
      over.tax ?? 1800,
      over.net ?? 488200,
      over.status ?? 'processed',
    ],
  );

const payment = (s, over = {}) =>
  db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
        provider, idempotency_key, settlement_id, settled_at)
     VALUES ($1, $2, $3, 250000, 'upi', 'succeeded', $4, 'razorpay', $5, $6, $7) RETURNING id`,
    [
      s.tenant,
      s.branch,
      s.invoice,
      over.escrow ?? 'held',
      over.key ?? `k-${randomUUID()}`,
      over.settlementId ?? null,
      over.escrow === 'settled' ? new Date().toISOString() : null,
    ],
  );

// ------------------------------------------------- where the money goes

test('a school has one payout account, not two', async () => {
  /*
   * Two would make "where does this school's money go" a question with
   * no answer, which is the same reason sms_sender is one per tenant.
   */
  const s = await school();
  await account(s);
  await assert.rejects(account(s), /payout_account_one_per_tenant/);
});

test('an account id is required and a blank one is not an id', async () => {
  const s = await school();
  await assert.rejects(account(s, { ref: '  ' }), /payout_account_ref_present/);
});

test('an account is pending until the aggregator says otherwise', async () => {
  // The gap between "we have an id" and "they will actually pay out" is
  // days, and it is exactly when a school starts collecting.
  const s = await school();
  const { rows } = await db.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref)
     VALUES ($1, 'razorpay', 'acc_new') RETURNING status`,
    [s.tenant],
  );
  assert.equal(rows[0].status, 'pending');
});

test('two schools may each have their own account', async () => {
  const a = await school();
  const b = await school();
  await account(a);
  await account(b);
});

// --------------------------------------------------- what actually landed

test('a settlement records what the aggregator kept as well as what arrived', async () => {
  const s = await school();
  const { rows } = await settlement(s, { gross: 500000, fee: 10000, tax: 1800, net: 488200 });
  const got = await db.query(
    'SELECT gross_paise, fee_paise, tax_paise, net_paise FROM settlement WHERE id = $1',
    [rows[0].id],
  );
  // Four numbers, all from their report. The amount in the bank is
  // never the sum of the payments, and a schema that derived it would
  // make the comparison agree by construction.
  assert.equal(Number(got.rows[0].gross_paise), 500000);
  assert.equal(Number(got.rows[0].fee_paise), 10000);
  assert.equal(Number(got.rows[0].tax_paise), 1800);
  assert.equal(Number(got.rows[0].net_paise), 488200);
});

test('importing the same payout twice is one settlement', async () => {
  // A duplicated settlement is a school believing it was paid twice.
  const s = await school();
  await settlement(s, { ref: 'setl_same' });
  await assert.rejects(settlement(s, { ref: 'setl_same' }), /settlement_ref_unique/);
});

test('two schools may be paid out under the same reference without colliding', async () => {
  // Unlikely from one aggregator and free to allow: the uniqueness that
  // matters is per school.
  const a = await school();
  const b = await school();
  await settlement(a, { ref: 'setl_shared' });
  await settlement(b, { ref: 'setl_shared' });
});

test('a reversed payout is a status, not a deletion', async () => {
  const s = await school();
  const { rows } = await settlement(s);
  await db.query("UPDATE settlement SET status = 'reversed' WHERE id = $1", [rows[0].id]);
  const got = await db.query('SELECT status FROM settlement WHERE id = $1', [rows[0].id]);
  assert.equal(got.rows[0].status, 'reversed');
});

// ------------------------------------------- which batch a payment was in

test('a payment in a batch has settled', async () => {
  /*
   * The pair that makes a payout checkable: given a settlement, which
   * payments made it up. A held payment claiming to be in a batch would
   * be money counted as arrived that has not.
   */
  const s = await school();
  const batch = await settlement(s);
  await assert.rejects(
    payment(s, { escrow: 'held', settlementId: batch.rows[0].id }),
    /payment_in_a_batch_has_settled/,
  );
  await payment(s, { escrow: 'settled', settlementId: batch.rows[0].id });
});

test('a settled payment need not name its batch yet', async () => {
  /*
   * Deliberately an implication in one direction. A payment can be
   * settled and not yet matched to a payout - that is precisely the
   * state reconciliation exists to resolve, and making it
   * unrepresentable would produce a service that lies about one of the
   * two.
   */
  const s = await school();
  await payment(s, { escrow: 'settled' });
});

test('a payment refunded after it settled keeps the date it settled on', async () => {
  /*
   * The same defect S2-DAT-10 fixed, in the table next door.
   * `payment_settled_has_a_date` was an equivalence, so moving a
   * settled payment to 'refunded' forced its settled_at back to null -
   * erasing the fact that the money reached the school before it was
   * returned, which is what a refund reconciliation is about.
   */
  const s = await school();
  const { rows } = await payment(s, { escrow: 'settled' });

  await db.query(
    "UPDATE payment SET escrow_state = 'refunded', status = 'refunded' WHERE id = $1",
    [rows[0].id],
  );

  const got = await db.query('SELECT escrow_state, settled_at FROM payment WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].escrow_state, 'refunded');
  assert.ok(got.rows[0].settled_at, 'the settlement date survives the refund');
});

test('a held payment still may not claim a settlement date', async () => {
  // The other half: loosening the rule must not let money that never
  // arrived look as though it did.
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          provider, idempotency_key, settled_at)
       VALUES ($1, $2, $3, 250000, 'upi', 'succeeded', 'held', 'razorpay', $4, now())`,
      [s.tenant, s.branch, s.invoice, `k-${randomUUID()}`],
    ),
    /payment_settled_has_a_date/,
  );
});

test('a payment cannot join another school’s payout', async () => {
  const mine = await school();
  const theirs = await school();
  const batch = await settlement(theirs);
  await assert.rejects(
    payment(mine, { escrow: 'settled', settlementId: batch.rows[0].id }),
    /payment_settlement_fk/,
  );
});

test('a school sees its own payouts and no other', async () => {
  const mine = await school();
  const theirs = await school();
  await settlement(mine, { ref: 'setl_mine' });
  await settlement(theirs, { ref: 'setl_theirs' });
  await account(mine, { ref: 'acc_mine' });
  await account(theirs, { ref: 'acc_theirs' });

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
  const settlements = await app.query('SELECT provider_ref FROM settlement');
  const accounts = await app.query('SELECT provider_account_ref FROM payout_account');
  await app.query('ROLLBACK');

  assert.deepEqual(
    settlements.rows.map((r) => r.provider_ref),
    ['setl_mine'],
  );
  assert.deepEqual(
    accounts.rows.map((r) => r.provider_account_ref),
    ['acc_mine'],
  );
});

test('the application cannot delete a payout or an account', async () => {
  // "Show me that this money reached us" is the whole question, and a
  // deleted payout is the one answer that cannot be given.
  const s = await school();
  await settlement(s, { ref: 'setl_keep' });
  await account(s, { ref: 'acc_keep' });

  for (const table of ['settlement', 'payout_account']) {
    await app.query('BEGIN');
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
    await assert.rejects(app.query(`DELETE FROM ${table}`), /permission denied/);
    await app.query('ROLLBACK');
  }
});
