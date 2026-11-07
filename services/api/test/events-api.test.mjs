import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * School events, over HTTP (S4-API-04): draft, publish to an audience, cancel,
 * the sync feed, and the notice through the outbox and preferences.
 *
 * Two campuses. Main has Grade 8 with sections A and B; East has a class of
 * its own. The principal holds events A with no narrowing; the class teacher
 * holds W narrowed to their own section (8A); two parents hold R for their own
 * child (Ishita in 8A, Rohan in 8B); Ishita's own login is a pupil; an
 * outsider holds no events cell at all. A rival school proves that nothing
 * crosses a tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_events_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'teacher', 'parentA', 'parentB', 'pupil', 'outsider'];

let owner;
let app;
let base;
const token = {};
const id = { user: {}, rival: {} };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  const server = await createApp();
  await server.listen(0, '127.0.0.1');
  base = await server.getUrl();
  test.server = server;

  for (const who of PEOPLE) token[who] = await signIn('events-school', `${who.toLowerCase()}@events.example`);
  token.rival = await signIn('events-rival', 'rival@rival.example');
});

test.after(async () => {
  await test.server?.close();
  await app?.end();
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

const call = async (method, path, who, { body, query } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const audits = async (action) =>
  (
    await owner.query(
      'SELECT entity_id, branch_id, summary, reason, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;
const allAudits = async () =>
  Number((await q('SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1', [id.tenant])).n);

/** The rows of the outbox for one event, who they went to and what happened to them. */
const outbox = async (eventId, what) =>
  (
    await owner.query(
      `SELECT user_id, channel, status, skip_reason, payload FROM notification
        WHERE tenant_id = $1 AND idempotency_key LIKE $2 ORDER BY user_id, channel`,
      [id.tenant, `event:${eventId}:${what}:%`],
    )
  ).rows;

/** The outbox is written after the commit, off the request: wait for it to land. */
async function outboxEventually(eventId, what, wanted) {
  for (let i = 0; i < 60; i += 1) {
    const rows = await outbox(eventId, what);
    if (rows.length >= wanted) return rows;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return outbox(eventId, what);
}

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[key] = userId;
  }
  return out;
}

async function role(tenantId, key, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    key,
  ]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      roleId,
      module,
      level,
    ]);
  }
  return roleId;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('events-school', 'Events') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'events.example', PEOPLE));

  const klass = async (branchId, name, ordinal) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
        [id.tenant, branchId, name, ordinal],
      )
    ).id;
  const section = async (classId, name, teacher) =>
    (
      await q(
        'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
        [id.tenant, classId, name, teacher ?? null],
      )
    ).id;
  id.class8 = await klass(id.main, 'Grade 8', 8);
  id.class9 = await klass(id.main, 'Grade 9', 9);
  id.eastClass = await klass(id.east, 'Grade 8', 8);
  id.sec8A = await section(id.class8, 'A', id.user.teacher);
  id.sec8B = await section(id.class8, 'B');
  id.sec9A = await section(id.class9, 'A');
  id.eastSec = await section(id.eastClass, 'A');
  const kid = async (no, name, branchId, sectionId, userId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId, userId ?? null],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', id.main, id.sec8A, id.user.pupil);
  id.rohan = await kid('ADM-2', 'Rohan Verma', id.main, id.sec8B);
  id.eastKid = await kid('ADM-3', 'Easter Kid', id.east, id.eastSec);
  const guardian = (studentId, userId) =>
    q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
      id.tenant,
      studentId,
      userId,
    ]);
  await guardian(id.ishita, id.user.parentA);
  await guardian(id.rohan, id.user.parentB);

  const roles = {
    principal: await role(id.tenant, 'principal', { events: 'A' }),
    teacher: await role(id.tenant, 'class_teacher', { events: 'W' }),
    parent: await role(id.tenant, 'parent', { events: 'R' }),
    pupil: await role(id.tenant, 'pupil', { events: 'R' }),
    outsider: await role(id.tenant, 'accounts', { attendance: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null, null);
  await grant('teacher', roles.teacher, id.main, { own_sections: true });
  await grant('parentA', roles.parent, null, { own_children: true });
  await grant('parentB', roles.parent, null, { own_children: true });
  await grant('pupil', roles.pupil, null, { own_record: true });
  await grant('outsider', roles.outsider, id.main, null);

  // Rohan's mother does not want notices pushed to her phone: the choice is hers.
  await q(
    `INSERT INTO notification_preference (tenant_id, user_id, event_kind, push, whatsapp, sms)
     VALUES ($1, $2, 'notice', false, false, false)`,
    [id.tenant, id.user.parentB],
  );
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('events-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { events: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  id.rival.event = (
    await q(
      `INSERT INTO school_event (tenant_id, branch_id, title, starts_on, ends_on, created_by_label, updated_by_label,
                                 status, published_at, published_by_label)
       VALUES ($1, $2, 'Rival gala', '2026-12-01', '2026-12-01', 'rival', 'rival', 'published', now(), 'rival')
       RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
}

const SPORTS = { branchId: undefined, title: 'Annual sports day', startsOn: '2026-12-12', startsAt: '09:00', endsAt: '13:30' };
const sports = (extra = {}) => ({ ...SPORTS, branchId: id.main, ...extra });

/**
 * Waits for the notifier, which runs after a publish commits and off the
 * request, to finish its transactions. The feed holds back everything from the
 * oldest open transaction (0041), so reading while one is open is correct but
 * would show yesterday's picture; the tests want the settled one.
 */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 150));
  for (let i = 0; i < 400; i += 1) {
    const { rows } = await owner.query(
      `SELECT count(*)::int AS busy,
              -- The watermark is the oldest open transaction in the whole server,
              -- other databases included (other test files run beside this one).
              pg_snapshot_xmin(pg_current_snapshot())::text::bigint AS watermark,
              coalesce((SELECT max(x) FROM (
                 SELECT max(sync_xid::text::bigint) AS x FROM school_event
                 UNION ALL SELECT max(sync_xid::text::bigint) FROM sync_tombstone) m), 0) AS newest
         FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid() AND xact_start IS NOT NULL
          AND state <> 'idle'`,
      [dbName],
    );
    const row = rows[0];
    if (row.busy === 0 && Number(row.watermark) > Number(row.newest)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Everything the feed has now, from nothing: the ids it would hold, by event. */
async function held(who) {
  await settle();
  const out = new Map();
  let since;
  for (;;) {
    const page = await call('GET', 'sync/events', who, { query: since ? { since } : {} });
    assert.equal(page.status, 200, page.text);
    if (!since) assert.equal(page.body.reset, true);
    for (const change of page.body.changes) {
      if (change.op === 'delete') out.delete(change.id);
      else out.set(change.id, change.row);
    }
    since = page.body.next;
    if (!page.body.hasMore) return { rows: out, cursor: since };
  }
}

/** What has changed since a cursor, and the cursor after it. */
async function since(who, cursor) {
  await settle();
  const page = await call('GET', 'sync/events', who, { query: { since: cursor } });
  assert.equal(page.status, 200, page.text);
  return { changes: page.body.changes, reset: page.body.reset, cursor: page.body.next };
}

// ------------------------------------------------------------ permissions

test('no events cell, no events: every route is a 403', async () => {
  for (const [method, path, body] of [
    ['GET', 'events'],
    ['GET', `events/${randomUUID()}`],
    ['POST', 'events', sports()],
    ['PATCH', `events/${randomUUID()}`, { title: 'x' }],
    ['POST', `events/${randomUUID()}/publish`],
    ['POST', `events/${randomUUID()}/cancel`, {}],
    ['GET', 'sync/events'],
  ]) {
    const response = await call(method, path, 'outsider', { body });
    assert.equal(response.status, 403, `${method} ${path}`);
  }
});

test('a parent reads but cannot write: R is not W', async () => {
  const create = await call('POST', 'events', 'parentA', { body: sports() });
  assert.equal(create.status, 403, create.text);
  const before = await allAudits();
  const publish = await call('POST', `events/${randomUUID()}/publish`, 'parentA');
  assert.equal(publish.status, 403);
  assert.equal(await allAudits(), before);
});

// ---------------------------------------------------------------- drafting

test('a principal drafts an event for the campus; it is audited and nobody sees it yet', async () => {
  const { status, body, text } = await call('POST', 'events', 'principal', {
    body: sports({ description: 'Bring a water bottle.', location: 'Main ground' }),
  });
  assert.equal(status, 201, text);
  assert.equal(body.status, 'draft');
  assert.equal(body.audience.kind, 'campus');
  assert.equal(body.endsOn, '2026-12-12', 'one day unless an end is given');
  assert.equal(body.startsAt, '09:00');
  assert.equal(body.publishedAt, null);
  id.sports = body;

  const [event] = await audits('event.created');
  assert.equal(event.entity_id, body.id);
  assert.equal(event.branch_id, id.main);
  assert.equal(event.after.title, 'Annual sports day');

  // Writers see the draft; a parent and a pupil do not, by list, by id or in the feed.
  const mine = await call('GET', 'events', 'principal', { query: { from: '2026-12-01', to: '2026-12-31' } });
  assert.deepEqual(mine.body.events.map((e) => e.id), [body.id]);
  for (const who of ['parentA', 'parentB', 'pupil']) {
    const list = await call('GET', 'events', who, { query: { from: '2026-12-01', to: '2026-12-31' } });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.events, [], `${who} lists no draft`);
    assert.equal((await call('GET', `events/${body.id}`, who)).status, 404);
    assert.equal((await held(who)).rows.size, 0, `${who} syncs no draft`);
  }
  assert.equal((await outbox(body.id, 'published')).length, 0, 'drafting tells nobody');
});

test('bad drafts are refused and leave nothing behind', async () => {
  const audited = await allAudits();
  for (const [why, body, code] of [
    ['an end before the start', sports({ endsOn: '2026-12-01' }), 400],
    ['a day that does not exist', sports({ startsOn: '2026-02-30' }), 400],
    ['one time without the other', sports({ endsAt: undefined }), 400],
    ['a day that ends before it starts', sports({ startsAt: '14:00', endsAt: '09:00' }), 400],
    ['a blank title', sports({ title: '   ' }), 400],
    ['a class and a section both', sports({ audience: { classId: id.class8, sectionId: id.sec8A } }), 400],
    ['another campus’s class', sports({ audience: { classId: id.eastClass } }), 400],
    ['another campus’s section', sports({ audience: { sectionId: id.eastSec } }), 400],
    ['a campus that does not exist', sports({ branchId: randomUUID() }), 403],
  ]) {
    const response = await call('POST', 'events', 'principal', { body });
    assert.equal(response.status, code, `${why}: ${response.text}`);
  }
  assert.equal(await allAudits(), audited, 'a refused draft is not audited');
  const none = await q("SELECT count(*)::int AS n FROM school_event WHERE tenant_id = $1 AND title <> 'Annual sports day'", [id.tenant]);
  assert.equal(none.n, 0);
});

test('a class teacher drafts and publishes for their own section, and not beyond it', async () => {
  const outside = [
    ['the whole campus', sports()],
    ['a class', sports({ audience: { classId: id.class8 } })],
    ['another section of the class', sports({ audience: { sectionId: id.sec8B } })],
    ['another class’s section', sports({ audience: { sectionId: id.sec9A } })],
  ];
  const audited = await allAudits();
  for (const [why, body] of outside) {
    const response = await call('POST', 'events', 'teacher', { body });
    assert.equal(response.status, 403, `${why}: ${response.text}`);
  }
  assert.equal(await allAudits(), audited, 'a refusal writes nothing');

  const own = await call('POST', 'events', 'teacher', {
    body: sports({ title: 'Class 8A trip to the museum', audience: { sectionId: id.sec8A } }),
  });
  assert.equal(own.status, 201, own.text);
  assert.equal(own.body.audience.kind, 'section');
  assert.equal(own.body.audience.label, 'Grade 8 A');
  id.trip = own.body;
});

test('moving a draft to an audience beyond the teacher’s reach is refused, and so is publishing one already beyond it', async () => {
  const move = await call('PATCH', `events/${id.trip.id}`, 'teacher', { body: { audience: { sectionId: id.sec8B } } });
  assert.equal(move.status, 403, move.text);
  // The principal's campus-wide event is not the teacher's to publish.
  const publish = await call('POST', `events/${id.sports.id}/publish`, 'teacher');
  assert.equal(publish.status, 403, publish.text);
  const cancel = await call('POST', `events/${id.sports.id}/cancel`, 'teacher', { body: {} });
  assert.equal(cancel.status, 403, cancel.text);
  assert.equal((await q('SELECT status FROM school_event WHERE id = $1', [id.sports.id])).status, 'draft');
  assert.equal((await audits('event.published')).length, 0);
});

test('saving what is already there writes nothing; a real edit is audited with before and after', async () => {
  const before = await allAudits();
  const same = await call('PATCH', `events/${id.sports.id}`, 'principal', { body: { title: 'Annual sports day' } });
  assert.equal(same.status, 200, same.text);
  assert.equal(await allAudits(), before);

  const edit = await call('PATCH', `events/${id.sports.id}`, 'principal', {
    body: { location: 'Main ground, north gate', startsAt: null, endsAt: null },
  });
  assert.equal(edit.status, 200, edit.text);
  assert.equal(edit.body.location, 'Main ground, north gate');
  assert.equal(edit.body.startsAt, null, 'no times is an all-day event');
  const [event] = await audits('event.changed');
  assert.equal(event.before.location, 'Main ground');
  assert.equal(event.after.location, 'Main ground, north gate');
});

// -------------------------------------------------------------- publishing

test('publishing a campus event puts it in every reached feed and notifies through preferences', async () => {
  const response = await call('POST', `events/${id.sports.id}/publish`, 'principal');
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.status, 'published');
  assert.ok(response.body.publishedAt);
  id.sports.publishedAt = response.body.publishedAt;

  const [event] = await audits('event.published');
  assert.equal(event.entity_id, id.sports.id);
  assert.equal(event.before.status, 'draft');
  assert.equal(event.after.status, 'published');

  // Both parents and Ishita's own login are in the campus; the East campus child's family is not (nobody is linked).
  for (const who of ['parentA', 'parentB', 'pupil']) {
    const feed = await held(who);
    assert.deepEqual([...feed.rows.keys()], [id.sports.id], `${who} syncs the event`);
    const row = feed.rows.get(id.sports.id);
    assert.equal(row.title, 'Annual sports day');
    assert.equal(row.startsOn, '2026-12-12');
    assert.equal(row.startsAt, null);
    assert.equal(row.classId, null);
    assert.equal(row.sectionId, null);
    assert.ok(row.publishedAt.endsWith('Z'));
    assert.equal(row.status, undefined, 'the feed holds published events only and says nothing of draft or cancelled');
    const list = await call('GET', `events/${id.sports.id}`, who);
    assert.equal(list.status, 200);
  }

  // The notice: one `notice` per person through their own choices, ids only.
  const rows = await outboxEventually(id.sports.id, 'published', 3);
  const byUser = new Map(rows.map((r) => [r.user_id, r]));
  assert.equal(byUser.size, 3, 'two guardians and the pupil');
  assert.equal(byUser.get(id.user.parentA).skip_reason, 'no_device', 'default push, and no phone has the app');
  assert.equal(byUser.get(id.user.pupil).channel, 'push');
  assert.equal(byUser.get(id.user.parentB).skip_reason, 'opted_out', 'her choice is respected');
  for (const row of rows) {
    assert.deepEqual(row.payload.ref, { eventId: id.sports.id }, 'an id, never the event’s words');
  }
  const kinds = await owner.query(
    "SELECT DISTINCT event_kind FROM notification WHERE tenant_id = $1 AND idempotency_key LIKE $2",
    [id.tenant, `event:${id.sports.id}:%`],
  );
  assert.deepEqual(kinds.rows.map((r) => r.event_kind), ['notice']);
});

test('publishing twice is a 200 that changes nothing: no second audit event, no second notice', async () => {
  const audited = await allAudits();
  const before = await outbox(id.sports.id, 'published');
  const again = await call('POST', `events/${id.sports.id}/publish`, 'principal');
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.publishedAt, id.sports.publishedAt, 'the first publish stands');
  // A concurrent double tap, too.
  const both = await Promise.all([
    call('POST', `events/${id.sports.id}/publish`, 'principal'),
    call('POST', `events/${id.sports.id}/publish`, 'principal'),
  ]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal((await audits('event.published')).length, 1);
  assert.equal(await allAudits(), audited, 'nothing audited, including by the notifier');
  assert.equal((await outbox(id.sports.id, 'published')).length, before.length);
});

test('a section event reaches that section’s family and not the other section’s', async () => {
  const published = await call('POST', `events/${id.trip.id}/publish`, 'teacher');
  assert.equal(published.status, 200, published.text);

  assert.deepEqual([...(await held('parentA')).rows.keys()].sort(), [id.sports.id, id.trip.id].sort());
  assert.deepEqual([...(await held('pupil')).rows.keys()].sort(), [id.sports.id, id.trip.id].sort());
  assert.deepEqual([...(await held('parentB')).rows.keys()], [id.sports.id], '8B is not 8A');
  const asked = await call('GET', `events/${id.trip.id}`, 'parentB');
  assert.equal(asked.status, 404, 'not found, not forbidden: it does not say it exists');

  const rows = await outboxEventually(id.trip.id, 'published', 2);
  assert.deepEqual(rows.map((r) => r.user_id).sort(), [id.user.parentA, id.user.pupil].sort());

  // The teacher sees their own section's event and the campus one.
  const list = await call('GET', 'events', 'teacher', { query: { from: '2026-12-01', to: '2026-12-31' } });
  assert.deepEqual(list.body.events.map((e) => e.id).sort(), [id.sports.id, id.trip.id].sort());
});

test('a class event reaches every section of the class and no other class', async () => {
  const created = await call('POST', 'events', 'principal', {
    body: sports({ title: 'Grade 8 science fair', audience: { classId: id.class8 } }),
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.audience.label, 'Grade 8');
  assert.equal((await call('POST', `events/${created.body.id}/publish`, 'principal')).status, 200);
  for (const who of ['parentA', 'parentB', 'pupil']) {
    assert.ok((await held(who)).rows.has(created.body.id), `${who} is in Grade 8`);
  }
  const grade9 = await call('POST', 'events', 'principal', {
    body: sports({ title: 'Grade 9 camp', audience: { classId: id.class9 } }),
  });
  assert.equal((await call('POST', `events/${grade9.body.id}/publish`, 'principal')).status, 200);
  for (const who of ['parentA', 'parentB', 'pupil']) {
    assert.ok(!(await held(who)).rows.has(grade9.body.id), `${who} is not in Grade 9`);
  }
  id.fair = created.body;
});

test('editing a published event sends it again; moving it out of a section removes it from that family’s phone', async () => {
  const { cursor } = await held('parentA');
  const { cursor: cursorB } = await held('parentB');

  const edit = await call('PATCH', `events/${id.trip.id}`, 'teacher', { body: { location: 'City museum' } });
  assert.equal(edit.status, 200, edit.text);
  const delta = await since('parentA', cursor);
  assert.deepEqual(delta.changes.map((c) => [c.op, c.id]), [['upsert', id.trip.id]]);
  assert.equal(delta.changes[0].row.location, 'City museum');

  // The principal moves it from 8A to 8B: 8A's phones lose it, 8B's gain it.
  const move = await call('PATCH', `events/${id.trip.id}`, 'principal', { body: { audience: { sectionId: id.sec8B } } });
  assert.equal(move.status, 200, move.text);
  const gone = await since('parentA', delta.cursor);
  assert.deepEqual(gone.changes.map((c) => [c.op, c.id]), [['delete', id.trip.id]]);
  const came = await since('parentB', cursorB);
  assert.deepEqual(came.changes.map((c) => [c.op, c.id]), [['upsert', id.trip.id]]);
  assert.ok(!(await held('pupil')).rows.has(id.trip.id));

  // And back, so later tests keep their picture.
  await call('PATCH', `events/${id.trip.id}`, 'principal', { body: { audience: { sectionId: id.sec8A } } });
});

// -------------------------------------------------------------- cancelling

test('cancelling a published event is a tombstone in every feed, a notice once, and is audited with the reason', async () => {
  const a = await held('parentA');
  const b = await held('parentB');
  const p = await held('pupil');
  assert.ok(a.rows.has(id.sports.id));

  const response = await call('POST', `events/${id.sports.id}/cancel`, 'principal', {
    body: { reason: 'Rain forecast; we will fix a new date.' },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.status, 'cancelled');
  assert.equal(response.body.cancelReason, 'Rain forecast; we will fix a new date.');

  for (const [who, feed] of [['parentA', a], ['parentB', b], ['pupil', p]]) {
    const delta = await since(who, feed.cursor);
    assert.deepEqual(
      delta.changes.map((c) => [c.op, c.id, c.row]),
      [['delete', id.sports.id, undefined]],
      `${who} is told to drop it`,
    );
    assert.ok(!(await held(who)).rows.has(id.sports.id), `${who} does not hold it from scratch either`);
    const list = await call('GET', 'events', who, { query: { from: '2026-12-01', to: '2026-12-31' } });
    assert.ok(!list.body.events.some((e) => e.id === id.sports.id));
  }

  const [event] = await audits('event.cancelled');
  assert.equal(event.entity_id, id.sports.id);
  assert.equal(event.reason, 'Rain forecast; we will fix a new date.');
  assert.equal(event.before.status, 'published');

  const notice = await outboxEventually(id.sports.id, 'cancelled', 3);
  assert.equal(notice.length, 3, 'the same people, once');
  assert.deepEqual(notice[0].payload.ref, { eventId: id.sports.id });

  // A writer still sees it, as cancelled.
  const seen = await call('GET', `events/${id.sports.id}`, 'principal');
  assert.equal(seen.body.status, 'cancelled');
});

test('cancelling twice, publishing a cancelled event and editing one', async () => {
  const audited = await allAudits();
  const again = await call('POST', `events/${id.sports.id}/cancel`, 'principal', { body: { reason: 'again' } });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.cancelReason, 'Rain forecast; we will fix a new date.', 'the first reason stands');
  assert.equal(await allAudits(), audited);
  assert.equal((await audits('event.cancelled')).length, 1);

  const publish = await call('POST', `events/${id.sports.id}/publish`, 'principal');
  assert.equal(publish.status, 409, publish.text);
  const edit = await call('PATCH', `events/${id.sports.id}`, 'principal', { body: { title: 'Revived' } });
  assert.equal(edit.status, 409, edit.text);
  assert.equal(await allAudits(), audited);
  assert.equal((await q('SELECT status FROM school_event WHERE id = $1', [id.sports.id])).status, 'cancelled');
});

test('cancelling a draft never reached a phone, so it writes no tombstone and no notice', async () => {
  const draft = await call('POST', 'events', 'principal', { body: sports({ title: 'Draft that dies' }) });
  const tombstones = Number((await q("SELECT count(*) AS n FROM sync_tombstone WHERE table_name = 'school_event'")).n);
  const response = await call('POST', `events/${draft.body.id}/cancel`, 'principal', { body: {} });
  assert.equal(response.status, 200, response.text);
  assert.equal(
    Number((await q("SELECT count(*) AS n FROM sync_tombstone WHERE table_name = 'school_event'")).n),
    tombstones,
  );
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await outbox(draft.body.id, 'cancelled')).length, 0);
});

// ------------------------------------------------------------- the feed

test('a cursor from before a change in what someone reaches starts the feed over', async () => {
  const { cursor } = await held('parentB');
  // Rohan moves to Grade 9: the family now reaches a different class and section.
  await q('UPDATE student SET section_id = $1 WHERE id = $2', [id.sec9A, id.rohan]);
  const next = await since('parentB', cursor);
  assert.equal(next.reset, true, 'a changed reach is a reset, not silence');
  await q('UPDATE student SET section_id = $1 WHERE id = $2', [id.sec8B, id.rohan]);
});

test('the feed is narrowed by the same rule as the list: a staff member reaches their section, a principal everything', async () => {
  const teacher = await held('teacher');
  assert.ok(teacher.rows.has(id.fair.id), 'the class event covers their section');
  assert.ok(!teacher.rows.has(id.sports.id), 'cancelled');
  const principal = await held('principal');
  assert.ok(principal.rows.has(id.fair.id));
});

// ------------------------------------------------------------- tenancy

test('a rival school sees none of this, and cannot touch it', async () => {
  const list = await call('GET', 'events', 'rival', { query: { from: '2026-01-01', to: '2027-12-31' } });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.events.map((e) => e.title), ['Rival gala'], 'only its own');
  for (const event of [id.sports, id.trip, id.fair]) {
    assert.equal((await call('GET', `events/${event.id}`, 'rival')).status, 404);
    assert.equal((await call('POST', `events/${event.id}/publish`, 'rival')).status, 404);
    assert.equal((await call('POST', `events/${event.id}/cancel`, 'rival', { body: {} })).status, 404);
    assert.equal((await call('PATCH', `events/${event.id}`, 'rival', { body: { title: 'mine now' } })).status, 404);
  }
  assert.equal((await call('GET', `events/${id.rival.event}`, 'principal')).status, 404, 'and the other way round');
  const feed = await held('rival');
  assert.deepEqual([...feed.rows.keys()], [id.rival.event]);
  assert.equal((await q('SELECT title FROM school_event WHERE id = $1', [id.trip.id])).title, 'Class 8A trip to the museum');
});

test('row level security: asked as one school, the database returns zero rows of another’s events and tombstones', async () => {
  const asTenant = async (tenantId, fn) => {
    await app.query('BEGIN');
    try {
      await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  };
  const mine = await asTenant(id.rival.tenant, () => app.query('SELECT id FROM school_event'));
  assert.deepEqual(mine.rows.map((r) => r.id), [id.rival.event]);
  const theirs = await asTenant(id.rival.tenant, () =>
    app.query('SELECT id FROM school_event WHERE tenant_id = $1', [id.tenant]),
  );
  assert.equal(theirs.rowCount, 0);
  const tombstones = await asTenant(id.rival.tenant, () =>
    app.query("SELECT 1 FROM sync_tombstone WHERE table_name = 'school_event'"),
  );
  assert.equal(tombstones.rowCount, 0, 'the rival has no tombstones of its own, and sees none of ours');
  // With no school named at all, there is nothing.
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', '']);
    const none = await app.query('SELECT 1 FROM school_event');
    assert.equal(none.rowCount, 0);
    await assert.rejects(
      app.query(
        `INSERT INTO school_event (tenant_id, branch_id, title, starts_on, ends_on, created_by_label, updated_by_label)
         VALUES ($1, $2, 'sneaky', '2026-12-01', '2026-12-01', 'x', 'x')`,
        [id.tenant, id.main],
      ),
    );
  } finally {
    await app.query('ROLLBACK');
  }
  await assert.rejects(app.query('DELETE FROM school_event'), /permission denied|row-level/);
});
