import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0058: a chat seat that has ended cannot post.
 *
 * Found by S3-API-21: 0035 let a member whose seat had ended keep posting into
 * the live channel for ever. The fix keeps 0035's reason - an offline phone's
 * honest send - inside a bounded window: a message written before the end lands
 * only if the server receives it within chat_seat_post_grace() of the end, and
 * nothing written after the end lands at all.
 *
 * Every claim goes in through the application role, scoped to a tenant, so an
 * answer is the database's and not a handler's. Ends are back-dated where the
 * test needs "more than the grace window ago" - 0056 cuts a seat's periods at
 * the recorded end, so a back-dated end is a real end, not a pretend one.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_endedpost_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const urlFor = (name, user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${name}`;
  if (user) {
    url.username = user;
    url.password = 'campus_os_dev';
  }
  return url.toString();
};

let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();
  app = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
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

// ------------------------------------------------------------------ fixtures

let n = 0;

/** A school: a class teacher, a head, two pupils with logins, a parent of each, and a course. */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `endedpost-${stamp}`,
  ]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `P${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );

  const users = {};
  for (const who of ['teacher', 'head', 'parent', 'otherParent', 'pupil', 'pupil2']) {
    users[who] = await one(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
    );
  }
  for (const who of ['teacher', 'head']) {
    await db.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $4, $5, '2024-06-01')`,
      [tenant, branch, `${who}-${stamp}`, who, users[who]],
    );
  }

  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 7', '2026-27', 7) RETURNING id`,
    [tenant, branch],
  );
  const section = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'A', $3) RETURNING id`,
    [tenant, classId, users.teacher],
  );

  const child = (name, login) =>
    one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [tenant, branch, `${name}-${stamp}`, name, section, login],
    );
  const aarav = await child('Aarav', users.pupil);
  const diya = await child('Diya', users.pupil2);
  for (const [parent, kid] of [
    [users.parent, aarav],
    [users.otherParent, diya],
  ]) {
    await db.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Father')`,
      [tenant, kid, parent],
    );
  }

  const course = await one(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     VALUES ($1, $2, 'Fractions', '2026-27') RETURNING id`,
    [tenant, branch],
  );

  return { tenant, branch, section, aarav, diya, course, ...users };
}

async function asApp(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

/** One step, committed, in a transaction of its own - so now() has moved on. */
async function step(ctx, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    const result = await fn();
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    await app.query('COMMIT');
    return result;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

async function refused(promise, constraint) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.constraint, constraint, `expected ${constraint}, got ${e.constraint} (${e.message})`);
    return true;
  });
}

async function channel(ctx, kind, moderator, opts = {}) {
  const { rows } = await app.query(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, course_id, name,
                               moderator_user_id, status, audience)
     VALUES ($1, $2, $3, $4, $5, 'Thread', $6, 'open',
             CASE WHEN $3::text = 'section' THEN 'pupils' END) RETURNING id`,
    [ctx.tenant, ctx.branch, kind, opts.section ?? null, opts.course ?? null, moderator],
  );
  return rows[0].id;
}

