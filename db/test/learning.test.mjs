import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The LMS: the library, the courses, the progress and the transcript.
 *
 * What is asserted here is what the database REFUSES, and three claims in
 * particular.
 *
 * **An approval is a human's.** Auto-notes written by a model cannot become
 * approved content without an app_user to answer for it, and unapproved content
 * cannot be put in front of a class at all. That is "AI proposes, a human
 * commits" reduced to two constraints, and if either stops holding the
 * administrator's approval queue becomes a screen describing content already in
 * use.
 *
 * **A phone on a bad connection cannot lose a child's progress.** Replays and
 * out-of-order packets are the normal case for this table, so every test about
 * them asserts that the late packet was absorbed rather than that it raised.
 *
 * **Network visibility is earned twice.** The handoff's open question is
 * encoded as two review gates with CHECKs between them, and the tests below
 * walk the only path through them.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_lrn_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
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
 * A school with a campus, a class, a section, a child, a teacher and an
 * administrator. Everything in this module hangs off one of those.
 */
async function school() {
  n += 1;
  const stamp = `${n}-${Date.now().toString(36)}`;

  const t = await db.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `lrn-${stamp}`,
  ]);
  const tenant = t.rows[0].id;

  // branch_code_shape wants upper case, digits and hyphens, 16 at most.
  const code = `L${n}-${Date.now().toString(36).toUpperCase()}`.slice(0, 16);
  const b = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
    [tenant, code],
  );
  const branch = b.rows[0].id;

  const c = await db.query(
    `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
     VALUES ($1, $2, 'Grade 10', '2026-27', 10) RETURNING id`,
    [tenant, branch],
  );
  const classId = c.rows[0].id;

  const sec = await db.query(
    `INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'C') RETURNING id`,
    [tenant, classId],
  );

  const s = await db.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, $3, 'Rohan Verma', $4) RETURNING id`,
    [tenant, branch, `A-${stamp}`, sec.rows[0].id],
  );

  const teacher = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenant, 'Ms. Bhatia', `bhatia-${stamp}@example.com`],
  );
  const admin = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenant, 'Head', `head-${stamp}@example.com`],
  );

  return {
    tenant,
    branch,
    classId,
    section: sec.rows[0].id,
    student: s.rows[0].id,
    teacher: teacher.rows[0].id,
    admin: admin.rows[0].id,
    stamp,
  };
}

/** A library item. Approved by default, because most tests need usable content. */
async function content(ctx, overrides = {}) {
  const o = {
    kind: 'video',
    title: `Quadratic equations ${randomUUID().slice(0, 8)}`,
    duration_seconds: 840,
    origin: 'staff',
    approved: true,
    visibility: 'school',
    ...overrides,
  };

  const { rows } = await db.query(
    `INSERT INTO content_item
       (tenant_id, branch_id, class_id, kind, title, duration_seconds, origin,
        author_user_id, visibility, school_review_state, school_reviewed_by,
        school_reviewed_at, media_key, media_content_type)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
             $10, $11, $12, $13, $14)
     RETURNING id`,
    [
      ctx.tenant,
      ctx.branch,
      ctx.classId,
      o.kind,
      o.title,
      o.duration_seconds,
      o.origin,
      ctx.teacher,
      o.visibility,
      o.approved ? 'approved' : 'pending',
      o.approved ? ctx.admin : null,
      o.approved ? new Date() : null,
      o.kind === 'video' ? `${ctx.tenant}/lms/${randomUUID()}.mp4` : null,
      o.kind === 'video' ? 'video/mp4' : null,
    ],
  );
  return rows[0].id;
}

async function course(ctx, status = 'published') {
  const { rows } = await db.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year,
                         owner_user_id, status, published_at)
     VALUES ($1, $2, $3, $4, '2026-27', $5, $6, $7) RETURNING id`,
    [
      ctx.tenant,
      ctx.branch,
      ctx.classId,
      `Quadratics ${randomUUID().slice(0, 8)}`,
      ctx.teacher,
      status,
      status === 'draft' ? null : new Date(),
    ],
  );
  return rows[0].id;
}

