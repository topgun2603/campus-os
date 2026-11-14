import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The AI reading of a pupil (S4-AI-11), over HTTP and through the nightly
 * run's own service methods.
 *
 * The AI gateway is a stand-in speaking its contract (contract.py
 * ReadingRequest / ReadingBatchRequest / ReadingCollectRequest) that files
 * each reading as campus_os_ai would - so 0297's consent trigger and RLS are
 * the real ones. Claude itself, and the batch at half price, are proved in
 * services/ai/tests/test_readings.py; no test here reaches a model.
 *
 *   **A reading writes an ai_proposal and nothing else.** No mark, no
 *   attendance row, no student row moves.
 *   **Only pupils with something new are read overnight**, with consent in
 *   force, at a school with the add-on, up to the school's nightly cap - and
 *   all of a school's night in one batch.
 *   **Who may read it**: whoever reads the pupil's marks, as staff. A
 *   parent who reads their child's marks does not read a draft.
 *   **Another school reads zero rows.**
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_readings_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const GATEWAY_TOKEN = 'gateway-token-for-the-reading-tests';
const PEOPLE = ['principal', 'teacherA', 'teacherB', 'parent', 'office'];

let owner;
let appDb;
let app;
let base;
let gateway;
let readings;
const token = {};
const id = {};

