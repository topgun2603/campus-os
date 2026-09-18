import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * What a school decided to charge.
 *
 * Behind `fee_structure` and not `invoicing_payments`, which is most of
 * what these tests are about: a clerk who chases what is owed has no
 * business setting what a class pays, and activating a structure -
 * making it billable to every family in a class - is an approval
 * rather than a write.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_fees_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  token.head = await signIn('head@fees.example');
  token.clerk = await signIn('clerk@fees.example');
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
    body: JSON.stringify({ tenantSlug: 'fee-school', email, password: PASSWORD }),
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

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('fee-school', 'Fee School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  id.branch = b.rows[0].id;

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Class 6', 6) RETURNING id`,
    [id.tenant, id.branch],
  );
  id.class = c.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  // The head decides what a class pays. The clerk types amounts and
  // cannot make them billable.
  for (const [key, level] of [
    ['head', 'A'],
    ['clerk', 'W'],
  ]) {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.tenant, key, `${key}@fees.example`],
    );
    await auth.setPassword(id.tenant, u.rows[0].id, PASSWORD);

    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'fee_structure', $3, NULL)`,
      [id.tenant, r.rows[0].id, level],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, u.rows[0].id, r.rows[0].id],
    );
  }
}

// -------------------------------------------------------------- heads

test('a fee slip form can learn what a line may be made of', async () => {
  const tuition = await post('fees/heads', 'clerk', {
    key: 'tuition',
    name: 'Tuition',
    ordinal: 1,
  });
  assert.equal(tuition.status, 201);

  const { status, body } = await post('fees/heads', 'clerk', {
    key: 'exam_board',
    name: 'Board examination fee',
    // The school collects it for a board and does not own it.
    concessionable: false,
    ordinal: 2,
  });
  assert.equal(status, 201);
  assert.deepEqual(
    body.map((h) => h.key),
    ['tuition', 'exam_board'],
  );
  assert.equal(body[1].concessionable, false);
  // Nothing charges either of them yet, so both can still be renamed.
  assert.deepEqual(
    body.map((h) => h.inUse),
    [false, false],
  );

  id.tuition = body[0].id;
  id.exam = body[1].id;
});

test('a key is not reused, because reports join on it across years', async () => {
  const { status, body } = await post('fees/heads', 'clerk', { key: 'tuition', name: 'Tuition 2' });
  assert.equal(status, 409);
  assert.match(body.message, /already a head called tuition/);
});

test('a key that is not a key is refused before the database sees it', async () => {
  const { status, body } = await post('fees/heads', 'clerk', { key: 'Tuition Fee!', name: 'x' });
  assert.equal(status, 400);
  assert.match(JSON.stringify(body.message), /lower case/);
});

// --------------------------------------------------------- structures

test('a structure starts as a draft, billing nothing', async () => {
  const { status, body } = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2026-27',
    name: 'Class 6 - standard',
    classId: id.class,
    instalments: 3,
  });

  assert.equal(status, 201);
  assert.equal(body.status, 'draft');
  assert.equal(body.editable, true);
  assert.equal(body.totalPaise, 0);
  assert.equal(body.className, 'Class 6');
  assert.deepEqual(body.lines, []);

  id.structure = body.id;
});

test('the same name for the same class and year is a 409', async () => {
  const { status } = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2026-27',
    name: 'Class 6 - standard',
    classId: id.class,
  });
  assert.equal(status, 409);
});

test('pricing it is the whole grid at once', async () => {
  /*
   * Instalments down, heads across. Sending all of it is what makes
   * "I removed a row" expressible - one cell at a time would need a
   * delete endpoint and a client that remembers what it has sent.
   */
  const { status, body } = await post(`fees/structures/${id.structure}/lines`, 'clerk', {
    lines: [
      { feeHeadId: id.tuition, instalmentNo: 1, amountPaise: 1600000, dueOn: '2026-06-10' },
      { feeHeadId: id.tuition, instalmentNo: 2, amountPaise: 1600000, dueOn: '2026-09-10' },
      { feeHeadId: id.tuition, instalmentNo: 3, amountPaise: 1600000, dueOn: '2027-01-10' },
      { feeHeadId: id.exam, instalmentNo: 1, amountPaise: 250000 },
    ],
  });

  assert.equal(status, 201);
  assert.equal(body.lines.length, 4);
  assert.equal(body.totalPaise, 5050000);
  assert.equal(body.total, '₹50,500');
  // Ordered as a slip reads: by instalment, then the school's own order.
  assert.deepEqual(
    body.lines.slice(0, 2).map((l) => l.head),
    ['tuition', 'exam_board'],
  );
});

test('sending the grid again replaces it rather than adding to it', async () => {
  const { body } = await post(`fees/structures/${id.structure}/lines`, 'clerk', {
    lines: [{ feeHeadId: id.tuition, instalmentNo: 1, amountPaise: 1000000 }],
  });
  assert.equal(body.lines.length, 1);
  assert.equal(body.totalPaise, 1000000);
});

test('an instalment the structure does not have is a 422', async () => {
  const { status, body } = await post(`fees/structures/${id.structure}/lines`, 'clerk', {
    lines: [{ feeHeadId: id.tuition, instalmentNo: 7, amountPaise: 100 }],
  });
  assert.equal(status, 422);
  assert.match(body.message, /3 instalments/);
});

test('a head in use says so, so nobody renames it casually', async () => {
  const { body } = await get('fees/heads', 'clerk');
  assert.equal(body.find((h) => h.key === 'tuition').inUse, true);
  assert.equal(body.find((h) => h.key === 'exam_board').inUse, false);
});

// ---------------------------------------------------------- activating

test('an empty structure cannot be activated', async () => {
  // It would bill nothing and the trigger would mark every family paid.
  const empty = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2026-27',
    name: 'Empty',
  });
  const { status, body } = await post(`fees/structures/${empty.body.id}/status`, 'head', {
    status: 'active',
  });
  assert.equal(status, 422);
  assert.match(body.message, /bill nothing/);
});

test('activating is an approval, not a write', async () => {
  /*
   * The permission split this screen exists for. Typing the amounts is
   * clerical; making them binding on every family in a class is not.
   */
  const refused = await post(`fees/structures/${id.structure}/status`, 'clerk', {
    status: 'active',
  });
  assert.equal(refused.status, 403);

  const { status, body } = await post(`fees/structures/${id.structure}/status`, 'head', {
    status: 'active',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'active');
  assert.equal(body.editable, false);
});

test('an active structure’s amounts are closed', async () => {
  const { status, body } = await post(`fees/structures/${id.structure}/lines`, 'clerk', {
    lines: [{ feeHeadId: id.tuition, instalmentNo: 1, amountPaise: 1 }],
  });
  assert.equal(status, 409);
  assert.match(body.message, /two different demands/);
});

test('it can be reopened if nothing has been billed, and the trail says so', async () => {
  await post(`fees/structures/${id.structure}/status`, 'head', { status: 'draft' });
  const { body } = await get(`fees/structures/${id.structure}`, 'clerk');
  assert.equal(body.editable, true);

  const { rows } = await owner.query(
    `SELECT action, before, after FROM audit_event
      WHERE entity_type = 'fee_structure' ORDER BY occurred_at DESC LIMIT 1`,
  );
  assert.equal(rows[0].action, 'fee.structure_draft');
  assert.equal(rows[0].before.status, 'active');
  assert.equal(rows[0].after.status, 'draft');
});

// ---------------------------------------------------------- permission

test('reading what a class pays needs the fee structure module', async () => {
  assert.equal((await get('fees/structures', 'clerk')).status, 200);
  assert.equal((await get('fees/heads', null)).status, 401);
  assert.equal((await post('fees/structures', null, {})).status, 401);
});
