import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A school sets its own payout account, with a second approver. S2-PAY-13.
 *
 * One member of staff with A on invoicing_payments proposes a linked
 * account, a different one approves it, and only then does it apply. Until
 * then the old account stays in force and every order names it. The tests
 * that matter are the refusals: the proposer approving their own change, a
 * lapsed proposal, somebody without the permission, another school's
 * proposal, and two approvers pressing at once.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pprop_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const OLD = 'acc_payout_old';

let owner;
let app;
let base;
let fake;
const token = {};
const school = {};
const rival = {};
const stub = { calls: [] };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      stub.calls.push({ method: request.method, url: request.url, body });
      response.setHeader('content-type', 'application/json');
      // Route's word about a linked account (S2-PAY-19): activated unless a
      // test says otherwise for that account.
      const asked = /^\/v2\/accounts\/(acc_[A-Za-z0-9_]+)$/.exec(request.url ?? '');
      if (request.method === 'GET' && asked) {
        response.end(JSON.stringify({ id: asked[1], status: stub.route?.[asked[1]] ?? 'activated' }));
        return;
      }
      if (request.method === 'POST' && request.url === '/orders') {
        const sent = JSON.parse(body);
        response.end(
          JSON.stringify({
            id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
            amount: sent.amount,
            currency: 'INR',
            receipt: sent.receipt,
            status: 'created',
          }),
        );
        return;
      }
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { description: 'no such thing' } }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'a-webhook-secret';
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  await buildSchool(auth, school, 'payout-school', OLD, [
    ['bursar', 'A', null],
    ['treasurer', 'A', null],
    ['principal', 'A', null],
    ['clerk', 'W', null],
    // A on the module, but through a grant narrowed to named classes: reach
    // comes from grant scope, and a narrowed grant does not reach the
    // school's account.
    ['campus', 'A', 'classes'],
  ]);
  await buildSchool(auth, rival, 'payout-rival', 'acc_payout_rival', [
    ['bursar', 'A', null],
    ['treasurer', 'A', null],
  ]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['bursar', 'treasurer', 'principal', 'clerk', 'campus']) {
    token[who] = await signIn('payout-school', `${who}@payout-school.example`);
  }
  token.rivalBursar = await signIn('payout-rival', 'bursar@payout-rival.example');
  token.rivalTreasurer = await signIn('payout-rival', 'treasurer@payout-rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool(auth, into, slug, account, people) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  into.tenant = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [into.tenant],
  );
  into.branch = b.rows[0].id;
  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled') RETURNING id`,
    [into.tenant, into.branch],
  );
  into.student = s.rows[0].id;
  const head = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [into.tenant],
  );
  into.feeHead = head.rows[0].id;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'The old bank', 'active', 'activated', $2, now())`,
    [into.tenant, account],
  );

  into.users = {};
  for (const [key, level, narrowed] of people) {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [into.tenant, key, `${key}@${slug}.example`],
    );
    into.users[key] = u.rows[0].id;
    await auth.setPassword(into.tenant, u.rows[0].id, PASSWORD);
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [into.tenant, `${key}_role`],
    );
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'invoicing_payments', $3, NULL)`,
      [into.tenant, r.rows[0].id, level],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, $4)',
      [into.tenant, u.rows[0].id, r.rows[0].id, narrowed ? { class_ids: [randomUUID()] } : null],
    );
  }
}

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
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};
const post = (p, w, b) => call('POST', p, w, b);
const get = (p, w) => call('GET', p, w);

const propose = (who, ref, extra = {}) =>
  post('settlements/account/proposal', who, { providerAccountRef: ref, status: 'active', ...extra });
const approve = (who, id) => post(`settlements/account/proposal/${id}/approve`, who);
const withdraw = (who, id) => post(`settlements/account/proposal/${id}/withdraw`, who);

