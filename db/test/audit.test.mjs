import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * audit_event, tested for the three properties that make it worth having:
 * it cannot be edited, it cannot be read across tenants, and it cannot refuse
 * a write - because refusing one would roll back the mutation it was recording.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_audit_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

let owner;
let app;
const tenantA = { id: null, user: null };
const tenantB = { id: null, user: null };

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

  for (const [t, slug] of [
    [tenantA, 'alpha-school'],
    [tenantB, 'beta-school'],
  ]) {
    const tenant = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
      [slug, slug],
    );
    t.id = tenant.rows[0].id;
    const user = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
      [t.id, 'Head Teacher', `head@${slug}.example`],
    );
    t.user = user.rows[0].id;
  }
});

test.after(async () => {
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

const record = (tenant, overrides = {}) => {
  const e = {
    action: 'branch.created',
    entity_type: 'branch',
    entity_id: randomUUID(),
    actor_user_id: tenant.user,
    actor_label: 'Head Teacher',
    summary: 'Created a branch',
    ...overrides,
  };
  return app.query(
    `INSERT INTO audit_event
       (tenant_id, action, entity_type, entity_id, actor_user_id, actor_label, summary, before, after, occurred_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, now()))
     RETURNING id, occurred_at, txid`,
    [
      tenant.id,
      e.action,
      e.entity_type,
      e.entity_id,
      e.actor_user_id,
      e.actor_label,
      e.summary,
      e.before ?? null,
      e.after ?? null,
      e.occurred_at ?? null,
    ],
  );
};

// ------------------------------------------------------------- append-only

test('an audit event cannot be updated', async () => {
  await asTenant(tenantA.id, async () => {
    const { rows } = await record(tenantA);
    await assert.rejects(
      () => app.query('UPDATE audit_event SET summary = $1 WHERE id = $2', ['edited', rows[0].id]),
      /append-only|permission denied/i,
    );
  });
});

test('an audit event cannot be deleted', async () => {
  await asTenant(tenantA.id, async () => {
    const { rows } = await record(tenantA);
    await assert.rejects(
      () => app.query('DELETE FROM audit_event WHERE id = $1', [rows[0].id]),
      /append-only|permission denied/i,
    );
  });
});

test('the application role is not granted UPDATE or DELETE at all', async () => {
  // The trigger is the backstop. This is the actual barrier: the privilege was
  // never granted, so no code path - including a future one written by someone
  // who has not read the trigger - can modify history.
  for (const priv of ['SELECT', 'INSERT']) {
    const { rows } = await app.query('SELECT has_table_privilege($1, $2, $3) AS ok', [
      'ai_school_app',
      'audit_event',
      priv,
    ]);
    assert.ok(rows[0].ok, `ai_school_app should have ${priv}`);
  }
  for (const priv of ['UPDATE', 'DELETE']) {
    const { rows } = await app.query('SELECT has_table_privilege($1, $2, $3) AS ok', [
      'ai_school_app',
      'audit_event',
      priv,
    ]);
    assert.equal(rows[0].ok, false, `ai_school_app must not have ${priv} on audit_event`);
  }
});

test('even the owner cannot edit history', async () => {
  const { rows } = await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
     VALUES ($1, 'tenant.inspected', 'tenant', 'by the owner', 'system') RETURNING id`,
    [tenantA.id],
  );
  await assert.rejects(
    () => owner.query('DELETE FROM audit_event WHERE id = $1', [rows[0].id]),
    /append-only/i,
  );
});

// ---------------------------------------------------------------- isolation

test('audit events are isolated by tenant', async () => {
  await asTenant(tenantA.id, async () => {
    await record(tenantA);
  });
  await asTenant(tenantB.id, async () => {
    await record(tenantB);
  });

  // Written above in rolled-back transactions, so write fresh committed rows.
  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
     VALUES ($1, 'branch.created', 'branch', 'a', 'system'),
            ($2, 'branch.created', 'branch', 'b', 'system')`,
    [tenantA.id, tenantB.id],
  );

  await asTenant(tenantA.id, async () => {
    const { rows } = await app.query('SELECT tenant_id FROM audit_event');
    assert.ok(rows.length > 0);
    for (const row of rows) assert.equal(row.tenant_id, tenantA.id);
  });
});

test('an audit event cannot be written against another tenant', async () => {
  await asTenant(tenantA.id, async () => {
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
           VALUES ($1, 'branch.created', 'branch', 'planted', 'system')`,
          [tenantB.id],
        ),
      /row-level security/i,
    );
  });
});

test('with no tenant set, the trail is empty rather than complete', async () => {
  const { rows } = await app.query('SELECT * FROM audit_event');
  assert.equal(rows.length, 0);
});

// --------------------------------------------------------------- partitions

test('a row lands in the partition for its month', async () => {
  const { rows } = await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind, occurred_at)
     VALUES ($1, 'branch.created', 'branch', 'this month', 'system', now())
     RETURNING tableoid::regclass::text AS partition`,
    [tenantA.id],
  );
  const expected = `audit_event_${new Date().toISOString().slice(0, 7).replace('-', '_')}`;
  assert.equal(rows[0].partition, expected);
});

test('a row outside every partition is kept, not refused', async () => {
  // This is the one that matters. The audit write shares the mutation's
  // transaction, so an insert that raises would roll back the user's action -
  // refusing a fee payment because nobody created next year's partition. The
  // default partition means the row is kept instead.
  const { rows } = await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind, occurred_at)
     VALUES ($1, 'branch.created', 'branch', 'far future', 'system', now() + interval '5 years')
     RETURNING tableoid::regclass::text AS partition`,
    [tenantA.id],
  );
  assert.equal(rows[0].partition, 'audit_event_default');
});

test('partitions can be created ahead of time, repeatedly and safely', async () => {
  const { rows: first } = await owner.query(
    "SELECT audit_event_ensure_partition((now() + interval '18 months')::date) AS name",
  );
  const { rows: again } = await owner.query(
    "SELECT audit_event_ensure_partition((now() + interval '18 months')::date) AS name",
  );
  assert.equal(first[0].name, again[0].name, 'calling it twice must not fail');

  const { rows } = await owner.query('SELECT to_regclass($1) IS NOT NULL AS present', [
    first[0].name,
  ]);
  assert.ok(rows[0].present);
});

test('the application cannot reach a partition directly', async () => {
  // Grants are on the parent and are not inherited by partitions, so this is
  // the only relation the application can touch - and it is the one carrying
  // the row level security policy.
  await asTenant(tenantA.id, async () => {
    const month = `audit_event_${new Date().toISOString().slice(0, 7).replace('-', '_')}`;
    await assert.rejects(
      () => app.query(`SELECT * FROM ${month}`),
      /permission denied/i,
    );
  });
});

// ------------------------------------------------------------- what it says

test('a human action must name the human', async () => {
  await asTenant(tenantA.id, async () => {
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
           VALUES ($1, 'branch.created', 'branch', 'by nobody', 'user')`,
          [tenantA.id],
        ),
      (e) => e.constraint === 'audit_event_human_actions_have_an_actor',
    );
  });
});

