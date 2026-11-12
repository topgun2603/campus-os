import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Plans, putting a school on one, MRR, and the module gate (S4-API-07), with
 * a plan as a package of products (S4-API-61, ADR-0033).
 *
 * What must hold:
 *
 * - a school's people cannot reach the platform routes, and a platform person
 *   without the cell cannot either; R reads and A writes;
 * - a plan is products and included optional modules, checked; its module
 *   list is derived, and a client cannot send one;
 * - putting a school on a plan writes its products and switches from the same
 *   moment, each audited, all or nothing; the gate then opens exactly the
 *   package's modules;
 * - a module off for a school's package is refused with a reason, is absent
 *   from /me, and is refused whatever the school's own role cells say;
 * - the gate is an AND: a package that includes a module opens nothing a role
 *   cell did not already grant;
 * - a school with nothing on file is closed by nothing; one on a plan is
 *   counted once in the MRR, at the plan's price;
 * - a plan's package changes under the schools on it and applies to each
 *   (S4-API-62; plan-package-edit-api.test.mjs has the rest);
 * - opening a school needs a package;
 * - a downgrade that closes a module holding data is refused until it is
 *   acknowledged, and the data is kept and comes back on an upgrade;
 * - a change can be scheduled, and a double change loses;
 * - every change writes its audit row in the same transaction;
 * - a school reads zero rows of plans and assignments.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_plans_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const ALL_MODULES = JSON.parse(readFileSync(join(REPO, 'authz', 'default-matrix.json'), 'utf8')).modules;
// Less the add-ons, which a school buys beside its plan and no plan includes
// (S4-API-03: the gate opens claude_addon on the platform's switch alone).
const ADDONS = ['claude_addon'];
const SCHOOL_MODULES = Object.keys(ALL_MODULES).filter((m) => !m.startsWith('$') && !ADDONS.includes(m));

let owner;
let appDb;
let app;
let base;
const token = {};
const id = {};
const plan = {};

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

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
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
const patch = (p, b, payload) => call('PATCH', p, b, payload);

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind) => {
    const { rows } = await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [
      slug,
      name,
      kind,
    ]);
    return rows[0].id;
  };
  id.platform = await tenant('platform', 'Campus OS', 'platform');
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

  id.operator = await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [
    ['platform_tenants', 'A'],
  ]);
  await person(id.platform, 'Reena', 'reader@campusos.example', 'plan_reader', [['platform_tenants', 'R']]);
  await person(id.platform, 'Asha', 'sales@campusos.example', 'billing', []);

  // A school admin who even authors a platform cell for themselves.
  const heads = [
    ['greenwood', id.greenwood, 'head@greenwood.example'],
    ['riverdale', id.riverdale, 'head@riverdale.example'],
  ];
  for (const [, tenantId, email] of heads) {
    await person(tenantId, 'A Head', email, 'principal', [
      ['student_records', 'A'],
      ['library', 'A'],
      ['roles_audit', 'R'],
      ['platform_tenants', 'A'],
    ]);
  }

  // The data a downgrade would strand: pupils, which every package keeps open,
  // and a library title, which a package without Library closes.
  await owner.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled')",
    [id.greenwood, id.greenwoodBranch],
  );
  await owner.query(
    "INSERT INTO library_title (tenant_id, branch_id, title, created_by_label) VALUES ($1, $2, 'Malgudi Days', 'Seed')",
    [id.greenwood, id.greenwoodBranch],
  );
}

const ALL_PRODUCTS = ['school_erp', 'lms', 'transport', 'marketplace', 'careers'];
const OPTIONAL = ['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports'];
const { packageModules } = await import('../dist/platform/plan-package.js');

const planBody = (key, monthlyPaise, products, optionalModules) => ({
  key,
  name: key.toUpperCase(),
  monthlyPaise,
  products,
  ...(optionalModules ? { optionalModules } : {}),
});
const modulesOf = async (bearer) =>
  (await get('me/context', bearer)).body.modules.map((m) => m.key);
const rowsOf = async (table, school, extra = '') =>
  (await owner.query(`SELECT * FROM ${table} WHERE school_id = $1 ${extra} ORDER BY effective_from, created_at`, [school])).rows;
