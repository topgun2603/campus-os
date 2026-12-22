import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Assessment schemes over HTTP (S4-API-107, ADR-0034 point 3).
 *
 * A scheme decides every child's total in a class, so most of what is held
 * here is what it refuses, in a sentence: components without what they need,
 * attendance bands that would pay more for less, a term or subject that is not
 * the class's. And that a preset is offered, not applied: it comes back as a
 * form's worth of components and is saved like any other.
 *
 *   principal   exams A, no narrowing - writes schemes
 *   hod         exams A, {"subject_ids": [Maths]} - reads them
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_schemes_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const PEOPLE = ['principal', 'hod'];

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
  await buildRival();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of PEOPLE) token[who] = await signIn(`${who}@schemes.example`);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'scheme-school', email, password: PASSWORD }),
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
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};
const get = (p, w) => call('GET', p, w);
const post = (p, w, b) => call('POST', p, w, b ?? {});
const put = (p, w, b) => call('PUT', p, w, b);
const del = (p, w) => call('DELETE', p, w);

const save = (components, extra = {}) =>
  put('assessment-schemes', 'principal', { classId: id.grade9, termId: id.term1, components, ...extra });

let presets;

test('presets are offered to anybody who reads exams, as components to save', async () => {
  const { status, body } = await get('assessment-schemes/presets', 'hod');
  assert.equal(status, 200, JSON.stringify(body));
  presets = Object.fromEntries(body.map((p) => [p.key, p]));
  const cbse = presets.cbse_9_10;
  assert.deepEqual(
    cbse.components.map((c) => [c.label, c.maxMarks]),
    [
      ['Term exam', 80],
      ['Periodic tests', 5],
      ['Notebook', 5],
      ['Subject enrichment', 5],
      ['Multiple assessment', 5],
    ],
  );
  assert.ok(presets.attendance_homework.components.some((c) => c.kind === 'attendance'));
  // One for each stage, each out of 100 (S4-API-125).
  assert.deepEqual(Object.keys(presets), ['pre_primary', 'primary_1_5', 'cbse_9_10', 'attendance_homework', 'senior_practical']);
  for (const p of body) {
    assert.equal(p.components.reduce((n, c) => n + c.maxMarks, 0), 100, `${p.key} adds up to 100`);
  }
  assert.ok(!presets.pre_primary.components.some((c) => c.kind === 'exam'), 'pre-primary has no written exam');
  assert.deepEqual(
    presets.senior_practical.components.map((c) => [c.label, c.maxMarks]),
    [['Theory exam', 70], ['Experiments', 15], ['Practical record', 5], ['Project', 5], ['Viva', 5]],
  );
  assert.match(presets.cbse_9_10.name, /also used for 6-8/);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM assessment_scheme WHERE tenant_id = $1', [
    id.tenant,
  ]);
  assert.equal(rows[0].n, 0, 'reading presets writes nothing');
});

test('a scheme is written by someone with exams A across the campus, not a subject HOD', async () => {
  const refused = await put('assessment-schemes', 'hod', {
    classId: id.grade9,
    termId: id.term1,
    components: presets.cbse_9_10.components,
  });
  assert.equal(refused.status, 403, refused.text);
});

test('the CBSE preset saved for Grade 9, Term 1 adds up to 100, in order', async () => {
  const { status, body } = await save(presets.cbse_9_10.components);
  assert.equal(status, 200, JSON.stringify(body));
  id.scheme9 = body.id;
  assert.equal(body.className, 'Grade 9');
  assert.equal(body.termName, 'Term 1');
  assert.equal(body.subjectId, null, 'the class default');
  assert.equal(body.totalMarks, 100);
  assert.deepEqual(body.components.map((c) => c.position), [0, 1, 2, 3, 4]);
  const periodic = body.components[1];
  assert.deepEqual([periodic.examKind, periodic.combine, periodic.bestCount], ['periodic_test', 'best', 2]);
  assert.equal(body.components[2].combine, null, 'a manual component carries no exam settings');
});

test('saving again replaces the components whole, and both saves are audited', async () => {
  const { status, body } = await save(presets.attendance_homework.components);
  assert.equal(status, 200, body && JSON.stringify(body));
  assert.equal(body.id, id.scheme9, 'the same scheme, not a second one');
  assert.deepEqual(body.components.map((c) => c.label), ['Term exam', 'Attendance', 'Homework', 'Activities']);
  const attendance = body.components[1];
  assert.equal(attendance.attendanceRule, 'bands');
  assert.equal(attendance.attendanceBands[0].minPct, 95);
  assert.equal(body.components[2].homeworkRule, 'completion');

  const { rows } = await owner.query(
    `SELECT action FROM audit_event WHERE entity_id = $1 ORDER BY occurred_at`,
    [id.scheme9],
  );
  assert.deepEqual(rows.map((r) => r.action), ['assessment_scheme.created', 'assessment_scheme.changed']);
});

