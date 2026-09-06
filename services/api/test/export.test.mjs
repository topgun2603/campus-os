import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * GET /v1/export.
 *
 * "A school must be able to take everything it has, at any time, without
 * asking." Two things have to be true of that file and they pull against each
 * other: everything the school owns is in it, and nothing that would let
 * somebody sign in as one of their staff is.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_export_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  fixture = await buildSchools();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await signIn('principal@keep.example', 'keep-school');
  token.teacher = await signIn('teacher@keep.example', 'keep-school');
  token.other = await signIn('principal@other.example', 'other-school');
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email, slug) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const download = async (who) => {
  const response = await fetch(`${base}/v1/export`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text };
};

const lines = (text) =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

async function buildSchools() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const school = async (slug, domain) => {
    const t = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id',
      [slug],
    );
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
    const sec = await owner.query(
      "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
      [tenantId, c.rows[0].id],
    );

    const user = async (key, level) => {
      const { rows } = await owner.query(
        'INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, $4) RETURNING id',
        [tenantId, key, `${key}@${domain}`, 'active'],
      );
      await auth.setPassword(tenantId, rows[0].id, PASSWORD);

      const role = await owner.query(
        'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
        [tenantId, `${key}_role`],
      );
      await owner.query(
        "INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, 'roles_audit', $3, NULL)",
        [tenantId, role.rows[0].id, level],
      );
      await owner.query(
        'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
        [tenantId, rows[0].id, role.rows[0].id],
      );
      return rows[0].id;
    };

    // Approval level is what the export requires; a teacher who may read the
    // trail may not take the school away in a file.
    const principal = await user('principal', 'A');
    const teacher = await user('teacher', 'R');

    let n = 0;
    const students = [];
    for (const name of ['Asha Menon', 'Rohan Iyer', 'Diya Nair']) {
      n += 1;
      const { rows } = await owner.query(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, medical_notes)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, branchId, `${slug}-ADM-${n}`, name, sec.rows[0].id, 'Asthma'],
      );
      students.push(rows[0].id);
    }

    for (const studentId of students) {
      await owner.query(
        `INSERT INTO attendance_mark
           (tenant_id, branch_id, student_id, attendance_date, state, source, marked_by_user_id,
            client_ts, idempotency_key)
         VALUES ($1, $2, $3, '2026-09-07', 'present', 'teacher', $4, '2026-09-07T09:00:00Z', $5)`,
        [tenantId, branchId, studentId, principal, `${studentId}-key`],
      );
    }

    return { tenantId, branchId, principal, teacher, students };
  };

  return {
    keep: await school('keep-school', 'keep.example'),
    other: await school('other-school', 'other.example'),
  };
}

// -------------------------------------------------------------- everything

test('the export contains the school’s records', async () => {
  const { status, text } = await download('principal');
  assert.equal(status, 200);

  const tables = new Set(lines(text).slice(1).map((l) => l.table));
  for (const expected of ['tenant', 'branch', 'app_user', 'class', 'section', 'student', 'attendance_mark']) {
    assert.ok(tables.has(expected), `${expected} is missing from the export`);
  }
});

