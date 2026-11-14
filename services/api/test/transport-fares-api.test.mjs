import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Transport fares (S4-API-103, migration 0299). One route with a near stop
 * that pays the route price and a far stop that pays its own; children with a
 * seat for the whole year, one who left the bus in October, one who joined in
 * November, and one with no seat at all. fareFor() is what the issue run
 * charges, so it is read straight against the database here.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const YEAR = '2026-27';

const dbName = `campus_os_fares_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let fareFor;
let DatabaseServiceClass;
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

  await buildSchool();
  ({ fareFor } = await import('../dist/transport/fares.js'));

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['manager', 'viewer', 'south']) token[who] = await signIn(`${who}@fares.example`, 'fares-school');
  token.rival = await signIn('rival@fares.example', 'fares-rival');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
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
const put = (p, w, b) => call('PUT', p, w, b);
const get = (p, w) => call('GET', p, w);

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  DatabaseServiceClass = DatabaseService;
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;

  const login = async (tenant, who, level, branchId = null) => {
    const user = await one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@fares.example`],
    );
    await auth.setPassword(tenant, user, PASSWORD);
    const role = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who]);
    for (const module of ['transport', 'student_records']) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenant, role, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)', [tenant, user, role, branchId]);
  };

  id.tenant = await one("INSERT INTO tenant (slug, name) VALUES ('fares-school', 'Fares') RETURNING id");
  id.main = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant]);
  id.southBranch = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'SOUTH', 'South') RETURNING id", [id.tenant]);
  await login(id.tenant, 'manager', 'W');
  await login(id.tenant, 'viewer', 'R');
  await login(id.tenant, 'south', 'W', id.southBranch);

  id.route = await one("INSERT INTO transport_route (tenant_id, branch_id, code, name) VALUES ($1, $2, 'R1', 'Route 1') RETURNING id", [id.tenant, id.main]);
  id.other = await one("INSERT INTO transport_route (tenant_id, branch_id, code, name) VALUES ($1, $2, 'R2', 'Route 2') RETURNING id", [id.tenant, id.main]);
  const stop = (route, seq, name) =>
    one('INSERT INTO transport_stop (tenant_id, branch_id, route_id, seq, name, lat, lng) VALUES ($1, $2, $3, $4, $5, 10.77, 79.63) RETURNING id', [id.tenant, id.main, route, seq, name]);
  id.near = await stop(id.route, 1, 'Near');
  id.far = await stop(id.route, 2, 'Far village');
  id.otherStop = await stop(id.other, 1, 'Elsewhere');

  const pupil = (no) => one('INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $3) RETURNING id', [id.tenant, id.main, no]);
  const seat = (student, stopId, from, to = null) =>
    owner.query(
      `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, ends_on, assigned_by_label, ended_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'test', $8)`,
      [id.tenant, id.main, student, id.route, stopId, from, to, to ? 'test' : null],
    );
  id.nearAll = await pupil('NEAR-ALL');
  await seat(id.nearAll, id.near, '2026-04-01');
  id.farAll = await pupil('FAR-ALL');
  await seat(id.farAll, id.far, '2026-04-01');
  id.leftOct = await pupil('LEFT-OCT');
  await seat(id.leftOct, id.near, '2026-04-01', '2026-10-31');
  id.joinedNov = await pupil('JOINED-NOV');
  await seat(id.joinedNov, id.far, '2026-11-15');
  id.walker = await pupil('WALKS');

  id.head = await one("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'transport', 'Transport') RETURNING id", [id.tenant]);

  id.rivalTenant = await one("INSERT INTO tenant (slug, name) VALUES ('fares-rival', 'Rival') RETURNING id");
  const rb = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.rivalTenant]);
  await login(id.rivalTenant, 'rival', 'W');
  id.rivalRoute = await one("INSERT INTO transport_route (tenant_id, branch_id, code, name) VALUES ($1, $2, 'X', 'Theirs') RETURNING id", [id.rivalTenant, rb]);
  id.rivalHead = await one("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'transport', 'Transport') RETURNING id", [id.rivalTenant]);
}

const TERMS = ['2026-06-10', '2026-10-10', '2027-01-10'];
const grid = () => ({
  academicYear: YEAR,
  feeHeadId: id.head,
  route: TERMS.map((dueOn, i) => ({ instalmentNo: i + 1, amountPaise: 400_000, dueOn })),
  stops: [{ stopId: id.far, lines: TERMS.map((dueOn, i) => ({ instalmentNo: i + 1, amountPaise: 600_000, dueOn })) }],
});

