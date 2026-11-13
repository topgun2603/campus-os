import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * DELETE /v1/students/:id, over HTTP, against the real application (S4-API-83).
 *
 * A student entered by mistake can be removed with a reason; one with any
 * history is refused with 409 and told to withdraw instead. Nothing is half
 * deleted, and another school's student is not reachable.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_students_del_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let school;
let rival;
let storageDir;
const saved = {};
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  storageDir = await mkdtemp(join(tmpdir(), 'campus-os-students-del-'));
  for (const name of ['DATABASE_URL', 'NODE_ENV', 'STORAGE_DIR', 'UPLOADS_BUCKET']) {
    saved[name] = process.env[name];
  }
  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.STORAGE_DIR = storageDir;
  delete process.env.UPLOADS_BUCKET;

  school = await buildSchool('del-school', 'delete.example');
  rival = await buildSchool('del-rival', 'rival.example');
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await signIn('del-school', 'principal@delete.example');
  token.reader = await signIn('del-school', 'reader@delete.example');
  token.rival = await signIn('del-rival', 'principal@rival.example');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  if (storageDir) await rm(storageDir, { recursive: true, force: true });
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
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

/** Runs as the owner but inside one school, which is how row level security sees it. */
async function inSchool(s, sql, params = []) {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.tenant_id', $1, true)", [s.tenantId]);
    const result = await owner.query(sql, params);
    await owner.query('COMMIT');
    return result;
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}

async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const c = await owner.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id",
    [tenantId, branchId],
  );
  const classId = c.rows[0].id;
  const sec = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [tenantId, classId],
  );
  const sectionId = sec.rows[0].id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (name, email) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const principal = await user('principal', `principal@${domain}`);
  const guardianUser = await user('guardian', `guardian@${domain}`);

  const role = async (key, level) => {
    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', $3)",
      [tenantId, r.rows[0].id, level],
    );
    return r.rows[0].id;
  };
  const principalRole = await role('principal', 'W');
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    principal,
    principalRole,
  ]);
  if (slug === 'del-school') {
    const reader = await user('reader', `reader@${domain}`);
    const readerRole = await role('reader', 'R');
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
      tenantId,
      reader,
      readerRole,
    ]);
  }

  const student = async (name, admissionNo) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, name, sectionId],
    );
    return rows[0].id;
  };
  const s = { tenantId, branchId, classId, sectionId, guardianUser };
  s.students = {
    mistake: await student('Entered Twice', 'DEL-0001'),
    attended: await student('Has Attendance', 'DEL-0002'),
    billed: await student('Has Invoice', 'DEL-0003'),
    marked: await student('Has Marks', 'DEL-0004'),
    required: await student('Needs A Reason', 'DEL-0005'),
    denied: await student('Reader Cannot', 'DEL-0006'),
  };
  // Setup that goes with a mistaken entry.
  await owner.query(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [tenantId, s.students.mistake, guardianUser],
  );
  return s;
}

const remove = (who, id, body = { reason: 'Entered twice by mistake' }) =>
  fetch(`${base}/v1/students/${id}`, {
    method: 'DELETE',
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      'content-type': 'application/json',
    },
    body: body === null ? undefined : JSON.stringify(body),
  });

const exists = async (s, id) =>
  (await inSchool(s, 'SELECT 1 FROM student WHERE id = $1', [id])).rowCount === 1;

// --------------------------------------------------------------------- tests

test('a student entered by mistake is deleted with their setup, and the deletion is audited', async () => {
  const id = school.students.mistake;
  const response = await remove('principal', id, { reason: 'Entered twice by mistake' });
  assert.equal(response.status, 204);

  assert.equal(await exists(school, id), false);
  const guardians = await inSchool(school, 'SELECT 1 FROM student_guardian WHERE student_id = $1', [id]);
  assert.equal(guardians.rowCount, 0, 'the guardian link goes with the student');

  const audit = await inSchool(
    school,
    "SELECT summary, before, after FROM audit_event WHERE action = 'student.deleted' AND entity_id = $1",
    [id],
  );
  assert.equal(audit.rowCount, 1);
  assert.match(audit.rows[0].summary, /Entered Twice \(DEL-0001\): Entered twice by mistake/);
  assert.equal(audit.rows[0].before.admissionNo, 'DEL-0001');
  assert.equal(audit.rows[0].before.fullName, 'Entered Twice');
  assert.equal(audit.rows[0].before.class, 'Grade 8');
  assert.equal(audit.rows[0].before.section, 'A');
  assert.equal(audit.rows[0].after.reason, 'Entered twice by mistake');
});

