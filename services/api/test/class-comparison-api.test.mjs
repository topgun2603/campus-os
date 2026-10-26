import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A child against their class, over HTTP (S3-API-33).
 *
 * The point of these is what is NOT served. A parent may read one number
 * about their child's class and no classmate's row; the number is withheld
 * when it would come close to being one child's; the children the caller can
 * already read do not count towards hiding anybody; and a day or a paper only
 * a handful of children sat is never in a figure at all.
 *
 * The class, Grade 8, has nine children over two sections:
 *
 *   8-A  asha, ria (twins - the parent's two), a1, a2, a3   class teacher: teacherA
 *   8-B  b1, b2, b3, b4
 *
 * and Grade 9 has four, one of them parent2's. Every expected number below is
 * worked out by hand in the comment beside it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_compare_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const MONTH = '2026-09';

let owner;
let app;
let base;
const token = {};
const id = { user: {}, kid: {}, rival: {} };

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

  for (const who of ['principal', 'teacherA', 'parent', 'parent2', 'pupil', 'office']) {
    token[who] = await signIn('compare-school', `${who.toLowerCase()}@compare.example`);
  }
  token.rivalParent = await signIn('compare-rival', 'rivalparent@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const get = async (path, who, query = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const attendance = (who, kid, month = MONTH) =>
  get('attendance/class-comparison', who, { studentId: id.kid[kid] ?? kid, ...(month ? { month } : {}) });
const exams = (who, kid) => get('exams/class-comparison', who, { studentId: id.kid[kid] ?? kid });

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[key] = userId;
  }
  return out;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('compare-school', 'Compare') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;
  Object.assign(
    id.user,
    await people(id.tenant, 'compare.example', ['principal', 'teacherA', 'parent', 'parent2', 'pupil', 'office']),
  );

  const klass = async (name, ordinal) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.branch, YEAR, name, ordinal],
      )
    ).id;
  id.grade8 = await klass('Grade 8', 8);
  id.grade9 = await klass('Grade 9', 9);
  const section = async (classId, name, teacher = null) =>
    (
      await q(
        'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
        [id.tenant, classId, name, teacher],
      )
    ).id;
  id.s8A = await section(id.grade8, 'A', id.user.teacherA);
  id.s8B = await section(id.grade8, 'B');
  id.s9A = await section(id.grade9, 'A');

  let no = 0;
  const kid = async (key, sectionId, userId = null) => {
    no += 1;
    id.kid[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, `ADM-${no}`, key, sectionId, userId],
      )
    ).id;
  };
  // Asha is the pupil whose login this is.
  await kid('asha', id.s8A, id.user.pupil);
  for (const k of ['ria', 'a1', 'a2', 'a3']) await kid(k, id.s8A);
  for (const k of ['b1', 'b2', 'b3', 'b4']) await kid(k, id.s8B);
  for (const k of ['g1', 'g2', 'g3', 'g4']) await kid(k, id.s9A);
  // On the roll and in no section yet.
  await kid('loner', null);

  const guardian = (kidKey, userId) =>
    q(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
      [id.tenant, id.kid[kidKey], userId],
    );
  await guardian('asha', id.user.parent);
  await guardian('ria', id.user.parent);
  await guardian('loner', id.user.parent);
  await guardian('g1', id.user.parent2);

  const role = async (key, cells) => {
    const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      id.tenant,
      key,
    ]);
    for (const [module, level] of Object.entries(cells)) {
      await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        id.tenant,
        roleId,
        module,
        level,
      ]);
    }
    return roleId;
  };
  const roles = {
    principal: await role('principal', { attendance: 'W', exams_grading: 'A' }),
    teacher: await role('class_teacher', { attendance: 'W', exams_grading: 'W' }),
    parent: await role('parent', { attendance: 'R', exams_grading: 'R' }),
    // The school has granted its pupils these two cells. The preset does not
    // (yet): see the item report.
    pupil: await role('pupil', { attendance: 'R', exams_grading: 'R' }),
    // Reaches the school and holds neither module.
    office: await role('office', { student_records: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null, null);
  await grant('teacherA', roles.teacher, id.branch, { own_sections: true });
  await grant('parent', roles.parent, null, { own_children: true });
  await grant('parent2', roles.parent, null, { own_children: true });
  await grant('pupil', roles.pupil, null, { own_record: true });
  await grant('office', roles.office, null, null);

  await registers();
  await examMarks();
}

/** Marks written as the owner, the way the register would have stored them. */
async function mark(kidKey, date, state, periodId = null) {
  await q(
    `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, period_id, state,
                                  source, marked_by_user_id, client_ts, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, 'teacher', $7, $8, $9)`,
    [
      id.tenant,
      id.branch,
      id.kid[kidKey],
      date,
      periodId,
      state,
      id.user.teacherA,
      `${date}T09:00:00Z`,
      `${kidKey}-${date}-${periodId ?? 'day'}`,
    ],
  );
}

async function registers() {
  const grade8 = ['asha', 'ria', 'a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'b4'];
  // Monday 7th: all nine marked, Asha absent. 8 of 9 attended.
  for (const k of grade8) await mark(k, '2026-09-07', k === 'asha' ? 'absent' : 'present');
  // Tuesday 8th: all nine, b1 absent, Asha marked by period - in for one, out
  // for the other, which is half a day. 7 + 0.5 = 7.5 of 9.
  for (const k of grade8.filter((x) => x !== 'asha')) await mark(k, '2026-09-08', k === 'b1' ? 'absent' : 'present');
  await mark('asha', '2026-09-08', 'present', '00000000-0000-4000-8000-000000000001');
  await mark('asha', '2026-09-08', 'absent', '00000000-0000-4000-8000-000000000002');
  // Saturday 12th: a remedial class of two. a2 was absent. Never in a figure.
  await mark('a1', '2026-09-12', 'present');
  await mark('a2', '2026-09-12', 'absent');
  // Grade 9, four children, all present.
  for (const k of ['g1', 'g2', 'g3', 'g4']) await mark(k, '2026-09-07', 'present');
}

async function examMarks() {
  const subject = async (code, name, ordinal) =>
    (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, YEAR, code, name, ordinal],
      )
    ).id;
  id.maths = await subject('MATH', 'Mathematics', 1);
  id.science = await subject('SCI', 'Science', 2);
  id.history = await subject('HIS', 'History', 3);
  id.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Term 1', '2026-09-14', '2026-09-18') RETURNING id`,
      [id.tenant, id.grade8, YEAR],
    )
  ).id;

  // Maths out of 50. Non-absent percentages 80 60 100 50 70 90 40 60: 550/8 =
  // 68.75, shown as 69. The parent reads two of the eight (the twins), so six
  // they cannot read: enough.
  await paper(id.maths, 50, { asha: 40, ria: 30, a1: 50, a2: 25, a3: 35, b1: 45, b2: null, b3: 20, b4: 30 }, true);
  // Science: five sat it and one was absent. Three the parent cannot read.
  await paper(id.science, 100, { asha: 70, ria: 65, a1: 90, a2: 55, b1: 80, b2: null }, true);
  // History is still being entered: nobody sees it, nor its average.
  await paper(id.history, 100, { asha: 50, ria: 50, a1: 50, a2: 50, a3: 50, b1: 50, b3: 50, b4: 50 }, false);
}

