import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Staff, payroll and leave.
 *
 * Three claims are worth a real database rather than a mock. A payslip's
 * total is the sum of its own lines and cannot be typed over. A paid run is
 * a fact and cannot be edited back. And one person cannot be on two approved
 * leaves on the same day - which is the one most likely to be got wrong in a
 * way nobody notices, because checking it with a SELECT before the INSERT is
 * a race that only loses under two people clicking at once.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_staff_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

/** A school with one staff member, two salary components and a leave type. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `hr-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const code = `H${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const s = await db.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, $3, 'Meera Iyer', DATE '2020-06-01') RETURNING id`,
    [tenant, branch, `EMP-${stamp}`],
  );

  const basic = await db.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind)
     VALUES ($1, 'basic', 'Basic', 'earning') RETURNING id`,
    [tenant],
  );
  const pf = await db.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind, statutory)
     VALUES ($1, 'pf', 'Provident Fund', 'deduction', true) RETURNING id`,
    [tenant],
  );
  const casual = await db.query(
    `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave')
     RETURNING id`,
    [tenant],
  );

  return {
    tenant,
    branch,
    staff: s.rows[0].id,
    basic: basic.rows[0].id,
    pf: pf.rows[0].id,
    casual: casual.rows[0].id,
  };
}

async function runWithSlip(s, period = '2026-04-01') {
  const r = await db.query(
    'INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, $3) RETURNING id',
    [s.tenant, s.branch, period],
  );
  const slip = await db.query(
    'INSERT INTO payslip (tenant_id, run_id, staff_id) VALUES ($1, $2, $3) RETURNING id',
    [s.tenant, r.rows[0].id, s.staff],
  );
  return { run: r.rows[0].id, slip: slip.rows[0].id };
}

const line = (s, slip, component, paise) =>
  db.query(
    `INSERT INTO payslip_line (tenant_id, payslip_id, component_id, amount_paise)
     VALUES ($1, $2, $3, $4)`,
    [s.tenant, slip, component, paise],
  );

// ------------------------------------------------------------- the totals

test('a payslip totals its own lines, and so does the run', async () => {
  const s = await school();
  const { run, slip } = await runWithSlip(s);

  await line(s, slip, s.basic, 4000000); // ₹40,000
  await line(s, slip, s.pf, 480000); //     ₹4,800 deducted

  const p = await db.query(
    'SELECT gross_paise, deduction_paise, net_paise FROM payslip WHERE id = $1',
    [slip],
  );
  assert.equal(Number(p.rows[0].gross_paise), 4000000);
  assert.equal(Number(p.rows[0].deduction_paise), 480000);
  assert.equal(Number(p.rows[0].net_paise), 3520000);

  // And the run agrees with the slips inside it, without anybody summing.
  const r = await db.query('SELECT net_paise FROM payroll_run WHERE id = $1', [run]);
  assert.equal(Number(r.rows[0].net_paise), 3520000);
});

test('removing a line moves the total back', async () => {
  const s = await school();
  const { run, slip } = await runWithSlip(s);
  await line(s, slip, s.basic, 4000000);
  await line(s, slip, s.pf, 480000);

  await db.query('DELETE FROM payslip_line WHERE payslip_id = $1 AND component_id = $2', [
    slip,
    s.pf,
  ]);

  const r = await db.query('SELECT net_paise FROM payroll_run WHERE id = $1', [run]);
  assert.equal(Number(r.rows[0].net_paise), 4000000);
});

test('a deduction is stored positive, and the kind decides the sign', async () => {
  // A signed amount means every report has to know that Provident Fund is
  // stored negative, and one of them eventually gets it backwards.
  const s = await school();
  const { slip } = await runWithSlip(s);
  await assert.rejects(line(s, slip, s.pf, -480000), /payslip_line_amount_sane/);
});

test('nobody is paid twice in one run', async () => {
  const s = await school();
  const { run } = await runWithSlip(s);
  await assert.rejects(
    db.query('INSERT INTO payslip (tenant_id, run_id, staff_id) VALUES ($1, $2, $3)', [
      s.tenant,
      run,
      s.staff,
    ]),
    /payslip_once_per_run/,
  );
});

test('a month is not paid twice', async () => {
  const s = await school();
  await runWithSlip(s, '2026-04-01');
  await assert.rejects(
    db.query('INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, $3)', [
      s.tenant,
      s.branch,
      '2026-04-01',
    ]),
    /payroll_run_period_key/,
  );
});

test('a run is a month, not a day in one', async () => {
  const s = await school();
  await assert.rejects(
    db.query('INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, $3)', [
      s.tenant,
      s.branch,
      '2026-04-17',
    ]),
    /payroll_run_period_is_a_month/,
  );
});

// -------------------------------------------------------- a paid run is done

async function pay(run) {
  await db.query(
    `UPDATE payroll_run
        SET status = 'paid', approved_at = now(), approved_by_label = 'Head', paid_at = now()
      WHERE id = $1`,
    [run],
  );
}

test('a paid run cannot be edited', async () => {
  const s = await school();
  const { run, slip } = await runWithSlip(s);
  await line(s, slip, s.basic, 4000000);
  await pay(run);

  await assert.rejects(
    db.query('UPDATE payroll_run SET net_paise = 1 WHERE id = $1', [run]),
    /A paid payroll run cannot be edited/,
  );
});

test('a paid run cannot be un-paid, and cannot be deleted', async () => {
  const s = await school();
  const { run } = await runWithSlip(s);
  await pay(run);

  await assert.rejects(
    db.query("UPDATE payroll_run SET status = 'draft' WHERE id = $1", [run]),
    /cannot go back to draft/,
  );
  await assert.rejects(
    db.query('DELETE FROM payroll_run WHERE id = $1', [run]),
    /cannot be deleted/,
  );
});

test('a draft run is still editable, because that is the point of a draft', async () => {
  const s = await school();
  const { run, slip } = await runWithSlip(s);
  await line(s, slip, s.basic, 4000000);

  await db.query("UPDATE payroll_run SET status = 'cancelled' WHERE id = $1", [run]);
  const { rows } = await db.query('SELECT status FROM payroll_run WHERE id = $1', [run]);
  assert.equal(rows[0].status, 'cancelled');
});

test('paid means a date, both ways', async () => {
  const s = await school();
  const { run } = await runWithSlip(s);
  await assert.rejects(
    db.query(
      "UPDATE payroll_run SET status = 'paid', approved_at = now() WHERE id = $1",
      [run],
    ),
    /payroll_run_paid_has_a_date/,
  );
});

// -------------------------------------------------------------------- leave

const leave = (s, from, to, status = 'approved') =>
  db.query(
    `INSERT INTO leave_request
       (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at)
     VALUES ($1, $2, $3, $4, $5, 1, $6, CASE WHEN $6 IN ('approved','rejected') THEN now() END)`,
    [s.tenant, s.staff, s.casual, from, to, status],
  );

test('one person cannot be on two approved leaves at once', async () => {
  /*
   * The constraint this table exists for, and the reason it is in the
   * database rather than in a handler: checking with a SELECT first is a
   * race that two approvers pressing the button at the same moment both
   * win. The result reaches payroll as two lots of loss of pay, or none.
   */
  const s = await school();
  await leave(s, '2026-05-04', '2026-05-06');

  await assert.rejects(
    leave(s, '2026-05-06', '2026-05-08'),
    /leave_request_no_overlap/,
  );
});

