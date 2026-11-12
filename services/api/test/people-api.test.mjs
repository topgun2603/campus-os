import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * People and access (S4-API-63): GET/POST /v1/people, the grantable roles,
 * and giving and ending a role.
 *
 * What these mostly hold: nobody gives a role above their own, parents and
 * pupils are app access's and not this screen's, a school cannot lock itself
 * out, another school's people are invisible, and every change is on the
 * record - or does not happen.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_people_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let auth;
let s; // this school
let o; // another school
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

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  s = await buildSchool('people-school', 'Aarav');
  o = await buildSchool('other-school', 'Zubin');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'deputy', 'clerk', 'reader', 'teacher']) {
    token[who] = await signIn('people-school', `${who}@people-school.example`);
  }
  token.otherPrincipal = await signIn('other-school', 'principal@other-school.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const one = async (sql, params) => (await owner.query(sql, params)).rows[0];

async function signIn(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(method, path, who, payload) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(payload ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who] ?? who}` } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const get = (path, who) => call('GET', path, who);
const post = (path, who, payload) => call('POST', path, who, payload);
const del = (path, who) => call('DELETE', path, who);

async function allPeople(who = 'principal', q = '') {
  const items = [];
  let cursor = null;
  do {
    const params = new URLSearchParams({ limit: '200' });
    if (q) params.set('q', q);
    if (cursor) params.set('cursor', cursor);
    const r = await get(`people?${params}`, who);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    items.push(...r.body.items);
    cursor = r.body.nextCursor;
  } while (cursor);
  return items;
}

async function buildSchool(slug, prefix) {
  const tenantId = (
    await one(
      `INSERT INTO tenant (slug, name, modules_enabled) VALUES ($1, $1, $2::jsonb) RETURNING id`,
      [slug, JSON.stringify(['roles_audit', 'student_records', 'attendance', 'fee_payments'])],
    )
  ).id;
  const branch = async (code) =>
    (await one('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, code, `${code} campus`])).id;
  const main = await branch('MAIN');
  const north = await branch('NORTH');

  const klass = async (branchId, name, ordinal) =>
    (
      await one(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, branchId, YEAR, name, ordinal],
      )
    ).id;
  const classes = { g8: await klass(main, 'Grade 8', 8), g9: await klass(main, 'Grade 9', 9), north6: await klass(north, 'Grade 6', 6) };
  const subjects = {
    maths: (
      await one(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name) VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
        [tenantId, main, YEAR],
      )
    ).id,
  };
  const section = (await one("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [tenantId, classes.g8])).id;

  const role = async (key, name, cells) => {
    const id = (await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, key, name])).id;
    for (const [module, level] of cells) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        tenantId,
        id,
        module,
        level,
      ]);
    }
    return id;
  };
  const roles = {
    principal: await role('principal', 'Principal', [['roles_audit', 'W'], ['student_records', 'W'], ['attendance', 'W'], ['fee_payments', 'W']]),
    // Everything the principal has, under another key: an administrator who may end the principal's grant.
    deputy: await role('deputy', 'Deputy', [['roles_audit', 'W'], ['student_records', 'W'], ['attendance', 'W'], ['fee_payments', 'W']]),
    // May manage people, but holds only read on attendance.
    clerk: await role('clerk', 'Office clerk', [['roles_audit', 'W'], ['attendance', 'R']]),
    reader: await role('reader', 'Auditor', [['roles_audit', 'R']]),
    class_teacher: await role('class_teacher', 'Class teacher', [['student_records', 'R'], ['attendance', 'W']]),
    accounts: await role('accounts', 'Accounts', [['fee_payments', 'W']]),
    parent: await role('parent', 'Parent', [['student_records', 'R']]),
    pupil: await role('pupil', 'Pupil', [['student_records', 'R']]),
  };

  const user = async (key, name, phone) => {
    const id = (
      await one(
        `INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
        [tenantId, name, `${key}@${slug}.example`, phone],
      )
    ).id;
    await auth.setPassword(tenantId, id, PASSWORD);
    return id;
  };
  const grant = (userId, roleId, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [tenantId, userId, roleId, branchId, scope ? JSON.stringify(scope) : null],
    );

  const people = {
    principal: await user('principal', `${prefix} Principal`, null),
    deputy: await user('deputy', `${prefix} Deputy`, null),
    clerk: await user('clerk', `${prefix} Clerk`, null),
    reader: await user('reader', `${prefix} Reader`, null),
    teacher: await user('teacher', `${prefix} Teacher`, null),
    parent: await user('parent', `${prefix} Parent`, null),
    pupil: await user('pupil', `${prefix} Pupil`, null),
  };
  await grant(people.principal, roles.principal);
  await grant(people.deputy, roles.deputy);
  await grant(people.clerk, roles.clerk);
  await grant(people.reader, roles.reader);
  await grant(people.teacher, roles.class_teacher, main, { own_sections: true });
  await grant(people.parent, roles.parent, main, { own_children: true });
  await grant(people.pupil, roles.pupil, main, { own_record: true });

  const student = (
    await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, 'ADM-1', 'A child', $3, $4) RETURNING id`,
      [tenantId, main, section, people.pupil],
    )
  ).id;
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary) VALUES ($1, $2, $3, 'Mother', true)`,
    [tenantId, student, people.parent],
  );

  const staff = async (no, name, userId = null) =>
    (
      await one(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [tenantId, main, no, name, userId],
      )
    ).id;
  const staffRecords = { fresh: await staff('EMP-1', 'Fresh Hire'), linked: await staff('EMP-2', 'Linked Teacher', people.teacher) };

  return { tenantId, main, north, classes, subjects, roles, people, staff: staffRecords };
}

// ------------------------------------------------------------------- the list

test('the list is everybody with a staff login, ordered by name, and never a parent or a pupil', async () => {
  const items = await allPeople();
  const ids = items.map((p) => p.userId);
  for (const key of ['principal', 'deputy', 'clerk', 'reader', 'teacher']) assert.ok(ids.includes(s.people[key]), key);
  assert.ok(!ids.includes(s.people.parent), 'a parent is app access');
  assert.ok(!ids.includes(s.people.pupil), 'a pupil is app access');

  const names = items.map((p) => p.name.toLowerCase());
  assert.deepEqual(names, [...names].sort());

  const teacher = items.find((p) => p.userId === s.people.teacher);
  assert.equal(teacher.status, 'active');
  assert.equal(teacher.staffId, s.staff.linked);
  assert.equal(teacher.grants.length, 1);
  assert.equal(teacher.grants[0].roleKey, 'class_teacher');
  assert.equal(teacher.grants[0].campusId, s.main);
  assert.equal(teacher.grants[0].campusName, 'MAIN campus');
  assert.equal(teacher.grants[0].ownSections, true);
  assert.equal(teacher.grants[0].validUntil, null);
  assert.ok(teacher.lastSignInAt, 'they signed in for this test');
});