test('components that cannot be computed are refused in a sentence', async () => {
  const cases = [
    [
      [
        { label: 'Notebook', kind: 'manual', maxMarks: 5 },
        { label: 'notebook', kind: 'manual', maxMarks: 5 },
      ],
      /Two components are called notebook/,
    ],
    [[{ label: 'Tests', kind: 'exam', maxMarks: 10 }], /needs the kind of exam/],
    [[{ label: 'Tests', kind: 'exam', maxMarks: 10, examKind: 'unit_test', combine: 'best' }], /say how many/],
    [
      [
        {
          label: 'Attendance',
          kind: 'attendance',
          maxMarks: 5,
          attendanceBands: [
            { minPct: 80, marks: 3 },
            { minPct: 95, marks: 5 },
          ],
        },
      ],
      /highest attendance down/,
    ],
    [
      [
        {
          label: 'Attendance',
          kind: 'attendance',
          maxMarks: 5,
          attendanceBands: [
            { minPct: 95, marks: 4 },
            { minPct: 80, marks: 5 },
          ],
        },
      ],
      /cannot earn more marks than higher/,
    ],
    [
      [{ label: 'Attendance', kind: 'attendance', maxMarks: 5, attendanceBands: [{ minPct: 95, marks: 6 }] }],
      /more than the component's 5/,
    ],
  ];
  for (const [components, message] of cases) {
    const { status, body } = await save(components);
    assert.equal(status, 422, `${JSON.stringify(components)} -> ${JSON.stringify(body)}`);
    assert.match(body.message, message);
  }

  const kept = await get(`assessment-schemes?classId=${id.grade9}&termId=${id.term1}`, 'principal');
  assert.equal(kept.body[0].components.length, 4, 'a refused save leaves the scheme as it was');
});

test('settings of another kind are dropped rather than stored', async () => {
  const { body } = await save([
    { label: 'Exam', kind: 'exam', maxMarks: 90, examKind: 'half_yearly', homeworkRule: 'average' },
    { label: 'Project', kind: 'manual', maxMarks: 10, attendanceRule: 'proportional' },
  ]);
  assert.equal(body.components[0].homeworkRule, null);
  assert.equal(body.components[1].attendanceRule, null);
  assert.equal(body.totalMarks, 100);

  // And the database keeps the rule against a writer that skips the service.
  await assert.rejects(
    owner.query(
      `INSERT INTO assessment_component (tenant_id, scheme_id, position, label, kind, max_marks, homework_rule)
       VALUES ($1, $2, 9, 'Stray', 'manual', 5, 'average')`,
      [id.tenant, id.scheme9],
    ),
    /assessment_component_settings_belong/,
  );
});

test('a subject has its own scheme beside the class default; the term and subject must be the class’s', async () => {
  const science = await save(
    [
      { label: 'Theory', kind: 'exam', maxMarks: 70, examKind: 'half_yearly' },
      { label: 'Practical', kind: 'manual', maxMarks: 30 },
    ],
    { subjectId: id.sci },
  );
  assert.equal(science.status, 200, science.text);
  assert.equal(science.body.subjectName, 'Science');
  assert.notEqual(science.body.id, id.scheme9);

  const notTaken = await save([{ label: 'Exam', kind: 'manual', maxMarks: 100 }], { subjectId: id.music });
  assert.equal(notTaken.status, 422);
  assert.match(notTaken.body.message, /does not take that subject/);

  const oldTerm = await save([{ label: 'Exam', kind: 'manual', maxMarks: 100 }], { termId: id.oldTerm });
  assert.equal(oldTerm.status, 422);
  assert.match(oldTerm.body.message, /No such term for Grade 9 in 2026-27/);

  const list = await get(`assessment-schemes?classId=${id.grade9}`, 'hod');
  assert.deepEqual(list.body.map((s) => s.subjectName), [null, 'Science'], 'the default first');
});

