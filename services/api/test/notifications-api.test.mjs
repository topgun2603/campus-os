import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S3-MOB-10 over HTTP and through the service: devices, a person's choices,
 * the events that send, and the ways sending goes wrong.
 *
 * The senders are the logging fakes (no PUSH_PROVIDER, no WHATSAPP_PROVIDER),
 * taken from the running app so a test can make the next send fail the way a
 * provider does. Nothing leaves the machine.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_notify_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SLUG = 'notify-school';
const OTHER = 'notify-other-school';

let owner;
let app;
let base;
let school;
let other;
let fcm;
let whatsapp;
let notifications;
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

  const { createApp } = await import('../dist/app.factory.js');
  senders = await import('../dist/notifications/senders.js');
  const { NotificationsService } = await import('../dist/notifications/notifications.service.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  fcm = app.get(senders.FCM_SENDER);
  whatsapp = app.get(senders.WHATSAPP_SENDER);
  notifications = app.get(NotificationsService);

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
  whatsapp.reset();
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '24';
  await owner.query('DELETE FROM notification');
  await owner.query('DELETE FROM device_token');
  await owner.query('DELETE FROM notification_preference');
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

test('a phone is registered once per install, replaced on a new token, and removed at sign-out', async () => {
  const first = await register('parent', 'install-1');
  const again = { ...first, token: 'rotated-token' };
  assert.equal((await put('/v1/me/devices', 'parent', again)).status, 204);

  const list = await owner.query('SELECT user_id, token FROM device_token');
  assert.equal(list.rowCount, 1, 'one phone is one row however often FCM rotates the token');
  assert.equal(list.rows[0].token, 'rotated-token');
  assert.equal((await audit('device.registered')).length, 2);

  // The next person to sign in on that phone takes it over.
  await register('parent2', 'install-1');
  const taken = await owner.query('SELECT user_id FROM device_token');
  assert.equal(taken.rowCount, 1);
  assert.equal(taken.rows[0].user_id, school.people.parent2);

  // Somebody else cannot sign a phone out, and the call does not say so.
  assert.equal((await del('/v1/me/devices/install-1', 'parent')).status, 204);
  assert.equal((await owner.query('SELECT 1 FROM device_token')).rowCount, 1);

  assert.equal((await del('/v1/me/devices/install-1', 'parent2')).status, 204);
  assert.equal((await owner.query('SELECT 1 FROM device_token')).rowCount, 0);
  assert.equal((await audit('device.removed')).length, 1);
  // Again: nothing to remove, nothing wrong.
  assert.equal((await del('/v1/me/devices/install-1', 'parent2')).status, 204);
});

test('a device needs a token, and signing in is required', async () => {
  assert.equal((await put('/v1/me/devices', 'parent', { installationId: 'x', platform: 'android' })).status, 400);
  assert.equal((await put('/v1/me/devices', null, device('x'))).status, 401);
});

test('another school sees none of it: devices, choices and templates are per school', async () => {
  await register('parent', 'shared-install-id');
  await register('stranger', 'shared-install-id');
  assert.equal((await owner.query('SELECT 1 FROM device_token')).rowCount, 2, 'the same id in two schools is two phones');

  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'homework', push: false, whatsapp: false, sms: false }],
  });
  const theirs = await get('/v1/me/notification-preferences', 'stranger');
  assert.equal(theirs.body.events.find((e) => e.kind === 'homework').push, true);

  // The stranger cannot take down this school's phone by guessing its id.
  await del('/v1/me/devices/shared-install-id', 'stranger');
  const left = await owner.query('SELECT tenant_id FROM device_token');
  assert.deepEqual(left.rows.map((r) => r.tenant_id), [school.tenantId]);
});

test('an event in one school never reaches a phone in another', async () => {
  await register('stranger', 'their-phone');
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'cross-tenant',
    recipients: [{ userId: other.people.parent }],
  });
  assert.equal((await rows()).length, 0, 'a user from another school is not a recipient here');
  assert.equal(fcm.sent.length, 0);
});

