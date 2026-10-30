import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * POST /v1/roster/import and /v1/roster/staff/import (S4-API-38), over HTTP,
 * against the real application and a real database.
 *
 * The roster of a school on another vendor's ERP, filled from its export and
 * re-imported every term. Most of these tests are about the second run: that
 * it finds the people the first one made, updates them, leaves alone what
 * did not change, and removes nobody.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_roster_import_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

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
  delete process.env.SMS_PROVIDER;

  await buildSchools();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const [who, slug] of [
    ['principal', 'roster-a'],
    ['teacher', 'roster-a'],
    ['hr', 'roster-a'],
    ['viewer', 'roster-a'],
    ['principalB', 'roster-b'],
  ]) {
    token[who] = await signIn(slug, `${who.toLowerCase()}@roster.example`);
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

const post = async (who, path, payload) => {
  const response = await fetch(`${base}/v1/roster/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token[who]}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};
const roster = (who, payload) => post(who, 'import', payload);
const staffImport = (who, rows, dryRun = false) => post(who, 'staff/import', { rows, dryRun });

async function buildSchools() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const school = async (slug) => {
    const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [slug]);
    const b = await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.rows[0].id],
    );
    const c = await owner.query(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [t.rows[0].id, b.rows[0].id],
    );
    return { tenant: t.rows[0].id, branch: b.rows[0].id, class: c.rows[0].id };
  };
  const user = async (tenant, key) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenant, key, `${key.toLowerCase()}@roster.example`],
    );
    await auth.setPassword(tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (tenant, key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenant, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
        [tenant, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const grant = (tenant, userId, roleId, branchId = null, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [tenant, userId, roleId, branchId, scope],
    );
  const section = async (s, name, teacher = null) => {
    const { rows } = await owner.query(
      'INSERT INTO section (tenant_id, class_id, name, class_teacher_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [s.tenant, s.class, name, teacher],
    );
    return rows[0].id;
  };

  const a = await school('roster-a');
  id.a = a;
  id.principal = await user(a.tenant, 'principal');
  id.teacher = await user(a.tenant, 'teacher');
  id.hr = await user(a.tenant, 'hr');
  id.viewer = await user(a.tenant, 'viewer');
  await grant(
    a.tenant,
    id.principal,
    await role(a.tenant, 'principal', [
      ['student_records', 'W'],
      ['staff_hr_payroll', 'W'],
    ]),
  );
  await grant(
    a.tenant,
    id.teacher,
    await role(a.tenant, 'class_teacher', [['student_records', 'W']]),
    a.branch,
    { own_sections: true },
  );
  await grant(a.tenant, id.hr, await role(a.tenant, 'hr', [['staff_hr_payroll', 'W']]));
  await grant(a.tenant, id.viewer, await role(a.tenant, 'viewer', [['student_records', 'R']]));
  await role(a.tenant, 'parent', [['student_records', 'R']]);
  id.sectionA = await section(a, 'A', id.teacher);
  id.sectionB = await section(a, 'B');

  const b = await school('roster-b');
  id.b = b;
  id.principalB = await user(b.tenant, 'principalB');
  await grant(
    b.tenant,
    id.principalB,
    await role(b.tenant, 'principal', [
      ['student_records', 'W'],
      ['staff_hr_payroll', 'W'],
    ]),
  );
  await role(b.tenant, 'parent', [['student_records', 'R']]);
  await section(b, 'A');
  // The other school's child, with an admission number and an id that
  // school A's file will also use.
  await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, external_id)
     VALUES ($1, $2, 'B-ONLY-1', 'Their Child', 'SIS-B-1')`,
    [b.tenant, b.branch],
  );
}

const studentsA = () =>
  owner
    .query(
      `SELECT admission_no, full_name, status, external_id, sec.name AS section
         FROM student s LEFT JOIN section sec ON sec.id = s.section_id
        WHERE s.tenant_id = $1 ORDER BY admission_no`,
      [id.a.tenant],
    )
    .then((r) => r.rows);

const FILE = {
  students: [
    { line: 2, externalId: 'SIS-1', admissionNo: 'ADM-1', fullName: 'Asha Menon', className: 'Grade 8', section: 'A' },
    { line: 3, externalId: 'SIS-2', admissionNo: 'ADM-2', fullName: 'Ravi Menon', className: 'Grade 8', section: 'A' },
    { line: 4, externalId: 'SIS-3', admissionNo: 'ADM-3', fullName: 'Kiran Rao', className: 'Grade 8', section: 'B', dateOfBirth: '2013-04-02' },
  ],
  guardians: [
    { line: 2, externalId: 'G-1', fullName: 'Lakshmi Menon', phone: '98400 11111', relationship: 'Mother', students: ['SIS-1', 'ADM-2'] },
    { line: 3, externalId: 'G-2', fullName: 'Sunil Rao', phone: '+91 98400 22222', relationship: 'Father', students: ['SIS-3'] },
  ],
};

// ------------------------------------------------------------- first import

test('a dry run reports what would happen and writes nothing', async () => {
  const before = await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [id.a.tenant]);
  const { status, body } = await roster('principal', { ...FILE, dryRun: true });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.deepEqual(body.students, { added: 3, changed: 0, unchanged: 0 });
  assert.deepEqual(body.guardians, { added: 2, changed: 0, unchanged: 0 });
  assert.deepEqual(body.problems, []);
  assert.deepEqual(await studentsA(), []);
  const after = await owner.query('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [id.a.tenant]);
  assert.equal(after.rows[0].n, before.rows[0].n, 'a dry run leaves no audit behind either');
});

test('the first import adds students, guardian logins and their links, each audited', async () => {
  const { status, body } = await roster('principal', FILE);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.committed, true);
  assert.deepEqual(body.students, { added: 3, changed: 0, unchanged: 0 });
  assert.deepEqual(body.guardians, { added: 2, changed: 0, unchanged: 0 });

  assert.deepEqual(
    (await studentsA()).map((s) => [s.admission_no, s.external_id, s.section]),
    [
      ['ADM-1', 'SIS-1', 'A'],
      ['ADM-2', 'SIS-2', 'A'],
      ['ADM-3', 'SIS-3', 'B'],
    ],
  );

  const { rows: links } = await owner.query(
    `SELECT u.phone, u.full_name, s.admission_no, g.relationship, x.external_id,
            EXISTS (SELECT 1 FROM role_grant rg JOIN role r ON r.id = rg.role_id
                     WHERE rg.user_id = u.id AND r.key = 'parent'
                       AND rg.scope = '{"own_children": true}'::jsonb) AS parent_grant
       FROM student_guardian g
       JOIN app_user u ON u.id = g.user_id
       JOIN student s ON s.id = g.student_id
       LEFT JOIN guardian_external_id x ON x.user_id = u.id
      WHERE g.tenant_id = $1 ORDER BY s.admission_no`,
    [id.a.tenant],
  );
  assert.deepEqual(
    links.map((l) => [l.phone, l.admission_no, l.relationship, l.external_id, l.parent_grant]),
    [
      ['+919840011111', 'ADM-1', 'Mother', 'G-1', true],
      ['+919840011111', 'ADM-2', 'Mother', 'G-1', true],
      ['+919840022222', 'ADM-3', 'Father', 'G-2', true],
    ],
  );

  const { rows: audits } = await owner.query(
    `SELECT action, count(*)::int AS n FROM audit_event
      WHERE tenant_id = $1 AND action IN ('student.created', 'student_guardian.linked',
                                          'guardian.external_id_set', 'roster.imported')
      GROUP BY action ORDER BY action`,
    [id.a.tenant],
  );
  assert.deepEqual(
    Object.fromEntries(audits.map((r) => [r.action, r.n])),
    {
      'guardian.external_id_set': 2,
      'roster.imported': 1,
      'student.created': 3,
      'student_guardian.linked': 3,
    },
  );
});

