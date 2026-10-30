import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A network buyer plays what they bought (S3-API-52, ADR-0014), against the
 * real application.
 *
 * What must never happen:
 *
 * - a lesson playing for anybody but the learner who paid for it - not
 *   another open learner, not before the capture, not after a refund;
 * - a grant for a lesson outside the course the seat is for;
 * - the seller's tenant learning anything about the buyer's watching: no
 *   progress row, no audit row, nothing naming them (C6);
 * - a buyer losing playback because the seller withdrew the course or left
 *   (C8);
 * - watched_bp, which the refund promise reads, going down or being wrong;
 * - a progress write without its audit row in the open tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_netplay_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
const SELLER_GSTIN = '33AAATG0001A1ZZ';
const FILM = Buffer.from('not really an mp4, but bytes all the same');

let owner;
let app;
let base;
let fake;
let storageDir;
let LoggingOtpSender;
const id = {};
const token = {};

test.before(async () => {
  fake = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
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
      const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url ?? '');
      if (request.method === 'POST' && refund) {
        response.end(
          JSON.stringify({ id: `rfnd_${randomUUID().slice(0, 8)}`, payment_id: refund[1], status: 'processed' }),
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

  storageDir = await mkdtemp(join(tmpdir(), 'ais-netplay-'));
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.STORAGE_DIR = storageDir;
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

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.seller = await school(auth, 'play-seller', 'Greenwood Public');
  id.elsewhere = await school(auth, 'play-elsewhere', 'Riverdale High');
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, id.platform, 'Reviewer Ravi', 'ops@aischool.example', 'platform_operator');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.seller = await signIn('play-seller', 'head@play-seller.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  token.learner = await openSignUp('+919822100001', 'Priya Learner');
  token.other = await openSignUp('+919822100002', 'Other Learner');
  id.learnerUser = (
    await owner.query('SELECT id FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, '+919822100001'])
  ).rows[0].id;
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await new Promise((resolve) => fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
});

async function person(auth, tenantId, name, email, roleKey, cells = []) {
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, email],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    roleKey,
  ]);
  for (const [module, level] of cells) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, r.rows[0].id, module, level],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u.rows[0].id, r.rows[0].id],
  );
  return u.rows[0].id;
}

