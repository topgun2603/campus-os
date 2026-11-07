import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-21 over HTTP: a chat seat that has ended reads only what came before
 * it ended.
 *
 * The rule is 0056's - chat_seat_reads, and triggers on reports, watermarks
 * and replies - and db/test/chat-ended-seat.test.mjs holds the database to it.
 * This file holds the API to asking it: that the feed, the unread count, the
 * last-message time, the roster, reporting and marking read all answer from
 * the seat the reader held, and that the people answerable for the whole
 * thread - its moderator, a safeguarding review at A - still read all of it.
 *
 * Each step is its own request, so its own transaction: "before" and "after"
 * are the server's clock moving between them.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_ended_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'ended-seat-school';

let owner;
let app;
let base;
let school;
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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate']) {
    token[who] = await signIn(`${who.toLowerCase()}@${SLUG}.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ plumbing

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: SLUG, email, password: PASSWORD }),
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

async function say(channelId, who, text) {
  const { status, body } = await post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.message;
}

const bodies = async (channelId, who) => {
  const { status, body } = await get(`/v1/chat/channels/${channelId}/messages`, who);
  assert.equal(status, 200, JSON.stringify(body));
  return body.messages.map((m) => m.body);
};

/**
 * A school with a class teacher, a second teacher, a principal at A, and two
 * pupils with logins of their own - the roles chat-api.test.mjs uses.
 */
async function buildSchool(auth) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [SLUG]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [tenantId, branchId],
  );
  const sectionId = await one(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'B') RETURNING id",
    [tenantId, classId],
  );

  const people = {};
  for (const key of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${SLUG}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  for (const key of ['principal', 'teacher', 'teacherB']) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, branchId, key, people[key]],
    );
  }
  const students = {};
  for (const [key, login, no] of [
    ['aarav', people.pupil, 'ADM-1'],
    ['diya', people.classmate, 'ADM-2'],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, no, key, sectionId, login],
    );
  }

  const role = async (key, level, mask) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'smart_lms', $3, $4)`,
      [tenantId, id, level, mask ?? null],
    );
    return id;
  };
  const MASK = { deny: ['withdrawn_body'] };
  const roles = {
    principal: await role('principal', 'A'),
    class_teacher: await role('class_teacher', 'W', MASK),
    student: await role('student', 'R', MASK),
  };
  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacher, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.pupil, roles.student, branchId, null);
  await grant(people.classmate, roles.student, branchId, null);

  return { tenantId, branchId, people, students };
}

/** A teacher-moderated group with both children in it. */
async function group() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Board practice ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      {
        userId: school.people.classmate,
        partyKind: 'student',
        onBehalfOfStudentId: school.students.diya,
      },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

const roster = (ch, who, change) => patch(`/v1/chat/channels/${ch}/members`, who, change);

// --------------------------------------------------------------------- tests

test('after the seat ends, the feed holds what came before and nothing after', async () => {
  const ch = await group();
  await say(ch, 'classmate', 'before');
  const ended = await roster(ch, 'teacher', { remove: [school.people.pupil] });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  await say(ch, 'classmate', 'after');

  // The ended seat: by id, the channel still opens - and holds only its history.
  assert.deepEqual(await bodies(ch, 'pupil'), ['before']);

  // Everybody answerable for the whole thread, and everybody still seated, reads it all.
  for (const who of ['classmate', 'teacher', 'principal']) {
    assert.deepEqual(await bodies(ch, who), ['after', 'before'], who);
  }
});

test('the unread count and the last-message time stop where the seat stopped', async () => {
  const ch = await group();
  const before = await say(ch, 'classmate', 'before');
  await roster(ch, 'teacher', { remove: [school.people.pupil] });
  await say(ch, 'classmate', 'after one');
  await say(ch, 'classmate', 'after two');

  const { status, body } = await get(`/v1/chat/channels/${ch}`, 'pupil');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.unreadCount, 1, 'only the message the seat read is unread');
  assert.equal(body.lastMessageAt, before.receivedAt, 'the room going on talking is not shown');
  assert.equal(body.myRole, null);

  const current = await get(`/v1/chat/channels/${ch}`, 'classmate');
  assert.notEqual(current.body.lastMessageAt, before.receivedAt);
});

