import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0056: a chat seat that has ended reads only what came before it ended.
 *
 * The owner's decision: somebody whose seat has ended keeps the history up to
 * the moment it ended - so they can still report what they saw - and reads
 * nothing sent after it. Every claim here goes in through the application role,
 * scoped to a tenant, so an answer is the database's and not a handler's.
 *
 * "Before" and "after" are real: each step is its own transaction, so now() -
 * which stamps joined_at, left_at and received_at - moves between them. A test
 * that did everything in one transaction would have every row at the same
 * instant and prove nothing about order.
 *
 * Two databases, as section-campus.test.mjs does for 0037: one migrated to the
 * end, and one stopped before 0056, given seats, and then migrated - to show
 * the seats a school already has are filled in rather than locked out.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0056';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const suffix = randomUUID().replaceAll('-', '');
const dbName = `campus_os_endedseat_${suffix}`.slice(0, 60);
const oldName = `campus_os_endedseat_old_${suffix}`.slice(0, 60);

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
let before;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.query(`CREATE DATABASE ${oldName}`);
  await admin.end();

  await migrate({ databaseUrl: urlFor(dbName), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor(dbName) });
  await db.connect();
  app = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
  await app.connect();

  before = await mkdtemp(join(tmpdir(), 'campus-os-before-0056-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (file.endsWith('.sql') && file < THIS_ONE) {
      await copyFile(join(MIGRATIONS, file), join(before, file));
    }
  }
});

test.after(async () => {
  await app?.end();
  await db?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS ${oldName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ fixtures

let n = 0;

/**
 * A school, built as the owner: one section whose class teacher is `teacher`,
 * a head, two pupils with logins of their own (Aarav and Diya), a parent of
 * each, an adult linked to nobody, and a course with a price on it.
 */
async function school(client = db) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await client.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `ended-${stamp}`,
  ]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `E${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );

  const users = {};
  for (const who of ['teacher', 'head', 'parent', 'otherParent', 'pupil', 'pupil2', 'stranger']) {
    users[who] = await one(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
    );
  }
  for (const who of ['teacher', 'head']) {
    await client.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $4, $5, '2024-06-01')`,
      [tenant, branch, `${who}-${stamp}`, who, users[who]],
    );
  }

  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 8', '2026-27', 8) RETURNING id`,
    [tenant, branch],
  );
  const section = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'C', $3) RETURNING id`,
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
    await client.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Mother')`,
      [tenant, kid, parent],
    );
  }

  const course = await one(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     VALUES ($1, $2, 'Algebra foundations', '2026-27') RETURNING id`,
    [tenant, branch],
  );
  const listing = await one(
    `INSERT INTO course_listing
       (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
        creator_user_id, creator_share_bp)
     VALUES ($1, $2, $3, 1000, 0, '999293', $4, 0) RETURNING id`,
    [tenant, branch, course, users.teacher],
  );

  return { tenant, branch, section, aarav, diya, course, listing, ...users };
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
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, name, moderator_user_id, status,
                               audience)
     VALUES ($1, $2, $3, $4, 'Thread', $5, 'open',
             CASE WHEN $3::text = 'section' THEN 'pupils' END) RETURNING id`,
    [ctx.tenant, ctx.branch, kind, opts.section ?? null, moderator],
  );
  return rows[0].id;
}

function seat(ctx, ch, kind, user, party, role = 'member', child = null) {
  return app.query(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [ctx.tenant, ch, kind, user, party, role, child],
  );
}

const end = (ch, user) =>
  app.query(
    'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
    [ch, user],
  );

const restore = (ch, user) =>
  app.query(
    'UPDATE chat_channel_member SET left_at = NULL WHERE channel_id = $1 AND user_id = $2',
    [ch, user],
  );