async function lessonRow(tenantId, branchId, classId, head, title, durationSeconds, kind = 'video') {
  const key = kind === 'video' ? `${tenantId}/content/${randomUUID()}` : null;
  if (key) {
    await mkdir(dirname(join(storageDir, key)), { recursive: true });
    await writeFile(join(storageDir, key), FILM);
    await writeFile(join(storageDir, `${key}.type`), 'video/mp4', 'utf8');
  }
  return (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, $3, $4, $5, 'staff', $6, $7, 'premium', 'approved', $6, now(), $8, $9)
       RETURNING id`,
      [tenantId, branchId, kind, title, classId, head, durationSeconds, key, key ? 'video/mp4' : null],
    )
  ).rows[0].id;
}

/** A ready seller with a published course of two films (600 s and 400 s) and a page of notes. */
async function school(auth, slug, name) {
  const tenantId = (
    await owner.query("INSERT INTO tenant (slug, name, gstin, state_code) VALUES ($1, $2, $3, '33') RETURNING id", [
      slug,
      name,
      SELLER_GSTIN,
    ])
  ).rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, `acc_${slug.replaceAll('-', '_')}`],
  );
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', app_financial_year(now()), 'TX')`,
    [tenantId, branchId],
  );
  const classId = (
    await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
      [tenantId, branchId, YEAR],
    )
  ).rows[0].id;
  const head = await person(auth, tenantId, `Head of ${name}`, `head@${slug}.example`, 'principal', [
    ['smart_lms', 'A'],
    ['course_purchases', 'W'],
    ['invoicing_payments', 'A'],
  ]);
  const first = await lessonRow(tenantId, branchId, classId, head, 'Quadratics', 600);
  const second = await lessonRow(tenantId, branchId, classId, head, 'Completing the square', 400);
  const notes = await lessonRow(tenantId, branchId, classId, head, 'Formula sheet', null, 'notes');
  // Approved, in the library, and in no course: a grant for it must be refused.
  const outside = await lessonRow(tenantId, branchId, classId, head, 'Not in this course', 300);
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, summary, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, 'Quadratics masterclass', 'Every method, worked.', $4, $5, 'published', now())
       RETURNING id`,
      [tenantId, branchId, classId, YEAR, head],
    )
  ).rows[0].id;
  for (const [position, lesson] of [first, second, notes].entries()) {
    await owner.query(
      `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
       VALUES ($1, $2, $3, $4, 'Foundations')`,
      [tenantId, course, lesson, position + 1],
    );
  }
  return { tenantId, branchId, head, first, second, notes, outside, course };
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.8.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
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
  return { status: response.status, body };
};
const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body ?? {});
const put = (who, path, body) => call(who, 'PUT', path, body);

async function signIn(tenantSlug, email) {
  const r = await call(null, 'POST', 'auth/password', { tenantSlug, email, password: PASSWORD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

async function openSignUp(phone, fullName) {
  const otp = await call(null, 'POST', 'open/signup/otp', { phone });
  assert.equal(otp.status, 202, JSON.stringify(otp.body));
  const r = await call(null, 'POST', 'open/signup', { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName, adultConfirmed: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

const capture = async (orderId, amount) => {
  const raw = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
          order_id: orderId,
          amount,
          status: 'captured',
          method: 'upi',
        },
      },
    },
  });
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex'),
    },
    body: raw,
  });
  assert.equal(response.status, 200);
};

const sellerTrail = async () =>
  (await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [id.seller.tenantId])).rows[0]
    .n;

const packet = (contentItemId, fields = {}) => ({
  contentItemId,
  clientTs: new Date().toISOString(),
  idempotencyKey: `p-${randomUUID()}`,
  ...fields,
});

const decodeGrant = (url) => {
  const grant = url.split('/').pop();
  return JSON.parse(Buffer.from(grant.slice(0, grant.lastIndexOf('.')), 'base64url').toString('utf8'));
};

// ================================================================ setup

test('a seller’s course is approved, and the learner opens a purchase of it', async () => {
  const listed = await put('seller', `learning/courses/${id.seller.course}/listing`, {
    pricePaise: 49900,
    gstRateBp: 1800,
    hsnSac: '999293',
    creatorUserId: id.seller.head,
    creatorShareBp: 5000,
  });
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal((await post('seller', `learning/courses/${id.seller.course}/listing/network`)).status, 200);
  const queue = (await get('operator', 'platform/network/reviews')).body;
  assert.equal((await post('operator', `platform/network/reviews/${queue[0].id}/approve`, {})).status, 200);
  id.entry = (await get('learner', 'open/courses')).body[0].id;

  const opened = await post('learner', `open/courses/${id.entry}/purchases`, {});
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  id.purchase = opened.body.purchaseId;
  id.providerOrder = opened.body.orderId;
  id.amount = opened.body.amountPaise;
});

// ============================================================ refusals

test('nothing plays before the payment is captured', async () => {
  const lessons = await get('learner', `open/purchases/${id.purchase}/lessons`);
  assert.equal(lessons.status, 402, JSON.stringify(lessons.body));
  assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.first}/playback`)).status, 402);
  const progress = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.first, { furthestPositionMs: 1000 })],
  });
  assert.equal(progress.status, 402);
  assert.equal(Number((await owner.query('SELECT count(*) FROM network_lesson_progress')).rows[0].count), 0);
});

