import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET /v1/audit, over HTTP.
 *
 * The trail has been written rigorously since S1-DAT-04 and until now nobody
 * could read it. Half a guarantee.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_audit_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let fixture;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: join(HERE, '..', '..', '..', 'db', 'migrations') });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  fixture = await build();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'branchauditor']) {
    token[who] = await signIn(`${who}@audit.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'audit-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const search = async (who, query = '') => {
  const response = await fetch(`${base}/v1/audit${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

async function build() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('audit-school', 'Audit School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const branch = {};
  for (const code of ['MAIN', 'NORTH']) {
    const b = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, code],
    );
    branch[code] = b.rows[0].id;
  }

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key}@audit.example`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal'),
    // Has student_records but no roles_audit at all.
    teacher: await user('teacher'),
    // Has roles_audit, but only for one campus.
    branchauditor: await user('branchauditor'),
  };

  const role = async (key, module, level) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    await owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
      [tenantId, rows[0].id, module, level],
    );
    return rows[0].id;
  };

  const roles = {
    principal: await role('principal', 'roles_audit', 'W'),
    teacher: await role('class_teacher', 'student_records', 'R'),
    branchauditor: await role('branch_auditor', 'roles_audit', 'R'),
  };

  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    people.principal,
    roles.principal,
  ]);
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
    [tenantId, people.teacher, roles.teacher, branch.MAIN],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
    [tenantId, people.branchauditor, roles.branchauditor, branch.MAIN],
  );

  // A trail with enough shape to search: two entity types, two actors, two
  // branches, one impersonation, and one event carrying a diff.
  const entity = { invoice: randomUUID(), student: randomUUID() };
  const events = [
    ['invoice.voided', 'invoice', entity.invoice, people.principal, 'principal', branch.MAIN,
      'Voided an invoice', 'Raised against the wrong sibling', null, null],
    ['student.updated', 'student', entity.student, people.principal, 'principal', branch.MAIN,
      'Corrected a spelling', null, null, null],
    ['student.updated', 'student', entity.student, people.teacher, 'class_teacher', branch.NORTH,
      'Updated at the other campus', null, null, null],
    ['student.updated', 'student', entity.student, people.principal, 'principal', branch.MAIN,
      'Support corrected an address', null, randomUUID(), 'Support: priya@ai-school.example'],
  ];

  for (const [action, type, id, actor, actorRole, branchId, summary, reason, impBy, impLabel] of events) {
    await owner.query(
      `INSERT INTO audit_event
         (tenant_id, branch_id, action, entity_type, entity_id, actor_user_id, actor_label,
          actor_role, summary, reason, impersonated_by, impersonated_by_label, before, after)
       VALUES ($1, $2, $3, $4, $5, $6, 'Someone', $7, $8, $9, $10, $11,
               $12, $13)`,
      [
        tenantId, branchId, action, type, id, actor, actorRole, summary, reason, impBy, impLabel,
        action === 'student.updated' ? { full_name: 'Old' } : null,
        action === 'student.updated' ? { full_name: 'New', medical_notes: 'Asthma' } : null,
      ],
    );
  }

  return { tenantId, branch, people, entity };
}

// -------------------------------------------------------------------- access

test('a role with no roles_audit cell cannot read the trail', async () => {
  const { status } = await search('teacher');
  assert.equal(status, 403);
});

test('no token is refused', async () => {
  const response = await fetch(`${base}/v1/audit`);
  assert.equal(response.status, 401);
});

test('the principal reads the trail, newest first', async () => {
  const { status, body } = await search('principal', '?limit=200');
  assert.equal(status, 200);

  // More than the fixture wrote: signing in is itself audited, so setting the
  // passwords and obtaining these tokens is already on the trail. That is the
  // system working, and a test that expected exactly its own events would be
  // asserting the opposite.
  assert.ok(body.items.length >= 4);
  assert.ok(body.items.some((i) => i.action === 'auth.signed_in'));

  const times = body.items.map((i) => i.occurredAt);
  assert.deepEqual(times, [...times].sort().reverse());
});

test('a branch-scoped reader sees their campus and not the school', async () => {
  // Fails closed: a governance screen is exactly where a too-wide read costs
  // the most, so a grant that names a branch stays inside it. The events with
  // no branch at all - sign-ins - are outside it too.
  const { body } = await search('branchauditor', '?limit=200');
  assert.ok(body.items.length > 0);
  assert.ok(body.items.every((i) => i.summary !== 'Updated at the other campus'));

  const principalView = await search('principal', '?limit=200');
  assert.ok(
    principalView.body.items.length > body.items.length,
    'the school-wide reader should see strictly more',
  );
});

// ------------------------------------------------------------------ search

test('entity narrows to a type', async () => {
  const { body } = await search('principal', '?entity=invoice');
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].action, 'invoice.voided');
});

test('entityId narrows to one record', async () => {
  const { body } = await search('principal', `?entityId=${fixture.entity.student}`);
  assert.equal(body.items.length, 3);
});

test('actor narrows to one person', async () => {
  const { body } = await search('principal', `?actor=${fixture.people.teacher}&entity=student`);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].summary, 'Updated at the other campus');
});

test('a date range narrows, and the future is empty', async () => {
  const wide = await search('principal', '?from=2020-01-01T00:00:00Z&entity=student&limit=200');
  assert.equal(wide.body.items.length, 3);

  const future = await search('principal', '?from=2099-01-01T00:00:00Z');
  assert.deepEqual(future.body.items, []);
  assert.equal(future.body.nextCursor, null);
});

test('a malformed date is refused rather than ignored', async () => {
  const { status } = await search('principal', '?from=last%20tuesday');
  assert.equal(status, 400);
});

// -------------------------------------------------------------- what it shows

test('an entry says what the actor was acting as, and who was really there', async () => {
  const { body } = await search('principal', '?entity=invoice');
  assert.equal(body.items[0].actorRole, 'principal');
  assert.equal(body.items[0].reason, 'Raised against the wrong sibling');

  const impersonated = (await search('principal')).body.items.find((i) => i.impersonatedBy);
  assert.match(impersonated.impersonatedBy, /Support/);
});

test('the before and after values are not returned', async () => {
  // A recorded row is a whole row, and a whole row can hold fields the reader
  // is masked from - this fixture's `after` contains medical notes. Returning
  // them here would make the audit table a way around the field mask.
  const { body } = await search('principal', `?entityId=${fixture.entity.student}`);
  const entry = body.items[0];

  assert.equal(entry.hasChanges, true, 'the reader is told a change was recorded');
  assert.ok(!('before' in entry));
  assert.ok(!('after' in entry));
  assert.ok(!JSON.stringify(body).includes('Asthma'), 'a masked value reached the response');
});

// --------------------------------------------------------------- pagination

test('a cursor walks the trail without repeating or skipping', async () => {
  // Whatever the trail holds by now, walking it two at a time must produce
  // each event exactly once.
  const all = await search('principal', '?limit=200');
  const total = all.body.items.length;

  const seen = [];
  let cursor = null;
  for (let page = 0; page < 100; page += 1) {
    const { body } = await search('principal', `?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...body.items.map((i) => i.id));
    cursor = body.nextCursor;
    if (!cursor) break;
  }

  assert.equal(seen.length, total, 'the walk lost or duplicated events');
  assert.equal(new Set(seen).size, total, 'an event appeared on two pages');
});