test('search matches name, phone and email, ignoring case', async () => {
  const byName = await allPeople('principal', 'aARAV cLERK');
  assert.deepEqual(byName.map((p) => p.userId), [s.people.clerk]);
  const byEmail = await allPeople('principal', 'READER@people');
  assert.deepEqual(byEmail.map((p) => p.userId), [s.people.reader]);
  await owner.query('UPDATE app_user SET phone = $2 WHERE id = $1', [s.people.deputy, '+919811122233']);
  const byPhone = await allPeople('principal', '98111222');
  assert.deepEqual(byPhone.map((p) => p.userId), [s.people.deputy]);
  // A wildcard typed is a character, not a pattern.
  assert.deepEqual(await allPeople('principal', '%'), []);
});

test('paging by cursor walks everybody once', async () => {
  const whole = (await allPeople()).map((p) => p.userId);
  const walked = [];
  let cursor = null;
  do {
    const r = await get(`people?limit=2${cursor ? `&cursor=${cursor}` : ''}`, 'principal');
    assert.equal(r.status, 200);
    assert.ok(r.body.items.length <= 2);
    walked.push(...r.body.items.map((p) => p.userId));
    cursor = r.body.nextCursor;
  } while (cursor);
  assert.deepEqual(walked, whole);

  assert.equal((await get('people?cursor=not-ours', 'principal')).status, 400);
  assert.equal((await get('people?limit=500', 'principal')).status, 400);
});

test('another school’s people are invisible: zero rows across tenants', async () => {
  const ours = (await allPeople()).map((p) => p.userId);
  for (const id of Object.values(o.people)) assert.ok(!ours.includes(id));
  const theirs = (await allPeople('otherPrincipal')).map((p) => p.userId);
  for (const id of Object.values(s.people)) assert.ok(!theirs.includes(id));
  // Searching for them by name finds nobody.
  assert.deepEqual(await allPeople('principal', 'Zubin'), []);
});

// ------------------------------------------------------------ grantable roles

test('grantable roles leave out parent and pupil, and say why one is above the caller', async () => {
  const principal = await get('people/grantable-roles', 'principal');
  assert.equal(principal.status, 200);
  const keys = principal.body.items.map((r) => r.key);
  assert.ok(!keys.includes('parent') && !keys.includes('pupil'));
  assert.ok(principal.body.items.every((r) => r.grantable && r.why === null));

  const clerk = await get('people/grantable-roles', 'clerk');
  const teacher = clerk.body.items.find((r) => r.key === 'class_teacher');
  assert.equal(teacher.grantable, false);
  assert.match(teacher.why, /write on attendance; you hold read/);
  assert.equal(clerk.body.items.find((r) => r.key === 'reader').grantable, true);
});

// ------------------------------------------------------------------- add a login

test('a login by phone, as typed, is stored in E.164', async () => {
  const r = await post('people', 'principal', { name: 'Bina Phone', phone: '98765 43210' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.phone, '+919876543210');
  assert.equal(r.body.email, null);
  assert.equal(r.body.status, 'active');
  assert.deepEqual(r.body.grants, []);
  assert.equal(r.body.lastSignInAt, null);
  // A login holding nothing yet is on the list, ready to be given a role.
  assert.ok((await allPeople()).some((p) => p.userId === r.body.userId));
});

test('a login by email', async () => {
  const r = await post('people', 'principal', { name: 'Chitra Email', email: 'Chitra@People-School.example' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.email, 'chitra@people-school.example');
});

test('neither phone nor email, or a phone that is not one, is refused', async () => {
  assert.equal((await post('people', 'principal', { name: 'Nobody' })).status, 400);
  assert.equal((await post('people', 'principal', { name: 'Nobody', phone: '12' })).status, 400);
  assert.equal((await post('people', 'principal', { name: 'N', email: 'n@x.example' })).status, 400);
});

test('a phone or email that is already a login here is a 409 naming them', async () => {
  const byEmail = await post('people', 'principal', { name: 'Again', email: 'clerk@people-school.example' });
  assert.equal(byEmail.status, 409);
  assert.equal(byEmail.body.code, 'person_exists');
  assert.equal(byEmail.body.userId, s.people.clerk);

  const byPhone = await post('people', 'principal', { name: 'Again', phone: '+919876543210' });
  assert.equal(byPhone.status, 409);
  assert.equal(byPhone.body.code, 'person_exists');
});

test('the same email at another school is a different person', async () => {
  const r = await post('people', 'otherPrincipal', { name: 'Chitra Elsewhere', email: 'chitra@people-school.example' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('a login with a role, given in the same transaction', async () => {
  const r = await post('people', 'principal', {
    name: 'Deepa Teacher',
    email: 'deepa@people-school.example',
    roleId: s.roles.class_teacher,
    reach: { campusId: s.main, classIds: [s.classes.g8] },
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.grants.length, 1);
  assert.equal(r.body.grants[0].roleKey, 'class_teacher');
  assert.deepEqual(r.body.grants[0].classIds, [s.classes.g8]);
});

test('a login with a role above the giver’s own makes nothing at all', async () => {
  const r = await post('people', 'clerk', {
    name: 'Escalated',
    email: 'escalated@people-school.example',
    roleId: s.roles.class_teacher,
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'above_your_own');
  assert.equal(await one('SELECT id FROM app_user WHERE email = $1', ['escalated@people-school.example']), undefined);
});

test('a login for a staff record links the record to it', async () => {
  const r = await post('people', 'principal', {
    name: 'Fresh Hire',
    phone: '+919800000001',
    staffId: s.staff.fresh,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.staffId, s.staff.fresh);
  const row = await one('SELECT user_id FROM staff WHERE id = $1', [s.staff.fresh]);
  assert.equal(row.user_id, r.body.userId);

  const again = await post('people', 'principal', { name: 'Fresh Hire', phone: '+919800000002', staffId: s.staff.fresh });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'staff_has_login');

  const foreign = await post('people', 'principal', { name: 'Not ours', phone: '+919800000003', staffId: o.staff.fresh });
  // Another school's staff record is out of reach, in the words one that names nobody gets.
  assert.equal(foreign.status, 403);
  assert.equal(await one('SELECT id FROM app_user WHERE phone = $1', ['+919800000003']), undefined);
});

// -------------------------------------------------------------------- granting

async function freshPerson(name) {
  const r = await post('people', 'principal', { name, email: `${name.replace(/\W/g, '').toLowerCase()}@people-school.example` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.userId;
}

test('a role for the whole school', async () => {
  const userId = await freshPerson('Gita Whole');
  const r = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.campusId, null);
  assert.equal(r.body.campusName, null);
  assert.deepEqual(r.body.classIds, []);
  assert.equal(r.body.ownSections, false);
  const row = await one('SELECT branch_id, scope, granted_by FROM role_grant WHERE id = $1', [r.body.id]);
  assert.equal(row.branch_id, null);
  assert.equal(row.scope, null);
  assert.equal(row.granted_by, s.people.principal);
});

test('a role at a campus, narrowed to classes and subjects, ending on a date', async () => {
  const userId = await freshPerson('Hari Narrow');
  const r = await post(`people/${userId}/grants`, 'principal', {
    roleId: s.roles.class_teacher,
    reach: { campusId: s.main, classIds: [s.classes.g8, s.classes.g9], subjectIds: [s.subjects.maths], ownSections: true },
    validUntil: '2099-03-31',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.campusId, s.main);
  assert.equal(r.body.campusName, 'MAIN campus');
  assert.deepEqual([...r.body.classIds].sort(), [s.classes.g8, s.classes.g9].sort());
  assert.deepEqual(r.body.subjectIds, [s.subjects.maths]);
  assert.equal(r.body.ownSections, true);
  // Through the end of that day, India time.
  assert.equal(r.body.validUntil, '2099-03-31T18:30:00.000Z');

  const row = await one('SELECT branch_id, scope FROM role_grant WHERE id = $1', [r.body.id]);
  assert.equal(row.branch_id, s.main);
  assert.deepEqual([...row.scope.class_ids].sort(), [s.classes.g8, s.classes.g9].sort());
  assert.deepEqual(row.scope.subject_ids, [s.subjects.maths]);
  assert.equal(row.scope.own_sections, true);
});

test('an end date in the past is refused', async () => {
  const userId = await freshPerson('Indu Past');
  const r = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, validUntil: '2020-01-01' });
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'past_end');
});

test('the same role at the same campus twice is a 409', async () => {
  const userId = await freshPerson('Jaya Twice');
  const first = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { campusId: s.north } });
  assert.equal(first.status, 201);
  const again = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { campusId: s.north } });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'already_granted');
  assert.equal(again.body.grantId, first.body.id);
  // At another campus it is another grant.
  const elsewhere = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { campusId: s.main } });
  assert.equal(elsewhere.status, 201);
});