/** Writes a progress packet the way an offline device would. */
function progress(ctx, contentId, fields = {}) {
  const o = { furthest_position_ms: 0, watched_ms: 0, ...fields };
  return db.query(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, furthest_position_ms, watched_ms,
        completed_at, score_percent, attempts, last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (tenant_id, student_id, content_item_id) DO UPDATE SET
       furthest_position_ms = excluded.furthest_position_ms,
       watched_ms           = excluded.watched_ms,
       completed_at         = excluded.completed_at,
       score_percent        = excluded.score_percent,
       attempts             = excluded.attempts,
       last_client_ts       = excluded.last_client_ts,
       last_idempotency_key = excluded.last_idempotency_key
     RETURNING furthest_position_ms, watched_ms, completed_at, score_percent, attempts`,
    [
      ctx.tenant,
      ctx.student,
      contentId,
      o.furthest_position_ms,
      o.watched_ms,
      o.completed_at ?? null,
      o.score_percent ?? null,
      o.attempts ?? 0,
      o.last_client_ts ?? new Date(),
      o.key ?? randomUUID(),
    ],
  );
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
 * Runs `fn` as the application role, scoped to one tenant.
 *
 * Inside a transaction, because set_config(..., true) is SET LOCAL: outside one
 * it lasts for a single statement, and a cross-tenant test run that way passes
 * for the wrong reason - the SELECT sees nothing because it had no tenant at
 * all, not because the policy excluded the row.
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

// ------------------------------------------------------------- the happy path

test('a lesson, a course, an enrolment and a child who finishes it', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  const checkpoint = await content(ctx, { kind: 'checkpoint', duration_seconds: null });
  const courseId = await course(ctx);

  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1), ($1, $2, $4, 2)`,
    [ctx.tenant, courseId, lesson, checkpoint],
  );
  await db.query(
    `UPDATE course_item SET locked_until_previous_complete = true
      WHERE course_id = $1 AND position = 2`,
    [courseId],
  );

  const enrolment = await db.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id, enrolled_by_user_id)
     VALUES ($1, $2, $3, $4) RETURNING id, status, source`,
    [ctx.tenant, courseId, ctx.student, ctx.teacher],
  );
  assert.equal(enrolment.rows[0].status, 'active');
  assert.equal(enrolment.rows[0].source, 'section');

  // Watches the lesson through, then sits the checkpoint.
  await progress(ctx, lesson, {
    furthest_position_ms: 840_000,
    watched_ms: 905_000,
    completed_at: new Date(),
  });
  await progress(ctx, checkpoint, {
    completed_at: new Date(),
    score_percent: 67,
    attempts: 1,
  });

  await db.query(
    `UPDATE course_enrolment SET status = 'completed', completed_at = now() WHERE id = $1`,
    [enrolment.rows[0].id],
  );

  // The question the teacher's screen asks: every required item, done.
  const { rows } = await db.query(
    `SELECT count(*)::int AS required,
            count(p.completed_at)::int AS done
       FROM course_item ci
       LEFT JOIN content_progress p
              ON p.content_item_id = ci.content_item_id AND p.student_id = $2
      WHERE ci.course_id = $1 AND ci.is_required`,
    [courseId, ctx.student],
  );
  assert.deepEqual(rows[0], { required: 2, done: 2 });
});

test('a transcript is searchable by the word a child types', async () => {
  const ctx = await school();
  const lesson = await content(ctx);

  await db.query(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, speaker, body, source, confidence)
     VALUES
       ($1, $2, 262000, 268000, 'Ms. Bhatia',
        'The discriminant is b squared minus 4ac', 'asr', 0.94),
       ($1, $2, 358000, 366000, 'Ms. Bhatia',
        'If the discriminant is negative there are no real roots', 'asr', 0.91),
       ($1, $2, 492000, 500000, 'Ms. Bhatia',
        'Let us do a word problem about a garden', 'asr', 0.88)`,
    [ctx.tenant, lesson],
  );

  const { rows } = await db.query(
    `SELECT starts_at_ms FROM content_transcript_cue
      WHERE content_item_id = $1 AND search @@ to_tsquery('simple', 'discriminant')
      ORDER BY starts_at_ms`,
    [lesson],
  );
  assert.deepEqual(
    rows.map((r) => r.starts_at_ms),
    [262000, 358000],
  );
});

// ---------------------------------------------------- AI proposes, a human commits

test('a model cannot approve its own notes', async () => {
  /*
   * The constraint that carries the non-negotiable. The auto-notes the
   * prototype tags "AI notes" arrive at 'pending' and stay there; nothing in
   * the database will let the row read 'approved' without an app_user to answer
   * for it, whatever the handler believes it is doing.
   */
  const ctx = await school();
  const notes = await content(ctx, { kind: 'notes', duration_seconds: null, origin: 'ai', approved: false });

  await rejects(
    `UPDATE content_item
        SET school_review_state = 'approved', school_reviewed_at = now()
      WHERE id = $1`,
    [notes],
    'content_item_approval_names_a_human',
  );

  // With a named reviewer it goes through, so the check above is not vacuous.
  await db.query(
    `UPDATE content_item
        SET school_review_state = 'approved', school_reviewed_at = now(), school_reviewed_by = $2
      WHERE id = $1`,
    [notes, ctx.admin],
  );
  const { rows } = await db.query('SELECT school_review_state FROM content_item WHERE id = $1', [
    notes,
  ]);
  assert.equal(rows[0].school_review_state, 'approved');
});

