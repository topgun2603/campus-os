import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Certificates, and the one claim worth a real database: the numbers do not
 * skip.
 *
 * A Postgres sequence would be faster and would not hold this. nextval() is
 * outside transaction control on purpose - it does not roll back - so a
 * failed issue burns a number and the register has a hole in it. "The
 * database allocated it and the transaction failed" is a true answer and not
 * one a school can give an inspector.
 *
 * So the tests that matter here are the ones a unit test cannot express: two
 * sessions issuing at once, and a session that rolls back.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_cert_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let url;
let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const u = new URL(ADMIN);
  u.pathname = `/${dbName}`;
  url = u.toString();
  await migrate({ databaseUrl: url, dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url });
  await db.connect();

  const appUrl = new URL(url);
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

/** A school with a student, a transfer-certificate type and a 2026-27 series. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `cert-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  const code = `C${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'Aarav Sharma', 'enrolled') RETURNING id`,
    [tenant, branch, `A-${stamp}`],
  );

  const type = await db.query(
    `INSERT INTO certificate_type (tenant_id, key, name, code, on_leaving)
     VALUES ($1, 'transfer', 'Transfer certificate', 'TC', true) RETURNING id`,
    [tenant],
  );

  const series = await db.query(
    `INSERT INTO certificate_series (tenant_id, branch_id, type_id, period, prefix)
     VALUES ($1, $2, $3, '2026-27', 'GPS') RETURNING id`,
    [tenant, branch, type.rows[0].id],
  );

  return {
    tenant,
    branch,
    student: s.rows[0].id,
    type: type.rows[0].id,
    series: series.rows[0].id,
  };
}

/** Allocates a number and writes the certificate, in one transaction. */
async function issue(client, s) {
  await client.query('BEGIN');
  try {
    const { rows } = await client.query('SELECT * FROM certificate_next_number($1)', [s.series]);
    await client.query(
      `INSERT INTO certificate
         (tenant_id, branch_id, type_id, series_id, student_id, serial, number)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [s.tenant, s.branch, s.type, s.series, s.student, rows[0].serial, rows[0].number],
    );
    await client.query('COMMIT');
    return rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// ---------------------------------------------------------- the number

test('the first certificate is number one, printed the way a school writes it', async () => {
  const s = await school();
  const first = await issue(db, s);

  assert.equal(first.serial, 1);
  assert.equal(first.number, 'GPS/TC/2026-27/0001');
});

test('numbers run consecutively', async () => {
  const s = await school();
  const got = [];
  for (let i = 0; i < 5; i += 1) got.push((await issue(db, s)).serial);
  assert.deepEqual(got, [1, 2, 3, 4, 5]);
});

test('a failed issue does not burn its number', async () => {
  /*
   * The reason this is a counter row and not a sequence.
   *
   * nextval() is outside transaction control, so a rolled-back issue would
   * leave a hole - and a register that reads 0001, 0003 is a question the
   * school cannot answer.
   */
  const s = await school();
  await issue(db, s);

  await db.query('BEGIN');
  const taken = await db.query('SELECT * FROM certificate_next_number($1)', [s.series]);
  assert.equal(taken.rows[0].serial, 2);
  await db.query('ROLLBACK');

  // The next real one takes 2, not 3.
  const next = await issue(db, s);
  assert.equal(next.serial, 2);
});

test('two sessions issuing at once do not take the same number', async () => {
  /*
   * The race the FOR UPDATE exists for. Without the lock both sessions read
   * the same next_number and one of two things happens: a unique violation,
   * or - if the register had no unique constraint - two certificates with
   * the same number in circulation.
   */
  const s = await school();

  const other = new pg.Client({ connectionString: url });
  await other.connect();
  try {
    const [a, b] = await Promise.all([issue(db, s), issue(other, s)]);
    const serials = [a.serial, b.serial].sort();
    assert.deepEqual(serials, [1, 2], 'two sessions did not get consecutive numbers');
  } finally {
    await other.end();
  }
});

test('each branch, type and year counts separately', async () => {
  const s = await school();

  // Same school, a second campus.
  const other = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [s.tenant, `X${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const otherSeries = await db.query(
    `INSERT INTO certificate_series (tenant_id, branch_id, type_id, period, prefix)
     VALUES ($1, $2, $3, '2026-27', 'GPS2') RETURNING id`,
    [s.tenant, other.rows[0].id, s.type],
  );

  await issue(db, s);
  await issue(db, s);

  const second = await issue(db, {
    ...s,
    branch: other.rows[0].id,
    series: otherSeries.rows[0].id,
  });

  // The second campus starts at one. Two campuses sharing a counter is how
  // their registers collide.
  assert.equal(second.serial, 1);
  assert.equal(second.number, 'GPS2/TC/2026-27/0001');
});

// ------------------------------------------------------ once printed, fixed

test('a number cannot be edited once issued', async () => {
  const s = await school();
  const first = await issue(db, s);

  await assert.rejects(
    db.query("UPDATE certificate SET number = 'GPS/TC/2026-27/9999' WHERE serial = $1", [
      first.serial,
    ]),
    /cannot be changed once issued/,
  );
  await assert.rejects(
    db.query('UPDATE certificate SET serial = 99 WHERE serial = $1', [first.serial]),
    /cannot be changed once issued/,
  );
});

test('a certificate cannot be moved into another series', async () => {
  const s = await school();
  await issue(db, s);

  const otherSeries = await db.query(
    `INSERT INTO certificate_series (tenant_id, branch_id, type_id, period, prefix)
     VALUES ($1, $2, $3, '2027-28', 'GPS') RETURNING id`,
    [s.tenant, s.branch, s.type],
  );

  await assert.rejects(
    db.query('UPDATE certificate SET series_id = $1 WHERE serial = 1', [otherSeries.rows[0].id]),
    /cannot move to another series/,
  );
});

test('a cancelled certificate keeps its number, and the number is not reused', async () => {
  // The other half of gapless: numbers are never skipped and never recycled,
  // so the paper somebody is holding still matches a row.
  const s = await school();
  const first = await issue(db, s);

  await db.query(
    `UPDATE certificate SET cancelled_at = now(), cancelled_reason = 'Issued to the wrong child'
      WHERE serial = $1`,
    [first.serial],
  );

  const next = await issue(db, s);
  assert.equal(next.serial, 2);

  // Scoped to this school's series: every test here shares one database, so
  // an unqualified SELECT counts the certificates the other twelve issued.
  const { rows } = await db.query(
    'SELECT serial, number, cancelled_reason FROM certificate WHERE series_id = $1 ORDER BY serial',
    [s.series],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].number, 'GPS/TC/2026-27/0001');
  assert.equal(rows[0].cancelled_reason, 'Issued to the wrong child');
});

test('a cancellation has a reason, both ways', async () => {
  const s = await school();
  await issue(db, s);

  await assert.rejects(
    db.query('UPDATE certificate SET cancelled_at = now() WHERE serial = 1'),
    /certificate_cancelled_together/,
  );
  await assert.rejects(
    db.query("UPDATE certificate SET cancelled_reason = 'oops' WHERE serial = 1"),
    /certificate_cancelled_together/,
  );
});

test('a certificate cannot be deleted by the application', async () => {
  const s = await school();
  await issue(db, s);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenant]);
    await assert.rejects(
      app.query('DELETE FROM certificate WHERE serial = 1'),
      /permission denied/,
    );
  } finally {
    await app.query('ROLLBACK');
  }
});

test('a hand-written insert cannot duplicate a number', async () => {
  // The allocator is the way in, and this is what catches code that went
  // around it.
  const s = await school();
  const first = await issue(db, s);

  await assert.rejects(
    db.query(
      `INSERT INTO certificate
         (tenant_id, branch_id, type_id, series_id, student_id, serial, number)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [s.tenant, s.branch, s.type, s.series, s.student, first.serial, 'GPS/TC/2026-27/0777'],
    ),
    /certificate_serial_unique/,
  );
});

test('an unknown series is refused rather than silently numbered', async () => {
  await assert.rejects(
    db.query('SELECT * FROM certificate_next_number($1)', [randomUUID()]),
    /No certificate series/,
  );
});

// -------------------------------------------------------------------- RLS

test('a school sees its own register and no other', async () => {
  const mine = await school();
  const theirs = await school();
  await issue(db, mine);
  await issue(db, theirs);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine.tenant]);
    const { rows } = await app.query('SELECT tenant_id FROM certificate');
    assert.ok(rows.length >= 1, 'a school cannot see its own register');
    assert.ok(
      rows.every((r) => r.tenant_id === mine.tenant),
      "another school's certificates are visible",
    );
  } finally {
    await app.query('ROLLBACK');
  }
});