test('a role above the giver’s own is refused: above_your_own', async () => {
  const userId = await freshPerson('Kiran Above');
  const r = await post(`people/${userId}/grants`, 'clerk', { roleId: s.roles.class_teacher });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'above_your_own');
  assert.deepEqual(r.body.modules, ['attendance', 'student_records']);
  // The clerk may give what is within their own.
  const ok = await post(`people/${userId}/grants`, 'clerk', { roleId: s.roles.reader });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
});

test('a giver whose own grant is at one campus cannot give a role for the whole school', async () => {
  const head = await freshPerson('Lata Campus Head');
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
    [s.tenantId, head, s.roles.deputy, s.north],
  );
  await auth.setPassword(s.tenantId, head, PASSWORD);
  token.head = await signIn('people-school', 'latacampushead@people-school.example');
  const userId = await freshPerson('Mani Reach');
  const whole = await post(`people/${userId}/grants`, 'head', { roleId: s.roles.accounts });
  assert.equal(whole.status, 403);
  assert.equal(whole.body.code, 'above_your_own');
  const atTheirs = await post(`people/${userId}/grants`, 'head', { roleId: s.roles.accounts, reach: { campusId: s.north } });
  assert.equal(atTheirs.status, 201, JSON.stringify(atTheirs.body));
});

test('parent and pupil roles are app access’s, not this screen’s', async () => {
  const userId = await freshPerson('Nila Parent');
  for (const roleId of [s.roles.parent, s.roles.pupil]) {
    const r = await post(`people/${userId}/grants`, 'principal', { roleId });
    assert.equal(r.status, 422);
    assert.equal(r.body.code, 'not_grantable_here');
  }
});

test('a campus, class, subject or role of another school is refused', async () => {
  const userId = await freshPerson('Om Foreign');
  const campus = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { campusId: o.main } });
  assert.equal(campus.status, 422);
  assert.equal(campus.body.code, 'unknown_campus');
  const klass = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { classIds: [o.classes.g8] } });
  assert.equal(klass.status, 422);
  assert.equal(klass.body.code, 'unknown_class');
  const subject = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts, reach: { subjectIds: [o.subjects.maths] } });
  assert.equal(subject.status, 422);
  assert.equal(subject.body.code, 'unknown_subject');
  const role = await post(`people/${userId}/grants`, 'principal', { roleId: o.roles.accounts });
  assert.equal(role.status, 422);
  assert.equal(role.body.code, 'unknown_role');
  // A class of this school at another campus than the one named.
  const wrongCampus = await post(`people/${userId}/grants`, 'principal', {
    roleId: s.roles.accounts,
    reach: { campusId: s.main, classIds: [s.classes.north6] },
  });
  assert.equal(wrongCampus.status, 422);
  assert.equal(wrongCampus.body.code, 'unknown_class');
});

test('another school’s person cannot be given a role here', async () => {
  const r = await post(`people/${o.people.teacher}/grants`, 'principal', { roleId: s.roles.accounts });
  assert.equal(r.status, 404);
});

test('a pupil’s own login is never given a staff role', async () => {
  const r = await post(`people/${s.people.pupil}/grants`, 'principal', { roleId: s.roles.reader });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'pupil_login');
});

// --------------------------------------------------------------------- ending

test('ending a grant: 204, gone from the list, the row kept with its end', async () => {
  const userId = await freshPerson('Priya Ending');
  const keep = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.reader });
  const g = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts });
  const r = await del(`people/${userId}/grants/${g.body.id}`, 'principal');
  assert.equal(r.status, 204);
  const person = (await allPeople()).find((p) => p.userId === userId);
  assert.deepEqual(person.grants.map((x) => x.id), [keep.body.id]);
  const row = await one('SELECT valid_until <= now() AS ended FROM role_grant WHERE id = $1', [g.body.id]);
  assert.equal(row.ended, true);

  assert.equal((await del(`people/${userId}/grants/${g.body.id}`, 'principal')).status, 404);
  // An ended grant may be given again: the same row, in force from now.
  const again = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.accounts });
  assert.equal(again.status, 201, JSON.stringify(again.body));
  assert.equal(again.body.id, g.body.id);
  assert.equal(again.body.validUntil, null);
});

test('another school’s grant cannot be ended from here', async () => {
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [o.people.reader]);
  assert.equal((await del(`people/${o.people.reader}/grants/${grant.id}`, 'principal')).status, 404);
  const still = await one('SELECT valid_until FROM role_grant WHERE id = $1', [grant.id]);
  assert.equal(still.valid_until, null);
});

test('ending a role above the caller’s own is refused like giving one', async () => {
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [s.people.teacher]);
  const r = await del(`people/${s.people.teacher}/grants/${grant.id}`, 'clerk');
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'above_your_own');
});

test('nobody ends their own admin grant: own_admin', async () => {
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [s.people.principal]);
  const r = await del(`people/${s.people.principal}/grants/${grant.id}`, 'principal');
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'own_admin');
});

test('the school’s last admin grant is not ended: last_admin', async () => {
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [s.people.principal]);
  const r = await del(`people/${s.people.principal}/grants/${grant.id}`, 'deputy');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'last_admin');
  const still = await one('SELECT valid_until FROM role_grant WHERE id = $1', [grant.id]);
  assert.equal(still.valid_until, null);
});

