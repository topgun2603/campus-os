import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A school's salary components over HTTP (S4-API-95, migration 0289).
 *
 * What matters is that a paid run keeps adding up: once a component is on a
 * payslip or a salary its kind and statutory flag are fixed, it cannot be
 * deleted, and retiring it stops new lines without touching old ones. Each of
 * those is checked through the API and, where the database holds the rule,
 * against the database directly - a rule only the service keeps is a rule the
 * next service forgets.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_salcomp_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  for (const who of ['principal', 'clerk', 'reader']) token[who] = await signIn(`${who}@sal.example`);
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
    body: JSON.stringify({ tenantSlug: 'sal-school', email, password: PASSWORD }),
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
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);
const patch = (p, w, b) => call('PATCH', p, w, b);
const put = (p, w, b) => call('PUT', p, w, b);
const del = (p, w) => call('DELETE', p, w);
const audits = async (action) =>
  (await owner.query('SELECT entity_id FROM audit_event WHERE tenant_id = $1 AND action = $2', [id.tenant, action])).rows;
const named = (list, name) => list.find((c) => c.name === name);

async function buildSchool() {
  id.tenant = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('sal-school', 'Sal School') RETURNING id")).rows[0].id;
  id.branch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  for (const [who, level] of [['principal', 'A'], ['clerk', 'W'], ['reader', 'R']]) {
    const user = (await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, who, `${who}@sal.example`],
    )).rows[0].id;
    await auth.setPassword(id.tenant, user, PASSWORD);
    const role = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, who])).rows[0].id;
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, role, 'staff_hr_payroll', level],
    );
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [id.tenant, user, role]);
  }

  id.meera = (await owner.query(
    "INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on) VALUES ($1, $2, 'EMP-1', 'Meera Iyer', DATE '2020-06-01') RETURNING id",
    [id.tenant, id.branch],
  )).rows[0].id;
  id.ravi = (await owner.query(
    "INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on) VALUES ($1, $2, 'EMP-2', 'Ravi Kumar', DATE '2021-06-01') RETURNING id",
    [id.tenant, id.branch],
  )).rows[0].id;

  // Another school, with a component of its own that must stay out of reach.
  const other = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('sal-other', 'Other') RETURNING id")).rows[0].id;
  id.foreign = (await owner.query(
    "INSERT INTO salary_component (tenant_id, key, name, kind) VALUES ($1, 'basic', 'Basic', 'earning') RETURNING id",
    [other],
  )).rows[0].id;
}

test('a school with none starts with the usual Indian components, once', async () => {
  assert.deepEqual((await get('staff/salary-components', 'clerk')).body, []);

  const first = await post('staff/salary-components/usual', 'principal');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(
    first.body.map((c) => [c.key, c.kind, c.statutory]),
    [
      ['basic', 'earning', false],
      ['hra', 'earning', false],
      ['da', 'earning', false],
      ['conveyance', 'earning', false],
      ['special', 'earning', false],
      ['pf', 'deduction', true],
      ['esi', 'deduction', true],
      ['pt', 'deduction', true],
      ['tds', 'deduction', true],
    ],
  );
  assert.equal((await audits('salary_component.added')).length, 9);

  // Asking again adds nothing and writes nothing.
  const again = await post('staff/salary-components/usual', 'principal');
  assert.equal(again.status, 200);
  assert.equal(again.body.length, 9);
  assert.equal((await audits('salary_component.added')).length, 9);
  id.basic = named(again.body, 'Basic').id;
  id.pf = named(again.body, 'Provident fund').id;
  id.conveyance = named(again.body, 'Conveyance allowance').id;
});

test('a component is added last, with a key from its name, and a taken name is refused', async () => {
  const made = await post('staff/salary-components', 'principal', { name: '  Medical allowance ', kind: 'earning' });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const medical = named(made.body, 'Medical allowance');
  assert.equal(medical.key, 'medical_allowance');
  assert.equal(medical.active, true);
  assert.equal(medical.inUse, false);
  id.medical = medical.id;

  const twice = await post('staff/salary-components', 'principal', { name: 'medical ALLOWANCE', kind: 'earning' });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /already a component called/);
});

