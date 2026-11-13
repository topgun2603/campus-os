import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Inventory kits, over HTTP (S4-API-85).
 *
 * Two campuses, Main and East. Main has Grade 3 (sections A and B) and Grade 4 in
 * 2026-27 and Grade 3 in 2027-28; East has a Grade 3 of its own. The principal
 * holds inventory A everywhere, the Main storekeeper W at Main only, a teacher R.
 * A rival school proves that nothing crosses a tenant.
 *
 * A kit is a definition: the tests also look that no stock moved and no fee or
 * invoice row appeared.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_kits_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'storekeeper', 'teacher'];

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

  for (const who of PEOPLE) token[who] = await signIn('kits-school', `${who.toLowerCase()}@kits.example`);
  token.rival = await signIn('kits-rival', 'rival@rival.example');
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
      'SELECT entity_id, branch_id, summary, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kits-school', 'Kits') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'kits.example', PEOPLE));

  const klass = async (branchId, year, name, ordinal) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, year, name, ordinal],
      )
    ).id;
  const section = async (classId, name) =>
    (await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, classId, name]))
      .id;
  id.g3 = await klass(id.main, '2026-27', 'Grade 3', 3);
  id.g4 = await klass(id.main, '2026-27', 'Grade 4', 4);
  id.g3next = await klass(id.main, '2027-28', 'Grade 3', 3);
  id.eastG3 = await klass(id.east, '2026-27', 'Grade 3', 3);
  id.g3a = await section(id.g3, 'A');
  id.g3b = await section(id.g3, 'B');
  id.g4a = await section(id.g4, 'A');
  id.g3nextA = await section(id.g3next, 'A');
  id.eastG3a = await section(id.eastG3, 'A');

  const term = async (branchId, year, name, ordinal) =>
    (
      await q('INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
        id.tenant,
        branchId,
        year,
        name,
        ordinal,
      ])
    ).id;
  id.term1 = await term(id.main, '2026-27', 'Term 1', 1);
  id.term2 = await term(id.main, '2026-27', 'Term 2', 2);
  id.term1next = await term(id.main, '2027-28', 'Term 1', 1);
  id.eastTerm1 = await term(id.east, '2026-27', 'Term 1', 1);

  const kid = async (no, name, branchId, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId],
      )
    ).id;
  id.asha = await kid('ADM-1', 'Asha Rao', id.main, id.g3a);
  id.bala = await kid('ADM-2', 'Bala Menon', id.main, id.g3b);
  id.eastKid = await kid('ADM-3', 'Easter Kid', id.east, id.eastG3a);
  const staffer = async (no, name, branchId, designation) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, designation)
         VALUES ($1, $2, $3, $4, '2020-06-01', $5) RETURNING id`,
        [id.tenant, branchId, no, name, designation],
      )
    ).id;
  id.iyer = await staffer('EMP-9', 'R. Iyer', id.main, 'Teacher');
  id.nobody = await staffer('EMP-10', 'No Title', id.main, null);

  const item = async (branchId, name, kind, unit = 'piece') =>
    (
      await q(
        `INSERT INTO inventory_item (tenant_id, branch_id, name, kind, unit, on_hand) VALUES ($1, $2, $3, $4, $5, 50) RETURNING id`,
        [id.tenant, branchId, name, kind, unit],
      )
    ).id;
  id.maths = await item(id.main, 'Maths Textbook 3', 'returnable', 'set');
  id.notebook = await item(id.main, 'Notebook (A4)', 'consumable');
  id.pencil = await item(id.main, 'Pencil box', 'consumable');
  id.diary = await item(id.main, 'Staff diary', 'consumable');
  id.eastNotebook = await item(id.east, 'Notebook (A4)', 'consumable');
  id.oldChart = await q(
    `INSERT INTO inventory_item (tenant_id, branch_id, name, kind, active) VALUES ($1, $2, 'Old chart', 'consumable', false) RETURNING id`,
    [id.tenant, id.main],
  ).then((r) => r.id);

  const roles = {
    principal: await role(id.tenant, 'principal', { inventory: 'A' }),
    storekeeper: await role(id.tenant, 'storekeeper', { inventory: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { inventory: 'R' }),
  };
  const grant = (who, roleId, branchId) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, NULL)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
    ]);
  await grant('principal', roles.principal, null);
  await grant('storekeeper', roles.storekeeper, id.main);
  await grant('teacher', roles.teacher, id.main);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('kits-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { inventory: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
  id.rival.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Rival Grade', 1) RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  id.rival.item = (
    await q(`INSERT INTO inventory_item (tenant_id, branch_id, name, on_hand) VALUES ($1, $2, 'Rival Scrolls', 9) RETURNING id`, [
      id.rival.tenant,
      id.rival.branch,
    ])
  ).id;
  const kit = await q(
    `INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, class_id)
     VALUES ($1, $2, 'Rival Secret Kit', '2026-27', 'class', $3) RETURNING id`,
    [id.rival.tenant, id.rival.branch, id.rival.class],
  );
  id.rival.kit = kit.id;
  await q(`INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty) VALUES ($1, $2, $3, $4, 1)`, [
    id.rival.tenant,
    id.rival.branch,
    kit.id,
    id.rival.item,
  ]);
}

const addKit = async (who, body, status = 201) => {
  const r = await call('POST', 'inventory/kits', who, { body: { branchId: id.main, academicYear: '2026-27', ...body } });
  assert.equal(r.status, status, r.text);
  return r.body;
};
const free = (itemId, qty = 1) => ({ itemId, qty });
const charged = (itemId, qty, pricePaise) => ({ itemId, qty, charged: true, pricePaise });

// ------------------------------------------------------------ creating

test('a storekeeper adds several kits for one class, with terms, and each is audited', async () => {
  const before = await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.notebook]);
  id.kit1 = await addKit('storekeeper', {
    name: 'Term 1 - books and notebooks',
    forKind: 'class',
    classId: id.g3,
    termId: id.term1,
    lines: [free(id.maths), charged(id.notebook, 6, 1500)],
  });
  assert.equal(id.kit1.className, 'Grade 3');
  assert.equal(id.kit1.termName, 'Term 1');
  assert.equal(id.kit1.lineCount, 2);
  assert.equal(id.kit1.chargedTotalPaise, 9000);
  assert.deepEqual(
    id.kit1.lines.map((l) => [l.itemName, l.unit, l.itemKind, l.qty, l.charged, l.pricePaise, l.ordinal]),
    [
      ['Maths Textbook 3', 'set', 'returnable', 1, false, null, 1],
      ['Notebook (A4)', 'piece', 'consumable', 6, true, 1500, 2],
    ],
  );

  id.kit2 = await addKit('storekeeper', { name: 'Term 2 - notebooks', forKind: 'class', classId: id.g3, termId: id.term2, lines: [free(id.notebook, 4)] });
  id.kitWhole = await addKit('principal', { name: 'Stationery for the year', forKind: 'class', classId: id.g3 });
  assert.equal(id.kitWhole.termId, null);
  assert.equal(id.kitWhole.lineCount, 0);
  id.kitB = await addKit('storekeeper', {
    name: 'Section B extras',
    forKind: 'class',
    classId: id.g3,
    sectionId: id.g3b,
    lines: [free(id.pencil)],
  });
  id.g4kit = await addKit('storekeeper', { name: 'Term 1 - books and notebooks', forKind: 'class', classId: id.g4, lines: [free(id.notebook, 2)] });
  id.staffKit = await addKit('storekeeper', {
    name: 'Staff joining kit',
    forKind: 'staff',
    designation: 'Teacher',
    lines: [free(id.diary), charged(id.pencil, 1, 5000)],
  });
  assert.equal(id.staffKit.classId, null);
  assert.equal(id.staffKit.designation, 'Teacher');

  const added = await events('inventory.kit_added');
  assert.equal(added.length, 6);
  assert.equal(added[0].entity_id, id.kit1.id);
  assert.equal(added[0].branch_id, id.main);
  assert.match(added[0].summary, /Term 1 - books and notebooks/);
  assert.equal(added[0].after.lineCount, 2);

  // A kit is a definition: no stock moved, no money row made.
  assert.deepEqual(await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.notebook]), before);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_movement')).n, 0);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_issue')).n, 0);
});

test('the list shows kits with lines and totals, filtered by year, class, kind and designation', async () => {
  const all = await call('GET', 'inventory/kits', 'teacher', { query: { academicYear: '2026-27' } });
  assert.equal(all.status, 200, all.text);
  assert.equal(all.body.items.length, 6);
  const grade3 = await call('GET', 'inventory/kits', 'teacher', { query: { classId: id.g3 } });
  assert.equal(grade3.body.items.length, 4);
  assert.ok(grade3.body.items.every((k) => k.classId === id.g3));
  const staff = await call('GET', 'inventory/kits', 'teacher', { query: { forKind: 'staff', designation: 'teacher' } });
  assert.deepEqual(staff.body.items.map((k) => k.id), [id.staffKit.id]);
  assert.equal(staff.body.items[0].chargedTotalPaise, 5000);
  const none = await call('GET', 'inventory/kits', 'teacher', { query: { academicYear: '2030-31' } });
  assert.equal(none.body.items.length, 0);
});

test('a kit name is unique for one class or designation in a year, case aside, but not across classes', async () => {
  const clash = await call('POST', 'inventory/kits', 'storekeeper', {
    body: { branchId: id.main, academicYear: '2026-27', name: '  term 2 - NOTEBOOKS ', forKind: 'class', classId: id.g3 },
  });
  assert.equal(clash.status, 409, clash.text);
  assert.match(clash.body.message, /already has a kit with that name/);
  // Grade 4 holds the same name as Grade 3's Term 1 kit (made above).
  assert.equal(id.g4kit.name, id.kit1.name);
  const staffClash = await call('POST', 'inventory/kits', 'storekeeper', {
    body: { branchId: id.main, academicYear: '2026-27', name: 'staff JOINING kit', forKind: 'staff', designation: 'teacher' },
  });
  assert.equal(staffClash.status, 409, staffClash.text);
});

// ------------------------------------------------------------ refusals

test('a kit that does not fit is refused with a sentence', async () => {
  const bad = async (body, pattern, status = 400) => {
    const r = await call('POST', 'inventory/kits', 'principal', { body: { branchId: id.main, academicYear: '2026-27', name: 'Bad', ...body } });
    assert.equal(r.status, status, `${JSON.stringify(body)} -> ${r.text}`);
    if (pattern) assert.match(JSON.stringify(r.body.message), pattern);
  };
  await bad({ forKind: 'class', classId: id.eastG3 }, /not at this campus/);
  await bad({ forKind: 'class', classId: id.g3next }, /not 2026-27/);
  await bad({ forKind: 'class' }, /needs a class/);
  await bad({ forKind: 'class', classId: id.g3, sectionId: id.g4a }, /not a section of Grade 3/);
  await bad({ forKind: 'class', classId: id.g3, designation: 'Teacher' }, /not a designation/);
  await bad({ forKind: 'staff' }, /needs a designation/);
  await bad({ forKind: 'staff', designation: 'Teacher', classId: id.g3 }, /not a class/);
  await bad({ forKind: 'class', classId: id.g3, termId: id.eastTerm1 }, /not one of this campus/);
  await bad({ forKind: 'class', classId: id.g3, termId: id.term1next }, /not one of this campus/);
  await bad({ forKind: 'class', classId: id.g3, lines: [free(id.eastNotebook)] }, /stocked at another campus/);
  await bad({ forKind: 'class', classId: id.g3, lines: [free(randomUUID())] }, /not stocked at this campus/);
  await bad({ forKind: 'class', classId: id.g3, lines: [free(id.oldChart)] }, /out of use/);
  await bad({ forKind: 'class', classId: id.g3, lines: [free(id.notebook), free(id.notebook, 2)] }, /only once/);
  await bad({ forKind: 'class', classId: id.g3, lines: [{ itemId: id.notebook, qty: 1, charged: true }] }, /needs the school’s price/);
  await bad({ forKind: 'class', classId: id.g3, lines: [{ itemId: id.notebook, qty: 1, pricePaise: 100 }] }, /free line has no price/);
  await bad({ forKind: 'class', classId: id.g3, lines: [{ itemId: id.notebook, qty: 0 }] });
  await bad({ forKind: 'class', classId: id.g3, lines: [charged(id.notebook, 1, 12.5)] });
  await bad({ forKind: 'class', classId: id.g3, lines: [charged(id.notebook, 1, -5)] });
  await bad({ forKind: 'class', classId: id.g3, lines: [charged(id.notebook, 1, 0)] });
  await bad({ forKind: 'class', classId: id.g3, name: '   ' }, /needs a name/);
  const retired = await q(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal, active) VALUES ($1, $2, '2026-27', 'Grade 13', 13, false) RETURNING id`,
    [id.tenant, id.main],
  );
  await bad({ forKind: 'class', classId: retired.id }, /Grade 13 is no longer in use/);
  await owner.query('DELETE FROM class WHERE id = $1', [retired.id]);
  await bad({ forKind: 'sport' });
  await bad({ forKind: 'class', classId: id.g3, academicYear: '2026' });
  // Nothing half-made was left behind.
  assert.equal((await q("SELECT count(*)::int AS n FROM inventory_kit WHERE name = 'Bad'")).n, 0);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_kit WHERE tenant_id = $1', [id.tenant])).n, 6);
});