// --------------------------------------------------------------- re-import

test('the same file again adds nobody and changes nobody', async () => {
  const { status, body } = await roster('principal', FILE);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.students, { added: 0, changed: 0, unchanged: 3 });
  assert.deepEqual(body.guardians, { added: 0, changed: 0, unchanged: 2 });
  assert.equal((await studentsA()).length, 3);
  const users = await owner.query(
    'SELECT count(*)::int AS n FROM app_user WHERE tenant_id = $1 AND phone IS NOT NULL',
    [id.a.tenant],
  );
  assert.equal(users.rows[0].n, 2);
});

test('a re-import updates by external id, marks a leaver, and deletes nobody missing from it', async () => {
  const { status, body } = await roster('principal', {
    students: [
      // Renumbered and renamed in the other system: the same child, by id.
      { line: 2, externalId: 'SIS-1', admissionNo: 'ADM-1A', fullName: 'Asha M. Menon' },
      // Left the school.
      { line: 3, externalId: 'SIS-3', admissionNo: 'ADM-3', fullName: 'Kiran Rao', status: 'withdrawn' },
      // SIS-2 is not on this file at all.
    ],
    guardians: [
      // A new number for the same guardian, by id.
      { line: 2, externalId: 'G-2', fullName: 'Sunil Rao', phone: '98400 33333', relationship: 'Father', students: ['SIS-3'] },
    ],
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.students, { added: 0, changed: 2, unchanged: 0 });
  assert.deepEqual(body.guardians, { added: 0, changed: 1, unchanged: 0 });

  const rows = await studentsA();
  assert.deepEqual(
    rows.map((s) => [s.admission_no, s.full_name, s.status, s.section]),
    [
      ['ADM-1A', 'Asha M. Menon', 'enrolled', 'A'],
      ['ADM-2', 'Ravi Menon', 'enrolled', 'A'],
      ['ADM-3', 'Kiran Rao', 'withdrawn', 'B'],
    ],
    'the child missing from the file is still on the roll, and nobody moved section',
  );

  const { rows: phones } = await owner.query(
    `SELECT u.phone FROM guardian_external_id x JOIN app_user u ON u.id = x.user_id
      WHERE x.tenant_id = $1 AND x.external_id = 'G-2'`,
    [id.a.tenant],
  );
  assert.equal(phones[0].phone, '+919840033333');

  const { rows: trail } = await owner.query(
    `SELECT action, before, after FROM audit_event
      WHERE tenant_id = $1 AND action IN ('student.amended', 'student.status_changed', 'app_user.phone_set')`,
    [id.a.tenant],
  );
  assert.deepEqual(
    trail.map((t) => t.action).sort(),
    ['app_user.phone_set', 'student.amended', 'student.status_changed'],
  );
  const amended = trail.find((t) => t.action === 'student.amended');
  assert.deepEqual(amended.before, { admission_no: 'ADM-1', full_name: 'Asha Menon' });
  assert.equal(amended.after.full_name, 'Asha M. Menon');
});

test('a child imported without an id gets one attached by admission number, not a twin', async () => {
  await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-9', 'Noor Khan')`,
    [id.a.tenant, id.a.branch],
  );
  const { body } = await roster('principal', {
    students: [{ line: 2, externalId: 'SIS-9', admissionNo: 'ADM-9', fullName: 'Noor Khan' }],
  });
  assert.deepEqual(body.students, { added: 0, changed: 1, unchanged: 0 });
  const { rows } = await owner.query(
    "SELECT external_id FROM student WHERE tenant_id = $1 AND admission_no = 'ADM-9'",
    [id.a.tenant],
  );
  assert.deepEqual(rows, [{ external_id: 'SIS-9' }]);
});

