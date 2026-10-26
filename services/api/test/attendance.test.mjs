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

  for (const who of ['principal', 'teacherA', 'teacherB', 'parent', 'office']) {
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

const read = async (who, query) => {
  const url = new URL(`${base}/v1/attendance`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

/** The register read back, keyed by student, which is how a screen uses it. */
const byStudent = (register) =>
  Object.fromEntries(register.marks.map((m) => [m.studentId, m]));

const stored = async (who, date = DATE) => {
  const { rows } = await owner.query(
    `SELECT state, source, marked_by_user_id, idempotency_key, note
       FROM attendance_mark
      WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3`,
    [school.tenantId, school.students[who], date],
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
    // Somebody with a role that reaches students and not attendance. Without
    // one, "the guard is what refuses this" is untested: every other person
    // here holds a cell on the module.
    office: await user('office'),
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
    office: await role('office'),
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
  // The office holds a module, and not this one. A role with no row on
  // attendance is the matrix's N, which is the absence of a row rather than a
  // level - and the thing a permission check has to refuse.
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'student_records', 'R', NULL)",
    [tenantId, roles.office],
  );

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.office, roles.office, branchId, null);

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

// ------------------------------------------------------------ the remark

test('a remark rides along with the mark and is stored beside it', async () => {
  await submit('teacherA', {
    date: DATE,
    marks: [
      {
        studentId: school.students.asha,
        state: 'absent',
        clientTs: `${DATE}T09:12:00.000Z`,
        idempotencyKey: `${DATE}-asha`,
        note: 'Left at noon, dentist',
      },
    ],
  });

  const [mark] = await stored('asha');
  assert.equal(mark.note, 'Left at noon, dentist');
});

test('a replay carrying no remark does not erase one typed since', async () => {
  /*
   * The whole reason the upsert coalesces. The teacher marks the register on a
   * corridor with no signal, the remark is typed into the console an hour
   * later, and then the phone finally delivers the batch it has been holding.
   * A plain overwrite would wipe the sentence the parent is about to ring
   * about, and the device would be told "unchanged".
   */
  const batch = register({ asha: 'absent' });
  await submit('teacherA', batch);

  await submit('teacherA', {
    ...batch,
    marks: batch.marks.map((m) => ({ ...m, note: 'Sick — parent telephoned' })),
  });

  // The queued batch arriving late: the same mark, no remark on it.
  const { body } = await submit('teacherA', batch);

  const [mark] = await stored('asha');
  assert.equal(mark.note, 'Sick — parent telephoned');
  // And it is honestly reported as a replay rather than as a correction.
  assert.equal(body.unchanged, 1);
});

test('a blank remark is read as no remark rather than as an erasure', async () => {
  // Same hazard as the replay, spelled differently: a stale batch with an empty
  // field must not delete a remark either. There is deliberately no way to
  // clear one through this endpoint.
  await submit('teacherA', {
    date: DATE,
    marks: [
      {
        studentId: school.students.asha,
        state: 'absent',
        clientTs: `${DATE}T09:12:00.000Z`,
        idempotencyKey: `${DATE}-asha`,
        note: '   ',
      },
    ],
  });

  const [mark] = await stored('asha');
  assert.equal(mark.note, 'Sick — parent telephoned');
});

test('a remark typed on its own is a change, not a replay, and is audited', async () => {
  // A teacher who adds a reason and is told "unchanged" has no way to know it
  // was saved. And the remark is the disputable half, so it is recorded.
  const before = (await events('attendance.corrected')).length;

  const { body } = await submit('teacherA', {
    date: DATE,
    marks: [
      {
        studentId: school.students.asha,
        state: 'absent',
        clientTs: `${DATE}T09:12:00.000Z`,
        idempotencyKey: `${DATE}-asha`,
        note: 'Left at 11 for a dental appointment',
      },
    ],
  });
  assert.equal(body.updated, 1);
  assert.equal(body.unchanged, 0);

  const corrections = await events('attendance.corrected');
  assert.equal(corrections.length - before, 1);
  const last = corrections.at(-1);
  assert.equal(last.entity_id, school.students.asha);
  assert.match(last.summary, /remark/);
  // What changed, never what it says: the audit trail is read through its own
  // module by people the attendance mask does not cover.
  assert.doesNotMatch(last.summary, /dental/);
});

test('a remark longer than the column allows is refused before the database sees it', async () => {
  const { status, body } = await submit('teacherA', {
    date: DATE,
    marks: [
      {
        studentId: school.students.asha,
        state: 'present',
        clientTs: `${DATE}T09:12:00.000Z`,
        idempotencyKey: `${DATE}-asha-long`,
        note: 'x'.repeat(281),
      },
    ],
  });
  assert.equal(status, 400, JSON.stringify(body));
  // A message about the field, not a constraint name.
  assert.ok(
    JSON.stringify(body.message).includes('note'),
    `the refusal did not name the field: ${JSON.stringify(body.message)}`,
  );
});

test('an outranked bus feed is not recorded as a correction it never made', async () => {
  /*
   * The mark on file is compared against what the write returned, and an
   * outranked write returns nothing - which read as a change, and put
   * "changed to present by bus" in the audit trail of a mark the bus never
   * touched. Every normal Tuesday did this.
   */
  await submit('teacherA', register({ rohan: 'absent' }));
  const before = (await events('attendance.corrected')).length;

  const { body } = await submit('principal', {
    ...register({ rohan: 'present' }),
    source: 'bus',
  });
  assert.equal(body.refused, 1);

  assert.equal(
    (await events('attendance.corrected')).length - before,
    0,
    'a refused bus mark was audited as a correction',
  );
});

// ------------------------------------------------------- reading a day back

const READ_DATE = '2026-09-14';

/**
 * A day with marks on it, written through the endpoint rather than inserted.
 *
 * Idempotent, so every read test can call it and none of them depends on
 * another having run first.
 */
async function seedReadDay() {
  const mark = (who, state, note) => ({
    studentId: school.students[who],
    state,
    clientTs: `${READ_DATE}T09:12:00.000Z`,
    idempotencyKey: `${READ_DATE}-${who}`,
    ...(note ? { note } : {}),
  });

  const a = await submit('teacherA', {
    date: READ_DATE,
    marks: [mark('asha', 'absent', 'Left at noon, dentist'), mark('rohan', 'present')],
  });
  assert.equal(a.status, 201, JSON.stringify(a.body));

  // Section B, so it is in the school's register and not in teacherA's.
  const b = await submit('teacherB', { date: READ_DATE, marks: [mark('vikram', 'late')] });
  assert.equal(b.status, 201, JSON.stringify(b.body));
}

test('a day already marked reads back as it was marked', async () => {
  // The endpoint that did not exist. Without it the screen opened blank and
  // drew every child present, which was a lie anybody could then submit.
  await seedReadDay();

  const { status, body } = await read('principal', { date: READ_DATE });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.date, READ_DATE);

  const marks = byStudent(body);
  assert.equal(marks[school.students.asha].state, 'absent');
  assert.equal(marks[school.students.asha].note, 'Left at noon, dentist');
  assert.equal(marks[school.students.asha].source, 'teacher');
  assert.equal(marks[school.students.rohan].state, 'present');
  // No period, which is what slice one marks: the day itself.
  assert.equal(marks[school.students.rohan].periodId, null);
  assert.equal(marks[school.students.rohan].note, null);
});

test('a day nobody marked comes back empty rather than as a roster of present children', async () => {
  // "Not marked" and "marked present" are different facts. Collapsing them here
  // is what produced the lie in the first place.
  const { status, body } = await read('principal', { date: '2026-08-03' });
  assert.equal(status, 200);
  // And no calendar entry either (S3-API-34): an unmarked school day is not a
  // holiday, and saying nothing is how the register says so.
  assert.deepEqual(body, { date: '2026-08-03', calendar: [], marks: [] });
});

test('a teacher reads their own sections and not the next one along', async () => {
  await seedReadDay();

  const { body } = await read('teacherA', { date: READ_DATE });
  const ids = body.marks.map((m) => m.studentId);
  assert.ok(ids.includes(school.students.asha));
  assert.ok(ids.includes(school.students.rohan));
  assert.ok(
    !ids.includes(school.students.vikram),
    "a class teacher was shown another section's register",
  );
});

test('a section narrows the register, and a section out of reach narrows it to nothing', async () => {
  await seedReadDay();

  const mine = await read('teacherA', { date: READ_DATE, sectionId: school.section.A });
  assert.equal(mine.body.marks.length, 2);

  // Not a 403: answering differently for a section that exists would turn this
  // into a way to ask which sections a school has.
  const theirs = await read('teacherA', { date: READ_DATE, sectionId: school.section.B });
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.marks, []);
});

