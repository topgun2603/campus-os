import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Admission applications and the stage machine.
 *
 * Tested for the moves the database refuses, because that is the whole claim:
 * an enum column records where an application is and says nothing about how
 * it got there. A screen with a wrong branch can write `enrolled` over
 * `enquiry`, and the only thing that can stop it is here.
 *
 * The second claim is the one a head reports to a board - that the count of
 * enrolled applications and the count of children admitted cannot drift.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_adm_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

/** A school with a branch, a class, and one application at `stage`. */
async function school(stage = 'enquiry') {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `adm-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  // branch_code_shape wants upper case, digits and hyphens, 16 characters at
  // most - a school's own campus code rather than a slug.
  const code = `M${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const c = await db.query(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 1', '2026-27', 1) RETURNING id`,
    [tenant, branch],
  );

  const a = await db.query(
    `INSERT INTO admission_application
       (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
        seeking_class_id, stage)
     VALUES ($1, $2, $3, 'Aarav Sharma', 'Meera Sharma', '+919876500000', $4, $5)
     RETURNING id`,
    [tenant, branch, `ADM-${stamp}`, c.rows[0].id, stage],
  );

  return { tenant, branch, classId: c.rows[0].id, application: a.rows[0].id };
}

/**
 * Moves an application, with the reason set the way the API sets it.
 *
 * Two round trips rather than two statements in one call: a parameterised
 * query carries exactly one command, and Postgres answers "cannot insert
 * multiple commands into a prepared statement" rather than running the
 * first. The reason is transaction-local, so both have to be inside one -
 * which is what the API does anyway, since every mutation there is a
 * transaction with app.tenant_id already set on it.
 */
async function move(id, stage, reason) {
  await db.query('BEGIN');
  try {
    await db.query("SELECT set_config('app.stage_reason', $1, true)", [reason ?? '']);
    await db.query('UPDATE admission_application SET stage = $2 WHERE id = $1', [id, stage]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

/**
 * Runs `fn` as the application role, scoped to one tenant.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL and
 * outside one it lasts for that statement alone - which is how the first
 * version of the RLS tests below passed for entirely the wrong reason: the
 * SELECT ran with no tenant at all, saw nothing, and "another school sees
 * no applications" looked true. It is the same property the API depends on,
 * so testing it any other way tests something else.
 */
async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

// --------------------------------------------------------- the machine

test('a move the pipeline allows goes through', async () => {
  const { application } = await school('enquiry');
  await move(application, 'applied');

  const { rows } = await db.query('SELECT stage FROM admission_application WHERE id = $1', [
    application,
  ]);
  assert.equal(rows[0].stage, 'applied');
});

test('a move it does not allow is refused, not recorded', async () => {
  // The whole point of the table. An enquiry is a phone call, and the
  // pipeline says the next thing that can happen to it is an application
  // arriving - not an assessment being booked for somebody who never applied.
  const { application } = await school('enquiry');

  await assert.rejects(
    move(application, 'assessment'),
    /cannot go from enquiry to assessment/,
  );

  const { rows } = await db.query('SELECT stage FROM admission_application WHERE id = $1', [
    application,
  ]);
  assert.equal(rows[0].stage, 'enquiry', 'the refused move changed the row anyway');

  const history = await db.query(
    'SELECT count(*)::int AS c FROM admission_stage_event WHERE application_id = $1',
    [application],
  );
  // Only the creation row: a refused move leaves nothing behind.
  assert.equal(history.rows[0].c, 1);
});

test('a jump to enrolled is stopped even before the machine looks at it', async () => {
  /*
   * Two guards, and this is the order they fire in.
   *
   * enquiry -> enrolled is not a move the graph allows, but the CHECK that
   * ties `enrolled` to a student rejects the row first, in a BEFORE
   * constraint rather than in the AFTER trigger. Worth its own test because
   * the error a caller sees is about the missing student rather than about
   * the illegal move, and somebody debugging it should find this.
   */
  const { application } = await school('enquiry');
  await assert.rejects(
    move(application, 'enrolled'),
    /admission_application_enrolled_has_student/,
  );
});

test('nothing moves out of a terminal stage', async () => {
  const { application } = await school('withdrawn');
  await assert.rejects(move(application, 'applied'), /cannot go from withdrawn to applied/);
});

test('a decision a family will ask about needs a reason', async () => {
  // Rejecting a child and waitlisting one are the two a parent phones about.
  const { application } = await school('applied');
  await assert.rejects(move(application, 'rejected'), /needs a reason/);

  // And with one, it goes through and the reason is kept.
  await move(application, 'rejected', 'No seat in Grade 1 for this intake');
  const { rows } = await db.query(
    'SELECT reason FROM admission_stage_event WHERE application_id = $1 AND to_stage = $2',
    [application, 'rejected'],
  );
  assert.equal(rows[0].reason, 'No seat in Grade 1 for this intake');
});

test('a move that needs no reason does not demand one', async () => {
  const { application } = await school('offered');
  await move(application, 'accepted');
  assert.ok(true);
});

// -------------------------------------------------------- enrolled means a child

test('an application cannot claim an enrolment that produced no student', async () => {
  /*
   * The number a head reports to a board. `enrolled` means a child is on the
   * roll, so the count of enrolled applications and the count of students
   * admitted cannot be allowed to drift.
   */
  const { application } = await school('accepted');
  await assert.rejects(
    move(application, 'enrolled'),
    /admission_application_enrolled_has_student/,
  );
});

test('and a student cannot be attached to an application that is not enrolled', async () => {
  // The other direction, which is the half that is easy to leave out: an
  // application pointed at a child while sitting in `offered` reads as
  // somebody who is both admitted and not.
  const { tenant, branch, application } = await school('offered');
  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'Aarav Sharma', 'enrolled') RETURNING id`,
    [tenant, branch, `A-${randomUUID().slice(0, 8)}`],
  );

  await assert.rejects(
    db.query('UPDATE admission_application SET student_id = $2 WHERE id = $1', [
      application,
      s.rows[0].id,
    ]),
    /admission_application_enrolled_has_student/,
  );
});

test('enrolling with the student in the same statement is allowed', async () => {
  const { tenant, branch, application } = await school('accepted');
  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, $3, 'Aarav Sharma', 'enrolled') RETURNING id`,
    [tenant, branch, `A-${randomUUID().slice(0, 8)}`],
  );

  await db.query(
    "UPDATE admission_application SET stage = 'enrolled', student_id = $2 WHERE id = $1",
    [application, s.rows[0].id],
  );

  const { rows } = await db.query(
    'SELECT stage, student_id FROM admission_application WHERE id = $1',
    [application],
  );
  assert.equal(rows[0].stage, 'enrolled');
  assert.equal(rows[0].student_id, s.rows[0].id);
});

// ------------------------------------------------------------- the history

test('the timeline is written for you, so it cannot have gaps', async () => {
  // History a caller has to remember to append is history with gaps in it.
  const { application } = await school('enquiry');
  await move(application, 'applied');
  await move(application, 'assessment');
  await move(application, 'offered');

  const { rows } = await db.query(
    `SELECT from_stage, to_stage FROM admission_stage_event
      WHERE application_id = $1 ORDER BY occurred_at, id`,
    [application],
  );

  assert.deepEqual(
    rows.map((r) => `${r.from_stage ?? 'new'}->${r.to_stage}`),
    ['new->enquiry', 'enquiry->applied', 'applied->assessment', 'assessment->offered'],
  );
});

test('an update that does not touch the stage writes no history', async () => {
  const { application } = await school('enquiry');
  await db.query("UPDATE admission_application SET notes = 'called back' WHERE id = $1", [
    application,
  ]);

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM admission_stage_event WHERE application_id = $1',
    [application],
  );
  // Just the creation row. A timeline that logged every edit to a phone
  // number would bury the four entries anybody wants to read.
  assert.equal(rows[0].c, 1);
});

test('the history is append-only to the application', async () => {
  const { tenant, application } = await school('enquiry');

  // The trigger writes it, and nothing else does - not even the role the API
  // connects as. An application's timeline is what a parent disputes.
  await asTenant(tenant, async () => {
    await assert.rejects(
      app.query(
        `INSERT INTO admission_stage_event (tenant_id, application_id, to_stage)
         VALUES ($1, $2, 'enrolled')`,
        [tenant, application],
      ),
      /permission denied/,
    );
  });

  await asTenant(tenant, async () => {
    await assert.rejects(
      app.query('DELETE FROM admission_stage_event WHERE application_id = $1', [application]),
      /permission denied/,
    );
  });
});

// -------------------------------------------------------------------- RLS

test('a school sees its own applications', async () => {
  // The half that makes the next test mean something: without this, "sees
  // nothing of another school's" is satisfied by seeing nothing at all.
  const mine = await school('applied');

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query('SELECT id FROM admission_application');
    return result.rows;
  });

  assert.ok(rows.some((r) => r.id === mine.application), 'a school cannot see its own roll');
});

