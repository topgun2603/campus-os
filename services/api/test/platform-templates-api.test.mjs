import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Board templates and state holidays over HTTP (S4-PLT-38).
 *
 * - platform_tenants R reads and previews, A edits and applies; a school's
 *   admin holding the cell reaches nothing;
 * - opening a school applies its board and state; re-applying adds nothing;
 * - applying never changes what a school chose for itself;
 * - each write is audited, in the school's trail as well when it lands there.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_tpl_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';
const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
const token = {};
const id = {};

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
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  for (const t of [id.platform, id.greenwood]) await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main')", [t]);
  const person = async (tenantId, name, email, roleKey, modules) => {
    const u = (await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenantId, name, email])).rows[0].id;
    await auth.setPassword(tenantId, u, PASSWORD);
    const r = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey])).rows[0].id;
    for (const [module, level] of modules) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenantId, r, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenantId, u, r]);
    return u;
  };
  await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'Reena', 'reader@campusos.example', 'plan_reader', [['platform_tenants', 'R']]);
  await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [['platform_tenants', 'A']]);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  token.operator = await signIn('platform', 'ops@campusos.example');
  token.reader = await signIn('platform', 'reader@campusos.example');
  token.head = await signIn('greenwood', 'head@greenwood.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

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

const call = async (method, path, bearer, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${bearer}`, ...(payload ? { 'content-type': 'application/json' } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const count = async (tenantId, sql, params = []) => Number((await owner.query(sql.replace('$T', `'${tenantId}'`), params)).rows[0].n);

test('a school reaches nothing; a reader reads and previews but cannot change or apply', async () => {
  assert.equal((await call('GET', 'platform/templates', token.head)).status, 403);
  assert.equal((await call('POST', `platform/templates/schools/${id.greenwood}/apply`, token.head, { board: 'cbse' })).status, 403);
  const lib = await call('GET', 'platform/templates', token.reader);
  assert.equal(lib.status, 200);
  assert.deepEqual(lib.body.boards.map((b) => b.board), ['cbse', 'icse', 'state', 'ib', 'igcse', 'other']);
  assert.ok(lib.body.boards.every((b) => !b.edited));
  assert.equal((await call('POST', `platform/templates/schools/${id.greenwood}/preview`, token.reader, { board: 'cbse' })).status, 200);
  assert.equal((await call('POST', `platform/templates/schools/${id.greenwood}/apply`, token.reader, { board: 'cbse' })).status, 403);
  assert.equal((await call('PUT', 'platform/templates/boards/cbse', token.reader, lib.body.boards[0])).status, 403);
});

test('a state holiday is added, refused when national, and removed; each audited', async () => {
  const added = await call('POST', 'platform/templates/states/33/holidays', token.operator, { date: '2027-01-15', title: 'Pongal' });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.academicYear, '2026-27');
  assert.deepEqual(added.body.holidays.map((h) => h.title), ['Independence Day', 'Gandhi Jayanti', 'Pongal', 'Republic Day']);
  const national = await call('POST', 'platform/templates/states/33/holidays', token.operator, { date: '2026-08-15', title: 'Again' });
  assert.equal(national.status, 400);
  await call('POST', 'platform/templates/states/33/holidays', token.operator, { date: '2026-10-20', title: 'Deepavali' });
  const kerala = await call('GET', 'platform/templates/states/32?year=2026-27', token.reader);
  assert.equal(kerala.body.holidays.length, 3, 'Tamil Nadu’s days are not Kerala’s');
  const deepavali = (await call('GET', 'platform/templates/states/33?year=2026-27', token.reader)).body.holidays.find((h) => h.title === 'Deepavali');
  const gone = await call('DELETE', `platform/templates/states/33/holidays/${deepavali.id}`, token.operator);
  assert.ok(!gone.body.holidays.some((h) => h.title === 'Deepavali'));
  const actions = (await owner.query("SELECT action FROM audit_event WHERE tenant_id = $1 AND action LIKE 'template.holiday%' ORDER BY occurred_at", [id.platform])).rows.map((r) => r.action);
  assert.deepEqual(actions, ['template.holiday_set', 'template.holiday_set', 'template.holiday_removed']);
});

test('an edited template is checked whole and audited', async () => {
  const lib = (await call('GET', 'platform/templates', token.reader)).body;
  const other = lib.boards.find((b) => b.board === 'other');
  const body = { subjects: other.subjects, classes: other.classes, grading: other.grading, terms: other.terms };
  const bad = await call('PUT', 'platform/templates/boards/other', token.operator, { ...body, classes: [...body.classes, { name: 'Class 13', ordinal: 13, subjects: ['LATIN'] }] });
  assert.equal(bad.status, 400);
  assert.match(bad.body.message, /LATIN/);
  const saved = await call('PUT', 'platform/templates/boards/other', token.operator, { ...body, terms: ['Term 1', 'Term 2', 'Term 3'] });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.edited, true);
  assert.equal(saved.body.updatedBy, 'Gowtham');
  assert.deepEqual(saved.body.terms, ['Term 1', 'Term 2', 'Term 3']);
  assert.equal(await count(id.platform, "SELECT count(*) AS n FROM audit_event WHERE tenant_id = $T AND action = 'template.saved'"), 1);
});

test('apply: a preview writes nothing; applying adds, in both trails; a second time adds nothing; a school’s own choices stay', async () => {
  // The school already made Class 1 and its own scale, and closed 15 August.
  await owner.query("INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) SELECT $1, id, '2026-27', 'Class 1', 1 FROM branch WHERE tenant_id = $1", [id.greenwood]);
  await owner.query(
    `INSERT INTO school_calendar_entry (tenant_id, branch_id, kind, title, starts_on, ends_on, created_by_label, updated_by_label)
     SELECT $1, id, 'holiday', 'Our own name for it', '2026-08-15', '2026-08-15', 'Head', 'Head' FROM branch WHERE tenant_id = $1`,
    [id.greenwood],
  );
  const body = { board: 'cbse', stateCode: '33', academicYear: '2026-27' };
  const preview = await call('POST', `platform/templates/schools/${id.greenwood}/preview`, token.operator, body);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.ok(preview.body.classes.kept.includes('Class 1'));
  assert.ok(preview.body.classes.add.includes('Class 12'));
  assert.deepEqual(preview.body.holidaysKept.map((h) => h.date), ['2026-08-15']);
  assert.ok(preview.body.holidaysToAdd.some((h) => h.title === 'Pongal'));
  assert.deepEqual(preview.body.terms.add, ['Term 1', 'Term 2']);
  assert.equal(preview.body.sectionsToAdd, 14, 'Class 1 was made by hand with no section, so it gets A too');
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM class WHERE tenant_id = $T'), 1, 'a preview wrote nothing');

  const applied = await call('POST', `platform/templates/schools/${id.greenwood}/apply`, token.operator, body);
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal(applied.body.applied, true);
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM class WHERE tenant_id = $T'), 14, 'LKG, UKG and 1 to 12');
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM subject WHERE tenant_id = $T'), 16);
  assert.ok((await count(id.greenwood, 'SELECT count(*) AS n FROM class_subject WHERE tenant_id = $T')) > 100);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM grading_scale WHERE tenant_id = $T AND status = 'active'"), 1);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM school_calendar_entry WHERE tenant_id = $T AND title = 'Our own name for it'"), 1, 'the school’s own name for the day is kept');
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM school_calendar_entry WHERE tenant_id = $T AND title = 'Independence Day'"), 0);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM school_calendar_entry WHERE tenant_id = $T AND title = 'Pongal'"), 1);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM audit_event WHERE tenant_id = $T AND action = 'school.template_applied'"), 1, 'in the school’s trail');
  assert.equal(await count(id.platform, "SELECT count(*) AS n FROM audit_event WHERE tenant_id = $T AND action = 'template.applied'"), 1, 'and the platform’s');

  const again = await call('POST', `platform/templates/schools/${id.greenwood}/preview`, token.operator, body);
  assert.deepEqual(again.body.classes.add, []);
  assert.deepEqual(again.body.subjects.add, []);
  assert.equal(again.body.links, 0);
  assert.equal(again.body.grading, 'kept');
  assert.deepEqual(again.body.holidaysToAdd, []);
  await call('POST', `platform/templates/schools/${id.greenwood}/apply`, token.operator, body);
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM class WHERE tenant_id = $T'), 14, 'nothing doubled');

  // Section A on every class, the terms, and a second run adds neither.
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM section WHERE tenant_id = $T AND name = 'A'"), 14);
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM section WHERE tenant_id = $T'), 14, 'one section per class, no duplicate A');
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM academic_term WHERE tenant_id = $T'), 2);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM academic_term WHERE tenant_id = $T AND name IN ('Term 1', 'Term 2')"), 2);
  assert.equal(await count(id.platform, 'SELECT count(*) AS n FROM section WHERE tenant_id = $T'), 0, 'another tenant gets none');

  // A school that renamed A keeps its choice: a class with any section is left alone.
  await owner.query("UPDATE section SET name = 'Rose' WHERE tenant_id = $1", [id.greenwood]);
  await call('POST', `platform/templates/schools/${id.greenwood}/apply`, token.operator, body);
  assert.equal(await count(id.greenwood, 'SELECT count(*) AS n FROM section WHERE tenant_id = $T'), 14);
  assert.equal(await count(id.greenwood, "SELECT count(*) AS n FROM section WHERE tenant_id = $T AND name = 'A'"), 0);
});

test('opening a school applies its board and state; applyTemplate false does not', async () => {
  // Every school opens on a package (ADR-0033).
  const made = await call('POST', 'platform/plans', token.operator, { key: 'erp', name: 'ERP', monthlyPaise: 0, products: ['school_erp'] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const open = (slug, extra) =>
    call('POST', 'platform/schools', token.operator, { name: `School ${slug}`, slug, board: 'icse', stateCode: '33', adminName: 'A Principal', adminPhone: '+919800000001', trialDays: 0, planId: made.body.id, ...extra });
  const opened = await open('icse-one', {});
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(await count(opened.body.id, 'SELECT count(*) AS n FROM class WHERE tenant_id = $T'), 14);
  assert.equal(await count(opened.body.id, "SELECT count(*) AS n FROM section WHERE tenant_id = $T AND name = 'A'"), 14, 'every class opens with a section A');
  assert.equal(await count(opened.body.id, 'SELECT count(*) AS n FROM academic_term WHERE tenant_id = $T'), 2, 'ICSE: first and second term');
  assert.equal(await count(opened.body.id, "SELECT count(*) AS n FROM school_calendar_entry WHERE tenant_id = $T AND title = 'Pongal'"), 1);
  const bare = await open('icse-two', { applyTemplate: false, adminPhone: '+919800000002' });
  assert.equal(bare.status, 201, JSON.stringify(bare.body));
  assert.equal(await count(bare.body.id, 'SELECT count(*) AS n FROM class WHERE tenant_id = $T'), 0);
  assert.equal(await count(bare.body.id, 'SELECT count(*) AS n FROM section WHERE tenant_id = $T'), 0);
});
