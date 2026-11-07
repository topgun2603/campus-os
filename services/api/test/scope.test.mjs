import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Row-level scope: whose rows, as opposed to which modules.
 *
 * The two questions fail differently on purpose - "you may not do this" is not
 * the same answer as "not for them" - so most of these tests are about someone
 * who has the permission and still cannot touch the row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_scope_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

let owner;
let db;
let scope;
let permissions;
let school;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  const dbMod = await import('../dist/database/index.js');
  const authzMod = await import('../dist/authz/index.js');
  db = new dbMod.DatabaseService();
  scope = new authzMod.ScopeService(db);
  permissions = new authzMod.PermissionService(db);

  school = await buildSchool();
});

test.after(async () => {
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/**
 * One school, two campuses, two sections at the first — enough to tell "my
 * section", "my campus" and "the school" apart, which a single-section fixture
 * cannot.
 */
async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('scope-school', 'Scope School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const branch = {};
  for (const code of ['MAIN', 'NORTH']) {
    const b = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    branch[code] = b.rows[0].id;
  }

  const user = async (name) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenantId, name, `${name.toLowerCase().replaceAll(' ', '.')}@scope.example`],
    );
    return rows[0].id;
  };

  const people = {
    teacherA: await user('Teacher A'),
    teacherB: await user('Teacher B'),
    principal: await user('Principal'),
    accounts: await user('Accounts'),
    parent: await user('Parent'),
  };

  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branch.MAIN],
  );
  const classId = c.rows[0].id;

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

  // A class at the other campus, so "whole branch" is distinguishable from
  // "whole school".
  const northClass = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branch.NORTH],
  );
  const northSection = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, northClass.rows[0].id],
  );

  const student = async (label, branchId, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $3, $4) RETURNING id`,
      [tenantId, branchId, label, sectionId],
    );
    return rows[0].id;
  };

  const students = {
    inA: await student('IN-A', branch.MAIN, section.A),
    inB: await student('IN-B', branch.MAIN, section.B),
    atNorth: await student('AT-NORTH', branch.NORTH, northSection.rows[0].id),
    unplaced: await student('UNPLACED', branch.MAIN, null),
  };

  // The parent's child is in section B - so their access cannot be explained
  // by any section or branch they were granted, only by guardianship.
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, students.inB, people.parent],
  );

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    class_teacher: await role('class_teacher'),
    principal: await role('principal'),
    accounts: await role('accounts'),
    parent: await role('parent'),
  };

  const grant = (userId, roleId, branchId, scopeJson) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branchId, scopeJson],
    );

  await grant(people.teacherA, roles.class_teacher, branch.MAIN, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branch.MAIN, { own_sections: true });
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branch.MAIN, null);
  await grant(people.parent, roles.parent, null, { own_children: true });

  for (const [roleKey, roleId] of Object.entries(roles)) {
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', $3)",
      [tenantId, roleId, roleKey === 'principal' ? 'W' : 'R'],
    );
  }

  return { tenantId, branch, section, people, students, roles, classId };
}

const reach = (userId, studentId) =>
  scope.canReachStudent(school.tenantId, userId, studentId);

// ------------------------------------------------------------ own sections

test('a class teacher reaches their own section and no other', async () => {
  assert.equal(await reach(school.people.teacherA, school.students.inA), true);

  // Same campus, same class, same permission on the module. Different section.
  assert.equal(
    await reach(school.people.teacherA, school.students.inB),
    false,
    'a branch-wide reading of the grant would let this through',
  );
});

test('the other class teacher is the mirror image', async () => {
  assert.equal(await reach(school.people.teacherB, school.students.inB), true);
  assert.equal(await reach(school.people.teacherB, school.students.inA), false);
});

test('a class teacher does not reach an unplaced student', async () => {
  // No section, so no section of theirs.
  assert.equal(await reach(school.people.teacherA, school.students.unplaced), false);
});

test('reassigning a section moves the reach with it', async () => {
  // {"own_sections": true} is resolved at question time, not written into the
  // grant - so a timetable change does not need every grant rewritten.
  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [
    school.people.teacherA,
    school.section.B,
  ]);
  assert.equal(await reach(school.people.teacherA, school.students.inB), true);

  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [
    school.people.teacherB,
    school.section.B,
  ]);
  assert.equal(await reach(school.people.teacherA, school.students.inB), false);
});

// ------------------------------------------------------------ branch and all

test('a branch grant reaches its campus and stops there', async () => {
  assert.equal(await reach(school.people.accounts, school.students.inA), true);
  assert.equal(await reach(school.people.accounts, school.students.inB), true);
  assert.equal(await reach(school.people.accounts, school.students.atNorth), false);
});

test('a grant with no branch reaches the school', async () => {
  for (const student of Object.values(school.students)) {
    assert.equal(await reach(school.people.principal, student), true);
  }
});

// ------------------------------------------------------------------ parents

test('a parent reaches their own child and nobody else', async () => {
  assert.equal(await reach(school.people.parent, school.students.inB), true);
  assert.equal(await reach(school.people.parent, school.students.inA), false);
  assert.equal(await reach(school.people.parent, school.students.atNorth), false);
});

test('guardianship is not a role and cannot be revoked by removing one', async () => {
  // The parent's role grants a module; their reach comes from guardianship.
  // Taking the role away should end the permission, not the relationship.
  await owner.query('DELETE FROM role_grant WHERE user_id = $1', [school.people.parent]);

  assert.equal(await reach(school.people.parent, school.students.inB), true);
  assert.equal(
    await permissions.isAllowed({
      tenantId: school.tenantId,
      userId: school.people.parent,
      module: 'student_records',
      level: 'R',
    }),
    false,
    'reach without permission is still no access - both have to agree',
  );

  // Restored with its scope. Putting it back unscoped would hand the parent the
  // whole school and quietly break every test that runs after this one.
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, scope)
     VALUES ($1, $2, $3, '{"own_children": true}'::jsonb)`,
    [school.tenantId, school.people.parent, school.roles.parent],
  );
});

