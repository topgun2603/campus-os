import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Creator payouts (S4-PAY-03, ADR-0020), against the real application and
 * database, with Route as a fake HTTP server.
 *
 * Route settles each creator's leg on its own cycle. The creator's tenant
 * records the settlement as a school's is recorded; the creator reads a
 * statement per settlement; the platform reads the same lines, copied into
 * the open tenant, and flags one. What must never happen:
 *
 * - a creator's statement that does not add up, or hides a refund or a failed
 *   transfer;
 * - the platform reading a creator's tenant, or one creator reading another's;
 * - a flag lost when the lines are copied again;
 * - any of it without an audit row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cpay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const PLATFORM_ACCOUNT = 'acc_platformcommission';

/*
 * ₹499, no GST (an unregistered creator). The creators' default 30%:
 * floor(49900 × 30%) = 14970, GST on it 2695 (half up). The creator's leg is
 * what is left: 32235.
 */
const PRICE = 49900;
const COMMISSION = 14970;
const COMMISSION_TAX = 2695;
const LEG = PRICE - COMMISSION - COMMISSION_TAX;

let owner;
let app;
let base;
let fake;
let LoggingOtpSender;
const id = {};
const token = {};
const orders = [];
const refunds = [];
/** What Route says it has transferred and settled. */
const transfers = [];

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      const url = request.url ?? '';
      if (request.method === 'POST' && url === '/orders') {
        const sent = JSON.parse(body);
        const order = {
          id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
          amount: sent.amount,
          currency: 'INR',
          receipt: sent.receipt,
          status: 'created',
        };
        orders.push({ ...order, transfers: sent.transfers });
        response.end(JSON.stringify(order));
        return;
      }
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(url);
      if (request.method === 'POST' && refund) {
        refunds.push({ paymentId: refund[1], body: JSON.parse(body) });
        response.end(JSON.stringify({ id: `rfnd_${randomUUID().slice(0, 8)}`, payment_id: refund[1], status: 'processed' }));
        return;
      }
      if (request.method === 'GET' && url.startsWith('/transfers?')) {
        const query = new URLSearchParams(url.slice('/transfers?'.length));
        const settlement = query.get('recipient_settlement_id');
        const items =
          Number(query.get('skip') ?? 0) > 0
            ? []
            : transfers.filter((t) => !settlement || t.recipient_settlement?.id === settlement);
        response.end(JSON.stringify({ items, count: items.length }));
        return;
      }
      if (request.method === 'GET' && /^\/payments\/[^/]+\/transfers/.test(url)) {
        response.end(JSON.stringify({ items: [], count: 0 }));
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
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.openBranch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0]
    .id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  const operatorRole = (
    await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'platform_operator'", [id.platform])
  ).rows[0].id;
  const person = async (email, roleId) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $2, 'active') RETURNING id",
      [id.platform, email],
    );
    await auth.setPassword(id.platform, u.rows[0].id, PASSWORD);
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
      id.platform,
      u.rows[0].id,
      roleId,
    ]);
  };
  await person('ops@aischool.example', operatorRole);
  // A platform user whose role holds something, but not creator_payouts.
  const support = (
    await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'support_only', 'Support') RETURNING id", [
      id.platform,
    ])
  ).rows[0].id;
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'platform_support', 'A')",
    [id.platform, support],
  );
  await person('nocell@aischool.example', support);

  // The creators' default: the owner's 30%, as the first approved proposal leaves it.
  await owner.query(
    `INSERT INTO network_commission
       (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label,
        seller_kind)
     VALUES ($1, $2, 3000, 1800, $3, now() - interval '1 second', 'Test', 'creator')`,
    [id.open, id.openBranch, PLATFORM_ACCOUNT],
  );

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await passwordSignIn('ops@aischool.example');
  token.nocell = await passwordSignIn('nocell@aischool.example');
  for (const [who, phone] of [
    ['asha', '+919855000001'],
    ['bala', '+919855000002'],
    ['chitra', '+919855000003'],
  ]) {
    token[who] = await openSignUp(phone, `Learner ${who}`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  fake?.closeAllConnections?.();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ helpers

let addresses = 0;
const call = async (method, path, { bearer, body } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `198.52.${Math.floor(addresses / 250)}.${addresses % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

async function passwordSignIn(email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: 'platform', email, password: PASSWORD } });
  assert.equal(r.status, 200, r.text);
  return r.body.accessToken;
}

async function openSignUp(phone, fullName) {
  assert.equal((await call('POST', 'open/signup/otp', { body: { phone } })).status, 202);
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName, adultConfirmed: true },
  });
  assert.equal(r.status, 200, r.text);
  return r.body.accessToken;
}

let phones = 0;
async function creator(name) {
  phones += 1;
  const phone = `+9198444${String(10000 + phones).slice(-5)}`;
  assert.equal((await call('POST', 'creator/signup/otp', { body: { phone } })).status, 202);
  const r = await call('POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName: `${name} teaches`, legalName: name, stateCode: '29' },
  });
  assert.equal(r.status, 200, r.text);
  const tenantId = r.body.tenantId;
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [tenantId])).rows[0].id;
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1', [tenantId])).rows[0].id;
  const account = `acc_${tenantId.replaceAll('-', '').slice(0, 14)}`;
  const lesson = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, 'video', 'Fractions', 'staff', $3, 600, 'premium', 'approved', $3, now(), $4, 'video/mp4')
       RETURNING id`,
      [tenantId, branch, user, `${tenantId}/content/lesson`],
    )
  ).rows[0].id;
  // KYC active and the creator's own linked account on file, as S4-PAY-01 leaves them.
  await owner.query(
    `INSERT INTO creator_kyc (tenant_id, branch_id, state, legal_name, pan_masked, bank_ifsc,
                              bank_account_last4, state_changed_by_label)
     VALUES ($1, $2, 'submitted', $3, 'XXXXXX234F', 'HDFC0001234', '6789', 'test')`,
    [tenantId, branch, name],
  );
  await owner.query(
    `UPDATE creator_kyc SET route_account_id = $2, route_status = 'activated', state = 'active',
                            state_changed_by_label = 'test'
      WHERE tenant_id = $1`,
    [tenantId, account],
  );
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, account],
  );
  const c = { name, tenantId, branch, user, lesson, account, bearer: r.body.accessToken };
  assert.equal((await call('PUT', 'creator/gst', { bearer: c.bearer, body: { belowThreshold: true } })).status, 200);
  return c;
}

