import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The join between an application and the child it became.
 *
 * 0013 already said each row has to be consistent with itself: enrolled
 * means a student, and a student means enrolled. What it could not say
 * is anything about a second row, and the thing that matters here is
 * exactly that - two applications pointing at one child is a child
 * admitted twice, and no per-row CHECK can see it.
 *
 * 0031 is the unique partial index that can. The speed it buys the
 * student page is the reason it was written; the rule it enforces is
 * the reason it is UNIQUE.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_adlink_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;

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
});

test.after(async () => {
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
  const branch = b.rows[0].id;
  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
    [tenant, branch, `ADM-${stamp}`],
  );
  return { tenant, branch, student: s.rows[0].id, stamp };
}

const apply = (s, over = {}) =>
  db.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone, stage, student_id)
     VALUES ($1, $2, $3, 'A Child', 'A Parent', '+919000000001', $4, $5) RETURNING id`,
    [
      s.tenant,
      s.branch,
      over.reference ?? `APP-${s.stamp}-${Math.random().toString(36).slice(2, 8)}`,
      over.stage ?? 'enrolled',
      'student' in over ? over.student : s.student,
    ],
  );

test('the index exists, is unique, and covers only enrolled rows', async () => {
  const { rows } = await db.query(
    `SELECT indexdef FROM pg_indexes
      WHERE tablename = 'admission_application' AND indexname = $1`,
    ['admission_application_student_idx'],
  );
  assert.equal(rows.length, 1, 'the index is there');
  assert.match(rows[0].indexdef, /UNIQUE/, 'unique, because one application is one child');
  assert.match(rows[0].indexdef, /tenant_id, student_id/, 'tenant first, as every index here is');
  // Partial: before `enrolled` there is no student id, and in a school
  // mid-intake that is most of the table.
  assert.match(rows[0].indexdef, /WHERE \(student_id IS NOT NULL\)/);
});

test('one child cannot be admitted by two applications', async () => {
  const s = await school();
  await apply(s);

  await assert.rejects(
    () => apply(s),
    (error) => {
      assert.equal(error.constraint, 'admission_application_student_idx');
      return true;
    },
    'the second application pointing at the same child is refused',
  );
});

test('the applications still waiting are not in each other’s way', async () => {
  /*
   * The partial WHERE earning its place. Every row before `enrolled`
   * has a null student_id, and nulls are not equal to one another - but
   * an index over the whole table would still carry every one of them.
   * A school with four hundred enquiries and forty on the roll should
   * have an index the size of forty.
   */
  const s = await school();
  await apply(s, { stage: 'enquiry', student: null });
  await apply(s, { stage: 'enquiry', student: null });
  await apply(s, { stage: 'offered', student: null });

  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM admission_application WHERE student_id IS NULL',
  );
  assert.equal(rows[0].n, 3, 'three applications with nobody admitted yet, and no complaint');
});

test('two schools may both point at their own child', async () => {
  // The tenant is the first column for this reason. Without it the
  // index would be a cross-tenant constraint, which is the one kind of
  // rule this schema must never have.
  const a = await school();
  const b = await school();
  await apply(a);
  await apply(b);

  // Counted for these two schools alone: earlier tests left their own
  // enrolled rows in the same database, and a global count would pass
  // or fail depending on what ran before it.
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM admission_application
      WHERE student_id IS NOT NULL AND tenant_id = ANY($1)`,
    [[a.tenant, b.tenant]],
  );
  assert.equal(rows[0].n, 2);
});

test('the reverse lookup uses the index rather than reading the table', async () => {
  /*
   * The reason the migration was written. This is the query the student
   * page runs, and on a table that grows by an intake a year it has to
   * be an index scan.
   *
   * Planning an EXPLAIN on a table of four rows would choose a seq scan
   * whatever the index says, so the row count is forced. It asserts the
   * planner CAN use it, which is what a missing or wrongly-ordered
   * index would break.
   */
  const s = await school();
  await apply(s);
  await db.query('ANALYZE admission_application');
  await db.query('SET enable_seqscan = off');

  const { rows } = await db.query(
    `EXPLAIN (FORMAT JSON)
     SELECT id, reference, stage FROM admission_application
      WHERE tenant_id = $1 AND student_id = $2`,
    [s.tenant, s.student],
  );
  const plan = JSON.stringify(rows[0]['QUERY PLAN']);
  await db.query('SET enable_seqscan = on');

  assert.match(plan, /admission_application_student_idx/, 'the planner reaches for it');
});
