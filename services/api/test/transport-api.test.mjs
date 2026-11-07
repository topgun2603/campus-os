import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Transport over HTTP (S4-TRA-01).
 *
 * Two campuses, Main and East. The coordinator holds transport W at Main with
 * no scope; Suresh drives route R-1 and Farida attends R-2, both holding the
 * transport_crew preset's transport W through a grant scoped own_route; a
 * parent holds transport R scoped own_children and is Aarav's guardian. A
 * rival school proves nothing crosses a tenant.
 *
 * Where a pupil boards, and when, is child-safety data: the tests look for a
 * pupil's name in the answers that must not carry it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_transport_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['coordinator', 'suresh', 'farida', 'parent', 'eastcoord'];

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

  for (const who of PEOPLE) token[who] = await signIn('bus-school', `${who}@bus.example`);
  token.rival = await signIn('bus-rival', 'rival@rival.example');

  await buildRoutes();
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
const events = async (action) =>
  (
    await owner.query('SELECT entity_id, summary FROM audit_event WHERE tenant_id = $1 AND action = $2', [
      id.tenant,
      action,
    ])
  ).rows;

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key}@${domain}`],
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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('bus-school', 'Bus') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'bus.example', PEOPLE));

  const kid = async (no, name, branchId) =>
    (
      await q('INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $4) RETURNING id', [
        id.tenant,
        branchId,
        no,
        name,
      ])
    ).id;
  id.aarav = await kid('ADM-1', 'Aarav Mehta', id.main);
  id.diya = await kid('ADM-2', 'Diya Nair', id.main);
  id.kabir = await kid('ADM-3', 'Kabir Shah', id.main);
  id.zara = await kid('ADM-4', 'Zara Khan', id.main);
  await q("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')", [
    id.tenant,
    id.aarav,
    id.user.parent,
  ]);

  const staff = async (no, name, userId) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, user_id)
         VALUES ($1, $2, $3, $4, '2020-06-01', $5) RETURNING id`,
        [id.tenant, id.main, no, name, userId],
      )
    ).id;
  id.sureshStaff = await staff('EMP-1', 'Suresh Prasad', id.user.suresh);
  id.faridaStaff = await staff('EMP-2', 'Farida Khan', id.user.farida);

  const roles = {
    coordinator: await role(id.tenant, 'transport', { transport: 'W', student_records: 'R' }),
    crew: await role(id.tenant, 'transport_crew', { transport: 'W' }),
    parent: await role(id.tenant, 'parent', { transport: 'R' }),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('coordinator', roles.coordinator, id.main, null);
  await grant('eastcoord', roles.coordinator, id.east, null);
  await grant('suresh', roles.crew, id.main, { own_route: true });
  await grant('farida', roles.crew, id.main, { own_route: true });
  await grant('parent', roles.parent, null, { own_children: true });
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('bus-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { transport: 'W', student_records: 'W' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daysFromToday = (n) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Through the API: two vehicles, a driver and an attendant, R-1 (2 seats) and R-2, one stop each. */
async function buildRoutes() {
  const vehicle = async (registrationNo, capacity, fitnessExpiresOn) => {
    const made = await call('POST', 'transport/vehicles', 'coordinator', {
      body: {
        branchId: id.main,
        registrationNo,
        kind: 'van',
        capacity,
        fitnessExpiresOn,
        permitExpiresOn: daysFromToday(400),
        insuranceExpiresOn: daysFromToday(400),
      },
    });
    assert.equal(made.status, 201, made.text);
    return made.body;
  };
  id.van = await vehicle('KA 01 AB 1234', 2, daysFromToday(400));
  id.oldBus = await vehicle('ka-02-cd-5678', 40, daysFromToday(-1));
  id.car = await vehicle('KA03EF0001', 1, daysFromToday(10));

  const crew = async (staffId, duty, extra = {}) => {
    const made = await call('POST', 'transport/crew', 'coordinator', { body: { staffId, duty, ...extra } });
    assert.equal(made.status, 201, made.text);
    return made.body.id;
  };
  id.driver = await crew(id.sureshStaff, 'driver', { licenceNo: 'KA0120190001234', licenceExpiresOn: daysFromToday(900) });
  id.attendant = await crew(id.faridaStaff, 'attendant');

  const route = async (code, vehicleId, extra) => {
    const made = await call('POST', 'transport/routes', 'coordinator', {
      body: { branchId: id.main, code, name: `Route ${code}`, vehicleId, ...extra },
    });
    assert.equal(made.status, 201, made.text);
    return made.body.id;
  };
  id.r1 = await route('R-1', id.van.id, { driverId: id.driver });
  id.r2 = await route('R-2', id.oldBus.id, { attendantId: id.attendant });

  const stop = async (routeId, name) => {
    const made = await call('POST', `transport/routes/${routeId}/stops`, 'coordinator', {
      body: { seq: 1, name, lat: 12.971599, lng: 77.640862, radiusM: 100, pickupAt: '07:10' },
    });
    assert.equal(made.status, 201, made.text);
    return made.body.id;
  };
  id.s1 = await stop(id.r1, 'Indiranagar gate');
  id.s2 = await stop(id.r2, 'Domlur circle');

  const assign = async (studentId, stopId) => {
    const made = await call('POST', 'transport/assignments', 'coordinator', { body: { studentId, stopId } });
    assert.equal(made.status, 201, made.text);
    return made.body;
  };
  id.aaravOn = await assign(id.aarav, id.s1);
  id.diyaOn = await assign(id.diya, id.s1);
  id.kabirOn = await assign(id.kabir, id.s2);
}

// --------------------------------------------------------------- structure

test('a registration is stored one way, and every write is audited', async () => {
  assert.equal(id.van.registrationNo, 'KA01AB1234');
  assert.equal(id.oldBus.registrationNo, 'KA02CD5678');
  assert.equal((await events('transport.vehicle_added')).length, 3);
  assert.equal((await events('transport.route_added')).length, 2);
  assert.equal((await events('transport.pupil_assigned')).length, 3);
  const again = await call('POST', 'transport/vehicles', 'coordinator', {
    body: {
      branchId: id.main,
      registrationNo: 'KA01-AB-1234',
      kind: 'bus',
      capacity: 30,
      fitnessExpiresOn: daysFromToday(30),
      permitExpiresOn: daysFromToday(30),
      insuranceExpiresOn: daysFromToday(30),
    },
  });
  assert.equal(again.status, 409, again.text);
});

test('an expired fitness date is flagged on the vehicle and on the route it runs', async () => {
  const { status, body } = await call('GET', 'transport/vehicles', 'coordinator');
  assert.equal(status, 200);
  const old = body.items.find((v) => v.id === id.oldBus.id);
  assert.deepEqual(old.flags, ['fitness_expired']);
  assert.equal(old.papers.find((p) => p.paper === 'fitness').state, 'expired');
  assert.deepEqual(body.items.find((v) => v.id === id.van.id).flags, []);
  assert.deepEqual(body.items.find((v) => v.id === id.car.id).flags, ['fitness_due_soon']);

  const routes = await call('GET', 'transport/routes', 'coordinator');
  assert.deepEqual(routes.body.items.find((r) => r.id === id.r2).vehicle.flags, ['fitness_expired']);
});

test('a driver without a licence is refused', async () => {
  const { status } = await call('POST', 'transport/crew', 'coordinator', {
    body: { staffId: id.faridaStaff, duty: 'driver' },
  });
  assert.equal(status, 400);
});

test('vehicle capacity exceeded: a third pupil on a two-seat van is refused, and nothing is written', async () => {
  const before = (await events('transport.pupil_assigned')).length;
  const full = await call('POST', 'transport/assignments', 'coordinator', { body: { studentId: id.zara, stopId: id.s1 } });
  assert.equal(full.status, 409, full.text);
  assert.match(full.body.message, /seats/);
  assert.equal((await events('transport.pupil_assigned')).length, before);
  // Nor can the route be moved to a one-seat car with two riders.
  const smaller = await call('PATCH', `transport/routes/${id.r1}`, 'coordinator', { body: { vehicleId: id.car.id } });
  assert.equal(smaller.status, 409, smaller.text);
});

test('the route list names nobody', async () => {
  const { status, body, text } = await call('GET', 'transport/routes', 'coordinator');
  assert.equal(status, 200);
  assert.equal(body.items.find((r) => r.id === id.r1).riders, 2);
  assert.doesNotMatch(text, /Aarav|Diya|Kabir/);
});

// ----------------------------------------------------------- the crew

test('a driver reads their own route’s manifest, today', async () => {
  const { status, body } = await call('GET', `transport/routes/${id.r1}/manifest`, 'suresh');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.serviceDate, today());
  const names = body.stops.flatMap((s) => s.pupils.map((p) => p.name)).sort();
  assert.deepEqual(names, ['Aarav Mehta', 'Diya Nair']);

  const mine = await call('GET', 'transport/routes', 'suresh');
  assert.deepEqual(
    mine.body.items.map((r) => r.code),
    ['R-1'],
    'a driver finds only the route they crew',
  );
});

test('a driver reading another route is refused, and so is reading one pupil', async () => {
  const other = await call('GET', `transport/routes/${id.r2}/manifest`, 'suresh');
  assert.equal(other.status, 403, other.text);
  assert.doesNotMatch(other.text, /Kabir/);
  const pupil = await call('GET', `transport/students/${id.aarav}`, 'suresh');
  assert.equal(pupil.status, 403, pupil.text);
  // Building routes needs the campus whole, which own_route never reaches.
  const build = await call('POST', `transport/routes/${id.r1}/stops`, 'suresh', {
    body: { seq: 2, name: 'Sneaky', lat: 12.9, lng: 77.6 },
  });
  assert.equal(build.status, 403, build.text);
});

test('a driver taken off the route loses its manifest the same day', async () => {
  const off = await call('PATCH', `transport/routes/${id.r1}`, 'coordinator', { body: { driverId: null } });
  assert.equal(off.status, 200, off.text);
  assert.equal((await call('GET', `transport/routes/${id.r1}/manifest`, 'suresh')).status, 403);
  const back = await call('PATCH', `transport/routes/${id.r1}`, 'coordinator', { body: { driverId: id.driver } });
  assert.equal(back.status, 200, back.text);
});

// ------------------------------------------------------------ boardings

const tap = (who, extra = {}) =>
  call('POST', 'transport/boardings', who, {
    body: {
      idempotencyKey: 'dev-1:0001',
      routeId: id.r1,
      stopId: id.s1,
      studentId: id.aarav,
      kind: 'board',
      occurredAt: new Date(Date.now() - 60_000).toISOString(),
      lat: 12.9717,
      lng: 77.6409,
      ...extra,
    },
  });

test('a duplicate boarding replay is one event', async () => {
  const first = await tap('suresh');
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.replayed, false);
  assert.equal(first.body.insideGeofence, true);

  const again = await tap('suresh');
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.id, first.body.id);

  const { n } = await q("SELECT count(*)::int AS n FROM transport_boarding WHERE idempotency_key = 'dev-1:0001'");
  assert.equal(n, 1);
  assert.equal((await events('transport.pupil_boarded')).length, 1, 'one audit event, not two');

  // The same key for a different tap is not a replay.
  const clash = await tap('suresh', { studentId: id.diya });
  assert.equal(clash.status, 409, clash.text);
});

