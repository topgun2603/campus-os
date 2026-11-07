import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Learners record their own progress (S3-API-15), over HTTP, with the presets
 * the product ships rather than cells a test authored.
 *
 * Three claims, and the failure path of each:
 *
 * **A guardian records progress for their own children and nobody else's.**
 * W on learning_progress is the parent preset's; that it lands on their own
 * child is the grant's own_children, not a role check. Another family's child
 * is dropped from a batch and refused a checkpoint, and nothing is written.
 *
 * **A pupil reaches their own record and not a classmate's.** The pupil
 * preset, a grant scoped {"own_record": true}, and student.user_id are the
 * whole of it. GET /v1/me/student tells the phone which record that is.
 *
 * **One child's progress reads back lesson by lesson,** with the lock worked
 * out from the stored rows - to whoever reaches that child, and to nobody
 * else, including another school.
 *
 * And the split that makes the first two safe: neither a parent nor a pupil
 * can write the library, the playlist or the enrolments, because W on
 * learning_progress is not W on smart_lms.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_learner_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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

  school = await buildSchool('learner-school', 'learner.example');
  rival = await buildSchool('rival-learner-school', 'rival.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('learner-school', `${who.toLowerCase()}@learner.example`);
  }
  token.rival = await signIn('rival-learner-school', 'principal@rival.example');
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
const put = (who, path, body) => call(who, 'PUT', path, body);

const packet = (studentId, contentItemId, over = {}) => ({
  studentId,
  contentItemId,
  furthestPositionMs: 60_000,
  watchedMs: 60_000,
  clientTs: new Date().toISOString(),
  idempotencyKey: `pkt-${randomUUID().slice(0, 8)}`,
  ...over,
});

const checkpointFor = (studentId, contentItemId, scorePercent = 80) => ({
  studentId,
  contentItemId,
  scorePercent,
  clientTs: new Date().toISOString(),
  idempotencyKey: `cp-${randomUUID().slice(0, 8)}`,
});

const progressRow = async (studentId, contentItemId) => {
  const { rows } = await owner.query(
    `SELECT completed_at, score_percent, attempts FROM content_progress
      WHERE student_id = $1 AND content_item_id = $2`,
    [studentId, contentItemId],
  );
  return rows[0];
};

