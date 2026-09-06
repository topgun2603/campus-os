import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * POST /v1/attendance/batch, over HTTP, against the real application.
 *
 * The first endpoint that writes. Most of these are the same submission
 * arriving more than once, because that is what an offline device does: it
 * retries until somebody answers, and the answer it lost may have been a 200.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_attendance_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const DATE = '2026-09-07';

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

  school = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'teacherB', 'parent']) {
    token[who] = await signIn(`${who.toLowerCase()}@register.example`);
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

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'register-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const submit = async (who, batch) => {
  const response = await fetch(`${base}/v1/attendance/batch`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    body: JSON.stringify(batch),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

/** The register a teacher's app sends: every child in their section. */
const register = (states, over = {}) => ({
  date: DATE,
  marks: Object.entries(states).map(([who, state]) => ({
    studentId: school.students[who],
    state,
    clientTs: `${DATE}T09:12:00.000Z`,
    // Stable across retries, which is what makes it an idempotency key rather
    // than a request id.
    idempotencyKey: `${DATE}-${who}`,
  })),
  ...over,
});

const stored = async (who) => {
  const { rows } = await owner.query(
    `SELECT state, source, marked_by_user_id, idempotency_key
       FROM attendance_mark
      WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3`,
    [school.tenantId, school.students[who], DATE],
  );
  return rows;
};

const events = async (action) => {
  const { rows } = await owner.query(
    'SELECT action, entity_id, summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
    [school.tenantId, action],
  );
  return rows;
};

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('register-school', 'Register School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branchId],
  );
  const classId = c.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@register.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    teacherB: await user('teacherB'),
    parent: await user('parent'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', people.teacherB],
  ]) {
    const s = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  const student = async (name, admissionNo, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, name, sectionId],
    );
    return rows[0].id;
  };

  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A),
    rohan: await student('Rohan Iyer', 'ADM-0002', section.A),
    // Section B, so teacherA does not reach him.
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };

  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, students.asha, people.parent],
  );

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    parent: await role('parent'),
  };

  const cell = (roleId, level) =>
    owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'attendance', $3, NULL)",
      [tenantId, roleId, level],
    );

  await cell(roles.principal, 'W');
  await cell(roles.class_teacher, 'W');
  // A parent reads attendance and never writes it, which is the matrix's cell
  // and the reason the guard exists.
  await cell(roles.parent, 'R');

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });

  return { tenantId, branchId, section, students, people, roles };
}

// ------------------------------------------------------------ the first send

test('a register is recorded, and every mark says it was new', async () => {
  const { status, body } = await submit('teacherA', register({ asha: 'present', rohan: 'absent' }));
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.date, DATE);
  assert.equal(body.created, 2);
  assert.equal(body.updated, 0);
  assert.equal(body.unchanged, 0);
  assert.deepEqual(
    body.results.map((r) => r.outcome),
    ['created', 'created'],
  );

  const [mark] = await stored('asha');
  assert.equal(mark.state, 'present');
  assert.equal(mark.source, 'teacher');
  // A teacher-sourced mark names the teacher; the caller does not get to say
  // who they were.
  assert.equal(mark.marked_by_user_id, school.people.teacherA);
});

test('results come back in the order they were sent', async () => {
  // A device clears its queue by walking this list. Out of order, it clears
  // the wrong entries.
  const { body } = await submit('teacherA', register({ rohan: 'late', asha: 'present' }));
  assert.deepEqual(
    body.results.map((r) => r.studentId),
    [school.students.rohan, school.students.asha],
  );
});

// ------------------------------------------------------------------- replays

test('the same register sent three times leaves one mark per child', async () => {
  // The phone never saw our reply. This is the entire point of the endpoint.
  const batch = register({ asha: 'present', rohan: 'present' });
  await submit('teacherA', batch);
  await submit('teacherA', batch);
  const { body } = await submit('teacherA', batch);

  assert.equal((await stored('asha')).length, 1);
  assert.equal((await stored('rohan')).length, 1);
  // And the third send says so rather than claiming to have changed anything.
  assert.equal(body.unchanged, 2);
  assert.equal(body.created, 0);
  assert.equal(body.updated, 0);
});

test('a replay does not write a correction into the audit trail', async () => {
  // Forty phantom corrections a day is how an audit trail becomes unreadable,
  // and how a real correction stops standing out.
  const before = (await events('attendance.corrected')).length;
  const batch = register({ asha: 'absent' });
  await submit('teacherA', batch);
  await submit('teacherA', batch);
  await submit('teacherA', batch);

  const after = await events('attendance.corrected');
  // At most the one real change, from whatever the previous test left.
  assert.ok(after.length - before <= 1, `${after.length - before} corrections for one change`);
});

test('a replay still records that a device synced', async () => {
  // The batch event is written every time, because "the school's phones are
  // reaching us" is a fact worth having, and its absence is worth noticing.
  const before = (await events('attendance.recorded')).length;
  const batch = register({ asha: 'present' });
  await submit('teacherA', batch);
  await submit('teacherA', batch);

  assert.equal((await events('attendance.recorded')).length - before, 2);
});

test('changing a mark says updated, and is audited against the student', async () => {
  await submit('teacherA', register({ rohan: 'present' }));
  const { body } = await submit('teacherA', register({ rohan: 'absent' }));
  assert.equal(body.updated, 1);
  assert.equal(body.created, 0);

  const corrections = await events('attendance.corrected');
  const mine = corrections.filter((e) => e.entity_id === school.students.rohan);
  assert.ok(mine.length > 0, 'a correction was not recorded against the student');
  assert.match(mine.at(-1).summary, /changed to absent/);
});

