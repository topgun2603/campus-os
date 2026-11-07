import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The lists a school authors.
 *
 * Reading them is `student_records` R, because every form that offers
 * a dropdown needs them; changing them is `roles_audit` W, because
 * changing what the whole school may choose from is administration
 * rather than data entry.
 *
 * The behaviour worth pinning is what follows from records pointing
 * at an option by value rather than by id: an option left out of a
 * save is retired and not deleted, a system list cannot be removed
 * because a screen asks for it by key, and the one genuinely
 * destructive operation records the value it destroyed, since the
 * audit trail becomes the only remaining explanation of it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_settings_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await signIn('head@lists.example');
  token.teacher = await signIn('teacher@lists.example');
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
    body: JSON.stringify({ tenantSlug: 'list-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);
const put = (p, w, b) => call('PUT', p, w, b);
const del = (p, w) => call('DELETE', p, w);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('list-school', 'List School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  /*
   * The levels the shipped matrix actually gives these roles.
   *
   * A principal holds roles_audit at W and a class teacher does not
   * hold it at all - which is the boundary these endpoints are on, so
   * inventing a stronger fixture would test nothing.
   */
  const person = async (key, email, modules) => {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.tenant, key, email],
    );
    await auth.setPassword(id.tenant, u.rows[0].id, PASSWORD);

    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    for (const [module, level] of modules) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [id.tenant, r.rows[0].id, module, level],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, u.rows[0].id, r.rows[0].id],
    );
  };

  await person('principal', 'head@lists.example', [
    ['roles_audit', 'W'],
    ['student_records', 'W'],
  ]);
  await person('class_teacher', 'teacher@lists.example', [['student_records', 'R']]);
}

// ------------------------------------------------------------ defaults

test('a school with no lists can be given the ones the product ships', async () => {
  /*
   * The service could already do this and nothing could ask it to.
   * A school that arrives outside the seed had empty dropdowns and no
   * way to fill them.
   */
  const empty = await get('settings/lists', 'principal');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.items, []);

  const { status, body } = await post('settings/lists/defaults', 'principal');
  assert.equal(status, 201);
  assert.ok(body.items.length >= 4, `only got ${body.items.length} lists`);

  const gender = body.items.find((l) => l.key === 'gender');
  assert.ok(gender, 'gender is one of them');
  assert.ok(gender.options.length > 0, 'and it arrives with options');
  assert.equal(gender.system, true);
});

/** The list as the screen sees it, retired options and all. */
const genderWith = async (retired = true) => {
  const { body } = await get(`settings/lists?includeRetired=${retired}`, 'principal');
  return body.items.find((l) => l.key === 'gender');
};

test('asking for the defaults again changes nothing a school has since done', async () => {
  /*
   * The useful shape of the request is "make sure these exist". A
   * school that has renamed something must not have it renamed back
   * by a deploy that adds a different default elsewhere.
   */
  const before = await genderWith();
  const female = before.options.find((o) => o.value === 'female');

  const renamed = await put('settings/lists/gender/options', 'principal', {
    options: [{ id: female.id, value: 'female', label: 'Female (she/her)', ordinal: 0 }],
  });
  assert.equal(renamed.status, 200);

  const again = await post('settings/lists/defaults', 'principal');
  assert.equal(again.status, 201);

  const kept = again.body.items
    .find((l) => l.key === 'gender')
    .options.find((o) => o.value === 'female');
  assert.equal(kept.label, 'Female (she/her)', 'the school edit survives');
});

// ------------------------------------------------- retire, not delete

