import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Chat channels, their rosters, and every message ever sent.
 *
 * Three claims, and this file exists to hold them to each one.
 *
 * A child is never in a room without an adult from the school. That is two
 * mechanisms - a partial unique index for "no second pupil in a one-to-one"
 * and a deferred constraint trigger for "nobody from the school is in here" -
 * and both are tested through the failure, because a passing insert proves
 * nothing about what the table refuses.
 *
 * A replayed send is one message. The phone queues offline and sends again
 * because it never saw our reply; the key it minted is the natural key, and
 * ON CONFLICT DO NOTHING is what makes the second send a no-op.
 *
 * Full retention. A withdrawn message keeps its body, a withdrawal cannot be
 * flipped back, and nothing here can be edited or deleted at all - which is
 * the answer a school needs six months after a complaint arrives.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chat_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
 * A school with a campus, a class, a section, a child, a teacher and a parent.
 *
 * Everything in this file needs most of that, and building it per test is what
 * keeps the tests independent of the order they run in.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `chat-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  // branch_code_shape wants upper case, digits and hyphens, 16 at most.
  const code = `C${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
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
  const s = await db.query(
    `INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'B') RETURNING id`,
    [tenant, c.rows[0].id],
  );
  const section = s.rows[0].id;

  const student = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Aarav Sharma', $4) RETURNING id`,
    [tenant, branch, `A-${stamp}`, section],
  );
  const second = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Diya Rao', $4) RETURNING id`,
    [tenant, branch, `B-${stamp}`, section],
  );

  const users = {};
  for (const who of ['teacher', 'parent', 'pupil', 'pupil2', 'head']) {
    const u = await db.query(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who}-${stamp}@example.com`],
    );
    users[who] = u.rows[0].id;
  }

  // 0044: every seat proves what it claims. The teacher and the head are on the
  // staff register, the teacher is 9-B's class teacher, each pupil login is that
  // child's own, and the parent is the first child's guardian.
  for (const [who, no] of [['teacher', 'T1'], ['head', 'H1']]) {
    await db.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $4, $5, '2024-06-01')`,
      [tenant, branch, `${no}-${stamp}`, who, users[who]],
    );
  }
  await db.query('UPDATE section SET class_teacher_id = $2 WHERE id = $1', [section, users.teacher]);
  await db.query('UPDATE student SET user_id = $2 WHERE id = $1', [student.rows[0].id, users.pupil]);
  await db.query('UPDATE student SET user_id = $2 WHERE id = $1', [second.rows[0].id, users.pupil2]);
  await db.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenant, student.rows[0].id, users.parent],
  );

  return {
    tenant,
    branch,
    section,
    classId: c.rows[0].id,
    student: student.rows[0].id,
    student2: second.rows[0].id,
    ...users,
  };
}

/** A channel, defaulting to an open one-to-one with no members yet. */
async function channel(ctx, overrides = {}) {
  const {
    kind = 'direct',
    status = 'open',
    moderator = ctx.teacher,
    section = null,
    name = 'Thread',
  } = overrides;

  const { rows } = await db.query(
    `INSERT INTO chat_channel
       (tenant_id, branch_id, kind, section_id, name, moderator_user_id, status, created_by_user_id,
        audience)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $6,
             CASE WHEN $3::text = 'section' THEN 'pupils' END) RETURNING id`,
    [ctx.tenant, ctx.branch, kind, section, name, moderator, status],
  );
  return rows[0].id;
}

/** Adds a seat. channel_kind is denormalised, so every caller has to say it. */
async function seat(ctx, channelId, user, partyKind, memberRole = 'member', opts = {}) {
  const { channelKind = 'direct', child = null } = opts;
  const { rows } = await db.query(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [ctx.tenant, channelId, channelKind, user, partyKind, memberRole, child],
  );
  return rows[0].id;
}

/**
 * Sends a message the way the gateway does: ON CONFLICT DO NOTHING on the
 * replay key, so a second attempt is a no-op rather than an error.
 *
 * Returns the row if it was written and null if it was a replay, which is
 * exactly what the gateway needs in order to decide whether to broadcast.
 */
