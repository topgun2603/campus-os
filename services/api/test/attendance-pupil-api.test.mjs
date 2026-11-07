import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-44: a pupil reads their own attendance register and the class
 * comparison cells, with the shipped presets rather than cells a test authored.
 *
 * The cell is attendance R on the pupil preset (exams_grading R, S3-API-31,
 * already carries the exam comparison). Whose marks is the grant's own_record
 * scope, and the comparison's threshold - 5 other children the caller cannot
 * read - is unchanged (D40).
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_attpupil_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const MONTH = '2026-09';
const DAY = '2026-09-07';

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

  school = await buildSchool('attpupil-school');
  rival = await buildSchool('attpupil-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['principal', 'asha', 'ria', 'g1']) token[who] = await signIn(school.slug, who);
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

const call = async (method, path, who, payload, query = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, {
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

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

/**
 * Grade 8: asha and ria (both pupils with logins) and six more, so a pupil
 * reads a class with 7 other children - past the threshold of 5. Grade 9: g1
 * with three others, below it.
 */
async function buildSchool(slug) {
  const tenantId = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  const branchId = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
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
  for (const key of ['principal', 'asha', 'ria', 'g1']) {
    people[key] = (
      await q(
        `INSERT INTO app_user (tenant_id, full_name, email, status)
         VALUES ($1, $2, $3, 'active') RETURNING id`,
        [tenantId, `${key} person`, `${key}@${slug}.example`],
      )
    ).id;
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }

  const section = async (name, ordinal) => {
    const classId = (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, branchId, YEAR, name, ordinal],
      )
    ).id;
    return (
      await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [
        tenantId,
        classId,
      ])
    ).id;
  };
  const grade8 = await section('Grade 8', 8);
  const grade9 = await section('Grade 9', 9);

  const kid = {};
  const student = async (key, sectionId, userId) => {
    kid[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, `ADM-${key}`, `${key} child`, sectionId, userId ?? null],
      )
    ).id;
  };
  await student('asha', grade8, people.asha);
  await student('ria', grade8, people.ria);
  for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) await student(k, grade8);
  await student('g1', grade9, people.g1);
  for (const k of ['g2', 'g3', 'g4']) await student(k, grade9);

  // Everyone present on the 7th except asha; on the 8th everyone but ria.
  const mark = (k, date, state) =>
    q(
      `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state,
                                    source, marked_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, 'teacher', $6, $7, $8) RETURNING 1 AS ok`,
      [tenantId, branchId, kid[k], date, state, people.principal, `${date}T09:00:00Z`, `${k}-${date}`],
    );
  for (const k of Object.keys(kid)) {
    await mark(k, DAY, k === 'asha' ? 'absent' : 'present');
    await mark(k, '2026-09-08', k === 'ria' ? 'absent' : 'present');
  }

  const grant = (who, role, branch, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      tenantId,
      people[who],
      roles[role],
      branch,
      scope,
    ]);
  await grant('principal', 'principal', null, null);
  for (const who of ['asha', 'ria', 'g1']) await grant(who, 'pupil', branchId, { own_record: true });
  return { slug, tenantId, branchId, roles, kid, grade8, grade9, people };
}

const comparison = (who, studentId) =>
  call('GET', 'attendance/class-comparison', who, null, { studentId, month: MONTH });

test('a pupil reads their own register for a day, and only their own mark', async () => {
  const { status, body, text } = await call('GET', 'attendance', 'asha', null, { date: DAY });
  assert.equal(status, 200, text);
  assert.deepEqual(
    body.marks.map((m) => [m.studentId, m.state]),
    [[school.kid.asha, 'absent']],
  );
  for (const k of ['ria', 'c1', 'g1']) assert.ok(!text.includes(school.kid[k]), `${k} is not named`);

  // The twin, on the same day, reads theirs.
  const twin = await call('GET', 'attendance', 'ria', null, { date: DAY });
  assert.deepEqual(twin.body.marks.map((m) => [m.studentId, m.state]), [[school.kid.ria, 'present']]);
});

test('naming another section widens nothing', async () => {
  const { status, body } = await call('GET', 'attendance', 'asha', null, {
    date: DAY,
    sectionId: school.grade9,
  });
  assert.equal(status, 200);
  assert.deepEqual(body.marks, [], 'an empty register, not a 403 that confirms the section');
});

test('the pupil reads the attendance comparison for their own record', async () => {
  const { status, body, text } = await comparison('asha', school.kid.asha);
  assert.equal(status, 200, text);
  // Absent the 7th, present the 8th.
  assert.deepEqual(body.child, { daysMarked: 2, daysAttended: 1, ratePercent: 50 });
  assert.equal(body.minimumOthers, 5);
  // Seven others stand behind the figure, so it is shown: 14 of 16 marks present.
  assert.equal(body.wholeClass.withheld, null, text);
  assert.equal(body.wholeClass.days, 2);
  assert.equal(body.wholeClass.ratePercent, 88);
  assert.ok(!text.includes(school.kid.ria), 'no classmate is named');
});

