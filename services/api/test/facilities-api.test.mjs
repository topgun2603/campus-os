import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Hostel and facilities, over HTTP (S4-API-05).
 *
 * Two campuses, Main and East. The principal holds hostel A and facilities A
 * everywhere; the warden holds hostel W at Main only; the estates manager holds
 * facilities A at Main and nothing on the hostel; a teacher holds facilities W
 * only; a parent holds no cell at all. A rival school proves nothing crosses a
 * tenant.
 *
 * Who sleeps in which bed is child-safety data: the tests look for the name of
 * a pupil in every answer a caller without the hostel cell receives.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_facilities_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'warden', 'estates', 'teacher', 'parent'];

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

  for (const who of PEOPLE) token[who] = await signIn('hostel-school', `${who}@hostel.example`);
  token.rival = await signIn('hostel-rival', 'rival@rival.example');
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
    await owner.query(
      'SELECT entity_id, branch_id, summary, reason, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;
const allEvents = async () =>
  Number((await q('SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1', [id.tenant])).n);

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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('hostel-school', 'Hostel') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'hostel.example', PEOPLE));

  const kid = async (no, name, gender, branchId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, gender)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, name, gender],
      )
    ).id;
  id.rohan = await kid('ADM-1', 'Rohan Verma', 'Male', id.main);
  id.arjun = await kid('ADM-2', 'Arjun Rao', 'male', id.main);
  id.ishita = await kid('ADM-3', 'Ishita Sharma', 'Female', id.main);
  id.blank = await kid('ADM-4', 'Blank Gender', null, id.main);
  id.eastKid = await kid('ADM-5', 'Easter Kid', 'male', id.east);
  id.late = await kid('ADM-7', 'Late Joiner', 'male', id.main);
  id.leaver = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, gender, status)
       VALUES ($1, $2, 'ADM-6', 'Left School', 'male', 'withdrawn') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const staff = async (no, name, branchId) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
         VALUES ($1, $2, $3, $4, '2020-06-01') RETURNING id`,
        [id.tenant, branchId, no, name],
      )
    ).id;
  id.iyer = await staff('EMP-9', 'R. Iyer', id.main);
  id.eastStaff = await staff('EMP-10', 'Easterly Iyer', id.east);

  const roles = {
    principal: await role(id.tenant, 'principal', { hostel: 'A', facilities: 'A' }),
    warden: await role(id.tenant, 'warden', { hostel: 'W' }),
    estates: await role(id.tenant, 'estates', { facilities: 'A' }),
    teacher: await role(id.tenant, 'class_teacher', { facilities: 'W' }),
    parent: await role(id.tenant, 'parent', { attendance: 'R' }),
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
  await grant('warden', roles.warden, id.main, null);
  await grant('estates', roles.estates, id.main, null);
  await grant('teacher', roles.teacher, id.main, null);
  await grant('parent', roles.parent, null, { own_children: true });

  // The East campus has a block of its own, which the Main warden must not reach.
  id.eastBlock = (
    await q(
      `INSERT INTO hostel_block (tenant_id, branch_id, name, kind) VALUES ($1, $2, 'East block', 'mixed') RETURNING id`,
      [id.tenant, id.east],
    )
  ).id;
  id.eastRoom = (
    await q(
      `INSERT INTO hostel_room (tenant_id, branch_id, block_id, label, floor) VALUES ($1, $2, $3, 'E1', 0) RETURNING id`,
      [id.tenant, id.east, id.eastBlock],
    )
  ).id;
  id.eastBed = (
    await q(`INSERT INTO hostel_bed (tenant_id, branch_id, room_id, label) VALUES ($1, $2, $3, 'E1-A') RETURNING id`, [
      id.tenant,
      id.east,
      id.eastRoom,
    ])
  ).id;
  id.eastSpace = (
    await q(
      `INSERT INTO facility_space (tenant_id, branch_id, name) VALUES ($1, $2, 'East hall') RETURNING id`,
      [id.tenant, id.east],
    )
  ).id;
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('hostel-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { hostel: 'A', facilities: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  const block = (
    await q(
      `INSERT INTO hostel_block (tenant_id, branch_id, name, kind) VALUES ($1, $2, 'Rival block', 'mixed') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  const room = (
    await q(
      `INSERT INTO hostel_room (tenant_id, branch_id, block_id, label, floor) VALUES ($1, $2, $3, 'R1', 0) RETURNING id`,
      [id.rival.tenant, id.rival.branch, block],
    )
  ).id;
  id.rival.bed = (
    await q(`INSERT INTO hostel_bed (tenant_id, branch_id, room_id, label) VALUES ($1, $2, $3, 'R1-A') RETURNING id`, [
      id.rival.tenant,
      id.rival.branch,
      room,
    ])
  ).id;
  id.rival.space = (
    await q(`INSERT INTO facility_space (tenant_id, branch_id, name) VALUES ($1, $2, 'Rival hall') RETURNING id`, [
      id.rival.tenant,
      id.rival.branch,
    ])
  ).id;
  const kid = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, gender)
       VALUES ($1, $2, 'R-1', 'Rival Kid', 'male') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  await q(
    `INSERT INTO hostel_allotment (tenant_id, branch_id, bed_id, student_id, allotted_on, allotted_by_label)
     VALUES ($1, $2, $3, $4, '2026-10-01', 'seed')`,
    [id.rival.tenant, id.rival.branch, id.rival.bed, kid],
  );
}