async function send(ctx, channelId, author, body, key, overrides = {}) {
  const { label = 'Ms. Bhatia', clientTs = new Date().toISOString() } = overrides;
  const { rows } = await db.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT ON CONSTRAINT chat_message_replay_key DO NOTHING
     RETURNING id`,
    [ctx.tenant, channelId, author, label, body, clientTs, key],
  );
  return rows[0] ?? null;
}

/** Asserts the statement fails, and that it fails for the named constraint. */
async function rejects(sql, params, constraint) {
  await assert.rejects(
    () => db.query(sql, params),
    (e) => {
      assert.equal(
        e.constraint,
        constraint,
        `expected constraint ${constraint}, got ${e.constraint} (${e.message})`,
      );
      return true;
    },
  );
}

/**
 * Asserts a transaction fails at COMMIT for the named constraint.
 *
 * The deferred trigger can only be observed this way: inside the transaction
 * every statement succeeds, and the refusal arrives when the work is complete
 * - which is the entire reason it is deferred.
 */
async function rejectsAtCommit(fn, constraint) {
  await db.query('BEGIN');
  let error;
  try {
    await fn();
    await db.query('COMMIT');
  } catch (e) {
    error = e;
    await db.query('ROLLBACK');
  }
  assert.ok(error, 'the transaction committed when it should have been refused');
  assert.equal(
    error.constraint,
    constraint,
    `expected constraint ${constraint}, got ${error.constraint} (${error.message})`,
  );
}

/**
 * Runs `fn` as the application role, scoped to one tenant.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL and outside
 * one it lasts for a single statement - which is how an RLS test passes for
 * entirely the wrong reason: the SELECT runs with no tenant at all, sees
 * nothing, and "another school sees no messages" looks true.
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

// ------------------------------------------------------ a child is never alone

test('two pupils cannot be alone in a one-to-one channel', async () => {
  // The guardrail the product states out loud: "no student-to-student private
  // chat". Not a rule a handler remembers - a row that cannot be written.
  const ctx = await school();
  const ch = await channel(ctx);

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.pupil, 'student', 'member', { child: ctx.student });
  await assert.rejects(
    () =>
      seat(ctx, ch, ctx.pupil2, 'student', 'member', { child: ctx.student2 }),
    (e) => {
      assert.equal(e.constraint, 'chat_channel_member_one_child_in_a_direct_channel');
      return true;
    },
  );
  await db.query('ROLLBACK');
});

test('a channel with a pupil in it and nobody from the school is refused at commit', async () => {
  // The quieter failure. The index above stops pupil-to-pupil; this stops a
  // pupil sitting in a channel whose only other member is a parent, or whose
  // only member is themselves.
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'group', name: 'Board practice' });

  await rejectsAtCommit(async () => {
    await seat(ctx, ch, ctx.pupil, 'student', 'member', {
      channelKind: 'group',
      child: ctx.student,
    });
  }, 'chat_channel_needs_an_adult');
});

test('a parent and a pupil alone together is refused too', async () => {
  // Not the stated guardrail, and the same rule covers it: the school is
  // accountable for what is said in its channels, so somebody from the school
  // is in every one of them that is not staff-only.
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'group', name: 'Trip group' });

  await rejectsAtCommit(async () => {
    await seat(ctx, ch, ctx.pupil, 'student', 'member', {
      channelKind: 'group',
      child: ctx.student,
    });
    await seat(ctx, ch, ctx.parent, 'guardian', 'member', {
      channelKind: 'group',
      child: ctx.student,
    });
  }, 'chat_channel_needs_an_adult');
});

test('the same roster commits once a teacher is in it', async () => {
  // The half that makes the three tests above mean something. Deferred is the
  // point: the pupil is inserted first and the transaction is incomplete until
  // the teacher follows, which per-statement checking would make impossible.
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'group', name: 'Board practice' });

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.pupil, 'student', 'member', {
    channelKind: 'group',
    child: ctx.student,
  });
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator', { channelKind: 'group' });
  await db.query('COMMIT');

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_channel_member WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 2);
});

test('the last teacher cannot leave a channel that still has children in it', async () => {
  // The case the trigger is really for. A group whose only teacher resigns
  // does not quietly become a room of children; the school has to name a
  // replacement in the same transaction.
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'group', name: 'Board practice' });

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.pupil, 'student', 'member', {
    channelKind: 'group',
    child: ctx.student,
  });
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator', { channelKind: 'group' });
  await db.query('COMMIT');

  await rejectsAtCommit(async () => {
    await db.query(
      'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
      [ch, ctx.teacher],
    );
  }, 'chat_channel_needs_an_adult');

  // And with a replacement named in the same breath, it goes through.
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.head, 'staff', 'moderator', { channelKind: 'group' });
  await db.query(
    'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
    [ch, ctx.teacher],
  );
  await db.query('COMMIT');
});

test('a staff-only channel needs nobody else', async () => {
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'group', name: 'Staff room' });

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator', { channelKind: 'group' });
  await seat(ctx, ch, ctx.head, 'staff', 'member', { channelKind: 'group' });
  await db.query('COMMIT');

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_channel_member WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 2);
});

test('a pupil who left and a pupil who replaced them is not two children at once', async () => {
  // The reason the index is scoped to left_at IS NULL. Without it, a one-to-one
  // thread could never be handed from one child to another - and a thread is
  // handed over whenever a family's circumstances change.
  const ctx = await school();
  const ch = await channel(ctx);

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.pupil, 'student', 'member', { child: ctx.student });
  await db.query('COMMIT');

  await db.query(
    'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
    [ch, ctx.pupil],
  );
  await seat(ctx, ch, ctx.pupil2, 'student', 'member', { child: ctx.student2 });

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_channel_member WHERE channel_id = $1 AND left_at IS NULL',
    [ch],
  );
  assert.equal(rows[0].c, 2, 'the teacher and the new pupil');
});

// ------------------------------------------------------------ who may post

test('an observer reads the thread and may not write in it', async () => {
  /*
   * "1:1 chats with teachers are logged and your parent can read them." If the
   * parent's seat could also post, every one-to-one would silently be a
   * three-way conversation and nobody reading the thread later could tell
   * which it had been.
   */
  const ctx = await school();
  const ch = await channel(ctx);

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.pupil, 'student', 'member', { child: ctx.student });
  await seat(ctx, ch, ctx.parent, 'guardian', 'observer', { child: ctx.student });
  await db.query('COMMIT');

  // The pupil can write.
  assert.ok(await send(ctx, ch, ctx.pupil, 'I did not understand Q4', randomUUID()));

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'A Parent', 'Let me answer that', now(), $4)`,
    [ctx.tenant, ch, ctx.parent, randomUUID()],
    'chat_message_observer_may_not_post',
  );

  // And the parent can still read it, which is the whole point of the seat.
  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 1);
});

