import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A payout account is active because the aggregator says so. S2-PAY-19.
 *
 * Two people agreeing (S2-PAY-13, S1-API-29) was still two people attesting
 * something only Razorpay knows. So Route is asked - GET /v2/accounts/{id} -
 * whenever somebody asks for the account to be active or refreshed, and its
 * account webhooks are applied as they arrive; 0205 refuses an active school
 * account whose recorded word about that same account is not `activated`.
 *
 * The tests that matter are the refusals: a school that says active while
 * Route says under review cannot make it so, cannot collect and is not offered
 * to the network; Route that cannot be asked changes nothing; an old or
 * repeated webhook changes nothing; another school's webhook touches only
 * that school; and the database refuses the app role directly.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pword_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const ACCOUNT = 'acc_word_school';
const RIVAL_ACCOUNT = 'acc_word_rival';

let owner;
let appDb;
let app;
let base;
let fake;
const token = {};
const school = {};
const rival = {};

/** What the fake Route says of each account, and whether it answers at all. */
const route = { said: {}, down: false, orders: 0, asked: [] };

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      const asked = /^\/v2\/accounts\/(acc_[A-Za-z0-9_]+)$/.exec(request.url ?? '');
      if (request.method === 'GET' && asked) {
        route.asked.push(asked[1]);
        if (route.down) {
          request.socket.destroy(); // no answer at all
          return;
        }
        const said = route.said[asked[1]];
        if (!said) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { description: 'The id provided does not exist' } }));
          return;
        }
        response.end(JSON.stringify({ id: asked[1], status: said }));
        return;
      }
      if (request.method === 'POST' && request.url === '/orders') {
        route.orders += 1;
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
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.RAZORPAY_TIMEOUT_MS = '2000';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  await buildSchool(auth, school, 'word-school', ACCOUNT, [
    ['bursar', 'A'],
    ['treasurer', 'A'],
    ['clerk', 'W'],
  ]);
  await buildSchool(auth, rival, 'word-rival', RIVAL_ACCOUNT, [['bursar', 'A']]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['bursar', 'treasurer', 'clerk']) {
    token[who] = await signIn('word-school', `${who}@word-school.example`);
  }
  token.rival = await signIn('word-rival', 'bursar@word-rival.example');
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool(auth, into, slug, account, people) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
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
  // Recorded, and nothing heard from Route yet: pending.
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status)
     VALUES ($1, 'razorpay', $2, 'The bank', 'pending')`,
    [into.tenant, account],
  );
  into.account = account;

  for (const [key, level] of people) {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [into.tenant, key, `${key}@${slug}.example`],
    );
    await auth.setPassword(into.tenant, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      into.tenant,
      `${key}_role`,
    ]);
    await owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, 'invoicing_payments', $3, NULL)`,
      [into.tenant, r.rows[0].id, level],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [into.tenant, u.rows[0].id, r.rows[0].id],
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

/** Two people asking for the account in force to be active: S1-API-29's path. */
async function twoPeopleMakeItActive() {
  const proposed = await post('settlements/account/proposal', 'bursar', {
    providerAccountRef: ACCOUNT,
    accountLabel: 'The bank',
    status: 'active',
  });
  assert.equal(proposed.status, 201, proposed.text);
  return { id: proposed.body.id, approved: await post(`settlements/account/proposal/${proposed.body.id}/approve`, 'treasurer') };
}

async function withdrawPending() {
  await owner.query(
    `UPDATE payout_account_proposal SET state = 'withdrawn', decided_at = now() WHERE state = 'pending'`,
  );
}

const row = async (tenant = school.tenant) =>
  (
    await owner.query(
      `SELECT status, aggregator_status, aggregator_account_ref, aggregator_status_at
         FROM payout_account WHERE tenant_id = $1`,
      [tenant],
    )
  ).rows[0];