async function send(ctx, ch, author, over = {}) {
  const { rows } = await app.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key,
        reply_to_message_id, deliver_after)
     VALUES ($1, $2, $3, 'Someone', $4, now(), $5, $6, $7)
     RETURNING id`,
    [ctx.tenant, ch, author, over.body ?? 'Hello', randomUUID(), over.replyTo ?? null,
      over.deliverAfter ?? null],
  );
  return rows[0].id;
}

/** The by-id form of the rule, as the application role asks it. */
const reads = async (ctx, user, message) =>
  asApp(ctx, async () => {
    const { rows } = await app.query('SELECT chat_message_readable_by($1, $2, $3) AS yes', [
      ctx.tenant,
      message,
      user,
    ]);
    return rows[0].yes;
  });

/** A feed as the API asks for one: the channel's messages, through chat_seat_reads. */
const feed = async (ctx, ch, user) =>
  asApp(ctx, async () => {
    const { rows } = await app.query(
      `SELECT m.body FROM chat_message m
        WHERE m.channel_id = $1
          AND chat_seat_reads(m.tenant_id, m.channel_id, $2,
                              m.author_user_id, m.received_at, m.deliver_after)
        ORDER BY m.received_at, m.id`,
      [ch, user],
    );
    return rows.map((r) => r.body);
  });

const report = (ctx, message, reporter) =>
  app.query(
    `INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
     VALUES ($1, $2, $3, 'This was not right')`,
    [ctx.tenant, message, reporter],
  );

const watermark = (ch, user, message) =>
  app.query(
    'UPDATE chat_channel_member SET last_read_message_id = $3 WHERE channel_id = $1 AND user_id = $2',
    [ch, user, message],
  );

/**
 * Every kind of channel 0035 knows, each with a moderator, a pupil whose seat
 * will end, and somebody else who stays - so "after" is something a current
 * member reads and the ended one does not.
 */
const KINDS = {
  direct: async (ctx) => {
    const ch = await channel(ctx, 'direct', ctx.teacher);
    await seat(ctx, ch, 'direct', ctx.teacher, 'staff', 'moderator');
    await seat(ctx, ch, 'direct', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'direct', ctx.parent, 'guardian', 'observer', ctx.aarav);
    return { ch, stays: ctx.parent };
  },
  section: async (ctx) => {
    const ch = await channel(ctx, 'section', ctx.teacher, { section: ctx.section });
    await seat(ctx, ch, 'section', ctx.teacher, 'staff', 'moderator');
    await seat(ctx, ch, 'section', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'section', ctx.pupil2, 'student', 'member', ctx.diya);
    return { ch, stays: ctx.pupil2 };
  },
  group: async (ctx) => {
    const ch = await channel(ctx, 'group', ctx.head);
    await seat(ctx, ch, 'group', ctx.head, 'staff', 'moderator');
    await seat(ctx, ch, 'group', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'group', ctx.pupil2, 'student', 'member', ctx.diya);
    return { ch, stays: ctx.pupil2 };
  },
  announcement: async (ctx) => {
    const ch = await channel(ctx, 'announcement', ctx.head);
    await seat(ctx, ch, 'announcement', ctx.head, 'staff', 'moderator');
    await seat(ctx, ch, 'announcement', ctx.pupil, 'student', 'member', ctx.aarav);
    await seat(ctx, ch, 'announcement', ctx.parent, 'guardian', 'member', ctx.aarav);
    return { ch, stays: ctx.parent };
  },
};

const moderatorOf = (ctx, kind) => (kind === 'direct' || kind === 'section' ? ctx.teacher : ctx.head);

// ----------------------------------------------------------- the owner's rule

for (const kind of Object.keys(KINDS)) {
  test(`${kind}: a message after the seat ended is invisible to that member, one before it is not`, async () => {
    const ctx = await school();
    const { ch, stays } = await step(ctx, () => KINDS[kind](ctx));
    const by = moderatorOf(ctx, kind);

    const earlier = await step(ctx, () => send(ctx, ch, by, { body: 'before' }));
    await step(ctx, () => end(ch, ctx.pupil));
    const later = await step(ctx, () => send(ctx, ch, by, { body: 'after' }));

    assert.equal(await reads(ctx, ctx.pupil, earlier), true, 'the history up to the end is kept');
    assert.equal(await reads(ctx, ctx.pupil, later), false, 'nothing after the end is read');
    assert.deepEqual(await feed(ctx, ch, ctx.pupil), ['before']);

    // Everybody still seated reads both, and the moderator reads both.
    assert.deepEqual(await feed(ctx, ch, stays), ['before', 'after']);
    assert.deepEqual(await feed(ctx, ch, by), ['before', 'after']);
  });
}

test('the earlier message is still reportable, and the later one is refused by name', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  const earlier = await step(ctx, () => send(ctx, ch, ctx.pupil2, { body: 'unkind' }));
  await step(ctx, () => end(ch, ctx.pupil));
  const later = await step(ctx, () => send(ctx, ch, ctx.pupil2, { body: 'about you' }));

  // 0044's reason, kept: the child who left because of what was said reports it.
  await step(ctx, () => report(ctx, earlier, ctx.pupil));

  await asApp(ctx, async () => {
    await refused(report(ctx, later, ctx.pupil), 'chat_message_report_reporter_saw_it');
  });
  // Somebody never seated is still refused as 0044 refuses them.
  await asApp(ctx, async () => {
    await refused(report(ctx, later, ctx.stranger), 'chat_message_report_reporter_was_there');
  });
  // And the member still seated reports either.
  await step(ctx, () => report(ctx, later, ctx.pupil2));
});

test('the moment a seat ends is inside it: a message in the same instant is history it held', async () => {
  // Inclusive, because the owner's words are "up to the moment it ended".
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  const same = await step(ctx, async () => {
    const id = await send(ctx, ch, ctx.head, { body: 'as you leave' });
    await end(ch, ctx.pupil);
    return id;
  });
  assert.equal(await reads(ctx, ctx.pupil, same), true);
});

// --------------------------------------------------------------- the gaps

test('a seat given back does not read the gap, and reads again from its return', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  const first = await step(ctx, () => send(ctx, ch, ctx.pupil2, { body: 'one' }));
  await step(ctx, () => end(ch, ctx.pupil));
  const gap = await step(ctx, () => send(ctx, ch, ctx.pupil2, { body: 'while you were out' }));
  await step(ctx, () => restore(ch, ctx.pupil));
  const back = await step(ctx, () => send(ctx, ch, ctx.pupil2, { body: 'welcome back' }));

  assert.deepEqual(await feed(ctx, ch, ctx.pupil), ['one', 'welcome back']);
  assert.deepEqual(await feed(ctx, ch, ctx.pupil2), ['one', 'while you were out', 'welcome back']);

  // Two periods on the seat, and the gap between them.
  const { rows } = await db.query(
    `SELECT (SELECT count(*)::int FROM unnest(seated_during)) AS periods
       FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2`,
    [ch, ctx.pupil],
  );
  assert.equal(rows[0].periods, 2);

  await asApp(ctx, async () => {
    // Every write that would need the gap message is refused, by name.
    await refused(report(ctx, gap, ctx.pupil), 'chat_message_report_reporter_saw_it');
  });
  await asApp(ctx, async () => {
    await refused(watermark(ch, ctx.pupil, gap), 'chat_seat_watermark_was_read');
  });
  await asApp(ctx, async () => {
    await refused(
      send(ctx, ch, ctx.pupil, { body: 'what did you say?', replyTo: gap }),
      'chat_message_reply_was_readable',
    );
  });

  // What it does read, it may do all three with.
  await step(ctx, async () => {
    await report(ctx, first, ctx.pupil);
    await watermark(ch, ctx.pupil, back);
    await send(ctx, ch, ctx.pupil, { body: 'replying to one', replyTo: first });
  });
});

test('a newcomer reads what was said before they first arrived', async () => {
  // Nobody excluded them from it - they had not come yet. The gap is a
  // decision about a person; this is not.
  const ctx = await school();
  const ch = await step(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.head);
    await seat(ctx, id, 'group', ctx.head, 'staff', 'moderator');
    await seat(ctx, id, 'group', ctx.pupil, 'student', 'member', ctx.aarav);
    return id;
  });
  await step(ctx, () => send(ctx, ch, ctx.head, { body: 'welcome to the group' }));
  await step(ctx, () => seat(ctx, ch, 'group', ctx.pupil2, 'student', 'member', ctx.diya));
  await step(ctx, () => send(ctx, ch, ctx.head, { body: 'and hello Diya' }));

  assert.deepEqual(await feed(ctx, ch, ctx.pupil2), ['welcome to the group', 'and hello Diya']);
});

// ---------------------------------------------------------- the edge cases

test('a message received before the seat ended but held until after it is not read', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  const held = await step(ctx, () =>
    app
      .query(
        `INSERT INTO chat_message
           (tenant_id, channel_id, author_user_id, author_label, body, client_ts,
            deliver_after, idempotency_key)
         VALUES ($1, $2, $3, 'Head', 'tomorrow morning', now(), now() + interval '1 hour', $4)
         RETURNING id`,
        [ctx.tenant, ch, ctx.head, randomUUID()],
      )
      .then((r) => r.rows[0].id),
  );
  await step(ctx, () => end(ch, ctx.pupil));

  assert.equal(await reads(ctx, ctx.pupil, held), false, 'never delivered while the seat was held');
  assert.equal(await reads(ctx, ctx.pupil2, held), true);
});

test('a late sync from the ended seat still lands, and its author reads their own words', async () => {
  // Posting from an ended seat is 0058's (S3-API-24): a message written
  // before the end still lands when it arrives within the grace window, so
  // this one claims to have been written a second before it. Reading your own
  // message tells you nothing the room said.
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  await step(ctx, () => end(ch, ctx.pupil));
  const late = await step(ctx, () =>
    app
      .query(
        `INSERT INTO chat_message
           (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
         VALUES ($1, $2, $3, 'Pupil', 'queued on the bus', now() - interval '1 second', $4)
         RETURNING id`,
        [ctx.tenant, ch, ctx.pupil, randomUUID()],
      )
      .then((r) => r.rows[0].id),
  );

  assert.equal(await reads(ctx, ctx.pupil, late), true);
  assert.equal(await reads(ctx, ctx.pupil2, late), true);
});

test('the moderator reads the whole thread, gaps included', async () => {
  const ctx = await school();
  const ch = await step(ctx, async () => {
    const id = await channel(ctx, 'group', ctx.head);
    await seat(ctx, id, 'group', ctx.head, 'staff', 'moderator');
    await seat(ctx, id, 'group', ctx.teacher, 'staff');
    await seat(ctx, id, 'group', ctx.pupil, 'student', 'member', ctx.aarav);
    return id;
  });
  await step(ctx, () => end(ch, ctx.teacher));
  const gap = await step(ctx, () => send(ctx, ch, ctx.pupil, { body: 'while sir was away' }));
  await step(ctx, () => restore(ch, ctx.teacher));

  assert.equal(await reads(ctx, ctx.teacher, gap), false, 'staff seats follow the rule too');

  // Made accountable for the channel, they are accountable for all of it.
  await step(ctx, () =>
    app.query('UPDATE chat_channel SET moderator_user_id = $2 WHERE id = $1', [ch, ctx.teacher]),
  );
  assert.equal(await reads(ctx, ctx.teacher, gap), true);
});

test('what a seat held is written by the database, and moving its end only ever takes away', async () => {
  const ctx = await school();
  const { ch } = await step(ctx, () => KINDS.group(ctx));
  const first = await step(ctx, () => send(ctx, ch, ctx.head, { body: 'one' }));
  await step(ctx, () => end(ch, ctx.pupil));
  const later = await step(ctx, () => send(ctx, ch, ctx.head, { body: 'two' }));

  await asApp(ctx, async () => {
    await refused(
      app.query(
        `UPDATE chat_channel_member SET seated_during = '{(,)}'
          WHERE channel_id = $1 AND user_id = $2`,
        [ch, ctx.pupil],
      ),
      'chat_seat_history_is_derived',
    );
  });
  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, seated_during)
         VALUES ($1, $2, 'group', $3, 'staff', 'member', '{(,)}')`,
        [ctx.tenant, ch, ctx.teacher],
      ),
      'chat_seat_history_is_derived',
    );
  });

  // Saying they left later than they did does not hand back what they missed.
  await step(ctx, () =>
    app.query(
      `UPDATE chat_channel_member SET left_at = now() + interval '1 day'
        WHERE channel_id = $1 AND user_id = $2`,
      [ch, ctx.pupil],
    ),
  );
  assert.equal(await reads(ctx, ctx.pupil, later), false);

  // Saying they left at the moment they joined takes back what came after.
  await step(ctx, () =>
    app.query(
      'UPDATE chat_channel_member SET left_at = joined_at WHERE channel_id = $1 AND user_id = $2',
      [ch, ctx.pupil],
    ),
  );
  assert.equal(await reads(ctx, ctx.pupil, first), false);
});

