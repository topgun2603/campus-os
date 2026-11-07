import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Authorization, against Postgres (ADR-0006).
 *
 * Each test invents its own school, so no test can pass because of a row
 * another one left behind.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MATRIX = JSON.parse(
  readFileSync(join(HERE, '..', '..', '..', 'authz', 'default-matrix.json'), 'utf8'),
);
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_authz_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

let owner;
let db;
let permissions;
let PermissionGuard;
let runInTenantContext;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  const dbMod = await import('../dist/database/index.js');
  const authzMod = await import('../dist/authz/index.js');
  ({ runInTenantContext } = dbMod);
  ({ PermissionGuard } = await import('../dist/authz/permission.guard.js'));

  db = new dbMod.DatabaseService();
  permissions = new authzMod.PermissionService(db);
});

test.after(async () => {
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
/** A school with one user, and whatever roles and cells the test asks for. */
async function school(grants) {
  n += 1;
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `school-${n}-${Date.now().toString(36)}`,
  ]);
  const tenantId = t.rows[0].id;

  const u = await owner.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, 'Someone', `someone-${n}@example.com`],
  );
  const userId = u.rows[0].id;

  for (const g of grants) {
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, g.roleKey],
    );
    const roleId = r.rows[0].id;

    if (g.held !== false) {
      await owner.query(
        `INSERT INTO role_grant (tenant_id, user_id, role_id, valid_from, valid_until)
         VALUES ($1, $2, $3, coalesce($4, now()), $5)`,
        [tenantId, userId, roleId, g.validFrom ?? null, g.validUntil ?? null],
      );
    }

    for (const [module, cell] of Object.entries(g.cells ?? {})) {
      const level = typeof cell === 'string' ? cell : cell.level;
      const mask = typeof cell === 'string' ? null : (cell.mask ?? null);
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
        [tenantId, roleId, module, level, mask],
      );
    }
  }

  return {
    tenantId,
    userId,
    may: (module, level) => permissions.isAllowed({ tenantId, userId, module, level }),
    access: (module) => permissions.accessTo({ tenantId, userId, module }),
  };
}

// ------------------------------------------------------------------- levels

test('a level allows exactly what it should', async () => {
  const s = await school([{ roleKey: 'accounts', cells: { fee_structure: 'W' } }]);

  assert.equal(await s.may('fee_structure', 'R'), true, 'write implies read');
  assert.equal(await s.may('fee_structure', 'W'), true);
  assert.equal(await s.may('fee_structure', 'A'), false, 'write must not imply approve');
});

test('approve implies write implies read', async () => {
  const s = await school([{ roleKey: 'principal', cells: { exams_grading: 'A' } }]);
  for (const level of ['R', 'W', 'A']) {
    assert.equal(await s.may('exams_grading', level), true, `A should imply ${level}`);
  }
});

test('a module with no row is denied - N is the absence of a row', async () => {
  const s = await school([{ roleKey: 'librarian', cells: { smart_lms: 'A' } }]);
  assert.equal(await s.may('smart_lms', 'A'), true);
  assert.equal(await s.may('invoicing_payments', 'R'), false);
  assert.equal(await s.access('invoicing_payments'), null);
});

test('holding several roles grants the strongest of them', async () => {
  const s = await school([
    { roleKey: 'class_teacher', cells: { exams_grading: 'W' } },
    { roleKey: 'hod', cells: { exams_grading: 'A' } },
  ]);
  assert.equal(await s.may('exams_grading', 'A'), true);
});

test('a role the person does not hold grants nothing', async () => {
  const s = await school([{ roleKey: 'principal', held: false, cells: { roles_audit: 'W' } }]);
  // The cell exists; nobody is standing in it.
  assert.equal(await s.may('roles_audit', 'R'), false);
});

// -------------------------------------------------------------------- time

test('an expired grant grants nothing', async () => {
  const s = await school([
    {
      roleKey: 'substitute',
      cells: { attendance: 'W' },
      validFrom: new Date(Date.now() - 86400000),
      validUntil: new Date(Date.now() - 3600000),
    },
  ]);
  // A substitute teacher's access ends when the window closes, not when
  // somebody remembers to delete the row.
  assert.equal(await s.may('attendance', 'R'), false);
});

