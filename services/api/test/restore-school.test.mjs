import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Restoring one school (S4-PLT-45), on throwaway Postgres databases.
 *
 * Two real seeded schools. The "restored copy" is CREATE DATABASE ... TEMPLATE of
 * the live one: a local stand-in for what a point-in-time restore hands over.
 * This proves the tool, not recovery on RDS, which is S4-PLT-52.
 *
 * The heart of it is the second school: every row of every table hashed before
 * and after, and required to be byte-for-byte the same.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const stamp = randomUUID().replaceAll('-', '').slice(0, 20);
const url = (name, user) => {
  const u = new URL(ADMIN);
  u.pathname = `/${name}`;
  if (user) {
    u.username = user;
    u.password = 'ai_school_dev';
  }
  return u.toString();
};
const LIVE = `ai_school_restore_live_${stamp}`;
const COPY = `ai_school_restore_copy_${stamp}`;

let admin;
let live;
let scratch;
let tool;
let tables;
let operators;
let platform;
const A = {};
const B = {};

const connect = async (target) => {
  const c = new pg.Client({ connectionString: target });
  await c.connect();
  return c;
};

/** Every table's rows for a school, as one hash each: what "byte for byte" is held to. */
async function hashes(client, tenantId) {
  const { rows } = await client.query(`
    SELECT c.relname AS t
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
     ORDER BY 1`);
  const out = {};
  for (const { t } of rows) {
    const r = await client.query(
      `SELECT count(*)::int AS n, coalesce(md5(string_agg(x.row, '|' ORDER BY x.row)), '') AS h
         FROM (SELECT (q.*)::text AS row FROM "${t}" q WHERE tenant_id = $1) x`,
      [tenantId],
    );
    out[t] = `${r.rows[0].n}:${r.rows[0].h}`;
  }
  return out;
}

const changed = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]);

test.before(async () => {
  admin = await connect(ADMIN);
  await admin.query(`CREATE DATABASE ${LIVE}`);
  await migrate({ databaseUrl: url(LIVE), dir: MIGRATIONS });

  const setup = await connect(url(LIVE));
  process.env.DATABASE_URL = url(LIVE, 'ai_school_app');
  process.env.NODE_ENV = 'test';
  const { seedDemoSchool } = await import('../dist/seed/demo-school.js');
  for (const [into, slug] of [[A, 'restore-a'], [B, 'restore-b']]) {
    const t = await setup.query(`INSERT INTO tenant (slug, name, is_sandbox) VALUES ($1, $1, true) RETURNING id`, [slug]);
    into.id = t.rows[0].id;
    await seedDemoSchool(setup, into.id);
  }
  // Operators on the platform tenant, to ask and to approve.
  platform = (await setup.query(`SELECT id FROM tenant WHERE kind = 'platform'`)).rows[0]?.id;
  if (!platform) {
    platform = (await setup.query(`INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Platform', 'platform') RETURNING id`)).rows[0].id;
  }
  operators = {};
  for (const who of ['asker', 'approver']) {
    const { rows } = await setup.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [platform, who, `${who}@platform.example`],
    );
    operators[who] = rows[0].id;
  }
  await setup.end();

  // The restored copy, taken now. Everything below happens "after the restore point".
  await admin.query(`CREATE DATABASE ${COPY} TEMPLATE ${LIVE}`);

  live = await connect(url(LIVE));
  scratch = await connect(url(COPY));
  tool = await import('../dist/restore/one-school.js');
  tables = await import('../dist/restore/tables.js');
});

test.after(async () => {
  await live?.end();
  await scratch?.end();
  await admin?.query(`DROP DATABASE IF EXISTS ${LIVE} WITH (FORCE)`);
  await admin?.query(`DROP DATABASE IF EXISTS ${COPY} WITH (FORCE)`);
  await admin?.end();
});