async function paper(subjectId, total, marks, published) {
  const { id: paperId } = await q(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, $4, 60) RETURNING id`,
    [id.tenant, id.exam, subjectId, total],
  );
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Q', 'A', $3, 'teacher_written')`,
    [id.tenant, paperId, total],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paperId]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'hod', signed_off_at = now(),
            sealed_until = current_date + 30 WHERE id = $1`,
    [paperId],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [id.tenant, paperId]);
  for (const [kidKey, value] of Object.entries(marks)) {
    await q(
      `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, absent, entered_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'teacher')`,
      [id.tenant, paperId, id.exam, subjectId, id.kid[kidKey], value, value === null],
    );
  }
  if (!published) return;
  await q(
    "UPDATE exam_mark_sheet SET status = 'submitted', submitted_by_label = 'teacher', submitted_at = now() WHERE paper_id = $1",
    [paperId],
  );
  await q(
    "UPDATE exam_mark_sheet SET status = 'signed_off', signed_off_by_label = 'hod', signed_off_at = now() WHERE paper_id = $1",
    [paperId],
  );
  await q(
    "UPDATE exam_mark_sheet SET status = 'published', published_by_label = 'hod', published_at = now() WHERE paper_id = $1",
    [paperId],
  );
}

/** Another school, with a parent of its own and a child in a full class. */
async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('compare-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rivalParent']);
  const { id: classId } = await q(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 8', 8) RETURNING id`,
    [id.rival.tenant, id.rival.branch, YEAR],
  );
  const { id: sectionId } = await q(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [id.rival.tenant, classId],
  );
  id.rival.kids = [];
  for (let i = 0; i < 8; i += 1) {
    const { id: kidId } = await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id.rival.tenant, id.rival.branch, `R-${i}`, `rival ${i}`, sectionId],
    );
    id.rival.kids.push(kidId);
    // Every rival child absent on our Monday: if any of these leaked into
    // Grade 8's figure, it would fall.
    await q(
      `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
       VALUES ($1, $2, $3, '2026-09-07', 'absent', 'rfid', '2026-09-07T09:00:00Z', $4)`,
      [id.rival.tenant, id.rival.branch, kidId, `rival-${i}`],
    );
  }
  await q(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Father')",
    [id.rival.tenant, id.rival.kids[0], users.rivalParent],
  );
  const { id: roleId } = await q(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'parent', 'parent') RETURNING id",
    [id.rival.tenant],
  );
  for (const module of ['attendance', 'exams_grading']) {
    await q("INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, 'R')", [
      id.rival.tenant,
      roleId,
      module,
    ]);
  }
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, $4)', [
    id.rival.tenant,
    users.rivalParent,
    roleId,
    { own_children: true },
  ]);
}

