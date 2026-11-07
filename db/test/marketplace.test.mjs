import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The marketplace schema (S4-MKT-01, migration 0154), as the database holds it
 * whatever the API does: where each row may live, the KYC state machine, the
 * order's money, and what one tenant reads of another's.
 *
 * Fixtures are written by the superuser; everything under test runs as
 * ai_school_app, scoped to one tenant, the way the API runs.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_mkt_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db; // superuser: fixtures only
let app; // ai_school_app

const P = {}; // the platform
const A = {}; // a school
const B = {}; // another school

const TABLES = [
  'vendor',
  'vendor_kyc_event',
  'vendor_user',
  'vendor_school',
  'vendor_sku',
  'store_catalogue_item',
  'store_order',
  'store_order_line',
];

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  P.id = (await db.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id")).rows[0].id;
  P.branch = (await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id", [P.id])).rows[0].id;
  P.ops = await user(P.id, 'ops');
  P.reviewer = await user(P.id, 'reviewer');
  for (const [t, slug] of [[A, 'mkt-a'], [B, 'mkt-b']]) {
    t.id = (await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
    t.branch = (await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t.id])).rows[0].id;
    t.parent = await user(t.id, `parent-${slug}`);
  }
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function user(tenantId, name) {
  const { rows } = await db.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, `${name}-${randomUUID().slice(0, 6)}@mkt.example`],
  );
  return rows[0].id;
}

