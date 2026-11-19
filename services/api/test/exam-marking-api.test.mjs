import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Optional subjects on a date sheet (S4-API-120) and the teacher's list of
 * marking (S4-MOB-40), over HTTP.
 *
 * Grade 8 takes Mathematics, Science and Physical Education; PE is optional
 * in exams, as most schools hold no PE exam (owner, 2026-11-17). Ms Rao
 * teaches Maths to 8-A by the timetable; Mr Das teaches Science to 8-A and
 * 8-B. A rival school has a teacher on its own timetable.
 *
 *   principal   exams A, whole school - plans and publishes
 *   rao, das    exams W, own sections - enter marks
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_marking_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['principal', 'rao', 'das', 'office'];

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

  for (const who of PEOPLE) token[who] = await signIn(`${who}@marking.example`);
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
    body: JSON.stringify({ tenantSlug: 'marking-school', email, password: PASSWORD }),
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
const patch = (p, w, b) => call('PATCH', p, w, b);
const row = (sheet, subjectName) => sheet.rows.find((r) => r.subjectName === subjectName);

// ------------------------------------------------------ optional subjects

test('Physical Education is optional in exams from the migration; other subjects are not, and a school changes it', async () => {
  const view = await get(`academic?academicYear=${YEAR}`, 'principal');
  assert.equal(view.status, 200, view.text);
  const optional = Object.fromEntries(view.body.subjects.map((s) => [s.name, s.examOptional]));
  assert.deepEqual(optional, { Mathematics: false, Science: false, 'Physical Education': false },
    'a subject made after the migration starts as not optional');

  // The migration marks the subjects already there by name; a new one is the school's to mark.
  const changed = await patch(`academic/subjects/${id.pe}`, 'principal', { examOptional: true });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.body.subjects.find((s) => s.id === id.pe).examOptional, true);
  const trail = await owner.query(
    "SELECT before->>'examOptional' AS was, after->>'examOptional' AS now FROM audit_event WHERE action = 'academic.subject_amended' AND entity_id = $1",
    [id.pe],
  );
  assert.deepEqual(trail.rows, [{ was: 'false', now: 'true' }], 'the change is audited');
});

test('the migration marks physical education by name, and nothing else', async () => {
  const { rows } = await owner.query(
    `SELECT n, lower(btrim(n)) ~ '^(physical education|physical training|physical edu\\.?|p\\.? ?e\\.?|p\\.? ?e\\.? ?t\\.?|p\\.? ?t\\.?|games|sports|yoga)$' AS optional
       FROM unnest($1::text[]) AS n`,
    [['Physical Education', 'P.E.', 'PET', 'Games', 'Mathematics', 'Physics', 'English', 'Pet care']],
  );
  assert.deepEqual(
    rows.filter((r) => r.optional).map((r) => r.n),
    ['Physical Education', 'P.E.', 'PET', 'Games'],
  );
});

test('a date sheet publishes without an optional paper that has no day; that paper is not held and owes no marks', async () => {
  const plan = await post('exam-plans', 'principal', {
    name: 'Half-yearly',
    kind: 'half_yearly',
    academicYear: YEAR,
    startsOn: '2026-09-14',
    endsOn: '2026-09-26',
    classIds: [id.grade8],
    totalMarks: 80,
  });
  assert.equal(plan.status, 201, plan.text);
  id.exam = plan.body.classes[0].examId;
  assert.equal(plan.body.classes[0].papers, 2, 'an undated optional paper is not one the plan waits on');

  const sheet = (await get(`exams/${id.exam}/date-sheet`, 'principal')).body;
  assert.deepEqual(
    sheet.rows.map((r) => [r.subjectName, r.optional]),
    [
      ['Mathematics', false],
      ['Science', false],
      ['Physical Education', true],
    ],
  );
  const dated = await put(`exams/${id.exam}/date-sheet`, 'principal', {
    rows: [
      { paperId: row(sheet, 'Mathematics').paperId, sitsOn: '2026-09-14', startsAt: '09:30' },
      { paperId: row(sheet, 'Science').paperId, sitsOn: '2026-09-16', startsAt: '09:30' },
    ],
  });
  assert.equal(dated.status, 200, dated.text);

  const published = await post(`exams/${id.exam}/date-sheet/publish`, 'principal');
  assert.equal(published.status, 200, published.text);
  assert.deepEqual(
    published.body.rows.map((r) => [r.subjectName, r.status]),
    [
      ['Mathematics', 'signed_off'],
      ['Science', 'signed_off'],
      ['Physical Education', 'draft'],
    ],
    'PE is left a draft: not held',
  );

  // Publishing again with only PE left says why, rather than "nothing to publish".
  const again = await post(`exams/${id.exam}/date-sheet/publish`, 'principal');
  assert.equal(again.status, 409);
  assert.match(again.body.message, /Only Physical Education is left, optional and without a day, so not held/);

  // A mandatory subject without a day still stops the date sheet.
  const second = await post('exam-plans', 'principal', {
    name: 'Annual', kind: 'annual', academicYear: YEAR, startsOn: '2027-03-01', endsOn: '2027-03-12', classIds: [id.grade8],
  });
  const annual = second.body.classes[0].examId;
  const refused = await post(`exams/${annual}/date-sheet/publish`, 'principal');
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /Mathematics, Science have no day yet/);
  assert.doesNotMatch(refused.body.message, /Physical Education/, 'the optional paper is not asked for');
});

