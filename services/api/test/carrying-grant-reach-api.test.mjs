import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Reach follows the grant that carries the route's module, on every module
 * (S3-API-47), over HTTP, with the presets the product ships.
 *
 * S3-API-43 fixed this for money. Everything else still asked reach of the
 * union of the caller's grants, so a teacher who is also a parent could, say,
 * write their own child's attendance in a section they do not teach - the
 * parent grant carries R on attendance and no W, but its guardianship answered
 * for the staff grant's W. And the reverse: guardianship kept answering on a
 * module a school had taken away from its parent role.
 *
 *   principal   no branch, no scope: the school
 *   teacherB    class teacher preset on MAIN, no scope: the whole campus
 *   kavya       class teacher of MAIN 10-A ({"own_sections": true}) and,
 *               through a parent grant on NORTH ({"own_children": true}),
 *               Meera's mother
 *   vikramDad   parent on MAIN, guardian of Vikram (MAIN 10-B)
 *
 *   Asha    MAIN 10-A   Kavya's class
 *   Vikram  MAIN 10-B   another family, not Kavya's class
 *   Meera   NORTH 7-N   Kavya's own child
 *
 * Which grant carries what is role_permission's rows; nothing in the code
 * under test names a role.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_carrying_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const DATE = '2026-09-21';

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
  process.env.AUTHZ_MATRIX = MATRIX;

  school = await buildSchool();
  other = await otherSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn(`${who.toLowerCase()}@carrying.example`);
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
    body: JSON.stringify({ tenantSlug: 'carrying', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(who, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${token[who]}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, text };
}

async function buildSchool() {
  const { rows: t } = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('carrying', 'Carrying') RETURNING id",
  );
  const tenantId = t[0].id;
  const branch = {};
  for (const code of ['MAIN', 'NORTH']) {
    const { rows } = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    branch[code] = rows[0].id;
  }
  const klass = async (branchId, name, ordinal) => {
    const { rows } = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, YEAR, name, ordinal],
    );
    return rows[0].id;
  };
  const classes = {
    main: await klass(branch.MAIN, 'Grade 10', 10),
    north: await klass(branch.NORTH, 'Grade 7', 7),
  };

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@carrying.example`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    teacherB: await user('teacherB'),
    kavya: await user('kavya'),
    vikramDad: await user('vikramDad'),
  };

  const section = async (classId, name, teacher) => {
    const { rows } = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, name, teacher],
    );
    return rows[0].id;
  };
  const sections = {
    A: await section(classes.main, 'A', people.kavya),
    B: await section(classes.main, 'B', people.teacherB),
    N: await section(classes.north, 'N', null),
  };
  const student = async (fullName, admissionNo, branchId, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', branch.MAIN, sections.A),
    vikram: await student('Vikram Rao', 'ADM-0002', branch.MAIN, sections.B),
    meera: await student('Meera Iyer', 'ADM-0003', branch.NORTH, sections.N),
  };
  for (const [studentId, guardian] of [
    [students.meera, people.kavya],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = async (userId, roleId, branchId, scope) => {
    const { rows } = await owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, userId, roleId, branchId, scope],
    );
    return rows[0].id;
  };
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherB, roles.class_teacher, branch.MAIN, null);
  await grant(people.vikramDad, roles.parent, branch.MAIN, { own_children: true });
  const grants = {
    staff: await grant(people.kavya, roles.class_teacher, branch.MAIN, { own_sections: true }),
    parent: await grant(people.kavya, roles.parent, branch.NORTH, { own_children: true }),
  };

  // One exam at each campus, for the campus rule.
  const exam = async (classId) => {
    const { rows } = await owner.query(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Term 1', '2026-09-01', '2026-09-10') RETURNING id`,
      [tenantId, classId, YEAR],
    );
    return rows[0].id;
  };
  const exams = { main: await exam(classes.main), north: await exam(classes.north) };

  return { tenantId, branch, roles, people, sections, students, grants, exams };
}

/** One child at another school, which nothing here may reach. */
async function otherSchool() {
  const { rows: t } = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('othercarry', 'Other') RETURNING id",
  );
  const { rows: b } = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [t[0].id],
  );
  const { rows: s } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-0001', 'Other Child') RETURNING id`,
    [t[0].id, b[0].id],
  );
  return { student: s[0].id };
}

/** The read routes on one child, one per module both presets hold R on. */
const READS = [
  ['student_records', (id) => `/v1/students/${id}`],
  ['attendance', (id) => `/v1/attendance/class-comparison?studentId=${id}`],
  ['exams_grading', (id) => `/v1/exams/results?studentId=${id}`],
  ['smart_lms', (id) => `/v1/homework?studentId=${id}`],
  ['learning_progress', (id) => `/v1/learning/progress/streak?studentId=${id}`],
];

const remark = (who, studentId) =>
  call(who, 'PUT', `/v1/attendance/${DATE}/students/${studentId}/remark`, { note: 'Left early' });