test('an option left out of a save is retired, not deleted', async () => {
  /*
   * The decision the whole design rests on. Records hold the value
   * and not an id, so a removed row would leave every student who
   * has it rendering as nothing.
   */
  const before = await genderWith();
  assert.ok(before.options.some((o) => o.value === 'male'), 'male is there to begin with');
  const female = before.options.find((o) => o.value === 'female');

  const saved = await put('settings/lists/gender/options', 'principal', {
    options: [{ id: female.id, value: 'female', label: 'Female (she/her)', ordinal: 0 }],
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(
    saved.body.options.map((o) => o.value),
    ['female'],
    'a form is offered only what the school still uses',
  );

  const all = await genderWith();
  const male = all.options.find((o) => o.value === 'male');
  assert.ok(male, 'the row is still there');
  assert.equal(male.active, false, 'and it still explains a record that holds it');
});

test('a value that is only retired cannot be added again as a new option', async () => {
  /*
   * The honest consequence of value being the key. Bringing 'male'
   * back is restoring the row that holds it - which the screen does
   * by sending its id - and not writing a second row with the same
   * value, which would be two ways to say one thing.
   */
  const { status, body } = await put('settings/lists/gender/options', 'principal', {
    options: [{ value: 'male', label: 'Male', ordinal: 1 }],
  });
  assert.equal(status, 409);
  assert.match(body.message, /already has an option called male/);
});

test('and restoring it is sending its id back', async () => {
  const all = await genderWith();
  const male = all.options.find((o) => o.value === 'male');
  const female = all.options.find((o) => o.value === 'female');

  const saved = await put('settings/lists/gender/options', 'principal', {
    options: [
      { id: male.id, value: 'male', label: 'Male', ordinal: 0, active: true },
      { id: female.id, value: 'female', label: 'Female', ordinal: 1, active: true },
    ],
  });
  assert.equal(saved.status, 200);
  // Back in the dropdown, in the order the school just gave.
  assert.deepEqual(
    saved.body.options.map((o) => o.value),
    ['male', 'female'],
  );
});

// --------------------------------------------------- deleting for good

test('deleting an option records the value it destroyed', async () => {
  /*
   * The audit payload is the only thing left of it. A record still
   * holding the value is unexplainable without the trail, and "which
   * option was that" is a question somebody eventually asks.
   */
  const made = await post('settings/lists', 'principal', {
    key: 'uniform_size',
    name: 'Uniform size',
  });
  assert.equal(made.status, 201);

  const added = await put('settings/lists/uniform_size/options', 'principal', {
    options: [{ value: 'small', label: 'Small', ordinal: 0 }],
  });
  assert.equal(added.status, 200);
  const option = added.body.options.find((o) => o.value === 'small');

  const gone = await del(`settings/lists/uniform_size/options/${option.id}`, 'principal');
  assert.equal(gone.status, 200);
  assert.equal(gone.body.options.length, 0);

  const { rows } = await owner.query(
    `SELECT before FROM audit_event WHERE action = 'settings.option_deleted'
      ORDER BY occurred_at DESC LIMIT 1`,
  );
  assert.equal(rows[0].before.value, 'small');
  assert.equal(rows[0].before.label, 'Small');
});

test('a system list cannot be deleted, because a screen asks for it by name', async () => {
  const { status, body } = await del('settings/lists/gender', 'principal');
  assert.equal(status, 409);
  assert.match(body.message, /part of the product/);
  assert.equal((await get('settings/lists/gender', 'principal')).status, 200);
});

test('a list the school made is theirs to delete', async () => {
  assert.equal((await del('settings/lists/uniform_size', 'principal')).status, 204);
  assert.equal((await get('settings/lists/uniform_size', 'principal')).status, 404);
});

// ----------------------------------------------------------- permission

test('anybody who fills in a form may read the lists', async () => {
  // A class teacher has student_records R and no roles_audit at all.
  assert.equal((await get('settings/lists', 'teacher')).status, 200);
});

test('but changing what the school may choose from is administration', async () => {
  const refused = await put('settings/lists/gender/options', 'teacher', {
    options: [{ value: 'other', label: 'Other', ordinal: 0 }],
  });
  assert.equal(refused.status, 403);
  assert.equal((await post('settings/lists', 'teacher', { key: 'x_list', name: 'X' })).status, 403);
  assert.equal((await del('settings/lists/gender', 'teacher')).status, 403);
});

test('no token reaches none of it', async () => {
  assert.equal((await get('settings/lists', null)).status, 401);
  assert.equal((await post('settings/lists/defaults', null)).status, 401);
});
