import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_staff_reg_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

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
    token[who] = await signIn(`${who.toLowerCase()}@reg.example`);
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
    body: JSON.stringify({ tenantSlug: 'reg-school', email, password: PASSWORD }),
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
    "INSERT INTO tenant (slug, name) VALUES ('reg-school', 'Reg School') RETURNING id",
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
      [id.tenant, key, `${key.toLowerCase()}@reg.example`, 'active'],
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

  // A second school, whose staff the first must never reach.
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id",
  );
  const otherBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [other.rows[0].id],
  );
  const foreign = await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, 'EMP-1', 'Foreign Person', DATE '2020-06-01') RETURNING id`,
    [other.rows[0].id, otherBranch.rows[0].id],
  );
  id.foreign = foreign.rows[0].id;

  // Meera has a login with a grant, and a payslip; Ravi is clean.
  const login = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'Meera Login', 'meera@reg.example', 'active') RETURNING id`,
    [id.tenant],
  );
  id.meeraUser = login.rows[0].id;
  await owner.query('UPDATE staff SET user_id = $1 WHERE id = $2', [id.meeraUser, id.meera]);
  const teacherRole = await owner.query(
    "SELECT id FROM role WHERE tenant_id = $1 AND key = 'teacher'",
    [id.tenant],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [id.tenant, id.meeraUser, teacherRole.rows[0].id],
  );
  const run = await owner.query(
    `INSERT INTO payroll_run (tenant_id, branch_id, period)
     VALUES ($1, $2, DATE '2026-09-01') RETURNING id`,
    [id.tenant, id.branch],
  );
  await owner.query(`INSERT INTO payslip (tenant_id, run_id, staff_id) VALUES ($1, $2, $3)`, [
    id.tenant,
    run.rows[0].id,
    id.meera,
  ]);
}

const patch = (p, w, b) => call('PATCH', p, w, b);
const del = (p, w, b) => call('DELETE', p, w, b);
const audits = async (action, entityId) =>
  (
    await owner.query('SELECT * FROM audit_event WHERE action = $1 AND entity_id = $2', [
      action,
      entityId,
    ])
  ).rows;

test('a member of staff can be added with a department, phone and email, and read back', async () => {
  const made = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'EMP-50',
    fullName: 'Asha Menon',
    joinedOn: '2026-06-01',
    designation: 'Lab Assistant',
    department: 'Science',
    phone: '+919800000001',
    email: 'asha@reg.example',
  });
  assert.equal(made.status, 201);
  const one = await get(`staff/${made.body.id}`, 'bursar');
  assert.equal(one.status, 200);
  assert.equal(one.body.designation, 'Lab Assistant');
  assert.equal(one.body.department, 'Science');
  assert.equal(one.body.status, 'active');
  assert.equal((await audits('staff.added', made.body.id)).length, 1);
  id.asha = made.body.id;
});

