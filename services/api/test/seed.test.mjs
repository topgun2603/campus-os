import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The seed, run for real against a throwaway database.
 *
 * It is tested by running the compiled script rather than by importing pieces
 * of it: what matters is that `pnpm seed` works on a machine where nothing has
 * been set up, and the only way to know that is to do it.
 */
const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = join(HERE, '..', 'dist', 'scripts', 'seed.js');
const ROOT = join(HERE, '..', '..', '..');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_seed_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const url = new URL(ADMIN);
url.pathname = `/${dbName}`;

let db;

const seed = (extraEnv = {}) =>
  run(process.execPath, [SEED], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_MIGRATION_URL: url.toString(), ...extraEnv },
  });

const count = async (sql, params = []) => {
  const { rows } = await db.query(sql, params);
  return Number(rows[0].c);
};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: url.toString(), dir: join(ROOT, 'db', 'migrations') });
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

test('the seed builds a school out of an empty database', async () => {
  const { stdout } = await seed();
  assert.match(stdout, /Greenwood Public School/);

  assert.equal(await count("SELECT count(*) c FROM tenant WHERE slug = 'greenwood-public'"), 1);
  // Greenwood's own: migration 0042 seeds the open learning tenant's campus
  // into every database, and that one is not the seed's.
  assert.equal(
    await count(
      "SELECT count(*) c FROM branch b JOIN tenant t ON t.id = b.tenant_id WHERE t.slug = 'greenwood-public'",
    ),
    2,
    'two campuses, so branch scope is exercisable',
  );
  assert.equal(await count('SELECT count(*) c FROM section'), 13);
  assert.equal(await count('SELECT count(*) c FROM student'), 156);
  assert.ok(await count('SELECT count(*) c FROM student_guardian') > 100);
});

test('running it again changes nothing', async () => {
  const before = await count('SELECT count(*) c FROM student');
  const guardiansBefore = await count('SELECT count(*) c FROM student_guardian');
  const permissionsBefore = await count('SELECT count(*) c FROM role_permission');

  await seed();

  // A seed you are afraid to run twice is a seed nobody runs at all.
  assert.equal(await count('SELECT count(*) c FROM student'), before);
  assert.equal(await count('SELECT count(*) c FROM student_guardian'), guardiansBefore);
  assert.equal(await count('SELECT count(*) c FROM role_permission'), permissionsBefore);
});

test('it produces the same school every time', async () => {
  // Deterministic, so that "ADM-0042 shows the wrong guardian" is a sentence
  // that means something on someone else's machine.
  const { rows } = await db.query(
    "SELECT full_name FROM student WHERE admission_no = 'ADM-0042'",
  );
  assert.equal(rows.length, 1);

  await seed();
  const again = await db.query("SELECT full_name FROM student WHERE admission_no = 'ADM-0042'");
  assert.equal(again.rows[0].full_name, rows[0].full_name);
});

test('the permission matrix is applied, with the cells the handoff specifies', async () => {
  const { rows } = await db.query(
    `SELECT r.key, p.module, p.level FROM role_permission p
       JOIN role r ON r.id = p.role_id
      WHERE r.key IN ('accounts', 'principal') AND p.module IN ('fee_structure', 'roles_audit')
      ORDER BY r.key, p.module`,
  );
  const cell = (key, module) => rows.find((r) => r.key === key && r.module === module)?.level;

  assert.equal(cell('accounts', 'fee_structure'), 'W', 'Accounts writes money');
  assert.equal(cell('principal', 'fee_structure'), 'A', 'only the principal approves it');
  assert.equal(cell('principal', 'roles_audit'), 'W');
});

test('parents hold a read-only role, narrowed to their own children', async () => {
  // Every parent cell is R but three: a parent reads, and the row scope is
  // what makes it their own child rather than the campus. The exceptions are
  // recording their child's learning (S3-API-15), starting a course purchase
  // for them (S3-API-20) and paying their bill (S2-PAY-08), each a cell of its
  // own so that it carries nothing else with it.
  const { rows } = await db.query(
    `SELECT p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      WHERE r.key = 'parent'`,
  );
  assert.ok(rows.length > 0, 'the parent role should grant the modules the parent screens need');
  assert.deepEqual(
    rows
      .filter((r) => r.level !== 'R')
      .map((r) => `${r.module} ${r.level}`)
      .sort(),
    ['course_purchases W', 'fee_payments W', 'learning_progress W'],
    'no parent cell but recording progress, starting a purchase and paying a bill should be W or A',
  );

  // The narrowing has to be written down: a grant with no scope reaches the
  // whole branch, which for a parent means every child at the campus.
  const unscoped = await count(
    `SELECT count(*) c FROM role_grant g JOIN role r ON r.id = g.role_id
      WHERE r.key = 'parent' AND g.scope IS NULL`,
  );
  assert.equal(unscoped, 0, 'every parent grant must be scoped to own_children');
});