test('a boarding on another crew’s route, or for a pupil not on the route, is refused', async () => {
  const elsewhere = await tap('suresh', { idempotencyKey: 'dev-1:0002', routeId: id.r2, stopId: id.s2, studentId: id.kabir });
  assert.equal(elsewhere.status, 403, elsewhere.text);
  const stranger = await tap('suresh', { idempotencyKey: 'dev-1:0003', studentId: id.zara });
  assert.equal(stranger.status, 409, stranger.text);
  const future = await tap('suresh', {
    idempotencyKey: 'dev-1:0004',
    occurredAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  assert.equal(future.status, 400, future.text);
});

// ------------------------------------------------------------ the family

test('a parent reads their own child’s stop and today’s boardings', async () => {
  const { status, body } = await call('GET', `transport/students/${id.aarav}`, 'parent');
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.assignment.routeCode, 'R-1');
  assert.equal(body.stop.name, 'Indiranagar gate');
  assert.equal(body.today.length, 1);
  assert.equal(body.today[0].kind, 'board');
});

test('a parent reading another child is refused, and reads no manifest', async () => {
  const other = await call('GET', `transport/students/${id.diya}`, 'parent');
  assert.equal(other.status, 403, other.text);
  assert.doesNotMatch(other.text, /Diya|Indiranagar/);
  const manifest = await call('GET', `transport/routes/${id.r1}/manifest`, 'parent');
  assert.equal(manifest.status, 403, manifest.text);
  const routes = await call('GET', 'transport/routes', 'parent');
  assert.equal(routes.status, 200);
  assert.deepEqual(routes.body.items, [], 'a guardian reaches no campus');
});

// ----------------------------------------------------- campuses and schools

test('a coordinator at another campus reaches nothing at this one', async () => {
  const manifest = await call('GET', `transport/routes/${id.r1}/manifest`, 'eastcoord');
  assert.equal(manifest.status, 403);
  const routes = await call('GET', 'transport/routes', 'eastcoord');
  assert.deepEqual(routes.body.items, []);
  const pupil = await call('GET', `transport/students/${id.aarav}`, 'eastcoord');
  assert.equal(pupil.status, 403);
});

test('another tenant is invisible', async () => {
  const routes = await call('GET', 'transport/routes', 'rival');
  assert.equal(routes.status, 200);
  assert.deepEqual(routes.body.items, []);
  const vehicles = await call('GET', 'transport/vehicles', 'rival');
  assert.deepEqual(vehicles.body.items, []);
  const manifest = await call('GET', `transport/routes/${id.r1}/manifest`, 'rival');
  assert.equal(manifest.status, 403);
  const pupil = await call('GET', `transport/students/${id.aarav}`, 'rival');
  assert.equal(pupil.status, 403);
  const tapIn = await call('POST', 'transport/boardings', 'rival', {
    body: {
      idempotencyKey: 'rival-1',
      routeId: id.r1,
      stopId: id.s1,
      studentId: id.aarav,
      kind: 'board',
      occurredAt: new Date().toISOString(),
    },
  });
  assert.equal(tapIn.status, 403, tapIn.text);
  assert.doesNotMatch(`${routes.text}${manifest.text}${pupil.text}`, /Aarav|R-1/);
});

test('taking a pupil off a route frees the seat, once', async () => {
  const ended = await call('POST', `transport/assignments/${id.diyaOn.id}/end`, 'coordinator');
  assert.equal(ended.status, 201, ended.text);
  const twice = await call('POST', `transport/assignments/${id.diyaOn.id}/end`, 'coordinator');
  assert.equal(twice.status, 409);
});

// ------------------------------------------------------------- crew search

test('the transport manager searches crew, and the answer carries no HR field', async () => {
  const all = await call('GET', 'transport/crew', 'coordinator');
  assert.equal(all.status, 200, all.text);
  assert.deepEqual(
    all.body.items.map((c) => [c.name, c.duty]),
    [
      ['Farida Khan', 'attendant'],
      ['Suresh Prasad', 'driver'],
    ],
  );
  const suresh = all.body.items.find((c) => c.name === 'Suresh Prasad');
  assert.equal(suresh.id, id.driver, 'the id is the crew id a route names');
  assert.equal(suresh.branchId, id.main);
  assert.equal(suresh.branchName, 'Main');
  assert.equal(suresh.licenceExpiresOn, daysFromToday(900));
  assert.equal(all.body.items.find((c) => c.name === 'Farida Khan').licenceExpiresOn, null);

  // Exactly these keys: no staff id, employee number, licence number, pay or joining date.
  for (const item of all.body.items) {
    assert.deepEqual(Object.keys(item).sort(), ['branchId', 'branchName', 'duty', 'id', 'licenceExpiresOn', 'name']);
  }
  assert.doesNotMatch(all.text, /EMP-|KA0120190001234|joined|salary|staffId|licenceNo/i);

  const byName = await call('GET', 'transport/crew', 'coordinator', { query: { query: 'SURESH' } });
  assert.deepEqual(byName.body.items.map((c) => c.id), [id.driver]);
  const attendants = await call('GET', 'transport/crew', 'coordinator', { query: { duty: 'attendant' } });
  assert.deepEqual(attendants.body.items.map((c) => c.id), [id.attendant]);
  const percent = await call('GET', 'transport/crew', 'coordinator', { query: { query: '%' } });
  assert.deepEqual(percent.body.items, [], 'a wildcard is text, not a pattern');
});

test('crew search is refused without transport W, and a crew member’s own-route grant finds nobody', async () => {
  const anon = await call('GET', 'transport/crew', null);
  assert.equal(anon.status, 401);
  const parent = await call('GET', 'transport/crew', 'parent'); // transport R only
  assert.equal(parent.status, 403, parent.text);
  const driver = await call('GET', 'transport/crew', 'suresh'); // W, but reaches no campus
  assert.equal(driver.status, 200);
  assert.deepEqual(driver.body.items, []);
});

test('crew search reaches only the caller’s campus', async () => {
  const eastStaff = await q(
    `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
     VALUES ($1, $2, 'EMP-9', 'Esther East', '2021-01-01') RETURNING id`,
    [id.tenant, id.east],
  );
  await q(`INSERT INTO transport_crew (tenant_id, branch_id, staff_id, duty) VALUES ($1, $2, $3, 'attendant')`, [
    id.tenant,
    id.east,
    eastStaff.id,
  ]);
  const east = await call('GET', 'transport/crew', 'eastcoord');
  assert.deepEqual(east.body.items.map((c) => c.name), ['Esther East']);
  const main = await call('GET', 'transport/crew', 'coordinator');
  assert.ok(!main.body.items.some((c) => c.name === 'Esther East'));
  const asked = await call('GET', 'transport/crew', 'coordinator', { query: { branchId: id.east } });
  assert.deepEqual(asked.body.items, [], 'naming a campus they do not reach narrows to nothing');
});

test('crew search in another tenant returns zero rows', async () => {
  const rival = await call('GET', 'transport/crew', 'rival');
  assert.equal(rival.status, 200);
  assert.deepEqual(rival.body.items, []);
  const named = await call('GET', 'transport/crew', 'rival', { query: { query: 'Suresh' } });
  assert.deepEqual(named.body.items, []);
  assert.doesNotMatch(`${rival.text}${named.text}`, /Suresh|Farida/);
});

// ------------------------------------------------- trips and live (S4-TRA-02)

const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const trip = {};

const startTrip = (who, extra = {}) =>
  call('POST', 'transport/trips', who, {
    body: { idempotencyKey: 'dev-1:trip:am', routeId: id.r1, direction: 'to_school', startedAt: minutesAgo(5), ...extra },
  });
const fix = (minutes, lat = 12.97) => ({ recordedAt: minutesAgo(minutes), lat, lng: 77.64, speedKmh: 30 });
const postFixes = (who, fixes, tripId = trip.id) =>
  call('POST', `transport/trips/${tripId}/positions`, who, { body: { fixes } });

/** A server-sent event stream, read one event at a time. Pings are skipped. */
async function openStream(path, who) {
  const abort = new AbortController();
  const response = await fetch(`${base}/v1/${path}`, {
    headers: { authorization: `Bearer ${token[who]}` },
    signal: abort.signal,
  });
  if (response.status !== 200) return { status: response.status, text: await response.text() };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async () => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end >= 0) {
        const chunk = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (chunk.startsWith(':')) continue;
        const data = /^data: (.*)$/m.exec(chunk)?.[1] ?? 'null';
        return { event: /^event: (.*)$/m.exec(chunk)?.[1], data: JSON.parse(data) };
      }
      const { value, done } = await reader.read();
      if (done) return null;
      buffer += decoder.decode(value, { stream: true });
    }
  };
  return { status: 200, contentType: response.headers.get('content-type'), next, close: () => abort.abort() };
}

