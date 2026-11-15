import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * /v1/academic, over HTTP.
 *
 * The screen behind this creates the school's classes, sections and subjects,
 * and the dangerous half of it is deletion: one click that quietly took
 * fourteen sections and nine hundred placements would be the most destructive
 * control in the product. So most of what is checked here is what the endpoint
 * refuses, and that it refuses in a sentence rather than with a 500 from a
 * foreign key.
 *
 * The other half is the listing. GET /v1/classes answers "which classes hold a
 * child I may see" and is right for filter chips; it is wrong here, and a test
 * that did not pin the difference would let somebody "simplify" the two into
 * one query and break the screen for every empty class.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_academic_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let school;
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

  school = await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'clerk', 'outsider']) {
    token[who] = await signIn(`${who}@academic.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'academic-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (who, path, init = {}) => {
  const response = await fetch(`${base}/v1/academic${path}`, {
    ...init,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const post = (who, path, json) => call(who, path, { method: 'POST', body: JSON.stringify(json) });
const patch = (who, path, json) => call(who, path, { method: 'PATCH', body: JSON.stringify(json) });
const put = (who, path, json) => call(who, path, { method: 'PUT', body: JSON.stringify(json) });
const remove = (who, path) => call(who, path, { method: 'DELETE' });

/*
 * The year under test, named every time.
 *
 * Asking with no year gets the newest one the school has, which is right for a
 * screen and a trap for a suite: one test below creates a class in 2027-28 to
 * prove that the same name in another year is a different class, and from that
 * moment an unqualified read returns a year with nothing in it. This suite
 * found that by failing, which is the sort of thing the default is for.
 */
const view = (who = 'principal') => call(who, `?academicYear=${YEAR}`);

const classNamed = (body, name) => body.classes.find((c) => c.name === name);
const subjectCoded = (body, code) => body.subjects.find((s) => s.code === code);

// --------------------------------------------------------------- the listing

test('a class nobody is in is still a class', async () => {
  /*
   * The whole reason this endpoint exists rather than reusing GET /classes.
   * "Grade 11" was created with no sections and no students, and the settings
   * screen must show it - it is the row the reader just made.
   */
  const { status, body } = await view();
  assert.equal(status, 200, JSON.stringify(body));

  const empty = classNamed(body, 'Grade 11');
  assert.ok(empty, 'an empty class must be listed');
  assert.deepEqual(empty.sections, []);

  // And the same class is absent from the chips endpoint, which is correct
  // there. If this assertion ever fails the two have been merged.
  const chips = await fetch(`${base}/v1/classes`, {
    headers: { authorization: `Bearer ${token.principal}` },
  });
  const chipBody = await chips.json();
  assert.ok(
    !chipBody.items.some((c) => c.name === 'Grade 11'),
    'GET /classes should still hide a class with no reachable students',
  );
});

test('a section counts the children sitting in it, not the ones who left', async () => {
  const { body } = await view();
  const eight = classNamed(body, 'Grade 8');
  const a = eight.sections.find((s) => s.name === 'A');

  // Two enrolled and one alumnus were placed in 8-A. A settings screen that
  // counted the alumnus would tell a school the room is fuller than it is.
  assert.equal(a.studentCount, 2);

  const b = eight.sections.find((s) => s.name === 'B');
  assert.equal(b.studentCount, 0, 'an empty section reports zero rather than vanishing');
});

test('the years on record are offered, newest first', async () => {
  // Deliberately unqualified: what is being checked is which year a screen
  // that asks for nothing lands on.
  const { body } = await call('principal', '');
  assert.deepEqual(body.years, ['2026-27', '2025-26']);
  assert.equal(body.academicYear, '2026-27', 'it opens on the year being run');

  const old = await call('principal', '?academicYear=2025-26');
  assert.equal(old.body.academicYear, '2025-26');
  assert.ok(classNamed(old.body, 'Grade 7 (last year)'));
  assert.ok(!classNamed(old.body, 'Grade 8'), 'one year at a time');
});

test('reading is open to anybody who may read student records', async () => {
  // A clerk fills in forms that name classes. A form that cannot load its own
  // options is a form nobody can fill in.
  const { status } = await call('clerk', '');
  assert.equal(status, 200);

  const none = await call('outsider', '');
  assert.equal(none.status, 403);
});

// ---------------------------------------------------------------- the writes

test('writing is the principal’s, and a clerk is told so', async () => {
  const refused = await post('clerk', '/classes', { name: 'Grade 12', academicYear: YEAR });
  assert.equal(refused.status, 403);

  const allowed = await post('principal', '/classes', { name: 'Grade 12', academicYear: YEAR });
  assert.equal(allowed.status, 201, JSON.stringify(allowed.body));
  assert.ok(classNamed(allowed.body, 'Grade 12'));
});

test('a new class sorts after the last one without being asked', async () => {
  const { body } = await post('principal', '/classes', { name: 'Grade 13', academicYear: YEAR });
  const made = classNamed(body, 'Grade 13');
  const highest = Math.max(...body.classes.filter((c) => c.id !== made.id).map((c) => c.ordinal));
  assert.equal(made.ordinal, highest + 1);
});

test('the same class twice in one year is a conflict, not a second row', async () => {
  const again = await post('principal', '/classes', { name: 'Grade 8', academicYear: YEAR });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already has a class called Grade 8/);
});

test('the same name in another year is a different class, which is the point', async () => {
  const { status, body } = await post('principal', '/classes', {
    name: 'Grade 8',
    academicYear: '2027-28',
  });
  assert.equal(status, 201);
  assert.equal(body.academicYear, '2027-28');
  assert.ok(classNamed(body, 'Grade 8'));
});

test('retiring a class keeps it; deleting one with sections refuses', async () => {
  const { body } = await view();
  const eight = classNamed(body, 'Grade 8');

  const refused = await remove('principal', `/classes/${eight.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /still has 2 sections/);
  assert.match(refused.body.message, /retire the class/, 'the refusal says what to do instead');

  const retired = await patch('principal', `/classes/${eight.id}`, { active: false });
  assert.equal(retired.status, 200);
  assert.equal(classNamed(retired.body, 'Grade 8').active, false);
  assert.equal(
    classNamed(retired.body, 'Grade 8').sections.length,
    2,
    'retiring took nothing with it',
  );

  await patch('principal', `/classes/${eight.id}`, { active: true });
});