/** A transaction as ai_school_app in one tenant; committed, or rolled back on error. */
async function as(tenantId, fn) {
  await app.query('BEGIN');
  try {
    if (tenantId) await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const out = await fn(app);
    await app.query('COMMIT');
    return out;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

/** The same, always rolled back: for what a test only needs to try. */
async function trying(tenantId, fn) {
  await app.query('BEGIN');
  try {
    if (tenantId) await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await fn(app);
  } finally {
    await app.query('ROLLBACK');
  }
}

let n = 0;
function panFor(i) {
  return `ABCD${String.fromCharCode(65 + (i % 26))}${String(1000 + i).slice(-4)}F`;
}
function gstinFor(i) {
  return `29${panFor(i)}1Z${(i % 9) + 1}`;
}

/** A vendor in draft, with every KYC detail unless told otherwise, entered by `ops`. */
async function draftVendor(overrides = {}) {
  n += 1;
  const i = n;
  const values = {
    display_name: `Vendor ${i}`,
    legal_name: `Vendor ${i} Private Limited`,
    categories: ['uniforms'],
    gstin: gstinFor(i),
    pan: panFor(i),
    bank_account_holder: `Vendor ${i} Private Limited`,
    bank_ifsc: 'HDFC0001234',
    bank_account_last4: '4321',
    route_account_id: `acc_Vendor${String(i).padStart(4, '0')}`,
    commission_rate_bp: 700,
    ...overrides,
  };
  return as(P.id, async (c) => {
    const cols = Object.keys(values);
    const { rows } = await c.query(
      `INSERT INTO vendor (tenant_id, branch_id, ${cols.join(', ')}, kyc_entered_by, kyc_entered_by_label)
       VALUES ($1, $2, ${cols.map((_, k) => `$${k + 3}`).join(', ')}, $${cols.length + 3}, 'Ops (platform)')
       RETURNING id`,
      [P.id, P.branch, ...Object.values(values), P.ops],
    );
    return rows[0].id;
  });
}

/** Makes a KYC move as ai_school_app in the platform. */
function move(vendorId, to, by = P.reviewer, reason = null) {
  return as(P.id, (c) =>
    c.query(
      `UPDATE vendor SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = 'Reviewer (platform)',
              state_reason = $4
        WHERE id = $1`,
      [vendorId, to, by, reason],
    ),
  );
}

async function approvedVendor(overrides) {
  const id = await draftVendor(overrides);
  await move(id, 'submitted', P.ops);
  await move(id, 'under_review');
  await move(id, 'approved');
  return id;
}

async function sku(vendorId, code, price = 50000, rate = 500) {
  return as(P.id, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, gst_rate_bp, unit_price_paise)
       VALUES ($1, $2, $3, $4, $4, 'uniforms', '6203', $5, $6) RETURNING id`,
      [P.id, P.branch, vendorId, code, rate, price],
    );
    return rows[0].id;
  });
}

/**
 * An order, written as checkout will: the header and its lines in one
 * transaction, with the money worked out the way the constraints say.
 */
function orderSql(t, vendorId, lines, over = {}) {
  const taxable = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const gst = lines.reduce((s, l) => s + Math.floor((l.qty * l.price * l.rate + 5000) / 10000), 0);
  const total = taxable + gst;
  const rate = over.rate ?? 700;
  const commission = Math.floor((taxable * rate) / 10000);
  const commissionGst = Math.floor((commission * 1800 + 5000) / 10000);
  return {
    header: {
      tenant_id: t.id,
      branch_id: t.branch,
      buyer_user_id: t.parent,
      vendor_id: vendorId,
      supplier_legal_name: 'Vendor Private Limited',
      supplier_gstin: '29ABCDE1234F1Z5',
      supplier_state_code: '29',
      place_of_supply_state_code: '29',
      ship_to_name: 'Meera Rao',
      ship_to_phone: '+919800000001',
      ship_to_address: '12 MG Road, Bengaluru',
      ship_to_pincode: '560001',
      taxable_paise: taxable,
      gst_paise: gst,
      total_paise: total,
      commission_rate_bp: rate,
      commission_gst_rate_bp: 1800,
      commission_paise: commission,
      commission_gst_paise: commissionGst,
      vendor_account_ref: 'acc_VendorLeg01',
      platform_account_ref: 'acc_PlatformLeg1',
      vendor_leg_paise: total - commission - commissionGst,
      idempotency_key: randomUUID(),
      ...over.header,
    },
    lines: lines.map((l) => ({
      sku_id: l.sku,
      vendor_id: l.vendor ?? vendorId,
      sku_code: 'SKU',
      description: 'A thing',
      hsn: '6203',
      quantity: l.qty,
      unit_price_paise: l.price,
      taxable_paise: l.qty * l.price,
      gst_rate_bp: l.rate,
      gst_paise: Math.floor((l.qty * l.price * l.rate + 5000) / 10000),
      total_paise: l.qty * l.price + Math.floor((l.qty * l.price * l.rate + 5000) / 10000),
      ...l.over,
    })),
  };
}

async function writeOrder(c, order) {
  const h = order.header;
  const cols = Object.keys(h);
  const { rows } = await c.query(
    `INSERT INTO store_order (${cols.join(', ')}) VALUES (${cols.map((_, k) => `$${k + 1}`).join(', ')}) RETURNING id`,
    Object.values(h),
  );
  const id = rows[0].id;
  for (const line of order.lines) {
    const lc = Object.keys(line);
    await c.query(
      `INSERT INTO store_order_line (tenant_id, order_id, ${lc.join(', ')})
       VALUES ($1, $2, ${lc.map((_, k) => `$${k + 3}`).join(', ')})`,
      [h.tenant_id, id, ...Object.values(line)],
    );
  }
  return id;
}

// ------------------------------------------------------------- isolation

test('every marketplace table has row level security enabled and forced, with a tenant policy', async () => {
  const { rows } = await db.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c WHERE c.relname = ANY($1) ORDER BY c.relname`,
    [TABLES],
  );
  assert.equal(rows.length, TABLES.length);
  for (const row of rows) {
    assert.deepEqual(
      { rls: row.relrowsecurity, forced: row.relforcerowsecurity, policy: row.policies >= 1 },
      { rls: true, forced: true, policy: true },
      row.relname,
    );
  }
});

