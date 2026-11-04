import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The compliance register and the vehicle log (S4-TRA-08). A paper nobody recorded is
 * on the register. Renewing keeps the older columns true and is audited with what it
 * said before. Scans go by their bytes. Reminders fire once per mark. An expired paper
 * warns and never blocks. The desk alone reaches it, and another school reads nothing.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_cmp_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  await school('one', 'cp-one');
  await school('two', 'cp-two');

  id.desk = await person(id.one, 'Transport desk', 'desk@cp-one.example');
  await grant(id.one, id.desk, await roleOf(id.one, 'transport'), id.oneBranch);
  id.deskTwo = await person(id.two, 'Other desk', 'desk@cp-two.example');
  await grant(id.two, id.deskTwo, await roleOf(id.two, 'transport'), id.twoBranch);
  id.driver = await person(id.one, 'Ramesh', 'driver@cp-one.example');
  await grant(id.one, id.driver, await roleOf(id.one, 'transport_crew'), id.oneBranch, { own_route: true });
  id.otherDriver = await person(id.one, 'Suresh', 'other@cp-one.example');
  id.parent = await person(id.one, 'Parent', 'parent@cp-one.example');
  await grant(id.one, id.parent, await roleOf(id.one, 'parent'), id.oneBranch, { own_children: true });
  id.otherParent = await person(id.one, 'Other parent', 'otherparent@cp-one.example');
  await grant(id.one, id.otherParent, await roleOf(id.one, 'parent'), id.oneBranch, { own_children: true });

  id.driverUser = id.driver;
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
  id.driverCrew = driverStaff;
  const otherStaff = await staff(id.otherDriver, 'Suresh', 'D2');
  id.otherCrew = otherStaff;
  id.bus = (
    await owner.query("INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity, fitness_expires_on, insurance_expires_on, permit_expires_on) VALUES ($1, $2, 'TN01AB1234', 'bus', 40, current_date + 365, current_date + 365, current_date + 365) RETURNING id", [id.one, id.oneBranch])
  ).rows[0].id;
  id.smallBus = (
    await owner.query("INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity, fitness_expires_on, insurance_expires_on, permit_expires_on) VALUES ($1, $2, 'TN01AB9999', 'van', 1, current_date + 365, current_date + 365, current_date + 365) RETURNING id", [id.one, id.oneBranch])
  ).rows[0].id;
  const route = async (code, driver, vehicle) =>
    (await owner.query('INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id, driver_id) VALUES ($1, $2, $3, $3, $4, $5) RETURNING id', [id.one, id.oneBranch, code, vehicle, driver])).rows[0].id;
  id.routeSeven = await route('R-7', driverStaff, id.bus);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  const senders = await import('../dist/notifications/senders.js');
  fcm = app.get(senders.FCM_SENDER);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of [
    ['desk', 'cp-one', 'desk@cp-one.example'],
    ['deskTwo', 'cp-two', 'desk@cp-two.example'],
    ['driver', 'cp-one', 'driver@cp-one.example'],
    ['parent', 'cp-one', 'parent@cp-one.example'],
    ['otherParent', 'cp-one', 'otherparent@cp-one.example'],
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
const row = (list, subjectId, paper) => list.items.find((i) => i.subjectId === subjectId && i.paper === paper);
const upload = (who, paperId, bytes, name) => {
  const form = new FormData();
  form.append('scan', new Blob([bytes]), name);
  return fetch(`${base}/v1/transport/papers/${paperId}/scan`, { method: 'POST', headers: { authorization: `Bearer ${token[who]}` }, body: form });
};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('the register: what exists, and what nobody has recorded, worst first', async () => {
  const r = await call('desk', 'GET', 'papers?pageSize=100');
  assert.equal(r.status, 200, r.text);
  const list = r.body;
  assert.equal(row(list, id.bus, 'fitness').state, 'ok', 'a new bus has its three dates as rows');
  assert.equal(row(list, id.bus, 'puc').state, 'missing');
  assert.equal(row(list, id.bus, 'puc').paperId, null);
  assert.equal(row(list, id.bus, 'road_tax').state, 'missing');
  assert.equal(row(list, id.driverCrew, 'licence').state, 'ok');
  assert.equal(row(list, id.driverCrew, 'police_verification').state, 'missing');
  assert.ok(list.counts.missing >= 4);
  assert.equal(list.items.at(-1).state, 'ok', 'the worst come first, what is fine last');
  const missing = await call('desk', 'GET', 'papers?state=missing&subject=vehicle&q=tn01ab1234');
  assert.deepEqual(missing.body.items.map((i) => i.paper).sort(), ['puc', 'road_tax']);
});

test('renewing keeps the older column true, and the trail keeps what it said', async () => {
  const when = day(400);
  const r = await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'fitness', number: 'FC-77', expiresOn: when });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.expiresOn, when);
  const { rows } = await owner.query("SELECT to_char(fitness_expires_on, 'YYYY-MM-DD') AS d FROM transport_vehicle WHERE id = $1", [id.bus]);
  assert.equal(rows[0].d, when);
  const audit = await owner.query("SELECT before, after FROM audit_event WHERE action = 'transport.paper_renewed' AND entity_id = $1", [r.body.paperId]);
  assert.equal(audit.rowCount, 1);
  assert.ok(audit.rows[0].before.expiresOn);
  assert.equal(audit.rows[0].after.expiresOn, when);

  const first = await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: day(5) });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.state, 'due_soon');
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.paper_recorded' AND entity_id = $1", [first.body.paperId]), 1);

  const licence = await call('desk', 'PUT', 'papers', { subject: 'crew', subjectId: id.driverCrew, paper: 'licence', number: 'TN-9', expiresOn: day(300) });
  assert.equal(licence.status, 200, licence.text);
  const crew = await owner.query("SELECT licence_no, to_char(licence_expires_on, 'YYYY-MM-DD') AS d FROM transport_crew WHERE id = $1", [id.driverCrew]);
  assert.deepEqual(crew.rows[0], { licence_no: 'TN-9', d: day(300) });
});