test('the range includes both ends, the way a person says it', async () => {
  // "The fourth to the sixth" is three days, and the sixth is one of them -
  // so a request starting on the sixth collides. A half-open range would
  // quietly allow it.
  const s = await school();
  await leave(s, '2026-05-04', '2026-05-06');
  await assert.rejects(leave(s, '2026-05-06', '2026-05-06'), /leave_request_no_overlap/);

  // And the seventh is genuinely free.
  await leave(s, '2026-05-07', '2026-05-07');
});

test('two pending requests may overlap, because asking is not being granted', async () => {
  // Offering the school two possibilities is ordinary. It is the approval
  // that has to be exclusive.
  const s = await school();
  await leave(s, '2026-06-01', '2026-06-05', 'pending');
  await leave(s, '2026-06-03', '2026-06-07', 'pending');
  assert.ok(true);
});

test('a rejected leave does not block the dates', async () => {
  const s = await school();
  await leave(s, '2026-07-01', '2026-07-03', 'rejected');
  await leave(s, '2026-07-01', '2026-07-03', 'approved');
  assert.ok(true);
});

test('two different people may be away on the same day', async () => {
  const s = await school();
  const other = await db.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, $3, 'Ravi Kumar', DATE '2021-01-01') RETURNING id`,
    [s.tenant, s.branch, `EMP-other-${n}`],
  );

  await leave(s, '2026-08-10', '2026-08-12');
  await db.query(
    `INSERT INTO leave_request
       (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at)
     VALUES ($1, $2, $3, DATE '2026-08-10', DATE '2026-08-12', 3, 'approved', now())`,
    [s.tenant, other.rows[0].id, s.casual],
  );
  assert.ok(true);
});

test('leave cannot end before it starts', async () => {
  const s = await school();
  await assert.rejects(
    leave(s, '2026-09-10', '2026-09-08'),
    /leave_request_dates_ordered/,
  );
});

// -------------------------------------------------------------- the register

test('a staff member need not have a login', async () => {
  // A cook, a driver and a security guard are on the payroll and have never
  // signed in. Requiring an account means inventing credentials nobody uses.
  const s = await school();
  const { rows } = await db.query('SELECT user_id FROM staff WHERE id = $1', [s.staff]);
  assert.equal(rows[0].user_id, null);
});

test('one login belongs to at most one staff record', async () => {
  const s = await school();
  const u = await db.query(
    "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Meera Iyer', $2) RETURNING id",
    [s.tenant, `meera-${n}@example.test`],
  );

  await db.query('UPDATE staff SET user_id = $2 WHERE id = $1', [s.staff, u.rows[0].id]);

  const other = await db.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, $3, 'Someone Else', DATE '2022-01-01') RETURNING id`,
    [s.tenant, s.branch, `EMP-dup-${n}`],
  );
  await assert.rejects(
    db.query('UPDATE staff SET user_id = $2 WHERE id = $1', [other.rows[0].id, u.rows[0].id]),
    /staff_user_unique/,
  );
});