test('an event that says nothing at all is refused', async () => {
  await asTenant(tenantA.id, async () => {
    // No before, no after, no summary: a row recording that something happened
    // without recording anything about it.
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO audit_event (tenant_id, action, entity_type, actor_kind)
           VALUES ($1, 'branch.created', 'branch', 'system')`,
          [tenantA.id],
        ),
      (e) => e.constraint === 'audit_event_says_something',
    );
  });
});

test('an action must name a subject and a verb', async () => {
  await asTenant(tenantA.id, async () => {
    await assert.rejects(
      () =>
        app.query(
          `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
           VALUES ($1, 'something happened', 'branch', 'vague', 'system')`,
          [tenantA.id],
        ),
      (e) => e.constraint === 'audit_event_action_shape',
    );
  });
});

test('before and after survive the row they describe', async () => {
  const entityId = randomUUID();
  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, entity_id, actor_kind, before, after)
     VALUES ($1, 'branch.renamed', 'branch', $2, 'system', $3, $4)`,
    [tenantA.id, entityId, { name: 'Old' }, { name: 'New' }],
  );

  await asTenant(tenantA.id, async () => {
    const { rows } = await app.query(
      'SELECT before, after FROM audit_event WHERE entity_id = $1',
      [entityId],
    );
    assert.equal(rows[0].before.name, 'Old');
    assert.equal(rows[0].after.name, 'New');
  });
});

test('events written by one transaction share a txid', async () => {
  await owner.query('BEGIN');
  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind)
     VALUES ($1, 'invoice.issued', 'invoice', 'one', 'system'),
            ($1, 'ledger.posted', 'ledger', 'two', 'system')`,
    [tenantA.id],
  );
  await owner.query('COMMIT');

  const { rows } = await owner.query(
    `SELECT txid FROM audit_event WHERE summary IN ('one', 'two')`,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].txid, rows[1].txid, 'one action across two tables should read as one');
});

test('an audit event survives the deletion of the user who caused it', async () => {
  const user = await owner.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantA.id, 'Departing Clerk', 'clerk@alpha-school.example'],
  );
  const userId = user.rows[0].id;

  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, actor_user_id, actor_label, summary)
     VALUES ($1, 'receipt.issued', 'receipt', $2, 'Departing Clerk', 'issued a receipt')`,
    [tenantA.id, userId],
  );

  // No foreign key on actor_user_id, deliberately: an audit trail that can be
  // erased by deleting the account is not an audit trail.
  await owner.query('DELETE FROM app_user WHERE id = $1', [userId]);

  const { rows } = await owner.query(
    'SELECT actor_user_id, actor_label FROM audit_event WHERE actor_user_id = $1',
    [userId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_label, 'Departing Clerk', 'the name must outlive the account');
});

