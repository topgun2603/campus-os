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
 * 0305: chat moves out of smart_lms, and nobody gains or loses it (S4-API-110,
 * ADR-0035).
 *
 * The database is migrated to just before 0305, given the roles a school had
 * then, and migrated on. What must hold:
 *
 * - every role holding smart_lms, in every tenant, holds chat at the same
 *   level and with the same field mask;
 * - a role without smart_lms gains no chat; a chat cell a school already
 *   wrote is left alone;
 * - the smart_lms cells are untouched;
 * - a tenant whose modules_enabled lists smart_lms lists chat too, and one
 *   that does not, does not.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_chat_0305_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;

const MASK = { deny: ['withdrawn_body'] };

let owner;
let before;
const id = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  before = await mkdtemp(join(tmpdir(), 'campus-os-0304-'));
  for (const f of await readdir(MIGRATIONS)) {
    if (f.endsWith('.sql') && f < '0305') await cp(join(MIGRATIONS, f), join(before, f));
  }
  await migrate({ databaseUrl: ownerUrl.toString(), dir: before });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;
  const tenant = (slug, modules) =>
    one("INSERT INTO tenant (slug, name, kind, modules_enabled) VALUES ($1, $1, 'school', $2) RETURNING id", [
      slug,
      modules === null ? null : JSON.stringify(modules),
    ]);
  id.open = await tenant('open-school', null);
  id.listed = await tenant('listed-school', ['student_records', 'smart_lms', 'attendance']);
  id.noLms = await tenant('no-lms-school', ['student_records', 'transport']);

  const role = async (tenantId, key, cells) => {
    const roleId = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      tenantId,
      key,
    ]);
    for (const [module, level, mask] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
        [tenantId, roleId, module, level, mask ? JSON.stringify(mask) : null],
      );
    }
    return roleId;
  };
  id.principal = await role(id.open, 'principal', [['smart_lms', 'A'], ['student_records', 'W']]);
  id.teacher = await role(id.open, 'class_teacher', [['smart_lms', 'W', MASK]]);
  id.parent = await role(id.listed, 'parent', [['smart_lms', 'R', MASK]]);
  id.accounts = await role(id.open, 'accounts', [['invoicing_payments', 'W']]);
  // A school that had already written a chat cell of its own, narrower.
  id.careful = await role(id.listed, 'careful', [['smart_lms', 'A'], ['chat', 'R']]);

  await owner.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
});

test.after(async () => {
  await owner?.end();
  if (before) await rm(before, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const cell = async (roleId, module) =>
  (await owner.query('SELECT level, field_mask FROM role_permission WHERE role_id = $1 AND module = $2', [roleId, module]))
    .rows[0] ?? null;

test('a role with smart_lms at a level gets chat at that level, mask and all', async () => {
  assert.deepEqual(await cell(id.principal, 'chat'), { level: 'A', field_mask: null });
  assert.deepEqual(await cell(id.teacher, 'chat'), { level: 'W', field_mask: MASK });
  assert.deepEqual(await cell(id.parent, 'chat'), { level: 'R', field_mask: MASK });
});

test('nobody gains chat they had no way to before, and nothing a school wrote is overwritten', async () => {
  assert.equal(await cell(id.accounts, 'chat'), null);
  assert.deepEqual(await cell(id.careful, 'chat'), { level: 'R', field_mask: null });
});

test('the smart_lms cells are left as they were: the LMS still governs the library', async () => {
  assert.deepEqual(await cell(id.principal, 'smart_lms'), { level: 'A', field_mask: null });
  assert.deepEqual(await cell(id.teacher, 'smart_lms'), { level: 'W', field_mask: MASK });
  assert.deepEqual(await cell(id.careful, 'smart_lms'), { level: 'A', field_mask: null });
});

test('a school that listed smart_lms lists chat; a list without it, and no list, are left alone', async () => {
  const modules = async (tenantId) =>
    (await owner.query('SELECT modules_enabled FROM tenant WHERE id = $1', [tenantId])).rows[0].modules_enabled;
  assert.equal(await modules(id.open), null);
  assert.deepEqual(await modules(id.listed), ['student_records', 'smart_lms', 'attendance', 'chat']);
  assert.deepEqual(await modules(id.noLms), ['student_records', 'transport']);
});

test('the gate: the School ERP owns chat, in the Communication module, and the LMS does not', async () => {
  const q = async (sql) => (await owner.query(sql)).rows[0].m;
  assert.ok((await q("SELECT app_product_modules('school_erp') AS m")).includes('chat'));
  assert.ok(!(await q("SELECT app_product_modules('lms') AS m")).includes('chat'));
  assert.deepEqual(await q("SELECT app_plug_in_module_keys('communication') AS m"), ['chat']);
});
