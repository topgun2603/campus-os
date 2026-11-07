import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The vendor portal over HTTP (S4-MKT-02), with the presets the product
 * ships: the platform preset for operators and vendors (vendor_portal W since
 * 0185), the school matrix for the school.
 *
 * The failure paths the item names, each asked the way a caller would:
 *   - a vendor reading, or moving, another vendor's orders
 *   - self-approval of KYC refused
 *   - an illegal order status transition
 *   - a bank change applied without a second approver
 *   - a suspended vendor accepting an order
 *   - no permission
 * and the success path beside each, so a refusal cannot pass by refusing everybody.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_vportalapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');

  await seed();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['ops1', 'platform', 'ops1@campusos.example'],
    ['ops2', 'platform', 'ops2@campusos.example'],
    ['ops3', 'platform', 'ops3@campusos.example'],
    ['vendorA', 'platform', 'sales@threadline.example'],
    ['vendorB', 'platform', 'sales@sarvodaya.example'],
    ['viewerA', 'platform', 'viewer@threadline.example'],
    ['unlinked', 'platform', 'nobody@vendor.example'],
    ['principal', 'vp-one', 'principal@one.example'],
    ['parent', 'vp-one', 'parent@one.example'],
  ]) {
    token[who] = await signIn(slug, email);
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

async function call(who, method, path, body) {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, text };
}

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { applyPlatformPreset, readPlatformPreset } = await import('../dist/authz/platform-preset.js');
  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const person = async (tenantId, name, email) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const grant = (tenantId, userId, roleId, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branchId, scope],
    );
  const roleId = async (tenantId, key) =>
    (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;

  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  id.platformBranch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id", [id.platform])
  ).rows[0].id;
  await owner.query('BEGIN');
  await applyPlatformPreset(owner, id.platform, readPlatformPreset());
  await owner.query('COMMIT');
  const operator = await roleId(id.platform, 'platform_operator');
  const vendorRole = await roleId(id.platform, 'vendor');
  for (const [key, name] of [['ops1', 'Gowtham'], ['ops2', 'Lakshmi'], ['ops3', 'Arjun']]) {
    id[key] = await person(id.platform, name, `${key}@campusos.example`);
    await grant(id.platform, id[key], operator);
  }
  id.vendorAUser = await person(id.platform, 'Threadline sales', 'sales@threadline.example');
  id.vendorBUser = await person(id.platform, 'Sarvodaya sales', 'sales@sarvodaya.example');
  id.unlinked = await person(id.platform, 'Nobody', 'nobody@vendor.example');
  for (const u of [id.vendorAUser, id.vendorBUser, id.unlinked]) await grant(id.platform, u, vendorRole);
  // A role the platform authored for a vendor's bookkeeper: the portal at R, nothing more.
  const viewerRole = (
    await owner.query(
      "INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, 'vendor_viewer', 'Vendor viewer', false) RETURNING id",
      [id.platform],
    )
  ).rows[0].id;
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'vendor_portal', 'R')",
    [id.platform, viewerRole],
  );
  id.viewerA = await person(id.platform, 'Threadline books', 'viewer@threadline.example');
  await grant(id.platform, id.viewerA, viewerRole);

  const matrix = readMatrix();
  id.one = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('vp-one', 'Greenfield Public') RETURNING id")).rows[0].id;
  id.oneBranch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.one])
  ).rows[0].id;
  for (const key of matrix.roleKeys) {
    await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [id.one, key]);
  }
  await applyMatrix(owner, id.one, matrix);
  id.principal = await person(id.one, 'R. Menon', 'principal@one.example');
  await grant(id.one, id.principal, await roleId(id.one, 'principal'));
  id.parent = await person(id.one, 'Latha Menon', 'parent@one.example');
  await grant(id.one, id.parent, await roleId(id.one, 'parent'), id.oneBranch, { own_children: true });
}

// ------------------------------------------------------------ helpers

/** A vendor made by ops1 in draft, its KYC entered by its own user, linked to `user`. */
async function draftVendor(name, user, commissionRateBp = 700) {
  const made = await call('ops1', 'POST', 'platform/vendors', { displayName: name, commissionRateBp });
  assert.equal(made.status, 201, made.text);
  await owner.query(
    "INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, 'Ops')",
    [id.platform, id.platformBranch, made.body.id, user],
  );
  return made.body.id;
}