test('a parent’s grant is not ended here', async () => {
  // Through somebody who is also a member of staff: a teacher who is a parent.
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [s.people.parent]);
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [s.tenantId, s.people.parent, s.roles.reader]);
  const r = await del(`people/${s.people.parent}/grants/${grant.id}`, 'principal');
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'not_grantable_here');
  // Holding a staff role, they are on the list, with both grants shown.
  const person = (await allPeople()).find((p) => p.userId === s.people.parent);
  assert.deepEqual(person.grants.map((g) => g.roleKey).sort(), ['parent', 'reader']);
});

test('ending somebody’s last role signs them out', async () => {
  const userId = await freshPerson('Ravi Last');
  const g = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.reader });
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  await signIn('people-school', 'ravilast@people-school.example');
  assert.equal((await del(`people/${userId}/grants/${g.body.id}`, 'principal')).status, 204);
  const open = await one('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  assert.equal(open.n, 0);
});

// ---------------------------------------------------------------- the record

test('every change is on the record, by whoever made it', async () => {
  const add = await post('people', 'principal', {
    name: 'Sita Audited',
    email: 'sita@people-school.example',
    roleId: s.roles.reader,
  });
  assert.equal(add.status, 201);
  const userId = add.body.userId;
  const grantId = add.body.grants[0].id;
  assert.equal((await del(`people/${userId}/grants/${grantId}`, 'principal')).status, 204);

  const { rows } = await owner.query(
    `SELECT action, entity_id, actor_user_id FROM audit_event
      WHERE tenant_id = $1 AND entity_id IN ($2, $3) ORDER BY occurred_at, action`,
    [s.tenantId, userId, grantId],
  );
  const actions = rows.map((r) => r.action);
  for (const action of ['app_user.created', 'role_grant.created', 'role_grant.ended', 'auth.sessions_revoked']) {
    assert.ok(actions.includes(action), `${action} in ${actions}`);
  }
  assert.ok(rows.every((r) => r.actor_user_id === s.people.principal));

  const linked = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'staff.login_linked' AND entity_id = $2`,
    [s.tenantId, s.staff.fresh],
  );
  assert.equal(linked.n, 1);
});

test('a failed audit write rolls everything back', async () => {
  for (const action of ['app_user.created', 'role_grant.created', 'staff.login_linked']) {
    const staffId = (
      await one(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category)
         VALUES ($1, $2, $3, 'Rolled Back', '2019-06-01', 'teaching') RETURNING id`,
        [s.tenantId, s.main, `EMP-RB-${action}`],
      )
    ).id;
    const email = `rollback-${action.replace(/\W/g, '')}@people-school.example`;
    await owner.query(`
      CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
    );
    try {
      const r = await post('people', 'principal', { name: 'Rolled Back', email, roleId: s.roles.reader, staffId });
      assert.equal(r.status, 500, `${action}: ${JSON.stringify(r.body)}`);
    } finally {
      await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_people_audit()');
    }
    assert.equal(await one('SELECT id FROM app_user WHERE email = $1', [email]), undefined, action);
    assert.equal((await one('SELECT user_id FROM staff WHERE id = $1', [staffId])).user_id, null, action);
  }

  // And ending: the grant stays in force.
  const userId = await freshPerson('Tara Rollback');
  const g = await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.reader });
  await owner.query(`
    CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'role_grant.ended' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
  await owner.query(
    'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
  );
  try {
    assert.equal((await del(`people/${userId}/grants/${g.body.id}`, 'principal')).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_people_audit()');
  }
  assert.equal((await one('SELECT valid_until FROM role_grant WHERE id = $1', [g.body.id])).valid_until, null);
});

// ------------------------------------------------------------ the gate, whole

test('a role given here opens what it carries, and ending it closes it again', async () => {
  // The teacher holds class_teacher: no roles_audit, so the people list is closed.
  assert.equal((await get('people', 'teacher')).status, 403);

  const given = await post(`people/${s.people.teacher}/grants`, 'principal', { roleId: s.roles.reader });
  assert.equal(given.status, 201, JSON.stringify(given.body));
  // Same token: permissions are read from role_grant on every request, not cached.
  assert.equal((await get('people', 'teacher')).status, 200);
  // Read, not write.
  assert.equal((await post('people', 'teacher', { name: 'Nope', email: 'nope@people-school.example' })).status, 403);

  assert.equal((await del(`people/${s.people.teacher}/grants/${given.body.id}`, 'principal')).status, 204);
  assert.equal((await get('people', 'teacher')).status, 403);
});

// --------------------------------------------------------------------- the door

test('signed out is a 401', async () => {
  assert.equal((await get('people', null)).status, 401);
  assert.equal((await get('people/grantable-roles', null)).status, 401);
  assert.equal((await post('people', null, { name: 'Anon', email: 'anon@x.example' })).status, 401);
});

test('without roles_audit it is a 403; with read only, writing is a 403', async () => {
  assert.equal((await get('people/grantable-roles', 'teacher')).status, 403);
  assert.equal((await get('people', 'reader')).status, 200);
  assert.equal((await post('people', 'reader', { name: 'Nope', email: 'nope2@people-school.example' })).status, 403);
  const grant = await one('SELECT id FROM role_grant WHERE user_id = $1', [s.people.clerk]);
  assert.equal((await del(`people/${s.people.clerk}/grants/${grant.id}`, 'reader')).status, 403);
  assert.equal((await post(`people/${s.people.clerk}/grants`, 'reader', { roleId: s.roles.reader })).status, 403);
});

// ------------------------------------------------------- editing (S4-API-65)

const patch = (path, who, payload) => call('PATCH', path, who, payload);

async function signInWhole(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  return { status: response.status, body: await response.json() };
}

async function refresh(refreshToken) {
  const response = await fetch(`${base}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
  return response.status;
}

const edits = async (userId) =>
  (
    await owner.query(
      `SELECT before, after, actor_user_id FROM audit_event
        WHERE tenant_id = $1 AND action = 'app_user.details_changed' AND entity_id = $2 ORDER BY occurred_at`,
      [s.tenantId, userId],
    )
  ).rows;

test('a name is changed, on the record, and nobody is signed out', async () => {
  const userId = await freshPerson('Uma Rename');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const signedIn = await signInWhole('people-school', 'umarename@people-school.example');
  assert.equal(signedIn.status, 200);

  const r = await patch(`people/${userId}`, 'principal', { name: '  Uma Renamed ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.userId, userId);
  assert.equal(r.body.name, 'Uma Renamed');
  assert.equal(r.body.email, 'umarename@people-school.example');
  assert.ok(Array.isArray(r.body.grants));

  const [edit] = await edits(userId);
  assert.deepEqual(edit.before, { fullName: 'Uma Rename' });
  assert.deepEqual(edit.after, { fullName: 'Uma Renamed' });
  assert.equal(edit.actor_user_id, s.people.principal);
  assert.equal(await refresh(signedIn.body.refreshToken), 200, 'a name alone ends nothing');
});

test('a changed phone ends every session of that login', async () => {
  const userId = await freshPerson('Vani Phone');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const signedIn = await signInWhole('people-school', 'vaniphone@people-school.example');
  assert.equal(signedIn.status, 200);

  const r = await patch(`people/${userId}`, 'principal', { phone: '098765 11111' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.phone, '+919876511111');

  assert.equal(await refresh(signedIn.body.refreshToken), 401);
  const sessions = await owner.query('SELECT revoked_at, revoked_reason FROM auth_session WHERE user_id = $1', [userId]);
  assert.ok(sessions.rows.length > 0);
  for (const row of sessions.rows) {
    assert.ok(row.revoked_at);
    assert.equal(row.revoked_reason, 'identity_changed');
  }
  const [edit] = await edits(userId);
  assert.deepEqual(edit.before, { phone: null });
  assert.deepEqual(edit.after, { phone: '+919876511111' });
  const revoked = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'auth.sessions_revoked' AND entity_id = $2`,
    [s.tenantId, userId],
  );
  assert.equal(revoked.n, 1);
});

