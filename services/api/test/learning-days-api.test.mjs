import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The days a learner learned, and the streak they make (S3-API-32).
 *
 * The writes are the existing progress routes; what is new is that each one
 * that moves something records the day. So most of these send packets and
 * read the table: a first packet is a day, the same packet again is nothing -
 * today or on any later day - and the streak is read back by the people the
 * child belongs to and nobody else.
 *
 * The shipped presets, applied as the seed applies them:
 *
 *   principal    the school
 *   teacherA     class teacher of 10-A          teacherB   of 10-B
 *   ashaMum      guardian of Asha (10-A)        vikramDad  guardian of Vikram (10-B)
 *   asha         Asha's own login (pupil)       rohan      Rohan's (10-A, her classmate)
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_days_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
let today;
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

  school = await buildSchool('days-school', 'days.example');
  rival = await buildSchool('rival-days-school', 'rival.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('days-school', `${who.toLowerCase()}@days.example`);
  }
  token.rivalMum = await signIn('rival-days-school', 'ashamum@rival.example');

  const { schoolDay } = await import('../dist/dash/dash.service.js');
  today = schoolDay(new Date());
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

const send = async (who, method, path, payload) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token[who]}`,
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};
const post = (who, path, payload) => send(who, 'POST', path, payload);
const streak = (who, studentId, days) =>
  send(who, 'GET', `/v1/learning/progress/streak?studentId=${studentId}${days === undefined ? '' : `&days=${days}`}`);

const packet = (studentId, contentItemId, over = {}) => ({
  studentId,
  contentItemId,
  furthestPositionMs: 60_000,
  watchedMs: 60_000,
  clientTs: new Date().toISOString(),
  idempotencyKey: `pkt-${randomUUID().slice(0, 8)}`,
  ...over,
});

const daysOf = async (studentId) =>
  (
    await owner.query(
      `SELECT to_char(learned_on, 'YYYY-MM-DD') AS day, kinds, activities, branch_id
         FROM learning_day WHERE student_id = $1 ORDER BY learned_on`,
      [studentId],
    )
  ).rows;

/** A day this many days from today, at the school. */
const shift = (by) => {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
};

async function buildSchool(slug, domain) {
  const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
  const { id: tenantId } = await q('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const { id: branchId } = await q(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const { id: classId } = await q(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    roles[key] = (
      await q('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id', [
        tenantId,
        key,
      ])
    ).id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const people = {};
  for (const key of ['principal', 'teacherA', 'teacherB', 'ashaMum', 'vikramDad', 'asha', 'rohan']) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    people[key] = userId;
  }

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', people.teacherB],
  ]) {
    section[letter] = (
      await q(
        'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
        [tenantId, classId, letter, teacher],
      )
    ).id;
  }
  const student = async (no, sectionId, userId = null) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $3, $4, $5) RETURNING id`,
        [tenantId, branchId, no, sectionId, userId],
      )
    ).id;
  const students = {
    asha: await student('ADM-1', section.A, people.asha),
    rohan: await student('ADM-2', section.A, people.rohan),
    vikram: await student('ADM-3', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await q(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Parent')",
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, scope, branch = branchId) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      tenantId,
      userId,
      roleId,
      branch,
      scope,
    ]);
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, { own_sections: true });
  await grant(people.ashaMum, roles.parent, { own_children: true });
  await grant(people.vikramDad, roles.parent, { own_children: true });
  await grant(people.asha, roles.pupil, { own_record: true });
  await grant(people.rohan, roles.pupil, { own_record: true });

  const content = async (kind, title, durationSeconds) =>
    (
      await q(
        `INSERT INTO content_item
           (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
            school_review_state, school_reviewed_by, school_reviewed_at)
         VALUES ($1, $2, $3, $4, $5, 'staff', $6, $7, 'approved', $6, now())
         RETURNING id`,
        [tenantId, branchId, kind, title, classId, people.principal, durationSeconds],
      )
    ).id;
  const lessons = {
    first: await content('video', 'Quadratics 1', 300),
    second: await content('video', 'Quadratics 2', 300),
    third: await content('video', 'Quadratics 3', 300),
    quiz: await content('checkpoint', 'Quadratics checkpoint', null),
  };
  return { tenantId, branchId, people, students, lessons };
}

// --------------------------------------------------------------- recording