test('a grant that has not started yet grants nothing', async () => {
  const s = await school([
    {
      roleKey: 'incoming_head',
      cells: { roles_audit: 'W' },
      validFrom: new Date(Date.now() + 86400000),
    },
  ]);
  assert.equal(await s.may('roles_audit', 'R'), false);
});

// -------------------------------------------------------------- field masks

test('a masked role sees the module without the masked fields', async () => {
  const s = await school([
    {
      roleKey: 'class_teacher',
      cells: {
        student_records: { level: 'R', mask: { deny: ['medical_notes', 'counsellor_notes'] } },
      },
    },
  ]);

  const access = await s.access('student_records');
  assert.equal(access.level, 'R');
  assert.deepEqual([...access.deniedFields].sort(), ['counsellor_notes', 'medical_notes']);

  // The handoff's behaviour: the record arrives, minus the gated fields.
  const student = { id: 'x', name: 'Asha', medical_notes: 'private', counsellor_notes: 'private' };
  assert.deepEqual(permissions.redact(student, access.deniedFields), { id: 'x', name: 'Asha' });
});

test('masks intersect: a second role that may see a field clears the denial', async () => {
  const s = await school([
    {
      roleKey: 'class_teacher',
      cells: { student_records: { level: 'R', mask: { deny: ['medical_notes'] } } },
    },
    { roleKey: 'principal', cells: { student_records: 'W' } },
  ]);

  // Holding an extra role must not take access away, which is what a union of
  // denials would do.
  const access = await s.access('student_records');
  assert.equal(access.level, 'W');
  assert.deepEqual(access.deniedFields, []);
});

test('two masked roles deny only what both deny', async () => {
  const s = await school([
    {
      roleKey: 'class_teacher',
      cells: {
        student_records: { level: 'R', mask: { deny: ['medical_notes', 'counsellor_notes'] } },
      },
    },
    {
      roleKey: 'transport',
      cells: { student_records: { level: 'R', mask: { deny: ['medical_notes'] } } },
    },
  ]);

  const access = await s.access('student_records');
  assert.deepEqual(access.deniedFields, ['medical_notes']);
});

// ------------------------------------------------------------------ tenants

test("one school's matrix does not reach another's", async () => {
  const a = await school([{ roleKey: 'principal', cells: { roles_audit: 'W' } }]);
  const b = await school([{ roleKey: 'principal', cells: { transport: 'W' } }]);

  assert.equal(await a.may('transport', 'R'), false);
  assert.equal(await b.may('roles_audit', 'R'), false);

  // Asking about one school's user inside another school's tenant sees nothing:
  // row level security is filtering both the grants and the matrix.
  assert.equal(
    await permissions.isAllowed({
      tenantId: b.tenantId,
      userId: a.userId,
      module: 'roles_audit',
      level: 'R',
    }),
    false,
  );
});

// -------------------------------------------------------------- fail closed

test('a database it cannot reach denies rather than allows', async () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://campus_os_app:campus_os_dev@127.0.0.1:9/nothing';

  const { DatabaseService } = await import('../dist/database/index.js');
  const { PermissionService } = await import('../dist/authz/index.js');
  const isolated = new PermissionService(new DatabaseService());

  const allowed = await isolated.isAllowed({
    tenantId: randomUUID(),
    userId: randomUUID(),
    module: 'fee_structure',
    level: 'R',
  });

  process.env.DATABASE_URL = previous;
  assert.equal(allowed, false);
});

// ------------------------------------------------------------------- guard

function contextFor(request) {
  return {
    getHandler: () => ({}),
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  };
}
const reflectorReturning = (value) => ({ getAllAndOverride: () => value });

test('a route with no declared permission is left alone', async () => {
  const guard = new PermissionGuard(reflectorReturning(undefined), permissions);
  assert.equal(await guard.canActivate(contextFor({})), true);
});

