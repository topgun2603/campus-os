import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A student's section is on the student's campus. S1-API-26, migration 0036.
 *
 * Two databases. One is migrated to the end and asked what it refuses. The
 * other stops at 0035, is given a child already sitting in another campus's
 * section - the row 0036 exists to stop - and is then asked to take 0036,
 * which has to refuse, name the child, and leave everything as it was.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0036';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const suffix = randomUUID().replaceAll('-', '');
const dbName = `ai_school_campus_${suffix}`.slice(0, 60);
const oldName = `ai_school_campus_old_${suffix}`.slice(0, 60);

const urlFor = (name, user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  if (user) {
    url.username = user;
    url.password = 'ai_school_dev';
  }
  return url.toString();
};

let db;
let before0036;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.query(`CREATE DATABASE ${oldName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();

  // Every migration before this one, as a directory of its own: the database
  // a school is running today.
  before0036 = await mkdtemp(join(tmpdir(), 'ai-school-before-0036-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (file.endsWith('.sql') && file < THIS_ONE) {
      await copyFile(join(MIGRATIONS, file), join(before0036, file));
    }
  }
});

test.after(async () => {
  await db?.end();
  if (before0036) await rm(before0036, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${oldName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
/**
 * A school with two campuses, a class and a section at each, and nobody
 * enrolled. Inserted without a branch_id on section, as every caller before
 * 0036 does.
 */
async function school(client = db) {
  n += 1;
  const one = async (sql, params) => (await client.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `campus-${n}-${Date.now().toString(36)}`,
  ]);
  const branch = async (code) =>
    one('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code]);
  const north = await branch('NORTH');
  const south = await branch('SOUTH');

  const classAt = (branchId, name) =>
    one(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, 8) RETURNING id",
      [tenantId, branchId, name],
    );
  const northClass = await classAt(north, 'Grade 8');
  const southClass = await classAt(south, 'Grade 9');

  const sectionOf = (classId, name) =>
    one('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
      tenantId,
      classId,
      name,
    ]);

  return {
    tenantId,
    north,
    south,
    northClass,
    southClass,
    northSection: await sectionOf(northClass, 'A'),
    southSection: await sectionOf(southClass, 'S'),
  };
}

const admit = (s, branchId, sectionId, admissionNo = `S-${randomUUID().slice(0, 8)}`, client = db) =>
  client.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'A Child', $4) RETURNING id`,
    [s.tenantId, branchId, admissionNo, sectionId],
  );

