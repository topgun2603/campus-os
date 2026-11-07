import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A school buys for itself (S4-MKT-06). A stand-in for Razorpay runs on a local
 * port, so the real HTTP calls happen and every leg, hold and signature is
 * checked. It proves our side of the contract; it is not Razorpay.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';
const WEBHOOK_SECRET = 'whsec_test';
const PLATFORM_ACCOUNT = 'acc_PlatformLeg01';

const dbName = `ai_school_mkc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let GSTIN;
let WRONG_GSTIN;

let owner;
let app;
let base;
let fake;
const id = {};
const token = {};
const gateway = { orders: [], patches: [], failPatch: false, failOrder: false, reversed: {}, reversals: [], refunded: {}, refunds: [], failRefund: false, loseRefundAnswer: false };

function startFake() {
  return new Promise((resolve) => {
    fake = createServer((request, response) => {
      let raw = '';
      request.on('data', (c) => (raw += c));
      request.on('end', () => {
        const send = (status, body) => {
          response.writeHead(status, { 'content-type': 'application/json' });
          response.end(JSON.stringify(body));
        };
        const body = raw ? JSON.parse(raw) : null;
        if (request.method === 'POST' && request.url === '/orders') {
          if (gateway.failOrder) return send(500, { error: { description: 'down' } });
          const order = { id: `order_${randomUUID().replaceAll('-', '').slice(0, 14)}`, amount: body.amount, currency: 'INR', status: 'created', transfers: body.transfers };
          gateway.orders.push(order);
          return send(200, order);
        }
        const listed = /^\/orders\/([^/]+)\/transfers/.exec(request.url);
        if (request.method === 'GET' && listed) {
          const order = gateway.orders.find((o) => o.id === listed[1]);
          return send(200, { items: (order?.transfers ?? []).map((t, i) => ({ id: `trf_${i}_${order.id}`, recipient: t.account, amount: t.amount, amount_reversed: gateway.reversed[`trf_${i}_${order.id}`] ?? 0, on_hold: t.on_hold, notes: t.notes })) });
        }
        if (request.method === 'PATCH' && request.url.startsWith('/transfers/')) {
          if (gateway.failPatch) return send(500, { error: { description: 'down' } });
          gateway.patches.push({ url: request.url, body });
          return send(200, { id: request.url.split('/').pop(), on_hold: false });
        }
        const reversal = /^\/transfers\/([^/]+)\/reversals$/.exec(request.url);
        if (request.method === 'POST' && reversal) {
          gateway.reversed[reversal[1]] = (gateway.reversed[reversal[1]] ?? 0) + body.amount;
          gateway.reversals.push({ transfer: reversal[1], amount: body.amount });
          return send(200, { id: `rvrsl_${gateway.reversals.length}` });
        }
        const refund = /^\/payments\/([^/]+)\/refund$/.exec(request.url);
        if (request.method === 'POST' && refund) {
          if (gateway.failRefund) return send(500, { error: { description: 'down' } });
          gateway.refunded[refund[1]] = (gateway.refunded[refund[1]] ?? 0) + body.amount;
          gateway.refunds.push({ payment: refund[1], body });
          // It happened, and the answer never arrived.
          if (gateway.loseRefundAnswer) return send(500, { error: { description: 'lost' } });
          return send(200, { id: `rfnd_${gateway.refunds.length}`, payment_id: refund[1], amount: body.amount, status: 'processed' });
        }
        const payment = /^\/payments\/([^/]+)$/.exec(request.url);
        if (request.method === 'GET' && payment) return send(200, { id: payment[1], amount_refunded: gateway.refunded[payment[1]] ?? 0, status: 'captured' });
        return send(404, {});
      });
    });
    fake.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${fake.address().port}`));
  });
}

async function vendor(name, n, commissionBp) {
  const pan = `ABCDE${1000 + n}F`;
  const made = await owner.query(
    `INSERT INTO vendor (tenant_id, branch_id, display_name, legal_name, categories, gstin, pan, bank_account_holder, bank_ifsc, bank_account_last4,
                         route_account_id, commission_rate_bp, commission_gst_rate_bp, kyc_entered_by, kyc_entered_by_label)
     VALUES ($1, $2, $3, $4, '{uniforms}', $5, $6, $4, 'HDFC0001234', '4321', $7, $8, 1800, $9, 'Seller') RETURNING id`,
    [id.platform, id.platformBranch, name, `${name} Private Limited`, `27${pan}1Z5`, pan, `acc_Vendor${1000 + n}`, commissionBp, randomUUID()],
  );
  const vendorId = made.rows[0].id;
  for (const state of ['submitted', 'under_review', 'approved']) {
    const by = randomUUID();
    await owner.query(
      `UPDATE vendor SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = 'Ops', state_changed_at = now(),
              approved_by = CASE WHEN $2 = 'approved' THEN $3::uuid END,
              approved_by_label = CASE WHEN $2 = 'approved' THEN 'Ops' END,
              approved_at = CASE WHEN $2 = 'approved' THEN now() END
        WHERE id = $1`,
      [vendorId, state, by],
    );
  }
  return vendorId;
}

