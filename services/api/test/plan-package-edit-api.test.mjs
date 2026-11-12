import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Editing a package that schools are on (S4-API-62, ADR-0033 amended
 * 2026-11-12). The owner: "If I want to include a feature for starter plan
 * now its not allowing".
 *
 * What must hold:
 *
 * - adding a module to a plan opens it for every school on the plan, from
 *   now, with product changes / switches and audit rows in one transaction;
 * - a school scheduled onto the plan gets the edited package at its moment;
 *   a school on the plan now with a move to another plan scheduled keeps
 *   what that other plan gives it from the moment of the move;
 * - removing a module a school holds data in is refused (409,
 *   package_closes_modules) with the school and module, nothing changes, and
 *   it goes ahead once acknowledged for that school; a module holding no data
 *   closes with no acknowledgement and is reported;
 * - a school on another plan is untouched;
 * - a failed audit write rolls the whole edit back;
 * - two edits, or an edit and an assignment, at once leave every school
 *   holding the plan's final package;
 * - a school cannot edit a plan, and reads zero rows of any of it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pkgedit_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const DAY = 86_400_000;

let owner;
let appDb;
let app;
let base;
const token = {};
const id = {};
const plan = {};
const at = {};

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
  token.greenwood = await signIn('greenwood', 'head@greenwood.example');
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

  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');
  id.sairam = await tenant('sairam', 'Sairam School', 'school');
  id.delhi = await tenant('delhi', 'Delhi Model School', 'school');

  const branch = async (tenantId) =>
    (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])).rows[0].id;
  id.platformBranch = await branch(id.platform);
  id.greenwoodBranch = await branch(id.greenwood);
  for (const s of ['riverdale', 'sairam', 'delhi']) await branch(id[s]);

  const person = async (tenantId, name, email, roleKey, modules) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey]);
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
  };
  await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  // A head who even authors a platform cell for themselves.
  await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [
    ['student_records', 'A'],
    ['library', 'A'],
    ['platform_tenants', 'A'],
  ]);

  // Greenwood has a library title: a package that drops Library strands it.
  await owner.query(
    "INSERT INTO library_title (tenant_id, branch_id, title, created_by_label) VALUES ($1, $2, 'Malgudi Days', 'Seed')",
    [id.greenwood, id.greenwoodBranch],
  );
}

/** Does the gate open `module` for `school`, asked as the school asks it. */
async function opens(school, module) {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school]);
    const { rows } = await appDb.query('SELECT app_tenant_has_module(app_current_tenant_id(), $1) AS open', [module]);
    return rows[0].open;
  } finally {
    await appDb.query('ROLLBACK');
  }
}
const rowsOf = async (table, school) =>
  (await owner.query(`SELECT * FROM ${table} WHERE school_id = $1 ORDER BY effective_from, created_at`, [school])).rows;
