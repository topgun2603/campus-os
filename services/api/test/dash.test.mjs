import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET /v1/dash/summary.
 *
 * The design system draws four KPIs and this build has data for three of
 * them: attendance, fees and staff leave. These tests pin each number against
 * fixtures that are built to be wrong in every direction a query can be wrong
 * - another school, another campus, a reader without the module, a payment
 * that never arrived, a leave that is not today's - and the one panel still
 * missing to being named rather than dropped.
 *
 * The dashboard is stood on a known day. Everything on it is "as at today",
 * and a test that depends on the day it runs fails on the first of the month.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_dash_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
// A Monday, so the previous school day is a Friday.
const TODAY = '2026-09-07';
const YESTERDAY = '2026-09-04';
// The last day the north campus took a register.
const NORTH_LAST_MARKED = '2026-09-01';

let owner;
let app;
let base;
let dash;
let school;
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

  school = await buildSchool();
  await buildOtherSchool();
  await buildEmptySchool();

  const { createApp } = await import('../dist/app.factory.js');
  const { DashService } = await import('../dist/dash/dash.service.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  dash = app.get(DashService);
  dash.today = () => TODAY;

  for (const who of ['principal', 'teacherA', 'teacherB', 'accounts', 'hrNorth']) {
    token[who] = await signIn(`${who.toLowerCase()}@dash.example`);
  }
  token.newHead = await signIn('newhead@empty.example', 'empty-school');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug = 'dash-school') {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const summary = async (who, query = '') => {
  const response = await fetch(`${base}/v1/dash/summary${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const kpi = (body, key) => body.kpis.find((k) => k.key === key);
const missing = (body, key) => body.unavailable.find((u) => u.key === key);

/** Stands the dashboard on another day for one test, and puts it back. */
async function on(day, fn) {
  dash.today = () => day;
  try {
    return await fn();
  } finally {
    dash.today = () => TODAY;
  }
}

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('dash-school', 'Dash School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const campus = async (code) => {
    const { rows } = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    return rows[0].id;
  };
  const branchId = await campus('MAIN');
  const northId = await campus('NORTH');
  // A campus with nobody and nothing on it: the empty case.
  const eastId = await campus('EAST');

  const klass = async (branch, name, ordinal) => {
    const { rows } = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [tenantId, branch, name, ordinal],
    );
    return rows[0].id;
  };
  const grade8 = await klass(branchId, 'Grade 8', 8);
  const grade5 = await klass(northId, 'Grade 5', 5);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@dash.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    teacherB: await user('teacherB'),
    accounts: await user('accounts'),
    hrNorth: await user('hrNorth'),
  };

  const section = {};
  for (const [letter, classId, teacher] of [
    ['A', grade8, people.teacherA],
    ['B', grade8, people.teacherB],
    ['N', grade5, null],
  ]) {
    const s = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  let n = 0;
  const student = async (sectionId, status = 'enrolled', branch = branchId) => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branch, `ADM-${n}`, `Child ${n}`, sectionId, status],
    );
    return rows[0].id;
  };

  // Four in A, two in B, and one who has left - all on the main campus. Two
  // more in the north.
  const inA = [await student(section.A), await student(section.A), await student(section.A), await student(section.A)];
  const inB = [await student(section.B), await student(section.B)];
  await student(section.B, 'alumni');
  const inNorth = [await student(section.N, 'enrolled', northId), await student(section.N, 'enrolled', northId)];

  const mark = (studentId, date, state, periodId = null, branch = branchId) =>
    owner.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, period_id, state, source,
          marked_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'teacher', $7, $8, $9)`,
      [
        tenantId,
        branch,
        studentId,
        date,
        periodId,
        state,
        people.teacherA,
        `${date}T09:00:00Z`,
        `${date}-${studentId}-${periodId ?? 'day'}`,
      ],
    );

  // Yesterday: five of six present.
  for (const id of [...inA, ...inB]) await mark(id, YESTERDAY, 'present');
  await owner.query(
    "UPDATE attendance_mark SET state = 'absent' WHERE student_id = $1 AND attendance_date = $2",
    [inB[1], YESTERDAY],
  );

  // Today: four of five marked present, one child not marked at all.
  for (const id of [...inA, inB[0]]) await mark(id, TODAY, 'present');
  await owner.query(
    "UPDATE attendance_mark SET state = 'late' WHERE student_id = $1 AND attendance_date = $2",
    [inA[3], TODAY],
  );

  // A period-level mark on top of a daily one, which must not be double
  // counted into the chart.
  await mark(inA[0], TODAY, 'absent', randomUUID());

  // The north campus last took a register a week ago, and not since.
  await mark(inNorth[0], NORTH_LAST_MARKED, 'present', null, northId);
  await mark(inNorth[1], NORTH_LAST_MARKED, 'absent', null, northId);

  // ------------------------------------------------------------------ money

  let invoices = 0;
  const invoice = async (studentId, branch = branchId) => {
    invoices += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
       VALUES ($1, $2, $3, $4, '2026-27', '2026-09-30', 'issued') RETURNING id`,
      [tenantId, branch, studentId, `INV-${invoices}`],
    );
    return rows[0].id;
  };

  let payments = 0;
  const pay = async (invoiceId, rupees, paidAt, status = 'succeeded', branch = branchId, settled = false) => {
    payments += 1;
    await owner.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
          paid_at, settled_at, idempotency_key)
       VALUES ($1, $2, $3, $4, 'cash', $5, $6, $7, $8, $9)`,
      [
        tenantId,
        branch,
        invoiceId,
        rupees * 100,
        status,
        settled ? 'settled' : 'held',
        paidAt,
        settled ? paidAt : null,
        `dash-pay-${payments}`,
      ],
    );
  };

  const a0 = await invoice(inA[0]);
  const a1 = await invoice(inA[1]);
  const a2 = await invoice(inA[2]);
  const a3 = await invoice(inA[3]);
  const b0 = await invoice(inB[0]);
  const north0 = await invoice(inNorth[0], northId);

  // Today, received. One of them already settled: escrow is not the test of
  // whether a family paid.
  await pay(a0, 1500, `${TODAY}T10:00:00+05:30`, 'succeeded', branchId, true);
  await pay(b0, 2000, `${TODAY}T11:00:00+05:30`);
  // Half past one in the morning here, which is still yesterday in Greenwich.
  await pay(a2, 300, '2026-09-06T20:00:00Z');
  // Today, and not received: an order nobody paid, a card that was declined.
  await pay(a1, 9999, `${TODAY}T09:00:00+05:30`, 'pending');
  await pay(a1, 7777, `${TODAY}T09:30:00+05:30`, 'failed');
  // Earlier this month: in the month, not in today. And one that went back.
  await pay(a2, 10000, '2026-09-02T10:00:00+05:30');
  await pay(a1, 4444, '2026-09-03T10:00:00+05:30', 'refunded');
  // Half past midnight tomorrow here, though still today in Greenwich.
  await pay(a2, 600, `${TODAY}T19:00:00Z`);
  // The same days of last month, and later in last month.
  await pay(a3, 50000, '2026-08-03T10:00:00+05:30');
  await pay(a3, 99000, '2026-08-20T10:00:00+05:30');
  // The north campus, today.
  await pay(north0, 123456, `${TODAY}T12:00:00+05:30`, 'succeeded', northId);

  // ------------------------------------------------------------------ staff

  let employees = 0;
  const staff = async (branch, status = 'active', category = 'teaching') => {
    employees += 1;
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, status, left_on, category)
       VALUES ($1, $2, $3, $4, '2020-06-01', $5, $6, $7) RETURNING id`,
      [tenantId, branch, `EMP-${employees}`, `Staff ${employees}`, status, status === 'left' ? '2026-08-31' : null, category],
    );
    return rows[0].id;
  };
  // Teachers: m1, m2 (written the way the school typed it), n1, and the
  // suspended one on the north campus. m3 runs the office; the leaver taught.
  const m1 = await staff(branchId);
  const m2 = await staff(branchId, 'active', 'Teaching');
  const m3 = await staff(branchId, 'active', 'support');
  const gone = await staff(branchId, 'left');
  const n1 = await staff(northId);
  await staff(northId, 'suspended');

  const { rows: types } = await owner.query(
    "INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual') RETURNING id",
    [tenantId],
  );
  const leave = (staffId, startsOn, endsOn, status) =>
    owner.query(
      `INSERT INTO leave_request
         (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at, decided_by_label)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8)`,
      [
        tenantId,
        staffId,
        types[0].id,
        startsOn,
        endsOn,
        status,
        ['approved', 'rejected'].includes(status) ? '2026-08-30T10:00:00Z' : null,
        ['approved', 'rejected'].includes(status) ? 'Principal' : null,
      ],
    );
  // On leave today: one on each campus.
  await leave(m1, TODAY, '2026-09-09', 'approved');
  await leave(n1, TODAY, TODAY, 'approved');
  // Asked for and not granted, refused, or withdrawn.
  await leave(m2, '2026-09-06', '2026-09-08', 'pending');
  await leave(m3, TODAY, TODAY, 'rejected');
  await leave(m3, '2026-09-05', TODAY, 'cancelled');
  // Approved, but ended before today or starting tomorrow.
  await leave(m3, '2026-09-01', YESTERDAY, 'approved');
  await leave(m3, '2026-09-08', '2026-09-10', 'approved');
  // Approved and covering today, for somebody who has since left.
  await leave(gone, TODAY, TODAY, 'approved');

  // ------------------------------------------------------------------ roles

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    fee_teacher: await role('fee_teacher'),
    accounts: await role('accounts'),
    hr: await role('hr'),
  };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, roleId, module, level],
    );

  await cell(roles.principal, 'student_records', 'W');
  await cell(roles.principal, 'attendance', 'W');
  // The principal's row from the matrix: they may see money, staff and the AI
  // insights. Money and staff exist now; the insights still do not.
  await cell(roles.principal, 'invoicing_payments', 'A');
  await cell(roles.principal, 'staff_hr_payroll', 'A');
  await cell(roles.principal, 'ai_student_insights', 'W');

  await cell(roles.class_teacher, 'student_records', 'R');
  await cell(roles.class_teacher, 'attendance', 'W');

  // A class teacher who may read fees, for their own section only.
  await cell(roles.fee_teacher, 'student_records', 'R');
  await cell(roles.fee_teacher, 'invoicing_payments', 'R');

  // Accounts reads students and never attendance, which is the matrix's row.
  await cell(roles.accounts, 'student_records', 'R');
  await cell(roles.accounts, 'invoicing_payments', 'W');

  await cell(roles.hr, 'student_records', 'R');
  await cell(roles.hr, 'staff_hr_payroll', 'R');

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.fee_teacher, branchId, { own_sections: true });
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.hrNorth, roles.hr, northId, null);

  return { tenantId, branchId, northId, eastId, section, people, inA, inB };
}

/**
 * Another school, with money arriving and staff on leave today.
 *
 * None of it may reach Dash School's dashboard. Every expected figure below is
 * Dash School's own, so a query that forgot the tenant would be off by
 * ₹77,777 or by one person.
 */
async function buildOtherSchool() {
  const { rows: t } = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id",
  );
  const tenantId = t[0].id;
  const { rows: b } = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b[0].id;
  const { rows: s } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'O-1', 'Other child', 'enrolled') RETURNING id`,
    [tenantId, branchId],
  );
  const { rows: i } = await owner.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, 'O-INV-1', '2026-27', '2026-09-30', 'issued') RETURNING id`,
    [tenantId, branchId, s[0].id],
  );
  await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at, idempotency_key)
     VALUES ($1, $2, $3, 7777700, 'cash', 'succeeded', $4, 'other-pay-1')`,
    [tenantId, branchId, i[0].id, `${TODAY}T10:00:00+05:30`],
  );
  const { rows: st } = await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category)
     VALUES ($1, $2, 'O-EMP-1', 'Other staff', '2020-06-01', 'teaching') RETURNING id`,
    [tenantId, branchId],
  );
  const { rows: lt } = await owner.query(
    "INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual') RETURNING id",
    [tenantId],
  );
  await owner.query(
    `INSERT INTO leave_request
       (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at, decided_by_label)
     VALUES ($1, $2, $3, $4, $4, 1, 'approved', now(), 'Principal')`,
    [tenantId, st[0].id, lt[0].id, TODAY],
  );
}

/**
 * A school on its first day: a head who may read staff, and nobody on the
 * staff register at all.
 */
async function buildEmptySchool() {
  const { rows: t } = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('empty-school', 'Empty School') RETURNING id",
  );
  const tenantId = t[0].id;
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const { rows: u } = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'New Head', 'newhead@empty.example', 'active') RETURNING id`,
    [tenantId],
  );
  await auth.setPassword(tenantId, u[0].id, PASSWORD);
  const { rows: r } = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'head', 'head') RETURNING id",
    [tenantId],
  );
  for (const module of ['student_records', 'staff_hr_payroll']) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, r[0].id, module, 'R'],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u[0].id, r[0].id],
  );
}

