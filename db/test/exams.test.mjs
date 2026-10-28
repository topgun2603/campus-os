import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Exams, papers and the question bank.
 *
 * Three claims are worth a test here, and they are the three the schema would
 * be pointless without.
 *
 * The first is the project's second non-negotiable: there is no path from a
 * model to a paper a child sits. The handoff puts that promise in an endpoint -
 * "the only path that commits AI output" - and an endpoint is a promise about
 * one deployment of one service. The tests below go straight to Postgres as
 * the owner, which is the most privileged thing in the system, and the
 * sign-off is still refused.
 *
 * The second is that a signed-off paper is sealed, cover and contents. A status
 * column that records sign-off and stops nothing is the version of this that
 * passes code review and fails the night before the exam.
 *
 * The third is the embedding's dimension, which is the one failure in this file
 * that is silent rather than loud: two embedding spaces in one column do not
 * error when queried, they return plausible neighbours that mean nothing.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_exam_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();

  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;

/** A school with a branch, a class, an exam and a draft paper for 80 marks. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `exam-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  // branch_code_shape wants upper case, digits and hyphens, 16 at most.
  const code = `X${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const c = await db.query(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 9', '2026-27', 9) RETURNING id`,
    [tenant, branch],
  );
  const classId = c.rows[0].id;

  const e = await db.query(
    `INSERT INTO exam (tenant_id, class_id, academic_year, term_label, name, starts_on, ends_on)
     VALUES ($1, $2, '2026-27', 'Term 2', $3, '2027-03-01', '2027-03-12') RETURNING id`,
    [tenant, classId, `Term 2 ${stamp}`],
  );
  const exam = e.rows[0].id;

  /*
   * A real subject, because `subject_id` is a real composite foreign key.
   *
   * This fixture used to mint a bare uuid, and the migration said at length
   * that it had to - the branch was cut from a main that had no `subject`
   * table. It has had one since 0029. The key is wired up now, so a made-up
   * uuid is refused here exactly as another school's subject would be.
   */
  const sub = await db.query(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
     VALUES ($1, $2, '2026-27', $3, 'Mathematics', 1) RETURNING id`,
    [tenant, branch, `MATH-${stamp}`.slice(0, 20)],
  );
  const subject = sub.rows[0].id;

  const p = await db.query(
    `INSERT INTO exam_paper
       (tenant_id, exam_id, subject_id, total_marks, duration_minutes,
        chapter_weightage, drafted_by_label)
     VALUES ($1, $2, $3, 80, 180, $4, 'S. Rao')
     RETURNING id`,
    [
      tenant,
      exam,
      subject,
      JSON.stringify({ Quadratics: 30, Polynomials: 25, Geometry: 25, Statistics: 20 }),
    ],
  );

  return { tenant, branch, classId, exam, subject, paper: p.rows[0].id };
}

/** A bank item. Approved and school-authored unless told otherwise. */
async function bankItem(s, overrides = {}) {
  const row = {
    origin: 'school_authored',
    review_state: 'approved',
    approved_by_label: 'S. Rao',
    approved_at: new Date().toISOString(),
    ai_proposal_id: null,
    question_type: 'short',
    difficulty: 'medium',
    marks: 4,
    prompt: 'Solve x^2 - 5x + 6 = 0.',
    answer_key: 'x = 2 or x = 3',
    options: null,
    embedding: null,
    embedding_model: null,
    embedded_at: null,
    branch_id: null,
    ...overrides,
  };

  const { rows } = await db.query(
    `INSERT INTO question_bank_item
       (tenant_id, branch_id, subject_id, chapter, question_type, difficulty, marks,
        prompt, options, answer_key, origin, ai_proposal_id, review_state,
        approved_by_label, approved_at, embedding, embedding_model, embedded_at)
     VALUES ($1, $2, $3, 'Quadratics', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     RETURNING id`,
    [
      s.tenant,
      row.branch_id,
      s.subject,
      row.question_type,
      row.difficulty,
      row.marks,
      row.prompt,
      row.options,
      row.answer_key,
      row.origin,
      row.ai_proposal_id,
      row.review_state,
      row.approved_by_label,
      row.approved_at,
      row.embedding,
      row.embedding_model,
      row.embedded_at,
    ],
  );
  return rows[0].id;
}

/** One question on a paper. */
async function paperItem(s, { ordinal, marks, ...overrides }) {
  const row = {
    bank_item_id: null,
    prompt: null,
    options: null,
    answer_key: null,
    origin: 'teacher_written',
    ai_proposal_id: null,
    confirmed_by_label: null,
    confirmed_at: null,
    ...overrides,
  };

  const { rows } = await db.query(
    `INSERT INTO exam_paper_item
       (tenant_id, paper_id, ordinal, bank_item_id, prompt, options, answer_key, marks,
        origin, ai_proposal_id, confirmed_by_label, confirmed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id`,
    [
      s.tenant,
      s.paper,
      ordinal,
      row.bank_item_id,
      row.prompt,
      row.options,
      row.answer_key,
      marks,
      row.origin,
      row.ai_proposal_id,
      row.confirmed_by_label,
      row.confirmed_at,
    ],
  );
  return rows[0].id;
}

/**
 * An accepted 'paper' proposal about this school's paper: what a model's
 * question on a paper has to name since 0120. Written as the owner (a
 * superuser in this file); the API's route is services/api's to test.
 */
async function acceptedDraft(s) {
  const user = await db.query(
    "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'S. Rao', $2) RETURNING id",
    [s.tenant, `rao-${randomUUID()}@example.test`],
  );
  const filed = await db.query(
    `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
     VALUES ($1, 'paper', 'exam_paper', $2, '{}', '[{"signal":"bank_gap","detail":"Drafted."}]',
             'fake/paper-1')
     RETURNING id`,
    [s.tenant, s.paper],
  );
  await db.query(
    `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'S. Rao',
            confirmed_at = now()
      WHERE id = $1`,
    [filed.rows[0].id, user.rows[0].id],
  );
  return filed.rows[0].id;
}

/**
 * An accepted 'quiz' proposal for this school's subject (S4-AI-07, 0179): what
 * a model's question in the bank has to name.
 */
async function acceptedQuiz(s, { subject = s.subject, status = 'accepted' } = {}) {
  const user = await db.query(
    "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'S. Rao', $2) RETURNING id",
    [s.tenant, `rao-${randomUUID()}@example.test`],
  );
  const filed = await db.query(
    `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
     VALUES ($1, 'quiz', 'content_item', $2, jsonb_build_object('subjectId', $3::text),
             '[{"signal":"lesson_content","detail":"Written from the lesson."}]', 'fake/lesson-1')
     RETURNING id`,
    [s.tenant, randomUUID(), subject],
  );
  if (status === 'accepted') {
    await db.query(
      `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'S. Rao',
              confirmed_at = now()
        WHERE id = $1`,
      [filed.rows[0].id, user.rows[0].id],
    );
  }
  return filed.rows[0].id;
}

/** Fills the paper to exactly its 80 marks with teacher-written questions. */
async function fillToBlueprint(s, { from = 1, marks = 80 } = {}) {
  const each = 10;
  const ids = [];
  for (let i = 0; i < marks / each; i += 1) {
    ids.push(
      await paperItem(s, {
        ordinal: from + i,
        marks: each,
        prompt: `Question ${from + i}`,
        answer_key: 'See solution',
      }),
    );
  }
  return ids;
}

/** Moves a paper through the lifecycle, signing off with a named person. */
async function signOff(s, { by = 'R. Iyer', sealedUntil = '2027-03-18' } = {}) {
  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await db.query(
    `UPDATE exam_paper
        SET status = 'signed_off', signed_off_by_label = $2, signed_off_at = now(),
            sealed_until = $3
      WHERE id = $1`,
    [s.paper, by, sealedUntil],
  );
}

/**
 * Runs `fn` as the application role, scoped to one tenant.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL and outside
 * one it lasts for a single statement - which is how an RLS test passes for
 * entirely the wrong reason: the SELECT runs with no tenant at all, sees
 * nothing, and "another school sees no papers" looks true.
 */
async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

/** Asserts a statement is refused by the named Postgres constraint. */
async function rejects(sql, params, constraint) {
  await assert.rejects(
    db.query(sql, params),
    (error) => {
      assert.equal(
        error.constraint,
        constraint,
        `expected ${constraint}, got ${error.constraint ?? error.message}`,
      );
      return true;
    },
    `${constraint} did not refuse what it exists to refuse`,
  );
}

// ------------------------------------------------------------- happy path

test('an exam, a paper, questions and a sign-off', async () => {
  const s = await school();
  const bank = await bankItem(s, { marks: 20 });

  await paperItem(s, {
    ordinal: 1,
    marks: 20,
    bank_item_id: bank,
    origin: 'bank',
  });
  await fillToBlueprint(s, { from: 2, marks: 60 });

  await signOff(s);

  const { rows } = await db.query(
    `SELECT p.status, p.signed_off_by_label, p.sealed_until,
            (SELECT sum(marks)::int FROM exam_paper_item i WHERE i.paper_id = p.id) AS marks
       FROM exam_paper p WHERE p.id = $1`,
    [s.paper],
  );
  assert.equal(rows[0].status, 'signed_off');
  assert.equal(rows[0].signed_off_by_label, 'R. Iyer');
  assert.equal(rows[0].marks, 80);
});

test('an embedding, the model that made it, and a nearest-neighbour search', async () => {
  const s = await school();
  const vector = (seed) => `[${Array.from({ length: 768 }, (_, i) => (i === seed ? 1 : 0))}]`;

  const near = await bankItem(s, {
    prompt: 'Factorise x^2 - 9.',
    embedding: vector(0),
    embedding_model: 'multilingual-e5-base@1',
    embedded_at: new Date().toISOString(),
  });
  await bankItem(s, {
    prompt: 'Define the median of a data set.',
    embedding: vector(400),
    embedding_model: 'multilingual-e5-base@1',
    embedded_at: new Date().toISOString(),
  });

  // The query the generator makes: given a blueprint slot, what does the bank
  // already cover? `<=>` is cosine distance, which is the operator the hnsw
  // index was built for - `<->` would get a sequential scan and no warning.
  const { rows } = await db.query(
    `SELECT id FROM question_bank_item
      WHERE tenant_id = $1 AND embedding IS NOT NULL
      ORDER BY embedding <=> $2::vector LIMIT 1`,
    [s.tenant, vector(0)],
  );
  assert.equal(rows[0].id, near);
});

// ------------------------------- AI proposes, a human commits (the whole item)

test('a paper carrying a question no person confirmed cannot be signed off', async () => {
  /*
   * The non-negotiable, as the database sees it. This runs as the owner - a
   * superuser, the most privileged thing in the system, bypassing every policy
   * - and the sign-off is still refused. There is no connection string that
   * gets a model's output onto a sealed paper.
   */
  const s = await school();
  await paperItem(s, {
    ordinal: 1,
    marks: 80,
    prompt: 'A quadratic word problem the model wrote.',
    answer_key: 'x = 7',
    origin: 'ai_drafted',
    ai_proposal_id: await acceptedDraft(s),
  });

  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await assert.rejects(
    db.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R. Iyer',
              signed_off_at = now(), sealed_until = '2027-03-18' WHERE id = $1`,
      [s.paper],
    ),
    /1 question\(s\) a model wrote and nobody confirmed/,
  );

  const { rows } = await db.query('SELECT status FROM exam_paper WHERE id = $1', [s.paper]);
  assert.equal(rows[0].status, 'in_review', 'the refused sign-off sealed the paper anyway');
});