let n = 0;
function kycFor() {
  n += 1;
  const pan = `ABCDE${String(1000 + n).slice(-4)}F`;
  return {
    legalName: `Vendor ${n} Private Limited`,
    categories: ['uniforms'],
    gstin: `29${pan}1Z5`,
    pan,
    bankAccountHolder: `Vendor ${n} Private Limited`,
    bankIfsc: 'HDFC0001234',
    bankAccountNumber: '50100123454321',
  };
}

/** The vendor enters and submits; ops1 reviews and records the linked account; ops2 approves. */
async function onboard(who, vendorId, account) {
  const kyc = kycFor();
  assert.equal((await call(who, 'PUT', 'vendor/kyc', kyc)).status, 200);
  assert.equal((await call(who, 'POST', 'vendor/kyc/status', { to: 'submitted' })).status, 200);
  assert.equal((await call('ops1', 'POST', `platform/vendors/${vendorId}/kyc/decision`, { to: 'under_review' })).status, 200);
  const recorded = await call('ops1', 'PATCH', `platform/vendors/${vendorId}`, { routeAccountId: account });
  assert.equal(recorded.status, 200, recorded.text);
  const approved = await call('ops2', 'POST', `platform/vendors/${vendorId}/kyc/decision`, { to: 'approved' });
  assert.equal(approved.status, 200, approved.text);
  const forSchool = await call('ops2', 'POST', `platform/vendors/${vendorId}/schools`, { schoolId: id.one, reason: 'Contract' });
  assert.equal(forSchool.status, 200, forSchool.text);
  return kyc;
}

/** A paid order at school one, as checkout will write it. */
async function paidOrder(vendorId, skuId, account, shipTo = 'Latha Menon') {
  const price = 90000;
  const rate = 500;
  const taxable = price;
  const tax = Math.floor((taxable * rate + 5000) / 10000);
  const total = taxable + tax;
  const commission = Math.floor((taxable * 700) / 10000);
  const commissionGst = Math.floor((commission * 1800 + 5000) / 10000);
  await owner.query('BEGIN');
  const { rows } = await owner.query(
    `INSERT INTO store_order
       (tenant_id, branch_id, buyer_user_id, vendor_id, supplier_legal_name, supplier_gstin,
        supplier_state_code, place_of_supply_state_code, ship_to_name, ship_to_phone, ship_to_address, ship_to_pincode,
        taxable_paise, gst_paise, total_paise, commission_rate_bp, commission_gst_rate_bp, commission_paise,
        commission_gst_paise, vendor_account_ref, platform_account_ref, vendor_leg_paise, idempotency_key)
     VALUES ($1, $2, $3, $4, 'Vendor Private Limited', '29ABCDE1234F1Z5', '29', '29', $5, '+919800000001',
             '12 MG Road', '560001', $6, $7, $8, 700, 1800, $9, $10, $11, 'acc_PlatformLeg1', $12, $13)
     RETURNING id`,
    [id.one, id.oneBranch, id.parent, vendorId, shipTo, taxable, tax, total, commission, commissionGst, account,
      total - commission - commissionGst, randomUUID()],
  );
  await owner.query(
    `INSERT INTO store_order_line (tenant_id, order_id, vendor_id, sku_id, sku_code, description, hsn, quantity,
                                   unit_price_paise, taxable_paise, gst_rate_bp, gst_paise, total_paise)
     VALUES ($1, $2, $3, $4, 'SKU', 'Winter uniform set', '6203', 1, $5, $6, $7, $8, $9)`,
    [id.one, rows[0].id, vendorId, skuId, price, taxable, rate, tax, total],
  );
  await owner.query('COMMIT');
  await owner.query("UPDATE store_order SET status = 'paid', escrow_state = 'held' WHERE id = $1", [rows[0].id]);
  return rows[0].id;
}

const actions = async (tenantId, entityId) =>
  (
    await owner.query(
      'SELECT action, actor_label FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 ORDER BY occurred_at, action',
      [tenantId, entityId],
    )
  ).rows;