const auditCount = async (action) =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = $2', [id.platform, action]))
    .rows[0].n;

// ----------------------------------------------------------- the refusals

test('a school admin is refused at every platform plan route, even holding a cell of that name', async () => {
  assert.equal((await get('platform/tenants', token.greenwood)).status, 403);
  assert.equal((await get('platform/plans', token.greenwood)).status, 403);
  assert.equal((await post('platform/plans', token.greenwood, planBody('mine', 1, ['school_erp']))).status, 403);
  assert.equal(
    (await post(`platform/tenants/${id.riverdale}/plan`, token.greenwood, {
      planId: randomUUID(),
      reason: 'I would like a better plan.',
    })).status,
    403,
  );
  assert.equal((await get('platform/tenants', null)).status, 401);
});

test('being on the platform is not enough: R reads, A writes, no cell reads nothing', async () => {
  assert.equal((await get('platform/tenants', token.sales)).status, 403);
  assert.equal((await get('platform/plans', token.sales)).status, 403);
  assert.equal((await get('platform/plans', token.reader)).status, 200);
  assert.equal((await get('platform/tenants', token.reader)).status, 200);
  assert.equal((await post('platform/plans', token.reader, planBody('nope', 1, ['school_erp']))).status, 403);
});

// --------------------------------------------------------------- the plans