test('a changed email is stored lowercased, signs in, and the old one no longer does', async () => {
  const userId = await freshPerson('Wasim Email');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const signedIn = await signInWhole('people-school', 'wasimemail@people-school.example');
  assert.equal(signedIn.status, 200);

  const r = await patch(`people/${userId}`, 'principal', { email: 'Wasim.New@People-School.example' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.email, 'wasim.new@people-school.example');
  assert.equal(await refresh(signedIn.body.refreshToken), 401);
  assert.equal((await signInWhole('people-school', 'wasimemail@people-school.example')).status, 401);
  assert.equal((await signInWhole('people-school', 'wasim.new@people-school.example')).status, 200);
  const [edit] = await edits(userId);
  assert.deepEqual(edit.before, { email: 'wasimemail@people-school.example' });
  assert.deepEqual(edit.after, { email: 'wasim.new@people-school.example' });
});

test('a phone or an email may be cleared, but never both: needs_phone_or_email', async () => {
  const userId = await freshPerson('Xena Clear');
  const withPhone = await patch(`people/${userId}`, 'principal', { phone: '+919876522222' });
  assert.equal(withPhone.status, 200, JSON.stringify(withPhone.body));

  const noPhone = await patch(`people/${userId}`, 'principal', { phone: null });
  assert.equal(noPhone.status, 200, JSON.stringify(noPhone.body));
  assert.equal(noPhone.body.phone, null);
  assert.equal(noPhone.body.email, 'xenaclear@people-school.example');

  const neither = await patch(`people/${userId}`, 'principal', { email: null });
  assert.equal(neither.status, 422);
  assert.equal(neither.body.code, 'needs_phone_or_email');
  const both = await patch(`people/${userId}`, 'principal', { phone: null, email: null });
  assert.equal(both.status, 422);
  assert.equal(both.body.code, 'needs_phone_or_email');
  const row = await one('SELECT phone, email FROM app_user WHERE id = $1', [userId]);
  assert.deepEqual(row, { phone: null, email: 'xenaclear@people-school.example' });

  // Swapping one for the other in one request is fine.
  const swapped = await patch(`people/${userId}`, 'principal', { phone: '9876533333', email: null });
  assert.equal(swapped.status, 200, JSON.stringify(swapped.body));
  assert.equal(swapped.body.email, null);
  assert.equal(swapped.body.phone, '+919876533333');
});

test('another login’s phone or email is a 409, email ignoring case', async () => {
  const userId = await freshPerson('Yamini Taken');
  const holder = await post('people', 'principal', { name: 'Phone Holder', phone: '+919876544444' });
  assert.equal(holder.status, 201);

  const phone = await patch(`people/${userId}`, 'principal', { phone: '98765 44444' });
  assert.equal(phone.status, 409);
  assert.equal(phone.body.code, 'phone_taken');
  const email = await patch(`people/${userId}`, 'principal', { email: 'CLERK@People-School.EXAMPLE' });
  assert.equal(email.status, 409);
  assert.equal(email.body.code, 'email_taken');
  const row = await one('SELECT phone, email FROM app_user WHERE id = $1', [userId]);
  assert.deepEqual(row, { phone: null, email: 'yaminitaken@people-school.example' });

  // Their own, sent again, is no conflict and no change: nothing is written.
  const same = await patch(`people/${userId}`, 'principal', { email: 'YaminiTaken@people-school.example' });
  assert.equal(same.status, 200, JSON.stringify(same.body));
  assert.deepEqual(await edits(userId), []);

  // Another school's login with that email is a different person.
  const elsewhere = await patch(`people/${userId}`, 'principal', { email: 'principal@other-school.example' });
  assert.equal(elsewhere.status, 200, JSON.stringify(elsewhere.body));
});

test('a malformed edit is a 400', async () => {
  const userId = await freshPerson('Zara Malformed');
  for (const payload of [{}, { phone: '12' }, { phone: '' }, { email: 'not-an-email' }, { name: 'Z' }, { name: null }, { status: 'disabled' }]) {
    const r = await patch(`people/${userId}`, 'principal', payload);
    assert.equal(r.status, 400, `${JSON.stringify(payload)}: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await patch('people/not-a-uuid', 'principal', { name: 'Fine Name' })).status, 400);
});

test('editing somebody who holds a role above the editor’s own is refused: above_your_own', async () => {
  // The clerk manages people (roles_audit W) but could not give the principal role.
  const r = await patch(`people/${s.people.principal}`, 'clerk', { email: 'clerk-owns-this@people-school.example' });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'above_your_own');
  const row = await one('SELECT email FROM app_user WHERE id = $1', [s.people.principal]);
  assert.equal(row.email, 'principal@people-school.example');
  // A name too: the rule is about the person, not the field.
  assert.equal((await patch(`people/${s.people.principal}`, 'clerk', { name: 'Renamed By Clerk' })).status, 403);

  // Somebody holding only roles within the clerk's own is theirs to edit, and so is a login holding nothing.
  const reader = await freshPerson('Abha Reader');
  assert.equal((await post(`people/${reader}/grants`, 'principal', { roleId: s.roles.reader })).status, 201);
  assert.equal((await patch(`people/${reader}`, 'clerk', { name: 'Abha Reads' })).status, 200);
  const bare = await freshPerson('Bela Bare');
  assert.equal((await patch(`people/${bare}`, 'clerk', { name: 'Bela Still Bare' })).status, 200);
});

test('editing oneself is allowed', async () => {
  const r = await patch(`people/${s.people.clerk}`, 'clerk', { name: 'Aarav Clerk Senior' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Aarav Clerk Senior');
  const [edit] = await edits(s.people.clerk);
  assert.equal(edit.actor_user_id, s.people.clerk);
});

test('a parent’s or a pupil’s login is app access’s: not_editable_here', async () => {
  const parentOnly = (
    await one(
      `INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'Only A Parent', '+919876555555', 'active') RETURNING id`,
      [s.tenantId],
    )
  ).id;
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
    s.tenantId,
    parentOnly,
    s.roles.parent,
    s.main,
    JSON.stringify({ own_children: true }),
  ]);
  for (const userId of [parentOnly, s.people.pupil]) {
    const r = await patch(`people/${userId}`, 'principal', { phone: '+919876566666' });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.code, 'not_editable_here');
  }
  assert.equal((await one('SELECT phone FROM app_user WHERE id = $1', [parentOnly])).phone, '+919876555555');
});

test('another school’s person is not found, and untouched', async () => {
  const r = await patch(`people/${o.people.teacher}`, 'principal', { name: 'Hijacked' });
  assert.equal(r.status, 404);
  const unknown = await patch(`people/${randomUUID()}`, 'principal', { name: 'Nobody At All' });
  assert.equal(unknown.status, 404);
  const row = await one('SELECT full_name FROM app_user WHERE id = $1', [o.people.teacher]);
  assert.equal(row.full_name, 'Zubin Teacher');
  const trail = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE action = 'app_user.details_changed' AND entity_id = $1`,
    [o.people.teacher],
  );
  assert.equal(trail.n, 0);
});

test('a failed audit write leaves the person and their sessions as they were', async () => {
  for (const action of ['app_user.details_changed', 'auth.sessions_revoked']) {
    const userId = await freshPerson(`Rolled Edit ${action.replace(/\W/g, '')}`);
    const email = `rollededit${action.replace(/\W/g, '').toLowerCase()}@people-school.example`;
    await auth.setPassword(s.tenantId, userId, PASSWORD);
    const signedIn = await signInWhole('people-school', email);
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
    await owner.query(`
      CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
    );
    try {
      const r = await patch(`people/${userId}`, 'principal', { name: 'Never Saved', phone: '+919876577777' });
      assert.equal(r.status, 500, `${action}: ${JSON.stringify(r.body)}`);
    } finally {
      await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_people_audit()');
    }
    const row = await one('SELECT full_name, phone FROM app_user WHERE id = $1', [userId]);
    assert.notEqual(row.full_name, 'Never Saved', action);
    assert.equal(row.phone, null, action);
    assert.equal(await refresh(signedIn.body.refreshToken), 200, `${action}: the session was not ended`);
  }
});

test('editing needs roles_audit W, and a sign-in', async () => {
  const target = s.people.teacher;
  assert.equal((await patch(`people/${target}`, 'reader', { name: 'Read Only Edit' })).status, 403);
  assert.equal((await patch(`people/${target}`, 'teacher', { name: 'No Module Edit' })).status, 403);
  assert.equal((await patch(`people/${target}`, null, { name: 'Anonymous Edit' })).status, 401);
  assert.equal((await one('SELECT full_name FROM app_user WHERE id = $1', [target])).full_name, 'Aarav Teacher');
});

// ------------------------------------------- getting in (S4-API-66): passwords

/** Every audit row about a login, as text: what a secret must never appear in. */
const trailText = async (userId) =>
  JSON.stringify(
    (
      await owner.query(
        `SELECT action, summary, before, after, reason FROM audit_event WHERE tenant_id = $1 AND entity_id = $2`,
        [s.tenantId, userId],
      )
    ).rows,
  );

async function signInWith(slug, email, password) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function signInByPhone(slug, phone) {
  const { LoggingOtpSender } = await import('../dist/auth/index.js');
  const asked = await fetch(`${base}/v1/auth/otp/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone }),
  });
  assert.equal(asked.status, 202, await asked.text());
  const response = await fetch(`${base}/v1/auth/otp/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone, code: LoggingOtpSender.lastCodeFor(phone) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const changeMine = (who, payload) => post('me/password', who, payload);

test('a login added by email is given a temporary password, shown once, that signs in and can be changed', async () => {
  const add = await post('people', 'principal', { name: 'Tanvi Temp', email: 'Tanvi.Temp@people-school.example', roleId: s.roles.reader });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const temp = add.body.temporaryPassword;
  assert.equal(typeof temp, 'string');
  assert.ok(temp.length >= 10, temp);
  // Only its hash is kept.
  const stored = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [add.body.userId]);
  assert.match(stored.password_hash, /^scrypt\$/);
  assert.ok(!stored.password_hash.includes(temp));

  const first = await signInWith('people-school', 'tanvi.temp@people-school.example', temp);
  assert.equal(first.status, 200, JSON.stringify(first.body));

  const changed = await changeMine(first.body.accessToken, { current: temp, next: 'my own long passphrase' });
  assert.equal(changed.status, 204, JSON.stringify(changed.body));
  assert.equal((await signInWith('people-school', 'tanvi.temp@people-school.example', temp)).status, 401);
  assert.equal((await signInWith('people-school', 'tanvi.temp@people-school.example', 'my own long passphrase')).status, 200);

  const created = await one(
    `SELECT after FROM audit_event WHERE tenant_id = $1 AND action = 'app_user.created' AND entity_id = $2`,
    [s.tenantId, add.body.userId],
  );
  assert.equal(created.after.temporaryPasswordIssued, true);
  const text = await trailText(add.body.userId);
  assert.ok(!text.includes(temp), 'the temporary password is in no audit row');
  assert.ok(!text.includes('my own long passphrase'), 'nor the new one');
  assert.match(text, /auth\.password_changed/);
});

test('a login added by phone alone is given no password', async () => {
  const add = await post('people', 'principal', { name: 'Uday Phone Only', phone: '+919811100001' });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  assert.equal(add.body.temporaryPassword, null);
  assert.equal(await one('SELECT user_id FROM user_credential WHERE user_id = $1', [add.body.userId]), undefined);
  const created = await one(
    `SELECT after FROM audit_event WHERE tenant_id = $1 AND action = 'app_user.created' AND entity_id = $2`,
    [s.tenantId, add.body.userId],
  );
  assert.equal(created.after.temporaryPasswordIssued, false);
});

test('a reset gives a new temporary password: the old one is refused, every session ends', async () => {
  const userId = await freshPerson('Vikram Reset');
  assert.equal((await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.reader })).status, 201);
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const signedIn = await signInWith('people-school', 'vikramreset@people-school.example', PASSWORD);
  assert.equal(signedIn.status, 200);

  const r = await post(`people/${userId}/password-reset`, 'principal');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.login, 'vikramreset@people-school.example');
  assert.ok(r.body.temporaryPassword.length >= 10);

  assert.equal((await signInWith('people-school', 'vikramreset@people-school.example', PASSWORD)).status, 401);
  assert.equal(await refresh(signedIn.body.refreshToken), 401);
  const sessions = await owner.query('SELECT revoked_reason FROM auth_session WHERE user_id = $1 ORDER BY issued_at', [userId]);
  assert.equal(sessions.rows[0].revoked_reason, 'password_reset');
  assert.equal(
    (await signInWith('people-school', 'vikramreset@people-school.example', r.body.temporaryPassword)).status,
    200,
  );

  const reset = await one(
    `SELECT actor_user_id, after FROM audit_event WHERE tenant_id = $1 AND action = 'auth.password_reset' AND entity_id = $2`,
    [s.tenantId, userId],
  );
  assert.equal(reset.actor_user_id, s.people.principal);
  assert.deepEqual(reset.after, { login: 'vikramreset@people-school.example' });
  assert.ok(!(await trailText(userId)).includes(r.body.temporaryPassword));
});

test('a reset lifts a lock from failed sign-ins', async () => {
  const userId = await freshPerson('Wren Locked');
  await owner.query("UPDATE user_credential SET failed_attempts = 10, locked_until = now() + interval '1 hour' WHERE user_id = $1", [userId]);
  const r = await post(`people/${userId}/password-reset`, 'principal');
  assert.equal(r.status, 200);
  assert.equal((await signInWith('people-school', 'wrenlocked@people-school.example', r.body.temporaryPassword)).status, 200);
});

test('a reset is refused: no_email, use_change_password, above_your_own, not_editable_here', async () => {
  const phoneOnly = await post('people', 'principal', { name: 'Xavier Phone', phone: '+919811100002' });
  const noEmail = await post(`people/${phoneOnly.body.userId}/password-reset`, 'principal');
  assert.equal(noEmail.status, 422);
  assert.equal(noEmail.body.code, 'no_email');

  const own = await post(`people/${s.people.principal}/password-reset`, 'principal');
  assert.equal(own.status, 422);
  assert.equal(own.body.code, 'use_change_password');

  const before = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [s.people.principal]);
  const above = await post(`people/${s.people.principal}/password-reset`, 'clerk');
  assert.equal(above.status, 403);
  assert.equal(above.body.code, 'above_your_own');
  assert.equal((await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [s.people.principal])).password_hash, before.password_hash);

  const pupil = await post(`people/${s.people.pupil}/password-reset`, 'principal');
  assert.equal(pupil.status, 422);
  assert.equal(pupil.body.code, 'not_editable_here');
});

test('another school’s person cannot be reset, disabled or enabled from here', async () => {
  const before = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [o.people.teacher]);
  for (const action of ['password-reset', 'disable', 'enable']) {
    assert.equal((await post(`people/${o.people.teacher}/${action}`, 'principal')).status, 404, action);
    assert.equal((await post(`people/${randomUUID()}/${action}`, 'principal')).status, 404, action);
  }
  assert.equal((await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [o.people.teacher])).password_hash, before.password_hash);
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [o.people.teacher])).status, 'active');
});

test('a failed audit write on a reset leaves the old password and the sessions as they were', async () => {
  for (const action of ['auth.password_reset', 'auth.sessions_revoked']) {
    const userId = await freshPerson(`Rolled Reset ${action.replace(/\W/g, '')}`);
    const email = `rolledreset${action.replace(/\W/g, '').toLowerCase()}@people-school.example`;
    await auth.setPassword(s.tenantId, userId, PASSWORD);
    const signedIn = await signInWith('people-school', email, PASSWORD);
    assert.equal(signedIn.status, 200);
    await owner.query(`
      CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
    );
    try {
      assert.equal((await post(`people/${userId}/password-reset`, 'principal')).status, 500, action);
    } finally {
      await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_people_audit()');
    }
    assert.equal(await refresh(signedIn.body.refreshToken), 200, `${action}: the session was not ended`);
    assert.equal((await signInWith('people-school', email, PASSWORD)).status, 200, `${action}: the old password works`);
  }
});

