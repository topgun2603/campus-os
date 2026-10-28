import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * ai_proposal, and the role that can write it and nothing else. S4-AI-01.
 *
 * CLAUDE.md: "The AI service writes ai_proposal and nothing else. There is no
 * code path from a model to marks, money, or a student record." This file
 * proves the database half of that sentence - that the path does not exist
 * because Postgres refuses it, not because the Python happens not to try.
 *
 * Three connections, the three parties:
 *   owner - fixtures, and the "even the owner" checks
 *   app   - ai_school_app, the API, where a person decides
 *   ai    - ai_school_ai, the AI service, which may only propose
 *
 * The AI connection is the owner's session after SET ROLE ai_school_ai. A
 * role is cluster-wide, and on a laptop whose data directory predates 0055 it
 * exists without a password (0055 creates it NOLOGIN; bootstrap gives it a
 * login). SET ROLE checks privileges and row level security exactly as a
 * login would - current_user is what both consult - and the first test
 * asserts the switch took, so a connection that silently stayed superuser
 * cannot pass everything below by bypassing it.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const AI_ROLE = 'ai_school_ai';

/**
 * What the AI role may do, table by table. The whole of it.
 *
 * A later item that gives the AI service something to read (S4-AI-04's
 * question bank, S4-AI-03's attendance features) adds the table here, in the
 * same pull request as the migration that grants it - which is the point: the
 * widening is a line somebody has to write and a reviewer has to read.
 */
const AI_MAY = {
  ai_proposal: ['SELECT', 'INSERT'],
  // S4-AI-04 (0119): the paper drafter reads one school's bank and whether
  // that school bought the Claude add-on. Read only, under SELECT policies.
  question_bank_item: ['SELECT'],
  ai_addon_setting: ['SELECT'],
  // S4-API-03 (0135): whether the platform has switched the add-on on, read
  // under the same tenant policy. The switch is the platform's to write.
  ai_addon_switch: ['SELECT'],
};

const dbName = `ai_school_aiprop_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

let owner;
let app;
let ai;

const A = {};
const B = {};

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

  ai = new pg.Client({ connectionString: ownerUrl.toString() });
  await ai.connect();
  await ai.query(`SET ROLE ${AI_ROLE}`);

  for (const [t, slug] of [
    [A, 'alpha'],
    [B, 'beta'],
  ]) {
    const tenant = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id',
      [`${slug}-${randomUUID().slice(0, 8)}`],
    );
    t.id = tenant.rows[0].id;
    const branch = await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.id],
    );
    t.branch = branch.rows[0].id;
    const user = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'A Teacher', $2) RETURNING id",
      [t.id, `teacher@${slug}.example`],
    );
    t.user = user.rows[0].id;
  }
});

test.after(async () => {
  await ai?.end();
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/** One transaction as a tenant, rolled back - the API's withCurrentTenant. */
async function as(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await fn();
  } finally {
    await client.query('ROLLBACK');
  }
}

/** The same, committed - for rows a later step needs to find. */
async function committed(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn();
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

function proposalValues(t, overrides = {}) {
  return {
    tenant_id: t.id,
    branch_id: t.branch,
    kind: 'paper',
    entity_type: 'exam_paper',
    entity_id: randomUUID(),
    payload: { items: [] },
    evidence: [{ signal: 'bank_item', detail: 'Drawn from the bank' }],
    confidence: 0.8,
    model: 'fake/deterministic-1',
    request_id: 'req-1',
    ...overrides,
  };
}

/** INSERT ... RETURNING *, from whichever connection is asking. */
async function propose(client, values) {
  const cols = Object.keys(values);
  const params = cols.map((c) =>
    c === 'payload' || c === 'evidence' ? JSON.stringify(values[c]) : values[c],
  );
  const { rows } = await client.query(
    `INSERT INTO ai_proposal (${cols.join(', ')})
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    params,
  );
  return rows[0];
}

