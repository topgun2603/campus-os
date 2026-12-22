import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Whose staff a payroll clerk reaches (S2-API-15).
 *
 * staff_hr_payroll says somebody may touch payroll at all. Until this item
 * nothing said whose: a clerk granted one campus read and wrote the salaries,
 * leave and payslips of every campus in the school by id. The guard now walks
 * each staff, leave or run id back to its campus and asks whether the
 * caller's grants cover it.
 *
 * The fixture is a school with two campuses and a second school:
 *
 *   clerk      payroll W on MAIN, no narrowing    reaches MAIN's staff
 *   principal  payroll A, no branch               reaches everybody
 *   scoped     payroll W on MAIN, own_sections    reaches nobody, not even
 *                                                 their own staff record
 *
 * Every refusal is checked three ways - another campus, another school, an id
 * that names nothing - for the same 403 word for word, and for nothing
 * written: not the row, and not an audit_event.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_staff_reach_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  // Nowhere: a call the guard lets through to the workflow engine is a 503,
  // so "not refused" is a status of its own and not a 403 in disguise.
  process.env.TEMPORAL_ADDRESS = '127.0.0.1:9';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  await buildSchool(auth);
  await buildOtherSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['clerk', 'principal', 'scoped']) {
    token[who] = await signIn(`${who}@reach.example`);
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
    body: JSON.stringify({ tenantSlug: 'reach-school', email, password: PASSWORD }),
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
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);
const del = (p, w) => call('DELETE', p, w);

const count = async (sql, params = []) => (await owner.query(sql, params)).rows[0].n;
const audits = () => count('SELECT count(*)::int AS n FROM audit_event');

async function buildSchool(auth) {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('reach-school', 'Reach School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  for (const code of ['MAIN', 'NORTH']) {
    const b = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, code],
    );
    id[code] = b.rows[0].id;
  }

  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.tenant, key, `${key}@reach.example`],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    clerk: await user('clerk'),
    principal: await user('principal'),
    scoped: await user('scoped'),
  };

  const role = async (key, level) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'staff_hr_payroll', $3)`,
      [id.tenant, rows[0].id, level],
    );
    return rows[0].id;
  };
  const grant = (userId, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, userId, roleId, branchId, scope],
    );

  // A campus payroll clerk: write, one campus, no narrowing.
  await grant(people.clerk, await role('payroll_clerk', 'W'), id.MAIN, null);
  // The principal: the school.
  await grant(people.principal, await role('principal', 'A'), null, null);
  // The same write permission on a grant narrowed to the sections this
  // person teaches. Sections hold children, not staff.
  await grant(people.scoped, await role('scoped_clerk', 'W'), id.MAIN, { own_sections: true });

  const staff = async (name, employeeNo, branchId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01', $5) RETURNING id`,
      [id.tenant, branchId, employeeNo, name, userId],
    );
    return rows[0].id;
  };
  id.meera = await staff('Meera at Main', 'EMP-1', id.MAIN);
  id.ravi = await staff('Ravi at North', 'EMP-2', id.NORTH);
  // The scoped user's own record, on the campus their grant names.
  id.self = await staff('Scoped Self', 'EMP-3', id.MAIN, people.scoped);

  const c = await owner.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind) VALUES ($1, 'basic', 'Basic', 'earning')
     RETURNING id`,
    [id.tenant],
  );
  id.basic = c.rows[0].id;

  const line = async (staffId) => {
    const { rows } = await owner.query(
      `INSERT INTO staff_salary (tenant_id, staff_id, component_id, amount_paise, effective_from)
       VALUES ($1, $2, $3, 4000000, DATE '2026-04-01') RETURNING id`,
      [id.tenant, staffId, id.basic],
    );
    return rows[0].id;
  };
  id.meeraLine = await line(id.meera);
  id.raviLine = await line(id.ravi);
  id.selfLine = await line(id.self);

  const lt = await owner.query(
    "INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave') RETURNING id",
    [id.tenant],
  );
  id.casual = lt.rows[0].id;

  const leave = async (staffId) => {
    const { rows } = await owner.query(
      `INSERT INTO leave_request (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days)
       VALUES ($1, $2, $3, DATE '2026-05-04', DATE '2026-05-06', 3) RETURNING id`,
      [id.tenant, staffId, id.casual],
    );
    return rows[0].id;
  };
  id.meeraLeave = await leave(id.meera);
  id.raviLeave = await leave(id.ravi);

  const run = async (branchId) => {
    const { rows } = await owner.query(
      `INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-04-01')
       RETURNING id`,
      [id.tenant, branchId],
    );
    return rows[0].id;
  };
  id.mainRun = await run(id.MAIN);
  id.northRun = await run(id.NORTH);
}

/** A second school with a member of staff, leave, a salary line and a run. */
async function buildOtherSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('elsewhere', 'Elsewhere') RETURNING id",
  );
  const tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  id.otherTenant = tenant;
  id.otherMain = b.rows[0].id;
  const s = await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, 'EMP-1', 'Outsider', DATE '2020-06-01') RETURNING id`,
    [tenant, b.rows[0].id],
  );
  id.outsider = s.rows[0].id;
  const c = await owner.query(
    `INSERT INTO salary_component (tenant_id, key, name, kind) VALUES ($1, 'basic', 'Basic', 'earning')
     RETURNING id`,
    [tenant],
  );
  const line = await owner.query(
    `INSERT INTO staff_salary (tenant_id, staff_id, component_id, amount_paise, effective_from)
     VALUES ($1, $2, $3, 5000000, DATE '2026-04-01') RETURNING id`,
    [tenant, id.outsider, c.rows[0].id],
  );
  id.outsiderLine = line.rows[0].id;
  const lt = await owner.query(
    "INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual') RETURNING id",
    [tenant],
  );
  const l = await owner.query(
    `INSERT INTO leave_request (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days)
     VALUES ($1, $2, $3, DATE '2026-05-04', DATE '2026-05-04', 1) RETURNING id`,
    [tenant, id.outsider, lt.rows[0].id],
  );
  id.outsiderLeave = l.rows[0].id;
  const r = await owner.query(
    `INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-04-01')
     RETURNING id`,
    [tenant, b.rows[0].id],
  );
  id.outsiderRun = r.rows[0].id;
}

