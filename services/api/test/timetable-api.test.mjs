import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * /v1/timetable, over HTTP.
 *
 * The bell schedule, the grid, covers and the solver. Most of what is checked
 * is what gets refused, and how: a lesson in a teacher's busy period, a cover
 * on the wrong weekday, a week that cannot be built, a reader trying to
 * write, a principal of one campus reaching into another, and another
 * school's ids - each a sentence, none a 500, nothing half-written.
 *
 * The solver is faked here. Its own tests (services/solver) prove CP-SAT's
 * placements are clash-free; what these prove is the API's half of the
 * contract - what it sends, that an answer becomes a proposal rather than the
 * grid, that a human's commit is what changes the grid, and that every
 * failure the solver can report reaches the caller as an explanation. The
 * fake is a greedy placer that honours the same rules, so a commit of its
 * answer is a real commit of a valid week.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_timetable_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const MONDAY = '2026-10-19';
const TUESDAY = '2026-10-20';

let owner;
let app;
let base;
let solver;
let solverUrl;
let s;
const token = {};

/** What the fake solver does next, and what it was last asked. */
const fake = { mode: 'greedy', last: null };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  solver = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const problem = JSON.parse(raw);
    fake.last = problem;
    const answer = respond(problem);
    res.writeHead(answer.httpStatus ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise((resolve) => solver.listen(0, '127.0.0.1', resolve));
  solverUrl = `http://127.0.0.1:${solver.address().port}`;
  process.env.SOLVER_URL = solverUrl;

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  s = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'outsider', 'northHead']) {
    token[who] = await signIn('timetable-school', `${who.toLowerCase()}@timetable.example`);
  }
  token.rival = await signIn('rival-school', 'rival@rival.example');
});