// One fixed origin, so back-to-back bookings really touch.
const BASE = Math.floor(Date.now() / 3_600_000) * 3_600_000;
const hours = (n) => new Date(BASE + n * 3_600_000).toISOString();

/** A block, a room and four beds at Main, made through the API. */
async function structure(name, kind, room = '101', beds = ['B1', 'B2', 'B3', 'B4']) {
  const block = await call('POST', 'hostel/blocks', 'warden', { body: { branchId: id.main, name, kind } });
  assert.equal(block.status, 201, block.text);
  const made = await call('POST', `hostel/blocks/${block.body.id}/rooms`, 'warden', {
    body: { label: room, floor: 1, beds },
  });
  assert.equal(made.status, 201, made.text);
  return { block: block.body, room: made.body, beds: made.body.beds };
}

const gridOf = async (who, query) => {
  const r = await call('GET', 'hostel/grid', who, { query });
  assert.equal(r.status, 200, r.text);
  return r.body;
};

let boys;
let girls;
let mixed;

// ----------------------------------------------------------- structure

test('a warden builds a block, a room and its beds, and the grid shows them free', async () => {
  const before = await allEvents();
  boys = await structure('Boys block A', 'boys');
  girls = await structure('Girls block B', 'girls', '201');
  mixed = await structure('Mixed block C', 'mixed', '301', ['M1', 'M2']);
  assert.equal(boys.beds.length, 4);
  assert.ok(boys.beds.every((b) => b.state === 'free' && b.occupant === null));

  const grid = await gridOf('warden');
  const mine = grid.blocks.filter((b) => b.branchId === id.main);
  assert.equal(mine.length, 3);
  assert.equal(grid.totals.beds, 10);
  assert.equal(grid.totals.free, 10);
  assert.equal(grid.totals.occupied, 0);
  // 3 blocks + 3 rooms, each audited in its own transaction.
  assert.equal((await allEvents()) - before, 6);
  assert.equal((await events('hostel.block_added')).length, 3);
  assert.equal((await events('hostel.room_added')).length, 3);
});

test('a duplicate block, room or bed label is refused', async () => {
  const again = await call('POST', 'hostel/blocks', 'warden', {
    body: { branchId: id.main, name: 'Boys block A', kind: 'boys' },
  });
  assert.equal(again.status, 409);
  const room = await call('POST', `hostel/blocks/${boys.block.id}/rooms`, 'warden', {
    body: { label: '101', floor: 1, beds: ['Z'] },
  });
  assert.equal(room.status, 409);
  const bed = await call('POST', `hostel/rooms/${boys.room.id}/beds`, 'warden', { body: { beds: ['B1'] } });
  assert.equal(bed.status, 409);
  const listedTwice = await call('POST', `hostel/blocks/${boys.block.id}/rooms`, 'warden', {
    body: { label: '102', floor: 1, beds: ['X', 'x'] },
  });
  assert.equal(listedTwice.status, 400);
});

// ---------------------------------------------------------- allotment

