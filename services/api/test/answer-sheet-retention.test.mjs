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
 * Scanned answer sheets are purged when their retention ends (S4-API-20).
 *
 * The harness is S4-AI-05's (answer-sheets-api.test.mjs): a stand-in gateway
 * that files reads as campus_os_ai through the database's own triggers, and
 * the real API for uploads, reads, confirms and consent. The sweep is the
 * API's own AnswerSheetRetention, run with a clock moved past the period.
 *
 *   **Expired goes, pending stays.** A scan whose read was decided more than
 *   180 days ago is purged - bytes, row and the model's raw read - with a
 *   tombstone and one audit event per school; a scan whose read still waits
 *   for a teacher is kept, and the database refuses its deletion anyway.
 *
 *   **Withdrawal purges at once.** Withdrawing consent to AI reading through
 *   the consent route takes the pupil's scans with it, no clock involved.
 *
 *   **What is kept is kept.** The confirmed mark, the decision on the read and
 *   the audit trail survive; another school's scans are untouched.
 *
 *   **Safe to repeat, safe to crash.** A second sweep is a no-op; a sweep that
 *   died after removing bytes but before committing is finished by the next;
 *   a file store that fails leaves the row for the next sweep.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_purge_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const GATEWAY_TOKEN = 'gateway-token-for-the-purge-tests';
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
  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-purge-'));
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

  id.school = await buildSchool('purge-a', 'a.example');
  id.rival = await buildSchool('purge-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('purge-a', `${who}@a.example`);
  token.rival = await signIn('purge-b', 'principal@b.example');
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

/** Files a read as the AI service does: as campus_os_ai, into one school, with the gateway's payload. */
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
    await owner.query('SET LOCAL ROLE campus_os_ai');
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
  const principal = await role('principal', { exams_grading: 'A', consent: 'W' });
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

// ------------------------------------------------------------------ helpers

const DAY = 86400000;
/** A clock past the 180-day period for anything decided today. */
const LATER = () => new Date(Date.now() + 181 * DAY);

async function retention({ files, db } = {}) {
  const { AnswerSheetRetention } = await import('../dist/exams/answer-sheet-retention.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { FileStore } = await import('../dist/storage/index.js');
  return new AnswerSheetRetention(db ?? new DatabaseService(), files ?? app.get(FileStore));
}

async function store() {
  const { FileStore } = await import('../dist/storage/index.js');
  return app.get(FileStore);
}

/** A file store whose remove() fails for the keys named, and works for the rest. */
async function failingFor(keys) {
  const real = await store();
  return {
    put: (...a) => real.put(...a),
    open: (...a) => real.open(...a),
    remove: async (key) => {
      if (keys.has(key)) throw new Error('The store is down');
      return real.remove(key);
    },
  };
}

const exists = async (key) => {
  const object = await (await store()).open(key);
  if (!object) return false;
  object.body.destroy?.();
  return true;
};

/** Upload a sheet for a pupil on a fresh paper; returns { paper, scan, key }. */
async function scanned(s, pupil, who = 'maths') {
  const p = await paper(s);
  const up = await upload(p, s.students[pupil], who);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const [row] = await inSchool(s, 'SELECT object_key FROM answer_sheet_scan WHERE id = $1', [up.body.id]);
  return { paper: p, scan: up.body.id, key: row.object_key };
}

/** Claude reads it: a clean read, 3 + 3 + 4. */
async function read(paperId) {
  stub.answer = () => sheetRead([3, 3, 4]);
  const r = await readSheets(paperId, 'maths');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.read.length, 1, JSON.stringify(r.body));
  return r.body.read[0].proposalId;
}

/** Scanned, read and confirmed into a mark. */
async function settled(s, pupil) {
  const sheet = await scanned(s, pupil);
  sheet.proposal = await read(sheet.paper);
  const done = await confirm(sheet.proposal, 'maths');
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return sheet;
}

const scanRow = async (s, scanId) =>
  (await inSchool(s, 'SELECT id FROM answer_sheet_scan WHERE id = $1', [scanId]))[0];
const tombstone = async (s, scanId) =>
  (await inSchool(s, 'SELECT * FROM answer_sheet_scan_purge WHERE scan_id = $1', [scanId]))[0];
const proposalOf = async (s, proposalId) =>
  (
    await inSchool(s, 'SELECT status, payload, evidence, applied, confirmed_by FROM ai_proposal WHERE id = $1', [
      proposalId,
    ])
  )[0];
const purgeEvents = (s) =>
  inSchool(s, "SELECT after FROM audit_event WHERE action = 'answer_sheet_scan.purged' ORDER BY occurred_at, id");

// -------------------------------------------------------------------- tests

test('a scan whose read was decided more than 180 days ago is purged: bytes, row and raw read', async () => {
  const s = id.school;
  const sheet = await settled(s, 'asha');
  const job = await retention();

  // Not yet: the period runs from the decision, which was today.
  assert.equal((await job.sweepSchool(s.tenant)).purged, 0);
  assert.ok(await scanRow(s, sheet.scan));

  const before = (await purgeEvents(s)).length;
  const done = await job.sweepSchool(s.tenant, { asOf: LATER() });
  assert.deepEqual(done, { purged: 1, failed: 0 });

  assert.equal(await scanRow(s, sheet.scan), undefined);
  assert.equal(await exists(sheet.key), false);

  const t = await tombstone(s, sheet.scan);
  assert.equal(t.reason, 'retention');
  assert.equal(t.student_id, s.students.asha);
  assert.equal(t.paper_id, sheet.paper);
  assert.ok(t.purged_at instanceof Date);
  assert.ok(t.settled_at instanceof Date);

  const p = await proposalOf(s, sheet.proposal);
  assert.deepEqual(p.payload, { studentId: s.students.asha, scanId: sheet.scan, purged: true });
  assert.equal(p.evidence.length, 1);
  assert.equal(p.evidence[0].signal, 'ocr_purged');

  // One audit event for the sweep, naming the scan and never the pupil's name.
  const events = await purgeEvents(s);
  assert.equal(events.length, before + 1);
  const last = events.at(-1).after;
  assert.deepEqual(
    last.scans.map((x) => x.scanId),
    [sheet.scan],
  );
  assert.equal(last.scans[0].reason, 'retention');
  assert.equal(JSON.stringify(last).includes('asha pupil'), false);
});

test('the confirmed mark, the decision on the read and the audit trail survive the purge', async () => {
  const s = id.school;
  const sheet = await settled(s, 'esha');
  const [mark] = await marksOf(s, sheet.paper, s.students.esha);
  assert.equal(Number(mark.marks_awarded), 10);
  const trail = async () =>
    (
      await inSchool(s, 'SELECT id FROM audit_event WHERE entity_id = ANY($1) ORDER BY id', [[sheet.scan, sheet.proposal]])
    ).map((r) => r.id);
  const trailBefore = await trail();
  assert.ok(trailBefore.length >= 2);

  assert.equal((await (await retention()).sweepSchool(s.tenant, { asOf: LATER() })).purged, 1);

  const [after] = await marksOf(s, sheet.paper, s.students.esha);
  assert.equal(Number(after.marks_awarded), 10);
  assert.equal(after.ai_proposal_id, sheet.proposal);
  const p = await proposalOf(s, sheet.proposal);
  assert.equal(p.status, 'accepted');
  assert.equal(p.confirmed_by, s.people.maths);
  assert.equal(p.applied.entityType, 'exam_mark');
  assert.equal(p.applied.detail.marks, 10);
  assert.deepEqual(await trail(), trailBefore);
});

test('a scan whose read still waits for a teacher is kept, and the database refuses to delete it', async () => {
  const s = id.school;
  const sheet = await scanned(s, 'ben');
  sheet.proposal = await read(sheet.paper);

  const done = await (await retention()).sweepSchool(s.tenant, { asOf: new Date(Date.now() + 3650 * DAY) });
  assert.equal(done.failed, 0);
  assert.ok(await scanRow(s, sheet.scan));
  assert.equal(await exists(sheet.key), true);
  assert.equal(await tombstone(s, sheet.scan), undefined);
  assert.equal((await proposalOf(s, sheet.proposal)).payload.questions.length, 3);

  // Behind the sweep's query, the rules themselves.
  const [scan] = await inSchool(s, 'SELECT * FROM answer_sheet_scan WHERE id = $1', [sheet.scan]);
  await assert.rejects(
    asApp(
      s.tenant,
      `INSERT INTO answer_sheet_scan_purge (tenant_id, scan_id, branch_id, paper_id, student_id, reason, scanned_at)
       VALUES ($1, $2, $3, $4, $5, 'retention', $6)`,
      [s.tenant, scan.id, scan.branch_id, scan.paper_id, scan.student_id, scan.created_at],
    ),
    /still waiting for a teacher/,
  );
  await assert.rejects(asApp(s.tenant, 'DELETE FROM answer_sheet_scan WHERE id = $1', [sheet.scan]), /only by the purge/);
  // Nor may the API redact a read whose scan was not purged.
  await assert.rejects(
    asApp(
      s.tenant,
      'UPDATE ai_proposal SET payload = ai_proposal_read_redacted(payload), evidence = ai_proposal_purged_evidence() WHERE id = $1',
      [sheet.proposal],
    ),
    /cannot be edited/,
  );
  assert.ok(await scanRow(s, sheet.scan));
});

test('running the sweep again is a no-op: nothing purged, nothing audited', async () => {
  const s = id.school;
  const sheet = await settled(s, 'asha');
  const job = await retention();
  const asOf = LATER();
  assert.equal((await job.sweepSchool(s.tenant, { asOf })).purged, 1);
  const events = (await purgeEvents(s)).length;
  const count = async () => (await inSchool(s, 'SELECT count(*)::int AS n FROM answer_sheet_scan_purge'))[0].n;
  const stones = await count();

  assert.deepEqual(await job.sweepSchool(s.tenant, { asOf }), { purged: 0, failed: 0 });
  assert.equal((await purgeEvents(s)).length, events);
  assert.equal(await count(), stones);
  assert.equal((await tombstone(s, sheet.scan)).reason, 'retention');
});

test('a sweep that crashed after removing the bytes but before committing is finished by the next', async () => {
  const s = id.school;
  const one = await settled(s, 'asha');
  const two = await settled(s, 'ben');
  const { DatabaseService } = await import('../dist/database/index.js');
  // The process dies at COMMIT: every statement ran, every file was removed, nothing committed.
  class DiesBeforeCommit extends DatabaseService {
    mutateAsTenant(context, fn) {
      return this.withTenant(context.tenantId, async (client) => {
        await fn(client, () => undefined);
        throw new Error('killed');
      });
    }
  }
  await assert.rejects(
    (await retention({ db: new DiesBeforeCommit() })).sweepSchool(s.tenant, { asOf: LATER() }),
    /killed/,
  );
  for (const sheet of [one, two]) {
    assert.ok(await scanRow(s, sheet.scan), 'the row is back');
    assert.equal(await exists(sheet.key), false, 'the bytes are gone');
    assert.equal(await tombstone(s, sheet.scan), undefined);
    assert.ok((await proposalOf(s, sheet.proposal)).payload.questions);
  }

  const done = await (await retention()).sweepSchool(s.tenant, { asOf: LATER() });
  assert.deepEqual(done, { purged: 2, failed: 0 });
  for (const sheet of [one, two]) {
    assert.equal(await scanRow(s, sheet.scan), undefined);
    assert.equal((await tombstone(s, sheet.scan)).reason, 'retention');
    assert.equal((await proposalOf(s, sheet.proposal)).payload.purged, true);
  }
});

test('a file store that fails leaves that scan and its read whole for the next sweep; the rest still go', async () => {
  const s = id.school;
  const stuck = await settled(s, 'asha');
  const fine = await settled(s, 'esha');
  const broken = async () => retention({ files: await failingFor(new Set([stuck.key])) });

  assert.deepEqual(await (await broken()).sweepSchool(s.tenant, { asOf: LATER() }), { purged: 1, failed: 1 });
  assert.equal(await scanRow(s, fine.scan), undefined);
  assert.ok(await scanRow(s, stuck.scan));
  assert.equal(await exists(stuck.key), true);
  assert.equal(await tombstone(s, stuck.scan), undefined);
  assert.equal((await proposalOf(s, stuck.proposal)).payload.questions.length, 3);
  const last = (await purgeEvents(s)).at(-1).after;
  assert.deepEqual(
    last.scans.map((x) => x.scanId),
    [fine.scan],
  );
  assert.equal(last.failed, 1);

  // Everything failing: nothing changes, nothing is audited.
  const events = (await purgeEvents(s)).length;
  assert.deepEqual(await (await broken()).sweepSchool(s.tenant, { asOf: LATER() }), { purged: 0, failed: 1 });
  assert.equal((await purgeEvents(s)).length, events);

  // The store is back.
  assert.deepEqual(await (await retention()).sweepSchool(s.tenant, { asOf: LATER() }), { purged: 1, failed: 0 });
  assert.equal(await scanRow(s, stuck.scan), undefined);
  assert.equal(await exists(stuck.key), false);
});

test('another school’s scans are untouched by this school’s sweep, and its tombstones are invisible', async () => {
  const s = id.school;
  const r = id.rival;
  const theirs = await scanned(r, 'asha', 'rival');
  const ours = await scanned(s, 'asha');
  // Never read: due from the upload.
  assert.equal((await (await retention()).sweepSchool(s.tenant, { asOf: LATER() })).purged, 1);
  assert.equal(await scanRow(s, ours.scan), undefined);

  assert.ok(await scanRow(r, theirs.scan));
  assert.equal(await exists(theirs.key), true);
  assert.equal(await tombstone(r, theirs.scan), undefined);
  assert.equal((await asApp(r.tenant, 'SELECT 1 FROM answer_sheet_scan_purge WHERE scan_id = $1', [ours.scan])).length, 0);
  assert.equal((await asApp(r.tenant, 'SELECT count(*)::int AS n FROM answer_sheet_scan_purge'))[0].n, 0);

  // The all-schools sweep reaches it, under its own school.
  const all = await (await retention()).sweep({ asOf: LATER() });
  assert.equal(all.failedSchools, 0);
  assert.equal(await scanRow(r, theirs.scan), undefined);
  assert.equal((await tombstone(r, theirs.scan)).reason, 'retention');
});

test('withdrawing consent to AI reading purges the pupil’s scans at once, a pending read’s with them', async () => {
  const s = id.school;
  const decided = await settled(s, 'dev');
  const pending = await scanned(s, 'dev');
  pending.proposal = await read(pending.paper);
  const other = await settled(s, 'chen');

  const response = await fetch(`${base}/v1/consent/pupils/${s.students.dev}/withdrawals`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.principal}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      purpose: 'ai_answer_sheet_reading',
      givenByName: 'A guardian',
      relationship: 'Mother',
      method: 'phone',
      idempotencyKey: `withdraw-dev-${randomUUID()}`,
    }),
  });
  assert.equal(response.status, 201, await response.text());

  // No sweep has run: the withdrawal did it.
  for (const sheet of [decided, pending]) {
    assert.equal(await scanRow(s, sheet.scan), undefined);
    assert.equal(await exists(sheet.key), false);
    assert.equal((await tombstone(s, sheet.scan)).reason, 'consent_withdrawn');
    assert.equal((await proposalOf(s, sheet.proposal)).payload.purged, true);
  }
  assert.equal((await proposalOf(s, pending.proposal)).status, 'proposed');
  const q = await queue(pending.paper, 'maths');
  assert.equal(q.status, 200);
  assert.equal(q.body.items.length, 0);
  // The decided mark stays; another pupil's scan, inside its period, stays.
  assert.equal(Number((await marksOf(s, decided.paper, s.students.dev))[0].marks_awarded), 10);
  assert.ok(await scanRow(s, other.scan));
  const last = (await purgeEvents(s)).at(-1).after;
  assert.deepEqual(new Set(last.scans.map((x) => x.reason)), new Set(['consent_withdrawn']));

  // A withdrawal tombstone is refused for a pupil whose consent stands.
  const [scan] = await inSchool(s, 'SELECT * FROM answer_sheet_scan WHERE id = $1', [other.scan]);
  await assert.rejects(
    asApp(
      s.tenant,
      `INSERT INTO answer_sheet_scan_purge (tenant_id, scan_id, branch_id, paper_id, student_id, reason, scanned_at)
       VALUES ($1, $2, $3, $4, $5, 'consent_withdrawn', $6)`,
      [s.tenant, scan.id, scan.branch_id, scan.paper_id, scan.student_id, scan.created_at],
    ),
    /has not been withdrawn/,
  );
});

