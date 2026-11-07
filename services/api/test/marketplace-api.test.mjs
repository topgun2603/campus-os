import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The marketplace over HTTP (S4-MKT-01), with the presets the product ships:
 * the platform preset for operators and vendors, the school matrix for
 * principals, accounts and parents.
 *
 * The failure paths the item names, each asked the way a caller would:
 *   - approving a vendor without its KYC details
 *   - an illegal KYC move
 *   - a vendor reading another vendor's orders
 *   - a parent reading another parent's order
 *   - a school seeing a vendor not approved for it
 *   - a suspended vendor's SKUs leaving every catalogue
 * and the success path under each, so a refusal cannot pass by refusing everybody.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_mktapi_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
    ['vendorA', 'platform', 'sales@threadline.example'],
    ['vendorB', 'platform', 'sales@sarvodaya.example'],
    ['unlinked', 'platform', 'nobody@vendor.example'],
    ['principal1', 'mkt-one', 'principal@one.example'],
    ['accounts1', 'mkt-one', 'accounts@one.example'],
    ['ashaMum', 'mkt-one', 'asha.mum@one.example'],
    ['vikramDad', 'mkt-one', 'vikram.dad@one.example'],
    ['principal2', 'mkt-two', 'principal@two.example'],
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

  // The platform, its preset, two operators, two vendors' people and one linked to nobody.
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
  id.ops1 = await person(id.platform, 'Gowtham', 'ops1@campusos.example');
  id.ops2 = await person(id.platform, 'Lakshmi', 'ops2@campusos.example');
  await grant(id.platform, id.ops1, operator);
  await grant(id.platform, id.ops2, operator);
  id.vendorAUser = await person(id.platform, 'Threadline sales', 'sales@threadline.example');
  id.vendorBUser = await person(id.platform, 'Sarvodaya sales', 'sales@sarvodaya.example');
  id.unlinked = await person(id.platform, 'Nobody', 'nobody@vendor.example');
  for (const u of [id.vendorAUser, id.vendorBUser, id.unlinked]) await grant(id.platform, u, vendorRole);

  // Two schools with the shipped matrix.
  const matrix = readMatrix();
  const school = async (slug, name) => {
    const tenantId = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, name]))
      .rows[0].id;
    const branchId = (
      await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenantId])
    ).rows[0].id;
    for (const key of matrix.roleKeys) {
      await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [tenantId, key]);
    }
    await applyMatrix(owner, tenantId, matrix);
    return { tenantId, branchId };
  };
  ({ tenantId: id.one, branchId: id.oneBranch } = await school('mkt-one', 'Greenfield Public'));
  ({ tenantId: id.two, branchId: id.twoBranch } = await school('mkt-two', 'Riverdale High'));

  id.principal1 = await person(id.one, 'R. Menon', 'principal@one.example');
  await grant(id.one, id.principal1, await roleId(id.one, 'principal'));
  id.accounts1 = await person(id.one, 'Accounts', 'accounts@one.example');
  await grant(id.one, id.accounts1, await roleId(id.one, 'accounts'), id.oneBranch);
  id.principal2 = await person(id.two, 'S. Iyer', 'principal@two.example');
  await grant(id.two, id.principal2, await roleId(id.two, 'principal'));

  const parent = await roleId(id.one, 'parent');
  for (const [key, name, email, child, adm] of [
    ['ashaMum', 'Latha Menon', 'asha.mum@one.example', 'Asha Menon', 'ADM-1'],
    ['vikramDad', 'Ravi Rao', 'vikram.dad@one.example', 'Vikram Rao', 'ADM-2'],
  ]) {
    id[key] = await person(id.one, name, email);
    const s = await owner.query(
      'INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.one, id.oneBranch, adm, child],
    );
    id[`${key}Child`] = s.rows[0].id;
    await owner.query(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Parent')",
      [id.one, s.rows[0].id, id[key]],
    );
    await grant(id.one, id[key], parent, id.oneBranch, { own_children: true });
  }
}

// ------------------------------------------------------------ helpers

let gst = 0;
function kyc(n) {
  gst += 1;
  const pan = `ABCD${String.fromCharCode(65 + ((n + gst) % 26))}${String(1000 + gst).slice(-4)}F`;
  return {
    legalName: `Vendor ${n} Private Limited`,
    categories: ['uniforms', 'books'],
    gstin: `29${pan}1Z5`,
    pan,
    bankAccountHolder: `Vendor ${n} Private Limited`,
    bankIfsc: 'HDFC0001234',
    bankAccountLast4: '4321',
    routeAccountId: `acc_Vendor${String(gst).padStart(4, '0')}`,
    commissionRateBp: 700,
  };
}

