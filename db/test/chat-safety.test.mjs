import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0044: no private line between an adult and a child who are not linked.
 *
 * Every write here goes in as the application role, scoped to a tenant - the
 * connection the API itself uses - so a refusal is the database's and not a
 * handler's. Each forbidden path is attempted and must fail by constraint
 * name; each allowed path must commit, deferred triggers included.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chatsafe_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

/**
 * A school, built as the owner: one section with two pupils who each have a
 * login, a class teacher, a subject teacher timetabled to the section, a head
 * who teaches neither child, a parent of the first child, a parent of the
 * second, and an adult with an account and no link to anybody.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `safe-${stamp}`,
  ]);
  const tenant = t.rows[0].id;
  const code = `S${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const users = {};
  for (const who of ['classTeacher', 'subjectTeacher', 'head', 'parent', 'otherParent',
    'pupil', 'pupil2', 'stranger']) {
    const u = await db.query(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
    );
    users[who] = u.rows[0].id;
  }

  const staffIds = {};
  for (const who of ['classTeacher', 'subjectTeacher', 'head']) {
    const s = await db.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $4, $5, '2024-06-01') RETURNING id`,
      [tenant, branch, `${who}-${stamp}`, who, users[who]],
    );
    staffIds[who] = s.rows[0].id;
  }

  const c = await db.query(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 7', '2026-27', 7) RETURNING id`,
    [tenant, branch],
  );
  const s = await db.query(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'A', $3) RETURNING id`,
    [tenant, c.rows[0].id, users.classTeacher],
  );
  const section = s.rows[0].id;

  const p = await db.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25') RETURNING id`,
    [tenant, branch],
  );
  await db.query(
    `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, teacher_staff_id)
     VALUES ($1, $2, $3, $4, 1, $5)`,
    [tenant, branch, section, p.rows[0].id, staffIds.subjectTeacher],
  );

  const child = async (name, login) => {
    const r = await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenant, branch, `${name}-${stamp}`, name, section, login],
    );
    return r.rows[0].id;
  };
  const student = await child('Aarav', users.pupil);
  const student2 = await child('Diya', users.pupil2);

  for (const [parent, kid] of [[users.parent, student], [users.otherParent, student2]]) {
    await db.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Father')`,
      [tenant, kid, parent],
    );
  }

  return { tenant, branch, section, student, student2, staffIds, ...users };
}

/** Runs `fn` as the application role inside a transaction that is rolled back. */
async function asApp(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

/** Runs `fn` as the application role and commits, with deferred checks forced. */
async function asAppCommitted(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    const result = await fn();
    await app.query('COMMIT');
    return result;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

async function channel(ctx, kind = 'direct', moderator = ctx.classTeacher) {
  const { rows } = await app.query(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
     VALUES ($1, $2, $3, 'Thread', $4, CASE WHEN $4::uuid IS NULL THEN 'pending_moderator' ELSE 'open' END)
     RETURNING id`,
    [ctx.tenant, ctx.branch, kind, moderator],
  );
  return rows[0].id;
}

function seat(ctx, ch, user, party, opts = {}) {
  const { kind = 'direct', role = 'member', child = null } = opts;
  return app.query(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [ctx.tenant, ch, kind, user, party, role, child],
  );
}

function send(ctx, ch, author, key = randomUUID()) {
  return app.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Someone', 'Hello', now(), $4)
     ON CONFLICT ON CONSTRAINT chat_message_replay_key DO NOTHING
     RETURNING id`,
    [ctx.tenant, ch, author, key],
  );
}

/** The teacher, the child and the child's parent watching: the allowed one-to-one. */
async function linkedDirect(ctx) {
  return asAppCommitted(ctx, async () => {
    const ch = await channel(ctx);
    await seat(ctx, ch, ctx.classTeacher, 'staff', { role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student });
    await seat(ctx, ch, ctx.parent, 'guardian', { role: 'observer', child: ctx.student });
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    return ch;
  });
}

async function refused(promise, constraint) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint} (${e.message})`);
    return true;
  });
}

// ------------------------------------------------------------ allowed paths

test('a child, their class teacher and their parent watching: allowed, and both can post', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);

  await asAppCommitted(ctx, async () => {
    assert.equal((await send(ctx, ch, ctx.classTeacher)).rowCount, 1);
    assert.equal((await send(ctx, ch, ctx.pupil)).rowCount, 1);
  });
});

test('a teacher timetabled to the child’s section is their teacher too', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await channel(ctx, 'direct', ctx.subjectTeacher);
    await seat(ctx, ch, ctx.subjectTeacher, 'staff', { role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student });
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    assert.equal((await send(ctx, ch, ctx.pupil)).rowCount, 1);
  });
});

test('a group may hold any member of staff on the register, with children in it', async () => {
  // Groups are moderated rooms rather than private lines, so the bar is "works
  // here", not "teaches this child".
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { kind: 'group', role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { kind: 'group', child: ctx.student });
    await seat(ctx, ch, ctx.pupil2, 'student', { kind: 'group', child: ctx.student2 });
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    assert.equal((await send(ctx, ch, ctx.pupil2)).rowCount, 1);
  });
});

test('a member reports a message once, and the report is kept as a row', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  await asAppCommitted(ctx, async () => {
    const { rows } = await send(ctx, ch, ctx.classTeacher);
    await app.query(
      `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
       VALUES ($1, $2, $3, 'Made me uncomfortable')`,
      [ctx.tenant, rows[0].id, ctx.pupil],
    );
    // The parent observing can report too - reading is being there.
    await app.query(
      `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
       VALUES ($1, $2, $3, 'Not appropriate')`,
      [ctx.tenant, rows[0].id, ctx.parent],
    );
    await refused(
      app.query(
        `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
         VALUES ($1, $2, $3, 'Again')`,
        [ctx.tenant, rows[0].id, ctx.pupil],
      ),
      'chat_message_report_once',
    );
  });
});

test('a replayed send from somebody since refused is still a quiet no-op', async () => {
  // The trigger is AFTER INSERT, so ON CONFLICT DO NOTHING still means nothing
  // happens - a phone retrying an old send does not start failing.
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  const key = randomUUID();
  await asAppCommitted(ctx, () => send(ctx, ch, ctx.classTeacher, key));
  await db.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE id = $1",
    [ctx.staffIds.classTeacher],
  );
  await asApp(ctx, async () => {
    assert.equal((await send(ctx, ch, ctx.classTeacher, key)).rowCount, 0);
  });
});

// ------------------------------------------------- forbidden: who a seat is

test('an adult not on the staff register cannot take a staff seat beside children', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { kind: 'group', role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { kind: 'group', child: ctx.student });
    await refused(
      seat(ctx, ch, ctx.stranger, 'staff', { kind: 'group' }),
      'chat_seat_staff_is_on_the_register',
    );
  });
});

test('an adult cannot sit in a children’s group by claiming to be a pupil', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { kind: 'group', role: 'moderator' });
    await refused(
      seat(ctx, ch, ctx.stranger, 'student', { kind: 'group', child: ctx.student }),
      'chat_seat_student_is_that_child',
    );
  });
  // Nor one pupil wearing another's name.
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { kind: 'group', role: 'moderator' });
    await refused(
      seat(ctx, ch, ctx.pupil2, 'student', { kind: 'group', child: ctx.student }),
      'chat_seat_student_is_that_child',
    );
  });
});

test('a guardian seat must be linked to that child', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { kind: 'group', role: 'moderator' });
    await refused(
      seat(ctx, ch, ctx.stranger, 'guardian', { kind: 'group', child: ctx.student }),
      'chat_seat_guardian_is_linked',
    );
  });
});

test('a pupil’s own login is never a staff seat', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.head);
    await refused(
      seat(ctx, ch, ctx.pupil, 'staff', { kind: 'group' }),
      'chat_seat_staff_is_on_the_register',
    );
  });
});

test('a suspended or departed member of staff cannot take a seat, or moderate', async () => {
  const ctx = await school();
  await db.query("UPDATE staff SET status = 'suspended' WHERE id = $1", [ctx.staffIds.head]);
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', ctx.classTeacher);
    await refused(
      seat(ctx, ch, ctx.head, 'staff', { kind: 'group' }),
      'chat_seat_staff_is_on_the_register',
    );
  });
  await asApp(ctx, async () => {
    await refused(channel(ctx, 'group', ctx.head), 'chat_channel_moderator_is_staff');
  });
});

test('a channel cannot be moderated by somebody the school does not employ', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    await refused(channel(ctx, 'group', ctx.stranger), 'chat_channel_moderator_is_staff');
  });
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'group', null);
    await refused(
      app.query(
        "UPDATE chat_channel SET moderator_user_id = $2, status = 'open' WHERE id = $1",
        [ch, ctx.parent],
      ),
      'chat_channel_moderator_is_staff',
    );
  });
});

test('a seat that left cannot come back once it no longer proves itself', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.classTeacher);
    await seat(ctx, id, ctx.classTeacher, 'staff', { kind: 'group', role: 'moderator' });
    await seat(ctx, id, ctx.head, 'staff', { kind: 'group' });
    await app.query(
      'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
      [id, ctx.head],
    );
    return id;
  });
  await db.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE id = $1",
    [ctx.staffIds.head],
  );
  await asApp(ctx, async () => {
    await refused(
      app.query(
        'UPDATE chat_channel_member SET left_at = NULL WHERE channel_id = $1 AND user_id = $2',
        [ch, ctx.head],
      ),
      'chat_seat_staff_is_on_the_register',
    );
  });
});

// ---------------------------------------------- forbidden: the private line

test('a member of staff who does not teach the child cannot be in their one-to-one', async () => {
  const ctx = await school();
  // Child first, then the adult.
  await asApp(ctx, async () => {
    const ch = await channel(ctx);
    await seat(ctx, ch, ctx.classTeacher, 'staff', { role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student });
    await refused(seat(ctx, ch, ctx.head, 'staff'), 'chat_direct_is_between_linked_people');
  });
  // The adult first, then the child - the rule holds whichever row comes last.
  await asApp(ctx, async () => {
    const ch = await channel(ctx, 'direct', ctx.head);
    await seat(ctx, ch, ctx.head, 'staff', { role: 'moderator' });
    await refused(
      seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student }),
      'chat_direct_is_between_linked_people',
    );
  });
});

test('another child’s parent cannot be in a child’s one-to-one', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx);
    await seat(ctx, ch, ctx.classTeacher, 'staff', { role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student });
    // Linked - to Diya. Not to the child in this room.
    await refused(
      seat(ctx, ch, ctx.otherParent, 'guardian', { role: 'observer', child: ctx.student2 }),
      'chat_direct_is_between_linked_people',
    );
  });
});

test('a direct channel’s moderator is held to the same rule, seat or no seat', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    const ch = await channel(ctx);
    await seat(ctx, ch, ctx.classTeacher, 'staff', { role: 'moderator' });
    await seat(ctx, ch, ctx.pupil, 'student', { child: ctx.student });
    await refused(
      app.query('UPDATE chat_channel SET moderator_user_id = $2 WHERE id = $1', [ch, ctx.head]),
      'chat_direct_is_between_linked_people',
    );
  });
});

// ------------------------------------------ forbidden: when the facts move

test('a teacher who has left the school cannot post to a child any more', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  await db.query(
    "UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE id = $1",
    [ctx.staffIds.classTeacher],
  );
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.classTeacher), 'chat_message_author_seat_holds');
  });
  // And the child's own message lands nowhere: there is no adult on the
  // register left in the room.
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil), 'chat_message_room_has_an_adult');
  });
});

test('a teacher moved off the child’s section loses the private line', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  await db.query('UPDATE section SET class_teacher_id = $2 WHERE id = $1', [ctx.section, ctx.head]);
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.classTeacher), 'chat_direct_is_between_linked_people');
  });
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil), 'chat_direct_is_between_linked_people');
  });
});

test('a guardian whose link was removed cannot post as one', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.classTeacher);
    await seat(ctx, id, ctx.classTeacher, 'staff', { kind: 'group', role: 'moderator' });
    await seat(ctx, id, ctx.parent, 'guardian', { kind: 'group', child: ctx.student });
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    return id;
  });
  await db.query('DELETE FROM student_guardian WHERE student_id = $1 AND user_id = $2', [
    ctx.student,
    ctx.parent,
  ]);
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.parent), 'chat_message_author_seat_holds');
  });
});

// ------------------------------------------------------------------ reports

test('somebody who was never in the conversation cannot report from it', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  const sent = await asAppCommitted(ctx, () => send(ctx, ch, ctx.classTeacher));
  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
         VALUES ($1, $2, $3, 'Nosy')`,
        [ctx.tenant, sent.rows[0].id, ctx.stranger],
      ),
      'chat_message_report_reporter_was_there',
    );
  });
});

