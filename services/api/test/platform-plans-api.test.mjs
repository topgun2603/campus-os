import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Plans, putting a school on one, MRR, and the module gate (S4-API-07).
 *
 * What must hold:
 *
 * - a school's people cannot reach the platform routes, and a platform person
 *   without the cell cannot either; R reads and A writes;
 * - a module off for a school's plan is refused with a reason, is absent from
 *   /me, and is refused whatever the school's own role cells say;
 * - the gate is an AND: a plan that includes a module opens nothing a role
 *   cell did not already grant;
 * - a school with no plan on file, and one on a full plan, behave as before;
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
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_plans_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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

  token.operator = await signIn('platform', 'ops@aischool.example');
  token.reader = await signIn('platform', 'reader@aischool.example');
  token.sales = await signIn('platform', 'sales@aischool.example');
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

  id.operator = await person(id.platform, 'Gowtham', 'ops@aischool.example', 'platform_operator', [
    ['platform_tenants', 'A'],
  ]);
  await person(id.platform, 'Reena', 'reader@aischool.example', 'plan_reader', [['platform_tenants', 'R']]);
  await person(id.platform, 'Asha', 'sales@aischool.example', 'billing', []);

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

  // The data a downgrade would strand.
  await owner.query(
    "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled')",
    [id.greenwood, id.greenwoodBranch],
  );
}

const planBody = (key, monthlyPaise, modules) => ({ key, name: key.toUpperCase(), monthlyPaise, modules });
const modulesOf = async (bearer) =>
  (await get('me/context', bearer)).body.modules.map((m) => m.key);

// ----------------------------------------------------------- the refusals

test('a school admin is refused at every platform plan route, even holding a cell of that name', async () => {
  assert.equal((await get('platform/tenants', token.greenwood)).status, 403);
  assert.equal((await get('platform/plans', token.greenwood)).status, 403);
  assert.equal((await post('platform/plans', token.greenwood, planBody('mine', 1, ['library']))).status, 403);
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
  assert.equal((await post('platform/plans', token.reader, planBody('nope', 1, ['library']))).status, 403);
});

// --------------------------------------------------------------- the plans