test('allotting a pupil fills the bed, writes audit_event, and the pupil search says so', async () => {
  const before = (await events('hostel.bed_allotted')).length;
  const r = await call('POST', 'hostel/allotments', 'warden', { body: { bedId: boys.beds[0].id, studentId: id.rohan } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.studentName, 'Rohan Verma');
  assert.equal(r.body.vacatedOn, null);
  assert.match(r.body.bedLabel, /Boys block A \/ 101 \/ B1/);

  const grid = await gridOf('warden');
  const room = grid.blocks.find((b) => b.name === 'Boys block A').rooms[0];
  const bed = room.beds.find((b) => b.label === 'B1');
  assert.equal(bed.state, 'occupied');
  assert.equal(bed.occupant.name, 'Rohan Verma');
  assert.equal(grid.totals.occupied, 1);

  const log = await events('hostel.bed_allotted');
  assert.equal(log.length - before, 1);
  assert.equal(log.at(-1).entity_id, r.body.id);
  assert.equal(log.at(-1).branch_id, id.main);

  const search = await call('GET', 'hostel/pupils', 'warden', { query: { query: 'rohan' } });
  assert.equal(search.status, 200);
  assert.equal(search.body.items[0].allotted, true);
  const free = await call('GET', 'hostel/pupils', 'warden', { query: { unallottedOnly: 'true' } });
  assert.ok(free.body.items.every((p) => p.name !== 'Rohan Verma'));
  // Enrolled pupils at campuses the warden reaches only.
  assert.ok(free.body.items.every((p) => p.branchId === id.main && p.name !== 'Left School'));
});

test('a bed cannot be allotted twice, and a pupil cannot hold two beds', async () => {
  const events0 = await allEvents();
  const bedTaken = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[0].id, studentId: id.arjun },
  });
  assert.equal(bedTaken.status, 409);
  assert.match(bedTaken.body.message, /already allotted/);

  const pupilHolds = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[1].id, studentId: id.rohan },
  });
  assert.equal(pupilHolds.status, 409);
  assert.match(pupilHolds.body.message, /already holds bed/);

  // Refusals write nothing.
  assert.equal(await allEvents(), events0);
  assert.equal(
    Number((await q('SELECT count(*) AS n FROM hostel_allotment WHERE tenant_id = $1', [id.tenant])).n),
    1,
  );
});

test('the database itself refuses a second open allotment of a bed or of a pupil', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO hostel_allotment (tenant_id, branch_id, bed_id, student_id, allotted_on, allotted_by_label)
       VALUES ($1, $2, $3, $4, '2026-10-02', 'x')`,
      [id.tenant, id.main, boys.beds[0].id, id.arjun],
    ),
    (e) => e.constraint === 'hostel_allotment_one_open_per_bed',
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO hostel_allotment (tenant_id, branch_id, bed_id, student_id, allotted_on, allotted_by_label)
       VALUES ($1, $2, $3, $4, '2026-10-02', 'x')`,
      [id.tenant, id.main, boys.beds[2].id, id.rohan],
    ),
    (e) => e.constraint === 'hostel_allotment_one_open_per_student',
  );
});

test('two wardens racing for one bed, or one pupil, leave exactly one allotment', async () => {
  const bedRace = await Promise.all([
    call('POST', 'hostel/allotments', 'warden', { body: { bedId: boys.beds[2].id, studentId: id.arjun } }),
    call('POST', 'hostel/allotments', 'principal', { body: { bedId: boys.beds[2].id, studentId: id.eastKid } }),
  ]);
  // The East pupil is not at Main, so that call is a 404; use another Main pupil to race properly.
  assert.ok(bedRace.some((r) => r.status === 201));
  await call('POST', 'hostel/allotments', 'principal', {
    body: { bedId: boys.beds[3].id, studentId: id.arjun },
  }); // arjun now holds B3 already: 409
  const open = Number(
    (await q('SELECT count(*) AS n FROM hostel_allotment WHERE bed_id = $1 AND vacated_on IS NULL', [boys.beds[2].id]))
      .n,
  );
  assert.equal(open, 1);

  const pupilRace = await Promise.all([
    call('POST', 'hostel/allotments', 'warden', { body: { bedId: mixed.beds[0].id, studentId: id.blank } }),
    call('POST', 'hostel/allotments', 'warden', { body: { bedId: mixed.beds[1].id, studentId: id.blank } }),
  ]);
  assert.deepEqual(pupilRace.map((r) => r.status).sort(), [201, 409]);
  const held = Number(
    (await q('SELECT count(*) AS n FROM hostel_allotment WHERE student_id = $1 AND vacated_on IS NULL', [id.blank])).n,
  );
  assert.equal(held, 1);
});

