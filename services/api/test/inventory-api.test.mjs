import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Inventory, over HTTP (S4-API-46).
 *
 * Two campuses, Main and East. The principal holds inventory A everywhere, the
 * Main storekeeper holds W at Main only, a teacher holds R, a parent holds no
 * inventory cell at all. A rival school proves that nothing crosses a tenant.
 *
 * Lost and damaged are recorded and written off, never charged: the tests look
 * for the movement and the stock, and that no invoice or payment row appeared.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_inventory_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'storekeeper', 'teacher', 'parent'];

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

  for (const who of PEOPLE) token[who] = await signIn('inventory-school', `${who.toLowerCase()}@inventory.example`);
  token.rival = await signIn('inventory-rival', 'rival@rival.example');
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
const stock = async (itemId) => q('SELECT on_hand, issued_out FROM inventory_item WHERE id = $1', [itemId]);
const movements = async (itemId, kind) =>
  (
    await owner.query(
      'SELECT kind, qty, reason, issue_id FROM inventory_movement WHERE item_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY id',
      [itemId, kind ?? null],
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
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('inventory-school', 'Inventory') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'inventory.example', PEOPLE));

  const klass = async (branchId) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
        [id.tenant, branchId],
      )
    ).id;
  const section = async (classId) =>
    (await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id.tenant, classId]))
      .id;
  const mainSection = await section(await klass(id.main));
  const eastSection = await section(await klass(id.east));
  const kid = async (no, name, branchId, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, branchId, no, name, sectionId],
      )
    ).id;
  id.ishita = await kid('ADM-1', 'Ishita Sharma', id.main, mainSection);
  id.rohan = await kid('ADM-2', 'Rohan Verma', id.main, mainSection);
  id.eastKid = await kid('ADM-3', 'Easter Kid', id.east, eastSection);
  id.iyer = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, 'EMP-9', 'R. Iyer', '2020-06-01') RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;

  const roles = {
    principal: await role(id.tenant, 'principal', { inventory: 'A' }),
    storekeeper: await role(id.tenant, 'storekeeper', { inventory: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { inventory: 'R' }),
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
  await grant('storekeeper', roles.storekeeper, id.main, null);
  await grant('teacher', roles.teacher, id.main, null);
  await grant('parent', roles.parent, null, { own_children: true });
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('inventory-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { inventory: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  id.rival.item = (
    await q(
      `INSERT INTO inventory_item (tenant_id, branch_id, name, on_hand)
       VALUES ($1, $2, 'Rival Secret Scrolls', 9) RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
  await q(`INSERT INTO inventory_supplier (tenant_id, branch_id, name) VALUES ($1, $2, 'Rival Suppliers')`, [
    id.rival.tenant,
    id.rival.branch,
  ]);
}

const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plusDays = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const addItem = async (who, body) => {
  const r = await call('POST', 'inventory/items', who, { body: { branchId: id.main, ...body } });
  assert.equal(r.status, 201, r.text);
  return r.body;
};
const receive = async (itemId, qty, extra = {}) => {
  const r = await call('POST', 'inventory/receipts', 'storekeeper', { body: { itemId, qty, ...extra } });
  assert.equal(r.status, 201, r.text);
  return r.body;
};

// ------------------------------------------------------------ items

test('a storekeeper adds items, a duplicate name is refused, and each add is audited', async () => {
  id.notebook = await addItem('storekeeper', { name: 'Notebook (A4)', category: 'Stationery', kind: 'consumable', reorderLevel: 20 });
  assert.equal(id.notebook.onHand, 0);
  assert.equal(id.notebook.unit, 'piece');
  id.maths = await addItem('storekeeper', { name: 'Maths Textbook 8', category: 'Books', unit: 'set', kind: 'returnable' });
  id.tablet = await addItem('storekeeper', { name: 'Tablet', kind: 'returnable', reorderLevel: 2 });
  id.chart = await addItem('storekeeper', { name: 'Wall chart', kind: 'consumable' });

  const clash = await call('POST', 'inventory/items', 'principal', {
    body: { branchId: id.main, name: '  notebook (a4) ', kind: 'consumable' },
  });
  assert.equal(clash.status, 409, clash.text);
  // The same name at the other campus is a different item.
  const east = await call('POST', 'inventory/items', 'principal', {
    body: { branchId: id.east, name: 'Notebook (A4)', kind: 'consumable' },
  });
  assert.equal(east.status, 201, east.text);
  id.eastNotebook = east.body;

  const added = await events('inventory.item_added');
  assert.equal(added.length, 5);
  assert.equal(added[0].entity_id, id.notebook.id);
  assert.equal(added[0].branch_id, id.main);
  assert.match(added[0].summary, /Notebook \(A4\)/);
});

test('a bad item is refused: no kind, a made-up kind, a negative reorder level, a blank name', async () => {
  for (const body of [
    { name: 'No kind' },
    { name: 'Bad kind', kind: 'perishable' },
    { name: 'Negative', kind: 'consumable', reorderLevel: -1 },
    { name: '   ', kind: 'consumable' },
  ]) {
    const r = await call('POST', 'inventory/items', 'storekeeper', { body: { branchId: id.main, ...body } });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('changing an item is audited with what it said before, and saving the same writes nothing', async () => {
  const same = await allEvents();
  const noop = await call('PATCH', `inventory/items/${id.chart.id}`, 'storekeeper', { body: { name: 'Wall chart' } });
  assert.equal(noop.status, 200, noop.text);
  assert.equal(await allEvents(), same);

  const r = await call('PATCH', `inventory/items/${id.chart.id}`, 'storekeeper', {
    body: { name: 'Wall chart (laminated)', reorderLevel: 3 },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.name, 'Wall chart (laminated)');
  const [event] = await events('inventory.item_changed');
  assert.equal(event.before.name, 'Wall chart');
  assert.equal(event.after.name, 'Wall chart (laminated)');
  id.chart = r.body;
});

// -------------------------------------------------------- suppliers

test('suppliers: add, name unique per campus, GSTIN shape checked, change audited', async () => {
  const added = await call('POST', 'inventory/suppliers', 'storekeeper', {
    body: { branchId: id.main, name: 'Sharma Stationers', phone: '98765 43210', gstin: '29abcde1234f1z5' },
  });
  assert.equal(added.status, 201, added.text);
  assert.equal(added.body.gstin, '29ABCDE1234F1Z5');
  id.supplier = added.body;

  const clash = await call('POST', 'inventory/suppliers', 'storekeeper', {
    body: { branchId: id.main, name: 'SHARMA stationers' },
  });
  assert.equal(clash.status, 409, clash.text);
  const bad = await call('POST', 'inventory/suppliers', 'storekeeper', {
    body: { branchId: id.main, name: 'Bad GST', gstin: 'NOT-A-GSTIN' },
  });
  assert.equal(bad.status, 400, bad.text);

  const changed = await call('PATCH', `inventory/suppliers/${id.supplier.id}`, 'storekeeper', {
    body: { phone: '', notes: 'Pays in 30 days' },
  });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.body.phone, null);
  assert.equal(changed.body.notes, 'Pays in 30 days');
  assert.equal((await events('inventory.supplier_added')).length, 1);
  const [event] = await events('inventory.supplier_changed');
  assert.equal(event.before.phone, '98765 43210');

  const list = await call('GET', 'inventory/suppliers', 'teacher', { query: { query: 'sharma' } });
  assert.deepEqual(list.body.items.map((s) => s.name), ['Sharma Stationers']);
});

// --------------------------------------------------------- receipts

test('receiving stock adds to what is on hand, keeps the cost in paise, and is audited', async () => {
  const movement = await receive(id.notebook.id, 100, {
    supplierId: id.supplier.id,
    billRef: 'INV-2291',
    unitCostPaise: 2500,
    idempotencyKey: 'rcpt-1',
  });
  assert.equal(movement.kind, 'received');
  assert.equal(movement.qty, 100);
  assert.equal(movement.unitCostPaise, 2500);
  assert.equal(movement.supplierName, 'Sharma Stationers');
  assert.equal((await stock(id.notebook.id)).on_hand, 100);
  id.rcpt1 = movement;

  const [event] = await events('inventory.received');
  assert.equal(event.entity_id, movement.id);
  assert.equal(event.after.onHand, 100);
  assert.match(event.summary, /100 Notebook \(A4\) received from Sharma Stationers, bill INV-2291/);

  await receive(id.tablet.id, 5);
  await receive(id.maths.id, 30);
  await receive(id.chart.id, 1);
});

test('a retried receipt returns the original and adds nothing; the same key with another body is 409', async () => {
  const before = await allEvents();
  const again = await call('POST', 'inventory/receipts', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 100, supplierId: id.supplier.id, billRef: 'INV-2291', unitCostPaise: 2500, idempotencyKey: 'rcpt-1' },
  });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.id, id.rcpt1.id);
  assert.equal((await stock(id.notebook.id)).on_hand, 100, 'stock rose once');
  assert.equal(await allEvents(), before);

  const different = await call('POST', 'inventory/receipts', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 7, idempotencyKey: 'rcpt-1' },
  });
  assert.equal(different.status, 409, different.text);
  assert.equal((await stock(id.notebook.id)).on_hand, 100);
});

test('receipts refuse a supplier from another campus, a future day, an item out of use, and zero', async () => {
  const eastSupplier = await call('POST', 'inventory/suppliers', 'principal', {
    body: { branchId: id.east, name: 'East Supplies' },
  });
  const wrongSupplier = await call('POST', 'inventory/receipts', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 1, supplierId: eastSupplier.body.id },
  });
  assert.equal(wrongSupplier.status, 404, wrongSupplier.text);
  const future = await call('POST', 'inventory/receipts', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 1, receivedOn: plusDays(3) },
  });
  assert.equal(future.status, 400, future.text);
  const zero = await call('POST', 'inventory/receipts', 'storekeeper', { body: { itemId: id.notebook.id, qty: 0 } });
  assert.equal(zero.status, 400);

  const spare = await addItem('storekeeper', { name: 'Retired stapler', kind: 'consumable' });
  await call('PATCH', `inventory/items/${spare.id}`, 'storekeeper', { body: { active: false } });
  const inactive = await call('POST', 'inventory/receipts', 'storekeeper', { body: { itemId: spare.id, qty: 1 } });
  assert.equal(inactive.status, 409, inactive.text);
  const listed = await call('GET', 'inventory/items', 'teacher');
  assert.ok(!listed.body.items.some((i) => i.id === spare.id), 'out of use is hidden by default');
  const withInactive = await call('GET', 'inventory/items', 'teacher', { query: { includeInactive: 'true' } });
  assert.ok(withInactive.body.items.some((i) => i.id === spare.id));
  assert.equal((await stock(id.notebook.id)).on_hand, 100);
});

// ----------------------------------------------------------- issues

test('a consumable given to a pupil is closed at once, takes stock, and refuses a due day', async () => {
  const withDue = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 2, studentId: id.ishita, dueOn: plusDays(5) },
  });
  assert.equal(withDue.status, 400, withDue.text);
  assert.equal((await stock(id.notebook.id)).on_hand, 100);

  const r = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 2, studentId: id.ishita, note: 'Term 2' },
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.state, 'closed');
  assert.equal(r.body.dueOn, null);
  assert.equal(r.body.holder.name, 'Ishita Sharma');
  assert.equal(r.body.holder.label, 'Grade 8 A');
  assert.equal(r.body.outstandingQty, 0);
  assert.deepEqual(await stock(id.notebook.id), { on_hand: 98, issued_out: 0 });
  id.notebookIssue = r.body;

  const [event] = await events('inventory.issued');
  assert.equal(event.entity_id, r.body.id);
  assert.match(event.summary, /2 Notebook \(A4\) given to Ishita Sharma/);
});

test('a consumable cannot be returned', async () => {
  const before = await allEvents();
  const r = await call('POST', `inventory/issues/${id.notebookIssue.id}/return`, 'storekeeper', { body: { returned: 1 } });
  assert.equal(r.status, 409, r.text);
  assert.equal((await stock(id.notebook.id)).on_hand, 98);
  assert.equal(await allEvents(), before);
});

test('a returnable needs a due day, and then stays held with the units counted as out', async () => {
  const none = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 3, studentId: id.rohan },
  });
  assert.equal(none.status, 400, none.text);
  const past = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 3, studentId: id.rohan, dueOn: plusDays(-1) },
  });
  assert.equal(past.status, 400, past.text);

  const r = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 3, studentId: id.rohan, dueOn: plusDays(30), idempotencyKey: 'tab-1' },
  });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.state, 'held');
  assert.equal(r.body.outstandingQty, 3);
  assert.equal(r.body.dueOn, plusDays(30));
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 2, issued_out: 3 });
  id.tabletIssue = r.body;
});

test('exactly one holder must be named', async () => {
  for (const holder of [{}, { studentId: id.ishita, staffId: id.iyer }, { studentId: id.ishita, room: 'Lab' }]) {
    const r = await call('POST', 'inventory/issues', 'storekeeper', {
      body: { itemId: id.notebook.id, qty: 1, ...holder },
    });
    assert.equal(r.status, 400, JSON.stringify(holder));
  }
});

test('short stock is refused with a sentence, and nothing changes', async () => {
  const before = await allEvents();
  const r = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 3, staffId: id.iyer, dueOn: plusDays(10) },
  });
  assert.equal(r.status, 409, r.text);
  assert.match(r.body.message, /^Only 2 Tablet left on this campus\.$/);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 2, issued_out: 3 });
  assert.equal(await allEvents(), before, 'a refused issue writes no audit event');
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_issue WHERE staff_id = $1', [id.iyer])).n, 0);
});

test('two counters issuing the last unit at once: exactly one wins and stock is zero, not negative', async () => {
  const [a, b] = await Promise.all([
    call('POST', 'inventory/issues', 'storekeeper', { body: { itemId: id.chart.id, qty: 1, studentId: id.ishita } }),
    call('POST', 'inventory/issues', 'principal', { body: { itemId: id.chart.id, qty: 1, studentId: id.rohan } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409], `${a.text} ${b.text}`);
  assert.equal((await stock(id.chart.id)).on_hand, 0);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_issue WHERE item_id = $1', [id.chart.id])).n, 1);
});

test('a retried issue returns the original and stock fell once; the same key with another body is 409', async () => {
  const before = await allEvents();
  const again = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 3, studentId: id.rohan, dueOn: plusDays(30), idempotencyKey: 'tab-1' },
  });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.id, id.tabletIssue.id);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 2, issued_out: 3 }, 'stock fell once');
  assert.equal(await allEvents(), before);

  const different = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.tablet.id, qty: 1, studentId: id.rohan, dueOn: plusDays(30), idempotencyKey: 'tab-1' },
  });
  assert.equal(different.status, 409, different.text);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 2, issued_out: 3 });

  // Two retries racing each other still make one issue.
  const key = { itemId: id.notebook.id, qty: 1, staffId: id.iyer, idempotencyKey: 'race-1' };
  const [x, y] = await Promise.all([
    call('POST', 'inventory/issues', 'storekeeper', { body: key }),
    call('POST', 'inventory/issues', 'storekeeper', { body: key }),
  ]);
  assert.deepEqual([x.status, y.status].sort(), [200, 201], `${x.text} ${y.text}`);
  assert.equal(x.body.id, y.body.id);
  assert.equal((await stock(id.notebook.id)).on_hand, 97);
});

test('a pupil at another campus, a made-up pupil, and an item out of use are refused', async () => {
  const east = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 1, studentId: id.eastKid },
  });
  assert.equal(east.status, 404, east.text);
  const nobody = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 1, studentId: randomUUID() },
  });
  assert.equal(nobody.status, 404);
  const spare = (await call('GET', 'inventory/items', 'principal', { query: { includeInactive: 'true', query: 'stapler' } })).body.items[0];
  const inactive = await call('POST', 'inventory/issues', 'storekeeper', { body: { itemId: spare.id, qty: 1, room: 'Office' } });
  assert.equal(inactive.status, 409, inactive.text);
  assert.equal((await stock(id.notebook.id)).on_hand, 97);
});

test('stock can be issued to a room and to staff, and holdings shows what each holds', async () => {
  const room = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.notebook.id, qty: 5, room: 'Physics lab' },
  });
  assert.equal(room.status, 201, room.text);
  assert.equal(room.body.holder.kind, 'room');
  const staff = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.maths.id, qty: 1, staffId: id.iyer, dueOn: plusDays(60) },
  });
  assert.equal(staff.status, 201, staff.text);

  const rohan = await call('GET', 'inventory/holdings', 'teacher', { query: { studentId: id.rohan } });
  assert.equal(rohan.status, 200);
  assert.equal(rohan.body.holder.name, 'Rohan Verma');
  assert.ok(rohan.body.items.some((i) => i.itemName === 'Tablet' && i.state === 'held'));
  const lab = await call('GET', 'inventory/holdings', 'teacher', { query: { room: 'physics LAB' } });
  assert.deepEqual(lab.body.items.map((i) => [i.itemName, i.qty]), [['Notebook (A4)', 5]]);
  const ishita = await call('GET', 'inventory/holdings', 'teacher', { query: { studentId: id.ishita } });
  assert.ok(ishita.body.items.some((i) => i.itemName === 'Notebook (A4)' && i.state === 'closed'), 'consumables given are listed');

  const nobody = await call('GET', 'inventory/holdings', 'teacher');
  assert.equal(nobody.status, 400);
  const two = await call('GET', 'inventory/holdings', 'teacher', { query: { studentId: id.rohan, room: 'x' } });
  assert.equal(two.status, 400);
});

// ----------------------------------------------------------- returns

test('returns: over-return refused, lost and damaged need a reason, and neither restores stock', async () => {
  const path = `inventory/issues/${id.tabletIssue.id}/return`;
  const nothing = await call('POST', path, 'storekeeper', { body: {} });
  assert.equal(nothing.status, 400, nothing.text);
  const noReason = await call('POST', path, 'storekeeper', { body: { lost: 1 } });
  assert.equal(noReason.status, 400, noReason.text);
  const over = await call('POST', path, 'storekeeper', { body: { returned: 2, lost: 2, reason: 'x' } });
  assert.equal(over.status, 409, over.text);
  assert.match(over.body.message, /Only 3 of this issue are still out/);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 2, issued_out: 3 });

  const part = await call('POST', path, 'storekeeper', {
    body: { returned: 1, lost: 1, reason: 'Left on the bus', idempotencyKey: 'ret-1' },
  });
  assert.equal(part.status, 201, part.text);
  assert.equal(part.body.state, 'held');
  assert.equal(part.body.outstandingQty, 1);
  assert.equal(part.body.lostQty, 1);
  // One went back on the shelf; the lost one did not.
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 3, issued_out: 1 });
  assert.deepEqual((await movements(id.tablet.id, 'lost')).map((m) => [m.qty, m.reason]), [[1, 'Left on the bus']]);
  assert.equal((await movements(id.tablet.id, 'returned')).length, 1);

  // A retry of that return changes nothing.
  const retry = await call('POST', path, 'storekeeper', {
    body: { returned: 1, lost: 1, reason: 'Left on the bus', idempotencyKey: 'ret-1' },
  });
  assert.equal(retry.status, 200, retry.text);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 3, issued_out: 1 });

  const last = await call('POST', path, 'storekeeper', { body: { damaged: 1, reason: 'Screen cracked' } });
  assert.equal(last.status, 201, last.text);
  assert.equal(last.body.state, 'closed');
  assert.equal(last.body.damagedQty, 1);
  assert.deepEqual(await stock(id.tablet.id), { on_hand: 3, issued_out: 0 });

  const again = await call('POST', path, 'storekeeper', { body: { returned: 1 } });
  assert.equal(again.status, 409, again.text);

  const returned = await events('inventory.returned');
  assert.equal(returned.length, 2);
  assert.equal(returned[0].reason, 'Left on the bus');
});

test('lost and damaged are never charged: no invoice or payment row exists', async () => {
  for (const table of ['invoice', 'payment']) {
    const { n } = await q(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [id.tenant]);
    assert.equal(n, 0, table);
  }
});

// ---------------------------------------------------------- overdue

test('overdue lists held returnables past their due day', async () => {
  await q(
    `INSERT INTO inventory_issue (tenant_id, branch_id, item_id, qty, student_id, issued_on, due_on, issued_by_label)
     VALUES ($1, $2, $3, 1, $4, $5, $6, 'seed')`,
    [id.tenant, id.main, id.maths.id, id.rohan, plusDays(-40), plusDays(-10)],
  );
  await q('UPDATE inventory_item SET on_hand = on_hand - 1, issued_out = issued_out + 1 WHERE id = $1', [id.maths.id]);
  const r = await call('GET', 'inventory/issues', 'teacher', { query: { state: 'held', overdue: 'true' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.items[0].overdue, true);
  assert.equal(r.body.items[0].holder.name, 'Rohan Verma');
  const all = await call('GET', 'inventory/issues', 'teacher', { query: { state: 'held' } });
  assert.equal(all.body.items.length, 2);
  assert.equal(all.body.items[0].overdue, true, 'soonest due first');
});

// ------------------------------------------- write-offs, corrections

test('a write-off needs inventory A, a reason, and cannot take stock below zero', async () => {
  const body = { itemId: id.notebook.id, qty: 4, reason: 'Water damage in the store room' };
  const w = await call('POST', 'inventory/write-offs', 'storekeeper', { body });
  assert.equal(w.status, 403, 'W is not enough');
  assert.equal((await stock(id.notebook.id)).on_hand, 92);

  const noReason = await call('POST', 'inventory/write-offs', 'principal', { body: { ...body, reason: ' ' } });
  assert.equal(noReason.status, 400, noReason.text);
  const tooMany = await call('POST', 'inventory/write-offs', 'principal', { body: { ...body, qty: 93 } });
  assert.equal(tooMany.status, 409, tooMany.text);
  assert.match(tooMany.body.message, /Only 92 Notebook \(A4\) on the shelf/);
  assert.equal((await stock(id.notebook.id)).on_hand, 92);

  const ok = await call('POST', 'inventory/write-offs', 'principal', { body });
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.body.kind, 'written_off');
  assert.equal((await stock(id.notebook.id)).on_hand, 88);
  const [event] = await events('inventory.written_off');
  assert.equal(event.reason, 'Water damage in the store room');
  assert.equal(event.before.onHand, 92);
  assert.equal(event.after.onHand, 88);
});

test('a correction sets the counted stock, records the signed difference, and is audited', async () => {
  const body = { itemId: id.notebook.id, countedQty: 90, reason: 'Annual stock-take' };
  assert.equal((await call('POST', 'inventory/corrections', 'storekeeper', { body })).status, 403);
  const up = await call('POST', 'inventory/corrections', 'principal', { body });
  assert.equal(up.status, 201, up.text);
  assert.equal(up.body.qty, 2);
  assert.equal((await stock(id.notebook.id)).on_hand, 90);
  const down = await call('POST', 'inventory/corrections', 'principal', { body: { ...body, countedQty: 85 } });
  assert.equal(down.body.qty, -5);
  assert.equal((await stock(id.notebook.id)).on_hand, 85);

  const same = await call('POST', 'inventory/corrections', 'principal', { body: { ...body, countedQty: 85 } });
  assert.equal(same.status, 409, same.text);
  const negative = await call('POST', 'inventory/corrections', 'principal', { body: { ...body, countedQty: -1 } });
  assert.equal(negative.status, 400);
  assert.equal((await events('inventory.corrected')).length, 2);
});

// ------------------------------------------------------ the ledger

test('movement rows cannot be updated or deleted, even by the owner', async () => {
  const { id: movementId } = await q('SELECT id FROM inventory_movement LIMIT 1');
  await assert.rejects(owner.query('UPDATE inventory_movement SET reason = $2 WHERE id = $1', [movementId, 'edited']), /only grows/);
  await assert.rejects(owner.query('DELETE FROM inventory_movement WHERE id = $1', [movementId]), /only grows/);
  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    await assert.rejects(appClient.query('DELETE FROM inventory_movement'), /permission denied|only grows/);
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }
});

test('the database itself keeps stock from going negative and an issue from being over-returned', async () => {
  await assert.rejects(owner.query('UPDATE inventory_item SET on_hand = -1 WHERE id = $1', [id.notebook.id]), /on_hand_floor/);
  await assert.rejects(
    owner.query('UPDATE inventory_issue SET returned_qty = qty + 1 WHERE id = $1', [id.tabletIssue.id]),
    /counts_within_qty|cannot be reopened|undone/,
  );
  await assert.rejects(
    owner.query(
      `INSERT INTO inventory_issue (tenant_id, branch_id, item_id, qty, issued_on, issued_by_label)
       VALUES ($1, $2, $3, 1, now(), 'x')`,
      [id.tenant, id.main, id.notebook.id],
    ),
    /check constraint/,
  );
});

test('movements list newest first, filter by item, kind and dates, and page by cursor', async () => {
  const all = await call('GET', 'inventory/movements', 'teacher', { query: { itemId: id.notebook.id, limit: 3 } });
  assert.equal(all.status, 200, all.text);
  assert.equal(all.body.items.length, 3);
  assert.ok(all.body.nextCursor);
  assert.equal(all.body.items[0].kind, 'corrected');
  const next = await call('GET', 'inventory/movements', 'teacher', {
    query: { itemId: id.notebook.id, limit: 3, cursor: all.body.nextCursor },
  });
  const ids = [...all.body.items, ...next.body.items].map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, 'no row twice across pages');

  const writeOffs = await call('GET', 'inventory/movements', 'teacher', { query: { kind: 'written_off' } });
  assert.deepEqual(writeOffs.body.items.map((m) => m.qty), [4]);
  const none = await call('GET', 'inventory/movements', 'teacher', { query: { from: plusDays(1) } });
  assert.equal(none.body.items.length, 0);
  assert.equal((await call('GET', 'inventory/movements', 'teacher', { query: { cursor: 'nonsense' } })).status, 400);
  assert.equal((await call('GET', 'inventory/movements', 'teacher', { query: { from: '2026-02-30' } })).status, 400);
});

// --------------------------------------------------- reorder, summary

test('the reorder list holds items at or under their level, and the summary counts them', async () => {
  // Notebook is at 85 of 20; Tablet has 3 of 2; Wall chart has 0 of 3.
  let reorder = await call('GET', 'inventory/reorder', 'teacher');
  assert.equal(reorder.status, 200, reorder.text);
  assert.deepEqual(reorder.body.items.map((i) => i.name), ['Wall chart (laminated)']);
  assert.equal(reorder.body.items[0].branchName, 'Main');

  await call('POST', 'inventory/write-offs', 'principal', { body: { itemId: id.tablet.id, qty: 1, reason: 'Retired' } });
  reorder = await call('GET', 'inventory/reorder', 'teacher');
  assert.deepEqual(reorder.body.items.map((i) => i.name).sort(), ['Tablet', 'Wall chart (laminated)']);
  assert.ok(reorder.body.items.every((i) => i.low));

  const low = await call('GET', 'inventory/items', 'teacher', { query: { lowStock: 'true' } });
  assert.equal(low.body.items.length, 2);
  const returnables = await call('GET', 'inventory/items', 'teacher', { query: { kind: 'returnable', query: 'tab' } });
  assert.deepEqual(returnables.body.items.map((i) => i.name), ['Tablet']);

  const summary = await call('GET', 'inventory/summary', 'principal');
  assert.equal(summary.status, 200, summary.text);
  const main = summary.body.campuses.find((c) => c.branchId === id.main);
  const east = summary.body.campuses.find((c) => c.branchId === id.east);
  assert.equal(main.lowStock, 2);
  assert.equal(main.returnablesOut, 2, 'the staff textbook and the overdue one');
  assert.equal(main.overdueIssues, 1);
  assert.equal(main.writtenOffThisYear, 5);
  assert.equal(main.lostOrDamagedThisYear, 2);
  assert.equal(summary.body.total.items, main.items + east.items);
});

// ------------------------------------------------------ permissions

test('no cell, or R only, cannot write; the parent cannot even read', async () => {
  const writes = [
    ['POST', 'inventory/items', { branchId: id.main, name: 'X', kind: 'consumable' }],
    ['PATCH', `inventory/items/${id.notebook.id}`, { name: 'Y' }],
    ['POST', 'inventory/suppliers', { branchId: id.main, name: 'Z' }],
    ['POST', 'inventory/receipts', { itemId: id.notebook.id, qty: 1 }],
    ['POST', 'inventory/issues', { itemId: id.notebook.id, qty: 1, room: 'Lab' }],
    ['POST', `inventory/issues/${id.tabletIssue.id}/return`, { returned: 1 }],
    ['POST', 'inventory/write-offs', { itemId: id.notebook.id, qty: 1, reason: 'x' }],
    ['POST', 'inventory/corrections', { itemId: id.notebook.id, countedQty: 1, reason: 'x' }],
  ];
  const before = await allEvents();
  for (const [method, path, body] of writes) {
    assert.equal((await call(method, path, 'teacher', { body })).status, 403, `teacher ${method} ${path}`);
    assert.equal((await call(method, path, 'parent', { body })).status, 403, `parent ${method} ${path}`);
  }
  for (const path of ['items', 'suppliers', 'movements', 'issues', 'reorder', 'summary']) {
    assert.equal((await call('GET', `inventory/${path}`, 'parent')).status, 403, `parent GET ${path}`);
    assert.equal((await call('GET', `inventory/${path}`, 'teacher')).status, 200, `teacher GET ${path}`);
  }
  assert.equal((await call('GET', 'inventory/items', null)).status, 401);
  assert.equal(await allEvents(), before);
});

test('a storekeeper granted Main only cannot touch East', async () => {
  const items = await call('GET', 'inventory/items', 'storekeeper');
  assert.ok(items.body.items.every((i) => i.branchId === id.main));
  const east = await call('POST', 'inventory/items', 'storekeeper', {
    body: { branchId: id.east, name: 'East only', kind: 'consumable' },
  });
  assert.equal(east.status, 403, east.text);
  const receipt = await call('POST', 'inventory/receipts', 'storekeeper', { body: { itemId: id.eastNotebook.id, qty: 5 } });
  assert.equal(receipt.status, 403, receipt.text);
  const issue = await call('POST', 'inventory/issues', 'storekeeper', {
    body: { itemId: id.eastNotebook.id, qty: 1, studentId: id.eastKid },
  });
  assert.equal(issue.status, 403, issue.text);
  assert.equal((await stock(id.eastNotebook.id)).on_hand, 0);
  const asked = await call('GET', 'inventory/items', 'storekeeper', { query: { branchId: id.east } });
  assert.deepEqual(asked.body.items, []);
});

// -------------------------------------------------- audit, atomically

test('if the audit write fails, the movement rolls back with it', async () => {
  const before = { stock: (await stock(id.notebook.id)).on_hand, movements: (await movements(id.notebook.id)).length };
  await q(`CREATE FUNCTION inventory_test_refuse() RETURNS trigger AS $$
           BEGIN RAISE EXCEPTION 'audit refused for the test'; END; $$ LANGUAGE plpgsql`);
  await q(`CREATE TRIGGER inventory_test_refuse BEFORE INSERT ON audit_event
           FOR EACH ROW WHEN (NEW.action = 'inventory.received') EXECUTE FUNCTION inventory_test_refuse()`);
  try {
    const r = await call('POST', 'inventory/receipts', 'storekeeper', { body: { itemId: id.notebook.id, qty: 10 } });
    assert.equal(r.status, 500, r.text);
  } finally {
    await q('DROP TRIGGER inventory_test_refuse ON audit_event');
    await q('DROP FUNCTION inventory_test_refuse()');
  }
  assert.equal((await stock(id.notebook.id)).on_hand, before.stock, 'stock did not rise');
  assert.equal((await movements(id.notebook.id)).length, before.movements, 'no movement was kept');
});

test('every mutation left an audit event', async () => {
  for (const action of [
    'inventory.item_added',
    'inventory.item_changed',
    'inventory.supplier_added',
    'inventory.supplier_changed',
    'inventory.received',
    'inventory.issued',
    'inventory.returned',
    'inventory.written_off',
    'inventory.corrected',
  ]) {
    assert.ok((await events(action)).length > 0, action);
  }
});

// ----------------------------------------------------- cross-tenant

test('another school sees none of this school’s inventory, and this school none of theirs', async () => {
  for (const path of ['items', 'suppliers', 'movements', 'issues', 'reorder']) {
    const { status, body } = await call('GET', `inventory/${path}`, 'rival', { query: path === 'items' ? { includeInactive: 'true' } : {} });
    assert.equal(status, 200, path);
    const rows = JSON.stringify(body);
    assert.doesNotMatch(rows, /Notebook|Tablet|Sharma|Ishita|Physics lab/, path);
  }
  const theirs = await call('GET', 'inventory/items', 'rival');
  assert.deepEqual(theirs.body.items.map((i) => i.name), ['Rival Secret Scrolls']);
  const mine = await call('GET', 'inventory/items', 'principal', { query: { query: 'Rival' } });
  assert.equal(mine.body.items.length, 0);
  const summary = await call('GET', 'inventory/summary', 'rival');
  assert.equal(summary.body.total.items, 1);

  // Their principal cannot receive into, issue from, write off, or return ours; ours cannot touch theirs.
  const calls = [
    call('POST', 'inventory/receipts', 'rival', { body: { itemId: id.notebook.id, qty: 5 } }),
    call('POST', 'inventory/issues', 'rival', { body: { itemId: id.notebook.id, qty: 1, room: 'Lab' } }),
    call('POST', 'inventory/write-offs', 'rival', { body: { itemId: id.notebook.id, qty: 1, reason: 'x' } }),
    call('POST', `inventory/issues/${id.tabletIssue.id}/return`, 'rival', { body: { returned: 1 } }),
    call('PATCH', `inventory/items/${id.notebook.id}`, 'rival', { body: { name: 'Stolen' } }),
    call('POST', 'inventory/receipts', 'principal', { body: { itemId: id.rival.item, qty: 5 } }),
    call('POST', 'inventory/issues', 'principal', { body: { itemId: id.rival.item, qty: 1, room: 'Lab' } }),
  ];
  for (const r of await Promise.all(calls)) assert.equal(r.status, 404, r.text);
  const into = await call('POST', 'inventory/items', 'rival', {
    body: { branchId: id.main, name: 'Intruder', kind: 'consumable' },
  });
  assert.equal(into.status, 403);
  assert.equal((await q("SELECT count(*)::int AS n FROM inventory_item WHERE name IN ('Intruder', 'Stolen')")).n, 0);
  assert.equal((await q('SELECT on_hand FROM inventory_item WHERE id = $1', [id.rival.item])).on_hand, 9);
});

test('row level security, not the service, keeps the tables apart', async () => {
  const pool = new pg.Client({ connectionString: appUrl.toString() });
  await pool.connect();
  const tables = ['inventory_item', 'inventory_supplier', 'inventory_issue', 'inventory_movement'];
  try {
    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    for (const table of tables) {
      const { rows } = await pool.query(`SELECT tenant_id FROM ${table}`);
      assert.ok(rows.every((r) => r.tenant_id === id.rival.tenant), `${table} leaked another school’s rows`);
    }
    // A write naming another school is refused by the policy, not by the service.
    await assert.rejects(
      pool.query(`INSERT INTO inventory_item (tenant_id, branch_id, name) VALUES ($1, $2, 'Smuggled')`, [id.tenant, id.main]),
      /row-level security|violates/,
    );
    await pool.query('ROLLBACK');

    await pool.query('BEGIN');
    await pool.query("SELECT set_config('app.tenant_id', '', true)");
    for (const table of tables) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table}`);
      assert.equal(rows.length, 0, `${table} shows rows with no tenant`);
    }
    await pool.query('ROLLBACK');
  } finally {
    await pool.end();
  }
});