test('somebody who was never in the channel cannot post into it', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Head', 'Just looking in', now(), $4)`,
    [ctx.tenant, ch, ctx.head, randomUUID()],
    'chat_message_author_is_a_member',
  );
});

test('a channel waiting for a teacher carries no messages at all', async () => {
  /*
   * The prototype's "Needs a teacher" state. A student-requested group exists,
   * is visible to staff, and is inert until somebody accepts responsibility
   * for it - which is the state's entire reason to exist.
   */
  const ctx = await school();
  const ch = await channel(ctx, {
    kind: 'group',
    status: 'pending_moderator',
    moderator: null,
    name: 'Board practice',
  });

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'member', { channelKind: 'group' });
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Starting us off', now(), $4)`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
    'chat_message_channel_is_moderated',
  );
});

test('a message queued before the term ended still lands in an archived channel', async () => {
  /*
   * Offline-first, taken seriously. A handset that synced on the 1st carries
   * messages written on the 30th; refusing them because the channel closed in
   * between loses a message that was really sent. Deliberately softer than the
   * pending-moderator rule, where nothing was ever accountable for the channel.
   */
  const ctx = await school();
  const ch = await channel(ctx, { kind: 'section', section: ctx.section, name: '9-B' });

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator', { channelKind: 'section' });
  await db.query('COMMIT');

  await db.query(
    "UPDATE chat_channel SET status = 'archived', archived_at = now() WHERE id = $1",
    [ch],
  );

  assert.ok(await send(ctx, ch, ctx.teacher, 'Well done everyone', randomUUID()));
});

// --------------------------------------------------------------- the replay