test.after(async () => {
  await app?.close();
  await new Promise((resolve) => (solver ? solver.close(resolve) : resolve()));
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** The fake solver: a greedy placer under the same rules as CP-SAT's model. */
function respond(problem) {
  if (fake.mode === 'broken') return { httpStatus: 500, body: { detail: 'boom' } };
  if (fake.mode === 'timeout') {
    return { body: { status: 'timeout', message: 'none in time', wallSeconds: problem.timeLimitSeconds } };
  }
  if (fake.mode === 'overloaded') {
    const lesson = problem.lessons[0];
    return {
      body: {
        status: 'infeasible',
        wallSeconds: 0.01,
        conflicts: [
          {
            kind: 'teacher_overloaded',
            teacherId: lesson.teacherId,
            needed: 14,
            available: 6,
            lessonIds: [lesson.id],
          },
          {
            kind: 'combination',
            rules: [
              { kind: 'section', sectionId: lesson.sectionId },
              { kind: 'unavailable', teacherId: lesson.teacherId },
            ],
            lessonIds: [lesson.id],
          },
        ],
      },
    };
  }

  const taken = new Set();
  for (const b of problem.teacherBlocks) {
    for (const p of b.periodId ? [b.periodId] : problem.periodIds) taken.add(`t:${b.teacherId}:${b.day}:${p}`);
  }
  for (const b of problem.roomBlocks) {
    for (const p of b.periodId ? [b.periodId] : problem.periodIds) {
      taken.add(`r:${b.room.trim().toLowerCase()}:${b.day}:${p}`);
    }
  }
  const assignments = [];
  for (const lesson of problem.lessons) {
    let left = lesson.periodsPerWeek;
    for (const day of problem.days) {
      let today = 0;
      for (const periodId of problem.periodIds) {
        if (!left || today >= problem.maxPerDay) break;
        const keys = [`s:${lesson.sectionId}:${day}:${periodId}`];
        if (lesson.teacherId) keys.push(`t:${lesson.teacherId}:${day}:${periodId}`);
        if (lesson.room) keys.push(`r:${lesson.room.trim().toLowerCase()}:${day}:${periodId}`);
        if (keys.some((k) => taken.has(k))) continue;
        keys.forEach((k) => taken.add(k));
        assignments.push({ lessonId: lesson.id, day, periodId });
        left -= 1;
        today += 1;
      }
    }
    if (left) {
      return {
        body: {
          status: 'infeasible',
          wallSeconds: 0.01,
          conflicts: [{ kind: 'combination', rules: [], lessonIds: [lesson.id] }],
        },
      };
    }
  }
  return { body: { status: 'optimal', assignments, objective: 3, wallSeconds: 0.02 } };
}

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

const call = async (who, path, init = {}) => {
  const response = await fetch(`${base}/v1/timetable${path}`, {
    ...init,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (who, path) => call(who, path);
const post = (who, path, json = {}) => call(who, path, { method: 'POST', body: JSON.stringify(json) });
const patch = (who, path, json) => call(who, path, { method: 'PATCH', body: JSON.stringify(json) });
const remove = (who, path) => call(who, path, { method: 'DELETE' });

const audited = async (action, entityId) => {
  const { rows } = await owner.query(
    'SELECT actor_label, before, after FROM audit_event WHERE action = $1 AND entity_id = $2',
    [action, entityId],
  );
  return rows;
};

const gridOf = async (sectionId) => {
  const { status, body } = await get(
    'principal',
    `?branchId=${s.main}&academicYear=${YEAR}&sectionId=${sectionId}`,
  );
  assert.equal(status, 200, JSON.stringify(body));
  return body.entries;
};

// ------------------------------------------------------------ the bell schedule

test('the bell schedule is read in bell order, breaks included', async () => {
  const { status, body } = await get('teacher', `/periods?branchId=${s.main}&academicYear=${YEAR}`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(
    body.items.map((p) => [p.name, p.startsAt, p.kind]),
    [
      ['Period 1', '08:40', 'teaching'],
      ['Period 2', '09:30', 'teaching'],
      ['Lunch', '10:20', 'break'],
      ['Period 3', '10:50', 'teaching'],
    ],
  );
});

test('a principal adds a period, audited; one that overlaps is refused in words', async () => {
  const made = await post('principal', '/periods', {
    branchId: s.main,
    academicYear: YEAR,
    ordinal: 4,
    name: 'Period 4',
    startsAt: '11:40',
    endsAt: '12:30',
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const [event] = await audited('timetable.period_created', made.body.id);
  assert.equal(event.actor_label, 'Rekha Principal');

  const overlapping = await post('principal', '/periods', {
    branchId: s.main,
    academicYear: YEAR,
    ordinal: 9,
    name: 'Clash',
    startsAt: '12:00',
    endsAt: '12:45',
  });
  assert.equal(overlapping.status, 409);
  assert.match(overlapping.body.message, /overlaps another period/);

  const backwards = await post('principal', '/periods', {
    branchId: s.main,
    academicYear: YEAR,
    ordinal: 10,
    name: 'Backwards',
    startsAt: '14:00',
    endsAt: '13:00',
  });
  assert.equal(backwards.status, 400);

  const removed = await remove('principal', `/periods/${made.body.id}`);
  assert.equal(removed.status, 204);
  assert.equal((await audited('timetable.period_deleted', made.body.id)).length, 1);
});

test('reading the timetable is not writing it', async () => {
  const refused = await post('teacher', '/periods', {
    branchId: s.main,
    academicYear: YEAR,
    ordinal: 11,
    name: 'Mine',
    startsAt: '15:00',
    endsAt: '15:30',
  });
  assert.equal(refused.status, 403);
  assert.equal((await get('outsider', `?branchId=${s.main}&academicYear=${YEAR}`)).status, 403);
});

// ------------------------------------------------------------------- the grid

test('a lesson takes its section’s campus, and the grid prints it with names', async () => {
  const made = await post('principal', '/entries', {
    sectionId: s.eightA,
    periodId: s.p1,
    dayOfWeek: 1,
    subjectId: s.sci,
    teacherStaffId: s.iyer,
    room: 'Room 8A',
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.branchId, s.main);
  assert.equal(made.body.sectionLabel, 'Grade 8-A');
  assert.equal(made.body.teacherName, 'Ramesh Iyer');
  assert.equal(made.body.subjectName, 'Science');
  s.iyerMondayP1 = made.body.id;
  assert.equal((await audited('timetable.entry_created', made.body.id)).length, 1);

  const entries = await gridOf(s.eightA);
  assert.ok(entries.some((e) => e.id === made.body.id));
});

test('the three clashes are refused, each in its own sentence', async () => {
  const teacher = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: s.p1,
    dayOfWeek: 1,
    subjectId: s.sci,
    teacherStaffId: s.iyer,
  });
  assert.equal(teacher.status, 409);
  assert.match(teacher.body.message, /teacher is already teaching/);

  const section = await post('principal', '/entries', {
    sectionId: s.eightA,
    periodId: s.p1,
    dayOfWeek: 1,
    subjectId: s.eng,
    teacherStaffId: s.kapoor,
  });
  assert.equal(section.status, 409);
  assert.match(section.body.message, /section already has a lesson/);

  const room = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: s.p1,
    dayOfWeek: 1,
    subjectId: s.eng,
    teacherStaffId: s.kapoor,
    room: ' room 8a',
  });
  assert.equal(room.status, 409);
  assert.match(room.body.message, /room already holds/);
});

test('nothing is taught at lunch, and another campus’s bell is not this one', async () => {
  const lunch = await post('principal', '/entries', {
    sectionId: s.eightA,
    periodId: s.lunch,
    dayOfWeek: 1,
    subjectId: s.eng,
  });
  assert.equal(lunch.status, 409);
  assert.match(lunch.body.message, /Lunch is a break period/);

  const elsewhere = await post('principal', '/entries', {
    sectionId: s.eightA,
    periodId: s.northP1,
    dayOfWeek: 1,
  });
  assert.equal(elsewhere.status, 409);
  assert.match(elsewhere.body.message, /another campus/);
});

test('a principal of one campus does not reach another’s grid', async () => {
  const write = await post('northHead', '/entries', {
    sectionId: s.eightA,
    periodId: s.p2,
    dayOfWeek: 2,
  });
  assert.equal(write.status, 403);
  assert.equal(write.body.message, 'Not permitted at this campus.');

  const amend = await patch('northHead', `/entries/${s.iyerMondayP1}`, { room: 'Hall' });
  assert.equal(amend.status, 403);

  const read = await get('northHead', `?branchId=${s.main}&academicYear=${YEAR}`);
  assert.equal(read.status, 403);

  // Their own campus is theirs.
  const own = await post('northHead', '/entries', { sectionId: s.northSection, periodId: s.northP1, dayOfWeek: 1 });
  assert.equal(own.status, 201, JSON.stringify(own.body));
});

test('another school sees none of it, and cannot name any of it', async () => {
  // Zero rows, not an error: the other school's own grid is empty.
  const theirs = await get('rival', `?branchId=${s.rivalBranch}&academicYear=${YEAR}`);
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.deepEqual(theirs.body.entries, []);

  // And this school's ids are, to them, ids that name nothing.
  assert.equal((await get('rival', `?branchId=${s.main}&academicYear=${YEAR}`)).status, 403);
  assert.equal((await remove('rival', `/entries/${s.iyerMondayP1}`)).status, 403);
  assert.equal((await post('principal', '/entries', { sectionId: s.rivalSection, periodId: s.p1, dayOfWeek: 3 })).status, 403);

  // Underneath the API, too: as the application role, under the rival's
  // tenant, this school's lessons are not there to count.
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [s.rivalTenant]);
    for (const table of ['period', 'timetable_entry', 'substitution', 'timetable_proposal']) {
      const { rows } = await appClient.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, `${table} leaked across schools`);
    }
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

test('unassigning a teacher leaves a gap, not a hole', async () => {
  const made = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: s.p3,
    dayOfWeek: 2,
    subjectId: s.eng,
    teacherStaffId: s.kapoor,
  });
  assert.equal(made.status, 201);
  const gap = await patch('principal', `/entries/${made.body.id}`, { teacherStaffId: null });
  assert.equal(gap.status, 200);
  assert.equal(gap.body.teacherStaffId, null);
  assert.equal(gap.body.subjectId, s.eng, 'a field left out is left alone');
  const [event] = await audited('timetable.entry_amended', made.body.id);
  assert.equal(event.before.teacherStaffId, s.kapoor);

  assert.equal((await remove('principal', `/entries/${made.body.id}`)).status, 204);
  assert.equal((await audited('timetable.entry_deleted', made.body.id)).length, 1);
});

// --------------------------------------------------------------- the cover

test('a cover is for a date on the lesson’s weekday, once', async () => {
  const wrongDay = await post('principal', '/substitutions', {
    timetableEntryId: s.iyerMondayP1,
    onDate: TUESDAY,
  });
  assert.equal(wrongDay.status, 409);
  assert.match(wrongDay.body.message, /is a Tuesday; that period is on Mondays/);

  const raised = await post('principal', '/substitutions', {
    timetableEntryId: s.iyerMondayP1,
    onDate: MONDAY,
    leaveRequestId: s.iyerLeave,
  });
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  assert.equal(raised.body.status, 'unassigned');
  assert.equal(raised.body.absentName, 'Ramesh Iyer');
  s.cover = raised.body.id;
  assert.equal((await audited('substitution.raised', s.cover)).length, 1);

  const twice = await post('principal', '/substitutions', { timetableEntryId: s.iyerMondayP1, onDate: MONDAY });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /already arranged/);

  const listed = await get('teacher', `/substitutions?branchId=${s.main}&onDate=${MONDAY}`);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.items.map((x) => x.id), [s.cover]);
});

test('the substitutes are ranked by subject fit then load, and only the free ones', async () => {
  // Ms. Kapoor teaches 8-B in that period; Mr. Dutt is on leave that day.
  const taken = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: s.p1,
    dayOfWeek: 1,
    subjectId: s.eng,
    teacherStaffId: s.kapoor,
  });
  assert.equal(taken.status, 201, JSON.stringify(taken.body));
  // Ms. Nair teaches Science to 8-B on Tuesdays, which is what makes her the fit.
  const nairs = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: s.p2,
    dayOfWeek: 2,
    subjectId: s.sci,
    teacherStaffId: s.nair,
  });
  assert.equal(nairs.status, 201);

  const { status, body } = await get('principal', `/substitutions/${s.cover}/candidates`);
  assert.equal(status, 200, JSON.stringify(body));
  const names = body.candidates.map((c) => c.fullName);
  assert.equal(names[0], 'Anita Nair');
  assert.equal(body.candidates[0].subjectFit, 'subject');
  assert.match(body.candidates[0].reason, /^Best fit/);
  assert.ok(names.includes('Vikram Shah'), 'a free teacher with no fit is still offered');
  assert.ok(!names.includes('Meera Kapoor'), 'busy teaching then');
  assert.ok(!names.includes('Arun Dutt'), 'on approved leave that day');
  assert.ok(!names.includes('Ramesh Iyer'), 'the absent teacher');
  assert.ok(!names.includes('Old Hand'), 'somebody who has left');

  // Asking assigns nobody.
  const still = await get('principal', `/substitutions?branchId=${s.main}&onDate=${MONDAY}`);
  assert.equal(still.body.items[0].status, 'unassigned');

  assert.equal((await get('teacher', `/substitutions/${s.cover}/candidates`)).status, 403);
});

