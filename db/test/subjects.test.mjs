import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Subjects, and which classes take them.
 *
 * The timetable is the first thing that cannot be built without this table, and
 * a solver will read `class_subject` to ask "how many periods does 8-B owe
 * Physics". That makes two things worth proving here rather than discovering
 * under a solver's deadline.
 *
 * The first is isolation. A subject carries tenant_id and branch_id and the
 * join row carries tenant_id, and the claim is the same one the rest of the
 * schema makes: a query that forgets the school sees nothing, and a write that
 * names another school is refused. The join table is the one that would leak
 * quietly - a subject row with the wrong tenant is obvious on a subject list,
 * but "8-B takes Physics" where 8-B belongs to another school is a row nobody
 * looks at until a timetable prints.
 *
 * The second is that the join really is a join. Both directions are tested -
 * one subject across two classes, one class across two subjects - because the
 * alternative design this table exists to avoid is a column holding a list,
 * and a test that only ever attaches one of each would pass against it.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_subj_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

/** Owner connection: creates fixtures, and is exempt from the policies. */
let db;
/** What the API uses - campus_os_app, which owns nothing. */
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

/**
 * A school with one branch and one class, created by the owner connection.
 *
 * Every call makes a fresh tenant, so a test can assert an exact count for its
 * own school without caring what the rest of the file left behind.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `subj-${stamp}`,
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

  const classId = await klass(tenant, branch, 'Grade 8', 8);
  return { tenant, branch, classId };
}

/** Another class in the same school. Deliberately without a section: a section
 *  holds a class down with ON DELETE RESTRICT, and two tests here delete one. */
async function klass(tenant, branch, name, ordinal) {
  const { rows } = await db.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
    [tenant, branch, name, ordinal],
  );
  return rows[0].id;
}

async function subject(tenant, branch, code, name, year = '2026-27') {
  const { rows } = await db.query(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenant, branch, year, code, name],
  );
  return rows[0].id;
}

/**
 * Asserts the statement is refused, and by the constraint we think refuses it.
 *
 * On the real Postgres constraint name rather than a message substring: a
 * renamed constraint and a constraint silently dropped by a later migration
 * look identical to a regex over the error text, and only one of them is safe.
 */
async function rejects(sql, params, constraint) {
  await assert.rejects(
    () => db.query(sql, params),
    (e) => {
      assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}`);
      return true;
    },
  );
}

/**
 * Runs `fn` as the application role, scoped to one school.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL: outside one
 * it lasts a single statement, and the SELECT that follows would run with no
 * tenant at all - see nothing, and make "another school sees no subjects" look
 * true for entirely the wrong reason.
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

// ------------------------------------------------------------ the subject list

test('a school names a subject and gives it the code its report cards print', async () => {
  const s = await school();
  const id = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');

  const { rows } = await db.query(
    'SELECT code, name, ordinal, active, academic_year FROM subject WHERE id = $1',
    [id],
  );
  assert.equal(rows[0].code, 'MATH');
  assert.equal(rows[0].name, 'Mathematics');
  assert.equal(rows[0].academic_year, '2026-27');
  // Both defaults matter to a settings screen: a new subject sorts with the
  // rest rather than nowhere, and is offered rather than hidden.
  assert.equal(rows[0].ordinal, 0);
  assert.equal(rows[0].active, true);
});

test('a subject code repeats in the next year and must not repeat inside one', async () => {
  const s = await school();
  await subject(s.tenant, s.branch, 'MATH', 'Mathematics');

  // The syllabus is revised and next year's Mathematics is a new row, not this
  // one edited - otherwise a report card printed last March stops being true.
  await subject(s.tenant, s.branch, 'MATH', 'Mathematics', '2027-28');

  await rejects(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'MATH', 'Maths again')`,
    [s.tenant, s.branch],
    'subject_unique_per_year',
  );
});

test('two schools may both teach a subject they both call MATH', async () => {
  const a = await school();
  const b = await school();

  // The unique key is scoped to a branch, so one school's codes are no
  // constraint on another's. A globally unique code would be a tenant leak
  // dressed up as a validation error.
  await subject(a.tenant, a.branch, 'MATH', 'Mathematics');
  await subject(b.tenant, b.branch, 'MATH', 'Mathematics');

  const { rows } = await db.query("SELECT count(*)::int AS c FROM subject WHERE code = 'MATH'");
  assert.ok(rows[0].c >= 2);
});