/** A vendor taken through KYC by ops1 entering and ops2 deciding, over the API. */
async function approvedVendor(name) {
  const made = await call('ops1', 'POST', 'platform/vendors', { displayName: name, ...kyc(name.length) });
  assert.equal(made.status, 201, made.text);
  const vid = made.body.id;
  for (const [who, route, to] of [
    ['ops1', 'request', 'submitted'],
    ['ops2', 'decision', 'under_review'],
    ['ops2', 'decision', 'approved'],
  ]) {
    const r = await call(who, 'POST', `platform/vendors/${vid}/kyc/${route}`, { to });
    assert.equal(r.status, 200, `${to}: ${r.text}`);
  }
  return vid;
}

async function sku(vendorId, code, name, price = 90000, rate = 500) {
  const { rows } = await owner.query(
    `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, gst_rate_bp, unit_price_paise)
     VALUES ($1, $2, $3, $4, $5, 'uniforms', '6203', $6, $7) RETURNING id`,
    [id.platform, id.platformBranch, vendorId, code, name, rate, price],
  );
  return rows[0].id;
}

async function approveFor(vendorId, schoolId) {
  const r = await call('ops2', 'POST', `platform/vendors/${vendorId}/schools`, { schoolId, reason: 'Contract signed' });
  assert.equal(r.status, 200, r.text);
}

/** A paid order, as checkout will write it: header and lines, the legs worked out. */
async function paidOrder({ tenantId, branchId, buyer, child, vendorId, skuId, qty, price, rate, shipTo, account }) {
  const taxable = qty * price;
  const tax = Math.floor((taxable * rate + 5000) / 10000);
  const total = taxable + tax;
  const commission = Math.floor((taxable * 700) / 10000);
  const commissionGst = Math.floor((commission * 1800 + 5000) / 10000);
  await owner.query('BEGIN');
  const { rows } = await owner.query(
    `INSERT INTO store_order
       (tenant_id, branch_id, buyer_user_id, for_student_id, vendor_id, supplier_legal_name, supplier_gstin,
        supplier_state_code, place_of_supply_state_code, ship_to_name, ship_to_phone, ship_to_address, ship_to_pincode,
        taxable_paise, gst_paise, total_paise, commission_rate_bp, commission_gst_rate_bp, commission_paise,
        commission_gst_paise, vendor_account_ref, platform_account_ref, vendor_leg_paise, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'Vendor Private Limited', '29ABCDE1234F1Z5', '29', '29', $6, '+919800000001',
             $7, '560001', $8, $9, $10, 700, 1800, $11, $12, $13, 'acc_PlatformLeg1', $14, $15)
     RETURNING id`,
    [tenantId, branchId, buyer, child, vendorId, shipTo, `${shipTo}'s house, 12 MG Road`, taxable, tax, total,
      commission, commissionGst, account, total - commission - commissionGst, randomUUID()],
  );
  await owner.query(
    `INSERT INTO store_order_line (tenant_id, order_id, vendor_id, sku_id, sku_code, description, hsn, quantity,
                                   unit_price_paise, taxable_paise, gst_rate_bp, gst_paise, total_paise)
     VALUES ($1, $2, $3, $4, 'SKU', 'Winter uniform set', '6203', $5, $6, $7, $8, $9, $10)`,
    [tenantId, rows[0].id, vendorId, skuId, qty, price, taxable, rate, tax, total],
  );
  await owner.query('COMMIT');
  await owner.query("UPDATE store_order SET status = 'paid', escrow_state = 'held' WHERE id = $1", [rows[0].id]);
  return rows[0].id;
}

async function audits(tenantId, entityId) {
  const { rows } = await owner.query(
    'SELECT action, reason FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 ORDER BY occurred_at, action',
    [tenantId, entityId],
  );
  return rows;
}

// --------------------------------------------------------------- KYC

test('KYC end to end: entered by one operator, decided by another, every move audited in the platform trail', async () => {
  const vid = await approvedVendor('Threadline Apparel');
  const read = await call('ops1', 'GET', `platform/vendors/${vid}`);
  assert.equal(read.status, 200, read.text);
  assert.equal(read.body.kycState, 'approved');
  assert.deepEqual(read.body.missingForApproval, []);
  assert.equal(read.body.approvedByLabel, 'Lakshmi (platform)');
  assert.deepEqual(
    read.body.history.map((h) => `${h.from ?? '-'}>${h.to}`),
    ['->draft', 'draft>submitted', 'submitted>under_review', 'under_review>approved'],
  );
  assert.deepEqual(
    (await audits(id.platform, vid)).map((a) => a.action),
    ['vendor.created', 'vendor.kyc_submitted', 'vendor.kyc_under_review', 'vendor.kyc_approved'],
  );
  // The trail says the PAN was set, not what it is.
  const { rows } = await owner.query(
    "SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'vendor.created'",
    [vid],
  );
  assert.equal(rows[0].after.pan, '(set)');
});

