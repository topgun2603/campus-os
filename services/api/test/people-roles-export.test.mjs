import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * S4-API-82: People and roles filter by date, page, and download as CSV.
 *
 * What these hold: the date filters mean what the OpenAPI says, a download is
 * exactly what the same filters list, another school's rows never appear, a
 * caller without roles_audit gets a 403 and no CSV, a cell that is a formula is
 * quoted as text, and every download is on the record.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_pexp_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const FORMULA_NAME = '=HYPERLINK("http://evil.example","click")';

let owner;
let app;
let base;
let auth;
let s;
let o;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  s = await buildSchool('exp-school', 'Aarav');
  o = await buildSchool('exp-other', 'Zubin');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'reader', 'teacher']) token[who] = await signIn('exp-school', `${who}@exp-school.example`);
  token.otherPrincipal = await signIn('exp-other', 'principal@exp-other.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const one = async (sql, params) => (await owner.query(sql, params)).rows[0];

async function signIn(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const raw = (path, who) =>
  fetch(`${base}/v1/${path}`, { headers: who ? { authorization: `Bearer ${token[who]}` } : {} });

async function get(path, who) {
  const response = await raw(path, who);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function csv(path, who) {
  const response = await raw(path, who);
  // Buffer keeps the byte order mark that response.text() would strip.
  return { response, text: Buffer.from(await response.arrayBuffer()).toString('utf8') };
}

const rowsOf = (text) => text.replace(/^﻿/, '').trimEnd().split('\r\n');

async function buildSchool(slug, prefix) {
  const tenantId = (
    await one(`INSERT INTO tenant (slug, name, modules_enabled) VALUES ($1, $1, $2::jsonb) RETURNING id`, [
      slug,
      JSON.stringify(['roles_audit', 'student_records', 'attendance', 'fee_payments']),
    ])
  ).id;
  const main = (
    await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main campus') RETURNING id", [tenantId])
  ).id;

  const role = async (key, name, cells, createdAt) => {
    const id = (
      await one('INSERT INTO role (tenant_id, key, name, is_system, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
        tenantId,
        key,
        name,
        key === 'principal',
        createdAt,
      ])
    ).id;
    for (const [module, level] of cells) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
        tenantId,
        id,
        module,
        level,
      ]);
    }
    return id;
  };
  const roles = {
    principal: await role('principal', 'Principal', [['roles_audit', 'W'], ['fee_payments', 'W'], ['student_records', 'R']], '2026-01-05'),
    reader: await role('reader', 'Auditor', [['roles_audit', 'R']], '2026-03-05'),
    class_teacher: await role('class_teacher', 'Class teacher', [['attendance', 'W']], '2026-06-05'),
    [`${prefix.toLowerCase()}_special`]: await role(`${prefix.toLowerCase()}_special`, `${prefix} special`, [['attendance', 'R']], '2026-03-20'),
  };

  const user = async (key, name) => {
    const id = (
      await one(
        `INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
        [tenantId, name, `${key}@${slug}.example`],
      )
    ).id;
    await auth.setPassword(tenantId, id, PASSWORD);
    return id;
  };
  const grant = (userId, roleId, validFrom, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope, valid_from) VALUES ($1, $2, $3, $4, $5, $6)',
      [tenantId, userId, roleId, branchId, scope ? JSON.stringify(scope) : null, validFrom],
    );

  const people = {
    principal: await user('principal', `${prefix} Principal`),
    reader: await user('reader', `${prefix} Reader`),
    teacher: await user('teacher', `${prefix} Teacher`),
    formula: await user('formula', prefix === 'Aarav' ? FORMULA_NAME : `${prefix} Formula`),
  };
  await grant(people.principal, roles.principal, '2026-06-10');
  await grant(people.reader, roles.reader, '2026-03-10');
  await grant(people.teacher, roles.class_teacher, '2026-01-10', main, { own_sections: true });
  await grant(people.formula, roles.reader, '2026-03-20');
  return { tenantId, main, people, roles };
}

const names = (items) => items.map((p) => p.name);

// ----------------------------------------------------------------------- people

test('people: from is inclusive and to is exclusive, on the latest grant', async () => {
  const march = await get('people?from=2026-03-01&to=2026-04-01', 'principal');
  assert.equal(march.status, 200, JSON.stringify(march.body));
  assert.deepEqual(names(march.body.items).sort(), ['Aarav Reader', FORMULA_NAME].sort());

  const exact = await get('people?from=2026-03-10&to=2026-03-11', 'principal');
  assert.deepEqual(names(exact.body.items), ['Aarav Reader'], 'from is inclusive');
  const before = await get('people?from=2026-01-01&to=2026-03-10', 'principal');
  assert.deepEqual(names(before.body.items), ['Aarav Teacher'], 'to is exclusive');
});

test('people: a grant ended since still dates the person; a login never given a role is dated by its creation', async () => {
  await owner.query("UPDATE role_grant SET valid_until = now() - interval '1 day' WHERE user_id = $1", [s.people.formula]);
  const march = await get('people?from=2026-03-15&to=2026-03-25', 'principal');
  assert.ok(names(march.body.items).includes(FORMULA_NAME), 'dated by the grant, ended or not');
  await owner.query('UPDATE role_grant SET valid_until = NULL WHERE user_id = $1', [s.people.formula]);

  const fresh = (
    await one(
      `INSERT INTO app_user (tenant_id, full_name, email, status, created_at) VALUES ($1, 'Aarav Fresh', 'fresh@exp-school.example', 'invited', '2026-08-15') RETURNING id`,
      [s.tenantId],
    )
  ).id;
  const august = await get('people?from=2026-08-01&to=2026-09-01', 'principal');
  assert.deepEqual(names(august.body.items), ['Aarav Fresh']);
  assert.ok(!names((await get('people?from=2026-03-01&to=2026-04-01', 'principal')).body.items).includes('Aarav Fresh'));
  await owner.query('DELETE FROM app_user WHERE id = $1', [fresh]);
});

test('people: status filters, and a malformed date is a 400', async () => {
  await owner.query("UPDATE app_user SET status = 'disabled' WHERE id = $1", [s.people.teacher]);
  const disabled = await get('people?status=disabled', 'principal');
  assert.deepEqual(names(disabled.body.items), ['Aarav Teacher']);
  const active = await get('people?status=active', 'principal');
  assert.ok(!names(active.body.items).includes('Aarav Teacher'));
  await owner.query("UPDATE app_user SET status = 'active' WHERE id = $1", [s.people.teacher]);

  assert.equal((await get('people?from=yesterday', 'principal')).status, 400);
  assert.equal((await get('people?status=gone', 'principal')).status, 400);
});

test('people: paging by cursor walks the filtered set once, in order', async () => {
  const first = await get('people?limit=1', 'principal');
  assert.equal(first.body.items.length, 1);
  assert.ok(first.body.nextCursor);
  const seen = [...names(first.body.items)];
  let cursor = first.body.nextCursor;
  while (cursor) {
    const page = await get(`people?limit=1&cursor=${cursor}`, 'principal');
    seen.push(...names(page.body.items));
    cursor = page.body.nextCursor;
  }
  assert.equal(seen.length, 4);
  assert.equal(new Set(seen).size, 4);

  const filtered = await get('people?limit=1&from=2026-03-01&to=2026-04-01', 'principal');
  assert.equal(filtered.body.items.length, 1);
  assert.ok(filtered.body.nextCursor, 'the filter still leaves a second page');
});

test('people export: exactly what the same filters list, as a CSV download', async () => {
  const { response, text } = await csv('people/export?from=2026-03-01&to=2026-04-01', 'principal');
  assert.equal(response.status, 200, text);
  assert.match(response.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="people-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.ok(text.startsWith('﻿'), 'a byte order mark, for Excel');

  const lines = rowsOf(text);
  assert.equal(lines[0], 'Name,Email,Phone,Login,Roles,Last granted,Last sign-in');
  assert.equal(lines.length, 3, 'a header and the two people in March');
  assert.ok(lines.some((l) => l.startsWith('Aarav Reader,reader@exp-school.example,,active,Auditor (whole school),2026-03-10,')));

  const all = rowsOf((await csv('people/export', 'principal')).text);
  assert.equal(all.length, 5, 'unfiltered: all four people');
  const search = rowsOf((await csv('people/export?q=teacher', 'principal')).text);
  assert.equal(search.length, 2);
  assert.match(search[1], /Class teacher \(Main campus, own sections\)/);
});

test('people export: a name that is a formula is quoted as text', async () => {
  const { text } = await csv('people/export?q=hyperlink', 'principal');
  const line = rowsOf(text)[1];
  assert.ok(line.startsWith(`"'=HYPERLINK(""http://evil.example"",""click"")",`), line);
});

test('people export: another school’s people never appear, in the list or the file', async () => {
  const list = await get('people', 'principal');
  assert.ok(!names(list.body.items).some((n) => n.startsWith('Zubin')));
  const { text } = await csv('people/export', 'principal');
  assert.ok(!text.includes('Zubin') && !text.includes('exp-other'));

  const theirs = await csv('people/export', 'otherPrincipal');
  assert.ok(theirs.text.includes('Zubin Principal'));
  assert.ok(!theirs.text.includes('Aarav'));
});

test('people export: without read on roles and audit it is a 403 and no CSV', async () => {
  const { response, text } = await csv('people/export', 'teacher');
  assert.equal(response.status, 403);
  assert.ok(!(response.headers.get('content-type') ?? '').includes('text/csv'));
  assert.ok(!text.includes('Aarav'));
  assert.equal((await csv('people/export', null)).response.status, 401);
});

test('people export: is audited with its filters and row count, in the school’s trail', async () => {
  const count = async (t) => Number((await one("SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1 AND action = 'people.exported'", [t])).n);
  const before = await count(s.tenantId);
  const otherBefore = await count(o.tenantId);
  await csv('people/export?from=2026-03-01&to=2026-04-01&q=a', 'reader');
  const event = await one(
    `SELECT actor_user_id, summary, after FROM audit_event WHERE tenant_id = $1 AND action = 'people.exported' ORDER BY occurred_at DESC LIMIT 1`,
    [s.tenantId],
  );
  assert.equal(await count(s.tenantId), before + 1);
  assert.equal(event.actor_user_id, s.people.reader);
  assert.equal(event.after.rows, 2);
  assert.equal(event.after.filters.from, '2026-03-01');
  assert.equal(event.after.filters.q, 'a');
  assert.equal(await count(o.tenantId), otherBefore, 'nothing written in another school’s trail');
});

test('people export: a download that cannot be audited does not happen', async () => {
  await owner.query(`CREATE FUNCTION refuse_export_audit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.action = 'people.exported' THEN RAISE EXCEPTION 'no audit'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_export_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_export_audit()');
  try {
    const { response, text } = await csv('people/export', 'principal');
    assert.equal(response.status, 500);
    assert.ok(!text.includes('Aarav'), 'no bytes of the file');
  } finally {
    await owner.query('DROP TRIGGER refuse_export_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_export_audit()');
  }
});

// ------------------------------------------------------------------------ roles

const roleNames = (items) => items.map((r) => r.name);

test('roles: q, a created date range, and paging with a total', async () => {
  const all = await get('roles', 'principal');
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.equal(all.body.items.length, 4);
  assert.equal(all.body.total, 4);
  assert.ok(all.body.items[0].createdAt && all.body.items[0].updatedAt);
  assert.equal(all.body.items.find((r) => r.key === 'principal').isSystem, true);

  const march = await get('roles?from=2026-03-01&to=2026-04-01', 'principal');
  assert.deepEqual(roleNames(march.body.items).sort(), ['Aarav special', 'Auditor']);
  assert.equal(march.body.total, 2);
  assert.deepEqual((await get('roles?from=2026-03-05&to=2026-03-06', 'principal')).body.items.map((r) => r.key), ['reader']);

  const search = await get('roles?q=SPECIAL', 'principal');
  assert.deepEqual(roleNames(search.body.items), ['Aarav special']);

  const page1 = await get('roles?limit=3&offset=0', 'principal');
  const page2 = await get('roles?limit=3&offset=3', 'principal');
  assert.equal(page1.body.items.length, 3);
  assert.equal(page2.body.items.length, 1);
  assert.equal(page1.body.total, 4);
  assert.equal(page2.body.total, 4);
  assert.deepEqual([...page1.body.items, ...page2.body.items].map((r) => r.key), all.body.items.map((r) => r.key));

  assert.equal((await get('roles?limit=500', 'principal')).status, 400);
  assert.equal((await get('roles?to=soon', 'principal')).status, 400);
});

test('roles: another school’s roles never appear', async () => {
  const list = await get('roles?limit=100', 'principal');
  assert.ok(!roleNames(list.body.items).some((n) => n.startsWith('Zubin')));
  assert.equal(list.body.total, 4);
  const { text } = await csv('roles/export', 'principal');
  assert.ok(!text.includes('Zubin'));
});

test('roles export: what the filters list, with module levels in one cell', async () => {
  const { response, text } = await csv('roles/export?from=2026-01-01&to=2026-02-01', 'principal');
  assert.equal(response.status, 200, text);
  assert.match(response.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="roles-/);
  assert.ok(text.startsWith('﻿'));
  const lines = rowsOf(text);
  assert.equal(lines[0], 'Name,Key,Kind,People,Created,Updated,Module levels');
  assert.equal(lines.length, 2);
  assert.equal(lines[1].split(',').slice(0, 5).join(','), 'Principal,principal,Preset,1,2026-01-05');
  assert.ok(lines[1].endsWith('fee_payments:W; roles_audit:W; student_records:R'), lines[1]);

  assert.equal(rowsOf((await csv('roles/export', 'principal')).text).length, 5);
  assert.equal(rowsOf((await csv('roles/export?q=special', 'principal')).text).length, 2);
});

test('roles export: a role named like a formula is quoted as text', async () => {
  await owner.query("UPDATE role SET name = '@SUM(A1)' WHERE tenant_id = $1 AND key = 'reader'", [s.tenantId]);
  try {
    const lines = rowsOf((await csv('roles/export?q=reader', 'principal')).text);
    assert.ok(lines[1].startsWith("'@SUM(A1),reader,"), lines[1]);
  } finally {
    await owner.query("UPDATE role SET name = 'Auditor' WHERE tenant_id = $1 AND key = 'reader'", [s.tenantId]);
  }
});

test('roles export: 403 without read on roles and audit, and audited with filters and row count', async () => {
  const denied = await csv('roles/export', 'teacher');
  assert.equal(denied.response.status, 403);
  assert.ok(!denied.text.includes('Principal'));

  await csv('roles/export?from=2026-03-01&to=2026-04-01', 'reader');
  const event = await one(
    `SELECT actor_user_id, after FROM audit_event WHERE tenant_id = $1 AND action = 'roles.exported' ORDER BY occurred_at DESC LIMIT 1`,
    [s.tenantId],
  );
  assert.equal(event.actor_user_id, s.people.reader);
  assert.equal(event.after.rows, 2);
  assert.equal(event.after.filters.to, '2026-04-01');
  assert.equal(Number((await one("SELECT count(*) AS n FROM audit_event WHERE tenant_id = $1 AND action = 'roles.exported'", [o.tenantId])).n), 0);
});

test('both downloads are refused with a sentence, before any bytes, over the ceiling', async () => {
  process.env.EXPORT_ROW_CEILING = '2';
  try {
    for (const path of ['people/export', 'roles/export']) {
      const { response, text } = await csv(path, 'principal');
      assert.equal(response.status, 422, text);
      assert.ok(!(response.headers.get('content-type') ?? '').includes('text/csv'));
      const body = JSON.parse(text);
      assert.equal(body.code, 'too_many_rows');
      assert.match(body.message, /a download holds at most 2\. Narrow the dates or the search/);
    }
    // A narrower filter fits under it.
    assert.equal((await csv('roles/export?q=principal', 'principal')).response.status, 200);
  } finally {
    delete process.env.EXPORT_ROW_CEILING;
  }
});