/** A proposal on file for tenant t, written by the AI role and committed. */
const filed = (t, overrides) => committed(ai, t.id, () => propose(ai, proposalValues(t, overrides)));

/** Asserts Postgres refused for want of a privilege - 42501, nothing else. */
async function refused(promise, what) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, '42501', `${what}: expected permission denied, got ${e.code} ${e.message}`);
    return true;
  });
}

async function violates(promise, constraintOrCode) {
  await assert.rejects(promise, (e) => {
    const got = e.constraint ?? e.code;
    assert.equal(got, constraintOrCode, `expected ${constraintOrCode}, got ${got} (${e.message})`);
    return true;
  });
}

// ------------------------------------------------------------------ the role

test('the AI connection really is ai_school_ai, and it is nobody special', async () => {
  // If SET ROLE had not taken, every refusal below would be a superuser
  // bypassing them - and they would all fail rather than pass, but the first
  // assertion here says why at once.
  const { rows } = await ai.query(
    `SELECT current_user, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb, r.rolinherit
       FROM pg_roles r WHERE r.rolname = current_user`,
  );
  assert.equal(rows[0].current_user, AI_ROLE);
  assert.equal(rows[0].rolsuper, false);
  assert.equal(rows[0].rolbypassrls, false, 'a role that bypasses RLS sees every school');
  assert.equal(rows[0].rolcreaterole, false);
  assert.equal(rows[0].rolcreatedb, false);
});

test('the AI role is a member of no other role, so it inherits nothing', async () => {
  const { rows } = await owner.query(
    `SELECT g.rolname FROM pg_auth_members m
       JOIN pg_roles g ON g.oid = m.roleid
       JOIN pg_roles u ON u.oid = m.member
      WHERE u.rolname = $1`,
    [AI_ROLE],
  );
  assert.deepEqual(rows, []);
});

// ------------------------------------------------------ the whole catalogue

test('across every relation in the schema, the AI role holds only what AI_MAY lists', async () => {
  // Every table, view and partition there is - including the ones written
  // after this file, which is what makes this the test that matters. A
  // future migration that grants the AI role anything fails here until
  // AI_MAY says so.
  const { rows } = await owner.query(
    `SELECT c.relname, p.privilege
       FROM pg_class c
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p(privilege)
      WHERE c.relnamespace = 'public'::regnamespace
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_table_privilege($1, c.oid, p.privilege)
      ORDER BY 1, 2`,
    [AI_ROLE],
  );
  const held = {};
  for (const r of rows) (held[r.relname] ??= []).push(r.privilege);
  for (const list of Object.values(held)) list.sort();
  const expected = Object.fromEntries(
    Object.entries(AI_MAY).map(([t, ps]) => [t, [...ps].sort()]),
  );
  assert.deepEqual(held, expected);

  // The sanity check that the walk walked something.
  const { rows: count } = await owner.query(
    "SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p')",
  );
  assert.ok(count[0].n > 50, `only ${count[0].n} tables seen`);
});

test('no column-level grant hides a privilege the table-level walk would miss', async () => {
  const { rows } = await owner.query(
    `SELECT c.relname, p.privilege
       FROM pg_class c
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS p(privilege)
      WHERE c.relnamespace = 'public'::regnamespace
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_any_column_privilege($1, c.oid, p.privilege)
        AND NOT has_table_privilege($1, c.oid, p.privilege)`,
    [AI_ROLE],
  );
  assert.deepEqual(rows, []);
});

test('the AI role can use no sequence and create nothing', async () => {
  const { rows } = await owner.query(
    `SELECT c.relname FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
        AND (has_sequence_privilege($1, c.oid, 'USAGE') OR has_sequence_privilege($1, c.oid, 'UPDATE'))`,
    [AI_ROLE],
  );
  assert.deepEqual(rows, []);

  const { rows: schema } = await owner.query(
    "SELECT has_schema_privilege($1, 'public', 'CREATE') AS can_create",
    [AI_ROLE],
  );
  assert.equal(schema[0].can_create, false);
  await refused(ai.query('CREATE TABLE ai_side_channel (id int)'), 'CREATE TABLE');
});

