import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A pupil's Aadhaar, encrypted at rest (S4-API-100), over HTTP against the
 * real application and a database migrated to 0295.
 *
 * What is proved: the column holds ciphertext, not the number, and the same
 * number seals differently twice; a principal reads it whole and a class
 * teacher reads the last four without the ciphertext being opened; a
 * ciphertext moved to another pupil or school does not open; keys rotate;
 * a missing key is a clear 503; the backfill seals rows from before 0295,
 * once; no audit row and no masked export carries the number; another
 * school's numbers are not there to find.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'authz', 'default-matrix.json'), 'utf8'));
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_aadhaar_sealed_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

// Verhoeff-valid, as in student-details-api.test.mjs. VALID's last four: 2346.
const VALID = '234123412346';
const OTHER = '499118665246';

const K1 = `v1:${randomBytes(32).toString('base64')}`;
const K2 = `v2:${randomBytes(32).toString('base64')}`;

let owner;
let app;
let base;
let school;
let rival;
let details;
let cipher;
const saved = {};
const token = {};
const pupil = {};

const maskOf = (role) => MATRIX.field_masks[role]?.student_records ?? null;
const setKeys = (value) => {
  if (value === undefined) delete process.env.CAMPUS_OS_PII_KEYS;
  else process.env.CAMPUS_OS_PII_KEYS = value;
};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  for (const name of ['DATABASE_URL', 'NODE_ENV', 'UPLOADS_BUCKET', 'CAMPUS_OS_PII_KEYS']) saved[name] = process.env[name];
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  delete process.env.UPLOADS_BUCKET;
  setKeys(K1);

  details = await import('../dist/students/student-details.js');
  cipher = await import('../dist/common/pii-cipher.js');
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  school = await buildSchool(auth, 'sealed-school', 'sealed.example');
  rival = await buildSchool(auth, 'sealed-rival', 'rival.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'auditor']) {
    token[who] = await signIn(`${who}@sealed.example`, 'sealed-school');
  }
  token.rival = await signIn('principal@rival.example', 'sealed-rival');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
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

async function buildSchool(auth, slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 6', 6) RETURNING id",
    [tenantId, branchId],
  );

  const user = async (key) => {
    const { rows } = await owner.query(
      'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [tenantId, key, `${key}@${domain}`, 'active'],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = { principal: await user('principal'), teacher: await user('teacher'), auditor: await user('auditor') };

  const s = await owner.query(
    'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [tenantId, c.rows[0].id, 'A', people.teacher],
  );

  const role = async (key) =>
    (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, key]))
      .rows[0].id;
  const cell = (roleId, module, level, mask) =>
    owner.query(
      'INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, roleId, module, level, mask],
    );
  const grant = (userId, roleId, scope) =>
    owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      tenantId,
      userId,
      roleId,
      scope ? branchId : null,
      scope,
    ]);

  const principal = await role('principal');
  const classTeacher = await role('class_teacher');
  // May take the school's export, and reads the record as a class teacher does.
  const auditor = await role('auditor');
  await cell(principal, 'student_records', 'W', maskOf('principal'));
  await cell(principal, 'roles_audit', 'W', null);
  await cell(classTeacher, 'student_records', 'R', maskOf('class_teacher'));
  await cell(auditor, 'student_records', 'R', maskOf('class_teacher'));
  await cell(auditor, 'roles_audit', 'W', null);
  await grant(people.principal, principal, null);
  await grant(people.teacher, classTeacher, { own_sections: true });
  await grant(people.auditor, auditor, null);

  return { tenantId, branchId, sectionId: s.rows[0].id, people };
}

