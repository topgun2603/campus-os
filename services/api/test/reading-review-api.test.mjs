import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Teachers approve AI readings before a family sees them (S4-WEB-96), over
 * HTTP against a fresh database with every migration.
 *
 * Readings are filed as the AI service files them - as campus_os_ai, consent
 * trigger and all - so nothing here needs a model.
 *
 *   **Approving is the human commit**: the proposal accepted naming the
 *   teacher, the family's text written, and both audited, in one transaction.
 *   **Edit then approve** stores the teacher's words beside the proposal; the
 *   AI draft is unchanged.
 *   **Drop needs a reason.**
 *   **A class at once** approves only the drafts sent, in that class, in reach.
 *   **Who**: exams_grading W reached as staff - not a teacher of another
 *   section, not a family, not another school.
 *   **The approved read** returns the approved (or edited) text and never a draft.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_review_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const queue = (who, sectionId) => call('GET', `ai-readings/review${sectionId ? `?sectionId=${sectionId}` : ''}`, who);
const approve = (rid, who, body = {}) => call('POST', `ai-readings/${rid}/approve`, who, body);
const approveEdited = (rid, who, body) => call('POST', `ai-readings/${rid}/approve-edited`, who, body);
const drop = (rid, who, body) => call('POST', `ai-readings/${rid}/drop`, who, body);
const approveAll = (sectionId, who, readingIds) =>
  call('POST', `ai-readings/sections/${sectionId}/approve-all`, who, { readingIds });
const approved = (studentId, who) => call('GET', `students/${studentId}/ai-readings/approved`, who);
const profile = (studentId, who) => call('GET', `students/${studentId}/ai-readings`, who);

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

const proposal = async (s, rid) =>
  (await asSchool(s.tenant, 'SELECT status, payload, confirmed_by, rejected_by, decision_reason FROM ai_proposal WHERE id = $1', [rid]))[0];
const approvalOf = async (s, rid) =>
  (await asSchool(s.tenant, 'SELECT * FROM pupil_reading_approval WHERE proposal_id = $1', [rid]))[0];
const auditOf = (s, entityId) =>
  asSchool(s.tenant, 'SELECT action, txid, actor_user_id, before, after FROM audit_event WHERE entity_id = $1 ORDER BY occurred_at', [
    entityId,
  ]);

// ------------------------------------------------------------- approve