// ---------------------------------------------------------------- KYC

test('KYC: the vendor enters its own, the PAN is masked to everybody else, and nobody approves what they entered', async () => {
  id.vendorA = await draftVendor('Threadline Apparel', id.vendorAUser);
  const kyc = kycFor();

  const entered = await call('vendorA', 'PUT', 'vendor/kyc', kyc);
  assert.equal(entered.status, 200, entered.text);
  // The vendor's own entry form: the PAN whole, the account as its last four digits.
  assert.equal(entered.body.pan, kyc.pan);
  assert.equal(entered.body.bankAccountLast4, '4321');
  assert.equal(entered.body.editable, true);
  assert.ok(!entered.text.includes(kyc.bankAccountNumber), 'the full account number is never returned');
  const { rows: stored } = await owner.query('SELECT * FROM vendor WHERE id = $1', [id.vendorA]);
  assert.ok(!JSON.stringify(stored).includes(kyc.bankAccountNumber), 'nor stored');
  assert.equal(stored[0].kyc_entered_by, id.vendorAUser);

  // Everybody else is shown the last four characters of the PAN.
  const platformView = await call('ops2', 'GET', `platform/vendors/${id.vendorA}`);
  // (The GSTIN, which is public and printed on every invoice, carries the PAN
  // in characters 3-12; it stays whole. README row 31 says so.)
  assert.equal(platformView.body.pan, `XXXXXX${kyc.pan.slice(-4)}`);
  assert.equal(platformView.body.gstin, kyc.gstin);
  const listed = await call('ops2', 'GET', 'platform/vendors');
  assert.equal(listed.body.find((v) => v.id === id.vendorA).pan, `XXXXXX${kyc.pan.slice(-4)}`);
  // The trail says the PAN was set, never what it is.
  const { rows: trail } = await owner.query(
    "SELECT after FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 AND action = 'vendor.kyc_entered'",
    [id.platform, id.vendorA],
  );
  assert.equal(trail[0].after.pan, '(set)');
  assert.equal(trail[0].after.bank_account_last4, '(set)');
  assert.ok(!JSON.stringify(trail).includes(kyc.bankAccountNumber));

  assert.equal((await call('vendorA', 'POST', 'vendor/kyc/status', { to: 'submitted' })).status, 200);
  // Submitted: the details are frozen until withdrawn.
  assert.equal((await call('vendorA', 'PUT', 'vendor/kyc', { legalName: 'Changed' })).status, 409);
  // A vendor cannot approve itself: it holds no marketplace_vendors cell at all.
  assert.equal(
    (await call('vendorA', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, { to: 'under_review' })).status,
    403,
  );

  assert.equal((await call('ops1', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, { to: 'under_review' })).status, 200);
  // Under review, only the linked account may be recorded.
  assert.equal((await call('ops1', 'PATCH', `platform/vendors/${id.vendorA}`, { bankIfsc: 'ICIC0004321' })).status, 409);
  const recorded = await call('ops1', 'PATCH', `platform/vendors/${id.vendorA}`, { routeAccountId: 'acc_Threadline01' });
  assert.equal(recorded.status, 200, recorded.text);
  assert.equal(recorded.body.kycEnteredByLabel, 'Gowtham (platform)');

  // ops1 recorded the account, so ops1 cannot approve: refused plainly, and nothing moves.
  const self = await call('ops1', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, { to: 'approved' });
  assert.equal(self.status, 403, self.text);
  assert.match(self.body.message, /You entered these KYC details/);
  assert.equal((await call('ops1', 'GET', `platform/vendors/${id.vendorA}`)).body.kycState, 'under_review');

  const approved = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, { to: 'approved' });
  assert.equal(approved.status, 200, approved.text);
  const mine = await call('vendorA', 'GET', 'vendor/kyc');
  assert.equal(mine.body.kycState, 'approved');
  assert.equal(mine.body.editable, false);
  assert.equal(mine.body.linkedAccountRecorded, true);
  assert.ok(!mine.text.includes('acc_Threadline01'), 'the vendor is told the account exists, not its id');
  assert.deepEqual(
    (await actions(id.platform, id.vendorA)).map((a) => a.action),
    ['vendor.created', 'vendor.kyc_entered', 'vendor.kyc_submitted', 'vendor.kyc_under_review', 'vendor.updated', 'vendor.kyc_approved'],
  );
  assert.equal((await call('ops2', 'POST', `platform/vendors/${id.vendorA}/schools`, { schoolId: id.one, reason: 'Contract' })).status, 200);
});