test('and with a person named on it, the same paper goes through', async () => {
  // The half that makes the test above mean something: without it, "refused"
  // is satisfied by a sign-off that never works at all.
  const s = await school();
  await paperItem(s, {
    ordinal: 1,
    marks: 80,
    prompt: 'A quadratic word problem the model wrote.',
    answer_key: 'x = 7',
    origin: 'ai_drafted',
    ai_proposal_id: await acceptedDraft(s),
    confirmed_by_label: 'S. Rao',
    confirmed_at: new Date().toISOString(),
  });

  await signOff(s);
  const { rows } = await db.query('SELECT status FROM exam_paper WHERE id = $1', [s.paper]);
  assert.equal(rows[0].status, 'signed_off');
});

test('anything a model wrote has to name the proposal it came from', async () => {
  const s = await school();

  await rejects(
    `INSERT INTO question_bank_item
       (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt,
        answer_key, origin)
     VALUES ($1, $2, 'Quadratics', 'short', 'medium', 4, 'Generated.', 'x = 2', 'ai_drafted')`,
    [s.tenant, s.subject],
    'question_bank_item_ai_draft_names_its_proposal',
  );

  await rejects(
    `INSERT INTO exam_paper_item
       (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Generated.', 'x = 2', 10, 'ai_drafted')`,
    [s.tenant, s.paper],
    'exam_paper_item_ai_draft_names_its_proposal',
  );
});

