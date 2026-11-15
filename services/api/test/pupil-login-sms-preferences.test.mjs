import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The pupil-login SMS goes through the guardian's notification preferences and
 * the outbox (S3-API-54), the way every other message to a phone does.
 *
 * The decision under test: a pupil login is a child-safety notice (D43 is to
 * tell the parent), so it is never dropped. SMS follows the guardian's choice;
 * with SMS off it still goes by push (or WhatsApp) if those are on; with every
 * channel off the in-app notice, written in the grant's own transaction, is the
 * delivery and the outbox records `in_app_only`. Quiet hours never hold it.
 * A failing provider is retried by the outbox, and one school's event never
 * reaches another school's guardian.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_smspref_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'smspref-school';
const OTHER = 'smspref-other';

let owner;
let app;
let base;
let school;
let other;
let fcm;
let whatsapp;
let notifications;
let smsService;
let realSender;
let senders;
let since = new Date(0);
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
  delete process.env.PUSH_PROVIDER;
  delete process.env.WHATSAPP_PROVIDER;
  delete process.env.SMS_PROVIDER;
  // Never quiet, unless a test closes the window.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  school = await buildSchool(auth, SLUG);
  other = await buildSchool(auth, OTHER);

  await smsSetup(school.tenantId);
  await smsSetup(other.tenantId);

  const { createApp } = await import('../dist/app.factory.js');
  senders = await import('../dist/notifications/senders.js');
  const { NotificationsService } = await import('../dist/notifications/notifications.service.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  fcm = app.get(senders.FCM_SENDER);
  whatsapp = app.get(senders.WHATSAPP_SENDER);
  notifications = app.get(NotificationsService);
  const { SmsService } = await import('../dist/sms/sms.service.js');
  smsService = app.get(SmsService);
  realSender = smsService.sender;

  for (const who of ['principal', 'teacher', 'parent', 'parent2', 'pupil']) {
    token[who] = await signIn(`${who}@${SLUG}.example`, SLUG);
  }
  token.stranger = await signIn(`parent@${OTHER}.example`, OTHER);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test.beforeEach(async () => {
  fcm.reset();
  smsService.sender = realSender;
  whatsapp.reset();
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';
  await owner.query('DELETE FROM notification');
  await owner.query('DELETE FROM device_token');
  await owner.query('DELETE FROM notification_preference');
  await owner.query('DELETE FROM sms_message');
  await owner.query('DELETE FROM notification_setting');
  await owner.query('DELETE FROM whatsapp_template');
  // audit_event is append-only: each test reads what happened since it began.
  since = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
});

// ------------------------------------------------------------------ plumbing

async function signIn(email, slug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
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
const put = (path, who, body) => call('PUT', path, who, body);
const patch = (path, who, body) => call('PATCH', path, who, body);
const del = (path, who) => call('DELETE', path, who);

const device = (installationId, over = {}) => ({
  installationId,
  token: `fcm-${installationId}-${randomUUID()}`,
  platform: 'android',
  appFlavour: 'parent',
  locale: 'en',
  ...over,
});

async function register(who, installationId, over) {
  const body = device(installationId, over);
  const { status } = await put('/v1/me/devices', who, body);
  assert.equal(status, 204);
  return body;
}

const audit = async (action) =>
  (
    await owner.query(
      'SELECT action, actor_user_id, before, after FROM audit_event WHERE action = $1 AND occurred_at >= $2',
      [action, since],
    )
  ).rows;

const rows = async (where = 'true', params = []) =>
  (
    await owner.query(
      `SELECT user_id, event_kind, channel, status, skip_reason, attempts, failure, deliver_after, next_attempt_at, device_token_id, provider_ref
         FROM notification WHERE ${where} ORDER BY created_at, id`,
      params,
    )
  ).rows;

async function until(check, what) {
  for (let i = 0; i < 100; i++) {
    const found = await check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`Timed out waiting for ${what}`);
}

async function buildSchool(auth, slug) {
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenantId = await one('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
    slug,
    `${slug} School`,
  ]);
  const branchId = await one(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const classId = await one(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
    [tenantId, branchId],
  );
  const people = {};
  for (const key of ['principal', 'teacher', 'parent', 'parent2', 'pupil']) {
    // parent2 has an email and no number: WhatsApp and SMS are not for them.
    const phone = key === 'parent2' ? null : `+9198000${Math.floor(10000 + Math.random() * 89999)}`;
    people[key] = await one(
      `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, key, `${key}@${slug}.example`, phone],
    );
    await auth.setPassword(tenantId, people[key], PASSWORD);
  }
  const sectionId = await one(
    `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
     VALUES ($1, $2, 'B', $3) RETURNING id`,
    [tenantId, classId, people.teacher],
  );
  for (const key of ['principal', 'teacher']) {
    await owner.query(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, $3, $3, $4, '2024-06-01')`,
      [tenantId, branchId, key, people[key]],
    );
  }
  const studentId = await one(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
     VALUES ($1, $2, 'ADM-1', 'Aarav', $3, $4) RETURNING id`,
    [tenantId, branchId, sectionId, people.pupil],
  );
  for (const key of ['parent', 'parent2']) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Guardian')`,
      [tenantId, studentId, people[key]],
    );
  }

  const role = async (key, module, level) => {
    const id = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    // chat is its own cell since ADR-0035; these people chat and set homework.
    for (const cell of module === 'smart_lms' ? ['smart_lms', 'chat'] : [module]) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, id, cell, level],
      );
    }
    return id;
  };
  const grant = (userId, roleId, branch) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)',
      [tenantId, userId, roleId, branch],
    );
  await grant(people.principal, await role('principal', 'roles_audit', 'W'), null);
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
     SELECT tenant_id, id, m, 'A', NULL FROM role, unnest(ARRAY['smart_lms', 'chat']) m
      WHERE tenant_id = $1 AND key = 'principal'`,
    [tenantId],
  );
  await grant(people.teacher, await role('teacher', 'smart_lms', 'W'), branchId);
  await grant(people.parent, await role('parent', 'smart_lms', 'R'), branchId);
  await grant(people.parent2, (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, 'parent'])).rows[0].id, branchId);
  await grant(people.pupil, await role('student', 'smart_lms', 'R'), branchId);

  return { tenantId, branchId, people, studentId, sectionId };
}

/** A class group: the teacher moderating, the pupil seated, both parents observing. */
async function group() {
  const { status, body } = await post('/v1/chat/channels', 'teacher', {
    kind: 'group',
    branchId: school.branchId,
    name: `Board practice ${randomUUID().slice(0, 6)}`,
    moderatorUserId: school.people.teacher,
    members: [
      { userId: school.people.pupil, partyKind: 'student', onBehalfOfStudentId: school.studentId },
      {
        userId: school.people.parent,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.studentId,
      },
      {
        userId: school.people.parent2,
        partyKind: 'guardian',
        memberRole: 'observer',
        onBehalfOfStudentId: school.studentId,
      },
    ],
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}

const say = async (channelId, who, text) => {
  const { status, body } = await post(`/v1/chat/channels/${channelId}/messages`, who, {
    body: text,
    clientTs: new Date().toISOString(),
    idempotencyKey: randomUUID(),
  });
  assert.equal(status, 201, JSON.stringify(body));
  return body.message;
};

// ------------------------------------------------------------------- devices

/** An approved sender and the pupil-login wording with its DLT id: SMS can really go. */
async function smsSetup(tenantId) {
  await owner.query(
    "INSERT INTO sms_sender (tenant_id, dlt_entity_id, header, approved) VALUES ($1, '1101234567890123456', 'SCHOOL', true)",
    [tenantId],
  );
  await owner.query(
    `INSERT INTO sms_template (tenant_id, key, name, body, variables, dlt_template_id, category)
     VALUES ($1, 'notify_pupil_login', 'Child given an app login',
             'Hello {#var#}, {#var#} has given your child an app login. If you did not expect this, please contact the school.',
             ARRAY['name', 'school'], '1107000000000000001', 'service_implicit')`,
    [tenantId],
  );
}

const choose = (who, e) =>
  put('/v1/me/notification-preferences', who, { events: [{ kind: 'pupil_login', ...e }] });

const login = (dedupe) => notifications.pupilLogin(school.tenantId, school.studentId, dedupe);

const smsTo = async (phone) =>
  (await owner.query('SELECT status, body FROM sms_message WHERE to_phone = $1 ORDER BY created_at', [phone]))
    .rows;
const phoneOf = async (who) =>
  (await owner.query('SELECT phone FROM app_user WHERE id = $1', [school.people[who]])).rows[0].phone;

// ------------------------------------------------------------------- tests

test('SMS on: the pupil-login SMS is an outbox row, sent through the school sender, and audited', async () => {
  await choose('parent', { push: false, whatsapp: false, sms: true });
  // The event enqueues and dispatches in one go.
  await login('sms-on');
  const queued = await rows("event_kind = 'pupil_login' AND user_id = $1", [school.people.parent]);
  assert.deepEqual(queued.map((r) => r.channel), ['sms']);
  assert.ok((await audit('notification.queued')).length >= 1, 'queued with its audit event');

  const [sent] = await rows("channel = 'sms' AND user_id = $1", [school.people.parent]);
  assert.equal(sent.status, 'sent');
  const messages = await smsTo(await phoneOf('parent'));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].status, 'sent');
  assert.match(messages[0].body, /has given your child an app login/);
  assert.equal(fcm.sent.length, 0, 'push was off');

  // The same login arriving twice tells nobody twice.
  await login('sms-on');
  await notifications.dispatchDue(school.tenantId);
  assert.equal((await smsTo(await phoneOf('parent'))).length, 1);
});

test('SMS off (the default): the notice is not dropped, it goes by push, and no SMS is sent', async () => {
  await register('parent', 'phone-pl1');
  const before = (await smsTo(await phoneOf('parent'))).length;
  await login('sms-off');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.filter((m) => m.data.kind === 'pupil_login').length, 1);
  assert.equal((await rows("channel = 'sms' AND user_id = $1", [school.people.parent])).length, 0);
  assert.equal((await smsTo(await phoneOf('parent'))).length, before);
});

test('SMS off and push off but WhatsApp on: still delivered, on WhatsApp', async () => {
  await choose('parent', { push: false, whatsapp: true, sms: false });
  await put('/v1/notifications/whatsapp-templates/notify_pupil_login/en', 'principal', {
    status: 'approved',
    bspTemplateName: 'pupil_login_en_v1',
  });
  await login('wa-only');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent.length, 1);
  assert.equal((await rows("channel = 'sms' AND user_id = $1", [school.people.parent])).length, 0);
});

test('every channel off: nothing leaves the building, and the row says the in-app notice stands', async () => {
  await register('parent', 'phone-pl2');
  await choose('parent', { push: false, whatsapp: false, sms: false });
  await login('all-off');
  const [row] = await rows("user_id = $1 AND event_kind = 'pupil_login'", [school.people.parent]);
  assert.equal(row.status, 'skipped');
  assert.equal(row.skip_reason, 'in_app_only', 'recorded, never silently dropped');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 0);
  assert.equal(whatsapp.sent.length, 0);

  // An ordinary event with every channel off is still simply opted out.
  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'homework', push: false, whatsapp: false, sms: false }],
  });
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'hw-off',
    recipients: [{ userId: school.people.parent }],
  });
  const hw = await rows("event_kind = 'homework'");
  assert.equal(hw[0].skip_reason, 'opted_out');
});

test('quiet hours do not delay the pupil-login alert, by SMS or push', async () => {
  await register('parent', 'phone-pl3');
  await choose('parent', { push: true, whatsapp: false, sms: true });
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0'; // always the small hours
  await login('quiet');
  const queued = await rows("event_kind = 'pupil_login' AND user_id = $1", [school.people.parent]);
  assert.equal(queued.length, 2);
  assert.ok(queued.every((r) => r.deliver_after === null), 'no hold');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 1);
  assert.equal((await rows("channel = 'sms' AND status = 'sent'")).length, 1);
});

test('a failing SMS provider is retried by the outbox, and the SMS goes out exactly once', async () => {
  await choose('parent', { push: false, whatsapp: false, sms: true });
  smsService.sender = { provider: 'broken', send: () => Promise.reject(new Error('503 gateway down')) };
  await login('sms-retry'); // enqueues and makes the first attempt, which fails
  let [row] = await rows("channel = 'sms' AND user_id = $1", [school.people.parent]);
  assert.equal(row.status, 'queued');
  assert.equal(row.attempts, 1);
  assert.match(row.failure, /503|failed/i);

  smsService.sender = realSender;
  await owner.query("UPDATE notification SET next_attempt_at = now() WHERE status = 'queued'");
  const second = await notifications.dispatchDue(school.tenantId);
  assert.equal(second.sent, 1);
  [row] = await rows("channel = 'sms' AND user_id = $1", [school.people.parent]);
  assert.equal(row.status, 'sent');
  assert.equal(row.attempts, 2);

  await notifications.dispatchDue(school.tenantId);
  assert.equal((await rows("channel = 'sms' AND status = 'sent'")).length, 1, 'no third try');
});

test('a guardian with no mobile number gets no SMS row, and the push still goes', async () => {
  await register('parent2', 'phone-pl4');
  await choose('parent2', { push: true, whatsapp: false, sms: false });
  await login('no-phone');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 1);
  assert.equal((await rows("channel = 'sms' AND user_id = $1", [school.people.parent2])).length, 0);
});

test('another school hears nothing of it, and cannot see the rows', async () => {
  await choose('parent', { push: true, whatsapp: false, sms: true });
  await register('parent', 'phone-pl5');
  await register('stranger', 'phone-pl6');
  await login('tenant');
  await notifications.dispatchDue(school.tenantId);
  await notifications.dispatchDue(other.tenantId);

  assert.ok((await rows("event_kind = 'pupil_login'")).length > 0);
  const owners = (
    await owner.query("SELECT DISTINCT tenant_id FROM notification WHERE event_kind = 'pupil_login'")
  ).rows;
  assert.deepEqual(owners.map((r) => r.tenant_id), [school.tenantId]);
  assert.equal(fcm.sent.length, 1, 'only this school\'s guardian was pushed');

  const { DatabaseService } = await import('../dist/database/index.js');
  const db = new DatabaseService();
  for (const table of ['notification', 'sms_message']) {
    const n = await db.withTenant(other.tenantId, async (c) =>
      (await c.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n,
    );
    assert.equal(n, 0, `${table}: cross-tenant read returns zero rows`);
  }
});

// ------------------------------------------------- S3-API-55: a parent with no app

test('never chose and no app on any phone: the safety alert goes by SMS', async () => {
  await login('never-chose-no-device');
  const mine = await rows("event_kind = 'pupil_login' AND user_id = $1", [school.people.parent]);
  assert.deepEqual(mine.map((r) => [r.channel, r.status]), [['sms', 'sent']]);
  await notifications.dispatchDue(school.tenantId);
  const messages = await smsTo(await phoneOf('parent'));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].status, 'sent');
  assert.equal(fcm.sent.length, 0);
  for (const e of await audit('notification.guardian_unreachable')) {
    assert.ok(!e.after.userIds.includes(school.people.parent), 'the parent was reached by SMS');
  }
});

test('never chose but has the app: push, and no SMS', async () => {
  await register('parent', 'phone-pl7');
  await login('never-chose-device');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.filter((m) => m.data.kind === 'pupil_login').length, 1);
  assert.equal((await rows("channel = 'sms' AND user_id = $1", [school.people.parent])).length, 0);
  assert.equal((await smsTo(await phoneOf('parent'))).length, 0);
});

test('an ordinary event is unchanged: never chose and no device is still no_device, not SMS', async () => {
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'hw-nodev',
    recipients: [{ userId: school.people.parent }],
  });
  const hw = await rows("event_kind = 'homework'");
  assert.deepEqual(hw.map((r) => [r.channel, r.skip_reason]), [['push', 'no_device']]);
  assert.equal((await audit('notification.guardian_unreachable')).length, 0);
});

test('SMS explicitly off and no device: in-app only, and the school can see the parent is unreachable', async () => {
  // Turning SMS on and off again leaves a stored row: a choice, unlike the defaults.
  await choose('parent', { push: true, whatsapp: false, sms: true });
  await choose('parent', { push: true, whatsapp: false, sms: false });
  await login('sms-off-no-device');
  await notifications.dispatchDue(school.tenantId);
  assert.equal((await rows("channel = 'sms' AND user_id = $1", [school.people.parent])).length, 0, 'the opt-out is respected');
  assert.equal((await smsTo(await phoneOf('parent'))).length, 0);
  assert.equal(fcm.sent.length, 0);
  const [row] = await rows("event_kind = 'pupil_login' AND user_id = $1", [school.people.parent]);
  assert.equal(row.status, 'skipped');
  assert.equal(row.skip_reason, 'no_device');
  const events = await audit('notification.guardian_unreachable');
  assert.equal(events.length, 1);
  assert.ok(events[0].after.userIds.includes(school.people.parent));
});

test('every channel explicitly off: in-app only, and the unreachable record is written once', async () => {
  await choose('parent', { push: false, whatsapp: false, sms: false });
  await login('all-off-unreachable');
  const events = await audit('notification.guardian_unreachable');
  assert.equal(events.length, 1);
  assert.ok(events[0].after.userIds.includes(school.people.parent));
  // Replaying the same login writes no second row, so no second record.
  await login('all-off-unreachable');
  assert.equal((await rows("event_kind = 'pupil_login' AND user_id = $1", [school.people.parent])).length, 1);
  assert.equal((await audit('notification.guardian_unreachable')).length, 1);
});

test('the unreachable record belongs to its own school only', async () => {
  await choose('parent', { push: false, whatsapp: false, sms: false });
  await login('xt-unreachable');
  const { DatabaseService } = await import('../dist/database/index.js');
  const db = new DatabaseService();
  const n = await db.withTenant(other.tenantId, async (c) =>
    (
      await c.query(
        "SELECT count(*)::int AS n FROM audit_event WHERE action = 'notification.guardian_unreachable' AND occurred_at >= $1",
        [since],
      )
    ).rows[0].n,
  );
  assert.equal(n, 0, 'cross-tenant read returns zero rows');
  assert.ok((await audit('notification.guardian_unreachable')).length >= 1);
});
