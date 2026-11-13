import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Consent evidence, over HTTP and at the database (S4-API-06, ADR-0018).
 *
 * The school is the fiduciary and collects consent; the platform records the
 * evidence it supplies and refuses processing that has none in force.
 *
 *   principal  consent W, exams_grading A; the whole school
 *   teacher    consent R, own_sections (9-A)
 *   office     student_records W and no consent cell
 *   parent     exams_grading R, own_children (Asha); no consent cell
 *
 * Grade 9: Asha and Ben in 9-A, Diya in 9-B, and a leaver. A rival school
 * proves nothing crosses a tenant, through the routes, the app role and the
 * AI role.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_consent_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'teacher', 'office', 'parent'];
const SEAL = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const AI = 'ai_answer_sheet_reading';

let owner;
let appDb;
let app;
let base;
const token = {};
const id = { user: {}, rival: {} };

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

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('consent-school', `${who}@consent.example`);
  token.rival = await signIn('consent-rival', 'rival@rival.example');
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

const call = async (method, path, who, { body, query } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const rows = (sql, params) => owner.query(sql, params).then((r) => r.rows);
const audits = (action, studentId) =>
  rows(
    `SELECT summary, before, after FROM audit_event
      WHERE tenant_id = $1 AND action = $2 AND after ->> 'studentId' = $3 ORDER BY occurred_at`,
    [id.tenant, action, studentId],
  );
const recordsOf = (studentId, purpose = AI) =>
  rows('SELECT decision FROM pupil_consent WHERE student_id = $1 AND purpose = $2', [studentId, purpose]);

let keys = 0;
const key = () => `consent-${Date.now()}-${(keys += 1)}`;
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

const grant = (studentId, who = 'principal', extra = {}) =>
  call('POST', `consent/pupils/${studentId}/grants`, who, {
    body: {
      purpose: AI,
      givenByName: 'Meera Menon',
      relationship: 'Mother',
      method: 'signed_form',
      evidenceRef: 'Admission form 2026/0412',
      noticeVersion: '2026-04',
      decidedAt: ago(1),
      idempotencyKey: key(),
      ...extra,
    },
  });
const withdraw = (studentId, who = 'principal', extra = {}) =>
  call('POST', `consent/pupils/${studentId}/withdrawals`, who, {
    body: {
      purpose: AI,
      givenByName: 'Meera Menon',
      relationship: 'Mother',
      method: 'phone',
      idempotencyKey: key(),
      ...extra,
    },
  });

async function people(tenantId, domain, keysOf) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const k of keysOf) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, `${k} person`, `${k}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[k] = userId;
  }
  return out;
}

async function role(tenantId, k, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, k]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      roleId,
      module,
      level,
    ]);
  }
  return roleId;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('consent-school', 'Consent') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;
  Object.assign(id.user, await people(id.tenant, 'consent.example', PEOPLE));

  id.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [id.tenant, id.branch],
    )
  ).id;
  id.sectionA = (
    await q('INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id', [
      id.tenant,
      id.class,
      'A',
      id.user.teacher,
    ])
  ).id;
  id.sectionB = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, id.class, 'B'])
  ).id;
  const pupil = async (no, name, sectionId, status = 'enrolled') =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, id.branch, no, name, sectionId, status],
      )
    ).id;
  id.asha = await pupil('ADM-1', 'Asha Menon', id.sectionA);
  id.ben = await pupil('ADM-2', 'Ben Thomas', id.sectionA);
  id.chen = await pupil('ADM-3', 'Chen Li', id.sectionA);
  id.diya = await pupil('ADM-4', 'Diya Nair', id.sectionB);
  id.leaver = await pupil('ADM-5', 'Left School', id.sectionA, 'withdrawn');
  await q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
    id.tenant,
    id.asha,
    id.user.parent,
  ]);

  const roles = {
    principal: await role(id.tenant, 'principal', { consent: 'W', exams_grading: 'A', student_records: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { consent: 'R', exams_grading: 'W' }),
    office: await role(id.tenant, 'office', { student_records: 'W' }),
    parent: await role(id.tenant, 'parent', { exams_grading: 'R' }),
  };
  const grantRole = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grantRole('principal', roles.principal, null, null);
  await grantRole('teacher', roles.teacher, id.branch, { own_sections: true });
  await grantRole('office', roles.office, id.branch, null);
  await grantRole('parent', roles.parent, null, { own_children: true });

  // A signed-off Maths paper out of 10, its mark sheet open: what an answer-sheet read is about.
  const maths = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
      [id.tenant, id.branch],
    )
  ).id;
  await q('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [id.tenant, id.class, maths]);
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
      [id.tenant, id.class],
    )
  ).id;
  id.paper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, 10, 60) RETURNING id`,
      [id.tenant, exam, maths],
    )
  ).id;
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Solve x + 1 = 2', '1', 10, 'teacher_written')`,
    [id.tenant, id.paper],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [id.paper]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'HOD', signed_off_at = now(),
            sealed_until = $2 WHERE id = $1`,
    [id.paper, SEAL],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [id.tenant, id.paper]);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('consent-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  id.rival.user = users.rival;
  const roleId = await role(id.rival.tenant, 'principal', { consent: 'W', student_records: 'W' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
  id.rival.pupil = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, 'R-1', 'Rival Pupil', 'enrolled') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
}

/** Files an answer-sheet read as the AI service does: as campus_os_ai, into one school. */
async function propose(tenantId, studentId, marks = 7) {
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE campus_os_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const { rows: filed } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, NULL, 'ocr', 'exam_paper', $2, $3, $4, 'fake/deterministic-1')
       RETURNING id`,
      [
        tenantId,
        id.paper,
        JSON.stringify({ studentId, marks }),
        JSON.stringify([{ signal: 'ocr_region', detail: 'Question 1 total, circled.', weight: 0.9 }]),
      ],
    );
    await owner.query('COMMIT');
    return filed[0].id;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/** As the API connects, inside one school. */
