import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Practice (S3-API-36), over HTTP, with the presets the product ships.
 *
 * The claims, each with its failure path:
 *
 * **A pupil is served approved bank questions and no answers.** A teacher
 * writes a set from the bank; a draft, a long-answer question and one whose
 * key names no option are refused. The pupil's tab has the prompts and the
 * options, never the answer or the explanation, and a question the bank
 * retires stops being asked.
 *
 * **An attempt is marked by the server and kept once.** The phone sends
 * choices; the score is the server's; the outbox replaying the same key gets
 * the same attempt back and the count does not move; the key reused for
 * another set is refused. Answers come back with the attempt.
 *
 * **A model's suggestion reaches a pupil only after a teacher accepts it.**
 * The AI role files a practice proposal; the pupil sees nothing; a teacher
 * accepts it and the pupil sees the set. A rejected one never arrives. The
 * database refuses a suggested set whose proposal nobody accepted, even from
 * the owner.
 *
 * **Reach is the grant's row scope.** A pupil reads their own and not a
 * classmate's; a guardian their child's summary and nobody else's; a teacher
 * their own section and not the next; another school nothing. A parent and a
 * pupil cannot write a set or decide a suggestion.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_practice_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let school;
let rival;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = MATRIX;

  school = await buildSchool('practice-school', 'practice.example');
  rival = await buildSchool('rival-practice-school', 'rival.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('practice-school', `${who.toLowerCase()}@practice.example`);
  }
  token.rival = await signIn('rival-practice-school', 'principal@rival.example');
});

