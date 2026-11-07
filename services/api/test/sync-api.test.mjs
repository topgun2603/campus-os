import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The change feed (S3-MOB-03, ADR 0011), over HTTP.
 *
 * What a phone may hold is what the console would show the same person, and
 * these tests are mostly about the ways that stops being true without any
 * row the phone holds changing: another school, a child moving section, a
 * teacher given a different room, a parent unlinked - and a transaction that
 * commits after a faster one, which is how a cursor skips a row.
 *
 * The tests share one school and run in order; each says what it changes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_sync_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const TODAY = new Date().toISOString().slice(0, 10);

let owner;
let app;
let base;
const token = {};
const ids = {};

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

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  await buildSchool(auth);
  await buildOtherSchool(auth);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacherA', 'teacherB', 'parent', 'librarian', 'pupil']) {
    token[who] = await signIn('sync-school', `${who.toLowerCase()}@sync.example`);
  }
  token.otherPrincipal = await signIn('other-school', 'principal@other.example');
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

/**
 * Waits until every transaction this test has committed is below the feed's
 * watermark. The watermark is the oldest transaction running anywhere on the
 * server - including other test files' - so a write is not served the
 * instant it commits, and a test that asserted it was would be flaky by
 * design rather than by accident.
 */
async function settle() {
  const { rows } = await owner.query('SELECT pg_current_xact_id()::text AS x');
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { rows: ok } = await owner.query(
      'SELECT pg_snapshot_xmin(pg_current_snapshot()) > $1::xid8 AS ok',
      [rows[0].x],
    );
    if (ok[0].ok) return;
    if (Date.now() > deadline) throw new Error('the watermark never passed this test’s writes');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const pull = async (who, table, { since, limit } = {}) => {
  const query = new URLSearchParams();
  if (since !== undefined) query.set('since', since);
  if (limit !== undefined) query.set('limit', String(limit));
  const response = await fetch(`${base}/v1/sync/${table}?${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

/** Every page from a cursor, as one list of changes and the cursor at the end. */
async function drain(who, table, since, limit = 100) {
  const changes = [];
  let cursor = since;
  let reset = false;
  for (let i = 0; i < 50; i += 1) {
    const { status, body } = await pull(who, table, { since: cursor, limit });
    assert.equal(status, 200, JSON.stringify(body));
    if (i === 0) reset = body.reset;
    changes.push(...body.changes);
    cursor = body.next;
    if (!body.hasMore) return { changes, cursor, reset };
  }
  throw new Error('the feed never ran dry');
}

/**
 * What a phone would hold after applying these changes to what it held: the
 * client's half of the contract, written out once so the tests can assert on
 * the result rather than on the wire.
 */
function apply(held, { changes, reset }) {
  const next = reset ? new Map() : new Map(held);
  for (const change of changes) {
    if (change.op === 'upsert') next.set(change.id, change.row);
    else if (change.op === 'delete') next.delete(change.id);
    else if (change.op === 'evict') {
      for (const [id, row] of next) if (row.studentId === change.studentId) next.delete(id);
    }
  }
  return next;
}

const names = (held) => [...held.values()].map((row) => row.fullName).sort();

async function buildSchool(auth) {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('sync-school', 'Sync School') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  ids.tenant = tenantId;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  ids.branch = branchId;

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key.toLowerCase()}@sync.example`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  for (const who of ['principal', 'teacherA', 'teacherB', 'parent', 'librarian', 'pupil']) {
    ids[who] = await user(who);
  }

  const klass = async (name, ordinal) => {
    const { rows } = await owner.query(
      "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, $4) RETURNING id",
      [tenantId, branchId, name, ordinal],
    );
    return rows[0].id;
  };
  ids.two = await klass('Grade 2', 2);
  ids.three = await klass('Grade 3', 3);

  const section = async (classId, name, teacher) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, classId, name, teacher],
    );
    return rows[0].id;
  };
  ids.twoA = await section(ids.two, 'A', ids.teacherA);
  ids.twoB = await section(ids.two, 'B', ids.teacherB);
  ids.threeA = await section(ids.three, 'A', null);

  let n = 0;
  const student = async (name, sectionId) => {
    n += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, medical_notes)
       VALUES ($1, $2, $3, $4, $5, 'Asthma inhaler in bag') RETURNING id`,
      [tenantId, branchId, `ADM-${n}`, name, sectionId],
    );
    const id = rows[0].id;
    await owner.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, state, source, marked_by_user_id,
          client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'present', 'teacher', $5, now(), $6)`,
      [tenantId, branchId, id, TODAY, ids.principal, `seed-${id}`],
    );
    return id;
  };
  ids.asha = await student('Asha', ids.twoA);
  ids.rohan = await student('Rohan', ids.twoA);
  ids.diya = await student('Diya', ids.twoB);
  ids.vikram = await student('Vikram', ids.threeA);
  ids.meera = await student('Meera', ids.threeA);

  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, ids.vikram, ids.parent],
  );
  // Diya's own login (student.user_id, 0044): a pupil reaches their own record.
  await owner.query('UPDATE student SET user_id = $1 WHERE id = $2', [ids.pupil, ids.diya]);

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    parent: await role('parent'),
    librarian: await role('librarian'),
    pupil: await role('pupil'),
  };
  const cell = (roleId, module, level, mask = null) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, roleId, module, level, mask],
    );
  await cell(roles.principal, 'student_records', 'W');
  await cell(roles.principal, 'attendance', 'W');
  await cell(roles.class_teacher, 'student_records', 'R', { deny: ['medical_notes'] });
  await cell(roles.class_teacher, 'attendance', 'W');
  await cell(roles.parent, 'student_records', 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.parent, 'attendance', 'R');
  // A school that lets pupils see their own attendance on the phone: a cell,
  // not code (the shipped pupil preset has neither module).
  await cell(roles.pupil, 'student_records', 'R', { deny: ['medical_notes', 'counsellor_notes'] });
  await cell(roles.pupil, 'attendance', 'R');
  // The librarian has no cell on either module.

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(ids.principal, roles.principal, null, null);
  await grant(ids.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(ids.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(ids.parent, roles.parent, null, { own_children: true });
  await grant(ids.librarian, roles.librarian, branchId, null);
  await grant(ids.pupil, roles.pupil, branchId, { own_record: true });
}

async function buildOtherSchool(auth) {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id",
  );
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Other', 'principal@other.example', 'active') RETURNING id",
    [tenantId],
  );
  const userId = u.rows[0].id;
  await auth.setPassword(tenantId, userId, PASSWORD);
  const k = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 2', 2) RETURNING id",
    [tenantId, branchId],
  );
  const s = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, k.rows[0].id],
  );
  const st = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, 'O-1', 'Other Child', $3) RETURNING id`,
    [tenantId, branchId, s.rows[0].id],
  );
  ids.otherChild = st.rows[0].id;
  await owner.query(
    `INSERT INTO attendance_mark
       (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
     VALUES ($1, $2, $3, $4, 'absent', 'rfid', now(), 'other-1')`,
    [tenantId, branchId, ids.otherChild, TODAY],
  );
  const r = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'principal') RETURNING id",
    [tenantId],
  );
  for (const module of ['student_records', 'attendance']) {
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, 'R')",
      [tenantId, r.rows[0].id, module],
    );
  }
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
    [tenantId, userId, r.rows[0].id],
  );
}

// ---------------------------------------------------------- the first sync

test('a first sync starts the table and holds what the console would show', async () => {
  await settle();
  const principal = await drain('principal', 'students');
  assert.equal(principal.reset, true, 'no cursor means start over');
  assert.deepEqual(names(apply(new Map(), principal)), ['Asha', 'Diya', 'Meera', 'Rohan', 'Vikram']);

  const teacher = await drain('teacherA', 'students');
  assert.deepEqual(names(apply(new Map(), teacher)), ['Asha', 'Rohan']);
});

test('another school gets nothing of this one, and this one nothing of it', async () => {
  for (const table of ['students', 'sections', 'classes', 'attendance-marks']) {
    const other = await drain('otherPrincipal', table);
    const theirs = JSON.stringify(other.changes);
    for (const id of [ids.asha, ids.rohan, ids.diya, ids.vikram, ids.meera, ids.twoA, ids.two]) {
      assert.ok(!theirs.includes(id), `${table}: another school was sent ${id}`);
    }
    assert.equal(other.changes.length, 1, `${table}: exactly their own one row`);

    const ours = await drain('principal', table);
    assert.ok(!JSON.stringify(ours.changes).includes(ids.otherChild), `${table}: leaked the other way`);
  }
});

test('a parent is sent their own child and nothing else, in every table', async () => {
  const students = apply(new Map(), await drain('parent', 'students'));
  assert.deepEqual([...students.keys()], [ids.vikram]);

  const marks = apply(new Map(), await drain('parent', 'attendance-marks'));
  assert.deepEqual([...marks.values()].map((m) => m.studentId), [ids.vikram]);

  const sections = apply(new Map(), await drain('parent', 'sections'));
  assert.deepEqual([...sections.keys()], [ids.threeA]);

  const classes = apply(new Map(), await drain('parent', 'classes'));
  assert.deepEqual([...classes.keys()], [ids.three]);
});

test('a field the role may not read is absent from the row, as on the roster', async () => {
  const principal = apply(new Map(), await drain('principal', 'students'));
  assert.equal(principal.get(ids.asha).medicalNotes, 'Asthma inhaler in bag');

  const teacher = apply(new Map(), await drain('teacherA', 'students'));
  const asha = teacher.get(ids.asha);
  assert.ok(!('medicalNotes' in asha), 'withheld, not blanked');
  assert.ok('counsellorNotes' in asha, 'only what the mask names is withheld');
  assert.equal(asha.updatedAt, new Date(asha.updatedAt).toISOString());
});

test('somebody without the module is refused, and nobody signed out is let in', async () => {
  for (const table of ['students', 'sections', 'classes', 'attendance-marks']) {
    assert.equal((await pull('librarian', table)).status, 403, table);
    assert.equal((await pull(null, table)).status, 401, table);
  }
});

test('a cursor the feed did not issue is a 400, not a 500', async () => {
  for (const since of ['nonsense', Buffer.from('{"v":1,"x":"1;drop"}').toString('base64url')]) {
    assert.equal((await pull('principal', 'students', { since })).status, 400);
  }
  assert.equal((await pull('principal', 'students', { limit: 0 })).status, 400);
  assert.equal((await pull('principal', 'students', { limit: 1001 })).status, 400);
});

// --------------------------------------------------------------- the cursor

test('pagination with limit is exact, and a current cursor is quiet', async () => {
  const sizes = [];
  const seen = [];
  let since;
  for (;;) {
    const { body } = await pull('principal', 'students', { since, limit: 2 });
    sizes.push(body.changes.length);
    seen.push(...body.changes.map((c) => c.id));
    since = body.next;
    if (!body.hasMore) break;
  }
  assert.deepEqual(sizes, [2, 2, 1]);
  assert.equal(new Set(seen).size, 5, 'no row twice');

  const quiet = await pull('principal', 'students', { since, limit: 2 });
  assert.equal(quiet.body.reset, false);
  assert.deepEqual(quiet.body.changes, []);
  assert.equal(quiet.body.hasMore, false);
  assert.equal(quiet.body.next, since, 'nothing new, so the cursor does not move');
});

test('a row committed after a later one is not skipped', async () => {
  await settle();
  const { cursor } = await drain('principal', 'students');

  /*
   * The bug a timestamp or a bare sequence has: the slow transaction takes
   * the earlier position, the fast one commits first, a phone pulls in
   * between and moves its cursor past the slow one's row before it exists.
   */
  const slow = new pg.Client({ connectionString: ownerUrl.toString() });
  const fast = new pg.Client({ connectionString: ownerUrl.toString() });
  await slow.connect();
  await fast.connect();
  try {
    await slow.query('BEGIN');
    await slow.query("UPDATE student SET full_name = 'Asha M' WHERE id = $1", [ids.asha]);
    await fast.query('BEGIN');
    await fast.query("UPDATE student SET full_name = 'Rohan I' WHERE id = $1", [ids.rohan]);
    await fast.query('COMMIT');

    // The fast commit is held back behind the slow transaction, not served.
    const between = await pull('principal', 'students', { since: cursor });
    assert.deepEqual(between.body.changes, []);
    assert.equal(between.body.next, cursor);

    await slow.query('COMMIT');
  } finally {
    await slow.end();
    await fast.end();
  }

  // The slow row really did take the earlier position - the case that skips.
  const { rows } = await owner.query(
    'SELECT id, sync_seq::bigint AS seq FROM student WHERE id = ANY($1::uuid[])',
    [[ids.asha, ids.rohan]],
  );
  const seq = Object.fromEntries(rows.map((r) => [r.id, BigInt(r.seq)]));
  assert.ok(seq[ids.asha] < seq[ids.rohan], 'the slow transaction holds the lower sequence');

  await settle();
  const after = await drain('principal', 'students', cursor);
  assert.deepEqual(after.changes.map((c) => c.row.fullName).sort(), ['Asha M', 'Rohan I']);
});

// ------------------------------------------------------------- tombstones

test('a deleted row reaches the phones that held it as a removal', async () => {
  await settle();
  const before = {
    principal: await drain('principal', 'students'),
    principalMarks: await drain('principal', 'attendance-marks'),
    teacher: await drain('teacherA', 'students'),
  };
  const held = apply(new Map(), before.principal);
  const heldMarks = apply(new Map(), before.principalMarks);
  assert.ok(held.has(ids.meera));

  await owner.query('DELETE FROM student WHERE id = $1', [ids.meera]);
  await settle();

  const principal = await drain('principal', 'students', before.principal.cursor);
  assert.deepEqual(principal.changes, [{ op: 'delete', id: ids.meera }]);
  assert.ok(!apply(held, principal).has(ids.meera));

  const marks = await drain('principal', 'attendance-marks', before.principalMarks.cursor);
  const left = apply(heldMarks, marks);
  assert.ok(![...left.values()].some((m) => m.studentId === ids.meera), 'her marks go too');
  assert.equal(left.size, heldMarks.size - 1);

  // A teacher who never held her is not told she existed.
  const teacher = await drain('teacherA', 'students', before.teacher.cursor);
  assert.deepEqual(teacher.changes, []);
});

// ------------------------------------------------------------ reach changes

test('a child who moves section is evicted from the old teacher and sent to the new', async () => {
  await settle();
  const a = await drain('teacherA', 'students');
  const aMarks = await drain('teacherA', 'attendance-marks');
  const b = await drain('teacherB', 'students');
  const bMarks = await drain('teacherB', 'attendance-marks');
  const p = await drain('principal', 'students');

  await owner.query('UPDATE student SET section_id = $1 WHERE id = $2', [ids.twoB, ids.rohan]);
  await settle();

  // The old teacher: the child goes, and every mark held for them, though no
  // mark changed.
  const aNext = await drain('teacherA', 'students', a.cursor);
  assert.equal(aNext.reset, false, 'a row moving is not a reach change');
  assert.deepEqual(aNext.changes, [{ op: 'delete', id: ids.rohan }]);
  assert.deepEqual(names(apply(apply(new Map(), a), aNext)), ['Asha M']);

  const aMarksNext = await drain('teacherA', 'attendance-marks', aMarks.cursor);
  assert.deepEqual(aMarksNext.changes, [{ op: 'evict', studentId: ids.rohan }]);
  const aHeld = apply(apply(new Map(), aMarks), aMarksNext);
  assert.deepEqual([...aHeld.values()].map((m) => m.studentId), [ids.asha]);

  // The new teacher: the child arrives, and brings their marks.
  const bNext = await drain('teacherB', 'students', b.cursor);
  assert.deepEqual(bNext.changes.map((c) => [c.op, c.id]), [['upsert', ids.rohan]]);
  const bMarksNext = await drain('teacherB', 'attendance-marks', bMarks.cursor);
  const bHeld = apply(apply(new Map(), bMarks), bMarksNext);
  assert.deepEqual([...bHeld.values()].map((m) => m.studentId).sort(), [ids.diya, ids.rohan].sort());

  // The principal reaches both rooms: an update, never a removal.
  const pNext = await drain('principal', 'students', p.cursor);
  assert.deepEqual(pNext.changes.map((c) => c.op), ['upsert']);
});

test('a teacher given another section starts over and loses the old one', async () => {
  await settle();
  const students = await drain('teacherA', 'students');
  const marks = await drain('teacherA', 'attendance-marks');
  const sections = await drain('teacherA', 'sections');
  assert.deepEqual(names(apply(new Map(), students)), ['Asha M']);

  // No synced row about a child changes. What changes is whose room it is.
  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [ids.teacherB, ids.twoA]);
  await owner.query('UPDATE section SET class_teacher_id = $1 WHERE id = $2', [ids.teacherA, ids.threeA]);
  await settle();

  const next = await drain('teacherA', 'students', students.cursor);
  assert.equal(next.reset, true, 'the reach fingerprint changed');
  assert.deepEqual(names(apply(apply(new Map(), students), next)), ['Vikram']);

  const nextMarks = await drain('teacherA', 'attendance-marks', marks.cursor);
  assert.equal(nextMarks.reset, true);
  const heldMarks = apply(apply(new Map(), marks), nextMarks);
  assert.deepEqual([...heldMarks.values()].map((m) => m.studentId), [ids.vikram]);

  const nextSections = await drain('teacherA', 'sections', sections.cursor);
  assert.equal(nextSections.reset, true);
  assert.deepEqual([...apply(new Map(), nextSections).keys()], [ids.threeA]);

  // And having started over, the new cursor is quiet.
  const quiet = await pull('teacherA', 'students', { since: next.cursor });
  assert.equal(quiet.body.reset, false);
  assert.deepEqual(quiet.body.changes, []);
});

test('a parent unlinked from a child has the child evicted', async () => {
  await settle();
  const students = await drain('parent', 'students');
  const marks = await drain('parent', 'attendance-marks');
  assert.deepEqual([...apply(new Map(), students).keys()], [ids.vikram]);

  await owner.query('DELETE FROM student_guardian WHERE user_id = $1', [ids.parent]);
  await settle();

  const next = await drain('parent', 'students', students.cursor);
  assert.equal(next.reset, true);
  assert.equal(apply(apply(new Map(), students), next).size, 0);

  const nextMarks = await drain('parent', 'attendance-marks', marks.cursor);
  assert.equal(nextMarks.reset, true);
  assert.equal(apply(apply(new Map(), marks), nextMarks).size, 0);
});

test('a tightened field mask starts the student table over without the field', async () => {
  await settle();
  const before = await drain('principal', 'students');
  assert.ok('medicalNotes' in apply(new Map(), before).get(ids.asha));

  await owner.query(
    `UPDATE role_permission SET field_mask = '{"deny": ["medical_notes"]}'
      WHERE module = 'student_records' AND role_id = (SELECT id FROM role WHERE key = 'principal' AND tenant_id = $1)`,
    [ids.tenant],
  );
  const next = await drain('principal', 'students', before.cursor);
  assert.equal(next.reset, true);
  const held = apply(apply(new Map(), before), next);
  assert.ok(!('medicalNotes' in held.get(ids.asha)));
});

test('a pupil is sent their own record and marks, and loses them with the login', async () => {
  await settle();
  const students = await drain('pupil', 'students');
  assert.deepEqual([...apply(new Map(), students).keys()], [ids.diya]);
  const marks = await drain('pupil', 'attendance-marks');
  const held = apply(new Map(), marks);
  assert.deepEqual([...held.values()].map((m) => m.studentId), [ids.diya]);

  // A mark removed is a removal on the pupil's phone too: the tombstone is
  // asked the pupil's own rule, the student's login, like any other reach.
  const [markId] = held.keys();
  await owner.query('DELETE FROM attendance_mark WHERE id = $1', [markId]);
  await settle();
  const afterDelete = await drain('pupil', 'attendance-marks', marks.cursor);
  assert.equal(afterDelete.reset, false);
  assert.deepEqual(afterDelete.changes, [{ op: 'delete', id: markId, studentId: ids.diya }]);

  // The login taken off the record is a reach change no synced row shows.
  await owner.query('UPDATE student SET user_id = NULL WHERE id = $1', [ids.diya]);
  await settle();
  const next = await drain('pupil', 'students', students.cursor);
  assert.equal(next.reset, true);
  assert.equal(apply(apply(new Map(), students), next).size, 0);
});
