import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * POST /v1/academic/sections/bulk (S4-API-69): one section on every class of
 * the current year. Skips classes that have it, refuses a bad name, needs
 * roles_audit:W, never touches another school, and rolls back whole when an
 * audit write fails.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const dbName = `campus_os_bulksec_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let YEAR;
const token = {};
const ids = {};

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

  const { academicYearNow } = await import('../dist/platform/templates.js');
  YEAR = academicYearNow();
  const start = Number(YEAR.slice(0, 4));
  const old = `${start - 1}-${String(start % 100).padStart(2, '0')}`;

  const tenant = async (slug) => (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
  ids.school = await tenant('bulk-school');
  ids.other = await tenant('bulk-other');
  const branch = async (t) => (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'MAIN') RETURNING id", [t])).rows[0].id;
  const b = await branch(ids.school);
  const ob = await branch(ids.other);
  const klass = async (t, br, name, ordinal, year) =>
    (await owner.query('INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1,$2,$3,$4,$5) RETURNING id', [t, br, year, name, ordinal])).rows[0].id;
  ids.c1 = await klass(ids.school, b, 'Class 1', 1, YEAR);
  ids.c2 = await klass(ids.school, b, 'Class 2', 2, YEAR);
  ids.c3 = await klass(ids.school, b, 'Class 3', 3, YEAR);
  ids.cOld = await klass(ids.school, b, 'Class 1', 1, old);
  ids.theirs = await klass(ids.other, ob, 'Class 1', 1, YEAR);
  await owner.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A')", [ids.school, ids.c1]);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const user = async (key) => {
    const { rows } = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1,$2,$3,'active') RETURNING id", [ids.school, key, `${key}@bulk.example`]);
    await auth.setPassword(ids.school, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (key, module, level) => {
    const r = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1,$2,$2) RETURNING id', [ids.school, key])).rows[0].id;
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1,$2,$3,$4,NULL)', [ids.school, r, module, level]);
    return r;
  };
  const grant = (u, r) => owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1,$2,$3,NULL,NULL)', [ids.school, u, r]);
  await grant(await user('principal'), await role('principal', 'roles_audit', 'W'));
  await grant(await user('reader'), await role('reader', 'roles_audit', 'R'));

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['principal', 'reader']) {
    const r = await fetch(`${base}/v1/auth/password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenantSlug: 'bulk-school', email: `${who}@bulk.example`, password: PASSWORD }),
    });
    assert.equal(r.status, 200);
    token[who] = (await r.json()).accessToken;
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

const bulk = async (who, json) => {
  const r = await fetch(`${base}/v1/academic/sections/bulk`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}`, 'content-type': 'application/json' },
    body: JSON.stringify(json),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const sections = async (tenant, name) =>
  (await owner.query('SELECT class_id, capacity FROM section WHERE tenant_id = $1 AND name = $2', [tenant, name])).rows;

test('a read-only role is refused and nothing is made', async () => {
  const r = await bulk('reader', { name: 'B' });
  assert.equal(r.status, 403);
  assert.equal((await sections(ids.school, 'B')).length, 0);
});

test('a bad name is refused', async () => {
  for (const name of ['', '   ', 'x'.repeat(11), 5, undefined]) {
    assert.equal((await bulk('principal', { name })).status, 400, JSON.stringify(name));
  }
  assert.equal((await bulk('principal', { name: 'B', capacity: 0 })).status, 400);
  assert.equal((await sections(ids.school, 'B')).length, 0);
});

test('it adds the section to every class of the year, skips the ones that have it, and audits each', async () => {
  const r = await bulk('principal', { name: ' A ', capacity: 40 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { created: 2, skipped: 1 }, 'Class 1 already had A');
  const rows = await sections(ids.school, 'A');
  assert.deepEqual(rows.map((x) => x.class_id).sort(), [ids.c1, ids.c2, ids.c3].sort());
  assert.deepEqual(rows.filter((x) => x.class_id !== ids.c1).map((x) => x.capacity), [40, 40]);
  assert.equal(rows.find((x) => x.class_id === ids.c1).capacity, null, 'the existing one is left alone');
  assert.equal((await owner.query('SELECT 1 FROM section WHERE class_id = $1', [ids.cOld])).rowCount, 0, 'last year is untouched');
  const audit = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'academic.section_created'", [ids.school]);
  assert.equal(audit.rows[0].n, 2);

  const again = await bulk('principal', { name: 'A' });
  assert.deepEqual(again.body, { created: 0, skipped: 3 });
});

test('another school’s classes get nothing', async () => {
  await bulk('principal', { name: 'C' });
  assert.equal((await sections(ids.other, 'C')).length, 0);
  assert.equal((await sections(ids.other, 'A')).length, 0);
  assert.equal((await sections(ids.school, 'C')).length, 3);
});

test('a failed audit write rolls every section back', async () => {
  await owner.query(`CREATE FUNCTION refuse_bulk_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'academic.section_created' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_bulk_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_bulk_audit()');
  try {
    assert.equal((await bulk('principal', { name: 'Z' })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_bulk_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_bulk_audit()');
  }
  assert.equal((await sections(ids.school, 'Z')).length, 0);
});