// --------------------------------------------------------------- preferences

test('choices default to push on and the rest off, and every change is audited', async () => {
  const start = await get('/v1/me/notification-preferences', 'parent');
  assert.equal(start.status, 200);
  assert.equal(start.body.quietHours, true);
  assert.equal(start.body.hasPhone, true);
  assert.equal(start.body.events.length, 9, 'the eight everyone has (the library among them: staff borrow too), and a stop change, because this is a guardian');
  assert.ok(start.body.events.every((e) => e.push && !e.whatsapp && !e.sms));

  const changed = await put('/v1/me/notification-preferences', 'parent', {
    quietHours: false,
    events: [{ kind: 'fee_due', push: true, whatsapp: true, sms: false }],
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.quietHours, false);
  assert.equal(changed.body.events.find((e) => e.kind === 'fee_due').whatsapp, true);

  const [event] = await audit('notification.preferences_changed');
  assert.equal(event.actor_user_id, school.people.parent);
  assert.equal(event.before.events[0].whatsapp, false);
  assert.equal(event.after.events[0].whatsapp, true);

  // The same again changes nothing and writes nothing.
  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'fee_due', push: true, whatsapp: true, sms: false }],
  });
  assert.equal((await audit('notification.preferences_changed')).length, 1);
});

test('WhatsApp and SMS are refused for an account with no mobile number, but turning them off never is', async () => {
  const no = await put('/v1/me/notification-preferences', 'parent2', {
    events: [{ kind: 'homework', push: true, whatsapp: true, sms: false }],
  });
  assert.equal(no.status, 422, JSON.stringify(no.body));
  assert.equal((await get('/v1/me/notification-preferences', 'parent2')).body.hasPhone, false);
  assert.equal(
    (
      await put('/v1/me/notification-preferences', 'parent2', {
        events: [{ kind: 'homework', push: false, whatsapp: false, sms: false }],
      })
    ).status,
    200,
  );
});

// ----------------------------------------------------------------- the rules

test('a chat message pushes that something happened, and never what it said', async () => {
  const secret = 'Aarav scored 38/100 and the fee of Rs 45,000 is overdue';
  await register('parent', 'phone-a');
  const channel = await group();
  const sent = await (async () => say(channel, 'teacher', secret))();

  await until(() => fcm.sent.length === 1, 'the push');
  const [push] = fcm.sent;
  assert.equal(push.titleLocKey, 'push_title_chat_message');
  assert.equal(push.bodyLocKey, 'push_body_chat_message');
  assert.deepEqual(push.data, { kind: 'chat_message', channelId: channel, messageId: sent.id });
  // The two ids are random hex and carry "38" by chance about one run in four;
  // they were asserted above, so take them out and look at everything else.
  const wire = JSON.stringify(push)
    .replaceAll(channel, '<channel>')
    .replaceAll(sent.id, '<message>');
  for (const word of ['38', '45,000', 'scored', 'overdue', 'Rs']) {
    assert.ok(!wire.includes(word), `the push must not carry "${word}"`);
  }
  // Every seat that reads the message gets a row (a seat with no phone is
  // skipped), all created in one transaction, so "the first push row" is a
  // coin toss on the row id. Ask for the row of the parent whose phone this is,
  // and wait for it: fcm.sent fills when the provider is called, the row says
  // sent in a later transaction.
  const [row] = await until(async () => {
    const found = await rows("channel = 'push' AND user_id = $1", [school.people.parent]);
    return found.length === 1 && found[0].status === 'sent' ? found : null;
  }, "the parent push row to be recorded as sent");
  assert.equal(row.status, 'sent');
  assert.equal(JSON.stringify(row).includes('scored'), false);
  const stored = await owner.query('SELECT payload FROM notification');
  assert.ok(!JSON.stringify(stored.rows).includes('scored'));
});

