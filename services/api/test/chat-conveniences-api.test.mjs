import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * S3-API-27 over HTTP: reactions, a short edit window, pinned messages, a
 * person's own mute, pin and archive, and search within what a seat reads.
 *
 * 0061 holds the rules in the database and db/test/chat-conveniences.test.mjs
 * holds the database to them. This file holds the API to the same lines: every
 * convenience is refused where writing is refused - an observer, an ended
 * seat, another school - and every read is bounded by the seat, as the feed is.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_conv_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'conveniences-school';
const OTHER = 'conveniences-other-school';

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
  school = await buildSchool(auth, SLUG);
  await buildSchool(auth, OTHER);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate', 'parent']) {
    token[who] = await signIn(`${who.toLowerCase()}@${SLUG}.example`, SLUG);
  }
  token.stranger = await signIn(`teacher@${OTHER}.example`, OTHER);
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

async function signIn(email, slug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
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
const put = (path, who, body) => call('PUT', path, who, body);
const patch = (path, who, body) => call('PATCH', path, who, body);
const del = (path, who) => call('DELETE', path, who);

async function say(channelId, who, text) {
  const { status, body } = await post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.message;
}

const feed = async (channelId, who) => {
  const { status, body } = await get(`/v1/chat/channels/${channelId}/messages`, who);
  assert.equal(status, 200, JSON.stringify(body));
  return body.messages;
};

const events = async (action) =>
  (
    await owner.query(
      'SELECT action, entity_id, actor_user_id, after FROM audit_event WHERE action = $1',
      [action],
    )
  ).rows;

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
  for (const key of ['principal', 'teacher', 'teacherB', 'pupil', 'classmate', 'parent']) {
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

  return { tenantId, branchId, people, students };
}

/** A teacher-moderated group with both children, Aarav's mother observing, and teacherB seated. */
async function group() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Board practice ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.teacherB, partyKind: 'staff' },
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      {
        userId: school.people.classmate,
        partyKind: 'student',
        onBehalfOfStudentId: school.students.diya,
      },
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

const leave = (ch, who) =>
  patch(`/v1/chat/channels/${ch}/members`, 'teacher', { remove: [school.people[who]] });

// ----------------------------------------------------------------- reactions

test('a reaction: one per person, replaced not added, taken back, and counted in the feed', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Well done, everyone');

  const one = await put(`/v1/chat/messages/${sent.id}/reaction`, 'pupil', { emoji: 'heart' });
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.deepEqual(one.body, {
    messageId: sent.id,
    reactions: [{ emoji: 'heart', count: 1 }],
    myReaction: 'heart',
  });

  await put(`/v1/chat/messages/${sent.id}/reaction`, 'classmate', { emoji: 'heart' });
  const changed = await put(`/v1/chat/messages/${sent.id}/reaction`, 'pupil', { emoji: 'thumbs_up' });
  assert.deepEqual(changed.body.reactions, [
    { emoji: 'heart', count: 1 },
    { emoji: 'thumbs_up', count: 1 },
  ]);

  const [inFeed] = await feed(ch, 'classmate');
  assert.deepEqual(inFeed.reactions, changed.body.reactions);
  assert.equal(inFeed.myReaction, 'heart');

  const who = await get(`/v1/chat/messages/${sent.id}/reactions`, 'teacher');
  assert.equal(who.status, 200);
  assert.deepEqual(
    who.body.items.map((r) => [r.userId, r.emoji]).sort(),
    [
      [school.people.classmate, 'heart'],
      [school.people.pupil, 'thumbs_up'],
    ].sort(),
  );

  const removed = await del(`/v1/chat/messages/${sent.id}/reaction`, 'pupil');
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body.reactions, [{ emoji: 'heart', count: 1 }]);
  assert.equal(removed.body.myReaction, null);

  // Never deleted: taken back is a date on the row.
  const { rows } = await owner.query(
    'SELECT emoji, removed_at FROM chat_message_reaction WHERE message_id = $1 AND user_id = $2',
    [sent.id, school.people.pupil],
  );
  assert.equal(rows.length, 1);
  assert.ok(rows[0].removed_at);

  const audited = await events('chat_message.reacted');
  assert.ok(audited.some((e) => e.entity_id === sent.id && e.actor_user_id === school.people.pupil));
  assert.ok((await events('chat_message.reaction_removed')).some((e) => e.entity_id === sent.id));

  const unknown = await put(`/v1/chat/messages/${sent.id}/reaction`, 'pupil', { emoji: 'skull' });
  assert.equal(unknown.status, 400);
});

