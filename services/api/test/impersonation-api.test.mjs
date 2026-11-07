import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Acting as one user of a school (S4-PLT-03, ADR-0021).
 *
 * Almost every test is a refusal, read first: who may start it, what it
 * needs, what it may never do while it runs, and that the school - and only
 * the school - sees it, with both people on every audit row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_imp_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  await build();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
  token.principal = await signIn('greenwood', 'head@greenwood.example');
  token.riverdale = await signIn('riverdale', 'head@riverdale.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let ips = 0;
async function call(method, path, bearer, payload) {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body, text };
}

async function signIn(slug, email) {
  const r = await call('POST', 'auth/password', null, { tenantSlug: slug, email, password: PASSWORD });
  assert.equal(r.status, 200, r.text);
  return r.body.accessToken;
}

const start = (schoolId, body, bearer = token.operator) =>
  call('POST', `platform/tenants/${schoolId}/impersonate`, bearer, body);

async function build() {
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
  id.branch = await branch(id.greenwood);
  await branch(id.riverdale);

  const person = async (tenantId, name, email, roleKey, modules = [], scope = null) => {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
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
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, $4)',
      [tenantId, u.rows[0].id, r.rows[0].id, scope],
    );
    return u.rows[0].id;
  };

  id.operator = await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [
    ['platform_impersonate', 'A'],
  ]);
  // On the platform, without the cell: a salesperson does not act as a head teacher.
  id.sales = await person(id.platform, 'Asha', 'sales@campusos.example', 'billing', [['platform_tenants', 'R']]);

  id.principal = await person(id.greenwood, 'Lakshmi Raghavan', 'head@greenwood.example', 'principal', [
    ['roles_audit', 'A'],
    ['student_records', 'W'],
    ['attendance', 'W'],
    ['invoicing_payments', 'A'],
    ['fee_payments', 'W'],
    ['donations', 'A'],
    ['consent', 'W'],
  ]);
  id.parent = await person(
    id.greenwood,
    'Ravi Kumar',
    'ravi@greenwood.example',
    'parent',
    [['student_records', 'R'], ['fee_payments', 'W']],
    { own_children: true },
  );
  // A user with no role: nothing to act as.
  id.nobody = (
    await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'No Role', 'none@greenwood.example', 'active') RETURNING id`,
      [id.greenwood],
    )
  ).rows[0].id;
  await person(id.riverdale, 'R Head', 'head@riverdale.example', 'principal', [['roles_audit', 'R']]);

  id.student = (
    await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled') RETURNING id`,
      [id.greenwood, id.branch],
    )
  ).rows[0].id;
}

// ------------------------------------------------------------ who may start

test('a school user cannot start one', async () => {
  const r = await start(id.riverdale, { userId: id.principal, reason: 'Looking at another school please.' }, token.principal);
  assert.equal(r.status, 403, r.text);
});

test('a platform user without the platform_impersonate cell cannot start one', async () => {
  const r = await start(id.greenwood, { userId: id.principal, reason: 'I would like to look around here.' }, token.sales);
  assert.equal(r.status, 403, r.text);
});

test('a missing or one-word reason is refused, and nothing is written', async () => {
  assert.equal((await start(id.greenwood, { userId: id.principal })).status, 400);
  assert.equal((await start(id.greenwood, { userId: id.principal, reason: 'fix' })).status, 400);
  assert.equal((await start(id.greenwood, { userId: id.principal, reason: '         ' })).status, 400);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM impersonation_grant');
  assert.equal(rows[0].n, 0);
});

test('the time box: more than sixty minutes is refused, and the database refuses it too', async () => {
  const r = await start(id.greenwood, { userId: id.principal, reason: 'Ticket 431, attendance screen.', minutes: 61 });
  assert.equal(r.status, 400, r.text);
  await assert.rejects(
    owner.query(
      `INSERT INTO impersonation_grant (tenant_id, operator_user_id, operator_label, reason, expires_at, target_user_id, target_label)
       VALUES ($1, $2, 'Gowtham (platform)', 'Ticket 431, hand-written', now() + interval '61 minutes', $3, 'Lakshmi')`,
      [id.greenwood, id.operator, id.principal],
    ),
    /acting_as_at_most_an_hour/,
  );
});

test('impersonating a platform user is refused', async () => {
  const r = await start(id.platform, { userId: id.operator, reason: 'Acting as another operator, which must not work.' });
  assert.equal(r.status, 403, r.text);
  assert.equal(r.body.code, 'platform_user');
  // And a platform user's id named against a school is nobody there.
  const there = await start(id.greenwood, { userId: id.operator, reason: 'Acting as an operator inside a school.' });
  assert.equal(there.status, 404, there.text);
});

