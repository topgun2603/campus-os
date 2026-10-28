import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * PATCH /v1/ai/proposals/:id/confirm and /reject - the only path that commits
 * a model's output (S4-AI-02), over HTTP, with each failure path.
 *
 * The claims:
 *
 * **A model's read becomes a mark only when a person confirms it.** The AI
 * role files an 'ocr' proposal; nothing is on the mark sheet; a person with
 * exams_grading W who reaches the child confirms it, and the mark is written
 * through MarksService - its audit, its rules - in the transaction that
 * accepts the proposal, pointing back at it.
 *
 * **Who decides is the kind's module and the module's reach (D7).** Read from
 * role_grant and role_permission: a parent with R is refused, a teacher who
 * does not teach the child that subject finds nothing, and write on exams does
 * not decide a practice set. The person who asked the model is held to the
 * same test and no other: with write and reach they confirm its answer
 * (owner decision G1, S4-AI-08); without, asking granted nothing. A support
 * session decides nothing.
 *
 * **Once.** A retried confirm by the confirmer answers with what was
 * committed and writes nothing; anybody else, or a reject, gets a 409; two at
 * once write one mark.
 *
 * **Refused, and nothing decided.** Expired (410), stale - the mark changed
 * after the model read the sheet - (409), a payload the module refuses (422),
 * a kind nothing commits yet (422): each leaves the proposal proposed and the
 * sheet untouched.
 *
 * **Another school reads zero rows**, through the route and through the
 * database. And the database refuses a model's mark nobody confirmed, even
 * from the owner.
 *
 * **No other path.** The API's source writes a decision in one file and files
 * no proposal; services/ai/tests/test_write_surface.py holds the AI service's
 * source to one table, and db/test/ai-proposal.test.mjs its role.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_ai_confirm_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SEAL = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const PEOPLE = ['principal', 'maths', 'science', 'parent'];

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

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.school = await buildSchool('ai-school-a', 'a.example');
  id.rival = await buildSchool('ai-school-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('ai-school-a', `${who}@a.example`);
  token.rival = await signIn('ai-school-b', 'principal@b.example');

  // A platform operator, for a support session inside school A.
  await buildPlatform();
  token.operator = await signIn('platform', 'ops@platform.example');
});

async function buildPlatform() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const tenant = (await q("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")).id;
  const user = await q(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Ops', 'ops@platform.example', 'active') RETURNING id",
    [tenant],
  );
  await auth.setPassword(tenant, user.id, PASSWORD);
  const role = await q("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'platform_operator') RETURNING id", [
    tenant,
  ]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
    tenant,
    user.id,
    role.id,
  ]);
}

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
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const confirm = (proposalId, who, body = {}) => call('PATCH', `ai/proposals/${proposalId}/confirm`, who, body);
const reject = (proposalId, who, body) => call('PATCH', `ai/proposals/${proposalId}/reject`, who, body);

/**
 * One school: Grade 9, sections A and B, Mathematics and Science.
 *
 *   principal  exams_grading A, smart_lms W, ai_student_insights W; the school
 *   maths      exams_grading W, own_sections; teaches 9-A Mathematics
 *   science    exams_grading W, own_sections; teaches 9-B Science
 *   parent     exams_grading R, own_children (Asha)
 *
 * A Mathematics paper out of 10, signed off, its mark sheet open.
 */
