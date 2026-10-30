import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Course doubts (S4-API-35), against the real application and database, on
 * real sales (Route as a fake HTTP server, as the payouts test does), so a
 * lesson is checked through the buyer's live seat at the seller.
 *
 * What must never happen:
 *
 * - someone who does not hold the course reading or writing its doubts;
 * - a lesson from outside the course on a doubt;
 * - a replayed write making a second doubt or comment;
 * - anyone but the asker or the creator marking the answer;
 * - one creator reading or answering another's doubts;
 * - a hidden doubt or comment shown to others, or still counted or marked;
 * - any of it without an audit row, or a doubt read from a seller's tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_doubt_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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


// ==================================================================== doubts

test('two creators, a course on the shelf, and two buyers who paid for it', async () => {
  id.meera = await creator('Meera');
  id.ravi = await creator('Ravi');
  id.entry = await onTheShelf(id.meera, 'Fractions without fear');
  id.pAsha = (await sale('asha', id.entry)).purchaseId;
  id.pBala = (await sale('bala', id.entry)).purchaseId;
});

const P = (who) => (who === 'asha' ? id.pAsha : id.pBala);
const key = () => `k-${randomUUID()}`;
const ask = (who, body) => call('POST', `open/purchases/${P(who)}/doubts`, { bearer: token[who], body: { idempotencyKey: key(), ...body } });

test('a buyer asks on the course and on a lesson; a replay is the same doubt; a stranger lesson is refused', async () => {
  const general = await ask('asha', { title: 'What is a unit fraction?', body: 'Is 1/1 a unit fraction?' });
  assert.equal(general.status, 201, general.text);
  assert.deepEqual([general.body.authorName, general.body.mine, general.body.lessonId, general.body.commentCount], ['Learner', true, null, 0]);
  id.d1 = general.body.id;

  const k = key();
  const onLesson = await call('POST', `open/purchases/${id.pAsha}/doubts`, {
    bearer: token.asha,
    body: { title: 'Halves of halves', body: 'Why is 1/2 of 1/2 smaller?', lessonId: id.meera.lesson, idempotencyKey: k },
  });
  assert.equal(onLesson.status, 201, onLesson.text);
  assert.deepEqual([onLesson.body.lessonId, onLesson.body.lessonTitle], [id.meera.lesson, 'Fractions']);
  id.d2 = onLesson.body.id;
  const replay = await call('POST', `open/purchases/${id.pAsha}/doubts`, {
    bearer: token.asha,
    body: { title: 'Halves of halves', body: 'Why is 1/2 of 1/2 smaller?', lessonId: id.meera.lesson, idempotencyKey: k },
  });
  assert.equal(replay.body.id, id.d2, 'the same key is the same doubt');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM market_doubt WHERE idempotency_key = $1', [k])).rows[0].n, 1);

  assert.equal((await ask('asha', { title: 'x', body: 'too short a title' })).status, 400);
  assert.equal((await ask('asha', { title: 'Another lesson', body: 'b', lessonId: randomUUID() })).status, 404);
  // Someone who does not hold the course cannot use another's purchase.
  assert.equal((await call('POST', `open/purchases/${id.pAsha}/doubts`, { bearer: token.chitra, body: { title: 'Mine?', body: 'b', idempotencyKey: key() } })).status, 404);
  assert.equal((await call('GET', `open/purchases/${id.pAsha}/doubts`, { bearer: token.chitra })).status, 404);
  assert.equal((await call('GET', `open/purchases/${id.pAsha}/doubts`)).status, 401);
});

test('another buyer reads the course’s doubts, filtered, searched, sorted and counted', async () => {
  await ask('bala', { title: 'Mixed numbers', body: 'How do I turn 7/2 into a mixed number?' });
  const all = await call('GET', `open/purchases/${id.pBala}/doubts`, { bearer: token.bala });
  assert.equal(all.status, 200, all.text);
  assert.equal(all.body.total, 3);
  assert.deepEqual(all.body.facets, { answered: 0, unanswered: 3 });
  assert.equal(all.body.items.find((d) => d.id === id.d1).mine, false);

  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts?lessonId=${id.meera.lesson}`, { bearer: token.bala })).body.total, 1);
  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts?mine=true`, { bearer: token.bala })).body.total, 1);
  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts?q=UNIT`, { bearer: token.bala })).body.items[0].id, id.d1);
  const paged = await call('GET', `open/purchases/${id.pBala}/doubts?pageSize=2&page=2&sort=oldest`, { bearer: token.bala });
  assert.deepEqual([paged.body.items.length, paged.body.total], [1, 3]);
  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts?sort=loudest`, { bearer: token.bala })).status, 400);
});