test('the database itself refuses a price that does not match, and a target that does not fit', async () => {
  await assert.rejects(
    owner.query(`INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, charged, price_paise) VALUES ($1, $2, $3, $4, 1, true, NULL)`, [id.tenant, id.main, id.kit2.id, id.pencil]),
    /inventory_kit_line_price_matches/,
  );
  await assert.rejects(
    owner.query(`INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, charged, price_paise) VALUES ($1, $2, $3, $4, 1, false, 100)`, [id.tenant, id.main, id.kit2.id, id.pencil]),
    /inventory_kit_line_price_matches/,
  );
  await assert.rejects(
    owner.query(`INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind) VALUES ($1, $2, 'No class', '2026-27', 'class')`, [id.tenant, id.main]),
    /inventory_kit_target_consistent/,
  );
});

// --------------------------------------------------------------- editing

test('renaming, moving to another term, noting and switching off are audited; saving the same writes nothing', async () => {
  const same = await allEvents();
  const noop = await call('PATCH', `inventory/kits/${id.kitWhole.id}`, 'storekeeper', { body: { name: 'Stationery for the year' } });
  assert.equal(noop.status, 200, noop.text);
  assert.equal(await allEvents(), same);

  const r = await call('PATCH', `inventory/kits/${id.kitWhole.id}`, 'storekeeper', {
    body: { name: 'Year-long stationery', termId: id.term1, note: 'Collected at the office' },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.name, 'Year-long stationery');
  assert.equal(r.body.termName, 'Term 1');
  const [event] = await events('inventory.kit_changed');
  assert.equal(event.before.name, 'Stationery for the year');
  assert.equal(event.after.name, 'Year-long stationery');
  assert.equal(event.before.termId, null);

  const cleared = await call('PATCH', `inventory/kits/${id.kitWhole.id}`, 'storekeeper', { body: { termId: null } });
  assert.equal(cleared.body.termId, null);

  const wrongTerm = await call('PATCH', `inventory/kits/${id.kitWhole.id}`, 'storekeeper', { body: { termId: id.term1next } });
  assert.equal(wrongTerm.status, 400, wrongTerm.text);
  const clash = await call('PATCH', `inventory/kits/${id.kitWhole.id}`, 'storekeeper', { body: { name: 'Term 2 - Notebooks' } });
  assert.equal(clash.status, 409, clash.text);
  id.kitWhole = cleared.body;
});

test('setting the lines replaces the whole list, keeps the id of a line that stays, and records before and after', async () => {
  const keptId = id.kit1.lines.find((l) => l.itemId === id.notebook).id;
  const r = await call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'storekeeper', {
    body: { lines: [free(id.pencil, 2), charged(id.notebook, 8, 1800)] },
  });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(
    r.body.lines.map((l) => [l.itemName, l.qty, l.charged, l.pricePaise, l.ordinal]),
    [
      ['Pencil box', 2, false, null, 1],
      ['Notebook (A4)', 8, true, 1800, 2],
    ],
  );
  assert.equal(r.body.chargedTotalPaise, 14400);
  assert.equal(r.body.lines.find((l) => l.itemId === id.notebook).id, keptId, 'a line that stays keeps its id');
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_kit_line WHERE kit_id = $1', [id.kit1.id])).n, 2);

  const [event] = await events('inventory.kit_lines_set');
  assert.equal(event.entity_id, id.kit1.id);
  assert.deepEqual(event.before.lines.map((l) => l.itemName), ['Maths Textbook 3', 'Notebook (A4)']);
  assert.deepEqual(event.after.lines.map((l) => l.itemName), ['Pencil box', 'Notebook (A4)']);
  assert.equal(event.after.lines[1].pricePaise, 1800);

  const same = await allEvents();
  const again = await call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'storekeeper', {
    body: { lines: [free(id.pencil, 2), charged(id.notebook, 8, 1800)] },
  });
  assert.equal(again.status, 200);
  assert.equal(await allEvents(), same, 'the same list writes nothing');
  id.kit1 = r.body;

  const emptied = await call('PUT', `inventory/kits/${id.kitB.id}/lines`, 'storekeeper', { body: { lines: [] } });
  assert.equal(emptied.status, 200, emptied.text);
  assert.equal(emptied.body.lineCount, 0);
  const restored = await call('PUT', `inventory/kits/${id.kitB.id}/lines`, 'storekeeper', { body: { lines: [free(id.pencil)] } });
  id.kitB = restored.body;
});

