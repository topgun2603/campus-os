import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The platform sets up a school's people and roles (S4-API-64): under
 * /v1/platform/schools/{schoolId}, the People and access contract
 * (S4-API-63) and the role matrix, from the platform tenant.
 *
 * What must hold:
 *
 * - a platform operator with platform_tenants R reads a school's people,
 *   grantable roles and matrix; with W adds a login, gives any role (no
 *   "above your own" - they hold nothing there), ends a grant, edits a role;
 * - the last-admin guard still holds;
 * - every write is in the school's trail as the platform and in the
 *   platform's trail, and a failed audit row on either side undoes it;
 * - a school user, and a platform user without the cell, are refused;
 * - an unknown id and a tenant that is not a school are a 404;
 * - one school's call never touches another school.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pspeople_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const id = {};
let s; // the school being set up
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

  id.platform = (
    await one("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  id.creator = (
    await one(
      "INSERT INTO tenant (slug, name, kind, creator_phone) VALUES ('a-creator', 'A Creator', 'creator', '+919876500099') RETURNING id",
    )
  ).id;
  await platformPerson('ops@campusos.example', 'Gowtham Ops', 'platform_operator', [['platform_tenants', 'W']]);
  await platformPerson('viewer@campusos.example', 'Vani Viewer', 'platform_viewer', [['platform_tenants', 'R']]);
  await platformPerson('sales@campusos.example', 'Sam Sales', 'platform_sales', [['network_review', 'R']]);

  s = await buildSchool('setup-school', 'Aarav');
  o = await buildSchool('other-school', 'Zubin');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.ops = await signIn('platform', 'ops@campusos.example');
  token.viewer = await signIn('platform', 'viewer@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
  token.principal = await signIn('setup-school', 'principal@setup-school.example');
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

async function platformPerson(email, name, roleKey, cells) {
  const userId = (
    await one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.platform, name, email],
    )
  ).id;
  await auth.setPassword(id.platform, userId, PASSWORD);
  const roleId = (
    await one(
      `INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2)
       ON CONFLICT (tenant_id, key) DO UPDATE SET name = excluded.name RETURNING id`,
      [id.platform, roleKey],
    )
  ).id;
  await owner.query('DELETE FROM role_permission WHERE role_id = $1', [roleId]);
  for (const [module, level] of cells) {
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      id.platform,
      roleId,
      module,
      level,
    ]);
  }
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.platform, userId, roleId]);
  id[email] = userId;
}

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

const at = (school, rest) => `platform/schools/${school}/${rest}`;
const get = (path, who = 'ops') => call('GET', path, who);
const post = (path, payload, who = 'ops') => call('POST', path, who, payload);
const put = (path, payload, who = 'ops') => call('PUT', path, who, payload);
const del = (path, who = 'ops') => call('DELETE', path, who);