test('another school’s seat reads nothing here, even by a message’s id', async () => {
  const a = await school();
  const b = await school();
  const { ch } = await step(a, () => KINDS.group(a));
  const said = await step(a, () => send(a, ch, a.head, { body: 'ours' }));

  // As school b: the message, the channel and the seat are not in its table.
  const answer = await asApp(b, async () => {
    const { rows } = await app.query(
      `SELECT chat_message_readable_by($1, $2, $3) AS by_id,
              chat_seat_reads($1, $4, $3, $5, now(), NULL) AS by_columns`,
      [a.tenant, said, a.pupil, ch, a.head],
    );
    return rows[0];
  });
  assert.deepEqual(answer, { by_id: false, by_columns: false });
});

// ----------------------------------------------------- the refunded child

/** A seat on the course bought for one child: an order and its live entitlement. */
async function entitle(ctx, student) {
  const order = (
    await app.query(
      `INSERT INTO course_order
         (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
          unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
          creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key)
       VALUES ($1, $2, $3, $4, 'student', $5, $6, 1, 1000, 1000, 0, 0, 1000, '999293',
               $5, 0, 0, 1000, $7)
       RETURNING id`,
      [ctx.tenant, ctx.branch, ctx.course, ctx.listing, ctx.teacher, student, randomUUID()],
    )
  ).rows[0].id;
  await app.query(
    `INSERT INTO course_entitlement (tenant_id, branch_id, course_id, order_id, student_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [ctx.tenant, ctx.branch, ctx.course, order, student],
  );
  return order;
}

const refund = (order) =>
  app.query(
    `UPDATE course_entitlement
        SET status = 'revoked', revoked_at = now(), revoke_reason = 'Refunded: test'
      WHERE order_id = $1 AND status = 'active'`,
    [order],
  );

test('a refunded child reads the course discussion up to the refund, reports from it, and not after', async () => {
  // The case S3-API-17 found: the seat ended with the refund, and the child
  // could go on reading the live discussion by id.
  const ctx = await school();
  const { ch, order } = await step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, course_id, name, moderator_user_id, status)
       VALUES ($1, $2, 'group', $3, 'Algebra · Discussion', $4, 'open') RETURNING id`,
      [ctx.tenant, ctx.branch, ctx.course, ctx.teacher],
    );
    await seat(ctx, rows[0].id, 'group', ctx.teacher, 'staff', 'moderator');
    await app.query('SELECT chat_course_reseat_all($1, $2)', [ctx.tenant, ctx.course]);
    const bought = await entitle(ctx, ctx.diya);
    return { ch: rows[0].id, order: bought };
  });

  const before = await step(ctx, () => send(ctx, ch, ctx.teacher, { body: 'week one' }));
  await step(ctx, () => refund(order));
  const after = await step(ctx, () => send(ctx, ch, ctx.teacher, { body: 'week two' }));

  // The child and their observing guardian alike.
  for (const who of [ctx.pupil2, ctx.otherParent]) {
    assert.deepEqual(await feed(ctx, ch, who), ['week one']);
  }
  await step(ctx, () => report(ctx, before, ctx.pupil2));
  await asApp(ctx, async () => {
    await refused(report(ctx, after, ctx.pupil2), 'chat_message_report_reporter_saw_it');
  });

  // Bought again: seated again, and the weeks off the course stay off it.
  await step(ctx, () => entitle(ctx, ctx.diya));
  const again = await step(ctx, () => send(ctx, ch, ctx.teacher, { body: 'week four' }));
  assert.deepEqual(await feed(ctx, ch, ctx.pupil2), ['week one', 'week four']);
  assert.equal(await reads(ctx, ctx.pupil2, again), true);
});

