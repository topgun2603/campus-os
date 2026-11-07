import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The pre-trip check (S4-TRA-06). A failed item reaches the desk and does not
 * stop the trip. The crew act only on their own route, a parent reaches none of
 * it, a phone may send a check twice, and another school reads zero rows.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_ptc_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let owner;
let app;
let base;
let fcm;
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
  const senders = await import('../dist/notifications/senders.js');
  fcm = app.get(senders.FCM_SENDER);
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

const phone = (tenantId, userId, name) =>
  owner.query(
    "INSERT INTO device_token (tenant_id, user_id, installation_id, token, platform) VALUES ($1, $2, $3, $4, 'android')",
    [tenantId, userId, `install-${name}`, `token-${name}`],
  );
const outbox = (checkId) =>
  owner.query("SELECT user_id, channel, status, skip_reason, payload FROM notification WHERE event_kind = 'pre_trip_failed' AND idempotency_key LIKE $1", [`pre_trip:${checkId}:%`]);
const until = async (test, what) => {
  for (let i = 0; i < 100; i++) {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out: ${what}`);
};
const failing = (over = {}) => check({ results: [{ key: 'first_aid', label: 'First-aid box', passed: false, note: 'Box is empty, and Ramesh told them' }], ...over });

test('a failed check pushes to the desk, ids only, whatever the hour, and the same check twice is one push', async () => {
  await phone(id.one, id.desk, 'desk');
  await phone(id.one, id.driver, 'driver');
  await phone(id.one, id.parent, 'parent');
  await phone(id.two, id.deskTwo, 'desk-two');
  fcm.sent.length = 0;

  const body = failing();
  const r = await call('driver', 'POST', 'checks', body);
  assert.equal(r.status, 201, r.text);
  await until(() => fcm.sent.length >= 1, 'the push');
  await until(async () => (await outbox(r.body.id)).rows.every((row) => row.status !== 'queued'), 'the row to settle');

  const [push] = fcm.sent;
  assert.equal(fcm.sent.length, 1, 'the desk alone: not the crew, not a parent, not another school');
  assert.equal(push.token, 'token-desk');
  assert.deepEqual(push.data, { kind: 'pre_trip_failed', checkId: r.body.id, routeId: id.routeSeven });
  assert.equal(push.titleLocKey, 'push_title_pre_trip_failed');
  assert.doesNotMatch(JSON.stringify(push), /Box is empty|First-aid/, 'what failed stays behind the sign-in');

  const rows = (await outbox(r.body.id)).rows;
  assert.deepEqual(rows.map((row) => row.user_id), [id.desk]);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'notification.queued' AND after ->> 'dedupe' = $1", [`pre_trip:${r.body.id}`]), 1);

  const again = await call('driver', 'POST', 'checks', body);
  assert.equal(again.body.replayed, true);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(fcm.sent.length, 1, 'a replay tells nobody again');
});

test('a passed check tells nobody', async () => {
  fcm.sent.length = 0;
  const r = await call('driver', 'POST', 'checks', check());
  assert.equal(r.status, 201, r.text);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(fcm.sent.length, 0);
  assert.equal((await outbox(r.body.id)).rowCount, 0);
});

test('the desk at another campus is not told; the school-wide desk is', async () => {
  const roleId = (await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'transport'", [id.one])).rows[0].id;
  const add = async (name, branchId) => {
    const userId = (await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [id.one, name, `${name}@pt-one.example`])).rows[0].id;
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [id.one, userId, roleId, branchId]);
    await phone(id.one, userId, name);
    return userId;
  };
  const elsewhere = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North') RETURNING id", [id.one])).rows[0].id;
  const northDesk = await add('north-desk', elsewhere);
  const wholeDesk = await add('whole-desk', null);
  const r = await call('driver', 'POST', 'checks', failing());
  await until(async () => {
    const { rows } = await outbox(r.body.id);
    return rows.length > 0 && rows.every((row) => row.status !== 'queued');
  }, 'the rows');
  const told = (await outbox(r.body.id)).rows.map((row) => row.user_id);
  assert.ok(told.includes(id.desk));
  assert.ok(told.includes(wholeDesk));
  assert.ok(!told.includes(northDesk));
  // A grant taken away is a person no longer told.
  await owner.query('UPDATE role_grant SET valid_until = now() WHERE user_id = $1', [wholeDesk]);
  const later = await call('driver', 'POST', 'checks', failing());
  await until(async () => (await outbox(later.body.id)).rowCount > 0, 'the rows');
  assert.ok(!(await outbox(later.body.id)).rows.some((row) => row.user_id === wholeDesk));
});

test('a desk person with the alert turned off is recorded, not pushed; the crew and a parent have no such choice', async () => {
  const prefs = async (who) => {
    const r = await fetch(`${base}/v1/me/notification-preferences`, { headers: { authorization: `Bearer ${token[who]}` } });
    return (await r.json()).events.map((e) => e.kind);
  };
  assert.ok((await prefs('desk')).includes('pre_trip_failed'));
  assert.ok(!(await prefs('driver')).includes('pre_trip_failed'));
  assert.ok(!(await prefs('parent')).includes('pre_trip_failed'));

  const off = await fetch(`${base}/v1/me/notification-preferences`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token.desk}` },
    body: JSON.stringify({ events: [{ kind: 'pre_trip_failed', push: false, whatsapp: false, sms: false }] }),
  });
  assert.equal(off.status, 200, await off.text());
  fcm.sent.length = 0;
  const r = await call('driver', 'POST', 'checks', failing());
  await until(async () => (await outbox(r.body.id)).rows.some((row) => row.user_id === id.desk), 'the row');
  const mine = (await outbox(r.body.id)).rows.find((row) => row.user_id === id.desk);
  assert.equal(mine.status, 'skipped');
  assert.equal(mine.skip_reason, 'in_app_only');
  assert.ok(!fcm.sent.some((m) => m.token === 'token-desk'));
});