test('a section holding a leaver still refuses to be deleted', async () => {
  const { body } = await view();
  const a = classNamed(body, 'Grade 8').sections.find((s) => s.name === 'A');

  const refused = await remove('principal', `/sections/${a.id}`);
  assert.equal(refused.status, 409);
  /*
   * Three records point at 8-A and only two are enrolled. The screen shows two,
   * which is how full the room is; this refusal counts three, because the
   * alumnus's record still names the section they left and deleting the row
   * would strand it.
   */
  assert.match(refused.body.message, /3 student records/);
});

test('an empty section deletes for real', async () => {
  const before = await view();
  const b = classNamed(before.body, 'Grade 8').sections.find((s) => s.name === 'B');
  assert.equal(b.studentCount, 0);

  const { status, body } = await remove('principal', `/sections/${b.id}`);
  assert.equal(status, 200);
  assert.ok(!classNamed(body, 'Grade 8').sections.some((s) => s.name === 'B'));
});

test('clearing a class teacher is a different request from leaving them alone', async () => {
  const { body } = await view();
  const a = classNamed(body, 'Grade 8').sections.find((s) => s.name === 'A');
  assert.ok(a.classTeacherId, 'starts assigned');

  // A rename must not silently unassign the teacher.
  const renamed = await patch('principal', `/sections/${a.id}`, { name: 'Alpha' });
  const afterRename = classNamed(renamed.body, 'Grade 8').sections.find((s) => s.name === 'Alpha');
  assert.equal(afterRename.classTeacherId, a.classTeacherId);

  // An explicit null must.
  const cleared = await patch('principal', `/sections/${a.id}`, { classTeacherId: null });
  const afterClear = classNamed(cleared.body, 'Grade 8').sections.find((s) => s.name === 'Alpha');
  assert.equal(afterClear.classTeacherId, null);

  await patch('principal', `/sections/${a.id}`, { name: 'A', classTeacherId: a.classTeacherId });
});