// --------------------------------------------------------------- attendance

test('attendance today is a rate with its denominator', async () => {
  // "A number alone is not a metric." The note carries what the percentage is
  // of, and it is the marks recorded rather than the school roll - a register
  // half filled in is not an attendance collapse.
  const { status, body } = await summary('principal');
  assert.equal(status, 200);
  const attendance = kpi(body, 'attendance_today');
  assert.equal(attendance.value, '80.0%');
  assert.match(attendance.note, /4 of 5 marked present/);
});

test('the delta compares with the previous day that has marks', async () => {
  // Not "yesterday": a Monday's previous school day is Friday, and comparing
  // with a Sunday nobody marked would show every Monday as a collapse.
  const { body } = await summary('principal');
  const attendance = kpi(body, 'attendance_today');
  // Yesterday was 5 of 6, today 4 of 5.
  assert.equal(attendance.delta, '-3.3%');
  assert.equal(attendance.deltaTone, 'bad');
});

test('the dashboard is as at today, in the school’s day', async () => {
  const { body } = await summary('principal');
  assert.equal(body.asOf, TODAY);
});

test('a campus whose last register was a week ago is not marked today', async () => {
  // The bug this replaces: the last day with marks was presented as today, so
  // the north campus read "50.0% attendance today" a week after anybody took
  // a register there.
  const { body } = await summary('principal', `?branchId=${school.northId}`);
  assert.equal(kpi(body, 'attendance_today'), undefined);
  const panel = missing(body, 'attendance_today');
  assert.equal(panel.reason, 'not_marked_today');
  // Nothing to wait for: it is built, it has simply not been done yet.
  assert.equal(panel.item, null);
  // The chart still shows the day that was marked. That is history, not today.
  assert.deepEqual(
    body.attendance.map((p) => p.date),
    [NORTH_LAST_MARKED],
  );
  // And everybody on the campus is unmarked today.
  assert.equal(kpi(body, 'registers_unmarked').value, '2');
});