test('a trip starts once: a replayed Start is the same trip, and a second trip on the route is refused', async () => {
  const first = await startTrip('suresh');
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.replayed, false);
  assert.equal(first.body.routeCode, 'R-1');
  assert.equal(first.body.endedAt, null);
  trip.id = first.body.id;

  const again = await startTrip('suresh');
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.id, trip.id);
  assert.equal((await events('transport.trip_started')).length, 1, 'one audit event, not two');

  const second = await startTrip('suresh', { idempotencyKey: 'dev-1:trip:am-2' });
  assert.equal(second.status, 409, second.text);
  const clash = await startTrip('suresh', { direction: 'from_school' });
  assert.equal(clash.status, 409, 'the same key for another trip is not a replay');
});

test('a crew member of another route, a coordinator elsewhere or another school cannot start this route', async () => {
  for (const who of ['farida', 'eastcoord', 'parent', 'rival']) {
    const refused = await startTrip(who, { idempotencyKey: `x-${who}` });
    assert.equal(refused.status, 403, `${who}: ${refused.text}`);
  }
});

test('fixes are kept once, a replayed queue adds nothing, and a fix from before Start is dropped', async () => {
  const batch = [fix(4, 12.9701), fix(3, 12.9702), fix(3, 12.9702), fix(10, 12.95)];
  const first = await postFixes('suresh', batch);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual(first.body, { accepted: 2, duplicates: 1, outside: 1 });

  const replay = await postFixes('suresh', batch.slice(0, 2));
  assert.deepEqual(replay.body, { accepted: 0, duplicates: 2, outside: 0 });

  const { n } = await q('SELECT count(*)::int AS n FROM transport_position WHERE trip_id = $1', [trip.id]);
  assert.equal(n, 2);
  const { audited } = await q(
    "SELECT count(*)::int AS audited FROM audit_event WHERE tenant_id = $1 AND entity_type = 'transport_position'",
    [id.tenant],
  );
  assert.equal(audited, 0, 'fixes are telemetry: no audit row each (ADR-0028)');
  const { label } = await q('SELECT sent_by_label AS label FROM transport_position WHERE trip_id = $1 LIMIT 1', [trip.id]);
  assert.ok(label, 'each fix keeps whose session sent it');

  assert.equal((await postFixes('suresh', [])).status, 400);
  assert.equal((await postFixes('suresh', [fix(2, 95)])).status, 400);
});

