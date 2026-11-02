import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Products: five named sets of modules, held by a school from a date, and the
 * gate their union (S4-API-37, ADR-0026).
 *
 * What must hold:
 *
 * - every school module belongs to exactly one product, and the database's
 *   copy of the lists (app_product_modules) equals the code's;
 * - a school's people cannot reach the routes; R reads, A writes;
 * - a school with no product rows behaves exactly as before (its plan decides);
 * - holding products opens their union and the shared roster modules, closes
 *   the rest with a reason, and never widens a role;
 * - dropping a product that strands data is refused until acknowledged, and
 *   the data comes back when the product does;
 * - a change can be scheduled; a change that changes nothing loses;
 * - prices are data, set and audited; MRR is students x prices and says so;
 * - every change writes its audit row; a school reads zero rows of either table.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_products_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const ALL_MODULES = JSON.parse(readFileSync(join(REPO, 'authz', 'default-matrix.json'), 'utf8')).modules;
const ADDONS = ['claude_addon'];
const MATRIX_SCHOOL_MODULES = Object.keys(ALL_MODULES).filter((m) => !m.startsWith('$') && !ADDONS.includes(m));

let owner;
let appDb;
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
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await seed();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@aischool.example');
  token.reader = await signIn('platform', 'reader@aischool.example');
  token.greenwood = await signIn('greenwood', 'head@greenwood.example');
  token.riverdale = await signIn('riverdale', 'head@riverdale.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await appDb?.end();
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

const call = async (method, path, bearer, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, b) => call('GET', p, b);
const post = (p, b, payload) => call('POST', p, b, payload);
const put = (p, b, payload) => call('PUT', p, b, payload);

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind]))
      .rows[0].id;
  id.platform = await tenant('platform', 'AI School', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');

  const branch = async (tenantId) =>
    (
      await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [
        tenantId,
      ])
    ).rows[0].id;
  id.platformBranch = await branch(id.platform);
  id.greenwoodBranch = await branch(id.greenwood);
  id.riverdaleBranch = await branch(id.riverdale);

  const person = async (tenantId, name, email, roleKey, modules) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      roleKey,
    ]);
    for (const [module, level] of modules) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
        [tenantId, r.rows[0].id, module, level],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, u.rows[0].id, r.rows[0].id],
    );
    return u.rows[0].id;
  };

  await person(id.platform, 'Gowtham', 'ops@aischool.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'Reena', 'reader@aischool.example', 'plan_reader', [['platform_tenants', 'R']]);

  for (const [tenantId, email] of [
    [id.greenwood, 'head@greenwood.example'],
    [id.riverdale, 'head@riverdale.example'],
  ]) {
    await person(tenantId, 'A Head', email, 'principal', [
      ['student_records', 'A'],
      ['library', 'A'],
      ['transport', 'A'],
      ['roles_audit', 'R'],
      ['platform_tenants', 'A'],
    ]);
  }

  // Greenwood's pupils: what dropping every product would strand, and what
  // a per-student price is multiplied by.
  for (const [n, name] of [
    [1, 'Aarav Sharma'],
    [2, 'Diya Patel'],
  ]) {
    await owner.query(
      "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, $3, $4, 'enrolled')",
      [id.greenwood, id.greenwoodBranch, `ADM-${n}`, name],
    );
  }
}

const modulesOf = async (bearer) => (await get('me/context', bearer)).body.modules.map((m) => m.key).sort();
const change = (school, payload) =>
  post(`platform/tenants/${school}/products`, token.operator, { reason: 'Signed for it.', ...payload });

// ----------------------------------------------------------- the catalogue