/** A register on another day than the remarks', so it puts no mark beside them. */
const REGISTER_DATE = '2026-09-22';
const register = (who, ids) =>
  call(who, 'POST', '/v1/attendance/batch', {
    date: REGISTER_DATE,
    marks: ids.map((studentId) => ({
      studentId,
      state: 'present',
      clientTs: `${REGISTER_DATE}T09:12:00.000Z`,
      idempotencyKey: `${REGISTER_DATE}-${who}-${studentId}`,
    })),
  });

const listNames = async (who) => {
  const r = await call(who, 'GET', '/v1/students');
  assert.equal(r.status, 200, r.text);
  return r.body.items.map((s) => s.fullName).sort();
};

/** Takes a module away from a role, as a school tightening its preset does, for one block. */
async function without(roleId, module, fn) {
  const { rows } = await owner.query(
    'DELETE FROM role_permission WHERE role_id = $1 AND module = $2 RETURNING tenant_id, level, field_mask',
    [roleId, module],
  );
  try {
    await fn();
  } finally {
    for (const row of rows) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, $5)`,
        [row.tenant_id, roleId, module, row.level, row.field_mask],
      );
    }
  }
}

// =========================================================== the parent path

test('through the parent grant a teacher-parent reaches their own child, on every module it carries', async () => {
  for (const [module, path] of READS) {
    const own = await call('kavya', 'GET', path(school.students.meera));
    assert.equal(own.status, 200, `${module}, own child: ${own.text}`);
    // Another family's child, in a section she does not teach.
    const theirs = await call('kavya', 'GET', path(school.students.vikram));
    assert.equal(theirs.status, 403, `${module}, another family: ${theirs.text}`);
    assert.ok(!theirs.text.includes('Vikram'), theirs.text);
  }
});

test('the parent grant carries no W on attendance, so being the parent writes nothing', async () => {
  // The bug: the parent grant's guardianship answered for the staff grant's W.
  const own = await remark('kavya', school.students.meera);
  assert.equal(own.status, 403, own.text);
  assert.equal(own.body.message, 'Not permitted for this student.');

  // The register is narrowed the same way, and refused whole: her own child at
  // the other campus is not in her classes, and nothing is recorded.
  const mixed = await register('kavya', [school.students.asha, school.students.meera]);
  assert.equal(mixed.status, 403, mixed.text);
  assert.ok(mixed.text.includes(school.students.meera), mixed.text);
  assert.ok(!mixed.text.includes(school.students.asha), mixed.text);
  const none = await owner.query(
    'SELECT count(*)::int AS n FROM attendance_mark WHERE student_id = ANY($1::uuid[])',
    [[school.students.asha, school.students.meera]],
  );
  assert.equal(none.rows[0].n, 0);
  // Her class alone is written.
  const ownClass = await register('kavya', [school.students.asha]);
  assert.equal(ownClass.status, 201, ownClass.text);
  assert.equal(ownClass.body.created, 1, ownClass.text);
});

test('when the school takes a module away from its parent role, being a parent no longer reaches through it', async () => {
  // The staff grant (own_sections) still carries R on exams: Asha, yes; Meera,
  // who is in no section Kavya teaches, no.
  await without(school.roles.parent, 'exams_grading', async () => {
    const own = await call('kavya', 'GET', `/v1/exams/results?studentId=${school.students.meera}`);
    assert.equal(own.status, 403, own.text);
    const pupil = await call('kavya', 'GET', `/v1/exams/results?studentId=${school.students.asha}`);
    assert.equal(pupil.status, 200, pupil.text);
  });
  // And the list: through the staff grant alone, her class.
  await without(school.roles.parent, 'student_records', async () => {
    assert.deepEqual(await listNames('kavya'), ['Asha Menon']);
    const own = await call('kavya', 'GET', `/v1/students/${school.students.meera}`);
    assert.equal(own.status, 403, own.text);
  });
  // Given back, back to both.
  assert.deepEqual(await listNames('kavya'), ['Asha Menon', 'Meera Iyer']);
});

// ============================================================ the staff path

test('through the staff grant a teacher-parent reaches their own section, and writes there', async () => {
  for (const [module, path] of READS) {
    const pupil = await call('kavya', 'GET', path(school.students.asha));
    assert.equal(pupil.status, 200, `${module}, own section: ${pupil.text}`);
  }
  // Past the guard: 409 is "no mark yet", which the reach check let through.
  const write = await remark('kavya', school.students.asha);
  assert.equal(write.status, 409, write.text);
  // Never Vikram, whom neither grant reaches.
  assert.equal((await remark('kavya', school.students.vikram)).status, 403);
  // The list both grants carry: her class and her child, nobody else.
  assert.deepEqual(await listNames('kavya'), ['Asha Menon', 'Meera Iyer']);
});

test('a campus reached only through the parent grant is not one the staff grant writes at', async () => {
  // NORTH is reached only through the parent grant, which carries R on exams.
  const read = await call('kavya', 'GET', `/v1/exams/${school.exams.north}`);
  assert.equal(read.status, 200, read.text);
  // Setting a paper is W, which only the staff grant carries, and that grant is on MAIN.
  const north = await call('kavya', 'POST', `/v1/exams/${school.exams.north}/papers`, {});
  assert.equal(north.status, 403, north.text);
  assert.equal(north.body.message, 'Not permitted for this exam.');
  const main = await call('kavya', 'POST', `/v1/exams/${school.exams.main}/papers`, {});
  assert.notEqual(main.status, 403, main.text);
});

test('staff whose grant reaches the whole campus or school keep all of it', async () => {
  for (const [module, path] of READS) {
    for (const id of [school.students.asha, school.students.vikram, school.students.meera]) {
      const r = await call('principal', 'GET', path(id));
      assert.equal(r.status, 200, `principal, ${module}: ${r.text}`);
    }
    for (const id of [school.students.asha, school.students.vikram]) {
      const r = await call('teacherB', 'GET', path(id));
      assert.equal(r.status, 200, `campus teacher, ${module}: ${r.text}`);
    }
  }
  assert.deepEqual(await listNames('principal'), ['Asha Menon', 'Meera Iyer', 'Vikram Rao']);
  assert.deepEqual(await listNames('teacherB'), ['Asha Menon', 'Vikram Rao']);
  // A grant with no scope writes across its campus.
  assert.equal((await remark('teacherB', school.students.vikram)).status, 409);
  assert.equal((await remark('teacherB', school.students.meera)).status, 403);
  // And a plain parent is still their own child's, on what the parent role carries.
  assert.equal(
    (await call('vikramDad', 'GET', `/v1/students/${school.students.vikram}`)).status,
    200,
  );
  assert.equal(
    (await call('vikramDad', 'GET', `/v1/students/${school.students.asha}`)).status,
    403,
  );
  assert.deepEqual(await listNames('vikramDad'), ['Vikram Rao']);
});

// ======================================================= nobody else's rows

test('another school’s child is out of reach on every path, and lists carry nobody from it', async () => {
  for (const who of ['kavya', 'principal', 'vikramDad']) {
    for (const [module, path] of READS) {
      const r = await call(who, 'GET', path(other.student));
      assert.equal(r.status, 403, `${who}, ${module}: ${r.text}`);
      assert.ok(!r.text.includes('Other Child'), r.text);
    }
    assert.ok(!(await listNames(who)).includes('Other Child'));
  }
  assert.equal((await remark('kavya', other.student)).status, 403);
  // An id that names nobody gets the same answer, and a malformed one is a 400.
  const none = await call('kavya', 'GET', `/v1/students/${randomUUID()}`);
  assert.equal(none.status, 403, none.text);
  assert.equal((await call('kavya', 'GET', '/v1/students/not-a-uuid')).status, 400);
});

// ============================================================ failure paths

test('when the parent grant lapses, the staff grant does not stand in for it', async () => {
  await owner.query(
    `UPDATE role_grant SET valid_from = now() - interval '2 days', valid_until = now() - interval '1 day'
      WHERE id = $1`,
    [school.grants.parent],
  );
  try {
    for (const [module, path] of READS) {
      const own = await call('kavya', 'GET', path(school.students.meera));
      assert.equal(own.status, 403, `${module}, lapsed: ${own.text}`);
      const pupil = await call('kavya', 'GET', path(school.students.asha));
      assert.equal(pupil.status, 200, `${module}, staff path: ${pupil.text}`);
    }
    assert.deepEqual(await listNames('kavya'), ['Asha Menon']);
  } finally {
    await owner.query('UPDATE role_grant SET valid_until = NULL WHERE id = $1', [
      school.grants.parent,
    ]);
  }
  assert.equal((await call('kavya', 'GET', `/v1/students/${school.students.meera}`)).status, 200);
});

test('a carrying grant without own_children does not reach a child by the caller being their parent', async () => {
  await owner.query('UPDATE role_grant SET scope = $2 WHERE id = $1', [
    school.grants.parent,
    { class_ids: [randomUUID()] },
  ]);
  try {
    for (const [module, path] of READS) {
      const own = await call('kavya', 'GET', path(school.students.meera));
      assert.equal(own.status, 403, `${module}, no own_children: ${own.text}`);
    }
    assert.deepEqual(await listNames('kavya'), ['Asha Menon']);
  } finally {
    await owner.query('UPDATE role_grant SET scope = $2 WHERE id = $1', [
      school.grants.parent,
      { own_children: true },
    ]);
  }
  assert.equal((await call('kavya', 'GET', `/v1/students/${school.students.meera}`)).status, 200);
});

test('a caller with no grant carrying the cell is refused for permission, not for reach', async () => {
  // vikramDad's parent role holds no W on attendance: the answer is "you may
  // not", whatever the child, as before this change.
  const r = await remark('vikramDad', school.students.vikram);
  assert.equal(r.status, 403, r.text);
  assert.equal(r.body.message, 'Not permitted.');
});