/** A published, priced course, offered and approved: on the shelf. Returns the entry id. */
async function onTheShelf(c, title) {
  const made = await call('POST', 'learning/courses', {
    bearer: c.bearer,
    body: { branchId: c.branch, title, academicYear: '2026-27', categorySlug: 'coding-technology' },
  });
  assert.equal(made.status, 201, made.text);
  const courseId = made.body.id;
  await call('PUT', `learning/courses/${courseId}/playlist`, { bearer: c.bearer, body: { items: [{ contentItemId: c.lesson }] } });
  assert.equal((await call('POST', `learning/courses/${courseId}/publish`, { bearer: c.bearer })).status, 201);
  const priced = await call('PUT', `learning/courses/${courseId}/listing`, {
    bearer: c.bearer,
    body: { pricePaise: PRICE, gstRateBp: 0, hsnSac: '999293', creatorUserId: c.user, creatorShareBp: 0 },
  });
  assert.ok([200, 201].includes(priced.status), priced.text);
  assert.equal((await call('POST', `learning/courses/${courseId}/listing/network`, { bearer: c.bearer })).status, 200);
  const queue = await call('GET', 'platform/network/reviews?sellerKind=creator', { bearer: token.operator });
  const review = queue.body.find((r) => r.courseId === courseId);
  const approved = await call('POST', `platform/network/reviews/${review.id}/approve`, {
    bearer: token.operator,
    body: { note: 'Fine' },
  });
  assert.equal(approved.status, 200, approved.text);
  return (await owner.query('SELECT id FROM network_catalogue_entry WHERE seller_course_id = $1', [courseId])).rows[0].id;
}

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(response.status, 200);
  return response.json();
};

/** A learner buys and pays. Returns the Route order id and the learner's purchase id. */
async function sale(learner, entry) {
  const opened = await call('POST', `open/courses/${entry}/purchases`, { bearer: token[learner], body: {} });
  assert.equal(opened.status, 201, opened.text);
  const applied = await webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
          order_id: opened.body.orderId,
          amount: PRICE,
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });
  assert.equal(applied.status, 'applied');
  return { orderId: opened.body.orderId, purchaseId: opened.body.purchaseId };
}

/** Route's word on one creator leg: settled in [settlement], or failed. */
function routeSays(c, orderId, { settlement, failed = false }) {
  transfers.push({
    id: `trf_${randomUUID().replaceAll('-', '').slice(0, 14)}`,
    source: orderId,
    recipient: c.account,
    amount: LEG,
    currency: 'INR',
    status: failed ? 'failed' : 'processed',
    ...(settlement
      ? {
          recipient_settlement_id: settlement.id,
          recipient_settlement: { ...settlement, status: 'processed' },
        }
      : {}),
  });
}