test('a plan is a package: products and optional modules in, the module list derived, validated and audited', async () => {
  const full = await post('platform/plans', token.operator, {
    key: 'full',
    name: 'Full',
    monthlyPaise: 1_500_000,
    studentCap: 2000,
    products: ALL_PRODUCTS,
    optionalModules: OPTIONAL,
  });
  assert.equal(full.status, 201, JSON.stringify(full.body));
  plan.full = full.body;
  assert.deepEqual(plan.full.products, ALL_PRODUCTS);
  assert.deepEqual(plan.full.optionalModules, OPTIONAL);
  assert.equal(plan.full.modules.length, SCHOOL_MODULES.length, 'every product, every module: every school module');

  // Transport alone: its own modules and the three every product brings.
  const core = await post('platform/plans', token.operator, planBody('core', 500_000, ['transport']));
  assert.equal(core.status, 201, JSON.stringify(core.body));
  plan.core = core.body;
  assert.deepEqual([...plan.core.modules].sort(), ['roles_audit', 'student_records', 'support', 'transport', 'transport_requests']);
  assert.deepEqual(plan.core.optionalModules, []);

  // The ERP without its optional modules: academics yes, library and exams no.
  const lite = await post('platform/plans', token.operator, planBody('lite', 200_000, ['school_erp']));
  plan.lite = lite.body;
  assert.deepEqual(plan.lite.modules, packageModules({ products: ['school_erp'], optionalModules: [] }));
  assert.ok(plan.lite.modules.includes('attendance'));
  assert.ok(!plan.lite.modules.includes('library') && !plan.lite.modules.includes('exams_grading'));
  const spare = await post('platform/plans', token.operator, planBody('spare', 100_000, ['careers']));
  plan.spare = spare.body;

  // Failure paths: a product nobody sells, none at all, a module outside the
  // products, a core module listed, an unknown module, a hand-picked module
  // list, a duplicate key, a price below nothing, a bad key.
  const refused = async (status, body) => {
    const r = await post('platform/plans', token.operator, body);
    assert.equal(r.status, status, JSON.stringify(r.body));
    return r.body;
  };
  assert.match((await refused(422, planBody('odd', 1, ['teleportation']))).message, /Not a product/);
  await refused(400, planBody('none', 1, []));
  assert.match((await refused(422, planBody('bus', 1, ['transport'], ['library']))).message, /does not hold/);
  assert.match((await refused(422, planBody('core2', 1, ['school_erp'], ['academics']))).message, /core/);
  await refused(422, planBody('warp', 1, ['school_erp'], ['warp_drive']));
  await refused(400, { ...planBody('raw', 1, ['school_erp']), modules: ['library'] });
  await refused(409, planBody('full', 1, ['school_erp']));
  await refused(400, planBody('neg', -5, ['school_erp']));
  await refused(400, planBody('Bad Key', 5, ['school_erp']));
  const { rows: plans } = await owner.query('SELECT count(*)::int AS n FROM plan');
  assert.equal(plans[0].n, 4, 'nothing refused was written');

  const edited = await patch(`platform/plans/${plan.spare.id}`, token.operator, { name: 'Spare plan', monthlyPaise: 150_000 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.monthlyPaise, 150_000);
  assert.equal((await patch(`platform/plans/${randomUUID()}`, token.operator, { name: 'x' })).status, 404);

  const { rows } = await owner.query(
    "SELECT action, after FROM audit_event WHERE tenant_id = $1 AND action IN ('plan.created','plan.updated')",
    [id.platform],
  );
  assert.equal(rows.length, 5, 'four creates and one edit, each in the platform trail');
  assert.deepEqual(rows.find((r) => r.after.key === 'core').after.products, ['transport']);
});

// ------------------------------------------------- no plan: nothing is closed

test('a school with nothing on file is closed by nothing, and counted at nothing', async () => {
  assert.equal((await get('students', token.greenwood)).status, 200);
  assert.ok((await modulesOf(token.greenwood)).includes('library'));
  const overview = (await get('platform/tenants', token.operator)).body;
  assert.equal(overview.items.length, 2, 'the platform itself is not a school');
  assert.ok(overview.items.every((s) => s.plan === null && s.closedModules.length === 0));
  assert.equal(overview.mrr.currentPaise, 0);
  assert.equal(overview.mrr.schoolsWithoutPlan, 2);
});

// ---------------------------------------------------- assigning and the MRR

test('putting a school on a plan gives it the package’s products, audited; the MRR counts it once, at the plan', async () => {
  // A list price on the School ERP: were the products counted too, the MRR would carry it.
  await owner.query(
    "INSERT INTO product_price (tenant_id, branch_id, product_key, per_student_month_paise) VALUES ($1, $2, 'school_erp', 10000)",
    [id.platform, id.platformBranch],
  );
  const done = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    planId: plan.full.id,
    reason: 'Signed the annual agreement.',
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(done.body.closedModules, []);
  assert.deepEqual(done.body.products, ALL_PRODUCTS);
  assert.deepEqual(done.body.switchedOffModules, []);

  const held = await rowsOf('tenant_product_change', id.greenwood);
  assert.deepEqual(held.map((r) => r.product_key).sort(), [...ALL_PRODUCTS].sort());
  assert.ok(held.every((r) => r.held && r.reason === 'Signed the annual agreement.'));
  assert.ok(held.every((r) => r.effective_from.getTime() === new Date(done.body.effectiveFrom).getTime()), 'the same moment');
  assert.deepEqual(await rowsOf('tenant_module_switch', id.greenwood), [], 'every optional module included: none switched');
  assert.equal(await auditCount('tenant.product_added'), 5, 'one audit event per product');

  assert.equal((await get('students', token.greenwood)).status, 200);
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
  assert.deepEqual((await modulesOf(token.greenwood)).sort(), ['library', 'roles_audit', 'student_records']);

  const overview = (await get('platform/tenants', token.operator)).body;
  const row = overview.items.find((s) => s.id === id.greenwood);
  assert.equal(row.plan.key, 'full');
  assert.equal(row.modules.length, SCHOOL_MODULES.length);
  assert.deepEqual(row.products, ALL_PRODUCTS);
  assert.equal(row.byProducts, true);
  assert.equal(row.annualPaise, 18_000_000, 'the plan, not the plan and the products');
  assert.equal(overview.mrr.currentPaise, 1_500_000);
  // A year exactly: a per-school-month price x 12 (owner, 2026-11-01: ARR, not MRR).
  assert.equal(overview.mrr.currentAnnualPaise, 18_000_000);
  assert.equal(overview.mrr.schoolsOnPlan, 1);
  assert.equal(overview.mrr.schoolsOnProducts, 0, 'a school on a plan is not also counted on products');
  assert.equal(overview.mrr.schoolsWithoutPlan, 1);
  assert.equal(overview.mrr.byProduct.reduce((sum, p) => sum + p.paise, 0), 0);
  assert.match(overview.mrr.basis, /not billing/);
});

// ---------------------------------------------------------- the module gate

test('a downgrade that strands data is refused until acknowledged, then the package’s products and switches close it', async () => {
  const body = { planId: plan.lite.id, reason: 'Moving to the lite tier.' };
  const refused = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, body);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'closes_modules_with_data');
  assert.deepEqual(refused.body.modules, ['library'], 'the pupils stay open: every product brings the roster');
  // Nothing moved.
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
  assert.equal((await rowsOf('tenant_product_change', id.greenwood)).length, 5);

  const wrongAck = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    ...body,
    acknowledgeClosedModules: ['student_records'],
  });
  assert.equal(wrongAck.status, 409, 'acknowledging a different module is not acknowledging this one');

  const done = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    ...body,
    acknowledgeClosedModules: ['library'],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(done.body.closedModulesWithData, ['library']);
  for (const m of ['library', 'exams_grading', 'transport', 'smart_lms', 'careers']) assert.ok(done.body.closedModules.includes(m), m);
  assert.deepEqual(done.body.products, ['school_erp']);
  assert.deepEqual(done.body.switchedOffModules, OPTIONAL);

  // The products it does not hold end, and the optional modules it leaves out switch off, from that moment.
  const ended = await rowsOf('tenant_product_change', id.greenwood, 'AND NOT held');
  assert.deepEqual(ended.map((r) => r.product_key).sort(), ['careers', 'lms', 'marketplace', 'transport']);
  const off = await rowsOf('tenant_module_switch', id.greenwood);
  assert.deepEqual(off.map((r) => [r.module_key, r.enabled]).sort(), OPTIONAL.map((k) => [k, false]).sort());
  assert.ok(off.every((r) => r.effective_from.getTime() === new Date(done.body.effectiveFrom).getTime()));
  assert.equal(await auditCount('tenant.product_removed'), 4);
  assert.equal(await auditCount('tenant.module_switched_off'), 7);

  // Refused by the API with a reason, even though the principal's own role holds A.
  const gated = await get('library/overview', token.greenwood);
  assert.equal(gated.status, 403);
  assert.equal(gated.body.code, 'module_not_in_plan');
  assert.equal(gated.body.module, 'library');
  assert.equal((await get('students', token.greenwood)).status, 200);
  // Hidden in the school's console: absent from /me. What the package opens stays.
  assert.deepEqual((await modulesOf(token.greenwood)).sort(), ['roles_audit', 'student_records']);

  // The other school is untouched.
  assert.equal((await get('library/overview', token.riverdale)).status, 200);

  // The data is kept, not deleted.
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM library_title WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(rows[0].n, 1);
});