test('a report is never edited or removed by the application', async () => {
  const ctx = await school();
  const ch = await linkedDirect(ctx);
  const report = await asAppCommitted(ctx, async () => {
    const { rows } = await send(ctx, ch, ctx.classTeacher);
    const r = await app.query(
      `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
       VALUES ($1, $2, $3, 'Wrong') RETURNING id`,
      [ctx.tenant, rows[0].id, ctx.pupil],
    );
    return r.rows[0].id;
  });
  await asApp(ctx, async () => {
    await assert.rejects(
      app.query("UPDATE chat_message_report SET reason = 'fine' WHERE id = $1", [report]),
      /permission denied/,
    );
  });
  await asApp(ctx, async () => {
    await assert.rejects(
      app.query('DELETE FROM chat_message_report WHERE id = $1', [report]),
      /permission denied/,
    );
  });
});

test('another school’s reports are zero rows', async () => {
  const ctx = await school();
  const theirs = await school();
  const ch = await linkedDirect(theirs);
  await asAppCommitted(theirs, async () => {
    const { rows } = await send(theirs, ch, theirs.classTeacher);
    await app.query(
      `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
       VALUES ($1, $2, $3, 'Theirs')`,
      [theirs.tenant, rows[0].id, theirs.pupil],
    );
  });
  const rows = await asApp(ctx, async () => (await app.query('SELECT id FROM chat_message_report')).rows);
  assert.equal(rows.length, 0);
});