test('refused: a paper the subject does not carry, a bad date', async () => {
  assert.equal((await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'medical', expiresOn: day(5) })).status, 400);
  assert.equal((await call('desk', 'PUT', 'papers', { subject: 'crew', subjectId: id.driverCrew, paper: 'puc', expiresOn: day(5) })).status, 400);
  assert.equal((await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: 'soon' })).status, 400);
  assert.equal((await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: randomUUID(), paper: 'puc', expiresOn: day(5) })).status, 404);
});

test('a scan goes by its bytes: a PDF is filed and read back, a script labelled a PDF is not', async () => {
  const paper = row((await call('desk', 'GET', 'papers?pageSize=100')).body, id.bus, 'puc');
  const bad = await upload('desk', paper.paperId, Buffer.from('<script>alert(1)</script>'), 'fine.pdf');
  assert.equal(bad.status, 415);
  const good = await upload('desk', paper.paperId, PDF, 'puc.pdf');
  assert.equal(good.status, 204, await good.text());
  const after = row((await call('desk', 'GET', 'papers?pageSize=100')).body, id.bus, 'puc');
  assert.equal(after.hasScan, true);
  const read = await fetch(`${base}/v1/transport/papers/${paper.paperId}/scan`, { headers: { authorization: `Bearer ${token.desk}` } });
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), PDF);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.paper_scan_added' AND entity_id = $1", [paper.paperId]), 1);
  const { rows } = await owner.query('SELECT scan_key FROM transport_paper WHERE id = $1', [paper.paperId]);
  assert.ok(rows[0].scan_key.startsWith(`${id.one}/transport-paper/`), 'under the school’s prefix');
  const stranger = await fetch(`${base}/v1/transport/papers/${paper.paperId}/scan`, { headers: { authorization: `Bearer ${token.deskTwo}` } });
  assert.equal(stranger.status, 404);
});