test('a branch-scoped call is refused outside the branches the token claims', async () => {
  const s = await school([{ roleKey: 'class_teacher', cells: { attendance: 'W' } }]);
  const guard = new PermissionGuard(
    reflectorReturning({
      module: 'attendance',
      level: 'W',
      branchFrom: 'params',
      branchKey: 'branchId',
    }),
    permissions,
  );
  const claims = {
    sub: s.userId,
    tid: s.tenantId,
    roles: ['class_teacher'],
    branches: ['branch-a'],
  };

  await runInTenantContext({ tenantId: s.tenantId, userId: s.userId }, async () => {
    assert.equal(
      await guard.canActivate(contextFor({ claims, params: { branchId: 'branch-a' } })),
      true,
    );
    // The module permission is fine; the campus is not. Different failures, and
    // the caller is told which.
    await assert.rejects(
      () => guard.canActivate(contextFor({ claims, params: { branchId: 'branch-b' } })),
      /Not permitted in this branch/,
    );
  });
});

test('a tenant-wide grant may act in any branch', async () => {
  const s = await school([{ roleKey: 'principal', cells: { transport: 'W' } }]);
  const guard = new PermissionGuard(
    reflectorReturning({
      module: 'transport',
      level: 'W',
      branchFrom: 'params',
      branchKey: 'branchId',
    }),
    permissions,
  );

  await runInTenantContext({ tenantId: s.tenantId, userId: s.userId }, async () => {
    assert.equal(
      await guard.canActivate(
        contextFor({
          claims: { sub: s.userId, tid: s.tenantId, roles: ['principal'], branches: '*' },
          params: { branchId: randomUUID() },
        }),
      ),
      true,
    );
  });
});

test('the guard refuses a token whose tenant disagrees with the context', async () => {
  const s = await school([{ roleKey: 'principal', cells: { roles_audit: 'W' } }]);
  const guard = new PermissionGuard(
    reflectorReturning({ module: 'roles_audit', level: 'R' }),
    permissions,
  );

  await runInTenantContext({ tenantId: randomUUID(), userId: s.userId }, async () => {
    await assert.rejects(
      () =>
        guard.canActivate(
          contextFor({ claims: { sub: s.userId, tid: s.tenantId, roles: [], branches: '*' } }),
        ),
      /Not permitted/,
    );
  });
});

test('a request with no claims is refused', async () => {
  const guard = new PermissionGuard(
    reflectorReturning({ module: 'fee_structure', level: 'R' }),
    permissions,
  );
  await assert.rejects(() => guard.canActivate(contextFor({})), /Not permitted/);
});

// ------------------------------------------------------------------ matrix

test('the committed matrix only uses declared modules and levels', async () => {
  const modules = Object.keys(MATRIX.modules).filter((m) => !m.startsWith('$'));
  for (const [roleKey, cells] of Object.entries(MATRIX.roles)) {
    for (const [module, level] of Object.entries(cells)) {
      if (module.startsWith('$')) continue;
      assert.ok(modules.includes(module), `${roleKey} grants unknown module "${module}"`);
      assert.ok(['R', 'W', 'A'].includes(level), `${roleKey}.${module} has level "${level}"`);
    }
  }
});

test('the matrix matches the handoff on the cells that carry consequences', async () => {
  // An earlier version of this file invented eleven roles and fourteen modules
  // and gave Accounts approval over money. These are the assertions that were
  // wrong, now transcribed from the developer handoff.
  assert.equal(MATRIX.roles.accounts.fee_structure, 'W', 'Accounts writes money');
  assert.equal(MATRIX.roles.accounts.invoicing_payments, 'W', 'Accounts does not approve money');
  assert.equal(MATRIX.roles.principal.fee_structure, 'A', 'only the principal approves');
  assert.equal(
    MATRIX.roles.principal.roles_audit,
    'W',
    'roles and audit is a module, and it is the principal who holds it',
  );

  assert.ok(MATRIX.roles.hod, 'HOD is a role in the handoff and was missing entirely');
  assert.ok('roles_audit' in MATRIX.modules, 'roles_audit is a module');
  assert.ok('ai_student_insights' in MATRIX.modules, 'AI student insights is a module');
  // Separate modules in the handoff: a school may let Accounts raise invoices
  // without letting them change what the fees are.
  assert.ok('fee_structure' in MATRIX.modules && 'invoicing_payments' in MATRIX.modules);
});

