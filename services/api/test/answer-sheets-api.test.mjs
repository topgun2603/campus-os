import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@campus-os/migrate';

/**
 * Scanned answer sheets, Claude's reads of them, and the teacher's review
 * (S4-AI-05), over HTTP.
 *
 * The AI gateway is a stand-in speaking its contract (services/ai
 * contract.py): it files the read the way the real one does - as
 * ai_school_ai, into one school, through the database's own triggers, the
 * consent trigger among them. Claude, the add-on gate and the model's
 * failures are proved in services/ai/tests/test_sheets.py; here the stand-in
 * answers with the gateway's refusals in its words. What this proves is the
 * API's half:
 *
 *   **The scan is the school's.** Uploaded by somebody who marks the pupil,
 *   stored under the school's key, served only to whoever reaches the pupil,
 *   invisible to another school - by route and by row level security.
 *
 *   **Reading asks consent first.** A pupil without it is skipped with the
 *   reason and their bytes never leave; the add-on off and the cap reached
 *   refuse the request in the gateway's words; a malformed read files nothing.
 *
 *   **Review, then confirm, once.** Flagged reads lead the queue; the confirm
 *   route refuses a read whose flags the teacher has not answered or whose
 *   disputed total they have not confirmed; the mark entered is the corrected
 *   sum, audited in the transaction; a second confirm writes nothing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_sheets_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const GATEWAY_TOKEN = 'gateway-token-for-the-sheet-tests';
const SEAL = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const PEOPLE = ['principal', 'maths', 'science'];

let owner;
let appDb;
let app;
let base;
let gateway;
let storageDir;
const token = {};
const id = {};

/**
 * The stand-in gateway. `answer(body)` returns either a read to file -
 * {questions, writtenTotal} - or {status, body} to refuse with.
 */
const stub = { answer: null, seen: [] };

