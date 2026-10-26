import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * 0074: practice sets and attempts, held by the database rather than by the
 * code that happens to be careful today.
 *
 *   - Only approved, multiple choice questions of the set's subject, from a
 *     bank the set's campus may use.
 *   - A suggested set needs a practice proposal somebody accepted, about the
 *     same pupil - refused for the owner too.
 *   - A set is written once and withdrawn at most once; its questions and its
 *     attempts are never changed or deleted by the API.
 *   - An attempt is stored once per pupil and key, and its numbers add up.
 *   - Another school's rows are invisible.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_prac_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [`prac-${stamp}`]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `P${n}-MAIN`],
  );
  const east = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `P${n}-EAST`],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 10', '2026-27', 10) RETURNING id`,
    [tenant, branch],
  );
  const section = await one(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenant, classId],
  );
  const student = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Asha', $4) RETURNING id`,
    [tenant, branch, `A-${stamp}`, section],
  );
  const other = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Rohan', $4) RETURNING id`,
    [tenant, branch, `B-${stamp}`, section],
  );
  const teacher = await one(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenant, 'Ms Iyer', `iyer-${stamp}@example.com`],
  );
  const subject = async (b, code) =>
    one(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', $3, $3) RETURNING id`,
      [tenant, b, code],
    );
  const maths = await subject(branch, 'MATH');
  const science = await subject(branch, 'SCI');

  const bank = (over = {}) => {
    const row = {
      branch_id: null,
      subject_id: maths,
      question_type: 'mcq',
      options: JSON.stringify(['2 and 3', '1 and 6']),
      review_state: 'approved',
      ...over,
    };
    const approved = row.review_state === 'approved';
    return one(
      `INSERT INTO question_bank_item
         (tenant_id, branch_id, subject_id, chapter, question_type, difficulty, marks, prompt,
          options, answer_key, origin, review_state, approved_by_label, approved_at)
       VALUES ($1, $2, $3, 'Quadratics', $4, 'easy', 1, 'Roots?', $5, '2 and 3',
               'school_authored', $6, $7, $8)
       RETURNING id`,
      [
        tenant,
        row.branch_id,
        row.subject_id,
        row.question_type,
        row.options,
        row.review_state,
        approved ? 'Head' : null,
        approved ? new Date() : null,
      ],
    );
  };

  return {
    tenant,
    branch,
    east,
    section,
    student,
    other,
    teacher,
    maths,
    science,
    items: {
      ok: await bank(),
      ok2: await bank(),
      draft: await bank({ review_state: 'draft' }),
      long: await bank({ question_type: 'long', options: null }),
      science: await bank({ subject_id: science }),
      east: await bank({ branch_id: east }),
    },
  };
}

const sectionSet = async (s, over = {}) =>
  (
    await db.query(
      `INSERT INTO practice_set (tenant_id, branch_id, section_id, subject_id, title, source,
                                 created_by, created_by_label)
       VALUES ($1, $2, $3, $4, $5, 'teacher', $6, 'Ms Iyer') RETURNING id`,
      [s.tenant, s.branch, s.section, over.subject ?? s.maths, over.title ?? 'Quadratics', s.teacher],
    )
  ).rows[0].id;

const addItem = (s, setId, itemId, position = 1) =>
  db.query(
    `INSERT INTO practice_set_item (tenant_id, branch_id, set_id, position, bank_item_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [s.tenant, s.branch, setId, position, itemId],
  );

const proposal = async (s, studentId) =>
  (
    await db.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, $2, 'practice', 'student', $3, '{"title":"x"}', '[{"signal":"t","detail":"d"}]', 'fake/deterministic-1')
       RETURNING id`,
      [s.tenant, s.branch, studentId],
    )
  ).rows[0].id;

const suggestedSet = (s, proposalId, studentId) =>
  db.query(
    `INSERT INTO practice_set (tenant_id, branch_id, student_id, subject_id, title, source,
                               ai_proposal_id, created_by, created_by_label)
     VALUES ($1, $2, $3, $4, 'Suggested', 'suggested', $5, $6, 'Ms Iyer') RETURNING id`,
    [s.tenant, s.branch, studentId, s.maths, proposalId, s.teacher],
  );

