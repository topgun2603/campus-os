import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Exams and grading over HTTP: S3-API-02.
 *
 * The story the handoff tells, in order, with the refusals it implies at
 * each step: a teacher sets a paper for the subject they teach, the HOD
 * signs it off, the teacher enters marks for their own section, the HOD
 * signs the marks off, and only then can a parent see them. After sign-off
 * the marks are locked; a fix is a reopen with a reason, which takes the
 * result off the parent's screen until it is signed off again.
 *
 * The cast:
 *   principal   exams A, no narrowing - the whole school
 *   maths       exams W, own_sections, and the timetable has them teaching
 *               Maths to 9-A only. Class teacher of nothing.
 *   science     exams W, teaches Science to 9-A and 9-B
 *   hodmaths    exams A, {"subject_ids": [Maths]}
 *   hodscience  exams A, {"subject_ids": [Science]}
 *   parent      exams R, own_children - Asha's mother (9-A)
 *   parentb     exams R, own_children - Diya's father (9-B)
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_exams_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
// The exam date a paper is sealed until: after today, whenever today is.
const SEAL = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const PEOPLE = ['principal', 'maths', 'science', 'hodmaths', 'hodscience', 'parent', 'parentb'];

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

  for (const who of PEOPLE) token[who] = await signIn(`${who}@exams.example`);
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
    body: JSON.stringify({ tenantSlug: 'exam-school', email, password: PASSWORD }),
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
const del = (p, w) => call('DELETE', p, w);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('exam-school', 'Greenwood Public School') RETURNING id",
  );
  id.tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Anna Nagar') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  id.user = {};
  for (const key of PEOPLE) {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@exams.example`],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    id.user[key] = rows[0].id;
  }

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [id.tenant, id.branch],
  );
  id.class = c.rows[0].id;
  id.section = {};
  for (const letter of ['A', 'B']) {
    const sec = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id',
      [id.tenant, id.class, letter],
    );
    id.section[letter] = sec.rows[0].id;
  }

  const subject = async (code, name) => {
    const { rows } = await owner.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [id.tenant, id.branch, code, name],
    );
    await owner.query(
      'INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)',
      [id.tenant, id.class, rows[0].id],
    );
    return rows[0].id;
  };
  id.maths = await subject('MATH', 'Mathematics');
  id.sci = await subject('SCI', 'Science');

  const pupil = async (no, name, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
      [id.tenant, id.branch, no, name, sectionId],
    );
    return rows[0].id;
  };
  id.asha = await pupil('ADM-1', 'Asha Menon', id.section.A);
  id.ben = await pupil('ADM-2', 'Ben Thomas', id.section.A);
  id.diya = await pupil('ADM-3', 'Diya Nair', id.section.B);
  // In the school, in no section of Grade 9.
  id.outsider = await pupil('ADM-4', 'Omar Khan', null);
  for (const [student, user, rel] of [
    [id.asha, id.user.parent, 'Mother'],
    [id.diya, id.user.parentb, 'Father'],
  ]) {
    await owner.query(
      'INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, $4)',
      [id.tenant, student, user, rel],
    );
  }

  // The timetable says who teaches what to whom.
  const staff = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
       VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
      [id.tenant, id.branch, `EMP-${key}`, `${key} person`, id.user[key]],
    );
    return rows[0].id;
  };
  const mathsStaff = await staff('maths');
  const sciStaff = await staff('science');
  const { rows: periods } = await owner.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25'),
            ($1, $2, '2026-27', 2, 'Period 2', '09:25', '10:10') RETURNING id`,
    [id.tenant, id.branch],
  );
  const lesson = (sectionId, periodId, subjectId, staffId) =>
    owner.query(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      [id.tenant, id.branch, sectionId, periodId, subjectId, staffId],
    );
  await lesson(id.section.A, periods[0].id, id.maths, mathsStaff);
  await lesson(id.section.A, periods[1].id, id.sci, sciStaff);
  await lesson(id.section.B, periods[0].id, id.sci, sciStaff);

  const role = async (key, level) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', $3)",
      [id.tenant, rows[0].id, level],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal', 'A'),
    teacher: await role('class_teacher', 'W'),
    hod: await role('hod', 'A'),
    parent: await role('parent', 'R'),
  };
  const grant = (who, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, id.user[who], roleId, branchId, scope],
    );
  await grant('principal', roles.principal, null, null);
  await grant('maths', roles.teacher, id.branch, { own_sections: true });
  await grant('science', roles.teacher, id.branch, { own_sections: true });
  await grant('hodmaths', roles.hod, id.branch, { subject_ids: [id.maths] });
  await grant('hodscience', roles.hod, id.branch, { subject_ids: [id.sci] });
  await grant('parent', roles.parent, null, { own_children: true });
  await grant('parentb', roles.parent, null, { own_children: true });
}