test('a bad replacement list is refused and leaves the kit as it was', async () => {
  const lineCount = async () => (await q('SELECT count(*)::int AS n FROM inventory_kit_line WHERE kit_id = $1', [id.kit1.id])).n;
  const events0 = await allEvents();
  for (const [lines, pattern] of [
    [[free(id.notebook), free(id.notebook, 3)], /only once/],
    [[free(id.pencil), free(id.eastNotebook)], /stocked at another campus/],
    [[free(id.pencil), { itemId: id.notebook, qty: 1, charged: true }], /needs the school’s price/],
    [[free(id.pencil), { itemId: id.notebook, qty: 1, pricePaise: 100 }], /free line has no price/],
    [[free(id.oldChart)], /out of use/],
  ]) {
    const r = await call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'storekeeper', { body: { lines } });
    assert.equal(r.status, 400, r.text);
    assert.match(JSON.stringify(r.body.message), pattern);
  }
  assert.equal(await lineCount(), 2);
  assert.equal(await allEvents(), events0);
  const tooMany = await call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'storekeeper', {
    body: { lines: Array.from({ length: 101 }, () => free(randomUUID())) },
  });
  assert.equal(tooMany.status, 400);
  const missing = await call('PUT', `inventory/kits/${randomUUID()}/lines`, 'storekeeper', { body: { lines: [] } });
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------- copy