/** Back to: the account recorded, pending, nothing heard from Route. */
async function reset(tenant = school.tenant) {
  await withdrawPending();
  await owner.query(
    `UPDATE payout_account
        SET status = 'pending', aggregator_status = NULL, aggregator_account_ref = NULL,
            aggregator_status_at = NULL
      WHERE tenant_id = $1`,
    [tenant],
  );
  route.down = false;
  route.said = {};
}

const audits = async (action, tenant = school.tenant) =>
  (
    await owner.query(
      `SELECT actor_label, before, after, summary FROM audit_event
        WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [tenant, action],
    )
  ).rows;

let instalment = 0;
async function invoiceFor(amountPaise) {
  instalment += 1;
  const { rows } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date + 7, 'issued') RETURNING id`,
    [school.tenant, school.branch, school.student, `INV-W${instalment}`, instalment],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', $4)`,
    [school.tenant, rows[0].id, school.feeHead, amountPaise],
  );
  return rows[0].id;
}

/** The network's C4 check (S3-API-16), as the network review reads it: inside the seller's tenant. */
async function c4Gaps() {
  const { networkSellerGaps } = await import('../dist/network/network-review.service.js');
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenant]);
    return await networkSellerGaps(appDb, school.branch, 'exempt');
  } finally {
    await appDb.query('ROLLBACK');
  }
}

let eventAt = Math.floor(Date.now() / 1000);
async function webhook(event, account, at = (eventAt += 10)) {
  const raw = JSON.stringify({
    entity: 'event',
    account_id: account,
    event,
    created_at: at,
    payload: { account: { entity: { id: account, status: event.split('.').pop() } } },
  });
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return JSON.parse(text).status;
}

// ==================================================== the school's say-so

test('a school that says active while Razorpay says under review cannot make it so', async () => {
  await reset();
  route.said[ACCOUNT] = 'under_review';

  const { id, approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 409, approved.text);
  assert.match(approved.body.message, /under review/);
  assert.equal((await row()).status, 'pending', 'two people made it active over Route’s word');
  assert.equal((await row()).aggregator_status, 'under_review', 'what Route said was not kept');
  assert.ok(route.asked.includes(ACCOUNT), 'Route was never asked');

  // Refused, not decided: the proposal is still waiting.
  const pending = await get('settlements/account/proposal', 'bursar');
  assert.equal(pending.body.id, id);
  assert.equal(pending.body.state, 'pending');

  const [said] = (await audits('settlement.account_aggregator_said')).slice(-1);
  assert.equal(said.after.aggregatorStatus, 'under_review');
  assert.equal(said.after.source, 'asked');
});

test('and cannot collect', async () => {
  // Still pending with Route saying under review, from the test above.
  const before = route.orders;
  const refused = await post('payments/orders', 'bursar', { invoiceId: await invoiceFor(50000) });
  assert.equal(refused.status, 422, refused.text);
  assert.match(refused.body.message, /pending/);
  assert.match(refused.body.message, /under review/);
  assert.equal(route.orders, before, 'an order reached the aggregator');
});

test('and is not offered to the network', async () => {
  assert.ok((await c4Gaps()).includes('payout_account'));
});

test('once Razorpay says activated, the same two people make it active, it collects and C4 is met', async () => {
  await withdrawPending();
  route.said[ACCOUNT] = 'activated';
  const { approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.status, 'active');
  assert.equal(approved.body.payingOut, true);
  assert.equal(approved.body.aggregatorStatus, 'activated');
  assert.ok(!(await c4Gaps()).includes('payout_account'));

  const opened = await post('payments/orders', 'bursar', { invoiceId: await invoiceFor(50000) });
  assert.equal(opened.status, 201, opened.text);

  const [set] = (await audits('settlement.account_set')).slice(-1);
  assert.equal(set.after.aggregatorStatus, 'activated');
});