test.after(async () => {
  await app?.close();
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

const call = async (who, method, path, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body);

/**
 *   principal    no branch, no scope: the school
 *   teacherA     class teacher of 10-A, {"own_sections": true}
 *   teacherB     class teacher of 10-B
 *   ashaMum      parent of Asha (10-A)
 *   vikramDad    parent of Vikram (10-B)
 *   asha, rohan  pupils of 10-A, their own logins
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const other = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id",
    [tenantId],
  );
  const otherBranchId = other.rows[0].id;
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    teacherB: await user('teacherB'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
    asha: await user('asha'),
    rohan: await user('rohan'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', people.teacherB],
  ]) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  const student = async (fullName, admissionNo, sectionId, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId, userId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A, people.asha),
    rohan: await student('Rohan Iyer', 'ADM-0002', section.A, people.rohan),
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });
  for (const pupil of [people.asha, people.rohan]) {
    await grant(pupil, roles.pupil, branchId, { own_record: true });
  }

  const subject = async (branch, code, name) =>
    (
      await owner.query(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, branch, YEAR, code, name],
      )
    ).rows[0].id;
  const maths = await subject(branchId, 'MATH', 'Mathematics');
  const science = await subject(branchId, 'SCI', 'Science');
  const eastMaths = await subject(otherBranchId, 'MATH', 'Mathematics');

  const bank = async (over = {}) => {
    const row = {
      subject_id: maths,
      branch_id: null,
      question_type: 'mcq',
      prompt: 'What are the roots of x² − 5x + 6 = 0?',
      options: JSON.stringify(['2 and 3', '−2 and −3', '1 and 6', '−1 and 6']),
      answer_key: '2 and 3',
      solution: 'It factorises as (x − 2)(x − 3).',
      review_state: 'approved',
      ...over,
    };
    const approved = row.review_state === 'approved';
    const { rows } = await owner.query(
      `INSERT INTO question_bank_item
         (tenant_id, branch_id, subject_id, chapter, question_type, difficulty, marks, prompt,
          options, answer_key, solution, origin, review_state, approved_by_label, approved_at)
       VALUES ($1, $2, $3, 'Quadratics', $4, 'easy', 1, $5, $6, $7, $8, 'school_authored', $9,
               $10, $11)
       RETURNING id`,
      [
        tenantId,
        row.branch_id,
        row.subject_id,
        row.question_type,
        row.prompt,
        row.options,
        row.answer_key,
        row.solution,
        row.review_state,
        approved ? 'Head of Maths' : null,
        approved ? new Date() : null,
      ],
    );
    return rows[0].id;
  };
  const items = {
    // By text.
    q1: await bank(),
    // By letter: B is the second option.
    q2: await bank({
      prompt: 'The discriminant of x² + 4x + 4 is…',
      options: JSON.stringify(['4', '0', '8', '−8']),
      answer_key: 'B',
      solution: 'b² − 4ac = 16 − 16 = 0.',
    }),
    // Object options, by key.
    q3: await bank({
      prompt: 'To complete the square on x² + 6x, add…',
      options: JSON.stringify([
        { key: 'a', text: '6' },
        { key: 'b', text: '3' },
        { key: 'c', text: '9' },
      ]),
      answer_key: 'c',
      solution: 'Half of 6 is 3, and 3² = 9.',
    }),
    draft: await bank({ review_state: 'draft', prompt: 'A draft nobody approved' }),
    long: await bank({ question_type: 'long', options: null, answer_key: 'An essay', prompt: 'Explain.' }),
    unmarkable: await bank({ answer_key: 'none of the options', prompt: 'A key naming nothing' }),
    science: await bank({ subject_id: science, prompt: 'How many chambers has a heart?' }),
    eastOnly: await bank({ branch_id: otherBranchId, subject_id: eastMaths, prompt: 'East campus only' }),
    spare: await bank({ prompt: 'Spare question for a suggestion' }),
  };

  return {
    tenantId,
    branchId,
    otherBranchId,
    classId,
    section,
    students,
    people,
    roles,
    subjects: { maths, science, eastMaths },
    items,
  };
}

/** A proposal filed the way the AI service files one: as its own role. */
async function propose(s, studentId, payload, evidence = undefined) {
  await owner.query('BEGIN');
  try {
    await owner.query('SET LOCAL ROLE campus_os_ai');
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenantId]);
    const { rows } = await owner.query(
      `INSERT INTO ai_proposal (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, $2, 'practice', 'student', $3, $4, $5, 'fake/deterministic-1')
       RETURNING id`,
      [
        s.tenantId,
        s.branchId,
        studentId,
        JSON.stringify(payload),
        JSON.stringify(
          evidence ?? [{ signal: 'class_test', detail: 'Scored 3 of 10 on quadratics on 17 October.' }],
        ),
      ],
    );
    await owner.query('COMMIT');
    return rows[0].id;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

const attemptBody = (studentId, responses, key = `att-${randomUUID().slice(0, 8)}`) => ({
  studentId,
  responses,
  clientTs: new Date().toISOString(),
  idempotencyKey: key,
});

const audits = async (action, entityId) =>
  (
    await owner.query('SELECT * FROM audit_event WHERE action = $1 AND entity_id = $2', [
      action,
      entityId,
    ])
  ).rows;

// ================================================================== tests

let teacherSet;

test('a teacher writes a set from approved bank questions, and only from those', async () => {
  const s = school;
  const write = (who, over = {}) =>
    post(who, '/v1/learning/practice/sets', {
      sectionId: s.section.A,
      subjectId: s.subjects.maths,
      title: 'Quadratics · quick three',
      topic: 'Quadratic equations',
      itemIds: [s.items.q1, s.items.q2, s.items.q3],
      ...over,
    });

  for (const [bad, why] of [
    [s.items.draft, /draft, not approved/],
    [s.items.long, /not multiple choice/],
    [s.items.unmarkable, /does not name exactly one/],
    [s.items.science, /another subject/],
    [s.items.eastOnly, /another subject|another campus/],
    [randomUUID(), /not in this school/],
  ]) {
    const refused = await write('teacherA', { itemIds: [s.items.q1, bad] });
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    assert.match(refused.body.message, why);
  }
  // A subject of another campus.
  const campus = await write('teacherA', { subjectId: s.subjects.eastMaths, itemIds: [s.items.eastOnly] });
  assert.equal(campus.status, 422);

  // Not their section; not a writer of the LMS; another school.
  assert.equal((await write('teacherB')).status, 404, 'the next room reads like no room');
  assert.equal((await write('ashaMum')).status, 403);
  assert.equal((await write('asha')).status, 403);
  assert.equal((await write('rival')).status, 404);

  const made = await write('teacherA');
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.source, 'teacher');
  assert.equal(made.body.questionCount, 3);
  teacherSet = made.body.id;

  const trail = await audits('practice_set.created', teacherSet);
  assert.equal(trail.length, 1, 'writing a set is audited in the same transaction');

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM practice_set WHERE tenant_id = $1', [
    s.tenantId,
  ]);
  assert.equal(rows[0].n, 1, 'nothing refused above was written');
});

