import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_series_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let school;
let rival;
const token = {};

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

  school = await buildSchool('gst-school', 'gst.example');
  rival = await buildSchool('rival-gst', 'rival-gst.example');


  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'annexFinance', 'reader', 'teacher']) {
    token[who] = await signIn('gst-school', `${who.toLowerCase()}@gst.example`);
  }
  token.rival = await signIn('rival-gst', 'principal@rival-gst.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (who, method, path, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, 'GET', path);

const events = async (tenantId, action) =>
  (
    await owner.query(
      `SELECT action, entity_id, branch_id, actor_user_id, summary, before, after
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [tenantId, action],
    )
  ).rows;

async function buildSchool(slug, domain) {
  const tenantId = (
    await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])
  ).rows[0].id;
  const campus = async (code) =>
    (
      await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [
        tenantId,
        code,
      ])
    ).rows[0].id;
  const main = await campus('MAIN');
  const annex = await campus('ANNEX');

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const people = {};
  for (const key of ['principal', 'annexFinance', 'reader', 'teacher']) {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people[key] = rows[0].id;
  }

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const finance = await role('finance', [['invoicing_payments', 'A']]);
  const accounts = await role('accounts', [['invoicing_payments', 'R']]);
  const teacher = await role('class_teacher', [['student_records', 'R']]);
  const grant = (userId, roleId, branchId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branchId],
    );
  await grant(people.principal, finance, null);
  // Finance for the annex only: A, but on one campus.
  await grant(people.annexFinance, finance, annex);
  await grant(people.reader, accounts, null);
  await grant(people.teacher, teacher, null);

  return { tenantId, main, annex, people };
}


const post = (who, path, body) => call(who, 'POST', path, body);

const series = (branchId, over = {}) => ({
  branchId,
  supply: 'taxable',
  financialYear: '2026-27',
  prefix: 'inv',
  width: 5,
  ...over,
});

const count = async (tenantId) =>
  (await owner.query('SELECT count(*)::int AS n FROM invoice_series WHERE tenant_id = $1', [tenantId])).rows[0].n;

test('a school with no series lists none; a role without the module is refused', async () => {
  const { status, body } = await get('principal', 'settings/invoice-series');
  assert.equal(status, 200);
  assert.deepEqual(body.items, []);
  assert.equal((await get('teacher', 'settings/invoice-series')).status, 403);
  assert.equal((await post('teacher', 'settings/invoice-series', series(school.main))).status, 403);
  assert.equal((await get(null, 'settings/invoice-series')).status, 401);
});

test('R reads but cannot create', async () => {
  assert.equal((await get('reader', 'settings/invoice-series')).status, 200);
  const refused = await post('reader', 'settings/invoice-series', series(school.main));
  assert.equal(refused.status, 403);
  assert.equal(await count(school.tenantId), 0);
});

test('a series is created, audited in the same transaction, and previews its first number', async () => {
  const { status, body } = await post('principal', 'settings/invoice-series', series(school.main));
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.prefix, 'INV', 'case is forgiven');
  assert.equal(body.nextNumber, 1);
  assert.equal(body.nextInvoiceNumber, 'INV/2627/00001');
  assert.equal(body.branchCode, 'MAIN');

  const [event] = await events(school.tenantId, 'invoice_series.created');
  assert.ok(event);
  assert.equal(event.entity_id, body.id);
  assert.equal(event.branch_id, school.main);
  assert.equal(event.actor_user_id, school.people.principal);
  assert.deepEqual(event.after, { supply: 'taxable', financialYear: '2026-27', prefix: 'INV', width: 5 });

  const exempt = await post(
    'principal',
    'settings/invoice-series',
    series(school.main, { supply: 'exempt', prefix: 'EX' }),
  );
  assert.equal(exempt.status, 201, JSON.stringify(exempt.body));
  const listed = await get('principal', 'settings/invoice-series');
  assert.deepEqual(listed.body.items.map((s) => s.supply).sort(), ['exempt', 'taxable']);
});

test('the number the series hands out is the number it previewed, then the next', async () => {
  const { rows } = await owner.query(
    `SELECT id FROM invoice_series WHERE tenant_id = $1 AND supply = 'taxable'`,
    [school.tenantId],
  );
  const first = await owner.query('SELECT * FROM invoice_next_number($1)', [rows[0].id]);
  assert.equal(first.rows[0].number, 'INV/2627/00001');
  const listed = await get('principal', 'settings/invoice-series');
  const taxable = listed.body.items.find((s) => s.supply === 'taxable');
  assert.equal(taxable.nextInvoiceNumber, 'INV/2627/00002');
});

test('a second series for the same campus, supply and year is a 409 and changes nothing', async () => {
  const before = (await events(school.tenantId, 'invoice_series.created')).length;
  const again = await post(
    'principal',
    'settings/invoice-series',
    series(school.main, { prefix: 'ZZ', width: 3 }),
  );
  assert.equal(again.status, 409, JSON.stringify(again.body));
  assert.equal((await events(school.tenantId, 'invoice_series.created')).length, before);
  const listed = await get('principal', 'settings/invoice-series');
  assert.equal(listed.body.items.find((s) => s.supply === 'taxable').prefix, 'INV');
});

test('twelve concurrent creates of one series make exactly one', async () => {
  const results = await Promise.all(
    Array.from({ length: 12 }, () =>
      post('principal', 'settings/invoice-series', series(school.main, { financialYear: '2027-28' })),
    ),
  );
  const statuses = results.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 201).length, 1, JSON.stringify(statuses));
  assert.equal(statuses.filter((s) => s === 409).length, 11, JSON.stringify(statuses));
  const { rows } = await owner.query(
    `SELECT 1 FROM invoice_series WHERE tenant_id = $1 AND financial_year = '2027-28'`,
    [school.tenantId],
  );
  assert.equal(rows.length, 1);
  const audited = (await events(school.tenantId, 'invoice_series.created')).filter(
    (e) => e.after.financialYear === '2027-28',
  );
  assert.equal(audited.length, 1);
});

test('concurrent invoices from a created series are numbered without a gap or a repeat', async () => {
  const { rows } = await owner.query(
    `SELECT id FROM invoice_series WHERE tenant_id = $1 AND supply = 'exempt'`,
    [school.tenantId],
  );
  const id = rows[0].id;
  const clients = await Promise.all(
    Array.from({ length: 8 }, async () => {
      const c = new pg.Client({ connectionString: ownerUrl.toString() });
      await c.connect();
      return c;
    }),
  );
  try {
    const numbers = await Promise.all(
      clients.map(async (c) => {
        await c.query('BEGIN');
        const r = await c.query('SELECT * FROM invoice_next_number($1)', [id]);
        await c.query('COMMIT');
        return r.rows[0].serial;
      }),
    );
    assert.deepEqual(
      numbers.toSorted((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8],
    );
  } finally {
    await Promise.all(clients.map((c) => c.end()));
  }
});

test('malformed series are refused with the reason, and nothing is recorded or audited', async () => {
  const before = (await events(school.tenantId, 'invoice_series.created')).length;
  const rows = await count(school.tenantId);
  const refused = async (over, pattern, status = 422) => {
    const r = await post(
      'principal',
      'settings/invoice-series',
      series(school.main, { financialYear: '2030-31', ...over }),
    );
    assert.equal(r.status, status, JSON.stringify(r.body));
    if (pattern) assert.match(r.body.message, pattern);
  };
  await refused({ prefix: 'TOOLONG' }, /prefix/);
  await refused({ prefix: 'A/B' }, /prefix/);
  await refused({ prefix: '-X' }, /prefix/);
  await refused({ financialYear: '2026-28' }, /financial year/);
  await refused({ financialYear: '2026' }, /financial year/);
  await refused({ prefix: 'ABCDE', width: 6 }, /17 characters/);
  await refused({ width: 0 }, null, 400);
  await refused({ width: 10 }, null, 400);
  await refused({ supply: 'free' }, null, 400);
  assert.equal((await events(school.tenantId, 'invoice_series.created')).length, before);
  assert.equal(await count(school.tenantId), rows);

  // Exactly sixteen is allowed.
  const ok = await post(
    'principal',
    'settings/invoice-series',
    series(school.main, { financialYear: '2030-31', prefix: 'ABCDE', width: 5 }),
  );
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.nextInvoiceNumber.length, 16);
});

test('finance for one campus creates and reads that campus only', async () => {
  const other = await post(
    'annexFinance',
    'settings/invoice-series',
    series(school.main, { financialYear: '2031-32' }),
  );
  assert.equal(other.status, 403);
  const own = await post('annexFinance', 'settings/invoice-series', series(school.annex));
  assert.equal(own.status, 201, JSON.stringify(own.body));
  const listed = await get('annexFinance', 'settings/invoice-series');
  assert.ok(listed.body.items.length >= 1);
  assert.ok(listed.body.items.every((s) => s.branchCode === 'ANNEX'));
});

test('another school sees none of it and cannot create a series on a campus that is not theirs', async () => {
  const theirs = await get('rival', 'settings/invoice-series');
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.items, [], 'cross-tenant read returns zero rows');

  const before = await count(school.tenantId);
  const reach = await post(
    'rival',
    'settings/invoice-series',
    series(school.main, { financialYear: '2040-41' }),
  );
  assert.equal(reach.status, 404);
  assert.equal(await count(school.tenantId), before);
  assert.equal((await events(rival.tenantId, 'invoice_series.created')).length, 0);

  const mine = await post('rival', 'settings/invoice-series', series(rival.main));
  assert.equal(mine.status, 201, JSON.stringify(mine.body));
  assert.equal((await get('rival', 'settings/invoice-series')).body.items.length, 1);
  const principal = await get('principal', 'settings/invoice-series');
  assert.ok(principal.body.items.every((s) => s.id !== mine.body.id));
});
