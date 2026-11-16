import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Internal assessment over HTTP (S4-API-108, ADR-0034 point 4).
 *
 * The figures are worked by hand below, because the point of the sheet is
 * that a teacher can check them:
 *
 *   Term 1 runs 1 July to 31 August 2026 (before "today", 15 November).
 *   Asha: register taken 20 days in July, present 19        -> 95%  -> 5 of 5
 *   Ben:  joined on 11 July; 10 days, 8 present, 1 late, 1 absent
 *         - late counts as present                         -> 90%  -> 4 of 5
 *   Science homework for 9-A due in the term: 4. Maths homework and a
 *   Science piece due in September do not count.
 *   Asha handed in 3 (one of them marked)                  -> 3/4 x 5 = 3.75
 *   Ben handed in 1; a second was returned for redoing     -> 1/4 x 5 = 1.25
 *
 *   science    exams W, own_sections; teaches Science to 9-A
 *   scienceb   exams W, own_sections; teaches Science to 9-B
 *   principal  exams A, no narrowing - writes the scheme
 *   parent     exams R, own_children (Asha)
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_internal_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['science', 'scienceb', 'principal', 'parent'];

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

  for (const who of PEOPLE) token[who] = await signIn(`${who}@internal.example`);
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
    body: JSON.stringify({ tenantSlug: 'internal-school', email, password: PASSWORD }),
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

const where = () => ({ sectionId: id.sectionA, subjectId: id.sci, termId: id.term1 });
const query = () => new URLSearchParams(where()).toString();
const read = (who = 'science') => call('GET', `internal-assessment?${query()}`, who);
const save = (entries, who = 'science') => call('PUT', 'internal-assessment', who, { ...where(), entries });
const post = (path, who = 'science', extra = {}) =>
  call('POST', `internal-assessment/${path}`, who, { ...where(), ...extra });

