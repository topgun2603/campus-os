import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Students by year (S4-WEB-130), over HTTP.
 *
 * A school starting its records two years back: 2024-25 and 2026-27 both have
 * a Grade 1 A, and the roll is empty. A rival school has a 2024-25 Grade 1 A
 * of its own and a child in it.
 *
 *   office   student_records W - imports and reads the roll
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_by_year_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let token;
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
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'by-year', email: 'office@by-year.example', password: PASSWORD }),
  });
  token = (await response.json()).accessToken;
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const call = async (method, path, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const row = (line, admissionNo, className = 'Grade 1', section = 'A') => ({
  line,
  admissionNo,
  fullName: `Child ${admissionNo}`,
  className,
  section,
});

test('a roll imported into an earlier year sits in that year’s sections, not the newest year’s', async () => {
  const done = await call('POST', 'students/import', {
    academicYear: '2024-25',
    rows: [row(2, 'Y24-1'), row(3, 'Y24-2')],
  });
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.created, 2, done.text);

  const { rows } = await owner.query(
    `SELECT s.admission_no, sec.id AS section_id FROM student s JOIN section sec ON sec.id = s.section_id
      WHERE s.tenant_id = $1 ORDER BY 1`,
    [id.tenant],
  );
  assert.deepEqual(rows, [
    { admission_no: 'Y24-1', section_id: id.old },
    { admission_no: 'Y24-2', section_id: id.old },
  ]);
});

test('without a year the newest year is meant, as before', async () => {
  const done = await call('POST', 'students/import', { rows: [row(2, 'Y26-1')] });
  assert.equal(done.status, 201, done.text);
  const { rows } = await owner.query("SELECT section_id FROM student WHERE admission_no = 'Y26-1'");
  assert.deepEqual(rows, [{ section_id: id.now }]);
});

test('a class the chosen year does not have is a problem on its line, naming the year, and nothing lands', async () => {
  const done = await call('POST', 'students/import', {
    academicYear: '2024-25',
    rows: [row(2, 'Y24-3'), row(3, 'Y24-4', 'Grade 2')],
  });
  assert.equal(done.body.committed, false, done.text);
  assert.deepEqual(
    done.body.problems.map((p) => [p.line, p.message]),
    [[3, 'There is no class called "Grade 2" in 2024-25.']],
  );
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM student WHERE admission_no IN ('Y24-3', 'Y24-4')");
  assert.equal(rows[0].n, 0);
});

test('a year that is not a year is refused before anything is read', async () => {
  assert.equal((await call('POST', 'students/import', { academicYear: 'last year', rows: [row(2, 'X')] })).status, 400);
  assert.equal((await call('GET', 'students?academicYear=24-25')).status, 400);
});

test('the roll by year: that year’s children and the unplaced ones, never another school’s', async () => {
  await owner.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'NOWHERE', 'Not yet placed', 'enrolled')",
    [id.tenant, id.branch],
  );
  const names = async (query) => {
    const page = await call('GET', `students?pageSize=50${query}`);
    assert.equal(page.status, 200, page.text);
    return page.body.items.map((s) => s.admissionNo).sort();
  };
  assert.deepEqual(await names('&academicYear=2024-25'), ['NOWHERE', 'Y24-1', 'Y24-2']);
  assert.deepEqual(await names('&academicYear=2026-27'), ['NOWHERE', 'Y26-1']);
  assert.deepEqual(await names('&academicYear=2025-26'), ['NOWHERE']);
  assert.deepEqual(await names(''), ['NOWHERE', 'Y24-1', 'Y24-2', 'Y26-1'], 'no year is every year');
});

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('by-year', 'By Year') RETURNING id")).id;
  id.branch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const user = await q(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Office', 'office@by-year.example', 'active') RETURNING id",
    [id.tenant],
  );
  await auth.setPassword(id.tenant, user.id, PASSWORD);
  const role = await q("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'office', 'Office') RETURNING id", [id.tenant]);
  await owner.query("INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', 'W')", [
    id.tenant,
    role.id,
  ]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
    id.tenant,
    user.id,
    role.id,
  ]);

  const section = async (tenant, branch, year) => {
    const klass = await q(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 1', 1) RETURNING id",
      [tenant, branch, year],
    );
    return (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [tenant, klass.id])).id;
  };
  id.old = await section(id.tenant, id.branch, '2024-25');
  id.now = await section(id.tenant, id.branch, '2026-27');

  const rival = (await q("INSERT INTO tenant (slug, name) VALUES ('by-year-rival', 'Rival') RETURNING id")).id;
  const rivalBranch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [rival])).id;
  const rivalSection = await section(rival, rivalBranch, '2024-25');
  await owner.query(
    "INSERT INTO student (tenant_id, branch_id, section_id, admission_no, full_name, status) VALUES ($1, $2, $3, 'RIVAL-1', 'Not ours', 'enrolled')",
    [rival, rivalBranch, rivalSection],
  );
}