test('a parent reads their own child and nobody else', async () => {
  await seedReadDay();

  const { status, body } = await read('parent', { date: READ_DATE });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(
    body.marks.map((m) => m.studentId),
    [school.students.asha],
  );
  // Including the remark, which is the sentence they rang about.
  assert.equal(body.marks[0].note, 'Left at noon, dentist');
});

test("another school's register is not in this one, and the token cannot ask for it", async () => {
  // Row level security is the floor: a missing filter yields zero rows rather
  // than another school's day.
  await seedReadDay();
  const other = await otherSchool();

  const { body } = await read('principal', { date: READ_DATE });
  const ids = body.marks.map((m) => m.studentId);
  assert.ok(ids.length > 0, 'the school was shown none of its own marks');
  assert.ok(!ids.includes(other.studentId), "one school read another school's register");

  // And the row is really there to be found, so the assertion above is not
  // passing because nothing was written.
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM attendance_mark WHERE tenant_id = $1 AND attendance_date = $2',
    [other.tenantId, READ_DATE],
  );
  assert.equal(rows[0].n, 1);
});

test('a person whose roles do not reach attendance cannot read the register', async () => {
  // Permissions are rows on role_permission. The office holds student_records
  // and no cell on attendance, which is the matrix's N.
  const { status } = await read('office', { date: READ_DATE });
  assert.equal(status, 403);
});