test('a model’s question names an accepted paper proposal about this very paper (0120)', async () => {
  const s = await school();
  const insert = (proposalId) =>
    db.query(
      `INSERT INTO exam_paper_item
         (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin, ai_proposal_id)
       VALUES ($1, $2, 1, 'Generated.', 'x = 2', 10, 'ai_drafted', $3)`,
      [s.tenant, s.paper, proposalId],
    );

  // A proposal that does not exist: the trigger finds none (and the foreign
  // key behind it would refuse it too).
  await assert.rejects(insert(randomUUID()), /not an accepted paper draft for this paper/);

  // One that exists but nobody accepted: the trigger, even for the owner.
  const filed = await db.query(
    `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
     VALUES ($1, 'paper', 'exam_paper', $2, '{}', '[{"signal":"bank_gap","detail":"Drafted."}]',
             'fake/paper-1')
     RETURNING id`,
    [s.tenant, s.paper],
  );
  await assert.rejects(insert(filed.rows[0].id), /not an accepted paper draft for this paper/);

  // Accepted, but about another paper: still refused.
  const other = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO exam_paper_item
         (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin, ai_proposal_id)
       VALUES ($1, $2, 1, 'Generated.', 'x = 2', 10, 'ai_drafted', $3)`,
      [other.tenant, other.paper, await acceptedDraft(s)],
    ),
    (e) => e.constraint === 'exam_paper_item_proposal_same_tenant' || /not an accepted/.test(e.message),
  );

  // Accepted and about this paper: written.
  await insert(await acceptedDraft(s));
});

test('a bank item cannot be approved without a person, and a draft cannot carry one', async () => {
  const s = await school();
  const item = await bankItem(s, {
    origin: 'ai_drafted',
    ai_proposal_id: await acceptedQuiz(s),
    review_state: 'draft',
    approved_by_label: null,
    approved_at: null,
  });

  // A model can write the row. It cannot approve it, because approving means
  // setting a name and a time that only a person has.
  await rejects(
    "UPDATE question_bank_item SET review_state = 'approved' WHERE id = $1",
    [item],
    'question_bank_item_approval_names_a_person',
  );

  // And the other direction: a draft carrying an approval reads as reviewed.
  await rejects(
    "UPDATE question_bank_item SET approved_at = now(), approved_by_label = 'S. Rao' WHERE id = $1",
    [item],
    'question_bank_item_draft_carries_no_approval',
  );

  await db.query(
    `UPDATE question_bank_item
        SET review_state = 'approved', approved_by_label = 'S. Rao', approved_at = now()
      WHERE id = $1`,
    [item],
  );
  const { rows } = await db.query('SELECT review_state FROM question_bank_item WHERE id = $1', [
    item,
  ]);
  assert.equal(rows[0].review_state, 'approved');
});

test('a model’s question enters the bank as a draft naming an accepted quiz for its subject (0179)', async () => {
  const s = await school();
  const drafted = (overrides) =>
    bankItem(s, {
      origin: 'ai_drafted',
      review_state: 'draft',
      approved_by_label: null,
      approved_at: null,
      ...overrides,
    });

  // No such proposal: the foreign key.
  await assert.rejects(drafted({ ai_proposal_id: randomUUID() }), (e) =>
    e.constraint === 'question_bank_item_proposal_same_tenant' || /not an accepted quiz/.test(e.message),
  );
  // Filed but nobody confirmed it.
  await assert.rejects(
    drafted({ ai_proposal_id: await acceptedQuiz(s, { status: 'proposed' }) }),
    /not an accepted quiz for this subject/,
  );
  // Accepted, but for another subject.
  await assert.rejects(
    drafted({ ai_proposal_id: await acceptedQuiz(s, { subject: randomUUID() }) }),
    /not an accepted quiz for this subject/,
  );
  // Accepted and for this subject, but arriving approved: even the owner cannot.
  await assert.rejects(
    drafted({
      ai_proposal_id: await acceptedQuiz(s),
      review_state: 'approved',
      approved_by_label: 'S. Rao',
      approved_at: new Date().toISOString(),
    }),
    /enters the bank as a draft/,
  );
  // Another school's accepted quiz: the composite key.
  const other = await school();
  await assert.rejects(drafted({ ai_proposal_id: await acceptedQuiz(other, { subject: s.subject }) }), (e) =>
    e.constraint === 'question_bank_item_proposal_same_tenant' || /not an accepted quiz/.test(e.message),
  );

  const id = await drafted({ ai_proposal_id: await acceptedQuiz(s) });
  const { rows } = await db.query('SELECT review_state FROM question_bank_item WHERE id = $1', [id]);
  assert.equal(rows[0].review_state, 'draft');
});

test('a model’s notes enter the library pending, naming accepted notes about their lesson (0178)', async () => {
  const s = await school();
  const lesson = await db.query(
    "INSERT INTO content_item (tenant_id, kind, title) VALUES ($1, 'notes', 'Quadratics') RETURNING id",
    [s.tenant],
  );
  const lessonId = lesson.rows[0].id;
  const notesProposal = async (entityId, accept = true) => {
    const user = await db.query(
      "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'S. Rao', $2) RETURNING id",
      [s.tenant, `rao-${randomUUID()}@example.test`],
    );
    const { rows } = await db.query(
      `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, 'notes', 'content_item', $2, '{}',
               '[{"signal":"lesson_content","detail":"Written from the lesson."}]', 'fake/lesson-1')
       RETURNING id`,
      [s.tenant, entityId],
    );
    if (accept) {
      await db.query(
        `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'S. Rao',
                confirmed_at = now() WHERE id = $1`,
        [rows[0].id, user.rows[0].id],
      );
    }
    return rows[0].id;
  };
  const notes = (proposalId, { origin = 'ai' } = {}) =>
    db.query(
      `INSERT INTO content_item (tenant_id, kind, title, origin, body, derived_from_id, ai_proposal_id)
       VALUES ($1, 'notes', 'Notes: Quadratics', $2, '# Quadratics', $3, $4)
       RETURNING id`,
      [s.tenant, origin, lessonId, proposalId],
    );

  await assert.rejects(notes(await notesProposal(lessonId, false)), /not accepted notes for this lesson/);
  await assert.rejects(notes(await notesProposal(randomUUID())), /not accepted notes for this lesson/);
  await assert.rejects(notes(await notesProposal(lessonId), { origin: 'staff' }), /Only notes a model wrote/);

  const filed = await notes(await notesProposal(lessonId));
  const { rows } = await db.query(
    'SELECT school_review_state, derived_from_id FROM content_item WHERE id = $1',
    [filed.rows[0].id],
  );
  assert.deepEqual(rows[0], { school_review_state: 'pending', derived_from_id: lessonId });

  // A body is for notes, and only notes.
  await assert.rejects(
    db.query(
      "INSERT INTO content_item (tenant_id, kind, title, body, duration_seconds) VALUES ($1, 'video', 'V', 'x', 60)",
      [s.tenant],
    ),
    (e) => e.constraint === 'content_item_body_is_for_notes',
  );
});

test('a bank question that is still a draft cannot be signed off either', async () => {
  // The same rule one level down, and the hole an "it came from the bank, so
  // it must be fine" assumption leaves open.
  const s = await school();
  const item = await bankItem(s, {
    marks: 80,
    origin: 'ai_drafted',
    ai_proposal_id: await acceptedQuiz(s),
    review_state: 'draft',
    approved_by_label: null,
    approved_at: null,
  });
  await paperItem(s, { ordinal: 1, marks: 80, bank_item_id: item, origin: 'bank' });

  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await assert.rejects(
    db.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R. Iyer',
              signed_off_at = now(), sealed_until = '2027-03-18' WHERE id = $1`,
      [s.paper],
    ),
    /1 bank question\(s\) that are not approved/,
  );
});