test('the gate opens exactly the package’s modules, module by module', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    const { rows } = await appDb.query(
      'SELECT k AS module, app_tenant_has_module(app_current_tenant_id(), k) AS open FROM unnest($1::text[]) k',
      [SCHOOL_MODULES],
    );
    for (const r of rows) assert.equal(r.open, plan.lite.modules.includes(r.module), r.module);
  } finally {
    await appDb.query('ROLLBACK');
  }
});

test('the gate is an AND on role_grant: a package that includes a module opens nothing the role did not grant', async () => {
  // Greenwood is on lite: roles_audit is in the package, and the principal holds R there.
  assert.equal((await get('roles', token.greenwood)).status, 200);
  const { rows } = await owner.query(
    `SELECT p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND r.key = 'principal' AND p.module = 'roles_audit'`,
    [id.greenwood],
  );
  assert.equal(rows[0].level, 'R');
  // And a module in the package that no role cell grants is plain "not permitted", not a plan reason.
  await owner.query("DELETE FROM role_permission WHERE tenant_id = $1 AND module = 'roles_audit'", [id.greenwood]);
  const refused = await get('roles', token.greenwood);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, undefined);
  assert.equal(refused.body.message, 'Not permitted.');
});

test('moving back to a package with the module switches it on and brings the data back', async () => {
  const up = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    planId: plan.full.id,
    reason: 'Upgraded again.',
  });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
  assert.equal((await rowsOf('tenant_module_switch', id.greenwood, 'AND enabled')).length, 7);
});

// ------------------------------------------------------------ double changes