test.before(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'ai-school-sheets-'));
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', async () => {
      const body = JSON.parse(raw || '{}');
      stub.seen.push({ path: req.url, body });
      const reply = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.headers.authorization !== `Bearer ${GATEWAY_TOKEN}`) return reply(401, { error: 'unauthorised' });
      try {
        const said = stub.answer(body);
        if (said.status) return reply(said.status, said.body);
        const { proposal, created } = await file(body, said);
        return reply(created ? 201 : 200, { proposal, confirmRequired: true });
      } catch (error) {
        if (error.code === '23514') return reply(422, { error: 'refused', message: error.message });
        return reply(500, { error: 'internal', message: String(error) });
      }
    });
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${gateway.address().port}`;
  process.env.AI_SERVICE_TOKEN = GATEWAY_TOKEN;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.school = await buildSchool('sheets-a', 'a.example');
  id.rival = await buildSchool('sheets-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('sheets-a', `${who}@a.example`);
  token.rival = await signIn('sheets-b', 'principal@b.example');
});

test.after(async () => {
  await app?.close();
  await new Promise((resolve) => (gateway ? gateway.close(resolve) : resolve()));
  await appDb?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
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
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body, raw: response };
};
const readSheets = (paperId, who, body = {}) => call('POST', `exams/papers/${paperId}/scans/read`, who, body);
const queue = (paperId, who) => call('GET', `exams/papers/${paperId}/scans/review`, who);
const confirm = (proposalId, who, body = {}) => call('PATCH', `ai/proposals/${proposalId}/confirm`, who, body);

const PAGE = await sharp({ create: { width: 40, height: 56, channels: 3, background: '#fff' } }).png().toBuffer();

async function upload(paperId, studentId, who, bytes = PAGE) {
  const form = new FormData();
  form.append('studentId', studentId);
  form.append('file', new Blob([bytes], { type: 'image/png' }), 'sheet.png');
  const response = await fetch(`${base}/v1/exams/papers/${paperId}/scans`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** The read the stand-in files: per question, a mark and a confidence. */
const sheetRead = (marks, { confidence = {}, writtenTotal = null } = {}) => ({ marks, confidence, writtenTotal });

/** Files a read as the AI service does: as ai_school_ai, into one school, with the gateway's payload. */
async function file(body, read) {
  const floor = 0.85;
  const questions = body.questions.map((q, i) => {
    const marks = read.marks[i] ?? null;
    const confidence = read.confidence[q.number] ?? 0.97;
    return {
      number: q.number,
      maxMarks: q.maxMarks,
      marks,
      confidence,
      region: { page: 1, x: 0.8, y: 0.1 * (i + 1), width: 0.1, height: 0.05 },
      needsReview: marks === null || confidence < floor,
    };
  });
  const complete = questions.every((q) => q.marks !== null);
  const readTotal = complete ? questions.reduce((a, q) => a + q.marks, 0) : null;
  const mismatch = complete && read.writtenTotal !== null && read.writtenTotal !== readTotal;
  const flagged = questions.filter((q) => q.needsReview).map((q) => q.number);
  const needed = flagged.length > 0 || mismatch;
  const payload = {
    studentId: body.studentId,
    scanId: body.scanId,
    questions,
    readTotal,
    writtenTotal: read.writtenTotal,
    totalMismatch: mismatch,
    review: { needed, questions: flagged, reasons: flagged.map((n) => `Question ${n}: unsure.`) },
    confidenceFloor: floor,
    reads: [{ escalation: 0, model: 'claude-haiku-5-5', inputTokens: 2000, outputTokens: 300 }],
    ...(needed ? {} : { marks: readTotal }),
  };
  const columns = `id, tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, confidence,
                   model, status, requested_by, request_id, idempotency_key, supersedes_id, created_at,
                   input_tokens, output_tokens, cost_usd`;
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE ai_school_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [body.tenantId]);
    let { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                confidence, model, requested_by, idempotency_key, supersedes_id,
                                input_tokens, output_tokens, cost_usd)
       VALUES ($1, $2, 'ocr', 'exam_paper', $3, $4, $5, $6, 'anthropic/claude-haiku-5-5', $7, $8, $9,
               2000, 300, 0.00035)
       ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING ${columns}`,
      [
        body.tenantId,
        body.branchId,
        body.paperId,
        JSON.stringify(payload),
        JSON.stringify(
          questions.map((q) => ({ signal: 'ocr_region', detail: `Question ${q.number}.`, weight: q.confidence })),
        ),
        Math.min(...questions.map((q) => q.confidence)),
        body.requestedBy,
        body.idempotencyKey ?? null,
        body.supersedes ?? null,
      ],
    );
    const created = rows.length > 0;
    if (!created) {
      ({ rows } = await owner.query(`SELECT ${columns} FROM ai_proposal WHERE idempotency_key = $1`, [
        body.idempotencyKey,
      ]));
    }
    await owner.query('COMMIT');
    const r = rows[0];
    return {
      created,
      proposal: {
        id: r.id,
        tenantId: r.tenant_id,
        branchId: r.branch_id,
        kind: r.kind,
        entityType: r.entity_type,
        entityId: r.entity_id,
        payload: r.payload,
        evidence: r.evidence,
        confidence: Number(r.confidence),
        model: r.model,
        status: r.status,
        requestedBy: r.requested_by,
        requestId: r.request_id,
        idempotencyKey: r.idempotency_key,
        supersedesId: r.supersedes_id,
        createdAt: r.created_at.toISOString(),
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        costUsd: Number(r.cost_usd),
      },
    };
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/**
 * One school: Grade 9, sections A and B, Mathematics.
 *
 *   principal  exams_grading A, no narrowing
 *   maths      exams_grading W, own_sections; teaches 9-A Mathematics
 *   science    exams_grading W, own_sections; teaches nothing in Grade 9
 *
 * Pupils asha, ben, chen, dev, esha in 9-A with consent to AI reading;
 * nita in 9-A without it; vik in 9-A whose guardian withdrew it; omar in 9-B.
 * Fresh papers come from paper(): out of 10, questions of 3, 3 and 4 marks,
 * signed off, the mark sheet open.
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
  s.maths = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
      [s.tenant, s.branch],
    )
  ).id;
  await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.class,
    s.maths,
  ]);

  let n = 0;
  for (const [key, letter] of [
    ['asha', 'A'], ['ben', 'A'], ['chen', 'A'], ['dev', 'A'], ['esha', 'A'],
    ['nita', 'A'], ['vik', 'A'], ['omar', 'B'],
  ]) {
    n += 1;
    s.students[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [s.tenant, s.branch, `ADM-${n}`, `${key} pupil`, s.section[letter]],
      )
    ).id;
  }
  const consent = (studentId, decision, daysAgo, key) =>
    owner.query(
      `INSERT INTO pupil_consent
         (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship,
          method, evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label,
          idempotency_key)
       VALUES ($1, $2, $3, 'ai_answer_sheet_reading', $4, 'A guardian', 'Mother', 'signed_form',
               'Admission form', '2026-04', now() - ($5 || ' days')::interval, $6, 'principal person', $7)`,
      [s.tenant, s.branch, studentId, decision, String(daysAgo), s.people.principal, key],
    );
  for (const key of ['asha', 'ben', 'chen', 'dev', 'esha', 'vik', 'omar']) {
    await consent(s.students[key], 'granted', 2, `grant-${key}`);
  }
  await consent(s.students.vik, 'withdrawn', 1, 'withdraw-vik');

  const mathsStaff = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
       VALUES ($1, $2, 'EMP-M', 'maths person', '2019-06-01', 'teaching', $3) RETURNING id`,
      [s.tenant, s.branch, s.people.maths],
    )
  ).id;
  const period = (
    await q(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
      [s.tenant, s.branch],
    )
  ).id;
  await owner.query(
    `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
     VALUES ($1, $2, $3, $4, 1, $5, $6)`,
    [s.tenant, s.branch, s.section.A, period, s.maths, mathsStaff],
  );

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
  const principal = await role('principal', { exams_grading: 'A' });
  const teacher = await role('class_teacher', { exams_grading: 'W' });
  const grant = (who, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      s.tenant,
      s.people[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', principal, null, null);
  await grant('maths', teacher, s.branch, { own_sections: true });
  await grant('science', teacher, s.branch, { own_sections: true });

  s.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
      [s.tenant, s.class],
    )
  ).id;
  return s;
}

let sets = 0;
/** A fresh signed-off paper out of 10 (questions of 3, 3 and 4), its mark sheet open. */
async function paper(s) {
  sets += 1;
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  // An exam each, so one pupil's mark in one test is not another test's.
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', $3, '2026-09-18', '2026-09-26') RETURNING id`,
      [s.tenant, s.class, `Test ${sets}`],
    )
  ).id;
  const p = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, 10, 60) RETURNING id`,
      [s.tenant, exam, s.maths],
    )
  ).id;
  for (const [ordinal, marks] of [[1, 3], [2, 3], [3, 4]]) {
    await owner.query(
      `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
       VALUES ($1, $2, $3, 'A question', 'key', $4, 'teacher_written')`,
      [s.tenant, p, ordinal, marks],
    );
  }
  await owner.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [p]);
  await owner.query(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'HOD', signed_off_at = now(),
            sealed_until = $2 WHERE id = $1`,
    [p, SEAL],
  );
  await owner.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [s.tenant, p]);
  return p;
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

