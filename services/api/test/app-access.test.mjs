import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * App logins made from the records a school keeps (S3-API-13).
 *
 * The parent app signs in by phone and reaches children through
 * student_guardian. Until this item only the demo seed made either, so a real
 * school could not give a single parent access. What is proved here: a
 * guardian given access signs in and sees exactly their child; one number is
 * one login per school and never another school's; reach and permission are
 * asked first; removal takes the access away; the bulk run is idempotent; and
 * every step is on the audit trail.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_app_access_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const MEERA = '+919811100001';
const SUNIL = '+919811100003';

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

  token.principal = await signIn('access-a', 'principal@a.example');
  token.teacher = await signIn('access-a', 'teacher@a.example');
  token.viewer = await signIn('access-a', 'viewer@a.example');
  token.principalB = await signIn('access-b', 'principal@b.example');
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

/** The parent app's sign-in: a code to the phone, then the code back. */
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
  const a = await school('access-a', 'Access School A');
  const b = await school('access-b', 'Access School B');
  id.a = a;
  id.b = b;

  const user = async (tenant, email) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $2, 'active') RETURNING id",
      [tenant, email],
    );
    await auth.setPassword(tenant, rows[0].id, PASSWORD);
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

  // School A: a principal, a class teacher of section A, a reader.
  id.principal = await user(a.tenant, 'principal@a.example');
  id.teacher = await user(a.tenant, 'teacher@a.example');
  id.viewer = await user(a.tenant, 'viewer@a.example');
  const principal = await role(a.tenant, 'principal', [
    ['student_records', 'W'],
    ['staff_hr_payroll', 'W'],
  ]);
  const teacher = await role(a.tenant, 'class_teacher', [['student_records', 'W']]);
  const viewer = await role(a.tenant, 'viewer', [['student_records', 'R']]);
  id.parentRoleA = await role(a.tenant, 'parent', [['student_records', 'R']]);
  await grant(a.tenant, id.principal, principal);
  await grant(a.tenant, id.teacher, teacher, a.branch, { own_sections: true });
  await grant(a.tenant, id.viewer, viewer);

  const { rows: cls } = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 6', 6) RETURNING id`,
    [a.tenant, a.branch],
  );
  id.class = cls[0].id;
  const section = async (name, teacherId = null) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [a.tenant, id.class, name, teacherId],
    );
    return rows[0].id;
  };
  id.sectionA = await section('A', id.teacher);
  id.sectionB = await section('B');
  id.sectionC = await section('C');

  let admission = 0;
  const student = async (tenant, branch, name, sectionId, guardian) => {
    admission += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenant, branch, `ADM-${admission}`, name, sectionId],
    );
    if (guardian) {
      await owner.query(
        `INSERT INTO admission_application
           (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage, student_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'enrolled', $7)`,
        [tenant, branch, `APP-${admission}`, name, guardian[0], guardian[1], rows[0].id],
      );
    }
    return rows[0].id;
  };
  id.asha = await student(a.tenant, a.branch, 'Asha Sharma', id.sectionA, ['Meera Sharma', MEERA]);
  id.ravi = await student(a.tenant, a.branch, 'Ravi Sharma', id.sectionA, ['Meera Sharma', MEERA]);
  id.kiran = await student(a.tenant, a.branch, 'Kiran Rao', id.sectionB, ['Sunil Rao', SUNIL]);
  // Section C is the bulk run's: two siblings, one other family, one child
  // with no application, one whose number is not a number.
  id.x1 = await student(a.tenant, a.branch, 'Isha Nair', id.sectionC, ['Latha Nair', '098111 00021']);
  id.x2 = await student(a.tenant, a.branch, 'Varun Nair', id.sectionC, ['Latha Nair', '+91 98111-00021']);
  id.x3 = await student(a.tenant, a.branch, 'Dev Pillai', id.sectionC, ['Hari Pillai', '9811100022']);
  id.x4 = await student(a.tenant, a.branch, 'Noor Khan', id.sectionC, null);
  id.x5 = await student(a.tenant, a.branch, 'Sam Joseph', id.sectionC, ['Ann Joseph', 'call office']);

  // Staff: one with no login, one whose login has only an email.
  const staff = async (name, no, userId = null) => {
    const { rows } = await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id)
       VALUES ($1, $2, $3, $4, DATE '2020-06-01', $5) RETURNING id`,
      [a.tenant, a.branch, no, name, userId],
    );
    return rows[0].id;
  };
  id.lakshmi = await staff('Lakshmi Iyer', 'EMP-1');
  id.teacherStaff = await staff('The Teacher', 'EMP-2', id.teacher);

  // School B: a principal, a parent role, one child.
  id.principalB = await user(b.tenant, 'principal@b.example');
  const principalB = await role(b.tenant, 'principal', [['student_records', 'W']]);
  await role(b.tenant, 'parent', [['student_records', 'R']]);
  await grant(b.tenant, id.principalB, principalB);
  id.bStudent = await student(b.tenant, b.branch, 'Bina Sharma', null, null);
}

// ------------------------------------------------------------- granting

test('a guardian given access signs in and sees exactly their child', async () => {
  const listed = await call('GET', `students/${id.asha}/guardians`, 'principal');
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.deepEqual(listed.body.guardians, []);
  // Prefilled from the admission, which is where the school wrote it down.
  assert.deepEqual(listed.body.suggested, { fullName: 'Meera Sharma', phone: MEERA, source: 'admission' });

  const granted = await call('POST', `students/${id.asha}/guardians`, 'principal', {
    fullName: 'Meera Sharma',
    phone: '98111 00001',
    relationship: 'Mother',
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));
  assert.equal(granted.body.userCreated, true);
  assert.equal(granted.body.linked, true);
  assert.equal(granted.body.guardian.phone, MEERA);
  assert.equal(granted.body.guardian.isPrimary, true);
  assert.equal(granted.body.guardian.hasParentRole, true);
  assert.equal(granted.body.guardian.appStatus, 'invited');
  // No DLT sender is registered here, so the welcome cannot go - and the
  // grant does not fail because of it.
  assert.equal(granted.body.welcome.status, 'not_sent');
  assert.match(granted.body.welcome.reason, /sender/i);
  id.meera = granted.body.guardian.userId;

  // The parent grant is narrowed to their own children, at the child's campus.
  const { rows: grants } = await owner.query(
    'SELECT branch_id, scope FROM role_grant WHERE user_id = $1',
    [id.meera],
  );
  assert.deepEqual(grants, [{ branch_id: id.a.branch, scope: { own_children: true } }]);

  // The welcome template is on the school's list, waiting to be registered.
  const { rows: templates } = await owner.query(
    "SELECT dlt_template_id FROM sms_template WHERE tenant_id = $1 AND key = 'app_welcome'",
    [id.a.tenant],
  );
  assert.deepEqual(templates, [{ dlt_template_id: null }]);

  const signedIn = await signInByPhone('access-a', MEERA);
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  token.meera = signedIn.body.accessToken;

  const roster = await call('GET', 'students', 'meera');
  assert.equal(roster.status, 200, JSON.stringify(roster.body));
  assert.deepEqual(
    roster.body.items.map((s) => s.id),
    [id.asha],
  );
  // The parent app's switcher (S3-MOB-05).
  const children = await call('GET', 'me/children', 'meera');
  assert.equal(children.status, 200, JSON.stringify(children.body));
  assert.deepEqual(
    children.body.map((c) => c.id),
    [id.asha],
  );
  assert.equal((await call('GET', `students/${id.kiran}`, 'meera')).status, 403);

  const after = await call('GET', `students/${id.asha}/guardians`, 'principal');
  assert.equal(after.body.guardians[0].appStatus, 'signed_in');
  assert.equal(after.body.suggested, null, 'a number with a login is not suggested again');
});

test('the same phone for two siblings is one login linked to both', async () => {
  const granted = await call('POST', `students/${id.ravi}/guardians`, 'principal', {
    fullName: 'Meera S',
    phone: '+91 98111-00001',
    relationship: 'Mother',
    sendWelcome: false,
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));
  assert.equal(granted.body.userCreated, false);
  assert.equal(granted.body.linked, true);
  assert.equal(granted.body.guardian.userId, id.meera);
  assert.equal(granted.body.guardian.fullName, 'Meera Sharma', 'an existing name is not overwritten');
  assert.equal(granted.body.welcome.status, 'skipped');

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM app_user WHERE tenant_id = $1 AND phone = $2',
    [id.a.tenant, MEERA],
  );
  assert.equal(rows[0].n, 1);

  const roster = await call('GET', 'students', 'meera');
  assert.deepEqual(roster.body.items.map((s) => s.id).sort(), [id.asha, id.ravi].sort());

  // Repeating a grant changes nothing and is still recorded.
  const again = await call('POST', `students/${id.ravi}/guardians`, 'principal', {
    fullName: 'Meera Sharma',
    phone: MEERA,
    relationship: 'Mother',
    sendWelcome: false,
  });
  assert.equal(again.status, 201);
  assert.equal(again.body.linked, false);
  assert.equal(again.body.userCreated, false);
});

test('another school with the same phone gets a separate login', async () => {
  const granted = await call('POST', `students/${id.bStudent}/guardians`, 'principalB', {
    fullName: 'Meera Sharma',
    phone: MEERA,
    relationship: 'Aunt',
    sendWelcome: false,
  });
  assert.equal(granted.status, 201, JSON.stringify(granted.body));
  assert.equal(granted.body.userCreated, true);
  assert.notEqual(granted.body.guardian.userId, id.meera);

  const { rows } = await owner.query(
    'SELECT tenant_id FROM app_user WHERE phone = $1 ORDER BY tenant_id',
    [MEERA],
  );
  assert.deepEqual(rows.map((r) => r.tenant_id).sort(), [id.a.tenant, id.b.tenant].sort());

  // Signed in at school B, Meera sees school B's child and nothing of A's.
  const signedIn = await signInByPhone('access-b', MEERA);
  assert.equal(signedIn.status, 200);
  const roster = await call('GET', 'students', signedIn.body.accessToken);
  assert.deepEqual(roster.body.items.map((s) => s.id), [id.bStudent]);
});

test('a caller without reach or permission is refused, and nothing is written', async () => {
  const body = { fullName: 'Sunil Rao', phone: SUNIL, relationship: 'Father' };
  // A class teacher reaches section A, not section B.
  assert.equal((await call('POST', `students/${id.kiran}/guardians`, 'teacher', body)).status, 403);
  // A reader may list and may not grant.
  assert.equal((await call('GET', `students/${id.asha}/guardians`, 'viewer')).status, 200);
  assert.equal((await call('POST', `students/${id.kiran}/guardians`, 'viewer', body)).status, 403);
  assert.equal((await call('POST', 'students/guardians/bulk', 'viewer', {})).status, 403);
  assert.equal(
    (await call('DELETE', `students/${id.asha}/guardians/${id.meera}`, 'viewer')).status,
    403,
  );
  // Another school's principal does not reach this school's child.
  assert.equal((await call('POST', `students/${id.kiran}/guardians`, 'principalB', body)).status, 403);
  // A parent may not hand out access either.
  assert.equal((await call('POST', `students/${id.asha}/guardians`, 'meera', body)).status, 403);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM app_user WHERE phone = $1', [SUNIL]);
  assert.equal(rows[0].n, 0);

  // The class teacher does reach their own section.
  const own = await call('POST', `students/${id.asha}/guardians`, 'teacher', {
    fullName: 'Arun Sharma',
    phone: '9811100002',
    relationship: 'Father',
    sendWelcome: false,
  });
  assert.equal(own.status, 201, JSON.stringify(own.body));
  assert.equal(own.body.guardian.isPrimary, false, 'the existing primary stays primary');

  // A number that is not a number is a 400 that says so.
  const bad = await call('POST', `students/${id.asha}/guardians`, 'principal', {
    fullName: 'X',
    phone: '12',
    relationship: 'Uncle',
  });
  assert.equal(bad.status, 400);
});

test('removing the last child revokes the parent role and the sessions', async () => {
  const granted = await call('POST', `students/${id.kiran}/guardians`, 'principal', {
    fullName: 'Sunil Rao',
    phone: SUNIL,
    relationship: 'Father',
    sendWelcome: false,
  });
  assert.equal(granted.status, 201);
  const sunil = granted.body.guardian.userId;
  const signedIn = await signInByPhone('access-a', SUNIL);
  assert.equal(signedIn.status, 200);

  const removed = await call('DELETE', `students/${id.kiran}/guardians/${sunil}`, 'principal');
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.deepEqual(removed.body, { removed: true, parentAccessRevoked: true, sessionsRevoked: true });

  const { rows: grants } = await owner.query('SELECT 1 FROM role_grant WHERE user_id = $1', [sunil]);
  assert.equal(grants.length, 0);
  const refreshed = await fetch(`${base}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: signedIn.body.refreshToken }),
  });
  assert.equal(refreshed.status, 401);
  // The token still in their hand reaches no child.
  const roster = await call('GET', 'students', signedIn.body.accessToken);
  assert.ok(roster.status === 403 || roster.body.items.length === 0, JSON.stringify(roster.body));

  // Unlinking one of two children keeps the other, and the role.
  const one = await call('DELETE', `students/${id.ravi}/guardians/${id.meera}`, 'principal');
  assert.deepEqual(one.body, { removed: true, parentAccessRevoked: false, sessionsRevoked: false });
  const left = await call('GET', 'students', 'meera');
  assert.deepEqual(left.body.items.map((s) => s.id), [id.asha]);

  assert.equal(
    (await call('DELETE', `students/${id.ravi}/guardians/${id.meera}`, 'principal')).status,
    404,
  );
});