test('an active account Razorpay no longer activates drops to pending when it is asked, even as the request fails', async () => {
  // Active on Route's word from the test above. Now Route has second thoughts.
  route.said[ACCOUNT] = 'needs_clarification';
  const relabel = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: ACCOUNT,
    accountLabel: 'The bank, renamed',
    status: 'active',
  });
  assert.equal(relabel.status, 409, relabel.text);
  const now = await row();
  assert.equal(now.status, 'pending', 'Route’s no was rolled back with the refusal');
  assert.equal(now.aggregator_status, 'needs_clarification');
  assert.ok((await c4Gaps()).includes('payout_account'));
});

// ============================================= Route cannot be asked

test('Razorpay that cannot be asked: an account it never activated cannot be made active', async () => {
  await reset();
  route.down = true;
  const { approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 503, approved.text);
  assert.match(approved.body.message, /could not be asked/);
  assert.equal((await row()).status, 'pending');
  assert.equal((await row()).aggregator_status, null);
});

test('Razorpay that cannot be asked: an account it had activated keeps its word, and refresh changes nothing', async () => {
  await reset();
  route.said[ACCOUNT] = 'activated';
  const refreshed = await post('settlements/account/refresh', 'bursar');
  assert.equal(refreshed.status, 200, refreshed.text);
  assert.equal(refreshed.body.status, 'active', 'Route’s activation did not raise a pending account');
  const heardAt = (await row()).aggregator_status_at;

  route.down = true;
  const again = await post('settlements/account/refresh', 'bursar');
  assert.equal(again.status, 503, again.text);
  const now = await row();
  assert.equal(now.status, 'active');
  assert.equal(now.aggregator_status, 'activated');
  assert.equal(now.aggregator_status_at.getTime(), heardAt.getTime());

  // Suspended by a person, then lifted by two while Route is still down: its
  // earlier word about this account stands.
  const suspended = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: ACCOUNT,
    status: 'suspended',
  });
  assert.equal(suspended.status, 200, suspended.text);
  const { approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.status, 'active');
});

test('a linked account Razorpay does not know is refused, not trusted', async () => {
  await reset();
  // route.said has nothing for ACCOUNT: Route answers 400.
  const refreshed = await post('settlements/account/refresh', 'bursar');
  assert.equal(refreshed.status, 422, refreshed.text);
  assert.match(refreshed.body.message, /did not recognise/);
  const { approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 422, approved.text);
  assert.equal((await row()).status, 'pending');
});

test('refreshing needs A on payments; a clerk is refused and nothing is asked', async () => {
  await reset();
  route.said[ACCOUNT] = 'activated';
  const asked = route.asked.length;
  const refused = await post('settlements/account/refresh', 'clerk');
  assert.equal(refused.status, 403, refused.text);
  assert.equal(route.asked.length, asked);
  assert.equal((await row()).status, 'pending');
});

// =============================================== Route's own webhook

test('Route’s webhook moves the account both ways, and never past a person’s suspension', async () => {
  await reset();
  assert.equal(await webhook('account.activated', ACCOUNT), 'applied');
  assert.equal((await row()).status, 'active');

  assert.equal(await webhook('account.under_review', ACCOUNT), 'applied');
  assert.equal((await row()).status, 'pending');
  assert.ok((await c4Gaps()).includes('payout_account'));
  const refused = await post('payments/orders', 'bursar', { invoiceId: await invoiceFor(50000) });
  assert.equal(refused.status, 422, refused.text);

  // A person stops it on purpose; Route's activation does not undo that.
  const suspended = await call('PUT', 'settlements/account', 'bursar', {
    providerAccountRef: ACCOUNT,
    status: 'suspended',
  });
  assert.equal(suspended.status, 200, suspended.text);
  assert.equal(await webhook('account.activated', ACCOUNT), 'applied');
  const now = await row();
  assert.equal(now.status, 'suspended');
  assert.equal(now.aggregator_status, 'activated');

  const said = await audits('settlement.account_aggregator_said');
  assert.equal(said.at(-1).actor_label, 'Razorpay webhook');
  assert.equal(said.at(-1).after.source, 'webhook');
});

