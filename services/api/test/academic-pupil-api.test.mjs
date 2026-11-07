import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-42: a pupil reads the subject list (GET /v1/academic), with the
 * shipped presets rather than cells a test authored.
 *
 * Found on a phone: the library's subject chips were missing because a pupil
 * got 403. The cell is student_records R on the pupil preset; the grant's
 * own_record scope and the academic route's narrowing keep the pupil to their
 * own school and campus, to subjects, and to reading.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_acadpupil_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
let school;
let rival;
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
  process.env.AUTHZ_MATRIX = MATRIX;

  school = await buildSchool('acadpupil-school');
  rival = await buildSchool('acadpupil-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['principal', 'asha']) token[who] = await signIn(school.slug, who);
  token.rivalPupil = await signIn(rival.slug, 'asha');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, who) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenantSlug,
      email: `${who.toLowerCase()}@${tenantSlug}.example`,
      password: PASSWORD,
    }),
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

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

async function buildSchool(slug) {
  const tenantId = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  const branchId = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).id;
  const annexId = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'ANNEX', 'Annex') RETURNING id", [tenantId])
  ).id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    roles[key] = (
      await q('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id', [
        tenantId,
        key,
      ])
    ).id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const people = {};
  for (const key of ['principal', 'asha']) {
    people[key] = (
      await q(
        `INSERT INTO app_user (tenant_id, full_name, email, status)
         VALUES ($1, $2, $3, 'active') RETURNING id`,
        [tenantId, `${key} person`, `${key}@${slug}.example`],
      )
    ).id;
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }

  const classId = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 9', 9) RETURNING id`,
      [tenantId, branchId, YEAR],
    )
  ).id;
  const sectionId = (
    await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [
      tenantId,
      classId,
    ])
  ).id;
  for (const [branch, code, name] of [
    [branchId, 'MATH', `Mathematics ${slug}`],
    [branchId, 'SCI', `Science ${slug}`],
    [annexId, 'ART', `Annex art ${slug}`],
  ]) {
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branch, YEAR, code, name],
    );
  }
  await q(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
     VALUES ($1, $2, 'ADM-1', 'asha child', $3, $4) RETURNING id`,
    [tenantId, branchId, sectionId, people.asha],
  );

  const grant = (who, role, branch, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      tenantId,
      people[who],
      roles[role],
      branch,
      scope,
    ]);
  await grant('principal', 'principal', null, null);
  await grant('asha', 'pupil', branchId, { own_record: true });
  return { slug, tenantId, branchId, annexId, roles };
}

test('a pupil reads the subject list of their own campus', async () => {
  const { status, body } = await call('GET', 'academic', 'asha');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.subjects.map((s) => s.name).sort(), [
    `Mathematics ${school.slug}`,
    `Science ${school.slug}`,
  ]);
  assert.ok(body.subjects.every((s) => s.branchId === school.branchId));
});

test('and nothing of how the school is laid out, nor another campus or school', async () => {
  const { body } = await call('GET', 'academic', 'asha');
  assert.deepEqual(body.classes, []);
  assert.deepEqual(body.branches.map((b) => b.id), [school.branchId]);
  assert.ok(!JSON.stringify(body).includes(rival.slug));
  assert.ok(!JSON.stringify(body).includes('Annex art'));

  const theirs = await call('GET', 'academic', 'rivalPupil');
  assert.equal(theirs.status, 200);
  assert.ok(theirs.body.subjects.length > 0);
  assert.ok(theirs.body.subjects.every((s) => s.name.endsWith(rival.slug)));
});

test('the principal still sees the whole structure', async () => {
  const { body } = await call('GET', 'academic', 'principal');
  assert.equal(body.subjects.length, 3);
  assert.equal(body.classes.length, 1);
});

test('a pupil reads and never writes', async () => {
  const made = await call('POST', 'academic/subjects', 'asha', {
    code: 'X',
    name: 'Sneaky',
    academicYear: YEAR,
    branchId: school.branchId,
  });
  assert.equal(made.status, 403);
  assert.equal((await call('POST', 'academic/classes', 'asha', { name: 'Z' })).status, 403);
});

test('a school that removes the cell refuses its pupils again, and the migration restores only the default', async () => {
  await owner.query(
    `DELETE FROM role_permission WHERE tenant_id = $1 AND role_id = $2 AND module = 'student_records'`,
    [school.tenantId, school.roles.pupil],
  );
  assert.equal((await call('GET', 'academic', 'asha')).status, 403);

  // The migration is idempotent and writes the cell for the preset role.
  const sql = readFileSync(join(MIGRATIONS, '0077_pupils_read_the_subject_list.sql'), 'utf8');
  await owner.query(sql);
  await owner.query(sql);
  const rows = await owner.query(
    `SELECT count(*)::int AS n FROM role_permission
      WHERE role_id = $1 AND module = 'student_records' AND level = 'R'`,
    [school.roles.pupil],
  );
  assert.equal(rows.rows[0].n, 1);
  assert.equal((await call('GET', 'academic', 'asha')).status, 200);
});