/** Reads as the API's role, inside a school. */
async function asApp(tenantId, sql, params = []) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const { rows } = await appDb.query(sql, params);
    await appDb.query('COMMIT');
    return rows;
  } catch (error) {
    await appDb.query('ROLLBACK');
    throw error;
  }
}

const marksOf = (s, paperId, studentId) =>
  inSchool(s, 'SELECT marks_awarded, ai_proposal_id FROM exam_mark WHERE paper_id = $1 AND student_id = $2', [
    paperId,
    studentId,
  ]);

// ----------------------------------------------------------------- the scan

test('a teacher scans a sheet for a pupil they mark, and the scan is the school’s alone', async () => {
  const s = id.school;
  const p = await paper(s);
  const up = await upload(p, s.students.asha, 'maths');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal(up.body.studentId, s.students.asha);
  assert.equal(up.body.kind, 'photo');
  assert.equal(up.body.imageUrl, `/v1/exams/scans/${up.body.id}/image`);

  const [row] = await inSchool(s, 'SELECT object_key FROM answer_sheet_scan WHERE id = $1', [up.body.id]);
  assert.ok(row.object_key.startsWith(`${s.tenant}/answer_sheet/`));
  const [event] = await inSchool(s, "SELECT summary FROM audit_event WHERE action = 'answer_sheet_scan.uploaded' AND entity_id = $1", [
    up.body.id,
  ]);
  assert.ok(event && !event.summary.includes('asha'), 'audited, without the pupil’s name');

  const image = await call('GET', `exams/scans/${up.body.id}/image`, 'maths');
  assert.equal(image.status, 200);
  assert.equal(image.raw.headers.get('cache-control'), 'private, no-store');

  // A teacher who does not mark this pupil, and another school, see nothing.
  assert.equal((await call('GET', `exams/scans/${up.body.id}/image`, 'science')).status, 404);
  assert.equal((await call('GET', `exams/scans/${up.body.id}/image`, 'rival')).status, 404);
  // Not by route, and not by row: another school's transaction reads zero rows.
  assert.equal((await asApp(id.rival.tenant, 'SELECT id FROM answer_sheet_scan')).length, 0);
  assert.equal((await asApp(s.tenant, 'SELECT id FROM answer_sheet_scan WHERE id = $1', [up.body.id])).length, 1);
  // Nor can another school scan onto this paper, or anybody mark a pupil out of reach.
  assert.notEqual((await upload(p, s.students.asha, 'rival')).status, 201);
  assert.equal((await upload(p, s.students.omar, 'maths')).status, 403);
  assert.equal((await upload(p, id.rival.students.asha, 'maths')).status, 403);
});