test('vendors live in the platform tenant, and a school cannot write one into itself', async () => {
  await assert.rejects(
    trying(A.id, (c) =>
      c.query(
        `INSERT INTO vendor (tenant_id, branch_id, display_name, kyc_entered_by, kyc_entered_by_label)
         VALUES ($1, $2, 'Sneaky', $3, 'x')`,
        [A.id, A.branch, A.parent],
      ),
    ),
    /vendor rows belong in a tenant of kind platform, not school/,
  );
  const vendor = await approvedVendor();
  const skuId = await sku(vendor, 'ISO-1');
  // A store order and a catalogue row belong to a school, never the platform.
  await assert.rejects(
    trying(P.id, (c) =>
      c.query(
        `INSERT INTO store_catalogue_item (tenant_id, branch_id, vendor_id, sku_id, added_by, added_by_label)
         VALUES ($1, $2, $3, $4, $5, 'Ops')`,
        [P.id, P.branch, vendor, skuId, P.ops],
      ),
    ),
    /store_catalogue_item rows belong in a tenant of kind school, not platform/,
  );
});

test('cross-tenant: a school reads zero platform rows, the platform zero school rows, and one school none of another’s', async () => {
  const vendor = await approvedVendor();
  const skuId = await sku(vendor, 'XT-1');
  await as(P.id, (c) =>
    c.query(
      `INSERT INTO vendor_school (tenant_id, branch_id, vendor_id, school_id, reason, decided_by, decided_by_label)
       VALUES ($1, $2, $3, $4, 'Signed', $5, 'Ops')`,
      [P.id, P.branch, vendor, A.id, P.reviewer],
    ),
  );
  await as(A.id, (c) =>
    c.query(
      `INSERT INTO store_catalogue_item (tenant_id, branch_id, vendor_id, sku_id, added_by, added_by_label)
       VALUES ($1, $2, $3, $4, $5, 'Principal')`,
      [A.id, A.branch, vendor, skuId, A.parent],
    ),
  );
  const orderId = await as(A.id, (c) => writeOrder(c, orderSql(A, vendor, [{ sku: skuId, qty: 2, price: 50000, rate: 500 }])));

  const count = (tenantId, table) =>
    trying(tenantId, async (c) => (await c.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);

  for (const table of ['vendor', 'vendor_kyc_event', 'vendor_school', 'vendor_sku', 'vendor_user']) {
    assert.equal(await count(A.id, table), 0, `school A reads ${table}`);
    assert.equal(await count(B.id, table), 0, `school B reads ${table}`);
    assert.equal(await count(null, table), 0, `nobody reads ${table}`);
  }
  for (const table of ['store_catalogue_item', 'store_order', 'store_order_line']) {
    assert.ok((await count(A.id, table)) >= 1, `A reads its own ${table}`);
    assert.equal(await count(B.id, table), 0, `school B reads A's ${table}`);
    assert.equal(await count(P.id, table), 0, `the platform reads A's ${table}`);
    assert.equal(await count(null, table), 0, `nobody reads ${table}`);
  }
  assert.ok((await count(P.id, 'vendor')) >= 1);

  // Nor writes them: B cannot move A's order, nor stamp a row with A's id.
  const moved = await trying(B.id, (c) => c.query("UPDATE store_order SET status = 'paid', escrow_state = 'held' WHERE id = $1", [orderId]));
  assert.equal(moved.rowCount, 0);
  await assert.rejects(
    trying(B.id, (c) => writeOrder(c, orderSql(A, vendor, [{ sku: skuId, qty: 1, price: 50000, rate: 500 }]))),
    // The tenant-kind trigger fires before the policy, and from B's session A is no tenant at all.
    /row-level security|Orders belong to a school or to the open tenant, not to a tenant of kind <NULL>/,
  );
});

// ------------------------------------------------------------ KYC states

test('approving a vendor without its KYC details is refused, whatever is missing', async () => {
  for (const missing of ['gstin', 'pan', 'bank_account_holder', 'bank_ifsc', 'bank_account_last4', 'route_account_id', 'legal_name']) {
    const id = await draftVendor({ [missing]: null });
    await move(id, 'submitted', P.ops);
    await move(id, 'under_review');
    await assert.rejects(move(id, 'approved'), /vendor_kyc_complete_when_live/, missing);
    const { rows } = await db.query('SELECT kyc_state FROM vendor WHERE id = $1', [id]);
    assert.equal(rows[0].kyc_state, 'under_review', missing);
  }
  const noCategory = await draftVendor({ categories: [] });
  await move(noCategory, 'submitted', P.ops);
  await move(noCategory, 'under_review');
  await assert.rejects(move(noCategory, 'approved'), /vendor_kyc_complete_when_live/);
});

test('an illegal move is refused: nothing jumps the queue, and nothing comes back from rejected but to draft', async () => {
  const id = await draftVendor();
  for (const to of ['approved', 'under_review', 'rejected', 'suspended']) {
    await assert.rejects(move(id, to, P.reviewer, 'because'), new RegExp(`cannot go from draft to ${to}`));
  }
  await move(id, 'submitted', P.ops);
  await assert.rejects(move(id, 'approved'), /cannot go from submitted to approved/);
  await move(id, 'under_review');
  await move(id, 'rejected', P.reviewer, 'PAN does not match the GSTIN holder');
  await assert.rejects(move(id, 'approved'), /cannot go from rejected to approved/);
  await assert.rejects(move(id, 'suspended', P.reviewer, 'x'), /cannot go from rejected to suspended/);
  // A new vendor starts in draft.
  await assert.rejects(
    as(P.id, (c) =>
      c.query(
        `INSERT INTO vendor (tenant_id, branch_id, display_name, kyc_state, kyc_entered_by, kyc_entered_by_label)
         VALUES ($1, $2, 'Pre-approved', 'approved', $3, 'Ops')`,
        [P.id, P.branch, P.ops],
      ),
    ),
    /A vendor starts in draft, not approved/,
  );
});

test('four eyes: whoever entered the KYC details cannot approve them, nor reinstate on them', async () => {
  const id = await draftVendor();
  await move(id, 'submitted', P.ops);
  await move(id, 'under_review', P.ops);
  await assert.rejects(move(id, 'approved', P.ops), /vendor_approved_by_another/);
  await move(id, 'approved', P.reviewer);
  await move(id, 'suspended', P.reviewer, 'Complaints from three schools');
  await assert.rejects(move(id, 'approved', P.ops, 'Resolved'), /vendor_approved_by_another/);
  await move(id, 'approved', P.reviewer, 'Resolved with the schools');
});

test('judgements need a reason: reject, suspend, reinstate and reopen', async () => {
  const id = await draftVendor();
  await move(id, 'submitted', P.ops);
  await move(id, 'under_review');
  await assert.rejects(move(id, 'rejected'), /needs a reason/);
  await assert.rejects(move(id, 'rejected', P.reviewer, '   '), /needs a reason/);
  await move(id, 'rejected', P.reviewer, 'Bank account in another name');
  await assert.rejects(move(id, 'draft', P.ops), /needs a reason/);
  await move(id, 'draft', P.ops, 'Correcting the bank account');
});

test('KYC details change only in draft; reopening a suspended vendor sends a new bank account round review', async () => {
  const id = await approvedVendor();
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor SET bank_account_last4 = '9999' WHERE id = $1", [id])),
    /KYC details change only in draft; this one is approved/,
  );
  // The display name is not a KYC detail.
  await as(P.id, (c) => c.query("UPDATE vendor SET display_name = 'Renamed' WHERE id = $1", [id]));
  await move(id, 'suspended', P.reviewer, 'New bank account requested');
  await move(id, 'draft', P.ops, 'New bank account requested');
  await as(P.id, (c) =>
    c.query("UPDATE vendor SET bank_account_last4 = '9999', kyc_entered_by = $2 WHERE id = $1", [id, P.reviewer]),
  );
  await move(id, 'submitted', P.reviewer);
  await move(id, 'under_review', P.ops);
  // The reviewer entered the new account, so cannot approve it; ops can.
  await assert.rejects(move(id, 'approved', P.reviewer), /vendor_approved_by_another/);
  await move(id, 'approved', P.ops);

  // A move's who and why are not rewritten afterwards.
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor SET state_reason = 'edited later' WHERE id = $1", [id])),
    /last move is recorded with the move/,
  );
});