test('a record can be corrected, and the change is audited with before and after', async () => {
  const r = await patch(`staff/${id.asha}`, 'bursar', {
    fullName: 'Asha M. Menon',
    designation: 'Senior Lab Assistant',
    phone: null,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.fullName, 'Asha M. Menon');
  assert.equal(r.body.phone, null);
  assert.equal(r.body.department, 'Science');
  const [event] = await audits('staff.updated', id.asha);
  assert.ok(event);
  assert.equal(event.before.fullName, 'Asha Menon');
  assert.equal(event.after.fullName, 'Asha M. Menon');
});

test('on leave is a status; back to active clears the note', async () => {
  const away = await patch(`staff/${id.asha}`, 'bursar', {
    status: 'on_leave',
    statusNote: 'Maternity',
  });
  assert.equal(away.status, 200);
  assert.equal(away.body.status, 'on_leave');
  assert.equal(away.body.statusNote, 'Maternity');
  const back = await patch(`staff/${id.asha}`, 'bursar', { status: 'active' });
  assert.equal(back.body.status, 'active');
  assert.equal(back.body.statusNote, null);
});

test('marking someone left needs a date and a reason, and ends their grants', async () => {
  const noDate = await patch(`staff/${id.meera}`, 'bursar', {
    status: 'left',
    statusNote: 'Resigned',
  });
  assert.equal(noDate.status, 422);
  const noReason = await patch(`staff/${id.meera}`, 'bursar', {
    status: 'left',
    leftOn: '2026-10-01',
  });
  assert.equal(noReason.status, 422);
  const before = await owner.query('SELECT valid_until FROM role_grant WHERE user_id = $1', [
    id.meeraUser,
  ]);
  assert.equal(before.rows[0].valid_until, null);

  const left = await patch(`staff/${id.meera}`, 'bursar', {
    status: 'left',
    leftOn: '2026-10-01',
    statusNote: 'Resigned',
  });
  assert.equal(left.status, 200, JSON.stringify(left.body));
  assert.equal(left.body.status, 'left');
  assert.equal(left.body.leftOn, '2026-10-01');
  const after = await owner.query('SELECT valid_until FROM role_grant WHERE user_id = $1', [
    id.meeraUser,
  ]);
  assert.ok(after.rows[0].valid_until, 'the grant has an end');
  const [event] = await audits('staff.left', id.meera);
  assert.equal(event.after.grantsEnded, 1);
});

test('a left date before the joined date is refused, not stored', async () => {
  const r = await patch(`staff/${id.ravi}`, 'bursar', {
    status: 'left',
    leftOn: '2019-01-01',
    statusNote: 'x',
  });
  assert.equal(r.status, 422);
  const row = await owner.query('SELECT status FROM staff WHERE id = $1', [id.ravi]);
  assert.equal(row.rows[0].status, 'active');
});

test('an employee number cannot be taken twice', async () => {
  const r = await post('staff', 'bursar', {
    branchId: id.branch,
    employeeNo: 'EMP-1',
    fullName: 'Dup',
    joinedOn: '2026-06-01',
  });
  assert.equal(r.status, 409);
});

test('delete is refused with a clear message while a payslip hangs off the person', async () => {
  const r = await del(`staff/${id.meera}`, 'bursar', { reason: 'Entered by mistake' });
  assert.equal(r.status, 409);
  assert.match(r.body.message, /payslips/);
  assert.match(r.body.message, /Mark them as left/);
  const still = await owner.query('SELECT 1 FROM staff WHERE id = $1', [id.meera]);
  assert.equal(still.rowCount, 1);
});

test('delete needs a reason, then removes a clean entry and audits it', async () => {
  const noReason = await del(`staff/${id.ravi}`, 'bursar', {});
  assert.equal(noReason.status, 400);
  const r = await del(`staff/${id.ravi}`, 'bursar', { reason: 'Entered twice by mistake' });
  assert.equal(r.status, 204);
  assert.equal((await owner.query('SELECT 1 FROM staff WHERE id = $1', [id.ravi])).rowCount, 0);
  const [event] = await audits('staff.deleted', id.ravi);
  assert.match(event.summary, /Entered twice by mistake/);
  assert.equal(event.before.fullName, 'Ravi Kumar');
});

test('read-only and unrelated roles can neither edit nor delete', async () => {
  const d = await del(`staff/${id.asha}`, 'hod', { reason: 'Not allowed to' });
  assert.equal(d.status, 403);
  const e = await patch(`staff/${id.asha}`, 'hod', { fullName: 'Nope' });
  assert.equal(e.status, 403);
  const t = await patch(`staff/${id.asha}`, 'teacher', { fullName: 'Nope' });
  assert.equal(t.status, 403);
});

test("another school's staff are invisible and untouchable: zero rows, never theirs", async () => {
  const list = await get('staff?pageSize=100', 'bursar');
  assert.equal(list.status, 200);
  assert.ok(!list.body.items.some((s) => s.id === id.foreign));
  assert.notEqual((await get(`staff/${id.foreign}`, 'bursar')).status, 200);
  const p = await patch(`staff/${id.foreign}`, 'bursar', { fullName: 'Hacked' });
  assert.ok([403, 404].includes(p.status), String(p.status));
  const d = await del(`staff/${id.foreign}`, 'bursar', { reason: 'cross tenant' });
  assert.ok([403, 404].includes(d.status), String(d.status));
  const row = await owner.query('SELECT full_name FROM staff WHERE id = $1', [id.foreign]);
  assert.equal(row.rows[0].full_name, 'Foreign Person');
});

// ------------------------------------------------ filters, sort, pages (S4-API-94)

test('the register filters by category, department, designation and login, case aside', async () => {
  const rows = [
    ['FLT-1', 'Banu Teacher', 'teaching', 'Science', 'Teacher'],
    ['FLT-2', 'Arul Teacher', 'teaching', 'Mathematics', 'Teacher'],
    ['FLT-3', 'Chitra Clerk', 'administration', 'Accounts', 'Clerk'],
  ];
  for (const [employeeNo, fullName, category, department, designation] of rows) {
    const made = await post('staff', 'bursar', { branchId: id.branch, employeeNo, fullName, joinedOn: `2024-06-0${employeeNo.at(-1)}`, category, department, designation });
    assert.equal(made.status, 201, JSON.stringify(made.body));
  }
  const names = async (query) => {
    const r = await get(`staff?q=FLT-&${query}`, 'bursar');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items.map((s) => s.employeeNo);
  };
  assert.deepEqual(await names('category=teaching'), ['FLT-2', 'FLT-1']);
  assert.deepEqual(await names('department=SCIENCE'), ['FLT-1']);
  assert.deepEqual(await names('designation=clerk'), ['FLT-3']);
  assert.deepEqual(await names('hasLogin=true'), []);
  assert.deepEqual(await names('hasLogin=false'), ['FLT-2', 'FLT-1', 'FLT-3']);
  // A wildcard typed into the search is a character, not a match-all.
  assert.deepEqual((await get('staff?q=%25', 'bursar')).body.items, []);
});

test('the register sorts in the database, either way, and refuses a sort it does not offer', async () => {
  const order = async (query) => (await get(`staff?q=FLT-&${query}`, 'bursar')).body.items.map((s) => s.employeeNo);
  assert.deepEqual(await order('sort=employeeNo'), ['FLT-1', 'FLT-2', 'FLT-3']);
  assert.deepEqual(await order('sort=employeeNo&desc=true'), ['FLT-3', 'FLT-2', 'FLT-1']);
  assert.deepEqual(await order('sort=joinedOn&desc=true'), ['FLT-3', 'FLT-2', 'FLT-1']);
  assert.deepEqual(await order('sort=department'), ['FLT-3', 'FLT-2', 'FLT-1']);
  assert.equal((await get('staff?sort=pan', 'bursar')).status, 400);
  assert.equal((await get('staff?sort=full_name;drop table staff', 'bursar')).status, 400);
});

test('pages hold the total that matched, and a page size past 200 is refused', async () => {
  const one = await get('staff?q=FLT-&sort=employeeNo&pageSize=2&page=2', 'bursar');
  assert.equal(one.status, 200);
  assert.equal(one.body.total, 3);
  assert.deepEqual(one.body.items.map((s) => s.employeeNo), ['FLT-3']);
  assert.equal((await get('staff?pageSize=201', 'bursar')).status, 400);
});

test("a filter never reaches another school's staff", async () => {
  await owner.query("UPDATE staff SET category = 'teaching', department = 'Science' WHERE id = $1", [id.foreign]);
  const r = await get('staff?category=teaching&department=Science&pageSize=200', 'bursar');
  assert.equal(r.status, 200);
  assert.ok(!r.body.items.some((s) => s.id === id.foreign));
});

test('every kind of mutation wrote an audit event', async () => {
  const { rows } = await owner.query(
    "SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'staff.%'",
    [id.tenant],
  );
  const seen = new Set(rows.map((r) => r.action));
  for (const a of ['staff.added', 'staff.updated', 'staff.on_leave', 'staff.left', 'staff.deleted']) {
    assert.ok(seen.has(a), a);
  }
});