const accountOf = async (tenant) => {
  const { rows } = await owner.query(
    'SELECT provider_account_ref FROM payout_account WHERE tenant_id = $1',
    [tenant],
  );
  return rows[0]?.provider_account_ref;
};
const audits = async (action, tenant = school.tenant) => {
  const { rows } = await owner.query(
    `SELECT actor_label, entity_id, before, after FROM audit_event
      WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenant, action],
  );
  return rows;
};
/** Back to a clean slate between tests: nothing pending, the old account in force. */
const reset = async () => {
  await owner.query(
    `UPDATE payout_account_proposal SET state = 'withdrawn', decided_at = now()
      WHERE state = 'pending'`,
  );
  await owner.query(
    `UPDATE payout_account
        SET provider_account_ref = $2, status = 'active',
            aggregator_status = 'activated', aggregator_account_ref = $2, aggregator_status_at = now()
      WHERE tenant_id = $1`,
    [school.tenant, OLD],
  );
};

let instalment = 0;
async function invoiceFor(amountPaise) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [school.tenant, school.branch, school.student, `INV-P${instalment}`, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [school.tenant, rows[0].id, school.feeHead, amountPaise],
  );
  return rows[0].id;
}

// ================================================================ the path

test('a proposal changes nothing until a second person approves it', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_new', { accountLabel: 'The new bank' });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(proposed.body.state, 'pending');
  assert.equal(proposed.body.currentAccountRef, OLD);
  assert.equal(proposed.body.canApprove, false, 'the proposer cannot approve it');
  assert.equal(await accountOf(school.tenant), OLD, 'a proposal alone moved the account');

  // The others see it, and may approve it.
  const seen = await get('settlements/account/proposal', 'treasurer');
  assert.equal(seen.status, 200);
  assert.equal(seen.body.id, proposed.body.id);
  assert.equal(seen.body.canApprove, true);
  assert.equal((await get('settlements/account', 'treasurer')).body.providerAccountRef, OLD);

  const approved = await approve('treasurer', proposed.body.id);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.providerAccountRef, 'acc_payout_new');
  assert.equal(approved.body.accountLabel, 'The new bank');
  assert.equal(await accountOf(school.tenant), 'acc_payout_new');

  // Every step audited, and the change names the account before and after.
  const [proposedEvent] = (await audits('settlement.account_proposed')).slice(-1);
  assert.equal(proposedEvent.entity_id, proposed.body.id);
  assert.equal(proposedEvent.after.providerAccountRef, 'acc_payout_new');
  const [approvedEvent] = (await audits('settlement.account_proposal_approved')).slice(-1);
  assert.equal(approvedEvent.entity_id, proposed.body.id);
  assert.equal(approvedEvent.actor_label, 'treasurer');
  const [setEvent] = (await audits('settlement.account_set')).slice(-1);
  assert.equal(setEvent.before.providerAccountRef, OLD);
  assert.equal(setEvent.after.providerAccountRef, 'acc_payout_new');

  assert.equal((await get('settlements/account/proposal', 'bursar')).body, null);
});

test('the other approvers are told through their approvals queue', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_queued');
  assert.equal(proposed.status, 201, proposed.text);

  const queue = await get('approvals?waitingOnMe=true', 'principal');
  assert.equal(queue.status, 200, queue.text);
  const entry = queue.body.find((a) => a.entityId === proposed.body.id);
  assert.ok(entry, 'the proposal is not in another approver’s queue');
  assert.equal(entry.module, 'invoicing_payments');

  // Deciding it from the generic queue would mark it approved and change
  // nothing, so it is refused there.
  const elsewhere = await post(`approvals/${entry.id}/decide`, 'principal', {
    status: 'approved',
    reason: 'Looks right',
  });
  assert.notEqual(elsewhere.status, 200, elsewhere.text);
  assert.equal(await accountOf(school.tenant), OLD);

  // Approved where it belongs, the queue entry is decided with it.
  assert.equal((await approve('principal', proposed.body.id)).status, 200);
  const { rows } = await owner.query('SELECT status FROM approval_request WHERE id = $1', [
    entry.id,
  ]);
  assert.equal(rows[0].status, 'approved');
});

test('every other approver gets a notice; the proposer and the narrowed do not', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_noticed', { accountLabel: 'The noticed bank' });
  assert.equal(proposed.status, 201, proposed.text);

  const { rows } = await owner.query(
    `SELECT user_id FROM user_notice
      WHERE about_type = 'payout_account_proposal' AND about_id = $1`,
    [proposed.body.id],
  );
  const told = new Set(rows.map((r) => r.user_id));
  assert.deepEqual(
    [...told].sort(),
    [school.users.treasurer, school.users.principal].sort(),
    'only the other unscoped A-holders are told',
  );

  const inbox = await get('me/notices', 'treasurer');
  assert.equal(inbox.status, 200, inbox.text);
  assert.ok(inbox.body.some((n) => /payout account/i.test(n.title) && /noticed bank/.test(n.body)));
  const notices = await audits('user_notice.created');
  assert.ok(notices.length >= 2);
});

test('a payment made while a change is pending still goes to the old account', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_pending');
  assert.equal(proposed.status, 201, proposed.text);

  const order = await post('payments/orders', 'clerk', { invoiceId: await invoiceFor(50000) });
  assert.equal(order.status, 201, order.text);

  const sent = JSON.parse(stub.calls.findLast((c) => c.url === '/orders').body);
  assert.deepEqual(
    sent.transfers.map((t) => t.account),
    [OLD],
    'the order named the proposed account',
  );
  const { rows } = await owner.query('SELECT transfer_account_ref FROM payment WHERE id = $1', [
    order.body.paymentId,
  ]);
  assert.equal(rows[0].transfer_account_ref, OLD);
});

test('proposing again replaces the pending proposal', async () => {
  await reset();
  const first = await propose('bursar', 'acc_payout_first');
  const second = await propose('treasurer', 'acc_payout_second');
  assert.equal(second.status, 201, second.text);

  const { rows } = await owner.query(
    'SELECT state FROM payout_account_proposal WHERE id = $1',
    [first.body.id],
  );
  assert.equal(rows[0].state, 'replaced');
  assert.equal((await get('settlements/account/proposal', 'bursar')).body.id, second.body.id);
  assert.equal((await approve('bursar', first.body.id)).status, 409, 'a replaced one applied');
  assert.equal((await audits('settlement.account_proposal_replaced')).length >= 1, true);
  assert.equal(await accountOf(school.tenant), OLD);
});

test('a proposal can be withdrawn, and then cannot be approved', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_withdrawn');
  const withdrawn = await withdraw('bursar', proposed.body.id);
  assert.equal(withdrawn.status, 200, withdrawn.text);
  assert.equal(withdrawn.body.state, 'withdrawn');

  const late = await approve('treasurer', proposed.body.id);
  assert.equal(late.status, 409, late.text);
  assert.equal(await accountOf(school.tenant), OLD);
  assert.equal((await audits('settlement.account_proposal_withdrawn')).length >= 1, true);
});

// ============================================================ the refusals

test('the proposer cannot approve their own change', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_self');
  const self = await approve('bursar', proposed.body.id);
  assert.equal(self.status, 403, self.text);
  assert.match(self.body.message, /somebody else/);
  assert.equal(await accountOf(school.tenant), OLD);

  // Nor can the database be made to record one.
  await assert.rejects(
    owner.query(
      `UPDATE payout_account_proposal
          SET state = 'approved', decided_by = proposed_by, decided_at = now()
        WHERE id = $1`,
      [proposed.body.id],
    ),
    /payout_account_proposal_not_self_approved/,
  );
});

test('a lapsed proposal cannot be approved, and is recorded as lapsed', async () => {
  await reset();
  // Proposed eight days ago; nobody approved it in its seven.
  const { rows } = await owner.query(
    `INSERT INTO payout_account_proposal
       (tenant_id, provider, provider_account_ref, account_status, proposed_by,
        proposed_by_label, proposed_at, expires_at)
     VALUES ($1, 'razorpay', 'acc_payout_stale', 'active', $2, 'bursar',
             now() - interval '8 days', now() - interval '1 day')
     RETURNING id`,
    [school.tenant, school.users.bursar],
  );
  const id = rows[0].id;

  assert.equal((await get('settlements/account/proposal', 'treasurer')).body.state, 'expired');

  const late = await approve('treasurer', id);
  assert.equal(late.status, 409, late.text);
  assert.match(late.body.message, /lapsed/);
  assert.equal(await accountOf(school.tenant), OLD);

  const after = await owner.query('SELECT state FROM payout_account_proposal WHERE id = $1', [id]);
  assert.equal(after.rows[0].state, 'expired');
  assert.equal((await audits('settlement.account_proposal_expired')).length >= 1, true);
});

test('somebody without approval on payments can neither propose nor approve', async () => {
  await reset();
  assert.equal((await propose('clerk', 'acc_payout_clerk')).status, 403);
  const proposed = await propose('bursar', 'acc_payout_noperm');

  for (const who of ['clerk', 'campus']) {
    const refused = await approve(who, proposed.body.id);
    assert.equal(refused.status, 403, `${who}: ${refused.text}`);
  }
  // A narrowed grant does not reach the school's account at all.
  assert.equal((await propose('campus', 'acc_payout_campus')).status, 403);
  assert.equal(await accountOf(school.tenant), OLD);
});

test('another school’s proposal is not there to approve, withdraw or read', async () => {
  await reset();
  const theirs = await propose('rivalBursar', 'acc_payout_rival_new');
  assert.equal(theirs.status, 201, theirs.text);

  for (const attempt of [approve('treasurer', theirs.body.id), withdraw('bursar', theirs.body.id)]) {
    const refused = await attempt;
    assert.equal(refused.status, 404, refused.text);
  }
  assert.equal(await accountOf(rival.tenant), 'acc_payout_rival');

  // Ours reads ours, and nothing of theirs.
  assert.equal((await get('settlements/account/proposal', 'treasurer')).body, null);
  await withdraw('rivalBursar', theirs.body.id);
});

test('cross-tenant: the app role reads zero rows of another school’s proposals', async () => {
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenant]);
    const { rows } = await client.query(
      'SELECT id FROM payout_account_proposal WHERE tenant_id = $1',
      [rival.tenant],
    );
    assert.equal(rows.length, 0);
    // And not because it reads nothing: its own school's are there.
    const own = await client.query('SELECT id FROM payout_account_proposal');
    assert.ok(own.rows.length > 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

test('two approvers pressing at once: one applies, the other is refused', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_race');
  const results = await Promise.all([
    approve('treasurer', proposed.body.id),
    approve('principal', proposed.body.id),
  ]);
  assert.deepEqual(
    results.map((r) => r.status).sort(),
    [200, 409],
    results.map((r) => r.text).join(' | '),
  );
  assert.equal(await accountOf(school.tenant), 'acc_payout_race');
  const approvals = (await audits('settlement.account_proposal_approved')).filter(
    (e) => e.entity_id === proposed.body.id,
  );
  assert.equal(approvals.length, 1);
});

test('an account another school already holds is refused at approval', async () => {
  await reset();
  const proposed = await propose('bursar', 'acc_payout_rival');
  const refused = await approve('treasurer', proposed.body.id);
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.body.message, /another school/);
  assert.equal(await accountOf(school.tenant), OLD);
  assert.equal(await accountOf(rival.tenant), 'acc_payout_rival');
});

test('school staff cannot change the account directly, only correct its label', async () => {
  await reset();
  const direct = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: 'acc_payout_direct',
    status: 'active',
  });
  assert.equal(direct.status, 403, direct.text);
  assert.match(direct.body.message, /second approver/);
  assert.equal(await accountOf(school.tenant), OLD);

  const label = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: OLD,
    accountLabel: 'The old bank, renamed',
    status: 'active',
  });
  assert.equal(label.status, 200, label.text);
  assert.equal(label.body.accountLabel, 'The old bank, renamed');
});

test('proposing the account already in force is refused', async () => {
  await reset();
  const same = await propose('bursar', OLD);
  assert.equal(same.status, 409, same.text);
});

/*
 * S1-API-29. An active account is what lets the school collect, what undoes a
 * suspension somebody made on purpose, and the only KYC evidence the network's
 * C4 check reads. One person could make it so by "correcting the status" of
 * the account already on file.
 */
const statusOf = async (tenant) => {
  const { rows } = await owner.query('SELECT status FROM payout_account WHERE tenant_id = $1', [
    tenant,
  ]);
  return rows[0]?.status;
};

test('one person cannot make a suspended or pending account active', async () => {
  for (const from of ['suspended', 'pending']) {
    await reset();
    await owner.query('UPDATE payout_account SET status = $2 WHERE tenant_id = $1', [
      school.tenant,
      from,
    ]);
    const alone = await call('PUT', 'settlements/account', 'bursar', {
      providerAccountRef: OLD,
      status: 'active',
    });
    assert.equal(alone.status, 403, `${from}: ${alone.text}`);
    assert.match(alone.body.message, /second approver/);
    assert.equal(await statusOf(school.tenant), from, `one person made a ${from} account active`);
  }
});

test('lowering the status stays one person’s act', async () => {
  await reset();
  const lowered = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: OLD,
    status: 'suspended',
  });
  assert.equal(lowered.status, 200, lowered.text);
  assert.equal(await statusOf(school.tenant), 'suspended');
});

test('two people make the account in force active: a proposal and a second approver', async () => {
  await reset();
  await owner.query("UPDATE payout_account SET status = 'pending' WHERE tenant_id = $1", [
    school.tenant,
  ]);
  const proposed = await propose('bursar', OLD, { accountLabel: 'KYC done' });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(await statusOf(school.tenant), 'pending', 'a proposal alone changed the status');

  assert.equal((await approve('bursar', proposed.body.id)).status, 403);
  const approved = await approve('treasurer', proposed.body.id);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.status, 'active');
  assert.equal(await statusOf(school.tenant), 'active');
  assert.equal(await accountOf(school.tenant), OLD);
});