test('after the capture, the learner lists the seller’s lessons, read through their live seat', async () => {
  await capture(id.providerOrder, id.amount);
  const listed = await get('learner', `open/purchases/${id.purchase}/lessons`);
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.equal(listed.body.courseTitle, 'Quadratics masterclass');
  assert.equal(listed.body.sellerName, 'Greenwood Public');
  assert.equal(listed.body.watchedBp, 0);
  assert.deepEqual(
    listed.body.lessons.map((l) => [l.position, l.title, l.kind, l.durationSeconds, l.hasMedia, l.sectionTitle]),
    [
      [1, 'Quadratics', 'video', 600, true, 'Foundations'],
      [2, 'Completing the square', 'video', 400, true, 'Foundations'],
      [3, 'Formula sheet', 'notes', null, false, 'Foundations'],
    ],
  );
  assert.ok(listed.body.lessons.every((l) => l.progress === null));
});

test('the grant is the usual short one, for the seller’s media, issued to a number and not a person', async () => {
  const grant = await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.first}/playback`);
  assert.equal(grant.status, 200, JSON.stringify(grant.body));
  assert.equal(grant.body.provider, 'file');
  assert.equal(grant.body.contentType, 'video/mp4');
  assert.equal(grant.body.durationSeconds, 600);
  assert.ok(grant.body.expiresInSeconds <= 600);
  const claim = decodeGrant(grant.body.url);
  assert.equal(claim.t, id.seller.tenantId);
  assert.equal(claim.c, id.seller.first);
  const ref = (await owner.query('SELECT ref FROM network_buyer_alias WHERE user_id = $1', [id.learnerUser])).rows[0]
    .ref;
  assert.equal(claim.u, ref, 'issued to the buyer’s number');
  assert.notEqual(claim.u, id.learnerUser);

  // And it redeems: the bytes are the seller's film.
  const film = await fetch(`${base}${grant.body.url}`);
  assert.equal(film.status, 200);
  assert.deepEqual(Buffer.from(await film.arrayBuffer()), FILM);
});

test('a lesson outside the course, or with nothing to play, gets no grant', async () => {
  for (const lesson of [id.seller.outside, id.seller.notes, id.elsewhere.first, randomUUID()]) {
    const r = await get('learner', `open/purchases/${id.purchase}/lessons/${lesson}/playback`);
    assert.equal(r.status, 404, `${lesson}: ${JSON.stringify(r.body)}`);
  }
});

test('a text lesson of the course is read by its buyer, under the seller’s tenant; nothing else is (S4-API-31)', async () => {
  const { tenantId, branchId, head, course } = id.seller;
  const text = (
    await owner.query(
      `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, author_user_id, visibility,
                                 school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'text', 'Reading: roots', 'staff', $3, 'premium', 'approved', $3, now()) RETURNING id`,
      [tenantId, branchId, head],
    )
  ).rows[0].id;
  await owner.query(
    "INSERT INTO content_text (tenant_id, content_item_id, body, word_count) VALUES ($1, $2, '# Roots\n\nTwo of them.', 4)",
    [tenantId, text],
  );
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
     VALUES ($1, $2, $3, 99, 'Foundations')`,
    [tenantId, course, text],
  );
  try {
    const r = await get('learner', `open/purchases/${id.purchase}/lessons/${text}/text`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.body, '# Roots\n\nTwo of them.');
    assert.equal(r.body.wordCount, 4);
    // Not a text lesson, not in the course, not this learner's purchase.
    assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.first}/text`)).status, 404);
    assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.outside}/text`)).status, 404);
    assert.equal((await get('other', `open/purchases/${id.purchase}/lessons/${text}/text`)).status, 404);
  } finally {
    // The course goes back to what the rest of this file counts on.
    await owner.query('DELETE FROM course_item WHERE content_item_id = $1', [text]);
  }
});

