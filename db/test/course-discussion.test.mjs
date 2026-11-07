import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0052: a course's moderated discussion, whose roster is the course's.
 *
 * Every write goes in as the application role, scoped to a tenant, so each
 * refusal is the database's. The seating is asserted from the rows: who holds
 * a current seat, in what capacity, about which child - after an enrolment, a
 * refund, a withdrawal, a child leaving, a guardianship removed.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_coursechat_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
 * A school, built as the owner: a head and a teacher on the staff register,
 * three children - Aarav and Diya with logins of their own, Kabir without -
 * a parent of Aarav and Kabir, a parent of Diya, an adult linked to nobody,
 * a second campus, and a course with a price on it.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const tenant = (
    await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [`cd-${stamp}`])
  ).rows[0].id;
  const branch = async (code) =>
    (
      await db.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [
        tenant,
        code,
      ])
    ).rows[0].id;
  const main = await branch(`M${n}`);
  const annex = await branch(`X${n}`);

  const users = {};
  for (const who of ['head', 'teacher', 'parent', 'otherParent', 'pupil', 'pupil2', 'stranger']) {
    users[who] = (
      await db.query(
        'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
        [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
      )
    ).rows[0].id;
  }

  const staffIds = {};
  for (const who of ['head', 'teacher']) {
    staffIds[who] = (
      await db.query(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
         VALUES ($1, $2, $3, $4, $5, '2024-06-01') RETURNING id`,
        [tenant, main, `${who}-${stamp}`, who, users[who]],
      )
    ).rows[0].id;
  }

  const child = async (name, login) =>
    (
      await db.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, user_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenant, main, `${name}-${stamp}`, name, login],
      )
    ).rows[0].id;
  const aarav = await child('Aarav', users.pupil);
  const diya = await child('Diya', users.pupil2);
  const kabir = await child('Kabir', null);

  for (const [parent, kid] of [
    [users.parent, aarav],
    [users.parent, kabir],
    [users.otherParent, diya],
  ]) {
    await db.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Mother')`,
      [tenant, kid, parent],
    );
  }

  const course = async (title, at = main) =>
    (
      await db.query(
        `INSERT INTO course (tenant_id, branch_id, title, academic_year)
         VALUES ($1, $2, $3, '2026-27') RETURNING id`,
        [tenant, at, title],
      )
    ).rows[0].id;
  const algebra = await course('Algebra foundations');
  const listing = (
    await db.query(
      `INSERT INTO course_listing
         (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
          creator_user_id, creator_share_bp)
       VALUES ($1, $2, $3, 1000, 0, '999293', $4, 0) RETURNING id`,
      [tenant, main, algebra, users.teacher],
    )
  ).rows[0].id;

  return {
    tenant,
    branch: main,
    annex,
    course: algebra,
    listing,
    aarav,
    diya,
    kabir,
    staffIds,
    newCourse: course,
    ...users,
  };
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

async function asAppCommitted(ctx, fn) {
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

/** The course's discussion, opened as the API opens it: moderator seated, learners seated. */
async function openDiscussion(ctx, course = ctx.course, moderator = ctx.teacher) {
  const { rows } = await app.query(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, course_id, name, moderator_user_id, status)
     SELECT tenant_id, branch_id, 'group', id, title || ' · Discussion', $2, 'open'
       FROM course WHERE id = $1
     RETURNING id`,
    [course, moderator],
  );
  const ch = rows[0].id;
  await app.query(
    `INSERT INTO chat_channel_member (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
     VALUES ($1, $2, 'group', $3, 'staff', 'moderator')`,
    [ctx.tenant, ch, moderator],
  );
  await app.query('SELECT chat_course_reseat_all($1, $2)', [ctx.tenant, course]);
  return ch;
}

const enrol = (ctx, student, course = ctx.course) =>
  app.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id, source)
     VALUES ($1, $2, $3, 'manual')
     ON CONFLICT (tenant_id, course_id, student_id) DO UPDATE SET status = 'active'`,
    [ctx.tenant, course, student],
  );

const setEnrolment = (ctx, student, status) =>
  app.query(
    `UPDATE course_enrolment
        SET status = $3, completed_at = CASE WHEN $3 = 'completed' THEN now() END
      WHERE course_id = $1 AND student_id = $2`,
    [ctx.course, student, status],
  );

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

/** What S3-API-11's refund does to the seats on an order. */
const refund = (ctx, order) =>
  app.query(
    `UPDATE course_entitlement
        SET status = 'revoked', revoked_at = now(), revoke_reason = 'Refunded: test'
      WHERE order_id = $1 AND status = 'active'`,
    [order],
  );

/** Current seats, as {user: "party/role/child"}. */
async function roster(ch) {
  const { rows } = await app.query(
    `SELECT user_id, party_kind, member_role, on_behalf_of_student_id
       FROM chat_channel_member WHERE channel_id = $1 AND left_at IS NULL`,
    [ch],
  );
  return Object.fromEntries(
    rows.map((r) => [r.user_id, `${r.party_kind}/${r.member_role}/${r.on_behalf_of_student_id}`]),
  );
}

const tally = async () => (await app.query('SELECT * FROM chat_course_seat_changes()')).rows[0];

function send(ctx, ch, author) {
  return app.query(
    `INSERT INTO chat_message
       (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Someone', 'Hello', now(), $4)
     RETURNING id`,
    [ctx.tenant, ch, author, randomUUID()],
  );
}

function seat(ctx, ch, user, party, role = 'member', child = null) {
  return app.query(
    `INSERT INTO chat_channel_member
       (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
     VALUES ($1, $2, 'group', $3, $4, $5, $6)`,
    [ctx.tenant, ch, user, party, role, child],
  );
}

// ---------------------------------------------------------------- the channel

test('a course has one discussion: a moderated group on the course’s own campus', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    await openDiscussion(ctx);
    await refused(openDiscussion(ctx), 'chat_channel_one_per_course');
  });

  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_channel (tenant_id, branch_id, kind, course_id, name, moderator_user_id, status)
         VALUES ($1, $2, 'direct', $3, 'D', $4, 'open')`,
        [ctx.tenant, ctx.branch, ctx.course, ctx.teacher],
      ),
      'chat_channel_course_is_a_group',
    );
  });

  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_channel (tenant_id, branch_id, kind, course_id, name)
         VALUES ($1, $2, 'group', $3, 'Waiting')`,
        [ctx.tenant, ctx.branch, ctx.course],
      ),
      'chat_channel_course_is_moderated',
    );
  });

  await asApp(ctx, async () => {
    await refused(
      app.query(
        `INSERT INTO chat_channel (tenant_id, branch_id, kind, course_id, name, moderator_user_id, status)
         VALUES ($1, $2, 'group', $3, 'Elsewhere', $4, 'open')`,
        [ctx.tenant, ctx.annex, ctx.course, ctx.teacher],
      ),
      'chat_channel_course_on_its_campus',
    );
  });

  // It stays the discussion of its course, and an ordinary group cannot become one.
  await asApp(ctx, async () => {
    const ch = await openDiscussion(ctx);
    const other = await ctx.newCourse(`Geometry ${randomUUID()}`);
    await refused(
      app.query('UPDATE chat_channel SET course_id = $2 WHERE id = $1', [ch, other]),
      'chat_channel_course_is_fixed',
    );
  });
  await asApp(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
       VALUES ($1, $2, 'group', 'Board practice', $3, 'open') RETURNING id`,
      [ctx.tenant, ctx.branch, ctx.teacher],
    );
    await refused(
      app.query('UPDATE chat_channel SET course_id = $2 WHERE id = $1', [rows[0].id, ctx.course]),
      'chat_channel_course_is_fixed',
    );
  });
});

test('a course discussion is moderated by somebody on the staff register', async () => {
  const ctx = await school();
  await asApp(ctx, async () => {
    await refused(openDiscussion(ctx, ctx.course, ctx.stranger), 'chat_channel_moderator_is_staff');
  });
});

// ---------------------------------------------------------------- the seating

test('opening seats the children on the course as students and their guardians as observers', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    await enrol(ctx, ctx.aarav); // enrolled
    await entitle(ctx, ctx.diya); // bought for
    assert.deepEqual(await tally(), { seated: 0, unseated: 0 }, 'no discussion, nothing moves');

    const ch = await openDiscussion(ctx);
    assert.deepEqual(await roster(ch), {
      [ctx.teacher]: 'staff/moderator/null',
      [ctx.pupil]: `student/member/${ctx.aarav}`,
      [ctx.parent]: `guardian/observer/${ctx.aarav}`,
      [ctx.pupil2]: `student/member/${ctx.diya}`,
      [ctx.otherParent]: `guardian/observer/${ctx.diya}`,
    });
    // Kabir is not on the course; the stranger is nobody's anything.
    assert.deepEqual(await tally(), { seated: 4, unseated: 0 });
    assert.deepEqual(await tally(), { seated: 0, unseated: 0 }, 'reading the tally resets it');
  });
});

test('a child without a login is not seated, and their guardian still observes for them', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.kabir);
    assert.deepEqual(await roster(ch), {
      [ctx.teacher]: 'staff/moderator/null',
      [ctx.parent]: `guardian/observer/${ctx.kabir}`,
    });
  });
});

test('a refunded child loses their seat, and their guardian with them', async () => {
  const ctx = await school();
  const { ch, order } = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    const order = await entitle(ctx, ctx.diya);
    return { ch, order };
  });

  await asAppCommitted(ctx, async () => {
    assert.equal((await send(ctx, ch, ctx.pupil2)).rowCount, 1, 'seated, and may post');
    await tally();
    await refund(ctx, order);
    assert.deepEqual(await roster(ch), { [ctx.teacher]: 'staff/moderator/null' });
    assert.deepEqual(await tally(), { seated: 0, unseated: 2 });
  });

  // The seat rows remain, ended - who could read the thread is the record.
  const { rows } = await db.query(
    'SELECT user_id, left_at FROM chat_channel_member WHERE channel_id = $1 AND user_id = ANY($2)',
    [ch, [ctx.pupil2, ctx.otherParent]],
  );
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.left_at !== null));

  // And a message queued before the refund does not land after it.
  await asApp(ctx, async () => {
    await refused(send(ctx, ch, ctx.pupil2), 'chat_course_author_still_learns');
  });

  // Bought again, seated again: the same row, rejoined.
  await asAppCommitted(ctx, async () => {
    await entitle(ctx, ctx.diya);
    assert.equal((await roster(ch))[ctx.pupil2], `student/member/${ctx.diya}`);
  });
});

test('a refund does not unseat a child the school also enrolled', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    const order = await entitle(ctx, ctx.aarav);
    await refund(ctx, order);
    assert.equal((await roster(ch))[ctx.pupil], `student/member/${ctx.aarav}`);
  });
});

test('a withdrawn enrolment ends the seat; a completed one keeps it; reinstating restores it', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);

    await setEnrolment(ctx, ctx.aarav, 'completed');
    assert.equal((await roster(ch))[ctx.pupil], `student/member/${ctx.aarav}`, 'finishing is not leaving');

    await setEnrolment(ctx, ctx.aarav, 'withdrawn');
    const after = await roster(ch);
    assert.equal(after[ctx.pupil], undefined);
    assert.equal(after[ctx.parent], undefined);

    await setEnrolment(ctx, ctx.aarav, 'active');
    assert.equal((await roster(ch))[ctx.pupil], `student/member/${ctx.aarav}`);
  });
});

test('a child who leaves the school leaves the discussion', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });
  await asAppCommitted(ctx, async () => {
    await app.query("UPDATE student SET status = 'withdrawn' WHERE id = $1", [ctx.aarav]);
    assert.deepEqual(await roster(ch), { [ctx.teacher]: 'staff/moderator/null' });
  });
});

test('a pupil’s login taken away ends the seat that login held', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });
  await asAppCommitted(ctx, async () => {
    await app.query('UPDATE student SET user_id = NULL WHERE id = $1', [ctx.aarav]);
    const now = await roster(ch);
    assert.equal(now[ctx.pupil], undefined);
    assert.equal(now[ctx.parent], `guardian/observer/${ctx.aarav}`, 'the parent still observes');
  });
});

test('a guardian of two follows whichever of their children is still on the course', async () => {
  const ctx = await school();
  await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    await enrol(ctx, ctx.kabir);
    // One seat per person per channel: about the first of their children.
    assert.equal((await roster(ch))[ctx.parent], `guardian/observer/${ctx.aarav}`);

    await setEnrolment(ctx, ctx.aarav, 'withdrawn');
    assert.equal((await roster(ch))[ctx.parent], `guardian/observer/${ctx.kabir}`, 'moved, not ended');

    await setEnrolment(ctx, ctx.kabir, 'withdrawn');
    assert.equal((await roster(ch))[ctx.parent], undefined);
  });
});

test('a guardianship removed ends the observer seat in the same transaction', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await entitle(ctx, ctx.diya);
    return ch;
  });
  await asAppCommitted(ctx, async () => {
    await app.query('DELETE FROM student_guardian WHERE student_id = $1 AND user_id = $2', [
      ctx.diya,
      ctx.otherParent,
    ]);
    const now = await roster(ch);
    assert.equal(now[ctx.otherParent], undefined);
    assert.equal(now[ctx.pupil2], `student/member/${ctx.diya}`);
  });
  // A guardian linked later is seated when the link is made.
  await asAppCommitted(ctx, async () => {
    await app.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Father')`,
      [ctx.tenant, ctx.diya, ctx.otherParent],
    );
    assert.equal((await roster(ch))[ctx.otherParent], `guardian/observer/${ctx.diya}`);
  });
});

