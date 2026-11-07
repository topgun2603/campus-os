import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The supplier's GSTIN and the place of supply (0054, S3-API-19).
 *
 * What the database refuses, whichever path wrote the row: a GSTIN that is
 * not one, a registration that claims a state its GSTIN is not from, a taxable
 * invoice issued without the particulars, and an issued invoice's particulars
 * being edited afterwards.
 *
 * Fixtures are synthetic: a made-up trust's PAN (AAATG0001A) with the check
 * character the standard checksum calls for. The one real-looking GSTIN,
 * 27AAPFU0939F1ZV, is the example that circulates in published GST guidance;
 * it is used only to show the checksum agrees with the world's.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const TN = '33AAATG0001A1ZZ'; // Tamil Nadu
const KA = '29AAATG0001A1ZO'; // Karnataka, the same PAN registered there
const TN_SECOND = '33AAATG0001A2ZY'; // a second registration in Tamil Nadu

const dbName = `ai_school_gstin_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const u = new URL(ADMIN);
  u.pathname = `/${dbName}`;
  await migrate({ databaseUrl: u.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: u.toString() });
  await db.connect();
});

test.after(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;

/** A school with one campus, both series for this year, and a child to bill. */
async function school({ gstin = null, state = null } = {}) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const tenant = (
    await db.query('INSERT INTO tenant (slug, name, gstin, state_code) VALUES ($1, $1, $2, $3) RETURNING id', [
      `gstin-${stamp}`,
      gstin,
      state,
    ])
  ).rows[0].id;
  const branch = (
    await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [
      tenant,
    ])
  ).rows[0].id;
  const student = (
    await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, $3, 'Aarav Sharma', 'enrolled') RETURNING id`,
      [tenant, branch, `A-${stamp}`],
    )
  ).rows[0].id;
  const series = async (supply, prefix) =>
    (
      await db.query(
        `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
         VALUES ($1, $2, $3, '2026-27', $4) RETURNING id`,
        [tenant, branch, supply, prefix],
      )
    ).rows[0].id;
  return {
    tenant,
    branch,
    student,
    exempt: await series('exempt', 'EX'),
    taxable: await series('taxable', 'TX'),
  };
}

let instalment = 0;

/** A fee invoice numbered from a series, in the status asked for. */
async function invoice(s, series, status = 'draft', extra = {}) {
  instalment += 1;
  const { rows: next } = await db.query('SELECT * FROM invoice_next_number($1)', [series]);
  const { rows } = await db.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on,
        series_id, serial, status, tax_paise, place_of_supply)
     VALUES ($1, $2, $3, $4, '2026-27', $5, current_date, $6, $7, $8, $9, $10)
     RETURNING id, supplier_gstin, place_of_supply`,
    [
      s.tenant,
      s.branch,
      s.student,
      next[0].number,
      instalment,
      series,
      next[0].serial,
      status,
      extra.tax ?? 0,
      extra.placeOfSupply ?? null,
    ],
  );
  return rows[0];
}

const one = async (sql, params) => (await db.query(sql, params)).rows[0];

// ------------------------------------------------------------- the GSTIN

test('the checksum agrees with a published GSTIN and with our synthetic ones', async () => {
  for (const gstin of ['27AAPFU0939F1ZV', TN, KA, TN_SECOND]) {
    const row = await one('SELECT gstin_is_valid($1) AS ok, gstin_check_character($1) AS c', [gstin]);
    assert.equal(row.ok, true, gstin);
    assert.equal(row.c, gstin.at(-1), gstin);
  }
});

test('one mistyped character anywhere is caught', async () => {
  // Every substitution, at every position: the check character exists to
  // catch exactly this, and a format check alone would pass most of them.
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE gstin_is_valid(v)) AS passed, count(*) AS tried
       FROM (
         SELECT overlay($1 placing c from p for 1) AS v
           FROM generate_series(1, 15) AS p,
                regexp_split_to_table('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', '') AS c
          WHERE substr($1, p, 1) <> c
       ) AS typos`,
    [TN],
  );
  assert.equal(Number(rows[0].tried), 15 * 35);
  assert.equal(Number(rows[0].passed), 0);
});

test('the shape is a GSTIN’s: case, state, the Z, and the length', async () => {
  for (const wrong of [
    TN.toLowerCase(),
    '25AAATG0001A1Z1', // Daman and Diu: merged into 26, no longer issued
    '99AAATG0001A1Z1', // the Centre is not a place a school is
    '33AAATG0001A1YZ', // the fourteenth character is Z
    '33AAATG0001A0ZZ', // the entity number starts at 1
    TN.slice(0, 14),
    `${TN}0`,
  ]) {
    assert.equal((await one('SELECT gstin_is_valid($1) AS ok', [wrong])).ok, false, wrong);
  }
});

// ---------------------------------------------- the school's, the campus's