/** fareFor as the issue run calls it, inside the school's tenant. */
async function charged(instalmentNo) {
  const db = new DatabaseServiceClass();
  const fares = await db.withTenant(id.tenant, (client) =>
    fareFor(client, [id.nearAll, id.farAll, id.leftOct, id.joinedNov, id.walker], YEAR, instalmentNo),
  );
  return Object.fromEntries([...fares].map(([k, v]) => [k, v.amountPaise]));
}

test('a route’s fares are set as one grid, read back with every stop, and audited', async () => {
  const set = await put(`transport/routes/${id.route}/fares`, 'manager', grid());
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.feeHeadId, id.head);
  assert.deepEqual(set.body.route.map((l) => l.amount), ['₹4,000', '₹4,000', '₹4,000']);
  assert.deepEqual(set.body.stops.map((s) => [s.stopName, s.lines.length]), [['Near', 0], ['Far village', 3]]);
  const read = await get(`transport/routes/${id.route}/fares?academicYear=${YEAR}`, 'viewer');
  assert.equal(read.status, 200);
  assert.deepEqual(read.body, set.body);
  const { rows } = await owner.query("SELECT after FROM audit_event WHERE action = 'transport.fares_set' AND entity_id = $1", [id.route]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].after.totalPaise, 3 * 400_000 + 3 * 600_000);
});

test('a child pays their stop’s fare if it has one, else the route’s, and only with a seat on the due date', async () => {
  // June: everyone seated in June; the far stop costs more; the November joiner and the walker pay nothing.
  assert.deepEqual(await charged(1), { [id.nearAll]: 400_000, [id.farAll]: 600_000, [id.leftOct]: 400_000 });
  // January: the child who left in October is not billed; the November joiner is.
  assert.deepEqual(await charged(3), { [id.nearAll]: 400_000, [id.farAll]: 600_000, [id.joinedNov]: 600_000 });
});

test('setting again replaces the grid: a stop left out pays the route’s fare', async () => {
  const flat = { ...grid(), stops: [] };
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'manager', flat)).status, 200);
  assert.deepEqual(await charged(1), { [id.nearAll]: 400_000, [id.farAll]: 400_000, [id.leftOct]: 400_000 });
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'manager', grid())).status, 200);
});

test('a stop of another route, an instalment twice, or another school’s fee head is refused, and nothing changes', async () => {
  const wrongStop = { ...grid(), stops: [{ stopId: id.otherStop, lines: [{ instalmentNo: 1, amountPaise: 1, dueOn: TERMS[0] }] }] };
  const r1 = await put(`transport/routes/${id.route}/fares`, 'manager', wrongStop);
  assert.equal(r1.status, 422, JSON.stringify(r1.body));
  assert.match(r1.body.message, /stop of this route/);
  const twice = { ...grid(), route: [...grid().route, { instalmentNo: 1, amountPaise: 1, dueOn: TERMS[0] }] };
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'manager', twice)).status, 422);
  const theirHead = { ...grid(), feeHeadId: id.rivalHead };
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'manager', theirHead)).status, 422);
  assert.equal((await charged(1))[id.farAll], 600_000, 'the grid set before is still there');
});

test('setting fares needs transport Write at the route’s campus; reading needs Read', async () => {
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'viewer', grid())).status, 403);
  assert.equal((await put(`transport/routes/${id.route}/fares`, 'south', grid())).status, 403);
  assert.equal((await get(`transport/routes/${id.route}/fares?academicYear=${YEAR}`, null)).status, 401);
  assert.equal((await get(`transport/routes/not-a-uuid/fares?academicYear=${YEAR}`, 'viewer')).status, 400);
});

test("another school's route is not found either way, and its fares are untouched", async () => {
  assert.equal((await put(`transport/routes/${id.rivalRoute}/fares`, 'manager', grid())).status, 404);
  assert.equal((await get(`transport/routes/${id.route}/fares?academicYear=${YEAR}`, 'rival')).status, 404);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM transport_fare WHERE route_id = $1', [id.rivalRoute]);
  assert.equal(rows[0].n, 0);
});

test('fares whose audit write fails are not set', async () => {
  await owner.query(`CREATE FUNCTION refuse_fare_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'transport.fares_set' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_fare_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_fare_audit()');
  try {
    assert.equal((await put(`transport/routes/${id.route}/fares`, 'manager', { ...grid(), stops: [] })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_fare_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_fare_audit()');
  }
  assert.equal((await charged(1))[id.farAll], 600_000);
});