// ---------------------------------------------------------------- attendance

test('a parent reads their child’s month and one number for the class', async () => {
  const { status, body, text } = await attendance('parent', 'asha');
  assert.equal(status, 200, text);
  assert.equal(body.month, MONTH);
  assert.equal(body.from, '2026-09-01');
  assert.equal(body.to, '2026-09-30');
  assert.equal(body.minimumOthers, 5);
  // Asha: absent on the 7th, half a day on the 8th.
  assert.deepEqual(body.child, { daysMarked: 2, daysAttended: 0.5, ratePercent: 25 });
  // The class, both sections, the 7th and 8th: 15.5 of 18 = 86.1%, whole.
  // Had the Saturday of two been counted it would be 16.5 of 20 = 83.
  assert.deepEqual(body.wholeClass, {
    classId: id.grade8,
    className: 'Grade 8',
    ratePercent: 86,
    days: 2,
    withheld: null,
  });
});

test('nothing in the answer is a classmate’s row, or the size of the group', async () => {
  const { body } = await attendance('parent', 'asha');
  assert.deepEqual(Object.keys(body).sort(), ['child', 'from', 'minimumOthers', 'month', 'studentId', 'to', 'wholeClass']);
  assert.deepEqual(Object.keys(body.wholeClass).sort(), ['classId', 'className', 'days', 'ratePercent', 'withheld']);
  const text = JSON.stringify(body);
  for (const k of ['ria', 'a1', 'a2', 'b1']) assert.ok(!text.includes(id.kid[k]), `${k} is not named`);
});

test('the pupil reads the same comparison for their own record', async () => {
  const { status, body, text } = await attendance('pupil', 'asha');
  assert.equal(status, 200, text);
  assert.equal(body.child.ratePercent, 25, text);
  assert.equal(body.wholeClass.ratePercent, 86, text);
});

test('and not for their twin, whose record is not theirs', async () => {
  const { status } = await attendance('pupil', 'ria');
  assert.equal(status, 403);
});

test('a class too small to hide one child is withheld, not shown', async () => {
  // Grade 9 has four children; parent2 reads one of them, leaving three.
  const { status, body } = await attendance('parent2', 'g1');
  assert.equal(status, 200);
  assert.equal(body.child.ratePercent, 100);
  assert.equal(body.wholeClass.ratePercent, null);
  assert.equal(body.wholeClass.days, 0);
  assert.equal(body.wholeClass.withheld, 'too_few_children');
});

test('children the caller can already read do not count towards hiding anybody', async () => {
  // teacherA reaches all of 8-A, so the class figure would be 8-B's four:
  // too few, though the class has nine.
  const teacher = await attendance('teacherA', 'asha');
  assert.equal(teacher.status, 200, teacher.text);
  assert.equal(teacher.body.wholeClass.withheld, 'too_few_children');
  assert.equal(teacher.body.wholeClass.ratePercent, null);
  assert.equal(teacher.body.child.ratePercent, 25);
  // And a principal, who reaches everybody, is hidden from by nothing.
  const principal = await attendance('principal', 'asha');
  assert.equal(principal.body.wholeClass.withheld, 'too_few_children');
});

test('a child in no section has their own month and no class to compare with', async () => {
  const { body } = await attendance('parent', 'loner');
  assert.equal(body.wholeClass.withheld, 'no_class');
  assert.equal(body.wholeClass.classId, null);
  assert.deepEqual(body.child, { daysMarked: 0, daysAttended: 0, ratePercent: null });
});

test('a month with no register says so, rather than 0%', async () => {
  const { body } = await attendance('parent', 'asha', '2026-08');
  assert.equal(body.child.ratePercent, null);
  assert.equal(body.wholeClass.withheld, 'nothing_recorded');
  assert.equal(body.to, '2026-08-31');
});