test('before anything, a learner has no streak and seven empty days', async () => {
  const { status, body, text } = await streak('asha', school.students.asha);
  assert.equal(status, 200, text);
  assert.equal(body.today, today);
  assert.equal(body.timeZone, 'Asia/Kolkata');
  assert.equal(body.current, 0);
  assert.equal(body.best, 0);
  assert.equal(body.learnedToday, false);
  assert.equal(body.lastLearnedOn, null);
  assert.equal(body.days.length, 7);
  assert.equal(body.days.at(-1).date, today);
  assert.equal(body.days[0].date, shift(-6));
  assert.ok(body.days.every((d) => d.learned === false));
});

let first;

test('a lesson watched records today, on the school’s calendar', async () => {
  first = packet(school.students.asha, school.lessons.first);
  const { status, text } = await post('asha', '/v1/learning/progress', { packets: [first] });
  assert.equal(status, 201, text);
  assert.deepEqual(await daysOf(school.students.asha), [
    { day: today, kinds: ['lesson'], activities: 1, branch_id: school.branchId },
  ]);
  const { body } = await streak('asha', school.students.asha);
  assert.equal(body.current, 1);
  assert.equal(body.best, 1);
  assert.equal(body.learnedToday, true);
  assert.equal(body.lastLearnedOn, today);
  assert.equal(body.days.at(-1).learned, true);
});

test('the same packet again is not another activity', async () => {
  const { status } = await post('asha', '/v1/learning/progress', { packets: [first] });
  assert.equal(status, 201);
  const [day] = await daysOf(school.students.asha);
  assert.equal(day.activities, 1);
});

test('nor an older packet from earlier in the lesson, which the clamp absorbs', async () => {
  await post('asha', '/v1/learning/progress', {
    packets: [packet(school.students.asha, school.lessons.first, { furthestPositionMs: 10_000, watchedMs: 10_000 })],
  });
  const [day] = await daysOf(school.students.asha);
  assert.equal(day.activities, 1);
});

test('a replay arriving on a later day does not make that day a learning day', async () => {
  // Stand today's row on yesterday, as if the packet had landed then and the
  // phone, never seeing our reply, resent it this morning.
  await owner.query("UPDATE learning_day SET learned_on = learned_on - 1 WHERE student_id = $1", [
    school.students.asha,
  ]);
  const { status } = await post('asha', '/v1/learning/progress', { packets: [first] });
  assert.equal(status, 201);
  assert.deepEqual(
    (await daysOf(school.students.asha)).map((d) => d.day),
    [shift(-1)],
  );
  // Yesterday's run still stands while today is empty: not broken at breakfast.
  const { body } = await streak('asha', school.students.asha);
  assert.equal(body.learnedToday, false);
  assert.equal(body.current, 1);
  assert.deepEqual(
    body.days.slice(-2).map((d) => d.learned),
    [true, false],
  );
});

test('watching further today makes it two in a row', async () => {
  const further = packet(school.students.asha, school.lessons.first, { furthestPositionMs: 120_000, watchedMs: 120_000 });
  await post('asha', '/v1/learning/progress', { packets: [further] });
  const days = await daysOf(school.students.asha);
  assert.deepEqual(
    days.map((d) => d.day),
    [shift(-1), today],
  );
  const { body } = await streak('asha', school.students.asha);
  assert.equal(body.current, 2);
  assert.equal(body.best, 2);
  assert.equal(body.learnedToday, true);
});

test('a lesson opened and nothing watched is not learning', async () => {
  await post('asha', '/v1/learning/progress', {
    packets: [packet(school.students.asha, school.lessons.third, { furthestPositionMs: 0, watchedMs: 0 })],
  });
  const todays = (await daysOf(school.students.asha)).at(-1);
  assert.equal(todays.activities, 1);
});

test('two lessons in one batch are one day and two activities', async () => {
  await post('ashaMum', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, school.lessons.second),
      packet(school.students.asha, school.lessons.third, { furthestPositionMs: 5_000, watchedMs: 5_000 }),
    ],
  });
  const days = await daysOf(school.students.asha);
  assert.equal(days.length, 2);
  assert.equal(days.at(-1).activities, 3);
});