test('an unauthenticated read is refused', async () => {
  const { status } = await read(null, { date: READ_DATE });
  assert.equal(status, 401);
});

test('a date that is not a day is refused', async () => {
  assert.equal((await read('principal', { date: '14/09/2026' })).status, 400);
  // A timestamp would be silently truncated to a day, answering a different
  // question without saying so.
  assert.equal((await read('principal', { date: `${READ_DATE}T09:00:00Z` })).status, 400);
});

test('a read with no date is refused rather than answered for today', async () => {
  assert.equal((await read('principal', {})).status, 400);
});

test('a filter nobody declared is refused rather than quietly dropped', async () => {
  // Silently ignoring a narrowing a client believed it sent is how somebody
  // ends up looking at the whole school and thinking they are looking at 8-B.
  const { status } = await read('principal', { date: READ_DATE, classId: school.section.A });
  assert.equal(status, 400);
});

/** A second school, with a mark on the same day, written as its owner. */
async function otherSchool() {
  const t = await owner.query(
    'INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id',
    [`other-school-${randomUUID().slice(0, 8)}`],
  );
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-9001', 'Meera Nair') RETURNING id`,
    [tenantId, branchId],
  );
  const studentId = s.rows[0].id;

  await owner.query(
    `INSERT INTO attendance_mark
       (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key, note)
     VALUES ($1, $2, $3, $4, 'absent', 'bus', $5, $6, 'Another school''s business')`,
    [tenantId, branchId, studentId, READ_DATE, `${READ_DATE}T07:40:00Z`, `other-${READ_DATE}`],
  );

  return { tenantId, studentId };
}

// ------------------------------------------------------- the remark alone