test('unapproved content cannot be put in front of a class', async () => {
  // Without this the approval queue is a screen describing content already in
  // use: nothing would stop the model's unreviewed notes going into a playlist
  // forty children are enrolled in.
  const ctx = await school();
  const unreviewed = await content(ctx, { approved: false });
  const courseId = await course(ctx);

  await assert.rejects(
    db.query(
      `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
       VALUES ($1, $2, $3, 1)`,
      [ctx.tenant, courseId, unreviewed],
    ),
    /cannot be put in a course/,
  );

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM course_item WHERE course_id = $1',
    [courseId],
  );
  assert.equal(rows[0].c, 0, 'the refused insert left a row behind anyway');
});

test('a rejection has to say why', async () => {
  const ctx = await school();
  const item = await content(ctx, { approved: false });
  await rejects(
    `UPDATE content_item
        SET school_review_state = 'rejected', school_reviewed_at = now(), school_reviewed_by = $2
      WHERE id = $1`,
    [item, ctx.admin],
    'content_item_rejection_has_a_reason',
  );
});

test('a review state and a review time cannot disagree', async () => {
  const ctx = await school();
  const item = await content(ctx, { approved: false });
  // 'pending' means nobody has looked, so a timestamp on it is a review that
  // did not happen.
  await rejects(
    'UPDATE content_item SET school_reviewed_at = now() WHERE id = $1',
    [item],
    'content_item_review_has_a_time',
  );
});

// ------------------------------------------------------- the two network gates

test('a school cannot push to the network what it has not approved itself', async () => {
  const ctx = await school();
  const item = await content(ctx, { approved: false });
  await rejects(
    `UPDATE content_item SET network_review_state = 'pending' WHERE id = $1`,
    [item],
    'content_item_network_needs_school_approval',
  );
});

test('network visibility cannot be set without both gates passed', async () => {
  const ctx = await school();
  const item = await content(ctx); // school-approved, never submitted to us

  await rejects(
    `UPDATE content_item SET visibility = 'network' WHERE id = $1`,
    [item],
    'content_item_network_visibility_is_earned',
  );

  // Submitted, and still not visible: our moderation has not run.
  await db.query(`UPDATE content_item SET network_review_state = 'pending' WHERE id = $1`, [item]);
  await rejects(
    `UPDATE content_item SET visibility = 'network' WHERE id = $1`,
    [item],
    'content_item_network_visibility_is_earned',
  );

  // Both gates, and only then.
  await db.query(
    `UPDATE content_item SET network_review_state = 'approved', visibility = 'network'
      WHERE id = $1`,
    [item],
  );
  const { rows } = await db.query('SELECT visibility FROM content_item WHERE id = $1', [item]);
  assert.equal(rows[0].visibility, 'network');
});

test('content published to the network is still invisible to another school', async () => {
  /*
   * The floor, and the thing the migration deliberately did NOT weaken to serve
   * the prototype's Network tab. The handoff still lists cross-school
   * moderation as an open question, so marking a row approved-for-network
   * records an intention and grants no cross-tenant read.
   */
  const mine = await school();
  const theirs = await school();
  const item = await content(theirs);
  await db.query(
    `UPDATE content_item
        SET network_review_state = 'approved', visibility = 'network' WHERE id = $1`,
    [item],
  );

  const rows = await asTenant(mine.tenant, async () => {
    const r = await app.query('SELECT id FROM content_item WHERE id = $1', [item]);
    return r.rows;
  });
  assert.equal(rows.length, 0, 'another school read a network row directly');
});

// ------------------------------------------------------------- the library shape

test('only timed media carries a duration, in both directions', async () => {
  const ctx = await school();

  // A page of notes with a length in seconds is a number some report will
  // eventually average.
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, duration_seconds)
     VALUES ($1, $2, 'notes', 'Polity summary', 540)`,
    [ctx.tenant, ctx.branch],
    'content_item_duration_is_for_timed_media',
  );

  // And a video without one has no progress bar to draw and nothing for the
  // transcript to be checked against.
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title)
     VALUES ($1, $2, 'video', 'Chemical reactions walkthrough')`,
    [ctx.tenant, ctx.branch],
    'content_item_duration_is_for_timed_media',
  );
});

