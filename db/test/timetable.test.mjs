import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The bell schedule, the weekly grid, and the cover a school arranges when a
 * teacher is away.
 *
 * What is asserted here is what the database refuses. A timetable is a set of
 * claims about where people are at a given minute, and every one of them has a
 * contradiction that a screen, a bulk import or a CP-SAT solver can write: a
 * section in two lessons at once, a teacher in two rooms, a lesson during
 * lunch, a cover for Monday's third period recorded against a Wednesday. Each
 * of those has a test below, and each test names the Postgres constraint it
 * expects to be stopped by - so a constraint quietly renamed or dropped fails
 * here rather than becoming a teacher standing in an empty corridor.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_tt_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

/** Owner connection: builds fixtures, bypasses the policies. */
let db;
/** What the API connects as. Everything about isolation goes through this. */
let app;

/*
 * Two real dates, because the whole point of substitution.day_of_week is that
 * it is derived from a date and not typed in. A guard test below asserts these
 * are the weekdays they claim to be, so a wrong constant shows up as one clear
 * failure rather than as four confusing ones.
 */
const MONDAY = '2026-10-19';
const WEDNESDAY = '2026-10-21';
const NEXT_MONDAY = '2026-10-26';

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

/**
 * A school with one branch, one section, three teachers, and a day's bells:
 * two teaching periods and the lunch break between them.
 *
 * No timetable_entry: most tests here are about what happens when one is
 * written, so each writes its own.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `tt-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  // branch_code_shape wants upper case, digits and hyphens, 16 characters at
  // most - a school's own campus code rather than a slug.
  const code = `T${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const c = await db.query(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 9', '2026-27', 9) RETURNING id`,
    [tenant, branch],
  );
  const classId = c.rows[0].id;

  const sections = {};
  for (const name of ['B', 'C']) {
    const s = await db.query(
      'INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id',
      [tenant, classId, name],
    );
    sections[name] = s.rows[0].id;
  }

  const staff = {};
  for (const [key, full] of [
    ['iyer', 'Ramesh Iyer'],
    ['nair', 'Sunita Nair'],
    ['dutt', 'Arun Dutt'],
  ]) {
    const r = await db.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category)
       VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching') RETURNING id`,
      [tenant, branch, `EMP-${key}-${stamp}`, full],
    );
    staff[key] = r.rows[0].id;
  }

  const u = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenant, 'Rekha Menon', `rekha-${stamp}@example.test`.toLowerCase()],
  );

  const periods = {};
  for (const [key, ordinal, name, from, to, kind] of [
    ['p1', 1, 'Period 1', '08:40', '09:25', 'teaching'],
    ['lunch', 2, 'Lunch', '09:30', '10:10', 'break'],
    ['p3', 3, 'Period 3', '10:20', '11:05', 'teaching'],
  ]) {
    const p = await db.query(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
       VALUES ($1, $2, '2026-27', $3, $4, $5, $6, $7) RETURNING id`,
      [tenant, branch, ordinal, name, from, to, kind],
    );
    periods[key] = p.rows[0].id;
  }

  return { tenant, branch, classId, sections, staff, periods, admin: u.rows[0].id, stamp };
}

/** The ordinary lesson: 9 B, Monday, period 1, taught by Mr Iyer. */
async function lesson(s, over = {}) {
  const row = {
    section_id: s.sections.B,
    period_id: s.periods.p1,
    day_of_week: 1,
    teacher_staff_id: s.staff.iyer,
    room: 'Room 204',
    ...over,
  };
  const { rows } = await db.query(
    `INSERT INTO timetable_entry
       (tenant_id, branch_id, section_id, period_id, day_of_week, teacher_staff_id, room)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      over.tenant_id ?? s.tenant,
      over.branch_id ?? s.branch,
      row.section_id,
      row.period_id,
      row.day_of_week,
      row.teacher_staff_id,
      row.room,
    ],
  );
  return rows[0].id;
}

/** An unassigned gap: this lesson needs covering on this date. */
async function gap(s, entry, over = {}) {
  const { rows } = await db.query(
    `INSERT INTO substitution
       (tenant_id, branch_id, timetable_entry_id, section_id, period_id, on_date, absent_staff_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      s.tenant,
      s.branch,
      entry,
      over.section_id ?? s.sections.B,
      over.period_id ?? s.periods.p1,
      over.on_date ?? MONDAY,
      over.absent_staff_id ?? s.staff.iyer,
    ],
  );
  return rows[0].id;
}