test('a double plan change loses: the same plan again, the same moment, or two at once', async () => {
  const again = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    planId: plan.full.id,
    reason: 'Pressed the button twice.',
  });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already on/);

  const when = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const first = await post(`platform/tenants/${id.riverdale}/plan`, token.operator, {
    planId: plan.core.id,
    effectiveFrom: when,
    reason: 'Scheduled for the new term.',
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const scheduled = await rowsOf('tenant_product_change', id.riverdale);
  assert.deepEqual(scheduled.map((r) => [r.product_key, r.held, r.effective_from.toISOString()]), [['transport', true, when]]);
  const sameMoment = await post(`platform/tenants/${id.riverdale}/plan`, token.operator, {
    planId: plan.spare.id,
    effectiveFrom: when,
    reason: 'A colleague scheduled it too.',
  });
  assert.equal(sameMoment.status, 409);

  // Two operators, one click each, at the same instant.
  const race = await Promise.all(
    [plan.core.id, plan.core.id].map((planId) =>
      post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
        planId,
        reason: 'Raced.',
        acknowledgeClosedModules: SCHOOL_MODULES,
      }),
    ),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM tenant_plan_change WHERE school_id = $1 AND plan_id = $2',
    [id.greenwood, plan.core.id],
  );
  assert.equal(rows[0].n, 1);
});

test('a plan change refuses a past date, a retired plan, a plan of nothing, a stranger, and the platform itself', async () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const refuse = (status, payload, school = id.riverdale) =>
    post(`platform/tenants/${school}/plan`, token.operator, { reason: 'A reason.', ...payload }).then((r) =>
      assert.equal(r.status, status, JSON.stringify(r.body)),
    );
  await refuse(422, { planId: plan.lite.id, effectiveFrom: past });
  await refuse(422, { planId: plan.lite.id, effectiveFrom: new Date(Date.now() + 800 * 86_400_000).toISOString() });
  await refuse(404, { planId: randomUUID() });
  await refuse(404, { planId: plan.lite.id }, randomUUID());
  await refuse(404, { planId: plan.lite.id }, id.platform);
  await refuse(400, { planId: 'not-a-uuid' });
  await refuse(400, { planId: plan.lite.id, reason: '' });

  // A plan 0276 converted from no module at all holds no product.
  const { rows } = await owner.query(
    "INSERT INTO plan (tenant_id, branch_id, key, name, monthly_paise) VALUES ($1, $2, 'hollow', 'Hollow', 1) RETURNING id",
    [id.platform, id.platformBranch],
  );
  plan.hollow = { id: rows[0].id };
  await refuse(422, { planId: plan.hollow.id });

  assert.equal((await patch(`platform/plans/${plan.spare.id}`, token.operator, { state: 'retired' })).status, 200);
  await refuse(422, { planId: plan.spare.id });
});

// --------------------------------------------------------------- scheduling

test('a scheduled change is shown, counted ahead, and applies when its moment arrives', async () => {
  // Riverdale: nothing in force; core is scheduled two days out.
  assert.equal((await get('students', token.riverdale)).status, 200);
  assert.equal((await get('library/overview', token.riverdale)).status, 200);
  const overview = (await get('platform/tenants', token.operator)).body;
  const row = overview.items.find((s) => s.id === id.riverdale);
  assert.equal(row.plan, null);
  assert.equal(row.scheduled.plan.key, 'core');
  assert.equal(overview.mrr.afterScheduledPaise, 500_000 + 500_000, 'greenwood on core, riverdale on core');

  // The moment arrives (the owner moves the rows; the app role cannot rewrite one).
  for (const table of ['tenant_plan_change', 'tenant_product_change', 'tenant_module_switch']) {
    await owner.query(`UPDATE ${table} SET effective_from = now() - interval '1 second' WHERE school_id = $1`, [id.riverdale]);
  }
  const closed = await get('library/overview', token.riverdale);
  assert.equal(closed.status, 403);
  assert.equal(closed.body.code, 'module_not_in_plan');
  assert.equal((await get('students', token.riverdale)).status, 200, 'every product brings the roster');
  assert.equal(
    (await get('platform/tenants', token.operator)).body.items.find((s) => s.id === id.riverdale).plan.key,
    'core',
  );
});