async function asApp(tenantId, sql, params = []) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await appDb.query(sql, params);
    await appDb.query('COMMIT');
    return result.rows;
  } catch (error) {
    await appDb.query('ROLLBACK');
    throw error;
  }
}

const confirm = (proposalId) => call('PATCH', `ai/proposals/${proposalId}/confirm`, 'principal', { body: {} });
const marksOf = (studentId) => rows('SELECT marks_awarded, ai_proposal_id FROM exam_mark WHERE student_id = $1', [studentId]);

// ------------------------------------------------------------- no permission

test('no consent cell, no consent: reading and recording are refused, and nothing is written', async () => {
  assert.equal((await call('GET', `consent/pupils/${id.asha}`, null)).status, 401);
  // The parent holds no consent cell: not even their own child's (the handoff has no parent view).
  assert.equal((await call('GET', `consent/pupils/${id.asha}`, 'parent')).status, 403);
  assert.equal((await call('GET', 'consent/gaps', 'parent', { query: { purpose: AI } })).status, 403);
  // Student-record write is not consent.
  assert.equal((await call('GET', `consent/pupils/${id.asha}`, 'office')).status, 403);
  assert.equal((await grant(id.asha, 'office')).status, 403);
  // Read is not write.
  assert.equal((await grant(id.asha, 'teacher')).status, 403);
  assert.equal((await withdraw(id.asha, 'teacher')).status, 403);
  assert.equal((await recordsOf(id.asha)).length, 0);
  assert.equal((await audits('consent.granted', id.asha)).length, 0);
});

test('a reader reaches only the pupils their grant reaches', async () => {
  const own = await call('GET', `consent/pupils/${id.ben}`, 'teacher');
  assert.equal(own.status, 200, own.text);
  assert.ok([403, 404].includes((await call('GET', `consent/pupils/${id.diya}`, 'teacher')).status));
});

// ------------------------------------------------------- the AI read refused