test('a file that is not a picture or a PDF is refused', async () => {
  const s = id.school;
  const p = await paper(s);
  const bad = await upload(p, s.students.ben, 'maths', Buffer.from('<html>not a sheet</html>'));
  assert.equal(bad.status, 415);
});

// --------------------------------------------------------------- the reads

test('reading asks consent first: a pupil without it is skipped and their bytes never leave', async () => {
  const s = id.school;
  const p = await paper(s);
  for (const key of ['asha', 'nita', 'vik']) assert.equal((await upload(p, s.students[key], 'maths')).status, 201);
  stub.seen.length = 0;
  stub.answer = () => sheetRead([3, 2.5, 4], { writtenTotal: 9.5 });

  const r = await readSheets(p, 'maths');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.read.map((x) => x.studentId), [s.students.asha]);
  const skipped = Object.fromEntries(r.body.skipped.map((x) => [x.studentId, x.code]));
  assert.equal(skipped[s.students.nita], 'consent_missing');
  assert.equal(skipped[s.students.vik], 'consent_withdrawn');
  // Only the consented pupil's sheet went to the gateway, with its bytes and the paper's questions.
  assert.deepEqual(stub.seen.map((x) => x.body.studentId), [s.students.asha]);
  const sent = stub.seen[0].body;
  assert.equal(sent.image.mediaType, 'image/png');
  assert.ok(Buffer.from(sent.image.data, 'base64').length > 0);
  assert.deepEqual(sent.questions, [
    { number: '1', maxMarks: 3 },
    { number: '2', maxMarks: 3 },
    { number: '3', maxMarks: 4 },
  ]);
  const read = r.body.read[0];
  assert.equal(read.needsReview, false);
  assert.equal(read.costUsd, 0.00035);
  assert.equal(read.questions[0].region.page, 1);

  // A retried batch reads nothing again: the read is open.
  stub.seen.length = 0;
  const again = await readSheets(p, 'maths');
  assert.equal(again.body.read.length, 0);
  assert.equal(stub.seen.length, 0);
});

