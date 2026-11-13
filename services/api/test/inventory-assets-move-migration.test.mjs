import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Migration 0282 moves the library's non-book stock into Inventory (S4-WEB-36).
 *
 * The database is migrated to 0281, given equipment lines the way the library's
 * assets tab left them, and migrated on. What must hold:
 *
 * - each inventory_asset line becomes a returnable inventory_item on its own
 *   campus, in its category or "Equipment", with the name kept;
 * - on_hand is what worked, and the ledger says how: the whole total received,
 *   the part that did not work written off with its reason, so the movements
 *   add up to the count;
 * - a name already taken on that campus (in any case) keeps both, the moved
 *   line called "<name> (asset)", and "(asset 2)" when that is taken too;
 * - the same name at another campus or another school is not a collision;
 * - an empty line becomes an item with nothing on hand and no movements;
 * - inventory_asset is gone, and row level security is forced on again.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_assets_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;

let owner;
let before;
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  // Everything before 0282: the database the library's assets tab ran on.
  before = await mkdtemp(join(tmpdir(), 'campus-os-0281-'));
  for (const f of await readdir(MIGRATIONS)) {
    if (f.endsWith('.sql') && f < '0282') await cp(join(MIGRATIONS, f), join(before, f));
  }
  await migrate({ databaseUrl: ownerUrl.toString(), dir: before });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const tenant = async (slug) =>
    (await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ($1, $1, 'school') RETURNING id", [slug])).rows[0].id;
  const branch = async (tenantId, code) =>
    (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code]))
      .rows[0].id;
  id.alpha = await tenant('alpha');
  id.bravo = await tenant('bravo');
  id.main = await branch(id.alpha, 'MAIN');
  id.east = await branch(id.alpha, 'EAST');
  id.bravoMain = await branch(id.bravo, 'MAIN');

  const asset = async (tenantId, branchId, name, category, total, working) =>
    owner.query(
      `INSERT INTO inventory_asset (tenant_id, branch_id, name, category, location, total_qty, working_qty)
       VALUES ($1, $2, $3, $4, 'Physics lab', $5, $6)`,
      [tenantId, branchId, name, category, total, working],
    );
  await asset(id.alpha, id.main, 'Lab microscopes', 'Science', 20, 18);
  await asset(id.alpha, id.main, 'Projectors', null, 14, 14);
  await asset(id.alpha, id.main, 'Broken stools', '  ', 5, 0);
  await asset(id.alpha, id.main, 'Spare desks', 'Furniture', 0, 0);
  await asset(id.alpha, id.east, 'Lab microscopes', 'Science', 4, 4);
  await asset(id.bravo, id.bravoMain, 'Lab microscopes', 'Science', 7, 6);

  // Already an item at Main: the same name in another case and with stray spaces,
  // and the name the first collision would take.
  const item = (name) =>
    owner.query(
      `INSERT INTO inventory_item (tenant_id, branch_id, name, kind, on_hand) VALUES ($1, $2, $3, 'consumable', 1)`,
      [id.alpha, id.main, name],
    );
  await item(' projectors');
  await item('Spare desks');
  await item('Spare desks (asset)');

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
});

