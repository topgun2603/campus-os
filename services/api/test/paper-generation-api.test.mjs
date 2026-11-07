import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * POST /v1/exams/papers/:id/generate, and confirming the draft through
 * PATCH /v1/ai/proposals/:id/confirm (S4-AI-04), over HTTP.
 *
 * The AI gateway is a stand-in here: a small HTTP server speaking its
 * contract (services/ai contract.py) that files the proposal the way the real
 * one does - as campus_os_ai, into one school, through the database's own
 * triggers. The gateway's own work (the add-on, retrieval under RLS, Claude
 * and its failures) is proved in services/ai/tests. What this proves is the
 * API's half:
 *
 *   **Asking writes nothing to the paper.** The draft comes back unconfirmed,
 *   with the blueprint and the locked questions the API read, in the
 *   caller's reach, and the gateway's refusals in its own words.
 *
 *   **Confirming is the commit, once.** Somebody with exams_grading W who
 *   reaches the paper confirms it (who else may is S4-AI-02's rule).
 *   The unlocked questions are replaced through ExamsService, the locked one
 *   is kept, every placed question names the proposal and the confirmer, and
 *   both decisions are audited in the same transaction. A second confirm
 *   writes nothing; a stale or malformed draft is refused and decides nothing.
 *
 *   **Another school reads zero rows.**
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_paper_gen_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const GATEWAY_TOKEN = 'gateway-token-for-the-paper-tests';
const SEAL = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const PEOPLE = ['principal', 'maths', 'science'];

let owner;
let appDb;
let app;
let base;
let gateway;
const token = {};
const id = {};

/**
 * The stand-in gateway. `answer` decides each reply: a function from the
 * request body to a draft's items (filed as a proposal), or {status, body}.
 */
const stub = { answer: null, seen: [] };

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
      const body = JSON.parse(raw || '{}');
      stub.seen.push({ path: req.url, headers: req.headers, body });
      const reply = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.headers.authorization !== `Bearer ${GATEWAY_TOKEN}`) return reply(401, { error: 'unauthorised' });
      try {
        if (typeof stub.answer === 'function') {
          const proposal = await file(body, stub.answer(body), req.headers['x-request-id']);
          return reply(201, { proposal, confirmRequired: true });
        }
        return reply(stub.answer.status, stub.answer.body);
      } catch (error) {
        return reply(500, { error: 'internal', message: String(error) });
      }
    });
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${gateway.address().port}`;
  process.env.AI_SERVICE_TOKEN = GATEWAY_TOKEN;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  id.school = await buildSchool('paper-gen-a', 'a.example');
  id.rival = await buildSchool('paper-gen-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('paper-gen-a', `${who}@a.example`);
  token.rival = await signIn('paper-gen-b', 'principal@b.example');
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
const generate = (paperId, who, body = {}) => call('POST', `exams/papers/${paperId}/generate`, who, body);
const confirm = (proposalId, who) => call('PATCH', `ai/proposals/${proposalId}/confirm`, who, {});

/** Files a proposal as the AI service does: as campus_os_ai, into one school. */
async function file(body, items, requestId) {
  const payload = {
    paperId: body.paperId,
    basis: { itemIds: [...body.itemIds].sort(), lockedItemIds: body.locked.map((l) => l.itemId).sort() },
    items,
    blueprintMatch: { overallPct: 96, difficultyPct: 97, chapterPct: null, totalMarks: body.blueprint.totalMarks, itemMarks: 10 },
    fromBank: items.filter((i) => i.source === 'bank').length,
    generated: items.filter((i) => i.source === 'generated').length,
    retiredSkipped: 1,
  };
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE campus_os_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [body.tenantId]);
    const { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                model, requested_by, request_id, supersedes_id,
                                input_tokens, output_tokens, cost_usd)
       VALUES ($1, $2, 'paper', 'exam_paper', $3, $4, $5, 'anthropic/claude-sonnet-5-5', $6, $7, $8,
               1200, 800, 0.0104)
       RETURNING id, tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, confidence,
                 model, status, requested_by, request_id, idempotency_key, supersedes_id, created_at,
                 input_tokens, output_tokens, cost_usd`,
      [
        body.tenantId,
        body.branchId,
        body.paperId,
        JSON.stringify(payload),
        JSON.stringify([{ signal: 'bank_gap', detail: 'The bank had no hard question left.' }]),
        body.requestedBy,
        requestId ?? null,
        body.supersedes ?? null,
      ],
    );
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
      confidence: r.confidence,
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
 * One school: Grade 9, section A, Mathematics.
 *
 *   principal  exams_grading A, no narrowing - sets and signs every paper
 *   maths      exams_grading W, own_sections; teaches 9-A Mathematics
 *   science    exams_grading W, own_sections; teaches nothing in Grade 9
 *
 * A draft Mathematics paper out of 10: Q1 locked (2 marks, typed), Q2 not
 * (8 marks, typed). Two approved bank items, 3 marks each.
 */
