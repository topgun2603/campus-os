import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_students_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
let storageDir;
const saved = {};
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  /*
   * A disk of its own, removed afterwards.
   *
   * Photographs are real bytes, and without this they land in
   * services/api/.storage - inside the repository, outliving the run, and
   * mixed in with whatever the developer's own server wrote there.
   * UPLOADS_BUCKET is cleared for the same reason in the other direction: this
   * file is about reach, not about S3, and must never write to a real bucket.
   */
  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-students-'));
  for (const name of ['DATABASE_URL', 'NODE_ENV', 'STORAGE_DIR', 'UPLOADS_BUCKET']) {
    saved[name] = process.env[name];
  }
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  school = await buildSchool();
  rival = await buildRival();
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'teacherB', 'accounts', 'parent', 'librarian', 'deputy']) {
    token[who] = await signIn(`${who.toLowerCase()}@roster.example`);
  }
  token.rival = await signIn('principal@rival.example', 'photo-rival');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug = 'roster-school') {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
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
    // Section B's class teacher, and allowed to write records - so the only
    // thing that can stop them writing section A's is reach.
    teacherB: await user('teacherB'),
    accounts: await user('accounts'),
    parent: await user('parent'),
    // Holds a role with no student_records cell at all.
    librarian: await user('librarian'),
    // W, but masked. The only combination that can prove a write to a field
    // you cannot read is refused - a read-only role never reaches the check,
    // because the guard turns it away at the door.
    deputy: await user('deputy'),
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
    form_tutor: await role('form_tutor'),
    accounts: await role('accounts'),
    parent: await role('parent'),
    librarian: await role('librarian'),
    deputy: await role('deputy'),
  };

  const cell = (roleId, level, mask) =>
    owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'student_records', $3, $4)",
      [tenantId, roleId, level, mask],
    );

  await cell(roles.principal, 'W', null);
  await cell(roles.class_teacher, 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.form_tutor, 'W', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.accounts, 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.parent, 'R', { deny: ['counsellor_notes'] });
  await cell(roles.deputy, 'W', { deny: ['medical_notes'] });
  // librarian deliberately gets no cell on student_records.

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.form_tutor, branchId, { own_sections: true });
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.librarian, roles.librarian, branchId, null);
  await grant(people.deputy, roles.deputy, null, null);

  return { tenantId, branchId, classId, section, students, people, roles };
}

/**
 * A second school: one principal and one student, whose photograph the
 * cross-school test uploads through the API like any school would.
 *
 * Built with the fixture rather than borrowed from whichever earlier test
 * happened to insert another tenant, so the cross-school test cannot find
 * nobody to ask about and pass by default.
 */
async function buildRival() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('photo-rival', 'Photo Rival') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'RIV-0001', 'Their Child') RETURNING id`,
    [tenantId, branchId],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const u = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'Their Principal', 'principal@rival.example', 'active') RETURNING id`,
    [tenantId],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'principal') RETURNING id",
    [tenantId],
  );
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', 'W')",
    [tenantId, r.rows[0].id],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    u.rows[0].id,
    r.rows[0].id,
  ]);

  return { tenantId, branchId, student: s.rows[0].id };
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



// ------------------------------------------------------------------- writing

const send = async (who, method, path, body) => {
  const response = await fetch(`${base}/v1/students${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const auditFor = async (entityId) => {
  const { rows } = await owner.query(
    'SELECT action, actor_label, before, after FROM audit_event WHERE entity_id = $1 ORDER BY occurred_at',
    [entityId],
  );
  return rows;
};

test('a principal admits a student directly', async () => {
  const { status, body } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'ADM-0100',
    fullName: 'Kavya Rao',
    dateOfBirth: '2014-06-12',
    sectionId: school.section.A,
  });

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.fullName, 'Kavya Rao');
  assert.equal(body.admissionNo, 'ADM-0100');
  // Defaulted by the column, not by the API: a new student is enrolled.
  assert.equal(body.status, 'enrolled');
  assert.equal(body.className, 'Grade 8');

  const events = await auditFor(body.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'student.created');
});

test('the admission number is unique within a school', async () => {
  const { status, body } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'ADM-0001',
    fullName: 'Somebody Else',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already in use/);
});

test('a section that is not this school\'s is refused, not silently ignored', async () => {
  // 403, the guard's answer for a place outside reach - and a section that
  // names nothing is outside everyone's, a principal's included. (Until
  // S1-API-25 this was the foreign key's 422.)
  const before = await rollCount();
  const { status } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'ADM-0101',
    fullName: 'Nobody Placed',
    sectionId: randomUUID(),
  });
  assert.equal(status, 403);
  assert.equal(await rollCount(), before);
});

test('an amendment leaves absent fields alone', async () => {
  const before = await send('principal', 'GET', `/${school.students.asha}`);
  assert.equal(before.body.medicalNotes, 'Asthma; inhaler in the office');

  const { status, body } = await send('principal', 'PATCH', `/${school.students.asha}`, {
    fullName: 'Asha Menon-Iyer',
  });

  assert.equal(status, 200);
  assert.equal(body.fullName, 'Asha Menon-Iyer');
  // The note was not in the request and must still be there. A PATCH that
  // blanked what it was not told about is how a medical record disappears.
  assert.equal(body.medicalNotes, 'Asthma; inhaler in the office');
});

test('a student who leaves changes status rather than being deleted', async () => {
  const { status, body } = await send('principal', 'PATCH', `/${school.students.rohan}`, {
    status: 'withdrawn',
  });
  assert.equal(status, 200);
  assert.equal(body.status, 'withdrawn');

  const events = await auditFor(school.students.rohan);
  const last = events[events.length - 1];
  assert.equal(last.action, 'student.status_changed');
  assert.equal(last.before.status, 'enrolled');
  assert.equal(last.after.status, 'withdrawn');

  // Still on the roll, still readable. The record outlives the enrolment.
  const after = await send('principal', 'GET', `/${school.students.rohan}`);
  assert.equal(after.status, 200);
});

test('a status the constraint does not know is refused', async () => {
  const { status } = await send('principal', 'PATCH', `/${school.students.diya}`, {
    status: 'expelled',
  });
  // Refused by the DTO before it reaches the database.
  assert.equal(status, 400);
});

// ------------------------------------------------- writing what you cannot see

test('a masked role may not write the field its mask hides', async () => {
  const { status, body } = await send('deputy', 'PATCH', `/${school.students.diya}`, {
    medicalNotes: 'Something a deputy should not be able to set',
  });

  assert.equal(status, 403);
  assert.match(body.message, /medicalNotes/);

  // And the value is untouched, which is the point of refusing rather than
  // dropping: nothing was written and the caller was told so.
  const seen = await owner.query('SELECT medical_notes FROM student WHERE id = $1', [
    school.students.diya,
  ]);
  assert.equal(seen.rows[0].medical_notes, null);
});

test('the same role may write the fields its mask does not hide', async () => {
  const { status, body } = await send('deputy', 'PATCH', `/${school.students.diya}`, {
    fullName: 'Diya Nair-Pillai',
    counsellorNotes: 'Deputy may write this one',
  });
  assert.equal(status, 200);
  assert.equal(body.fullName, 'Diya Nair-Pillai');
  assert.equal(body.counsellorNotes, 'Deputy may write this one');
  // Read back masked: written, and still not visible to the writer.
  assert.ok(!('medicalNotes' in body));
  assert.deepEqual(body.withheldFields, ['medicalNotes']);
});

test('a masked role may not create with the field either', async () => {
  const { status } = await send('deputy', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'ADM-0102',
    fullName: 'Created With A Note',
    medicalNotes: 'Should be refused on the way in',
  });
  assert.equal(status, 403);
});

test('the audit trail names the changed note without copying it', async () => {
  const { body } = await send('principal', 'PATCH', `/${school.students.asha}`, {
    medicalNotes: 'Asthma; inhaler in the bag',
  });
  assert.equal(body.medicalNotes, 'Asthma; inhaler in the bag');

  const events = await auditFor(school.students.asha);
  const last = events[events.length - 1];
  assert.equal(last.after.medicalNotes, 'changed');
  // An audit row is read by more people than the record is.
  assert.ok(!JSON.stringify(last).includes('inhaler'));
});

// ------------------------------------------------------------------ refusals

test('a read-only role cannot write', async () => {
  const { status } = await send('teacherA', 'PATCH', `/${school.students.asha}`, {
    fullName: 'Renamed By A Teacher',
  });
  assert.equal(status, 403);
});

test('a parent cannot write their own child', async () => {
  const { status } = await send('parent', 'PATCH', `/${school.students.diya}`, {
    fullName: 'Renamed By A Parent',
  });
  assert.equal(status, 403);
});

test('an unauthenticated write is refused', async () => {
  const { status } = await send(null, 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'ADM-0103',
    fullName: 'Nobody At All',
  });
  assert.equal(status, 401);
});

test("another school's student is not there to amend", async () => {
  // A real row, in a real other tenant, with a real id. Row level security
  // makes it absent for this caller, so the guard's reach check finds nobody
  // and answers 403 - exactly as it answers an id that names nobody at all,
  // so the answer confirms nothing about whether the child exists anywhere.
  // (Until S1-API-25 this was the service's 404, from row level security.)
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id",
  );
  const otherTenant = other.rows[0].id;
  const otherBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [otherTenant],
  );
  const theirs = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-9999', 'Not Ours') RETURNING id`,
    [otherTenant, otherBranch.rows[0].id],
  );
  const id = theirs.rows[0].id;

  const read = await send('principal', 'GET', `/${id}`);
  assert.equal(read.status, 403);
  assert.deepEqual((await send('principal', 'GET', `/${randomUUID()}`)).body, read.body);
  const write = await send('principal', 'PATCH', `/${id}`, { fullName: 'Taken' });
  assert.equal(write.status, 403);
  assert.deepEqual(
    (await send('principal', 'PATCH', `/${randomUUID()}`, { fullName: 'Taken' })).body,
    write.body,
  );

  // And untouched.
  const after = await owner.query('SELECT full_name FROM student WHERE id = $1', [id]);
  assert.equal(after.rows[0].full_name, 'Not Ours');
});