test('a person confirms the cover, under their own name, and only a free person', async () => {
  const busy = await post('principal', `/substitutions/${s.cover}/assign`, { substituteStaffId: s.kapoor });
  assert.equal(busy.status, 409);
  assert.match(busy.body.message, /Meera Kapoor is teaching Grade 8-B then/);

  const away = await post('principal', `/substitutions/${s.cover}/assign`, { substituteStaffId: s.dutt });
  assert.equal(away.status, 409);
  assert.match(away.body.message, /on approved leave/);

  const self = await post('principal', `/substitutions/${s.cover}/assign`, { substituteStaffId: s.iyer });
  assert.equal(self.status, 409);

  const reader = await post('teacher', `/substitutions/${s.cover}/assign`, { substituteStaffId: s.nair });
  assert.equal(reader.status, 403);

  const done = await post('principal', `/substitutions/${s.cover}/assign`, {
    substituteStaffId: s.nair,
    note: 'Best fit, free both periods',
  });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.status, 'assigned');
  assert.equal(done.body.substituteName, 'Anita Nair');
  assert.equal(done.body.confirmedBy, 'Rekha Principal');
  const [event] = await audited('substitution.assigned', s.cover);
  assert.equal(event.after.substituteStaffId, s.nair);

  const cancelled = await post('principal', `/substitutions/${s.cover}/cancel`, { note: 'Iyer is back' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal(cancelled.body.substituteStaffId, null);
  assert.equal((await audited('substitution.cancelled', s.cover)).length, 1);
});

// ------------------------------------------------------------- the solver

const solve = (who, body) =>
  post(who, '/proposals', { branchId: s.main, academicYear: YEAR, ...body });

test('a solved week is a proposal; the grid changes only when a person commits it', async () => {
  fake.mode = 'greedy';
  const before = await gridOf(s.eightA);

  const proposed = await solve('principal', {
    sectionIds: [s.eightA],
    lessons: [
      { sectionId: s.eightA, subjectId: s.sci, teacherStaffId: s.iyer },
      { sectionId: s.eightA, subjectId: s.eng, teacherStaffId: s.shah, periodsPerWeek: 3 },
    ],
    unavailable: [{ teacherStaffId: s.iyer, dayOfWeek: 1 }],
    days: [1, 2, 3],
  });
  assert.equal(proposed.status, 201, JSON.stringify(proposed.body));
  assert.equal(proposed.body.status, 'proposed');
  assert.equal(proposed.body.outcome, 'optimal');
  // Science's four a week came from the class's own plan.
  assert.equal(proposed.body.entries.filter((e) => e.subjectId === s.sci).length, 4);
  assert.equal(proposed.body.entries.filter((e) => e.subjectId === s.eng).length, 3);
  assert.equal((await audited('timetable.proposed', proposed.body.id)).length, 1);

  // What the solver was told: ids, the teaching periods only, Mr. Iyer away
  // on Monday, and the teachers and rooms 8-B already holds.
  assert.deepEqual(fake.last.periodIds, [s.p1, s.p2, s.p3]);
  assert.ok(fake.last.teacherBlocks.some((b) => b.teacherId === s.iyer && b.day === 1 && b.periodId === null));
  assert.ok(
    fake.last.teacherBlocks.some((b) => b.teacherId === s.kapoor && b.day === 1 && b.periodId === s.p1),
    'Ms. Kapoor teaches 8-B first period on Monday',
  );
  assert.ok(!fake.last.lessons.some((l) => 'label' in l), 'the solver is sent ids, not names');

  assert.deepEqual(await gridOf(s.eightA), before, 'proposing changes nothing');

  const reader = await post('teacher', `/proposals/${proposed.body.id}/commit`);
  assert.equal(reader.status, 403);

  const committed = await post('principal', `/proposals/${proposed.body.id}/commit`);
  assert.equal(committed.status, 200, JSON.stringify(committed.body));
  assert.equal(committed.body.status, 'committed');
  assert.equal(committed.body.committedBy, 'Rekha Principal');

  const after = await gridOf(s.eightA);
  assert.equal(after.length, 7);
  assert.ok(!after.some((e) => e.teacherStaffId === s.iyer && e.dayOfWeek === 1));
  const [event] = await audited('timetable.committed', proposed.body.id);
  assert.equal(event.after.lessons, 7);

  // The cover raised for Monday's lesson outlives the lesson.
  const covers = await get('principal', `/substitutions?branchId=${s.main}&onDate=${MONDAY}`);
  assert.equal(covers.body.items[0].timetableEntryId, null);

  const again = await post('principal', `/proposals/${proposed.body.id}/commit`);
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already committed/);
});

test('re-solving with no lessons given keeps the grid’s own lessons', async () => {
  fake.mode = 'greedy';
  const { status, body } = await solve('principal', { sectionIds: [s.eightA], days: [1, 2, 3] });
  assert.equal(status, 201, JSON.stringify(body));
  const counts = fake.last.lessons.map((l) => l.periodsPerWeek).sort();
  assert.deepEqual(counts, [3, 4]);
  s.waiting = body.id;
});

test('a proposal solved against an older grid is superseded by a commit', async () => {
  fake.mode = 'greedy';
  const newer = await solve('principal', { sectionIds: [s.eightA], days: [1, 2, 3] });
  assert.equal(newer.status, 201);
  assert.equal((await post('principal', `/proposals/${newer.body.id}/commit`)).status, 200);

  const stale = await post('principal', `/proposals/${s.waiting}/commit`);
  assert.equal(stale.status, 409);
  assert.match(stale.body.message, /committed after this one was made/);
});