// ----------------------------------------------------------------- nobody

test('somebody with no grants and no children reaches nothing', async () => {
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Nobody', 'nobody@scope.example') RETURNING id",
    [school.tenantId],
  );
  for (const student of Object.values(school.students)) {
    assert.equal(await reach(rows[0].id, student), false);
  }
});

test('an expired grant reaches nothing', async () => {
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Former', 'former@scope.example') RETURNING id",
    [school.tenantId],
  );
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, valid_from, valid_until)
     VALUES ($1, $2, $3, now() - interval '2 days', now() - interval '1 day')`,
    [school.tenantId, rows[0].id, school.roles.principal],
  );
  assert.equal(await reach(rows[0].id, school.students.inA), false);
});

// -------------------------------------------------------- the list filter

test('the filter narrows a list the same way the check narrows a row', async () => {
  // A list endpoint and a single-record endpoint disagreeing about who is
  // visible is how a roster shows a name that 404s when clicked.
  for (const [person, expected] of [
    [school.people.teacherA, ['IN-A']],
    [school.people.accounts, ['IN-A', 'IN-B', 'UNPLACED']],
    [school.people.parent, ['IN-B']],
    [school.people.principal, ['AT-NORTH', 'IN-A', 'IN-B', 'UNPLACED']],
  ]) {
    const s = await scope.studentScope(school.tenantId, person);
    const filter = scope.studentFilter(s, person, 'student');

    const rows = await db.withTenant(school.tenantId, async (client) => {
      const result = await client.query(
        `SELECT admission_no FROM student WHERE ${filter.sql} ORDER BY admission_no`,
        filter.params,
      );
      return result.rows.map((r) => r.admission_no);
    });

    assert.deepEqual(rows, expected);
  }
});

test('a scope reaching nobody filters to nothing, not to everything', async () => {
  // An empty set of clauses joined with OR is an empty WHERE, which is TRUE.
  // That mistake hands over the school.
  const empty = {
    everyone: false,
    branchIds: [],
    sectionIds: [],
    guardianOf: false,
    ownRecord: false,
  };
  assert.equal(scope.studentFilter(empty, randomUUID()).sql, 'FALSE');
});

// ------------------------------------------------------------ scope shape

test('a misspelled scope key is refused rather than ignored', async () => {
  // Scope only narrows, so an ignored key silently widens: {"own_section"} -
  // singular - would leave a class teacher reaching their whole campus.
  await assert.rejects(
    () =>
      owner.query(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, scope)
         VALUES ($1, $2, $3, '{"own_section": true}'::jsonb)`,
        [school.tenantId, school.people.teacherA, school.roles.principal],
      ),
    (e) => e.constraint === 'role_grant_scope_shape',
  );
});