test('an id that is not a uuid is a 400, not a 500', async () => {
  const { status } = await send('principal', 'GET', '/not-a-uuid');
  assert.equal(status, 400);
});

// ------------------------------------------------- reach, for the record

/**
 * The record behind the roster is reached the way the roster is. S1-API-25.
 *
 * Section A is teacherA's (read only); section B is teacherB's (read and
 * write). Asha and Rohan sit in A, Diya in B. A principal reaches all three.
 * Every refusal is compared with the answer for an id that names nobody, so
 * none of them can be used to ask whether a child exists.
 */

/** Every audit row in the database, asked of the owner so no filter flatters it. */
const auditCount = async () =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event')).rows[0].n;

const studentRow = async (id) =>
  (
    await owner.query(
      'SELECT full_name, section_id, status, updated_at FROM student WHERE id = $1',
      [id],
    )
  ).rows[0];

test('a class teacher cannot open the record of a child outside their sections', async () => {
  // Diya is real and readable - the principal opens her first - so the
  // refusal below can only mean "not yours".
  assert.equal((await send('principal', 'GET', `/${school.students.diya}`)).status, 200);

  const theirs = await send('teacherA', 'GET', `/${school.students.diya}`);
  assert.equal(theirs.status, 403, 'the list does not show her, and nor does her id');
  assert.ok(!JSON.stringify(theirs.body).includes('Diya'), 'and not a word of her record');

  const nobody = await send('teacherA', 'GET', `/${randomUUID()}`);
  const elsewhere = await send('teacherA', 'GET', `/${rival.student}`);
  assert.deepEqual(nobody, theirs, 'answered as an id that names nobody');
  assert.deepEqual(elsewhere, theirs, 'and as a child at another school');
});

test('the same class teacher still opens their own section’s records', async () => {
  const { status, body } = await send('teacherA', 'GET', `/${school.students.asha}`);
  assert.equal(status, 200);
  assert.equal(body.id, school.students.asha);
  // Still masked: reach decides whose record, the mask decides which fields.
  assert.ok(!('medicalNotes' in body));

  // And a parent, their own child's and nobody else's.
  assert.equal((await send('parent', 'GET', `/${school.students.diya}`)).status, 200);
  assert.equal((await send('parent', 'GET', `/${school.students.asha}`)).status, 403);
});

test('a class teacher cannot read where a child outside their sections came from', async () => {
  const applicationId = await admitted(school.students.diya, { reference: 'APP-REACH-01' });
  try {
    const principal = await admissionOf(school.students.diya);
    assert.equal(principal.status, 200);
    assert.equal(principal.body.reference, 'APP-REACH-01', 'there is an application to find');

    const theirs = await admissionOf(school.students.diya, 'teacherA');
    assert.equal(theirs.status, 403);
    assert.ok(!JSON.stringify(theirs.body).includes('APP-REACH-01'));
    assert.deepEqual(await admissionOf(randomUUID(), 'teacherA'), theirs);

    // Their own section's child, the same teacher, the same route.
    assert.equal((await admissionOf(school.students.asha, 'teacherA')).status, 200);
  } finally {
    await owner.query('DELETE FROM admission_application WHERE id = $1', [applicationId]);
  }
});

test('a section-scoped writer cannot amend a child outside their sections', async () => {
  // teacherB may write records - and Asha is in section A.
  const before = await studentRow(school.students.asha);
  const trail = await auditCount();

  const { status, body } = await send('teacherB', 'PATCH', `/${school.students.asha}`, {
    fullName: 'Renamed From Next Door',
  });
  assert.equal(status, 403, 'write access to records is write access to your own students');

  assert.deepEqual(await studentRow(school.students.asha), before, 'nothing was written');
  assert.equal(await auditCount(), trail, 'and no audit row claims it was');
  assert.deepEqual(
    await send('teacherB', 'PATCH', `/${randomUUID()}`, { fullName: 'Renamed From Next Door' }),
    { status, body },
    'answered as an id that names nobody',
  );
});

