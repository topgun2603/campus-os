import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Approvals over HTTP.
 *
 * The table's invariants are S2-DAT-06's and are tested there. What this
 * item adds, and therefore what is worth testing here, is that the
 * permission is taken from the row rather than from a decorator: A on
 * invoicing_payments decides a fee waiver and decides nothing else. A guard
 * cannot do that, so the check is in the service, and a test that only
 * proved "A can decide" would pass with the wrong module entirely.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_appr_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['clerk', 'accountant', 'head', 'hod', 'reader', 'outsider', 'annexe']) {
    token[who] = await signIn(`${who}@approve.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'approve-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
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
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b);

/**
 * Five people, and the point of each is a different shape of permission.
 *
 *   clerk       W on invoicing_payments  - may ask, may not decide
 *   accountant  A on invoicing_payments  - may decide money
 *   head        A on staff_hr_payroll    - may decide payroll, not money
 *   hod         R on invoicing_payments  - may watch only
 *   outsider    nothing at all
 *   annexe      A on invoicing_payments, granted at the annexe campus only
 */
async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('approve-school', 'Greenwood Public School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const main = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Anna Nagar Campus') RETURNING id",
    [id.tenant],
  );
  id.branch = main.rows[0].id;

  const annexe = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'ANNX', 'Perungudi Annexe') RETURNING id",
    [id.tenant],
  );
  id.annexe = annexe.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, key, `${key}@approve.example`, 'active'],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
        [id.tenant, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };

  const grant = (userId, roleId, branchId = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, userId, roleId, branchId],
    );

  const roles = {
    clerk: await role('clerk', [['invoicing_payments', 'W']]),
    accountant: await role('accountant', [['invoicing_payments', 'A']]),
    head: await role('head', [['staff_hr_payroll', 'A']]),
    hod: await role('hod', [['invoicing_payments', 'R']]),
    reader: await role('reader', [['student_records', 'R']]),
  };

  const people = {};
  for (const key of ['clerk', 'accountant', 'head', 'hod', 'reader', 'outsider', 'annexe']) {
    people[key] = await user(key);
  }
  id.people = people;

  await grant(people.clerk, roles.clerk);
  await grant(people.accountant, roles.accountant);
  await grant(people.head, roles.head);
  await grant(people.hod, roles.hod);
  await grant(people.reader, roles.reader);
  await grant(people.annexe, roles.accountant, id.annexe);
  // outsider has a login and no role at all.
}

const raise = (over = {}, who = 'clerk') =>
  post('approvals', who, {
    entityType: 'invoice_concession',
    entityId: randomUUID(),
    module: 'invoicing_payments',
    summary: 'Waive one term of tuition for Aarav Sharma',
    reason: 'Father lost his job in June.',
    amountPaise: 2500000,
    ...over,
  });

// ------------------------------------------------------------- the asking

test('a clerk raises a request and it waits', async () => {
  const { status, body } = await raise();
  assert.equal(status, 201);
  assert.equal(body.status, 'pending');
  assert.equal(body.module, 'invoicing_payments');
  assert.equal(body.amountPaise, 2500000);
  // Paise and a rendering of it, the way the rest of the API hands out money.
  assert.equal(body.amount, '₹25,000');
  assert.equal(body.decidedAt, null);
  // A clerk may ask and may not decide, and the row says so rather than
  // leaving a screen to offer a button that would 403.
  assert.equal(body.canDecide, false);
  id.waiver = body.id;
});

test('the person who raised it is named on it', async () => {
  const { body } = await get(`approvals/${id.waiver}`, 'clerk');
  assert.equal(body.requestedByLabel, 'clerk');
});

test('raising needs write on the module it is about', async () => {
  // hod reads invoices and cannot fill the finance queue.
  const refused = await raise({}, 'hod');
  assert.equal(refused.status, 403);
});

test('and a module nobody holds is refused before the database sees it', async () => {
  const refused = await raise({ module: 'transport' });
  assert.equal(refused.status, 403);
});

test('a module that is not a module is a 400, not a 403', async () => {
  // The difference matters: one is "you may not", the other is "that is not
  // a thing", and a caller who cannot tell them apart cannot fix their call.
  const refused = await raise({ module: 'finance_department' });
  assert.equal(refused.status, 400);
});

test('an approval need not be about money', async () => {
  const { body } = await post('approvals', 'head', {
    entityType: 'payroll_run',
    entityId: randomUUID(),
    module: 'staff_hr_payroll',
    summary: 'March payroll, two new joiners',
  });
  assert.equal(body.amountPaise, null);
  assert.equal(body.amount, null);
  id.payroll = body.id;
});

// ----------------------------------------------- the module is the permission

test('A on the module decides it', async () => {
  const { status, body } = await post(`approvals/${id.waiver}/decide`, 'accountant', {
    status: 'approved',
    reason: 'Approved at the fee committee on 12 September; minuted.',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'approved');
  assert.equal(body.decidedByLabel, 'accountant');
  assert.equal(body.decisionNote, 'Approved at the fee committee on 12 September; minuted.');
  assert.ok(body.decidedAt);
});

test('A on a different module decides nothing', async () => {
  /*
   * This is the test the whole item turns on. The head holds A - the top
   * level - on staff_hr_payroll, and a decorator-based guard asking only
   * "do you hold A" would let them sign off a fee waiver. The module in
   * the row is the permission.
   *
   * 404 rather than 403 because the head cannot read finance at all, so a
   * refusal that admitted the request exists would confirm, to somebody
   * holding the id, that this school has a fee waiver under way.
   */
  const fresh = await raise();
  const refused = await post(`approvals/${fresh.body.id}/decide`, 'head', {
    status: 'approved',
    reason: 'Looks fine to me.',
  });
  assert.equal(refused.status, 404);
  assert.equal((await get(`approvals/${fresh.body.id}`, 'head')).status, 404);

  // And the request is untouched, not half-decided.
  const after = await get(`approvals/${fresh.body.id}`, 'clerk');
  assert.equal(after.body.status, 'pending');
  assert.equal(after.body.decidedAt, null);
  id.invisible = fresh.body.id;
});

test('somebody who can see it but not decide it is told so, not hidden from', async () => {
  // The other half of the pair. hod reads invoicing_payments, so the
  // request is not a secret from them - they simply may not sign it, and
  // "not permitted" is the useful answer when you are looking at the thing.
  const seen = await get(`approvals/${id.invisible}`, 'hod');
  assert.equal(seen.status, 200);
  assert.equal(seen.body.canDecide, false);

  const refused = await post(`approvals/${id.invisible}/decide`, 'hod', {
    status: 'approved',
    reason: 'Signing for the accountant, who is on leave.',
  });
  assert.equal(refused.status, 403);
});

test('and the same person decides their own module perfectly well', async () => {
  // The mirror of the last one: the refusal above is about the module and
  // not about the head, who is the right person for a payroll request.
  const { status, body } = await post(`approvals/${id.payroll}/decide`, 'head', {
    status: 'approved',
    reason: 'Checked against the attendance register.',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'approved');
});

test('W is not enough to decide, however close it looks', async () => {
  const fresh = await raise();
  const refused = await post(`approvals/${fresh.body.id}/decide`, 'clerk', {
    status: 'approved',
    reason: 'I raised it, so I know it is fine.',
  });
  assert.equal(refused.status, 403);
});

test('a reason is required, and an empty one is not a reason', async () => {
  const fresh = await raise();
  const refused = await post(`approvals/${fresh.body.id}/decide`, 'accountant', {
    status: 'approved',
  });
  assert.equal(refused.status, 400);

  const blank = await post(`approvals/${fresh.body.id}/decide`, 'accountant', {
    status: 'approved',
    reason: '   ',
  });
  // Whitespace is technically a string; it is not an explanation.
  assert.equal(blank.status, 400);
});

test('rejecting is a decision like any other and carries its reason', async () => {
  const fresh = await raise();
  const { body } = await post(`approvals/${fresh.body.id}/decide`, 'accountant', {
    status: 'rejected',
    reason: 'The family is on a scholarship already.',
  });
  assert.equal(body.status, 'rejected');
  assert.equal(body.decisionNote, 'The family is on a scholarship already.');
  id.rejected = fresh.body.id;
});

// ------------------------------------------------------------ deciding once

test('a decided request cannot be decided again', async () => {
  const { status, body } = await post(`approvals/${id.waiver}/decide`, 'accountant', {
    status: 'rejected',
    reason: 'On reflection, no.',
  });
  assert.equal(status, 409);
  assert.match(body.message, /already been decided/);
});

test('not even to the same answer, which would rewrite who decided it', async () => {
  const { status } = await post(`approvals/${id.waiver}/decide`, 'accountant', {
    status: 'approved',
    reason: 'Confirming.',
  });
  assert.equal(status, 409);
});

test('changing your mind is a new request that supersedes the old one', async () => {
  const { status, body } = await raise({ supersedesId: id.rejected });
  assert.equal(status, 201);
  assert.equal(body.supersedesId, id.rejected);

  // Both survive: two reasons, two authors, which is what an auditor asks for.
  const first = await get(`approvals/${id.rejected}`, 'clerk');
  assert.equal(first.body.status, 'rejected');
  assert.equal(first.body.decisionNote, 'The family is on a scholarship already.');
  id.superseding = body.id;
});

test('superseding something that does not exist is a 404', async () => {
  const { status } = await raise({ supersedesId: randomUUID() });
  assert.equal(status, 404);
});

// -------------------------------------------------------------- withdrawing

test('withdrawing keeps the row and records why', async () => {
  const fresh = await raise();
  const { status, body } = await post(`approvals/${fresh.body.id}/withdraw`, 'clerk', {
    reason: 'The family paid in full before the committee met.',
  });
  assert.equal(status, 201);
  assert.equal(body.status, 'withdrawn');
  assert.equal(body.decisionNote, 'The family paid in full before the committee met.');
  id.withdrawn = fresh.body.id;
});

test('a withdrawn request is not decidable', async () => {
  const { status, body } = await post(`approvals/${id.withdrawn}/decide`, 'accountant', {
    status: 'approved',
    reason: 'Approving anyway.',
  });
  assert.equal(status, 409);
  assert.match(body.message, /withdrawn/);
});

test('withdrawing twice is a 409', async () => {
  const { status } = await post(`approvals/${id.withdrawn}/withdraw`, 'clerk', {
    reason: 'again',
  });
  assert.equal(status, 409);
});

test('a decided request cannot be withdrawn out from under its decision', async () => {
  const { status } = await post(`approvals/${id.waiver}/withdraw`, 'clerk', {
    reason: 'Never mind.',
  });
  assert.equal(status, 409);
});

// ------------------------------------------------------------------ the queue

test('the queue shows the modules you may read and no others', async () => {
  const { body } = await get('approvals', 'hod');
  assert.ok(body.length > 0, 'a reader of invoicing_payments saw nothing');
  assert.ok(
    body.every((r) => r.module === 'invoicing_payments'),
    'the queue leaked a module the caller cannot read',
  );
  // R is enough to watch and never enough to act.
  assert.ok(body.every((r) => r.canDecide === false));
});

test('somebody with no modules gets an empty list, not an error', async () => {
  // The honest answer - nothing is waiting on them - and the one that does
  // not tell them which modules the school has.
  const { status, body } = await get('approvals', 'outsider');
  assert.equal(status, 200);
  assert.deepEqual(body, []);
});

test('waitingOnMe is pending, in the modules you can decide', async () => {
  const { body } = await get('approvals?waitingOnMe=true', 'accountant');
  assert.ok(body.length > 0);
  assert.ok(body.every((r) => r.status === 'pending'));
  assert.ok(body.every((r) => r.module === 'invoicing_payments'));
  assert.ok(body.every((r) => r.canDecide === true));
});

test('and it is not the same question as the queue', async () => {
  // The head can read nothing of finance, so their queue is payroll only -
  // and their payroll request is decided, so nothing is waiting on them.
  const queue = await get('approvals', 'head');
  assert.ok(queue.body.every((r) => r.module === 'staff_hr_payroll'));

  const mine = await get('approvals?waitingOnMe=true', 'head');
  assert.deepEqual(mine.body, []);
});

test('pending comes first, oldest at the top', async () => {
  const { body } = await get('approvals', 'accountant');
  const pending = body.filter((r) => r.status === 'pending');
  const decided = body.filter((r) => r.status !== 'pending');
  assert.ok(pending.length && decided.length, 'the fixture lost one of the two kinds');

  // Every pending row is above every decided one.
  assert.equal(body.slice(0, pending.length).every((r) => r.status === 'pending'), true);

  const times = pending.map((r) => Date.parse(r.requestedAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'the queue is not oldest first');
});

test('the module filter narrows and cannot widen', async () => {
  // A module the caller cannot read returns nothing rather than reaching it.
  const { status, body } = await get('approvals?module=staff_hr_payroll', 'hod');
  assert.equal(status, 200);
  assert.deepEqual(body, []);
});

test('a branch-scoped approver sees the school-wide queue but not another campus', async () => {
  const mainOnly = await raise({ branchId: id.branch });
  const annexeOnly = await raise({ branchId: id.annexe });

  const { body } = await get('approvals', 'annexe');
  const ids = body.map((r) => r.id);
  assert.ok(ids.includes(annexeOnly.body.id), 'the annexe approver cannot see their own campus');
  assert.ok(!ids.includes(mainOnly.body.id), 'a campus they do not reach leaked into the queue');
  // Requests naming no campus are the school's, and they see those.
  assert.ok(body.some((r) => r.branchId === null));
});

// ------------------------------------------------------------------- audit

test('every decision is in audit_event, with the reason', async () => {
  const { rows } = await owner.query(
    `SELECT action, actor_label, reason, entity_id, after
       FROM audit_event
      WHERE entity_type = 'approval_request' AND entity_id = $1
      ORDER BY occurred_at`,
    [id.waiver],
  );

  assert.deepEqual(
    rows.map((r) => r.action),
    ['approval.raised', 'approval.approved'],
  );
  assert.equal(rows[1].actor_label, 'accountant');
  assert.equal(rows[1].reason, 'Approved at the fee committee on 12 September; minuted.');
  // The trail says what it was about, which the row alone does not once the
  // thing it referred to has moved on.
  assert.equal(rows[1].after.module, 'invoicing_payments');
});

test('a refused decision writes nothing at all', async () => {
  const fresh = await raise();
  await post(`approvals/${fresh.body.id}/decide`, 'head', {
    status: 'approved',
    reason: 'Should not be recorded.',
  });

  const { rows } = await owner.query(
    `SELECT action FROM audit_event
      WHERE entity_type = 'approval_request' AND entity_id = $1`,
    [fresh.body.id],
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    ['approval.raised'],
  );
});

test('withdrawal is audited too', async () => {
  const { rows } = await owner.query(
    `SELECT action, reason FROM audit_event
      WHERE entity_type = 'approval_request' AND entity_id = $1 AND action = 'approval.withdrawn'`,
    [id.withdrawn],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'The family paid in full before the committee met.');
});

// -------------------------------------------------------------- the barriers

test('a request that is not there is a 404, whoever asks', async () => {
  const gone = randomUUID();
  assert.equal((await get(`approvals/${gone}`, 'accountant')).status, 404);
  assert.equal(
    (await post(`approvals/${gone}/decide`, 'accountant', { status: 'approved', reason: 'x' }))
      .status,
    404,
  );
});

test('no token reaches none of it', async () => {
  assert.equal((await get('approvals', null)).status, 401);
  assert.equal((await get(`approvals/${id.waiver}`, null)).status, 401);
  assert.equal(
    (await post(`approvals/${id.waiver}/decide`, null, { status: 'approved', reason: 'x' })).status,
    401,
  );
});