test('an observer, an ended seat, another school and a stranger to the thread cannot react', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Notice');

  const observer = await put(`/v1/chat/messages/${sent.id}/reaction`, 'parent', { emoji: 'thanks' });
  assert.equal(observer.status, 403, JSON.stringify(observer.body));

  const stranger = await put(`/v1/chat/messages/${sent.id}/reaction`, 'stranger', { emoji: 'heart' });
  assert.equal(stranger.status, 404);

  const staffroom = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Staffroom ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.teacherB, partyKind: 'staff' }],
  });
  const staff = await say(staffroom.body.id, 'teacher', 'Cover');
  const peek = await put(`/v1/chat/messages/${staff.id}/reaction`, 'pupil', { emoji: 'laugh' });
  assert.equal(peek.status, 404);
  const peekList = await get(`/v1/chat/messages/${staff.id}/reactions`, 'pupil');
  assert.equal(peekList.status, 404);

  await leave(ch, 'classmate');
  const ended = await put(`/v1/chat/messages/${sent.id}/reaction`, 'classmate', { emoji: 'heart' });
  assert.equal(ended.status, 403, JSON.stringify(ended.body));

  // A withdrawn message takes no new reactions.
  await post(`/v1/chat/messages/${sent.id}/withdraw`, 'teacher', { reason: 'Old notice' });
  const late = await put(`/v1/chat/messages/${sent.id}/reaction`, 'pupil', { emoji: 'heart' });
  assert.equal(late.status, 409, JSON.stringify(late.body));

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM chat_message_reaction WHERE message_id = $1', [
    sent.id,
  ]);
  assert.equal(rows[0].n, 0);
});

test('reactions made after a seat ended are not shown to it', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Results are out');
  await put(`/v1/chat/messages/${sent.id}/reaction`, 'pupil', { emoji: 'wow' });
  await leave(ch, 'pupil');
  await put(`/v1/chat/messages/${sent.id}/reaction`, 'classmate', { emoji: 'sad' });

  const [seen] = await feed(ch, 'pupil');
  assert.deepEqual(seen.reactions, [{ emoji: 'wow', count: 1 }]);
  const list = await get(`/v1/chat/messages/${sent.id}/reactions`, 'pupil');
  assert.deepEqual(list.body.items.map((r) => r.emoji), ['wow']);

  const [whole] = await feed(ch, 'teacher');
  assert.equal(whole.reactions.length, 2);
});

// ---------------------------------------------------------------------- edits

test('an author edits within the window; the thread shows the edit and the original is kept', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Practice at 4');

  const edited = await patch(`/v1/chat/messages/${sent.id}`, 'teacher', { body: 'Practice at 4.30' });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.body, 'Practice at 4.30');
  assert.equal(edited.body.edited, true);
  assert.ok(edited.body.editedAt);

  const [inFeed] = await feed(ch, 'pupil');
  assert.equal(inFeed.body, 'Practice at 4.30');
  assert.equal(inFeed.edited, true);

  const { rows } = await owner.query('SELECT body, edited_body FROM chat_message WHERE id = $1', [sent.id]);
  assert.deepEqual(rows[0], { body: 'Practice at 4', edited_body: 'Practice at 4.30' });

  // The history is a safeguarding read, at A.
  const history = await get(`/v1/chat/messages/${sent.id}/edits`, 'principal');
  assert.equal(history.status, 200, JSON.stringify(history.body));
  assert.equal(history.body.original.body, 'Practice at 4');
  assert.deepEqual(history.body.edits.map((e) => e.body), ['Practice at 4.30']);
  // Below A the route itself is refused, whatever the message.
  for (const who of ['pupil', 'teacherB']) {
    assert.equal((await get(`/v1/chat/messages/${sent.id}/edits`, who)).status, 403, who);
  }

  const audited = await events('chat_message.edited');
  const event = audited.find((e) => e.entity_id === sent.id);
  assert.ok(event);
  assert.equal(JSON.stringify(event.after).includes('4.30'), false, 'never the text on the trail');
});