async function buildSchool(slug, domain) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const s = { people: {}, students: {} };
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
      [s.tenant, `${key} person`, `${key}@${domain}`],
    );
    await auth.setPassword(s.tenant, user.id, PASSWORD);
    s.people[key] = user.id;
  }

  s.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [s.tenant, s.branch],
    )
  ).id;
  s.section = {};
  for (const letter of ['A', 'B']) {
    s.section[letter] = (
      await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
        s.tenant,
        s.class,
        letter,
      ])
    ).id;
  }
  const subject = async (code, name) => {
    const row = await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [s.tenant, s.branch, code, name],
    );
    await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
      s.tenant,
      s.class,
      row.id,
    ]);
    return row.id;
  };
  s.maths = await subject('MATH', 'Mathematics');
  s.sci = await subject('SCI', 'Science');

  const pupil = async (no, name, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [s.tenant, s.branch, no, name, sectionId],
      )
    ).id;
  for (const [key, no, name, letter] of [
    ['asha', 'ADM-1', 'Asha Menon', 'A'],
    ['ben', 'ADM-2', 'Ben Thomas', 'A'],
    ['chen', 'ADM-3', 'Chen Li', 'A'],
    ['dev', 'ADM-4', 'Dev Rao', 'A'],
    ['esha', 'ADM-5', 'Esha Pillai', 'A'],
    ['farah', 'ADM-6', 'Farah Khan', 'A'],
    ['gopi', 'ADM-7', 'Gopi Nair', 'A'],
    ['diya', 'ADM-8', 'Diya Nair', 'B'],
    ['hari', 'ADM-9', 'Hari Iyer', 'A'],
    ['isha', 'ADM-10', 'Isha Das', 'A'],
    ['jai', 'ADM-11', 'Jai Kapoor', 'A'],
  ]) {
    s.students[key] = await pupil(no, name, s.section[letter]);
  }
  // Every guardian here consented to AI reading of answer sheets: without it
  // the database refuses the read (S4-API-06, tested in consent-api).
  for (const studentId of Object.values(s.students)) {
    await owner.query(
      `INSERT INTO pupil_consent
         (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship,
          method, evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label,
          idempotency_key)
       VALUES ($1, $2, $3, 'ai_answer_sheet_reading', 'granted', 'A guardian', 'Mother', 'signed_form',
               'Admission form', '2026-04', now() - interval '1 day', $4, 'principal person', $5)`,
      [s.tenant, s.branch, studentId, s.people.principal, `fixture-${studentId}`],
    );
  }
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [s.tenant, s.students.asha, s.people.parent],
  );

  const staff = async (key) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [s.tenant, s.branch, `EMP-${key}`, `${key} person`, s.people[key]],
      )
    ).id;
  const mathsStaff = await staff('maths');
  const sciStaff = await staff('science');
  const period = (
    await q(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
      [s.tenant, s.branch],
    )
  ).id;
  for (const [section, subjectId, staffId] of [
    [s.section.A, s.maths, mathsStaff],
    [s.section.B, s.sci, sciStaff],
  ]) {
    await owner.query(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      [s.tenant, s.branch, section, period, subjectId, staffId],
    );
  }

  const role = async (key, cells) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [s.tenant, key]);
    for (const [module, level] of Object.entries(cells)) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
        [s.tenant, r.id, module, level],
      );
    }
    return r.id;
  };
  const roles = {
    principal: await role('principal', { exams_grading: 'A', smart_lms: 'W', ai_student_insights: 'W' }),
    teacher: await role('class_teacher', { exams_grading: 'W' }),
    parent: await role('parent', { exams_grading: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [s.tenant, s.people[who], roleId, branchId, scope],
    );
  await grant('principal', roles.principal, null, null);
  await grant('maths', roles.teacher, s.branch, { own_sections: true });
  await grant('science', roles.teacher, s.branch, { own_sections: true });
  await grant('parent', roles.parent, null, { own_children: true });

  s.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
      [s.tenant, s.class],
    )
  ).id;
  s.paper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, 10, 60) RETURNING id`,
      [s.tenant, s.exam, s.maths],
    )
  ).id;
  await owner.query(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Solve x + 1 = 2', '1', 10, 'teacher_written')`,
    [s.tenant, s.paper],
  );
  await owner.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await owner.query(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'HOD', signed_off_at = now(),
            sealed_until = $2 WHERE id = $1`,
    [s.paper, SEAL],
  );
  await owner.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [s.tenant, s.paper]);
  return s;
}

/** Files a proposal as the AI service does: as ai_school_ai, into one school. */
async function propose(s, { kind = 'ocr', entityType = 'exam_paper', entityId, payload, requestedBy = null, age }) {
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE ai_school_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                model, requested_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'fake/deterministic-1', $8,
               now() - coalesce($9::interval, interval '0'))
       RETURNING id`,
      [
        s.tenant,
        s.branch,
        kind,
        entityType,
        entityId ?? s.paper,
        JSON.stringify(payload),
        JSON.stringify([{ signal: 'ocr_region', detail: 'Question 1 total, circled in red.', weight: 0.93 }]),
        requestedBy,
        age ?? null,
      ],
    );
    await owner.query('COMMIT');
    return rows[0].id;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/** Reads as the owner, inside a school (the owner is held to row level security since 0072). */