test('one room holds one section, and a room and seats can be changed after', async () => {
  const eleven = classNamed((await view()).body, 'Grade 11');
  const sectionOf = (body, name) => classNamed(body, 'Grade 11').sections.find((s) => s.name === name);

  const first = await post('principal', `/classes/${eleven.id}/sections`, {
    name: 'A',
    room: 'Room 21',
    capacity: 30,
  });
  assert.equal(first.status, 201);
  const a = sectionOf(first.body, 'A');

  // Trimmed and case-blind: the same door however it is typed.
  const clash = await post('principal', `/classes/${eleven.id}/sections`, {
    name: 'B',
    room: ' room 21 ',
  });
  assert.equal(clash.status, 409);
  assert.match(clash.body.message, /already Grade 11 A's room/);
  assert.ok(!sectionOf((await view()).body, 'B'), 'and nothing was made');

  const second = await post('principal', `/classes/${eleven.id}/sections`, { name: 'B', room: 'Room 22' });
  const b = sectionOf(second.body, 'B');

  const moved = await patch('principal', `/sections/${b.id}`, { room: 'ROOM 21' });
  assert.equal(moved.status, 409, 'an edit cannot take a room that is in use either');

  const edited = await patch('principal', `/sections/${b.id}`, { room: 'Room 23', capacity: 35 });
  assert.equal(edited.status, 200);
  assert.equal(sectionOf(edited.body, 'B').room, 'Room 23');
  assert.equal(sectionOf(edited.body, 'B').capacity, 35);

  // Saving a section with its own room is not a clash with itself.
  const same = await patch('principal', `/sections/${a.id}`, { room: 'Room 21', capacity: 32 });
  assert.equal(same.status, 200);

  // A retired section gives its room back, and cannot have it again while taken.
  await patch('principal', `/sections/${a.id}`, { active: false });
  const freed = await patch('principal', `/sections/${b.id}`, { room: 'Room 21' });
  assert.equal(freed.status, 200);
  const restored = await patch('principal', `/sections/${a.id}`, { active: true });
  assert.equal(restored.status, 409);
});

// ------------------------------------------------------------- the ordering

test('a school puts its classes in its own order', async () => {
  /*
   * The ordinal exists because "Grade 10" sorts before "Grade 2" as text and
   * no school lists them that way. Dragging is how a school says what its own
   * order is, and the array it sends is the answer - nothing here trusts a
   * number the browser worked out.
   */
  const before = await view();
  const ids = before.body.classes.map((c) => c.id);
  const names = before.body.classes.map((c) => c.name);

  // Last to first, which is the move that shifts every other row.
  const moved = [ids[ids.length - 1], ...ids.slice(0, -1)];
  const { status, body } = await put('principal', '/classes/order', { ids: moved });
  assert.equal(status, 200, JSON.stringify(body));

  assert.deepEqual(
    body.classes.map((c) => c.name),
    [names[names.length - 1], ...names.slice(0, -1)],
  );
  // And the ordinals are a clean run, not the old numbers with a gap in them.
  assert.deepEqual(
    body.classes.map((c) => c.ordinal),
    body.classes.map((_, i) => i),
  );

  await put('principal', '/classes/order', { ids });
});

test('a partial order is refused, because it would look sorted and not be', async () => {
  const { body } = await view();
  const ids = body.classes.map((c) => c.id);

  const short = await put('principal', '/classes/order', { ids: ids.slice(0, ids.length - 1) });
  assert.equal(short.status, 409);
  assert.match(short.body.message, /every class/);

  // Unchanged: the refusal happens before anything is written.
  const after = await view();
  assert.deepEqual(
    after.body.classes.map((c) => c.name),
    body.classes.map((c) => c.name),
  );
});

test('an order cannot mix two years', async () => {
  const { body } = await view();
  const lastYear = await call('principal', '?academicYear=2025-26');
  const old = classNamed(lastYear.body, 'Grade 7 (last year)');

  const mixed = await put('principal', '/classes/order', {
    ids: [...body.classes.map((c) => c.id), old.id],
  });
  assert.equal(mixed.status, 409, 'a class renumbered against a sequence it is not in');
});

test('the same class twice is refused rather than silently deduped', async () => {
  const { body } = await view();
  const ids = body.classes.map((c) => c.id);
  const twice = await put('principal', '/classes/order', { ids: [ids[0], ...ids] });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /same class twice/);
});

