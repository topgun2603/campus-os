import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0073: homework, hand-ins and marks.
 *
 * Every write here goes in as the application role inside a tenant, so each
 * refusal is the database's own and not the API's: when a hand-in counts and
 * whether it was late, that a mark is out of the homework's marks, that a
 * file is attached once and only by its uploader, that the history cannot be
 * rewritten, and that another school sees none of it.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_homework_db_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;
let a;
let b;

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
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  a = await school('a');
  b = await school('b');
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** A school, as the owner: a campus, 8-A with a teacher, a pupil, a parent. */
async function school(tag) {
  const tenant = (
    await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [`hw-${tag}`])
  ).rows[0].id;
  const branch = (
    await db.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [tenant],
    )
  ).rows[0].id;
  const user = async (who) =>
    (
      await db.query(
        'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
        [tenant, who, `${who}@${tag}.example.com`],
      )
    ).rows[0].id;
  const teacher = await user('teacher');
  const pupil = await user('pupil');
  const parent = await user('parent');
  const klass = (
    await db.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [tenant, branch],
    )
  ).rows[0].id;
  const section = (
    await db.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, 'A', $3) RETURNING id`,
      [tenant, klass, teacher],
    )
  ).rows[0].id;
  const student = (
    await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
       VALUES ($1, $2, 'ADM-1', 'Asha', $3, $4) RETURNING id`,
      [tenant, branch, section, pupil],
    )
  ).rows[0].id;
  return { tenant, branch, teacher, pupil, parent, section, student };
}

/** Runs `fn` as the application inside one school, and rolls back. */
async function as(s, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    return await fn(app);
  } finally {
    await app.query('ROLLBACK');
  }
}

/** The same, committing. */
async function commit(s, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenant]);
    const out = await fn(app);
    await app.query('COMMIT');
    return out;
  } catch (error) {
    await app.query('ROLLBACK');
    throw error;
  }
}

async function homework(c, s, { dueAt, clientTs, maxMarks = 10 }) {
  const { rows } = await c.query(
    `INSERT INTO homework
       (tenant_id, branch_id, section_id, title, max_marks, accepts, due_at, set_by_user_id,
        client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Quadratics', $4, ARRAY['text','photo'], $5, $6, $7, $8)
     RETURNING id, created_at`,
    [s.tenant, s.branch, s.section, maxMarks, dueAt, s.teacher, clientTs, randomUUID()],
  );
  return rows[0];
}