test('an AI read of a sheet is refused when no consent is on record, and nothing is filed', async () => {
  await assert.rejects(propose(id.tenant, id.ben), /No parental consent to AI reading of answer sheets is on record/);
  const filed = await rows("SELECT id FROM ai_proposal WHERE payload ->> 'studentId' = $1", [id.ben]);
  assert.equal(filed.length, 0);
});

test('consent to another purpose does not cover reading answer sheets', async () => {
  const other = await grant(id.chen, 'principal', { purpose: 'school_administration' });
  assert.equal(other.status, 201, other.text);
  await assert.rejects(propose(id.tenant, id.chen), /No parental consent/);
});

// -------------------------------------------- recording, evidence and audit

test('a grant records who, how, when and which notice, and is audited in the same transaction', async () => {
  const res = await grant(id.asha, 'principal', {
    guardianUserId: id.user.parent,
    givenByName: undefined,
    relationship: undefined,
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.replayed, false);
  const r = res.body.record;
  assert.equal(r.decision, 'granted');
  assert.equal(r.guardianUserId, id.user.parent);
  assert.equal(r.givenByName, 'parent person', 'the name comes from the school’s records');
  assert.equal(r.relationship, 'Mother');
  assert.equal(r.method, 'signed_form');
  assert.equal(r.evidenceRef, 'Admission form 2026/0412');
  assert.equal(r.noticeVersion, '2026-04');
  assert.equal(r.recordedBy, 'principal person');
  assert.equal(res.body.current.state, 'granted');

  const trail = await audits('consent.granted', id.asha);
  assert.equal(trail.length, 1);
  assert.deepEqual(trail[0].before, { state: 'none' });
  assert.equal(trail[0].after.noticeVersion, '2026-04');
  assert.match(trail[0].summary, /consented to AI reading of their answer sheets for Asha Menon/);

  const view = await call('GET', `consent/pupils/${id.asha}`, 'principal');
  assert.equal(view.status, 200);
  assert.equal(view.body.purposes.find((p) => p.purpose === AI).state, 'granted');
  assert.equal(view.body.purposes.find((p) => p.purpose === 'photo_publication').state, 'none');
  assert.equal(view.body.history.length, 1);
});

test('a guardian who is not this pupil’s, or nobody named at all, is refused', async () => {
  const stranger = await grant(id.ben, 'principal', { guardianUserId: id.user.office });
  assert.equal(stranger.status, 422, stranger.text);
  const nobody = await grant(id.ben, 'principal', { givenByName: undefined, relationship: undefined });
  assert.equal(nobody.status, 422, nobody.text);
  const noEvidence = await grant(id.ben, 'principal', { evidenceRef: undefined });
  assert.equal(noEvidence.status, 400, 'a grant without the school’s record is not evidence');
  const future = await grant(id.ben, 'principal', { decidedAt: new Date(Date.now() + 86400000).toISOString() });
  assert.equal(future.status, 422, future.text);
  assert.equal((await recordsOf(id.ben)).length, 0);
});

test('a double submit records once and answers with the first; a key reused for something else is a 409', async () => {
  const body = {
    purpose: 'photo_publication',
    givenByName: 'Tom Thomas',
    relationship: 'Father',
    method: 'email',
    evidenceRef: 'Email 2026-06-02',
    noticeVersion: '2026-04',
    decidedAt: ago(3),
    idempotencyKey: key(),
  };
  const [one, two] = await Promise.all([
    call('POST', `consent/pupils/${id.ben}/grants`, 'principal', { body }),
    call('POST', `consent/pupils/${id.ben}/grants`, 'principal', { body }),
  ]);
  assert.equal(one.status, 201, one.text);
  assert.equal(two.status, 201, two.text);
  assert.equal(one.body.record.id, two.body.record.id);
  const again = await call('POST', `consent/pupils/${id.ben}/grants`, 'principal', { body });
  assert.equal(again.status, 201);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.record.id, one.body.record.id);
  assert.equal((await recordsOf(id.ben, 'photo_publication')).length, 1);
  const trail = await rows(
    "SELECT 1 FROM audit_event WHERE action = 'consent.granted' AND entity_id = $1",
    [one.body.record.id],
  );
  assert.equal(trail.length, 1);

  const reused = await call('POST', `consent/pupils/${id.ben}/withdrawals`, 'principal', {
    body: { ...body, evidenceRef: undefined, noticeVersion: undefined, decidedAt: undefined },
  });
  assert.equal(reused.status, 409, reused.text);
});

