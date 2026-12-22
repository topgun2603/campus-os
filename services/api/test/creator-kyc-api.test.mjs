import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A creator's KYC (S4-PAY-01, ADR-0020 section 3): PAN and bank, a Route
 * linked account of their own, and no sale until it is active.
 *
 * Route is a fake HTTP server here. What the item asks for, each asked the
 * way a caller would:
 *   - refusal on every non-active state, by the API's gate and by 0160's trigger
 *   - a webhook replayed, or arriving late, changes nothing
 *   - cross-tenant reads return zero rows
 *   - Route refusing, or not answering, is recorded and retried safely
 * and the happy path under each, so a refusal cannot pass by refusing everybody.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_ckyc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';

let owner;
let app;
let base;
let db;
let fake;
let LoggingOtpSender;
let creatorKycBlock;
const token = {};
const id = {};

/** What the fake Route does next, and everything it was sent. */
const route = { mode: 'ok', accounts: 0 };
const seen = [];

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, body });
      response.setHeader('content-type', 'application/json');
      if (route.mode === 'hang') return; // never answered; the client's deadline ends it
      if (route.mode === 'refuse') {
        // A refusal that quotes back what it was sent, as some do.
        const sent = body ? JSON.parse(body) : {};
        response.statusCode = 400;
        response.end(
          JSON.stringify({
            error: {
              description: `The PAN ${sent.legal_info?.pan ?? sent.kyc?.pan ?? ''} could not be verified ${sent.settlements?.account_number ?? ''}`,
            },
          }),
        );
        return;
      }
      const url = request.url ?? '';
      if (request.method === 'POST' && url === '/v2/accounts') {
        route.accounts += 1;
        response.end(JSON.stringify({ id: `acc_${randomUUID().replaceAll('-', '').slice(0, 14)}`, status: 'created' }));
        return;
      }
      if (request.method === 'POST' && /^\/v2\/accounts\/acc_[^/]+\/stakeholders$/.test(url)) {
        response.end(JSON.stringify({ id: `sth_${randomUUID().slice(0, 8)}` }));
        return;
      }
      if (request.method === 'POST' && /^\/v2\/accounts\/acc_[^/]+\/products$/.test(url)) {
        response.end(JSON.stringify({ id: `acc_prd_${randomUUID().slice(0, 8)}`, activation_status: 'requested' }));
        return;
      }
      if (request.method === 'PATCH' && /^\/v2\/accounts\/acc_[^/]+\/products\/[^/]+$/.test(url)) {
        response.end(JSON.stringify({ id: url.split('/').pop(), activation_status: 'under_review' }));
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
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.RAZORPAY_TIMEOUT_MS = '800';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  db = new DatabaseService();
  ({ creatorKycBlock } = await import('../dist/payments/creator-kyc-gate.js'));
  await seed(authMod, DatabaseService);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.ops1 = await passwordSignIn('platform', 'ops1@campusos.example');
  token.ops2 = await passwordSignIn('platform', 'ops2@campusos.example');
  token.nocell = await passwordSignIn('platform', 'nocell@campusos.example');
  token.principal = await passwordSignIn('ckyc-school', 'head@school.example');
});

test.after(async () => {
  await app?.close();
  await db?.onModuleDestroy();
  await owner?.end();
  fake?.closeAllConnections?.();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function seed(authMod, DatabaseService) {
  const { AuthService, TokensService } = authMod;
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');

  const person = async (tenantId, name, email) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')", [id.platform]);
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');
  const operator = (
    await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'lms_operator'", [id.platform])
  ).rows[0].id;
  for (const [key, name, email] of [
    ['ops1', 'Gowtham', 'ops1@campusos.example'],
    ['ops2', 'Lakshmi', 'ops2@campusos.example'],
  ]) {
    id[key] = await person(id.platform, name, email);
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
      id.platform,
      id[key],
      operator,
    ]);
  }
  // A platform user whose role holds something, but not creator_kyc.
  id.nocell = await person(id.platform, 'Support only', 'nocell@campusos.example');
  const support = (
    await owner.query(
      "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'support_only', 'Support') RETURNING id",
      [id.platform],
    )
  ).rows[0].id;
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'platform_support', 'A')",
    [id.platform, support],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.platform,
    id.nocell,
    support,
  ]);

  // A school, to prove it reads nothing of a creator's.
  id.school = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('ckyc-school', 'Greenwood') RETURNING id"))
    .rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.school]);
  id.principal = await person(id.school, 'A Head', 'head@school.example');
  const principal = (
    await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [
      id.school,
    ])
  ).rows[0].id;
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'invoicing_payments', 'A')",
    [id.school, principal],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.school,
    id.principal,
    principal,
  ]);
}

// ------------------------------------------------------------------ helpers

