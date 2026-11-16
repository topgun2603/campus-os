import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The teacher publishes their own marks (S4-API-106, ADR-0034 point 2).
 *
 * The owner, 2026-11-15: "There is not need of HOD signs off" - and the
 * teacher, not the principal, releases marks to families. With nobody else
 * looking, what is held here is what stands in for the second look: every
 * child marked or absent before it goes; only somebody who teaches every
 * section sitting the paper releases it; a fix is a recall with a reason; and
 * a parent sees the marks exactly while they are published.
 *
 *   maths     exams W, own_sections; the timetable: Maths to 9-A only
 *   science   exams W, own_sections; the timetable: Science to 9-A and 9-B
 *   parent    exams R, own_children; Asha's mother
 *
 * Grade 9: Asha and Ben in 9-A, Diya in 9-B. Both papers are marks-only and
 * signed off, as a published date sheet leaves them (S4-API-105).
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_marks_release_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['maths', 'science', 'parent'];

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
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn(`${who}@release.example`);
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
    body: JSON.stringify({ tenantSlug: 'release-school', email, password: PASSWORD }),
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
const put = (p, w, b) => call('PUT', p, w, b);

const marks = (paper) => `exams/papers/${paper}/marks`;
const ashaResults = async () => {
  const { status, body } = await get(`exams/results?studentId=${id.asha}`, 'parent');
  assert.equal(status, 200, JSON.stringify(body));
  return body.map((r) => r.subjectName);
};

test('a sheet with a child unmarked is not published', async () => {
  const entered = await put(marks(id.sciPaper), 'science', {
    entries: [
      { studentId: id.asha, marks: 71 },
      { studentId: id.ben, marks: 64 },
    ],
  });
  assert.equal(entered.status, 200, entered.text);

  const refused = await post(`${marks(id.sciPaper)}/release`, 'science');
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.message, /One child has no mark yet/);
  assert.deepEqual(await ashaResults(), [], 'nothing reaches the parent');
});

test('a teacher of one section does not publish a paper two sections sat', async () => {
  const entered = await put(marks(id.mathsPaper), 'maths', {
    entries: [
      { studentId: id.asha, marks: 50 },
      { studentId: id.ben, marks: 40 },
    ],
  });
  assert.equal(entered.status, 200, entered.text);

  const refused = await post(`${marks(id.mathsPaper)}/release`, 'maths');
  assert.equal(refused.status, 403, refused.text);
  assert.match(refused.body.message, /every section sitting the paper/);
});

test('the teacher publishes in one step, named on every stamp, and the parent sees it', async () => {
  await put(marks(id.sciPaper), 'science', { entries: [{ studentId: id.diya, absent: true }] });

  const released = await post(`${marks(id.sciPaper)}/release`, 'science');
  assert.equal(released.status, 200, released.text);
  assert.equal(released.body.status, 'published');
  assert.equal(released.body.submittedBy, 'science person');
  assert.equal(released.body.signedOffBy, 'science person');
  assert.ok(released.body.publishedAt);

  assert.deepEqual(await ashaResults(), ['Science']);

  const { rows } = await owner.query(
    `SELECT summary FROM audit_event WHERE action = 'exam_mark_sheet.published' AND entity_id = $1`,
    [id.sciPaper],
  );
  assert.equal(rows.length, 1);
  assert.match(rows[0].summary, /by the teacher: 2 marked, 1 absent/);

  const { rows: exam } = await owner.query('SELECT marks_posted_by_label FROM exam WHERE id = $1', [id.exam]);
  assert.equal(exam[0].marks_posted_by_label, 'science person');

  const again = await post(`${marks(id.sciPaper)}/release`, 'science');
  assert.equal(again.status, 409);
});

test('published marks are locked; a fix is a recall with a reason', async () => {
  const locked = await put(marks(id.sciPaper), 'science', { entries: [{ studentId: id.asha, marks: 72 }] });
  assert.equal(locked.status, 409, locked.text);

  const noReason = await post(`${marks(id.sciPaper)}/recall`, 'science', {});
  assert.equal(noReason.status, 400);

  const notTheirs = await post(`${marks(id.sciPaper)}/recall`, 'maths', { reason: 'Totalling error' });
  assert.equal(notTheirs.status, 403, notTheirs.text);

  const recalled = await post(`${marks(id.sciPaper)}/recall`, 'science', { reason: 'Totalling error on Q4' });
  assert.equal(recalled.status, 200, recalled.text);
  assert.equal(recalled.body.status, 'entering');
  assert.equal(recalled.body.reopenCount, 1);
  assert.equal(recalled.body.reopenedBy, 'science person');
  assert.match(recalled.body.reopenReason, /Q4/);
  assert.deepEqual(await ashaResults(), [], 'off the parent’s screen until released again');

  const fixed = await put(marks(id.sciPaper), 'science', { entries: [{ studentId: id.asha, marks: 72 }] });
  assert.equal(fixed.status, 200, fixed.text);
  const again = await post(`${marks(id.sciPaper)}/release`, 'science');
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(await ashaResults(), ['Science']);
});

test('a parent does not release or recall', async () => {
  const release = await post(`${marks(id.mathsPaper)}/release`, 'parent');
  assert.equal(release.status, 403);
});