/** A second school with a sealed paper and a published mark of its own. */
async function buildRival() {
  const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('exam-rival', 'Rival') RETURNING id")).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  const cls = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [tenant, branch],
    )
  ).id;
  const section = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
      tenant,
      cls,
      'A',
    ])
  ).id;
  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
      [tenant, branch],
    )
  ).id;
  id.rivalStudent = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, 'R-1', 'Rival Child', $3, 'enrolled') RETURNING id`,
      [tenant, branch, section],
    )
  ).id;
  id.rivalExam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 2', '2026-09-18', '2026-09-26') RETURNING id`,
      [tenant, cls],
    )
  ).id;
  id.rivalPaper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, 5, 60) RETURNING id`,
      [tenant, id.rivalExam, subject],
    )
  ).id;
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Rival question', 'x', 5, 'teacher_written')`,
    [tenant, id.rivalPaper],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [id.rivalPaper]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R', signed_off_at = now(),
            sealed_until = current_date + 30 WHERE id = $1`,
    [id.rivalPaper],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [tenant, id.rivalPaper]);
  await q(
    `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, entered_by_label)
     VALUES ($1, $2, $3, $4, $5, 4, 'R')`,
    [tenant, id.rivalPaper, id.rivalExam, subject, id.rivalStudent],
  );
  id.rivalTenant = tenant;
}

const auditRows = async (action) =>
  (
    await owner.query(
      `SELECT action, entity_id, reason, summary, before, after, actor_label
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [id.tenant, action],
    )
  ).rows;

// ------------------------------------------------------------------ exams

