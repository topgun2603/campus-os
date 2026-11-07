import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0062: who I may message (S3-API-28).
 *
 * chat_contacts() is built from 0044's predicates, and these tests hold it to
 * two promises, both against the database's own refusals rather than a list
 * written down here:
 *
 *   everybody it offers, the database accepts - a one-to-one with the seats the
 *   row names is written and a message posted in it, as the application role;
 *
 *   nobody the rules refuse is offered - not a child to an adult who neither
 *   guards nor teaches them, not a pupil to a pupil, not a parent to a parent,
 *   not somebody who has left, not anybody at another school.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_contacts_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const urlFor = (name, user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  if (user) {
    url.username = user;
    url.password = 'ai_school_dev';
  }
  return url.toString();
};

let db;
let app;
let A;
let B;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();
  app = new pg.Client({ connectionString: urlFor(dbName, 'ai_school_app') });
  await app.connect();

  A = await school('a');
  B = await school('b');
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ the school

/**
 * Two campuses. On the first, 7-A (class teacher classT, subjT timetabled to
 * it) and 7-B (class teacher otherT, who is also Diya's guardian), a head who
 * teaches nobody, and a teacher who has left. On the second, one teacher alone.
 *
 *   7-A   Aarav (login; parent, and a disabled second guardian), Diya (login;
 *         parent2 and otherT), Meera (no login; meeraParent), Zara (an alumna
 *         with a login; alumniParent)
 *   7-B   Ravi (login; parentB)
 *
 * And a stranger with an account and no link to anybody.
 */
async function school(tag) {
  const stamp = `${tag}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `contacts-${stamp}`,
  ]);
  const campus = async (code) =>
    one('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [
      tenant,
      `${code}-${stamp}`.slice(0, 16).toUpperCase(),
    ]);
  const branch = await campus('A1');
  const far = await campus('A2');

  const u = {};
  for (const who of [
    'classT', 'subjT', 'otherT', 'head', 'farT', 'leftT',
    'parent', 'parent2', 'parentB', 'disabledParent', 'meeraParent', 'alumniParent',
    'pupil', 'pupil2', 'pupilB', 'alumni', 'stranger',
  ]) {
    u[who] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`,
        who === 'disabledParent' ? 'disabled' : 'active'],
    );
  }

  const staffIds = {};
  for (const [who, at, status] of [
    ['classT', branch, 'active'],
    ['subjT', branch, 'active'],
    ['otherT', branch, 'active'],
    ['head', branch, 'on_leave'],
    ['farT', far, 'active'],
    ['leftT', branch, 'left'],
  ]) {
    staffIds[who] = await one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on,
                          status, left_on)
       VALUES ($1, $2, $3, $4, $5, '2024-06-01', $6, $7) RETURNING id`,
      [tenant, at, `${who}-${stamp}`, who, u[who], status, status === 'left' ? '2026-09-30' : null],
    );
  }

  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 7', '2026-27', 7) RETURNING id`,
    [tenant, branch],
  );
  const section = async (name, teacher) =>
    one(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenant, classId, name, teacher],
    );
  const sevenA = await section('A', u.classT);
  const sevenB = await section('B', u.otherT);

  const period = await one(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
    [tenant, branch],
  );
  // subjT teaches 7-A; leftT once did.
  for (const [who, day] of [['subjT', 1], ['leftT', 2]]) {
    await db.query(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week,
                                    teacher_staff_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenant, branch, sevenA, period, day, staffIds[who]],
    );
  }

  const child = (name, sec, login, status = 'enrolled') =>
    one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenant, branch, `${name}-${stamp}`, name, sec, login, status],
    );
  const s = {
    aarav: await child('Aarav', sevenA, u.pupil),
    diya: await child('Diya', sevenA, u.pupil2),
    meera: await child('Meera', sevenA, null),
    zara: await child('Zara', sevenA, u.alumni, 'alumni'),
    ravi: await child('Ravi', sevenB, u.pupilB),
  };
  for (const [parent, kid] of [
    [u.parent, s.aarav],
    [u.disabledParent, s.aarav],
    [u.parent2, s.diya],
    [u.otherT, s.diya],
    [u.meeraParent, s.meera],
    [u.alumniParent, s.zara],
    [u.parentB, s.ravi],
  ]) {
    await db.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Guardian')`,
      [tenant, kid, parent],
    );
  }

  return { tenant, branch, far, s, u, staffIds };
}

// ------------------------------------------------------------------ plumbing