const send = async (who, method, path, body) => {
  const response = await fetch(`${base}/v1/students${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token[who]}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const admit = (who, admissionNo, extra = {}) =>
  send(who, 'POST', '', {
    branchId: (who === 'rival' ? rival : school).branchId,
    sectionId: (who === 'rival' ? rival : school).sectionId,
    admissionNo,
    fullName: `Pupil ${admissionNo}`,
    ...extra,
  });

const stored = async (id) =>
  (await owner.query('SELECT aadhaar, aadhaar_cipher, aadhaar_last4 FROM student WHERE id = $1', [id])).rows[0];

const rollCount = async () => (await owner.query('SELECT count(*)::int AS n FROM student')).rows[0].n;

// ------------------------------------------------------------------- at rest

test('the stored value is not the number, and the same number seals differently for two pupils', async () => {
  const one = await admit('principal', 'SEAL-1', { aadhaar: '2341 2341 2346' });
  const two = await admit('principal', 'SEAL-2', { aadhaar: VALID });
  assert.equal(one.status, 201, one.text);
  assert.equal(two.status, 201, two.text);
  pupil.one = one.body.id;
  pupil.two = two.body.id;

  const a = await stored(pupil.one);
  const b = await stored(pupil.two);
  for (const row of [a, b]) {
    assert.equal(row.aadhaar, null, 'nothing in the plain column');
    assert.match(row.aadhaar_cipher, /^v1:[A-Za-z0-9+/]+=*$/);
    assert.ok(!row.aadhaar_cipher.includes(VALID));
    assert.ok(!Buffer.from(row.aadhaar_cipher.slice(3), 'base64').toString('latin1').includes(VALID));
    assert.equal(row.aadhaar_last4, '2346');
  }
  assert.notEqual(a.aadhaar_cipher, b.aadhaar_cipher, 'a fresh IV, and a different pupil bound in');

  // A whole-row read, as a dump or a stray SELECT would make, has no number in it.
  const { rows } = await owner.query('SELECT to_jsonb(s) AS row FROM student s WHERE id = ANY($1)', [[pupil.one, pupil.two]]);
  assert.ok(!JSON.stringify(rows).includes(VALID));
});

test('a principal reads the number back whole', async () => {
  const { status, body } = await send('principal', 'GET', `/${pupil.one}`);
  assert.equal(status, 200);
  assert.equal(body.aadhaar, VALID);
  assert.ok(!body.withheldFields.includes('aadhaar'));
});

test('a class teacher is given the last four, and the ciphertext is never opened for them', async () => {
  // Pupil two now holds pupil one's ciphertext: well-formed, but bound to
  // another pupil, so opening it would fail. The teacher's read succeeding
  // proves their path does not open it; the principal's failing proves the
  // binding holds.
  const original = (await stored(pupil.two)).aadhaar_cipher;
  const moved = (await stored(pupil.one)).aadhaar_cipher;
  await owner.query('UPDATE student SET aadhaar_cipher = $2 WHERE id = $1', [pupil.two, moved]);
  try {
    const teacher = await send('teacher', 'GET', `/${pupil.two}`);
    assert.equal(teacher.status, 200, teacher.text);
    assert.equal(teacher.body.aadhaar, 'XXXX-XXXX-2346');
    assert.ok(teacher.body.withheldFields.includes('aadhaar'));
    assert.ok(!teacher.text.includes(VALID));

    const principal = await send('principal', 'GET', `/${pupil.two}`);
    assert.equal(principal.status, 500, 'a ciphertext moved to another pupil does not open');
    assert.ok(!principal.text.includes(VALID));
    assert.ok(!principal.text.includes(moved), 'nor is the ciphertext echoed');
  } finally {
    await owner.query('UPDATE student SET aadhaar_cipher = $2 WHERE id = $1', [pupil.two, original]);
  }
  assert.equal((await send('principal', 'GET', `/${pupil.two}`)).body.aadhaar, VALID);
});

test('a ciphertext opens only for the school and pupil it was sealed to', async () => {
  const { aadhaar_cipher: sealed } = await stored(pupil.one);
  assert.equal(details.openAadhaar(sealed, school.tenantId, pupil.one), VALID);
  assert.throws(() => details.openAadhaar(sealed, school.tenantId, pupil.two), /could not be decrypted/);
  assert.throws(() => details.openAadhaar(sealed, rival.tenantId, pupil.one), /could not be decrypted/);

  // Copied onto another school's pupil, it does not open there either.
  const theirs = await admit('rival', 'RIV-1');
  assert.equal(theirs.status, 201, theirs.text);
  await owner.query("UPDATE student SET aadhaar_cipher = $2, aadhaar_last4 = '2346' WHERE id = $1", [theirs.body.id, sealed]);
  const read = await send('rival', 'GET', `/${theirs.body.id}`);
  assert.equal(read.status, 500);
  assert.ok(!read.text.includes(VALID));
  await owner.query('UPDATE student SET aadhaar_cipher = NULL, aadhaar_last4 = NULL WHERE id = $1', [theirs.body.id]);

  // Altered by one character, it does not open.
  const flipped = sealed.slice(0, -4) + (sealed.at(-4) === 'A' ? 'B' : 'A') + sealed.slice(-3);
  assert.throws(() => details.openAadhaar(flipped, school.tenantId, pupil.one), /could not be decrypted/);
});

// ---------------------------------------------------------------- rotation

test('after rotation old values still read, and new writes use the new key', async () => {
  setKeys(`${K2},${K1}`);
  try {
    assert.equal((await send('principal', 'GET', `/${pupil.one}`)).body.aadhaar, VALID, 'v1 still opens');

    const changed = await send('principal', 'PATCH', `/${pupil.one}`, { aadhaar: OTHER });
    assert.equal(changed.status, 200, changed.text);
    assert.equal(changed.body.aadhaar, OTHER);
    const row = await stored(pupil.one);
    assert.match(row.aadhaar_cipher, /^v2:/);
    assert.equal(row.aadhaar_last4, '5246');

    const fresh = await admit('principal', 'SEAL-3', { aadhaar: VALID });
    assert.match((await stored(fresh.body.id)).aadhaar_cipher, /^v2:/);

    // With v1 dropped from the ring, a pupil still sealed under it says so.
    setKeys(K2);
    const lost = await send('principal', 'GET', `/${pupil.two}`);
    assert.equal(lost.status, 500);
    const underV1 = (await stored(pupil.two)).aadhaar_cipher;
    assert.equal(cipher.sealedKeyId(underV1), 'v1');
    assert.throws(() => details.openAadhaar(underV1, school.tenantId, pupil.two), /key "v1"/);
  } finally {
    setKeys(`${K2},${K1}`);
  }
  // Clearing removes both halves.
  const cleared = await send('principal', 'PATCH', `/${pupil.one}`, { aadhaar: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.aadhaar, null);
  assert.deepEqual(await stored(pupil.one), { aadhaar: null, aadhaar_cipher: null, aadhaar_last4: null });
  // And setting it again restores it, under the current key.
  await send('principal', 'PATCH', `/${pupil.one}`, { aadhaar: VALID });
});

test('a key ring that is set wrong is refused in words, never used', () => {
  const ring = (value) => () => cipher.piiKeyRing({ CAMPUS_OS_PII_KEYS: value });
  assert.throws(ring('v1:c2hvcnQ='), /not 32 bytes/);
  assert.throws(ring(`V1:${randomBytes(32).toString('base64')}`), /lowercase/);
  assert.throws(ring(`v1:${randomBytes(32).toString('base64')},${K1}`), /listed twice/);
  assert.throws(ring(randomBytes(32).toString('base64')), /<id>:<base64>/);
  assert.equal(cipher.piiKeyRing({ CAMPUS_OS_PII_KEYS: `${K2},${K1}` }).current, 'v2');
});

// ------------------------------------------------------------- missing key

test('without the key, saving or opening a number is a clear 503, and everything else still works', async () => {
  setKeys(undefined);
  try {
    const before = await rollCount();
    const refused = await admit('principal', 'SEAL-NOKEY', { aadhaar: VALID });
    assert.equal(refused.status, 503, refused.text);
    assert.match(refused.body.message, /CAMPUS_OS_PII_KEYS is not set/);
    assert.equal(await rollCount(), before, 'nothing admitted');

    const amend = await send('principal', 'PATCH', `/${pupil.two}`, { aadhaar: OTHER });
    assert.equal(amend.status, 503);

    const read = await send('principal', 'GET', `/${pupil.two}`);
    assert.equal(read.status, 503);
    assert.match(read.body.message, /CAMPUS_OS_PII_KEYS/);

    // A masked reader never needs the key; nor does a child with no number.
    assert.equal((await send('teacher', 'GET', `/${pupil.two}`)).body.aadhaar, 'XXXX-XXXX-2346');
    const plain = await admit('principal', 'SEAL-NONE');
    assert.equal(plain.status, 201, plain.text);
    assert.equal(plain.body.aadhaar, null);

    assert.throws(() => cipher.piiKeyRing({}), /CAMPUS_OS_PII_KEYS is not set/);
  } finally {
    setKeys(`${K2},${K1}`);
  }
});

// ------------------------------------------------------------------ import

test('an import seals each number to the pupil it creates', async () => {
  const { status, body } = await send('principal', 'POST', '/import', {
    rows: [
      { line: 2, admissionNo: 'SEAL-IMP-1', fullName: 'Imported One', className: 'Grade 6', section: 'A', aadhaar: VALID },
      { line: 3, admissionNo: 'SEAL-IMP-2', fullName: 'Imported Two', className: 'Grade 6', section: 'A', aadhaar: VALID },
    ],
    dryRun: false,
  });
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.committed, true, JSON.stringify(body.problems));
  const { rows } = await owner.query(
    "SELECT id, aadhaar, aadhaar_cipher, aadhaar_last4 FROM student WHERE admission_no LIKE 'SEAL-IMP-%' ORDER BY admission_no",
  );
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.aadhaar, null);
    assert.match(row.aadhaar_cipher, /^v2:/);
    assert.equal(details.openAadhaar(row.aadhaar_cipher, school.tenantId, row.id), VALID);
  }
  assert.notEqual(rows[0].aadhaar_cipher, rows[1].aadhaar_cipher);
});

// ---------------------------------------------------------------- backfill

test('the backfill seals plain numbers from before 0295, in every school, once', async () => {
  // Rows as 0290 left them: the plain column set. 0295's NOT VALID check is
  // what stops this now, so it is lifted for the setup only, and put back
  // exactly as 0295 adds it.
  await owner.query('ALTER TABLE student DROP CONSTRAINT student_aadhaar_sealed_only');
  const plain = async (tenant, admissionNo, number) =>
    (
      await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, aadhaar)
         VALUES ($1, $2, $3, $3, $4) RETURNING id`,
        [tenant.tenantId, tenant.branchId, admissionNo, number],
      )
    ).rows[0].id;
  const old = {
    a: await plain(school, 'OLD-1', VALID),
    b: await plain(school, 'OLD-2', OTHER),
    c: await plain(rival, 'OLD-R1', VALID),
  };
  await owner.query('ALTER TABLE student ADD CONSTRAINT student_aadhaar_sealed_only CHECK (aadhaar IS NULL) NOT VALID');

  // Between migrating and the backfill, a plain row cannot be changed - and
  // the API says why rather than calling it a bad status.
  const blocked = await send('principal', 'PATCH', `/${old.a}`, { city: 'Salem' });
  assert.equal(blocked.status, 409, blocked.text);
  assert.match(blocked.body.message, /waiting to be encrypted/);

  const { DatabaseService } = await import('../dist/database/index.js');
  const { backfillAadhaar } = await import('../dist/scripts/aadhaar-backfill.js');
  const db = new DatabaseService();
  try {
    const first = await backfillAadhaar(db);
    assert.equal(first.sealed, 3);
    assert.equal(first.cleared, 0);

    for (const [id, tenant, number] of [[old.a, school, VALID], [old.b, school, OTHER], [old.c, rival, VALID]]) {
      const row = await stored(id);
      assert.equal(row.aadhaar, null);
      assert.match(row.aadhaar_cipher, /^v2:/, 'under the key that encrypts now');
      assert.equal(row.aadhaar_last4, number.slice(-4));
      assert.equal(details.openAadhaar(row.aadhaar_cipher, tenant.tenantId, id), number, 'bound to its own school');
    }

    const events = (
      await owner.query(
        "SELECT tenant_id, entity_id, actor_kind, actor_label, before, after, summary FROM audit_event WHERE action = 'student.aadhaar_encrypted'",
      )
    ).rows;
    assert.equal(events.length, 3);
    assert.ok(events.every((e) => e.actor_kind === 'system' && /S4-API-100/.test(e.actor_label)));
    assert.equal(events.find((e) => e.entity_id === old.c).tenant_id, rival.tenantId, 'audited in its own school');
    assert.ok(!JSON.stringify(events).includes(VALID) && !JSON.stringify(events).includes(OTHER));

    // Again: nothing to do, and nothing written.
    const second = await backfillAadhaar(db);
    assert.deepEqual({ sealed: second.sealed, cleared: second.cleared }, { sealed: 0, cleared: 0 });
    const after = await owner.query("SELECT count(*)::int AS n FROM audit_event WHERE action = 'student.aadhaar_encrypted'");
    assert.equal(after.rows[0].n, 3);

    // Nothing plain is left, which is what a later migration validates.
    await owner.query('ALTER TABLE student VALIDATE CONSTRAINT student_aadhaar_sealed_only');

    // And the row that was blocked is an ordinary row again.
    const freed = await send('principal', 'PATCH', `/${old.a}`, { city: 'Salem' });
    assert.equal(freed.status, 200, freed.text);
    assert.equal(freed.body.aadhaar, VALID);
  } finally {
    await db.onModuleDestroy();
  }
});