test('a user with no role and a user of another school are refused', async () => {
  assert.equal((await start(id.greenwood, { userId: id.nobody, reason: 'Ticket 431, the account with no role.' })).status, 422);
  const other = await start(id.riverdale, { userId: id.principal, reason: 'Greenwood’s head named at Riverdale.' });
  assert.equal(other.status, 404, other.text);
});

// ------------------------------------------------------------- the session

test('starting writes a grant and an audit event naming both people, then a token as the user', async () => {
  const r = await start(id.greenwood, {
    login: 'head@greenwood.example',
    reason: 'Head teacher says the attendance screen is empty, ticket 431.',
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.userId, id.principal);
  assert.equal(r.body.readOnly, false);
  const minutes = (Date.parse(r.body.expiresAt) - Date.now()) / 60000;
  assert.ok(minutes > 29 && minutes <= 30, `default thirty minutes, got ${minutes}`);
  token.acting = r.body.accessToken;
  id.grant = r.body.id;

  const { rows } = await owner.query(
    `SELECT actor_user_id, actor_label, impersonated_by, impersonated_by_label, reason FROM audit_event
      WHERE tenant_id = $1 AND action = 'support.acting_as_started'`,
    [id.greenwood],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, id.principal);
  assert.equal(rows[0].actor_label, 'Lakshmi Raghavan');
  assert.equal(rows[0].impersonated_by, id.operator);
  assert.match(rows[0].impersonated_by_label, /Gowtham/);
  assert.match(rows[0].reason, /ticket 431/);
});

test('/me says who is acting as whom, for the banner', async () => {
  const r = await call('GET', 'me/context', token.acting);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.user.id, id.principal);
  assert.match(r.body.actingAs.operator, /Gowtham/);
  assert.equal(r.body.actingAs.readOnly, false);
  assert.ok(r.body.actingAs.expiresAt);
  // And the principal's own session carries no banner.
  assert.equal((await call('GET', 'me/context', token.principal)).body.actingAs, null);
});

test('it reads as the user, and an ordinary write is audited with both people in the same transaction', async () => {
  const list = await call('GET', 'students', token.acting);
  assert.equal(list.status, 200, list.text);
  assert.equal(list.body.items.length, 1);

  const made = await call('POST', 'students', token.acting, {
    branchId: id.branch,
    admissionNo: 'ADM-2',
    fullName: 'Meera Iyer',
  });
  assert.equal(made.status, 201, made.text);
  const { rows } = await owner.query(
    `SELECT actor_user_id, impersonated_by, impersonated_by_label FROM audit_event
      WHERE tenant_id = $1 AND entity_id = $2`,
    [id.greenwood, made.body.id],
  );
  assert.ok(rows.length >= 1);
  for (const row of rows) {
    assert.equal(row.actor_user_id, id.principal, 'acting as Lakshmi');
    assert.equal(row.impersonated_by, id.operator, 'operator Gowtham at the keyboard');
  }
});

// ------------------------------------------------------ never while acting

const forbidden = [
  ['payout account change', 'PUT', 'settlements/account', { providerAccountRef: 'acc_attacker', accountLabel: 'x' }],
  ['payout account proposal', 'POST', 'settlements/account/proposal', { providerAccountRef: 'acc_attacker' }],
  ['a refund', 'POST', `learning/purchases/${randomUUID()}/refund`, { reason: 'Refund it.' }],
  ['a donation refund', 'POST', `donations/${randomUUID()}/refund`, { note: 'Give it back.' }],
  ['a payment', 'POST', `finance/invoices/${randomUUID()}/payments`, {}],
  ['payment reconciliation', 'POST', 'payments/reconcile', {}],
  ['AI confirm', 'PATCH', `ai/proposals/${randomUUID()}/confirm`, {}],
  ['a consent grant', 'POST', `consent/pupils/${randomUUID()}/grants`, { purpose: 'photos' }],
  ['a consent withdrawal', 'POST', `consent/pupils/${randomUUID()}/withdrawals`, { purpose: 'photos' }],
  ['changing a role', 'PUT', `roles/${randomUUID()}`, { permissions: [] }],
  ['the school’s own impersonation switch', 'PUT', 'support-sessions/policy', { allowed: true }],
];

for (const [what, method, path, payload] of forbidden) {
  test(`never while acting: ${what}`, async () => {
    const r = await call(method, path, token.acting, payload);
    assert.equal(r.status, 403, `${what}: ${r.text}`);
    assert.equal(r.body.code, 'not_while_acting_as', r.text);
  });
}

test('the money refusals left the payout account untouched', async () => {
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM payout_account WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(rows[0].n, 0);
});

test('chaining: no session can be started from inside one, here or anywhere', async () => {
  const again = await start(id.riverdale, { login: 'head@riverdale.example', reason: 'While I am in here, Riverdale too.' }, token.acting);
  assert.equal(again.status, 403, again.text);
  const open = await call('POST', `platform/schools/${id.riverdale}/open`, token.acting, { reason: 'Opening Riverdale from inside.' });
  assert.equal(open.status, 403, open.text);
});