test.after(async () => {
  await owner?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const itemNamed = async (tenantId, branchId, name) =>
  (
    await owner.query('SELECT * FROM inventory_item WHERE tenant_id = $1 AND branch_id = $2 AND name = $3', [
      tenantId,
      branchId,
      name,
    ])
  ).rows[0];
const movementsOf = async (itemId) =>
  (await owner.query('SELECT * FROM inventory_movement WHERE item_id = $1 ORDER BY id', [itemId])).rows;

test('the asset table is gone', async () => {
  const { rows } = await owner.query("SELECT to_regclass('inventory_asset') AS t");
  assert.equal(rows[0].t, null);
});

test('a line becomes a returnable item on its campus, with its category and on hand = working', async () => {
  const micro = await itemNamed(id.alpha, id.main, 'Lab microscopes');
  assert.ok(micro, 'the name is kept');
  assert.equal(micro.kind, 'returnable');
  assert.equal(micro.category, 'Science');
  assert.equal(micro.unit, 'piece');
  assert.equal(micro.on_hand, 18, 'what worked');
  assert.equal(micro.issued_out, 0);
  assert.equal(micro.reorder_level, 0);
  assert.equal(micro.active, true);
});

test('the ledger opens with the whole total received and the part that did not work written off', async () => {
  const micro = await itemNamed(id.alpha, id.main, 'Lab microscopes');
  const moves = await movementsOf(micro.id);
  assert.deepEqual(
    moves.map((m) => [m.kind, m.qty, m.reason, m.actor_label]),
    [
      ['received', 20, 'Kept at Physics lab', 'Moved from the library asset list'],
      ['written_off', 2, 'Not working when moved from the library asset list', 'Moved from the library asset list'],
    ],
  );
  const sum = moves.reduce((n, m) => n + (m.kind === 'received' ? m.qty : -m.qty), 0);
  assert.equal(sum, micro.on_hand, 'the movements add up to the count');
  assert.ok(moves.every((m) => m.branch_id === id.main && m.tenant_id === id.alpha));

  const projectors = await itemNamed(id.alpha, id.main, 'Projectors (asset)');
  assert.equal((await movementsOf(projectors.id)).map((m) => m.kind).join(), 'received', 'all working: nothing written off');
});

test('no category, or a blank one, is Equipment', async () => {
  assert.equal((await itemNamed(id.alpha, id.main, 'Projectors (asset)')).category, 'Equipment');
  assert.equal((await itemNamed(id.alpha, id.main, 'Broken stools')).category, 'Equipment');
});

test('a line with nothing working is held at zero, all written off', async () => {
  const stools = await itemNamed(id.alpha, id.main, 'Broken stools');
  assert.equal(stools.on_hand, 0);
  assert.deepEqual((await movementsOf(stools.id)).map((m) => [m.kind, m.qty]), [['received', 5], ['written_off', 5]]);
});

test('a name already an item at that campus keeps both: "(asset)", then "(asset 2)"', async () => {
  // ' projectors' was there first, so the moved line is "Projectors (asset)".
  assert.ok(await itemNamed(id.alpha, id.main, ' projectors'), 'the existing item is untouched');
  assert.equal((await itemNamed(id.alpha, id.main, 'Projectors (asset)')).on_hand, 14);
  // "Spare desks" and "Spare desks (asset)" were both taken.
  const desks = await itemNamed(id.alpha, id.main, 'Spare desks (asset 2)');
  assert.ok(desks, 'the next free name');
  assert.equal(desks.on_hand, 0);
  assert.deepEqual(await movementsOf(desks.id), [], 'an empty line has no movements');
  assert.equal((await itemNamed(id.alpha, id.main, 'Spare desks')).on_hand, 1, 'the existing item keeps its count');
});

test('the same name at another campus or school is not a collision, and nothing crosses a tenant', async () => {
  const east = await itemNamed(id.alpha, id.east, 'Lab microscopes');
  assert.equal(east.on_hand, 4);
  const bravo = await itemNamed(id.bravo, id.bravoMain, 'Lab microscopes');
  assert.equal(bravo.on_hand, 6);
  assert.equal(bravo.tenant_id, id.bravo);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM inventory_movement WHERE tenant_id = $1', [id.bravo]);
  assert.equal(rows[0].n, 2, 'bravo’s one line is its own receipt and write-off');
});

test('row level security is forced on again after the move', async () => {
  const { rows } = await owner.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname IN ('inventory_item', 'inventory_movement', 'inventory_issue', 'inventory_supplier')`,
  );
  assert.equal(rows.length, 4);
  for (const r of rows) {
    assert.equal(r.relrowsecurity, true, r.relname);
    assert.equal(r.relforcerowsecurity, true, r.relname);
  }
});