test('a media key without a content type cannot be served', async () => {
  const ctx = await school();
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, duration_seconds, media_key)
     VALUES ($1, $2, 'video', 'Orphan key', 600, 'x/y.mp4')`,
    [ctx.tenant, ctx.branch],
    'content_item_media_complete',
  );
});

test('a kind, an origin and a visibility outside the known sets are refused', async () => {
  const ctx = await school();
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title) VALUES ($1, $2, 'scorm', 'X')`,
    [ctx.tenant, ctx.branch],
    'content_item_kind_known',
  );
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin)
     VALUES ($1, $2, 'notes', 'X', 'scraped')`,
    [ctx.tenant, ctx.branch],
    'content_item_origin_known',
  );
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, visibility)
     VALUES ($1, $2, 'notes', 'X', 'public')`,
    [ctx.tenant, ctx.branch],
    'content_item_visibility_known',
  );
});

test('a language tag has to be a language tag', async () => {
  const ctx = await school();
  // "English + Hindi at launch, with the string layer ready for regional
  // languages" is only true if the column holds tags a string layer can read.
  await rejects(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, language)
     VALUES ($1, $2, 'notes', 'X', 'Hindi')`,
    [ctx.tenant, ctx.branch],
    'content_item_language_shape',
  );

  const { rows } = await db.query(
    `INSERT INTO content_item (tenant_id, branch_id, kind, title, language)
     VALUES ($1, $2, 'notes', 'X', 'hi-in') RETURNING language`,
    [ctx.tenant, ctx.branch],
  );
  assert.equal(rows[0].language, 'hi-in');
});

// --------------------------------------------------------------- the transcript

test('a cue cannot run past the end of the film', async () => {
  // A caption at 14:30 of a fourteen-minute lesson is a misaligned transcript,
  // and the symptom is a search hit that seeks to a point that does not exist.
  const ctx = await school();
  const lesson = await content(ctx, { duration_seconds: 840 });

  await assert.rejects(
    db.query(
      `INSERT INTO content_transcript_cue
         (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source, confidence)
       VALUES ($1, $2, 838000, 870000, 'past the end', 'asr', 0.9)`,
      [ctx.tenant, lesson],
    ),
    /past the end of a 840s media file/,
  );
});

test('a page of notes cannot have a transcript at all', async () => {
  const ctx = await school();
  const notes = await content(ctx, { kind: 'notes', duration_seconds: null });

  await assert.rejects(
    db.query(
      `INSERT INTO content_transcript_cue
         (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
       VALUES ($1, $2, 0, 1000, 'spoken words', 'human')`,
      [ctx.tenant, notes],
    ),
    /has no timeline to put a transcript cue on/,
  );
});

test('a recognition job replayed does not double the transcript', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  const cue = `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source, confidence)
     VALUES ($1, $2, 262000, 268000, 'The discriminant', 'asr', 0.9)`;

  await db.query(cue, [ctx.tenant, lesson]);
  // A job retried because nobody saw its reply would otherwise show every hit
  // twice, with no way to tell which was which.
  await rejects(cue, [ctx.tenant, lesson], 'content_transcript_cue_one_per_timecode');
});

test('a zero-length or backwards cue is refused', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await rejects(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 10000, 10000, 'nothing', 'human')`,
    [ctx.tenant, lesson],
    'content_transcript_cue_ordered',
  );
});

test('a machine cue has to say how sure it is, and a human one need not', async () => {
  const ctx = await school();
  const lesson = await content(ctx);

  await rejects(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 1000, 2000, 'guessed', 'asr')`,
    [ctx.tenant, lesson],
    'content_transcript_cue_machine_says_how_sure',
  );

  await db.query(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 1000, 2000, 'typed by a person', 'human')`,
    [ctx.tenant, lesson],
  );

  await rejects(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source, confidence)
     VALUES ($1, $2, 3000, 4000, 'overconfident', 'asr', 1.4)`,
    [ctx.tenant, lesson],
    'content_transcript_cue_confidence_range',
  );
});

test('a transcript is replaceable, which is the decision this table made', async () => {
  /*
   * The opposite of certificate.number and audit_event, deliberately. A
   * transcript is a machine's reading of a sound file and the sound file is the
   * thing of record, so a better model or a teacher's correction must be able
   * to replace the text. Asserted because the grants say so and a later
   * tightening would break the regeneration path silently.
   */
  const ctx = await school();
  const lesson = await content(ctx);
  await db.query(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source, confidence)
     VALUES ($1, $2, 262000, 268000, 'the discriminate is b squared', 'asr', 0.62)`,
    [ctx.tenant, lesson],
  );

  await asTenant(ctx.tenant, async () => {
    const corrected = await app.query(
      `UPDATE content_transcript_cue
          SET body = 'the discriminant is b squared', source = 'human', confidence = NULL
        WHERE content_item_id = $1 RETURNING body`,
      [lesson],
    );
    assert.equal(corrected.rows[0].body, 'the discriminant is b squared');

    const cleared = await app.query(
      'DELETE FROM content_transcript_cue WHERE content_item_id = $1',
      [lesson],
    );
    assert.equal(cleared.rowCount, 1, 'a transcript has to be replaceable wholesale');
  });
});

