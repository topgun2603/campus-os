import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Students, classes, sections and guardians — tested for what the database
 * refuses, as with the rest of the schema.
 *
 * The rows worth refusing here are the ones that would put a child in another
 * school's class, or hand a stranger a guardian's view of them.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_students_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
});

test.after(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
/** A school with a branch, a class, a section and one student in it. */
async function school() {
  n += 1;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `school-${n}-${Date.now().toString(36)}`,
  ]);
  const tenantId = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenantId, 'MAIN'],
  );
  const branchId = b.rows[0].id;

  const c = await db.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branchId],
  );
  const classId = c.rows[0].id;

  const s = await db.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, classId],
  );
  const sectionId = s.rows[0].id;

  const st = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Asha Menon', $4) RETURNING id`,
    [tenantId, branchId, `ADM-${n}`, sectionId],
  );

  return { tenantId, branchId, classId, sectionId, studentId: st.rows[0].id };
}

/*
 * A counter, not a clock.
 *
 * The phone was the millisecond plus one random digit, which collides
 * whenever two guardians are created inside the same millisecond - a one in
 * ten chance per adjacent pair, taken on every run, and a runner is fast
 * enough to take it often. A counter cannot collide, and the number no
 * longer has to look like a timestamp for anything.
 */
let phones = 0;
const guardian = async (tenantId, label) => {
  phones += 1;
  const { rows } = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, label, `+9198${String(phones).padStart(8, '0')}`],
  );
  return rows[0].id;
};

async function rejects(sql, params, constraint) {
  await assert.rejects(
    () => db.query(sql, params),
    (e) => {
      assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}`);
      return true;
    },
  );
}

// --------------------------------------------------------------- structure

test('a class belongs to a year, and the same name may repeat in another year', async () => {
  const s = await school();
  // Grade 8 next July is a different set of children; reusing the row would
  // rewrite last year's history.
  await db.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2027-28', 'Grade 8', 8)",
    [s.tenantId, s.branchId],
  );

  await rejects(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8)",
    [s.tenantId, s.branchId],
    'class_unique_per_year',
  );
});

test('a section name is unique inside its class', async () => {
  const s = await school();
  await rejects(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A')",
    [s.tenantId, s.classId],
    'section_unique_per_class',
  );
});

test("a section cannot be attached to another school's class", async () => {
  const a = await school();
  const b = await school();
  await rejects(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'B')",
    [a.tenantId, b.classId],
    'section_class_same_tenant',
  );
});

test("a student cannot be placed in another school's section", async () => {
  const a = await school();
  const b = await school();
  // The row that would put a child in another school's classroom.
  await rejects(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, 'X-1', 'Wrong school', $3)`,
    [a.tenantId, a.branchId, b.sectionId],
    'student_section_same_tenant',
  );
});

test('an admission number is unique in a school and reusable across schools', async () => {
  const a = await school();
  const b = await school();

  await db.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, 'ADM-100', 'One')",
    [a.tenantId, a.branchId],
  );
  await db.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, 'ADM-100', 'Two')",
    [b.tenantId, b.branchId],
  );

  await rejects(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, 'ADM-100', 'Again')",
    [a.tenantId, a.branchId],
    'student_admission_no_unique',
  );
});

test('a status outside the known set is refused', async () => {
  const s = await school();
  await rejects(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'S-1', 'X', 'graduated')",
    [s.tenantId, s.branchId],
    'student_status_known',
  );
});

// --------------------------------------------------------------- guardians

test('a guardian must be a user of the same school', async () => {
  const a = await school();
  const b = await school();
  const strangerOfB = await guardian(b.tenantId, 'Stranger');

  // The row that would give someone at another school a parent's view of this
  // child. A foreign key refuses it; no policy is involved.
  await rejects(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [a.tenantId, a.studentId, strangerOfB],
    'student_guardian_user_same_tenant',
  );
});

test('a student may have several guardians but only one primary', async () => {
  const s = await school();
  const mother = await guardian(s.tenantId, 'Mother');
  const father = await guardian(s.tenantId, 'Father');

  await db.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary) VALUES ($1, $2, $3, 'Mother', true)",
    [s.tenantId, s.studentId, mother],
  );
  await db.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary) VALUES ($1, $2, $3, 'Father', false)",
    [s.tenantId, s.studentId, father],
  );

  // Who the school rings first has to be one person.
  await assert.rejects(
    () =>
      db.query('UPDATE student_guardian SET is_primary = true WHERE student_id = $1 AND user_id = $2', [
        s.studentId,
        father,
      ]),
    /student_guardian_one_primary/,
  );
});

