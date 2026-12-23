import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Library racks, over HTTP (S4-API-135): the racks of a campus, the rack and
 * shelf each copy stands on, and where that place shows - the catalogue, a
 * loan, the import, the stock check.
 *
 * Main and East campuses. The principal holds library A everywhere, the Main
 * librarian W at Main, a teacher R at Main, the East librarian W at East. A
 * rival school proves nothing crosses a tenant. Every write is looked for in
 * the audit trail.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_racks_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'librarian', 'teacher', 'eastLibrarian'];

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

  for (const who of PEOPLE) token[who] = await signIn('library-school', `${who.toLowerCase()}@library.example`);
  token.rival = await signIn('library-rival', 'rival@rival.example');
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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('library-school', 'Library') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'library.example', PEOPLE));
  const section = async (branchId, className, ordinal) => {
    const { id: classId } = await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', $3, $4) RETURNING id`,
      [id.tenant, branchId, className, ordinal],
    );
    id[`class${ordinal}`] = classId;
    return (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId])).id;
  };
  const eight = await section(id.main, 'Grade 8', 8);
  const nine = await section(id.main, 'Grade 9', 9);
  const kid = async (no, name, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.main, no, name, sectionId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', eight);
  id.rohan = await kid('ADM-2', 'Rohan Verma', eight);
  id.meera = await kid('ADM-3', '=Meera Nair', nine);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const roles = {
    principal: await role(id.tenant, 'principal', { library: 'A' }),
    librarian: await role(id.tenant, 'librarian', { library: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { library: 'R' }),
  };
  const grant = (who, roleId, branchId) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
    ]);
  await grant('principal', roles.principal, null);
  await grant('librarian', roles.librarian, id.main);
  await grant('teacher', roles.teacher, id.main);
  await grant('eastLibrarian', roles.librarian, id.east);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('library-rival', 'Rival') RETURNING id")).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { library: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
}

const rack = (body, who = 'librarian') => call('POST', 'library/racks', who, { body: { branchId: id.main, ...body } });
const copyOf = (titleView, accessionNo) => titleView.copies.find((c) => c.accessionNo === accessionNo);

// ---------------------------------------------------------------- racks

test('a librarian puts up racks at their campus; codes are unique there in any case, and read as painted', async () => {
  const a1 = await rack({ code: 'A1', name: 'Fiction, English', shelves: 6 });
  assert.equal(a1.status, 201, a1.text);
  assert.deepEqual(
    { code: a1.body.code, name: a1.body.name, shelves: a1.body.shelves, retired: a1.body.retired, copies: a1.body.copies },
    { code: 'A1', name: 'Fiction, English', shelves: 6, retired: false, copies: 0 },
  );
  id.a1 = a1.body.id;
  id.a10 = (await rack({ code: 'A10' })).body.id;
  id.a2 = (await rack({ code: 'A2', shelves: 3 })).body.id;
  id.eastRack = (await rack({ branchId: id.east, code: 'E1' }, 'eastLibrarian')).body.id;

  const twice = await rack({ code: 'a1' });
  assert.equal(twice.status, 409);
  assert.match(twice.body.message, /already a rack a1/);
  assert.equal((await rack({ branchId: id.east, code: 'A1' }, 'eastLibrarian')).status, 201, 'the same code at another campus is another rack');

  assert.equal((await rack({ code: 'Z9' }, 'teacher')).status, 403, 'R reads racks, it does not put them up');
  assert.equal((await rack({ code: 'Z9' }, 'eastLibrarian')).status, 403, 'not at a campus the grant does not reach');
  assert.equal((await rack({ code: 'no good!' })).status, 400);
  assert.equal((await rack({ code: 'Z9', shelves: 31 })).status, 400);

  const list = await call('GET', 'library/racks', 'teacher', { query: { branchId: id.main } });
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.body.items.map((r) => r.code), ['A1', 'A2', 'A10'], 'A2 before A10');
  const added = await events('library.rack_added');
  assert.equal(added.length, 5);
  assert.match(added[0].summary, /Rack A1 \(Fiction, English\) was put up, with 6 shelves/);
});