/*
 * PUT and DELETE /v1/attendance/{date}/students/{studentId}/remark.
 *
 * The remark used to travel through the batch, which recorded a mark with it
 * and could never delete one. Each of these is one of the ways that went wrong,
 * or one of the ways a write of its own could go wrong instead.
 */
const REMARK_DATE = '2026-09-21';

const remark = async (who, method, student, { date = REMARK_DATE, periodId, note } = {}) => {
  const id = school.students[student] ?? student;
  const url = new URL(`${base}/v1/attendance/${date}/students/${id}/remark`);
  if (periodId) url.searchParams.set('periodId', periodId);
  const response = await fetch(url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(method === 'PUT' ? { body: JSON.stringify({ note }) } : {}),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

/** A day mark for one child on the remark day, written through the batch. */
const markOn = async (who, state, over = {}) => {
  const { status, body } = await submit('teacherA', {
    date: REMARK_DATE,
    marks: [
      {
        studentId: school.students[who],
        state,
        clientTs: `${REMARK_DATE}T09:12:00.000Z`,
        idempotencyKey: `${REMARK_DATE}-${who}${over.periodId ? `-${over.periodId}` : ''}`,
        ...over,
      },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
};

const remarkEvents = async (studentId) => {
  const { rows } = await owner.query(
    `SELECT action, summary, after FROM audit_event
      WHERE tenant_id = $1 AND entity_id = $2 AND action LIKE 'attendance.remark_%'
      ORDER BY occurred_at`,
    [school.tenantId, studentId],
  );
  return rows;
};

test('a remark for a child nobody has marked is refused, and records no mark', async () => {
  /*
   * The bug the endpoint exists for. Saving a remark through the batch marked
   * the child with whatever the screen showed, and the register's "taken today
   * for N" - which counts the marks the day's read returns - counted a child
   * whose only change was a note.
   */
  const { status, body } = await remark('teacherA', 'PUT', 'rohan', { note: 'Bus late' });
  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.message, /register/);

  assert.deepEqual(await stored('rohan', REMARK_DATE), [], 'a remark wrote a mark');
  const day = await read('teacherA', { date: REMARK_DATE });
  assert.ok(
    !day.body.marks.some((m) => m.studentId === school.students.rohan),
    'a child with only a remark was read back as marked',
  );
  assert.deepEqual(await remarkEvents(school.students.rohan), []);
});

test('a remark is set beside a mark, and the mark is not touched', async () => {
  await markOn('asha', 'absent');
  const [before] = await stored('asha', REMARK_DATE);

  const { status, body } = await remark('teacherA', 'PUT', 'asha', { note: '  Fever, sent home  ' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.outcome, 'added');
  // Trimmed, the same as the batch stores it.
  assert.equal(body.note, 'Fever, sent home');
  assert.equal(body.periodId, null);

  const [after] = await stored('asha', REMARK_DATE);
  assert.equal(after.note, 'Fever, sent home');
  // Everything the mark says is what it said before.
  assert.equal(after.state, before.state);
  assert.equal(after.source, before.source);
  assert.equal(after.marked_by_user_id, before.marked_by_user_id);
  assert.equal(after.idempotency_key, before.idempotency_key);
});

test('a remark set on its own is audited against the student, without its text', async () => {
  const events = await remarkEvents(school.students.asha);
  const set = events.filter((e) => e.action === 'attendance.remark_set');
  assert.equal(set.length, 1, JSON.stringify(events));
  assert.match(set[0].summary, /added/);
  assert.doesNotMatch(set[0].summary, /Fever/);
  assert.doesNotMatch(JSON.stringify(set[0].after), /Fever/);
  assert.equal(set[0].after.date, REMARK_DATE);
});

test('setting the same remark twice writes nothing the second time', async () => {
  // A save retried because its reply was lost is not a correction. Nothing is
  // written and nothing joins the audit trail.
  const before = (await remarkEvents(school.students.asha)).length;
  const { rows: stamp } = await owner.query(
    'SELECT updated_at FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3',
    [school.tenantId, school.students.asha, REMARK_DATE],
  );

  const { status, body } = await remark('teacherA', 'PUT', 'asha', { note: 'Fever, sent home' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.outcome, 'unchanged');

  assert.equal((await remarkEvents(school.students.asha)).length, before);
  const { rows: again } = await owner.query(
    'SELECT updated_at FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3',
    [school.tenantId, school.students.asha, REMARK_DATE],
  );
  assert.deepEqual(again[0].updated_at, stamp[0].updated_at, 'an unchanged remark rewrote the row');
});

test('a different remark is a change, and is audited as one', async () => {
  const before = (await remarkEvents(school.students.asha)).length;
  const { body } = await remark('teacherA', 'PUT', 'asha', { note: 'Fever, mother collected' });
  assert.equal(body.outcome, 'changed');

  const events = await remarkEvents(school.students.asha);
  assert.equal(events.length - before, 1);
  assert.match(events.at(-1).summary, /changed/);
  assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Fever, mother collected');
});

test('an offline register replaying with no remark leaves the one set since alone', async () => {
  /*
   * The batch keeps its meaning. A register queued on a phone since this
   * morning - blank remark, or none - arrives after the remark was set on its
   * own, and must not erase it.
   */
  await markOn('asha', 'absent');
  await markOn('asha', 'absent', { note: '' });
  await markOn('asha', 'absent', { note: '   ' });
  assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Fever, mother collected');
});

test('clearing a remark removes it, keeps the mark, and is audited', async () => {
  const before = (await remarkEvents(school.students.asha)).length;

  const { status, body } = await remark('teacherA', 'DELETE', 'asha');
  assert.equal(status, 204, JSON.stringify(body));

  const [mark] = await stored('asha', REMARK_DATE);
  assert.equal(mark.note, null);
  assert.equal(mark.state, 'absent', 'clearing the remark touched the mark');

  const events = await remarkEvents(school.students.asha);
  assert.equal(events.length - before, 1);
  assert.equal(events.at(-1).action, 'attendance.remark_cleared');
  // And read back, the register says there is none.
  const day = await read('teacherA', { date: REMARK_DATE });
  assert.equal(byStudent(day.body)[school.students.asha].note, null);
});

test('clearing a remark that is not there is a 204 and records nothing', async () => {
  // Idempotent: a console retrying a delete whose reply it lost must not be
  // told it failed. Neither the mark with no remark nor the child with no mark
  // has anything to remove.
  const asha = (await remarkEvents(school.students.asha)).length;
  assert.equal((await remark('teacherA', 'DELETE', 'asha')).status, 204);
  assert.equal((await remarkEvents(school.students.asha)).length, asha);

  assert.equal((await remark('teacherA', 'DELETE', 'rohan')).status, 204);
  assert.deepEqual(await stored('rohan', REMARK_DATE), [], 'a delete wrote a mark');
  assert.deepEqual(await remarkEvents(school.students.rohan), []);
});

test('a blank remark is refused rather than read as a delete', async () => {
  // Removing a remark is something somebody asks for, with DELETE.
  await remark('teacherA', 'PUT', 'asha', { note: 'Dentist' });
  const { status, body } = await remark('teacherA', 'PUT', 'asha', { note: '   ' });
  assert.equal(status, 400, JSON.stringify(body));
  assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Dentist');
});

test('a remark longer than the column is refused on its own write too', async () => {
  const { status } = await remark('teacherA', 'PUT', 'asha', { note: 'x'.repeat(281) });
  assert.equal(status, 400);
});

test('a person who may read attendance and not write it cannot set or clear a remark', async () => {
  // A parent reaches their own child and holds R on attendance. Reach is not
  // permission.
  assert.equal((await remark('parent', 'PUT', 'asha', { note: 'From the parent' })).status, 403);
  assert.equal((await remark('parent', 'DELETE', 'asha')).status, 403);
  // And a role with no cell on attendance at all.
  assert.equal((await remark('office', 'PUT', 'asha', { note: 'From the office' })).status, 403);
  assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Dentist');
});

test('a teacher cannot set or clear a remark for a child in another section', async () => {
  const { status: marked } = await submit('teacherB', {
    date: REMARK_DATE,
    marks: [
      {
        studentId: school.students.vikram,
        state: 'late',
        clientTs: `${REMARK_DATE}T09:12:00.000Z`,
        idempotencyKey: `${REMARK_DATE}-vikram`,
        note: 'Missed the bus',
      },
    ],
  });
  assert.equal(marked, 201);

  assert.equal((await remark('teacherA', 'PUT', 'vikram', { note: 'Not mine' })).status, 403);
  assert.equal((await remark('teacherA', 'DELETE', 'vikram')).status, 403);
  assert.equal((await stored('vikram', REMARK_DATE))[0].note, 'Missed the bus');
  assert.deepEqual(await remarkEvents(school.students.vikram), []);

  // The teacher of the section may.
  assert.equal((await remark('teacherB', 'DELETE', 'vikram')).status, 204);
  assert.equal((await stored('vikram', REMARK_DATE))[0].note, null);
});

test("another school's student is nobody here: refused, and their remark untouched", async () => {
  /*
   * 403 and not 404, and the same words as a child outside the teacher's
   * sections: the guard deliberately does not distinguish "not yours" from
   * "not anybody's", or it would answer whether a child attends some school.
   * Row level security is what makes the other school's child nobody.
   */
  const other = await otherSchool();
  for (const method of ['PUT', 'DELETE']) {
    const { status } = await remark('principal', method, other.studentId, {
      date: READ_DATE,
      note: 'Written by a stranger',
    });
    assert.equal(status, 403, method);
  }

  const { rows } = await owner.query(
    'SELECT note FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2',
    [other.tenantId, other.studentId],
  );
  assert.deepEqual(rows, [{ note: "Another school's business" }]);
});

// ------------------------------------------------ a refused remark is recorded

/*
 * The batch records `attendance.refused` when it turns somebody away. The
 * remark routes are refused by the guard instead, before the service runs, and
 * used to record nothing - so the same teacher trying the same child left a
 * trace through one door and none through the other.
 */
const remarkRefusals = async (tenantId = school.tenantId) => {
  const { rows } = await owner.query(
    `SELECT tenant_id, branch_id, actor_user_id, actor_kind, action, entity_type, entity_id,
            summary, before, after
       FROM audit_event
      WHERE tenant_id = $1 AND action = 'attendance.refused' AND entity_type = 'attendance_remark'
      ORDER BY occurred_at, id`,
    [tenantId],
  );
  return rows;
};

test('a remark refused for want of permission is recorded, as a refused register is', async () => {
  const before = (await remarkRefusals()).length;

  // A parent holds R on attendance; the office holds no cell on it at all.
  assert.equal((await remark('parent', 'PUT', 'asha', { note: 'From the parent' })).status, 403);
  assert.equal((await remark('office', 'DELETE', 'asha')).status, 403);

  const rows = (await remarkRefusals()).slice(before);
  assert.equal(rows.length, 2, JSON.stringify(rows));
  const [parent, office] = rows;

  assert.equal(parent.actor_user_id, school.people.parent, 'recorded against the person refused');
  assert.equal(parent.actor_kind, 'user');
  assert.deepEqual(parent.after, {
    date: REMARK_DATE,
    periodId: null,
    operation: 'set',
    reason: 'permission',
    studentIds: [school.students.asha],
  });
  assert.match(parent.summary, /may not write attendance; nothing was written/);
  // The remark that was refused is not copied into the trail either.
  assert.ok(!JSON.stringify(parent).includes('From the parent'));

  assert.equal(office.actor_user_id, school.people.office);
  assert.equal(office.after.operation, 'clear');
  assert.equal(office.after.reason, 'permission');
});

test('a remark refused for a child out of reach is recorded, and names only what was asked', async () => {
  const before = (await remarkRefusals()).length;
  const periodId = randomUUID();

  assert.equal((await remark('teacherA', 'PUT', 'vikram', { note: 'Not mine' })).status, 403);
  assert.equal((await remark('teacherA', 'DELETE', 'vikram', { periodId })).status, 403);

  const rows = (await remarkRefusals()).slice(before);
  assert.equal(rows.length, 2, JSON.stringify(rows));
  for (const row of rows) {
    assert.equal(row.actor_user_id, school.people.teacherA);
    assert.equal(row.after.reason, 'reach');
    assert.deepEqual(row.after.studentIds, [school.students.vikram]);
    assert.match(row.summary, /outside this person’s reach/);
    // Nothing read from the student: no branch, no entity row, no name.
    assert.equal(row.branch_id, null);
    assert.equal(row.entity_id, null);
    assert.ok(!JSON.stringify(row).includes('Vikram'));
  }
  assert.equal(rows[0].after.operation, 'set');
  assert.equal(rows[1].after.operation, 'clear');
  assert.equal(rows[1].after.periodId, periodId);
});

test("another school's child is refused and recorded here, and the row cannot tell them from nobody", async () => {
  /*
   * The row is written under the caller's tenant - the only school whose
   * trail this attempt belongs to - and it must not say whether the id names a
   * child somewhere else. So the refusal for a real child at another school is
   * set beside the refusal for an id that names nobody, and apart from the id
   * itself the two rows have to be the same row.
   */
  const other = await otherSchool();
  const nobody = randomUUID();
  const before = (await remarkRefusals()).length;

  for (const id of [other.studentId, nobody]) {
    const { status } = await remark('principal', 'PUT', id, { date: READ_DATE, note: 'A stranger' });
    assert.equal(status, 403);
  }

  const rows = (await remarkRefusals()).slice(before);
  assert.equal(rows.length, 2, JSON.stringify(rows));
  const [theirs, noone] = rows;
  assert.deepEqual(theirs.after.studentIds, [other.studentId]);
  assert.deepEqual(noone.after.studentIds, [nobody]);

  const withoutId = ({ after, ...row }) => ({ ...row, after: { ...after, studentIds: '*' } });
  assert.deepEqual(withoutId(theirs), withoutId(noone), 'the trail tells a real child from nobody');
  assert.equal(theirs.tenant_id, school.tenantId);
  assert.equal(theirs.actor_user_id, school.people.principal);

  // Nothing of theirs in it: not their school, their campus, their child's
  // name or their child's remark.
  const { rows: branches } = await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [
    other.tenantId,
  ]);
  const text = JSON.stringify(theirs);
  for (const secret of [other.tenantId, branches[0].id, 'Meera Nair', "Another school's business"]) {
    assert.ok(!text.includes(secret), `the refusal named ${secret}`);
  }

  // And nothing was written to their trail at all.
  assert.deepEqual(await remarkRefusals(other.tenantId), []);
  const { rows: theirTrail } = await owner.query(
    'SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1',
    [other.tenantId],
  );
  assert.equal(theirTrail[0].n, 0);
});

test('a remark that is allowed records no refusal', async () => {
  const before = (await remarkRefusals()).length;
  assert.equal((await remark('teacherA', 'PUT', 'asha', { note: 'Allowed' })).status, 200);
  assert.equal((await remark('teacherA', 'DELETE', 'asha')).status, 204);
  // Put back as the tests below expect to find it.
  assert.equal((await remark('teacherA', 'PUT', 'asha', { note: 'Dentist' })).status, 200);
  // Including the 409 for a child with no mark yet: refused by the service for
  // a reason that is not permission, and not a door anybody tried.
  assert.equal((await remark('teacherA', 'PUT', 'asha', { date: '2026-09-28', note: 'x' })).status, 409);
  assert.equal((await remarkRefusals()).length, before);
});

test('a refusal whose record cannot be written is still a refusal, not a 500', async () => {
  /*
   * Nothing was written, so there is nothing to roll back: the 403 is the
   * answer whether or not the trail took the row. A 500 here would tell the
   * caller less and still write nothing.
   */
  await owner.query(`
    CREATE FUNCTION refuse_refusal_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.action = 'attendance.refused' THEN
        RAISE EXCEPTION 'audit refused for the test';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER refuse_refusal_audit BEFORE INSERT ON audit_event
      FOR EACH ROW EXECUTE FUNCTION refuse_refusal_audit();
  `);
  try {
    const before = (await remarkRefusals()).length;
    const { status, body } = await remark('teacherA', 'PUT', 'vikram', { note: 'Not mine' });
    assert.equal(status, 403, JSON.stringify(body));
    assert.equal((await remarkRefusals()).length, before);
    assert.equal((await stored('vikram', REMARK_DATE))[0].note, null);
  } finally {
    await owner.query(`
      DROP TRIGGER refuse_refusal_audit ON audit_event;
      DROP FUNCTION refuse_refusal_audit();
    `);
  }
});

test('a student id that is not a uuid is a 400, not a database error', async () => {
  const { status } = await remark('teacherA', 'PUT', 'not-a-uuid', { note: 'x' });
  assert.equal(status, 400);
  const day = await remark('teacherA', 'DELETE', 'asha', { date: '2026-9-21' });
  assert.equal(day.status, 400);
});

test('an unauthenticated remark is refused', async () => {
  assert.equal((await remark(null, 'PUT', 'asha', { note: 'x' })).status, 401);
  assert.equal((await remark(null, 'DELETE', 'asha')).status, 401);
});

test('a remark for a period is beside that period’s mark and not the day’s', async () => {
  // How S1-API-17 models it: period_id null is the day, a period narrows it,
  // and the two are different marks with different remarks.
  const periodId = randomUUID();
  await markOn('rohan', 'present');
  await markOn('rohan', 'absent', { periodId });

  const set = await remark('teacherA', 'PUT', 'rohan', { periodId, note: 'Nurse, period one' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.periodId, periodId);

  const { rows } = await owner.query(
    `SELECT period_id, note FROM attendance_mark
      WHERE tenant_id = $1 AND student_id = $2 AND attendance_date = $3
      ORDER BY period_id NULLS FIRST`,
    [school.tenantId, school.students.rohan, REMARK_DATE],
  );
  assert.deepEqual(rows, [
    { period_id: null, note: null },
    { period_id: periodId, note: 'Nurse, period one' },
  ]);

  // And a period nobody marked has no mark to write beside.
  const none = await remark('teacherA', 'PUT', 'rohan', { periodId: randomUUID(), note: 'x' });
  assert.equal(none.status, 409);

  assert.equal((await remark('teacherA', 'DELETE', 'rohan', { periodId })).status, 204);
  const { rows: cleared } = await owner.query(
    'SELECT note FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2 AND period_id = $3',
    [school.tenantId, school.students.rohan, periodId],
  );
  assert.equal(cleared[0].note, null);
});

test('a remark whose audit record cannot be written is not written either', async () => {
  /*
   * The guarantee, provoked rather than assumed: the audit insert is made to
   * fail after the remark's UPDATE has run in the same transaction, and the
   * remark must not survive it.
   */
  await owner.query(`
    CREATE FUNCTION refuse_remark_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.action LIKE 'attendance.remark_%' THEN
        RAISE EXCEPTION 'audit refused for the test';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER refuse_remark_audit BEFORE INSERT ON audit_event
      FOR EACH ROW EXECUTE FUNCTION refuse_remark_audit();
  `);
  try {
    const set = await remark('teacherA', 'PUT', 'asha', { note: 'Never recorded' });
    assert.equal(set.status, 500, JSON.stringify(set.body));
    assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Dentist');

    const cleared = await remark('teacherA', 'DELETE', 'asha');
    assert.equal(cleared.status, 500, JSON.stringify(cleared.body));
    assert.equal((await stored('asha', REMARK_DATE))[0].note, 'Dentist');
  } finally {
    await owner.query(`
      DROP TRIGGER refuse_remark_audit ON audit_event;
      DROP FUNCTION refuse_remark_audit();
    `);
  }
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