async function buildSchool(slug, prefix) {
  const tenantId = (
    await one(`INSERT INTO tenant (slug, name, modules_enabled) VALUES ($1, $1, $2::jsonb) RETURNING id`, [
      slug,
      JSON.stringify(['roles_audit', 'student_records', 'attendance', 'fee_payments']),
    ])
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
  const classes = { g8: await klass(main, 'Grade 8', 8), g9: await klass(main, 'Grade 9', 9) };

  const role = async (key, name, cells) => {
    const roleId = (await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, key, name])).id;
    for (const [module, level] of cells) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        tenantId,
        roleId,
        module,
        level,
      ]);
    }
    return roleId;
  };
  const roles = {
    principal: await role('principal', 'Principal', [['roles_audit', 'W'], ['student_records', 'W'], ['attendance', 'W'], ['fee_payments', 'W']]),
    class_teacher: await role('class_teacher', 'Class teacher', [['student_records', 'R'], ['attendance', 'W']]),
    accounts: await role('accounts', 'Accounts', [['fee_payments', 'W']]),
    parent: await role('parent', 'Parent', [['student_records', 'R']]),
    pupil: await role('pupil', 'Pupil', [['student_records', 'R']]),
  };

  const principal = (
    await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, `${prefix} Principal`, `principal@${slug}.example`],
    )
  ).id;
  await auth.setPassword(tenantId, principal, PASSWORD);
  const principalGrant = (
    await one('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3) RETURNING id', [
      tenantId,
      principal,
      roles.principal,
    ])
  ).id;
  const staffId = (
    await one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category)
       VALUES ($1, $2, 'EMP-1', 'Fresh Hire', '2019-06-01', 'teaching') RETURNING id`,
      [tenantId, main],
    )
  ).id;
  return { tenantId, main, north, classes, roles, principal, principalGrant, staffId, slug };
}

/** Audit rows in one tenant for an entity, read as the owner. */
const trail = async (tenantId, action, entityId) =>
  (
    await owner.query(
      `SELECT action, actor_user_id, actor_label, actor_kind, impersonated_by, impersonated_by_label, summary, reason, after, branch_id
         FROM audit_event WHERE tenant_id = $1 AND action = $2 AND entity_id = $3 ORDER BY occurred_at`,
      [tenantId, action, entityId],
    )
  ).rows;

let seq = 0;
const freshEmail = (school, tag) => `${tag}-${(seq += 1)}@${school.slug}.example`;

// ----------------------------------------------------------------- reading

test('a platform operator lists a school’s people, its grantable roles and its matrix', async () => {
  const people = await get(at(s.tenantId, 'people'));
  assert.equal(people.status, 200, JSON.stringify(people.body));
  const ids = people.body.items.map((p) => p.userId);
  assert.ok(ids.includes(s.principal));
  assert.ok(!ids.includes(o.principal), 'never another school’s');
  assert.equal(people.body.items.find((p) => p.userId === s.principal).grants[0].roleKey, 'principal');

  const roles = await get(at(s.tenantId, 'people/grantable-roles'));
  assert.equal(roles.status, 200);
  const keys = roles.body.items.map((r) => r.key).sort();
  assert.deepEqual(keys, ['accounts', 'class_teacher', 'principal']);
  for (const r of roles.body.items) {
    assert.equal(r.grantable, true, r.key);
    assert.equal(r.why, null, r.key);
  }
  assert.ok(roles.body.items.every((r) => !Object.values(o.roles).includes(r.id)));

  const matrix = await get(at(s.tenantId, 'roles'));
  assert.equal(matrix.status, 200, JSON.stringify(matrix.body));
  assert.deepEqual(matrix.body.modules, ['attendance', 'fee_payments', 'roles_audit', 'student_records']);
  const ids2 = matrix.body.items.map((r) => r.id);
  assert.ok(ids2.includes(s.roles.class_teacher));
  assert.ok(!ids2.includes(o.roles.class_teacher));

  // R is enough to read.
  assert.equal((await get(at(s.tenantId, 'people'), 'viewer')).status, 200);
  assert.equal((await get(at(s.tenantId, 'roles'), 'viewer')).status, 200);
});

// ----------------------------------------------------------------- writing

test('adds a login holding the principal role, audited in the school’s trail and the platform’s', async () => {
  const email = freshEmail(s, 'second-head');
  const r = await post(at(s.tenantId, 'people'), {
    name: 'Second Head',
    email,
    roleId: s.roles.principal,
    staffId: s.staffId,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Second Head');
  assert.equal(r.body.staffId, s.staffId);
  assert.equal(r.body.grants.length, 1);
  assert.equal(r.body.grants[0].roleKey, 'principal');
  assert.equal(r.body.grants[0].campusId, null);

  const user = await one('SELECT tenant_id FROM app_user WHERE id = $1', [r.body.userId]);
  assert.equal(user.tenant_id, s.tenantId);
  const grant = await one('SELECT granted_by FROM role_grant WHERE id = $1', [r.body.grants[0].id]);
  assert.equal(grant.granted_by, null, 'the operator is not a login of the school');

  const school = await trail(s.tenantId, 'app_user.created', r.body.userId);
  assert.equal(school.length, 1);
  assert.equal(school[0].actor_user_id, id['ops@campusos.example']);
  assert.equal(school[0].actor_label, 'Gowtham Ops (platform)');
  assert.equal(school[0].actor_kind, 'user');
  assert.equal(school[0].impersonated_by, id['ops@campusos.example']);
  assert.equal(school[0].impersonated_by_label, 'Gowtham Ops');

  const platform = await trail(id.platform, 'app_user.created', r.body.userId);
  assert.equal(platform.length, 1);
  assert.equal(platform[0].actor_user_id, id['ops@campusos.example']);
  assert.equal(platform[0].actor_label, 'Gowtham Ops');
  assert.equal(platform[0].after.schoolId, s.tenantId);
  assert.match(platform[0].summary, /^setup-school: /);
  assert.equal(platform[0].branch_id, null);

  for (const action of ['role_grant.created']) {
    const g = r.body.grants[0].id;
    assert.equal((await trail(s.tenantId, action, g)).length, 1, action);
    assert.equal((await trail(id.platform, action, g)).length, 1, action);
  }
  assert.equal((await trail(s.tenantId, 'staff.login_linked', s.staffId)).length, 1);
  assert.equal((await trail(id.platform, 'staff.login_linked', s.staffId)).length, 1);

  // Nothing was written into the other school.
  assert.equal(await one('SELECT id FROM app_user WHERE email = $1 AND tenant_id = $2', [email, o.tenantId]), undefined);
});

test('grants any role with any reach: whole school, a campus, classes - no "above your own"', async () => {
  const add = await post(at(s.tenantId, 'people'), { name: 'Meera Teacher', email: freshEmail(s, 'meera') });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const userId = add.body.userId;

  const whole = await post(at(s.tenantId, `people/${userId}/grants`), { roleId: s.roles.accounts });
  assert.equal(whole.status, 201, JSON.stringify(whole.body));
  assert.equal(whole.body.campusId, null);

  const campus = await post(at(s.tenantId, `people/${userId}/grants`), {
    roleId: s.roles.principal,
    reach: { campusId: s.north },
  });
  assert.equal(campus.status, 201, JSON.stringify(campus.body));
  assert.equal(campus.body.campusId, s.north);
  assert.equal(campus.body.campusName, 'NORTH campus');

  const classes = await post(at(s.tenantId, `people/${userId}/grants`), {
    roleId: s.roles.class_teacher,
    reach: { campusId: s.main, classIds: [s.classes.g8, s.classes.g9] },
    validUntil: '2099-03-31',
  });
  assert.equal(classes.status, 201, JSON.stringify(classes.body));
  assert.deepEqual([...classes.body.classIds].sort(), [s.classes.g8, s.classes.g9].sort());
  assert.ok(classes.body.validUntil);

  // The same rules on the reach as in the school.
  const again = await post(at(s.tenantId, `people/${userId}/grants`), { roleId: s.roles.accounts });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'already_granted');
  const parent = await post(at(s.tenantId, `people/${userId}/grants`), { roleId: s.roles.parent });
  assert.equal(parent.status, 422);
  assert.equal(parent.body.code, 'not_grantable_here');
  // Another school's class, campus or role is not this school's.
  const foreignClass = await post(at(s.tenantId, `people/${userId}/grants`), {
    roleId: s.roles.class_teacher,
    reach: { campusId: s.north, classIds: [o.classes.g8] },
  });
  assert.equal(foreignClass.status, 422);
  assert.equal(foreignClass.body.code, 'unknown_class');
  const foreignRole = await post(at(s.tenantId, `people/${userId}/grants`), { roleId: o.roles.accounts });
  assert.equal(foreignRole.status, 422);
  assert.equal(foreignRole.body.code, 'unknown_role');
  // Another school's person, named under this school, is nobody.
  const foreignPerson = await post(at(s.tenantId, `people/${o.principal}/grants`), { roleId: s.roles.accounts });
  assert.equal(foreignPerson.status, 404);

  const school = await trail(s.tenantId, 'role_grant.created', classes.body.id);
  assert.equal(school.length, 1);
  assert.equal(school[0].branch_id, s.main);
  const platform = await trail(id.platform, 'role_grant.created', classes.body.id);
  assert.equal(platform.length, 1);
  assert.equal(platform[0].branch_id, null);
});

test('ends a grant, audited in both trails; the last admin is still kept', async () => {
  const add = await post(at(s.tenantId, 'people'), { name: 'Short Stay', email: freshEmail(s, 'short'), roleId: s.roles.accounts });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const grantId = add.body.grants[0].id;
  const ended = await del(at(s.tenantId, `people/${add.body.userId}/grants/${grantId}`));
  assert.equal(ended.status, 204, JSON.stringify(ended.body));
  assert.ok((await one('SELECT valid_until FROM role_grant WHERE id = $1', [grantId])).valid_until);
  assert.equal((await trail(s.tenantId, 'role_grant.ended', grantId)).length, 1);
  assert.equal((await trail(id.platform, 'role_grant.ended', grantId)).length, 1);

  // The other school's only principal: the last admin guard, from the platform too.
  const last = await del(at(o.tenantId, `people/${o.principal}/grants/${o.principalGrant}`));
  assert.equal(last.status, 409, JSON.stringify(last.body));
  assert.equal(last.body.code, 'last_admin');
  assert.equal((await one('SELECT valid_until FROM role_grant WHERE id = $1', [o.principalGrant])).valid_until, null);

  // A grant named under the wrong school is not found, and stays in force.
  const wrong = await del(at(s.tenantId, `people/${o.principal}/grants/${o.principalGrant}`));
  assert.equal(wrong.status, 404);
});

test('edits a role’s permissions, with the reason, in both trails', async () => {
  const r = await put(at(s.tenantId, `roles/${s.roles.class_teacher}`), {
    permissions: [
      { module: 'attendance', level: 'W' },
      { module: 'student_records', level: 'R', deny: ['medical_notes'] },
    ],
    reason: 'Setting the school up before hand-over',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.id, s.roles.class_teacher);
  assert.deepEqual(r.body.permissions, [
    { module: 'attendance', level: 'W' },
    { module: 'student_records', level: 'R', deny: ['medical_notes'] },
  ]);

  const school = await trail(s.tenantId, 'role.permissions_changed', s.roles.class_teacher);
  assert.equal(school.length, 1);
  assert.equal(school[0].reason, 'Setting the school up before hand-over');
  assert.equal(school[0].actor_label, 'Gowtham Ops (platform)');
  const platform = await trail(id.platform, 'role.permissions_changed', s.roles.class_teacher);
  assert.equal(platform.length, 1);
  assert.equal(platform[0].reason, 'Setting the school up before hand-over');

  // Only what the school has, as in the school.
  const closed = await put(at(s.tenantId, `roles/${s.roles.class_teacher}`), {
    permissions: [{ module: 'library', level: 'R' }],
  });
  assert.equal(closed.status, 400);
  // Another school's role, named under this school, is not found; it is untouched.
  const foreign = await put(at(s.tenantId, `roles/${o.roles.class_teacher}`), { permissions: [] });
  assert.equal(foreign.status, 404);
  const kept = await one('SELECT count(*)::int AS n FROM role_permission WHERE role_id = $1', [o.roles.class_teacher]);
  assert.equal(kept.n, 2);
});

test('a failed audit write on either side rolls the change back', async () => {
  const refuse = async (where, fn) => {
    await owner.query(`
      CREATE FUNCTION refuse_platform_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.tenant_id = '${where}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_platform_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_platform_people_audit()',
    );
    try {
      return await fn();
    } finally {
      await owner.query('DROP TRIGGER refuse_platform_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_platform_people_audit()');
    }
  };

  for (const where of [s.tenantId, id.platform]) {
    const email = freshEmail(s, 'rolled');
    const r = await refuse(where, () => post(at(s.tenantId, 'people'), { name: 'Rolled Back', email, roleId: s.roles.accounts }));
    assert.equal(r.status, 500, JSON.stringify(r.body));
    assert.equal(await one('SELECT id FROM app_user WHERE email = $1', [email]), undefined, where);

    const before = await one('SELECT count(*)::int AS n FROM role_permission WHERE role_id = $1', [s.roles.accounts]);
    const edit = await refuse(where, () => put(at(s.tenantId, `roles/${s.roles.accounts}`), { permissions: [] }));
    assert.equal(edit.status, 500);
    const after = await one('SELECT count(*)::int AS n FROM role_permission WHERE role_id = $1', [s.roles.accounts]);
    assert.equal(after.n, before.n, where);
  }

  // And ending: the grant stays in force.
  const add = await post(at(s.tenantId, 'people'), { name: 'Kept On', email: freshEmail(s, 'kept'), roleId: s.roles.accounts });
  const grantId = add.body.grants[0].id;
  const ended = await refuse(id.platform, () => del(at(s.tenantId, `people/${add.body.userId}/grants/${grantId}`)));
  assert.equal(ended.status, 500);
  assert.equal((await one('SELECT valid_until FROM role_grant WHERE id = $1', [grantId])).valid_until, null);
});