/** A seat taken a day ago, so its end can be put an hour back and still come after its start. */
function seat(ctx, ch, kind, user, party, role = 'member', child = null) {
  return app.query(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
        on_behalf_of_student_id, joined_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() - interval '1 day')`,
    [ctx.tenant, ch, kind, user, party, role, child],
  );
}

/** The seat ends `ago` before now - '0 seconds' for now. */
const end = (ch, user, ago = '0 seconds') =>
  app.query(
    `UPDATE chat_channel_member SET left_at = now() - $3::interval
      WHERE channel_id = $1 AND user_id = $2`,
    [ch, user, ago],
  );

const restore = (ch, user) =>
  app.query(
    'UPDATE chat_channel_member SET left_at = NULL WHERE channel_id = $1 AND user_id = $2',
    [ch, user],
  );

/**
 * A send as a phone makes one: its own key, and the time the device says it
 * wrote the message, `written` before now. ON CONFLICT DO NOTHING, as the API
 * writes it, so a replay can be told from a refusal.
 */
async function send(ctx, ch, author, { written = '0 seconds', key = randomUUID(), body = 'Hi' } = {}) {
  const { rows } = await app.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Someone', $4, now() - $5::interval, $6)
     ON CONFLICT (tenant_id, author_user_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [ctx.tenant, ch, author, body, written, key],
  );
  return rows[0]?.id ?? null;
}

/**
 * Every kind of channel 0035 knows: a moderator, a pupil whose seat will end,
 * and somebody else who stays and may go on posting.
 */
const KINDS = {
  direct: async (ctx) => {
    const ch = await channel(ctx, 'direct', ctx.teacher);
    await seat(ctx, ch, 'direct', ctx.teacher, 'staff', 'moderator');
    await seat(ctx, ch, 'direct', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'direct', ctx.parent, 'guardian', 'observer', ctx.aarav);
    return { ch, moderator: ctx.teacher, stays: ctx.teacher };
  },
  section: async (ctx) => {
    const ch = await channel(ctx, 'section', ctx.teacher, { section: ctx.section });
    await seat(ctx, ch, 'section', ctx.teacher, 'staff', 'moderator');
    await seat(ctx, ch, 'section', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'section', ctx.pupil2, 'student', 'member', ctx.diya);
    return { ch, moderator: ctx.teacher, stays: ctx.pupil2 };
  },
  group: async (ctx) => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, 'group', ctx.head, 'staff', 'moderator');
    await seat(ctx, ch, 'group', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'group', ctx.pupil2, 'student', 'member', ctx.diya);
    return { ch, moderator: ctx.head, stays: ctx.pupil2 };
  },
  announcement: async (ctx) => {
    const ch = await channel(ctx, 'announcement', ctx.head);
    await seat(ctx, ch, 'announcement', ctx.head, 'staff', 'moderator');
    await seat(ctx, ch, 'announcement', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'announcement', ctx.parent, 'guardian', 'member', ctx.aarav);
    return { ch, moderator: ctx.head, stays: ctx.parent };
  },
};

// ------------------------------------------------------------- the rule itself

test('the rule, case by case, as a pure function', async () => {
  const ask = async (seated, written, received) =>
    (
      await db.query(
        `SELECT chat_seat_may_post($1::tstzmultirange, $2::timestamptz, $3::timestamptz) AS yes`,
        [seated, written, received],
      )
    ).rows[0].yes;

  const held = '{[2026-10-01 09:00+00,)}';
  const ended = '{[2026-10-01 09:00+00,2026-10-01 10:00+00]}';
  assert.equal(await ask(held, '2026-10-01 11:00+00', '2026-10-01 11:00+00'), true, 'held posts');
  assert.equal(
    await ask(ended, '2026-10-01 09:59+00', '2026-10-01 10:05+00'),
    true,
    'written before the end, received inside the window',
  );
  assert.equal(
    await ask(ended, '2026-10-01 10:00+00', '2026-10-01 10:15+00'),
    true,
    'both ends inclusive',
  );
  assert.equal(
    await ask(ended, '2026-10-01 10:00:01+00', '2026-10-01 10:00:02+00'),
    false,
    'written after the end',
  );
  assert.equal(
    await ask(ended, '2026-10-01 09:30+00', '2026-10-01 10:15:01+00'),
    false,
    'received after the window, whatever the device says',
  );
  assert.equal(await ask('{}', '2026-10-01 09:30+00', '2026-10-01 09:30+00'), false, 'held nothing');
  assert.equal(
    await ask(ended, null, '2026-10-01 10:01+00'),
    false,
    'no claim about when it was written is no claim at all',
  );

  // Two periods, the last ended: the end that counts is the last one.
  const twice = '{[2026-10-01 09:00+00,2026-10-01 10:00+00],[2026-10-02 09:00+00,2026-10-02 10:00+00]}';
  assert.equal(await ask(twice, '2026-10-02 09:50+00', '2026-10-02 10:10+00'), true);
  assert.equal(await ask(twice, '2026-10-01 09:50+00', '2026-10-01 10:10+00'), true);
  assert.equal(await ask(twice, '2026-10-01 09:50+00', '2026-10-02 10:20+00'), false);

  const { rows } = await db.query('SELECT chat_seat_post_grace() AS g');
  assert.equal(rows[0].g.minutes, 15);
});

// ---------------------------------------------------- every kind of channel

for (const kind of Object.keys(KINDS)) {
  test(`${kind}: an ended seat's post is refused; an offline send from before the end lands within the window`, async () => {
    const ctx = await school();
    const { ch, stays } = await step(ctx, () => KINDS[kind](ctx));

    // Held: posts.
    assert.ok(await step(ctx, () => send(ctx, ch, ctx.pupil, { body: 'while seated' })));

    // Ended five minutes ago.
    await step(ctx, () => end(ch, ctx.pupil, '5 minutes'));

    // Written after the end: refused, whenever it arrives.
    await asApp(ctx, async () => {
      await refused(send(ctx, ch, ctx.pupil, { written: '1 minute' }), 'chat_message_seat_has_ended');
    });

    // Written ten minutes ago, while seated, and arriving now - five minutes
    // after the end, inside the window: an honest offline send, and it lands.
    assert.ok(
      await step(ctx, () => send(ctx, ch, ctx.pupil, { written: '10 minutes', body: 'from the bus' })),
    );

    // The member who stays posts as before.
    assert.ok(await step(ctx, () => send(ctx, ch, stays)));
  });

  test(`${kind}: once the window has passed, not even a message from before the end lands`, async () => {
    const ctx = await school();
    const { ch } = await step(ctx, () => KINDS[kind](ctx));
    await step(ctx, () => end(ch, ctx.pupil, '1 hour'));

    // The phone says it wrote this two hours ago, while seated. Perhaps it did;
    // perhaps its clock is wrong on purpose. Either way the server received it
    // forty-five minutes after the window closed, and that is not the device's
    // to argue with.
    await asApp(ctx, async () => {
      await refused(send(ctx, ch, ctx.pupil, { written: '2 hours' }), 'chat_message_seat_has_ended');
    });
    await asApp(ctx, async () => {
      await refused(send(ctx, ch, ctx.pupil, { written: '1 day' }), 'chat_message_seat_has_ended');
    });
  });
}