test('the principal schedules an exam, and it is audited', async () => {
  const { status, body } = await post('exams', 'principal', {
    classId: id.class,
    name: 'Term 2',
    termLabel: 'Term 2',
    startsOn: '2026-09-18',
    endsOn: '2026-09-26',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.academicYear, '2026-27');
  assert.equal(body.branchId, id.branch);
  id.exam = body.id;
  assert.equal((await auditRows('exam.created')).length, 1);
});

test('an exam that ends before it starts is refused, and so is a duplicate name', async () => {
  const backwards = await post('exams', 'principal', {
    classId: id.class,
    name: 'Unit test',
    startsOn: '2026-09-18',
    endsOn: '2026-09-10',
  });
  assert.equal(backwards.status, 422, backwards.text);
  const again = await post('exams', 'principal', {
    classId: id.class,
    name: 'Term 2',
    startsOn: '2026-09-18',
    endsOn: '2026-09-26',
  });
  assert.equal(again.status, 409);
});

test('another school’s exam is not listed and not readable', async () => {
  const { body } = await get('exams', 'principal');
  assert.deepEqual(
    body.map((e) => e.id),
    [id.exam],
  );
  assert.equal((await get(`exams/${id.rivalExam}`, 'principal')).status, 403);
  assert.equal((await get(`exams/papers/${id.rivalPaper}`, 'principal')).status, 403);
  assert.equal((await get(`exams/papers/${id.rivalPaper}/marks`, 'principal')).status, 403);
  assert.equal(
    (await put(`exams/papers/${id.rivalPaper}/marks`, 'principal', {
      entries: [{ studentId: id.rivalStudent, marks: 1 }],
    })).status,
    403,
  );
  assert.equal((await get(`exams/results?studentId=${id.rivalStudent}`, 'principal')).status, 403);
});

// ----------------------------------------------------------------- papers

test('a teacher sets a paper only in a subject the timetable says they teach the class', async () => {
  const science = await post(`exams/${id.exam}/papers`, 'maths', {
    subjectId: id.sci,
    totalMarks: 10,
    durationMinutes: 60,
  });
  assert.equal(science.status, 403);

  const maths = await post(`exams/${id.exam}/papers`, 'maths', {
    subjectId: id.maths,
    totalMarks: 10,
    durationMinutes: 60,
    easyPct: 30,
    mediumPct: 50,
    hardPct: 20,
  });
  assert.equal(maths.status, 201, maths.text);
  assert.equal(maths.body.status, 'draft');
  assert.equal(maths.body.version, 1);
  id.paper = maths.body.id;
});

test('a blueprint whose difficulty mix does not add up is refused', async () => {
  const { status } = await post(`exams/${id.exam}/papers`, 'maths', {
    subjectId: id.maths,
    setLabel: 'B',
    totalMarks: 10,
    durationMinutes: 60,
    easyPct: 50,
    mediumPct: 50,
    hardPct: 20,
  });
  assert.equal(status, 422);
});

test('a second paper for the same set while one is in draft is refused', async () => {
  const { status } = await post(`exams/${id.exam}/papers`, 'maths', {
    subjectId: id.maths,
    totalMarks: 10,
    durationMinutes: 60,
  });
  assert.equal(status, 409);
});

test('the bank: a teacher writes a draft question, a parent cannot read the bank', async () => {
  const created = await post('exams/bank', 'maths', {
    subjectId: id.maths,
    chapter: 'Quadratics',
    questionType: 'short',
    difficulty: 'medium',
    marks: 4,
    prompt: 'Find the discriminant of x^2 - 5x + 6.',
    answerKey: '1',
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.reviewState, 'draft');
  assert.equal(created.body.origin, 'school_authored');
  id.bankItem = created.body.id;

  // A model's draft is not something a caller can claim to be.
  const claimed = await post('exams/bank', 'maths', {
    subjectId: id.maths,
    chapter: 'Quadratics',
    questionType: 'short',
    difficulty: 'easy',
    marks: 1,
    prompt: 'p',
    answerKey: 'a',
    origin: 'ai_drafted',
  });
  assert.equal(claimed.status, 400);

  const list = await get(`exams/bank?subjectId=${id.maths}`, 'maths');
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.map((i) => i.id),
    [id.bankItem],
  );
  assert.equal((await get(`exams/bank?subjectId=${id.maths}`, 'parent')).status, 403);
  // Science is not the maths teacher's subject, and its bank is not theirs.
  assert.equal((await get(`exams/bank?subjectId=${id.sci}`, 'maths')).status, 403);
});

test('questions go on a draft paper from the bank or typed, never as model output', async () => {
  const typed = await post(`exams/papers/${id.paper}/items`, 'maths', {
    prompt: 'Solve x^2 = 9.',
    answerKey: '3, -3',
    marks: 6,
  });
  assert.equal(typed.status, 201, typed.text);
  const bank = await post(`exams/papers/${id.paper}/items`, 'maths', { bankItemId: id.bankItem });
  assert.equal(bank.status, 201, bank.text);
  assert.deepEqual(
    bank.body.items.map((i) => [i.ordinal, i.origin, i.marks]),
    [
      [1, 'teacher_written', 6],
      [2, 'bank', 4],
    ],
  );
  assert.equal(bank.body.itemMarks, 10);

  const smuggled = await post(`exams/papers/${id.paper}/items`, 'maths', {
    prompt: 'p',
    answerKey: 'a',
    marks: 1,
    origin: 'ai_drafted',
  });
  assert.equal(smuggled.status, 400);
});

test('a paper’s questions are read by who sets or signs it, not by other staff or parents', async () => {
  assert.equal((await get(`exams/papers/${id.paper}`, 'maths')).status, 200);
  assert.equal((await get(`exams/papers/${id.paper}`, 'hodmaths')).status, 200);
  assert.equal((await get(`exams/papers/${id.paper}`, 'science')).status, 403);
  assert.equal((await get(`exams/papers/${id.paper}`, 'hodscience')).status, 403);
  assert.equal((await get(`exams/papers/${id.paper}`, 'parent')).status, 403);
});

test('marks cannot be entered against a paper that was never signed off', async () => {
  const { status, body } = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 5 }],
  });
  assert.equal(status, 409, JSON.stringify(body));
});