test('the bulk run gives every guardian with a phone a login, and a second run changes nothing', async () => {
  // A registered, approved sender and an operator id on the welcome: the
  // message goes (to the log, in development).
  await owner.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header, approved) VALUES ($1, '1201000000000000001', 'ACCESS', true)",
    [id.a.tenant],
  );
  await owner.query(
    "UPDATE sms_template SET dlt_template_id = '1207000000000000001' WHERE tenant_id = $1 AND key = 'app_welcome'",
    [id.a.tenant],
  );

  const first = await call('POST', 'students/guardians/bulk', 'principal', { sectionId: id.sectionC });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body, {
    students: 5,
    created: 2,
    linked: 1,
    existing: 0,
    skippedNoPhone: 2,
    skippedDisabled: 0,
    skippedPupilLogin: 0,
    welcomed: 2,
  });

  const second = await call('POST', 'students/guardians/bulk', 'principal', { sectionId: id.sectionC });
  assert.deepEqual(second.body, {
    students: 5,
    created: 0,
    linked: 0,
    existing: 3,
    skippedNoPhone: 2,
    skippedDisabled: 0,
    skippedPupilLogin: 0,
    welcomed: 0,
  });

  const { rows: messages } = await owner.query(
    `SELECT to_phone, status, body FROM sms_message
      WHERE tenant_id = $1 AND idempotency_key LIKE 'app-welcome:%' ORDER BY to_phone`,
    [id.a.tenant],
  );
  assert.deepEqual(
    messages.map((m) => [m.to_phone, m.status]),
    [
      ['+919811100021', 'sent'],
      ['+919811100022', 'sent'],
    ],
  );
  assert.match(messages[0].body, /school code access-a/);
  assert.match(messages[0].body, /in\.aischool\.parent/);

  // The two siblings share one login.
  const latha = await call('GET', `students/${id.x1}/guardians`, 'principal');
  const varun = await call('GET', `students/${id.x2}/guardians`, 'principal');
  assert.equal(latha.body.guardians[0].userId, varun.body.guardians[0].userId);

  // A class teacher's bulk run covers their own section only.
  const teacher = await call('POST', 'students/guardians/bulk', 'teacher', {});
  assert.equal(teacher.status, 200);
  assert.equal(teacher.body.students, 2);
});

