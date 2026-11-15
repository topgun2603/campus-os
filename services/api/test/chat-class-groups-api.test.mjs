import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A teacher's classes and their two class groups (S4-API-111, 0306).
 *
 * The owner, 2026-11-15: teachers message the classes they teach individually
 * and by class groups - "9-B Parents" (the section's teachers and its pupils'
 * guardians) and "9-B Pupils" (its teachers and its pupils with a login).
 *
 *   GET  /v1/chat/my-classes                  the sections the caller teaches
 *   POST /v1/chat/sections/:id/groups         open, or return, one group
 *
 * What must hold: a teacher lists only their sections; Parents seats
 * guardians and no pupils, Pupils seats pupils with logins and no guardians;
 * asking twice returns the same channel; nobody but a teacher of the section
 * opens one; the register keeps the seats as pupils join and leave and as
 * teachers are timetabled out; another school sees none of it; the open is
 * audited; a withdrawn message is never previewed.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_groups_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  school = await buildSchool('groups-school');
  rival = await buildSchool('rival-groups-school');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('groups-school', `${who.toLowerCase()}@groups-school.example`);
  }
  token.rivalScience = await signIn('rival-groups-school', 'science@rival-groups-school.example');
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

async function say(channelId, who, text) {
  const { status, body } = await post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.message;
}

const openGroup = (who, audience, sectionId = school.section.B) =>
  post(`/v1/chat/sections/${sectionId}/groups`, who, { audience });

const myClasses = async (who) => {
  const { status, body } = await get('/v1/chat/my-classes', who);
  assert.equal(status, 200, JSON.stringify(body));
  return body.classes;
};

/** The live seats of a channel, as the owner sees them: user id to seat. */
async function seats(channelId) {
  const { rows } = await owner.query(
    `SELECT user_id, party_kind, member_role, on_behalf_of_student_id
       FROM chat_channel_member WHERE channel_id = $1 AND left_at IS NULL`,
    [channelId],
  );
  return new Map(rows.map((r) => [r.user_id, r]));
}

const events = async (action, tenantId = school.tenantId) => {
  const { rows } = await owner.query(
    `SELECT action, entity_id, actor_user_id, summary, reason, after
       FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenantId, action],
  );
  return rows;
};

/**
 *   principal     A on chat across the school, teaches nothing
 *   classTeacher  class teacher of 9-B
 *   science       timetabled in 9-B for Science, class teacher of nothing
 *   teacherC      class teacher of 9-C, nothing in 9-B
 *   pupil1        9-B, own login; guardian parent1
 *   pupil2        9-B, own login; no guardian
 *   pupil3        9-B, no login; guardian parent3
 *   pupilC        9-C, own login; guardian parentC
 *   newPupil, newParent   logins for a child admitted later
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

  const staffKeys = ['principal', 'classTeacher', 'science', 'teacherC'];
  const pupilKeys = ['pupil1', 'pupil2', 'pupilC', 'newPupil'];
  const parentKeys = ['parent1', 'parent3', 'parentC', 'newParent'];
  const people = {};
  for (const key of [...staffKeys, ...pupilKeys, ...parentKeys]) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  const staff = {};
  for (const key of staffKeys) {
    staff[key] = await one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01') RETURNING id`,
      [tenantId, branchId, key, people[key]],
    );
  }

  const section = {};
  for (const [letter, teacher] of [
    ['B', people.classTeacher],
    ['C', people.teacherC],
  ]) {
    section[letter] = await one(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, teacher],
    );
  }

  const students = {};
  for (const [key, letter, login] of [
    ['pupil1', 'B', people.pupil1],
    ['pupil2', 'B', people.pupil2],
    ['pupil3', 'B', null],
    ['pupilC', 'C', people.pupilC],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, `ADM-${key}`, section[letter], login],
    );
  }
  for (const [parent, child] of [
    ['parent1', 'pupil1'],
    ['parent3', 'pupil3'],
    ['parentC', 'pupilC'],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'mother')`,
      [tenantId, students[child], people[parent]],
    );
  }

  const subject = await one(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'SCI', 'Science') RETURNING id`,
    [tenantId, branchId],
  );
  const period = await one(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
    [tenantId, branchId],
  );
  const lesson = await one(
    `INSERT INTO timetable_entry
       (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
     VALUES ($1, $2, $3, $4, 1, $5, $6) RETURNING id`,
    [tenantId, branchId, section.B, period, subject, staff.science],
  );

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  for (const key of ['classTeacher', 'science', 'teacherC']) {
    await grant(people[key], roles.class_teacher, branchId, { own_sections: true });
  }
  for (const key of pupilKeys) await grant(people[key], roles.pupil, branchId, { own_record: true });
  for (const key of parentKeys) await grant(people[key], roles.parent, branchId, { own_children: true });

  return { tenantId, branchId, classId, section, people, staff, students, lesson };
}

