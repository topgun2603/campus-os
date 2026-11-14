import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_fees_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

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
const put = (p, w, b) => call('PUT', p, w, b);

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

// ----------------------------------------------------------- duplicate

test('a structure copies onto another class, as a draft', async () => {
  /*
   * How a school prices ten classes without typing ten grids. The
   * copy is a draft whatever the original was, because a duplicate
   * nobody has looked at is not a price anybody agreed to.
   */
  const other = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Class 7', 7) RETURNING id`,
    [id.tenant, id.branch],
  );
  id.class7 = other.rows[0].id;

  // Price the original first so there is something to copy.
  await post(`fees/structures/${id.structure}/lines`, 'clerk', {
    lines: [
      { feeHeadId: id.tuition, instalmentNo: 1, amountPaise: 1600000 },
      { feeHeadId: id.tuition, instalmentNo: 2, amountPaise: 1600000 },
      { feeHeadId: id.exam, instalmentNo: 1, amountPaise: 250000 },
    ],
  });

  const { status, body } = await post(`fees/structures/${id.structure}/duplicate`, 'clerk', {
    classId: id.class7,
    name: 'Class 7 - standard',
  });

  assert.equal(status, 201);
  assert.equal(body.status, 'draft');
  assert.equal(body.className, 'Class 7');
  assert.equal(body.lines.length, 3);
  assert.equal(body.totalPaise, 3450000, 'the same money as the original');
  id.copy = body.id;
});

test('and can add a percentage on the way, rounded to the rupee', async () => {
  /*
   * Grade 2 is Grade 1 plus a bit. Rounding to the rupee because a
   * fee with paise in it is a fee somebody has to explain - 16,000
   * plus five per cent is 16,800, not 16,800.00.
   */
  const other = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Class 8', 8) RETURNING id`,
    [id.tenant, id.branch],
  );

  const { body } = await post(`fees/structures/${id.structure}/duplicate`, 'clerk', {
    classId: other.rows[0].id,
    name: 'Class 8 - standard',
    upliftPercent: 5,
  });

  const tuition = body.lines.filter((l) => l.head === 'tuition');
  assert.equal(tuition[0].amountPaise, 1680000, '16,000 + 5% = 16,800');
  assert.ok(body.lines.every((l) => l.amountPaise % 100 === 0), 'no paise anywhere');
});

test('a copy onto a class that already has one of that name is refused', async () => {
  const { status, body } = await post(`fees/structures/${id.structure}/duplicate`, 'clerk', {
    classId: id.class7,
    name: 'Class 7 - standard',
  });
  assert.equal(status, 409);
  assert.match(body.message, /own name/);
});

// -------------------------------------------------------------- delete

test('a draft can be deleted outright', async () => {
  // Nothing has been billed from it, so nothing becomes unexplainable.
  assert.equal((await call('DELETE', `fees/structures/${id.copy}`, 'clerk')).status, 204);
  assert.equal((await get(`fees/structures/${id.copy}`, 'clerk')).status, 404);
});

test('but one in force is archived instead, and says so', async () => {
  await post(`fees/structures/${id.structure}/status`, 'head', { status: 'active' });
  const { status, body } = await call('DELETE', `fees/structures/${id.structure}`, 'clerk');
  assert.equal(status, 409);
  assert.match(body.message, /archived rather than deleted/);
  await post(`fees/structures/${id.structure}/status`, 'head', { status: 'draft' });
});

// ------------------------------------------- discounts and scholarships

test('a school offers a discount, by percentage or by amount', async () => {
  const percent = await post('fees/schemes', 'clerk', {
    name: 'Sibling discount',
    kind: 'sibling',
    percent: 10,
    description: 'Second and subsequent children.',
  });
  assert.equal(percent.status, 201);

  const { status, body } = await post('fees/schemes', 'clerk', {
    name: 'Staff ward',
    kind: 'staff_ward',
    amountPaise: 400000,
  });
  assert.equal(status, 201);

  const sibling = body.find((s) => s.name === 'Sibling discount');
  const staff = body.find((s) => s.name === 'Staff ward');
  // One string the screen prints without deciding which column is real.
  assert.equal(sibling.value, '10%');
  assert.equal(staff.value, '₹4,000');
  assert.equal(sibling.granted, 0);
  id.sibling = sibling.id;
});

test('never both and never neither, said in a sentence', async () => {
  const both = await post('fees/schemes', 'clerk', {
    name: 'Both',
    kind: 'x',
    percent: 10,
    amountPaise: 400000,
  });
  assert.equal(both.status, 409);
  assert.match(both.body.message, /not both/);

  const neither = await post('fees/schemes', 'clerk', { name: 'Neither', kind: 'x' });
  assert.equal(neither.status, 409);
  assert.match(neither.body.message, /take something off/);
});

