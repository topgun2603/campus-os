import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The exam planner over HTTP (S4-API-105, ADR-0034).
 *
 * A plan is one decision that becomes an exam per class with a marks-only
 * paper per subject; a class's date sheet gives each paper its day; publishing
 * the date sheet signs the papers off, and from then marks go in through the
 * same mark sheet the Studio's papers use. So the end of the story is checked
 * here too: a mark entered against a paper nobody wrote a question for.
 *
 *   principal   exams A, no narrowing - plans
 *   hod         exams A, {"subject_ids": [Maths]} - reads, does not plan
 *   teacher     exams W, own_sections - does not plan
 *
 * Grade 9 and Grade 10 take Maths and Science; Grade 11 takes nothing yet.
 * The exam window (September) is before "today" in the suite's calendar as in
 * a school entering last month's marks, which is the case the seal date is for.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_exam_plans_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['principal', 'hod', 'teacher'];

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

  for (const who of PEOPLE) token[who] = await signIn(`${who}@plans.example`);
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
    body: JSON.stringify({ tenantSlug: 'plan-school', email, password: PASSWORD }),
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

const halfYearly = (extra = {}) => ({
  name: 'Half-yearly',
  kind: 'half_yearly',
  academicYear: YEAR,
  termId: id.term1,
  startsOn: '2026-09-14',
  endsOn: '2026-09-26',
  classIds: [id.grade9, id.grade10],
  totalMarks: 80,
  durationMinutes: 180,
  passMarks: 27,
  ...extra,
});

const sheetOf = async (examId, who = 'principal') => {
  const { status, body } = await get(`exams/${examId}/date-sheet`, who);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};
const row = (sheet, subjectName) => sheet.rows.find((r) => r.subjectName === subjectName);

// ------------------------------------------------------------ planning

test('only someone with exams A across the campus plans an exam', async () => {
  // The subject HOD holds A, narrowed to Maths: a plan is about whole classes.
  const hod = await post('exam-plans', 'hod', halfYearly());
  assert.equal(hod.status, 403, hod.text);
  const teacher = await post('exam-plans', 'teacher', halfYearly());
  assert.equal(teacher.status, 403, teacher.text);
});

test('a class that takes no subjects is named, and nothing is written', async () => {
  const refused = await post('exam-plans', 'principal', halfYearly({ classIds: [id.grade9, id.grade11] }));
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.message, /Grade 11 takes no subjects yet/);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM exam WHERE tenant_id = $1', [id.tenant]);
  assert.equal(rows[0].n, 0, 'not even Grade 9’s exam');
});

test('a plan is checked before it is written: window, term, pass mark, classes', async () => {
  const backwards = await post('exam-plans', 'principal', halfYearly({ endsOn: '2026-09-01' }));
  assert.equal(backwards.status, 422);

  const wrongYear = await post(
    'exam-plans',
    'principal',
    halfYearly({ startsOn: '2027-04-02', endsOn: '2027-04-10' }),
  );
  assert.equal(wrongYear.status, 422);
  assert.match(wrongYear.body.message, /between 2026-04-01 and 2027-03-31/);

  const lastYearsTerm = await post('exam-plans', 'principal', halfYearly({ termId: id.oldTerm }));
  assert.equal(lastYearsTerm.status, 422);
  assert.match(lastYearsTerm.body.message, /No such term/);

  const pass = await post('exam-plans', 'principal', halfYearly({ passMarks: 90 }));
  assert.equal(pass.status, 422);
  assert.match(pass.body.message, /more than the paper’s 80/);

  const lastYearsClass = await post('exam-plans', 'principal', halfYearly({ classIds: [id.oldClass] }));
  assert.equal(lastYearsClass.status, 422);

  const rival = await post('exam-plans', 'principal', halfYearly({ classIds: [id.rivalClass] }));
  assert.equal(rival.status, 422, 'another school’s class is no class of this campus');
});