const count = async (table) => (await owner.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
const auditCount = async (action) =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = $2', [id.platform, action]))
    .rows[0].n;
const planOf = async (planId) => (await get('platform/plans', token.operator)).body.items.find((p) => p.id === planId);
/** Moves a school's whole history back in time, order kept: its scheduled moment arrives. */
const arrive = async (school, days) => {
  for (const table of ['tenant_plan_change', 'tenant_product_change', 'tenant_module_switch']) {
    await owner.query(`UPDATE ${table} SET effective_from = effective_from - $2::interval WHERE school_id = $1`, [
      school,
      `${days} days`,
    ]);
  }
};

const assign = async (school, planId, extra = {}) => {
  const r = await post(`platform/tenants/${school}/plan`, token.operator, { planId, reason: 'Signed up.', ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};

// ------------------------------------------------------------------ setup

test('setup: Starter with Library, three schools on or coming onto it, one on another plan', async () => {
  const make = async (key, optionalModules) => {
    const r = await post('platform/plans', token.operator, {
      key,
      name: key[0].toUpperCase() + key.slice(1),
      monthlyPaise: 100_000,
      products: ['school_erp'],
      optionalModules,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };
  plan.starter = await make('starter', ['library']);
  plan.other = await make('other', ['library']);

  await assign(id.greenwood, plan.starter.id);
  await assign(id.riverdale, plan.starter.id);
  await assign(id.sairam, plan.other.id);
  // Delhi comes onto Starter in two days; Riverdale leaves for Other in five.
  at.delhi = new Date(Date.now() + 2 * DAY).toISOString();
  await assign(id.delhi, plan.starter.id, { effectiveFrom: at.delhi });
  at.riverdaleMoves = new Date(Date.now() + 5 * DAY).toISOString();
  await assign(id.riverdale, plan.other.id, { effectiveFrom: at.riverdaleMoves });

  for (const s of [id.greenwood, id.riverdale, id.sairam]) {
    assert.equal(await opens(s, 'library'), true);
    assert.equal(await opens(s, 'exams_grading'), false);
  }
});

// ---------------------------------------------------------------- adding

test('adding a module to a package opens it for every school on it from now, each audited, and nobody else', async () => {
  const before = {
    updated: await auditCount('plan.updated'),
    reapplied: await auditCount('tenant.package_reapplied'),
    on: await auditCount('tenant.module_switched_on'),
    sairam: (await rowsOf('tenant_module_switch', id.sairam)).length,
  };
  const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, { optionalModules: ['library', 'examinations'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.optionalModules, ['examinations', 'library']);
  assert.ok(r.body.modules.includes('exams_grading'));
  assert.equal(r.body.applied.schools, 2);
  assert.equal(r.body.applied.scheduledSchools, 1);
  assert.deepEqual(
    r.body.applied.items.map((i) => [i.schoolName, i.onPlanNow, i.modulesSwitchedOn, i.closedModules]),
    [
      ['Delhi Model School', false, ['examinations'], []],
      ['Greenwood Public', true, ['examinations'], []],
      ['Riverdale High', true, ['examinations'], []],
    ],
  );

  // The gate opens it now, for the two schools on Starter.
  assert.equal(await opens(id.greenwood, 'exams_grading'), true);
  assert.equal(await opens(id.riverdale, 'exams_grading'), true);
  // Sairam is on another plan: nothing written, nothing opened.
  assert.equal((await rowsOf('tenant_module_switch', id.sairam)).length, before.sairam);
  assert.equal(await opens(id.sairam, 'exams_grading'), false);

  // Audited: the plan once, the package per school, the switch per school.
  assert.equal(await auditCount('plan.updated'), before.updated + 1);
  assert.equal(await auditCount('tenant.package_reapplied'), before.reapplied + 3);
  assert.equal(await auditCount('tenant.module_switched_on'), before.on + 3);
  const { rows } = await owner.query(
    "SELECT entity_id, summary FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.package_reapplied' ORDER BY occurred_at",
    [id.platform],
  );
  assert.deepEqual(rows.map((x) => x.entity_id).sort(), [id.delhi, id.greenwood, id.riverdale].sort());
  const greenwoodSwitch = (await rowsOf('tenant_module_switch', id.greenwood)).at(-1);
  assert.deepEqual([greenwoodSwitch.module_key, greenwoodSwitch.enabled], ['examinations', true]);
  assert.ok(greenwoodSwitch.effective_from.getTime() <= Date.now());
  assert.match(greenwoodSwitch.reason, /Starter was edited/);
});

test('a school scheduled onto the package gets the edited package at its moment, not before', async () => {
  // Delhi: switched on a moment after its scheduled start, where its old rows switched Examinations off.
  const switches = await rowsOf('tenant_module_switch', id.delhi);
  const exams = switches.filter((s) => s.module_key === 'examinations');
  assert.deepEqual(exams.map((s) => s.enabled), [false, true]);
  assert.equal(exams[0].effective_from.toISOString(), at.delhi);
  assert.ok(exams[1].effective_from.getTime() > exams[0].effective_from.getTime());
  assert.ok(exams[1].effective_from.getTime() - new Date(at.delhi).getTime() < 1000);

  // Nothing is closed before the moment (no plan on file: nothing closes it).
  assert.equal(await opens(id.delhi, 'exams_grading'), true);
  await arrive(id.delhi, 3);
  assert.equal(await opens(id.delhi, 'exams_grading'), true, 'the edited package, from its moment');
  assert.equal(await opens(id.delhi, 'library'), true);
  assert.equal(await opens(id.delhi, 'events'), false);
});

test('a school on the package that moves to another plan later keeps what that plan gives it from the move', async () => {
  // Riverdale: Examinations on from now, and off again at its move to Other, which leaves it out.
  const exams = (await rowsOf('tenant_module_switch', id.riverdale)).filter((s) => s.module_key === 'examinations');
  // Off when it came onto Starter, which left it out; on from the edit; off again at the move.
  assert.deepEqual(
    exams.map((s) => [s.enabled, s.effective_from.getTime() > Date.now()]),
    [
      [false, false],
      [true, false],
      [false, true],
    ],
  );
  assert.equal(exams[2].effective_from.toISOString(), at.riverdaleMoves);
});

// -------------------------------------------------------------- removing

test('removing a module a school holds data in is refused per school, and nothing changes', async () => {
  const before = {
    switches: await count('tenant_module_switch'),
    products: await count('tenant_product_change'),
    audit: await count('audit_event'),
  };
  const body = { optionalModules: ['examinations'] };
  const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, body);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'package_closes_modules');
  assert.deepEqual(r.body.schools, [{ schoolId: id.greenwood, schoolName: 'Greenwood Public', modules: ['library'] }]);

  // Acknowledged for the wrong school, or the wrong module: still refused.
  for (const acknowledgeClosedModules of [
    [{ schoolId: id.riverdale, modules: ['library'] }],
    [{ schoolId: id.greenwood, modules: ['exams_grading'] }],
  ]) {
    const again = await patch(`platform/plans/${plan.starter.id}`, token.operator, { ...body, acknowledgeClosedModules });
    assert.equal(again.status, 409, JSON.stringify(again.body));
  }
  // A malformed acknowledgement is a 400, not a pass.
  assert.equal(
    (await patch(`platform/plans/${plan.starter.id}`, token.operator, { ...body, acknowledgeClosedModules: ['library'] })).status,
    400,
  );

  assert.deepEqual((await planOf(plan.starter.id)).optionalModules, ['examinations', 'library']);
  assert.equal(await count('tenant_module_switch'), before.switches);
  assert.equal(await count('tenant_product_change'), before.products);
  assert.equal(await count('audit_event'), before.audit);
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
});

test('acknowledged, it closes the module for every school on the package, keeps the data, and says what closed', async () => {
  const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, {
    optionalModules: ['examinations'],
    acknowledgeClosedModules: [{ schoolId: id.greenwood, modules: ['library'] }],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const by = new Map(r.body.applied.items.map((i) => [i.schoolId, i]));
  assert.deepEqual(by.get(id.greenwood).closedModules, ['library']);
  assert.deepEqual(by.get(id.greenwood).closedModulesWithData, ['library']);
  assert.deepEqual(by.get(id.riverdale).closedModules, ['library']);
  assert.deepEqual(by.get(id.riverdale).closedModulesWithData, []);
  assert.deepEqual(by.get(id.greenwood).modulesSwitchedOff, ['library']);

  const gated = await get('library/overview', token.greenwood);
  assert.equal(gated.status, 403);
  assert.equal(gated.body.code, 'module_not_in_plan');
  assert.equal(await opens(id.riverdale, 'library'), false);
  assert.equal(await opens(id.delhi, 'library'), false, 'Delhi is on Starter now');
  assert.equal(await opens(id.sairam, 'library'), true, 'another plan is untouched');

  const off = (await rowsOf('tenant_module_switch', id.greenwood)).at(-1);
  assert.deepEqual([off.module_key, off.enabled, off.acknowledged_modules], ['library', false, ['library']]);
  // Riverdale gets Library back at its move to Other, which includes it.
  const library = (await rowsOf('tenant_module_switch', id.riverdale)).filter((s) => s.module_key === 'library');
  assert.deepEqual(library.map((s) => s.enabled), [false, true]);
  assert.ok(library[1].effective_from.getTime() >= new Date(at.riverdaleMoves).getTime());

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM library_title WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(rows[0].n, 1, 'the data is kept');
});

test('removing a module nobody holds data in needs no acknowledgement, and the response lists what closed', async () => {
  const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, { optionalModules: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const item of r.body.applied.items) {
    assert.deepEqual(item.closedModules, ['exams_grading'], item.schoolName);
    assert.deepEqual(item.closedModulesWithData, []);
  }
  assert.equal(await opens(id.greenwood, 'exams_grading'), false);
});

test('adding a product holds it for every school on the package, with its left-out modules off', async () => {
  const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, { products: ['school_erp', 'transport'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.applied.schools, 3);
  assert.ok(r.body.applied.items.every((i) => i.productsAdded.join() === 'transport'));
  for (const s of [id.greenwood, id.riverdale, id.delhi]) assert.equal(await opens(s, 'transport'), true);
  assert.equal(await opens(id.sairam, 'transport'), false);
  const row = (await get('platform/tenants', token.operator)).body.items.find((s) => s.id === id.greenwood);
  assert.deepEqual(row.products, ['school_erp', 'transport']);
});

// ---------------------------------------------------------- all or nothing

test('a failed audit write rolls the whole edit back: no plan change, no product change, no switch', async () => {
  for (const action of ['tenant.package_reapplied', 'tenant.module_switched_on', 'plan.updated']) {
    const before = {
      switches: await count('tenant_module_switch'),
      products: await count('tenant_product_change'),
      plan: await planOf(plan.starter.id),
    };
    await owner.query(`
      CREATE FUNCTION refuse_edit_audit() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.action = '${action}' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
    await owner.query('CREATE TRIGGER refuse_edit_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_edit_audit()');
    try {
      const r = await patch(`platform/plans/${plan.starter.id}`, token.operator, { optionalModules: ['events'] });
      assert.equal(r.status, 500, `${action}: ${JSON.stringify(r.body)}`);
    } finally {
      await owner.query('DROP TRIGGER refuse_edit_audit ON audit_event');
      await owner.query('DROP FUNCTION refuse_edit_audit()');
    }
    assert.equal(await count('tenant_module_switch'), before.switches, action);
    assert.equal(await count('tenant_product_change'), before.products, action);
    assert.deepEqual((await planOf(plan.starter.id)).optionalModules, before.plan.optionalModules, action);
    assert.equal(await opens(id.greenwood, 'events'), false, action);
  }
});

// ------------------------------------------------------------- concurrency

test('two edits at once, and an edit beside an assignment, leave every school holding the final package', async () => {
  const edits = await Promise.all([
    patch(`platform/plans/${plan.starter.id}`, token.operator, { optionalModules: ['events'] }),
    patch(`platform/plans/${plan.starter.id}`, token.operator, { optionalModules: ['sports', 'events', 'inventory'] }),
    post(`platform/tenants/${id.sairam}/plan`, token.operator, {
      planId: plan.starter.id,
      reason: 'Moved to Starter.',
      acknowledgeClosedModules: ['library'],
    }),
  ]);
  for (const r of edits) assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  const final = await planOf(plan.starter.id);
  for (const s of [id.greenwood, id.riverdale, id.delhi, id.sairam]) {
    // Events opens a permission key; Inventory and Sports have none yet, so their switch is the answer.
    assert.equal(await opens(s, 'events'), final.optionalModules.includes('events'), `events for ${s}`);
    const switches = await rowsOf('tenant_module_switch', s);
    for (const key of ['inventory', 'sports']) {
      const last = switches.filter((r) => r.module_key === key && r.effective_from.getTime() <= Date.now()).at(-1);
      assert.equal(last?.enabled ?? true, final.optionalModules.includes(key), `${key} for ${s}`);
    }
    assert.equal(await opens(s, 'library'), false);
  }
});

// ------------------------------------------------------------- cross-tenant

test('a school cannot edit a package, and reads zero plans, changes or switches', async () => {
  const r = await patch(`platform/plans/${plan.starter.id}`, token.greenwood, { optionalModules: ['library'] });
  assert.equal(r.status, 403);
  for (const school of [id.greenwood, id.sairam]) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school]);
      for (const table of ['plan', 'tenant_plan_change', 'tenant_product_change', 'tenant_module_switch']) {
        const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(rows[0].n, 0, `${table} is invisible to a school`);
      }
    } finally {
      await appDb.query('ROLLBACK');
    }
  }
});
