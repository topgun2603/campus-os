import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A family reads its own child's AI readings in the parent app (S4-MOB-30):
 * GET /v1/me/children/:studentId/ai-readings, over HTTP against a fresh
 * database with every migration.
 *
 *   **Approved text only**: what a teacher approved, or their edit - never a
 *   draft, never a dropped reading; newest approval first.
 *   **Own child only**: the guardian link is the authority, as kit items'
 *   (S4-MOB-29); another family's child, another school's and an id that
 *   names nobody are all 404.
 *   **Consent withdrawn reads as none**, even for readings approved before.
 *   **Nothing crosses a school**: the rival's parent gets 404 and the rival's
 *   view of the table has zero rows.
 *
 * The school, its people and its readings are built as S4-WEB-96's test
 * builds them (test/reading-review-api.test.mjs); readings are filed as the
 * AI service files them and decided through the teacher's own routes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_mereading_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'teacherA', 'teacherB', 'parent', 'parentW', 'reader'];

let owner;
let appDb;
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
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.AI_SERVICE_URL ??= 'http://127.0.0.1:9';
  process.env.AI_SERVICE_TOKEN ??= 'unused-in-these-tests';
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.school = await buildSchool('review-a', 'a.example');
  id.rival = await buildSchool('review-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('review-a', `${who.toLowerCase()}@a.example`);
  token.rival = await signIn('review-b', 'principal@b.example');
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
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

async function call(method, path, who, body) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const approve = (rid, who, body = {}) => call('POST', `ai-readings/${rid}/approve`, who, body);
const approveEdited = (rid, who, body) => call('POST', `ai-readings/${rid}/approve-edited`, who, body);
const drop = (rid, who, body) => call('POST', `ai-readings/${rid}/drop`, who, body);
const approved = (studentId, who) => call('GET', `students/${studentId}/ai-readings/approved`, who);

const figure = (key, value, area = 'attendance') => ({ key, area, label: `Figure ${key}`, value });

/** Files one draft reading as the AI service does: as campus_os_ai, consent trigger and all. */
async function file(s, kidKey, { figures = [figure('attendance_30d', '93%')], summary = 'Attendance is steady.' } = {}) {
  const studentId = s.kid[kidKey];
  const payload = {
    studentId,
    asOf: new Date().toISOString(),
    mode: 'nightly',
    language: 'en',
    summary,
    strengths: [{ point: 'Comes to school.', figures: [figures[0]] }],
    concerns: [{ point: 'Homework is slipping.', figures: [] }],
    nextSteps: [{ step: 'Keep it up.' }],
    facts: { className: 'Grade 8', academicYear: '2026-27', figures },
  };
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE campus_os_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, model,
                                input_tokens, output_tokens, cost_usd)
       VALUES ($1, $2, 'reading', 'student', $3, $4, $5, 'anthropic/claude-sonnet-5-5', 1, 1, 0.001)
       RETURNING id`,
      [
        s.tenant,
        s.branch,
        studentId,
        JSON.stringify(payload),
        JSON.stringify([{ signal: 'pupil_figure', detail: `${figures[0].label}: ${figures[0].value}` }]),
      ],
    );
    await owner.query('COMMIT');
    return rows[0].id;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/**
 * One school: Grade 8, sections A and B.
 *
 *   principal  exams_grading W, the school
 *   teacherA   exams_grading W, own sections: class teacher of 8-A
 *   teacherB   exams_grading W, own sections: class teacher of 8-B
 *   parent     exams_grading R, own children: asha's mother
 *   parentW    exams_grading W, own children: chen's father - a school's
 *              over-generous grant, still no teacher's check
 *   reader     exams_grading R, the school: reads marks, writes none
 */
async function buildSchool(slug, domain) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const s = { people: {}, kid: {} };
  s.tenant = (await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  s.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [s.tenant])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  for (const key of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [s.tenant, `${key} person`, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(s.tenant, user.id, PASSWORD);
    s.people[key] = user.id;
  }

  s.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [s.tenant, s.branch],
    )
  ).id;
  const section = async (name, teacher) =>
    (
      await q('INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id', [
        s.tenant,
        s.class,
        name,
        teacher,
      ])
    ).id;
  s.sA = await section('A', s.people.teacherA);
  s.sB = await section('B', s.people.teacherB);

  let no = 0;
  for (const [k, sec] of [
    ['asha', s.sA],
    ['chen', s.sA],
    ['dev', s.sA],
    ['ria', s.sA],
    ['b1', s.sB],
  ]) {
    no += 1;
    s.kid[k] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [s.tenant, s.branch, `ADM-${no}`, `Pupil ${k}`, sec],
      )
    ).id;
    await owner.query(
      `INSERT INTO pupil_consent
         (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship, method,
          evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label, idempotency_key)
       VALUES ($1, $2, $3, 'ai_performance_analysis', 'granted', 'A guardian', 'Mother', 'signed_form', 'Form 7',
               '2026-04', now() - interval '1 day', $4, 'principal person', $5)`,
      [s.tenant, s.branch, s.kid[k], s.people.principal, randomUUID()],
    );
  }
  const guardian = (kid, who) =>
    owner.query(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Parent')",
      [s.tenant, s.kid[kid], s.people[who]],
    );
  await guardian('asha', 'parent');
  await guardian('chen', 'parentW');

  const role = async (key, cells) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [s.tenant, key]);
    for (const [module, level] of Object.entries(cells)) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        s.tenant,
        r.id,
        module,
        level,
      ]);
    }
    return r.id;
  };
  const grant = (who, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      s.tenant,
      s.people[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', await role('head', { exams_grading: 'W', student_records: 'R' }), null, null);
  const teacher = await role('form_tutor', { exams_grading: 'W', student_records: 'R' });
  await grant('teacherA', teacher, s.branch, { own_sections: true });
  await grant('teacherB', teacher, s.branch, { own_sections: true });
  await grant('parent', await role('family', { exams_grading: 'R' }), null, { own_children: true });
  await grant('parentW', await role('family_w', { exams_grading: 'W' }), null, { own_children: true });
  await grant('reader', await role('marks_reader', { exams_grading: 'R', student_records: 'R' }), null, null);
  return s;
}

async function asSchool(tenantId, sql, params) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return (await appDb.query(sql, params)).rows;
  } finally {
    await appDb.query('ROLLBACK');
  }
}

const mine = (studentId, who) => call('GET', `me/children/${studentId}/ai-readings`, who);

const withdrawConsent = (s, kid) =>
  owner.query(
    `INSERT INTO pupil_consent
       (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship, method,
        decided_at, recorded_by_user_id, recorded_by_label, idempotency_key)
     VALUES ($1, $2, $3, 'ai_performance_analysis', 'withdrawn', 'A guardian', 'Mother', 'signed_form',
             now(), $4, 'principal person', $5)`,
    [s.tenant, s.branch, s.kid[kid], s.people.principal, randomUUID()],
  );

test('before any reading is approved: nothing, with consent as it stands', async () => {
  const s = id.school;
  id.ashaDraftOnly = await file(s, 'asha', { summary: 'An early draft nobody approved.' });

  const r = await mine(s.kid.asha, 'parent');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.studentId, s.kid.asha);
  assert.equal(r.body.consent, 'granted');
  assert.deepEqual(r.body.items, [], 'a draft never reaches a family');

  // Dropped, it is still not theirs.
  const dropped = await drop(id.ashaDraftOnly, 'teacherA', { reason: 'The attendance figure is wrong.' });
  assert.equal(dropped.status, 200, JSON.stringify(dropped.body));
  assert.deepEqual((await mine(s.kid.asha, 'parent')).body.items, []);
});

test('a guardian sees their child’s approved readings, newest first: the approved text, or the teacher’s edit', async () => {
  const s = id.school;
  const first = await file(s, 'asha', { summary: 'Attendance is steady.' });
  assert.equal((await approve(first, 'teacherA')).status, 200);

  const second = await file(s, 'asha', { summary: 'The model’s own words, changed before approving.' });
  const edited = await approveEdited(second, 'teacherA', {
    summary: 'Asha comes every day; reading practice at home will help.',
    strengths: [{ point: 'Comes every day.', figureKeys: ['attendance_30d'] }],
    concerns: [{ point: 'Reading aloud is slow.', figureKeys: [] }],
    nextSteps: [{ step: 'Ten minutes of reading aloud each evening.' }],
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));

  // A newer draft, undecided: still staff-only.
  const draft = await file(s, 'asha', { summary: 'A draft waiting for the teacher.' });

  const r = await mine(s.kid.asha, 'parent');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    r.body.items.map((i) => i.id),
    [second, first],
    'newest approval first; no draft, no dropped reading',
  );
  const [top, older] = r.body.items;
  assert.equal(top.status, 'edited_and_approved');
  assert.equal(top.summary, 'Asha comes every day; reading practice at home will help.');
  assert.equal(top.strengths[0].point, 'Comes every day.');
  assert.equal(top.concerns[0].point, 'Reading aloud is slow.');
  assert.deepEqual(top.nextSteps, [{ step: 'Ten minutes of reading aloud each evening.' }]);
  assert.equal(top.writtenWithAi, true);
  assert.equal(top.checkedByTeacher, true);
  assert.equal(top.approvedBy, 'teacherA person');
  assert.ok(!Number.isNaN(Date.parse(top.approvedAt)));
  assert.equal(older.status, 'approved');
  assert.equal(older.summary, 'Attendance is steady.');
  assert.ok(!JSON.stringify(r.body).includes('A draft waiting'), 'the draft’s words are nowhere in the answer');
  assert.ok(!JSON.stringify(r.body).includes('The model’s own words'), 'the AI draft behind an edit is not shown');
  assert.ok(!JSON.stringify(r.body).includes('An early draft'), 'the dropped reading is not shown');
  // The same readings, in the same shape, as the staff's approved read (S4-WEB-96).
  const staff = await approved(s.kid.asha, 'principal');
  assert.deepEqual(r.body.items, staff.body.items.slice(0, r.body.items.length));
  id.ashaDraft = draft;
});

test('a child with no approved reading: empty, not refused', async () => {
  const s = id.school;
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Parent')",
    [s.tenant, s.kid.dev, s.people.parent],
  );
  const r = await mine(s.kid.dev, 'parent');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.items, []);
});

test('another family’s child, an unknown id, a pupil who left: 404 - and no sign-in is 401', async () => {
  const s = id.school;
  const chen = await file(s, 'chen');
  assert.equal((await approve(chen, 'teacherA')).status, 200);
  // Chen's father reads his own.
  assert.equal((await mine(s.kid.chen, 'parentW')).body.items.length, 1);

  for (const studentId of [s.kid.chen, s.kid.ria, s.kid.b1, randomUUID()]) {
    const r = await mine(studentId, 'parent');
    assert.equal(r.status, 404, `${studentId}: ${JSON.stringify(r.body)}`);
  }
  // Staff hold the marks, not the guardian link: this route is not theirs either.
  assert.equal((await mine(s.kid.asha, 'teacherA')).status, 404);
  assert.equal((await mine('not-a-uuid', 'parent')).status, 400);
  assert.equal((await mine(s.kid.asha, null)).status, 401);

  await owner.query("UPDATE student SET status = 'withdrawn' WHERE id = $1", [s.kid.chen]);
  try {
    assert.equal((await mine(s.kid.chen, 'parentW')).status, 404, 'a pupil who has left is not found');
  } finally {
    await owner.query("UPDATE student SET status = 'enrolled' WHERE id = $1", [s.kid.chen]);
  }
});

test('nothing crosses a school: the rival’s parent gets 404, and its view of the table is empty', async () => {
  const s = id.school;
  token.rivalParent = await signIn('review-b', 'parent@b.example');
  assert.equal((await mine(s.kid.asha, 'rivalParent')).status, 404);
  // The rival's own child, read by the rival's own parent: theirs only, and none yet.
  const theirs = await mine(id.rival.kid.asha, 'rivalParent');
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.deepEqual(theirs.body.items, []);
  // And our parent cannot name the rival's child.
  assert.equal((await mine(id.rival.kid.asha, 'parent')).status, 404);

  const rows = await asSchool(id.rival.tenant, 'SELECT id FROM pupil_reading_approval WHERE student_id = $1', [
    s.kid.asha,
  ]);
  assert.equal(rows.length, 0);
});

test('consent withdrawn: the family sees no reading at all, even ones approved before', async () => {
  const s = id.school;
  assert.equal((await mine(s.kid.asha, 'parent')).body.items.length, 2);
  await withdrawConsent(s, 'asha');

  const r = await mine(s.kid.asha, 'parent');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.consent, 'withdrawn');
  assert.deepEqual(r.body.items, []);

  // The approvals stay the school's record; only the family's view stops.
  const kept = await asSchool(s.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_approval WHERE student_id = $1', [
    s.kid.asha,
  ]);
  assert.equal(kept[0].n, 2);
});