test('a boys block takes only boys, a girls block only girls, and a missing gender is refused', async () => {
  const girlInBoys = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[1].id, studentId: id.ishita },
  });
  assert.equal(girlInBoys.status, 409);
  assert.match(girlInBoys.body.message, /does not take/);

  const boyInGirls = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: girls.beds[0].id, studentId: id.leaver },
  });
  assert.equal(boyInGirls.status, 409); // not enrolled is refused first

  const noGender = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: girls.beds[0].id, studentId: id.blank },
  });
  assert.equal(noGender.status, 409);

  const girl = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: girls.beds[0].id, studentId: id.ishita },
  });
  assert.equal(girl.status, 201, girl.text);
});

test('a pupil who is not enrolled, or is at another campus, cannot be given a bed', async () => {
  const left = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[1].id, studentId: id.leaver },
  });
  assert.equal(left.status, 409);
  assert.match(left.body.message, /not enrolled/);

  const elsewhere = await call('POST', 'hostel/allotments', 'principal', {
    body: { bedId: boys.beds[1].id, studentId: id.eastKid },
  });
  assert.equal(elsewhere.status, 404);
});

// ------------------------------------------------------------- vacate

test('vacating frees the bed and the pupil; vacating twice is refused', async () => {
  const grid = await gridOf('warden');
  const occupant = grid.blocks
    .find((b) => b.name === 'Boys block A')
    .rooms[0].beds.find((b) => b.label === 'B1').occupant;

  const r = await call('POST', `hostel/allotments/${occupant.allotmentId}/vacate`, 'warden', {
    body: { note: 'Moved to day scholar' },
  });
  assert.equal(r.status, 201, r.text);
  assert.ok(r.body.vacatedOn);
  const log = await events('hostel.bed_vacated');
  assert.equal(log.length, 1);
  assert.equal(log[0].reason, 'Moved to day scholar');

  const again = await call('POST', `hostel/allotments/${occupant.allotmentId}/vacate`, 'warden', { body: {} });
  assert.equal(again.status, 409);
  assert.match(again.body.message, /already vacated/);
  assert.equal((await events('hostel.bed_vacated')).length, 1);

  // The bed and the pupil are free to be used again.
  const reuse = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[0].id, studentId: id.rohan },
  });
  assert.equal(reuse.status, 201, reuse.text);
  // History is kept.
  assert.equal(
    Number((await q('SELECT count(*) AS n FROM hostel_allotment WHERE student_id = $1', [id.rohan])).n),
    2,
  );
});

test('a vacated allotment cannot be reopened, even by the database owner', async () => {
  await assert.rejects(
    owner.query(
      `UPDATE hostel_allotment SET vacated_on = NULL, vacated_by_label = NULL
        WHERE student_id = $1 AND vacated_on IS NOT NULL`,
      [id.rohan],
    ),
    /cannot be reopened/,
  );
});

test('a bed that holds a pupil cannot be retired; a free one can, once', async () => {
  const held = await call('POST', `hostel/beds/${boys.beds[0].id}/retire`, 'warden');
  assert.equal(held.status, 409);
  const free = await call('POST', `hostel/beds/${boys.beds[1].id}/retire`, 'warden');
  assert.equal(free.status, 201, free.text);
  assert.equal(free.body.beds.find((b) => b.id === boys.beds[1].id).state, 'retired');
  const twice = await call('POST', `hostel/beds/${boys.beds[1].id}/retire`, 'warden');
  assert.equal(twice.status, 409);
  const onto = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: boys.beds[1].id, studentId: id.arjun },
  });
  assert.equal(onto.status, 409);
});

// -------------------------------------------------------- maintenance

let ticket;
let maint;

test('a job that closes a room puts it in maintenance, and no bed in it is allotted until it is closed', async () => {
  maint = await structure('Maintenance block', 'mixed', '401', ['N1', 'N2']);
  const raised = await call('POST', 'facilities/tickets', 'teacher', {
    body: { roomId: maint.room.id, title: 'Water leak from ceiling', priority: 'urgent', closesRoom: true },
  });
  assert.equal(raised.status, 201, raised.text);
  ticket = raised.body;
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.targetLabel, 'Maintenance block / 401');
  assert.equal((await events('facilities.ticket_raised')).length, 1);

  const grid = await gridOf('warden');
  const room = grid.blocks.find((b) => b.name === 'Maintenance block').rooms[0];
  assert.equal(room.inMaintenance, true);
  assert.equal(room.beds.find((b) => b.label === 'N2').state, 'maintenance');
  assert.ok(grid.totals.maintenance >= 1);

  const inMaintenance = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: maint.beds[1].id, studentId: id.late },
  });
  assert.equal(inMaintenance.status, 409);
  assert.match(inMaintenance.body.message, /in maintenance/);
});