async function refused(promise, constraint) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}: ${e.message}`);
    return true;
  });
}

// ------------------------------------------------------------ the rule

test("a student cannot be admitted at one campus into another campus's section", async () => {
  const s = await school();
  await refused(admit(s, s.north, s.southSection), 'student_section_on_its_campus');

  const { rows } = await db.query('SELECT count(*)::int AS c FROM student WHERE tenant_id = $1', [s.tenantId]);
  assert.equal(rows[0].c, 0, 'nothing landed');
});

test("a student's section and campus agreeing is accepted, at either campus", async () => {
  const s = await school();
  await admit(s, s.north, s.northSection);
  await admit(s, s.south, s.southSection);
});

test('an unplaced student may be at any campus of the school', async () => {
  const s = await school();
  // MATCH SIMPLE: no section, nothing to agree with.
  await admit(s, s.north, null);
  await admit(s, s.south, null);
});

test('a placed student cannot be moved into a section on another campus', async () => {
  const s = await school();
  const { rows } = await admit(s, s.north, s.northSection);
  await refused(
    db.query('UPDATE student SET section_id = $2 WHERE id = $1', [rows[0].id, s.southSection]),
    'student_section_on_its_campus',
  );
});

test('a placed student cannot change campus and leave their section behind', async () => {
  const s = await school();
  const { rows } = await admit(s, s.north, s.northSection);
  await refused(
    db.query('UPDATE student SET branch_id = $2 WHERE id = $1', [rows[0].id, s.south]),
    'student_section_on_its_campus',
  );

  // Both together is a transfer, and is consistent.
  await db.query('UPDATE student SET branch_id = $2, section_id = $3 WHERE id = $1', [
    rows[0].id,
    s.south,
    s.southSection,
  ]);
});

// ------------------------------------------------- the section's campus

test("a section takes its class's campus when the insert does not name one", async () => {
  const s = await school();
  const { rows } = await db.query('SELECT id, branch_id FROM section WHERE id = ANY($1)', [
    [s.northSection, s.southSection],
  ]);
  const of = Object.fromEntries(rows.map((r) => [r.id, r.branch_id]));
  assert.equal(of[s.northSection], s.north);
  assert.equal(of[s.southSection], s.south);
});

test("a section naming a campus other than its class's is refused", async () => {
  const s = await school();
  await refused(
    db.query("INSERT INTO section (tenant_id, branch_id, class_id, name) VALUES ($1, $2, $3, 'B')", [
      s.tenantId,
      s.south,
      s.northClass,
    ]),
    'section_class_on_its_campus',
  );
  // Naming the right one is fine.
  await db.query("INSERT INTO section (tenant_id, branch_id, class_id, name) VALUES ($1, $2, $3, 'B')", [
    s.tenantId,
    s.north,
    s.northClass,
  ]);
});

test('a section cannot be moved to a class on another campus by changing class_id', async () => {
  const s = await school();
  await refused(
    db.query('UPDATE section SET class_id = $2 WHERE id = $1', [s.northSection, s.southClass]),
    'section_class_on_its_campus',
  );
});

test('an empty class may move campus, and its sections go with it', async () => {
  const s = await school();
  await db.query('UPDATE class SET branch_id = $2 WHERE id = $1', [s.northClass, s.south]);
  const { rows } = await db.query('SELECT branch_id FROM section WHERE id = $1', [s.northSection]);
  assert.equal(rows[0].branch_id, s.south, 'ON UPDATE CASCADE');
});

test('a class with a child in it cannot move campus out from under them', async () => {
  const s = await school();
  await admit(s, s.north, s.northSection);
  await refused(
    db.query('UPDATE class SET branch_id = $2 WHERE id = $1', [s.northClass, s.south]),
    'student_section_on_its_campus',
  );
});

test('dissolving a section leaves its children unplaced, at their own campus', async () => {
  const s = await school();
  const { rows } = await admit(s, s.north, s.northSection);
  await db.query('DELETE FROM section WHERE id = $1', [s.northSection]);
  const after = await db.query('SELECT branch_id, section_id FROM student WHERE id = $1', [rows[0].id]);
  assert.deepEqual(after.rows[0], { branch_id: s.north, section_id: null });
});

// ----------------------------------------------------- across schools

test("another school's section is still refused as another school's", async () => {
  const a = await school();
  const b = await school();
  await refused(admit(a, a.north, b.northSection), 'student_section_same_tenant');
  await refused(
    db.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'X')", [a.tenantId, b.northClass]),
    'section_class_same_tenant',
  );
});

test('as the application, the rule holds and another school is still zero rows', async () => {
  const a = await school();
  const b = await school();
  await admit(b, b.north, b.northSection);

  const app = new pg.Client({ connectionString: urlFor(dbName, 'ai_school_app') });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [a.tenantId]);

    // Row level security still narrows all three tables to this school.
    for (const table of ['class', 'section', 'student']) {
      const { rows } = await app.query(`SELECT count(*)::int AS c FROM ${table} WHERE tenant_id = $1`, [
        b.tenantId,
      ]);
      assert.equal(rows[0].c, 0, `${table}: another school's rows are not there`);
    }

    // A section inserted by the application gets its campus from the class.
    const { rows } = await app.query(
      "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'C') RETURNING branch_id",
      [a.tenantId, a.southClass],
    );
    assert.equal(rows[0].branch_id, a.south);

    await app.query('SAVEPOINT s');
    await refused(admit(a, a.north, a.southSection, 'APP-1', app), 'student_section_on_its_campus');
    await app.query('ROLLBACK TO SAVEPOINT s');
    await admit(a, a.south, a.southSection, 'APP-2', app);
  } finally {
    await app.query('ROLLBACK').catch(() => undefined);
    await app.end();
  }
});