test('the first line says what the file is', async () => {
  // A file whose first line names itself can be read months later by somebody
  // who was not here when it was made.
  const { text } = await download('principal');
  const manifest = lines(text)[0];
  assert.equal(manifest.kind, 'ai-school.export');
  assert.equal(manifest.version, 1);
  assert.match(manifest.takenAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(manifest.tables.includes('student'));
});

test('the manifest says what was left out and why', async () => {
  // Somebody comparing this against their old system needs to know the gap is
  // deliberate rather than a failed export.
  const { text } = await download('principal');
  const manifest = lines(text)[0];
  assert.deepEqual(manifest.omitted.tables.sort(), ['auth_session', 'otp_challenge', 'user_credential']);
  assert.match(manifest.omitted.why, /verify a person/);
});

test('every student is in it, including the gated fields', async () => {
  // It is the school's own record of their own children. The field mask is
  // about who inside the school may read a note, not about whether the school
  // owns it.
  const { text } = await download('principal');
  const students = lines(text).filter((l) => l.table === 'student');
  assert.equal(students.length, 3);
  assert.ok(students.some((s) => s.row.medical_notes === 'Asthma'));
});

// ------------------------------------------------------------- and nothing

test('no password hash leaves the building', async () => {
  // The single most important assertion in this file. A copy of the
  // credentials in a downloads folder is a worse breach than anything else in
  // the export, and is of no use to a school moving to another system.
  const { text } = await download('principal');
  // Not a raw string search: the manifest names the omitted column on purpose,
  // and a test that failed on that would be a test against saying so.
  const rows = lines(text).slice(1);
  assert.ok(!JSON.stringify(rows).includes('password_hash'), 'a password hash column was exported');
  assert.ok(!/scrypt|\$argon|pbkdf2/i.test(text), 'something that looks like a hash was exported');

  const users = rows.filter((l) => l.table === 'app_user');
  assert.ok(users.length > 0);
  for (const user of users) {
    assert.ok(!('password_hash' in user.row));
  }
});

test('sessions and one-time codes are not in it at all', async () => {
  const { text } = await download('principal');
  const tables = new Set(lines(text).slice(1).map((l) => l.table));
  for (const secret of ['user_credential', 'auth_session', 'otp_challenge']) {
    assert.ok(!tables.has(secret), `${secret} was exported`);
  }
});

test('another school is not in the file', async () => {
  // Row level security does this, and this is the test that says so out loud:
  // an export is the one request that reads every table at once, so it is
  // where a missing policy would show up as somebody else's children.
  const { text } = await download('principal');
  assert.ok(!text.includes('other-school'), "another school's rows are in the export");
  assert.ok(!text.includes('other-ADM-1'));

  const tenants = lines(text).filter((l) => l.table === 'tenant');
  assert.equal(tenants.length, 1);
  assert.equal(tenants[0].row.id, fixture.keep.tenantId);
});

// ----------------------------------------------------------------- the door

test('taking the school away needs approval-level access, not read', async () => {
  // A teacher who may read the audit trail may not take the school away in a
  // file.
  const { status } = await download('teacher');
  assert.equal(status, 403);
});

test('an unauthenticated download is refused', async () => {
  const { status } = await download(null);
  assert.equal(status, 401);
});

test('the export is itself recorded, before a byte is written', async () => {
  // The event somebody asks about six months later. Written first and in its
  // own transaction, so an export that was interrupted - or whose connection
  // was cut on purpose - is still on the record.
  const before = await exports_();
  await download('principal');
  const after = await exports_();
  assert.equal(after.length, before.length + 1);
  assert.match(after.at(-1).summary, /Full export started by/);
});

async function exports_() {
  const { rows } = await owner.query(
    "SELECT summary FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.exported' ORDER BY occurred_at",
    [fixture.keep.tenantId],
  );
  return rows;
}

// -------------------------------------------------------------- the download

test('it arrives as a file, not as a page', async () => {
  const { headers } = await download('principal');
  assert.match(headers.get('content-type') ?? '', /application\/x-ndjson/);
  assert.match(headers.get('content-disposition') ?? '', /attachment; filename="ai-school-export-/);
  // Never cached: it is the whole school.
  assert.match(headers.get('cache-control') ?? '', /no-store/);
});

test('every line is a complete JSON object', async () => {
  // Newline-delimited so it can be read a line at a time by whatever the
  // school is moving to, and so a partial download is still partly readable.
  const { text } = await download('principal');
  for (const line of text.split('\n').filter(Boolean)) {
    assert.doesNotThrow(() => JSON.parse(line), `not valid JSON: ${line.slice(0, 80)}`);
  }
});