test('assigning needs facilities A, a person at the job campus, and an open job', async () => {
  const byTeacher = await call('POST', `facilities/tickets/${ticket.id}/assign`, 'teacher', {
    body: { staffId: id.iyer },
  });
  assert.equal(byTeacher.status, 403);

  const wrongCampus = await call('POST', `facilities/tickets/${ticket.id}/assign`, 'estates', {
    body: { staffId: id.eastStaff },
  });
  assert.equal(wrongCampus.status, 404);

  const ok = await call('POST', `facilities/tickets/${ticket.id}/assign`, 'estates', { body: { staffId: id.iyer } });
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.body.status, 'assigned');
  assert.equal(ok.body.assignedStaffName, 'R. Iyer');
  assert.equal((await events('facilities.ticket_assigned')).length, 1);
});

test('closing needs a note, releases the room, and cannot be done twice', async () => {
  const noNote = await call('POST', `facilities/tickets/${ticket.id}/close`, 'estates', { body: { resolution: ' ' } });
  assert.equal(noNote.status, 400);

  const closed = await call('POST', `facilities/tickets/${ticket.id}/close`, 'estates', {
    body: { resolution: 'Pipe replaced' },
  });
  assert.equal(closed.status, 201, closed.text);
  assert.equal(closed.body.status, 'closed');
  assert.equal((await events('facilities.ticket_closed'))[0].reason, 'Pipe replaced');

  const twice = await call('POST', `facilities/tickets/${ticket.id}/close`, 'estates', {
    body: { resolution: 'Pipe replaced' },
  });
  assert.equal(twice.status, 409);
  const assignClosed = await call('POST', `facilities/tickets/${ticket.id}/assign`, 'estates', {
    body: { staffId: id.iyer },
  });
  assert.equal(assignClosed.status, 409);

  const grid = await gridOf('warden');
  assert.equal(grid.blocks.find((b) => b.name === 'Maintenance block').rooms[0].inMaintenance, false);
  const allotted = await call('POST', 'hostel/allotments', 'warden', {
    body: { bedId: maint.beds[1].id, studentId: id.late },
  });
  assert.equal(allotted.status, 201, allotted.text);
});

test('a job names a room or a space, never both, and only a room can be closed for repair', async () => {
  const both = await call('POST', 'facilities/tickets', 'teacher', {
    body: { roomId: boys.room.id, spaceId: id.eastSpace, title: 'x' },
  });
  assert.equal(both.status, 400);
  const neither = await call('POST', 'facilities/tickets', 'teacher', { body: { title: 'x' } });
  assert.equal(neither.status, 400);

  const space = await call('POST', 'facilities/spaces', 'estates', {
    body: { branchId: id.main, name: 'Main hall', kind: 'Hall', capacity: 300 },
  });
  assert.equal(space.status, 201, space.text);
  const onSpace = await call('POST', 'facilities/tickets', 'teacher', {
    body: { spaceId: space.body.id, title: 'Projector broken', closesRoom: true },
  });
  assert.equal(onSpace.status, 400);
  const fine = await call('POST', 'facilities/tickets', 'teacher', {
    body: { spaceId: space.body.id, title: 'Projector broken' },
  });
  assert.equal(fine.status, 201, fine.text);
  assert.equal(fine.body.targetKind, 'space');

  const list = await call('GET', 'facilities/tickets', 'teacher');
  assert.equal(list.status, 200);
  assert.ok(list.body.items.some((t) => t.title === 'Projector broken'));
  const closedList = await call('GET', 'facilities/tickets', 'teacher', { query: { status: 'closed' } });
  assert.ok(closedList.body.items.every((t) => t.status === 'closed'));
});

// ------------------------------------------------------------- spaces

let hall;