test('a vendor withdraws its own submission, and cannot make any move but submit and withdraw', async () => {
  const vid = await draftVendor('Withdrawn Books', id.unlinked);
  try {
    assert.equal((await call('unlinked', 'POST', 'vendor/kyc/status', { to: 'submitted' })).status, 200);
    assert.equal((await call('unlinked', 'POST', 'vendor/kyc/status', { to: 'submitted' })).status, 409);
    const back = await call('unlinked', 'POST', 'vendor/kyc/status', { to: 'draft' });
    assert.equal(back.status, 200, back.text);
    assert.equal(back.body.kycState, 'draft');
    assert.equal((await call('unlinked', 'POST', 'vendor/kyc/status', { to: 'approved' })).status, 400);
  } finally {
    await owner.query('UPDATE vendor_user SET revoked_at = now() WHERE vendor_id = $1', [vid]);
  }
});

// ---------------------------------------------------------------- SKUs

test('SKUs: a vendor keeps its own catalogue, and never touches another’s', async () => {
  id.vendorB = await draftVendor('Sarvodaya Books', id.vendorBUser);
  await onboard('vendorB', id.vendorB, 'acc_Sarvodaya01');

  const sku = {
    skuCode: 'TA-UNI-0612', name: 'Winter uniform set', category: 'uniforms', variant: 'Size 32', hsn: '6203',
    gstRateBp: 500, unitPricePaise: 90000,
  };
  const made = await call('vendorA', 'POST', 'vendor/skus', sku);
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.unitTotalPaise, 94500);
  id.skuA = made.body.id;
  assert.equal((await call('vendorA', 'POST', 'vendor/skus', sku)).status, 409, 'the same code twice');
  const wrongCategory = await call('vendorA', 'POST', 'vendor/skus', { ...sku, skuCode: 'TA-BK-1', category: 'books' });
  assert.equal(wrongCategory.status, 422, wrongCategory.text);
  assert.equal((await call('vendorA', 'POST', 'vendor/skus', { ...sku, skuCode: 'TA-2', gstRateBp: 700 })).status, 400);

  const repriced = await call('vendorA', 'PATCH', `vendor/skus/${id.skuA}`, { unitPricePaise: 95000 });
  assert.equal(repriced.status, 200, repriced.text);
  assert.equal(repriced.body.unitPricePaise, 95000);

  // Vendor B neither sees nor edits A's SKU: not found, and nothing changed.
  const bSkus = await call('vendorB', 'GET', 'vendor/skus');
  assert.deepEqual(bSkus.body, []);
  assert.equal((await call('vendorB', 'PATCH', `vendor/skus/${id.skuA}`, { unitPricePaise: 1 })).status, 404);
  const { rows } = await owner.query('SELECT unit_price_paise FROM vendor_sku WHERE id = $1', [id.skuA]);
  assert.equal(Number(rows[0].unit_price_paise), 95000);

  const retired = await call('vendorA', 'PATCH', `vendor/skus/${id.skuA}`, { state: 'retired' });
  assert.equal(retired.body.state, 'retired');
  assert.equal((await call('vendorA', 'PATCH', `vendor/skus/${id.skuA}`, { state: 'active' })).status, 200);
  assert.deepEqual(
    (await actions(id.platform, id.skuA)).map((a) => a.action),
    ['vendor_sku.created', 'vendor_sku.updated', 'vendor_sku.retired', 'vendor_sku.updated'],
  );

  const bSku = await call('vendorB', 'POST', 'vendor/skus', { ...sku, skuCode: 'SB-1' });
  assert.equal(bSku.status, 201, bSku.text);
  id.skuB = bSku.body.id;
});

// -------------------------------------------------------------- orders

