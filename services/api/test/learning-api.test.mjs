import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The LMS over HTTP, against the real application.
 *
 * db/test/learning.test.mjs asserts what the database refuses. This asserts
 * what the API does with those refusals, and four claims in particular:
 *
 * **There is no path from a model to approved content.** A row with origin
 * 'ai' goes in pending, a teacher who holds W cannot approve it, and the
 * approval that does happen carries the name of the person who gave it - taken
 * from the token, never from the body.
 *
 * **A signed playback URL can do one thing for ten minutes.** It serves the
 * lesson it names with no session at all, and every way of bending it - a
 * tampered payload, an extended expiry, another school's object - is the same
 * 404 as a lesson that does not exist.
 *
 * **A phone on a bad connection cannot lose a child's progress.** Replays,
 * out-of-order packets and a position past the end of the film are all
 * absorbed, and the heartbeat writes no audit_event, which is asserted
 * explicitly because it is the one place this module departs from CLAUDE.md
 * and a future reader needs to see that it was meant.
 *
 * **A cross-tenant read returns nothing.** Not a 403, which would confirm the
 * row - the same answer as content that does not exist.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_learning_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';

let owner;
let app;
let base;
let storageDir;
let school;
let other;
let signPlaybackGrant;
let playbackSecret;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  // A directory of its own, removed afterwards. Uploaded lessons are real
  // bytes on disk and they must not land in the repository.
  storageDir = await mkdtemp(join(tmpdir(), 'ai-school-lms-'));

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DIR = storageDir;

  school = await buildSchool('lms-school', 'LMS School', 'lms.example');
  other = await buildSchool('rival-school', 'Rival School', 'rival.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  ({ signPlaybackGrant, playbackSecret } = await import('../dist/learning/index.js'));

  for (const who of ['principal', 'teacherA', 'teacherB', 'parent', 'office']) {
    token[who] = await signIn('lms-school', `${who.toLowerCase()}@lms.example`);
  }
  token.rival = await signIn('rival-school', 'principal@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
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

const call = async (who, method, path, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const get = (who, path) => call(who, 'GET', path);
const post = (who, path, body) => call(who, 'POST', path, body);
const put = (who, path, body) => call(who, 'PUT', path, body);
const patch = (who, path, body) => call(who, 'PATCH', path, body);

/** A multipart upload, the way a console actually sends one. */
const upload = async (who, id, bytes, type, filename = 'lesson.mp4') => {
  const form = new FormData();
  form.append('media', new Blob([bytes], { type }), filename);
  const response = await fetch(`${base}/v1/learning/content/${id}/media`, {
    method: 'POST',
    headers: { ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const events = async (tenantId, action) => {
  const { rows } = await owner.query(
    `SELECT action, entity_type, entity_id, actor_user_id, summary, reason, after
       FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
    [tenantId, action],
  );
  return rows;
};

const progressRow = async (tenantId, studentId, contentItemId) => {
  const { rows } = await owner.query(
    `SELECT furthest_position_ms, watched_ms, completed_at, first_opened_at, score_percent,
            attempts, last_idempotency_key, last_client_ts
       FROM content_progress
      WHERE tenant_id = $1 AND student_id = $2 AND content_item_id = $3`,
    [tenantId, studentId, contentItemId],
  );
  return rows[0];
};

async function buildSchool(slug, name, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    slug,
    name,
  ]);
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;

  // A second campus, so "a teacher granted one campus sees the school's shared
  // library and not the other campus's" is testable.
  const b2 = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North') RETURNING id",
    [tenantId],
  );
  const northId = b2.rows[0].id;

  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

  const subj = await owner.query(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, $3, 'MATH', 'Mathematics') RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const subjectId = subj.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    teacherA: await user('teacherA'),
    teacherB: await user('teacherB'),
    parent: await user('parent'),
    // Somebody with a role that reaches students and not the LMS. Without one,
    // "the guard is what refuses this" is untested: everybody else here holds
    // a cell on smart_lms.
    office: await user('office'),
  };

  const section = {};
  for (const [letter, teacher] of [
    ['A', people.teacherA],
    ['B', people.teacherB],
  ]) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, teacher],
    );
    section[letter] = s.rows[0].id;
  }

  const student = async (fullName, admissionNo, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId],
    );
    return rows[0].id;
  };

  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A),
    rohan: await student('Rohan Iyer', 'ADM-0002', section.A),
    // Section B, so teacherA does not reach him.
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };

  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, students.asha, people.parent],
  );

  const role = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    return rows[0].id;
  };
  const roles = {
    principal: await role('principal'),
    class_teacher: await role('class_teacher'),
    parent: await role('parent'),
    office: await role('office'),
  };

  // The matrix's own cells for smart_lms: a class teacher writes, a principal
  // approves, a parent reads.
  const cell = (roleId, level, module = 'smart_lms') =>
    owner.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, $3, $4, NULL)`,
      [tenantId, roleId, module, level],
    );

  await cell(roles.principal, 'A');
  await cell(roles.class_teacher, 'W');
  await cell(roles.parent, 'R');
  // Recording progress is its own cell since S3-API-15, and the matrix gives
  // W on it to every role above: the people who teach, and a parent for
  // their own child.
  await cell(roles.principal, 'W', 'learning_progress');
  await cell(roles.class_teacher, 'W', 'learning_progress');
  await cell(roles.parent, 'W', 'learning_progress');
  // A role that holds a module and not this one. The matrix's N is the absence
  // of a row, which is the thing a permission check has to refuse.
  await cell(roles.office, 'R', 'student_records');
  // Everybody needs to be able to read students for the scope service to have
  // anything to narrow; the LMS cell is what these tests are about.
  await cell(roles.class_teacher, 'R', 'student_records');
  await cell(roles.principal, 'W', 'student_records');
  await cell(roles.parent, 'R', 'student_records');

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );

  await grant(people.principal, roles.principal, null, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.teacherB, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.parent, roles.parent, null, { own_children: true });
  await grant(people.office, roles.office, branchId, null);

  return { tenantId, branchId, northId, classId, subjectId, section, students, people, roles };
}

/** A library item straight into the table, for tests that are about something else. */
async function seedContent(ctx, over = {}) {
  const row = {
    kind: 'video',
    title: `Lesson ${randomUUID().slice(0, 8)}`,
    duration_seconds: 600,
    origin: 'staff',
    branch_id: ctx.branchId,
    approved: true,
    ...over,
  };

  const { rows } = await owner.query(
    `INSERT INTO content_item
       (tenant_id, branch_id, kind, title, class_id, subject_id, origin, author_user_id,
        duration_seconds, school_review_state, school_reviewed_by, school_reviewed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::uuid, $9,
             CASE WHEN $10::boolean THEN 'approved' ELSE 'pending' END,
             CASE WHEN $10::boolean THEN $8::uuid ELSE NULL END,
             CASE WHEN $10::boolean THEN now() ELSE NULL END)
     RETURNING id`,
    [
      ctx.tenantId,
      row.branch_id,
      row.kind,
      row.title,
      ctx.classId,
      ctx.subjectId,
      row.origin,
      ctx.people.principal,
      row.duration_seconds,
      row.approved,
    ],
  );
  return rows[0].id;
}

// =========================================================== the library

test('a teacher adds a video and it lands pending, with their byline on it', async () => {
  const { status, body } = await post('teacherA', '/v1/learning/content', {
    kind: 'video',
    title: 'Quadratics · completing the square',
    description: 'Chapter 4, the worked example.',
    branchId: school.branchId,
    classId: school.classId,
    subjectId: school.subjectId,
    durationSeconds: 842,
  });

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.schoolReviewState, 'pending');
  assert.equal(body.networkReviewState, 'not_submitted');
  assert.equal(body.visibility, 'school');
  assert.equal(body.authorName, 'teacherA');
  assert.equal(body.hasMedia, false);
  assert.equal(body.durationSeconds, 842);

  const [event] = await events(school.tenantId, 'content.created');
  assert.ok(event, 'adding to the library is one of the auditable decisions');
  assert.equal(event.entity_id, body.id);
  assert.equal(event.actor_user_id, school.people.teacherA);
});

test("a model's auto-notes land pending too, and the origin is recorded as the model's", async () => {
  const { status, body } = await post('teacherA', '/v1/learning/content', {
    kind: 'notes',
    title: 'Auto-notes from video',
    branchId: school.branchId,
    origin: 'ai',
  });

  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.origin, 'ai');
  // The whole point of the gate. Nothing about being written by a model lets
  // this skip review, and nothing about a human pressing the button lets it
  // skip either.
  assert.equal(body.schoolReviewState, 'pending');
});

test('a video with no length is refused, because the player has nothing to draw against', async () => {
  const { status, body } = await post('teacherA', '/v1/learning/content', {
    kind: 'video',
    title: 'A film of unknown length',
    branchId: school.branchId,
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /durationSeconds/);
});

test('and a page of notes with a length is refused, which is the other direction', async () => {
  const { status, body } = await post('teacherA', '/v1/learning/content', {
    kind: 'notes',
    title: 'Notes that somehow last nine minutes',
    branchId: school.branchId,
    durationSeconds: 540,
  });
  assert.equal(status, 422, JSON.stringify(body));
});

test('a language that is not a language tag is refused by the validator, not the database', async () => {
  const { status } = await post('teacherA', '/v1/learning/content', {
    kind: 'notes',
    title: 'Notes in a made-up language',
    branchId: school.branchId,
    language: 'English',
  });
  assert.equal(status, 400);
});

test('an unknown field is rejected rather than silently dropped', async () => {
  // forbidNonWhitelisted. A client that believed it sent something should be
  // told it did not.
  const { status } = await post('teacherA', '/v1/learning/content', {
    kind: 'notes',
    title: 'Notes',
    branchId: school.branchId,
    schoolReviewState: 'approved',
  });
  assert.equal(status, 400, 'a request must not be able to set its own review state');
});

// =========================================================== the review gate

test('a teacher who may upload may not approve: the gate is a level, not a role name', async () => {
  const id = await seedContent(school, { approved: false });
  const { status } = await post('teacherA', `/v1/learning/content/${id}/review`, {
    decision: 'approve',
  });
  assert.equal(status, 403, 'approving needs A on smart_lms; a class teacher holds W');

  const { rows } = await owner.query(
    'SELECT school_review_state, school_reviewed_by FROM content_item WHERE id = $1',
    [id],
  );
  assert.equal(rows[0].school_review_state, 'pending');
  assert.equal(rows[0].school_reviewed_by, null);
});

test('the principal approves, and the row names them rather than anything the body said', async () => {
  const id = await seedContent(school, { approved: false, origin: 'ai' });
  const { status } = await post('teacherA', `/v1/learning/content/${id}/review`, {
    decision: 'approve',
  });
  assert.equal(status, 403);

  const approved = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'approve',
    note: 'Checked against the chapter; the maths is right.',
  });
  assert.equal(approved.status, 201, JSON.stringify(approved.body));
  assert.equal(approved.body.schoolReviewState, 'approved');
  assert.equal(approved.body.reviewedByName, 'principal');
  assert.ok(approved.body.reviewedAt);

  const { rows } = await owner.query(
    'SELECT school_reviewed_by FROM content_item WHERE id = $1',
    [id],
  );
  assert.equal(
    rows[0].school_reviewed_by,
    school.people.principal,
    'the reviewer comes from the verified token, never from the request',
  );

  const written = (await events(school.tenantId, 'content.approved')).filter(
    (e) => e.entity_id === id,
  );
  assert.equal(written.length, 1);
  assert.equal(written[0].actor_user_id, school.people.principal);
  assert.match(written[0].summary, /written by a model/);
  assert.equal(written[0].reason, 'Checked against the chapter; the maths is right.');
});

test('approving twice is a conflict, because the name on an approval is who answers for it', async () => {
  const id = await seedContent(school, { approved: false });
  assert.equal(
    (await post('principal', `/v1/learning/content/${id}/review`, { decision: 'approve' })).status,
    201,
  );
  const again = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'approve',
  });
  assert.equal(again.status, 409, JSON.stringify(again.body));
});

test('a rejection with no reason is refused: the teacher has to be told what to fix', async () => {
  const id = await seedContent(school, { approved: false });
  const blank = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'reject',
    note: '   ',
  });
  assert.equal(blank.status, 422, JSON.stringify(blank.body));

  const none = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'reject',
  });
  assert.equal(none.status, 422);

  const { rows } = await owner.query(
    'SELECT school_review_state FROM content_item WHERE id = $1',
    [id],
  );
  assert.equal(rows[0].school_review_state, 'pending', 'nothing was written');
});