const SCHEME = [
  { label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly' },
  {
    label: 'Attendance',
    kind: 'attendance',
    maxMarks: 5,
    attendanceBands: [
      { minPct: 95, marks: 5 },
      { minPct: 90, marks: 4 },
      { minPct: 75, marks: 2 },
    ],
  },
  { label: 'Homework', kind: 'homework', maxMarks: 5, homeworkRule: 'completion' },
  { label: 'Activities', kind: 'manual', maxMarks: 10 },
];
const saveScheme = (components = SCHEME) =>
  call('PUT', 'assessment-schemes', 'principal', { classId: id.grade9, termId: id.term1, components });

const comp = (sheet, label) => sheet.components.find((c) => c.label === label).id;
const cell = (sheet, studentId, label) =>
  sheet.rows.find((r) => r.studentId === studentId).cells.find((c) => c.componentId === comp(sheet, label));

test('with no scheme for the class and term, the sheet says where to set one', async () => {
  const { status, body } = await read();
  assert.equal(status, 404, JSON.stringify(body));
  assert.match(body.message, /no assessment scheme for Grade 9 in Term 1/);
});

test('the sheet shows each calculated figure with what it came from', async () => {
  assert.equal((await saveScheme()).status, 200);
  const { status, body } = await read();
  assert.equal(status, 200, JSON.stringify(body));
  id.comp = Object.fromEntries(body.components.map((c) => [c.label, c.id]));

  assert.deepEqual(body.components.map((c) => c.label), ['Attendance', 'Homework', 'Activities']);
  assert.deepEqual(body.fromExams, ['Term exam'], 'exam marks are not entered here');
  assert.deepEqual([body.from, body.to], ['2026-07-01', '2026-08-31']);
  assert.deepEqual(body.rows.map((r) => r.studentName), ['Asha Menon', 'Ben Thomas'], '9-A only');
  assert.equal(body.sheetId, null, 'nothing kept yet');
  assert.equal(body.writable, true);

  const asha = cell(body, id.asha, 'Attendance');
  assert.equal(asha.value, null);
  assert.equal(asha.calculated.value, 5);
  assert.deepEqual(
    [asha.calculated.inputs.daysPresent, asha.calculated.inputs.daysMarked, asha.calculated.inputs.pct],
    [19, 20, 95],
  );
  const ben = cell(body, id.ben, 'Attendance');
  assert.equal(ben.calculated.value, 4, 'a late day is a day present, counted from the day he joined');
  assert.deepEqual([ben.calculated.inputs.daysPresent, ben.calculated.inputs.daysMarked], [9, 10]);

  const ashaHw = cell(body, id.asha, 'Homework');
  assert.equal(ashaHw.calculated.value, 3.75);
  assert.deepEqual([ashaHw.calculated.inputs.handedIn, ashaHw.calculated.inputs.set], [3, 4]);
  assert.equal(cell(body, id.ben, 'Homework').calculated.value, 1.25, 'returned work is not handed in');

  assert.equal(cell(body, id.asha, 'Activities').calculated, null, 'a typed component has no calculation');
});

test('reading is for whoever teaches or reaches the section; writing for whoever teaches it the subject', async () => {
  assert.equal((await read('parent')).status, 403);
  assert.equal((await read('scienceb')).status, 403, 'teaching 9-B is not teaching 9-A');
  const refused = await save([{ studentId: id.asha, componentId: id.comp.Activities, action: 'enter', value: 8 }], 'scienceb');
  assert.equal(refused.status, 403);
  const principal = await read('principal');
  assert.equal(principal.status, 200);
});

test('each kind of entry is checked: confirm, override, enter', async () => {
  const cases = [
    [{ componentId: id.comp.Attendance, action: 'override', value: 3 }, /needs a reason/],
    [{ componentId: id.comp.Attendance, action: 'override', value: 6, reason: 'Medical leave' }, /more than its 5/],
    [{ componentId: id.comp.Attendance, action: 'enter', value: 3 }, /is calculated: confirm or override/],
    [{ componentId: id.comp.Activities, action: 'confirm' }, /is typed, not calculated/],
    [{ componentId: id.comp.Activities, action: 'enter', value: 11 }, /more than its 10/],
  ];
  for (const [entry, message] of cases) {
    const { status, body } = await save([{ studentId: id.asha, ...entry }]);
    assert.equal(status, 422, `${JSON.stringify(entry)} -> ${JSON.stringify(body)}`);
    assert.match(body.message, message);
  }
  const stranger = await save([{ studentId: id.diya, componentId: id.comp.Activities, action: 'enter', value: 5 }]);
  assert.equal(stranger.status, 422, 'a child of 9-B is not on 9-A’s sheet');
});

test('a confirmed figure is kept with its inputs; an override keeps the figure it replaced and why', async () => {
  const { status, body } = await save([
    { studentId: id.asha, componentId: id.comp.Attendance, action: 'confirm' },
    { studentId: id.ben, componentId: id.comp.Attendance, action: 'override', value: 5, reason: 'Medical leave, certified' },
    { studentId: id.asha, componentId: id.comp.Activities, action: 'enter', value: 8.5 },
  ]);
  assert.equal(status, 200, JSON.stringify(body));
  assert.ok(body.sheetId);
  const asha = cell(body, id.asha, 'Attendance');
  assert.deepEqual([asha.value, asha.source, asha.inputs.daysMarked], [5, 'calculated', 20]);
  const ben = cell(body, id.ben, 'Attendance');
  assert.deepEqual([ben.value, ben.source, ben.reason], [5, 'override', 'Medical leave, certified']);
  assert.equal(cell(body, id.asha, 'Activities').value, 8.5);

  const { rows } = await owner.query('SELECT calculated_value FROM internal_mark WHERE source = $1', ['override']);
  assert.equal(Number(rows[0].calculated_value), 4, 'the figure it replaced is kept beside it');
});

test('confirm all keeps every calculated figure not yet kept', async () => {
  const { status, body } = await post('confirm-all');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(cell(body, id.asha, 'Homework').value, 3.75);
  assert.equal(cell(body, id.ben, 'Homework').value, 1.25);
  assert.equal(cell(body, id.ben, 'Attendance').source, 'override', 'an override is left alone');

  const again = await post('confirm-all');
  assert.equal(again.status, 409);
});

test('a sheet with a mark still to keep is not published; complete, the teacher publishes it', async () => {
  const early = await post('publish');
  assert.equal(early.status, 422, early.text);
  assert.match(early.body.message, /One mark is still to be kept/);

  await save([{ studentId: id.ben, componentId: id.comp.Activities, action: 'enter', value: 7 }]);
  const published = await post('publish');
  assert.equal(published.status, 200, published.text);
  assert.equal(published.body.status, 'published');
  assert.equal(published.body.publishedBy, 'science person');
  assert.equal(published.body.writable, false);
  const asha = published.body.rows.find((r) => r.studentId === id.asha);
  assert.deepEqual([asha.total, asha.complete], [17.25, true]);
});

test('published marks do not move: not by the teacher, not by the scheme, not by a late register', async () => {
  const locked = await save([{ studentId: id.asha, componentId: id.comp.Activities, action: 'enter', value: 9 }]);
  assert.equal(locked.status, 409);

  const scheme = await saveScheme(SCHEME.map((c) => (c.label === 'Activities' ? { ...c, maxMarks: 15 } : c)));
  assert.equal(scheme.status, 409, scheme.text);
  assert.match(scheme.body.message, /Grade 9-A Science's internal marks are published/);

  // A day added to Asha's register after publishing: 19 of 21 is 90.48%, which is 4.
  await attend(id.asha, '2026-08-03', 'absent');
  const { body } = await read();
  const asha = cell(body, id.asha, 'Attendance');
  assert.equal(asha.value, 5, 'the published mark stands');
  assert.equal(asha.calculated.value, 4);
  assert.equal(asha.changedSince, true, 'and the sheet says the register has moved');

  // The database holds the lock as well as the service.
  await assert.rejects(
    owner.query("UPDATE internal_mark SET value = 1 WHERE source = 'manual'"),
    /published and locked/,
  );
});

test('a recall needs a reason; it lets the confirmed figures go and keeps what a person typed', async () => {
  const noReason = await call('POST', 'internal-assessment/recall', 'science', where());
  assert.equal(noReason.status, 400);

  const recalled = await post('recall', 'science', { reason: 'Register for August corrected' });
  assert.equal(recalled.status, 200, recalled.text);
  const body = recalled.body;
  assert.equal(body.status, 'entering');
  assert.equal(body.reopenCount, 1);
  assert.match(body.reopenReason, /August/);
  const asha = cell(body, id.asha, 'Attendance');
  assert.deepEqual([asha.value, asha.calculated.value], [null, 4], 'to be confirmed again, at the figure now');
  assert.equal(cell(body, id.ben, 'Attendance').source, 'override');
  assert.equal(cell(body, id.asha, 'Activities').value, 8.5);
});

test('changing the scheme keeps the marks of the components it keeps', async () => {
  const changed = await saveScheme([
    ...SCHEME.filter((c) => c.label !== 'Homework'),
    { label: 'Project', kind: 'manual', maxMarks: 5 },
  ]);
  assert.equal(changed.status, 200, changed.text);
  const { body } = await read();
  assert.deepEqual(body.components.map((c) => c.label), ['Attendance', 'Activities', 'Project']);
  assert.equal(cell(body, id.asha, 'Activities').value, 8.5, 'Activities kept its row, and its marks');
  assert.equal(cell(body, id.ben, 'Attendance').source, 'override');
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM internal_mark m JOIN assessment_component c ON c.id = m.component_id WHERE c.label = 'Homework'",
  );
  assert.equal(rows[0].n, 0, 'Homework went, and its unpublished marks with it');

  const removed = await call('DELETE', `assessment-schemes/${body.schemeId}`, 'principal');
  assert.equal(removed.status, 409, 'a scheme with marks under it is changed, not removed');
});

test('every write leaves a trail', async () => {
  const { rows } = await owner.query(
    `SELECT DISTINCT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'internal_%'`,
    [id.tenant],
  );
  const actions = new Set(rows.map((r) => r.action));
  for (const action of ['internal_marks.saved', 'internal_sheet.published', 'internal_sheet.recalled']) {
    assert.ok(actions.has(action), `no audit_event for ${action}`);
  }
});

test('another school’s section is not there to read or write', async () => {
  const q = new URLSearchParams({ sectionId: id.rivalSection, subjectId: id.rivalSubject, termId: id.rivalTerm });
  assert.equal((await call('GET', `internal-assessment?${q}`, 'principal')).status, 403);
  const write = await call('PUT', 'internal-assessment', 'principal', {
    sectionId: id.rivalSection,
    subjectId: id.rivalSubject,
    termId: id.rivalTerm,
    entries: [{ studentId: id.asha, componentId: id.comp.Activities, action: 'enter', value: 1 }],
  });
  assert.equal(write.status, 403);
});

test('a section that does not take the subject has no internal sheet for it (S4-API-112)', async () => {
  await owner.query(
    `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken)
     VALUES ($1, $2, $3, $4, $5, false)`,
    [id.tenant, id.branch, id.sectionB, id.grade9, id.sci],
  );
  const q = new URLSearchParams({ sectionId: id.sectionB, subjectId: id.sci, termId: id.term1 });
  const refused = await call('GET', `internal-assessment?${q}`, 'principal');
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.message, /-B does not take Science/);
  assert.equal((await read()).status, 200, 'section A still takes it');
  await owner.query('DELETE FROM section_subject WHERE section_id = $1', [id.sectionB]);
});