async function sku(vendorId, code, name, price, stock) {
  const { rows } = await owner.query(
    `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, gst_rate_bp, unit_price_paise, stock)
     VALUES ($1, $2, $3, $4, $5, 'uniforms', '6203', 500, $6, $7) RETURNING id`,
    [id.platform, id.platformBranch, vendorId, code, name, price, stock],
  );
  return rows[0].id;
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  // A real check digit, from the database's own function.
  const digit = (await owner.query("SELECT gstin_check_character('29AAACG1234A1Z0') AS c")).rows[0].c;
  GSTIN = `29AAACG1234A1Z${digit}`;
  WRONG_GSTIN = `29AAACG1234A1Z${digit === '0' ? '1' : '0'}`;

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');
  process.env.MARKET_PLATFORM_ACCOUNT = PLATFORM_ACCOUNT;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');
  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const person = async (tenantId, name, email) => {
    const { rows } = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenantId, name, email]);
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const grant = (tenantId, userId, roleId, branchId = null, scope = null) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [tenantId, userId, roleId, branchId, scope]);
  const roleId = async (tenantId, key) => (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;

  id.platform = (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")).rows[0].id;
  id.platformBranch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id", [id.platform])).rows[0].id;
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');

  const matrix = readMatrix();
  for (const [key, slug, name] of [['one', 'mk-one', 'Greenfield Public'], ['two', 'mk-two', 'Sunrise School']]) {
    id[key] = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name])).rows[0].id;
    id[`${key}Branch`] = (
      await owner.query("INSERT INTO branch (tenant_id, code, name, address, state_code) VALUES ($1, 'MAIN', 'Main campus', '14, 3rd Cross, Indiranagar, Bengaluru 560038', '29') RETURNING id", [id[key]])
    ).rows[0].id;
    for (const role of matrix.roleKeys) await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [id[key], role]);
    await applyMatrix(owner, id[key], matrix);
    id[`${key}Principal`] = await person(id[key], `Head of ${key}`, `head@${slug}.example`);
    await grant(id[key], id[`${key}Principal`], await roleId(id[key], 'principal'));
  }
  id.noAddress = (await owner.query("INSERT INTO branch (tenant_id, code, name, state_code) VALUES ($1, 'BARE', 'Bare campus', '29') RETURNING id", [id.one])).rows[0].id;
  id.accounts = await person(id.one, 'Bursar', 'bursar@mk-one.example');
  await grant(id.one, id.accounts, await roleId(id.one, 'accounts'));
  id.teacher = await person(id.one, 'Teacher', 'teacher@mk-one.example');
  await grant(id.one, id.teacher, await roleId(id.one, 'class_teacher'), id.oneBranch);
  id.parent = await person(id.one, 'Parent', 'parent@mk-one.example');
  await grant(id.one, id.parent, await roleId(id.one, 'parent'), id.oneBranch, { own_children: true });

  id.operator = await person(id.platform, 'Ops', 'ops@platform.example');
  await grant(id.platform, id.operator, await roleId(id.platform, 'platform_operator'));
  // No threshold, so a leg takes its whole commission, as these tests were written to read. S4-MKT-09's are at the end.
  await owner.query(
    `INSERT INTO seller_pricing (tenant_id, subscription_paise, threshold_paise, default_rate_bp, gst_rate_bp, due_days, grace_days, effective_from, reason, created_by, created_by_label)
     VALUES ($1, 0, 0, 500, 1800, 7, 7, now() - interval '1 day', 'No threshold for these tests', $2, 'Ops')`,
    [id.platform, id.operator],
  );
  // Off for the tests that are about goods and legs, so their sums stay about those; the fee's own are at the end.
  await owner.query(
    `INSERT INTO market_fee (tenant_id, rate_bp, gst_rate_bp, effective_from, reason, created_by, created_by_label)
     VALUES ($1, 0, 1800, now() - interval '1 day', 'Off for these tests', $2, 'Ops')`,
    [id.platform, id.operator],
  );
  id.threadline = await vendor('Threadline', 1, 700);
  id.sarvodaya = await vendor('Sarvodaya', 2, 0);
  id.sellerUser = await person(id.platform, 'Threadline sales', 'sales@threadline.example');
  await grant(id.platform, id.sellerUser, await roleId(id.platform, 'vendor'));
  await owner.query("INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, 'Ops')", [id.platform, id.platformBranch, id.threadline, id.sellerUser]);

  id.blazer = await sku(id.threadline, 'BLZ', 'Blazer', 100000, 50);
  await owner.query('INSERT INTO vendor_sku_price_tier (tenant_id, branch_id, sku_id, vendor_id, min_quantity, unit_price_paise) VALUES ($1, $2, $3, $4, 10, 90000)', [id.platform, id.platformBranch, id.blazer, id.threadline]);
  id.book = await sku(id.sarvodaya, 'BOOK', 'Workbook', 20000, 100);
  id.last = await sku(id.sarvodaya, 'LAST', 'Last one', 5000, 1);
  id.few = await sku(id.sarvodaya, 'FEW', 'Few left', 5000, 2);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['principal', 'mk-one', 'head@mk-one.example'],
    ['other', 'mk-two', 'head@mk-two.example'],
    ['accounts', 'mk-one', 'bursar@mk-one.example'],
    ['teacher', 'mk-one', 'teacher@mk-one.example'],
    ['parent', 'mk-one', 'parent@mk-one.example'],
    ['seller', 'platform', 'sales@threadline.example'],
    ['operator', 'platform', 'ops@platform.example'],
  ]) {
    const r = await fetch(`${base}/v1/auth/password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }) });
    const text = await r.text();
    assert.equal(r.status, 200, text);
    token[who] = JSON.parse(text).accessToken;
  }
});

test.after(async () => {
  await app?.close();
  fake?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function call(who, method, path, body) {
  const r = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: r.status, body: parsed, text };
}

const line = (skuId, qty, name = 'item') => ({ slug: `${name}-${skuId}`, variantId: skuId, qty });
const order = (lines, over = {}) => ({
  campusId: id.oneBranch,
  contactName: 'R Menon',
  contactPhone: '9845012345',
  poNumber: 'PO-2026-001',
  gstin: GSTIN,
  idempotencyKey: `key-${randomUUID()}`,
  lines,
  ...over,
});
const stockOf = async (skuId) => (await owner.query('SELECT stock FROM vendor_sku WHERE id = $1', [skuId])).rows[0].stock;
const count = async (sql, params = []) => Number((await owner.query(sql, params)).rows[0].count);

const signed = async (event) => {
  const raw = JSON.stringify(event);
  const r = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex') },
    body: raw,
  });
  return r.status;
};
const captured = (orderId, amount) => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id: `pay_${randomUUID().slice(0, 8)}`, order_id: orderId, amount, currency: 'INR', method: 'upi', status: 'captured' } } },
});

function useGateway(url) {
  process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
  process.env.RAZORPAY_KEY_SECRET = 'secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_BASE_URL = url;
}

test('an order is priced here, split per seller, and its stock is taken', async () => {
  const before = await stockOf(id.blazer);
  const r = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 2), line(id.book, 3)]));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.parts.length, 2);
  assert.equal(r.body.status, 'pending_payment');
  assert.equal(r.body.poNumber, 'PO-2026-001');
  assert.equal(r.body.shipTo.pincode, '560038');
  assert.equal(r.body.shipTo.address.includes('560038'), false, 'the PIN is not printed twice');
  // 2 x 1000 + 3 x 200 = 2600, with 5% GST = 2730.
  assert.equal(r.body.taxablePaise, 260000);
  assert.equal(r.body.totalPaise, 273000);
  assert.equal(await stockOf(id.blazer), before - 2);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_checkout.placed' AND entity_id = $1", [r.body.id]), 1);
  assert.ok((await count("SELECT count(*) FROM audit_event WHERE action = 'vendor_sku.stock_sold' AND tenant_id = $1", [id.platform])) >= 2);
});

test('the page cannot name a price, and a bulk tier applies from the server', async () => {
  const r = await call('principal', 'POST', 'market/orders', order([{ ...line(id.blazer, 10), unitPricePaise: 1, pricePaise: 1 }]));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.parts[0].lines[0].unitPricePaise, 90000);
  assert.equal(r.body.taxablePaise, 900000);
});

test('the same key is the first order, and takes no more stock', async () => {
  const body = order([line(id.book, 1)]);
  const first = await call('principal', 'POST', 'market/orders', body);
  const stock = await stockOf(id.book);
  const again = await call('principal', 'POST', 'market/orders', body);
  assert.equal(again.body.id, first.body.id);
  assert.equal(await stockOf(id.book), stock);
});

test('two buyers cannot both have the last one', async () => {
  const [a, b] = await Promise.all([
    call('principal', 'POST', 'market/orders', order([line(id.last, 1)])),
    call('other', 'POST', 'market/orders', order([line(id.last, 1)], { campusId: id.twoBranch })),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal(await stockOf(id.last), 0);
});

test('a basket that cannot be filled takes nothing at all', async () => {
  const blazers = await stockOf(id.blazer);
  const few = await stockOf(id.few);
  const r = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1), line(id.few, few + 1)]));
  assert.equal(r.status, 409, r.text);
  assert.equal(await stockOf(id.blazer), blazers);
  assert.equal(await stockOf(id.few), few);
});

test('what is refused names its field', async () => {
  const cases = [
    [{ poNumber: 'x' }, 'poNumber'],
    [{ gstin: WRONG_GSTIN }, 'gstin'],
    [{ contactPhone: '123' }, 'contactPhone'],
    [{ contactName: '' }, 'contactName'],
    [{ campusId: id.noAddress }, 'campusId'],
    [{ campusId: id.twoBranch }, 'campusId'],
    [{ lines: [] }, 'lines'],
    [{ payment: 'cod' }, 'payment'],
    [{ payment: 'escrow-neft' }, 'payment'],
    [{ methods: { someone: 'teleport' } }, 'lines'],
    [{ lines: [{ ...line(id.book, 1), print: { pages: 3 } }] }, 'lines'],
    [{ lines: [line(id.book, 0)] }, 'lines'],
    [{ lines: [line(id.book, 1), line(id.book, 1)] }, 'lines'],
  ];
  for (const [over, name] of cases) {
    const r = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], over));
    assert.equal(r.status, 422, `${name}: ${r.text}`);
    assert.equal(r.body.field, name);
  }
});

test('who may: a cell, not a role name', async () => {
  const body = () => order([line(id.book, 1)]);
  assert.equal((await call('teacher', 'POST', 'market/orders', body())).status, 403);
  assert.equal((await call('parent', 'POST', 'market/orders', body())).status, 403);
  assert.equal((await call('accounts', 'POST', 'market/orders', body())).status, 403);
  assert.equal((await call('accounts', 'GET', 'market/me/orders')).status, 200);
  assert.equal((await call('teacher', 'GET', 'market/me/orders')).status, 403);
  assert.equal((await call(null, 'POST', 'market/orders', body())).status, 401);
  assert.equal((await call('seller', 'POST', 'market/orders', body())).status, 403);
});

test('me says what the buyer is and whether they may buy', async () => {
  const head = await call('principal', 'GET', 'market/me');
  assert.equal(head.status, 200, head.text);
  assert.equal(head.body.kind, 'school');
  assert.equal(head.body.canPurchase, true);
  assert.equal(head.body.campuses.find((c) => c.id === id.oneBranch).pin, '560038');
  const bursar = await call('accounts', 'GET', 'market/me');
  assert.equal(bursar.body.kind, 'school');
  assert.equal(bursar.body.canPurchase, false);
  assert.equal((await call('parent', 'GET', 'market/me')).body.kind, 'parent');
  assert.equal((await call('seller', 'GET', 'market/me')).status, 403);
});

test('a school on products buys when it holds Marketplace, and not when it holds only the ERP', async () => {
  const hold = (product, held) =>
    owner.query(
      `INSERT INTO tenant_product_change (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
       VALUES ($1, $2, $3, $4, $5, now() - interval '1 minute', 'A test', $6, 'Ops')`,
      [id.platform, id.platformBranch, id.two, product, held, randomUUID()],
    );
  await hold('school_erp', true);
  const closed = await call('other', 'GET', 'market/me');
  assert.equal(closed.body.kind, 'school', 'still the school\u2019s buyer, not a parent');
  assert.equal(closed.body.canPurchase, false);
  assert.equal((await call('other', 'POST', 'market/orders', order([line(id.book, 1)], { campusId: id.twoBranch }))).status, 403);
  await hold('marketplace', true);
  assert.equal((await call('other', 'GET', 'market/me')).body.canPurchase, true);
  const placed = await call('other', 'POST', 'market/orders', order([line(id.book, 1)], { campusId: id.twoBranch }));
  assert.equal(placed.status, 201, placed.text);
});

test('another school reads zero rows of this one’s orders', async () => {
  const mine = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  assert.equal((await call('other', 'GET', `market/orders/${mine.body.id}`)).status, 404);
  const theirs = await call('other', 'GET', 'market/me/orders');
  assert.equal(theirs.body.items.some((o) => o.id === mine.body.id), false);
  assert.equal((await call('other', 'POST', `market/orders/${mine.body.id}/cancel`, {})).status, 404);
  assert.equal((await call('other', 'POST', `market/orders/${mine.body.id}/pay`, {})).status, 404);
});

test('cancelling an unpaid order puts its stock back', async () => {
  const before = await stockOf(id.book);
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 4)]));
  assert.equal(await stockOf(id.book), before - 4);
  const cancelled = await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, { reason: 'Wrong PO' });
  assert.equal(cancelled.status, 200, cancelled.text);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal(cancelled.body.parts[0].status, 'cancelled');
  assert.equal(await stockOf(id.book), before);
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 409);
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 409);
});

test('with no payment keys the order stands, unpaid, and nothing is charged', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 501, pay.text);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'pending_payment');
});

test('paying: every leg named, held, adding up; only a signed capture of the right amount counts; shipping lifts the hold', async () => {
  useGateway(await startFake());
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 2), line(id.book, 3)]));
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 200, pay.text);
  assert.equal(pay.body.keyId, 'rzp_test_key');
  const sent = gateway.orders.at(-1);
  assert.equal(sent.amount, 273000);
  // 7% of the blazers' 2000 = 140, plus 18% GST = 165.20 to the platform; the rest to each seller.
  const blazerPart = placed.body.parts.find((p) => p.totalPaise === 210000);
  const transfers = Object.fromEntries(sent.transfers.map((t) => [t.account, t]));
  assert.equal(transfers['acc_Vendor1001'].amount, 210000 - 16520);
  assert.equal(transfers['acc_Vendor1001'].on_hold, true);
  assert.equal(transfers['acc_Vendor1002'].amount, 63000);
  assert.equal(transfers['acc_Vendor1002'].on_hold, true);
  assert.equal(transfers[PLATFORM_ACCOUNT].amount, 16520);
  assert.equal(sent.transfers.reduce((sum, t) => sum + t.amount, 0), sent.amount);

  // A double tap: the same order, not a second thing to pay.
  const again = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(again.body.orderId, pay.body.orderId);

  // The seller sees nothing until it is paid.
  assert.equal((await call('seller', 'GET', `vendor/orders/${blazerPart.id}`)).status, 404);

  // Not a signed webhook: nothing.
  const forged = await fetch(`${base}/v1/public/payments/razorpay/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'nope' },
    body: JSON.stringify(captured(pay.body.orderId, 273000)),
  });
  assert.equal(forged.status, 401);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'pending_payment');

  // The wrong amount: nothing, and it says so.
  assert.equal(await signed(captured(pay.body.orderId, 100)), 200);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'pending_payment');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_checkout.amount_mismatch' AND entity_id = $1", [placed.body.id]), 1);

  // The right amount, twice: once.
  assert.equal(await signed(captured(pay.body.orderId, 273000)), 200);
  const paid = (await call('principal', 'GET', `market/orders/${placed.body.id}`)).body;
  assert.equal(paid.status, 'paid');
  assert.ok(paid.parts.every((p) => p.status === 'paid' && p.escrowState === 'held'));
  assert.equal(await signed(captured(pay.body.orderId, 273000)), 200);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_checkout.paid' AND entity_id = $1", [placed.body.id]), 1);

  // No payment row: a vendor's money is not in the school's books.
  assert.equal(await count('SELECT count(*) FROM payment WHERE provider_ref = $1', [pay.body.orderId]), 0);

  // The seller now sees it, without the buyer's account or anything but delivery.
  const seen = await call('seller', 'GET', `vendor/orders/${blazerPart.id}`);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.shipTo.name, 'R Menon');
  assert.equal(seen.text.includes('head@mk-one'), false);
  // And not the other seller's part.
  const otherPart = placed.body.parts.find((p) => p.id !== blazerPart.id);
  assert.equal((await call('seller', 'GET', `vendor/orders/${otherPart.id}`)).status, 404);

  // A paid order cannot be cancelled here.
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 409);

  assert.equal((await call('seller', 'POST', `vendor/orders/${blazerPart.id}/status`, { to: 'accepted' })).status, 200);
  assert.equal(gateway.patches.length, 0, 'accepting releases nothing');

  // Shipping while the aggregator is down: shipped, still held, and it says so.
  gateway.failPatch = true;
  const shipped = await call('seller', 'POST', `vendor/orders/${blazerPart.id}/status`, { to: 'shipped' });
  assert.equal(shipped.status, 200, shipped.text);
  let part = (await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.parts.find((p) => p.id === blazerPart.id);
  assert.equal(part.status, 'shipped');
  assert.equal(part.escrowState, 'held');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_order.hold_not_released' AND entity_id = $1", [blazerPart.id]), 1);

  // Delivered tries again, for that seller's transfer only.
  gateway.failPatch = false;
  assert.equal((await call('seller', 'POST', `vendor/orders/${blazerPart.id}/status`, { to: 'delivered' })).status, 200);
  part = (await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.parts.find((p) => p.id === blazerPart.id);
  assert.equal(part.escrowState, 'released');
  assert.equal(gateway.patches.length, 1);
  assert.deepEqual(gateway.patches[0].body, { on_hold: false });
  const other = (await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.parts.find((p) => p.id === otherPart.id);
  assert.equal(other.escrowState, 'held');
});

test('an aggregator that is down opens nothing, and the order can be paid later', async () => {
  gateway.failOrder = true;
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 503, pay.text);
  gateway.failOrder = false;
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 200);
});

test('money for a cancelled order is not credited, and is flagged to return', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, {});
  assert.equal(await signed(captured(pay.body.orderId, placed.body.totalPaise)), 200);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'cancelled');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_checkout.capture_after_cancel' AND entity_id = $1", [placed.body.id]), 1);
});

test('a seller with a commission cannot be sold from until the platform account exists', async () => {
  const saved = process.env.MARKET_PLATFORM_ACCOUNT;
  delete process.env.MARKET_PLATFORM_ACCOUNT;
  try {
    const stock = await stockOf(id.blazer);
    const r = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]));
    assert.equal(r.status, 503, r.text);
    assert.equal(await stockOf(id.blazer), stock);
  } finally {
    process.env.MARKET_PLATFORM_ACCOUNT = saved;
  }
});

// ------------------------------------------------- the buyer's fee (S4-MKT-10, ADR-0032 rule 7)

test('only an operator sets the fee, never in the past, and every change is audited', async () => {
  const body = { rateBp: 500, reason: 'The starting figure' };
  assert.equal((await call('principal', 'POST', 'platform/market-fee', body)).status, 403);
  assert.equal((await call('seller', 'POST', 'platform/market-fee', body)).status, 403);
  assert.equal((await call(null, 'POST', 'platform/market-fee', body)).status, 401);
  assert.equal((await call('principal', 'GET', 'platform/market-fee')).status, 403);
  assert.equal((await call('operator', 'POST', 'platform/market-fee', { ...body, rateBp: 5001 })).status, 400);
  assert.equal((await call('operator', 'POST', 'platform/market-fee', { ...body, reason: '' })).status, 400);
  const past = await call('operator', 'POST', 'platform/market-fee', { ...body, effectiveFrom: '2020-01-01T00:00:00Z' });
  assert.equal(past.status, 422);
  assert.equal(past.body.field, 'effectiveFrom');

  const later = await call('operator', 'POST', 'platform/market-fee', { rateBp: 900, reason: 'Next year', effectiveFrom: '2099-01-01T00:00:00Z' });
  assert.equal(later.status, 201, later.text);
  assert.equal((await call(null, 'GET', 'market/fee')).body.rateBp, 0, 'a later date changes nothing today');

  const set = await call('operator', 'POST', 'platform/market-fee', body);
  assert.equal(set.status, 201, set.text);
  const open = await call(null, 'GET', 'market/fee');
  assert.equal(open.status, 200, 'readable before signing in');
  assert.equal(open.body.rateBp, 500);
  assert.equal(open.body.gstRateBp, 1800);
  const history = await call('operator', 'GET', 'platform/market-fee');
  assert.equal(history.body[0].rateBp, 900);
  assert.equal(history.body[1].reason, 'The starting figure');
  assert.equal(history.body[1].setBy.length > 0, true);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'market_fee.set' AND entity_id = $1", [set.body.id]), 1);
});