// ------------------------------------------------------- editing (S4-API-65)

const patch = (path, payload, who = 'ops') => call('PATCH', path, who, payload);

test('edits the principal’s name and phone, ending their sessions, in both trails', async () => {
  const signedIn = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'other-school', email: 'principal@other-school.example', password: PASSWORD }),
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  assert.equal(signedIn.status, 200);

  // Not held to "above your own": the operator holds nothing there, and the principal holds everything.
  const r = await patch(at(o.tenantId, `people/${o.principal}`), { name: 'Zubin Head', phone: '98765 00011' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Zubin Head');
  assert.equal(r.body.phone, '+919876500011');
  assert.equal(r.body.email, 'principal@other-school.example');
  assert.equal(r.body.grants[0].roleKey, 'principal');

  const refreshed = await fetch(`${base}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: signedIn.body.refreshToken }),
  });
  assert.equal(refreshed.status, 401);
  const open = await one('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1 AND revoked_at IS NULL', [o.principal]);
  assert.equal(open.n, 0);

  const school = await trail(o.tenantId, 'app_user.details_changed', o.principal);
  assert.equal(school.length, 1);
  assert.equal(school[0].actor_label, 'Gowtham Ops (platform)');
  assert.equal(school[0].impersonated_by, id['ops@campusos.example']);
  assert.deepEqual(school[0].after, { fullName: 'Zubin Head', phone: '+919876500011' });
  const before = await one(
    `SELECT before FROM audit_event WHERE tenant_id = $1 AND action = 'app_user.details_changed' AND entity_id = $2`,
    [o.tenantId, o.principal],
  );
  assert.deepEqual(before.before, { fullName: 'Zubin Principal', phone: null });

  const platform = await trail(id.platform, 'app_user.details_changed', o.principal);
  assert.equal(platform.length, 1);
  assert.equal(platform[0].after.schoolId, o.tenantId);
  assert.equal(platform[0].after.phone, '+919876500011');
  assert.equal((await trail(o.tenantId, 'auth.sessions_revoked', o.principal)).length, 1);
  assert.equal((await trail(id.platform, 'auth.sessions_revoked', o.principal)).length, 1);
});

test('the same refusals as in the school: taken, neither, parent, another school’s person', async () => {
  const add = await post(at(s.tenantId, 'people'), { name: 'Edit Me', email: freshEmail(s, 'editme') });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const userId = add.body.userId;

  const taken = await patch(at(s.tenantId, `people/${userId}`), { email: 'PRINCIPAL@setup-school.example' });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.code, 'email_taken');
  // The other school's principal's number is not this school's.
  const elsewhere = await patch(at(s.tenantId, `people/${userId}`), { phone: '+919876500011' });
  assert.equal(elsewhere.status, 200, JSON.stringify(elsewhere.body));
  // Here, it is now taken.
  const second = await post(at(s.tenantId, 'people'), { name: 'Edit Me Too', email: freshEmail(s, 'editmetoo') });
  const phoneTaken = await patch(at(s.tenantId, `people/${second.body.userId}`), { phone: '9876500011' });
  assert.equal(phoneTaken.status, 409);
  assert.equal(phoneTaken.body.code, 'phone_taken');
  // Nothing to change is a 200 with the person as they are.
  const unchanged = await patch(at(o.tenantId, `people/${o.principal}`), { name: 'Zubin Head' });
  assert.equal(unchanged.status, 200, JSON.stringify(unchanged.body));
  assert.equal((await trail(o.tenantId, 'app_user.details_changed', o.principal)).length, 1);

  const neither = await patch(at(s.tenantId, `people/${userId}`), { phone: null, email: null });
  assert.equal(neither.status, 422);
  assert.equal(neither.body.code, 'needs_phone_or_email');

  const parent = (
    await one(
      `INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'A Parent', '+919876500022', 'active') RETURNING id`,
      [s.tenantId],
    )
  ).id;
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, scope) VALUES ($1, $2, $3, $4)', [
    s.tenantId,
    parent,
    s.roles.parent,
    JSON.stringify({ own_children: true }),
  ]);
  const notHere = await patch(at(s.tenantId, `people/${parent}`), { name: 'Not Here' });
  assert.equal(notHere.status, 422);
  assert.equal(notHere.body.code, 'not_editable_here');

  // Another school's person, named under this school, is nobody - and untouched.
  const foreign = await patch(at(s.tenantId, `people/${o.principal}`), { name: 'Hijacked' });
  assert.equal(foreign.status, 404);
  assert.equal((await one('SELECT full_name FROM app_user WHERE id = $1', [o.principal])).full_name, 'Zubin Head');
});

test('an edit whose audit fails on either side is undone', async () => {
  const add = await post(at(s.tenantId, 'people'), { name: 'Kept Name', email: freshEmail(s, 'keptname') });
  assert.equal(add.status, 201);
  for (const where of [s.tenantId, id.platform]) {
    await owner.query(`
      CREATE FUNCTION refuse_platform_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.tenant_id = '${where}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_platform_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_platform_people_audit()',
    );
    try {
      const r = await patch(at(s.tenantId, `people/${add.body.userId}`), { name: 'Never Saved', phone: '+919876500033' });
      assert.equal(r.status, 500, JSON.stringify(r.body));
    } finally {
      await owner.query('DROP TRIGGER refuse_platform_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_platform_people_audit()');
    }
    const row = await one('SELECT full_name, phone FROM app_user WHERE id = $1', [add.body.userId]);
    assert.deepEqual(row, { full_name: 'Kept Name', phone: null }, where);
  }
});