test('a commit that would clash with the grid as it now is changes nothing', async () => {
  fake.mode = 'greedy';
  const proposed = await solve('principal', {
    sectionIds: [s.eightA],
    days: [4],
    lessons: [{ sectionId: s.eightA, subjectId: s.eng, teacherStaffId: s.shah, periodsPerWeek: 1 }],
  });
  assert.equal(proposed.status, 201);
  const [slot] = proposed.body.entries;

  // Meanwhile somebody puts Mr. Shah in 8-B at that very time, by hand.
  const meanwhile = await post('principal', '/entries', {
    sectionId: s.eightB,
    periodId: slot.periodId,
    dayOfWeek: slot.dayOfWeek,
    subjectId: s.eng,
    teacherStaffId: s.shah,
  });
  assert.equal(meanwhile.status, 201);

  const before = await gridOf(s.eightA);
  const refused = await post('principal', `/proposals/${proposed.body.id}/commit`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /grid has changed since this week was proposed/);
  assert.deepEqual(await gridOf(s.eightA), before, 'rolled back whole');
  assert.equal((await get('principal', `/proposals/${proposed.body.id}`)).body.status, 'proposed');
});

test('a week that cannot be built says which rules collide, in names, and writes nothing', async () => {
  fake.mode = 'overloaded';
  const { rows: before } = await owner.query('SELECT count(*)::int AS n FROM timetable_proposal');
  const { status, body } = await solve('principal', {
    sectionIds: [s.eightB],
    lessons: [{ sectionId: s.eightB, subjectId: s.sci, teacherStaffId: s.iyer, periodsPerWeek: 4 }],
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.equal(body.outcome, 'infeasible');
  assert.equal(body.conflicts[0].message, 'Ramesh Iyer has 14 periods to teach and is free for 6.');
  assert.equal(body.conflicts[0].teacherStaffId, s.iyer);
  assert.match(body.conflicts[1].message, /Grade 8-B has one class at a time; Ramesh Iyer is away when asked/);
  const { rows: after } = await owner.query('SELECT count(*)::int AS n FROM timetable_proposal');
  assert.equal(after[0].n, before[0].n);
});

test('running out of time is an answer, and a solver that is down is a 503', async () => {
  fake.mode = 'timeout';
  const late = await solve('principal', { sectionIds: [s.eightA], timeLimitSeconds: 2 });
  assert.equal(late.status, 422);
  assert.equal(late.body.outcome, 'timeout');
  assert.match(late.body.message, /within 2 seconds/);
  assert.equal(fake.last.timeLimitSeconds, 2, 'the bound is passed to the solver');

  const tooLong = await solve('principal', { sectionIds: [s.eightA], timeLimitSeconds: 600 });
  assert.equal(tooLong.status, 400, 'the bound has a ceiling');

  fake.mode = 'broken';
  const broken = await solve('principal', { sectionIds: [s.eightA] });
  assert.equal(broken.status, 503);

  process.env.SOLVER_URL = 'http://127.0.0.1:1';
  try {
    const down = await solve('principal', { sectionIds: [s.eightA] });
    assert.equal(down.status, 503);
    assert.match(down.body.message, /not answering/);
  } finally {
    process.env.SOLVER_URL = solverUrl;
    fake.mode = 'greedy';
  }
});

test('input that names nothing to solve is refused before the solver is asked', async () => {
  fake.last = null;
  const elsewhere = await solve('principal', { sectionIds: [s.northSection] });
  assert.equal(elsewhere.status, 422);
  assert.match(elsewhere.body.message, /not at this campus/);

  const unplanned = await solve('principal', {
    sectionIds: [s.eightA],
    lessons: [{ sectionId: s.eightA, subjectId: s.math, teacherStaffId: s.shah }],
  });
  assert.equal(unplanned.status, 422);
  assert.match(unplanned.body.message, /Give periodsPerWeek/);
  assert.equal(fake.last, null);

  assert.equal((await solve('northHead', { sectionIds: [s.eightA] })).status, 403);
  assert.equal((await solve('teacher', { sectionIds: [s.eightA] })).status, 403);
});

test('a proposal can be declined, and stays on the record', async () => {
  fake.mode = 'greedy';
  const proposed = await solve('principal', { sectionIds: [s.eightB], days: [1, 2, 4] });
  assert.equal(proposed.status, 201, JSON.stringify(proposed.body));
  const declined = await post('principal', `/proposals/${proposed.body.id}/discard`);
  assert.equal(declined.status, 200);
  assert.equal(declined.body.status, 'discarded');
  assert.equal((await post('principal', `/proposals/${proposed.body.id}/commit`)).status, 409);

  const listed = await get('principal', `/proposals?branchId=${s.main}&academicYear=${YEAR}`);
  assert.ok(listed.body.items.some((p) => p.id === proposed.body.id && p.status === 'discarded'));
  assert.equal((await get('rival', `/proposals/${proposed.body.id}`)).status, 403);
});

// ------------------------------------------------------------------ school

// ------------------------------------------- who can teach what, and how much (S4-API-50)

const put = (who, path, json) => call(who, path, { method: 'PUT', body: JSON.stringify(json) });
const loadsOf = async (who = 'principal', branchId = s.main) => {
  const { status, body } = await get(who, `/teachers?branchId=${branchId}&academicYear=${YEAR}`);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};

test('a principal sets what a teacher may take and their caps, audited; any reader sees them', async () => {
  const set = await put('principal', `/teachers/${s.kapoor}`, {
    branchId: s.main,
    academicYear: YEAR,
    subjectIds: [s.sci, s.math, s.sci],
    maxPerWeek: 24,
    maxPerDay: 6,
    maxConsecutive: 3,
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual([...set.body.subjectIds].sort(), [s.sci, s.math].sort(), 'a repeated subject counts once');
  assert.deepEqual([set.body.maxPerWeek, set.body.maxPerDay, set.body.maxConsecutive], [24, 6, 3]);

  const [event] = await audited('timetable.teacher_load_set', s.kapoor);
  assert.equal(event.actor_label, 'Rekha Principal');
  assert.equal(event.before.maxPerWeek, null);
  assert.equal(event.after.maxPerWeek, 24);

  const seen = await loadsOf('teacher');
  const kapoor = seen.items.find((t) => t.staffId === s.kapoor);
  assert.equal(kapoor.maxPerDay, 6);
  assert.equal(kapoor.category, 'teaching', 'the creator offers teaching staff first');
  assert.deepEqual(seen.subjects.map((x) => x.code).sort(), ['ENG', 'MATH', 'SCI']);
  assert.ok(!seen.items.some((t) => t.name === 'Old Hand'), 'a teacher who left is not offered');

  // The list is the whole list, and null takes every cap away.
  const narrowed = await put('principal', `/teachers/${s.kapoor}`, {
    branchId: s.main,
    academicYear: YEAR,
    subjectIds: [s.eng],
    maxPerWeek: null,
  });
  assert.equal(narrowed.status, 200, JSON.stringify(narrowed.body));
  assert.deepEqual(narrowed.body.subjectIds, [s.eng]);
  assert.deepEqual([narrowed.body.maxPerWeek, narrowed.body.maxPerDay], [null, null]);
});

test('caps that contradict, a subject from elsewhere and a teacher not here are refused in words', async () => {
  const body = (over) => ({ branchId: s.main, academicYear: YEAR, subjectIds: [s.sci], maxPerWeek: 20, ...over });

  const dayOverWeek = await put('principal', `/teachers/${s.nair}`, body({ maxPerWeek: 4, maxPerDay: 6 }));
  assert.equal(dayOverWeek.status, 400);
  assert.match(dayOverWeek.body.message, /more periods than the week/);

  const runOverDay = await put('principal', `/teachers/${s.nair}`, body({ maxPerDay: 3, maxConsecutive: 5 }));
  assert.equal(runOverDay.status, 400);
  assert.match(runOverDay.body.message, /in a row cannot exceed/);

  const dayWithoutWeek = await put('principal', `/teachers/${s.nair}`, body({ maxPerWeek: null, maxPerDay: 4 }));
  assert.equal(dayWithoutWeek.status, 400);

  const foreign = await put('principal', `/teachers/${s.nair}`, body({ subjectIds: [randomUUID()] }));
  assert.equal(foreign.status, 400);
  assert.match(foreign.body.message, /this campus’s 2026-27 subjects/);

  const stranger = await put('principal', `/teachers/${randomUUID()}`, body({}));
  assert.equal(stranger.status, 404);

  // Nothing above was half-written.
  const nair = (await loadsOf()).items.find((t) => t.staffId === s.nair);
  assert.deepEqual([nair.subjectIds, nair.maxPerWeek], [[], null]);
});

test('a reader cannot set caps, nor a head of another campus, nor another school', async () => {
  const body = { branchId: s.main, academicYear: YEAR, subjectIds: [s.sci], maxPerWeek: 10 };
  assert.equal((await put('teacher', `/teachers/${s.shah}`, body)).status, 403);
  assert.equal((await put('northHead', `/teachers/${s.shah}`, body)).status, 403);
  assert.equal((await put('rival', `/teachers/${s.shah}`, body)).status, 403);
  assert.equal((await get('rival', `/teachers?branchId=${s.main}&academicYear=${YEAR}`)).status, 403);
  assert.equal((await get('outsider', `/teachers?branchId=${s.main}&academicYear=${YEAR}`)).status, 403);
});

test('another school reads zero rows of who teaches what, whatever it asks', async () => {
  await put('principal', `/teachers/${s.dutt}`, {
    branchId: s.main,
    academicYear: YEAR,
    subjectIds: [s.math],
    maxPerWeek: 18,
  });
  const rivalView = await loadsOf('rival', s.rivalBranch);
  assert.ok(!rivalView.items.some((t) => t.staffId === s.dutt));

  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.rivalTenant]);
    const subjects = await app.query('SELECT count(*)::int AS n FROM teacher_subject');
    const loads = await app.query('SELECT count(*)::int AS n FROM teacher_load');
    assert.deepEqual([subjects.rows[0].n, loads.rows[0].n], [0, 0]);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
});

// ------------------------------------- the classes a teacher takes (S4-API-89)

/** Classes made for one test and removed after it, so other tests see the school they expect. */
const withClasses = async (run) => {
  const make = (tenant, branch, year, name, ordinal) =>
    owner
      .query(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenant, branch, year, name, ordinal],
      )
      .then((r) => r.rows[0].id);
  const made = {
    kg: await make(s.tenantId, s.main, YEAR, 'LKG', 1),
    eleven: await make(s.tenantId, s.main, YEAR, 'Grade 11', 11),
    twelve: await make(s.tenantId, s.main, YEAR, 'Grade 12', 12),
    lastYear: await make(s.tenantId, s.main, '2025-26', 'Grade 11', 11),
    north: await make(s.tenantId, s.north, YEAR, 'Grade 11 North', 11),
    rival: await make(s.rivalTenant, s.rivalBranch, YEAR, 'Their Grade 11', 11),
  };
  try {
    return await run(made);
  } finally {
    await owner.query('DELETE FROM class WHERE id = ANY($1::uuid[])', [Object.values(made)]);
  }
};

test('a principal limits a teacher to some classes, audited; empty means any class, and omitting changes nothing', async () => {
  await withClasses(async (c) => {
    const base = { branchId: s.main, academicYear: YEAR, subjectIds: [s.math], maxPerWeek: 20 };

    const fresh = (await loadsOf()).items.find((t) => t.staffId === s.shah);
    assert.deepEqual(fresh.classIds, [], 'a teacher nobody has narrowed takes any class');

    const set = await put('principal', `/teachers/${s.shah}`, { ...base, classIds: [c.eleven, c.twelve, c.eleven] });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.deepEqual([...set.body.classIds].sort(), [c.eleven, c.twelve].sort(), 'a repeated class counts once');

    const [event] = await audited('timetable.teacher_load_set', s.shah);
    assert.deepEqual(event.before.classIds, []);
    assert.equal(event.after.classIds.length, 2);

    const seen = await loadsOf('teacher');
    assert.deepEqual(
      seen.classes.map((x) => x.name),
      ['LKG', 'Grade 8', 'Grade 11', 'Grade 12'],
      'the campus’s classes this year in school order, none from another year, campus or school',
    );
    assert.deepEqual([...seen.items.find((t) => t.staffId === s.shah).classIds].sort(), [c.eleven, c.twelve].sort());

    // Leaving classIds out of a request keeps them (an older client saving caps).
    const kept = await put('principal', `/teachers/${s.shah}`, { ...base, maxPerWeek: 18 });
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.equal(kept.body.classIds.length, 2);

    // An empty list is any class again.
    const cleared = await put('principal', `/teachers/${s.shah}`, { ...base, classIds: [] });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.deepEqual(cleared.body.classIds, []);
    const rows = await owner.query('SELECT count(*)::int AS n FROM teacher_class WHERE staff_id = $1', [s.shah]);
    assert.equal(rows.rows[0].n, 0);
  });
});

test('a class from another year, campus or school is refused in words, and nothing is half-written', async () => {
  await withClasses(async (c) => {
    const base = { branchId: s.main, academicYear: YEAR, subjectIds: [s.math], maxPerWeek: 20 };
    for (const [name, classIds] of [
      ['last year', [c.lastYear]],
      ['another campus', [c.north]],
      ['another school', [c.rival]],
      ['nowhere', [randomUUID()]],
      ['one good, one foreign', [c.eleven, c.rival]],
    ]) {
      const refused = await put('principal', `/teachers/${s.nair}`, { ...base, classIds });
      assert.equal(refused.status, 400, `${name}: ${JSON.stringify(refused.body)}`);
      assert.match(refused.body.message, /this campus’s 2026-27 classes/);
    }
    const nair = (await loadsOf()).items.find((t) => t.staffId === s.nair);
    assert.deepEqual([nair.classIds, nair.subjectIds], [[], []], 'the refused saves wrote nothing');
  });
});

test('a reader cannot set a teacher’s classes, and another school reads none of them', async () => {
  await withClasses(async (c) => {
    const body = { branchId: s.main, academicYear: YEAR, subjectIds: [s.math], classIds: [c.eleven] };
    assert.equal((await put('teacher', `/teachers/${s.dutt}`, body)).status, 403);
    assert.equal((await put('northHead', `/teachers/${s.dutt}`, body)).status, 403);
    assert.equal((await put('rival', `/teachers/${s.dutt}`, body)).status, 403);

    assert.equal((await put('principal', `/teachers/${s.dutt}`, body)).status, 200);
    const rivalView = await loadsOf('rival', s.rivalBranch);
    assert.ok(!rivalView.items.some((t) => t.staffId === s.dutt));
    assert.ok(!rivalView.classes.some((x) => x.id === c.eleven));

    const app = new pg.Client({ connectionString: appUrl.toString() });
    await app.connect();
    try {
      await app.query('BEGIN');
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.rivalTenant]);
      const rows = await app.query('SELECT count(*)::int AS n FROM teacher_class');
      assert.equal(rows.rows[0].n, 0, 'another school sees no teacher_class rows');
      await app.query('ROLLBACK');
    } finally {
      await app.end();
    }
  });
});

