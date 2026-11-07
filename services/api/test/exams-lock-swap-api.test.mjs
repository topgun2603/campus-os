import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Lock and swap a question on a draft paper, over HTTP: S3-API-14.
 *
 * The studio's review step. A teacher locks the questions they mean to keep
 * - the lock is a column, because it has to outlive the browser tab - and
 * swaps the rest for bank items, in place: the question keeps its number and
 * its marks, and remembers the bank item it replaced. Remove-then-add is not
 * a swap, and the tests below check the three ways it would differ: the
 * number, the trace, and a refusal leaving the paper as it was.
 *
 * The cast:
 *   maths     exams W, own_sections; the timetable has them teaching Maths to 9-A
 *   science   exams W, own_sections; teaches Science to 9-A, not Maths
 *   viewer    exams R, no narrowing - reads, never writes
 *   principal exams A, no narrowing
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_exam_swap_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['maths', 'science', 'viewer', 'principal'];

let owner;
let app;
let base;
const token = {};
const id = {};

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

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn(`${who}@swap.example`);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'swap-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b ?? {});
const patch = (p, w, b) => call('PATCH', p, w, b);
const del = (p, w) => call('DELETE', p, w);

const lock = (paper, item, who, locked) => patch(`exams/papers/${paper}/items/${item}`, who, { locked });
const swap = (paper, item, who, bankItemId) =>
  post(`exams/papers/${paper}/items/${item}/swap`, who, { bankItemId });
const remove = (paper, item, who) => del(`exams/papers/${paper}/items/${item}`, who);

async function buildSchool() {
  const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
  id.tenant = (
    await q("INSERT INTO tenant (slug, name) VALUES ('swap-school', 'Greenwood Public School') RETURNING id")
  ).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Anna Nagar') RETURNING id", [
      id.tenant,
    ])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  id.user = {};
  for (const key of PEOPLE) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@swap.example`],
    );
    await auth.setPassword(id.tenant, userId, PASSWORD);
    id.user[key] = userId;
  }

  id.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [id.tenant, id.branch],
    )
  ).id;
  id.section = (
    await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [
      id.tenant,
      id.class,
    ])
  ).id;

  const subject = async (code, name) => {
    const { id: subjectId } = await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [id.tenant, id.branch, code, name],
    );
    await q('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
      id.tenant,
      id.class,
      subjectId,
    ]);
    return subjectId;
  };
  id.maths = await subject('MATH', 'Mathematics');
  id.sci = await subject('SCI', 'Science');

  const staff = async (key) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, user_id)
         VALUES ($1, $2, $3, $4, '2019-06-01', 'teaching', $5) RETURNING id`,
        [id.tenant, id.branch, `EMP-${key}`, `${key} person`, id.user[key]],
      )
    ).id;
  const mathsStaff = await staff('maths');
  const sciStaff = await staff('science');
  const { rows: periods } = await owner.query(
    `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at)
     VALUES ($1, $2, '2026-27', 1, 'Period 1', '08:40', '09:25'),
            ($1, $2, '2026-27', 2, 'Period 2', '09:25', '10:10') RETURNING id`,
    [id.tenant, id.branch],
  );
  for (const [periodId, subjectId, staffId] of [
    [periods[0].id, id.maths, mathsStaff],
    [periods[1].id, id.sci, sciStaff],
  ]) {
    await owner.query(
      `INSERT INTO timetable_entry
         (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      [id.tenant, id.branch, id.section, periodId, subjectId, staffId],
    );
  }

  const role = async (key, level) => {
    const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      id.tenant,
      key,
    ]);
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', $3)",
      [id.tenant, roleId, level],
    );
    return roleId;
  };
  const teacher = await role('class_teacher', 'W');
  const grant = (who, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, id.user[who], roleId, branchId, scope],
    );
  await grant('maths', teacher, id.branch, { own_sections: true });
  await grant('science', teacher, id.branch, { own_sections: true });
  await grant('viewer', await role('viewer', 'R'), null, null);
  await grant('principal', await role('principal', 'A'), null, null);

  id.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 2', '2026-11-18', '2026-11-26') RETURNING id`,
      [id.tenant, id.class],
    )
  ).id;

  const bank = async (subjectId, chapter, difficulty, prompt, state = 'approved') =>
    (
      await q(
        `INSERT INTO question_bank_item
           (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt, answer_key, origin,
            review_state, approved_by_label, approved_at, retired_at)
         VALUES ($1, $2, $3, 'short', $4, 3, $5, 'key', 'school_authored', $6,
                 CASE WHEN $6 = 'draft' THEN NULL ELSE 'R. Iyer' END,
                 CASE WHEN $6 = 'draft' THEN NULL ELSE now() END,
                 CASE WHEN $6 = 'retired' THEN now() END)
         RETURNING id`,
        [id.tenant, subjectId, chapter, difficulty, prompt, state],
      )
    ).id;
  id.b1 = await bank(id.maths, 'Quadratics', 'easy', 'Solve 2x^2 - 7x + 3 = 0.');
  id.b2 = await bank(id.maths, 'Statistics', 'medium', 'Find the mean of the grouped data.');
  id.b3 = await bank(id.maths, 'Quadratics', 'easy', 'Find the roots of 3x^2 - 5x - 2 = 0.');
  id.b4 = await bank(id.maths, 'Geometry', 'hard', 'Prove the diagonals of a rhombus bisect each other.');
  // A draft bank question may be swapped in: approval is the sign-off gate's to demand.
  id.bDraft = await bank(id.maths, 'Quadratics', 'medium', 'Not yet reviewed.', 'draft');
  id.bRetired = await bank(id.maths, 'Quadratics', 'easy', 'Poor discrimination.', 'retired');
  id.bScience = await bank(id.sci, 'Gases', 'easy', 'Name a noble gas.');
}

