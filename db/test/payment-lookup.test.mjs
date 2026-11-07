import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Finding a payment before there is a tenant.
 *
 * The second and only other hole in "every statement declares its
 * tenant", and holes in that rule are the ones worth testing hardest. A
 * payment webhook arrives with no token and no school, so the tenant
 * cannot be known until the payment is found and the payment cannot be
 * read until the tenant is known.
 *
 * What this has to be is narrow: an opaque reference in, two ids out,
 * and nothing else reachable through it.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_paylookup_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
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
async function school(ref) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `pay-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, 'MAIN'],
  );
  const branch = b.rows[0].id;

  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
    [tenant, branch, `ADM-${stamp}`],
  );

  const i = await db.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
    [tenant, branch, s.rows[0].id, `INV-${stamp}`],
  );

  const p = await db.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, provider_ref,
        idempotency_key, transfer_account_ref)
     VALUES ($1, $2, $3, 100000, 'upi', 'pending', 'razorpay', $4, $5, $6) RETURNING id`,
    [tenant, branch, i.rows[0].id, ref, `k-${stamp}`, `acc_${stamp}`],
  );

  return { tenant, payment: p.rows[0].id };
}

test('an order reference finds its payment and its school', async () => {
  const mine = await school('order_findsme');
  const { rows } = await app.query("SELECT * FROM app_resolve_payment('razorpay', 'order_findsme')");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, mine.payment);
  assert.equal(rows[0].tenant_id, mine.tenant);
});

test('it answers without a tenant context, which is the whole point', async () => {
  /*
   * No `app.tenant_id` is set here and none can be: a webhook arrives
   * with no session. Every other read of `payment` returns nothing in
   * this state, which is what makes this function necessary and what
   * makes it worth keeping narrow.
   */
  await school('order_nocontext');

  const direct = await app.query("SELECT id FROM payment WHERE provider_ref = 'order_nocontext'");
  assert.equal(direct.rows.length, 0, 'row level security let a payment be read with no tenant');

  const viaFunction = await app.query(
    "SELECT * FROM app_resolve_payment('razorpay', 'order_nocontext')",
  );
  assert.equal(viaFunction.rows.length, 1);
});

test('it returns two ids and nothing else', async () => {
  // Not the amount, not the invoice, not the student. Somebody holding
  // an order id learns which row and which school, and no more.
  await school('order_narrow');
  const { fields } = await app.query("SELECT * FROM app_resolve_payment('razorpay', 'order_narrow')");
  assert.deepEqual(
    fields.map((f) => f.name).sort(),
    ['id', 'tenant_id'],
  );
});

test('a reference nobody issued finds nothing', async () => {
  const { rows } = await app.query("SELECT * FROM app_resolve_payment('razorpay', 'order_nope')");
  assert.equal(rows.length, 0);
});

test('the provider is part of the key, so two aggregators cannot collide', async () => {
  // The reference is unique per provider, not globally. Asking the
  // wrong provider for a real reference must not find it.
  await school('order_shared');
  const { rows } = await app.query("SELECT * FROM app_resolve_payment('someoneelse', 'order_shared')");
  assert.equal(rows.length, 0);
});

test('two schools with payments do not see each other through it', async () => {
  const a = await school('order_schoolA');
  const b = await school('order_schoolB');

  const forA = await app.query("SELECT * FROM app_resolve_payment('razorpay', 'order_schoolA')");
  assert.equal(forA.rows[0].tenant_id, a.tenant);
  assert.notEqual(forA.rows[0].tenant_id, b.tenant);
  // One reference, one row. The function cannot be used to enumerate.
  assert.equal(forA.rows.length, 1);
});

test('the application may execute it and the world may not', async () => {
  const { rows } = await db.query(
    `SELECT has_function_privilege('ai_school_app', 'app_resolve_payment(text, text)', 'EXECUTE') AS app,
            has_function_privilege('public', 'app_resolve_payment(text, text)', 'EXECUTE') AS everyone`,
  );
  assert.equal(rows[0].app, true);
  assert.equal(rows[0].everyone, false, 'PUBLIC can execute the lookup');
});

test('it runs as its owner with a fixed search_path', async () => {
  /*
   * SECURITY DEFINER without a pinned search_path is the classic
   * privilege escalation: a caller who can create objects shadows
   * `payment` and has the function read their table as the owner.
   */
  const { rows } = await db.query(
    `SELECT prosecdef, proconfig FROM pg_proc WHERE proname = 'app_resolve_payment'`,
  );
  assert.equal(rows[0].prosecdef, true, 'the function is not SECURITY DEFINER');
  assert.ok(
    (rows[0].proconfig ?? []).some((c) => c.startsWith('search_path=')),
    'the function has no pinned search_path',
  );
});