async function asApp(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

const contactsOf = (ctx, user, asTenant = ctx) =>
  asApp(asTenant, async () => {
    const { rows } = await app.query('SELECT * FROM chat_contacts($1, $2)', [ctx.tenant, user]);
    return rows;
  });

/** A row as a short readable line, by the fixture's own names. */
function describe(ctx, row) {
  const name = (id) => Object.keys(ctx.u).find((k) => ctx.u[k] === id) ?? id;
  const kid = (id) => (id ? Object.keys(ctx.s).find((k) => ctx.s[k] === id) ?? id : '-');
  return `${name(row.contact_user_id)}:${row.relation}:${kid(row.student_id)}`;
}

const lines = async (ctx, who) =>
  (await contactsOf(ctx, ctx.u[who])).map((r) => describe(ctx, r)).sort();

// ---------------------------------------------------------- who is offered

test('a class teacher: the pupils they teach, their guardians, and colleagues on their campus', async () => {
  assert.deepEqual(await lines(A, 'classT'), [
    'head:colleague:-',
    'meeraParent:guardian:meera',
    'otherT:colleague:-',
    'otherT:guardian:diya',
    'parent2:guardian:diya',
    'parent:guardian:aarav',
    'pupil2:pupil:diya',
    'pupil:pupil:aarav',
    'subjT:colleague:-',
  ]);
});

test('a subject teacher reaches the section they are timetabled to, as the class teacher does', async () => {
  assert.deepEqual(await lines(A, 'subjT'), [
    'classT:colleague:-',
    'head:colleague:-',
    'meeraParent:guardian:meera',
    'otherT:colleague:-',
    'otherT:guardian:diya',
    'parent2:guardian:diya',
    'parent:guardian:aarav',
    'pupil2:pupil:diya',
    'pupil:pupil:aarav',
  ]);
});

test('a parent: their children’s teachers, and nobody else', async () => {
  assert.deepEqual(await lines(A, 'parent'), [
    'classT:class_teacher:aarav',
    'subjT:teacher:aarav',
  ]);
  assert.deepEqual(await lines(A, 'parentB'), ['otherT:class_teacher:ravi']);
  // A child with no login still has a parent who can reach the teacher.
  assert.deepEqual(await lines(A, 'meeraParent'), [
    'classT:class_teacher:meera',
    'subjT:teacher:meera',
  ]);
});

test('a pupil: their own teachers, never another pupil', async () => {
  assert.deepEqual(await lines(A, 'pupil'), ['classT:class_teacher:aarav', 'subjT:teacher:aarav']);
  assert.deepEqual(await lines(A, 'pupilB'), ['otherT:class_teacher:ravi']);
});

test('a teacher who is also a parent is offered both ways, each with its own seat', async () => {
  const rows = await contactsOf(A, A.u.otherT);
  assert.deepEqual(rows.map((r) => describe(A, r)).sort(), [
    'classT:class_teacher:diya',
    'classT:colleague:-',
    'head:colleague:-',
    'parentB:guardian:ravi',
    'pupilB:pupil:ravi',
    'subjT:colleague:-',
    'subjT:teacher:diya',
  ]);
  const asParent = rows.find((r) => r.relation === 'class_teacher');
  assert.equal(asParent.my_party_kind, 'guardian');
  assert.equal(asParent.my_for_student, A.s.diya);
  const asTeacher = rows.find((r) => r.relation === 'pupil');
  assert.equal(asTeacher.my_party_kind, 'staff');
  assert.equal(asTeacher.my_for_student, null);
});

test('nobody is offered to somebody the rules give no line', async () => {
  for (const who of ['stranger', 'leftT', 'alumni', 'alumniParent']) {
    assert.deepEqual(await lines(A, who), [], who);
  }
  // A head who teaches nobody has colleagues, and no child and no parent.
  assert.deepEqual(await lines(A, 'head'), [
    'classT:colleague:-',
    'otherT:colleague:-',
    'subjT:colleague:-',
  ]);
  // Alone on a campus is alone.
  assert.deepEqual(await lines(A, 'farT'), []);
});

test('nobody the rules refuse appears anywhere: no left teacher, no alumna, no disabled login, no stranger', async () => {
  const forbidden = new Set([A.u.leftT, A.u.alumni, A.u.alumniParent, A.u.disabledParent, A.u.stranger]);
  for (const who of Object.keys(A.u)) {
    for (const row of await contactsOf(A, A.u[who])) {
      assert.ok(!forbidden.has(row.contact_user_id), `${who} was offered ${describe(A, row)}`);
      assert.notEqual(row.contact_user_id, A.u[who], `${who} was offered themselves`);
      // Never child to child, never parent to parent.
      if (row.my_party_kind !== 'staff') {
        assert.equal(row.contact_party_kind, 'staff', `${who} was offered a non-staff contact`);
      }
    }
  }
});

// ------------------------------------------------------ the database agrees

/**
 * The one-to-one a row describes, written as the application role and rolled
 * back: the channel, both seats as the row names them, the adult check forced,
 * and a message from the caller. Every rule 0035, 0044 and 0058 hold a direct
 * line to has had its say by the end.
 */
async function openLine(ctx, me, row) {
  return asApp(ctx, async () => {
    const staffSide = row.my_party_kind === 'staff' ? me : row.contact_user_id;
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
       VALUES ($1, $2, 'direct', 'Line', $3, 'open') RETURNING id`,
      [ctx.tenant, ctx.branch, staffSide],
    );
    const ch = rows[0].id;
    const seat = (user, party, child, role) =>
      app.query(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
            on_behalf_of_student_id)
         VALUES ($1, $2, 'direct', $3, $4, $5, $6)`,
        [ctx.tenant, ch, user, party, role, child],
      );
    await seat(me, row.my_party_kind, row.my_for_student, me === staffSide ? 'moderator' : 'member');
    await seat(
      row.contact_user_id,
      row.contact_party_kind,
      row.contact_for_student,
      row.contact_user_id === staffSide && me !== staffSide ? 'moderator' : 'member',
    );
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    await app.query(
      `INSERT INTO chat_message
         (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
       VALUES ($1, $2, $3, 'Me', 'Hello', now(), $4)`,
      [ctx.tenant, ch, me, randomUUID()],
    );
    return true;
  });
}