test('an earlier message is still reportable; a later one does not exist to the ended seat', async () => {
  const ch = await group();
  const before = await say(ch, 'classmate', 'something unkind');
  await roster(ch, 'teacher', { remove: [school.people.pupil] });
  const after = await say(ch, 'classmate', 'something about them');

  const kept = await post(`/v1/chat/messages/${before.id}/report`, 'pupil', {
    reason: 'This is why I left',
  });
  assert.equal(kept.status, 201, JSON.stringify(kept.body));
  assert.equal(kept.body.replayed, false);

  const later = await post(`/v1/chat/messages/${after.id}/report`, 'pupil', { reason: 'Saw it' });
  assert.equal(later.status, 404, JSON.stringify(later.body));
  // The same answer as a message that was never there.
  const nothing = await post(`/v1/chat/messages/${randomUUID()}/report`, 'pupil', { reason: 'x' });
  assert.equal(nothing.status, later.status);
  assert.equal(nothing.body.message, later.body.message);

  // Only the first one is on the record.
  const { rows } = await owner.query(
    'SELECT message_id FROM chat_message_report WHERE reporter_user_id = $1 AND message_id = ANY($2)',
    [school.people.pupil, [before.id, after.id]],
  );
  assert.deepEqual(rows.map((r) => r.message_id), [before.id]);
});

test('the roster an ended seat sees is the room as it stood when they left', async () => {
  const ch = await group();
  await roster(ch, 'teacher', { remove: [school.people.pupil] });
  await roster(ch, 'teacher', { add: [{ userId: school.people.teacherB, partyKind: 'staff' }] });
  await roster(ch, 'teacher', { remove: [school.people.classmate] });

  const seen = await get(`/v1/chat/channels/${ch}`, 'pupil');
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  const byUser = Object.fromEntries(seen.body.members.map((m) => [m.userId, m]));
  assert.equal(byUser[school.people.teacherB], undefined, 'seated after they left');
  assert.equal(byUser[school.people.classmate].leftAt, null, 'still there when they left');
  assert.ok(byUser[school.people.pupil].leftAt, 'their own end');

  // The moderator sees the room as it is.
  const whole = await get(`/v1/chat/channels/${ch}`, 'teacher');
  const now = Object.fromEntries(whole.body.members.map((m) => [m.userId, m]));
  assert.ok(now[school.people.teacherB]);
  assert.ok(now[school.people.classmate].leftAt);
});

test('a seat given back reads from its return, never the gap, and cannot mark the gap read', async () => {
  const ch = await group();
  await say(ch, 'classmate', 'one');
  await roster(ch, 'teacher', { remove: [school.people.pupil] });
  const gap = await say(ch, 'classmate', 'while you were out');
  const back = await roster(ch, 'teacher', {
    add: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  const welcome = await say(ch, 'classmate', 'welcome back');

  assert.deepEqual(await bodies(ch, 'pupil'), ['welcome back', 'one']);

  const list = await get('/v1/chat/channels', 'pupil');
  const mine = list.body.items.find((c) => c.id === ch);
  assert.equal(mine.unreadCount, 2, 'the gap is not unread either');

  const gapRead = await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: gap.id });
  assert.equal(gapRead.status, 404, JSON.stringify(gapRead.body));

  const read = await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: welcome.id });
  assert.equal(read.status, 201, JSON.stringify(read.body));
  assert.equal(read.body.unreadCount, 0);

  const reply = await post(`/v1/chat/channels/${ch}/messages`, 'pupil', {
    body: 'what did I miss?',
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
    replyToMessageId: gap.id,
  });
  assert.equal(reply.status, 404, JSON.stringify(reply.body));

  // The classmate, seated throughout, reads every word.
  assert.deepEqual(await bodies(ch, 'classmate'), ['welcome back', 'while you were out', 'one']);
});