test('another learner’s purchase gives nothing, and neither does a school user', async () => {
  assert.equal((await get('other', `open/purchases/${id.purchase}/lessons`)).status, 404);
  assert.equal((await get('other', `open/purchases/${id.purchase}/lessons/${id.seller.first}/playback`)).status, 404);
  const wrote = await post('other', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.first, { furthestPositionMs: 600000, completed: true })],
  });
  assert.equal(wrote.status, 404);
  assert.equal(Number((await owner.query('SELECT count(*) FROM network_lesson_progress')).rows[0].count), 0);

  // A school's own user is not an open learner, whatever their roles.
  assert.equal((await get('seller', `open/purchases/${id.purchase}/lessons`)).status, 403);
  // Nobody at all.
  assert.equal((await get(null, `open/purchases/${id.purchase}/lessons`)).status, 401);
  // Not a purchase id.
  assert.equal((await get('learner', 'open/purchases/not-a-uuid/lessons')).status, 400);
});

// ============================================================== progress

test('progress is kept in the open tenant, clamped, and moves watched_bp - which only rises', async () => {
  const before = await sellerTrail();

  // 300 s of the 600 s film reached: 300/1000 of the course's running time.
  let r = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.first, { furthestPositionMs: 300000, watchedMs: 120000 })],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.watchedBp, 3000);
  assert.equal(r.body.records[0].furthestPositionMs, 300000);

  // A late, earlier packet does not rewind; a position past the end is the end.
  r = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [
      packet(id.seller.first, { furthestPositionMs: 10000 }),
      packet(id.seller.second, { furthestPositionMs: 9_999_999 }),
    ],
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.records[0].furthestPositionMs, 300000);
  assert.equal(r.body.records[1].furthestPositionMs, 400000);
  // 300 + 400 of 1000 seconds.
  assert.equal(r.body.watchedBp, 7000);

  // Time spent counts where it is more than the position reached; a finished
  // lesson counts in full. 600 + 400 of 1000.
  r = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.first, { completed: true })],
  });
  assert.equal(r.body.watchedBp, 10000);
  assert.ok(r.body.records[0].completedAt);

  // The notes page and a lesson no longer in the course are accepted and
  // dropped respectively; neither moves the share.
  r = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.notes, { completed: true }), packet(id.seller.outside, { furthestPositionMs: 1 })],
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.records.length, 1);
  assert.equal(r.body.watchedBp, 10000);

  // Stored on the learner's purchase, which the refund promise reads.
  const mine = (await get('learner', 'open/purchases')).body[0];
  assert.equal(mine.watchedBp, 10000);
  assert.equal(mine.refundRefusal, 'watched_too_much');

  // Audited in the open tenant, once per write, by the learner.
  const trail = (
    await owner.query(
      "SELECT actor_user_id FROM audit_event WHERE tenant_id = $1 AND action = 'network_purchase.progress_recorded'",
      [id.open],
    )
  ).rows;
  assert.equal(trail.length, 4);
  assert.ok(trail.every((e) => e.actor_user_id === id.learnerUser));

  // The lesson list carries it back.
  const listed = (await get('learner', `open/purchases/${id.purchase}/lessons`)).body;
  assert.equal(listed.watchedBp, 10000);
  assert.equal(listed.lessons[0].progress.furthestPositionMs, 300000);
  assert.ok(listed.lessons[0].progress.completedAt);
  assert.equal(listed.lessons[1].progress.furthestPositionMs, 400000);

  // Nothing at the seller (C6): no progress, no audit, nothing naming the buyer.
  assert.equal(await sellerTrail(), before, 'the seller’s trail did not move');
  assert.equal(
    Number(
      (await owner.query('SELECT count(*) FROM content_progress WHERE tenant_id = $1', [id.seller.tenantId])).rows[0]
        .count,
    ),
    0,
  );
  const leaked = await owner.query(
    `SELECT count(*)::int AS n FROM (
       SELECT to_jsonb(a)::text AS t FROM audit_event a WHERE a.tenant_id = $1
       UNION ALL SELECT to_jsonb(e)::text FROM course_entitlement e WHERE e.tenant_id = $1
       UNION ALL SELECT to_jsonb(o)::text FROM course_order o WHERE o.tenant_id = $1) x
      WHERE t ILIKE '%Priya%' OR t LIKE '%9822100001%' OR t LIKE '%' || $2 || '%'`,
    [id.seller.tenantId, id.learnerUser],
  );
  assert.equal(leaked.rows[0].n, 0);
});