// ------------------------------------------------------------------ the course

test('a draft has no publication date and a published course has one', async () => {
  const ctx = await school();
  await rejects(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year, status)
     VALUES ($1, $2, 'Half-published', '2026-27', 'published')`,
    [ctx.tenant, ctx.branch],
    'course_published_at_matches_status',
  );
  await rejects(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year, published_at)
     VALUES ($1, $2, 'Dated draft', '2026-27', now())`,
    [ctx.tenant, ctx.branch],
    'course_published_at_matches_status',
  );
});

test('two branch-wide courses cannot share a title in one year', async () => {
  // Both rows have class_id NULL. Under ordinary SQL semantics two NULLs are
  // distinct and the duplicate would be created, which is the one a teacher
  // finds by enrolling half a class in the wrong course.
  const ctx = await school();
  await db.query(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     VALUES ($1, $2, 'Remedial Maths', '2026-27')`,
    [ctx.tenant, ctx.branch],
  );
  await rejects(
    `INSERT INTO course (tenant_id, branch_id, title, academic_year)
     VALUES ($1, $2, 'Remedial Maths', '2026-27')`,
    [ctx.tenant, ctx.branch],
    'course_title_unique_per_class',
  );
});

test('the same lesson cannot sit twice in one playlist', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  const courseId = await course(ctx);
  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [ctx.tenant, courseId, lesson],
  );
  await rejects(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 2)`,
    [ctx.tenant, courseId, lesson],
    'course_item_content_once',
  );
});

test('a playlist can be reordered without shuffling through impossible positions', async () => {
  /*
   * The reason course_item_position_once is DEFERRABLE. Dragging item three
   * above item one renumbers a run of rows and every intermediate state
   * collides; immediate checking forces the caller into negative positions or
   * position + 1000, which is the workaround that ships and stays.
   */
  const ctx = await school();
  const a = await content(ctx);
  const b = await content(ctx);
  const c = await content(ctx);
  const courseId = await course(ctx);
  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1), ($1, $2, $4, 2), ($1, $2, $5, 3)`,
    [ctx.tenant, courseId, a, b, c],
  );

  // Immediate by default: a collision inside one statement is still refused.
  await rejects(
    'UPDATE course_item SET position = 1 WHERE course_id = $1 AND position = 3',
    [courseId],
    'course_item_position_once',
  );

  await db.query('BEGIN');
  await db.query('SET CONSTRAINTS course_item_position_once DEFERRED');
  await db.query(
    `UPDATE course_item SET position = CASE position WHEN 3 THEN 1 WHEN 1 THEN 2 WHEN 2 THEN 3 END
      WHERE course_id = $1`,
    [courseId],
  );
  await db.query('COMMIT');

  const { rows } = await db.query(
    'SELECT content_item_id FROM course_item WHERE course_id = $1 ORDER BY position',
    [courseId],
  );
  assert.deepEqual(
    rows.map((r) => r.content_item_id),
    [c, a, b],
  );
});

test('content a course depends on cannot be deleted out from under it', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  const courseId = await course(ctx);
  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [ctx.tenant, courseId, lesson],
  );
  await rejects('DELETE FROM content_item WHERE id = $1', [lesson], 'course_item_content_fk');
});

test('content a child has worked through cannot be deleted either', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await progress(ctx, lesson, { furthest_position_ms: 1000, watched_ms: 1000 });
  // "Low LMS engagement" is a flag a teacher acts on. A module that can delete
  // the rows behind it can change what it said last week.
  await rejects('DELETE FROM content_item WHERE id = $1', [lesson], 'content_progress_content_fk');
});

// --------------------------------------------------------------- the enrolment

test('a child is enrolled in a course once, however many times the button is pressed', async () => {
  const ctx = await school();
  const courseId = await course(ctx);
  const sql = `INSERT INTO course_enrolment (tenant_id, course_id, student_id)
               VALUES ($1, $2, $3)`;
  await db.query(sql, [ctx.tenant, courseId, ctx.student]);
  await rejects(sql, [ctx.tenant, courseId, ctx.student], 'course_enrolment_one_per_student');
});

test('an enrolment cannot be both finished and withdrawn', async () => {
  const ctx = await school();
  const courseId = await course(ctx);
  const e = await db.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id)
     VALUES ($1, $2, $3) RETURNING id`,
    [ctx.tenant, courseId, ctx.student],
  );

  // A completion date on a withdrawn enrolment reads as a child who both
  // finished and did not.
  await rejects(
    `UPDATE course_enrolment SET status = 'withdrawn', completed_at = now() WHERE id = $1`,
    [e.rows[0].id],
    'course_enrolment_completed_has_a_date',
  );
  // And completed without a date is the same disagreement the other way.
  await rejects(
    `UPDATE course_enrolment SET status = 'completed' WHERE id = $1`,
    [e.rows[0].id],
    'course_enrolment_completed_has_a_date',
  );
});