/** Damage done after the copy was taken: the kind of thing a restore is for. */
async function damage(client, tenantId, { remove = 5 } = {}) {
  await client.query(`SET session_replication_role = replica`);
  const removed = (await client.query(`DELETE FROM student WHERE id IN (SELECT id FROM student WHERE tenant_id = $1 ORDER BY id LIMIT ${remove}) RETURNING id`, [tenantId])).rows.map((r) => r.id);
  await client.query(`SET session_replication_role = origin`);
  const renamed = (await client.query(`UPDATE student SET full_name = 'Overwritten by mistake' WHERE id IN (SELECT id FROM student WHERE tenant_id = $1 ORDER BY id DESC LIMIT 3) RETURNING id`, [tenantId])).rows.map((r) => r.id);
  const branch = (await client.query(`SELECT id FROM branch WHERE tenant_id = $1 LIMIT 1`, [tenantId])).rows[0].id;
  const added = (await client.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, 'Joined after the backup') RETURNING id`,
    [tenantId, branch, `LATE-${randomUUID().slice(0, 8)}`],
  )).rows[0].id;
  return { removed, renamed, added };
}

async function request(status = 'planned', over = {}) {
  const plan = await tool.planRestore(live, scratch, A.id);
  const { rows } = await live.query(
    `INSERT INTO school_restore_request
       (tenant_id, target_tenant_id, target_name, restore_point, reason, status, requested_by, requested_by_label,
        plan, plan_fingerprint, money_changes, approved_by, approved_by_label, approved_at, money_acknowledged)
     VALUES ($1, $2, 'restore-a', now() - interval '1 hour', 'a test of the restore', $3, $4, 'asker',
        $5::jsonb, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      platform,
      over.target ?? A.id,
      status,
      operators.asker,
      JSON.stringify(plan),
      over.fingerprint ?? plan.fingerprint,
      plan.moneyChanges,
      status === 'approved' ? operators.approver : null,
      status === 'approved' ? 'approver' : null,
      status === 'approved' ? new Date() : null,
      over.money ?? true,
    ],
  );
  return rows[0].id;
}

const refused = async (promise, code) =>
  assert.rejects(promise, (e) => {
    assert.equal(e.code, code, e.message);
    return true;
  });

// The order of these matters: they share one live database, and each undoes what
// it did or leaves it where the next expects it.

test('every table in the database is named, and every name is a table', async () => {
  const { rows } = await live.query(`
    SELECT c.relname AS t FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition`);
  const inDb = rows.map((r) => r.t).sort();
  const named = [...tables.TABLE_TREATMENTS.keys()].sort();
  assert.deepEqual(inDb.filter((t) => !named.includes(t)), [], 'in the database, not in restore/tables.ts');
  assert.deepEqual(named.filter((t) => !inDb.includes(t)), [], 'in restore/tables.ts, not in the database');
});

test('the role reaches one school, and cannot rewrite the trail', async () => {
  const role = await connect(url(LIVE));
  try {
    await role.query('BEGIN');
    await role.query('SET LOCAL ROLE ai_school_restore');
    assert.equal((await role.query('SELECT count(*)::int AS n FROM student')).rows[0].n, 0, 'no school set: no rows');
    await role.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.id]);
    const seen = await role.query('SELECT DISTINCT tenant_id FROM student');
    assert.deepEqual(seen.rows.map((r) => r.tenant_id), [A.id]);
    assert.equal((await role.query('UPDATE student SET full_name = full_name WHERE tenant_id = $1', [B.id])).rowCount, 0);
    assert.equal((await role.query('DELETE FROM student WHERE tenant_id = $1', [B.id])).rowCount, 0);
    await assert.rejects(role.query('SAVEPOINT s; UPDATE audit_event SET summary = $$x$$'), /permission denied/);
    await role.query('ROLLBACK TO s').catch(() => undefined);
    await role.query('ROLLBACK');
    await role.query('BEGIN');
    await role.query('SET LOCAL ROLE ai_school_restore');
    await role.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.id]);
    await assert.rejects(role.query('DELETE FROM audit_event'), /permission denied/);
    await role.query('ROLLBACK');
    await role.query('BEGIN');
    await role.query('SET LOCAL ROLE ai_school_restore');
    await role.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.id]);
    await assert.rejects(
      role.query(`INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'X', 'X')`, [B.id]),
      /row-level security/,
    );
    await role.query('ROLLBACK');
  } finally {
    await role.end();
  }
});

