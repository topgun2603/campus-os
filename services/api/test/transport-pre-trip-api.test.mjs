import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The pre-trip check (S4-TRA-06). A failed item reaches the desk and does not
 * stop the trip. The crew act only on their own route, a parent reaches none of
 * it, a phone may send a check twice, and another school reads zero rows.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_ptc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let owner;
let app;
let base;
const id = {};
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
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const matrix = readMatrix();

  const person = async (tenantId, name, email) => {
    const { rows } = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenantId, name, email]);
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const roleOf = async (tenantId, key) => (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;
  const grant = (tenantId, userId, role, branchId = null, scope = null) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [tenantId, userId, role, branchId, scope]);

  const school = async (key, slug) => {
    id[key] = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, slug])).rows[0].id;
    id[`${key}Branch`] = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id[key]])).rows[0].id;
    for (const role of matrix.roleKeys) await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [id[key], role]);
    await applyMatrix(owner, id[key], matrix);
  };
  await school('one', 'pt-one');
  await school('two', 'pt-two');

  id.desk = await person(id.one, 'Transport desk', 'desk@pt-one.example');
  await grant(id.one, id.desk, await roleOf(id.one, 'transport'), id.oneBranch);
  id.deskTwo = await person(id.two, 'Other desk', 'desk@pt-two.example');
  await grant(id.two, id.deskTwo, await roleOf(id.two, 'transport'), id.twoBranch);
  id.driver = await person(id.one, 'Ramesh', 'driver@pt-one.example');
  await grant(id.one, id.driver, await roleOf(id.one, 'transport_crew'), id.oneBranch, { own_route: true });
  id.otherDriver = await person(id.one, 'Suresh', 'other@pt-one.example');
  await grant(id.one, id.otherDriver, await roleOf(id.one, 'transport_crew'), id.oneBranch, { own_route: true });
  id.parent = await person(id.one, 'Parent', 'parent@pt-one.example');
  await grant(id.one, id.parent, await roleOf(id.one, 'parent'), id.oneBranch, { own_children: true });

  const staff = async (userId, name, code) => {
    const person = await owner.query(
      "INSERT INTO staff (tenant_id, branch_id, user_id, full_name, employee_no, joined_on) VALUES ($1, $2, $3, $4, $5, current_date) RETURNING id",
      [id.one, id.oneBranch, userId, name, code],
    );
    const crew = await owner.query(
      "INSERT INTO transport_crew (tenant_id, branch_id, staff_id, duty, licence_no, licence_expires_on) VALUES ($1, $2, $3, 'driver', $4, current_date + 365) RETURNING id",
      [id.one, id.oneBranch, person.rows[0].id, `TN${code}`],
    );
    return crew.rows[0].id;
  };
  const driverStaff = await staff(id.driver, 'Ramesh', 'D1');
  const otherStaff = await staff(id.otherDriver, 'Suresh', 'D2');
  id.bus = (
    await owner.query("INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity, fitness_expires_on, insurance_expires_on, permit_expires_on) VALUES ($1, $2, 'TN01AB1234', 'bus', 40, current_date + 365, current_date + 365, current_date + 365) RETURNING id", [id.one, id.oneBranch])
  ).rows[0].id;
  const route = async (code, driver) =>
    (
      await owner.query(
        'INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id, driver_id) VALUES ($1, $2, $3, $3, $4, $5) RETURNING id',
        [id.one, id.oneBranch, code, code === 'R-7' ? id.bus : null, driver],
      )
    ).rows[0].id;
  id.routeSeven = await route('R-7', driverStaff);
  id.routeNine = await route('R-9', otherStaff);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['desk', 'pt-one', 'desk@pt-one.example'],
    ['deskTwo', 'pt-two', 'desk@pt-two.example'],
    ['driver', 'pt-one', 'driver@pt-one.example'],
    ['otherDriver', 'pt-one', 'other@pt-one.example'],
    ['parent', 'pt-one', 'parent@pt-one.example'],
  ]) {
    const r = await fetch(`${base}/v1/auth/password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }) });
    const text = await r.text();
    assert.equal(r.status, 200, text);
    token[who] = JSON.parse(text).accessToken;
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

async function call(who, method, path, body) {
  const r = await fetch(`${base}/v1/transport/pre-trip/${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, text };
}

const check = (over = {}) => ({
  idempotencyKey: `check:${randomUUID()}`,
  routeId: id.routeSeven,
  direction: 'to_school',
  checkedAt: new Date().toISOString(),
  results: [
    { key: 'tyres_brakes', label: 'Tyres and brakes', passed: true },
    { key: 'first_aid', label: 'First-aid box', passed: true },
  ],
  ...over,
});
const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

test('a school with no list of its own is offered the preset', async () => {
  const r = await call('driver', 'GET', 'items');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.isPreset, true);
  assert.ok(r.body.items.some((i) => i.key === 'first_aid'));
  assert.ok(r.body.items.some((i) => i.key === 'woman_attendant'));
});

test('the crew record a check on their route; it names the bus and is audited', async () => {
  const r = await call('driver', 'POST', 'checks', check());
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.replayed, false);
  assert.equal(r.body.failedCount, 0);
  assert.equal(r.body.vehicle, 'TN01AB1234');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.pre_trip_passed' AND entity_id = $1", [r.body.id]), 1);
});