let addresses = 0;
const call = async (method, path, { bearer, body } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `198.51.100.${addresses % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function passwordSignIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
async function newCreator(name = 'Meera Krishnan') {
  phones += 1;
  const phone = `+9198222${String(10000 + phones).slice(-5)}`;
  const otp = await call('POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call('POST', 'creator/signup', {
    body: {
      phone,
      code: LoggingOtpSender.lastCodeFor(phone),
      displayName: `${name}'s courses`,
      legalName: name,
      stateCode: '29',
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { phone, tenantId: r.body.tenantId, bearer: r.body.accessToken };
}

let pans = 0;
function details(over = {}) {
  pans += 1;
  const n = String(1000 + pans).slice(-4);
  return {
    legalName: 'Meera Krishnan',
    pan: `ABCP${String.fromCharCode(65 + (pans % 26))}${n}F`,
    accountNumber: `5010012345${n}`,
    ifsc: 'HDFC0001234',
    email: 'meera@example.com',
    address: { street: '12, 4th Cross, Jayanagar', city: 'Bengaluru', postalCode: '560041' },
    ...over,
  };
}

async function submit(creator, body = details()) {
  const r = await call('POST', 'creator/kyc', { bearer: creator.bearer, body });
  return { ...r, sent: body };
}

function signed(payload) {
  const raw = JSON.stringify(payload);
  return { raw, signature: createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex') };
}

async function webhook(payload, { signature } = {}) {
  const s = signed(payload);
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature ?? s.signature },
    body: s.raw,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const routeEvent = (word, account, createdAt = Math.floor(Date.now() / 1000) + 1, requirements) => ({
  entity: 'event',
  event: word === 'suspended' ? 'account.suspended' : `product.route.${word}`,
  created_at: createdAt,
  payload:
    word === 'suspended'
      ? { account: { entity: { id: account, status: 'suspended' } } }
      : { merchant_product: { entity: { merchant_id: account, activation_status: word, requirements } } },
});

async function kycOf(tenantId) {
  return (await owner.query('SELECT * FROM creator_kyc WHERE tenant_id = $1', [tenantId])).rows[0];
}

async function queueEntry(tenantId) {
  return (
    await owner.query('SELECT * FROM creator_kyc_review WHERE tenant_id = $1 AND creator_tenant_id = $2', [
      id.platform,
      tenantId,
    ])
  ).rows[0];
}

async function decide(entryId, body, who = 'ops1') {
  return call('POST', `platform/creators/kyc/${entryId}/decision`, { bearer: token[who], body });
}

/** A creator who is submitted, activated at Route, and approved. */
async function activeCreator() {
  const creator = await newCreator();
  const s = await submit(creator);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const kyc = await kycOf(creator.tenantId);
  assert.equal((await webhook(routeEvent('activated', kyc.route_account_id))).status, 200);
  const entry = await queueEntry(creator.tenantId);
  const ok = await decide(entry.id, { decision: 'approve', revision: entry.revision });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  return { ...creator, entryId: entry.id, account: kyc.route_account_id, sent: s.sent };
}

const seenFrom = (tenantId, sql, params = []) =>
  db.withTenant(tenantId, async (client) => (await client.query(sql, params)).rows.length);

/** Whether a statement in the creator's tenant, as the application, is refused for KYC. */
async function refusedForKyc(tenantId, sql, params = []) {
  try {
    await db.withTenant(tenantId, (client) => client.query(sql, params));
    return false;
  } catch (error) {
    if (/KYC is/.test(error.message)) return true;
    // Only a constraint the bare test row trips after the gate let it past
    // (23502, not null) counts as "not refused"; anything else is a bug.
    if (error.code === '23502' || error.code === '23503') return false;
    // Past the KYC gate an order meets the GST one (0161, S4-PAY-04): a creator
    // with neither a GSTIN nor the declaration opens nothing. Also "not KYC".
    if (/names their GSTIN/.test(error.message)) return false;
    throw error;
  }
}

async function courseIn(tenantId) {
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [tenantId])).rows[0].id;
  const user = (await owner.query('SELECT id FROM app_user WHERE tenant_id = $1', [tenantId])).rows[0].id;
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, status, published_at)
       VALUES ($1, $2, $3, '2026-27', 'published', now()) RETURNING id`,
      [tenantId, branch, `Algebra ${randomUUID().slice(0, 6)}`],
    )
  ).rows[0].id;
  const listing = (
    await owner.query(
      `INSERT INTO course_listing (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
                                   creator_user_id, creator_share_bp)
       VALUES ($1, $2, $3, 49900, 0, '999293', $4, 0) RETURNING id`,
      [tenantId, branch, course, user],
    )
  ).rows[0].id;
  return { branch, listing };
}

// --------------------------------------------------------------- submission

test('a creator submits PAN and bank: Route gets them, this database keeps only the masked facts', async () => {
  const creator = await newCreator();
  const before = await call('GET', 'creator/kyc', { bearer: creator.bearer });
  assert.equal(before.status, 200);
  assert.equal(before.body.state, 'draft');
  assert.equal(before.body.canSell, false);

  const sentBefore = seen.length;
  const r = await submit(creator);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'submitted');
  assert.equal(r.body.canSell, false);
  assert.equal(r.body.revision, 1);
  assert.equal(r.body.panMasked, `XXXXXX${r.sent.pan.slice(-4)}`);
  assert.equal(r.body.bankAccountLast4, r.sent.accountNumber.slice(-4));
  assert.equal(r.body.bankIfsc, 'HDFC0001234');
  assert.match(r.body.routeAccountId, /^acc_/);
  assert.equal(r.body.routeStatus, 'under_review');
  assert.equal(r.body.routeSetUp, true);
  assert.equal(r.body.routeError, null);

  // Route was sent the whole PAN and account number, in four calls.
  const calls = seen.slice(sentBefore);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url.replace(/\/acc_[^/]+/g, '/:id')}`),
    ['POST /v2/accounts', 'POST /v2/accounts/:id/stakeholders', 'POST /v2/accounts/:id/products', 'PATCH /v2/accounts/:id/products/:id'],
  );
  const account = JSON.parse(calls[0].body);
  assert.equal(account.legal_info.pan, r.sent.pan);
  assert.equal(account.reference_id, (await kycOf(creator.tenantId)).id);
  assert.equal(JSON.parse(calls[3].body).settlements.account_number, r.sent.accountNumber);

  // ...and none of it rests here in plain: not the row, not the queue, not the audit trail.
  const everywhere = await owner.query(
    `SELECT (SELECT count(*) FROM creator_kyc k WHERE row_to_json(k)::text ~ $1)
          + (SELECT count(*) FROM creator_kyc_review q WHERE row_to_json(q)::text ~ $1)
          + (SELECT count(*) FROM audit_event a WHERE row_to_json(a)::text ~ $1) AS n`,
    [`${r.sent.pan}|${r.sent.accountNumber}`],
  );
  assert.equal(Number(everywhere.rows[0].n), 0);

  // The row keeps it sealed, bound to this creator: it opens here and nowhere else.
  const { openKycDetails } = await import('../dist/payments/kyc-seal.js');
  const sealed = (await kycOf(creator.tenantId)).details_sealed;
  assert.match(sealed, /^v1\./);
  const kept = openKycDetails(sealed, creator.tenantId);
  assert.equal(kept.pan, r.sent.pan);
  assert.equal(kept.accountNumber, r.sent.accountNumber);
  assert.deepEqual(kept.address, r.sent.address);
  assert.throws(() => openKycDetails(sealed, id.platform));
  assert.throws(() => openKycDetails(sealed, creator.tenantId, { KYC_SEAL_KEY: 'another key' }));

  // The platform's queue has it, masked.
  const entry = await queueEntry(creator.tenantId);
  assert.equal(entry.state, 'submitted');
  assert.equal(entry.pan_masked, r.body.panMasked);
  assert.equal(entry.route_account_id, r.body.routeAccountId);

  // Audited in the creator's tenant.
  const actions = (
    await owner.query('SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE $2 ORDER BY occurred_at', [
      creator.tenantId,
      'creator_kyc.%',
    ])
  ).rows.map((a) => a.action);
  for (const a of [
    'creator_kyc.submitted',
    'creator_kyc.route_account_opened',
    'creator_kyc.route_stakeholder_added',
    'creator_kyc.route_product_requested',
    'creator_kyc.route_settlement_set',
  ]) {
    assert.ok(actions.includes(a), `${a} missing from ${actions}`);
  }
});