/**
 * Asks the same route about another campus, another school and nobody, and
 * expects one refusal for all three, with nothing written.
 *
 * `path` and `payload` are built from the id being asked about, so every
 * variant is the same request with one id changed.
 */
async function refusedAlike(who, method, build, ids, written) {
  const before = { audits: await audits(), written: written ? await written() : null };
  const answers = [];
  for (const one of ids) {
    const { path, payload } = build(one);
    answers.push(await call(method, path, who, payload));
  }
  for (const [i, answer] of answers.entries()) {
    assert.equal(answer.status, 403, `${method} ${build(ids[i]).path}: ${JSON.stringify(answer.body)}`);
  }
  // Word for word: the answer cannot be used to ask who is on the payroll.
  for (const answer of answers.slice(1)) assert.deepEqual(answer.body, answers[0].body);
  assert.equal(await audits(), before.audits, 'a refusal writes no audit_event');
  if (written) assert.deepEqual(await written(), before.written, 'a refusal writes nothing');
  return answers[0].body;
}

// --------------------------------------------------------- standing salary

test('a campus clerk cannot read another campus’s salaries', async () => {
  const body = await refusedAlike(
    'clerk',
    'GET',
    (staffId) => ({ path: `staff/${staffId}/salary` }),
    [id.ravi, id.outsider, randomUUID()],
  );
  assert.equal(body.message, 'Not permitted for this member of staff.');
  // Not one figure of it.
  assert.equal(JSON.stringify(body).includes('4000000'), false);
});

test('a campus clerk cannot add to another campus’s salary', async () => {
  await refusedAlike(
    'clerk',
    'POST',
    (staffId) => ({
      path: `staff/${staffId}/salary`,
      payload: { componentId: id.basic, amountPaise: 9900000, effectiveFrom: '2027-01-01' },
    }),
    [id.ravi, id.outsider, randomUUID()],
    () => count('SELECT count(*)::int AS n FROM staff_salary'),
  );
});

test('a campus clerk cannot remove another campus’s salary line', async () => {
  await refusedAlike(
    'clerk',
    'DELETE',
    (staffId) => ({ path: `staff/${staffId}/salary/${id.raviLine}` }),
    [id.ravi, id.outsider, randomUUID()],
    () => count('SELECT count(*)::int AS n FROM staff_salary WHERE id = $1', [id.raviLine]),
  );
});

test('a line borrowed from somebody out of reach is not removed through somebody in reach', async () => {
  // The guard reaches Meera; the line is Ravi's. The delete matches lines of
  // the person in the path only, so nothing goes, and nothing is audited.
  const before = await audits();
  const { status } = await del(`staff/${id.meera}/salary/${id.raviLine}`, 'clerk');
  assert.equal(status, 404);
  assert.equal(await count('SELECT count(*)::int AS n FROM staff_salary WHERE id = $1', [id.raviLine]), 1);
  assert.equal(await audits(), before);
});