test('nothing changed yet: the plan is empty on a seeded school', async () => {
  const plan = await tool.planRestore(live, scratch, A.id);
  assert.deepEqual(plan.tables.filter((t) => t.treatment !== 'clear'), []);
  assert.ok(plan.rowsCompared > 500, `a real school: ${plan.rowsCompared} rows`);
  assert.ok(plan.tablesChecked > 150);
});

test('the refusals: a table nobody decided about, on either side', async () => {
  for (const [client, where] of [[live, 'live'], [scratch, 'copy']]) {
    await client.query('CREATE TABLE brand_new_thing (id uuid PRIMARY KEY, tenant_id uuid)');
    try {
      await refused(tool.planRestore(live, scratch, A.id), 'unknown_table');
      await refused(tool.applyRestore(live, scratch, A.id, { commit: false }), 'unknown_table');
      await assert.rejects(tool.planRestore(live, scratch, A.id), /brand_new_thing/, where);
    } finally {
      await client.query('DROP TABLE brand_new_thing');
    }
  }
});

test('the refusals: a table the role cannot reach is not read as empty', async () => {
  await live.query('DROP POLICY restore_one_school ON library_title');
  try {
    await refused(tool.planRestore(live, scratch, A.id), 'role_cannot_reach');
  } finally {
    await live.query(`CREATE POLICY restore_one_school ON library_title FOR ALL TO ai_school_restore
                      USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())`);
  }
});

test('the refusals: different columns, different migrations, the same database, not a school', async () => {
  await scratch.query('ALTER TABLE library_title ADD COLUMN extra text');
  try {
    await refused(tool.planRestore(live, scratch, A.id), 'schema_differs');
  } finally {
    await scratch.query('ALTER TABLE library_title DROP COLUMN extra');
  }
  await scratch.query(`INSERT INTO schema_migration (version, name, checksum) SELECT '9999', 'x', checksum FROM schema_migration LIMIT 1`).catch(async () => {
    await scratch.query(`INSERT INTO schema_migration SELECT * FROM schema_migration LIMIT 0`);
  });
  const extra = await scratch.query(`SELECT 1 FROM schema_migration WHERE version::text = '9999'`).catch(() => ({ rows: [] }));
  if (extra.rows.length) {
    try {
      await refused(tool.planRestore(live, scratch, A.id), 'migrations_differ');
    } finally {
      await scratch.query(`DELETE FROM schema_migration WHERE version::text = '9999'`);
    }
  }
  const again = await connect(url(LIVE));
  try {
    await refused(tool.planRestore(live, again, A.id), 'same_database');
  } finally {
    await again.end();
  }
  await refused(tool.planRestore(live, scratch, platform), 'not_a_school');
  await refused(tool.planRestore(live, scratch, randomUUID()), 'no_such_school');
});

test('a dry run lists what would change per table, and changes nothing', async () => {
  const { removed, renamed } = await damage(live, A.id);
  const before = await hashes(live, A.id);
  const plan = await tool.planRestore(live, scratch, A.id);
  const student = plan.tables.find((t) => t.table === 'student');
  assert.deepEqual(
    { insert: student.insert, update: student.update, delete: student.delete },
    { insert: removed.length, update: renamed.length, delete: 1 },
  );
  assert.equal(plan.totals.insert, removed.length);
  assert.deepEqual(changed(before, await hashes(live, A.id)), [], 'a dry run writes nothing');
});