test('an empty scope object is refused', async () => {
  await assert.rejects(
    () =>
      owner.query(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, scope)
         VALUES ($1, $2, $3, '{}'::jsonb)`,
        [school.tenantId, school.people.teacherA, school.roles.principal],
      ),
    (e) => e.constraint === 'role_grant_scope_shape',
  );
});

// ------------------------------------------------------- where a student goes

/**
 * canPlace: the roster's rule, asked of a student who is not there yet.
 * Admitting, importing and moving all go through it. S1-API-25.
 */
const place = (userId, where) => scope.canPlace(school.tenantId, userId, where);

const northSection = async () =>
  (
    await owner.query(
      'SELECT sec.id FROM section sec JOIN class c ON c.id = sec.class_id WHERE c.branch_id = $1',
      [school.branch.NORTH],
    )
  ).rows[0].id;

test('a class teacher places a student in their own section and nowhere else', async () => {
  const teacher = school.people.teacherA;
  assert.equal(await place(teacher, { sectionId: school.section.A }), true);
  assert.equal(await place(teacher, { sectionId: school.section.B }), false, 'the next room');
  assert.equal(await place(teacher, { sectionId: await northSection() }), false);
  // Unplaced at their own campus is outside their own reach afterwards, so
  // it is outside it now.
  assert.equal(await place(teacher, { branchId: school.branch.MAIN }), false);
});

test('a branch grant places anywhere on its campus, unplaced included, and stops there', async () => {
  const accounts = school.people.accounts;
  assert.equal(await place(accounts, { sectionId: school.section.A }), true);
  assert.equal(await place(accounts, { sectionId: school.section.B }), true);
  assert.equal(await place(accounts, { branchId: school.branch.MAIN }), true);
  assert.equal(await place(accounts, { sectionId: await northSection() }), false);
  assert.equal(await place(accounts, { branchId: school.branch.NORTH }), false);
});

test('a principal places anywhere in the school, and nowhere that does not exist', async () => {
  const principal = school.people.principal;
  for (const where of [
    { sectionId: school.section.A },
    { sectionId: await northSection() },
    { branchId: school.branch.NORTH },
  ]) {
    assert.equal(await place(principal, where), true);
  }
  // A section or campus that names nothing is outside everyone's reach - the
  // same answer as another section, so it cannot be used to ask what exists.
  assert.equal(await place(principal, { sectionId: randomUUID() }), false);
  assert.equal(await place(principal, { branchId: randomUUID() }), false);
  assert.equal(await place(principal, {}), false, 'and a place that names nothing at all');
});

test('being a parent reaches a child, not the room they sit in', async () => {
  // The parent's child is in section B. That is no grant over section B.
  assert.equal(await place(school.people.parent, { sectionId: school.section.B }), false);
});

test('another school’s section is not a place this school can put anyone', async () => {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('scope-elsewhere', 'Elsewhere') RETURNING id",
  );
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [t.rows[0].id],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [t.rows[0].id, b.rows[0].id],
  );
  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [t.rows[0].id, c.rows[0].id],
  );
  assert.equal(await place(school.people.principal, { sectionId: s.rows[0].id }), false);
  assert.equal(await place(school.people.principal, { branchId: b.rows[0].id }), false);
});

test('placing agrees with reaching, for every person and every student', async () => {
  // Admitting a child somewhere and then finding them on the roster must be
  // one rule. Guardianship aside, which reaches a child and not a place.
  const { rows } = await owner.query(
    'SELECT id, branch_id, section_id FROM student WHERE tenant_id = $1',
    [school.tenantId],
  );
  for (const person of [school.people.teacherA, school.people.accounts, school.people.principal]) {
    for (const student of rows) {
      const where = student.section_id
        ? { sectionId: student.section_id }
        : { branchId: student.branch_id };
      assert.equal(
        await place(person, where),
        await reach(person, student.id),
        `${person} and ${student.id}`,
      );
    }
  }
});

// ------------------------------------------------------------------- staff

/**
 * Staff at both campuses, one of them the class teacher's own record, with a
 * leave request and a payroll run, so every staff row kind has a row on each
 * side of a campus line.
 */
async function staffRows() {
  if (school.staff) return school.staff;
  const { tenantId, branch, people } = school;
  const staff = async (no, branchId, userId = null) =>
    (
      await owner.query(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id)
         VALUES ($1, $2, $3, $3, DATE '2020-06-01', $4) RETURNING id`,
        [tenantId, branchId, no, userId],
      )
    ).rows[0].id;
  const main = await staff('S-MAIN', branch.MAIN);
  const north = await staff('S-NORTH', branch.NORTH);
  const teacherSelf = await staff('S-TEACHER-A', branch.MAIN, people.teacherA);

  const type = await owner.query(
    "INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual') RETURNING id",
    [tenantId],
  );
  const leave = async (staffId) =>
    (
      await owner.query(
        `INSERT INTO leave_request (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days)
         VALUES ($1, $2, $3, DATE '2026-05-04', DATE '2026-05-04', 1) RETURNING id`,
        [tenantId, staffId, type.rows[0].id],
      )
    ).rows[0].id;
  const run = async (branchId) =>
    (
      await owner.query(
        `INSERT INTO payroll_run (tenant_id, branch_id, period) VALUES ($1, $2, DATE '2026-04-01')
         RETURNING id`,
        [tenantId, branchId],
      )
    ).rows[0].id;

  school.staff = {
    teacherSelf,
    rows: [
      ['staff', main, branch.MAIN],
      ['staff', north, branch.NORTH],
      ['staff', teacherSelf, branch.MAIN],
      ['leave_request', await leave(main), branch.MAIN],
      ['leave_request', await leave(north), branch.NORTH],
      ['payroll_run', await run(branch.MAIN), branch.MAIN],
      ['payroll_run', await run(branch.NORTH), branch.NORTH],
    ],
  };
  return school.staff;
}