test('a retired question is refused at sign-off, not merely skipped', async () => {
  // "Retired items skipped - poor discrimination in past use." A preference a
  // generator holds is a preference a different code path forgets.
  const s = await school();
  const item = await bankItem(s, { marks: 80 });
  await paperItem(s, { ordinal: 1, marks: 80, bank_item_id: item, origin: 'bank' });
  await db.query(
    `UPDATE question_bank_item
        SET review_state = 'retired', retired_at = now(), retired_reason = 'Poor discrimination'
      WHERE id = $1`,
    [item],
  );

  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await assert.rejects(
    db.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R. Iyer',
              signed_off_at = now(), sealed_until = '2027-03-18' WHERE id = $1`,
      [s.paper],
    ),
    /bank question\(s\) that are not approved/,
  );
});

test('a paper whose questions do not add up to the blueprint is refused', async () => {
  // A child holding an 80-mark paper worth 74, in the hall, with no way to
  // raise it.
  const s = await school();
  await fillToBlueprint(s, { marks: 70 });

  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await assert.rejects(
    db.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R. Iyer',
              signed_off_at = now(), sealed_until = '2027-03-18' WHERE id = $1`,
      [s.paper],
    ),
    /come to 70 marks and the blueprint says 80/,
  );
});

// --------------------------------------------------------------- the seal

