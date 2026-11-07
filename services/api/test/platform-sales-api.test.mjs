import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The sales pipeline over HTTP (S4-PLT-37).
 *
 * - platform_tenants R reads, W (A) writes; a school's admin, even one who
 *   authored the cell for themselves, reaches nothing;
 * - adding, editing and moving a lead each write an audit row with it;
 * - trial names a real school, lost says why, an owner is on the platform team;
 * - the figures follow the moves.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_sales_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  for (const t of [id.platform, id.greenwood]) await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [t]);
  const person = async (tenantId, name, email, roleKey, modules) => {
    const u = (await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenantId, name, email])).rows[0].id;
    await auth.setPassword(tenantId, u, PASSWORD);
    const r = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey])).rows[0].id;
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenantId, r, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenantId, u, r]);
    return u;
  };
  id.operator = await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'Reena', 'reader@campusos.example', 'plan_reader', [['platform_tenants', 'R']]);
  id.head = await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [['platform_tenants', 'A']]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.operator = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.head = await signIn('greenwood', 'head@greenwood.example');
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
const audits = async (action) =>
  (await owner.query('SELECT summary FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at', [id.platform, action])).rows.map((r) => r.summary);

const lead = { schoolName: 'Lotus Valley School', city: 'Coimbatore', board: 'cbse', students: 900, contactName: 'Meena R', contactPhone: '+919876500000', source: 'referral' };

test('a school reaches nothing, a reader reads but cannot write', async () => {
  assert.equal((await call('GET', 'platform/leads', token.head)).status, 403, 'a school authoring the cell gets nothing');
  assert.equal((await call('POST', 'platform/leads', token.head, lead)).status, 403);
  assert.equal((await call('GET', 'platform/leads', token.reader)).status, 200);
  assert.equal((await call('POST', 'platform/leads', token.reader, lead)).status, 403);
});

test('add, edit and move a lead: each audited; trial is a school, lost says why', async () => {
  const made = await call('POST', 'platform/leads', token.operator, { ...lead, ownerId: id.operator, nextStep: 'Book a demo', nextStepOn: '2026-11-05' });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.stage, 'enquiry');
  assert.equal(made.body.ownerName, 'Gowtham');
  assert.equal(made.body.nextStepOn, '2026-11-05', 'a day stays the day it was');
  assert.equal(made.body.moves.length, 1);
  assert.match((await audits('lead.created'))[0], /Lotus Valley School, Coimbatore \(referral\)/);

  const stranger = await call('POST', 'platform/leads', token.operator, { ...lead, ownerId: id.head });
  assert.equal(stranger.status, 400, 'an owner from a school is not on the platform team');

  const edited = await call('PATCH', `platform/leads/${made.body.id}`, token.operator, { ...lead, nextStep: 'Demo on Friday', nextStepOn: '2026-11-07' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.nextStep, 'Demo on Friday');
  assert.equal(edited.body.ownerName, 'Gowtham', 'an owner left out is kept');
  assert.equal((await audits('lead.updated')).length, 1);

  const move = (body) => call('POST', `platform/leads/${made.body.id}/stage`, token.operator, body);
  assert.equal((await move({ stage: 'demo_booked' })).status, 200);
  assert.equal((await move({ stage: 'demo_booked' })).status, 400, 'already there');
  assert.equal((await move({ stage: 'trial' })).status, 400, 'a trial with no school');
  assert.equal((await move({ stage: 'trial', schoolId: randomUUID() })).status, 400, 'a school that does not exist');
  const trial = await move({ stage: 'trial', schoolId: id.greenwood, note: 'Opened for 30 days' });
  assert.equal(trial.status, 200);
  assert.equal(trial.body.schoolId, id.greenwood);
  assert.equal((await move({ stage: 'lost' })).status, 400, 'lost needs a reason');
  const lost = await move({ stage: 'lost', lostReason: 'price', note: 'Budget next year' });
  assert.equal(lost.body.lostReason, 'price');
  assert.deepEqual(lost.body.moves.map((m) => m.to), ['enquiry', 'demo_booked', 'trial', 'lost']);
  assert.deepEqual(await audits('lead.moved'), [
    'Lotus Valley School: enquiry to demo booked',
    'Lotus Valley School: demo booked to trial - Opened for 30 days',
    'Lotus Valley School: trial to lost (price) - Budget next year',
  ]);

  const pipeline = await call('GET', 'platform/leads', token.reader);
  assert.equal(pipeline.body.winRate, 0);
  assert.equal(pipeline.body.conversion.find((c) => c.stage === 'trial').reached, 1);
  assert.equal(pipeline.body.conversion.find((c) => c.stage === 'demo_done').reached, 1, 'trial implies a demo');
  assert.equal(pipeline.body.stages.find((s) => s.stage === 'lost').leads, 1);
  assert.deepEqual(pipeline.body.owners.map((o) => o.name).sort(), ['Gowtham', 'Reena']);
});