const audits = async (tenantId, action) =>
  (await owner.query('SELECT entity_id, summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [tenantId, action]))
    .rows;

// ===================================================================== tests

test('before anything settles, a creator’s paid sales are one pending line, and it adds up', async () => {
  id.meera = await creator('Meera Krishnan');
  id.entry = await onTheShelf(id.meera, 'Fractions without fear');
  id.sales = {};
  for (const learner of ['asha', 'bala', 'chitra']) id.sales[learner] = await sale(learner, id.entry);

  const r = await call('GET', 'creator/payouts', { bearer: id.meera.bearer });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.hasPayoutAccount, true);
  assert.deepEqual(
    r.body.lines.map((l) => [l.state, l.orderCount, l.salesPaise, l.commissionPaise, l.commissionTaxPaise, l.refundsPaise, l.netPaise]),
    [['pending', 3, 3 * PRICE, 3 * COMMISSION, 3 * COMMISSION_TAX, 0, 3 * LEG]],
  );
  assert.equal(r.body.pendingNetPaise, 3 * LEG);
  assert.equal(r.body.settledNetPaise, 0);
});

test('a settlement is recorded as a school’s is, and the statement splits into settled and failed', async () => {
  const settlement = { id: 'setl_meera_1', amount: 2 * LEG, fees: 0, tax: 0, created_at: Math.floor(Date.now() / 1000) };
  routeSays(id.meera, id.sales.asha.orderId, { settlement });
  routeSays(id.meera, id.sales.bala.orderId, { settlement });
  routeSays(id.meera, id.sales.chitra.orderId, { failed: true });

  const r = await call('POST', 'creator/payouts/refresh', { bearer: id.meera.bearer });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.recorded, 1);
  const lines = r.body.payouts.lines.map((l) => [l.state, l.settlementRef, l.orderCount, l.netPaise, l.settledPaise]);
  assert.deepEqual(lines, [
    ['failed', null, 1, LEG, null],
    ['settled', 'setl_meera_1', 2, 2 * LEG, 2 * LEG],
  ]);
  assert.equal(r.body.payouts.settledNetPaise, 2 * LEG);
  assert.equal(r.body.payouts.pendingNetPaise, 0);

  // The creator's own settlement row, written by the service every school uses.
  const recorded = await owner.query('SELECT provider_ref, net_paise FROM settlement WHERE tenant_id = $1', [
    id.meera.tenantId,
  ]);
  assert.deepEqual(recorded.rows.map((s) => [s.provider_ref, Number(s.net_paise)]), [['setl_meera_1', 2 * LEG]]);
  assert.equal((await audits(id.meera.tenantId, 'settlement.recorded')).length, 1);
  assert.equal((await audits(id.meera.tenantId, 'payment.transfer_failed')).length, 1);
});

test('the platform reads the copied lines from the open tenant, filters by state and creator', async () => {
  const all = await call('GET', 'platform/market/payouts', { bearer: token.operator });
  assert.equal(all.status, 200, all.text);
  const mine = all.body.filter((l) => l.sellerTenantId === id.meera.tenantId);
  assert.deepEqual(mine.map((l) => [l.state, l.sellerName, l.netPaise]), [
    ['failed', 'Meera Krishnan teaches', LEG],
    ['settled', 'Meera Krishnan teaches', 2 * LEG],
  ]);
  const failed = await call('GET', 'platform/market/payouts?state=failed', { bearer: token.operator });
  assert.deepEqual(failed.body.map((l) => l.state), ['failed']);
  const byCreator = await call('GET', `platform/market/payouts?sellerTenantId=${id.meera.tenantId}`, {
    bearer: token.operator,
  });
  assert.equal(byCreator.body.length, 2);
  const synced = await audits(id.open, 'market_creator_payout.synced');
  assert.ok(synced.some((e) => e.after.sellerTenantId === id.meera.tenantId && e.after.lines === 2));
  id.failedLine = failed.body[0].id;
});