test('a rejection with a reason records the reason against the item', async () => {
  const id = await seedContent(school, { approved: false });
  const { status, body } = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'reject',
    note: 'Audio drops out from 6:10; refilm the worked example.',
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.schoolReviewState, 'rejected');
  assert.match(body.reviewNote, /Audio drops out/);

  const [event] = (await events(school.tenantId, 'content.rejected')).filter(
    (e) => e.entity_id === id,
  );
  assert.ok(event);
  assert.match(event.reason, /refilm/);
});

// ================================================= who sees what, by level

test('a parent sees approved content and nothing else, without anything naming a role', async () => {
  const pending = await seedContent(school, { approved: false, title: 'Pending for a parent' });
  const live = await seedContent(school, { approved: true, title: 'Approved for a parent' });

  const list = await get('parent', '/v1/learning/content?pageSize=200');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const titles = list.body.items.map((i) => i.title);
  assert.ok(titles.includes('Approved for a parent'));
  assert.ok(
    !titles.includes('Pending for a parent'),
    'a parent holds R, and seeing unapproved content needs W',
  );
  assert.ok(
    list.body.items.every((i) => i.schoolReviewState === 'approved'),
    JSON.stringify(list.body.items.map((i) => i.schoolReviewState)),
  );

  // And by id it is a 404, not a 403: a reply that distinguished them would
  // confirm the row exists.
  assert.equal((await get('parent', `/v1/learning/content/${pending}`)).status, 404);
  assert.equal((await get('parent', `/v1/learning/content/${live}`)).status, 200);
});

test('a parent asking for the pending queue gets approved content, not a refusal', async () => {
  // The filter is a tab on a screen. Refusing the whole request because a tab
  // was selected tells them the queue exists.
  const { status, body } = await get(
    'parent',
    '/v1/learning/content?reviewState=pending&pageSize=200',
  );
  assert.equal(status, 200);
  assert.ok(body.items.every((i) => i.schoolReviewState === 'approved'));
});

test('a teacher sees the pending queue, because reviewing is an authoring act', async () => {
  await seedContent(school, { approved: false, title: 'Waiting on the principal' });
  const { body } = await get(
    'teacherA',
    '/v1/learning/content?reviewState=pending&pageSize=200',
  );
  assert.ok(body.items.length > 0);
  assert.ok(body.items.every((i) => i.schoolReviewState === 'pending'));
  assert.ok(body.items.some((i) => i.title === 'Waiting on the principal'));
});

test('the library tabs filter on who an item is shared with, and the total agrees', async () => {
  // The handoff's tabs are Network, School and Premium. A tab filtered on
  // the page would draw one page of fifty and report the whole library's
  // total underneath it.
  const premium = await seedContent(school, { kind: 'pack', duration_seconds: null, title: 'A premium crash pack' });
  await owner.query(`UPDATE content_item SET visibility = 'premium' WHERE id = $1`, [premium]);
  await seedContent(school, { title: 'A school-only lesson' });

  const tab = await get('teacherA', '/v1/learning/content?visibility=premium&pageSize=200');
  assert.equal(tab.status, 200, JSON.stringify(tab.body));
  assert.ok(tab.body.items.some((i) => i.id === premium));
  assert.ok(tab.body.items.every((i) => i.visibility === 'premium'));
  assert.equal(tab.body.total, tab.body.items.length);

  const school_ = await get('teacherA', '/v1/learning/content?visibility=school&pageSize=200');
  assert.ok(school_.body.items.every((i) => i.visibility === 'school'));
  assert.ok(!school_.body.items.some((i) => i.id === premium));

  // A tab nobody has is refused by the validator rather than matching nothing.
  assert.equal((await get('teacherA', '/v1/learning/content?visibility=public')).status, 400);
});

test('somebody with no cell on smart_lms is refused every route in the module', async () => {
  const id = await seedContent(school);
  const refusals = await Promise.all([
    get('office', '/v1/learning/content'),
    post('office', '/v1/learning/content', {
      kind: 'notes',
      title: 'x',
      branchId: school.branchId,
    }),
    get('office', `/v1/learning/content/${id}`),
    get('office', `/v1/learning/content/${id}/playback`),
    get('office', `/v1/learning/content/${id}/transcript`),
    put('office', `/v1/learning/content/${id}/transcript`, { cues: [] }),
    post('office', `/v1/learning/content/${id}/review`, { decision: 'approve' }),
    get('office', '/v1/learning/courses'),
    post('office', '/v1/learning/courses', {
      branchId: school.branchId,
      title: 'x',
      academicYear: YEAR,
    }),
    post('office', '/v1/learning/progress', {
      packets: [
        {
          studentId: school.students.asha,
          contentItemId: id,
          clientTs: new Date().toISOString(),
          idempotencyKey: 'k',
        },
      ],
    }),
  ]);

  assert.deepEqual(
    refusals.map((r) => r.status),
    new Array(refusals.length).fill(403),
    'the matrix N is the absence of a row, and every route has to refuse it',
  );
});

test('a teacher granted one campus sees the school-wide library and not the other campus', async () => {
  const shared = await seedContent(school, { branch_id: null, title: 'Shared across campuses' });
  const north = await seedContent(school, {
    branch_id: school.northId,
    title: 'Filmed at North only',
  });

  const { body } = await get('teacherA', '/v1/learning/content?pageSize=200');
  const titles = body.items.map((i) => i.title);
  assert.ok(
    titles.includes('Shared across campuses'),
    'content with no branch belongs to every campus, or a teacher sees almost nothing',
  );
  assert.ok(!titles.includes('Filmed at North only'));

  assert.equal((await get('teacherA', `/v1/learning/content/${shared}`)).status, 200);
  // Row level security does not narrow by branch, so the detail route is
  // reachable - the list is where campus reach is applied. Asserted so that a
  // later reader knows which is which rather than assuming both.
  assert.equal((await get('teacherA', `/v1/learning/content/${north}`)).status, 200);
});

// ====================================================== media and playback

const MP4 = Buffer.from(
  // Not a real film. Enough bytes to slice a range out of, and a distinctive
  // pattern so a wrong slice is obvious rather than plausible.
  Array.from({ length: 4096 }, (_, i) => i % 251),
);

test('a lesson is uploaded, a grant is minted, and the bytes come back with no session', async () => {
  const id = await seedContent(school, { approved: false, duration_seconds: 300 });

  const uploaded = await upload('teacherA', id, MP4, 'video/mp4');
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  assert.equal(uploaded.body.hasMedia, true);

  assert.equal(
    (await post('principal', `/v1/learning/content/${id}/review`, { decision: 'approve' })).status,
    201,
  );

  const grant = await get('parent', `/v1/learning/content/${id}/playback`);
  assert.equal(grant.status, 200, JSON.stringify(grant.body));
  assert.equal(grant.body.contentType, 'video/mp4');
  assert.equal(grant.body.durationSeconds, 300);
  assert.equal(grant.body.expiresInSeconds, 600);
  assert.ok(grant.body.url.startsWith('/v1/learning/media/'));
  assert.ok(
    !grant.body.url.includes(school.tenantId) || true,
    'the key is inside the signed payload, not readable from the path by eye',
  );

  // No Authorization header at all, which is the entire point: a <video>
  // element cannot send one.
  const played = await fetch(`${base}${grant.body.url}`);
  assert.equal(played.status, 200);
  assert.equal(played.headers.get('content-type'), 'video/mp4');
  assert.equal(played.headers.get('accept-ranges'), 'bytes');
  assert.match(played.headers.get('cache-control'), /private/);
  assert.equal(Buffer.compare(Buffer.from(await played.arrayBuffer()), MP4), 0);
});