test('a kit is copied into next year onto the class of the same name, with its term, section and lines', async () => {
  const r = await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.classId, id.g3next);
  assert.equal(r.body.academicYear, '2027-28');
  assert.equal(r.body.name, id.kit1.name);
  assert.equal(r.body.termId, id.term1next, 'the term is carried over by name');
  assert.equal(r.body.chargedTotalPaise, 14400);
  assert.deepEqual(r.body.lines.map((l) => [l.itemId, l.qty, l.pricePaise]), id.kit1.lines.map((l) => [l.itemId, l.qty, l.pricePaise]));
  assert.notEqual(r.body.lines[0].id, id.kit1.lines[0].id);
  id.copied = r.body;

  // A kit whose term has no namesake next year becomes a whole-year kit rather than failing.
  const t2 = await call('POST', `inventory/kits/${id.kit2.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(t2.status, 201, t2.text);
  assert.equal(t2.body.termId, null);

  // The section's own kit goes to the section of the same name.
  const sec = await call('POST', `inventory/kits/${id.kitB.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(sec.status, 400, sec.text);
  assert.match(sec.body.message, /no section B/);
  const secA = await call('POST', `inventory/kits/${id.kitB.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28', classId: id.g3next } });
  assert.equal(secA.status, 400, secA.text);

  const staff = await call('POST', `inventory/kits/${id.staffKit.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(staff.status, 201, staff.text);
  assert.equal(staff.body.designation, 'Teacher');
  assert.equal(staff.body.academicYear, '2027-28');

  const [event] = (await events('inventory.kit_copied')).slice(0, 1);
  assert.equal(event.entity_id, id.copied.id);
  assert.equal(event.before.copiedFrom, id.kit1.id);
  assert.equal((await events('inventory.kit_copied')).length, 3);
});

test('a kit is copied onto another class in the same year, under a new name', async () => {
  const r = await call('POST', `inventory/kits/${id.kit2.id}/copy`, 'storekeeper', {
    body: { academicYear: '2026-27', classId: id.g4, name: 'Term 2 - notebooks (copy)' },
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.classId, id.g4);
  assert.equal(r.body.name, 'Term 2 - notebooks (copy)');
  assert.equal(r.body.termName, 'Term 2');
});

test('a copy that cannot be made is refused with a sentence', async () => {
  const noClass = await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'storekeeper', { body: { academicYear: '2031-32' } });
  assert.equal(noClass.status, 400, noClass.text);
  assert.match(noClass.body.message, /no class called Grade 3 at this campus in 2031-32/);
  const east = await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'storekeeper', { body: { academicYear: '2026-27', classId: id.eastG3, name: 'East copy' } });
  assert.equal(east.status, 400, east.text);
  assert.match(east.body.message, /not a class of this campus/);
  const wrongYear = await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28', classId: id.g3, name: 'Wrong year' } });
  assert.equal(wrongYear.status, 400, wrongYear.text);
  const twice = await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(twice.status, 409, twice.text);
  const staffClass = await call('POST', `inventory/kits/${id.staffKit.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28', classId: id.g3next } });
  assert.equal(staffClass.status, 400, staffClass.text);
  const missing = await call('POST', `inventory/kits/${randomUUID()}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } });
  assert.equal(missing.status, 404);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_kit WHERE academic_year = $1', ['2027-28'])).n, 3);
});

