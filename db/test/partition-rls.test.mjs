import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Row level security on every partition, not only the parent. S1-DAT-14.
 *
 * A query that names a partition is checked against the partition's own row
 * level security, never the parent's. Until 0079 the partitions of
 * audit_event and attendance_mark had none, so the only thing between a role
 * and every school's rows was that no grant reached the partition - and 0071
 * found that every one of them had been granted.
 *
 * So this file grants ai_school_app SELECT on the partitions, as the old
 * default did, and reads them by name for the wrong school. It also makes
 * partitions the way the scheduled job will, months from now, and holds them
 * to the same; and it walks the catalogue, so a partition that differs from
 * its parent - a new partitioned table, a policy added to a parent and not
 * copied down - fails here.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_rlspart_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

let owner; // superuser: fixtures and catalogue
let app; // ai_school_app, as the API connects

const A = {};
const B = {};

/** The month partition a date falls in, e.g. audit_event_2026_10. */
const monthOf = (parent, date) =>
  `${parent}_${date.toISOString().slice(0, 7).replace('-', '_')}`;

const now = new Date();
/** Past every partition 0003 and 0010 create, so the row lands in the default. */
const farOff = new Date(Date.UTC(now.getUTCFullYear() + 5, 0, 15));

async function asTenant(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

/** Grants SELECT on the named partitions for the length of fn, as the old default did. */
async function granted(partitions, fn) {
  const list = partitions.map((p) => `"${p}"`).join(', ');
  await owner.query(`GRANT SELECT ON ${list} TO ai_school_app`);
  try {
    return await fn();
  } finally {
    await owner.query(`REVOKE SELECT ON ${list} FROM ai_school_app`);
  }
}

async function school(t, slug) {
  const { rows } = await owner.query(
    'INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id',
    [`${slug}-${randomUUID().slice(0, 8)}`],
  );
  t.id = rows[0].id;
  t.branch = (
    await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.id],
    )
  ).rows[0].id;
  t.student = (
    await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, 'ADM-1', 'A Child', 'enrolled') RETURNING id`,
      [t.id, t.branch],
    )
  ).rows[0].id;
  for (const at of [now, farOff]) {
    await auditRow(t, at);
    await attendanceRow(t, at);
  }
}

function auditRow(t, at) {
  return owner.query(
    `INSERT INTO audit_event (tenant_id, branch_id, action, entity_type, summary, actor_kind, occurred_at)
     VALUES ($1, $2, 'student.created', 'student', 'fixture', 'system', $3)`,
    [t.id, t.branch, at.toISOString()],
  );
}

function attendanceRow(t, at) {
  const day = at.toISOString().slice(0, 10);
  return owner.query(
    `INSERT INTO attendance_mark
       (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
     VALUES ($1, $2, $3, $4, 'present', 'rfid', $4::date + time '09:00', $5)`,
    [t.id, t.branch, t.student, day, `k-${randomUUID()}`],
  );
}

/** Rows of school `whose` that school `as` reads by naming the partition. */
async function readsByName(as, partition, whose) {
  return asTenant(app, as?.id, async (db) => {
    const { rows } = await db.query(
      `SELECT count(*) FILTER (WHERE tenant_id = $1)::int AS theirs, count(*)::int AS total
         FROM "${partition}"`,
      [whose.id],
    );
    return rows[0];
  });
}

/** Every partition whose row level security or policies differ from its parent's. */
async function partitionsUnlikeTheirParents() {
  const { rows } = await owner.query(`
    WITH policy AS (
      SELECT polrelid,
             jsonb_agg(jsonb_build_object(
               'name', polname, 'cmd', polcmd, 'permissive', polpermissive,
               'roles', (SELECT jsonb_agg(r ORDER BY r) FROM unnest(polroles) r),
               'using', pg_get_expr(polqual, polrelid),
               'check', pg_get_expr(polwithcheck, polrelid)) ORDER BY polname) AS policies
        FROM pg_policy GROUP BY polrelid
    )
    SELECT c.oid::regclass::text AS partition, c.relrowsecurity, c.relforcerowsecurity,
           pp.policies IS NOT DISTINCT FROM parent_policy.policies AS same_policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      JOIN pg_inherits i ON i.inhrelid = c.oid
      LEFT JOIN policy pp ON pp.polrelid = c.oid
      LEFT JOIN policy parent_policy ON parent_policy.polrelid = i.inhparent
     WHERE c.relispartition AND c.relkind IN ('r', 'p')
     ORDER BY 1`);
  assert.ok(rows.length > 0, 'the walk found no partition at all');
  return rows
    .filter((r) => !r.relrowsecurity || !r.relforcerowsecurity || !r.same_policies)
    .map((r) => r.partition);
}

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: url.toString() });
  await owner.connect();
  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  await school(A, 'alpha');
  await school(B, 'beta');
});

test.after(async () => {
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('the fixtures are where this file means them to be', async () => {
  const { rows } = await owner.query(
    `SELECT tableoid::regclass::text AS p, count(*)::int AS n FROM audit_event
      WHERE tenant_id = ANY($1) GROUP BY 1
     UNION ALL
     SELECT tableoid::regclass::text, count(*)::int FROM attendance_mark
      WHERE tenant_id = ANY($1) GROUP BY 1 ORDER BY 1`,
    [[A.id, B.id]],
  );
  assert.deepEqual(rows, [
    { p: monthOf('attendance_mark', now), n: 2 },
    { p: 'attendance_mark_default', n: 2 },
    { p: monthOf('audit_event', now), n: 2 },
    { p: 'audit_event_default', n: 2 },
  ]);
  const who = await app.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
  assert.deepEqual(who.rows[0], { rolsuper: false, rolbypassrls: false });
});

test('every partition forces row level security and holds exactly its parent’s policies', async () => {
  assert.deepEqual(
    await partitionsUnlikeTheirParents(),
    [],
    'A partition is read by name without its parent’s policies. Call ' +
      'app_secure_partitions(<parent>) in the migration that made it, or that changed the parent’s policies.',
  );
});

test('a school reading another school’s partition by name gets no rows', async () => {
  const partitions = [
    monthOf('audit_event', now),
    'audit_event_default',
    monthOf('attendance_mark', now),
    'attendance_mark_default',
  ];
  await granted(partitions, async () => {
    for (const p of partitions) {
      assert.deepEqual(await readsByName(A, p, B), { theirs: 0, total: 1 }, `${p} as A`);
      assert.deepEqual(await readsByName(B, p, A), { theirs: 0, total: 1 }, `${p} as B`);
      // With no school in hand, nothing.
      assert.deepEqual(await readsByName(null, p, A), { theirs: 0, total: 0 }, `${p} as nobody`);
    }
  });
});

test('the grant alone is still refused: the policy is a second wall, not the only one', async () => {
  await asTenant(app, A.id, async (db) => {
    await assert.rejects(
      db.query(`SELECT 1 FROM "${monthOf('audit_event', now)}"`),
      /permission denied/,
    );
  });
});

test('a partition the scheduled job makes later is born with its parent’s policies', async () => {
  const later = new Date(Date.UTC(now.getUTCFullYear() + 3, 6, 10));
  const made = [];
  for (const parent of ['audit_event', 'attendance_mark']) {
    const { rows } = await owner.query(`SELECT ${parent}_ensure_partition($1) AS name`, [
      later.toISOString().slice(0, 10),
    ]);
    assert.equal(rows[0].name, monthOf(parent, later));
    made.push(rows[0].name);
  }
  for (const t of [A, B]) {
    await auditRow(t, later);
    await attendanceRow(t, later);
  }
  assert.deepEqual(await partitionsUnlikeTheirParents(), []);

  await granted(made, async () => {
    for (const p of made) {
      assert.deepEqual(await readsByName(A, p, B), { theirs: 0, total: 1 }, p);
    }
  });

  // Asking again for a month that exists changes nothing and still answers.
  const again = await owner.query('SELECT audit_event_ensure_partition($1) AS name', [
    later.toISOString().slice(0, 10),
  ]);
  assert.equal(again.rows[0].name, made[0]);
});

test('a policy added to a parent reaches its partitions when the migration copies it down', async () => {
  await owner.query('BEGIN');
  try {
    await owner.query(
      `CREATE POLICY audit_event_test_extra ON audit_event FOR SELECT TO ai_school_ai
         USING (tenant_id = app_current_tenant_id())`,
    );
    const drifted = await partitionsUnlikeTheirParents();
    assert.ok(drifted.includes('audit_event_default'), 'the walk did not see the drift');

    const { rows } = await owner.query("SELECT app_secure_partitions('audit_event') AS n");
    assert.ok(rows[0].n >= 15);
    assert.deepEqual(await partitionsUnlikeTheirParents(), []);
  } finally {
    await owner.query('ROLLBACK');
  }
});

test('through the parent, the API writes and reads its own school exactly as before', async () => {
  await asTenant(app, A.id, async (db) => {
    const insert = await db.query(
      `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
       VALUES ($1, 'student.updated', 'student', 'through the parent', 'system')
       RETURNING tableoid::regclass::text AS p`,
      [A.id],
    );
    assert.equal(insert.rows[0].p, monthOf('audit_event', now));
    await db.query('SAVEPOINT other_school');
    await assert.rejects(
      db.query(
        `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
         VALUES ($1, 'student.updated', 'student', 'for another school', 'system')`,
        [B.id],
      ),
      /row-level security/,
    );
    await db.query('ROLLBACK TO SAVEPOINT other_school');
    const { rows } = await db.query(
      `SELECT count(*) FILTER (WHERE tenant_id = $1)::int AS theirs, count(*)::int AS total
         FROM audit_event`,
      [B.id],
    );
    // Every row A has, the one just written among them, and none of B's.
    const own = await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [
      A.id,
    ]);
    assert.deepEqual(rows[0], { theirs: 0, total: own.rows[0].n + 1 });
  });
});
