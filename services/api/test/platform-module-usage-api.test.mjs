import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Module usage per school (S4-PLT-40): actions, people and active days per
 * plug-in module from each school's own audit trail; a module held and
 * unused for 30 days flagged, one used on 20 or more days flagged daily; one
 * school's actions never counted in another's; the platform's cell only.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const dbName = `campus_os_usage_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  await migrate({ databaseUrl: ownerUrl.toString(), dir: join(REPO, 'db', 'migrations') });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  await seed();
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.operator = await signIn('platform', 'ops@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
  token.school = await signIn('greenwood', 'head@greenwood.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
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

const get = async (path, bearer) => {
  const response = await fetch(`${base}/v1/${path}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');
  const branch = async (t) =>
    (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t])).rows[0].id;
  id.platformBranch = await branch(id.platform);
  await branch(id.greenwood);
  await branch(id.riverdale);
  const person = async (tenantId, email, roleKey, modules) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'P', $2, 'active') RETURNING id",
      [tenantId, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey]);
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [
        tenantId,
        r.rows[0].id,
        module,
        level,
      ]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [
      tenantId,
      u.rows[0].id,
      r.rows[0].id,
    ]);
    return u.rows[0].id;
  };
  id.operator = await person(id.platform, 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'sales@campusos.example', 'sales', []);
  id.head = await person(id.greenwood, 'head@greenwood.example', 'principal', [['platform_tenants', 'A'], ['student_records', 'A']]);
  id.teacher = await person(id.greenwood, 'teacher@greenwood.example', 'teacher', [['attendance', 'W']]);
  id.riverHead = await person(id.riverdale, 'head@riverdale.example', 'principal', [['student_records', 'A']]);

  // Greenwood holds the School ERP and Transport (S4-API-37), with Hostel switched off (S4-API-42).
  const change = (school, product) =>
    owner.query(
      `INSERT INTO tenant_product_change (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
       VALUES ($1, $2, $3, $4, true, now() - interval '40 days', 'Signed', $5, 'Ops')`,
      [id.platform, id.platformBranch, school, product, id.operator],
    );
  await change(id.greenwood, 'school_erp');
  await change(id.greenwood, 'transport');
  await owner.query(
    `INSERT INTO tenant_module_switch (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'hostel', false, now() - interval '40 days', 'Not wanted', $4, 'Ops')`,
    [id.platform, id.platformBranch, id.greenwood, id.operator],
  );

  const event = (tenantId, actor, action, daysAgo) =>
    owner.query(
      `INSERT INTO audit_event (tenant_id, actor_user_id, actor_kind, action, entity_type, summary, occurred_at)
       VALUES ($1, $2, 'user', $3, 'x', 'seeded', now() - make_interval(days => $4) - interval '1 hour')`,
      [tenantId, actor, action, daysAgo],
    );
  // Attendance on 22 of the last 30 days by the teacher, and twice this week by the head.
  for (let d = 0; d < 22; d += 1) await event(id.greenwood, id.teacher, 'attendance.marked', d);
  await event(id.greenwood, id.head, 'attendance.corrected', 1);
  await event(id.greenwood, id.head, 'homework.set', 2);
  // Fees: three actions, all over a week ago.
  for (const d of [10, 11, 12]) await event(id.greenwood, id.head, 'payment.recorded', d);
  // Library: once, 45 days ago - outside the window, so unused.
  await event(id.greenwood, id.head, 'library.title_added', 45);
  // An action no module claims: the school's activity, but no module's.
  await event(id.greenwood, id.head, 'mystery.thing', 1);
  // Riverdale's own library use must not show up in Greenwood's.
  for (let d = 0; d < 5; d += 1) await event(id.riverdale, id.riverHead, 'library.title_added', d);
}

test('the action map names only plug-in modules', async () => {
  const { ACTION_MODULE } = await import('../dist/support/module-usage.js');
  const { PLUG_IN_MODULE_KEYS } = await import('../dist/platform/plug-in-modules.js');
  for (const [word, module] of Object.entries(ACTION_MODULE)) assert.ok(PLUG_IN_MODULE_KEYS.includes(module), `${word} -> ${module}`);
});

test('per school and module: actions, people, days; unused and daily flagged; one school never counted in another', async () => {
  const served = await get('platform/adoption/modules', token.operator);
  assert.equal(served.status, 200, JSON.stringify(served.body));
  const gw = served.body.items.find((s) => s.schoolId === id.greenwood);
  const of = (key) => gw.modules.find((m) => m.key === key);

  assert.equal(of('academics').actions, 24, '22 marks, a correction and homework');
  assert.equal(of('academics').users, 2);
  assert.equal(of('academics').weeklyUsers, 2);
  assert.equal(of('academics').activeDays, 22);
  assert.equal(of('academics').flag, 'daily');
  assert.ok(of('academics').lastUsedAt);

  assert.equal(of('accounts').actions, 3);
  assert.equal(of('accounts').weeklyUsers, 0, 'nothing this week');
  assert.equal(of('accounts').flag, null);

  assert.equal(of('library').held, true);
  assert.equal(of('library').actions, 0, '45 days ago is outside the window; Riverdale’s are Riverdale’s');
  assert.equal(of('library').flag, 'unused');

  assert.equal(of('hostel').held, false, 'switched off');
  assert.equal(of('hostel').flag, null, 'not held, so not "unused"');
  assert.equal(of('learning').held, false, 'the LMS is not held');
  assert.equal(of('transport').held, true);

  const rd = served.body.items.find((s) => s.schoolId === id.riverdale);
  assert.equal(rd.modules.find((m) => m.key === 'library').actions, 5);
  assert.equal(gw.accounts, 2);
  assert.ok(served.body.unused >= 1);
  assert.ok(served.body.daily >= 1);
  assert.match(served.body.basis, /audit trail/);
  assert.equal(served.body.items[0].schoolId, served.body.items.reduce((best, s) =>
    s.modules.filter((m) => m.flag === 'unused').length > best.modules.filter((m) => m.flag === 'unused').length ? s : best,
  ).schoolId, 'most unused first');
});

test('a school, and a platform person without the cell, are refused', async () => {
  assert.equal((await get('platform/adoption/modules', token.school)).status, 403);
  assert.equal((await get('platform/adoption/modules', token.sales)).status, 403);
  assert.equal((await get('platform/adoption/modules', null)).status, 401);
});
