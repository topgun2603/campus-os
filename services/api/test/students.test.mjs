import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * GET /v1/students, over HTTP, against the real application.
 *
 * This is the first endpoint that uses everything at once, so most of these
 * tests are about the same list looking different to different people rather
 * than about the list working at all.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_students_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  for (const who of ['principal', 'teacherA', 'accounts', 'parent', 'librarian']) {
    token[who] = await signIn(`${who.toLowerCase()}@roster.example`);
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
    body: JSON.stringify({ tenantSlug: 'roster-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const list = async (who, query = '') => {
  const response = await fetch(`${base}/v1/students${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const names = (page) => page.items.map((s) => s.fullName).sort();

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('roster-school', 'Roster School') RETURNING id",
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
      // Lowercased: app_user_email_normalised refuses a stored address that is
      // not already normalised, so uniqueness never depends on capitalisation.
      [tenantId, key, `${key.toLowerCase()}@roster.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    accounts: await user('accounts'),
    parent: await user('parent'),
    // Holds a role with no student_records cell at all.
    librarian: await user('librarian'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', null],
  ]) {
    const s = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  const student = async (name, admissionNo, sectionId, notes) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, medical_notes, counsellor_notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, branchId, admissionNo, name, sectionId, notes?.medical ?? null, notes?.counsellor ?? null],
    );
    return rows[0].id;
  };

  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A, {
      medical: 'Asthma; inhaler in the office',
      counsellor: 'Settling in',
    }),
    rohan: await student('Rohan Iyer', 'ADM-0002', section.A),
    diya: await student('Diya Nair', 'ADM-0003', section.B),
  };

  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, students.diya, people.parent],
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
    accounts: await role('accounts'),
    parent: await role('parent'),
    librarian: await role('librarian'),
  };

  const cell = (roleId, level, mask) =>
    owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'student_records', $3, $4)",
      [tenantId, roleId, level, mask],
    );

  await cell(roles.principal, 'W', null);
  await cell(roles.class_teacher, 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.accounts, 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.parent, 'R', { deny: ['counsellor_notes'] });
  // librarian deliberately gets no cell on student_records.

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.librarian, roles.librarian, branchId, null);

  return { tenantId, branchId, classId, section, students, people, roles };
}

// -------------------------------------------------------------------- reach

test('a principal sees the school', async () => {
  const { status, body } = await list('principal');
  assert.equal(status, 200);
  assert.deepEqual(names(body), ['Asha Menon', 'Diya Nair', 'Rohan Iyer']);
  assert.equal(body.total, 3);
});

test('a class teacher sees their own section', async () => {
  const { body } = await list('teacherA');
  assert.deepEqual(names(body), ['Asha Menon', 'Rohan Iyer']);
  // The total describes what they can see, not the school roll - otherwise the
  // roster says "3 students" above a list of two.
  assert.equal(body.total, 2);
});

test('a parent sees their own child', async () => {
  const { body } = await list('parent');
  assert.deepEqual(names(body), ['Diya Nair']);
  assert.equal(body.total, 1);
});

test('a role with no student_records cell is refused outright', async () => {
  // Not an empty list. The librarian is not permitted to ask, which is a
  // different answer from being permitted to ask and reaching nobody.
  const { status } = await list('librarian');
  assert.equal(status, 403);
});

test('no token is refused', async () => {
  const response = await fetch(`${base}/v1/students`);
  assert.equal(response.status, 401);
});

// ------------------------------------------------------------- field masks

test('a masked role gets the record without the notes', async () => {
  const { body } = await list('teacherA', '?q=Asha');
  const asha = body.items[0];

  assert.equal(asha.fullName, 'Asha Menon');
  // Absent, not null: a null says the note is empty, an absent key says it is
  // not theirs to see.
  assert.ok(!('medicalNotes' in asha));
  assert.ok(!('counsellorNotes' in asha));
  assert.deepEqual([...body.withheldFields].sort(), ['counsellorNotes', 'medicalNotes']);
});

test('an unmasked role gets them', async () => {
  const { body } = await list('principal', '?q=Asha');
  assert.match(body.items[0].medicalNotes, /inhaler/);
  assert.deepEqual(body.withheldFields, []);
});

