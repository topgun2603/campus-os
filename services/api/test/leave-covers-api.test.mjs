import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Approving a teacher's leave raises the covers it needs (S3-API-08).
 *
 * The approval and the covers are one transaction and one audit trail, so what
 * is checked is both halves at once: that approving leaves an unassigned
 * substitution for every lesson on a day the school sits, that nothing is
 * assigned by it, that deciding twice doubles nothing, that a closed day
 * (weekly off or calendar holiday) raises nothing, that withdrawing the
 * approval takes the unassigned covers back and leaves the assigned ones to a
 * person, and that another school sees none of it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_leave_covers_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
// 2026-10-19 is a Monday.
const MON = '2026-10-19';
const TUE = '2026-10-20';
const WED = '2026-10-21';
const SUN = '2026-10-25';
const FRI = '2026-10-30';
const SAT = '2026-10-31';

let owner;
let app;
let base;
let s;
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

  s = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.hr = await signIn('cover-school', 'hr@cover.example');
  token.teacher = await signIn('cover-school', 'teacher@cover.example');
  token.lonely = await signIn('lonely-school', 'hr@lonely.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token[who]}`,
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const decide = (leaveId, who, status, note) =>
  call('POST', `staff/leave/${leaveId}/decision`, who, { status, ...(note ? { note } : {}) });

const covers = async (leaveId, status) =>
  (
    await owner.query(
      `SELECT id, status, substitute_staff_id, to_char(on_date, 'YYYY-MM-DD') AS on_date
         FROM substitution WHERE leave_request_id = $1 ${status ? 'AND status = $2' : ''}
        ORDER BY on_date, id`,
      status ? [leaveId, status] : [leaveId],
    )
  ).rows;

const auditCount = async (action, entityId) =>
  Number(
    (
      await owner.query('SELECT count(*) AS n FROM audit_event WHERE action = $1 AND entity_id = $2', [
        action,
        entityId,
      ])
    ).rows[0].n,
  );

const askForLeave = async (tenantId, staffId, startsOn, endsOn, days, status = 'pending') =>
  (
    await owner.query(
      `INSERT INTO leave_request (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 = 'approved' THEN now() END) RETURNING id`,
      [tenantId, staffId, tenantId === s.tenant ? s.casual : s.lonelyCasual, startsOn, endsOn, days, status],
    )
  ).rows[0].id;

// -------------------------------------------------------------- approving

test('approving leave raises one unassigned cover per lesson on a day the school sits', async () => {
  // Iyer teaches Mon p1, Mon p2, Tue p1, Sat p1 and Sun p3. Sunday is the
  // default weekly off and Tuesday is a holiday on the calendar.
  s.iyerLeave = await askForLeave(s.tenant, s.iyer, MON, SUN, 7);
  const { status, body } = await decide(s.iyerLeave, 'hr', 'approved');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'approved');
  assert.equal(body.coversRaised, 3);

  const raised = await covers(s.iyerLeave);
  assert.deepEqual(
    raised.map((c) => c.on_date),
    [MON, MON, '2026-10-24'],
  );
  // Nobody is assigned by an approval: that stays a person's call.
  assert.ok(raised.every((c) => c.status === 'unassigned' && c.substitute_staff_id === null));

  const row = (
    await owner.query(
      'SELECT absent_staff_id, section_id, timetable_entry_id FROM substitution WHERE id = $1',
      [raised[0].id],
    )
  ).rows[0];
  assert.equal(row.absent_staff_id, s.iyer);
  assert.equal(row.section_id, s.eightA);
  assert.ok(row.timetable_entry_id);
});

test('the approval and its covers share one audit trail', async () => {
  const { rows } = await owner.query(
    `SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'leave.approved'`,
    [s.iyerLeave],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].after.coversRaised, 3);
  for (const c of await covers(s.iyerLeave)) {
    assert.equal(await auditCount('substitution.raised', c.id), 1);
  }
});

test('approving twice does not double the covers', async () => {
  const again = await decide(s.iyerLeave, 'hr', 'approved');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.coversRaised, 0);
  assert.equal((await covers(s.iyerLeave)).length, 3);
  assert.equal(await auditCount('leave.approved', s.iyerLeave), 1);
});