// ------------------------------------------ withdrawal, and the latest wins

test('after a withdrawal the AI read is refused at once, and a read filed before it does not become a mark', async () => {
  const before = await propose(id.tenant, id.asha, 7); // consent granted above

  const res = await withdraw(id.asha, 'principal', { note: 'Mother phoned the office.' });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.current.state, 'withdrawn');
  const trail = await audits('consent.withdrawn', id.asha);
  assert.equal(trail.length, 1);
  assert.deepEqual(trail[0].before, { state: 'granted' });

  await assert.rejects(propose(id.tenant, id.asha, 8), /has been withdrawn for this pupil/);

  const confirmed = await confirm(before);
  assert.equal(confirmed.status, 422, confirmed.text);
  assert.match(confirmed.body.message, /withdrawn/);
  assert.equal((await marksOf(id.asha)).length, 0);
  assert.equal((await q('SELECT status FROM ai_proposal WHERE id = $1', [before])).status, 'proposed');
});

test('a record dated before the latest one on file cannot undo it', async () => {
  const late = await grant(id.asha, 'principal', { decidedAt: ago(30) });
  assert.equal(late.status, 409, late.text);
  const state = await call('GET', `consent/pupils/${id.asha}`, 'principal');
  assert.equal(state.body.purposes.find((p) => p.purpose === AI).state, 'withdrawn');
});

test('a withdrawal then a re-grant: the latest is the state, and the read goes through to a mark', async () => {
  const res = await grant(id.asha, 'principal', { decidedAt: new Date().toISOString(), noticeVersion: '2026-10' });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.current.state, 'granted');

  const p = await propose(id.tenant, id.asha, 9);
  const confirmed = await confirm(p);
  assert.equal(confirmed.status, 200, confirmed.text);
  const marks = await marksOf(id.asha);
  assert.equal(marks.length, 1);
  assert.equal(Number(marks[0].marks_awarded), 9);

  const view = await call('GET', `consent/pupils/${id.asha}`, 'principal');
  assert.deepEqual(
    view.body.history.filter((h) => h.purpose === AI).map((h) => h.decision),
    ['granted', 'withdrawn', 'granted'],
    'newest first, and nothing removed',
  );
  assert.equal(view.body.purposes.find((p2) => p2.purpose === AI).latest.noticeVersion, '2026-10');
});

// ------------------------------------------------------------ the gap list

test('the gap list names enrolled pupils in reach with no consent in force, and the reason', async () => {
  await withdraw(id.ben, 'principal', { purpose: 'photo_publication' });
  const all = await call('GET', 'consent/gaps', 'principal', { query: { purpose: 'photo_publication' } });
  assert.equal(all.status, 200, all.text);
  const names = all.body.items.map((i) => i.fullName);
  assert.ok(names.includes('Asha Menon') && names.includes('Diya Nair') && names.includes('Ben Thomas'));
  assert.ok(!names.includes('Left School'), 'a leaver is not a gap');
  assert.ok(!names.includes('Rival Pupil'));
  const ben = all.body.items.find((i) => i.studentId === id.ben);
  assert.equal(ben.state, 'withdrawn');
  assert.ok(ben.since);
  assert.equal(all.body.items.find((i) => i.studentId === id.diya).state, 'none');

  const ai = await call('GET', 'consent/gaps', 'principal', { query: { purpose: AI } });
  assert.ok(!ai.body.items.some((i) => i.studentId === id.asha), 'Asha’s consent is in force again');

  const mine = await call('GET', 'consent/gaps', 'teacher', { query: { purpose: 'photo_publication' } });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.length > 0);
  assert.ok(
    mine.body.items.every((i) => i.sectionName === 'A'),
    'a class teacher sees their own section only',
  );
  assert.equal(mine.body.total, mine.body.items.length);
});

