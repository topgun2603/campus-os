import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Two platform operators set the network commission rate (S2-PAY-16,
 * ADR-0015), against the real application and database.
 *
 * What must never happen:
 *
 * - a rate that one person decided alone, or that its proposer approved;
 * - a rate that applies to an order already opened, or from a moment past;
 * - a rate approved twice, or after it was withdrawn, replaced or lapsed;
 * - the answer to "who may" coming from a role's name rather than a row;
 * - a school reading or writing any of it;
 * - any of it without an audit row.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_rates_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const ACCOUNT = 'acc_platform_rates';

let owner;
let app;
let base;
const id = {};
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  /*
   * The platform tenant and its operator role exist before 0114, as they do
   * on a real deployment, so the preset cell is the migration's to write.
   */
  const before0114 = await mkdtemp(join(tmpdir(), 'ais-rates-'));
  for (const file of await readdir(MIGRATIONS)) {
    if (/^\d{4}_.*\.sql$/.test(file) && file < '0114') await copyFile(join(MIGRATIONS, file), join(before0114, file));
  }
  await migrate({ databaseUrl: ownerUrl.toString(), dir: before0114 });
  await rm(before0114, { recursive: true, force: true });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.TRUST_PROXY_HOPS = '1';

  const authMod = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new authMod.AuthService(new DatabaseService(), new authMod.TokensService(), {
    send: () => Promise.resolve(),
  });

  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  id.platform = (
    await owner.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id")
  ).rows[0].id;
  id.operatorRole = (
    await owner.query("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'platform_operator', 'Operator') RETURNING id", [
      id.platform,
    ])
  ).rows[0].id;
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  // 0114 granted the operator the cell; 0207 (S4-PLT-06) moved it to the LMS operator, whose staff decide rates.
  id.lmsRole = (await owner.query("SELECT id FROM role WHERE tenant_id = $1 AND key = 'lms_operator'", [id.platform])).rows[0].id;

  // Three LMS operators through the preset, one reader, one role with no cell.
  for (const who of ['asha', 'bala', 'chitra']) {
    id[who] = await person(auth, id.platform, who, id.lmsRole);
  }
  const reader = await role(id.platform, 'rates_reader', [['network_commission', 'R']]);
  id.reader = await person(auth, id.platform, 'reader', reader);
  const support = await role(id.platform, 'support_only', []);
  id.support = await person(auth, id.platform, 'support', support);

  // A school whose principal authored the very same cell for itself.
  id.school = (await owner.query("INSERT INTO tenant (slug, name) VALUES ('rates-school', 'Rates School') RETURNING id"))
    .rows[0].id;
  await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [id.school]);
  const principal = await role(id.school, 'principal', [
    ['network_commission', 'A'],
    ['invoicing_payments', 'A'],
  ]);
  id.head = await person(auth, id.school, 'head', principal);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['asha', 'bala', 'chitra', 'reader', 'support']) token[who] = await signIn('platform', who);
  token.head = await signIn('rates-school', 'head');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function role(tenantId, key, cells) {
  const r = await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key]);
  for (const [module, level] of cells) {
    await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      r.rows[0].id,
      module,
      level,
    ]);
  }
  return r.rows[0].id;
}

async function person(auth, tenantId, name, roleId) {
  const u = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, `${name}@rates.example`],
  );
  await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
    [tenantId, u.rows[0].id, roleId],
  );
  return u.rows[0].id;
}