test('the last page carries no cursor', async () => {
  const { body } = await search('principal', '?limit=200');
  assert.equal(body.nextCursor, null);
});

test('a cursor from somewhere else is refused', async () => {
  const { status } = await search('principal', '?cursor=bm90LW91cnM');
  assert.equal(status, 400);
});

test('events written inside one millisecond are all walked, none skipped', async () => {
  // The bug CI found and this test exists for: a Date carries milliseconds and
  // Postgres stores microseconds, so a cursor built by round-tripping through
  // JavaScript rounded down and the next page began too late - skipping every
  // row inside the same millisecond. Rare on a laptop, ordinary on a runner
  // writing several events at once.
  const at = '2031-03-01 09:00:00.123456+00';
  const ids = [];
  for (let i = 0; i < 5; i += 1) {
    const { rows } = await owner.query(
      `INSERT INTO audit_event
         (tenant_id, branch_id, occurred_at, action, entity_type, actor_kind, summary)
       VALUES ($1, $2, $3::timestamptz + ($4 || ' microseconds')::interval,
               'branch.created', 'branch', 'system', $5)
       RETURNING id`,
      [fixture.tenantId, fixture.branch.MAIN, at, i, `same-ms-${i}`],
    );
    ids.push(rows[0].id);
  }

  const window = '?from=2031-03-01T00:00:00Z&to=2031-03-02T00:00:00Z&limit=1';
  const seen = [];
  let cursor = null;
  for (let page = 0; page < 20; page += 1) {
    const { body } = await search('principal', `${window}${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...body.items.map((i) => i.id));
    cursor = body.nextCursor;
    if (!cursor) break;
  }

  assert.equal(seen.length, 5, 'a page boundary inside one millisecond lost events');
  assert.deepEqual([...seen].sort(), [...ids].sort());
});