// ------------------------------------------- changing one's own (S4-API-66)

test('changing one’s own password: wrong current, too short and the same one are refused', async () => {
  const userId = await freshPerson('Yash Change');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const me = (await signInWith('people-school', 'yashchange@people-school.example', PASSWORD)).body.accessToken;

  const wrong = await changeMine(me, { current: 'not the password at all', next: 'a brand new passphrase' });
  assert.equal(wrong.status, 422);
  assert.equal(wrong.body.code, 'wrong_current');
  const missing = await changeMine(me, { next: 'a brand new passphrase' });
  assert.equal(missing.status, 422);
  assert.equal(missing.body.code, 'wrong_current');
  const short = await changeMine(me, { current: PASSWORD, next: 'short' });
  assert.equal(short.status, 422);
  assert.equal(short.body.code, 'too_short');
  const same = await changeMine(me, { current: PASSWORD, next: PASSWORD });
  assert.equal(same.status, 422);
  assert.equal(same.body.code, 'same');
  assert.equal((await changeMine(me, { current: PASSWORD })).status, 400);

  // Wrong guesses count towards the sign-in lock, and are on the record.
  const credential = await one('SELECT failed_attempts FROM user_credential WHERE user_id = $1', [userId]);
  assert.equal(credential.failed_attempts, 2);
  const failed = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'auth.password_change_failed' AND entity_id = $2`,
    [s.tenantId, userId],
  );
  assert.equal(failed.n, 2);
  assert.equal((await signInWith('people-school', 'yashchange@people-school.example', PASSWORD)).status, 200);
});

test('changing one’s own password ends every other session and keeps this one', async () => {
  const userId = await freshPerson('Zoya Sessions');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const here = await signInWith('people-school', 'zoyasessions@people-school.example', PASSWORD);
  const elsewhere = await signInWith('people-school', 'zoyasessions@people-school.example', PASSWORD);

  const r = await changeMine(here.body.accessToken, { current: PASSWORD, next: 'zoya’s new passphrase' });
  assert.equal(r.status, 204, JSON.stringify(r.body));
  // This one first: presenting a revoked refresh token ends every session, as reuse.
  assert.equal(await refresh(here.body.refreshToken), 200, 'this session kept');
  assert.equal(await refresh(elsewhere.body.refreshToken), 401, 'the other session ended');
  const reasons = await owner.query('SELECT revoked_reason FROM auth_session WHERE user_id = $1 ORDER BY issued_at', [userId]);
  assert.equal(reasons.rows[1].revoked_reason, 'password_changed');
  assert.equal((await signInWith('people-school', 'zoyasessions@people-school.example', PASSWORD)).status, 401);
  assert.equal((await signInWith('people-school', 'zoyasessions@people-school.example', 'zoya’s new passphrase')).status, 200);
  assert.ok(!(await trailText(userId)).includes('zoya’s new passphrase'));
});

test('a login with no password yet may set its first, once, without a current one', async () => {
  const userId = (
    await one(
      `INSERT INTO app_user (tenant_id, full_name, phone, email, status) VALUES ($1, 'Anil First', '+919811100003', 'anilfirst@people-school.example', 'active') RETURNING id`,
      [s.tenantId],
    )
  ).id;
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [s.tenantId, userId, s.roles.reader]);
  const byCode = await signInByPhone('people-school', '+919811100003');
  assert.equal(byCode.status, 200, JSON.stringify(byCode.body));

  const set = await changeMine(byCode.body.accessToken, { next: 'anil’s first passphrase' });
  assert.equal(set.status, 204, JSON.stringify(set.body));
  assert.equal((await signInWith('people-school', 'anilfirst@people-school.example', 'anil’s first passphrase')).status, 200);
  const action = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'auth.password_set' AND entity_id = $2`,
    [s.tenantId, userId],
  );
  assert.equal(action.n, 1);

  // Now there is one, it has to be given.
  const again = await changeMine(byCode.body.accessToken, { next: 'another passphrase here' });
  assert.equal(again.status, 422);
  assert.equal(again.body.code, 'wrong_current');
});