/** A second school, with a draft paper, a question on it and a bank of its own. */
async function buildRival() {
  const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('swap-rival', 'Rival') RETURNING id")).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  const cls = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [tenant, branch],
    )
  ).id;
  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics') RETURNING id`,
      [tenant, branch],
    )
  ).id;
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 2', '2026-11-18', '2026-11-26') RETURNING id`,
      [tenant, cls],
    )
  ).id;
  id.rivalPaper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, 5, 60) RETURNING id`,
      [tenant, exam, subject],
    )
  ).id;
  id.rivalItem = (
    await q(
      `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
       VALUES ($1, $2, 1, 'Rival question', 'x', 5, 'teacher_written') RETURNING id`,
      [tenant, id.rivalPaper],
    )
  ).id;
  id.rivalBank = (
    await q(
      `INSERT INTO question_bank_item
         (tenant_id, subject_id, chapter, question_type, difficulty, marks, prompt, answer_key, origin)
       VALUES ($1, $2, 'Quadratics', 'short', 'easy', 3, 'Rival bank question', 'k', 'school_authored')
       RETURNING id`,
      [tenant, subject],
    )
  ).id;
}

const auditRows = async (action) =>
  (
    await owner.query(
      `SELECT action, entity_type, entity_id, summary, before, after, actor_label
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [id.tenant, action],
    )
  ).rows;

const itemRow = async (itemId) =>
  (
    await owner.query(
      `SELECT ordinal, origin, bank_item_id, swapped_from_bank_item_id, prompt, answer_key, marks, locked,
              updated_at
         FROM exam_paper_item WHERE id = $1`,
      [itemId],
    )
  ).rows[0];

// ----------------------------------------------------------------- setup

test('a draft paper with three questions: two from the bank and one typed', async () => {
  const paper = await post(`exams/${id.exam}/papers`, 'maths', {
    subjectId: id.maths,
    totalMarks: 10,
    durationMinutes: 60,
  });
  assert.equal(paper.status, 201, paper.text);
  id.paper = paper.body.id;

  assert.equal((await post(`exams/papers/${id.paper}/items`, 'maths', { bankItemId: id.b1 })).status, 201);
  assert.equal(
    (await post(`exams/papers/${id.paper}/items`, 'maths', { prompt: 'Typed: solve x^2 = 9.', answerKey: '3, -3', marks: 4 }))
      .status,
    201,
  );
  const third = await post(`exams/papers/${id.paper}/items`, 'maths', { bankItemId: id.b2 });
  assert.equal(third.status, 201, third.text);
  [id.q1, id.q2, id.q3] = third.body.items.map((i) => i.id);
  assert.deepEqual(
    third.body.items.map((i) => [i.ordinal, i.origin, i.locked, i.swappedFromBankItemId]),
    [
      [1, 'bank', false, null],
      [2, 'teacher_written', false, null],
      [3, 'bank', false, null],
    ],
  );
});

// ------------------------------------------------------------------ lock