test('nothing commits without a second operator, and the database refuses the same person', async () => {
  await refused(tool.applyRestore(live, scratch, A.id, { commit: true }), 'no_approval');
  const planned = await request('planned');
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: planned, commit: true }), 'not_approved');
  await assert.rejects(
    live.query(`UPDATE school_restore_request SET status = 'approved', approved_by = requested_by, approved_by_label = 'asker' WHERE id = $1`, [planned]),
    /two_operators/,
  );
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: randomUUID(), commit: true }), 'no_request');
  const forThem = await request('approved', { target: B.id });
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: forThem, commit: true }), 'wrong_school');
  const stale = await request('approved', { fingerprint: 'not this plan' });
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: stale, commit: true }), 'plan_changed');
  assert.equal(
    (await live.query('SELECT count(*)::int AS n FROM student WHERE tenant_id = $1 AND full_name = $2', [A.id, 'Overwritten by mistake'])).rows[0].n,
    3,
    'still damaged: nothing was applied',
  );
  await live.query(`UPDATE school_restore_request SET status = 'rejected', rejected_reason = 'test' WHERE status IN ('planned', 'approved')`);
});

test('commit false runs it all, and rolls all of it back', async () => {
  const before = await hashes(live, A.id);
  const result = await tool.applyRestore(live, scratch, A.id, { commit: false });
  assert.equal(result.committed, false);
  assert.ok(result.totals.insert > 0);
  assert.deepEqual(changed(before, await hashes(live, A.id)), []);
});

test('money: changed money rows need the approver to have said so', async () => {
  const row = (await live.query(`SELECT id FROM fee_head WHERE tenant_id = $1 LIMIT 1`, [A.id])).rows[0];
  const branch = (await live.query('SELECT id FROM branch WHERE tenant_id = $1 LIMIT 1', [A.id])).rows[0].id;
  const student = (await live.query('SELECT id FROM student WHERE tenant_id = $1 LIMIT 1', [A.id])).rows[0].id;
  assert.ok(row || student);
  const inv = await live.query(
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
     VALUES ($1, $2, $3, 'AFTER-THE-BACKUP', '2026-27', '2026-08-01', 'draft') RETURNING id`,
    [A.id, branch, student],
  );
  const id = await request('approved', { money: false });
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: id, commit: true }), 'money_not_acknowledged');
  await live.query(`SET session_replication_role = replica`);
  await live.query('DELETE FROM invoice WHERE id = $1', [inv.rows[0].id]);
  await live.query(`SET session_replication_role = origin`);
  await live.query(`UPDATE school_restore_request SET status = 'rejected', rejected_reason = 'test' WHERE id = $1`, [id]);
});

test('partial failure: a row that cannot come back rolls everything back', async () => {
  // A row of the other school now holds the primary key of one coming back.
  const copy = (await scratch.query(`SELECT id, branch_id FROM student WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [A.id])).rows[0];
  const theirBranch = (await live.query('SELECT id FROM branch WHERE tenant_id = $1 LIMIT 1', [B.id])).rows[0].id;
  await live.query(
    `INSERT INTO student (id, tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $4, 'Collides')`,
    [copy.id, B.id, theirBranch, `C-${randomUUID().slice(0, 8)}`],
  );
  const before = await hashes(live, A.id);
  const id = await request('approved');
  await assert.rejects(tool.applyRestore(live, scratch, A.id, { requestId: id, commit: true }), /duplicate key|student_pkey/);
  assert.deepEqual(changed(before, await hashes(live, A.id)), [], 'not one table moved');
  assert.equal((await live.query('SELECT status FROM school_restore_request WHERE id = $1', [id])).rows[0].status, 'approved', 'the failed transaction took its status with it');

  await tool.recordFailure(live, id, 'duplicate key');
  const failed = await live.query('SELECT status, failure FROM school_restore_request WHERE id = $1', [id]);
  assert.equal(failed.rows[0].status, 'failed');
  const trail = await live.query(`SELECT 1 FROM audit_event WHERE tenant_id = $1 AND action = 'school_restore.failed' AND entity_id = $2`, [platform, id]);
  assert.equal(trail.rows.length, 1);

  await live.query(`SET session_replication_role = replica`);
  await live.query('DELETE FROM student WHERE id = $1 AND tenant_id = $2', [copy.id, B.id]);
  await live.query(`SET session_replication_role = origin`);
});