test('the senior campus may teach Physics where the primary campus does not', async () => {
  const s = await school();
  const senior = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [s.tenant, `SR-${n}`],
  );

  // Why a subject is scoped like a class and not like a lookup option: an
  // option has no branch, and this row has to exist on one campus only.
  await subject(s.tenant, s.branch, 'PHY', 'Physics');
  await subject(s.tenant, senior.rows[0].id, 'PHY', 'Physics');

  const { rows } = await db.query(
    "SELECT count(*)::int AS c FROM subject WHERE tenant_id = $1 AND code = 'PHY'",
    [s.tenant],
  );
  assert.equal(rows[0].c, 2);
});

test('a subject with no code is refused rather than stored blank', async () => {
  const s = await school();
  // A blank code is worse than a missing one: the timetable cell and the report
  // card column both print it, and both would print nothing at all.
  await rejects(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', '   ', 'Mathematics')`,
    [s.tenant, s.branch],
    'subject_code_present',
  );
});

test('a subject with no name is refused rather than stored blank', async () => {
  const s = await school();
  // The prospectus and the subject picker show the name. A row with only a code
  // reads as "MATH" to a parent.
  await rejects(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'MATH', '')`,
    [s.tenant, s.branch],
    'subject_name_present',
  );
});

test("a subject cannot belong to another school's campus", async () => {
  const a = await school();
  const b = await school();
  // The composite foreign key is the whole point: (tenant_id, branch_id) must
  // name a branch of *this* school, so a mixed-up branch id cannot plant a
  // subject in someone else's prospectus.
  await rejects(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'X', 'Wrong school')`,
    [a.tenant, b.branch],
    'subject_branch_same_tenant',
  );
});

test('a school stops offering German by retiring it, not by deleting it', async () => {
  const s = await school();
  const id = await subject(s.tenant, s.branch, 'GER', 'German');

  await db.query('UPDATE subject SET active = false WHERE id = $1', [id]);

  // The row survives, because a mark sheet printed when German was taught
  // points at it. Only the pickers are expected to filter on `active`.
  const { rows } = await db.query('SELECT active FROM subject WHERE id = $1', [id]);
  assert.equal(rows[0].active, false);
});

test('correcting a subject name moves updated_at and leaves created_at alone', async () => {
  const s = await school();
  const id = await subject(s.tenant, s.branch, 'PE', 'Physical Eductaion');

  const before = await db.query('SELECT created_at, updated_at FROM subject WHERE id = $1', [id]);
  await db.query("UPDATE subject SET name = 'Physical Education' WHERE id = $1", [id]);
  const after = await db.query('SELECT created_at, updated_at FROM subject WHERE id = $1', [id]);

  // The trigger from 0001 has to be attached to this table too. Without it the
  // column sits at its insert value for ever and every cache keyed on it is
  // stale without saying so.
  assert.ok(after.rows[0].updated_at > before.rows[0].updated_at);
  assert.deepEqual(after.rows[0].created_at, before.rows[0].created_at);
});

test('the subject carries the tenant-scoped key the timetable will key against', async () => {
  // Not a behaviour but a load-bearing shape. Every composite foreign key in
  // this schema points at (tenant_id, id), and the timetable's period rows will
  // point here. Dropping this unique constraint would not fail any test above,
  // and would make the next migration's foreign key impossible.
  const { rows } = await db.query(`
    SELECT con.conname,
           -- ::text[], because array_agg over attname yields name[], which the
           -- pg driver hands back as the literal string "{id,tenant_id}".
           array_agg(att.attname::text ORDER BY att.attname::text) AS cols
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN unnest(con.conkey) AS k(attnum) ON true
      JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = k.attnum
     WHERE rel.relname = 'subject' AND con.contype = 'u'
       AND con.conname = 'subject_tenant_scoped_key'
     GROUP BY con.conname
  `);
  assert.equal(rows.length, 1, 'subject_tenant_scoped_key is missing');
  assert.deepEqual(rows[0].cols, ['id', 'tenant_id']);
});

// -------------------------------------------------- which classes take what