test('every school module belongs to exactly one product, and the database agrees with the code', async () => {
  const { PRODUCTS, UNDER_EVERY_PRODUCT } = await import('../dist/platform/products.js');
  const { SCHOOL_MODULES } = await import('../dist/platform/school-modules.js');
  assert.deepEqual([...SCHOOL_MODULES].sort(), [...MATRIX_SCHOOL_MODULES].sort());

  const owners = new Map();
  for (const [key, product] of Object.entries(PRODUCTS)) {
    for (const module of product.modules) owners.set(module, [...(owners.get(module) ?? []), key]);
  }
  const homeless = MATRIX_SCHOOL_MODULES.filter((m) => !owners.has(m));
  assert.deepEqual(homeless, [], 'a module in no product: assign it in products.ts and 0235');
  const twice = [...owners].filter(([, keys]) => keys.length > 1).map(([m]) => m);
  assert.deepEqual(twice, [], 'a module in two products');
  const unknown = [...owners.keys()].filter((m) => !MATRIX_SCHOOL_MODULES.includes(m));
  assert.deepEqual(unknown, [], 'a product names a module the matrix does not have');
  for (const m of UNDER_EVERY_PRODUCT) assert.ok(owners.has(m), m);

  for (const [key, product] of Object.entries(PRODUCTS)) {
    const { rows } = await owner.query('SELECT app_product_modules($1) AS m', [key]);
    assert.deepEqual([...rows[0].m].sort(), [...product.modules].sort(), `app_product_modules('${key}')`);
  }
  const shared = await owner.query('SELECT app_product_shared_modules() AS m');
  assert.deepEqual([...shared.rows[0].m].sort(), [...UNDER_EVERY_PRODUCT].sort());
  assert.deepEqual((await owner.query("SELECT app_product_modules('nothing') AS m")).rows[0].m, []);
});

test('every permission key belongs to exactly one plug-in module, inside its product, and every need exists (S4-API-41)', async () => {
  const { PLUG_IN_MODULES, PLUG_IN_MODULE_KEYS } = await import('../dist/platform/plug-in-modules.js');
  const { PRODUCTS } = await import('../dist/platform/products.js');
  assert.equal(PLUG_IN_MODULES.length, 14, "the owner's thirteen and Hostel");
  assert.deepEqual(PLUG_IN_MODULES.map((m) => m.key), [...PLUG_IN_MODULE_KEYS]);

  const homes = new Map();
  for (const m of PLUG_IN_MODULES) {
    for (const key of m.permissionKeys) homes.set(key, [...(homes.get(key) ?? []), m.key]);
  }
  assert.deepEqual(
    MATRIX_SCHOOL_MODULES.filter((k) => !homes.has(k)),
    [],
    'a permission key in no plug-in module: give it one in plug-in-modules.ts',
  );
  assert.deepEqual(
    [...homes].filter(([, ms]) => ms.length > 1).map(([k]) => k),
    [],
    'a permission key in two plug-in modules',
  );
  assert.deepEqual([...homes.keys()].filter((k) => !MATRIX_SCHOOL_MODULES.includes(k)), [], 'not a matrix key');
  for (const add of ADDONS) assert.ok(!homes.has(add), `${add} is an add-on, bought beside a product`);

  for (const m of PLUG_IN_MODULES) {
    for (const key of m.permissionKeys) {
      assert.ok(PRODUCTS[m.product].modules.includes(key), `${m.key}'s ${key} is not in ${m.product}`);
    }
    // A planned key must not already exist (then it is a permission key) nor be planned twice.
    for (const key of m.plannedKeys) assert.ok(!MATRIX_SCHOOL_MODULES.includes(key), `${key} exists: move it to permissionKeys`);
    for (const need of m.needs) {
      assert.ok(PLUG_IN_MODULE_KEYS.includes(need.module), `${m.key} needs ${need.module}, which does not exist`);
      assert.notEqual(need.module, m.key, `${m.key} needs itself`);
    }
  }
  const planned = PLUG_IN_MODULES.flatMap((m) => m.plannedKeys);
  assert.equal(new Set(planned).size, planned.length, 'a planned key in two modules');

  // Each product has a core module, so holding it always opens something.
  for (const key of Object.keys(PRODUCTS)) {
    assert.ok(PLUG_IN_MODULES.some((m) => m.product === key && m.core), `${key} has no core module`);
  }
  // The ADR-0029 dependencies, as decided.
  const needs = (key) => PLUG_IN_MODULES.find((m) => m.key === key).needs.map((n) => n.module);
  assert.deepEqual(needs('examinations'), ['academics']);
  assert.deepEqual(needs('hostel'), ['accounts']);
  assert.deepEqual(needs('store'), ['accounts']);
});