test('no SECURITY DEFINER function is a side door', async () => {
  // A SECURITY DEFINER function runs as its owner. If the AI role could call
  // one that writes (app_resolve_payment, say), grants on tables would not
  // matter. Trigger functions are excluded: Postgres will not call them
  // directly, whoever holds EXECUTE.
  const { rows } = await owner.query(
    `SELECT p.proname
       FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace
        AND p.prosecdef
        AND p.prorettype <> 'trigger'::regtype
        AND has_function_privilege($1, p.oid, 'EXECUTE')`,
    [AI_ROLE],
  );
  assert.deepEqual(rows, []);
});

// ------------------------------------- refused, by Postgres, in practice

const NOT_A_PROPOSAL = [
  // marks
  ['exam_mark', 'INSERT INTO exam_mark (tenant_id) VALUES ($1)'],
  ['exam_mark', 'UPDATE exam_mark SET marks_awarded = 100'],
  // money
  ['payment', 'INSERT INTO payment (tenant_id) VALUES ($1)'],
  ['invoice', 'UPDATE invoice SET status = status'],
  ['journal_entry', 'DELETE FROM journal_entry'],
  // a student record
  ['student', "INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $1, 'X', 'X')"],
  ['student', "UPDATE student SET counsellor_notes = 'at risk'"],
  ['student', 'SELECT full_name FROM student'],
  // the paper a proposal would be committed into
  ['question_bank_item', 'DELETE FROM question_bank_item'],
  // the audit trail - the trigger writes it; the role may not
  ['audit_event', "INSERT INTO audit_event (tenant_id, action, entity_type, summary) VALUES ($1, 'x.y', 'x', 'forged')"],
  // permissions
  ['role_grant', 'DELETE FROM role_grant'],
];

for (const [table, sql] of NOT_A_PROPOSAL) {
  test(`the AI role is refused: ${sql.split(' ')[0]} on ${table}`, async () => {
    await as(ai, A.id, async () => {
      await refused(
        ai.query(sql, sql.includes('$1') ? [A.id] : []),
        `${table}`,
      );
    });
  });
}

test('the AI role cannot change or remove a proposal once written, its own included', async () => {
  const p = await filed(A);
  await as(ai, A.id, async () => {
    await refused(
      ai.query("UPDATE ai_proposal SET status = 'accepted' WHERE id = $1", [p.id]),
      'UPDATE ai_proposal',
    );
  });
  await as(ai, A.id, async () => {
    await refused(ai.query('DELETE FROM ai_proposal WHERE id = $1', [p.id]), 'DELETE ai_proposal');
  });
  await as(ai, A.id, async () => {
    await refused(ai.query('TRUNCATE ai_proposal'), 'TRUNCATE ai_proposal');
  });
});

// ------------------------------------------------------------ tenancy

test('the AI role sees zero rows of another school, and zero with no school set', async () => {
  const mine = await filed(A);
  await filed(B);

  await as(ai, A.id, async () => {
    const { rows } = await ai.query('SELECT id, tenant_id FROM ai_proposal');
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => r.tenant_id === A.id), "another school's proposal leaked");
    assert.ok(rows.some((r) => r.id === mine.id));
  });

  await as(ai, null, async () => {
    const { rows } = await ai.query('SELECT id FROM ai_proposal');
    assert.equal(rows.length, 0, 'no tenant must mean no rows, not every row');
  });
});

test('the AI role cannot file a proposal into a school other than the one it named', async () => {
  await as(ai, A.id, async () => {
    // RLS's WITH CHECK, which Postgres reports as 42501.
    await refused(propose(ai, proposalValues(B)), 'cross-tenant INSERT');
  });
});