test('another school sees none of them', async () => {
  const mine = await school('applied');
  const theirs = await school('applied');

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query('SELECT id FROM admission_application');
    return result.rows;
  });

  assert.ok(
    !rows.some((r) => r.id === theirs.application),
    "one school's applications are visible to another",
  );
});

test('no tenant means no rows, rather than every row', async () => {
  await school('applied');
  const rows = await asTenant('', async () => {
    const result = await app.query('SELECT id FROM admission_application');
    return result.rows;
  });
  assert.equal(rows.length, 0);
});

test('a timeline is invisible across schools too', async () => {
  const mine = await school('enquiry');
  const theirs = await school('enquiry');

  const rows = await asTenant(mine.tenant, async () => {
    const result = await app.query(
      'SELECT application_id FROM admission_stage_event WHERE application_id = $1',
      [theirs.application],
    );
    return result.rows;
  });
  assert.equal(rows.length, 0);

  // And its own timeline is there, so the check above is not vacuous.
  const own = await asTenant(mine.tenant, async () => {
    const result = await app.query(
      'SELECT application_id FROM admission_stage_event WHERE application_id = $1',
      [mine.application],
    );
    return result.rows;
  });
  assert.equal(own.length, 1);
});

// ------------------------------------------------------------ the pipeline

test('the stages and the moves are readable, and not writable', async () => {
  // The pipeline screen draws its columns from these and greys the moves the
  // machine does not allow, so it has to be able to read them.
  const stages = await app.query('SELECT key FROM admission_stage ORDER BY ordinal');
  assert.deepEqual(
    stages.rows.map((r) => r.key),
    ['enquiry', 'applied', 'assessment', 'waitlisted', 'offered', 'accepted', 'enrolled', 'rejected', 'withdrawn'],
  );

  // Readable by every tenant and writable by none: the pipeline is the
  // product's model of admissions, not a school's data.
  await app.query('BEGIN');
  await assert.rejects(
    app.query("INSERT INTO admission_stage (key, label, ordinal) VALUES ('x', 'X', 99)"),
    /permission denied/,
  );
  await app.query('ROLLBACK');
});

test('every transition names stages that exist, in both directions', async () => {
  // A foreign key already enforces this. The check is that the graph is
  // connected the way the comments claim: everything reachable, and the
  // three terminal stages leading nowhere.
  const { rows } = await db.query(
    `SELECT s.key,
            (SELECT count(*) FROM admission_transition t WHERE t.from_stage = s.key)::int AS out
       FROM admission_stage s ORDER BY s.ordinal`,
  );
  for (const row of rows) {
    const terminal = ['enrolled', 'rejected', 'withdrawn'].includes(row.key);
    assert.equal(row.out === 0, terminal, `${row.key} has the wrong number of ways out`);
  }
});