// ------------------------------------------------------------- history

test('history is append-only: the API role cannot change or remove a record, nor can the owner', async () => {
  await assert.rejects(
    asApp(id.tenant, "UPDATE pupil_consent SET decision = 'granted' WHERE student_id = $1", [id.ben]),
    /permission denied/,
  );
  await assert.rejects(asApp(id.tenant, 'DELETE FROM pupil_consent WHERE student_id = $1', [id.ben]), /permission denied/);
  await assert.rejects(
    owner.query("UPDATE pupil_consent SET decision = 'granted' WHERE student_id = $1", [id.ben]),
    /cannot be changed or removed/,
  );
  await assert.rejects(owner.query('DELETE FROM pupil_consent WHERE student_id = $1', [id.ben]), /cannot be changed/);
});

// ------------------------------------------------------- the register (bulk)

const REC = 'classroom_recording';
const register = (who, query = {}) => call('GET', 'consent/register', who, { query: { purpose: REC, ...query } });
const bulk = (who, studentIds, extra = {}) =>
  call('POST', 'consent/bulk-grants', who, {
    body: {
      purpose: REC,
      studentIds,
      method: 'signed_form',
      evidenceRef: 'Consent forms 2026, Grade 9 file',
      noticeVersion: '2026-04',
      decidedAt: ago(2),
      idempotencyKey: key(),
      ...extra,
    },
  });

test('the register lists every enrolled pupil in reach with their state, guardian, counts and sections', async () => {
  const all = await register('principal');
  assert.equal(all.status, 200, all.text);
  assert.deepEqual(
    all.body.items.map((i) => i.fullName),
    ['Asha Menon', 'Ben Thomas', 'Chen Li', 'Diya Nair'],
    'class order, then name; the leaver and the rival school are not on it',
  );
  assert.deepEqual(all.body.counts, { granted: 0, withdrawn: 0, none: 4 });
  assert.equal(all.body.total, 4);
  assert.deepEqual(
    all.body.sections.map((s) => [s.label, s.pupils, s.missing]),
    [
      ['Grade 9 A', 3, 3],
      ['Grade 9 B', 1, 1],
    ],
  );
  const asha = all.body.items.find((i) => i.studentId === id.asha);
  assert.deepEqual([asha.guardianName, asha.guardianRelationship, asha.state], ['parent person', 'Mother', 'none']);
  assert.equal(all.body.items.find((i) => i.studentId === id.chen).guardianName, null);

  // A purpose already granted shows as granted, and the state filter narrows the page, not the counts.
  const ai = await register('principal', { purpose: AI });
  assert.equal(ai.body.items.find((i) => i.studentId === id.asha).state, 'granted');
  const missing = await register('principal', { purpose: AI, state: 'missing' });
  assert.ok(!missing.body.items.some((i) => i.studentId === id.asha));
  assert.deepEqual(missing.body.counts, ai.body.counts);
});

test('the register searches by name or admission number, narrows by section, and pages', async () => {
  assert.deepEqual((await register('principal', { q: 'ben' })).body.items.map((i) => i.fullName), ['Ben Thomas']);
  assert.deepEqual((await register('principal', { q: 'adm-4' })).body.items.map((i) => i.fullName), ['Diya Nair']);
  const searched = await register('principal', { q: 'ben' });
  assert.deepEqual(searched.body.counts, { granted: 0, withdrawn: 0, none: 1 }, 'counts follow the search');
  assert.equal(searched.body.sections.length, 2, 'the section list does not');
  assert.equal((await register('principal', { q: '%' })).body.total, 0, 'a wildcard is a character, not a pattern');
  assert.deepEqual(
    (await register('principal', { sectionId: id.sectionB })).body.items.map((i) => i.fullName),
    ['Diya Nair'],
  );
  const first = await register('principal', { pageSize: 3 });
  const second = await register('principal', { pageSize: 3, page: 2 });
  assert.equal(first.body.total, 4);
  assert.deepEqual(
    [...first.body.items, ...second.body.items].map((i) => i.fullName),
    ['Asha Menon', 'Ben Thomas', 'Chen Li', 'Diya Nair'],
  );
  assert.equal((await register('principal', { pageSize: 201 })).status, 400);
});

