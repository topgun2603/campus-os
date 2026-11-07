import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The rule from CLAUDE.md, tested in both directions:
 *
 *   "Every mutation writes an audit_event in the same transaction. If the audit
 *    write fails, the mutation rolls back."
 *
 * The second half is the one that is usually only claimed. Here it is provoked -
 * an audit event the database will reject - and the mutation is checked from a
 * connection that can see everything, to confirm nothing survived.
 */
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const MIGRATIONS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'db',
  'migrations',
);

const dbName = `ai_school_apiaudit_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let db;
let runInTenantContext;
let UnauditedMutationError;

const tenant = { id: null, user: null };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('alpha-school', 'Alpha') RETURNING id",
  );
  tenant.id = t.rows[0].id;
  const u = await owner.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenant.id, 'Head Teacher', 'head@alpha-school.example'],
  );
  tenant.user = u.rows[0].id;

  process.env.DATABASE_URL = appUrl.toString();
  const mod = await import('../dist/database/index.js');
  runInTenantContext = mod.runInTenantContext;
  UnauditedMutationError = mod.UnauditedMutationError;
  db = new mod.DatabaseService();
});

test.after(async () => {
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const context = () => ({
  tenantId: tenant.id,
  userId: tenant.user,
  actorLabel: 'Head Teacher',
});

const auditFor = async (entityId) => {
  const { rows } = await owner.query('SELECT * FROM audit_event WHERE entity_id = $1', [entityId]);
  return rows;
};

const branchCount = async (code) => {
  const { rows } = await owner.query('SELECT count(*)::int AS c FROM branch WHERE code = $1', [
    code,
  ]);
  return rows[0].c;
};

test('a mutation and its audit event commit together', async () => {
  const created = await runInTenantContext(context(), () =>
    db.mutate(async (client, audit) => {
      const { rows } = await client.query(
        'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING *',
        [tenant.id, 'MAIN', 'Main campus'],
      );
      audit({
        action: 'branch.created',
        entityType: 'branch',
        entityId: rows[0].id,
        branchId: rows[0].id,
        after: rows[0],
        summary: 'Created the main campus',
      });
      return rows[0];
    }),
  );

  assert.equal(await branchCount('MAIN'), 1);

  const events = await auditFor(created.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'branch.created');
  assert.equal(events[0].actor_user_id, tenant.user);
  assert.equal(events[0].actor_label, 'Head Teacher');
  assert.equal(events[0].actor_kind, 'user');
  assert.equal(events[0].after.code, 'MAIN');
});

test('a failed audit write rolls the mutation back', async () => {
  // The guarantee, provoked rather than assumed. 'not a valid action' violates
  // audit_event_action_shape, so the audit INSERT raises - after the branch has
  // already been inserted in the same transaction.
  await assert.rejects(
    () =>
      runInTenantContext(context(), () =>
        db.mutate(async (client, audit) => {
          await client.query(
            'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)',
            [tenant.id, 'GHOST', 'Should not survive'],
          );
          audit({ action: 'not a valid action', entityType: 'branch' });
          return null;
        }),
      ),
    /audit_event_action_shape/,
  );

  assert.equal(
    await branchCount('GHOST'),
    0,
    'the branch was written before the audit failed and must not have survived it',
  );
});

test('a mutation that records nothing is refused', async () => {
  await assert.rejects(
    () =>
      runInTenantContext(context(), () =>
        db.mutate(async (client) => {
          await client.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
            tenant.id,
            'SILENT',
            'Unexplained',
          ]);
          return null;
        }),
      ),
    UnauditedMutationError,
  );

  assert.equal(await branchCount('SILENT'), 0, 'an unaudited change must not commit');
});

test('a failure in the mutation leaves no audit event behind either', async () => {
  const entityId = randomUUID();

  await assert.rejects(
    () =>
      runInTenantContext(context(), () =>
        db.mutate(async (client, audit) => {
          audit({ action: 'branch.created', entityType: 'branch', entityId, summary: 'never' });
          await client.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
            tenant.id,
            'BOOM',
            'Explodes',
          ]);
          throw new Error('the handler failed after writing');
        }),
      ),
    /the handler failed/,
  );

  assert.equal(await branchCount('BOOM'), 0);
  assert.equal(
    (await auditFor(entityId)).length,
    0,
    'an event describing something that did not happen is worse than none',
  );
});

test('several events from one mutation share a transaction id', async () => {
  const invoiceId = randomUUID();

  await runInTenantContext(context(), () =>
    db.mutate(async (client, audit) => {
      const { rows } = await client.query(
        'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id',
        [tenant.id, 'NORTH', 'North campus'],
      );
      audit({ action: 'branch.created', entityType: 'branch', entityId: rows[0].id, after: rows[0] });
      // A second table touched by the same action - the ordinary case for an
      // invoice and its ledger entries.
      audit({ action: 'invoice.issued', entityType: 'invoice', entityId: invoiceId, summary: 'x' });
      return rows[0];
    }),
  );

  const events = await auditFor(invoiceId);
  const { rows } = await owner.query('SELECT txid FROM audit_event WHERE action = $1', [
    'branch.created',
  ]);
  assert.ok(rows.some((r) => r.txid === events[0].txid), 'one action should read as one');
});

test('work with no user behind it is recorded as a system action', async () => {
  const entityId = randomUUID();

  // No userId in the context: a scheduled job. The database refuses a 'user'
  // event with no user, so this has to be classified correctly.
  await db.mutateAsTenant({ tenantId: tenant.id }, async (client, audit) => {
    await client.query('SELECT 1');
    audit({ action: 'term.rolled_over', entityType: 'term', entityId, summary: 'nightly' });
  });

  const events = await auditFor(entityId);
  assert.equal(events[0].actor_kind, 'system');
  assert.equal(events[0].actor_user_id, null);
});

test('an audit event cannot be written for another tenant', async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('beta-school', 'Beta') RETURNING id",
  );

  // The context says one school; row level security is what stops the write,
  // not anything the helper checks.
  await assert.rejects(
    () =>
      db.mutateAsTenant({ tenantId: other.rows[0].id }, async (client, audit) => {
        await client.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
          tenant.id,
          'CROSS',
          'Wrong school',
        ]);
        audit({ action: 'branch.created', entityType: 'branch', summary: 'cross tenant' });
      }),
    /row-level security/i,
  );

  assert.equal(await branchCount('CROSS'), 0);
});

test('mutate outside a request context raises', async () => {
  await assert.rejects(
    () => db.mutate(async (_client, audit) => audit({ action: 'a.b', entityType: 'x', summary: 'y' })),
    /No tenant context/,
  );
});

// ----------------------------------------- what the request context records

test('an event carries the role, address and reason from the request', async () => {
  const entityId = randomUUID();

  await runInTenantContext(
    {
      tenantId: tenant.id,
      userId: tenant.user,
      actorLabel: 'Head Teacher',
      actorRole: 'principal,accounts',
      ip: '203.0.113.42',
      requestId: 'req-abc',
    },
    () =>
      db.mutate(async (client, audit) => {
        await client.query('SELECT 1');
        audit({
          action: 'concession.declined',
          entityType: 'concession',
          entityId,
          summary: 'Declined',
          reason: 'Sibling discount already applied',
        });
      }),
  );

  const { rows } = await owner.query(
    'SELECT actor_role, ip, reason, request_id FROM audit_event WHERE entity_id = $1',
    [entityId],
  );

  assert.equal(rows[0].actor_role, 'principal,accounts');
  assert.equal(rows[0].ip, '203.0.113.42');
  assert.match(rows[0].reason, /Sibling discount/);
  assert.equal(rows[0].request_id, 'req-abc');
});

test('an impersonated request records the operator on every event it writes', async () => {
  const entityId = randomUUID();
  const operator = randomUUID();

  await db.mutateAsTenant(
    {
      tenantId: tenant.id,
      userId: tenant.user,
      actorLabel: 'Head Teacher',
      actorRole: 'principal',
      impersonatedBy: { userId: operator, label: 'Support: priya@ai-school.example' },
    },
    async (client, audit) => {
      await client.query('SELECT 1');
      audit({ action: 'student.updated', entityType: 'student', entityId, summary: 'corrected' });
    },
  );

  const { rows } = await owner.query(
    'SELECT actor_user_id, impersonated_by, impersonated_by_label FROM audit_event WHERE entity_id = $1',
    [entityId],
  );

  // Not only the start and stop markers: the operator is on the action itself,
  // which is what makes "who actually changed this" answerable.
  assert.equal(rows[0].actor_user_id, tenant.user);
  assert.equal(rows[0].impersonated_by, operator);
  assert.match(rows[0].impersonated_by_label, /Support/);
});

test('an ordinary request records no impersonation', async () => {
  const entityId = randomUUID();
  await db.mutateAsTenant({ tenantId: tenant.id, userId: tenant.user }, async (client, audit) => {
    await client.query('SELECT 1');
    audit({ action: 'branch.created', entityType: 'branch', entityId, summary: 'x' });
  });

  const { rows } = await owner.query(
    'SELECT impersonated_by FROM audit_event WHERE entity_id = $1',
    [entityId],
  );
  assert.equal(rows[0].impersonated_by, null);
});