test('the buyer pays the fee: per seller, on the goods with GST, and the seller’s leg does not change', async () => {
  // The stand-in gateway from the paying test is still answering.
  // ₹1,000 + 5% GST from one seller, ₹200 + 5% from another.
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1), line(id.book, 1)]));
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.feeRateBp, 500);
  assert.equal(placed.body.feePaise, 5250 + 1050);
  assert.equal(placed.body.feeGstPaise, 945 + 189);
  assert.equal(placed.body.totalPaise, 105000 + 21000 + 6300 + 1134);
  const blazerPart = placed.body.parts.find((p) => p.totalPaise === 105000);
  assert.equal(blazerPart.feePaise, 5250, 'a seller’s total is still goods and GST');

  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 200, pay.text);
  assert.equal(pay.body.amountPaise, placed.body.totalPaise);
  const sent = gateway.orders.find((o) => o.id === pay.body.orderId);
  const legs = Object.fromEntries(sent.transfers.map((t) => [t.account, t]));
  assert.equal(legs['acc_Vendor1001'].amount, 105000 - 8260, 'the seller’s leg is what it was with no fee');
  assert.equal(legs['acc_Vendor1002'].amount, 21000);
  assert.equal(legs[PLATFORM_ACCOUNT].amount, 8260 + 6300 + 1134, 'commission and the fee, to the platform');
  assert.equal(legs[PLATFORM_ACCOUNT].on_hold, false);
  assert.equal(sent.transfers.reduce((sum, t) => sum + t.amount, 0), sent.amount, 'every rupee is named to somebody');

  // Only the whole amount counts as paid.
  assert.equal(await signed(captured(pay.body.orderId, 126000)), 200);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'pending_payment', 'goods without the fee is the wrong amount');
  assert.equal(await signed(captured(pay.body.orderId, placed.body.totalPaise)), 200);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'paid');

  const other = await call('other', 'GET', `market/orders/${placed.body.id}`);
  assert.equal(other.status, 404, 'another school reads none of it');
});

test('a fee that changed since the buyer saw it asks again, and takes nothing', async () => {
  const stock = await stockOf(id.book);
  const stale = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { expectedFeeBp: 150 }));
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.body.field, 'fee');
  assert.match(stale.body.message, /now 5%, not the 1.5%/);
  assert.equal(await stockOf(id.book), stock);
  assert.equal((await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { expectedFeeBp: 500 }))).status, 201);
  assert.equal((await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { expectedFeeBp: 'x' }))).status, 422);
});

test('an order keeps the fee it was placed under', async () => {
  const before = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  assert.equal(before.body.feePaise, 1050);
  const zero = await call('operator', 'POST', 'platform/market-fee', { rateBp: 0, reason: 'A concession month' });
  assert.equal(zero.status, 201, zero.text);
  assert.equal((await call('principal', 'GET', `market/orders/${before.body.id}`)).body.feePaise, 1050);
  const after = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  assert.equal(after.body.feePaise, 0);
  assert.equal(after.body.totalPaise, 21000);
  assert.equal((await call('operator', 'POST', 'platform/market-fee', { rateBp: 500, reason: 'Back to the figure' })).status, 201);
});

test('with a fee to take and no platform account, nothing is placed and nothing is taken', async () => {
  const saved = process.env.MARKET_PLATFORM_ACCOUNT;
  delete process.env.MARKET_PLATFORM_ACCOUNT;
  try {
    const stock = await stockOf(id.book);
    const r = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
    assert.equal(r.status, 503, r.text);
    assert.equal(await stockOf(id.book), stock);
  } finally {
    process.env.MARKET_PLATFORM_ACCOUNT = saved;
  }
});

test('the database refuses a fee that does not add up, and a placed fee cannot change', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  await assert.rejects(owner.query('UPDATE store_checkout SET fee_paise = 0, total_paise = total_paise - 1050 WHERE id = $1', [placed.body.id]), /do not change once it is placed/);
  await owner.query('BEGIN');
  try {
    await owner.query(`SET CONSTRAINTS ALL IMMEDIATE`);
    await assert.rejects(
      owner.query(
        `INSERT INTO store_checkout (tenant_id, branch_id, buyer_user_id, po_number, buyer_legal_name, buyer_gstin, taxable_paise, gst_paise, total_paise, idempotency_key, fee_rate_bp, fee_gst_rate_bp, fee_paise, fee_gst_paise)
         VALUES ($1, $2, $3, 'PO-X', 'X', $4, 100, 0, 100, 'a-key-for-this-test', 500, 1800, 5, 1)`,
        [id.one, id.oneBranch, id.onePrincipal, GSTIN],
      ),
      /store_checkout_money/,
    );
  } finally {
    await owner.query('ROLLBACK');
  }
});

// --------------------------------------- shops, collecting and cash (S4-MKT-07, ADR-0031)

const SHOP = { kind: 'uniforms', address: '12, ITPL Main Road', area: 'Whitefield', city: 'Bengaluru', pin: '560066', lat: 12.9698, lng: 77.75, opensMin: 0, closesMin: 1440, closedOn: null, readyMinutes: 45, offersDelivery: true, offersPickup: true, offersCod: true };
const NEAR = { 'x-buyer-near': '12.978,77.64' }; // Indiranagar, about 12 km.
const openRead = async (path, headers = {}) => (await fetch(`${base}/v1/${path}`, { headers })).json();
const threadlineSlug = () => `threadline-${id.threadline}`;
const sarvodayaSlug = () => `sarvodaya-${id.sarvodaya}`;
const move = (orderId, body) => call('seller', 'POST', `vendor/orders/${orderId}/status`, body);

test('a seller sets its own place, hours and services; nobody else can, and silly ones are refused', async () => {
  assert.equal((await call('principal', 'PUT', 'vendor/shop', SHOP)).status, 403);
  assert.equal((await call(null, 'PUT', 'vendor/shop', SHOP)).status, 401);
  const before = await call('seller', 'GET', 'vendor/shop');
  assert.equal(before.status, 200, before.text);
  assert.equal(before.body.lat, null);
  assert.equal((await openRead('market/sellers')).pins.length, 0, 'no place, no pin');

  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, lat: 51.5 })).status, 400, 'not in India');
  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, pin: '012345' })).status, 400);
  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, kind: 'casino' })).status, 400);
  const backwards = await call('seller', 'PUT', 'vendor/shop', { ...SHOP, opensMin: 600, closesMin: 500 });
  assert.equal(backwards.status, 422);
  assert.equal(backwards.body.field, 'closesMin');

  const set = await call('seller', 'PUT', 'vendor/shop', SHOP);
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.lat, 12.9698);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'vendor.shop_changed' AND entity_id = $1", [id.threadline]), 1);
});

test('nearby: km only from a place sent in a header, nearest first; no place means no distance', async () => {
  const blind = await openRead('market/sellers');
  const shop = blind.items.find((s) => s.slug.endsWith(id.threadline));
  assert.equal(shop.km, null);
  assert.equal(shop.kind, 'uniforms');
  assert.equal(shop.services.pickup, true);
  assert.equal(shop.services.cod, false, 'cash is off until a deployment turns it on');
  assert.equal(blind.items.find((s) => s.slug.endsWith(id.sarvodaya)).services.pickup, false, 'nowhere to collect from');
  assert.equal(blind.pins.length, 1);

  const near = await openRead('market/sellers', NEAR);
  assert.equal(near.items[0].slug.endsWith(id.threadline), true);
  assert.ok(near.items[0].km > 10 && near.items[0].km < 14, `km ${near.items[0].km}`);
  assert.equal(near.items[1].km, null, 'a seller with no place comes after');
  assert.equal(near.items[0].open, true);

  assert.equal((await openRead('market/sellers?within=5', NEAR)).total, 0);
  assert.equal((await openRead('market/sellers?within=25', NEAR)).total, 1);
  assert.equal((await openRead('market/sellers?within=25')).total, 0, 'a radius with no place finds nothing rather than guessing');
  assert.equal((await openRead('market/sellers?within=25', { 'x-buyer-near': 'nonsense' })).total, 0);
  assert.equal((await openRead('market/sellers?within=25', { 'x-buyer-near': '51.5,-0.1' })).total, 0, 'not in India is no place');
  assert.equal((await openRead('market/sellers?open=1')).total, 1, 'a seller with no hours set is not called open');

  const products = await openRead('market/products?within=25', NEAR);
  assert.ok(products.items.length > 0);
  assert.ok(products.items.every((p) => p.nearest && p.nearest.km <= 25 && p.seller.slug.endsWith(id.threadline)));
  assert.equal((await openRead('market/products?within=25')).items.length, 0);
});

test('collecting: a code for the buyer that no vendor route returns, and only the right code hands it over', async () => {
  const refused = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { methods: { [sarvodayaSlug()]: 'pickup' } }));
  assert.equal(refused.status, 422);
  assert.equal(refused.body.field, 'lines');
  assert.match(refused.body.message, /does not offer collection/);

  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(placed.status, 201, placed.text);
  const part = placed.body.parts[0];
  assert.equal(part.fulfilment, 'pickup');
  assert.match(part.pickup.code, /^[0-9]{6}$/);
  assert.equal(part.pickup.city, 'Bengaluru');
  assert.equal(part.pickup.readyMinutes, 45);
  const code = part.pickup.code;

  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(await signed(captured(pay.body.orderId, placed.body.totalPaise)), 200);

  const seen = await call('seller', 'GET', `vendor/orders/${part.id}`);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.fulfilment, 'pickup');
  assert.equal(seen.text.includes(code), false, 'the shop must ask the buyer for it');

  assert.equal((await move(part.id, { to: 'ready_for_pickup' })).status, 409, 'not before it is accepted');
  assert.equal((await move(part.id, { to: 'accepted' })).status, 200);
  assert.equal((await move(part.id, { to: 'shipped' })).status, 409, 'an order to be collected is not shipped');
  assert.equal((await move(part.id, { to: 'cancelled', reason: 'No' })).status, 409, 'an order paid online is refunded, not cancelled');
  assert.equal((await move(part.id, { to: 'ready_for_pickup' })).status, 200);

  const wrong = code === '000000' ? '111111' : '000000';
  const holds = gateway.patches.length;
  assert.equal((await move(part.id, { to: 'collected' })).status, 422, 'no code at all');
  const miss = await move(part.id, { to: 'collected', code: wrong });
  assert.equal(miss.status, 422);
  assert.equal(miss.body.field, 'code');
  assert.equal(gateway.patches.length, holds, 'a wrong code releases nothing');
  for (let i = 0; i < 3; i += 1) await move(part.id, { to: 'collected', code: wrong });
  const locked = await move(part.id, { to: 'collected', code });
  assert.equal(locked.status, 409, 'locked, even for the right code');
  assert.match(locked.body.message, /Too many wrong codes/);
  const logged = await owner.query("SELECT to_jsonb(a) AS row FROM audit_event a WHERE entity_id = $1 AND action LIKE 'store_order.pickup%'", [part.id]);
  assert.ok(logged.rows.length >= 5);
  assert.equal(JSON.stringify(logged.rows).includes(code), false, 'no code in the audit');

  await owner.query('UPDATE store_order SET pickup_locked_until = NULL WHERE id = $1', [part.id]);
  const handed = await move(part.id, { to: 'collected', code });
  assert.equal(handed.status, 200, handed.text);
  assert.equal(handed.body.status, 'collected');
  assert.equal(handed.body.escrowState, 'released', 'collecting releases the hold, as shipping does');
  assert.equal(gateway.patches.length, holds + 1);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.parts[0].status, 'collected');
  assert.equal((await move(part.id, { to: 'collected', code })).status, 409, 'once');
});

test('an order keeps the place it named when the shop moves, and a seller can switch collection off', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, city: 'Mysuru', offersPickup: false })).status, 200);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.parts[0].pickup.city, 'Bengaluru');
  const off = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(off.status, 422);
  assert.equal((await openRead('market/sellers')).items.find((s) => s.slug.endsWith(id.threadline)).services.pickup, false);
  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, offersDelivery: false })).status, 200);
  const noDelivery = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]));
  assert.equal(noDelivery.status, 422);
  assert.match(noDelivery.body.message, /does not deliver/);
  assert.equal((await call('seller', 'PUT', 'vendor/shop', SHOP)).status, 200);
});

test('cash is refused until a deployment opens it', async () => {
  delete process.env.MARKET_CASH_ENABLED;
  const stock = await stockOf(id.blazer);
  const r = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod' }));
  assert.equal(r.status, 422);
  assert.equal(r.body.field, 'payment');
  assert.equal(await stockOf(id.blazer), stock);
  assert.equal((await openRead('market/fee')).cashOpen, false);
});