test('a checkpoint sat is a day of learning; the same sitting resent is not another', async () => {
  const sitting = {
    studentId: school.students.rohan,
    contentItemId: school.lessons.quiz,
    scorePercent: 70,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'rohan-quiz-1',
  };
  const { status, text } = await post('rohan', '/v1/learning/progress/checkpoint', sitting);
  assert.equal(status, 201, text);
  assert.deepEqual(await daysOf(school.students.rohan), [
    { day: today, kinds: ['checkpoint'], activities: 1, branch_id: school.branchId },
  ]);

  await post('rohan', '/v1/learning/progress/checkpoint', sitting);
  assert.equal((await daysOf(school.students.rohan))[0].activities, 1);

  // A second sitting is another activity, and a lesson the same day adds its kind.
  await post('rohan', '/v1/learning/progress/checkpoint', { ...sitting, scorePercent: 90, idempotencyKey: 'rohan-quiz-2' });
  await post('rohan', '/v1/learning/progress', { packets: [packet(school.students.rohan, school.lessons.first)] });
  const [day] = await daysOf(school.students.rohan);
  assert.deepEqual(day.kinds, ['checkpoint', 'lesson']);
  assert.equal(day.activities, 3);
});

test('a packet for a child out of reach is dropped, and records no day for them', async () => {
  const { body } = await post('ashaMum', '/v1/learning/progress', {
    packets: [packet(school.students.vikram, school.lessons.first)],
  });
  assert.equal(body.skipped, 1);
  assert.deepEqual(await daysOf(school.students.vikram), []);
});

// ------------------------------------------------------------- the streak

test('the current run ends today or yesterday; the best is the longest there was', async () => {
  // These runs are counted in plain calendar days, whatever weekday the suite
  // happens to run on: this campus sits all seven days (S3-API-46 has its own tests below).
  await campusOffDays(school, []);
  // Vikram: five days in a row a fortnight ago, then three ending the day
  // before yesterday. Nothing yesterday or today, so the run has ended.
  const run = [-14, -13, -12, -11, -10, -4, -3, -2];
  for (const by of run) {
    await owner.query(
      `INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds)
       VALUES ($1, $2, $3, $4, ARRAY['lesson'])`,
      [school.tenantId, school.branchId, school.students.vikram, shift(by)],
    );
  }
  let { body } = await streak('vikramDad', school.students.vikram, 14);
  assert.equal(body.best, 5);
  assert.equal(body.current, 0);
  assert.equal(body.lastLearnedOn, shift(-2));
  assert.equal(body.days.length, 14);
  assert.deepEqual(
    body.days.map((d) => d.learned),
    [true, true, true, true, false, false, false, false, false, true, true, true, false, false],
  );

  // Yesterday joins the three before it.
  await owner.query(
    `INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds)
     VALUES ($1, $2, $3, $4, ARRAY['lesson'])`,
    [school.tenantId, school.branchId, school.students.vikram, shift(-1)],
  );
  ({ body } = await streak('vikramDad', school.students.vikram));
  assert.equal(body.current, 4);
  assert.equal(body.best, 5);
  assert.equal(body.learnedToday, false);
});

const campusOffDays = (campus, days) =>
  owner.query(
    `INSERT INTO campus_weekly_off (tenant_id, branch_id, off_days, updated_by_label)
     VALUES ($1, $2, $3::smallint[], 'test')
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET off_days = excluded.off_days`,
    [campus.tenantId, campus.branchId, days],
  );
const isoDay = (by) => new Date(`${shift(by)}T00:00:00Z`).getUTCDay() || 7;
const learn = (studentId, tenantId, branchId, bys) =>
  Promise.all(
    bys.map((by) =>
      owner.query(
        `INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds)
         VALUES ($1, $2, $3, $4, ARRAY['lesson']) ON CONFLICT DO NOTHING`,
        [tenantId, branchId, studentId, shift(by)],
      ),
    ),
  );

// ----------------------------------------------- the campus's week (S3-API-46)

