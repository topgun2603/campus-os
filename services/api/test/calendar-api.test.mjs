import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The school calendar, over HTTP (S3-API-34).
 *
 * Two campuses, Main and East. Who writes: a grant with attendance W that
 * reaches the campus whole. Who reads: whoever belongs to the campus - staff
 * by their grant, a parent by their child, a pupil by their own record -
 * whatever cells they hold. And the register reads it, so that a holiday is a
 * holiday rather than a day nobody marked.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_calendar_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'mainHead', 'teacher', 'parent', 'pupil', 'accounts'];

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

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('calendar-school', `${who.toLowerCase()}@calendar.example`);
  token.rival = await signIn('calendar-rival', 'rival@rival.example');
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

const call = async (method, path, who, { body, query, headers } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(headers ?? {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text, headers: response.headers };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const events = async (action) =>
  (
    await owner.query(
      'SELECT entity_id, branch_id, summary, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;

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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('calendar-school', 'Calendar') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'calendar.example', PEOPLE));

  const klass = async (branchId) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, '2026-27', 'Grade 5', 5) RETURNING id`,
        [id.tenant, branchId],
      )
    ).id;
  const section = async (classId, teacher = null) =>
    (
      await q(
        "INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, 'A', $3) RETURNING id",
        [id.tenant, classId, teacher],
      )
    ).id;
  id.mainSection = await section(await klass(id.main), id.user.teacher);
  id.eastSection = await section(await klass(id.east));
  const kid = async (no, branchId, sectionId, userId = null) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, user_id)
         VALUES ($1, $2, $3, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, sectionId, userId],
      )
    ).id;
  id.child = await kid('ADM-1', id.main, id.mainSection);
  id.eastPupil = await kid('ADM-2', id.east, id.eastSection, id.user.pupil);
  await q(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Father')",
    [id.tenant, id.child, id.user.parent],
  );

  const roles = {
    principal: await role(id.tenant, 'principal', { attendance: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { attendance: 'W' }),
    parent: await role(id.tenant, 'parent', { attendance: 'R' }),
    // The preset pupil: no attendance cell at all.
    pupil: await role(id.tenant, 'pupil', { smart_lms: 'R' }),
    accounts: await role(id.tenant, 'accounts', { fee_structure: 'W' }),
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
  // The head of Main: the principal's cells, one campus.
  await grant('mainHead', roles.principal, id.main, null);
  await grant('teacher', roles.teacher, id.main, { own_sections: true });
  await grant('parent', roles.parent, null, { own_children: true });
  await grant('pupil', roles.pupil, null, { own_record: true });
  await grant('accounts', roles.accounts, id.main, null);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('calendar-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { attendance: 'W' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  await q(
    `INSERT INTO school_calendar_entry (tenant_id, branch_id, kind, title, starts_on, ends_on, created_by_label, updated_by_label)
     VALUES ($1, $2, 'holiday', 'Rival founders day', '2026-11-09', '2026-11-09', 'rival', 'rival')`,
    [id.rival.tenant, id.rival.branch],
  );
}

const DIWALI = { kind: 'holiday', title: 'Diwali', startsOn: '2026-11-08', endsOn: '2026-11-10' };
const WINDOW = { from: '2026-11-01', to: '2026-11-30' };

// ------------------------------------------------------------------ writing

test('the principal puts a holiday on a campus, and it is audited', async () => {
  const { status, body, text } = await call('POST', 'calendar', 'principal', {
    body: { ...DIWALI, branchId: id.main, note: '  Reopens Wednesday  ' },
  });
  assert.equal(status, 201, text);
  assert.equal(body.branchId, id.main);
  assert.equal(body.kind, 'holiday');
  assert.equal(body.schoolClosed, true);
  assert.equal(body.startsOn, '2026-11-08');
  assert.equal(body.endsOn, '2026-11-10');
  assert.equal(body.note, 'Reopens Wednesday');
  id.diwali = body.id;

  const [event] = await events('calendar.entry_added');
  assert.equal(event.entity_id, id.diwali);
  assert.equal(event.branch_id, id.main);
  assert.deepEqual(event.after, {
    kind: 'holiday',
    title: 'Diwali',
    note: 'Reopens Wednesday',
    startsOn: '2026-11-08',
    endsOn: '2026-11-10',
  });
});

test('an event is on the calendar and leaves the school open; one day when no end is given', async () => {
  const { status, body } = await call('POST', 'calendar', 'principal', {
    body: { branchId: id.east, kind: 'event', title: 'Sports meet', startsOn: '2026-11-20' },
  });
  assert.equal(status, 201);
  assert.equal(body.schoolClosed, false);
  assert.equal(body.endsOn, '2026-11-20');
  id.sportsMeet = body.id;
});

test('a campus head writes their own campus’s calendar and not the other’s', async () => {
  const own = await call('POST', 'calendar', 'mainHead', {
    body: { branchId: id.main, kind: 'non_working', title: 'Polling station', startsOn: '2026-11-25' },
  });
  assert.equal(own.status, 201, own.text);
  id.polling = own.body.id;
  const other = await call('POST', 'calendar', 'mainHead', {
    body: { branchId: id.east, kind: 'holiday', title: 'Not theirs', startsOn: '2026-11-26' },
  });
  assert.equal(other.status, 403);
});

test('a class teacher holds attendance W and still cannot close the school', async () => {
  const { status } = await call('POST', 'calendar', 'teacher', {
    body: { branchId: id.main, kind: 'holiday', title: 'Half term', startsOn: '2026-11-27' },
  });
  assert.equal(status, 403);
});

test('nobody without attendance W writes it, however much they read', async () => {
  for (const who of ['parent', 'pupil', 'accounts']) {
    const { status } = await call('POST', 'calendar', who, {
      body: { branchId: id.main, kind: 'holiday', title: 'No', startsOn: '2026-11-27' },
    });
    assert.equal(status, 403, who);
  }
  const { rows } = await owner.query("SELECT 1 FROM school_calendar_entry WHERE title = 'No' OR title = 'Half term'");
  assert.equal(rows.length, 0);
});

test('another school’s campus, or one that names nothing, is refused like somebody else’s', async () => {
  for (const branchId of [id.rival.branch, randomUUID()]) {
    const { status, body } = await call('POST', 'calendar', 'principal', {
      body: { branchId, kind: 'holiday', title: 'Elsewhere', startsOn: '2026-11-27' },
    });
    assert.equal(status, 403);
    assert.equal(body.message, 'Not permitted at this campus.');
  }
});

test('days that do not exist, run backwards or run on for a year are refused', async () => {
  const bad = [
    { startsOn: '2026-02-30' },
    { startsOn: '2026-11-10', endsOn: '2026-11-08' },
    { startsOn: '2026-01-01', endsOn: '2027-01-02' },
    { startsOn: '2026-11-08T00:00:00Z' },
    { kind: 'party' },
    { title: '   ' },
  ];
  for (const change of bad) {
    const { status, text } = await call('POST', 'calendar', 'principal', {
      body: { ...DIWALI, branchId: id.main, ...change },
    });
    assert.equal(status, 400, `${JSON.stringify(change)}: ${text}`);
  }
});

// ------------------------------------------------------------------ reading

test('a parent reads their child’s campus and nothing else', async () => {
  const { status, body, text } = await call('GET', 'calendar', 'parent', { query: WINDOW });
  assert.equal(status, 200, text);
  assert.deepEqual(body.campuses, [{ id: id.main, name: 'Main' }]);
  assert.deepEqual(
    body.entries.map((e) => e.title),
    ['Diwali', 'Polling station'],
  );
});

test('a pupil, who holds no attendance cell, reads their own campus', async () => {
  const { status, body } = await call('GET', 'calendar', 'pupil', { query: WINDOW });
  assert.equal(status, 200);
  assert.deepEqual(body.campuses, [{ id: id.east, name: 'East' }]);
  assert.deepEqual(
    body.entries.map((e) => e.title),
    ['Sports meet'],
  );
});

test('staff read the campus their grant names, whatever module it is for', async () => {
  const accounts = await call('GET', 'calendar', 'accounts', { query: WINDOW });
  assert.equal(accounts.status, 200);
  assert.deepEqual(accounts.body.campuses.map((c) => c.id), [id.main]);
  const principal = await call('GET', 'calendar', 'principal', { query: WINDOW });
  assert.deepEqual(
    principal.body.campuses.map((c) => c.name),
    ['East', 'Main'],
  );
  assert.equal(principal.body.entries.length, 3);
});

test('asking for a campus one does not belong to narrows to nothing', async () => {
  const { status, body } = await call('GET', 'calendar', 'parent', { query: { ...WINDOW, branchId: id.east } });
  assert.equal(status, 200);
  assert.deepEqual(body.campuses, []);
  assert.deepEqual(body.entries, []);
});

test('another school sees its own calendar and none of ours, and ours none of theirs', async () => {
  const rival = await call('GET', 'calendar', 'rival', { query: WINDOW });
  assert.equal(rival.status, 200);
  assert.deepEqual(
    rival.body.entries.map((e) => e.title),
    ['Rival founders day'],
  );
  const ours = await call('GET', 'calendar', 'principal', { query: WINDOW });
  assert.ok(!ours.body.entries.some((e) => e.title === 'Rival founders day'));
  // Naming their campus is not a way in.
  const named = await call('GET', 'calendar', 'principal', { query: { ...WINDOW, branchId: id.rival.branch } });
  assert.deepEqual(named.body.entries, []);
});

test('the window overlaps, and is bounded', async () => {
  // An entry that started before the window and runs into it is in it.
  const overlap = await call('GET', 'calendar', 'parent', { query: { from: '2026-11-09', to: '2026-11-09' } });
  assert.deepEqual(
    overlap.body.entries.map((e) => e.title),
    ['Diwali'],
  );
  assert.equal((await call('GET', 'calendar', 'parent', { query: { from: '2026-11-09', to: '2026-11-01' } })).status, 400);
  assert.equal((await call('GET', 'calendar', 'parent', { query: { from: '2020-01-01', to: '2026-11-01' } })).status, 400);
  assert.equal((await call('GET', 'calendar', 'parent', { query: { from: '2026-02-30' } })).status, 400);
  // With no window, around today.
  const around = await call('GET', 'calendar', 'parent');
  assert.equal(around.status, 200);
  assert.ok(around.body.from < around.body.to);
});

test('a phone holding the current copy is told so in a 304, and a change changes the ETag', async () => {
  const first = await call('GET', 'calendar', 'parent', { query: WINDOW });
  const etag = first.headers.get('etag');
  assert.ok(etag, 'an ETag');
  assert.match(first.headers.get('cache-control'), /private/);

  const again = await call('GET', 'calendar', 'parent', { query: WINDOW, headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
  assert.equal(again.text, '');

  await call('PATCH', `calendar/${id.polling}`, 'principal', { body: { title: 'Polling station (booth 14)' } });
  const after = await call('GET', 'calendar', 'parent', { query: WINDOW, headers: { 'if-none-match': etag } });
  assert.equal(after.status, 200);
  assert.notEqual(after.headers.get('etag'), etag);
});

// ----------------------------------------------------------------- changing

test('a change is audited with what it said before; saving the same again records nothing', async () => {
  const before = (await events('calendar.entry_changed')).length;
  const moved = await call('PATCH', `calendar/${id.diwali}`, 'principal', { body: { startsOn: '2026-11-09' } });
  assert.equal(moved.status, 200, moved.text);
  // Moved a day, and still three days long.
  assert.equal(moved.body.startsOn, '2026-11-09');
  assert.equal(moved.body.endsOn, '2026-11-11');

  const trail = await events('calendar.entry_changed');
  assert.equal(trail.length, before + 1);
  const last = trail.at(-1);
  assert.equal(last.before.startsOn, '2026-11-08');
  assert.equal(last.after.endsOn, '2026-11-11');

  const same = await call('PATCH', `calendar/${id.diwali}`, 'principal', { body: { startsOn: '2026-11-09', endsOn: '2026-11-11' } });
  assert.equal(same.status, 200);
  assert.equal((await events('calendar.entry_changed')).length, before + 1);

  const cleared = await call('PATCH', `calendar/${id.diwali}`, 'principal', { body: { note: null } });
  assert.equal(cleared.body.note, null);
});

test('a change outside one’s reach, or to another school’s entry, is refused', async () => {
  assert.equal((await call('PATCH', `calendar/${id.sportsMeet}`, 'mainHead', { body: { title: 'x' } })).status, 403);
  assert.equal((await call('PATCH', `calendar/${id.sportsMeet}`, 'teacher', { body: { title: 'x' } })).status, 403);
  assert.equal((await call('PATCH', `calendar/${id.sportsMeet}`, 'parent', { body: { title: 'x' } })).status, 403);
  // Row level security: our entry is nobody's at the rival school.
  assert.equal((await call('PATCH', `calendar/${id.sportsMeet}`, 'rival', { body: { title: 'x' } })).status, 404);
  assert.equal((await call('PATCH', `calendar/${id.diwali}`, 'principal', { body: { endsOn: '2026-11-01' } })).status, 400);
  const { title } = await q('SELECT title FROM school_calendar_entry WHERE id = $1', [id.sportsMeet]);
  assert.equal(title, 'Sports meet');
});

// ---------------------------------------------------------------- the register

test('the register for a holiday says it was a holiday', async () => {
  const { status, body, text } = await call('GET', 'attendance', 'parent', { query: { date: '2026-11-10' } });
  assert.equal(status, 200, text);
  assert.deepEqual(body.marks, []);
  assert.equal(body.calendar.length, 1);
  assert.equal(body.calendar[0].title, 'Diwali');
  assert.equal(body.calendar[0].schoolClosed, true);

  const ordinary = await call('GET', 'attendance', 'parent', { query: { date: '2026-11-12' } });
  assert.deepEqual(ordinary.body.calendar, []);
});

test('a register for one section reads that section’s campus only', async () => {
  const east = await call('GET', 'attendance', 'principal', { query: { date: '2026-11-20', sectionId: id.eastSection } });
  assert.deepEqual(
    east.body.calendar.map((e) => e.title),
    ['Sports meet'],
  );
  const main = await call('GET', 'attendance', 'principal', { query: { date: '2026-11-20', sectionId: id.mainSection } });
  assert.deepEqual(main.body.calendar, []);
  // Another school's day never appears, even on the day it has an entry.
  const ours = await call('GET', 'attendance', 'principal', { query: { date: '2026-11-09' } });
  assert.ok(!ours.body.calendar.some((e) => e.title === 'Rival founders day'));
});

test('a holiday never refuses a register: a class held on it is marked', async () => {
  const { status, text } = await call('POST', 'attendance/batch', 'teacher', {
    body: {
      date: '2026-11-10',
      marks: [
        {
          studentId: id.child,
          state: 'present',
          clientTs: '2026-11-10T09:00:00.000Z',
          idempotencyKey: 'remedial-1',
        },
      ],
    },
  });
  assert.equal(status, 201, text);
});

// ------------------------------------------------------------------ removing

test('taking an entry off is audited once, and asking again is not an error', async () => {
  assert.equal((await call('DELETE', `calendar/${id.sportsMeet}`, 'mainHead')).status, 403);
  // The rival's delete is a no-op: the entry is not on their calendar.
  assert.equal((await call('DELETE', `calendar/${id.sportsMeet}`, 'rival')).status, 204);
  assert.ok(await q('SELECT 1 AS here FROM school_calendar_entry WHERE id = $1', [id.sportsMeet]));

  assert.equal((await call('DELETE', `calendar/${id.sportsMeet}`, 'principal')).status, 204);
  assert.equal((await call('DELETE', `calendar/${id.sportsMeet}`, 'principal')).status, 204);
  const removed = await events('calendar.entry_removed');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].before.title, 'Sports meet');
  assert.equal(await q('SELECT 1 AS here FROM school_calendar_entry WHERE id = $1', [id.sportsMeet]), undefined);
});