test('comments from a buyer and from the creator, marked; the asker marks the answer, nobody else', async () => {
  const c1 = await call('POST', `open/purchases/${id.pBala}/doubts/${id.d1}/comments`, {
    bearer: token.bala,
    body: { body: 'I think 1/1 is just one.', idempotencyKey: 'bala-c1-0001' },
  });
  assert.equal(c1.status, 201, c1.text);
  await call('POST', `open/purchases/${id.pBala}/doubts/${id.d1}/comments`, { bearer: token.bala, body: { body: 'I think 1/1 is just one.', idempotencyKey: 'bala-c1-0001' } });

  const byTeacher = await call('POST', `creator/doubts/${id.d1}/comments`, {
    bearer: id.meera.bearer,
    body: { body: 'Yes: 1/1 has a numerator of 1, so it is a unit fraction - and it equals one whole.', idempotencyKey: 'meera-c1-0001' },
  });
  assert.equal(byTeacher.status, 201, byTeacher.text);
  const teacherComment = byTeacher.body.comments.find((c) => c.authorKind === 'creator');
  assert.equal(teacherComment.authorName, 'Meera teaches');
  assert.equal(byTeacher.body.commentCount, 2, 'a replayed comment is not a second one');

  const answerId = teacherComment.id;
  assert.equal((await call('POST', `open/purchases/${id.pBala}/doubts/${id.d1}/answer`, { bearer: token.bala, body: { commentId: answerId } })).status, 403);
  const marked = await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d1}/answer`, { bearer: token.asha, body: { commentId: answerId } });
  assert.equal(marked.status, 200, marked.text);
  assert.equal(marked.body.answered, true);
  assert.equal(marked.body.comments.find((c) => c.id === answerId).isAnswer, true);
  assert.equal((await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d1}/answer`, { bearer: token.asha, body: { commentId: randomUUID() } })).status, 404);

  const answered = await call('GET', `open/purchases/${id.pBala}/doubts?answered=true`, { bearer: token.bala });
  assert.deepEqual([answered.body.total, answered.body.facets.answered, answered.body.facets.unanswered], [1, 1, 2]);
  const busiest = await call('GET', `open/purchases/${id.pBala}/doubts?sort=most_comments`, { bearer: token.bala });
  assert.equal(busiest.body.items[0].id, id.d1);
  id.teacherComment = answerId;
});

test('the creator: only their courses’ doubts, filtered; another creator sees and answers none', async () => {
  const mine = await call('GET', 'creator/doubts', { bearer: id.meera.bearer });
  assert.equal(mine.status, 200, mine.text);
  assert.equal(mine.body.total, 3);
  assert.equal(mine.body.items[0].courseTitle, 'Fractions without fear');
  assert.equal((await call('GET', `creator/doubts?answered=false&entryId=${id.entry}`, { bearer: id.meera.bearer })).body.total, 2);
  assert.equal((await call('GET', 'creator/doubts?q=fractions', { bearer: id.meera.bearer })).body.total, 3, 'the course title is searched');
  const thread = await call('GET', `creator/doubts/${id.d1}`, { bearer: id.meera.bearer });
  assert.equal(thread.body.mayMarkAnswer, true);
  const unmarked = await call('POST', `creator/doubts/${id.d1}/answer`, { bearer: id.meera.bearer, body: { commentId: null } });
  assert.equal(unmarked.body.answered, false);
  await call('POST', `creator/doubts/${id.d1}/answer`, { bearer: id.meera.bearer, body: { commentId: id.teacherComment } });

  assert.equal((await call('GET', 'creator/doubts', { bearer: id.ravi.bearer })).body.total, 0);
  assert.equal((await call('GET', `creator/doubts/${id.d1}`, { bearer: id.ravi.bearer })).status, 404);
  assert.equal((await call('POST', `creator/doubts/${id.d1}/comments`, { bearer: id.ravi.bearer, body: { body: 'Hi', idempotencyKey: 'ravi-0000001' } })).status, 404);
  assert.equal((await call('GET', 'creator/doubts', { bearer: token.asha })).status, 403);
});