test('a lesson already covered is not raised a second time', async () => {
  // Kapoor teaches Wed p1 and p2. The p1 cover was raised by hand already.
  const lesson = (
    await owner.query(
      'SELECT id FROM timetable_entry WHERE teacher_staff_id = $1 AND day_of_week = 3 AND period_id = $2',
      [s.kapoor, s.p1],
    )
  ).rows[0].id;
  const manual = await call('POST', 'timetable/substitutions', 'hr', { timetableEntryId: lesson, onDate: WED });
  assert.equal(manual.status, 201, JSON.stringify(manual.body));

  const leave = await askForLeave(s.tenant, s.kapoor, WED, WED, 0.5);
  const { status, body } = await decide(leave, 'hr', 'approved');
  assert.equal(status, 201, JSON.stringify(body));
  // A half day is the whole day's lessons; the covered one is skipped.
  assert.equal(body.coversRaised, 1);
  const onWed = await owner.query(
    `SELECT count(*)::int AS n FROM substitution
      WHERE absent_staff_id = $1 AND on_date = $2 AND status <> 'cancelled'`,
    [s.kapoor, WED],
  );
  assert.equal(onWed.rows[0].n, 2);
});

test('a weekday the campus never opens raises nothing, whatever the grid holds', async () => {
  await owner.query(
    `INSERT INTO campus_weekly_off (tenant_id, branch_id, off_days, updated_by_label)
     VALUES ($1, $2, ARRAY[6, 7]::smallint[], 'test')`,
    [s.tenant, s.main],
  );
  try {
    // Shah teaches Fri p1 and Sat p2; Saturday is now off.
    const leave = await askForLeave(s.tenant, s.shah, FRI, SAT, 2);
    const { status, body } = await decide(leave, 'hr', 'approved');
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.coversRaised, 1);
    assert.deepEqual(
      (await covers(leave)).map((c) => c.on_date),
      [FRI],
    );
  } finally {
    await owner.query('DELETE FROM campus_weekly_off WHERE branch_id = $1', [s.main]);
  }
});

// ------------------------------------------------------------- failure paths

test('rejecting leave raises nothing', async () => {
  const leave = await askForLeave(s.tenant, s.nair, MON, MON, 1);
  const { status, body } = await decide(leave, 'hr', 'rejected', 'Exams that week');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'rejected');
  assert.equal(body.coversRaised, 0);
  assert.equal((await covers(leave)).length, 0);
});

test('rejecting an approved leave withdraws its unassigned covers', async () => {
  const leave = await askForLeave(s.tenant, s.nair, MON, MON, 1);
  assert.equal((await decide(leave, 'hr', 'approved')).body.coversRaised, 1);
  const { status, body } = await decide(leave, 'hr', 'rejected');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.coversWithdrawn, 1);
  assert.equal((await covers(leave, 'unassigned')).length, 0);
  assert.equal((await covers(leave, 'cancelled')).length, 1);
});

test('cancelling approved leave withdraws the covers nobody was assigned to', async () => {
  // Hand one of Iyer's three covers to Dutt first.
  const [first] = await covers(s.iyerLeave);
  const assigned = await call('POST', `timetable/substitutions/${first.id}/assign`, 'hr', {
    substituteStaffId: s.dutt,
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

  const { status, body } = await decide(s.iyerLeave, 'hr', 'cancelled', 'Plans changed');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'cancelled');
  assert.equal(body.coversWithdrawn, 2);
  assert.equal(body.coversStillAssigned, 1);

  assert.equal((await covers(s.iyerLeave, 'cancelled')).length, 2);
  // The assigned one stands: a person told another person to be somewhere.
  const standing = await covers(s.iyerLeave, 'assigned');
  assert.equal(standing.length, 1);
  assert.equal(standing[0].substitute_staff_id, s.dutt);

  const stamp = (await owner.query('SELECT decided_at FROM leave_request WHERE id = $1', [s.iyerLeave])).rows[0];
  assert.equal(stamp.decided_at, null);
  const event = (
    await owner.query(`SELECT after FROM audit_event WHERE action = 'leave.cancelled' AND entity_id = $1`, [
      s.iyerLeave,
    ])
  ).rows[0];
  assert.equal(event.after.coversWithdrawn, 2);
  for (const c of await covers(s.iyerLeave, 'cancelled')) {
    assert.equal(await auditCount('substitution.cancelled', c.id), 1);
  }
});

test('a cancelled leave cannot be approved again, and cancelling twice is harmless', async () => {
  const revived = await decide(s.iyerLeave, 'hr', 'approved');
  assert.equal(revived.status, 409);
  assert.match(revived.body.message, /cancelled/);
  const again = await decide(s.iyerLeave, 'hr', 'cancelled');
  assert.equal(again.status, 201);
  assert.equal(again.body.coversWithdrawn, 0);
  assert.equal((await covers(s.iyerLeave)).length, 3);
});

test('a pending leave can be cancelled without anything to withdraw', async () => {
  const leave = await askForLeave(s.tenant, s.nair, WED, WED, 1);
  const { status, body } = await decide(leave, 'hr', 'cancelled');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.coversWithdrawn, 0);
});