test('one subject is taught to two classes and one class takes two subjects', async () => {
  const s = await school();
  const other = await klass(s.tenant, s.branch, 'Grade 9', 9);
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  const science = await subject(s.tenant, s.branch, 'SCI', 'Science');

  for (const [classId, subjectId] of [
    [s.classId, maths],
    [other, maths],
    [s.classId, science],
  ]) {
    await db.query(
      'INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)',
      [s.tenant, classId, subjectId],
    );
  }

  // Both directions, because a column holding a list would satisfy only one of
  // them - and a list in a column is a comma-separated text field within a
  // term, which no report can join against.
  const classesTakingMaths = await db.query(
    'SELECT count(*)::int AS c FROM class_subject WHERE subject_id = $1',
    [maths],
  );
  assert.equal(classesTakingMaths.rows[0].c, 2);

  const subjectsForGrade8 = await db.query(
    'SELECT count(*)::int AS c FROM class_subject WHERE class_id = $1',
    [s.classId],
  );
  assert.equal(subjectsForGrade8.rows[0].c, 2);
});

test('a class cannot be recorded as taking the same subject twice', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.classId,
    maths,
  ]);

  // A settings screen with a double-submitted form, or an import run twice. The
  // second row would double the periods the solver thinks 8-B owes Mathematics.
  await rejects(
    'INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)',
    [s.tenant, s.classId, maths],
    'class_subject_pkey',
  );
});

test("a subject cannot be attached to another school's class", async () => {
  const a = await school();
  const b = await school();
  const maths = await subject(a.tenant, a.branch, 'MATH', 'Mathematics');

  // The row that puts one school's subject on another school's timetable. The
  // foreign key refuses it on its own, with no policy involved - which is what
  // makes it safe against a background job that forgot to set app.tenant_id.
  await rejects(
    'INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)',
    [a.tenant, b.classId, maths],
    'class_subject_class_same_tenant',
  );
});

test("a class cannot be given another school's subject", async () => {
  const a = await school();
  const b = await school();
  const theirs = await subject(b.tenant, b.branch, 'MATH', 'Mathematics');

  // The mirror of the test above. Both halves of the join need the composite
  // key, because either one alone leaves the other side free to point anywhere.
  await rejects(
    'INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)',
    [a.tenant, a.classId, theirs],
    'class_subject_subject_same_tenant',
  );
});

test('a school may say what 8-B studies before deciding how often', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.classId,
    maths,
  ]);

  // Nullable on purpose. A screen that demanded a number to record "8-B takes
  // Mathematics" would collect whatever the clerk typed to get past it.
  const { rows } = await db.query(
    'SELECT periods_per_week FROM class_subject WHERE class_id = $1 AND subject_id = $2',
    [s.classId, maths],
  );
  assert.equal(rows[0].periods_per_week, null);

  await db.query(
    'UPDATE class_subject SET periods_per_week = 6 WHERE class_id = $1 AND subject_id = $2',
    [s.classId, maths],
  );
  const set = await db.query(
    'SELECT periods_per_week FROM class_subject WHERE class_id = $1 AND subject_id = $2',
    [s.classId, maths],
  );
  assert.equal(set.rows[0].periods_per_week, 6);
});

test('a subject taught zero periods a week is refused as a contradiction', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');

  // Zero is not "undecided" - NULL is. Zero is a row that says 8-B takes
  // Mathematics and never has a period of it, which a solver would honour.
  for (const periods of [0, -3]) {
    await rejects(
      'INSERT INTO class_subject (tenant_id, class_id, subject_id, periods_per_week) VALUES ($1, $2, $3, $4)',
      [s.tenant, s.classId, maths, periods],
      'class_subject_periods_positive',
    );
  }
});

test('a subject that classes still take cannot be deleted out from under them', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.classId,
    maths,
  ]);

  // RESTRICT, not CASCADE: deleting the subject would silently empty the
  // timetables of every class taking it. `active = false` is the way out.
  await rejects('DELETE FROM subject WHERE id = $1', [maths], 'class_subject_subject_same_tenant');
});

test('deleting a class takes its subject list with it and leaves the subjects', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.classId,
    maths,
  ]);

  // "Grade 11 - Commerce", created by mistake and holding nobody. The join rows
  // are about that class and mean nothing without it, so they go; the subject
  // is the school's own list and stays.
  await db.query('DELETE FROM class WHERE id = $1', [s.classId]);

  const links = await db.query('SELECT count(*)::int AS c FROM class_subject WHERE subject_id = $1', [
    maths,
  ]);
  assert.equal(links.rows[0].c, 0);

  const still = await db.query('SELECT count(*)::int AS c FROM subject WHERE id = $1', [maths]);
  assert.equal(still.rows[0].c, 1);
});