test('the same send twice is one message, not two', async () => {
  /*
   * The non-negotiable: "chat queue locally with an idempotency key. Replays
   * must be safe." The phone never saw our reply, so it sends again - four
   * times, over a corridor wifi - and the thread shows one message.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.parent, 'guardian', 'member', { child: ctx.student });
  await db.query('COMMIT');

  const key = randomUUID();
  const first = await send(ctx, ch, ctx.teacher, 'Homework posted', key);
  assert.ok(first, 'the first send should have been written');

  for (let i = 0; i < 3; i += 1) {
    const again = await send(ctx, ch, ctx.teacher, 'Homework posted', key);
    assert.equal(again, null, 'a replay must be a no-op, not a second row');
  }

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 1);
});

test('a replay is refused by name when the caller forgets ON CONFLICT', async () => {
  // The constraint is what guarantees it, not the ON CONFLICT clause. A caller
  // that omits the clause gets an error rather than a duplicate.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const key = randomUUID();
  await send(ctx, ch, ctx.teacher, 'Once', key);

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Once', now(), $4)`,
    [ctx.tenant, ch, ctx.teacher, key],
    'chat_message_replay_key',
  );
});

test('two people may mint the same key without either message disappearing', async () => {
  /*
   * Where this departs from payment's tenant-wide key space, on purpose. Keys
   * are minted on the sender's own device, so the sender is the namespace; a
   * tenant-wide space means two handsets that agree on a key have the second
   * message silently swallowed - and the one that vanishes belongs to somebody
   * who never retried anything.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.parent, 'guardian', 'member', { child: ctx.student });
  await db.query('COMMIT');

  const collision = 'queued-1';
  assert.ok(await send(ctx, ch, ctx.teacher, 'From the teacher', collision));
  assert.ok(
    await send(ctx, ch, ctx.parent, 'From the parent', collision, { label: 'A Parent' }),
    "one sender's key must not suppress another's message",
  );

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 2);
});

test('the same words twice are two messages when the key differs', async () => {
  // The reason the key, and not a natural key over (channel, author, body), is
  // what deduplicates a chat message: two identical "ok"s a minute apart are
  // two real messages and any content-based key would merge them.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await send(ctx, ch, ctx.teacher, 'ok', randomUUID());
  await send(ctx, ch, ctx.teacher, 'ok', randomUUID());

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1',
    [ch],
  );
  assert.equal(rows[0].c, 2);
});

test('an empty idempotency key is refused rather than treated as one', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Hello', now(), '  ')`,
    [ctx.tenant, ch, ctx.teacher],
    'chat_message_idempotency_key_present',
  );
});

// ------------------------------------------------------------- full retention

test('a withdrawn message is still there, body and all', async () => {
  /*
   * The retention rule, stated as a test. A school answering a safeguarding
   * complaint six months later cannot be told the message is gone - and "the
   * sender deleted it" is the exact circumstance in which somebody most wants
   * to read it.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.parent, 'guardian', 'member', { child: ctx.student });
  await db.query('COMMIT');

  const sent = await send(ctx, ch, ctx.parent, 'Something regrettable', randomUUID(), {
    label: 'A Parent',
  });

  await db.query(
    `UPDATE chat_message
        SET deleted_at = now(), deleted_by_user_id = $2, deleted_reason = 'Withdrawn by sender'
      WHERE id = $1`,
    [sent.id, ctx.parent],
  );

  const { rows } = await db.query(
    'SELECT body, author_label, deleted_at, deleted_reason FROM chat_message WHERE id = $1',
    [sent.id],
  );
  assert.equal(rows.length, 1, 'the row must survive the withdrawal');
  assert.equal(rows[0].body, 'Something regrettable', 'the body must not be overwritten');
  assert.equal(rows[0].author_label, 'A Parent', 'and it must still say who wrote it');
  assert.ok(rows[0].deleted_at, 'with a tombstone recording that it was taken back');
  assert.equal(rows[0].deleted_reason, 'Withdrawn by sender');

  // What a member sees: the feed query excludes it, so the body is never
  // rendered to the thread.
  const feed = await db.query(
    'SELECT id FROM chat_message WHERE channel_id = $1 AND deleted_at IS NULL',
    [ch],
  );
  assert.equal(feed.rows.length, 0);
});

test('a withdrawal has to say why, and a reason without one is refused', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const sent = await send(ctx, ch, ctx.teacher, 'Oops', randomUUID());

  // A tombstone with no reason is the row a safeguarding review cannot use.
  await rejects(
    'UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2 WHERE id = $1',
    [sent.id, ctx.teacher],
    'chat_message_withdrawal_is_explained',
  );

  // And a reason on a message that is still visible is a note, not a deletion.
  await rejects(
    "UPDATE chat_message SET deleted_reason = 'changed my mind' WHERE id = $1",
    [sent.id],
    'chat_message_withdrawal_is_explained',
  );
});

test('a withdrawal cannot be flipped back', async () => {
  // Un-withdrawing would make "was this taken back" depend on when you asked,
  // with nothing to say it had ever been flipped.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const sent = await send(ctx, ch, ctx.teacher, 'Withdraw me', randomUUID());
  await db.query(
    `UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2,
            deleted_reason = 'Moderated' WHERE id = $1`,
    [sent.id, ctx.teacher],
  );

  await rejects(
    'UPDATE chat_message SET deleted_at = NULL, deleted_reason = NULL WHERE id = $1',
    [sent.id],
    'chat_message_withdrawal_is_one_way',
  );
});

test('a message cannot be edited, by anybody, ever', async () => {
  // A correction is a second message. Editing the first leaves neither what
  // was said nor what was meant, and a thread whose history can be rewritten
  // is worth nothing to the complaint it will be read for.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const sent = await send(ctx, ch, ctx.teacher, 'What was really said', randomUUID());

  for (const sql of [
    "UPDATE chat_message SET body = 'Something nicer' WHERE id = $1",
    "UPDATE chat_message SET author_label = 'Somebody else' WHERE id = $1",
    "UPDATE chat_message SET client_ts = now() - interval '1 hour' WHERE id = $1",
    "UPDATE chat_message SET received_at = now() - interval '1 hour' WHERE id = $1",
  ]) {
    await rejects(sql, [sent.id], 'chat_message_is_final');
  }

  const { rows } = await db.query('SELECT body FROM chat_message WHERE id = $1', [sent.id]);
  assert.equal(rows[0].body, 'What was really said');
});

test('the application role cannot delete a message, a seat or a channel', async () => {
  /*
   * Retention as a privilege, not a convention. Even with the tenant set and
   * the rows plainly visible, the connection the API uses has no DELETE on any
   * of the three tables.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  await send(ctx, ch, ctx.teacher, 'Kept', randomUUID());

  for (const table of ['chat_message', 'chat_channel_member', 'chat_channel']) {
    await asTenant(ctx.tenant, async () => {
      await assert.rejects(
        () => app.query(`DELETE FROM ${table}`),
        /permission denied/,
        `${table} should not be deletable by the application role`,
      );
    });
  }
});

test('a channel holding messages cannot be deleted even by the owner', async () => {
  // RESTRICT on chat_message.channel_id. The container cannot be dropped out
  // from under the record, which is what makes retention a property of the
  // schema rather than a promise about who runs which DELETE.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  await send(ctx, ch, ctx.teacher, 'Kept', randomUUID());

  await rejects(
    'DELETE FROM chat_channel WHERE id = $1',
    [ch],
    'chat_message_channel_same_tenant',
  );
});

test('a user who has written a message cannot be deleted out of the record', async () => {
  // The honest consequence of retention: an account is disabled, not removed.
  // CASCADE would let a deletion take a thread with it, and SET NULL would
  // leave a conversation of anonymous voices.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  // Somebody other than the moderator, because chat_channel's own RESTRICT on
  // moderator_user_id would refuse the delete for a different reason.
  await seat(ctx, ch, ctx.head, 'staff', 'member');
  await db.query('COMMIT');
  await send(ctx, ch, ctx.head, 'On the record', randomUUID(), { label: 'The Head' });

  // And with their seat taken away as the owner - which the application role
  // cannot do at all - so that the message is demonstrably the thing pinning
  // the account, not the roster.
  await db.query('DELETE FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2', [
    ch,
    ctx.head,
  ]);
  // And off the staff register, which 0044 needed them on to take the seat.
  // staff_user_fk's SET NULL would otherwise refuse the delete first, for a
  // reason that has nothing to do with chat.
  await db.query('DELETE FROM staff WHERE tenant_id = $1 AND user_id = $2', [ctx.tenant, ctx.head]);

  await rejects(
    'DELETE FROM app_user WHERE id = $1',
    [ctx.head],
    'chat_message_author_same_tenant',
  );
});

// --------------------------------------------------------------- the channel

test('a section channel points at a section and nothing else does', async () => {
  const ctx = await school();

  // A 'group' pointed at 9-B would show up in that section's thread list and
  // be governed by none of a section channel's rules.
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, name, moderator_user_id, status)
     VALUES ($1, $2, 'group', $3, 'Sneaky', $4, 'open')`,
    [ctx.tenant, ctx.branch, ctx.section, ctx.teacher],
    'chat_channel_section_matches_kind',
  );

  // And the other direction: a section channel with no section.
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, audience, name, moderator_user_id, status)
     VALUES ($1, $2, 'section', 'pupils', 'Nowhere', $3, 'open')`,
    [ctx.tenant, ctx.branch, ctx.teacher],
    'chat_channel_section_matches_kind',
  );
});

test('one pupils group and one parents group per section (0306)', async () => {
  // Two "9-B Pupils" channels is how half a class ends up in a thread nobody
  // else can see, with no way to tell which one is the real one.
  const ctx = await school();
  await channel(ctx, { kind: 'section', section: ctx.section, name: '9-B' });

  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, audience, name, moderator_user_id, status)
     VALUES ($1, $2, 'section', $3, 'pupils', '9-B again', $4, 'open')`,
    [ctx.tenant, ctx.branch, ctx.section, ctx.teacher],
    'chat_channel_one_per_section_audience',
  );

  // The parents' group is the other one, and there may be one of it.
  await db.query(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, audience, name, moderator_user_id, status)
     VALUES ($1, $2, 'section', $3, 'parents', '9-B Parents', $4, 'open')`,
    [ctx.tenant, ctx.branch, ctx.section, ctx.teacher],
  );

  // A section channel says whose it is, and nothing else does.
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, name, moderator_user_id, status)
     VALUES ($1, $2, 'section', $3, '9-B whose?', $4, 'open')`,
    [ctx.tenant, ctx.branch, ctx.section, ctx.teacher],
    'chat_channel_section_has_audience',
  );
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, audience, name, moderator_user_id, status)
     VALUES ($1, $2, 'group', 'parents', 'Parents?', $3, 'open')`,
    [ctx.tenant, ctx.branch, ctx.teacher],
    'chat_channel_section_has_audience',
  );
});

test('a channel cannot be open without a moderator', async () => {
  // "Always teacher-moderated", as a thing the database knows.
  const ctx = await school();
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, status)
     VALUES ($1, $2, 'group', 'Unowned', 'open')`,
    [ctx.tenant, ctx.branch],
    'chat_channel_open_has_moderator',
  );
});

test('an unmoderated group can still be archived, so a school can clear it', async () => {
  // The group nobody took on is exactly the one a school wants off the list,
  // and requiring a moderator to archive it would mean naming a teacher to a
  // channel in order to close it.
  const ctx = await school();
  const ch = await channel(ctx, {
    kind: 'group',
    status: 'pending_moderator',
    moderator: null,
    name: 'Never adopted',
  });

  await db.query(
    "UPDATE chat_channel SET status = 'archived', archived_at = now() WHERE id = $1",
    [ch],
  );
  const { rows } = await db.query('SELECT status FROM chat_channel WHERE id = $1', [ch]);
  assert.equal(rows[0].status, 'archived');
});

test('archived and archived_at are the same fact', async () => {
  const ctx = await school();
  const ch = await channel(ctx);

  await rejects(
    "UPDATE chat_channel SET status = 'archived' WHERE id = $1",
    [ch],
    'chat_channel_archived_at_matches_status',
  );
  await rejects(
    'UPDATE chat_channel SET archived_at = now() WHERE id = $1',
    [ch],
    'chat_channel_archived_at_matches_status',
  );
});

test('a kind nobody implemented is refused', async () => {
  const ctx = await school();
  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
     VALUES ($1, $2, 'broadcast', 'Novel', $3, 'open')`,
    [ctx.tenant, ctx.branch, ctx.teacher],
    'chat_channel_kind_known',
  );
});

// --------------------------------------------------------------- membership

test("a seat cannot claim a kind the channel does not have", async () => {
  /*
   * The composite foreign key that makes the safeguarding index possible.
   * channel_kind is a copy, and it is a copy that cannot disagree - without
   * this, a seat could call a one-to-one channel a 'group' and slip out from
   * under the one-child index entirely.
   */
  const ctx = await school();
  const ch = await channel(ctx);

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
     VALUES ($1, $2, 'group', $3, 'staff', 'moderator')`,
    [ctx.tenant, ch, ctx.teacher],
    'chat_channel_member_channel_same_tenant',
  );
});

test('a pupil or a parent seat names the child it is about; a staff seat does not', async () => {
  /*
   * What makes "every channel that concerns this child" a complete query. A
   * guardian seat with no child named is a parent in a thread about nothing,
   * invisible to the first report a safeguarding review runs.
   */
  const ctx = await school();
  const ch = await channel(ctx);

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
     VALUES ($1, $2, 'direct', $3, 'guardian', 'observer')`,
    [ctx.tenant, ch, ctx.parent],
    'chat_channel_member_child_named_when_relevant',
  );

  // And the reverse, which drags staff into that same report.
  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, 'direct', $3, 'staff', 'moderator', $4)`,
    [ctx.tenant, ch, ctx.teacher, ctx.student],
    'chat_channel_member_child_named_when_relevant',
  );
});

test('only the school moderates', async () => {
  // A parent holding the moderator seat is "teacher-moderated" with the
  // teacher taken out.
  const ctx = await school();
  const ch = await channel(ctx);

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, 'direct', $3, 'guardian', 'moderator', $4)`,
    [ctx.tenant, ch, ctx.parent, ctx.student],
    'chat_channel_member_only_staff_moderate',
  );
});

