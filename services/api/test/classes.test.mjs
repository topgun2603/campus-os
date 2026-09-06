import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * GET /v1/classes, over HTTP.
 *
 * The endpoint exists so a filter chip has something to be made of, so what
 * these tests check is mostly that the chips a person is offered are chips
 * that open onto something. A chip that opens an empty list reads as a broken
 * screen rather than as a permission.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_classes_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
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

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'parent', 'librarian']) {
    token[who] = await signIn(`${who.toLowerCase()}@chips.example`);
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
    body: JSON.stringify({ tenantSlug: 'chips-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const list = async (who, query = '') => {
  const response = await fetch(`${base}/v1/classes${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

/** Every chip a person would be offered, as labels. */
const chips = (body) => body.items.flatMap((c) => c.sections.map((s) => s.label)).sort();

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('chips-school', 'Chips School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const klass = async (name, ordinal, year) => {
    const { rows } = await owner.query(
      'INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [tenantId, branchId, year, name, ordinal],
    );
    return rows[0].id;
  };
  // Grade 10 and Grade 2, deliberately: they are the pair that sorts wrongly
  // as text, which is what class.ordinal exists for.
  const classes = {
    two: await klass('Grade 2', 2, '2026-27'),
    ten: await klass('Grade 10', 10, '2026-27'),
    lastYear: await klass('Grade 9', 9, '2025-26'),
  };

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@chips.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    parent: await user('parent'),
    librarian: await user('librarian'),
  };

  const section = async (classId, name, teacher) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, name, teacher],
    );
    return rows[0].id;
  };
  const sections = {
    twoA: await section(classes.two, 'A', people.teacherA),
    twoB: await section(classes.two, 'B', null),
    tenA: await section(classes.ten, 'A', null),
    // Nobody in it. A section with no reachable student must not become a chip.
    tenB: await section(classes.ten, 'B', null),
    lastYearA: await section(classes.lastYear, 'A', null),
  };

  let n = 0;
  const student = async (name, sectionId, status = 'enrolled') => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenantId, branchId, `ADM-${n}`, name, sectionId, status],
    );
    return rows[0].id;
  };

  const students = {
    asha: await student('Asha Menon', sections.twoA),
    rohan: await student('Rohan Iyer', sections.twoA),
    diya: await student('Diya Nair', sections.twoB),
    vikram: await student('Vikram Rao', sections.tenA),
    // Left the school. A chip counting leavers promises children who are gone.
    gone: await student('Old Boy', sections.tenA, 'alumni'),
    lastYear: await student('Past Pupil', sections.lastYearA),
  };

  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, students.vikram, people.parent],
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
    librarian: await role('librarian'),
  };

  const cell = (roleId, level) =>
    owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'student_records', $3, NULL)",
      [tenantId, roleId, level],
    );
  await cell(roles.principal, 'W');
  await cell(roles.class_teacher, 'R');
  await cell(roles.parent, 'R');
  // librarian gets no cell on student_records at all.

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.librarian, roles.librarian, branchId, null);


}

// -------------------------------------------------------------------- reach

test('a principal is offered every section with somebody in it', async () => {
  const { status, body } = await list('principal');
  assert.equal(status, 200);
  assert.deepEqual(chips(body), ['Grade 10 A', 'Grade 2 A', 'Grade 2 B', 'Grade 9 A']);
});

test('a section nobody is in is not offered', async () => {
  // Grade 10 B exists and is empty. A chip for it opens an empty list, which
  // reads as a broken screen.
  const { body } = await list('principal');
  assert.ok(!chips(body).includes('Grade 10 B'));
});

test('a class teacher is offered their own sections and no others', async () => {
  const { body } = await list('teacherA');
  assert.deepEqual(chips(body), ['Grade 2 A']);
});

test('a parent is offered the class their child sits in', async () => {
  // Not every class in the school, and not none: a parent switching between
  // children needs the chip, and must not be handed the school.
  const { body } = await list('parent');
  assert.deepEqual(chips(body), ['Grade 10 A']);
});

test('somebody with no student records permission is refused', async () => {
  const { status } = await list('librarian');
  assert.equal(status, 403);
});

test('an unauthenticated request is refused', async () => {
  const { status } = await list(null);
  assert.equal(status, 401);
});

// -------------------------------------------------------------------- shape

test('the count is of the students this person reaches', async () => {
  // A chip promising forty and opening onto four is worse than no chip.
  const principal = await list('principal');
  const twoA = principal.body.items
    .flatMap((c) => c.sections)
    .find((s) => s.label === 'Grade 2 A');
  assert.equal(twoA.studentCount, 2);

  const teacher = await list('teacherA');
  assert.equal(teacher.body.items[0].sections[0].studentCount, 2);
});

test('a student who has left is not counted', async () => {
  // Grade 10 A holds one enrolled student and one alumnus.
  const { body } = await list('principal');
  const tenA = body.items.flatMap((c) => c.sections).find((s) => s.label === 'Grade 10 A');
  assert.equal(tenA.studentCount, 1);
});

test('classes come back in the order a school lists them', async () => {
  // Grade 10 sorts before Grade 2 as text, which is what ordinal exists for.
  const { body } = await list('principal');
  const thisYear = body.items.filter((c) => c.academicYear === '2026-27');
  assert.deepEqual(
    thisYear.map((c) => c.name),
    ['Grade 2', 'Grade 10'],
  );
});

test('the newest year comes first', async () => {
  const { body } = await list('principal');
  assert.equal(body.items[0].academicYear, '2026-27');
  assert.equal(body.items.at(-1).academicYear, '2025-26');
});

test('a year can be asked for on its own', async () => {
  const { body } = await list('principal', '?academicYear=2025-26');
  assert.deepEqual(chips(body), ['Grade 9 A']);
});

test('sections are grouped under their class rather than repeated', async () => {
  const { body } = await list('principal');
  const grade2 = body.items.find((c) => c.name === 'Grade 2');
  assert.equal(grade2.sections.length, 2);
  assert.equal(body.items.filter((c) => c.name === 'Grade 2').length, 1);
});

test('the label is the school’s own words, joined', async () => {
  // Not an abbreviation invented here: two names for one section is how a
  // school ends up unsure which list it is looking at.
  const { body } = await list('principal');
  const section = body.items.find((c) => c.name === 'Grade 2').sections[0];
  assert.equal(section.label, `Grade 2 ${section.name}`);
});