// ============================================================== the tests

let parentsId;
let pupilsId;

test('a teacher lists the sections they teach, and only those', async () => {
  const classes = await myClasses('science');
  assert.equal(classes.length, 1, JSON.stringify(classes));
  const [nineB] = classes;
  assert.equal(nineB.sectionId, school.section.B);
  assert.equal(nineB.sectionName, 'Grade 9-B');
  assert.equal(nineB.className, 'Grade 9');
  assert.equal(nineB.branchId, school.branchId);
  assert.deepEqual(nineB.subjects, ['Science']);
  assert.equal(nineB.isClassTeacher, false);
  assert.equal(nineB.pupilCount, 3);
  assert.equal(nineB.guardianCount, 2);
  const closed = { channelId: null, unreadCount: 0, lastMessageAt: null, lastMessagePreview: null };
  assert.deepEqual(nineB.groups, { parents: closed, pupils: closed });

  const mine = await myClasses('classTeacher');
  assert.deepEqual(
    mine.map((c) => [c.sectionId, c.isClassTeacher, c.subjects]),
    [[school.section.B, true, []]],
  );
  assert.deepEqual(
    (await myClasses('teacherC')).map((c) => c.sectionId),
    [school.section.C],
  );
});

test('a parent, a pupil and a principal who teaches nothing list no classes', async () => {
  for (const who of ['parent1', 'pupil1', 'principal']) {
    assert.deepEqual(await myClasses(who), [], who);
  }
});

test('opening Parents seats the section’s guardians and teachers, and no pupil', async () => {
  const { status, body } = await openGroup('science', 'parents');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  const { channel } = body;
  parentsId = channel.id;
  assert.equal(channel.kind, 'section');
  assert.equal(channel.sectionId, school.section.B);
  assert.equal(channel.audience, 'parents');
  assert.equal(channel.name, 'Grade 9-B Parents');
  assert.equal(channel.status, 'open');
  // The class teacher moderates, whoever opened it.
  assert.equal(channel.moderatorUserId, school.people.classTeacher);
  assert.equal(channel.myRole, 'member');

  const live = await seats(parentsId);
  const p = school.people;
  assert.deepEqual(
    [...live.keys()].sort(),
    [p.classTeacher, p.science, p.parent1, p.parent3].sort(),
  );
  assert.equal(live.get(p.classTeacher).member_role, 'moderator');
  assert.equal(live.get(p.science).party_kind, 'staff');
  assert.equal(live.get(p.parent1).party_kind, 'guardian');
  assert.equal(live.get(p.parent1).member_role, 'member');
  assert.equal(live.get(p.parent1).on_behalf_of_student_id, school.students.pupil1);
  assert.equal(live.get(p.parent3).on_behalf_of_student_id, school.students.pupil3);
  assert.ok(!live.has(p.pupil1) && !live.has(p.parentC) && !live.has(p.teacherC));

  // The detail the route returns is the channel's own roster.
  assert.equal(channel.members.filter((m) => !m.leftAt).length, 4);

  const [opened] = await events('chat_channel.class_group_opened');
  assert.equal(opened.entity_id, parentsId);
  assert.equal(opened.actor_user_id, school.people.science);
  assert.equal(opened.after.audience, 'parents');
  assert.equal(opened.after.seated, 4);
});

test('opening Pupils seats the pupils with a login and the teachers, and no guardian', async () => {
  const { status, body } = await openGroup('classTeacher', 'pupils');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  pupilsId = body.channel.id;
  assert.notEqual(pupilsId, parentsId);
  assert.equal(body.channel.audience, 'pupils');
  assert.equal(body.channel.name, 'Grade 9-B Pupils');
  assert.equal(body.channel.myRole, 'moderator');

  const live = await seats(pupilsId);
  const p = school.people;
  assert.deepEqual([...live.keys()].sort(), [p.classTeacher, p.science, p.pupil1, p.pupil2].sort());
  assert.equal(live.get(p.pupil1).party_kind, 'student');
  assert.equal(live.get(p.pupil1).member_role, 'member');
  assert.ok(!live.has(p.parent1) && !live.has(p.parent3) && !live.has(p.pupilC));
});

test('asking again returns the same group and makes no second one', async () => {
  const again = await openGroup('science', 'parents');
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.created, false);
  assert.equal(again.body.channel.id, parentsId);
  const twice = await openGroup('classTeacher', 'parents');
  assert.equal(twice.body.channel.id, parentsId);

  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM chat_channel WHERE section_id = $1 AND kind = 'section'",
    [school.section.B],
  );
  assert.equal(rows[0].n, 2);
  assert.equal((await events('chat_channel.class_group_returned')).length, 2);

  const listed = (await myClasses('science'))[0];
  assert.equal(listed.groups.parents.channelId, parentsId);
  assert.equal(listed.groups.pupils.channelId, pupilsId);
});