/**
 * Runs `fn` as the application role, scoped to one tenant.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL and outside
 * one it lasts for a single statement - which is how an isolation test comes to
 * pass for the wrong reason, seeing nothing because no tenant was set at all
 * rather than because the policy worked.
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

// --------------------------------------------------------------- the fixture

test('the dates these tests are built on are the weekdays they claim to be', async () => {
  const { rows } = await db.query(
    'SELECT extract(isodow from $1::date)::int AS mon, extract(isodow from $2::date)::int AS wed',
    [MONDAY, WEDNESDAY],
  );
  assert.equal(rows[0].mon, 1, `${MONDAY} is not a Monday`);
  assert.equal(rows[0].wed, 3, `${WEDNESDAY} is not a Wednesday`);
});

// ------------------------------------------------------------ the happy path

test('a bell schedule, a lesson in it, and a cover a human assigned', async () => {
  const s = await school();
  const entry = await lesson(s);

  const grid = await db.query(
    `SELECT e.day_of_week, e.room, p.name AS period, p.starts_at, st.full_name AS teacher
       FROM timetable_entry e
       JOIN period p ON p.id = e.period_id
       JOIN staff  st ON st.id = e.teacher_staff_id
      WHERE e.id = $1`,
    [entry],
  );
  assert.equal(grid.rows[0].day_of_week, 1);
  assert.equal(grid.rows[0].period, 'Period 1');
  assert.equal(grid.rows[0].teacher, 'Ramesh Iyer');
  assert.equal(grid.rows[0].room, 'Room 204');

  // The gap first - "4 substitutions unassigned" is a count of exactly this.
  const sub = await gap(s, entry);
  let row = await db.query(
    'SELECT status, substitute_staff_id, day_of_week FROM substitution WHERE id = $1',
    [sub],
  );
  assert.equal(row.rows[0].status, 'unassigned');
  assert.equal(row.rows[0].substitute_staff_id, null);
  // Derived from on_date, never passed in.
  assert.equal(row.rows[0].day_of_week, 1);

  await db.query(
    `UPDATE substitution
        SET substitute_staff_id = $2, status = 'assigned',
            confirmed_by_user_id = $3, confirmed_by_label = 'Rekha Menon (principal)',
            confirmed_at = now(), note = 'Best subject fit, free both periods'
      WHERE id = $1`,
    [sub, s.staff.nair, s.admin],
  );

  row = await db.query(
    `SELECT sb.status, sb.confirmed_by_label, st.full_name AS covering
       FROM substitution sb JOIN staff st ON st.id = sb.substitute_staff_id
      WHERE sb.id = $1`,
    [sub],
  );
  assert.equal(row.rows[0].status, 'assigned');
  assert.equal(row.rows[0].covering, 'Sunita Nair');
  assert.equal(row.rows[0].confirmed_by_label, 'Rekha Menon (principal)');
});

// ------------------------------------------------------------ the bell schedule

test('two periods cannot overlap in time', async () => {
  /*
   * The worst row in this schema to be able to write: everything else hangs
   * off the bells, and two periods sharing 10:20 means every teacher in the
   * school is in two rooms with no query able to say which.
   */
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, '2026-27', 9, 'Extra', '10:50', '11:30')`,
      [s.tenant, s.branch],
    ),
    /period_no_overlap/,
  );
});

test('a period that ends where the last one ended is not an overlap', async () => {
  // int4range is half-open, which is how a bell works: 11:05 is the end of one
  // period and the start of the next.
  const s = await school();
  await db.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 4, 'Period 4', '11:05', '11:50')`,
    [s.tenant, s.branch],
  );
  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM period WHERE tenant_id = $1',
    [s.tenant],
  );
  assert.equal(rows[0].c, 4);
});

test('the same bells may be reused in the next academic year', async () => {
  // A bell schedule belongs to a year, so the exclusion constraint has to be
  // scoped to one - otherwise setting up next year collides with this one.
  const s = await school();
  await db.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2027-28', 1, 'Period 1', '08:40', '09:25')`,
    [s.tenant, s.branch],
  );
  assert.ok(true);
});

test('a period that ends before it starts is refused by name', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, '2026-27', 9, 'Backwards', '11:30', '10:50')`,
      [s.tenant, s.branch],
    ),
    // The CHECK fires rather than int4range raising about range bounds, which
    // is the difference between an error the API can turn into a sentence
    // about the times and one about range bounds.
    /period_times_ordered/,
  );
});

test('two periods cannot share one number within a year', async () => {
  // "Periods 3 and 6" has to resolve to one row each.
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
       VALUES ($1, $2, '2026-27', 1, 'Also one', '15:00', '15:45')`,
      [s.tenant, s.branch],
    ),
    /period_ordinal_unique/,
  );
});