test('a failed line is flagged, once, and the flag survives the next copy', async () => {
  const flagged = await call('POST', `platform/market/payouts/${id.failedLine}/flag`, {
    bearer: token.operator,
    body: { note: 'Route says the bank rejected it; ask the creator to re-verify' },
  });
  assert.equal(flagged.status, 200, flagged.text);
  assert.ok(flagged.body.flaggedAt);
  assert.match(flagged.body.flaggedBy, /\(platform\)$/);
  const again = await call('POST', `platform/market/payouts/${id.failedLine}/flag`, {
    bearer: token.operator,
    body: { note: 'Twice' },
  });
  assert.equal(again.status, 409);
  assert.equal((await audits(id.open, 'market_creator_payout.flagged')).length, 1);
  assert.equal((await audits(id.platform, 'market_creator_payout.flagged')).length, 1);

  assert.equal((await call('POST', 'creator/payouts/refresh', { bearer: id.meera.bearer })).status, 200);
  const line = (await call('GET', 'platform/market/payouts?state=failed', { bearer: token.operator })).body[0];
  assert.equal(line.id, id.failedLine);
  assert.ok(line.flaggedAt, 'the platform’s flag is the platform’s own; a copy does not clear it');

  const short = await call('POST', `platform/market/payouts/${id.failedLine}/flag`, {
    bearer: token.operator,
    body: { note: '' },
  });
  assert.equal(short.status, 400);
  assert.equal((await call('POST', `platform/market/payouts/${randomUUID()}/flag`, { bearer: token.operator, body: { note: 'No such' } })).status, 404);
});

test('a refund after settlement stays in that settlement’s line, and the net falls by the whole sale', async () => {
  const refunded = await call('POST', `open/purchases/${id.sales.asha.purchaseId}/refund`, {
    bearer: token.asha,
    body: { reason: 'Not what I expected' },
  });
  assert.equal(refunded.status, 201, refunded.text);
  assert.equal(refunds.at(-1).body.reverse_all, 1, 'both legs come back');

  const r = await call('POST', 'creator/payouts/refresh', { bearer: id.meera.bearer });
  assert.equal(r.status, 200, r.text);
  const settled = r.body.payouts.lines.find((l) => l.state === 'settled');
  assert.equal(settled.orderCount, 2);
  assert.equal(settled.salesPaise, 2 * PRICE);
  assert.equal(settled.refundsPaise, PRICE);
  assert.equal(settled.commissionPaise, COMMISSION, 'the platform keeps no commission on the refunded sale');
  assert.equal(settled.commissionTaxPaise, COMMISSION_TAX);
  assert.equal(settled.netPaise, LEG);
  assert.equal(settled.settledPaise, 2 * LEG, 'what reached the bank is shown as it was, never adjusted');

  const copied = (await call('GET', `platform/market/payouts?state=settled&sellerTenantId=${id.meera.tenantId}`, { bearer: token.operator }))
    .body[0];
  assert.equal(copied.refundsPaise, PRICE);
  assert.equal(copied.netPaise, LEG);
});

test('cross-tenant: another creator sees none of it, and neither reads the other’s tenant', async () => {
  id.ravi = await creator('Ravi Shankar');
  const ravi = await call('GET', 'creator/payouts', { bearer: id.ravi.bearer });
  assert.equal(ravi.status, 200, ravi.text);
  assert.deepEqual(ravi.body.lines, []);
  const refreshed = await call('POST', 'creator/payouts/refresh', { bearer: id.ravi.bearer });
  assert.equal(refreshed.status, 200, refreshed.text);
  assert.equal(refreshed.body.recorded, 0, 'Meera’s settlement is not Ravi’s');
  const platform = await call('GET', `platform/market/payouts?sellerTenantId=${id.ravi.tenantId}`, { bearer: token.operator });
  assert.deepEqual(platform.body, []);

  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.ravi.tenantId]);
    const n = async (table) => (await appDb.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
    assert.equal(await n('settlement'), 0);
    assert.equal(await n('course_order'), 0);
    assert.equal(await n('market_creator_payout'), 0, 'the platform’s copy is the open tenant’s alone');
    await appDb.query('ROLLBACK');

    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.meera.tenantId]);
    assert.equal(await n('market_creator_payout'), 0, 'nor the creator’s own');
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});

test('who may: the creator_payouts cell for the platform, a creator’s own cell for a statement', async () => {
  assert.equal((await call('GET', 'platform/market/payouts', { bearer: token.nocell })).status, 403);
  assert.equal(
    (await call('POST', `platform/market/payouts/${id.failedLine}/flag`, { bearer: token.nocell, body: { note: 'Not mine' } })).status,
    403,
  );
  assert.equal((await call('GET', 'platform/market/payouts', { bearer: id.meera.bearer })).status, 403);
  assert.equal((await call('GET', 'creator/payouts', { bearer: token.asha })).status, 403);
  assert.equal((await call('POST', 'creator/payouts/refresh', { bearer: token.asha })).status, 403);
  assert.equal((await call('GET', 'creator/payouts')).status, 401);
});

