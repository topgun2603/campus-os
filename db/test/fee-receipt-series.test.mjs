import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S4-API-136: every fee payment that goes through is given a receipt number,
 * by the database, as it becomes succeeded - from a gapless series per campus
 * per financial year. Whatever path the money came by (the aggregator's
 * capture, an autopay debit, the counter) is one UPDATE or INSERT of a payment
 * row, and the trigger is on that row.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_rct_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
/** A school with one campus (or more), a pupil and a bill of ₹10,000 on each campus. */
async function school(codes = ['MAIN']) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const tenantId = (
    await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [`rct-${stamp}`])
  ).rows[0].id;
  const head = (
    await db.query("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id", [tenantId])
  ).rows[0].id;
  const campuses = {};
  for (const code of codes) {
    const branchId = (
      await db.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code])
    ).rows[0].id;
    const studentId = (
      await db.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
         VALUES ($1, $2, $3, 'Asha Menon') RETURNING id`,
        [tenantId, branchId, `ADM-${code}-${stamp}`],
      )
    ).rows[0].id;
    const invoiceId = (
      await db.query(
        `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
         VALUES ($1, $2, $3, $4, '2026-27', '2026-10-01', 'issued') RETURNING id`,
        [tenantId, branchId, studentId, `INV-${code}-${stamp}`],
      )
    ).rows[0].id;
    await db.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Term 1', 1000000)`,
      [tenantId, invoiceId, head],
    );
    campuses[code] = { branchId, invoiceId };
  }
  return { tenantId, ...campuses.MAIN, campuses };
}

let key = 0;
/** A payment row; cash unless told otherwise, so it needs no aggregator. */
const pay = async (s, { status = 'succeeded', paidAt = '2026-07-15T11:00:00+05:30', method = 'cash', campus = s, receiptNo = null } = {}) => {
  key += 1;
  const { rows } = await db.query(
    `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, receipt_no, idempotency_key)
     VALUES ($1, $2, $3, 10000, $4, $5, $6, $7, $8) RETURNING id, receipt_no`,
    [s.tenantId, campus.branchId, campus.invoiceId, method, status, paidAt, receiptNo, `k-${key}`],
  );
  return rows[0];
};

test('a payment received is numbered from its campus’s series for the financial year', async () => {
  const s = await school();
  assert.equal((await pay(s)).receipt_no, 'RCT-MAIN/2627/00001');
  assert.equal((await pay(s)).receipt_no, 'RCT-MAIN/2627/00002');
});

test('the financial year runs April to March, by the day in India', async () => {
  const s = await school();
  // 31 March 23:30 in India is still 2025-26; 1 April 00:10 is 2026-27, though it is 31 March in UTC.
  assert.equal((await pay(s, { paidAt: '2026-03-31T23:30:00+05:30' })).receipt_no, 'RCT-MAIN/2526/00001');
  assert.equal((await pay(s, { paidAt: '2026-04-01T00:10:00+05:30' })).receipt_no, 'RCT-MAIN/2627/00001');
});

test('a payment that is pending or failed gets no number, and takes one only when it succeeds', async () => {
  const s = await school();
  const pending = await pay(s, { status: 'pending', method: 'cheque' });
  assert.equal(pending.receipt_no, null);
  assert.equal((await pay(s, { status: 'failed', method: 'cheque' })).receipt_no, null);

  const { rows } = await db.query(
    "UPDATE payment SET status = 'succeeded' WHERE id = $1 RETURNING receipt_no",
    [pending.id],
  );
  assert.equal(rows[0].receipt_no, 'RCT-MAIN/2627/00001', 'the failed one must not have used a number');
});

test('a number once given is kept: a bounced cheque or a refund does not lose or change it', async () => {
  const s = await school();
  const cheque = await pay(s, { method: 'cheque' });
  await db.query("UPDATE payment SET status = 'failed' WHERE id = $1", [cheque.id]);
  // Re-presented and cleared: still the same receipt, not a second one.
  const { rows } = await db.query(
    "UPDATE payment SET status = 'succeeded' WHERE id = $1 RETURNING receipt_no",
    [cheque.id],
  );
  assert.equal(rows[0].receipt_no, cheque.receipt_no);
  assert.equal((await pay(s)).receipt_no, 'RCT-MAIN/2627/00002');
});

test('a number already written is left alone', async () => {
  const s = await school();
  assert.equal((await pay(s, { receiptNo: 'RCT/2627/00099' })).receipt_no, 'RCT/2627/00099');
  assert.equal((await pay(s)).receipt_no, 'RCT-MAIN/2627/00001');
});

test('two campuses of one school never share a number', async () => {
  const s = await school(['MAIN', 'OOTY']);
  assert.equal((await pay(s, { campus: s.campuses.MAIN })).receipt_no, 'RCT-MAIN/2627/00001');
  assert.equal((await pay(s, { campus: s.campuses.OOTY })).receipt_no, 'RCT-OOTY/2627/00001');
});

test('a payment that rolls back gives its number to the next one', async () => {
  const s = await school();
  await db.query('BEGIN');
  await pay(s);
  await db.query('ROLLBACK');
  assert.equal((await pay(s)).receipt_no, 'RCT-MAIN/2627/00001');
});

test('the counter moves forward by one and never skips or goes back', async () => {
  const s = await school();
  await pay(s);
  await assert.rejects(
    db.query('UPDATE fee_receipt_series SET next_number = next_number + 5 WHERE tenant_id = $1', [s.tenantId]),
    /moves forward by one/,
  );
  await assert.rejects(
    db.query('UPDATE fee_receipt_series SET next_number = 1 WHERE tenant_id = $1', [s.tenantId]),
    /moves forward by one/,
  );
  await assert.rejects(
    db.query("UPDATE fee_receipt_series SET prefix = 'X' WHERE tenant_id = $1", [s.tenantId]),
    /keeps its year, campus and format/,
  );
});

test('the app numbers its own school’s payments, and sees no other school’s series', async () => {
  const a = await school();
  const b = await school();
  await pay(b);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', a.tenantId]);
    const { rows } = await app.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key)
       VALUES ($1, $2, $3, 10000, 'cash', 'succeeded', '2026-07-15T11:00:00+05:30', 'app-1') RETURNING receipt_no`,
      [a.tenantId, a.branchId, a.invoiceId],
    );
    assert.equal(rows[0].receipt_no, 'RCT-MAIN/2627/00001');
    const seen = await app.query('SELECT tenant_id FROM fee_receipt_series');
    assert.deepEqual(seen.rows.map((r) => r.tenant_id), [a.tenantId]);
  } finally {
    await app.query('ROLLBACK');
  }
});