// ------------------------------------------------------- an unrelated adult

test('an unrelated adult cannot be seated in a course discussion, in any capacity', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });

  // As staff: not on the register (0044).
  await asApp(ctx, () => refused(seat(ctx, ch, ctx.stranger, 'staff'), 'chat_seat_staff_is_on_the_register'));
  // As a pupil on the course: not that child's login (0044).
  await asApp(ctx, () =>
    refused(seat(ctx, ch, ctx.stranger, 'student', 'member', ctx.aarav), 'chat_seat_student_is_that_child'),
  );
  // As the guardian of a child on the course: not linked to them (0044).
  await asApp(ctx, () =>
    refused(
      seat(ctx, ch, ctx.otherParent, 'guardian', 'observer', ctx.aarav),
      'chat_seat_guardian_is_linked',
    ),
  );
  // As the real guardian of a child who is not on the course (0052).
  await asApp(ctx, () =>
    refused(
      seat(ctx, ch, ctx.otherParent, 'guardian', 'observer', ctx.diya),
      'chat_course_seat_is_earned',
    ),
  );
  // As a real pupil not on the course (0052).
  await asApp(ctx, () =>
    refused(seat(ctx, ch, ctx.pupil2, 'student', 'member', ctx.diya), 'chat_course_seat_is_earned'),
  );
  // And a real guardian of a child on the course sits only as an observer (0052).
  await asApp(ctx, () =>
    refused(
      app.query(
        `UPDATE chat_channel_member SET member_role = 'member' WHERE channel_id = $1 AND user_id = $2`,
        [ch, ctx.parent],
      ),
      'chat_course_guardian_observes',
    ),
  );
});