async function buildSchool(slug, domain) {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const s = { people: {} };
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
  s.section = (
    await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [s.tenant, s.class])
  ).id;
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
    [s.tenant, s.branch, s.section, period, s.maths, mathsStaff],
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
       VALUES ($1, $2, '2026-27', 'Term 1', '2026-11-18', '2026-11-26') RETURNING id`,
      [s.tenant, s.class],
    )
  ).id;

  s.bank = [];
  for (const [chapter, difficulty] of [
    ['Algebra', 'easy'],
    ['Algebra', 'medium'],
  ]) {
    s.bank.push(
      (
        await inSchool(
          s,
          `INSERT INTO question_bank_item
             (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt, answer_key, origin,
              review_state, approved_by_label, approved_at)
           VALUES ($1, $2, $3, 'short', $4, 3, $5, 'key', 'school_authored', 'approved', 'HOD', now())
           RETURNING id`,
          [s.tenant, s.maths, chapter, difficulty, `A ${difficulty} question on ${chapter}.`],
        )
      )[0].id,
    );
  }
  return s;
}

/** A fresh draft paper out of 10: Q1 typed and locked (2), Q2 typed (8). */
async function freshPaper(s, setLabel) {
  const [paper] = await inSchool(
    s,
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, set_label, total_marks, duration_minutes, easy_pct, medium_pct, hard_pct)
     VALUES ($1, $2, $3, $4, 10, 60, 40, 40, 20) RETURNING id`,
    [s.tenant, s.exam, s.maths, setLabel],
  );
  const [locked] = await inSchool(
    s,
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin, locked)
     VALUES ($1, $2, 1, 'Keep this one.', 'kept', 2, 'teacher_written', true) RETURNING id`,
    [s.tenant, paper.id],
  );
  const [loose] = await inSchool(
    s,
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 2, 'Redraw this one.', 'gone', 8, 'teacher_written') RETURNING id`,
    [s.tenant, paper.id],
  );
  return { id: paper.id, locked: locked.id, loose: loose.id };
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

/** A well-formed draft: both bank items and one newly written 2-mark question. */
const goodDraft = (s) => () => [
  { source: 'bank', bankItemId: s.bank[0], chapter: 'Algebra', difficulty: 'easy', questionType: 'short', marks: 3 },
  { source: 'bank', bankItemId: s.bank[1], chapter: 'Algebra', difficulty: 'medium', questionType: 'short', marks: 3 },
  {
    source: 'generated',
    chapter: 'Algebra',
    difficulty: 'hard',
    questionType: 'short',
    marks: 2,
    prompt: 'Prove that the square root of 2 is irrational.',
    options: null,
    answerKey: 'By contradiction.',
  },
];

const itemsOf = (s, paperId) =>
  inSchool(
    s,
    `SELECT id, ordinal, origin, bank_item_id, marks, locked, ai_proposal_id, confirmed_by_label
       FROM exam_paper_item WHERE paper_id = $1 ORDER BY ordinal`,
    [paperId],
  );
