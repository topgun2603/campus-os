import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The Claude add-on (S4-API-03): the platform switches it on, the school
 * chooses the model and a cap.
 *
 * What must hold:
 *
 * - off is refused: a school that was never switched on reaches nothing of
 *   the module, with a reason (addon_disabled), whatever its cells say;
 * - a school cannot switch it on itself: not through the platform route (even
 *   holding a cell of that name), not through its own route (no such field),
 *   and not by writing the table directly;
 * - a model outside haiku, sonnet, opus and auto is refused, by the API and
 *   by the database;
 * - the cap is summed from what proposals cost this month, and reached;
 * - switching off mid-month closes it at that moment and keeps what was spent;
 *   a switch can be scheduled, and a switch that changes nothing is refused;
 * - every change is audited in the same transaction;
 * - another school's add-on is invisible: zero rows.
 *
 * What the gateway does with the setting (refusing off and a reached cap, and
 * auto's choice) is services/ai/tests/test_papers.py and test_paper_postgres.py.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_addon_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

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

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
  token.greenwood = await signIn('greenwood', 'head@greenwood.example');
  token.teacher = await signIn('greenwood', 'teacher@greenwood.example');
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

const switchFor = (school, body, bearer = token.operator) => post(`platform/tenants/${school}/claude-addon`, bearer, body);
const modulesOf = async (bearer) => (await get('me/context', bearer)).body.modules.map((m) => m.key);

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind]))
      .rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');

  const branch = async (tenantId) =>
    (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId]))
      .rows[0].id;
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
    ['platform_ai_addon', 'A'],
  ]);
  await person(id.platform, 'Reena', 'reader@campusos.example', 'addon_reader', [['platform_ai_addon', 'R']]);
  await person(id.platform, 'Asha', 'sales@campusos.example', 'billing', [['platform_tenants', 'A']]);

  // A principal who even authors the platform's cell for themselves.
  await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [
    ['claude_addon', 'A'],
    ['roles_audit', 'R'],
    ['platform_ai_addon', 'A'],
  ]);
  await person(id.greenwood, 'A Teacher', 'teacher@greenwood.example', 'class_teacher', [['claude_addon', 'R']]);
  await person(id.riverdale, 'A Head', 'head@riverdale.example', 'principal', [['claude_addon', 'A']]);
}

/** A proposal that cost something, filed at a moment, as the owner (the AI role's write is 0055's test). */
async function spent(school, branchId, usd, at = null) {
  await owner.query(
    `INSERT INTO ai_proposal
       (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, confidence, model,
        input_tokens, output_tokens, cost_usd, created_at)
     VALUES ($1, $2, 'paper', 'exam_paper', $3, '{"items":[]}', '[{"signal":"gap","detail":"x"}]', 0.8,
             'anthropic/claude-sonnet-5-5', 1000, 1000, $4, coalesce($5::timestamptz, now()))`,
    [school, branchId, randomUUID(), usd, at],
  );
}

// ------------------------------------------------------------- off: refused

test('a school never switched on reaches nothing of the add-on, with a reason, whatever its cells say', async () => {
  const read = await get('ai/addon', token.greenwood);
  assert.equal(read.status, 403);
  assert.equal(read.body.code, 'addon_disabled');
  assert.match(read.body.message, /not switched on/);

  const choose = await put('ai/addon', token.greenwood, { tier: 'haiku' });
  assert.equal(choose.status, 403);
  assert.equal(choose.body.code, 'addon_disabled');

  assert.ok(!(await modulesOf(token.greenwood)).includes('claude_addon'), 'absent from /me');
  assert.equal((await get('ai/addon', null)).status, 401);
});

// ----------------------------------------------- the school cannot switch it

test('a school cannot switch the add-on on: not by the platform route, its own route, or the table', async () => {
  // The platform route, holding a cell named platform_ai_addon in its own school.
  const self = await switchFor(id.greenwood, { enabled: true, reason: 'We would like it, please.' }, token.greenwood);
  assert.equal(self.status, 403);
  assert.equal((await get(`platform/tenants/${id.greenwood}/claude-addon`, token.greenwood)).status, 403);

  // The table, as the application role inside the school's own transaction:
  // no UPDATE and no DELETE, and the setting has no switch column at all.
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
  await assert.rejects(appDb.query('UPDATE ai_addon_switch SET enabled = true'), { code: '42501' });
  await appDb.query('ROLLBACK');
  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
  await assert.rejects(appDb.query('DELETE FROM ai_addon_switch'), { code: '42501' });
  await appDb.query('ROLLBACK');
  const { rows: cols } = await owner.query(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_addon_setting' AND column_name = 'claude_enabled'",
  );
  assert.deepEqual(cols, [], 'the boolean the school could have written is gone');

  // Its own route has no field for it - before and after it is bought.
  await switchFor(id.greenwood, { enabled: true, reason: 'Order form signed for 2026-27.' });
  const sneaky = await put('ai/addon', token.greenwood, { tier: 'haiku', enabled: true });
  assert.equal(sneaky.status, 400, JSON.stringify(sneaky.body));
  // Riverdale was not switched on by Greenwood's purchase.
  assert.equal((await get('ai/addon', token.riverdale)).body.code, 'addon_disabled');
});