/**
 * One school, with the shipped presets applied by the code the seed and
 * authz:sync use - so these tests are about the matrix in the repository,
 * not one written for them.
 *
 *   principal    no branch, no scope: the school
 *   teacherA     class teacher of 10-A, {"own_sections": true}
 *   ashaMum      parent, {"own_children": true}, guardian of Asha (10-A)
 *   vikramDad    parent, {"own_children": true}, guardian of Vikram (10-B)
 *   asha         pupil, {"own_record": true}, Asha's own login
 *   rohan        pupil, {"own_record": true}, Rohan's own login - Asha's classmate
 *   nobody       pupil grant, {"own_record": true}, a login that is no child's
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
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
    nobody: await user('nobody'),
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
  for (const pupil of [people.asha, people.rohan, people.nobody]) {
    await grant(pupil, roles.pupil, branchId, { own_record: true });
  }

  // Content and a course straight into the tables: authoring is not what
  // this file is about. Three lessons, the second and third locked until the
  // one before is complete.
  const content = async (kind, title, durationSeconds) => {
    const { rows } = await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, $3, $4, $5, 'staff', $6, $7, 'approved', $6, now())
       RETURNING id`,
      [tenantId, branchId, kind, title, classId, people.principal, durationSeconds],
    );
    return rows[0].id;
  };
  const lessons = {
    first: await content('video', 'Quadratics 1', 300),
    second: await content('video', 'Quadratics 2', 300),
    quiz: await content('checkpoint', 'Quadratics checkpoint', null),
  };
  const { rows: course } = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, status,
                         published_at, owner_user_id)
     VALUES ($1, $2, $3, 'Quadratics', $4, 'published', now(), $5) RETURNING id`,
    [tenantId, branchId, classId, YEAR, people.teacherA],
  );
  const courseId = course[0].id;
  await owner.query(
    `INSERT INTO course_item
       (tenant_id, course_id, content_item_id, position, is_required, locked_until_previous_complete)
     VALUES ($1, $2, $3, 1, true, false), ($1, $2, $4, 2, true, true), ($1, $2, $5, 3, true, true)`,
    [tenantId, courseId, lessons.first, lessons.second, lessons.quiz],
  );
  await owner.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id, source)
     SELECT $1, $2, s, 'section' FROM unnest($3::uuid[]) AS s`,
    [tenantId, courseId, Object.values(students)],
  );

  return { tenantId, branchId, classId, section, students, people, roles, lessons, courseId };
}

// ============================================================ the presets

test('the presets: a pupil writes learning progress and hands in homework; a parent also starts purchases', async () => {
  const { rows } = await owner.query(
    `SELECT r.key, p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND r.key IN ('parent', 'pupil')
      ORDER BY r.key, p.module`,
    [school.tenantId],
  );
  const writes = rows.filter((r) => r.level !== 'R').map((r) => `${r.key}:${r.module}`);
  // course_purchases is the parent's and not the pupil's (S3-API-20): only a
  // guardian or staff starts a purchase. So is fee_payments (S2-PAY-08): a
  // guardian pays a child's bill. homework_submissions is the pupil's and not
  // the parent's (S3-API-35): a school lets a guardian hand in by adding the
  // cell.
  assert.deepEqual(writes, [
    'parent:course_purchases',
    'parent:fee_payments',
    'parent:learning_progress',
    'pupil:homework_submissions',
    'pupil:learning_progress',
  ]);

  const pupil = rows.filter((r) => r.key === 'pupil').map((r) => `${r.module} ${r.level}`);
  // exams_grading R is their own published results (S3-API-31), student_records R
  // the subject list (S3-API-42) and attendance R their own register (S3-API-44),
  // all read only.
  assert.deepEqual(
    pupil,
    [
      'attendance R',
      'exams_grading R',
      'homework_submissions W',
      'learning_progress W',
      'smart_lms R',
      'student_records R',
    ],
    'the LMS cells, their own results and attendance, and no more',
  );
});

test('and every role that could post progress before the split still can', async () => {
  // Before S3-API-15 the progress routes required W on smart_lms. Nobody who
  // held that may lose the ability to record progress by the split.
  const { rows } = await owner.query(
    `SELECT r.key FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND p.module = 'smart_lms' AND p.level IN ('W', 'A')
        AND NOT EXISTS (
          SELECT 1 FROM role_permission q
           WHERE q.role_id = p.role_id AND q.module = 'learning_progress' AND q.level IN ('W', 'A'))`,
    [school.tenantId],
  );
  assert.deepEqual(rows, []);
});

// ========================================================= GET /v1/me/student

test("a pupil's phone is told which student record is theirs", async () => {
  const { status, body } = await get('asha', '/v1/me/student');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.id, school.students.asha);
  assert.equal(body.fullName, 'Asha Menon');
  assert.equal(body.className, 'Grade 10');
  assert.equal(body.sectionName, 'A');
});

test('and a parent, a teacher and a login that is no child’s are told there is none', async () => {
  for (const who of ['ashaMum', 'teacherA', 'nobody']) {
    assert.equal((await get(who, '/v1/me/student')).status, 404, who);
  }
});

test('a pupil who has left is not offered, as /children does not offer one', async () => {
  await owner.query("UPDATE student SET status = 'withdrawn' WHERE id = $1", [
    school.students.rohan,
  ]);
  try {
    assert.equal((await get('rohan', '/v1/me/student')).status, 404);
  } finally {
    await owner.query("UPDATE student SET status = 'enrolled' WHERE id = $1", [
      school.students.rohan,
    ]);
  }
});

// =========================================================== a guardian's write

test('a parent records their own child’s watching, and another family’s child is dropped', async () => {
  const lesson = school.lessons.first;
  const { status, body } = await post('ashaMum', '/v1/learning/progress', {
    packets: [packet(school.students.asha, lesson), packet(school.students.vikram, lesson)],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(
    body.records.map((r) => r.studentId),
    [school.students.asha],
  );
  assert.equal(body.skipped, 1);
  assert.ok(await progressRow(school.students.asha, lesson));
  assert.equal(await progressRow(school.students.vikram, lesson), undefined);

  // The attempt on somebody else's child is the one thing in the heartbeat
  // worth a row.
  const { rows } = await owner.query(
    `SELECT actor_user_id, after FROM audit_event
      WHERE tenant_id = $1 AND action = 'content.progress_refused' ORDER BY occurred_at DESC LIMIT 1`,
    [school.tenantId],
  );
  assert.equal(rows[0]?.actor_user_id, school.people.ashaMum);
  assert.deepEqual(rows[0].after.studentIds, [school.students.vikram]);
});

test('a parent marks their own child’s checkpoint, audited, and is refused another family’s', async () => {
  const quiz = school.lessons.quiz;

  const own = await post('ashaMum', '/v1/learning/progress/checkpoint', checkpointFor(school.students.asha, quiz, 70));
  assert.equal(own.status, 201, JSON.stringify(own.body));
  assert.equal(own.body.scorePercent, 70);
  const { rows } = await owner.query(
    `SELECT actor_user_id FROM audit_event
      WHERE tenant_id = $1 AND action = 'content.checkpoint_marked' AND entity_id = $2`,
    [school.tenantId, school.students.asha],
  );
  assert.equal(rows.at(-1)?.actor_user_id, school.people.ashaMum);

  const theirs = await post(
    'ashaMum',
    '/v1/learning/progress/checkpoint',
    checkpointFor(school.students.vikram, quiz, 100),
  );
  assert.equal(theirs.status, 403);
  assert.equal(theirs.body.message, 'Not permitted for this student.');
  assert.equal(await progressRow(school.students.vikram, quiz), undefined);
});

test('a school that tightens the parent preset stops parents recording, with no code change', async () => {
  // The permission is a row: delete it and the same parent, the same child
  // and the same route are refused.
  await owner.query(
    `DELETE FROM role_permission WHERE role_id = $1 AND module = 'learning_progress'`,
    [school.roles.parent],
  );
  try {
    const { status } = await post('ashaMum', '/v1/learning/progress', {
      packets: [packet(school.students.asha, school.lessons.first)],
    });
    assert.equal(status, 403);
  } finally {
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'learning_progress', 'W')`,
      [school.tenantId, school.roles.parent],
    );
  }
});

// =============================================================== a pupil's own

test('a pupil records their own watching, and a classmate in the same packet is dropped', async () => {
  const lesson = school.lessons.second;
  const { status, body } = await post('asha', '/v1/learning/progress', {
    packets: [packet(school.students.asha, lesson), packet(school.students.rohan, lesson)],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(
    body.records.map((r) => r.studentId),
    [school.students.asha],
  );
  assert.equal(body.skipped, 1);
  assert.equal(await progressRow(school.students.rohan, lesson), undefined);
});

test('a pupil sits their own checkpoint and is refused a classmate’s', async () => {
  const quiz = school.lessons.quiz;
  const own = await post('rohan', '/v1/learning/progress/checkpoint', checkpointFor(school.students.rohan, quiz, 60));
  assert.equal(own.status, 201, JSON.stringify(own.body));

  const classmate = await post(
    'rohan',
    '/v1/learning/progress/checkpoint',
    checkpointFor(school.students.asha, quiz, 0),
  );
  assert.equal(classmate.status, 403);
  // Asha's score is the one her mother recorded above, untouched.
  assert.equal((await progressRow(school.students.asha, quiz)).score_percent, 70);
});

test('a pupil grant on a login that is no child’s reaches nobody', async () => {
  // own_record narrows; it does not fall back to the campus. A grant written
  // for a pupil whose link was never made, or was removed, records nothing.
  const { status, body } = await post('nobody', '/v1/learning/progress', {
    packets: [packet(school.students.asha, school.lessons.first)],
  });
  assert.equal(status, 201);
  assert.deepEqual(body.records, []);
  assert.equal(body.skipped, 1);
  assert.equal(
    (await get('nobody', `/v1/learning/courses/${school.courseId}/progress/${school.students.asha}`))
      .status,
    403,
  );
});

test('a pupil sees only themselves in the course report', async () => {
  const { status, body } = await get('asha', `/v1/learning/courses/${school.courseId}/progress`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(
    body.students.map((s) => s.studentId),
    [school.students.asha],
  );
});

test('neither a parent nor a pupil can write the library, a playlist or the enrolments', async () => {
  // The reason recording is a module of its own: W on learning_progress is
  // not W on smart_lms.
  for (const who of ['ashaMum', 'asha']) {
    const refusals = await Promise.all([
      post(who, '/v1/learning/content', { kind: 'notes', title: 'x', branchId: school.branchId }),
      post(who, '/v1/learning/courses', {
        branchId: school.branchId,
        title: 'x',
        academicYear: YEAR,
      }),
      put(who, `/v1/learning/courses/${school.courseId}/playlist`, { items: [] }),
      post(who, `/v1/learning/courses/${school.courseId}/enrolments`, {
        studentIds: [school.students.asha],
      }),
    ]);
    assert.deepEqual(
      refusals.map((r) => r.status),
      [403, 403, 403, 403],
      who,
    );
  }
  // And the playlist is as it was.
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM course_item WHERE course_id = $1', [
    school.courseId,
  ]);
  assert.equal(rows[0].n, 3);
});

// ====================================================== progress per lesson

test('one child’s progress comes back lesson by lesson, with the lock from the stored rows', async () => {
  // Rohan: nothing watched, the checkpoint sat (above).
  const before = await get('rohan', `/v1/learning/courses/${school.courseId}/progress/${school.students.rohan}`);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.courseId, school.courseId);
  assert.equal(before.body.studentId, school.students.rohan);
  assert.deepEqual(
    before.body.lessons.map((l) => [l.position, l.contentItemId, l.open]),
    [
      [1, school.lessons.first, true],
      // Locked, and the lesson before has no completed row.
      [2, school.lessons.second, false],
      [3, school.lessons.quiz, false],
    ],
  );
  assert.equal(before.body.lessons[0].progress, null, 'a lesson not started is null, not hidden');
  // The checkpoint's stored row is reported even though it is not yet open:
  // a lock is a statement about the playlist, not a filter on the record.
  assert.equal(before.body.lessons[2].progress.scorePercent, 60);
  assert.equal(before.body.lessons[2].progress.attempts, 1);

  // He finishes the first lesson; the second opens, the third does not.
  const done = await post('rohan', '/v1/learning/progress', {
    packets: [packet(school.students.rohan, school.lessons.first, { furthestPositionMs: 300_000, completed: true })],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));

  const after = await get('rohan', `/v1/learning/courses/${school.courseId}/progress/${school.students.rohan}`);
  assert.deepEqual(
    after.body.lessons.map((l) => l.open),
    [true, true, false],
  );
  const first = after.body.lessons[0].progress;
  assert.equal(first.studentId, school.students.rohan);
  assert.equal(first.furthestPositionMs, 300_000);
  assert.ok(first.completedAt);
});

test('the child’s parent and class teacher read it; a classmate, another family and another section do not', async () => {
  const path = (studentId) => `/v1/learning/courses/${school.courseId}/progress/${studentId}`;

  assert.equal((await get('ashaMum', path(school.students.asha))).status, 200);
  assert.equal((await get('teacherA', path(school.students.asha))).status, 200);
  assert.equal((await get('principal', path(school.students.vikram))).status, 200);

  for (const [who, studentId] of [
    ['rohan', school.students.asha], // a classmate
    ['asha', school.students.rohan], // and the other way round
    ['vikramDad', school.students.asha], // another family
    ['ashaMum', school.students.rohan], // a child who is not hers
    ['teacherA', school.students.vikram], // another section
  ]) {
    const { status, body } = await get(who, path(studentId));
    assert.equal(status, 403, `${who} reached ${studentId}`);
    assert.equal(body.lessons, undefined, 'and nothing of the child is in the refusal');
  }
});

test('a course that does not exist is a 404, and an id that is not one is a 400', async () => {
  assert.equal(
    (await get('asha', `/v1/learning/courses/${randomUUID()}/progress/${school.students.asha}`))
      .status,
    404,
  );
  assert.equal(
    (await get('asha', `/v1/learning/courses/${school.courseId}/progress/not-a-uuid`)).status,
    400,
  );
});

// =============================================================== another school

test('another school reads none of it and writes none of it', async () => {
  const path = `/v1/learning/courses/${school.courseId}/progress/${school.students.asha}`;
  const read = await get('rival', path);
  assert.equal(read.status, 403);
  assert.equal(read.body.lessons, undefined);

  const sent = packet(school.students.asha, school.lessons.first);
  const write = await post('rival', '/v1/learning/progress', { packets: [sent] });
  assert.equal(write.status, 201);
  assert.deepEqual(write.body.records, []);
  assert.equal(write.body.skipped, 1);

  // Landed nowhere: not on Asha's row at her school, and not as a row of the
  // rival's own.
  const { rows } = await owner.query(
    'SELECT tenant_id FROM content_progress WHERE last_idempotency_key = $1',
    [sent.idempotencyKey],
  );
  assert.deepEqual(rows, []);
  assert.notEqual(rival.tenantId, school.tenantId);
});

// ============================================================ the scope shape

test('own_record is a boolean, and a misspelling of it is refused rather than widening', async () => {
  const insert = (scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [school.tenantId, school.people.teacherB, school.roles.pupil, school.branchId, scope],
    );
  // A key nobody reads would be ignored, and the grant would fall back to
  // the whole campus - every child on it.
  await assert.rejects(insert({ own_records: true }), /role_grant_scope_shape/);
  await assert.rejects(insert({ own_record: 'yes' }), /role_grant_scope_shape/);
  // Rewriting the constraint keeps every key that came before it: a HOD's
  // department grant (0038) is still a grant.
  await insert({ subject_ids: [randomUUID()] });
  await owner.query(
    "DELETE FROM role_grant WHERE user_id = $1 AND scope ? 'subject_ids'",
    [school.people.teacherB],
  );
});