test('two of one name is two answers to one question', async () => {
  const { status, body } = await post('fees/schemes', 'clerk', {
    name: 'Sibling discount',
    kind: 'sibling',
    percent: 15,
  });
  assert.equal(status, 409);
  assert.match(body.message, /already a scheme called/);
});

test('retiring one stops it being offered and keeps it readable', async () => {
  const { status, body } = await put(`fees/schemes/${id.sibling}`, 'clerk', {
    name: 'Sibling discount',
    kind: 'sibling',
    percent: 10,
    active: false,
  });
  assert.equal(status, 200);
  const sibling = body.find((s) => s.id === id.sibling);
  assert.equal(sibling.active, false);
  assert.equal(sibling.name, 'Sibling discount');
});

test('one nobody has been given can be deleted', async () => {
  const { body } = await call('DELETE', `fees/schemes/${id.sibling}`, 'clerk');
  assert.ok(!body.some((s) => s.id === id.sibling));
});

test('reading the schemes needs only read, changing them needs write', async () => {
  assert.equal((await get('fees/schemes', 'clerk')).status, 200);
  assert.equal((await get('fees/schemes', null)).status, 401);
});

// --------------------------------------------- what the screen needs

test('the list says what each structure charges FOR, not only how much', async () => {
  /*
   * The screen's own row: a class, a total, and the heads that make it
   * up. Without this the console would fetch each structure to draw one
   * table, which is fifteen requests for one screen.
   */
  const { body } = await get('fees/structures', 'clerk');
  const priced = body.find((s) => s.id === id.structure);
  assert.deepEqual(priced.heads, ['Tuition', 'Board examination fee'], 'in the school\u2019s own order');

  // A structure nobody has priced has no heads, and an empty array is
  // the honest answer rather than a null the screen has to guard.
  const bare = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2026-27',
    name: 'Nothing priced',
  });
  const again = await get('fees/structures', 'clerk');
  assert.deepEqual(again.body.find((s) => s.id === bare.body.id).heads, []);
  await call('DELETE', `fees/structures/${bare.body.id}`, 'clerk');
});

test('the classes a structure can be written for come from fees, not students', async () => {
  /*
   * A bursar prices Class 6 without being allowed to read one child in
   * it. `GET /v1/classes` is behind `student_records` and narrowed to
   * the classes holding a child the caller can see, which for this
   * clerk is none of them - so pricing has its own list.
   */
  const { status, body } = await get('fees/classes', 'clerk');
  assert.equal(status, 200);

  const six = body.find((c) => c.id === id.class);
  assert.equal(six.name, 'Class 6');
  assert.equal(six.branchName, 'Main');
  assert.equal(six.academicYear, '2026-27');
  assert.equal(six.priced, true, 'Class 6 has a structure, so a picker should say so');

  // And the student list refuses the same person, which is the whole
  // reason this endpoint exists.
  assert.equal((await get('classes', 'clerk')).status, 403);
});

test('a class with no structure is offered, and one with no permission is not', async () => {
  const free = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Class 11', 11) RETURNING id`,
    [id.tenant, id.branch],
  );
  const { body } = await get('fees/classes', 'clerk');
  assert.equal(body.find((c) => c.id === free.rows[0].id).priced, false);

  assert.equal((await get('fees/classes', null)).status, 401);
});

test('the list is in the school’s order, not the alphabet', async () => {
  /*
   * Class 10 sorts before Class 2, and no school lists them that way -
   * which is the whole reason `class` carries an ordinal. Found by
   * running the screen against a real register: Class 1, 10, 11, 12, 2.
   */
  const rows = [];
  for (const [name, ordinal] of [['Class 2', 2], ['Class 10', 10]]) {
    const c = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2027-28', $3, $4) RETURNING id`,
      [id.tenant, id.branch, name, ordinal],
    );
    const made = await post('fees/structures', 'clerk', {
      branchId: id.branch,
      academicYear: '2027-28',
      name: `${name} plan`,
      classId: c.rows[0].id,
    });
    rows.push(made.body.id);
  }

  const { body } = await get('fees/structures?academicYear=2027-28', 'clerk');
  assert.deepEqual(
    body.map((s) => s.className),
    ['Class 2', 'Class 10'],
    'the ordinal decides, so 2 comes before 10',
  );

  for (const structureId of rows) await call('DELETE', `fees/structures/${structureId}`, 'clerk');
});

// ---------------------------------------------------------- permission