test('nobody else edits, nothing withdrawn or old is edited, and an ended seat edits nothing', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Original');

  const notMine = await patch(`/v1/chat/messages/${sent.id}`, 'teacherB', { body: 'Rewritten' });
  assert.equal(notMine.status, 403, JSON.stringify(notMine.body));
  assert.ok((await events('chat_message.edit_refused')).some((e) => e.entity_id === sent.id));

  const stranger = await patch(`/v1/chat/messages/${sent.id}`, 'stranger', { body: 'Rewritten' });
  assert.equal(stranger.status, 404);

  const same = await patch(`/v1/chat/messages/${sent.id}`, 'teacher', { body: 'Original' });
  assert.equal(same.status, 409);

  // Past the window: sent sixteen minutes ago, as far as the server's clock is concerned.
  const old = await say(ch, 'pupil', 'Old one');
  await owner.query('ALTER TABLE chat_message DISABLE TRIGGER chat_message_is_final');
  try {
    await owner.query(
      "UPDATE chat_message SET received_at = received_at - interval '16 minutes', client_ts = client_ts - interval '16 minutes' WHERE id = $1",
      [old.id],
    );
  } finally {
    await owner.query('ALTER TABLE chat_message ENABLE TRIGGER chat_message_is_final');
  }
  const late = await patch(`/v1/chat/messages/${old.id}`, 'pupil', { body: 'Too late' });
  assert.equal(late.status, 409, JSON.stringify(late.body));

  const mine = await say(ch, 'classmate', 'About to leave');
  await leave(ch, 'classmate');
  const ended = await patch(`/v1/chat/messages/${mine.id}`, 'classmate', { body: 'Changed my mind' });
  assert.equal(ended.status, 403, JSON.stringify(ended.body));

  await post(`/v1/chat/messages/${sent.id}/withdraw`, 'teacher', { reason: 'Mistake' });
  const withdrawn = await patch(`/v1/chat/messages/${sent.id}`, 'teacher', { body: 'Second try' });
  assert.equal(withdrawn.status, 409);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM chat_message_edit WHERE message_id = ANY($1)', [
    [sent.id, old.id, mine.id],
  ]);
  assert.equal(rows[0].n, 0);
});

test('a seat that ended reads the message as it stood when it ended', async () => {
  const ch = await group();
  const sent = await say(ch, 'teacher', 'Trip on Friday');
  await leave(ch, 'pupil');
  await patch(`/v1/chat/messages/${sent.id}`, 'teacher', { body: 'Trip on Saturday' });

  const [seen] = await feed(ch, 'pupil');
  assert.equal(seen.body, 'Trip on Friday');
  assert.equal(seen.edited, false);

  const [current] = await feed(ch, 'classmate');
  assert.equal(current.body, 'Trip on Saturday');
});

// ----------------------------------------------------------------------- pins

test('the moderator pins and unpins; nobody else does; the pin list is what the seat reads', async () => {
  const ch = await group();
  const notice = await say(ch, 'teacher', 'Exam timetable attached');

  const byPupil = await put(`/v1/chat/messages/${notice.id}/pin`, 'pupil');
  assert.equal(byPupil.status, 403);
  const byOtherTeacher = await put(`/v1/chat/messages/${notice.id}/pin`, 'teacherB');
  assert.equal(byOtherTeacher.status, 403, JSON.stringify(byOtherTeacher.body));

  const pinned = await put(`/v1/chat/messages/${notice.id}/pin`, 'teacher');
  assert.equal(pinned.status, 200, JSON.stringify(pinned.body));
  assert.ok(pinned.body.pinnedAt);

  const pins = await get(`/v1/chat/channels/${ch}/pins`, 'pupil');
  assert.equal(pins.status, 200);
  assert.deepEqual(pins.body.messages.map((m) => m.id), [notice.id]);
  const [inFeed] = await feed(ch, 'parent');
  assert.equal(inFeed.pinnedAt, pinned.body.pinnedAt);

  assert.ok((await events('chat_message.pinned')).some((e) => e.entity_id === notice.id));

  // A pin after somebody left is not on their list.
  await leave(ch, 'classmate');
  const later = await say(ch, 'teacher', 'Bring calculators');
  await put(`/v1/chat/messages/${later.id}/pin`, 'teacher');
  const theirs = await get(`/v1/chat/channels/${ch}/pins`, 'classmate');
  assert.deepEqual(theirs.body.messages.map((m) => m.id), [notice.id]);

  const unpinned = await del(`/v1/chat/messages/${notice.id}/pin`, 'teacher');
  assert.equal(unpinned.status, 200);
  assert.equal(unpinned.body.pinnedAt, null);

  // Withdrawing a pinned message unpins it.
  await post(`/v1/chat/messages/${later.id}/withdraw`, 'teacher', { reason: 'Not needed' });
  const none = await get(`/v1/chat/channels/${ch}/pins`, 'teacher');
  assert.deepEqual(none.body.messages, []);

  const stranger = await get(`/v1/chat/channels/${ch}/pins`, 'stranger');
  assert.equal(stranger.status, 404);
});

// ------------------------------------------------------------ my own list