test('every move writes its history row, in the same transaction, insert-only', async () => {
  const id = await approvedVendor();
  await move(id, 'suspended', P.reviewer, 'Late deliveries');
  const { rows } = await db.query(
    'SELECT from_state, to_state, reason FROM vendor_kyc_event WHERE vendor_id = $1 ORDER BY occurred_at, id',
    [id],
  );
  assert.deepEqual(
    rows.map((r) => `${r.from_state ?? '-'}>${r.to_state}${r.reason ? ` (${r.reason})` : ''}`),
    ['->draft', 'draft>submitted', 'submitted>under_review', 'under_review>approved', 'approved>suspended (Late deliveries)'],
  );
  // A refused move leaves no history behind it.
  await assert.rejects(move(id, 'rejected', P.reviewer, 'x'));
  const after = await db.query('SELECT count(*)::int AS n FROM vendor_kyc_event WHERE vendor_id = $1', [id]);
  assert.equal(after.rows[0].n, 5);
  await assert.rejects(
    trying(P.id, (c) => c.query('DELETE FROM vendor_kyc_event WHERE vendor_id = $1', [id])),
    /permission denied/,
  );
});

test('the GSTIN carries the PAN, and a linked account is one vendor’s', async () => {
  await assert.rejects(draftVendor({ pan: 'ZZZZZ9999Z' }), /vendor_gstin_carries_pan/);
  const first = await draftVendor({ route_account_id: 'acc_SharedAcct01' });
  assert.ok(first);
  await assert.rejects(draftVendor({ route_account_id: 'acc_SharedAcct01' }), /vendor_route_account_unique/);
});

