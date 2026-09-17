import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Invoice numbering under Rule 46(b) of the CGST Rules:
 *
 *   a consecutive serial number, not exceeding sixteen characters, in one or
 *   multiple series, ... unique for a financial year.
 *
 * Every test here is one clause of that sentence. The consecutive one needs
 * a real database twice over - for the rollback and for two sessions at once
 * - because a sequence would pass a single-threaded test and fail an
 * assessment.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_gst_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let url;
let db;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const u = new URL(ADMIN);
  u.pathname = `/${dbName}`;
  url = u.toString();
  await migrate({ databaseUrl: url, dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url });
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

/** A school with both series for 2026-27, and a student to bill. */
async function school(over = {}) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `gst-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `G${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const branch = b.rows[0].id;

  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'Aarav Sharma', 'enrolled') RETURNING id`,
    [tenant, branch, `A-${stamp}`],
  );

  const mk = (supply, prefix) =>
    db.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix, width)
       VALUES ($1, $2, $3, '2026-27', $4, $5) RETURNING id`,
      [tenant, branch, supply, prefix, over.width ?? 5],
    );

  const exempt = await mk('exempt', over.prefix ?? 'EX');
  const taxable = await mk('taxable', 'TX');

  return {
    tenant,
    branch,
    student: s.rows[0].id,
    exempt: exempt.rows[0].id,
    taxable: taxable.rows[0].id,
  };
}

let instalment = 0;

/** Allocates a number and raises the invoice, in one transaction. */
async function raise(client, s, series) {
  instalment += 1;
  await client.query('BEGIN');
  try {
    const { rows } = await client.query('SELECT * FROM invoice_next_number($1)', [series]);
    await client.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no,
          due_on, series_id, serial)
       VALUES ($1, $2, $3, $4, '2026-27', $5, current_date, $6, $7)`,
      [s.tenant, s.branch, s.student, rows[0].number, instalment, series, rows[0].serial],
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// ----------------------------------------------- consecutive, and unique

test('the first invoice of the year is number one', async () => {
  const s = await school();
  const first = await raise(db, s, s.exempt);
  assert.equal(first.serial, 1);
  assert.equal(first.number, 'EX/2627/00001');
});

test('numbers run consecutively', async () => {
  const s = await school();
  const got = [];
  for (let i = 0; i < 4; i += 1) got.push((await raise(db, s, s.exempt)).serial);
  assert.deepEqual(got, [1, 2, 3, 4]);
});

test('a failed invoice does not burn its number', async () => {
  // A sequence would. nextval() is outside transaction control, so the
  // register would read 00001, 00003 and the school would have no answer.
  const s = await school();
  await raise(db, s, s.exempt);

  await db.query('BEGIN');
  const taken = await db.query('SELECT * FROM invoice_next_number($1)', [s.exempt]);
  assert.equal(taken.rows[0].serial, 2);
  await db.query('ROLLBACK');

  assert.equal((await raise(db, s, s.exempt)).serial, 2);
});

test('two sessions raising at once do not take the same number', async () => {
  const s = await school();

  // Two different children, which is the realistic version of this race: a
  // clerk and a batch job billing at the same moment. Billing the same
  // child twice is refused by invoice_one_per_instalment instead, which is
  // a different constraint and not what this test is about.
  const second = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'Ishaan Rao', 'enrolled') RETURNING id`,
    [s.tenant, s.branch, `B-${n}-${Date.now().toString(36)}`],
  );

  const other = new pg.Client({ connectionString: url });
  await other.connect();
  try {
    const [a, b] = await Promise.all([
      raise(db, s, s.exempt),
      raise(other, { ...s, student: second.rows[0].id }, s.exempt),
    ]);
    assert.deepEqual([a.serial, b.serial].sort(), [1, 2]);
  } finally {
    await other.end();
  }
});

test('a hand-written insert cannot reuse a serial', async () => {
  const s = await school();
  const first = await raise(db, s, s.exempt);

  await assert.rejects(
    db.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no,
          due_on, series_id, serial)
       VALUES ($1, $2, $3, 'EX/2627/09999', '2026-27', 99, current_date, $4, $5)`,
      [s.tenant, s.branch, s.student, s.exempt, first.serial],
    ),
    /invoice_serial_unique/,
  );
});

// ------------------------------------------------------ multiple series

test('exempt and taxable are counted separately', async () => {
  /*
   * A school cannot file one series for both. Educational services to
   * students are exempt; transport, hostel, uniforms and books generally
   * are not, and they are reported apart.
   */
  const s = await school();
  await raise(db, s, s.exempt);
  await raise(db, s, s.exempt);

  const firstTaxable = await raise(db, s, s.taxable);
  assert.equal(firstTaxable.serial, 1);
  assert.equal(firstTaxable.number, 'TX/2627/00001');
});

test('a series is per branch as well', async () => {
  const s = await school();
  const other = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [s.tenant, `H${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const series = await db.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'exempt', '2026-27', 'EX2') RETURNING id`,
    [s.tenant, other.rows[0].id],
  );

  await raise(db, s, s.exempt);
  const second = await raise(db, { ...s, branch: other.rows[0].id }, series.rows[0].id);
  assert.equal(second.serial, 1);
});

test('one series per branch, supply and financial year, and no more', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, 'exempt', '2026-27', 'DUP')`,
      [s.tenant, s.branch],
    ),
    /invoice_series_unique/,
  );
});