test('the same writer amends their own section’s child', async () => {
  const { status, body } = await send('teacherB', 'PATCH', `/${school.students.diya}`, {
    gender: 'F',
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.id, school.students.diya);
});

test('a section-scoped writer cannot move their own child into another section', async () => {
  // Diya is teacherB's, so `row` passes - only the place she is going to can
  // refuse this, and section A is not theirs.
  const before = await studentRow(school.students.diya);
  const trail = await auditCount();

  const moved = await send('teacherB', 'PATCH', `/${school.students.diya}`, {
    sectionId: school.section.A,
  });
  assert.equal(moved.status, 403);
  assert.deepEqual(await studentRow(school.students.diya), before, 'she is still in section B');
  assert.equal(await auditCount(), trail);

  // A section at another school, and one that was never issued, get the same.
  const theirSection = await rivalSection();
  for (const sectionId of [theirSection, randomUUID()]) {
    assert.deepEqual(
      await send('teacherB', 'PATCH', `/${school.students.diya}`, { sectionId }),
      moved,
    );
  }
  assert.deepEqual(await studentRow(school.students.diya), before);

  // Nor can they pull a child of section A into their own: that is the
  // record check, and the other end of the same move.
  const pulled = await send('teacherB', 'PATCH', `/${school.students.asha}`, {
    sectionId: school.section.B,
  });
  assert.equal(pulled.status, 403);
  assert.equal((await studentRow(school.students.asha)).section_id, school.section.A);
});

test('the same writer may name their own section, which moves nobody anywhere new', async () => {
  const { status } = await send('teacherB', 'PATCH', `/${school.students.diya}`, {
    sectionId: school.section.B,
  });
  assert.equal(status, 200);
});

test('a section-scoped writer cannot admit a child into another section, or into none', async () => {
  const roll = await rollCount();
  const trail = await auditCount();
  const admit = (over) =>
    send('teacherB', 'POST', '', {
      branchId: school.branchId,
      admissionNo: `REACH-${Math.random().toString(36).slice(2, 8)}`,
      fullName: 'Placed Next Door',
      ...over,
    });

  const next = await admit({ sectionId: school.section.A });
  assert.equal(next.status, 403, 'section A is not theirs');

  // Unplaced is in nobody's section - theirs included - so it needs the
  // whole campus, which a section grant is not.
  const unplaced = await admit({});
  assert.equal(unplaced.status, 403);
  assert.deepEqual(unplaced.body, next.body);

  // Another school's section and one never issued: the same answer.
  assert.deepEqual(await admit({ sectionId: await rivalSection() }), next);
  assert.deepEqual(await admit({ sectionId: randomUUID() }), next);

  assert.equal(await rollCount(), roll, 'nobody was admitted');
  assert.equal(await auditCount(), trail, 'and nothing was recorded as if they were');
});

test('the same writer admits a child into their own section', async () => {
  const { status, body } = await send('teacherB', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'REACH-OWN-01',
    fullName: 'Placed At Home',
    sectionId: school.section.B,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.sectionName, 'B');
  assert.equal((await auditFor(body.id))[0].action, 'student.created');
});

test('a principal reaches every record, every section and the campus', async () => {
  for (const id of Object.values(school.students)) {
    assert.equal((await send('principal', 'GET', `/${id}`)).status, 200);
    assert.equal((await admissionOf(id)).status, 200);
  }

  // A move across sections, and back again.
  const there = await send('principal', 'PATCH', `/${school.students.asha}`, {
    sectionId: school.section.B,
  });
  assert.equal(there.status, 200, JSON.stringify(there.body));
  assert.equal(there.body.sectionName, 'B');
  const back = await send('principal', 'PATCH', `/${school.students.asha}`, {
    sectionId: school.section.A,
  });
  assert.equal(back.body.sectionName, 'A');

  // Admitting into either section, and unplaced.
  for (const [n, sectionId] of [
    [1, school.section.A],
    [2, school.section.B],
    [3, undefined],
  ]) {
    const { status, body } = await send('principal', 'POST', '', {
      branchId: school.branchId,
      admissionNo: `REACH-PRN-0${n}`,
      fullName: `Principal Admits ${n}`,
      ...(sectionId ? { sectionId } : {}),
    });
    assert.equal(status, 201, JSON.stringify(body));
  }
});

test('a section id that is not a uuid is a 400, not a 500', async () => {
  const { status } = await send('teacherB', 'PATCH', `/${school.students.diya}`, {
    sectionId: 'not-a-uuid',
  });
  assert.equal(status, 400);
});

/** A real section at the other school, for the place that is not ours. */
let rivalSectionId;
async function rivalSection() {
  if (rivalSectionId) return rivalSectionId;
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [rival.tenantId, rival.branchId],
  );
  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'B') RETURNING id",
    [rival.tenantId, c.rows[0].id],
  );
  rivalSectionId = s.rows[0].id;
  return rivalSectionId;
}

// ------------------------------------------------------------ photographs

/**
 * Uploading is multipart, so it does not go through `send`.
 *
 * FormData rather than a hand-built body: getting a boundary wrong produces a
 * 400 that looks exactly like the endpoint refusing the file, and a test that
 * cannot tell those apart is a test that passes for the wrong reason.
 */
