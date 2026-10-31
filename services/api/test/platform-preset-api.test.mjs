import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The platform operator holds the network cells from setup (S3-API-56).
 *
 * Before this, network_disputes was granted by nobody and had to be granted
 * by hand, while network_review and network_commission were each granted by
 * their own migration. What must hold now:
 *
 * - a platform tenant set up from nothing has an operator who reaches
 *   disputes, review and commission, from the preset file and no hand;
 * - a school's admin reaches none of them, even holding the same cell;
 * - applying it again writes nothing, and never overwrites a cell the
 *   platform tightened;
 * - the preset cannot be applied to a school;
 * - one tenant never reads another's role_permission;
 * - every module the platform guard knows is in the preset.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const PRESET = join(REPO, 'authz', 'platform-preset.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const suffix = randomUUID().replaceAll('-', '');
const freshName = `ais_pg_fresh_${suffix}`.slice(0, 60);
const oldName = `ais_pg_old_${suffix}`.slice(0, 60);
const urlFor = (name, user, password) => {
  const u = new URL(ADMIN);
  u.pathname = `/${name}`;
  if (user) {
    u.username = user;
    u.password = password;
  }
  return u.toString();
};

const PASSWORD = 'a perfectly ordinary passphrase';
let fresh; // owner connection, database set up from nothing
let old; // owner connection, database whose platform pre-dates 0121
let app;
let base;
let applyPlatformPreset;
let readPlatformPreset;
let preset;
const id = {};
const token = {};

async function createDb(name) {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
}

async function inTx(client, fn) {
  await client.query('BEGIN');
  try {
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

test.before(async () => {
  process.env.PLATFORM_PRESET = PRESET;
  await createDb(freshName);
  await createDb(oldName);

  // A deployment whose platform tenant and operator role exist before 0121.
  const before = await mkdtemp(join(tmpdir(), 'ais-pg-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (/^\d{4}_.*\.sql$/.test(file) && file < '0121') await copyFile(join(MIGRATIONS, file), join(before, file));
  }
  await migrate({ databaseUrl: urlFor(oldName), dir: before });
  await rm(before, { recursive: true, force: true });
  old = new pg.Client({ connectionString: urlFor(oldName) });
  await old.connect();
  id.oldPlatform = (
    await old.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await old.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Operator')", [id.oldPlatform]);
  id.oldSchool = (await old.query("INSERT INTO tenant (slug, name) VALUES ('old-school', 'Old School') RETURNING id")).rows[0].id;
  await old.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Look-alike')", [id.oldSchool]);
  await migrate({ databaseUrl: urlFor(oldName), dir: MIGRATIONS });

  // A deployment with no platform tenant at all: the bootstrap's path.
  await migrate({ databaseUrl: urlFor(freshName), dir: MIGRATIONS });
  fresh = new pg.Client({ connectionString: urlFor(freshName) });
  await fresh.connect();

  process.env.DATABASE_URL = urlFor(freshName, 'ai_school_app', 'ai_school_dev');
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  ({ applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js'));
  preset = readPlatformPreset();

  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  // The bootstrap, as the script does it: the tenant, then the preset.
  id.platform = (
    await fresh.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await fresh.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  id.first = await inTx(fresh, (c) => applyPlatformPreset(c, id.platform, preset));
  id.operatorRole = (
    await fresh.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.platform])
  ).rows[0].id;
  id.operator = await person(auth, id.platform, 'ops', id.operatorRole);

  id.school = (await fresh.query("INSERT INTO tenant (slug, name) VALUES ('preset-school', 'Preset School') RETURNING id")).rows[0].id;
  await fresh.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.school]);
  // The school's admin even authors the platform cells for itself.
  const principal = (
    await fresh.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [id.school])
  ).rows[0].id;
  for (const [module, level] of [
    ['invoicing_payments', 'A'],
    ['network_disputes', 'A'],
    ['network_commission', 'A'],
    ['network_review', 'R'],
  ]) {
    await fresh.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      id.school,
      principal,
      module,
      level,
    ]);
  }
  id.head = await person(auth, id.school, 'head', principal);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.operator = await signIn('platform', 'ops');
  token.head = await signIn('preset-school', 'head');
});

test.after(async () => {
  await app?.close();
  await fresh?.end();
  await old?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${freshName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${oldName} WITH (FORCE)`);
  await admin.end();
});

async function person(auth, tenantId, name, roleId) {
  const u = await fresh.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, `${name}@preset.example`],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  await fresh.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u.rows[0].id, roleId],
  );
  return u.rows[0].id;
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.8.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, text };
};

async function signIn(tenantSlug, name) {
  const r = await call(null, 'POST', 'auth/password', {
    tenantSlug,
    email: `${name}@preset.example`,
    password: PASSWORD,
  });
  assert.equal(r.status, 200, r.text);
  return JSON.parse(r.text).accessToken;
}

const cells = async (client, tenantId) =>
  (
    await client.query(
      `SELECT r.key, p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
        WHERE p.tenant_id = $1 AND p.module LIKE 'network\\_%' ORDER BY p.module`,
      [tenantId],
    )
  ).rows;

const EXPECTED = [
  { key: 'platform_operator', module: 'network_commission', level: 'A' },
  { key: 'platform_operator', module: 'network_disputes', level: 'A' },
  { key: 'platform_operator', module: 'network_review', level: 'R' },
];

test('a fresh platform tenant gets the operator and vendor roles and their fourteen cells from the preset', async () => {
  // Operator: six (platform_impersonate, S4-PLT-03), marketplace_vendors (S4-MKT-01), support and sandbox
  // (S4-API-22), creator_kyc (S4-PAY-01), market_moderation (S4-API-19), creator_payouts (S4-PAY-03)
  // and marketplace_analytics (S4-API-18).
  // Vendor: vendor_portal.
  assert.deepEqual(id.first, { rolesCreated: 2, cellsWritten: 14 });
  const marketplace = await fresh.query(
    `SELECT r.key, p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE p.tenant_id = $1 AND p.module IN ('marketplace_vendors', 'vendor_portal') ORDER BY p.module`,
    [id.platform],
  );
  assert.deepEqual(marketplace.rows, [
    { key: 'platform_operator', module: 'marketplace_vendors', level: 'A' },
    // W since S4-MKT-02: the vendor keeps its own SKUs, KYC and orders.
    { key: 'vendor', module: 'vendor_portal', level: 'W' },
  ]);
  assert.deepEqual(await cells(fresh, id.platform), EXPECTED);
  // The fourth is not a network cell (S4-API-07): schools, plans and MRR.
  const tenants = await fresh.query(
    "SELECT p.level FROM role_permission p WHERE p.tenant_id = $1 AND p.module = 'platform_tenants'",
    [id.platform],
  );
  assert.deepEqual(tenants.rows, [{ level: 'A' }]);
  // The fifth (S4-API-03): switching a school's Claude add-on on or off.
  const addon = await fresh.query(
    "SELECT p.level FROM role_permission p WHERE p.tenant_id = $1 AND p.module = 'platform_ai_addon'",
    [id.platform],
  );
  assert.deepEqual(addon.rows, [{ level: 'A' }]);
  // The sixth (S4-PLT-03): acting as one user of a school.
  const impersonate = await fresh.query(
    "SELECT p.level FROM role_permission p WHERE p.tenant_id = $1 AND p.module = 'platform_impersonate'",
    [id.platform],
  );
  assert.deepEqual(impersonate.rows, [{ level: 'A' }]);
});

test('its operator reaches disputes, review and commission', async () => {
  const queue = await call('operator', 'GET', 'platform/network/refunds');
  assert.equal(queue.status, 200, queue.text);
  const rates = await call('operator', 'GET', 'platform/network/commission');
  assert.equal(rates.status, 200, rates.text);
  // Past the guard: a review that does not exist is a 404, not a refusal.
  const preview = await call('operator', 'POST', `platform/network/reviews/${randomUUID()}/preview`, {});
  assert.notEqual(preview.status, 403, preview.text);
  assert.notEqual(preview.status, 401, preview.text);
});

test('deciding a dispute is in the preset (G2): a fresh operator is past the guard on approve and decline', async () => {
  // A dispute that does not exist is a 404 from the service, not a 403 from the guard.
  for (const verb of ['approve', 'decline']) {
    const decide = await call('operator', 'POST', `platform/network/refunds/${randomUUID()}/${verb}`, { note: 'Fair enough' });
    assert.equal(decide.status, 404, `${verb}: ${decide.text}`);
  }
});

test('a school admin reaches none of them, even holding the same cells in its own tenant', async () => {
  for (const [method, path] of [
    ['GET', 'platform/network/refunds'],
    ['POST', `platform/network/refunds/${randomUUID()}/approve`],
    ['POST', `platform/network/refunds/${randomUUID()}/decline`],
    ['GET', 'platform/network/commission'],
    ['POST', `platform/network/reviews/${randomUUID()}/preview`],
  ]) {
    const r = await call('head', method, path, method === 'POST' ? {} : undefined);
    assert.equal(r.status, 403, `${path}: ${r.text}`);
  }
});

test('applying it again is a no-op, and writes no second audit row', async () => {
  const before = await cells(fresh, id.platform);
  const again = await inTx(fresh, (c) => applyPlatformPreset(c, id.platform, preset));
  assert.deepEqual(again, { rolesCreated: 0, cellsWritten: 0 });
  assert.deepEqual(await cells(fresh, id.platform), before);
  const audit = await fresh.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'platform_preset.applied'",
    [id.platform],
  );
  assert.equal(audit.rows[0].n, 1);
});

test('it never overwrites a cell the platform tightened', async () => {
  await fresh.query(
    "UPDATE role_permission SET level = 'R' WHERE tenant_id = $1 AND module = 'network_commission'",
    [id.platform],
  );
  const again = await inTx(fresh, (c) => applyPlatformPreset(c, id.platform, preset));
  assert.deepEqual(again, { rolesCreated: 0, cellsWritten: 0 });
  const row = await fresh.query(
    "SELECT level FROM role_permission WHERE tenant_id = $1 AND module = 'network_commission'",
    [id.platform],
  );
  assert.equal(row.rows[0].level, 'R');
});

test('it is refused for a school, and the refusal rolls back', async () => {
  await assert.rejects(inTx(fresh, (c) => applyPlatformPreset(c, id.school, preset)), /platform tenant only/);
  const roles = await fresh.query("SELECT 1 FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.school]);
  assert.equal(roles.rowCount, 0);
});

test('migrations 0121 and 0122 granted the existing platform operator all three, and only the platform', async () => {
  assert.deepEqual(await cells(old, id.oldPlatform), EXPECTED);
  // A school role that happens to share the key holds nothing.
  assert.deepEqual(await cells(old, id.oldSchool), []);
});

test('migration 0122 raised the existing operator disputes cell to A, and left every school alone', async () => {
  // 0121 left R here; 0122 ran after it in before(). Rebuild that state, then run 0122 on its own.
  const sql = await readFile(join(MIGRATIONS, '0122_platform_operator_decides_disputes.sql'), 'utf8');
  const schoolRole = (await old.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.oldSchool])).rows[0].id;
  await old.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'network_disputes', 'R') ON CONFLICT (role_id, module) DO UPDATE SET level = 'R'",
    [id.oldSchool, schoolRole],
  );
  await old.query("UPDATE role_permission SET level = 'R' WHERE tenant_id = $1 AND module = 'network_disputes'", [id.oldPlatform]);
  await old.query(sql);
  assert.deepEqual(await cells(old, id.oldPlatform), EXPECTED);
  assert.deepEqual(await cells(old, id.oldSchool), [{ key: 'platform_operator', module: 'network_disputes', level: 'R' }]);

  // Idempotent, and a cell the platform set to something else is not raised.
  await old.query(sql);
  assert.deepEqual(await cells(old, id.oldPlatform), EXPECTED);
  await old.query("UPDATE role_permission SET level = 'W' WHERE tenant_id = $1 AND module = 'network_disputes'", [id.oldPlatform]);
  await old.query(sql);
  const kept = await old.query("SELECT level FROM role_permission WHERE tenant_id = $1 AND module = 'network_disputes'", [id.oldPlatform]);
  assert.equal(kept.rows[0].level, 'W');
  await old.query("UPDATE role_permission SET level = 'A' WHERE tenant_id = $1 AND module = 'network_disputes'", [id.oldPlatform]);
  await old.query("DELETE FROM role_permission WHERE tenant_id = $1", [id.oldSchool]);
});

test('migration 0129 granted the existing platform operator platform_tenants A, and only the platform', async () => {
  const held = (tenantId) =>
    old.query("SELECT r.key, p.level FROM role_permission p JOIN role r ON r.id = p.role_id WHERE p.tenant_id = $1 AND p.module = 'platform_tenants'", [tenantId]);
  assert.deepEqual((await held(id.oldPlatform)).rows, [{ key: 'platform_operator', level: 'A' }]);
  assert.deepEqual((await held(id.oldSchool)).rows, []);
  // The migration is idempotent and never overwrites a cell the platform tightened.
  const sql = await readFile(join(MIGRATIONS, '0129_platform_tenants_permission.sql'), 'utf8');
  await old.query("UPDATE role_permission SET level = 'R' WHERE tenant_id = $1 AND module = 'platform_tenants'", [id.oldPlatform]);
  await old.query(sql);
  assert.deepEqual((await held(id.oldPlatform)).rows, [{ key: 'platform_operator', level: 'R' }]);
  await old.query("UPDATE role_permission SET level = 'A' WHERE tenant_id = $1 AND module = 'platform_tenants'", [id.oldPlatform]);
});

test('migrations 0155 and 0185 granted the existing platform the marketplace cells, and no school', async () => {
  const held = (tenantId) =>
    old.query(
      `SELECT r.key, p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
        WHERE p.tenant_id = $1 AND p.module IN ('marketplace_vendors', 'vendor_portal') ORDER BY p.module`,
      [tenantId],
    );
  // 0155 shipped the vendor at R; 0185 (S4-MKT-02) raised the shipped R to W.
  const expected = [
    { key: 'platform_operator', module: 'marketplace_vendors', level: 'A' },
    { key: 'vendor', module: 'vendor_portal', level: 'W' },
  ];
  assert.deepEqual((await held(id.oldPlatform)).rows, expected);
  assert.deepEqual((await held(id.oldSchool)).rows, []);
  for (const file of ['0155_marketplace_permissions.sql', '0185_vendor_portal_permissions.sql']) {
    await old.query(await readFile(join(MIGRATIONS, file), 'utf8'));
    assert.deepEqual((await held(id.oldPlatform)).rows, expected, `${file} is idempotent`);
  }
  assert.deepEqual((await held(id.oldSchool)).rows, []);
});

test('migration 0121 is idempotent', async () => {
  const sql = await readFile(join(MIGRATIONS, '0121_platform_operator_network_preset.sql'), 'utf8');
  const before = await cells(old, id.oldPlatform);
  await old.query(sql);
  assert.deepEqual(await cells(old, id.oldPlatform), before);
});

test('a school-scoped session reads zero rows of the platform tenant, and the platform none of the school', async () => {
  const appClient = new pg.Client({ connectionString: urlFor(freshName, 'ai_school_app', 'ai_school_dev') });
  await appClient.connect();
  try {
    for (const [mine, theirs] of [
      [id.school, id.platform],
      [id.platform, id.school],
    ]) {
      await appClient.query('BEGIN');
      await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [mine]);
      const own = await appClient.query('SELECT count(*)::int AS n FROM role_permission WHERE tenant_id = $1', [mine]);
      const other = await appClient.query('SELECT count(*)::int AS n FROM role_permission WHERE tenant_id = $1', [theirs]);
      const roles = await appClient.query('SELECT count(*)::int AS n FROM role WHERE tenant_id = $1', [theirs]);
      await appClient.query('ROLLBACK');
      assert.equal(other.rows[0].n, 0);
      assert.equal(roles.rows[0].n, 0);
      assert.ok(own.rows[0].n >= 1);
    }
  } finally {
    await appClient.end();
  }
});

test('the preset covers every platform module the guard knows, at a level the guard can use', async () => {
  const { PLATFORM_MODULES } = await import('../dist/platform/platform-permission.js');
  assert.deepEqual([...preset.modules].sort(), Object.keys(PLATFORM_MODULES).sort());
  const held = new Set(preset.cells.map((c) => c.module));
  for (const module of Object.keys(PLATFORM_MODULES)) assert.ok(held.has(module), `${module} is held by no preset role`);
});