test('a provider that is down does not lose the check', async () => {
  await owner.query("DELETE FROM notification_preference WHERE event_kind = 'pre_trip_failed'");
  const original = fcm.send.bind(fcm);
  fcm.send = () => Promise.reject(new Error('provider down'));
  try {
    const r = await call('driver', 'POST', 'checks', failing());
    assert.equal(r.status, 201, r.text);
    assert.equal(await count('SELECT count(*) FROM transport_pre_trip_check WHERE id = $1', [r.body.id]), 1);
  } finally {
    fcm.send = original;
  }
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const sendPhoto = (who, checkKey, bytes = PNG) => {
  const form = new FormData();
  form.append('checkKey', checkKey);
  form.append('photo', new Blob([bytes]), 'bus.png');
  return fetch(`${base}/v1/transport/pre-trip/check-photo`, { method: 'POST', headers: { authorization: `Bearer ${token[who]}` }, body: form });
};

test('the photo of the empty bus: filed by the check’s key, once, read by the desk, and audited', async () => {
  const body = check();
  const made = await call('driver', 'POST', 'checks', body);
  assert.equal(made.body.hasPhoto, false);
  const sent = await sendPhoto('driver', body.idempotencyKey);
  assert.equal(sent.status, 204, await sent.text());
  const again = await sendPhoto('driver', body.idempotencyKey);
  assert.equal(again.status, 204, 'a phone may send it twice');
  assert.equal(await count('SELECT count(*) FROM transport_pre_trip_photo WHERE check_id = $1', [made.body.id]), 1);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.pre_trip_photo_added' AND entity_id = $1", [made.body.id]), 1);
  const { rows } = await owner.query('SELECT photo_key FROM transport_pre_trip_photo WHERE check_id = $1', [made.body.id]);
  assert.ok(rows[0].photo_key.startsWith(`${id.one}/pre-trip-photo/`), 'under the school’s prefix');

  const listed = await call('desk', 'GET', 'checks');
  assert.equal(listed.body.items.find((c) => c.id === made.body.id).hasPhoto, true);
  const read = await fetch(`${base}/v1/transport/pre-trip/checks/${made.body.id}/photo`, { headers: { authorization: `Bearer ${token.desk}` } });
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('content-type'), 'image/png');
  assert.ok((await read.arrayBuffer()).byteLength > 0);
});

test('the photo: refused for what is not a photo, another route, an unknown key; read by no one else', async () => {
  const body = check();
  const made = await call('driver', 'POST', 'checks', body);
  assert.equal((await sendPhoto('driver', body.idempotencyKey, Buffer.from('%PDF-1.4 a document'))).status, 415);
  assert.equal((await sendPhoto('driver', body.idempotencyKey, Buffer.from('<script>'))).status, 415);
  assert.equal((await sendPhoto('otherDriver', body.idempotencyKey)).status, 403);
  assert.equal((await sendPhoto('parent', body.idempotencyKey)).status, 403);
  assert.equal((await sendPhoto('driver', 'check:nobody')).status, 404);
  assert.equal((await sendPhoto('deskTwo', body.idempotencyKey)).status, 404, 'another school does not see the check');
  await sendPhoto('driver', body.idempotencyKey);
  const asked = (who) => fetch(`${base}/v1/transport/pre-trip/checks/${made.body.id}/photo`, { headers: { authorization: `Bearer ${token[who]}` } });
  assert.equal((await asked('deskTwo')).status, 404);
  assert.equal((await asked('driver')).status, 403, 'the crew send it; the desk reads it');
  assert.equal((await asked('parent')).status, 403);
});