test('the HOD sign-off gate on the paper', async () => {
  assert.equal((await post(`exams/papers/${id.paper}/submit`, 'maths')).status, 200);

  // Not their department, and a teacher holds W, not A.
  assert.equal(
    (await post(`exams/papers/${id.paper}/sign-off`, 'hodscience', { sealedUntil: SEAL })).status,
    403,
  );
  assert.equal(
    (await post(`exams/papers/${id.paper}/sign-off`, 'maths', { sealedUntil: SEAL })).status,
    403,
  );

  // The bank question is still a draft: the seal refuses it, in its own words.
  const early = await post(`exams/papers/${id.paper}/sign-off`, 'hodmaths', { sealedUntil: SEAL });
  assert.equal(early.status, 422);
  assert.match(early.body.message, /not approved/);

  assert.equal((await post(`exams/bank/${id.bankItem}/approve`, 'hodscience')).status, 403);
  const approved = await post(`exams/bank/${id.bankItem}/approve`, 'hodmaths');
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.approvedBy, 'hodmaths person');

  const sealed = await post(`exams/papers/${id.paper}/sign-off`, 'hodmaths', { sealedUntil: SEAL });
  assert.equal(sealed.status, 200, sealed.text);
  assert.equal(sealed.body.status, 'signed_off');
  assert.equal(sealed.body.signedOffBy, 'hodmaths person');

  const [event] = await auditRows('exam_paper.signed_off');
  assert.equal(event.actor_label, 'hodmaths person');
  assert.deepEqual(event.before, { status: 'in_review' });
});

test('a signed-off paper is sealed', async () => {
  const add = await post(`exams/papers/${id.paper}/items`, 'maths', {
    prompt: 'One more',
    answerKey: 'x',
    marks: 1,
  });
  assert.equal(add.status, 409);
  const { body } = await get(`exams/papers/${id.paper}`, 'maths');
  assert.equal((await del(`exams/papers/${id.paper}/items/${body.items[0].id}`, 'maths')).status, 409);
});

// ------------------------------------------------------------------ marks

test('a teacher enters marks for their own section, and the batch is all or nothing', async () => {
  // Diya is in 9-B, which the maths teacher does not teach: the whole batch,
  // Asha included, is refused and nothing is written.
  const mixed = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [
      { studentId: id.asha, marks: 7 },
      { studentId: id.diya, marks: 6 },
    ],
  });
  assert.equal(mixed.status, 403);
  assert.equal(mixed.body.message, 'Not permitted for this student.');
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM exam_mark WHERE tenant_id = $1', [
    id.tenant,
  ]);
  assert.equal(rows[0].n, 0);
  assert.equal((await auditRows('exam_mark.refused')).length, 1);

  // Another school's child, and a child named by nobody, read the same.
  for (const studentId of [id.rivalStudent, randomUUID()]) {
    const r = await put(`exams/papers/${id.paper}/marks`, 'maths', { entries: [{ studentId, marks: 1 }] });
    assert.equal(r.status, 403);
  }

  // Science teaches 9-A too - but not Maths.
  assert.equal(
    (await put(`exams/papers/${id.paper}/marks`, 'science', { entries: [{ studentId: id.asha, marks: 1 }] }))
      .status,
    403,
  );

  const ok = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [
      { studentId: id.asha, marks: 7.5 },
      { studentId: id.ben, absent: true },
    ],
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.status, 'entering');
  const asha = ok.body.rows.find((r) => r.studentId === id.asha);
  assert.equal(asha.marks, 7.5);
  assert.equal(asha.writable, true);
  // The maths teacher's sheet is their section's: Diya is not on it.
  assert.equal(
    ok.body.rows.some((r) => r.studentId === id.diya),
    false,
  );
  assert.equal((await auditRows('exam_mark.entered')).length, 2);
});