// ------------------------------------------- periods a week per class and subject (S4-API-52)

const gradeEight = async () =>
  (await owner.query('SELECT class_id FROM section WHERE id = $1', [s.eightA])).rows[0].class_id;

test('the curriculum is read whole, and a principal sets one class’s periods, audited', async () => {
  const eight = await gradeEight();
  const read = await get('teacher', `/curriculum?branchId=${s.main}&academicYear=${YEAR}`);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  const cell = (body, subjectId) => body.cells.find((c) => c.classId === eight && c.subjectId === subjectId);
  assert.equal(cell(read.body, s.sci).periodsPerWeek, 4);
  assert.equal(cell(read.body, s.math).periodsPerWeek, null);
  assert.equal(read.body.classes.find((c) => c.id === eight).sections, 2);

  const set = await put('principal', `/curriculum/${eight}`, {
    branchId: s.main,
    academicYear: YEAR,
    cells: [
      { subjectId: s.math, periodsPerWeek: 6 },
      { subjectId: s.eng, periodsPerWeek: null },
    ],
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(cell(set.body, s.math).periodsPerWeek, 6);
  assert.equal(cell(set.body, s.eng).periodsPerWeek, null, 'null keeps the subject and clears the count');
  assert.equal(cell(set.body, s.sci).periodsPerWeek, 4, 'a subject not named is left alone');

  const [event] = await audited('timetable.curriculum_set', eight);
  assert.equal(event.actor_label, 'Rekha Principal');
  assert.deepEqual(event.after, { [s.math]: 6, [s.eng]: null });

  // Put back what the grid's own tests were written against.
  await put('principal', `/curriculum/${eight}`, {
    branchId: s.main,
    academicYear: YEAR,
    cells: [
      { subjectId: s.math, periodsPerWeek: null },
      { subjectId: s.eng, periodsPerWeek: 5 },
    ],
  });
});

test('the curriculum refuses what is not here, and those who may not', async () => {
  const eight = await gradeEight();
  const body = (cells) => ({ branchId: s.main, academicYear: YEAR, cells });
  const foreign = await put('principal', `/curriculum/${eight}`, body([{ subjectId: randomUUID(), periodsPerWeek: 2 }]));
  assert.equal(foreign.status, 400);
  const twice = await put('principal', `/curriculum/${eight}`, body([{ subjectId: s.sci, periodsPerWeek: 2 }, { subjectId: s.sci, periodsPerWeek: 3 }]));
  assert.equal(twice.status, 400);
  const zero = await put('principal', `/curriculum/${eight}`, body([{ subjectId: s.sci, periodsPerWeek: 0 }]));
  assert.equal(zero.status, 400);
  assert.equal((await put('principal', `/curriculum/${randomUUID()}`, body([]))).status, 404);
  assert.equal((await put('teacher', `/curriculum/${eight}`, body([]))).status, 403);
  assert.equal((await put('northHead', `/curriculum/${eight}`, body([]))).status, 403);
  assert.equal((await get('rival', `/curriculum?branchId=${s.main}&academicYear=${YEAR}`)).status, 403);

  // A subject Grade 8 does not take: Academic settings says who takes what (S4-WEB-84).
  // Retired, so no other test sees it in the grid; the refusal does not depend on that.
  const [notTaken] = (
    await owner.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal, active)
       SELECT tenant_id, branch_id, academic_year, 'GER', 'German', 99, false FROM class WHERE id = $1
       RETURNING id, name`,
      [eight],
    )
  ).rows;
  assert.ok(notTaken, 'the fixture has a subject Grade 8 does not take');
  const untaken = await put('principal', `/curriculum/${eight}`, body([{ subjectId: notTaken.id, periodsPerWeek: 3 }]));
  assert.equal(untaken.status, 400);
  assert.match(untaken.body.message, new RegExp(`does not take ${notTaken.name}.*Academic settings`));
  const made = await owner.query('SELECT 1 FROM class_subject WHERE class_id = $1 AND subject_id = $2', [eight, notTaken.id]);
  assert.equal(made.rowCount, 0, 'the timetable does not add a subject to a class');

  const sci = (await owner.query('SELECT periods_per_week FROM class_subject WHERE class_id = $1 AND subject_id = $2', [eight, s.sci]))
    .rows[0].periods_per_week;
  assert.equal(sci, 4, 'nothing above changed a number');
});

// ------------------------------------------- a section that differs from its class (S4-API-112)

const sectionBody = (cells) => ({ branchId: s.main, academicYear: YEAR, cells });
const ownOf = (body, sectionId) =>
  Object.fromEntries(body.sectionCells.filter((c) => c.sectionId === sectionId).map((c) => [c.subjectId, c]));

test('a section drops a subject or takes its own count, audited; matching the class removes the exception', async () => {
  const eight = await gradeEight();
  const set = await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([
    { subjectId: s.sci, taken: false, periodsPerWeek: null },
    { subjectId: s.eng, taken: true, periodsPerWeek: 3 },
  ]));
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const own = ownOf(set.body, s.eightB);
  assert.deepEqual([own[s.sci].taken, own[s.sci].periodsPerWeek], [false, null]);
  assert.deepEqual([own[s.eng].taken, own[s.eng].periodsPerWeek], [true, 3]);
  assert.deepEqual(Object.keys(ownOf(set.body, s.eightA)), [], 'the other section follows its class');
  assert.ok(set.body.sections.some((x) => x.id === s.eightB && x.classId === eight));

  const [event] = await audited('timetable.section_curriculum_set', s.eightB);
  assert.equal(event.actor_label, 'Rekha Principal');
  assert.deepEqual(event.after, { [s.sci]: 'not taken', [s.eng]: '3' });

  // English back at the class's 5, and with no count of its own: both follow the class.
  const back = await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([
    { subjectId: s.eng, taken: true, periodsPerWeek: 5 },
  ]));
  assert.equal(back.status, 200);
  assert.deepEqual(Object.keys(ownOf(back.body, s.eightB)), [s.sci]);

  // The class saved for all sections takes Science back into 8-B.
  const all = await put('principal', `/curriculum/${eight}`, {
    branchId: s.main,
    academicYear: YEAR,
    applyToAllSections: true,
    cells: [{ subjectId: s.sci, periodsPerWeek: 4 }],
  });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.deepEqual(Object.keys(ownOf(all.body, s.eightB)), []);
  const { rows: [classEvent] } = await owner.query(
    `SELECT summary FROM audit_event WHERE action = 'timetable.curriculum_set' AND entity_id = $1
      ORDER BY occurred_at DESC LIMIT 1`,
    [eight],
  );
  assert.match(classEvent.summary,/for all sections \(1 section exception removed\)/);
});

test('saving a class without "all sections" leaves the sections that differ as they are', async () => {
  const eight = await gradeEight();
  await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([{ subjectId: s.sci, taken: true, periodsPerWeek: 2 }]));
  const kept = await put('principal', `/curriculum/${eight}`, {
    branchId: s.main,
    academicYear: YEAR,
    cells: [{ subjectId: s.sci, periodsPerWeek: 4 }],
  });
  assert.equal(ownOf(kept.body, s.eightB)[s.sci].periodsPerWeek, 2);
  await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([{ subjectId: s.sci, taken: true, periodsPerWeek: null }]));
});

test('a section exception is refused for a subject its class does not take, and for those who may not', async () => {
  const eight = await gradeEight();
  const [german] = (
    await owner.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal, active)
       SELECT tenant_id, branch_id, academic_year, 'FRE', 'French', 98, false FROM class WHERE id = $1
       RETURNING id`,
      [eight],
    )
  ).rows;
  const untaken = await put('principal', `/curriculum/sections/${s.eightA}`, sectionBody([
    { subjectId: german.id, taken: true, periodsPerWeek: 2 },
  ]));
  assert.equal(untaken.status, 400);
  assert.match(untaken.body.message, /only differ about a subject its class takes/);
  const twice = await put('principal', `/curriculum/sections/${s.eightA}`, sectionBody([
    { subjectId: s.sci, taken: false, periodsPerWeek: null },
    { subjectId: s.sci, taken: true, periodsPerWeek: 2 },
  ]));
  assert.equal(twice.status, 400);
  const zero = await put('principal', `/curriculum/sections/${s.eightA}`, sectionBody([{ subjectId: s.sci, taken: true, periodsPerWeek: 0 }]));
  assert.equal(zero.status, 400);
  assert.equal((await put('principal', `/curriculum/sections/${randomUUID()}`, sectionBody([]))).status, 404);
  assert.equal((await put('teacher', `/curriculum/sections/${s.eightA}`, sectionBody([]))).status, 403);
  assert.equal((await put('northHead', `/curriculum/sections/${s.eightA}`, sectionBody([]))).status, 403);
  const rows = await owner.query('SELECT count(*)::int AS n FROM section_subject WHERE section_id = $1', [s.eightA]);
  assert.equal(rows.rows[0].n, 0, 'nothing refused was written');

  // The schema's own floor: no exception for a subject the class does not take.
  await assert.rejects(
    owner.query(
      `INSERT INTO section_subject (tenant_id, branch_id, section_id, class_id, subject_id, taken)
       SELECT tenant_id, branch_id, id, class_id, $2, false FROM section WHERE id = $1`,
      [s.eightA, german.id],
    ),
    /section_subject_class_takes_it/,
  );
});