const putPhoto = async (who, id, bytes, type, name = 'face.jpg') => {
  const form = new FormData();
  form.append('photo', new Blob([bytes], { type }), name);
  const response = await fetch(`${base}/v1/students/${id}/photo`, {
    method: 'POST',
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const getPhoto = async (who, id) => {
  const response = await fetch(`${base}/v1/students/${id}/photo`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    cache: response.headers.get('cache-control'),
    etag: response.headers.get('etag'),
    bytes: Buffer.from(await response.arrayBuffer()),
  };
};

/** The eight bytes every PNG starts with. Enough to be a distinguishable body. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test('a photograph goes up and comes back as itself', async () => {
  const student = (await send('principal', 'GET', '')).body.items[0];

  const up = await putPhoto('principal', student.id, PNG, 'image/png');
  assert.equal(up.status, 201, JSON.stringify(up.body));

  const down = await getPhoto('principal', student.id);
  assert.equal(down.status, 200);
  assert.equal(down.type, 'image/png');
  assert.deepEqual(down.bytes, PNG, 'the bytes stored are the bytes served');

  /*
   * Private, and for five minutes.
   *
   * It is a child's face. A shared cache holding it is the difference between
   * a photograph a school controls and one a proxy hands to whoever asks next.
   */
  assert.match(down.cache, /private/);
  assert.ok(down.etag, 'an etag, so a roster of 1,900 faces is not re-fetched on every paint');

  // And it is honoured: a browser holding this face is told so, with no body.
  // Cache-Control named, because fetch otherwise adds `no-cache` to a request
  // carrying If-None-Match - which a browser revalidating its cache does not.
  const again = await fetch(`${base}/v1/students/${student.id}/photo`, {
    headers: {
      authorization: `Bearer ${token.principal}`,
      'if-none-match': down.etag,
      'cache-control': 'max-age=0',
    },
  });
  assert.equal(again.status, 304);
  assert.equal((await again.arrayBuffer()).byteLength, 0);
});

test('the list says who has a photograph, so a roster does not fire 1,900 requests', async () => {
  const { body } = await send('principal', 'GET', '');
  const withPhoto = body.items.filter((s) => s.photoUpdatedAt);
  assert.equal(withPhoto.length, 1, 'exactly the one just uploaded');
  // A row with no photograph says so with null rather than by 404ing later.
  assert.ok(body.items.some((s) => s.photoUpdatedAt === null || s.photoUpdatedAt === undefined));
});

test('a student with no photograph is a 404, not an empty 200', async () => {
  const bare = (await send('principal', 'GET', '')).body.items.find((s) => !s.photoUpdatedAt);
  const { status } = await getPhoto('principal', bare.id);
  assert.equal(status, 404);
});

test('an SVG is refused, because a photograph that can run JavaScript is not a photograph', async () => {
  const student = (await send('principal', 'GET', '')).body.items[0];
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

  const { status } = await putPhoto('principal', student.id, svg, 'image/svg+xml', 'face.svg');
  assert.equal(status, 415, 'stored XSS with a face on it');
});

test('replacing a photograph leaves one object, not two', async () => {
  const student = (await send('principal', 'GET', '')).body.items[0];
  const before = await owner.query('SELECT photo_key FROM student WHERE id = $1', [student.id]);

  const second = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  assert.equal((await putPhoto('principal', student.id, second, 'image/jpeg')).status, 201);

  const after = await owner.query('SELECT photo_key, photo_content_type FROM student WHERE id = $1', [
    student.id,
  ]);
  assert.notEqual(after.rows[0].photo_key, before.rows[0].photo_key, 'a new object');
  assert.equal(after.rows[0].photo_content_type, 'image/jpeg');

  const down = await getPhoto('principal', student.id);
  assert.deepEqual(down.bytes, second, 'and the old one is not what is served');
});

test('reading a record is not permission to write its face', async () => {
  const student = (await send('principal', 'GET', '')).body.items[0];
  // A parent may read their own child. Writing the photograph is the school's.
  const child = (await send('parent', 'GET', '')).body.items[0];

  assert.equal((await putPhoto('parent', child.id, PNG, 'image/png')).status, 403);
  // And somebody with no cell at all reaches neither verb.
  assert.equal((await getPhoto('librarian', student.id)).status, 403);
});

test('another school’s photograph is not there to fetch', async () => {
  /*
   * A real photograph at a real other school, uploaded the way that school
   * would upload it - and fetched back by them first, so the 404 below can
   * only mean "not yours", never "nobody had one".
   *
   * 403, the guard's reach refusal, and the same 403 an id that names nobody
   * gets - so it confirms nothing about whether the child exists anywhere.
   * (Until S1-API-24 this was 404, from row level security alone. The reach
   * check now answers first, and answers every outsider the same way.)
   */
  const RIVAL = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
  const up = await putPhoto('rival', rival.student, RIVAL, 'image/png');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const theirs = await getPhoto('rival', rival.student);
  assert.equal(theirs.status, 200, 'their own principal can see it, so it is there to find');
  assert.deepEqual(theirs.bytes, RIVAL);

  const { status, bytes } = await getPhoto('principal', rival.student);
  assert.equal(status, 403, 'another school’s child is outside every grant here');
  assert.ok(!bytes.includes(RIVAL), 'and not one byte of their photograph');
  const nobody = await getPhoto('principal', randomUUID());
  assert.equal(nobody.status, status, 'answered exactly as an id that names nobody');
  assert.deepEqual(nobody.bytes, bytes, 'word for word, so the two cannot be told apart');

  // Nor the other way round.
  const ours = (await send('principal', 'GET', '')).body.items.find((s) => s.photoUpdatedAt);
  assert.ok(ours, 'this school has a photograph of its own to ask about');
  assert.equal((await getPhoto('rival', ours.id)).status, 403);

  // And their upload landed in this run's own directory, under their tenant.
  assert.ok((await readdir(storageDir)).includes(rival.tenantId));
});

test('a key naming another school is not served, even from our own row', async () => {
  /*
   * The second lock, tested on its own. Row level security keeps their row
   * out of our query; this is the check behind it, for the day a row of ours
   * names their object - a bad migration, a hand-run UPDATE, a copied key.
   * The object is real and readable, so only the key's tenant can stop it.
   */
  const { rows } = await owner.query('SELECT photo_key FROM student WHERE id = $1', [rival.student]);
  const theirKey = rows[0].photo_key;
  assert.ok(theirKey?.startsWith(`${rival.tenantId}/`), 'their photograph is stored under their tenant');

  const ours = school.students.rohan;
  const before = await owner.query(
    'SELECT photo_key, photo_content_type FROM student WHERE id = $1',
    [ours],
  );
  await owner.query(
    "UPDATE student SET photo_key = $2, photo_content_type = 'image/png' WHERE id = $1",
    [ours, theirKey],
  );
  try {
    assert.equal((await getPhoto('principal', ours)).status, 404);
  } finally {
    await owner.query('UPDATE student SET photo_key = $2, photo_content_type = $3 WHERE id = $1', [
      ours,
      before.rows[0].photo_key,
      before.rows[0].photo_content_type,
    ]);
  }
});

/**
 * Reach, for photographs.
 *
 * Section A is teacherA's (read only); section B is teacherB's (read and
 * write). Asha and Rohan sit in A, Diya in B. A principal reaches all three.
 */
const DIYA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 4, 4]);
const ASHA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 5, 5]);

test('a class teacher cannot see the face of a child outside their sections', async () => {
  // A real photograph, read back by the principal first, so the refusal below
  // can only mean "not yours" - never "nobody uploaded one".
  assert.equal((await putPhoto('principal', school.students.diya, DIYA, 'image/png')).status, 201);
  const principal = await getPhoto('principal', school.students.diya);
  assert.equal(principal.status, 200, 'a principal reaches the whole school');
  assert.deepEqual(principal.bytes, DIYA);

  // teacherA may read student records, and Diya is in section B.
  const { status, bytes, type } = await getPhoto('teacherA', school.students.diya);
  assert.equal(status, 403, 'reading the roster is not reading every face on it');
  assert.ok(!bytes.includes(DIYA), 'and not one byte of her photograph');
  assert.doesNotMatch(type ?? '', /image/);

  // Answered as the guard answers every out-of-reach student, and as it
  // answers an id that names nobody, so it cannot be used to ask who attends.
  const nobody = await getPhoto('teacherA', randomUUID());
  assert.equal(nobody.status, status);
  assert.deepEqual(nobody.bytes, bytes);
});

test('the same class teacher still sees their own section’s faces', async () => {
  assert.equal((await putPhoto('principal', school.students.asha, ASHA, 'image/png')).status, 201);

  const { status, bytes } = await getPhoto('teacherA', school.students.asha);
  assert.equal(status, 200, 'Asha is in section A, which is theirs');
  assert.deepEqual(bytes, ASHA);

  // And a parent, their own child's and nobody else's.
  const parent = await getPhoto('parent', school.students.diya);
  assert.equal(parent.status, 200);
  assert.deepEqual(parent.bytes, DIYA);
  assert.equal((await getPhoto('parent', school.students.asha)).status, 403);
});

test('a class teacher cannot replace the face of a child outside their sections', async () => {
  const id = school.students.asha;
  const row = async () =>
    (
      await owner.query(
        'SELECT photo_key, photo_content_type, photo_updated_at FROM student WHERE id = $1',
        [id],
      )
    ).rows[0];
  const folder = join(storageDir, school.tenantId, 'student-photo', id);

  const before = await row();
  assert.ok(before.photo_key, 'Asha has a photograph to replace');
  const file = join(storageDir, before.photo_key);
  const stored = await readFile(file);
  const objects = await readdir(folder);
  const trail = await auditFor(id);

  // teacherB may write student records - and section A is not theirs.
  const FORGED = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 6, 6, 6]);
  const { status } = await putPhoto('teacherB', id, FORGED, 'image/jpeg');
  assert.equal(status, 403, 'write access to records is write access to your own students');

  // Nothing written: not the row, not the store, not the trail.
  assert.deepEqual(await row(), before, 'the record still points at the same photograph');
  assert.deepEqual(await readFile(file), stored, 'the stored file is untouched');
  assert.deepEqual(await readdir(folder), objects, 'and no second object was left beside it');
  assert.deepEqual(await auditFor(id), trail, 'no audit row claims a change that did not happen');
  assert.deepEqual((await getPhoto('principal', id)).bytes, ASHA, 'the face served is the old one');

  // Answered as the guard answers a student who does not exist.
  assert.equal((await putPhoto('teacherB', randomUUID(), FORGED, 'image/jpeg')).status, status);
});