test('the same clerk reads, adds to and removes from their own campus’s salaries', async () => {
  const read = await get(`staff/${id.meera}/salary`, 'clerk');
  assert.equal(read.status, 200);
  assert.equal(read.body.length, 1);

  const before = await audits();
  const added = await post(`staff/${id.meera}/salary`, 'clerk', {
    componentId: id.basic,
    amountPaise: 100,
    // Before her open-ended line starts, so it overlaps nothing.
    effectiveFrom: '2025-01-01',
    effectiveTo: '2025-12-31',
    note: 'mine to add',
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const line = added.body.find((l) => l.note === 'mine to add');

  const removed = await del(`staff/${id.meera}/salary/${line.id}`, 'clerk');
  assert.equal(removed.status, 200);
  // Two mutations, two audit rows: this is reach, not a broken write path.
  assert.equal(await audits(), before + 2);
});

test('the principal reaches every campus’s salaries, and still not another school’s', async () => {
  assert.equal((await get(`staff/${id.ravi}/salary`, 'principal')).status, 200);
  assert.equal((await get(`staff/${id.meera}/salary`, 'principal')).status, 200);
  const elsewhere = await get(`staff/${id.outsider}/salary`, 'principal');
  const nobody = await get(`staff/${randomUUID()}/salary`, 'principal');
  assert.equal(elsewhere.status, 403);
  assert.deepEqual(elsewhere.body, nobody.body);
});

test('a staff id that is not a uuid is a 400, not a 500', async () => {
  assert.equal((await get('staff/not-a-uuid/salary', 'clerk')).status, 400);
});

// ------------------------------------------------------------------- leave

test('a campus clerk lists their own campus’s leave and nobody else’s', async () => {
  const mine = await get('staff/leave', 'clerk');
  assert.equal(mine.status, 200);
  const ids = mine.body.items.map((l) => l.id);
  assert.ok(ids.includes(id.meeraLeave));
  assert.equal(ids.includes(id.raviLeave), false, 'another campus’s leave is listed');

  const everybody = await get('staff/leave', 'principal');
  const all = everybody.body.items.map((l) => l.id);
  assert.ok(all.includes(id.meeraLeave) && all.includes(id.raviLeave));
  assert.equal(all.includes(id.outsiderLeave), false);
});

test('naming somebody out of reach in the leave filter is refused, not answered empty', async () => {
  await refusedAlike(
    'clerk',
    'GET',
    (staffId) => ({ path: `staff/leave?staffId=${staffId}` }),
    [id.ravi, id.outsider, randomUUID()],
  );
  const own = await get(`staff/leave?staffId=${id.meera}`, 'clerk');
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.items.map((l) => l.id), [id.meeraLeave]);
});

test('a campus clerk cannot ask for leave on behalf of another campus', async () => {
  await refusedAlike(
    'clerk',
    'POST',
    (staffId) => ({
      path: 'staff/leave',
      payload: { staffId, leaveTypeId: id.casual, startsOn: '2026-07-01', endsOn: '2026-07-02' },
    }),
    [id.ravi, id.outsider, randomUUID()],
    () => count('SELECT count(*)::int AS n FROM leave_request'),
  );
});

test('a campus clerk cannot decide another campus’s leave', async () => {
  await refusedAlike(
    'clerk',
    'POST',
    (leaveId) => ({ path: `staff/leave/${leaveId}/decision`, payload: { status: 'approved' } }),
    [id.raviLeave, id.outsiderLeave, randomUUID()],
    async () =>
      (await owner.query('SELECT status FROM leave_request WHERE id = $1', [id.raviLeave])).rows[0]
        .status,
  );
});

test('the same clerk asks for and decides their own campus’s leave', async () => {
  const asked = await post('staff/leave', 'clerk', {
    staffId: id.meera,
    leaveTypeId: id.casual,
    startsOn: '2026-08-10',
    endsOn: '2026-08-11',
  });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));

  const decided = await post(`staff/leave/${id.meeraLeave}/decision`, 'clerk', {
    status: 'approved',
  });
  assert.equal(decided.status, 201, JSON.stringify(decided.body));
  assert.equal(decided.body.status, 'approved');
});

test('the principal decides leave at any campus', async () => {
  const decided = await post(`staff/leave/${id.raviLeave}/decision`, 'principal', {
    status: 'rejected',
  });
  assert.equal(decided.status, 201, JSON.stringify(decided.body));
});