test('row level security is still enabled and forced on class, section and student', async () => {
  // The migration takes FORCE off while it reads every school, and has to put
  // it back. Left off, the owner would read through every policy.
  const { rows } = await db.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname IN ('class', 'section', 'student') AND relkind = 'r' ORDER BY relname`,
  );
  assert.deepEqual(
    rows.map((r) => [r.relname, r.relrowsecurity, r.relforcerowsecurity]),
    [
      ['class', true, true],
      ['section', true, true],
      ['student', true, true],
    ],
  );
});

// ------------------------------------------- a database that already exists

test('0036 refuses a database that already has a child on the wrong campus, and changes nothing', async () => {
  const url = urlFor(oldName);
  await migrate({ databaseUrl: url, dir: before0036 });

  const old = new pg.Client({ connectionString: url });
  await old.connect();
  try {
    const s = await school(old);
    const wrong = (await admit(s, s.north, s.southSection, 'WRONG-1', old)).rows[0].id;
    const right = (await admit(s, s.south, s.southSection, 'RIGHT-1', old)).rows[0].id;
    await admit(s, s.north, null, 'UNPLACED-1', old);

    const snapshot = async () => ({
      students: (await old.query('SELECT * FROM student ORDER BY id')).rows,
      sections: (await old.query('SELECT * FROM section ORDER BY id')).rows,
    });
    const then = await snapshot();

    await assert.rejects(
      () => migrate({ databaseUrl: url, dir: MIGRATIONS }),
      (e) => {
        assert.match(e.message, /Migration 0036/);
        assert.match(e.message, /1 student\(s\) sit in a section on another campus/);
        assert.match(e.message, /Nothing was changed/);
        assert.ok(e.message.includes(wrong), 'the child is named');
        assert.ok(e.message.includes('WRONG-1'), 'by admission number too');
        assert.ok(!e.message.includes(right), 'and only the child who is wrong');
        return true;
      },
    );

    // Rolled back whole: no ledger row, no column, no constraint, the rows
    // exactly as they were - and FORCE back on.
    const ledger = await old.query("SELECT count(*)::int AS c FROM schema_migration WHERE version = '0036'");
    assert.equal(ledger.rows[0].c, 0);
    const column = await old.query(
      "SELECT count(*)::int AS c FROM information_schema.columns WHERE table_name = 'section' AND column_name = 'branch_id'",
    );
    assert.equal(column.rows[0].c, 0);
    assert.deepEqual(await snapshot(), then, 'not one row rewritten');
    const forced = await old.query(
      "SELECT bool_and(relforcerowsecurity) AS f FROM pg_class WHERE relname IN ('class', 'section', 'student') AND relkind = 'r'",
    );
    assert.equal(forced.rows[0].f, true);

    // The school fixes the child; the migration then goes through, fills the
    // sections' campus and leaves their updated_at alone.
    await old.query('UPDATE student SET branch_id = $2 WHERE id = $1', [wrong, s.south]);
    const sectionsBefore = (await old.query('SELECT id, updated_at FROM section ORDER BY id')).rows;

    const { applied } = await migrate({ databaseUrl: url, dir: MIGRATIONS });
    assert.ok(applied.some((m) => m.version === THIS_ONE));

    const sections = (await old.query('SELECT id, branch_id, updated_at FROM section ORDER BY id')).rows;
    assert.deepEqual(
      sections.map((r) => [r.id, r.updated_at]),
      sectionsBefore.map((r) => [r.id, r.updated_at]),
      'updated_at is not moved by the backfill',
    );
    const of = Object.fromEntries(sections.map((r) => [r.id, r.branch_id]));
    assert.equal(of[s.northSection], s.north);
    assert.equal(of[s.southSection], s.south);

    await refused(admit(s, s.north, s.southSection, 'WRONG-2', old), 'student_section_on_its_campus');
  } finally {
    await old.end();
  }
});