test('orders: accept, dispatch, deliver - in that order only, audited in the school’s own trail', async () => {
  id.orderA = await paidOrder(id.vendorA, id.skuA, 'acc_Threadline01');

  // Delivering or dispatching an order nobody accepted is refused, and nothing moves.
  for (const to of ['delivered', 'shipped']) {
    const r = await call('vendorA', 'POST', `vendor/orders/${id.orderA}/status`, { to });
    assert.equal(r.status, 409, r.text);
  }
  assert.equal((await call('vendorA', 'POST', `vendor/orders/${id.orderA}/status`, { to: 'refunded' })).status, 400);

  for (const to of ['accepted', 'shipped', 'delivered']) {
    const r = await call('vendorA', 'POST', `vendor/orders/${id.orderA}/status`, { to });
    assert.equal(r.status, 200, `${to}: ${r.text}`);
    assert.equal(r.body.status, to);
  }
  const done = await call('vendorA', 'GET', `vendor/orders/${id.orderA}`);
  assert.ok(done.body.acceptedAt && done.body.shippedAt && done.body.deliveredAt);
  // And back again is refused.
  assert.equal((await call('vendorA', 'POST', `vendor/orders/${id.orderA}/status`, { to: 'accepted' })).status, 409);

  const trail = await actions(id.one, id.orderA);
  assert.deepEqual(trail.map((a) => a.action), ['store_order.accepted', 'store_order.shipped', 'store_order.delivered']);
  assert.ok(trail.every((a) => a.actor_label === 'Threadline sales (Threadline Apparel)'), JSON.stringify(trail));
  // Nothing about the order was written into the platform's trail.
  assert.deepEqual(await actions(id.platform, id.orderA), []);
});

test('a vendor neither reads nor moves another vendor’s order', async () => {
  id.orderB = await paidOrder(id.vendorB, id.skuB, 'acc_Sarvodaya01', 'Kiran Kumar');
  const read = await call('vendorA', 'GET', `vendor/orders/${id.orderB}`);
  assert.equal(read.status, 404, read.text);
  assert.ok(!read.text.includes('Kiran'));
  const moved = await call('vendorA', 'POST', `vendor/orders/${id.orderB}/status`, { to: 'accepted' });
  assert.equal(moved.status, 404, moved.text);
  const { rows } = await owner.query('SELECT status FROM store_order WHERE id = $1', [id.orderB]);
  assert.equal(rows[0].status, 'paid');
  const list = await call('vendorA', 'GET', 'vendor/orders');
  assert.ok(!list.body.some((o) => o.id === id.orderB));
  assert.equal((await call('vendorB', 'POST', `vendor/orders/${id.orderB}/status`, { to: 'accepted' })).status, 200);
});

test('a suspended vendor cannot accept an order, but may still send one it accepted', async () => {
  const fresh = await paidOrder(id.vendorB, id.skuB, 'acc_Sarvodaya01');
  const accepted = id.orderB; // accepted in the test before
  const suspend = await call('ops2', 'POST', `platform/vendors/${id.vendorB}/kyc/decision`, {
    to: 'suspended',
    reason: 'Late deliveries',
  });
  assert.equal(suspend.status, 200, suspend.text);
  try {
    const r = await call('vendorB', 'POST', `vendor/orders/${fresh}/status`, { to: 'accepted' });
    assert.equal(r.status, 409, r.text);
    assert.match(r.body.message, /suspended, so it cannot accept orders/);
    assert.equal((await owner.query('SELECT status FROM store_order WHERE id = $1', [fresh])).rows[0].status, 'paid');
    // The family paid for what was accepted; it still goes out.
    assert.equal((await call('vendorB', 'POST', `vendor/orders/${accepted}/status`, { to: 'shipped' })).status, 200);
  } finally {
    const back = await call('ops2', 'POST', `platform/vendors/${id.vendorB}/kyc/decision`, {
      to: 'approved',
      reason: 'Cleared',
    });
    assert.equal(back.status, 200, back.text);
  }
  assert.equal((await call('vendorB', 'POST', `vendor/orders/${fresh}/status`, { to: 'accepted' })).status, 200);
});

// -------------------------------------------------------------- payouts