test('some pupils have a login of their own, each reaching only their own record', async () => {
  // The student app has somebody to sign in as, and every one of them is the
  // pupil preset narrowed to own_record - unscoped, a pupil's grant would
  // reach every child on the campus.
  const { rows } = await db.query(
    `SELECT g.scope FROM role_grant g JOIN role r ON r.id = g.role_id
       JOIN student s ON s.user_id = g.user_id
      WHERE r.key = 'pupil'`,
  );
  assert.ok(rows.length > 0, 'expected some pupils with a login');
  assert.ok(rows.every((r) => r.scope?.own_record === true), 'every pupil grant is own_record');
  assert.equal(
    await count(
      `SELECT count(*) c FROM role_grant g JOIN role r ON r.id = g.role_id
        WHERE r.key = 'pupil' AND NOT EXISTS (SELECT 1 FROM student s WHERE s.user_id = g.user_id)`,
    ),
    0,
    'and every pupil grant belongs to a login that is a child’s own',
  );
});

test('there are children with gated notes, so the masking is visible in the seed', async () => {
  const medical = await count('SELECT count(*) c FROM student WHERE medical_notes IS NOT NULL');
  const counsellor = await count('SELECT count(*) c FROM student WHERE counsellor_notes IS NOT NULL');

  // Not every child, or the mask would be indistinguishable from hiding the
  // column; not none, or nobody would ever see it work.
  assert.ok(medical > 0 && medical < 156, `expected some children with medical notes, got ${medical}`);
  assert.ok(counsellor > 0 && counsellor < 156);
});

test('every section has a class teacher, and staff can sign in', async () => {
  assert.equal(
    await count('SELECT count(*) c FROM section WHERE class_teacher_id IS NULL'),
    0,
    'S1-API-06 scopes a class teacher to their section; a section without one cannot exercise it',
  );

  // A seeded school nobody can sign in to is a fixture, not a sandbox.
  const { rows } = await db.query(
    `SELECT u.email FROM user_credential c JOIN app_user u ON u.id = c.user_id
      WHERE u.email = 'principal@greenwood.example'`,
  );
  assert.equal(rows.length, 1);
});

test('some families have two children', async () => {
  // The parent app has a child switcher; a seed where every family has one
  // child would let it ship broken.
  const { rows } = await db.query(
    `SELECT count(*)::int AS c FROM (
       SELECT user_id FROM student_guardian GROUP BY user_id HAVING count(*) > 1
     ) AS families`,
  );
  assert.ok(rows[0].c > 0, 'expected at least one family with more than one child');
});

test('and the school starts with the lists every dropdown reads from', async () => {
  /*
   * Without this the tables arrive empty, which is not "a school that
   * has not set it up" - it is a student form offering an empty
   * Gender, and it reads as the feature being broken.
   */
  const { rows } = await db.query(
    `SELECT l.key, count(o.id)::int AS options
       FROM lookup_list l
       LEFT JOIN lookup_option o ON o.list_id = l.id
      GROUP BY l.key ORDER BY l.key`,
  );
  const keys = rows.map((r) => r.key);
  assert.ok(keys.includes('gender'), `lists installed: ${keys.join(', ') || 'none'}`);
  assert.ok(keys.includes('blood_group'));
  // Every one arrives with something in it. A list with no options is
  // a dropdown with nothing in it, which is the thing this prevents.
  assert.ok(rows.every((r) => r.options > 0), 'every list has options');
});

test('it refuses to run against production', async () => {
  // The one thing in this file that must never work.
  await assert.rejects(
    () => seed({ NODE_ENV: 'production' }),
    (error) => /must never run against production/.test(String(error.stderr ?? error)),
  );
});