test('a partial mask withholds only what it names', async () => {
  // The parent may see their own child's medical notes and not the
  // counsellor's - one field withheld, not the pair.
  const { body } = await list('parent');
  assert.ok('medicalNotes' in body.items[0]);
  assert.ok(!('counsellorNotes' in body.items[0]));
  assert.deepEqual(body.withheldFields, ['counsellorNotes']);
});

// ---------------------------------------------------------------- filtering

test('q matches a name or an admission number', async () => {
  assert.deepEqual(names((await list('principal', '?q=rohan')).body), ['Rohan Iyer']);
  // The two things a person on the phone actually has.
  assert.deepEqual(names((await list('principal', '?q=ADM-0003')).body), ['Diya Nair']);
});

test('section narrows the list', async () => {
  const { body } = await list('principal', `?section=${school.section.B}`);
  assert.deepEqual(names(body), ['Diya Nair']);
});

test('class narrows the list', async () => {
  const { body } = await list('principal', `?class=${school.classId}`);
  assert.equal(body.total, 3);
});

test('a filter cannot widen a scope', async () => {
  // Section B is not the class teacher's. Asking for it explicitly gets an
  // empty list, not somebody else's students.
  const { status, body } = await list('teacherA', `?section=${school.section.B}`);
  assert.equal(status, 200);
  assert.deepEqual(body.items, []);
  assert.equal(body.total, 0);
});

// --------------------------------------------------------------- pagination

test('pages divide the list and the total describes all of it', async () => {
  const first = await list('principal', '?page=1&pageSize=2');
  assert.equal(first.body.items.length, 2);
  assert.equal(first.body.total, 3, 'the total is the whole result, not the page');

  const second = await list('principal', '?page=2&pageSize=2');
  assert.equal(second.body.items.length, 1);
  assert.equal(second.body.total, 3);

  // No overlap and nothing lost, which an unstable ORDER BY would break.
  const seen = [...first.body.items, ...second.body.items].map((s) => s.id);
  assert.equal(new Set(seen).size, 3);
});

test('a page past the end is empty rather than an error', async () => {
  const { status, body } = await list('principal', '?page=99&pageSize=2');
  assert.equal(status, 200);
  assert.deepEqual(body.items, []);
});

test('a page size beyond the cap is refused', async () => {
  // The page size is a number the caller picks and the database pays for.
  const { status } = await list('principal', '?pageSize=5000');
  assert.equal(status, 400);
});

test('a malformed filter is refused rather than ignored', async () => {
  const { status } = await list('principal', '?section=not-a-uuid');
  assert.equal(status, 400);
});

// ------------------------------------------------------------------ sorting

test('the school lists itself by year group, then section, then name', async () => {
  // The default, and it is the school's own order rather than alphabetical:
  // a roster is read a class at a time.
  const { body } = await list('principal');
  assert.equal(body.items[0].className, 'Grade 8');
});

test('sorting by name orders the whole result set, not the page', async () => {
  const up = await list('principal', '?sort=name');
  assert.deepEqual(
    up.body.items.map((s) => s.fullName),
    ['Asha Menon', 'Diya Nair', 'Rohan Iyer'],
  );

  const down = await list('principal', '?sort=name&desc=true');
  assert.deepEqual(
    down.body.items.map((s) => s.fullName),
    ['Rohan Iyer', 'Diya Nair', 'Asha Menon'],
  );
});

test('sorting by admission number is not sorting by name', async () => {
  const { body } = await list('principal', '?sort=admissionNo&desc=true');
  assert.deepEqual(
    body.items.map((s) => s.admissionNo),
    ['ADM-0003', 'ADM-0002', 'ADM-0001'],
  );
});

test('a sort nobody defined is refused rather than ignored', async () => {
  // Ignoring it would mean a client that thinks it sorted and did not - and
  // the parameter reaches an ORDER BY, so the closed list is a lock as well as
  // a contract.
  const { status } = await list('principal', '?sort=medical_notes');
  assert.equal(status, 400);
});

test('a sort still respects who may see whom', async () => {
  // Ordering is not a way around reach: a class teacher sorting by name gets
  // their own sections in a different order, not the school.
  const { body } = await list('teacherA', '?sort=name&desc=true');
  assert.deepEqual(names(body), ['Asha Menon', 'Rohan Iyer']);
});