test('the database itself refuses an unapproved question in a set', async () => {
  const s = school;
  await assert.rejects(
    owner.query(
      `INSERT INTO practice_set_item (tenant_id, branch_id, set_id, position, bank_item_id)
       VALUES ($1, $2, $3, 9, $4)`,
      [s.tenantId, s.branchId, teacherSet, s.items.draft],
    ),
    /not approved/,
  );
});

test('the pupil’s tab: their section’s set, questions and options, no answers', async () => {
  const s = school;
  const tab = await get('asha', `/v1/learning/practice?studentId=${s.students.asha}`);
  assert.equal(tab.status, 200, JSON.stringify(tab.body));
  assert.equal(tab.body.length, 1);
  const [set] = tab.body;
  assert.equal(set.id, teacherSet);
  assert.equal(set.subjectName, 'Mathematics');
  assert.equal(set.source, 'teacher');
  assert.equal(set.attempts, 0);
  assert.equal(set.best, null);
  assert.deepEqual(
    set.questions.map((q) => q.id),
    [s.items.q1, s.items.q2, s.items.q3],
  );
  assert.deepEqual(set.questions[2].options, ['6', '3', '9'], 'object options read by their text');

  const wire = JSON.stringify(tab.body);
  for (const leak of ['answer', 'explanation', 'solution', 'answerKey', 'factorises']) {
    assert.ok(!wire.includes(leak), `the tab must not carry ${leak}`);
  }

  // Vikram is in 10-B: nothing is offered.
  const vikram = await get('principal', `/v1/learning/practice?studentId=${s.students.vikram}`);
  assert.equal(vikram.status, 200);
  assert.deepEqual(vikram.body, []);
});

test('reach: a classmate, another family, another school', async () => {
  const s = school;
  const path = `/v1/learning/practice?studentId=${s.students.asha}`;
  assert.equal((await get('rohan', path)).status, 403, 'a classmate');
  assert.equal((await get('vikramDad', path)).status, 403, 'another family');
  assert.equal((await get('teacherB', path)).status, 403, 'another section’s teacher');
  assert.equal((await get('rival', path)).status, 403, 'another school');
  assert.equal((await get('ashaMum', path)).status, 200, 'her own mother');
  assert.equal((await get('teacherA', path)).status, 200, 'her class teacher');

  const summary = `/v1/learning/practice/summary?studentId=${s.students.asha}`;
  assert.equal((await get('rohan', summary)).status, 403);
  assert.equal((await get('rival', summary)).status, 403);
});

let firstAttempt;

test('an attempt is marked by the server, answers come back, and a replay counts once', async () => {
  const s = school;
  const path = `/v1/learning/practice/${teacherSet}/attempts`;
  const body = attemptBody(
    s.students.asha,
    [
      { questionId: s.items.q1, choice: 0 }, // right
      { questionId: s.items.q2, choice: 0 }, // wrong: the answer is B
      // q3 skipped
    ],
    'asha-quadratics-1',
  );

  const first = await post('asha', path, body);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.correct, 1);
  assert.equal(first.body.answered, 2);
  assert.equal(first.body.total, 3);
  assert.equal(first.body.replayed, false);
  const review = Object.fromEntries(first.body.review.map((r) => [r.questionId, r]));
  assert.equal(review[s.items.q1].answer, 0);
  assert.equal(review[s.items.q2].answer, 1, 'the letter B names the second option');
  assert.equal(review[s.items.q2].correct, false);
  assert.equal(review[s.items.q3].answer, 2, 'the key c names the third option');
  assert.equal(review[s.items.q3].choice, null);
  assert.match(review[s.items.q1].explanation, /factorises/);
  firstAttempt = first.body.id;

  // The outbox replays it: same attempt, nothing new.
  const again = await post('asha', path, body);
  assert.equal(again.status, 201);
  assert.equal(again.body.id, firstAttempt);
  assert.equal(again.body.replayed, true);

  // Two replays at once, racing: still one row.
  const raced = attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: 0 }], 'asha-race');
  const both = await Promise.all([post('asha', path, raced), post('asha', path, raced)]);
  assert.deepEqual(
    both.map((r) => r.status),
    [201, 201],
  );
  assert.equal(both[0].body.id, both[1].body.id);

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM practice_attempt WHERE student_id = $1',
    [s.students.asha],
  );
  assert.equal(rows[0].n, 2, 'two attempts, however many times they were sent');
  assert.equal((await audits('practice.attempted', s.students.asha)).length, 2, 'each audited once');
});