test('a plan over two classes makes an exam each, with a marks-only paper per subject', async () => {
  const { status, body } = await post('exam-plans', 'principal', halfYearly());
  assert.equal(status, 201, JSON.stringify(body));
  id.plan = body.id;
  assert.equal(body.kind, 'half_yearly');
  assert.equal(body.termName, 'Term 1');
  assert.deepEqual(
    body.classes.map((c) => [c.className, c.papers, c.dated, c.published]),
    [
      ['Grade 9', 2, 0, 0],
      ['Grade 10', 2, 0, 0],
    ],
  );
  id.exam9 = body.classes[0].examId;
  id.exam10 = body.classes[1].examId;

  const sheet = await sheetOf(id.exam9);
  assert.deepEqual(
    sheet.rows.map((r) => [r.subjectName, r.source, r.status, r.totalMarks, r.durationMinutes, r.passMarks]),
    [
      ['Mathematics', 'marks_only', 'draft', 80, 180, 27],
      ['Science', 'marks_only', 'draft', 80, 180, 27],
    ],
  );

  // The exam is an ordinary exam, readable as before, with its kind and term.
  const exam = await get(`exams/${id.exam9}`, 'principal');
  assert.equal(exam.status, 200);
  assert.equal(exam.body.planId, id.plan);
  assert.equal(exam.body.kind, 'half_yearly');
  assert.equal(exam.body.termId, id.term1);
  assert.equal(exam.body.termLabel, 'Term 1', 'older readers still see the term in words');
});

test('the same plan twice, or a class that already has that exam, is a conflict', async () => {
  const again = await post('exam-plans', 'principal', halfYearly());
  assert.equal(again.status, 409);
  assert.match(again.body.message, /Grade 9 and Grade 10 already have an exam called Half-yearly/);
});

test('plans are listed for anybody who reads exams, at their campus', async () => {
  const { status, body } = await get(`exam-plans?academicYear=${YEAR}`, 'hod');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.map((p) => p.name), ['Half-yearly']);

  const byTerm = await get(`exam-plans?termId=${id.oldTerm}`, 'principal');
  assert.deepEqual(byTerm.body, []);
});

// ---------------------------------------------------------- date sheet

test('the date sheet gives each paper its day and time, inside the exam', async () => {
  const sheet = await sheetOf(id.exam9);
  const maths = row(sheet, 'Mathematics');
  const science = row(sheet, 'Science');

  const outside = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, sitsOn: '2026-10-01' }],
  });
  assert.equal(outside.status, 422);
  assert.match(outside.body.message, /outside the exam, 2026-09-14 to 2026-09-26/);

  const tooHigh = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, passMarks: 81 }],
  });
  assert.equal(tooHigh.status, 422);

  // Two subjects on one day is allowed and flagged, not refused.
  const clash = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [
      { paperId: maths.paperId, sitsOn: '2026-09-14', startsAt: '09:30', totalMarks: 100, passMarks: 33 },
      { paperId: science.paperId, sitsOn: '2026-09-14', startsAt: '13:30' },
    ],
  });
  assert.equal(clash.status, 200, JSON.stringify(clash.body));
  assert.deepEqual(clash.body.clashes, ['2026-09-14']);
  assert.equal(row(clash.body, 'Mathematics').totalMarks, 100);
  assert.equal(row(clash.body, 'Mathematics').startsAt, '09:30');

  const fixed = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: science.paperId, sitsOn: '2026-09-16', startsAt: '09:30' }],
  });
  assert.deepEqual(fixed.body.clashes, []);
});

test('writing a date sheet is the planner’s; reading it is anybody’s on exams', async () => {
  const sheet = await sheetOf(id.exam9, 'teacher');
  const refused = await put(`exams/${id.exam9}/date-sheet`, 'hod', {
    rows: [{ paperId: row(sheet, 'Mathematics').paperId, sitsOn: '2026-09-15' }],
  });
  assert.equal(refused.status, 403);
});

test('a paper of another exam is not on this date sheet', async () => {
  const other = await sheetOf(id.exam10);
  const refused = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: row(other, 'Mathematics').paperId, sitsOn: '2026-09-15' }],
  });
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /not on this date sheet/);
});

test('a subject not examined this time comes off the date sheet while a draft', async () => {
  const sheet = await sheetOf(id.exam10);
  const dropped = await put(`exams/${id.exam10}/date-sheet`, 'principal', {
    rows: [{ paperId: row(sheet, 'Science').paperId, drop: true }],
  });
  assert.equal(dropped.status, 200, JSON.stringify(dropped.body));
  assert.deepEqual(dropped.body.rows.map((r) => r.subjectName), ['Mathematics']);
});