// -------------------------------------------------------------- fixtures

let key = 0;
async function attend(studentId, day, state) {
  key += 1;
  await owner.query(
    `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state, source,
                                  marked_by_user_id, client_ts, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'teacher', $6, now(), $7)`,
    [id.tenant, id.branch, studentId, day, state, id.user.science, `att-${key}`],
  );
}

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('internal-school', 'Internal School') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  id.user = {};
  for (const k of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${k} person`, `${k}@internal.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[k] = user.id;
  }

  id.grade9 = (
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
        id.grade9,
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
      id.grade9,
      s.id,
    ]);
    return s.id;
  };
  id.sci = await subject('SCI', 'Science');
  id.maths = await subject('MATH', 'Mathematics');

  id.term1 = (
    await q(
      `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Term 1', 1, '2026-07-01', '2026-08-31') RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;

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

  // The register: July and August partitions, then the days worked out above.
  for (const month of ['2026-07-01', '2026-08-01']) {
    await owner.query('SELECT attendance_mark_ensure_partition($1::date)', [month]);
  }
  for (let d = 1; d <= 20; d += 1) {
    await attend(id.asha, `2026-07-${String(d).padStart(2, '0')}`, d === 7 ? 'absent' : 'present');
  }
  for (let d = 11; d <= 20; d += 1) {
    await attend(id.ben, `2026-07-${d}`, d === 13 ? 'absent' : d === 14 ? 'late' : 'present');
  }

  const homework = async (sectionId, subjectId, due, title) =>
    (
      await q(
        `INSERT INTO homework (tenant_id, branch_id, section_id, subject_id, title, accepts, due_at, max_marks,
                               set_by_user_id, client_ts, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, ARRAY['text'], $6::timestamptz, 10, $7, $6::timestamptz - interval '3 days', $8)
         RETURNING id`,
        [id.tenant, id.branch, sectionId, subjectId, title, `${due}T18:00:00+05:30`, id.user.science, randomUUID()],
      )
    ).id;
  const h1 = await homework(id.sectionA, id.sci, '2026-07-05', 'Cells');
  const h2 = await homework(id.sectionA, id.sci, '2026-07-12', 'Tissues');
  const h3 = await homework(id.sectionA, id.sci, '2026-07-19', 'Motion');
  const h4 = await homework(id.sectionA, id.sci, '2026-07-26', 'Force');
  await homework(id.sectionA, id.maths, '2026-07-10', 'Polynomials');
  await homework(id.sectionA, id.sci, '2026-09-10', 'Sound');

  const handIn = (homeworkId, studentId, state = 'submitted', marks = null) =>
    owner.query(
      `INSERT INTO homework_submission (tenant_id, branch_id, homework_id, student_id, state, marks,
                                        marked_by_user_id, marked_at, feedback)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id.tenant,
        id.branch,
        homeworkId,
        studentId,
        state,
        marks,
        state === 'submitted' ? null : id.user.science,
        state === 'submitted' ? null : new Date(),
        state === 'returned' ? 'Please redo question 2' : null,
      ],
    );
  await handIn(h1, id.asha);
  await handIn(h2, id.asha);
  await handIn(h3, id.asha, 'marked', 8);
  await handIn(h1, id.ben);
  await handIn(h4, id.ben, 'returned');

  const staff = async (k) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [id.tenant, id.branch, `EMP-${k}`, `${k} person`, id.user[k]],
      )
    ).id;
  const sciStaff = await staff('science');
  const sciBStaff = await staff('scienceb');
  const period = (
    await q(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, $3, 1, 'Period 1', '08:40', '09:25') RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;
  const lesson = (sectionId, staffId) =>
    owner.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      [id.tenant, id.branch, sectionId, period, id.sci, staffId],
    );
  await lesson(id.sectionA, sciStaff);
  await lesson(id.sectionB, sciBStaff);

  const role = async (k, level) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, k]);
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
  await grant('science', teacher, id.branch, { own_sections: true });
  await grant('scienceb', teacher, id.branch, { own_sections: true });
  await grant('principal', await role('principal', 'A'), null, null);
  await grant('parent', await role('parent', 'R'), null, { own_children: true });
}

async function buildRival() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('internal-rival', 'Rival') RETURNING id")).id;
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
  id.rivalSection = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [tenant, cls, 'A'])
  ).id;
  id.rivalSubject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, $3, 'SCI', 'Science') RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  id.rivalTerm = (
    await q(
      `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Term 1', 1) RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
}