test('out-of-range marks, a mark with absent, and a child outside the class are refused', async () => {
  const over = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 11 }],
  });
  assert.equal(over.status, 422);
  assert.match(over.body.message, /out of range/);
  const negative = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: -1 }],
  });
  assert.equal(negative.status, 422);
  const both = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 3, absent: true }],
  });
  assert.equal(both.status, 422);
  // The principal reaches Omar; he is still not sitting Grade 9's paper.
  const outsider = await put(`exams/papers/${id.paper}/marks`, 'principal', {
    entries: [{ studentId: id.outsider, marks: 3 }],
  });
  assert.equal(outsider.status, 422);
});

test('a replayed batch changes nothing and says so', async () => {
  const again = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 7.5 }],
  });
  assert.equal(again.status, 200);
  assert.equal((await auditRows('exam_mark.corrected')).length, 0);
  const batches = await auditRows('exam_mark_sheet.marks_entered');
  assert.deepEqual(batches.at(-1).after, { created: 0, changed: 0, unchanged: 1 });
});

test('marks cannot be published without sign-off, and nothing unpublished reaches a parent', async () => {
  const early = await post(`exams/papers/${id.paper}/marks/publish`, 'hodmaths');
  assert.equal(early.status, 409);
  assert.match(early.body.message, /only after an HOD signs them off/);

  const results = await get(`exams/results?studentId=${id.asha}`, 'parent');
  assert.equal(results.status, 200);
  assert.deepEqual(results.body, []);
  // And the mark sheet itself is staff's, not a parent's.
  assert.equal((await get(`exams/papers/${id.paper}/marks`, 'parent')).status, 403);
});

test('submitted marks are locked to the teacher; the HOD signs off, then publishes', async () => {
  assert.equal((await post(`exams/papers/${id.paper}/marks/submit`, 'maths')).status, 200);
  const sheetRow = await owner.query(
    'SELECT submitted_by_user_id, submitted_by_label FROM exam_mark_sheet WHERE paper_id = $1',
    [id.paper],
  );
  assert.equal(sheetRow.rows[0].submitted_by_user_id, id.user.maths, 'submitter recorded by id (S4-API-09)');
  assert.equal(sheetRow.rows[0].submitted_by_label, 'maths person');
  const edit = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 9 }],
  });
  assert.equal(edit.status, 409);

  assert.equal((await post(`exams/papers/${id.paper}/marks/sign-off`, 'hodscience')).status, 403);
  assert.equal((await post(`exams/papers/${id.paper}/marks/sign-off`, 'maths')).status, 403);
  const signed = await post(`exams/papers/${id.paper}/marks/sign-off`, 'hodmaths', { note: 'Checked.' });
  assert.equal(signed.status, 200, signed.text);
  assert.equal(signed.body.status, 'signed_off');
  assert.equal(signed.body.signedOffBy, 'hodmaths person');

  const locked = await put(`exams/papers/${id.paper}/marks`, 'hodmaths', {
    entries: [{ studentId: id.asha, marks: 9 }],
  });
  assert.equal(locked.status, 409);
  assert.match(locked.body.message, /locked/);

  // Still not on the parent's screen: signed off is not published.
  assert.deepEqual((await get(`exams/results?studentId=${id.asha}`, 'parent')).body, []);

  const published = await post(`exams/papers/${id.paper}/marks/publish`, 'hodmaths');
  assert.equal(published.status, 200, published.text);
  assert.equal(published.body.status, 'published');

  const exam = await get(`exams/${id.exam}`, 'principal');
  assert.equal(exam.body.marksPostedBy, 'hodmaths person');
  assert.equal(exam.body.papers[0].marksStatus, 'published');
});