test('a failed item reaches the desk, with what the crew said, and is audited as failed', async () => {
  const r = await call('driver', 'POST', 'checks', check({ results: [{ key: 'first_aid', label: 'First-aid box', passed: false, note: 'Box is empty' }, { key: 'cctv', label: 'CCTV working', passed: true }] }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.failedCount, 1);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.pre_trip_failed' AND entity_id = $1", [r.body.id]), 1);
  const desk = await call('desk', 'GET', 'checks?failedOnly=true');
  assert.equal(desk.status, 200, desk.text);
  assert.ok(desk.body.items.some((c) => c.id === r.body.id && c.results[0].note === 'Box is empty'));
  assert.ok(desk.body.items.every((c) => c.failedCount > 0));
});

test('a phone may send a check twice: one check', async () => {
  const body = check();
  const first = await call('driver', 'POST', 'checks', body);
  const again = await call('driver', 'POST', 'checks', body);
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.id, first.body.id);
  assert.equal(await count('SELECT count(*) FROM transport_pre_trip_check WHERE check_key = $1', [body.idempotencyKey]), 1);
  // The same key for another route is a mistake, not a replay.
  assert.equal((await call('desk', 'POST', 'checks', { ...body, routeId: id.routeNine })).status, 409);
});

test('an old list on an offline phone is kept as it was asked', async () => {
  const r = await call('driver', 'POST', 'checks', check({ results: [{ key: 'retired_item', label: 'An item the school has since dropped', passed: true }] }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.results[0].label, 'An item the school has since dropped');
});

test('refused: the future, the same item twice, no results, an unsafe key', async () => {
  const future = new Date(Date.now() + 3_600_000).toISOString();
  assert.equal((await call('driver', 'POST', 'checks', check({ checkedAt: future }))).status, 400);
  const twice = { key: 'cctv', label: 'CCTV', passed: true };
  assert.equal((await call('driver', 'POST', 'checks', check({ results: [twice, twice] }))).status, 400);
  assert.equal((await call('driver', 'POST', 'checks', check({ results: [] }))).status, 400);
  assert.equal((await call('driver', 'POST', 'checks', check({ results: [{ key: 'Not A Key', label: 'x', passed: true }] }))).status, 400);
});

test('reach: the crew only on their own route, a parent nowhere, signed out nowhere', async () => {
  assert.equal((await call('driver', 'POST', 'checks', check({ routeId: id.routeNine }))).status, 403);
  assert.equal((await call('otherDriver', 'POST', 'checks', check({ routeId: id.routeNine }))).status, 201);
  assert.equal((await call('parent', 'POST', 'checks', check())).status, 403);
  assert.equal((await call('parent', 'GET', 'checks')).status, 403);
  assert.equal((await call('parent', 'GET', 'items')).status, 403);
  assert.equal((await call(null, 'GET', 'checks')).status, 401);
  // The desk view and the list's words are not the crew's.
  assert.equal((await call('driver', 'GET', 'checks')).status, 403);
  assert.equal((await call('driver', 'PUT', 'items', { items: [{ key: 'x', label: 'X' }] })).status, 403);
});

test('another school reads zero rows, and cannot record on this one’s route', async () => {
  const theirs = await call('deskTwo', 'GET', 'checks');
  assert.equal(theirs.status, 200, theirs.text);
  assert.equal(theirs.body.total, 0);
  assert.deepEqual(theirs.body.byItem, []);
  assert.equal((await call('deskTwo', 'POST', 'checks', check())).status, 403);
});

test('the desk counts each item across the whole range, and filters by date and route', async () => {
  const when = '2026-03-10T02:00:00.000Z';
  const route = id.routeNine;
  for (const passed of [true, false, false]) {
    await call('otherDriver', 'POST', 'checks', check({ routeId: route, checkedAt: when, results: [{ key: 'speed_governor', label: 'Speed governor', passed }] }));
  }
  const r = await call('desk', 'GET', `checks?from=2026-03-01&to=2026-03-31&routeId=${route}&pageSize=1`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.total, 3);
  assert.equal(r.body.items.length, 1);
  assert.deepEqual(r.body.byItem, [{ key: 'speed_governor', label: 'Speed governor', passed: 1, failed: 2 }]);
  assert.equal((await call('desk', 'GET', 'checks?from=2026-04-01&to=2026-04-30')).body.total, 0);
  // The date is India's: 02:00 UTC on the 10th is still the 10th there.
  assert.equal(r.body.items[0].serviceDate, '2026-03-10');
});

test('the school edits its list; a dropped item is retired and old checks still read', async () => {
  const before = await call('desk', 'GET', 'checks?from=2026-03-01&to=2026-03-31');
  const saved = await call('desk', 'PUT', 'items', { items: [{ key: 'first_aid', label: 'First-aid box, sealed' }, { key: 'seat_belts', label: 'Seat belts' }] });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.isPreset, false);
  assert.deepEqual(saved.body.items.map((i) => i.key), ['first_aid', 'seat_belts']);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.pre_trip_list_changed' AND tenant_id = $1", [id.one]), 1);
  // Bringing one back, in a new place.
  const again = await call('desk', 'PUT', 'items', { items: [{ key: 'seat_belts', label: 'Seat belts' }, { key: 'cctv', label: 'CCTV' }, { key: 'first_aid', label: 'First aid' }] });
  assert.deepEqual(again.body.items.map((i) => i.key), ['seat_belts', 'cctv', 'first_aid']);
  assert.deepEqual((await call('desk', 'GET', 'checks?from=2026-03-01&to=2026-03-31')).body.byItem, before.body.byItem);
  assert.equal((await call('desk', 'PUT', 'items', { items: [] })).status, 400);
  assert.equal((await call('desk', 'PUT', 'items', { items: [{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }] })).status, 409);
  // Another school's list is its own.
  assert.equal((await call('deskTwo', 'GET', 'items')).body.isPreset, true);
});