test('an overlapping approval still loses with a 409, and raises no covers', async () => {
  await askForLeave(s.tenant, s.dutt, FRI, FRI, 1, 'approved');
  const clash = await askForLeave(s.tenant, s.dutt, FRI, SAT, 2);
  const { status } = await decide(clash, 'hr', 'approved');
  assert.equal(status, 409);
  assert.equal((await covers(clash)).length, 0);
  assert.equal(
    (await owner.query('SELECT status FROM leave_request WHERE id = $1', [clash])).rows[0].status,
    'pending',
  );
});

test('a teacher who only reads the register may not decide leave', async () => {
  const leave = await askForLeave(s.tenant, s.nair, TUE, TUE, 1);
  const { status } = await decide(leave, 'teacher', 'approved');
  assert.equal(status, 403);
  assert.equal((await covers(leave)).length, 0);
});

test('a lesson with no eligible substitute is still raised, and the shortlist is empty', async () => {
  const leave = await askForLeave(s.lonelyTenant, s.ward, MON, MON, 1);
  const { status, body } = await decide(leave, 'lonely', 'approved');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.coversRaised, 1);

  const [cover] = await covers(leave);
  assert.equal(cover.status, 'unassigned');
  const ranking = await call('GET', `timetable/substitutions/${cover.id}/candidates`, 'lonely');
  assert.equal(ranking.status, 200, JSON.stringify(ranking.body));
  assert.deepEqual(ranking.body.candidates, []);
  // The gap stays visible rather than being filled by anyone.
  const day = await call('GET', `timetable/substitutions?branchId=${s.lonelyBranch}&onDate=${MON}`, 'lonely');
  assert.equal(day.body.items.length, 1);
  assert.equal(day.body.items[0].status, 'unassigned');
  assert.equal(day.body.items[0].substituteStaffId, null);
});

// ---------------------------------------------------------- another school

test('another school cannot decide this leave and sees none of its covers', async () => {
  const leave = await askForLeave(s.tenant, s.nair, MON, MON, 1);
  const { status } = await decide(leave, 'lonely', 'approved');
  assert.ok(status === 403 || status === 404, `got ${status}`);
  assert.equal(
    (await owner.query('SELECT status FROM leave_request WHERE id = $1', [leave])).rows[0].status,
    'pending',
  );
  assert.equal((await covers(leave)).length, 0);

  // Cover-school's Monday has covers; asking lonely-school's token for that
  // campus yields nothing.
  const theirs = await call('GET', `timetable/substitutions?branchId=${s.main}&onDate=${MON}`, 'lonely');
  assert.ok(theirs.status === 403 || (theirs.status === 200 && theirs.body.items.length === 0));

  const raw = await owner.query('SELECT tenant_id, count(*)::int AS n FROM substitution GROUP BY tenant_id');
  const byTenant = Object.fromEntries(raw.rows.map((r) => [r.tenant_id, r.n]));
  assert.ok(byTenant[s.tenant] > 0);
  assert.equal(byTenant[s.lonelyTenant], 1);
});

// ------------------------------------------------------------------ fixture

