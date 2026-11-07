import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A school's GST registration, and each campus's (S3-API-19).
 *
 * What is printed on every tax invoice the school issues, so the tests are
 * about what must not be recorded: a GSTIN that is not one, a GSTIN claimed
 * for a state it was not issued in, a registration set by somebody who does
 * not act for everything it covers, and one school's being visible from
 * another's.
 *
 * GSTINs here are synthetic - a made-up trust's PAN with the check character
 * the standard checksum calls for - except 27AAPFU0939F1ZV, the example that
 * circulates in published GST guidance, used only to check the arithmetic.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_gstreg_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const TN = '33AAATG0001A1ZZ';
const KA = '29AAATG0001A1ZO';

let owner;
let app;
let base;
let school;
let rival;
let gstin;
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

  school = await buildSchool('gst-school', 'gst.example');
  rival = await buildSchool('rival-gst', 'rival-gst.example');

  gstin = await import('../dist/tax/gstin.js');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'annexFinance', 'reader', 'teacher']) {
    token[who] = await signIn('gst-school', `${who.toLowerCase()}@gst.example`);
  }
  token.rival = await signIn('rival-gst', 'principal@rival-gst.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const call = async (who, method, path, payload) => {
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
const get = (who, path) => call(who, 'GET', path);
const put = (who, path, body) => call(who, 'PUT', path, body);

const events = async (tenantId, action) =>
  (
    await owner.query(
      `SELECT action, entity_id, branch_id, actor_user_id, summary, before, after
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [tenantId, action],
    )
  ).rows;

async function buildSchool(slug, domain) {
  const tenantId = (
    await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug])
  ).rows[0].id;
  const campus = async (code) =>
    (
      await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id', [
        tenantId,
        code,
      ])
    ).rows[0].id;
  const main = await campus('MAIN');
  const annex = await campus('ANNEX');

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const people = {};
  for (const key of ['principal', 'annexFinance', 'reader', 'teacher']) {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    people[key] = rows[0].id;
  }

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const finance = await role('finance', [['invoicing_payments', 'A']]);
  const accounts = await role('accounts', [['invoicing_payments', 'R']]);
  const teacher = await role('class_teacher', [['student_records', 'R']]);
  const grant = (userId, roleId, branchId) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, userId, roleId, branchId],
    );
  await grant(people.principal, finance, null);
  // Finance for the annex only: A, but on one campus.
  await grant(people.annexFinance, finance, annex);
  await grant(people.reader, accounts, null);
  await grant(people.teacher, teacher, null);

  return { tenantId, main, annex, people };
}

const campusOf = (body, branchId) => body.campuses.find((c) => c.branchId === branchId);

// ======================================================= the arithmetic

test('the check character agrees with a published GSTIN and with the database', async () => {
  assert.equal(gstin.gstinCheckCharacter('27AAPFU0939F1ZV'), 'V');
  assert.equal(gstin.gstinProblem('27AAPFU0939F1ZV'), null);
  assert.equal(gstin.gstinProblem(TN), null);
  assert.equal(gstin.gstinProblem(KA), null);

  // A thousand random fourteen-character stems: the API and the database
  // compute the same check character for every one, so neither can accept
  // what the other refuses.
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const stems = Array.from({ length: 1000 }, () =>
    Array.from({ length: 14 }, () => alphabet[Math.floor(Math.random() * 36)]).join(''),
  );
  const { rows } = await owner.query(
    'SELECT s, gstin_check_character(s) AS c FROM unnest($1::text[]) AS s',
    [stems],
  );
  for (const row of rows) assert.equal(gstin.gstinCheckCharacter(row.s), row.c, row.s);
});

test('the API’s list of states is the database’s', async () => {
  const codes = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));
  const { rows } = await owner.query(
    'SELECT c, gst_state_name(c) AS name FROM unnest($1::text[]) AS c',
    [codes],
  );
  for (const row of rows) assert.equal(gstin.gstStateName(row.c), row.name, row.c);
});

// ======================================================== reading it

test('a school with nothing recorded can invoice nothing taxable, and says so', async () => {
  const { status, body } = await get('principal', 'settings/gst');
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.school, { gstin: null, stateCode: null, stateName: null });
  assert.equal(body.campuses.length, 2);
  assert.ok(body.campuses.every((c) => c.effectiveGstin === null && !c.canInvoiceTaxable));
});

test('R on invoicing_payments reads it; without the module it is refused', async () => {
  assert.equal((await get('reader', 'settings/gst')).status, 200);
  assert.equal((await get('teacher', 'settings/gst')).status, 403);
  assert.equal((await put('reader', 'settings/gst', { gstin: TN })).status, 403);
});

// ======================================================= recording it

test('a GSTIN that is not one is refused, each mistake in its own words', async () => {
  const refused = async (body, pattern) => {
    const { status, body: answer } = await put('principal', 'settings/gst', body);
    assert.equal(status, 422, JSON.stringify(answer));
    assert.match(answer.message, pattern);
  };
  await refused({ gstin: '33AAATG0001A1Z' }, /15 characters; that is 14/);
  await refused({ gstin: 'AAATG0001A33Z1Z' }, /not shaped like a GSTIN/);
  await refused({ gstin: '25AAATG0001A1Z1' }, /25 is not a GST state code/);
  // One character mistyped - the G of the PAN as a C.
  await refused({ gstin: '33AAATC0001A1ZZ' }, /check character does not match/);
  // A Karnataka GSTIN claimed for Tamil Nadu.
  await refused({ gstin: KA, stateCode: '33' }, /registered in Karnataka \(29\), not Tamil Nadu \(33\)/);

  const { status } = await put('principal', 'settings/gst', { stateCode: '25' });
  assert.equal(status, 400, 'a state that is not a GST state is not a valid request');

  const { body } = await get('principal', 'settings/gst');
  assert.equal(body.school.gstin, null, 'nothing refused was recorded');
  assert.equal((await events(school.tenantId, 'tax.school_registration_set')).length, 0);
});

test('the school records its GSTIN, as typed, and every campus in its state is covered', async () => {
  const { status, body } = await put('principal', 'settings/gst', { gstin: ' 33aaatg0001a1zz ' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.school, { gstin: TN, stateCode: '33', stateName: 'Tamil Nadu' });
  for (const campus of body.campuses) {
    assert.equal(campus.gstin, null, 'the campus has none of its own');
    assert.equal(campus.effectiveGstin, TN);
    assert.equal(campus.effectiveStateName, 'Tamil Nadu');
    assert.equal(campus.canInvoiceTaxable, true);
  }

  const [event] = await events(school.tenantId, 'tax.school_registration_set');
  assert.ok(event, 'recording a GSTIN is audited');
  assert.equal(event.actor_user_id, school.people.principal);
  assert.deepEqual(event.before, { gstin: null, stateCode: null });
  assert.deepEqual(event.after, { gstin: TN, stateCode: '33' });
});

test('a campus in another state is not covered by the school’s registration', async () => {
  const moved = await put('principal', `settings/gst/campuses/${school.annex}`, { stateCode: '29' });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const annex = campusOf(moved.body, school.annex);
  assert.equal(annex.effectiveStateCode, '29');
  assert.equal(annex.effectiveGstin, null);
  assert.equal(annex.canInvoiceTaxable, false);
  // The main campus is still the school's, in Tamil Nadu.
  assert.equal(campusOf(moved.body, school.main).effectiveGstin, TN);

  // Registered there in its own right, it is covered.
  const registered = await put('principal', `settings/gst/campuses/${school.annex}`, { gstin: KA });
  assert.equal(registered.status, 200, JSON.stringify(registered.body));
  const now = campusOf(registered.body, school.annex);
  assert.deepEqual([now.gstin, now.stateCode, now.effectiveGstin], [KA, '29', KA]);
  assert.equal(now.canInvoiceTaxable, true);

  const audited = await events(school.tenantId, 'tax.campus_registration_set');
  assert.equal(audited.length, 2);
  assert.equal(audited[1].branch_id, school.annex);
  assert.deepEqual(audited[1].before, { gstin: null, stateCode: '29' });
});

test('finance for one campus sets that campus and not the school or another campus', async () => {
  const school_ = await put('annexFinance', 'settings/gst', { gstin: TN });
  assert.equal(school_.status, 403);
  assert.match(school_.body.message, /across the school/);

  const other = await put('annexFinance', `settings/gst/campuses/${school.main}`, { stateCode: '29' });
  assert.equal(other.status, 403);

  const own = await put('annexFinance', `settings/gst/campuses/${school.annex}`, { gstin: KA });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  // And it reads only the campus it acts for.
  assert.deepEqual(
    own.body.campuses.map((c) => c.code),
    ['ANNEX'],
  );
});

test('a campus can be returned to the school’s registration', async () => {
  const { status, body } = await put('principal', `settings/gst/campuses/${school.annex}`, {
    gstin: null,
    stateCode: null,
  });
  assert.equal(status, 200);
  const annex = campusOf(body, school.annex);
  assert.deepEqual([annex.gstin, annex.stateCode, annex.effectiveGstin], [null, null, TN]);
});

// ===================================================== another school

test('another school neither sees nor changes this school’s registration', async () => {
  const theirs = await get('rival', 'settings/gst');
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.school.gstin, null);
  assert.ok(theirs.body.campuses.every((c) => c.branchId !== school.main && c.branchId !== school.annex));

  const reach = await put('rival', `settings/gst/campuses/${school.main}`, { stateCode: '29' });
  assert.equal(reach.status, 404);
  const main = await owner.query('SELECT state_code FROM branch WHERE id = $1', [school.main]);
  assert.equal(main.rows[0].state_code, null);

  // Underneath, as the application role inside the rival's tenant: the
  // function that decides which GSTIN a campus invoices under answers
  // nothing about this school's campus.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [rival.tenantId]);
    const { rows } = await client.query('SELECT * FROM app_campus_gst($1)', [school.main]);
    assert.equal(rows.length, 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});
