import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The lists a school picks from.
 *
 * The distinction this schema exists to hold is between reference
 * data, which is a school's, and application state, which is ours: a
 * payroll run is draft, approved or paid and code branches on those
 * words, so they stay in CHECK constraints. Gender and category do
 * not, so they live here and adding one stops being a deploy.
 *
 * The tests are about the consequence of records pointing at an
 * option by value rather than by id. That is what lets a school fix a
 * spelling without rewriting every row, and it is why an option is
 * retired rather than deleted.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_lookup_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
const school = async () => {
  n += 1;
  const { rows } = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `look-${n}-${Date.now().toString(36)}`,
  ]);
  return rows[0].id;
};

const list = (tenant, over = {}) =>
  db.query(
    `INSERT INTO lookup_list (tenant_id, key, name, description, system)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      tenant,
      over.key ?? 'gender',
      over.name ?? 'Gender',
      over.description ?? null,
      over.system ?? true,
    ],
  );

const option = (tenant, listId, over = {}) =>
  db.query(
    `INSERT INTO lookup_option (tenant_id, list_id, value, label, ordinal, active)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      tenant,
      listId,
      over.value ?? 'female',
      over.label ?? 'Female',
      over.ordinal ?? 0,
      over.active ?? true,
    ],
  );

test('a list is a key the product asks for and a name the school changes', async () => {
  const t = await school();
  const { rows } = await list(t, { key: 'gender', name: 'Gender' });
  await db.query('UPDATE lookup_list SET name = $2 WHERE id = $1', [rows[0].id, 'Sex']);

  const got = await db.query('SELECT key, name FROM lookup_list WHERE id = $1', [rows[0].id]);
  // The key is what the student form asks for. Renaming the heading
  // must not break it.
  assert.equal(got.rows[0].key, 'gender');
  assert.equal(got.rows[0].name, 'Sex');
});

test('one key per school, and two schools may both have gender', async () => {
  const mine = await school();
  const theirs = await school();
  await list(mine, { key: 'gender' });
  await assert.rejects(list(mine, { key: 'gender' }), /lookup_list_tenant_key/);
  await list(theirs, { key: 'gender' });
});

test('a key is a key, not a heading', async () => {
  // It goes in a URL and in code. "Blood Group" would work until
  // somebody typed it with a different capital.
  const t = await school();
  await assert.rejects(list(t, { key: 'Blood Group' }), /lookup_list_key_shape/);
});

test('an option stores a value and shows a label, and they are not the same thing', async () => {
  /*
   * `student.gender` holds the value. The label is what a person
   * reads, and correcting it must not rewrite a single student row.
   */
  const t = await school();
  const l = await list(t);
  const o = await option(t, l.rows[0].id, { value: 'female', label: 'Femail' });

  await db.query('UPDATE lookup_option SET label = $2 WHERE id = $1', [o.rows[0].id, 'Female']);
  const got = await db.query('SELECT value, label FROM lookup_option WHERE id = $1', [o.rows[0].id]);
  assert.equal(got.rows[0].value, 'female');
  assert.equal(got.rows[0].label, 'Female');
});

test('two options in one list cannot store the same value', async () => {
  // Two ways to say one fact, and a report that counts them apart.
  const t = await school();
  const l = await list(t);
  await option(t, l.rows[0].id, { value: 'female' });
  await assert.rejects(
    option(t, l.rows[0].id, { value: 'female', label: 'Female (duplicate)' }),
    /lookup_option_unique_value/,
  );
});

test('an option is retired rather than removed, and stays readable', async () => {
  /*
   * The whole reason `active` exists. A school stops offering a
   * category; every student already recorded with it still reads
   * correctly, because the row is still there to explain the value.
   */
  const t = await school();
  const l = await list(t, { key: 'student_category' });
  const o = await option(t, l.rows[0].id, { value: 'obc', label: 'OBC' });

  await db.query('UPDATE lookup_option SET active = false WHERE id = $1', [o.rows[0].id]);

  const offered = await db.query(
    'SELECT count(*)::int AS n FROM lookup_option WHERE list_id = $1 AND active',
    [l.rows[0].id],
  );
  const all = await db.query('SELECT label FROM lookup_option WHERE list_id = $1', [l.rows[0].id]);
  assert.equal(offered.rows[0].n, 0, 'a form offers nothing');
  assert.equal(all.rows[0].label, 'OBC', 'and a record holding it is still explainable');
});

test('a list cannot borrow another school’s options', async () => {
  const mine = await school();
  const theirs = await school();
  const l = await list(theirs);
  await assert.rejects(option(mine, l.rows[0].id), /foreign key|fkey/i);
});

test('deleting a list takes its options with it', async () => {
  // A school's own list, deleted on purpose. Leaving the options
  // behind would leave rows pointing at a list that is gone.
  const t = await school();
  const l = await list(t, { key: 'uniform_size', system: false });
  await option(t, l.rows[0].id, { value: 'small' });

  await db.query('DELETE FROM lookup_list WHERE id = $1', [l.rows[0].id]);
  const left = await db.query('SELECT count(*)::int AS n FROM lookup_option WHERE list_id = $1', [
    l.rows[0].id,
  ]);
  assert.equal(left.rows[0].n, 0);
});

test('a school sees its own lists and no other', async () => {
  const mine = await school();
  const theirs = await school();
  await list(mine, { key: 'gender', name: 'Mine' });
  await list(theirs, { key: 'gender', name: 'Theirs' });

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine]);
  const { rows } = await app.query('SELECT name FROM lookup_list');
  await app.query('ROLLBACK');

  assert.deepEqual(
    rows.map((r) => r.name),
    ['Mine'],
  );
});