async function buildSchool() {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'cover-school',
    'Cover School',
  ]);
  const lonelyTenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'lonely-school',
    'Lonely School',
  ]);
  const branch = (t) =>
    one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t]);
  const main = await branch(tenant);
  const lonelyBranch = await branch(lonelyTenant);

  const section = async (t, b, className, name) => {
    const classId = await one(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, 8) RETURNING id`,
      [t, b, YEAR, className],
    );
    return one('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
      t,
      classId,
      name,
    ]);
  };
  const eightA = await section(tenant, main, 'Grade 8', 'A');
  const lonelyA = await section(lonelyTenant, lonelyBranch, 'Grade 8', 'A');

  const period = (t, b, ordinal, starts, ends) =>
    one(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [t, b, YEAR, ordinal, `Period ${ordinal}`, starts, ends],
    );
  const p1 = await period(tenant, main, 1, '08:40', '09:30');
  const p2 = await period(tenant, main, 2, '09:30', '10:20');
  const p3 = await period(tenant, main, 3, '10:50', '11:40');
  const lonelyP1 = await period(lonelyTenant, lonelyBranch, 1, '08:40', '09:30');

  let n = 0;
  const staff = (t, b, name) => {
    n += 1;
    return one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category)
       VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching') RETURNING id`,
      [t, b, `EMP-${n}`, name],
    );
  };
  const iyer = await staff(tenant, main, 'Ramesh Iyer');
  const nair = await staff(tenant, main, 'Anita Nair');
  const kapoor = await staff(tenant, main, 'Meera Kapoor');
  const dutt = await staff(tenant, main, 'Arun Dutt');
  const shah = await staff(tenant, main, 'Vikram Shah');
  const ward = await staff(lonelyTenant, lonelyBranch, 'Wanda Ward');

  // Every lesson is 8-A's, in a slot no other lesson of 8-A or of the same
  // teacher holds.
  const lesson = (t, b, sectionId, periodId, dow, teacher) =>
    owner.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, teacher_staff_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [t, b, sectionId, periodId, dow, teacher],
    );
  await lesson(tenant, main, eightA, p1, 1, iyer);
  await lesson(tenant, main, eightA, p2, 1, iyer);
  await lesson(tenant, main, eightA, p1, 2, iyer);
  await lesson(tenant, main, eightA, p1, 6, iyer);
  await lesson(tenant, main, eightA, p3, 7, iyer);
  await lesson(tenant, main, eightA, p1, 3, kapoor);
  await lesson(tenant, main, eightA, p2, 3, kapoor);
  await lesson(tenant, main, eightA, p1, 5, shah);
  await lesson(tenant, main, eightA, p2, 6, shah);
  await lesson(tenant, main, eightA, p2, 5, nair);
  await lesson(tenant, main, eightA, p3, 1, nair);
  await lesson(tenant, main, eightA, p3, 2, dutt);
  await lesson(lonelyTenant, lonelyBranch, lonelyA, lonelyP1, 1, ward);

  // A holiday on the Tuesday: the school is shut, the grid still holds it.
  await owner.query(
    `INSERT INTO school_calendar_entry
       (tenant_id, branch_id, kind, title, starts_on, ends_on, created_by_label, updated_by_label)
     VALUES ($1, $2, 'holiday', 'Founders Day', $3, $3, 'test', 'test')`,
    [tenant, main, TUE],
  );

  const casual = await one(
    `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave') RETURNING id`,
    [tenant],
  );
  const lonelyCasual = await one(
    `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave') RETURNING id`,
    [lonelyTenant],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const user = async (t, key, fullName, domain) => {
    const id = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [t, fullName, `${key}@${domain}`],
    );
    await auth.setPassword(t, id, PASSWORD);
    return id;
  };
  const role = (t, key) =>
    one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [t, key]);
  const cell = (t, roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [t, roleId, module, level],
    );
  const grant = (t, userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [t, userId, roleId],
    );

  const hrRole = await role(tenant, 'hr_head');
  await cell(tenant, hrRole, 'staff_hr_payroll', 'A');
  await cell(tenant, hrRole, 'roles_audit', 'W');
  await cell(tenant, hrRole, 'student_records', 'W');
  const teacherRole = await role(tenant, 'class_teacher');
  await cell(tenant, teacherRole, 'staff_hr_payroll', 'R');
  await cell(tenant, teacherRole, 'student_records', 'R');
  await grant(tenant, await user(tenant, 'hr', 'Hema HR', 'cover.example'), hrRole);
  await grant(tenant, await user(tenant, 'teacher', 'Tara Teacher', 'cover.example'), teacherRole);

  const lonelyRole = await role(lonelyTenant, 'hr_head');
  await cell(lonelyTenant, lonelyRole, 'staff_hr_payroll', 'A');
  await cell(lonelyTenant, lonelyRole, 'roles_audit', 'W');
  await cell(lonelyTenant, lonelyRole, 'student_records', 'W');
  await grant(lonelyTenant, await user(lonelyTenant, 'hr', 'Lena HR', 'lonely.example'), lonelyRole);

  return {
    tenant,
    lonelyTenant,
    main,
    lonelyBranch,
    eightA,
    p1,
    p2,
    p3,
    iyer,
    nair,
    kapoor,
    dutt,
    shah,
    ward,
    casual,
    lonelyCasual,
  };
}