test('the morning after, yesterday’s register is not today’s', async () => {
  await on('2026-09-08', async () => {
    const { body } = await summary('principal');
    assert.equal(body.asOf, '2026-09-08');
    assert.equal(kpi(body, 'attendance_today'), undefined);
    assert.equal(missing(body, 'attendance_today').reason, 'not_marked_today');
    // The series is unchanged: the last point is still Monday's.
    assert.equal(body.attendance.at(-1).date, TODAY);
    assert.equal(kpi(body, 'registers_unmarked').value, '8');
  });
});

test('the roll counts the students this person reaches', async () => {
  // A class teacher's dashboard counting nineteen hundred children they cannot
  // open is a dashboard about somebody else.
  const principal = await summary('principal');
  assert.equal(kpi(principal.body, 'students_enrolled').value, '8');

  const teacher = await summary('teacherA');
  assert.equal(kpi(teacher.body, 'students_enrolled').value, '4');
  assert.match(kpi(teacher.body, 'students_enrolled').note, /classes you reach/);
});

test('a student who has left is not on the roll', async () => {
  const { body } = await summary('principal', `?branchId=${school.branchId}`);
  assert.equal(kpi(body, 'students_enrolled').value, '6');
});

test('the unmarked count is neutral, not an alarm', async () => {
  // At nine in the morning most registers are legitimately unmarked. Colouring
  // that red every morning teaches people to ignore the colour.
  const { body } = await summary('principal');
  const unmarked = kpi(body, 'registers_unmarked');
  // One on the main campus, both in the north.
  assert.equal(unmarked.value, '3');
  assert.equal(unmarked.deltaTone, 'neutral');
});