test('a muted chat is not pushed, and the reason is recorded', async () => {
  await register('parent', 'phone-b');
  await register('parent2', 'phone-c');
  const channel = await group();
  const muted = await patch(`/v1/chat/channels/${channel}/preferences`, 'parent', { mute: 'always' });
  assert.equal(muted.status, 200, JSON.stringify(muted.body));

  await say(channel, 'teacher', 'Reading for Monday');
  await until(() => fcm.sent.length === 1, 'the push to the unmuted parent');
  await until(async () => (await rows("skip_reason = 'muted'")).length === 1, 'the muted row');

  assert.equal(fcm.sent.length, 1, 'only the parent who did not mute it is pushed');
  const [skipped] = await rows("status = 'skipped'");
  assert.equal(skipped.user_id, school.people.parent);
  assert.equal(skipped.skip_reason, 'muted');
});

test('a person who opted out of an event hears nothing of it', async () => {
  await register('parent', 'phone-d');
  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'homework', push: false, whatsapp: false, sms: false }],
  });
  const result = await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'opt-out',
    recipients: [{ userId: school.people.parent }],
  });
  assert.deepEqual(result, { queued: 0, skipped: 1 });
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 0);
  assert.equal((await rows())[0].skip_reason, 'opted_out');
});

test('quiet hours hold a push until morning, but not an absence alert', async () => {
  await register('parent', 'phone-e');
  // Open 0:00-0:00 is never open: always the small hours.
  process.env.CHAT_QUIET_HOURS_START = '0';
  process.env.CHAT_QUIET_HOURS_END = '0';

  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'quiet-1',
    recipients: [{ userId: school.people.parent }],
  });
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 0, 'held, not sent');
  const [held] = await rows();
  assert.equal(held.status, 'queued');
  assert.ok(held.deliver_after > new Date(), 'with a time to be sent');

  // A child marked absent is not something to hold until morning.
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'absence_alert',
    ref: { studentId: school.studentId },
    dedupe: 'quiet-2',
    recipients: [{ userId: school.people.parent }],
  });
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 1);
  assert.equal(fcm.sent[0].data.kind, 'absence_alert');

  // The morning comes (its time is moved to now) and the held one goes.
  await owner.query("UPDATE notification SET next_attempt_at = now() WHERE status = 'queued'");
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 2);
  assert.equal((await rows("status = 'sent'")).length, 2);
});

test('a person can turn quiet hours off', async () => {
  await register('parent', 'phone-f');
  await put('/v1/me/notification-preferences', 'parent', { quietHours: false });
  process.env.CHAT_QUIET_HOURS_END = '0';
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'quiet-off',
    recipients: [{ userId: school.people.parent }],
  });
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 1);
});

// ------------------------------------------------------------- going wrong

test('a token FCM reports dead is pruned, and not tried again', async () => {
  await register('parent', 'phone-g');
  fcm.failNext(new senders.InvalidTokenError('UNREGISTERED'));
  const event = (key) =>
    notifications.enqueue({
      tenantId: school.tenantId,
      kind: 'homework',
      ref: { homeworkId: randomUUID() },
      dedupe: key,
      recipients: [{ userId: school.people.parent }],
    });
  await event('dead-1');
  const done = await notifications.dispatchDue(school.tenantId);
  assert.equal(done.failed, 1);
  assert.equal(done.pruned, 1);
  assert.equal((await owner.query('SELECT 1 FROM device_token')).rowCount, 0);
  const [row] = await rows();
  assert.equal(row.status, 'failed');
  assert.match(row.failure, /token_invalid/);
  assert.equal(row.device_token_id, null);

  await event('dead-2');
  const later = (await rows()).filter((r) => r.status === 'skipped');
  assert.equal(later[0]?.skip_reason, 'no_device');
  assert.equal(fcm.sent.length, 0);
});