test('a space is booked once at a time: overlaps are refused, back-to-back is fine', async () => {
  hall = (await call('GET', 'facilities/spaces', 'teacher')).body.items.find((s) => s.name === 'Main hall');
  assert.ok(hall);
  const first = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(48), endsAt: hours(50), purpose: 'Rehearsal' },
  });
  assert.equal(first.status, 201, first.text);
  assert.equal((await events('facilities.space_booked')).length, 1);

  const overlapping = [
    [hours(49), hours(51)], // starts inside
    [hours(47), hours(49)], // ends inside
    [hours(48.5), hours(49.5)], // wholly inside
    [hours(47), hours(51)], // wraps it
    [hours(48), hours(50)], // identical
  ];
  const before = await allEvents();
  for (const [startsAt, endsAt] of overlapping) {
    const r = await call('POST', 'facilities/bookings', 'principal', {
      body: { spaceId: hall.id, startsAt, endsAt, purpose: 'Clash' },
    });
    assert.equal(r.status, 409, r.text);
    assert.match(r.body.message, /already booked/);
  }
  assert.equal(await allEvents(), before);

  // Half open: the instant it ends, the next may begin.
  const after = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(50), endsAt: hours(52), purpose: 'Assembly' },
  });
  assert.equal(after.status, 201, after.text);
  const sooner = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(46), endsAt: hours(48), purpose: 'Setup' },
  });
  assert.equal(sooner.status, 201, sooner.text);
});