test('a class teacher with write access may replace their own section’s face', async () => {
  // The refusal above is reach, not permission: the same person, the same
  // verb, a child in their own section.
  const REPLACED = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 3, 3, 3]);
  const up = await putPhoto('teacherB', school.students.diya, REPLACED, 'image/jpeg');
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.deepEqual((await getPhoto('teacherB', school.students.diya)).bytes, REPLACED);

  const trail = await auditFor(school.students.diya);
  assert.equal(trail.at(-1).action, 'student.photo_replaced');
});

test('a principal still replaces any face in the school', async () => {
  const PRINCIPAL = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2, 2, 2]);
  for (const id of [school.students.asha, school.students.diya]) {
    assert.equal((await putPhoto('principal', id, PRINCIPAL, 'image/jpeg')).status, 201);
    assert.deepEqual((await getPhoto('principal', id)).bytes, PRINCIPAL);
  }
});


test('uploading nothing is a 400 rather than a photograph of nothing', async () => {
  const student = (await send('principal', 'GET', '')).body.items[0];
  const response = await fetch(`${base}/v1/students/${student.id}/photo`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.principal}` },
    body: new FormData(),
  });
  assert.equal(response.status, 400);
});

// ---------------------------------------------------- import from a file

const importRows = (who, rows, dryRun = false) => send(who, 'POST', '/import', { rows, dryRun });

/** Asked of the database rather than the API, so scope cannot flatter the count. */
const rollCount = async () => {
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM student');
  return rows[0].n;
};

test('a whole school in one file reaches the import, though it is far over 100 KB (S4-API-93)', async () => {
  const before = await rollCount();
  // 2140 pupils is the file that was refused as "request entity too large".
  const rows = Array.from({ length: 2140 }, (_, i) => ({
    line: i + 2,
    admissionNo: `BIG-${String(i).padStart(5, '0')}`,
    fullName: `Pupil Number ${i} With A Long Family Name`,
    dateOfBirth: '12-06-2014',
    gender: 'female',
    className: 'Grade 8',
    section: 'A',
  }));
  assert.ok(JSON.stringify({ rows, dryRun: true }).length > 200_000);

  const { status, body } = await importRows('principal', rows, true);

  assert.equal(status, 201, JSON.stringify(body).slice(0, 500));
  assert.equal(body.committed, false);
  assert.equal(body.created, 2140);
  assert.equal(await rollCount(), before, 'a dry run writes nothing');
});

test('every other route still refuses a body over 100 KB (S4-API-93)', async () => {
  const { rows } = await owner.query('SELECT id FROM student LIMIT 1');
  const { status } = await send('principal', 'PATCH', `/${rows[0].id}`, { fullName: 'x'.repeat(200_000) });
  assert.equal(status, 413);
});

test('a clean spreadsheet imports, and names resolve as the school wrote them', async () => {
  const before = await rollCount();

  const { status, body } = await importRows('principal', [
    { line: 2, admissionNo: 'IMP-001', fullName: 'Meera Krishnan', className: 'Grade 8', section: 'A' },
    // Stray spacing and odd case, because every file a school actually sends
    // has both and refusing them would be blaming the school for its own data.
    { line: 3, admissionNo: 'IMP-002', fullName: 'Arjun Das', className: '  grade 8 ', section: ' b ' },
    // Neither class nor section: admitted, not yet placed. That is what a
    // nullable section_id is for, so it is not an error.
    { line: 4, admissionNo: 'IMP-003', fullName: 'Nila Suresh' },
  ]);

  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(body.problems, []);
  assert.equal(body.created, 3);
  assert.equal(body.committed, true);
  assert.equal(await rollCount(), before + 3);

  const { rows } = await owner.query(
    `SELECT s.full_name, sec.name AS section
       FROM student s LEFT JOIN section sec ON sec.id = s.section_id
      WHERE s.admission_no LIKE 'IMP-%' ORDER BY s.admission_no`,
  );
  assert.deepEqual(
    rows.map((r) => [r.full_name, r.section]),
    [
      ['Meera Krishnan', 'A'],
      ['Arjun Das', 'B'],
      ['Nila Suresh', null],
    ],
  );
});

test('an import writes one audit row per child, not one per upload', async () => {
  // The trail is asked "who added this child, and when" far more often than
  // "what happened on Tuesday afternoon", and one row saying "3 students
  // imported" cannot answer the first.
  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event
      WHERE action = 'student.created' AND after->>'via' = 'import'`,
  );
  assert.equal(rows[0].n, 3);
});

test('a dry run reports what a real one would, and writes nothing', async () => {
  const before = await rollCount();
  const rows = [
    { line: 2, admissionNo: 'DRY-001', fullName: 'Rhea Pillai', className: 'Grade 8', section: 'A' },
    { line: 3, admissionNo: 'DRY-002', fullName: 'Kabir Shah', className: 'Grade 8', section: 'A' },
  ];

  const preview = await importRows('principal', rows, true);
  assert.equal(preview.body.created, 2);
  assert.equal(preview.body.committed, false, 'a dry run commits nothing');
  assert.equal(await rollCount(), before, 'and leaves the roster untouched');

  const real = await importRows('principal', rows, false);
  assert.equal(real.body.created, preview.body.created, 'the preview did not lie about the count');
  assert.equal(real.body.committed, true);
  assert.equal(await rollCount(), before + 2);
});

test('a dry run writes no audit trail either, because nothing happened', async () => {
  /*
   * The dry run is the real work rolled back, which means it really does call
   * audit() per child. Those events are written inside the same transaction,
   * so unwinding has to take them with it - otherwise a preview nobody acted
   * on would leave "who added this child" rows for children who do not exist.
   */
  const { rows: before } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE after->>'admissionNo' LIKE 'GHOST-%'",
  );
  assert.equal(before[0].n, 0);

  const preview = await importRows(
    'principal',
    [{ line: 2, admissionNo: 'GHOST-001', fullName: 'Never Was', className: 'Grade 8', section: 'A' }],
    true,
  );
  assert.equal(preview.body.created, 1);
  assert.equal(preview.body.committed, false);

  const { rows: after } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE after->>'admissionNo' LIKE 'GHOST-%'",
  );
  assert.equal(after[0].n, 0, 'the audit rows unwound with the inserts');
});

test('one bad row rolls the whole file back', async () => {
  /*
   * The thing this endpoint exists to get right. A half-imported spreadsheet
   * cannot be told from a whole one without reading the roster against the
   * file line by line, and the natural next move - run it again - doubles
   * whatever did land.
   */
  const before = await rollCount();

  const { body } = await importRows('principal', [
    { line: 2, admissionNo: 'PART-001', fullName: 'Would Be Fine', className: 'Grade 8', section: 'A' },
    { line: 3, admissionNo: 'PART-002', fullName: 'Also Fine', className: 'Grade 8', section: 'A' },
    { line: 4, admissionNo: 'PART-003', fullName: 'Bad Class', className: 'Grade 99', section: 'A' },
  ]);

  assert.equal(body.committed, false);
  assert.equal(body.created, 0, 'not two');
  assert.equal(await rollCount(), before, 'nothing landed');
});

test('every problem is reported at once, not just the first', async () => {
  // Three trips to fix three typos is how somebody abandons the import and
  // starts typing nineteen hundred names in by hand.
  const { body } = await importRows('principal', [
    { line: 2, admissionNo: 'BAD-001', fullName: 'No Such Class', className: 'Grade 99' },
    { line: 3, admissionNo: 'BAD-002', fullName: 'No Such Section', className: 'Grade 8', section: 'Z' },
    { line: 4, admissionNo: '  ', fullName: 'No Number' },
  ]);

  assert.equal(body.problems.length, 3);
  assert.deepEqual(
    body.problems.map((p) => p.line),
    [2, 3, 4],
    'each carries the line of the file, not an index into an array',
  );
  assert.match(body.problems[0].message, /no class called "Grade 99"/);
  // And a refusal says what the school does have, so it can be acted on.
  assert.match(body.problems[1].message, /A/);
});

