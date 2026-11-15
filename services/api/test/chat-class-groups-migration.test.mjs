import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * 0306: a section's channel names its audience (S4-API-111).
 *
 * The database is migrated to just before 0306, given the section channels a
 * school had then - one per section, its roster sent by whoever made it - and
 * migrated on. What must hold:
 *
 * - a section channel that seated pupils becomes the 'pupils' group, one that
 *   seated only guardians the 'parents' group, an empty one 'pupils';
 * - any other kind names no audience;
 * - no roster moved: the same seats, all of them marked as written by a person;
 * - a section may then hold one group of each audience and no second of either;
 * - row level security is forced again on both tables.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chat_0306_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;

let owner;
let before;
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  before = await mkdtemp(join(tmpdir(), 'campus-os-0305-'));
  for (const f of await readdir(MIGRATIONS)) {
    if (f.endsWith('.sql') && f < '0306') await cp(join(MIGRATIONS, f), join(before, f));
  }
  await migrate({ databaseUrl: ownerUrl.toString(), dir: before });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  id.tenant = await one("INSERT INTO tenant (slug, name) VALUES ('old-school', 'Old') RETURNING id");
  id.branch = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.tenant],
  );
  const klass = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [id.tenant, id.branch],
  );
  const user = (name) =>
    one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, name, `${name}@old-school.example`],
    );
  id.teacher = await user('teacher');
  id.pupil = await user('pupil');
  id.parent = await user('parent');
  await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, 'T1', 'teacher', $3, '2024-06-01')`,
    [id.tenant, id.branch, id.teacher],
  );
  const section = (name) =>
    one('INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id', [
      id.tenant,
      klass,
      name,
      id.teacher,
    ]);
  id.sectionA = await section('A');
  id.sectionB = await section('B');
  id.sectionC = await section('C');
  id.student = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
     VALUES ($1, $2, 'ADM-1', 'pupil', $3, $4) RETURNING id`,
    [id.tenant, id.branch, id.sectionA, id.pupil],
  );
  id.studentB = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, 'ADM-2', 'child', $3) RETURNING id`,
    [id.tenant, id.branch, id.sectionB],
  );
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'mother')",
    [id.tenant, id.studentB, id.parent],
  );

  const channel = (kind, sectionId, name) =>
    one(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, name, moderator_user_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'open') RETURNING id`,
      [id.tenant, id.branch, kind, sectionId, name, id.teacher],
    );
  const seat = (channelId, kind, userId, party, role, child) =>
    owner.query(
      `INSERT INTO chat_channel_member
         (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role, on_behalf_of_student_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id.tenant, channelId, kind, userId, party, role, child],
    );

  id.pupils = await channel('section', id.sectionA, '9-A');
  await seat(id.pupils, 'section', id.teacher, 'staff', 'moderator', null);
  await seat(id.pupils, 'section', id.pupil, 'student', 'member', id.student);

  id.parents = await channel('section', id.sectionB, '9-B families');
  await seat(id.parents, 'section', id.teacher, 'staff', 'moderator', null);
  await seat(id.parents, 'section', id.parent, 'guardian', 'member', id.studentB);

  id.empty = await channel('section', id.sectionC, '9-C');
  id.group = await channel('group', null, 'Board practice');

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
});

test.after(async () => {
  await owner?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const audienceOf = async (channelId) =>
  (await owner.query('SELECT audience FROM chat_channel WHERE id = $1', [channelId])).rows[0].audience;

test('each existing section channel names the audience it seated', async () => {
  assert.equal(await audienceOf(id.pupils), 'pupils');
  assert.equal(await audienceOf(id.parents), 'parents');
  assert.equal(await audienceOf(id.empty), 'pupils', 'an empty class channel is the class’s');
  assert.equal(await audienceOf(id.group), null, 'a group names no audience');
});

test('no roster moved, and every existing seat is a person’s', async () => {
  const { rows } = await owner.query(
    `SELECT channel_id, user_id, left_at, kept_by_register FROM chat_channel_member
      WHERE tenant_id = $1 ORDER BY channel_id, user_id`,
    [id.tenant],
  );
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.left_at === null && r.kept_by_register === false));
});

test('a section holds one group of each audience, and no second of either', async () => {
  // 9-A's pupils group exists; its parents group may now be opened beside it.
  await owner.query(
    `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, audience, name, moderator_user_id, status)
     VALUES ($1, $2, 'section', $3, 'parents', '9-A Parents', $4, 'open')`,
    [id.tenant, id.branch, id.sectionA, id.teacher],
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO chat_channel (tenant_id, branch_id, kind, section_id, audience, name, moderator_user_id, status)
       VALUES ($1, $2, 'section', $3, 'pupils', '9-A again', $4, 'open')`,
      [id.tenant, id.branch, id.sectionA, id.teacher],
    ),
    (e) => e.constraint === 'chat_channel_one_per_section_audience',
  );
  await assert.rejects(
    owner.query("UPDATE chat_channel SET audience = 'parents' WHERE id = $1", [id.empty]),
    (e) => e.constraint === 'chat_channel_audience_is_fixed',
  );
});

test('the old one-per-section index is gone and row level security is forced again', async () => {
  const { rows: indexes } = await owner.query(
    "SELECT indexname FROM pg_indexes WHERE tablename = 'chat_channel' AND indexname LIKE 'chat_channel_one_per_section%'",
  );
  assert.deepEqual(
    indexes.map((r) => r.indexname),
    ['chat_channel_one_per_section_audience'],
  );
  const { rows } = await owner.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname IN ('chat_channel', 'chat_channel_member') AND relkind = 'r' ORDER BY relname`,
  );
  assert.deepEqual(
    rows.map((r) => [r.relname, r.relrowsecurity, r.relforcerowsecurity]),
    [
      ['chat_channel', true, true],
      ['chat_channel_member', true, true],
    ],
  );
});

test('chat_teaches still means the class teacher of the child’s section', async () => {
  const { rows } = await owner.query(
    `SELECT chat_teaches($1, $2, $3) AS teaches,
            chat_section_teacher($1, $2, $4) AS teaches_section,
            chat_teaches($1, $5, $3) AS parent_teaches`,
    [id.tenant, id.teacher, id.student, id.sectionA, id.parent],
  );
  assert.deepEqual(rows[0], { teaches: true, teaches_section: true, parent_teaches: false });
});
