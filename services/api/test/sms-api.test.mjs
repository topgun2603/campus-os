import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Sending an SMS a school is actually allowed to send.
 *
 * The DLT regime means a message can succeed here and never reach
 * anybody: send it without a registered entity, an approved header or
 * an operator template id and the carrier drops it silently. So most of
 * these tests are about refusing to send in the four states where that
 * would happen, each with its own answer, because a school that cannot
 * send needs to know which one it is in.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_sms_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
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
  // No SMS_PROVIDER, so the logging sender is used. Nothing leaves the
  // machine and the message is recorded as though it had.
  delete process.env.SMS_PROVIDER;

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.admin = await signIn('admin@sms.example');
  token.reader = await signIn('reader@sms.example');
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
    body: JSON.stringify({ tenantSlug: 'sms-school', email, password: PASSWORD }),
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
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, w) => call('GET', p, w);
const put = (p, w, b) => call('PUT', p, w, b);
const post = (p, w, b) => call('POST', p, w, b);

async function buildSchool() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('sms-school', 'SMS School') RETURNING id",
  );
  id.tenant = t.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [id.tenant, key, `${key}@sms.example`, 'active'],
    );
    await auth.setPassword(id.tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const role = async (key, level) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [id.tenant, key],
    );
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
      [id.tenant, rows[0].id, 'roles_audit', level],
    );
    return rows[0].id;
  };

  const grant = (userId, roleId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [id.tenant, userId, roleId],
    );

  await grant(await user('admin'), await role('admin', 'A'));
  await grant(await user('reader'), await role('reader', 'R'));
}

const TEMPLATE = {
  key: 'fee_reminder',
  name: 'Fee reminder',
  body: 'Dear {#var#}, fees of Rs {#var#} are due on {#var#}. - Greenwood',
  variables: ['guardian', 'amount', 'dueDate'],
  dltTemplateId: '1207161234567890123',
};

const VALUES = { guardian: 'Meera Sharma', amount: '25,000', dueDate: '12 April' };

const sendOne = (over = {}) =>
  post('sms/send', 'admin', {
    template: 'fee_reminder',
    to: '+919876543210',
    values: VALUES,
    idempotencyKey: `k-${randomUUID()}`,
    ...over,
  });

// ------------------------------------------- refusing to send into a void

test('with no registered sender, nothing is sent and the reason says what to do', async () => {
  /*
   * The whole point of this screen's error handling. Sending here would
   * "succeed" and the parent would hear nothing, because the operator
   * drops a message from an unregistered entity.
   */
  await put('sms/templates', 'admin', TEMPLATE);
  const { status, body } = await sendOne();
  assert.equal(status, 422);
  assert.match(body.message, /no registered sender/i);
});

test('a header of the wrong shape is refused before it reaches the operator', async () => {
  // Six characters is fixed by the regime, and send time is the wrong
  // moment to discover a bad one.
  const bad = await put('sms/sender', 'admin', { dltEntityId: '110100001234567890', header: 'grn' });
  assert.equal(bad.status, 400);
});

test('a sender can be registered, and starts unapproved', async () => {
  const { status, body } = await put('sms/sender', 'admin', {
    dltEntityId: '110100001234567890',
    header: 'GRNWDS',
  });
  assert.equal(status, 200);
  assert.equal(body.header, 'GRNWDS');
  // A school is set up here days before the operator finishes.
  assert.equal(body.approved, false);
});

test('an unapproved registration still sends nothing', async () => {
  const { status, body } = await sendOne();
  assert.equal(status, 422);
  assert.match(body.message, /not been approved/i);
});

test('a template with no operator id sends nothing either', async () => {
  await owner.query('UPDATE sms_sender SET approved = true WHERE tenant_id = $1', [id.tenant]);
  await put('sms/templates', 'admin', { ...TEMPLATE, key: 'waiting', dltTemplateId: undefined });

  const { status, body } = await sendOne({ template: 'waiting' });
  assert.equal(status, 422);
  assert.match(body.message, /no operator id/i);
});

test('a template nobody has written is a 404, not a 422', async () => {
  // "You have not set this up" and "this does not exist" send a reader
  // to different places.
  const { status } = await sendOne({ template: 'no_such_template' });
  assert.equal(status, 404);
});

// -------------------------------------------------------- the template

test('the placeholders and the names must agree, and the message says how', async () => {
  const { status, body } = await put('sms/templates', 'admin', {
    ...TEMPLATE,
    key: 'lopsided',
    variables: ['guardian'],
  });
  assert.equal(status, 422);
  assert.match(body.message, /3 placeholders and you named 1/);
});