test('only the trip’s own crew, or its campus, may post fixes', async () => {
  for (const who of ['farida', 'eastcoord', 'parent', 'rival']) {
    const refused = await postFixes(who, [fix(2, 12.99)]);
    assert.equal(refused.status, 403, `${who}: ${refused.text}`);
  }
  const { n } = await q('SELECT count(*)::int AS n FROM transport_position WHERE lat = 12.99');
  assert.equal(n, 0);
});

test('the office, the driver and the child’s parent see where the bus is', async () => {
  for (const [who, path] of [
    ['coordinator', `transport/routes/${id.r1}/live`],
    ['suresh', `transport/routes/${id.r1}/live`],
    ['parent', `transport/students/${id.aarav}/live`],
  ]) {
    const live = await call('GET', path, who);
    assert.equal(live.status, 200, `${who}: ${live.text}`);
    assert.equal(live.body.routeId, id.r1);
    assert.equal(live.body.trip.id, trip.id);
    assert.equal(live.body.position.lat, 12.9702, `${who} sees the newest fix`);
    assert.equal(live.body.position.stale, true, 'the newest fix is three minutes old: maybe out of signal');
  }
});

test('a parent sees no other child’s bus; other crews, campuses and schools see none', async () => {
  const otherChild = await call('GET', `transport/students/${id.diya}/live`, 'parent');
  assert.equal(otherChild.status, 403, otherChild.text);
  for (const who of ['parent', 'farida', 'eastcoord', 'rival']) {
    const refused = await call('GET', `transport/routes/${id.r1}/live`, who);
    assert.equal(refused.status, 403, `${who}: ${refused.text}`);
    assert.doesNotMatch(refused.text, /12\.97|R-1/);
  }
  const rivalPupil = await call('GET', `transport/students/${id.aarav}/live`, 'rival');
  assert.equal(rivalPupil.status, 403, rivalPupil.text);
  const kabir = await call('GET', `transport/students/${id.kabir}/live`, 'coordinator');
  assert.equal(kabir.status, 200, kabir.text);
  assert.equal(kabir.body.trip, null, 'R-2 has no trip running');
  assert.equal(kabir.body.position, null);
});

