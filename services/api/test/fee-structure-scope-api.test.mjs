import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Who a fee structure bills (S4-API-102, migration 0298): the sections of its
 * class it names - a stream - and everyone or new admissions only.
 *
 * Std 11 has two streams. The class is priced once for everyone, Biology on
 * top of that as its own structure, and the campus has an admission fee for
 * new admissions. Each pupil is built to land on one rule: Biology and new,
 * Commerce and returning, Biology and returning, and one with no section.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';
const YEAR = '2026-27';

const dbName = `campus_os_feescope_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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

  await buildSchool();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  for (const who of ['principal', 'clerk', 'reader']) token[who] = await signIn(`${who}@scope.example`, 'scope-school');
  token.rival = await signIn('rival@scope.example', 'scope-rival');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, tenantSlug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const post = (p, w, b) => call('POST', p, w, b);
const patch = (p, w, b) => call('PATCH', p, w, b);
const get = (p, w) => call('GET', p, w);

async function buildSchool() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0].id;

  const login = async (tenant, who, level) => {
    const user = await one(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, who, `${who}@scope.example`],
    );
    await auth.setPassword(tenant, user, PASSWORD);
    const role = await one('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenant, who]);
    for (const module of ['fee_structure', 'student_records']) {
      await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenant, role, module, level]);
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenant, user, role]);
  };

  id.tenant = await one("INSERT INTO tenant (slug, name) VALUES ('scope-school', 'Scope') RETURNING id");
  id.branch = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant]);
  await login(id.tenant, 'principal', 'A');
  await login(id.tenant, 'clerk', 'W');
  await login(id.tenant, 'reader', 'R');

  const klass = (name, ordinal) =>
    one('INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5) RETURNING id', [id.tenant, id.branch, YEAR, name, ordinal]);
  const section = (classId, name) =>
    one('INSERT INTO section (tenant_id, branch_id, class_id, name) VALUES ($1, $2, $3, $4) RETURNING id', [id.tenant, id.branch, classId, name]);
  id.std11 = await klass('Std 11', 11);
  id.std12 = await klass('Std 12', 12);
  id.bio = await section(id.std11, 'Biology');
  id.com = await section(id.std11, 'Commerce');
  id.std12bio = await section(id.std12, 'Biology');

  const pupil = (no, sectionId, admittedOn) =>
    one(
      'INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, admitted_on) VALUES ($1, $2, $3, $3, $4, $5) RETURNING id',
      [id.tenant, id.branch, no, sectionId, admittedOn],
    );
  id.newBio = await pupil('NEW-BIO', id.bio, '2026-06-10');
  id.oldCom = await pupil('OLD-COM', id.com, null);
  id.oldBio = await pupil('OLD-BIO', id.bio, '2024-06-03');
  id.lastYear = await pupil('MARCH', id.com, '2026-03-31'); // the last day of 2025-26
  id.loose = await pupil('LOOSE', null, '2026-07-01');

  id.tuition = await one("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id", [id.tenant]);
  id.admissionHead = await one("INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'admission', 'Admission') RETURNING id", [id.tenant]);

  id.rivalTenant = await one("INSERT INTO tenant (slug, name) VALUES ('scope-rival', 'Rival') RETURNING id");
  const rivalBranch = await one("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.rivalTenant]);
  await login(id.rivalTenant, 'rival', 'A');
  id.rivalStudent = await one("INSERT INTO student (tenant_id, branch_id, admission_no, full_name) VALUES ($1, $2, 'R-1', 'Theirs') RETURNING id", [id.rivalTenant, rivalBranch]);
  id.rivalStructure = await one(
    "INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name) VALUES ($1, $2, $3, 'Theirs') RETURNING id",
    [id.rivalTenant, rivalBranch, YEAR],
  );
}

/** A priced draft, ready to put in force. */
async function structure(body, head = id.tuition, paise = 1_000_000) {
  const made = await post('fees/structures', 'clerk', { branchId: id.branch, academicYear: YEAR, ...body });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const priced = await post(`fees/structures/${made.body.id}/lines`, 'clerk', { lines: [{ feeHeadId: head, instalmentNo: 1, amountPaise: paise }] });
  assert.ok([200, 201].includes(priced.status), JSON.stringify(priced.body));
  return made.body;
}
const activate = (sid) => post(`fees/structures/${sid}/status`, 'principal', { status: 'active' });

test('sections must be of the structure’s own class, and only a class can have them', async () => {
  const wrong = await post('fees/structures', 'clerk', { branchId: id.branch, academicYear: YEAR, name: 'Wrong', classId: id.std11, sectionIds: [id.std12bio] });
  assert.equal(wrong.status, 422, JSON.stringify(wrong.body));
  assert.match(wrong.body.message, /own class/);
  const noClass = await post('fees/structures', 'clerk', { branchId: id.branch, academicYear: YEAR, name: 'Campus', sectionIds: [id.bio] });
  assert.equal(noClass.status, 422);
  await assert.rejects(
    owner.query("INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name, audience) VALUES ($1, $2, $3, 'Bad', 'everyone')", [id.tenant, id.branch, YEAR]),
    /fee_structure_audience_known/,
  );
});

test('a class-wide structure and a stream’s are both in force: the stream wins for its sections', async () => {
  id.std11All = (await structure({ name: 'Std 11', classId: id.std11 })).id;
  const bio = await structure({ name: 'Std 11 Biology', classId: id.std11, sectionIds: [id.bio] }, id.tuition, 1_200_000);
  id.std11Bio = bio.id;
  assert.deepEqual(bio.sections.map((s) => s.name), ['Biology']);
  assert.equal(bio.audience, 'all');
  assert.equal((await activate(id.std11All)).status, 201);
  assert.equal((await activate(id.std11Bio)).status, 201);

  const read = async (sid) => (await get(`fees/students/${sid}/structures?academicYear=${YEAR}`, 'reader')).body;
  assert.equal((await read(id.newBio)).standard.id, id.std11Bio);
  assert.equal((await read(id.oldCom)).standard.id, id.std11All);
  // No section, no class: only a campus default could cover them, and there is none.
  assert.equal((await read(id.loose)).standard, null);
});

test('two in force at the same level for the same pupils is refused, alone and in bulk, naming the other', async () => {
  const again = await structure({ name: 'Std 11 again', classId: id.std11 });
  const refused = await activate(again.id);
  assert.equal(refused.status, 422);
  assert.match(refused.body.message, /"Std 11" is already in force for all of Std 11/);

  const overlap = await structure({ name: 'Std 11 Science', classId: id.std11, sectionIds: [id.bio, id.com] });
  const bulk = await post('fees/structures/activate', 'principal', { ids: [overlap.id] });
  assert.equal(bulk.status, 422);
  assert.match(bulk.body.message, /section Biology/);

  // Commerce alone shares nothing with Biology, so it may go.
  const commerce = await patch(`fees/structures/${overlap.id}`, 'clerk', { sectionIds: [id.com], name: 'Std 11 Commerce' });
  assert.equal(commerce.status, 200, JSON.stringify(commerce.body));
  assert.equal((await activate(overlap.id)).status, 201);
  id.std11Com = overlap.id;
});

test('the admission fee is billed to pupils admitted this year only; a null date is never new', async () => {
  const admission = await structure({ name: 'Admission fee', audience: 'new_admissions' }, id.admissionHead, 500_000);
  assert.equal(admission.audience, 'new_admissions');
  assert.equal((await activate(admission.id)).status, 201);

  const read = async (sid) => (await get(`fees/students/${sid}/structures?academicYear=${YEAR}`, 'reader')).body;
  const fresh = await read(id.newBio);
  assert.equal(fresh.newAdmission, true);
  assert.equal(fresh.admission.id, admission.id);
  assert.equal(fresh.standard.id, id.std11Bio, 'the admission fee is on top of the stream, not instead of it');
  for (const sid of [id.oldCom, id.oldBio, id.lastYear]) {
    const r = await read(sid);
    assert.equal(r.newAdmission, false, sid);
    assert.equal(r.admission, null, sid);
  }
  // Admitted this year with no section: the campus admission fee still applies.
  assert.equal((await read(id.loose)).admission.id, admission.id);

  // A second campus admission fee would charge new pupils twice.
  const twice = await structure({ name: 'Admission again', audience: 'new_admissions' }, id.admissionHead);
  assert.equal((await activate(twice.id)).status, 422);
});

test('who a structure bills can change only while it is a draft, and only for Write', async () => {
  assert.equal((await patch(`fees/structures/${id.std11Bio}`, 'clerk', { sectionIds: [] })).status, 409);
  const draft = await structure({ name: 'Std 12', classId: id.std12 });
  assert.equal((await patch(`fees/structures/${draft.id}`, 'reader', { name: 'X' })).status, 403);
  const moved = await patch(`fees/structures/${draft.id}`, 'clerk', { audience: 'new_admissions' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.audience, 'new_admissions');
  const copy = await post(`fees/structures/${draft.id}/duplicate`, 'clerk', { classId: id.std11, name: 'Copied' });
  assert.equal(copy.body.audience, 'new_admissions', 'a copy keeps who it bills');
  assert.deepEqual(copy.body.sections, []);
  const audited = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'fee.structure_amended'");
  assert.ok(audited.rows[0].n >= 2);
});

test("another school's pupil and structure are out of reach: zero rows, never theirs", async () => {
  const pupil = await get(`fees/students/${id.rivalStudent}/structures?academicYear=${YEAR}`, 'reader');
  assert.ok([403, 404].includes(pupil.status), String(pupil.status));
  assert.equal((await patch(`fees/structures/${id.rivalStructure}`, 'clerk', { name: 'Hacked' })).status, 404);
  const back = await get(`fees/students/${id.newBio}/structures?academicYear=${YEAR}`, 'rival');
  assert.ok([403, 404].includes(back.status), String(back.status));
  const { rows } = await owner.query('SELECT name FROM fee_structure WHERE id = $1', [id.rivalStructure]);
  assert.equal(rows[0].name, 'Theirs');
});

test('an amendment whose audit write fails changes nothing', async () => {
  const draft = await structure({ name: 'Audit probe', classId: id.std12 });
  await owner.query(`CREATE FUNCTION refuse_scope_audit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.action = 'fee.structure_amended' THEN RAISE EXCEPTION 'audit refused'; END IF; RETURN NEW; END $$`);
  await owner.query('CREATE TRIGGER refuse_scope_audit BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION refuse_scope_audit()');
  try {
    assert.equal((await patch(`fees/structures/${draft.id}`, 'clerk', { sectionIds: [id.std12bio] })).status, 500);
  } finally {
    await owner.query('DROP TRIGGER refuse_scope_audit ON audit_event');
    await owner.query('DROP FUNCTION refuse_scope_audit()');
  }
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM fee_structure_section WHERE structure_id = $1', [draft.id]);
  assert.equal(rows[0].n, 0);
});