test("a proposal cannot point at another school's campus, requester or proposal", async () => {
  const theirs = await filed(B);
  await as(ai, A.id, async () => {
    await violates(
      propose(ai, proposalValues(A, { branch_id: B.branch })),
      'ai_proposal_branch_same_tenant',
    );
  });
  await as(ai, A.id, async () => {
    await violates(
      propose(ai, proposalValues(A, { requested_by: B.user })),
      'ai_proposal_requested_by_same_tenant',
    );
  });
  await as(ai, A.id, async () => {
    await violates(
      propose(ai, proposalValues(A, { supersedes_id: theirs.id })),
      'ai_proposal_supersedes_same_tenant',
    );
  });
});

test("the API sees zero rows of another school's proposals", async () => {
  const theirs = await filed(B);
  await as(app, A.id, async () => {
    const { rows } = await app.query('SELECT id FROM ai_proposal WHERE id = $1', [theirs.id]);
    assert.equal(rows.length, 0);
    const { rowCount } = await app.query(
      "UPDATE ai_proposal SET status = 'rejected', rejected_by = $2, rejected_by_label = 'x', rejected_at = now(), decision_reason = 'x' WHERE id = $1",
      [theirs.id, A.user],
    );
    assert.equal(rowCount, 0, "deciding another school's proposal touched a row");
  });
});

// ------------------------------------------------------ what a proposal is

test('a proposal is written proposed, and arrives with nobody having decided it', async () => {
  const p = await filed(A, { requested_by: A.user });
  assert.equal(p.status, 'proposed');
  assert.equal(p.confirmed_by, null);
  assert.equal(p.confirmed_at, null);
  assert.equal(p.rejected_at, null);
  assert.equal(p.requested_by, A.user);
});

test('the AI role cannot file a proposal that arrives already accepted', async () => {
  await as(ai, A.id, async () => {
    await assert.rejects(
      propose(
        ai,
        proposalValues(A, {
          status: 'accepted',
          confirmed_by: A.user,
          confirmed_by_label: 'A Teacher',
          confirmed_at: new Date(),
        }),
      ),
      (e) => ['42501', '23514'].includes(e.code),
    );
  });
  // And not even the owner, whom no policy binds: the guard trigger does.
  await as(owner, null, async () => {
    await violates(
      propose(
        owner,
        proposalValues(A, {
          status: 'accepted',
          confirmed_by: A.user,
          confirmed_by_label: 'A Teacher',
          confirmed_at: new Date(),
        }),
      ),
      '23514',
    );
  });
});

for (const [why, overrides, constraint] of [
  ['without evidence', { evidence: [] }, 'ai_proposal_has_evidence'],
  ['with evidence that is not a list', { evidence: { signal: 'x' } }, 'ai_proposal_has_evidence'],
  ['with a payload that is not an object', { payload: [1, 2] }, 'ai_proposal_payload_is_object'],
  ['with a confidence above one', { confidence: 1.5 }, 'ai_proposal_confidence_is_a_probability'],
  ['of a kind nobody built', { kind: 'verdict' }, 'ai_proposal_kind_known'],
  ['about an entity named in prose', { entity_type: 'Student Record' }, 'ai_proposal_entity_type_shape'],
  ['without a model name', { model: ' ' }, 'ai_proposal_model_named'],
  ['with a request id that forges a log line', { request_id: 'a\nb' }, 'ai_proposal_request_id_shape'],
]) {
  test(`a proposal ${why} is refused`, async () => {
    await as(ai, A.id, async () => {
      await violates(propose(ai, proposalValues(A, overrides)), constraint);
    });
  });
}

test('an idempotency key is used once per school, and two schools may share one', async () => {
  const key = `retry-${randomUUID()}`;
  await filed(A, { idempotency_key: key });
  await filed(B, { idempotency_key: key });
  await as(ai, A.id, async () => {
    await violates(propose(ai, proposalValues(A, { idempotency_key: key })), 'ai_proposal_idempotency');
  });
});