test('a kind nobody drew is refused', async () => {
  const s = await school();
  await assert.rejects(
    db.query(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
       VALUES ($1, $2, '2026-27', 9, 'Detention', '15:00', '15:45', 'punishment')`,
      [s.tenant, s.branch],
    ),
    /period_kind_known/,
  );
});

// ------------------------------------------------------------------ the grid

test('nothing is taught during lunch', async () => {
  // The rule a solver would otherwise have to remember. The foreign key checks
  // the period's own kind, so this is not a rule a handler can forget.
  const s = await school();
  await assert.rejects(
    lesson(s, { period_id: s.periods.lunch }),
    /timetable_entry_period_teaches/,
  );
});

test('a period with lessons in it cannot be turned into a break', async () => {
  /*
   * The other direction, and the one that is easy to leave out. Without it a
   * school could declare period 1 to be lunch and leave forty lessons sitting
   * inside it - every one of them invisible to the rule above, because the
   * rule was only ever checked on the way in.
   */
  const s = await school();
  await lesson(s);
  await assert.rejects(
    db.query("UPDATE period SET kind = 'break' WHERE id = $1", [s.periods.p1]),
    // ON UPDATE CASCADE copies the new kind onto the entry, where the CHECK
    // refuses it - so the error names the entry's constraint, not the period's.
    /timetable_entry_period_kind_teaching/,
  );

  // And the period is unchanged, rather than changed anyway.
  const { rows } = await db.query('SELECT kind FROM period WHERE id = $1', [s.periods.p1]);
  assert.equal(rows[0].kind, 'teaching');
});

test('one section cannot be in two lessons at once', async () => {
  // The clash a hand-edited grid produces first: a cell filled twice because
  // two people had the same screen open.
  const s = await school();
  await lesson(s);
  await assert.rejects(
    lesson(s, { teacher_staff_id: s.staff.dutt, room: 'Room 118' }),
    /timetable_entry_one_per_section_slot/,
  );
});

test('one teacher cannot be in two rooms at once', async () => {
  const s = await school();
  await lesson(s);
  await assert.rejects(
    lesson(s, { section_id: s.sections.C, room: 'Room 118' }),
    /timetable_entry_teacher_not_twice/,
  );
});

test('one room cannot hold two sections at once, however it is typed', async () => {
  // "Lab 2" and "lab 2 " are one room to the school. Two rooms to the
  // database would be a double-booking that looks fine in the grid.
  const s = await school();
  await lesson(s, { room: 'Lab 2' });
  await assert.rejects(
    lesson(s, { section_id: s.sections.C, teacher_staff_id: s.staff.dutt, room: ' lab 2 ' }),
    /timetable_entry_room_not_twice/,
  );
});

test('two lessons in one period with no room recorded do not clash', async () => {
  // The room constraint is partial on purpose: a grid being built has no rooms
  // in it yet, and a school that does not track rooms must still be able to
  // write a timetable.
  const s = await school();
  await lesson(s, { room: null });
  await lesson(s, {
    section_id: s.sections.C,
    teacher_staff_id: s.staff.dutt,
    room: null,
  });
  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM timetable_entry WHERE tenant_id = $1',
    [s.tenant],
  );
  assert.equal(rows[0].c, 2);
});

test('a weekday outside the week is refused', async () => {
  const s = await school();
  await assert.rejects(lesson(s, { day_of_week: 0 }), /timetable_entry_day_of_week_iso/);
  await assert.rejects(lesson(s, { day_of_week: 8 }), /timetable_entry_day_of_week_iso/);
  // Saturday is an ordinary teaching day in India and must not be refused.
  await lesson(s, { day_of_week: 6 });
  assert.ok(true);
});

test('a lesson cannot be scheduled against another school’s bells', async () => {
  // The composite foreign key, doing the job it exists for: a cross-tenant
  // reference is not something a handler has to think about refusing.
  const mine = await school();
  const theirs = await school();
  await assert.rejects(
    lesson(mine, { period_id: theirs.periods.p1 }),
    /timetable_entry_period_teaches/,
  );
});

test('a lesson cannot be taught by another school’s teacher', async () => {
  const mine = await school();
  const theirs = await school();
  await assert.rejects(
    lesson(mine, { teacher_staff_id: theirs.staff.nair }),
    /timetable_entry_teacher_fk/,
  );
});

test('a lesson cannot be given to another school’s section', async () => {
  const mine = await school();
  const theirs = await school();
  await assert.rejects(
    lesson(mine, { section_id: theirs.sections.B }),
    /timetable_entry_section_fk/,
  );
});

// ------------------------------------------------------------------ the cover

test('the weekday a cover is for is the date’s, whatever the caller said', async () => {
  /*
   * It is not an opinion. The column exists so a foreign key can reach the
   * weekday of a date in the same row, and a caller - typically an API that
   * computed a weekday in TypeScript with the wrong timezone - has nothing to
   * add. Asserted both ways: the trigger corrects it, and the CHECK is there
   * underneath in case the trigger is ever disabled.
   */
  const s = await school();
  const entry = await lesson(s);
  const { rows } = await db.query(
    `INSERT INTO substitution
       (tenant_id, branch_id, timetable_entry_id, section_id, period_id, on_date,
        absent_staff_id, day_of_week)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 3) RETURNING day_of_week`,
    [s.tenant, s.branch, entry, s.sections.B, s.periods.p1, MONDAY, s.staff.iyer],
  );
  assert.equal(rows[0].day_of_week, 1, 'a declared weekday was taken at its word');

  await db.query('ALTER TABLE substitution DISABLE TRIGGER substitution_derive_day');
  try {
    await assert.rejects(
      db.query('UPDATE substitution SET day_of_week = 3 WHERE tenant_id = $1', [s.tenant]),
      /substitution_day_matches_date/,
    );
  } finally {
    await db.query('ALTER TABLE substitution ENABLE TRIGGER substitution_derive_day');
  }
});

test('a cover for Monday’s lesson cannot be recorded against a Wednesday', async () => {
  /*
   * The bug that puts a teacher in an empty corridor. The weekday in the
   * foreign key is computed from on_date in the same row, so there is no way
   * to make the date and the lesson disagree - which a hand-filled weekday
   * column would allow, by agreeing with the lesson and not with the date.
   */
  const s = await school();
  const entry = await lesson(s);
  await assert.rejects(
    gap(s, entry, { on_date: WEDNESDAY }),
    /substitution_covers_that_lesson/,
  );
});

test('a cover cannot name a lesson belonging to a different section', async () => {
  // One of the six columns the link proves. Without it a cover could be filed
  // against 9 B's lesson and shown to 9 C.
  const s = await school();
  const entry = await lesson(s);
  await assert.rejects(
    gap(s, entry, { section_id: s.sections.C }),
    /substitution_covers_that_lesson/,
  );
});

test('a cover cannot name a lesson in a different period', async () => {
  const s = await school();
  const entry = await lesson(s);
  await assert.rejects(gap(s, entry, { period_id: s.periods.p3 }), /substitution_covers_that_lesson/);
});

test('assigned means somebody is covering, in both directions', async () => {
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);

  // A status with nobody behind it.
  await assert.rejects(
    db.query(
      `UPDATE substitution SET status = 'assigned',
              confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
      [sub],
    ),
    /substitution_assigned_has_substitute/,
  );

  // And the half that is easy to leave out: a substitute named on a row that
  // the dashboard still counts as an open gap.
  await assert.rejects(
    db.query('UPDATE substitution SET substitute_staff_id = $2 WHERE id = $1', [
      sub,
      s.staff.nair,
    ]),
    /substitution_assigned_has_substitute/,
  );
});

