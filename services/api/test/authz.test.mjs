import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Authorization, against a real OpenFGA.
 *
 * Each test invents its own tenant id, so the tuples it writes cannot collide
 * with another test's or with whatever `pnpm fga:sync` last wrote - object names
 * are `module:<tenantId>/<key>`, which makes tenants a namespace for free.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MATRIX = JSON.parse(
  readFileSync(join(HERE, '..', '..', '..', 'authz', 'default-matrix.json'), 'utf8'),
);

process.env.OPENFGA_API_URL ??= 'http://127.0.0.1:8080';

const { FgaService } = await import('../dist/authz/index.js');
const { PermissionGuard } = await import('../dist/authz/permission.guard.js');

let fga;
let storeId;

test.before(async () => {
  fga = new FgaService();
  ({ storeId } = await fga.ensureStoreAndModel());
});

/** Every module in the committed matrix - what a sync is authoritative for. */
const ALL_MODULES = Object.keys(MATRIX.modules);

/** Writes one school's matrix and returns a checker bound to a user of it. */
async function school(cells) {
  const tenantId = randomUUID();
  const userId = randomUUID();
  await fga.replaceTenantMatrix(storeId, tenantId, cells, ALL_MODULES);

  return {
    tenantId,
    userId,
    may: (module, level, roles) =>
      fga.isAllowed({ tenantId, userId, roles, module, level }),
  };
}

// ------------------------------------------------------------------- levels

test('a granted level allows exactly what it should', async () => {
  const s = await school([{ roleKey: 'accountant', module: 'fees', level: 'W' }]);

  assert.equal(await s.may('fees', 'R', ['accountant']), true, 'write implies read');
  assert.equal(await s.may('fees', 'W', ['accountant']), true);
  assert.equal(await s.may('fees', 'A', ['accountant']), false, 'write must not imply approve');
});

test('approve implies write implies read', async () => {
  const s = await school([{ roleKey: 'principal', module: 'exams', level: 'A' }]);

  // The reason the matrix says "A" once instead of listing all three: a matrix
  // that has to list them eventually lists two.
  for (const level of ['R', 'W', 'A']) {
    assert.equal(await s.may('exams', level, ['principal']), true, `A should imply ${level}`);
  }
});

test('read does not imply write', async () => {
  const s = await school([{ roleKey: 'parent', module: 'fees', level: 'R' }]);

  assert.equal(await s.may('fees', 'R', ['parent']), true);
  assert.equal(await s.may('fees', 'W', ['parent']), false);
});

test('a module with no entry is denied - N is the absence of a tuple', async () => {
  const s = await school([{ roleKey: 'librarian', module: 'library', level: 'A' }]);

  assert.equal(await s.may('library', 'A', ['librarian']), true);
  assert.equal(await s.may('payroll', 'R', ['librarian']), false);
});

test('holding several roles grants the union of them', async () => {
  const s = await school([
    { roleKey: 'teacher', module: 'attendance', level: 'W' },
    { roleKey: 'librarian', module: 'library', level: 'A' },
  ]);

  assert.equal(await s.may('attendance', 'W', ['teacher', 'librarian']), true);
  assert.equal(await s.may('library', 'A', ['teacher', 'librarian']), true);
  assert.equal(await s.may('payroll', 'R', ['teacher', 'librarian']), false);
});

test('a role the user does not hold grants nothing', async () => {
  const s = await school([{ roleKey: 'accountant', module: 'ledger', level: 'A' }]);

  // The tuple exists; this user simply is not an assignee of that role, and the
  // contextual tuples are what say so.
  assert.equal(await s.may('ledger', 'R', ['teacher']), false);
  assert.equal(await s.may('ledger', 'R', []), false);
});

// ------------------------------------------------------------------ tenants

test("one school's matrix does not reach another's modules", async () => {
  const a = await school([{ roleKey: 'principal', module: 'fees', level: 'A' }]);
  const b = await school([{ roleKey: 'librarian', module: 'library', level: 'A' }]);

  // Objects are `module:<tenantId>/fees`, so granting principals access at one
  // school creates no relationship at another. What stops a user of A from
  // being checked against B at all is the token: the tenant comes from it, and
  // the guard refuses a token whose tenant disagrees with the request context.
  assert.equal(await b.may('fees', 'R', ['principal']), false);
  assert.equal(await a.may('library', 'R', ['librarian']), false);
});

test('the guard refuses a token whose tenant disagrees with the context', async () => {
  const { runInTenantContext } = await import('../dist/database/index.js');
  const s = await school([{ roleKey: 'principal', module: 'fees', level: 'A' }]);

  const guard = new PermissionGuard(reflectorReturning({ module: 'fees', level: 'R' }), fga);

  // Cannot happen through the middleware, which builds the context from the
  // token. Asserted because the tenant is what every object name and every
  // contextual tuple is built from.
  await runInTenantContext({ tenantId: randomUUID(), userId: s.userId }, async () => {
    await assert.rejects(
      () =>
        guard.canActivate(
          contextFor({ claims: { sub: s.userId, tid: s.tenantId, roles: ['principal'], branches: '*' } }),
        ),
      /Not permitted/,
    );
  });
});

// -------------------------------------------------------------------- sync

test('re-applying a matrix is idempotent', async () => {
  const tenantId = randomUUID();
  const cells = [
    { roleKey: 'principal', module: 'exams', level: 'A' },
    { roleKey: 'teacher', module: 'attendance', level: 'W' },
  ];

  const first = await fga.replaceTenantMatrix(storeId, tenantId, cells, ALL_MODULES);
  assert.equal(first.written, 2);

  const second = await fga.replaceTenantMatrix(storeId, tenantId, cells, ALL_MODULES);
  assert.equal(second.written, 0, 'nothing should be rewritten');
  assert.equal(second.removed, 0, 'nothing should be removed');
});