test('nobody but a teacher of the section opens its group', async () => {
  const notTheirs = await openGroup('teacherC', 'parents');
  assert.equal(notTheirs.status, 403, JSON.stringify(notTheirs.body));
  const refused = await events('chat_channel.class_group_refused');
  assert.equal(refused.at(-1).actor_user_id, school.people.teacherC);
  assert.equal(refused.at(-1).reason, 'chat_class_group_not_teacher');

  // A principal holds chat at A and still does not teach 9-B.
  assert.equal((await openGroup('principal', 'pupils', school.section.C)).status, 403);

  // A parent and a pupil hold chat at R: the route needs W.
  for (const who of ['parent1', 'pupil1']) {
    const { status } = await openGroup(who, 'parents');
    assert.equal(status, 403, who);
  }

  assert.equal((await openGroup('science', 'everyone')).status, 400);
  assert.equal((await openGroup('science', 'parents', randomUUID())).status, 404);

  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM chat_channel WHERE section_id = $1 AND kind = 'section'",
    [school.section.C],
  );
  assert.equal(rows[0].n, 0, 'nothing was opened for 9-C');
});

test('guardians post in Parents and pupils in Pupils; neither is seated in the other', async () => {
  await say(parentsId, 'parent1', 'Is the trip on Friday?');
  await say(pupilsId, 'pupil2', 'Which chapter for the test?');

  const across = await post(`/v1/chat/channels/${pupilsId}/messages`, 'parent1', {
    body: 'hello children',
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.ok([403, 404].includes(across.status), JSON.stringify(across.body));

  // Nor can a moderator seat a parent in the pupils' room by hand.
  const roster = await call('PATCH', `/v1/chat/channels/${pupilsId}/members`, 'classTeacher', {
    add: [
      { userId: school.people.parent1, partyKind: 'guardian', onBehalfOfStudentId: school.students.pupil1 },
    ],
  });
  assert.equal(roster.status, 403, JSON.stringify(roster.body));
  assert.ok(!(await seats(pupilsId)).has(school.people.parent1));
});

test('the list shows unread messages and a preview, and never a withdrawn one’s text', async () => {
  let nineB = (await myClasses('science'))[0];
  assert.equal(nineB.groups.parents.unreadCount, 1);
  assert.equal(nineB.groups.parents.lastMessagePreview, 'Is the trip on Friday?');
  assert.ok(nineB.groups.parents.lastMessageAt);
  assert.equal(nineB.groups.pupils.lastMessagePreview, 'Which chapter for the test?');

  const secret = await say(parentsId, 'parent3', 'My phone number is 98450 00000');
  const withdrawn = await post(`/v1/chat/messages/${secret.id}/withdraw`, 'parent3', {
    reason: 'Posted in the wrong place',
  });
  assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));

  for (const who of ['science', 'classTeacher']) {
    nineB = (await myClasses(who))[0];
    assert.equal(nineB.groups.parents.lastMessagePreview, null, who);
    assert.ok(!JSON.stringify(nineB).includes('98450'), who);
  }
});

test('a pupil admitted later is seated, and their guardian when linked', async () => {
  const p = school.people;
  const { rows } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
     VALUES ($1, $2, 'ADM-new', 'newPupil', $3, $4) RETURNING id`,
    [school.tenantId, school.branchId, school.section.B, p.newPupil],
  );
  const newChild = rows[0].id;
  let live = await seats(pupilsId);
  assert.equal(live.get(p.newPupil)?.party_kind, 'student');
  assert.ok(!(await seats(parentsId)).has(p.newPupil));

  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'father')`,
    [school.tenantId, newChild, p.newParent],
  );
  live = await seats(parentsId);
  assert.equal(live.get(p.newParent)?.on_behalf_of_student_id, newChild);
  assert.ok(!(await seats(pupilsId)).has(p.newParent));
});

