import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import pg from 'pg';
import sharp from 'sharp';
import { migrate } from '@campus-os/migrate';

/**
 * The support desk, adoption health and sandbox reset (S4-API-22).
 *
 * What must hold:
 *
 * - a school raises a ticket and sees only its own: another school's ticket
 *   id is a 404 and its list holds none of them, and the database says the
 *   same to a session that asks without the API;
 * - the school's cell decides who raises and who only reads; the platform's
 *   cells decide who reads the queue, who assigns and replies, who closes - a
 *   school that authors a cell of the same name gets nothing;
 * - closing a closed ticket, or replying on one, is a 409 and changes nothing;
 * - every change is audited in the same transaction: an audit write that
 *   fails takes the change with it;
 * - adoption health is counted from recorded rows, each component shown, and
 *   a school with nothing recorded has no score rather than a zero;
 * - a reset is refused for a school not flagged a sandbox, for a wrong
 *   confirmation, and for a caller without the cell - and changes nothing;
 *   for a flagged sandbox it restores the seed, keeps the audit trail, and
 *   writes its own event; a failure part-way rolls the whole of it back;
 * - the sandbox flag cannot be changed once the tenant exists.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const MATRIX = join(REPO, 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_support_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const STORAGE = mkdtempSync(join(tmpdir(), 'campus-os-support-'));

let owner;
let appDb;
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
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = MATRIX;
  // The images of a message (S4-API-84) go to a folder of their own.
  process.env.STORAGE_DIR = STORAGE;
  delete process.env.UPLOADS_BUCKET;

  await seed();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.second = await signIn('platform', 'second@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.sales = await signIn('platform', 'sales@campusos.example');
  token.head = await signIn('greenwood', 'head@greenwood.example');
  token.teacher = await signIn('greenwood', 'teacher@greenwood.example');
  token.viewer = await signIn('greenwood', 'viewer@greenwood.example');
  token.riverHead = await signIn('riverdale', 'head@riverdale.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  await appDb?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, bearer, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, b) => call('GET', p, b);
const post = (p, b, payload) => call('POST', p, b, payload ?? {});

const desk = (school, ticket, action) => `platform/support/schools/${school}/tickets/${ticket}${action ? `/${action}` : ''}`;
const count = async (sql, params = []) => Number((await owner.query(sql, params)).rows[0].c);

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { seedDemoSchool } = await import('../dist/seed/demo-school.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind, sandbox = false) =>
    (
      await owner.query('INSERT INTO tenant (slug, name, kind, is_sandbox) VALUES ($1, $2, $3, $4) RETURNING id', [
        slug,
        name,
        kind,
        sandbox,
      ])
    ).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');
  id.empty = await tenant('emptyville', 'Emptyville Academy', 'school');
  id.demo = await tenant('demo-school', 'Demo School', 'school', true);
  id.demo2 = await tenant('demo-two', 'Demo Two', 'school', true);

  for (const t of [id.platform, id.greenwood, id.riverdale, id.empty]) {
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [t]);
  }

  const person = async (tenantId, name, email, roleKey, modules) => {
    const u = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
    const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      roleKey,
    ]);
    for (const [module, level] of modules) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)',
        [tenantId, r.rows[0].id, module, level],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, u.rows[0].id, r.rows[0].id],
    );
    return u.rows[0].id;
  };

  id.operator = await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [
    ['platform_support', 'A'],
    ['platform_sandbox', 'A'],
    ['platform_tenants', 'R'],
  ]);
  id.second = await person(id.platform, 'Meena', 'second@campusos.example', 'support_agent', [['platform_support', 'W']]);
  await person(id.platform, 'Reena', 'reader@campusos.example', 'support_reader', [
    ['platform_support', 'R'],
    ['platform_tenants', 'R'],
  ]);
  await person(id.platform, 'Asha', 'sales@campusos.example', 'billing', [['platform_tenants', 'A']]);

  // A principal who even authors the platform's cells for themselves.
  await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [
    ['support', 'W'],
    ['platform_support', 'A'],
    ['platform_sandbox', 'A'],
  ]);
  await person(id.greenwood, 'A Teacher', 'teacher@greenwood.example', 'class_teacher', [['support', 'R']]);
  await person(id.greenwood, 'A Viewer', 'viewer@greenwood.example', 'auditor', [['roles_audit', 'R']]);
  await person(id.riverdale, 'A Head', 'head@riverdale.example', 'principal', [['support', 'W']]);

  // The demo school is built by the seed, as the seed script builds it.
  await owner.query('BEGIN');
  await seedDemoSchool(owner, id.demo);
  await seedDemoSchool(owner, id.demo2);
  await owner.query('COMMIT');
}

// ------------------------------------------------------- raising a ticket

test('a school raises a ticket: numbered, with the first message, audited in its own trail', async () => {
  const raised = await post('support/tickets', token.head, {
    subject: 'Fee receipts show the wrong campus',
    body: 'Since Monday every receipt says North.',
    category: 'bug',
    priority: 'urgent',
  });
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  assert.equal(raised.body.number, 1);
  assert.equal(raised.body.status, 'open');
  assert.equal(raised.body.messages.length, 1);
  assert.equal(raised.body.messages[0].side, 'school');
  id.ticket = raised.body.id;

  const second = await post('support/tickets', token.head, { subject: 'Second', body: 'Another one' });
  assert.equal(second.body.number, 2);
  assert.equal(second.body.category, 'other');
  assert.equal(second.body.priority, 'normal');
  id.ticket2 = second.body.id;

  const { rows } = await owner.query(
    "SELECT actor_label FROM audit_event WHERE tenant_id = $1 AND action = 'support.ticket_raised'",
    [id.greenwood],
  );
  assert.equal(rows.length, 2);
});

test('the school’s cell decides who raises and who reads', async () => {
  assert.equal((await post('support/tickets', token.teacher, { subject: 'x', body: 'y' })).status, 403);
  assert.equal((await get('support/tickets', token.teacher)).status, 200);
  assert.equal((await get('support/tickets', token.viewer)).status, 403);
  assert.equal((await post('support/tickets', token.viewer, { subject: 'x', body: 'y' })).status, 403);
  assert.equal((await get('support/tickets')).status, 401);
});

test('an empty subject or body is refused', async () => {
  assert.equal((await post('support/tickets', token.head, { subject: '', body: 'y' })).status, 400);
  assert.equal((await post('support/tickets', token.head, { subject: 'x', body: '   ' })).status, 400);
  assert.equal((await post('support/tickets', token.head, { subject: 'x', category: 'rubbish', body: 'y' })).status, 400);
});

test('a school reading another school’s ticket gets a 404, and its own list holds none of them', async () => {
  const theirs = await get(`support/tickets/${id.ticket}`, token.riverHead);
  assert.equal(theirs.status, 404);
  assert.equal((await post(`support/tickets/${id.ticket}/replies`, token.riverHead, { body: 'hi' })).status, 404);
  const list = await get('support/tickets', token.riverHead);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items, []);

  const own = await get(`support/tickets/${id.ticket}`, token.head);
  assert.equal(own.status, 200);
  assert.equal(own.body.subject, 'Fee receipts show the wrong campus');
});

test('the database itself shows a school only its own tickets', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.riverdale]);
    assert.equal((await appDb.query('SELECT count(*)::int AS c FROM support_ticket')).rows[0].c, 0);
    assert.equal((await appDb.query('SELECT count(*)::int AS c FROM support_message')).rows[0].c, 0);
    // And it cannot write one into another school.
    await assert.rejects(
      appDb.query(
        `INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label)
         VALUES ($1, 99, 'sneaky', $2, 'x')`,
        [id.greenwood, randomUUID()],
      ),
      /row-level security/,
    );
  } finally {
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    assert.equal((await appDb.query('SELECT count(*)::int AS c FROM support_ticket')).rows[0].c, 2);
  } finally {
    await appDb.query('ROLLBACK');
  }
});

test('an audit write that fails takes the ticket with it', async () => {
  const before = await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]);
  await owner.query(
    `CREATE FUNCTION refuse_support_audit() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'audit refused'; END; $$`,
  );
  await owner.query(
    "CREATE TRIGGER refuse_support_audit BEFORE INSERT ON audit_event FOR EACH ROW WHEN (NEW.action = 'support.ticket_raised') EXECUTE FUNCTION refuse_support_audit()",
  );
  try {
    const refused = await post('support/tickets', token.head, { subject: 'Will not stick', body: 'x' });
    assert.equal(refused.status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_support_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_support_audit()');
  }
  assert.equal(await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]), before);
  assert.equal(await count('SELECT count(*) c FROM support_message WHERE tenant_id = $1', [id.greenwood]), before);
});

// ----------------------------------------------------------- the platform

test('the queue crosses schools for the platform alone, and counts by status', async () => {
  await post('support/tickets', token.riverHead, { subject: 'Riverdale asks', body: 'Hello' });
  const queue = await get('platform/support/tickets', token.operator);
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  const subjects = queue.body.items.map((t) => t.subject).sort();
  assert.deepEqual(subjects, ['Fee receipts show the wrong campus', 'Riverdale asks', 'Second']);
  assert.equal(queue.body.counts.open, 3);
  const schools = new Set(queue.body.items.map((t) => t.schoolSlug));
  assert.deepEqual([...schools].sort(), ['greenwood', 'riverdale']);
  // Headers only: no thread comes with the queue.
  assert.equal(queue.body.items[0].messages, undefined);

  assert.equal((await get('platform/support/tickets', token.reader)).status, 200);
});

test('no permission: a school, a platform user without the cell, and anyone signed out are refused', async () => {
  assert.equal((await get('platform/support/tickets', token.head)).status, 403, 'a school that authored the cell');
  assert.equal((await get('platform/support/tickets', token.sales)).status, 403, 'billing, without platform_support');
  assert.equal((await get('platform/support/tickets')).status, 401);
  assert.equal((await get(desk(id.greenwood, id.ticket), token.head)).status, 403);
  assert.equal((await post(desk(id.greenwood, id.ticket, 'assign'), token.reader)).status, 403, 'R cannot assign');
  assert.equal((await post(desk(id.greenwood, id.ticket, 'replies'), token.reader, { body: 'hi' })).status, 403);
  assert.equal((await post(desk(id.greenwood, id.ticket, 'close'), token.second)).status, 403, 'W cannot close');
});

test('triage: assign, reply, the school answers, and each step is audited in the school’s trail', async () => {
  const assigned = await post(desk(id.greenwood, id.ticket, 'assign'), token.operator, {});
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(assigned.body.status, 'in_progress');
  assert.match(assigned.body.assignedTo, /\(platform\)$/);
  assert.equal(assigned.body.schoolName, 'Greenwood Public');

  const answered = await post(desk(id.greenwood, id.ticket, 'replies'), token.operator, { body: 'Looking now.' });
  assert.equal(answered.status, 201);
  assert.equal(answered.body.status, 'waiting_on_school');
  assert.equal(answered.body.messages.at(-1).side, 'operator');

  const back = await post(`support/tickets/${id.ticket}/replies`, token.head, { body: 'Thank you.' });
  assert.equal(back.status, 201);
  assert.equal(back.body.status, 'in_progress', 'assigned, so it goes back to in progress');
  assert.equal(back.body.messages.length, 3);

  const { rows } = await owner.query(
    `SELECT action, actor_label FROM audit_event
      WHERE tenant_id = $1 AND entity_type = 'support_ticket' AND entity_id = $2
        AND action LIKE 'support.ticket_%' ORDER BY occurred_at`,
    [id.greenwood, id.ticket],
  );
  assert.deepEqual(
    rows.map((r) => r.action),
    ['support.ticket_raised', 'support.ticket_assigned', 'support.ticket_answered', 'support.ticket_replied'],
  );
  assert.match(rows[1].actor_label, /\(platform\)$/);
});

// ------------------------------------------------- telling the other side (S4-API-76)

const noticesOf = async (tenantId, userId) =>
  (
    await owner.query(
      `SELECT kind, title, about_type, about_id FROM user_notice
        WHERE tenant_id = $1 AND user_id = $2 AND about_id = $3 ORDER BY created_at, kind`,
      [tenantId, userId, id.ticket],
    )
  ).rows;
const userId = async (email) => (await owner.query('SELECT id FROM app_user WHERE email = $1', [email])).rows[0].id;

test('a raised ticket tells everyone who works the desk, and nobody who only reads it', async () => {
  const kinds = async (email) => (await noticesOf(id.platform, await userId(email))).map((n) => n.kind);
  assert.ok((await kinds('second@campusos.example')).includes('support_ticket_raised'));
  const [opsRaised] = await noticesOf(id.platform, id.operator);
  assert.equal(opsRaised.kind, 'support_ticket_raised');
  assert.equal(opsRaised.title, 'Greenwood Public raised #1: Fee receipts show the wrong campus');
  assert.equal(opsRaised.about_type, 'support_ticket');
  assert.deepEqual(await kinds('reader@campusos.example'), [], 'R on the desk is not working it');
  assert.deepEqual(await kinds('sales@campusos.example'), []);
  assert.equal(
    await count("SELECT count(*) AS c FROM audit_event WHERE tenant_id = $1 AND action = 'support.desk_notified'", [id.platform]) > 0,
    true,
    'and the platform trail says so',
  );
});

test('the desk’s answer tells the school; the school’s reply tells the assigned operator alone', async () => {
  const head = await userId('head@greenwood.example');
  const teacher = await userId('teacher@greenwood.example');
  assert.deepEqual((await noticesOf(id.greenwood, head)).map((n) => n.kind), ['support_answered']);
  assert.deepEqual(await noticesOf(id.greenwood, teacher), [], 'not somebody who never wrote on it');

  // Assigned to the operator by triage, so the reply reaches them and not Meena.
  const kinds = async (u) => (await noticesOf(id.platform, u)).map((n) => n.kind);
  assert.ok((await kinds(id.operator)).includes('support_school_replied'));
  assert.ok(!(await kinds(id.second)).includes('support_school_replied'));
  // Nobody is told about what they did themselves.
  assert.ok(!(await kinds(id.operator)).includes('support_ticket_assigned'));
});

test('another school is told nothing about this school’s ticket', async () => {
  assert.equal(
    await count("SELECT count(*) AS c FROM user_notice WHERE tenant_id = $1", [id.riverdale]),
    0,
  );
});

test('a login still marked invited is told the desk answered; a disabled one is not (S4-API-78)', async () => {
  // People & access makes a login 'invited', and signing in never changes
  // that: sign-in only shuts out 'disabled'. The raiser here is such a login.
  const raiser = await userId('head@riverdale.example');
  await owner.query("UPDATE app_user SET status = 'invited' WHERE id = $1", [raiser]);
  try {
    const raised = await post('support/tickets', token.riverHead, { subject: 'Invited asks', body: 'Hello' });
    assert.equal(raised.status, 201, JSON.stringify(raised.body));
    const ticket = raised.body.id;
    const told = async () =>
      (
        await owner.query(
          'SELECT kind FROM user_notice WHERE tenant_id = $1 AND user_id = $2 AND about_id = $3 ORDER BY created_at',
          [id.riverdale, raiser, ticket],
        )
      ).rows.map((n) => n.kind);

    assert.equal((await post(desk(id.riverdale, ticket, 'replies'), token.operator, { body: 'Answered' })).status, 201);
    assert.deepEqual(await told(), ['support_answered']);

    await owner.query("UPDATE app_user SET status = 'disabled' WHERE id = $1", [raiser]);
    assert.equal((await post(desk(id.riverdale, ticket, 'replies'), token.operator, { body: 'Again' })).status, 201);
    assert.deepEqual(await told(), ['support_answered'], 'a disabled login is told nothing more');
  } finally {
    await owner.query("UPDATE app_user SET status = 'active' WHERE id = $1", [raiser]);
  }
});

test('a person reads their own notices and marks them read; another person’s id changes nothing', async () => {
  const mine = await get('me/notices', token.head);
  assert.equal(mine.status, 200);
  const answered = mine.body.find((n) => n.kind === 'support_answered');
  assert.ok(answered && answered.readAt === null);
  assert.equal(answered.aboutId, id.ticket);

  const theirs = (await noticesOf(id.platform, id.operator))[0];
  const theirId = (await owner.query('SELECT id FROM user_notice WHERE tenant_id = $1 AND user_id = $2 LIMIT 1', [id.platform, id.operator])).rows[0].id;
  assert.ok(theirs);
  const sneaky = await post('me/notices/read', token.head, { ids: [theirId] });
  assert.equal(sneaky.status, 200);
  assert.equal(
    await count('SELECT count(*) AS c FROM user_notice WHERE id = $1 AND read_at IS NOT NULL', [theirId]),
    0,
  );

  const read = await post('me/notices/read', token.head, { ids: [answered.id] });
  assert.equal(read.body.find((n) => n.id === answered.id).readAt !== null, true);

  const bad = await post('me/notices/read', token.head, { ids: ['not-a-uuid'] });
  assert.equal(bad.status, 400);

  const all = await post('me/notices/read', token.operator);
  assert.ok(all.body.every((n) => n.readAt !== null), 'no ids: every unread one');
});

test('a ticket can be assigned to another desk member, and to nobody else', async () => {
  const to = await post(desk(id.greenwood, id.ticket2, 'assign'), token.operator, { assigneeId: id.second });
  assert.equal(to.status, 200, JSON.stringify(to.body));
  assert.match(to.body.assignedTo, /^Meena/);

  const billing = (await owner.query("SELECT id FROM app_user WHERE email = 'sales@campusos.example'")).rows[0].id;
  const refused = await post(desk(id.greenwood, id.ticket2, 'assign'), token.operator, { assigneeId: billing });
  assert.equal(refused.status, 422);
  const stranger = await post(desk(id.greenwood, id.ticket2, 'assign'), token.operator, { assigneeId: randomUUID() });
  assert.equal(stranger.status, 422);
});

test('the desk reads a thread by school and ticket; a wrong pair is a 404', async () => {
  const thread = await get(desk(id.greenwood, id.ticket), token.reader);
  assert.equal(thread.status, 200);
  assert.equal(thread.body.messages.length, 3);
  // The ticket is Greenwood's; asked for through Riverdale it does not exist.
  assert.equal((await get(desk(id.riverdale, id.ticket), token.reader)).status, 404);
  assert.equal((await get(desk(id.platform, id.ticket), token.reader)).status, 404);
  assert.equal((await get(desk(randomUUID(), id.ticket), token.reader)).status, 404);
});

test('closing a closed ticket is a 409 and changes nothing; so is replying on it', async () => {
  const closed = await post(desk(id.greenwood, id.ticket, 'close'), token.operator, { note: 'Fixed in 1.4.' });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'closed');
  assert.ok(closed.body.closedAt);
  assert.match(closed.body.closedBy, /\(platform\)$/);
  assert.equal(closed.body.messages.at(-1).body, 'Fixed in 1.4.');

  const closedAt = (await owner.query('SELECT closed_at, closed_by_label FROM support_ticket WHERE id = $1', [id.ticket])).rows[0];
  const again = await post(desk(id.greenwood, id.ticket, 'close'), token.operator, { note: 'Again' });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'ticket_closed');
  const after = (await owner.query('SELECT closed_at, closed_by_label FROM support_ticket WHERE id = $1', [id.ticket])).rows[0];
  assert.deepEqual(after, closedAt, 'who closed it, and when, is not overwritten');
  assert.equal(await count('SELECT count(*) c FROM support_message WHERE ticket_id = $1', [id.ticket]), 4);

  const replied = await post(`support/tickets/${id.ticket}/replies`, token.head, { body: 'One more thing' });
  assert.equal(replied.status, 409);
  assert.equal(replied.body.code, 'ticket_closed');
  assert.equal((await post(desk(id.greenwood, id.ticket, 'replies'), token.operator, { body: 'x' })).status, 409);
  assert.equal((await post(desk(id.greenwood, id.ticket, 'assign'), token.operator, {})).status, 409);

  const queue = await get('platform/support/tickets', token.operator);
  assert.equal(queue.body.counts.closed, 1);
  assert.equal(queue.body.items.at(-1).status, 'closed', 'closed work is last');
});

test('rating a closed ticket tells the operator who had it, and nobody else on the desk (S4-API-79)', async () => {
  const rated = await post(`support/tickets/${id.ticket}/rating`, token.head, { rating: 4, comment: 'Quick and clear.' });
  assert.ok(rated.status === 200 || rated.status === 201, JSON.stringify(rated.body));
  const told = (await noticesOf(id.platform, id.operator)).filter((n) => n.kind === 'support_rated');
  assert.equal(told.length, 1);
  assert.equal(told[0].title, 'Greenwood Public rated #1: 4 of 5');
  assert.ok(!(await noticesOf(id.platform, id.second)).some((n) => n.kind === 'support_rated'));

  const twice = await post(`support/tickets/${id.ticket}/rating`, token.head, { rating: 1 });
  assert.equal(twice.status, 409);
  assert.equal((await noticesOf(id.platform, id.operator)).filter((n) => n.kind === 'support_rated').length, 1, 'a refused rating tells nobody');
});

test('the queue function answers the platform and returns nothing to a school', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    assert.equal((await appDb.query('SELECT * FROM app_platform_support_queue(100)')).rowCount, 0);
  } finally {
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.platform]);
    assert.equal((await appDb.query('SELECT * FROM app_platform_support_queue(100)')).rowCount, 4);
  } finally {
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  try {
    assert.equal((await appDb.query('SELECT * FROM app_platform_support_queue(100)')).rowCount, 0, 'no tenant, no rows');
  } finally {
    await appDb.query('ROLLBACK');
  }
});

// ------------------------------------------------------------ adoption

test('a school with nothing recorded has no score, not a zero', async () => {
  const one = await get(`platform/tenants/${id.empty}/adoption`, token.operator);
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.score, null);
  assert.equal(one.body.band, 'no_data');
  assert.equal(one.body.isSandbox, false);
  assert.deepEqual(
    one.body.components.map((c) => [c.key, c.score, c.denominator]),
    [
      ['logins', null, 0],
      ['attendance', null, 0],
      ['online_fees', null, 0],
      ['homework', null, 0],
    ],
  );
});

test('adoption is counted from recorded rows, and each component says what it counted', async () => {
  // The demo school: seeded pupils and sections, nobody has signed in, nothing marked.
  const section = (await owner.query('SELECT id, branch_id FROM section WHERE tenant_id = $1 LIMIT 1', [id.demo])).rows[0];
  const sections = await count('SELECT count(*) c FROM section WHERE tenant_id = $1', [id.demo]);
  const staff = (await owner.query('SELECT user_id FROM staff WHERE tenant_id = $1 LIMIT 1', [id.demo])).rows[0].user_id;
  const student = (await owner.query('SELECT id, branch_id FROM student WHERE tenant_id = $1 LIMIT 1', [id.demo])).rows[0];

  await owner.query(
    `INSERT INTO homework (tenant_id, branch_id, section_id, title, accepts, due_at, set_by_user_id, client_ts, idempotency_key)
     VALUES ($1, $2, $3, 'Fractions', ARRAY['text'], now() + interval '2 days', $4, now(), 'hw-1')`,
    [id.demo, section.branch_id, section.id, staff],
  );
  const days = (
    await owner.query(
      `SELECT d::date AS d FROM generate_series(current_date - 6, current_date - 1, interval '1 day') d
        WHERE extract(isodow FROM d) < 6 ORDER BY d DESC LIMIT 2`,
    )
  ).rows.map((r) => r.d);
  for (const [i, date] of days.entries()) {
    await owner.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, state, source, marked_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'present', 'teacher', $5, now(), $6)`,
      [id.demo, student.branch_id, student.id, date, staff, `att-${i}`],
    );
  }

  const one = await get(`platform/tenants/${id.demo}/adoption`, token.operator);
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.isSandbox, true);
  const by = Object.fromEntries(one.body.components.map((c) => [c.key, c]));
  assert.equal(by.homework.numerator, 1);
  assert.equal(by.homework.denominator, sections);
  assert.equal(by.homework.score, Math.round((1 / sections) * 100));
  assert.equal(by.attendance.numerator, 2);
  assert.ok(by.attendance.denominator >= 20 && by.attendance.denominator <= 23, `weekdays in 30 days: ${by.attendance.denominator}`);
  assert.equal(by.attendance.score, Math.round((2 / by.attendance.denominator) * 100));
  assert.equal(by.online_fees.score, null, 'no payments, nothing to measure');
  assert.equal(by.logins.numerator, 0);
  assert.ok(by.logins.denominator > 0);
  assert.equal(by.logins.score, 0, 'accounts exist and nobody signed in: that is a real zero');

  const measured = [by.logins, by.attendance, by.homework].map((c) => c.score);
  assert.equal(one.body.score, Math.round(measured.reduce((a, b) => a + b, 0) / measured.length));
  assert.equal(one.body.band, 'at_risk');
});

test('the overview lists every school, lowest first, schools with no data last', async () => {
  const all = await get('platform/adoption', token.reader);
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.equal(all.body.windowDays, 30);
  assert.deepEqual(
    all.body.items.map((s) => s.schoolSlug).sort(),
    ['demo-school', 'demo-two', 'emptyville', 'greenwood', 'riverdale'],
  );
  assert.equal(all.body.items.at(-1).schoolSlug, 'emptyville');
  assert.ok(all.body.items.slice(0, -1).every((s) => s.score !== null));
  const greenwood = all.body.items.find((s) => s.schoolSlug === 'greenwood');
  const signedIn = await count('SELECT count(DISTINCT user_id) c FROM auth_session WHERE tenant_id = $1', [id.greenwood]);
  assert.equal(greenwood.components.find((c) => c.key === 'logins').numerator, signedIn);

  assert.equal((await get('platform/adoption', token.head)).status, 403);
  assert.equal((await get('platform/adoption', token.second)).status, 403, 'W on the desk is not R on tenants');
  assert.equal((await get(`platform/tenants/${randomUUID()}/adoption`, token.operator)).status, 404);
  assert.equal((await get(`platform/tenants/${id.platform}/adoption`, token.operator)).status, 404);
});

test('the score helpers: bands and shares', async () => {
  const { bandOf, share } = await import('../dist/support/adoption.service.js');
  assert.equal(share(0, 0), null);
  assert.equal(share(1, 3), 33);
  assert.equal(share(5, 3), 100);
  assert.equal(bandOf(null), 'no_data');
  assert.equal(bandOf(70), 'healthy');
  assert.equal(bandOf(69), 'watch');
  assert.equal(bandOf(40), 'watch');
  assert.equal(bandOf(39), 'at_risk');
  assert.equal(bandOf(0), 'at_risk');
});

// ------------------------------------------------------- sandbox reset

const reset = (school, confirm, bearer = token.operator) =>
  post(`platform/tenants/${school}/sandbox-reset`, bearer, confirm === undefined ? {} : { confirm });

test('a school not flagged as a sandbox is refused, and nothing of it changes', async () => {
  const snapshot = async () => ({
    users: await count('SELECT count(*) c FROM app_user WHERE tenant_id = $1', [id.greenwood]),
    tickets: await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]),
    roles: await count('SELECT count(*) c FROM role WHERE tenant_id = $1', [id.greenwood]),
    audit: await count('SELECT count(*) c FROM audit_event WHERE tenant_id = $1', [id.greenwood]),
  });
  const before = await snapshot();
  for (const confirm of ['greenwood', 'something else']) {
    const refused = await reset(id.greenwood, confirm);
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    assert.equal(refused.body.code, 'not_a_sandbox');
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await reset(id.riverdale, 'riverdale')).body.code, 'not_a_sandbox');
  assert.equal((await reset(id.platform, 'platform')).status, 404, 'the platform is not a school');
  assert.equal((await reset(randomUUID(), 'x')).status, 404);
});

test('the sandbox flag cannot be set or cleared once the tenant exists', async () => {
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.greenwood]);
    await assert.rejects(appDb.query('UPDATE tenant SET is_sandbox = true WHERE id = $1', [id.greenwood]), /fixed when it is created/);
  } finally {
    await appDb.query('ROLLBACK');
  }
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.demo]);
    await assert.rejects(appDb.query('UPDATE tenant SET is_sandbox = false WHERE id = $1', [id.demo]), /fixed when it is created/);
  } finally {
    await appDb.query('ROLLBACK');
  }
  await assert.rejects(
    owner.query("INSERT INTO tenant (slug, name, kind, is_sandbox) VALUES ('p2', 'P2', 'open', true)"),
    /tenant_sandbox_is_a_school/,
  );
  assert.equal(await count('SELECT count(*) c FROM tenant WHERE is_sandbox'), 2);
});

test('a reset needs the cell, and a typed confirmation that matches', async () => {
  assert.equal((await reset(id.demo, 'demo-school', token.head)).status, 403, 'a school that authored the cell');
  assert.equal((await reset(id.demo, 'demo-school', token.second)).status, 403, 'desk W is not sandbox A');
  assert.equal((await reset(id.demo, 'demo-school', token.reader)).status, 403);
  assert.equal((await reset(id.demo, 'demo-school', token.sales)).status, 403);
  assert.equal((await reset(id.demo, 'demo-school', null)).status, 401);

  const wrong = await reset(id.demo, 'Demo School');
  assert.equal(wrong.status, 422);
  assert.equal(wrong.body.code, 'confirmation_mismatch');
  assert.equal((await reset(id.demo, '')).status, 400, 'an empty confirmation fails validation');
  assert.equal((await reset(id.demo, undefined)).status, 400);
  assert.equal(await count('SELECT count(*) c FROM homework WHERE tenant_id = $1', [id.demo]), 1, 'nothing was deleted');
});

test('a sandbox holding a record the service may not delete is refused whole, naming it', async () => {
  const sections = await count('SELECT count(*) c FROM section WHERE tenant_id = $1', [id.demo]);
  const blocked = await reset(id.demo, 'demo-school');
  assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
  assert.equal(blocked.body.code, 'reset_blocked');
  assert.match(blocked.body.message, /homework/);
  assert.equal(await count('SELECT count(*) c FROM section WHERE tenant_id = $1', [id.demo]), sections);
  assert.equal(await count('SELECT count(*) c FROM homework WHERE tenant_id = $1', [id.demo]), 1);
});

test('a failure part-way rolls the whole reset back', async () => {
  const students = await count('SELECT count(*) c FROM student WHERE tenant_id = $1', [id.demo2]);
  await owner.query(
    `CREATE FUNCTION refuse_student_delete() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'students are protected'; END; $$`,
  );
  await owner.query(
    'CREATE TRIGGER refuse_student_delete BEFORE DELETE ON student FOR EACH ROW EXECUTE FUNCTION refuse_student_delete()',
  );
  try {
    const blocked = await reset(id.demo2, 'demo-two');
    assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
    assert.equal(blocked.body.code, 'reset_blocked');
    assert.match(blocked.body.message, /student/);
  } finally {
    await owner.query('DROP TRIGGER refuse_student_delete ON student');
    await owner.query('DROP FUNCTION refuse_student_delete()');
  }
  assert.equal(await count('SELECT count(*) c FROM student WHERE tenant_id = $1', [id.demo2]), students);
  
  assert.equal(await count("SELECT count(*) c FROM audit_event WHERE tenant_id = $1 AND action = 'sandbox.reset'", [id.demo2]), 0);
});

test('a flagged sandbox is restored to its seed, keeps its audit trail, and records the reset', async () => {
  // Something the demo did since the seed.
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EXTRA', 'Added by a prospect')", [id.demo2]);
  await owner.query(
    `INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label)
     VALUES ($1, 1, 'Raised in the sandbox', $2, 'Someone')`,
    [id.demo2, randomUUID()],
  );
  const seededStudents = await count('SELECT count(*) c FROM student WHERE tenant_id = $1', [id.demo2]);
  const auditBefore = await count('SELECT count(*) c FROM audit_event WHERE tenant_id = $1', [id.demo2]);
  const platformAuditBefore = await count('SELECT count(*) c FROM audit_event WHERE tenant_id = $1', [id.platform]);

  const done = await reset(id.demo2, 'demo-two');
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.schoolSlug, 'demo-two');
  assert.ok(done.body.rowsDeleted > seededStudents);
  assert.equal(done.body.restored.students, seededStudents);

  assert.equal(await count("SELECT count(*) c FROM branch WHERE tenant_id = $1 AND code = 'EXTRA'", [id.demo2]), 0, 'a prospect’s branch is gone');
    assert.equal(await count('SELECT count(*) c FROM attendance_mark WHERE tenant_id = $1', [id.demo2]), 0);
  assert.equal(await count('SELECT count(*) c FROM student WHERE tenant_id = $1', [id.demo2]), seededStudents);
  assert.equal(await count('SELECT count(*) c FROM branch WHERE tenant_id = $1', [id.demo2]), 2);
  assert.equal(await count("SELECT count(*) c FROM app_user WHERE tenant_id = $1 AND email = 'principal@greenwood.example'", [id.demo2]), 1);
  assert.equal(
    await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.demo2]),
    1,
    'the support history is not the seed’s to delete',
  );
  assert.equal((await owner.query('SELECT is_sandbox FROM tenant WHERE id = $1', [id.demo2])).rows[0].is_sandbox, true);

  assert.ok(
    (await count('SELECT count(*) c FROM audit_event WHERE tenant_id = $1', [id.demo2])) > auditBefore,
    'the trail was kept and grew',
  );
  const event = (
    await owner.query("SELECT actor_label, after FROM audit_event WHERE tenant_id = $1 AND action = 'sandbox.reset'", [id.demo2])
  ).rows;
  assert.equal(event.length, 1);
  assert.match(event[0].actor_label, /^Gowtham \(platform\)$/);
  assert.equal(event[0].after.restored.students, seededStudents);
  assert.equal(await count('SELECT count(*) c FROM audit_event WHERE tenant_id = $1', [id.platform]), platformAuditBefore);

  // The other schools never noticed.
  assert.equal(await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]), 2);

  // And it is repeatable.
  assert.equal((await reset(id.demo2, 'demo-two')).status, 200);
  assert.equal(await count('SELECT count(*) c FROM student WHERE tenant_id = $1', [id.demo2]), seededStudents);
});

test('the order a reset deletes in puts children before the tables they reference', async () => {
  const { deleteOrder } = await import('../dist/support/sandbox.service.js');
  const t = (name, oid) => ({ name, oid });
  const order = deleteOrder(
    [t('student', 1), t('section', 2), t('branch', 3), t('mark', 4)],
    [
      { child: 1, parent: 2 },
      { child: 2, parent: 3 },
      { child: 4, parent: 1 },
      { child: 1, parent: 1 },
      { child: 9, parent: 3 },
    ],
  );
  assert.deepEqual(order.map((x) => x.name), ['mark', 'student', 'section', 'branch']);
  // A cycle does not hang it: every table is still named once.
  const cyclic = deleteOrder([t('a', 1), t('b', 2)], [{ child: 1, parent: 2 }, { child: 2, parent: 1 }]);
  assert.equal(cyclic.length, 2);
});

// ------------------------------------------------- images on a message (S4-API-84)

const storedFiles = () => readdirSync(STORAGE, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.endsWith('.type')).length;

/** A multipart call: text fields and files ({ name, bytes, type }) in `images`. */
const upload = async (path, bearer, fields, files = []) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const f of files) form.append('images', new Blob([f.bytes], { type: f.type }), f.name);
  const response = await fetch(`${base}/v1/${path}`, {
    method: 'POST',
    headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
    body: form,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const fetchBytes = async (path, bearer) => {
  const response = await fetch(`${base}/v1/${path}`, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
};

const picture = (width, height, colour) => sharp({ create: { width, height, channels: 3, background: colour } });
const png = await picture(64, 48, '#336699').png().toBuffer();
const jpeg = await picture(80, 60, '#aa3333').jpeg().toBuffer();
const webp = await picture(32, 32, '#33aa33').webp().toBuffer();
const asset = (name, bytes, type) => ({ name, bytes, type });
const isImage = (bytes) => bytes.subarray(0, 4).toString('hex') === '89504e47' || bytes.subarray(0, 3).toString('hex') === 'ffd8ff';

test('a school raises a ticket with two images: stored, listed, and read by the school and the desk', async () => {
  const filesBefore = storedFiles();
  const raised = await upload(
    'support/tickets',
    token.head,
    { subject: 'Receipt looks wrong', body: 'See the pictures.', category: 'bug' },
    [asset('receipt screen.png', png, 'image/png'), asset('phone.jpg', jpeg, 'image/jpeg')],
  );
  assert.equal(raised.status, 201, JSON.stringify(raised.body));
  id.imgTicket = raised.body.id;
  const [first, ...rest] = raised.body.messages;
  assert.equal(rest.length, 0);
  assert.equal(first.attachments.length, 2);
  assert.deepEqual(first.attachments.map((a) => a.contentType).sort(), ['image/jpeg', 'image/png']);
  assert.ok(first.attachments.every((a) => a.byteSize > 0 && a.width > 0 && a.height > 0));
  assert.equal(first.attachments.find((a) => a.contentType === 'image/png').fileName, 'receipt screen.png');
  assert.equal(storedFiles(), filesBefore + 2);

  for (const attachment of first.attachments) {
    const own = await fetchBytes(`support/tickets/${id.imgTicket}/attachments/${attachment.id}`, token.head);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-type'), attachment.contentType);
    assert.equal(own.headers.get('cache-control'), 'private, no-store');
    assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
    assert.match(own.headers.get('content-disposition'), /^inline; filename\*=UTF-8''/);
    assert.ok(isImage(own.bytes));
    // The desk reads the same bytes, by its own route.
    const desked = await fetchBytes(`${desk(id.greenwood, id.imgTicket)}/attachments/${attachment.id}`, token.operator);
    assert.equal(desked.status, 200);
    assert.deepEqual(desked.bytes, own.bytes);
  }
  const onTheDesk = await get(desk(id.greenwood, id.imgTicket), token.operator);
  assert.equal(onTheDesk.body.messages[0].attachments.length, 2);

  const audits = (
    await owner.query(
      "SELECT summary, after FROM audit_event WHERE tenant_id = $1 AND action = 'support.attachment_added' AND entity_id = $2",
      [id.greenwood, id.imgTicket],
    )
  ).rows;
  assert.equal(audits.length, 2, 'one event per file');
  assert.ok(audits.every((a) => a.after.ticketNumber === raised.body.number && a.after.fileName && a.after.bytes > 0));
});

test('the desk answers with an image and the school reads it; the school replies with a WebP', async () => {
  const answered = await upload(desk(id.greenwood, id.imgTicket, 'replies'), token.operator, { body: 'Is it like this?' }, [
    asset('how-it-looks.png', png, 'image/png'),
  ]);
  assert.equal(answered.status, 201, JSON.stringify(answered.body));
  const message = answered.body.messages.at(-1);
  assert.equal(message.side, 'operator');
  assert.equal(message.attachments.length, 1);
  const school = await fetchBytes(`support/tickets/${id.imgTicket}/attachments/${message.attachments[0].id}`, token.head);
  assert.equal(school.status, 200);
  assert.equal(school.headers.get('content-type'), 'image/png');

  const back = await upload(`support/tickets/${id.imgTicket}/replies`, token.head, { body: 'Yes, like that.' }, [
    asset('mine.webp', webp, 'image/webp'),
  ]);
  assert.equal(back.status, 201, JSON.stringify(back.body));
  assert.equal(back.body.messages.at(-1).attachments[0].contentType, 'image/webp');
  assert.equal(back.body.messages.at(-1).attachments[0].fileName, 'mine.webp');
});

test('only an image is accepted, by its bytes: a PDF renamed .png, junk labelled image/png, 6 files and 11 MB are refused and nothing is kept', async () => {
  const tickets = await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]);
  const attachments = await count('SELECT count(*) c FROM support_attachment WHERE tenant_id = $1', [id.greenwood]);
  const filesBefore = storedFiles();
  const fields = { subject: 'Refused', body: 'Will not be kept' };
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

  const renamed = await upload('support/tickets', token.head, fields, [asset('screenshot.png', pdf, 'image/png')]);
  assert.equal(renamed.status, 415, JSON.stringify(renamed.body));
  assert.match(renamed.body.message, /JPEG, PNG or WebP/);
  const html = await upload('support/tickets', token.head, fields, [asset('x.png', Buffer.from('<html><script>1</script>'), 'image/png')]);
  assert.equal(html.status, 415);
  // Starts like a JPEG, decodes as nothing.
  const broken = await upload('support/tickets', token.head, fields, [asset('x.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]), 'image/jpeg')]);
  assert.equal(broken.status, 415);

  const six = await upload('support/tickets', token.head, fields, Array.from({ length: 6 }, (_, i) => asset(`p${i}.png`, png, 'image/png')));
  assert.equal(six.status, 422, JSON.stringify(six.body));
  assert.match(six.body.message, /at most 5 images/);
  const five = await upload('support/tickets', token.head, { subject: 'Exactly five', body: 'Five fit' }, Array.from({ length: 5 }, (_, i) => asset(`p${i}.png`, png, 'image/png')));
  assert.equal(five.status, 201, JSON.stringify(five.body));
  assert.equal(five.body.messages[0].attachments.length, 5);

  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(11 * 1024 * 1024, 1)]);
  const tooBig = await upload(`support/tickets/${id.imgTicket}/replies`, token.head, { body: 'Too big' }, [asset('big.jpg', big, 'image/jpeg')]);
  assert.equal(tooBig.status, 413, JSON.stringify(tooBig.body));

  assert.equal(await count('SELECT count(*) c FROM support_ticket WHERE tenant_id = $1', [id.greenwood]), tickets + 1, 'only the five-image ticket');
  assert.equal(await count('SELECT count(*) c FROM support_attachment WHERE tenant_id = $1', [id.greenwood]), attachments + 5);
  assert.equal(storedFiles(), filesBefore + 5, 'a refused upload left no object behind');
});

test('another school cannot read or add to a ticket’s images, and the database agrees', async () => {
  const [attachment] = (await get(`support/tickets/${id.imgTicket}`, token.head)).body.messages[0].attachments;
  const filesBefore = storedFiles();
  assert.equal((await fetchBytes(`support/tickets/${id.imgTicket}/attachments/${attachment.id}`, token.riverHead)).status, 404);
  const sneaky = await upload(`support/tickets/${id.imgTicket}/replies`, token.riverHead, { body: 'Hello' }, [asset('a.png', png, 'image/png')]);
  assert.equal(sneaky.status, 404);
  assert.equal(storedFiles(), filesBefore, 'the stored copy of a refused reply is taken back out');
  // A ticket of the right school but an image id from another ticket is a miss too.
  const other = await get(`support/tickets/${id.ticket}`, token.head);
  assert.equal(other.body.messages[0].attachments.length, 0);
  assert.equal((await fetchBytes(`support/tickets/${id.ticket}/attachments/${attachment.id}`, token.head)).status, 404);

  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.riverdale]);
    assert.equal((await appDb.query('SELECT count(*)::int AS c FROM support_attachment')).rows[0].c, 0);
    const message = (await owner.query('SELECT id FROM support_message WHERE ticket_id = $1 LIMIT 1', [id.imgTicket])).rows[0].id;
    await assert.rejects(
      appDb.query(
        `INSERT INTO support_attachment (tenant_id, ticket_id, message_id, content_type, byte_size, file_name, object_key, created_by)
         VALUES ($1, $2, $3, 'image/png', 10, 'x.png', $4, $5)`,
        [id.greenwood, id.imgTicket, message, `${id.greenwood}/x/${randomUUID()}`, randomUUID()],
      ),
      /row-level security/,
    );
  } finally {
    await appDb.query('ROLLBACK');
  }
});