test('the catalogue is served to the platform, and to no school', async () => {
  const served = await get('platform/modules', token.reader);
  assert.equal(served.status, 200, JSON.stringify(served.body));
  assert.equal(served.body.items.length, 14);
  assert.equal(served.body.products.length, 5);
  const accounts = served.body.items.find((m) => m.key === 'accounts');
  assert.equal(accounts.core, false);
  assert.deepEqual(accounts.neededBy.sort(), ['hostel', 'store']);
  const hostel = served.body.items.find((m) => m.key === 'hostel');
  assert.deepEqual(hostel.needs, [
    { module: 'accounts', when: 'fees_collected_through_us', why: hostel.needs[0].why },
  ]);
  assert.equal((await get('platform/modules', token.greenwood)).status, 403);
  assert.equal((await get('platform/modules', null)).status, 401);
});

// ------------------------------------------------------------- the refusals

test('a school admin is refused at every product route; R reads and A writes', async () => {
  assert.equal((await get('platform/products', token.greenwood)).status, 403);
  assert.equal((await put('platform/products/lms/price', token.greenwood, { perStudentMonthPaise: 1 })).status, 403);
  // The operator gives Riverdale the LMS; the school and the reader may not.
  assert.equal((await change(id.riverdale, { productKey: 'lms', held: true })).status, 201);
  const asSchool = await post(`platform/tenants/${id.riverdale}/products`, token.greenwood, {
    productKey: 'transport',
    held: true,
    reason: 'I would like buses.',
  });
  assert.equal(asSchool.status, 403);
  assert.equal((await get('platform/products', token.reader)).status, 200);
  assert.equal((await put('platform/products/lms/price', token.reader, { perStudentMonthPaise: 1 })).status, 403);
  assert.equal((await get('platform/products', null)).status, 401);
});

// --------------------------------------------------------------- the prices

test('prices are data: set, edited, validated and audited', async () => {
  const unpriced = (await get('platform/products', token.operator)).body;
  assert.equal(unpriced.items.length, 5);
  assert.ok(unpriced.items.every((p) => p.perStudentMonthPaise === null));

  const set = await put('platform/products/transport/price', token.operator, { perStudentMonthPaise: 5_000 });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.perStudentMonthPaise, 5_000);
  assert.equal((await put('platform/products/transport/price', token.operator, { perStudentMonthPaise: 6_000 })).status, 200);
  assert.equal((await put('platform/products/school_erp/price', token.operator, { perStudentMonthPaise: 10_000 })).status, 200);

  assert.equal((await put('platform/products/teleport/price', token.operator, { perStudentMonthPaise: 1 })).status, 404);
  assert.equal((await put('platform/products/lms/price', token.operator, { perStudentMonthPaise: -1 })).status, 400);

  const { rows } = await owner.query(
    "SELECT before, after FROM audit_event WHERE tenant_id = $1 AND action = 'product.priced' ORDER BY occurred_at",
    [id.platform],
  );
  assert.equal(rows.length, 3);
  assert.equal(rows[1].before.perStudentMonthPaise, 5_000);
  assert.equal(rows[1].after.perStudentMonthPaise, 6_000);
});

// --------------------------------------------- no products: exactly as before

test('a school with no product rows behaves exactly as before', async () => {
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
  assert.ok((await modulesOf(token.greenwood)).includes('library'));
  const overview = (await get('platform/products', token.operator)).body;
  const greenwood = overview.schools.find((s) => s.schoolId === id.greenwood);
  assert.equal(greenwood.byProducts, false);
  assert.deepEqual(greenwood.held, []);
});

