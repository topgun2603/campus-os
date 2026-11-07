import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A teacher's unanswered doubts, asked once on the server (S3-API-37).
 *
 * What a doubt is - the console's and the phone's definition, now the
 * server's: a pupil's top-level message in a class channel, not taken back.
 * It is answered by a standing reply from somebody seated as staff; a
 * classmate's reply does not close it, and a staff reply taken back reopens it.
 *
 * Whose: channels the caller can answer in (a current staff seat, not an
 * observer's, or moderating) for sections that are theirs (grants, class
 * teacher, timetable), and only what their seat reads (chat_seat_reads). A
 * principal not seated is not asked to answer; a pupil gets an empty page;
 * another school gets nothing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_doubts_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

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
  // Open all day, so the test does not depend on the hour it runs at; one
  // test closes the window on purpose.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  school = await buildSchool('doubts-school');
  rival = await buildSchool('rival-doubts-school');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('doubts-school', `${who.toLowerCase()}@doubts-school.example`);
  }
  token.rival = await signIn('rival-doubts-school', 'teacher@rival-doubts-school.example');
  token.rivalPrincipal = await signIn('rival-doubts-school', 'principal@rival-doubts-school.example');
  token.rivalPupil = await signIn('rival-doubts-school', 'pupil@rival-doubts-school.example');

  school.channel = {
    A: await sectionChannel(school, 'A', 'principal', school.people.teacher, [
      { userId: school.people.maths, partyKind: 'staff' },
      { userId: school.people.teacherB, partyKind: 'staff' },
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.pupil },
      { userId: school.people.classmate, partyKind: 'student', onBehalfOfStudentId: school.students.classmate },
    ]),
    B: await sectionChannel(school, 'B', 'principal', school.people.teacherB, [
      { userId: school.people.pupilB, partyKind: 'student', onBehalfOfStudentId: school.students.pupilB },
    ]),
  };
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

const call = async (method, path, who, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (path, who) => call('GET', path, who);
const post = (path, who, body) => call('POST', path, who, body);
const patch = (path, who, body) => call('PATCH', path, who, body);

async function say(channelId, who, text, replyTo) {
  const { status, body } = await post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
    ...(replyTo ? { replyToMessageId: replyTo } : {}),
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.message;
}

async function sectionChannel(s, letter, who, moderator, members) {
  const { status, body } = await post('/v1/chat/channels', who, {
    kind: 'section',
    branchId: s.branchId,
    sectionId: s.section[letter],
    name: `9-${letter}`,
    moderatorUserId: moderator,
    members,
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

const unanswered = async (who, query = '') => {
  const { status, body } = await get(`/v1/chat/doubts/unanswered${query}`, who);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};
const texts = (page) => page.items.map((d) => d.body);

/**
 *   principal  A on smart_lms across the school, on the staff register, in no class channel
 *   teacher    class teacher of 9-A, moderates its channel
 *   teacherB   class teacher of 9-B, moderates its channel - and sits in 9-A's as staff
 *   maths      timetabled to teach 9-A, sits in its channel, class teacher of nothing
 *   pupil, classmate  pupils of 9-A with their own logins
 *   pupilB     a pupil of 9-B
 */
async function buildSchool(slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [tenantId, branchId],
  );

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    roles[key] = await one(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const people = {};
  for (const key of ['principal', 'teacher', 'teacherB', 'maths', 'pupil', 'classmate', 'pupilB']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  const staff = {};
  for (const key of ['principal', 'teacher', 'teacherB', 'maths']) {
    staff[key] = await one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01') RETURNING id`,
      [tenantId, branchId, key, people[key]],
    );
  }

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacher],
    ['B', people.teacherB],
  ]) {
    section[letter] = await one(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, teacher],
    );
  }

  const students = {};
  for (const [key, letter, no] of [
    ['pupil', 'A', 'ADM-1'],
    ['classmate', 'A', 'ADM-2'],
    ['pupilB', 'B', 'ADM-3'],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, no, key, section[letter], people[key]],
    );
  }

  // Maths is timetabled in 9-A, which is what makes it one of their sections.
  const subject = await one(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
    [tenantId, branchId],
  );
  const period = await one(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
    [tenantId, branchId],
  );
  await owner.query(
    `INSERT INTO timetable_entry
       (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
     VALUES ($1, $2, $3, $4, 1, $5, $6)`,
    [tenantId, branchId, section.A, period, subject, staff.maths],
  );

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  for (const key of ['teacher', 'teacherB', 'maths']) {
    await grant(people[key], roles.class_teacher, branchId, { own_sections: true });
  }
  for (const key of ['pupil', 'classmate', 'pupilB']) {
    await grant(people[key], roles.pupil, branchId, { own_record: true });
  }

  return { tenantId, branchId, section, people, students };
}

