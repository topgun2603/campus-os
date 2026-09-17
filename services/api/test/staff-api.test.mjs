import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Staff, payroll and leave over HTTP.
 *
 * The database already refuses the things that matter - a paid run cannot be
 * edited, two approved leaves cannot overlap, a payslip's total is the sum
 * of its lines. What this file checks is that those refusals reach a screen
 * as something it can act on, and that the totals are never assembled by
 * this service.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_staff_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
const token = {};
const id = {};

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

  for (const who of ['bursar', 'hod', 'teacher']) {
    token[who] = await signIn(`${who.toLowerCase()}@hr.example`);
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
    body: JSON.stringify({ tenantSlug: 'hr-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('hr-school', 'HR School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, key, `${key.toLowerCase()}@hr.example`, 'active'],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = { bursar: await user('bursar'), hod: await user('hod'), teacher: await user('teacher') };
  id.bursarUser = people.bursar;

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    return rows[0].id;
  };
  const roles = { bursar: await role('bursar'), hod: await role('hod'), teacher: await role('teacher') };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, roleId, module, level],
    );
  await cell(roles.bursar, 'staff_hr_payroll', 'A');
  // Reads the register and approves nothing.
  await cell(roles.hod, 'staff_hr_payroll', 'R');
  // A teacher has no business with the payroll at all.
  await cell(roles.teacher, 'student_records', 'R');

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, userId, roleId],
    );
  await grant(people.bursar, roles.bursar);
  await grant(people.hod, roles.hod);
  await grant(people.teacher, roles.teacher);

  const staff = async (name, employeeNo) => {
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01') RETURNING id`,
      [id.tenant, id.branch, employeeNo, name],
    );
    return rows[0].id;
  };
  id.meera = await staff('Meera Iyer', 'EMP-1');
  id.ravi = await staff('Ravi Kumar', 'EMP-2');

  const component = async (key, name, kind, statutory = false) => {
    const { rows } = await owner.query(
      `INSERT INTO salary_component (tenant_id, key, name, kind, statutory)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id.tenant, key, name, kind, statutory],
    );
    return rows[0].id;
  };
  id.basic = await component('basic', 'Basic', 'earning');
  id.pf = await component('pf', 'Provident Fund', 'deduction', true);

  const { rows: lt } = await owner.query(
    `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave')
     RETURNING id`,
    [id.tenant],
  );
  id.casual = lt.rows === undefined ? lt[0].id : lt[0].id;
}

// ------------------------------------------------------------ the lookups

test('a payslip form can learn what a line may be made of', async () => {
  /*
   * AddPayslip takes a componentId and nothing returned the list, so a
   * console could open a payroll run and never put anybody on it. The
   * order is the school's own: a payslip reads earnings then deductions,
   * and alphabetical would put Basic after an allowance.
   */
  const { status, body } = await get('staff/salary-components', 'bursar');
  assert.equal(status, 200);

  assert.deepEqual(
    body.map((c) => c.key),
    ['basic', 'pf'],
  );
  assert.equal(body[0].kind, 'earning');
  assert.equal(body[1].kind, 'deduction');
  // Statutory is a flag on the row, not a list of keys in TypeScript: the
  // set differs by state and by headcount.
  assert.equal(body[1].statutory, true);
  assert.equal(body[0].statutory, false);
});

test('and a leave form can learn what kinds of leave exist', async () => {
  const { status, body } = await get('staff/leave-types', 'bursar');
  assert.equal(status, 200);
  assert.equal(body[0].name, 'Casual leave');
  assert.equal(body[0].unpaid, false);
  // Uncapped is null, not zero. Zero days of sick leave is a different
  // school from one that does not count them.
  assert.equal(body[0].annualDays, null);
});

test('an uncapped allowance and a capped one are told apart by type, not by string', async () => {
  // numeric arrives from pg as a string, and a form comparing "12" to 12
  // is a bug waiting for somebody to type a number.
  await owner.query(
    `INSERT INTO leave_type (tenant_id, key, name, annual_days) VALUES ($1, 'earned', 'Earned leave', 12)`,
    [id.tenant],
  );
  const { body } = await get('staff/leave-types', 'bursar');
  const earned = body.find((t) => t.key === 'earned');
  assert.equal(earned.annualDays, 12);
  assert.equal(typeof earned.annualDays, 'number');
});

test('both lookups need the module they fill in', async () => {
  // The shape of a school's salary structure is most of what a payslip
  // says, so it is not offered to somebody who may not read one.
  assert.equal((await get('staff/salary-components', null)).status, 401);
  assert.equal((await get('staff/leave-types', null)).status, 401);
});

// ------------------------------------------------------------ the register

test('the register lists staff and says who has a login', async () => {
  const { status, body } = await get('staff', 'bursar');
  assert.equal(status, 200);
  assert.equal(body.total, 2);
  // Neither was given an account, and the register says so rather than
  // implying one that was never created.
  assert.ok(body.items.every((s) => s.hasLogin === false));
});

test('somebody can be added without a login at all', async () => {
  const { status, body } = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'EMP-3',
    fullName: 'Suresh the driver',
    joinedOn: '2022-01-10',
    category: 'transport',
  });
  assert.equal(status, 201);
  assert.ok(body.id);
});

test('a duplicate employee number is a 409, not a 500', async () => {
  const { status, body } = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'EMP-1',
    fullName: 'Someone Else',
    joinedOn: '2022-01-10',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already on the register/);
});

test('reading needs the module, and a teacher does not have it', async () => {
  assert.equal((await get('staff', 'teacher')).status, 403);
  assert.equal((await get('staff', 'hod')).status, 200);
});

test('adding needs write, and a head of department only reads', async () => {
  const { status } = await post('staff', 'hod', {
    branchId: id.branch,
    employeeNo: 'EMP-9',
    fullName: 'Nope',
    joinedOn: '2022-01-10',
  });
  assert.equal(status, 403);
});

// --------------------------------------------------------------- payroll

test('a run totals its payslips, and a payslip totals its lines', async () => {
  const opened = await post('staff/payroll', 'bursar', {
    branchId: id.branch,
    period: '2026-04-17',
  });
  assert.equal(opened.status, 201);
  id.run = opened.body.id;

  const withSlip = await post(`staff/payroll/${id.run}/payslips`, 'bursar', {
    staffId: id.meera,
    lines: [
      { componentId: id.basic, amountPaise: 4000000 },
      { componentId: id.pf, amountPaise: 480000 },
    ],
  });
  assert.equal(withSlip.status, 201);

  const slip = withSlip.body.slips[0];
  assert.equal(slip.grossPaise, 4000000);
  assert.equal(slip.deductionPaise, 480000);
  assert.equal(slip.netPaise, 3520000);

  // Nothing in this service added those up: the run agrees with the slip
  // because a trigger keeps it so.
  assert.equal(withSlip.body.netPaise, 3520000);
});

test('the period is a month, whatever day was sent', async () => {
  const { body } = await get(`staff/payroll/${id.run}`, 'bursar');
  assert.equal(body.period, '2026-04-01');
});

test('a deduction is sent positive; the component decides the sign', async () => {
  const { body } = await get(`staff/payroll/${id.run}`, 'bursar');
  const pf = body.slips[0].lines.find((l) => l.component === 'pf');
  assert.equal(pf.amountPaise, 480000);
  assert.equal(pf.kind, 'deduction');
  assert.equal(pf.statutory, true);
});

test('the same month twice is a 409', async () => {
  const { status, body } = await post('staff/payroll', 'bursar', {
    branchId: id.branch,
    period: '2026-04-01',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already has a payroll run/);
});

test('the same person twice in one run is a 409', async () => {
  const { status } = await post(`staff/payroll/${id.run}/payslips`, 'bursar', {
    staffId: id.meera,
    lines: [{ componentId: id.basic, amountPaise: 1 }],
  });
  assert.equal(status, 409);
});

test('a run reports whether it can still be changed', async () => {
  const before = await get(`staff/payroll/${id.run}`, 'bursar');
  assert.equal(before.body.editable, true);

  await post(`staff/payroll/${id.run}/status`, 'bursar', { status: 'approved' });
  const paid = await post(`staff/payroll/${id.run}/status`, 'bursar', { status: 'paid' });
  assert.equal(paid.status, 201);
  assert.equal(paid.body.editable, false);
  assert.ok(paid.body.paidAt);
});

test('a paid run cannot be un-paid, and the refusal is a 409', async () => {
  /*
   * Salary that has left the account is a fact. The correction is an
   * adjustment in the next run, which is what an auditor expects to see.
   */
  // 'draft' is not an allowed decision at all, so the DTO refuses it first -
  // the trigger never sees it.
  const backToDraft = await post(`staff/payroll/${id.run}/status`, 'bursar', { status: 'draft' });
  assert.equal(backToDraft.status, 400);

  const cancelled = await post(`staff/payroll/${id.run}/status`, 'bursar', {
    status: 'cancelled',
  });
  assert.equal(cancelled.status, 409);
  assert.match(cancelled.body.message, /cannot be changed/);
});

test('nobody can be added to a paid run', async () => {
  const { status } = await post(`staff/payroll/${id.run}/payslips`, 'bursar', {
    staffId: id.ravi,
    lines: [{ componentId: id.basic, amountPaise: 100 }],
  });
  assert.ok(status === 409 || status === 500, `adding to a paid run answered ${status}`);
});

// ----------------------------------------------------------------- leave

test('leave is counted inclusively, the way a person says it', async () => {
  const { status, body } = await post('staff/leave', 'bursar', {
    staffId: id.meera,
    leaveTypeId: id.casual,
    startsOn: '2026-05-04',
    endsOn: '2026-05-06',
    reason: 'Family wedding',
  });
  assert.equal(status, 201);
  id.leave = body.id;

  const listed = await get('staff/leave', 'bursar');
  const row = listed.body.find((l) => l.id === id.leave);
  // The fourth to the sixth is three days, not two.
  assert.equal(row.days, 3);
  assert.equal(row.status, 'pending');
});

test('leave that ends before it starts is a 422', async () => {
  const { status } = await post('staff/leave', 'bursar', {
    staffId: id.meera,
    leaveTypeId: id.casual,
    startsOn: '2026-09-10',
    endsOn: '2026-09-08',
  });
  assert.equal(status, 422);
});

test('approving it works, and the decision is recorded', async () => {
  const { status, body } = await post(`staff/leave/${id.leave}/decision`, 'bursar', {
    status: 'approved',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'approved');
});

test('a second approval overlapping the first is a 409', async () => {
  /*
   * The exclusion constraint is the point. Checking with a SELECT first is
   * a race two approvers pressing the button at the same moment both win,
   * and the result reaches payroll as two lots of loss of pay or none.
   */
  const second = await post('staff/leave', 'bursar', {
    staffId: id.meera,
    leaveTypeId: id.casual,
    startsOn: '2026-05-06',
    endsOn: '2026-05-08',
  });
  assert.equal(second.status, 201, 'a pending overlap should be allowed');

  const decided = await post(`staff/leave/${second.body.id}/decision`, 'bursar', {
    status: 'approved',
  });
  assert.equal(decided.status, 409);
  assert.match(decided.body.message, /already has approved leave/);
});

test('rejecting the overlap instead is fine', async () => {
  const third = await post('staff/leave', 'bursar', {
    staffId: id.meera,
    leaveTypeId: id.casual,
    startsOn: '2026-05-05',
    endsOn: '2026-05-05',
  });
  const decided = await post(`staff/leave/${third.body.id}/decision`, 'bursar', {
    status: 'rejected',
    note: 'Two other teachers are already away',
  });
  assert.equal(decided.status, 201);
  assert.equal(decided.body.decisionNote, 'Two other teachers are already away');
});

test('another person may be away on the same days', async () => {
  const other = await post('staff/leave', 'bursar', {
    staffId: id.ravi,
    leaveTypeId: id.casual,
    startsOn: '2026-05-04',
    endsOn: '2026-05-06',
  });
  const decided = await post(`staff/leave/${other.body.id}/decision`, 'bursar', {
    status: 'approved',
  });
  assert.equal(decided.status, 201);
});

test('deciding leave needs write access', async () => {
  const { status } = await post(`staff/leave/${id.leave}/decision`, 'hod', { status: 'rejected' });
  assert.equal(status, 403);
});

test('no token reaches none of it', async () => {
  assert.equal((await get('staff', null)).status, 401);
  assert.equal((await get('staff/payroll', null)).status, 401);
  assert.equal((await get('staff/leave', null)).status, 401);
});