test('reordering is a write, so a clerk cannot', async () => {
  const { body } = await view();
  const refused = await put('clerk', '/classes/order', {
    ids: body.classes.map((c) => c.id),
  });
  assert.equal(refused.status, 403);
});

test('a drag leaves one audit row, not a dozen', async () => {
  // The trail has to read back as the decision somebody took. Twelve rows
  // each saying "ordinal 4 became 5" describe the mechanism and hide the act.
  const { rows } = await owner.query(
    `SELECT before, after FROM audit_event WHERE action = 'academic.classes_reordered'`,
  );
  assert.ok(rows.length >= 1, 'the reorder above should have written one');
  assert.ok(Array.isArray(rows[0].before.order), 'the order it was in');
  assert.ok(Array.isArray(rows[0].after.order), 'and the order it went to');
});

// -------------------------------------------------------------- the subjects

test('a subject code is stored the way it will be printed', async () => {
  const { status, body } = await post('principal', '/subjects', {
    code: ' math ',
    name: '  Mathematics ',
    academicYear: YEAR,
  });
  assert.equal(status, 201, JSON.stringify(body));

  const made = subjectCoded(body, 'MATH');
  assert.ok(made, 'upper cased, because "math" and "MATH" are one subject');
  assert.equal(made.name, 'Mathematics');

  // Which is also what stops the same subject being stored twice.
  const again = await post('principal', '/subjects', {
    code: 'Math',
    name: 'Maths',
    academicYear: YEAR,
  });
  assert.equal(again.status, 409);
});

test('a subject is taught to the classes the school ticks', async () => {
  const year = await view();
  const math = subjectCoded(year.body, 'MATH');
  const eight = classNamed(year.body, 'Grade 8');
  const eleven = classNamed(year.body, 'Grade 11');

  const set = await put('principal', `/subjects/${math.id}/classes`, {
    classIds: [eight.id, eleven.id],
  });
  assert.equal(set.status, 200);
  assert.deepEqual(subjectCoded(set.body, 'MATH').classIds.sort(), [eight.id, eleven.id].sort());

  // The timetable creator's weekly count (S4-API-52) survives a re-tick.
  await owner.query('UPDATE class_subject SET periods_per_week = 6 WHERE class_id = $1 AND subject_id = $2', [eight.id, math.id]);

  // Sent whole, so an untick is a shorter list rather than a second verb.
  const fewer = await put('principal', `/subjects/${math.id}/classes`, { classIds: [eight.id] });
  assert.deepEqual(subjectCoded(fewer.body, 'MATH').classIds, [eight.id]);
  const kept = await owner.query('SELECT periods_per_week FROM class_subject WHERE class_id = $1 AND subject_id = $2', [
    eight.id,
    math.id,
  ]);
  assert.equal(kept.rows[0].periods_per_week, 6, 'a class that keeps the subject keeps its periods a week');
});

test('a class from another year cannot take this year’s subject', async () => {
  const year = await view();
  const math = subjectCoded(year.body, 'MATH');

  const lastYear = await call('principal', '?academicYear=2025-26');
  const old = classNamed(lastYear.body, 'Grade 7 (last year)');

  const refused = await put('principal', `/subjects/${math.id}/classes`, { classIds: [old.id] });
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /not all in 2026-27/);
});