test('a second, different session for the same operator in the same school is refused, not stacked', async () => {
  const r = await start(id.greenwood, { userId: id.parent, reason: 'Now the parent of ticket 431, too.' });
  assert.equal(r.status, 409, r.text);
});

test('asking again for the same user re-uses the grant', async () => {
  const r = await start(id.greenwood, { userId: id.principal, reason: 'Token expired, same ticket 431.' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.id, id.grant);
});

// ------------------------------------------------------------ the school sees

test('the school sees the session in its own list, with both people', async () => {
  const r = await call('GET', 'support-sessions', token.principal);
  assert.equal(r.status, 200, r.text);
  const mine = r.body.find((s) => s.id === id.grant);
  assert.ok(mine);
  assert.match(mine.operator, /Gowtham/);
  assert.equal(mine.actingAs, 'Lakshmi Raghavan');
  assert.equal(mine.live, true);
});

test('another school sees none of it', async () => {
  const r = await call('GET', 'support-sessions', token.riverdale);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, []);
  // And under row level security as Riverdale, nothing either.
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.riverdale]);
    const { rows } = await app.query('SELECT count(*)::int AS n FROM impersonation_grant');
    assert.equal(rows[0].n, 0);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
});

// ---------------------------------------------------------------- ending it

test('signing out ends it, in the school’s audit, and the token is dead on the next request', async () => {
  const out = await call('POST', 'auth/logout', token.acting);
  assert.equal(out.status, 204, out.text);
  assert.equal((await call('GET', 'students', token.acting)).status, 401);
  const { rows } = await owner.query(
    `SELECT actor_user_id, impersonated_by FROM audit_event WHERE tenant_id = $1 AND action = 'support.acting_as_ended'`,
    [id.greenwood],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, id.principal);
  assert.equal(rows[0].impersonated_by, id.operator);
});

test('an expired session is refused, though its token is still unexpired', async () => {
  const r = await start(id.greenwood, { userId: id.principal, reason: 'Ticket 432, a second look.', minutes: 5 });
  assert.equal(r.status, 201, r.text);
  assert.equal((await call('GET', 'students', r.body.accessToken)).status, 200);
  await owner.query(
    `UPDATE impersonation_grant SET started_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' WHERE id = $1`,
    [r.body.id],
  );
  assert.equal((await call('GET', 'students', r.body.accessToken)).status, 401);
  assert.equal((await call('GET', 'me/context', r.body.accessToken)).status, 401);
});

test('ending from the platform side works, and the token stops', async () => {
  const r = await start(id.greenwood, { userId: id.principal, reason: 'Ticket 433, third look.' });
  assert.equal(r.status, 201, r.text);
  const ended = await call('POST', `platform/tenants/${id.greenwood}/impersonate/end`, token.operator, { note: 'Done.' });
  assert.equal(ended.status, 200, ended.text);
  assert.equal(ended.body.ended, 1);
  assert.equal((await call('GET', 'students', r.body.accessToken)).status, 401);
});

// ------------------------------------------------------------ a family account

test('acting as a parent is read-only: reads pass, every write is refused', async () => {
  const r = await start(id.greenwood, { userId: id.parent, reason: 'Parent says the fee screen is blank, ticket 440.' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.readOnly, true);
  const parent = r.body.accessToken;
  assert.equal((await call('GET', 'me/context', parent)).body.actingAs.readOnly, true);
  assert.equal((await call('GET', 'students', parent)).status, 200);

  const pay = await call('POST', `finance/invoices/${randomUUID()}/payments`, parent, {});
  assert.equal(pay.status, 403, pay.text);
  assert.equal(pay.body.reason, 'read_only');
  const write = await call('POST', 'students', parent, { branchId: id.branch, admissionNo: 'X', fullName: 'X' });
  assert.equal(write.status, 403, write.text);
  assert.equal(write.body.reason, 'read_only');
  // Signing out is the one thing a read-only session may still send.
  assert.equal((await call('POST', 'auth/logout', parent)).status, 204);
});

// ------------------------------------------------------- the school's switch

test('a school that switches it off refuses a new session; the switch is in its own audit', async () => {
  const off = await call('PUT', 'support-sessions/policy', token.principal, { allowed: false });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.body.allowed, false);
  assert.equal((await call('GET', 'support-sessions/policy', token.principal)).body.allowed, false);

  const r = await start(id.greenwood, { userId: id.principal, reason: 'Ticket 450, after the switch.' });
  assert.equal(r.status, 403, r.text);
  assert.equal(r.body.code, 'school_refuses');

  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'support.impersonation_policy_set'`,
    [id.greenwood],
  );
  assert.equal(rows[0].n, 1);
  // Riverdale's default is untouched: allowed.
  assert.equal((await call('GET', 'support-sessions/policy', token.riverdale)).body.allowed, true);
});