test('a signed-off paper is sealed', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await signOff(s);

  await assert.rejects(
    db.query('UPDATE exam_paper SET total_marks = 100 WHERE id = $1', [s.paper]),
    /A signed-off exam paper is sealed/,
  );
  await assert.rejects(
    db.query("UPDATE exam_paper SET status = 'draft' WHERE id = $1", [s.paper]),
    /A signed-off exam paper cannot go back to draft/,
  );
  await assert.rejects(db.query('DELETE FROM exam_paper WHERE id = $1', [s.paper]), /cannot be deleted/);
});

test('and so are its questions, which is where a seal on the cover alone fails', async () => {
  /*
   * Without the guard on the items the paper row would be immutable while Q12
   * was quietly replaced the night before the exam, and the sign-off would
   * still be sitting there saying somebody had read it.
   */
  const s = await school();
  const items = await fillToBlueprint(s);
  await signOff(s);

  await assert.rejects(
    db.query("UPDATE exam_paper_item SET prompt = 'Something else' WHERE id = $1", [items[0]]),
    /questions of a signed-off exam paper cannot be changed/,
  );
  await assert.rejects(
    db.query('DELETE FROM exam_paper_item WHERE id = $1', [items[0]]),
    /questions of a signed-off exam paper cannot be changed/,
  );
  await assert.rejects(
    paperItem(s, { ordinal: 99, marks: 5, prompt: 'A late addition', answer_key: 'x' }),
    /questions of a signed-off exam paper cannot be changed/,
  );
});

test('withdrawal is the one move a sealed paper allows, and it keeps the signature', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await signOff(s);

  await db.query("UPDATE exam_paper SET status = 'withdrawn' WHERE id = $1", [s.paper]);
  const { rows } = await db.query(
    'SELECT status, signed_off_by_label FROM exam_paper WHERE id = $1',
    [s.paper],
  );
  assert.equal(rows[0].status, 'withdrawn');
  // Withdrawing rather than deleting is the whole point: both the paper and
  // the name of whoever sealed it stay on the record.
  assert.equal(rows[0].signed_off_by_label, 'R. Iyer');
});

test('a superseding version is how a sealed paper is corrected', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await signOff(s);

  const { rows } = await db.query(
    `INSERT INTO exam_paper
       (tenant_id, exam_id, subject_id, version, supersedes_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, 2, $4, 80, 180) RETURNING id, status`,
    [s.tenant, s.exam, s.subject, s.paper],
  );
  assert.equal(rows[0].status, 'draft');

  // And the version it replaces cannot be removed from under it.
  await assert.rejects(db.query('DELETE FROM exam_paper WHERE id = $1', [s.paper]), /cannot be deleted/);
});

test('the lifecycle refuses a jump straight to sign-off', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await assert.rejects(
    db.query(
      `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'R. Iyer',
              signed_off_at = now(), sealed_until = '2027-03-18' WHERE id = $1`,
      [s.paper],
    ),
    /cannot go from draft to signed_off/,
  );
});

test('a sign-off with nobody named on it is refused before the guard is reached', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [s.paper]);
  await rejects(
    "UPDATE exam_paper SET status = 'signed_off' WHERE id = $1",
    [s.paper],
    'exam_paper_signoff_names_a_person',
  );
});

test('a draft cannot carry a signature', async () => {
  const s = await school();
  await rejects(
    "UPDATE exam_paper SET signed_off_at = now(), signed_off_by_label = 'R. Iyer' WHERE id = $1",
    [s.paper],
    'exam_paper_unsigned_carries_no_signature',
  );
});

// ------------------------------------------------------------- the blueprint

test('a difficulty mix that does not sum to 100 is not a mix', async () => {
  const s = await school();
  await rejects(
    'UPDATE exam_paper SET easy_pct = 40, medium_pct = 50, hard_pct = 20 WHERE id = $1',
    [s.paper],
    'exam_paper_difficulty_mix_sums',
  );
});

test('a chapter weightage that does not sum to 100 is refused', async () => {
  const s = await school();
  await rejects(
    'UPDATE exam_paper SET chapter_weightage = $2 WHERE id = $1',
    [s.paper, JSON.stringify({ Quadratics: 30, Statistics: 20 })],
    'exam_paper_weightage_sums',
  );

  // Empty is allowed: a blueprint that does not constrain chapters.
  await db.query("UPDATE exam_paper SET chapter_weightage = '{}'::jsonb WHERE id = $1", [s.paper]);
});

test('a weightage that is not an object at all is refused', async () => {
  const s = await school();
  await rejects(
    'UPDATE exam_paper SET chapter_weightage = $2 WHERE id = $1',
    [s.paper, JSON.stringify([30, 70])],
    'exam_paper_weightage_is_an_object',
  );
});

