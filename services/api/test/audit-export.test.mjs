import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * GET /v1/audit/export, over HTTP.
 *
 * The trail has been written rigorously since S1-DAT-04 and until now nobody
 * could read it. Half a guarantee.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_audit_export_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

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
      'Support corrected an address', null, randomUUID(), 'Support: priya@campus-os.example'],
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

const exportCsv = async (who, query = '') => {
  const response = await fetch(`${base}/v1/audit/export${query}`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  // fetch's own text() drops a byte order mark; the file must carry one, so keep it.
  return { status: response.status, headers: response.headers, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) };
};

const seed = (tenantId, occurredAt, summary, extra = {}) =>
  owner.query(
    `INSERT INTO audit_event
       (tenant_id, occurred_at, action, entity_type, entity_id, actor_user_id, actor_label,
        actor_kind, summary, before, after)
     VALUES ($1, $2, 'thing.changed', $3, $4, $5, 'Someone', $9, $6, $7, $8)`,
    [
      tenantId, occurredAt, extra.entity ?? 'thing', randomUUID(), extra.actor ?? null, summary,
      { secret: 'before-secret' }, { secret: 'after-secret' }, extra.actor ? 'user' : 'system',
    ],
  );

const parse = (text) => text.replace(/^﻿/, '').split('\r\n').filter(Boolean);

// -------------------------------------------------------------------- access

test('a role with no roles_audit cell gets 403 and no CSV', async () => {
  const r = await exportCsv('teacher', '?from=2032-05-01T00:00:00Z&to=2032-06-01T00:00:00Z');
  assert.equal(r.status, 403);
  assert.ok(!r.headers.get('content-type').includes('text/csv'));
  assert.ok(!r.text.includes('occurredAt'));
});

test('no token is refused', async () => {
  const r = await exportCsv(null);
  assert.equal(r.status, 401);
});

// ------------------------------------------------------------------- filters

test('the range is inclusive at the start and exclusive at the end, and entity and actor narrow', async () => {
  const t = fixture.tenantId;
  await seed(t, '2032-05-01T00:00:00Z', 'range-first', { entity: 'zebra' });
  await seed(t, '2032-05-01T12:00:00Z', 'range-middle', { entity: 'zebra', actor: fixture.people.teacher });
  await seed(t, '2032-05-02T00:00:00Z', 'range-excluded', { entity: 'zebra' });
  await seed(t, '2032-04-30T23:59:59Z', 'range-before', { entity: 'zebra' });
  await seed(t, '2032-05-01T06:00:00Z', 'range-other-entity', { entity: 'giraffe' });

  const window = 'from=2032-05-01T00:00:00Z&to=2032-05-02T00:00:00Z';
  const all = await exportCsv('principal', `?${window}`);
  assert.equal(all.status, 200);
  assert.match(all.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.equal(
    all.headers.get('content-disposition'),
    'attachment; filename="audit-2032-05-01-2032-05-02.csv"',
  );
  assert.ok(all.text.startsWith('﻿occurredAt,action,entityType,entityId,actorLabel,actorRole,actorKind,summary'));
  assert.ok(all.text.includes('range-first') && all.text.includes('range-middle'));
  assert.ok(!all.text.includes('range-excluded'), 'the end is exclusive');
  assert.ok(!all.text.includes('range-before'));

  const zebra = await exportCsv('principal', `?${window}&entity=zebra`);
  assert.ok(!zebra.text.includes('range-other-entity'));
  assert.equal(parse(zebra.text).length, 3, 'header plus two rows');

  const byActor = await exportCsv('principal', `?${window}&actor=${fixture.people.teacher}`);
  assert.equal(parse(byActor.text).length, 2);
  assert.ok(byActor.text.includes('range-middle'));
});

test('before and after never reach the file', async () => {
  const r = await exportCsv('principal', '?from=2032-05-01T00:00:00Z&to=2032-05-02T00:00:00Z');
  assert.ok(!r.text.includes('secret'));
});

test('another school never appears', async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('other-school', 'Other School') RETURNING id",
  );
  await seed(other.rows[0].id, '2032-05-01T08:00:00Z', 'OTHER-SCHOOL-ROW');
  const r = await exportCsv('principal', '?from=2032-05-01T00:00:00Z&to=2032-05-02T00:00:00Z');
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('OTHER-SCHOOL-ROW'));
});

test('a cell that would run as a formula is neutralised and a comma is quoted', async () => {
  await seed(fixture.tenantId, '2033-02-01T00:00:00Z', '=HYPERLINK("http://evil","x")');
  await seed(fixture.tenantId, '2033-02-01T00:00:01Z', 'a, b');
  const r = await exportCsv('principal', '?from=2033-02-01T00:00:00Z&to=2033-02-02T00:00:00Z');
  assert.ok(r.text.includes(`"'=HYPERLINK(""http://evil"",""x"")"`), r.text);
  assert.ok(r.text.includes('"a, b"'));
});

// -------------------------------------------------------------------- audited

test('the download is itself on the trail, with its filters and row count', async () => {
  const query = '?from=2032-05-01T00:00:00Z&to=2032-05-02T00:00:00Z&entity=zebra';
  const r = await exportCsv('principal', query);
  assert.equal(r.status, 200);
  const { rows } = await owner.query(
    "SELECT after, actor_user_id FROM audit_event WHERE tenant_id = $1 AND action = 'audit.exported' ORDER BY occurred_at DESC LIMIT 1",
    [fixture.tenantId],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actor_user_id, fixture.people.principal);
  assert.equal(rows[0].after.rows, 2);
  assert.equal(rows[0].after.filters.entity, 'zebra');
  assert.equal(rows[0].after.filters.from, '2032-05-01T00:00:00Z');
});

test('with no dates it covers the last 90 days and says so in the file name', async () => {
  const r = await exportCsv('principal');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /audit-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv/);
  assert.ok(!r.text.includes('range-first'), 'an event in 2032 is outside the last 90 days');
});

// -------------------------------------------------------------------- ceiling

test('more than 50,000 matching rows is refused with 422 and writes no file and no event', async () => {
  await owner.query(
    `INSERT INTO audit_event (tenant_id, occurred_at, action, entity_type, actor_kind, summary)
     SELECT $1, '2034-01-01T00:00:00Z'::timestamptz + (g || ' seconds')::interval,
            'bulk.made', 'bulk', 'system', 'bulk'
       FROM generate_series(1, 50001) g`,
    [fixture.tenantId],
  );
  const count = () =>
    owner.query(
      "SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1 AND action = 'audit.exported'",
      [fixture.tenantId],
    );
  const before = await count();
  const r = await exportCsv('principal', '?from=2034-01-01T00:00:00Z&to=2034-02-01T00:00:00Z');
  assert.equal(r.status, 422);
  assert.ok(!r.text.includes('occurredAt'));
  assert.match(JSON.parse(r.text).message, /Narrow the dates/);
  assert.equal((await count()).rows[0].n, before.rows[0].n);

  const narrow = await exportCsv('principal', '?from=2034-01-01T00:00:00Z&to=2034-01-01T01:00:00Z');
  assert.equal(narrow.status, 200);
});