test('the window is a whole month, and nothing else', async () => {
  assert.equal((await attendance('parent', 'asha', '2026-13')).status, 400);
  assert.equal((await attendance('parent', 'asha', '2026-09-07')).status, 400);
  // A month that has not begun is not a window that ends before it starts.
  assert.equal((await attendance('parent', 'asha', '2999-01')).status, 400);
  // Omitted is this month, in the school's timezone, up to today.
  const now = await attendance('parent', 'asha', null);
  assert.equal(now.status, 200, now.text);
  assert.match(now.body.month, /^\d{4}-\d{2}$/);
  assert.ok(now.body.to >= now.body.from);
});

test('another family’s child is refused, in the same words as nobody', async () => {
  const other = await attendance('parent', 'g1');
  const nobody = await attendance('parent', randomUUID());
  assert.equal(other.status, 403);
  assert.equal(nobody.status, 403);
  assert.equal(other.body.message, nobody.body.message);
});

test('a role without attendance is refused', async () => {
  const { status } = await attendance('office', 'asha');
  assert.equal(status, 403);
});

test('another school reaches nothing here, and adds nothing to the figure', async () => {
  // Their parent asking about our child, and ours asking about theirs.
  assert.equal((await attendance('rivalParent', 'asha')).status, 403);
  assert.equal((await attendance('parent', id.rival.kids[0])).status, 403);
  // Their own child's class is theirs alone: eight absent children, the
  // parent reads one, seven left - and none of Grade 8's present ones.
  const own = await attendance('rivalParent', id.rival.kids[0]);
  assert.equal(own.status, 200, own.text);
  assert.equal(own.body.wholeClass.ratePercent, 0);
});

// --------------------------------------------------------------------- exams

test('a parent reads each published subject beside the class average', async () => {
  const { status, body, text } = await exams('parent', 'asha');
  assert.equal(status, 200, text);
  assert.equal(body.minimumOthers, 5);
  // History is still being entered, so it is not here at all.
  assert.deepEqual(
    body.subjects.map((s) => s.subjectName),
    ['Mathematics', 'Science'],
  );
  const [maths, science] = body.subjects;
  assert.equal(maths.examId, id.exam);
  assert.equal(maths.startsOn, '2026-09-14');
  assert.equal(maths.percentage, 80);
  // 550 / 8, the absent child left out, rounded to a whole percent.
  assert.equal(maths.classAveragePercent, 69);
  assert.equal(maths.withheld, null);
  // Five sat Science; the parent reads two of them. Three is too few.
  assert.equal(science.percentage, 70);
  assert.equal(science.classAveragePercent, null);
  assert.equal(science.withheld, 'too_few_children');
});

test('no classmate’s mark, and no count, is in the answer', async () => {
  const { body } = await exams('parent', 'asha');
  assert.deepEqual(Object.keys(body.subjects[0]).sort(), [
    'absent',
    'academicYear',
    'classAveragePercent',
    'examId',
    'examName',
    'percentage',
    'startsOn',
    'subjectId',
    'subjectName',
    'withheld',
  ]);
});

test('the twin’s average is the same number: the group never leaves the asker out', async () => {
  const asha = await exams('parent', 'asha');
  const ria = await exams('parent', 'ria');
  assert.equal(ria.body.subjects[0].percentage, 60);
  assert.equal(ria.body.subjects[0].classAveragePercent, asha.body.subjects[0].classAveragePercent);
});

test('the pupil reads their own, and a teacher who reaches most of the class is shown no average', async () => {
  const pupil = await exams('pupil', 'asha');
  assert.equal(pupil.status, 200, pupil.text);
  assert.equal(pupil.body.subjects[0].classAveragePercent, 69);
  // teacherA reads 8-A's five; 8-B's three who sat Maths are too few.
  const teacher = await exams('teacherA', 'asha');
  assert.equal(teacher.status, 200, teacher.text);
  assert.equal(teacher.body.subjects[0].withheld, 'too_few_children');
});

test('exam comparisons refuse what results refuse', async () => {
  assert.equal((await exams('parent', 'g1')).status, 403);
  assert.equal((await exams('pupil', 'ria')).status, 403);
  assert.equal((await exams('office', 'asha')).status, 403);
  assert.equal((await exams('rivalParent', 'asha')).status, 403);
  assert.equal((await exams('parent', id.rival.kids[0])).status, 403);
  // A child with no published results has nothing to compare.
  const loner = await exams('parent', 'loner');
  assert.equal(loner.status, 200);
  assert.deepEqual(loner.body.subjects, []);
});