test('images follow the ticket’s permissions: support R reads, support W attaches, the desk’s cells decide the same', async () => {
  const [attachment] = (await get(`support/tickets/${id.imgTicket}`, token.head)).body.messages[0].attachments;
  const path = `support/tickets/${id.imgTicket}/attachments/${attachment.id}`;
  assert.equal((await fetchBytes(path, token.teacher)).status, 200, 'R reads');
  assert.equal((await fetchBytes(path, token.viewer)).status, 403, 'no support cell');
  assert.equal((await fetchBytes(path)).status, 401);
  const filesBefore = storedFiles();
  assert.equal((await upload(`support/tickets/${id.imgTicket}/replies`, token.teacher, { body: 'x' }, [asset('a.png', png, 'image/png')])).status, 403, 'R cannot attach');
  assert.equal((await upload('support/tickets', token.viewer, { subject: 'x', body: 'y' }, [asset('a.png', png, 'image/png')])).status, 403);
  assert.equal(storedFiles(), filesBefore, 'a refused caller’s upload is never stored');

  const deskPath = `${desk(id.greenwood, id.imgTicket)}/attachments/${attachment.id}`;
  assert.equal((await fetchBytes(deskPath, token.reader)).status, 200, 'platform_support R reads');
  assert.equal((await fetchBytes(deskPath, token.sales)).status, 403, 'billing, without platform_support');
  assert.equal((await fetchBytes(deskPath, token.head)).status, 403, 'a school that authored the cell');
  assert.equal((await upload(desk(id.greenwood, id.imgTicket, 'replies'), token.reader, { body: 'x' }, [asset('a.png', png, 'image/png')])).status, 403, 'R cannot reply');
  assert.equal(storedFiles(), filesBefore);
});