test('nothing is assigned without the human who assigned it', async () => {
  // "AI proposes; you confirm", as a constraint rather than as a note on a
  // mockup. There is no path from a ranked shortlist to an assigned cover.
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);

  await assert.rejects(
    db.query(
      "UPDATE substitution SET status = 'assigned', substitute_staff_id = $2 WHERE id = $1",
      [sub, s.staff.nair],
    ),
    /substitution_assigned_has_a_human/,
  );
});

test('a name without a time is not a decision anybody can date', async () => {
  // Assigned, to a real substitute, by a named human - and no moment at which
  // any of that happened. "Who decided" and "when" are one fact.
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);
  await assert.rejects(
    db.query(
      `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
              confirmed_by_label = 'Rekha Menon' WHERE id = $1`,
      [sub, s.staff.nair],
    ),
    /substitution_confirmed_together/,
  );
});

test('nobody covers for themselves', async () => {
  // It reads as a cover and means the lesson is still uncovered.
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);
  await assert.rejects(
    db.query(
      `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
              confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
      [sub, s.staff.iyer],
    ),
    /substitution_not_self_cover/,
  );
});

test('one lesson on one day has one open cover', async () => {
  // Two admins pressing the button, or one phone retrying.
  const s = await school();
  const entry = await lesson(s);
  await gap(s, entry);
  await assert.rejects(gap(s, entry), /substitution_one_per_lesson/);
});

test('a cancelled cover does not block arranging another', async () => {
  // Which is why that index is partial: a cover arranged in error is cancelled
  // rather than deleted, and the slot still has to be coverable.
  const s = await school();
  const entry = await lesson(s);
  const first = await gap(s, entry);
  await db.query("UPDATE substitution SET status = 'cancelled' WHERE id = $1", [first]);

  const second = await gap(s, entry);
  const { rows } = await db.query(
    'SELECT status FROM substitution WHERE section_id = $1 ORDER BY created_at, id',
    [s.sections.B],
  );
  assert.deepEqual(
    rows.map((r) => r.status),
    ['cancelled', 'unassigned'],
  );
  assert.notEqual(first, second);
});

test('a substitute cannot be sent to two rooms in one period', async () => {
  /*
   * "Free period 3 only" is what the ranking screen says about a candidate.
   * This is the half of it the database can hold. The other half - that the
   * substitute is not already teaching their own lesson then - is a join
   * against timetable_entry and belongs to S3-API-01.
   */
  const s = await school();
  const one = await lesson(s);
  const two = await lesson(s, {
    section_id: s.sections.C,
    teacher_staff_id: s.staff.dutt,
    room: 'Room 118',
  });

  const assign = (sub) =>
    db.query(
      `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
              confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
      [sub, s.staff.nair],
    );

  await assign(await gap(s, one));
  const second = await gap(s, two, {
    section_id: s.sections.C,
    absent_staff_id: s.staff.dutt,
  });
  await assert.rejects(assign(second), /substitution_substitute_not_twice/);
});

