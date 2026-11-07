import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0066: pupils read their own results (S3-API-31).
 *
 * The cell itself is authz/default-matrix.json's, and the API tests prove what
 * it opens and what it does not. This proves what the migration does to a
 * database that already has schools: the preset pupil role at every school
 * gains exams_grading R, a cell a school already wrote is left as the school
 * wrote it, and no other role - a school's own, or another preset - gains
 * anything.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0066';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pupilres_old_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const url = (() => {
  const u = new URL(ADMIN);
  u.pathname = `/${dbName}`;
  return u.toString();
})();

let before;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  before = await mkdtemp(join(tmpdir(), 'ai-school-before-0066-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (file.endsWith('.sql') && file < THIS_ONE) {
      await copyFile(join(MIGRATIONS, file), join(before, file));
    }
  }
});

test.after(async () => {
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('the preset pupil role at every school gains exams_grading R, and nothing else changes', async () => {
  await migrate({ databaseUrl: url, dir: before });
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;
    const school = (slug) => one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
    const role = (tenant, key) =>
      one('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id', [
        tenant,
        key,
      ]);
    const cell = (tenant, roleId, module, level, mask = null) =>
      db.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
        [tenant, roleId, module, level, mask],
      );

    // Two schools with the preset as S3-API-15 shipped it.
    const a = await school('pupilres-a');
    const b = await school('pupilres-b');
    const pupilA = await role(a, 'pupil');
    const pupilB = await role(b, 'pupil');
    for (const [t, r] of [
      [a, pupilA],
      [b, pupilB],
    ]) {
      await cell(t, r, 'smart_lms', 'R', { deny: ['withdrawn_body'] });
      await cell(t, r, 'learning_progress', 'W');
    }
    const parentA = await role(a, 'parent');
    await cell(a, parentA, 'exams_grading', 'R');
    // A role the school authored itself for its seniors: not the preset.
    const seniors = await role(a, 'senior_pupil');
    await cell(a, seniors, 'smart_lms', 'R');

    // A school that had already decided what its pupils hold on exams.
    const c = await school('pupilres-c');
    const pupilC = await role(c, 'pupil');
    await cell(c, pupilC, 'exams_grading', 'R', { deny: ['remark'] });

    // A school with no pupil role at all.
    const d = await school('pupilres-d');
    await role(d, 'principal');

    await migrate({ databaseUrl: url, dir: MIGRATIONS });

    const { rows } = await db.query(
      `SELECT t.slug, r.key, p.module, p.level, p.field_mask
         FROM role_permission p
         JOIN role r ON r.id = p.role_id
         JOIN tenant t ON t.id = p.tenant_id
        -- 0077 (S3-API-42) and 0081 (S3-API-44) later gave pupils student_records R and
        -- attendance R; those are their own tests. Later permission migrations keep
        -- adding preset cells (events for parents and pupils in 0124, a dozen modules
        -- for the principal since), each proven by its own test, so this reads only
        -- the modules this fixture wrote or 0066 grants.
        WHERE p.module IN ('exams_grading', 'smart_lms', 'learning_progress')
        ORDER BY t.slug, r.key, p.module`,
    );
    assert.deepEqual(
      rows.map((r) => [r.slug, r.key, r.module, r.level, r.field_mask]),
      [
        ['pupilres-a', 'parent', 'exams_grading', 'R', null],
        ['pupilres-a', 'pupil', 'exams_grading', 'R', null],
        ['pupilres-a', 'pupil', 'learning_progress', 'W', null],
        ['pupilres-a', 'pupil', 'smart_lms', 'R', { deny: ['withdrawn_body'] }],
        ['pupilres-a', 'senior_pupil', 'smart_lms', 'R', null],
        ['pupilres-b', 'pupil', 'exams_grading', 'R', null],
        ['pupilres-b', 'pupil', 'learning_progress', 'W', null],
        ['pupilres-b', 'pupil', 'smart_lms', 'R', { deny: ['withdrawn_body'] }],
        ['pupilres-c', 'pupil', 'exams_grading', 'R', { deny: ['remark'] }],
      ],
    );

    // Row level security is forced again on both tables afterwards.
    const { rows: forced } = await db.query(
      `SELECT relname, relforcerowsecurity FROM pg_class
        WHERE relname IN ('role', 'role_permission') ORDER BY relname`,
    );
    assert.deepEqual(
      forced.map((r) => [r.relname, r.relforcerowsecurity]),
      [
        ['role', true],
        ['role_permission', true],
      ],
    );
  } finally {
    await db.end();
  }
});
