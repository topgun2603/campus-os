import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0061: reactions, edits, pins and a person's own list - held by the database.
 *
 * Every claim goes in through the application role, scoped to a tenant, so a
 * refusal is the database's own and names its constraint. Each step commits
 * in a transaction of its own, so now() moves between them.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_conveniences_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const urlFor = (user) => {
  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  if (user) {
    url.username = user;
    url.password = 'ai_school_dev';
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
  await migrate({ databaseUrl: urlFor(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: urlFor() });
  await db.connect();
  app = new pg.Client({ connectionString: urlFor('ai_school_app') });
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

async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0].id;
  const tenant = await one('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `conv-${stamp}`,
  ]);
  const branch = await one(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, `C${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16)],
  );
  const users = {};
  for (const who of ['teacher', 'teacher2', 'parent', 'pupil', 'pupil2']) {
    users[who] = await one(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenant, who, `${who}-${stamp}@example.com`],
    );
  }
  for (const who of ['teacher', 'teacher2']) {
    await db.query(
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
  await db.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenant, aarav, users.parent],
  );
  return { tenant, branch, aarav, diya, ...users };
}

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

/** No grant at all: permission denied, not a constraint. */
async function denied(promise) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, '42501', `expected permission denied, got ${e.code} (${e.message})`);
    return true;
  });
}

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
      [ctx.teacher2, 'staff', 'member', null],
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

const react = (ctx, message, user, emoji) =>
  step(ctx, () =>
    app.query(
      `INSERT INTO chat_message_reaction (tenant_id, message_id, user_id, emoji)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, message_id, user_id)
       DO UPDATE SET emoji = excluded.emoji, removed_at = NULL`,
      [ctx.tenant, message, user, emoji],
    ),
  );

const edit = (ctx, message, user, body) =>
  step(ctx, () =>
    app.query(
      `INSERT INTO chat_message_edit (tenant_id, message_id, editor_user_id, body)
       VALUES ($1, $2, $3, $4)`,
      [ctx.tenant, message, user, body],
    ),
  );

const leave = (ctx, ch, user) =>
  step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      ch,
      user,
    ]),
  );

// ----------------------------------------------------------------- reactions

test('a reaction is one of six, one per person, from somebody who could write here', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const msg = await send(ctx, ch, ctx.teacher);

  await react(ctx, msg, ctx.pupil, 'heart');
  await react(ctx, msg, ctx.pupil, 'thanks');
  const { rows } = await db.query('SELECT emoji FROM chat_message_reaction WHERE message_id = $1', [msg]);
  assert.deepEqual(rows, [{ emoji: 'thanks' }]);

  await refused(react(ctx, msg, ctx.pupil2, 'skull'), 'chat_message_reaction_emoji_known');
  await refused(react(ctx, msg, ctx.parent, 'heart'), 'chat_writer_is_not_an_observer');

  await leave(ctx, ch, ctx.pupil2);
  await refused(react(ctx, msg, ctx.pupil2, 'heart'), 'chat_writer_has_a_live_seat');

  // Not in the conversation at all.
  const other = await group(ctx);
  const elsewhere = await send(ctx, other, ctx.teacher);
  await step(ctx, () =>
    app.query('UPDATE chat_channel_member SET left_at = now() WHERE channel_id = $1 AND user_id = $2', [
      other,
      ctx.pupil,
    ]),
  );
  await refused(react(ctx, elsewhere, ctx.pupil, 'heart'), 'chat_writer_has_a_live_seat');

  // Withdrawn.
  await step(ctx, () =>
    app.query(
      `UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2, deleted_reason = 'x'
        WHERE id = $1`,
      [msg, ctx.teacher],
    ),
  );
  await refused(react(ctx, msg, ctx.teacher2, 'heart'), 'chat_reaction_message_is_readable');

  // No DELETE: taking one back is a date.
  await denied(
    step(ctx, () => app.query('DELETE FROM chat_message_reaction WHERE message_id = $1', [msg])),
  );
  const { rows: still } = await db.query('SELECT count(*)::int AS n FROM chat_message_reaction WHERE message_id = $1', [
    msg,
  ]);
  assert.equal(still[0].n, 1);
});

test('another school cannot react to, or even see, a reaction here', async () => {
  const ctx = await school();
  const away = await school();
  const ch = await group(ctx);
  const msg = await send(ctx, ch, ctx.teacher);
  await react(ctx, msg, ctx.pupil, 'heart');

  const seen = await step(away, async () => {
    const { rows } = await app.query('SELECT count(*)::int AS n FROM chat_message_reaction');
    return rows[0].n;
  });
  assert.equal(seen, 0);

  await refused(
    step(away, () =>
      app.query(
        `INSERT INTO chat_message_reaction (tenant_id, message_id, user_id, emoji)
         VALUES ($1, $2, $3, 'heart')`,
        [away.tenant, msg, away.pupil],
      ),
    ),
    'chat_message_reaction_message_same_tenant',
  );
});

// ---------------------------------------------------------------------- edits

test('an edit is the author, inside the window, on a standing message; the original stays', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const msg = await send(ctx, ch, ctx.pupil, 'Original');

  await edit(ctx, msg, ctx.pupil, 'Fixed');
  const { rows } = await db.query('SELECT body, edited_body FROM chat_message WHERE id = $1', [msg]);
  assert.deepEqual(rows[0], { body: 'Original', edited_body: 'Fixed' });

  await refused(edit(ctx, msg, ctx.teacher, 'Moderated'), 'chat_edit_by_the_author');
  await refused(edit(ctx, msg, ctx.pupil, 'Fixed'), 'chat_edit_changes_something');

  // Nobody writes the shown text but an edit.
  await refused(
    step(ctx, () => app.query("UPDATE chat_message SET edited_body = 'Sneaky', edited_at = now() WHERE id = $1", [msg])),
    'chat_message_edit_is_recorded',
  );
  // And the original is still final.
  await refused(
    step(ctx, () => app.query("UPDATE chat_message SET body = 'Rewritten' WHERE id = $1", [msg])),
    'chat_message_is_final',
  );
  // An edit is never itself edited or removed.
  await denied(
    step(ctx, () => app.query("UPDATE chat_message_edit SET body = 'x' WHERE message_id = $1", [msg])),
  );
  await denied(step(ctx, () => app.query('DELETE FROM chat_message_edit WHERE message_id = $1', [msg])));
  const { rows: kept } = await db.query('SELECT body FROM chat_message_edit WHERE message_id = $1', [msg]);
  assert.deepEqual(kept, [{ body: 'Fixed' }]);

  // Out of the window.
  const old = await send(ctx, ch, ctx.pupil, 'Old');
  await db.query('ALTER TABLE chat_message DISABLE TRIGGER chat_message_is_final');
  try {
    await db.query(
      "UPDATE chat_message SET received_at = received_at - interval '16 minutes', client_ts = client_ts - interval '16 minutes' WHERE id = $1",
      [old],
    );
  } finally {
    await db.query('ALTER TABLE chat_message ENABLE TRIGGER chat_message_is_final');
  }
  await refused(edit(ctx, old, ctx.pupil, 'Late'), 'chat_edit_within_the_window');

  // An ended seat.
  const mine = await send(ctx, ch, ctx.pupil2, 'Mine');
  await leave(ctx, ch, ctx.pupil2);
  await refused(edit(ctx, mine, ctx.pupil2, 'Changed'), 'chat_writer_has_a_live_seat');

  // Withdrawn.
  await step(ctx, () =>
    app.query(
      `UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2, deleted_reason = 'x'
        WHERE id = $1`,
      [msg, ctx.pupil],
    ),
  );
  await refused(edit(ctx, msg, ctx.pupil, 'Again'), 'chat_edit_message_stands');
});

test('a reader is shown the version their seat read', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const msg = await send(ctx, ch, ctx.teacher, 'Friday');
  await edit(ctx, msg, ctx.teacher, 'Saturday');
  await leave(ctx, ch, ctx.pupil);
  await edit(ctx, msg, ctx.teacher, 'Sunday');

  const shown = (reader) =>
    step(ctx, async () => {
      const { rows } = await app.query('SELECT body FROM chat_message_shown($1, $2, $3, false)', [
        ctx.tenant,
        msg,
        reader,
      ]);
      return rows[0].body;
    });
  assert.equal(await shown(ctx.pupil), 'Saturday');
  assert.equal(await shown(ctx.pupil2), 'Sunday');
  assert.equal(await shown(ctx.teacher), 'Sunday');
});

// ----------------------------------------------------------------------- pins

test('a pin is a moderator on the register, on a standing message; withdrawing unpins', async () => {
  const ctx = await school();
  const ch = await group(ctx);
  const msg = await send(ctx, ch, ctx.teacher);
  const pin = (user) =>
    step(ctx, () =>
      app.query('UPDATE chat_message SET pinned_at = now(), pinned_by_user_id = $2 WHERE id = $1', [msg, user]),
    );

  await refused(pin(ctx.teacher2), 'chat_pin_by_a_moderator');
  await refused(pin(ctx.pupil), 'chat_pin_by_a_moderator');
  await pin(ctx.teacher);

  await step(ctx, () =>
    app.query(
      `UPDATE chat_message SET deleted_at = now(), deleted_by_user_id = $2, deleted_reason = 'x'
        WHERE id = $1`,
      [msg, ctx.teacher],
    ),
  );
  const { rows } = await db.query('SELECT pinned_at, pinned_by_user_id FROM chat_message WHERE id = $1', [msg]);
  assert.deepEqual(rows[0], { pinned_at: null, pinned_by_user_id: null });
  await refused(pin(ctx.teacher), 'chat_pin_message_stands');
});
