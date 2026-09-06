import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * GET /v1/dash/summary.
 *
 * The design system draws four KPIs and this build has data for one of them,
 * so most of these tests are about the three that are missing: that they are
 * named rather than dropped, and that "nobody has built this" and "you may not
 * see this" come back as different answers.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_dash_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const TODAY = '2026-09-07';
const YESTERDAY = '2026-09-04';

let owner;
let app;
let base;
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

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'accounts']) {
    token[who] = await signIn(`${who.toLowerCase()}@dash.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'dash-school', email, password: PASSWORD }),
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

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('dash-school', 'Dash School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branchId],
  );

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
    accounts: await user('accounts'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', null],
  ]) {
    const s = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, c.rows[0].id, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  let n = 0;
  const student = async (sectionId, status = 'enrolled') => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, `ADM-${n}`, `Child ${n}`, sectionId, status],
    );
    return rows[0].id;
  };

  // Four in A, two in B, and one who has left.
  const inA = [await student(section.A), await student(section.A), await student(section.A), await student(section.A)];
  const inB = [await student(section.B), await student(section.B)];
  await student(section.B, 'alumni');

  const mark = (studentId, date, state, periodId = null) =>
    owner.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, period_id, state, source,
          marked_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'teacher', $7, $8, $9)`,
      [
        tenantId,
        branchId,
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
    accounts: await role('accounts'),
  };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, roleId, module, level],
    );

  await cell(roles.principal, 'student_records', 'W');
  await cell(roles.principal, 'attendance', 'W');
  // The principal's row from the matrix: they may see money, staff and the AI
  // insights. There is simply none of any of it to see yet, which is the whole
  // distinction these tests are about.
  await cell(roles.principal, 'invoicing_payments', 'A');
  await cell(roles.principal, 'staff_hr_payroll', 'A');
  await cell(roles.principal, 'ai_student_insights', 'W');

  await cell(roles.class_teacher, 'student_records', 'R');
  await cell(roles.class_teacher, 'attendance', 'W');

  // Accounts reads students and never attendance, which is the matrix's row.
  await cell(roles.accounts, 'student_records', 'R');
  await cell(roles.accounts, 'invoicing_payments', 'W');

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.accounts, roles.accounts, branchId, null);

  return { tenantId, branchId, section, people, inA, inB };
}

// --------------------------------------------------------------------- kpis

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

test('the roll counts the students this person reaches', async () => {
  // A class teacher's dashboard counting nineteen hundred children they cannot
  // open is a dashboard about somebody else.
  const principal = await summary('principal');
  assert.equal(kpi(principal.body, 'students_enrolled').value, '6');

  const teacher = await summary('teacherA');
  assert.equal(kpi(teacher.body, 'students_enrolled').value, '4');
  assert.match(kpi(teacher.body, 'students_enrolled').note, /classes you reach/);
});

test('a student who has left is not on the roll', async () => {
  const { body } = await summary('principal');
  assert.equal(kpi(body, 'students_enrolled').value, '6');
});

test('the unmarked count is neutral, not an alarm', async () => {
  // At nine in the morning most registers are legitimately unmarked. Colouring
  // that red every morning teaches people to ignore the colour.
  const { body } = await summary('principal');
  const unmarked = kpi(body, 'registers_unmarked');
  assert.equal(unmarked.value, '1');
  assert.equal(unmarked.deltaTone, 'neutral');
});

// -------------------------------------------------------------------- chart

test('the chart has one point per day that has marks, oldest first', async () => {
  const { body } = await summary('principal');
  assert.deepEqual(
    body.attendance.map((p) => p.date),
    [YESTERDAY, TODAY],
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

// ------------------------------------------------------- what is not there

test('the three panels with nothing behind them are named, not dropped', async () => {
  // A dashboard that quietly draws three fewer cards looks finished and is
  // not; one that draws three zeros is worse, because somebody reads a zero as
  // a fact.
  const { body } = await summary('principal');
  for (const key of ['fees_collected', 'staff_on_leave', 'at_risk_students']) {
    const panel = missing(body, key);
    assert.ok(panel, `${key} was silently dropped`);
    assert.equal(panel.reason, 'no_data_yet');
    assert.match(panel.item, /^S[0-9]-/);
  }
});

test('"not built yet" and "not yours to see" are different answers', async () => {
  // The principal may see money and there is none. Accounts may not see
  // attendance at all. A dashboard that said the same thing to both would be
  // telling one of them a lie.
  const principal = await summary('principal');
  assert.equal(missing(principal.body, 'fees_collected').reason, 'no_data_yet');

  const accounts = await summary('accounts');
  const attendance = missing(accounts.body, 'attendance_today');
  assert.equal(attendance.reason, 'no_permission');
  // No item id: there is nothing for them to wait for, only somebody to ask.
  assert.equal(attendance.item, null);
  assert.equal(kpi(accounts.body, 'attendance_today'), undefined);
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