async function inSchool(s, sql, params = []) {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const { rows } = await owner.query(sql, params);
    await owner.query('COMMIT');
    return rows;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

const proposalRow = async (s, proposalId) =>
  (await inSchool(s, 'SELECT status, confirmed_by, applied, decision_reason FROM ai_proposal WHERE id = $1', [proposalId]))[0];
const marksOf = (s, studentId) =>
  inSchool(s, 'SELECT id, marks_awarded, absent, ai_proposal_id, entered_by_label FROM exam_mark WHERE student_id = $1', [
    studentId,
  ]);
const audits = (s, action, entityId) =>
  inSchool(s, 'SELECT action, reason, summary, after, actor_label FROM audit_event WHERE action = $1 AND entity_id = $2', [
    action,
    entityId,
  ]);

// ------------------------------------------------------------------ confirm

test('a model’s read becomes a mark only when a person with marks write confirms it', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.asha, marks: 7 } });
  assert.equal((await marksOf(s, s.students.asha)).length, 0, 'a proposal writes no mark');

  // Who may not: a parent (R), a teacher who does not teach her Maths, another school, nobody.
  assert.equal((await confirm(p, 'parent')).status, 403);
  assert.equal((await confirm(p, 'science')).status, 404);
  assert.equal((await confirm(p, 'rival')).status, 404);
  assert.equal((await confirm(p, null)).status, 401);
  assert.equal((await proposalRow(s, p)).status, 'proposed', 'a refusal decides nothing');

  const done = await confirm(p, 'principal', { note: 'Checked against the sheet.' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'accepted');
  assert.equal(done.body.replayed, false);
  assert.equal(done.body.confirmedBy, 'principal person');
  assert.equal(done.body.reason, 'Checked against the sheet.');
  assert.equal(done.body.applied.entityType, 'exam_mark');
  assert.equal(done.body.applied.detail.marks, 7);

  const [mark] = await marksOf(s, s.students.asha);
  assert.equal(Number(mark.marks_awarded), 7);
  assert.equal(mark.ai_proposal_id, p, 'the mark points back at the proposal');
  assert.equal(mark.entered_by_label, 'principal person', 'the confirmer’s name is on the mark');
  assert.equal(done.body.applied.entityId, mark.id);

  const row = await proposalRow(s, p);
  assert.equal(row.confirmed_by, s.people.principal);
  assert.equal(row.applied.entityId, mark.id);

  // Audited by the decision and by the marks module's own event.
  const decided = await audits(s, 'ai_proposal.accepted', p);
  assert.equal(decided.length, 1);
  assert.equal(decided[0].reason, 'Checked against the sheet.');
  const entered = await audits(s, 'exam_mark.entered', s.students.asha);
  assert.equal(entered.length, 1);
  assert.equal(entered[0].after.aiProposalId, p);
});

test('a retried confirm answers with what was committed and writes nothing; anyone else gets a 409', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.ben, marks: 4 } });
  const first = await confirm(p, 'principal');
  assert.equal(first.status, 200, JSON.stringify(first.body));

  const again = await confirm(p, 'principal');
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.replayed, true);
  assert.deepEqual(again.body.applied, first.body.applied);
  assert.equal((await marksOf(s, s.students.ben)).length, 1);
  assert.equal((await audits(s, 'ai_proposal.accepted', p)).length, 1, 'decided once');
  assert.equal((await audits(s, 'exam_mark.entered', s.students.ben)).length, 1, 'written once');

  assert.equal((await confirm(p, 'maths')).status, 409, 'somebody else cannot re-decide it');
  assert.equal((await reject(p, 'principal', { reason: 'Second thoughts' })).status, 409);
});

