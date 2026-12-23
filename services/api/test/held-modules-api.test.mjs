import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Not held means not loaded, on the server (S4-API-44, ADR-0029).
 *
 * Every assertion here is about which SQL ran, read off the school's own
 * connection, because the point is the query that never happens: a reminder
 * nobody was going to receive looks the same from outside whether the invoice
 * table was read or not.
 *
 * Bus holds only Transport. Desk holds only the School ERP. Both have the same
 * role cells, so anything that differs between them is the helper's doing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const dbName = `campus_os_held_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

const CELLS = [
  'student_records',
  'attendance',
  'invoicing_payments',
  'staff_hr_payroll',
  'ai_student_insights',
  'transport',
  'smart_lms',
  'exams_grading',
  'learning_progress',
  'events',
];

let owner;
let app;
let base;
let db;
const token = {};
const id = {};

/** What ran, per school; `fail` makes a matching query throw, as a broken database would. */
let seen = [];
let fail = () => false;

function record(database) {
  const original = database.withTenant.bind(database);
  database.withTenant = (tenantId, fn) =>
    original(tenantId, (client) =>
      fn(
        new Proxy(client, {
          get(target, key) {
            if (key === 'query') {
              return (sql, params) => {
                const text = typeof sql === 'string' ? sql : sql.text;
                seen.push({ tenantId, sql: text, params });
                if (fail(text, tenantId)) return Promise.reject(new Error('the database fell over'));
                return target.query(sql, params);
              };
            }
            const value = target[key];
            return typeof value === 'function' ? value.bind(target) : value;
          },
        }),
      ),
    );
}

const ran = (tenantId, table) =>
  seen.some((q) => q.tenantId === tenantId && new RegExp(`\\b${table}\\b`).test(q.sql));
const HOLDINGS_QUERY = (sql) => sql.includes('app_tenant_has_module(app_current_tenant_id(), k)');

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: join(REPO, 'db', 'migrations') });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  await seed();
  const { createApp } = await import('../dist/app.factory.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  db = app.get(DatabaseService, { strict: false });
  record(db);
  token.operator = await signIn('platform', 'ops@campusos.example');
  token.bus = await signIn('bus', 'head@bus.example');
  token.desk = await signIn('desk', 'head@desk.example');
  token.clerk = await signIn('desk', 'clerk@desk.example');
  await hold(id.bus, 'transport');
  await hold(id.desk, 'school_erp');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test.beforeEach(() => {
  seen = [];
  fail = () => false;
});

async function seed() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const school = async (slug, name, kind) => {
    const tenantId = (
      await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])
    ).rows[0].id;
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [tenantId]);
    return tenantId;
  };
  id.platform = await school('platform', 'Campus OS', 'platform');
  id.bus = await school('bus', 'Bus Only School', 'school');
  id.desk = await school('desk', 'ERP Only School', 'school');

  const person = async (tenantId, email, roleKey, modules) => {
    const user = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'A Person', $2, 'active') RETURNING id",
      [tenantId, email],
    );
    await auth.setPassword(tenantId, user.rows[0].id, PASSWORD);
    const role = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      roleKey,
    ]);
    for (const module of modules) {
      await owner.query(
        "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, 'A', NULL)",
        [tenantId, role.rows[0].id, module],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, user.rows[0].id, role.rows[0].id],
    );
  };
  await person(id.platform, 'ops@campusos.example', 'platform_operator', ['platform_tenants']);
  await person(id.bus, 'head@bus.example', 'principal', CELLS);
  await person(id.desk, 'head@desk.example', 'principal', CELLS);
  // The school holds these modules; this person's own role does not reach them.
  await person(id.desk, 'clerk@desk.example', 'clerk', ['student_records']);
}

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