// -------------------------------------------------------- retiring a class

test('a class and a section arrive offered, and can be taken out of circulation', async () => {
  const s = await school();
  const section = await db.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [s.tenant, s.classId],
  );

  // Defaulting to true is what keeps every row written before this migration
  // exactly as it was - no backfill, no screen suddenly hiding a live class.
  const before = await db.query(
    'SELECT (SELECT active FROM class WHERE id = $1) AS c, (SELECT active FROM section WHERE id = $2) AS s',
    [s.classId, section.rows[0].id],
  );
  assert.equal(before.rows[0].c, true);
  assert.equal(before.rows[0].s, true);

  // A section holding students must not vanish - the student rows point at it -
  // so this is the honest answer for one that cannot be deleted.
  await db.query('UPDATE section SET active = false WHERE id = $1', [section.rows[0].id]);
  const after = await db.query('SELECT active FROM section WHERE id = $1', [section.rows[0].id]);
  assert.equal(after.rows[0].active, false);
});

// ------------------------------------------------------------------ isolation

test('another school reads zero subjects and zero subject lists', async () => {
  const a = await school();
  const b = await school();
  const mine = await subject(a.tenant, a.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    a.tenant,
    a.classId,
    mine,
  ]);

  await asTenant(b.tenant, async () => {
    // The requirement stated exactly: a cross-tenant read is zero rows, not an
    // error and not another school's data.
    const subjects = await app.query('SELECT * FROM subject WHERE tenant_id = $1', [a.tenant]);
    assert.equal(subjects.rows.length, 0, 'subject leaked across schools');

    const lists = await app.query('SELECT * FROM class_subject WHERE tenant_id = $1', [a.tenant]);
    assert.equal(lists.rows.length, 0, 'class_subject leaked across schools');

    // Asked for by primary key, with the id in hand, the row still does not
    // exist. An id guessed from a URL is the realistic version of this.
    const byId = await app.query('SELECT * FROM subject WHERE id = $1', [mine]);
    assert.equal(byId.rows.length, 0);
  });

  // And the owning school does see them, so the zeroes above mean isolation
  // rather than a policy that hides everything from everybody.
  await asTenant(a.tenant, async () => {
    const subjects = await app.query('SELECT id FROM subject');
    assert.equal(subjects.rows.length, 1);
    assert.equal(subjects.rows[0].id, mine);
    const lists = await app.query('SELECT * FROM class_subject');
    assert.equal(lists.rows.length, 1);
  });
});

test('with no school set, the subject tables return nothing at all', async () => {
  const s = await school();
  const maths = await subject(s.tenant, s.branch, 'MATH', 'Mathematics');
  await db.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
    s.tenant,
    s.classId,
    maths,
  ]);

  // The case that happens by accident: a background job, a forgotten
  // middleware, a pooled connection borrowed outside a request. Zero rows is
  // the only safe default, and a missing filter must not mean "all schools".
  for (const table of ['subject', 'class_subject']) {
    const { rows } = await app.query(`SELECT * FROM ${table}`);
    assert.equal(rows.length, 0, `${table} leaked with no tenant set`);
  }
});