test('a template reports whether it is usable and what it costs', async () => {
  const { body } = await get('sms/templates', 'reader');
  const reminder = body.find((t) => t.key === 'fee_reminder');
  assert.equal(reminder.usable, true);
  assert.equal(body.find((t) => t.key === 'waiting').usable, false);
  // Plain ASCII and short: one segment.
  assert.equal(reminder.segments, 1);
});

test('a rupee sign costs three messages, and is said before anybody sends one', async () => {
  /*
   * The trap worth surfacing at setup: ₹ is outside GSM-7, so the whole
   * message drops to the 70-character alphabet. A school that used "Rs"
   * for years triples its bill the day somebody types the symbol.
   */
  await put('sms/templates', 'admin', {
    key: 'rupee_sign',
    name: 'With a rupee sign',
    body: 'Dear {#var#}, fees of ₹{#var#} are due on {#var#}. Please pay at the school office.',
    variables: ['guardian', 'amount', 'dueDate'],
    dltTemplateId: '1207161234567890124',
  });
  const { body } = await get('sms/templates', 'reader');
  const withSign = body.find((t) => t.key === 'rupee_sign');
  assert.ok(withSign.segments >= 2, `expected more than one segment, got ${withSign.segments}`);
});

// ------------------------------------------------------------ the sending

test('a message is rendered, recorded and sent', async () => {
  const { status, body } = await sendOne({ idempotencyKey: 'reminder:one' });
  assert.equal(status, 201);
  assert.equal(body.status, 'sent');
  // The approved text with the values in it, and nothing else changed.
  assert.equal(body.body, 'Dear Meera Sharma, fees of Rs 25,000 are due on 12 April. - Greenwood');
  assert.equal(body.provider, 'log');
  assert.ok(body.sentAt);
  id.message = body.id;
});

test('a retry sends nothing and returns what was already sent', async () => {
  // An SMS sent twice costs money and annoys a parent, and the thing
  // most likely to send one is a job that ran again after a timeout.
  const again = await sendOne({ idempotencyKey: 'reminder:one' });
  assert.equal(again.body.id, id.message);

  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM sms_message WHERE idempotency_key = 'reminder:one'",
  );
  assert.equal(rows[0].n, 1);
});

test('a missing value stops the send rather than leaving a hole in it', async () => {
  /*
   * "fees of Rs  are due" has gone to a parent and cannot be unsent.
   */
  const { status, body } = await sendOne({
    values: { guardian: 'Meera Sharma', dueDate: '12 April' },
  });
  assert.equal(status, 422);
  assert.match(body.message, /amount/);
});

test('a number not in E.164 is refused', async () => {
  assert.equal((await sendOne({ to: '98765 43210' })).status, 400);
});

test('the log says what was sent, and keeps saying it', async () => {
  const { body } = await get('sms/messages', 'reader');
  const sent = body.find((m) => m.id === id.message);
  assert.ok(sent);
  assert.match(sent.body, /Meera Sharma/);
});

test('editing a template does not rewrite what already went out', async () => {
  // The same reason certificates snapshot their particulars.
  await put('sms/templates', 'admin', {
    ...TEMPLATE,
    body: 'Reworded entirely: {#var#}, {#var#}, {#var#}.',
  });
  const { body } = await get(`sms/messages/${id.message}`, 'reader');
  assert.match(body.body, /fees of Rs 25,000 are due/);
});

// ------------------------------------------------------------ permission

test('reading the setup is R, changing it is A, and sending is W', async () => {
  // A reader may see which templates exist and may not change one,
  // register a header, or send anything under the school's name.
  assert.equal((await get('sms/templates', 'reader')).status, 200);
  assert.equal((await get('sms/messages', 'reader')).status, 200);

  assert.equal(
    (await put('sms/sender', 'reader', { dltEntityId: '1', header: 'ABCDEF' })).status,
    403,
  );
  assert.equal((await put('sms/templates', 'reader', TEMPLATE)).status, 403);

  const refused = await post('sms/send', 'reader', {
    template: 'fee_reminder',
    to: '+919876543210',
    values: VALUES,
    idempotencyKey: `k-${randomUUID()}`,
  });
  assert.equal(refused.status, 403);
});

test('no token reaches none of it', async () => {
  assert.equal((await get('sms/templates', null)).status, 401);
  assert.equal((await get('sms/sender', null)).status, 401);
  assert.equal((await post('sms/send', null, {})).status, 401);
});