test('the app role cannot rewrite or delete a plan change', async () => {
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  await assert.rejects(appDb.query("UPDATE tenant_plan_change SET reason = 'edited'"), /permission denied/);
  await appDb.query('ROLLBACK');
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  await assert.rejects(appDb.query('DELETE FROM plan'), /permission denied/);
  await appDb.query('ROLLBACK');
});

// ---------------------------------------------------------------- plan edits

test('a plan’s package changes under the schools on it and applies to each (S4-API-62); its price changes too', async () => {
  // Both schools are on core. Widening it gives both of them the product, from now.
  const wider = await patch(`platform/plans/${plan.core.id}`, token.operator, { products: ['transport', 'lms'] });
  assert.equal(wider.status, 200, JSON.stringify(wider.body));
  assert.equal(wider.body.applied.schools, 2);
  assert.deepEqual(wider.body.products, ['lms', 'transport'], 'catalogue order');
  for (const school of [id.greenwood, id.riverdale]) {
    const row = (await get('platform/tenants', token.operator)).body.items.find((s) => s.id === school);
    assert.deepEqual(row.products, ['lms', 'transport']);
  }
  // And narrowing it back takes it away again: nothing behind LMS, so nothing to acknowledge.
  const narrowed = await patch(`platform/plans/${plan.core.id}`, token.operator, { products: ['transport'] });
  assert.equal(narrowed.status, 200, JSON.stringify(narrowed.body));
  assert.deepEqual(narrowed.body.applied.items.map((i) => i.productsRemoved), [['lms'], ['lms']]);
  assert.deepEqual((await get('platform/plans', token.operator)).body.items.find((p) => p.id === plan.core.id).products, ['transport']);

  // The same package again is not a change.
  const same = await patch(`platform/plans/${plan.core.id}`, token.operator, { products: ['transport'] });
  assert.equal(same.status, 200);
  assert.equal(same.body.applied, null);
  const priced = await patch(`platform/plans/${plan.core.id}`, token.operator, { monthlyPaise: 400_000 });
  assert.equal(priced.status, 200);
  // Both schools are on core at 4,000 rupees now.
  assert.equal((await get('platform/tenants', token.operator)).body.mrr.currentPaise, 800_000);

  // Lite has nobody on it now: its package may change, and its modules follow.
  const widened = await patch(`platform/plans/${plan.lite.id}`, token.operator, { optionalModules: ['library'] });
  assert.equal(widened.status, 200, JSON.stringify(widened.body));
  assert.deepEqual(widened.body.optionalModules, ['library']);
  assert.ok(widened.body.modules.includes('library'));
  assert.equal((await patch(`platform/plans/${plan.lite.id}`, token.operator, { optionalModules: ['careers'] })).status, 422);
  assert.equal((await patch(`platform/plans/${plan.lite.id}`, token.operator, { modules: ['library'] })).status, 400);
});

// ------------------------------------------------------------------- audit

