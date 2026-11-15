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
 * A timetable entry and a section's chat channel sit on their section's
 * campus. S3-DAT-05, migration 0037.
 *
 * Two databases, as student-campus.test.mjs does for 0036. One is migrated to
 * the end and asked what it refuses. The other stops before 0037, is given a
 * lesson and a class group filed under the wrong campus, and is then asked to
 * take 0037 - which has to refuse, name both, and change nothing.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0037';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const suffix = randomUUID().replaceAll('-', '');
const dbName = `campus_os_seccampus_${suffix}`.slice(0, 60);
const oldName = `campus_os_seccampus_old_${suffix}`.slice(0, 60);

const urlFor = (name, user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  if (user) {
    url.username = user;
    url.password = 'campus_os_dev';
  }
  return url.toString();
};

let db;
let before;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.query(`CREATE DATABASE ${oldName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();

  before = await mkdtemp(join(tmpdir(), 'campus-os-before-0037-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (file.endsWith('.sql') && file < THIS_ONE) {
      await copyFile(join(MIGRATIONS, file), join(before, file));
    }
  }
});

test.after(async () => {
  await db?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${oldName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
/**
 * A school with two campuses, and at each a class, a section and a teaching
 * period. Sections are inserted without a branch_id, so the fixture works on
 * a database before 0036's column is filled by the trigger and after.
 */
async function school(client = db) {
  n += 1;
  const one = async (sql, params) => (await client.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `seccampus-${n}-${Date.now().toString(36)}`,
  ]);
  const at = {};
  for (const code of ['NORTH', 'SOUTH']) {
    const branch = await one(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    const classId = await one(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, 8) RETURNING id",
      [tenantId, branch, `Grade 8 ${code}`],
    );
    const section = await one(
      "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
      [tenantId, classId],
    );
    const period = await one(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
       VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25', 'teaching') RETURNING id`,
      [tenantId, branch],
    );
    at[code.toLowerCase()] = { branch, classId, section, period };
  }
  return { tenantId, ...at };
}

/** A Monday first-period lesson, filed under `branch` and its period. */
const lesson = (s, campus, sectionId, client = db) =>
  client.query(
    `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week)
     VALUES ($1, $2, $3, $4, 1) RETURNING id`,
    [s.tenantId, campus.branch, sectionId, campus.period],
  );

/**
 * A section's class group, waiting for a teacher - no moderator needed. A
 * section channel names its audience since 0306; a database migrated only as
 * far as 0036 (`before0306`) has no such column.
 */
const group = (s, branchId, sectionId, name = '8 A', client = db, before0306 = false) =>
  client.query(
    !before0306
      ? `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, audience, name)
         VALUES ($1, $2, 'section', $3, 'pupils', $4) RETURNING id`
      : `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, name)
         VALUES ($1, $2, 'section', $3, $4) RETURNING id`,
    [s.tenantId, branchId, sectionId, name],
  );

async function refused(promise, constraint) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}: ${e.message}`);
    return true;
  });
}

// ------------------------------------------------------------ timetable_entry

test("a lesson cannot be filed at one campus for another campus's section", async () => {
  const s = await school();
  await refused(lesson(s, s.north, s.south.section), 'timetable_entry_section_on_its_campus');
});

test("a lesson on its section's campus is accepted, at either campus", async () => {
  const s = await school();
  await lesson(s, s.north, s.north.section);
  await lesson(s, s.south, s.south.section);
});

test('a lesson cannot be moved to a section on another campus', async () => {
  const s = await school();
  const { rows } = await lesson(s, s.north, s.north.section);
  await refused(
    db.query('UPDATE timetable_entry SET section_id = $2 WHERE id = $1', [rows[0].id, s.south.section]),
    'timetable_entry_section_on_its_campus',
  );
});

test("a class with a timetable cannot move campus out from under it", async () => {
  const s = await school();
  await lesson(s, s.north, s.north.section);
  await refused(
    db.query('UPDATE class SET branch_id = $2 WHERE id = $1', [s.north.classId, s.south.branch]),
    'timetable_entry_section_on_its_campus',
  );
});

test('dissolving a section still takes its timetable with it', async () => {
  const s = await school();
  const { rows } = await lesson(s, s.north, s.north.section);
  await db.query('DELETE FROM section WHERE id = $1', [s.north.section]);
  const left = await db.query('SELECT count(*)::int AS c FROM timetable_entry WHERE id = $1', [rows[0].id]);
  assert.equal(left.rows[0].c, 0);
});

// --------------------------------------------------------------- chat_channel

test("a class group cannot be filed at one campus for another campus's section", async () => {
  const s = await school();
  await refused(group(s, s.north.branch, s.south.section), 'chat_channel_section_on_its_campus');
});

test("a class group on its section's campus is accepted, at either campus", async () => {
  const s = await school();
  await group(s, s.north.branch, s.north.section);
  await group(s, s.south.branch, s.south.section);
});

test('a channel about no section may be at any campus', async () => {
  const s = await school();
  for (const branchId of [s.north.branch, s.south.branch]) {
    await db.query(
      "INSERT INTO chat_channel (tenant_id, branch_id, kind, name) VALUES ($1, $2, 'group', 'Robotics')",
      [s.tenantId, branchId],
    );
  }
});

test('a class with a class group cannot move campus out from under it', async () => {
  const s = await school();
  await group(s, s.north.branch, s.north.section);
  await refused(
    db.query('UPDATE class SET branch_id = $2 WHERE id = $1', [s.north.classId, s.south.branch]),
    'chat_channel_section_on_its_campus',
  );
});

// ----------------------------------------------------------- across schools

test("another school's section is still refused as another school's", async () => {
  const a = await school();
  const b = await school();
  await refused(
    db.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week)
       VALUES ($1, $2, $3, $4, 1)`,
      [a.tenantId, a.north.branch, b.north.section, a.north.period],
    ),
    'timetable_entry_section_fk',
  );
  await refused(group(a, a.north.branch, b.north.section), 'chat_channel_section_same_tenant');
});