const attempt = (s, setId, key, over = {}) =>
  db.query(
    `INSERT INTO practice_attempt (tenant_id, branch_id, student_id, set_id, responses, correct,
                                   answered, total, client_ts, recorded_by, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), $9, $10) RETURNING id`,
    [
      s.tenant,
      s.branch,
      over.student ?? s.student,
      setId,
      JSON.stringify(over.responses ?? [{ itemId: s.items.ok, choice: 0, answer: 0, correct: true }]),
      over.correct ?? 1,
      over.answered ?? 1,
      over.total ?? 1,
      s.teacher,
      key,
    ],
  );

test('a proposal may now be of kind practice, and still not of a kind nobody built', async () => {
  const s = await school();
  assert.ok(await proposal(s, s.student));
  await assert.rejects(
    db.query(
      `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, 'verdict', 'student', $2, '{}', '[{"signal":"t","detail":"d"}]', 'm')`,
      [s.tenant, s.student],
    ),
    (error) => error.constraint === 'ai_proposal_kind_known',
  );
});

test('only approved multiple choice questions of the subject and campus go in a set', async () => {
  const s = await school();
  const setId = await sectionSet(s);
  await addItem(s, setId, s.items.ok, 1);

  for (const [item, why] of [
    [s.items.draft, /not approved/],
    [s.items.long, /not multiple choice/],
    [s.items.science, /another subject/],
    [s.items.east, /another campus/],
  ]) {
    await assert.rejects(addItem(s, setId, item, 2), why);
  }
  // The same question twice.
  await assert.rejects(addItem(s, setId, s.items.ok, 3), (e) => e.constraint === 'practice_set_item_once');
});