test('two confirms at once write one mark', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.gopi, marks: 9 } });
  const both = await Promise.all([confirm(p, 'principal'), confirm(p, 'principal')]);
  assert.deepEqual(
    both.map((r) => r.status),
    [200, 200],
    JSON.stringify(both.map((r) => r.body)),
  );
  assert.deepEqual(both.map((r) => r.body.replayed).sort(), [false, true]);
  assert.equal((await marksOf(s, s.students.gopi)).length, 1);
  assert.equal((await audits(s, 'exam_mark.entered', s.students.gopi)).length, 1);
});

// Owner decision G1 (S4-AI-08) flipped this. S4-AI-02 refused the person who
// asked the model; now the teacher who scanned the sheets checks and confirms
// the marks it read, on the same terms as anybody else - write and reach.
test('the teacher who asked the model may confirm its answer themselves (G1)', async () => {
  const s = id.school;
  const asked = await propose(s, {
    payload: { studentId: s.students.hari, marks: 6 },
    requestedBy: s.people.maths,
  });
  const own = await confirm(asked, 'maths', { note: 'Checked against the scanned sheet.' });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.status, 'accepted');
  assert.equal(own.body.confirmedBy, 'maths person');

  const [mark] = await marksOf(s, s.students.hari);
  assert.equal(Number(mark.marks_awarded), 6);
  assert.equal(mark.ai_proposal_id, asked);
  assert.equal(mark.entered_by_label, 'maths person');
  assert.equal((await proposalRow(s, asked)).confirmed_by, s.people.maths);
  assert.equal((await audits(s, 'ai_proposal.accepted', asked)).length, 1, 'audited as any confirm is');

  // Still once: the requester's retry is a replay, and nothing is written twice.
  const again = await confirm(asked, 'maths');
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal((await marksOf(s, s.students.hari)).length, 1);

  // And the requester may reject their own, with a reason.
  const second = await propose(s, {
    payload: { studentId: s.students.isha, marks: 3 },
    requestedBy: s.people.maths,
  });
  const turned = await reject(second, 'maths', { reason: 'The scan cut off question 1.' });
  assert.equal(turned.status, 200, JSON.stringify(turned.body));
  assert.equal(turned.body.status, 'rejected');
  assert.equal((await marksOf(s, s.students.isha)).length, 0);
});

test('asking the model grants nothing: a requester without write or reach is refused', async () => {
  const s = id.school;
  // A parent (exams_grading R) who somehow asked: refused, as any reader is.
  const byParent = await propose(s, {
    payload: { studentId: s.students.asha, marks: 2 },
    requestedBy: s.people.parent,
  });
  assert.equal((await confirm(byParent, 'parent')).status, 403);
  assert.equal((await reject(byParent, 'parent', { reason: 'Mine to decide' })).status, 403);
  assert.equal((await proposalRow(s, byParent)).status, 'proposed');

  // A teacher with write who does not teach the child Maths: not reached.
  const byScience = await propose(s, {
    payload: { studentId: s.students.jai, marks: 5 },
    requestedBy: s.people.science,
  });
  assert.equal((await confirm(byScience, 'science')).status, 404);
  assert.equal((await reject(byScience, 'science', { reason: 'Mine to decide' })).status, 404);
  assert.equal((await proposalRow(s, byScience)).status, 'proposed');
  assert.equal((await marksOf(s, s.students.jai)).length, 0);
});

test('a support session decides nothing, even inside a school it opened', async () => {
  const s = id.school;
  const opened = await call('POST', `platform/schools/${s.tenant}/open`, 'operator', {
    reason: 'Checking the answer-sheet review queue, ticket 77.',
    minutes: 30,
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  token.support = opened.body.accessToken;

  const p = await propose(s, { payload: { studentId: s.students.jai, marks: 7 }, requestedBy: s.people.maths });
  const refused = await confirm(p, 'support');
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  assert.match(refused.body.message, /support session/);
  assert.equal((await reject(p, 'support', { reason: 'Looks wrong' })).status, 403);
  assert.equal((await proposalRow(s, p)).status, 'proposed');
  assert.equal((await marksOf(s, s.students.jai)).length, 0);
});

// ------------------------------------------------------------------- reject

test('a rejection says why, writes no mark, and is final', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.esha, marks: 3 } });
  assert.equal((await reject(p, 'principal', {})).status, 400);
  assert.equal((await reject(p, 'parent', { reason: 'No' })).status, 403);
  assert.equal((await reject(p, 'rival', { reason: 'No' })).status, 404);

  const done = await reject(p, 'principal', { reason: 'Misread question 1; entering it by hand.' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'rejected');
  assert.equal(done.body.applied, null);
  assert.equal((await marksOf(s, s.students.esha)).length, 0);
  const trail = await audits(s, 'ai_proposal.rejected', p);
  assert.equal(trail.length, 1);
  assert.equal(trail[0].reason, 'Misread question 1; entering it by hand.');

  assert.equal((await confirm(p, 'principal')).status, 409);
});