test('a school cannot record a GSTIN that is not one, or that is another state’s', async () => {
  const s = await school();
  await assert.rejects(
    db.query("UPDATE tenant SET gstin = '33AAATG0001A1ZY', state_code = '33' WHERE id = $1", [s.tenant]),
    /tenant_gstin_valid/,
  );
  await assert.rejects(
    db.query("UPDATE tenant SET gstin = $2, state_code = '29' WHERE id = $1", [s.tenant, TN]),
    /tenant_gstin_in_its_state/,
  );
  // A GSTIN with no state is a GSTIN whose state nobody wrote down.
  await assert.rejects(
    db.query('UPDATE tenant SET gstin = $2 WHERE id = $1', [s.tenant, TN]),
    /tenant_gstin_in_its_state/,
  );
  await assert.rejects(
    db.query("UPDATE branch SET state_code = '25' WHERE id = $1", [s.branch]),
    /branch_state_code_known/,
  );
  await assert.rejects(
    db.query("UPDATE branch SET gstin = $2, state_code = '33' WHERE id = $1", [s.branch, KA]),
    /branch_gstin_in_its_state/,
  );
  await assert.rejects(
    db.query('UPDATE branch SET gstin = $2 WHERE id = $1', [s.branch, KA]),
    /branch_gstin_in_its_state/,
  );
});

test('a school’s GSTIN covers its campuses in its own state and no others', async () => {
  const s = await school({ gstin: TN, state: '33' });
  const annex = (
    await db.query(
      "INSERT INTO branch (tenant_id, code, name, state_code) VALUES ($1, 'ANNEX', 'Annex', '29') RETURNING id",
      [s.tenant],
    )
  ).rows[0].id;
  const second = (
    await db.query(
      `INSERT INTO branch (tenant_id, code, name, gstin, state_code)
       VALUES ($1, 'EAST', 'East', $2, '33') RETURNING id`,
      [s.tenant, TN_SECOND],
    )
  ).rows[0].id;
  const covering = (branch) => one('SELECT gstin, state_code FROM app_campus_gst($1)', [branch]);

  assert.deepEqual(await covering(s.branch), { gstin: TN, state_code: '33' });
  // Across the border, with no registration of its own: none.
  assert.deepEqual(await covering(annex), { gstin: null, state_code: '29' });
  // Registered separately in the same state: its own.
  assert.deepEqual(await covering(second), { gstin: TN_SECOND, state_code: '33' });

  await db.query("UPDATE branch SET gstin = $2 WHERE id = $1", [annex, KA]);
  assert.deepEqual(await covering(annex), { gstin: KA, state_code: '29' });
});

// ------------------------------------------------------ fee invoices

test('a taxable invoice is refused at issue without a GSTIN, and a draft is not', async () => {
  const s = await school({ state: '33' });
  await assert.rejects(invoice(s, s.taxable, 'issued'), /taxable invoice cannot be issued/);
  await assert.rejects(invoice(s, s.exempt, 'issued', { tax: 900 }), /taxable invoice cannot be issued/);

  // A draft has not been given to anybody, and a draft voided never will be.
  const draft = await invoice(s, s.taxable);
  await db.query("UPDATE invoice SET status = 'void', void_reason = 'Raised in error' WHERE id = $1", [
    draft.id,
  ]);
  // Issuing the draft is the moment it is refused.
  const another = await invoice(s, s.taxable);
  await assert.rejects(
    db.query("UPDATE invoice SET status = 'issued' WHERE id = $1", [another.id]),
    /taxable invoice cannot be issued/,
  );
});

test('an invoice issued by a registered school carries its GSTIN and state', async () => {
  const s = await school({ gstin: TN, state: '33' });
  const taxable = await invoice(s, s.taxable, 'issued');
  assert.equal(taxable.supplier_gstin, TN);
  assert.equal(taxable.place_of_supply, '33');

  // A draft takes them when it is issued, not when it is drafted.
  const draft = await invoice(s, s.taxable);
  assert.equal(draft.supplier_gstin, null);
  const issued = await one(
    "UPDATE invoice SET status = 'issued' WHERE id = $1 RETURNING supplier_gstin, place_of_supply",
    [draft.id],
  );
  assert.deepEqual(issued, { supplier_gstin: TN, place_of_supply: '33' });

  // A bill of supply from a registered school carries the GSTIN too.
  const exempt = await invoice(s, s.exempt, 'issued');
  assert.equal(exempt.supplier_gstin, TN);
});

test('an exempt invoice issues without a GSTIN, carrying the state when it is known', async () => {
  const unregistered = await school({ state: '33' });
  const exempt = await invoice(unregistered, unregistered.exempt, 'issued');
  assert.deepEqual(
    { supplier_gstin: exempt.supplier_gstin, place_of_supply: exempt.place_of_supply },
    { supplier_gstin: null, place_of_supply: '33' },
  );

  // A school that has recorded nothing still bills tuition.
  const nothing = await school();
  const bare = await invoice(nothing, nothing.exempt, 'issued');
  assert.equal(bare.place_of_supply, null);
});