test('an enrolment cannot be completed before it started', async () => {
  const ctx = await school();
  const courseId = await course(ctx);
  await rejects(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id, status, completed_at)
     VALUES ($1, $2, $3, 'completed', now() - interval '1 day')`,
    [ctx.tenant, courseId, ctx.student],
    'course_enrolment_completed_after_enrolled',
  );
});

test('an enrolment cannot be deleted, only withdrawn', async () => {
  const ctx = await school();
  const courseId = await course(ctx);
  await db.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id) VALUES ($1, $2, $3)`,
    [ctx.tenant, courseId, ctx.student],
  );
  await asTenant(ctx.tenant, async () => {
    await assert.rejects(
      app.query('DELETE FROM course_enrolment WHERE course_id = $1', [courseId]),
      /permission denied/,
    );
  });
});

// ---------------------------------------------------------------- the progress

test('a replayed packet is a no-op, not an error', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  const key = randomUUID();

  const first = await progress(ctx, lesson, {
    furthest_position_ms: 120_000,
    watched_ms: 120_000,
    key,
  });
  const again = await progress(ctx, lesson, {
    furthest_position_ms: 120_000,
    watched_ms: 120_000,
    key,
  });

  assert.deepEqual(again.rows[0], first.rows[0]);

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM content_progress WHERE content_item_id = $1',
    [lesson],
  );
  assert.equal(rows[0].c, 1, 'the natural key is what prevents the duplicate');
});

test('a packet that arrives late cannot rewind a child', async () => {
  /*
   * The normal case on a corridor wifi, and the reason this trigger clamps
   * where attendance_mark's equivalent raises: an exception here either stalls
   * the sync queue or teaches it to drop rows, and both lose data that
   * clamping keeps.
   */
  const ctx = await school();
  const lesson = await content(ctx);

  await progress(ctx, lesson, { furthest_position_ms: 540_000, watched_ms: 540_000 });
  const late = await progress(ctx, lesson, { furthest_position_ms: 180_000, watched_ms: 180_000 });

  assert.equal(late.rows[0].furthest_position_ms, '540000');
  assert.equal(late.rows[0].watched_ms, '540000');
});

test('finished stays finished, and the best attempt stands', async () => {
  const ctx = await school();
  const checkpoint = await content(ctx, { kind: 'checkpoint', duration_seconds: null });

  await progress(ctx, checkpoint, { completed_at: new Date(), score_percent: 67, attempts: 1 });
  // A stale packet from before the end of the lesson, built from a partial
  // payload: no completion, no score.
  const stale = await progress(ctx, checkpoint, { attempts: 1 });

  assert.notEqual(stale.rows[0].completed_at, null, 'a stale packet un-completed a lesson');
  assert.equal(stale.rows[0].score_percent, 67);

  // A worse retry does not overwrite a better score either.
  const worse = await progress(ctx, checkpoint, { score_percent: 33, attempts: 2 });
  assert.equal(worse.rows[0].score_percent, 67);
  assert.equal(worse.rows[0].attempts, 2, 'the attempt itself still counts');
});

test('a lesson finished on Saturday and synced on Monday is not a contradiction', async () => {
  /*
   * The case this whole module is built for, and the one that caught the first
   * version of content_progress_completed_after_opened. first_opened_at
   * defaults to the moment we heard about the row; completed_at comes from a
   * phone that was in a bag all weekend. The constraint is kept and the open
   * time moves back to meet the completion, because a lesson completed at a
   * time was opened no later than that.
   */
  const ctx = await school();
  const lesson = await content(ctx);
  const saturday = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  await progress(ctx, lesson, {
    furthest_position_ms: 840_000,
    watched_ms: 840_000,
    completed_at: saturday,
    last_client_ts: saturday,
  });

  const { rows } = await db.query(
    'SELECT first_opened_at, completed_at FROM content_progress WHERE content_item_id = $1',
    [lesson],
  );
  assert.deepEqual(rows[0].first_opened_at, rows[0].completed_at);
  assert.ok(rows[0].completed_at < new Date(Date.now() - 24 * 60 * 60 * 1000));
});