// -------------------------------------------------------------- the gate

test('a Transport-only school reaches transport and the roster, and nothing else', async () => {
  const done = await change(id.greenwood, { productKey: 'transport', held: true });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.ok(done.body.closedModules.includes('library'));
  assert.deepEqual(done.body.closedModulesWithData, []);

  // The union of what it holds, AND the role cells: library is in the role, not in a product.
  assert.deepEqual(await modulesOf(token.greenwood), ['roles_audit', 'student_records', 'transport']);
  const refused = await get('library/overview', token.greenwood);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, 'module_not_in_plan');
  assert.equal((await get('students', token.greenwood)).status, 200, 'the roster comes with any product');

  // Riverdale is gated by its own products (the LMS), not Greenwood's: its
  // role holds transport, and no product of its gives it.
  assert.deepEqual(await modulesOf(token.riverdale), ['roles_audit', 'student_records']);
  assert.equal((await get('students', token.riverdale)).status, 200);

  // The operator's overview agrees with the gate.
  const tenants = (await get('platform/tenants', token.operator)).body;
  const row = tenants.items.find((s) => s.id === id.greenwood);
  assert.ok(row.closedModules.includes('library'));
  assert.ok(row.modules.includes('transport') && row.modules.includes('student_records'));
});

test('a second product widens the union; MRR is students x prices and says so', async () => {
  const erp = await change(id.greenwood, { productKey: 'school_erp', held: true });
  assert.equal(erp.status, 201, JSON.stringify(erp.body));
  assert.ok(erp.body.openedModules.includes('library'));
  assert.equal((await get('library/overview', token.greenwood)).status, 200);

  const overview = (await get('platform/products', token.operator)).body;
  const greenwood = overview.schools.find((s) => s.schoolId === id.greenwood);
  assert.deepEqual(greenwood.held.map((h) => h.key).sort(), ['school_erp', 'transport']);
  assert.equal(greenwood.students, 2);
  assert.equal(greenwood.monthlyPaise, 2 * 6_000 + 2 * 10_000);
  const transport = overview.items.find((p) => p.key === 'transport');
  assert.equal(transport.schools, 1);
  assert.equal(transport.monthlyPaise, 12_000);
  // Riverdale holds the LMS, unpriced: counted at nothing, not guessed.
  assert.equal(overview.items.find((p) => p.key === 'lms').monthlyPaise, 0);
  assert.equal(overview.mrr.currentPaise, 32_000);
  assert.equal(overview.mrr.currentAnnualPaise, 384_000);
  assert.equal(overview.mrr.schoolsWithProducts, 2);
  assert.match(overview.mrr.basis, /not billing/);
});

test('a change that changes nothing loses; past and far-future dates are refused; a stranger is not a school', async () => {
  const again = await change(id.greenwood, { productKey: 'transport', held: true });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already holds/);
  assert.equal((await change(id.greenwood, { productKey: 'marketplace', held: false })).status, 409);

  const past = new Date(Date.now() - 86_400_000).toISOString();
  assert.equal((await change(id.greenwood, { productKey: 'lms', held: true, effectiveFrom: past })).status, 422);
  const far = new Date(Date.now() + 400 * 86_400_000).toISOString();
  assert.equal((await change(id.greenwood, { productKey: 'lms', held: true, effectiveFrom: far })).status, 422);
  assert.equal((await change(randomUUID(), { productKey: 'lms', held: true })).status, 404);
  assert.equal((await change(id.platform, { productKey: 'lms', held: true })).status, 404);
  assert.equal((await change(id.greenwood, { productKey: 'teleport', held: true })).status, 400);
  assert.equal((await change(id.greenwood, { productKey: 'lms', held: true, reason: '' })).status, 400);
});