test('the backfill refuses to start without a key, and changes nothing', async () => {
  const { DatabaseService } = await import('../dist/database/index.js');
  const { backfillAadhaar } = await import('../dist/scripts/aadhaar-backfill.js');
  setKeys(undefined);
  const db = new DatabaseService();
  try {
    await assert.rejects(backfillAadhaar(db), /CAMPUS_OS_PII_KEYS is not set/);
  } finally {
    setKeys(`${K2},${K1}`);
    await db.onModuleDestroy();
  }
});

// ------------------------------------------------------------ never copied

test('no audit row carries a number, sealed or plain', async () => {
  const { rows } = await owner.query('SELECT to_jsonb(e) AS e FROM audit_event e');
  const text = JSON.stringify(rows);
  assert.ok(!text.includes(VALID) && !text.includes(OTHER));
  const ciphers = (await owner.query('SELECT aadhaar_cipher FROM student WHERE aadhaar_cipher IS NOT NULL')).rows;
  for (const { aadhaar_cipher: c } of ciphers) assert.ok(!text.includes(c), 'nor a ciphertext');
});

const download = async (who) => {
  const response = await fetch(`${base}/v1/export`, { headers: { authorization: `Bearer ${token[who]}` } });
  const text = await response.text();
  return {
    status: response.status,
    text,
    lines: response.status === 200 ? text.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [],
  };
};