test('mute, pin and archive are mine alone, and shape only my list', async () => {
  const a = await group();
  const b = await group();
  await say(a, 'teacher', 'a');
  await say(b, 'teacher', 'b');

  const muted = await patch(`/v1/chat/channels/${a}/preferences`, 'pupil', { mute: '8h', pinned: true });
  assert.equal(muted.status, 200, JSON.stringify(muted.body));
  assert.equal(muted.body.muted, true);
  assert.equal(muted.body.pinned, true);
  assert.equal(muted.body.archived, false);

  const archived = await patch(`/v1/chat/channels/${b}/preferences`, 'pupil', { archived: true });
  assert.equal(archived.body.archived, true);

  const list = await get('/v1/chat/channels', 'pupil');
  const ids = list.body.items.map((c) => c.id);
  assert.equal(ids[0], a, 'pinned first');
  assert.equal(ids.includes(b), false, 'archived out of the main list');
  assert.equal(list.body.items[0].muted, true);

  const archive = await get('/v1/chat/channels?archived=true', 'pupil');
  assert.deepEqual(archive.body.items.map((c) => c.id), [b]);

  // Nobody else's list changed.
  const theirs = await get('/v1/chat/channels', 'classmate');
  const theirA = theirs.body.items.find((c) => c.id === a);
  assert.equal(theirA.muted, false);
  assert.equal(theirA.pinned, false);
  assert.ok(theirs.body.items.some((c) => c.id === b));

  const forever = await patch(`/v1/chat/channels/${a}/preferences`, 'pupil', { mute: 'always' });
  assert.equal(forever.body.mutedUntil, 'infinity');
  const off = await patch(`/v1/chat/channels/${a}/preferences`, 'pupil', { mute: 'off' });
  assert.equal(off.body.muted, false);

  assert.ok((await events('chat_channel.preferences_changed')).some((e) => e.entity_id === a));

  const stranger = await patch(`/v1/chat/channels/${a}/preferences`, 'stranger', { mute: '8h' });
  assert.equal(stranger.status, 404);
  await leave(a, 'classmate');
  const ended = await patch(`/v1/chat/channels/${a}/preferences`, 'classmate', { pinned: true });
  assert.equal(ended.status, 404);
  const empty = await patch(`/v1/chat/channels/${a}/preferences`, 'pupil', {});
  assert.equal(empty.status, 400);
});

// --------------------------------------------------------------------- search

test('search finds only what the seat reads: not after it ended, not withdrawn, not held, not elsewhere', async () => {
  const ch = await group();
  const word = `zebra${randomUUID().slice(0, 4)}`;
  const before = await say(ch, 'teacher', `The ${word} trip is on`);
  const edited = await say(ch, 'teacher', 'Something plain');
  await patch(`/v1/chat/messages/${edited.id}`, 'teacher', { body: `Bring a ${word} drawing` });
  const withdrawn = await say(ch, 'classmate', `${word} secret`);
  await post(`/v1/chat/messages/${withdrawn.id}/withdraw`, 'classmate', { reason: 'Oops' });

  const staffroom = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Staffroom ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.teacherB, partyKind: 'staff' }],
  });
  await say(staffroom.body.id, 'teacher', `${word} in the staffroom`);

  await leave(ch, 'pupil');
  await say(ch, 'teacher', `${word} after you left`);

  const found = await get(`/v1/chat/search?q=${word}`, 'pupil');
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.deepEqual(
    found.body.items.map((h) => h.message.id).sort(),
    [before.id, edited.id].sort(),
  );
  assert.ok(found.body.items.every((h) => h.channelName));

  // The teacher reads more - and the staffroom - but never a withdrawn body.
  const theirs = await get(`/v1/chat/search?q=${word}`, 'teacher');
  const texts = theirs.body.items.map((h) => h.message.body);
  assert.equal(theirs.body.items.length, 4);
  assert.equal(texts.some((t) => t?.includes('secret')), false);

  // One conversation only.
  const scoped = await get(`/v1/chat/search?q=${word}&channelId=${staffroom.body.id}`, 'teacher');
  assert.equal(scoped.body.items.length, 1);

  // Wildcards are text, not patterns.
  const wild = await get('/v1/chat/search?q=%25%25', 'teacher');
  assert.equal(wild.status, 200);
  assert.deepEqual(wild.body.items, []);

  const stranger = await get(`/v1/chat/search?q=${word}`, 'stranger');
  assert.deepEqual(stranger.body.items, []);

  // Quiet hours: a held message is found by its author only.
  process.env.CHAT_QUIET_HOURS_END = '0';
  try {
    await say(ch, 'teacher', `${word} held overnight`);
  } finally {
    process.env.CHAT_QUIET_HOURS_END = '24';
  }
  const classmateView = await get(`/v1/chat/search?q=${word}%20held`, 'classmate');
  assert.deepEqual(classmateView.body.items, []);
  const authorView = await get(`/v1/chat/search?q=${word}%20held`, 'teacher');
  assert.equal(authorView.body.items.length, 1);

  const short = await get('/v1/chat/search?q=a', 'teacher');
  assert.equal(short.status, 400);
});