// ----------------------------------------------------------------- payroll

test('a campus clerk lists their own campus’s payroll runs and nobody else’s', async () => {
  const mine = await get('staff/payroll', 'clerk');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.map((r) => r.id), [id.mainRun]);

  // Asking for the other campus by filter is an empty list, not a way in.
  const asked = await get(`staff/payroll?branchId=${id.NORTH}`, 'clerk');
  assert.deepEqual(asked.body, []);

  const all = (await get('staff/payroll', 'principal')).body.map((r) => r.id).sort();
  assert.deepEqual(all, [id.mainRun, id.northRun].sort());
});

test('a campus clerk cannot open another campus’s run', async () => {
  const body = await refusedAlike(
    'clerk',
    'GET',
    (runId) => ({ path: `staff/payroll/${runId}` }),
    [id.northRun, id.outsiderRun, randomUUID()],
  );
  assert.equal(body.message, 'Not permitted for this payroll run.');
  assert.equal((await get(`staff/payroll/${id.mainRun}`, 'clerk')).status, 200);
});

test('a campus clerk cannot approve, pay or cancel another campus’s run', async () => {
  await refusedAlike(
    'clerk',
    'POST',
    (runId) => ({ path: `staff/payroll/${runId}/status`, payload: { status: 'cancelled' } }),
    [id.northRun, id.outsiderRun, randomUUID()],
    async () =>
      (await owner.query('SELECT status FROM payroll_run WHERE id = $1', [id.northRun])).rows[0]
        .status,
  );
});

test('a campus clerk cannot put anybody on another campus’s run', async () => {
  const payslips = () => count('SELECT count(*)::int AS n FROM payslip');
  const lines = [{ componentId: id.basic, amountPaise: 100 }];
  // The run is out of reach, whoever is named.
  await refusedAlike(
    'clerk',
    'POST',
    (runId) => ({ path: `staff/payroll/${runId}/payslips`, payload: { staffId: id.meera, lines } }),
    [id.northRun, id.outsiderRun, randomUUID()],
    payslips,
  );
  // The person is out of reach, on a run that is in it.
  await refusedAlike(
    'clerk',
    'POST',
    (staffId) => ({ path: `staff/payroll/${id.mainRun}/payslips`, payload: { staffId, lines } }),
    [id.ravi, id.outsider, randomUUID()],
    payslips,
  );
});

