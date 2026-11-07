import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { io as connectSocket } from 'socket.io-client';
import { SignJWT, importPKCS8 } from 'jose';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-25: chat in real time.
 *
 * Two API instances - two "tasks" - in this process, joined by the Redis
 * adapter on the Redis compose.yaml runs, so a message sent through one
 * reaches a handset connected to the other. Real Socket.IO clients, real
 * tokens, a database of its own.
 *
 * What is held here: who may connect (the same token as REST, and chat at
 * all), who hears what (live seats only, what each seat reads, held messages
 * to their author), that an ended seat is told and then hears nothing, that
 * another school and a pupil outside a staff room hear nothing and cannot
 * type in, quiet hours as the REST path keeps them, and that catching up after
 * a reconnect misses nothing - including a send still in flight.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const REDIS = process.env.CHAT_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/9';

const dbName = `campus_os_rt_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'realtime-school';
const OTHER = 'realtime-other-school';

let owner;
let apps = [];
let bases = [];
let school;
let privateKey;
const token = {};
const sockets = [];
let storageDir;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  // One signing key for both tasks, as a deployment has: a token one task
  // issued is a token the other accepts.
  const pem = await TokensService.generatePem();
  privateKey = pem.privateKey;
  process.env.AUTH_JWT_PRIVATE_KEY = pem.privateKey;
  process.env.AUTH_JWT_PUBLIC_KEY = pem.publicKey;
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';
  process.env.REDIS_URL = REDIS;
  // A db index of its own (/9 above), and a key of this run's own: nothing here
  // flushes or reads the shared Redis, and other runs on it are not heard.
  process.env.CHAT_SOCKET_REDIS_KEY = `chat-test-${randomUUID()}`;
  process.env.CHAT_RELEASE_SWEEP_MS = '200';
  // Files (S3-API-26) on this machine, in a directory of this run's own.
  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-chat-rt-'));
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth, SLUG);
  // Another school, whose teacher is the stranger.
  await buildSchool(auth, OTHER);

  const { createApp } = await import('../dist/app.factory.js');
  for (let i = 0; i < 2; i += 1) {
    const app = await createApp();
    await app.listen(0, '127.0.0.1');
    apps.push(app);
    bases.push(await app.getUrl());
  }

  for (const who of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate', 'parent', 'clerk']) {
    token[who] = await signIn(`${who.toLowerCase()}@${SLUG}.example`, SLUG);
  }
  token.stranger = await signIn(`teacher@${OTHER}.example`, OTHER);
});

test.after(async () => {
  for (const socket of sockets) socket.disconnect();
  for (const app of apps) await app?.close();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test.afterEach(() => {
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';
});

// ------------------------------------------------------------------ plumbing

async function signIn(email, slug) {
  const response = await fetch(`${bases[0]}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, body, task = 0) => {
  const response = await fetch(`${bases[task]}${path}`, {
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
  return body;
}

/**
 * A handset: connected to one task, every event it hears kept in order, and
 * a way to wait for the one a test expects - or to be sure one never comes.
 */
function handset(who, { task = 0, auth } = {}) {
  const heard = [];
  const socket = connectSocket(bases[task], {
    path: '/v1/chat/socket',
    transports: ['websocket'],
    reconnection: false,
    auth: auth ?? { token: token[who] },
  });
  sockets.push(socket);
  socket.onAny((event, payload) => heard.push({ event, payload }));

  const ready = new Promise((resolve, reject) => {
    socket.once('ready', resolve);
    socket.once('connect_error', reject);
  });

  const find = (event, match) =>
    heard.find((h) => h.event === event && (!match || match(h.payload)))?.payload;

  return {
    socket,
    heard,
    ready,
    async hear(event, match, ms = 5_000) {
      const until = Date.now() + ms;
      for (;;) {
        const found = find(event, match);
        if (found) return found;
        if (Date.now() > until) {
          assert.fail(`no ${event} heard; heard ${JSON.stringify(heard.map((h) => h.event))}`);
        }
        await sleep(25);
      }
    },
    async never(event, match, ms = 800) {
      await sleep(ms);
      assert.equal(find(event, match), undefined, `${event} should not have been heard`);
    },
    emit(event, payload) {
      return new Promise((resolve) => socket.emit(event, payload, resolve));
    },
    close() {
      socket.disconnect();
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function buildSchool(auth, slug) {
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
  const people = {};
  for (const key of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate', 'parent', 'clerk']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  const sectionId = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'B', $3) RETURNING id`,
    [tenantId, classId, people.teacher],
  );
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
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.aarav, people.parent],
  );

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
    parent: await role('parent', 'R', MASK),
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
  await grant(people.parent, roles.parent, branchId, null);
  // The clerk holds no chat at all.

  return { tenantId, branchId, people, students };
}

/** A teacher-moderated group with both children in it. */
async function group(extra = []) {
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
      ...extra,
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

/** The pupil's one-to-one with their class teacher, their mother observing. */
async function direct() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'direct',
    branchId: school.branchId,
    name: `Aarav ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      {
        userId: school.people.parent,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.students.aarav,
      },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

/**
 * Calls the catch-up until `done` is satisfied. Generous, because the horizon
 * is the oldest transaction running anywhere on the server - and while this
 * suite runs, every other test file is migrating a database of its own.
 */
async function catchUp(who, since, done = () => true, ms = 90_000) {
  const until = Date.now() + ms;
  let cursor = since;
  const messages = [];
  for (;;) {
    const { status, body } = await get(
      `/v1/chat/changes${cursor ? `?since=${encodeURIComponent(cursor)}` : ''}`,
      who,
    );
    assert.equal(status, 200, JSON.stringify(body));
    messages.push(...body.messages);
    cursor = body.cursor;
    if (!body.more && done(messages)) return { messages, cursor };
    if (Date.now() > until) return { messages, cursor };
    if (!body.more) await sleep(100);
  }
}

// ------------------------------------------------------------- who connects

test('a connection without a token, or with a bad one, is refused; one without chat is forbidden', async () => {
  const none = handset(null, { auth: {} });
  await assert.rejects(none.ready, (error) => error.message === 'unauthorized');

  const forged = handset(null, { auth: { token: 'not.a.token' } });
  await assert.rejects(forged.ready, (error) => error.message === 'unauthorized');

  const clerk = handset('clerk');
  await assert.rejects(clerk.ready, (error) => {
    assert.equal(error.message, 'forbidden');
    assert.equal(error.data.code, 'forbidden');
    return true;
  });
});

test('the connection names the live seats it will hear, and closes when its token expires', async () => {
  const ch = await group();
  const pupil = handset('pupil');
  const ready = await pupil.ready;
  assert.equal(ready.userId, school.people.pupil);
  assert.ok(ready.channels.includes(ch));
  pupil.close();

  // A token that lives two seconds, signed with the deployment's key.
  const short = await new SignJWT({
    sub: school.people.pupil,
    tid: school.tenantId,
    sid: randomUUID(),
    name: 'pupil',
    branches: [school.branchId],
    roles: ['student'],
  })
    .setProtectedHeader({ alg: 'EdDSA' })
    .setIssuer('campus-os')
    .setAudience('campus-os-api')
    .setSubject(school.people.pupil)
    .setIssuedAt()
    .setExpirationTime('2s')
    .sign(await importPKCS8(privateKey, 'EdDSA'));
  const brief = handset(null, { auth: { token: short } });
  await brief.ready;
  await brief.hear('session.expired', null, 5_000);
  const until = Date.now() + 2_000;
  while (brief.socket.connected && Date.now() < until) await sleep(25);
  assert.equal(brief.socket.connected, false);
});

// ------------------------------------------------------------- who hears what

test('across two API tasks: a message, typing, delivered, read and a withdrawal, live', async () => {
  const ch = await group();
  const teacher = handset('teacher', { task: 0 });
  const pupil = handset('pupil', { task: 1 });
  await Promise.all([teacher.ready, pupil.ready]);

  // Sent through task 0, heard on task 1.
  const sent = await say(ch, 'teacher', 'Board practice at 4');
  const message = await pupil.hear('message', (m) => m.id === sent.message.id);
  assert.equal(message.body, 'Board practice at 4');
  assert.equal(message.channelId, ch);
  assert.equal(message.held, false);
  // The author's own other handsets hear it too.
  await teacher.hear('message', (m) => m.id === sent.message.id);

  // Typing, from task 1 to task 0, and never back to the typist.
  const typed = await pupil.emit('typing', { channelId: ch, state: 'start' });
  assert.deepEqual(typed, { ok: true, relayed: true });
  const typing = await teacher.hear('typing', (t) => t.channelId === ch);
  assert.equal(typing.userId, school.people.pupil);
  assert.equal(typing.state, 'start');
  await pupil.never('typing', (t) => t.userId === school.people.pupil, 300);
  // A second "start" inside the interval is not relayed again.
  assert.equal((await pupil.emit('typing', { channelId: ch, state: 'start' })).relayed, false);

  // Delivered over the socket: the author's ticks move.
  const delivered = await pupil.emit('delivered', { channelId: ch, messageId: sent.message.id });
  assert.equal(delivered.ok, true, JSON.stringify(delivered));
  assert.equal(delivered.moved, true);
  const tick = await teacher.hear('receipt', (r) =>
    r.messages.some((m) => m.messageId === sent.message.id && m.delivered === 1),
  );
  assert.equal(tick.channelId, ch);
  const first = tick.messages.find((m) => m.messageId === sent.message.id);
  assert.equal(first.recipients, 2, 'two children it was for');
  assert.equal(first.state, 'sent', 'one of two has it');

  // Read over REST by both: read implies delivered, and the ticks go blue.
  await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: sent.message.id });
  await post(`/v1/chat/channels/${ch}/read`, 'classmate', { messageId: sent.message.id });
  await teacher.hear('receipt', (r) =>
    r.messages.some((m) => m.messageId === sent.message.id && m.state === 'read'),
  );
  // Nobody but the author hears whose reading moved what.
  await pupil.never('receipt');

  // The feed shows the author the same ticks, and nobody else any.
  const feed = await get(`/v1/chat/channels/${ch}/messages`, 'teacher');
  assert.deepEqual(feed.body.messages[0].receipt, { recipients: 2, delivered: 2, read: 2, state: 'read' });
  const theirs = await get(`/v1/chat/channels/${ch}/messages`, 'pupil');
  assert.equal(theirs.body.messages[0].receipt, undefined);

  // Withdrawn: a tombstone, never the body.
  const withdrawn = await post(`/v1/chat/messages/${sent.message.id}/withdraw`, 'teacher', {
    reason: 'Wrong time',
  });
  assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));
  const tombstone = await pupil.hear('message.withdrawn', (w) => w.messageId === sent.message.id);
  assert.equal(tombstone.channelId, ch);
  assert.equal(tombstone.withdrawnReason, 'Wrong time');
  assert.equal(tombstone.body, undefined);
  assert.equal(JSON.stringify(tombstone).includes('Board practice at 4'), false);
});

test('an ended seat is told it ended, and hears nothing after - not even typing', async () => {
  const ch = await group();
  const pupil = handset('pupil', { task: 1 });
  await pupil.ready;

  const ended = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    remove: [school.people.pupil],
  });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  const seat = await pupil.hear('seat', (s) => s.channelId === ch);
  assert.equal(seat.state, 'ended');

  await say(ch, 'classmate', 'after they left');
  const classmate = handset('classmate');
  await classmate.ready;
  await classmate.emit('typing', { channelId: ch, state: 'start' });
  await pupil.never('message', (m) => m.channelId === ch);
  await pupil.never('typing', (t) => t.channelId === ch, 200);

  // And cannot type into it, nor acknowledge anything in it.
  const typed = await pupil.emit('typing', { channelId: ch, state: 'start' });
  assert.equal(typed.ok, false);
  assert.equal(typed.status, 404);

  // Seated again: told so.
  const back = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    add: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  await pupil.hear('seat', (s) => s.channelId === ch && s.state === 'seated');
});

test('a pupil does not hear a staff room, and cannot type into it', async () => {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Staffroom ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.teacherB, partyKind: 'staff' }],
  });
  assert.equal(status, 201, JSON.stringify(body));
  const staffroom = body.id;

  const pupil = handset('pupil');
  const teacherB = handset('teacherB', { task: 1 });
  const [ready] = await Promise.all([pupil.ready, teacherB.ready]);
  assert.equal(ready.channels.includes(staffroom), false);

  const sent = await say(staffroom, 'teacher', 'Cover for 9-B tomorrow');
  await teacherB.hear('message', (m) => m.id === sent.message.id);
  await pupil.never('message', (m) => m.channelId === staffroom);

  const typed = await pupil.emit('typing', { channelId: staffroom, state: 'start' });
  assert.deepEqual(typed, {
    ok: false,
    status: 404,
    error: 'No such conversation, or not one you can write in.',
  });
  // The same answer as a conversation that does not exist.
  const nowhere = await pupil.emit('typing', { channelId: randomUUID(), state: 'start' });
  assert.deepEqual(nowhere, typed);

  const ack = await pupil.emit('read', { channelId: staffroom, messageId: sent.message.id });
  assert.equal(ack.ok, false);
  assert.equal(ack.status, 404);
});

test('another school hears nothing, cannot type in, and catches up on nothing', async () => {
  const ch = await group();
  const stranger = handset('stranger', { task: 1 });
  await stranger.ready;
  const start = await catchUp('stranger', null);

  const sent = await say(ch, 'teacher', 'For this school only');
  await stranger.never('message');

  const typed = await stranger.emit('typing', { channelId: ch, state: 'start' });
  assert.equal(typed.ok, false);
  assert.equal(typed.status, 404);
  const ack = await stranger.emit('delivered', { channelId: ch, messageId: sent.message.id });
  assert.equal(ack.ok, false);
  assert.equal(ack.status, 404);

  const after = await catchUp('stranger', start.cursor, () => true, 500);
  assert.deepEqual(after.messages, []);

  const receipts = await get(`/v1/chat/messages/${sent.message.id}/receipts`, 'stranger');
  assert.equal(receipts.status, 404);
});

test('an observer hears the thread, cannot type in it, and is not counted in the ticks', async () => {
  const ch = await direct();
  const parent = handset('parent', { task: 1 });
  await parent.ready;

  const sent = await say(ch, 'teacher', 'Aarav did well today');
  await parent.hear('message', (m) => m.id === sent.message.id);

  const typed = await parent.emit('typing', { channelId: ch, state: 'start' });
  assert.equal(typed.ok, false);

  // The guardian has read it; the child has not. Still one recipient, not read.
  const read = await parent.emit('read', { channelId: ch, messageId: sent.message.id });
  assert.equal(read.ok, true, JSON.stringify(read));
  const receipts = await get(`/v1/chat/messages/${sent.message.id}/receipts`, 'teacher');
  assert.equal(receipts.status, 200, JSON.stringify(receipts.body));
  assert.deepEqual(receipts.body.summary, { recipients: 1, delivered: 0, read: 0, state: 'sent' });
  assert.deepEqual(
    receipts.body.members.map((m) => [m.userId, m.delivered, m.read]),
    [[school.people.pupil, false, false]],
  );

  await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: sent.message.id });
  const after = await get(`/v1/chat/messages/${sent.message.id}/receipts`, 'teacher');
  assert.deepEqual(after.body.summary, { recipients: 1, delivered: 1, read: 1, state: 'read' });

  // Who read the teacher's message is the teacher's to know - not the child's,
  // not the parent's, and not the principal's.
  for (const who of ['pupil', 'parent', 'principal']) {
    const peek = await get(`/v1/chat/messages/${sent.message.id}/receipts`, who);
    assert.equal(peek.status, 404, who);
  }
});

// ------------------------------------------------------------- quiet hours

test('quiet hours: a held message reaches its author only, typing is not relayed, and the morning is pushed', async () => {
  const ch = await group();
  const teacher = handset('teacher');
  const pupil = handset('pupil', { task: 1 });
  await Promise.all([teacher.ready, pupil.ready]);

  // A window that never opens: it is always night.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0';

  const sent = await say(ch, 'teacher', 'Tomorrow, bring your atlas');
  assert.equal(sent.held, true);
  const own = await teacher.hear('message', (m) => m.id === sent.message.id);
  assert.equal(own.held, true);
  await pupil.never('message', (m) => m.id === sent.message.id);

  const typed = await teacher.emit('typing', { channelId: ch, state: 'start' });
  assert.deepEqual(typed, { ok: true, relayed: false, reason: 'quiet_hours' });
  await pupil.never('typing', (t) => t.channelId === ch, 300);

  // A held message cannot be acknowledged by somebody it has not reached:
  // the same answer as a message that does not exist.
  const early = await pupil.emit('delivered', { channelId: ch, messageId: sent.message.id });
  assert.deepEqual([early.ok, early.status], [false, 404]);
  const feed = await get(`/v1/chat/channels/${ch}/messages`, 'pupil');
  assert.equal(feed.body.messages.some((m) => m.id === sent.message.id), false);

  // Morning comes a second from now. Nothing is written when a hold ends; the
  // sweep notices, and the handset hears the message as it is now.
  await owner.query(
    "UPDATE chat_message SET deliver_after = now() + interval '1 second' WHERE id = $1",
    [sent.message.id],
  );
  const morning = await pupil.hear('message', (m) => m.id === sent.message.id, 8_000);
  assert.equal(morning.held, false);
  assert.equal(morning.body, 'Tomorrow, bring your atlas');
});

// ------------------------------------------------------------- catching up

/*
 * With S3-API-26: a file is part of the message the socket pushes, and a
 * withdrawal takes it out of what a masked reader catches up on - the socket,
 * the feed and the catch-up render a message one way (chat.records.ts).
 */
test('a file rides the socket with its facts, and a withdrawal takes it out of the catch-up', async () => {
  const ch = await group();
  const pupil = handset('pupil', { task: 1 });
  await pupil.ready;
  const start = await catchUp('pupil', null);

  const form = new FormData();
  form.append('kind', 'document');
  form.append(
    'file',
    new Blob([Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n')], {
      type: 'application/pdf',
    }),
    'worksheet.pdf',
  );
  const uploaded = await fetch(`${bases[0]}/v1/chat/channels/${ch}/attachments`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.teacher}` },
    body: form,
  });
  const file = JSON.parse(await uploaded.text());
  assert.equal(uploaded.status, 201, JSON.stringify(file));

  const sent = await post(`/v1/chat/channels/${ch}/messages`, 'teacher', {
    body: '',
    attachments: [{ id: file.id }],
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const id = sent.body.message.id;

  const heard = await pupil.hear('message', (m) => m.id === id);
  assert.equal(heard.attachments.length, 1);
  assert.equal(heard.attachments[0].id, file.id);
  assert.equal(heard.attachments[0].kind, 'document');
  assert.equal(heard.attachments[0].fileName, 'worksheet.pdf');

  const taken = await post(`/v1/chat/messages/${id}/withdraw`, 'teacher', { reason: 'Wrong class' });
  assert.equal(taken.status, 201, JSON.stringify(taken.body));
  await pupil.hear('message.withdrawn', (w) => w.messageId === id);

  const caught = await catchUp('pupil', start.cursor, (m) =>
    m.some((x) => x.id === id && x.withdrawn),
  );
  const found = caught.messages.find((m) => m.id === id);
  assert.equal(found.withdrawn, true);
  assert.equal(found.body, undefined, 'the body is masked');
  assert.deepEqual(found.attachments, [], 'and the file goes where the words go');
});

test('catching up brings what was sent, withdrawn and released while away - once each', async () => {
  const ch = await group();
  const start = await catchUp('pupil', null);
  assert.deepEqual(start.messages, []);

  const kept = await say(ch, 'teacher', 'one');
  const taken = await say(ch, 'teacher', 'two');
  await post(`/v1/chat/messages/${taken.message.id}/withdraw`, 'teacher', { reason: 'Mistake' });

  // The catch-up spans every conversation the pupil is in, and the cursor
  // started at the server's horizon - so writes from earlier tests that were
  // still behind it may arrive too. This test reads its own conversation.
  const here = (messages) => messages.filter((m) => m.channelId === ch);
  const first = await catchUp('pupil', start.cursor, (m) =>
    here(m).some((x) => x.id === taken.message.id && x.withdrawn),
  );
  const mine = here(first.messages);
  const byId = Object.fromEntries(mine.map((m) => [m.id, m]));
  assert.equal(byId[kept.message.id].body, 'one');
  assert.equal(byId[taken.message.id].withdrawn, true);
  assert.equal(byId[taken.message.id].body, undefined, 'the mask holds on the catch-up too');
  assert.equal(mine.length, 2, 'one record per message, as it is now');

  // Nothing twice.
  const again = await catchUp('pupil', first.cursor, () => true, 300);
  assert.deepEqual(here(again.messages), []);

  // A hold ending is not a write, and is still caught up on.
  process.env.CHAT_QUIET_HOURS_END = '0';
  const held = await say(ch, 'teacher', 'held');
  process.env.CHAT_QUIET_HOURS_END = '24';
  const whileHeld = await catchUp('pupil', again.cursor, () => true, 300);
  assert.equal(whileHeld.messages.some((m) => m.id === held.message.id), false);
  await owner.query(
    "UPDATE chat_message SET deliver_after = now() + interval '200 milliseconds' WHERE id = $1",
    [held.message.id],
  );
  await sleep(400);
  const released = await catchUp('pupil', whileHeld.cursor, (m) =>
    m.some((x) => x.id === held.message.id),
  );
  const found = released.messages.find((m) => m.id === held.message.id);
  assert.ok(found, 'the released message is caught up on');
  assert.equal(found.held, false);

  // The ended seat's catch-up stops where the seat stopped.
  await patch(`/v1/chat/channels/${ch}/members`, 'teacher', { remove: [school.people.pupil] });
  await say(ch, 'teacher', 'after');
  const after = await say(ch, 'classmate', 'after, again');
  // Waits until the room's later writes are past the horizon for somebody
  // still seated, so the ended seat's empty answer is not just "too soon".
  await catchUp('classmate', released.cursor, (m) => m.some((x) => x.id === after.message.id));
  const gone = await catchUp('pupil', released.cursor, () => true, 300);
  // (The held message may come again: moving its hold above was a write, and
  // it is a message this seat read. What was said after it ended may not.)
  assert.deepEqual(
    here(gone.messages).filter((m) => m.id !== held.message.id),
    [],
  );

  const bad = await get('/v1/chat/changes?since=not-a-cursor', 'pupil');
  assert.equal(bad.status, 400);
});

test('catching up never skips a send that was still in flight when the cursor was taken', async () => {
  const ch = await group();
  const start = await catchUp('pupil', null);

  // A slow send: begun, written, not yet committed.
  const slow = new pg.Client({ connectionString: ownerUrl.toString() });
  await slow.connect();
  const slowId = randomUUID();
  try {
    await slow.query('BEGIN');
    await slow.query(
      `INSERT INTO chat_message
         (id, tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'teacher', 'slow', now(), $5)`,
      [slowId, school.tenantId, ch, school.people.teacher, randomUUID()],
    );

    // A fast one, sent and committed after it.
    const fast = await say(ch, 'teacher', 'fast');

    // While the slow one is open, the fast one is held back with it rather
    // than handed out ahead of it.
    const during = await catchUp('pupil', start.cursor, () => true, 300);
    assert.equal(during.messages.some((m) => m.id === slowId), false);
    assert.equal(during.messages.some((m) => m.id === fast.message.id), false);

    await slow.query('COMMIT');

    const after = await catchUp('pupil', during.cursor, (m) =>
      [slowId, fast.message.id].every((id) => m.some((x) => x.id === id)),
    );
    const ids = after.messages.map((m) => m.id);
    assert.ok(ids.includes(slowId), 'the slow send is not skipped');
    assert.ok(ids.includes(fast.message.id));
  } finally {
    await slow.query('ROLLBACK').catch(() => undefined);
    await slow.end();
  }
});

// ------------------------------------------------------------- the watermarks

test('delivered: forward only, recorded when it moves, and never at a message the seat cannot read', async () => {
  const ch = await group();
  const one = await say(ch, 'teacher', 'one');
  const two = await say(ch, 'teacher', 'two');

  const moved = await post(`/v1/chat/channels/${ch}/delivered`, 'pupil', { messageId: two.message.id });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  assert.deepEqual(moved.body, {
    channelId: ch,
    lastDeliveredMessageId: two.message.id,
    moved: true,
  });

  const back = await post(`/v1/chat/channels/${ch}/delivered`, 'pupil', { messageId: one.message.id });
  assert.equal(back.status, 201);
  assert.deepEqual(back.body, { channelId: ch, lastDeliveredMessageId: two.message.id, moved: false });

  // Read never goes backwards either, and an older read leaves it where it is.
  await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: two.message.id });
  const older = await post(`/v1/chat/channels/${ch}/read`, 'pupil', { messageId: one.message.id });
  assert.equal(older.body.lastReadMessageId, two.message.id);

  const { rows } = await owner.query(
    `SELECT action FROM audit_event
      WHERE tenant_id = $1 AND entity_id = $2 AND actor_user_id = $3
        AND action IN ('chat_channel.delivered', 'chat_channel.read')
      ORDER BY occurred_at`,
    [school.tenantId, ch, school.people.pupil],
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    ['chat_channel.delivered', 'chat_channel.read'],
    'one record per move, none for a move that did not happen',
  );

  // Another conversation's message, and one from a gap, are both "no such message".
  const elsewhere = await group();
  const there = await say(elsewhere, 'teacher', 'elsewhere');
  const wrong = await post(`/v1/chat/channels/${ch}/delivered`, 'pupil', { messageId: there.message.id });
  assert.equal(wrong.status, 404);

  await patch(`/v1/chat/channels/${ch}/members`, 'teacher', { remove: [school.people.pupil] });
  const gap = await say(ch, 'teacher', 'while away');
  await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    add: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  const fromGap = await post(`/v1/chat/channels/${ch}/delivered`, 'pupil', { messageId: gap.message.id });
  assert.equal(fromGap.status, 404);
});

