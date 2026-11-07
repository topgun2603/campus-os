import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0180: only adults sign up (ADR-0020 section 4, as amended by META-73).
 *
 * 0164 and 0165 built an under-18 self sign-up; 0180 takes it back out. One
 * database is stopped before 0180 and given what that flow left behind - an
 * adult, a learner waiting for a parent, and a learner whose parent approved -
 * and is then migrated, to show the children's accounts and phones go, the
 * adult is untouched, and the evidence of the parent's yes is kept and frozen.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0180';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_nominor_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const urlFor = (user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  if (user) {
    url.username = user;
    url.password = 'campus_os_dev';
  }
  return url.toString();
};

let db;
let app;
let before;
const id = {};

const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;
const count = async (sql, params) => Number((await db.query(sql, params)).rows[0].count);

async function grant(userId, key) {
  await db.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id)
     SELECT $1, $2, id FROM role WHERE tenant_id = $1 AND key = $3`,
    [id.open, userId, key],
  );
}

async function request(userId, firstName, learnerPhone, status) {
  return one(
    `INSERT INTO open_minor_consent_request
       (tenant_id, branch_id, learner_user_id, first_name, birth_year, learner_phone,
        parent_phone, token_hash, status, expires_at)
     VALUES ($1, $2, $3, $4, 2011, $5, '+919812345678', $6, $7, now() + interval '7 days')
     RETURNING id`,
    [id.open, id.branch, userId, firstName, learnerPhone, createHash('sha256').update(randomUUID()).digest('hex'), status],
  );
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  before = await mkdtemp(join(tmpdir(), 'campus-os-before-0180-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (file.endsWith('.sql') && file < THIS_ONE) await copyFile(join(MIGRATIONS, file), join(before, file));
  }
  await migrate({ databaseUrl: urlFor(), dir: before });

  db = new pg.Client({ connectionString: urlFor() });
  await db.connect();

  const open = await db.query(
    "SELECT t.id, b.id AS branch_id FROM tenant t JOIN branch b ON b.tenant_id = t.id WHERE t.kind = 'open'",
  );
  id.open = open.rows[0].id;
  id.branch = open.rows[0].branch_id;

  const user = (name, phone) =>
    one(
      `INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [id.open, name, phone],
    );

  id.adult = await user('Priya Sharma', '+919700000101');
  await grant(id.adult, 'open_adult');

  id.pending = await user('Aarav', '+919700000102');
  await grant(id.pending, 'open_minor_pending');
  id.pendingRequest = await request(id.pending, 'Aarav', '+919700000102', 'pending');
  await db.query(
    `INSERT INTO open_minor_consent_code (tenant_id, request_id, parent_phone, use, code_hash, expires_at)
     VALUES ($1, $2, '+919812345678', 'decide', $3, now() + interval '10 minutes')`,
    [id.open, id.pendingRequest, createHash('sha256').update('123456').digest('hex')],
  );

  id.approved = await user('Diya', '+919700000103');
  await grant(id.approved, 'open_minor');
  id.approvedRequest = await request(id.approved, 'Diya', '+919700000103', 'approved');
  const text = await one(
    "SELECT id FROM consent_text WHERE tenant_id = $1 AND purpose = 'minor_self_signup'",
    [id.open],
  );
  id.evidence = await one(
    `INSERT INTO open_minor_consent
       (tenant_id, branch_id, request_ref, learner_user_ref, learner_first_name, learner_birth_year,
        parent_phone, given_by_label, consent_text_id)
     VALUES ($1, $2, $3, $4, 'Diya', 2011, '+919812345678', 'Priya Sharma', $5) RETURNING id`,
    [id.open, id.branch, id.approvedRequest, id.approved, text],
  );

  await migrate({ databaseUrl: urlFor(), dir: MIGRATIONS });

  app = new pg.Client({ connectionString: urlFor('campus_os_app') });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('every account a child signed up with is deleted, with its grants and sessions', async () => {
  assert.equal(
    await count('SELECT count(*) FROM app_user WHERE id = ANY($1)', [[id.pending, id.approved]]),
    0,
  );
  assert.equal(
    await count('SELECT count(*) FROM role_grant WHERE user_id = ANY($1)', [[id.pending, id.approved]]),
    0,
  );
});

test('each deleted account leaves an audit stub that names no phone and no name', async () => {
  const { rows } = await db.query(
    `SELECT tenant_id, actor_kind, entity_id, summary, after::text AS after FROM audit_event
      WHERE action = 'open_minor_consent.purged' AND entity_id = ANY($1)`,
    [[id.pending, id.approved]],
  );
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.tenant_id, id.open);
    assert.equal(row.actor_kind, 'system');
    for (const secret of ['+9197', '+9198', 'Aarav', 'Diya', '2011']) {
      assert.ok(!row.summary.includes(secret) && !row.after.includes(secret), `stub leaks ${secret}`);
    }
  }
});

test('the adult is untouched and still holds open_adult', async () => {
  const { rows } = await db.query(
    `SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1`,
    [id.adult],
  );
  assert.deepEqual(rows.map((r) => r.key), ['open_adult']);
});

test('the minor presets and their cells are gone; the open modules and open_adult stay', async () => {
  assert.equal(
    await count("SELECT count(*) FROM role WHERE key IN ('open_minor', 'open_minor_pending')"),
    0,
  );
  const cells = await db.query(
    `SELECT p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE r.tenant_id = $1 AND r.key = 'open_adult' ORDER BY p.module`,
    [id.open],
  );
  // Named rather than counted: later items add open cells (open_reports in
  // S4-API-19, open_likes in S4-API-36), and a count only said one changed.
  const OPEN = ['open_careers', 'open_catalogue', 'open_discussion', 'open_family', 'open_likes', 'open_progress', 'open_purchases', 'open_reports'];
  assert.deepEqual(cells.rows.map((r) => r.module), OPEN);
  const modules = await db.query('SELECT modules_enabled FROM tenant WHERE id = $1', [id.open]);
  assert.deepEqual([...modules.rows[0].modules_enabled].sort(), OPEN);
});

test('the request and code tables, which held a child’s phone, are dropped', async () => {
  const { rows } = await db.query(
    `SELECT to_regclass('open_minor_consent_request') AS request,
            to_regclass('open_minor_consent_code') AS code`,
  );
  assert.equal(rows[0].request, null);
  assert.equal(rows[0].code, null);
});

test('the evidence of a parent’s yes is kept, readable and frozen for the application', async () => {
  assert.equal(await count('SELECT count(*) FROM open_minor_consent WHERE id = $1', [id.evidence]), 1);

  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    const seen = await app.query('SELECT id FROM open_minor_consent');
    assert.deepEqual(seen.rows.map((r) => r.id), [id.evidence]);
  } finally {
    await app.query('ROLLBACK');
  }

  for (const sql of [
    "UPDATE open_minor_consent SET withdrawn_at = now(), withdrawn_reason = 'x'",
    `INSERT INTO open_minor_consent (tenant_id, branch_id, request_ref, learner_user_ref,
       learner_first_name, learner_birth_year, parent_phone, given_by_label, consent_text_id)
     SELECT tenant_id, branch_id, gen_random_uuid(), gen_random_uuid(), 'X', 2011,
            parent_phone, 'X', consent_text_id FROM open_minor_consent`,
    'DELETE FROM open_minor_consent',
  ]) {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
      await assert.rejects(app.query(sql), /permission denied/);
    } finally {
      await app.query('ROLLBACK');
    }
  }
});