test('copies are catalogued onto a rack and shelf of their own campus, and the catalogue says where they stand', async () => {
  const made = await call('POST', 'library/titles', 'librarian', {
    body: {
      branchId: id.main,
      title: 'Malgudi Days',
      copies: [
        { accessionNo: 'MD-1', rackId: id.a1, shelf: 2 },
        { accessionNo: 'MD-2', rackId: id.a1 },
        { accessionNo: 'MD-3' },
      ],
    },
  });
  assert.equal(made.status, 201, made.text);
  id.malgudi = made.body;
  assert.deepEqual(
    made.body.copies.map((c) => [c.accessionNo, c.rackCode, c.shelf]),
    [['MD-1', 'A1', 2], ['MD-2', 'A1', null], ['MD-3', null, null]],
  );
  assert.equal(copyOf(made.body, 'MD-1').rackId, id.a1);

  const high = await call('POST', `library/titles/${made.body.id}/copies`, 'librarian', {
    body: { copies: [{ accessionNo: 'MD-4', rackId: id.a1, shelf: 7 }] },
  });
  assert.equal(high.status, 400);
  assert.match(high.body.message, /Rack A1 has 6 shelves, not 7/);
  const away = await call('POST', `library/titles/${made.body.id}/copies`, 'librarian', {
    body: { copies: [{ accessionNo: 'MD-4', rackId: id.eastRack }] },
  });
  assert.equal(away.status, 400);
  assert.match(away.body.message, /not at this campus/);
  const loose = await call('POST', `library/titles/${made.body.id}/copies`, 'librarian', {
    body: { copies: [{ accessionNo: 'MD-4', shelf: 2 }] },
  });
  assert.equal(loose.status, 400);
  assert.match(loose.body.message, /a shelf needs a rack/);

  id.wings = (
    await call('POST', 'library/titles', 'librarian', {
      body: { branchId: id.main, title: 'Wings of Fire', copies: [{ accessionNo: 'WF-1' }, { accessionNo: 'WF-2' }] },
    })
  ).body;
});

test('copies move to a rack and shelf in one audited change, and a copy already there is left alone', async () => {
  const move = (body, who = 'librarian') => call('PUT', 'library/copies/location', who, { body });
  const ids = id.wings.copies.map((c) => c.id);
  const moved = await move({ copyIds: ids, rackId: id.a2, shelf: 1 });
  assert.equal(moved.status, 200, moved.text);
  assert.equal(moved.body.moved, 2);
  assert.deepEqual(moved.body.titles[0].copies.map((c) => [c.rackCode, c.shelf]), [['A2', 1], ['A2', 1]]);
  const shelved = await events('library.copies_shelved');
  assert.equal(shelved.length, 1);
  assert.equal(shelved[0].summary, '2 copies were put on rack A2, shelf 1');
  assert.equal(shelved[0].entity_id, id.a2);
  assert.deepEqual(shelved[0].before.places['WF-1'], { rackId: null, shelf: null });

  const again = await move({ copyIds: ids, rackId: id.a2, shelf: 1 });
  assert.equal(again.body.moved, 0);
  assert.equal((await events('library.copies_shelved')).length, 1, 'nothing moved, nothing audited');

  assert.equal((await move({ copyIds: ids, rackId: null, shelf: 2 })).status, 400, 'a shelf needs a rack');
  const tooHigh = await move({ copyIds: ids, rackId: id.a2, shelf: 4 });
  assert.equal(tooHigh.status, 400);
  assert.match(tooHigh.body.message, /Rack A2 has 3 shelves, not 4/);
  const east = await move({ copyIds: ids, rackId: id.eastRack });
  assert.equal(east.status, 400);
  assert.match(east.body.message, /another campus/);
  assert.equal((await move({ copyIds: ids, rackId: id.a1 }, 'teacher')).status, 403);
  assert.equal((await move({ copyIds: ids, rackId: id.eastRack }, 'eastLibrarian')).status, 403, 'East cannot reach Main’s copies');
  assert.equal((await move({ copyIds: [randomUUID()], rackId: id.a1 })).status, 404);

  const off = await move({ copyIds: [copyOf(id.malgudi, 'MD-2').id], rackId: null });
  assert.equal(off.status, 200);
  assert.equal(copyOf(off.body.titles[0], 'MD-2').rackCode, null);
  assert.match((await events('library.copies_shelved'))[1].summary, /Copy MD-2 was taken off its rack/);
});