test('a teacher locks a question, and the lock is on the row', async () => {
  const locked = await lock(id.paper, id.q1, 'maths', true);
  assert.equal(locked.status, 200, locked.text);
  assert.equal(locked.body.items.find((i) => i.id === id.q1).locked, true);
  assert.equal((await itemRow(id.q1)).locked, true);
  // Read back by anybody who reads the paper: it outlives the tab.
  const read = await get(`exams/papers/${id.paper}`, 'principal');
  assert.equal(read.body.items[0].locked, true);

  const [event] = await auditRows('exam_paper_item.locked');
  assert.equal(event.entity_type, 'exam_paper');
  assert.equal(event.entity_id, id.paper);
  assert.equal(event.actor_label, 'maths person');
  assert.deepEqual(event.before, { itemId: id.q1, ordinal: 1, locked: false });
  assert.deepEqual(event.after, { itemId: id.q1, ordinal: 1, locked: true });
});

test('a replayed lock is the state wanted, not a toggle', async () => {
  const before = await itemRow(id.q1);
  const again = await lock(id.paper, id.q1, 'maths', true);
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.items[0].locked, true);
  const after = await itemRow(id.q1);
  assert.equal(after.locked, true);
  assert.equal(after.updated_at.getTime(), before.updated_at.getTime(), 'an unchanged lock is not rewritten');
  const events = await auditRows('exam_paper_item.locked');
  assert.equal(events.length, 2);
  assert.match(events[1].summary, /already locked/);
});

test('a locked question cannot be swapped, and the refusal changes nothing', async () => {
  const before = await itemRow(id.q1);
  const refused = await swap(id.paper, id.q1, 'maths', id.b3);
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.body.message, /Q1 is locked/);
  assert.deepEqual(await itemRow(id.q1), before);
  assert.equal((await auditRows('exam_paper_item.swapped')).length, 0);
});

// ---------------------------------------------------------------- remove
// S3-API-22: the remove route used to delete a locked question, so only the
// console hiding the button kept a lock. The lock is the row's, not the tab's.

test('a locked question cannot be removed either, and the refusal changes nothing', async () => {
  const before = await itemRow(id.q1);
  const refused = await remove(id.paper, id.q1, 'maths');
  assert.equal(refused.status, 409, refused.text);
  assert.match(refused.body.message, /Q1 is locked/);
  // The same body as the swap's refusal, but naming what was refused.
  assert.match(refused.body.message, /Unlock it to remove it/);
  assert.deepEqual(await itemRow(id.q1), before, 'the row is still there, as it was');
  const read = await get(`exams/papers/${id.paper}`, 'maths');
  assert.deepEqual(
    read.body.items.map((i) => i.id),
    [id.q1, id.q2, id.q3],
  );
  // A refusal writes nothing, so there is nothing to audit.
  assert.equal((await auditRows('exam_paper_item.removed')).length, 0);
});

test('an unlocked question still comes off, audited with what was removed', async () => {
  const added = await post(`exams/papers/${id.paper}/items`, 'maths', {
    prompt: 'Typed: a question to take off again.',
    answerKey: 'x',
    marks: 2,
  });
  assert.equal(added.status, 201, added.text);
  const q4 = added.body.items.at(-1);
  assert.equal(q4.ordinal, 4);
  assert.equal(q4.locked, false);

  const removed = await remove(id.paper, q4.id, 'maths');
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(
    removed.body.items.map((i) => i.id),
    [id.q1, id.q2, id.q3],
  );
  assert.equal(await itemRow(q4.id), undefined);

  const [event] = await auditRows('exam_paper_item.removed');
  assert.equal(event.entity_id, id.paper);
  assert.equal(event.actor_label, 'maths person');
  assert.equal(event.before.id, q4.id);
  assert.equal(event.before.ordinal, 4);
  assert.match(event.summary, /Q4 removed/);
});

test('a question that was locked and then unlocked comes off too', async () => {
  // Lock and unlock a throwaway question, then remove it: the check is the
  // lock as it stands, not whether it was ever locked.
  const added = await post(`exams/papers/${id.paper}/items`, 'maths', {
    prompt: 'Typed: locked, then let go.',
    answerKey: 'y',
    marks: 2,
  });
  assert.equal(added.status, 201, added.text);
  const q = added.body.items.at(-1);
  assert.equal((await lock(id.paper, q.id, 'maths', true)).status, 200);
  assert.equal((await remove(id.paper, q.id, 'maths')).status, 409);
  assert.equal((await lock(id.paper, q.id, 'maths', false)).status, 200);
  const removed = await remove(id.paper, q.id, 'maths');
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.body.items.length, 3);
  assert.equal((await auditRows('exam_paper_item.removed')).length, 2);
});