test('a report reaches the platform; hiding a comment drops it and its answer mark; hiding a doubt takes it off the course', async () => {
  const thread = await call('GET', `open/purchases/${id.pBala}/doubts/${id.d1}`, { bearer: token.bala });
  const balaComment = thread.body.comments.find((c) => c.mine);
  const reported = await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d1}/reports`, { bearer: token.asha, body: { reason: 'spam', commentId: balaComment.id } });
  assert.equal(reported.status, 201, reported.text);
  assert.equal((await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d1}/reports`, { bearer: token.asha, body: { reason: 'spam', commentId: balaComment.id } })).status, 409);
  assert.equal((await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d1}/reports`, { bearer: token.asha, body: { reason: 'rude' } })).status, 400);

  assert.equal((await call('GET', 'platform/market/doubt-reports', { bearer: token.nocell })).status, 403);
  const queue = await call('GET', 'platform/market/doubt-reports', { bearer: token.operator });
  assert.equal(queue.status, 200, queue.text);
  assert.equal(queue.body.items[0].text, 'I think 1/1 is just one.');

  // Hide the teacher's answer: off the thread, uncounted, and no longer the answer.
  const hid = await call('POST', `platform/market/doubts/${id.d1}/comments/${id.teacherComment}/hide`, { bearer: token.operator, body: { reason: 'Testing the answer path' } });
  assert.equal(hid.status, 200, hid.text);
  const after = await call('GET', `open/purchases/${id.pBala}/doubts/${id.d1}`, { bearer: token.bala });
  assert.deepEqual([after.body.commentCount, after.body.answered, after.body.comments.length], [1, false, 1]);

  const hidReported = await call('POST', `platform/market/doubts/${id.d1}/comments/${balaComment.id}/hide`, { bearer: token.operator, body: { reason: 'Spam' } });
  assert.equal(hidReported.status, 200);
  assert.equal((await call('GET', 'platform/market/doubt-reports', { bearer: token.operator })).body.total, 0, 'the report is actioned');

  const down = await call('POST', `platform/market/doubts/${id.d2}/hide`, { bearer: token.operator, body: { reason: 'Personal details' } });
  assert.equal(down.status, 200);
  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts/${id.d2}`, { bearer: token.bala })).status, 404);
  const own = await call('GET', `open/purchases/${id.pAsha}/doubts/${id.d2}`, { bearer: token.asha });
  assert.equal(own.body.status, 'hidden', 'the asker still sees their own, marked');
  assert.equal((await call('POST', `open/purchases/${id.pAsha}/doubts/${id.d2}/comments`, { bearer: token.asha, body: { body: 'Hello?', idempotencyKey: 'asha-c-00001' } })).status, 409);
  assert.equal((await call('GET', `open/purchases/${id.pBala}/doubts`, { bearer: token.bala })).body.total, 2);

  const audit = await owner.query(
    "SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'market_doubt.%'",
    [id.open],
  );
  const actions = new Set(audit.rows.map((r) => r.action));
  for (const a of ['market_doubt.asked', 'market_doubt.commented', 'market_doubt.answered', 'market_doubt.reported', 'market_doubt.hidden', 'market_doubt.comment_hidden']) {
    assert.ok(actions.has(a), a);
  }
});

test('doubts stay in the open tenant: a seller tenant reads none of them directly', async () => {
  const c = new pg.Client({ connectionString: appUrl.toString() });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.tenant_id', $1, true)", [id.meera.tenantId]);
    for (const t of ['market_doubt', 'market_doubt_comment', 'market_doubt_report']) {
      assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, t);
    }
    await c.query('ROLLBACK');
  } finally {
    await c.end();
  }
});