test('the same clerk puts their own campus’s people on their own campus’s run', async () => {
  const { status, body } = await post(`staff/payroll/${id.mainRun}/payslips`, 'clerk', {
    staffId: id.meera,
    lines: [{ componentId: id.basic, amountPaise: 4000000 }],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(body.slips.map((s) => s.staffId), [id.meera]);
});

test('a run pays one campus, even for the principal who reaches both', async () => {
  /*
   * Reaching a run has to mean reaching everybody on it. A North teacher's
   * payslip on Main's run would be read by Main's clerk, so it is refused -
   * as a 422, because the principal reaches both and the answer tells them
   * nothing new.
   */
  const before = await count('SELECT count(*)::int AS n FROM payslip');
  const { status, body } = await post(`staff/payroll/${id.mainRun}/payslips`, 'principal', {
    staffId: id.ravi,
    lines: [{ componentId: id.basic, amountPaise: 100 }],
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /another campus/);
  assert.equal(await count('SELECT count(*)::int AS n FROM payslip'), before);
});

test('a campus clerk cannot open a run, or add staff, at another campus', async () => {
  const runs = await count('SELECT count(*)::int AS n FROM payroll_run');
  const opened = await post('staff/payroll', 'clerk', { branchId: id.NORTH, period: '2026-06-01' });
  assert.equal(opened.status, 403);
  assert.equal(await count('SELECT count(*)::int AS n FROM payroll_run'), runs);

  const staff = await count('SELECT count(*)::int AS n FROM staff');
  const added = await post('staff', 'clerk', {
    branchId: id.NORTH,
    employeeNo: 'EMP-99',
    fullName: 'Not yours to hire',
    joinedOn: '2026-01-01',
  });
  assert.equal(added.status, 403);
  assert.equal(await count('SELECT count(*)::int AS n FROM staff'), staff);

  // Nor start the monthly draft there. Refused by the guard, so the workflow
  // engine is never asked.
  const drafted = await post('workflows/payroll', 'clerk', {
    branchId: id.NORTH,
    period: '2026-06-01',
  });
  assert.equal(drafted.status, 403);

  // At their own campus, opening a run is theirs to do.
  const own = await post('staff/payroll', 'clerk', { branchId: id.MAIN, period: '2026-06-01' });
  assert.equal(own.status, 201, JSON.stringify(own.body));
});

// ------------------------------------------------------ the monthly draft

/** The state route for the payroll workflow of this school, campus and month. */
const workflowPath = (tenant, branch, month = '2026-04') =>
  `workflows/payroll/payroll:${tenant}:${branch}:${month}`;

test('a campus clerk cannot ask after another campus’s payroll workflow (S2-API-17)', async () => {
  /*
   * The workflow drafts a run, so its state is reached as the run is. The
   * id used to be checked for its school and nothing else, which let a
   * campus clerk read another campus's run. Another school's id that names
   * one of this school's campuses is the case the tenant field is for: it
   * would otherwise resolve to this school's run and hand back the other
   * school's workflow.
   */
  const body = await refusedAlike(
    'clerk',
    'GET',
    (path) => ({ path }),
    [
      workflowPath(id.tenant, id.NORTH),
      workflowPath(id.otherTenant, id.otherMain),
      workflowPath(id.otherTenant, id.MAIN),
      workflowPath(id.tenant, randomUUID()),
      workflowPath(id.tenant, id.MAIN, '2026-01'),
      'workflows/payroll/not-a-workflow',
    ],
  );
  assert.equal(body.message, 'Not permitted for this payroll run.');

  // A grant narrowed to sections reaches no run, so none of its workflows.
  const scoped = await get(workflowPath(id.tenant, id.MAIN), 'scoped');
  assert.equal(scoped.status, 403);
  assert.equal(scoped.body.message, 'Not permitted for this payroll run.');
});

test('a campus clerk asks after their own campus’s workflow, the principal after any', async () => {
  // Past the guard, the engine is asked - and is nowhere in this test, so
  // the answer is its 503 rather than a refusal. Together, because each
  // waits out the engine's connect deadline.
  const [own, ...any] = await Promise.all([
    get(workflowPath(id.tenant, id.MAIN), 'clerk'),
    get(workflowPath(id.tenant, id.MAIN), 'principal'),
    get(workflowPath(id.tenant, id.NORTH), 'principal'),
  ]);
  assert.equal(own.status, 503, JSON.stringify(own.body));
  for (const answer of any) assert.equal(answer.status, 503, JSON.stringify(answer.body));

  // Reaching both campuses is still one school.
  const other = await get(workflowPath(id.otherTenant, id.otherMain), 'principal');
  assert.equal(other.status, 403);
});

// ---------------------------------------------------------------- register

test('the register lists the campuses a clerk reaches', async () => {
  const mine = await get('staff', 'clerk');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.items.map((s) => s.id).sort(), [id.meera, id.self].sort());
  assert.equal(mine.body.total, 2);

  const asked = await get(`staff?branchId=${id.NORTH}`, 'clerk');
  assert.equal(asked.body.total, 0);

  const all = await get('staff', 'principal');
  assert.equal(all.body.total, 3);
});

// ------------------------------------------------------- a narrowed grant

test('a grant narrowed to sections reaches no staff, not even its own record', async () => {
  /*
   * own_sections says which children a grant covers, and nobody on the
   * payroll is in a section. Falling back to the campus would hand a class
   * teacher's grant the salaries of everybody they work beside; reaching
   * their own record would let them raise their own pay.
   */
  for (const staffId of [id.meera, id.self]) {
    const read = await get(`staff/${staffId}/salary`, 'scoped');
    assert.equal(read.status, 403);
  }
  await refusedAlike(
    'scoped',
    'POST',
    (staffId) => ({
      path: `staff/${staffId}/salary`,
      payload: { componentId: id.basic, amountPaise: 99999999, effectiveFrom: '2027-01-01' },
    }),
    [id.self, id.meera, randomUUID()],
    () => count('SELECT count(*)::int AS n FROM staff_salary'),
  );

  // Lists are empty rather than refused: the permission is there, the reach
  // is not.
  const register = await get('staff', 'scoped');
  assert.equal(register.status, 200);
  assert.equal(register.body.total, 0);
  assert.deepEqual((await get('staff/leave', 'scoped')).body.items, []);
  assert.equal((await get('staff/leave', 'scoped')).body.total, 0);
  assert.deepEqual((await get('staff/payroll', 'scoped')).body, []);
  assert.equal((await get(`staff/payroll/${id.mainRun}`, 'scoped')).status, 403);
});