test('a subject somebody is taught refuses to be deleted, and retires instead', async () => {
  const year = await view();
  const math = subjectCoded(year.body, 'MATH');
  assert.equal(math.classIds.length, 1);

  const refused = await remove('principal', `/subjects/${math.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /taught to a class/);

  const retired = await patch('principal', `/subjects/${math.id}`, { active: false });
  assert.equal(subjectCoded(retired.body, 'MATH').active, false);

  // Taken off every class, it is a row nothing references and deletes for real.
  await put('principal', `/subjects/${math.id}/classes`, { classIds: [] });
  const gone = await remove('principal', `/subjects/${math.id}`);
  assert.equal(gone.status, 200);
  assert.ok(!subjectCoded(gone.body, 'MATH'));
});

// ------------------------------------------------------------- the two rules

test('every mutation leaves a trail', async () => {
  const { rows } = await owner.query(
    `SELECT action FROM audit_event
      WHERE action LIKE 'academic.%' ORDER BY action`,
  );
  const actions = new Set(rows.map((r) => r.action));

  // Not an exhaustive list - the point is that each verb writes one, because a
  // mutation that does not is rolled back by mutate() and would never have got
  // this far.
  for (const action of [
    'academic.class_created',
    'academic.class_retired',
    'academic.section_amended',
    'academic.section_deleted',
    'academic.subject_created',
    'academic.subject_classes_set',
    'academic.subject_deleted',
  ]) {
    assert.ok(actions.has(action), `no audit_event for ${action}`);
  }
});

test('another school’s class is not there to amend', async () => {
  // The neighbouring tenant's class, by id. RLS makes it zero rows, and zero
  // rows must read as "no such class" rather than as "not yours" - the second
  // would confirm the id exists somewhere.
  const refused = await patch('principal', `/classes/${school.otherTenantClassId}`, {
    name: 'Renamed by a stranger',
  });
  assert.equal(refused.status, 404);

  const { rows } = await owner.query('SELECT name FROM class WHERE id = $1', [
    school.otherTenantClassId,
  ]);
  assert.equal(rows[0].name, 'Their Grade 5', 'and it is untouched');
});

// ------------------------------------------------------------------ terms

const termNamed = (body, name) => body.terms.find((t) => t.name === name);

test('a school keeps its terms: added in order, from 1', async () => {
  const empty = await view();
  assert.deepEqual(empty.body.terms, [], 'no terms until the school adds them');

  const one = await post('principal', '/terms', {
    name: 'Term 1',
    academicYear: YEAR,
    startsOn: '2026-04-01',
    endsOn: '2026-09-30',
  });
  assert.equal(one.status, 201, JSON.stringify(one.body));
  const first = termNamed(one.body, 'Term 1');
  assert.equal(first.ordinal, 1);
  assert.equal(first.startsOn, '2026-04-01');
  assert.equal(first.endsOn, '2026-09-30');
  assert.equal(first.branchId, school.branchId, 'the first campus when none is named');

  // Dates are optional: a board template carries names only.
  const two = await post('principal', '/terms', { name: 'Term 2', academicYear: YEAR });
  assert.equal(two.status, 201, JSON.stringify(two.body));
  assert.equal(termNamed(two.body, 'Term 2').ordinal, 2);
  assert.equal(termNamed(two.body, 'Term 2').startsOn, null);
  assert.deepEqual(two.body.terms.map((t) => t.name), ['Term 1', 'Term 2']);
});

test('terms are the principal’s to write and anybody’s to read', async () => {
  const refused = await post('clerk', '/terms', { name: 'Term 9', academicYear: YEAR });
  assert.equal(refused.status, 403);

  const read = await view('clerk');
  assert.equal(read.status, 200);
  assert.ok(termNamed(read.body, 'Term 1'));
});

test('a term name is taken case-blind, because a kit looks it up that way', async () => {
  const again = await post('principal', '/terms', { name: ' term 1 ', academicYear: YEAR });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already has a term called Term 1/);
});

test('term dates come as a pair, inside the year, and never overlap', async () => {
  const half = await post('principal', '/terms', {
    name: 'Half given',
    academicYear: YEAR,
    startsOn: '2026-10-01',
  });
  assert.equal(half.status, 409);
  assert.match(half.body.message, /both a first and a last day/);

  const backwards = await post('principal', '/terms', {
    name: 'Backwards',
    academicYear: YEAR,
    startsOn: '2026-12-01',
    endsOn: '2026-10-01',
  });
  assert.equal(backwards.status, 409);
  assert.match(backwards.body.message, /cannot end before it starts/);

  // 2025 for 2026: the typo this check is for.
  const outside = await post('principal', '/terms', {
    name: 'Wrong year',
    academicYear: YEAR,
    startsOn: '2025-10-01',
    endsOn: '2026-03-31',
  });
  assert.equal(outside.status, 409);
  assert.match(outside.body.message, /between 2026-04-01 and 2027-03-31/);

  const overlap = await post('principal', '/terms', {
    name: 'Overlapping',
    academicYear: YEAR,
    startsOn: '2026-09-30',
    endsOn: '2026-12-31',
  });
  assert.equal(overlap.status, 409);
  assert.match(overlap.body.message, /overlap Term 1/);

  const notADay = await post('principal', '/terms', {
    name: 'A timestamp',
    academicYear: YEAR,
    startsOn: '2026-10-01T00:00:00Z',
    endsOn: '2026-12-31',
  });
  assert.equal(notADay.status, 400);

  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM academic_term WHERE tenant_id = $1`,
    [school.tenantId],
  );
  assert.equal(rows[0].n, 2, 'nothing refused was written');
});