test('a position past the end of the film is clamped, not stored', async () => {
  const ctx = await school();
  const lesson = await content(ctx, { duration_seconds: 840 });
  // A seek bug or a re-encoded shorter file must not leave a child showing
  // 110% watched.
  const { rows } = await progress(ctx, lesson, {
    furthest_position_ms: 900_000,
    watched_ms: 900_000,
  });
  assert.equal(rows[0].furthest_position_ms, '840000');
  // watched_ms is NOT clamped: a child who rewatches the hard part three times
  // has spent that time, and that is the engagement number.
  assert.equal(rows[0].watched_ms, '900000');
});

test('a score with no attempt is a mark from an exam nobody sat', async () => {
  const ctx = await school();
  const checkpoint = await content(ctx, { kind: 'checkpoint', duration_seconds: null });
  await rejects(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, score_percent, attempts,
        last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, 80, 0, now(), 'k')`,
    [ctx.tenant, ctx.student, checkpoint],
    'content_progress_score_needs_an_attempt',
  );
});

test('a score outside 0-100 is refused', async () => {
  const ctx = await school();
  const checkpoint = await content(ctx, { kind: 'checkpoint', duration_seconds: null });
  await rejects(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, score_percent, attempts,
        last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, 120, 1, now(), 'k')`,
    [ctx.tenant, ctx.student, checkpoint],
    'content_progress_score_is_a_percentage',
  );
});

test('a device whose clock has run away is a bug worth seeing', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await rejects(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, now() + interval '400 days', 'k')`,
    [ctx.tenant, ctx.student, lesson],
    'content_progress_client_ts_plausible',
  );
});

test('a packet with no idempotency key is refused', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await rejects(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, now(), '   ')`,
    [ctx.tenant, ctx.student, lesson],
    'content_progress_idempotency_key_present',
  );
});

test('progress cannot be deleted', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await progress(ctx, lesson, { furthest_position_ms: 1000, watched_ms: 1000 });
  await asTenant(ctx.tenant, async () => {
    await assert.rejects(
      app.query('DELETE FROM content_progress WHERE content_item_id = $1', [lesson]),
      /permission denied/,
    );
  });
});

// ------------------------------------------------------------------ cross-tenant

test("a course cannot be built from another school's content", async () => {
  /*
   * The most damaging row that could exist in this module, and it is refused by
   * a foreign key rather than by anything anybody remembered to write. Row
   * level security is not involved.
   */
  const mine = await school();
  const theirs = await school();
  const theirLesson = await content(theirs);
  const courseId = await course(mine);

  await rejects(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [mine.tenant, courseId, theirLesson],
    'course_item_content_fk',
  );
});

test("a child cannot be enrolled in another school's course", async () => {
  const mine = await school();
  const theirs = await school();
  const theirCourse = await course(theirs);

  await rejects(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id) VALUES ($1, $2, $3)`,
    [mine.tenant, theirCourse, mine.student],
    'course_enrolment_course_fk',
  );
});

test("progress cannot be written against another school's child", async () => {
  const mine = await school();
  const theirs = await school();
  const lesson = await content(mine);

  await rejects(
    `INSERT INTO content_progress
       (tenant_id, student_id, content_item_id, last_client_ts, last_idempotency_key)
     VALUES ($1, $2, $3, now(), 'k')`,
    [mine.tenant, theirs.student, lesson],
    'content_progress_student_fk',
  );
});

test("a transcript cue cannot be attached to another school's lesson", async () => {
  const mine = await school();
  const theirs = await school();
  const theirLesson = await content(theirs);

  await rejects(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 0, 1000, 'theirs', 'human')`,
    [mine.tenant, theirLesson],
    'content_transcript_cue_item_fk',
  );
});

// -------------------------------------------------------------------------- RLS

test('a school sees its own library, courses, enrolments and progress', async () => {
  // The half that makes the next test mean something: without it, "sees none of
  // another school's" is satisfied by seeing nothing at all.
  const ctx = await school();
  const lesson = await content(ctx);
  const courseId = await course(ctx);
  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [ctx.tenant, courseId, lesson],
  );
  await db.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id) VALUES ($1, $2, $3)`,
    [ctx.tenant, courseId, ctx.student],
  );
  await progress(ctx, lesson, { furthest_position_ms: 1000, watched_ms: 1000 });
  await db.query(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 0, 1000, 'hello', 'human')`,
    [ctx.tenant, lesson],
  );

  await asTenant(ctx.tenant, async () => {
    for (const table of [
      'content_item',
      'content_transcript_cue',
      'course',
      'course_item',
      'course_enrolment',
      'content_progress',
    ]) {
      const { rows } = await app.query(`SELECT 1 FROM ${table}`);
      assert.ok(rows.length > 0, `a school cannot see its own ${table}`);
    }
  });
});