test('the parent’s stream sends the live view, then each new fix; a refusal is a plain 403', async () => {
  const refused = await openStream(`transport/students/${id.diya}/live/stream`, 'parent');
  assert.equal(refused.status, 403, refused.text);

  const stream = await openStream(`transport/students/${id.aarav}/live/stream`, 'parent');
  assert.equal(stream.status, 200);
  assert.match(stream.contentType, /text\/event-stream/);
  try {
    const first = await stream.next();
    assert.equal(first.event, 'live');
    assert.equal(first.data.position.lat, 12.9702);

    const moved = await postFixes('suresh', [fix(1, 12.9705)]);
    assert.equal(moved.body.accepted, 1, moved.text);
    const second = await stream.next();
    assert.equal(second.data.trip.id, trip.id);
    assert.equal(second.data.position.lat, 12.9705);
    assert.equal(second.data.position.stale, false, 'a fix a minute old is live');

    // A queue drained late does not drag the bus back on the map.
    await postFixes('suresh', [fix(2.5, 12.9)]);
    const live = await call('GET', `transport/routes/${id.r1}/live`, 'coordinator');
    assert.equal(live.body.position.lat, 12.9705);
  } finally {
    stream.close();
  }
});

test('ending a trip takes the bus off the map, once, and the End is audited with its count', async () => {
  const end = (who, endedAt = new Date().toISOString()) =>
    call('POST', `transport/trips/${trip.id}/end`, who, { body: { endedAt } });
  assert.equal((await end('farida')).status, 403);
  assert.equal((await end('suresh', minutesAgo(60))).status, 400, 'an end before the start');

  const ended = await end('suresh');
  assert.equal(ended.status, 201, ended.text);
  assert.equal(ended.body.replayed, false);
  assert.ok(ended.body.endedAt);
  assert.equal((await end('suresh')).body.replayed, true);

  const audit = await events('transport.trip_ended');
  assert.equal(audit.length, 1);
  assert.match(audit[0].summary, /4 positions/);

  const live = await call('GET', `transport/students/${id.aarav}/live`, 'parent');
  assert.equal(live.body.trip, null);
  assert.equal(live.body.position, null, 'no trip, no position - not the last one');

  // A queue arriving after End: a fix taken during the trip is kept, one from after it is dropped.
  const after = { ...fix(0, 12.98), recordedAt: new Date(Date.now() + 5 * 60_000).toISOString() };
  const late = await postFixes('suresh', [fix(0.5, 12.971), after]);
  assert.deepEqual(late.body, { accepted: 1, duplicates: 0, outside: 1 });
  assert.equal((await call('GET', `transport/routes/${id.r1}/live`, 'coordinator')).body.position, null);

  const next = await startTrip('suresh', {
    idempotencyKey: 'dev-1:trip:pm',
    direction: 'from_school',
    startedAt: new Date().toISOString(),
  });
  assert.equal(next.status, 201, 'the route is free for its next trip');
  await call('POST', `transport/trips/${next.body.id}/end`, 'suresh', { body: { endedAt: new Date().toISOString() } });
});

test('the database refuses a fix outside its trip, a changed trip, and deleting young history', async () => {
  const outside = owner.query(
    `INSERT INTO transport_position (tenant_id, branch_id, route_id, trip_id, recorded_at, lat, lng, sent_by_label)
     VALUES ($1, $2, $3, $4, now() - interval '3 hours', 12.9, 77.6, 'test')`,
    [id.tenant, id.main, id.r1, trip.id],
  );
  await assert.rejects(outside, /only while its trip runs/);
  await assert.rejects(owner.query('DELETE FROM transport_position WHERE trip_id = $1', [trip.id]), /kept for/);
  await assert.rejects(owner.query('DELETE FROM transport_trip WHERE id = $1', [trip.id]), /kept for/);
  await assert.rejects(
    owner.query("UPDATE transport_trip SET direction = 'from_school' WHERE id = $1", [trip.id]),
    /cannot change/,
  );
  const purged = await q('SELECT positions, trips FROM transport_purge_expired()');
  assert.deepEqual([Number(purged.positions), Number(purged.trips)], [0, 0]);
});
