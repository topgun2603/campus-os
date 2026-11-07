import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A parent's DPDP requests (S4-PLT-20), read for reach (S1-API-30). Only a guardian of
 * the child may ask. The school's queue holds consent R and W, and that says which
 * module, not whose rows: a class teacher sees their own section's requests, a
 * principal their own campus's, and nobody closes one they do not reach.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const MIGRATIONS = join(REPO, 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_dr_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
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
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });
  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = join(REPO, 'authz', 'default-matrix.json');
  process.env.PLATFORM_PRESET = join(REPO, 'authz', 'platform-preset.json');

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const matrix = readMatrix();

  const people = [];
  const person = async (who, tenantId, slug) => {
    const email = `${who.toLowerCase()}@${slug}.example`;
    const { rows } = await owner.query("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [tenantId, who, email]);
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people.push([who, slug, email]);
    id[who] = rows[0].id;
    return rows[0].id;
  };
  const roleOf = async (tenantId, key) => (await owner.query('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [tenantId, key])).rows[0].id;
  const grant = async (tenantId, userId, role, branchId = null, scope = null) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [tenantId, userId, await roleOf(tenantId, role), branchId, scope]);

  const school = async (key, slug) => {
    id[key] = (await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [slug, slug])).rows[0].id;
    for (const role of matrix.roleKeys) await owner.query('INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true)', [id[key], role]);
    await applyMatrix(owner, id[key], matrix);
  };
  const branch = async (tenantId, code) => (await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, code])).rows[0].id;
  await school('one', 'dr-one');
  await school('two', 'dr-two');
  id.south = await branch(id.one, 'SOUTH');
  id.north = await branch(id.one, 'NORTH');
  id.twoMain = await branch(id.two, 'MAIN');

  const klass = (await owner.query("INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id", [id.one, id.south])).rows[0].id;
  const section = async (name, teacher) =>
    (await owner.query('INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id', [id.one, klass, name, teacher])).rows[0].id;

  await person('teacher', id.one, 'dr-one');
  await grant(id.one, id.teacher, 'class_teacher', id.south, { own_sections: true });
  await person('otherTeacher', id.one, 'dr-one');
  await grant(id.one, id.otherTeacher, 'class_teacher', id.south, { own_sections: true });
  const sectionA = await section('A', id.teacher);
  const sectionB = await section('B', id.otherTeacher);

  await person('principal', id.one, 'dr-one');
  await grant(id.one, id.principal, 'principal');
  await person('southHead', id.one, 'dr-one');
  await grant(id.one, id.southHead, 'principal', id.south);
  await person('northHead', id.one, 'dr-one');
  await grant(id.one, id.northHead, 'principal', id.north);

  await person('parent', id.one, 'dr-one');
  await grant(id.one, id.parent, 'parent', id.south, { own_children: true });
  await person('otherParent', id.one, 'dr-one');
  await grant(id.one, id.otherParent, 'parent', id.south, { own_children: true });
  await person('northParent', id.one, 'dr-one');
  await grant(id.one, id.northParent, 'parent', id.north, { own_children: true });
  await person('parentTwo', id.two, 'dr-two');
  await grant(id.two, id.parentTwo, 'parent', id.twoMain, { own_children: true });

  const pupil = async (tenantId, branchId, name, sectionId, guardian) => {
    const sid = (await owner.query("INSERT INTO student (tenant_id, branch_id, section_id, full_name, status, admission_no) VALUES ($1, $2, $3, $4, 'enrolled', $4) RETURNING id", [tenantId, branchId, sectionId, name])).rows[0].id;
    await owner.query("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'mother')", [tenantId, sid, guardian]);
    return sid;
  };
  id.inA = await pupil(id.one, id.south, 'Asha', sectionA, id.parent);
  id.inB = await pupil(id.one, id.south, 'Bala', sectionB, id.otherParent);
  id.atNorth = await pupil(id.one, id.north, 'Chitra', null, id.northParent);
  id.elsewhere = await pupil(id.two, id.twoMain, 'Divya', null, id.parentTwo);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug, email] of people) {
    const r = await fetch(`${base}/v1/auth/password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }) });
    const text = await r.text();
    assert.equal(r.status, 200, text);
    token[who] = JSON.parse(text).accessToken;
  }

  for (const [who, studentId, key] of [['parent', id.inA, 'requestInA'], ['otherParent', id.inB, 'requestInB'], ['northParent', id.atNorth, 'requestAtNorth']]) {
    const made = await call(who, 'POST', 'me/data-requests', { studentId, kind: 'correct', details: 'The date of birth is wrong.' });
    assert.equal(made.status, 201, made.text);
    id[key] = made.body.id;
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

async function call(who, method, path, body) {
  const r = await fetch(`${base}/v1/${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(who ? { authorization: `Bearer ${token[who]}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, text };
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);
const queue = async (who) => {
  const r = await call(who, 'GET', 'data-requests');
  assert.equal(r.status, 200, r.text);
  return r.body.map((x) => x.id).sort();
};
const sorted = (...ids) => [...ids].sort();

test('only a guardian of the child may ask, and nothing is written for anyone else', async () => {
  const body = (studentId) => ({ studentId, kind: 'erase' });
  const before = await count('SELECT count(*) FROM data_request');
  assert.equal((await call('otherParent', 'POST', 'me/data-requests', body(id.inA))).status, 403);
  assert.equal((await call('teacher', 'POST', 'me/data-requests', body(id.inA))).status, 403);
  assert.equal((await call('principal', 'POST', 'me/data-requests', body(id.inA))).status, 403);
  assert.equal((await call('parentTwo', 'POST', 'me/data-requests', body(id.inA))).status, 403, 'another school’s parent');
  assert.equal((await call(null, 'POST', 'me/data-requests', body(id.inA))).status, 401);
  assert.equal(await count('SELECT count(*) FROM data_request'), before);
});

test('a parent reads back only their own requests, and cannot open the school’s queue', async () => {
  const mine = await call('parent', 'GET', 'me/data-requests');
  assert.deepEqual(mine.body.map((r) => r.id), [id.requestInA]);
  assert.equal((await call('parent', 'GET', 'data-requests')).status, 403);
});

test('a class teacher reads their own section’s requests, and no other family’s', async () => {
  assert.deepEqual(await queue('teacher'), [id.requestInA]);
  assert.deepEqual(await queue('otherTeacher'), [id.requestInB]);
});

test('a principal reads their own campus’s requests; one over the whole school reads them all', async () => {
  assert.deepEqual(await queue('southHead'), sorted(id.requestInA, id.requestInB));
  assert.deepEqual(await queue('northHead'), [id.requestAtNorth]);
  assert.deepEqual(await queue('principal'), sorted(id.requestInA, id.requestInB, id.requestAtNorth));
});

test('nobody closes a request they do not reach, and their attempt changes nothing', async () => {
  const closing = { status: 'done', answer: 'The date is corrected.' };
  const refused = await call('northHead', 'POST', `data-requests/${id.requestInA}/answer`, closing);
  assert.equal(refused.status, 404, refused.text);
  assert.equal((await call('teacher', 'POST', `data-requests/${id.requestInA}/answer`, closing)).status, 403, 'a teacher holds R, not W');
  const status = await owner.query('SELECT status FROM data_request WHERE id = $1', [id.requestInA]);
  assert.equal(status.rows[0].status, 'open');

  const answered = await call('southHead', 'POST', `data-requests/${id.requestInA}/answer`, closing);
  assert.equal(answered.status, 201, answered.text);
  assert.equal(answered.body.status, 'done');
});