const get = async (path, bearer) => {
  const response = await fetch(`${base}/v1/${path}`, { headers: { authorization: `Bearer ${bearer}` } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function hold(schoolId, productKey) {
  const response = await fetch(`${base}/v1/platform/tenants/${schoolId}/products`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token.operator}` },
    body: JSON.stringify({ reason: 'Signed for it.', productKey, held: true }),
  });
  const text = await response.text();
  assert.equal(response.status, 201, text);
}

async function notifications() {
  const { NotificationsService } = await import('../dist/notifications/notifications.service.js');
  const service = app.get(NotificationsService, { strict: false });
  // A sweep raises reminders once an hour; each test here wants the raising pass.
  service.lastFeeSweep = 0;
  return service;
}

// ----------------------------------------------------------------- the helper

test('the helper answers by the gate, per key: Transport-only holds the roster and not the staff register', async () => {
  const { readHeldModules } = await import('../dist/platform/held-modules.js');
  const bus = await readHeldModules(db, id.bus);
  assert.equal(bus.holds('transport'), true);
  assert.equal(bus.holds('student_records'), true, 'the roster comes with any product');
  for (const module of ['staff_hr_payroll', 'invoicing_payments', 'attendance', 'hostel', 'library', 'smart_lms']) {
    assert.equal(bus.holds(module), false, module);
  }
  // One question for one school, however many modules there are.
  assert.equal(seen.filter((q) => HOLDINGS_QUERY(q.sql)).length, 1);

  const desk = await readHeldModules(db, id.desk);
  assert.equal(desk.holds('transport'), false, 'one school is not read for another');
  assert.equal(desk.holds('invoicing_payments'), true);
});

test('a job told nothing holds nothing: it does not throw, and it says so', async () => {
  const { heldModulesForJob } = await import('../dist/platform/held-modules.js');
  fail = HOLDINGS_QUERY;
  const warnings = [];
  const held = await heldModulesForJob(db, id.bus, { warn: (line) => warnings.push(line) });
  assert.equal(held.holds('transport'), false);
  assert.equal(held.holds('student_records'), false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /the database fell over/);
});

// ------------------------------------------------------------------- the jobs

test('reminders: a Transport-only school reads no invoice, an ERP-only school reads no bus paper', async () => {
  await (await notifications()).sweep();
  assert.equal(ran(id.bus, 'invoice'), false);
  assert.equal(ran(id.bus, 'transport_paper'), true);
  assert.equal(ran(id.desk, 'invoice'), true);
  assert.equal(ran(id.desk, 'transport_paper'), false);
});

test('between the hourly reminder passes nobody asks: sending the queue costs no holdings query', async () => {
  const service = await notifications();
  service.lastFeeSweep = Date.now();
  await service.sweep();
  assert.equal(seen.filter((q) => HOLDINGS_QUERY(q.sql)).length, 0);
  assert.equal(ran(id.bus, 'notification'), true);
});

test('one school whose holdings cannot be read loses only its module work this pass', async () => {
  fail = (sql, tenantId) => tenantId === id.bus && HOLDINGS_QUERY(sql);
  await (await notifications()).sweep();
  assert.equal(ran(id.bus, 'transport_paper'), false, 'unknown is not held');
  assert.equal(ran(id.bus, 'invoice'), false);
  assert.equal(ran(id.bus, 'notification'), true, 'what is already queued is still sent');
  assert.equal(ran(id.desk, 'invoice'), true, 'the other school is untouched');
});

test('retention does not ask: a Transport-only school still has its old scans and files swept', async () => {
  const { AnswerSheetRetention } = await import('../dist/exams/answer-sheet-retention.js');
  const { ChatFileRetention } = await import('../dist/chat/files/retention.js');
  await app.get(AnswerSheetRetention, { strict: false }).sweep();
  await app.get(ChatFileRetention, { strict: false }).sweepUnsent();
  assert.equal(ran(id.bus, 'answer_sheet_scan'), true);
  assert.equal(ran(id.bus, 'chat_attachment'), true);
  assert.equal(seen.filter((q) => HOLDINGS_QUERY(q.sql)).length, 0);
});

// -------------------------------------------------------------- the dashboard

test('the dashboard: no tile and no query for what a Transport-only school does not hold', async () => {
  const { status, body } = await get('dash/summary', token.bus);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.kpis.map((k) => k.key), ['students_enrolled']);
  assert.deepEqual(body.unavailable, [], 'not "you may not see this": there is no such thing here');
  assert.deepEqual(body.attendance, []);
  for (const table of ['attendance_mark', 'payment', 'leave_request']) {
    assert.equal(ran(id.bus, table), false, table);
  }
  // Not even the question of whether this person may.
  const asked = seen.filter((q) => /role_permission/.test(q.sql)).flatMap((q) => q.params ?? []);
  for (const module of ['attendance', 'invoicing_payments', 'staff_hr_payroll', 'ai_student_insights']) {
    assert.ok(!asked.includes(module), module);
  }
});

test('the dashboard: a school that holds the module still says who may not see it', async () => {
  const { status, body } = await get('dash/summary', token.clerk);
  assert.equal(status, 200, JSON.stringify(body));
  const reasons = Object.fromEntries(body.unavailable.map((p) => [p.key, p.reason]));
  assert.equal(reasons.fees_collected, 'no_permission');
  assert.equal(reasons.attendance_today, 'no_permission');
  assert.equal(reasons.staff_on_leave, 'no_permission');
  assert.equal(reasons.teachers_today, 'no_permission');
  assert.equal(reasons.at_risk_students, 'no_permission');

  const head = await get('dash/summary', token.desk);
  assert.deepEqual(
    head.body.kpis.map((k) => k.key).sort(),
    ['fees_collected', 'registers_unmarked', 'staff_on_leave', 'students_enrolled', 'teachers_today'],
  );
});

test('the dashboard fails as a failure when holdings cannot be read, rather than dropping every tile', async () => {
  fail = HOLDINGS_QUERY;
  const { status } = await get('dash/summary', token.desk);
  assert.equal(status, 500);
  assert.equal(ran(id.desk, 'payment'), false);
});

// ------------------------------------------------------------------- the feeds

test('sync: the table of feeds says what each route declares', async () => {
  const { SyncController } = await import('../dist/sync/sync.controller.js');
  const { SYNC_FEEDS } = await import('../dist/sync/sync.dto.js');
  const routes = Object.getOwnPropertyNames(SyncController.prototype)
    .map((name) => SyncController.prototype[name])
    .filter((method) => typeof method === 'function' && Reflect.getMetadata('authz:permission', method))
    .map((method) => ({
      feed: Reflect.getMetadata('path', method),
      module: Reflect.getMetadata('authz:permission', method).module,
    }));
  const byFeed = (a, b) => a.feed.localeCompare(b.feed);
  assert.ok(routes.length >= 11);
  assert.deepEqual([...SYNC_FEEDS].sort(byFeed), routes.sort(byFeed));
});

test('sync: a Transport-only school is told its feeds, and every other feed refuses without reading a row', async () => {
  const { SYNC_FEEDS } = await import('../dist/sync/sync.dto.js');
  const { status, body } = await get('sync/feeds', token.bus);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.feeds, ['students', 'sections', 'classes', 'timetable-entries']);

  seen = [];
  for (const { feed } of SYNC_FEEDS.filter((f) => !body.feeds.includes(f.feed))) {
    const refused = await get(`sync/${feed}`, token.bus);
    assert.equal(refused.status, 403, feed);
    assert.equal(refused.body.code, 'module_not_in_plan', feed);
  }
  for (const table of ['attendance_mark', 'exam_mark', 'chat_channel', 'chat_message', 'content_item', 'school_event', 'content_progress']) {
    assert.equal(ran(id.bus, table), false, table);
  }
  for (const feed of body.feeds) assert.equal((await get(`sync/${feed}`, token.bus)).status, 200, feed);

  // The ERP-only school is told its own, not this one's.
  const desk = await get('sync/feeds', token.desk);
  assert.ok(desk.body.feeds.includes('attendance-marks'));
  // Chat is the ERP's own cell (ADR-0035); the LMS's library is not.
  assert.ok(desk.body.feeds.includes('chat-messages'));
  assert.ok(!desk.body.feeds.includes('content-items'));
});

test('sync: holdings that cannot be read are an error, not an empty list that would wipe a phone', async () => {
  fail = HOLDINGS_QUERY;
  assert.equal((await get('sync/feeds', token.bus)).status, 500);
});

test('sync: asking takes a signature', async () => {
  const response = await fetch(`${base}/v1/sync/feeds`);
  assert.equal(response.status, 401);
});

// Last: it leaves Bus holding the ERP too.
test('a module switched on counts from the next pass, with nothing to wait for', async () => {
  await (await notifications()).sweep();
  assert.equal(ran(id.bus, 'invoice'), false);
  await hold(id.bus, 'school_erp');
  seen = [];
  await (await notifications()).sweep();
  assert.equal(ran(id.bus, 'invoice'), true);
});