// -------------------------------------------------------------------- chart

test('the chart has one point per day that has marks, oldest first', async () => {
  const { body } = await summary('principal');
  assert.deepEqual(
    body.attendance.map((p) => p.date),
    [NORTH_LAST_MARKED, YESTERDAY, TODAY],
  );
});

test('a day with no marks is absent rather than plotted as zero', async () => {
  // A Sunday is not a day on which nobody was present, and plotting it as one
  // makes every school week look like a crisis.
  const { body } = await summary('principal');
  assert.ok(!body.attendance.some((p) => p.date === '2026-09-05'));
  assert.ok(!body.attendance.some((p) => p.rate === 0));
});

test('a period-level mark is not counted twice into the day', async () => {
  // "Present today" and "present in period 3" are different claims. The chart
  // is of days.
  const { body } = await summary('principal');
  const today = body.attendance.at(-1);
  assert.equal(today.marked, 5);
});

test('the series can be asked for a shorter window', async () => {
  const { body } = await summary('principal', '?days=1');
  assert.equal(body.attendance.length, 1);
  assert.equal(body.attendance[0].date, TODAY);
});

test('a window nobody could want is refused', async () => {
  const { status } = await summary('principal', '?days=500');
  assert.equal(status, 400);
});

// --------------------------------------------------------------------- fees