test('the database cannot hold a whole PAN', async () => {
  const creator = await newCreator();
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [creator.tenantId])).rows[0].id;
  await assert.rejects(
    owner.query(
      "INSERT INTO creator_kyc (tenant_id, branch_id, pan_masked) VALUES ($1, $2, 'ABCPK1234F')",
      [creator.tenantId, branch],
    ),
    /creator_kyc_pan_masked_shape/,
  );
});

test('a bad PAN or account number is refused before anything is recorded or sent', async () => {
  const creator = await newCreator();
  const sent = seen.length;
  assert.equal((await submit(creator, details({ pan: 'ABCQK1234F' }))).status, 422); // Q is no holder status
  assert.equal((await submit(creator, details({ pan: 'ABC1234' }))).status, 400);
  assert.equal((await submit(creator, details({ accountNumber: '12ab' }))).status, 400);
  assert.equal(seen.length, sent);
  assert.equal(await kycOf(creator.tenantId), undefined);
});

// ------------------------------------------------------ the platform decides

test('approve waits for Route, names the revision, and then puts the creator on sale', async () => {
  const creator = await newCreator();
  await submit(creator);
  const entry = await queueEntry(creator.tenantId);

  const list = await call('GET', 'platform/creators/kyc', { bearer: token.ops1 });
  assert.equal(list.status, 200);
  assert.ok(list.body.some((e) => e.id === entry.id));

  // Route has not activated it.
  const early = await decide(entry.id, { decision: 'approve', revision: entry.revision });
  assert.equal(early.status, 422, JSON.stringify(early.body));
  assert.equal(early.body.code, 'creator_kyc_route_not_active');

  const kyc = await kycOf(creator.tenantId);
  const hook = await webhook(routeEvent('activated', kyc.route_account_id));
  assert.deepEqual(hook.body, { status: 'applied' });
  assert.equal((await kycOf(creator.tenantId)).route_status, 'activated');
  // Activated at Route is not on sale: the platform has not approved.
  assert.equal((await kycOf(creator.tenantId)).state, 'submitted');

  assert.equal((await decide(entry.id, { decision: 'approve' })).status, 422); // no revision
  const stale = await decide(entry.id, { decision: 'approve', revision: entry.revision - 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'creator_kyc_stale');

  const ok = await decide(entry.id, { decision: 'approve', revision: entry.revision });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.state, 'active');

  const mine = await call('GET', 'creator/kyc', { bearer: creator.bearer });
  assert.equal(mine.body.state, 'active');
  assert.equal(mine.body.canSell, true);
  const payout = (await owner.query('SELECT * FROM payout_account WHERE tenant_id = $1', [creator.tenantId])).rows[0];
  assert.equal(payout.status, 'active');
  assert.equal(payout.provider_account_ref, kyc.route_account_id);
  assert.equal(await db.withTenant(creator.tenantId, (c) => creatorKycBlock(c)), null);

  // Approving again is a replay, not a second move.
  const again = await decide(entry.id, { decision: 'approve', revision: entry.revision });
  assert.equal(again.status, 200);
  const decided = await owner.query(
    `SELECT tenant_id, action, actor_label, reason FROM audit_event
      WHERE action IN ('creator_kyc.active', 'creator_kyc.approve', 'creator_kyc.decision_replayed')
        AND (tenant_id = $1 OR (tenant_id = $2 AND entity_id = $3)) ORDER BY occurred_at`,
    [creator.tenantId, id.platform, entry.id],
  );
  const pairs = decided.rows.map((r) => `${r.tenant_id === id.platform ? 'platform' : 'creator'}:${r.action}`);
  assert.deepEqual(pairs, [
    'creator:creator_kyc.active',
    'platform:creator_kyc.approve',
    'creator:creator_kyc.decision_replayed',
    'platform:creator_kyc.decision_replayed',
  ]);
  assert.match(decided.rows[0].actor_label, /Gowtham/);
});

