import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-28 over HTTP: who I may message, the staff directory for choosing a
 * moderator, and who is on a course but not yet in its discussion.
 *
 * db/test/chat-contacts.test.mjs holds chat_contacts() to the database's rules
 * person by person. This file holds the API to passing it through: the right
 * people for each caller, seats a client can hand straight to POST
 * /v1/chat/channels, the module levels, the campus narrowing, and another
 * school's people never appearing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_contacts_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth, 'contacts-school');
  rival = await buildSchool(auth, 'contacts-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn(school.slug, `${who.toLowerCase()}@${school.slug}.example`);
  }
  token.rivalTeacher = await signIn(rival.slug, `teacher@${rival.slug}.example`);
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
const get = (path, who) => call('GET', path, who);
const post = (path, who, body) => call('POST', path, who, body);

/**
 * A school with two campuses. On MAIN: the principal (A), the class teacher of
 * 10-A (W), an accountant on the staff register with no LMS grant beyond R,
 * Asha (a login of her own, and a parent) and Rohan (no login; otherParent).
 * On ANNEX: a teacher with W there only. And a stranger at R who is nobody's
 * anything. A course on MAIN with both children enrolled.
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
    'otherParent', 'stranger']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  for (const [key, at, designation] of [
    ['principal', branchId, 'Principal'],
    ['teacher', branchId, 'TGT Mathematics'],
    ['annexTeacher', annexId, 'TGT Science'],
    ['accountant', branchId, 'Accountant'],
  ]) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on, designation)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01', $5)`,
      [tenantId, at, key, people[key], designation],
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
  // The class teacher also teaches 10-A its mathematics, which is what a
  // parent's picker says under her name.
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
    `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week,
                                  teacher_staff_id, subject_id)
     SELECT $1, $2, $3, $4, 1, s.id, $5 FROM staff s WHERE s.tenant_id = $1 AND s.user_id = $6`,
    [tenantId, branchId, sectionId, period, subject, people.teacher],
  );

  const students = {};
  for (const [key, name, login, no] of [
    ['asha', 'Asha Menon', people.pupil, 'ADM-1'],
    ['rohan', 'Rohan Iyer', null, 'ADM-2'],
  ]) {
    students[key] = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, no, name, sectionId, login],
    );
  }
  for (const [kid, parent] of [
    [students.asha, people.parent],
    [students.rohan, people.otherParent],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Mother')`,
      [tenantId, kid, parent],
    );
  }

  const role = async (key, level) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    await owner.query(
      // chat for the conversations (ADR-0035), smart_lms for opening a course's discussion.
      `INSERT INTO role_permission (tenant_id, role_id, module, level)
       VALUES ($1, $2, 'chat', $3), ($1, $2, 'smart_lms', $3)`,
      [tenantId, id, level],
    );
    return id;
  };
  const roles = { principal: await role('principal', 'A'), teacher: await role('teacher', 'W'), family: await role('family', 'R') };
  const grant = (userId, roleId, branch) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branch],
    );
  await grant(people.principal, roles.principal, null);
  await grant(people.teacher, roles.teacher, branchId);
  await grant(people.annexTeacher, roles.teacher, annexId);
  for (const key of ['accountant', 'parent', 'pupil', 'otherParent', 'stranger']) {
    await grant(people[key], roles.family, branchId);
  }

  const course = await one(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     VALUES ($1, $2, 'Trigonometry', '2026-27') RETURNING id`,
    [tenantId, branchId],
  );
  for (const kid of Object.values(students)) {
    await owner.query(
      `INSERT INTO course_enrolment (tenant_id, course_id, student_id, source)
       VALUES ($1, $2, $3, 'manual')`,
      [tenantId, course, kid],
    );
  }

  return { slug, tenantId, branchId, annexId, people, students, course };
}

const contacts = async (who, q) => {
  const { status, body } = await get(`/v1/chat/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`, who);
  assert.equal(status, 200, JSON.stringify(body));
  return body.items;
};

const names = (items) => items.map((c) => c.label).sort();

// ------------------------------------------------------------------- contacts

test('a parent is offered their child’s teacher, with both seats spelled out', async () => {
  const items = await contacts('parent');
  assert.deepEqual(names(items), ['teacher']);
  const [teacher] = items;
  assert.equal(teacher.userId, school.people.teacher);
  assert.equal(teacher.partyKind, 'staff');
  assert.equal(teacher.designation, 'TGT Mathematics');
  assert.equal(teacher.branchId, school.branchId);
  assert.deepEqual(teacher.reasons, [
    {
      relation: 'class_teacher',
      studentId: school.students.asha,
      studentLabel: 'Asha Menon',
      subjects: ['Mathematics'],
      theirSeat: { partyKind: 'staff', onBehalfOfStudentId: null },
      mySeat: { partyKind: 'guardian', onBehalfOfStudentId: school.students.asha },
    },
  ]);
});

test('a pupil is offered their teacher; nobody is offered another pupil', async () => {
  const items = await contacts('pupil');
  assert.deepEqual(names(items), ['teacher']);
  assert.deepEqual(items[0].reasons[0].mySeat, {
    partyKind: 'student',
    onBehalfOfStudentId: school.students.asha,
  });
});

test('a teacher is offered the pupils they teach, their guardians and colleagues on their campus', async () => {
  const items = await contacts('teacher');
  // Rohan has no login, so he is not offered; his mother is. The annex teacher
  // is on another campus. The stranger is nobody's anything.
  assert.deepEqual(names(items), ['accountant', 'otherParent', 'parent', 'principal', 'pupil']);
  const pupil = items.find((c) => c.userId === school.people.pupil);
  assert.deepEqual(pupil.reasons[0].theirSeat, {
    partyKind: 'student',
    onBehalfOfStudentId: school.students.asha,
  });
  assert.equal(items.find((c) => c.userId === school.people.principal).reasons[0].relation, 'colleague');
});

test('somebody linked to nobody is offered nobody', async () => {
  assert.deepEqual(await contacts('stranger'), []);
});

test('the search narrows by the person or the child', async () => {
  assert.deepEqual(names(await contacts('teacher', 'parent')), ['otherParent', 'parent']);
  assert.deepEqual(names(await contacts('teacher', 'Rohan')), ['otherParent']);
  // Wildcards are literal.
  assert.deepEqual(await contacts('teacher', '%'), []);
});

test('every contact a teacher is offered is a one-to-one the API then opens', async () => {
  const items = await contacts('teacher');
  for (const contact of items) {
    const reason = contact.reasons[0];
    const { status, body } = await post('/v1/chat/channels', 'teacher', {
      kind: 'direct',
      branchId: school.branchId,
      name: `To ${contact.label}`,
      moderatorUserId: school.people.teacher,
      members: [
        {
          userId: contact.userId,
          partyKind: reason.theirSeat.partyKind,
          ...(reason.theirSeat.onBehalfOfStudentId
            ? { onBehalfOfStudentId: reason.theirSeat.onBehalfOfStudentId }
            : {}),
        },
      ],
    });
    assert.equal(status, 201, `${contact.label}: ${JSON.stringify(body)}`);
  }
});

test('another school’s people are never offered, and ours are never offered to them', async () => {
  const ours = new Set(Object.values(school.people));
  const theirs = new Set(Object.values(rival.people));
  for (const who of Object.keys(school.people)) {
    for (const contact of await contacts(who)) {
      assert.ok(!theirs.has(contact.userId), `${who} was offered somebody from another school`);
    }
  }
  const across = await contacts('rivalTeacher');
  assert.ok(across.length > 0, 'the other school has its own');
  assert.ok(across.every((c) => !ours.has(c.userId)));
});

// ------------------------------------------------------------ staff directory

test('the staff directory: W or A on the LMS, on the register, in the caller’s campuses', async () => {
  const { status, body } = await get('/v1/chat/staff-directory', 'teacher');
  assert.equal(status, 200, JSON.stringify(body));
  // Not the accountant (no W), not the annex teacher (another campus).
  assert.deepEqual(names(body.items), ['principal', 'teacher']);
  const teacher = body.items.find((s) => s.userId === school.people.teacher);
  assert.deepEqual(teacher, {
    userId: school.people.teacher,
    label: 'teacher',
    designation: 'TGT Mathematics',
    branchId: school.branchId,
    branchName: 'Main campus',
  });

  // The principal reaches every campus.
  const all = await get('/v1/chat/staff-directory', 'principal');
  assert.deepEqual(names(all.body.items), ['annexTeacher', 'principal', 'teacher']);
  const annex = await get(`/v1/chat/staff-directory?branchId=${school.annexId}`, 'principal');
  assert.deepEqual(names(annex.body.items), ['annexTeacher']);
  const found = await get('/v1/chat/staff-directory?q=mathem', 'principal');
  assert.deepEqual(names(found.body.items), ['teacher']);
});

test('the staff directory is for those who moderate: W on the LMS, nothing more', async () => {
  // A parent at R is refused, and an accountant at R as well - though neither
  // needs staff_hr_payroll, and the teacher who reads it holds none.
  assert.equal((await get('/v1/chat/staff-directory', 'parent')).status, 403);
  assert.equal((await get('/v1/chat/staff-directory', 'accountant')).status, 403);
});

test('a teacher leaving the school leaves the directory and every contact list', async () => {
  await owner.query("UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE user_id = $1", [
    school.people.accountant,
  ]);
  try {
    assert.ok(!names(await contacts('teacher')).includes('accountant'));
  } finally {
    await owner.query("UPDATE staff SET status = 'active', left_on = NULL WHERE user_id = $1", [
      school.people.accountant,
    ]);
  }
});

// ---------------------------------------------------------- course, waiting

test('a course discussion lists who is on the course but not in it, and why', async () => {
  const opened = await post(`/v1/learning/courses/${school.course}/discussion`, 'teacher', {
    moderatorUserId: school.people.teacher,
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const ch = opened.body.chatChannelId ?? opened.body.id;

  const waiting = await get(`/v1/chat/channels/${ch}/unseated`, 'teacher');
  assert.equal(waiting.status, 200, JSON.stringify(waiting.body));
  assert.equal(waiting.body.courseId, school.course);
  // Asha and both mothers are seated; Rohan has no login, and his mother
  // observes for him.
  assert.deepEqual(
    waiting.body.items.map((p) => [p.studentLabel, p.partyKind, p.userId, p.reason]),
    [['Rohan Iyer', 'student', null, 'no_login']],
  );

  // A seat ended by hand, while the course still holds her.
  await owner.query(
    'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
    [ch, school.people.parent],
  );
  const after = await get(`/v1/chat/channels/${ch}/unseated`, 'teacher');
  assert.deepEqual(
    after.body.items.map((p) => [p.studentLabel, p.partyKind, p.label, p.reason]),
    [
      ['Asha Menon', 'guardian', 'parent', 'seat_ended'],
      ['Rohan Iyer', 'student', null, 'no_login'],
    ],
  );

  // Not for a parent, not for a teacher on another campus, and only for a course's discussion.
  assert.equal((await get(`/v1/chat/channels/${ch}/unseated`, 'parent')).status, 403);
  assert.equal((await get(`/v1/chat/channels/${ch}/unseated`, 'annexTeacher')).status, 403);
  const plain = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: 'Not a course',
    moderatorUserId: school.people.teacher,
  });
  assert.equal((await get(`/v1/chat/channels/${plain.body.id}/unseated`, 'teacher')).status, 404);
  assert.equal((await get(`/v1/chat/channels/${randomUUID()}/unseated`, 'teacher')).status, 404);
});