test('as the application, the rule holds and another school is still zero rows', async () => {
  const a = await school();
  const b = await school();
  await lesson(b, b.north, b.north.section);
  await group(b, b.north.branch, b.north.section);

  const app = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [a.tenantId]);

    for (const table of ['timetable_entry', 'chat_channel']) {
      const { rows } = await app.query(`SELECT count(*)::int AS c FROM ${table} WHERE tenant_id = $1`, [
        b.tenantId,
      ]);
      assert.equal(rows[0].c, 0, `${table}: another school's rows are not there`);
    }

    await app.query('SAVEPOINT s');
    await refused(lesson(a, a.north, a.south.section, app), 'timetable_entry_section_on_its_campus');
    await app.query('ROLLBACK TO SAVEPOINT s');
    await refused(group(a, a.north.branch, a.south.section, '8 A', app), 'chat_channel_section_on_its_campus');
    await app.query('ROLLBACK TO SAVEPOINT s');
    await lesson(a, a.south, a.south.section, app);
    await group(a, a.south.branch, a.south.section, '8 A', app);
  } finally {
    await app.query('ROLLBACK').catch(() => undefined);
    await app.end();
  }
});

test('row level security is still enabled and forced on section, timetable_entry and chat_channel', async () => {
  const { rows } = await db.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname IN ('section', 'timetable_entry', 'chat_channel') AND relkind = 'r' ORDER BY relname`,
  );
  assert.deepEqual(
    rows.map((r) => [r.relname, r.relrowsecurity, r.relforcerowsecurity]),
    [
      ['chat_channel', true, true],
      ['section', true, true],
      ['timetable_entry', true, true],
    ],
  );
});

// ------------------------------------------- a database that already exists

test('0037 refuses a database with a lesson and a group on the wrong campus, and changes nothing', async () => {
  const url = urlFor(oldName);
  await migrate({ databaseUrl: url, dir: before });

  const old = new pg.Client({ connectionString: url });
  await old.connect();
  try {
    const s = await school(old);
    // North's period, south's section: the row 0037 exists to stop.
    const wrongLesson = (await lesson(s, s.north, s.south.section, old)).rows[0].id;
    const rightLesson = (await lesson(s, s.north, s.north.section, old)).rows[0].id;
    const wrongGroup = (await group(s, s.north.branch, s.south.section, 'WRONG-8A', old, true)).rows[0].id;
    const rightGroup = (await group(s, s.north.branch, s.north.section, 'RIGHT-8A', old, true)).rows[0].id;

    const snapshot = async () => ({
      lessons: (await old.query('SELECT * FROM timetable_entry ORDER BY id')).rows,
      channels: (await old.query('SELECT * FROM chat_channel ORDER BY id')).rows,
    });
    const then = await snapshot();

    await assert.rejects(
      () => migrate({ databaseUrl: url, dir: MIGRATIONS }),
      (e) => {
        assert.match(e.message, /Migration 0037/);
        assert.match(e.message, /1 timetable entr\(ies\) and 1 chat channel\(s\) are on another campus/);
        assert.match(e.message, /Nothing was changed/);
        assert.ok(e.message.includes(wrongLesson), 'the lesson is named');
        assert.ok(e.message.includes(wrongGroup), 'the channel is named');
        assert.ok(e.message.includes('WRONG-8A'), 'by its name too');
        assert.ok(!e.message.includes(rightLesson), 'and only the rows that are wrong');
        assert.ok(!e.message.includes(rightGroup));
        return true;
      },
    );

    const ledger = await old.query("SELECT count(*)::int AS c FROM schema_migration WHERE version = '0037'");
    assert.equal(ledger.rows[0].c, 0);
    const constraints = await old.query(
      `SELECT count(*)::int AS c FROM pg_constraint
        WHERE conname IN ('timetable_entry_section_on_its_campus', 'chat_channel_section_on_its_campus')`,
    );
    assert.equal(constraints.rows[0].c, 0);
    assert.deepEqual(await snapshot(), then, 'not one row rewritten');
    const forced = await old.query(
      `SELECT bool_and(relforcerowsecurity) AS f FROM pg_class
        WHERE relname IN ('section', 'timetable_entry', 'chat_channel') AND relkind = 'r'`,
    );
    assert.equal(forced.rows[0].f, true);

    // The school corrects both; the migration then goes through.
    await old.query('DELETE FROM timetable_entry WHERE id = $1', [rightLesson]);
    await old.query('UPDATE timetable_entry SET section_id = $2 WHERE id = $1', [wrongLesson, s.north.section]);
    await old.query('UPDATE chat_channel SET branch_id = $2 WHERE id = $1', [wrongGroup, s.south.branch]);

    const { applied } = await migrate({ databaseUrl: url, dir: MIGRATIONS });
    assert.ok(applied.some((m) => m.version === THIS_ONE));

    await refused(lesson(s, s.south, s.north.section, old), 'timetable_entry_section_on_its_campus');
  } finally {
    await old.end();
  }
});