test('a scheduled change waits for its moment, and a second at the same moment loses', async () => {
  const when = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const scheduled = await change(id.greenwood, { productKey: 'lms', held: true, effectiveFrom: when });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.body));
  assert.equal((await change(id.greenwood, { productKey: 'lms', held: true, effectiveFrom: when })).status, 409);

  const greenwood = (await get('platform/products', token.operator)).body.schools.find((s) => s.schoolId === id.greenwood);
  assert.deepEqual(greenwood.scheduled, [{ key: 'lms', held: true, effectiveFrom: when }]);
  assert.ok(!greenwood.held.some((h) => h.key === 'lms'), 'not held before its moment');
});

test('dropping every product strands the roster: refused until acknowledged, kept, and back with a product', async () => {
  assert.equal((await change(id.greenwood, { productKey: 'school_erp', held: false })).status, 201);
  const body = { productKey: 'transport', held: false, reason: 'Contract ended.' };
  const refused = await change(id.greenwood, body);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'closes_modules_with_data');
  assert.deepEqual(refused.body.modules, ['student_records']);
  assert.equal((await get('students', token.greenwood)).status, 200, 'nothing moved');

  const done = await change(id.greenwood, { ...body, acknowledgeClosedModules: ['student_records'] });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  // Held products, none: the plan is not asked again - everything is closed.
  assert.deepEqual(await modulesOf(token.greenwood), []);
  const gated = await get('students', token.greenwood);
  assert.equal(gated.status, 403);
  assert.equal(gated.body.code, 'module_not_in_plan');
  const kept = await owner.query('SELECT count(*)::int AS n FROM student WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(kept.rows[0].n, 2, 'nothing deleted');
  const ack = await owner.query(
    "SELECT acknowledged_modules FROM tenant_product_change WHERE school_id = $1 AND product_key = 'transport' AND NOT held",
    [id.greenwood],
  );
  assert.deepEqual(ack.rows[0].acknowledged_modules, ['student_records']);

  assert.equal((await change(id.greenwood, { productKey: 'transport', held: true, reason: 'Back.' })).status, 201);
  assert.equal((await get('students', token.greenwood)).status, 200);
});

// ------------------------------------------------- the trail and the tenancy

test('every product change is audited in the same transaction', async () => {
  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS n FROM audit_event
      WHERE tenant_id = $1 AND entity_type = 'tenant_product_change' GROUP BY action ORDER BY action`,
    [id.platform],
  );
  const changes = await owner.query('SELECT held, count(*)::int AS n FROM tenant_product_change GROUP BY held ORDER BY held');
  assert.deepEqual(
    rows.map((r) => [r.action, r.n]),
    changes.rows.map((r) => [r.held ? 'tenant.product_added' : 'tenant.product_removed', r.n]).sort(),
  );
});

test('a school reads zero rows of products and prices, and cannot write them', async () => {
  for (const school of [id.greenwood, id.riverdale]) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school]);
      for (const table of ['product_price', 'tenant_product_change']) {
        const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(rows[0].n, 0, `${table} from a school`);
      }
      // Its own gate is readable to it; another school's answers nothing.
      const other = school === id.greenwood ? id.riverdale : id.greenwood;
      const { rows } = await appDb.query('SELECT app_tenant_plan_modules($1) AS m', [other]);
      assert.equal(rows[0].m, null);
    } finally {
      await appDb.query('ROLLBACK');
    }
  }

  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    await assert.rejects(
      appDb.query(
        `INSERT INTO tenant_product_change (tenant_id, branch_id, school_id, product_key, held, effective_from,
                                            reason, assigned_by, assigned_by_label)
         VALUES ($1, $2, $1, 'lms', true, now(), 'mine', $1, 'me')`,
        [id.greenwood, id.greenwoodBranch],
      ),
      /platform/,
    );
  } finally {
    await appDb.query('ROLLBACK');
  }

  // Insert-only, even for the platform.
  for (const sql of ["UPDATE tenant_product_change SET reason = 'edited'", 'DELETE FROM tenant_product_change']) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
      await assert.rejects(appDb.query(sql), /permission denied/);
    } finally {
      await appDb.query('ROLLBACK');
    }
  }
});