// ----------------------------------------------------------- the audit trail

test('filing a proposal writes its audit event in the same transaction, as the AI', async () => {
  const p = await filed(A, { request_id: 'trace-abc' });
  const { rows } = await owner.query(
    `SELECT actor_kind, actor_user_id, actor_label, action, entity_type, branch_id, request_id, after
       FROM audit_event WHERE entity_id = $1`,
    [p.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_kind, 'ai');
  assert.equal(rows[0].actor_user_id, null);
  assert.equal(rows[0].actor_label, 'AI service (fake/deterministic-1)');
  assert.equal(rows[0].action, 'ai_proposal.proposed');
  assert.equal(rows[0].entity_type, 'ai_proposal');
  assert.equal(rows[0].branch_id, A.branch);
  assert.equal(rows[0].request_id, 'trace-abc');
  assert.equal(rows[0].after.kind, 'paper');
  // Not a second copy of what the model said: the proposal row is the record.
  assert.equal(rows[0].after.payload, undefined);
  assert.equal(rows[0].after.evidence, undefined);
});

test('a proposal rolled back leaves no audit event, and the reverse holds too', async () => {
  let id;
  await as(ai, A.id, async () => {
    id = (await propose(ai, proposalValues(A))).id;
  });
  const { rows } = await owner.query('SELECT 1 FROM audit_event WHERE entity_id = $1', [id]);
  assert.equal(rows.length, 0);
});

// --------------------------------------------------------------- superseding

test('a regenerate supersedes the undecided proposal it replaces, and says so twice', async () => {
  const entity = randomUUID();
  const first = await filed(A, { entity_id: entity });
  const second = await filed(A, { entity_id: entity, supersedes_id: first.id });

  const { rows } = await owner.query(
    'SELECT status, superseded_by_id FROM ai_proposal WHERE id = $1',
    [first.id],
  );
  assert.equal(rows[0].status, 'superseded');
  assert.equal(rows[0].superseded_by_id, second.id);

  const { rows: trail } = await owner.query(
    "SELECT action FROM audit_event WHERE entity_id = $1 AND action = 'ai_proposal.superseded'",
    [first.id],
  );
  assert.equal(trail.length, 1);
});

test('a decided proposal cannot be superseded, nor one about something else', async () => {
  const entity = randomUUID();
  const decided = await filed(A, { entity_id: entity });
  await committed(app, A.id, () =>
    app.query(
      `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2,
              confirmed_by_label = 'A Teacher', confirmed_at = now() WHERE id = $1`,
      [decided.id, A.user],
    ),
  );
  await as(ai, A.id, async () => {
    await violates(
      propose(ai, proposalValues(A, { entity_id: entity, supersedes_id: decided.id })),
      '23514',
    );
  });

  const other = await filed(A);
  await as(ai, A.id, async () => {
    await violates(propose(ai, proposalValues(A, { supersedes_id: other.id })), '23514');
  });
});

// ------------------------------------------------- a human decides, via the API

test('the API cannot file a proposal: proposals come from the AI service only', async () => {
  await as(app, A.id, async () => {
    await refused(propose(app, proposalValues(A)), 'API INSERT ai_proposal');
  });
});

test('the API cannot delete a proposal or rewrite what the model said', async () => {
  const p = await filed(A);
  await as(app, A.id, async () => {
    await refused(app.query('DELETE FROM ai_proposal WHERE id = $1', [p.id]), 'API DELETE');
  });
  // Since 0183 the API holds UPDATE on payload and evidence, for one move only:
  // redacting a read whose scan was purged (S4-API-20). Anything else is the guard's refusal.
  await as(app, A.id, async () => {
    await assert.rejects(
      app.query(`UPDATE ai_proposal SET payload = '{"edited": true}' WHERE id = $1`, [p.id]),
      (e) => e.code === '23514' && /cannot be edited/.test(e.message),
      'API UPDATE payload',
    );
  });
  await as(app, A.id, async () => {
    await assert.rejects(
      app.query(
        'UPDATE ai_proposal SET payload = ai_proposal_read_redacted(payload), evidence = ai_proposal_purged_evidence() WHERE id = $1',
        [p.id],
      ),
      (e) => e.code === '23514',
      'API redacting a read with no purged scan',
    );
  });
  await as(app, A.id, async () => {
    await refused(
      app.query('UPDATE ai_proposal SET superseded_by_id = id WHERE id = $1', [p.id]),
      'API UPDATE superseded_by_id',
    );
  });
});

test('a person confirms through the API, and is named', async () => {
  const p = await filed(A);
  const { rows } = await committed(app, A.id, () =>
    app.query(
      `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2,
              confirmed_by_label = 'A Teacher', confirmed_at = now()
        WHERE id = $1 RETURNING status, confirmed_by`,
      [p.id, A.user],
    ),
  );
  assert.deepEqual(rows[0], { status: 'accepted', confirmed_by: A.user });
});

test('a confirmation must name somebody, and somebody of this school', async () => {
  const p = await filed(A);
  await as(app, A.id, async () => {
    await violates(
      app.query("UPDATE ai_proposal SET status = 'accepted', confirmed_at = now() WHERE id = $1", [
        p.id,
      ]),
      'ai_proposal_accepted_names_the_confirmer',
    );
  });
  await as(app, A.id, async () => {
    await violates(
      app.query(
        `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2,
                confirmed_by_label = 'Their Teacher', confirmed_at = now() WHERE id = $1`,
        [p.id, B.user],
      ),
      'ai_proposal_confirmed_by_same_tenant',
    );
  });
});

test('a rejection says why', async () => {
  const p = await filed(A);
  await as(app, A.id, async () => {
    await violates(
      app.query(
        `UPDATE ai_proposal SET status = 'rejected', rejected_by = $2,
                rejected_by_label = 'A Teacher', rejected_at = now() WHERE id = $1`,
        [p.id, A.user],
      ),
      'ai_proposal_rejection_says_why',
    );
  });
});

test('the API cannot mark a proposal superseded: only a newer proposal does that', async () => {
  const p = await filed(A);
  await as(app, A.id, async () => {
    await violates(
      app.query("UPDATE ai_proposal SET status = 'superseded' WHERE id = $1", [p.id]),
      'ai_proposal_superseded_names_its_successor',
    );
  });
});

test('a decision is made once', async () => {
  const p = await filed(A);
  await committed(app, A.id, () =>
    app.query(
      `UPDATE ai_proposal SET status = 'rejected', rejected_by = $2, rejected_by_label = 'A Teacher',
              rejected_at = now(), decision_reason = 'Wrong syllabus' WHERE id = $1`,
      [p.id, A.user],
    ),
  );
  await as(app, A.id, async () => {
    await violates(
      app.query(
        `UPDATE ai_proposal SET status = 'accepted', rejected_by = NULL, rejected_by_label = NULL,
                rejected_at = NULL, decision_reason = NULL, confirmed_by = $2,
                confirmed_by_label = 'A Teacher', confirmed_at = now() WHERE id = $1`,
        [p.id, A.user],
      ),
      '23514',
    );
  });
  await as(app, A.id, async () => {
    await violates(
      app.query("UPDATE ai_proposal SET decision_reason = 'Second thoughts' WHERE id = $1", [p.id]),
      '23514',
    );
  });
});

test('what a model proposed cannot be edited even by the owner', async () => {
  const p = await filed(A);
  await as(owner, null, async () => {
    await violates(
      owner.query(`UPDATE ai_proposal SET payload = '{"edited": true}' WHERE id = $1`, [p.id]),
      '23514',
    );
  });
});