test('a pupil who leaves the section is unseated, and their guardian with them', async () => {
  const p = school.people;
  await owner.query('UPDATE student SET section_id = $1 WHERE id = $2', [
    school.section.C,
    school.students.pupil1,
  ]);
  assert.ok(!(await seats(pupilsId)).has(p.pupil1), 'the pupil left 9-B Pupils');
  assert.ok(!(await seats(parentsId)).has(p.parent1), 'their guardian left 9-B Parents');

  // The record stays: the seats ended, they were not deleted.
  const { rows } = await owner.query(
    'SELECT left_at FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2',
    [parentsId, p.parent1],
  );
  assert.ok(rows[0].left_at);

  // Withdrawn from the school, the other one goes too.
  await owner.query("UPDATE student SET status = 'withdrawn' WHERE id = $1", [school.students.pupil2]);
  assert.ok(!(await seats(pupilsId)).has(p.pupil2));

  // And back into 9-B, they are seated again: the register ended it, so the
  // register gives it back.
  await owner.query('UPDATE student SET section_id = $1 WHERE id = $2', [
    school.section.B,
    school.students.pupil1,
  ]);
  assert.ok((await seats(pupilsId)).has(p.pupil1));
  assert.ok((await seats(parentsId)).has(p.parent1));
});

test('a seat the moderator ended is not put back by the register', async () => {
  const p = school.people;
  const removed = await call('PATCH', `/v1/chat/channels/${parentsId}/members`, 'classTeacher', {
    remove: [p.parent3],
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  // Something about the child changes; the parent stays out.
  await owner.query("UPDATE student SET status = 'suspended' WHERE id = $1", [school.students.pupil3]);
  assert.ok(!(await seats(parentsId)).has(p.parent3));
  await owner.query("UPDATE student SET status = 'enrolled' WHERE id = $1", [school.students.pupil3]);
});

test('a teacher taken off the timetable leaves both groups; the class teacher stays', async () => {
  await owner.query('DELETE FROM timetable_entry WHERE id = $1', [school.lesson]);
  for (const channel of [parentsId, pupilsId]) {
    const live = await seats(channel);
    assert.ok(!live.has(school.people.science), 'science left');
    assert.equal(live.get(school.people.classTeacher)?.member_role, 'moderator');
  }
  assert.deepEqual(await myClasses('science'), []);
  const refused = await openGroup('science', 'parents');
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
});

test('a new class teacher takes over moderation; the old one, teaching nothing there, leaves', async () => {
  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [
    school.people.teacherC,
    school.section.B,
  ]);
  for (const channel of [parentsId, pupilsId]) {
    const { rows } = await owner.query('SELECT moderator_user_id FROM chat_channel WHERE id = $1', [channel]);
    assert.equal(rows[0].moderator_user_id, school.people.teacherC);
    const live = await seats(channel);
    assert.equal(live.get(school.people.teacherC)?.member_role, 'moderator');
    assert.ok(!live.has(school.people.classTeacher), 'the old class teacher left');
  }
  assert.deepEqual(
    (await myClasses('teacherC')).map((c) => [c.sectionId, c.isClassTeacher]).sort(),
    [
      [school.section.B, true],
      [school.section.C, true],
    ].sort(),
  );
});

test('another school lists none of our classes, opens nothing of ours, and reads no channel', async () => {
  // Their own science teacher teaches their own 9-B, not ours.
  const theirs = await myClasses('rivalScience');
  assert.deepEqual(theirs.map((c) => c.sectionId), [rival.section.B]);

  const across = await call('POST', `/v1/chat/sections/${school.section.B}/groups`, 'rivalScience', {
    audience: 'parents',
  });
  assert.equal(across.status, 404, JSON.stringify(across.body));
  const detail = await get(`/v1/chat/channels/${parentsId}`, 'rivalScience');
  assert.equal(detail.status, 404);

  // Row level security, under the application's own role.
  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    const channels = await appDb.query(
      'SELECT count(*)::int AS n FROM chat_channel WHERE id = ANY($1::uuid[]) OR section_id = $2',
      [[parentsId, pupilsId], school.section.B],
    );
    assert.equal(channels.rows[0].n, 0);
    const taught = await appDb.query('SELECT count(*)::int AS n FROM chat_sections_taught($1, $2)', [
      school.tenantId,
      school.people.classTeacher,
    ]);
    assert.equal(taught.rows[0].n, 0);
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});

test('the channel list and detail carry the section and the audience', async () => {
  const { status, body } = await get('/v1/chat/channels', 'teacherC');
  assert.equal(status, 200, JSON.stringify(body));
  const listed = body.items.find((c) => c.id === parentsId);
  assert.equal(listed.sectionId, school.section.B);
  assert.equal(listed.audience, 'parents');
  const detail = await get(`/v1/chat/channels/${pupilsId}`, 'teacherC');
  assert.equal(detail.body.audience, 'pupils');

  const direct = await get('/v1/chat/channels', 'parent1');
  assert.ok(direct.body.items.every((c) => c.kind !== 'section' || c.audience === 'parents'));
});

test('without a sign-in, no answer', async () => {
  const response = await fetch(`${base}/v1/chat/my-classes`);
  assert.equal(response.status, 401);
});