// ------------------------------------------------- who they were acting as

test('an event records the role held at the time, not the role held now', async () => {
  const entityId = randomUUID();
  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, entity_id, actor_user_id, actor_label, actor_role, summary)
     VALUES ($1, 'invoice.voided', 'invoice', $2, $3, 'Head Teacher', 'principal,accounts', 'voided an invoice')`,
    [tenantA.id, entityId, tenantA.user],
  );

  // The point of the column: revoke every role and the record still says what
  // they were acting as. Nothing else can answer that afterwards.
  await owner.query('DELETE FROM role_grant WHERE user_id = $1', [tenantA.user]);

  const { rows } = await owner.query(
    'SELECT actor_role FROM audit_event WHERE entity_id = $1',
    [entityId],
  );
  assert.equal(rows[0].actor_role, 'principal,accounts');
});

test('a reason is recorded when the action carries one', async () => {
  const entityId = randomUUID();
  await owner.query(
    `INSERT INTO audit_event (tenant_id, action, entity_type, entity_id, actor_kind, summary, reason)
     VALUES ($1, 'concession.declined', 'concession', $2, 'system', 'declined', 'Sibling discount already applied')`,
    [tenantA.id, entityId],
  );
  const { rows } = await owner.query('SELECT reason FROM audit_event WHERE entity_id = $1', [
    entityId,
  ]);
  assert.match(rows[0].reason, /Sibling discount/);
});

test('a malformed address is refused rather than stored as text', async () => {
  await assert.rejects(() =>
    owner.query(
      `INSERT INTO audit_event (tenant_id, action, entity_type, actor_kind, summary, ip)
       VALUES ($1, 'branch.created', 'branch', 'system', 'x', 'not-an-address')`,
      [tenantA.id],
    ),
  );
});

// ------------------------------------------------------------ impersonation

test('an impersonated action records both the authority and the person', async () => {
  const entityId = randomUUID();
  const operator = randomUUID();

  await owner.query(
    `INSERT INTO audit_event
       (tenant_id, action, entity_type, entity_id, actor_user_id, actor_label, actor_role,
        impersonated_by, impersonated_by_label, summary)
     VALUES ($1, 'student.updated', 'student', $2, $3, 'Head Teacher', 'principal',
             $4, 'Support: priya@ai-school.example', 'corrected a spelling')`,
    [tenantA.id, entityId, tenantA.user, operator],
  );

  const { rows } = await owner.query(
    'SELECT actor_user_id, impersonated_by, impersonated_by_label FROM audit_event WHERE entity_id = $1',
    [entityId],
  );

  // actor_user_id stays the school's own user - that is whose authority was
  // used. impersonated_by is who was actually at the keyboard, which is the
  // question a school asks when it finds a change it did not make.
  assert.equal(rows[0].actor_user_id, tenantA.user);
  assert.equal(rows[0].impersonated_by, operator);
  assert.match(rows[0].impersonated_by_label, /Support/);
});

test('an impersonation id without a label is refused', async () => {
  // An id alone is unreadable in a trail whose purpose is being read.
  await assert.rejects(
    () =>
      owner.query(
        `INSERT INTO audit_event (tenant_id, action, entity_type, actor_kind, summary, impersonated_by)
         VALUES ($1, 'student.updated', 'student', 'system', 'x', $2)`,
        [tenantA.id, randomUUID()],
      ),
    (e) => e.constraint === 'audit_event_impersonation_named',
  );
});

test('every impersonated action at a school is findable together', async () => {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS c FROM audit_event
      WHERE tenant_id = $1 AND impersonated_by IS NOT NULL`,
    [tenantA.id],
  );
  // "Show me everything support did here" is the first query a school runs
  // when it asks the question at all.
  assert.ok(rows[0].c > 0);
});