test('an attempt the client gets wrong is refused, and writes nothing', async () => {
  const s = school;
  const path = `/v1/learning/practice/${teacherSet}/attempts`;
  const before = (
    await owner.query('SELECT count(*)::int AS n FROM practice_attempt WHERE tenant_id = $1', [s.tenantId])
  ).rows[0].n;

  const notInSet = await post('asha', path, attemptBody(s.students.asha, [{ questionId: s.items.spare, choice: 0 }]));
  assert.equal(notInSet.status, 422);
  // Opening a set and answering nothing is not an attempt.
  const nothing = await post('asha', path, attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: null }]));
  assert.equal(nothing.status, 422);
  assert.equal((await post('asha', path, attemptBody(s.students.asha, []))).status, 422);
  const noSuchOption = await post('asha', path, attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: 7 }]));
  assert.equal(noSuchOption.status, 422);
  const twice = await post(
    'asha',
    path,
    attemptBody(s.students.asha, [
      { questionId: s.items.q1, choice: 0 },
      { questionId: s.items.q1, choice: 1 },
    ]),
  );
  assert.equal(twice.status, 400);

  // The key already used, for another set.
  const otherSet = await post('teacherA', '/v1/learning/practice/sets', {
    sectionId: s.section.A,
    subjectId: s.subjects.maths,
    title: 'Just one',
    itemIds: [s.items.spare],
  });
  assert.equal(otherSet.status, 201);
  const reused = await post(
    'asha',
    `/v1/learning/practice/${otherSet.body.id}/attempts`,
    attemptBody(s.students.asha, [{ questionId: s.items.spare, choice: 0 }], 'asha-quadratics-1'),
  );
  assert.equal(reused.status, 409);

  // A set offered to another section; a pupil writing for a classmate; a
  // parent for another family's child.
  const vikramSet = await post('teacherB', '/v1/learning/practice/sets', {
    sectionId: s.section.B,
    subjectId: s.subjects.maths,
    title: 'For 10-B',
    itemIds: [s.items.q1],
  });
  assert.equal(vikramSet.status, 201);
  const notHers = await post(
    'asha',
    `/v1/learning/practice/${vikramSet.body.id}/attempts`,
    attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: 0 }]),
  );
  assert.equal(notHers.status, 404);
  assert.equal(
    (await post('rohan', path, attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: 0 }]))).status,
    403,
  );
  assert.equal(
    (await post('vikramDad', path, attemptBody(s.students.asha, [{ questionId: s.items.q1, choice: 0 }]))).status,
    403,
  );

  const after = (
    await owner.query('SELECT count(*)::int AS n FROM practice_attempt WHERE tenant_id = $1', [s.tenantId])
  ).rows[0].n;
  assert.equal(after, before);

  // Withdraw the extra sets so the tab below is about the ones that matter.
  for (const [who, id] of [
    ['teacherA', otherSet.body.id],
    ['teacherB', vikramSet.body.id],
  ]) {
    const w = await post(who, `/v1/learning/practice/sets/${id}/withdraw`, { reason: 'Test tidy-up' });
    assert.equal(w.status, 201, JSON.stringify(w.body));
  }
});