test('a parent sees their own child’s published result, and only their own', async () => {
  const { status, body } = await get(`exams/results?studentId=${id.asha}`, 'parent');
  assert.equal(status, 200);
  assert.equal(body.length, 1);
  assert.equal(body[0].marks, 7.5);
  assert.equal(body[0].totalMarks, 10);
  assert.equal(body[0].percentage, 75);
  assert.equal(body[0].signedOffBy, 'hodmaths person');

  assert.equal((await get(`exams/results?studentId=${id.asha}`, 'parentb')).status, 403);
  assert.equal((await get(`exams/results?studentId=${id.diya}`, 'parent')).status, 403);
});

test('the database refuses what the API refuses: a locked mark and a skipped sign-off', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    await assert.rejects(
      appClient.query('UPDATE exam_mark SET marks_awarded = 10 WHERE student_id = $1', [id.asha]),
      /locked/,
    );
    await appClient.query('ROLLBACK');

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    // And another school's marks are not there to be read at all.
    const { rows } = await appClient.query('SELECT count(*)::int AS n FROM exam_mark WHERE student_id = $1', [
      id.rivalStudent,
    ]);
    assert.equal(rows[0].n, 0);
    const sheets = await appClient.query('SELECT count(*)::int AS n FROM exam_mark_sheet WHERE paper_id = $1', [
      id.rivalPaper,
    ]);
    assert.equal(sheets.rows[0].n, 0);
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }

  // A sheet cannot go straight from entering to published, whoever asks.
  const sheet = await owner.query(
    `INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2) RETURNING id`,
    [id.rivalTenant, (await owner.query(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, set_label, total_marks, duration_minutes)
       SELECT tenant_id, exam_id, subject_id, 'B', 5, 60 FROM exam_paper WHERE id = $1 RETURNING id`,
      [id.rivalPaper],
    )).rows[0].id],
  );
  await assert.rejects(
    owner.query(
      `UPDATE exam_mark_sheet SET status = 'published', published_at = now(), published_by_label = 'x',
              submitted_at = now(), submitted_by_label = 'x', signed_off_at = now(), signed_off_by_label = 'x'
        WHERE id = $1`,
      [sheet.rows[0].id],
    ),
    /cannot go from entering to published/,
  );
});

test('a marks fix reopens the gate: who, why, and off the parent’s screen until re-signed', async () => {
  // A reason is required, and only the department reopens.
  assert.equal((await post(`exams/papers/${id.paper}/marks/reopen`, 'hodmaths', {})).status, 400);
  assert.equal(
    (await post(`exams/papers/${id.paper}/marks/reopen`, 'maths', { reason: 'Totalling error' })).status,
    403,
  );

  const reopened = await post(`exams/papers/${id.paper}/marks/reopen`, 'hodmaths', {
    reason: 'Re-evaluation on appeal: Q2 was marked out of 3',
  });
  assert.equal(reopened.status, 200, reopened.text);
  assert.equal(reopened.body.status, 'entering');
  assert.equal(reopened.body.reopenCount, 1);
  assert.equal(reopened.body.reopenedBy, 'hodmaths person');
  assert.match(reopened.body.reopenReason, /appeal/);

  const [event] = await auditRows('exam_mark_sheet.reopened');
  assert.match(event.reason, /appeal/);
  assert.deepEqual(event.before, { status: 'published' });

  // Withdrawn from the parent until it is signed off again.
  assert.deepEqual((await get(`exams/results?studentId=${id.asha}`, 'parent')).body, []);

  const fixed = await put(`exams/papers/${id.paper}/marks`, 'maths', {
    entries: [{ studentId: id.asha, marks: 8.5, remark: 'Re-evaluated on appeal' }],
  });
  assert.equal(fixed.status, 200, fixed.text);
  const [corrected] = await auditRows('exam_mark.corrected');
  assert.equal(corrected.entity_id, id.asha);
  assert.equal(corrected.before.marks, 7.5);
  assert.equal(corrected.after.marks, 8.5);
  assert.match(corrected.summary, /after reopen #1/);

  // Republishing without signing off again is the same refusal as before.
  assert.equal((await post(`exams/papers/${id.paper}/marks/publish`, 'hodmaths')).status, 409);
  assert.equal((await post(`exams/papers/${id.paper}/marks/submit`, 'maths')).status, 200);
  assert.equal((await post(`exams/papers/${id.paper}/marks/sign-off`, 'principal')).status, 200);
  assert.equal((await post(`exams/papers/${id.paper}/marks/publish`, 'principal')).status, 200);

  const [result] = (await get(`exams/results?studentId=${id.asha}`, 'parent')).body;
  assert.equal(result.marks, 8.5);
  assert.equal(result.signedOffBy, 'principal person');
});

test('the HOD returns submitted marks with a reason', async () => {
  // A second paper for Science, signed off, to run the return path on.
  const paper = await post(`exams/${id.exam}/papers`, 'science', {
    subjectId: id.sci,
    totalMarks: 5,
    durationMinutes: 30,
  });
  assert.equal(paper.status, 201, paper.text);
  const pid = paper.body.id;
  await post(`exams/papers/${pid}/items`, 'science', { prompt: 'Name a noble gas.', answerKey: 'Ne', marks: 5 });
  await post(`exams/papers/${pid}/submit`, 'science');
  // Returned once, with a reason, then signed off.
  const back = await post(`exams/papers/${pid}/return`, 'hodscience', { reason: 'Add the unit to Q1.' });
  assert.equal(back.status, 200);
  assert.equal(back.body.status, 'draft');
  await post(`exams/papers/${pid}/submit`, 'science');
  assert.equal((await post(`exams/papers/${pid}/sign-off`, 'hodscience', { sealedUntil: SEAL })).status, 200);

  // Science teaches both sections, so the sheet is the class.
  const marks = await put(`exams/papers/${pid}/marks`, 'science', {
    entries: [
      { studentId: id.asha, marks: 5 },
      { studentId: id.diya, marks: 3 },
    ],
  });
  assert.equal(marks.status, 200, marks.text);
  await post(`exams/papers/${pid}/marks/submit`, 'science');
  const returned = await post(`exams/papers/${pid}/marks/return`, 'hodscience', {
    reason: 'Diya was absent that day.',
  });
  assert.equal(returned.status, 200);
  assert.equal(returned.body.status, 'entering');
  const [event] = await auditRows('exam_mark_sheet.returned');
  assert.equal(event.reason, 'Diya was absent that day.');
});

test('every mutation in this file wrote an audit event in its own transaction', async () => {
  const { rows } = await owner.query(
    `SELECT DISTINCT action FROM audit_event
      WHERE tenant_id = $1 AND (action LIKE 'exam%' OR action LIKE 'question_bank%')
      ORDER BY action`,
    [id.tenant],
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    [
      'exam.created',
      'exam_mark.corrected',
      'exam_mark.entered',
      'exam_mark.refused',
      'exam_mark_sheet.marks_entered',
      'exam_mark_sheet.published',
      'exam_mark_sheet.reopened',
      'exam_mark_sheet.returned',
      'exam_mark_sheet.signed_off',
      'exam_mark_sheet.submitted',
      'exam_paper.created',
      'exam_paper.returned',
      'exam_paper.signed_off',
      'exam_paper.submitted',
      'exam_paper_item.added',
      'question_bank_item.approved',
      'question_bank_item.created',
    ],
  );
});