async function submission(c, s, homeworkId) {
  const { rows } = await c.query(
    `INSERT INTO homework_submission (tenant_id, branch_id, homework_id, student_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [s.tenant, s.branch, homeworkId, s.student],
  );
  return rows[0].id;
}

async function handIn(c, s, submissionId, clientTs, attempt = 1) {
  const { rows } = await c.query(
    `INSERT INTO homework_hand_in
       (tenant_id, branch_id, submission_id, attempt, text, submitted_by_user_id, client_ts,
        submitted_at, late, idempotency_key)
     VALUES ($1, $2, $3, $4, 'answer', $5, $6, '2000-01-01', true, $7)
     RETURNING id, submitted_at, received_at, late`,
    [s.tenant, s.branch, submissionId, attempt, s.pupil, clientTs, randomUUID()],
  );
  return rows[0];
}

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const ahead = (ms) => new Date(Date.now() + ms).toISOString();
const HOUR = 3600_000;

async function file(c, s, uploader, kind = 'photo') {
  const { rows } = await c.query(
    `INSERT INTO homework_file
       (tenant_id, uploader_user_id, kind, content_type, byte_size, file_name, object_key,
        width, height)
     VALUES ($1, $2, $3, $4, 100, 'p.jpg', $5, $6, $6) RETURNING id`,
    [
      s.tenant,
      uploader,
      kind,
      kind === 'photo' ? 'image/jpeg' : 'application/pdf',
      `${s.tenant}/homework/${uploader}/${randomUUID()}`,
      kind === 'photo' ? 10 : null,
    ],
  );
  return rows[0].id;
}

test('late is the database’s word: the phone’s time, clamped, against the due time', async () => {
  await as(a, async (c) => {
    // Due in an hour; pressed a minute ago: on time, whatever the writer said.
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(2 * HOUR) });
    const sub = await submission(c, a, h.id);
    const onTime = await handIn(c, a, sub, ago(60_000));
    assert.equal(onTime.late, false);
    assert.ok(onTime.submitted_at.getTime() <= onTime.received_at.getTime());

    // A clock set back before the homework existed is pulled up to its setting.
    const h2 = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(2 * HOUR) });
    const back = await handIn(c, a, await submission(c, a, h2.id), '2020-01-01T00:00:00Z');
    assert.equal(back.submitted_at.getTime(), h2.created_at.getTime());

    // A clock set forward is pulled back to when it was heard: past the due
    // time it claimed to be, it is not.
    const h3 = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(2 * HOUR) });
    const forward = await handIn(c, a, await submission(c, a, h3.id), ahead(48 * HOUR));
    assert.equal(forward.submitted_at.getTime(), forward.received_at.getTime());
    assert.equal(forward.late, false);

    // Due an hour ago and pressed now: late.
    const h4 = await homework(c, a, { dueAt: ago(HOUR), clientTs: ago(3 * HOUR) });
    const late = await handIn(c, a, await submission(c, a, h4.id), ago(0));
    assert.equal(late.late, true);
  });
});

test('a mark is out of the homework’s marks, and unscored work has none', async () => {
  await as(a, async (c) => {
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR) });
    const sub = await submission(c, a, h.id);
    await c.query('SAVEPOINT s');
    await assert.rejects(
      c.query(
        `UPDATE homework_submission SET state = 'marked', marks = 11, marked_by_user_id = $2,
                marked_at = now() WHERE id = $1`,
        [sub, a.teacher],
      ),
      (e) => e.constraint === 'homework_marks_out_of',
    );
    await c.query('ROLLBACK TO SAVEPOINT s');
    await c.query(
      `UPDATE homework_submission SET state = 'marked', marks = 10, marked_by_user_id = $2,
              marked_at = now() WHERE id = $1`,
      [sub, a.teacher],
    );

    const unscored = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR), maxMarks: null });
    const sub2 = await submission(c, a, unscored.id);
    await c.query('SAVEPOINT t');
    await assert.rejects(
      c.query(
        `INSERT INTO homework_marking
           (tenant_id, branch_id, submission_id, attempt, action, marks, marked_by_user_id,
            client_ts, idempotency_key)
         VALUES ($1, $2, $3, 1, 'marked', 1, $4, now(), 'k')`,
        [a.tenant, a.branch, sub2, a.teacher],
      ),
      (e) => e.constraint === 'homework_marks_unscored',
    );
    await c.query('ROLLBACK TO SAVEPOINT t');
  });
});

test('each state carries what it means: a send-back has a note and no mark', async () => {
  await as(a, async (c) => {
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR) });
    const sub = await submission(c, a, h.id);
    for (const [sql, constraint] of [
      [
        `UPDATE homework_submission SET state = 'returned', marked_by_user_id = $2,
                marked_at = now() WHERE id = $1`,
        'homework_submission_state_shape',
      ],
      [
        `UPDATE homework_submission SET state = 'returned', marks = 3, feedback = 'redo',
                marked_by_user_id = $2, marked_at = now() WHERE id = $1`,
        'homework_submission_state_shape',
      ],
      [`UPDATE homework_submission SET marks = 3 WHERE id = $1 AND $2::uuid IS NOT NULL`,
        'homework_submission_state_shape'],
    ]) {
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(sql, [sub, a.teacher]), (e) => e.constraint === constraint, sql);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
  });
});

test('a file is attached once, by whoever uploaded it, and is never edited', async () => {
  await as(a, async (c) => {
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR) });
    const sub = await submission(c, a, h.id);
    const handed = await handIn(c, a, sub, ago(0));

    // Somebody else's upload cannot go into Asha's hand-in.
    const parents = await file(c, a, a.parent);
    await c.query('SAVEPOINT s');
    await assert.rejects(
      c.query(
        `UPDATE homework_file SET purpose = 'hand_in', hand_in_id = $2, branch_id = $3
          WHERE id = $1`,
        [parents, handed.id, a.branch],
      ),
      (e) => e.constraint === 'homework_file_uploader_hands_in',
    );
    await c.query('ROLLBACK TO SAVEPOINT s');

    const mine = await file(c, a, a.pupil);
    await c.query(
      `UPDATE homework_file SET purpose = 'hand_in', hand_in_id = $2, branch_id = $3
        WHERE id = $1`,
      [mine, handed.id, a.branch],
    );
    // And once attached, nothing about it moves.
    for (const sql of [
      `UPDATE homework_file SET purpose = 'attachment', hand_in_id = NULL WHERE id = $1`,
      `UPDATE homework_file SET file_name = 'other.jpg' WHERE id = $1`,
    ]) {
      await c.query('SAVEPOINT t');
      await assert.rejects(c.query(sql, [mine]), (e) => e.constraint === 'homework_file_attached_once');
      await c.query('ROLLBACK TO SAVEPOINT t');
    }

    // Homework carries only its setter's uploads.
    const pupils = await file(c, a, a.pupil, 'pdf');
    await c.query(
      `UPDATE homework_file SET purpose = 'attachment', branch_id = $2 WHERE id = $1`,
      [pupils, a.branch],
    );
    await c.query('SAVEPOINT u');
    await assert.rejects(
      c.query(
        `INSERT INTO homework_attachment (tenant_id, branch_id, homework_id, file_id, position)
         VALUES ($1, $2, $3, $4, 0)`,
        [a.tenant, a.branch, h.id, pupils],
      ),
      (e) => e.constraint === 'homework_attachment_is_setters',
    );
    await c.query('ROLLBACK TO SAVEPOINT u');
  });
});

test('a file is the size and type it says; an unattached one has no campus', async () => {
  await as(a, async (c) => {
    for (const [values, constraint] of [
      [['photo', 'application/pdf', 10, 10], 'homework_file_type_matches_kind'],
      [['pdf', 'text/html', null, null], 'homework_file_type_matches_kind'],
      [['photo', 'image/jpeg', null, null], 'homework_file_dimensions'],
    ]) {
      await c.query('SAVEPOINT s');
      await assert.rejects(
        c.query(
          `INSERT INTO homework_file
             (tenant_id, uploader_user_id, kind, content_type, byte_size, file_name, object_key,
              width, height)
           VALUES ($1, $2, $3, $4, 100, 'x', $5, $6, $7)`,
          [a.tenant, a.pupil, values[0], values[1], randomUUID(), values[2], values[3]],
        ),
        (e) => e.constraint === constraint,
      );
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
    await c.query('SAVEPOINT t');
    await assert.rejects(
      c.query(
        `INSERT INTO homework_file
           (tenant_id, uploader_user_id, kind, content_type, byte_size, file_name, object_key)
         VALUES ($1, $2, 'pdf', 'application/pdf', 30000000, 'big.pdf', $3)`,
        [a.tenant, a.pupil, randomUUID()],
      ),
      (e) => e.constraint === 'homework_file_size_allowed',
    );
    await c.query('ROLLBACK TO SAVEPOINT t');
    await assert.rejects(
      c.query(
        `INSERT INTO homework_file
           (tenant_id, branch_id, uploader_user_id, kind, content_type, byte_size, file_name,
            object_key)
         VALUES ($1, $2, $3, 'pdf', 'application/pdf', 10, 'a.pdf', $4)`,
        [a.tenant, a.branch, a.pupil, randomUUID()],
      ),
      (e) => e.constraint === 'homework_file_attached_whole',
    );
  });
});

test('the history is insert-only, and nothing here can be deleted', async () => {
  await as(a, async (c) => {
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR) });
    const sub = await submission(c, a, h.id);
    await handIn(c, a, sub, ago(0));
    for (const sql of [
      "UPDATE homework_hand_in SET text = 'rewritten'",
      'DELETE FROM homework_hand_in',
      'DELETE FROM homework_submission',
      'DELETE FROM homework',
      "UPDATE homework SET title = 'other'",
      'DELETE FROM homework_file',
    ]) {
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(sql), (e) => e.code === '42501', sql);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
  });
});

test('one key is one request: the same setting twice for a section is refused', async () => {
  await as(a, async (c) => {
    const key = randomUUID();
    const insert = () =>
      c.query(
        `INSERT INTO homework
           (tenant_id, branch_id, section_id, title, accepts, due_at, set_by_user_id, client_ts,
            idempotency_key)
         VALUES ($1, $2, $3, 'Once', ARRAY['text'], now() + interval '1 day', $4, now(), $5)`,
        [a.tenant, a.branch, a.section, a.teacher, key],
      );
    await insert();
    await c.query('SAVEPOINT s');
    await assert.rejects(insert(), (e) => e.constraint === 'homework_once_per_request');
    await c.query('ROLLBACK TO SAVEPOINT s');
  });
});

test('another school sees no homework, and cannot point at this school’s section', async () => {
  await commit(a, async (c) => {
    const h = await homework(c, a, { dueAt: ahead(HOUR), clientTs: ago(HOUR) });
    const sub = await submission(c, a, h.id);
    await handIn(c, a, sub, ago(0));
    await file(c, a, a.pupil);
  });

  await as(b, async (c) => {
    for (const table of [
      'homework',
      'homework_file',
      'homework_attachment',
      'homework_submission',
      'homework_hand_in',
      'homework_marking',
    ]) {
      const { rows } = await c.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
    // School b writing homework onto school a's section: no such section here.
    await assert.rejects(
      c.query(
        `INSERT INTO homework
           (tenant_id, branch_id, section_id, title, accepts, due_at, set_by_user_id, client_ts,
            idempotency_key)
         VALUES ($1, $2, $3, 'x', ARRAY['text'], now() + interval '1 day', $4, now(), 'k')`,
        [b.tenant, b.branch, a.section, b.teacher],
      ),
      (e) => e.code === '23503',
    );
  });
});