test('an unknown question type cannot get into a blueprint', async () => {
  const s = await school();
  await rejects(
    "UPDATE exam_paper SET question_types = ARRAY['mcq', 'viva'] WHERE id = $1",
    [s.paper],
    'exam_paper_question_types_known',
  );
});

test('a paper worth nothing, lasting no time, is refused', async () => {
  const s = await school();
  await rejects('UPDATE exam_paper SET total_marks = 0 WHERE id = $1', [s.paper],
    'exam_paper_total_marks_positive');
  await rejects('UPDATE exam_paper SET duration_minutes = 0 WHERE id = $1', [s.paper],
    'exam_paper_duration_positive');
});

test('a set label is one capital letter, and a version pair is unique', async () => {
  const s = await school();
  await rejects("UPDATE exam_paper SET set_label = 'set b' WHERE id = $1", [s.paper],
    'exam_paper_set_label_shape');

  await rejects(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, 80, 180)`,
    [s.tenant, s.exam, s.subject],
    'exam_paper_version_unique',
  );
});

test('an exam window that ends before it starts is refused', async () => {
  const s = await school();
  await rejects(
    "UPDATE exam SET ends_on = '2027-02-01' WHERE id = $1",
    [s.exam],
    'exam_window_ordered',
  );
});

test('marks posted with nobody named on them are refused', async () => {
  // "Marks posted: never committed without a named person."
  const s = await school();
  await rejects(
    'UPDATE exam SET marks_posted_at = now() WHERE id = $1',
    [s.exam],
    'exam_marks_posted_names_a_person',
  );
});

// ----------------------------------------------------------------- the bank

test('an embedding of the wrong dimension is refused', async () => {
  /*
   * The one failure in this file that is silent rather than loud. A `vector`
   * column with no declared length accepts 3 dimensions and 768 alike; mixing
   * two embedding spaces does not error when queried, it returns plausible
   * neighbours that mean nothing, and nobody notices because the results are
   * still questions about mathematics.
   */
  const s = await school();
  await assert.rejects(
    bankItem(s, {
      embedding: '[1,2,3]',
      embedding_model: 'some-other-model@1',
      embedded_at: new Date().toISOString(),
    }),
    /expected 768 dimensions, not 3/,
  );

  // And 769 is refused from the other side, so the check is the dimension and
  // not a floor on it.
  await assert.rejects(
    bankItem(s, {
      embedding: `[${Array.from({ length: 769 }, () => 0)}]`,
      embedding_model: 'some-other-model@1',
      embedded_at: new Date().toISOString(),
    }),
    /expected 768 dimensions, not 769/,
  );
});

test('a vector with no model beside it is refused', async () => {
  const s = await school();
  await assert.rejects(
    bankItem(s, { embedding: `[${Array.from({ length: 768 }, () => 0)}]` }),
    (error) => {
      assert.equal(error.constraint, 'question_bank_item_embedding_names_its_model');
      return true;
    },
  );

  // And a model name with no vector describes nothing.
  await assert.rejects(
    bankItem(s, { embedding_model: 'multilingual-e5-base@1' }),
    (error) => {
      assert.equal(error.constraint, 'question_bank_item_embedding_names_its_model');
      return true;
    },
  );
});

test('an MCQ with fewer than two options is not a multiple choice question', async () => {
  const s = await school();
  await assert.rejects(
    bankItem(s, { question_type: 'mcq', options: JSON.stringify(['only one']) }),
    (error) => {
      assert.equal(error.constraint, 'question_bank_item_mcq_has_options');
      return true;
    },
  );

  const ok = await bankItem(s, {
    question_type: 'mcq',
    options: JSON.stringify(['2 and 3', '1 and 6', '-2 and -3', 'No real roots']),
  });
  assert.ok(ok);
});

test('a discrimination outside [-1, 1] and a difficulty outside [0, 100] are refused', async () => {
  const s = await school();
  const item = await bankItem(s);
  await rejects('UPDATE question_bank_item SET discrimination = 1.5 WHERE id = $1', [item],
    'question_bank_item_discrimination_range');
  await rejects('UPDATE question_bank_item SET observed_difficulty_pct = 101 WHERE id = $1', [item],
    'question_bank_item_observed_difficulty_range');

  // A negative discrimination is legal and meaningful: the children who
  // understood the subject got it wrong, which is usually bad wording.
  await db.query('UPDATE question_bank_item SET discrimination = -0.4 WHERE id = $1', [item]);
});

test('an unknown difficulty, type or origin cannot be written', async () => {
  const s = await school();
  const item = await bankItem(s);
  await rejects("UPDATE question_bank_item SET difficulty = 'brutal' WHERE id = $1", [item],
    'question_bank_item_difficulty_known');
  await rejects("UPDATE question_bank_item SET question_type = 'viva' WHERE id = $1", [item],
    'question_bank_item_question_type_known');
  await rejects("UPDATE question_bank_item SET origin = 'somewhere' WHERE id = $1", [item],
    'question_bank_item_origin_known');
  await rejects("UPDATE question_bank_item SET bloom_level = 7 WHERE id = $1", [item],
    'question_bank_item_bloom_level_range');
});

test('a retired item has a time, and an unretired one does not', async () => {
  const s = await school();
  const item = await bankItem(s);
  await rejects("UPDATE question_bank_item SET review_state = 'retired' WHERE id = $1", [item],
    'question_bank_item_retired_has_a_time');
  await rejects('UPDATE question_bank_item SET retired_at = now() WHERE id = $1', [item],
    'question_bank_item_retired_has_a_time');
});

// ------------------------------------------------------- the paper's questions

test('a question is a bank reference or a body, never both and never neither', async () => {
  const s = await school();
  const bank = await bankItem(s);

  await rejects(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, bank_item_id, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, $3, 'And also this', 'x', 10, 'bank')`,
    [s.tenant, s.paper, bank],
    'exam_paper_item_bank_item_or_body',
  );

  await rejects(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, marks, origin)
     VALUES ($1, $2, 1, 10, 'teacher_written')`,
    [s.tenant, s.paper],
    'exam_paper_item_bank_item_or_body',
  );
});

test("a question claiming the bank has to come from it, and vice versa", async () => {
  const s = await school();
  const bank = await bankItem(s);

  await rejects(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, bank_item_id, marks, origin)
     VALUES ($1, $2, 1, $3, 10, 'teacher_written')`,
    [s.tenant, s.paper, bank],
    'exam_paper_item_bank_origin_has_a_bank_item',
  );
});