test('somebody who has left has a date, and somebody with a date has left', async () => {
  const s = await school();
  await assert.rejects(
    db.query("UPDATE staff SET status = 'left' WHERE id = $1", [s.staff]),
    /staff_left_has_a_date/,
  );
  await assert.rejects(
    db.query("UPDATE staff SET left_on = DATE '2026-03-31' WHERE id = $1", [s.staff]),
    /staff_left_has_a_date/,
  );

  await db.query("UPDATE staff SET status = 'left', left_on = DATE '2026-03-31' WHERE id = $1", [
    s.staff,
  ]);
  assert.ok(true);
});

// -------------------------------------------------------------------- RLS

async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

test('a school sees its own staff, and no other school sees them', async () => {
  const mine = await school();
  const theirs = await school();

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query('SELECT id FROM staff');
    return result.rows;
  });

  assert.ok(rows.some((r) => r.id === mine.staff), 'a school cannot see its own register');
  assert.ok(!rows.some((r) => r.id === theirs.staff), "another school's staff are visible");
});

test('salary is not visible across schools either', async () => {
  const mine = await school();
  const theirs = await school();
  const { slip } = await runWithSlip(theirs);
  await line(theirs, slip, theirs.basic, 9900000);

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query('SELECT id FROM payslip');
    return result.rows;
  });
  assert.equal(rows.length, 0);
});

test('a payroll run cannot be deleted by the application at all', async () => {
  const s = await school();
  const { run } = await runWithSlip(s);

  await asTenant(s.tenant, async () => {
    await assert.rejects(
      app.query('DELETE FROM payroll_run WHERE id = $1', [run]),
      /permission denied/,
    );
  });
});
