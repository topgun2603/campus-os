import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The standing salary a payroll run drafts from.
 *
 * Two things are worth a real database here, and both are about time. A
 * raise must not rewrite last month's payroll, and one component must
 * not have two amounts on the same day - because a draft would then
 * pick whichever the planner happened to return first, and nobody would
 * notice until somebody compared two payslips.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_salary_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `sal-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const b = await db.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const branch = b.rows[0].id;

  const s = await db.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, status)
     VALUES ($1, $2, $3, 'Meera Iyer', current_date - 400, 'active') RETURNING id`,
    [tenant, branch, `EMP-${stamp}`],
  );

  const basic = await db.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind)
     VALUES ($1, 'basic', 'Basic pay', 'earning') RETURNING id`,
    [tenant],
  );
  const pf = await db.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind, statutory)
     VALUES ($1, 'pf', 'Provident Fund', 'deduction', true) RETURNING id`,
    [tenant],
  );

  return {
    tenant,
    branch,
    staff: s.rows[0].id,
    basic: basic.rows[0].id,
    pf: pf.rows[0].id,
    stamp,
  };
}

const salary = (s, over = {}) =>
  db.query(
    `INSERT INTO staff_salary
       (tenant_id, staff_id, component_id, amount_paise, effective_from, effective_to, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      s.tenant,
      over.staffId ?? s.staff,
      over.componentId ?? s.basic,
      over.amountPaise ?? 4000000,
      over.from ?? '2026-04-01',
      'to' in over ? over.to : null,
      over.note ?? null,
    ],
  );

/** What a payroll draft asks: the amounts in force in a given month. */
const inForce = (s, month) =>
  db.query(
    `SELECT c.key, ss.amount_paise
       FROM staff_salary ss
       JOIN salary_component c ON c.id = ss.component_id
      WHERE ss.staff_id = $1 AND ss.during @> $2::date
      ORDER BY c.key`,
    [s.staff, month],
  );

test('a salary is an amount over a period', async () => {
  const s = await school();
  await salary(s, { amountPaise: 4000000, from: '2026-04-01' });
  const { rows } = await inForce(s, '2026-06-15');
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].amount_paise), 4000000);
});

test('a raise does not rewrite last month', async () => {
  /*
   * The reason this table is dated at all. August was paid at the old
   * figure and August's payslip has to keep agreeing with August's
   * bank transfer - for the same reason the staff row survives somebody
   * leaving.
   */
  const s = await school();
  await salary(s, { amountPaise: 4000000, from: '2026-04-01', to: '2026-08-31' });
  await salary(s, { amountPaise: 4400000, from: '2026-09-01', note: 'Annual increment, 10%' });

  const august = await inForce(s, '2026-08-15');
  const september = await inForce(s, '2026-09-15');
  assert.equal(Number(august.rows[0].amount_paise), 4000000);
  assert.equal(Number(september.rows[0].amount_paise), 4400000);
});

test('one component cannot have two amounts on the same day', async () => {
  /*
   * Without this, "what is this person paid in April" has two answers
   * and a draft picks whichever the planner returns first. Nobody
   * notices until two payslips are compared.
   */
  const s = await school();
  await salary(s, { from: '2026-04-01', to: '2026-08-31' });
  await assert.rejects(
    salary(s, { from: '2026-06-01', to: '2026-12-31' }),
    /staff_salary_no_overlap/,
  );
});

test('two components may of course apply at once', async () => {
  // The overlap rule is per component, not per person: basic pay and a
  // Provident Fund deduction cover the same months by definition.
  const s = await school();
  await salary(s, { componentId: s.basic, amountPaise: 4000000 });
  await salary(s, { componentId: s.pf, amountPaise: 180000 });

  const { rows } = await inForce(s, '2026-06-15');
  assert.deepEqual(
    rows.map((r) => r.key),
    ['basic', 'pf'],
  );
});

test('an open-ended salary covers everything after it starts', async () => {
  const s = await school();
  await salary(s, { from: '2026-04-01' });
  const { rows } = await inForce(s, '2031-01-01');
  assert.equal(rows.length, 1);
});

test('a period cannot end before it begins', async () => {
  /*
   * Refused by the generated range rather than by a CHECK, and the
   * assertion says so on purpose. A CHECK was written first and could
   * never fire - Postgres computes a generated column before it
   * evaluates constraints, so `daterange` raises before the check is
   * reached. The rule holds; the message is Postgres's own, which is
   * why the service checks the order before it gets this far.
   */
  const s = await school();
  await assert.rejects(
    salary(s, { from: '2026-09-01', to: '2026-04-01' }),
    /range lower bound must be less than or equal to range upper bound/,
  );
});

test('an amount is never negative, whichever way the component goes', async () => {
  // A deduction is a positive number and the component's kind decides
  // the sign. A negative deduction would quietly be a payment.
  const s = await school();
  await assert.rejects(
    salary(s, { componentId: s.pf, amountPaise: -180000 }),
    /staff_salary_amount_sane/,
  );
});

test('a component still in use cannot be deleted out from under a salary', async () => {
  // ₹40,000 with no component is a figure nobody can interpret: basic
  // pay, or a deduction?
  const s = await school();
  await salary(s);
  await assert.rejects(
    db.query('DELETE FROM salary_component WHERE id = $1', [s.basic]),
    /staff_salary_component_fk/,
  );
});

test('a salary cannot be attached to another school’s staff', async () => {
  const mine = await school();
  const theirs = await school();
  await assert.rejects(
    salary(mine, { staffId: theirs.staff }),
    /staff_salary_staff_fk/,
  );
});

test('a school sees its own salaries and no other', async () => {
  const mine = await school();
  const theirs = await school();
  await salary(mine, { amountPaise: 4000000 });
  await salary(theirs, { amountPaise: 9900000 });

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
  const { rows } = await app.query('SELECT amount_paise FROM staff_salary');
  await app.query('ROLLBACK');

  assert.deepEqual(
    rows.map((r) => Number(r.amount_paise)),
    [4000000],
  );
});

test('a salary line may be deleted, because it is a plan and not a payment', async () => {
  /*
   * Deliberately unlike payroll_run and payslip, which the application
   * cannot delete at all. A line entered against the wrong person, or
   * with a digit too many, has no business being preserved - what must
   * survive is the payslip it produced.
   */
  const s = await school();
  const { rows } = await salary(s);

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
  await app.query('DELETE FROM staff_salary WHERE id = $1', [rows[0].id]);
  await app.query('COMMIT');

  const after = await db.query('SELECT count(*)::int AS n FROM staff_salary WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(after.rows[0].n, 0);
});