// ------------------------------------------------- a database that had seats

test('the seats a school already has are filled in by the migration, not locked out', async () => {
  // Stop before 0056, seat people and talk, then take 0056.
  await migrate({ databaseUrl: urlFor(oldName), dir: before });
  const old = new pg.Client({ connectionString: urlFor(oldName) });
  await old.connect();
  try {
    const ctx = await school(old);
    const q = (sql, params) => old.query(sql, params);
    const ch = (
      await q(
        `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
         VALUES ($1, $2, 'group', 'Old group', $3, 'open') RETURNING id`,
        [ctx.tenant, ctx.branch, ctx.head],
      )
    ).rows[0].id;
    await q('BEGIN');
    for (const [user, party, child] of [
      [ctx.head, 'staff', null],
      [ctx.pupil, 'student', ctx.aarav],
      [ctx.pupil2, 'student', ctx.diya],
    ]) {
      await q(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
            on_behalf_of_student_id, joined_at)
         VALUES ($1, $2, 'group', $3, $4, $5, $6, now() - interval '3 days')`,
        [ctx.tenant, ch, user, party, party === 'staff' ? 'moderator' : 'member', child],
      );
    }
    await q('COMMIT');
    const message = async (body, ago) =>
      (
        await q(
          `INSERT INTO chat_message
             (tenant_id, channel_id, author_user_id, author_label, body, client_ts, received_at,
              idempotency_key)
           VALUES ($1, $2, $3, 'Head', $4, now() - $5::interval, now() - $5::interval, $6)
           RETURNING id`,
          [ctx.tenant, ch, ctx.head, body, ago, randomUUID()],
        )
      ).rows[0].id;
    const early = await message('two days ago', '2 days');
    await q(
      `UPDATE chat_channel_member SET left_at = now() - interval '1 day'
        WHERE channel_id = $1 AND user_id = $2`,
      [ch, ctx.pupil],
    );
    const late = await message('an hour ago', '1 hour');

    await migrate({ databaseUrl: urlFor(oldName), dir: MIGRATIONS });

    const { rows } = await q(
      `SELECT user_id, seated_during IS NOT NULL AS filled,
              chat_message_readable_by(tenant_id, $2, user_id) AS early,
              chat_message_readable_by(tenant_id, $3, user_id) AS late
         FROM chat_channel_member WHERE channel_id = $1`,
      [ch, early, late],
    );
    const by = Object.fromEntries(rows.map((r) => [r.user_id, r]));
    assert.ok(rows.every((r) => r.filled), 'every existing seat has its period');
    assert.deepEqual(
      [by[ctx.pupil].early, by[ctx.pupil].late],
      [true, false],
      'the seat that had already ended keeps its history and loses what came after',
    );
    assert.deepEqual([by[ctx.pupil2].early, by[ctx.pupil2].late], [true, true]);

    const forced = await q(
      "SELECT relforcerowsecurity FROM pg_class WHERE relname = 'chat_channel_member'",
    );
    assert.equal(forced.rows[0].relforcerowsecurity, true, 'FORCE is back on');
  } finally {
    await old.end();
  }
});