test('cash: nothing goes to the gateway, and what the platform is owed appears when it is handed over', async () => {
  process.env.MARKET_CASH_ENABLED = '1';
  assert.equal((await openRead('market/fee')).cashOpen, true);
  const orders = gateway.orders.length;
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod' }));
  assert.equal(placed.status, 201, placed.text);
  const part = placed.body.parts[0];
  assert.equal(placed.body.status, 'placed');
  assert.equal(part.status, 'placed');
  assert.equal(part.cash, true);
  assert.equal(part.escrowState, 'cash', 'no page may say the money is held');
  assert.equal(part.feePaise, 5250);
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 409, 'nothing to pay online');
  assert.equal(gateway.orders.length, orders);

  const owed = () => owner.query('SELECT commission_paise, commission_gst_paise, fee_paise, fee_gst_paise, total_paise FROM vendor_payable WHERE store_order_id = $1', [part.id]);
  assert.equal((await move(part.id, { to: 'accepted' })).status, 200);
  assert.equal((await move(part.id, { to: 'shipped' })).status, 200);
  assert.equal((await owed()).rows.length, 0, 'nothing is owed until it is handed over');
  const done = await move(part.id, { to: 'delivered' });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.body.escrowState, 'cash');
  const row = (await owed()).rows[0];
  assert.equal(Number(row.commission_paise), 7000);
  assert.equal(Number(row.commission_gst_paise), 1260);
  assert.equal(Number(row.fee_paise), 5250);
  assert.equal(Number(row.fee_gst_paise), 945);
  assert.equal(Number(row.total_paise), 14455);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'vendor_payable.recorded'"), 1);
  assert.equal(gateway.patches.filter((p) => p.url.includes(part.id)).length, 0, 'no hold to lift');
  assert.equal((await move(part.id, { to: 'cancelled', reason: 'Too late' })).status, 409);
});

test('a pick-up is paid first: cash is refused, alone or beside a delivery, and nothing is taken', async () => {
  const blazers = await stockOf(id.blazer);
  const books = await stockOf(id.book);
  const alone = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod', methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(alone.status, 422, alone.text);
  assert.equal(alone.body.field, 'payment');
  assert.match(alone.body.message, /paid online first/);
  const mixed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1), line(id.book, 1)], { payment: 'cod', methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(mixed.status, 422, mixed.text);
  assert.equal(mixed.body.field, 'payment');
  assert.equal(await stockOf(id.blazer), blazers, 'nothing is taken by a refusal');
  assert.equal(await stockOf(id.book), books);
  const online = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(online.status, 201, online.text);
  assert.equal(online.body.parts[0].cash, false);
  assert.equal((await call('principal', 'POST', `market/orders/${online.body.id}/cancel`, {})).status, 200);
});

test('refused at the door: a reason, the stock back, nothing owed, and the checkout closes with its last part', async () => {
  const stock = await stockOf(id.blazer);
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 2)], { payment: 'cod' }));
  const part = placed.body.parts[0];
  assert.equal(await stockOf(id.blazer), stock - 2);
  await move(part.id, { to: 'accepted' });
  assert.equal((await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 409, 'once a seller has taken it on, ask the seller');
  await move(part.id, { to: 'shipped' });
  const noReason = await move(part.id, { to: 'cancelled' });
  assert.equal(noReason.status, 422);
  assert.equal(noReason.body.field, 'reason');
  assert.equal(await stockOf(id.blazer), stock - 2);
  const off = await move(part.id, { to: 'cancelled', reason: 'Refused at the door' });
  assert.equal(off.status, 200, off.text);
  assert.equal(await stockOf(id.blazer), stock);
  assert.equal(await count('SELECT count(*) FROM vendor_payable WHERE store_order_id = $1', [part.id]), 0);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'cancelled');
});

test('a buyer can call off a cash order until a seller takes it on', async () => {
  const stock = await stockOf(id.book);
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { payment: 'cod' }));
  const r = await call('principal', 'POST', `market/orders/${placed.body.id}/cancel`, {});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.status, 'cancelled');
  assert.equal(await stockOf(id.book), stock);
});

test('cash stops at the ceiling with the fee in it, and a seller can stop taking it', async () => {
  id.big = await sku(id.sarvodaya, 'BIG', 'Big thing', 4760000, 10);
  // ₹49,980 of goods is under ₹50,000. With the fee, it is not.
  const over = await call('principal', 'POST', 'market/orders', order([line(id.big, 1)], { payment: 'cod' }));
  assert.equal(over.status, 422);
  assert.equal(over.body.field, 'payment');
  assert.match(over.body.message, /including the platform fee/);
  assert.equal(await stockOf(id.big), 10);
  assert.equal((await call('principal', 'POST', 'market/orders', order([line(id.big, 1)]))).status, 201, 'paid online is fine');
  assert.equal((await call('seller', 'PUT', 'vendor/shop', { ...SHOP, offersCod: false })).status, 200);
  const off = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod' }));
  assert.equal(off.status, 422);
  assert.match(off.body.message, /does not take cash/);
  assert.equal((await call('seller', 'PUT', 'vendor/shop', SHOP)).status, 200);
});

test('another school reads none of it, and another seller cannot move it', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  const r = await call('other', 'GET', `market/orders/${placed.body.id}`);
  assert.equal(r.status, 404);
  assert.equal(r.text.includes(placed.body.parts[0].pickup.code), false);
  assert.equal((await call('principal', 'POST', `vendor/orders/${placed.body.parts[0].id}/status`, { to: 'accepted' })).status, 403);
  const book = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  assert.equal((await move(book.body.parts[0].id, { to: 'accepted' })).status, 404, 'another vendor’s order is not found');
});

test('pure place arithmetic', async () => {
  const { haversineKm, parseNear, isOpenNow } = await import('../dist/marketplace/shop-place.js');
  assert.ok(Math.abs(haversineKm({ lat: 12.9698, lng: 77.75 }, { lat: 13.0827, lng: 80.2707 }) - 273) < 5, 'Bengaluru to Chennai');
  assert.equal(haversineKm({ lat: 12, lng: 77 }, { lat: 12, lng: 77 }), 0);
  assert.deepEqual(parseNear('12.97123,77.75456'), { lat: 12.971, lng: 77.755 }, 'about 100 metres');
  for (const bad of [undefined, '', 'x', '12.9', '91,200', '12.9;77.7', '1e1,77']) assert.equal(parseNear(bad), null, String(bad));
  const hours = { opens: 540, closes: 1200, closedOn: 0 };
  const at = (iso) => Date.parse(iso);
  assert.equal(isOpenNow(hours, at('2026-11-04T04:00:00Z')), true, 'Wednesday 9:30 in India');
  assert.equal(isOpenNow(hours, at('2026-11-04T03:00:00Z')), false, 'before it opens');
  assert.equal(isOpenNow(hours, at('2026-11-04T14:30:00Z')), false, 'exactly at closing');
  assert.equal(isOpenNow(hours, at('2026-11-08T06:00:00Z')), false, 'closed Sundays');
});

test('a seller reads what to collect in cash, the fee in it', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod' }));
  const part = placed.body.parts[0];
  const seen = await call('seller', 'GET', `vendor/orders/${part.id}`);
  assert.equal(seen.body.cash, true);
  assert.equal(seen.body.collectPaise, 105000 + 5250 + 945);
  assert.ok(Date.parse(seen.body.placedAt) > 0, 'a cash order has no paid time, so it says when it was placed');
  const online = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]));
  const pay = await call('principal', 'POST', `market/orders/${online.body.id}/pay`, {});
  assert.equal(await signed(captured(pay.body.orderId, online.body.totalPaise)), 200);
  assert.equal((await call('seller', 'GET', `vendor/orders/${online.body.parts[0].id}`)).body.collectPaise, 0, 'nothing to take in hand');
});

// ------------------------------------------- anyone with a phone (S4-MKT-13, ADR-0031 rule 4)