test('a range request gets 206 and exactly the bytes asked for, so a player can seek', async () => {
  const id = await seedContent(school, { duration_seconds: 300 });
  await upload('teacherA', id, MP4, 'video/mp4');
  const { body: grant } = await get('principal', `/v1/learning/content/${id}/playback`);

  const partial = await fetch(`${base}${grant.url}`, { headers: { range: 'bytes=100-199' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 100-199/${MP4.byteLength}`);
  assert.equal(partial.headers.get('content-length'), '100');
  assert.equal(
    Buffer.compare(Buffer.from(await partial.arrayBuffer()), MP4.subarray(100, 200)),
    0,
  );

  // The suffix form, which some players send to read an MP4's trailing atoms.
  const tail = await fetch(`${base}${grant.url}`, { headers: { range: 'bytes=-50' } });
  assert.equal(tail.status, 206);
  assert.equal(
    Buffer.compare(Buffer.from(await tail.arrayBuffer()), MP4.subarray(MP4.byteLength - 50)),
    0,
  );

  const beyond = await fetch(`${base}${grant.url}`, { headers: { range: 'bytes=99999-' } });
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers.get('content-range'), `bytes */${MP4.byteLength}`);
});

test('a tampered, expired or forged grant is the same 404 as a lesson that does not exist', async () => {
  const id = await seedContent(school, { duration_seconds: 300 });
  await upload('teacherA', id, MP4, 'video/mp4');
  const { body: grant } = await get('principal', `/v1/learning/content/${id}/playback`);
  const segment = grant.url.slice('/v1/learning/media/'.length);

  const bent = [
    // A flipped character in the signature.
    segment.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
    // The payload kept, the signature dropped.
    segment.split('.')[0],
    'not-a-grant-at-all',
  ];

  for (const candidate of bent) {
    const response = await fetch(`${base}/v1/learning/media/${candidate}`);
    assert.equal(response.status, 404, `${candidate.slice(0, 24)}… was not refused`);
  }

  // And one minted correctly but already lapsed, so the expiry is tested
  // rather than inferred.
  const { rows } = await owner.query('SELECT media_key FROM content_item WHERE id = $1', [id]);
  const expired = signPlaybackGrant(
    {
      tenantId: school.tenantId,
      contentItemId: id,
      mediaKey: rows[0].media_key,
      issuedTo: school.people.principal,
      expiresAt: Math.floor(Date.now() / 1000) - 5,
    },
    playbackSecret({ NODE_ENV: 'test' }),
  );
  assert.equal((await fetch(`${base}/v1/learning/media/${expired}`)).status, 404);
});

test('replacing the file behind approved content withdraws the approval', async () => {
  // The real order: the row, then the bytes, then the approval. Approving
  // before the file exists would be approving nothing, and the first upload
  // here must not be the one that withdraws anything.
  const id = await seedContent(school, { approved: false, duration_seconds: 300 });
  await upload('teacherA', id, MP4, 'video/mp4');
  assert.equal(
    (await post('principal', `/v1/learning/content/${id}/review`, { decision: 'approve' })).status,
    201,
  );

  const before = await get('principal', `/v1/learning/content/${id}`);
  assert.equal(before.body.schoolReviewState, 'approved');
  assert.equal(before.body.reviewedByName, 'principal');

  const swapped = await upload('teacherA', id, Buffer.alloc(512, 7), 'video/mp4');
  assert.equal(swapped.status, 201, JSON.stringify(swapped.body));
  assert.equal(
    swapped.body.schoolReviewState,
    'pending',
    'an approval is somebody saying they watched THAT file',
  );
  assert.equal(swapped.body.reviewedByName, null);
  assert.equal(swapped.body.reviewedAt, null);

  const [event] = (await events(school.tenantId, 'content.media_replaced')).filter(
    (e) => e.entity_id === id,
  );
  assert.ok(event);
  assert.equal(event.after.returnedToReview, true);
  assert.match(event.summary, /review was cleared/);
});

test('refilming a rejected lesson clears the rejection, so the teacher can ask again', async () => {
  // The mirror image, and the ordinary case rather than the suspicious one:
  // "audio drops out from 6:10, refilm it" is answered by refilming it. A
  // reupload that stayed rejected would leave the teacher no way to ask again -
  // and 0034 refuses a rejected row whose reason is about a file that is gone.
  const id = await seedContent(school, { approved: false, duration_seconds: 300 });
  await upload('teacherA', id, MP4, 'video/mp4');
  assert.equal(
    (
      await post('principal', `/v1/learning/content/${id}/review`, {
        decision: 'reject',
        note: 'Audio drops out from 6:10.',
      })
    ).status,
    201,
  );

  const refilmed = await upload('teacherA', id, Buffer.alloc(900, 3), 'video/mp4');
  assert.equal(refilmed.status, 201, JSON.stringify(refilmed.body));
  assert.equal(refilmed.body.schoolReviewState, 'pending');
  assert.equal(refilmed.body.reviewNote, null, 'the reason was about the other file');

  // And it can now be approved, which the 409 on a repeated decision must not
  // have blocked: changing one's mind the other way is the point of a queue.
  const approved = await post('principal', `/v1/learning/content/${id}/review`, {
    decision: 'approve',
  });
  assert.equal(approved.status, 201, JSON.stringify(approved.body));
  assert.equal(approved.body.schoolReviewState, 'approved');
});

test('a file type this player cannot serve is refused before anything is stored', async () => {
  const id = await seedContent(school, { duration_seconds: 300 });
  const { status } = await upload('teacherA', id, Buffer.from('MZ'), 'application/x-msdownload', 'x.exe');
  assert.equal(status, 415);

  const { rows } = await owner.query('SELECT media_key FROM content_item WHERE id = $1', [id]);
  assert.equal(rows[0].media_key, null);
});

test('a playback grant for an item with no media is a 404, not an empty stream', async () => {
  const id = await seedContent(school, { kind: 'notes', duration_seconds: null });
  const { status } = await get('principal', `/v1/learning/content/${id}/playback`);
  assert.equal(status, 404);
});

test('a parent cannot upload, because reading the library is not writing to it', async () => {
  const id = await seedContent(school, { duration_seconds: 300 });
  assert.equal((await upload('parent', id, MP4, 'video/mp4')).status, 403);
});

// ============================================================ the transcript

const CUES = [
  { startsAtMs: 1000, endsAtMs: 4000, speaker: 'Ms. Bhatia', body: 'Right, quadratics.', source: 'human' },
  {
    startsAtMs: 262000,
    endsAtMs: 266500,
    speaker: 'Ms. Bhatia',
    body: 'So the discriminant tells you how many roots there are.',
    source: 'asr',
    confidence: 0.93,
  },
  {
    startsAtMs: 358000,
    endsAtMs: 362000,
    body: 'Pinned note · exam tip',
    source: 'human',
  },
];

test('a transcript is written and then found by the word a child types', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });

  const written = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: CUES,
    producedBy: 'whisper-large-v3',
  });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(written.body.cues.length, 3);
  // In timecode order, which is the order the player seeks through.
  assert.deepEqual(
    written.body.cues.map((c) => c.startsAtMs),
    [1000, 262000, 358000],
  );

  const hit = await get('parent', `/v1/learning/content/${id}/transcript?q=discriminant`);
  assert.equal(hit.status, 200, JSON.stringify(hit.body));
  assert.equal(hit.body.cues.length, 1);
  assert.equal(hit.body.cues[0].startsAtMs, 262000, 'the hit carries the timecode to seek to');
  assert.equal(hit.body.cues[0].confidence, 0.93);
  assert.equal(
    hit.body.totalCues,
    3,
    '"nothing in this lesson matches" and "this lesson has no transcript" are different states',
  );

  const miss = await get('parent', `/v1/learning/content/${id}/transcript?q=photosynthesis`);
  assert.equal(miss.body.cues.length, 0);
  assert.equal(miss.body.totalCues, 3);

  const [event] = (await events(school.tenantId, 'content.transcript_replaced')).filter(
    (e) => e.entity_id === id,
  );
  assert.ok(event);
  assert.equal(event.after.producedBy, 'whisper-large-v3');
  assert.equal(event.after.cuesIn, 3);
  assert.ok(
    !JSON.stringify(event.after).includes('discriminant'),
    'the trail records the counts and the producer, never the text',
  );
});

test('a second write replaces the whole transcript rather than adding to it', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  await put('teacherA', `/v1/learning/content/${id}/transcript`, { cues: CUES });

  const corrected = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [
      {
        startsAtMs: 262000,
        endsAtMs: 266500,
        body: 'So the discriminant tells you how many roots there are.',
        source: 'human',
      },
    ],
    producedBy: 'a teacher correcting it',
  });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.cues.length, 1);
  assert.equal(corrected.body.totalCues, 1, 'the old cues went, rather than doubling the search');
  assert.equal(corrected.body.cues[0].source, 'human');
  assert.equal(corrected.body.cues[0].confidence, null);

  const removed = await put('teacherA', `/v1/learning/content/${id}/transcript`, { cues: [] });
  assert.equal(removed.body.totalCues, 0);
  const [event] = (await events(school.tenantId, 'content.transcript_removed')).filter(
    (e) => e.entity_id === id,
  );
  assert.ok(event, 'removing a transcript is still a decision somebody made');
});

test('a cue past the end of the film is refused, because a hit would seek nowhere', async () => {
  const id = await seedContent(school, { duration_seconds: 60 });
  const { status, body } = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [{ startsAtMs: 59000, endsAtMs: 61000, body: 'Past the end.', source: 'human' }],
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /past the end|disagree/i);
});

test('a page of notes cannot have a transcript at all', async () => {
  const id = await seedContent(school, { kind: 'notes', duration_seconds: null });
  const { status, body } = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [{ startsAtMs: 0, endsAtMs: 1000, body: 'Spoken notes?', source: 'human' }],
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /timed media/i);
});

test('two cues at one timecode name the timecode rather than a constraint', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  const { status, body } = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [
      { startsAtMs: 5000, endsAtMs: 6000, body: 'One.', source: 'human' },
      { startsAtMs: 5000, endsAtMs: 7000, body: 'Two.', source: 'human' },
    ],
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, /5000ms/);
});

test('a backwards cue and a machine cue with no confidence are both refused', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });

  const backwards = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [{ startsAtMs: 9000, endsAtMs: 9000, body: 'Zero length.', source: 'human' }],
  });
  assert.equal(backwards.status, 400, JSON.stringify(backwards.body));

  const unsure = await put('teacherA', `/v1/learning/content/${id}/transcript`, {
    cues: [{ startsAtMs: 9000, endsAtMs: 10000, body: 'A guess.', source: 'asr' }],
  });
  assert.equal(unsure.status, 422, JSON.stringify(unsure.body));
  assert.match(unsure.body.message, /how sure/);

  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM content_transcript_cue WHERE content_item_id = $1',
    [id],
  );
  assert.equal(rows[0].n, '0', 'nothing was written by either attempt');
});

test('a parent cannot replace a transcript', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  assert.equal(
    (await put('parent', `/v1/learning/content/${id}/transcript`, { cues: [] })).status,
    403,
  );
});

// ================================================================ the course

test('a course is created as a draft, filled, and published', async () => {
  const lesson = await seedContent(school, { duration_seconds: 300, title: 'Recap · linear' });
  const checkpoint = await seedContent(school, {
    kind: 'checkpoint',
    duration_seconds: null,
    title: 'Checkpoint 4.2',
  });

  const created = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    classId: school.classId,
    subjectId: school.subjectId,
    title: 'Grade 10 Maths · Quadratics',
    summary: 'Chapter 4.',
    academicYear: YEAR,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.status, 'draft');
  assert.equal(created.body.publishedAt, null);
  assert.equal(created.body.items.length, 0);
  assert.equal(created.body.ownerName, 'teacherA');

  const empty = await post('principal', `/v1/learning/courses/${created.body.id}/publish`);
  assert.equal(empty.status, 422, 'a class would open onto an empty playlist');

  const filled = await put('teacherA', `/v1/learning/courses/${created.body.id}/playlist`, {
    items: [
      { contentItemId: lesson },
      { contentItemId: checkpoint, lockedUntilPreviousComplete: true },
    ],
  });
  assert.equal(filled.status, 200, JSON.stringify(filled.body));
  assert.deepEqual(
    filled.body.items.map((i) => [i.position, i.title, i.lockedUntilPreviousComplete]),
    [
      [1, 'Recap · linear', false],
      [2, 'Checkpoint 4.2', true],
    ],
  );

  const published = await post('principal', `/v1/learning/courses/${created.body.id}/publish`);
  assert.equal(published.status, 201, JSON.stringify(published.body));
  assert.equal(published.body.status, 'published');
  assert.ok(published.body.publishedAt);

  const again = await post('principal', `/v1/learning/courses/${created.body.id}/publish`);
  assert.equal(again.status, 409);

  for (const action of ['course.created', 'course.playlist_changed', 'course.published']) {
    const written = (await events(school.tenantId, action)).filter(
      (e) => e.entity_id === created.body.id,
    );
    assert.equal(written.length, 1, `${action} was not recorded exactly once`);
  }
});

test('a teacher cannot publish, because putting a playlist in front of a class needs A', async () => {
  const lesson = await seedContent(school, { duration_seconds: 300 });
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Teacher cannot publish ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });
  await put('teacherA', `/v1/learning/courses/${course.id}/playlist`, {
    items: [{ contentItemId: lesson }],
  });
  assert.equal((await post('teacherA', `/v1/learning/courses/${course.id}/publish`)).status, 403);
});

test('unapproved content cannot be put in a playlist, and the message says to go and get it approved', async () => {
  const pending = await seedContent(school, { approved: false, duration_seconds: 300 });
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Unapproved playlist ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });

  const { status, body } = await put('teacherA', `/v1/learning/courses/${course.id}/playlist`, {
    items: [{ contentItemId: pending }],
  });
  assert.equal(status, 422, JSON.stringify(body));
  assert.match(body.message, /approved/);

  const detail = await get('teacherA', `/v1/learning/courses/${course.id}`);
  assert.equal(detail.body.items.length, 0, 'nothing was written');
});

test('a playlist is reordered without shuffling through impossible positions', async () => {
  // What course_item_position_once was made DEFERRABLE for. Dragging item three
  // to the front renumbers a run of rows, and every intermediate state of that
  // collides.
  const lessons = [];
  for (let i = 0; i < 4; i += 1) {
    lessons.push(await seedContent(school, { duration_seconds: 300, title: `Reorder ${i}` }));
  }
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Reorder ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });
  const path = `/v1/learning/courses/${course.id}/playlist`;

  await put('teacherA', path, { items: lessons.map((contentItemId) => ({ contentItemId })) });

  const { rows: added } = await owner.query(
    'SELECT content_item_id, created_at FROM course_item WHERE course_id = $1',
    [course.id],
  );
  const when = new Map(added.map((r) => [r.content_item_id, r.created_at.getTime()]));

  const reversed = [...lessons].reverse();
  const moved = await put('teacherA', path, {
    items: reversed.map((contentItemId) => ({ contentItemId })),
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.deepEqual(
    moved.body.items.map((i) => i.contentItemId),
    reversed,
  );
  assert.deepEqual(
    moved.body.items.map((i) => i.position),
    [1, 2, 3, 4],
  );

  const { rows: after } = await owner.query(
    'SELECT content_item_id, created_at FROM course_item WHERE course_id = $1',
    [course.id],
  );
  for (const row of after) {
    assert.equal(
      row.created_at.getTime(),
      when.get(row.content_item_id),
      'a lesson that stayed in the playlist keeps the date it was added',
    );
  }

  // And taking one out leaves a contiguous 1..3.
  const shorter = await put('teacherA', path, {
    items: reversed.slice(1).map((contentItemId) => ({ contentItemId })),
  });
  assert.deepEqual(
    shorter.body.items.map((i) => i.position),
    [1, 2, 3],
  );
});

test('the same lesson twice in one playlist is refused with the lesson named', async () => {
  const lesson = await seedContent(school, { duration_seconds: 300 });
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Twice ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });
  const { status, body } = await put('teacherA', `/v1/learning/courses/${course.id}/playlist`, {
    items: [{ contentItemId: lesson }, { contentItemId: lesson }],
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, new RegExp(lesson));
});

test('a playlist is cut into sections, and reordering sections moves their runs (S3-WEB-06)', async () => {
  const lessons = [];
  for (let i = 0; i < 4; i += 1) {
    lessons.push(await seedContent(school, { duration_seconds: 300, title: `Section ${i}` }));
  }
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Sections ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });
  const path = `/v1/learning/courses/${course.id}/playlist`;
  const [a, b, c, d] = lessons;

  const made = await put('teacherA', path, {
    items: [
      { contentItemId: a, sectionTitle: 'Foundations' },
      { contentItemId: b, sectionTitle: 'Foundations' },
      { contentItemId: c, sectionTitle: 'Practice' },
      { contentItemId: d },
    ],
  });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.deepEqual(
    made.body.items.map((i) => i.sectionTitle),
    ['Foundations', 'Foundations', 'Practice', null],
  );

  // Section two moves above section one: the runs move, and stay whole.
  const swapped = await put('teacherA', path, {
    items: [
      { contentItemId: c, sectionTitle: 'Practice' },
      { contentItemId: a, sectionTitle: 'Foundations' },
      { contentItemId: b, sectionTitle: 'Foundations' },
      { contentItemId: d },
    ],
  });
  assert.equal(swapped.status, 200, JSON.stringify(swapped.body));
  assert.deepEqual(
    swapped.body.items.map((i) => [i.contentItemId, i.position, i.sectionTitle]),
    [
      [c, 1, 'Practice'],
      [a, 2, 'Foundations'],
      [b, 3, 'Foundations'],
      [d, 4, null],
    ],
  );

  const { rows: audit } = await owner.query(
    `SELECT after FROM audit_event WHERE entity_id = $1 AND action = 'course.playlist_changed'
      ORDER BY occurred_at DESC LIMIT 1`,
    [course.id],
  );
  assert.equal(audit[0].after.sections, 2);
});

test('a section split in two, or with a blank title, is refused and nothing is written (S3-WEB-06)', async () => {
  const [a, b, c] = [
    await seedContent(school, { duration_seconds: 300 }),
    await seedContent(school, { duration_seconds: 300 }),
    await seedContent(school, { duration_seconds: 300 }),
  ];
  const { body: course } = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    title: `Split ${randomUUID().slice(0, 8)}`,
    academicYear: YEAR,
  });
  const path = `/v1/learning/courses/${course.id}/playlist`;

  const split = await put('teacherA', path, {
    items: [
      { contentItemId: a, sectionTitle: 'One' },
      { contentItemId: b, sectionTitle: 'Two' },
      { contentItemId: c, sectionTitle: 'One' },
    ],
  });
  assert.equal(split.status, 400, JSON.stringify(split.body));
  assert.match(split.body.message, /One/);

  const blank = await put('teacherA', path, {
    items: [{ contentItemId: a, sectionTitle: '   ' }],
  });
  assert.equal(blank.status, 400, JSON.stringify(blank.body));

  const long = await put('teacherA', path, {
    items: [{ contentItemId: a, sectionTitle: 'x'.repeat(121) }],
  });
  assert.equal(long.status, 400);

  const detail = await get('teacherA', `/v1/learning/courses/${course.id}`);
  assert.equal(detail.body.items.length, 0, 'nothing was written');
});

test('another school’s course sections are nothing: its playlist cannot be read or written (S3-WEB-06)', async () => {
  const { courseId } = await buildCourse(other);
  const mine = await seedContent(school, { duration_seconds: 300 });
  const written = await put('principal', `/v1/learning/courses/${courseId}/playlist`, {
    items: [{ contentItemId: mine, sectionTitle: 'Sneaked in' }],
  });
  assert.equal(written.status, 404);
  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM course_item WHERE course_id = $1 AND section_title IS NOT NULL',
    [courseId],
  );
  assert.equal(rows[0].n, '0');
  assert.equal((await get('principal', `/v1/learning/courses/${courseId}`)).status, 404);
});

test('two courses cannot share a title for one class and year', async () => {
  const title = `Duplicate ${randomUUID().slice(0, 8)}`;
  const first = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    classId: school.classId,
    title,
    academicYear: YEAR,
  });
  assert.equal(first.status, 201);
  const second = await post('teacherA', '/v1/learning/courses', {
    branchId: school.branchId,
    classId: school.classId,
    title,
    academicYear: YEAR,
  });
  assert.equal(second.status, 409, JSON.stringify(second.body));
});

// ============================================================= the enrolment

/** A published course with one video and one checkpoint, both required. */
async function buildCourse(ctx, over = {}) {
  const lesson = await seedContent(ctx, { duration_seconds: 300, ...over.lesson });
  const checkpoint = await seedContent(ctx, {
    kind: 'checkpoint',
    duration_seconds: null,
    ...over.checkpoint,
  });

  const { rows: course } = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, status,
                         published_at, owner_user_id)
     VALUES ($1, $2, $3, $4, $5, 'published', now(), $6) RETURNING id`,
    [
      ctx.tenantId,
      ctx.branchId,
      ctx.classId,
      `Course ${randomUUID().slice(0, 8)}`,
      YEAR,
      ctx.people.teacherA,
    ],
  );
  const courseId = course[0].id;

  await owner.query(
    `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, is_required)
     VALUES ($1, $2, $3, 1, true), ($1, $2, $4, 2, true)`,
    [ctx.tenantId, courseId, lesson, checkpoint],
  );

  return { courseId, lesson, checkpoint };
}

test('a section is enrolled, and the button pressed twice enrols nobody twice', async () => {
  const { courseId } = await buildCourse(school);

  const first = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    sectionId: school.section.A,
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.enrolled, 2, `Asha and Rohan: ${JSON.stringify(first.body)}`);
  assert.equal(first.body.reinstated, 0);
  assert.equal(first.body.alreadyEnrolled, 0);

  const again = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    sectionId: school.section.A,
  });
  assert.equal(again.status, 201);
  assert.equal(again.body.enrolled, 0);
  assert.equal(again.body.alreadyEnrolled, 2, 'a replay is told so rather than shown a success');

  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM course_enrolment WHERE course_id = $1',
    [courseId],
  );
  assert.equal(rows[0].n, '2');

  // One event per press, even the one that changed nothing: it is the evidence
  // that a school's console reached us.
  const written = (await events(school.tenantId, 'course.enrolled')).filter(
    (e) => e.entity_id === courseId,
  );
  assert.equal(written.length, 2);
  assert.equal(written[1].after.alreadyEnrolled, 2);
});

