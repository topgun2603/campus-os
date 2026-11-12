import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET and PUT /v1/roles.
 *
 * "We ship presets; schools clone and tighten per module." The second half of
 * that has not been reachable since permissions became rows. What these tests
 * mostly hold is that tightening one is recorded well enough to answer the
 * question a school asks six months later: who gave the accounts clerk the
 * medical notes, and when.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_roles_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let fixture;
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

  fixture = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'reader']) {
    token[who] = await signIn(`${who}@matrix.example`);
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
    body: JSON.stringify({ tenantSlug: 'matrix-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const list = async (who) => {
  const response = await fetch(`${base}/v1/roles`, {
    headers: { authorization: `Bearer ${token[who]}` },
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const put = async (who, id, payload) => {
  const response = await fetch(`${base}/v1/roles/${id}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const roleNamed = (body, key) => body.items.find((r) => r.key === key);

async function buildSchool() {
  const t = await owner.query(
    `INSERT INTO tenant (slug, name, modules_enabled)
     VALUES ('matrix-school', 'Matrix School', $1::jsonb) RETURNING id`,
    [JSON.stringify(['student_records', 'attendance', 'roles_audit'])],
  );
  const tenantId = t.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key}@matrix.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = { principal: await user('principal'), reader: await user('reader') };

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level, mask] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
        [tenantId, rows[0].id, module, level, mask ? JSON.stringify(mask) : null],
      );
    }
    return rows[0].id;
  };

  const roles = {
    /*
     * `W`, which is what the shipped matrix actually gives a
     * principal.
     *
     * This granted A, and the endpoints required A, so the pair
     * agreed with each other and with nothing else: no real school
     * could edit its own roles, and this test said it could. A
     * fixture that authors its own permission row has to author the
     * one a school is given.
     */
    principal: await role('principal', [
      ['roles_audit', 'W'],
      ['student_records', 'W'],
      ['attendance', 'W'],
    ]),
    reader: await role('reader', [['roles_audit', 'R']]),
    class_teacher: await role('class_teacher', [
      ['student_records', 'R', { deny: ['medical_notes', 'counsellor_notes'] }],
      ['attendance', 'W'],
    ]),
    // Held by nobody, which the list is expected to say.
    unused: await role('unused', [['attendance', 'R']]),
  };

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, userId, roleId],
    );
  await grant(people.principal, roles.principal);
  await grant(people.reader, roles.reader);

  return { tenantId, people, roles };
}

// -------------------------------------------------------------- reading it

test('the matrix comes back whole, one row per role', async () => {
  const { status, body } = await list('principal');
  assert.equal(status, 200);
  assert.deepEqual(
    body.items.map((r) => r.key).sort(),
    ['class_teacher', 'principal', 'reader', 'unused'],
  );
});

test('a field mask comes back as the fields it denies', async () => {
  // The screen has to draw "sees a student, not their medical notes", and the
  // stored shape is a jsonb blob nobody should have to know about.
  const { body } = await list('principal');
  const cell = roleNamed(body, 'class_teacher').permissions.find(
    (p) => p.module === 'student_records',
  );
  assert.equal(cell.level, 'R');
  assert.deepEqual(cell.deny.sort(), ['counsellor_notes', 'medical_notes']);
});

test('a permission with no mask says nothing about denial', async () => {
  // An empty array and an absent one would look the same on a screen and mean
  // the same thing; sending only one of them keeps it that way.
  const { body } = await list('principal');
  const cell = roleNamed(body, 'class_teacher').permissions.find((p) => p.module === 'attendance');
  assert.equal(cell.deny, undefined);
});

test('the columns are the modules the school actually has', async () => {
  // A designer offering a module the school has not switched on offers a
  // permission that does nothing, and teaches an admin we ignore their
  // settings.
  const { body } = await list('principal');
  assert.deepEqual(body.modules.sort(), ['attendance', 'roles_audit', 'student_records']);
});

test('a role held by nobody says so', async () => {
  // The one a school can change without consequence, and the thing an admin
  // most wants to know before touching a row.
  const { body } = await list('principal');
  assert.equal(roleNamed(body, 'unused').grantCount, 0);
  assert.equal(roleNamed(body, 'principal').grantCount, 1);
});

// -------------------------------------------------------------- changing it

test('a role’s row is replaced, not merged', async () => {
  // A module absent from the payload is set to none. It is the only way to say
  // "take this away" without a second endpoint.
  const { status, body } = await put('principal', fixture.roles.class_teacher, {
    permissions: [{ module: 'attendance', level: 'R' }],
    reason: 'Form tutors no longer submit registers',
  });
  assert.equal(status, 200);
  assert.deepEqual(body.permissions, [{ module: 'attendance', level: 'R' }]);

  const after = await list('principal');
  assert.equal(roleNamed(after.body, 'class_teacher').permissions.length, 1);
});

test('the change is recorded with what it was and what it became', async () => {
  // "Who gave the accounts clerk the medical notes, and when" is the question
  // this data exists to answer, and an event recording only the new state
  // could not.
  const { rows } = await owner.query(
    `SELECT summary, reason, before, after FROM audit_event
      WHERE tenant_id = $1 AND action = 'role.permissions_changed'
      ORDER BY occurred_at DESC LIMIT 1`,
    [fixture.tenantId],
  );
  const event = rows[0];
  assert.ok(event, 'a permission change was not recorded');
  assert.match(event.summary, /class_teacher/);
  assert.match(event.reason, /no longer submit registers/);
  assert.equal(event.before.permissions.length, 2);
  assert.equal(event.after.permissions.length, 1);
});

test('a mask can be added to a module the role already had', async () => {
  const { body } = await put('principal', fixture.roles.class_teacher, {
    permissions: [
      { module: 'student_records', level: 'R', deny: ['medical_notes'] },
      { module: 'attendance', level: 'W' },
    ],
  });
  const cell = body.permissions.find((p) => p.module === 'student_records');
  assert.deepEqual(cell.deny, ['medical_notes']);
});

test('a module the school does not have is refused, and says which', async () => {
  const { status, body } = await put('principal', fixture.roles.class_teacher, {
    permissions: [{ module: 'invoicing_payments', level: 'W' }],
  });
  assert.equal(status, 400);
  assert.match(body.message, /does not have invoicing_payments/);
});

test('a module twice in one payload is refused rather than half applied', async () => {
  const { status, body } = await put('principal', fixture.roles.class_teacher, {
    permissions: [
      { module: 'attendance', level: 'R' },
      { module: 'attendance', level: 'W' },
    ],
  });
  assert.equal(status, 400);
  assert.match(body.message, /appears twice/);
});

test('a level nobody defined is refused before it reaches the database', async () => {
  const { status } = await put('principal', fixture.roles.class_teacher, {
    permissions: [{ module: 'attendance', level: 'N' }],
  });
  assert.equal(status, 400);
});

test('a role that does not exist is not found', async () => {
  const { status } = await put('principal', randomUUID(), { permissions: [] });
  assert.equal(status, 404);
});

// ----------------------------------------------------------------- the door

test('reading the matrix and changing it are different permissions', async () => {
  // Changing what a role may see changes it for everybody holding that role,
  // at once, without their knowing. That is a different kind of act from
  // editing a record, and a school should be able to decide separately who may
  // do it.
  const read = await list('reader');
  assert.equal(read.status, 200);

  const write = await put('reader', fixture.roles.class_teacher, {
    permissions: [{ module: 'attendance', level: 'W' }],
  });
  assert.equal(write.status, 403);
});

test('an unauthenticated change is refused', async () => {
  const { status } = await put(null, fixture.roles.class_teacher, { permissions: [] });
  assert.equal(status, 401);
});

test('a refused change leaves the role alone', async () => {
  const before = await list('principal');
  await put('reader', fixture.roles.class_teacher, { permissions: [] });
  const after = await list('principal');
  assert.deepEqual(
    roleNamed(after.body, 'class_teacher').permissions,
    roleNamed(before.body, 'class_teacher').permissions,
  );
});

test('a school with no switch-list of its own is offered every module, and can save one', async () => {
  // modules_enabled NULL means nothing is switched off; read as an empty list
  // it left a school opened from scratch with a role editor of no rows and
  // every save refused (2026-11-12).
  const { tenantId, roles } = fixture;
  const before = (await owner.query('SELECT modules_enabled FROM tenant WHERE id = $1', [tenantId])).rows[0].modules_enabled;
  await owner.query('UPDATE tenant SET modules_enabled = NULL WHERE id = $1', [tenantId]);
  try {
    const { status, body } = await list('principal');
    assert.equal(status, 200);
    assert.ok(body.modules.length > 3, `only ${body.modules.length} modules offered`);
    assert.ok(body.modules.includes('library'), 'a module beyond the old switch-list is offered');
    const saved = await put('principal', roles.unused, { permissions: [{ module: 'library', level: 'R' }] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  } finally {
    await owner.query('UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1', [tenantId, JSON.stringify(before)]);
  }
});