// ------------------------------------------------------------- refused

test('an expired proposal is refused (410) and can still be rejected', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.farah, marks: 8 }, age: '15 days' });
  const late = await confirm(p, 'principal');
  assert.equal(late.status, 410, JSON.stringify(late.body));
  assert.equal((await proposalRow(s, p)).status, 'proposed');
  assert.equal((await marksOf(s, s.students.farah)).length, 0);

  const cleared = await reject(p, 'principal', { reason: 'Too old to trust.' });
  assert.equal(cleared.status, 200);
  assert.ok(new Date(cleared.body.expiresAt) < new Date(), 'it says when it expired');
});

test('a proposal whose mark changed after the model read the sheet is refused as stale', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.chen, marks: 2 } });
  const typed = await call('PUT', `exams/papers/${s.paper}/marks`, 'maths', {
    entries: [{ studentId: s.students.chen, marks: 6 }],
  });
  assert.equal(typed.status, 200, JSON.stringify(typed.body));

  const stale = await confirm(p, 'principal');
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.match(stale.body.message, /after the model read the sheet/);
  assert.equal((await proposalRow(s, p)).status, 'proposed');
  const [mark] = await marksOf(s, s.students.chen);
  assert.equal(Number(mark.marks_awarded), 6, 'the teacher’s mark stands');
  assert.equal(mark.ai_proposal_id, null);
});

test('a payload the marks module refuses rolls back the decision with it', async () => {
  const s = id.school;
  for (const payload of [
    { studentId: s.students.esha, marks: 99 }, // more than the paper's 10
    { studentId: s.students.esha, absent: true, marks: 4 }, // absent with a mark
    { summary: 'not a mark at all' }, // names no child
  ]) {
    const p = await propose(s, { payload });
    const refused = await confirm(p, 'principal');
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.equal((await proposalRow(s, p)).status, 'proposed', 'a refused confirm decides nothing');
    assert.equal((await proposalRow(s, p)).applied, null);
    assert.equal((await audits(s, 'ai_proposal.accepted', p)).length, 0);
  }
  assert.equal((await marksOf(s, s.students.esha)).length, 0, 'and writes nothing');
});
test('the kind decides the module: exams write does not decide a practice set, and an unbuilt kind is refused', async () => {
  const s = id.school;
  const practice = await propose(s, {
    kind: 'practice',
    entityType: 'student',
    entityId: s.students.asha,
    payload: { title: 'More algebra', subjectId: s.maths, reason: 'Because', itemIds: [] },
  });
  assert.equal((await confirm(practice, 'maths')).status, 403, 'exams_grading W is not smart_lms W');

  const risk = await propose(s, {
    kind: 'risk',
    entityType: 'student',
    entityId: s.students.asha,
    payload: { band: 'high' },
  });
  const unbuilt = await confirm(risk, 'principal');
  assert.equal(unbuilt.status, 422, JSON.stringify(unbuilt.body));
  assert.match(unbuilt.body.message, /cannot be decided yet/);
  assert.equal((await confirm(risk, 'maths')).status, 403, 'and nobody without the module learns even that');
  assert.equal((await proposalRow(s, risk)).status, 'proposed');
});

// ----------------------------------------------------------- the database

test('the database refuses a model’s mark nobody confirmed, even from the owner', async () => {
  const s = id.school;
  const p = await propose(s, { payload: { studentId: s.students.farah, marks: 1 } });
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    await assert.rejects(
      owner.query(
        `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded,
                                entered_by_label, ai_proposal_id)
         VALUES ($1, $2, $3, $4, $5, 1, 'Nobody', $6)`,
        [s.tenant, s.paper, s.exam, s.maths, s.students.farah, p],
      ),
      /not an accepted answer-sheet read/,
    );
  } finally {
    await owner.query('ROLLBACK');
  }
});