test('only a deduction can be statutory, in the API and in the database', async () => {
  const api = await post('staff/salary-components', 'principal', { name: 'Bonus', kind: 'earning', statutory: true });
  assert.equal(api.status, 422);
  await assert.rejects(
    owner.query("INSERT INTO salary_component (tenant_id, key, name, kind, statutory) VALUES ($1, 'x', 'X', 'earning', true)", [id.tenant]),
    /salary_component_statutory_is_deduction/,
  );
});

test('shaping the structure needs Admin on payroll; Write and Read are refused, and reading the forms list is not', async () => {
  for (const who of ['clerk', 'reader']) {
    assert.equal((await post('staff/salary-components', who, { name: 'Tips', kind: 'earning' })).status, 403);
    assert.equal((await patch(`staff/salary-components/${id.medical}`, who, { name: 'Health' })).status, 403);
    assert.equal((await del(`staff/salary-components/${id.medical}`, who)).status, 403);
    assert.equal((await get('staff/salary-components/manage', who)).status, 403);
    assert.equal((await get('staff/salary-components', who)).status, 200);
  }
  assert.equal((await get('staff/salary-components/manage', null)).status, 401);
});

test('before first use, kind and statutory can be corrected; an unused component can be deleted', async () => {
  const fixed = await patch(`staff/salary-components/${id.medical}`, 'principal', { kind: 'deduction', statutory: true });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
  assert.equal(named(fixed.body, 'Medical allowance').kind, 'deduction');

  const gone = await del(`staff/salary-components/${id.medical}`, 'principal');
  assert.equal(gone.status, 204);
  assert.equal((await audits('salary_component.deleted')).length, 1);
  assert.equal((await del(`staff/salary-components/${id.medical}`, 'principal')).status, 404);
});

test('once on a payslip, kind and statutory are fixed and it cannot be deleted - but it can be renamed', async () => {
  const run = await post('staff/payroll', 'clerk', { branchId: id.branch, period: '2026-10-01' });
  assert.equal(run.status, 201, JSON.stringify(run.body));
  id.run = run.body.id;
  const slip = await post(`staff/payroll/${id.run}/payslips`, 'clerk', {
    staffId: id.meera,
    lines: [
      { componentId: id.basic, amountPaise: 3_000_000 },
      { componentId: id.pf, amountPaise: 360_000 },
    ],
  });
  assert.ok([200, 201].includes(slip.status), JSON.stringify(slip.body));

  const list = (await get('staff/salary-components/manage', 'principal')).body;
  assert.equal(named(list, 'Basic').inUse, true);

  const flip = await patch(`staff/salary-components/${id.basic}`, 'principal', { kind: 'deduction' });
  assert.equal(flip.status, 409);
  assert.match(flip.body.message, /fixed/);
  assert.equal((await patch(`staff/salary-components/${id.pf}`, 'principal', { statutory: false })).status, 409);
  assert.equal((await del(`staff/salary-components/${id.basic}`, 'principal')).status, 409);

  // The database refuses it too, whoever asks.
  await assert.rejects(owner.query("UPDATE salary_component SET kind = 'deduction' WHERE id = $1", [id.basic]), /salary_component_in_use/);
  await assert.rejects(owner.query("UPDATE salary_component SET key = 'pay' WHERE id = $1", [id.basic]), /salary_component_key_fixed/);

  const renamed = await patch(`staff/salary-components/${id.basic}`, 'principal', { name: 'Basic pay' });
  assert.equal(renamed.status, 200);
  assert.equal(named(renamed.body, 'Basic pay').key, 'basic');

  const { rows } = await owner.query('SELECT gross_paise, deduction_paise, net_paise FROM payslip WHERE run_id = $1', [id.run]);
  assert.deepEqual(rows[0], { gross_paise: '3000000', deduction_paise: '360000', net_paise: '2640000' });
});