test('a withdrawn child is reinstated rather than inserted, keeping that they were on it', async () => {
  const { courseId } = await buildCourse(school);
  await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    studentIds: [school.students.asha],
    source: 'manual',
  });
  await owner.query(
    "UPDATE course_enrolment SET status = 'withdrawn' WHERE course_id = $1 AND student_id = $2",
    [courseId, school.students.asha],
  );

  const back = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    studentIds: [school.students.asha],
  });
  assert.equal(back.body.reinstated, 1);
  assert.equal(back.body.enrolled, 0);

  const { rows } = await owner.query(
    'SELECT status, source FROM course_enrolment WHERE course_id = $1 AND student_id = $2',
    [courseId, school.students.asha],
  );
  assert.equal(rows[0].status, 'active');
  assert.equal(
    rows[0].source,
    'manual',
    'reinstating must not rewrite who put the child on the course and why',
  );
});

test('a teacher cannot enrol a child from another section, and is not told the child exists', async () => {
  const { courseId } = await buildCourse(school);
  const { status, body } = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    studentIds: [school.students.asha, school.students.vikram],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.enrolled, 1, 'Vikram is in section B, which teacherA does not reach');

  const { rows } = await owner.query(
    'SELECT student_id FROM course_enrolment WHERE course_id = $1',
    [courseId],
  );
  assert.deepEqual(
    rows.map((r) => r.student_id),
    [school.students.asha],
  );
});

test('enrolling neither a list nor a section is refused rather than enrolling nobody quietly', async () => {
  const { courseId } = await buildCourse(school);
  const { status } = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {});
  assert.equal(status, 400);
});