test('unlocking is the same route, audited the other way', async () => {
  const open = await lock(id.paper, id.q1, 'maths', false);
  assert.equal(open.status, 200, open.text);
  assert.equal(open.body.items[0].locked, false);
  const events = await auditRows('exam_paper_item.unlocked');
  const event = events.find((e) => e.before.itemId === id.q1);
  assert.deepEqual(event.before, { itemId: id.q1, ordinal: 1, locked: true });
  assert.deepEqual(event.after, { itemId: id.q1, ordinal: 1, locked: false });
});

// ------------------------------------------------------------------ swap

test('a swap is in place: same number, same marks, and the old bank item remembered', async () => {
  const swapped = await swap(id.paper, id.q1, 'maths', id.b3);
  assert.equal(swapped.status, 200, swapped.text);
  const items = swapped.body.items;
  assert.equal(items.length, 3, 'nothing added, nothing removed');
  assert.deepEqual(
    items.map((i) => [i.id, i.ordinal]),
    [
      [id.q1, 1],
      [id.q2, 2],
      [id.q3, 3],
    ],
  );
  const q1 = items[0];
  assert.equal(q1.bankItemId, id.b3);
  assert.equal(q1.swappedFromBankItemId, id.b1);
  assert.equal(q1.origin, 'bank');
  assert.equal(q1.prompt, 'Find the roots of 3x^2 - 5x - 2 = 0.');
  assert.equal(q1.marks, 3);
  assert.equal(swapped.body.itemMarks, 10);

  const [event] = await auditRows('exam_paper_item.swapped');
  assert.equal(event.entity_id, id.paper);
  assert.equal(event.actor_label, 'maths person');
  assert.equal(event.before.bankItemId, id.b1);
  assert.equal(event.before.ordinal, 1);
  assert.equal(event.after.bankItemId, id.b3);
  assert.equal(event.after.swappedFromBankItemId, id.b1);
  assert.equal(event.after.ordinal, 1);
});

test('a typed question swapped for a bank item keeps its slot, and its old text is in the audit', async () => {
  const swapped = await swap(id.paper, id.q2, 'maths', id.b4);
  assert.equal(swapped.status, 200, swapped.text);
  const q2 = swapped.body.items[1];
  assert.equal(q2.id, id.q2);
  assert.equal(q2.ordinal, 2);
  assert.equal(q2.origin, 'bank');
  assert.equal(q2.bankItemId, id.b4);
  // It replaced no bank item, so there is none to point at.
  assert.equal(q2.swappedFromBankItemId, null);
  // The slot's marks, not the bank item's 3.
  assert.equal(q2.marks, 4);

  const row = await itemRow(id.q2);
  assert.equal(row.prompt, null);
  assert.equal(row.answer_key, null);

  const events = await auditRows('exam_paper_item.swapped');
  const typed = events.at(-1);
  assert.equal(typed.before.origin, 'teacher_written');
  assert.equal(typed.before.prompt, 'Typed: solve x^2 = 9.');
  assert.equal(typed.before.answerKey, '3, -3');
});

test('a draft bank question may be swapped in; the sign-off gate is what asks for approval', async () => {
  const swapped = await swap(id.paper, id.q3, 'maths', id.bDraft);
  assert.equal(swapped.status, 200, swapped.text);
  assert.equal(swapped.body.items[2].swappedFromBankItemId, id.b2);
  // And back again: the swapped-out item is not "on the paper".
  const back = await swap(id.paper, id.q3, 'maths', id.b2);
  assert.equal(back.status, 200, back.text);
  assert.equal(back.body.items[2].bankItemId, id.b2);
  assert.equal(back.body.items[2].swappedFromBankItemId, id.bDraft);
});

test('a retired or other-subject bank item is refused as 422, one already on the paper as 409', async () => {
  const before = await itemRow(id.q1);

  const retired = await swap(id.paper, id.q1, 'maths', id.bRetired);
  assert.equal(retired.status, 422, retired.text);
  assert.match(retired.body.message, /retired/);

  const science = await swap(id.paper, id.q1, 'maths', id.bScience);
  assert.equal(science.status, 422, science.text);
  assert.match(science.body.message, /another subject/);

  // b2 is Q3 - and b3 is Q1 itself.
  for (const bankItemId of [id.b2, id.b3]) {
    const twice = await swap(id.paper, id.q1, 'maths', bankItemId);
    assert.equal(twice.status, 409, twice.text);
    assert.match(twice.body.message, /already on this paper/);
  }

  assert.deepEqual(await itemRow(id.q1), before, 'a refusal leaves the question as it was');
});