test('on the platform, R reads, A switches, and no cell reads nothing', async () => {
  const path = `platform/tenants/${id.greenwood}/claude-addon`;
  assert.equal((await get(path, token.sales)).status, 403, 'platform_tenants is not platform_ai_addon');
  assert.equal((await get(path, token.reader)).status, 200);
  assert.equal((await switchFor(id.riverdale, { enabled: true, reason: 'Reader tries.' }, token.reader)).status, 403);
  assert.equal((await get(`platform/tenants/${id.platform}/claude-addon`, token.operator)).status, 404, 'not a school');
  assert.equal((await get(`platform/tenants/${randomUUID()}/claude-addon`, token.operator)).status, 404);
  assert.equal((await switchFor(randomUUID(), { enabled: true, reason: 'Nobody.' })).status, 404);
});

// -------------------------------------------------------- once switched on

test('switched on: the school reads it, Sonnet until it chooses, and it is on /me', async () => {
  const read = await get('ai/addon', token.greenwood);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.enabled, true);
  assert.equal(read.body.tier, 'sonnet');
  assert.equal(read.body.tierChosen, false);
  assert.equal(read.body.model, 'claude-sonnet-5-5');
  assert.equal(read.body.monthlyCapUsd, null);
  assert.equal(read.body.switches.length, 1);
  assert.equal(read.body.switches[0].switchedBy, 'Gowtham (platform)');
  assert.deepEqual(
    read.body.tiers.map((t) => [t.key, t.model]),
    [
      ['haiku', 'claude-haiku-5-5'],
      ['sonnet', 'claude-sonnet-5-5'],
      ['opus', 'claude-opus-5-5'],
      ['auto', null],
    ],
  );
  assert.ok((await modulesOf(token.greenwood)).includes('claude_addon'));
  assert.equal((await get('ai/addon', token.teacher)).status, 200, 'R reads');
  const teacher = await put('ai/addon', token.teacher, { tier: 'opus' });
  assert.equal(teacher.status, 403, 'R does not choose');
  assert.notEqual(teacher.body.code, 'addon_disabled', 'refused for the cell, not the add-on');
});