test('fees collected is today’s money received, in rupees with Indian grouping', async () => {
  // ₹1,500 + ₹2,000 + ₹300 on the main campus and ₹1,23,456 in the north.
  // Not the ₹9,999 order nobody paid, the ₹7,777 that was declined, or the
  // ₹600 that arrived after midnight here.
  const { body } = await summary('principal');
  const fees = kpi(body, 'fees_collected');
  assert.ok(fees, 'fees collected was not drawn');
  assert.equal(fees.value, '₹1,27,256');
  assert.equal(missing(body, 'fees_collected'), undefined);
});

test('the note is the month so far, and the delta is against the same days of last month', async () => {
  // September so far adds the ₹10,000 of the 2nd and not the ₹4,444 refunded
  // on the 3rd. 1-7 August had ₹50,000; the ₹99,000 of the 20th is outside
  // the span and does not count.
  const { body } = await summary('principal');
  const fees = kpi(body, 'fees_collected');
  assert.equal(fees.note, '₹1,37,256 this month');
  assert.equal(fees.delta, '+174.5% vs Aug');
  assert.equal(fees.deltaTone, 'good');
});

test('a payment not yet received is not fees collected', async () => {
  // Pending, failed and refunded payments all carry a paid_at in these
  // fixtures, so the status is the only thing keeping them out.
  const { body } = await summary('principal', `?branchId=${school.branchId}`);
  const fees = kpi(body, 'fees_collected');
  assert.equal(fees.value, '₹3,800');
  assert.equal(fees.note, '₹13,800 this month');
  // Less than the same days of August, so this one is bad news.
  assert.equal(fees.delta, '-72.4% vs Aug');
  assert.equal(fees.deltaTone, 'bad');
});

test('fees are the school’s day, not Greenwich’s', async () => {
  // The ₹300 paid at 01:30 here is today's; the ₹600 paid at 00:30 tomorrow
  // here is tomorrow's, though both are the other day in UTC.
  const tomorrow = await on('2026-09-08', () => summary('principal', `?branchId=${school.branchId}`));
  assert.equal(kpi(tomorrow.body, 'fees_collected').value, '₹600');
});