test('a scheme is copied to other classes, replacing theirs', async () => {
  const copied = await post(`assessment-schemes/${id.scheme9}/copy`, 'principal', {
    classIds: [id.grade9, id.grade10],
  });
  assert.equal(copied.status, 200, copied.text);
  assert.deepEqual(copied.body.map((s) => s.className), ['Grade 10'], 'never onto itself');
  assert.deepEqual(copied.body[0].components.map((c) => c.label), ['Exam', 'Project']);

  const onlySelf = await post(`assessment-schemes/${id.scheme9}/copy`, 'principal', { classIds: [id.grade9] });
  assert.equal(onlySelf.status, 422);
});

test('a scheme is removed, and the removal is audited', async () => {
  const list = await get(`assessment-schemes?classId=${id.grade10}`, 'principal');
  const removed = await del(`assessment-schemes/${list.body[0].id}`, 'principal');
  assert.equal(removed.status, 204, removed.text);
  const after = await get(`assessment-schemes?classId=${id.grade10}`, 'principal');
  assert.deepEqual(after.body, []);
  const { rows } = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE action = 'assessment_scheme.deleted'",
  );
  assert.equal(rows[0].n, 1);
});

test('another school’s scheme is neither listed nor there to copy or remove', async () => {
  const { body } = await get('assessment-schemes', 'principal');
  assert.ok(!body.some((s) => s.id === id.rivalScheme));
  assert.equal((await post(`assessment-schemes/${id.rivalScheme}/copy`, 'principal', { classIds: [id.grade9] })).status, 404);
  assert.equal((await del(`assessment-schemes/${id.rivalScheme}`, 'principal')).status, 404);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM assessment_scheme WHERE id = $1', [id.rivalScheme]);
  assert.equal(rows[0].n, 1, 'and it is untouched');
});

// -------------------------------------------------------------- fixtures

async function buildSchool() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('scheme-school', 'Scheme School') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id.tenant])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  id.user = {};
  for (const key of PEOPLE) {
    const user = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@schemes.example`],
    );
    await auth.setPassword(id.tenant, user.id, PASSWORD);
    id.user[key] = user.id;
  }

  const klass = async (name, ordinal) =>
    (
      await q(
        `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.branch, YEAR, name, ordinal],
      )
    ).id;
  id.grade9 = await klass('Grade 9', 9);
  id.grade10 = await klass('Grade 10', 10);

  const subject = async (code, name) =>
    (
      await q(
        `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [id.tenant, id.branch, YEAR, code, name],
      )
    ).id;
  id.maths = await subject('MATH', 'Mathematics');
  id.sci = await subject('SCI', 'Science');
  id.music = await subject('MUS', 'Music');
  for (const cls of [id.grade9, id.grade10]) {
    for (const sub of [id.maths, id.sci]) {
      await owner.query('INSERT INTO class_subject (tenant_id, class_id, subject_id) VALUES ($1, $2, $3)', [
        id.tenant,
        cls,
        sub,
      ]);
    }
  }

  const term = async (year) =>
    (
      await q(
        `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
         VALUES ($1, $2, $3, 'Term 1', 1) RETURNING id`,
        [id.tenant, id.branch, year],
      )
    ).id;
  id.term1 = await term(YEAR);
  id.oldTerm = await term('2025-26');

  const role = async (key) => {
    const r = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [id.tenant, key]);
    await owner.query(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', 'A')",
      [id.tenant, r.id],
    );
    return r.id;
  };
  const grant = (who, roleId, branchId, scope) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)',
      [id.tenant, id.user[who], roleId, branchId, scope],
    );
  await grant('principal', await role('principal'), null, null);
  await grant('hod', await role('hod'), id.branch, { subject_ids: [id.maths] });
}

async function buildRival() {
  const q = async (sql, params) => (await owner.query(sql, params)).rows[0];
  const tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('scheme-rival', 'Rival') RETURNING id")).id;
  const branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [tenant])
  ).id;
  const cls = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Their Grade 9', 9) RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  const term = (
    await q(
      `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Term 1', 1) RETURNING id`,
      [tenant, branch, YEAR],
    )
  ).id;
  id.rivalScheme = (
    await q(
      `INSERT INTO assessment_scheme (tenant_id, branch_id, class_id, term_id, updated_by_label)
       VALUES ($1, $2, $3, $4, 'them') RETURNING id`,
      [tenant, branch, cls, term],
    )
  ).id;
}

test('every new preset saves as it is offered (S4-API-125)', async () => {
  for (const key of ['pre_primary', 'primary_1_5', 'senior_practical']) {
    const { status, body } = await save(presets[key].components);
    assert.equal(status, 200, `${key}: ${JSON.stringify(body)}`);
    assert.equal(body.totalMarks, 100, key);
  }
});
