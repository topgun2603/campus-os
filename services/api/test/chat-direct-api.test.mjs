import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-29 over HTTP: a guardian, a pupil or a member of staff opens a
 * one-to-one with a contact the rules allow - exactly the seats
 * chat_contacts() lists, once per pair and child, audited - and is refused for
 * everybody else, in this school and across schools.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_direct_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth, 'direct-school');
  rival = await buildSchool(auth, 'direct-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn(school.slug, `${who.toLowerCase()}@${school.slug}.example`);
  }
  token.rivalTeacher = await signIn(rival.slug, `teacher@${rival.slug}.example`);
  token.rivalParent = await signIn(rival.slug, `parent@${rival.slug}.example`);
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
const post = (path, who, body) => call('POST', path, who, body);
const open = (who, contactUserId, studentId, extra = {}) =>
  post('/v1/chat/direct', who, {
    contactUserId,
    ...(studentId === undefined ? {} : { studentId }),
    ...extra,
  });

/**
 * One school, two campuses. On MAIN: the principal, the class teacher of 10-A
 * (who also teaches it mathematics), an accountant; Asha (a login of her own;
 * her mother is `parent`), Meera (a login of her own; `teacher` and `principal`
 * are both her guardians and both teach her section - the case where one
 * person is offered twice for one child) and Rohan (no login; `otherParent`).
 * On ANNEX: a teacher who teaches none of them. And a stranger at R.
 */
