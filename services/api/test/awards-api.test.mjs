import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A pupil's awards and achievements (S4-API-98), over HTTP and at the database.
 *
 *   principal  student_records W, the whole school
 *   teacher    student_records W, own_sections (9-A)
 *   reader     student_records R, the campus
 *   nobody     no student_records cell
 *
 * Asha in 9-A, Diya in 9-B. A rival school proves nothing crosses a tenant,
 * through the routes and through the app role.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_awards_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'teacher', 'reader', 'nobody'];

let owner;
let appDb;
let app;
let base;
let storageDir;
const token = {};
const id = { user: {}, rival: {} };

test.before(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-awards-'));
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();
  appDb = new pg.Client({ connectionString: appUrl.toString() });
  await appDb.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  await buildSchool();
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn('awards-school', `${who}@awards.example`);
  token.rival = await signIn('awards-rival', 'rival@rival.example');
});

test.after(async () => {
  await app?.close();
  await appDb?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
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

const call = async (method, path, who, { body, form } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(form ? { body: form } : {}),
  });
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('json')) {
    return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  }
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const rows = (sql, params) => owner.query(sql, params).then((r) => r.rows);
const auditsOf = (awardId) =>
  rows(
    'SELECT action, before, after FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 ORDER BY occurred_at',
    [id.tenant, awardId],
  );

const award = (extra = {}) => ({
  title: 'First place, inter-school science quiz',
  category: 'academic',
  level: 'district',
  awardedOn: '2026-08-15',
  note: 'Team of three.',
  ...extra,
});

const certificateForm = (bytes = Buffer.from('%PDF-1.4 a certificate'), type = 'application/pdf', name = 'quiz.pdf') => {
  const form = new FormData();
  form.set('file', new Blob([bytes], { type }), name);
  return form;
};