// ------------------------------------------------------------ publishing

test('a date sheet with an undated paper is not published', async () => {
  const refused = await post(`exams/${id.exam10}/date-sheet/publish`, 'principal');
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /Mathematics has no day yet/);
});

test('publishing signs the papers off, and marks go in against a paper with no questions', async () => {
  const published = await post(`exams/${id.exam9}/date-sheet/publish`, 'principal');
  assert.equal(published.status, 200, published.text);
  for (const r of published.body.rows) {
    assert.equal(r.status, 'signed_off');
    assert.equal(r.marksEditable, false);
    assert.equal(r.scheduleEditable, true);
  }

  const again = await post(`exams/${id.exam9}/date-sheet/publish`, 'principal');
  assert.equal(again.status, 409, 'nothing left to publish');

  const maths = row(published.body, 'Mathematics');
  const entered = await put(`exams/papers/${maths.paperId}/marks`, 'principal', {
    entries: [
      { studentId: id.asha, marks: 88 },
      { studentId: id.ben, absent: true },
    ],
  });
  assert.equal(entered.status, 200, entered.text);

  const over = await put(`exams/papers/${maths.paperId}/marks`, 'principal', {
    entries: [{ studentId: id.asha, marks: 101 }],
  });
  assert.ok([409, 422].includes(over.status), `a mark over the maximum is refused (${over.status})`);

  const { rows } = await owner.query(
    `SELECT signed_off_by_label, sealed_until >= signed_off_at::date AS sealed_after
       FROM exam_paper WHERE id = $1`,
    [maths.paperId],
  );
  assert.ok(rows[0].signed_off_by_label);
  assert.equal(rows[0].sealed_after, true, 'an exam already sat is sealed from today');
});

test('a published paper keeps its maximum; its day moves until the marks are handed in', async () => {
  const sheet = await sheetOf(id.exam9);
  const maths = row(sheet, 'Mathematics');

  const maximum = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, totalMarks: 90 }],
  });
  assert.equal(maximum.status, 409);
  assert.match(maximum.body.message, /maximum and duration are fixed/);

  // A rain holiday: the same paper on another day.
  const moved = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, sitsOn: '2026-09-15' }],
  });
  assert.equal(moved.status, 200, moved.text);
  assert.equal(row(moved.body, 'Mathematics').sitsOn, '2026-09-15');

  const dropped = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, drop: true }],
  });
  assert.equal(dropped.status, 409, 'a published paper is withdrawn, not dropped');

  const submitted = await post(`exams/papers/${maths.paperId}/marks/submit`, 'principal');
  assert.equal(submitted.status, 200, submitted.text);

  const late = await put(`exams/${id.exam9}/date-sheet`, 'principal', {
    rows: [{ paperId: maths.paperId, sitsOn: '2026-09-17' }],
  });
  assert.equal(late.status, 409);
  assert.match(late.body.message, /marks have been handed in/);
  assert.equal(row((await sheetOf(id.exam9)), 'Mathematics').scheduleEditable, false);
});

test('the plan shows how far each class has got', async () => {
  const { body } = await get(`exam-plans?academicYear=${YEAR}`, 'principal');
  const [plan] = body;
  const nine = plan.classes.find((c) => c.className === 'Grade 9');
  const ten = plan.classes.find((c) => c.className === 'Grade 10');
  assert.deepEqual(
    [nine.papers, nine.dated, nine.published, nine.marksSubmitted],
    [2, 2, 2, 1],
  );
  assert.deepEqual([ten.papers, ten.dated, ten.published], [1, 0, 0]);
});

// --------------------------------------------------------- the old rule

test('a Studio paper is still not signed off without questions that add up', async () => {
  // The guard 0302 rewrote: the exemption is for marks-only papers alone.
  const { rows } = await owner.query(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, set_label, total_marks, duration_minutes, status)
     VALUES ($1, $2, $3, 'B', 80, 180, 'in_review') RETURNING id`,
    [id.tenant, id.exam10, id.maths],
  );
  await assert.rejects(
    owner.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'x', signed_off_at = now(),
              sealed_until = current_date WHERE id = $1`,
      [rows[0].id],
    ),
    /questions come to 0 marks/,
  );
});

