import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Pupils read their own results (S3-API-31), over HTTP, with the presets the
 * product ships rather than cells a test authored.
 *
 * The pupil preset holds exams_grading at R, and the pupil's grant is
 * narrowed to {"own_record": true}: the one child whose login this is. So a
 * pupil reads their own published results and the school's grading scale -
 * and never a classmate's results, never marks that are not yet published,
 * never a mark sheet, a paper or the question bank, and nothing at another
 * school.
 *
 * The cast, all with the shipped presets applied by the code the seed and
 * authz:sync use:
 *   principal  no branch, no scope: the school
 *   ashaMum    parent, {"own_children": true}, Asha's mother
 *   asha       pupil, {"own_record": true}, Asha's own login
 *   rohan      pupil, {"own_record": true}, Rohan's own login - Asha's classmate
 * and Diya, a classmate with no login. At another school: a pupil of theirs.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pupilres_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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

  school = await buildSchool('pupilres-school');
  rival = await buildSchool('pupilres-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn(school.slug, who);
  }
  token.rivalPupil = await signIn(rival.slug, 'asha');

  // Maths is published; Science is entered and submitted, not published.
  school.maths = await sealedPaperWithMarks(school, school.subjects.maths, 80, {
    asha: 72,
    rohan: 40,
    diya: 55,
  });
  await publish(school.maths, ['submit', 'sign-off', 'publish']);
  school.science = await sealedPaperWithMarks(school, school.subjects.science, 50, {
    asha: 30,
    rohan: 45,
  });
  await publish(school.science, ['submit']);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ plumbing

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
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b ?? {});
const put = (p, w, b) => call('PUT', p, w, b ?? {});

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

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
  for (const key of ['principal', 'ashaMum', 'asha', 'rohan']) {
    people[key] = (
      await q(
        `INSERT INTO app_user (tenant_id, full_name, email, status)
         VALUES ($1, $2, $3, 'active') RETURNING id`,
        [tenantId, `${key} person`, `${key.toLowerCase()}@${slug}.example`],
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
  const subjects = {};
  for (const [key, code, name] of [
    ['maths', 'MATH', 'Mathematics'],
    ['science', 'SCI', 'Science'],
  ]) {
    subjects[key] = (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, branchId, YEAR, code, name],
      )
    ).id;
  }

  const students = {};
  for (const [key, login, no] of [
    ['asha', people.asha, 1],
    ['rohan', people.rohan, 2],
    ['diya', null, 3],
  ]) {
    students[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, `ADM-${no}`, `${key} child`, sectionId, login],
      )
    ).id;
  }
  await q(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, students.asha, people.ashaMum],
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
  await grant('ashaMum', 'parent', branchId, { own_children: true });
  await grant('asha', 'pupil', branchId, { own_record: true });
  await grant('rohan', 'pupil', branchId, { own_record: true });

  // The school's scale, in force before anything is published.
  const scaleId = (
    await q(
      `INSERT INTO grading_scale (tenant_id, name, academic_year, bands, created_by_label)
       VALUES ($1, 'School scale', $2, $3, 'principal person') RETURNING id`,
      [
        tenantId,
        YEAR,
        JSON.stringify([
          { label: 'Distinction', minPct: 75, maxPct: 100, passes: true },
          { label: 'Pass', minPct: 33, maxPct: 75, passes: true },
          { label: 'Fail', minPct: 0, maxPct: 33, passes: false },
        ]),
      ],
    )
  ).id;

  const examId = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
      [tenantId, classId, YEAR],
    )
  ).id;

  return { slug, tenantId, branchId, people, roles, subjects, students, scaleId, examId };
}