test('a class too small to hide one child is still withheld from a pupil', async () => {
  // Grade 9 has four children; the pupil reads one, leaving three others.
  const { status, body } = await comparison('g1', school.kid.g1);
  assert.equal(status, 200);
  assert.equal(body.child.ratePercent, 100);
  assert.equal(body.wholeClass.ratePercent, null);
  assert.equal(body.wholeClass.withheld, 'too_few_children');
});

test('the pupil reads the exam comparison for their own record, and not a classmate’s', async () => {
  const own = await call('GET', 'exams/class-comparison', 'asha', null, {
    studentId: school.kid.asha,
  });
  assert.equal(own.status, 200, own.text);
  const twin = await call('GET', 'exams/class-comparison', 'asha', null, {
    studentId: school.kid.ria,
  });
  assert.equal(twin.status, 403);
});

test('a classmate, a child in another section and nobody get the same refusal', async () => {
  const classmate = await comparison('asha', school.kid.ria);
  const otherSection = await comparison('asha', school.kid.g1);
  const nobody = await comparison('asha', randomUUID());
  assert.equal(classmate.status, 403);
  assert.equal(otherSection.status, 403);
  assert.equal(nobody.status, 403);
  assert.deepEqual(classmate.body, nobody.body);
});

test('a pupil reads and never marks attendance', async () => {
  const marks = () => owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action LIKE 'attendance.%' AND action NOT IN ('attendance.refused')").then((r) => r.rows[0].n);
  const before = await marks();
  const batch = await call('POST', 'attendance/batch', 'asha', {
    sectionId: school.grade8,
    date: DAY,
    marks: [{ studentId: school.kid.asha, state: 'present' }],
    idempotencyKey: 'sneaky',
    clientTs: new Date().toISOString(),
  });
  assert.equal(batch.status, 403);
  const remark = await call('PUT', `attendance/${DAY}/students/${school.kid.asha}/remark`, 'asha', {
    remark: 'was here',
  });
  assert.equal(remark.status, 403);
  const { rows } = await owner.query(
    'SELECT state FROM attendance_mark WHERE student_id = $1 AND attendance_date = $2',
    [school.kid.asha, DAY],
  );
  assert.deepEqual(rows.map((r) => r.state), ['absent']);
  assert.equal(await marks(), before, 'a refused write records no change to attendance (the refusal itself is the audit entry)');
});

test('no token reads nothing', async () => {
  assert.equal((await call('GET', 'attendance', null, null, { date: DAY })).status, 401);
});

test('another school’s pupil reads only their own school, and never this one', async () => {
  const theirs = await call('GET', 'attendance', 'rivalPupil', null, { date: DAY });
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.marks.map((m) => m.studentId), [rival.kid.asha]);
  assert.ok(!theirs.text.includes(school.kid.asha));

  const across = await comparison('rivalPupil', school.kid.asha);
  assert.equal(across.status, 403);
  const own = await comparison('rivalPupil', rival.kid.asha);
  assert.equal(own.status, 200);
  assert.equal(own.body.child.daysMarked, 2);
});

test('a school that removes the cell refuses its pupils again, and the migration restores only the default', async () => {
  await owner.query(
    `DELETE FROM role_permission WHERE tenant_id = $1 AND role_id = $2 AND module = 'attendance'`,
    [school.tenantId, school.roles.pupil],
  );
  assert.equal((await call('GET', 'attendance', 'asha', null, { date: DAY })).status, 403);
  assert.equal((await comparison('asha', school.kid.asha)).status, 403);

  const sql = readFileSync(join(MIGRATIONS, '0081_pupils_read_their_own_attendance.sql'), 'utf8');
  await owner.query(sql);
  await owner.query(sql);
  const rows = await owner.query(
    `SELECT count(*)::int AS n FROM role_permission
      WHERE role_id = $1 AND module = 'attendance' AND level = 'R'`,
    [school.roles.pupil],
  );
  assert.equal(rows.rows[0].n, 1);
  assert.equal((await call('GET', 'attendance', 'asha', null, { date: DAY })).status, 200);

  // A school that chose differently keeps its choice.
  await owner.query(
    `UPDATE role_permission SET level = 'W' WHERE role_id = $1 AND module = 'attendance'`,
    [school.roles.pupil],
  );
  await owner.query(sql);
  const kept = await owner.query(
    `SELECT level FROM role_permission WHERE role_id = $1 AND module = 'attendance'`,
    [school.roles.pupil],
  );
  assert.equal(kept.rows[0].level, 'W');
});
