import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A child's published date sheets (S4-API-122), over HTTP, with the shipped
 * presets: the parent and student apps read what the school published.
 *
 * Grade 9 has Unit Test 1 with Mathematics and Science signed off and dated,
 * Hindi signed off but with no day yet, and English still a draft. Section B
 * does not take Science. Asha (9-A) has a login and a mother; Rohan (9-B) has
 * a login. Another school has its own Grade 9 and its own unit test.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_datesheets_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2024-25';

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

  school = await buildSchool('sheets-school');
  rival = await buildSchool('sheets-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['principal', 'ashaMum', 'asha', 'rohan']) token[who] = await signIn(school.slug, who);
  token.rivalMum = await signIn(rival.slug, 'ashaMum');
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
    body: JSON.stringify({ tenantSlug, email: `${who.toLowerCase()}@${tenantSlug}.example`, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const sheets = async (who, studentId) => {
  const response = await fetch(`${base}/v1/exams/date-sheets?studentId=${studentId}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

test('a parent reads their child’s published date sheet: day, time, length, maximum and pass mark', async () => {
  const read = await sheets('ashaMum', school.students.asha);
  assert.equal(read.status, 200, read.text);
  assert.equal(read.body.length, 1);
  const [exam] = read.body;
  assert.deepEqual(
    { name: exam.examName, kind: exam.kind, year: exam.academicYear, cls: exam.className, from: exam.startsOn, to: exam.endsOn },
    { name: 'Unit Test 1', kind: 'unit_test', year: YEAR, cls: 'Grade 9', from: '2024-07-15', to: '2024-07-19' },
  );
  assert.deepEqual(
    exam.papers.map((p) => [p.subjectName, p.sitsOn, p.startsAt, p.durationMinutes, p.totalMarks, p.passMarks]),
    [
      ['Mathematics', '2024-07-15', '09:30', 90, 50, 18],
      ['Science', '2024-07-16', '09:30', 90, 50, null],
    ],
    'Hindi has no day and English is a draft: neither is on the sheet a family sees',
  );
});

test('the child reads their own; a section that does not take a subject is not shown its paper', async () => {
  const asha = await sheets('asha', school.students.asha);
  assert.equal(asha.status, 200, asha.text);
  assert.equal(asha.body[0].papers.length, 2);

  const rohan = await sheets('rohan', school.students.rohan);
  assert.equal(rohan.status, 200, rohan.text);
  assert.deepEqual(rohan.body[0].papers.map((p) => p.subjectName), ['Mathematics'], '9-B does not take Science');
});

test('nobody reads another child’s date sheet, at this school or another, and nobody without signing in', async () => {
  assert.equal((await sheets('rohan', school.students.asha)).status, 403, 'a classmate');
  assert.equal((await sheets('ashaMum', school.students.rohan)).status, 403, 'another family');
  assert.equal((await sheets('rivalMum', school.students.asha)).status, 403, 'another school');
  assert.equal((await sheets(null, school.students.asha)).status, 401);
  const bad = await sheets('principal', 'not-a-uuid');
  assert.equal(bad.status, 400);
});

test('staff who reach the child read the same sheet', async () => {
  const read = await sheets('principal', school.students.asha);
  assert.equal(read.status, 200, read.text);
  assert.equal(read.body[0].papers.length, 2);
});

async function buildSchool(slug) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenantId = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  const branchId = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])).id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    roles[key] = (await q('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id', [tenantId, key])).id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const people = {};
  for (const key of ['principal', 'ashaMum', 'asha', 'rohan']) {
    people[key] = (
      await q("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [
        tenantId,
        `${key} person`,
        `${key.toLowerCase()}@${slug}.example`,
      ])
    ).id;
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }

  const classId = (
    await q("INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 9', 9) RETURNING id", [
      tenantId,
      branchId,
      YEAR,
    ])
  ).id;
  const section = async (name) =>
    (await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, classId, name])).id;
  const secA = await section('A');
  const secB = await section('B');

  const subjects = {};
  for (const [key, code, name, ordinal] of [
    ['maths', 'MATH', 'Mathematics', 0],
    ['science', 'SCI', 'Science', 1],
    ['hindi', 'HIN', 'Hindi', 2],
    ['english', 'ENG', 'English', 3],
  ]) {
    subjects[key] = (
      await q('INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [
        tenantId,
        branchId,
        YEAR,
        code,
        name,
        ordinal,
      ])
    ).id;
  }
  for (const sub of Object.values(subjects)) {
    await q('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [tenantId, classId, sub]);
  }
  await q(
    'INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken) VALUES ($1, $2, $3, $4, $5, false)',
    [tenantId, branchId, secB, classId, subjects.science],
  );

  const students = {};
  for (const [key, login, no, sec] of [
    ['asha', people.asha, 1, secA],
    ['rohan', people.rohan, 2, secB],
  ]) {
    students[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, `ADM-${no}`, `${key} child`, sec, login],
      )
    ).id;
  }
  await q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
    tenantId,
    students.asha,
    people.ashaMum,
  ]);

  const grant = (who, role, branch, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [tenantId, people[who], roles[role], branch, scope]);
  await grant('principal', 'principal', null, null);
  await grant('ashaMum', 'parent', branchId, { own_children: true });
  await grant('asha', 'pupil', branchId, { own_record: true });
  await grant('rohan', 'pupil', branchId, { own_record: true });

  const examId = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, kind, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Unit Test 1', 'unit_test', '2024-07-15', '2024-07-19') RETURNING id`,
      [tenantId, classId, YEAR],
    )
  ).id;
  const paper = async (subjectId, status, sitsOn, startsAt, passMarks) => {
    const id = (
      await q(
        `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes, source, sits_on, starts_at, pass_marks)
         VALUES ($1, $2, $3, 50, 90, 'marks_only', $4, $5, $6) RETURNING id`,
        [tenantId, examId, subjectId, sitsOn, startsAt, passMarks],
      )
    ).id;
    if (status === 'signed_off') {
      await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [id]);
      await q(
        "UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'principal person', signed_off_at = now(), sealed_until = current_date + 30 WHERE id = $1",
        [id],
      );
    }
  };
  await paper(subjects.maths, 'signed_off', '2024-07-15', '09:30', 18);
  await paper(subjects.science, 'signed_off', '2024-07-16', '09:30', null);
  await paper(subjects.hindi, 'signed_off', null, null, null);
  await paper(subjects.english, 'draft', '2024-07-17', '09:30', null);

  return { slug, tenantId, students };
}