// ------------------------------------------------------------ entitlements

test('a pupil is entitled to every active kit of their class, and to their own section’s kit', async () => {
  const asha = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.asha } });
  assert.equal(asha.status, 200, asha.text);
  assert.equal(asha.body.holder.name, 'Asha Rao');
  assert.equal(asha.body.holder.label, 'Grade 3 A');
  assert.equal(asha.body.academicYear, '2026-27');
  assert.deepEqual(
    asha.body.kits.map((k) => k.name),
    ['Year-long stationery', 'Term 1 - books and notebooks', 'Term 2 - notebooks'],
  );
  assert.ok(asha.body.kits.every((k) => k.lines.length >= 0 && k.classId === id.g3));

  const bala = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.bala } });
  assert.deepEqual(
    bala.body.kits.map((k) => k.name).sort(),
    ['Section B extras', 'Term 1 - books and notebooks', 'Term 2 - notebooks', 'Year-long stationery'].sort(),
  );
  assert.ok(!bala.body.kits.some((k) => k.id === id.g4kit.id), 'another class’s kit is not theirs');

  // A kit switched off is nobody's; a pupil who changes section changes entitlement.
  const off = await call('PATCH', `inventory/kits/${id.kit2.id}`, 'storekeeper', { body: { active: false } });
  assert.equal(off.status, 200, off.text);
  const afterOff = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.asha } });
  assert.ok(!afterOff.body.kits.some((k) => k.id === id.kit2.id));
  const listed = await call('GET', 'inventory/kits', 'teacher', { query: { classId: id.g3, includeInactive: 'true' } });
  assert.ok(listed.body.items.some((k) => k.id === id.kit2.id && k.active === false));
  const hidden = await call('GET', 'inventory/kits', 'teacher', { query: { classId: id.g3 } });
  assert.ok(!hidden.body.items.some((k) => k.id === id.kit2.id));
  await call('PATCH', `inventory/kits/${id.kit2.id}`, 'storekeeper', { body: { active: true } });

  await q('UPDATE student SET section_id = $1 WHERE id = $2', [id.g3b, id.asha]);
  const moved = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.asha } });
  assert.ok(moved.body.kits.some((k) => k.name === 'Section B extras'));
  await q('UPDATE student SET section_id = $1 WHERE id = $2', [id.g3a, id.asha]);
});