test('an older webhook, or the same one again, changes nothing', async () => {
  await reset();
  const at = (eventAt += 100);
  assert.equal(await webhook('account.activated', ACCOUNT, at), 'applied');
  assert.equal(await webhook('account.activated', ACCOUNT, at), 'ignored');
  assert.equal(await webhook('account.suspended', ACCOUNT, at - 50), 'ignored');
  const now = await row();
  assert.equal(now.status, 'active');
  assert.equal(now.aggregator_status, 'activated');
  assert.equal((await audits('settlement.account_aggregator_replayed')).length > 0, true);
  assert.equal((await audits('settlement.account_aggregator_stale')).length > 0, true);
});

test('a webhook for an account no school names is not applied to anybody', async () => {
  await reset();
  assert.equal(await webhook('account.activated', 'acc_NobodysAcct01'), 'unknown');
  assert.equal((await row()).status, 'pending');
  assert.equal((await row(rival.tenant)).status, 'pending');
});

// ======================================================= across schools

test('another school’s webhook moves only that school, and neither reads the other’s account', async () => {
  await reset();
  await reset(rival.tenant);
  assert.equal(await webhook('account.activated', RIVAL_ACCOUNT), 'applied');
  assert.equal((await row(rival.tenant)).status, 'active');
  assert.equal((await row()).status, 'pending', 'the rival’s activation reached this school');
  assert.equal((await row()).aggregator_status, null);

  const mine = await get('settlements/account', 'bursar');
  assert.equal(mine.body.providerAccountRef, ACCOUNT);
  assert.equal(mine.body.aggregatorStatus, null);
  const theirs = await get('settlements/account', 'rival');
  assert.equal(theirs.body.providerAccountRef, RIVAL_ACCOUNT);
  assert.equal(theirs.body.aggregatorStatus, 'activated');

  // Row level security: in this school's tenant, the rival's account is not there.
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenant]);
    const { rows } = await appDb.query(
      'SELECT aggregator_status FROM payout_account WHERE provider_account_ref = $1',
      [RIVAL_ACCOUNT],
    );
    assert.equal(rows.length, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
});

test('one school cannot borrow another school’s activation: Route is asked about the account named', async () => {
  await reset();
  route.said[RIVAL_ACCOUNT] = 'activated';
  route.said[ACCOUNT] = 'under_review';
  // The rival is activated; this school's own account is not.
  const { approved } = await twoPeopleMakeItActive();
  assert.equal(approved.status, 409, approved.text);
  assert.equal((await row()).status, 'pending');
});

// ================================================================ the floor

test('the database refuses an active school account without Route’s word about that same account', async () => {
  await reset();
  const asApp = async (sql, params) => {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenant]);
      return await appDb.query(sql, params);
    } finally {
      await appDb.query('ROLLBACK');
    }
  };
  await assert.rejects(
    asApp("UPDATE payout_account SET status = 'active'"),
    /active only once the aggregator has activated/,
  );
  await assert.rejects(
    asApp(
      `UPDATE payout_account SET status = 'active', aggregator_status = 'under_review',
              aggregator_account_ref = provider_account_ref, aggregator_status_at = now()`,
    ),
    /it says under_review/,
  );
  // Activated - but about a different account.
  await assert.rejects(
    asApp(
      `UPDATE payout_account SET status = 'active', aggregator_status = 'activated',
              aggregator_account_ref = $1, aggregator_status_at = now()`,
      [RIVAL_ACCOUNT],
    ),
    /what it said was about/,
  );
  // Half a word is no word.
  await assert.rejects(
    asApp("UPDATE payout_account SET aggregator_status = 'activated'"),
    /payout_account_aggregator_word_whole/,
  );
  await asApp(
    `UPDATE payout_account SET status = 'active', aggregator_status = 'activated',
            aggregator_account_ref = provider_account_ref, aggregator_status_at = now()`,
  );
});
