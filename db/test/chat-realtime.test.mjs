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
 * 0059: chat in real time - delivered beside read, a change order nothing can
 * slip behind, and a seat beginning or ending said out loud.
 *
 * Claims go in through the application role, scoped to a tenant, so each
 * answer is the database's. Each step is its own transaction where order
 * matters, so now() moves between them.
 *
 * Two databases: one migrated to the end, and one stopped before 0059, given a
 * read watermark and a message, then migrated - to show what a school already
 * has is filled in.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const THIS_ONE = '0059';
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const suffix = randomUUID().replaceAll('-', '');
const dbName = `campus_os_realtime_${suffix}`.slice(0, 60);
const oldName = `campus_os_realtime_old_${suffix}`.slice(0, 60);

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

  before = await mkdtemp(join(tmpdir(), 'campus-os-before-0059-'));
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

/** A school with a class teacher, two pupils with logins, and Aarav's mother. */
async function school(client = db) {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await client.query(sql, params)).rows[0].id;

  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `realtime-${stamp}`,
  ]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `R${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const users = {};
  for (const who of ['teacher', 'parent', 'pupil', 'pupil2']) {
    users[who] = await one(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who.toLowerCase()}-${stamp}@example.com`],
    );
  }
  await client.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, $3, 'teacher', $4, '2024-06-01')`,
    [tenant, branch, `teacher-${stamp}`, users.teacher],
  );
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
  await client.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenant, aarav, users.parent],
  );
  return { tenant, branch, aarav, diya, ...users };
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

/** A group: the teacher moderating, both children, and Aarav's mother observing. */
async function group(ctx) {
  return step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
       VALUES ($1, $2, 'group', 'Thread', $3, 'open') RETURNING id`,
      [ctx.tenant, ctx.branch, ctx.teacher],
    );
    const ch = rows[0].id;
    for (const [user, party, role, child] of [
      [ctx.teacher, 'staff', 'moderator', null],
      [ctx.pupil, 'student', 'member', ctx.aarav],
      [ctx.pupil2, 'student', 'member', ctx.diya],
      [ctx.parent, 'guardian', 'observer', ctx.aarav],
    ]) {
      await app.query(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
         VALUES ($1, $2, 'group', $3, $4, $5, $6)`,
        [ctx.tenant, ch, user, party, role, child],
      );
    }
    return ch;
  });
}

const send = (ctx, ch, author, body = 'Hello') =>
  step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_message
         (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
       VALUES ($1, $2, $3, 'Someone', $4, now(), $5) RETURNING id`,
      [ctx.tenant, ch, author, body, randomUUID()],
    );
    return rows[0].id;
  });

const mark = (ctx, ch, user, column, message) =>
  step(ctx, () =>
    app.query(
      `UPDATE chat_channel_member SET ${column} = $3 WHERE channel_id = $1 AND user_id = $2`,
      [ch, user, message],
    ),
  );

const seatOf = async (ch, user) =>
  (
    await db.query(
      `SELECT last_read_message_id, last_delivered_message_id
         FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2`,
      [ch, user],
    )
  ).rows[0];

const receipt = (ctx, message) =>
  step(ctx, async () => {
    const { rows } = await app.query('SELECT * FROM chat_message_receipt($1, $2)', [
      ctx.tenant,
      message,
    ]);
    return rows[0];
  });

// ----------------------------------------------------------------- delivered

test('read carries delivered along, and delivered never has to catch up', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const one = await send(ctx, ch, ctx.teacher, 'one');
  const two = await send(ctx, ch, ctx.teacher, 'two');

  await mark(ctx, ch, ctx.pupil, 'last_read_message_id', one);
  assert.deepEqual(await seatOf(ch, ctx.pupil), {
    last_read_message_id: one,
    last_delivered_message_id: one,
  });

  // Delivered ahead of read is the ordinary state, and reading behind it
  // leaves delivered where it is.
  await mark(ctx, ch, ctx.pupil2, 'last_delivered_message_id', two);
  await mark(ctx, ch, ctx.pupil2, 'last_read_message_id', one);
  assert.deepEqual(await seatOf(ch, ctx.pupil2), {
    last_read_message_id: one,
    last_delivered_message_id: two,
  });
});