const proposalRow = async (s, proposalId) =>
  (await inSchool(s, 'SELECT status, confirmed_by, applied FROM ai_proposal WHERE id = $1', [proposalId]))[0];
const audits = (s, action, entityId) =>
  inSchool(s, 'SELECT action, summary, after FROM audit_event WHERE action = $1 AND entity_id = $2', [
    action,
    entityId,
  ]);

// ------------------------------------------------------------------ asking

test('asking for a draft returns it unconfirmed and writes nothing to the paper', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'A');
  stub.answer = goodDraft(s);
  stub.seen = [];

  const asked = await generate(paper.id, 'maths', { idempotencyKey: 'draft-a-1' });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.equal(asked.body.confirmRequired, true);
  assert.equal(asked.body.status, 'proposed');
  assert.equal(asked.body.paperId, paper.id);
  assert.equal(asked.body.fromBank, 2);
  assert.equal(asked.body.generated, 1);
  assert.equal(asked.body.blueprintMatch.overallPct, 96);
  assert.equal(asked.body.costUsd, 0.0104);
  assert.equal(asked.body.items.length, 3);
  assert.equal(asked.body.items[2].prompt, 'Prove that the square root of 2 is irrational.');

  // What the API sent: the paper's blueprint and locked question, the caller.
  const [sent] = stub.seen;
  assert.equal(sent.path, '/v1/papers/generate');
  assert.equal(sent.body.tenantId, s.tenant);
  assert.equal(sent.body.subjectName, 'Mathematics');
  assert.deepEqual(sent.body.blueprint, {
    totalMarks: 10,
    easyPct: 40,
    mediumPct: 40,
    hardPct: 20,
    chapterWeightage: {},
    questionTypes: ['mcq', 'short', 'long', 'case'],
  });
  assert.deepEqual(sent.body.locked.map((l) => [l.itemId, l.marks]), [[paper.locked, 2]]);
  assert.deepEqual([...sent.body.itemIds].sort(), [paper.locked, paper.loose].sort());
  assert.equal(sent.body.requestedBy, s.people.maths);
  assert.equal(sent.body.idempotencyKey, 'draft-a-1');
  assert.ok(sent.headers['x-request-id'], 'the request id travels to the gateway');

  const items = await itemsOf(s, paper.id);
  assert.deepEqual(
    items.map((i) => i.id),
    [paper.locked, paper.loose],
    'nothing is on the paper until somebody confirms',
  );
});

test('asking again supersedes the undecided draft before it', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'B');
  stub.answer = goodDraft(s);
  const first = await generate(paper.id, 'maths');
  stub.seen = [];
  const second = await generate(paper.id, 'maths');
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(stub.seen[0].body.supersedes, first.body.proposalId);
  assert.equal((await proposalRow(s, first.body.proposalId)).status, 'superseded');
});

test('only somebody who sets the paper may ask, and only for a draft', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'C');
  stub.answer = goodDraft(s);
  assert.equal((await generate(paper.id, 'science')).status, 403, 'a teacher who does not teach it');
  assert.equal((await generate(paper.id, null)).status, 401);

  await inSchool(s, "UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paper.id]);
  const late = await generate(paper.id, 'maths');
  assert.equal(late.status, 409, JSON.stringify(late.body));
});

