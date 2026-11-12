import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Migration 0276 converts plans to packages and gives schools on them their
 * products (S4-API-61, ADR-0033).
 *
 * The database is migrated to 0275, given plans and schools the way the old
 * release left them, and then migrated on. What must hold:
 *
 * - each plan becomes the products its modules belong to, the three shared
 *   modules alone naming no product but the School ERP, and the optional
 *   modules any of whose keys it listed - the same rule as packageOfModules;
 * - its module list becomes the derived one;
 * - a school on a plan with no product in force gets the products from now and
 *   the left-out optional modules switched off, audited; a scheduled change
 *   gets the matching rows at its own moment;
 * - a school already on products is left alone, and one with nothing on file
 *   is still closed by nothing;
 * - the gate then opens, for each school, exactly what its package opens.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pkg_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const { packageModules, packageOfModules } = await import('../dist/platform/plan-package.js');
const { SCHOOL_MODULES } = await import('../dist/platform/school-modules.js');

let owner;
let appDb;
let before;
const id = {};
const OPTIONAL = ['examinations', 'accounts', 'library', 'inventory', 'hostel', 'events', 'sports'];
const PLAN_MODULES = {
  standard: ['student_records', 'attendance', 'library', 'roles_audit'],
  transit: ['transport', 'student_records'],
  rosterOnly: ['student_records', 'roles_audit'],
  empty: [],
};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  // Everything before 0276: the database the old release ran on.
  before = await mkdtemp(join(tmpdir(), 'campus-os-0275-'));
  for (const f of await readdir(MIGRATIONS)) {
    if (f.endsWith('.sql') && f < '0276') await cp(join(MIGRATIONS, f), join(before, f));
  }
  await migrate({ databaseUrl: ownerUrl.toString(), dir: before });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  const tenant = async (slug, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $1, $2) RETURNING id', [slug, kind])).rows[0].id;
  id.platform = await tenant('platform', 'platform');
  id.branch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'HQ') RETURNING id", [id.platform])
  ).rows[0].id;
  for (const slug of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf']) id[slug] = await tenant(slug, 'school');

  const plan = async (key, modules) =>
    (
      await owner.query(
        'INSERT INTO plan (tenant_id, branch_id, key, name, monthly_paise, modules) VALUES ($1, $2, $3, $3, 100000, $4) RETURNING id',
        [id.platform, id.branch, key.toLowerCase(), JSON.stringify(modules)],
      )
    ).rows[0].id;
  for (const [key, modules] of Object.entries(PLAN_MODULES)) id[key] = await plan(key, modules);

  const onPlan = (school, planId, at = "now() - interval '1 day'") =>
    owner.query(
      `INSERT INTO tenant_plan_change (tenant_id, branch_id, school_id, plan_id, effective_from, reason, assigned_by, assigned_by_label)
       VALUES ($1, $2, $3, $4, ${at}, 'Signed', $5, 'Ops')`,
      [id.platform, id.branch, school, planId, randomUUID()],
    );
  await onPlan(id.alpha, id.standard); // plan only
  await onPlan(id.bravo, id.transit); // plan only
  // charlie: nothing on file
  await onPlan(id.delta, id.standard); // plan, and already on products
  await owner.query(
    `INSERT INTO tenant_product_change (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'lms', true, now() - interval '1 hour', 'Loose', $4, 'Ops')`,
    [id.platform, id.branch, id.delta, randomUUID()],
  );
  await onPlan(id.echo, id.empty); // a plan of nothing
  await onPlan(id.foxtrot, id.transit); // transit now, standard scheduled
  await onPlan(id.foxtrot, id.standard, "now() + interval '3 days'");
  await onPlan(id.golf, id.rosterOnly);

  // The old release's gate: alpha opened by its plan's list.
  assert.deepEqual((await gate(id.alpha)).sort(), [...PLAN_MODULES.standard].sort());

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
});

test.after(async () => {
  await owner?.end();
  await appDb?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** What the gate opens for a school, asked as the school asks it: campus_os_app, in its own tenant. */
async function gate(school) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school]);
    const { rows } = await appDb.query('SELECT app_tenant_plan_modules($1) AS modules', [school]);
    return rows[0].modules;
  } finally {
    await appDb.query('ROLLBACK');
  }
}

async function reaches(school, module) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school]);
    const { rows } = await appDb.query('SELECT app_tenant_has_module($1, $2) AS yes', [school, module]);
    return rows[0].yes;
  } finally {
    await appDb.query('ROLLBACK');
  }
}

const planRow = async (planId) =>
  (await owner.query('SELECT products, optional_modules, modules FROM plan WHERE id = $1', [planId])).rows[0];