test('what a confirmation applied is written once, in the confirming transaction, and never after', async () => {
  const s = id.school;
  const [decided] = await inSchool(s, "SELECT id FROM ai_proposal WHERE status = 'accepted' LIMIT 1");
  const [open] = await inSchool(s, "SELECT id FROM ai_proposal WHERE status = 'proposed' LIMIT 1");
  for (const target of [decided.id, open.id]) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
      await assert.rejects(
        appDb.query(`UPDATE ai_proposal SET applied = '{"entityType":"x"}' WHERE id = $1`, [target]),
        (error) => error.code === '23514',
      );
    } finally {
      await appDb.query('ROLLBACK');
    }
  }
});

test('another school reads zero rows of these proposals and marks, by route and by database', async () => {
  const a = id.school;
  const b = id.rival;
  const theirs = await propose(b, { payload: { studentId: b.students.asha, marks: 5 } });
  assert.equal((await confirm(theirs, 'principal')).status, 404, 'school A cannot decide school B’s proposal');
  assert.equal((await reject(theirs, 'principal', { reason: 'x' })).status, 404);

  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [b.tenant]);
    const { rows: proposals } = await appDb.query('SELECT id FROM ai_proposal WHERE tenant_id = $1', [a.tenant]);
    const { rows: marks } = await appDb.query('SELECT id FROM exam_mark WHERE tenant_id = $1', [a.tenant]);
    assert.equal(proposals.length, 0);
    assert.equal(marks.length, 0);
    const { rows: own } = await appDb.query('SELECT id FROM ai_proposal');
    assert.deepEqual(
      own.map((r) => r.id),
      [theirs],
      'only its own',
    );
  } finally {
    await appDb.query('ROLLBACK');
  }
  assert.equal((await proposalRow(b, theirs)).status, 'proposed');
});

// --------------------------------------------------------------- no other path

const sources = (dir, ext) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path, ext);
    return path.endsWith(ext) ? [path] : [];
  });

test('the API decides a proposal in one file, and never files one', () => {
  const api = join(ROOT, 'services', 'api', 'src');
  const deciding = [];
  const filing = [];
  for (const file of sources(api, '.ts')) {
    const text = readFileSync(file, 'utf8');
    if (/UPDATE\s+ai_proposal\b/i.test(text)) deciding.push(relative(api, file).replaceAll('\\', '/'));
    if (/INSERT\s+INTO\s+ai_proposal\b/i.test(text)) filing.push(relative(api, file).replaceAll('\\', '/'));
  }
  assert.deepEqual(deciding, ['ai/ai-proposals.service.ts']);
  assert.deepEqual(filing, []);
});

test('a sheet holding an AI-confirmed mark is attributed to the person who submits it, by id (S4-API-09)', async () => {
  const s = id.school;
  // The principal asked the model; the maths teacher read it, confirmed it and handed the sheet in.
  const p = await propose(s, { payload: { studentId: s.students.jai, marks: 5 }, requestedBy: s.people.principal });
  assert.equal((await confirm(p, 'maths')).status, 200);
  const submittedEvents = async () =>
    (await inSchool(s, "SELECT count(*)::int AS n FROM audit_event WHERE action = 'exam_mark_sheet.submitted'"))[0].n;
  const before = await submittedEvents();

  const submitted = await call('POST', `exams/papers/${s.paper}/marks/submit`, 'maths', {});
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));

  const [row] = await inSchool(
    s,
    'SELECT submitted_by_user_id, submitted_by_label FROM exam_mark_sheet WHERE paper_id = $1',
    [s.paper],
  );
  assert.equal(row.submitted_by_user_id, s.people.maths, 'the submitter, not the requester');
  assert.notEqual(row.submitted_by_user_id, s.people.principal);
  assert.equal(row.submitted_by_label, 'maths person');
  assert.equal(await submittedEvents(), before + 1, 'one audit event for the submit, as before');
});