test('one seat per person per channel', async () => {
  // Otherwise "is this parent an observer or a member" has two answers and the
  // posting rule picks whichever row the planner reaches first.
  const ctx = await school();
  const ch = await channel(ctx);

  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
     VALUES ($1, $2, 'direct', $3, 'staff', 'member')`,
    [ctx.tenant, ch, ctx.teacher],
    'chat_channel_member_one_seat',
  );
});

test('leaving before joining is refused', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `UPDATE chat_channel_member SET left_at = joined_at - interval '1 day' WHERE channel_id = $1`,
    [ch],
    'chat_channel_member_left_after_joined',
  );
});

// ------------------------------------------------------------ cross-tenant

test("a channel cannot be stood up in another school's campus", async () => {
  // Enforced by a foreign key, with no policy and no application code
  // involved. "No cross-school DMs" is impossible, not forbidden.
  const a = await school();
  const b = await school();

  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
     VALUES ($1, $2, 'group', 'Across the road', $3, 'open')`,
    [a.tenant, b.branch, a.teacher],
    'chat_channel_branch_same_tenant',
  );
});

test("a channel cannot be moderated by another school's teacher", async () => {
  const a = await school();
  const b = await school();

  await rejects(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
     VALUES ($1, $2, 'group', 'Borrowed', $3, 'open')`,
    [a.tenant, a.branch, b.teacher],
    'chat_channel_moderator_same_tenant',
  );
});

test("a seat cannot be given to another school's user, or be about their child", async () => {
  const a = await school();
  const b = await school();
  const ch = await channel(a);

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
     VALUES ($1, $2, 'direct', $3, 'staff', 'member')`,
    [a.tenant, ch, b.teacher],
    'chat_channel_member_user_same_tenant',
  );

  await rejects(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, 'direct', $3, 'guardian', 'observer', $4)`,
    [a.tenant, ch, a.parent, b.student],
    'chat_channel_member_student_same_tenant',
  );
});

test("a message cannot reply to another school's message", async () => {
  const a = await school();
  const b = await school();

  const mine = await channel(a);
  await db.query('BEGIN');
  await seat(a, mine, a.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const theirs = await channel(b);
  await db.query('BEGIN');
  await seat(b, theirs, b.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  const foreign = await send(b, theirs, b.teacher, 'Over here', randomUUID());

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts,
        idempotency_key, reply_to_message_id)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Replying', now(), $4, $5)`,
    [a.tenant, mine, a.teacher, randomUUID(), foreign.id],
    'chat_message_reply_same_tenant',
  );
});