test('the school’s export carries the whole number for a principal, and never the ciphertext', async () => {
  const { status, text, lines } = await download('principal');
  assert.equal(status, 200, text);
  assert.match(lines[0].omitted.aadhaar, /decrypted/);
  const students = lines.filter((l) => l.table === 'student').map((l) => l.row);
  assert.ok(students.length > 0);
  assert.ok(students.every((s) => !('aadhaar_cipher' in s)));
  assert.equal(students.find((s) => s.id === pupil.one).aadhaar, VALID);
  assert.equal(students.find((s) => s.id === pupil.two).aadhaar, VALID);
  // Only this school's pupils, opened under this school's binding.
  assert.ok(students.every((s) => s.tenant_id === school.tenantId));
});

test('an export taken by somebody whose mask hides Aadhaar carries the last four only', async () => {
  const { status, text, lines } = await download('auditor');
  assert.equal(status, 200, text);
  assert.match(lines[0].omitted.aadhaar, /last four/);
  assert.ok(!text.includes(VALID) && !text.includes(OTHER), 'no whole number anywhere in the file');
  const students = lines.filter((l) => l.table === 'student').map((l) => l.row);
  assert.ok(students.every((s) => !('aadhaar_cipher' in s) && !('aadhaar' in s)));
  assert.equal(students.find((s) => s.id === pupil.one).aadhaar_last4, '2346');
});

// ---------------------------------------------------------- another school

test("another school's numbers are not there to find, by the API or the database", async () => {
  const theirs = await admit('rival', 'RIV-2', { aadhaar: OTHER });
  assert.equal(theirs.status, 201, theirs.text);
  const read = await send('principal', 'GET', `/${theirs.body.id}`);
  assert.ok([403, 404].includes(read.status), String(read.status));
  assert.ok(!read.text.includes(OTHER));

  const { aadhaar_cipher: sealed } = await stored(theirs.body.id);
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [school.tenantId]);
    const { rows } = await client.query(
      "SELECT id FROM student WHERE id = $1 OR aadhaar_cipher = $2 OR (aadhaar_last4 = '5246' AND admission_no LIKE 'RIV-%')",
      [theirs.body.id, sealed],
    );
    assert.equal(rows.length, 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});
