import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * attendance_mark — tested for what it refuses, and for what a phone that has
 * been offline for a week can do to it.
 *
 * The failure this schema exists to prevent is not exotic. A teacher marks a
 * register on a corridor with no signal, the phone retries because it never saw
 * a reply, and a class of forty ends the week with two hundred marks. Every
 * test below is a version of that, or of the bus reader overruling the person
 * who was actually looking at the room.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_attendance_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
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
/** A school with a campus, a section, two students and a class teacher. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `school-${stamp}`,
  ]);
  const tenantId = t.rows[0].id;

  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenantId, 'MAIN'],
  );
  const branchId = b.rows[0].id;

  const c = await db.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branchId],
  );
  const s = await db.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, c.rows[0].id],
  );
  const sectionId = s.rows[0].id;

  const teacher = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, 'Priya Raman', `priya-${stamp}@school.example`],
  );

  const students = [];
  for (const name of ['Asha Menon', 'Rohan Verma']) {
    const st = await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, `ADM-${stamp}-${students.length}`, name, sectionId],
    );
    students.push(st.rows[0].id);
  }

  return { tenantId, branchId, sectionId, teacherId: teacher.rows[0].id, students };
}

const TODAY = '2026-09-07';

/**
 * The write the API will make: insert, or correct an existing mark when the new
 * source is at least as authoritative.
 *
 * The WHERE is the hint the trigger gives, applied. Without it a bus feed
 * syncing after a teacher raises rather than being quietly ignored, which is
 * right for a mistake and wrong for a normal Tuesday.
 */
const UPSERT = `
  INSERT INTO attendance_mark
    (tenant_id, branch_id, student_id, attendance_date, period_id,
     state, source, marked_by_user_id, client_ts, idempotency_key, note)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
  ON CONFLICT (tenant_id, student_id, attendance_date, period_id) DO UPDATE
    SET state = excluded.state,
        source = excluded.source,
        marked_by_user_id = excluded.marked_by_user_id,
        client_ts = excluded.client_ts,
        synced_at = now(),
        idempotency_key = excluded.idempotency_key,
        -- coalesce rather than assignment, which is the whole behaviour the
        -- remark tests below are about: a replay carrying no remark corrects
        -- the state and leaves the reason somebody typed beside it.
        note = coalesce(excluded.note, attendance_mark.note)
    WHERE attendance_source_rank(excluded.source)
          >= attendance_source_rank(attendance_mark.source)
  RETURNING id`;

const mark = (s, over = {}) => {
  const row = {
    studentId: s.students[0],
    date: TODAY,
    periodId: null,
    state: 'present',
    source: 'teacher',
    markedBy: s.teacherId,
    clientTs: `${TODAY}T09:12:00Z`,
    key: `key-${randomUUID()}`,
    // No remark unless the test is about one. NULL is what a device that has
    // nothing to say sends.
    note: null,
    ...over,
  };
  return db.query(UPSERT, [
    s.tenantId,
    s.branchId,
    row.studentId,
    row.date,
    row.periodId,
    row.state,
    row.source,
    row.markedBy,
    row.clientTs,
    row.key,
    row.note,
  ]);
};

const marks = async (tenantId, studentId) => {
  const { rows } = await db.query(
    'SELECT state, source, idempotency_key, period_id, note FROM attendance_mark WHERE tenant_id = $1 AND student_id = $2 ORDER BY period_id NULLS FIRST',
    [tenantId, studentId],
  );
  return rows;
};

/**
 * A unique index on a partitioned table reports the *partition's* index name.
 *
 * `attendance_mark_idempotency` is the index we declared; what Postgres names
 * in the error is `attendance_mark_2026_09_tenant_id_attendance_date_idempoten_idx`,
 * because the row was refused by the partition's own copy. Anything matching on
 * the parent's name would pass on an empty database and fail the day a real
 * duplicate arrived.
 */
async function rejectsMatching(promise, pattern) {
  await assert.rejects(
    () => promise,
    (e) => {
      assert.match(e.constraint ?? '', pattern);
      return true;
    },
  );
}