test('a class teacher’s register is their own section; no consent cell reads nothing', async () => {
  const mine = await register('teacher');
  assert.equal(mine.status, 200);
  assert.ok(mine.body.items.every((i) => i.sectionName === 'A'));
  assert.deepEqual(mine.body.sections.map((s) => s.label), ['Grade 9 A']);
  assert.equal((await register('office')).status, 403);
  assert.equal((await register(null)).status, 401);
});

test('a bulk grant records each pupil with their guardian on file, audits each, and names who it skipped', async () => {
  // Ben has two guardians and no primary: nobody to name. Diya has two, her father primary.
  const extra = await people(id.tenant, 'consent.example', ['benmother', 'benfather', 'diyamother', 'diyafather']);
  const link = (studentId, userId, relationship, primary = false) =>
    q('INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      studentId,
      userId,
      relationship,
      primary,
    ]);
  await link(id.ben, extra.benmother, 'Mother');
  await link(id.ben, extra.benfather, 'Father');
  await link(id.diya, extra.diyamother, 'Mother');
  await link(id.diya, extra.diyafather, 'Father', true);

  const ids = [id.asha, id.ben, id.chen, id.diya, id.leaver, id.rival.pupil];
  const body = { idempotencyKey: key() };
  const done = await bulk('principal', ids, body);
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.recorded, 2);
  assert.equal(done.body.replayed, 0);
  assert.deepEqual(
    done.body.skipped.map((s) => [s.studentId, s.reason]),
    [
      [id.ben, 'no_guardian'],
      [id.chen, 'no_guardian'],
      [id.leaver, 'not_found'],
      [id.rival.pupil, 'not_found'],
    ],
  );
  assert.equal(done.body.skipped.find((s) => s.studentId === id.rival.pupil).fullName, null, 'nothing about the rival leaks');

  const diya = await q(
    'SELECT given_by_name, given_by_relationship, guardian_user_id, evidence_ref, notice_version FROM pupil_consent WHERE student_id = $1 AND purpose = $2',
    [id.diya, REC],
  );
  assert.deepEqual(diya, {
    given_by_name: 'diyafather person',
    given_by_relationship: 'Father',
    guardian_user_id: extra.diyafather,
    evidence_ref: 'Consent forms 2026, Grade 9 file',
    notice_version: '2026-04',
  });
  const events = [...(await audits('consent.granted', id.asha)), ...(await audits('consent.granted', id.diya))].filter(
    (e) => e.after.purpose === REC,
  );
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => e.after.bulk === body.idempotencyKey && e.before.state === 'none'));

  // The same submit again records nothing more and audits nothing more.
  const again = await bulk('principal', ids, body);
  assert.equal(again.status, 201);
  assert.equal(again.body.recorded, 0);
  assert.equal(again.body.replayed, 2);
  assert.equal((await recordsOf(id.diya, REC)).length, 1);
  assert.equal((await audits('consent.granted', id.diya)).filter((e) => e.after.purpose === REC).length, 1);

  // A new submit for the same pupils: they are already granted.
  const twice = await bulk('principal', [id.asha, id.diya]);
  assert.deepEqual(twice.body.skipped.map((s) => s.reason), ['already_granted', 'already_granted']);
  assert.equal(twice.body.recorded, 0);

  const after = await register('principal');
  assert.deepEqual(after.body.counts, { granted: 2, withdrawn: 0, none: 2 });
});