test('every planner write leaves a trail', async () => {
  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS n FROM audit_event
      WHERE tenant_id = $1 AND action IN
        ('exam_plan.created', 'exam.created', 'exam_paper.date_sheet_changed',
         'exam_paper.dropped', 'exam_paper.signed_off')
      GROUP BY action`,
    [id.tenant],
  );
  const counts = Object.fromEntries(rows.map((r) => [r.action, r.n]));
  assert.equal(counts['exam_plan.created'], 1);
  assert.equal(counts['exam.created'], 2, 'one per class');
  assert.equal(counts['exam_paper.signed_off'], 2, 'one per paper published');
  assert.equal(counts['exam_paper.dropped'], 1);
  assert.ok(counts['exam_paper.date_sheet_changed'] >= 3);
});

test('another school’s plans and date sheets are not there', async () => {
  const { body } = await get('exam-plans', 'principal');
  assert.ok(!body.some((p) => p.id === id.rivalPlan));

  const sheet = await get(`exams/${id.rivalExam}/date-sheet`, 'principal');
  assert.equal(sheet.status, 403);
  const publish = await post(`exams/${id.rivalExam}/date-sheet/publish`, 'principal');
  assert.equal(publish.status, 403);

  const { rows } = await owner.query('SELECT status FROM exam_paper WHERE exam_id = $1', [id.rivalExam]);
  assert.deepEqual(rows.map((r) => r.status), ['draft'], 'and it is untouched');
});

// -------------------------------------------------------------- fixtures

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('plan-school', 'Plan School') RETURNING id")).id;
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
      [id.tenant, `${key} person`, `${key}@plans.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[key] = user.id;
  }

  const klass = async (name, ordinal, year = YEAR) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.branch, year, name, ordinal],
      )
    ).id;
  id.grade9 = await klass('Grade 9', 9);
  id.grade10 = await klass('Grade 10', 10);
  id.grade11 = await klass('Grade 11', 11);
  id.oldClass = await klass('Grade 9', 9, '2025-26');

  const subject = async (code, name) =>
    (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, YEAR, code, name, code === 'MATH' ? 0 : 1],
      )
    ).id;
  id.maths = await subject('MATH', 'Mathematics');
  id.sci = await subject('SCI', 'Science');
  for (const cls of [id.grade9, id.grade10]) {
    for (const sub of [id.maths, id.sci]) {
      await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
        id.tenant,
        cls,
        sub,
      ]);
    }
  }

  const section = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
      id.tenant,
      id.grade9,
      'A',
    ])
  ).id;
  const pupil = async (no, name) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.branch, no, name, section],
      )
    ).id;
  id.asha = await pupil('ADM-1', 'Asha Menon');
  id.ben = await pupil('ADM-2', 'Ben Thomas');

  const term = async (year, name) =>
    (
      await q(
        `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, 1) RETURNING id`,
        [id.tenant, id.branch, year, name],
      )
    ).id;
  id.term1 = await term(YEAR, 'Term 1');
  id.oldTerm = await term('2025-26', 'Term 1');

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
  await grant('principal', await role('principal', 'A'), null, null);
  await grant('hod', await role('hod', 'A'), id.branch, { subject_ids: [id.maths] });
  await grant('teacher', await role('class_teacher', 'W'), id.branch, { own_sections: true });
}

/** A second school with a plan and a draft marks-only paper of its own. */
async function buildRival() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('plan-rival', 'Rival') RETURNING id")).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  id.rivalClass = (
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
  id.rivalPlan = (
    await q(
      `INSERT INTO exam_plan (tenant_id, branch_id, academic_year, name, kind, starts_on, ends_on, created_by_label)
       VALUES ($1, $2, $3, 'Their half-yearly', 'half_yearly', '2026-09-14', '2026-09-26', 'them') RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  id.rivalExam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on, plan_id, kind)
       VALUES ($1, $2, $3, 'Their half-yearly', '2026-09-14', '2026-09-26', $4, 'half_yearly') RETURNING id`,
      [tenant, id.rivalClass, YEAR, id.rivalPlan],
    )
  ).id;
  await owner.query(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes, source, sits_on)
     VALUES ($1, $2, $3, 80, 180, 'marks_only', '2026-09-14')`,
    [tenant, id.rivalExam, subject],
  );
}