test('another school reads zero rows of a section’s own subjects', async () => {
  await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([{ subjectId: s.sci, taken: false, periodsPerWeek: null }]));
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.rivalTenant]);
    const seen = await app.query('SELECT count(*)::int AS n FROM section_subject');
    assert.equal(seen.rows[0].n, 0);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
  await put('principal', `/curriculum/sections/${s.eightB}`, sectionBody([{ subjectId: s.sci, taken: true, periodsPerWeek: null }]));
});

// ------------------------------------------- the whole day at once (S4-API-53)

const dayOf = async () => (await get('principal', `/periods?branchId=${s.main}&academicYear=${YEAR}`)).body.items;
const lessonsPerPeriod = async () =>
  Object.fromEntries(
    (
      await owner.query(
        'SELECT period_id, count(*)::int AS n FROM timetable_entry WHERE branch_id = $1 GROUP BY period_id',
        [s.main],
      )
    ).rows.map((r) => [r.period_id, r.n]),
  );

test('a principal redraws the day in one go: lessons stay on their period, audited', async () => {
  const before = await dayOf();
  const teachingBefore = before.filter((p) => p.kind === 'teaching').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const lessons = await lessonsPerPeriod();

  const day = [
    { name: 'Period 1', startsAt: '08:00', endsAt: '08:45', kind: 'teaching' },
    { name: 'Period 2', startsAt: '08:45', endsAt: '09:30', kind: 'teaching' },
    { name: 'Short break', startsAt: '09:30', endsAt: '09:45', kind: 'break' },
    { name: 'Period 3', startsAt: '09:45', endsAt: '10:30', kind: 'teaching' },
    { name: 'Lunch', startsAt: '10:30', endsAt: '11:00', kind: 'break' },
    ...teachingBefore.slice(3).map((_, i) => ({
      name: `Period ${4 + i}`,
      startsAt: `${11 + i}:00`,
      endsAt: `${11 + i}:45`,
      kind: 'teaching',
    })),
  ];
  const set = await put('principal', '/bell-schedule', { branchId: s.main, academicYear: YEAR, periods: day });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.deepEqual(
    set.body.items.map((p) => [p.ordinal, p.name, p.startsAt, p.kind]),
    day.map((p, i) => [i + 1, p.name, p.startsAt, p.kind]),
  );

  // The k-th teaching period is the same row, so its lessons did not move.
  const teachingAfter = set.body.items.filter((p) => p.kind === 'teaching');
  assert.deepEqual(
    teachingAfter.map((p) => p.id),
    teachingBefore.map((p) => p.id),
  );
  assert.deepEqual(await lessonsPerPeriod(), lessons);

  const [event] = await audited('timetable.bell_schedule_set', s.main);
  assert.equal(event.actor_label, 'Rekha Principal');
  assert.equal(event.after.length, day.length);
});