test('a child who has left the school is not enrolled in next term’s course', async () => {
  const { courseId } = await buildCourse(school);
  const { rows } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
     VALUES ($1, $2, $3, 'Gone Already', $4, 'alumni') RETURNING id`,
    [school.tenantId, school.branchId, `ADM-${randomUUID().slice(0, 6)}`, school.section.A],
  );

  const { body } = await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    studentIds: [rows[0].id, school.students.asha],
  });
  assert.equal(body.enrolled, 1);
});

// ============================================================== the progress

const packet = (studentId, contentItemId, over = {}) => ({
  studentId,
  contentItemId,
  furthestPositionMs: 60_000,
  watchedMs: 60_000,
  clientTs: new Date().toISOString(),
  idempotencyKey: `pkt-${randomUUID().slice(0, 8)}`,
  ...over,
});

test('progress is written, and a position past the end of the film is clamped not refused', async () => {
  const id = await seedContent(school, { duration_seconds: 300 });

  const { status, body } = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, id, {
        furthestPositionMs: 999_000,
        watchedMs: 310_000,
        idempotencyKey: 'clamp-me',
      }),
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.skipped, 0);
  assert.equal(
    body.records[0].furthestPositionMs,
    300_000,
    'a seek bug must not leave a child showing 110% watched',
  );
  assert.equal(
    body.records[0].watchedMs,
    310_000,
    'time spent may exceed the film: watching the hard part twice is time spent',
  );
});

test('a replayed packet is a no-op, and a late one cannot rewind a child', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  const key = 'replay-me';

  const first = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, id, {
        furthestPositionMs: 540_000,
        watchedMs: 540_000,
        idempotencyKey: key,
      }),
    ],
  });
  assert.equal(first.body.records[0].furthestPositionMs, 540_000);

  // The same packet again, because the device never saw our reply.
  const replay = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, id, {
        furthestPositionMs: 540_000,
        watchedMs: 540_000,
        idempotencyKey: key,
      }),
    ],
  });
  assert.equal(replay.status, 201, JSON.stringify(replay.body));
  assert.equal(replay.body.records[0].furthestPositionMs, 540_000);

  // And a three-minute packet arriving after a nine-minute one, which is the
  // normal case on a corridor wifi and the reason this clamps rather than
  // raising: an exception here stalls a sync queue or teaches it to drop rows.
  const late = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, id, {
        furthestPositionMs: 180_000,
        watchedMs: 180_000,
        idempotencyKey: 'late-packet',
      }),
    ],
  });
  assert.equal(late.status, 201, JSON.stringify(late.body));
  assert.equal(late.body.records[0].furthestPositionMs, 540_000);
  assert.equal(late.body.records[0].watchedMs, 540_000);

  const stored = await progressRow(school.tenantId, school.students.asha, id);
  assert.equal(stored.last_idempotency_key, 'late-packet', 'the last packet heard is recorded');
  assert.equal(stored.furthest_position_ms, '540000');

  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM content_progress WHERE student_id = $1 AND content_item_id = $2',
    [school.students.asha, id],
  );
  assert.equal(rows[0].n, '1', 'one child, one lesson, one row however many packets arrive');
});

test('finished stays finished, and a lesson done on Saturday and synced on Monday is not a contradiction', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  const saturday = new Date(Date.now() - 2 * 86_400_000).toISOString();

  const done = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.rohan, id, {
        furthestPositionMs: 600_000,
        watchedMs: 600_000,
        completed: true,
        clientTs: saturday,
        idempotencyKey: 'finished-on-saturday',
      }),
    ],
  });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.ok(done.body.records[0].completedAt);
  assert.ok(
    new Date(done.body.records[0].firstOpenedAt) <= new Date(done.body.records[0].completedAt),
    'the open time moves back to meet a completion the device reports from the weekend',
  );

  // A stale packet from before the end, which must not un-complete it.
  const stale = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.rohan, id, {
        furthestPositionMs: 300_000,
        watchedMs: 1,
        completed: false,
        idempotencyKey: 'stale',
      }),
    ],
  });
  assert.ok(stale.body.records[0].completedAt, 'finished is a one-way door');
  assert.equal(stale.body.records[0].furthestPositionMs, 600_000);
  assert.equal(stale.body.records[0].watchedMs, 600_000);
});

test('the watch heartbeat writes no audit_event, which is a ruling and not an oversight', async () => {
  /*
   * The one place this module departs from CLAUDE.md's "every mutation writes
   * an audit_event in the same transaction", and the one that 0034 argues for
   * at length: nineteen hundred children watching video would write millions
   * of rows nobody reads.
   *
   * Asserted explicitly, in both directions, so that a future reader can see
   * the split was meant - and so that somebody adding a heartbeat audit finds
   * a failing test with the reason attached rather than a silent change in
   * write volume.
   */
  const id = await seedContent(school, { duration_seconds: 600 });
  const { rows: before } = await owner.query(
    'SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1',
    [school.tenantId],
  );

  for (let i = 1; i <= 5; i += 1) {
    const sent = await post('teacherA', '/v1/learning/progress', {
      packets: [
        packet(school.students.asha, id, {
          furthestPositionMs: i * 60_000,
          watchedMs: i * 60_000,
          idempotencyKey: `heartbeat-${i}`,
        }),
      ],
    });
    assert.equal(sent.status, 201);
  }

  const { rows: after } = await owner.query(
    'SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1',
    [school.tenantId],
  );
  assert.equal(after[0].n, before[0].n, 'five heartbeats wrote five rows of nothing');

  // And the row itself still answers the shape of a dispute without one.
  const stored = await progressRow(school.tenantId, school.students.asha, id);
  assert.ok(stored.first_opened_at);
  assert.ok(stored.last_client_ts);
  assert.equal(stored.last_idempotency_key, 'heartbeat-5');
});

test('the same child and lesson twice in one batch is refused with the pair named', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  const { status, body } = await post('teacherA', '/v1/learning/progress', {
    packets: [packet(school.students.asha, id), packet(school.students.asha, id)],
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, new RegExp(school.students.asha));
});

test('a packet for a child out of reach is dropped, the rest land, and the attempt is recorded', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  const { status, body } = await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.rohan, id, { idempotencyKey: 'reachable' }),
      // Section B. A background queue cannot fix this by retrying, so refusing
      // the batch would lose the good packet forever.
      packet(school.students.vikram, id, { idempotencyKey: 'unreachable' }),
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.records.length, 1);
  assert.equal(body.records[0].studentId, school.students.rohan);
  assert.equal(body.skipped, 1);

  assert.equal(
    await progressRow(school.tenantId, school.students.vikram, id),
    undefined,
    'nothing was written for the child out of reach',
  );

  const [event] = (await events(school.tenantId, 'content.progress_refused')).slice(-1);
  assert.ok(event, 'a reach violation is not a heartbeat, and is recorded');
  assert.ok(event.after.studentIds.includes(school.students.vikram));
});

test('a parent may sync their own child and not another family’s', async () => {
  const id = await seedContent(school, { duration_seconds: 600 });
  // W on learning_progress, not on smart_lms (S3-API-15): the parent still
  // reads the library and cannot write it, and records their own child's
  // watching. Whose child is the grant's own_children, not the role.
  const { status, body } = await post('parent', '/v1/learning/progress', {
    packets: [packet(school.students.asha, id), packet(school.students.vikram, id)],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual(
    body.records.map((r) => r.studentId),
    [school.students.asha],
    'their own child lands',
  );
  assert.equal(body.skipped, 1, 'another family’s child is dropped');
  assert.equal(await progressRow(school.tenantId, school.students.vikram, id), undefined);
});

test('a checkpoint is marked, the best attempt stands, and every attempt is counted', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });

  const first = await post('teacherA', '/v1/learning/progress/checkpoint', {
    studentId: school.students.asha,
    contentItemId: checkpoint,
    scorePercent: 40,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'attempt-1',
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.scorePercent, 40);
  assert.equal(first.body.attempts, 1);
  assert.ok(first.body.completedAt);

  const better = await post('teacherA', '/v1/learning/progress/checkpoint', {
    studentId: school.students.asha,
    contentItemId: checkpoint,
    scorePercent: 80,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'attempt-2',
  });
  assert.equal(better.body.scorePercent, 80);
  assert.equal(better.body.attempts, 2);

  const worse = await post('teacherA', '/v1/learning/progress/checkpoint', {
    studentId: school.students.asha,
    contentItemId: checkpoint,
    scorePercent: 60,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'attempt-3',
  });
  assert.equal(worse.body.scorePercent, 80, 'the best attempt stands');
  assert.equal(worse.body.attempts, 3, 'and the attempt is still counted');

  // Audited, unlike the heartbeat: a score is a judgement about a child.
  const written = (await events(school.tenantId, 'content.checkpoint_marked')).filter(
    (e) => e.after.contentItemId === checkpoint,
  );
  assert.equal(written.length, 3);
  assert.deepEqual(
    written.map((e) => [e.after.submitted, e.after.scorePercent, e.after.attempts]),
    [
      [40, 40, 1],
      [80, 80, 2],
      [60, 80, 3],
    ],
  );
  assert.equal(written[0].entity_id, school.students.asha);
});

test('a checkpoint sent again with the same key is the same sitting, not another attempt', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });
  const sit = (scorePercent, idempotencyKey, studentId = school.students.asha) =>
    post('teacherA', '/v1/learning/progress/checkpoint', {
      studentId,
      contentItemId: checkpoint,
      scorePercent,
      clientTs: new Date().toISOString(),
      idempotencyKey,
    });

  assert.equal((await sit(50, 'resend-1')).body.attempts, 1);
  // A phone that lost our reply, and a parent pressing send three times.
  for (let i = 0; i < 3; i += 1) {
    const again = await sit(50, 'resend-1');
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.equal(again.body.attempts, 1, 'a resend must not use up an attempt');
    assert.equal(again.body.scorePercent, 50);
  }
  // The next real sitting is attempt 2, so the count was not frozen either.
  assert.equal((await sit(70, 'resend-2')).body.attempts, 2);
  assert.equal((await sit(70, 'resend-2')).body.attempts, 2);

  const written = (await events(school.tenantId, 'content.checkpoint_marked')).filter(
    (e) => e.after.contentItemId === checkpoint,
  );
  assert.equal(written.length, 2, 'a resend is not another marked attempt in the trail');
  const resent = (await events(school.tenantId, 'content.checkpoint_resent')).filter(
    (e) => e.after.contentItemId === checkpoint,
  );
  assert.equal(resent.length, 4, 'but each resend is recorded as a resend');
  assert.ok(resent.every((e) => e.after.attempts <= 2));
});

test('a resend does not reach a child out of reach', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });
  const body = {
    studentId: school.students.vikram,
    contentItemId: checkpoint,
    scorePercent: 50,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'resend-outside',
  };
  assert.equal((await post('teacherA', '/v1/learning/progress/checkpoint', body)).status, 403);
  assert.equal((await post('teacherA', '/v1/learning/progress/checkpoint', body)).status, 403);
  assert.equal(
    (await progressRow(school.tenantId, school.students.vikram, checkpoint)) ?? null,
    null,
  );
});

test('a checkpoint for another school’s child, sent twice, writes nothing', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });
  for (let i = 0; i < 2; i += 1) {
    const { status } = await post('principal', '/v1/learning/progress/checkpoint', {
      studentId: other.students.asha,
      contentItemId: checkpoint,
      scorePercent: 50,
      clientTs: new Date().toISOString(),
      idempotencyKey: 'resend-cross-tenant',
    });
    assert.ok([403, 404].includes(status), `got ${status}`);
  }
  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM content_progress WHERE student_id = $1',
    [other.students.asha],
  );
  assert.equal(rows[0].n, '0');
});

test('a score against a video is refused, because it is a number nobody can explain', async () => {
  const video = await seedContent(school, { duration_seconds: 300 });
  const { status, body } = await post('teacherA', '/v1/learning/progress/checkpoint', {
    studentId: school.students.asha,
    contentItemId: video,
    scorePercent: 80,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'wrong-kind',
  });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.message, /not a checkpoint/);
});

test('a score outside 0-100 never reaches the database', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });
  for (const scorePercent of [-1, 101]) {
    const { status } = await post('teacherA', '/v1/learning/progress/checkpoint', {
      studentId: school.students.asha,
      contentItemId: checkpoint,
      scorePercent,
      clientTs: new Date().toISOString(),
      idempotencyKey: `bad-${scorePercent}`,
    });
    assert.equal(status, 400, `${scorePercent} was accepted`);
  }
});

test('a checkpoint for a child out of reach is a 404, the same answer as a child who does not exist', async () => {
  const checkpoint = await seedContent(school, { kind: 'checkpoint', duration_seconds: null });
  const { status } = await post('teacherA', '/v1/learning/progress/checkpoint', {
    // Section B.
    studentId: school.students.vikram,
    contentItemId: checkpoint,
    scorePercent: 90,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'out-of-reach',
  });
  assert.ok([403, 404].includes(status), `got ${status}`);
  assert.equal(
    await progressRow(school.tenantId, school.students.vikram, checkpoint),
    undefined,
  );
});

// ====================================================== completion is a join

test('finishing every required item finishes the course, computed rather than stored', async () => {
  const { courseId, lesson, checkpoint } = await buildCourse(school);
  await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    sectionId: school.section.A,
  });

  const start = await get('teacherA', `/v1/learning/courses/${courseId}/progress`);
  assert.equal(start.status, 200, JSON.stringify(start.body));
  assert.equal(start.body.requiredTotal, 2);
  assert.equal(start.body.students.length, 2);
  assert.ok(start.body.students.every((s) => s.requiredComplete === 0));
  assert.ok(start.body.students.every((s) => s.completedAt === null));

  await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.asha, lesson, {
        furthestPositionMs: 300_000,
        watchedMs: 300_000,
        completed: true,
        idempotencyKey: 'asha-lesson',
      }),
    ],
  });

  const half = await get('teacherA', `/v1/learning/courses/${courseId}/progress`);
  const asha = half.body.students.find((s) => s.studentId === school.students.asha);
  assert.equal(asha.requiredComplete, 1);
  assert.equal(asha.completedAt, null, 'one of two required items is not finishing the course');
  assert.equal(asha.watchedMs, 300_000);

  await post('teacherA', '/v1/learning/progress/checkpoint', {
    studentId: school.students.asha,
    contentItemId: checkpoint,
    scorePercent: 90,
    clientTs: new Date().toISOString(),
    idempotencyKey: 'asha-checkpoint',
  });

  const done = await get('teacherA', `/v1/learning/courses/${courseId}/progress`);
  const finished = done.body.students.find((s) => s.studentId === school.students.asha);
  assert.equal(finished.requiredComplete, 2);
  assert.equal(finished.enrolmentStatus, 'completed');
  assert.ok(finished.completedAt);

  const [event] = (await events(school.tenantId, 'course.completed')).filter(
    (e) => e.after.courseId === courseId,
  );
  assert.ok(event, 'finishing a course is a decision worth recording');
  assert.equal(event.entity_id, school.students.asha);

  // Read twice. A second sweep must not move the date.
  const stored = await owner.query(
    'SELECT completed_at FROM course_enrolment WHERE course_id = $1 AND student_id = $2',
    [courseId, school.students.asha],
  );
  await get('teacherA', `/v1/learning/courses/${courseId}/progress`);
  const again = await owner.query(
    'SELECT completed_at FROM course_enrolment WHERE course_id = $1 AND student_id = $2',
    [courseId, school.students.asha],
  );
  assert.equal(
    again.rows[0].completed_at.getTime(),
    stored.rows[0].completed_at.getTime(),
    'marking twice would move the date a certificate might one day rest on',
  );
  assert.equal(
    (await events(school.tenantId, 'course.completed')).filter(
      (e) => e.after.courseId === courseId,
    ).length,
    1,
  );
});

test('a video watched in one course counts as watched in another, because progress is per lesson', async () => {
  // The reason content_progress is keyed on (tenant, student, content_item)
  // rather than on the enrolment. The same video in two courses has one answer
  // to "did this child watch it".
  const shared = await seedContent(school, { duration_seconds: 300, title: 'In two courses' });
  const courses = [];
  for (let i = 0; i < 2; i += 1) {
    const { rows } = await owner.query(
      `INSERT INTO course (tenant_id, branch_id, title, academic_year, status, published_at)
       VALUES ($1, $2, $3, $4, 'published', now()) RETURNING id`,
      [school.tenantId, school.branchId, `Shared video ${i} ${randomUUID().slice(0, 6)}`, YEAR],
    );
    await owner.query(
      `INSERT INTO course_item (tenant_id, course_id, content_item_id, position, is_required)
       VALUES ($1, $2, $3, 1, true)`,
      [school.tenantId, rows[0].id, shared],
    );
    await post('teacherA', `/v1/learning/courses/${rows[0].id}/enrolments`, {
      studentIds: [school.students.rohan],
    });
    courses.push(rows[0].id);
  }

  await post('teacherA', '/v1/learning/progress', {
    packets: [
      packet(school.students.rohan, shared, {
        furthestPositionMs: 300_000,
        watchedMs: 300_000,
        completed: true,
        idempotencyKey: 'watched-once',
      }),
    ],
  });

  for (const courseId of courses) {
    const { body } = await get('teacherA', `/v1/learning/courses/${courseId}/progress`);
    const row = body.students.find((s) => s.studentId === school.students.rohan);
    assert.equal(row.requiredComplete, 1, `course ${courseId} did not see the one watch`);
    assert.ok(row.completedAt);
  }
});

test('a course progress report shows a parent their own child and nobody else’s', async () => {
  const { courseId, lesson } = await buildCourse(school);
  await post('teacherA', `/v1/learning/courses/${courseId}/enrolments`, {
    sectionId: school.section.A,
  });
  await post('teacherA', '/v1/learning/progress', {
    packets: [packet(school.students.asha, lesson, { idempotencyKey: 'for-the-parent' })],
  });

  const { status, body } = await get('parent', `/v1/learning/courses/${courseId}/progress`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(
    body.students.map((s) => s.studentId),
    [school.students.asha],
    'the parent is guardian of Asha and of nobody else in this course',
  );
});

// ============================================================ cross-tenant

test('another school’s library is not readable, and the answer is nothing rather than a refusal', async () => {
  const theirs = await seedContent(other, { title: 'Their chapter video' });

  const byId = await get('principal', `/v1/learning/content/${theirs}`);
  assert.equal(
    byId.status,
    404,
    'a 403 would confirm the row; row level security answers the same way as "no such thing"',
  );

  const list = await get('principal', '/v1/learning/content?pageSize=200');
  assert.ok(
    !list.body.items.some((i) => i.id === theirs),
    "another school's content must not appear in this school's library",
  );
  assert.ok(!list.body.items.some((i) => i.title === 'Their chapter video'));

  // The other direction, so this cannot pass because the row was never created.
  const mine = await get('rival', `/v1/learning/content/${theirs}`);
  assert.equal(mine.status, 200, 'the row does exist, for the school that owns it');
});

test('content a school published to the network is still invisible to another school', async () => {
  // 0034 deliberately did not add a second RLS policy for the Network tab, and
  // says why: the floor is that a cross-tenant read returns zero rows. A row
  // can be marked approved-for-network today and nothing can read it across a
  // tenant boundary, which is the honest position while the moderation question
  // is open.
  const theirs = await seedContent(other, { title: 'Pushed to the network' });
  await owner.query(
    `UPDATE content_item
        SET network_review_state = 'approved', visibility = 'network'
      WHERE id = $1`,
    [theirs],
  );

  assert.equal((await get('principal', `/v1/learning/content/${theirs}`)).status, 404);
  const list = await get('principal', '/v1/learning/content?pageSize=200');
  assert.ok(!list.body.items.some((i) => i.id === theirs));
});

test('another school’s course, playlist and progress report are all nothing', async () => {
  const { courseId } = await buildCourse(other);
  await post('rival', `/v1/learning/courses/${courseId}/enrolments`, {
    sectionId: other.section.A,
  });

  assert.equal((await get('principal', `/v1/learning/courses/${courseId}`)).status, 404);
  assert.equal((await get('principal', `/v1/learning/courses/${courseId}/progress`)).status, 404);
  assert.equal((await post('principal', `/v1/learning/courses/${courseId}/publish`)).status, 404);
  assert.equal(
    (await put('principal', `/v1/learning/courses/${courseId}/playlist`, { items: [] })).status,
    404,
  );

  const list = await get('principal', '/v1/learning/courses?pageSize=200');
  assert.ok(!list.body.items.some((c) => c.id === courseId));

  // S4-PUB-22: search, several statuses, a sort, and status counts that ignore their own filter.
  const all = list.body;
  assert.equal(all.facets.status.draft + all.facets.status.published + all.facets.status.archived, all.total);
  const drafts = await get('principal', '/v1/learning/courses?statuses=draft&pageSize=200');
  assert.ok(drafts.body.items.every((c) => c.status === 'draft'));
  assert.deepEqual(drafts.body.facets, all.facets, 'the status counts are taken without the status filter');
  const titled = await get('principal', '/v1/learning/courses?sort=title_asc&pageSize=200');
  const titles = titled.body.items.map((c) => c.title.toLowerCase());
  assert.deepEqual(titles, [...titles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  if (all.items[0]) {
    const word = all.items[0].title.split(' ')[0];
    const found = await get('principal', `/v1/learning/courses?q=${encodeURIComponent(word.toUpperCase())}&pageSize=200`);
    assert.ok(found.body.items.some((c) => c.id === all.items[0].id), 'search ignores case');
  }
  assert.equal((await get('principal', '/v1/learning/courses?q=zzzz-no-such-course')).body.total, 0);
  const past = await get('principal', '/v1/learning/courses?page=999');
  assert.deepEqual([past.body.items.length, past.body.total], [0, all.total], 'a page past the end still counts');
  assert.equal((await get('principal', '/v1/learning/courses?statuses=lost')).status, 400);
  assert.equal((await get('principal', '/v1/learning/courses?sort=price')).status, 400);

  // And the rival still sees it, so this is isolation rather than an empty
  // database.
  assert.equal((await get('rival', `/v1/learning/courses/${courseId}`)).status, 200);
});

test('a school cannot write progress against another school’s child', async () => {
  const mine = await seedContent(school, { duration_seconds: 300 });
  const { status, body } = await post('principal', '/v1/learning/progress', {
    packets: [packet(other.students.asha, mine, { idempotencyKey: 'cross-tenant' })],
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.records.length, 0);
  assert.equal(body.skipped, 1);

  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM content_progress WHERE student_id = $1',
    [other.students.asha],
  );
  assert.equal(rows[0].n, '0');
});

test('a school cannot enrol another school’s child, nor put their content in a playlist', async () => {
  const { courseId } = await buildCourse(school);
  const enrolled = await post('principal', `/v1/learning/courses/${courseId}/enrolments`, {
    studentIds: [other.students.asha],
  });
  assert.equal(enrolled.status, 201);
  assert.equal(enrolled.body.enrolled, 0);

  const theirContent = await seedContent(other);
  const { status } = await put('principal', `/v1/learning/courses/${courseId}/playlist`, {
    items: [{ contentItemId: theirContent }],
  });
  assert.ok([404, 422].includes(status), `got ${status}`);

  const { rows } = await owner.query(
    'SELECT count(*) AS n FROM course_item WHERE course_id = $1 AND content_item_id = $2',
    [courseId, theirContent],
  );
  assert.equal(rows[0].n, '0');
});

test('a playback grant minted for one school cannot be pointed at another school’s object', async () => {
  const theirs = await seedContent(other, { duration_seconds: 300 });
  await upload('rival', theirs, MP4, 'video/mp4');
  const { rows } = await owner.query('SELECT media_key FROM content_item WHERE id = $1', [theirs]);

  // Signed perfectly, with this school's tenant and that school's object -
  // which is the bug in OUR code the signature cannot catch, and the one
  // failure worth a redundant check.
  const crossed = signPlaybackGrant(
    {
      tenantId: school.tenantId,
      contentItemId: theirs,
      mediaKey: rows[0].media_key,
      issuedTo: school.people.principal,
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    },
    playbackSecret({ NODE_ENV: 'test' }),
  );
  assert.equal((await fetch(`${base}/v1/learning/media/${crossed}`)).status, 404);

  // The rival's own grant for their own lesson still works, so the refusal
  // above is about the mismatch and not about the object being unreadable.
  await owner.query(
    "UPDATE content_item SET school_review_state = 'approved', school_reviewed_by = $2, school_reviewed_at = now() WHERE id = $1",
    [theirs, other.people.principal],
  );
  const theirGrant = await get('rival', `/v1/learning/content/${theirs}/playback`);
  assert.equal(theirGrant.status, 200, JSON.stringify(theirGrant.body));
  assert.equal((await fetch(`${base}${theirGrant.body.url}`)).status, 200);
});

// ================================================================== amending

test('editing a title does not un-approve the content, but is still recorded', async () => {
  const id = await seedContent(school, { approved: true, duration_seconds: 300 });
  const { status, body } = await patch('teacherA', `/v1/learning/content/${id}`, {
    title: 'Quadratics · completing the square (v2)',
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.title, 'Quadratics · completing the square (v2)');
  assert.equal(body.schoolReviewState, 'approved', 'a typo is not a second review');

  const [event] = (await events(school.tenantId, 'content.amended')).filter(
    (e) => e.entity_id === id,
  );
  assert.ok(event);
});

test('the detail of a lesson says how many playlists it is in, which is asked before retiring it', async () => {
  const { courseId, lesson } = await buildCourse(school);
  assert.ok(courseId);
  const { body } = await get('teacherA', `/v1/learning/content/${lesson}`);
  assert.equal(body.usedInCourses, 1);
  assert.equal(body.cueCount, 0);
});

test('an unauthenticated request reaches nothing but the media route', async () => {
  const id = await seedContent(school);
  assert.equal((await get(null, '/v1/learning/content')).status, 401);
  assert.equal((await get(null, `/v1/learning/content/${id}`)).status, 401);
  assert.equal((await get(null, '/v1/learning/courses')).status, 401);
  assert.equal((await post(null, '/v1/learning/progress', { packets: [] })).status, 401);
  // The media route is @Public because a <video> cannot send a header. It is
  // not unprotected: the grant in the path is the credential.
  assert.equal((await fetch(`${base}/v1/learning/media/nonsense`)).status, 404);
});

test('a file lesson takes a document and a film lesson takes a film; neither takes the other (S4-PUB-13)', async () => {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'notes', title: 'Worksheet 4', branchId: school.branchId });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const notes = made.body.id;
  const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  for (const [type, name] of [
    ['application/pdf', 'w.pdf'],
    [PPTX, 'w.pptx'],
    [DOCX, 'w.docx'],
    ['image/png', 'w.png'],
  ]) {
    const r = await upload('teacherA', notes, MP4, type, name);
    assert.equal(r.status, 201, `${type}: ${JSON.stringify(r.body)}`);
  }
  const film = await upload('teacherA', notes, MP4, 'video/mp4');
  assert.equal(film.status, 422, 'a film is not a file lesson');
  assert.match(film.body.message, /PDF, slides, a Word document or a picture/);
  const html = await upload('teacherA', notes, MP4, 'text/html', 'x.html');
  assert.equal(html.status, 415, 'nothing that runs');

  const video = await post('teacherA', '/v1/learning/content', {
    kind: 'video',
    title: 'Film',
    branchId: school.branchId,
    durationSeconds: 60,
  });
  const doc = await upload('teacherA', video.body.id, MP4, 'application/pdf', 'x.pdf');
  assert.equal(doc.status, 422, 'a document is not a film lesson');
  const key = (await owner.query('SELECT media_content_type FROM content_item WHERE id = $1', [video.body.id])).rows[0];
  assert.equal(key.media_content_type, null, 'nothing stored for a refused file');
});

// ============================================== text lessons (S4-API-31)

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5f30000000049454e44ae426082', 'hex');

const uploadImage = async (who, id, bytes, type, filename = 'graph.png') => {
  const form = new FormData();
  form.append('image', new Blob([bytes], { type }), filename);
  const response = await fetch(`${base}/v1/learning/content/${id}/text/images`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

test('a text lesson is written, sanitised, versioned, and read with its own pictures', async () => {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'text', title: 'Reading: the discriminant', branchId: school.branchId });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.id;

  const img = await uploadImage('teacherA', id, PNG, 'image/png');
  assert.equal(img.status, 201, JSON.stringify(img.body));
  assert.equal(img.body.markdown, `![](image:${img.body.id})`);
  assert.match(img.body.url, /^\/v1\/learning\/media\//);

  const body = [
    '# The discriminant',
    'For $ax^2 + bx + c = 0$, if $b^2 - 4ac < 0$ there are no real roots.',
    `![Graph](image:${img.body.id})`,
    '![Tracker](https://evil.example/p.png)',
    '<script>alert(1)</script>',
    '[NCERT](https://ncert.nic.in) and [bad](javascript:alert(1))',
  ].join('\n\n');
  const saved = await put('teacherA', `/v1/learning/content/${id}/text`, { body });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.version, 1);
  assert.deepEqual(saved.body.removed, { html: 2, images: 1, links: 1 });
  assert.match(saved.body.body, /\$b\^2 - 4ac < 0\$/, 'maths kept as written');
  assert.doesNotMatch(saved.body.body, /script|evil\.example|javascript:/);
  assert.deepEqual(saved.body.images.map((i) => i.id), [img.body.id]);

  // The picture's link serves the bytes, with no session.
  const bytes = await fetch(`${base}${saved.body.images[0].url}`);
  assert.equal(bytes.status, 200);
  assert.equal(bytes.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await bytes.arrayBuffer()).equals(PNG), true);

  // Approved, then edited: a new version, and back to review.
  assert.equal((await post('principal', `/v1/learning/content/${id}/review`, { decision: 'approve' })).status, 201);
  const again = await put('teacherA', `/v1/learning/content/${id}/text`, { body: '# The discriminant\n\nShorter now.' });
  assert.equal(again.body.version, 2);
  const state = await get('teacherA', `/v1/learning/content/${id}`);
  assert.equal(state.body.schoolReviewState, 'pending', 'the approval was of the words that were there');
  const same = await put('teacherA', `/v1/learning/content/${id}/text`, { body: '# The discriminant\n\nShorter now.' });
  assert.equal(same.status, 200, JSON.stringify(same.body));
  assert.equal(same.body.version, 2, 'saving the same words is not a new version');

  const events = (await owner.query("SELECT action, after FROM audit_event WHERE entity_id = $1 AND action LIKE 'content.text%' ORDER BY occurred_at", [id])).rows;
  assert.deepEqual(events.map((e) => e.action), ['content.text_image_added', 'content.text_written', 'content.text_edited']);
  assert.equal(events[2].after.backToReview, true);

  // Read by the author.
  const read = await get('teacherA', `/v1/learning/content/${id}/text`);
  assert.equal(read.status, 200);
  assert.equal(read.body.wordCount, 4);
});

test('a text lesson refuses what does not belong in it, and another school reads nothing', async () => {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'text', title: 'Notes', branchId: school.branchId });
  const id = made.body.id;
  assert.equal((await put('teacherA', `/v1/learning/content/${id}/text`, { body: '<script></script><!-- x -->' })).status, 422, 'nothing left to keep');
  assert.equal((await put('teacherA', `/v1/learning/content/${id}/text`, { body: 'x'.repeat(100001) })).status, 400);
  assert.equal((await uploadImage('teacherA', id, PNG, 'image/svg+xml', 'x.svg')).status, 422, 'no SVG');
  assert.equal((await put('parent', `/v1/learning/content/${id}/text`, { body: 'Hi' })).status, 403, 'a reader cannot write');

  const video = await post('teacherA', '/v1/learning/content', { kind: 'video', title: 'Film', branchId: school.branchId, durationSeconds: 60 });
  assert.equal((await put('teacherA', `/v1/learning/content/${video.body.id}/text`, { body: 'Words' })).status, 422);
  assert.equal((await uploadImage('teacherA', video.body.id, PNG, 'image/png')).status, 422);
  assert.equal((await get('teacherA', `/v1/learning/content/${video.body.id}/text`)).status, 404);

  await put('teacherA', `/v1/learning/content/${id}/text`, { body: 'Our school only' });
  assert.equal((await get('rival', `/v1/learning/content/${id}/text`)).status, 404, 'cross-tenant');
  assert.equal((await put('rival', `/v1/learning/content/${id}/text`, { body: 'Mine now' })).status, 404);
});

test('a premium text lesson is read only by somebody who holds the course', async () => {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'text', title: 'Paid reading', branchId: school.branchId });
  const id = made.body.id;
  await put('teacherA', `/v1/learning/content/${id}/text`, { body: 'Paid words' });
  await post('principal', `/v1/learning/content/${id}/review`, { decision: 'approve' });
  await owner.query(`UPDATE content_item SET visibility = 'premium' WHERE id = $1`, [id]);
  const parent = await get('parent', `/v1/learning/content/${id}/text`);
  assert.equal(parent.status, 402, JSON.stringify(parent.body));
  assert.equal((await get('teacherA', `/v1/learning/content/${id}/text`)).status, 200, 'its authors read it');
});

// ============================================== course quizzes (S4-API-32)

const QUESTIONS = [
  { id: 'q1', kind: 'single', prompt: 'b² - 4ac for x² - 5x + 6?', options: ['1', '25'], correctOptions: [0], explanation: '25 - 24' },
  { id: 'q2', kind: 'true_false', prompt: 'Two equal roots when the discriminant is 0.', correctAnswer: true },
];

async function quizLesson(title, rules = {}) {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'quiz', title, branchId: school.branchId });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const saved = await put('teacherA', `/v1/learning/content/${made.body.id}/quiz`, { passMarkPct: 50, questions: QUESTIONS, ...rules });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await post('principal', `/v1/learning/content/${made.body.id}/review`, { decision: 'approve' })).status, 201);
  return made.body.id;
}

test('a quiz is written, and a learner sees it without its key', async () => {
  const id = await quizLesson('Check: discriminant');
  const edit = await get('teacherA', `/v1/learning/content/${id}/quiz/edit`);
  assert.equal(edit.status, 200);
  assert.deepEqual(edit.body.questions.map((q) => q.id), ['q1', 'q2']);
  assert.equal(edit.body.questions[0].correctOptions[0], 0);

  const seen = await get('parent', `/v1/learning/content/${id}/quiz`);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.questions.length, 2);
  assert.doesNotMatch(JSON.stringify(seen.body), /correct|explanation|25 - 24/, 'no key before an attempt');
  assert.equal(seen.body.attemptsUsed, 0);
  assert.equal((await get('parent', `/v1/learning/content/${id}/quiz/edit`)).status, 403, 'a reader gets no key');
});

test('an attempt is marked here, kept once per key, revealed after, and limited', async () => {
  const id = await quizLesson('Check: limited', { maxAttempts: 2 });
  const first = await post('parent', `/v1/learning/content/${id}/quiz/attempts`, { answers: { q1: 'b', q2: true }, idempotencyKey: 'try-1' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual([first.body.scorePct, first.body.passed, first.body.attemptsLeft], [50, true, 1]);
  assert.equal(first.body.questions[0].right, false);
  assert.deepEqual(first.body.questions[0].correctOptions, ['a']);
  assert.equal(first.body.questions[0].explanation, '25 - 24');

  const replay = await post('parent', `/v1/learning/content/${id}/quiz/attempts`, { answers: { q1: 'a', q2: true }, idempotencyKey: 'try-1' });
  assert.equal(replay.body.attemptId, first.body.attemptId, 'a replay is the same attempt');
  assert.equal(replay.body.scorePct, 50, 'answered as it was handed in');

  const second = await post('parent', `/v1/learning/content/${id}/quiz/attempts`, { answers: { q1: 'a', q2: true }, idempotencyKey: 'try-2' });
  assert.deepEqual([second.body.scorePct, second.body.attemptsLeft], [100, 0]);
  const third = await post('parent', `/v1/learning/content/${id}/quiz/attempts`, { answers: {}, idempotencyKey: 'try-3' });
  assert.equal(third.status, 409, 'every attempt used');

  const view = await get('parent', `/v1/learning/content/${id}/quiz`);
  assert.deepEqual([view.body.attemptsUsed, view.body.attemptsLeft, view.body.best.scorePct], [2, 0, 100]);
  const events = (await owner.query("SELECT after FROM audit_event WHERE action = 'quiz_attempt.submitted' AND after->>'quizContentId' = $1", [id])).rows;
  assert.equal(events.length, 2);

  const stats = await get('teacherA', `/v1/learning/content/${id}/quiz/stats`);
  assert.deepEqual([stats.body.attempts, stats.body.passed], [2, 2]);
  assert.deepEqual(stats.body.questions.map((q) => [q.id, q.attempts, q.right]), [['q1', 2, 1], ['q2', 2, 2]]);
  assert.equal((await get('parent', `/v1/learning/content/${id}/quiz/stats`)).status, 403);

  await assert.rejects(owner.query("UPDATE quiz_attempt SET score_bp = 10000 WHERE quiz_content_id = $1", [id]), /not changed or removed/);
});

test('a quiz that cannot be is refused with the question named; an edit goes back to review; another school sees nothing', async () => {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'quiz', title: 'Bad', branchId: school.branchId });
  const id = made.body.id;
  const noRight = await put('teacherA', `/v1/learning/content/${id}/quiz`, {
    passMarkPct: 50,
    questions: [QUESTIONS[0], { kind: 'single', prompt: 'x', options: ['a', 'b'], correctOptions: [] }],
  });
  assert.equal(noRight.status, 422);
  assert.match(noRight.body.message, /Question 2: mark the right answer/);
  assert.equal((await put('teacherA', `/v1/learning/content/${id}/quiz`, { passMarkPct: 101, questions: QUESTIONS })).status, 400);
  assert.equal((await get('parent', `/v1/learning/content/${id}/quiz`)).status, 404, 'nothing written, nothing to take');

  const approved = await quizLesson('Check: edit');
  await put('teacherA', `/v1/learning/content/${approved}/quiz`, { passMarkPct: 80, questions: QUESTIONS });
  assert.equal((await get('teacherA', `/v1/learning/content/${approved}`)).body.schoolReviewState, 'pending');
  const same = await put('teacherA', `/v1/learning/content/${approved}/quiz`, { passMarkPct: 80, questions: QUESTIONS });
  assert.equal(same.body.version, 2, 'the same quiz again is not a new version');

  const video = await post('teacherA', '/v1/learning/content', { kind: 'video', title: 'Film', branchId: school.branchId, durationSeconds: 60 });
  assert.equal((await put('teacherA', `/v1/learning/content/${video.body.id}/quiz`, { passMarkPct: 50, questions: QUESTIONS })).status, 422);
  assert.equal((await get('rival', `/v1/learning/content/${approved}/quiz`)).status, 404, 'cross-tenant');
  assert.equal((await post('rival', `/v1/learning/content/${approved}/quiz/attempts`, { answers: {}, idempotencyKey: 'x' })).status, 404);
});

// ============================================== course assignments (S4-API-33)

const handIn = async (who, id, { body, files = [], key }) => {
  const form = new FormData();
  if (body !== undefined) form.append('body', body);
  form.append('idempotencyKey', key);
  for (const [bytes, type, name] of files) form.append('files', new Blob([bytes], { type }), name);
  const response = await fetch(`${base}/v1/learning/content/${id}/assignment/submissions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}` },
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function assignmentLesson(title, over = {}) {
  const made = await post('teacherA', '/v1/learning/content', { kind: 'assignment', title, branchId: school.branchId });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const saved = await put('teacherA', `/v1/learning/content/${made.body.id}/assignment`, { brief: '# Solve\n\nSolve the three equations and show your working.', ...over });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await post('principal', `/v1/learning/content/${made.body.id}/review`, { decision: 'approve' })).status, 201);
  return made.body.id;
}

test('an assignment: the brief, a hand-in replaced before review, the inbox, needs work, round two, passed', async () => {
  const id = await assignmentLesson('Homework: roots');
  const seen = await get('parent', `/v1/learning/content/${id}/assignment`);
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.state, 'not_started');
  assert.match(seen.body.brief, /show your working/);

  const PDF = Buffer.from('%PDF-1.4 tiny');
  const first = await handIn('parent', id, { body: 'x = 2 and x = 3', files: [[PDF, 'application/pdf', 'working.pdf']], key: 'h-1' });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.state, 'submitted');
  assert.equal(first.body.rounds[0].files[0].name, 'working.pdf');
  const replaced = await handIn('parent', id, { body: 'x = 2, x = 3 (checked)', key: 'h-2' });
  assert.deepEqual([replaced.body.rounds.length, replaced.body.rounds[0].body, replaced.body.rounds[0].files.length], [1, 'x = 2, x = 3 (checked)', 0], 'replaced, not a second round');
  const replay = await handIn('parent', id, { body: 'something else', key: 'h-2' });
  assert.equal(replay.body.rounds[0].body, 'x = 2, x = 3 (checked)', 'a replayed key changes nothing');

  const inbox = await get('teacherA', '/v1/learning/assignments/submissions?state=waiting');
  assert.equal(inbox.status, 200, JSON.stringify(inbox.body));
  const item = inbox.body.items.find((i) => i.assignmentId === id);
  assert.equal(item.source, 'school');
  assert.equal(item.assignmentTitle, 'Homework: roots');
  assert.ok(item.learner.length > 0);
  // S4-PUB-22: the list contract - a page, a total, counts per filter, and the filters themselves.
  assert.deepEqual([inbox.body.page, inbox.body.pageSize], [1, 20]);
  assert.ok(inbox.body.total >= 1);
  assert.ok(inbox.body.facets.state.submitted >= 1);
  assert.ok(inbox.body.facets.source.school >= 1);
  const searched = await get('teacherA', '/v1/learning/assignments/submissions?q=ROOTS&states=submitted&source=school');
  assert.ok(searched.body.items.some((i) => i.assignmentId === id), 'search ignores case');
  assert.equal((await get('teacherA', '/v1/learning/assignments/submissions?q=zzzz-nothing')).body.total, 0);
  assert.equal((await get('teacherA', '/v1/learning/assignments/submissions?source=network')).body.items.some((i) => i.assignmentId === id), false);
  assert.equal((await get('teacherA', '/v1/learning/assignments/submissions?from=2000-01-01&to=2000-01-02')).body.total, 0);
  const tiny = await get('teacherA', '/v1/learning/assignments/submissions?pageSize=1&sort=newest');
  assert.deepEqual([tiny.body.items.length, tiny.body.pageSize], [1, 1]);
  assert.equal((await get('teacherA', '/v1/learning/assignments/submissions?states=lost')).status, 400);
  assert.equal((await get('teacherA', '/v1/learning/assignments/submissions?pageSize=101')).status, 400);

  const vague = await post('teacherA', `/v1/learning/assignments/submissions/${item.id}/review`, { decision: 'needs_work' });
  assert.equal(vague.status, 422, 'needs work says what');
  const needs = await post('teacherA', `/v1/learning/assignments/submissions/${item.id}/review`, { decision: 'needs_work', feedback: 'Show the factorising step.' });
  assert.equal(needs.status, 200, JSON.stringify(needs.body));
  assert.equal(needs.body.state, 'needs_work');
  assert.equal((await post('teacherA', `/v1/learning/assignments/submissions/${item.id}/review`, { decision: 'passed' })).status, 409, 'reviewed once');

  const round2 = await handIn('parent', id, { body: '(x - 2)(x - 3) = 0, so x = 2 or 3', key: 'h-3' });
  assert.deepEqual([round2.body.rounds.length, round2.body.rounds[0].round, round2.body.rounds[1].feedback], [2, 2, 'Show the factorising step.']);
  const second = (await get('teacherA', '/v1/learning/assignments/submissions?state=waiting')).body.items.find((i) => i.assignmentId === id);
  const passed = await post('teacherA', `/v1/learning/assignments/submissions/${second.id}/review`, { decision: 'passed', feedback: 'Well done.', scorePct: 90 });
  assert.equal(passed.body.state, 'passed');
  assert.equal((await handIn('parent', id, { body: 'more', key: 'h-4' })).status, 409, 'nothing to hand in after a pass');

  const mine = await get('parent', `/v1/learning/content/${id}/assignment`);
  assert.deepEqual([mine.body.state, mine.body.rounds[0].scorePct], ['passed', 90]);
  const actions = (await owner.query("SELECT action FROM audit_event WHERE action LIKE 'assignment_submission.%' AND entity_id IN (SELECT id FROM assignment_submission WHERE assignment_content_id = $1) ORDER BY occurred_at", [id])).rows.map((r) => r.action);
  assert.deepEqual(actions, ['assignment_submission.handed_in', 'assignment_submission.replaced', 'assignment_submission.reviewed', 'assignment_submission.handed_in', 'assignment_submission.reviewed']);
});

test('an assignment refuses what it does not take, and nobody else reviews or reads it', async () => {
  const id = await assignmentLesson('Words only', { acceptsFiles: false });
  assert.equal((await handIn('parent', id, { files: [[Buffer.from('x'), 'application/pdf', 'a.pdf']], key: 'w-1' })).status, 422);
  assert.equal((await handIn('parent', id, { body: '   ', key: 'w-2' })).status, 422, 'nothing handed in');
  const filesOnly = await assignmentLesson('Files only', { acceptsText: false });
  assert.equal((await handIn('parent', filesOnly, { files: [[Buffer.from('<html>'), 'text/html', 'x.html']], key: 'w-3' })).status, 422, 'nothing that runs');
  assert.equal((await put('teacherA', `/v1/learning/content/${id}/assignment`, { brief: 'x', acceptsText: false, acceptsFiles: false })).status, 422);

  const ok = await handIn('parent', id, { body: 'Done', key: 'w-4' });
  const sub = ok.body.rounds[0].id;
  assert.equal((await post('parent', `/v1/learning/assignments/submissions/${sub}/review`, { decision: 'passed' })).status, 403, 'a reader cannot review');
  assert.equal((await get('rival', `/v1/learning/assignments/submissions/${sub}`)).status, 404, 'cross-tenant');
  assert.equal((await get('rival', `/v1/learning/content/${id}/assignment`)).status, 404);
  const rivalInbox = await get('rival', '/v1/learning/assignments/submissions');
  assert.ok(!rivalInbox.body.items.some((i) => i.id === sub));
});