test("a subject cannot be written stamped with another school's id", async () => {
  const a = await school();
  const b = await school();

  await asTenant(a.tenant, async () => {
    // Every foreign key here is satisfied - the branch really is B's - so the
    // only thing that can refuse this row is WITH CHECK. Without it the subject
    // would be invisible to the school that wrote it and visible to the other,
    // which is the failure a read-only policy cannot catch.
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
           VALUES ($1, $2, '2026-27', 'SNEAK', 'Planted')`,
          [b.tenant, b.branch],
        ),
      /row-level security/i,
    );
  });
});

test("a class's subject list cannot be written into another school", async () => {
  const a = await school();
  const b = await school();
  const theirs = await subject(b.tenant, b.branch, 'MATH', 'Mathematics');

  await asTenant(a.tenant, async () => {
    // B's class and B's subject, so the composite keys are both happy. This is
    // the row that would add a period to another school's timetable, and only
    // the policy's WITH CHECK stands in its way.
    await assert.rejects(
      () =>
        app.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
          b.tenant,
          b.classId,
          theirs,
        ]),
      /row-level security/i,
    );
  });
});

test("another school's subject cannot be retired or deleted by update", async () => {
  const a = await school();
  const b = await school();
  const mine = await subject(a.tenant, a.branch, 'MATH', 'Mathematics');

  await asTenant(b.tenant, async () => {
    // No error - the row simply is not there to affect, which is why the
    // assertion is on rowCount. Silence is the correct behaviour.
    const updated = await app.query('UPDATE subject SET active = false WHERE id = $1', [mine]);
    assert.equal(updated.rowCount, 0);

    const deleted = await app.query('DELETE FROM subject WHERE id = $1', [mine]);
    assert.equal(deleted.rowCount, 0);
  });

  const { rows } = await db.query('SELECT active FROM subject WHERE id = $1', [mine]);
  assert.equal(rows[0].active, true, "A's subject survived B's attempt on it");
});

test('a subject cannot be moved to another school by update', async () => {
  const a = await school();
  const b = await school();
  await subject(a.tenant, a.branch, 'MATH', 'Mathematics');

  await asTenant(a.tenant, async () => {
    // The exfiltration shaped like a typo: own the row, then change whose it is.
    await assert.rejects(
      () => app.query('UPDATE subject SET tenant_id = $1', [b.tenant]),
      /row-level security/i,
    );
  });
});

test('row level security is enabled and forced on both tables, by this tenant', async () => {
  // Enabled is not enough. Without FORCE the table's owner is exempt, and the
  // policies are decorative for whichever connection happens to be the owner -
  // which is how a migration-time script, or a misconfigured pool, reads
  // everything. The blanket test in rls.test.mjs covers every table; this one
  // names these two so the failure says which migration regressed.
  const { rows } = await db.query(`
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
      FROM pg_class c
      JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public' AND c.relname IN ('subject', 'class_subject')
     ORDER BY c.relname
  `);
  assert.equal(rows.length, 2, 'both tables should exist');
  for (const row of rows) {
    assert.ok(row.relrowsecurity, `${row.relname} does not have row level security enabled`);
    assert.ok(row.relforcerowsecurity, `${row.relname} does not force row level security`);
    assert.equal(Number(row.policies), 1, `${row.relname} should carry exactly one policy`);
  }
});

test('the policy on each table reads the tenant from app_current_tenant_id', async () => {
  // A policy comparing tenant_id to anything else - a session variable read
  // directly, a hard-coded value, a column - would satisfy the test above and
  // isolate nothing. The function is where the empty-string-is-not-a-wildcard
  // rule lives, so both halves of the policy have to go through it.
  const { rows } = await db.query(`
    SELECT c.relname, p.polname,
           pg_get_expr(p.polqual, p.polrelid)      AS using_expr,
           pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
      FROM pg_policy p
      JOIN pg_class c ON c.oid = p.polrelid
      JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'public' AND c.relname IN ('subject', 'class_subject')
     ORDER BY c.relname
  `);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    for (const half of ['using_expr', 'check_expr']) {
      assert.match(
        row[half] ?? '',
        /app_current_tenant_id\(\)/,
        `${row.relname}.${row.polname} ${half} must go through app_current_tenant_id()`,
      );
      assert.match(row[half] ?? '', /tenant_id/, `${row.relname}.${row.polname} ${half}`);
    }
  }
});

test('the application role can work both tables and owns neither', async () => {
  for (const table of ['subject', 'class_subject']) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      const { rows } = await db.query('SELECT has_table_privilege($1, $2, $3) AS ok', [
        'campus_os_app',
        table,
        priv,
      ]);
      assert.ok(rows[0].ok, `campus_os_app should have ${priv} on ${table}`);
    }

    // Postgres exempts a table's owner from row level security, so an owning
    // application role would make every policy above decorative.
    const { rows } = await db.query(
      'SELECT tableowner FROM pg_tables WHERE tablename = $1 AND schemaname = current_schema()',
      [table],
    );
    assert.notEqual(rows[0].tableowner, 'campus_os_app', `campus_os_app must not own ${table}`);
  }
});