test('the gateway’s refusals reach the teacher in its words, and nothing is filed', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'D');
  const cases = [
    [403, 'addon_disabled', 'The Claude add-on is not switched on for this school.'],
    // S4-API-03: the cap, with its code passed on so a screen can tell the two apart.
    [403, 'addon_cap_reached', 'This month’s Claude spend has reached the school’s cap.'],
    [422, 'bank_too_small', 'The bank covers 2 of the 8 marks to fill; at most half may be newly written.'],
    [502, 'invalid_model_output', 'The model’s answer was not a set of questions in the expected shape.'],
    [504, 'model_timeout', 'The model did not answer in time. Nothing was filed.'],
  ];
  for (const [status, error, message] of cases) {
    stub.answer = { status, body: { error, message } };
    const refused = await generate(paper.id, 'maths');
    assert.equal(refused.status, status, JSON.stringify(refused.body));
    assert.equal(refused.body.message, message);
    if (status === 403) assert.equal(refused.body.code, error);
  }
  stub.answer = { status: 500, body: { error: 'internal', message: 'Traceback (most recent call last)' } };
  const broken = await generate(paper.id, 'maths');
  assert.equal(broken.status, 503);
  assert.doesNotMatch(broken.body.message, /Traceback/, 'the gateway’s internals are not passed on');

  const saved = process.env.AI_SERVICE_URL;
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  try {
    assert.equal((await generate(paper.id, 'maths')).status, 503, 'a gateway that is not there');
  } finally {
    process.env.AI_SERVICE_URL = saved;
  }
  const filed = await inSchool(s, "SELECT id FROM ai_proposal WHERE entity_id = $1", [paper.id]);
  assert.equal(filed.length, 0);
});

// ------------------------------------------------------------- confirming

test('a confirmed draft replaces the unlocked questions, keeps the locked one, and names both', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'E');
  stub.answer = goodDraft(s);
  const draft = (await generate(paper.id, 'maths')).body;

  // Whether the person who asked may confirm is the confirm route's rule
  // (S4-AI-02), proved there; here the HOD confirms.
  assert.equal((await confirm(draft.proposalId, 'science')).status, 404, 'out of reach reads like not there');
  assert.equal((await confirm(draft.proposalId, 'rival')).status, 404, 'another school');
  assert.equal((await proposalRow(s, draft.proposalId)).status, 'proposed');

  const done = await confirm(draft.proposalId, 'principal');
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'accepted');
  assert.equal(done.body.applied.entityType, 'exam_paper');
  assert.equal(done.body.applied.entityId, paper.id);
  assert.equal(done.body.applied.detail.fromBank, 2);
  assert.equal(done.body.applied.detail.generated, 1);

  const items = await itemsOf(s, paper.id);
  assert.deepEqual(
    items.map((i) => [i.ordinal, i.origin, i.marks, i.locked]),
    [
      [1, 'teacher_written', 2, true],
      [2, 'bank', 3, false],
      [3, 'bank', 3, false],
      [4, 'ai_drafted', 2, false],
    ],
  );
  assert.equal(items[0].id, paper.locked, 'the locked question survives');
  assert.ok(!items.some((i) => i.id === paper.loose), 'the unlocked one is redrawn');
  for (const placed of items.slice(1)) {
    assert.equal(placed.ai_proposal_id, draft.proposalId, 'every placed question names the proposal');
    assert.equal(placed.confirmed_by_label, 'principal person', 'and the confirmer');
  }
  assert.deepEqual(done.body.applied.detail.itemIds, items.slice(1).map((i) => i.id));

  // Audited by the decision and by the exams module, once each.
  assert.equal((await audits(s, 'ai_proposal.accepted', draft.proposalId)).length, 1);
  const placed = await audits(s, 'exam_paper.draft_placed', paper.id);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].after.aiProposalId, draft.proposalId);

  // And the paper it made goes through the HOD's gate: confirmed, approved, adding up.
  assert.equal((await call('POST', `exams/papers/${paper.id}/submit`, 'maths')).status, 200);
  const sealed = await call('POST', `exams/papers/${paper.id}/sign-off`, 'principal', { sealedUntil: SEAL });
  assert.equal(sealed.status, 200, JSON.stringify(sealed.body));
});