test('editing needs platform_tenants W; a school user, even the principal, is refused', async () => {
  for (const who of ['principal', 'viewer', 'sales']) {
    const r = await patch(at(s.tenantId, `people/${s.principal}`), { name: `Renamed By ${who}` }, who);
    assert.equal(r.status, 403, who);
  }
  assert.equal((await patch(at(s.tenantId, `people/${s.principal}`), { name: 'Anonymous' }, null)).status, 401);
  for (const school of [randomUUID(), id.platform, id.creator]) {
    assert.equal((await patch(at(school, `people/${s.principal}`), { name: 'Nowhere' })).status, 404, school);
  }
  assert.equal((await one('SELECT full_name FROM app_user WHERE id = $1', [s.principal])).full_name, 'Aarav Principal');
});

// --------------------------------------------------------------------- the door

test('a school user is refused every one of these routes, even their own school’s', async () => {
  const userId = s.principal;
  for (const [method, path, payload] of [
    ['GET', 'people'],
    ['GET', 'people/grantable-roles'],
    ['GET', 'roles'],
    ['POST', 'people', { name: 'Nope', email: 'nope@setup-school.example' }],
    ['POST', `people/${userId}/grants`, { roleId: s.roles.accounts }],
    ['DELETE', `people/${userId}/grants/${s.principalGrant}`],
    ['PUT', `roles/${s.roles.accounts}`, { permissions: [] }],
  ]) {
    const r = await call(method, at(s.tenantId, path), 'principal', payload);
    assert.equal(r.status, 403, `${method} ${path}`);
  }
  assert.equal(await one("SELECT id FROM app_user WHERE email = 'nope@setup-school.example'"), undefined);
});