test('a bulk grant refuses the future, a key reused for another purpose, and a reader; skips a later record', async () => {
  assert.equal((await bulk('principal', [id.chen], { decidedAt: new Date(Date.now() + 86400000).toISOString() })).status, 422);
  const reused = key();
  assert.equal((await bulk('principal', [id.asha], { idempotencyKey: reused, purpose: 'photo_publication' })).status, 201);
  assert.equal((await bulk('principal', [id.asha], { idempotencyKey: reused })).status, 409);
  assert.equal((await bulk('teacher', [id.ben])).status, 403, 'consent R does not record');
  assert.equal((await bulk('office', [id.ben])).status, 403);
  assert.equal((await bulk('principal', [])).status, 400);
  assert.equal((await bulk('principal', [id.ben, id.ben])).status, 400, 'a pupil once per submit');

  // Asha's mother withdraws today; a stack of forms signed three days ago cannot undo that.
  await withdraw(id.asha, 'principal', { purpose: REC });
  const late = await bulk('principal', [id.asha], { decidedAt: ago(3) });
  assert.deepEqual(late.body.skipped.map((s) => s.reason), ['later_record']);
  assert.equal((await recordsOf(id.asha, REC)).at(-1).decision, 'withdrawn');
});

test('another school cannot record or read consent for these pupils in bulk', async () => {
  const rival = await bulk('rival', [id.chen, id.ben]);
  assert.equal(rival.status, 201);
  assert.equal(rival.body.recorded, 0);
  assert.deepEqual(rival.body.skipped.map((s) => [s.reason, s.fullName]), [
    ['not_found', null],
    ['not_found', null],
  ]);
  assert.equal((await recordsOf(id.chen, REC)).length, 0);
  const theirs = await call('GET', 'consent/register', 'rival', { query: { purpose: REC } });
  assert.deepEqual(theirs.body.items.map((i) => i.studentId), [id.rival.pupil]);
  assert.deepEqual(theirs.body.sections.map((s) => s.label), ['No section']);
});

// -------------------------------------------------------------- cross-tenant

test('another school’s pupil’s consent is invisible, through the routes, the API role and the AI role', async () => {
  // Through the routes: the rival principal holds consent W in their own school.
  assert.ok([403, 404].includes((await call('GET', `consent/pupils/${id.asha}`, 'rival')).status));
  assert.ok([403, 404].includes((await grant(id.asha, 'rival')).status));
  assert.ok([403, 404].includes((await withdraw(id.asha, 'rival')).status));
  const gaps = await call('GET', 'consent/gaps', 'rival', { query: { purpose: AI } });
  assert.equal(gaps.status, 200);
  assert.deepEqual(
    gaps.body.items.map((i) => i.studentId),
    [id.rival.pupil],
  );

  // Through the API's role: zero rows, whichever pupil is asked about.
  assert.equal((await asApp(id.rival.tenant, 'SELECT * FROM pupil_consent')).length, 0);
  assert.equal((await asApp(id.rival.tenant, 'SELECT * FROM pupil_consent_current')).length, 0);
  assert.ok((await asApp(id.tenant, 'SELECT * FROM pupil_consent')).length > 0, 'the walk walked something');
  // ...and it cannot write a record into the other school.
  await assert.rejects(
    asApp(
      id.rival.tenant,
      `INSERT INTO pupil_consent (tenant_id, branch_id, student_id, purpose, decision, given_by_name,
                                  given_by_relationship, method, evidence_ref, notice_version, decided_at,
                                  recorded_by_user_id, recorded_by_label, idempotency_key)
       VALUES ($1, $2, $3, 'ai_answer_sheet_reading', 'granted', 'X', 'Y', 'other', 'r', 'v', now(), $4, 'r', 'k')`,
      [id.tenant, id.branch, id.asha, id.user.principal],
    ),
    /row-level security/,
  );

  // Through the AI role: Asha's consent in her own school does not let a read
  // filed into the rival school name her.
  await assert.rejects(propose(id.rival.tenant, id.asha), /No parental consent/);
});
