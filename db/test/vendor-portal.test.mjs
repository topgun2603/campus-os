import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The vendor portal's schema (S4-MKT-02, migration 0184), as the database
 * holds it whatever the API does:
 *
 *   - an approved vendor's bank changes only to what a bank change approved
 *     in that same transaction says - never by a plain UPDATE, never on one
 *     person's say-so;
 *   - a bank change is approved by neither its proposer nor whoever recorded
 *     its linked account, has a linked account, is decided once;
 *   - during review only the Route linked account may be recorded;
 *   - another tenant reads none of it.
 *
 * Fixtures are written by the superuser; everything under test runs as
 * ai_school_app, scoped to one tenant, the way the API runs.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_vportal_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db; // superuser: fixtures only
let app; // ai_school_app

const P = {}; // the platform
const S = {}; // a school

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
  for (const who of ['ops', 'reviewer', 'recorder', 'vendorUser']) P[who] = await user(P.id, who);
  S.id = (await db.query("INSERT INTO tenant (slug, name) VALUES ('vp-school', 'A school') RETURNING id")).rows[0].id;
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
    [tenantId, name, `${name.toLowerCase()}-${randomUUID().slice(0, 6)}@vp.example`],
  );
  return rows[0].id;
}

/** A transaction as ai_school_app in one tenant; committed, or rolled back on error. */
async function as(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const out = await fn(app);
    await app.query('COMMIT');
    return out;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

let n = 0;
async function vendor({ state = 'approved', route = true } = {}) {
  n += 1;
  const pan = `ABCDE${String(1000 + n).slice(-4)}F`;
  const id = await as(P.id, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO vendor (tenant_id, branch_id, display_name, legal_name, categories, gstin, pan,
                           bank_account_holder, bank_ifsc, bank_account_last4, route_account_id,
                           kyc_entered_by, kyc_entered_by_label)
       VALUES ($1, $2, $3, $3, '{uniforms}', $4, $5, $3, 'HDFC0001234', '4321', $6, $7, 'Vendor (vendor)')
       RETURNING id`,
      [P.id, P.branch, `Vendor ${n}`, `29${pan}1Z5`, pan, route ? `acc_VPortal${String(n).padStart(4, '0')}` : null, P.vendorUser],
    );
    return rows[0].id;
  });
  const path = { draft: [], submitted: ['submitted'], under_review: ['submitted', 'under_review'], approved: ['submitted', 'under_review', 'approved'] }[state];
  for (const to of path) await move(id, to);
  return id;
}

function move(id, to, by = P.reviewer) {
  return as(P.id, (c) =>
    c.query(
      "UPDATE vendor SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = 'Reviewer (platform)' WHERE id = $1",
      [id, to, by],
    ),
  );
}

async function proposal(vendorId, last4 = '9876') {
  return as(P.id, async (c) => {
    const { rows } = await c.query(
      `INSERT INTO vendor_bank_change (tenant_id, branch_id, vendor_id, bank_account_holder, bank_ifsc,
                                       bank_account_last4, proposed_by, proposed_by_label)
       VALUES ($1, $2, $3, 'New Holder', 'ICIC0004321', $4, $5, 'Vendor (vendor)') RETURNING id`,
      [P.id, P.branch, vendorId, last4, P.vendorUser],
    );
    return rows[0].id;
  });
}

const record = (id, account, by = P.recorder) =>
  as(P.id, (c) =>
    c.query(
      "UPDATE vendor_bank_change SET route_account_id = $2, route_recorded_by = $3, route_recorded_by_label = 'Recorder' WHERE id = $1",
      [id, account, by],
    ),
  );

/** Approves the change and applies it, in one transaction, as the API does. */
const approveAndApply = (vendorId, changeId, account, by = P.ops) =>
  as(P.id, async (c) => {
    await c.query(
      "UPDATE vendor_bank_change SET state = 'approved', decided_by = $2, decided_by_label = 'Ops', decided_at = now() WHERE id = $1",
      [changeId, by],
    );
    await c.query(
      `UPDATE vendor SET bank_account_holder = 'New Holder', bank_ifsc = 'ICIC0004321', bank_account_last4 = '9876',
              route_account_id = $2 WHERE id = $1`,
      [vendorId, account],
    );
  });

test('an approved vendor’s bank does not change by a plain UPDATE', async () => {
  const v = await vendor();
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor SET bank_account_last4 = '0000', route_account_id = 'acc_Elsewhere01' WHERE id = $1", [v])),
    /change only in draft; this one is approved/,
  );
});

test('a bank change applied without a second approver is refused, by the database', async () => {
  const v = await vendor();
  const change = await proposal(v);
  await record(change, 'acc_NewBank0001');
  // Approved by the vendor user who proposed it: the CHECK refuses it.
  await assert.rejects(approveAndApply(v, change, 'acc_NewBank0001', P.vendorUser), /vendor_bank_change_not_self_approved/);
  // Approved by the operator who recorded the linked account: refused too.
  await assert.rejects(approveAndApply(v, change, 'acc_NewBank0001', P.recorder), /vendor_bank_change_not_approved_by_recorder/);
  // Pending, not approved: the vendor's row will not take the new bank.
  await assert.rejects(
    as(P.id, (c) =>
      c.query(
        "UPDATE vendor SET bank_account_holder = 'New Holder', bank_ifsc = 'ICIC0004321', bank_account_last4 = '9876', route_account_id = 'acc_NewBank0001' WHERE id = $1",
        [v],
      ),
    ),
    /change only in draft/,
  );
  const { rows } = await db.query('SELECT route_account_id, bank_account_last4 FROM vendor WHERE id = $1', [v]);
  assert.equal(rows[0].bank_account_last4, '4321', 'still paid into the old account');

  // A third person approves, and the vendor's row takes exactly what was approved.
  await approveAndApply(v, change, 'acc_NewBank0001');
  const after = await db.query('SELECT route_account_id, bank_account_last4, kyc_state FROM vendor WHERE id = $1', [v]);
  assert.deepEqual(after.rows[0], { route_account_id: 'acc_NewBank0001', bank_account_last4: '9876', kyc_state: 'approved' });
});

test('an approved change applies only what it approved, and only in its own transaction', async () => {
  const v = await vendor();
  const change = await proposal(v);
  await record(change, 'acc_NewBank0002');
  // Approved, but the vendor is pointed at another account than the one approved.
  await assert.rejects(approveAndApply(v, change, 'acc_Smuggled0001'), /change only in draft/);
  await approveAndApply(v, change, 'acc_NewBank0002');
  // A later transaction cannot reuse the approval to move the account again.
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor SET route_account_id = 'acc_Smuggled0002' WHERE id = $1", [v])),
    /change only in draft/,
  );
});

test('a bank change needs a linked account, is decided once, one pending per vendor, and never rewritten', async () => {
  const v = await vendor();
  const change = await proposal(v);
  await assert.rejects(
    as(P.id, (c) =>
      c.query("UPDATE vendor_bank_change SET state = 'approved', decided_by = $2, decided_by_label = 'Ops', decided_at = now() WHERE id = $1", [change, P.ops]),
    ),
    /vendor_bank_change_approved_with_account/,
  );
  await assert.rejects(proposal(v, '1111'), /vendor_bank_change_one_pending/);
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor_bank_change SET bank_account_last4 = '0000' WHERE id = $1", [change])),
    /cannot be rewritten/,
  );
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor_bank_change SET state = 'rejected', decided_by = $2, decided_by_label = 'Ops', decided_at = now() WHERE id = $1", [change, P.ops])),
    /vendor_bank_change_reason_when_rejected/,
  );
  await as(P.id, (c) =>
    c.query(
      "UPDATE vendor_bank_change SET state = 'rejected', decided_by = $2, decided_by_label = 'Ops', decided_at = now(), reason = 'Name does not match' WHERE id = $1",
      [change, P.ops],
    ),
  );
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor_bank_change SET state = 'pending', decided_at = NULL WHERE id = $1", [change])),
    /already rejected/,
  );
  await assert.rejects(
    as(P.id, (c) => c.query('DELETE FROM vendor_bank_change WHERE id = $1', [change])),
    /permission denied/,
  );
});

test('during review only the linked account is recorded, and its recorder cannot then approve', async () => {
  const v = await vendor({ state: 'under_review', route: false });
  await assert.rejects(
    as(P.id, (c) => c.query("UPDATE vendor SET bank_ifsc = 'ICIC0004321' WHERE id = $1", [v])),
    /change only in draft; this one is under_review/,
  );
  await as(P.id, (c) =>
    c.query(
      "UPDATE vendor SET route_account_id = 'acc_Reviewed0001', kyc_entered_by = $2, kyc_entered_by_label = 'Recorder' WHERE id = $1",
      [v, P.recorder],
    ),
  );
  await assert.rejects(move(v, 'approved', P.recorder), /vendor_approved_by_another/);
  await move(v, 'approved', P.reviewer);
  const { rows } = await db.query('SELECT kyc_state, route_account_id FROM vendor WHERE id = $1', [v]);
  assert.deepEqual(rows[0], { kyc_state: 'approved', route_account_id: 'acc_Reviewed0001' });
});

test('a school reads none of the platform’s bank changes: zero rows, not an error', async () => {
  const v = await vendor();
  await proposal(v);
  const { rows } = await as(S.id, (c) => c.query('SELECT * FROM vendor_bank_change'));
  assert.deepEqual(rows, []);
  await assert.rejects(
    as(S.id, (c) =>
      c.query(
        `INSERT INTO vendor_bank_change (tenant_id, branch_id, vendor_id, bank_account_holder, bank_ifsc,
                                         bank_account_last4, proposed_by, proposed_by_label)
         VALUES ($1, $2, $3, 'X', 'ICIC0004321', '1234', $4, 'X')`,
        [P.id, P.branch, v, P.vendorUser],
      ),
    ),
    // Whichever refuses first - the tenant-kind trigger or the policy - nothing is written.
    /row-level security|rows belong in a tenant of kind platform/,
  );
  assert.equal((await db.query('SELECT count(*)::int AS n FROM vendor_bank_change WHERE vendor_id = $1', [v])).rows[0].n, 1);
});