test('every masked role in the matrix has the module it masks', async () => {
  for (const [roleKey, masks] of Object.entries(MATRIX.field_masks ?? {})) {
    if (roleKey.startsWith('$')) continue;
    for (const module of Object.keys(masks)) {
      assert.ok(
        MATRIX.roles[roleKey]?.[module],
        `${roleKey} has a field mask on "${module}" but no permission on it`,
      );
    }
  }
});

// ------------------------------------------------- the whole path, on a row

test('a masked role reads a real student without the gated fields', async () => {
  // The item's headline, end to end: matrix -> role_permission -> accessTo ->
  // redact, against a student row that actually has medical notes in it.
  n += 1;
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    `masked-${n}-${Date.now().toString(36)}`,
  ]);
  const tenantId = t.rows[0].id;

  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const student = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, medical_notes, counsellor_notes)
     VALUES ($1, $2, 'ADM-1', 'Asha Menon', 'Asthma; inhaler in the office', 'Settling in after a move')
     RETURNING id, full_name, medical_notes, counsellor_notes`,
    [tenantId, b.rows[0].id],
  );

  // Two people: one masked by the matrix, one not.
  const people = {};
  for (const [roleKey, mask] of [
    ['class_teacher', { deny: ['medical_notes', 'counsellor_notes'] }],
    ['principal', null],
  ]) {
    const u = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [tenantId, roleKey, `${roleKey}-${n}@example.com`],
    );
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, roleKey],
    );
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
      [tenantId, u.rows[0].id, r.rows[0].id],
    );
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, r.rows[0].id, 'student_records', roleKey === 'principal' ? 'W' : 'R', mask],
    );
    people[roleKey] = u.rows[0].id;
  }

  const row = student.rows[0];

  const teacherAccess = await permissions.accessTo({
    tenantId,
    userId: people.class_teacher,
    module: 'student_records',
  });
  const asTeacher = permissions.redact(row, teacherAccess.deniedFields);

  // The record arrives. The notes do not.
  assert.equal(asTeacher.full_name, 'Asha Menon');
  assert.equal(asTeacher.medical_notes, undefined);
  assert.equal(asTeacher.counsellor_notes, undefined);

  const principalAccess = await permissions.accessTo({
    tenantId,
    userId: people.principal,
    module: 'student_records',
  });
  const asPrincipal = permissions.redact(row, principalAccess.deniedFields);

  assert.match(asPrincipal.medical_notes, /inhaler/);
  assert.equal(principalAccess.level, 'W');
});

// ------------------------------------------------------- what the school has

test('a module the school does not have is denied, whatever the role says', async () => {
  const s = await school([{ roleKey: 'principal', cells: { transport: 'A' } }]);
  assert.equal(await s.may('transport', 'A'), true);

  // The plan changes. The matrix is untouched - the principal still approves
  // transport - but the school no longer has Transport, so there is nothing to
  // approve and the nav rail should not offer it.
  await owner.query(
    `UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1`,
    [s.tenantId, JSON.stringify(['student_records', 'attendance'])],
  );

  assert.equal(await s.may('transport', 'R'), false);
  assert.equal(await s.access('transport'), null);
  // And the modules it does have are unaffected.
  assert.equal(await s.may('student_records', 'R'), false, 'no cell for it either');
});

test('a school with no module list has every module', async () => {
  // NULL means all. A default of "nothing enabled" would make every new school
  // look broken on its first day.
  const s = await school([{ roleKey: 'principal', cells: { exams_grading: 'A' } }]);
  const { rows } = await owner.query('SELECT modules_enabled FROM tenant WHERE id = $1', [
    s.tenantId,
  ]);
  assert.equal(rows[0].modules_enabled, null);
  assert.equal(await s.may('exams_grading', 'A'), true);
});

test('enabling a module restores access without touching the matrix', async () => {
  const s = await school([{ roleKey: 'accounts', cells: { fee_structure: 'W' } }]);

  await owner.query('UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1', [
    s.tenantId,
    JSON.stringify(['student_records']),
  ]);
  assert.equal(await s.may('fee_structure', 'W'), false);

  await owner.query('UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1', [
    s.tenantId,
    JSON.stringify(['student_records', 'fee_structure']),
  ]);
  assert.equal(await s.may('fee_structure', 'W'), true, 'the grant was never removed');
});