async function shopperToken(key, email) {
  if (token[key]) return;
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const { rows } = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id", [id.open, `Shopper ${key}`, email, `+9198${String(10000000 + Object.keys(token).length)}`]);
  id[key] = rows[0].id;
  await auth.setPassword(id.open, rows[0].id, PASSWORD);
  const r = await fetch(`${base}/v1/auth/password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantSlug: 'open-learning', email, password: PASSWORD }) });
  const text = await r.text();
  assert.equal(r.status, 200, text);
  token[key] = JSON.parse(text).accessToken;
}
const asShopper = (over = {}) => ({ contactName: 'Priya Nair', contactPhone: '9886045678', idempotencyKey: `key-${randomUUID()}`, ...over });

test('a shopper collects with no school, no PO and no GSTIN, and pays the fee', async () => {
  await shopperToken('shopA', 'a@shop.example');
  const me = await call('shopA', 'GET', 'market/me');
  assert.equal(me.status, 200, me.text);
  assert.equal(me.body.kind, 'shopper');
  assert.deepEqual(me.body.campuses, [], 'the storefront reads these on every shopper, as it does a school’s');
  const placed = await call('shopA', 'POST', 'market/orders', asShopper({ lines: [line(id.blazer, 1)], methods: { [threadlineSlug()]: 'pickup' }, payment: 'upi' }));
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.buyerKind, 'shopper');
  assert.equal(placed.body.poNumber, null);
  assert.equal(placed.body.shipTo.campusName, null);
  assert.equal(placed.body.parts[0].fulfilment, 'pickup');
  assert.equal(placed.body.parts[0].supplyType, 'intra_state', 'collected, it is taxed where the shop is');
  assert.equal(placed.body.totalPaise, 105000 + 5250 + 945);
  const pay = await call('shopA', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 200, pay.text);
  assert.equal(await signed(captured(pay.body.orderId, placed.body.totalPaise)), 200);
  assert.equal((await call('shopA', 'GET', `market/orders/${placed.body.id}`)).body.status, 'paid');

  const seen = await call('seller', 'GET', `vendor/orders/${placed.body.parts[0].id}`);
  assert.equal(seen.status, 200, 'the seller finds it through the open tenant');
  assert.equal(seen.body.schoolName, null);
  assert.equal(seen.text.includes(placed.body.parts[0].pickup.code), false);
  assert.equal((await move(placed.body.parts[0].id, { to: 'accepted' })).status, 200);
  assert.equal((await move(placed.body.parts[0].id, { to: 'ready_for_pickup' })).status, 200);
  const handed = await move(placed.body.parts[0].id, { to: 'collected', code: placed.body.parts[0].pickup.code });
  assert.equal(handed.status, 200, handed.text);
  assert.equal(handed.body.escrowState, 'released');
});

test('delivery needs an address, a PIN and a state, and the tax follows the state', async () => {
  const body = (over) => asShopper({ lines: [line(id.book, 1)], payment: 'card', ...over });
  const lacking = [[{}, 'address'], [{ address: '4, Bazaar Street, Madurai' }, 'pincode'], [{ address: '4, Bazaar Street, Madurai', pincode: '625001' }, 'state'], [{ address: '4, Bazaar Street, Madurai', pincode: '625001', state: '99' }, 'state'], [{ address: '4, Bazaar Street, Madurai', pincode: '625001', state: 'TN' }, 'state']];
  const stock = await stockOf(id.book);
  for (const [over, name] of lacking) {
    const r = await call('shopA', 'POST', 'market/orders', body(over));
    assert.equal(r.status, 422, JSON.stringify(over) + r.text);
    assert.equal(r.body.field, name);
  }
  assert.equal(await stockOf(id.book), stock, 'nothing is taken by a refusal');
  const placed = await call('shopA', 'POST', 'market/orders', body({ address: '4, Bazaar Street, Madurai', pincode: '625001', state: '33' }));
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.parts[0].supplyType, 'inter_state', 'Tamil Nadu from a seller in Maharashtra');
  assert.equal(placed.body.shipTo.pincode, '625001');
  const home = await call('shopA', 'POST', 'market/orders', body({ address: '4, Andheri West, Mumbai', pincode: '400058', state: '27' }));
  assert.equal(home.body.parts[0].supplyType, 'intra_state');
});

test('one shopper cannot read, pay or cancel another’s order, though they share a tenant', async () => {
  await shopperToken('shopB', 'b@shop.example');
  const mine = await call('shopA', 'POST', 'market/orders', asShopper({ lines: [line(id.book, 1)], methods: { [sarvodayaSlug()]: 'delivery' }, address: '4, Bazaar Street, Madurai', pincode: '625001', state: '33', payment: 'upi' }));
  assert.equal(mine.status, 201, mine.text);
  const stock = await stockOf(id.book);
  assert.equal((await call('shopB', 'GET', `market/orders/${mine.body.id}`)).status, 404);
  assert.equal((await call('shopB', 'POST', `market/orders/${mine.body.id}/pay`, {})).status, 404);
  assert.equal((await call('shopB', 'POST', `market/orders/${mine.body.id}/cancel`, {})).status, 404);
  assert.equal(await stockOf(id.book), stock);
  const list = await call('shopB', 'GET', 'market/me/orders');
  assert.equal(list.status, 200, list.text);
  assert.equal(list.body.items.length, 0);
  const own = await call('shopA', 'GET', 'market/me/orders');
  assert.ok(own.body.items.some((o) => o.id === mine.body.id));
  assert.equal((await call('shopA', 'POST', `market/orders/${mine.body.id}/cancel`, {})).status, 200);
});

test('a school and a shopper read none of each other’s, and a school’s rules did not loosen', async () => {
  const schoolOrder = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  assert.equal((await call('shopA', 'GET', `market/orders/${schoolOrder.body.id}`)).status, 404);
  const theirs = await call('shopA', 'POST', 'market/orders', asShopper({ lines: [line(id.blazer, 1)], methods: { [threadlineSlug()]: 'pickup' }, payment: 'upi' }));
  assert.equal((await call('principal', 'GET', `market/orders/${theirs.body.id}`)).status, 404);
  assert.equal((await call('teacher', 'POST', 'market/orders', order([line(id.book, 1)]))).status, 403, 'still a cell');
  assert.equal((await call('parent', 'GET', 'market/me/orders')).status, 403);
  const noPo = await call('principal', 'POST', 'market/orders', { ...asShopper({ lines: [line(id.book, 1)] }), campusId: id.oneBranch, gstin: GSTIN });
  assert.equal(noPo.status, 422);
  assert.equal(noPo.body.field, 'poNumber', 'a school still needs one');
  assert.equal((await call('principal', 'POST', 'market/orders', order([line(id.book, 1)], { payment: 'upi' }))).status, 422, 'a school pays as before');
  assert.equal((await call(null, 'POST', 'market/orders', asShopper({ lines: [line(id.book, 1)] }))).status, 401);
});

test('a shopper pays cash like anyone, and the shop’s record shows it', async () => {
  process.env.MARKET_CASH_ENABLED = '1';
  const placed = await call('shopA', 'POST', 'market/orders', asShopper({ lines: [line(id.blazer, 1)], address: '4, Andheri West, Mumbai', pincode: '400058', state: '27', payment: 'cod' }));
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.parts[0].cash, true);
  const part = placed.body.parts[0];
  await move(part.id, { to: 'accepted' });
  await move(part.id, { to: 'shipped' });
  assert.equal((await move(part.id, { to: 'delivered' })).status, 200);
  const row = await owner.query('SELECT school_id, total_paise FROM vendor_payable WHERE store_order_id = $1', [part.id]);
  assert.equal(row.rows[0].school_id, id.open);
  assert.equal(Number(row.rows[0].total_paise), 7000 + 1260 + 5250 + 945);
});

test('the service holds the line the route decorators held: reading is not paying or cancelling', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const stock = await stockOf(id.book);
  assert.equal((await call('accounts', 'GET', `market/orders/${placed.body.id}`)).status, 200, 'R reads');
  assert.equal((await call('accounts', 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 403, 'R does not pay');
  assert.equal((await call('accounts', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 403, 'R does not cancel');
  for (const who of ['teacher', 'parent']) {
    assert.equal((await call(who, 'GET', `market/orders/${placed.body.id}`)).status, 403, who);
    assert.equal((await call(who, 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 403, who);
    assert.equal((await call(who, 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 403, who);
  }
  assert.equal((await call('other', 'POST', `market/orders/${placed.body.id}/pay`, {})).status, 404, 'another school');
  assert.equal((await call('other', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 404, 'another school');
  assert.equal((await call('seller', 'POST', `market/orders/${placed.body.id}/cancel`, {})).status, 403, 'a platform account');
  assert.equal(await stockOf(id.book), stock);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'pending_payment');
});

// ------------------------------------------------------- what a seller pays (S4-MKT-09, ADR-0032)

test('pure arithmetic: the line, the base and the month', async () => {
  const p = await import('../dist/marketplace/seller-pricing.js');
  const T = 10_000_00;
  assert.equal(p.commissionBase(0, 5_000_00, T), 0, 'under the line');
  assert.equal(p.commissionBase(8_000_00, 2_000_00, T), 0, 'exactly at the line');
  assert.equal(p.commissionBase(8_000_00, 3_000_00, T), 1_000_00, 'only the part above');
  assert.equal(p.commissionBase(12_000_00, 3_000_00, T), 3_000_00, 'all of it, once over');
  const P = p.DEFAULT_SELLER_PRICING;
  assert.deepEqual(P, { subscriptionPaise: 49900, thresholdPaise: 1000000, defaultRateBp: 500, gstRateBp: 1800, dueDays: 7, graceDays: 7 }, 'the owner’s numbers');
  const month = (over) => p.monthCharge({ sales: 0, taken: 0, rateBp: 500, pricing: P, waived: false, cashFee: 0, ...over });
  assert.deepEqual(month({}), { kind: 'subscription', commissionDue: 0, base: 49900, baseGst: 8982, total: 58882 }, 'a month with no sales: ₹588.82');
  assert.equal(month({ sales: 1000000 }).kind, 'subscription', 'at the line is still the subscription');
  const over = month({ sales: 1000001 });
  assert.equal(over.kind, 'commission');
  assert.equal(over.base, 50000, 'all of it, and no subscription');
  assert.equal(month({ sales: 5000000, taken: 200000 }).base, 50000, 'what legs took comes off');
  assert.equal(month({ waived: true }).total, 0, 'a concession');
  assert.equal(month({ waived: true, sales: 2000000 }).base, 100000, 'a concession is on the subscription, not commission');
  assert.equal(month({ waived: true, cashFee: 500 }).total, 500, 'a buyer’s fee is never the shop’s to keep');
  assert.equal(month({ taken: 60000 }).base, 0, 'never below nothing');
  assert.equal(p.monthOf(new Date('2026-10-31T18:29:00Z')), '2026-10-01');
  assert.equal(p.monthOf(new Date('2026-10-31T18:31:00Z')), '2026-11-01', 'by the calendar in India');
  assert.equal(p.nextMonth('2026-12-01'), '2027-01-01');
  assert.equal(p.addDays('2026-12-01', 7), '2026-12-08');
});

const sellerPricing = (over = {}) => owner.query(
  `INSERT INTO seller_pricing (tenant_id, subscription_paise, threshold_paise, default_rate_bp, gst_rate_bp, due_days, grace_days, effective_from, reason, created_by, created_by_label)
   VALUES ($1, $2, $3, 500, 1800, 7, 7, $4, 'A test', $5, 'Ops')`,
  [id.platform, over.subscription ?? 49900, over.threshold ?? 1000000, over.from ?? new Date(), id.operator],
);
const payableMonth = "date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date";

test('an order’s leg takes commission only above the month’s line, and two orders cannot share the allowance', async () => {
  await sellerPricing();
  id.line = await vendor('LineShop', 7, 500);
  id.lineSku = await sku(id.line, 'LN', 'Line item', 400000, 100);
  const first = await call('principal', 'POST', 'market/orders', order([line(id.lineSku, 1)]));
  assert.equal(first.status, 201, first.text);
  const legs = (o) => owner.query('SELECT commission_base_paise, commission_paise FROM store_order WHERE id = $1', [o.body.parts[0].id]).then((r) => r.rows[0]);
  assert.equal(Number((await legs(first)).commission_paise), 0, '₹4,000 is under the line');
  const both = await Promise.all([call('principal', 'POST', 'market/orders', order([line(id.lineSku, 1)])), call('principal', 'POST', 'market/orders', order([line(id.lineSku, 1)]))]);
  assert.ok(both.every((r) => r.status === 201));
  const bases = (await Promise.all(both.map(legs))).map((r) => Number(r.commission_base_paise)).sort((a, b) => a - b);
  assert.deepEqual(bases, [0, 200000], 'of ₹4,000 + ₹4,000 + ₹4,000, exactly ₹2,000 is over the line, whichever came second');
  const sold = await owner.query('SELECT taxable_paise FROM vendor_month_sales WHERE vendor_id = $1', [id.line]);
  assert.equal(Number(sold.rows[0].taxable_paise), 1200000);
  assert.equal((await call('principal', 'POST', `market/orders/${first.body.id}/cancel`, {})).status, 200);
  assert.equal(Number((await owner.query('SELECT taxable_paise FROM vendor_month_sales WHERE vendor_id = $1', [id.line])).rows[0].taxable_paise), 800000, 'a cancelled order leaves the total');
});

test('only an operator raises, marks and changes; a month is raised once, and only once it has ended', async () => {
  const thisMonth = (await owner.query(`SELECT ${payableMonth}::text AS m`)).rows[0].m;
  assert.equal((await call('principal', 'POST', 'platform/seller-charges/raise', { month: '2026-01-01' })).status, 403);
  assert.equal((await call('seller', 'POST', 'platform/seller-charges/raise', { month: '2026-01-01' })).status, 403);
  assert.equal((await call('seller', 'POST', 'platform/seller-charges/pricing', { reason: 'Mine', subscriptionPaise: 0 })).status, 403);
  assert.equal((await call('operator', 'POST', 'platform/seller-charges/raise', { month: 'soon' })).status, 400);
  assert.equal((await call('operator', 'POST', 'platform/seller-charges/raise', { month: thisMonth })).status, 409, 'not until it ends');
  const set = await call('operator', 'POST', 'platform/seller-charges/pricing', { subscriptionPaise: 59900, reason: 'A price rise', effectiveFrom: '2099-01-01T00:00:00Z' });
  assert.equal(set.status, 201, set.text);
  assert.equal((await call('operator', 'GET', 'platform/seller-charges/pricing')).body.subscriptionPaise, 49900, 'a later date changes nothing today');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'seller_pricing.set'"), 1);
  await owner.query("DELETE FROM seller_pricing WHERE effective_from > now() + interval '1 year'");
});

test('a closed month: subscription, commission over the line, a concession, the fee in cash, and nothing twice', async () => {
  const month = '2026-03-01';
  const at = '2026-03-15T06:00:00Z';
  const mk = async (name, n) => {
    const v = await vendor(name, n, 500);
    // Approved before the month, which the vendor's own guard rightly will not let anyone rewrite.
    await owner.query("SET session_replication_role = replica");
    await owner.query("UPDATE vendor SET approved_at = '2026-01-01' WHERE id = $1", [v]);
    await owner.query("SET session_replication_role = DEFAULT");
    await owner.query('INSERT INTO vendor_buyer_school (tenant_id, vendor_id, school_id) VALUES ($1, $2, $3)', [id.platform, v, id.one]);
    return v;
  };
  id.small = await mk('SmallShop', 11);
  id.big = await mk('BigShop', 12);
  id.free = await mk('FreeShop', 13);
  id.cashy = await mk('CashyShop', 14);
  const smallSku = await sku(id.small, 'S1', 'Small', 100000, 50);
  const bigSku = await sku(id.big, 'B1', 'Big', 2000000, 50);
  const backdate = (orderId, checkoutId) => Promise.all([
    owner.query('UPDATE store_order SET created_at = $2 WHERE id = $1', [orderId, at]),
    owner.query('UPDATE store_checkout SET created_at = $2 WHERE id = $1', [checkoutId, at]),
  ]);
  const paid = async (skuId) => {
    const o = await call('principal', 'POST', 'market/orders', order([line(skuId, 1)]));
    assert.equal(o.status, 201, o.text);
    const pay = await call('principal', 'POST', `market/orders/${o.body.id}/pay`, {});
    assert.equal(await signed(captured(pay.body.orderId, o.body.totalPaise)), 200);
    await backdate(o.body.parts[0].id, o.body.id);
    return o;
  };
  await paid(smallSku);
  const bigOrder = await paid(bigSku);
  await paid(bigSku);
  const legTaken = await owner.query('SELECT sum(commission_paise) AS s FROM store_order WHERE vendor_id = $1', [id.big]);
  const cancelled = await call('principal', 'POST', 'market/orders', order([line(smallSku, 40)]));
  await call('principal', 'POST', `market/orders/${cancelled.body.id}/cancel`, {});
  await backdate(cancelled.body.parts[0].id, cancelled.body.id);
  await owner.query("INSERT INTO vendor_payable (tenant_id, vendor_id, school_id, store_order_id, commission_paise, commission_gst_paise, fee_paise, fee_gst_paise, total_paise, created_at) VALUES ($1, $2, $3, $4, 0, 0, 500, 90, 590, $5)", [id.platform, id.cashy, id.one, randomUUID(), at]);
  assert.equal((await call('operator', 'POST', 'platform/seller-charges/concessions', { vendorId: id.free, fromMonth: '2026-04-01', toMonth: '2026-03-01', reason: 'Backwards' })).status, 422);
  assert.equal((await call('principal', 'POST', 'platform/seller-charges/concessions', { vendorId: id.free, fromMonth: '2026-03-01', toMonth: '2026-03-01', reason: 'Mine' })).status, 403);
  assert.equal((await call('operator', 'POST', 'platform/seller-charges/concessions', { vendorId: id.free, fromMonth: '2026-03-01', toMonth: '2026-04-01', reason: 'Launch offer' })).status, 201);

  const raised = await call('operator', 'POST', 'platform/seller-charges/raise', { month });
  assert.equal(raised.status, 200, raised.text);
  assert.ok(raised.body.raised >= 4);
  const of = async (v) => (await owner.query('SELECT * FROM seller_charge WHERE vendor_id = $1 AND month = $2', [v, month])).rows[0];
  const small = await of(id.small);
  assert.equal(small.kind, 'subscription');
  assert.equal(Number(small.sales_paise), 100000, 'a cancelled order is not a sale');
  assert.equal(Number(small.total_paise), 58882);
  const dates = (await owner.query("SELECT due_on::text AS d, hidden_after::text AS h FROM seller_charge WHERE vendor_id = $1 AND month = $2", [id.small, month])).rows[0];
  assert.deepEqual(dates, { d: '2026-04-08', h: '2026-04-15' }, 'due on the 8th, hidden after a week');
  const big = await of(id.big);
  assert.equal(big.kind, 'commission');
  assert.equal(Number(big.sales_paise), 4000000);
  assert.equal(Number(big.commission_due_paise), 200000, '5% of all of it');
  assert.equal(Number(big.commission_taken_paise), Number(legTaken.rows[0].s));
  assert.equal(Number(big.base_paise), 200000 - Number(legTaken.rows[0].s), 'less what legs took: the first ₹10,000’s worth');
  const free = await of(id.free);
  assert.equal(free.kind, 'waived');
  assert.equal(free.state, 'nil');
  const cashy = await of(id.cashy);
  assert.equal(Number(cashy.cash_fee_paise), 590);
  assert.equal(Number(cashy.total_paise), 58882 + 590);
  assert.equal(await count('SELECT count(*) FROM vendor_payable WHERE vendor_id = $1 AND charge_id IS NULL', [id.cashy]), 0, 'that fee cannot be billed again');
  const again = await call('operator', 'POST', 'platform/seller-charges/raise', { month });
  assert.equal(again.body.raised, 0, 'raised once');
  await assert.rejects(owner.query('UPDATE seller_charge SET total_paise = 1, base_paise = 0, base_gst_paise = 0, cash_fee_paise = 1 WHERE id = $1', [small.id]), /do not change once it is raised/);
  id.bigCharge = big.id;
  id.smallCharge = small.id;
  void bigOrder;
});

test('a seller reads only its own plan and charges, and pays through a signed capture of the right amount', async () => {
  const sellerId = id.threadline;
  await owner.query(
    `INSERT INTO seller_charge (tenant_id, vendor_id, month, kind, sales_paise, threshold_paise, base_paise, base_gst_paise, total_paise, due_on, hidden_after)
     VALUES ($1, $2, '2099-01-01', 'subscription', 0, 1000000, 49900, 8982, 58882, '2099-02-08', '2099-02-15')`,
    [id.platform, sellerId],
  );
  const plan = await call('seller', 'GET', 'vendor/plan');
  assert.equal(plan.status, 200, plan.text);
  assert.equal(plan.body.subscriptionPaise, 49900);
  assert.ok(plan.body.charges.every((c) => c.vendorId === sellerId));
  assert.equal((await call('principal', 'GET', 'vendor/plan')).status, 403);
  assert.equal((await call('seller', 'POST', `vendor/plan/charges/${id.smallCharge}/pay`, {})).status, 404, 'another seller’s charge is not found');
  const due = (await owner.query("SELECT id, total_paise FROM seller_charge WHERE vendor_id = $1 AND state = 'due' LIMIT 1", [sellerId])).rows[0];
  assert.ok(due, 'a charge to pay');
  const pay = await call('seller', 'POST', `vendor/plan/charges/${due.id}/pay`, {});
  assert.equal(pay.status, 200, pay.text);
  assert.equal(pay.body.amountPaise, Number(due.total_paise));
  const sent = gateway.orders.find((o) => o.id === pay.body.orderId);
  assert.equal(sent.transfers, undefined, 'the platform’s own money: no transfers');
  assert.equal(await signed(captured(pay.body.orderId, Number(due.total_paise) - 1)), 200);
  assert.equal((await owner.query('SELECT state FROM seller_charge WHERE id = $1', [due.id])).rows[0].state, 'due', 'the wrong amount pays nothing');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'seller_charge.amount_mismatch' AND entity_id = $1", [due.id]), 1);
  assert.equal(await signed(captured(pay.body.orderId, Number(due.total_paise))), 200);
  const done = await owner.query('SELECT state, paid_how FROM seller_charge WHERE id = $1', [due.id]);
  assert.deepEqual(done.rows[0], { state: 'paid', paid_how: 'online' });
  assert.equal((await call('seller', 'POST', `vendor/plan/charges/${due.id}/pay`, {})).status, 409, 'nothing left to pay');
  assert.equal((await call('operator', 'POST', `platform/seller-charges/${id.smallCharge}/paid`, { reference: 'x' })).status, 400);
  const byHand = await call('operator', 'POST', `platform/seller-charges/${id.smallCharge}/paid`, { reference: 'UTR-12345' });
  assert.equal(byHand.status, 200, byHand.text);
  assert.equal(byHand.body.paidHow, 'by_hand');
  assert.equal((await call('operator', 'POST', `platform/seller-charges/${id.smallCharge}/paid`, { reference: 'UTR-12345' })).status, 409);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'seller_charge.marked_paid' AND entity_id = $1", [id.smallCharge]), 1);
});

test('unpaid past its last day: out of search, no new orders; orders already placed carry on; paying brings it back', async () => {
  const before = (await openRead('market/products')).items.filter((p) => p.seller.slug.endsWith(id.threadline)).length;
  assert.ok(before > 0);
  const standing = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]));
  const pay = await call('principal', 'POST', `market/orders/${standing.body.id}/pay`, {});
  assert.equal(await signed(captured(pay.body.orderId, standing.body.totalPaise)), 200);
  const overdue = (await owner.query(
    `INSERT INTO seller_charge (tenant_id, vendor_id, month, kind, sales_paise, threshold_paise, base_paise, base_gst_paise, total_paise, due_on, hidden_after)
     VALUES ($1, $2, '2025-01-01', 'subscription', 0, 1000000, 49900, 8982, 58882, '2025-02-08', '2025-02-15') RETURNING id`,
    [id.platform, id.threadline],
  )).rows[0].id;
  assert.equal((await openRead('market/products')).items.filter((p) => p.seller.slug.endsWith(id.threadline)).length, 0, 'out of the products');
  assert.equal((await openRead('market/sellers')).items.filter((s) => s.slug.endsWith(id.threadline)).length, 0, 'out of the shops');
  const refused = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]));
  assert.equal(refused.status, 409, 'no new orders');
  assert.equal((await move(standing.body.parts[0].id, { to: 'accepted' })).status, 200, 'what was placed is still fulfilled');
  assert.equal((await call('principal', 'GET', `market/orders/${standing.body.id}`)).status, 200, 'and the buyer still sees it');
  const plan = await call('seller', 'GET', 'vendor/plan');
  assert.equal(plan.body.hidden, true, 'the seller is told');
  assert.ok(plan.body.owedPaise >= 58882);
  assert.equal(plan.body.charges.find((c) => c.id === overdue).hidden, true);
  assert.equal((await call('operator', 'POST', `platform/seller-charges/${overdue}/paid`, { reference: 'UTR-777' })).status, 200);
  assert.equal((await openRead('market/products')).items.filter((p) => p.seller.slug.endsWith(id.threadline)).length, before, 'paying brings it back');
  assert.equal((await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)]))).status, 201);
});

test('a seller an operator adds takes the panel’s rate for new sellers, unless given its own', async () => {
  const add = (name, over = {}) => call('operator', 'POST', 'platform/vendors', { displayName: name, categories: ['uniforms'], ...over });
  await sellerPricing({ threshold: 1000000 });
  await owner.query("UPDATE seller_pricing SET default_rate_bp = 650 WHERE id = (SELECT id FROM seller_pricing ORDER BY effective_from DESC LIMIT 1)");
  const plain = await add('Default Rate Shop');
  assert.equal(plain.status, 201, plain.text);
  assert.equal(plain.body.commissionRateBp, 650, 'the setting, not zero');
  assert.equal((await add('Own Rate Shop', { commissionRateBp: 300 })).body.commissionRateBp, 300);
  assert.equal((await add('Free Shop', { commissionRateBp: 0 })).body.commissionRateBp, 0, 'zero, when an operator says so');
  await owner.query('UPDATE seller_pricing SET default_rate_bp = 500 WHERE default_rate_bp = 650');
});

test('a new seller starts at 5%, and one already approved keeps its rate', async () => {
  const d = await owner.query("SELECT column_default FROM information_schema.columns WHERE table_name = 'vendor' AND column_name = 'commission_rate_bp'");
  assert.equal(d.rows[0].column_default, '500');
  assert.equal((await owner.query('SELECT commission_rate_bp FROM vendor WHERE id = $1', [id.threadline])).rows[0].commission_rate_bp, 700);
});

test('a size’s own price: the product page says it, and the order charges it', async () => {
  const skuId = await sku(id.sarvodaya, 'VAR', 'Sized item', 50000, 0);
  const large = (await owner.query("INSERT INTO vendor_sku_variant (tenant_id, branch_id, sku_id, vendor_id, size, stock, unit_price_paise) VALUES ($1, $2, $3, $4, 'L', 5, 60000) RETURNING id", [id.platform, id.platformBranch, skuId, id.sarvodaya])).rows[0].id;
  await owner.query("INSERT INTO vendor_sku_variant (tenant_id, branch_id, sku_id, vendor_id, size, stock) VALUES ($1, $2, $3, $4, 'S', 5)", [id.platform, id.platformBranch, skuId, id.sarvodaya]);
  const page = await openRead(`market/products/item-${skuId}`);
  assert.equal(page.variants.find((v) => v.id === large).unitPricePaise, 60000);
  assert.equal(page.variants.find((v) => v.id !== large).unitPricePaise, null);
  const placed = await call('principal', 'POST', 'market/orders', order([{ slug: `item-${skuId}`, variantId: large, qty: 1 }]));
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.parts[0].lines[0].unitPricePaise, 60000);
});

// ------------------------------------------- xerox jobs reach the shop (S4-MKT-08, ADR-0032)

const RATES = { bwPaise: 200, bwDoublePaise: 150, colourPaise: 1000, colourDoublePaise: 900, legalExtraPct: 25, a3ExtraPct: 100, staplePaise: 500, spiralPaise: 3000, softPaise: 6000, readyMinutes: 30, imagePaise: { passport: 1000, r4x6: 2000, r5x7: 3500, a5: 4000, a4: 6000, a3: 12000 }, imageBwPct: 50, glossyExtraPct: 50 };
function pdfOf(pages, extra = '') {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
  const objects = Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842]>> endobj`).join('\n');
  return Buffer.from(`%PDF-1.4\n1 0 obj <</Type /Catalog /Pages 2 0 R${extra}>> endobj\n2 0 obj <</Type /Pages /Kids [${kids}] /Count ${pages}>> endobj\n${objects}\ntrailer <</Root 1 0 R>>\n%%EOF\n`);
}
async function upload(who, bytes, name = 'notes.pdf') {
  const form = new FormData();
  form.append('file', new Blob([bytes]), name);
  const r = await fetch(`${base}/v1/market/print-files`, { method: 'POST', headers: { authorization: `Bearer ${token[who]}` }, body: form });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, text };
}
const docJob = (over = {}) => ({ kind: 'document', pages: 12, totalPages: 12, colour: 'bw', sides: 'single', paper: 'a4', binding: 'none', ...over });
const printLine = (fileId, job, qty = 1, seller = threadlineSlug()) => ({ slug: 'print', variantId: `job-${randomUUID()}`, qty, sellerSlug: seller, print: job, fileId, fileName: 'ignored<b>.pdf' });
const printOrder = (who, lines, over = {}) => call(who, 'POST', 'market/orders', asShopper({ lines, methods: { [threadlineSlug()]: 'pickup' }, payment: 'upi', ...over }));

