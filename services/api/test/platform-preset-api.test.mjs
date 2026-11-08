import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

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
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const suffix = randomUUID().replaceAll('-', '');
const freshName = `cos_pg_fresh_${suffix}`.slice(0, 60);
const oldName = `cos_pg_old_${suffix}`.slice(0, 60);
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
  const before = await mkdtemp(join(tmpdir(), 'cos-pg-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (/^\d{4}_.*\.sql$/.test(file) && file < '0121') await copyFile(join(MIGRATIONS, file), join(before, file));
  }
  await migrate({ databaseUrl: urlFor(oldName), dir: before });
  await rm(before, { recursive: true, force: true });
  old = new pg.Client({ connectionString: urlFor(oldName) });
  await old.connect();
  id.oldPlatform = (
    await old.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await old.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Operator')", [id.oldPlatform]);
  id.oldSchool = (await old.query("INSERT INTO tenant (slug, name) VALUES ('old-school', 'Old School') RETURNING id")).rows[0].id;
  await old.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Look-alike')", [id.oldSchool]);
  // Somebody holding the operator role before 0207 split it (S4-PLT-06), and a school user holding the look-alike.
  for (const [tenantId, email] of [
    [id.oldPlatform, 'ops@old.example'],
    [id.oldSchool, 'head@old.example'],
  ]) {
    const u = await old.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Old Hand', $2, 'active') RETURNING id",
      [tenantId, email],
    );
    await old.query(
      "INSERT INTO role_grant (tenant_id, user_id, role_id) SELECT $1, $2, id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'",
      [tenantId, u.rows[0].id],
    );
    if (tenantId === id.oldPlatform) id.oldOperator = u.rows[0].id;
    else id.oldHead = u.rows[0].id;
  }
  await migrate({ databaseUrl: urlFor(oldName), dir: MIGRATIONS });

  // A deployment with no platform tenant at all: the bootstrap's path.
  await migrate({ databaseUrl: urlFor(freshName), dir: MIGRATIONS });
  fresh = new pg.Client({ connectionString: urlFor(freshName) });
  await fresh.connect();

  process.env.DATABASE_URL = urlFor(freshName, 'campus_os_app', 'campus_os_dev');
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
    await fresh.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await fresh.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  id.first = await inTx(fresh, (c) => applyPlatformPreset(c, id.platform, preset));
  id.operatorRole = (
    await fresh.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.platform])
  ).rows[0].id;
  id.operator = await person(auth, id.platform, 'ops', id.operatorRole);
  id.lmsRole = (
    await fresh.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'lms_operator'", [id.platform])
  ).rows[0].id;
  id.lms = await person(auth, id.platform, 'lms', id.lmsRole);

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
  token.lms = await signIn('platform', 'lms');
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

// The network cells are the LMS operator's since S4-PLT-06 (ADR-0025): school support holds none.
const EXPECTED = [
  { key: 'lms_operator', module: 'network_commission', level: 'A' },
  { key: 'lms_operator', module: 'network_disputes', level: 'A' },
  { key: 'lms_operator', module: 'network_review', level: 'A' },
];

const LMS_CELLS = [
  'creator_kyc',
  'creator_payouts',
  'market_moderation',
  'marketplace_analytics',
  'network_commission',
  'network_disputes',
  'network_review',
  'white_label',
];

const held = async (client, tenantId, roleKey) =>
  (
    await client.query(
      `SELECT p.module FROM role_permission p JOIN role r ON r.id = p.role_id
        WHERE p.tenant_id = $1 AND r.key = $2 ORDER BY p.module`,
      [tenantId, roleKey],
    )
  ).rows.map((r) => r.module);