test('a question printed on the paper carries its own answer', async () => {
  const s = await school();
  await rejects(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, marks, origin)
     VALUES ($1, $2, 1, 'Prove it.', 10, 'teacher_written')`,
    [s.tenant, s.paper],
    'exam_paper_item_body_has_an_answer',
  );
});

test('Q7 appears once, and a reorder can still swap two of them', async () => {
  const s = await school();
  const items = await fillToBlueprint(s);

  await rejects(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'A second question one', 'x', 10, 'teacher_written')`,
    [s.tenant, s.paper],
    'exam_paper_item_ordinal_unique',
  );

  /*
   * And the reason the constraint is DEFERRABLE: swapping two ordinals is the
   * ordinary operation here, and the first UPDATE of the pair collides against
   * an immediate unique constraint however the caller orders it.
   */
  await db.query('BEGIN');
  await db.query('SET CONSTRAINTS exam_paper_item_ordinal_unique DEFERRED');
  await db.query('UPDATE exam_paper_item SET ordinal = 2 WHERE id = $1', [items[0]]);
  await db.query('UPDATE exam_paper_item SET ordinal = 1 WHERE id = $1', [items[1]]);
  await db.query('COMMIT');

  const { rows } = await db.query(
    'SELECT ordinal FROM exam_paper_item WHERE id = $1',
    [items[1]],
  );
  assert.equal(rows[0].ordinal, 1);
});

test('a confirmation names a person and a time, or neither', async () => {
  const s = await school();
  const item = await paperItem(s, {
    ordinal: 1,
    marks: 10,
    prompt: 'Prove it.',
    answer_key: 'See solution',
  });
  await rejects(
    'UPDATE exam_paper_item SET confirmed_at = now() WHERE id = $1',
    [item],
    'exam_paper_item_confirmation_names_a_person',
  );
});

test('a bank item a paper points at cannot be deleted out from under it', async () => {
  // A paper from 2024 pointing at a question that is gone is a mark sheet that
  // cannot show what it marked. Retire, do not delete.
  const s = await school();
  const bank = await bankItem(s, { marks: 80 });
  await paperItem(s, { ordinal: 1, marks: 80, bank_item_id: bank, origin: 'bank' });

  await assert.rejects(
    db.query('DELETE FROM question_bank_item WHERE id = $1', [bank]),
    /exam_paper_item_bank_item_same_tenant/,
  );
});

test('a draft paper takes its questions with it when it goes', async () => {
  const s = await school();
  await fillToBlueprint(s);
  await db.query('DELETE FROM exam_paper WHERE id = $1', [s.paper]);

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM exam_paper_item WHERE paper_id = $1',
    [s.paper],
  );
  assert.equal(rows[0].c, 0);
});

// --------------------------------------------------------------------- RLS

test('a school sees its own exams, papers, questions and bank', async () => {
  // The half that makes the next test mean something: without it, "sees none
  // of another school's" is satisfied by seeing nothing at all.
  const mine = await school();
  const bank = await bankItem(mine);
  const item = await paperItem(mine, {
    ordinal: 1,
    marks: 80,
    bank_item_id: bank,
    origin: 'bank',
  });

  const seen = await asTenant(mine.tenant, async () => ({
    exams: (await app.query('SELECT id FROM exam')).rows,
    papers: (await app.query('SELECT id FROM exam_paper')).rows,
    items: (await app.query('SELECT id FROM exam_paper_item')).rows,
    bank: (await app.query('SELECT id FROM question_bank_item')).rows,
  }));

  assert.ok(seen.exams.some((r) => r.id === mine.exam));
  assert.ok(seen.papers.some((r) => r.id === mine.paper));
  assert.ok(seen.items.some((r) => r.id === item));
  assert.ok(seen.bank.some((r) => r.id === bank));
});

test('another school sees none of them', async () => {
  const mine = await school();
  const theirs = await school();
  const theirBank = await bankItem(theirs);
  const theirItem = await paperItem(theirs, {
    ordinal: 1,
    marks: 80,
    bank_item_id: theirBank,
    origin: 'bank',
  });

  const seen = await asTenant(mine.tenant, async () => ({
    exams: (await app.query('SELECT id FROM exam WHERE id = $1', [theirs.exam])).rows,
    papers: (await app.query('SELECT id FROM exam_paper WHERE id = $1', [theirs.paper])).rows,
    items: (await app.query('SELECT id FROM exam_paper_item WHERE id = $1', [theirItem])).rows,
    bank: (await app.query('SELECT id FROM question_bank_item WHERE id = $1', [theirBank])).rows,
  }));

  assert.equal(seen.exams.length, 0, "one school's exams are visible to another");
  assert.equal(seen.papers.length, 0, "one school's papers are visible to another");
  assert.equal(seen.items.length, 0, "one school's questions are visible to another");
  assert.equal(seen.bank.length, 0, "one school's question bank is visible to another");
});