test('the tab and the summary show the best attempt; a guardian reads the summary', async () => {
  const s = school;
  const tab = await get('asha', `/v1/learning/practice?studentId=${s.students.asha}`);
  const set = tab.body.find((x) => x.id === teacherSet);
  assert.equal(set.attempts, 2);
  // A question left out of an attempt is skipped, not dropped: both are of three.
  assert.deepEqual(set.best, { correct: 1, total: 3 });

  const summary = await get('ashaMum', `/v1/learning/practice/summary?studentId=${s.students.asha}`);
  assert.equal(summary.status, 200, JSON.stringify(summary.body));
  assert.equal(summary.body.attempts, 2);
  assert.equal(summary.body.setsAttempted, 1);
  assert.equal(summary.body.rightThisWeek, 2);
  assert.equal(summary.body.days.length, 1, 'both attempts were today, by the server');
  assert.match(summary.body.days[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(summary.body.sets[0].setId, teacherSet);
  assert.ok(!JSON.stringify(summary.body).includes('prompt'), 'a summary carries no questions');

  // The review after the fact.
  const history = await get(
    'ashaMum',
    `/v1/learning/practice/${teacherSet}/attempts?studentId=${s.students.asha}`,
  );
  assert.equal(history.status, 200);
  assert.equal(history.body.length, 2);
  assert.ok(history.body.some((a) => a.id === firstAttempt));
  assert.equal(
    (await get('vikramDad', `/v1/learning/practice/${teacherSet}/attempts?studentId=${s.students.asha}`)).status,
    403,
  );
});

test('a teacher reads their own section’s practice, and not the next one', async () => {
  const s = school;
  const mine = await get('teacherA', `/v1/learning/practice/sections/${s.section.A}`);
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.sectionName, 'A');
  const set = mine.body.sets.find((x) => x.id === teacherSet);
  assert.equal(set.pupilsAttempted, 1);
  assert.equal(set.attempts, 2);
  const asha = mine.body.pupils.find((p) => p.studentId === s.students.asha);
  assert.equal(asha.attempts, 2);
  const rohan = mine.body.pupils.find((p) => p.studentId === s.students.rohan);
  assert.equal(rohan.attempts, 0);

  assert.equal((await get('teacherB', `/v1/learning/practice/sections/${s.section.A}`)).status, 404);
  assert.equal((await get('ashaMum', `/v1/learning/practice/sections/${s.section.A}`)).status, 404);
  assert.equal((await get('rival', `/v1/learning/practice/sections/${s.section.A}`)).status, 404);
  assert.equal((await get('principal', `/v1/learning/practice/sections/${s.section.A}`)).status, 200);
});

test('a retired question is no longer asked', async () => {
  const s = school;
  await owner.query(
    "UPDATE question_bank_item SET review_state = 'retired', retired_at = now(), retired_reason = 'Ambiguous' WHERE id = $1",
    [s.items.q3],
  );
  try {
    const tab = await get('asha', `/v1/learning/practice?studentId=${s.students.asha}`);
    const set = tab.body.find((x) => x.id === teacherSet);
    assert.deepEqual(
      set.questions.map((q) => q.id),
      [s.items.q1, s.items.q2],
    );
  } finally {
    await owner.query(
      "UPDATE question_bank_item SET review_state = 'approved', retired_at = NULL, retired_reason = NULL WHERE id = $1",
      [s.items.q3],
    );
  }
});

test('a model’s suggestion reaches the pupil only after a teacher accepts it', async () => {
  const s = school;
  const plan = {
    title: 'Quadratics, one more time',
    subjectId: s.subjects.maths,
    topic: 'Quadratic equations',
    reason: 'Quadratics tripped you up in last week’s class test.',
    itemIds: [s.items.q2, s.items.spare],
  };
  const proposalId = await propose(s, s.students.asha, plan);

  // Filed and audited as the AI's, and invisible to the pupil.
  const filed = await audits('ai_proposal.proposed', proposalId);
  assert.equal(filed[0].actor_kind, 'ai');
  let tab = await get('asha', `/v1/learning/practice?studentId=${s.students.asha}`);
  assert.ok(!tab.body.some((x) => x.source === 'suggested'), 'an undecided suggestion is not served');

  // The database refuses a suggested set nobody accepted, even from the owner.
  await assert.rejects(
    owner.query(
      `INSERT INTO practice_set (tenant_id, branch_id, student_id, subject_id, title, source,
                                 ai_proposal_id, created_by, created_by_label)
       VALUES ($1, $2, $3, $4, 'Sneaked in', 'suggested', $5, $6, 'Nobody')`,
      [s.tenantId, s.branchId, s.students.asha, s.subjects.maths, proposalId, s.people.principal],
    ),
    /not an accepted practice suggestion/,
  );

  // Who may see it to decide: her teacher, not the next one, not her mother.
  const queue = await get('teacherA', '/v1/learning/practice/suggestions');
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  const shown = queue.body.find((x) => x.id === proposalId);
  assert.ok(shown);
  assert.equal(shown.confirmRequired, true);
  assert.equal(shown.problem, null);
  assert.equal(shown.studentName, 'Asha Menon');
  assert.equal(shown.items[0].answer, 1, 'the person deciding reads the answer');
  assert.equal(shown.evidence[0].signal, 'class_test');
  const other = await get('teacherB', '/v1/learning/practice/suggestions');
  assert.ok(!other.body.some((x) => x.id === proposalId));
  assert.equal((await get('ashaMum', '/v1/learning/practice/suggestions')).status, 403);
  assert.equal((await post('asha', `/v1/learning/practice/suggestions/${proposalId}/accept`, {})).status, 403);
  assert.equal((await post('teacherB', `/v1/learning/practice/suggestions/${proposalId}/accept`, {})).status, 404);
  assert.equal((await post('rival', `/v1/learning/practice/suggestions/${proposalId}/accept`, {})).status, 404);

  const accepted = await post('teacherA', `/v1/learning/practice/suggestions/${proposalId}/accept`, {
    note: 'Good choice for her.',
  });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  assert.equal(accepted.body.source, 'suggested');
  assert.equal(accepted.body.aiProposalId, proposalId);

  const { rows } = await owner.query(
    'SELECT status, confirmed_by, confirmed_by_label, decision_reason FROM ai_proposal WHERE id = $1',
    [proposalId],
  );
  assert.equal(rows[0].status, 'accepted');
  assert.equal(rows[0].confirmed_by, s.people.teacherA);
  assert.equal(rows[0].decision_reason, 'Good choice for her.');
  assert.equal((await audits('ai_proposal.accepted', proposalId)).length, 1);
  assert.equal((await audits('practice_set.created', accepted.body.id)).length, 1);

  tab = await get('asha', `/v1/learning/practice?studentId=${s.students.asha}`);
  const suggested = tab.body.find((x) => x.source === 'suggested');
  assert.ok(suggested, 'accepted, it is served');
  assert.equal(suggested.reason, plan.reason);
  assert.equal(suggested.setByName, 'teacherA');
  assert.equal(tab.body[tab.body.length - 1].source, 'suggested', 'the teacher’s sets first');

  // Rohan, in the same room, is not offered Asha's suggestion.
  const rohan = await get('rohan', `/v1/learning/practice?studentId=${s.students.rohan}`);
  assert.ok(!rohan.body.some((x) => x.id === accepted.body.id));

  // Decided once.
  const twice = await post('teacherA', `/v1/learning/practice/suggestions/${proposalId}/accept`, {});
  assert.equal(twice.status, 409);
});

test('a rejected suggestion never arrives, and the rejection says why', async () => {
  const s = school;
  const proposalId = await propose(s, s.students.rohan, {
    title: 'Not this one',
    subjectId: s.subjects.maths,
    reason: 'Because',
    itemIds: [s.items.q1],
  });
  const noReason = await post('teacherA', `/v1/learning/practice/suggestions/${proposalId}/reject`, {});
  assert.equal(noReason.status, 400);

  const rejected = await post('teacherA', `/v1/learning/practice/suggestions/${proposalId}/reject`, {
    reason: 'He has done these in class already.',
  });
  assert.equal(rejected.status, 201, JSON.stringify(rejected.body));
  assert.equal(rejected.body.status, 'rejected');
  assert.equal(rejected.body.setId, null);
  const trail = await audits('ai_proposal.rejected', proposalId);
  assert.equal(trail.length, 1);
  assert.equal(trail[0].reason, 'He has done these in class already.');

  const tab = await get('rohan', `/v1/learning/practice?studentId=${s.students.rohan}`);
  assert.ok(!tab.body.some((x) => x.source === 'suggested'));
  assert.equal((await post('teacherA', `/v1/learning/practice/suggestions/${proposalId}/accept`, {})).status, 409);
});

test('a suggestion that cannot be practised is shown with its problem and cannot be accepted', async () => {
  const s = school;
  const drafty = await propose(s, s.students.asha, {
    title: 'Includes a draft',
    subjectId: s.subjects.maths,
    reason: 'Because',
    itemIds: [s.items.q1, s.items.draft],
  });
  const shapeless = await propose(s, s.students.asha, { summary: 'A model’s digest, not a set' });

  const queue = await get('teacherA', '/v1/learning/practice/suggestions');
  const one = queue.body.find((x) => x.id === drafty);
  assert.match(one.problem, /cannot be practised/);
  assert.match(one.items[1].problem, /not approved/);
  const two = queue.body.find((x) => x.id === shapeless);
  assert.match(two.problem, /no usable title/);

  for (const id of [drafty, shapeless]) {
    const refused = await post('teacherA', `/v1/learning/practice/suggestions/${id}/accept`, {});
    assert.equal(refused.status, 422, JSON.stringify(refused.body));
    const { rows } = await owner.query('SELECT status FROM ai_proposal WHERE id = $1', [id]);
    assert.equal(rows[0].status, 'proposed', 'a refused acceptance decides nothing');
  }
});

test('a withdrawn set is not offered, but an attempt made offline still lands', async () => {
  const s = school;
  const made = await post('teacherA', '/v1/learning/practice/sets', {
    sectionId: s.section.A,
    subjectId: s.subjects.maths,
    title: 'Soon withdrawn',
    itemIds: [s.items.q1],
  });
  assert.equal(made.status, 201);
  assert.equal(
    (await post('teacherB', `/v1/learning/practice/sets/${made.body.id}/withdraw`, { reason: 'Not mine' })).status,
    404,
  );
  const withdrawn = await post('teacherA', `/v1/learning/practice/sets/${made.body.id}/withdraw`, {
    reason: 'Wrong chapter',
  });
  assert.equal(withdrawn.status, 201);
  assert.equal(withdrawn.body.status, 'withdrawn');
  assert.equal((await audits('practice_set.withdrawn', made.body.id)).length, 1);
  assert.equal(
    (await post('teacherA', `/v1/learning/practice/sets/${made.body.id}/withdraw`, { reason: 'Again' })).status,
    409,
  );

  const tab = await get('rohan', `/v1/learning/practice?studentId=${s.students.rohan}`);
  assert.ok(!tab.body.some((x) => x.id === made.body.id));

  const late = await post(
    'rohan',
    `/v1/learning/practice/${made.body.id}/attempts`,
    attemptBody(s.students.rohan, [{ questionId: s.items.q1, choice: 0 }]),
  );
  assert.equal(late.status, 201, JSON.stringify(late.body));
  assert.equal(late.body.correct, 1);
});

test('another school sees none of it, and reads like it does not exist', async () => {
  const s = school;
  assert.equal(
    (await post('rival', `/v1/learning/practice/sets/${teacherSet}/withdraw`, { reason: 'x' })).status,
    404,
  );
  const queue = await get('rival', '/v1/learning/practice/suggestions');
  assert.equal(queue.status, 200);
  assert.deepEqual(queue.body, []);

  // And row level security, under the app role, with the rival's tenant set.
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    for (const table of ['practice_set', 'practice_set_item', 'practice_attempt']) {
      const { rows } = await appClient.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [
        s.tenantId,
      ]);
      assert.equal(rows[0].n, 0, `${table} leaked across schools`);
    }
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

test('the API cannot change what was practised: no update or delete on an attempt', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    await assert.rejects(
      appClient.query('UPDATE practice_attempt SET correct = 3 WHERE id = $1', [firstAttempt]),
      /permission denied/,
    );
    await appClient.query('ROLLBACK');
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    await assert.rejects(
      appClient.query('DELETE FROM practice_set_item WHERE set_id = $1', [teacherSet]),
      /permission denied/,
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});