test('reminders: the desk is told once per mark, and renewing starts over', async () => {
  const notifications = app.get((await import('../dist/notifications/notifications.service.js')).NotificationsService);
  await owner.query("INSERT INTO notification_setting (tenant_id, user_id, quiet_hours) VALUES ($1, $2, false) ON CONFLICT DO NOTHING", [id.one, id.desk]);
  await owner.query("INSERT INTO device_token (tenant_id, user_id, installation_id, token, platform) VALUES ($1, $2, 'install-desk', 'token-desk', 'android')", [id.one, id.desk]);
  fcm.sent.length = 0;
  const paper = row((await call('desk', 'GET', 'papers?pageSize=100')).body, id.bus, 'puc');
  await notifications.transportPapersDue(id.one);
  await notifications.dispatchDue(id.one);
  const told = fcm.sent.filter((m) => m.data.kind === 'paper_due' && m.data.paperId === paper.paperId);
  assert.equal(told.length, 1, 'at 7 days');
  assert.deepEqual(told[0].data, { kind: 'paper_due', paperId: paper.paperId });
  await notifications.transportPapersDue(id.one);
  await notifications.dispatchDue(id.one);
  assert.equal(fcm.sent.filter((m) => m.data.paperId === paper.paperId).length, 1, 'not again for the same mark');
  assert.equal(await count("SELECT count(*) FROM notification WHERE event_kind = 'paper_due' AND user_id = $1", [id.driver]), 0, 'not the crew');

  await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: day(0) });
  await notifications.transportPapersDue(id.one);
  await notifications.dispatchDue(id.one);
  assert.equal(fcm.sent.filter((m) => m.data.paperId === paper.paperId).length, 2, 'on the day');

  await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: day(200) });
  fcm.sent.length = 0;
  await notifications.transportPapersDue(id.one);
  await notifications.dispatchDue(id.one);
  assert.equal(fcm.sent.filter((m) => m.data.paperId === paper.paperId).length, 0, 'renewed and far off');
});

test('an expired fitness or licence warns on the route, and changes nothing else', async () => {
  const route = async () => (await call('desk', 'GET', 'routes')).body.items.find((r) => r.id === id.routeSeven);
  assert.deepEqual((await route()).warnings, []);
  await call('desk', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'fitness', expiresOn: day(-1) });
  await call('desk', 'PUT', 'papers', { subject: 'crew', subjectId: id.driverCrew, paper: 'licence', expiresOn: day(-1) });
  assert.deepEqual((await route()).warnings.sort(), ['fitness_expired', 'licence_expired']);
  const kept = await call('desk', 'PATCH', `routes/${id.routeSeven}`, { vehicleId: id.bus, driverId: id.driverCrew });
  assert.equal(kept.status, 200, 'a warning, not a block');
  assert.deepEqual(kept.body.warnings.sort(), ['fitness_expired', 'licence_expired']);
  const paper = row((await call('desk', 'GET', 'papers?state=expired')).body, id.bus, 'fitness');
  assert.equal(paper.state, 'expired');
});