test('payouts: read-only legs by escrow state, the account as its last four digits', async () => {
  // The delivered order of A's settles, as the aggregator's report will leave it.
  await owner.query("UPDATE store_order SET escrow_state = 'released' WHERE id = $1", [id.orderA]);
  await owner.query("UPDATE store_order SET escrow_state = 'settled' WHERE id = $1", [id.orderA]);
  const held = await paidOrder(id.vendorA, id.skuA, 'acc_Threadline01');

  const r = await call('vendorA', 'GET', 'vendor/payouts');
  assert.equal(r.status, 200, r.text);
  const total = (state) => r.body.totals.find((b) => b.escrowState === state);
  assert.equal(total('settled').orders, 1);
  assert.equal(total('held').orders, 1);
  const { rows } = await owner.query('SELECT vendor_leg_paise FROM store_order WHERE id = $1', [held]);
  assert.equal(total('held').vendorLegPaise, Number(rows[0].vendor_leg_paise));
  assert.equal(r.body.schools.length, 1);
  assert.equal(r.body.schools[0].schoolName, 'Greenfield Public');
  assert.deepEqual(r.body.account, {
    bankAccountHolder: r.body.account.bankAccountHolder,
    bankIfsc: 'HDFC0001234',
    bankAccountLast4: '4321',
    linkedAccountRecorded: true,
  });
  assert.ok(!r.text.includes('acc_Threadline01'));
  // Nothing of B's in A's payouts.
  assert.ok(!r.text.includes(id.orderB));
});

// ---------------------------------------------------------- bank change

test('a bank change needs a second approver; until then the vendor is paid into the old account', async () => {
  const proposed = await call('vendorA', 'POST', 'vendor/bank-change', {
    bankAccountHolder: 'Threadline Apparel Pvt Ltd',
    bankIfsc: 'ICIC0004321',
    bankAccountNumber: '000401239876',
  });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(proposed.body.bankAccountLast4, '9876');
  assert.ok(!proposed.text.includes('000401239876'));
  const change = proposed.body.id;

  // Pending: still the old account, and the next order still names it.
  const before = await call('ops1', 'GET', `platform/vendors/${id.vendorA}`);
  assert.equal(before.body.routeAccountId, 'acc_Threadline01');
  assert.equal(before.body.pendingBankChange.id, change);
  assert.deepEqual((await call('ops1', 'GET', 'platform/vendor-bank-changes')).body.map((c) => c.id), [change]);

  // Approving with no linked account recorded is refused.
  const early = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/approve`);
  assert.equal(early.status, 422, early.text);
  assert.equal(early.body.code, 'linked_account_missing');

  const recorded = await call('ops1', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/linked-account`, {
    routeAccountId: 'acc_Threadline02',
  });
  assert.equal(recorded.status, 200, recorded.text);

  // Without a second approver: the recorder cannot approve, nor the vendor, nor an operator holding only W.
  const byRecorder = await call('ops1', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/approve`);
  assert.equal(byRecorder.status, 403, byRecorder.text);
  assert.match(byRecorder.body.message, /recorded the linked account/);
  assert.equal((await call('vendorA', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/approve`)).status, 403);
  const still = await owner.query('SELECT route_account_id, bank_account_last4 FROM vendor WHERE id = $1', [id.vendorA]);
  assert.deepEqual(still.rows[0], { route_account_id: 'acc_Threadline01', bank_account_last4: '4321' });

  // A different operator approves, and from now on the vendor is paid into the new account.
  const approved = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/approve`);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.state, 'approved');
  const after = await call('ops1', 'GET', `platform/vendors/${id.vendorA}`);
  assert.equal(after.body.routeAccountId, 'acc_Threadline02');
  assert.equal(after.body.bankAccountLast4, '9876');
  assert.equal(after.body.kycState, 'approved', 'the vendor never left the catalogue');
  assert.equal(after.body.pendingBankChange, null);
  // Orders already placed keep the account they named.
  const { rows } = await owner.query('SELECT vendor_account_ref FROM store_order WHERE id = $1', [id.orderA]);
  assert.equal(rows[0].vendor_account_ref, 'acc_Threadline01');
  // Decided once.
  assert.equal((await call('ops3', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${change}/approve`)).status, 409);
  assert.deepEqual(
    (await actions(id.platform, change)).map((a) => a.action),
    ['vendor.bank_change_proposed', 'vendor.bank_change_account_recorded', 'vendor.bank_change_approved'],
  );
});