test('the same admission number twice in one file names both lines', async () => {
  const { body } = await importRows('principal', [
    { line: 2, admissionNo: 'TWIN-001', fullName: 'First' },
    { line: 9, admissionNo: 'TWIN-001', fullName: 'Second' },
  ]);
  assert.equal(body.problems.length, 1);
  assert.match(body.problems[0].message, /line 2 of this file/);
  assert.equal(body.problems[0].line, 9, 'reported against the second, which is the one to fix');
});

test('an admission number the school already uses is refused by row', async () => {
  const { body } = await importRows('principal', [
    { line: 2, admissionNo: 'IMP-001', fullName: 'Same Number As Before' },
  ]);
  assert.equal(body.problems.length, 1);
  assert.match(body.problems[0].message, /already in use/);
});

test('dates are read day first, as India writes them, and shown as read (S4-API-88)', async () => {
  /*
   * Owner, 2026-11-13: day first. "06/07/2014" is the sixth of July, and the
   * dry run hands every row back with the date it read, so a month-first file
   * is seen to be wrong before anything is saved.
   */
  const { body } = await importRows(
    'principal',
    [
      { line: 2, admissionNo: 'DOB-001', fullName: 'Slashes', dateOfBirth: '06/07/2014' },
      { line: 3, admissionNo: 'DOB-003', fullName: 'Dashes', dateOfBirth: '12-06-2014' },
      { line: 4, admissionNo: 'DOB-004', fullName: 'Dots', dateOfBirth: '1.6.2014' },
    ],
    true,
  );
  assert.deepEqual(body.problems, []);
  assert.deepEqual(body.rows.map((r) => r.dateOfBirth), ['2014-07-06', '2014-06-12', '2014-06-01']);

  const bad = await importRows('principal', [
    { line: 2, admissionNo: 'DOB-005', fullName: 'No Such Day', dateOfBirth: '31-02-2014' },
    { line: 3, admissionNo: 'DOB-006', fullName: 'US Words', dateOfBirth: 'June 12 2014' },
  ], true);
  assert.equal(bad.body.problems.length, 2);
  assert.match(bad.body.problems[0].message, /day first, as 12-06-2014/);
  assert.deepEqual(bad.body.rows, [], 'a file with a problem lists no rows');

  const ok = await importRows('principal', [
    { line: 2, admissionNo: 'DOB-002', fullName: 'Unambiguous', dateOfBirth: '2014-07-06' },
  ]);
  assert.deepEqual(ok.body.problems, []);
  /*
   * Formatted by the database, not by JavaScript.
   *
   * pg hands a DATE back as a Date at local midnight, so toISOString() on it
   * subtracts the timezone offset and IST turns the 6th into the 5th. The
   * column is right and the assertion would have been wrong - which is the
   * same class of mistake as reading a birthday off a screen in the wrong
   * timezone, and worth not repeating in the tests that guard against it.
   */
  const { rows } = await owner.query(
    "SELECT to_char(date_of_birth, 'YYYY-MM-DD') AS dob FROM student WHERE admission_no = 'DOB-002'",
  );
  assert.equal(rows[0].dob, '2014-07-06');
});

test('a class written as its number - 8, VIII, Class 8 - finds Grade 8 (S4-API-88)', async () => {
  const { body } = await importRows(
    'principal',
    [
      { line: 2, admissionNo: 'NUM-001', fullName: 'Digit', className: '8', section: 'A' },
      { line: 3, admissionNo: 'NUM-002', fullName: 'Roman', className: 'VIII', section: 'a' },
      { line: 4, admissionNo: 'NUM-003', fullName: 'Worded', className: 'Class 8', section: 'A' },
    ],
    true,
  );
  assert.deepEqual(body.problems, []);
  assert.deepEqual(body.rows.map((r) => r.placedIn), ['Grade 8 A', 'Grade 8 A', 'Grade 8 A']);

  const none = await importRows('principal', [{ line: 2, admissionNo: 'NUM-004', fullName: 'Nowhere', className: '11', section: 'A' }], true);
  assert.match(none.body.problems[0].message, /no class called "11"/);
});

test('a number two of the school\'s classes stand for is refused, naming both (S4-API-88)', async () => {
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     SELECT tenant_id, branch_id, academic_year, 'Class VIII', 80 FROM class WHERE tenant_id = $1 AND name = 'Grade 8' LIMIT 1
     RETURNING id`,
    [school.tenantId],
  );
  try {
    await owner.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A')", [school.tenantId, c.rows[0].id]);
    const { body } = await importRows('principal', [{ line: 2, admissionNo: 'NUM-005', fullName: 'Torn', className: '8', section: 'A' }], true);
    assert.match(body.problems[0].message, /"8" could be (Grade 8 or Class VIII|Class VIII or Grade 8)/);
  } finally {
    await owner.query('DELETE FROM section WHERE class_id = $1', [c.rows[0].id]);
    await owner.query('DELETE FROM class WHERE id = $1', [c.rows[0].id]);
  }
});

test('a class named without a section says which sections there are', async () => {
  const { body } = await importRows('principal', [
    { line: 2, admissionNo: 'AMB-001', fullName: 'Which Section', className: 'Grade 8' },
  ]);
  assert.equal(body.problems.length, 1);
  assert.match(body.problems[0].message, /Which section of Grade 8\?/);
});

test('an empty file is not an error, and not a mutation either', async () => {
  // mutate() refuses a transaction that wrote no audit_event, deliberately.
  // An empty file is not a mutation, so it must not reach that check and be
  // reported to a school as a bug in the server.
  const { status, body } = await importRows('principal', []);
  assert.equal(status, 201);
  assert.equal(body.created, 0);
  assert.equal(body.committed, false);
  assert.deepEqual(body.problems, []);
});

test('importing is a write, so a parent and a class teacher cannot', async () => {
  for (const who of ['parent', 'teacherA']) {
    const { status } = await importRows(who, [
      { line: 2, admissionNo: 'NOPE-001', fullName: 'Not Allowed' },
    ]);
    assert.equal(status, 403, `${who} should not be able to import`);
  }
});

test('a section-scoped writer’s import refuses the rows outside their sections, by line', async () => {
  /*
   * A problem on the line rather than a 403 for the file. Either way nothing
   * is written, because one problem anywhere rolls the file back; this way
   * the teacher is told which row to fix.
   */
  const roll = await rollCount();
  const trail = await auditCount();

  const { status, body } = await importRows('teacherB', [
    { line: 2, admissionNo: 'TB-001', fullName: 'Mine', className: 'Grade 8', section: 'B' },
    { line: 3, admissionNo: 'TB-002', fullName: 'Next Door', className: 'Grade 8', section: 'A' },
    // No class: the campus, whole, which a section grant does not reach.
    { line: 4, admissionNo: 'TB-003', fullName: 'Unplaced' },
  ]);

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.equal(body.created, 0);
  assert.deepEqual(
    body.problems.map((p) => p.line),
    [3, 4],
    'the out-of-reach rows, and not the one in their own section',
  );
  assert.match(body.problems[0].message, /Grade 8 A is not a section you may admit/);
  assert.match(body.problems[1].message, /only to your own sections/);

  assert.equal(await rollCount(), roll, 'not even the row that was fine');
  assert.equal(await auditCount(), trail);
});

test('the same writer imports a file of their own section', async () => {
  const roll = await rollCount();
  const { body } = await importRows('teacherB', [
    { line: 2, admissionNo: 'TB-101', fullName: 'Mine Too', className: 'Grade 8', section: 'B' },
    { line: 3, admissionNo: 'TB-102', fullName: 'And Mine', className: 'Grade 8', section: 'b' },
  ]);
  assert.deepEqual(body.problems, []);
  assert.equal(body.committed, true);
  assert.equal(await rollCount(), roll + 2);
});

test("another school's campus and classes are not there for this file to name", async () => {
  /*
   * The import resolves campus, class and section by name, which makes those
   * three reads the place a missing tenant filter would show up - and show up
   * silently, as a child filed against another school's campus rather than as
   * an error. Row level security is what stops it, so the only honest proof is
   * a real second tenant with a real campus and a real Grade 8.
   *
   * Two things are checked here, and they are opposite sides of the same
   * filter: their names read as absent, and their admission numbers do not
   * collide with ours, because uniqueness is per school.
   */
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-roster', 'Other Roster') RETURNING id",
  );
  const otherTenant = other.rows[0].id;
  const otherBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North Campus') RETURNING id",
    [otherTenant],
  );
  const otherClass = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
    [otherTenant, otherBranch.rows[0].id],
  );
  await owner.query('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3)', [
    otherTenant,
    otherClass.rows[0].id,
    'Z',
  ]);
  await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'XT-0001', 'Theirs') RETURNING id`,
    [otherTenant, otherBranch.rows[0].id],
  );
  const theirRoll = async () => {
    const { rows } = await owner.query(
      'SELECT count(*)::int AS n FROM student WHERE tenant_id = $1',
      [otherTenant],
    );
    return rows[0].n;
  };
  assert.equal(await theirRoll(), 1);

  // Their campus by name, and their section of a class whose name we share.
  const refused = await importRows('principal', [
    { line: 2, admissionNo: 'XT-1001', fullName: 'Wrong Campus', campus: 'North Campus' },
    { line: 3, admissionNo: 'XT-1002', fullName: 'Wrong Section', className: 'Grade 8', section: 'Z' },
  ]);
  assert.equal(refused.body.committed, false);
  assert.equal(refused.body.problems.length, 2);
  assert.match(refused.body.problems[0].message, /no campus called "North Campus"/);
  assert.match(refused.body.problems[1].message, /no section "Z"/);

  // And their admission number is free for us to use, which is the same
  // filter read the other way round.
  const mine = await importRows('principal', [
    { line: 2, admissionNo: 'XT-0001', fullName: 'Ours, Same Number', className: 'Grade 8', section: 'A' },
  ]);
  assert.deepEqual(mine.body.problems, []);
  assert.equal(mine.body.committed, true);

  const { rows: landed } = await owner.query(
    'SELECT tenant_id FROM student WHERE admission_no = $1 ORDER BY tenant_id',
    ['XT-0001'],
  );
  assert.equal(landed.length, 2, 'one at each school, and neither overwrote the other');
  assert.equal(await theirRoll(), 1, 'their roster was never written to');
});

