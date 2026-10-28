import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * POST /v1/learning/content/:id/notes-quiz, and confirming its two proposals
 * through PATCH /v1/ai/proposals/:id/confirm (S4-AI-07), over HTTP.
 *
 * The AI gateway is a stand-in speaking its contract (contract.py
 * LessonRequest / LessonResponse) that files the two proposals as
 * ai_school_ai would. Claude, the schema and the add-on's arithmetic are
 * proved in services/ai/tests/test_lessons.py; this proves the API's half:
 *
 *   **Asking writes nothing but proposals.** The content is the teacher's
 *   text or the lesson's own transcript; blank content, no transcript and no
 *   subject are refused before the gateway is asked. The gateway's refusals
 *   (add-on off, cap reached, malformed output) pass through in its words.
 *
 *   **Confirming is the commit, once.** The notes join the library pending
 *   review, through LibraryService; the quiz's questions join the bank as
 *   DRAFTS through ExamsService, and still need approving one by one. A
 *   second confirm writes nothing.
 *
 *   **Another school reads zero rows.**
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const MIGRATIONS = join(ROOT, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_lesson_notes_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const GATEWAY_TOKEN = 'gateway-token-for-the-lesson-tests';
const PEOPLE = ['principal', 'maths', 'reader'];

let owner;
let appDb;
let app;
let base;
let gateway;
const token = {};
const id = {};

/** `answer`: 'file' (file both proposals), or {status, body} to refuse. */
const stub = { answer: 'file', seen: [] };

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
      if (req.url !== '/v1/lessons/notes-quiz') return reply(503, { error: 'embedder_unavailable' });
      const body = JSON.parse(raw || '{}');
      stub.seen.push(body);
      if (req.headers.authorization !== `Bearer ${GATEWAY_TOKEN}`) return reply(401, { error: 'unauthorised' });
      try {
        if (stub.answer === 'file') {
          const notes = await file(body, 'notes', notesPayload(body));
          const quiz = await file(body, 'quiz', quizPayload(body));
          return reply(201, { notes, quiz, confirmRequired: true });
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

  id.school = await buildSchool('lesson-notes-a', 'a.example');
  id.rival = await buildSchool('lesson-notes-b', 'b.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('lesson-notes-a', `${who}@a.example`);
  token.rival = await signIn('lesson-notes-b', 'principal@b.example');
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
const ask = (lessonId, who, body = { source: 'text', text: 'The discriminant is b squared minus 4ac.' }) =>
  call('POST', `learning/content/${lessonId}/notes-quiz`, who, body);
const confirm = (proposalId, who) => call('PATCH', `ai/proposals/${proposalId}/confirm`, who, {});

function notesPayload(body) {
  return {
    lessonId: body.lessonId,
    source: body.source,
    documentName: body.documentName ?? null,
    language: body.language,
    chapters: body.chapters,
    title: 'Quadratic equations',
    summary: 'Roots, and how the discriminant counts them.',
    sections: [{ chapter: 'Quadratic Equations', heading: 'The discriminant', points: ['b^2 - 4ac.'] }],
    keyTerms: [{ term: 'Discriminant', meaning: 'b^2 - 4ac' }],
  };
}

function quizPayload(body) {
  return {
    lessonId: body.lessonId,
    subjectId: body.subjectId,
    source: body.source,
    language: body.language,
    questions: [
      {
        chapter: 'Quadratic Equations',
        questionType: 'mcq',
        difficulty: 'easy',
        marks: 1,
        prompt: 'How many real roots when the discriminant is negative?',
        options: ['None', 'One', 'Two'],
        answer: 'None',
        explanation: 'A negative number has no real square root.',
      },
      {
        chapter: 'Quadratic Equations',
        questionType: 'short',
        difficulty: 'medium',
        marks: 2,
        prompt: 'Find the discriminant of x^2 + 2x + 5.',
        options: [],
        answer: '-16',
        explanation: '4 - 20 = -16.',
      },
    ],
  };
}

/** Files one proposal as the AI service does: as ai_school_ai, into one school. */
async function file(body, kind, payload) {
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE ai_school_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [body.tenantId]);
    const key = body.idempotencyKey ? `${body.idempotencyKey}:${kind}` : null;
    const supersedes = kind === 'notes' ? body.supersedesNotes : body.supersedesQuiz;
    const { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence,
                                model, requested_by, idempotency_key, supersedes_id,
                                input_tokens, output_tokens, cost_usd)
       VALUES ($1, $2, $3, 'content_item', $4, $5, $6, 'anthropic/claude-sonnet-5-5', $7, $8, $9,
               1200, 800, 0.0104)
       RETURNING *`,
      [
        body.tenantId,
        body.branchId,
        kind,
        body.lessonId,
        JSON.stringify(payload),
        JSON.stringify([{ signal: 'lesson_content', detail: 'Written from text the teacher gave.' }]),
        body.requestedBy,
        key,
        supersedes ?? null,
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
 * One school: Grade 9 Mathematics and two lessons.
 *
 *   principal  smart_lms A, exams_grading A, no narrowing
 *   maths      smart_lms W, exams_grading W, own_sections; teaches 9-A Mathematics
 *   reader     smart_lms R (a parent's level): may read the library, not author it
 *
 * `lesson` is a Mathematics video with a transcript; `bare` has no transcript
 * and `nosubject` has no subject.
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
  const grant = (who, roleId, branchId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      s.tenant,
      s.people[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', await role('principal', { smart_lms: 'A', exams_grading: 'A' }), null, null);
  await grant('maths', await role('class_teacher', { smart_lms: 'W', exams_grading: 'W' }), s.branch, {
    own_sections: true,
  });
  await grant('reader', await role('parent', { smart_lms: 'R' }), null, null);

  const lesson = async (title, subject) =>
    (
      await q(
        `INSERT INTO content_item (tenant_id, branch_id, kind, title, class_id, subject_id, duration_seconds)
         VALUES ($1, $2, 'video', $3, $4, $5, 600) RETURNING id`,
        [s.tenant, s.branch, title, s.class, subject],
      )
    ).id;
  s.lesson = await lesson('Quadratics, part 2', s.maths);
  s.bare = await lesson('Quadratics, part 3', s.maths);
  s.nosubject = await lesson('Assembly talk', null);
  for (const [ms, text] of [
    [0, 'Today, the discriminant.'],
    [4000, 'It is b squared minus four a c.'],
  ]) {
    await owner.query(
      `INSERT INTO content_transcript_cue (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
       VALUES ($1, $2, $3, $4, $5, 'human')`,
      [s.tenant, s.lesson, ms, ms + 3000, text],
    );
  }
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

// ------------------------------------------------------------------ asking

test('asking with text files two proposals and writes nothing else', async () => {
  stub.answer = 'file';
  stub.seen.length = 0;
  const s = id.school;
  const r = await ask(s.lesson, 'maths', {
    source: 'document',
    text: 'Handout: the discriminant is b squared minus 4ac.',
    documentName: 'handout.pdf',
    chapters: ['Quadratic Equations'],
    questionCount: 2,
    questionTypes: ['mcq', 'short'],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.confirmRequired, true);
  assert.equal(r.body.notes.title, 'Quadratic equations');
  assert.equal(r.body.quiz.questions.length, 2);
  assert.equal(r.body.quiz.subjectId, s.maths);
  assert.equal(r.body.notes.costUsd, 0.0104);

  const seen = stub.seen.at(-1);
  assert.equal(seen.lessonId, s.lesson);
  assert.equal(seen.subjectName, 'Mathematics');
  assert.equal(seen.source, 'document');
  assert.equal(seen.documentName, 'handout.pdf');
  assert.match(seen.content, /Handout/);
  assert.deepEqual(seen.chapters, ['Quadratic Equations']);

  const notes = await asSchool(s.tenant, "SELECT count(*)::int AS n FROM content_item WHERE origin = 'ai'");
  const bank = await asSchool(s.tenant, 'SELECT count(*)::int AS n FROM question_bank_item');
  assert.equal(notes[0].n, 0);
  assert.equal(bank[0].n, 0);
});

test('the transcript is read from the lesson, and a lesson without one is refused', async () => {
  stub.seen.length = 0;
  const s = id.school;
  const r = await ask(s.lesson, 'maths', { source: 'transcript' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(stub.seen.at(-1).content, 'Today, the discriminant.\nIt is b squared minus four a c.');

  const bare = await ask(s.bare, 'maths', { source: 'transcript' });
  assert.equal(bare.status, 422);
  assert.match(bare.body.message, /no transcript/);
  assert.equal(stub.seen.length, 1, 'the gateway was asked about a lesson with no transcript');
});

test('empty content is refused before the gateway is asked', async () => {
  stub.seen.length = 0;
  for (const body of [{ source: 'text', text: '   \n ' }, { source: 'text' }, { source: 'document', text: '' }]) {
    const r = await ask(id.school.lesson, 'maths', body);
    assert.equal(r.status, 422, JSON.stringify(body));
  }
  const nosubject = await ask(id.school.nosubject, 'maths');
  assert.equal(nosubject.status, 422);
  assert.match(nosubject.body.message, /no subject/);
  assert.equal(stub.seen.length, 0);
});

test('the gateway’s refusals pass through: add-on off, cap reached, malformed output', async () => {
  const cases = [
    [{ status: 403, body: { error: 'addon_disabled', message: 'The Claude add-on is not switched on.' } }, 403],
    [{ status: 403, body: { error: 'addon_cap_reached', message: 'This month’s cap is reached.' } }, 403],
    [{ status: 502, body: { error: 'invalid_model_output', message: 'The model’s answer was not a quiz.' } }, 502],
    [{ status: 504, body: { error: 'model_timeout', message: 'Too slow.' } }, 504],
  ];
  for (const [answer, status] of cases) {
    stub.answer = answer;
    const r = await ask(id.school.lesson, 'maths');
    assert.equal(r.status, status, JSON.stringify(r.body));
    assert.equal(r.body.message, answer.body.message);
    if (status === 403) assert.equal(r.body.code, answer.body.error);
  }
  stub.answer = 'file';
});

test('a reader cannot ask, and another school’s lesson is not there', async () => {
  stub.seen.length = 0;
  assert.equal((await ask(id.school.lesson, 'reader')).status, 403);
  assert.equal((await ask(id.school.lesson, 'rival')).status, 404);
  assert.equal(stub.seen.length, 0);
});

// -------------------------------------------------------------- confirming

test('confirmed notes join the library pending review, once', async () => {
  stub.answer = 'file';
  const s = id.school;
  const asked = await ask(s.lesson, 'maths');
  assert.equal(asked.status, 201);
  const proposalId = asked.body.notes.proposalId;

  // Another school cannot decide it, and reads it as not there.
  assert.equal((await confirm(proposalId, 'rival')).status, 404);

  const first = await confirm(proposalId, 'maths');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.status, 'accepted');
  assert.equal(first.body.applied.entityType, 'content_item');
  const notesId = first.body.applied.entityId;

  const [row] = await asSchool(
    s.tenant,
    `SELECT kind, origin, school_review_state, derived_from_id, ai_proposal_id, body, subject_id
       FROM content_item WHERE id = $1`,
    [notesId],
  );
  assert.deepEqual(
    { ...row, body: undefined },
    {
      kind: 'notes',
      origin: 'ai',
      school_review_state: 'pending',
      derived_from_id: s.lesson,
      ai_proposal_id: proposalId,
      body: undefined,
      subject_id: s.maths,
    },
  );
  assert.match(row.body, /^# Quadratic equations/);
  assert.match(row.body, /## The discriminant/);

  const audited = await asSchool(
    s.tenant,
    "SELECT action FROM audit_event WHERE entity_id IN ($1, $2) AND action IN ('content.created', 'ai_proposal.accepted') ORDER BY action",
    [notesId, proposalId],
  );
  assert.deepEqual(audited.map((a) => a.action), ['ai_proposal.accepted', 'content.created']);

  // Pending: a teacher sees it with its body, a reader does not see it at all.
  const seen = await call('GET', `learning/content/${notesId}`, 'maths');
  assert.equal(seen.status, 200);
  assert.equal(seen.body.derivedFromId, s.lesson);
  assert.match(seen.body.body, /Quadratic equations/);
  assert.equal((await call('GET', `learning/content/${notesId}`, 'reader')).status, 404);

  // Again by the same person: what was committed, nothing written twice.
  const again = await confirm(proposalId, 'maths');
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  const [count] = await asSchool(s.tenant, 'SELECT count(*)::int AS n FROM content_item WHERE ai_proposal_id = $1', [
    proposalId,
  ]);
  assert.equal(count.n, 1);
  // By anybody else: already decided.
  assert.equal((await confirm(proposalId, 'principal')).status, 409);

  // Another school reads none of it.
  const rival = await asSchool(id.rival.tenant, 'SELECT count(*)::int AS n FROM content_item WHERE id = $1', [
    notesId,
  ]);
  assert.equal(rival[0].n, 0);
});

test('a confirmed quiz lands in the bank as unapproved drafts that still need approving', async () => {
  stub.answer = 'file';
  const s = id.school;
  const asked = await ask(s.lesson, 'maths');
  const proposalId = asked.body.quiz.proposalId;

  // smart_lms R and no exams_grading: may not decide a quiz.
  assert.equal((await confirm(proposalId, 'reader')).status, 403);

  const first = await confirm(proposalId, 'maths');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const itemIds = first.body.applied.detail.itemIds;
  assert.equal(itemIds.length, 2);

  const rows = await asSchool(
    s.tenant,
    `SELECT origin, review_state, approved_at, ai_proposal_id, question_type, options, answer_key, solution, chapter
       FROM question_bank_item WHERE id = ANY($1) ORDER BY question_type`,
    [itemIds],
  );
  for (const r of rows) {
    assert.equal(r.origin, 'ai_drafted');
    assert.equal(r.review_state, 'draft');
    assert.equal(r.approved_at, null);
    assert.equal(r.ai_proposal_id, proposalId);
    assert.equal(r.chapter, 'Quadratic Equations');
  }
  assert.deepEqual(rows[0].options, ['None', 'One', 'Two']);
  assert.equal(rows[0].answer_key, 'None');
  assert.match(rows[0].solution, /square root/);
  assert.equal(rows[1].options, null);

  const audited = await asSchool(
    s.tenant,
    "SELECT count(*)::int AS n FROM audit_event WHERE action = 'question_bank_item.created' AND entity_id = ANY($1)",
    [itemIds],
  );
  assert.equal(audited[0].n, 2);

  // The bank's own approval is still the gate into circulation.
  const approved = await call('POST', `exams/bank/${itemIds[0]}/approve`, 'principal', {});
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.reviewState, 'approved');

  // A second confirm writes nothing more.
  const again = await confirm(proposalId, 'maths');
  assert.equal(again.body.replayed, true);
  const [count] = await asSchool(
    s.tenant,
    'SELECT count(*)::int AS n FROM question_bank_item WHERE ai_proposal_id = $1',
    [proposalId],
  );
  assert.equal(count.n, 2);

  const rival = await asSchool(id.rival.tenant, 'SELECT count(*)::int AS n FROM question_bank_item WHERE id = ANY($1)', [
    itemIds,
  ]);
  assert.equal(rival[0].n, 0);
});

test('asking again supersedes the undecided pair', async () => {
  stub.answer = 'file';
  const s = id.school;
  const first = await ask(s.bare, 'maths');
  const second = await ask(s.bare, 'maths');
  assert.equal(second.status, 201);
  const rows = await asSchool(s.tenant, 'SELECT id, status FROM ai_proposal WHERE id = ANY($1)', [
    [first.body.notes.proposalId, first.body.quiz.proposalId],
  ]);
  assert.deepEqual(rows.map((r) => r.status), ['superseded', 'superseded']);
});