test('reading what a class pays needs the fee structure module', async () => {
  assert.equal((await get('fees/structures', 'clerk')).status, 200);
  assert.equal((await get('fees/heads', null)).status, 401);
  assert.equal((await post('fees/structures', null, {})).status, 401);
});

// --------------------------------------------- putting drafts in force together

/*
 * S4-API-104. A school prices every class and then had to open each one and
 * press "Put in force" on it. The bulk route is that press, many times, by
 * someone who may approve - with each structure still checked and audited on
 * its own.
 */
async function pricedDraft(name) {
  // A class of its own: since S4-API-102 two campus defaults cannot both be in
  // force for one year, because each would bill every pupil.
  const klass = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2028-29', $3, 50) RETURNING id`,
    [id.tenant, id.branch, name],
  );
  const made = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2028-29',
    name,
    classId: klass.rows[0].id,
  });
  await post(`fees/structures/${made.body.id}/lines`, 'clerk', {
    lines: [{ feeHeadId: id.tuition, instalmentNo: 1, amountPaise: 2000000 }],
  });
  return made.body.id;
}

test('putting drafts in force together is an approval too', async () => {
  const draft = await pricedDraft('Bulk - clerk tries');
  const { status } = await post('fees/structures/activate', 'clerk', { ids: [draft] });
  assert.equal(status, 403);
  const { body } = await get(`fees/structures/${draft}`, 'clerk');
  assert.equal(body.status, 'draft');
});

test('the drafts that can go, go; the rest are named with the reason', async () => {
  const first = await pricedDraft('Bulk - first');
  const second = await pricedDraft('Bulk - second');
  const empty = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2028-29',
    name: 'Bulk - empty',
  });
  const missing = randomUUID();

  const { status, body } = await post('fees/structures/activate', 'head', {
    ids: [first, empty.body.id, second, missing],
  });
  assert.equal(status, 200);
  assert.deepEqual(body.activated.map((s) => s.id), [first, second]);
  assert.deepEqual(body.skipped.map((s) => s.id), [empty.body.id, missing]);
  assert.match(body.skipped[0].reason, /bill nothing/);
  assert.equal(body.skipped[1].name, null);

  for (const structureId of [first, second]) {
    assert.equal((await get(`fees/structures/${structureId}`, 'clerk')).body.status, 'active');
  }
  assert.equal((await get(`fees/structures/${empty.body.id}`, 'clerk')).body.status, 'draft');

  // One decision per structure in the trail, the same as pressing it on each.
  const { rows } = await owner.query(
    `SELECT entity_id FROM audit_event
      WHERE action = 'fee.structure_active' AND entity_id = ANY($1::uuid[])`,
    [[first, second, empty.body.id]],
  );
  assert.deepEqual(rows.map((r) => r.entity_id).sort(), [first, second].sort());
});

test('a structure already in force is not a draft, and when nothing can go nothing does', async () => {
  const live = await pricedDraft('Bulk - already live');
  await post(`fees/structures/${live}/status`, 'head', { status: 'active' });
  const empty = await post('fees/structures', 'clerk', {
    branchId: id.branch,
    academicYear: '2028-29',
    name: 'Bulk - still empty',
  });

  const { status, body } = await post('fees/structures/activate', 'head', {
    ids: [live, empty.body.id],
  });
  assert.equal(status, 422);
  assert.match(body.message, /already in force/);
  assert.match(body.message, /bill nothing/);
  assert.equal((await get(`fees/structures/${empty.body.id}`, 'clerk')).body.status, 'draft');
});

test("another school's draft is not found, and stays a draft", async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-fee-school', 'Other') RETURNING id",
  );
  const branch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [other.rows[0].id],
  );
  const theirs = await owner.query(
    `INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name)
     VALUES ($1, $2, '2028-29', 'Theirs') RETURNING id`,
    [other.rows[0].id, branch.rows[0].id],
  );
  const ours = await pricedDraft('Bulk - ours');

  const { status, body } = await post('fees/structures/activate', 'head', {
    ids: [ours, theirs.rows[0].id],
  });
  assert.equal(status, 200);
  assert.deepEqual(body.skipped, [{ id: theirs.rows[0].id, name: null, reason: 'No such fee structure.' }]);
  const { rows } = await owner.query('SELECT status FROM fee_structure WHERE id = $1', [theirs.rows[0].id]);
  assert.equal(rows[0].status, 'draft');
});

test('an empty list, a repeated id or a non-id is refused before the database sees it', async () => {
  const draft = await pricedDraft('Bulk - validation');
  for (const ids of [[], [draft, draft], ['not-an-id']]) {
    const { status } = await post('fees/structures/activate', 'head', { ids });
    assert.equal(status, 400, JSON.stringify(ids));
  }
});