test('asking for information, rejecting and suspending each need a reason the creator reads', async () => {
  const creator = await newCreator();
  const first = await submit(creator);
  const entry = await queueEntry(creator.tenantId);
  for (const decision of ['ask_for_info', 'reject', 'suspend']) {
    const r = await decide(entry.id, { decision, revision: entry.revision });
    assert.equal(r.status, 422, `${decision}: ${JSON.stringify(r.body)}`);
    const blank = await decide(entry.id, { decision, revision: entry.revision, reason: '   ' });
    assert.equal(blank.status, 422);
  }
  assert.equal((await kycOf(creator.tenantId)).state, 'submitted');

  const ask = await decide(entry.id, { decision: 'ask_for_info', revision: entry.revision, reason: 'The PAN name differs.' });
  assert.equal(ask.status, 200, JSON.stringify(ask.body));
  const mine = await call('GET', 'creator/kyc', { bearer: creator.bearer });
  assert.equal(mine.body.state, 'needs_info');
  assert.equal(mine.body.reason, 'The PAN name differs.');

  // The creator answers; the old revision can no longer be decided on.
  const again = await submit(creator, { ...first.sent, legalName: 'Meera K' });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.revision, entry.revision + 1);
  assert.equal(again.body.reason, null);
  const stale = await decide(entry.id, { decision: 'reject', revision: entry.revision, reason: 'Too late' });
  assert.equal(stale.status, 409);

  const reject = await decide(entry.id, { decision: 'reject', revision: entry.revision + 1, reason: 'Not the same person.' });
  assert.equal(reject.status, 200);
  // Rejected is the end: no resubmission, no approval.
  const after = await submit(creator, first.sent);
  assert.equal(after.status, 409);
  assert.equal(after.body.code, 'creator_kyc_rejected');
  assert.equal((await decide(entry.id, { decision: 'approve', revision: entry.revision + 1 })).status, 409);
});

test('a platform user without the creator_kyc cell, a school and a creator are refused the queue', async () => {
  const creator = await newCreator();
  await submit(creator);
  const entry = await queueEntry(creator.tenantId);
  assert.equal((await call('GET', 'platform/creators/kyc', { bearer: token.nocell })).status, 403);
  assert.equal((await decide(entry.id, { decision: 'suspend', reason: 'x' }, 'nocell')).status, 403);
  assert.equal((await call('GET', 'platform/creators/kyc', { bearer: token.principal })).status, 403);
  assert.equal((await call('GET', 'platform/creators/kyc', { bearer: creator.bearer })).status, 403);
  assert.equal((await call('GET', `platform/creators/kyc/${entry.id}`, { bearer: creator.bearer })).status, 403);
  // And a school cannot reach a creator's own route.
  assert.equal((await call('GET', 'creator/kyc', { bearer: token.principal })).status, 403);
  assert.equal((await call('POST', 'creator/kyc', { bearer: token.principal, body: details() })).status, 403);
});

