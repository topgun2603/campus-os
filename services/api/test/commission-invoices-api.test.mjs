import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The platform's tax invoice to each seller for its commission, and the credit
 * note when a refund reverses it (S2-PAY-15, ADR-0015, migration 0116), against
 * the real application and a fake Razorpay.
 *
 * What must never happen:
 *
 * - an invoice for a commission of nothing;
 * - an invoice to a seller with no GSTIN, or from a platform with none;
 * - the wrong tax: CGST and SGST across a state border, or IGST inside one;
 * - a sale invoiced twice, or credited twice when it is refunded twice;
 * - a hole or a repeat in the platform's numbering, however many sales land
 *   at once;
 * - one school reading another's invoices, or any school reading the
 *   platform's register directly;
 * - any of it without an audit row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cominv_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const WEBHOOK_SECRET = 'a-webhook-secret';
const YEAR = '2026-27';
const SELLER_GSTIN = '33AAATG0001A1ZZ';
const PLATFORM_ACCOUNT = 'acc_platform_commission';

// 49900 paise at 18% GST is 58882. 10% of the taxable 49900 is 4990, and 18%
// GST on 4990 is 898.2, which rounds to 898. Inside one state that is 449 CGST
// and 449 SGST; across a border, 898 IGST.
const TAXABLE_TOTAL = 58882;
const EXEMPT_TOTAL = 49900;
const COMMISSION = 4990;
const COMMISSION_TAX = 898;

let owner;
let appDb;
let app;
let base;
let LoggingOtpSender;
let invoicesService;
const id = {};
const token = {};
const orders = [];
const refunds = [];

