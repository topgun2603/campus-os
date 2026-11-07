import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * NPS over HTTP (S4-PLT-41).
 *
 * - the console asks whoever holds `support` W, the parent app whoever is a
 *   guardian; nobody else, and nobody twice in a quarter ("not now" counts);
 * - each answer is audited in the school's trail;
 * - the platform reads scores and comments, and a name and phone only where
 *   the person agreed; a school reads none of the platform's view, and its
 *   own rows only.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_nps_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';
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

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'AI School', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');
  for (const t of [id.platform, id.greenwood, id.riverdale]) {
    id[`${t}-branch`] = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t])).rows[0].id;
  }
  const person = async (tenantId, name, email, phone, roleKey, modules) => {
    const u = (
      await owner.query("INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id", [tenantId, name, email, phone])
    ).rows[0].id;
    await auth.setPassword(tenantId, u, PASSWORD);
    const r = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) ON CONFLICT (tenant_id, key) DO UPDATE SET name = excluded.name RETURNING id', [tenantId, roleKey])).rows[0].id;
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL) ON CONFLICT DO NOTHING', [tenantId, r, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenantId, u, r]);
    return u;
  };
  await person(id.platform, 'Gowtham', 'ops@aischool.example', null, 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.greenwood, 'Anita Head', 'head@greenwood.example', '+919800000001', 'principal', [['support', 'W'], ['student_records', 'A']]);
  await person(id.greenwood, 'Tara Teacher', 'teacher@greenwood.example', '+919800000002', 'teacher', [['student_records', 'R']]);
  id.parent = await person(id.greenwood, 'Meena Parent', 'meena@greenwood.example', '+919800000003', 'parent', []);
  await person(id.greenwood, 'Ravi Parent', 'ravi@greenwood.example', '+919800000004', 'parent', []);
  await person(id.riverdale, 'Other Head', 'head@riverdale.example', '+919800000009', 'principal', [['support', 'W'], ['platform_tenants', 'A']]);
  const student = (await owner.query("INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status) VALUES ($1, $2, 'A-1', 'Kavin', 'enrolled') RETURNING id", [id.greenwood, id[`${id.greenwood}-branch`]])).rows[0].id;
  const ravi = (await owner.query("SELECT id FROM app_user WHERE email = 'ravi@greenwood.example'")).rows[0].id;
  for (const [u, primary] of [[id.parent, true], [ravi, false]]) {
    await owner.query("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary) VALUES ($1, $2, $3, 'mother', $4)", [id.greenwood, student, u, primary]);
  }

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.operator = await signIn('platform', 'ops@aischool.example');
  token.head = await signIn('greenwood', 'head@greenwood.example');
  token.teacher = await signIn('greenwood', 'teacher@greenwood.example');
  token.parent = await signIn('greenwood', 'meena@greenwood.example');
  token.ravi = await signIn('greenwood', 'ravi@greenwood.example');
  token.otherHead = await signIn('riverdale', 'head@riverdale.example');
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

const call = async (method, path, bearer, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${bearer}`, ...(payload ? { 'content-type': 'application/json' } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

test('who is asked: support W in the console, a guardian in the parent app, nobody else', async () => {
  assert.equal((await call('GET', 'me/nps?app=console', token.head)).body.ask, true);
  assert.equal((await call('GET', 'me/nps?app=console', token.teacher)).body.ask, false, 'no support cell');
  assert.equal((await call('GET', 'me/nps?app=parent', token.teacher)).body.ask, false, 'not a guardian');
  assert.equal((await call('GET', 'me/nps?app=parent', token.parent)).body.ask, true);
  assert.equal((await call('GET', 'me/nps?app=console', token.parent)).body.ask, false);
  assert.equal((await call('POST', 'me/nps', token.teacher, { app: 'console', score: 2 })).status, 403);
  assert.equal((await call('GET', 'me/nps?app=elsewhere', token.head)).status, 400);
});

test('answering: once a quarter, "not now" counts, a comment needs a score, audited', async () => {
  assert.equal((await call('POST', 'me/nps', token.head, { app: 'console', comment: 'no score' })).status, 400);
  const answered = await call('POST', 'me/nps', token.head, { app: 'console', score: 9, comment: 'Saves us hours' });
  assert.equal(answered.status, 200, JSON.stringify(answered.body));
  assert.equal((await call('GET', 'me/nps?app=console', token.head)).body.ask, false);
  assert.equal((await call('POST', 'me/nps', token.head, { app: 'console', score: 10 })).status, 409, 'not twice');

  assert.equal((await call('POST', 'me/nps', token.ravi, { app: 'parent' })).status, 200, 'not now');
  assert.equal((await call('GET', 'me/nps?app=parent', token.ravi)).body.ask, false, 'not asked again this quarter');

  const parent = await call('POST', 'me/nps', token.parent, { app: 'parent', score: 3, comment: 'Fees page is confusing', mayContact: true });
  assert.equal(parent.status, 200);
  const trail = (await owner.query("SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'nps.%' ORDER BY occurred_at", [id.greenwood])).rows.map((r) => r.action);
  assert.deepEqual(trail, ['nps.answered', 'nps.dismissed', 'nps.answered']);
});

test('the platform sees scores and comments, and a name only by consent; schools see nothing of it', async () => {
  await call('POST', 'me/nps', token.otherHead, { app: 'console', score: 6, comment: 'Reports are slow' });
  const o = await call('GET', 'platform/nps', token.operator);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.all.responses, 3, 'a "not now" is not a response');
  assert.equal(o.body.parents.nps, -100);
  assert.equal(o.body.staff.responses, 2);
  assert.deepEqual(o.body.schools.map((s) => s.schoolName), ['Riverdale High', 'Greenwood Public'], 'lowest NPS first');
  const meena = o.body.detractors.find((d) => d.comment === 'Fees page is confusing');
  assert.equal(meena.contactName, 'Meena Parent');
  assert.equal(meena.contactPhone, '+919800000003');
  const other = o.body.detractors.find((d) => d.comment === 'Reports are slow');
  assert.equal(other.contactName, null, 'no consent, no name');
  assert.ok(!JSON.stringify(o.body).includes(id.parent), 'never a user id');

  assert.equal((await call('GET', 'platform/nps', token.otherHead)).status, 403, 'a school holding the cell gets nothing');
  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.riverdale]);
    assert.equal((await appDb.query('SELECT * FROM nps_response')).rows.length, 1, 'its own row only');
    assert.equal((await appDb.query('SELECT * FROM app_platform_nps(now() - interval \'1 year\')')).rows.length, 0, 'the platform view is empty to a school');
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});