async function buildSchool(auth, slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main campus') RETURNING id",
    [tenantId],
  );
  const annexId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'ANNEX', 'Annex') RETURNING id",
    [tenantId],
  );

  const people = {};
  for (const key of ['principal', 'teacher', 'annexTeacher', 'accountant', 'parent', 'pupil',
    'classmate', 'otherParent', 'stranger']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  for (const [key, at] of [
    ['principal', branchId],
    ['teacher', branchId],
    ['annexTeacher', annexId],
    ['accountant', branchId],
  ]) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, at, key, people[key]],
    );
  }

  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId],
  );
  const sectionId = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'A', $3) RETURNING id`,
    [tenantId, classId, people.teacher],
  );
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
  const period2 = await one(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 2, 'Period 2', '09:30', '10:15') RETURNING id`,
    [tenantId, branchId],
  );
  for (const [who, slot] of [
    ['teacher', period],
    ['principal', period2],
  ]) {
    await owner.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week,
                                    teacher_staff_id, subject_id)
       SELECT $1, $2, $3, $4, 1, s.id, $5 FROM staff s WHERE s.tenant_id = $1 AND s.user_id = $6`,
      [tenantId, branchId, sectionId, slot, subject, people[who]],
    );
  }

  const students = {};
  for (const [key, name, login, no] of [
    ['asha', 'Asha Menon', people.pupil, 'ADM-1'],
    ['meera', 'Meera Rao', people.classmate, 'ADM-2'],
    ['rohan', 'Rohan Iyer', null, 'ADM-3'],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, no, name, sectionId, login],
    );
  }
  for (const [kid, guardian] of [
    [students.asha, people.parent],
    [students.rohan, people.otherParent],
    [students.meera, people.teacher],
    [students.meera, people.principal],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, kid, guardian],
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
  const roles = {
    principal: await role('principal', 'A'),
    teacher: await role('teacher', 'W'),
    family: await role('family', 'R'),
  };
  const grant = (userId, roleId, branch) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branch],
    );
  await grant(people.principal, roles.principal, null);
  await grant(people.teacher, roles.teacher, branchId);
  await grant(people.annexTeacher, roles.teacher, annexId);
  for (const key of ['accountant', 'parent', 'pupil', 'classmate', 'otherParent', 'stranger']) {
    await grant(people[key], roles.family, branchId);
  }

  return { slug, tenantId, branchId, annexId, people, students };
}

const seats = (channel) =>
  channel.members
    .map((m) => [m.userId, m.partyKind, m.memberRole, m.onBehalfOfStudentId ?? null, m.leftAt])
    .sort((a, b) => a[0].localeCompare(b[0]));

const channelCount = async () =>
  Number(
    (await owner.query('SELECT count(*) FROM chat_channel WHERE tenant_id = $1', [school.tenantId]))
      .rows[0].count,
  );

const audits = async (action, entityId) =>
  (
    await owner.query(
      `SELECT actor_user_id, entity_id, reason, after FROM audit_event
        WHERE tenant_id = $1 AND action = $2 AND ($3::uuid IS NULL OR entity_id = $3)
        ORDER BY occurred_at`,
      [school.tenantId, action, entityId ?? null],
    )
  ).rows;

const say = (who, channelId, text) =>
  post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });

// ------------------------------------------------------- guardian -> teacher

test('a guardian opens a one-to-one with their child’s teacher: the two seats the picker named', async () => {
  // A three-way room a moderator built first, with the same two people in it.
  // It is not the private line, and is never returned as one.
  const room = await post('/v1/chat/channels', 'teacher', {
    kind: 'direct',
    branchId: school.branchId,
    name: 'Three of us',
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.parent, partyKind: 'guardian', onBehalfOfStudentId: school.students.asha },
      { userId: school.people.accountant, partyKind: 'staff' },
    ],
  });
  assert.equal(room.status, 201, JSON.stringify(room.body));

  const before = await channelCount();
  const { status, body } = await open('parent', school.people.teacher, school.students.asha);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  assert.notEqual(body.channel.id, room.body.id);
  assert.equal(await channelCount(), before + 1);

  const { channel } = body;
  assert.equal(channel.kind, 'direct');
  assert.equal(channel.status, 'open');
  assert.equal(channel.branchId, school.branchId);
  assert.equal(channel.moderatorUserId, school.people.teacher);
  assert.equal(channel.topic, 'Asha Menon');
  assert.equal(channel.myRole, 'member');
  assert.deepEqual(
    seats(channel),
    [
      [school.people.parent, 'guardian', 'member', school.students.asha, null],
      [school.people.teacher, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );

  // It is a line both of them can use.
  assert.equal((await say('parent', channel.id, 'Asha was unwell on Monday')).status, 201);
  assert.equal((await say('teacher', channel.id, 'Thank you for letting me know')).status, 201);

  const [opened] = await audits('chat_channel.direct_opened', channel.id);
  assert.equal(opened.actor_user_id, school.people.parent);
  assert.equal(opened.after.relation, 'class_teacher');
});

test('asking again, or from the other end, returns the same line and opens nothing', async () => {
  const first = await open('parent', school.people.teacher, school.students.asha);
  const before = await channelCount();

  const again = await open('parent', school.people.teacher, school.students.asha);
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.equal(again.body.channel.id, first.body.channel.id);

  // teacher -> guardian about the same child is the same pair and the same seats.
  const back = await open('teacher', school.people.parent, school.students.asha);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.created, false);
  assert.equal(back.body.channel.id, first.body.channel.id);
  assert.equal(back.body.channel.myRole, 'moderator');

  assert.equal(await channelCount(), before);
  assert.ok((await audits('chat_channel.direct_returned', first.body.channel.id)).length >= 2);
});

test('a burst of the same request - a double tap, a replayed queue - is one line', async () => {
  const before = await channelCount();
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      i % 2
        ? open('otherParent', school.people.teacher, school.students.rohan)
        : open('teacher', school.people.otherParent, school.students.rohan),
    ),
  );
  for (const r of results) assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(new Set(results.map((r) => r.body.channel.id)).size, 1);
  assert.equal(results.filter((r) => r.body.created).length, 1);
  assert.equal(await channelCount(), before + 1);
});

// ---------------------------------------------------------- pupil -> teacher

test('a pupil opens a one-to-one with their own teacher, and the teacher reaches the same line', async () => {
  const { status, body } = await open('pupil', school.people.teacher, school.students.asha);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  assert.equal(body.channel.topic, null);
  assert.deepEqual(
    seats(body.channel),
    [
      [school.people.pupil, 'student', 'member', school.students.asha, null],
      [school.people.teacher, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
  assert.equal((await say('pupil', body.channel.id, 'Is the test on Friday?')).status, 201);

  // teacher -> pupil
  const back = await open('teacher', school.people.pupil, school.students.asha);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.created, false);
  assert.equal(back.body.channel.id, body.channel.id);

  // The guardian's line about Asha and the pupil's own are different lines.
  const mothers = await open('parent', school.people.teacher, school.students.asha);
  assert.notEqual(mothers.body.channel.id, body.channel.id);
});

// ---------------------------------------------------------- staff -> family

test('a teacher opens a line with a pupil they teach and with that pupil’s guardian', async () => {
  // Meera: her own login, and her guardians are two members of staff.
  const pupil = await open('principal', school.people.classmate, school.students.meera);
  assert.equal(pupil.status, 200, JSON.stringify(pupil.body));
  assert.equal(pupil.body.created, true);
  assert.deepEqual(
    seats(pupil.body.channel),
    [
      [school.people.classmate, 'student', 'member', school.students.meera, null],
      [school.people.principal, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );

  const guardian = await open('teacher', school.people.otherParent, school.students.rohan);
  assert.equal(guardian.status, 200, JSON.stringify(guardian.body));
  assert.equal(guardian.body.channel.topic, 'Rohan Iyer');
  assert.deepEqual(
    seats(guardian.body.channel),
    [
      [school.people.otherParent, 'guardian', 'member', school.students.rohan, null],
      [school.people.teacher, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
});

test('colleagues on the same campus: the caller moderates, and the campus is the one they share', async () => {
  const { status, body } = await open('teacher', school.people.accountant);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.created, true);
  assert.equal(body.channel.branchId, school.branchId);
  assert.equal(body.channel.moderatorUserId, school.people.teacher);
  assert.deepEqual(
    seats(body.channel),
    [
      [school.people.accountant, 'staff', 'member', null, null],
      [school.people.teacher, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
  const back = await open('accountant', school.people.teacher, null);
  assert.equal(back.body.channel.id, body.channel.id);
  assert.equal(back.body.created, false);
});

test('one person offered twice for one child: the caller says which, and gets that seat', async () => {
  // teacher and principal both teach Meera and both are her guardians.
  const vague = await open('teacher', school.people.principal, school.students.meera);
  assert.equal(vague.status, 400, JSON.stringify(vague.body));

  const asGuardian = await open('teacher', school.people.principal, school.students.meera, {
    relation: 'guardian',
  });
  assert.equal(asGuardian.status, 200, JSON.stringify(asGuardian.body));
  assert.deepEqual(
    seats(asGuardian.body.channel),
    [
      [school.people.principal, 'guardian', 'member', school.students.meera, null],
      [school.people.teacher, 'staff', 'moderator', null, null],
    ].sort((a, b) => a[0].localeCompare(b[0])),
  );
});

// ----------------------------------------------------------------- refusals

test('everybody the rules refuse is refused 403, recorded, and nothing is written', async () => {
  const cases = [
    ['pupil', school.people.classmate, school.students.asha, 'a pupil to a pupil'],
    ['pupil', school.people.classmate, school.students.meera, 'a pupil to a pupil, about them'],
    ['parent', school.people.otherParent, school.students.asha, 'a parent to a parent'],
    ['parent', school.people.otherParent, school.students.rohan, 'a parent to a parent, theirs'],
    ['parent', school.people.pupil, school.students.asha, 'a guardian to their own child'],
    ['parent', school.people.teacher, school.students.rohan, 'a teacher, about somebody else’s child'],
    ['parent', school.people.teacher, undefined, 'a teacher, about no child'],
    ['parent', school.people.accountant, school.students.asha, 'staff who do not teach the child'],
    ['parent', school.people.annexTeacher, school.students.asha, 'a teacher on another campus'],
    ['annexTeacher', school.people.pupil, school.students.asha, 'an adult to a child they do not teach'],
    ['annexTeacher', school.people.parent, school.students.asha, 'an adult to a parent of a child they do not teach'],
    ['annexTeacher', school.people.teacher, undefined, 'a colleague on another campus'],
    ['stranger', school.people.teacher, school.students.asha, 'somebody linked to nobody'],
    ['pupil', school.people.teacher, school.students.meera, 'a pupil, as somebody else'],
    ['pupil', school.people.pupil, school.students.asha, 'themselves'],
    ['parent', randomUUID(), school.students.asha, 'nobody at all'],
    ['parent', school.people.teacher, randomUUID(), 'a child who does not exist'],
  ];

  const before = await channelCount();
  const refusedBefore = (await audits('chat_channel.direct_refused')).length;
  for (const [who, contact, child, why] of cases) {
    const { status, body } = await open(who, contact, child);
    assert.equal(status, 403, `${why}: ${JSON.stringify(body)}`);
  }
  assert.equal(await channelCount(), before);

  const refused = await audits('chat_channel.direct_refused');
  assert.equal(refused.length, refusedBefore + cases.length);
  const last = refused.at(-1);
  assert.equal(last.reason, 'chat_direct_not_offered');
  assert.equal(last.actor_user_id, school.people.parent);
});

test('a teacher who has left the school is refused, and their old line is not handed back', async () => {
  const line = await open('parent', school.people.teacher, school.students.asha);
  assert.equal(line.status, 200);

  await owner.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE tenant_id = $1 AND user_id = $2",
    [school.tenantId, school.people.teacher],
  );
  try {
    assert.equal((await open('parent', school.people.teacher, school.students.asha)).status, 403);
    assert.equal((await open('pupil', school.people.teacher, school.students.asha)).status, 403);
  } finally {
    await owner.query(
      "UPDATE staff SET status = 'active', left_on = NULL WHERE tenant_id = $1 AND user_id = $2",
      [school.tenantId, school.people.teacher],
    );
  }
});

test('a guardianship removed ends the right to open the line', async () => {
  await owner.query(
    'DELETE FROM student_guardian WHERE tenant_id = $1 AND student_id = $2 AND user_id = $3',
    [school.tenantId, school.students.rohan, school.people.otherParent],
  );
  try {
    assert.equal((await open('otherParent', school.people.teacher, school.students.rohan)).status, 403);
  } finally {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [school.tenantId, school.students.rohan, school.people.otherParent],
    );
  }
});

test('across schools: never another school’s people, from either side', async () => {
  const before = await channelCount();
  // Ours, reaching into the rival school with its real ids.
  assert.equal((await open('parent', rival.people.teacher, rival.students.asha)).status, 403);
  assert.equal((await open('teacher', rival.people.pupil, rival.students.asha)).status, 403);
  assert.equal((await open('teacher', rival.people.teacher)).status, 403);
  // Theirs, reaching into ours.
  assert.equal((await open('rivalTeacher', school.people.pupil, school.students.asha)).status, 403);
  assert.equal((await open('rivalTeacher', school.people.parent, school.students.asha)).status, 403);
  assert.equal((await open('rivalParent', school.people.teacher, school.students.asha)).status, 403);
  // Their own line about their child: theirs, and it opens in their school only.
  const theirs = await open('rivalParent', rival.people.teacher, rival.students.asha);
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.equal(theirs.body.channel.branchId, rival.branchId);
  assert.equal(await channelCount(), before);
  // And it is invisible here.
  assert.equal((await call('GET', `/v1/chat/channels/${theirs.body.channel.id}`, 'teacher')).status, 404);
});

test('each person sees the other one’s name as the title, in the list and on the channel', async () => {
  // S3-API-41: both people were shown "opener · other".
  const { body } = await open('parent', school.people.teacher, school.students.asha);
  const id = body.channel.id;
  assert.equal(body.channel.name, 'teacher');

  const asTeacher = await call('GET', `/v1/chat/channels/${id}`, 'teacher');
  assert.equal(asTeacher.status, 200);
  assert.equal(asTeacher.body.name, 'parent');
  const asParent = await call('GET', `/v1/chat/channels/${id}`, 'parent');
  assert.equal(asParent.body.name, 'teacher');

  for (const [who, expected] of [
    ['parent', 'teacher'],
    ['teacher', 'parent'],
  ]) {
    const list = await call('GET', '/v1/chat/channels', who);
    assert.equal(list.status, 200);
    const mine = list.body.items.find((c) => c.id === id);
    assert.ok(mine, `${who} cannot see the line`);
    assert.equal(mine.name, expected);
    assert.ok(!mine.name.includes('·'), 'the title still names both people');
  }

  // Somebody who is not in the line is never told a member's name for it,
  // and another school cannot reach it at all.
  assert.equal((await call('GET', `/v1/chat/channels/${id}`, 'rivalParent')).status, 404);
  const rivals = await call('GET', '/v1/chat/channels', 'rivalParent');
  assert.ok(!rivals.body.items.some((c) => c.id === id));
});

test('a malformed request is 400 and needs a signed-in caller', async () => {
  assert.equal((await post('/v1/chat/direct', 'parent', { contactUserId: 'nope' })).status, 400);
  assert.equal(
    (
      await post('/v1/chat/direct', 'parent', {
        contactUserId: school.people.teacher,
        studentId: school.students.asha,
        partyKind: 'staff',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await post('/v1/chat/direct', 'parent', {
        contactUserId: school.people.teacher,
        relation: 'boss',
      })
    ).status,
    400,
  );
  assert.equal((await post('/v1/chat/direct', undefined, { contactUserId: school.people.teacher })).status, 401);
});