test('a set is for a section or a pupil, exactly one', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO practice_set (tenant_id, branch_id, section_id, student_id, subject_id, title,
                                 source, created_by, created_by_label)
       VALUES ($1, $2, $3, $4, $5, 'Both', 'teacher', $6, 'Ms Iyer')`,
      [s.tenant, s.branch, s.section, s.student, s.maths, s.teacher],
    ),
    (e) => e.constraint === 'practice_set_for_one_audience',
  );
  // A section set on another campus than its section.
  await assert.rejects(
    db.query(
      `INSERT INTO practice_set (tenant_id, branch_id, section_id, subject_id, title, source,
                                 created_by, created_by_label)
       VALUES ($1, $2, $3, $4, 'Elsewhere', 'teacher', $5, 'Ms Iyer')`,
      [s.tenant, s.east, s.section, s.maths, s.teacher],
    ),
    (e) => e.constraint === 'practice_set_section_on_its_campus',
  );
});

test('a suggested set needs a practice proposal somebody accepted, about that pupil', async () => {
  const s = await school();
  const p = await proposal(s, s.student);

  // Undecided: refused, for the owner too.
  await assert.rejects(suggestedSet(s, p, s.student), /not an accepted practice suggestion/);

  await db.query(
    `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'Ms Iyer',
            confirmed_at = now() WHERE id = $1`,
    [p, s.teacher],
  );
  // Accepted, but about somebody else.
  await assert.rejects(suggestedSet(s, p, s.other), /not an accepted practice suggestion/);
  // And without the proposal at all.
  await assert.rejects(
    db.query(
      `INSERT INTO practice_set (tenant_id, branch_id, student_id, subject_id, title, source,
                                 created_by, created_by_label)
       VALUES ($1, $2, $3, $4, 'No proposal', 'suggested', $5, 'Ms Iyer')`,
      [s.tenant, s.branch, s.student, s.maths, s.teacher],
    ),
    (e) => e.constraint === 'practice_set_suggestion_names_its_proposal',
  );

  const { rows } = await suggestedSet(s, p, s.student);
  assert.ok(rows[0].id);
  // One proposal, one set.
  await assert.rejects(suggestedSet(s, p, s.student), (e) => e.constraint === 'practice_set_one_per_proposal');

  // A rejected one never becomes a set.
  const q = await proposal(s, s.student);
  await db.query(
    `UPDATE ai_proposal SET status = 'rejected', rejected_by = $2, rejected_by_label = 'Ms Iyer',
            rejected_at = now(), decision_reason = 'No' WHERE id = $1`,
    [q, s.teacher],
  );
  await assert.rejects(suggestedSet(s, q, s.student), /not an accepted practice suggestion/);
});

test('a set is written once and withdrawn at most once', async () => {
  const s = await school();
  const setId = await sectionSet(s);
  await assert.rejects(
    db.query("UPDATE practice_set SET title = 'Something else' WHERE id = $1", [setId]),
    /cannot be edited, only withdrawn/,
  );
  // A withdrawal names who, when and why, all together.
  await assert.rejects(
    db.query("UPDATE practice_set SET status = 'withdrawn', withdrawn_at = now() WHERE id = $1", [setId]),
    (e) => e.constraint === 'practice_set_withdrawal_complete',
  );
  await db.query(
    `UPDATE practice_set SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2,
            withdrawn_by_label = 'Ms Iyer', withdrawn_reason = 'Wrong chapter' WHERE id = $1`,
    [setId, s.teacher],
  );
  await assert.rejects(
    db.query(
      `UPDATE practice_set SET status = 'live', withdrawn_at = NULL, withdrawn_by = NULL,
              withdrawn_by_label = NULL, withdrawn_reason = NULL WHERE id = $1`,
      [setId],
    ),
    /withdrawn and cannot change/,
  );
});

test('an attempt is stored once per pupil and key, and its numbers add up', async () => {
  const s = await school();
  const setId = await sectionSet(s);
  await addItem(s, setId, s.items.ok);

  await attempt(s, setId, 'key-1');
  await assert.rejects(attempt(s, setId, 'key-1'), (e) => e.constraint === 'practice_attempt_once');
  // Another pupil may happen to mint the same key.
  await attempt(s, setId, 'key-1', { student: s.other });

  for (const [over, constraint] of [
    [{ correct: 2, answered: 1, total: 1 }, 'practice_attempt_counts_add_up'],
    [{ correct: 0, answered: 0, total: 0, responses: [] }, 'practice_attempt_counts_add_up'],
    [{ total: 2 }, 'practice_attempt_responses_listed'],
  ]) {
    await assert.rejects(attempt(s, setId, `bad-${randomUUID().slice(0, 6)}`, over), (e) => e.constraint === constraint);
  }
  await assert.rejects(attempt(s, setId, 'has spaces'), (e) => e.constraint === 'practice_attempt_idempotency_key_shape');
});

test('the API role writes sets and attempts, changes nothing but a withdrawal, and deletes nothing', async () => {
  const s = await school();
  const setId = await sectionSet(s);
  await addItem(s, setId, s.items.ok);
  const { rows } = await attempt(s, setId, 'key-app');

  const asApp = async (sql, params) => {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
      return await app.query(sql, params);
    } finally {
      await app.query('ROLLBACK');
    }
  };
  await assert.rejects(asApp('UPDATE practice_attempt SET correct = 0 WHERE id = $1', [rows[0].id]), /permission denied/);
  await assert.rejects(asApp('DELETE FROM practice_attempt WHERE id = $1', [rows[0].id]), /permission denied/);
  await assert.rejects(asApp('DELETE FROM practice_set_item WHERE set_id = $1', [setId]), /permission denied/);
  await assert.rejects(asApp('DELETE FROM practice_set WHERE id = $1', [setId]), /permission denied/);
  await assert.rejects(asApp("UPDATE practice_set SET title = 'x' WHERE id = $1", [setId]), /permission denied/);
  const withdrawn = await asApp(
    `UPDATE practice_set SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2,
            withdrawn_by_label = 'Ms Iyer', withdrawn_reason = 'Done' WHERE id = $1`,
    [setId, s.teacher],
  );
  assert.equal(withdrawn.rowCount, 1);
});

test('another school sees none of it', async () => {
  const s = await school();
  const rival = await school();
  const setId = await sectionSet(s);
  await addItem(s, setId, s.items.ok);
  await attempt(s, setId, 'key-rls');

  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenant]);
    for (const table of ['practice_set', 'practice_set_item', 'practice_attempt']) {
      const { rows } = await app.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [s.tenant]);
      assert.equal(rows[0].n, 0, `${table} leaked`);
    }
  } finally {
    await app.query('ROLLBACK');
  }

  // With no school at all, nothing.
  const { rows } = await app.query('SELECT count(*)::int AS n FROM practice_attempt');
  assert.equal(rows[0].n, 0);
});