test('a provider error is retried with backoff, once, and never duplicated', async () => {
  await register('parent', 'phone-h');
  fcm.failNext(new senders.TransientProviderError('503 unavailable'));
  const input = {
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'retry-1',
    recipients: [{ userId: school.people.parent }],
  };
  await notifications.enqueue(input);
  const first = await notifications.dispatchDue(school.tenantId);
  assert.equal(first.retrying, 1);
  let [row] = await rows();
  assert.equal(row.status, 'queued');
  assert.equal(row.attempts, 1);
  assert.match(row.failure, /503/);
  assert.ok(row.next_attempt_at > new Date(Date.now() + 10_000), 'backed off');
  assert.equal(fcm.sent.length, 0);

  // Not yet due: the sweep leaves it alone.
  assert.equal((await notifications.dispatchDue(school.tenantId)).sent, 0);

  await owner.query('UPDATE notification SET next_attempt_at = now()');
  const second = await notifications.dispatchDue(school.tenantId);
  assert.equal(second.sent, 1);
  [row] = await rows();
  assert.equal(row.status, 'sent');
  assert.equal(row.attempts, 2);

  // The event arriving again, and the sweep running again, send nothing more.
  const replay = await notifications.enqueue(input);
  assert.deepEqual(replay, { queued: 0, skipped: 0 });
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.length, 1, 'exactly one push, however it was retried');
  assert.equal((await rows()).length, 1);
});

test('a provider that keeps failing is given up on', async () => {
  await register('parent', 'phone-i');
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'give-up',
    recipients: [{ userId: school.people.parent }],
  });
  for (let i = 0; i < 5; i++) {
    fcm.failNext(new senders.TransientProviderError('timeout'));
    await owner.query("UPDATE notification SET next_attempt_at = now() WHERE status = 'queued'");
    await notifications.dispatchDue(school.tenantId);
  }
  const [row] = await rows();
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, 5);
  assert.match(row.failure, /Gave up after 5 tries/);
});

test('two sweeps at once send a message once', async () => {
  await register('parent', 'phone-j');
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'homework',
    ref: { homeworkId: randomUUID() },
    dedupe: 'race',
    recipients: [{ userId: school.people.parent }],
  });
  await Promise.all([
    notifications.dispatchDue(school.tenantId),
    notifications.dispatchDue(school.tenantId),
    notifications.dispatchDue(school.tenantId),
  ]);
  assert.equal(fcm.sent.length, 1);
});

// ----------------------------------------------------------------- the events

