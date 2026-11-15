import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Chat is its own module, and the School ERP includes it (S4-API-110,
 * ADR-0035).
 *
 * Owner, 2026-11-15: a school that holds the School ERP but not the LMS must
 * have teacher-parent chat. What must hold:
 *
 * - at a school holding the School ERP and Transport, and not the LMS, a
 *   teacher at chat W opens a conversation with a parent and posts in it, and
 *   the parent at chat R reads it and replies;
 * - the same teacher is still refused the LMS - the library and courses - even
 *   holding a smart_lms cell: chat did not open the LMS;
 * - another school reads none of that conversation.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chat_module_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const MASK = { deny: ['withdrawn_body'] };

let owner;
let app;
let base;
let school;
let rival;
let platform;
const token = {};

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
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  platform = await buildPlatform(auth);
  school = await buildSchool(auth, 'erp-transport');
  rival = await buildSchool(auth, 'erp-rival');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  for (const who of ['teacher', 'parent']) {
    token[who] = await signIn(school.slug, `${who}@${school.slug}.example`);
    token[`rival_${who}`] = await signIn(rival.slug, `${who}@${rival.slug}.example`);
  }
  // Sairam's shape: the School ERP and Transport, and not the LMS.
  for (const productKey of ['school_erp', 'transport']) {
    for (const s of [school, rival]) {
      const held = await call('POST', `/v1/platform/tenants/${s.tenantId}/products`, 'operator', {
        reason: 'Signed for it.',
        productKey,
        held: true,
      });
      assert.equal(held.status, 201, JSON.stringify(held.body));
    }
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------------ plumbing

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

const call = async (method, path, who, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (path, who) => call('GET', path, who);
const post = (path, who, body) => call('POST', path, who, body);
const say = (who, channelId, text) =>
  post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });

async function buildPlatform(auth) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one(
    "INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id",
  );
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [tenantId]);
  const user = await one(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Ops', 'ops@campusos.example', 'active') RETURNING id",
    [tenantId],
  );
  await auth.setPassword(tenantId, user, PASSWORD);
  const role = await one(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Operator') RETURNING id",
    [tenantId],
  );
  await owner.query(
    "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'platform_tenants', 'A')",
    [tenantId, role],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    user,
    role,
  ]);
  return { tenantId };
}

/**
 * One campus: a class teacher of 10-A on the staff register, and Asha, whose
 * mother is `parent`. The roles carry the preset's cells for chat - and the
 * teacher keeps a smart_lms cell, as 0305 leaves every school's, so that what
 * refuses the LMS below is the school's products and nothing else.
 */
async function buildSchool(auth, slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one("INSERT INTO tenant (slug, name, kind) VALUES ($1, $1, 'school') RETURNING id", [slug]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main campus') RETURNING id",
    [tenantId],
  );
  const people = {};
  for (const key of ['teacher', 'parent']) {
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key}@${slug}.example`],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  await owner.query(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
     VALUES ($1, $2, 'T-1', 'teacher', $3, '2024-06-01')`,
    [tenantId, branchId, people.teacher],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId],
  );
  const sectionId = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'A', $3) RETURNING id`,
    [tenantId, classId, people.teacher],
  );
  const asha = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
     VALUES ($1, $2, 'ADM-1', 'Asha Menon', $3) RETURNING id`,
    [tenantId, branchId, sectionId],
  );
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, asha, people.parent],
  );

  const role = async (key, cells) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key]);
    for (const [module, level, mask] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, id, module, level, mask ?? null],
      );
    }
    return id;
  };
  const teacherRole = await role('class_teacher', [
    ['student_records', 'R'],
    ['chat', 'W', MASK],
    ['smart_lms', 'W', MASK],
  ]);
  const parentRole = await role('parent', [
    ['student_records', 'R'],
    ['chat', 'R', MASK],
  ]);
  for (const [user, r] of [
    [people.teacher, teacherRole],
    [people.parent, parentRole],
  ]) {
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [
      tenantId,
      user,
      r,
      branchId,
    ]);
  }
  return { slug, tenantId, branchId, people, asha };
}

// ------------------------------------------------------------------- tests

let channelId;

test('the School ERP without the LMS opens chat, and not smart_lms', async () => {
  const { status, body } = await get('/v1/me/context', 'teacher');
  assert.equal(status, 200, JSON.stringify(body));
  const keys = body.modules.map((m) => m.key);
  assert.ok(keys.includes('chat'), keys.join(', '));
  assert.ok(!keys.includes('smart_lms'), 'the LMS is not held, whatever the role says');
  assert.equal(body.modules.find((m) => m.key === 'chat').level, 'W');
});

test('a teacher at chat W opens a conversation with a parent and posts; the parent at R reads and replies', async () => {
  const opened = await post('/v1/chat/channels', 'teacher', {
    kind: 'direct',
    branchId: school.branchId,
    name: 'About Asha',
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.parent, partyKind: 'guardian', onBehalfOfStudentId: school.asha }],
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  channelId = opened.body.id;

  const first = await say('teacher', channelId, 'Asha did well in the maths test today');
  assert.equal(first.status, 201, JSON.stringify(first.body));

  const listed = await get('/v1/chat/channels', 'parent');
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  assert.ok(JSON.stringify(listed.body).includes(channelId), 'the parent sees the conversation');

  const read = await get(`/v1/chat/channels/${channelId}/messages`, 'parent');
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.deepEqual(
    read.body.messages.map((m) => m.body),
    ['Asha did well in the maths test today'],
  );

  const reply = await say('parent', channelId, 'Thank you, she worked hard for it');
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  const after = await get(`/v1/chat/channels/${channelId}/messages`, 'teacher');
  assert.equal(after.body.messages.length, 2);

  // The mutation is on the trail, in the same school.
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND entity_id = $2",
    [school.tenantId, channelId],
  );
  assert.ok(rows[0].n >= 1);
});

test('a parent at chat R moderates nothing: opening a conversation with a roster is W', async () => {
  const refused = await post('/v1/chat/channels', 'parent', {
    kind: 'direct',
    branchId: school.branchId,
    name: 'Mine',
    moderatorUserId: school.people.teacher,
    members: [{ userId: school.people.parent, partyKind: 'guardian', onBehalfOfStudentId: school.asha }],
  });
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
});

test('chat did not open the LMS: the same teacher is refused the library and courses', async () => {
  for (const path of ['/v1/learning/content', '/v1/learning/courses']) {
    const { status, body } = await get(path, 'teacher');
    assert.equal(status, 403, `${path}: ${JSON.stringify(body)}`);
  }
});

test('another school reads none of the conversation', async () => {
  for (const who of ['rival_teacher', 'rival_parent']) {
    const listed = await get('/v1/chat/channels', who);
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.ok(!JSON.stringify(listed.body).includes(channelId), `${who} lists it`);
    const read = await get(`/v1/chat/channels/${channelId}/messages`, who);
    assert.ok([403, 404].includes(read.status), `${who} read it: ${read.status}`);
    assert.ok(!JSON.stringify(read.body ?? {}).includes('maths test'));
  }
  // And row-level security, under the application's own role.
  const appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();
  try {
    await appDb.query('BEGIN');
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    const { rows } = await appDb.query('SELECT count(*)::int AS n FROM chat_message WHERE channel_id = $1', [
      channelId,
    ]);
    assert.equal(rows[0].n, 0);
    await appDb.query('ROLLBACK');
  } finally {
    await appDb.end();
  }
});