test('another school sees none of it, even naming the rows explicitly', async () => {
  const mine = await school();
  const theirs = await school();
  const lesson = await content(theirs);
  const courseId = await course(theirs);
  await db.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position)
     VALUES ($1, $2, $3, 1)`,
    [theirs.tenant, courseId, lesson],
  );
  await db.query(
    `INSERT INTO course_enrolment (tenant_id, course_id, student_id) VALUES ($1, $2, $3)`,
    [theirs.tenant, courseId, theirs.student],
  );
  await progress(theirs, lesson, { furthest_position_ms: 1000, watched_ms: 1000 });
  await db.query(
    `INSERT INTO content_transcript_cue
       (tenant_id, content_item_id, starts_at_ms, ends_at_ms, body, source)
     VALUES ($1, $2, 0, 1000, 'theirs', 'human')`,
    [theirs.tenant, lesson],
  );

  await asTenant(mine.tenant, async () => {
    for (const table of [
      'content_item',
      'content_transcript_cue',
      'course',
      'course_item',
      'course_enrolment',
      'content_progress',
    ]) {
      // Asked for by the other tenant's id, which is the read that must not
      // reveal anything: naming a school explicitly is not a key.
      const { rows } = await app.query(`SELECT 1 FROM ${table} WHERE tenant_id = $1`, [
        theirs.tenant,
      ]);
      assert.equal(rows.length, 0, `${table} leaked across tenants`);
    }
  });
});

test('no tenant means no rows, rather than every row', async () => {
  const ctx = await school();
  const lesson = await content(ctx);
  await progress(ctx, lesson, { furthest_position_ms: 1000, watched_ms: 1000 });

  // The case that happens by accident: a background job, a forgotten
  // middleware, a connection borrowed outside a request.
  const rows = await asTenant('', async () => {
    const r = await app.query('SELECT 1 FROM content_item UNION ALL SELECT 1 FROM content_progress');
    return r.rows;
  });
  assert.equal(rows.length, 0);
});

test("a row cannot be written stamped with another school's id", async () => {
  const mine = await school();
  const theirs = await school();

  await asTenant(mine.tenant, async () => {
    // Without WITH CHECK this would succeed: the row would be invisible to its
    // author and visible to the other school.
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO course (tenant_id, branch_id, title, academic_year)
           VALUES ($1, $2, 'Planted', '2026-27')`,
          [theirs.tenant, theirs.branch],
        ),
      /row-level security/i,
    );
  });
});

test('every table in this migration has row level security enabled and forced', async () => {
  // rls.test.mjs asserts this for the whole schema. Repeated here against the
  // six by name, so a failure says which table rather than only that one of
  // thirty is wrong.
  const { rows } = await db.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c
       JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public'
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname`,
    [
      [
        'content_item',
        'content_progress',
        'content_transcript_cue',
        'course',
        'course_enrolment',
        'course_item',
      ],
    ],
  );

  assert.equal(rows.length, 6, 'all six tables should exist');
  for (const row of rows) {
    assert.ok(row.relrowsecurity, `${row.relname} does not have row level security enabled`);
    assert.ok(row.relforcerowsecurity, `${row.relname} does not force row level security`);
    assert.ok(row.policies > 0, `${row.relname} has RLS enabled but no policy`);
  }
});

test('every table in this migration has its tenant-scoped key', async () => {
  // The target of the composite foreign keys above, and the reason a
  // cross-tenant reference cannot be written at all.
  const { rows } = await db.query(
    `SELECT conrelid::regclass::text AS table_name
       FROM pg_constraint
      WHERE contype = 'u'
        AND conname = ANY($1::text[])
      ORDER BY 1`,
    [
      [
        'content_item_tenant_scoped_key',
        'content_progress_tenant_scoped_key',
        'content_transcript_cue_tenant_scoped_key',
        'course_tenant_scoped_key',
        'course_enrolment_tenant_scoped_key',
        'course_item_tenant_scoped_key',
      ],
    ],
  );
  assert.equal(rows.length, 6, `missing a tenant_scoped_key: found ${rows.map((r) => r.table_name)}`);
});