test('an issued invoice’s particulars are fixed, and one issued before them is left alone', async () => {
  const s = await school({ state: '33' });
  const before = await invoice(s, s.exempt, 'issued');
  assert.equal(before.supplier_gstin, null);

  // The school registers afterwards. The invoice already issued is not
  // re-issued by its next status change, and is not rewritten.
  await db.query("UPDATE tenant SET gstin = $2, state_code = '33' WHERE id = $1", [s.tenant, TN]);
  const moved = await one(
    "UPDATE invoice SET status = 'part_paid' WHERE id = $1 RETURNING supplier_gstin",
    [before.id],
  );
  assert.equal(moved.supplier_gstin, null);

  await assert.rejects(
    db.query('UPDATE invoice SET supplier_gstin = $2 WHERE id = $1', [before.id, TN]),
    /are fixed/,
  );
  await assert.rejects(
    db.query("UPDATE invoice SET place_of_supply = '29' WHERE id = $1", [before.id]),
    /are fixed/,
  );
});

test('a place of supply has to be a state', async () => {
  const s = await school({ gstin: TN, state: '33' });
  await assert.rejects(
    invoice(s, s.taxable, 'issued', { placeOfSupply: '25' }),
    /invoice_place_of_supply_known/,
  );
  // An inter-state one that is a state goes in as given.
  const interState = await invoice(s, s.taxable, 'issued', { placeOfSupply: '29' });
  assert.deepEqual(
    { supplier_gstin: interState.supplier_gstin, place_of_supply: interState.place_of_supply },
    { supplier_gstin: TN, place_of_supply: '29' },
  );
});

// ------------------------------------------------------- course orders

/** A pending taxable course order, as one opened before 0054 would be. */
async function pendingOrder(s) {
  const user = (
    await db.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Maker', $2, 'active') RETURNING id",
      [s.tenant, `${randomUUID()}@example.test`],
    )
  ).rows[0].id;
  const course = (
    await db.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, status, published_at)
       VALUES ($1, $2, 'Masterclass', '2026-27', 'published', now()) RETURNING id`,
      [s.tenant, s.branch],
    )
  ).rows[0].id;
  const listing = (
    await db.query(
      `INSERT INTO course_listing
         (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac, creator_user_id,
          creator_share_bp)
       VALUES ($1, $2, $3, 9999, 1800, '999293', $4, 3333) RETURNING id`,
      [s.tenant, s.branch, course, user],
    )
  ).rows[0].id;
  return (
    await db.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, seats,
          unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
          creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key)
       VALUES ($1, $2, $3, $4, 'self', $5, 1, 9999, 9999, 1800, 1800, 11799, '999293',
               $5, 3333, 3332, 6667, $6)
       RETURNING id`,
      [s.tenant, s.branch, course, listing, user, randomUUID()],
    )
  ).rows[0].id;
}

/** What the capture does to an order: pays it and gives it its number. */
const pay = (s, id) =>
  db.query(
    `UPDATE course_order
        SET status = 'paid', split_state = 'held', paid_at = now(), series_id = $2,
            serial = 1, invoice_number = 'TX/2627/00001', invoiced_on = current_date
      WHERE id = $1
      RETURNING supplier_gstin, place_of_supply`,
    [id, s.taxable],
  );

test('a taxable course order is not numbered without a GSTIN', async () => {
  const s = await school({ state: '33' });
  const id = await pendingOrder(s);
  await assert.rejects(pay(s, id), /taxable invoice cannot be issued/);
  assert.equal((await one('SELECT status FROM course_order WHERE id = $1', [id])).status, 'pending');
});

test('an order opened before the school registered takes the particulars when it is numbered', async () => {
  const s = await school({ state: '33' });
  const id = await pendingOrder(s);
  await db.query("UPDATE tenant SET gstin = $2 WHERE id = $1", [s.tenant, TN]);

  const { rows } = await pay(s, id);
  assert.deepEqual(rows[0], { supplier_gstin: TN, place_of_supply: '33' });

  // Fixed from here: a refund is a credit against the invoice, not an edit.
  await assert.rejects(
    db.query("UPDATE course_order SET place_of_supply = '29' WHERE id = $1", [id]),
    /are fixed/,
  );
  await db.query(
    `UPDATE course_order
        SET status = 'refunded', split_state = 'reversed', refunded_at = now(),
            refund_reason = 'Changed their mind'
      WHERE id = $1`,
    [id],
  );
  const refunded = await one('SELECT status, supplier_gstin FROM course_order WHERE id = $1', [id]);
  assert.deepEqual(refunded, { status: 'refunded', supplier_gstin: TN });
});

test('an order’s own particulars, taken when it was opened, are the ones it is issued with', async () => {
  const s = await school({ gstin: TN, state: '33' });
  const id = await pendingOrder(s);
  await db.query("UPDATE course_order SET supplier_gstin = $2, place_of_supply = '29' WHERE id = $1", [
    id,
    TN,
  ]);
  const { rows } = await pay(s, id);
  assert.deepEqual(rows[0], { supplier_gstin: TN, place_of_supply: '29' });

  await assert.rejects(
    db.query("UPDATE course_order SET supplier_gstin = '33AAATG0001A1ZY' WHERE id = $1", [id]),
    /course_order_supplier_gstin_valid|are fixed/,
  );
});