test('a bank change can be withdrawn, replaced, or rejected with a reason - and none of them moves the money', async () => {
  const body = { bankAccountHolder: 'Sarvodaya', bankIfsc: 'SBIN0001234', bankAccountNumber: '123456789012' };
  const first = await call('vendorB', 'POST', 'vendor/bank-change', body);
  const second = await call('vendorB', 'POST', 'vendor/bank-change', { ...body, bankAccountNumber: '123456785555' });
  assert.equal(second.status, 201, second.text);
  assert.equal((await call('ops1', 'GET', `platform/vendor-bank-changes?state=replaced`)).body[0].id, first.body.id);
  const withdrawn = await call('vendorB', 'POST', 'vendor/bank-change/withdraw');
  assert.equal(withdrawn.body.state, 'withdrawn');
  assert.equal((await call('vendorB', 'POST', 'vendor/bank-change/withdraw')).status, 404);

  const third = await call('vendorB', 'POST', 'vendor/bank-change', body);
  const noReason = await call('ops2', 'POST', `platform/vendors/${id.vendorB}/bank-changes/${third.body.id}/reject`, {});
  assert.equal(noReason.status, 400);
  const rejected = await call('ops2', 'POST', `platform/vendors/${id.vendorB}/bank-changes/${third.body.id}/reject`, {
    reason: 'The holder’s name does not match the GST registration',
  });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal(rejected.body.state, 'rejected');
  // Another vendor's id in the path does not reach this change.
  assert.equal(
    (await call('ops2', 'POST', `platform/vendors/${id.vendorA}/bank-changes/${third.body.id}/reject`, { reason: 'x' })).status,
    404,
  );
  const { rows } = await owner.query('SELECT route_account_id FROM vendor WHERE id = $1', [id.vendorB]);
  assert.equal(rows[0].route_account_id, 'acc_Sarvodaya01');
});

// ---------------------------------------------------------- no permission

test('no permission: R reads but does not write; no vendor link, an operator or a school reaches nothing', async () => {
  await owner.query(
    "INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, 'Ops')",
    [id.platform, id.platformBranch, id.vendorA, id.viewerA],
  );
  assert.equal((await call('viewerA', 'GET', 'vendor/skus')).status, 200);
  assert.equal((await call('viewerA', 'GET', 'vendor/payouts')).status, 200);
  for (const [method, path, body] of [
    ['POST', 'vendor/skus', { skuCode: 'X1', name: 'X', category: 'uniforms', hsn: '6203', gstRateBp: 500, unitPricePaise: 100 }],
    ['PATCH', `vendor/skus/${id.skuA}`, { unitPricePaise: 1 }],
    ['PUT', 'vendor/kyc', { legalName: 'X' }],
    ['POST', `vendor/orders/${id.orderA}/status`, { to: 'accepted' }],
    ['POST', 'vendor/bank-change', { bankAccountHolder: 'X', bankIfsc: 'SBIN0001234', bankAccountNumber: '123456789012' }],
  ]) {
    assert.equal((await call('viewerA', method, path, body)).status, 403, `${method} ${path}`);
  }

  // Holding the cell with no vendor behind it is a refusal, not an empty portal.
  for (const path of ['vendor/kyc', 'vendor/skus', 'vendor/payouts']) {
    assert.equal((await call('unlinked', 'GET', path)).status, 403, path);
  }
  // An operator holds no vendor_portal cell; a vendor holds no marketplace_vendors cell.
  assert.equal((await call('ops1', 'GET', 'vendor/payouts')).status, 403);
  assert.equal((await call('vendorA', 'GET', 'platform/vendor-bank-changes')).status, 403);
  // A school's people never reach the platform's routes, whatever they hold at their school.
  for (const who of ['principal', 'parent']) {
    for (const path of ['vendor/kyc', 'vendor/skus', 'vendor/payouts', 'vendor/orders', 'platform/vendor-bank-changes']) {
      const r = await call(who, 'GET', path);
      assert.equal(r.status, 403, `${who} ${path}`);
      assert.ok(!r.text.includes('Threadline'));
    }
  }
});