// ============================================================== the tests

let q1;
let q3;

test('a doubt is a pupil’s question with no standing staff reply', async () => {
  const A = school.channel.A;
  q1 = await say(A, 'pupil', 'Q1: why is the discriminant b² − 4ac?');
  const q2 = await say(A, 'classmate', 'Q2: is zero a natural number?');
  q3 = await say(A, 'pupil', 'Q3: what is a surd?');

  // A classmate's answer is welcome and does not close a doubt.
  await say(A, 'classmate', 'I think it comes from completing the square', q1.id);
  // A teacher's does.
  await say(A, 'teacher', 'It depends on the convention your board uses.', q2.id);
  // A staff answer taken back reopens it.
  const answer = await say(A, 'maths', 'A root that is irrational.', q3.id);
  const withdrawn = await post(`/v1/chat/messages/${answer.id}/withdraw`, 'maths', {
    reason: 'Wrong - let me write a better one',
  });
  assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));

  // Not doubts: a teacher's own message, a pupil's reply, a doubt taken back.
  await say(A, 'teacher', 'Test on Friday.');
  await say(A, 'pupil', 'Thanks!', q2.id);
  const gone = await say(A, 'pupil', 'Q-gone: never mind');
  assert.equal(
    (await post(`/v1/chat/messages/${gone.id}/withdraw`, 'pupil', { reason: 'Worked it out' })).status,
    201,
  );

  const page = await unanswered('teacher');
  assert.deepEqual(texts(page), ['Q3: what is a surd?', 'Q1: why is the discriminant b² − 4ac?']);
  assert.equal(page.total, 2);
  assert.equal(page.nextBefore, null);
  const [first, second] = page.items;
  assert.equal(first.messageId, q3.id);
  assert.equal(first.channelName, '9-A');
  assert.equal(first.sectionId, school.section.A);
  assert.equal(first.authorUserId, school.people.pupil);
  assert.equal(first.otherReplies, 1, 'the withdrawn staff answer is still a reply');
  assert.equal(second.otherReplies, 1, 'the classmate’s answer');
  assert.equal(first.held, false);
});

test('a group is not a class channel: its messages are not doubts', async () => {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: 'Board practice',
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.pupil },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  await say(body.id, 'pupil', 'see you Saturday');
  assert.equal((await unanswered('teacher')).total, 2);
});

test('whose: a timetabled teacher yes; a seat outside one’s sections, a principal not seated, a pupil, no', async () => {
  assert.deepEqual(texts(await unanswered('maths')), [
    'Q3: what is a surd?',
    'Q1: why is the discriminant b² − 4ac?',
  ]);

  // teacherB sits in 9-A's channel as staff, but 9-A is not theirs.
  await say(school.channel.B, 'pupilB', 'QB: what is a prime?');
  assert.deepEqual(texts(await unanswered('teacherB')), ['QB: what is a prime?']);

  // A at the school, and seated nowhere: nothing to answer from.
  const principal = await unanswered('principal');
  assert.equal(principal.total, 0);

  // A pupil has no staff seat. An empty page, not a refusal.
  const pupil = await unanswered('pupil');
  assert.deepEqual(pupil, { items: [], total: 0, nextBefore: null });
});

