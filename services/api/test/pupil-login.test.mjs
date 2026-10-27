import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Pupils get app logins from their records (S3-API-23).
 *
 * S3-API-15 built the pupil preset and the own_record scope, and only the seed
 * gave a pupil a login. What is proved here: a school gives an enrolled pupil
 * of age a login from their record, linked through student.user_id and
 * holding the pupil role narrowed to their own record, and the pupil signs in
 * and sees exactly themselves; the login is never somebody else's - not a
 * parent's, a teacher's, another pupil's, nor another school's - and a pupil's
 * login never becomes a parent's or a teacher's either; reach and permission
 * are asked first; age, enrolment and a missing role are refused with
 * nothing written; removal takes it all away; and every step is audited.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pupil_login_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const ASHA = '+919822200001';
const ASHA_NEW = '+919822200002';
const RAVI = '+919822200003';
const MEERA = '+919822200009';
const STAFF = '+919822200010';

let owner;
let app;
let base;
let LoggingOtpSender;
const token = {};
const id = {};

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
  delete process.env.SMS_PROVIDER;

  await buildSchools();

  LoggingOtpSender = (await import('../dist/auth/index.js')).LoggingOtpSender;
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await signIn('pupil-a', 'principal@a.example');
  token.teacher = await signIn('pupil-a', 'teacher@a.example');
  token.viewer = await signIn('pupil-a', 'viewer@a.example');
  token.principalB = await signIn('pupil-b', 'principal@b.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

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

/** The student app's sign-in: a code to the phone, then the code back. */
async function signInByPhone(slug, phone) {
  const asked = await fetch(`${base}/v1/auth/otp/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone }),
  });
  assert.equal(asked.status, 202, await asked.text());
  const code = LoggingOtpSender.lastCodeFor(phone);
  const response = await fetch(`${base}/v1/auth/otp/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone, code }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const refresh = (refreshToken) =>
  fetch(`${base}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });

const call = async (method, path, who, payload) => {
  const bearer = typeof who === 'string' && who.length > 40 ? who : token[who];
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const auditCount = async (tenant) =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [tenant]))
    .rows[0].n;

const userIdOf = async (studentId) =>
  (await owner.query('SELECT user_id FROM student WHERE id = $1', [studentId])).rows[0].user_id;

async function buildSchools() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const school = async (slug, name) => {
    const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
      slug,
      name,
    ]);
    const b = await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.rows[0].id],
    );
    return { tenant: t.rows[0].id, branch: b.rows[0].id };
  };
  const a = await school('pupil-a', 'Pupil School A');
  const b = await school('pupil-b', 'Pupil School B');
  id.a = a;
  id.b = b;

  const user = async (tenant, email, phone = null) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id",
      [tenant, email ?? phone, email, phone],
    );
    if (email) await auth.setPassword(tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (tenant, key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenant, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
        [tenant, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const grant = (tenant, userId, roleId, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenant, userId, roleId, branchId, scope],
    );

  // School A: a principal, a class teacher of section A, a reader, and the
  // pupil and parent presets.
  id.principal = await user(a.tenant, 'principal@a.example');
  id.teacher = await user(a.tenant, 'teacher@a.example', STAFF);
  id.viewer = await user(a.tenant, 'viewer@a.example');
  const principal = await role(a.tenant, 'principal', [['student_records', 'W']]);
  const teacher = await role(a.tenant, 'class_teacher', [['student_records', 'W']]);
  const viewer = await role(a.tenant, 'viewer', [['student_records', 'R']]);
  id.pupilRoleA = await role(a.tenant, 'pupil', [['student_records', 'R']]);
  await role(a.tenant, 'parent', [['student_records', 'R']]);
  await grant(a.tenant, id.principal, principal);
  await grant(a.tenant, id.teacher, teacher, a.branch, { own_sections: true });
  await grant(a.tenant, id.viewer, viewer);

  const { rows: cls } = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 10', 10) RETURNING id`,
    [a.tenant, a.branch],
  );
  const section = async (name, teacherId = null) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [a.tenant, cls[0].id, name, teacherId],
    );
    return rows[0].id;
  };
  const sectionA = await section('A', id.teacher);
  const sectionB = await section('B');

  let admission = 0;
  const student = async (tenant, branch, name, sectionId, born, status = 'enrolled') => {
    admission += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, date_of_birth, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenant, branch, `ADM-${admission}`, name, sectionId, born, status],
    );
    return rows[0].id;
  };
  id.asha = await student(a.tenant, a.branch, 'Asha Sharma', sectionA, '2011-04-01');
  id.ravi = await student(a.tenant, a.branch, 'Ravi Sharma', sectionA, '2011-09-12');
  id.kiran = await student(a.tenant, a.branch, 'Kiran Rao', sectionB, '2011-01-20');
  id.tiny = await student(a.tenant, a.branch, 'Tara Rao', sectionB, '2019-06-01');
  id.nodob = await student(a.tenant, a.branch, 'Neel Das', sectionB, null);
  id.gone = await student(a.tenant, a.branch, 'Gita Bose', sectionB, '2010-02-02', 'withdrawn');

  // Meera is a parent here, with a login of her own.
  id.meera = await user(a.tenant, null, MEERA);
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, 'Mother', true)`,
    [a.tenant, id.kiran, id.meera],
  );

  // School B: a principal, one pupil of age, and - to begin with - no pupil role.
  id.principalB = await user(b.tenant, 'principal@b.example');
  const principalB = await role(b.tenant, 'principal', [['student_records', 'W']]);
  await grant(b.tenant, id.principalB, principalB);
  id.bina = await student(b.tenant, b.branch, 'Bina Sharma', null, '2011-03-03');
}

// ------------------------------------------------------------- granting

test('a pupil given a login signs in and sees exactly their own record', async () => {
  const before = await call('GET', `students/${id.asha}/login`, 'principal');
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.appStatus, 'none');
  assert.equal(before.body.userId, null);
  assert.equal(before.body.hasPupilRole, false);

  const set = await call('PUT', `students/${id.asha}/login`, 'principal', { phone: '98222 00001' });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.userCreated, true);
  assert.equal(set.body.phone, ASHA);
  assert.equal(set.body.appStatus, 'invited');
  assert.equal(set.body.hasPupilRole, true);
  // No DLT sender is registered, so the welcome cannot go - and the grant
  // does not fail because of it.
  assert.equal(set.body.welcome.status, 'not_sent');
  id.ashaUser = set.body.userId;
  assert.equal(await userIdOf(id.asha), id.ashaUser);

  // The pupil preset at the child's campus, narrowed to their own record.
  const { rows: grants } = await owner.query(
    'SELECT role_id, branch_id, scope, granted_by FROM role_grant WHERE user_id = $1',
    [id.ashaUser],
  );
  assert.deepEqual(grants, [
    { role_id: id.pupilRoleA, branch_id: id.a.branch, scope: { own_record: true }, granted_by: id.principal },
  ]);

  const signedIn = await signInByPhone('pupil-a', ASHA);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  token.asha = signedIn.body.accessToken;
  token.ashaRefresh = signedIn.body.refreshToken;

  const roster = await call('GET', 'students', 'asha');
  assert.equal(roster.status, 200, JSON.stringify(roster.body));
  assert.deepEqual(roster.body.items.map((s) => s.id), [id.asha]);
  assert.equal((await call('GET', `students/${id.ravi}`, 'asha')).status, 403);
  assert.equal((await call('GET', `students/${id.kiran}`, 'asha')).status, 403);

  const after = await call('GET', `students/${id.asha}/login`, 'principal');
  assert.equal(after.body.appStatus, 'signed_in');
});

test('repeating the grant changes nothing and is still recorded', async () => {
  const before = await auditCount(id.a.tenant);
  const again = await call('PUT', `students/${id.asha}/login`, 'principal', {
    phone: ASHA,
    sendWelcome: false,
  });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.userCreated, false);
  assert.equal(again.body.userId, id.ashaUser);
  assert.equal(again.body.welcome.status, 'skipped');

  const { rows } = await owner.query(
    "SELECT action FROM audit_event WHERE tenant_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT 1",
    [id.a.tenant],
  );
  assert.equal(rows[0].action, 'student.login_confirmed');
  assert.equal(await auditCount(id.a.tenant), before + 1);
  // The refresh token from the first sign-in still works: nothing changed.
  assert.equal((await refresh(token.ashaRefresh)).status, 200);
});

test('a login is never another pupil’s, a parent’s or a teacher’s', async () => {
  const before = await auditCount(id.a.tenant);
  const refused = async (phone, pattern) => {
    const r = await call('PUT', `students/${id.ravi}/login`, 'principal', { phone });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.match(r.body.message, pattern);
  };
  await refused(ASHA, /another pupil/);
  await refused(MEERA, /a parent/);
  await refused(STAFF, /somebody who holds a role|member of staff/);

  // Nothing was written: no link, no login, no grant, no audit.
  assert.equal(await userIdOf(id.ravi), null);
  assert.equal(await auditCount(id.a.tenant), before);
  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM role_grant WHERE role_id = $1',
    [id.pupilRoleA],
  );
  assert.equal(rows[0].n, 1);

  // Nor can a pupil's existing login be pointed at somebody else's number.
  const moved = await call('PUT', `students/${id.asha}/login`, 'principal', { phone: MEERA });
  assert.equal(moved.status, 409);

  // The database's own word on it: one login, one pupil (0044).
  await assert.rejects(
    owner.query('UPDATE student SET user_id = $1 WHERE id = $2', [id.ashaUser, id.ravi]),
    /student_user_unique/,
  );
});

test('a pupil’s login never becomes a parent’s or a teacher’s', async () => {
  // Given as a guardian's number, it is refused rather than linked: the
  // child would hold a parent grant over another child.
  const guardian = await call('POST', `students/${id.kiran}/guardians`, 'principal', {
    fullName: 'Not A Parent',
    phone: ASHA,
    relationship: 'Sister',
    sendWelcome: false,
  });
  assert.equal(guardian.status, 409, JSON.stringify(guardian.body));
  const { rows: links } = await owner.query(
    'SELECT 1 FROM student_guardian WHERE user_id = $1',
    [id.ashaUser],
  );
  assert.equal(links.length, 0);

  // The bulk run counts it and leaves it alone.
  await owner.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage, student_id)
     VALUES ($1, $2, 'APP-K', 'Kiran Rao', 'Wrong Number', $3, 'enrolled', $4)`,
    [id.a.tenant, id.a.branch, ASHA, id.kiran],
  );
  const all = await call('POST', 'students/guardians/bulk', 'principal', { sendWelcome: false });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.equal(all.body.skippedPupilLogin, 1);
  const { rows: grants } = await owner.query('SELECT scope FROM role_grant WHERE user_id = $1', [
    id.ashaUser,
  ]);
  assert.deepEqual(grants, [{ scope: { own_record: true } }]);

  // A member of staff given the pupil's number is refused too.
  const { rows: staff } = await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, 'EMP-9', 'New Teacher', DATE '2024-06-01') RETURNING id`,
    [id.a.tenant, id.a.branch],
  );
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level)
     SELECT tenant_id, id, 'staff_hr_payroll', 'W' FROM role WHERE tenant_id = $1 AND key = 'principal'`,
    [id.a.tenant],
  );
  const phone = await call('PUT', `staff/${staff[0].id}/login-phone`, 'principal', {
    phone: ASHA,
    sendWelcome: false,
  });
  assert.equal(phone.status, 409, JSON.stringify(phone.body));
  const { rows: still } = await owner.query('SELECT user_id FROM staff WHERE id = $1', [staff[0].id]);
  assert.equal(still[0].user_id, null);
});

