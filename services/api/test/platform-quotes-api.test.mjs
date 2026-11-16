import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Quotes (S4-PLT-36): products, optional modules and a student count priced
 * at the list prices of the day, GST beside it, numbered per year, valid
 * until a date, for a lead or a school; the lines keep the prices quoted;
 * audited; insert-only; a school reads none of it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const dbName = `campus_os_quotes_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  await migrate({ databaseUrl: ownerUrl.toString(), dir: join(REPO, 'db', 'migrations') });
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
  token.school = await signIn('greenwood', 'head@greenwood.example');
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
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(payload ? { 'content-type': 'application/json' } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, b) => call('GET', p, b);
const post = (p, b, payload) => call('POST', p, b, payload);
const put = (p, b, payload) => call('PUT', p, b, payload);

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  const branch = async (t) =>
    (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t])).rows[0].id;
  id.platformBranch = await branch(id.platform);
  await branch(id.greenwood);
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
  };
  await person(id.platform, 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'reader@campusos.example', 'reader', [['platform_tenants', 'R']]);
  await person(id.greenwood, 'head@greenwood.example', 'principal', [['platform_tenants', 'A'], ['student_records', 'A']]);
  id.lead = (
    await owner.query(
      `INSERT INTO platform_lead (tenant_id, branch_id, school_name, source, created_by)
       VALUES ($1, $2, 'Lotus Valley School', 'referral', 'seed') RETURNING id`,
      [id.platform, id.platformBranch],
    )
  ).rows[0].id;
}

const quote = (over = {}) => ({ products: ['school_erp', 'transport'], modules: ['library', 'hostel'], students: 400, ...over });

test('the price: bases plus add-ons per student, times students, a year of months, GST at 18%', async () => {
  const { priceQuote } = await import('../dist/platform/quotes.js');
  const priced = priceQuote(
    ['school_erp', 'transport'],
    ['library'],
    400,
    new Map([['school_erp', 10_000], ['transport', 5_000]]),
    new Map([['library', 1_000]]),
  );
  assert.equal(priced.perStudentMonthPaise, 16_000);
  assert.equal(priced.monthlyPaise, 6_400_000);
  assert.equal(priced.monthlyGstPaise, 1_152_000);
  assert.equal(priced.yearlyPaise, 76_800_000);
  assert.equal(priced.yearlyGstPaise, 13_824_000);
  assert.deepEqual(priced.lines.map((l) => l.key), ['school_erp', 'transport', 'library']);
});

test('a quote for a lead: priced at the day’s list prices, numbered, valid thirty days, audited', async () => {
  assert.equal((await put('platform/products/school_erp/price', token.operator, { perStudentMonthPaise: 10_000 })).status, 200);
  assert.equal((await put('platform/products/transport/price', token.operator, { perStudentMonthPaise: 5_000 })).status, 200);
  assert.equal((await put('platform/modules/library/price', token.operator, { perStudentMonthPaise: 1_000 })).status, 200);

  const made = await post('platform/quotes', token.operator, quote({ leadId: id.lead, language: 'hi', note: 'Diwali offer' }));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const year = new Date().getFullYear();
  assert.equal(made.body.number, `Q-${year}-0001`);
  assert.equal(made.body.recipientName, 'Lotus Valley School');
  assert.equal(made.body.language, 'hi');
  // Hostel has no price yet: on the quote at nothing, not guessed.
  assert.equal(made.body.perStudentMonthPaise, 16_000);
  assert.equal(made.body.monthlyPaise, 6_400_000);
  assert.equal(made.body.monthlyGstPaise, 1_152_000);
  assert.equal(made.body.yearlyPaise, 76_800_000);
  assert.equal(made.body.expired, false);
  const days = (Date.parse(made.body.validUntil) - Date.parse(new Date().toISOString().slice(0, 10))) / 86_400_000;
  assert.ok(days >= 29 && days <= 31, String(days));

  const second = await post('platform/quotes', token.operator, quote({ schoolId: id.greenwood, validUntil: '2099-01-31' }));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.number, `Q-${year}-0002`);
  assert.equal(second.body.recipientName, 'Greenwood Public');

  const { rows } = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'quote.created' AND tenant_id = $1", [
    id.platform,
  ]);
  assert.equal(rows[0].n, 2);
});

test('a quote prints in Tamil too', async () => {
  const made = await post('platform/quotes', token.operator, quote({ leadId: id.lead, language: 'ta' }));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.language, 'ta');
  assert.equal((await get(`platform/quotes/${made.body.id}`, token.reader)).body.language, 'ta');
});

test('a quote keeps the prices it was made at', async () => {
  const before = (await get('platform/quotes', token.reader)).body.items.at(-1);
  assert.equal((await put('platform/products/school_erp/price', token.operator, { perStudentMonthPaise: 99_000 })).status, 200);
  const after = (await get(`platform/quotes/${before.id}`, token.reader)).body;
  assert.equal(after.perStudentMonthPaise, 16_000);
  assert.equal(after.lines.find((l) => l.key === 'school_erp').perStudentMonthPaise, 10_000);
});

test('refused: neither or both recipients, a core module, a module outside the products, a past date, a stranger', async () => {
  assert.equal((await post('platform/quotes', token.operator, quote())).status, 422);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, schoolId: id.greenwood }))).status, 422);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, modules: ['academics'] }))).status, 422);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, products: ['lms'], modules: ['library'] }))).status, 422);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, validUntil: '2020-01-01' }))).status, 422);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: randomUUID() }))).status, 404);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, language: 'fr' }))).status, 400);
  assert.equal((await post('platform/quotes', token.operator, quote({ schoolId: id.platform }))).status, 404);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, products: [] }))).status, 400);
  assert.equal((await post('platform/quotes', token.operator, quote({ leadId: id.lead, students: 0 }))).status, 400);
  assert.equal((await post('platform/quotes', token.reader, quote({ leadId: id.lead }))).status, 403, 'R reads, W writes');
  assert.equal((await get(`platform/quotes/${randomUUID()}`, token.reader)).status, 404);
});

test('a school reaches none of it and reads zero rows; quotes are insert-only', async () => {
  assert.equal((await get('platform/quotes', token.school)).status, 403);
  assert.equal((await post('platform/quotes', token.school, quote({ schoolId: id.greenwood }))).status, 403);
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    const { rows } = await appDb.query('SELECT count(*)::int AS n FROM platform_quote');
    assert.equal(rows[0].n, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
  for (const sql of ["UPDATE platform_quote SET note = 'edited'", 'DELETE FROM platform_quote']) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
      await assert.rejects(appDb.query(sql), /permission denied/);
    } finally {
      await appDb.query('ROLLBACK');
    }
  }
});