test('the catalogue filters by rack and by copies on no rack, and each rack counts what stands on it', async () => {
  const titles = (query) => call('GET', 'library/titles', 'teacher', { query: { branchId: id.main, ...query } });
  assert.deepEqual((await titles({ rackId: id.a2 })).body.items.map((t) => t.title), ['Wings of Fire']);
  assert.deepEqual((await titles({ rackId: id.a1 })).body.items.map((t) => t.title), ['Malgudi Days']);
  assert.deepEqual((await titles({ unshelved: 'true' })).body.items.map((t) => t.title), ['Malgudi Days'], 'MD-2 and MD-3');

  const list = (await call('GET', 'library/racks', 'teacher', { query: { branchId: id.main } })).body;
  const count = Object.fromEntries(list.items.map((r) => [r.code, [r.copies, r.available]]));
  assert.deepEqual(count, { A1: [1, 1], A2: [2, 2], A10: [0, 0] });
  assert.equal(list.unshelved, 2);
});

test('a loan names the rack its copy goes back on, and so does the return', async () => {
  const lent = await call('POST', 'library/loans', 'librarian', { body: { accessionNo: 'WF-1', studentId: id.ishita } });
  assert.equal(lent.status, 201, lent.text);
  assert.deepEqual([lent.body.rackCode, lent.body.shelf], ['A2', 1]);
  const loans = await call('GET', 'library/loans', 'teacher', { query: { branchId: id.main } });
  assert.equal(loans.body.items.find((l) => l.id === lent.body.id).rackCode, 'A2');
  const back = await call('POST', `library/loans/${lent.body.id}/return`, 'librarian', { body: {} });
  assert.deepEqual([back.body.rackCode, back.body.shelf], ['A2', 1]);
  const list = (await call('GET', 'library/racks', 'teacher', { query: { branchId: id.main } })).body;
  assert.equal(list.items.find((r) => r.code === 'A2').available, 2);
});

test('racks are renamed and resized, never under a book, and retired only once empty', async () => {
  const patch = (rackId, body, who = 'librarian') => call('PATCH', `library/racks/${rackId}`, who, { body });
  const renamed = await patch(id.a10, { code: 'B1', name: 'Biography' });
  assert.equal(renamed.status, 200, renamed.text);
  assert.deepEqual([renamed.body.code, renamed.body.name], ['B1', 'Biography']);
  assert.equal((await patch(id.a10, { code: 'a1' })).status, 409, 'a code the campus has');

  assert.equal((await patch(id.a1, { shelves: 2 })).status, 200, 'MD-1 stands on shelf 2, so 2 is enough');
  const under = await patch(id.a1, { shelves: 1 });
  assert.equal(under.status, 409);
  assert.match(under.body.message, /move them first/);

  const busy = await patch(id.a2, { retired: true });
  assert.equal(busy.status, 409);
  assert.match(busy.body.message, /Rack A2 still holds 2 copies/);
  await call('PUT', 'library/copies/location', 'librarian', {
    body: { copyIds: id.wings.copies.map((c) => c.id), rackId: id.a1, shelf: 1 },
  });
  const retired = await patch(id.a2, { retired: true });
  assert.equal(retired.status, 200, retired.text);
  assert.equal(retired.body.retired, true);

  const live = (await call('GET', 'library/racks', 'teacher', { query: { branchId: id.main } })).body.items.map((r) => r.code);
  assert.deepEqual(live, ['A1', 'B1']);
  const all = (await call('GET', 'library/racks', 'teacher', { query: { branchId: id.main, retired: 'true' } })).body.items;
  assert.deepEqual(all.map((r) => r.code), ['A1', 'A2', 'B1']);
  const onRetired = await call('PUT', 'library/copies/location', 'librarian', {
    body: { copyIds: id.wings.copies.map((c) => c.id), rackId: id.a2 },
  });
  assert.equal(onRetired.status, 409);
  assert.match(onRetired.body.message, /retired/);

  assert.equal((await patch(id.a2, { retired: false })).body.retired, false, 'brought back');
  assert.equal((await patch(id.a1, { name: 'Fiction' }, 'teacher')).status, 403);
  assert.equal((await patch(randomUUID(), { name: 'x' })).status, 404);

  assert.equal((await events('library.rack_retired')).length, 1);
  const changed = await events('library.rack_changed');
  assert.ok(changed.some((e) => e.before.code === 'A10' && e.after.code === 'B1'));
  const noop = changed.length;
  assert.equal((await patch(id.a1, { name: 'Fiction' })).status, 200);
  assert.equal((await patch(id.a1, { name: 'Fiction' })).status, 200);
  assert.equal((await events('library.rack_changed')).length, noop + 1, 'saving what is there writes nothing');
});