test('an optional paper given a day is held after all', async () => {
  const sheet = (await get(`exams/${id.exam}/date-sheet`, 'principal')).body;
  const pe = row(sheet, 'Physical Education');
  await put(`exams/${id.exam}/date-sheet`, 'principal', { rows: [{ paperId: pe.paperId, sitsOn: '2026-09-18', startsAt: '09:30' }] });
  const published = await post(`exams/${id.exam}/date-sheet/publish`, 'principal');
  assert.equal(published.status, 200, published.text);
  assert.equal(row(published.body, 'Physical Education').status, 'signed_off');
});

// ----------------------------------------------------------- my marking

test('a teacher’s marking lists the papers of the subjects and sections they teach, with how far they have got', async () => {
  const sheet = (await get(`exams/${id.exam}/date-sheet`, 'principal')).body;
  const maths = row(sheet, 'Mathematics').paperId;

  const rao = await get('exams/marking', 'rao');
  assert.equal(rao.status, 200, rao.text);
  assert.deepEqual(
    rao.body.map((p) => [p.examName, p.className, p.subjectName, p.sections.map((s) => s.name), p.children, p.entered, p.open]),
    [['Half-yearly', 'Grade 8', 'Mathematics', ['A'], 2, 0, true]],
    'Maths to 8-A only: not Science, not 8-B',
  );
  assert.equal(rao.body[0].paperId, maths);
  assert.equal(rao.body[0].totalMarks, 80);
  assert.equal(rao.body[0].sitsOn, '2026-09-14');
  // The sitting itself, for the teacher's exam timetable (S4-API-122).
  assert.equal(rao.body[0].startsAt, '09:30');
  assert.equal(typeof rao.body[0].durationMinutes, 'number');
  assert.ok(rao.body[0].durationMinutes > 0);

  const das = await get('exams/marking', 'das');
  assert.deepEqual(
    das.body.map((p) => [p.subjectName, p.sections.map((s) => s.name), p.children]),
    [['Science', ['A', 'B'], 3]],
  );

  // Entering moves the count; the same PUT the web uses.
  const entered = await put(`exams/papers/${maths}/marks`, 'rao', { entries: [{ studentId: id.asha, marks: 71 }] });
  assert.equal(entered.status, 200, entered.text);
  assert.equal((await get('exams/marking', 'rao')).body[0].entered, 1);
});

test('marking is for whoever writes exams: a reader is refused, and nobody sees another school’s papers', async () => {
  assert.equal((await get('exams/marking', 'office')).status, 403);
  assert.equal((await get('exams/marking')).status, 401);
  const rao = (await get('exams/marking', 'rao')).body;
  assert.ok(rao.every((p) => p.className !== 'Their Grade 8'));
  assert.equal(rao.length, 1);
});

// ---------------------------------------------------------------- school

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('marking-school', 'Marking School') RETURNING id")).id;
  id.branch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  id.user = {};
  for (const key of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@marking.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[key] = user.id;
  }

  id.grade8 = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 8', 8) RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;
  const subject = async (code, name, ordinal) =>
    (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, YEAR, code, name, ordinal],
      )
    ).id;
  id.maths = await subject('MATH', 'Mathematics', 0);
  id.sci = await subject('SCI', 'Science', 1);
  id.pe = await subject('PE', 'Physical Education', 2);
  for (const sub of [id.maths, id.sci, id.pe]) {
    await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [id.tenant, id.grade8, sub]);
  }

  const section = async (name) =>
    (await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, id.grade8, name])).id;
  id.secA = await section('A');
  id.secB = await section('B');
  const pupil = async (no, name, sec) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.branch, no, name, sec],
      )
    ).id;
  id.asha = await pupil('ADM-1', 'Asha Menon', id.secA);
  id.ben = await pupil('ADM-2', 'Ben Thomas', id.secA);
  id.chitra = await pupil('ADM-3', 'Chitra Iyer', id.secB);

  const role = async (key, level) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', $3)",
      [id.tenant, r.id, level],
    );
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'roles_audit', $3)",
      [id.tenant, r.id, level === 'A' ? 'W' : 'R'],
    );
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', 'R')",
      [id.tenant, r.id],
    );
    return r.id;
  };
  const grant = (who, roleId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      who === 'principal' ? null : id.branch,
      scope,
    ]);
  await grant('principal', await role('principal', 'A'), null);
  const teacher = await role('subject_teacher', 'W');
  await grant('rao', teacher, { own_sections: true });
  await grant('das', teacher, { own_sections: true });
  await grant('office', await role('office', 'R'), null);

  const staff = async (key) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [id.tenant, id.branch, `EMP-${key}`, `${key} person`, id.user[key]],
      )
    ).id;
  const period = (
    await q(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, $3, 1, 'Period 1', '08:40', '09:25') RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;
  const lesson = (sec, day, subjectId, staffId) =>
    owner.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id.tenant, id.branch, sec, period, day, subjectId, staffId],
    );
  const rao = await staff('rao');
  const das = await staff('das');
  await lesson(id.secA, 1, id.maths, rao);
  await lesson(id.secA, 2, id.sci, das);
  await lesson(id.secB, 3, id.sci, das);

  // Another school: its teacher teaches its own Grade 8, signed off.
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('marking-rival', 'Rival') RETURNING id")).id;
  const branch = (await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])).id;
  const cls = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Their Grade 8', 8) RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  const sub = (
    await q(`INSERT INTO subject (tenant_id, branch_id, academic_year, code, name) VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`, [
      tenant,
      branch,
      YEAR,
    ])
  ).id;
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on, kind)
       VALUES ($1, $2, $3, 'Their half-yearly', '2026-09-14', '2026-09-26', 'half_yearly') RETURNING id`,
      [tenant, cls, YEAR],
    )
  ).id;
  await owner.query(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes, source, sits_on)
     VALUES ($1, $2, $3, 80, 180, 'marks_only', '2026-09-14')`,
    [tenant, exam, sub],
  );
}
