import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-API-40: what the parent's fees screen reads must not count bills that
 * are already settled.
 *
 * Found on a real phone: a family with one paid and one unpaid bill was told
 * it had two invoices behind. The money was right (a paid bill owes nothing)
 * but the count came from every non-void invoice. Paid and void bills are
 * neither counted nor summed, and another school's bills never appear.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_fin_paid_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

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

  await buildSchool('paid-a', 'a');
  await buildSchool('paid-b', 'b');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.a = await signIn('paid-a', 'principal@a.example');
  token.b = await signIn('paid-b', 'principal@b.example');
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

const get = async (path, who) => {
  const response = await fetch(`${base}/v1/finance/${path}`, {
    headers: { authorization: `Bearer ${token[who]}` },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function buildSchool(slug, tag) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  const u = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'principal', $2, 'active') RETURNING id`,
    [tenantId, `principal@${tag}.example`],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'principal') RETURNING id",
    [tenantId],
  );
  for (const [module, level] of [
    ['student_records', 'W'],
    ['invoicing_payments', 'A'],
  ]) {
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, r.rows[0].id, module, level],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u.rows[0].id, r.rows[0].id],
  );

  const s = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', $3, 'enrolled') RETURNING id`,
    [tenantId, branchId, `Child ${tag}`],
  );
  const head = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [tenantId],
  );

  let n = 0;
  const invoice = async (amount, paid, status = 'issued') => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no,
          due_on, status, void_reason)
       VALUES ($1, $2, $3, $4, $5, $6, current_date - 10, $7, $8) RETURNING id`,
      [
        tenantId,
        branchId,
        s.rows[0].id,
        `INV-${tag}-${n}`,
        YEAR,
        n,
        status,
        status === 'void' ? 'raised in error' : null,
      ],
    );
    await owner.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Tuition', $4)`,
      [tenantId, rows[0].id, head.rows[0].id, amount],
    );
    if (paid > 0) {
      await owner.query(
        `INSERT INTO payment
           (tenant_id, branch_id, invoice_id, amount_paise, method, status, escrow_state,
            provider, provider_ref, paid_at, settled_at, idempotency_key)
         VALUES ($1, $2, $3, $4, 'upi', 'succeeded', 'settled', 'acme-pay', $5, now(), now(), $6)`,
        [tenantId, branchId, rows[0].id, paid, randomUUID(), randomUUID()],
      );
    }
  };

  // One paid in full, one part paid, one untouched, one void.
  await invoice(1000000, 1000000);
  await invoice(2000000, 500000);
  await invoice(300000, 0);
  await invoice(77000000, 0, 'void');
  id[tag] = { tenantId };
}

test('fixture: the paid invoice really is marked paid', async () => {
  const { rows } = await owner.query(
    "SELECT status, net_paise, paid_paise FROM invoice WHERE number = 'INV-a-1'",
  );
  assert.equal(rows[0].status, 'paid');
  assert.equal(Number(rows[0].paid_paise), Number(rows[0].net_paise));
});

test('a paid bill is not counted among the invoices still owed', async () => {
  const { status, body } = await get('outstanding', 'a');
  assert.equal(status, 200);
  assert.equal(body.items.length, 1);
  // Part paid and untouched; the paid and the void bill are left out.
  assert.equal(body.items[0].invoices, 2);
  assert.equal(body.items[0].outstanding.paise, 1500000 + 300000);
  assert.equal(body.totalOutstanding.paise, 1800000);
});

test('a family with only paid and void bills is not listed at all', async () => {
  await owner.query(
    `UPDATE invoice SET status = 'void', void_reason = 'test'
      WHERE number IN ('INV-b-2', 'INV-b-3') AND tenant_id = $1`,
    [id.b.tenantId],
  );
  const { body } = await get('outstanding', 'b');
  assert.equal(body.total, 0);
  assert.deepEqual(body.items, []);
  assert.equal(body.totalOutstanding.paise, 0);
});

test('another school’s bills never appear', async () => {
  const mine = await get('outstanding', 'a');
  assert.ok(!JSON.stringify(mine.body).includes('Child b'));
  const theirs = await get('outstanding', 'b');
  assert.ok(!JSON.stringify(theirs.body).includes('Child a'));
});