test('everybody offered, to everybody, is a line the database accepts', async () => {
  let checked = 0;
  for (const who of Object.keys(A.u)) {
    if (who === 'disabledParent') continue;
    for (const row of await contactsOf(A, A.u[who])) {
      try {
        assert.equal(await openLine(A, A.u[who], row), true);
      } catch (error) {
        assert.fail(`${who} -> ${describe(A, row)} was offered and refused: ${error.constraint ?? error.message}`);
      }
      checked += 1;
    }
  }
  assert.ok(checked >= 40, `checked ${checked} lines`);
});

test('and the lines it does not offer, the database refuses', async () => {
  // The same construction, for pairs the list leaves out: the database says no.
  const refusedLine = async (me, contact, myParty, myChild, theirParty, theirChild, constraint) => {
    await assert.rejects(
      openLine(A, me, {
        my_party_kind: myParty,
        my_for_student: myChild,
        contact_user_id: contact,
        contact_party_kind: theirParty,
        contact_for_student: theirChild,
      }),
      (e) => {
        assert.equal(e.constraint, constraint, e.message);
        return true;
      },
    );
  };
  // The head, who teaches nobody, alone with Aarav.
  await refusedLine(A.u.head, A.u.pupil, 'staff', null, 'student', A.s.aarav,
    'chat_direct_is_between_linked_people');
  // A teacher of 7-B alone with a child of 7-A they do not guard.
  await refusedLine(A.u.otherT, A.u.pupil, 'staff', null, 'student', A.s.aarav,
    'chat_direct_is_between_linked_people');
  // Two parents and no adult from the school (the "staff" side is a parent).
  await refusedLine(A.u.parent, A.u.parent2, 'guardian', A.s.aarav, 'guardian', A.s.diya,
    'chat_channel_moderator_is_staff');
  // The teacher who left, with the child they used to teach.
  await refusedLine(A.u.leftT, A.u.pupil, 'staff', null, 'student', A.s.aarav,
    'chat_channel_moderator_is_staff');
});

// --------------------------------------------------------- another school

test('another school is nobody: its people never appear, and its ids answer nothing here', async () => {
  const theirs = new Set(Object.values(B.u));
  for (const who of Object.keys(A.u)) {
    for (const row of await contactsOf(A, A.u[who])) {
      assert.ok(!theirs.has(row.contact_user_id), `${who} was offered somebody from school B`);
    }
  }
  // School B's class teacher, asked about from inside school A, has nobody:
  // row level security removes B's rows before the rules are even asked.
  assert.deepEqual(await contactsOf(B, B.u.classT, A), []);
  // And A's own class teacher, named against B's tenant id, has nobody either.
  assert.deepEqual(
    await asApp(A, async () =>
      (await app.query('SELECT * FROM chat_contacts($1, $2)', [B.tenant, A.u.classT])).rows,
    ),
    [],
  );
  // While school B, asked as itself, has its own.
  assert.ok((await contactsOf(B, B.u.classT)).length > 0);
});

// ------------------------------------------------------------- facts move

test('the list follows the facts: a guardianship removed, a teacher moved off the section', async () => {
  const C = await school('c');
  assert.ok((await lines(C, 'parent')).includes('subjT:teacher:aarav'));

  await db.query('DELETE FROM timetable_entry WHERE teacher_staff_id = $1', [C.staffIds.subjT]);
  assert.deepEqual(await lines(C, 'parent'), ['classT:class_teacher:aarav']);
  assert.ok(!(await lines(C, 'subjT')).some((l) => l.includes(':pupil:')));

  await db.query('DELETE FROM student_guardian WHERE user_id = $1', [C.u.parent]);
  assert.deepEqual(await lines(C, 'parent'), []);
  assert.ok(!(await lines(C, 'classT')).includes('parent:guardian:aarav'));
});