test('the database refuses a read of a pupil without consent even if the API were bypassed', async () => {
  const s = id.school;
  const p = await paper(s);
  const up = await upload(p, s.students.nita, 'maths');
  stub.answer = () => sheetRead([3, 3, 4]);
  await assert.rejects(
    () =>
      file(
        {
          tenantId: s.tenant,
          branchId: s.branch,
          paperId: p,
          studentId: s.students.nita,
          scanId: up.body.id,
          questions: [{ number: '1', maxMarks: 3 }, { number: '2', maxMarks: 3 }, { number: '3', maxMarks: 4 }],
          requestedBy: s.people.maths,
        },
        sheetRead([3, 3, 4]),
      ),
    /consent/,
  );
});

test('the add-on off and the cap reached refuse the request in the gateway’s words', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.ben, 'maths');
  for (const code of ['addon_disabled', 'addon_cap_reached']) {
    stub.answer = () => ({ status: 403, body: { error: code, message: `Refused: ${code}.` } });
    const r = await readSheets(p, 'maths');
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, code);
    assert.equal(r.body.message, `Refused: ${code}.`);
  }
  assert.equal((await inSchool(s, "SELECT id FROM ai_proposal WHERE kind = 'ocr' AND entity_id = $1", [p])).length, 0);
});

test('a malformed model answer files nothing and the pupil is skipped with the reason', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.chen, 'maths');
  stub.answer = () => ({
    status: 502,
    body: { error: 'invalid_model_output', message: 'The model read a question that is not on this paper.' },
  });
  const r = await readSheets(p, 'maths');
  assert.equal(r.status, 200);
  assert.equal(r.body.read.length, 0);
  assert.deepEqual(
    r.body.skipped.map((x) => x.code),
    ['invalid_model_output'],
  );
  assert.equal((await inSchool(s, "SELECT id FROM ai_proposal WHERE kind = 'ocr' AND entity_id = $1", [p])).length, 0);
});

// ------------------------------------------------------ review, then confirm

test('low-confidence reads lead the queue and cannot be confirmed until each flag is answered', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.dev, 'maths');
  await upload(p, s.students.esha, 'maths');
  stub.answer = (body) =>
    body.studentId === s.students.dev
      ? sheetRead([3, 1.5, 4], { confidence: { 2: 0.41 }, writtenTotal: 8.5 })
      : sheetRead([2, 2, 2], { writtenTotal: 6 });
  const r = await readSheets(p, 'maths');
  assert.equal(r.body.read.length, 2);

  const q = await queue(p, 'maths');
  assert.equal(q.status, 200);
  assert.equal(q.body.open, 2);
  assert.equal(q.body.needsReview, 1);
  assert.equal(q.body.items[0].studentId, s.students.dev, 'the flagged read first');
  assert.equal(q.body.items[0].studentName, 'dev pupil');
  assert.deepEqual(q.body.items[0].questions.map((x) => x.needsReview), [false, true, false]);
  const flagged = q.body.items[0].proposalId;

  // Confirming without answering question 2 decides nothing.
  const blind = await confirm(flagged, 'maths');
  assert.equal(blind.status, 422);
  assert.match(blind.body.message, /Question\(s\) 2 were flagged/);
  assert.equal((await marksOf(s, p, s.students.dev)).length, 0);
  // Nor does a correction that is not a mark, or above the question's maximum.
  assert.equal((await confirm(flagged, 'maths', { corrections: [{ question: '2', marks: 3.5 }] })).status, 422);
  assert.equal((await confirm(flagged, 'maths', { corrections: [{ question: '9', marks: 1 }] })).status, 422);

  // The teacher reads 2 on the scan, corrects, and confirms.
  const done = await confirm(flagged, 'maths', { corrections: [{ question: '2', marks: 2 }], note: 'Checked.' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'accepted');
  assert.equal(done.body.applied.detail.marks, 9);
  assert.equal(done.body.applied.detail.corrected, 1);
  assert.deepEqual(done.body.applied.detail.questions[1], {
    number: '2',
    read: 1.5,
    confirmed: 2,
    corrected: true,
    flagged: true,
  });
  const [mark] = await marksOf(s, p, s.students.dev);
  assert.equal(Number(mark.marks_awarded), 9);
  assert.equal(mark.ai_proposal_id, flagged);
  const events = await inSchool(s, "SELECT action FROM audit_event WHERE entity_id = $1 AND action = 'ai_proposal.accepted'", [
    flagged,
  ]);
  assert.equal(events.length, 1, 'the decision is audited in its transaction');

  // A sure read confirms as read.
  const sure = q.body.items[1].proposalId;
  const plain = await confirm(sure, 'maths');
  assert.equal(plain.status, 200, JSON.stringify(plain.body));
  assert.equal(Number((await marksOf(s, p, s.students.esha))[0].marks_awarded), 6);
});