test('an audit write that fails takes the message, its image rows and the stored objects with it', async () => {
  const messages = await count('SELECT count(*) c FROM support_message WHERE tenant_id = $1', [id.greenwood]);
  const attachments = await count('SELECT count(*) c FROM support_attachment WHERE tenant_id = $1', [id.greenwood]);
  const filesBefore = storedFiles();
  await owner.query(
    `CREATE FUNCTION refuse_attachment_audit() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'audit refused'; END; $$`,
  );
  await owner.query(
    "CREATE TRIGGER refuse_attachment_audit BEFORE INSERT ON audit_event FOR EACH ROW WHEN (NEW.action = 'support.attachment_added') EXECUTE FUNCTION refuse_attachment_audit()",
  );
  try {
    const refused = await upload(`support/tickets/${id.imgTicket}/replies`, token.head, { body: 'Will not stick' }, [asset('a.png', png, 'image/png')]);
    assert.equal(refused.status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_attachment_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_attachment_audit()');
  }
  assert.equal(await count('SELECT count(*) c FROM support_message WHERE tenant_id = $1', [id.greenwood]), messages);
  assert.equal(await count('SELECT count(*) c FROM support_attachment WHERE tenant_id = $1', [id.greenwood]), attachments);
  assert.equal(storedFiles(), filesBefore);
});

test('a closed ticket takes no image; an internal note carries none and the school never lists any', async () => {
  const closing = await post(desk(id.riverdale, (await post('support/tickets', token.riverHead, { subject: 'To close', body: 'x' })).body.id, 'close'), token.operator, {});
  assert.equal(closing.status, 200);
  const filesBefore = storedFiles();
  const late = await upload(`support/tickets/${closing.body.id}/replies`, token.riverHead, { body: 'More' }, [asset('a.png', png, 'image/png')]);
  assert.equal(late.status, 409);
  assert.equal(storedFiles(), filesBefore);
  const note = await post(desk(id.greenwood, id.imgTicket, 'notes'), token.operator, { body: 'internal only' });
  assert.equal(note.status, 201);
  assert.deepEqual(note.body.messages.at(-1).attachments, []);
  const asSchool = await get(`support/tickets/${id.imgTicket}`, token.head);
  assert.ok(asSchool.body.messages.every((m) => !m.internal && Array.isArray(m.attachments)));
});