test('paged newest first, by keyset, and filtered to a section', async () => {
  const one = await unanswered('teacher', '?limit=1');
  assert.deepEqual(texts(one), ['Q3: what is a surd?']);
  assert.equal(one.total, 2, 'the total is the whole list, not the page');
  assert.equal(one.nextBefore, q3.id);

  const two = await unanswered('teacher', `?limit=1&before=${one.nextBefore}`);
  assert.deepEqual(texts(two), ['Q1: why is the discriminant b² − 4ac?']);
  assert.equal(two.nextBefore, null);

  assert.equal((await unanswered('teacher', `?sectionId=${school.section.A}`)).total, 2);
  assert.equal((await unanswered('teacher', `?sectionId=${school.section.B}`)).total, 0);

  const bad = await get('/v1/chat/doubts/unanswered?limit=0', 'teacher');
  assert.equal(bad.status, 400);
});

test('the chat read rules: a seat given back does not read the gap', async () => {
  const A = school.channel.A;
  const out = await patch(`/v1/chat/channels/${A}/members`, 'teacher', { remove: [school.people.maths] });
  assert.equal(out.status, 200, JSON.stringify(out.body));

  // No current seat: nothing to answer from.
  assert.equal((await unanswered('maths')).total, 0);

  const gap = await say(A, 'classmate', 'Q-gap: asked while maths was out');
  const back = await patch(`/v1/chat/channels/${A}/members`, 'teacher', {
    add: [{ userId: school.people.maths, partyKind: 'staff' }],
  });
  assert.equal(back.status, 200, JSON.stringify(back.body));

  const maths = await unanswered('maths');
  assert.ok(!maths.items.some((d) => d.messageId === gap.id), 'the gap stays hidden');
  assert.equal(maths.total, 2);

  // The moderator reads the whole thread, and is asked to answer it.
  const teacher = await unanswered('teacher');
  assert.equal(teacher.items[0].messageId, gap.id);
  assert.equal(teacher.total, 3);

  // Answered, it leaves everybody's list.
  await say(A, 'teacher', 'Good question - see page 41.', gap.id);
  assert.equal((await unanswered('teacher')).total, 2);
});

test('a doubt held for quiet hours is shown to the moderator alone', async () => {
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0';
  let held;
  try {
    held = await say(school.channel.A, 'pupil', 'Q-late: asked at night');
  } finally {
    process.env.CHAT_QUIET_HOURS_START = '0';
    process.env.CHAT_QUIET_HOURS_END = '24';
  }
  const mine = await unanswered('teacher');
  const shown = mine.items.find((d) => d.messageId === held.id);
  assert.ok(shown, 'the moderator sees what is waiting for the morning');
  assert.equal(shown.held, true);

  const maths = await unanswered('maths');
  assert.ok(!maths.items.some((d) => d.messageId === held.id));

  await say(school.channel.A, 'teacher', 'Answered first thing.', held.id);
});

test('another school sees none of it, and its own doubts are its own', async () => {
  const rivalChannel = await sectionChannel(rival, 'A', 'rivalPrincipal', rival.people.teacher, [
    { userId: rival.people.pupil, partyKind: 'student', onBehalfOfStudentId: rival.students.pupil },
  ]);
  const theirQuestion = await say(rivalChannel, 'rivalPupil', 'Rival: what is a vector?');

  const theirs = await unanswered('rival');
  assert.deepEqual(texts(theirs), ['Rival: what is a vector?']);
  assert.equal(theirs.total, 1);

  const ours = await unanswered('teacher');
  assert.ok(!ours.items.some((d) => d.messageId === theirQuestion.id));
  assert.equal(ours.total, 2);

  // Paging from another school's message id finds no anchor and pages nothing.
  const across = await unanswered('teacher', `?before=${theirQuestion.id}`);
  assert.deepEqual(across.items, []);
});

test('without a sign-in, no answer', async () => {
  const response = await fetch(`${base}/v1/chat/doubts/unanswered`);
  assert.equal(response.status, 401);
});
