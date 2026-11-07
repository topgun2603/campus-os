import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * /v1/chat, over HTTP, against the real application and a real database.
 *
 * The endpoints are a thin layer over 0035 on purpose, so most of what these
 * assert is that the thin layer does not get between a caller and a rule: that
 * a second child in a one-to-one channel is refused with something a client can
 * act on, that the group whose last teacher leaves cannot become a room of
 * children, that a message taken back is still there for whoever may read it,
 * and that another school's conversation does not exist.
 *
 * Every failure path here is one somebody would reach by accident or on
 * purpose, and the happy paths are the smaller half of the file.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chat_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
let other;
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
  // The window wide open, so nothing is held except in the tests that close it.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  school = await buildSchool(auth, 'chat-school', 'Chat School');
  other = await buildSchool(auth, 'other-school', 'Other School');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'teacherB', 'parent', 'pupil', 'stranger', 'office']) {
    token[who] = await signIn('chat-school', `${who.toLowerCase()}@chat-school.example`);
  }
  token.otherTeacher = await signIn('other-school', 'teacher@other-school.example');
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

async function signIn(slug, email) {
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
const patch = (path, who, body) => call('PATCH', path, who, body);

/** A send as a handset makes one: its own key, its own clock. */
const message = (text, key, over = {}) => ({
  body: text,
  clientTs: new Date().toISOString(),
  idempotencyKey: key,
  ...over,
});

const events = async (action, tenantId = school.tenantId) => {
  const { rows } = await owner.query(
    `SELECT action, entity_id, summary, reason, after, actor_user_id
       FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenantId, action],
  );
  return rows;
};

const seats = async (channelId) => {
  const { rows } = await owner.query(
    `SELECT user_id, party_kind, member_role, left_at FROM chat_channel_member
      WHERE tenant_id = $1 AND channel_id = $2 ORDER BY joined_at`,
    [school.tenantId, channelId],
  );
  return rows;
};

const messageRows = async (channelId) => {
  const { rows } = await owner.query(
    `SELECT id, body, deleted_at, deleted_reason, deliver_after, idempotency_key
       FROM chat_message WHERE tenant_id = $1 AND channel_id = $2
      ORDER BY received_at`,
    [school.tenantId, channelId],
  );
  return rows;
};

/**
 * A school with the people chat is actually about in it.
 *
 * Note what the roles are: the preset matrix has no pupil row at all, and its
 * parent row is marked INFERRED in the file itself. A school authors its own,
 * which is what these are - a `student` role holding the chat module at R, with
 * a withdrawn body masked, exactly as the presets do for a class teacher.
 */
async function buildSchool(auth, slug, name) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    slug,
    name,
  ]);
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [tenantId, branchId],
  );
  const s = await owner.query(
    'INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, c.rows[0].id, 'B'],
  );
  const sectionId = s.rows[0].id;

  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacher: await user('teacher'),
    teacherB: await user('teacherB'),
    parent: await user('parent'),
    pupil: await user('pupil'),
    // A second child, for the rule the product states out loud.
    classmate: await user('classmate'),
    // Somebody with an account and no seat anywhere.
    stranger: await user('stranger'),
    // A role that holds a module, and not this one.
    office: await user('office'),
  };

  const student = async (name, admissionNo) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, name, sectionId],
    );
    return rows[0].id;
  };

  const students = {
    aarav: await student('Aarav Khanna', 'ADM-9001'),
    diya: await student('Diya Sharma', 'ADM-9002'),
  };

  // The parent is Aarav's guardian and nobody else's, which is what makes the
  // guardian-seat check a real check.
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.aarav, people.parent],
  );

  // 0044: seats prove what they claim. The principal and both teachers are on
  // the staff register; the teacher is 9-B's class teacher and teacherB teaches
  // neither child; each pupil login is that child's own. The stranger is on no
  // register and linked to nobody.
  for (const key of ['principal', 'teacher', 'teacherB']) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, branchId, key, people[key]],
    );
  }
  await owner.query('UPDATE section SET class_teacher_id = $2 WHERE id = $1', [
    sectionId,
    people.teacher,
  ]);
  await owner.query('UPDATE student SET user_id = $2 WHERE id = $1', [students.aarav, people.pupil]);
  await owner.query('UPDATE student SET user_id = $2 WHERE id = $1', [
    students.diya,
    people.classmate,
  ]);

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level, mask] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, rows[0].id, module, level, mask ?? null],
      );
    }
    return rows[0].id;
  };

  const MASK = { deny: ['withdrawn_body'] };
  const roles = {
    // The safeguarding lead: A on the module, and no mask, so a withdrawn body
    // is readable. The matrix's own cells.
    principal: await role('principal', [['smart_lms', 'A']]),
    class_teacher: await role('class_teacher', [['smart_lms', 'W', MASK]]),
    parent: await role('parent', [['smart_lms', 'R', MASK]]),
    student: await role('student', [['smart_lms', 'R', MASK]]),
    office: await role('office', [['student_records', 'R']]),
  };

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacher, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, branchId, { own_children: true });
  await grant(people.pupil, roles.student, branchId, null);
  await grant(people.classmate, roles.student, branchId, null);
  await grant(people.stranger, roles.student, branchId, null);
  await grant(people.office, roles.office, branchId, null);

  return { tenantId, branchId, sectionId, people, students, roles };
}

/** The one-to-one thread the product describes: a teacher, a child, a parent reading. */
const directChannel = async (over = {}) => {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'direct',
    branchId: school.branchId,
    name: 'Ms. Bhatia ↔ Aarav',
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
    ...over,
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body;
};

// ------------------------------------------------------- creating a channel

test('a teacher opens a one-to-one thread with a child, and the parent reads it', async () => {
  const channel = await directChannel();

  assert.equal(channel.kind, 'direct');
  // Naming a moderator is what opens a channel. Without one it waits.
  assert.equal(channel.status, 'open');
  assert.equal(channel.moderatorUserId, school.people.teacher);

  const roster = await seats(channel.id);
  assert.equal(roster.length, 3, JSON.stringify(roster));
  const byUser = Object.fromEntries(roster.map((r) => [r.user_id, r]));
  assert.equal(byUser[school.people.teacher].member_role, 'moderator');
  assert.equal(byUser[school.people.teacher].party_kind, 'staff');
  // "1:1 chats with teachers are logged and your parent can read them" - as a
  // read-only seat, which is the half that keeps the thread evidence.
  assert.equal(byUser[school.people.parent].member_role, 'observer');

  const [created] = (await events('chat_channel.created')).slice(-1);
  assert.equal(created.entity_id, channel.id);
});

test('a guardian seat has to belong to one of that child’s guardians', async () => {
  // The one part of party_kind the database can be shown. A parent observing
  // somebody else's child is the thing this refuses.
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'direct',
    branchId: school.branchId,
    name: 'Not their child',
    moderatorUserId: school.people.teacher,
    members: [
      {
        userId: school.people.parent,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.students.diya,
      },
    ],
  });

  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /guardian/i);
  // Nothing written: the channel went with the seat.
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM chat_channel WHERE tenant_id = $1 AND name = $2',
    [school.tenantId, 'Not their child'],
  );
  assert.equal(rows[0].n, 0);
});

test('a second child cannot be put in a one-to-one channel', async () => {
  // The guardrail the product states out loud. Not refused by a handler that
  // remembered to look - unwritable.
  const channel = await directChannel();
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    add: [
      {
        userId: school.people.classmate,
        partyKind: 'student',
        onBehalfOfStudentId: school.students.diya,
      },
    ],
  });

  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /student-to-student|one pupil/i);
  assert.equal((await seats(channel.id)).length, 3);
});

/**
 * A group with a teacher in it and nobody accountable for it yet.
 *
 * The shape that makes the "last adult" case reachable: no moderator column
 * set, so the teacher's seat is an ordinary staff seat and ending it is an
 * ordinary roster change - which is the resignation the schema's deferred
 * trigger was written for.
 */
const unclaimedGroup = async () => {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: 'Study group · 9-B',
    members: [
      { userId: school.people.teacher, partyKind: 'staff' },
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'pending_moderator');
  return body;
};

test('the last teacher cannot walk out of a channel that still has a child in it', async () => {
  const channel = await unclaimedGroup();

  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    remove: [school.people.teacher],
  });

  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /nobody from the school|replacement/i);

  // The seat survives, because the transaction that ended it rolled back - and
  // that is the deferred trigger's doing rather than a check in a handler.
  const roster = await seats(channel.id);
  const staff = roster.filter((r) => r.party_kind === 'staff' && r.left_at === null);
  assert.equal(staff.length, 1, JSON.stringify(roster));

  // And the attempt is on the record even though nothing was written.
  const refusals = await events('chat_channel.roster_refused');
  assert.ok(
    refusals.some((r) => r.entity_id === channel.id),
    'the refusal was not recorded',
  );
});

test('the same request may end a teacher’s seat and name the replacement', async () => {
  const channel = await unclaimedGroup();

  // One transaction. Two requests would be refused at the first one, which is
  // why this endpoint takes both halves rather than being two endpoints.
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    add: [{ userId: school.people.teacherB, partyKind: 'staff' }],
    remove: [school.people.teacher],
  });

  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.added, 1);
  assert.equal(body.removed, 1);

  const roster = await seats(channel.id);
  const gone = roster.find((r) => r.user_id === school.people.teacher);
  // Ended, not deleted: who could read a message when it was sent is part of
  // the record.
  assert.ok(gone.left_at, 'the seat should have ended');
  assert.ok(roster.some((r) => r.user_id === school.people.teacherB && r.left_at === null));
});

test('the member of staff accountable for a channel cannot be unseated silently', async () => {
  const channel = await directChannel();
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    remove: [school.people.teacher],
  });

  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /accountable|moderator/i);
});

// ------------------------------------------------- requesting a moderator

test('a pupil asks for a group, and it waits for a teacher', async () => {
  const { status, body } = await post('/v1/chat/channels/requests', 'pupil', {
    branchId: school.branchId,
    name: 'Board practice · Class 10',
    topic: 'Weekend revision',
  });

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'pending_moderator');
  assert.equal(body.moderatorUserId, null);
  // Empty on purpose: a group of children with no member of staff in it is
  // refused at commit, and an empty channel is not.
  assert.deepEqual(body.members, []);

  const queue = await get('/v1/chat/channels/awaiting-moderator', 'teacher');
  assert.equal(queue.status, 200);
  assert.ok(queue.body.items.some((c) => c.id === body.id));
});

test('a channel waiting for a teacher carries no messages at all', async () => {
  const requested = await post('/v1/chat/channels/requests', 'pupil', {
    branchId: school.branchId,
    name: 'Unclaimed group',
  });

  // Even the teacher who could claim it cannot post into it, which is the
  // whole point of the state.
  const { status, body } = await post(
    `/v1/chat/channels/${requested.body.id}/messages`,
    'teacher',
    message('Hello?', `unclaimed-${randomUUID()}`),
  );

  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /waiting for a teacher|needs a teacher/i);
  assert.equal((await messageRows(requested.body.id)).length, 0);
});

test('a teacher takes the group on, and then it works', async () => {
  const requested = await post('/v1/chat/channels/requests', 'pupil', {
    branchId: school.branchId,
    name: 'Claimed group',
  });
  const id = requested.body.id;

  const taken = await post(`/v1/chat/channels/${id}/moderator`, 'teacher', {
    userId: school.people.teacher,
  });
  assert.equal(taken.status, 201, JSON.stringify(taken.body));
  assert.equal(taken.body.status, 'open');
  // Accepting a channel and being in it are one act.
  assert.ok(
    taken.body.members.some(
      (m) => m.userId === school.people.teacher && m.memberRole === 'moderator',
    ),
  );

  const sent = await post(
    `/v1/chat/channels/${id}/messages`,
    'teacher',
    message('Saturdays at 10, room 204.', `claimed-${randomUUID()}`),
  );
  assert.equal(sent.status, 201, JSON.stringify(sent.body));

  // And now the pupils who asked for it can be put in it, because there is an
  // adult in the room.
  const roster = await patch(`/v1/chat/channels/${id}/members`, 'teacher', {
    add: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
      {
        userId: school.people.classmate,
        partyKind: 'student',
        onBehalfOfStudentId: school.students.diya,
      },
    ],
  });
  assert.equal(roster.status, 200, JSON.stringify(roster.body));
  assert.equal(roster.body.added, 2);
});

test('a pupil cannot see the queue of groups waiting for a teacher', async () => {
  // R holds chat; W moderates it. The same split is what keeps a parent out of
  // a roster.
  const { status } = await get('/v1/chat/channels/awaiting-moderator', 'pupil');
  assert.equal(status, 403);
});

test('a role that holds another module and not this one reaches nothing', async () => {
  // The matrix's N, which is the absence of a row rather than a level.
  const list = await get('/v1/chat/channels', 'office');
  assert.equal(list.status, 403);
});

// ------------------------------------------------------------- the messages

test('a message lands, and the audit trail describes it without quoting it', async () => {
  const channel = await directChannel();
  const key = `send-${randomUUID()}`;

  const { status, body } = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Aarav’s homework came in after midnight twice this week.', key),
  );

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.replayed, false);
  assert.equal(body.held, false);
  assert.equal(body.message.body, 'Aarav’s homework came in after midnight twice this week.');
  // The name on the record is the one in the register, not an id.
  assert.equal(body.message.authorLabel, 'teacher');

  const [sent] = (await events('chat_message.sent')).slice(-1);
  assert.equal(sent.entity_id, body.message.id);
  // The audit trail is read through its own module, by people the chat field
  // mask does not apply to. A message copied into a summary has left the
  // column whose permissions were written for it.
  assert.doesNotMatch(JSON.stringify(sent), /after midnight/);
});

test('the same send three times is one message, and the device is told', async () => {
  const channel = await directChannel();
  const key = `replay-${randomUUID()}`;
  const body = message('On my way.', key);

  const first = await post(`/v1/chat/channels/${channel.id}/messages`, 'teacher', body);
  const second = await post(`/v1/chat/channels/${channel.id}/messages`, 'teacher', body);
  const third = await post(`/v1/chat/channels/${channel.id}/messages`, 'teacher', body);

  assert.equal(first.body.replayed, false);
  assert.equal(second.body.replayed, true);
  assert.equal(third.body.replayed, true);
  // The same row every time, so a client reconciling its queue sees one id.
  assert.equal(second.body.message.id, first.body.message.id);

  const stored = (await messageRows(channel.id)).filter((m) => m.idempotency_key === key);
  assert.equal(stored.length, 1, 'a replay wrote a second row');
});

test('a key already used for another conversation is refused rather than replayed', async () => {
  // The key is scoped to the author and deliberately not to the channel: a
  // client that retried against the wrong channel must not succeed twice.
  const a = await directChannel();
  const b = await directChannel({ name: 'Another thread' });
  const key = `wrong-channel-${randomUUID()}`;

  await post(`/v1/chat/channels/${a.id}/messages`, 'teacher', message('One.', key));
  const { status, body } = await post(
    `/v1/chat/channels/${b.id}/messages`,
    'teacher',
    message('One.', key),
  );

  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /another conversation|natural key/i);
});

test('somebody who was never in the channel cannot post into it', async () => {
  const channel = await directChannel();
  const { status, body } = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'stranger',
    message('Hello', `stranger-${randomUUID()}`),
  );

  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /not in this conversation/i);
  assert.equal((await messageRows(channel.id)).length, 0);
});

test('the parent reading their child’s thread may not write in it', async () => {
  // If an observer could post, every 1:1 would silently be a three-way
  // conversation and the thread would stop being evidence of what the teacher
  // and the child said to each other.
  const channel = await directChannel();
  const { status, body } = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'parent',
    message('Speaking for Aarav here', `observer-${randomUUID()}`),
  );

  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /read this thread|may not write/i);
  assert.equal((await messageRows(channel.id)).length, 0);
});

test('the thread reads back newest first, and pages without skipping', async () => {
  const channel = await directChannel();
  for (const n of [1, 2, 3, 4]) {
    const sent = await post(
      `/v1/chat/channels/${channel.id}/messages`,
      'teacher',
      message(`line ${n}`, `page-${channel.id}-${n}`),
    );
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
  }

  const first = await get(`/v1/chat/channels/${channel.id}/messages?limit=2`, 'pupil');
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(
    first.body.messages.map((m) => m.body),
    ['line 4', 'line 3'],
  );

  const next = await get(
    `/v1/chat/channels/${channel.id}/messages?limit=2&before=${first.body.nextBefore}`,
    'pupil',
  );
  assert.deepEqual(
    next.body.messages.map((m) => m.body),
    ['line 2', 'line 1'],
  );
  // No cursor at the beginning of the thread, and the answer knows it without
  // a client having to ask for an empty page to find out.
  assert.equal(next.body.nextBefore, null);
});

// ---------------------------------------------------------- quiet hours

test('outside the school’s hours a message is accepted, held, and said to be held', async () => {
  const channel = await directChannel();
  // The window closed. The decision is a column, so it survives whatever
  // happens to the process that made it.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0';

  try {
    const { status, body } = await post(
      `/v1/chat/channels/${channel.id}/messages`,
      'teacher',
      message('Sorry to message so late.', `held-${randomUUID()}`),
    );

    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.held, true, 'the message should have been held');
    assert.ok(body.message.deliverAfter, 'a held message says when it will go');

    const [stored] = await messageRows(channel.id);
    assert.ok(stored.deliver_after, 'the hold is in the row, not in the gateway');

    // The child does not see it yet. Their evening is the point of the rule.
    const theirs = await get(`/v1/chat/channels/${channel.id}/messages`, 'pupil');
    assert.equal(theirs.body.messages.length, 0);

    // The sender does, so they are not left wondering whether it sent.
    const mine = await get(`/v1/chat/channels/${channel.id}/messages`, 'teacher');
    assert.equal(mine.body.messages.length, 1);
    assert.equal(mine.body.messages[0].held, true);
  } finally {
    process.env.CHAT_QUIET_HOURS_START = '0';
    process.env.CHAT_QUIET_HOURS_END = '24';
  }
});

test('a staffroom conversation is not held, whatever the hour', async () => {
  // Quiet hours protect a family's evening, not a staffroom. Two teachers
  // sorting out tomorrow's cover at 21:00 are not what the rule is about.
  const { body: channel } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: 'Staff · Grade 9',
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.teacherB, partyKind: 'staff' }],
  });

  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0';
  try {
    const { status, body } = await post(
      `/v1/chat/channels/${channel.id}/messages`,
      'teacher',
      message('Can you cover period 3?', `staff-${randomUUID()}`),
    );
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.held, false);
  } finally {
    process.env.CHAT_QUIET_HOURS_START = '0';
    process.env.CHAT_QUIET_HOURS_END = '24';
  }
});

// -------------------------------------------------------- full retention

test('a withdrawn message is still in the thread, and its text is a permission', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'pupil',
    message('My mum’s number is 98765 43210', `withdraw-${randomUUID()}`),
  );
  const id = sent.body.message.id;

  const taken = await post(`/v1/chat/messages/${id}/withdraw`, 'teacher', {
    reason: 'A phone number in a group thread',
  });
  assert.equal(taken.status, 201, JSON.stringify(taken.body));
  assert.equal(taken.body.withdrawn, true);

  // The body is still in the table. Nothing in this product overwrites it.
  const [stored] = (await messageRows(channel.id)).filter((m) => m.id === id);
  assert.equal(stored.body, 'My mum’s number is 98765 43210');
  assert.equal(stored.deleted_reason, 'A phone number in a group thread');

  // The class teacher's mask hides the text and nothing else: they still see
  // that it happened, when, why and to whom.
  const masked = await get(`/v1/chat/channels/${channel.id}/messages`, 'teacher');
  const tombstone = masked.body.messages.find((m) => m.id === id);
  assert.equal(tombstone.withdrawn, true);
  assert.equal(tombstone.withdrawnReason, 'A phone number in a group thread');
  assert.ok(!('body' in tombstone), 'a masked reader was given the withdrawn text');
  assert.deepEqual(masked.body.withheldFields, ['withdrawnBody']);

  // The principal holds the grant, and a safeguarding review can read it.
  const review = await get(`/v1/chat/channels/${channel.id}/messages`, 'principal');
  const readable = review.body.messages.find((m) => m.id === id);
  assert.equal(readable.body, 'My mum’s number is 98765 43210');
  assert.deepEqual(review.body.withheldFields, []);

  // The reason somebody typed is on the audit event, in the field kept for a
  // judgement.
  const [event] = (await events('chat_message.withdrawn')).slice(-1);
  assert.equal(event.entity_id, id);
  assert.equal(event.reason, 'A phone number in a group thread');
});

test('a withdrawal cannot be repeated, and there is no reinstating', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Wrong thread, sorry.', `twice-${randomUUID()}`),
  );

  const first = await post(`/v1/chat/messages/${sent.body.message.id}/withdraw`, 'teacher', {
    reason: 'Sent to the wrong parent',
  });
  assert.equal(first.status, 201);

  const again = await post(`/v1/chat/messages/${sent.body.message.id}/withdraw`, 'teacher', {
    reason: 'Changed my mind',
  });
  assert.equal(again.status, 409, JSON.stringify(again.body));
  assert.match(again.body.message, /already been withdrawn/i);
});

test('a withdrawal has to say why', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Anything.', `reasonless-${randomUUID()}`),
  );

  const { status } = await post(`/v1/chat/messages/${sent.body.message.id}/withdraw`, 'teacher', {
    reason: '   ',
  });
  // A tombstone with no reason is the row a safeguarding review cannot use.
  assert.equal(status, 400);
});

test('a member cannot take down somebody else’s message, and the attempt is recorded', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Please bring the geometry box.', `notmine-${randomUUID()}`),
  );
  const id = sent.body.message.id;

  const { status, body } = await post(`/v1/chat/messages/${id}/withdraw`, 'pupil', {
    reason: 'I would rather my parent did not read this',
  });

  assert.equal(status, 403, JSON.stringify(body));
  const [stored] = (await messageRows(channel.id)).filter((m) => m.id === id);
  assert.equal(stored.deleted_at, null);

  const refused = await events('chat_message.withdrawal_refused');
  assert.ok(refused.some((r) => r.entity_id === id), 'the attempt was not recorded');
});

test('a pupil may take back their own message', async () => {
  // Withdrawing your own is not moderation, which is why it is not gated on W.
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'pupil',
    message('Sent that to the wrong teacher.', `own-${randomUUID()}`),
  );

  const { status, body } = await post(`/v1/chat/messages/${sent.body.message.id}/withdraw`, 'pupil', {
    reason: 'Wrong thread',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.withdrawn, true);
});

test('the moderation review list shows what was taken back', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'pupil',
    message('Something regrettable.', `review-${randomUUID()}`),
  );
  await post(`/v1/chat/messages/${sent.body.message.id}/withdraw`, 'teacher', {
    reason: 'Language',
  });

  const { status, body } = await get(`/v1/chat/channels/${channel.id}/withdrawn`, 'teacher');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].withdrawnReason, 'Language');
  assert.deepEqual(body.withheldFields, ['withdrawnBody']);
});

// ----------------------------------------------------------- the watermark

test('unread counts off the watermark, and marking read is recorded', async () => {
  const channel = await directChannel();
  const first = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('One.', `unread-a-${randomUUID()}`),
  );
  await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Two.', `unread-b-${randomUUID()}`),
  );

  const before = await get('/v1/chat/channels', 'pupil');
  const mine = before.body.items.find((c) => c.id === channel.id);
  assert.equal(mine.unreadCount, 2);

  const read = await post(`/v1/chat/channels/${channel.id}/read`, 'pupil', {
    messageId: first.body.message.id,
  });
  assert.equal(read.status, 201, JSON.stringify(read.body));
  assert.equal(read.body.unreadCount, 1);

  const events_ = await events('chat_channel.read');
  assert.ok(events_.some((e) => e.entity_id === channel.id));
});

test('a watermark cannot be set to a message from another conversation', async () => {
  const a = await directChannel();
  const b = await directChannel({ name: 'Elsewhere' });
  const sent = await post(
    `/v1/chat/channels/${b.id}/messages`,
    'teacher',
    message('Over here.', `watermark-${randomUUID()}`),
  );

  const { status } = await post(`/v1/chat/channels/${a.id}/read`, 'pupil', {
    messageId: sent.body.message.id,
  });
  assert.equal(status, 404);
});

// --------------------------------------------------------- another campus

test('a class group filed under another campus than its section is refused, and nothing lands', async () => {
  // 0037: chat_channel_section_on_its_campus. The principal reaches every
  // campus, so this is the database's refusal and not a reach check.
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, 'Annexe') RETURNING id",
    [school.tenantId, `ANX-${randomUUID().slice(0, 6).toUpperCase()}`],
  );
  const { status, body } = await post('/v1/chat/channels', 'principal', {
    kind: 'section',
    branchId: b.rows[0].id,
    sectionId: school.sectionId,
    name: '9-B (annexe)',
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, /another campus/);

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM chat_channel WHERE tenant_id = $1 AND branch_id = $2',
    [school.tenantId, b.rows[0].id],
  );
  assert.equal(rows[0].n, 0);
});

// --------------------------------------------------------- another school

test('another school’s conversation does not exist', async () => {
  // The cross-tenant proof the definition of done asks for, over HTTP rather
  // than in SQL: a valid token for one school, a real channel id in another.
  const channel = await directChannel();

  const read = await get(`/v1/chat/channels/${channel.id}/messages`, 'otherTeacher');
  assert.equal(read.status, 404, JSON.stringify(read.body));

  const detail = await get(`/v1/chat/channels/${channel.id}`, 'otherTeacher');
  assert.equal(detail.status, 404);

  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'otherTeacher',
    message('Reading your mail', `cross-${randomUUID()}`),
  );
  assert.equal(sent.status, 404, JSON.stringify(sent.body));

  // Zero rows, not an error and not another school's data.
  assert.equal((await messageRows(channel.id)).length, 0);
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM chat_message WHERE tenant_id = $1',
    [other.tenantId],
  );
  assert.equal(rows[0].n, 0);
});

test('another school’s roster cannot be changed, and their list is their own', async () => {
  const channel = await directChannel();

  const roster = await patch(`/v1/chat/channels/${channel.id}/members`, 'otherTeacher', {
    add: [{ userId: school.people.classmate, partyKind: 'staff' }],
  });
  // 404 or 403 - what matters is that nothing moved.
  assert.ok(roster.status === 404 || roster.status === 403, `status ${roster.status}`);
  assert.equal((await seats(channel.id)).length, 3);

  const theirs = await get('/v1/chat/channels', 'otherTeacher');
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.items, []);
});

// ------------------------------------------------------------- moderation

test('a parent cannot administer the conversation they are reading', async () => {
  const channel = await directChannel();

  const archived = await post(`/v1/chat/channels/${channel.id}/archive`, 'parent');
  assert.equal(archived.status, 403);

  const roster = await patch(`/v1/chat/channels/${channel.id}/members`, 'parent', {
    remove: [school.people.teacher],
  });
  assert.equal(roster.status, 403);
});

test('a teacher who moderates nothing here cannot administer the channel', async () => {
  // W is not a key to every conversation in the school. A class teacher holds
  // it and may still not touch a counselling thread they have nothing to do
  // with; reading one at all takes A.
  const channel = await directChannel();
  const { status } = await post(`/v1/chat/channels/${channel.id}/archive`, 'teacherB');
  assert.equal(status, 403);
});

test('archiving ends the conversation and keeps every word of it', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Last word before the holidays.', `archive-${randomUUID()}`),
  );

  const { status, body } = await post(`/v1/chat/channels/${channel.id}/archive`, 'teacher');
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.status, 'archived');

  // Readable forever, which is what archived means here. There is no delete.
  const feed = await get(`/v1/chat/channels/${channel.id}/messages`, 'pupil');
  assert.equal(feed.status, 200);
  assert.ok(feed.body.messages.some((m) => m.id === sent.body.message.id));

  // And a phone that was offline when the term ended still lands its message,
  // because a message queued on the 30th was really sent on the 30th.
  const late = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Queued on Friday, synced on Monday.', `late-${randomUUID()}`),
  );
  assert.equal(late.status, 201, JSON.stringify(late.body));
});

test('a safeguarding review reads a thread nobody put it in', async () => {
  const channel = await directChannel();
  await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('About this afternoon.', `review-a-${randomUUID()}`),
  );

  // The principal holds A and no seat. That is what answering a complaint is.
  const { status, body } = await get(`/v1/chat/channels/${channel.id}/messages`, 'principal');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.messages.length, 1);

  // A class teacher at W who is not in it gets nothing - and is not told
  // whether it exists.
  const nosy = await get(`/v1/chat/channels/${channel.id}/messages`, 'teacherB');
  assert.equal(nosy.status, 404);
});

// ------------------------------------------------- safe for children (0044)

/** A group with a teacher and Aarav in it - a children's room. */
const childrenGroup = async (name) => {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body;
};

test('an adult the school does not employ cannot be put in a children’s group as staff', async () => {
  const channel = await childrenGroup(`Group ${randomUUID().slice(0, 6)}`);
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    add: [{ userId: school.people.stranger, partyKind: 'staff' }],
  });

  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /staff register/);
  assert.ok(!(await seats(channel.id)).some((s) => s.user_id === school.people.stranger));

  // The attempt is on the record, with who was tried.
  const refusals = await events('chat_channel.roster_refused');
  const mine = refusals.find((r) => r.entity_id === channel.id);
  assert.ok(mine, 'the refusal was not recorded');
  assert.equal(mine.reason, 'chat_seat_staff_is_on_the_register');
  assert.equal(mine.after.attemptedToAdd[0].userId, school.people.stranger);
});

test('an adult cannot join a children’s group by claiming to be a pupil', async () => {
  const channel = await childrenGroup(`Group ${randomUUID().slice(0, 6)}`);
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    add: [
      { userId: school.people.stranger, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });
  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /pupil’s own login/);
});

test('a teacher who does not teach the child cannot open a one-to-one with them', async () => {
  const name = `Private ${randomUUID().slice(0, 6)}`;
  const { status, body } = await post('/v1/chat/channels', 'teacherB', {
    kind: 'direct',
    branchId: school.branchId,
    name,
    moderatorUserId: school.people.teacherB,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.students.aarav },
    ],
  });

  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /own teacher/);
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM chat_channel WHERE tenant_id = $1 AND name = $2',
    [school.tenantId, name],
  );
  assert.equal(rows[0].n, 0, 'the channel was written');

  const refusals = await events('chat_channel.roster_refused');
  assert.ok(
    refusals.some((r) => r.reason === 'chat_direct_is_between_linked_people'),
    'the attempt was not recorded',
  );
});

test('nor can they be added to a child’s existing one-to-one', async () => {
  const channel = await directChannel();
  const { status, body } = await patch(`/v1/chat/channels/${channel.id}/members`, 'teacher', {
    add: [{ userId: school.people.teacherB, partyKind: 'staff' }],
  });
  assert.equal(status, 403, JSON.stringify(body));
  assert.equal((await seats(channel.id)).length, 3);
});

test('somebody the school does not employ cannot be named a moderator', async () => {
  const requested = await post('/v1/chat/channels/requests', 'pupil', {
    branchId: school.branchId,
    name: `Asked for ${randomUUID().slice(0, 6)}`,
  });
  const { status, body } = await post(
    `/v1/chat/channels/${requested.body.id}/moderator`,
    'teacher',
    { userId: school.people.parent },
  );
  assert.equal(status, 403, JSON.stringify(body));
  assert.match(body.message, /staff/);
});

test('a teacher who has left the school can no longer message the child', async () => {
  const channel = await directChannel();
  await owner.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE tenant_id = $1 AND user_id = $2",
    [school.tenantId, school.people.teacher],
  );
  try {
    const { status, body } = await post(
      `/v1/chat/channels/${channel.id}/messages`,
      'teacher',
      message('Still here?', `left-${randomUUID()}`),
    );
    assert.equal(status, 403, JSON.stringify(body));
    assert.match(body.message, /no longer holds/);
    assert.equal((await messageRows(channel.id)).length, 0);
  } finally {
    await owner.query(
      "UPDATE staff SET status = 'active', left_on = NULL WHERE tenant_id = $1 AND user_id = $2",
      [school.tenantId, school.people.teacher],
    );
  }
});

test('a child reports a message, once, and the report is audited without the message', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Message me on my own number instead.', `reported-${randomUUID()}`),
  );
  const id = sent.body.message.id;

  const first = await post(`/v1/chat/messages/${id}/report`, 'pupil', {
    reason: 'Asked me to talk somewhere else',
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.replayed, false);
  assert.equal(first.body.report.reason, 'Asked me to talk somewhere else');

  const again = await post(`/v1/chat/messages/${id}/report`, 'pupil', { reason: 'Again' });
  assert.equal(again.status, 201);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.report.id, first.body.report.id);

  const reported = (await events('chat_message.reported')).filter((e) => e.entity_id === id);
  assert.equal(reported.length, 1, 'one report, one event');
  assert.equal(reported[0].reason, 'Asked me to talk somewhere else');
  assert.doesNotMatch(JSON.stringify(reported[0]), /own number/);

  // The safeguarding lead reads the reports; the moderator - the adult the
  // report is about - does not.
  const review = await get(`/v1/chat/channels/${channel.id}/reports`, 'principal');
  assert.equal(review.status, 200, JSON.stringify(review.body));
  assert.equal(review.body.items.length, 1);
  assert.equal(review.body.items[0].reporterUserId, school.people.pupil);
  const moderator = await get(`/v1/chat/channels/${channel.id}/reports`, 'teacher');
  assert.equal(moderator.status, 403);
});

test('somebody who was never in the conversation cannot report from it', async () => {
  const channel = await directChannel();
  const sent = await post(
    `/v1/chat/channels/${channel.id}/messages`,
    'teacher',
    message('Ordinary.', `notreporter-${randomUUID()}`),
  );
  const stranger = await post(`/v1/chat/messages/${sent.body.message.id}/report`, 'stranger', {
    reason: 'Nosy',
  });
  assert.equal(stranger.status, 404, JSON.stringify(stranger.body));

  // The principal can see the thread, and was still never in it.
  const reviewer = await post(`/v1/chat/messages/${sent.body.message.id}/report`, 'principal', {
    reason: 'Filing as a participant',
  });
  assert.equal(reviewer.status, 403, JSON.stringify(reviewer.body));
});