test('plans are created and edited, validated, and audited', async () => {
  const full = await post('platform/plans', token.operator, {
    key: 'full',
    name: 'Full',
    monthlyPaise: 1_500_000,
    studentCap: 2000,
    modules: SCHOOL_MODULES,
  });
  assert.equal(full.status, 201, JSON.stringify(full.body));
  plan.full = full.body;
  assert.equal(plan.full.modules.length, SCHOOL_MODULES.length);

  const core = await post('platform/plans', token.operator, planBody('core', 500_000, ['student_records', 'roles_audit']));
  assert.equal(core.status, 201);
  plan.core = core.body;
  const lite = await post('platform/plans', token.operator, planBody('lite', 200_000, ['roles_audit']));
  plan.lite = lite.body;
  const spare = await post('platform/plans', token.operator, planBody('spare', 100_000, ['roles_audit']));
  plan.spare = spare.body;

  // Failure paths: a module nobody sells, a duplicate key, a price below nothing.
  assert.equal((await post('platform/plans', token.operator, planBody('odd', 1, ['teleportation']))).status, 422);
  assert.equal((await post('platform/plans', token.operator, planBody('full', 1, ['library']))).status, 409);
  assert.equal((await post('platform/plans', token.operator, planBody('neg', -5, ['library']))).status, 400);
  assert.equal((await post('platform/plans', token.operator, planBody('Bad Key', 5, ['library']))).status, 400);

  const edited = await patch(`platform/plans/${plan.spare.id}`, token.operator, { name: 'Spare plan', monthlyPaise: 150_000 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.monthlyPaise, 150_000);
  assert.equal((await patch(`platform/plans/${randomUUID()}`, token.operator, { name: 'x' })).status, 404);

  const { rows } = await owner.query(
    "SELECT action FROM audit_event WHERE tenant_id = $1 AND action IN ('plan.created','plan.updated')",
    [id.platform],
  );
  assert.equal(rows.length, 5, 'four creates and one edit, each in the platform trail');
});

// ------------------------------------------------- no plan: nothing is closed

test('a school with no plan on file behaves exactly as before', async () => {
  assert.equal((await get('students', token.greenwood)).status, 200);
  assert.ok((await modulesOf(token.greenwood)).includes('library'));
  const overview = (await get('platform/tenants', token.operator)).body;
  assert.equal(overview.items.length, 2, 'the platform itself is not a school');
  assert.ok(overview.items.every((s) => s.plan === null && s.closedModules.length === 0));
  assert.equal(overview.mrr.currentPaise, 0);
  assert.equal(overview.mrr.schoolsWithoutPlan, 2);
});

// ---------------------------------------------------- assigning and the MRR

test('a school on the full plan reaches everything it did before; MRR is the plan prices', async () => {
  const done = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    planId: plan.full.id,
    reason: 'Signed the annual agreement.',
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(done.body.closedModules, []);

  assert.equal((await get('students', token.greenwood)).status, 200);
  assert.equal((await get('library/overview', token.greenwood)).status, 200);
  assert.deepEqual((await modulesOf(token.greenwood)).sort(), ['library', 'roles_audit', 'student_records']);

  const overview = (await get('platform/tenants', token.operator)).body;
  const row = overview.items.find((s) => s.id === id.greenwood);
  assert.equal(row.plan.key, 'full');
  assert.equal(row.modules.length, SCHOOL_MODULES.length);
  assert.equal(overview.mrr.currentPaise, 1_500_000);
  // A year exactly: a per-school-month price x 12 (owner, 2026-11-01: ARR, not MRR).
  assert.equal(overview.mrr.currentAnnualPaise, 18_000_000);
  assert.equal(overview.mrr.schoolsOnPlan, 1);
  assert.equal(overview.mrr.schoolsWithoutPlan, 1);
  assert.match(overview.mrr.basis, /not billing/);
});

// ---------------------------------------------------------- the module gate

test('a downgrade that strands data is refused until acknowledged, then the module is closed with a reason', async () => {
  const body = { planId: plan.lite.id, reason: 'Moving to the lite tier.' };
  const refused = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, body);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'closes_modules_with_data');
  assert.deepEqual(refused.body.modules, ['student_records']);
  // Nothing moved: the school can still read its pupils.
  assert.equal((await get('students', token.greenwood)).status, 200);

  const wrongAck = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    ...body,
    acknowledgeClosedModules: ['library'],
  });
  assert.equal(wrongAck.status, 409, 'acknowledging a different module is not acknowledging this one');

  const done = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    ...body,
    acknowledgeClosedModules: ['student_records'],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(done.body.closedModulesWithData, ['student_records']);

  // Refused by the API with a reason, even though the principal's own role holds A.
  const gated = await get('students', token.greenwood);
  assert.equal(gated.status, 403);
  assert.equal(gated.body.code, 'module_not_in_plan');
  assert.equal(gated.body.module, 'student_records');
  assert.equal((await get('library/overview', token.greenwood)).status, 403, 'library is not in lite either');
  // Hidden in the school's console: absent from /me. What lite includes stays.
  assert.deepEqual(await modulesOf(token.greenwood), ['roles_audit']);

  // The other school is untouched.
  assert.equal((await get('students', token.riverdale)).status, 200);

  // The data is kept, not deleted.
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM student WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(rows[0].n, 1);
});

test('the gate is an AND on role_grant: a plan that includes a module opens nothing the role did not grant', async () => {
  // Greenwood is on lite: roles_audit is in the plan, and the principal holds R there.
  assert.equal((await get('roles', token.greenwood)).status, 200);
  // The plan includes it but no cell grants W: the plan did not widen the role.
  const { rows } = await owner.query(
    `SELECT p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND r.key = 'principal' AND p.module = 'roles_audit'`,
    [id.greenwood],
  );
  assert.equal(rows[0].level, 'R');
  // And a module in the plan that no role cell grants is plain "not permitted", not a plan reason.
  await owner.query("DELETE FROM role_permission WHERE tenant_id = $1 AND module = 'roles_audit'", [id.greenwood]);
  const refused = await get('roles', token.greenwood);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, undefined);
  assert.equal(refused.body.message, 'Not permitted.');
});