test('the log: cost per km and the next service, and a reading cannot go backwards', async () => {
  const add = (over) => call('desk', 'POST', `vehicles/${id.bus}/log`, { kind: 'odometer', onDate: day(-10), odometerKm: 1000, ...over });
  assert.equal((await add({})).status, 201);
  const fuel = await add({ kind: 'fuel', onDate: day(-5), odometerKm: 1200, litres: 40.5, costPaise: 400000, note: 'Filled at Koyambedu' });
  assert.equal(fuel.status, 201, fuel.text);
  const service = await add({ kind: 'service', onDate: day(-1), odometerKm: 1500, costPaise: 350000, nextServiceKm: 1400 + 200, nextServiceOn: day(60) });
  assert.equal(service.status, 201, service.text);
  assert.equal(await count("SELECT count(*) FROM audit_event WHERE action = 'transport.vehicle_fuel_logged' AND entity_id = $1", [fuel.body.id]), 1);

  const log = await call('desk', 'GET', `vehicles/${id.bus}/log?from=${day(-30)}&to=${day(0)}`);
  assert.equal(log.status, 200, log.text);
  assert.equal(log.body.total, 3);
  assert.equal(log.body.items[0].kind, 'service', 'newest first');
  assert.equal(log.body.summary.km, 500);
  assert.equal(log.body.summary.litres, 40.5);
  assert.equal(log.body.summary.costPaise, 750000);
  assert.equal(log.body.summary.costPerKmPaise, 1500);
  assert.equal(log.body.summary.lastOdometerKm, 1500);
  assert.equal(log.body.summary.nextServiceKm, 1600);
  assert.equal(log.body.summary.serviceDue, false);

  const narrow = await call('desk', 'GET', `vehicles/${id.bus}/log?from=${day(-3)}&to=${day(0)}`);
  assert.equal(narrow.body.total, 1);
  assert.equal(narrow.body.summary.costPerKmPaise, null, 'one reading has no distance');
  assert.equal(narrow.body.summary.lastOdometerKm, 1500, 'the newest reading, whatever the dates');

  assert.equal((await add({ onDate: day(0), odometerKm: 1400 })).status, 409, 'lower than an earlier reading');
  assert.equal((await add({ onDate: day(-7), odometerKm: 1300 })).status, 409, 'higher than a later reading');
  assert.equal((await add({ onDate: day(3), odometerKm: 1700 })).status, 400, 'a day to come');
  assert.equal((await add({ kind: 'fuel', onDate: day(0), odometerKm: 1600 })).status, 400, 'fuel needs litres');
  assert.equal((await add({ onDate: day(0), odometerKm: 1600, nextServiceKm: 2000 })).status, 400, 'only a service sets the next one');

  const due = await add({ onDate: day(0), odometerKm: 1650 });
  assert.equal(due.status, 201);
  assert.equal((await call('desk', 'GET', `vehicles/${id.bus}/log`)).body.summary.serviceDue, true, 'the reading passed the distance');
});

test('reach: the crew and a parent nowhere, another school zero rows, signed out nothing', async () => {
  assert.equal((await call('driver', 'GET', 'papers')).status, 403);
  assert.equal((await call('driver', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: day(5) })).status, 403);
  assert.equal((await call('driver', 'GET', `vehicles/${id.bus}/log`)).status, 403);
  assert.equal((await call('driver', 'POST', `vehicles/${id.bus}/log`, { kind: 'odometer', onDate: day(0), odometerKm: 9000 })).status, 403);
  assert.equal((await call('parent', 'GET', 'papers')).status, 403);
  assert.equal((await call(null, 'GET', 'papers')).status, 401);

  const theirs = await call('deskTwo', 'GET', 'papers');
  assert.equal(theirs.status, 200, theirs.text);
  assert.equal(theirs.body.total, 0, 'another school reads zero rows');
  assert.equal((await call('deskTwo', 'PUT', 'papers', { subject: 'vehicle', subjectId: id.bus, paper: 'puc', expiresOn: day(5) })).status, 404);
  assert.equal((await call('deskTwo', 'GET', `vehicles/${id.bus}/log`)).status, 404);
});

test('only the desk is offered the reminder', async () => {
  const kinds = async (who) => {
    const r = await fetch(`${base}/v1/me/notification-preferences`, { headers: { authorization: `Bearer ${token[who]}` } });
    return (await r.json()).events.map((e) => e.kind);
  };
  assert.ok((await kinds('desk')).includes('paper_due'));
  assert.ok(!(await kinds('driver')).includes('paper_due'));
  assert.ok(!(await kinds('parent')).includes('paper_due'));
});