test('a total mismatch is flagged and must be confirmed against the questions', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.ben, 'maths');
  stub.answer = () => sheetRead([3, 3, 3], { writtenTotal: 10 });
  const r = await readSheets(p, 'maths');
  const read = r.body.read[0];
  assert.equal(read.totalMismatch, true);
  assert.equal(read.needsReview, true);

  const silent = await confirm(read.proposalId, 'maths');
  assert.equal(silent.status, 422);
  assert.match(silent.body.message, /did not match/);
  const wrong = await confirm(read.proposalId, 'maths', { total: 10 });
  assert.equal(wrong.status, 422);
  assert.match(wrong.body.message, /come to 9, not 10/);
  // The sheet said 10 because question 3 is 4: the teacher corrects it and confirms 10.
  const ok = await confirm(read.proposalId, 'maths', { corrections: [{ question: '3', marks: 4 }], total: 10 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(Number((await marksOf(s, p, s.students.ben))[0].marks_awarded), 10);
});

test('a second confirm writes nothing twice, and nobody else can decide it again', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.chen, 'maths');
  stub.answer = () => sheetRead([1, 2, 3], { writtenTotal: 6 });
  const read = (await readSheets(p, 'maths')).body.read[0];
  const first = await confirm(read.proposalId, 'maths');
  assert.equal(first.status, 200);
  const again = await confirm(read.proposalId, 'maths');
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal((await marksOf(s, p, s.students.chen)).length, 1);
  const byOther = await confirm(read.proposalId, 'principal');
  assert.equal(byOther.status, 409);
  const events = await inSchool(s, "SELECT 1 FROM audit_event WHERE entity_id = $1 AND action = 'ai_proposal.accepted'", [
    read.proposalId,
  ]);
  assert.equal(events.length, 1);
});

test('another school sees no queue, no read and no scan of this one', async () => {
  const s = id.school;
  const p = await paper(s);
  await upload(p, s.students.esha, 'maths');
  stub.answer = () => sheetRead([3, 3, 4], { confidence: { 1: 0.2 } });
  const read = (await readSheets(p, 'maths')).body.read[0];

  assert.equal((await queue(p, 'rival')).status, 403);
  assert.equal((await readSheets(p, 'rival')).status, 403);
  assert.equal((await confirm(read.proposalId, 'rival', { corrections: [{ question: '1', marks: 3 }] })).status, 404);
  assert.equal(
    (await asApp(id.rival.tenant, "SELECT id FROM ai_proposal WHERE kind = 'ocr' AND id = $1", [read.proposalId])).length,
    0,
  );
  // And a teacher of this school who does not mark the pupil sees an empty queue.
  const theirs = await queue(p, 'science');
  assert.ok(theirs.status === 403 || theirs.body.items.length === 0);
});