test('a platform user without platform_tenants W cannot change anything; without it at all, cannot read', async () => {
  const userId = s.principal;
  for (const who of ['viewer', 'sales']) {
    for (const [method, path, payload] of [
      ['POST', 'people', { name: 'Nope', email: `nope-${who}@setup-school.example` }],
      ['POST', `people/${userId}/grants`, { roleId: s.roles.accounts }],
      ['DELETE', `people/${userId}/grants/${s.principalGrant}`],
      ['PUT', `roles/${s.roles.accounts}`, { permissions: [] }],
    ]) {
      const r = await call(method, at(s.tenantId, path), who, payload);
      assert.equal(r.status, 403, `${who} ${method} ${path}`);
    }
  }
  assert.equal((await get(at(s.tenantId, 'people'), 'sales')).status, 403);
  assert.equal((await get(at(s.tenantId, 'roles'), 'sales')).status, 403);
  assert.equal((await get(at(s.tenantId, 'people'), null)).status, 401);
});

test('an unknown id, the platform itself and a creator tenant are each a 404', async () => {
  for (const school of [randomUUID(), id.platform, id.creator]) {
    assert.equal((await get(at(school, 'people'))).status, 404, school);
    assert.equal((await get(at(school, 'people/grantable-roles'))).status, 404, school);
    assert.equal((await get(at(school, 'roles'))).status, 404, school);
    assert.equal((await post(at(school, 'people'), { name: 'Nobody', email: `nobody-${school}@x.example` })).status, 404);
    assert.equal((await post(at(school, `people/${s.principal}/grants`), { roleId: s.roles.accounts })).status, 404);
    assert.equal((await del(at(school, `people/${s.principal}/grants/${s.principalGrant}`))).status, 404);
    assert.equal((await put(at(school, `roles/${s.roles.accounts}`), { permissions: [] })).status, 404);
  }
  assert.equal((await get(at('not-a-uuid', 'people'))).status, 400);
  // The platform's own people were never listed, nor its operator role given.
  assert.equal(await one("SELECT id FROM app_user WHERE email LIKE 'nobody-%'"), undefined);
});