test('the pricing rules are one text: the API’s are the storefront’s, word for word', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(join(REPO, p), 'utf8');
  assert.equal(read('services/api/src/marketplace/print-job.ts'), read('apps/market/src/print.ts'));
});

test('a price with GST in it becomes a line the database’s arithmetic accepts', async () => {
  const { inclusiveLine } = await import('../dist/marketplace/print-rates.js');
  for (const total of [100, 118, 2400, 6300, 999, 100000]) {
    const { taxable, gst } = inclusiveLine(total, 1800);
    assert.equal(gst, Math.floor((taxable * 1800 + 5000) / 10000));
    assert.ok(Math.abs(taxable + gst - total) <= 1, `${total} became ${taxable + gst}`);
  }
  assert.deepEqual(inclusiveLine(11800, 1800), { taxable: 10000, gst: 1800 });
});

test('a shop’s rate card: its own to set, checked, and what buyers see', async () => {
  assert.equal((await call('principal', 'PUT', 'vendor/shop/print-rates', { rates: RATES })).status, 403);
  const bad = await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: { ...RATES, bwPaise: 0 } });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.field, 'printRates');
  assert.equal((await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: { ...RATES, imagePaise: { passport: 1000 } } })).status, 422, 'every size or none');
  const set = await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: { ...RATES, smuggled: true } });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.printRates.bwPaise, 200);
  assert.equal(set.body.printRates.smuggled, undefined, 'only the card’s own keys');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'vendor.print_rates_changed'"), 1);
  const shop = (await openRead('market/sellers')).items.find((s) => s.slug.endsWith(id.threadline));
  assert.equal(shop.print.bwPaise, 200, 'the print page reads it');
  assert.equal((await openRead('market/sellers')).items.find((s) => s.slug.endsWith(id.sarvodaya)).print, null);
});