test('in the discussion a pupil posts and a guardian reads', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });
  await asApp(ctx, async () => {
    assert.equal((await send(ctx, ch, ctx.pupil)).rowCount, 1);
    assert.equal((await send(ctx, ch, ctx.teacher)).rowCount, 1);
    await refused(send(ctx, ch, ctx.parent), 'chat_message_observer_may_not_post');
  });
});

test('the last adult cannot leave a discussion with children in it (0035 holds)', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });
  await assert.rejects(
    asAppCommitted(ctx, () =>
      app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
        ch,
        ctx.teacher,
      ]),
    ),
    (e) => e.constraint === 'chat_channel_needs_an_adult',
  );
});

// --------------------------------------------- never at the cost of a capture

test('no child is seated where there is no adult on the register, and the enrolment still commits', async () => {
  const ctx = await school();
  const ch = await asAppCommitted(ctx, () => openDiscussion(ctx));
  // The moderator leaves the school; their seat is still there, and no longer counts.
  await db.query("UPDATE staff SET status = 'left', left_on = '2026-10-01' WHERE id = $1", [
    ctx.staffIds.teacher,
  ]);

  await asAppCommitted(ctx, async () => {
    await enrol(ctx, ctx.aarav);
    assert.deepEqual(await roster(ch), { [ctx.teacher]: 'staff/moderator/null' });
  });
});