test('fees are filtered to the campus asked for', async () => {
  const north = await summary('principal', `?branchId=${school.northId}`);
  const fees = kpi(north.body, 'fees_collected');
  assert.equal(fees.value, '₹1,23,456');
  assert.equal(fees.note, '₹1,23,456 this month');
  // Nothing in the north last August, so there is nothing to compare with -
  // not "+∞%".
  assert.equal(fees.delta, null);
  assert.equal(fees.deltaTone, null);
});

test('fees are the money for the students this person reaches', async () => {
  // Accounts holds the main campus and not the north.
  const accounts = await summary('accounts');
  assert.equal(kpi(accounts.body, 'fees_collected').value, '₹3,800');

  // A class teacher who may read fees sees their own section's: ₹2,000 for
  // the one child in B who paid today, and nothing of A's.
  const teacher = await summary('teacherB');
  assert.equal(kpi(teacher.body, 'fees_collected').value, '₹2,000');
  assert.equal(kpi(teacher.body, 'fees_collected').note, '₹2,000 this month');
});

test('another school’s money is not this school’s fees', async () => {
  // Other School took ₹77,777 today. Every Dash School figure is exact, so a
  // query that leaked it would be off by exactly that.
  const { body } = await summary('principal');
  assert.equal(kpi(body, 'fees_collected').value, '₹1,27,256');
});

test('with the module and no payments, fees collected is ₹0, not unavailable', async () => {
  const { body } = await summary('principal', `?branchId=${school.eastId}`);
  const fees = kpi(body, 'fees_collected');
  assert.equal(fees.value, '₹0');
  assert.equal(fees.note, '₹0 this month');
  assert.equal(fees.delta, null);
  assert.equal(missing(body, 'fees_collected'), undefined);
});

test('without invoicing_payments, fees are not yours to see', async () => {
  const { body } = await summary('teacherA');
  assert.equal(kpi(body, 'fees_collected'), undefined);
  const panel = missing(body, 'fees_collected');
  assert.equal(panel.reason, 'no_permission');
  assert.equal(panel.item, null);
});

// -------------------------------------------------------------------- staff

test('staff on leave is approved leave covering today, of the staff reached', async () => {
  // One on each campus. Not the pending request, the rejected one, the
  // cancelled one, the leave that ended on Friday, the one starting tomorrow,
  // or the approved leave of somebody who has left - who is not staff either.
  const { body } = await summary('principal');
  const leave = kpi(body, 'staff_on_leave');
  assert.ok(leave, 'staff on leave was not drawn');
  assert.equal(leave.value, '2');
  assert.equal(leave.note, 'of 5 staff');
  assert.equal(leave.delta, null);
  assert.equal(missing(body, 'staff_on_leave'), undefined);
});

test('leave that does not cover today is not on leave today', async () => {
  // The day after: m1's leave runs to the 9th and m3's approved leave starts
  // on the 8th. n1's single day was the 7th.
  const { body } = await on('2026-09-08', () => summary('principal'));
  assert.equal(kpi(body, 'staff_on_leave').value, '2');
  const later = await on('2026-09-11', () => summary('principal'));
  assert.equal(kpi(later.body, 'staff_on_leave').value, '0');
});

test('staff on leave is filtered to the campus asked for', async () => {
  const main = await summary('principal', `?branchId=${school.branchId}`);
  assert.equal(kpi(main.body, 'staff_on_leave').value, '1');
  assert.equal(kpi(main.body, 'staff_on_leave').note, 'of 3 staff');

  const north = await summary('principal', `?branchId=${school.northId}`);
  assert.equal(kpi(north.body, 'staff_on_leave').value, '1');
  assert.equal(kpi(north.body, 'staff_on_leave').note, 'of 2 staff');
});

test('staff on leave is the staff this person reaches', async () => {
  // HR for the north campus reaches the north's register and nobody else's,
  // even when they ask for the main campus by name.
  const own = await summary('hrNorth');
  assert.equal(kpi(own.body, 'staff_on_leave').value, '1');
  assert.equal(kpi(own.body, 'staff_on_leave').note, 'of 2 staff');

  const asked = await summary('hrNorth', `?branchId=${school.branchId}`);
  assert.equal(kpi(asked.body, 'staff_on_leave').value, '0');
});