test('a fresh platform tenant gets the operator, LMS operator, careers operator and vendor roles and their sixteen cells from the preset', async () => {
  // Operator, school support: platform_tenants, platform_ai_addon, marketplace_vendors (S4-MKT-01),
  // platform_impersonate (S4-PLT-03), support and sandbox (S4-API-22).
  // LMS operator (S4-PLT-06): the Learn marketplace cells, white_label among them (S4-PUB-24). Vendor: vendor_portal.
  // Careers operator (S4-API-54): careers_moderation alone.
  assert.deepEqual(id.first, { rolesCreated: 4, cellsWritten: 16 });
  assert.deepEqual(await held(fresh, id.platform, 'lms_operator'), LMS_CELLS);
  assert.deepEqual(await held(fresh, id.platform, 'careers_operator'), ['careers_moderation']);
  assert.deepEqual(await held(fresh, id.platform, 'platform_operator'), [
    'marketplace_vendors',
    'platform_ai_addon',
    'platform_impersonate',
    'platform_sandbox',
    'platform_support',
    'platform_tenants',
  ]);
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

test('its LMS operator reaches disputes, review and commission', async () => {
  const queue = await call('lms', 'GET', 'platform/network/refunds');
  assert.equal(queue.status, 200, queue.text);
  const rates = await call('lms', 'GET', 'platform/network/commission');
  assert.equal(rates.status, 200, rates.text);
  const reviews = await call('lms', 'GET', 'platform/network/reviews');
  assert.equal(reviews.status, 200, reviews.text);
  // Past the guard: a review that does not exist is a 404, not a refusal.
  const preview = await call('lms', 'POST', `platform/network/reviews/${randomUUID()}/preview`, {});
  assert.notEqual(preview.status, 403, preview.text);
  assert.notEqual(preview.status, 401, preview.text);
  for (const verb of ['approve', 'reject']) {
    const decide = await call('lms', 'POST', `platform/network/reviews/${randomUUID()}/${verb}`, { note: 'Checked' });
    assert.notEqual(decide.status, 403, `${verb}: ${decide.text}`);
    assert.notEqual(decide.status, 401, `${verb}: ${decide.text}`);
  }
});

test('deciding a dispute is in the preset (G2): a fresh LMS operator is past the guard on approve and decline', async () => {
  // A dispute that does not exist is a 404 from the service, not a 403 from the guard.
  for (const verb of ['approve', 'decline']) {
    const decide = await call('lms', 'POST', `platform/network/refunds/${randomUUID()}/${verb}`, { note: 'Fair enough' });
    assert.equal(decide.status, 404, `${verb}: ${decide.text}`);
  }
});

test('school support (the operator) reaches no Learn marketplace queue, and the LMS operator no school', async () => {
  for (const [method, path] of [
    ['GET', 'platform/network/refunds'],
    ['GET', 'platform/network/commission'],
    ['GET', 'platform/network/reviews'],
    ['POST', `platform/network/reviews/${randomUUID()}/approve`],
    ['POST', `platform/network/reviews/${randomUUID()}/preview`],
  ]) {
    const r = await call('operator', method, path, method === 'POST' ? { note: 'x' } : undefined);
    assert.equal(r.status, 403, `operator ${path}: ${r.text}`);
  }
  const schools = await call('operator', 'GET', 'platform/tenants');
  assert.equal(schools.status, 200, schools.text);
  const refused = await call('lms', 'GET', 'platform/tenants');
  assert.equal(refused.status, 403, refused.text);
});

test('a school admin reaches none of them, even holding the same cells in its own tenant', async () => {
  for (const [method, path] of [
    ['GET', 'platform/network/refunds'],
    ['POST', `platform/network/refunds/${randomUUID()}/approve`],
    ['POST', `platform/network/refunds/${randomUUID()}/decline`],
    ['GET', 'platform/network/commission'],
    ['GET', 'platform/network/reviews'],
    ['POST', `platform/network/reviews/${randomUUID()}/approve`],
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

test('migrations 0121 and 0122 granted the existing platform the three, which 0207 moved to the LMS operator', async () => {
  assert.deepEqual(await cells(old, id.oldPlatform), EXPECTED);
  // A school role that happens to share the key holds nothing.
  assert.deepEqual(await cells(old, id.oldSchool), []);
});

test('migration 0207 split the operator: the Learn marketplace cells moved, and its holders kept them, audited', async () => {
  assert.deepEqual(await held(old, id.oldPlatform, 'lms_operator'), LMS_CELLS);
  for (const module of await held(old, id.oldPlatform, 'platform_operator')) {
    assert.ok(!LMS_CELLS.includes(module), `${module} stayed with the operator`);
  }
  // The person who held the operator role holds both now, so nobody lost a screen.
  const roles = await old.query(
    'SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1 ORDER BY r.key',
    [id.oldOperator],
  );
  // And, as an LMS operator reaching careers oversight through market_moderation, the careers operator
  // since 0270 (S4-API-54), audited once.
  assert.deepEqual(
    roles.rows.map((r) => r.key),
    ['careers_operator', 'lms_operator', 'platform_operator'],
  );
  assert.deepEqual(await held(old, id.oldPlatform, 'careers_operator'), ['careers_moderation']);
  const moved = await old.query(
    "SELECT action, entity_id FROM audit_event WHERE tenant_id = $1 AND actor_label = 'Migration 0270 (S4-API-54)'",
    [id.oldPlatform],
  );
  assert.deepEqual(moved.rows, [{ action: 'role_grant.created', entity_id: id.oldOperator }]);
  assert.equal((await old.query("SELECT 1 FROM role WHERE tenant_id = $1 AND key = 'careers_operator'", [id.oldSchool])).rowCount, 0);
  const audit = await old.query(
    "SELECT action, entity_id FROM audit_event WHERE tenant_id = $1 AND actor_label = 'Migration 0207 (S4-PLT-06)' ORDER BY action",
    [id.oldPlatform],
  );
  assert.deepEqual(
    audit.rows.map((r) => r.action),
    ['role_grant.created', 'role_permission.revoked'],
  );
  assert.equal(audit.rows[0].entity_id, id.oldOperator);
  // A school's look-alike role and its holder are untouched: no LMS role, no grant, no audit.
  assert.equal((await old.query("SELECT 1 FROM role WHERE tenant_id = $1 AND key = 'lms_operator'", [id.oldSchool])).rowCount, 0);
  assert.equal((await old.query('SELECT 1 FROM role_grant WHERE user_id = $1', [id.oldHead])).rowCount, 1);
  assert.equal(
    (await old.query("SELECT 1 FROM audit_event WHERE tenant_id = $1 AND actor_label LIKE 'Migration 0207%'", [id.oldSchool]))
      .rowCount,
    0,
  );
});

test('migration 0122 raised the existing operator disputes cell to A, and left every school alone', async () => {
  // 0121 left R on the operator; 0122 ran after it in before(), and 0207 later moved the cell to the LMS
  // operator. Rebuild the operator's R, then run 0122 on its own.
  const sql = await readFile(join(MIGRATIONS, '0122_platform_operator_decides_disputes.sql'), 'utf8');
  const operatorRole = (await old.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.oldPlatform])).rows[0].id;
  const schoolRole = (await old.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.oldSchool])).rows[0].id;
  for (const [tenantId, roleId] of [
    [id.oldPlatform, operatorRole],
    [id.oldSchool, schoolRole],
  ]) {
    await old.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'network_disputes', 'R') ON CONFLICT (role_id, module) DO UPDATE SET level = 'R'",
      [tenantId, roleId],
    );
  }
  const operatorLevel = async () =>
    (await old.query("SELECT level FROM role_permission WHERE role_id = $1 AND module = 'network_disputes'", [operatorRole])).rows[0].level;
  await old.query(sql);
  assert.equal(await operatorLevel(), 'A');
  assert.deepEqual(await cells(old, id.oldSchool), [{ key: 'platform_operator', module: 'network_disputes', level: 'R' }]);

  // Idempotent, and a cell the platform set to something else is not raised.
  await old.query(sql);
  assert.equal(await operatorLevel(), 'A');
  await old.query("UPDATE role_permission SET level = 'W' WHERE role_id = $1 AND module = 'network_disputes'", [operatorRole]);
  await old.query(sql);
  assert.equal(await operatorLevel(), 'W');
  await old.query("DELETE FROM role_permission WHERE role_id = $1 AND module = 'network_disputes'", [operatorRole]);
  await old.query('DELETE FROM role_permission WHERE tenant_id = $1', [id.oldSchool]);
  assert.deepEqual(await cells(old, id.oldPlatform), EXPECTED);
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
  // Run again it grants the operator its three once more (0207 had moved them); a second run adds nothing.
  const sql = await readFile(join(MIGRATIONS, '0121_platform_operator_network_preset.sql'), 'utf8');
  await old.query(sql);
  const once = await cells(old, id.oldPlatform);
  await old.query(sql);
  assert.deepEqual(await cells(old, id.oldPlatform), once);
  await old.query(
    "DELETE FROM role_permission p USING role r WHERE p.role_id = r.id AND r.tenant_id = $1 AND r.key = 'platform_operator' AND p.module IN ('network_review', 'network_disputes', 'network_commission')",
    [id.oldPlatform],
  );
});

test('a school-scoped session reads zero rows of the platform tenant, and the platform none of the school', async () => {
  const appClient = new pg.Client({ connectionString: urlFor(freshName, 'campus_os_app', 'campus_os_dev') });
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