test('approving without the KYC details is refused, says what is missing, and changes nothing', async () => {
  const made = await call('ops1', 'POST', 'platform/vendors', { displayName: 'Half Done Stationers', gstin: null });
  assert.equal(made.status, 201, made.text);
  const vid = made.body.id;
  assert.ok(made.body.missingForApproval.includes('routeAccountId'));
  await call('ops1', 'POST', `platform/vendors/${vid}/kyc/request`, { to: 'submitted' });
  await call('ops2', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'under_review' });
  const before = await audits(id.platform, vid);

  const r = await call('ops2', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'approved' });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.body.code, 'kyc_incomplete');
  assert.deepEqual(
    [...r.body.missing].sort(),
    ['bankAccountHolder', 'bankAccountLast4', 'bankIfsc', 'categories', 'gstin', 'legalName', 'pan', 'routeAccountId'],
  );
  const after = await call('ops2', 'GET', `platform/vendors/${vid}`);
  assert.equal(after.body.kycState, 'under_review');
  assert.deepEqual(await audits(id.platform, vid), before, 'a refused approval writes nothing');

  // And the KYC details cannot be slipped in while it is under review.
  const late = await call('ops1', 'PATCH', `platform/vendors/${vid}`, kyc(99));
  assert.equal(late.status, 409, late.text);
});

test('an illegal move is refused, and an operator never approves details they entered', async () => {
  const made = await call('ops1', 'POST', 'platform/vendors', { displayName: 'Nucleus Labs', ...kyc(7) });
  const vid = made.body.id;
  for (const [route, to] of [
    ['decision', 'approved'],
    ['decision', 'suspended'],
    ['decision', 'under_review'],
  ]) {
    const r = await call('ops2', 'POST', `platform/vendors/${vid}/kyc/${route}`, { to, reason: 'Trying' });
    assert.equal(r.status, 409, `${to}: ${r.text}`);
    assert.match(r.body.message, new RegExp(`cannot go from draft to ${to}`));
  }
  await call('ops1', 'POST', `platform/vendors/${vid}/kyc/request`, { to: 'submitted' });
  await call('ops1', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'under_review' });
  const self = await call('ops1', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'approved' });
  assert.equal(self.status, 403, self.text);
  assert.match(self.body.message, /different operator/);

  const noReason = await call('ops2', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'rejected' });
  assert.equal(noReason.status, 422, noReason.text);
  const rejected = await call('ops2', 'POST', `platform/vendors/${vid}/kyc/decision`, {
    to: 'rejected',
    reason: 'Cancelled cheque is in another name',
  });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal((await call('ops2', 'POST', `platform/vendors/${vid}/kyc/decision`, { to: 'approved' })).status, 409);

  // A vendor's own people, and a school, reach none of it.
  assert.equal((await call('vendorA', 'GET', 'platform/vendors')).status, 403);
  assert.equal((await call('vendorA', 'POST', `platform/vendors/${vid}/kyc/request`, { to: 'draft', reason: 'x' })).status, 403);
  assert.equal((await call('principal1', 'GET', 'platform/vendors')).status, 403);
});

// ------------------------------------------------- what a school sees