test('too young, no date of birth, not enrolled: refused, nothing written', async () => {
  const before = await auditCount(id.a.tenant);
  const tiny = await call('PUT', `students/${id.tiny}/login`, 'principal', { phone: '9822200020' });
  assert.equal(tiny.status, 422, JSON.stringify(tiny.body));
  assert.match(tiny.body.message, /at least 13/);
  const nodob = await call('PUT', `students/${id.nodob}/login`, 'principal', { phone: '9822200021' });
  assert.equal(nodob.status, 422);
  assert.match(nodob.body.message, /date of birth/);
  const gone = await call('PUT', `students/${id.gone}/login`, 'principal', { phone: '9822200022' });
  assert.equal(gone.status, 422);
  assert.match(gone.body.message, /withdrawn/);
  // A number that is not a number.
  assert.equal((await call('PUT', `students/${id.ravi}/login`, 'principal', { phone: '12' })).status, 400);

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM app_user WHERE phone = ANY($1)',
    [['+919822200020', '+919822200021', '+919822200022']],
  );
  assert.equal(rows[0].n, 0);
  assert.equal(await auditCount(id.a.tenant), before);
});

test('a caller without reach or permission is refused', async () => {
  const body = { phone: RAVI, sendWelcome: false };
  // A class teacher reaches section A, not section B.
  assert.equal((await call('PUT', `students/${id.kiran}/login`, 'teacher', body)).status, 403);
  // A reader may look and may not grant or remove.
  assert.equal((await call('GET', `students/${id.asha}/login`, 'viewer')).status, 200);
  assert.equal((await call('PUT', `students/${id.ravi}/login`, 'viewer', body)).status, 403);
  assert.equal((await call('DELETE', `students/${id.asha}/login`, 'viewer')).status, 403);
  // A pupil may not give themselves - or anybody - a login, nor read another's.
  assert.equal((await call('PUT', `students/${id.asha}/login`, 'asha', body)).status, 403);
  assert.equal((await call('PUT', `students/${id.ravi}/login`, 'asha', body)).status, 403);
  assert.equal((await call('GET', `students/${id.ravi}/login`, 'asha')).status, 403);
  assert.equal((await call('DELETE', `students/${id.asha}/login`, 'asha')).status, 403);
  // No sign-in at all.
  assert.equal((await call('PUT', `students/${id.ravi}/login`, null, body)).status, 401);
  assert.equal(await userIdOf(id.ravi), null);

  // The class teacher does reach their own section.
  const own = await call('PUT', `students/${id.ravi}/login`, 'teacher', body);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.hasPupilRole, true);
  id.raviUser = own.body.userId;
});