// ------------------------------------------------- no sale unless active

test('every state but active refuses: the API gate, the listing, the order, the payment and the payout account', async () => {
  const states = {};
  states.not_started = await newCreator();
  states.submitted = await newCreator();
  await submit(states.submitted);
  states.needs_info = await newCreator();
  await submit(states.needs_info);
  states.rejected = await newCreator();
  await submit(states.rejected);
  states.suspended = await activeCreator();

  const ask = await queueEntry(states.needs_info.tenantId);
  assert.equal((await decide(ask.id, { decision: 'ask_for_info', revision: ask.revision, reason: 'Blurry' })).status, 200);
  const rej = await queueEntry(states.rejected.tenantId);
  assert.equal((await decide(rej.id, { decision: 'reject', revision: rej.revision, reason: 'Mismatch' })).status, 200);
  assert.equal((await decide(states.suspended.entryId, { decision: 'suspend', reason: 'Chargebacks' })).status, 200);

  const active = await activeCreator();

  for (const [state, creator] of [...Object.entries(states), ['active', active]]) {
    const t = creator.tenantId;
    const k = await kycOf(t);
    assert.equal(k?.state ?? 'not_started', state);
    const live = state === 'active';

    // The API's own refusal, read in the creator's transaction.
    const block = await db.withTenant(t, (c) => creatorKycBlock(c));
    assert.equal(block, live ? null : state, state);

    // 0160's trigger: an order and a payment (refused before any other check)...
    assert.equal(await refusedForKyc(t, 'INSERT INTO course_order (tenant_id) VALUES ($1)', [t]), !live, `order, ${state}`);
    assert.equal(await refusedForKyc(t, 'INSERT INTO payment (tenant_id) VALUES ($1)', [t]), !live, `payment, ${state}`);

    // ...offering a course to the network...
    const { listing } = await courseIn(t);
    assert.equal(
      await refusedForKyc(
        t,
        "UPDATE course_listing SET network_review_state = 'pending', network_revision = network_revision + 1, network_submitted_at = now() WHERE id = $1",
        [listing],
      ),
      !live,
      `listing, ${state}`,
    );

    // ...and an active payout account, whoever writes it.
    const payout = await refusedForKyc(
      t,
      `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
       VALUES ($1, 'razorpay', $2, 'active')
       ON CONFLICT (tenant_id) DO UPDATE SET status = 'active'`,
      [t, k?.route_account_id ?? 'acc_handmade0001'],
    );
    assert.equal(payout, !live, `payout, ${state}`);
  }

  // Active, but not into an account the KYC does not name.
  await assert.rejects(
    db.withTenant(active.tenantId, (c) =>
      c.query("UPDATE payout_account SET provider_account_ref = 'acc_someoneelse01' WHERE tenant_id = $1", [
        active.tenantId,
      ]),
    ),
    /linked account their KYC names/,
  );

  // A school is untouched by any of it.
  assert.equal(await db.withTenant(id.school, (c) => creatorKycBlock(c)), null);
});

test('suspending takes a creator off sale at once, and approving reinstates them', async () => {
  const creator = await activeCreator();
  const s = await decide(creator.entryId, { decision: 'suspend', reason: 'Under investigation' });
  assert.equal(s.status, 200);
  assert.equal((await owner.query('SELECT status FROM payout_account WHERE tenant_id = $1', [creator.tenantId])).rows[0].status, 'suspended');
  const entry = await queueEntry(creator.tenantId);
  const back = await decide(creator.entryId, { decision: 'approve', revision: entry.revision });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal((await owner.query('SELECT status FROM payout_account WHERE tenant_id = $1', [creator.tenantId])).rows[0].status, 'active');
  // A suspended creator cannot resubmit their way out.
  await decide(creator.entryId, { decision: 'suspend', reason: 'Again' });
  assert.equal((await submit(creator, creator.sent)).body.code, 'creator_kyc_suspended');
});

// ------------------------------------------------------------ bank change