test('changing a password needs a sign-in, and a failed audit write changes nothing', async () => {
  assert.equal((await changeMine(null, { current: PASSWORD, next: 'whatever passphrase' })).status, 401);

  const userId = await freshPerson('Bhanu Rollback');
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const me = (await signInWith('people-school', 'bhanurollback@people-school.example', PASSWORD)).body.accessToken;
  await owner.query(`
    CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'auth.password_changed' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
  await owner.query(
    'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
  );
  try {
    assert.equal((await changeMine(me, { current: PASSWORD, next: 'never saved passphrase' })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_people_audit()');
  }
  assert.equal((await signInWith('people-school', 'bhanurollback@people-school.example', PASSWORD)).status, 200);
});

// ------------------------------------------ a leaver (S4-API-66): disable/enable

test('a disabled login cannot sign in by password or code, its sessions end, and its token reaches nothing', async () => {
  const userId = await freshPerson('Charu Leaver');
  await post(`people/${userId}/grants`, 'principal', { roleId: s.roles.reader });
  await patch(`people/${userId}`, 'principal', { phone: '+919811100004' });
  await auth.setPassword(s.tenantId, userId, PASSWORD);
  const signedIn = await signInWith('people-school', 'charuleaver@people-school.example', PASSWORD);
  assert.equal(signedIn.status, 200);
  assert.equal((await get('people', signedIn.body.accessToken)).status, 200);

  const r = await post(`people/${userId}/disable`, 'principal');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'disabled');
  assert.equal(r.body.grants.length, 1, 'grants are kept');

  assert.equal((await signInWith('people-school', 'charuleaver@people-school.example', PASSWORD)).status, 401);
  assert.equal((await signInByPhone('people-school', '+919811100004')).status, 401);
  assert.equal(await refresh(signedIn.body.refreshToken), 401);
  assert.equal((await get('people', signedIn.body.accessToken)).status, 403, 'a token issued before reaches nothing');
  assert.equal((await changeMine(signedIn.body.accessToken, { current: PASSWORD, next: 'a leaver’s new one' })).status, 401);
  const sessions = await owner.query('SELECT revoked_reason FROM auth_session WHERE user_id = $1', [userId]);
  assert.ok(sessions.rows.length > 0 && sessions.rows.every((row) => row.revoked_reason === 'disabled'));

  const listed = (await allPeople()).find((p) => p.userId === userId);
  assert.equal(listed.status, 'disabled');

  // Again: nothing changes, nothing written.
  assert.equal((await post(`people/${userId}/disable`, 'principal')).body.status, 'disabled');
  const disabled = await one(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'app_user.disabled' AND entity_id = $2`,
    [s.tenantId, userId],
  );
  assert.equal(disabled.n, 1);

  const back = await post(`people/${userId}/enable`, 'principal');
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.status, 'active');
  const again = await signInWith('people-school', 'charuleaver@people-school.example', PASSWORD);
  assert.equal(again.status, 200);
  assert.equal((await get('people', again.body.accessToken)).status, 200, 'with the roles it kept');

  const rows = (
    await owner.query(
      `SELECT action, before, after, actor_user_id FROM audit_event
        WHERE tenant_id = $1 AND entity_id = $2 AND action IN ('app_user.disabled', 'app_user.enabled') ORDER BY occurred_at`,
      [s.tenantId, userId],
    )
  ).rows;
  assert.deepEqual(rows.map((x) => x.action), ['app_user.disabled', 'app_user.enabled']);
  assert.deepEqual(rows[0].after, { status: 'disabled' });
  assert.deepEqual(rows[1].after, { status: 'active' });
  assert.ok(rows.every((x) => x.actor_user_id === s.people.principal));
});

