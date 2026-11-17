import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Choosing a section's class teacher (S4-WEB-121).
 *
 * GET /v1/academic/sections/:id/class-teacher-options lists who may be picked:
 * active staff of the section's campus who can sign in. The pick itself is
 * the existing PATCH /v1/academic/sections/:id, and the role, when the
 * teacher lacks it, the existing POST /v1/people/:userId/grants - so its
 * no-escalation rule still applies. This file proves the list and the round
 * trip through both.
 *
 *   MAIN: anita  teacher, login, no role                 listed
 *         bala   teacher, login, class teacher of 6 A    listed, holdsRole
 *         chitra teacher, no login                       not listed
 *         dev    teacher, login, has left                not listed
 *   NORTH: esha  teacher, login                          not listed (another campus)
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_ct_options_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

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

  for (const who of ['principal', 'anita']) token[who] = await signIn(`${who}@ct.example`);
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
    body: JSON.stringify({ tenantSlug: 'ct-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${token[who]}`, ...(payload ? { 'content-type': 'application/json' } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const options = (sectionId, who = 'principal') => call('GET', `academic/sections/${sectionId}/class-teacher-options`, who);

async function buildSchool(auth) {
  id.tenant = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('ct-school', 'CT School') RETURNING id")).rows[0].id;
  for (const code of ['MAIN', 'NORTH']) {
    id[code] = (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, code])).rows[0].id;
  }
  const login = async (key) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, key[0].toUpperCase() + key.slice(1), `${key}@ct.example`],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (key, cells) => {
    const { rows } = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    for (const [module, level] of cells) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [id.tenant, rows[0].id, module, level]);
    }
    return rows[0].id;
  };
  const grant = (userId, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [id.tenant, userId, roleId, branchId, scope]);
  const staff = (branchId, no, name, userId, status = 'active') =>
    owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id, status, left_on, category, designation)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01', $5, $6, CASE WHEN $6 = 'left' THEN DATE '2026-03-31' END, 'teaching', 'Teacher')`,
      [id.tenant, branchId, no, name, userId, status],
    );

  id.principalRole = await role('principal', [['roles_audit', 'A'], ['attendance', 'A']]);
  id.classTeacherRole = await role('class_teacher', [['attendance', 'W']]);

  id.principal = await login('principal');
  await grant(id.principal, id.principalRole, null, null);

  id.anita = await login('anita');
  id.bala = await login('bala');
  id.dev = await login('dev');
  id.esha = await login('esha');
  await staff(id.MAIN, 'T-1', 'Anita', id.anita);
  await staff(id.MAIN, 'T-2', 'Bala', id.bala);
  await staff(id.MAIN, 'T-3', 'Chitra', null);
  await staff(id.MAIN, 'T-4', 'Dev', id.dev, 'left');
  await staff(id.NORTH, 'T-5', 'Esha', id.esha);
  await grant(id.bala, id.classTeacherRole, id.MAIN, { own_sections: true });

  const klass = (await owner.query('INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, 6) RETURNING id', [id.tenant, id.MAIN, YEAR, 'Grade 6'])).rows[0].id;
  id.sixA = (await owner.query("INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'A', $3) RETURNING id", [id.tenant, klass, id.bala])).rows[0].id;
  id.sixB = (await owner.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'B') RETURNING id", [id.tenant, klass])).rows[0].id;
}

async function buildOtherSchool() {
  const t = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('ct-other', 'Other') RETURNING id")).rows[0].id;
  const b = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'MAIN') RETURNING id", [t])).rows[0].id;
  const k = (await owner.query("INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 1', 1) RETURNING id", [t, b, YEAR])).rows[0].id;
  id.otherSection = (await owner.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [t, k])).rows[0].id;
}

test('lists active staff of the campus who can sign in, and says who holds the role', async () => {
  const r = await options(id.sixB);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.classTeacherRoleId, id.classTeacherRole);
  assert.deepEqual(r.body.items.map((i) => i.fullName), ['Anita', 'Bala']);
  const [anita, bala] = r.body.items;
  assert.equal(anita.userId, id.anita);
  assert.equal(anita.holdsRole, false);
  assert.deepEqual(anita.classTeacherOf, []);
  assert.equal(bala.holdsRole, true);
  assert.deepEqual(bala.classTeacherOf, ['Grade 6 A']);
});

test('a section does not count itself among the sections its teacher already leads', async () => {
  const r = await options(id.sixA);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.find((i) => i.userId === id.bala).classTeacherOf, []);
});

test('assigning through the section, then granting the role through people, round trips', async () => {
  const set = await call('PATCH', `academic/sections/${id.sixB}`, 'principal', { classTeacherId: id.anita });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const stored = (await owner.query('SELECT class_teacher_id FROM section WHERE id = $1', [id.sixB])).rows[0].class_teacher_id;
  assert.equal(stored, id.anita);

  const granted = await call('POST', `people/${id.anita}/grants`, 'principal', {
    roleId: id.classTeacherRole,
    reach: { campusId: id.MAIN, ownSections: true },
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));

  const after = await options(id.sixA);
  const anita = after.body.items.find((i) => i.userId === id.anita);
  assert.equal(anita.holdsRole, true);
  assert.deepEqual(anita.classTeacherOf, ['Grade 6 B']);

  const cleared = await call('PATCH', `academic/sections/${id.sixB}`, 'principal', { classTeacherId: null });
  assert.equal(cleared.status, 200);
  assert.equal((await owner.query('SELECT class_teacher_id FROM section WHERE id = $1', [id.sixB])).rows[0].class_teacher_id, null);
});

test("another school's section is not found", async () => {
  const r = await options(id.otherSection);
  assert.equal(r.status, 404);
});

test('without roles_audit the list is refused', async () => {
  const r = await options(id.sixB, 'anita');
  assert.equal(r.status, 403);
});