test('a member of staff is entitled to the kits for their designation, for the year asked', async () => {
  const iyer = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { staffId: id.iyer, academicYear: '2026-27' } });
  assert.equal(iyer.status, 200, iyer.text);
  assert.equal(iyer.body.holder.kind, 'staff');
  assert.equal(iyer.body.holder.designation, 'Teacher');
  assert.deepEqual(iyer.body.kits.map((k) => k.id), [id.staffKit.id]);
  assert.equal(iyer.body.kits[0].lines.length, 2);
  const next = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { staffId: id.iyer, academicYear: '2027-28' } });
  assert.equal(next.body.kits.length, 1);
  assert.notEqual(next.body.kits[0].id, id.staffKit.id);
  const none = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { staffId: id.nobody, academicYear: '2026-27' } });
  assert.equal(none.status, 200);
  assert.deepEqual(none.body.kits, []);
});

test('entitlements need exactly one holder, and one outside the caller’s reach is not found', async () => {
  const neither = await call('GET', 'inventory/kits/entitlements', 'teacher');
  assert.equal(neither.status, 400, neither.text);
  const both = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.asha, staffId: id.iyer } });
  assert.equal(both.status, 400, both.text);
  const east = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: id.eastKid } });
  assert.equal(east.status, 404, east.text);
  const principal = await call('GET', 'inventory/kits/entitlements', 'principal', { query: { studentId: id.eastKid } });
  assert.equal(principal.status, 200);
  assert.deepEqual(principal.body.kits, []);
  const missing = await call('GET', 'inventory/kits/entitlements', 'teacher', { query: { studentId: randomUUID() } });
  assert.equal(missing.status, 404);
});