test('changing the bank account takes the creator off sale until Route and the platform verify it again', async () => {
  const creator = await activeCreator();
  const before = await kycOf(creator.tenantId);
  const accounts = route.accounts;
  const patches = seen.filter((c) => c.method === 'PATCH').length;

  const changed = await submit(creator, { ...creator.sent, accountNumber: '9988776655443', ifsc: 'ICIC0004321' });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.state, 'submitted');
  assert.equal(changed.body.canSell, false);
  assert.equal(changed.body.bankAccountLast4, '5443');
  assert.equal(changed.body.revision, before.revision + 1);
  assert.equal(changed.body.routeAccountId, before.route_account_id);
  // The same linked account; only the settlement account was sent again.
  assert.equal(route.accounts, accounts);
  assert.equal(seen.filter((c) => c.method === 'PATCH').length, patches + 1);
  assert.equal((await owner.query('SELECT status FROM payout_account WHERE tenant_id = $1', [creator.tenantId])).rows[0].status, 'pending');
  assert.equal(await db.withTenant(creator.tenantId, (c) => creatorKycBlock(c)), 'submitted');
  assert.ok(
    (await owner.query("SELECT 1 FROM audit_event WHERE tenant_id = $1 AND action = 'creator_kyc.bank_changed'", [creator.tenantId])).rows.length,
  );

  // Route's earlier "activated" no longer counts: approval waits for the new word.
  const entry = await queueEntry(creator.tenantId);
  assert.equal((await decide(entry.id, { decision: 'approve', revision: entry.revision })).status, 422);
  await webhook(routeEvent('activated', before.route_account_id));
  assert.equal((await decide(entry.id, { decision: 'approve', revision: entry.revision })).status, 200);

  // The PAN is the person: it cannot change under an existing linked account.
  const other = await submit(creator, { ...creator.sent, pan: 'ZZZPZ9999Z' });
  assert.equal(other.status, 409);
  assert.equal(other.body.code, 'creator_kyc_pan_fixed');
  // A bank change straight in the database, without a submission, is refused.
  await assert.rejects(
    db.withTenant(creator.tenantId, (c) => c.query("UPDATE creator_kyc SET bank_account_last4 = '0000'")),
    /change only by submitting/,
  );
});

// ---------------------------------------------------------------- webhooks

test('a Route webhook moves the state once: a replay or a late event changes nothing', async () => {
  const creator = await newCreator();
  const submitted = await submit(creator);
  const kyc = await kycOf(creator.tenantId);
  const event = routeEvent('needs_clarification', kyc.route_account_id, undefined, [
    { field_reference: 'settlements.account_number', reason_code: 'document_unclear' },
  ]);

  const first = await webhook(event);
  assert.deepEqual(first.body, { status: 'applied' });
  const moved = await kycOf(creator.tenantId);
  assert.equal(moved.state, 'needs_info');
  assert.match(moved.reason, /settlements\.account_number: document_unclear/);
  assert.equal(moved.state_changed_by_label, 'Razorpay Route');

  const replay = await webhook(event);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, { status: 'ignored' });
  const after = await kycOf(creator.tenantId);
  assert.equal(after.updated_at.getTime(), moved.updated_at.getTime());

  // The creator answers. A needs-clarification event from before that is old news.
  assert.equal((await submit(creator, submitted.sent)).status, 200);
  const late = await webhook(routeEvent('needs_clarification', kyc.route_account_id, Math.floor(Date.now() / 1000) - 3600));
  assert.deepEqual(late.body, { status: 'ignored' });
  assert.equal((await kycOf(creator.tenantId)).state, 'submitted');

  // Route rejecting and suspending move the state too, with a reason.
  await webhook(routeEvent('rejected', kyc.route_account_id));
  const rejected = await kycOf(creator.tenantId);
  assert.equal(rejected.state, 'rejected');
  assert.match(rejected.reason, /Route rejected/);
  assert.equal((await queueEntry(creator.tenantId)).state, 'rejected');

  const replays = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action IN ('creator_kyc.webhook_replayed', 'creator_kyc.webhook_stale')",
    [creator.tenantId],
  );
  assert.equal(replays.rows[0].n, 2);
});

test('a webhook with a bad signature, or for an account nobody has, changes nothing', async () => {
  const creator = await activeCreator();
  const bad = await webhook(routeEvent('suspended', creator.account), { signature: 'ab'.repeat(32) });
  assert.equal(bad.status, 401);
  const unknown = await webhook(routeEvent('suspended', 'acc_nobodyhas0001'));
  assert.deepEqual(unknown.body, { status: 'unknown' });
  assert.equal((await kycOf(creator.tenantId)).state, 'active');

  // Route suspending an active creator takes them off sale.
  assert.deepEqual((await webhook(routeEvent('suspended', creator.account))).body, { status: 'applied' });
  assert.equal((await kycOf(creator.tenantId)).state, 'suspended');
  assert.equal((await owner.query('SELECT status FROM payout_account WHERE tenant_id = $1', [creator.tenantId])).rows[0].status, 'suspended');
});

// ----------------------------------------------------------- Route failing

test('Route refusing is recorded without the PAN it quoted back, and submitting again resumes', async () => {
  const creator = await newCreator();
  route.mode = 'refuse';
  let r;
  try {
    r = await submit(creator);
  } finally {
    route.mode = 'ok';
  }
  assert.equal(r.status, 502, JSON.stringify(r.body));
  assert.ok(!JSON.stringify(r.body).includes(r.sent.pan), 'the answer quoted the PAN');
  const kyc = await kycOf(creator.tenantId);
  assert.equal(kyc.state, 'submitted');
  assert.equal(kyc.route_account_id, null);
  assert.match(kyc.route_error, /Route refused/);
  assert.ok(!kyc.route_error.includes(r.sent.pan));
  assert.ok(kyc.route_error.includes('[PAN]'));
  const leaked = await owner.query('SELECT count(*)::int AS n FROM audit_event a WHERE row_to_json(a)::text ~ $1', [r.sent.pan]);
  assert.equal(leaked.rows[0].n, 0);

  const accounts = route.accounts;
  const retry = await submit(creator, r.sent);
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(retry.body.routeError, null);
  assert.equal(retry.body.routeSetUp, true);
  assert.equal(route.accounts, accounts + 1);
});