test('a student with attendance is refused with the count, and nothing is deleted', async () => {
  const id = school.students.attended;
  for (const day of ['2026-09-01', '2026-09-02', '2026-09-03']) {
    await inSchool(
      school,
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'present', 'bus', $5, $6)`,
      [school.tenantId, school.branchId, id, day, `${day}T08:00:00Z`, `del-${day}`],
    );
  }
  await inSchool(
    school,
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Father')",
    [school.tenantId, id, school.guardianUser],
  );

  const response = await remove('principal', id);
  const body = await response.json();
  assert.equal(response.status, 409, JSON.stringify(body));
  assert.equal(body.code, 'student_has_history');
  assert.match(body.message, /withdraw/i);
  assert.deepEqual(body.history, [{ kind: 'attendance marks', count: 3 }]);

  assert.equal(await exists(school, id), true);
  const guardians = await inSchool(school, 'SELECT 1 FROM student_guardian WHERE student_id = $1', [id]);
  assert.equal(guardians.rowCount, 1, 'the setup is untouched when the delete is refused');
  const audit = await inSchool(
    school,
    "SELECT 1 FROM audit_event WHERE action = 'student.deleted' AND entity_id = $1",
    [id],
  );
  assert.equal(audit.rowCount, 0);
});

test('a student with an invoice is refused with the count, and nothing is deleted', async () => {
  const id = school.students.billed;
  await inSchool(
    school,
    `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'INV-DEL-1', '2026-27', 1, current_date, 'issued')`,
    [school.tenantId, school.branchId, id],
  );
  const response = await remove('principal', id);
  const body = await response.json();
  assert.equal(response.status, 409, JSON.stringify(body));
  assert.equal(body.code, 'student_has_history');
  assert.deepEqual(body.history, [{ kind: 'invoices', count: 1 }]);
  assert.equal(await exists(school, id), true);
});

test('a student with exam marks is refused with the count, and nothing is deleted', async () => {
  const id = school.students.marked;
  const q = async (sql, params) => (await inSchool(school, sql, params)).rows[0];
  const subject = await q(
    `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
     VALUES ($1, $2, '2026-27', 'MATH', 'Maths') RETURNING id`,
    [school.tenantId, school.branchId],
  );
  const exam = await q(
    `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
     VALUES ($1, $2, '2026-27', 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
    [school.tenantId, school.classId],
  );
  const paper = await q(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, 10, 60) RETURNING id`,
    [school.tenantId, exam.id, subject.id],
  );
  await inSchool(
    school,
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Solve x + 1 = 2', '1', 10, 'teacher_written')`,
    [school.tenantId, paper.id],
  );
  await inSchool(school, "UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paper.id]);
  const seal = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  await inSchool(
    school,
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'HOD', signed_off_at = now(),
            sealed_until = $2 WHERE id = $1`,
    [paper.id, seal],
  );
  await inSchool(school, 'INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [
    school.tenantId,
    paper.id,
  ]);
  await inSchool(
    school,
    `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, entered_by_label)
     VALUES ($1, $2, $3, $4, $5, 7, 'Teacher')`,
    [school.tenantId, paper.id, exam.id, subject.id, id],
  );

  const response = await remove('principal', id);
  const body = await response.json();
  assert.equal(response.status, 409, JSON.stringify(body));
  assert.equal(body.code, 'student_has_history');
  assert.deepEqual(body.history, [{ kind: 'exam marks', count: 1 }]);
  assert.equal(await exists(school, id), true);
});

test('a reason is required', async () => {
  const id = school.students.required;
  for (const body of [null, {}, { reason: '' }, { reason: 'ab' }, { reason: 'x'.repeat(501) }]) {
    const response = await remove('principal', id, body);
    assert.equal(response.status, 400, `body ${JSON.stringify(body)}`);
  }
  assert.equal(await exists(school, id), true);
});

test('a role with read access only is refused, and nothing is deleted', async () => {
  const id = school.students.denied;
  assert.equal((await remove('reader', id)).status, 403);
  assert.equal((await remove(undefined, id)).status, 401);
  assert.equal(await exists(school, id), true);
});

test("another school's student is refused and left untouched", async () => {
  const theirs = rival.students.mistake;
  // 403, not 404: the route's row reach answers a student at another school and
  // an id that names nobody alike, so the answer cannot be used to ask whether
  // a child exists.
  const response = await remove('principal', theirs);
  assert.equal(response.status, 403);
  assert.equal(await exists(rival, theirs), true);

  // And the rival's own principal can still delete it: the refusal above was about
  // whose it is, not about the student.
  const own = await remove('rival', theirs);
  assert.equal(own.status, 204);

  // A made-up id is the same answer as someone else's.
  assert.equal((await remove('principal', randomUUID())).status, 403);
});