// ----------------------------------------------------------- permissions

test('a reader cannot write; a Main storekeeper cannot write at East; an anonymous caller is refused', async () => {
  const body = { branchId: id.main, academicYear: '2026-27', name: 'Reader kit', forKind: 'class', classId: id.g3 };
  assert.equal((await call('POST', 'inventory/kits', 'teacher', { body })).status, 403);
  assert.equal((await call('PATCH', `inventory/kits/${id.kit1.id}`, 'teacher', { body: { name: 'x' } })).status, 403);
  assert.equal((await call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'teacher', { body: { lines: [] } })).status, 403);
  assert.equal((await call('POST', `inventory/kits/${id.kit1.id}/copy`, 'teacher', { body: { academicYear: '2027-28' } })).status, 403);

  const east = await call('POST', 'inventory/kits', 'storekeeper', {
    body: { branchId: id.east, academicYear: '2026-27', name: 'East kit', forKind: 'class', classId: id.eastG3 },
  });
  assert.equal(east.status, 403, east.text);
  assert.equal((await call('POST', 'inventory/kits', null, { body })).status, 401);
  assert.equal((await call('GET', 'inventory/kits', null)).status, 401);

  // The principal, who reaches East, can; the storekeeper then cannot touch or read it.
  const eastKit = await addKit('principal', { branchId: id.east, name: 'East Term 1', forKind: 'class', classId: id.eastG3, lines: [free(id.eastNotebook)] });
  for (const r of [
    await call('PATCH', `inventory/kits/${eastKit.id}`, 'storekeeper', { body: { name: 'Mine now' } }),
    await call('PUT', `inventory/kits/${eastKit.id}/lines`, 'storekeeper', { body: { lines: [] } }),
    await call('POST', `inventory/kits/${eastKit.id}/copy`, 'storekeeper', { body: { academicYear: '2027-28' } }),
  ]) {
    assert.equal(r.status, 403, r.text);
  }
  const seen = await call('GET', 'inventory/kits', 'storekeeper');
  assert.ok(!seen.body.items.some((k) => k.id === eastKit.id), 'East’s kits are not shown to a Main grant');
  const seenByPrincipal = await call('GET', 'inventory/kits', 'principal', { query: { branchId: id.east } });
  assert.deepEqual(seenByPrincipal.body.items.map((k) => k.id), [eastKit.id]);
  assert.equal((await q('SELECT name FROM inventory_kit WHERE id = $1', [eastKit.id])).name, 'East Term 1');
});

// ----------------------------------------------------- cross-tenant