test('the same substitute may cover the same lesson on a later date', async () => {
  const s = await school();
  const entry = await lesson(s);
  for (const date of [MONDAY, NEXT_MONDAY]) {
    const sub = await gap(s, entry, { on_date: date });
    await db.query(
      `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
              confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
      [sub, s.staff.nair],
    );
  }
  const { rows } = await db.query(
    "SELECT count(*)::int AS c FROM substitution WHERE tenant_id = $1 AND status = 'assigned'",
    [s.tenant],
  );
  assert.equal(rows[0].c, 2);
});

test('a re-solve detaches the cover rather than erasing it', async () => {
  /*
   * The design of this table in one test. A timetable is re-solved and the
   * entry disappears; the record of who stood in front of which children on
   * the fourteenth is not collateral damage from next term's solve.
   */
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);
  await db.query(
    `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
            confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
    [sub, s.staff.nair],
  );

  await db.query('DELETE FROM timetable_entry WHERE id = $1', [entry]);

  const { rows } = await db.query(
    `SELECT timetable_entry_id, section_id, period_id, on_date, day_of_week, status,
            substitute_staff_id
       FROM substitution WHERE id = $1`,
    [sub],
  );
  assert.equal(rows.length, 1, 'the cover was deleted with the lesson');
  assert.equal(rows[0].timetable_entry_id, null, 'the link should be dropped, not kept dangling');
  // And everything that makes the row mean something is still on it.
  assert.equal(rows[0].section_id, s.sections.B);
  assert.equal(rows[0].period_id, s.periods.p1);
  assert.equal(rows[0].day_of_week, 1);
  assert.equal(rows[0].status, 'assigned');
  assert.equal(rows[0].substitute_staff_id, s.staff.nair);
});

test('a teacher who covered a class cannot be deleted out of the record', async () => {
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);
  await db.query(
    `UPDATE substitution SET status = 'assigned', substitute_staff_id = $2,
            confirmed_by_label = 'Rekha Menon', confirmed_at = now() WHERE id = $1`,
    [sub, s.staff.nair],
  );

  // The register says who taught. A staff row is retired, not removed.
  await assert.rejects(
    db.query('DELETE FROM staff WHERE id = $1', [s.staff.nair]),
    /substitution_substitute_fk/,
  );
  await assert.rejects(
    db.query('DELETE FROM staff WHERE id = $1', [s.staff.iyer]),
    /substitution_absent_fk/,
  );
});