// ----------------------------------------------------------- other school

test('another school sees none of it, and the same number there is a separate login', async () => {
  // School B's principal does not reach school A's pupil, by any route.
  assert.equal((await call('GET', `students/${id.asha}/login`, 'principalB')).status, 403);
  assert.equal(
    (await call('PUT', `students/${id.asha}/login`, 'principalB', { phone: '9822200030' })).status,
    403,
  );
  assert.equal((await call('DELETE', `students/${id.asha}/login`, 'principalB')).status, 403);
  assert.equal(await userIdOf(id.asha), id.ashaUser);

  // Without a pupil role a login would open nothing, so none is made.
  const noRole = await call('PUT', `students/${id.bina}/login`, 'principalB', { phone: ASHA });
  assert.equal(noRole.status, 422, JSON.stringify(noRole.body));
  assert.match(noRole.body.message, /no Pupil role/);
  assert.equal(await userIdOf(id.bina), null);

  await owner.query(
    `WITH r AS (INSERT INTO role (tenant_id, key, name) VALUES ($1, 'pupil', 'Pupil') RETURNING id)
     INSERT INTO role_permission (tenant_id, role_id, module, level)
     SELECT $1, id, 'student_records', 'R' FROM r`,
    [id.b.tenant],
  );
  // Asha's number at school B is not Asha's login: it is a new one, B's own.
  const set = await call('PUT', `students/${id.bina}/login`, 'principalB', {
    phone: ASHA,
    sendWelcome: false,
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.userCreated, true);
  assert.notEqual(set.body.userId, id.ashaUser);
  const { rows } = await owner.query('SELECT tenant_id FROM app_user WHERE id = $1', [set.body.userId]);
  assert.equal(rows[0].tenant_id, id.b.tenant);

  // Signed in at school B, the number reaches school B's pupil and nothing of A's.
  const signedIn = await signInByPhone('pupil-b', ASHA);
  assert.equal(signedIn.status, 200);
  const roster = await call('GET', 'students', signedIn.body.accessToken);
  assert.deepEqual(roster.body.items.map((s) => s.id), [id.bina]);
  assert.equal((await call('GET', `students/${id.asha}`, signedIn.body.accessToken)).status, 403);

  // And row level security on its own: in school B's context, school A's
  // pupil, login and grant are zero rows.
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.b.tenant]);
    const seen = await appClient.query(
      `SELECT (SELECT count(*)::int FROM student WHERE id = $1) AS students,
              (SELECT count(*)::int FROM app_user WHERE id = $2) AS users,
              (SELECT count(*)::int FROM role_grant WHERE user_id = $2) AS grants`,
      [id.asha, id.ashaUser],
    );
    assert.deepEqual(seen.rows[0], { students: 0, users: 0, grants: 0 });
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

// ------------------------------------------------------------- changing

test('changing the number ends the sign-ins made with the old one', async () => {
  const changed = await call('PUT', `students/${id.asha}/login`, 'principal', {
    phone: ASHA_NEW,
    sendWelcome: false,
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.userId, id.ashaUser);
  assert.equal(changed.body.phone, ASHA_NEW);
  assert.equal((await refresh(token.ashaRefresh)).status, 401);

  const signedIn = await signInByPhone('pupil-a', ASHA_NEW);
  assert.equal(signedIn.status, 200);
  token.asha = signedIn.body.accessToken;
  token.ashaRefresh = signedIn.body.refreshToken;
});

test('a disabled login is not quietly revived', async () => {
  await owner.query("UPDATE app_user SET status = 'disabled' WHERE id = $1", [id.raviUser]);
  const r = await call('PUT', `students/${id.ravi}/login`, 'principal', { phone: RAVI });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  await owner.query("UPDATE app_user SET status = 'invited' WHERE id = $1", [id.raviUser]);
});

// ------------------------------------------------------------- removing

test('removing the login takes the role and the sessions with it', async () => {
  const removed = await call('DELETE', `students/${id.asha}/login`, 'principal');
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.deepEqual(removed.body, { removed: true, grantsRevoked: 1, sessionsRevoked: true });

  assert.equal(await userIdOf(id.asha), null);
  const { rows: grants } = await owner.query('SELECT 1 FROM role_grant WHERE user_id = $1', [
    id.ashaUser,
  ]);
  assert.equal(grants.length, 0);
  assert.equal((await refresh(token.ashaRefresh)).status, 401);
  // The token still in their hand reaches nobody.
  const roster = await call('GET', 'students', 'asha');
  assert.ok(roster.status === 403 || roster.body.items.length === 0, JSON.stringify(roster.body));
  assert.equal((await call('GET', `students/${id.asha}`, 'asha')).status, 403);

  const after = await call('GET', `students/${id.asha}/login`, 'principal');
  assert.equal(after.body.appStatus, 'none');
  assert.equal(after.body.hasPupilRole, false);

  // Twice is a 404 that says why.
  const again = await call('DELETE', `students/${id.asha}/login`, 'principal');
  assert.equal(again.status, 404);
  assert.match(again.body.message, /no login/);

  // Given again, the login that is nobody's now is the one reused.
  const back = await call('PUT', `students/${id.asha}/login`, 'principal', {
    phone: ASHA_NEW,
    sendWelcome: false,
  });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.userCreated, false);
  assert.equal(back.body.userId, id.ashaUser);
  assert.equal(back.body.hasPupilRole, true);
});

// ---------------------------------------------------------------- audit

test('every step is on the audit trail, by whoever took it', async () => {
  const { rows } = await owner.query(
    'SELECT DISTINCT action FROM audit_event WHERE tenant_id = $1',
    [id.a.tenant],
  );
  const actions = new Set(rows.map((r) => r.action));
  for (const action of [
    'app_user.created',
    'student.login_linked',
    'student.login_confirmed',
    'role_grant.created',
    'app_user.phone_set',
    'student.login_unlinked',
    'role_grant.revoked',
    'auth.sessions_revoked',
  ]) {
    assert.ok(actions.has(action), `${action} was not recorded`);
  }

  const { rows: who } = await owner.query(
    `SELECT actor_user_id FROM audit_event
      WHERE tenant_id = $1 AND action = 'student.login_linked' AND entity_id = $2`,
    [id.a.tenant, id.ravi],
  );
  assert.deepEqual(who.map((r) => r.actor_user_id), [id.teacher]);
});