// ------------------------------------------------------------ failure path

test('one bad row anywhere rolls back the whole file and every problem is named by sheet and line', async () => {
  const before = await studentsA();
  const { status, body } = await roster('principal', {
    students: [
      { line: 2, externalId: 'SIS-20', admissionNo: 'ADM-20', fullName: 'Fine Child', className: 'Grade 8', section: 'A' },
      { line: 3, externalId: 'SIS-21', admissionNo: 'ADM-21', fullName: 'Lost Child', className: 'Grade 13' },
      { line: 4, externalId: 'SIS-20', admissionNo: 'ADM-22', fullName: 'Twin Id' },
      { line: 5, admissionNo: 'ADM-23', fullName: 'Bad Date', dateOfBirth: '06/07/2014' },
    ],
    guardians: [
      { line: 2, fullName: 'Nobody’s Parent', phone: '98400 44444', students: ['SIS-404'] },
      { line: 3, fullName: 'Bad Phone', phone: 'call office', students: ['SIS-20'] },
    ],
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.deepEqual(body.students, { added: 0, changed: 0, unchanged: 0 });
  assert.deepEqual(
    body.problems.map((p) => [p.sheet, p.line]),
    [
      ['students', 3],
      ['students', 4],
      ['students', 5],
      ['guardians', 2],
      ['guardians', 3],
    ],
  );
  assert.match(body.problems[0].message, /no class called "Grade 13"/);
  assert.match(body.problems[1].message, /same id is on line 2/);
  assert.match(body.problems[3].message, /no student "SIS-404"/);
  assert.deepEqual(await studentsA(), before, 'the good row on line 2 was rolled back with the rest');
  const parent = await owner.query("SELECT 1 FROM app_user WHERE phone = '+919840044444'");
  assert.equal(parent.rowCount, 0);
});

test('an admission number that belongs to a different id is refused rather than merged', async () => {
  const { body } = await roster('principal', {
    students: [{ line: 2, externalId: 'SIS-OTHER', admissionNo: 'ADM-2', fullName: 'Ravi Menon' }],
  });
  assert.equal(body.committed, false);
  assert.match(body.problems[0].message, /already a student whose id in the other system is SIS-2/);
});

test('an import does not move a child to another campus', async () => {
  const { rows } = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'EAST', 'East') RETURNING id",
    [id.a.tenant],
  );
  await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, '2026-27', 'Grade 9', 9)`,
    [id.a.tenant, rows[0].id],
  );
  const cls = await owner.query("SELECT id FROM class WHERE tenant_id = $1 AND name = 'Grade 9'", [id.a.tenant]);
  await owner.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A')", [
    id.a.tenant,
    cls.rows[0].id,
  ]);
  try {
    const { body } = await roster('principal', {
      students: [{ line: 2, externalId: 'SIS-2', admissionNo: 'ADM-2', fullName: 'Ravi Menon', className: 'Grade 9', section: 'A' }],
    });
    assert.equal(body.committed, false);
    assert.match(body.problems[0].message, /another campus/);
  } finally {
    await owner.query("DELETE FROM section WHERE class_id = $1", [cls.rows[0].id]);
    await owner.query('DELETE FROM class WHERE id = $1', [cls.rows[0].id]);
    await owner.query('DELETE FROM branch WHERE id = $1', [rows[0].id]);
  }
});

// -------------------------------------------------------------------- reach

test('a section-scoped writer cannot update or link a child outside their sections', async () => {
  const { status, body } = await roster('teacher', {
    students: [{ line: 2, externalId: 'SIS-3', admissionNo: 'ADM-3', fullName: 'Renamed By Teacher' }],
    guardians: [{ line: 2, fullName: 'Someone', phone: '98400 55555', students: ['SIS-3'] }],
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.match(body.problems[0].message, /may not change/);
  assert.match(body.problems[1].message, /may not change/);
  const { rows } = await owner.query("SELECT full_name FROM student WHERE tenant_id = $1 AND external_id = 'SIS-3'", [id.a.tenant]);
  assert.equal(rows[0].full_name, 'Kiran Rao');
});

test('a reader cannot import, and an HR clerk cannot import students', async () => {
  assert.equal((await roster('viewer', FILE)).status, 403);
  assert.equal((await roster('hr', FILE)).status, 403);
});

// ------------------------------------------------------------ cross-tenant

test("another school's import cannot see, match or link this school's people", async () => {
  const { status, body } = await roster('principalB', {
    students: [
      // The same id and admission number school A uses: a new child at B.
      { line: 2, externalId: 'SIS-1', admissionNo: 'ADM-2', fullName: 'B’s Own Child' },
    ],
    guardians: [
      // School A's guardian id and child: unknown here.
      { line: 2, externalId: 'G-1', fullName: 'Lakshmi Menon', phone: '98400 11111', students: ['SIS-2'] },
    ],
  });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.committed, false);
  assert.deepEqual(body.problems.map((p) => [p.sheet, p.line]), [['guardians', 2]]);
  assert.match(body.problems[0].message, /no student "SIS-2"/);

  // Without the guardian line it goes through, as an addition at B only.
  const ok = await roster('principalB', {
    students: [{ line: 2, externalId: 'SIS-1', admissionNo: 'ADM-2', fullName: 'B’s Own Child' }],
  });
  assert.deepEqual(ok.body.students, { added: 1, changed: 0, unchanged: 0 });
  const a = await owner.query(
    "SELECT full_name FROM student WHERE tenant_id = $1 AND external_id = 'SIS-1'",
    [id.a.tenant],
  );
  assert.equal(a.rows[0].full_name, 'Asha M. Menon', "school A's child is untouched");
});

test('the guardian ids are invisible to another school by row level security', async () => {
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.b.tenant]);
    const { rows } = await client.query('SELECT external_id FROM guardian_external_id');
    assert.deepEqual(rows, []);
    const s = await client.query("SELECT 1 FROM student WHERE external_id = 'SIS-2'");
    assert.equal(s.rowCount, 0);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

// -------------------------------------------------------------------- staff

const STAFF = [
  { line: 2, externalId: 'HR-1', employeeNo: 'EMP-1', fullName: 'Murugan S', role: 'Driver', category: 'transport', phone: '98400 66666', joinedOn: '2022-06-01' },
  { line: 3, externalId: 'HR-2', employeeNo: 'EMP-2', fullName: 'Selvi K', role: 'Attendant', joinedOn: '2023-01-10' },
];

test('staff import adds people and gives a phone a login, and the second run changes nothing', async () => {
  const first = await staffImport('hr', STAFF);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.staff, { added: 2, changed: 0, unchanged: 0 });
  assert.equal(first.body.committed, true);

  const { rows } = await owner.query(
    `SELECT s.employee_no, s.designation, s.external_id, u.phone, u.status
       FROM staff s LEFT JOIN app_user u ON u.id = s.user_id
      WHERE s.tenant_id = $1 ORDER BY s.employee_no`,
    [id.a.tenant],
  );
  assert.deepEqual(
    rows.map((r) => [r.employee_no, r.designation, r.external_id, r.phone]),
    [
      ['EMP-1', 'Driver', 'HR-1', '+919840066666'],
      ['EMP-2', 'Attendant', 'HR-2', null],
    ],
  );
  const grants = await owner.query(
    `SELECT count(*)::int AS n FROM role_grant g JOIN staff s ON s.user_id = g.user_id
      WHERE s.tenant_id = $1 AND s.employee_no = 'EMP-1'`,
    [id.a.tenant],
  );
  assert.equal(grants.rows[0].n, 0, 'the role column grants no app role');

  const again = await staffImport('hr', STAFF);
  assert.deepEqual(again.body.staff, { added: 0, changed: 0, unchanged: 2 });
});

test('a leaver is marked by status, and nobody missing from the file is removed', async () => {
  const { body } = await staffImport('hr', [
    { line: 2, externalId: 'HR-2', employeeNo: 'EMP-2', fullName: 'Selvi K', status: 'left', leftOn: '2026-10-31' },
  ]);
  assert.deepEqual(body.staff, { added: 0, changed: 1, unchanged: 0 });
  const { rows } = await owner.query(
    `SELECT employee_no, status, left_on::text FROM staff WHERE tenant_id = $1 ORDER BY employee_no`,
    [id.a.tenant],
  );
  assert.deepEqual(rows, [
    { employee_no: 'EMP-1', status: 'active', left_on: null },
    { employee_no: 'EMP-2', status: 'left', left_on: '2026-10-31' },
  ]);
  const audit = await owner.query(
    "SELECT 1 FROM audit_event WHERE tenant_id = $1 AND action = 'staff.status_changed'",
    [id.a.tenant],
  );
  assert.equal(audit.rowCount, 1);
});

test('a staff file with a problem writes nothing, and says which line', async () => {
  const { body } = await staffImport('hr', [
    { line: 2, externalId: 'HR-3', employeeNo: 'EMP-3', fullName: 'Fine', joinedOn: '2024-01-01' },
    { line: 3, externalId: 'HR-4', employeeNo: 'EMP-4', fullName: 'No Start Date' },
    { line: 4, externalId: 'HR-5', employeeNo: 'EMP-5', fullName: 'Bad Phone', phone: '123', joinedOn: '2024-01-01' },
    { line: 5, externalId: 'HR-6', employeeNo: 'EMP-6', fullName: 'Nowhere', campus: 'Mars', joinedOn: '2024-01-01' },
  ]);
  assert.equal(body.committed, false);
  assert.deepEqual(body.problems.map((p) => p.line), [3, 4, 5]);
  assert.match(body.problems[0].message, /date they joined/);
  const { rows } = await owner.query("SELECT 1 FROM staff WHERE tenant_id = $1 AND employee_no = 'EMP-3'", [id.a.tenant]);
  assert.equal(rows.length, 0);
});

test('the staff import is HR’s: a student-records writer is refused', async () => {
  assert.equal((await staffImport('teacher', STAFF)).status, 403);
  assert.equal((await staffImport('viewer', STAFF)).status, 403);
});

test("another school's staff import reaches none of this school's register", async () => {
  const { body } = await staffImport('principalB', [
    { line: 2, externalId: 'HR-1', employeeNo: 'EMP-1', fullName: 'B Driver', joinedOn: '2024-01-01' },
  ]);
  assert.deepEqual(body.staff, { added: 1, changed: 0, unchanged: 0 });
  const { rows } = await owner.query(
    "SELECT full_name FROM staff WHERE tenant_id = $1 AND external_id = 'HR-1'",
    [id.a.tenant],
  );
  assert.equal(rows[0].full_name, 'Murugan S');
});