test('a weekday the campus never opens does not break a run, and a weekday it does open does', async () => {
  const me = school.students.rohan;
  await owner.query('DELETE FROM learning_day WHERE student_id = $1', [me]);
  // Learned two days ago and today; yesterday, nothing.
  await learn(me, school.tenantId, school.branchId, [-2, 0]);

  await campusOffDays(school, []);
  let { body } = await streak('principal', me);
  assert.equal(body.current, 1, 'a missed school day ends it');
  assert.equal(body.best, 1);

  // Yesterday's weekday is the campus's day off: the run is unbroken.
  await campusOffDays(school, [isoDay(-1)]);
  ({ body } = await streak('principal', me));
  assert.equal(body.current, 2);
  assert.equal(body.best, 2);
  assert.deepEqual(body.offDays, [isoDay(-1)]);
  // The dots say which days are rest days, so a phone stops guessing.
  const dots = body.days.map((d) => [d.date, d.off]);
  assert.deepEqual(dots.find(([date]) => date === shift(-1)), [shift(-1), true]);

  // A different weekday off does not bridge a gap on yesterday's.
  const other = [1, 2, 3, 4, 5, 6, 7].find((d) => d !== isoDay(-1));
  await campusOffDays(school, [other]);
  ({ body } = await streak('principal', me));
  assert.equal(body.current, 1);
});

test('the run that ended before a day off is still the current one, until a school day passes', async () => {
  const me = school.students.rohan;
  await owner.query('DELETE FROM learning_day WHERE student_id = $1', [me]);
  // Last learned three days ago; yesterday and the day before were the campus's days off.
  await learn(me, school.tenantId, school.branchId, [-3]);
  await campusOffDays(school, [isoDay(-1), isoDay(-2)]);
  let { body } = await streak('principal', me);
  assert.equal(body.current, 1, 'nothing missed, because nothing was open');

  await campusOffDays(school, [isoDay(-1)]);
  ({ body } = await streak('principal', me));
  assert.equal(body.current, 0, 'a school day went by with nothing learned');
  assert.equal(body.best, 1);
});

test('a learner reads the week of their own campus, not another school’s', async () => {
  await campusOffDays(school, [isoDay(0)]);
  await campusOffDays(rival, []);
  await owner.query('DELETE FROM learning_day WHERE student_id = $1', [rival.students.asha]);
  await learn(rival.students.asha, rival.tenantId, rival.branchId, [-2, 0]);
  const theirs = await streak('rivalMum', rival.students.asha);
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.offDays, []);
  assert.equal(theirs.body.current, 1, 'their campus sits every day, so yesterday missed ends it');
  const ours = await streak('principal', school.students.rohan);
  assert.deepEqual(ours.body.offDays, [isoDay(0)]);
  await campusOffDays(school, []);
  // Leave both schools as the later tests found them.
  await owner.query('DELETE FROM learning_day WHERE student_id = $1', [rival.students.asha]);
  await owner.query('DELETE FROM learning_day WHERE student_id = $1', [school.students.rohan]);
});

test('the window is one to ninety days', async () => {
  assert.equal((await streak('asha', school.students.asha, 0)).status, 400);
  assert.equal((await streak('asha', school.students.asha, 91)).status, 400);
  assert.equal((await streak('asha', school.students.asha, 'week')).status, 400);
  assert.equal((await streak('asha', school.students.asha, 90)).body.days.length, 90);
});

// ------------------------------------------------------------ who reads it

test('the pupil, their parent and their class teacher read it', async () => {
  for (const who of ['asha', 'ashaMum', 'teacherA', 'principal']) {
    const { status, body } = await streak(who, school.students.asha);
    assert.equal(status, 200, who);
    assert.equal(body.current, 2, who);
  }
});

test('a classmate, another family, another section and another school do not', async () => {
  for (const who of ['rohan', 'vikramDad', 'teacherB', 'rivalMum']) {
    const { status } = await streak(who, school.students.asha);
    assert.equal(status, 403, who);
  }
  // And an id that names nobody is refused in the same words.
  const nobody = await streak('ashaMum', randomUUID());
  const theirs = await streak('ashaMum', school.students.vikram);
  assert.equal(nobody.status, 403);
  assert.equal(nobody.body.message, theirs.body.message);
});

test('another school’s days are its own', async () => {
  await owner.query(
    `INSERT INTO learning_day (tenant_id, branch_id, student_id, learned_on, kinds)
     VALUES ($1, $2, $3, $4, ARRAY['lesson'])`,
    [rival.tenantId, rival.branchId, rival.students.asha, today],
  );
  const theirs = await streak('rivalMum', rival.students.asha);
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.current, 1);
  // Our parent naming their child is refused, and their row is not in ours.
  assert.equal((await streak('ashaMum', rival.students.asha)).status, 403);
  const ours = await streak('ashaMum', school.students.asha);
  assert.equal(ours.body.current, 2);
});