test('a school is offered only vendors approved, and approved for it', async () => {
  id.vendorA = await approvedVendor('Threadline Uniforms');
  id.vendorB = await approvedVendor('Sarvodaya Books');
  const draft = (await call('ops1', 'POST', 'platform/vendors', { displayName: 'Unvetted Supplies', ...kyc(3) })).body.id;
  id.skuA = await sku(id.vendorA, 'TL-WINTER-8', 'Winter uniform set, size 8');
  id.skuB = await sku(id.vendorB, 'SB-G6-BUNDLE', 'Grade 6 textbook bundle', 179000, 0);
  const draftSku = await sku(draft, 'UV-1', 'Unvetted kit');
  await approveFor(id.vendorA, id.one);
  await approveFor(id.vendorB, id.two);
  // A draft vendor cannot be approved for a school.
  const early = await call('ops2', 'POST', `platform/vendors/${draft}/schools`, { schoolId: id.one, reason: 'Too soon' });
  assert.equal(early.status, 409, early.text);
  // Nor can a vendor be approved for something that is not a school.
  const notSchool = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/schools`, { schoolId: id.platform, reason: 'x' });
  assert.equal(notSchool.status, 404, notSchool.text);

  const one = await call('principal1', 'GET', 'store/offer');
  assert.equal(one.status, 200, one.text);
  assert.deepEqual(one.body.map((s) => s.skuId), [id.skuA]);
  assert.equal(one.body[0].unitTotalPaise, 94500, '₹900 + 5% GST');
  assert.ok(!one.text.includes('Sarvodaya') && !one.text.includes('Unvetted'));

  const two = await call('principal2', 'GET', 'store/offer');
  assert.deepEqual(two.body.map((s) => s.skuId), [id.skuB]);

  // Putting another school's vendor, or an unapproved one, on sale is refused.
  for (const skuId of [id.skuB, draftSku, randomUUID()]) {
    const r = await call('principal1', 'PUT', 'store/catalogue', { branchId: id.oneBranch, skuId, onSale: true });
    assert.equal(r.status, 422, r.text);
  }
  const ok = await call('principal1', 'PUT', 'store/catalogue', { branchId: id.oneBranch, skuId: id.skuA, onSale: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.visible, true);
  assert.deepEqual((await audits(id.one, ok.body.id)).map((a) => a.action), ['store.item_on_sale']);

  // A parent cannot curate, and a school two campus id is refused.
  assert.equal(
    (await call('ashaMum', 'PUT', 'store/catalogue', { branchId: id.oneBranch, skuId: id.skuA, onSale: false })).status,
    403,
  );
  assert.equal((await call('ashaMum', 'GET', 'store/offer')).status, 403);
  const elsewhere = await call('principal1', 'PUT', 'store/catalogue', { branchId: id.twoBranch, skuId: id.skuA, onSale: true });
  assert.equal(elsewhere.status, 403, elsewhere.text);
});

test('a parent sees their school’s catalogue, and a suspended vendor’s SKUs leave it until reinstated', async () => {
  const shown = async () => {
    const r = await call('ashaMum', 'GET', `store/catalogue?branchId=${id.oneBranch}`);
    assert.equal(r.status, 200, r.text);
    return r.body.map((i) => i.skuId);
  };
  assert.deepEqual(await shown(), [id.skuA]);

  const suspend = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, {
    to: 'suspended',
    reason: 'Three late deliveries this term',
  });
  assert.equal(suspend.status, 200, suspend.text);
  assert.deepEqual(await shown(), [], 'gone from the parent’s catalogue');
  assert.deepEqual((await call('principal1', 'GET', 'store/offer')).body, [], 'and from the school’s offer');
  // The school's choice is untouched, waiting.
  const { rows } = await owner.query('SELECT on_sale FROM store_catalogue_item WHERE sku_id = $1', [id.skuA]);
  assert.deepEqual(rows, [{ on_sale: true }]);

  const reinstate = await call('ops2', 'POST', `platform/vendors/${id.vendorA}/kyc/decision`, {
    to: 'approved',
    reason: 'Deliveries back on time',
  });
  assert.equal(reinstate.status, 200, reinstate.text);
  assert.deepEqual(await shown(), [id.skuA]);

  // Revoking the vendor for this school, or retiring the SKU, does the same.
  await call('ops2', 'POST', `platform/vendors/${id.vendorA}/schools/${id.one}/revoke`, { reason: 'Contract ended' });
  assert.deepEqual(await shown(), []);
  await approveFor(id.vendorA, id.one);
  assert.deepEqual(await shown(), [id.skuA]);

  // Another school's parent-facing catalogue is not this one: school two sees none of school one's.
  const two = await call('principal2', 'GET', `store/catalogue?branchId=${id.twoBranch}`);
  assert.deepEqual(two.body, []);
});

// ------------------------------------------------------------ orders

test('a parent reads their own orders and never another family’s; the office reads all of them', async () => {
  id.ashaOrder = await paidOrder({
    tenantId: id.one, branchId: id.oneBranch, buyer: id.ashaMum, child: id.ashaMumChild, vendorId: id.vendorA,
    skuId: id.skuA, qty: 1, price: 90000, rate: 500, shipTo: 'Latha Menon', account: 'acc_Vendor0005',
  });
  id.vikramOrder = await paidOrder({
    tenantId: id.one, branchId: id.oneBranch, buyer: id.vikramDad, child: id.vikramDadChild, vendorId: id.vendorA,
    skuId: id.skuA, qty: 3, price: 90000, rate: 500, shipTo: 'Ravi Rao', account: 'acc_Vendor0005',
  });

  const mine = await call('ashaMum', 'GET', 'store/orders');
  assert.equal(mine.status, 200, mine.text);
  assert.deepEqual(mine.body.map((o) => o.id), [id.ashaOrder]);
  for (const marker of [id.vikramOrder, 'Ravi Rao', id.vikramDadChild, '283500']) {
    assert.ok(!mine.text.includes(marker), `a parent's list shows ${marker}`);
  }
  const theirs = await call('ashaMum', 'GET', `store/orders/${id.vikramOrder}`);
  assert.equal(theirs.status, 404, theirs.text);
  assert.ok(!theirs.text.includes('Ravi'));
  assert.equal((await call('ashaMum', 'GET', `store/orders/${randomUUID()}`)).status, 404);
  const own = await call('ashaMum', 'GET', `store/orders/${id.ashaOrder}`);
  assert.equal(own.status, 200, own.text);
  assert.equal(own.body.totalPaise, 94500);
  assert.equal(own.body.lines[0].gstPaise, 4500);

  for (const who of ['principal1', 'accounts1']) {
    const all = await call(who, 'GET', 'store/orders');
    assert.equal(all.status, 200, all.text);
    assert.deepEqual(all.body.map((o) => o.id).sort(), [id.ashaOrder, id.vikramOrder].sort(), who);
  }
  // Another school's office reads none of them.
  assert.deepEqual((await call('principal2', 'GET', 'store/orders')).body, []);
  assert.equal((await call('principal2', 'GET', `store/orders/${id.ashaOrder}`)).status, 404);
});