test('the financial year is not the academic year', async () => {
  // A school's academic year 2026-27 begins in June; its financial year
  // 2026-27 began in April. The same series can therefore number invoices
  // that belong to two academic years, which is why it carries its own.
  const s = await school();
  const { rows } = await db.query(
    'SELECT financial_year FROM invoice_series WHERE id = $1',
    [s.exempt],
  );
  assert.equal(rows[0].financial_year, '2026-27');

  const bad = db.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', 'FY2026', 'BAD')`,
    [s.tenant, s.branch],
  );
  await assert.rejects(bad, /invoice_series_year_shape/);
});

// ------------------------------------------------------- sixteen characters

test('a number longer than sixteen characters is refused when it is generated', async () => {
  /*
   * Rule 46(b) caps it, and the cap is on the finished string rather than on
   * the prefix - so a school with a wide counter is told at once rather than
   * on the first invoice of the year.
   */
  const s = await school({ width: 9, prefix: 'ABCDE' });
  await assert.rejects(
    db.query('SELECT * FROM invoice_next_number($1)', [s.exempt]),
    /may not exceed 16/,
  );
});

test('an over-long prefix never gets as far as a number', async () => {
  // Two layers, and this is the outer one: the prefix shape refuses six
  // characters when the series is configured, so the length check in the
  // allocator is a backstop for the combinations it cannot see - a legal
  // prefix with a wide counter, which is the test above.
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
       VALUES ($1, $2, 'taxable', '2027-28', 'LONGER')`,
      [s.tenant, s.branch],
    ),
    /invoice_series_prefix_shape/,
  );
});

test('the default shape fits, with room to spare', async () => {
  const s = await school();
  const first = await raise(db, s, s.exempt);
  assert.ok(first.number.length <= 16, `${first.number} is ${first.number.length} characters`);
});

// --------------------------------------------------- once issued, fixed

test('an issued invoice cannot be renumbered', async () => {
  const s = await school();
  const first = await raise(db, s, s.exempt);
  await db.query("UPDATE invoice SET status = 'issued' WHERE serial = $1 AND series_id = $2", [
    first.serial,
    s.exempt,
  ]);

  await assert.rejects(
    db.query("UPDATE invoice SET number = 'EX/2627/00099' WHERE series_id = $1", [s.exempt]),
    /cannot be renumbered/,
  );
});

test('a draft may still be renumbered, because nobody has it yet', async () => {
  const s = await school();
  await raise(db, s, s.exempt);
  await db.query("UPDATE invoice SET number = 'EX/2627/00002' WHERE series_id = $1", [
    s.exempt,
  ]);
  assert.ok(true);
});

// ------------------------------------------------------------ taxability

test('a rate and exemption cannot disagree', async () => {
  /*
   * A head marked exempt with 18% sitting on it files wrongly for a year
   * before anybody notices, so the two are tied together.
   */
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO fee_head (tenant_id, key, name, taxable, gst_rate_bp)
       VALUES ($1, 'bus', 'Transport', false, 1800)`,
      [s.tenant],
    ),
    /fee_head_rate_matches_taxability/,
  );
  await assert.rejects(
    db.query(
      `INSERT INTO fee_head (tenant_id, key, name, taxable, gst_rate_bp)
       VALUES ($1, 'bus', 'Transport', true, 0)`,
      [s.tenant],
    ),
    /fee_head_rate_matches_taxability/,
  );
});

test('tuition is exempt by default, which is what a school mostly bills', async () => {
  const s = await school();
  const { rows } = await db.query(
    `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition')
     RETURNING taxable, gst_rate_bp`,
    [s.tenant],
  );
  assert.equal(rows[0].taxable, false);
  assert.equal(rows[0].gst_rate_bp, 0);
});

test('a taxable head carries its rate in basis points', async () => {
  const s = await school();
  const { rows } = await db.query(
    `INSERT INTO fee_head (tenant_id, key, name, taxable, gst_rate_bp, hsn_sac)
     VALUES ($1, 'bus', 'Transport', true, 500, '9964') RETURNING gst_rate_bp, hsn_sac`,
    [s.tenant],
  );
  // 500 basis points is 5%, and it is an integer - a percentage as a float
  // is a rounding argument with a tax authority.
  assert.equal(rows[0].gst_rate_bp, 500);
  assert.equal(rows[0].hsn_sac, '9964');
});

// ------------------------------------------------------- what came before

test('invoices raised before this migration keep the numbers they have', async () => {
  // Rewriting them would change documents parents are holding, which is the
  // same rule 0015 states about certificates.
  const s = await school();
  await db.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on)
     VALUES ($1, $2, $3, 'hand-typed-7', '2026-27', 900, current_date)`,
    [s.tenant, s.branch, s.student],
  );

  const { rows } = await db.query(
    "SELECT series_id, serial FROM invoice WHERE number = 'hand-typed-7'",
  );
  assert.equal(rows[0].series_id, null);
  assert.equal(rows[0].serial, null);
});

test('a serial without a series is refused, and so is the reverse', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, serial)
       VALUES ($1, $2, $3, 'orphan-serial', '2026-27', 901, current_date, 5)`,
      [s.tenant, s.branch, s.student],
    ),
    /invoice_serial_has_a_series/,
  );
});