const reachStaff = (userId, kind, id) => scope.canReachStaff(school.tenantId, userId, kind, id);

test('staff are reached by campus: a branch grant its own campus, a school grant all', async () => {
  const { rows } = await staffRows();
  const { accounts, principal } = school.people;
  for (const [kind, id, branchId] of rows) {
    assert.equal(await reachStaff(principal, kind, id), true, `principal, ${kind}`);
    assert.equal(
      await reachStaff(accounts, kind, id),
      branchId === school.branch.MAIN,
      `accounts (MAIN), ${kind} at ${branchId === school.branch.MAIN ? 'MAIN' : 'NORTH'}`,
    );
  }
  assert.deepEqual(await scope.staffScope(school.tenantId, accounts), {
    everyone: false,
    branchIds: [school.branch.MAIN],
  });
});

test('a grant narrowed to sections or children reaches no staff, not even its own record', async () => {
  const { rows, teacherSelf } = await staffRows();
  for (const person of [school.people.teacherA, school.people.parent]) {
    assert.deepEqual(await scope.staffScope(school.tenantId, person), {
      everyone: false,
      branchIds: [],
    });
    for (const [kind, id] of rows) {
      assert.equal(await reachStaff(person, kind, id), false, `${kind} ${id}`);
    }
  }
  // Named outright: the class teacher's own staff record is not theirs to
  // reach through payroll, or they could set their own pay.
  assert.equal(await reachStaff(school.people.teacherA, 'staff', teacherSelf), false);
});

test('a staff row id that names nothing is out of everyone’s reach, of every kind', async () => {
  for (const kind of ['staff', 'leave_request', 'payroll_run']) {
    assert.equal(await reachStaff(school.people.principal, kind, randomUUID()), false, kind);
  }
});

test('the guard and the staff lists agree, for every person and every staff row', async () => {
  // The guard walks one id back to its campus; the lists filter by
  // staffScope. A row the guard lets somebody open must be one their list
  // shows them, and the other way round.
  const { staffWithin } = await import('../dist/authz/index.js');
  const { rows } = await staffRows();
  for (const person of Object.values(school.people)) {
    const within = await scope.staffScope(school.tenantId, person);
    for (const [kind, id, branchId] of rows) {
      assert.equal(await reachStaff(person, kind, id), staffWithin(within, branchId), `${kind} ${id}`);
    }
  }
});