test('one school’s calls never touch another school', async () => {
  const before = await one(
    `SELECT (SELECT count(*) FROM app_user WHERE tenant_id = $1)::int AS users,
            (SELECT count(*) FROM role_grant WHERE tenant_id = $1)::int AS grants,
            (SELECT count(*) FROM role_permission WHERE tenant_id = $1)::int AS cells,
            (SELECT count(*) FROM audit_event WHERE tenant_id = $1)::int AS events`,
    [o.tenantId],
  );
  const add = await post(at(s.tenantId, 'people'), { name: 'Only Here', email: freshEmail(s, 'only'), roleId: s.roles.class_teacher });
  assert.equal(add.status, 201);
  await put(at(s.tenantId, `roles/${s.roles.accounts}`), { permissions: [{ module: 'fee_payments', level: 'R' }] });
  await del(at(s.tenantId, `people/${add.body.userId}/grants/${add.body.grants[0].id}`));
  const after = await one(
    `SELECT (SELECT count(*) FROM app_user WHERE tenant_id = $1)::int AS users,
            (SELECT count(*) FROM role_grant WHERE tenant_id = $1)::int AS grants,
            (SELECT count(*) FROM role_permission WHERE tenant_id = $1)::int AS cells,
            (SELECT count(*) FROM audit_event WHERE tenant_id = $1)::int AS events`,
    [o.tenantId],
  );
  assert.deepEqual(after, before);

  // And the other school's own list does not show the platform's additions here.
  const theirs = await get(at(o.tenantId, 'people'));
  assert.ok(!theirs.body.items.some((p) => p.name === 'Only Here'));
});