test('an archived discussion takes no new seats, and still ends old ones', async () => {
  const ctx = await school();
  const { ch, order } = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    const order = await entitle(ctx, ctx.diya);
    await app.query(
      "UPDATE chat_channel SET status = 'archived', archived_at = now() WHERE id = $1",
      [ch],
    );
    return { ch, order };
  });

  await asAppCommitted(ctx, async () => {
    await enrol(ctx, ctx.aarav);
    assert.equal((await roster(ch))[ctx.pupil], undefined);
    await refund(ctx, order);
    assert.equal((await roster(ch))[ctx.pupil2], undefined);
  });
});

// ------------------------------------------------------------- another school

test('another school sees no discussion, no seat and no learner here', async () => {
  const ctx = await school();
  const rival = await school();
  const ch = await asAppCommitted(ctx, async () => {
    const ch = await openDiscussion(ctx);
    await enrol(ctx, ctx.aarav);
    return ch;
  });

  await asApp(rival, async () => {
    assert.equal((await app.query('SELECT 1 FROM chat_channel WHERE id = $1', [ch])).rowCount, 0);
    assert.equal(
      (await app.query('SELECT 1 FROM chat_channel_member WHERE channel_id = $1', [ch])).rowCount,
      0,
    );
    assert.equal(
      (await app.query('SELECT chat_course_learner($1, $2, $3) AS yes', [ctx.tenant, ctx.course, ctx.aarav]))
        .rows[0].yes,
      false,
    );
    // Asking to re-seat another school's course moves nothing there.
    await app.query('SELECT chat_course_reseat_all($1, $2)', [ctx.tenant, ctx.course]);
    assert.deepEqual(await tally(), { seated: 0, unseated: 0 });
  });

  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM chat_channel_member WHERE channel_id = $1 AND left_at IS NULL',
    [ch],
  );
  assert.equal(rows[0].n, 3, 'moderator, pupil and parent, untouched');
});