test('a retired component leaves the forms, takes no new line, keeps its history, and can be restored', async () => {
  // Conveyance on a standing salary first, so retiring it has history to keep.
  const line = await post(`staff/${id.ravi}/salary`, 'clerk', { componentId: id.conveyance, amountPaise: 160_000, effectiveFrom: '2026-06-01' });
  assert.ok([200, 201].includes(line.status), JSON.stringify(line.body));

  const retired = await patch(`staff/salary-components/${id.conveyance}`, 'principal', { active: false });
  assert.equal(retired.status, 200);
  assert.equal(named(retired.body, 'Conveyance allowance').active, false);
  assert.equal((await audits('salary_component.retired')).length, 1);
  assert.ok(!(await get('staff/salary-components', 'clerk')).body.some((c) => c.id === id.conveyance));

  const slip = await post(`staff/payroll/${id.run}/payslips`, 'clerk', {
    staffId: id.ravi,
    lines: [{ componentId: id.conveyance, amountPaise: 160_000 }],
  });
  assert.equal(slip.status, 422, JSON.stringify(slip.body));
  assert.match(slip.body.message, /retired/);
  const salary = await post(`staff/${id.ravi}/salary`, 'clerk', { componentId: id.conveyance, amountPaise: 1, effectiveFrom: '2027-06-01' });
  assert.equal(salary.status, 422);
  const kept = await owner.query('SELECT count(*)::int AS n FROM staff_salary WHERE component_id = $1', [id.conveyance]);
  assert.equal(kept.rows[0].n, 1);

  const back = await patch(`staff/salary-components/${id.conveyance}`, 'principal', { active: true });
  assert.equal(back.status, 200);
  assert.equal((await audits('salary_component.restored')).length, 1);
  assert.ok((await get('staff/salary-components', 'clerk')).body.some((c) => c.id === id.conveyance));
});

test('the order is the whole list, once each, and is how a payslip reads', async () => {
  const all = (await get('staff/salary-components/manage', 'principal')).body;
  const reversed = all.map((c) => c.id).reverse();
  const done = await put('staff/salary-components/order', 'principal', { ids: reversed });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const earnings = done.body.filter((c) => c.kind === 'earning').map((c) => c.id);
  assert.deepEqual(earnings, reversed.filter((i) => earnings.includes(i)));
  assert.equal((await put('staff/salary-components/order', 'principal', { ids: reversed.slice(1) })).status, 422);
  assert.equal((await put('staff/salary-components/order', 'principal', { ids: [...reversed, reversed[0]] })).status, 422);
  assert.equal((await audits('salary_component.reordered')).length, 1);
});

test("another school's component is never listed, changed or deleted: zero rows, never theirs", async () => {
  const list = (await get('staff/salary-components/manage', 'principal')).body;
  assert.ok(!list.some((c) => c.id === id.foreign));
  assert.equal((await patch(`staff/salary-components/${id.foreign}`, 'principal', { name: 'Hacked' })).status, 404);
  assert.equal((await del(`staff/salary-components/${id.foreign}`, 'principal')).status, 404);
  const ids = [...list.map((c) => c.id), id.foreign];
  assert.equal((await put('staff/salary-components/order', 'principal', { ids })).status, 422);
  const { rows } = await owner.query('SELECT name FROM salary_component WHERE id = $1', [id.foreign]);
  assert.equal(rows[0].name, 'Basic');
});

test('a mutation whose audit write fails is rolled back', async () => {
  await owner.query(`CREATE FUNCTION refuse_salary_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action LIKE 'salary_component.%' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_salary_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_salary_audit()');
  try {
    const r = await post('staff/salary-components', 'principal', { name: 'Uniform allowance', kind: 'earning' });
    assert.equal(r.status, 500);
    const { rows } = await owner.query("SELECT 1 FROM salary_component WHERE tenant_id = $1 AND name = 'Uniform allowance'", [id.tenant]);
    assert.equal(rows.length, 0);
  } finally {
    await owner.query('DROP TRIGGER refuse_salary_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_salary_audit()');
  }
});