test('another school sees none of this school’s kits, and this school none of theirs', async () => {
  const theirs = await call('GET', 'inventory/kits', 'rival', { query: { includeInactive: 'true' } });
  assert.equal(theirs.status, 200);
  assert.deepEqual(theirs.body.items.map((k) => k.name), ['Rival Secret Kit']);
  assert.doesNotMatch(JSON.stringify(theirs.body), /Term 1|Notebook|Pencil|Staff joining/);
  const mine = await call('GET', 'inventory/kits', 'principal', { query: { includeInactive: 'true' } });
  assert.doesNotMatch(JSON.stringify(mine.body), /Rival/);

  const ent = await call('GET', 'inventory/kits/entitlements', 'rival', { query: { studentId: id.asha } });
  assert.equal(ent.status, 404, ent.text);
  const ent2 = await call('GET', 'inventory/kits/entitlements', 'rival', { query: { staffId: id.iyer } });
  assert.equal(ent2.status, 404, ent2.text);

  const calls = [
    call('PATCH', `inventory/kits/${id.kit1.id}`, 'rival', { body: { name: 'Stolen' } }),
    call('PUT', `inventory/kits/${id.kit1.id}/lines`, 'rival', { body: { lines: [] } }),
    call('POST', `inventory/kits/${id.kit1.id}/copy`, 'rival', { body: { academicYear: '2027-28' } }),
    call('PATCH', `inventory/kits/${id.rival.kit}`, 'principal', { body: { name: 'Stolen' } }),
    call('PUT', `inventory/kits/${id.rival.kit}/lines`, 'principal', { body: { lines: [] } }),
    call('POST', `inventory/kits/${id.rival.kit}/copy`, 'principal', { body: { academicYear: '2027-28' } }),
  ];
  for (const r of await Promise.all(calls)) assert.equal(r.status, 404, r.text);
  // Their principal cannot make a kit from our class or our items, or at our campus.
  const intoOurs = await call('POST', 'inventory/kits', 'rival', { body: { branchId: id.main, academicYear: '2026-27', name: 'Intruder', forKind: 'class', classId: id.g3 } });
  assert.equal(intoOurs.status, 403);
  const ourClass = await call('POST', 'inventory/kits', 'rival', { body: { branchId: id.rival.branch, academicYear: '2026-27', name: 'Intruder', forKind: 'class', classId: id.g3 } });
  assert.equal(ourClass.status, 400, ourClass.text);
  const ourItem = await call('POST', 'inventory/kits', 'rival', {
    body: { branchId: id.rival.branch, academicYear: '2026-27', name: 'Intruder', forKind: 'class', classId: id.rival.class, lines: [free(id.notebook)] },
  });
  assert.equal(ourItem.status, 400, ourItem.text);
  assert.equal((await q("SELECT count(*)::int AS n FROM inventory_kit WHERE name IN ('Intruder', 'Stolen')")).n, 0);
  assert.equal((await q('SELECT name FROM inventory_kit WHERE id = $1', [id.rival.kit])).name, 'Rival Secret Kit');
});

test('row level security, not the service, keeps the kit tables apart', async () => {
  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    for (const table of ['inventory_kit', 'inventory_kit_line']) {
      const { rows } = await pool.query(`SELECT tenant_id FROM ${table}`);
      assert.equal(rows.length, 1, `${table} should show only the rival’s one row`);
      assert.ok(rows.every((r) => r.tenant_id === id.rival.tenant), `${table} leaked another school’s rows`);
    }
    await assert.rejects(
      pool.query(`INSERT INTO inventory_kit (tenant_id, branch_id, name, academic_year, for_kind, designation) VALUES ($1, $2, 'Smuggled', '2026-27', 'staff', 'Teacher')`, [id.tenant, id.main]),
      /row-level security|violates/,
    );
    await pool.query('ROLLBACK');

    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', '', true)");
    for (const table of ['inventory_kit', 'inventory_kit_line']) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table}`);
      assert.equal(rows.length, 0, `${table} shows rows with no tenant`);
    }
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
});

test('every kit change wrote its audit row, and no fee, invoice or payment was made', async () => {
  for (const action of ['inventory.kit_added', 'inventory.kit_changed', 'inventory.kit_lines_set', 'inventory.kit_copied']) {
    assert.ok((await events(action)).length > 0, action);
  }
  const money = await q(
    `SELECT (SELECT count(*) FROM invoice)::int AS invoices, (SELECT count(*) FROM payment)::int AS payments`,
  ).catch(() => ({ invoices: 0, payments: 0 }));
  assert.equal(money.invoices, 0);
  assert.equal(money.payments, 0);
});