test('another school’s paper is not there to publish', async () => {
  const refused = await post(`${marks(id.rivalPaper)}/release`, 'science');
  assert.equal(refused.status, 403);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM exam_mark_sheet WHERE paper_id = $1', [
    id.rivalPaper,
  ]);
  assert.equal(rows[0].n, 0, 'and nothing was opened on it');
});

// -------------------------------------------------------------- fixtures

test('a section that does not take the subject owes no marks on it, and none can be entered (S4-API-112)', async () => {
  // Section B drops Mathematics: the maths teacher, who teaches only A, now teaches every section sitting it.
  await owner.query(
    `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken)
     VALUES ($1, $2, $3, $4, $5, false)`,
    [id.tenant, id.branch, id.sectionB, id.class, id.maths],
  );

  const sheet = await get(marks(id.mathsPaper), 'maths');
  assert.equal(sheet.status, 200, sheet.text);
  assert.ok(!sheet.body.rows.some((r) => r.studentId === id.diya), 'Diya is not on the sheet');

  // Within the teacher's reach, so the refusal is the subject's and not the section's.
  await owner.query(
    `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
     SELECT tenant_id, branch_id, $1, period_id, 2, subject_id, teacher_staff_id
       FROM timetable_entry WHERE section_id = $2 AND subject_id = $3 LIMIT 1`,
    [id.sectionB, id.sectionA, id.maths],
  );
  const refused = await put(marks(id.mathsPaper), 'maths', { entries: [{ studentId: id.diya, marks: 30 }] });
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.message, /Diya Nair's section does not take this subject/);

  const released = await post(`${marks(id.mathsPaper)}/release`, 'maths');
  assert.equal(released.status, 200, released.text);
  assert.equal(released.body.status, 'published');
});

async function signedOffPaper(tenant, examId, subjectId) {
  const { rows } = await owner.query(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes, source, sits_on)
     VALUES ($1, $2, $3, 80, 180, 'marks_only', '2026-09-14') RETURNING id`,
    [tenant, examId, subjectId],
  );
  await owner.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [rows[0].id]);
  await owner.query(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'coordinator',
            signed_off_at = now(), sealed_until = current_date WHERE id = $1`,
    [rows[0].id],
  );
  return rows[0].id;
}

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('release-school', 'Release School') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  id.user = {};
  for (const key of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@release.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[key] = user.id;
  }

  id.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 9', 9) RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;
  const section = async (name) =>
    (
      await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
        id.tenant,
        id.class,
        name,
      ])
    ).id;
  id.sectionA = await section('A');
  id.sectionB = await section('B');

  const subject = async (code, name) => {
    const s = await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id.tenant, id.branch, YEAR, code, name],
    );
    await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
      id.tenant,
      id.class,
      s.id,
    ]);
    return s.id;
  };
  id.maths = await subject('MATH', 'Mathematics');
  id.sci = await subject('SCI', 'Science');

  const pupil = async (no, name, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.branch, no, name, sectionId],
      )
    ).id;
  id.asha = await pupil('ADM-1', 'Asha Menon', id.sectionA);
  id.ben = await pupil('ADM-2', 'Ben Thomas', id.sectionA);
  id.diya = await pupil('ADM-3', 'Diya Nair', id.sectionB);
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [id.tenant, id.asha, id.user.parent],
  );

  const staff = async (key) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [id.tenant, id.branch, `EMP-${key}`, `${key} person`, id.user[key]],
      )
    ).id;
  const mathsStaff = await staff('maths');
  const sciStaff = await staff('science');
  const { rows: periods } = await owner.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, $3, 1, 'Period 1', '08:40', '09:25'),
            ($1, $2, $3, 2, 'Period 2', '09:25', '10:10') RETURNING id`,
    [id.tenant, id.branch, YEAR],
  );
  const lesson = (sectionId, periodId, subjectId, staffId) =>
    owner.query(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      [id.tenant, id.branch, sectionId, periodId, subjectId, staffId],
    );
  await lesson(id.sectionA, periods[0].id, id.maths, mathsStaff);
  await lesson(id.sectionA, periods[1].id, id.sci, sciStaff);
  await lesson(id.sectionB, periods[0].id, id.sci, sciStaff);

  id.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on, kind)
       VALUES ($1, $2, $3, 'Half-yearly', '2026-09-14', '2026-09-26', 'half_yearly') RETURNING id`,
      [id.tenant, id.class, YEAR],
    )
  ).id;
  id.mathsPaper = await signedOffPaper(id.tenant, id.exam, id.maths);
  id.sciPaper = await signedOffPaper(id.tenant, id.exam, id.sci);

  const role = async (key, level) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', $3)",
      [id.tenant, r.id, level],
    );
    return r.id;
  };
  const grant = (who, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, id.user[who], roleId, branchId, scope],
    );
  const teacher = await role('class_teacher', 'W');
  await grant('maths', teacher, id.branch, { own_sections: true });
  await grant('science', teacher, id.branch, { own_sections: true });
  await grant('parent', await role('parent', 'R'), null, { own_children: true });
}

async function buildRival() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('release-rival', 'Rival') RETURNING id")).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  const cls = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Their Grade 9', 9) RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Theirs', '2026-09-14', '2026-09-26') RETURNING id`,
      [tenant, cls, YEAR],
    )
  ).id;
  id.rivalPaper = await signedOffPaper(tenant, exam, subject);
}