// ---------------------------------------------------------------- staff

test('a member of staff is given a login phone and can sign in with it', async () => {
  const before = await call('GET', `staff/${id.lakshmi}/login`, 'principal');
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.appStatus, 'none');

  const set = await call('PUT', `staff/${id.lakshmi}/login-phone`, 'principal', {
    phone: '98111 00009',
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.userCreated, true);
  assert.equal(set.body.phone, '+919811100009');
  assert.equal(set.body.appStatus, 'invited');
  assert.equal(set.body.welcome.status, 'sent');

  const { rows } = await owner.query('SELECT body FROM sms_message WHERE to_phone = $1', ['+919811100009']);
  assert.match(rows[0].body, /in\.aischool\.teacher/);

  const signedIn = await signInByPhone('access-a', '+919811100009');
  assert.equal(signedIn.status, 200);

  // A login that had only an email gets the phone.
  const teacher = await call('PUT', `staff/${id.teacherStaff}/login-phone`, 'principal', {
    phone: '9811100010',
    sendWelcome: false,
  });
  assert.equal(teacher.status, 200, JSON.stringify(teacher.body));
  assert.equal(teacher.body.userId, id.teacher);
  assert.equal(teacher.body.userCreated, false);
  const { rows: user } = await owner.query('SELECT phone, email FROM app_user WHERE id = $1', [id.teacher]);
  assert.deepEqual(user[0], { phone: '+919811100010', email: 'teacher@a.example' });

  // One number is one person.
  const taken = await call('PUT', `staff/${id.teacherStaff}/login-phone`, 'principal', {
    phone: '+919811100009',
  });
  assert.equal(taken.status, 409);

  // The staff module, at W, on a member of staff in reach.
  assert.equal(
    (await call('PUT', `staff/${id.lakshmi}/login-phone`, 'viewer', { phone: '9811100011' })).status,
    403,
  );
  assert.equal(
    (await call('PUT', `staff/${id.lakshmi}/login-phone`, 'principalB', { phone: '9811100011' })).status,
    403,
  );

  const register = await call('GET', 'staff', 'principal');
  const lakshmi = register.body.items.find((s) => s.id === id.lakshmi);
  assert.equal(lakshmi.loginPhone, '+919811100009');
});

// ---------------------------------------------------------------- audit

test('every step is on the audit trail', async () => {
  const { rows } = await owner.query(
    'SELECT DISTINCT action FROM audit_event WHERE tenant_id = $1',
    [id.a.tenant],
  );
  const actions = new Set(rows.map((r) => r.action));
  for (const action of [
    'app_user.created',
    'student_guardian.linked',
    'student_guardian.confirmed',
    'role_grant.created',
    'student_guardian.unlinked',
    'role_grant.revoked',
    'auth.sessions_revoked',
    'guardian_access.bulk_granted',
    'sms.template_added',
    'staff.login_linked',
    'app_user.phone_set',
  ]) {
    assert.ok(actions.has(action), `${action} was not recorded`);
  }

  const { rows: who } = await owner.query(
    "SELECT actor_user_id FROM audit_event WHERE tenant_id = $1 AND action = 'student_guardian.linked' AND entity_id = $2",
    [id.a.tenant, id.asha],
  );
  assert.ok(who.some((r) => r.actor_user_id === id.principal));
});