test('approving is the human decision on the proposal, with the family’s text and its audit, in one transaction', async () => {
  const s = id.school;
  const rid = await file(s, 'asha');
  id.ashaFirst = rid;

  const r = await approve(rid, 'teacherA', { note: 'Checked with the register.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'approved');
  assert.equal(r.body.approved.edited, false);
  assert.equal(r.body.approved.summary, 'Attendance is steady.');
  assert.equal(r.body.decisionReason, 'Checked with the register.');

  const p = await proposal(s, rid);
  assert.equal(p.status, 'accepted');
  assert.equal(p.confirmed_by, s.people.teacherA);
  const a = await approvalOf(s, rid);
  assert.equal(a.edited, false);
  assert.equal(a.approved_by, s.people.teacherA);
  assert.equal(a.student_id, s.kid.asha);

  // The decision and the text, audited in the same transaction as each other.
  const decision = await auditOf(s, rid);
  const accepted = decision.find((e) => e.action === 'ai_proposal.accepted');
  assert.ok(accepted, JSON.stringify(decision));
  const text = await auditOf(s, a.id);
  assert.deepEqual(text.map((e) => e.action), ['pupil_reading.approved']);
  assert.equal(text[0].txid, accepted.txid);
  assert.equal(text[0].actor_user_id, s.people.teacherA);

  // A second approve by the same teacher writes nothing twice.
  const again = await approve(rid, 'teacherA');
  assert.equal(again.status, 200);
  const rows = await asSchool(s.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_approval WHERE proposal_id = $1', [rid]);
  assert.equal(rows[0].n, 1);
  // Anybody else finds it decided.
  assert.equal((await approve(rid, 'principal')).status, 409);
});

test('when the family’s text cannot be written, the decision rolls back with it', async () => {
  const s = id.school;
  const rid = await file(s, 'ria');
  await owner.query('REVOKE INSERT ON pupil_reading_approval FROM campus_os_app');
  try {
    const r = await approve(rid, 'teacherA');
    assert.ok(r.status >= 500, JSON.stringify(r.body));
  } finally {
    await owner.query('GRANT INSERT ON pupil_reading_approval TO campus_os_app');
  }
  assert.equal((await proposal(s, rid)).status, 'proposed');
  assert.deepEqual(
    (await auditOf(s, rid)).filter((e) => e.action === 'ai_proposal.accepted'),
    [],
  );
  id.riaDraft = rid;
});

// ---------------------------------------------------------- edit, drop

test('edit then approve keeps the AI draft unchanged and stores the teacher’s words', async () => {
  const s = id.school;
  const rid = await file(s, 'chen', { figures: [figure('attendance_30d', '88%'), figure('homework_60d', '6 of 8', 'homework')] });
  const before = await proposal(s, rid);

  const bad = await approveEdited(rid, 'teacherA', {
    summary: 'Mine.',
    strengths: [{ point: 'x', figureKeys: ['never_given'] }],
    concerns: [],
    nextSteps: [],
  });
  assert.equal(bad.status, 422, JSON.stringify(bad.body));
  assert.equal((await proposal(s, rid)).status, 'proposed', 'a refused edit decides nothing');

  const r = await approveEdited(rid, 'teacherA', {
    summary: '  Chen comes most days; homework needs a routine.  ',
    strengths: [{ point: 'Comes most days.', figureKeys: ['attendance_30d'] }],
    concerns: [{ point: 'Two homework tasks missing.', figureKeys: ['homework_60d'] }],
    nextSteps: [{ step: 'A homework diary, signed weekly.' }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'edited_and_approved');
  assert.equal(r.body.approved.edited, true);
  assert.equal(r.body.approved.summary, 'Chen comes most days; homework needs a routine.');
  // The AI draft is still exactly what the model wrote, on the view and in the row.
  assert.equal(r.body.summary, 'Attendance is steady.');
  const after = await proposal(s, rid);
  assert.deepEqual(after.payload, before.payload);
  assert.equal(after.status, 'accepted');

  const a = await approvalOf(s, rid);
  assert.equal(a.edited, true);
  assert.equal(a.concerns[0].figures[0].value, '6 of 8');
  const trail = await auditOf(s, a.id);
  assert.equal(trail[0].action, 'pupil_reading.edited_and_approved');
  assert.equal(trail[0].before.summary, 'Attendance is steady.');
  assert.equal(trail[0].after.summary, 'Chen comes most days; homework needs a routine.');
  id.chenEdited = rid;
});

test('drop needs a reason, and a dropped reading is never the family’s', async () => {
  const s = id.school;
  const rid = await file(s, 'dev');
  for (const body of [{}, { reason: '' }, { reason: '   ' }]) {
    assert.equal((await drop(rid, 'teacherA', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await proposal(s, rid)).status, 'proposed');
  const r = await drop(rid, 'teacherA', { reason: 'He was on a school trip; the attendance figure misleads.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'dropped');
  assert.equal(r.body.approved, null);
  const p = await proposal(s, rid);
  assert.equal(p.status, 'rejected');
  assert.match(p.decision_reason, /school trip/);
  assert.equal(await approvalOf(s, rid), undefined);
  assert.deepEqual((await approved(s.kid.dev, 'teacherA')).body.items, []);
});

// ------------------------------------------------------------- who

test('a teacher of another section, a reader of marks and a family cannot decide', async () => {
  const s = id.school;
  const rid = await file(s, 'asha');
  id.ashaDraft = rid;
  // Another section's class teacher: the reading reads like not there.
  assert.equal((await approve(rid, 'teacherB')).status, 404);
  assert.equal((await drop(rid, 'teacherB', { reason: 'no' })).status, 404);
  // Reads marks, writes none.
  assert.equal((await approve(rid, 'reader')).status, 403);
  // A parent: no write on marks.
  assert.equal((await approve(rid, 'parent')).status, 403);
  assert.equal((await queue('parent')).status, 403);
  // A parent a school gave write to: their own child is still no teacher's check.
  const chenDraft = await file(s, 'chen');
  id.chenDraft = chenDraft;
  assert.equal((await approve(chenDraft, 'parentW')).status, 404);
  assert.deepEqual((await queue('parentW')).body.items, []);
  assert.equal((await proposal(s, rid)).status, 'proposed');
  assert.equal((await proposal(s, chenDraft)).status, 'proposed');

  // The profile says who may decide.
  assert.equal((await profile(s.kid.asha, 'teacherA')).body.canDecide, true);
  assert.equal((await profile(s.kid.asha, 'reader')).body.canDecide, false);
});

// ----------------------------------------------------------- the queue

test('the queue: drafts in my reach, newest first, with what changed since the previous reading', async () => {
  const s = id.school;
  const b1 = await file(s, 'b1');
  id.b1Draft = b1;

  const mine = await queue('teacherA');
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  const ids = mine.body.items.map((i) => i.reading.id);
  assert.ok(!ids.includes(b1), 'another section’s draft is not in my queue');
  assert.ok(ids.includes(id.ashaDraft) && ids.includes(id.chenDraft) && ids.includes(id.riaDraft));
  const created = mine.body.items.map((i) => i.reading.createdAt);
  assert.deepEqual(created, [...created].sort().reverse(), 'newest first');
  assert.deepEqual(mine.body.sections, [{ sectionId: s.sA, className: 'Grade 8', sectionName: 'A', drafts: 3 }]);

  const asha = mine.body.items.find((i) => i.reading.id === id.ashaDraft);
  assert.equal(asha.studentName, 'Pupil asha');
  assert.equal(asha.className, 'Grade 8');
  assert.ok(asha.previousAsOf, 'asha had an approved reading before');
  assert.deepEqual(asha.changes, [], 'the same figures as last time');
  const ria = mine.body.items.find((i) => i.reading.id === id.riaDraft);
  assert.equal(ria.previousAsOf, null, 'a first reading');

  // chen: approved with edits at 88%; this draft's figures are the defaults.
  const chen = mine.body.items.find((i) => i.reading.id === id.chenDraft);
  const moved = Object.fromEntries(chen.changes.map((c) => [c.key, c]));
  assert.deepEqual(
    { change: moved.attendance_30d.change, was: moved.attendance_30d.was, now: moved.attendance_30d.now },
    { change: 'changed', was: '88%', now: '93%' },
  );
  assert.equal(moved.homework_60d.change, 'gone');

  const principal = await queue('principal');
  assert.ok(principal.body.items.some((i) => i.reading.id === b1));
  const onlyB = await queue('principal', s.sB);
  assert.deepEqual(onlyB.body.items.map((i) => i.reading.id), [b1]);
});

// ----------------------------------------------------- a class at once

test('approve all for a class approves only the drafts sent, in that class, in reach - each audited, one transaction', async () => {
  const s = id.school;
  assert.equal((await approveAll(s.sB, 'teacherA', [id.b1Draft])).status, 403, 'not my class');
  assert.equal((await approveAll(s.sA, 'parent', [id.ashaDraft])).status, 403);

  const sent = [id.ashaDraft, id.chenDraft, id.b1Draft, id.chenEdited, randomUUID()];
  const r = await approveAll(s.sA, 'teacherA', sent);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.approved, 2);
  assert.equal(r.body.skipped, 3);
  assert.deepEqual([...r.body.approvedIds].sort(), [id.ashaDraft, id.chenDraft].sort());

  // ria's draft was not sent - it arrived "after the page was drawn" - so it waits.
  assert.equal((await proposal(s, id.riaDraft)).status, 'proposed');
  assert.equal((await proposal(s, id.b1Draft)).status, 'proposed', 'another class is untouched');

  // Each pupil's approval audited, and all of them in one transaction with the class's event.
  const txids = new Set();
  for (const rid of [id.ashaDraft, id.chenDraft]) {
    assert.equal((await proposal(s, rid)).status, 'accepted');
    const a = await approvalOf(s, rid);
    const [event] = await auditOf(s, a.id);
    assert.equal(event.action, 'pupil_reading.approved');
    txids.add(event.txid);
  }
  const [classEvent] = await asSchool(
    s.tenant,
    "SELECT txid, after FROM audit_event WHERE action = 'pupil_reading.class_approved' AND entity_id = $1",
    [s.sA],
  );
  txids.add(classEvent.txid);
  assert.equal(txids.size, 1);

  // Nothing left to approve: answered, nothing written.
  const none = await approveAll(s.sA, 'teacherA', [id.ashaDraft]);
  assert.deepEqual(
    { approved: none.body.approved, skipped: none.body.skipped },
    { approved: 0, skipped: 1 },
  );
});

// --------------------------------------------------- the approved read

test('the approved read returns the approved or edited text, newest first, and nothing for a draft', async () => {
  const s = id.school;
  const chen = await approved(s.kid.chen, 'teacherA');
  assert.equal(chen.status, 200, JSON.stringify(chen.body));
  assert.deepEqual(
    chen.body.items.map((i) => [i.id, i.status]),
    [
      [id.chenDraft, 'approved'],
      [id.chenEdited, 'edited_and_approved'],
    ],
  );
  const edited = chen.body.items[1];
  assert.equal(edited.summary, 'Chen comes most days; homework needs a routine.');
  assert.equal(edited.writtenWithAi, true);
  assert.equal(edited.checkedByTeacher, true);
  assert.equal(edited.approvedBy, 'teacherA person');
  assert.ok(!('figures' in edited) && !('payload' in edited), 'only the approved text');

  // ria has only a draft: nothing.
  assert.deepEqual((await approved(s.kid.ria, 'teacherA')).body.items, []);
  // The family reads its own child's approved reading; not another child's.
  const family = await approved(s.kid.asha, 'parent');
  assert.equal(family.status, 200);
  assert.equal(family.body.items.length, 2);
  assert.equal((await approved(s.kid.chen, 'parent')).status, 403);
});

// ------------------------------------------------------- another school

test('another school reads zero rows and decides nothing', async () => {
  const s = id.school;
  const r = id.rival;
  assert.equal((await approve(id.riaDraft, 'rival')).status, 404);
  assert.equal((await drop(id.riaDraft, 'rival', { reason: 'not ours' })).status, 404);
  assert.deepEqual((await queue('rival')).body, { items: [], sections: [] });
  assert.equal((await approveAll(s.sA, 'rival', [id.riaDraft])).status, 403);
  assert.equal((await approved(s.kid.chen, 'rival')).status, 403);
  const rows = await asSchool(r.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_approval');
  assert.equal(rows[0].n, 0);
  const named = await asSchool(r.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_approval WHERE tenant_id = $1', [
    s.tenant,
  ]);
  assert.equal(named[0].n, 0);
  assert.equal((await proposal(s, id.riaDraft)).status, 'proposed');
});

test('the database refuses an approval row for a reading nobody accepted', async () => {
  const s = id.school;
  await assert.rejects(
    asSchool(
      s.tenant,
      `INSERT INTO pupil_reading_approval (tenant_id, branch_id, proposal_id, student_id, edited, summary,
                                           strengths, concerns, next_steps, as_of, approved_by, approved_by_label)
       VALUES ($1, $2, $3, $4, false, 'x', '[]', '[]', '[]', now(), $5, 'someone')`,
      [s.tenant, s.branch, id.riaDraft, s.kid.ria, s.people.teacherA],
    ),
    /not a reading of this pupil accepted by this person/,
  );
  // And an approval cannot be changed afterwards.
  await assert.rejects(asSchool(s.tenant, "UPDATE pupil_reading_approval SET summary = 'changed'"), /permission denied/);
});