test('a malformed batch is refused whole, and writes nothing', async () => {
  const count = async () => Number((await owner.query('SELECT count(*) FROM network_lesson_progress')).rows[0].count);
  const before = await count();
  const twice = await post('learner', `open/purchases/${id.purchase}/progress`, {
    packets: [packet(id.seller.second), packet(id.seller.second)],
  });
  assert.equal(twice.status, 400);
  assert.equal((await post('learner', `open/purchases/${id.purchase}/progress`, { packets: [] })).status, 400);
  assert.equal(
    (await post('learner', `open/purchases/${id.purchase}/progress`, {
      packets: [packet(id.seller.second, { furthestPositionMs: -1 })],
    })).status,
    400,
  );
  assert.equal(await count(), before);
});

test('the progress rows are invisible to every tenant but the open one', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    for (const tenant of [id.seller.tenantId, id.elsewhere.tenantId, id.platform]) {
      await appClient.query('BEGIN');
      await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      const seen = await appClient.query('SELECT count(*)::int AS n FROM network_lesson_progress');
      const purchases = await appClient.query('SELECT count(*)::int AS n FROM network_purchase');
      await appClient.query('ROLLBACK');
      assert.equal(seen.rows[0].n, 0, tenant);
      assert.equal(purchases.rows[0].n, 0, tenant);
    }
    await appClient.query('BEGIN');
    const none = await appClient.query('SELECT count(*)::int AS n FROM network_lesson_progress');
    await appClient.query('ROLLBACK');
    assert.equal(none.rows[0].n, 0, 'no tenant set, no rows');

    // And the floor beneath the API: a row for another learner's purchase is refused.
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    const otherUser = (
      await owner.query("SELECT id FROM app_user WHERE tenant_id = $1 AND phone = '+919822100002'", [id.open])
    ).rows[0].id;
    await assert.rejects(
      appClient.query(
        `INSERT INTO network_lesson_progress
           (tenant_id, branch_id, user_id, purchase_id, seller_content_item_id, last_client_ts, last_idempotency_key)
         SELECT tenant_id, branch_id, $2, id, $3, now(), 'x' FROM network_purchase WHERE id = $1`,
        [id.purchase, otherUser, id.seller.second],
      ),
      /own paid purchase/,
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

// =========================================================== seller leaves

test('a quiz of the course: the buyer takes it without the key, the attempt is kept here, and a pass finishes it (S4-API-32)', async () => {
  const { tenantId, branchId, head, course } = id.seller;
  const quiz = (
    await owner.query(
      `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, author_user_id, visibility,
                                 school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'quiz', 'Check yourself', 'staff', $3, 'premium', 'approved', $3, now()) RETURNING id`,
      [tenantId, branchId, head],
    )
  ).rows[0].id;
  const questions = [
    { id: 'q1', kind: 'true_false', prompt: 'Two roots when D > 0.', explanation: null, options: [], correct: true, points: 1 },
    { id: 'q2', kind: 'short', prompt: 'b² - 4ac is the…', explanation: 'It discriminates.', options: [], correct: ['discriminant'], points: 1 },
  ];
  await owner.query(
    'INSERT INTO quiz_definition (tenant_id, content_item_id, questions, pass_mark_bp) VALUES ($1, $2, $3, 10000)',
    [tenantId, quiz, JSON.stringify(questions)],
  );
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
     VALUES ($1, $2, $3, 98, 'Foundations')`,
    [tenantId, course, quiz],
  );
  const watchedBefore = (await owner.query('SELECT watched_bp FROM network_purchase WHERE id = $1', [id.purchase])).rows[0].watched_bp;
  try {
    const base = `open/purchases/${id.purchase}/lessons/${quiz}/quiz`;
    const seen = await get('learner', base);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.doesNotMatch(JSON.stringify(seen.body), /discriminant|explanation|correct/, 'no key');

    const miss = await post('learner', `${base}/attempts`, { answers: { q1: true, q2: 'determinant' }, idempotencyKey: 'n-1' });
    assert.equal(miss.status, 200, JSON.stringify(miss.body));
    assert.deepEqual([miss.body.scorePct, miss.body.passed], [50, false]);
    let lesson = (await get('learner', `open/purchases/${id.purchase}/lessons`)).body.lessons.find((l) => l.contentItemId === quiz);
    assert.equal(lesson.progress?.completedAt ?? null, null, 'a fail finishes nothing');

    const pass = await post('learner', `${base}/attempts`, { answers: { q1: true, q2: ' Discriminant ' }, idempotencyKey: 'n-2' });
    assert.deepEqual([pass.body.scorePct, pass.body.passed], [100, true]);
    assert.equal(pass.body.questions[1].explanation, 'It discriminates.');
    lesson = (await get('learner', `open/purchases/${id.purchase}/lessons`)).body.lessons.find((l) => l.contentItemId === quiz);
    assert.ok(lesson.progress?.completedAt, 'the first pass finishes the lesson');

    // Kept in the open tenant, beside the progress; none at the seller.
    const kept = await owner.query('SELECT tenant_id, seller_tenant_id FROM quiz_attempt WHERE quiz_content_id = $1', [quiz]);
    assert.equal(kept.rows.length, 2);
    assert.ok(kept.rows.every((r) => r.tenant_id === id.open && r.seller_tenant_id === tenantId));

    assert.equal((await get('other', base)).status, 404, 'another learner\'s purchase');
    assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.first}/quiz`)).status, 404, 'not a quiz');
  } finally {
    // The course and its progress go back to what the rest of this file counts on.
    await owner.query('DELETE FROM course_item WHERE content_item_id = $1', [quiz]);
    await owner.query('DELETE FROM network_lesson_progress WHERE seller_content_item_id = $1', [quiz]);
    await owner.query('UPDATE network_purchase SET watched_bp = $2 WHERE id = $1', [id.purchase, watchedBefore]);
  }
});