test('a file is read and scanned before it is kept, and anything else is refused in words', async () => {
  await shopperToken('shopA', 'a@shop.example');
  const good = await upload('shopA', pdfOf(12));
  assert.equal(good.status, 201, good.text);
  assert.equal(good.body.pages, 12, 'counted here');
  assert.equal(good.body.kind, 'document');
  const refused = async (bytes, name, words) => {
    const r = await upload('shopA', bytes, name);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.body.field, 'file');
    assert.match(r.body.message, words);
  };
  await refused(Buffer.from('MZ not a document'), 'virus.exe', /Send a PDF or a photo/);
  await refused(Buffer.from('PK\x03\x04 a word file'), 'report.docx', /Save a Word/);
  await refused(Buffer.from('%PDF-1.7\nthis was cut off in a download'), 'damaged.pdf', /could not be opened/);
  await refused(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'fake.jpg', /could not be opened as a picture/);
  await refused(pdfOf(1, ' /OpenAction <</S /JavaScript /JS (app.alert(1))>>'), 'script.pdf', /may be unsafe/);
  const blank = new FormData();
  const none = await fetch(`${base}/v1/market/print-files`, { method: 'POST', headers: { authorization: `Bearer ${token.shopA}` }, body: blank });
  assert.equal(none.status, 422);
  const form = new FormData();
  form.append('file', new Blob([pdfOf(1)]), 'a.pdf');
  assert.equal((await fetch(`${base}/v1/market/print-files`, { method: 'POST', body: form })).status, 401);
  assert.equal((await upload('teacher', pdfOf(1))).status, 403, 'a school’s cell still decides there');
});

test('a job is priced here from the shop’s card, true to its file, and paid online', async () => {
  const file = (await upload('shopA', pdfOf(12))).body.id;
  const lied = await printOrder('shopA', [printLine(file, docJob({ pages: 2, totalPages: 2 }))]);
  assert.equal(lied.status, 422, 'a 12 page file is not 2 pages');
  assert.match(lied.body.message, /has 12 pages/);
  const cash = await printOrder('shopA', [printLine(file, docJob())], { payment: 'cod' });
  assert.equal(cash.status, 422);
  assert.equal(cash.body.field, 'payment');
  assert.match(cash.body.message, /paid online/);
  await shopperToken('shopB', 'b@shop.example');
  const others = await printOrder('shopB', [printLine(file, docJob())]);
  assert.equal(others.status, 422, 'another shopper’s file is not found');
  assert.equal((await printOrder('shopA', [printLine(file, docJob(), 1, sarvodayaSlug())], { methods: {}, address: '4, Bazaar Street, Madurai', pincode: '625001', state: '33' })).status, 422, 'a shop with no rate card');
  assert.equal((await printOrder('shopA', [printLine(file, docJob({ colour: 'gold' }))])).status, 422);

  const placed = await printOrder('shopA', [printLine(file, docJob({ pages: 4, pageRange: '1-3, 8' }), 2)]);
  assert.equal(placed.status, 201, placed.text);
  const part = placed.body.parts[0];
  const line = part.lines[0];
  assert.equal(line.slug, 'print');
  assert.equal(line.totalPaise, 200 * 4 * 2, 'four pages, two copies, at ₹2: what the card says, GST inside');
  assert.equal(line.hsn, '998912');
  assert.match(line.variantLabel, /Pages 1-3, 8 · 4 pages .* 2 copies/);
  assert.equal(line.description, 'Print: notes.pdf', 'the file’s name, as it was cleaned, not what the page said');
  assert.equal(part.feePaise, 80, 'the buyer’s fee applies');
  assert.equal((await printOrder('shopA', [printLine(file, docJob())])).status, 422, 'one file, one order');
  id.printOrder = placed.body;
  id.printFile = file;
});

test('the shop opens the file only once it is paid, only its own, and every opening is on the record', async () => {
  const part = id.printOrder.parts[0];
  const path = `vendor/orders/${part.id}/print-files/${id.printFile}`;
  const get = (who) => fetch(`${base}/v1/${path}`, { headers: { authorization: `Bearer ${token[who]}` } });
  assert.equal((await get('seller')).status, 404, 'unpaid: not yet');
  const pay = await call('shopA', 'POST', `market/orders/${id.printOrder.id}/pay`, {});
  assert.equal(await signed(captured(pay.body.orderId, id.printOrder.totalPaise)), 200);

  const opened = await get('seller');
  assert.equal(opened.status, 200);
  assert.equal(Buffer.compare(Buffer.from(await opened.arrayBuffer()), pdfOf(12)), 0, 'the very bytes');
  assert.match(opened.headers.get('content-disposition'), /attachment; filename\*=UTF-8''notes\.pdf/);
  assert.match(opened.headers.get('cache-control'), /no-store/);
  assert.equal((await get('principal')).status, 403, 'a school is not a shop');
  assert.equal((await get('operator')).status, 403, 'nor is the platform’s operator: a buyer’s document is theirs');
  assert.equal((await fetch(`${base}/v1/${path}`)).status, 401);
  const seen = await call('seller', 'GET', `vendor/orders/${part.id}`);
  assert.equal(seen.body.lines[0].print.fileId, id.printFile);
  assert.equal(seen.body.lines[0].print.filePages, 12);
  assert.match(seen.body.lines[0].print.label, /Pages 1-3, 8/);
  assert.equal(seen.body.lines[0].print.job.copies, 2);
  const audit = await owner.query("SELECT to_jsonb(a) AS row FROM audit_event a WHERE action = 'print_file.opened' AND entity_id = $1", [id.printFile]);
  assert.equal(audit.rows.length, 1);
  const logged = JSON.stringify(audit.rows[0]);
  assert.match(logged, /notes\.pdf/);
  assert.doesNotMatch(logged, /Catalog/, 'its name and pages, never its contents');
});

test('handed over, the file goes within the week; the sale stays on the record; a staged or called-off file goes too', async () => {
  const { PrintFilesService } = await import('../dist/marketplace/print-files.service.js');
  const sweep = () => app.get(PrintFilesService).sweep();
  const part = id.printOrder.parts[0];
  const due = async () => (await owner.query('SELECT delete_after > now() + interval \'6 days\' AND delete_after < now() + interval \'8 days\' AS week, delete_after > now() + interval \'25 days\' AS month FROM print_file WHERE id = $1', [id.printFile])).rows[0];
  assert.equal((await due()).month, true, 'thirty days at the outside');
  assert.equal((await move(part.id, { to: 'accepted' })).status, 200);
  assert.equal((await move(part.id, { to: 'ready_for_pickup' })).status, 200);
  const handed = await move(part.id, { to: 'collected', code: part.pickup.code });
  assert.equal(handed.status, 200, handed.text);
  assert.equal((await due()).week, true);
  assert.equal((await sweep()).deleted >= 0, true);
  assert.equal(await count('SELECT count(*) FROM print_file WHERE id = $1', [id.printFile]), 1, 'not before its date');
  const path = `vendor/orders/${part.id}/print-files/${id.printFile}`;
  assert.equal((await call('seller', 'GET', path)).status, 200, 'the shop can still reprint within the week');
  await owner.query("UPDATE print_file SET delete_after = now() - interval '1 minute' WHERE id = $1", [id.printFile]);
  assert.equal((await call('seller', 'GET', path)).status, 404, 'past its date, whether or not the sweep has run');
  const swept = await sweep();
  assert.ok(swept.deleted >= 1, JSON.stringify(swept));
  assert.equal(await count('SELECT count(*) FROM print_file WHERE id = $1', [id.printFile]), 0);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'print_file.swept' AND entity_id = $1", [id.printFile]), 1);
  const seen = await call('seller', 'GET', `vendor/orders/${part.id}`);
  assert.equal(seen.body.lines[0].print.fileId, null, 'the line stays; the file is gone');
  assert.equal(seen.body.lines[0].totalPaise, 1600);

  const staged = (await upload('shopA', pdfOf(1))).body.id;
  assert.equal((await owner.query("SELECT delete_after < now() + interval '25 hours' AS soon FROM print_file WHERE id = $1", [staged])).rows[0].soon, true, 'a day, if no order uses it');
  const abandoned = (await upload('shopA', pdfOf(12))).body.id;
  const unpaid = await printOrder('shopA', [printLine(abandoned, docJob())]);
  assert.equal(unpaid.status, 201, unpaid.text);
  assert.equal((await call('shopA', 'POST', `market/orders/${unpaid.body.id}/cancel`, {})).status, 200);
  await sweep();
  assert.equal(await count('SELECT count(*) FROM print_file WHERE id = $1', [abandoned]), 0, 'called off: it goes at the next sweep');
});

test('a picture, at a size, from its bytes; and a shop that cannot do it is refused', async () => {
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#336699' } }).png().toBuffer();
  const up = await upload('shopA', png, 'photo.png');
  assert.equal(up.status, 201, up.text);
  assert.equal(up.body.kind, 'image');
  assert.equal(up.body.pages, null);
  const image = { kind: 'image', size: 'r4x6', widthMm: 152, heightMm: 102, colour: 'colour', finish: 'glossy', fit: 'fit' };
  assert.equal((await printOrder('shopA', [printLine(up.body.id, docJob())])).status, 422, 'a document job on a picture');
  assert.equal((await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: { ...RATES, glossyExtraPct: null } })).status, 200);
  const noGloss = await printOrder('shopA', [printLine(up.body.id, image)]);
  assert.equal(noGloss.status, 422);
  assert.match(noGloss.body.message, /cannot do this job/);
  assert.equal((await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: RATES })).status, 200);
  const placed = await printOrder('shopA', [printLine(up.body.id, image, 3)]);
  assert.equal(placed.status, 201, placed.text);
  assert.equal(placed.body.parts[0].lines[0].totalPaise, 3000 * 3, '₹20 at 4×6, glossy half as much again, three prints');
  assert.equal((await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: null })).body.printRates, null, 'it can stop');
  const stopped = (await upload('shopA', pdfOf(12))).body.id;
  assert.match((await printOrder('shopA', [printLine(stopped, docJob())])).body.message, /not taking print jobs/);
  assert.equal((await call('seller', 'PUT', 'vendor/shop/print-rates', { rates: RATES })).status, 200);
});

// ------------------------------------------- orders let go of stock (S4-MKT-17, ADR-0031)

test('an unpaid order lets go after its time, counted from when its payment last opened', async () => {
  const { OrderExpiryService } = await import('../dist/marketplace/order-expiry.service.js');
  const sweep = () => app.get(OrderExpiryService).sweep();
  const stock = await stockOf(id.book);
  const late = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const paying = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  const fresh = await call('principal', 'POST', 'market/orders', order([line(id.book, 1)]));
  for (const placed of [late, paying, fresh]) assert.equal(placed.status, 201, placed.text);
  assert.equal(await stockOf(id.book), stock - 3);
  await owner.query("UPDATE store_checkout SET created_at = now() - interval '31 minutes' WHERE id = ANY($1)", [[late.body.id, paying.body.id]]);
  await owner.query('UPDATE store_checkout SET payment_opened_at = now() WHERE id = $1', [paying.body.id]);

  const first = await sweep();
  assert.ok(first.unpaid >= 1);
  assert.equal(first.failedTenants, 0);
  const statusOf = async (o) => (await owner.query('SELECT status FROM store_checkout WHERE id = $1', [o.body.id])).rows[0].status;
  assert.equal(await statusOf(late), 'cancelled');
  assert.equal(await statusOf(paying), 'pending_payment', 'the payment page is in front of them');
  assert.equal(await statusOf(fresh), 'pending_payment');
  assert.equal(await stockOf(id.book), stock - 2, 'its stock is back, once');
  await sweep();
  assert.equal(await stockOf(id.book), stock - 2, 'a second sweep gives nothing back twice');
  const parts = await owner.query('SELECT status, status_reason FROM store_order WHERE checkout_id = $1', [late.body.id]);
  assert.equal(parts.rows[0].status, 'cancelled');
  assert.match(parts.rows[0].status_reason, /Not paid within 30 minutes/);
  const seen = await call('principal', 'GET', `market/orders/${late.body.id}`);
  assert.match(seen.body.parts[0].statusReason, /Not paid within 30 minutes/, 'the buyer is told why');
  const audit = await owner.query("SELECT actor_kind, actor_label FROM audit_event WHERE action = 'store_checkout.expired' AND entity_id = $1", [late.body.id]);
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0].actor_kind, 'system');
  assert.equal((await call('principal', 'POST', `market/orders/${late.body.id}/pay`, {})).status, 409, 'it cannot be paid now');

  process.env.MARKET_UNPAID_MINUTES = '1';
  await owner.query("UPDATE store_checkout SET created_at = now() - interval '2 minutes' WHERE id = $1", [fresh.body.id]);
  await sweep();
  assert.equal(await statusOf(fresh), 'cancelled', 'the time is a setting');
  delete process.env.MARKET_UNPAID_MINUTES;
  await call('principal', 'POST', `market/orders/${paying.body.id}/cancel`, {});
});