test('another school’s staff are not on this school’s leave', async () => {
  // Other School has one person on approved leave today.
  const { body } = await summary('principal');
  assert.equal(kpi(body, 'staff_on_leave').value, '2');
  assert.equal(kpi(body, 'staff_on_leave').note, 'of 5 staff');
});

test('with the module and nobody on leave, staff on leave is 0, not unavailable', async () => {
  const { body } = await summary('principal', `?branchId=${school.eastId}`);
  const leave = kpi(body, 'staff_on_leave');
  assert.equal(leave.value, '0');
  // The school has staff; none of them is on this campus.
  assert.equal(leave.note, 'Nobody on the register you reach');
});

test('a school with nobody on the staff register says so plainly', async () => {
  // Reported by the owner: "nobody you reach" reads like a permissions
  // problem to a school that simply has not added its staff yet.
  const { status, body } = await summary('newHead');
  assert.equal(status, 200);
  const leave = kpi(body, 'staff_on_leave');
  assert.equal(leave.value, '0');
  assert.equal(leave.note, 'No staff on the register yet');
});

test('without staff_hr_payroll, staff on leave is not yours to see', async () => {
  for (const who of ['teacherA', 'accounts', 'teacherB']) {
    const { body } = await summary(who);
    assert.equal(kpi(body, 'staff_on_leave'), undefined, who);
    assert.equal(missing(body, 'staff_on_leave').reason, 'no_permission', who);
  }
});

// ---------------------------------------------------------------- teachers

const parts = (k) => Object.fromEntries(k.parts.map((p) => [p.key, p]));

test('teachers today: available is highlighted, on leave beside it', async () => {
  // Four teachers: m1 and n1 on approved leave today, m2 in, and the north
  // campus's suspended teacher in neither part. m3 is not a teacher, and the
  // leaver is nobody's teacher any more.
  const { body } = await summary('principal');
  const t = kpi(body, 'teachers_today');
  assert.ok(t, 'teachers today was not drawn');
  assert.equal(t.value, '1');
  assert.equal(t.note, 'of 4 teachers');
  const p = parts(t);
  assert.deepEqual(p.available, { key: 'available', label: 'Available', value: '1', highlight: true });
  assert.deepEqual(p.on_leave, { key: 'on_leave', label: 'On leave', value: '2', highlight: false });
  assert.equal(missing(body, 'teachers_today'), undefined);
  // The staff tile still counts everybody, and no other tile grew parts.
  assert.equal(kpi(body, 'staff_on_leave').value, '2');
  for (const other of body.kpis.filter((k) => k.key !== 'teachers_today')) {
    assert.equal(other.parts, undefined, other.key);
  }
});

test('teachers on leave are the leave that covers today, and only teachers', async () => {
  // The 8th: m1 is still away, n1 is back, and m3's leave has begun - but m3
  // runs the office, so the staff tile counts them and this one does not.
  const { body } = await on('2026-09-08', () => summary('principal'));
  assert.equal(kpi(body, 'staff_on_leave').value, '2');
  const p = parts(kpi(body, 'teachers_today'));
  assert.equal(p.on_leave.value, '1');
  assert.equal(p.available.value, '2');

  const later = await on('2026-09-11', () => summary('principal'));
  const q = parts(kpi(later.body, 'teachers_today'));
  assert.equal(q.on_leave.value, '0');
  assert.equal(q.available.value, '3');
});

test('teachers today is filtered to the campus asked for', async () => {
  const main = kpi((await summary('principal', `?branchId=${school.branchId}`)).body, 'teachers_today');
  assert.equal(main.note, 'of 2 teachers');
  assert.equal(parts(main).available.value, '1');
  assert.equal(parts(main).on_leave.value, '1');

  // North: one away and one suspended, so nobody is available - a true zero.
  const north = kpi((await summary('principal', `?branchId=${school.northId}`)).body, 'teachers_today');
  assert.equal(north.note, 'of 2 teachers');
  assert.equal(parts(north).available.value, '0');
  assert.equal(parts(north).on_leave.value, '1');
});