test('an assignment of the course: the buyer hands in, the seller reviews by buyer reference alone, a pass finishes it (S4-API-33)', async () => {
  const { tenantId, branchId, head, course } = id.seller;
  const task = (
    await owner.query(
      `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, author_user_id, visibility,
                                 school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'assignment', 'Your turn', 'staff', $3, 'premium', 'approved', $3, now()) RETURNING id`,
      [tenantId, branchId, head],
    )
  ).rows[0].id;
  await owner.query("INSERT INTO assignment_definition (tenant_id, content_item_id, brief) VALUES ($1, $2, 'Solve x² = 9.')", [tenantId, task]);
  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, section_title)
     VALUES ($1, $2, $3, 97, 'Foundations')`,
    [tenantId, course, task],
  );
  const watchedBefore = (await owner.query('SELECT watched_bp FROM network_purchase WHERE id = $1', [id.purchase])).rows[0].watched_bp;
  try {
    const base_ = `open/purchases/${id.purchase}/lessons/${task}/assignment`;
    const seen = await get('learner', base_);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.equal(seen.body.brief, 'Solve x² = 9.');

    const form = new FormData();
    form.append('body', 'x = 3 or x = -3');
    form.append('idempotencyKey', 'net-1');
    form.append('files', new Blob([Buffer.from('%PDF-1.4')], { type: 'application/pdf' }), 'work.pdf');
    const handed = await fetch(`${base}/v1/${base_}/submissions`, { method: 'POST', headers: { authorization: `Bearer ${token.learner}` }, body: form });
    const handedBody = await handed.json();
    assert.equal(handed.status, 201, JSON.stringify(handedBody));
    assert.equal(handedBody.state, 'submitted');

    // The seller's inbox: the work, by buyer reference, and nothing that names the learner.
    const inbox = await get('seller', 'learning/assignments/submissions?state=waiting');
    assert.equal(inbox.status, 200, JSON.stringify(inbox.body));
    const item = inbox.body.items.find((i) => i.assignmentId === task);
    assert.equal(item.source, 'network');
    assert.match(item.learner, /^Buyer /);
    const detail = await get('seller', `learning/assignments/submissions/${item.id}`);
    assert.equal(detail.body.body, 'x = 3 or x = -3');
    assert.equal(detail.body.files[0].name, 'work.pdf');
    assert.doesNotMatch(JSON.stringify(detail.body), /Priya|\+91982210000|@/, 'no name, phone or email of the buyer');
    const file = await fetch(`${base}${detail.body.files[0].url}`);
    assert.equal(file.status, 200);
    await file.arrayBuffer();

    const passed = await post('seller', `learning/assignments/submissions/${item.id}/review`, { decision: 'passed', feedback: 'Both roots. Good.' });
    assert.equal(passed.status, 200, JSON.stringify(passed.body));
    const lesson = (await get('learner', `open/purchases/${id.purchase}/lessons`)).body.lessons.find((l) => l.contentItemId === task);
    assert.ok(lesson.progress?.completedAt, 'a pass finishes the lesson for the buyer');
    const mine = await get('learner', base_);
    assert.deepEqual([mine.body.state, mine.body.rounds[0].feedback], ['passed', 'Both roots. Good.']);

    // Kept in the open tenant; another learner and another school see none of it.
    const kept = await owner.query('SELECT tenant_id, buyer_ref FROM assignment_submission WHERE assignment_content_id = $1', [task]);
    assert.ok(kept.rows.every((r) => r.tenant_id === id.open && r.buyer_ref));
    assert.equal((await get('other', base_)).status, 404);
  } finally {
    await owner.query('DELETE FROM course_item WHERE content_item_id = $1', [task]);
    await owner.query('DELETE FROM network_lesson_progress WHERE seller_content_item_id = $1', [task]);
    await owner.query('UPDATE network_purchase SET watched_bp = $2 WHERE id = $1', [id.purchase, watchedBefore]);
  }
});

test('the seller withdraws the course and closes; the buyer still plays it (C8)', async () => {
  assert.equal((await post('seller', `learning/courses/${id.seller.course}/listing/network/withdraw`)).status, 200);
  await owner.query("UPDATE course SET status = 'archived' WHERE id = $1", [id.seller.course]);
  await owner.query("UPDATE tenant SET status = 'closed' WHERE id = $1", [id.seller.tenantId]);
  try {
    assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons`)).status, 200);
    const grant = await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.second}/playback`);
    assert.equal(grant.status, 200, JSON.stringify(grant.body));
    assert.equal((await fetch(`${base}${grant.body.url}`)).status, 200);
    const r = await post('learner', `open/purchases/${id.purchase}/progress`, {
      packets: [packet(id.seller.second, { watchedMs: 1000 })],
    });
    assert.equal(r.status, 200);
  } finally {
    await owner.query("UPDATE tenant SET status = 'active' WHERE id = $1", [id.seller.tenantId]);
  }
});

// ================================================================ refund

test('a refunded purchase gives nothing, and its watched share stands', async () => {
  const order = (
    await owner.query("SELECT id FROM course_order WHERE tenant_id = $1 AND kind = 'network'", [id.seller.tenantId])
  ).rows[0].id;
  const refunded = await post('seller', `learning/purchases/${order}/refund`, { reason: 'Bought by mistake' });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));

  // No call to "my purchases" first: playback reconciles with the seller itself.
  const lessons = await get('learner', `open/purchases/${id.purchase}/lessons`);
  assert.equal(lessons.status, 402);
  assert.match(lessons.body.message, /refunded/);
  assert.equal((await get('learner', `open/purchases/${id.purchase}/lessons/${id.seller.first}/playback`)).status, 402);
  assert.equal(
    (await post('learner', `open/purchases/${id.purchase}/progress`, { packets: [packet(id.seller.first)] })).status,
    402,
  );
  const row = (await owner.query('SELECT status, watched_bp FROM network_purchase WHERE id = $1', [id.purchase]))
    .rows[0];
  assert.equal(row.status, 'refunded');
  assert.equal(row.watched_bp, 10000);
});

test('a purchase marked paid here with no live seat at the seller plays nothing', async () => {
  // A second purchase by the other learner, captured, then its seat revoked at
  // the seller by a refund the open tenant has not yet seen.
  const sellerOrder = await (async () => {
    await owner.query("UPDATE course SET status = 'published' WHERE id = $1", [id.seller.course]);
    const resubmitted = await post('seller', `learning/courses/${id.seller.course}/listing/network`);
    assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.body));
    const queue = (await get('operator', 'platform/network/reviews')).body;
    assert.equal((await post('operator', `platform/network/reviews/${queue[0].id}/approve`, {})).status, 200);
    const opened = await post('other', `open/courses/${id.entry}/purchases`, {});
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    id.otherPurchase = opened.body.purchaseId;
    await capture(opened.body.orderId, opened.body.amountPaise);
    assert.equal((await get('other', `open/purchases/${id.otherPurchase}/lessons`)).status, 200);
    return (await owner.query('SELECT seller_order_id FROM network_purchase WHERE id = $1', [id.otherPurchase]))
      .rows[0].seller_order_id;
  })();

  // The seat goes; the seller's order is left paid, so reconciliation sees no
  // refund and the open record stays paid. The live seat is what decides.
  await owner.query(
    "ALTER TABLE course_entitlement DISABLE TRIGGER course_entitlement_network_kept",
  );
  await owner.query(
    "UPDATE course_entitlement SET status = 'revoked', revoked_at = now(), revoke_reason = 'test' WHERE order_id = $1",
    [sellerOrder],
  );
  await owner.query('ALTER TABLE course_entitlement ENABLE TRIGGER course_entitlement_network_kept');

  assert.equal((await get('other', `open/purchases/${id.otherPurchase}/lessons`)).status, 402);
  assert.equal(
    (await get('other', `open/purchases/${id.otherPurchase}/lessons/${id.seller.first}/playback`)).status,
    402,
  );
  // The learner's own other purchase does not lend its seat either.
  assert.equal((await get('learner', `open/purchases/${id.otherPurchase}/lessons`)).status, 404);
});

// ======================================================== the measure itself

test('the watched share: by running time, rounded down, and by lessons when nothing is timed', async () => {
  const { watchedBasisPoints } = await import('../dist/network/network-playback.service.js');
  const at = (furthestPositionMs, watchedMs = 0, completedAt = null) => ({ furthestPositionMs, watchedMs, completedAt });
  const timed = [
    { contentItemId: 'a', durationSeconds: 600 },
    { contentItemId: 'b', durationSeconds: 400 },
    { contentItemId: 'n', durationSeconds: null },
  ];
  assert.equal(watchedBasisPoints(timed, new Map()), 0);
  // 199.99 s of 1000 s is 1999 bp, under a 2000 limit.
  assert.equal(watchedBasisPoints(timed, new Map([['a', at(199_990)]])), 1999);
  // Time spent beyond the position reached counts, capped at the lesson.
  assert.equal(watchedBasisPoints(timed, new Map([['a', at(0, 9_000_000)]])), 6000);
  // A finished untimed page does not count where films carry the time.
  assert.equal(watchedBasisPoints(timed, new Map([['n', at(0, 0, '2026-10-28T00:00:00Z')]])), 0);

  const untimed = [
    { contentItemId: 'x', durationSeconds: null },
    { contentItemId: 'y', durationSeconds: 0 },
    { contentItemId: 'z', durationSeconds: null },
  ];
  assert.equal(watchedBasisPoints(untimed, new Map([['x', at(0, 0, '2026-10-28T00:00:00Z')]])), 3333);
  assert.equal(watchedBasisPoints(untimed, new Map([['y', at(5000, 5000)]])), 0, 'opened is not finished');
  assert.equal(watchedBasisPoints([], new Map()), 0);
});