// ------------------------------------------------- getting in (S4-API-66)

async function signInWith(slug, email, password) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('a login added by email from the platform comes with a temporary password; by phone, none', async () => {
  const email = freshEmail(s, 'temp');
  const add = await post(at(s.tenantId, 'people'), { name: 'Temp From Platform', email });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  assert.equal(typeof add.body.temporaryPassword, 'string');
  assert.equal((await signInWith(s.slug, email, add.body.temporaryPassword)).status, 200);

  const byPhone = await post(at(s.tenantId, 'people'), { name: 'Phone From Platform', phone: '+919822200001' });
  assert.equal(byPhone.status, 201, JSON.stringify(byPhone.body));
  assert.equal(byPhone.body.temporaryPassword, null);

  const [school] = await trail(s.tenantId, 'app_user.created', add.body.userId);
  const [platform] = await trail(id.platform, 'app_user.created', add.body.userId);
  assert.ok(!JSON.stringify([school, platform]).includes(add.body.temporaryPassword));
});

test('the platform resets the principal’s password, ending their sessions, in both trails', async () => {
  const before = await signInWith(s.slug, `principal@${s.slug}.example`, PASSWORD);
  assert.equal(before.status, 200);

  const r = await post(at(s.tenantId, `people/${s.principal}/password-reset`));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.login, `principal@${s.slug}.example`);

  assert.equal((await signInWith(s.slug, `principal@${s.slug}.example`, PASSWORD)).status, 401);
  const open = await one('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1 AND revoked_at IS NULL', [s.principal]);
  assert.equal(open.n, 0);
  const signedIn = await signInWith(s.slug, `principal@${s.slug}.example`, r.body.temporaryPassword);
  assert.equal(signedIn.status, 200);

  const [school] = await trail(s.tenantId, 'auth.password_reset', s.principal);
  assert.equal(school.actor_user_id, id['ops@campusos.example']);
  assert.equal(school.impersonated_by, id['ops@campusos.example']);
  assert.match(school.actor_label, /\(platform\)$/);
  const [platform] = await trail(id.platform, 'auth.password_reset', s.principal);
  assert.equal(platform.after.schoolId, s.tenantId);
  assert.ok(!JSON.stringify([school, platform]).includes(r.body.temporaryPassword));
  assert.equal((await trail(s.tenantId, 'auth.sessions_revoked', s.principal)).length >= 1, true);

  // The principal changes it to their own, and the rest of this file signs in with PASSWORD again.
  const changed = await call('POST', 'me/password', signedIn.body.accessToken, { current: r.body.temporaryPassword, next: PASSWORD });
  assert.equal(changed.status, 204, JSON.stringify(changed.body));
  token.principal = (await signInWith(s.slug, `principal@${s.slug}.example`, PASSWORD)).body.accessToken;
});