test('a delivered mark is at a message in this conversation that this seat reads', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const elsewhere = await group(ctx);
  const there = await send(ctx, elsewhere, ctx.teacher);

  await refused(
    mark(ctx, ch, ctx.pupil, 'last_delivered_message_id', there),
    'chat_seat_watermark_delivered',
  );

  // From the gap between two seats.
  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      ch,
      ctx.pupil,
    ]),
  );
  const gap = await send(ctx, ch, ctx.teacher, 'while away');
  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = NULL WHERE channel_id = $1 AND user_id = $2', [
      ch,
      ctx.pupil,
    ]),
  );
  await refused(
    mark(ctx, ch, ctx.pupil, 'last_delivered_message_id', gap),
    'chat_seat_watermark_delivered',
  );

  // Another school's message is the foreign key's to refuse.
  const away = await school();
  const theirs = await group(away);
  const foreign = await send(away, theirs, away.teacher);
  await refused(
    mark(ctx, ch, ctx.pupil, 'last_delivered_message_id', foreign),
    'chat_channel_member_last_delivered_same_tenant',
  );
});

// ---------------------------------------------------------------- the ticks

test('the ticks count the people a message was for: not its author, not observers, not ended seats', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const sent = await send(ctx, ch, ctx.teacher);

  assert.deepEqual(await receipt(ctx, sent), { recipients: 2, delivered: 0, read: 0 });

  // The observing mother reading it changes nobody's ticks.
  await mark(ctx, ch, ctx.parent, 'last_read_message_id', sent);
  assert.deepEqual(await receipt(ctx, sent), { recipients: 2, delivered: 0, read: 0 });

  await mark(ctx, ch, ctx.pupil, 'last_delivered_message_id', sent);
  await mark(ctx, ch, ctx.pupil2, 'last_read_message_id', sent);
  assert.deepEqual(await receipt(ctx, sent), { recipients: 2, delivered: 2, read: 1 });

  // Aarav leaves: he is no longer waiting for anything.
  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      ch,
      ctx.pupil,
    ]),
  );
  assert.deepEqual(await receipt(ctx, sent), { recipients: 1, delivered: 1, read: 1 });

  // Another school asking about this message is told about nobody.
  const away = await school();
  assert.deepEqual(
    await step(away, async () => {
      const { rows } = await app.query('SELECT * FROM chat_message_receipt($1, $2)', [
        ctx.tenant,
        sent,
      ]);
      return rows[0];
    }),
    { recipients: 0, delivered: 0, read: 0 },
  );
});

// ------------------------------------------------------------ the change order

test('every write stamps its position, a withdrawal moves the message forward, and nobody chooses it', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const first = await send(ctx, ch, ctx.teacher, 'first');
  const second = await send(ctx, ch, ctx.teacher, 'second');

  const position = async (id) =>
    (
      await db.query(
        'SELECT change_xid::text AS x, change_seq::text AS s FROM chat_message WHERE id = $1',
        [id],
      )
    ).rows[0];
  const before1 = await position(first);
  const before2 = await position(second);
  assert.ok(BigInt(before2.x) > BigInt(before1.x));

  await step(ctx, () =>
    app.query(
      `UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2, deleted_reason = 'Wrong'
        WHERE id = $1`,
      [first, ctx.teacher],
    ),
  );
  const after1 = await position(first);
  assert.ok(BigInt(after1.x) > BigInt(before2.x), 'the withdrawal is newer than the second send');
  assert.ok(BigInt(after1.s) > BigInt(before2.s));

  // A caller naming its own position is overruled.
  const forged = await step(ctx, async () => {
    const { rows } = await app.query(
      `INSERT INTO chat_message
         (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key,
          change_xid, change_seq)
       VALUES ($1, $2, $3, 'Someone', 'x', now(), $4, '1'::xid8, 1)
       RETURNING change_xid::text AS x, change_seq::text AS s`,
      [ctx.tenant, ch, ctx.teacher, randomUUID()],
    );
    return rows[0];
  });
  assert.notEqual(forged.x, '1');
  assert.notEqual(forged.s, '1');
});

test('the horizon stays at or below a transaction that is still writing', async () => {
  const ctx = await school();
  const ch = await group(ctx);

  const slow = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
  await slow.connect();
  try {
    await slow.query('BEGIN');
    await slow.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    const { rows } = await slow.query(
      `INSERT INTO chat_message
         (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
       VALUES ($1, $2, $3, 'Someone', 'slow', now(), $4) RETURNING change_xid::text AS x`,
      [ctx.tenant, ch, ctx.teacher, randomUUID()],
    );
    const slowXid = BigInt(rows[0].x);

    const horizon = await step(ctx, async () => {
      const { rows: h } = await app.query('SELECT chat_change_horizon()::text AS h');
      return BigInt(h[0].h);
    });
    assert.ok(horizon <= slowXid, 'nothing at or past the open write is handed out');
  } finally {
    await slow.query('ROLLBACK');
    await slow.end();
  }
});

