import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * timetable_proposal: a solved week waiting for a person.
 *
 * What matters is that "AI proposes, a human commits" is something the table
 * refuses to forget: a proposal cannot say 'committed' without a name on it,
 * cannot hold a week that was never found, cannot be deleted by the
 * application, and is another school's to nobody.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';
const dbName = `ai_school_ttp_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

let db;
let app;
let school;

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

  const tenant = async (slug) =>
    (await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
  const mine = await tenant('ttp-mine');
  const theirs = await tenant('ttp-theirs');
  const branch = (await db.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [mine],
  )).rows[0].id;
  school = { mine, theirs, branch };
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const propose = (overrides = {}) => {
  const row = {
    status: 'proposed',
    outcome: 'optimal',
    committed_by_label: null,
    committed_at: null,
    ...overrides,
  };
  return db.query(
    `INSERT INTO timetable_proposal
       (tenant_id, branch_id, academic_year, status, outcome, section_ids, days, request, entries,
        solve_ms, committed_by_label, committed_at)
     VALUES ($1, $2, '2026-27', $3, $4, ARRAY[gen_random_uuid()], ARRAY[1,2,3,4,5], '{}', '[]', 12, $5, $6)
     RETURNING id`,
    [school.mine, school.branch, row.status, row.outcome, row.committed_by_label, row.committed_at],
  );
};

async function refusedBy(constraint, work) {
  await assert.rejects(work, (error) => {
    assert.equal(error.constraint, constraint, error.message);
    return true;
  });
}

test('committed means a person committed it, and a person means committed', async () => {
  await refusedBy('timetable_proposal_committed_has_a_human', () => propose({ status: 'committed' }));
  await refusedBy('timetable_proposal_committed_has_a_human', () =>
    propose({ committed_by_label: 'Rekha Menon', committed_at: new Date() }),
  );
  const ok = await propose({ status: 'committed', committed_by_label: 'Rekha Menon', committed_at: new Date() });
  assert.equal(ok.rowCount, 1);
});

test('a week that was never found is not a proposal', async () => {
  await refusedBy('timetable_proposal_outcome_known', () => propose({ outcome: 'infeasible' }));
});

test('the application can decline a proposal but cannot delete one, nor see another school’s', async () => {
  const { rows } = await propose();
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [school.mine]);
    await assert.rejects(app.query('DELETE FROM timetable_proposal WHERE id = $1', [rows[0].id]), /permission denied/);
  } finally {
    await app.query('ROLLBACK');
  }

  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [school.theirs]);
    const seen = await app.query('SELECT count(*)::int AS n FROM timetable_proposal');
    assert.equal(seen.rows[0].n, 0);
  } finally {
    await app.query('ROLLBACK');
  }
});
