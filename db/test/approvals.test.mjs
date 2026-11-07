import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Approval requests.
 *
 * Two claims worth a real database. A decision is made once - a second one
 * is refused, and so is quietly rewriting who made the first. And a request
 * cannot name a module nobody can hold, because a request nobody can be
 * authorised to decide sits in the queue forever and the queue looks
 * exactly the same either way.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_appr_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
    `appr-${stamp}`,
  ]);
  return { tenant: t.rows[0].id };
}

const raise = (s, over = {}) =>
  db.query(
    `INSERT INTO approval_request
       (tenant_id, entity_type, entity_id, module, summary, amount_paise, requested_by_label)
     VALUES ($1, $2, $3, $4, $5, $6, 'Clerk') RETURNING id`,
    [
      s.tenant,
      over.entityType ?? 'invoice_concession',
      over.entityId ?? randomUUID(),
      over.module ?? 'invoicing_payments',
      over.summary ?? 'Waive tuition for one term',
      // ?? would swallow the null a caller means to send.
      'amountPaise' in over ? over.amountPaise : 2500000,
    ],
  );

const decide = (id, status, note = 'Approved by the head') =>
  db.query(
    `UPDATE approval_request
        SET status = $2, decided_at = now(), decided_by_label = 'Head', decision_note = $3
      WHERE id = $1`,
    [id, status, note],
  );

// ------------------------------------------------------------- the queue

test('a request waits, with what it is about and how much turns on it', async () => {
  const s = await school();
  const { rows } = await raise(s);

  const got = await db.query(
    'SELECT status, module, amount_paise, decided_at FROM approval_request WHERE id = $1',
    [rows[0].id],
  );
  assert.equal(got.rows[0].status, 'pending');
  assert.equal(got.rows[0].module, 'invoicing_payments');
  assert.equal(Number(got.rows[0].amount_paise), 2500000);
  assert.equal(got.rows[0].decided_at, null);
});

test('most approvals are not about money, and null says so', async () => {
  // Zero would be a lie about a request that has no amount - a role change
  // is not a nil-value payment.
  const s = await school();
  const { rows } = await raise(s, { module: 'roles_audit', amountPaise: null });
  const got = await db.query('SELECT amount_paise FROM approval_request WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].amount_paise, null);
});

test('a module nobody can hold is refused', async () => {
  /*
   * The module is what ties this to permissions: A on that module is who
   * may decide it. A request naming something that is not a module is a
   * request nobody can be authorised for, and it would sit in the queue
   * forever looking exactly like one that was merely unpopular.
   */
  const s = await school();
  await assert.rejects(
    raise(s, { module: 'finance_department' }),
    /approval_request_module_known/,
  );
});

// ---------------------------------------------------------- the decision

test('a decision records who and when, both together', async () => {
  const s = await school();
  const { rows } = await raise(s);
  await decide(rows[0].id, 'approved');

  const got = await db.query(
    'SELECT status, decided_by_label, decided_at FROM approval_request WHERE id = $1',
    [rows[0].id],
  );
  assert.equal(got.rows[0].status, 'approved');
  assert.equal(got.rows[0].decided_by_label, 'Head');
  assert.ok(got.rows[0].decided_at);
});

test('a status without a time, or a time without a status, is refused', async () => {
  const s = await school();
  const { rows } = await raise(s);

  await assert.rejects(
    db.query("UPDATE approval_request SET status = 'approved' WHERE id = $1", [rows[0].id]),
    /approval_request_decided_together/,
  );
  await assert.rejects(
    db.query('UPDATE approval_request SET decided_at = now() WHERE id = $1', [rows[0].id]),
    /approval_request_decided_together/,
  );
});

test('a decided request cannot be decided again', async () => {
  /*
   * Not because reversing one is unthinkable - it is ordinary - but
   * because a reversal is a new decision with its own author and its own
   * reason, and overwriting the first loses the person who made it.
   */
  const s = await school();
  const { rows } = await raise(s);
  await decide(rows[0].id, 'approved');

  await assert.rejects(decide(rows[0].id, 'rejected'), /already approved/);
});

test('and the author of a decision cannot be quietly rewritten', async () => {
  const s = await school();
  const { rows } = await raise(s);
  await decide(rows[0].id, 'rejected');

  await assert.rejects(
    db.query("UPDATE approval_request SET decided_by_label = 'Somebody Else' WHERE id = $1", [
      rows[0].id,
    ]),
    /author of a decision cannot be changed/,
  );
});

test('the note on a decided request may still be corrected', async () => {
  // The decision and its author are fixed; a typo in the reason is not a
  // rewriting of history.
  const s = await school();
  const { rows } = await raise(s);
  await decide(rows[0].id, 'approved');

  await db.query("UPDATE approval_request SET decision_note = 'Approved, minuted' WHERE id = $1", [
    rows[0].id,
  ]);
  const got = await db.query('SELECT decision_note FROM approval_request WHERE id = $1', [
    rows[0].id,
  ]);
  assert.equal(got.rows[0].decision_note, 'Approved, minuted');
});

test('changing your mind is a new request pointing at the old one', async () => {
  const s = await school();
  const first = await raise(s);
  await decide(first.rows[0].id, 'rejected');

  const { rows } = await db.query(
    `INSERT INTO approval_request
       (tenant_id, entity_type, entity_id, module, summary, supersedes_id)
     VALUES ($1, 'invoice_concession', $2, 'invoicing_payments', 'Waive it after all', $3)
     RETURNING id`,
    [s.tenant, randomUUID(), first.rows[0].id],
  );

  // Both reasons and both authors survive, which is what an auditor is
  // actually asking for when they ask why something changed.
  const chain = await db.query(
    'SELECT count(*)::int AS c FROM approval_request WHERE tenant_id = $1',
    [s.tenant],
  );
  assert.equal(chain.rows[0].c, 2);
  assert.ok(rows[0].id);
});

test('withdrawing is a status, not a delete', async () => {
  const s = await school();
  const { rows } = await raise(s);
  await db.query("UPDATE approval_request SET status = 'withdrawn' WHERE id = $1", [rows[0].id]);

  const got = await db.query('SELECT status FROM approval_request WHERE id = $1', [rows[0].id]);
  // The row stays, saying somebody asked and then thought better of it.
  assert.equal(got.rows[0].status, 'withdrawn');
});

test('the application cannot delete a request at all', async () => {
  const s = await school();
  const { rows } = await raise(s);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
    await assert.rejects(
      app.query('DELETE FROM approval_request WHERE id = $1', [rows[0].id]),
      /permission denied/,
    );
  } finally {
    await app.query('ROLLBACK');
  }
});

// -------------------------------------------------------------------- RLS

test('a school sees its own queue and no other', async () => {
  const mine = await school();
  const theirs = await school();
  const a = await raise(mine);
  await raise(theirs);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
    const { rows } = await app.query('SELECT id, tenant_id FROM approval_request');
    assert.ok(rows.some((r) => r.id === a.rows[0].id), 'a school cannot see its own queue');
    assert.ok(rows.every((r) => r.tenant_id === mine.tenant), "another school's queue is visible");
  } finally {
    await app.query('ROLLBACK');
  }
});
