import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The discounts a school offers, as opposed to the ones it has given.
 *
 * Two rules carry the weight. A scheme reduces a bill by a percentage
 * or by an amount and never both, because a row with neither is a
 * discount of nothing that somebody saved from a half-filled form. And
 * a scheme anybody has actually been given cannot be deleted, because
 * the grant points back at it and the question it answers is "why was
 * this child given four thousand rupees".
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_scheme_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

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
  appUrl.username = 'campus_os_app';
  appUrl.password = 'campus_os_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `sch-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const b = await db.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenant],
  );
  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
    [tenant, b.rows[0].id, `ADM-${stamp}`],
  );
  const h = await db.query(
    `INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'transport', 'Transport') RETURNING id`,
    [tenant],
  );
  const i = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [tenant, b.rows[0].id, s.rows[0].id, `INV-${stamp}`],
  );

  /*
   * A real bill behind the invoice.
   *
   * `invoice_concession_within_gross` refuses a waiver larger than the
   * invoice, and an invoice with no lines is an invoice for nothing -
   * so without this every grant below fails for a reason that has
   * nothing to do with what is being tested.
   */
  await db.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Transport', 2500000)`,
    [tenant, i.rows[0].id, h.rows[0].id],
  );

  return { tenant, branch: b.rows[0].id, head: h.rows[0].id, invoice: i.rows[0].id, stamp };
}

const scheme = (s, over = {}) =>
  db.query(
    `INSERT INTO fee_concession_scheme
       (tenant_id, name, kind, description, percent, amount_paise, fee_head_id, active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      s.tenant,
      over.name ?? 'Sibling discount',
      over.kind ?? 'sibling',
      over.description ?? null,
      'percent' in over ? over.percent : 10,
      'amountPaise' in over ? over.amountPaise : null,
      'headId' in over ? over.headId : null,
      over.active ?? true,
    ],
  );

const granted = (s, schemeId, over = {}) =>
  db.query(
    `INSERT INTO invoice_concession
       (tenant_id, invoice_id, fee_head_id, kind, amount_paise, reason, granted_by_label, scheme_id)
     VALUES ($1, $2, NULL, $3, $4, $5, 'A Principal', $6) RETURNING id`,
    [
      s.tenant,
      s.invoice,
      over.kind ?? 'sibling',
      over.amountPaise ?? 400000,
      over.reason ?? 'Second child at the school.',
      schemeId,
    ],
  );

test('a scheme is a name, a kind, and one way of reducing a bill', async () => {
  const s = await school();
  const { rows } = await scheme(s, { name: 'Sibling discount', percent: 10 });
  const got = await db.query(
    'SELECT name, kind, percent, amount_paise, active FROM fee_concession_scheme WHERE id = $1',
    [rows[0].id],
  );
  assert.equal(got.rows[0].name, 'Sibling discount');
  assert.equal(Number(got.rows[0].percent), 10);
  assert.equal(got.rows[0].amount_paise, null);
  assert.equal(got.rows[0].active, true);
});

test('a percentage or an amount, and never both', async () => {
  /*
   * Two columns rather than one and a flag, so the constraint can say
   * the rule outright rather than the service remembering it.
   */
  const s = await school();
  await assert.rejects(
    scheme(s, { name: 'Both', percent: 10, amountPaise: 400000 }),
    /fee_concession_scheme_one_measure/,
  );
});

test('and never neither, which is a discount of nothing', async () => {
  // The shape somebody creates by saving a half-filled form, and then
  // cannot see the problem with on screen.
  const s = await school();
  await assert.rejects(
    scheme(s, { name: 'Empty', percent: null, amountPaise: null }),
    /fee_concession_scheme_one_measure/,
  );
});

test('a percentage is a percentage', async () => {
  const s = await school();
  await assert.rejects(scheme(s, { name: 'Too much', percent: 140 }), /percent_sane/);
  await assert.rejects(scheme(s, { name: 'None of it', percent: 0 }), /percent_sane/);
});

test('one scheme of a given name per school, and two schools may share a name', async () => {
  const mine = await school();
  const theirs = await school();
  await scheme(mine, { name: 'Sibling discount' });
  await assert.rejects(scheme(mine, { name: 'Sibling discount' }), /name_unique/);
  await scheme(theirs, { name: 'Sibling discount' });
});

test('a scheme may come off one head rather than the whole bill', async () => {
  // A transport discount that silently applied to tuition would be
  // found by a parent before it was found by us.
  const s = await school();
  const { rows } = await scheme(s, { name: 'Bus concession', headId: s.head });
  const got = await db.query('SELECT fee_head_id FROM fee_concession_scheme WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].fee_head_id, s.head);
});

test('a waiver can name the offer it came from', async () => {
  const s = await school();
  const { rows } = await scheme(s, { name: 'Merit scholarship', percent: 25 });
  await granted(s, rows[0].id);

  const got = await db.query(
    `SELECT c.amount_paise, f.name AS scheme
       FROM invoice_concession c JOIN fee_concession_scheme f ON f.id = c.scheme_id
      WHERE c.tenant_id = $1`,
    [s.tenant],
  );
  assert.equal(got.rows[0].scheme, 'Merit scholarship');
});

test('and can still be given without one', async () => {
  /*
   * A family in trouble in March. If a scheme were required, somebody
   * would invent one called "Other" to get past the form, and the
   * catalogue would stop meaning anything.
   */
  const s = await school();
  const { rows } = await granted(s, null, { kind: 'hardship', reason: 'Father lost his job.' });
  const got = await db.query('SELECT scheme_id, reason FROM invoice_concession WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].scheme_id, null);
  assert.match(got.rows[0].reason, /lost his job/);
});

test('a scheme nobody has been given can be deleted', async () => {
  // A draft somebody typed wrong. Keeping it forever helps nobody.
  const s = await school();
  const { rows } = await scheme(s, { name: 'Typed by mistake' });
  await db.query('DELETE FROM fee_concession_scheme WHERE id = $1', [rows[0].id]);
  const left = await db.query('SELECT count(*)::int AS n FROM fee_concession_scheme WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(left.rows[0].n, 0);
});

test('one that has been given cannot be, and is retired instead', async () => {
  /*
   * The grant points back at it, and "why was this child given four
   * thousand rupees" has to keep having an answer.
   */
  const s = await school();
  const { rows } = await scheme(s, { name: 'Staff ward' });
  await granted(s, rows[0].id);

  await assert.rejects(
    db.query('DELETE FROM fee_concession_scheme WHERE id = $1', [rows[0].id]),
    /invoice_concession_scheme_fk/,
  );

  await db.query('UPDATE fee_concession_scheme SET active = false WHERE id = $1', [rows[0].id]);
  const got = await db.query('SELECT active, name FROM fee_concession_scheme WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].active, false);
  assert.equal(got.rows[0].name, 'Staff ward', 'and it still explains the waiver');
});

test('a school sees its own schemes and no other', async () => {
  const mine = await school();
  const theirs = await school();
  await scheme(mine, { name: 'Mine' });
  await scheme(theirs, { name: 'Theirs' });

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
  const { rows } = await app.query('SELECT name FROM fee_concession_scheme');
  await app.query('ROLLBACK');

  assert.deepEqual(
    rows.map((r) => r.name),
    ['Mine'],
  );
});
