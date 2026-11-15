import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The classroom feeds (S3-MOB-13): timetable, published results, chat, the
 * library and lesson progress - and tombstone pruning, which must never let a
 * phone that slept past it keep a row that was deleted while it slept.
 *
 * Each feed is asked by somebody who should get a row and by somebody who
 * should not: another family, another school. The tests share one school and
 * run in order; each says what it changes.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_sync_feeds_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['principal', 'teacherA', 'teacherB', 'parent', 'otherParent'];

let owner;
let app;
let base;
const token = {};
const ids = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  await buildSchool(auth);
  await buildOtherSchool(auth);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('feeds-school', `${who.toLowerCase()}@feeds.example`);
  token.otherPrincipal = await signIn('feeds-other', 'principal@other.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const one = async (sql, params) => (await owner.query(sql, params)).rows[0]?.id;

async function call(method, path, who, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Until every write this test committed is below the feed's watermark (see sync-api.test.mjs). */
async function settle() {
  const { rows } = await owner.query('SELECT pg_current_xact_id()::text AS x');
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { rows: ok } = await owner.query(
      'SELECT pg_snapshot_xmin(pg_current_snapshot()) > $1::xid8 AS ok',
      [rows[0].x],
    );
    if (ok[0].ok) return;
    if (Date.now() > deadline) throw new Error('the watermark never passed this test’s writes');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const pull = (who, table, since, limit) => {
  const query = new URLSearchParams();
  if (since !== undefined) query.set('since', since);
  if (limit !== undefined) query.set('limit', String(limit));
  return call('GET', `/v1/sync/${table}?${query}`, who);
};

/** Every page from a cursor. */
async function drain(who, table, since, limit = 100) {
  const changes = [];
  let cursor = since;
  let reset = false;
  for (let i = 0; i < 50; i += 1) {
    const { status, body } = await pull(who, table, cursor, limit);
    assert.equal(status, 200, JSON.stringify(body));
    if (i === 0) reset = body.reset;
    changes.push(...body.changes);
    cursor = body.next;
    if (!body.hasMore) return { changes, cursor, reset };
  }
  throw new Error('the feed never ran dry');
}

/** What a phone holds after applying a run of pages: the client's half of the contract. */
function apply(held, { changes, reset }) {
  const next = reset ? new Map() : new Map(held);
  for (const change of changes) {
    if (change.op === 'upsert') next.set(change.id, change.row);
    else if (change.op === 'delete') next.delete(change.id);
    else if (change.op === 'evict') {
      for (const [id, row] of next) if (row.studentId === change.studentId) next.delete(id);
    }
  }
  return next;
}

const held = {};
async function sync(who, table) {
  const key = `${who}/${table}`;
  const state = held[key] ?? { rows: new Map(), cursor: undefined };
  const run = await drain(who, table, state.cursor);
  held[key] = { rows: apply(state.rows, run), cursor: run.cursor, run };
  return held[key];
}

async function buildSchool(auth) {
  const tenantId = await one(
    "INSERT INTO tenant (slug, name) VALUES ('feeds-school', 'Feeds School') RETURNING id",
  );
  ids.tenant = tenantId;
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  ids.branch = branchId;
  ids.otherBranch = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id",
    [tenantId],
  );

  for (const who of PEOPLE) {
    ids[who] = await one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, who, `${who.toLowerCase()}@feeds.example`],
    );
    await auth.setPassword(tenantId, ids[who], PASSWORD);
  }
  for (const who of ['principal', 'teacherA', 'teacherB']) {
    ids[`${who}Staff`] = await one(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01') RETURNING id`,
      [tenantId, branchId, who, ids[who]],
    );
  }

  ids.class = await one(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Grade 5', 5) RETURNING id",
    [tenantId, branchId, YEAR],
  );
  ids.secA = await one(
    "INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'A', $3) RETURNING id",
    [tenantId, ids.class, ids.teacherA],
  );
  ids.secB = await one(
    "INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'B', $3) RETURNING id",
    [tenantId, ids.class, ids.teacherB],
  );

  let n = 0;
  const student = async (name, sectionId) => {
    n += 1;
    return one(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, `ADM-${n}`, name, sectionId],
    );
  };
  ids.asha = await student('Asha', ids.secA);
  ids.rohan = await student('Rohan', ids.secA);
  ids.diya = await student('Diya', ids.secB);
  const guardian = (studentId, userId) =>
    owner.query(
      "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
      [tenantId, studentId, userId],
    );
  await guardian(ids.asha, ids.parent);
  await guardian(ids.rohan, ids.otherParent);

  const role = async (key, cells) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    for (const [module, level, mask] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
        [tenantId, id, module, level, mask ?? null],
      );
    }
    return id;
  };
  const MASK = { deny: ['withdrawn_body'] };
  const roles = {
    principal: await role('principal', [
      ['student_records', 'W'],
      ['exams_grading', 'A'],
      ['smart_lms', 'A'],
      ['chat', 'A'],
      ['learning_progress', 'W'],
    ]),
    teacher: await role('class_teacher', [
      ['student_records', 'R'],
      ['exams_grading', 'R'],
      ['smart_lms', 'W', MASK],
      ['chat', 'W', MASK],
      ['learning_progress', 'R'],
    ]),
    parent: await role('parent', [
      ['student_records', 'R'],
      ['exams_grading', 'R'],
      ['smart_lms', 'R', MASK],
      ['chat', 'R', MASK],
      ['learning_progress', 'R'],
    ]),
  };
  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(ids.principal, roles.principal, null, null);
  await grant(ids.teacherA, roles.teacher, branchId, { own_sections: true });
  await grant(ids.teacherB, roles.teacher, branchId, { own_sections: true });
  await grant(ids.parent, roles.parent, branchId, { own_children: true });
  await grant(ids.otherParent, roles.parent, branchId, { own_children: true });

  // ------------------------------------------------------------ timetable
  ids.period = await one(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, $3, 1, 'Period 1', '08:40', '09:25') RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  ids.maths = await one(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const lesson = (sectionId, day, staffId) =>
    one(
      `INSERT INTO timetable_entry (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, branchId, sectionId, ids.period, day, ids.maths, staffId],
    );
  ids.lessonA = await lesson(ids.secA, 1, ids.teacherAStaff);
  // Teacher A teaches B's Maths on Tuesday: hers by teaching, not by section.
  ids.lessonB = await lesson(ids.secB, 2, ids.teacherAStaff);

  // -------------------------------------------------------------- results
  ids.exam = await one(
    `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
     VALUES ($1, $2, $3, 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
    [tenantId, ids.class, YEAR],
  );
  ids.paper = await one(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, 50, 60) RETURNING id`,
    [tenantId, ids.exam, ids.maths],
  );
  await owner.query(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Q', 'A', 50, 'teacher_written')`,
    [tenantId, ids.paper],
  );
  await owner.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [ids.paper]);
  await owner.query(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'principal',
            signed_off_at = now(), sealed_until = current_date + 30 WHERE id = $1`,
    [ids.paper],
  );
  await owner.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [
    tenantId,
    ids.paper,
  ]);
  for (const [kid, mark] of [
    ['asha', 40],
    ['rohan', 20],
  ]) {
    ids[`${kid}Mark`] = await one(
      `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, absent, entered_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, false, 'teacher') RETURNING id`,
      [tenantId, ids.paper, ids.exam, ids.maths, ids[kid], mark],
    );
  }

  // -------------------------------------------------------------- library
  const item = (title, branch, approved) =>
    one(
      `INSERT INTO content_item (tenant_id, branch_id, kind, title, origin, author_user_id, visibility,
                                 school_review_state, school_reviewed_by, school_reviewed_at)
       VALUES ($1, $2, 'notes', $3, 'staff', $4, 'school', $5, $6, $7) RETURNING id`,
      [
        tenantId,
        branch,
        title,
        ids.teacherA,
        approved ? 'approved' : 'pending',
        approved ? ids.principal : null,
        approved ? new Date() : null,
      ],
    );
  ids.notes = await item('Fractions, notes', branchId, true);
  ids.draft = await item('Decimals, a draft', branchId, false);
  ids.eastNotes = await item('East campus notes', ids.otherBranch, true);

  const progress = (studentId) =>
    one(
      `INSERT INTO content_progress (tenant_id, student_id, content_item_id, furthest_position_ms, watched_ms,
                                     last_client_ts, last_idempotency_key)
       VALUES ($1, $2, $3, 1000, 1000, now(), $4) RETURNING id`,
      [tenantId, studentId, ids.notes, randomUUID()],
    );
  ids.ashaProgress = await progress(ids.asha);
  ids.rohanProgress = await progress(ids.rohan);
}

async function buildOtherSchool(auth) {
  const tenantId = await one(
    "INSERT INTO tenant (slug, name) VALUES ('feeds-other', 'Other School') RETURNING id",
  );
  const userId = await one(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Other', 'principal@other.example', 'active') RETURNING id",
    [tenantId],
  );
  await auth.setPassword(tenantId, userId, PASSWORD);
  const roleId = await one(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'principal') RETURNING id",
    [tenantId],
  );
  for (const module of ['student_records', 'exams_grading', 'smart_lms', 'chat', 'learning_progress']) {
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, 'A')",
      [tenantId, roleId, module],
    );
  }
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    userId,
    roleId,
  ]);
}

const sheet = (sql) => owner.query(`UPDATE exam_mark_sheet SET ${sql} WHERE paper_id = $1`, [ids.paper]);
async function publish() {
  await sheet("status = 'submitted', submitted_by_label = 'teacher', submitted_at = now()");
  await sheet("status = 'signed_off', signed_off_by_label = 'principal', signed_off_at = now()");
  await sheet("status = 'published', published_by_label = 'principal', published_at = now()");
}

const FEEDS = [
  'timetable-entries',
  'exam-results',
  'chat-channels',
  'chat-messages',
  'content-items',
  'content-progress',
];

// ----------------------------------------------------------------- timetable

test('timetable: a family gets its child’s section; a teacher also gets what she teaches', async () => {
  await settle();
  const parent = await sync('parent', 'timetable-entries');
  assert.equal(parent.run.reset, true);
  assert.deepEqual([...parent.rows.keys()], [ids.lessonA]);
  const teacher = await sync('teacherA', 'timetable-entries');
  assert.deepEqual([...teacher.rows.keys()].sort(), [ids.lessonA, ids.lessonB].sort());
});

test('timetable: a lesson handed to another teacher, or deleted, leaves the phones that held it', async () => {
  await owner.query('UPDATE timetable_entry SET teacher_staff_id = $2 WHERE id = $1', [
    ids.lessonB,
    ids.principalStaff,
  ]);
  await owner.query('DELETE FROM timetable_entry WHERE id = $1', [ids.lessonA]);
  await settle();
  const teacher = await sync('teacherA', 'timetable-entries');
  assert.equal(teacher.run.reset, false);
  assert.equal(teacher.rows.size, 0, 'neither lesson is hers now');
  const parent = await sync('parent', 'timetable-entries');
  assert.equal(parent.rows.size, 0);
});

// ------------------------------------------------------------------- results

test('results: nothing unpublished is sent; publishing sends each family its own child only', async () => {
  await settle();
  const before = await sync('parent', 'exam-results');
  assert.equal(before.rows.size, 0, 'entered marks are not results');

  await publish();
  await settle();
  const parent = await sync('parent', 'exam-results');
  assert.deepEqual([...parent.rows.keys()], [ids.ashaMark]);
  const row = parent.rows.get(ids.ashaMark);
  assert.equal(row.studentId, ids.asha);
  assert.equal(row.marks, 40);
  assert.equal(row.percentage, 80);
  assert.equal(row.subjectName, 'Mathematics');

  const other = await sync('otherParent', 'exam-results');
  assert.deepEqual([...other.rows.keys()], [ids.rohanMark], 'another family: their own child only');
  const teacher = await sync('teacherA', 'exam-results');
  assert.equal(teacher.rows.size, 2);
});

test('results: a sheet reopened takes its marks back off the phone', async () => {
  await sheet(`status = 'entering', signed_off_at = NULL, signed_off_by_label = NULL,
               published_at = NULL, published_by_label = NULL,
               reopened_at = now(), reopened_by_label = 'principal', reopen_reason = 'A wrong total'`);
  await settle();
  const parent = await sync('parent', 'exam-results');
  assert.equal(parent.rows.size, 0);
  await publish();
  await settle();
  assert.equal((await sync('parent', 'exam-results')).rows.size, 1);
});

// ---------------------------------------------------------------------- chat

test('chat: a seat brings the conversation and its messages; a withdrawn one comes back bodiless', async () => {
  const created = await call('POST', '/v1/chat/channels', 'teacherA', {
    kind: 'group',
    branchId: ids.branch,
    name: 'Grade 5 A families',
    moderatorUserId: ids.teacherA,
    members: [
      { userId: ids.parent, partyKind: 'guardian', onBehalfOfStudentId: ids.asha },
    ],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  ids.channel = created.body.id;
  const say = async (text) => {
    const r = await call('POST', `/v1/chat/channels/${ids.channel}/messages`, 'teacherA', {
      body: text,
      clientTs: new Date().toISOString(),
      idempotencyKey: randomUUID(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.message?.id ?? r.body.id;
  };
  ids.kept = await say('Sports day is Friday');
  ids.taken = await say('Wrong date, ignore');
  await settle();

  const channels = await sync('parent', 'chat-channels');
  assert.deepEqual([...channels.rows.keys()], [ids.channel]);
  assert.equal(channels.rows.get(ids.channel).memberRole !== undefined, true);
  const messages = await sync('parent', 'chat-messages');
  assert.equal(messages.run.reset, true);
  assert.equal(messages.rows.get(ids.taken).body, 'Wrong date, ignore');

  const withdrawn = await call('POST', `/v1/chat/messages/${ids.taken}/withdraw`, 'teacherA', {
    reason: 'Mistake',
  });
  assert.equal(withdrawn.status, 201, JSON.stringify(withdrawn.body));
  await settle();
  const after = await sync('parent', 'chat-messages');
  assert.equal(after.run.reset, false);
  const tomb = after.rows.get(ids.taken);
  assert.equal(tomb.withdrawn, true);
  assert.ok(tomb.body == null, 'the withdrawn body is off the phone');
  assert.equal(after.rows.get(ids.kept).body, 'Sports day is Friday');

  // Another family, with no seat, holds none of it.
  assert.equal((await sync('otherParent', 'chat-channels')).rows.size, 0);
  assert.equal((await sync('otherParent', 'chat-messages')).rows.size, 0);
});

test('chat: a cursor the feed did not issue is a 400', async () => {
  for (const since of ['nope', Buffer.from('{"v":1,"f":"x","c":"y"}').toString('base64url')]) {
    const r = await pull('parent', 'chat-messages', since);
    assert.equal(r.status, 400, JSON.stringify(r.body));
  }
});

// ------------------------------------------------------------------- library

test('library: approved items at reached campuses; the review queue only for a reviewer', async () => {
  await settle();
  const parent = await sync('parent', 'content-items');
  assert.deepEqual([...parent.rows.keys()], [ids.notes]);
  const principal = await sync('principal', 'content-items');
  assert.deepEqual(
    [...principal.rows.keys()].sort(),
    [ids.notes, ids.draft, ids.eastNotes].sort(),
  );
});

test('library: an item taken out of approval leaves the phones that read it as approved', async () => {
  await owner.query(
    "UPDATE content_item SET school_review_state = 'rejected', school_review_note = 'Outdated' WHERE id = $1",
    [ids.notes],
  ).catch(async () => {
    await owner.query("UPDATE content_item SET school_review_state = 'rejected' WHERE id = $1", [ids.notes]);
  });
  await settle();
  const parent = await sync('parent', 'content-items');
  assert.equal(parent.run.reset, false);
  assert.equal(parent.rows.size, 0);
  const principal = await sync('principal', 'content-items');
  assert.equal(principal.rows.get(ids.notes).reviewState, 'rejected', 'a reviewer still reads it');
});

// ------------------------------------------------------------------ progress

test('progress: each family is sent its own child’s lessons, never another’s', async () => {
  await settle();
  const parent = await sync('parent', 'content-progress');
  assert.deepEqual([...parent.rows.keys()], [ids.ashaProgress]);
  const other = await sync('otherParent', 'content-progress');
  assert.deepEqual([...other.rows.keys()], [ids.rohanProgress]);
});

// -------------------------------------------------------------- other school

test('another school is sent nothing of this one on any new feed', async () => {
  await settle();
  const ours = new Set(Object.values(ids));
  for (const feed of FEEDS) {
    const { changes } = await drain('otherPrincipal', feed);
    const leaked = changes.filter((c) => ours.has(c.id) || ours.has(c.studentId));
    assert.deepEqual(leaked, [], `${feed} leaked`);
  }
});

// ------------------------------------------------------------------- pruning

test('pruning: a phone that slept past the horizon starts over and does not keep the deleted row', async () => {
  // The parent's phone, current, then switched off.
  const asleep = await sync('parent', 'content-progress');
  assert.equal(asleep.rows.has(ids.ashaProgress), true);
  const oldCursor = asleep.cursor;

  // While it sleeps, Asha's progress is deleted - a tombstone - and later pruned.
  await owner.query('DELETE FROM content_progress WHERE id = $1', [ids.ashaProgress]);
  await settle();
  await owner.query("UPDATE sync_tombstone SET created_at = now() - interval '200 days'");
  const { rows: pruned } = await owner.query(
    "SELECT tenant_id, pruned FROM sync_prune_tombstones('90 days')",
  );
  assert.ok(pruned.some((r) => r.tenant_id === ids.tenant && Number(r.pruned) > 0));
  const { rows: left } = await owner.query(
    "SELECT count(*)::int AS n FROM sync_tombstone WHERE table_name = 'content_progress'",
  );
  assert.equal(left[0].n, 0, 'the removal itself is gone');

  // It wakes: the old cursor is not answered from where it stands.
  const woke = await drain('parent', 'content-progress', oldCursor);
  assert.equal(woke.reset, true, 'a cursor older than the horizon forces a full resync');
  const now = apply(asleep.rows, woke);
  assert.equal(now.has(ids.ashaProgress), false, 'the deleted row is not resurrected or kept');

  // A cursor issued after the prune carries on.
  const quiet = await drain('parent', 'content-progress', woke.cursor);
  assert.equal(quiet.reset, false);
  assert.deepEqual(quiet.changes, []);
});

test('pruning keeps at least a day, and the request role can neither prune nor read another school’s horizon', async () => {
  await assert.rejects(owner.query("SELECT * FROM sync_prune_tombstones('1 hour')"), /at least a day/);
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await assert.rejects(
      appClient.query("SELECT * FROM sync_prune_tombstones('90 days')"),
      /permission denied/,
    );
    await assert.rejects(appClient.query('DELETE FROM sync_tombstone'), /permission denied/);
    // No tenant set: row level security shows nothing.
    const { rows } = await appClient.query('SELECT * FROM sync_horizon');
    assert.equal(rows.length, 0);
  } finally {
    await appClient.end();
  }
});