// ------------------------------------------------------------- teacher wins

test('a bus feed does not overrule the teacher, and is told so', async () => {
  await submit('teacherA', register({ asha: 'absent' }));

  const { status, body } = await submit('principal', {
    ...register({ asha: 'present' }),
    source: 'bus',
  });

  // Not an error. A bus feed arriving after the register is a normal Tuesday,
  // and the device needs to stop resending rather than retry forever.
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.refused, 1);
  assert.equal(body.results[0].outcome, 'refused');

  const [mark] = await stored('asha');
  assert.equal(mark.state, 'absent');
  assert.equal(mark.source, 'teacher');
});

test('a bus feed is kept where nobody has marked at all', async () => {
  const { body } = await submit('principal', {
    date: DATE,
    source: 'bus',
    marks: [
      {
        studentId: school.students.vikram,
        state: 'present',
        clientTs: `${DATE}T07:40:00.000Z`,
        idempotencyKey: `${DATE}-bus-vikram`,
      },
    ],
  });
  assert.equal(body.created, 1);

  const [mark] = await stored('vikram');
  assert.equal(mark.source, 'bus');
  // A machine source names no person, which is what the database's check for a
  // named teacher is guarding.
  assert.equal(mark.marked_by_user_id, null);
});

test('the teacher may correct the bus', async () => {
  const { body } = await submit('teacherB', register({ vikram: 'late' }));
  assert.equal(body.updated, 1);

  const [mark] = await stored('vikram');
  assert.equal(mark.state, 'late');
  assert.equal(mark.source, 'teacher');
});

// -------------------------------------------------------------------- reach

test('a teacher cannot mark a child in another section, and nothing is written', async () => {
  // Refused whole rather than in part: a register half accepted leaves a
  // teacher unable to tell which children were marked.
  const before = await stored('rohan');

  const { status, body } = await submit(
    'teacherA',
    register({ rohan: 'absent', vikram: 'absent' }),
  );
  assert.equal(status, 403);
  assert.match(body.message, /not in your classes/);
  assert.match(body.message, /Nothing was recorded/);

  const after = await stored('rohan');
  assert.deepEqual(
    after.map((m) => m.state),
    before.map((m) => m.state),
    'a refused batch changed a mark it should not have touched',
  );
});

test('a refused batch is recorded even though nothing was written', async () => {
  // "Log the attempt." A refusal nobody records is a permission problem nobody
  // hears about, and it is how a school finds out somebody is trying doors.
  const before = (await events('attendance.refused')).length;
  await submit('teacherA', register({ vikram: 'absent' }));

  const refusals = await events('attendance.refused');
  assert.equal(refusals.length - before, 1);
  assert.deepEqual(refusals.at(-1).after.studentIds, [school.students.vikram]);
});

test('a parent may read attendance and may not write it', async () => {
  const { status } = await submit('parent', register({ asha: 'present' }));
  assert.equal(status, 403);
});

test('an unauthenticated register is refused', async () => {
  const { status } = await submit(null, register({ asha: 'present' }));
  assert.equal(status, 401);
});

// ------------------------------------------------------------- what it refuses

test('the same student twice in one batch is a client bug, and is named', async () => {
  // Postgres would refuse this with "cannot affect row a second time", which
  // nobody could act on.
  const { status, body } = await submit('teacherA', {
    date: DATE,
    marks: [
      { studentId: school.students.asha, state: 'present', clientTs: `${DATE}T09:00:00.000Z`, idempotencyKey: 'a' },
      { studentId: school.students.asha, state: 'absent', clientTs: `${DATE}T09:01:00.000Z`, idempotencyKey: 'b' },
    ],
  });
  assert.equal(status, 400);
  assert.match(body.message, /appears twice/);
});

test('a state nobody defined is refused before it reaches the database', async () => {
  const { status } = await submit('teacherA', {
    date: DATE,
    marks: [
      { studentId: school.students.asha, state: 'maybe', clientTs: `${DATE}T09:00:00.000Z`, idempotencyKey: 'x' },
    ],
  });
  assert.equal(status, 400);
});

test('a date that is not a date is refused', async () => {
  const { status } = await submit('teacherA', {
    date: '07/09/2026',
    marks: [
      { studentId: school.students.asha, state: 'present', clientTs: `${DATE}T09:00:00.000Z`, idempotencyKey: 'x' },
    ],
  });
  assert.equal(status, 400);
});

test('an empty register is refused rather than recorded as an empty act', async () => {
  const { status } = await submit('teacherA', { date: DATE, marks: [] });
  assert.equal(status, 400);
});

test('a missing idempotency key is refused', async () => {
  const { status } = await submit('teacherA', {
    date: DATE,
    marks: [{ studentId: school.students.asha, state: 'present', clientTs: `${DATE}T09:00:00.000Z` }],
  });
  assert.equal(status, 400);
});

// -------------------------------------------------------------------- dates

test('a register lands on the day it is for, not the day it was sent', async () => {
  // A week of marks synced on Monday belongs in last week's register.
  const backdated = '2026-09-01';
  const { body } = await submit('teacherA', {
    date: backdated,
    marks: [
      {
        studentId: school.students.asha,
        state: 'late',
        clientTs: `${backdated}T09:05:00.000Z`,
        idempotencyKey: `${backdated}-asha`,
      },
    ],
  });
  assert.equal(body.created, 1);

  const { rows } = await owner.query(
    'SELECT attendance_date, tableoid::regclass::text AS part FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3',
    [school.tenantId, school.students.asha, backdated],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].part, 'attendance_mark_2026_09');
});