test('a vector search cannot reach across schools either', async () => {
  /*
   * The index is single-column - pgvector's hnsw takes no leading scalar key -
   * so a nearest-neighbour query is evaluated over every school's vectors and
   * filtered afterwards by row level security. This is the test that the
   * filtering actually happens: the nearest vector in the database belongs to
   * somebody else, and the caller gets nothing rather than it.
   */
  const mine = await school();
  const theirs = await school();
  const needle = `[${Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))}]`;

  await bankItem(theirs, {
    prompt: "Another school's question, and the closest vector in the table.",
    embedding: needle,
    embedding_model: 'multilingual-e5-base@1',
    embedded_at: new Date().toISOString(),
  });

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query(
      `SELECT id FROM question_bank_item
        WHERE embedding IS NOT NULL ORDER BY embedding <=> $1::vector LIMIT 5`,
      [needle],
    );
    return result.rows;
  });
  assert.equal(rows.length, 0);
});

test('no tenant means no rows, rather than every row', async () => {
  await school();
  const rows = await asTenant('', async () => {
    const result = await app.query('SELECT id FROM exam_paper');
    return result.rows;
  });
  assert.equal(rows.length, 0);
});

test('a paper cannot be written into another school', async () => {
  // The write side of the same policy. Reading nothing is half of isolation;
  // the other half is that a handler with the wrong tenant in hand cannot
  // plant a row in somebody else's school.
  const mine = await school();
  const theirs = await school();

  await asTenant(mine.tenant, async () => {
    await assert.rejects(
      app.query(
        `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
         VALUES ($1, $2, $3, 80, 180)`,
        [theirs.tenant, theirs.exam, theirs.subject],
      ),
      /row-level security/,
    );
  });
});

test("a bank item cannot reference another school's branch", async () => {
  // The composite foreign key doing its job: branch_id is resolved as
  // (tenant_id, branch_id), so a branch belonging to another school is not a
  // branch this row can name.
  const mine = await school();
  const theirs = await school();

  await assert.rejects(
    bankItem(mine, { branch_id: theirs.branch }),
    /question_bank_item_branch_same_tenant/,
  );
});

test("an exam cannot hang off another school's class", async () => {
  const mine = await school();
  const theirs = await school();

  await assert.rejects(
    db.query(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Smuggled', '2027-03-01', '2027-03-02')`,
      [mine.tenant, theirs.classId],
    ),
    /exam_class_same_tenant/,
  );
});

// ---------------------------------------------------------------- the index

test('the vector index is hnsw with the cosine operator class', async () => {
  /*
   * Asserted rather than assumed, because the choice has consequences nothing
   * else would catch. An ivfflat index built in a migration against an empty
   * table produces one useless list and stays that way until somebody
   * remembers to REINDEX - a performance cliff with no error message and no
   * owner. And the operator class decides which query can use the index at
   * all: built for cosine, an ORDER BY written with `<->` gets a sequential
   * scan and no warning.
   */
  const { rows } = await db.query(`
    SELECT am.amname, opc.opcname
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indexrelid
      JOIN pg_am am ON am.oid = c.relam
      JOIN pg_opclass opc ON opc.oid = i.indclass[0]
     WHERE c.relname = 'question_bank_item_embedding_hnsw'
  `);
  assert.equal(rows.length, 1, 'the embedding index is missing');
  assert.equal(rows[0].amname, 'hnsw');
  assert.equal(rows[0].opcname, 'vector_cosine_ops');
});

test('a paper cannot be set on another school’s subject', async () => {
  /*
   * The whole point of the composite key. `subject_id` alone is a uuid, and
   * a uuid is writable with any value at all - including one that names a
   * real subject belonging to a different school. Referencing
   * (tenant_id, subject_id) makes that unwritable rather than merely
   * unlikely, which is what "multi-tenant by row" has to mean in a column
   * nobody is watching.
   */
  const mine = await school();
  const theirs = await school();

  await assert.rejects(
    () =>
      db.query(
        `INSERT INTO exam_paper
           (tenant_id, exam_id, subject_id, total_marks, duration_minutes,
            chapter_weightage, drafted_by_label)
         VALUES ($1, $2, $3, 80, 180, $4, 'S. Rao')`,
        [mine.tenant, mine.exam, theirs.subject, JSON.stringify({ Algebra: 100 })],
      ),
    (error) => {
      assert.equal(error.constraint, 'exam_paper_subject_same_tenant');
      return true;
    },
    'a subject from another school is refused by the database, not by a handler',
  );

  // And the same subject from its own school is accepted, so the test is
  // about the tenant and not about the uuid being unknown.
  await assert.doesNotReject(() =>
    db.query(
      `INSERT INTO exam_paper
         (tenant_id, exam_id, subject_id, total_marks, duration_minutes,
          chapter_weightage, drafted_by_label, set_label)
       VALUES ($1, $2, $3, 80, 180, $4, 'S. Rao', 'B')`,
      [mine.tenant, mine.exam, mine.subject, JSON.stringify({ Algebra: 100 })],
    ),
  );
});
