import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET /v1/me/timetable, over HTTP (S3-API-30).
 *
 * "My day" for the student and teacher apps. The request names nobody - no
 * section, no teacher, no campus - so what is proven here is that the login
 * alone decides whose day comes back: a pupil's own section's, by
 * student.user_id; a teacher's own lessons and assigned covers, by
 * staff.user_id. Nobody reads another section's or another teacher's day,
 * another school sees nothing of this one, and a day with nothing on it is an
 * empty answer rather than an error.
 *
 * The fixture, at one campus, in 2026-27:
 *
 *            Monday 19th                       Tuesday 20th
 *   8-A  P1  Science, Iyer (away, uncovered)   P1 Science, Iyer (away, Nair covers)
 *        P3  English, Nair                     P2 English, Nair (cover cancelled)
 *   8-B  P1  English, Nair
 *        P2  Science, Iyer (away, Nair covers)
 *
 * and last year's grid still in the table: 7-OLD, Monday, Science, Iyer.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_my_day_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const LAST_YEAR = '2025-26';
const MONDAY = '2026-10-19';
const TUESDAY = '2026-10-20';
const SUNDAY = '2026-10-25';

let owner;
let app;
let base;
let s;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  s = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['asha', 'ravi', 'una', 'wendy', 'iyer', 'nair', 'gone', 'parent', 'ravisparent', 'principal']) {
    token[who] = await signIn('my-day-school', `${who}@myday.example`);
  }
  token.rivalPupil = await signIn('rival-school', 'rivalpupil@rival.example');
  token.rivalParent = await signIn('rival-school', 'rivalparent@rival.example');
  token.rivalHead = await signIn('rival-school', 'rivalhead@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function myDay(who, query) {
  const response = await fetch(`${base}/v1/me/timetable${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** The answer, asserted 200. */
async function ok(who, query) {
  const { status, body } = await myDay(who, query);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
}

/** A day's lessons, as short readable tuples. */
const lessonsOf = (day) =>
  day.lessons.map((l) => [
    l.periodName,
    l.sectionLabel,
    l.subjectName,
    l.teacherName,
    l.covering,
    l.cover && `${l.cover.status}:${l.cover.absentName}`,
  ]);

// ----------------------------------------------------------------- a pupil

test('a pupil gets their own section’s day, with the uncovered lesson shown as a gap', async () => {
  const body = await ok('asha', `?date=${MONDAY}`);

  assert.equal(body.as, 'pupil');
  assert.equal(body.studentId, s.asha);
  assert.equal(body.staffId, null);
  assert.equal(body.from, MONDAY);
  assert.equal(body.to, MONDAY);
  assert.equal(body.days.length, 1);
  assert.equal(body.days[0].date, MONDAY);
  assert.equal(body.days[0].dayOfWeek, 1);
  assert.deepEqual(lessonsOf(body.days[0]), [
    // Iyer is away and nobody has been sent: no teacher, and the cover says so.
    ['Period 1', '8-A', 'Science', null, false, 'unassigned:Ramesh Iyer'],
    ['Period 3', '8-A', 'English', 'Anita Nair', false, null],
  ]);

  const [first] = body.days[0].lessons;
  assert.equal(first.startsAt, '08:40');
  assert.equal(first.endsAt, '09:30');
  assert.equal(first.periodOrdinal, 1);
  assert.equal(first.room, 'Lab 2');
  assert.equal(first.sectionId, s.eightA);
  assert.equal(first.branchId, s.main);
  assert.equal(first.timetableEntryId, s.aMonP1);
  assert.equal(first.teacherStaffId, null);

  // The whole bell schedule for drawing the day, the lunch break included,
  // in bell order - and only this year's.
  assert.deepEqual(
    body.periods.map((p) => [p.name, p.startsAt, p.kind, p.academicYear]),
    [
      ['Period 1', '08:40', 'teaching', YEAR],
      ['Period 2', '09:30', 'teaching', YEAR],
      ['Lunch', '10:20', 'break', YEAR],
      ['Period 3', '10:50', 'teaching', YEAR],
    ],
  );
});

test('a covered lesson names the substitute as the teacher that day', async () => {
  const body = await ok('ravi', `?date=${MONDAY}`);
  assert.equal(body.studentId, s.ravi);
  assert.deepEqual(lessonsOf(body.days[0]), [
    ['Period 1', '8-B', 'English', 'Anita Nair', false, null],
    ['Period 2', '8-B', 'Science', 'Anita Nair', false, 'assigned:Ramesh Iyer'],
  ]);
  const covered = body.days[0].lessons[1];
  assert.equal(covered.teacherStaffId, s.nair);
  assert.equal(covered.cover.substituteStaffId, s.nair);
  assert.equal(covered.cover.absentStaffId, s.iyer);
});

test('a week: every day in the range, the empty ones empty rather than missing', async () => {
  const body = await ok('asha', `?from=${MONDAY}&to=${SUNDAY}`);
  assert.equal(body.days.length, 7);
  assert.deepEqual(
    body.days.map((d) => [d.date, d.dayOfWeek, d.lessons.length]),
    [
      [MONDAY, 1, 2],
      [TUESDAY, 2, 2],
      ['2026-10-21', 3, 0],
      ['2026-10-22', 4, 0],
      ['2026-10-23', 5, 0],
      ['2026-10-24', 6, 0],
      [SUNDAY, 7, 0],
    ],
  );
  // A cancelled cover is not a cover: Tuesday's English is Nair's own again.
  assert.deepEqual(lessonsOf(body.days[1]), [
    ['Period 1', '8-A', 'Science', 'Anita Nair', false, 'assigned:Ramesh Iyer'],
    ['Period 2', '8-A', 'English', 'Anita Nair', false, null],
  ]);
});

test('a day with nothing timetabled is an empty answer, not an error', async () => {
  const body = await ok('asha', `?date=${SUNDAY}`);
  assert.deepEqual(body.days, [{ date: SUNDAY, dayOfWeek: 7, lessons: [] }]);
  assert.equal(body.periods.length, 4);
});

test('a pupil placed in no section is still a pupil, with an empty timetable', async () => {
  const body = await ok('una', `?date=${MONDAY}`);
  assert.equal(body.as, 'pupil');
  assert.equal(body.studentId, s.una);
  assert.deepEqual(body.periods, []);
  assert.deepEqual(body.days, [{ date: MONDAY, dayOfWeek: 1, lessons: [] }]);
});

// ----------------------------------------------------------------- a teacher

test('a teacher gets their own lessons and the covers they have been sent to', async () => {
  const body = await ok('nair', `?date=${MONDAY}`);
  assert.equal(body.as, 'teacher');
  assert.equal(body.staffId, s.nair);
  assert.equal(body.studentId, null);
  assert.deepEqual(lessonsOf(body.days[0]), [
    ['Period 1', '8-B', 'English', 'Anita Nair', false, null],
    // Covering for Iyer: the teacher app's "cover" flag.
    ['Period 2', '8-B', 'Science', 'Anita Nair', true, 'assigned:Ramesh Iyer'],
    ['Period 3', '8-A', 'English', 'Anita Nair', false, null],
  ]);
  const cover = body.days[0].lessons[1];
  assert.equal(cover.timetableEntryId, s.bMonP2);
  assert.equal(cover.room, 'Lab 1');
  assert.equal(body.periods.length, 4);
});

test('a teacher who is away sees their lessons, and who has them instead', async () => {
  const body = await ok('iyer', `?date=${MONDAY}`);
  assert.equal(body.staffId, s.iyer);
  // Not last year's 7-OLD lesson, which is still in the grid: only the year
  // the campus's pupils are in.
  assert.deepEqual(lessonsOf(body.days[0]), [
    ['Period 1', '8-A', 'Science', null, false, 'unassigned:Ramesh Iyer'],
    ['Period 2', '8-B', 'Science', 'Anita Nair', false, 'assigned:Ramesh Iyer'],
  ]);
  assert.ok(body.periods.every((p) => p.academicYear === YEAR), JSON.stringify(body.periods));
});

test('a teacher’s day with no lessons is empty, with their campus’s bell schedule', async () => {
  const body = await ok('iyer', `?date=${SUNDAY}`);
  assert.deepEqual(body.days, [{ date: SUNDAY, dayOfWeek: 7, lessons: [] }]);
  assert.deepEqual(
    body.periods.map((p) => p.name),
    ['Period 1', 'Period 2', 'Lunch', 'Period 3'],
  );
});

// ------------------------------------------------------- nobody else's day

test('nothing in the request can name another section or another teacher', async () => {
  for (const extra of [`sectionId=${s.eightB}`, `staffId=${s.iyer}`, `teacherStaffId=${s.iyer}`, `userId=${s.iyerUser}`]) {
    const { status } = await myDay('asha', `?date=${MONDAY}&${extra}`);
    assert.equal(status, 400, extra);
  }

  // And what each one gets is theirs alone: a pupil sees no other section, a
  // teacher no lesson they neither teach nor cover.
  const asha = await ok('asha', `?from=${MONDAY}&to=${SUNDAY}`);
  for (const day of asha.days) {
    for (const lesson of day.lessons) assert.equal(lesson.sectionId, s.eightA);
  }
  const ravi = await ok('ravi', `?from=${MONDAY}&to=${SUNDAY}`);
  for (const day of ravi.days) {
    for (const lesson of day.lessons) assert.equal(lesson.sectionId, s.eightB);
  }
  const nair = await ok('nair', `?from=${MONDAY}&to=${SUNDAY}`);
  for (const day of nair.days) {
    for (const lesson of day.lessons) {
      assert.ok(
        lesson.covering ? lesson.cover.substituteStaffId === s.nair : lesson.teacherStaffId === s.nair,
        JSON.stringify(lesson),
      );
    }
  }
  const iyer = await ok('iyer', `?from=${MONDAY}&to=${SUNDAY}`);
  for (const day of iyer.days) {
    for (const lesson of day.lessons) {
      assert.equal(lesson.covering, false);
      assert.equal(lesson.cover?.absentStaffId, s.iyer, JSON.stringify(lesson));
    }
  }
});

test('a login that is nobody’s own pupil or staff record gets 404', async () => {
  // A parent of a pupil, a principal with no staff record, a withdrawn pupil,
  // a teacher who has left.
  for (const who of ['parent', 'principal', 'wendy', 'gone']) {
    const { status, body } = await myDay(who, `?date=${MONDAY}`);
    assert.equal(status, 404, `${who}: ${JSON.stringify(body)}`);
    assert.match(body.message, /no timetable of its own/);
  }
});

test('without a token, nothing', async () => {
  const { status } = await myDay(null, `?date=${MONDAY}`);
  assert.equal(status, 401);
});

// ----------------------------------------------------------- another school

test('another school sees nothing of this one', async () => {
  // Their pupil gets their own Monday, which holds one lesson of their own.
  const theirs = await ok('rivalPupil', `?date=${MONDAY}`);
  assert.equal(theirs.studentId, s.rivalPupil);
  assert.deepEqual(lessonsOf(theirs.days[0]), [['Their P1', 'Their 8-A', null, 'Rival Teacher', false, null]]);
  const ours = new Set([s.main, s.eightA, s.eightB, s.iyer, s.nair, ...s.ourPeriods]);
  const leaked = JSON.stringify(theirs);
  for (const id of ours) assert.ok(!leaked.includes(id), `rival saw ${id}`);

  // Their head, with no pupil or staff record there, has no day at all.
  assert.equal((await myDay('rivalHead', `?date=${MONDAY}`)).status, 404);

  // And nothing of theirs reaches ours, though their lesson is on the same weekday.
  for (const who of ['asha', 'nair', 'iyer']) {
    const body = await ok(who, `?date=${MONDAY}`);
    const text = JSON.stringify(body);
    for (const id of [s.rivalSection, s.rivalEntry, s.rivalBranch]) {
      assert.ok(!text.includes(id), `${who} saw ${id}`);
    }
  }
});

// ----------------------------------------------------------------- the range

test('the range is a day or up to a week, and anything else is refused in words', async () => {
  const cases = [
    ['', /a date, or from and to/],
    [`?from=${MONDAY}`, /a date, or from and to/],
    [`?date=${MONDAY}&from=${MONDAY}&to=${TUESDAY}`, /not both/],
    ['?date=2026-02-30', /not a day on the calendar/],
    ['?date=19-10-2026', /date must look like/],
    [`?from=${TUESDAY}&to=${MONDAY}`, /to is before from/],
    [`?from=${MONDAY}&to=2026-10-26`, /At most 7 days/],
  ];
  for (const [query, message] of cases) {
    const { status, body } = await myDay('asha', query);
    assert.equal(status, 400, query);
    assert.match(JSON.stringify(body.message), message, query);
  }
  // Seven days is a week and is answered; one day as a range is too.
  assert.equal((await ok('asha', `?from=2026-10-20&to=2026-10-26`)).days.length, 7);
  assert.equal((await ok('asha', `?from=${MONDAY}&to=${MONDAY}`)).days.length, 1);
});

// ------------------------------------------------------- a cover outlives its lesson

test('a cover whose lesson a re-solve removed still stands on the substitute’s day', async () => {
  // The grid changes; the cover a person confirmed for Tuesday does not.
  await owner.query('DELETE FROM timetable_entry WHERE id = $1', [s.aTueP1]);

  const nair = await ok('nair', `?date=${TUESDAY}`);
  const [cover] = nair.days[0].lessons.filter((l) => l.covering);
  assert.ok(cover, JSON.stringify(nair.days[0]));
  assert.equal(cover.timetableEntryId, null);
  assert.equal(cover.sectionLabel, '8-A');
  assert.equal(cover.periodName, 'Period 1');
  assert.equal(cover.subjectName, null);
  assert.equal(cover.cover.status, 'assigned');

  // The pupils' grid no longer has the lesson, so their day does not either.
  const asha = await ok('asha', `?date=${TUESDAY}`);
  assert.deepEqual(
    asha.days[0].lessons.map((l) => l.periodName),
    ['Period 2'],
  );
});


// ------------------------------------------------------ a parent, for their child

async function childDay(who, studentId, query) {
  const response = await fetch(`${base}/v1/me/children/${studentId}/timetable${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('a parent reads their child’s day: what the child’s own phone gets, plus the holidays', async () => {
  const { status, body } = await childDay('parent', s.asha, `?from=${MONDAY}&to=${SUNDAY}`);
  assert.equal(status, 200, JSON.stringify(body));
  const own = await ok('asha', `?from=${MONDAY}&to=${SUNDAY}`);
  const { holidays, ...day } = body;
  assert.deepEqual(day, own);
  assert.equal(body.studentId, s.asha);
  assert.deepEqual(
    holidays.map((h) => [h.title, h.startsOn, h.endsOn, h.schoolClosed]),
    [['Mid-week holiday', '2026-10-21', '2026-10-22', true]],
  );
});

test('a holiday outside the range is not returned', async () => {
  const { body } = await childDay('parent', s.asha, `?date=${MONDAY}`);
  assert.deepEqual(body.holidays, []);
});

test('another family’s child, in the same school, is refused', async () => {
  const mine = await childDay('parent', s.ravi, `?date=${MONDAY}`);
  const theirs = await childDay('ravisparent', s.asha, `?date=${MONDAY}`);
  assert.equal(mine.status, 403, JSON.stringify(mine.body));
  assert.equal(theirs.status, 403);
  assert.equal(JSON.stringify(mine.body).includes('Ravi'), false);
  // ... and each reads their own.
  const own = await childDay('ravisparent', s.ravi, `?date=${MONDAY}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.studentId, s.ravi);
});

test('a pupil, a teacher and a principal-less stranger do not reach a child through the parent route', async () => {
  // A pupil reaches their own record, but holds no guardian link, even to themselves: nothing comes back.
  const self = await childDay('asha', s.asha, `?date=${MONDAY}`);
  assert.ok([403, 404].includes(self.status), String(self.status));
  assert.equal(JSON.stringify(self.body).includes('Science'), false);
  // A teacher whose grant reaches the child is still not their guardian: the service answers 404.
  const teacher = await childDay('nair', s.asha, `?date=${MONDAY}`);
  assert.ok([403, 404].includes(teacher.status), String(teacher.status));
  assert.equal(JSON.stringify(teacher.body).includes('Science'), false);
});

test('another school’s parent and another school’s child are zero rows, in the same words', async () => {
  const crossRead = await childDay('rivalParent', s.asha, `?date=${MONDAY}`);
  const crossChild = await childDay('parent', s.rivalPupil, `?date=${MONDAY}`);
  const unknown = await childDay('parent', randomUUID(), `?date=${MONDAY}`);
  for (const r of [crossRead, crossChild, unknown]) {
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(JSON.stringify(r.body).includes('Science'), false);
  }
  // The rival parent's own child works, with only the rival's lesson.
  const own = await childDay('rivalParent', s.rivalPupil, `?date=${MONDAY}`);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.deepEqual(own.body.holidays, []);
  assert.deepEqual(own.body.days[0].lessons.map((l) => l.timetableEntryId), [s.rivalEntry]);
});

test('the parent route refuses what the pupil route refuses: bad ranges, no token, a malformed id', async () => {
  assert.equal((await childDay('parent', s.asha, '')).status, 400);
  assert.equal((await childDay('parent', s.asha, `?from=${MONDAY}&to=2026-11-30`)).status, 400);
  assert.equal((await childDay(null, s.asha, `?date=${MONDAY}`)).status, 401);
  assert.equal((await childDay('parent', 'not-a-uuid', `?date=${MONDAY}`)).status, 400);
});

test('the service itself refuses a child the caller is not a guardian of', async () => {
  const { MyDayService } = await import('../dist/timetable/my-day.service.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const service = new MyDayService(new DatabaseService());
  const ravisParent = (
    await owner.query("SELECT id FROM app_user WHERE email = 'ravisparent@myday.example'")
  ).rows[0].id;
  await assert.rejects(
    service.childTimetable(s.tenantId, ravisParent, s.asha, { date: MONDAY }),
    (e) => e.getStatus?.() === 404,
  );
});

// ------------------------------------------------------------------ the fixture

async function buildSchool() {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;

  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'my-day-school',
    'My Day School',
  ]);
  const rivalTenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'rival-school',
    'Rival School',
  ]);
  const branch = (t, code) =>
    one('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [t, code]);
  const main = await branch(tenantId, 'MAIN');
  const rivalBranch = await branch(rivalTenant, 'MAIN');

  const klass = (t, b, name, year = YEAR) =>
    one(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, 8) RETURNING id`,
      [t, b, year, name],
    );
  const eight = await klass(tenantId, main, '8');
  const seven = await klass(tenantId, main, '7', LAST_YEAR);
  const rivalEight = await klass(rivalTenant, rivalBranch, 'Their 8');
  const section = (t, classId, name) =>
    one('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [t, classId, name]);
  const eightA = await section(tenantId, eight, 'A');
  const eightB = await section(tenantId, eight, 'B');
  const old = await section(tenantId, seven, 'OLD');
  const rivalSection = await section(rivalTenant, rivalEight, 'A');

  const subject = (code, name, year = YEAR) =>
    one(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, $3, $4, $5, 0) RETURNING id`,
      [tenantId, main, year, code, name],
    );
  const sci = await subject('SCI', 'Science');
  const eng = await subject('ENG', 'English');
  const oldSci = await subject('SCI', 'Science', LAST_YEAR);

  const period = (t, b, ordinal, name, starts, ends, kind = 'teaching', year = YEAR) =>
    one(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [t, b, year, ordinal, name, starts, ends, kind],
    );
  const p1 = await period(tenantId, main, 1, 'Period 1', '08:40', '09:30');
  const p2 = await period(tenantId, main, 2, 'Period 2', '09:30', '10:20');
  const lunch = await period(tenantId, main, 20, 'Lunch', '10:20', '10:50', 'break');
  const p3 = await period(tenantId, main, 3, 'Period 3', '10:50', '11:40');
  const oldP1 = await period(tenantId, main, 1, 'Old Period 1', '08:00', '08:45', 'teaching', LAST_YEAR);
  const rivalP1 = await period(rivalTenant, rivalBranch, 1, 'Their P1', '08:40', '09:30');

  let n = 0;
  const staff = (t, b, name, userId = null, status = 'active') => {
    n += 1;
    return one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, status, left_on, user_id)
       VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5, $6, $7) RETURNING id`,
      [t, b, `EMP-${n}`, name, status, status === 'left' ? '2026-01-01' : null, userId],
    );
  };

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const user = async (t, key, fullName, domain = 'myday.example') => {
    const id = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
      [t, fullName, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(t, id, PASSWORD);
    return id;
  };
  const role = (t, key) => one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [t, key]);
  const cell = (t, roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [t, roleId, module, level],
    );
  const grant = (t, userId, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [t, userId, roleId, branchId, scope === null ? null : JSON.stringify(scope)],
    );

  // Grants as the presets would give them. None of them is what reaches a
  // day - the login's own record is - but a fixture without them would prove
  // the route against people no school has.
  const pupilRole = await role(tenantId, 'pupil');
  await cell(tenantId, pupilRole, 'smart_lms', 'R');
  const teacherRole = await role(tenantId, 'class_teacher');
  await cell(tenantId, teacherRole, 'student_records', 'R');
  const parentRole = await role(tenantId, 'parent');
  await cell(tenantId, parentRole, 'student_records', 'R');
  const principalRole = await role(tenantId, 'principal');
  await cell(tenantId, principalRole, 'student_records', 'W');
  await cell(tenantId, principalRole, 'roles_audit', 'W');

  const pupil = async (t, b, no, name, sectionId, key, roleId, status = 'enrolled', domain = 'myday.example') => {
    const userId = await user(t, key, name, domain);
    const id = await one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [t, b, no, name, sectionId, status, userId],
    );
    await grant(t, userId, roleId, b, { own_record: true });
    return { id, userId };
  };
  const asha = await pupil(tenantId, main, 'A-1', 'Asha Menon', eightA, 'asha', pupilRole);
  const ravi = await pupil(tenantId, main, 'A-2', 'Ravi Kumar', eightB, 'ravi', pupilRole);
  const una = await pupil(tenantId, main, 'A-3', 'Una Placed', null, 'una', pupilRole);
  await pupil(tenantId, main, 'A-4', 'Wendy Left', eightA, 'wendy', pupilRole, 'withdrawn');

  const parentUser = await user(tenantId, 'parent', 'Priya Menon');
  await grant(tenantId, parentUser, parentRole, main, { own_children: true });
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, 'Mother', true)`,
    [tenantId, asha.id, parentUser],
  );
  const raviParent = await user(tenantId, 'ravisparent', 'Kumar Senior');
  await grant(tenantId, raviParent, parentRole, main, { own_children: true });
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, 'Father', true)`,
    [tenantId, ravi.id, raviParent],
  );
  await owner.query(
    `INSERT INTO school_calendar_entry (tenant_id, branch_id, kind, title, starts_on, ends_on, created_by_label, updated_by_label)
     VALUES ($1, $2, 'holiday', 'Mid-week holiday', '2026-10-21', '2026-10-22', 'test', 'test'),
            ($1, $2, 'event', 'Far away', '2027-01-01', '2027-01-01', 'test', 'test')`,
    [tenantId, main],
  );
  await grant(tenantId, await user(tenantId, 'principal', 'Rekha Principal'), principalRole, null, null);

  const iyerUser = await user(tenantId, 'iyer', 'Ramesh Iyer');
  const nairUser = await user(tenantId, 'nair', 'Anita Nair');
  const goneUser = await user(tenantId, 'gone', 'Old Hand');
  for (const u of [iyerUser, nairUser, goneUser]) await grant(tenantId, u, teacherRole, main, null);
  const iyer = await staff(tenantId, main, 'Ramesh Iyer', iyerUser);
  const nair = await staff(tenantId, main, 'Anita Nair', nairUser);
  await staff(tenantId, main, 'Old Hand', goneUser, 'left');

  const entry = (t, b, sectionId, periodId, day, subjectId, teacherId, room = null) =>
    one(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id, room)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [t, b, sectionId, periodId, day, subjectId, teacherId, room],
    );
  const aMonP1 = await entry(tenantId, main, eightA, p1, 1, sci, iyer, 'Lab 2');
  await entry(tenantId, main, eightA, p3, 1, eng, nair, 'Room 8A');
  const aTueP1 = await entry(tenantId, main, eightA, p1, 2, sci, iyer, 'Lab 2');
  const aTueP2 = await entry(tenantId, main, eightA, p2, 2, eng, nair, 'Room 8A');
  await entry(tenantId, main, eightB, p1, 1, eng, nair);
  const bMonP2 = await entry(tenantId, main, eightB, p2, 1, sci, iyer, 'Lab 1');
  // Last year's grid, never removed: a teacher's day must not show it.
  await entry(tenantId, main, old, oldP1, 1, oldSci, iyer);

  const cover = (entryId, sectionId, periodId, onDate, absent, substitute, status) =>
    owner.query(
      `INSERT INTO substitution
         (tenant_id, branch_id, timetable_entry_id, section_id, period_id, on_date, day_of_week,
          absent_staff_id, substitute_staff_id, status, confirmed_by_label, confirmed_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10, $11)`,
      [
        tenantId,
        main,
        entryId,
        sectionId,
        periodId,
        onDate,
        absent,
        substitute,
        status,
        status === 'assigned' ? 'Rekha Principal' : null,
        status === 'assigned' ? new Date() : null,
      ],
    );
  await cover(aMonP1, eightA, p1, MONDAY, iyer, null, 'unassigned');
  await cover(bMonP2, eightB, p2, MONDAY, iyer, nair, 'assigned');
  await cover(aTueP1, eightA, p1, TUESDAY, iyer, nair, 'assigned');
  await cover(aTueP2, eightA, p2, TUESDAY, nair, null, 'cancelled');

  // Another school, with a pupil of its own and a Monday of its own.
  const rivalRole = await role(rivalTenant, 'pupil');
  await cell(rivalTenant, rivalRole, 'smart_lms', 'R');
  const rivalPupil = await pupil(
    rivalTenant,
    rivalBranch,
    'R-1',
    'Rival Pupil',
    rivalSection,
    'rivalpupil',
    rivalRole,
    'enrolled',
    'rival.example',
  );
  const rivalParentRole = await role(rivalTenant, 'parent');
  await cell(rivalTenant, rivalParentRole, 'student_records', 'R');
  const rivalParent = await user(rivalTenant, 'rivalparent', 'Rival Parent', 'rival.example');
  await grant(rivalTenant, rivalParent, rivalParentRole, rivalBranch, { own_children: true });
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, 'Mother', true)`,
    [rivalTenant, rivalPupil.id, rivalParent],
  );
  const rivalHeadRole = await role(rivalTenant, 'principal');
  await cell(rivalTenant, rivalHeadRole, 'student_records', 'W');
  await grant(rivalTenant, await user(rivalTenant, 'rivalhead', 'Rival Head', 'rival.example'), rivalHeadRole, null, null);
  const rivalTeacher = await staff(rivalTenant, rivalBranch, 'Rival Teacher');
  const rivalEntry = await entry(rivalTenant, rivalBranch, rivalSection, rivalP1, 1, null, rivalTeacher);

  return {
    tenantId,
    main,
    eightA,
    eightB,
    asha: asha.id,
    ravi: ravi.id,
    una: una.id,
    iyer,
    iyerUser,
    nair,
    aMonP1,
    aTueP1,
    bMonP2,
    ourPeriods: [p1, p2, lunch, p3, oldP1],
    rivalBranch,
    rivalSection,
    rivalEntry,
    rivalPupil: rivalPupil.id,
  };
}

// ------------------------------------------- the campus's week (S3-API-46)

test('a lesson on a weekday the campus never opens is not on anybody’s day', async () => {
  const [p1] = s.ourPeriods;
  const added = [];
  for (const day of [6, 7]) {
    const { rows } = await owner.query(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       SELECT $1, $2, $3, $4, $5, e.subject_id, e.teacher_staff_id
         FROM timetable_entry e WHERE e.id = $6 RETURNING id`,
      [s.tenantId, s.main, s.eightA, p1, day, s.aMonP1],
    );
    added.push(rows[0].id);
  }
  const week = async (who) => (await ok(who, `?from=${MONDAY}&to=${SUNDAY}`)).days.map((d) => d.lessons.length);
  const setWeek = (offDays) =>
    owner.query(
      `INSERT INTO campus_weekly_off (tenant_id, branch_id, off_days, updated_by_label)
       VALUES ($1, $2, $3::smallint[], 'test')
       ON CONFLICT (tenant_id, branch_id) DO UPDATE SET off_days = excluded.off_days`,
      [s.tenantId, s.main, offDays],
    );
  try {
    // Nobody has set the week: Sunday is off, Saturday sits.
    assert.deepEqual(await week('asha'), [2, 1, 0, 0, 0, 1, 0]);
    // The teacher of the Saturday lesson has it too; Sunday's is hidden.
    assert.deepEqual((await week('iyer')).slice(5), [1, 0]);

    // A campus that rests on Saturday and sits on Sunday.
    await setWeek([6]);
    assert.deepEqual(await week('asha'), [2, 1, 0, 0, 0, 0, 1]);
    assert.deepEqual((await week('iyer')).slice(5), [0, 1]);

    // Monday off: the grid still holds Monday's lessons, the day does not.
    await setWeek([1]);
    assert.deepEqual((await week('asha')).slice(0, 2), [0, 1]);

    // Another school's week is its own: theirs resting Tuesday leaves ours.
    await owner.query(
      `INSERT INTO campus_weekly_off (tenant_id, branch_id, off_days, updated_by_label)
       SELECT t.id, $1, ARRAY[2]::smallint[], 'test' FROM tenant t WHERE t.slug = 'rival-school'
       ON CONFLICT (tenant_id, branch_id) DO NOTHING`,
      [s.rivalBranch],
    );
    assert.deepEqual((await week('asha')).slice(0, 2), [0, 1]);
  } finally {
    await owner.query('DELETE FROM timetable_entry WHERE id = ANY($1::uuid[])', [added]);
    await owner.query('DELETE FROM campus_weekly_off');
  }
  assert.deepEqual(await week('asha'), [2, 1, 0, 0, 0, 0, 0]);
});