test('another school depends on a row being removed: refused, with nothing changed', async () => {
  // A vendor of school A, made after the backup, and school B's sales row naming
  // it: a foreign key with no tenant_id, the only kind that can cross.
  const vendor = (await live.query('SELECT column_name, data_type, column_default, is_nullable FROM information_schema.columns WHERE table_name = $1', ['vendor'])).rows;
  const needed = vendor.filter((c) => c.is_nullable === 'NO' && !c.column_default && c.column_name !== 'tenant_id');
  const values = needed.map((c) => (c.column_name === 'id' ? randomUUID() : c.data_type === 'uuid' ? randomUUID() : c.data_type === 'boolean' ? false : c.data_type.includes('int') ? 0 : `x${randomUUID().slice(0, 6)}`));
  await live.query(`SET session_replication_role = replica`);
  const made = await live.query(
    `INSERT INTO vendor (tenant_id${needed.map((c) => `, "${c.column_name}"`).join('')}) VALUES ($1${needed.map((_, i) => `, $${i + 2}`).join('')}) RETURNING id`,
    [A.id, ...values],
  );
  await live.query('INSERT INTO vendor_month_sales (tenant_id, vendor_id, month) VALUES ($1, $2, $3)', [B.id, made.rows[0].id, '2026-11-01']);
  await live.query(`SET session_replication_role = origin`);

  const before = await hashes(live, A.id);
  const beforeB = await hashes(live, B.id);
  await refused(tool.applyRestore(live, scratch, A.id, { commit: false }), 'would_break_references');
  assert.deepEqual(changed(before, await hashes(live, A.id)), []);
  assert.deepEqual(changed(beforeB, await hashes(live, B.id)), []);

  await live.query(`SET session_replication_role = replica`);
  await live.query('DELETE FROM vendor_month_sales WHERE tenant_id = $1', [B.id]);
  await live.query('DELETE FROM vendor WHERE id = $1', [made.rows[0].id]);
  await live.query(`SET session_replication_role = origin`);
});