test.before(async () => {
  const fake = createServer((request, response) => {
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
  id.fake = fake;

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
  process.env.TRUST_PROXY_HOPS = '1';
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
  id.openBranch = (
    await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])
  ).rows[0].id;
  id.platformGstin = await gstin('33AAACA1234B1Z');
  id.lateGstin = await gstin('29AABCL5678C1Z');

  // A: registered in Tamil Nadu, selling a taxable course. B: in Karnataka,
  // selling an exempt one - registered when it offers and sells the course,
  // and not by the time the money lands (below).
  id.a = await school(auth, 'cominv-a', 'Greenwood Public', {
    gstin: SELLER_GSTIN,
    state: '33',
    account: 'acc_seller_a',
    supply: 'taxable',
    title: 'Quadratics masterclass',
  });
  id.b = await school(auth, 'cominv-b', 'Lakeview Academy', {
    gstin: id.lateGstin,
    state: '29',
    account: 'acc_seller_b',
    supply: 'exempt',
    title: 'Poetry for beginners',
  });
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")
  ).rows[0].id;
  await person(auth, id.platform, 'Ops Olivia', 'ops@aischool.example', 'platform_operator', [
    ['network_commission', 'A'],
  ]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  const { CommissionInvoicesService } = await import('../dist/payments/commission-invoices.service.js');
  invoicesService = app.get(CommissionInvoicesService);

  token.a = await signIn('cominv-a', 'head@cominv-a.example');
  token.b = await signIn('cominv-b', 'head@cominv-b.example');
  token.operator = await signIn('platform', 'ops@aischool.example');
  for (let n = 0; n < 10; n += 1) token[`learner${n}`] = await openSignUp(`+91984400000${n}`, `Learner ${n}`);

  for (const [who, school, price, gst] of [
    ['a', id.a, 49900, 1800],
    ['b', id.b, 49900, 0],
  ]) {
    const listed = await put(who, `learning/courses/${school.course}/listing`, {
      pricePaise: price,
      gstRateBp: gst,
      hsnSac: '999293',
      creatorUserId: school.head,
      creatorShareBp: 0,
    });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    const offered = await post(who, `learning/courses/${school.course}/listing/network`);
    assert.equal(offered.status, 200, JSON.stringify(offered.body));
    const review = (await get('operator', 'platform/network/reviews')).body.find((r) => r.status === 'pending') ??
      (await get('operator', 'platform/network/reviews')).body[0];
    const approved = await post('operator', `platform/network/reviews/${review.id}/approve`, { note: 'Fine' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
  }
  const shelf = (await get('learner0', 'open/courses')).body;
  id.entryA = shelf.find((e) => e.title === 'Quadratics masterclass').id;
  id.entryB = shelf.find((e) => e.title === 'Poetry for beginners').id;
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
  await owner?.end();
  await new Promise((resolve) => id.fake?.close(resolve));
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function gstin(first14) {
  return (await owner.query('SELECT $1 || gstin_check_character($1) AS g', [first14])).rows[0].g;
}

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

async function school(auth, slug, name, { gstin: registered, state, account, supply, title }) {
  const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]))
    .rows[0].id;
  const branchId = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
  ).rows[0].id;
  await owner.query('UPDATE tenant SET gstin = $2, state_code = $3 WHERE id = $1', [tenantId, registered, state]);
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status, aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES ($1, 'razorpay', $2, 'active', 'activated', $2, now())`,
    [tenantId, account],
  );
  await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, $3, app_financial_year(now()), 'TX')`,
    [tenantId, branchId, supply],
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
  const lesson = (
    await owner.query(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, class_id, origin, author_user_id, duration_seconds,
          visibility, school_review_state, school_reviewed_by, school_reviewed_at, media_key, media_content_type)
       VALUES ($1, $2, 'video', 'Lesson one', $3, 'staff', $4, 600, 'premium', 'approved', $4, now(),
               $5, 'video/mp4')
       RETURNING id`,
      [tenantId, branchId, classId, head, `${tenantId}/content/lesson`],
    )
  ).rows[0].id;
  const course = (
    await owner.query(
      `INSERT INTO course (tenant_id, branch_id, class_id, title, summary, academic_year, owner_user_id,
                           status, published_at)
       VALUES ($1, $2, $3, $4, 'Every method, worked.', $5, $6, 'published', now())
       RETURNING id`,
      [tenantId, branchId, classId, title, YEAR, head],
    )
  ).rows[0].id;
  await owner.query(
    'INSERT INTO course_item (tenant_id, course_id, content_item_id, position) VALUES ($1, $2, $3, 1)',
    [tenantId, course, lesson],
  );
  return { tenantId, branchId, head, course };
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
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

const webhook = async (event) => {
  const raw = JSON.stringify(event);
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
  const response = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature },
    body: raw,
  });
  return { status: response.status, body: await response.json() };
};

/** A learner buys a course and the money arrives: the seller's order, paid. */
async function sale(learner, entry, total) {
  const opened = await post(learner, `open/courses/${entry}/purchases`, { buyerStateCode: '29' });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const order = (await owner.query('SELECT seller_order_id FROM network_purchase WHERE id = $1', [opened.body.purchaseId]))
    .rows[0].seller_order_id;
  return { order, providerOrder: opened.body.orderId, purchaseId: opened.body.purchaseId, total };
}

async function capture(s) {
  s.captured = `pay_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const hook = await webhook({
    event: 'payment.captured',
    payload: {
      payment: { entity: { id: s.captured, order_id: s.providerOrder, amount: s.total, status: 'captured', method: 'upi' } },
    },
  });
  assert.equal(hook.status, 200);
  return hook.body.status;
}

const setRate = (rateBp, account, offsetSeconds) =>
  owner.query(
    `INSERT INTO network_commission
       (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, effective_from, decided_by_label)
     VALUES ($1, $2, $3, 1800, $4, now() - make_interval(secs => $5), 'Test')`,
    [id.open, id.openBranch, rateBp, account, offsetSeconds],
  );

const invoicesFor = async (orderId) =>
  (
    await owner.query(
      `SELECT i.* FROM platform_commission_invoice i
         JOIN platform_commission_invoice_line l ON l.invoice_id = i.id
        WHERE l.seller_order_id = $1`,
      [orderId],
    )
  ).rows;

const series = async (supply) =>
  (
    await owner.query('SELECT next_number, prefix FROM invoice_series WHERE tenant_id = $1 AND supply = $2', [
      id.platform,
      supply,
    ])
  ).rows[0];

const platformEvents = async (action) =>
  (await owner.query('SELECT * FROM audit_event WHERE tenant_id = $1 AND action = $2', [id.platform, action])).rows;

// ============================================================ no commission

test('a sale at 0% commission is no supply by the platform, and no invoice is issued', async () => {
  const s = await sale('learner0', id.entryA, TAXABLE_TOTAL);
  assert.equal(await capture(s), 'applied');
  assert.deepEqual(await invoicesService.sync(id.a.tenantId, s.order), ['no_commission']);
  assert.equal((await invoicesFor(s.order)).length, 0);
  assert.equal(await series('taxable'), undefined, 'not even a series is opened');
});

// ============================================================== held, then issued

test('with no platform GSTIN the commission is held, not invoiced, and no number is taken', async () => {
  await setRate(1000, PLATFORM_ACCOUNT, 1);
  id.first = await sale('learner1', id.entryA, TAXABLE_TOTAL);
  assert.equal(await capture(id.first), 'applied', 'the capture itself never waits on the invoice');

  const order = (await owner.query('SELECT status, commission_paise FROM course_order WHERE id = $1', [id.first.order]))
    .rows[0];
  assert.equal(order.status, 'paid');
  assert.equal(Number(order.commission_paise), COMMISSION);
  assert.equal((await invoicesFor(id.first.order)).length, 0);

  const swept = await post('operator', 'platform/network/commission/invoices/sweep');
  assert.equal(swept.status, 200, JSON.stringify(swept.body));
  assert.equal(swept.body.issued, 0);
  assert.deepEqual(
    swept.body.held.filter((h) => h.orderId === id.first.order).map((h) => h.reason),
    ['platform_gstin'],
  );
  assert.equal(await series('taxable'), undefined);
});

test('once the platform records its GSTIN, the sweep issues the invoice: CGST and SGST in the seller’s own state', async () => {
  await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [id.platform, id.platformGstin]);

  const swept = await post('operator', 'platform/network/commission/invoices/sweep');
  assert.equal(swept.status, 200, JSON.stringify(swept.body));
  assert.equal(swept.body.issued, 1);

  const [invoice] = await invoicesFor(id.first.order);
  id.firstInvoice = invoice.id;
  assert.match(invoice.number, /^PC\/\d{4}\/00001$/);
  assert.equal(invoice.platform_gstin, id.platformGstin);
  assert.equal(invoice.seller_gstin, SELLER_GSTIN);
  assert.equal(invoice.place_of_supply, '33', 'the seller’s state, not the learner’s');
  assert.equal(invoice.sac, '998599');
  assert.equal(invoice.gst_rate_bp, 1800);
  assert.equal(invoice.cadence, 'per_sale');
  assert.equal(Number(invoice.commission_paise), COMMISSION);
  assert.equal(Number(invoice.tax_paise), COMMISSION_TAX);
  assert.equal(Number(invoice.cgst_paise), 449);
  assert.equal(Number(invoice.sgst_paise), 449);
  assert.equal(Number(invoice.igst_paise), 0);
  assert.equal(Number(invoice.total_paise), COMMISSION + COMMISSION_TAX);

  const issued = await platformEvents('platform_commission_invoice.issued');
  assert.equal(issued.length, 1);
  assert.equal(issued[0].entity_id, invoice.id);
  assert.equal(issued[0].after.sellerOrderId, id.first.order);

  // The seller reads it, as data.
  const mine = await get('a', 'finance/commission-invoices');
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].number, invoice.number);
  assert.equal(mine.body[0].lines[0].sellerOrderId, id.first.order);
  assert.deepEqual(mine.body[0].creditNotes, []);
  const one = await get('a', `finance/commission-invoices/${invoice.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.cgstPaise, 449);
});

test('a replayed capture, and a sync run again, invoice nothing twice', async () => {
  const replay = await webhook({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: { id: id.first.captured, order_id: id.first.providerOrder, amount: TAXABLE_TOTAL, status: 'captured', method: 'upi' },
      },
    },
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(await invoicesService.sync(id.a.tenantId, id.first.order), ['already']);
  assert.equal((await invoicesFor(id.first.order)).length, 1);
  assert.equal((await series('taxable')).next_number, 2);
});

test('a seller with no GSTIN is held - no invoice, no number - until it records one, and then it is IGST', async () => {
  const s = await sale('learner2', id.entryB, EXEMPT_TOTAL);
  id.unregistered = s;
  // The registration lapses between the order and the money: the exempt sale
  // is still invoiced to the learner, with no GSTIN on it (0054).
  await owner.query('UPDATE course_order SET supplier_gstin = NULL WHERE id = $1', [s.order]);
  await owner.query('UPDATE tenant SET gstin = NULL WHERE id = $1', [id.b.tenantId]);
  assert.equal(await capture(s), 'applied');
  const order = (await owner.query('SELECT commission_paise, supplier_gstin FROM course_order WHERE id = $1', [s.order]))
    .rows[0];
  assert.equal(Number(order.commission_paise), COMMISSION, 'commission on an exempt course is still a supply');
  assert.equal(order.supplier_gstin, null);

  assert.deepEqual(await invoicesService.sync(id.b.tenantId, s.order), ['seller_gstin']);
  assert.equal((await invoicesFor(s.order)).length, 0);
  assert.equal((await series('taxable')).next_number, 2, 'no number was spent on a refusal');

  // The database refuses one written around the API.
  await assert.rejects(
    owner.query(
      `INSERT INTO platform_commission_invoice
         (tenant_id, branch_id, seller_tenant_id, seller_name, series_id, serial, number, platform_gstin,
          seller_gstin, place_of_supply, sac, gst_rate_bp, commission_paise, tax_paise, cgst_paise,
          sgst_paise, igst_paise, total_paise)
       SELECT $1, s.branch_id, $2, 'Lakeview', s.id, 99, 'PC/X/99', $3, NULL, '29', '998599', 1800,
              4990, 898, 0, 0, 898, 5888
         FROM invoice_series s WHERE s.tenant_id = $1 AND s.supply = 'taxable'`,
      [id.platform, id.b.tenantId, id.platformGstin],
    ),
    /null value|seller_gstin/,
  );

  await owner.query("UPDATE tenant SET gstin = $2, state_code = '29' WHERE id = $1", [id.b.tenantId, id.lateGstin]);
  const swept = await post('operator', 'platform/network/commission/invoices/sweep');
  assert.equal(swept.body.issued, 1);
  assert.equal(swept.body.held.length, 0);

  const [invoice] = await invoicesFor(s.order);
  assert.match(invoice.number, /^PC\/\d{4}\/00002$/);
  assert.equal(invoice.seller_gstin, id.lateGstin);
  assert.equal(invoice.place_of_supply, '29');
  assert.equal(Number(invoice.igst_paise), COMMISSION_TAX, 'Karnataka from Tamil Nadu crosses a border');
  assert.equal(Number(invoice.cgst_paise), 0);
  assert.equal(Number(invoice.sgst_paise), 0);
});

test('the database refuses a split that does not follow the place of supply, and an invoice that does not add up', async () => {
  const s = (await owner.query("SELECT id, branch_id FROM invoice_series WHERE tenant_id = $1 AND supply = 'taxable'", [id.platform]))
    .rows[0];
  const insert = (cgst, sgst, igst) =>
    owner.query(
      `INSERT INTO platform_commission_invoice
         (tenant_id, branch_id, seller_tenant_id, seller_name, series_id, serial, number, platform_gstin,
          seller_gstin, place_of_supply, sac, gst_rate_bp, commission_paise, tax_paise, cgst_paise,
          sgst_paise, igst_paise, total_paise)
       VALUES ($1, $2, $3, 'Greenwood', $4, 900, 'PC/X/900', $5, $6, '33', '998599', 1800, 4990, 898, $7, $8, $9, 5888)`,
      [id.platform, s.branch_id, id.a.tenantId, s.id, id.platformGstin, SELLER_GSTIN, cgst, sgst, igst],
    );
  await assert.rejects(insert(0, 0, 898), /platform_commission_invoice_split_by_place/);
  // The right split, and no line behind it: refused at commit.
  await assert.rejects(insert(449, 449, 0), /does not add up/);
  await assert.rejects(owner.query('UPDATE platform_commission_invoice SET total_paise = 1'), (e) => e != null);
});

// ============================================================ who reads what

test('a school reads its own invoices and never another’s, and none of the platform’s register directly', async () => {
  const b = await get('b', 'finance/commission-invoices');
  assert.equal(b.status, 200);
  assert.equal(b.body.length, 1);
  assert.equal(b.body[0].sellerTenantId, id.b.tenantId);
  assert.equal((await get('b', `finance/commission-invoices/${id.firstInvoice}`)).status, 404, 'A’s, to B');

  // Not a platform operator: the platform's list is refused.
  assert.equal((await get('a', 'platform/network/commission/invoices')).status, 403);
  const all = await get('operator', 'platform/network/commission/invoices');
  assert.equal(all.status, 200);
  assert.equal(all.body.length, 2);

  for (const tenant of [id.a.tenantId, id.b.tenantId, id.open]) {
    await appDb.query('BEGIN');
    try {
      await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      for (const table of [
        'platform_commission_invoice',
        'platform_commission_invoice_line',
        'platform_commission_credit_note',
        'platform_invoice_terms',
      ]) {
        const seen = await appDb.query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(seen.rows[0].n, 0, `${table} from ${tenant}`);
      }
      await assert.rejects(
        appDb.query(
          `INSERT INTO platform_invoice_terms (tenant_id, sac, decided_by_label) VALUES ($1, '998599', 'A school')`,
          [tenant],
        ),
      );
    } finally {
      await appDb.query('ROLLBACK');
    }
  }

  // The platform reads its own, and cannot rewrite or remove one.
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
    assert.equal((await appDb.query('SELECT count(*)::int AS n FROM platform_commission_invoice')).rows[0].n, 2);
    await assert.rejects(appDb.query('UPDATE platform_commission_invoice SET seller_name = $1', ['x']), /permission denied/);
  } finally {
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
    await assert.rejects(appDb.query('DELETE FROM platform_commission_invoice'), /permission denied/);
  } finally {
    await appDb.query('ROLLBACK');
  }
});

// ================================================================== refunds

test('a refund reverses the commission with a credit note, and a second refund credits nothing more', async () => {
  const refunded = await post('a', `learning/purchases/${id.first.order}/refund`, { reason: 'Bought by mistake' });
  assert.equal(refunded.status, 201, JSON.stringify(refunded.body));
  assert.equal(refunds.at(-1).body.reverse_all, 1);

  const notes = (await owner.query('SELECT * FROM platform_commission_credit_note WHERE seller_order_id = $1', [id.first.order]))
    .rows;
  assert.equal(notes.length, 1);
  const note = notes[0];
  assert.match(note.number, /^PCN\/\d{4}\/00001$/);
  assert.equal(note.invoice_id, id.firstInvoice);
  const [invoice] = await invoicesFor(id.first.order);
  assert.equal(note.against_invoice_number, invoice.number);
  assert.equal(note.seller_gstin, SELLER_GSTIN);
  assert.equal(note.place_of_supply, '33');
  assert.equal(Number(note.commission_paise), COMMISSION);
  assert.equal(Number(note.cgst_paise), 449);
  assert.equal(Number(note.sgst_paise), 449);
  assert.equal(Number(note.total_paise), COMMISSION + COMMISSION_TAX);
  assert.equal(note.reason, 'Sale refunded: Bought by mistake');
  assert.equal((await platformEvents('platform_commission_credit_note.issued')).length, 1);

  // The seller sees it on the invoice.
  const mine = (await get('a', `finance/commission-invoices/${id.firstInvoice}`)).body;
  assert.equal(mine.creditNotes.length, 1);
  assert.equal(mine.creditNotes[0].number, note.number);

  // Refunded again by the seller: refused, and nothing new.
  const again = await post('a', `learning/purchases/${id.first.order}/refund`, { reason: 'Again' });
  assert.equal(again.status, 409, JSON.stringify(again.body));
  // The aggregator's own notice of the same refund: nothing new.
  await webhook({
    event: 'payment.refunded',
    payload: {
      payment: {
        entity: {
          id: id.first.captured,
          order_id: id.first.providerOrder,
          amount: TAXABLE_TOTAL,
          amount_refunded: TAXABLE_TOTAL,
          status: 'refunded',
        },
      },
    },
  });
  // A sweep, and a direct sync: nothing new either.
  const swept = await post('operator', 'platform/network/commission/invoices/sweep');
  assert.equal(swept.body.credited, 0);
  assert.deepEqual(await invoicesService.sync(id.a.tenantId, id.first.order), ['already', 'already']);

  assert.equal(
    (await owner.query('SELECT count(*)::int AS n FROM platform_commission_credit_note')).rows[0].n,
    1,
  );
  assert.equal((await series('credit_note')).next_number, 2);

  // And the database itself refuses a second note for the same sale.
  await assert.rejects(
    owner.query(
      `INSERT INTO platform_commission_credit_note
         (tenant_id, branch_id, invoice_id, line_id, seller_tenant_id, seller_order_id, series_id, serial,
          number, reason, against_invoice_number, against_issued_on, platform_gstin, seller_gstin,
          place_of_supply, sac, gst_rate_bp, commission_paise, tax_paise, cgst_paise, sgst_paise,
          igst_paise, total_paise)
       SELECT n.tenant_id, n.branch_id, n.invoice_id, n.line_id, n.seller_tenant_id, n.seller_order_id,
              n.series_id, 2, 'PCN/X/2', 'Twice', '', now()::date, '', '', '', '', 0, 1, 0, 0, 0, 0, 1
         FROM platform_commission_credit_note n`,
    ),
    /platform_commission_credit_note_one_per_line/,
  );
});

// ============================================================ concurrency

test('the numbering is gapless and unrepeated when many sales land at once', async () => {
  const sales = [];
  for (let n = 3; n < 9; n += 1) sales.push(await sale(`learner${n}`, id.entryA, TAXABLE_TOTAL));

  // Every capture at once: each one's invoice is written as it lands.
  const outcomes = await Promise.all(sales.map((s) => capture(s)));
  assert.deepEqual(outcomes, sales.map(() => 'applied'));

  // And the same sale synced many times at once: invoiced once.
  const raced = await Promise.all(
    Array.from({ length: 5 }, () => invoicesService.sync(id.a.tenantId, sales[0].order)),
  );
  assert.ok(raced.every((r) => r.length === 1 && r[0] === 'already'), JSON.stringify(raced));

  // A sale not yet invoiced, synced many times at once: the losers wait on the
  // first, find it done, and spend no number.
  await owner.query('UPDATE tenant SET gstin = NULL, state_code = NULL WHERE id = $1', [id.platform]);
  const late = await sale('learner9', id.entryA, TAXABLE_TOTAL);
  await capture(late);
  assert.equal((await invoicesFor(late.order)).length, 0);
  await owner.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [id.platform, id.platformGstin]);
  const racing = await Promise.all(Array.from({ length: 6 }, () => invoicesService.sync(id.a.tenantId, late.order)));
  assert.equal(racing.filter((r) => r[0] === 'issued').length, 1, JSON.stringify(racing));
  assert.equal(racing.filter((r) => r[0] === 'already').length, 5);
  sales.push(late);
  const { rows } = await owner.query(
    `SELECT i.serial, i.number, l.seller_order_id
       FROM platform_commission_invoice i JOIN platform_commission_invoice_line l ON l.invoice_id = i.id
      WHERE i.tenant_id = $1
      ORDER BY i.serial`,
    [id.platform],
  );
  assert.deepEqual(
    rows.map((r) => r.serial),
    Array.from({ length: rows.length }, (_, i) => i + 1),
    'one to n, no hole and no repeat',
  );
  assert.equal(rows.length, 2 + sales.length);
  assert.equal(new Set(rows.map((r) => r.number)).size, rows.length);
  assert.equal(new Set(rows.map((r) => r.seller_order_id)).size, rows.length, 'each sale once');
  assert.equal((await series('taxable')).next_number, rows.length + 1);
  for (const s of sales) assert.equal((await invoicesFor(s.order)).length, 1);
});