test('a term is renamed and dated, and its dates can be cleared', async () => {
  const { body } = await view();
  const two = termNamed(body, 'Term 2');

  // The day after Term 1 ends: adjoining is not overlapping.
  const dated = await patch('principal', `/terms/${two.id}`, {
    name: 'Term 2 (Oct-Mar)',
    startsOn: '2026-10-01',
    endsOn: '2027-03-31',
  });
  assert.equal(dated.status, 200, JSON.stringify(dated.body));
  const renamed = termNamed(dated.body, 'Term 2 (Oct-Mar)');
  assert.equal(renamed.startsOn, '2026-10-01');
  assert.equal(renamed.endsOn, '2027-03-31');

  // Amending one term never trips over its own dates.
  const same = await patch('principal', `/terms/${two.id}`, { endsOn: '2027-03-30' });
  assert.equal(same.status, 200, JSON.stringify(same.body));

  const half = await patch('principal', `/terms/${two.id}`, { startsOn: null });
  assert.equal(half.status, 409, 'clearing one date leaves a term that never starts');

  const cleared = await patch('principal', `/terms/${two.id}`, { startsOn: null, endsOn: null });
  assert.equal(cleared.status, 200);
  assert.equal(termNamed(cleared.body, 'Term 2 (Oct-Mar)').startsOn, null);

  const taken = await patch('principal', `/terms/${two.id}`, { name: 'TERM 1' });
  assert.equal(taken.status, 409);
});

test('terms are put in order whole, and renumbered from 1', async () => {
  const { body } = await view();
  const [one, two] = body.terms;

  const partial = await put('principal', '/terms/order', { ids: [two.id] });
  assert.equal(partial.status, 409);
  assert.match(partial.body.message, /every term of 2026-27/);

  const swapped = await put('principal', '/terms/order', { ids: [two.id, one.id] });
  assert.equal(swapped.status, 200, JSON.stringify(swapped.body));
  assert.deepEqual(
    swapped.body.terms.map((t) => [t.name, t.ordinal]),
    [
      [two.name, 1],
      [one.name, 2],
    ],
  );

  await put('principal', '/terms/order', { ids: [one.id, two.id] });
});