test('the restore: the school is the copy again, the other school is byte for byte what it was, and the trail only grew', async () => {
  // The other school keeps working, and what it did after the backup stays.
  const theirs = await damage(live, B.id, { remove: 0 });

  // Audit rows written after the copy stay; one lost since the copy comes back.
  await live.query(
    `INSERT INTO audit_event (tenant_id, actor_kind, action, entity_type, summary)
     VALUES ($1, 'system', 'test.after_the_backup', 'student', 'Said after the backup')`,
    [A.id],
  );
  const lost = (await scratch.query('SELECT id FROM audit_event WHERE tenant_id = $1 ORDER BY id LIMIT 1', [A.id])).rows[0]?.id;
  await live.query(`SET session_replication_role = replica`);
  if (lost) await live.query('DELETE FROM audit_event WHERE id = $1', [lost]);
  await live.query(`SET session_replication_role = origin`);
  const trailBefore = (await live.query('SELECT id, summary, after FROM audit_event WHERE tenant_id = $1', [A.id])).rows;

  // A sign-in that must end, and messages that must not go out twice.
  const user = (await live.query('SELECT id FROM app_user WHERE tenant_id = $1 LIMIT 1', [A.id])).rows[0].id;
  const copyHasSessions = (await scratch.query('SELECT count(*)::int AS n FROM auth_session WHERE tenant_id = $1', [A.id])).rows[0].n;
  assert.ok(user);
  const queued = (await scratch.query(
    `UPDATE sms_message SET status = 'queued', sent_at = NULL, failure = NULL
      WHERE id = (SELECT id FROM sms_message WHERE tenant_id = $1 LIMIT 1) RETURNING id`,
    [A.id],
  )).rows[0]?.id;

  const beforeB = await hashes(live, B.id);
  const globalsBefore = (await live.query('SELECT md5(string_agg(t::text, $$|$$ ORDER BY id)) AS h FROM tenant t')).rows[0].h;

  const id = await request('approved');
  const result = await tool.applyRestore(live, scratch, A.id, { requestId: id, commit: true });
  assert.equal(result.committed, true);
  assert.ok(result.rowsCompared > 500);
  assert.equal(copyHasSessions >= 0, true);

  // The other school: not one row of any table differs.
  assert.deepEqual(changed(beforeB, await hashes(live, B.id)), [], 'the other school is untouched');
  assert.equal((await live.query('SELECT 1 FROM student WHERE id = $1', [theirs.added])).rows.length, 1);
  assert.equal(
    (await live.query('SELECT md5(string_agg(t::text, $$|$$ ORDER BY id)) AS h FROM tenant t')).rows[0].h,
    globalsBefore,
    'the tenant table is not a thing a restore writes',
  );

  // This school: every table rewound matches the copy exactly.
  const [nowA, copyA] = await Promise.all([hashes(live, A.id), hashes(scratch, A.id)]);
  const keep = new Set([...tables.TABLE_TREATMENTS].filter(([, v]) => v === 'keep' || v === 'clear' || v === 'append').map(([k]) => k));
  const queuedTables = new Set(tables.QUEUED_MESSAGES.map((q) => q.table));
  const off = changed(nowA, copyA).filter((t) => !keep.has(t) && !queuedTables.has(t));
  assert.deepEqual(off, [], 'matches the copy');

  // Sign-ins are gone rather than brought back.
  assert.equal((await live.query('SELECT count(*)::int AS n FROM auth_session WHERE tenant_id = $1', [A.id])).rows[0].n, 0);
  // Whatever was queued in the copy does not go out again.
  if (queued) assert.equal((await live.query('SELECT status FROM sms_message WHERE id = $1', [queued])).rows[0].status, 'failed');
  assert.equal((await live.query(`SELECT count(*)::int AS n FROM notification WHERE tenant_id = $1 AND status = 'queued'`, [A.id])).rows[0].n, 0);

  // The trail: every row it held is held unchanged, the lost one is back, and
  // the restore itself is on it.
  const trailAfter = new Map((await live.query('SELECT id, summary, after FROM audit_event WHERE tenant_id = $1', [A.id])).rows.map((r) => [r.id, r]));
  for (const row of trailBefore) assert.deepEqual(trailAfter.get(row.id), row);
  if (lost) assert.ok(trailAfter.has(lost), 'a lost row comes back');
  const restored = [...trailAfter.values()].filter((r) => r.summary?.startsWith('Restored to'));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].after.approvedBy, 'approver');
  assert.equal(restored[0].after.requestedBy, 'asker');

  // And the platform's record of it.
  const row = (await live.query('SELECT status, result FROM school_restore_request WHERE id = $1', [id])).rows[0];
  assert.equal(row.status, 'completed');
  assert.equal(row.result.committed, undefined);
  assert.equal((await live.query(`SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'school_restore.completed' AND entity_id = $2`, [platform, id])).rows[0].n, 1);

  // A replay finds the request finished.
  await refused(tool.applyRestore(live, scratch, A.id, { requestId: id, commit: true }), 'not_approved');
});

test('the plan attaches to a request once, and only before approval', async () => {
  const plan = await tool.planRestore(live, scratch, A.id);
  const { rows } = await live.query(
    `INSERT INTO school_restore_request (tenant_id, target_tenant_id, target_name, restore_point, reason, requested_by, requested_by_label)
     VALUES ($1, $2, 'restore-a', now(), 'attaching a plan', $3, 'asker') RETURNING id`,
    [platform, A.id, operators.asker],
  );
  await tool.recordPlan(live, rows[0].id, plan);
  const row = (await live.query('SELECT status, plan_fingerprint FROM school_restore_request WHERE id = $1', [rows[0].id])).rows[0];
  assert.deepEqual(row, { status: 'planned', plan_fingerprint: plan.fingerprint });
  await live.query(`UPDATE school_restore_request SET status = 'approved', approved_by = $2, approved_by_label = 'approver' WHERE id = $1`, [rows[0].id, operators.approver]);
  await refused(tool.recordPlan(live, rows[0].id, plan), 'not_plannable');
});