let ips = 0;
const call = async (who, method, path, payload) => {
  ips += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(ips / 250)}.${ips % 250}`,
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

async function signIn(tenantSlug, name) {
  const r = await call(null, 'POST', 'auth/password', {
    tenantSlug,
    email: `${name}@rates.example`,
    password: PASSWORD,
  });
  assert.equal(r.status, 200, r.text);
  return r.body.accessToken;
}

const PATH = 'platform/network/commission';
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
let moment = 0;
/** A distinct start each time: one rate per moment. */
const nextStart = () => later(2 + (moment += 1) / 24);
const propose = (who, body = {}) =>
  call(who, 'POST', `${PATH}/proposals`, {
    rateBp: 1000,
    platformAccountRef: ACCOUNT,
    effectiveFrom: nextStart(),
    note: 'Owner decision C3: ten per cent',
    ...body,
  });
const approve = (who, proposal) => call(who, 'POST', `${PATH}/proposals/${proposal}/approve`, {});
const withdraw = (who, proposal) => call(who, 'POST', `${PATH}/proposals/${proposal}/withdraw`, {});

const audits = async (tenantId, action) =>
  (
    await owner.query('SELECT entity_id, summary, after FROM audit_event WHERE tenant_id = $1 AND action = $2', [
      tenantId,
      action,
    ])
  ).rows;
const rates = async () =>
  (await owner.query('SELECT * FROM network_commission WHERE tenant_id = $1 ORDER BY effective_from', [id.open])).rows;

test('0114 wrote the preset as a permission row, which 0207 moved to the LMS operator, and gave the platform a branch', async () => {
  const cell = (roleId) =>
    owner.query('SELECT level FROM role_permission WHERE role_id = $1 AND module = $2', [roleId, 'network_commission']);
  assert.deepEqual((await cell(id.lmsRole)).rows, [{ level: 'A' }]);
  assert.deepEqual((await cell(id.operatorRole)).rows, []);
  const branches = await owner.query('SELECT code FROM branch WHERE tenant_id = $1', [id.platform]);
  assert.equal(branches.rows.length, 1);
});

test('a proposal changes nothing until a different operator approves it', async () => {
  const before = await rates();
  const effectiveFrom = later(3);
  const proposed = await propose('asha', { rateBp: 750, effectiveFrom });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(proposed.body.state, 'pending');
  assert.equal(proposed.body.canApprove, false, 'the proposer cannot approve their own');
  assert.equal((await rates()).length, before.length, 'nothing written yet');

  const seen = await call('bala', 'GET', PATH);
  assert.equal(seen.status, 200, seen.text);
  assert.equal(seen.body.pending.id, proposed.body.id);
  assert.equal(seen.body.pending.canApprove, true);
  assert.equal(seen.body.inForce.rateBp, 0, 'the seeded 0% stays in force');

  const approved = await approve('bala', proposed.body.id);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.state, 'approved');

  const after = await rates();
  assert.equal(after.length, before.length + 1);
  const written = after.find((r) => r.effective_from.toISOString() === effectiveFrom);
  assert.equal(written.rate_bp, 750);
  assert.equal(written.platform_account_ref, ACCOUNT);
  assert.match(written.decided_by_label, /Proposed by asha.*approved by bala/);

  // Scheduled, not in force: orders opened before it starts keep 0%.
  const overview = (await call('reader', 'GET', PATH)).body;
  assert.equal(overview.inForce.rateBp, 0);
  assert.equal(overview.rates.find((r) => r.id === written.id).status, 'scheduled');

  // Audited in the open tenant (proposal, approval, the terms) and the platform's own.
  assert.equal((await audits(id.open, 'network_commission.proposed')).length >= 1, true);
  const set = await audits(id.open, 'network_commission.set');
  assert.equal(set.at(-1).entity_id, written.id);
  assert.equal(set.at(-1).after.rateBp, 750);
  assert.equal((await audits(id.platform, 'network_commission.proposal_approved')).length >= 1, true);
});

test('the history lists every rate, latest start first, and the proposals', async () => {
  const overview = (await call('reader', 'GET', PATH)).body;
  const starts = overview.rates.map((r) => r.effectiveFrom);
  assert.deepEqual(starts, [...starts].sort().reverse());
  // One in force per rule: here the schools' default and the creators'.
  const inForce = overview.rates.filter((r) => r.status === 'in_force');
  assert.deepEqual(inForce.map((r) => `${r.sellerKind}:${r.scope}`).sort(), ['creator:default', 'school:default']);
  assert.equal(overview.inForce.sellerKind, 'school');
  assert.equal(overview.creatorDefault.sellerKind, 'creator');
  assert.ok(overview.rates.some((r) => r.decidedBy === 'Migration 0100'));
  assert.ok(overview.rates.some((r) => r.decidedBy === 'Migration 0162'));
  assert.ok(overview.proposals.length >= 1);
});

test('the other holders are told by notice; the proposer and a mere reader are not', async () => {
  const proposed = await propose('asha');
  const { rows } = await owner.query(
    `SELECT user_id FROM user_notice WHERE tenant_id = $1 AND about_id = $2 AND kind = 'network_commission_proposed'`,
    [id.platform, proposed.body.id],
  );
  assert.deepEqual(rows.map((r) => r.user_id).sort(), [id.bala, id.chitra].sort());
  assert.equal(
    (await audits(id.platform, 'user_notice.created')).filter((e) => e.after.proposal === proposed.body.id).length,
    2,
  );
  await withdraw('asha', proposed.body.id);
});

test('the proposer cannot approve their own rate, and the database refuses it too', async () => {
  const proposed = await propose('asha');
  const self = await approve('asha', proposed.body.id);
  assert.equal(self.status, 403, self.text);
  await assert.rejects(
    owner.query(
      `UPDATE network_commission_proposal
          SET state = 'approved', decided_by = proposed_by, decided_at = now(),
              commission_id = (SELECT id FROM network_commission LIMIT 1)
        WHERE id = $1`,
      [proposed.body.id],
    ),
    /network_commission_proposal_not_self_approved/,
  );
  await withdraw('asha', proposed.body.id);
});

test('two operators approving at once: one applies, the other gets 409', async () => {
  const before = (await rates()).length;
  const proposed = await propose('asha');
  const results = await Promise.all([approve('bala', proposed.body.id), approve('chitra', proposed.body.id)]);
  assert.deepEqual(
    results.map((r) => r.status).sort(),
    [200, 409],
    results.map((r) => r.text).join(' | '),
  );
  assert.equal((await rates()).length, before + 1);
  assert.equal(
    (await audits(id.open, 'network_commission.proposal_approved')).filter((e) => e.entity_id === proposed.body.id)
      .length,
    1,
  );
});

test('a withdrawn proposal cannot be approved', async () => {
  const proposed = await propose('asha');
  const taken = await withdraw('bala', proposed.body.id);
  assert.equal(taken.status, 200, taken.text);
  assert.equal(taken.body.state, 'withdrawn');
  const late = await approve('bala', proposed.body.id);
  assert.equal(late.status, 409, late.text);
  assert.match(late.body.message, /withdrawn/);
  assert.equal((await withdraw('asha', proposed.body.id)).status, 409);
  assert.equal((await audits(id.open, 'network_commission.proposal_withdrawn')).length >= 1, true);
});

test('proposing again replaces the pending one, which can then not be approved', async () => {
  const first = await propose('asha');
  const second = await propose('bala');
  assert.equal(second.status, 201, second.text);
  const late = await approve('chitra', first.body.id);
  assert.equal(late.status, 409, late.text);
  assert.match(late.body.message, /replaced/);
  assert.equal((await audits(id.open, 'network_commission.proposal_replaced')).some((e) => e.entity_id === first.body.id), true);
  await withdraw('bala', second.body.id);
});

test('a lapsed proposal is refused and recorded as lapsed: seven days, or its start passed', async () => {
  const before = (await rates()).length;
  const stale = await owner.query(
    `INSERT INTO network_commission_proposal
       (tenant_id, branch_id, rate_bp, platform_account_ref, effective_from, note,
        proposed_by, proposed_by_label, proposed_at, expires_at)
     SELECT $1, b.id, 900, $2, now() + interval '30 days', 'old', $3, 'asha',
            now() - interval '8 days', now() - interval '1 day'
       FROM branch b WHERE b.tenant_id = $1
     RETURNING id`,
    [id.open, ACCOUNT, id.asha],
  );
  const late = await approve('bala', stale.rows[0].id);
  assert.equal(late.status, 409, late.text);
  assert.match(late.body.message, /lapsed/);
  const state = await owner.query('SELECT state FROM network_commission_proposal WHERE id = $1', [stale.rows[0].id]);
  assert.equal(state.rows[0].state, 'expired');

  // Within its seven days, but the moment it was to start has gone by.
  const started = await owner.query(
    `INSERT INTO network_commission_proposal
       (tenant_id, branch_id, rate_bp, platform_account_ref, effective_from, note,
        proposed_by, proposed_by_label, proposed_at)
     SELECT $1, b.id, 900, $2, now() - interval '1 hour', 'old', $3, 'asha', now() - interval '2 hours'
       FROM branch b WHERE b.tenant_id = $1
     RETURNING id`,
    [id.open, ACCOUNT, id.asha],
  );
  const past = await approve('bala', started.rows[0].id);
  assert.equal(past.status, 409, past.text);
  assert.equal((await rates()).length, before, 'no rate from a moment already past');
  assert.equal((await audits(id.open, 'network_commission.proposal_expired')).length >= 2, true);
});

test('bounds: rate, GST, account, start and note are checked before anything is written', async () => {
  const cases = [
    [{ rateBp: 5001 }, 400],
    [{ rateBp: -1 }, 400],
    [{ rateBp: 10.5 }, 400],
    [{ gstRateBp: 2801 }, 400],
    [{ platformAccountRef: 'not-an-account' }, 400],
    [{ note: '' }, 400],
    [{ effectiveFrom: 'tomorrow' }, 400],
    [{ platformAccountRef: undefined }, 422],
    [{ effectiveFrom: new Date(Date.now() - 60_000).toISOString() }, 422],
    [{ effectiveFrom: later(400) }, 422],
  ];
  const before = (await owner.query('SELECT count(*)::int AS n FROM network_commission_proposal')).rows[0].n;
  for (const [body, status] of cases) {
    const r = await propose('asha', body);
    assert.equal(r.status, status, `${JSON.stringify(body)}: ${r.text}`);
  }
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM network_commission_proposal')).rows[0].n, before);

  // 0% needs no account, and 50% is the ceiling, not past it.
  const zero = await propose('asha', { rateBp: 0, platformAccountRef: undefined });
  assert.equal(zero.status, 201, zero.text);
  const ceiling = await propose('asha', { rateBp: 5000 });
  assert.equal(ceiling.status, 201, ceiling.text);
  await withdraw('asha', ceiling.body.id);
});

test('a start another rate already has is refused', async () => {
  const taken = (await rates()).at(-1).effective_from.toISOString();
  const r = await propose('asha', { effectiveFrom: taken });
  assert.equal(r.status, 409, r.text);
});

test('who may is a permission row: a reader reads, an operator role without the cell gets nothing', async () => {
  assert.equal((await call('reader', 'GET', PATH)).status, 200);
  assert.equal((await propose('reader')).status, 403);
  assert.equal((await call('support', 'GET', PATH)).status, 403);
  assert.equal((await propose('support')).status, 403);

  // Take the cell off the LMS operator role and its holders hold nothing - the
  // role's name was never the answer.
  await owner.query("DELETE FROM role_permission WHERE role_id = $1 AND module = 'network_commission'", [id.lmsRole]);
  try {
    assert.equal((await call('asha', 'GET', PATH)).status, 403);
    assert.equal((await propose('asha')).status, 403);
  } finally {
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'network_commission', 'A')",
      [id.platform, id.lmsRole],
    );
  }
});

test('a school holding the same cell in its own tenant is refused every route', async () => {
  const pending = (await call('asha', 'GET', PATH)).body.pending;
  const target = pending?.id ?? randomUUID();
  for (const r of [
    await call('head', 'GET', PATH),
    await propose('head'),
    await approve('head', target),
    await withdraw('head', target),
  ]) {
    assert.equal(r.status, 403, r.text);
  }
});

test('cross-tenant: a school’s database session reads zero rows of the rate or its proposals, and writes none', async () => {
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    for (const tenant of [id.school, id.platform]) {
      await app.query('BEGIN');
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
      for (const table of ['network_commission', 'network_commission_proposal']) {
        const seen = await app.query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(seen.rows[0].n, 0, `${table} from ${tenant}`);
      }
      const branch = (await app.query('SELECT id FROM branch LIMIT 1')).rows[0]?.id ?? randomUUID();
      await assert.rejects(
        app.query(
          `INSERT INTO network_commission_proposal
             (tenant_id, branch_id, rate_bp, effective_from, note, proposed_by, proposed_by_label)
           VALUES ($1, $2, 0, now() + interval '1 day', 'mine', $3, 'me')`,
          [id.open, branch, id.head],
        ),
      );
      await app.query('ROLLBACK');
    }
    // And not because the table is empty: the open tenant sees its own.
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    const own = await app.query('SELECT count(*)::int AS n FROM network_commission_proposal');
    assert.ok(own.rows[0].n > 0);
    await assert.rejects(app.query('DELETE FROM network_commission_proposal'), /permission denied/);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
});

test('a decided proposal cannot be rewritten, nor what was proposed', async () => {
  const decided = (
    await owner.query("SELECT id FROM network_commission_proposal WHERE state = 'approved' LIMIT 1")
  ).rows[0].id;
  await assert.rejects(
    owner.query("UPDATE network_commission_proposal SET state = 'withdrawn' WHERE id = $1", [decided]),
    /already approved/,
  );
  await assert.rejects(
    owner.query('UPDATE network_commission_proposal SET rate_bp = 4000 WHERE id = $1', [decided]),
    /cannot be rewritten|already approved/,
  );
});

test('an unknown proposal is a 404, and a malformed id a 400', async () => {
  assert.equal((await approve('bala', randomUUID())).status, 404);
  assert.equal((await approve('bala', 'nope')).status, 400);
});

// ============================================== scoped rules (S4-PAY-02)

test('a category promotion is proposed and approved as its own rule, beside the defaults', async () => {
  const from = nextStart();
  const to = later(20);
  const proposed = await propose('asha', {
    sellerKind: 'creator',
    scope: 'category',
    scopeRef: 'coding-technology',
    rateBp: 1500,
    effectiveFrom: from,
    effectiveTo: to,
    promoLabel: 'Code week',
    note: 'A week of cheaper commission for coding courses',
  });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(proposed.body.scope, 'category');
  assert.equal(proposed.body.promoLabel, 'Code week');

  // A pending default for schools does not replace it: one pending per rule.
  const other = await propose('asha');
  assert.equal(other.status, 201, other.text);
  const still = (await call('reader', 'GET', PATH)).body.proposals.find((p) => p.id === proposed.body.id);
  assert.equal(still.state, 'pending');
  await withdraw('asha', other.body.id);

  const approved = await approve('bala', proposed.body.id);
  assert.equal(approved.status, 200, approved.text);
  const row = (await rates()).find((r) => r.scope === 'category' && r.scope_ref === 'coding-technology');
  assert.equal(row.seller_kind, 'creator');
  assert.equal(row.rate_bp, 1500);
  assert.equal(row.effective_to.toISOString(), to);
  assert.equal(row.promo_label, 'Code week');
  const set = (await audits(id.open, 'network_commission.set')).find((e) => e.entity_id === row.id);
  assert.match(set.summary, /coding-technology category, for creators, promotion "Code week"/);
  assert.equal(set.after.scope, 'category');

  const overview = (await call('reader', 'GET', PATH)).body;
  const listed = overview.rates.find((r) => r.id === row.id);
  assert.equal(listed.status, 'scheduled');
  assert.equal(listed.effectiveTo, to);
});

test('a scoped rule is refused when it names nothing real, or is shaped wrong', async () => {
  const cases = [
    [{ scope: 'category' }, 422, /names its category/],
    [{ scopeRef: 'maths' }, 422, /default names nothing/],
    [{ scope: 'category', scopeRef: 'no-such-category' }, 422, /No such category/],
    [{ sellerKind: 'creator', scope: 'course', scopeRef: randomUUID() }, 422, /No such course/],
    [{ sellerKind: 'creator', scope: 'creator', scopeRef: 'not-a-uuid' }, 422, /No such creator/],
    [{ scope: 'creator', scopeRef: randomUUID() }, 422, /for creators’ sales/],
    [{ effectiveTo: later(30) }, 422, /default never ends/],
    [{ scope: 'category', scopeRef: 'coding-technology', effectiveFrom: later(5), effectiveTo: later(4) }, 422, /ends after it starts/],
    [{ scope: 'galaxy', scopeRef: 'x' }, 400, /scope/],
    [{ sellerKind: 'vendor' }, 400, /sellerKind/],
    [{ rateBp: 5001, sellerKind: 'creator' }, 400, /rateBp/],
  ];
  const before = (await rates()).length;
  for (const [body, status, message] of cases) {
    const r = await propose('asha', body);
    assert.equal(r.status, status, `${JSON.stringify(body)}: ${r.text}`);
    assert.match(r.text, message);
  }
  assert.equal((await rates()).length, before, 'nothing written');
});

test('the database refuses a malformed rule beneath the API', async () => {
  const branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  const insert = (cols) =>
    owner.query(
      `INSERT INTO network_commission
         (tenant_id, branch_id, rate_bp, decided_by_label, effective_from, seller_kind, scope, scope_ref, effective_to)
       VALUES ($1, $2, 0, 'test', now() + interval '400 days', $3, $4, $5, $6)`,
      [id.open, branch, ...cols],
    );
  await assert.rejects(insert(['school', 'default', 'x', null]), /network_commission_scope_has_a_ref/);
  await assert.rejects(insert(['school', 'creator', 'x', null]), /network_commission_creator_scope_is_a_creator/);
  await assert.rejects(insert(['school', 'default', null, new Date(Date.now() + 500 * 86_400_000)]), /network_commission_default_open_ended/);
  await assert.rejects(insert(['school', 'category', 'maths', new Date()]), /network_commission_ends_after_it_starts/);
  await assert.rejects(insert(['vendor', 'default', null, null]), /network_commission_seller_kind_known/);
});

// ------------------------------------------- the operators' preview and pickers (S4-API-39)

/** A creator with one course on the shelf in a category, and rules at every scope written beneath the API. */
async function pricedCourse() {
  const branch = (await owner.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [id.open])).rows[0].id;
  const seller = (await owner.query("INSERT INTO tenant (slug, name, kind, creator_phone) VALUES ('meera-creator', 'Maths with Meera', 'creator', '+919812345670') RETURNING id")).rows[0].id;
  const review = await owner.query(
    `INSERT INTO network_review (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
       seller_course_id, revision, course_title, lesson_count, submitted_by_label, decision, decided_at,
       decided_by_label, seller_kind)
     VALUES ($1, $2, $3, 'Maths with Meera', $4, $5, 1, 'Quadratics made easy', 3, 'x', 'approved', now(), 'Ravi', 'creator') RETURNING id`,
    [id.open, branch, seller, randomUUID(), randomUUID()],
  );
  const entry = (
    await owner.query(
      `INSERT INTO network_catalogue_entry
         (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
          review_id, title, lesson_count, price_paise, gst_rate_bp, status, seller_kind, category_slug)
       VALUES ($1, $2, $3, 'Maths with Meera', $4, $5, 1, $6, 'Quadratics made easy', 3, 49900, 0, 'listed', 'creator', 'coding-technology')
       RETURNING id`,
      [id.open, branch, seller, randomUUID(), randomUUID(), review.rows[0].id],
    )
  ).rows[0].id;
  const rule = (rate, scope, ref, from, to = null, promo = null) =>
    owner.query(
      `INSERT INTO network_commission
         (tenant_id, branch_id, rate_bp, gst_rate_bp, platform_account_ref, decided_by_label, effective_from,
          seller_kind, scope, scope_ref, effective_to, promo_label)
       VALUES ($1, $2, $3, 1800, $4, 'test', $5, 'creator', $6, $7, $8, $9) RETURNING id`,
      [id.open, branch, rate, ACCOUNT, from, scope, ref, to, promo],
    );
  const ago = (days) => new Date(Date.now() - days * 86_400_000);
  const ahead = (days) => new Date(Date.now() + days * 86_400_000);
  await rule(2000, 'category', 'coding-technology', ago(20));
  await rule(1000, 'course', entry, ago(10), ago(5), 'Launch week'); // a promotion that has ended
  await rule(2500, 'creator', seller, ahead(10)); // scheduled
  return { entry, seller, ahead };
}

test('the preview prices a course by the checkout’s own precedence, and shows what each scope offers', async () => {
  const { entry, seller, ahead } = await pricedCourse();

  const now = await call('reader', 'GET', `${PATH}/preview?entryId=${entry}`);
  assert.equal(now.status, 200, now.text);
  assert.equal(now.body.course.title, 'Quadratics made easy');
  assert.equal(now.body.course.sellerKind, 'creator');
  // The course promotion has ended and the creator rule has not started: the category wins.
  assert.equal(now.body.applies.scope, 'category');
  assert.equal(now.body.applies.rateBp, 2000);
  // The default offered is whichever creator default is in force - the migrations seed one.
  const creatorDefault = (await call('reader', 'GET', PATH)).body.creatorDefault;
  assert.deepEqual(
    now.body.chain.map((s) => [s.scope, s.rule?.rateBp ?? null]),
    [['course', null], ['creator', null], ['category', 2000], ['default', creatorDefault.rateBp]],
  );
  assert.equal(now.body.chain.find((s) => s.scope === 'creator').scopeRef, seller);
  assert.equal(now.body.chain.find((s) => s.scope === 'course').scopeName, 'Quadratics made easy');

  // In eleven days the creator rule is in force and is more specific than the category.
  const later = await call('reader', 'GET', `${PATH}/preview?entryId=${entry}&at=${encodeURIComponent(ahead(11).toISOString())}`);
  assert.equal(later.body.applies.scope, 'creator');
  assert.equal(later.body.applies.rateBp, 2500);
  assert.equal(later.body.applies.scopeName, 'Maths with Meera');

  assert.equal((await call('reader', 'GET', `${PATH}/preview?entryId=${randomUUID()}`)).status, 404);
  assert.equal((await call('reader', 'GET', `${PATH}/preview?entryId=nope`)).status, 400);
  assert.equal((await call('support', 'GET', `${PATH}/preview?entryId=${entry}`)).status, 403);
  assert.equal((await call('head', 'GET', `${PATH}/preview?entryId=${entry}`)).status, 403);
});

test('the pickers list what a rule can name, and every rule in the overview carries a name', async () => {
  const targets = await call('reader', 'GET', `${PATH}/targets?sellerKind=creator&q=quadratic`);
  assert.equal(targets.status, 200, targets.text);
  const course = targets.body.courses.find((c) => c.title === 'Quadratics made easy');
  assert.ok(course, 'the course is found by its title');
  assert.equal(course.categorySlug, 'coding-technology');
  // q matches a creator by their own name, not by their courses' titles.
  assert.ok(!targets.body.creators.some((c) => c.name === 'Maths with Meera'));
  const byName = await call('reader', 'GET', `${PATH}/targets?sellerKind=creator&q=meera`);
  assert.ok(byName.body.creators.some((c) => c.name === 'Maths with Meera' && c.courseCount === 1));
  assert.ok(targets.body.categories.some((c) => c.slug === 'coding-technology'));
  assert.equal((await call('reader', 'GET', `${PATH}/targets?sellerKind=school&q=quadratic`)).body.courses.length, 0);
  assert.equal((await call('reader', 'GET', `${PATH}/targets?sellerKind=vendor`)).status, 400);

  const overview = (await call('reader', 'GET', PATH)).body;
  const named = (scope) => overview.rates.find((r) => r.scope === scope && r.sellerKind === 'creator');
  assert.equal(named('course').scopeName, 'Quadratics made easy');
  assert.equal(named('creator').scopeName, 'Maths with Meera');
  assert.ok(named('category').scopeName && named('category').scopeName !== 'coding-technology', 'the category’s own name');
  assert.equal(named('default').scopeName, null);
});