test('a question that is not on this paper is 404, and a malformed body is 400', async () => {
  assert.equal((await lock(id.paper, randomUUID(), 'maths', true)).status, 404);
  assert.equal((await swap(id.paper, randomUUID(), 'maths', id.b1)).status, 404);
  assert.equal((await remove(id.paper, randomUUID(), 'maths')).status, 404);
  assert.equal((await patch(`exams/papers/${id.paper}/items/${id.q1}`, 'maths', { locked: 'yes' })).status, 400);
  assert.equal((await patch(`exams/papers/${id.paper}/items/${id.q1}`, 'maths', {})).status, 400);
  assert.equal((await swap(id.paper, id.q1, 'maths', 'not-a-uuid')).status, 400);
  // The body is the bank item and nothing else: no origin to smuggle in.
  assert.equal(
    (await post(`exams/papers/${id.paper}/items/${id.q1}/swap`, 'maths', { bankItemId: id.b1, origin: 'ai_drafted' }))
      .status,
    400,
  );
});

// ----------------------------------------------------------------- reach

test('only who sets the paper locks or swaps it: another subject’s teacher and a reader are refused', async () => {
  const before = await itemRow(id.q1);
  for (const who of ['science', 'viewer']) {
    assert.equal((await lock(id.paper, id.q1, who, true)).status, 403, who);
    assert.equal((await swap(id.paper, id.q1, who, id.b1)).status, 403, who);
    assert.equal((await remove(id.paper, id.q1, who)).status, 403, who);
  }
  assert.deepEqual(await itemRow(id.q1), before);
});

test('another school’s paper or bank item is the same 403 as no such row', async () => {
  // Their paper, by the principal who reaches every paper here.
  const theirLock = await lock(id.rivalPaper, id.rivalItem, 'principal', true);
  const noPaper = await lock(randomUUID(), id.rivalItem, 'principal', true);
  assert.equal(theirLock.status, 403);
  assert.equal(noPaper.status, 403);
  assert.deepEqual(theirLock.body, noPaper.body);
  assert.equal((await swap(id.rivalPaper, id.rivalItem, 'principal', id.b1)).status, 403);
  assert.equal((await remove(id.rivalPaper, id.rivalItem, 'principal')).status, 403);

  // Their bank item, onto our paper.
  const theirBank = await swap(id.paper, id.q1, 'maths', id.rivalBank);
  const noBank = await swap(id.paper, id.q1, 'maths', randomUUID());
  assert.equal(theirBank.status, 403, theirBank.text);
  assert.equal(noBank.status, 403, noBank.text);
  assert.deepEqual(theirBank.body, noBank.body);

  // And nothing of theirs moved.
  const { rows } = await owner.query('SELECT locked, bank_item_id FROM exam_paper_item WHERE id = $1', [
    id.rivalItem,
  ]);
  assert.deepEqual(rows[0], { locked: false, bank_item_id: null });
});

test('the database will not let a swap point at another school’s bank item either', async () => {
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    await assert.rejects(
      appClient.query('UPDATE exam_paper_item SET bank_item_id = $2, swapped_from_bank_item_id = $2 WHERE id = $1', [
        id.q1,
        id.rivalBank,
      ]),
      /foreign key/,
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

// ----------------------------------------------------------- not a draft

test('once the paper leaves draft, nothing is locked or swapped', async () => {
  assert.equal((await post(`exams/papers/${id.paper}/submit`, 'maths')).status, 200);
  const lockInReview = await lock(id.paper, id.q1, 'maths', true);
  assert.equal(lockInReview.status, 409, lockInReview.text);
  assert.match(lockInReview.body.message, /in_review/);
  const swapInReview = await swap(id.paper, id.q1, 'maths', id.b1);
  assert.equal(swapInReview.status, 409);
  const removeInReview = await remove(id.paper, id.q2, 'maths');
  assert.equal(removeInReview.status, 409);
  assert.match(removeInReview.body.message, /in_review/);
});

test('every lock, swap and removal wrote its audit event', async () => {
  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS n FROM audit_event
      WHERE tenant_id = $1 AND action LIKE 'exam_paper_item.%' AND action <> 'exam_paper_item.added'
      GROUP BY action ORDER BY action`,
    [id.tenant],
  );
  assert.deepEqual(rows, [
    { action: 'exam_paper_item.locked', n: 3 },
    { action: 'exam_paper_item.removed', n: 2 },
    { action: 'exam_paper_item.swapped', n: 4 },
    { action: 'exam_paper_item.unlocked', n: 2 },
  ]);
});