test('a term a kit names refuses to be deleted; one nothing names goes', async () => {
  const { body } = await view();
  const one = termNamed(body, 'Term 1');
  await owner.query(
    `INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, designation, term_id)
     VALUES ($1, $2, 'Teacher diary', $3, 'staff', 'teacher', $4)`,
    [school.tenantId, school.branchId, YEAR, one.id],
  );

  const refused = await remove('principal', `/terms/${one.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /named by a kit/);

  const spare = await post('principal', '/terms', { name: 'Spare', academicYear: YEAR });
  const gone = await remove('principal', `/terms/${termNamed(spare.body, 'Spare').id}`);
  assert.equal(gone.status, 200);
  assert.ok(!termNamed(gone.body, 'Spare'));
});

test('every term write leaves a trail', async () => {
  const { rows } = await owner.query(
    `SELECT DISTINCT action FROM audit_event WHERE action LIKE 'academic.term%'`,
  );
  const actions = new Set(rows.map((r) => r.action));
  for (const action of [
    'academic.term_created',
    'academic.term_amended',
    'academic.terms_reordered',
    'academic.term_deleted',
  ]) {
    assert.ok(actions.has(action), `no audit_event for ${action}`);
  }
});

test('another school’s term is neither listed nor there to amend', async () => {
  const { body } = await view();
  assert.ok(!body.terms.some((t) => t.id === school.otherTenantTermId));

  const refused = await patch('principal', `/terms/${school.otherTenantTermId}`, { name: 'Mine now' });
  assert.equal(refused.status, 404);
  const deleted = await remove('principal', `/terms/${school.otherTenantTermId}`);
  assert.equal(deleted.status, 404);

  const { rows } = await owner.query('SELECT name FROM academic_term WHERE id = $1', [
    school.otherTenantTermId,
  ]);
  assert.equal(rows[0].name, 'Their Term 1', 'and it is untouched');
});

async function buildSchool() {
  const tenant = async (slug, name) => {
    const { rows } = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
      [slug, name],
    );
    return rows[0].id;
  };
  const tenantId = await tenant('academic-school', 'Academic School');
  const otherId = await tenant('next-door', 'Next Door School');

  const branch = async (t, code) => {
    const { rows } = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [t, code],
    );
    return rows[0].id;
  };
  const branchId = await branch(tenantId, 'MAIN');
  const otherBranchId = await branch(otherId, 'MAIN');

  const klass = async (t, b, name, ordinal, year) => {
    const { rows } = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [t, b, year, name, ordinal],
    );
    return rows[0].id;
  };

  const eight = await klass(tenantId, branchId, 'Grade 8', 8, YEAR);
  // No sections, no students. The row this endpoint exists to show.
  await klass(tenantId, branchId, 'Grade 11', 11, YEAR);
  await klass(tenantId, branchId, 'Grade 7 (last year)', 7, '2025-26');
  const otherTenantClassId = await klass(otherId, otherBranchId, 'Their Grade 5', 5, YEAR);
  const otherTerm = await owner.query(
    `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Their Term 1', 1) RETURNING id`,
    [otherId, otherBranchId, YEAR],
  );
  const otherTenantTermId = otherTerm.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key}@academic.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    clerk: await user('clerk'),
    outsider: await user('outsider'),
  };

  const section = async (classId, name, teacher) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, name, teacher],
    );
    return rows[0].id;
  };
  const eightA = await section(eight, 'A', people.clerk);
  await section(eight, 'B', null);

  let n = 0;
  const student = async (name, sectionId, status = 'enrolled') => {
    n += 1;
    await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, branchId, `ADM-${n}`, name, sectionId, status],
    );
  };
  await student('Asha Menon', eightA);
  await student('Rohan Iyer', eightA);
  // Gone, but their record still names 8-A. Counted by the delete refusal and
  // not by the number on screen.
  await student('Old Boy', eightA, 'alumni');

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    clerk: await role('clerk'),
    outsider: await role('outsider'),
  };

  const cell = (roleId, module, level) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, roleId, module, level],
    );
  await cell(roles.principal, 'student_records', 'W');
  await cell(roles.principal, 'roles_audit', 'W');
  // Reads the school, authors nothing: the shape this screen's no-permission
  // state is for.
  await cell(roles.clerk, 'student_records', 'R');
  // No cell on student_records at all.
  await cell(roles.outsider, 'attendance', 'R');

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, userId, roleId],
    );
  await grant(people.principal, roles.principal);
  await grant(people.clerk, roles.clerk);
  await grant(people.outsider, roles.outsider);

  return { tenantId, branchId, otherTenantClassId, otherTenantTermId, people };
}