// ------------------------------------------------- where a child came from

const admissionOf = async (studentId, who = 'principal') => {
  const response = await fetch(`${base}/v1/students/${studentId}/admission`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

/** An application already enrolled, pointing at one of the roster's children. */
async function admitted(studentId, over = {}) {
  const { rows } = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
        source, stage, student_id, created_at)
     VALUES ($1, $2, $3, 'A Child', 'A Parent', '+919000000009', $4, 'enrolled', $5, $6)
     RETURNING id`,
    [
      school.tenantId,
      school.branchId,
      over.reference ?? `APP-${Math.random().toString(36).slice(2, 8)}`,
      over.source ?? 'referral',
      studentId,
      over.createdAt ?? new Date(Date.now() - 34 * 24 * 3600 * 1000),
    ],
  );
  return rows[0].id;
}

test('a student says which application admitted them', async () => {
  const studentId = school.students.asha;
  const applicationId = await admitted(studentId, { reference: 'APP-2026-0117' });

  const { status, body } = await admissionOf(studentId);
  assert.equal(status, 200);
  assert.equal(body.applicationId, applicationId);
  assert.equal(body.reference, 'APP-2026-0117', 'the reference, which is what a family quotes');
  assert.equal(body.stage, 'enrolled');
  assert.equal(body.source, 'referral');
  assert.ok(body.appliedOn, 'and when they applied');

  await owner.query('DELETE FROM admission_application WHERE id = $1', [applicationId]);
});

test('a child who never applied is null, not a 404', async () => {
  /*
   * The ordinary case for a school arriving with a roll already: a
   * direct admission, a spreadsheet import, a child who joined in
   * March. A 404 would make the screen draw an error over a record
   * that is perfectly fine.
   */
  const { status, body } = await admissionOf(school.students.rohan);
  assert.equal(status, 200);
  assert.equal(body, null);
});

test('a student who does not exist is refused, which is a different thing from null', async () => {
  // The guard's reach refusal: an id that names nobody is outside everyone's
  // reach, and is answered as a child in another section is. (A 404 until
  // S1-API-25, which told a class teacher which ids were real.)
  const { status } = await admissionOf('00000000-0000-7000-8000-000000000000');
  assert.equal(status, 403);
});

test('how long the school took is counted to the enrolment, not to the last edit', async () => {
  /*
   * `updated_at` moves whenever anybody touches the row, so a spelling
   * corrected in November would turn "we decided in five days" into
   * "we decided in ninety" - and this is a number a school quotes to a
   * board. The enrolment stage event is the moment that actually
   * happened.
   */
  const studentId = school.students.asha;
  const applicationId = await admitted(studentId, {
    createdAt: new Date(Date.now() - 40 * 24 * 3600 * 1000),
  });
  await owner.query(
    `INSERT INTO admission_stage_event
       (tenant_id, application_id, from_stage, to_stage, occurred_at)
     VALUES ($1, $2, 'accepted', 'enrolled', $3)`,
    [school.tenantId, applicationId, new Date(Date.now() - 35 * 24 * 3600 * 1000)],
  );
  // A later edit, of exactly the kind that used to poison this figure.
  await owner.query('UPDATE admission_application SET notes = $2 WHERE id = $1', [
    applicationId,
    'spelling corrected',
  ]);

  const { body } = await admissionOf(studentId);
  assert.equal(body.daysToEnrol, 5, 'forty days ago to thirty-five days ago');

  await owner.query('DELETE FROM admission_stage_event WHERE application_id = $1', [applicationId]);
  await owner.query('DELETE FROM admission_application WHERE id = $1', [applicationId]);
});

test('reading it needs the roster, not the admissions module', async () => {
  /*
   * Deliberate. Somebody allowed to read a student record should not
   * need a second module to see one sentence of provenance about the
   * record they are already reading.
   */
  const studentId = school.students.asha;
  const applicationId = await admitted(studentId);

  assert.equal((await admissionOf(studentId, 'teacherA')).status, 200);
  assert.equal((await admissionOf(studentId, null)).status, 401);

  await owner.query('DELETE FROM admission_application WHERE id = $1', [applicationId]);
});

test('another school’s admission is not there to read, even knowing the id', async () => {
  /*
   * The join is read backwards, from `admission_application` by
   * `student_id`, so it is a second table this endpoint can get wrong -
   * and a real other tenant with a real enrolled application is the only
   * way to prove row level security covers both of them. The student does
   * not exist for this caller, so the guard's reach check finds nobody and
   * answers 403 - word for word what an id that names nobody gets, so it
   * confirms nothing about whether the child exists somewhere.
   */
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-admissions', 'Other Admissions') RETURNING id",
  );
  const otherTenant = other.rows[0].id;
  const otherBranch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [otherTenant],
  );
  const theirStudent = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-8888', 'Not Ours') RETURNING id`,
    [otherTenant, otherBranch.rows[0].id],
  );
  const theirApplication = await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
        stage, student_id)
     VALUES ($1, $2, 'APP-NOT-OURS', 'Not Ours', 'Their Parent', '+919000000008',
             'enrolled', $3)
     RETURNING id`,
    [otherTenant, otherBranch.rows[0].id, theirStudent.rows[0].id],
  );

  const theirs = await admissionOf(theirStudent.rows[0].id);
  assert.equal(theirs.status, 403);
  assert.ok(!JSON.stringify(theirs.body).includes('APP-NOT-OURS'));
  assert.deepEqual(await admissionOf(randomUUID()), theirs);

  // Still there for the school it belongs to - the read saw nothing, it did
  // not make nothing.
  const after = await owner.query(
    'SELECT student_id FROM admission_application WHERE id = $1',
    [theirApplication.rows[0].id],
  );
  assert.equal(after.rows[0].student_id, theirStudent.rows[0].id);
});

// ------------------------------------------- a section on another campus

/**
 * A student's section is on the student's campus. S1-API-26.
 *
 * The school gains a second campus here, at the end of the file, because
 * every import test above relies on there being one: a row with no class is
 * placed at "the" campus. South has a Grade 9 with one section, S.
 *
 * The database refuses the pair (migration 0036); these are about what the
 * caller is told, that reach is still asked first, and that a refusal writes
 * nothing - no student and no audit row.
 */
let southCampus;
async function south() {
  if (southCampus) return southCampus;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'SOUTH', 'South Campus') RETURNING id",
    [school.tenantId],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [school.tenantId, b.rows[0].id],
  );
  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'S') RETURNING id",
    [school.tenantId, c.rows[0].id],
  );
  southCampus = { branchId: b.rows[0].id, sectionId: s.rows[0].id };
  return southCampus;
}

const CAMPUS = /That section is on another campus than the student's/;

test("admitting at one campus into another campus's section is a 422 that says so", async () => {
  const { sectionId } = await south();
  const roll = await rollCount();
  const trail = await auditCount();

  const { status, body } = await send('principal', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'CAMPUS-001',
    fullName: 'Wrong Campus',
    sectionId,
  });

  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, CAMPUS);
  assert.equal(await rollCount(), roll, 'nobody was admitted');
  assert.equal(await auditCount(), trail, 'and nothing was recorded as if they were');
});

test('the same section with its own campus admits', async () => {
  const { branchId, sectionId } = await south();
  const { status, body } = await send('principal', 'POST', '', {
    branchId,
    admissionNo: 'CAMPUS-002',
    fullName: 'Right Campus',
    sectionId,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.sectionName, 'S');
  assert.equal(body.className, 'Grade 9');
  assert.equal((await auditFor(body.id))[0].action, 'student.created');
});

test('moving a child into a section on another campus is a 422, and moves nobody', async () => {
  const { sectionId } = await south();
  const before = await studentRow(school.students.asha);
  const trail = await auditCount();

  const { status, body } = await send('principal', 'PATCH', `/${school.students.asha}`, {
    sectionId,
  });

  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, CAMPUS);
  assert.deepEqual(await studentRow(school.students.asha), before, 'she is where she was');
  assert.equal(await auditCount(), trail);
});

test('reach is asked first: out of reach is a 403 whatever the campus', async () => {
  // teacherB reaches section B and nothing at South. A 422 here would tell
  // them where a section they cannot see is.
  const { branchId, sectionId } = await south();
  const roll = await rollCount();
  const trail = await auditCount();

  const admitted = await send('teacherB', 'POST', '', {
    branchId: school.branchId,
    admissionNo: 'CAMPUS-003',
    fullName: 'Out Of Reach',
    sectionId,
  });
  assert.equal(admitted.status, 403);
  const consistent = await send('teacherB', 'POST', '', {
    branchId,
    admissionNo: 'CAMPUS-004',
    fullName: 'Out Of Reach',
    sectionId,
  });
  assert.deepEqual(consistent, admitted, 'the same answer for a matched pair');

  const moved = await send('teacherB', 'PATCH', `/${school.students.diya}`, { sectionId });
  assert.equal(moved.status, 403);

  assert.equal(await rollCount(), roll);
  assert.equal(await auditCount(), trail);
});

test('an import row whose campus and class disagree is a problem on its line', async () => {
  await south();
  const roll = await rollCount();
  const trail = await auditCount();

  const { status, body } = await importRows('principal', [
    { line: 2, admissionNo: 'CI-001', fullName: 'Fine', campus: 'Main', className: 'Grade 8', section: 'A' },
    { line: 3, admissionNo: 'CI-002', fullName: 'Disagrees', campus: 'Main', className: 'Grade 9', section: 'S' },
  ]);

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.equal(body.created, 0);
  assert.deepEqual(body.problems.map((p) => p.line), [3]);
  assert.match(body.problems[0].message, /Grade 9 is not at Main; this school has it at South Campus/);
  assert.equal(await rollCount(), roll, 'not even the row that was fine');
  assert.equal(await auditCount(), trail);

  // Named at its own campus - or not named, since Grade 9 settles it - it imports.
  const ok = await importRows('principal', [
    { line: 2, admissionNo: 'CI-003', fullName: 'At South', campus: 'South Campus', className: 'Grade 9', section: 'S' },
    { line: 3, admissionNo: 'CI-004', fullName: 'Also South', className: 'Grade 9', section: 'S' },
  ]);
  assert.deepEqual(ok.body.problems, []);
  assert.equal(ok.body.committed, true);
  assert.equal(await rollCount(), roll + 2);
});

test("the database's refusal reaches an import as a problem on the line, not a 500", async () => {
  /*
   * The import takes a row's campus from its section, so its own resolution
   * cannot produce the pair 0036 refuses - and the database is there for the
   * day it does. Simulated with a trigger that rewrites one row's campus on
   * its way in, which is the bug the constraint exists to catch: the file
   * resolves correctly, the insert disagrees, and the refusal has to come
   * back as this line's problem with the whole file rolled back.
   */
  await south();
  await owner.query(`
    CREATE FUNCTION test_drift_campus() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.admission_no LIKE 'DRIFT-%' THEN NEW.branch_id := '${school.branchId}'; END IF;
      RETURN NEW;
    END $$`);
  await owner.query(
    'CREATE TRIGGER test_drift_campus BEFORE INSERT ON student FOR EACH ROW EXECUTE FUNCTION test_drift_campus()',
  );
  try {
    const roll = await rollCount();
    const trail = await auditCount();

    const { status, body } = await importRows('principal', [
      { line: 2, admissionNo: 'CI-101', fullName: 'Fine', className: 'Grade 9', section: 'S' },
      { line: 3, admissionNo: 'DRIFT-1', fullName: 'Drifted', className: 'Grade 9', section: 'S' },
    ]);

    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.committed, false);
    assert.equal(body.created, 0);
    assert.deepEqual(body.problems.map((p) => p.line), [3]);
    assert.match(body.problems[0].message, CAMPUS);
    assert.equal(await rollCount(), roll);
    assert.equal(await auditCount(), trail);
  } finally {
    await owner.query('DROP TRIGGER test_drift_campus ON student');
    await owner.query('DROP FUNCTION test_drift_campus()');
  }
});