test('removing a cell from the matrix removes the access', async () => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  const may = (module, level) =>
    fga.isAllowed({ tenantId, userId, roles: ['clerk'], module, level });

  await fga.replaceTenantMatrix(
    storeId,
    tenantId,
    [
      { roleKey: 'clerk', module: 'fees', level: 'W' },
      { roleKey: 'clerk', module: 'payroll', level: 'R' },
    ],
    ALL_MODULES,
  );
  assert.equal(await may('payroll', 'R'), true);

  // A school taking an access away has to actually take it away. A sync that
  // only added would leave the old grant in place, invisible in the file that
  // is supposed to describe it.
  const { removed } = await fga.replaceTenantMatrix(
    storeId,
    tenantId,
    [{ roleKey: 'clerk', module: 'fees', level: 'W' }],
    ALL_MODULES,
  );
  assert.equal(removed, 1);
  assert.equal(await may('payroll', 'R'), false);
  assert.equal(await may('fees', 'W'), true);
});

// -------------------------------------------------------------- fail closed

test('an unreachable OpenFGA denies rather than allows', async () => {
  // An authorization service that grants access when it cannot reach its
  // authority is worse than none, because it looks like it is working.
  const previous = process.env.OPENFGA_API_URL;
  process.env.OPENFGA_API_URL = 'http://127.0.0.1:9';

  const isolated = new FgaService();
  const allowed = await isolated.isAllowed({
    tenantId: randomUUID(),
    userId: randomUUID(),
    roles: ['principal'],
    module: 'fees',
    level: 'R',
  });

  process.env.OPENFGA_API_URL = previous;
  assert.equal(allowed, false);
});

// ------------------------------------------------------------------- guard

/** The smallest ExecutionContext the guard actually reads. */
function contextFor(request, handler = {}) {
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  };
}

const reflectorReturning = (value) => ({ getAllAndOverride: () => value });

test('a route with no declared permission is left alone', async () => {
  const guard = new PermissionGuard(reflectorReturning(undefined), fga);
  assert.equal(await guard.canActivate(contextFor({})), true);
});

test('a branch-scoped call is refused outside the branches the token claims', async () => {
  const { runInTenantContext } = await import('../dist/database/index.js');
  const tenantId = randomUUID();
  const userId = randomUUID();
  await fga.replaceTenantMatrix(
    storeId,
    tenantId,
    [{ roleKey: 'class_teacher', module: 'attendance', level: 'W' }],
    ALL_MODULES,
  );

  const guard = new PermissionGuard(
    reflectorReturning({
      module: 'attendance',
      level: 'W',
      branchFrom: 'params',
      branchKey: 'branchId',
    }),
    fga,
  );

  const claims = { sub: userId, tid: tenantId, roles: ['class_teacher'], branches: ['branch-a'] };

  await runInTenantContext({ tenantId, userId }, async () => {
    const allowed = await guard.canActivate(
      contextFor({ claims, params: { branchId: 'branch-a' } }),
    );
    assert.equal(allowed, true);

    // The module permission is fine; the campus is not. Two different failures,
    // and the caller is told which.
    await assert.rejects(
      () => guard.canActivate(contextFor({ claims, params: { branchId: 'branch-b' } })),
      /Not permitted in this branch/,
    );
  });
});

test("a tenant-wide grant may act in any branch", async () => {
  const { runInTenantContext } = await import('../dist/database/index.js');
  const tenantId = randomUUID();
  const userId = randomUUID();
  await fga.replaceTenantMatrix(
    storeId,
    tenantId,
    [{ roleKey: 'owner', module: 'ledger', level: 'R' }],
    ALL_MODULES,
  );

  const guard = new PermissionGuard(
    reflectorReturning({ module: 'ledger', level: 'R', branchFrom: 'params', branchKey: 'branchId' }),
    fga,
  );

  await runInTenantContext({ tenantId, userId }, async () => {
    const allowed = await guard.canActivate(
      contextFor({
        claims: { sub: userId, tid: tenantId, roles: ['owner'], branches: '*' },
        params: { branchId: randomUUID() },
      }),
    );
    assert.equal(allowed, true);
  });
});

test('a request with no claims is refused', async () => {
  const guard = new PermissionGuard(reflectorReturning({ module: 'fees', level: 'R' }), fga);
  await assert.rejects(() => guard.canActivate(contextFor({})), /Not permitted/);
});

// ------------------------------------------------------------------ matrix

test('the committed matrix only uses declared modules and levels', async () => {
  // The sync script would refuse a bad file, but only when someone runs it.
  // This fails on the pull request that introduces the mistake.
  const modules = Object.keys(MATRIX.modules);

  for (const [roleKey, cells] of Object.entries(MATRIX.roles)) {
    for (const [module, level] of Object.entries(cells)) {
      if (module.startsWith('$')) continue;
      assert.ok(modules.includes(module), `${roleKey} grants unknown module "${module}"`);
      assert.ok(['R', 'W', 'A'].includes(level), `${roleKey}.${module} has level "${level}"`);
    }
  }
});

test('the matrix gives nobody write access to the audit trail', async () => {
  // There is deliberately no 'audit' module. The trail is append-only in the
  // database, and adding a module here would be the first step towards a
  // console button that edits it.
  assert.ok(!('audit' in MATRIX.modules), 'audit must not be a grantable module');
});