test('each plan becomes the package its modules belong to, by the same rule the API uses', async () => {
  const expected = {
    standard: { products: ['school_erp'], optionalModules: ['library'] },
    transit: { products: ['transport'], optionalModules: [] },
    rosterOnly: { products: ['school_erp'], optionalModules: [] },
    empty: { products: [], optionalModules: [] },
  };
  for (const [key, pkg] of Object.entries(expected)) {
    const row = await planRow(id[key]);
    assert.deepEqual({ products: row.products, optionalModules: row.optional_modules }, pkg, key);
    assert.deepEqual(packageOfModules(PLAN_MODULES[key]), pkg, `${key}: the TypeScript rule agrees`);
    const derived = pkg.products.length ? packageModules(pkg) : [];
    assert.deepEqual([...row.modules].sort(), [...derived].sort(), `${key}: the derived module list`);
  }
  // A Transport plan is not made a School ERP plan by the roster every product brings.
  assert.deepEqual((await planRow(id.transit)).modules.sort(), [
    'roles_audit',
    'student_records',
    'support',
    'transport',
    'transport_requests',
  ]);
  const { rows } = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'plan.converted'");
  assert.equal(rows[0].n, 4, 'one audit event per plan, in the platform trail');
});

test('a school on a plan alone is given its products and switches from now, audited', async () => {
  const products = async (school) =>
    (
      await owner.query(
        'SELECT product_key, held, effective_from <= now() AS now, reason FROM tenant_product_change WHERE school_id = $1 ORDER BY effective_from, product_key',
        [school],
      )
    ).rows;
  const switches = async (school) =>
    (
      await owner.query(
        'SELECT module_key, enabled, effective_from <= now() AS now FROM tenant_module_switch WHERE school_id = $1 ORDER BY effective_from, module_key',
        [school],
      )
    ).rows;

  assert.deepEqual(await products(id.alpha), [{ product_key: 'school_erp', held: true, now: true, reason: 'ADR-0033 conversion' }]);
  assert.deepEqual(
    (await switches(id.alpha)).map((s) => [s.module_key, s.enabled]).sort(),
    OPTIONAL.filter((k) => k !== 'library').map((k) => [k, false]).sort(),
    'every optional module the plan did not list, off',
  );
  assert.deepEqual(await products(id.bravo), [{ product_key: 'transport', held: true, now: true, reason: 'ADR-0033 conversion' }]);
  assert.deepEqual(await switches(id.bravo), [], 'Transport has no optional module');

  // Nothing on file, and already on products: left alone.
  assert.deepEqual(await products(id.charlie), []);
  assert.deepEqual((await products(id.delta)).map((p) => p.product_key), ['lms']);
  assert.deepEqual(await switches(id.delta), []);
  // A plan of nothing gives nothing.
  assert.deepEqual(await products(id.echo), []);

  // A scheduled change brings its package at its own moment.
  const fox = await products(id.foxtrot);
  assert.deepEqual(fox.filter((p) => p.now).map((p) => [p.product_key, p.held]), [['transport', true]]);
  assert.deepEqual(
    fox.filter((p) => !p.now).map((p) => [p.product_key, p.held]).sort(),
    [['careers', false], ['lms', false], ['marketplace', false], ['school_erp', true], ['transport', false]],
  );
  assert.deepEqual(
    (await switches(id.foxtrot)).filter((s) => !s.now).map((s) => [s.module_key, s.enabled]).sort(),
    OPTIONAL.map((k) => [k, k === 'library']).sort(),
  );

  const { rows } = await owner.query(
    "SELECT entity_id, tenant_id, actor_kind FROM audit_event WHERE action = 'tenant.package_converted' ORDER BY entity_id",
  );
  assert.deepEqual(rows.map((r) => r.entity_id).sort(), [id.alpha, id.bravo, id.echo, id.foxtrot, id.golf].sort());
  assert.ok(rows.every((r) => r.tenant_id === id.platform && r.actor_kind === 'system'));
});

test('then the gate opens exactly what each package opens: products, not the plan’s list', async () => {
  const standard = packageModules({ products: ['school_erp'], optionalModules: ['library'] });
  assert.deepEqual(await gate(id.alpha), [...standard].sort());
  for (const m of SCHOOL_MODULES) {
    assert.equal(await reaches(id.alpha, m), standard.includes(m), `alpha ${m}`);
  }
  assert.ok(!(await gate(id.alpha)).includes('exams_grading'), 'an optional module the plan did not list stays shut');
  assert.deepEqual(await gate(id.bravo), ['roles_audit', 'student_records', 'support', 'transport', 'transport_requests']);
  // Delta keeps the products it held: lms and the shared roster.
  assert.deepEqual(await gate(id.delta), ['course_purchases', 'learning_progress', 'roles_audit', 'smart_lms', 'student_records', 'support']);
  // Nothing on file closes nothing; a plan of nothing, and no product, opens nothing.
  assert.equal(await gate(id.charlie), null);
  assert.equal(await reaches(id.charlie, 'library'), true);
  assert.deepEqual(await gate(id.echo), []);
  assert.equal(await reaches(id.echo, 'student_records'), false);
});

test('a school reads none of what the conversion wrote, and none of another school’s gate', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.alpha]);
    for (const table of ['plan', 'tenant_plan_change', 'tenant_product_change', 'tenant_module_switch']) {
      const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
    const { rows } = await appDb.query("SELECT count(*)::int AS n FROM audit_event WHERE action IN ('plan.converted', 'tenant.package_converted')");
    assert.equal(rows[0].n, 0, 'the conversion is in the platform trail, not the school’s');
    const other = await appDb.query('SELECT app_tenant_plan_modules($1) AS modules', [id.bravo]);
    assert.equal(other.rows[0].modules, null, 'another school’s gate reads as nothing on file');
  } finally {
    await appDb.query('ROLLBACK');
  }
});
