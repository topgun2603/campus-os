import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * S3-API-24 over HTTP: a chat seat that has ended cannot post.
 *
 * The rule is 0058's - a trigger on chat_message - and
 * db/test/chat-ended-seat-post.test.mjs holds the database to it, every channel
 * kind and the grace window's far edge included. This file holds the API to
 * what a phone needs from it: a refusal that is final and says why, an
 * offline send written before the end still landing, a replay still answered
 * as a replay, and the attempt on the record.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_endpost_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'ended-post-school';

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

  for (const who of ['teacher', 'pupil', 'classmate']) {
    token[who] = await signIn(`${who}@${SLUG}.example`);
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

const post = (path, who, body) => call('POST', path, who, body);
const patch = (path, who, body) => call('PATCH', path, who, body);

const send = (ch, who, { clientTs = new Date().toISOString(), key = randomUUID(), text = 'hello' } = {}) =>
  post(`/v1/chat/channels/${ch}/messages`, who, { body: text, clientTs, idempotencyKey: key });

async function buildSchool(auth) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [SLUG]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 6', 6) RETURNING id`,
    [tenantId, branchId],
  );
  const sectionId = await one(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'D') RETURNING id",
    [tenantId, classId],
  );

  const people = {};
  for (const key of ['teacher', 'pupil', 'classmate']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${SLUG}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, 'T-1', 'teacher', $3, '2024-06-01')`,
    [tenantId, branchId, people.teacher],
  );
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

  const role = async (key, level) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'smart_lms', $3)`,
      [tenantId, id, level],
    );
    return id;
  };
  const teacherRole = await role('class_teacher', 'W');
  const studentRole = await role('student', 'R');
  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branchId],
    );
  await grant(people.teacher, teacherRole);
  await grant(people.pupil, studentRole);
  await grant(people.classmate, studentRole);

  return { tenantId, branchId, people, students };
}

async function group() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Quiz club ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      { userId: school.people.classmate, partyKind: 'student', onBehalfOfStudentId: school.students.diya },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

const removePupil = async (ch) => {
  const { status, body } = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    remove: [school.people.pupil],
  });
  assert.equal(status, 200, JSON.stringify(body));
};

// --------------------------------------------------------------------- tests

test('a pupil taken out of a group cannot post into it, and is told so, finally', async () => {
  const ch = await group();
  const seated = await send(ch, 'pupil', { text: 'before' });
  assert.equal(seated.status, 201, JSON.stringify(seated.body));

  await removePupil(ch);

  const after = await send(ch, 'pupil', { text: 'still here?' });
  assert.equal(after.status, 403, JSON.stringify(after.body));
  assert.match(after.body.message, /place in this conversation has ended/);

  // Nothing landed.
  const { rows } = await owner.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1 AND author_user_id = $2',
    [ch, school.people.pupil],
  );
  assert.equal(rows[0].c, 1);

  // The classmate still seated posts as before.
  assert.equal((await send(ch, 'classmate')).status, 201);
});

test('the attempt is on the record, without the words', async () => {
  const ch = await group();
  await removePupil(ch);
  const key = `refused-${randomUUID()}`;
  const refused = await send(ch, 'pupil', { key, text: 'a secret nobody should keep' });
  assert.equal(refused.status, 403);

  const { rows } = await owner.query(
    `SELECT actor_user_id, entity_id, reason, after
       FROM audit_event
      WHERE action = 'chat_message.refused_seat_ended' AND entity_id = $1`,
    [ch],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, school.people.pupil);
  assert.equal(rows[0].reason, 'chat_message_seat_has_ended');
  assert.equal(rows[0].after.idempotencyKey, key);
  assert.doesNotMatch(JSON.stringify(rows[0]), /secret nobody/);
});

test('a message written offline before the end still lands when it arrives just after', async () => {
  const ch = await group();
  const writtenWhileSeated = new Date(Date.now() - 1000).toISOString();
  await removePupil(ch);

  const late = await send(ch, 'pupil', { clientTs: writtenWhileSeated, text: 'from the bus' });
  assert.equal(late.status, 201, JSON.stringify(late.body));
  assert.equal(late.body.replayed, false);
});

test('a replay of a send that landed while seated is still a replay after the seat ends', async () => {
  // Replays must be safe: the phone never saw our 201, and retries later.
  const ch = await group();
  const key = `replay-${randomUUID()}`;
  const clientTs = new Date().toISOString();
  const first = await send(ch, 'pupil', { key, clientTs, text: 'homework done' });
  assert.equal(first.status, 201, JSON.stringify(first.body));

  await removePupil(ch);

  const again = await send(ch, 'pupil', { key, clientTs, text: 'homework done' });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.message.id, first.body.message.id);
});

test('a pupil given their seat back posts again', async () => {
  const ch = await group();
  await removePupil(ch);
  assert.equal((await send(ch, 'pupil')).status, 403);

  const back = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    add: [{ userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav }],
  });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal((await send(ch, 'pupil')).status, 201);
});