test('the import shelves each row by rack code, and refuses a code the campus has no rack for', async () => {
  const rows = [
    { title: 'Godaan', accessionNo: 'GD-1', rack: 'b1', shelf: 1 },
    { title: 'Godaan', accessionNo: 'GD-2', rack: 'Q7' },
    { title: 'Godaan', accessionNo: 'GD-3', rack: 'A1', shelf: 9 },
    { title: 'Godaan', accessionNo: 'GD-4', shelf: 1 },
  ];
  const dry = await call('POST', 'library/import', 'librarian', { body: { branchId: id.main, dryRun: true, rows } });
  assert.equal(dry.status, 200, dry.text);
  assert.deepEqual(
    dry.body.rows.map((r) => r.reason),
    [null, 'There is no rack Q7 at this campus: add it first.', 'Rack A1 has 2 shelves, not 9.', 'A shelf needs a rack.'],
  );
  const real = await call('POST', 'library/import', 'librarian', { body: { branchId: id.main, rows: [rows[0], { title: 'Godaan', accessionNo: 'GD-5' }] } });
  assert.equal(real.status, 200, real.text);
  assert.equal(real.body.imported, true);
  const placed = await q("SELECT r.code, c.shelf FROM library_copy c JOIN library_rack r ON r.id = c.rack_id WHERE c.accession_no = 'GD-1'");
  assert.deepEqual(placed, { code: 'B1', shelf: 1 }, 'a rack code in any case');
  assert.equal((await q("SELECT rack_id FROM library_copy WHERE accession_no = 'GD-5'")).rack_id, null);
});

test('the stock check lists what is missing rack by rack, each with its place', async () => {
  const started = await call('POST', 'library/stock-checks', 'librarian', { body: { branchId: id.main } });
  assert.equal(started.status, 201, started.text);
  const scan = await call('POST', `library/stock-checks/${started.body.id}/scan`, 'librarian', { body: { accessionNo: 'GD-1' } });
  assert.equal(scan.status, 200, scan.text);
  const check = await call('GET', `library/stock-checks/${started.body.id}`, 'librarian');
  const missing = check.body.missingCopies.map((c) => [c.accessionNo, c.rackCode, c.shelf]);
  assert.deepEqual(missing.slice(0, 3), [['MD-1', 'A1', 2], ['WF-1', 'A1', 1], ['WF-2', 'A1', 1]].sort((a, b) => (a[2] - b[2]) || a[0].localeCompare(b[0])));
  assert.deepEqual(missing.at(-1)[1], null, 'copies on no rack come last');
  await call('POST', `library/stock-checks/${started.body.id}/close`, 'librarian', { body: { markMissingLost: false } });
});

test('the database itself keeps a copy on its own campus’s racks, and on a shelf its rack has', async () => {
  const md1 = copyOf(id.malgudi, 'MD-1').id;
  await assert.rejects(owner.query('UPDATE library_copy SET rack_id = $2 WHERE id = $1', [md1, id.eastRack]), /library_copy_rack_fk/);
  await assert.rejects(owner.query('UPDATE library_copy SET shelf = 5 WHERE id = $1', [md1]), /has no shelf 5/);
  await assert.rejects(owner.query('UPDATE library_copy SET rack_id = NULL WHERE id = $1', [md1]), /library_copy_shelf_on_a_rack/);
  await assert.rejects(owner.query('DELETE FROM library_rack WHERE id = $1', [id.a10]), /violates foreign key|permission denied|still referenced/);
});

test('another school sees no rack of ours, and moves no copy of ours', async () => {
  const theirs = await call('GET', 'library/racks', 'rival');
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.items, []);
  assert.equal(theirs.body.unshelved, 0);
  assert.equal((await call('PATCH', `library/racks/${id.a1}`, 'rival', { body: { name: 'Mine' } })).status, 404);
  assert.equal(
    (await call('PUT', 'library/copies/location', 'rival', { body: { copyIds: [copyOf(id.malgudi, 'MD-1').id], rackId: null } })).status,
    404,
  );
  assert.equal((await call('GET', 'library/titles', 'rival', { query: { rackId: id.a1 } })).body.total, 0);
  const rivalRack = await call('POST', 'library/racks', 'rival', { body: { branchId: id.main, code: 'X1' } });
  assert.equal(rivalRack.status, 403, 'our campus is not theirs to put a rack up in');
});

test('without a sign-in, nothing', async () => {
  assert.equal((await call('GET', 'library/racks', null)).status, 401);
  assert.equal((await call('POST', 'library/racks', null, { body: { branchId: id.main, code: 'Q1' } })).status, 401);
  assert.equal((await call('PUT', 'library/copies/location', null, { body: { copyIds: [randomUUID()], rackId: null } })).status, 401);
});