test('a second confirm writes nothing twice, and the decision is final', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'F');
  stub.answer = goodDraft(s);
  const draft = (await generate(paper.id, 'maths')).body;
  const both = await Promise.all([confirm(draft.proposalId, 'principal'), confirm(draft.proposalId, 'principal')]);
  assert.deepEqual(both.map((r) => r.status), [200, 200], JSON.stringify(both.map((r) => r.body)));
  assert.deepEqual(both.map((r) => r.body.replayed).sort(), [false, true]);
  assert.equal((await itemsOf(s, paper.id)).length, 4, 'placed once');
  assert.equal((await audits(s, 'exam_paper.draft_placed', paper.id)).length, 1);
  const late = await call('PATCH', `ai/proposals/${draft.proposalId}/reject`, 'principal', { reason: 'Second thoughts' });
  assert.equal(late.status, 409, 'a decision is final');
});

test('a draft made against a paper that has since changed is refused as stale', async () => {
  const s = id.school;
  const paper = await freshPaper(s, 'G');
  stub.answer = goodDraft(s);
  const draft = (await generate(paper.id, 'maths')).body;
  const typed = await call('POST', `exams/papers/${paper.id}/items`, 'maths', {
    prompt: 'A question typed after the draft.',
    answerKey: 'x',
    marks: 1,
  });
  assert.equal(typed.status, 201, JSON.stringify(typed.body));

  const stale = await confirm(draft.proposalId, 'principal');
  assert.equal(stale.status, 409, JSON.stringify(stale.body));
  assert.match(stale.body.message, /changed after the model drafted it/);
  assert.equal((await proposalRow(s, draft.proposalId)).status, 'proposed');
  assert.equal((await itemsOf(s, paper.id)).length, 3, 'the teacher’s work stands');
});

test('a draft the exams module refuses rolls the decision back with it', async () => {
  const s = id.school;
  const drafts = [
    // 2 + 3 = 5, not 10.
    () => [{ source: 'bank', bankItemId: s.bank[0], marks: 3 }],
    // A bank question of another school - not in this one.
    () => [
      { source: 'bank', bankItemId: id.rival.bank[0], marks: 3 },
      { source: 'generated', prompt: 'Five marks of question.', answerKey: 'a', marks: 5 },
    ],
    // A written question with no answer key.
    () => [{ source: 'generated', prompt: 'Eight marks of question.', answerKey: '', marks: 8 }],
    // Not a question at all.
    () => [{ source: 'vibes', marks: 8 }],
  ];
  let set = 'H';
  for (const draft of drafts) {
    const paper = await freshPaper(s, set);
    set = String.fromCharCode(set.charCodeAt(0) + 1);
    stub.answer = draft;
    const asked = await generate(paper.id, 'maths');
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const refused = await confirm(asked.body.proposalId, 'principal');
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.equal((await proposalRow(s, asked.body.proposalId)).status, 'proposed', 'a refusal decides nothing');
    assert.deepEqual(
      (await itemsOf(s, paper.id)).map((i) => i.id),
      [paper.locked, paper.loose],
      'and the paper is untouched',
    );
    assert.equal((await audits(s, 'ai_proposal.accepted', asked.body.proposalId)).length, 0);
  }
});

// ------------------------------------------------------- another school

test('another school reads zero rows of this school’s drafts and placed questions', async () => {
  const a = id.school;
  const b = id.rival;
  const paper = await freshPaper(a, 'P');
  stub.answer = goodDraft(a);
  const draft = (await generate(paper.id, 'maths')).body;
  assert.equal((await generate(paper.id, 'rival')).status, 403, 'school B cannot ask about school A’s paper');
  assert.equal((await confirm(draft.proposalId, 'rival')).status, 404);
  assert.equal((await confirm(draft.proposalId, 'principal')).status, 200);

  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [b.tenant]);
    for (const sql of [
      'SELECT id FROM ai_proposal WHERE tenant_id = $1',
      'SELECT id FROM exam_paper_item WHERE tenant_id = $1',
      'SELECT id FROM question_bank_item WHERE tenant_id = $1',
      'SELECT tenant_id FROM ai_addon_setting WHERE tenant_id = $1',
    ]) {
      const { rows } = await appDb.query(sql, [a.tenant]);
      assert.equal(rows.length, 0, sql);
    }
  } finally {
    await appDb.query('ROLLBACK');
  }
});