test('course discussion: a pupil taken off the discussion by its moderator, still on the course, cannot post', async () => {
  // 0052 refuses a refunded child; it does not ask whether the seat is held,
  // so a child the moderator removed - still enrolled - was free to go on
  // posting. This is that case.
  const ctx = await school();
  const ch = await step(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.teacher, { course: ctx.course });
    await seat(ctx, id, 'group', ctx.teacher, 'staff', 'moderator');
    await app.query(
      `INSERT INTO course_enrolment (tenant_id, course_id, student_id, source)
       VALUES ($1, $2, $3, 'manual')`,
      [ctx.tenant, ctx.course, ctx.diya],
    );
    return id;
  });

  const { rows } = await db.query(
    'SELECT member_role FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2 AND left_at IS NULL',
    [ch, ctx.pupil2],
  );
  assert.equal(rows[0]?.member_role, 'member', 'the enrolment seated her');
  assert.ok(await step(ctx, () => send(ctx, ch, ctx.pupil2)));

  await step(ctx, () => end(ch, ctx.pupil2));
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil2), 'chat_message_seat_has_ended');
  });
  // A message she wrote just before, synced just after, still lands.
  assert.ok(await step(ctx, () => send(ctx, ch, ctx.pupil2, { written: '1 minute' })));
});

// ----------------------------------------------------------- staff as well