test('disabling is refused: not_yourself, above_your_own, last_admin, not_editable_here', async () => {
  const self = await post(`people/${s.people.principal}/disable`, 'principal');
  assert.equal(self.status, 403);
  assert.equal(self.body.code, 'not_yourself');

  const above = await post(`people/${s.people.principal}/disable`, 'clerk');
  assert.equal(above.status, 403);
  assert.equal(above.body.code, 'above_your_own');

  // The deputy may manage the principal, but the principal is the school's only admin.
  const last = await post(`people/${s.people.principal}/disable`, 'deputy');
  assert.equal(last.status, 409);
  assert.equal(last.body.code, 'last_admin');
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [s.people.principal])).status, 'active');

  // A second principal, disabled, does not count: the first is still the last active one.
  const second = await freshPerson('Devika Second Principal');
  assert.equal((await post(`people/${second}/grants`, 'principal', { roleId: s.roles.principal })).status, 201);
  const ok = await post(`people/${second}/disable`, 'deputy');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await post(`people/${s.people.principal}/disable`, 'deputy')).body.code, 'last_admin');
  assert.equal((await post(`people/${second}/enable`, 'deputy')).status, 200);

  const pupil = await post(`people/${s.people.pupil}/disable`, 'principal');
  assert.equal(pupil.status, 422);
  assert.equal(pupil.body.code, 'not_editable_here');
});

test('a failed audit write leaves a login enabled and its sessions open', async () => {
  for (const action of ['app_user.disabled', 'auth.sessions_revoked']) {
    const userId = await freshPerson(`Rolled Disable ${action.replace(/\W/g, '')}`);
    const email = `rolleddisable${action.replace(/\W/g, '').toLowerCase()}@people-school.example`;
    await auth.setPassword(s.tenantId, userId, PASSWORD);
    const signedIn = await signInWith('people-school', email, PASSWORD);
    await owner.query(`
      CREATE FUNCTION refuse_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_people_audit()',
    );
    try {
      assert.equal((await post(`people/${userId}/disable`, 'principal')).status, 500, action);
    } finally {
      await owner.query('DROP TRIGGER refuse_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_people_audit()');
    }
    assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [userId])).status, 'invited', action);
    assert.equal(await refresh(signedIn.body.refreshToken), 200, `${action}: the session was not ended`);
  }
});

test('resetting, disabling and enabling need roles_audit W, and a sign-in', async () => {
  const target = s.people.teacher;
  for (const action of ['password-reset', 'disable', 'enable']) {
    assert.equal((await post(`people/${target}/${action}`, 'reader')).status, 403, action);
    assert.equal((await post(`people/${target}/${action}`, 'teacher')).status, 403, action);
    assert.equal((await post(`people/${target}/${action}`, null)).status, 401, action);
    assert.equal((await post(`people/not-a-uuid/${action}`, 'principal')).status, 400, action);
  }
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [target])).status, 'active');
});