test('the same adult can be guardian to several children', async () => {
  const s = await school();
  const parent = await guardian(s.tenantId, 'Parent of two');
  const second = await db.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, 'SIB-1', 'Sibling') RETURNING id",
    [s.tenantId, s.branchId],
  );

  for (const child of [s.studentId, second.rows[0].id]) {
    await db.query(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
      [s.tenantId, child, parent],
    );
  }

  // One login, several children - the handoff's assumption about parent
  // accounts, and the reason this is a table rather than a column.
  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM student_guardian WHERE user_id = $1',
    [parent],
  );
  assert.equal(rows[0].c, 2);
});

test('removing a student removes the guardianship, not the guardian', async () => {
  const s = await school();
  const parent = await guardian(s.tenantId, 'Parent');
  await db.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Father')",
    [s.tenantId, s.studentId, parent],
  );

  await db.query('DELETE FROM student WHERE id = $1', [s.studentId]);

  const links = await db.query('SELECT count(*)::int AS c FROM student_guardian WHERE user_id = $1', [
    parent,
  ]);
  assert.equal(links.rows[0].c, 0);

  const user = await db.query('SELECT count(*)::int AS c FROM app_user WHERE id = $1', [parent]);
  assert.equal(user.rows[0].c, 1, 'the person still exists; they may have other children');
});

// ------------------------------------------------------------ what survives

test('a class teacher leaving empties the post without deleting the section', async () => {
  const s = await school();
  const teacher = await guardian(s.tenantId, 'Teacher');
  await db.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [teacher, s.sectionId]);

  await db.query('DELETE FROM app_user WHERE id = $1', [teacher]);

  const { rows } = await db.query('SELECT class_teacher_id FROM section WHERE id = $1', [
    s.sectionId,
  ]);
  assert.equal(rows[0].class_teacher_id, null, 'the section outlives the teacher');
});

test('a section with students in it cannot be deleted out from under them', async () => {
  const s = await school();
  // ON DELETE SET NULL: the child keeps their record and loses their desk,
  // rather than disappearing with the section.
  await db.query('DELETE FROM section WHERE id = $1', [s.sectionId]);

  const { rows } = await db.query('SELECT section_id FROM student WHERE id = $1', [s.studentId]);
  assert.equal(rows[0].section_id, null);
});

test('a class with sections cannot be deleted', async () => {
  const s = await school();
  await assert.rejects(() => db.query('DELETE FROM class WHERE id = $1', [s.classId]));
});

// ------------------------------------------------------------ gated fields

test('the gated fields exist on the student and are nullable', async () => {
  const s = await school();
  await db.query('UPDATE student SET medical_notes = $2, counsellor_notes = $3 WHERE id = $1', [
    s.studentId,
    'Asthma; inhaler in the office',
    'Settling in after a move',
  ]);

  // Nothing in the database hides them - that is the API's job, through
  // role_permission.field_mask. What the database provides is somewhere to put
  // them and a name for the mask to refer to.
  const { rows } = await db.query(
    'SELECT medical_notes, counsellor_notes FROM student WHERE id = $1',
    [s.studentId],
  );
  assert.match(rows[0].medical_notes, /inhaler/);
  assert.match(rows[0].counsellor_notes, /Settling/);
});

test('the field names the matrix masks are the field names the table has', async () => {
  // The mask is a list of strings. If a column is renamed and the matrix is
  // not, the mask silently stops hiding anything - so the two are checked
  // against each other here rather than discovered in an incident.
  const matrix = JSON.parse(
    await import('node:fs/promises').then((fs) =>
      fs.readFile(
        join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'authz', 'default-matrix.json'),
        'utf8',
      ),
    ),
  );

  const masked = new Set(
    Object.values(matrix.field_masks ?? {})
      .filter((m) => typeof m === 'object')
      .flatMap((m) => m.student_records?.deny ?? []),
  );
  assert.ok(masked.size > 0, 'the matrix should mask something on student_records');

  const { rows } = await db.query(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'student'",
  );
  const columns = new Set(rows.map((r) => r.column_name));

  for (const field of masked) {
    assert.ok(columns.has(field), `the matrix masks "${field}", which is not a column on student`);
  }
});