test('a model choice outside haiku, sonnet, opus and auto is refused, by the API and by the database', async () => {
  for (const tier of ['gpt-5', 'claude-opus-5-5', 'Opus', '', null, 'fable']) {
    const r = await put('ai/addon', token.greenwood, { tier });
    assert.equal(r.status, 400, `${tier}: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await put('ai/addon', token.greenwood, {})).status, 400);
  for (const monthlyCapUsd of [0, -5, 1.005, 100_001, '10']) {
    const r = await put('ai/addon', token.greenwood, { tier: 'haiku', monthlyCapUsd });
    assert.equal(r.status, 400, `cap ${monthlyCapUsd}`);
  }

  await appDb.query('BEGIN');
  await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
  await assert.rejects(
    appDb.query("INSERT INTO ai_addon_setting (tenant_id, claude_tier) VALUES ($1, 'gpt-5')", [id.greenwood]),
    { code: '23514' },
  );
  await appDb.query('ROLLBACK');

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM ai_addon_setting WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(rows[0].n, 0, 'nothing was stored');
});

test('the school chooses a tier and a cap, audited in the same transaction', async () => {
  const chosen = await put('ai/addon', token.greenwood, { tier: 'auto', monthlyCapUsd: 5 });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
  assert.equal(chosen.body.tier, 'auto');
  assert.equal(chosen.body.tierChosen, true);
  assert.equal(chosen.body.model, null, 'auto names no one model');
  assert.equal(chosen.body.monthlyCapUsd, 5);

  const again = await put('ai/addon', token.greenwood, { tier: 'haiku', monthlyCapUsd: 5 });
  assert.equal(again.body.model, 'claude-haiku-5-5');

  const { rows } = await owner.query(
    "SELECT actor_label, before, after FROM audit_event WHERE tenant_id = $1 AND action = 'claude_addon.chosen' ORDER BY occurred_at",
    [id.greenwood],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].before.tier, 'auto');
  assert.equal(rows[1].after.tier, 'haiku');
  const { rows: setting } = await owner.query(
    'SELECT claude_tier, monthly_cap_usd::text AS cap, updated_by_label FROM ai_addon_setting WHERE tenant_id = $1',
    [id.greenwood],
  );
  assert.deepEqual(setting[0], { claude_tier: 'haiku', cap: '5.00', updated_by_label: setting[0].updated_by_label });

  // A failed audit write takes the choice with it.
  await owner.query(`
    CREATE FUNCTION refuse_addon_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action LIKE 'claude_addon.%' THEN RAISE EXCEPTION 'audit is down'; END IF; RETURN NEW; END $$`);
  await owner.query(
    'CREATE TRIGGER refuse_addon_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_addon_audit()',
  );
  try {
    assert.equal((await put('ai/addon', token.greenwood, { tier: 'opus' })).status, 500);
    assert.equal((await switchFor(id.riverdale, { enabled: true, reason: 'Must not stick.' })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_addon_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_addon_audit()');
  }
  const { rows: still } = await owner.query('SELECT claude_tier FROM ai_addon_setting WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(still[0].claude_tier, 'haiku');
  const { rows: none } = await owner.query('SELECT count(*)::int AS n FROM ai_addon_switch WHERE tenant_id = $1', [
    id.riverdale,
  ]);
  assert.equal(none[0].n, 0);
});

// ------------------------------------------------------------------ the cap

test('the cap: this month’s proposals are summed, last month’s are not, and reaching it says so', async () => {
  await spent(id.greenwood, id.greenwoodBranch, 9.99, new Date(Date.now() - 40 * 86_400_000).toISOString());
  await spent(id.greenwood, id.greenwoodBranch, 2.5);
  let read = await get('ai/addon', token.greenwood);
  assert.equal(read.body.spentThisMonthUsd, 2.5);
  assert.equal(read.body.capReached, false);

  await spent(id.greenwood, id.greenwoodBranch, 2.5);
  read = await get('ai/addon', token.greenwood);
  assert.equal(read.body.spentThisMonthUsd, 5);
  assert.equal(read.body.capReached, true, 'at the cap is reached');

  // The month is India's: its start is midnight in Asia/Kolkata.
  const start = new Date(read.body.monthStartsAt);
  const ist = new Date(start.getTime() + 330 * 60_000);
  assert.equal(ist.getUTCDate(), 1);
  assert.equal(ist.getUTCHours(), 0);

  // Raising the cap is the school's way past it.
  read = await put('ai/addon', token.greenwood, { tier: 'haiku', monthlyCapUsd: 20 });
  assert.equal(read.body.capReached, false);
  read = await put('ai/addon', token.greenwood, { tier: 'haiku', monthlyCapUsd: null });
  assert.equal(read.body.monthlyCapUsd, null);
  assert.equal(read.body.capReached, false, 'no cap is never reached');
  await put('ai/addon', token.greenwood, { tier: 'haiku', monthlyCapUsd: 5 });
});

// ------------------------------------------------------------- switching off

test('switching off mid-month closes it at once and keeps what was spent; a future switch waits', async () => {
  const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const scheduled = await switchFor(id.greenwood, { enabled: false, effectiveFrom: later, reason: 'Contract ends.' });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.body));
  assert.equal(scheduled.body.enabled, true, 'still on until the moment');
  assert.deepEqual(scheduled.body.scheduled, { enabled: false, effectiveFrom: later });
  assert.equal((await get('ai/addon', token.greenwood)).status, 200);

  const off = await switchFor(id.greenwood, { enabled: false, reason: 'Unpaid invoice: off now.' });
  assert.equal(off.status, 201, JSON.stringify(off.body));
  assert.equal(off.body.enabled, false);
  assert.equal(off.body.spentThisMonthUsd, 5, 'what was spent stays recorded');
  assert.equal(off.body.tier, 'haiku', 'the school’s choice is kept for when it comes back');

  const refused = await get('ai/addon', token.greenwood);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, 'addon_disabled');
  assert.ok(!(await modulesOf(token.greenwood)).includes('claude_addon'));

  // Off while off changes nothing; the past and a year out are refused.
  const same = await switchFor(id.greenwood, { enabled: false, reason: 'Again.' });
  assert.equal(same.status, 409);
  assert.equal(same.body.code, 'addon_unchanged');
  const past = new Date(Date.now() - 86_400_000).toISOString();
  assert.equal((await switchFor(id.greenwood, { enabled: true, effectiveFrom: past, reason: 'Backdated.' })).status, 422);
  const far = new Date(Date.now() + 400 * 86_400_000).toISOString();
  assert.equal((await switchFor(id.greenwood, { enabled: true, effectiveFrom: far, reason: 'Far.' })).status, 422);
  assert.equal((await switchFor(id.greenwood, { enabled: true })).status, 400, 'a reason is required');
  assert.equal((await switchFor(id.greenwood, { enabled: 'yes', reason: 'x' })).status, 400);

  const { rows } = await owner.query(
    `SELECT action, reason, actor_label FROM audit_event
      WHERE tenant_id = $1 AND action LIKE 'claude_addon.switched_%' ORDER BY occurred_at`,
    [id.greenwood],
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    ['claude_addon.switched_on', 'claude_addon.switched_off', 'claude_addon.switched_off'],
  );
  assert.ok(rows.every((r) => r.actor_label === 'Gowtham (platform)' && r.reason));

  // Back on: the gate opens again.
  assert.equal((await switchFor(id.greenwood, { enabled: true, reason: 'Paid.' })).status, 201);
  assert.equal((await get('ai/addon', token.greenwood)).status, 200);
});

test('two switches for one school at one moment: the second loses', async () => {
  const at = new Date(Date.now() + 7 * 86_400_000).toISOString();
  const [a, b] = await Promise.all([
    switchFor(id.riverdale, { enabled: true, effectiveFrom: at, reason: 'One.' }),
    switchFor(id.riverdale, { enabled: true, effectiveFrom: at, reason: 'Two.' }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal((await get('ai/addon', token.riverdale)).status, 403, 'scheduled is not yet on');
});

// ---------------------------------------------------------- the gate, and plans

test('a plan cannot include the add-on: it is bought beside a plan', async () => {
  // The operator here holds platform_ai_addon only; the plans route needs platform_tenants.
  const r = await post('platform/plans', token.sales, {
    key: 'with_ai',
    name: 'With AI',
    monthlyPaise: 1,
    products: ['school_erp'],
    optionalModules: ['claude_addon'],
  });
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.match(r.body.message, /add-on/);
});

// ------------------------------------------------------------ cross-tenant

test('another school’s add-on is invisible: zero rows, and its own state only', async () => {
  for (const [mine, theirs] of [
    [id.riverdale, id.greenwood],
    [id.greenwood, id.riverdale],
  ]) {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [mine]);
    for (const table of ['ai_addon_switch', 'ai_addon_setting']) {
      const { rows } = await appDb.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [theirs]);
      assert.equal(rows[0].n, 0, `${table} of another school`);
    }
    const { rows } = await appDb.query('SELECT app_tenant_claude_on($1) AS on', [theirs]);
    assert.equal(rows[0].on, false, 'the gate, asked about another school, sees nothing');
    await assert.rejects(
      appDb.query(
        "INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, switched_by_label) VALUES ($1, true, now(), 'x', 'x')",
        [theirs],
      ),
      // Refused either way: the school-kind trigger cannot see their tenant
      // row (23514) before the policy's WITH CHECK would (42501).
      (error) => ['42501', '23514'].includes(error.code),
    );
    await appDb.query('ROLLBACK');
  }
  // With no tenant named at all, nothing.
  const { rows } = await appDb.query('SELECT count(*)::int AS n FROM ai_addon_switch');
  assert.equal(rows[0].n, 0);
});

// ----------------------------------------------------- the two copies agree

test('the API’s tier table is the gateway’s: same tiers, same exact model ids', () => {
  const py = readFileSync(join(REPO, 'services', 'ai', 'ai_gateway', 'tiers.py'), 'utf8');
  const block = py.slice(py.indexOf('TIERS: Final'), py.indexOf('}', py.indexOf('TIERS: Final')));
  const gateway = Object.fromEntries([...block.matchAll(/"(\w+)": "([\w-]+)"/g)].map(([, k, v]) => [k, v]));
  const dto = readFileSync(join(REPO, 'services', 'api', 'src', 'ai-addon', 'ai-addon.dto.ts'), 'utf8');
  const api = Object.fromEntries([...dto.matchAll(/^\s+(haiku|sonnet|opus): '([\w-]+)',$/gm)].map(([, k, v]) => [k, v]));
  assert.deepEqual(api, gateway);
  assert.deepEqual(gateway, { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' });
});