test('Route not answering is a 503, and the retry resumes without a second account', async () => {
  const creator = await newCreator();
  const first = await submit(creator);
  assert.equal(first.status, 200);
  const made = await kycOf(creator.tenantId);
  // Route's ids, once recorded, cannot be rewritten - not even by the owner.
  await assert.rejects(
    owner.query('UPDATE creator_kyc SET route_product_id = NULL WHERE tenant_id = $1', [creator.tenantId]),
    /do not change once recorded/,
  );

  // A bank change whose settlement call hangs.
  route.mode = 'hang';
  let r;
  try {
    r = await submit(creator, { ...first.sent, ifsc: 'SBIN0000001' });
  } finally {
    route.mode = 'ok';
  }
  assert.equal(r.status, 503, JSON.stringify(r.body));
  const kyc = await kycOf(creator.tenantId);
  assert.equal(kyc.state, 'submitted');
  assert.match(kyc.route_error, /did not answer/);
  assert.equal(kyc.route_account_id, made.route_account_id);

  const accounts = route.accounts;
  const retry = await submit(creator, { ...first.sent, ifsc: 'SBIN0000001' });
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(route.accounts, accounts, 'a second linked account was opened');
  assert.equal(retry.body.routeAccountId, made.route_account_id);
});

/** Submits with no Route keys on the deployment, as on a laptop or a pilot without Razorpay. */
async function submitWithoutKeys(creator, body = details()) {
  const keyId = process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_ID;
  try {
    return await submit(creator, body);
  } finally {
    process.env.RAZORPAY_KEY_ID = keyId;
  }
}

test('with no Route keys the submission is kept and says so, and connect sends it once keys exist', async () => {
  const creator = await newCreator();
  const accounts = route.accounts;
  const r = await submitWithoutKeys(creator);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'submitted');
  assert.match(r.body.routeError, /not configured/);
  assert.equal(r.body.routeAccountId, null);
  assert.equal(route.accounts, accounts, 'Route was called without keys');
  assert.match((await kycOf(creator.tenantId)).details_sealed, /^v1\./);

  // Keys now exist: connecting sends what was kept, with nothing typed again.
  const c = await call('POST', 'creator/kyc/connect', { bearer: creator.bearer });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(route.accounts, accounts + 1);
  assert.equal(c.body.routeError, null);
  assert.equal(c.body.routeSetUp, true);
  const opened = seen.filter((x) => x.method === 'POST' && x.url === '/v2/accounts').at(-1);
  assert.equal(JSON.parse(opened.body).legal_info.pan, r.sent.pan);
  assert.ok(
    (await owner.query("SELECT 1 FROM audit_event WHERE tenant_id = $1 AND action = 'creator_kyc.route_resent'", [creator.tenantId]))
      .rows.length,
  );

  // Connecting again resumes; it never opens a second account.
  const again = await call('POST', 'creator/kyc/connect', { bearer: creator.bearer });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(route.accounts, accounts + 1);
});

test('a reviewer can send a creator’s kept details to Route for them', async () => {
  const creator = await newCreator();
  await submitWithoutKeys(creator);
  const entry = await queueEntry(creator.tenantId);
  assert.equal((await call('POST', `platform/creators/kyc/${entry.id}/connect`, { bearer: token.nocell })).status, 403);
  const r = await call('POST', `platform/creators/kyc/${entry.id}/connect`, { bearer: token.ops1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.routeAccountId);
  const trail = (
    await owner.query(
      "SELECT tenant_id, actor_label FROM audit_event WHERE action = 'creator_kyc.route_resent' AND (tenant_id = $1 OR entity_id = $2)",
      [creator.tenantId, entry.id],
    )
  ).rows;
  assert.ok(trail.some((a) => a.tenant_id === creator.tenantId && /Realtime Schools/.test(a.actor_label)), JSON.stringify(trail));
  assert.ok(trail.some((a) => a.tenant_id === id.platform), JSON.stringify(trail));
});

test('connect refuses a KYC that is not waiting, or one submitted before details were kept', async () => {
  const fresh = await newCreator();
  assert.equal((await call('POST', 'creator/kyc/connect', { bearer: fresh.bearer })).status, 404);

  const old = await newCreator();
  await submitWithoutKeys(old);
  await owner.query('ALTER TABLE creator_kyc DISABLE TRIGGER creator_kyc_guard');
  try {
    await owner.query('UPDATE creator_kyc SET details_sealed = NULL WHERE tenant_id = $1', [old.tenantId]);
  } finally {
    await owner.query('ALTER TABLE creator_kyc ENABLE TRIGGER creator_kyc_guard');
  }
  const r = await call('POST', 'creator/kyc/connect', { bearer: old.bearer });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'creator_kyc_details_not_kept');

  const active = await activeCreator();
  const a = await call('POST', 'creator/kyc/connect', { bearer: active.bearer });
  assert.equal(a.status, 409);
  assert.equal(a.body.code, 'creator_kyc_not_submitted');
});