async function people(tenantId, domain, keysOf) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const k of keysOf) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, `${k} person`, `${k}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[k] = userId;
  }
  return out;
}

async function role(tenantId, k, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, k]);
  for (const [module, level] of Object.entries(cells)) {
    await q('INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)', [
      tenantId,
      roleId,
      module,
      level,
    ]);
  }
  return roleId;
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('awards-school', 'Awards') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;
  Object.assign(id.user, await people(id.tenant, 'awards.example', PEOPLE));

  id.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 9', 9) RETURNING id`,
      [id.tenant, id.branch],
    )
  ).id;
  id.sectionA = (
    await q('INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id', [
      id.tenant,
      id.class,
      'A',
      id.user.teacher,
    ])
  ).id;
  id.sectionB = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, id.class, 'B'])
  ).id;
  const pupil = async (no, name, sectionId) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.branch, no, name, sectionId],
      )
    ).id;
  id.asha = await pupil('ADM-1', 'Asha Menon', id.sectionA);
  id.diya = await pupil('ADM-2', 'Diya Nair', id.sectionB);

  const roles = {
    principal: await role(id.tenant, 'principal', { student_records: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { student_records: 'W' }),
    reader: await role(id.tenant, 'office_reader', { student_records: 'R' }),
    nobody: await role(id.tenant, 'librarian', { library: 'W' }),
  };
  const grantRole = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grantRole('principal', roles.principal, null, null);
  await grantRole('teacher', roles.teacher, id.branch, { own_sections: true });
  await grantRole('reader', roles.reader, id.branch, null);
  await grantRole('nobody', roles.nobody, id.branch, null);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('awards-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [id.rival.tenant])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  const roleId = await role(id.rival.tenant, 'principal', { student_records: 'W' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [id.rival.tenant, users.rival, roleId]);
  id.rival.pupil = (
    await q(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, 'R-1', 'Rival Pupil', 'enrolled') RETURNING id`,
      [id.rival.tenant, id.rival.branch],
    )
  ).id;
}

// ------------------------------------------------------------------- tests

test('an award is recorded, listed newest first, corrected and removed, each with its audit row', async () => {
  const first = await call('POST', `students/${id.asha}/awards`, 'principal', { body: award() });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.studentId, id.asha);
  assert.equal(first.body.branchId, id.branch);
  assert.equal(first.body.level, 'district');
  assert.equal(first.body.academicYear, '2026-27');
  assert.equal(first.body.certificate, null);
  assert.ok(first.body.recordedBy);

  const older = await call('POST', `students/${id.asha}/awards`, 'principal', {
    body: award({ title: 'Best in class, painting', category: 'arts', level: 'class', awardedOn: '2026-02-10', note: undefined }),
  });
  assert.equal(older.status, 201, older.text);
  assert.equal(older.body.academicYear, '2025-26');
  assert.equal(older.body.note, null);

  const list = await call('GET', `students/${id.asha}/awards`, 'principal');
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(
    list.body.items.map((a) => a.title),
    ['First place, inter-school science quiz', 'Best in class, painting'],
  );

  const changed = await call('PATCH', `students/${id.asha}/awards/${first.body.id}`, 'principal', {
    body: { level: 'state', note: null },
  });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.body.level, 'state');
  assert.equal(changed.body.note, null);
  assert.equal(changed.body.title, 'First place, inter-school science quiz');

  const removed = await call('DELETE', `students/${id.asha}/awards/${older.body.id}`, 'principal');
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(removed.body, { id: older.body.id, removed: true });
  assert.equal((await q('SELECT count(*)::int AS n FROM student_award WHERE id = $1', [older.body.id])).n, 0);

  const trail = await auditsOf(first.body.id);
  assert.deepEqual(
    trail.map((a) => a.action),
    ['student.award_added', 'student.award_changed'],
  );
  assert.equal(trail[1].before.level, 'district');
  assert.equal(trail[1].after.level, 'state');
  const gone = await auditsOf(older.body.id);
  assert.deepEqual(
    gone.map((a) => a.action),
    ['student.award_added', 'student.award_removed'],
  );
  assert.equal(gone[1].before.title, 'Best in class, painting');
});

test('what is not an award is refused, and nothing is written', async () => {
  const before = (await q('SELECT count(*)::int AS n FROM student_award')).n;
  const bad = [
    award({ category: 'chess' }),
    award({ level: 'galactic' }),
    award({ awardedOn: '15-08-2026' }),
    award({ awardedOn: '2026-02-30' }),
    award({ awardedOn: '2999-01-01' }),
    award({ title: '   ' }),
    award({ title: 'x'.repeat(161) }),
    award({ note: 'x'.repeat(1001) }),
    { ...award(), surprise: true },
    { category: 'academic', level: 'school', awardedOn: '2026-01-01' },
  ];
  for (const body of bad) {
    const response = await call('POST', `students/${id.asha}/awards`, 'principal', { body });
    assert.ok([400, 422].includes(response.status), `${JSON.stringify(body)} -> ${response.status} ${response.text}`);
  }
  const made = await call('POST', `students/${id.asha}/awards`, 'principal', { body: award() });
  const patch = await call('PATCH', `students/${id.asha}/awards/${made.body.id}`, 'principal', {
    body: { awardedOn: '2999-01-01' },
  });
  assert.equal(patch.status, 422, patch.text);
  assert.equal((await q('SELECT count(*)::int AS n FROM student_award')).n, before + 1);
});

test('an award is reached through its own pupil only', async () => {
  const ashas = await call('POST', `students/${id.asha}/awards`, 'principal', { body: award() });
  // Diya's path, Asha's award: not found, not changed, not removed.
  for (const [method, body] of [['PATCH', { level: 'national' }], ['DELETE', undefined]]) {
    const response = await call(method, `students/${id.diya}/awards/${ashas.body.id}`, 'principal', { body });
    assert.equal(response.status, 404, response.text);
  }
  const still = await q('SELECT level FROM student_award WHERE id = $1', [ashas.body.id]);
  assert.equal(still.level, 'district');
});

test('a teacher reaches their own section’s pupils and no one else’s', async () => {
  const own = await call('POST', `students/${id.asha}/awards`, 'teacher', { body: award({ category: 'sports' }) });
  assert.equal(own.status, 201, own.text);
  assert.equal((await call('GET', `students/${id.asha}/awards`, 'teacher')).status, 200);

  const diyas = await call('POST', `students/${id.diya}/awards`, 'principal', { body: award() });
  assert.equal(diyas.status, 201);

  assert.equal((await call('GET', `students/${id.diya}/awards`, 'teacher')).status, 403);
  assert.equal((await call('POST', `students/${id.diya}/awards`, 'teacher', { body: award() })).status, 403);
  assert.equal(
    (await call('PATCH', `students/${id.diya}/awards/${diyas.body.id}`, 'teacher', { body: { level: 'class' } })).status,
    403,
  );
  assert.equal((await call('DELETE', `students/${id.diya}/awards/${diyas.body.id}`, 'teacher')).status, 403);
  assert.equal((await call('GET', `students/${id.diya}/awards/${diyas.body.id}/certificate`, 'teacher')).status, 403);
  assert.equal(
    (await call('POST', `students/${id.diya}/awards/${diyas.body.id}/certificate`, 'teacher', { form: certificateForm() }))
      .status,
    403,
  );
  assert.equal((await q('SELECT level FROM student_award WHERE id = $1', [diyas.body.id])).level, 'district');
});

test('read access reads and does not write; no student_records cell reads nothing', async () => {
  assert.equal((await call('GET', `students/${id.diya}/awards`, 'reader')).status, 200);
  assert.equal((await call('POST', `students/${id.diya}/awards`, 'reader', { body: award() })).status, 403);
  assert.equal((await call('GET', `students/${id.diya}/awards`, 'nobody')).status, 403);
  assert.equal((await call('GET', `students/${id.diya}/awards`, null)).status, 401);
});

test('a certificate is attached, served back with its type, replaced, and removed with its award', async () => {
  const made = await call('POST', `students/${id.asha}/awards`, 'principal', { body: award() });
  const refused = await call('POST', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal', {
    form: certificateForm(Buffer.from('<svg/>'), 'image/svg+xml', 'x.svg'),
  });
  assert.equal(refused.status, 415, refused.text);
  assert.equal((await call('GET', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal')).status, 404);

  const pdf = Buffer.from('%PDF-1.4 the certificate');
  const attached = await call('POST', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal', {
    form: certificateForm(pdf),
  });
  assert.equal(attached.status, 200, attached.text);
  assert.deepEqual(attached.body.certificate, { name: 'quiz.pdf', contentType: 'application/pdf', bytes: pdf.length });

  const served = await call('GET', `students/${id.asha}/awards/${made.body.id}/certificate`, 'reader');
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(served.bytes, pdf);

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const replaced = await call('POST', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal', {
    form: certificateForm(png, 'image/png', 'scan.png'),
  });
  assert.equal(replaced.status, 200, replaced.text);
  assert.equal(replaced.body.certificate.contentType, 'image/png');
  assert.deepEqual((await call('GET', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal')).bytes, png);

  const trail = await auditsOf(made.body.id);
  assert.deepEqual(
    trail.map((a) => a.action),
    ['student.award_added', 'student.award_certificate_added', 'student.award_certificate_replaced'],
  );

  const key = (await q('SELECT certificate_key FROM student_award WHERE id = $1', [made.body.id])).certificate_key;
  assert.ok(key.startsWith(`${id.tenant}/`));
  assert.equal((await call('DELETE', `students/${id.asha}/awards/${made.body.id}`, 'principal')).status, 200);
  assert.equal((await call('GET', `students/${id.asha}/awards/${made.body.id}/certificate`, 'principal')).status, 404);
  // The file went with it.
  await assert.rejects(stat(join(storageDir, key)));
});

test('a pupil with an award is not deleted as a mistaken entry', async () => {
  const response = await fetch(`${base}/v1/students/${id.diya}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token.principal}`, 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'entered twice' }),
  });
  const body = await response.json();
  assert.equal(response.status, 409, JSON.stringify(body));
  assert.ok(body.history.some((h) => h.kind === 'awards'));
});

test('another school reads none of these awards, through the routes or the database', async () => {
  const listed = await call('GET', `students/${id.asha}/awards`, 'rival');
  assert.equal(listed.status, 403, listed.text);
  const written = await call('POST', `students/${id.asha}/awards`, 'rival', { body: award() });
  assert.equal(written.status, 403, written.text);

  const ours = await call('GET', `students/${id.rival.pupil}/awards`, 'rival');
  assert.equal(ours.status, 200, ours.text);
  assert.deepEqual(ours.body.items, []);

  // The app role, as the rival school: zero rows, not another school's awards.
  assert.ok((await q('SELECT count(*)::int AS n FROM student_award WHERE tenant_id = $1', [id.tenant])).n > 0);
  await appDb.query('BEGIN');
  try {
    await appDb.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const seen = await appDb.query('SELECT id FROM student_award');
    assert.equal(seen.rowCount, 0);
    // And it cannot write one into the school it is not.
    await assert.rejects(
      appDb.query(
        `INSERT INTO student_award (tenant_id, branch_id, student_id, title, category, level, awarded_on, created_by_label)
         VALUES ($1, $2, $3, 'x', 'other', 'school', '2026-01-01', 'rival')`,
        [id.tenant, id.branch, id.asha],
      ),
    );
  } finally {
    await appDb.query('ROLLBACK');
  }
});