/** What the stand-in gateway was sent, and how it answers. */
const stub = { seen: [], batches: [], collect: 'ended', batchRefusal: null, n: 0 };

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

  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', async () => {
      const reply = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.headers.authorization !== `Bearer ${GATEWAY_TOKEN}`) return reply(401, { error: 'unauthorised' });
      const body = JSON.parse(raw || '{}');
      stub.seen.push({ url: req.url, body, raw });
      try {
        if (req.url === '/v1/readings/read') {
          const proposal = await file(body.tenantId, body, 'on_demand', body.requestedBy);
          return reply(201, { proposal, confirmRequired: true });
        }
        if (req.url === '/v1/readings/batch') {
          if (stub.batchRefusal) return reply(stub.batchRefusal.status, stub.batchRefusal.body);
          stub.batches.push(body);
          stub.n += 1;
          return reply(202, { batchId: `msgbatch_test_${stub.n}`, model: 'claude-sonnet-5-5', pupils: body.pupils.length });
        }
        if (req.url === '/v1/readings/batch/collect') {
          if (stub.collect === 'in_progress') return reply(200, { state: 'in_progress', outcomes: [], message: null });
          const outcomes = [];
          for (const p of body.pupils) {
            try {
              const proposal = await file(body.tenantId, p, 'nightly', null);
              outcomes.push({ studentId: p.studentId, proposalId: proposal.id, error: null, message: null });
            } catch (error) {
              outcomes.push({ studentId: p.studentId, proposalId: null, error: 'refused', message: String(error.message) });
            }
          }
          return reply(200, { state: 'ended', outcomes, message: null });
        }
        return reply(404, { error: 'not_found' });
      } catch (error) {
        return reply(422, { error: 'refused', message: String(error.message) });
      }
    });
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${gateway.address().port}`;
  process.env.AI_SERVICE_TOKEN = GATEWAY_TOKEN;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.school = await buildSchool('readings-a', 'a.example');
  id.rival = await buildSchool('readings-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const { PupilReadingsService } = await import('../dist/pupil-readings/pupil-readings.service.js');
  readings = app.get(PupilReadingsService);

  for (const who of PEOPLE) token[who] = await signIn('readings-a', `${who.toLowerCase()}@a.example`);
  token.rival = await signIn('readings-b', 'principal@b.example');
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

const call = async (method, path, who) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const list = (studentId, who) => call('GET', `students/${studentId}/ai-readings`, who);
const readNow = (studentId, who) => call('POST', `students/${studentId}/ai-readings`, who);

/** Files one reading as the AI service does: as campus_os_ai, into one school - consent trigger and all. */
async function file(tenantId, pupil, mode, requestedBy) {
  const first = pupil.facts.figures[0];
  const payload = {
    studentId: pupil.studentId,
    asOf: pupil.asOf,
    mode,
    language: 'en',
    summary: 'Attendance is steady.',
    strengths: [{ point: 'Comes to school.', figures: [first] }],
    concerns: [],
    nextSteps: [{ step: 'Keep it up.' }],
    facts: pupil.facts,
  };
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE campus_os_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const insert = (supersedes) =>
      owner.query(
        `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                  model, requested_by, idempotency_key, supersedes_id,
                                  input_tokens, output_tokens, cost_usd)
         VALUES ($1, $2, 'reading', 'student', $3, $4, $5, 'anthropic/claude-sonnet-5-5', $6, $7, $8,
                 1200, 800, $9)
         ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
         RETURNING *`,
        [
          tenantId,
          pupil.branchId,
          pupil.studentId,
          JSON.stringify(payload),
          JSON.stringify([{ signal: 'pupil_figure', detail: `${first.label}: ${first.value}` }]),
          requestedBy,
          pupil.idempotencyKey ?? null,
          supersedes ?? null,
          mode === 'nightly' ? 0.0052 : 0.0104,
        ],
      );
    const { rows } = await insert(pupil.supersedes);
    await owner.query('COMMIT');
    const r = rows[0];
    return {
      id: r.id,
      tenantId: r.tenant_id,
      branchId: r.branch_id,
      kind: r.kind,
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: r.payload,
      evidence: r.evidence,
      confidence: null,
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
    };
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

/**
 * One school: Grade 8, sections A and B.
 *
 *   principal  exams_grading R, the school
 *   teacherA   exams_grading R, own sections: class teacher of 8-A
 *   teacherB   exams_grading R, own sections: class teacher of 8-B
 *   parent     exams_grading R, own children: Asha's mother
 *   office     student_records R only: no marks
 *
 * Pupils in 8-A: asha (consent, attendance, an award), ria (consent, nothing
 * recorded), chen (consent, attendance), dev (consent, attendance), noc (no
 * consent, attendance), wd (consent then withdrawn, attendance). 8-B: five
 * more on the register, so the class figure is not withheld.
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
  const kid = async (key, sectionId) => {
    no += 1;
    s.kid[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [s.tenant, s.branch, `ADM-${no}`, `Pupil ${key}`, sectionId],
      )
    ).id;
  };
  for (const k of ['asha', 'ria', 'chen', 'dev', 'noc', 'wd']) await kid(k, s.sA);
  for (const k of ['b1', 'b2', 'b3', 'b4', 'b5']) await kid(k, s.sB);
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [s.tenant, s.kid.asha, s.people.parent],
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
  const grant = (who, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      s.tenant,
      s.people[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', await role('principal', { exams_grading: 'R', student_records: 'R' }), null, null);
  const teacher = await role('class_teacher', { exams_grading: 'R', student_records: 'R' });
  await grant('teacherA', teacher, s.branch, { own_sections: true });
  await grant('teacherB', teacher, s.branch, { own_sections: true });
  await grant('parent', await role('parent', { exams_grading: 'R' }), null, { own_children: true });
  await grant('office', await role('office', { student_records: 'R' }), null, null);

  // Today's register, as the owner would have stored it.
  for (const k of ['asha', 'chen', 'dev', 'noc', 'wd', 'b1', 'b2', 'b3', 'b4', 'b5']) {
    await mark(s, k, k === 'dev' ? 'absent' : 'present');
  }
  for (const k of ['asha', 'ria', 'chen', 'dev', 'wd']) await consent(s, k, 'granted');
  await consent(s, 'wd', 'withdrawn');
  await owner.query(
    `INSERT INTO student_award (tenant_id, branch_id, student_id, title, category, level, awarded_on, created_by_label)
     VALUES ($1, $2, $3, 'Science fair, first', 'academic', 'school', current_date, 'principal person')`,
    [s.tenant, s.branch, s.kid.asha],
  );
  await addon(s, true);
  return s;
}

async function mark(s, kidKey, state, daysAgo = 0) {
  await owner.query(
    `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state, source,
                                  marked_by_user_id, client_ts, idempotency_key)
     VALUES ($1, $2, $3, (now() AT TIME ZONE 'Asia/Kolkata')::date - $4::int, $5, 'teacher', $6, now(), $7)`,
    [s.tenant, s.branch, s.kid[kidKey], daysAgo, state, s.people.teacherA, randomUUID()],
  );
}

let consentAt = 0;
async function consent(s, kidKey, decision, purpose = 'ai_performance_analysis') {
  consentAt += 1;
  await owner.query(
    `INSERT INTO pupil_consent
       (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship, method,
        evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'A guardian', 'Mother', 'signed_form', 'Form 7', '2026-04',
             now() - interval '1 day' + make_interval(secs => $6), $7, 'principal person', $8)`,
    [s.tenant, s.branch, s.kid[kidKey], purpose, decision, consentAt, s.people.principal, randomUUID()],
  );
}

async function addon(s, enabled) {
  await owner.query(
    `INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, switched_by_label)
     VALUES ($1, $2, clock_timestamp(), 'test', 'ops')`,
    [s.tenant, enabled],
  );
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

/** The rows a reading must never touch. */
async function records(tenantId) {
  const counts = {};
  for (const table of ['student', 'attendance_mark', 'exam_mark', 'homework_submission', 'student_award', 'pupil_consent']) {
    counts[table] = (await asSchool(tenantId, `SELECT count(*)::int AS n FROM ${table}`))[0].n;
  }
  const changed = await asSchool(tenantId, 'SELECT max(updated_at) AS at FROM student');
  counts.studentTouched = changed[0].at?.toISOString() ?? null;
  return counts;
}

// ------------------------------------------------------------- Read again

test('Read again files a draft reading of the pupil and writes nothing else', async () => {
  const s = id.school;
  const before = await records(s.tenant);
  stub.seen.length = 0;

  const r = await readNow(s.kid.asha, 'teacherA');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'draft');
  assert.equal(r.body.writtenWithAi, true);
  assert.equal(r.body.mode, 'on_demand');
  assert.equal(r.body.studentId, s.kid.asha);
  assert.ok(r.body.strengths[0].figures[0].label);

  // What the gateway was sent: figures, a key, the asker - and no name.
  const sent = stub.seen.at(-1);
  assert.equal(sent.url, '/v1/readings/read');
  assert.equal(sent.body.requestedBy, s.people.teacherA);
  assert.match(sent.body.idempotencyKey, /^reading:/);
  const keys = sent.body.facts.figures.map((f) => f.key);
  assert.ok(keys.includes('attendance_30d'), keys.join());
  assert.ok(keys.includes('award_1'), keys.join());
  assert.equal(sent.body.facts.className, 'Grade 8');
  assert.doesNotMatch(sent.raw, /Pupil asha/);
  // The class figure: eleven children, so it is not withheld.
  assert.match(sent.body.facts.figures.find((f) => f.key === 'attendance_30d').value, /class \d+%/);

  // Only ai_proposal moved, and the database audited it as the AI.
  assert.deepEqual(await records(s.tenant), before);
  const audit = await asSchool(
    s.tenant,
    "SELECT actor_kind FROM audit_event WHERE action = 'ai_proposal.proposed' AND entity_id = $1",
    [r.body.id],
  );
  assert.deepEqual(audit, [{ actor_kind: 'ai' }]);
});

test('the profile lists readings for staff, newest first, and a new draft replaces the undecided one', async () => {
  const s = id.school;
  const first = await list(s.kid.asha, 'teacherA');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.consent, 'granted');
  assert.deepEqual(first.body.addon, { enabled: true, capReached: false });
  assert.equal(first.body.canRead, true);
  assert.equal(first.body.items.length, 1);
  const was = first.body.items[0].id;

  await new Promise((resolve) => setTimeout(resolve, 1100));
  const again = await readNow(s.kid.asha, 'principal');
  assert.equal(again.status, 201, JSON.stringify(again.body));
  const after = await list(s.kid.asha, 'principal');
  assert.deepEqual(
    after.body.items.map((i) => i.id),
    [again.body.id],
  );
  const old = await asSchool(s.tenant, 'SELECT status FROM ai_proposal WHERE id = $1', [was]);
  assert.equal(old[0].status, 'superseded');
});

test('only staff who read the pupil’s marks may read or ask: not the family, not another section', async () => {
  const s = id.school;
  for (const who of ['parent', 'office', 'teacherB', 'rival']) {
    assert.equal((await list(s.kid.asha, who)).status, 403, who);
    assert.equal((await readNow(s.kid.asha, who)).status, 403, who);
  }
  assert.equal((await list(s.kid.asha, 'principal')).status, 200);
  assert.equal((await list(s.kid.asha, null)).status, 401);
});

test('no consent, withdrawn consent, or nothing recorded: nothing is sent', async () => {
  const s = id.school;
  stub.seen.length = 0;
  const none = await readNow(s.kid.noc, 'teacherA');
  assert.equal(none.status, 422);
  assert.match(none.body.message, /No parental consent to an AI reading of their progress/);
  const withdrawn = await readNow(s.kid.wd, 'teacherA');
  assert.equal(withdrawn.status, 422);
  assert.match(withdrawn.body.message, /withdrawn/);
  const empty = await readNow(s.kid.ria, 'teacherA');
  assert.equal(empty.status, 422);
  assert.match(empty.body.message, /Nothing is recorded/);
  assert.equal(stub.seen.length, 0);

  const listed = await list(s.kid.wd, 'teacherA');
  assert.equal(listed.body.consent, 'withdrawn');
  assert.equal(listed.body.canRead, false);
  assert.equal((await list(s.kid.noc, 'teacherA')).body.consent, 'none');
});

// -------------------------------------------------------------- overnight

test('the night sends only pupils with something new, with consent, in one batch', async () => {
  const s = id.school;
  stub.batches.length = 0;
  stub.collect = 'in_progress';

  // asha was read above and nothing has changed since; ria has nothing at all;
  // noc has no consent and wd withdrew it. chen and dev have marks and were never read.
  const night = await readings.submitNight(s.tenant);
  assert.equal(night.pupils, 2);
  assert.equal(stub.batches.length, 1, 'one Message Batches request for the school');
  const sent = stub.batches[0].pupils.map((p) => p.studentId).sort();
  assert.deepEqual(sent, [s.kid.chen, s.kid.dev].sort());
  assert.ok(stub.batches[0].pupils.every((p) => p.idempotencyKey && p.facts.figures.length > 0));

  const [row] = await asSchool(s.tenant, 'SELECT state, pupils, items FROM pupil_reading_batch WHERE id = $1', [
    night.batchRowId,
  ]);
  assert.equal(row.state, 'submitted');
  assert.equal(row.pupils, 2);
  const audit = await asSchool(
    s.tenant,
    "SELECT action FROM audit_event WHERE entity_type = 'pupil_reading_batch' AND entity_id = $1",
    [night.batchRowId],
  );
  assert.deepEqual(audit, [{ action: 'pupil_reading_batch.submitted' }]);

  // A new mark for asha: she is chosen next time; chen and dev are on their way, so are not sent twice.
  await mark(s, 'asha', 'late', 1);
  const second = await readings.submitNight(s.tenant);
  assert.deepEqual(
    stub.batches[1].pupils.map((p) => p.studentId),
    [s.kid.asha],
  );
  id.secondBatch = second.batchRowId;

  // Still with the model: nothing filed, nothing changes.
  assert.equal(await readings.collect(s.tenant, night.batchRowId), 'in_progress');
  const filed = await asSchool(s.tenant, "SELECT count(*)::int AS n FROM ai_proposal WHERE kind = 'reading' AND entity_id = ANY($1)", [
    [s.kid.chen, s.kid.dev],
  ]);
  assert.equal(filed[0].n, 0);

  // dev's guardian withdraws before the batch ends: the database refuses that one reading.
  await consent(s, 'dev', 'withdrawn');
  stub.collect = 'ended';
  assert.equal(await readings.collect(s.tenant, night.batchRowId), 'ended');
  const [done] = await asSchool(
    s.tenant,
    'SELECT state, filed, failed, items, ended_at FROM pupil_reading_batch WHERE id = $1',
    [night.batchRowId],
  );
  assert.equal(done.state, 'ended');
  assert.equal(done.filed, 1);
  assert.equal(done.failed, 1);
  assert.ok(done.ended_at);
  assert.ok(done.items.every((i) => !('facts' in i)), 'the figures sent are not kept');
  assert.equal(done.items.find((i) => i.studentId === s.kid.dev).error, 'refused');

  const chen = await list(s.kid.chen, 'teacherA');
  assert.equal(chen.body.items.length, 1);
  assert.equal(chen.body.items[0].mode, 'nightly');
  assert.equal(chen.body.items[0].status, 'draft');
  assert.equal((await readings.collect(s.tenant, id.secondBatch)), 'ended');

  // A pupil with nothing new since: the next night sends nobody, and the gateway is not asked.
  const before = stub.batches.length;
  const quiet = await readings.submitNight(s.tenant);
  assert.equal(quiet.skipped, 'nothing_new');
  assert.equal(stub.batches.length, before);
});

test('the school’s nightly cap is honoured, and a cap of 0 reads nobody', async () => {
  const s = id.school;
  stub.collect = 'ended';
  for (const k of ['b1', 'b2', 'b3']) await consent(s, k, 'granted');
  await owner.query('INSERT INTO ai_addon_setting (tenant_id, reading_nightly_cap) VALUES ($1, 0)', [s.tenant]);
  const zero = await readings.submitNight(s.tenant);
  assert.equal(zero.skipped, 'cap_zero');

  await owner.query('UPDATE ai_addon_setting SET reading_nightly_cap = 2 WHERE tenant_id = $1', [s.tenant]);
  const capped = await readings.submitNight(s.tenant);
  assert.equal(capped.pupils, 2);
  assert.equal(stub.batches.at(-1).pupils.length, 2);
  await readings.collect(s.tenant, capped.batchRowId);
  const rest = await readings.submitNight(s.tenant);
  assert.equal(rest.pupils, 1, 'the third is read the next night');
  await readings.collect(s.tenant, rest.batchRowId);
});

test('without the add-on there is no reading, now or overnight', async () => {
  const s = id.school;
  await addon(s, false);
  await mark(s, 'chen', 'present', 2);
  stub.seen.length = 0;
  const now = await readNow(s.kid.chen, 'teacherA');
  assert.equal(now.status, 403);
  assert.equal(now.body.code, 'addon_disabled');
  const listed = await list(s.kid.chen, 'teacherA');
  assert.equal(listed.body.addon.enabled, false);
  assert.equal(listed.body.canRead, false);
  const night = await readings.submitNight(s.tenant);
  assert.equal(night.skipped, 'addon_off');
  assert.equal(stub.seen.length, 0);
  assert.ok(!(await readings.schoolsToRead()).includes(s.tenant));
  await addon(s, true);
  assert.ok((await readings.schoolsToRead()).includes(s.tenant));
});

test('readings count in the school’s Claude usage', async () => {
  const s = id.school;
  const [usage] = await asSchool(
    s.tenant,
    `SELECT count(*)::int AS n, sum(cost_usd)::float AS usd FROM ai_proposal
      WHERE kind = 'reading' AND created_at >= app_billing_month_start()`,
  );
  assert.ok(usage.n >= 4);
  assert.ok(usage.usd > 0);
});

test('another school reads zero rows of these readings and batches', async () => {
  const s = id.school;
  const r = id.rival;
  const proposals = await asSchool(r.tenant, "SELECT count(*)::int AS n FROM ai_proposal WHERE kind = 'reading'");
  const batches = await asSchool(r.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_batch');
  assert.equal(proposals[0].n, 0);
  assert.equal(batches[0].n, 0);
  const none = await asSchool(r.tenant, 'SELECT count(*)::int AS n FROM pupil_reading_batch WHERE tenant_id = $1', [
    s.tenant,
  ]);
  assert.equal(none[0].n, 0);
  // And the API answers another school's principal as it answers a stranger.
  assert.equal((await list(s.kid.chen, 'rival')).status, 403);
});