test('moving back to a plan with the module brings the data back', async () => {
  const up = await post(`platform/tenants/${id.greenwood}/plan`, token.operator, {
    planId: plan.full.id,
    reason: 'Upgraded again.',
  });
  assert.equal(up.status, 201);
  assert.equal((await get('students', token.greenwood)).status, 200);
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

test('a plan change refuses a past date, a retired plan, a stranger, and the platform itself', async () => {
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

  assert.equal((await patch(`platform/plans/${plan.spare.id}`, token.operator, { state: 'retired' })).status, 200);
  await refuse(422, { planId: plan.spare.id });
});

// --------------------------------------------------------------- scheduling

test('a scheduled change is shown, counted ahead, and applies when its moment arrives', async () => {
  // Riverdale: full is not on file; core is scheduled two days out.
  assert.equal((await get('students', token.riverdale)).status, 200);
  assert.equal((await get('library/overview', token.riverdale)).status, 200);
  const overview = (await get('platform/tenants', token.operator)).body;
  const row = overview.items.find((s) => s.id === id.riverdale);
  assert.equal(row.plan, null);
  assert.equal(row.scheduled.plan.key, 'core');
  assert.equal(overview.mrr.afterScheduledPaise, 500_000 + 500_000, 'greenwood on core, riverdale on core');

  // The moment arrives (the owner moves the row; the app role cannot rewrite one).
  await owner.query(
    "UPDATE tenant_plan_change SET effective_from = now() - interval '1 second' WHERE school_id = $1",
    [id.riverdale],
  );
  const closed = await get('library/overview', token.riverdale);
  assert.equal(closed.status, 403);
  assert.equal(closed.body.code, 'module_not_in_plan');
  assert.equal((await get('students', token.riverdale)).status, 200, 'core includes student_records');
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

test('editing a plan to drop a module a school holds data in is refused until acknowledged', async () => {
  // Greenwood is on core (student_records + roles_audit) and holds a pupil.
  const body = { modules: ['roles_audit'] };
  const refused = await patch(`platform/plans/${plan.core.id}`, token.operator, body);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, 'closes_modules_with_data');
  assert.equal((await get('students', token.greenwood)).status, 200);

  const done = await patch(`platform/plans/${plan.core.id}`, token.operator, {
    ...body,
    monthlyPaise: 400_000,
    acknowledgeClosedModules: ['student_records'],
  });
  assert.equal(done.status, 200);
  assert.equal((await get('students', token.greenwood)).status, 403);
  // Both schools are on core at 4,000 rupees now.
  assert.equal((await get('platform/tenants', token.operator)).body.mrr.currentPaise, 800_000);
});

// ------------------------------------------------------------------- audit

test('every change is audited in the platform trail, and a failed audit write rolls the change back', async () => {
  const { rows } = await owner.query(
    "SELECT reason, actor_label FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.plan_changed'",
    [id.platform],
  );
  const { rows: changes } = await owner.query('SELECT count(*)::int AS n FROM tenant_plan_change');
  assert.equal(rows.length, changes[0].n, 'one audit row per change');
  assert.ok(rows.every((r) => r.reason && r.reason.length > 2));

  await owner.query(`
    CREATE FUNCTION refuse_plan_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'tenant.plan_changed' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
  await owner.query(
    'CREATE TRIGGER refuse_plan_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_plan_audit()',
  );
  try {
    const attempt = await post(`platform/tenants/${id.riverdale}/plan`, token.operator, {
      planId: plan.full.id,
      reason: 'This must not stick.',
    });
    assert.equal(attempt.status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_plan_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_plan_audit()');
  }
  const { rows: after } = await owner.query('SELECT count(*)::int AS n FROM tenant_plan_change');
  assert.equal(after[0].n, changes[0].n, 'no change survived the failed audit');
});

// ------------------------------------------------------------ cross-tenant

test('a school reads zero plans and zero plan changes; the platform reads them', async () => {
  for (const tenantId of [id.greenwood, id.riverdale]) {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    for (const table of ['plan', 'tenant_plan_change']) {
      const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, `${table} is invisible to a school`);
    }
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
  const { rows } = await appDb.query('SELECT count(*)::int AS n FROM tenant_plan_change');
  assert.ok(rows[0].n > 0);
  await appDb.query('ROLLBACK');
});

/** The probe as the console asks it: ai_school_app, in the tenant `as` (0139 refuses any but the platform). */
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
  assert.equal(await probe(id.platform, id.greenwood, 'library'), false);
});

test('a school cannot ask the data probe about another school', async () => {
  await assert.rejects(probe(id.riverdale, id.greenwood, 'student_records'), /Only the platform asks/);
  await assert.rejects(probe(null, id.greenwood, 'student_records'), /Only the platform asks/);
});

test('the school matrix modules a plan may include are the matrix modules', async () => {
  const list = await get('platform/plans', token.operator);
  assert.deepEqual([...list.body.modules].sort(), [...SCHOOL_MODULES].sort());
});