test('teachers today is the staff this person reaches', async () => {
  const own = kpi((await summary('hrNorth')).body, 'teachers_today');
  assert.equal(own.note, 'of 2 teachers');
  assert.equal(parts(own).on_leave.value, '1');

  const asked = kpi((await summary('hrNorth', `?branchId=${school.branchId}`)).body, 'teachers_today');
  assert.equal(asked.value, '0');
  assert.equal(asked.note, 'No teachers on the register you reach');
});

test('another school’s teachers are not this school’s', async () => {
  // Other School has a teacher on approved leave today.
  const t = kpi((await summary('principal')).body, 'teachers_today');
  assert.equal(t.note, 'of 4 teachers');
  assert.equal(parts(t).on_leave.value, '2');
});

test('a school with no teachers on the register says so plainly', async () => {
  const t = kpi((await summary('newHead')).body, 'teachers_today');
  assert.equal(t.value, '0');
  assert.equal(t.note, 'No teachers on the register yet');
});

test('without staff_hr_payroll, teachers today is not yours to see', async () => {
  for (const who of ['teacherA', 'accounts', 'teacherB']) {
    const { body } = await summary(who);
    assert.equal(kpi(body, 'teachers_today'), undefined, who);
    assert.equal(missing(body, 'teachers_today').reason, 'no_permission', who);
  }
});

// ------------------------------------------------------- what is not there

test('the panel with nothing behind it is named, not dropped', async () => {
  // A dashboard that quietly draws a card fewer looks finished and is not;
  // one that draws a zero is worse, because somebody reads a zero as a fact.
  const { body } = await summary('principal');
  const panel = missing(body, 'at_risk_students');
  assert.ok(panel, 'at_risk_students was silently dropped');
  assert.equal(panel.reason, 'no_data_yet');
  assert.equal(panel.item, 'S4-AI-03');
  // And it is the only one: fees and leave are built.
  assert.deepEqual(
    body.unavailable.map((u) => u.key),
    ['at_risk_students'],
  );
});

test('"not built yet" and "not yours to see" are different answers', async () => {
  // The principal may see the AI insights and there are none. Accounts may not
  // see attendance at all. A dashboard that said the same thing to both would
  // be telling one of them a lie.
  const principal = await summary('principal');
  assert.equal(missing(principal.body, 'at_risk_students').reason, 'no_data_yet');

  const accounts = await summary('accounts');
  const attendance = missing(accounts.body, 'attendance_today');
  assert.equal(attendance.reason, 'no_permission');
  // No item id: there is nothing for them to wait for, only somebody to ask.
  assert.equal(attendance.item, null);
  assert.equal(kpi(accounts.body, 'attendance_today'), undefined);
  assert.equal(missing(accounts.body, 'at_risk_students').reason, 'no_permission');
});

test('somebody who cannot see students at all is refused the dashboard', async () => {
  const { status } = await summary(null);
  assert.equal(status, 401);
});

test('a teacher sees their own attendance, not the school’s', async () => {
  // Four children in section A, all marked, one late.
  const { body } = await summary('teacherA');
  assert.equal(kpi(body, 'attendance_today').value, '75.0%');
  assert.match(kpi(body, 'attendance_today').note, /3 of 4/);
});

// ------------------------------------------------------------- the calendar

test('the school day and the month spans are computed in India', async () => {
  const { schoolDay, monthSpans } = await import('../dist/dash/dash.service.js');
  // 23:00 UTC on the 6th is 04:30 on the 7th here.
  assert.equal(schoolDay(new Date('2026-09-06T23:00:00Z')), '2026-09-07');
  assert.equal(schoolDay(new Date('2026-09-06T18:00:00Z')), '2026-09-06');

  assert.deepEqual(monthSpans('2026-09-07'), {
    monthStart: '2026-09-01',
    previousStart: '2026-08-01',
    previousEnd: '2026-08-07',
    previousMonth: 'Aug',
  });
  // The 31st of March against the whole of February, not a 31st February.
  assert.equal(monthSpans('2027-03-31').previousEnd, '2027-02-28');
  // January against December of the year before.
  assert.equal(monthSpans('2027-01-15').previousStart, '2026-12-01');
});