// --------------------------------------------------------- seats, out loud

test('a seat beginning or ending is notified at commit, and never for a rollback', async () => {
  const ctx = await school();
  const ch = await group(ctx);

  const listener = new pg.Client({ connectionString: urlFor(dbName, 'campus_os_app') });
  await listener.connect();
  const heard = [];
  listener.on('notification', (m) => heard.push(JSON.parse(m.payload)));
  await listener.query('LISTEN chat_seat');
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

  try {
    // Rolled back: nothing.
    await app.query('BEGIN');
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenant]);
    await app.query(
      'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
      [ch, ctx.pupil],
    );
    await app.query('ROLLBACK');
    await settle();
    assert.deepEqual(heard, []);

    await step(ctx, () =>
      app.query(
        'UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2',
        [ch, ctx.pupil],
      ),
    );
    // A watermark moving is not a seat changing.
    const sent = await send(ctx, ch, ctx.teacher);
    await mark(ctx, ch, ctx.pupil2, 'last_read_message_id', sent);
    await step(ctx, () =>
      app.query(
        'UPDATE chat_channel_member SET left_at = NULL WHERE channel_id = $1 AND user_id = $2',
        [ch, ctx.pupil],
      ),
    );
    await settle();

    assert.deepEqual(heard, [
      { t: ctx.tenant, c: ch, u: ctx.pupil, s: 'ended' },
      { t: ctx.tenant, c: ch, u: ctx.pupil, s: 'seated' },
    ]);
    assert.equal(JSON.stringify(heard).includes('Hello'), false, 'never a body');
  } finally {
    await listener.end();
  }
});

// ------------------------------------------------------ an existing database

test('a database with chat in it is filled in: delivered from read, every message stamped', async () => {
  await migrate({ databaseUrl: urlFor(oldName), dir: before });
  const old = new pg.Client({ connectionString: urlFor(oldName) });
  await old.connect();
  try {
    const ctx = await school(old);
    const ch = (
      await old.query(
        `INSERT INTO chat_channel (tenant_id, branch_id, kind, name, moderator_user_id, status)
         VALUES ($1, $2, 'group', 'Old', $3, 'open') RETURNING id`,
        [ctx.tenant, ctx.branch, ctx.teacher],
      )
    ).rows[0].id;
    await old.query('BEGIN');
    for (const [user, party, role, child] of [
      [ctx.teacher, 'staff', 'moderator', null],
      [ctx.pupil, 'student', 'member', ctx.aarav],
    ]) {
      await old.query(
        `INSERT INTO chat_channel_member
           (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
         VALUES ($1, $2, 'group', $3, $4, $5, $6)`,
        [ctx.tenant, ch, user, party, role, child],
      );
    }
    await old.query('COMMIT');
    const message = (
      await old.query(
        `INSERT INTO chat_message
           (tenant_id, channel_id, author_user_id, author_label, body, client_ts, idempotency_key)
         VALUES ($1, $2, $3, 'teacher', 'From before', now(), $4) RETURNING id`,
        [ctx.tenant, ch, ctx.teacher, randomUUID()],
      )
    ).rows[0].id;
    await old.query(
      'UPDATE chat_channel_member SET last_read_message_id = $3 WHERE channel_id = $1 AND user_id = $2',
      [ch, ctx.pupil, message],
    );

    await old.end();
    await migrate({ databaseUrl: urlFor(oldName), dir: MIGRATIONS });

    const after = new pg.Client({ connectionString: urlFor(oldName) });
    await after.connect();
    try {
      const { rows: seat } = await after.query(
        'SELECT last_delivered_message_id FROM chat_channel_member WHERE channel_id = $1 AND user_id = $2',
        [ch, ctx.pupil],
      );
      assert.equal(seat[0].last_delivered_message_id, message);
      const { rows: stamped } = await after.query(
        'SELECT change_xid IS NOT NULL AS x, change_seq IS NOT NULL AS s FROM chat_message WHERE id = $1',
        [message],
      );
      assert.deepEqual(stamped[0], { x: true, s: true });
      const { rows: forced } = await after.query(
        "SELECT relforcerowsecurity FROM pg_class WHERE relname = 'chat_channel_member'",
      );
      assert.equal(forced[0].relforcerowsecurity, true, 'FORCE is back on');
    } finally {
      await after.end();
    }
  } finally {
    await old.end().catch(() => undefined);
  }
});