test('a reviewer who decides can read the whole details; every reading is audited in both trails, without the values', async () => {
  const creator = await newCreator();
  const r = await submitWithoutKeys(creator);
  const entry = await queueEntry(creator.tenantId);

  for (const bearer of [token.nocell, token.principal, creator.bearer]) {
    assert.equal((await call('POST', `platform/creators/kyc/${entry.id}/reveal`, { bearer })).status, 403);
  }

  const response = await fetch(`${base}/v1/platform/creators/kyc/${entry.id}/reveal`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token.ops2}` },
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  const shown = await response.json();
  assert.equal(shown.pan, r.sent.pan);
  assert.equal(shown.accountNumber, r.sent.accountNumber);
  assert.equal(shown.ifsc, r.sent.ifsc);
  assert.equal(shown.email, r.sent.email);
  assert.deepEqual(shown.address, r.sent.address);
  assert.equal(shown.revision, 1);

  const trail = (
    await owner.query(
      "SELECT tenant_id, actor_label, row_to_json(a)::text AS raw FROM audit_event a WHERE action = 'creator_kyc.details_revealed' AND (tenant_id = $1 OR entity_id = $2)",
      [creator.tenantId, entry.id],
    )
  ).rows;
  assert.ok(trail.some((a) => a.tenant_id === creator.tenantId && /Lakshmi/.test(a.actor_label)), JSON.stringify(trail));
  assert.ok(trail.some((a) => a.tenant_id === id.platform), JSON.stringify(trail));
  for (const a of trail) {
    assert.ok(!a.raw.includes(r.sent.pan) && !a.raw.includes(r.sent.accountNumber), 'a value reached the audit trail');
  }
});

test('the kept details change only by submitting, and are never anything but sealed', async () => {
  const creator = await activeCreator();
  await assert.rejects(
    owner.query("UPDATE creator_kyc SET details_sealed = 'v1.AAAA.AAAA.AAAA' WHERE tenant_id = $1", [creator.tenantId]),
    /change only by submitting/,
  );
  const other = await newCreator();
  await submitWithoutKeys(other);
  await assert.rejects(
    owner.query("UPDATE creator_kyc SET details_sealed = 'ABCPK1234F' WHERE tenant_id = $1", [other.tenantId]),
    /creator_kyc_details_sealed_shape/,
  );
});

// ------------------------------------------------------- cross-tenant reads

test('cross-tenant: creator vs creator, creator vs school, and the queue, all zero rows', async () => {
  const a = await newCreator();
  const b = await newCreator('Ravi Kumar');
  await submit(a);
  await submit(b);

  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM creator_kyc'), 1);
  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM creator_kyc WHERE tenant_id = $1', [b.tenantId]), 0);
  assert.equal(await seenFrom(b.tenantId, 'SELECT id FROM creator_kyc WHERE tenant_id = $1', [a.tenantId]), 0);
  assert.equal(await seenFrom(id.school, 'SELECT id FROM creator_kyc'), 0);
  assert.equal(await seenFrom(id.platform, 'SELECT id FROM creator_kyc'), 0);
  // The queue is the platform's alone.
  assert.ok((await seenFrom(id.platform, 'SELECT id FROM creator_kyc_review')) >= 2);
  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM creator_kyc_review'), 0);
  assert.equal(await seenFrom(id.school, 'SELECT id FROM creator_kyc_review'), 0);

  // Each creator's own route reads their own.
  const mineA = await call('GET', 'creator/kyc', { bearer: a.bearer });
  const mineB = await call('GET', 'creator/kyc', { bearer: b.bearer });
  assert.notEqual(mineA.body.routeAccountId, mineB.body.routeAccountId);
  assert.equal(mineA.body.routeAccountId, (await kycOf(a.tenantId)).route_account_id);

  // A row cannot be written into another kind of tenant.
  const branch = (await owner.query('SELECT id FROM branch WHERE tenant_id = $1', [id.school])).rows[0].id;
  await assert.rejects(
    db.withTenant(id.school, (c) =>
      c.query("INSERT INTO creator_kyc (tenant_id, branch_id) VALUES ($1, $2)", [id.school, branch]),
    ),
    /tenant of kind creator/,
  );
  // And a linked account is one creator's.
  await assert.rejects(
    owner.query('UPDATE creator_kyc SET route_account_id = $1 WHERE tenant_id = $2', [
      (await kycOf(a.tenantId)).route_account_id,
      b.tenantId,
    ]),
    /creator_kyc_route_account_unique|does not change/,
  );
});