test('a day that drops a period with lessons, overlaps or teaches nothing is refused, and nothing moves', async () => {
  const before = await dayOf();
  const busy = Object.keys(await lessonsPerPeriod());
  assert.ok(busy.length > 0, 'the grid tests left lessons to protect');

  const short = await put('principal', '/bell-schedule', {
    branchId: s.main,
    academicYear: YEAR,
    periods: [{ name: 'Only period', startsAt: '08:00', endsAt: '08:45', kind: 'teaching' }],
  });
  assert.equal(short.status, 409, JSON.stringify(short.body));
  assert.match(short.body.message, /class(es)? in it, and a day of 1 teaching period has no place for it/);
  // The refusal says how many, so the page can offer the way out, and removed nothing.
  assert.equal(short.body.reason, 'lessons_in_the_way');
  assert.ok(short.body.lessons > 0);
  assert.deepEqual(Object.keys(await lessonsPerPeriod()), busy);

  const overlap = await put('principal', '/bell-schedule', {
    branchId: s.main,
    academicYear: YEAR,
    periods: [
      { name: 'Period 1', startsAt: '08:00', endsAt: '09:00', kind: 'teaching' },
      { name: 'Period 2', startsAt: '08:50', endsAt: '09:40', kind: 'teaching' },
    ],
  });
  assert.equal(overlap.status, 400);
  assert.match(overlap.body.message, /Period 2 starts at 08:50, before Period 1 ends at 09:00/);

  const idle = await put('principal', '/bell-schedule', {
    branchId: s.main,
    academicYear: YEAR,
    periods: [{ name: 'Assembly', startsAt: '08:00', endsAt: '08:30', kind: 'assembly' }],
  });
  assert.equal(idle.status, 400);

  const one = [{ name: 'P', startsAt: '08:00', endsAt: '08:45', kind: 'teaching' }];
  assert.equal((await put('teacher', '/bell-schedule', { branchId: s.main, academicYear: YEAR, periods: one })).status, 403);
  assert.equal((await put('northHead', '/bell-schedule', { branchId: s.main, academicYear: YEAR, periods: one })).status, 403);
  assert.equal((await put('rival', '/bell-schedule', { branchId: s.main, academicYear: YEAR, periods: one })).status, 403);

  assert.deepEqual(await dayOf(), before, 'every refusal left the day as it was');
});