test('a vendor reads its own paid orders with the delivery minimum, and never another vendor’s', async () => {
  for (const [user, vendor] of [
    [id.vendorAUser, id.vendorA],
    [id.vendorBUser, id.vendorB],
  ]) {
    await owner.query(
      "INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, 'Ops')",
      [id.platform, id.platformBranch, vendor, user],
    );
  }
  // Vendor B's order, at school two; and an unpaid one of A's, which A is not shown.
  const parentTwo = (
    await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Kiran', 'kiran@two.example', 'active') RETURNING id",
      [id.two],
    )
  ).rows[0].id;
  id.bOrder = await paidOrder({
    tenantId: id.two, branchId: id.twoBranch, buyer: parentTwo, child: null, vendorId: id.vendorB, skuId: id.skuB,
    qty: 1, price: 179000, rate: 0, shipTo: 'Kiran Kumar', account: 'acc_Vendor0006',
  });

  const a = await call('vendorA', 'GET', 'vendor/orders');
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.body.map((o) => o.id).sort(), [id.ashaOrder, id.vikramOrder].sort());
  assert.ok(a.body.every((o) => o.schoolId === id.one && o.schoolName === 'Greenfield Public'));
  const first = a.body.find((o) => o.id === id.ashaOrder);
  assert.deepEqual(first.shipTo, {
    name: 'Latha Menon', phone: '+919800000001', address: 'Latha Menon\'s house, 12 MG Road', pincode: '560001',
  });
  assert.equal(first.vendorLegPaise + first.platformLegPaise, first.totalPaise);
  // The minimum: no buyer account, no child, no class, nothing of vendor B's.
  for (const marker of [id.ashaMum, id.vikramDad, id.ashaMumChild, id.vikramDadChild, 'Asha', 'Vikram', 'asha.mum@',
    id.bOrder, 'Kiran']) {
    assert.ok(!a.text.includes(marker), `vendor A is shown ${marker}`);
  }
  for (const key of ['buyerUserId', 'forStudentId', 'branchId']) assert.ok(!(key in first), key);

  const crossed = await call('vendorA', 'GET', `vendor/orders/${id.bOrder}`);
  assert.equal(crossed.status, 404, crossed.text);
  assert.ok(!crossed.text.includes('Kiran'));
  const b = await call('vendorB', 'GET', 'vendor/orders');
  assert.deepEqual(b.body.map((o) => o.id), [id.bOrder]);
  assert.equal((await call('vendorB', 'GET', `vendor/orders/${id.ashaOrder}`)).status, 404);
  assert.equal((await call('vendorA', 'GET', `vendor/orders/${id.ashaOrder}`)).status, 200);

  // Holding the cell with no vendor behind it is a refusal, not an empty list.
  assert.equal((await call('unlinked', 'GET', 'vendor/orders')).status, 403);
  // An operator holds no vendor_portal cell; a school's people never reach the platform's routes.
  assert.equal((await call('ops1', 'GET', 'vendor/orders')).status, 403);
  assert.equal((await call('principal1', 'GET', 'vendor/orders')).status, 403);
  assert.equal((await call('ashaMum', 'GET', `vendor/orders/${id.ashaOrder}`)).status, 403);
});