test('a cover can name the leave that caused it, and only its own school’s', async () => {
  const s = await school();
  const other = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);

  const mkLeave = async (x) => {
    const lt = await db.query(
      `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'medical', 'Medical')
       RETURNING id`,
      [x.tenant],
    );
    const lr = await db.query(
      `INSERT INTO leave_request
         (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status,
          decided_at, decided_by_label)
       VALUES ($1, $2, $3, $4, $5, 1, 'approved', now(), 'Rekha Menon') RETURNING id`,
      [x.tenant, x.staff.iyer, lt.rows[0].id, MONDAY, MONDAY],
    );
    return lr.rows[0].id;
  };

  await assert.rejects(
    db.query('UPDATE substitution SET leave_request_id = $2 WHERE id = $1', [
      sub,
      await mkLeave(other),
    ]),
    /substitution_leave_fk/,
  );

  await db.query('UPDATE substitution SET leave_request_id = $2 WHERE id = $1', [
    sub,
    await mkLeave(s),
  ]);
  const { rows } = await db.query('SELECT leave_request_id FROM substitution WHERE id = $1', [sub]);
  assert.ok(rows[0].leave_request_id);
});

// -------------------------------------------------------------------- RLS

test('a school sees its own timetable', async () => {
  // The half that makes the next test mean something: without it, "sees none
  // of another school's" is satisfied by seeing nothing at all.
  const mine = await school();
  const entry = await lesson(mine);
  await gap(mine, entry);

  const seen = await asTenant(mine.tenant, async () => ({
    periods: (await app.query('SELECT id FROM period')).rows.length,
    entries: (await app.query('SELECT id FROM timetable_entry')).rows,
    subs: (await app.query('SELECT id FROM substitution')).rows.length,
  }));

  assert.equal(seen.periods, 3);
  assert.ok(seen.entries.some((r) => r.id === entry), 'a school cannot see its own grid');
  assert.equal(seen.subs, 1);
});

test('another school sees none of it, even asking for it by id', async () => {
  const mine = await school();
  const theirs = await school();
  const entry = await lesson(theirs);
  const sub = await gap(theirs, entry);

  const rows = await asTenant(mine.tenant, async () => ({
    periods: (
      await app.query('SELECT id FROM period WHERE tenant_id = $1', [theirs.tenant])
    ).rows,
    entries: (await app.query('SELECT id FROM timetable_entry WHERE id = $1', [entry])).rows,
    subs: (await app.query('SELECT id FROM substitution WHERE id = $1', [sub])).rows,
  }));

  assert.equal(rows.periods.length, 0, "one school's bells are visible to another");
  assert.equal(rows.entries.length, 0, "one school's timetable is visible to another");
  assert.equal(rows.subs.length, 0, "one school's substitutions are visible to another");
});

test('no tenant set means no rows, rather than every row', async () => {
  // The case that happens by accident: a background job, a forgotten
  // middleware, a pooled connection borrowed outside a request.
  const s = await school();
  await gap(s, await lesson(s));

  const counts = await asTenant('', async () => [
    (await app.query('SELECT id FROM period')).rows.length,
    (await app.query('SELECT id FROM timetable_entry')).rows.length,
    (await app.query('SELECT id FROM substitution')).rows.length,
  ]);
  assert.deepEqual(counts, [0, 0, 0]);
});

test('a row cannot be written stamped with another school’s id', async () => {
  // Without WITH CHECK the row would be invisible to its author and visible to
  // the other school. A filter on reads is not enough.
  const mine = await school();
  const theirs = await school();

  await asTenant(mine.tenant, async () => {
    await assert.rejects(
      app.query(
        `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
         VALUES ($1, $2, '2026-27', 7, 'Planted', '16:00', '16:45')`,
        [theirs.tenant, theirs.branch],
      ),
      /row-level security/i,
    );
  });
});

test('the application role can read and write the grid, and cannot delete a cover', async () => {
  /*
   * A cover arranged in error is cancelled, which leaves a row saying so.
   * Deleting it leaves a lesson that appears to have been taught by the
   * teacher who was absent, with nothing to tell that from a day on which
   * nobody arranged anything.
   */
  const s = await school();
  const entry = await lesson(s);
  const sub = await gap(s, entry);

  await asTenant(s.tenant, async () => {
    await app.query("UPDATE timetable_entry SET room = 'Room 301' WHERE id = $1", [entry]);
    await app.query('DELETE FROM timetable_entry WHERE id = $1', [entry]);
    await assert.rejects(
      app.query('DELETE FROM substitution WHERE id = $1', [sub]),
      /permission denied/,
    );
  });
});