async function buildSchool() {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;

  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'timetable-school',
    'Timetable School',
  ]);
  const rivalTenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    'rival-school',
    'Rival School',
  ]);
  const branch = (t, code) =>
    one('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [t, code]);
  const main = await branch(tenantId, 'MAIN');
  const north = await branch(tenantId, 'NORTH');
  const rivalBranch = await branch(rivalTenant, 'MAIN');

  const klass = (t, b, name) =>
    one(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, 8) RETURNING id`,
      [t, b, YEAR, name],
    );
  const eight = await klass(tenantId, main, 'Grade 8');
  const northEight = await klass(tenantId, north, 'Grade 8 North');
  const rivalEight = await klass(rivalTenant, rivalBranch, 'Their Grade 8');
  const section = (t, classId, name) =>
    one('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [t, classId, name]);
  const eightA = await section(tenantId, eight, 'A');
  const eightB = await section(tenantId, eight, 'B');
  const northSection = await section(tenantId, northEight, 'N');
  const rivalSection = await section(rivalTenant, rivalEight, 'A');

  const subject = (code, name) =>
    one(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, $3, $4, $5, 0) RETURNING id`,
      [tenantId, main, YEAR, code, name],
    );
  const sci = await subject('SCI', 'Science');
  const eng = await subject('ENG', 'English');
  const math = await subject('MATH', 'Mathematics');
  await owner.query(
    `INSERT INTO class_subject (tenant_id, class_id, subject_id, periods_per_week)
     VALUES ($1, $2, $3, 4), ($1, $2, $4, 5), ($1, $2, $5, NULL)`,
    [tenantId, eight, sci, eng, math],
  );

  const period = (b, ordinal, name, starts, ends, kind = 'teaching') =>
    one(
      `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [tenantId, b, YEAR, ordinal, name, starts, ends, kind],
    );
  const p1 = await period(main, 1, 'Period 1', '08:40', '09:30');
  const p2 = await period(main, 2, 'Period 2', '09:30', '10:20');
  const lunch = await period(main, 20, 'Lunch', '10:20', '10:50', 'break');
  const p3 = await period(main, 3, 'Period 3', '10:50', '11:40');
  const northP1 = await period(north, 1, 'Period 1', '08:40', '09:30');

  let n = 0;
  const staff = (name, status = 'active') => {
    n += 1;
    return one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, status, left_on)
       VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5, $6) RETURNING id`,
      [tenantId, main, `EMP-${n}`, name, status, status === 'left' ? '2026-01-01' : null],
    );
  };
  const iyer = await staff('Ramesh Iyer');
  const nair = await staff('Anita Nair');
  const kapoor = await staff('Meera Kapoor');
  const dutt = await staff('Arun Dutt');
  const shah = await staff('Vikram Shah');
  await staff('Old Hand', 'left');

  const leaveType = await one(
    `INSERT INTO leave_type (tenant_id, key, name) VALUES ($1, 'casual', 'Casual leave') RETURNING id`,
    [tenantId],
  );
  const leave = (staffId) =>
    one(
      `INSERT INTO leave_request
         (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, status, decided_at, decided_by_label)
       VALUES ($1, $2, $3, $4, $4, 1, 'approved', now(), 'Principal') RETURNING id`,
      [tenantId, staffId, leaveType, MONDAY],
    );
  const iyerLeave = await leave(iyer);
  await leave(dutt);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const user = async (t, key, fullName, domain = 'timetable.example') => {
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
  const grant = (t, userId, roleId, branchId = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)',
      [t, userId, roleId, branchId],
    );

  const principalRole = await role(tenantId, 'principal');
  await cell(tenantId, principalRole, 'student_records', 'W');
  await cell(tenantId, principalRole, 'roles_audit', 'W');
  const teacherRole = await role(tenantId, 'class_teacher');
  await cell(tenantId, teacherRole, 'student_records', 'R');
  const outsiderRole = await role(tenantId, 'outsider');
  await cell(tenantId, outsiderRole, 'attendance', 'R');

  await grant(tenantId, await user(tenantId, 'principal', 'Rekha Principal'), principalRole);
  await grant(tenantId, await user(tenantId, 'teacher', 'Tara Teacher'), teacherRole);
  await grant(tenantId, await user(tenantId, 'outsider', 'Oscar Outsider'), outsiderRole);
  // The same role as the principal, granted at the north campus only.
  await grant(tenantId, await user(tenantId, 'northHead', 'Nina North'), principalRole, north);

  const rivalRole = await role(rivalTenant, 'principal');
  await cell(rivalTenant, rivalRole, 'student_records', 'W');
  await cell(rivalTenant, rivalRole, 'roles_audit', 'W');
  await grant(rivalTenant, await user(rivalTenant, 'rival', 'Rival Principal', 'rival.example'), rivalRole);

  return {
    tenantId,
    rivalTenant,
    main,
    north,
    rivalBranch,
    eightA,
    eightB,
    northSection,
    rivalSection,
    sci,
    eng,
    math,
    p1,
    p2,
    p3,
    lunch,
    northP1,
    iyer,
    nair,
    kapoor,
    dutt,
    shah,
    iyerLeave,
  };
}

test('a day with fewer periods removes their lessons only when the school says so, and says what went', async () => {
  const before = await lessonsPerPeriod();
  const lessons = Object.values(before).reduce((sum, n) => sum + Number(n), 0);
  assert.ok(lessons > 0, 'lessons to remove');
  const made = await put('principal', '/bell-schedule', {
    branchId: s.main,
    academicYear: YEAR,
    dropLessons: true,
    periods: [{ name: 'Only period', startsAt: '08:00', endsAt: '08:45', kind: 'teaching' }],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.items.length, 1);
  const { rows } = await owner.query("SELECT 1 FROM audit_event WHERE action = 'timetable.lessons_dropped_with_period'");
  assert.equal(rows.length, 1, 'what went is in the trail');
});
