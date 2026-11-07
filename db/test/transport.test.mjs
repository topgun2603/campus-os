import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Transport's schema (0148, 0149), tested through ai_school_app - the role the
 * API uses, which owns nothing and bypasses nothing. S4-TRA-01.
 *
 * What the database refuses on its own, whatever a service forgets: another
 * school's routes, a pupil past the bus's last seat, a replayed tap twice, a
 * boarding rewritten, location history deleted before its 90 days are up.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';
const dbName = `ai_school_tra_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

let owner;
let app;
const A = {};
const B = {};

const one = (client, sql, params) => client.query(sql, params).then((r) => r.rows[0]);

/** One school with a campus, a 2-seat van on route R-1, two stops and three pupils. */
async function school(t, slug) {
  t.id = (await one(owner, 'INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])).id;
  t.branch = (
    await one(owner, "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [t.id])
  ).id;
  t.van = (
    await one(
      owner,
      `INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity,
                                      fitness_expires_on, permit_expires_on, insurance_expires_on)
       VALUES ($1, $2, $3, 'van', 2, '2030-01-01', '2030-01-01', '2030-01-01') RETURNING id`,
      [t.id, t.branch, `KA01${slug.length}VAN`],
    )
  ).id;
  t.car = (
    await one(
      owner,
      `INSERT INTO transport_vehicle (tenant_id, branch_id, registration_no, kind, capacity,
                                      fitness_expires_on, permit_expires_on, insurance_expires_on)
       VALUES ($1, $2, $3, 'car', 1, '2030-01-01', '2030-01-01', '2030-01-01') RETURNING id`,
      [t.id, t.branch, `KA01${slug.length}CAR`],
    )
  ).id;
  t.route = (
    await one(
      owner,
      "INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id) VALUES ($1, $2, 'R-1', 'Loop', $3) RETURNING id",
      [t.id, t.branch, t.van],
    )
  ).id;
  t.stop = (
    await one(
      owner,
      `INSERT INTO transport_stop (tenant_id, branch_id, route_id, seq, name, lat, lng, radius_m)
       VALUES ($1, $2, $3, 1, 'Gate', 12.971599, 77.640862, 100) RETURNING id`,
      [t.id, t.branch, t.route],
    )
  ).id;
  t.kids = [];
  for (const n of [1, 2, 3]) {
    t.kids.push(
      (
        await one(
          owner,
          'INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, $3, $3) RETURNING id',
          [t.id, t.branch, `ADM-${n}`],
        )
      ).id,
    );
  }
}

async function asTenant(t, fn) {
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [t.id]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

/** A statement that must fail, inside its own savepoint so the transaction lives on. */
async function refused(sql, params, pattern) {
  await app.query('SAVEPOINT s');
  try {
    await app.query(sql, params);
    assert.fail(`expected refusal: ${sql}`);
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    if (pattern) assert.match(`${error.message} ${error.constraint ?? ''}`, pattern);
  } finally {
    await app.query('ROLLBACK TO SAVEPOINT s');
  }
}

const assign = (t, kid) =>
  app.query(
    `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
     VALUES ($1, $2, $3, $4, $5, current_date, 'test')`,
    [t.id, t.branch, kid, t.route, t.stop],
  );

const board = (t, kid, key, extra = {}) =>
  app.query(
    `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                     service_date, idempotency_key, device_lat, device_lng, recorded_by_label)
     VALUES ($1, $2, $3, $4, $5, 'board', coalesce($7::timestamptz, now()), current_date, $6, $8, $9, 'test')
     RETURNING id, to_char(service_date, 'YYYY-MM-DD') AS service_date, inside_geofence`,
    [t.id, t.branch, t.route, t.stop, kid, key, extra.at ?? null, extra.lat ?? null, extra.lng ?? null],
  );

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const ownerUrl = new URL(ADMIN);
  ownerUrl.pathname = `/${dbName}`;
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  const appUrl = new URL(ownerUrl.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  await school(A, 'tra-alpha');
  await school(B, 'tra-beta');
});

test.after(async () => {
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const TABLES = [
  'transport_vehicle',
  'transport_crew',
  'transport_route',
  'transport_stop',
  'transport_assignment',
  'transport_boarding',
];

test('every transport table carries tenant and campus, and forces row level security', async () => {
  for (const table of TABLES) {
    const { rows } = await owner.query(
      `SELECT c.relrowsecurity, c.relforcerowsecurity,
              (SELECT array_agg(attname::text) FROM pg_attribute
                WHERE attrelid = c.oid AND attname IN ('tenant_id', 'branch_id') AND NOT attisdropped) AS cols
         FROM pg_class c WHERE c.relname = $1`,
      [table],
    );
    assert.equal(rows[0].relrowsecurity, true, `${table} has no RLS`);
    assert.equal(rows[0].relforcerowsecurity, true, `${table} does not force RLS`);
    assert.deepEqual([...rows[0].cols].sort(), ['branch_id', 'tenant_id'], table);
  }
});

test('another school is invisible: zero rows from every transport table, even by id', async () => {
  await asTenant(A, async () => {
    await assign(A, A.kids[0]);
    await board(A, A.kids[0], 'cross-a');
  });
  await owner.query(
    `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
     VALUES ($1, $2, $3, $4, $5, current_date, 'owner')`,
    [B.id, B.branch, B.kids[0], B.route, B.stop],
  );
  await asTenant(A, async () => {
    for (const table of TABLES) {
      const { rows } = await app.query(`SELECT * FROM ${table} WHERE tenant_id = $1`, [B.id]);
      assert.equal(rows.length, 0, `${table} leaked another school`);
    }
    assert.equal((await app.query('SELECT 1 FROM transport_route WHERE id = $1', [B.route])).rowCount, 0);
    // Nor can a row be written into it.
    await refused(
      `INSERT INTO transport_route (tenant_id, branch_id, code, name) VALUES ($1, $2, 'X', 'X')`,
      [B.id, B.branch],
      /row-level security/,
    );
  });
  // And with no school set at all, nothing.
  for (const table of TABLES) {
    assert.equal((await app.query(`SELECT 1 FROM ${table}`)).rowCount, 0, `${table} without a tenant`);
  }
});

test('the vehicle has two seats, so a third pupil is refused', async () => {
  await asTenant(A, async () => {
    await assign(A, A.kids[0]);
    await assign(A, A.kids[1]);
    await refused(
      `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
       VALUES ($1, $2, $3, $4, $5, current_date, 'test')`,
      [A.id, A.branch, A.kids[2], A.route, A.stop],
      /transport_vehicle_capacity/,
    );
    // Nor can the route be moved onto a one-seat car with two riders.
    await refused('UPDATE transport_route SET vehicle_id = $2 WHERE id = $1', [A.route, A.car], /transport_vehicle_capacity/);
    // Ending one frees a seat.
    await app.query("UPDATE transport_assignment SET ends_on = current_date, ended_by_label = 't' WHERE student_id = $1", [
      A.kids[1],
    ]);
    await assign(A, A.kids[2]);
  });
});

test('a pupil rides one route at a time', async () => {
  await asTenant(A, async () => {
    await assign(A, A.kids[0]);
    await refused(
      `INSERT INTO transport_assignment (tenant_id, branch_id, student_id, route_id, stop_id, starts_on, assigned_by_label)
       VALUES ($1, $2, $3, $4, $5, current_date, 'test')`,
      [A.id, A.branch, A.kids[0], A.route, A.stop],
      /transport_assignment_one_open_per_student/,
    );
  });
});

test('a replayed tap is one event: the idempotency key is unique per school', async () => {
  await asTenant(A, async () => {
    await board(A, A.kids[0], 'tap-1');
    await refused(
      `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                       service_date, idempotency_key, recorded_by_label)
       VALUES ($1, $2, $3, $4, $5, 'board', now(), current_date, 'tap-1', 'test')`,
      [A.id, A.branch, A.route, A.stop, A.kids[0]],
      /transport_boarding_idempotency_unique/,
    );
    const { rows } = await app.query("SELECT count(*)::int AS n FROM transport_boarding WHERE idempotency_key = 'tap-1'");
    assert.equal(rows[0].n, 1);
  });
  // Another school may use the same key: it is theirs, not ours.
  await asTenant(B, async () => {
    await board(B, B.kids[0], 'tap-1');
  });
});

test('the database works out the geofence and the school day; a device cannot claim them', async () => {
  await asTenant(A, async () => {
    const near = (await board(A, A.kids[0], 'geo-in', { lat: 12.9718, lng: 77.6409 })).rows[0];
    assert.equal(near.inside_geofence, true, 'about 25 m from the stop');
    const far = (await board(A, A.kids[0], 'geo-out', { lat: 12.98, lng: 77.65 })).rows[0];
    assert.equal(far.inside_geofence, false, 'over a kilometre away');
    const blind = (await board(A, A.kids[0], 'geo-none')).rows[0];
    assert.equal(blind.inside_geofence, null, 'no position is unknown, not outside');
    // 20:00 UTC on the 1st is 01:30 on the 2nd in Kolkata.
    const late = (await board(A, A.kids[0], 'tz', { at: '2026-10-01T20:00:00Z' })).rows[0];
    assert.equal(late.service_date, '2026-10-02');
  });
  const { rows } = await owner.query('SELECT round(geo_distance_m(12.971599, 77.640862, 12.971599, 77.641862)) AS m');
  assert.ok(Number(rows[0].m) > 100 && Number(rows[0].m) < 115, `0.001° of longitude at 13°N is ~108 m, got ${rows[0].m}`);
});

test('a boarding is never rewritten', async () => {
  await asTenant(A, async () => {
    const { id } = (await board(A, A.kids[0], 'fixed')).rows[0];
    // The app has no UPDATE on the table at all...
    await refused("UPDATE transport_boarding SET kind = 'alight' WHERE id = $1", [id], /permission denied/);
  });
  // ...and even the owner is refused by the trigger.
  const { id } = await one(
    owner,
    `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                     service_date, idempotency_key, recorded_by_label)
     VALUES ($1, $2, $3, $4, $5, 'board', now(), current_date, 'owner-fixed', 'test') RETURNING id`,
    [A.id, A.branch, A.route, A.stop, A.kids[0]],
  );
  await assert.rejects(owner.query("UPDATE transport_boarding SET kind = 'alight' WHERE id = $1", [id]), /never changed/);
});

test('a future tap is refused', async () => {
  await asTenant(A, async () => {
    await refused(
      `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                       service_date, idempotency_key, recorded_by_label)
       VALUES ($1, $2, $3, $4, $5, 'board', now() + interval '1 day', current_date, 'tomorrow', 'test')`,
      [A.id, A.branch, A.route, A.stop, A.kids[0]],
      /transport_boarding_not_future/,
    );
  });
});

test('location history is kept 90 days: younger rows cannot be deleted, the purge takes only older ones, only its own', async () => {
  // Owner-written history: 100 days old in both schools, and a fresh one in A.
  for (const t of [A, B]) {
    await owner.query(
      `INSERT INTO transport_boarding (tenant_id, branch_id, route_id, stop_id, student_id, kind, occurred_at,
                                       service_date, idempotency_key, recorded_by_label, recorded_at)
       VALUES ($1, $2, $3, $4, $5, 'board', now() - interval '100 days', current_date, 'old', 'test', now() - interval '100 days')`,
      [t.id, t.branch, t.route, t.stop, t.kids[2]],
    );
  }
  await asTenant(A, async () => {
    const { id } = (await board(A, A.kids[1], 'young')).rows[0];
    await refused('DELETE FROM transport_boarding WHERE id = $1', [id], /kept for/);
    // An open assignment is never deleted either.
    await assign(A, A.kids[1]);
    await refused('DELETE FROM transport_assignment WHERE student_id = $1', [A.kids[1]], /kept while open/);

    const purged = (await app.query('SELECT * FROM transport_purge_expired()')).rows[0];
    assert.equal(Number(purged.boardings), 1, 'only the hundred-day-old tap');
    assert.equal((await app.query("SELECT 1 FROM transport_boarding WHERE idempotency_key = 'young'")).rowCount, 1);
  });
  // The other school's old row is untouched: the purge runs under row level security.
  const left = await one(owner, "SELECT count(*)::int AS n FROM transport_boarding WHERE idempotency_key = 'old'");
  assert.equal(left.n, 2, 'the purge above rolled back, and never reached the other school');
  assert.equal(
    (await one(owner, 'SELECT transport_location_retention() AS r')).r.days,
    90,
    'the horizon written in ADR-0019',
  );
});

test('a grant may be narrowed to its own route, and the key is still checked', async () => {
  const user = (
    await one(owner, "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Driver', 'd@a.example') RETURNING id", [
      A.id,
    ])
  ).id;
  const role = (
    await one(owner, "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'transport_crew', 'Crew') RETURNING id", [A.id])
  ).id;
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
    A.id,
    user,
    role,
    A.branch,
    { own_route: true },
  ]);
  await assert.rejects(
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      A.id,
      user,
      role,
      A.branch,
      { own_route: 'yes' },
    ]),
    /role_grant_scope_shape/,
  );
});

test('a route cannot name a driver who is an attendant, or a van from another campus', async () => {
  const east = (
    await one(owner, "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id", [A.id])
  ).id;
  const staff = (
    await one(
      owner,
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-1', 'Farida', '2020-01-01') RETURNING id`,
      [A.id, A.branch],
    )
  ).id;
  const attendant = (
    await one(
      owner,
      "INSERT INTO transport_crew (tenant_id, branch_id, staff_id, duty) VALUES ($1, $2, $3, 'attendant') RETURNING id",
      [A.id, A.branch, staff],
    )
  ).id;
  await assert.rejects(
    owner.query("INSERT INTO transport_crew (tenant_id, branch_id, staff_id, duty) VALUES ($1, $2, $3, 'driver')", [
      A.id,
      A.branch,
      staff,
    ]),
    /transport_crew_driver_licensed/,
  );
  await asTenant(A, async () => {
    await refused('UPDATE transport_route SET driver_id = $2 WHERE id = $1', [A.route, attendant], /transport_route_driver_duty_fk/);
    await app.query('UPDATE transport_route SET attendant_id = $2 WHERE id = $1', [A.route, attendant]);
    await refused(
      "INSERT INTO transport_route (tenant_id, branch_id, code, name, vehicle_id) VALUES ($1, $2, 'E-1', 'East', $3)",
      [A.id, east, A.van],
      /transport_route_vehicle_fk/,
    );
  });
});