test('absence, payment, fee due and a pupil login each tell the guardians, with ids only', async () => {
  await register('parent', 'phone-k');
  await register('parent2', 'phone-l');

  await notifications.absences(school.tenantId, [school.studentId], '2026-10-27');
  await notifications.absences(school.tenantId, [school.studentId], '2026-10-27');
  assert.equal(fcm.sent.length, 2, 'both guardians, once, however often it is reported');

  const invoice = (
    await owner.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on,
                            gross_paise, net_paise, paid_paise, status)
       VALUES ($1, $2, $3, 'INV-1', '2026-27', current_date + 2, 450000, 450000, 0, 'issued')
       RETURNING id`,
      [school.tenantId, school.branchId, school.studentId],
    )
  ).rows[0].id;
  await notifications.feeDue(school.tenantId);
  await notifications.dispatchDue(school.tenantId);
  await notifications.feeDue(school.tenantId);
  await notifications.dispatchDue(school.tenantId);
  assert.equal(fcm.sent.filter((m) => m.data.kind === 'fee_due').length, 2, 'once per bill per due date');

  const payment = (
    await owner.query(
      `INSERT INTO payment (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider,
                            idempotency_key)
       VALUES ($1, $2, $3, 450000, 'upi', 'succeeded', 'razorpay', $4) RETURNING id`,
      [school.tenantId, school.branchId, invoice, randomUUID()],
    )
  ).rows[0].id;
  await notifications.paymentCaptured(school.tenantId, payment);
  const receipts = fcm.sent.filter((m) => m.data.kind === 'payment_receipt');
  assert.equal(receipts.length, 2);
  assert.deepEqual(receipts[0].data, {
    kind: 'payment_receipt',
    invoiceId: invoice,
    studentId: school.studentId,
  });

  await notifications.pupilLogin(school.tenantId, school.studentId, 'login-1');
  await notifications.pupilLogin(school.tenantId, school.studentId, 'login-1');
  assert.equal(fcm.sent.filter((m) => m.data.kind === 'pupil_login').length, 2);

  const everything = JSON.stringify(fcm.sent);
  assert.ok(!everything.includes('450000') && !everything.includes('4500'), 'no amount in any push');
});

test('homework reaches the section’s pupils and guardians', async () => {
  await register('parent', 'phone-m');
  await register('pupil', 'phone-n', { appFlavour: 'student' });
  const subject = (
    await owner.query(
      "INSERT INTO subject (tenant_id, branch_id, academic_year, code, name) VALUES ($1, $2, '2026-27', 'MATH', 'Maths') RETURNING id",
      [school.tenantId, school.branchId],
    )
  ).rows[0].id;
  const homework = (
    await owner.query(
      `INSERT INTO homework (tenant_id, branch_id, section_id, subject_id, title, accepts, due_at,
                             set_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'Chapter 4 exercise, 38 marks', ARRAY['text'], now() + interval '2 days',
               $5, now(), $6) RETURNING id`,
      [school.tenantId, school.branchId, school.sectionId, subject, school.people.teacher, randomUUID()],
    )
  ).rows[0].id;
  await notifications.homeworkSet(school.tenantId, [homework]);
  assert.equal(fcm.sent.length, 2);
  assert.ok(fcm.sent.every((m) => m.data.kind === 'homework' && m.data.homeworkId === homework));
  assert.ok(!JSON.stringify(fcm.sent).includes('Chapter'), 'the title is fetched by the app, not pushed');
});

// ------------------------------------------------------------------ WhatsApp

test('WhatsApp goes only from an approved template, in the person’s language, and the DLT id is recorded', async () => {
  await register('parent', 'phone-o', { locale: 'hi' });
  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'homework', push: false, whatsapp: true, sms: false }],
  });
  const send = (key) =>
    notifications.enqueue({
      tenantId: school.tenantId,
      kind: 'homework',
      ref: { homeworkId: randomUUID() },
      dedupe: key,
      recipients: [{ userId: school.people.parent }],
    });

  // Nothing is approved yet: skipped, saying why.
  await send('wa-1');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent.length, 0);
  assert.equal((await rows())[0].skip_reason, 'template_not_approved');

  const listed = await get('/v1/notifications/whatsapp-templates', 'principal');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.length, 33, 'eleven events in three languages');
  assert.ok(listed.body.every((t) => !t.usable));
  assert.match(listed.body.find((t) => t.key === 'notify_homework' && t.language === 'hi').body, /\{\{1\}\}/);
  // English, Tamil, Hindi: the order a school is offered them in.
  assert.deepEqual(
    listed.body.filter((t) => t.key === 'notify_homework').map((t) => t.language),
    ['en', 'ta', 'hi'],
  );
  const tamil = listed.body.find((t) => t.key === 'notify_homework' && t.language === 'ta').body;
  assert.match(tamil, /வீட்டுப்பாடம்/);
  assert.equal(tamil.match(/\{\{[0-9]+\}\}/g).join(), '{{1}},{{2}}', 'the name, then the school');

  // Approving without the provider's name is refused.
  const bad = await put('/v1/notifications/whatsapp-templates/notify_homework/en', 'principal', {
    status: 'approved',
  });
  assert.equal(bad.status, 422);

  // English approved; the person's language is Hindi, so English is the fallback.
  const ok = await put('/v1/notifications/whatsapp-templates/notify_homework/en', 'principal', {
    status: 'approved',
    bspTemplateName: 'school_homework_en_v1',
    dltTemplateId: '1107161234567890123',
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.usable, true);
  assert.equal(ok.body.dltTemplateId, '1107161234567890123');
  await send('wa-2');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent.length, 1);
  assert.deepEqual(
    [whatsapp.sent[0].templateName, whatsapp.sent[0].language, whatsapp.sent[0].dltTemplateId],
    ['school_homework_en_v1', 'en', '1107161234567890123'],
  );
  assert.deepEqual(whatsapp.sent[0].variables, ['parent', `${SLUG} School`]);

  // Then Hindi is approved, and Hindi is used.
  await put('/v1/notifications/whatsapp-templates/notify_homework/hi', 'principal', {
    status: 'approved',
    bspTemplateName: 'school_homework_hi_v1',
  });
  await send('wa-3');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent[1].templateName, 'school_homework_hi_v1');
  assert.equal(whatsapp.sent[1].language, 'hi');

  // The app switches to Tamil; until Tamil is approved, English goes.
  await register('parent', 'phone-o', { locale: 'ta' });
  await send('wa-4');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent[2].templateName, 'school_homework_en_v1');
  const ta = await put('/v1/notifications/whatsapp-templates/notify_homework/ta', 'principal', {
    status: 'approved',
    bspTemplateName: 'school_homework_ta_v1',
  });
  assert.equal(ta.status, 200, JSON.stringify(ta.body));
  assert.equal(ta.body.language, 'ta');
  await send('wa-5');
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent[3].templateName, 'school_homework_ta_v1');
  assert.equal(whatsapp.sent[3].language, 'ta');

  assert.equal((await audit('whatsapp_template.set')).length, 3);
});

test('the template list is for the school’s administrators, not a parent', async () => {
  assert.equal((await get('/v1/notifications/whatsapp-templates', 'parent')).status, 403);
  assert.equal(
    (await put('/v1/notifications/whatsapp-templates/notify_homework/en', 'parent', { status: 'draft' })).status,
    403,
  );
  assert.equal((await put('/v1/notifications/whatsapp-templates/nope/en', 'principal', { status: 'draft' })).status, 404);
  // A language the product does not write in is not a template either.
  assert.equal(
    (await put('/v1/notifications/whatsapp-templates/notify_homework/fr', 'principal', { status: 'draft' })).status,
    404,
  );
});

test('a phone may report Tamil, Hindi or English, and nothing else', async () => {
  for (const locale of ['en', 'ta', 'hi']) {
    const { status } = await put('/v1/me/devices', 'parent', device(`phone-lang-${locale}`, { locale }));
    assert.equal(status, 204, locale);
  }
  const { rows: stored } = await owner.query(
    "SELECT locale FROM device_token WHERE installation_id = 'phone-lang-ta'",
  );
  assert.equal(stored[0].locale, 'ta');
  for (const locale of ['fr', 'TA', 'tamil']) {
    const { status } = await put('/v1/me/devices', 'parent', device(`phone-lang-bad`, { locale }));
    assert.equal(status, 400, locale);
  }
  // Out of the way of the tests that count what a parent's phones receive.
  await owner.query("DELETE FROM device_token WHERE installation_id LIKE 'phone-lang-%'");
});

test('a WhatsApp provider error is retried; SMS from a school with no registered sender is skipped', async () => {
  await register('parent', 'phone-p');
  await put('/v1/me/notification-preferences', 'parent', {
    events: [{ kind: 'notice', push: false, whatsapp: true, sms: true }],
  });
  await put('/v1/notifications/whatsapp-templates/notify_notice/en', 'principal', {
    status: 'approved',
    bspTemplateName: 'school_notice_en_v1',
  });
  whatsapp.failNext(new senders.TransientProviderError('429 slow down'));
  await notifications.enqueue({
    tenantId: school.tenantId,
    kind: 'notice',
    ref: { channelId: randomUUID(), messageId: randomUUID() },
    dedupe: 'wa-retry',
    recipients: [{ userId: school.people.parent }],
  });
  const first = await notifications.dispatchDue(school.tenantId);
  assert.equal(first.retrying, 1);
  assert.equal(first.skipped, 1, 'the school has not registered an SMS sender');
  assert.equal((await rows("channel = 'sms'"))[0].skip_reason, 'sms_not_registered');

  await owner.query("UPDATE notification SET next_attempt_at = now() WHERE status = 'queued'");
  await notifications.dispatchDue(school.tenantId);
  assert.equal(whatsapp.sent.length, 1);
  assert.equal((await rows("channel = 'whatsapp'"))[0].status, 'sent');
});