test('only an approved vendor is approved for a school', async () => {
  const id = await draftVendor();
  await assert.rejects(
    as(P.id, (c) =>
      c.query(
        `INSERT INTO vendor_school (tenant_id, branch_id, vendor_id, school_id, reason, decided_by, decided_by_label)
         VALUES ($1, $2, $3, $4, 'Too soon', $5, 'Ops')`,
        [P.id, P.branch, id, A.id, P.reviewer],
      ),
    ),
    /Only an approved vendor is approved for a school; this one is draft/,
  );
});

// ---------------------------------------------------------------- orders

test('an order’s legs sum to its total, the commission is floored on the taxable value, and GST is per line', async () => {
  const vendor = await approvedVendor();
  const s1 = await sku(vendor, 'ORD-1', 33333, 500);
  const s2 = await sku(vendor, 'ORD-2', 10001, 1200);
  const order = orderSql(A, vendor, [
    { sku: s1, qty: 3, price: 33333, rate: 500 },
    { sku: s2, qty: 1, price: 10001, rate: 1200 },
  ]);
  const id = await as(A.id, (c) => writeOrder(c, order));
  const { rows } = await db.query(
    `SELECT taxable_paise::int, gst_paise::int, total_paise::int, commission_paise::int, commission_gst_paise::int,
            vendor_leg_paise::int, supply_type
       FROM store_order WHERE id = $1`,
    [id],
  );
  // 99,999 x 5% = 4,999.95 -> 5,000; 10,001 x 12% = 1,200.12 -> 1,200.
  assert.deepEqual(rows[0], {
    taxable_paise: 110000,
    gst_paise: 6200,
    total_paise: 116200,
    commission_paise: 7700,
    commission_gst_paise: 1386,
    vendor_leg_paise: 107114,
    supply_type: 'intra_state',
  });

  const wrong = [
    [{ header: { vendor_leg_paise: order.header.vendor_leg_paise + 1 } }, /store_order_legs_sum/],
    [{ header: { commission_paise: order.header.commission_paise + 1 } }, /store_order_commission_arithmetic/],
    [{ header: { platform_account_ref: null } }, /store_order_platform_leg_has_account/],
    [{ header: { platform_account_ref: 'acc_VendorLeg01' } }, /store_order_platform_leg_has_account/],
    [{ header: { supplier_state_code: '27' } }, /store_order_supplier_state/],
  ];
  for (const [over, error] of wrong) {
    const bad = orderSql(A, vendor, [{ sku: s1, qty: 1, price: 33333, rate: 500 }]);
    Object.assign(bad.header, over.header);
    await assert.rejects(as(A.id, (c) => writeOrder(c, bad)), error);
  }
  // A line whose GST is not its rate on its value.
  const badLine = orderSql(A, vendor, [{ sku: s1, qty: 1, price: 33333, rate: 500, over: { gst_paise: 1600, total_paise: 34933 } }]);
  await assert.rejects(as(A.id, (c) => writeOrder(c, badLine)), /store_order_line_gst/);
});

