import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A school imports its own staff (S4-WEB-120).
 *
 * The import the platform runs for a school (S4-PLT-29), opened to the school
 * on POST /v1/staff/import. Same contract - all or nothing, a dry run that is
 * the real validation - plus reach: a campus clerk places staff on their own
 * campus only.
 *
 * The fixture is a school with two campuses and a second school:
 *
 *   principal  payroll A, no branch           any campus
 *   clerk      payroll W on MAIN              MAIN only; a row with no campus goes to MAIN
 *   scoped     payroll W on MAIN, own_sections  nobody: sections hold children, not staff
 *   reader     payroll R                      may not import at all
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_staff_import_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  process.env.TEMPORAL_ADDRESS = '127.0.0.1:9';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  await buildSchool(auth);
  await buildOtherSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'clerk', 'scoped', 'reader']) token[who] = await signIn(`${who}@import.example`);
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
    body: JSON.stringify({ tenantSlug: 'import-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const importStaff = async (who, rows, dryRun = false) => {
  const response = await fetch(`${base}/v1/staff/import`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}`, 'content-type': 'application/json' },
    body: JSON.stringify({ rows, dryRun }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const count = async (sql, params = []) => (await owner.query(sql, params)).rows[0].n;
const staffAt = (tenantId) => count('SELECT count(*)::int AS n FROM staff WHERE tenant_id = $1', [tenantId]);
const imports = () => count("SELECT count(*)::int AS n FROM audit_event WHERE action = 'staff.imported'");

async function buildSchool(auth) {
  id.tenant = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('import-school', 'Import School') RETURNING id")).rows[0].id;
  for (const [code, name] of [['MAIN', 'Main Campus'], ['NORTH', 'North Campus']]) {
    id[code] = (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).rows[0].id;
  }
  const user = async (key) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, key, `${key}@import.example`],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (key, level) => {
    const { rows } = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    await owner.query("INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'staff_hr_payroll', $3)", [id.tenant, rows[0].id, level]);
    return rows[0].id;
  };
  const grant = (userId, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [id.tenant, userId, roleId, branchId, scope]);

  await grant(await user('principal'), await role('principal', 'A'), null, null);
  await grant(await user('clerk'), await role('payroll_clerk', 'W'), id.MAIN, null);
  await grant(await user('scoped'), await role('scoped_clerk', 'W'), id.MAIN, { own_sections: true });
  await grant(await user('reader'), await role('payroll_reader', 'R'), null, null);
  await owner.query(
    "INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on) VALUES ($1, $2, 'EMP-OLD', 'Already Here', DATE '2019-06-01')",
    [id.tenant, id.MAIN],
  );
}

async function buildOtherSchool() {
  id.other = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id")).rows[0].id;
  const b = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main Campus') RETURNING id", [id.other])).rows[0].id;
  // The same employee number as a row the school will import: numbers are per school.
  await owner.query(
    "INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on) VALUES ($1, $2, 'EMP-101', 'Other School Person', DATE '2020-01-01')",
    [id.other, b],
  );
}

const row = (line, employeeNo, campus, extra = {}) => ({ line, employeeNo, fullName: `Person ${employeeNo}`, ...(campus ? { campus } : {}), ...extra });

test('a dry run is the real validation and keeps nothing', async () => {
  const before = await staffAt(id.tenant);
  const auditsBefore = await imports();
  const r = await importStaff('principal', [row(2, 'EMP-101', 'Main Campus'), row(3, 'EMP-102', 'NORTH', { joinedOn: '01/06/2020' })], true);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { committed: false, created: 2, problems: [] });
  assert.equal(await staffAt(id.tenant), before);
  assert.equal(await imports(), auditsBefore);
});

test('every problem comes back at once, by line, and nothing is written', async () => {
  const before = await staffAt(id.tenant);
  const r = await importStaff('principal', [
    row(2, 'EMP-201', 'Main Campus'),
    row(3, 'EMP-OLD', 'Main Campus'),
    row(4, 'EMP-203', 'Nowhere'),
    row(5, 'EMP-204', undefined),
    row(6, 'EMP-205', 'MAIN', { phone: 'not a phone' }),
  ]);
  assert.equal(r.status, 200);
  assert.equal(r.body.committed, false);
  assert.equal(r.body.created, 0);
  assert.deepEqual(r.body.problems.map((p) => p.line), [3, 4, 5, 6]);
  assert.match(r.body.problems[0].message, /already on the register/);
  assert.match(r.body.problems[2].message, /more than one campus/);
  assert.equal(await staffAt(id.tenant), before);
});

test('the principal imports onto any campus, audited once, and the other school is untouched', async () => {
  const otherBefore = await staffAt(id.other);
  const auditsBefore = await imports();
  const r = await importStaff('principal', [row(2, 'EMP-101', 'Main Campus'), row(3, 'EMP-102', 'north')]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { committed: true, created: 2, problems: [] });
  const placed = (await owner.query(
    'SELECT s.employee_no, b.code FROM staff s JOIN branch b ON b.id = s.branch_id WHERE s.tenant_id = $1 AND s.employee_no IN ($2, $3) ORDER BY 1',
    [id.tenant, 'EMP-101', 'EMP-102'],
  )).rows;
  assert.deepEqual(placed, [{ employee_no: 'EMP-101', code: 'MAIN' }, { employee_no: 'EMP-102', code: 'NORTH' }]);
  assert.equal(await imports(), auditsBefore + 1);
  assert.equal(await staffAt(id.other), otherBefore);
});

test('a campus clerk is refused a row on another campus, and the whole file with it', async () => {
  const before = await staffAt(id.tenant);
  const r = await importStaff('clerk', [row(2, 'EMP-301', 'Main Campus'), row(3, 'EMP-302', 'North Campus')]);
  assert.equal(r.status, 200);
  assert.equal(r.body.committed, false);
  assert.deepEqual(r.body.problems.map((p) => p.line), [3]);
  assert.match(r.body.problems[0].message, /not a campus you manage staff for/);
  assert.equal(await staffAt(id.tenant), before);
});

test("a campus clerk's row with no campus goes to their own campus", async () => {
  const r = await importStaff('clerk', [row(2, 'EMP-401', undefined)]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { committed: true, created: 1, problems: [] });
  const code = (await owner.query('SELECT b.code FROM staff s JOIN branch b ON b.id = s.branch_id WHERE s.employee_no = $1', ['EMP-401'])).rows[0].code;
  assert.equal(code, 'MAIN');
});

test('a grant narrowed to sections places no staff anywhere', async () => {
  const before = await staffAt(id.tenant);
  const r = await importStaff('scoped', [row(2, 'EMP-501', 'Main Campus'), row(3, 'EMP-502', undefined)]);
  assert.equal(r.status, 200);
  assert.equal(r.body.committed, false);
  assert.equal(r.body.problems.length, 2);
  assert.match(r.body.problems[1].message, /cannot add staff on any campus/);
  assert.equal(await staffAt(id.tenant), before);
});

test('read access to staff is not enough to import', async () => {
  const before = await staffAt(id.tenant);
  const r = await importStaff('reader', [row(2, 'EMP-601', 'Main Campus')]);
  assert.equal(r.status, 403);
  assert.equal(await staffAt(id.tenant), before);
});