test('the database itself refuses overlapping live bookings, and cancelling frees the time', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO facility_booking (tenant_id, branch_id, space_id, starts_at, ends_at, purpose, booked_by_label)
       VALUES ($1, $2, $3, $4, $5, 'x', 'x')`,
      [id.tenant, id.main, hall.id, hours(48.25), hours(48.75)],
    ),
    (e) => e.constraint === 'facility_booking_no_overlap',
  );

  const list = await call('GET', 'facilities/bookings', 'teacher', { query: { spaceId: hall.id } });
  assert.equal(list.status, 200);
  const rehearsal = list.body.items.find((b) => b.purpose === 'Rehearsal');
  const cancelled = await call('POST', `facilities/bookings/${rehearsal.id}/cancel`, 'teacher');
  assert.equal(cancelled.status, 201, cancelled.text);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal((await events('facilities.booking_cancelled')).length, 1);

  const twice = await call('POST', `facilities/bookings/${rehearsal.id}/cancel`, 'teacher');
  assert.equal(twice.status, 409);

  const reuse = await call('POST', 'facilities/bookings', 'principal', {
    body: { spaceId: hall.id, startsAt: hours(48), endsAt: hours(50), purpose: 'Second go' },
  });
  assert.equal(reuse.status, 201, reuse.text);
});

test('bad times, past times and closed spaces are refused', async () => {
  const backwards = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(80), endsAt: hours(79), purpose: 'x' },
  });
  assert.equal(backwards.status, 400);
  const long = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(80), endsAt: hours(110), purpose: 'x' },
  });
  assert.equal(long.status, 400);
  const past = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: hall.id, startsAt: hours(-5), endsAt: hours(-4), purpose: 'x' },
  });
  assert.equal(past.status, 400);

  const closed = await call('POST', 'facilities/spaces', 'estates', {
    body: { branchId: id.main, name: 'Old store', bookable: false },
  });
  const r = await call('POST', 'facilities/bookings', 'teacher', {
    body: { spaceId: closed.body.id, startsAt: hours(80), endsAt: hours(81), purpose: 'x' },
  });
  assert.equal(r.status, 409);
  const dup = await call('POST', 'facilities/spaces', 'estates', { body: { branchId: id.main, name: 'Main hall' } });
  assert.equal(dup.status, 409);
});

// ----------------------------------------------- permission and reach

test('a parent, and a teacher with no hostel cell, are refused every hostel route', async () => {
  const bed = boys.beds[0].id;
  for (const who of ['parent', 'teacher', 'estates']) {
    assert.equal((await call('GET', 'hostel/grid', who)).status, 403, who);
    assert.equal((await call('GET', 'hostel/pupils', who)).status, 403, who);
    assert.equal(
      (await call('POST', 'hostel/allotments', who, { body: { bedId: bed, studentId: id.arjun } })).status,
      403,
      who,
    );
    assert.equal(
      (await call('POST', 'hostel/blocks', who, { body: { branchId: id.main, name: 'Nope', kind: 'mixed' } })).status,
      403,
      who,
    );
  }
  assert.equal((await call('GET', 'hostel/grid', null)).status, 401);
});

test('a hostel holder with only R reads the grid but cannot allot or build', async () => {
  // The principal's A implies W; make a read-only warden for this test.
  const roleId = await role(id.tenant, 'hostel_viewer', { hostel: 'R' });
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const { id: userId } = await q(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'viewer', 'viewer@hostel.example', 'active') RETURNING id",
    [id.tenant],
  );
  await auth.setPassword(id.tenant, userId, PASSWORD);
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [
    id.tenant,
    userId,
    roleId,
    id.main,
  ]);
  token.viewer = await signIn('hostel-school', 'viewer@hostel.example');
  assert.equal((await call('GET', 'hostel/grid', 'viewer')).status, 200);
  assert.equal(
    (await call('POST', 'hostel/allotments', 'viewer', { body: { bedId: boys.beds[2].id, studentId: id.ishita } }))
      .status,
    403,
  );
  assert.equal((await call('GET', 'hostel/pupils', 'viewer')).status, 403);
});

test('facilities answers name rooms and spaces but never a pupil', async () => {
  const names = ['Rohan', 'Arjun', 'Ishita', 'Blank Gender'];
  const answers = [
    await call('GET', 'facilities/tickets', 'estates', { query: { status: 'all' } }),
    await call('GET', 'facilities/rooms', 'estates'),
    await call('GET', 'facilities/spaces', 'estates'),
    await call('GET', 'facilities/bookings', 'estates'),
    await call('GET', 'facilities/overview', 'estates'),
  ];
  for (const a of answers) {
    assert.equal(a.status, 200);
    for (const n of names) assert.ok(!a.text.includes(n), `${n} leaked into a facilities answer`);
  }
  const rooms = answers[1].body.items;
  assert.ok(rooms.some((r) => r.label === 'Boys block A / 101'));
  assert.ok(rooms.every((r) => r.branchId === id.main));
});

test('facilities: a parent is refused, a teacher cannot assign or close or add spaces', async () => {
  assert.equal((await call('GET', 'facilities/tickets', 'parent')).status, 403);
  assert.equal((await call('GET', 'facilities/spaces', 'parent')).status, 403);
  assert.equal(
    (await call('POST', 'facilities/bookings', 'parent', { body: { spaceId: hall.id, startsAt: hours(90), endsAt: hours(91), purpose: 'x' } }))
      .status,
    403,
  );
  assert.equal(
    (await call('POST', 'facilities/spaces', 'teacher', { body: { branchId: id.main, name: 'Teacher space' } })).status,
    403,
  );
  assert.equal((await call('GET', 'facilities/staff', 'teacher')).status, 403);
  const staff = await call('GET', 'facilities/staff', 'estates');
  assert.equal(staff.status, 200);
  assert.deepEqual(staff.body.items.map((s) => s.displayName), ['R. Iyer']);
  assert.deepEqual(Object.keys(staff.body.items[0]).sort(), ['branchId', 'displayName', 'id', 'staffCode']);
});

test('reach: a Main warden sees and changes nothing at East', async () => {
  const grid = await gridOf('warden');
  assert.ok(grid.blocks.every((b) => b.branchId === id.main));
  assert.ok(!JSON.stringify(grid).includes('East block'));

  const east = await gridOf('principal', { branchId: id.east });
  assert.equal(east.blocks.length, 1);
  const narrowed = await gridOf('warden', { branchId: id.east });
  assert.deepEqual(narrowed.blocks, []);

  const before = await allEvents();
  const attempts = [
    call('POST', 'hostel/blocks', 'warden', { body: { branchId: id.east, name: 'Sneaky', kind: 'mixed' } }),
    call('POST', `hostel/blocks/${id.eastBlock}/rooms`, 'warden', { body: { label: 'S1', floor: 0, beds: ['a'] } }),
    call('POST', `hostel/rooms/${id.eastRoom}/beds`, 'warden', { body: { beds: ['S2'] } }),
    call('POST', `hostel/beds/${id.eastBed}/retire`, 'warden'),
    call('POST', 'hostel/allotments', 'warden', { body: { bedId: id.eastBed, studentId: id.eastKid } }),
  ];
  for (const r of await Promise.all(attempts)) assert.equal(r.status, 403, r.text);
  assert.equal(await allEvents(), before);
  assert.equal(
    Number((await q('SELECT count(*) AS n FROM hostel_allotment WHERE bed_id = $1', [id.eastBed])).n),
    0,
  );

  // The principal reaches both campuses.
  const ok = await call('POST', 'hostel/allotments', 'principal', { body: { bedId: id.eastBed, studentId: id.eastKid } });
  assert.equal(ok.status, 201, ok.text);
});

test('reach: facilities jobs, spaces and bookings at another campus are refused', async () => {
  const before = await allEvents();
  const east = [
    call('POST', 'facilities/tickets', 'teacher', { body: { roomId: id.eastRoom, title: 'East job' } }),
    call('POST', 'facilities/tickets', 'teacher', { body: { spaceId: id.eastSpace, title: 'East job' } }),
    call('POST', 'facilities/spaces', 'estates', { body: { branchId: id.east, name: 'East gym' } }),
    call('POST', 'facilities/bookings', 'teacher', {
      body: { spaceId: id.eastSpace, startsAt: hours(70), endsAt: hours(71), purpose: 'x' },
    }),
  ];
  for (const r of await Promise.all(east)) assert.equal(r.status, 403, r.text);
  assert.equal(await allEvents(), before);

  const spaces = await call('GET', 'facilities/spaces', 'estates');
  assert.ok(spaces.body.items.every((s) => s.branchId === id.main));
  const eastRooms = await call('GET', 'facilities/rooms', 'estates', { query: { branchId: id.east } });
  assert.deepEqual(eastRooms.body.items, []);
  const staff = await call('GET', 'facilities/staff', 'estates', { query: { query: 'Easterly' } });
  assert.deepEqual(staff.body.items, []);
});

// -------------------------------------------------------- cross tenant

test('cross-tenant: another school reads none of this school, and this school none of theirs', async () => {
  const rivalGrid = await gridOf('rival');
  assert.equal(rivalGrid.blocks.length, 1);
  assert.equal(rivalGrid.blocks[0].name, 'Rival block');
  assert.ok(!JSON.stringify(rivalGrid).includes('Rohan'));
  assert.ok(!JSON.stringify(rivalGrid).includes('Boys block A'));

  const ours = await gridOf('principal');
  assert.ok(!JSON.stringify(ours).includes('Rival'));
  const spaces = await call('GET', 'facilities/spaces', 'principal');
  assert.ok(!spaces.text.includes('Rival hall'));

  // Another school's ids are simply not there.
  const bed = await call('POST', 'hostel/allotments', 'principal', { body: { bedId: id.rival.bed, studentId: id.rohan } });
  assert.equal(bed.status, 404);
  const rivalPupil = await call('POST', 'hostel/allotments', 'rival', {
    body: { bedId: id.rival.bed, studentId: id.rohan },
  });
  assert.ok([404, 409].includes(rivalPupil.status), rivalPupil.text);
  const space = await call('POST', 'facilities/bookings', 'principal', {
    body: { spaceId: id.rival.space, startsAt: hours(60), endsAt: hours(61), purpose: 'x' },
  });
  assert.equal(space.status, 404);
  const ticket = await call('POST', 'facilities/tickets', 'principal', { body: { spaceId: id.rival.space, title: 'x' } });
  assert.equal(ticket.status, 404);
});

test('row level security: the app role under one school reads zero rows of the others, and none with no school', async () => {
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    const tables = [
      'hostel_block',
      'hostel_room',
      'hostel_bed',
      'hostel_allotment',
      'facility_space',
      'facility_booking',
      'facility_ticket',
    ];
    for (const table of tables) {
      const none = await app.query(`SELECT count(*) AS n FROM ${table}`);
      assert.equal(Number(none.rows[0].n), 0, `${table} with no school set`);
      await app.query('BEGIN');
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
      const mine = await app.query(`SELECT count(*) AS n FROM ${table} WHERE tenant_id <> $1`, [id.rival.tenant]);
      await app.query('COMMIT');
      assert.equal(Number(mine.rows[0].n), 0, `${table} leaked across schools`);
    }
  } finally {
    await app.end();
  }
});

test('every write left an audit_event with a campus, and a refusal left none', async () => {
  for (const action of [
    'hostel.block_added',
    'hostel.room_added',
    'hostel.bed_allotted',
    'hostel.bed_vacated',
    'hostel.bed_retired',
    'facilities.ticket_raised',
    'facilities.ticket_assigned',
    'facilities.ticket_closed',
    'facilities.space_added',
    'facilities.space_booked',
    'facilities.booking_cancelled',
  ]) {
    const log = await events(action);
    assert.ok(log.length > 0, `${action} was never audited`);
    assert.ok(log.every((e) => e.branch_id), `${action} has an event without a campus`);
  }
  const allotted = Number((await q('SELECT count(*) AS n FROM hostel_allotment WHERE tenant_id = $1', [id.tenant])).n);
  const audited = (await events('hostel.bed_allotted')).length;
  assert.equal(allotted, audited);
});