test('an order’s totals are its lines’, checked at commit; and it has at least one', async () => {
  const vendor = await approvedVendor();
  const s1 = await sku(vendor, 'TOT-1');
  const order = orderSql(A, vendor, [{ sku: s1, qty: 1, price: 50000, rate: 500 }]);
  const empty = { header: order.header, lines: [] };
  await assert.rejects(as(A.id, (c) => writeOrder(c, empty)), /An order has at least one line/);
  const short = orderSql(A, vendor, [{ sku: s1, qty: 2, price: 50000, rate: 500 }]);
  short.lines[0] = { ...orderSql(A, vendor, [{ sku: s1, qty: 1, price: 50000, rate: 500 }]).lines[0] };
  await assert.rejects(as(A.id, (c) => writeOrder(c, short)), /are not the sum of its lines/);
});

test('a line names a SKU of the order’s own vendor', async () => {
  const mine = await approvedVendor();
  const theirs = await approvedVendor();
  const theirSku = await sku(theirs, 'THEIRS-1');
  const order = orderSql(A, mine, [{ sku: theirSku, qty: 1, price: 50000, rate: 500 }]);
  await assert.rejects(as(A.id, (c) => writeOrder(c, order)), /store_order_line_sku_of_vendor/);
  const smuggled = orderSql(A, mine, [{ sku: theirSku, vendor: theirs, qty: 1, price: 50000, rate: 500 }]);
  await assert.rejects(as(A.id, (c) => writeOrder(c, smuggled)), /store_order_line_order_fk/);
});

test('an order moves only forward, holds escrow until shipped, and never changes its money', async () => {
  const vendor = await approvedVendor();
  const s1 = await sku(vendor, 'MOVE-1');
  const id = await as(A.id, (c) => writeOrder(c, orderSql(A, vendor, [{ sku: s1, qty: 1, price: 50000, rate: 500 }])));
  const set = (sql, params = []) => as(A.id, (c) => c.query(`UPDATE store_order SET ${sql} WHERE id = $1`, [id, ...params]));

  await assert.rejects(set("status = 'shipped'"), /cannot go from pending_payment to shipped/);
  await assert.rejects(set("escrow_state = 'held'"), /store_order_unpaid_holds_nothing/);
  await set("status = 'paid', escrow_state = 'held'");
  await assert.rejects(set("escrow_state = 'released'"), /store_order_released_only_when_shipped/);
  await assert.rejects(set('total_paise = total_paise + 1, taxable_paise = taxable_paise + 1'), /do not change once it is placed/);
  await assert.rejects(set("vendor_account_ref = 'acc_Elsewhere01'"), /do not change once it is placed/);
  // S4-MKT-02 (0184): a vendor accepts an order before it ships it.
  await assert.rejects(set("status = 'shipped', escrow_state = 'released'"), /cannot go from paid to shipped/);
  await set("status = 'accepted'");
  await assert.rejects(set("escrow_state = 'released'"), /store_order_released_only_when_shipped/);
  await set("status = 'shipped', escrow_state = 'released'");
  await assert.rejects(set("status = 'paid'"), /cannot go from shipped to paid/);
  await assert.rejects(set("status = 'refunded', escrow_state = 'reversed'"), /store_order_reason_when_undone/);
  await set("status = 'refunded', escrow_state = 'reversed', status_reason = 'Wrong size, returned'");
  const { rows } = await db.query('SELECT paid_at IS NOT NULL AS paid, shipped_at IS NOT NULL AS shipped, refunded_at IS NOT NULL AS refunded FROM store_order WHERE id = $1', [id]);
  assert.deepEqual(rows[0], { paid: true, shipped: true, refunded: true });
  await assert.rejects(trying(A.id, (c) => c.query('DELETE FROM store_order WHERE id = $1', [id])), /permission denied/);
  await assert.rejects(trying(A.id, (c) => c.query('UPDATE store_order_line SET quantity = 5 WHERE order_id = $1', [id])), /permission denied/);
});