test('a teacher taken off a group cannot post into it either', async () => {
  // The rule is the seat's, not the party's: an adult removed from a room of
  // children is out of it, whatever the register says about them.
  const ctx = await school();
  const ch = await step(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.head);
    await seat(ctx, id, 'group', ctx.head, 'staff', 'moderator');
    await seat(ctx, id, 'group', ctx.teacher, 'staff');
    await seat(ctx, id, 'group', ctx.pupil, 'student', 'member', ctx.aarav);
    return id;
  });
  await step(ctx, () => end(ch, ctx.teacher, '1 hour'));
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.teacher, { written: '1 second' }), 'chat_message_seat_has_ended');
  });
});

// ------------------------------------------------------------- the seat back

test('a seat given back posts again', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  await step(ctx, () => end(ch, ctx.pupil, '1 hour'));
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil), 'chat_message_seat_has_ended');
  });
  await step(ctx, () => restore(ch, ctx.pupil));
  assert.ok(await step(ctx, () => send(ctx, ch, ctx.pupil, { body: 'back again' })));
});

test('a seat whose end was back-dated past its own start held nothing, and has no window', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  await step(ctx, () =>
    app.query(
      'UPDATE chat_channel_member SET left_at = joined_at WHERE channel_id = $1 AND user_id = $2',
      [ch, ctx.pupil],
    ),
  );
  // A single instant is still a period: written in it, received a day later.
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil, { written: '1 day' }), 'chat_message_seat_has_ended');
  });
});

// ------------------------------------------------------------- replays stay safe

test('a replay of a message that landed while seated is a quiet no-op, not a refusal', async () => {
  // CLAUDE.md: "chat queue locally with an idempotency key. Replays must be
  // safe." The phone never saw our answer and retries after the seat ended.
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.section(ctx));
  const key = `queued-${randomUUID()}`;
  const first = await step(ctx, () => send(ctx, ch, ctx.pupil, { key, body: 'homework done' }));
  assert.ok(first);

  await step(ctx, () => end(ch, ctx.pupil));
  // Long past any window: the retry lands nothing and refuses nothing.
  const again = await step(ctx, () => send(ctx, ch, ctx.pupil, { key, body: 'homework done', written: '1 hour' }));
  assert.equal(again, null, 'no second row');

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM chat_message WHERE channel_id = $1 AND idempotency_key = $2',
    [ch, key],
  );
  assert.equal(rows[0].c, 1);
});

// ------------------------------------------------------ the receipt is ours

test('stamping a message as received earlier does not walk it back inside the window', async () => {
  // received_at has a default, and a column with a default is a column some
  // later code path can write. The trigger judges by the later of it and now().
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  await step(ctx, () => end(ch, ctx.pupil, '1 hour'));
  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_message
           (tenant_id, channel_id, author_user_id, author_label, body, client_ts, received_at,
            idempotency_key)
         VALUES ($1, $2, $3, 'Someone', 'sneaky', now() - interval '2 hours',
                 now() - interval '61 minutes', $4)`,
        [ctx.tenant, ch, ctx.pupil, randomUUID()],
      ),
      'chat_message_seat_has_ended',
    );
  });
});

// --------------------------------------------------------- another school

test('a seat in another school is no seat here', async () => {
  const a = await school();
  const b = await school();
  const { ch } = await step(a, () => KINDS.group(a));

  // As school b, posting into school a's channel as school a's pupil: the
  // channel is not in b's table, so there is nothing to insert into.
  await asApp(b, async () => {
    await assert.rejects(send(b, ch, a.pupil), (e) => {
      assert.ok(
        ['chat_message_channel_same_tenant', 'chat_message_author_same_tenant', 'chat_message_channel_is_visible'].includes(
          e.constraint,
        ) || e.code === '42501',
        `refused for another school, got ${e.constraint} ${e.code} ${e.message}`,
      );
      return true;
    });
  });
});