test('the database refuses a copied line that does not add up, or a flag with no note', async () => {
  const line = (await owner.query('SELECT id FROM market_creator_payout WHERE id = $1', [id.failedLine])).rows[0];
  await assert.rejects(
    owner.query('UPDATE market_creator_payout SET net_paise = net_paise + 1 WHERE id = $1', [line.id]),
    /market_creator_payout_net_is_the_sum/,
  );
  await assert.rejects(
    owner.query('UPDATE market_creator_payout SET flag_note = NULL WHERE id = $1', [line.id]),
    /market_creator_payout_flag_together/,
  );
  await assert.rejects(
    owner.query("UPDATE market_creator_payout SET state = 'lost' WHERE id = $1", [line.id]),
    /market_creator_payout_state_known/,
  );
});

test('sales per course for a period: refunds, commission and its GST, net; no buyer; a period is checked', async () => {
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const r = await call('GET', `creator/payouts/sales?from=${today}&to=${today}`, { bearer: id.meera.bearer });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(
    r.body.courses.map((c) => [c.title, c.orderCount, c.refundedCount, c.salesPaise, c.refundsPaise, c.commissionPaise, c.commissionTaxPaise, c.netPaise]),
    [['Fractions without fear', 3, 1, 3 * PRICE, PRICE, 2 * COMMISSION, 2 * COMMISSION_TAX, 2 * LEG]],
  );
  assert.equal(r.body.total.netPaise, 2 * LEG);
  assert.doesNotMatch(r.text, /buyer|learner|phone|alias/i, 'no buyer identity of any kind');

  const tomorrow = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
  const none = await call('GET', `creator/payouts/sales?from=${tomorrow}`, { bearer: id.meera.bearer });
  assert.deepEqual(none.body.courses, []);
  assert.equal(none.body.total.salesPaise, 0);
  assert.equal((await call('GET', `creator/payouts/sales?from=${tomorrow}&to=${today}`, { bearer: id.meera.bearer })).status, 422);
  assert.equal((await call('GET', 'creator/payouts/sales?from=yesterday', { bearer: id.meera.bearer })).status, 400);
  assert.deepEqual((await call('GET', 'creator/payouts/sales', { bearer: id.ravi.bearer })).body.courses, [], 'cross-tenant: none of Meera’s');
  assert.equal((await call('GET', 'creator/payouts/sales', { bearer: token.asha })).status, 403);

  // S4-PUB-23: the same, as a table - searched, sorted, paged.
  const page = await call('GET', `creator/payouts/sales/courses?from=${today}&to=${today}&sort=net_desc`, { bearer: id.meera.bearer });
  assert.equal(page.status, 200, page.text);
  assert.deepEqual([page.body.total, page.body.page, page.body.items[0].title, page.body.items[0].netPaise], [1, 1, 'Fractions without fear', 2 * LEG]);
  assert.equal((await call('GET', 'creator/payouts/sales/courses?q=FRACTIONS', { bearer: id.meera.bearer })).body.total, 1, 'search ignores case');
  assert.equal((await call('GET', 'creator/payouts/sales/courses?q=nothing-like-it', { bearer: id.meera.bearer })).body.total, 0);
  assert.equal((await call('GET', 'creator/payouts/sales/courses?sort=buyers', { bearer: id.meera.bearer })).status, 400);
  assert.equal((await call('GET', 'creator/payouts/sales/courses', { bearer: id.ravi.bearer })).body.total, 0, 'cross-tenant');
  assert.equal((await call('GET', 'creator/payouts/sales/courses', { bearer: token.asha })).status, 403);

  // And the payout lines: by state, with counts that ignore the state filter.
  const lines = await call('GET', 'creator/payouts/lines', { bearer: id.meera.bearer });
  assert.equal(lines.status, 200, lines.text);
  const states = lines.body.items.map((l) => l.state);
  assert.equal(lines.body.total, states.length);
  for (const st of ['pending', 'settled', 'failed', 'reversed']) {
    assert.equal(lines.body.facets.state[st], states.filter((x) => x === st).length, st);
  }
  const settled = await call('GET', 'creator/payouts/lines?states=settled', { bearer: id.meera.bearer });
  assert.ok(settled.body.items.every((l) => l.state === 'settled'));
  assert.deepEqual(settled.body.facets, lines.body.facets);
  const dated = await call('GET', `creator/payouts/lines?from=${tomorrow}`, { bearer: id.meera.bearer });
  assert.equal(dated.body.total, 0, 'a date leaves out what is not settled, and nothing settled tomorrow');
  assert.equal((await call('GET', 'creator/payouts/lines?states=lost', { bearer: id.meera.bearer })).status, 400);
});