/** A paper an HOD has sealed and marks entered on it, written as the owner. */
async function sealedPaperWithMarks(s, subjectId, total, marks) {
  const paper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, $4, 60) RETURNING id`,
      [s.tenantId, s.examId, subjectId, total],
    )
  ).id;
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Q', 'A', $3, 'teacher_written')`,
    [s.tenantId, paper, total],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paper]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'principal person',
            signed_off_at = now(), sealed_until = current_date + 30 WHERE id = $1`,
    [paper],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [s.tenantId, paper]);
  for (const [kid, mark] of Object.entries(marks)) {
    await q(
      `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded,
                              absent, entered_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, false, 'teacher person')`,
      [s.tenantId, paper, s.examId, subjectId, s.students[kid], mark],
    );
  }
  return paper;
}

async function publish(paper, steps) {
  for (const step of steps) {
    const r = await post(`exams/papers/${paper}/marks/${step}`, 'principal');
    assert.equal(r.status, 200, `${step}: ${r.text}`);
  }
}

const results = (who, studentId) => get(`exams/results?studentId=${studentId}`, who);

// ---------------------------------------------------------------- the cell

test('the pupil preset holds exams_grading at R - read, never write or approve', async () => {
  const matrix = JSON.parse(readFileSync(MATRIX, 'utf8'));
  assert.equal(matrix.roles.pupil.exams_grading, 'R');

  const cell = await q('SELECT level, field_mask FROM role_permission WHERE role_id = $1 AND module = $2', [
    school.roles.pupil,
    'exams_grading',
  ]);
  assert.deepEqual(cell, { level: 'R', field_mask: null });
});

// -------------------------------------------------------- their own results

test('a pupil reads their own published results, graded on the scale they were published under', async () => {
  const { status, body, text } = await results('asha', school.students.asha);
  assert.equal(status, 200, text);
  // Maths is published; Science is submitted and is not.
  assert.equal(body.length, 1);
  const [maths] = body;
  assert.equal(maths.subjectName, 'Mathematics');
  assert.equal(maths.marks, 72);
  assert.equal(maths.totalMarks, 80);
  assert.equal(maths.percentage, 90);
  assert.equal(maths.grade, 'Distinction');
  assert.equal(maths.gradingScale.id, school.scaleId);

  // The same answer their mother gets.
  const mothers = await results('ashaMum', school.students.asha);
  assert.equal(mothers.status, 200);
  assert.deepEqual(mothers.body, body);
});

test('a pupil reads the school’s grading scale, and cannot write one', async () => {
  const list = await get('settings/grading-scales', 'asha');
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(
    list.body.map((s) => s.id),
    [school.scaleId],
  );
  const one = await get(`settings/grading-scales/${school.scaleId}`, 'asha');
  assert.equal(one.status, 200, one.text);
  assert.equal(one.body.bands.length, 3);

  const written = await post('settings/grading-scales', 'asha', {
    name: 'Mine',
    academicYear: YEAR,
    bands: [{ label: 'A', minPct: 0, maxPct: 100, passes: true }],
  });
  assert.equal(written.status, 403);
});

test('nothing unpublished reaches a pupil: submitted, signed off, then published', async () => {
  const science = () =>
    results('asha', school.students.asha).then((r) => r.body.find((x) => x.subjectName === 'Science'));
  assert.equal(await science(), undefined);
  await publish(school.science, ['sign-off']);
  assert.equal(await science(), undefined);
  await publish(school.science, ['publish']);
  const published = await science();
  assert.equal(published.marks, 30);
  assert.equal(published.grade, 'Pass');
});

// --------------------------------------------------------- never anybody else

test('a pupil never reads a classmate’s results, with or without a login of their own', async () => {
  for (const [who, kid] of [
    ['asha', school.students.rohan],
    ['asha', school.students.diya],
    ['rohan', school.students.asha],
    ['asha', randomUUID()],
  ]) {
    const { status, text } = await results(who, kid);
    assert.equal(status, 403, `${who} -> ${kid}: ${text}`);
  }
  // Their own, still.
  assert.equal((await results('rohan', school.students.rohan)).status, 200);
});

test('a pupil reaches no mark sheet, no paper and no question bank', async () => {
  assert.equal((await get(`exams/papers/${school.maths}/marks`, 'asha')).status, 403);
  assert.equal((await get(`exams/papers/${school.maths}`, 'asha')).status, 403);
  assert.equal((await get(`exams/bank?subjectId=${school.subjects.maths}`, 'asha')).status, 403);
  // And writes nothing.
  const marks = await put(`exams/papers/${school.science}/marks`, 'asha', {
    entries: [{ studentId: school.students.asha, marks: 50 }],
  });
  assert.equal(marks.status, 403);
  assert.equal((await post(`exams/papers/${school.maths}/marks/reopen`, 'asha', { reason: 'mine' })).status, 403);
});

test('another school: nothing of ours to their pupil, nothing of theirs to ours', async () => {
  assert.equal((await results('rivalPupil', school.students.asha)).status, 403);
  assert.equal((await results('asha', rival.students.asha)).status, 403);
  // Their own pupil reads their own record: nothing is published there.
  const theirs = await results('rivalPupil', rival.students.asha);
  assert.equal(theirs.status, 200, theirs.text);
  assert.deepEqual(theirs.body, []);
  // Each school's scale is its own.
  const scales = await get('settings/grading-scales', 'rivalPupil');
  assert.deepEqual(
    scales.body.map((s) => s.id),
    [rival.scaleId],
  );
  assert.equal((await get(`settings/grading-scales/${school.scaleId}`, 'rivalPupil')).status, 404);
});

test('a school that takes the cell off its pupil role turns pupils away, with no code change', async () => {
  await owner.query("DELETE FROM role_permission WHERE role_id = $1 AND module = 'exams_grading'", [
    school.roles.pupil,
  ]);
  try {
    assert.equal((await results('asha', school.students.asha)).status, 403);
    assert.equal((await get('settings/grading-scales', 'asha')).status, 403);
    // Their mother is untouched.
    assert.equal((await results('ashaMum', school.students.asha)).status, 200);
  } finally {
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'exams_grading', 'R')`,
      [school.tenantId, school.roles.pupil],
    );
  }
});
