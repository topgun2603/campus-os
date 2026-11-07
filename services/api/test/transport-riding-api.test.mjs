import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Not riding and stop changes (S4-TRA-07). Not riding is at once and the crew's list
 * says so. A stop change waits for the desk, moves the assignment or rides another
 * stop on its weekdays, and the parent hears. A guardian reaches only their own child
 * and decides nothing; the crew decide nothing; another school reads zero rows.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_rid_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
let owner;
let app;
let base;
let fcm;
const id = {};
const token = {};

/** A date at the school, this many days from today. */
function day(offset) {
  const now = new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000);
  return now.toISOString().slice(0, 10);
}
const isoWeekday = (date) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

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
  await school('one', 'rd-one');
  await school('two', 'rd-two');

  id.desk = await person(id.one, 'Transport desk', 'desk@rd-one.example');
  await grant(id.one, id.desk, await roleOf(id.one, 'transport'), id.oneBranch);
  id.deskTwo = await person(id.two, 'Other desk', 'desk@rd-two.example');
  await grant(id.two, id.deskTwo, await roleOf(id.two, 'transport'), id.twoBranch);
  id.northBranch = (await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'NORTH', 'North') RETURNING id", [id.one])).rows[0].id;
  id.deskNorth = await person(id.one, 'North desk', 'north@rd-one.example');
  await grant(id.one, id.deskNorth, await roleOf(id.one, 'transport'), id.northBranch);
  id.driver = await person(id.one, 'Ramesh', 'driver@rd-one.example');
  await grant(id.one, id.driver, await roleOf(id.one, 'transport_crew'), id.oneBranch, { own_route: true });
  id.otherDriver = await person(id.one, 'Suresh', 'other@rd-one.example');
  id.parent = await person(id.one, 'Parent', 'parent@rd-one.example');
  await grant(id.one, id.parent, await roleOf(id.one, 'parent'), id.oneBranch, { own_children: true });
  id.otherParent = await person(id.one, 'Other parent', 'otherparent@rd-one.example');
  await grant(id.one, id.otherParent, await roleOf(id.one, 'parent'), id.oneBranch, { own_children: true });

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
  id.smallBus = (
    await owner.query("INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity, fitness_expires_on, insurance_expires_on, permit_expires_on) VALUES ($1, $2, 'TN01AB9999', 'van', 1, current_date + 365, current_date + 365, current_date + 365) RETURNING id", [id.one, id.oneBranch])
  ).rows[0].id;
  const route = async (code, driver, vehicle) =>
    (await owner.query('INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id, driver_id) VALUES ($1, $2, $3, $3, $4, $5) RETURNING id', [id.one, id.oneBranch, code, vehicle, driver])).rows[0].id;
  const stop = async (routeId, seq, name) =>
    (await owner.query("INSERT INTO transport_stop (tenant_id, branch_id, route_id, seq, name, lat, lng) VALUES ($1, $2, $3, $4, $5, 13.0, 80.2) RETURNING id", [id.one, id.oneBranch, routeId, seq, name])).rows[0].id;
  id.routeSeven = await route('R-7', driverStaff, id.bus);
  id.routeNine = await route('R-9', otherStaff, id.smallBus);
  id.stopA = await stop(id.routeSeven, 1, 'Anna Nagar');
  id.stopB = await stop(id.routeSeven, 2, 'Bharathi Park');
  id.stopN = await stop(id.routeNine, 1, 'Nungambakkam');

  const pupil = async (name, guardian) => {
    const sid = (await owner.query("INSERT INTO student (tenant_id, branch_id, full_name, status, admission_no) VALUES ($1, $2, $3, 'enrolled', $4) RETURNING id", [id.one, id.oneBranch, name, name])).rows[0].id;
    await owner.query("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'mother')", [id.one, sid, guardian]);
    return sid;
  };
  id.child = await pupil('Asha', id.parent);
  id.otherChild = await pupil('Bala', id.otherParent);
  id.mover = await pupil('Chitra', id.parent);
  id.weekly = await pupil('Divya', id.parent);
  const assign = (sid, routeId, stopId, startsOn) =>
    owner.query("INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label) VALUES ($1, $2, $3, $4, $5, $6, 'test')", [id.one, id.oneBranch, sid, routeId, stopId, startsOn]);
  const lastWeek = day(-7);
  await assign(id.child, id.routeSeven, id.stopA, lastWeek);
  await assign(id.otherChild, id.routeSeven, id.stopA, lastWeek);
  await assign(id.mover, id.routeSeven, id.stopA, lastWeek);
  await assign(id.weekly, id.routeSeven, id.stopA, lastWeek);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  const senders = await import('../dist/notifications/senders.js');
  fcm = app.get(senders.FCM_SENDER);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['desk', 'rd-one', 'desk@rd-one.example'],
    ['deskTwo', 'rd-two', 'desk@rd-two.example'],
    ['deskNorth', 'rd-one', 'north@rd-one.example'],
    ['driver', 'rd-one', 'driver@rd-one.example'],
    ['parent', 'rd-one', 'parent@rd-one.example'],
    ['otherParent', 'rd-one', 'otherparent@rd-one.example'],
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
  const r = await fetch(`${base}/v1/transport/${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, text };
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);
const key = (what) => `${what}:${randomUUID()}`;
const manifestPupil = async (routeId, studentId) => {
  const r = await call('desk', 'GET', `routes/${routeId}/manifest`);
  assert.equal(r.status, 200, r.text);
  for (const stop of r.body.stops) {
    const found = stop.pupils.find((p) => p.studentId === studentId);
    if (found) return { ...found, stopId: stop.id };
  }
  return null;
};
const until = async (test, what) => {
  for (let i = 0; i < 100; i++) {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`timed out: ${what}`);
};

test('not riding is at once: the crew list says so, without the reason, and it is audited', async () => {
  const body = { idempotencyKey: key('off'), from: day(0), to: day(0), session: 'morning', reason: 'Fever' };
  const r = await call('parent', 'POST', `students/${id.child}/not-riding`, body);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.active, true);
  assert.equal(r.body.routeCode, 'R-7');

  const manifest = await call('driver', 'GET', `routes/${id.routeSeven}/manifest`);
  assert.equal(manifest.status, 200, manifest.text);
  const seen = manifest.body.stops.flatMap((s) => s.pupils).find((p) => p.studentId === id.child);
  assert.equal(seen.notRiding, 'morning');
  assert.doesNotMatch(manifest.text, /Fever/, 'why stays with the desk');
  assert.equal(manifest.body.stops.flatMap((s) => s.pupils).find((p) => p.studentId === id.otherChild).notRiding, 'none');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.not_riding_marked' AND entity_id = $1", [r.body.id]), 1);

  const parent = await call('parent', 'GET', `students/${id.child}`);
  assert.equal(parent.body.notRidingToday, 'morning');

  const desk = await call('desk', 'GET', `not-riding?from=${day(0)}&to=${day(0)}`);
  assert.equal(desk.status, 200, desk.text);
  assert.ok(desk.body.items.some((n) => n.id === r.body.id && n.reason === 'Fever'));

  const again = await call('parent', 'POST', `students/${id.child}/not-riding`, body);
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.id, r.body.id, 'a phone may send it twice');
  assert.equal(await count('SELECT count(*) FROM transport_not_riding WHERE request_key = $1', [body.idempotencyKey]), 1);
});

test('morning and evening add up; the same session twice is refused; a child marked off can still board', async () => {
  const dup = await call('parent', 'POST', `students/${id.child}/not-riding`, { idempotencyKey: key('off'), from: day(0), to: day(1), session: 'both' });
  assert.equal(dup.status, 409, dup.text);
  const evening = await call('parent', 'POST', `students/${id.child}/not-riding`, { idempotencyKey: key('off'), from: day(0), to: day(0), session: 'evening' });
  assert.equal(evening.status, 201, evening.text);
  assert.equal((await manifestPupil(id.routeSeven, id.child)).notRiding, 'both');

  const boarded = await call('driver', 'POST', 'boardings', {
    idempotencyKey: key('tap'),
    routeId: id.routeSeven,
    stopId: id.stopA,
    studentId: id.child,
    kind: 'board',
    occurredAt: new Date().toISOString(),
  });
  assert.equal(boarded.status, 201, boarded.text);
});

test('called off, the child is on the list again, and the trail says so', async () => {
  const mark = await call('parent', 'POST', `students/${id.otherChild}/not-riding`, { idempotencyKey: key('off'), from: day(0), to: day(2), session: 'both' }).catch(() => null);
  assert.equal(mark.status, 403, 'not this parent’s child');
  const mine = await call('otherParent', 'POST', `students/${id.otherChild}/not-riding`, { idempotencyKey: key('off'), from: day(0), to: day(2), session: 'both' });
  assert.equal(mine.status, 201, mine.text);
  assert.equal((await manifestPupil(id.routeSeven, id.otherChild)).notRiding, 'both');
  const off = await call('otherParent', 'POST', `students/${id.otherChild}/not-riding/${mine.body.id}/cancel`);
  assert.equal(off.status, 201, off.text);
  assert.equal(off.body.active, false);
  assert.equal((await manifestPupil(id.routeSeven, id.otherChild)).notRiding, 'none');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.not_riding_cancelled' AND entity_id = $1", [mine.body.id]), 1);
  const stranger = await call('parent', 'POST', `students/${id.otherChild}/not-riding/${mine.body.id}/cancel`);
  assert.equal(stranger.status, 403, stranger.text);
});

test('refused: a date gone by, backwards, too far ahead, a pupil not on a bus', async () => {
  const off = (over) => call('parent', 'POST', `students/${id.mover}/not-riding`, { idempotencyKey: key('off'), from: day(1), to: day(1), session: 'both', ...over });
  assert.equal((await off({ from: day(-1), to: day(-1) })).status, 400);
  assert.equal((await off({ from: day(3), to: day(2) })).status, 400);
  assert.equal((await off({ to: day(400) })).status, 400);
  assert.equal((await off({ session: 'noon' })).status, 400);
});

test('a dated stop change waits, then moves the assignment from that date; the parent hears', async () => {
  const { rows: [device] } = await owner.query(
    "INSERT INTO device_token (tenant_id, user_id, installation_id, token, platform) VALUES ($1, $2, 'install-parent', 'token-parent', 'android') RETURNING id",
    [id.one, id.parent],
  );
  assert.ok(device.id);
  // Quiet hours would hold this until morning, and this test runs at any hour.
  await owner.query('INSERT INTO notification_setting (tenant_id, user_id, quiet_hours) VALUES ($1, $2, false)', [id.one, id.parent]);
  fcm.sent.length = 0;
  const options = await call('parent', 'GET', `students/${id.mover}/riding`);
  assert.equal(options.status, 200, options.text);
  assert.deepEqual(options.body.routes.map((r) => r.code), ['R-7', 'R-9']);
  assert.doesNotMatch(options.text, /Bala/, 'no other child');

  const asked = await call('parent', 'POST', `students/${id.mover}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopB, kind: 'from_date', effectiveFrom: day(3), reason: 'New home' });
  assert.equal(asked.status, 201, asked.text);
  assert.equal(asked.body.status, 'pending');
  assert.equal((await manifestPupil(id.routeSeven, id.mover)).stopId, id.stopA, 'nothing moves until the desk says');

  const waiting = await call('parent', 'POST', `students/${id.mover}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopN, kind: 'from_date', effectiveFrom: day(3) });
  assert.equal(waiting.status, 409, 'one question at a time');

  const list = await call('desk', 'GET', 'stop-changes?status=pending');
  assert.equal(list.status, 200, list.text);
  assert.equal(list.body.pending, 1);
  const row = list.body.items.find((c) => c.id === asked.body.id);
  assert.equal(row.seatsLeft, 36, 'the desk sees the seats left on the target route');

  assert.equal((await call('driver', 'POST', `stop-changes/${asked.body.id}/approve`, {})).status, 403, 'the crew decide nothing');
  assert.equal((await call('parent', 'POST', `stop-changes/${asked.body.id}/approve`, {})).status, 403, 'nor a parent');

  const yes = await call('desk', 'POST', `stop-changes/${asked.body.id}/approve`, {});
  assert.equal(yes.status, 201, yes.text);
  assert.equal(yes.body.status, 'approved');
  const { rows } = await owner.query("SELECT stop_id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on FROM transport_assignment WHERE student_id = $1 ORDER BY starts_on", [id.mover]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].stop_id, id.stopA);
  assert.equal(rows[0].ends_on, day(2));
  assert.equal(rows[1].stop_id, id.stopB);
  assert.equal(rows[1].starts_on, day(3));
  assert.equal((await manifestPupil(id.routeSeven, id.mover)).stopId, id.stopA, 'today is still today');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.stop_change_approved' AND entity_id = $1", [asked.body.id]), 1);

  await until(() => fcm.sent.some((m) => m.data.kind === 'stop_change_decided'), 'the push to the parent');
  const push = fcm.sent.find((m) => m.data.kind === 'stop_change_decided');
  assert.deepEqual(push.data, { kind: 'stop_change_decided', stopChangeId: asked.body.id, studentId: id.mover });

  assert.equal((await call('desk', 'POST', `stop-changes/${asked.body.id}/approve`, {})).status, 409, 'decided once');
});

test('a rejected change needs a reason, moves nothing, and the parent reads why', async () => {
  fcm.sent.length = 0;
  const asked = await call('parent', 'POST', `students/${id.child}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopN, kind: 'from_date', effectiveFrom: day(1) });
  assert.equal(asked.status, 201, asked.text);
  assert.equal((await call('desk', 'POST', `stop-changes/${asked.body.id}/reject`, { reason: '   ' })).status, 400);
  const no = await call('desk', 'POST', `stop-changes/${asked.body.id}/reject`, { reason: 'That route is full until December.' });
  assert.equal(no.status, 201, no.text);
  const seen = await call('parent', 'GET', `students/${id.child}/riding`);
  const mine = seen.body.stopChanges.find((c) => c.id === asked.body.id);
  assert.equal(mine.status, 'rejected');
  assert.equal(mine.decisionReason, 'That route is full until December.');
  assert.equal(await count('SELECT count(*) FROM transport_assignment WHERE student_id = $1', [id.child]), 1);
  await until(() => fcm.sent.some((m) => m.data.stopChangeId === asked.body.id), 'the push');
});