test('a platform reset of a phone-only login is no_email; another school’s person is a 404', async () => {
  const byPhone = await post(at(s.tenantId, 'people'), { name: 'Phone Only Reset', phone: '+919822200002' });
  const r = await post(at(s.tenantId, `people/${byPhone.body.userId}/password-reset`));
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'no_email');

  const before = await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [o.principal]);
  for (const action of ['password-reset', 'disable', 'enable']) {
    assert.equal((await post(at(s.tenantId, `people/${o.principal}/${action}`))).status, 404, action);
  }
  assert.equal((await one('SELECT password_hash FROM user_credential WHERE user_id = $1', [o.principal])).password_hash, before.password_hash);
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [o.principal])).status, 'active');
});

test('the platform disables and enables a login; the last active principal is kept', async () => {
  // The other school still has only the principal it opened with (this one has had more added above).
  const last = await post(at(o.tenantId, `people/${o.principal}/disable`));
  assert.equal(last.status, 409);
  assert.equal(last.body.code, 'last_admin');
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [o.principal])).status, 'active');

  const email = freshEmail(s, 'leaver');
  const add = await post(at(s.tenantId, 'people'), { name: 'Leaving Teacher', email, roleId: s.roles.class_teacher });
  const signedIn = await signInWith(s.slug, email, add.body.temporaryPassword);
  assert.equal(signedIn.status, 200);

  const off = await post(at(s.tenantId, `people/${add.body.userId}/disable`));
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.status, 'disabled');
  assert.equal((await signInWith(s.slug, email, add.body.temporaryPassword)).status, 401);
  const open = await one('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1 AND revoked_at IS NULL', [add.body.userId]);
  assert.equal(open.n, 0);
  assert.equal((await trail(s.tenantId, 'app_user.disabled', add.body.userId)).length, 1);
  assert.equal((await trail(id.platform, 'app_user.disabled', add.body.userId)).length, 1);

  const on = await post(at(s.tenantId, `people/${add.body.userId}/enable`));
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.status, 'active');
  assert.equal((await signInWith(s.slug, email, add.body.temporaryPassword)).status, 200);
  assert.equal((await trail(id.platform, 'app_user.enabled', add.body.userId)).length, 1);
});

test('a reset or disable whose audit fails on either side is undone', async () => {
  const email = freshEmail(s, 'rolled');
  const add = await post(at(s.tenantId, 'people'), { name: 'Rolled Platform', email });
  const password = add.body.temporaryPassword;
  for (const [tenant, action, path] of [
    [s.tenantId, 'auth.password_reset', 'password-reset'],
    [id.platform, 'auth.password_reset', 'password-reset'],
    [s.tenantId, 'app_user.disabled', 'disable'],
    [id.platform, 'app_user.disabled', 'disable'],
  ]) {
    await owner.query(`
      CREATE FUNCTION refuse_platform_people_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' AND NEW.tenant_id = '${tenant}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_platform_people_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_platform_people_audit()',
    );
    try {
      assert.equal((await post(at(s.tenantId, `people/${add.body.userId}/${path}`))).status, 500, `${action} in ${tenant}`);
    } finally {
      await owner.query('DROP TRIGGER refuse_platform_people_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_platform_people_audit()');
    }
  }
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [add.body.userId])).status, 'invited');
  assert.equal((await signInWith(s.slug, email, password)).status, 200, 'the first password still works');
});

test('resetting, disabling and enabling need platform_tenants W; a school user is refused', async () => {
  for (const action of ['password-reset', 'disable', 'enable']) {
    const path = at(s.tenantId, `people/${s.principal}/${action}`);
    assert.equal((await post(path, undefined, 'viewer')).status, 403, action);
    assert.equal((await post(path, undefined, 'sales')).status, 403, action);
    assert.equal((await post(path, undefined, 'principal')).status, 403, action);
    assert.equal((await post(path, undefined, null)).status, 401, action);
  }
  assert.equal((await one('SELECT status FROM app_user WHERE id = $1', [s.principal])).status, 'active');
});

test('a platform operator changes their own password', async () => {
  const mine = await signInWith('platform', 'viewer@campusos.example', PASSWORD);
  assert.equal(mine.status, 200);
  const r = await call('POST', 'me/password', mine.body.accessToken, { current: PASSWORD, next: 'the viewer’s new passphrase' });
  assert.equal(r.status, 204, JSON.stringify(r.body));
  assert.equal((await signInWith('platform', 'viewer@campusos.example', 'the viewer’s new passphrase')).status, 200);
  const [row] = await trail(id.platform, 'auth.password_changed', id['viewer@campusos.example']);
  assert.ok(row);
});
