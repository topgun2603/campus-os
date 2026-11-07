import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The grading scale: S3-API-06.
 *
 * A school writes its scale - cloned from the CBSE preset, or its own - and a
 * result carries the grade from the scale that was in force when its marks
 * were published. Revising the scale later writes a new revision; what was
 * published keeps the old one. Grading a published result on the new one is
 * a reopen with a reason, and nothing else.
 *
 * The cast:
 *   principal  exams A, no branch, no narrowing - the whole school
 *   campus     exams A, one campus, no narrowing - not the whole school
 *   hod        exams A, {"subject_ids": [Maths]}
 *   teacher    exams W, own_sections
 *   parent     exams R, own_children - the mother of the child who scored 91
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_grading_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'campus', 'hod', 'teacher', 'parent'];
const YEAR = '2026-27';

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

  for (const who of PEOPLE) token[who] = await signIn(`${who}@grading.example`);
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
    body: JSON.stringify({ tenantSlug: 'grade-school', email, password: PASSWORD }),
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

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('grade-school', 'Greenwood') RETURNING id")).id;
  id.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Anna Nagar') RETURNING id", [
      id.tenant,
    ])
  ).id;

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  id.user = {};
  for (const key of PEOPLE) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [id.tenant, `${key} person`, `${key}@grading.example`],
    );
    await auth.setPassword(id.tenant, userId, PASSWORD);
    id.user[key] = userId;
  }

  id.class = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, $3, 'Grade 9', 9) RETURNING id`,
      [id.tenant, id.branch, YEAR],
    )
  ).id;
  id.section = (
    await q("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [
      id.tenant,
      id.class,
    ])
  ).id;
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

  // One child per boundary worth asking about.
  id.kid = {};
  for (const [key, no] of [
    ['p100', 1],
    ['p91', 2],
    ['p9099', 3],
    ['p33', 4],
    ['p3299', 5],
    ['p0', 6],
    ['absent', 7],
  ]) {
    id.kid[key] = (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
         VALUES ($1, $2, $3, $4, $5, 'enrolled') RETURNING id`,
        [id.tenant, id.branch, `ADM-${no}`, `Child ${key}`, id.section],
      )
    ).id;
  }
  await q(
    "INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'Mother')",
    [id.tenant, id.kid.p91, id.user.parent],
  );

  const role = async (key, level) => {
    const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
      id.tenant,
      key,
    ]);
    await q(
      "INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'exams_grading', $3)",
      [id.tenant, roleId, level],
    );
    return roleId;
  };
  const roles = {
    principal: await role('principal', 'A'),
    hod: await role('hod', 'A'),
    teacher: await role('class_teacher', 'W'),
    parent: await role('parent', 'R'),
  };
  const grant = (who, roleId, branchId, scope) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null, null);
  await grant('campus', roles.principal, id.branch, null);
  await grant('hod', roles.hod, id.branch, { subject_ids: [id.maths] });
  await grant('teacher', roles.teacher, id.branch, { own_sections: true });
  await grant('parent', roles.parent, null, { own_children: true });

  id.exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, $3, 'Term 1', '2026-09-18', '2026-09-26') RETURNING id`,
      [id.tenant, id.class, YEAR],
    )
  ).id;
}

/** A paper an HOD has sealed and marks being entered on it, written as the owner. */
async function sealedPaperWithMarks(subjectId, total, marks) {
  const paper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
       VALUES ($1, $2, $3, $4, 60) RETURNING id`,
      [id.tenant, id.exam, subjectId, total],
    )
  ).id;
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Q', 'A', $3, 'teacher_written')`,
    [id.tenant, paper, total],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paper]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'hod person', signed_off_at = now(),
            sealed_until = current_date + 30 WHERE id = $1`,
    [paper],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [id.tenant, paper]);
  for (const [kid, mark] of Object.entries(marks)) {
    await q(
      `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, absent, entered_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'teacher person')`,
      [id.tenant, paper, id.exam, subjectId, id.kid[kid], mark, mark === null],
    );
  }
  return paper;
}

/** Submit, sign off and publish through the API, as the principal. */
async function publish(paper) {
  for (const step of ['submit', 'sign-off', 'publish']) {
    const r = await post(`exams/papers/${paper}/marks/${step}`, 'principal');
    assert.equal(r.status, 200, `${step}: ${r.text}`);
  }
}

async function buildRival() {
  id.rivalTenant = (await q("INSERT INTO tenant (slug, name) VALUES ('grade-rival', 'Rival') RETURNING id")).id;
  id.rivalScale = (
    await q(
      `INSERT INTO grading_scale (tenant_id, name, academic_year, bands, created_by_label)
       VALUES ($1, 'Rival scale', $2, $3, 'Rival')
       RETURNING id`,
      [
        id.rivalTenant,
        YEAR,
        JSON.stringify([
          { label: 'P', minPct: 40, maxPct: 100, passes: true },
          { label: 'F', minPct: 0, maxPct: 40, passes: false },
        ]),
      ],
    )
  ).id;
}

const auditRows = async (action) =>
  (
    await owner.query(
      `SELECT action, entity_id, reason, summary, before, after, actor_label
         FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at`,
      [id.tenant, action],
    )
  ).rows;

const resultFor = async (kid, subjectId = id.maths) => {
  const r = await get(`exams/results?studentId=${id.kid[kid]}`, 'principal');
  assert.equal(r.status, 200, r.text);
  return r.body.find((x) => x.subjectId === subjectId);
};

const passFail = (passAt) => [
  { label: 'Pass', minPct: passAt, maxPct: 100, passes: true },
  { label: 'Fail', minPct: 0, maxPct: passAt, passes: false },
];

// ---------------------------------------------------------- the arithmetic

test('a band includes its lower bound and excludes its upper, except 100', async () => {
  const { PRESETS, bandFor, percentageOf } = await import('../dist/exams/grading.js');
  const cbse = PRESETS.find((p) => p.key === 'cbse_9_point').bands;
  const at = (pct) => bandFor(cbse, pct)?.label;
  assert.equal(at(100), 'A1');
  assert.equal(at(91), 'A1');
  assert.equal(at(90.99), 'A2');
  assert.equal(at(81), 'A2');
  assert.equal(at(80.99), 'B1');
  assert.equal(at(33), 'D');
  assert.equal(at(32.99), 'E1');
  assert.equal(at(21), 'E1');
  assert.equal(at(20.99), 'E2');
  assert.equal(at(0), 'E2');
  // Read from the percentage a result shows: 72.8 of 80 is 91.00%, an A1,
  // and 72.79 is 90.99%, an A2 - never "91.00%" beside an A2.
  assert.equal(percentageOf(72.8, 80), 91);
  assert.equal(at(percentageOf(72.8, 80)), 'A1');
  assert.equal(at(percentageOf(72.79, 80)), 'A2');
});

// ----------------------------------------------------------- before a scale

test('with no scale, a published result carries no grade and says why', async () => {
  id.sciPaper = await sealedPaperWithMarks(id.sci, 50, { p91: 40 });
  await publish(id.sciPaper);
  const result = await resultFor('p91', id.sci);
  assert.equal(result.percentage, 80);
  assert.equal(result.grade, null);
  assert.equal(result.gradingScale, null);
  assert.match(result.gradeNote, /No grading scale was in force/);
});

// ------------------------------------------------------------- the scales

test('the principal clones the CBSE preset into a school-wide scale, and it is audited', async () => {
  const presets = await get('settings/grading-scales/presets', 'principal');
  assert.equal(presets.status, 200);
  const cbse = presets.body.find((p) => p.key === 'cbse_9_point');
  assert.deepEqual(
    cbse.bands.map((b) => b.label),
    ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D', 'E1', 'E2'],
  );

  const created = await post('settings/grading-scales', 'principal', {
    name: 'CBSE nine-point',
    academicYear: YEAR,
    preset: 'cbse_9_point',
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.revision, 1);
  assert.equal(created.body.status, 'active');
  assert.equal(created.body.preset, 'cbse_9_point');
  assert.equal(created.body.minClassOrdinal, null);
  assert.equal(created.body.bands[0].label, 'A1');
  assert.equal(created.body.bands[0].gradePoint, 10);
  assert.equal(created.body.createdBy, 'principal person');
  id.scale = created.body.id;

  const [event] = await auditRows('grading_scale.created');
  assert.equal(event.entity_id, id.scale);
  assert.equal(event.actor_label, 'principal person');
  assert.equal(event.after.bands.length, 9);

  // Creating a scale grades nothing already published.
  const science = await resultFor('p91', id.sci);
  assert.equal(science.grade, null);
});

test('only a grant covering the whole school writes a scale; anybody on exams reads one', async () => {
  const body = { name: 'Mine', academicYear: '2027-28', bands: passFail(40) };
  // No approve on exams at all.
  assert.equal((await post('settings/grading-scales', 'teacher', body)).status, 403);
  assert.equal((await post('settings/grading-scales', 'parent', body)).status, 403);
  // Approve, but over one department, or one campus.
  for (const who of ['hod', 'campus']) {
    const r = await post('settings/grading-scales', who, body);
    assert.equal(r.status, 403, `${who}: ${r.text}`);
    assert.match(r.body.message, /whole school/);
    const revise = await post(`settings/grading-scales/${id.scale}/revisions`, who, {
      bands: passFail(40),
      reason: 'Simpler',
    });
    assert.equal(revise.status, 403);
    assert.equal((await post(`settings/grading-scales/${id.scale}/retire`, who, { reason: 'Gone' })).status, 403);
  }
  assert.equal((await post('settings/grading-scales', null, body)).status, 401);

  // Reading is the module's R: a parent can see what the grade on their
  // child's result means.
  const read = await get('settings/grading-scales', 'parent');
  assert.equal(read.status, 200);
  assert.deepEqual(
    read.body.map((s) => s.id),
    [id.scale],
  );

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM grading_scale WHERE tenant_id = $1', [
    id.tenant,
  ]);
  assert.equal(rows[0].n, 1);
});

test('bands with a gap, an overlap, or a hole at either end are refused', async () => {
  const attempt = (bands) =>
    post('settings/grading-scales', 'principal', { name: 'Bad', academicYear: '2027-28', bands });

  const gap = await attempt([
    { label: 'Pass', minPct: 50, maxPct: 100, passes: true },
    { label: 'Fail', minPct: 0, maxPct: 40, passes: false },
  ]);
  assert.equal(gap.status, 422);
  assert.match(gap.body.message, /Nothing grades 40% to 50%: the bands have a gap/);

  const overlap = await attempt([
    { label: 'Pass', minPct: 40, maxPct: 100, passes: true },
    { label: 'Fail', minPct: 0, maxPct: 50, passes: false },
  ]);
  assert.equal(overlap.status, 422);
  assert.match(overlap.body.message, /Pass starts at 40%, inside Fail/);

  const noZero = await attempt([{ label: 'Pass', minPct: 10, maxPct: 100, passes: true }]);
  assert.equal(noZero.status, 422);
  assert.match(noZero.body.message, /starts at 0/);

  const noHundred = await attempt([{ label: 'Pass', minPct: 0, maxPct: 99, passes: true }]);
  assert.equal(noHundred.status, 422);
  assert.match(noHundred.body.message, /ends at 100/);

  const twice = await attempt([
    { label: 'A', minPct: 50, maxPct: 100, passes: true },
    { label: 'A', minPct: 0, maxPct: 50, passes: false },
  ]);
  assert.equal(twice.status, 422);

  const backwards = await attempt([
    { label: 'Fail', minPct: 50, maxPct: 100, passes: false },
    { label: 'Pass', minPct: 0, maxPct: 50, passes: true },
  ]);
  assert.equal(backwards.status, 422);
  assert.match(backwards.body.message, /fails although Pass, below it, passes/);

  const both = await post('settings/grading-scales', 'principal', {
    name: 'Both',
    academicYear: '2027-28',
    preset: 'cbse_9_point',
    bands: passFail(40),
  });
  assert.equal(both.status, 422);

  const { rows } = await owner.query('SELECT count(*)::int AS n FROM grading_scale WHERE tenant_id = $1', [
    id.tenant,
  ]);
  assert.equal(rows[0].n, 1, 'nothing refused was written');

  // And the database refuses the same, whoever is asking.
  await assert.rejects(
    owner.query(
      `INSERT INTO grading_scale (tenant_id, name, academic_year, bands, created_by_label)
       VALUES ($1, 'psql', '2027-28', $2, 'x')`,
      [
        id.tenant,
        JSON.stringify([
          { label: 'Pass', minPct: 40, maxPct: 100, passes: true },
          { label: 'Fail', minPct: 0, maxPct: 50, passes: false },
        ]),
      ],
    ),
    /grading_scale_bands_tile/,
  );
});

test('one active scale grades a class in a year: school-wide once, levels without overlap', async () => {
  const again = await post('settings/grading-scales', 'principal', {
    name: 'Second',
    academicYear: YEAR,
    bands: passFail(40),
  });
  assert.equal(again.status, 409);

  const primary = await post('settings/grading-scales', 'principal', {
    name: 'Primary',
    academicYear: YEAR,
    minClassOrdinal: 1,
    maxClassOrdinal: 5,
    bands: passFail(35),
  });
  assert.equal(primary.status, 201, primary.text);
  id.primary = primary.body.id;

  const overlapping = await post('settings/grading-scales', 'principal', {
    name: 'Middle',
    academicYear: YEAR,
    minClassOrdinal: 5,
    maxClassOrdinal: 8,
    bands: passFail(35),
  });
  assert.equal(overlapping.status, 409);
  assert.match(overlapping.body.message, /already grades some of these classes/);

  const halfRange = await post('settings/grading-scales', 'principal', {
    name: 'Half',
    academicYear: YEAR,
    minClassOrdinal: 6,
    bands: passFail(35),
  });
  assert.equal(halfRange.status, 422);
});

test('another school’s scale is invisible and untouchable', async () => {
  const { body } = await get('settings/grading-scales?includeEnded=true', 'principal');
  assert.equal(
    body.some((s) => s.id === id.rivalScale),
    false,
  );
  assert.equal((await get(`settings/grading-scales/${id.rivalScale}`, 'principal')).status, 404);
  assert.equal(
    (await post(`settings/grading-scales/${id.rivalScale}/revisions`, 'principal', {
      bands: passFail(50),
      reason: 'Taking it over',
    })).status,
    404,
  );
  assert.equal(
    (await post(`settings/grading-scales/${id.rivalScale}/retire`, 'principal', { reason: 'Gone' })).status,
    404,
  );

  const appClient = new pg.Client({ connectionString: appUrl.toString() });
  await appClient.connect();
  try {
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    const { rows } = await appClient.query('SELECT count(*)::int AS n FROM grading_scale WHERE id = $1', [
      id.rivalScale,
    ]);
    assert.equal(rows[0].n, 0);
    await assert.rejects(
      appClient.query(
        `INSERT INTO grading_scale (tenant_id, name, academic_year, bands, created_by_label)
         VALUES ($1, 'Planted', '2030-31', $2, 'x')`,
        [id.rivalTenant, JSON.stringify(passFail(40))],
      ),
      /row-level security/,
    );
    await appClient.query('ROLLBACK');
  } finally {
    await appClient.end();
  }

  // And the rival's untouched.
  const rival = await q('SELECT status, revision FROM grading_scale WHERE id = $1', [id.rivalScale]);
  assert.deepEqual(rival, { status: 'active', revision: 1 });
});

// --------------------------------------------------------------- results

test('a result carries the grade at each boundary, from the scale pinned at publication', async () => {
  id.mathsPaper = await sealedPaperWithMarks(id.maths, 100, {
    p100: 100,
    p91: 91,
    p9099: 90.99,
    p33: 33,
    p3299: 32.99,
    p0: 0,
    absent: null,
  });

  // Before publication the sheet previews the scale in force, unpinned.
  const preview = await get(`exams/papers/${id.mathsPaper}/marks`, 'principal');
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.body.gradingScalePinned, false);
  assert.equal(preview.body.gradingScale.id, id.scale);
  assert.equal(preview.body.rows.find((r) => r.studentId === id.kid.p91).grade, 'A1');

  await publish(id.mathsPaper);

  const expected = {
    p100: ['A1', 10, true],
    p91: ['A1', 10, true],
    p9099: ['A2', 9, true],
    p33: ['D', 4, true],
    p3299: ['E1', null, false],
    p0: ['E2', null, false],
  };
  for (const [kid, [grade, gradePoint, passed]] of Object.entries(expected)) {
    const result = await resultFor(kid);
    assert.deepEqual([result.grade, result.gradePoint, result.passed], [grade, gradePoint, passed], kid);
    assert.deepEqual(result.gradingScale, { id: id.scale, name: 'CBSE nine-point', revision: 1 });
    assert.equal(result.gradeNote, null);
  }
  const absent = await resultFor('absent');
  assert.equal(absent.grade, null);
  assert.match(absent.gradeNote, /Absent/);

  // The parent reads the same grade on their own child.
  const mine = await get(`exams/results?studentId=${id.kid.p91}`, 'parent');
  assert.equal(mine.body.find((r) => r.subjectId === id.maths).grade, 'A1');

  const sheet = await get(`exams/papers/${id.mathsPaper}/marks`, 'principal');
  assert.equal(sheet.body.gradingScalePinned, true);
  assert.equal(sheet.body.rows.find((r) => r.studentId === id.kid.p9099).grade, 'A2');

  const published = (await auditRows('exam_mark_sheet.published')).at(-1);
  assert.equal(published.after.gradingScaleId, id.scale);
});

test('revising the scale does not regrade a published result', async () => {
  const bands = [
    { label: 'A1', minPct: 95, maxPct: 100, gradePoint: 10, passes: true },
    { label: 'A2', minPct: 81, maxPct: 95, gradePoint: 9, passes: true },
    { label: 'B', minPct: 33, maxPct: 81, gradePoint: 6, passes: true },
    { label: 'E', minPct: 0, maxPct: 33, passes: false },
  ];
  const noReason = await post(`settings/grading-scales/${id.scale}/revisions`, 'principal', { bands });
  assert.equal(noReason.status, 400);

  const revised = await post(`settings/grading-scales/${id.scale}/revisions`, 'principal', {
    bands,
    reason: 'A1 from 95% from this term.',
  });
  assert.equal(revised.status, 201, revised.text);
  assert.equal(revised.body.revision, 2);
  assert.equal(revised.body.supersedesId, id.scale);
  id.scale2 = revised.body.id;

  const old = await get(`settings/grading-scales/${id.scale}`, 'principal');
  assert.equal(old.body.status, 'superseded');
  assert.equal(old.body.endReason, 'A1 from 95% from this term.');
  assert.equal(old.body.publishedSheets, 1);

  const [event] = await auditRows('grading_scale.revised');
  assert.equal(event.entity_id, id.scale2);
  assert.equal(event.reason, 'A1 from 95% from this term.');
  assert.equal(event.before.bands[0].minPct, 91);
  assert.equal(event.after.bands[0].minPct, 95);
  assert.match(event.summary, /1 published mark sheet\(s\) keep revision 1/);

  // The published 91 is still the A1 it was published as, on revision 1.
  const result = await resultFor('p91');
  assert.equal(result.grade, 'A1');
  assert.equal(result.gradingScale.revision, 1);
  const sheet = await get(`exams/papers/${id.mathsPaper}/marks`, 'principal');
  assert.equal(sheet.body.gradingScale.revision, 1);
  assert.equal(sheet.body.rows.find((r) => r.studentId === id.kid.p91).grade, 'A1');

  // An old revision is not revised again, and the same bands are not a revision.
  const stale = await post(`settings/grading-scales/${id.scale}/revisions`, 'principal', {
    bands,
    reason: 'Again',
  });
  assert.equal(stale.status, 409);
  const same = await post(`settings/grading-scales/${id.scale2}/revisions`, 'principal', {
    bands,
    reason: 'Again',
  });
  assert.equal(same.status, 422);
});

test('the database holds the pin and the revision still, whoever asks', async () => {
  await assert.rejects(
    owner.query('UPDATE exam_mark_sheet SET grading_scale_id = $1 WHERE paper_id = $2', [
      id.scale2,
      id.mathsPaper,
    ]),
    /keeps the grading scale it was published under/,
  );
  await assert.rejects(
    owner.query("UPDATE grading_scale SET bands = '[]'::jsonb WHERE id = $1", [id.scale]),
    /not edited in place/,
  );
  await assert.rejects(
    owner.query("UPDATE grading_scale SET name = 'Renamed' WHERE id = $1", [id.scale]),
    /not edited in place/,
  );
  await assert.rejects(
    owner.query(
      "UPDATE grading_scale SET status = 'active', ended_at = NULL, ended_by_label = NULL WHERE id = $1",
      [id.scale],
    ),
    /stays superseded/,
  );
});

test('a published result moves to the new scale only by a reopen, with a reason', async () => {
  const reopened = await post(`exams/papers/${id.mathsPaper}/marks/reopen`, 'principal', {
    reason: 'Regrade on the revised scale',
  });
  assert.equal(reopened.status, 200, reopened.text);
  assert.equal(reopened.body.gradingScalePinned, false);
  assert.equal(reopened.body.gradingScale.revision, 2);
  await publish(id.mathsPaper);

  const result = await resultFor('p91');
  assert.equal(result.grade, 'A2');
  assert.equal(result.gradingScale.revision, 2);
  assert.equal((await resultFor('p100')).grade, 'A1');

  const [event] = await auditRows('exam_mark_sheet.reopened');
  assert.equal(event.reason, 'Regrade on the revised scale');
  assert.equal((await auditRows('exam_mark_sheet.published')).at(-1).after.gradingScaleId, id.scale2);
});

test('a level scale beats the school-wide one, and retiring a scale leaves its results alone', async () => {
  // Grade 9 is ordinal 9: a scale for 9-10 now grades it, not the school's.
  const secondary = await post('settings/grading-scales', 'principal', {
    name: 'Secondary',
    academicYear: YEAR,
    minClassOrdinal: 9,
    maxClassOrdinal: 10,
    bands: passFail(33),
  });
  assert.equal(secondary.status, 201, secondary.text);
  const inForce = await q('SELECT grading_scale_for_paper($1) AS id', [id.mathsPaper]);
  assert.equal(inForce.id, secondary.body.id);
  // Published, so still on revision 2 of the school's scale.
  assert.equal((await resultFor('p91')).grade, 'A2');

  const retired = await post(`settings/grading-scales/${secondary.body.id}/retire`, 'principal', {
    reason: 'Created by mistake',
  });
  assert.equal(retired.status, 200, retired.text);
  assert.equal(retired.body.status, 'retired');
  assert.equal(retired.body.endedBy, 'principal person');
  assert.equal((await post(`settings/grading-scales/${secondary.body.id}/retire`, 'principal', {
    reason: 'Again',
  })).status, 409);
  assert.equal((await q('SELECT grading_scale_for_paper($1) AS id', [id.mathsPaper])).id, id.scale2);

  const retireSchool = await post(`settings/grading-scales/${id.scale2}/retire`, 'principal', {
    reason: 'Moving to the board’s new scheme',
  });
  assert.equal(retireSchool.status, 200);
  assert.equal((await resultFor('p91')).grade, 'A2', 'a retired scale still grades what was published on it');

  const active = await get('settings/grading-scales', 'principal');
  assert.deepEqual(
    active.body.map((s) => s.id),
    [id.primary],
  );
  const history = await get(`settings/grading-scales?academicYear=${YEAR}&includeEnded=true`, 'principal');
  // CBSE revisions 1 and 2, Primary, Secondary.
  assert.equal(history.body.length, 4);
});

test('every change to a scale wrote an audit event, by the person who made it', async () => {
  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS n, array_agg(DISTINCT actor_label) AS actors
       FROM audit_event WHERE tenant_id = $1 AND action LIKE 'grading_scale.%'
      GROUP BY action ORDER BY action`,
    [id.tenant],
  );
  assert.deepEqual(rows, [
    // CBSE, Primary, Secondary.
    { action: 'grading_scale.created', n: 3, actors: ['principal person'] },
    { action: 'grading_scale.retired', n: 2, actors: ['principal person'] },
    { action: 'grading_scale.revised', n: 1, actors: ['principal person'] },
  ]);
  // One event per row written: three created, one revision.
  const scales = await q('SELECT count(*)::int AS n FROM grading_scale WHERE tenant_id = $1', [id.tenant]);
  assert.equal(scales.n, 4);
});