test('every change is audited in the platform trail, and a failed audit write rolls the whole change back', async () => {
  const { rows } = await owner.query(
    "SELECT reason, actor_label FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.plan_changed'",
    [id.platform],
  );
  const count = async (table) => (await owner.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
  assert.equal(rows.length, await count('tenant_plan_change'), 'one audit row per change');
  assert.ok(rows.every((r) => r.reason && r.reason.length > 2));
  assert.equal(
    await auditCount('tenant.product_added') + (await auditCount('tenant.product_removed')),
    await count('tenant_product_change'),
    'one audit row per product change',
  );

  // The plan change's own audit, and a product's, written after the plan change.
  for (const action of ['tenant.plan_changed', 'tenant.product_added']) {
    const before = { plans: await count('tenant_plan_change'), products: await count('tenant_product_change') };
    await owner.query(`
      CREATE FUNCTION refuse_plan_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query(
      'CREATE TRIGGER refuse_plan_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_plan_audit()',
    );
    try {
      const attempt = await post(`platform/tenants/${id.riverdale}/plan`, token.operator, {
        planId: plan.full.id,
        reason: 'This must not stick.',
      });
      assert.equal(attempt.status, 500, action);
    } finally {
      await owner.query('DROP TRIGGER refuse_plan_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_plan_audit()');
    }
    assert.equal(await count('tenant_plan_change'), before.plans, `${action}: no plan change survived`);
    assert.equal(await count('tenant_product_change'), before.products, `${action}: no product change survived`);
  }
});

// ------------------------------------------------------------ cross-tenant

test('a school reads zero plans, plan changes, product changes or switches; the platform reads them', async () => {
  for (const tenantId of [id.greenwood, id.riverdale]) {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    for (const table of ['plan', 'tenant_plan_change', 'tenant_product_change', 'tenant_module_switch']) {
      const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, `${table} is invisible to a school`);
    }
    // And the gate answers nothing about the other school.
    const other = tenantId === id.greenwood ? id.riverdale : id.greenwood;
    const { rows } = await appDb.query('SELECT app_tenant_plan_modules($1) AS modules', [other]);
    assert.equal(rows[0].modules, null);
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  const { rows } = await appDb.query('SELECT count(*)::int AS n FROM tenant_product_change');
  assert.ok(rows[0].n > 0);
  await appDb.query('ROLLBACK');
});

/** The probe as the console asks it: campus_os_app, in the tenant `as` (0139 refuses any but the platform). */
async function probe(as, school, module) {
  await appDb.query('BEGIN');
  try {
    if (as) await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [as]);
    const { rows } = await appDb.query('SELECT app_school_holds_data($1, $2) AS held', [school, module]);
    return rows[0].held;
  } finally {
    await appDb.query('ROLLBACK');
  }
}

test('the data probe answers for every school module without error, and only true where rows exist', async () => {
  for (const module of SCHOOL_MODULES) {
    assert.equal(typeof (await probe(id.platform, id.riverdale, module)), 'boolean', module);
  }
  assert.equal(await probe(id.platform, id.greenwood, 'student_records'), true);
  assert.equal(await probe(id.platform, id.greenwood, 'library'), true);
  assert.equal(await probe(id.platform, id.riverdale, 'library'), false);
});

test('a school cannot ask the data probe about another school', async () => {
  await assert.rejects(probe(id.riverdale, id.greenwood, 'student_records'), /Only the platform asks/);
  await assert.rejects(probe(null, id.greenwood, 'student_records'), /Only the platform asks/);
});

test('the plan list carries what a package is made of: the products, their optional modules, the shared ones', async () => {
  const list = (await get('platform/plans', token.operator)).body;
  assert.deepEqual([...list.modules].sort(), [...SCHOOL_MODULES].sort());
  assert.deepEqual(list.products.map((p) => p.key), ALL_PRODUCTS);
  assert.deepEqual(list.products.find((p) => p.key === 'school_erp').optionalModules.map((m) => m.key), OPTIONAL);
  assert.deepEqual(list.products.find((p) => p.key === 'transport').optionalModules, []);
  assert.deepEqual(list.sharedModules, ['student_records', 'roles_audit', 'support']);
});

// ------------------------------------------------------- opening a school

test('opening a school needs a package, refuses one that cannot take it before opening anything, and applies it', async () => {
  const body = { name: 'New Town School', slug: 'new-town', adminName: 'A Principal', adminPhone: '+919800000009', trialDays: 0 };
  const roster = async () => (await owner.query("SELECT count(*)::int AS n FROM tenant WHERE slug = 'new-town'")).rows[0].n;
  assert.equal((await post('platform/schools', token.operator, body)).status, 400, 'no planId');
  assert.equal((await post('platform/schools', token.operator, { ...body, planId: randomUUID() })).status, 404);
  assert.equal((await post('platform/schools', token.operator, { ...body, planId: plan.spare.id })).status, 422, 'retired');
  assert.equal((await post('platform/schools', token.operator, { ...body, planId: plan.hollow.id })).status, 422, 'no product');
  assert.equal(await roster(), 0, 'nothing was opened');

  const opened = await post('platform/schools', token.operator, { ...body, planId: plan.core.id });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const held = await rowsOf('tenant_product_change', opened.body.id);
  assert.deepEqual(held.map((r) => [r.product_key, r.held]), [['transport', true]]);
  const row = (await get('platform/tenants', token.operator)).body.items.find((s) => s.id === opened.body.id);
  assert.equal(row.plan.key, 'core');
  assert.deepEqual(row.products, ['transport']);
  assert.ok(!row.modules.includes('library'));
});