test('cash no shop took on lets go; what a shop took on and what was paid online stays', async () => {
  const { OrderExpiryService } = await import('../dist/marketplace/order-expiry.service.js');
  const sweep = () => app.get(OrderExpiryService).sweep();
  process.env.MARKET_CASH_ENABLED = '1';
  const stock = await stockOf(id.blazer);
  const placeCash = async () => {
    const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { payment: 'cod' }));
    assert.equal(placed.status, 201, placed.text);
    return placed.body;
  };
  const unaccepted = await placeCash();
  const fresh = await placeCash();
  const taken = await placeCash();
  await move(taken.parts[0].id, { to: 'accepted' });
  await owner.query("UPDATE store_order SET created_at = now() - interval '49 hours' WHERE id = ANY($1)", [[unaccepted.parts[0].id, taken.parts[0].id]]);
  assert.equal(await stockOf(id.blazer), stock - 3);

  const swept = await sweep();
  assert.equal(swept.failedTenants, 0);
  const partOf = async (o) => (await owner.query('SELECT status, status_reason FROM store_order WHERE id = $1', [o.parts[0].id])).rows[0];
  assert.match((await partOf(unaccepted)).status_reason, /No shop took this on within 48 hours/);
  assert.equal((await partOf(unaccepted)).status, 'cancelled');
  assert.equal((await partOf(fresh)).status, 'placed', 'still inside its hours');
  assert.equal((await partOf(taken)).status, 'accepted', 'a shop took it on');
  assert.equal(await stockOf(id.blazer), stock - 2, 'the one let go is back on sale');
  const checkout = await owner.query('SELECT status FROM store_checkout WHERE id = $1', [unaccepted.id]);
  assert.equal(checkout.rows[0].status, 'cancelled');
  assert.equal(await count('SELECT count(*) FROM vendor_payable WHERE store_order_id = $1', [unaccepted.parts[0].id]), 0, 'nothing is owed on it');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'store_order.expired_unaccepted' AND entity_id = $1", [unaccepted.parts[0].id]), 1);
  await move(fresh.parts[0].id, { to: 'cancelled', reason: 'Tidying up' });
  await move(taken.parts[0].id, { to: 'cancelled', reason: 'Tidying up' });
  delete process.env.MARKET_CASH_ENABLED;

  const calledOff = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal((await call('principal', 'POST', `market/orders/${calledOff.body.id}/cancel`, {})).status, 200);
  const buyerSees = await call('principal', 'GET', `market/orders/${calledOff.body.id}`);
  assert.equal(buyerSees.body.parts[0].pickup, null, 'no code to show for an order called off');

  const online = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(online.status, 201, online.text);
  await owner.query("UPDATE store_checkout SET status = 'paid', provider_order_id = 'order_expiry', provider_payment_id = 'pay_expiry' WHERE id = $1", [online.body.id]);
  await owner.query("UPDATE store_order SET status = 'paid', escrow_state = 'held' WHERE checkout_id = $1", [online.body.id]);
  const part = online.body.parts[0];
  await move(part.id, { to: 'accepted' });
  assert.equal((await move(part.id, { to: 'ready_for_pickup' })).status, 200);
  await owner.query("UPDATE store_order SET ready_at = now() - interval '30 days' WHERE id = $1", [part.id]);
  await sweep();
  assert.equal((await owner.query('SELECT status FROM store_order WHERE id = $1', [part.id])).rows[0].status, 'ready_for_pickup', 'money was taken: a refund is a person’s to make');
});

// ------------------------------------------- a paid pick-up nobody collects (S4-MKT-22, ADR-0031)

/** One payment across two sellers: the first to collect, and ready; the second being delivered. */
async function paidPickups() {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1), line(id.book, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  assert.equal(placed.status, 201, placed.text);
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(pay.status, 200, pay.text);
  const event = captured(pay.body.orderId, placed.body.totalPaise);
  assert.equal(await signed(event), 200);
  const part = placed.body.parts.find((p) => p.fulfilment === 'pickup');
  const other = placed.body.parts.find((p) => p.fulfilment === 'delivery');
  await move(part.id, { to: 'accepted' });
  assert.equal((await move(part.id, { to: 'ready_for_pickup' })).status, 200);
  return { placed: placed.body, part, other, paymentId: event.payload.payment.entity.id, orderId: pay.body.orderId };
}
const overdue = (partId) => owner.query("UPDATE store_order SET ready_at = now() - interval '8 days' WHERE id = $1", [partId]);
const refundPath = (partId, tenant = id.one) => `platform/market/uncollected-orders/${tenant}/${partId}/refund`;
const statusOfPart = async (partId) => (await owner.query('SELECT status, escrow_state, status_reason FROM store_order WHERE id = $1', [partId])).rows[0];

test('a paid pick-up waits its days, then a person sees it; nobody else can', async () => {
  useGateway(fake ? `http://127.0.0.1:${fake.address().port}` : await startFake());
  const { part, placed } = await paidPickups();
  const queue = async () => (await call('operator', 'GET', 'platform/market/uncollected-orders')).body;
  assert.equal((await queue()).some((o) => o.id === part.id), false, 'inside its days');
  const early = await call('operator', 'POST', refundPath(part.id), { note: 'Rang them' });
  assert.equal(early.status, 409, early.text);
  assert.match(early.body.message, /not due yet/);

  await overdue(part.id);
  const row = (await queue()).find((o) => o.id === part.id);
  assert.equal(row.refund, 'due');
  assert.equal(row.tenantId, id.one);
  assert.equal(row.sellerName, 'Threadline');
  assert.equal(row.number, placed.number, 'the same number the buyer has, to quote on the phone');
  assert.equal(row.buyerPhone, '+919845012345');
  assert.equal((await statusOfPart(part.id)).status, 'ready_for_pickup', 'the clock only puts it in the queue');

  for (const who of ['principal', 'seller', 'other']) {
    assert.equal((await call(who, 'GET', 'platform/market/uncollected-orders')).status, 403, who);
    assert.equal((await call(who, 'POST', refundPath(part.id), { note: 'Mine now' })).status, 403, who);
  }
  assert.equal((await call(null, 'GET', 'platform/market/uncollected-orders')).status, 401);
  assert.equal((await call('operator', 'POST', refundPath(part.id), { note: '   ' })).status, 422, 'a person writes down why');
  assert.equal((await call('operator', 'POST', refundPath(part.id, randomUUID()), { note: 'Rang them' })).status, 404);
  assert.equal((await call('operator', 'POST', refundPath(part.id, id.two), { note: 'Rang them' })).status, 404, 'asked against another school, there is no such order');
  assert.equal(gateway.reversals.length, 0);

  // A buyer who turns up late can still collect, until a person decides.
  const code = part.pickup.code;
  assert.equal((await move(part.id, { to: 'collected', code })).status, 200);
  assert.equal((await call('operator', 'POST', refundPath(part.id), { note: 'Rang them' })).status, 409);
  assert.equal((await queue()).some((o) => o.id === part.id), false);
});

test('a refund takes only this order’s money, stops safely, and finishes where it stopped', async () => {
  const { placed, part, other, paymentId, orderId } = await paidPickups();
  await overdue(part.id);
  const stock = await stockOf(id.blazer);
  const sales = async () => Number((await owner.query('SELECT taxable_paise FROM vendor_month_sales WHERE vendor_id = $1 ORDER BY month DESC LIMIT 1', [id.threadline])).rows[0].taxable_paise);
  const salesBefore = await sales();
  const sent = gateway.orders.find((o) => o.id === orderId);
  const transferOf = (account) => `trf_${sent.transfers.findIndex((t) => t.account === account)}_${orderId}`;
  const owed = part.totalPaise + part.feePaise + part.feeGstPaise;

  gateway.failRefund = true;
  const stopped = await call('operator', 'POST', refundPath(part.id), { note: 'Rang twice, no answer' });
  assert.equal(stopped.status, 503, stopped.text);
  assert.match(stopped.body.message, /carries on from where it stopped/);
  assert.equal((await statusOfPart(part.id)).status, 'ready_for_pickup', 'nothing claims what the aggregator refused');
  assert.equal(await stockOf(id.blazer), stock);
  const listed = (await call('operator', 'GET', 'platform/market/uncollected-orders')).body.find((o) => o.id === part.id);
  assert.equal(listed.refund, 'failed');
  assert.match(listed.lastError, /down/);
  const handOver = await move(part.id, { to: 'collected', code: part.pickup.code });
  assert.equal(handOver.status, 409, 'money may already have moved, so the shop cannot hand it over');
  assert.match(handOver.body.message, /being refunded/);
  const reversedOnce = gateway.reversals.length;
  assert.ok(reversedOnce >= 1);

  gateway.failRefund = false;
  const done = await call('operator', 'POST', refundPath(part.id), { note: 'Rang twice, no answer' });
  assert.equal(done.status, 204, done.text);
  assert.equal(gateway.reversals.length, reversedOnce, 'what was already reversed is not reversed again');
  assert.equal(gateway.refunds.length, 1);
  assert.equal(gateway.refunds[0].payment, paymentId);
  assert.equal(gateway.refunds[0].body.amount, owed);
  assert.equal(gateway.refunds[0].body.reverse_all, undefined, 'it would take money from the other seller');

  const vendorLeg = sent.transfers.find((t) => t.notes?.store_order_id === part.id);
  assert.equal(gateway.reversed[transferOf(vendorLeg.account)], vendorLeg.amount, 'this seller’s share, all of it');
  assert.equal(gateway.reversed[transferOf('acc_Vendor1002')], undefined, 'the other seller keeps theirs');
  assert.equal(gateway.reversed[transferOf(PLATFORM_ACCOUNT)], owed - vendorLeg.amount, 'the platform gives back only this part’s commission and fee');

  const after = await statusOfPart(part.id);
  assert.equal(after.status, 'refunded');
  assert.equal(after.escrow_state, 'reversed');
  assert.equal((await statusOfPart(other.id)).status, 'paid', 'the other seller’s part is untouched');
  assert.equal(await stockOf(id.blazer), stock + 1);
  assert.equal(await sales(), salesBefore - part.taxablePaise);

  const seen = await call('principal', 'GET', `market/orders/${placed.id}`);
  const mine = seen.body.parts.find((p) => p.id === part.id);
  assert.equal(mine.status, 'refunded');
  assert.equal(mine.escrowState, 'reversed');
  assert.match(mine.statusReason, /Not collected within 7 days/);
  assert.equal(mine.pickup, null, 'no code to show');
  assert.equal(seen.body.status, 'paid', 'the other part is still paid for');
  assert.equal((await call('operator', 'GET', 'platform/market/uncollected-orders')).body.some((o) => o.id === part.id), false);

  for (const action of ['store_order.refund_started', 'store_order.refund_stopped', 'store_order.refunded']) {
    assert.ok((await count('SELECT count(*) FROM audit_event WHERE action = $1 AND entity_id = $2', [action, part.id])) >= 1, action);
  }
  const again = await call('operator', 'POST', refundPath(part.id), { note: 'Once more' });
  assert.equal(again.status, 409);
  assert.equal(gateway.refunds.length, 1, 'never twice');
  assert.equal((await call('other', 'GET', `market/orders/${placed.id}`)).status, 404);
  assert.equal((await owner.query('SELECT note, state, provider_refund_ref FROM store_order_refund WHERE order_id = $1', [part.id])).rows[0].state, 'done');
});

test('a refund that went through but lost its answer is not paid twice', async () => {
  const { part, paymentId } = await paidPickups();
  await overdue(part.id);
  gateway.refunds.length = 0;
  gateway.loseRefundAnswer = true;
  assert.equal((await call('operator', 'POST', refundPath(part.id), { note: 'Rang them' })).status, 503);
  gateway.loseRefundAnswer = false;
  assert.equal((await statusOfPart(part.id)).status, 'ready_for_pickup');
  const reversals = gateway.reversals.length;
  assert.equal((await call('operator', 'POST', refundPath(part.id), { note: 'Rang them' })).status, 204);
  assert.equal(gateway.refunds.length, 1, 'the aggregator’s own total shows it was done');
  assert.equal(gateway.refunded[paymentId], part.totalPaise + part.feePaise + part.feeGstPaise);
  assert.equal(gateway.reversals.length, reversals);
  assert.equal((await statusOfPart(part.id)).status, 'refunded');
});

test('an order refunded whole reads as refunded in the buyer’s list', async () => {
  const placed = await call('principal', 'POST', 'market/orders', order([line(id.blazer, 1)], { methods: { [threadlineSlug()]: 'pickup' } }));
  const part = placed.body.parts[0];
  const pay = await call('principal', 'POST', `market/orders/${placed.body.id}/pay`, {});
  assert.equal(await signed(captured(pay.body.orderId, placed.body.totalPaise)), 200);
  await move(part.id, { to: 'accepted' });
  await move(part.id, { to: 'ready_for_pickup' });
  await overdue(part.id);
  assert.equal((await call('operator', 'POST', refundPath(part.id), { note: 'Rang them' })).status, 204);
  assert.equal((await call('principal', 'GET', `market/orders/${placed.body.id}`)).body.status, 'refunded');
  const row = await owner.query('SELECT status FROM store_checkout WHERE id = $1', [placed.body.id]);
  assert.equal(row.rows[0].status, 'paid', 'the payment itself happened');
});