async function rejects(promise, constraint) {
  await assert.rejects(
    () => promise,
    (e) => {
      assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint}`);
      return true;
    },
  );
}

// ------------------------------------------------------------- replay safety

test('the same roster sent four times is one mark per child', async () => {
  // The phone never saw our reply, so it kept trying. This is the whole point
  // of the table.
  const s = await school();
  const key = `roster-${randomUUID()}`;
  for (let i = 0; i < 4; i += 1) await mark(s, { key });

  assert.equal((await marks(s.tenantId, s.students[0])).length, 1);
});

test('a replay is idempotent even when the device sends a fresh key each time', async () => {
  // A device that regenerates its key on retry is a client bug, and it must not
  // become a data bug: the natural key is what prevents the duplicate, not the
  // idempotency key.
  const s = await school();
  await mark(s);
  await mark(s);
  await mark(s);

  assert.equal((await marks(s.tenantId, s.students[0])).length, 1);
});

test('a daily mark is one mark, not one per replay, though its period is null', async () => {
  // Postgres treats NULLs as distinct in a unique index by default, so without
  // NULLS NOT DISTINCT every daily mark would duplicate on every replay while
  // period-level marks deduplicated correctly. That asymmetry is exactly the
  // bug nobody would think to look for.
  const s = await school();
  await mark(s, { periodId: null });
  await mark(s, { periodId: null });

  const rows = await marks(s.tenantId, s.students[0]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].period_id, null);
});

test('a period-level mark and a daily mark are different marks', async () => {
  // Once the timetable exists, "present today" and "present in period 3" are
  // two different claims and both may be recorded.
  const s = await school();
  const period = randomUUID();
  await mark(s, { periodId: null });
  await mark(s, { periodId: period });

  assert.equal((await marks(s.tenantId, s.students[0])).length, 2);
});

test('one idempotency key cannot cover two different children on the same day', async () => {
  // Two children marked under one key means a batch whose rows were not given
  // their own identity, and a replay of it cannot be reasoned about.
  const s = await school();
  const key = `shared-${randomUUID()}`;
  await mark(s, { key });
  await rejectsMatching(mark(s, { studentId: s.students[1], key }), /idempoten/);
});

// ------------------------------------------------------------- teacher wins

test('a bus boarding does not overrule the teacher who was in the room', async () => {
  // "Bus boarding pre-fills but teacher wins." The bus feed usually syncs
  // sooner than a teacher on corridor wifi, so this cannot be settled by
  // comparing timestamps.
  const s = await school();
  await mark(s, { state: 'absent', source: 'teacher' });
  await mark(s, { state: 'present', source: 'bus', markedBy: null });

  const rows = await marks(s.tenantId, s.students[0]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'absent');
  assert.equal(rows[0].source, 'teacher');
});

test('a bus boarding is kept where the teacher has not marked at all', async () => {
  // Pre-filling is the other half of the rule, and the useful half: the teacher
  // opens the register with the bus arrivals already ticked.
  const s = await school();
  await mark(s, { state: 'present', source: 'bus', markedBy: null });

  const rows = await marks(s.tenantId, s.students[0]);
  assert.equal(rows[0].source, 'bus');
});

test('the teacher may correct the gate reader', async () => {
  const s = await school();
  await mark(s, { state: 'present', source: 'rfid', markedBy: null });
  await mark(s, { state: 'late', source: 'teacher' });

  const rows = await marks(s.tenantId, s.students[0]);
  assert.equal(rows[0].state, 'late');
  assert.equal(rows[0].source, 'teacher');
});

test('the teacher may change their own mind', async () => {
  const s = await school();
  await mark(s, { state: 'absent' });
  await mark(s, { state: 'present' });

  assert.equal((await marks(s.tenantId, s.students[0]))[0].state, 'present');
});

test('a downgrade that is not filtered out is refused loudly, not ignored', async () => {
  // The trigger is the floor under the upsert's WHERE. A writer that forgets
  // the filter is told, because a bus feed silently failing to write is a feed
  // nobody notices has stopped working.
  const s = await school();
  await mark(s, { state: 'absent', source: 'teacher' });

  await assert.rejects(
    () =>
      db.query(
        `UPDATE attendance_mark SET state = 'present', source = 'bus', marked_by_user_id = NULL
         WHERE tenant_id = $1 AND student_id = $2`,
        [s.tenantId, s.students[0]],
      ),
    /may not overrule it/,
  );
});

// ------------------------------------------------------------------ the remark

test('a mark carries no remark until somebody writes one', async () => {
  const s = await school();
  await mark(s);

  assert.equal((await marks(s.tenantId, s.students[0]))[0].note, null);
});

test('a remark is kept beside the mark it explains', async () => {
  const s = await school();
  await mark(s, { state: 'late', note: 'Bus late — arrived 09:40' });

  const [row] = await marks(s.tenantId, s.students[0]);
  assert.equal(row.note, 'Bus late — arrived 09:40');
});

test('a replay carrying no remark does not erase the one typed since', async () => {
  /*
   * The failure this coalesce exists for. A teacher marks the register from a
   * phone with no signal, types "left at noon, dentist" in the console an hour
   * later, and then the phone finally syncs the batch it has been holding. A
   * plain `note = excluded.note` would wipe the sentence the parent is about to
   * ring about, and nothing would say it had.
   */
  const s = await school();
  await mark(s, { state: 'absent' });
  await mark(s, { state: 'absent', note: 'Left at noon, dentist' });

  // The queued batch arriving late: same mark, no remark on it.
  await mark(s, { state: 'absent' });

  const [row] = await marks(s.tenantId, s.students[0]);
  assert.equal(row.note, 'Left at noon, dentist');
});

test('a remark that arrives replaces the one on file', async () => {
  // The other half: coalesce must not make a remark permanent either, or a
  // typed-in-haste sentence could never be corrected.
  const s = await school();
  await mark(s, { note: 'Sick' });
  await mark(s, { note: 'Sick — parent telephoned' });

  const [row] = await marks(s.tenantId, s.students[0]);
  assert.equal(row.note, 'Sick — parent telephoned');
});

test('a remark of 280 characters is kept, and 281 is refused', async () => {
  // Long enough for the sentence a teacher actually writes, short enough that
  // nobody keeps a case file in a column the attendance mask protects.
  const s = await school();
  await mark(s, { note: 'x'.repeat(280) });
  assert.equal((await marks(s.tenantId, s.students[0]))[0].note.length, 280);

  await rejects(
    mark(s, { studentId: s.students[1], note: 'x'.repeat(281) }),
    'attendance_mark_note_length',
  );
});

test('the remark column reaches every partition, including the default', async () => {
  // The column was added to a partitioned parent. Postgres propagates that
  // down, and the check constraint with it - but a migration that got this
  // wrong would pass every test above and fail on the one month nobody used.
  const s = await school();
  await mark(s, {
    date: '2031-01-15',
    clientTs: '2031-01-15T09:00:00Z',
    note: 'A term nobody made a partition for',
  });

  const { rows } = await db.query(
    `SELECT note, tableoid::regclass::text AS part FROM attendance_mark
      WHERE tenant_id = $1 AND attendance_date = '2031-01-15'`,
    [s.tenantId],
  );
  assert.equal(rows[0].part, 'attendance_mark_default');
  assert.equal(rows[0].note, 'A term nobody made a partition for');

  await rejects(
    mark(s, {
      studentId: s.students[1],
      date: '2031-01-15',
      clientTs: '2031-01-15T09:00:00Z',
      note: 'x'.repeat(281),
    }),
    'attendance_mark_note_length',
  );
});

test('a bus feed that is outranked cannot slip a remark past the teacher', async () => {
  // The WHERE on the upsert refuses the whole row, not only the state. A feed
  // that could still write the remark would be editing a teacher's register
  // through the half of it nobody checks.
  const s = await school();
  await mark(s, { state: 'absent', note: 'Sick' });
  await mark(s, { state: 'present', source: 'bus', markedBy: null, note: 'Boarded at 07:40' });

  const [row] = await marks(s.tenantId, s.students[0]);
  assert.equal(row.state, 'absent');
  assert.equal(row.note, 'Sick');
});

// ------------------------------------------------------- what it will not take

test('a mark attributed to a teacher must name the teacher', async () => {
  // Otherwise "teacher wins" is a rule that lets an anonymous write beat a
  // named one.
  const s = await school();
  await rejects(mark(s, { source: 'teacher', markedBy: null }), 'attendance_mark_teacher_is_named');
});

test('a state nobody defined is refused', async () => {
  const s = await school();
  await rejects(mark(s, { state: 'maybe' }), 'attendance_mark_state_known');
});

test('a source nobody defined is refused', async () => {
  const s = await school();
  await rejects(mark(s, { source: 'guess', markedBy: null }), 'attendance_mark_source_known');
});

test('an empty idempotency key is refused', async () => {
  const s = await school();
  await rejects(mark(s, { key: '   ' }), 'attendance_mark_idempotency_key_present');
});

test('a device whose clock has run away is refused rather than recorded', async () => {
  // A year either side is far wider than any real skew and far narrower than a
  // mistyped year, which is the thing worth catching.
  const s = await school();
  await rejects(mark(s, { clientTs: '2019-09-07T09:12:00Z' }), 'attendance_mark_client_ts_plausible');
});

test('a plausible clock skew is kept, because the row still matters', async () => {
  // Devices are wrong by hours all the time. Refusing those would lose real
  // registers to a wrong timezone.
  const s = await school();
  await mark(s, { clientTs: `${TODAY}T21:40:00Z` });
  assert.equal((await marks(s.tenantId, s.students[0])).length, 1);
});

test("a mark cannot be attached to another school's student", async () => {
  const a = await school();
  const b = await school();
  await rejects(
    db.query(UPSERT, [
      a.tenantId,
      a.branchId,
      b.students[0],
      TODAY,
      null,
      'present',
      'teacher',
      a.teacherId,
      `${TODAY}T09:00:00Z`,
      `x-${randomUUID()}`,
      null,
    ]),
    'attendance_mark_student_same_tenant',
  );
});

test("a mark cannot be attributed to another school's teacher", async () => {
  const a = await school();
  const b = await school();
  await rejects(
    db.query(UPSERT, [
      a.tenantId,
      a.branchId,
      a.students[0],
      TODAY,
      null,
      'present',
      'teacher',
      b.teacherId,
      `${TODAY}T09:00:00Z`,
      `x-${randomUUID()}`,
      null,
    ]),
    'attendance_mark_marker_same_tenant',
  );
});

// --------------------------------------------------------------- partitions

test('a mark lands in the partition for the month it is attendance for', async () => {
  // Not the month it arrived in. A week of marks synced on Monday belongs in
  // last week's register, and dropping a term drops the right rows.
  const s = await school();
  await mark(s, { date: '2026-09-07' });

  const { rows } = await db.query(
    `SELECT tableoid::regclass::text AS part FROM attendance_mark
      WHERE tenant_id = $1 AND student_id = $2`,
    [s.tenantId, s.students[0]],
  );
  assert.equal(rows[0].part, 'attendance_mark_2026_09');
});

test('a date with no partition lands in the default rather than failing the write', async () => {
  // Refusing a teacher's register because nobody created next term's partition
  // is a worse failure than a row landing somewhere untidy. Rows here mean the
  // scheduled maintenance stopped, so it is worth alerting on.
  const s = await school();
  await mark(s, { date: '2031-01-15', clientTs: '2031-01-15T09:00:00Z' });

  const { rows } = await db.query(
    `SELECT tableoid::regclass::text AS part FROM attendance_mark
      WHERE tenant_id = $1 AND attendance_date = '2031-01-15'`,
    [s.tenantId],
  );
  assert.equal(rows[0].part, 'attendance_mark_default');
});

test('creating a partition is idempotent, so the scheduled job may run as it likes', async () => {
  const first = await db.query("SELECT attendance_mark_ensure_partition('2027-03-04') AS name");
  const again = await db.query("SELECT attendance_mark_ensure_partition('2027-03-20') AS name");
  assert.equal(first.rows[0].name, 'attendance_mark_2027_03');
  assert.equal(again.rows[0].name, 'attendance_mark_2027_03');
});

// ------------------------------------------------------- isolation and grants

test('one school cannot read another school\'s register', async () => {
  const a = await school();
  const b = await school();
  await mark(a);
  await mark(b);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', a.tenantId]);
    const { rows } = await app.query('SELECT tenant_id FROM attendance_mark');
    assert.ok(rows.length > 0, 'the policy hid the school its own rows');
    for (const row of rows) assert.equal(row.tenant_id, a.tenantId);
  } finally {
    await app.query('ROLLBACK');
  }
});

test('the application cannot delete a mark', async () => {
  // A mark that was wrong is corrected by writing the right one, which leaves
  // both the correction and its audit event. Deleting it leaves a child who was
  // never marked, and no way to tell that from a register nobody filled in.
  const s = await school();
  await mark(s);

  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', s.tenantId]);
    await assert.rejects(
      () => app.query('DELETE FROM attendance_mark WHERE tenant_id = $1', [s.tenantId]),
      /permission denied/i,
    );
  } finally {
    await app.query('ROLLBACK');
  }
});

test('the source ranking is teacher over rfid over bus', async () => {
  const { rows } = await db.query(
    `SELECT attendance_source_rank('teacher') AS t,
            attendance_source_rank('rfid')    AS r,
            attendance_source_rank('bus')     AS b,
            attendance_source_rank('nonsense') AS n`,
  );
  const [{ t, r, b, n }] = rows;
  assert.ok(t > r && r > b && b > n, `ranking is wrong: ${t} ${r} ${b} ${n}`);
});