// -------------------------------------------------------------------- RLS

test('a school sees its own channels, seats and messages', async () => {
  // The half that makes the next test mean something: without it, "sees none
  // of another school's" is satisfied by seeing nothing at all.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  const sent = await send(ctx, ch, ctx.teacher, 'Mine', randomUUID());

  await asTenant(ctx.tenant, async () => {
    const channels = await app.query('SELECT id FROM chat_channel WHERE id = $1', [ch]);
    assert.equal(channels.rows.length, 1);
    const seats = await app.query('SELECT id FROM chat_channel_member WHERE channel_id = $1', [
      ch,
    ]);
    assert.equal(seats.rows.length, 1);
    const messages = await app.query('SELECT id FROM chat_message WHERE id = $1', [sent.id]);
    assert.equal(messages.rows.length, 1);
  });
});

test("another school's chat returns zero rows, asked for by primary key", async () => {
  const mine = await school();
  const theirs = await school();

  const ch = await channel(theirs);
  await db.query('BEGIN');
  await seat(theirs, ch, theirs.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  const sent = await send(theirs, ch, theirs.teacher, 'Not for you', randomUUID());

  await asTenant(mine.tenant, async () => {
    // Naming the row explicitly must not reveal it. Zero rows, never another
    // school's data.
    const channels = await app.query('SELECT id FROM chat_channel WHERE id = $1', [ch]);
    assert.equal(channels.rows.length, 0, 'a channel leaked across schools');

    const seats = await app.query('SELECT id FROM chat_channel_member WHERE channel_id = $1', [
      ch,
    ]);
    assert.equal(seats.rows.length, 0, 'a roster leaked across schools');

    const messages = await app.query('SELECT body FROM chat_message WHERE id = $1', [sent.id]);
    assert.equal(messages.rows.length, 0, 'a message leaked across schools');
  });
});

test('no tenant set means no messages, rather than every message', async () => {
  // The case that happens by accident: a background job, a forgotten
  // middleware, a pooled connection borrowed outside a request.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  await send(ctx, ch, ctx.teacher, 'Hidden', randomUUID());

  const rows = await asTenant('', async () => {
    const result = await app.query('SELECT id FROM chat_message');
    return result.rows;
  });
  assert.equal(rows.length, 0);
});

test("a message cannot be written stamped with another school's tenant", async () => {
  // Without WITH CHECK this would succeed: the row would be invisible to its
  // author and visible to the other school.
  const mine = await school();
  const theirs = await school();

  const ch = await channel(theirs);
  await db.query('BEGIN');
  await seat(theirs, ch, theirs.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await asTenant(mine.tenant, async () => {
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO chat_message
             (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
           VALUES ($1, $2, $3, 'Planted', 'Planted', now(), $4)`,
          [theirs.tenant, ch, theirs.teacher, randomUUID()],
        ),
      /row-level security|does not exist|not visible/i,
    );
  });
});

// ------------------------------------------------------------ the mechanics

test('a device clock a year out is a bug rather than a row', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  // Forwards is the narrow side: a message cannot have been written after it
  // arrived except by a clock that is wrong.
  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'From the future', now() + interval '2 days', $4)`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
    'chat_message_client_ts_plausible',
  );

  // A fortnight late is ordinary - a handset in a drawer over the holidays -
  // and must go through.
  assert.ok(
    await send(ctx, ch, ctx.teacher, 'Synced late', randomUUID(), {
      clientTs: new Date(Date.now() - 14 * 86_400_000).toISOString(),
    }),
  );
});

test('a message says something or carries something', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', '   ', now(), $4)`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
    'chat_message_says_something',
  );

  // An attachment with no words is a real message. Since 0060 an attachment
  // is an upload into the channel, named by id.
  const upload = await db.query(
    `INSERT INTO chat_attachment
       (tenant_id, channel_id, uploader_user_id, kind, content_type, byte_size, file_name, object_key)
     VALUES ($1, $2, $3, 'document', 'application/pdf', 1024, 'worksheet.pdf', $4)
     RETURNING id`,
    [ctx.tenant, ch, ctx.teacher, `${ctx.tenant}/chat/${ch}/worksheet`],
  );
  const { rows } = await db.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, attachments, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', '', $4::jsonb, now(), $5) RETURNING id`,
    [ctx.tenant, ch, ctx.teacher, JSON.stringify([{ id: upload.rows[0].id }]), randomUUID()],
  );
  assert.ok(rows[0].id);
});

test('attachments that are not a list are refused, by name', async () => {
  /*
   * Named rather than crashing, and that is the whole assertion.
   *
   * jsonb_array_length on an object RAISES rather than returning false, and
   * Postgres makes no promise about which of two checks it evaluates first. It
   * happens to reach chat_message_attachments_shape here; the duplicated
   * typeof guard inside chat_message_says_something is what keeps this a named
   * constraint violation rather than "cannot get array length of a non-array"
   * on the day it reaches the other one first.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, attachments, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Ms. Bhatia', '', '{"key":"x"}'::jsonb, now(), $4)`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
    'chat_message_attachments_shape',
  );
});

test('a message held for quiet hours is held forwards, not backwards', async () => {
  /*
   * The decision has to be durable. A message accepted at 21:40 must still be
   * held when a different gateway instance picks the channel up, or when the
   * first one restarts - which is why deliver_after is a column here and not
   * a timer in Socket.IO.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts,
        idempotency_key, deliver_after)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Late note', now(), $4, now() - interval '1 hour')`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
    'chat_message_hold_is_in_the_future',
  );

  const { rows } = await db.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts,
        idempotency_key, deliver_after)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Held till morning', now(), $4,
             date_trunc('day', now()) + interval '1 day 7 hours')
     RETURNING deliver_after`,
    [ctx.tenant, ch, ctx.teacher, randomUUID()],
  );
  assert.ok(rows[0].deliver_after);

  // Releasing it is one of the two updates the table permits.
  await db.query('UPDATE chat_message SET deliver_after = NULL WHERE channel_id = $1', [ch]);
});

test('a reply to itself is refused', async () => {
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const sent = await send(ctx, ch, ctx.teacher, 'First', randomUUID());
  await rejects(
    'UPDATE chat_message SET reply_to_message_id = id WHERE id = $1',
    [sent.id],
    // The immutability trigger reaches it before the CHECK does, which is the
    // right answer twice over: a reply cannot be added after the fact either.
    'chat_message_is_final',
  );

  await rejects(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts,
        idempotency_key, id, reply_to_message_id)
     VALUES ($1, $2, $3, 'Ms. Bhatia', 'Loop', now(), $4, $5, $5)`,
    [ctx.tenant, ch, ctx.teacher, randomUUID(), randomUUID()],
    'chat_message_reply_not_self',
  );
});

test('the read watermark points at a message, and unread counts off it', async () => {
  // v7 ids sort by time, so "unread" is one index scan on id rather than a
  // receipts table with a row per person per message.
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await seat(ctx, ch, ctx.parent, 'guardian', 'member', { child: ctx.student });
  await db.query('COMMIT');

  const first = await send(ctx, ch, ctx.teacher, 'One', randomUUID());
  await send(ctx, ch, ctx.teacher, 'Two', randomUUID());
  await send(ctx, ch, ctx.teacher, 'Three', randomUUID());

  await db.query(
    'UPDATE chat_channel_member SET last_read_message_id = $2 WHERE channel_id = $1 AND user_id = $3',
    [ch, first.id, ctx.parent],
  );

  const { rows } = await db.query(
    `SELECT count(*)::int AS unread
       FROM chat_message m
       JOIN chat_channel_member cm
         ON cm.channel_id = m.channel_id AND cm.user_id = $2
      WHERE m.channel_id = $1
        AND (cm.last_read_message_id IS NULL OR m.id > cm.last_read_message_id)`,
    [ch, ctx.parent],
  );
  assert.equal(rows[0].unread, 2);
});

test("a watermark cannot point at another school's message", async () => {
  const a = await school();
  const b = await school();

  const mine = await channel(a);
  await db.query('BEGIN');
  await seat(a, mine, a.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  const theirs = await channel(b);
  await db.query('BEGIN');
  await seat(b, theirs, b.teacher, 'staff', 'moderator');
  await db.query('COMMIT');
  const foreign = await send(b, theirs, b.teacher, 'Theirs', randomUUID());

  await rejects(
    'UPDATE chat_channel_member SET last_read_message_id = $2 WHERE channel_id = $1',
    [mine, foreign.id],
    'chat_channel_member_last_read_same_tenant',
  );
});

test('the feed sorts by received_at, not by the id a phone minted', async () => {
  /*
   * 0001 says the apps generate ids offline and that v7 sorts by creation
   * time. Both true, and together they mean a handset with a wrong clock mints
   * an id that sorts into last Tuesday. The feed orders by received_at, which
   * is ours.
   */
  const ctx = await school();
  const ch = await channel(ctx);
  await db.query('BEGIN');
  await seat(ctx, ch, ctx.teacher, 'staff', 'moderator');
  await db.query('COMMIT');

  /*
   * Three messages, arriving in the order written here. received_at is set
   * explicitly rather than left to now(), so the assertion does not depend on
   * how far apart two statements happen to land.
   *
   * The middle one carries a v7 id whose timestamp prefix is in 2021 - what a
   * handset with a stale clock mints.
   */
  const stale = `01800000-0000-7000-8000-${randomUUID().slice(24)}`;
  const insert = async (id, body, minutesAgo) =>
    db.query(
      `INSERT INTO chat_message
         (id, tenant_id, channel_id, author_user_id, author_label, body,
          client_ts, received_at, idempotency_key)
       VALUES (coalesce($1::uuid, uuid_generate_v7()), $2, $3, $4, 'Ms. Bhatia', $5,
               now() - ($6 || ' minutes')::interval,
               now() - ($6 || ' minutes')::interval, $7)`,
      [id, ctx.tenant, ch, ctx.teacher, body, String(minutesAgo), randomUUID()],
    );

  await insert(null, 'arrived first', 3);
  await insert(stale, 'arrived second, minted stale', 2);
  await insert(null, 'arrived third', 1);

  const order = async (by) => {
    const { rows } = await db.query(
      `SELECT body FROM chat_message WHERE channel_id = $1 ORDER BY ${by}`,
      [ch],
    );
    return rows.map((r) => r.body);
  };

  const byId = await order('id');
  const byReceived = await order('received_at, id');

  // The id order is wrong, and wrong in the way a reader would notice: a
  // message sent on Tuesday at the top of the thread.
  assert.equal(byId[0], 'arrived second, minted stale');
  assert.notDeepEqual(byReceived, byId, 'the two orders must differ, or this asserts nothing');

  // What the feed index gives, and what a thread has to read like.
  assert.deepEqual(byReceived, ['arrived first', 'arrived second, minted stale', 'arrived third']);
});

test('every chat table forces row level security and has a policy', async () => {
  // rls.test.mjs asserts this across the whole schema; asserted here too so a
  // failure points at this migration rather than at a file nobody edited.
  const { rows } = await db.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        -- Ordinary tables only. pg_class also holds this schema's indexes and
        -- unique constraints, and every one of them is named chat_something.
        AND c.relkind = 'r'
        AND c.relname LIKE 'chat_%'
      ORDER BY c.relname`,
  );
  // At least these; every chat table, whatever later items add, is held to the
  // loop below.
  const names = rows.map((r) => r.relname);
  for (const table of [
    'chat_attachment',
    'chat_channel',
    'chat_channel_member',
    'chat_message',
    // 0061 (S3-API-27).
    'chat_message_edit',
    'chat_message_reaction',
    'chat_message_report',
  ]) {
    assert.ok(names.includes(table), `expected ${table} among ${names.join(', ')}`);
  }
  for (const row of rows) {
    assert.ok(row.relrowsecurity, `${row.relname} does not enable row level security`);
    assert.ok(row.relforcerowsecurity, `${row.relname} does not force row level security`);
    assert.ok(row.policies > 0, `${row.relname} has no policy`);
  }
});
