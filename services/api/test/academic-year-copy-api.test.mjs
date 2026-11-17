import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Starting a year from another year's setup (S4-WEB-129), over HTTP.
 *
 * 2026-27 at the main campus: Grade 1 with sections A and B (B retired),
 * Mathematics and Physical Education (optional in exams), Maths 8 periods a
 * week, section A taking 9, and Term 1 with dates. A rival school has a
 * 2026-27 of its own that must never be copied.
 *
 *   principal   roles_audit W - starts a year
 *   office      roles_audit R - reads only
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_year_copy_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'office'];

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
  for (const who of PEOPLE) token[who] = await signIn(`${who}@years.example`);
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
    body: JSON.stringify({ tenantSlug: 'year-school', email, password: PASSWORD }),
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
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};
const copy = (body, who = 'principal') => call('POST', 'academic/years/copy', who, body);

test('the previous year starts from this one: classes, live sections, subjects, periods, a section’s own subjects, terms without dates', async () => {
  const done = await copy({ from: '2026-27', to: '2025-26' });
  assert.equal(done.status, 201, done.text);
  const view = done.body;
  assert.equal(view.academicYear, '2025-26');
  assert.deepEqual(view.years, ['2026-27', '2025-26'], 'the new year is in the picker');

  assert.deepEqual(view.classes.map((c) => [c.name, c.sections.map((s) => [s.name, s.room, s.capacity, s.classTeacherId])]), [
    ['Grade 1', [['A', 'Room 1', 40, null]]],
  ], 'the retired section stays behind, and no class teacher is carried over');
  assert.deepEqual(
    view.subjects.map((s) => [s.code, s.name, s.examOptional, s.classIds.length]),
    [
      ['MATH', 'Mathematics', false, 1],
      ['PE', 'Physical Education', true, 1],
    ],
  );
  assert.deepEqual(view.terms.map((t) => [t.name, t.startsOn, t.endsOn]), [['Term 1', null, null]]);

  const { rows: periods } = await owner.query(
    `SELECT cs.periods_per_week FROM class_subject cs JOIN class c ON c.id = cs.class_id JOIN subject s ON s.id = cs.subject_id
      WHERE c.academic_year = '2025-26' AND s.code = 'MATH'`,
  );
  assert.deepEqual(periods, [{ periods_per_week: 8 }]);
  const { rows: own } = await owner.query(
    `SELECT ss.periods_per_week, sec.name FROM section_subject ss JOIN section sec ON sec.id = ss.section_id
       JOIN class c ON c.id = ss.class_id WHERE c.academic_year = '2025-26'`,
  );
  assert.deepEqual(own, [{ periods_per_week: 9, name: 'A' }]);

  const { rows: trail } = await owner.query(
    "SELECT after->>'from' AS from, after->>'to' AS to, (after->>'classes')::int AS classes FROM audit_event WHERE action = 'academic.year_copied'",
  );
  assert.deepEqual(trail, [{ from: '2026-27', to: '2025-26', classes: 1 }]);

  // This year is untouched.
  const now = await call('GET', 'academic?academicYear=2026-27', 'principal');
  assert.equal(now.body.classes[0].id, id.grade1);
  assert.equal(now.body.terms[0].startsOn, '2026-06-01');
});

test('a year that already has classes is not copied over, and nothing half-done is left', async () => {
  const again = await copy({ from: '2026-27', to: '2025-26' });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /2025-26 already has classes at Main/);
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM class WHERE academic_year = '2025-26'");
  assert.equal(rows[0].n, 1);
});

test('a year that is not two years in a row, the same year, or one with nothing in it is refused', async () => {
  assert.equal((await copy({ from: '2026-27', to: '2025-27' })).status, 422);
  assert.equal((await copy({ from: '2026-27', to: '2026-27' })).status, 422);
  const empty = await copy({ from: '2019-20', to: '2018-19' });
  assert.equal(empty.status, 422);
  assert.match(empty.body.message, /2019-20 has no classes to copy/);
  assert.equal((await copy({ from: '2026-27', to: 'next year' })).status, 400);
});

test('starting a year is a write: a reader is refused, and another school’s year is never copied', async () => {
  assert.equal((await copy({ from: '2026-27', to: '2027-28' }, 'office')).status, 403);
  const next = await copy({ from: '2026-27', to: '2027-28' });
  assert.equal(next.status, 201, next.text);
  assert.deepEqual(next.body.classes.map((c) => c.name), ['Grade 1'], 'not the rival’s Their Grade 1');
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM class WHERE tenant_id = $1 AND academic_year = '2027-28'",
    [id.rival],
  );
  assert.equal(rows[0].n, 0);
});

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('year-school', 'Year School') RETURNING id")).id;
  id.branch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  id.user = {};
  for (const key of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@years.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[key] = user.id;
  }
  const role = async (key, level) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    for (const [module, l] of [['roles_audit', level], ['student_records', 'R']]) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [id.tenant, r.id, module, l]);
    }
    return r.id;
  };
  for (const [who, level] of [['principal', 'W'], ['office', 'R']]) {
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
      id.tenant,
      id.user[who],
      await role(who, level),
    ]);
  }

  id.grade1 = (
    await q(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 1', 1) RETURNING id",
      [id.tenant, id.branch],
    )
  ).id;
  const teacher = id.user.office;
  const secA = (
    await q(
      "INSERT INTO section (tenant_id, class_id, name, room, capacity, class_teacher_id) VALUES ($1, $2, 'A', 'Room 1', 40, $3) RETURNING id",
      [id.tenant, id.grade1, teacher],
    )
  ).id;
  await owner.query("INSERT INTO section (tenant_id, class_id, name, active) VALUES ($1, $2, 'B', false)", [id.tenant, id.grade1]);
  const subject = async (code, name, ordinal, optional) =>
    (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal, exam_optional)
         VALUES ($1, $2, '2026-27', $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, code, name, ordinal, optional],
      )
    ).id;
  const maths = await subject('MATH', 'Mathematics', 0, false);
  const pe = await subject('PE', 'Physical Education', 1, true);
  await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id, periods_per_week) VALUES ($1, $2, $3, 8), ($1, $2, $4, 2)', [
    id.tenant,
    id.grade1,
    maths,
    pe,
  ]);
  await owner.query(
    `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken, periods_per_week)
     VALUES ($1, $2, $3, $4, $5, true, 9)`,
    [id.tenant, id.branch, secA, id.grade1, maths],
  );
  await owner.query(
    `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal, starts_on, ends_on)
     VALUES ($1, $2, '2026-27', 'Term 1', 1, '2026-06-01', '2026-09-30')`,
    [id.tenant, id.branch],
  );

  id.rival = (await q("INSERT INTO tenant (slug, name) VALUES ('year-rival', 'Rival') RETURNING id")).id;
  const rivalBranch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.rival])).id;
  await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Their Grade 1', 1)",
    [id.rival, rivalBranch],
  );
}