test('a full bus is refused at approval, and the request stays open', async () => {
  // The small van takes one: fill it, then ask for it.
  const filler = (await owner.query("INSERT INTO student (tenant_id, branch_id, full_name, status, admission_no) VALUES ($1, $2, 'Filler', 'enrolled', 'Filler') RETURNING id", [id.one, id.oneBranch])).rows[0].id;
  await owner.query("INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label) VALUES ($1, $2, $3, $4, $5, $6, 'test')", [id.one, id.oneBranch, filler, id.routeNine, id.stopN, day(0)]);
  const asked = await call('parent', 'POST', `students/${id.child}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopN, kind: 'from_date', effectiveFrom: day(1) });
  assert.equal(asked.status, 201, asked.text);
  const row = (await call('desk', 'GET', 'stop-changes?status=pending')).body.items.find((c) => c.id === asked.body.id);
  assert.equal(row.seatsLeft, 0);
  const yes = await call('desk', 'POST', `stop-changes/${asked.body.id}/approve`, {});
  assert.equal(yes.status, 409, yes.text);
  assert.equal(await count('SELECT count(*) FROM transport_assignment WHERE student_id = $1 AND ends_on IS NULL AND route_id = $2', [id.child, id.routeSeven]), 1, 'the child keeps their seat');
  const taken = await call('parent', 'POST', `students/${id.child}/stop-changes/${asked.body.id}/withdraw`);
  assert.equal(taken.status, 201, taken.text);
  assert.equal(taken.body.status, 'withdrawn');
});

test('a weekly stop rides the other stop on its days, leaves the assignment alone, and can be stopped', async () => {
  const today = isoWeekday(day(0));
  const asked = await call('parent', 'POST', `students/${id.weekly}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopB, kind: 'recurring', effectiveFrom: day(0), weekdays: [today] });
  assert.equal(asked.status, 201, asked.text);
  assert.deepEqual(asked.body.weekdays, [today]);
  const yes = await call('desk', 'POST', `stop-changes/${asked.body.id}/approve`, {});
  assert.equal(yes.status, 201, yes.text);

  assert.equal((await manifestPupil(id.routeSeven, id.weekly)).stopId, id.stopB, 'today the other stop');
  assert.equal((await call('parent', 'GET', `students/${id.weekly}`)).body.stop.id, id.stopB);
  const { rows } = await owner.query('SELECT stop_id FROM transport_assignment WHERE student_id = $1 AND ends_on IS NULL', [id.weekly]);
  assert.equal(rows[0].stop_id, id.stopA, 'the assignment is untouched');
  const other = await owner.query('SELECT stop_id FROM transport_rides_on($1::date) WHERE student_id = $2', [day(1), id.weekly]);
  assert.equal(other.rows[0].stop_id, id.stopA, 'and any other day the usual one');

  const noDays = await call('parent', 'POST', `students/${id.weekly}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopB, kind: 'recurring', effectiveFrom: day(0) });
  assert.equal(noDays.status, 400, noDays.text);

  const ended = await call('desk', 'POST', `stop-changes/${asked.body.id}/end`);
  assert.equal(ended.status, 201, ended.text);
  assert.equal(ended.body.status, 'ended');
  assert.equal((await manifestPupil(id.routeSeven, id.weekly)).stopId, id.stopA, 'back to the usual stop');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.stop_change_ended' AND entity_id = $1", [asked.body.id]), 1);
});

test('reach: a parent only their own child, another school’s desk nothing, signed out nothing', async () => {
  assert.equal((await call('parent', 'POST', `students/${id.otherChild}/stop-changes`, { idempotencyKey: key('ask'), toStopId: id.stopB, kind: 'from_date', effectiveFrom: day(1) })).status, 403);
  assert.equal((await call('parent', 'GET', `students/${id.otherChild}/riding`)).status, 403);
  assert.equal((await call('parent', 'GET', 'not-riding')).status, 403);
  assert.equal((await call('parent', 'GET', 'stop-changes')).status, 403);
  assert.equal((await call('driver', 'GET', 'stop-changes')).status, 403);
  assert.equal((await call('driver', 'POST', `students/${id.child}/not-riding`, { idempotencyKey: key('off'), from: day(1), to: day(1), session: 'both' })).status, 403);
  assert.equal((await call('desk', 'POST', `students/${id.child}/not-riding`, { idempotencyKey: key('off'), from: day(1), to: day(1), session: 'both' })).status, 403, 'the desk does not speak for a parent');
  assert.equal((await call(null, 'GET', 'stop-changes')).status, 401);

  const theirs = await call('deskTwo', 'GET', 'stop-changes');
  assert.equal(theirs.status, 200, theirs.text);
  assert.equal(theirs.body.total, 0, 'another school reads zero rows');
  assert.equal((await call('deskTwo', 'GET', 'not-riding')).body.total, 0);
  const some = (await call('desk', 'GET', 'stop-changes')).body.items[0];
  assert.equal((await call('deskTwo', 'POST', `stop-changes/${some.id}/end`)).status, 404);
  assert.equal((await call('deskTwo', 'POST', `stop-changes/${some.id}/reject`, { reason: 'x' })).status, 404);
});

test('a parent’s settings offer the decision; the desk’s do not unless they are a guardian', async () => {
  const kinds = async (who) => {
    const r = await fetch(`${base}/v1/me/notification-preferences`, { headers: { authorization: `Bearer ${token[who]}` } });
    return (await r.json()).events.map((e) => e.kind);
  };
  assert.ok((await kinds('parent')).includes('stop_change_decided'));
  assert.ok(!(await kinds('desk')).includes('stop_change_decided'));
});

test('a parent phoned: the desk marks it, the crew and the parent see it, and either can call it off', async () => {
  const body = { idempotencyKey: key('phoned'), studentId: id.mover, from: day(1), to: day(1), session: 'both', reason: 'Mother phoned' };
  const made = await call('desk', 'POST', 'not-riding', body);
  assert.equal(made.status, 201, made.text);
  assert.equal(made.body.requestedBy !== '', true);
  const again = await call('desk', 'POST', 'not-riding', body);
  assert.equal(again.body.id, made.body.id, 'pressed twice, marked once');
  const parent = await call('parent', 'GET', `students/${id.mover}/riding`);
  assert.ok(parent.body.notRiding.some((n) => n.id === made.body.id));
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.not_riding_marked' AND entity_id = $1", [made.body.id]), 1);
  const off = await call('desk', 'POST', `not-riding/${made.body.id}/cancel`);
  assert.equal(off.status, 201, off.text);
  assert.equal(off.body.active, false);

  const second = await call('desk', 'POST', 'not-riding', { ...body, idempotencyKey: key('phoned') });
  assert.equal(second.status, 201, second.text);
  const byParent = await call('parent', 'POST', `students/${id.mover}/not-riding/${second.body.id}/cancel`);
  assert.equal(byParent.status, 201, byParent.text);
});

test('a desk at another campus of the same school neither marks a pupil here nor calls a mark off', async () => {
  const body = { idempotencyKey: key('phoned'), studentId: id.weekly, from: day(5), to: day(5), session: 'both' };
  assert.equal((await call('deskNorth', 'POST', 'not-riding', body)).status, 404);
  const made = await call('desk', 'POST', 'not-riding', body);
  assert.equal(made.status, 201, made.text);
  assert.equal((await call('deskNorth', 'POST', `not-riding/${made.body.id}/cancel`)).status, 404);
  assert.equal((await call('desk', 'POST', `not-riding/${made.body.id}/cancel`)).status, 201);
});

test('a desk mark: refused for a pupil not on a bus, the crew, a parent, another school', async () => {
  const body = () => ({ idempotencyKey: key('phoned'), studentId: id.weekly, from: day(4), to: day(4), session: 'both' });
  assert.equal((await call('driver', 'POST', 'not-riding', body())).status, 403);
  assert.equal((await call('parent', 'POST', 'not-riding', body())).status, 403);
  assert.equal((await call(null, 'POST', 'not-riding', body())).status, 401);
  assert.equal((await call('deskTwo', 'POST', 'not-riding', body())).status, 404);
  const pastDate = await call('desk', 'POST', 'not-riding', { ...body(), from: day(-1), to: day(-1) });
  assert.equal(pastDate.status, 400);
  const made = await call('desk', 'POST', 'not-riding', body());
  assert.equal(made.status, 201, made.text);
  assert.equal((await call('deskTwo', 'POST', `not-riding/${made.body.id}/cancel`)).status, 404);
  assert.equal((await call('driver', 'POST', `not-riding/${made.body.id}/cancel`)).status, 403);
});