// ------------------------------------------- conveniences, live (S3-API-27)

const put = (path, who, body) => call('PUT', path, who, body ?? {});
const del = (path, who) => call('DELETE', path, who);

test('reactions, edits and pins arrive live, as each reader is shown them, and are caught up on', async () => {
  const ch = await group();
  const teacher = handset('teacher', { task: 0 });
  const pupil = handset('pupil', { task: 1 });
  const classmate = handset('classmate', { task: 1 });
  await Promise.all([teacher.ready, pupil.ready, classmate.ready]);
  const start = await catchUp('classmate', null);

  const sent = await say(ch, 'teacher', 'Board practice at 4');
  const id = sent.message.id;
  await pupil.hear('message', (m) => m.id === id);

  // A reaction, across tasks: the counts to everybody, "mine" to its maker.
  const reacted = await put(`/v1/chat/messages/${id}/reaction`, 'pupil', { emoji: 'heart' });
  assert.equal(reacted.status, 200, JSON.stringify(reacted.body));
  const toTeacher = await teacher.hear(
    'message.updated',
    (u) => u.messageId === id && u.change === 'reaction',
  );
  assert.equal(toTeacher.channelId, ch);
  assert.deepEqual(toTeacher.reactions, [{ emoji: 'heart', count: 1 }]);
  assert.equal(toTeacher.myReaction, null);
  assert.equal(toTeacher.body, 'Board practice at 4');
  const toPupil = await pupil.hear(
    'message.updated',
    (u) => u.messageId === id && u.change === 'reaction',
  );
  assert.equal(toPupil.myReaction, 'heart', 'the reactor’s own devices see it as theirs');

  // An edit: the new text, and a version later than the reaction's.
  const edited = await patch(`/v1/chat/messages/${id}`, 'teacher', { body: 'Board practice at 4.30' });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const edit = await classmate.hear('message.updated', (u) => u.messageId === id && u.change === 'edited');
  assert.equal(edit.body, 'Board practice at 4.30');
  assert.equal(edit.edited, true);
  assert.ok(edit.editedAt);
  assert.deepEqual(edit.reactions, [{ emoji: 'heart', count: 1 }], 'the whole state, not the change');
  assert.ok(BigInt(edit.version) > BigInt(toTeacher.version), 'versions only grow');

  // A pin and an unpin, by the moderator.
  assert.equal((await put(`/v1/chat/messages/${id}/pin`, 'teacher')).status, 200);
  const pinned = await pupil.hear('message.updated', (u) => u.messageId === id && u.change === 'pinned');
  assert.ok(pinned.pinnedAt);
  assert.equal(pinned.body, 'Board practice at 4.30');
  assert.equal((await del(`/v1/chat/messages/${id}/pin`, 'teacher')).status, 200);
  const unpinned = await pupil.hear('message.updated', (u) => u.messageId === id && u.change === 'unpinned');
  assert.equal(unpinned.pinnedAt, null);

  // Caught up on by somebody who was not listening: the message as it is now.
  const here = (messages) => messages.find((m) => m.id === id);
  const first = await catchUp('classmate', start.cursor, (m) => here(m)?.edited === true);
  const now = here(first.messages);
  assert.equal(now.body, 'Board practice at 4.30');
  assert.equal(now.edited, true);
  assert.deepEqual(now.reactions, [{ emoji: 'heart', count: 1 }]);
  assert.equal(now.myReaction, null);
  assert.equal(now.pinnedAt, null);

  // A reaction taken back is a change to catch up on too, though it is a row
  // of its own: the message is restamped with it.
  assert.equal((await del(`/v1/chat/messages/${id}/reaction`, 'pupil')).status, 200);
  const later = await catchUp('classmate', first.cursor, (m) => here(m)?.reactions?.length === 0);
  assert.deepEqual(here(later.messages)?.reactions, []);

  // A seat that has ended hears nothing more of the message.
  const ended = await patch(`/v1/chat/channels/${ch}/members`, 'teacher', {
    remove: [school.people.classmate],
  });
  assert.equal(ended.status, 200, JSON.stringify(ended.body));
  await classmate.hear('seat', (s) => s.channelId === ch && s.state === 'ended');
  assert.equal(
    (await put(`/v1/chat/messages/${id}/reaction`, 'pupil', { emoji: 'thanks' })).status,
    200,
  );
  await teacher.hear(
    'message.updated',
    (u) => u.messageId === id && u.reactions.some((r) => r.emoji === 'thanks'),
  );
  await classmate.never(
    'message.updated',
    (u) => u.messageId === id && u.reactions.some((r) => r.emoji === 'thanks'),
  );
  // Its catch-up still brings the message - it read it - but as its seat
  // reads it: a reaction made after the seat ended is not counted.
  const afterEnd = await catchUp('classmate', later.cursor, (m) => here(m) !== undefined);
  const seen = here(afterEnd.messages);
  assert.ok(seen, 'the restamped message comes back to a seat that read it');
  assert.equal(seen.reactions.some((r) => r.emoji === 'thanks'), false);
});

test('an observer hears reactions but makes none; another school hears nothing', async () => {
  const ch = await direct();
  const parent = handset('parent', { task: 1 });
  const stranger = handset('stranger', { task: 0 });
  await Promise.all([parent.ready, stranger.ready]);

  const sent = await say(ch, 'teacher', 'Aarav did well today');
  const id = sent.message.id;
  const reacted = await put(`/v1/chat/messages/${id}/reaction`, 'pupil', { emoji: 'thumbs_up' });
  assert.equal(reacted.status, 200, JSON.stringify(reacted.body));
  const heard = await parent.hear('message.updated', (u) => u.messageId === id);
  assert.deepEqual(heard.reactions, [{ emoji: 'thumbs_up', count: 1 }]);
  assert.equal(heard.myReaction, null);

  const refused = await put(`/v1/chat/messages/${id}/reaction`, 'parent', { emoji: 'heart' });
  assert.equal(refused.status, 403, 'an observer reads and does not write - reactions included');
  await stranger.never('message.updated', (u) => u.messageId === id, 300);
});
