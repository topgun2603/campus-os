import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Group benchmarking, over HTTP (S4-API-12).
 *
 * One trust, four campuses, September 2026:
 *
 *   North  12 pupils. Two school days: all 12 present, then 9 of 12 - 21 of
 *          24 pupil-days, 87.5%. A Saturday class of three, all absent, which
 *          must not drag it down. Twelve bills of Rs 1,000, six paid: 50%.
 *          One maths paper all twelve sat at 70%, and a remedial paper three
 *          sat at 10%, which must not drag that down either.
 *   South  12 pupils, one day all present: 100%. No bills, no marks.
 *   Tiny   4 pupils, one day all present; four bills, all paid. Every figure
 *          stands on four pupils, so every one is withheld.
 *   Far    12 pupils, one day 6 present: 50%.
 *
 * The director's grant has no branch: every campus. The North head's names
 * North. The pair head holds two grants, North and South. The narrowed head
 * holds the cell on a grant narrowed to their own sections, which reaches no
 * campus whole. The teacher reaches the whole school and holds no cell. A
 * rival school has a campus and a director of its own.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_groupbench_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['director', 'northhead', 'pairhead', 'narrowed', 'teacher'];
const SEPT = { from: '2026-09', to: '2026-09' };

let owner;
let base;
let app;
const token = {};
const id = { user: {}, branch: {}, rival: {} };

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

  for (const who of PEOPLE) token[who] = await signIn('bench-school', `${who}@bench.example`);
  token.rival = await signIn('bench-rival', 'rival@rival.example');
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

const bench = async (who, query = SEPT) => {
  const url = new URL(`${base}/v1/group/benchmark`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: who ? { authorization: `Bearer ${token[who]}` } : {} });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);

async function people(tenantId, domain, keys) {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });
  const out = {};
  for (const key of keys) {
    const { id: userId } = await q(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, key, `${key}@${domain}`],
    );
    await auth.setPassword(tenantId, userId, PASSWORD);
    out[key] = userId;
  }
  return out;
}

async function role(tenantId, key, cells) {
  const { id: roleId } = await q('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [
    tenantId,
    key,
  ]);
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

/** A campus with `n` pupils in one class and section, returned as ids. */
async function campus(tenantId, code, name, n) {
  const branchId = (
    await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [tenantId, code, name])
  ).id;
  const classId = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
       VALUES ($1, $2, '2026-27', 'Grade 8', 8) RETURNING id`,
      [tenantId, branchId],
    )
  ).id;
  const sectionId = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [
      tenantId,
      classId,
      'A',
    ])
  ).id;
  const kids = [];
  for (let i = 1; i <= n; i += 1) {
    kids.push(
      (
        await q(
          `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
           VALUES ($1, $2, $3, $3, $4) RETURNING id`,
          [tenantId, branchId, `${code}-${i}`, sectionId],
        )
      ).id,
    );
  }
  return { tenantId, branchId, classId, kids };
}

/** One register day: the first `present` pupils present, the rest absent. */
async function day(c, date, present, kids = c.kids) {
  for (const [i, kid] of kids.entries()) {
    await q(
      `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state, source,
                                    client_ts, idempotency_key, marked_by_user_id)
       VALUES ($1, $2, $3, $4, $5, 'teacher', now(), $6, $7)`,
      [c.tenantId, c.branchId, kid, date, i < present ? 'present' : 'absent', randomUUID(), c.marker],
    );
  }
}

/** One Rs 1,000 bill per pupil, due on `due`; the first `paid` are paid. */
async function bills(c, due, paid, instalment = 1) {
  for (const [i, kid] of c.kids.entries()) {
    await q(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on,
                            instalment_no, gross_paise, net_paise, paid_paise, status)
       VALUES ($1, $2, $3, $4, '2026-27', $5, $7, 100000, 100000, $6, 'issued')`,
      [c.tenantId, c.branchId, kid, `INV-${randomUUID().slice(0, 8)}`, due, i < paid ? 100000 : 0, instalment],
    );
  }
}

/** A published paper out of 100, every listed pupil scoring `score`. */
async function paper(c, examId, subjectId, kids, score) {
  const { id: paperId } = await q(
    `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes)
     VALUES ($1, $2, $3, 100, 60) RETURNING id`,
    [c.tenantId, examId, subjectId],
  );
  await q(
    `INSERT INTO exam_paper_item (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin)
     VALUES ($1, $2, 1, 'Q', 'A', 100, 'teacher_written')`,
    [c.tenantId, paperId],
  );
  await q("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paperId]);
  await q(
    `UPDATE exam_paper SET status = 'signed_off', signed_off_by_label = 'hod', signed_off_at = now(),
            sealed_until = current_date + 30 WHERE id = $1`,
    [paperId],
  );
  await q('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [c.tenantId, paperId]);
  for (const kid of kids) {
    await q(
      `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id, marks_awarded, absent, entered_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, false, 'teacher')`,
      [c.tenantId, paperId, examId, subjectId, kid, score],
    );
  }
  for (const [status, who] of [
    ['submitted', 'submitted_by_label = $2, submitted_at = now()'],
    ['signed_off', 'signed_off_by_label = $2, signed_off_at = now()'],
    ['published', 'published_by_label = $2, published_at = now()'],
  ]) {
    await q(`UPDATE exam_mark_sheet SET status = '${status}', ${who} WHERE paper_id = $1`, [paperId, 'hod']);
  }
}

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('bench-school', 'Sunrise Group') RETURNING id")).id;
  Object.assign(id.user, await people(id.tenant, 'bench.example', PEOPLE));

  const north = await campus(id.tenant, 'NORTH', 'North', 12);
  const south = await campus(id.tenant, 'SOUTH', 'South', 12);
  const tiny = await campus(id.tenant, 'TINY', 'Tiny', 4);
  const far = await campus(id.tenant, 'FAR', 'Far', 12);
  for (const c of [north, south, tiny, far]) c.marker = id.user.teacher;
  Object.assign(id.branch, { north: north.branchId, south: south.branchId, tiny: tiny.branchId, far: far.branchId });

  const director = await role(id.tenant, 'group_director', { group_benchmarking: 'R' });
  const teacher = await role(id.tenant, 'class_teacher', { attendance: 'W', student_records: 'R' });
  const grant = (who, roleId, branchId, scope = null) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('director', director, null);
  await grant('northhead', director, north.branchId);
  await grant('pairhead', director, north.branchId);
  await grant('pairhead', director, south.branchId);
  await grant('narrowed', director, north.branchId, { own_sections: true });
  await grant('teacher', teacher, null);

  await day(north, '2026-09-07', 12);
  await day(north, '2026-09-08', 9);
  await day(north, '2026-09-12', 0, north.kids.slice(0, 3));
  await day(south, '2026-09-07', 12);
  await day(tiny, '2026-09-07', 4);
  await day(far, '2026-09-07', 6);

  await bills(north, '2026-09-10', 6);
  await bills(tiny, '2026-09-10', 4);

  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics', 1) RETURNING id`,
      [id.tenant, north.branchId],
    )
  ).id;
  const remedial = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, '2026-27', 'REM', 'Remedial', 2) RETURNING id`,
      [id.tenant, north.branchId],
    )
  ).id;
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 1', '2026-09-14', '2026-09-18') RETURNING id`,
      [id.tenant, north.classId],
    )
  ).id;
  await paper(north, exam, subject, north.kids, 70);
  await paper(north, exam, remedial, north.kids.slice(0, 3), 10);
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('bench-rival', 'Rival') RETURNING id")).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival']);
  id.rival.user = users.rival;
  const c = await campus(id.rival.tenant, 'RMAIN', 'Rival Main', 12);
  c.marker = users.rival;
  id.rival.branch = c.branchId;
  const roleId = await role(id.rival.tenant, 'group_director', { group_benchmarking: 'R' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  // A register of three present in twelve: 25%, a number nobody in the
  // first school may ever see.
  await day(c, '2026-09-07', 3);
  await bills(c, '2026-09-10', 12);
}

const byName = (body) => Object.fromEntries(body.branches.map((b) => [b.name, b]));

test('the director compares every campus, and each figure is the aggregate', async () => {
  const { status, body, text } = await bench('director');
  assert.equal(status, 200, text);
  assert.equal(body.periodStart, '2026-09-01');
  assert.equal(body.periodEnd, '2026-09-30');
  assert.equal(body.minimumPupils, 10);
  assert.deepEqual(
    body.branches.map((b) => b.name),
    ['Far', 'North', 'South', 'Tiny'],
  );
  const b = byName(body);
  assert.equal(b.North.pupilsEnrolled, 12);
  assert.deepEqual(b.North.attendance, { percent: 87.5, withheld: null }, 'the Saturday class of three is not in it');
  assert.deepEqual(b.North.feeCollection, { percent: 50, withheld: null });
  assert.deepEqual(b.North.marksAverage, { percent: 70, withheld: null }, 'the paper three sat is not in it');
  assert.deepEqual(b.South.attendance, { percent: 100, withheld: null });
  assert.deepEqual(b.Far.attendance, { percent: 50, withheld: null });
});

test('a campus figure over fewer than ten pupils is withheld, and is not in the group figure', async () => {
  const { body } = await bench('director');
  const b = byName(body);
  assert.deepEqual(b.Tiny.attendance, { percent: null, withheld: 'too_few_pupils' });
  assert.deepEqual(b.Tiny.feeCollection, { percent: null, withheld: 'too_few_pupils' });
  // Tiny's roll is a campus fact and is shown; no figure's group size is.
  assert.equal(b.Tiny.pupilsEnrolled, 4);
  for (const branch of body.branches) {
    assert.deepEqual(Object.keys(branch.attendance).sort(), ['percent', 'withheld']);
  }

  // North 21 of 24, South 12 of 12, Far 6 of 12: 39 of 48. Tiny's four
  // present are not in it, or 43 of 52 minus the rest would be Tiny.
  assert.deepEqual(body.group.attendance, { percent: 81.3, withheld: null, branchesCounted: 3 });
  // North alone: Tiny's four paid bills would have made it 10 of 16.
  assert.deepEqual(body.group.feeCollection, { percent: 50, withheld: null, branchesCounted: 1 });
  assert.deepEqual(body.group.marksAverage, { percent: 70, withheld: null, branchesCounted: 1 });
});

test('a campus with nothing recorded says so, rather than a zero', async () => {
  const { body } = await bench('director');
  const b = byName(body);
  assert.deepEqual(b.South.feeCollection, { percent: null, withheld: 'no_data' });
  assert.deepEqual(b.South.marksAverage, { percent: null, withheld: 'no_data' });
  assert.deepEqual(b.Tiny.marksAverage, { percent: null, withheld: 'no_data' });
});

test('a period with no data is every figure no_data, and the campuses are still listed', async () => {
  const { status, body } = await bench('director', { from: '2026-06', to: '2026-06' });
  assert.equal(status, 200);
  assert.equal(body.branches.length, 4);
  for (const branch of body.branches) {
    for (const metric of ['attendance', 'feeCollection', 'marksAverage']) {
      assert.deepEqual(branch[metric], { percent: null, withheld: 'no_data' }, `${branch.name} ${metric}`);
    }
  }
  for (const metric of ['attendance', 'feeCollection', 'marksAverage']) {
    assert.deepEqual(body.group[metric], { percent: null, withheld: 'no_data', branchesCounted: 0 });
  }
});

test('a group figure where every campus is withheld is withheld too', async () => {
  // July: only Tiny has bills, so the director's group fee figure has data
  // behind it and none it may show - too_few_pupils, not no_data.
  const tinyKids = (
    await owner.query("SELECT id FROM student WHERE branch_id = $1 ORDER BY admission_no", [id.branch.tiny])
  ).rows.map((r) => r.id);
  await bills({ tenantId: id.tenant, branchId: id.branch.tiny, kids: tinyKids }, '2026-07-15', 2, 2);
  const { body } = await bench('director', { from: '2026-07', to: '2026-07' });
  assert.deepEqual(body.group.feeCollection, { percent: null, withheld: 'too_few_pupils', branchesCounted: 0 });
});

test('a single-campus head sees their campus and no other', async () => {
  const { status, body } = await bench('northhead');
  assert.equal(status, 200);
  assert.deepEqual(
    body.branches.map((b) => b.branchId),
    [id.branch.north],
  );
  assert.deepEqual(body.group.attendance, { percent: 87.5, withheld: null, branchesCounted: 1 });
});

test('a campus outside the grant is invisible, not listed as hidden', async () => {
  const { body, text } = await bench('pairhead');
  assert.deepEqual(body.branches.map((b) => b.name), ['North', 'South']);
  for (const hidden of [id.branch.tiny, id.branch.far]) assert.ok(!text.includes(hidden));
  assert.ok(!text.includes('"Far"') && !text.includes('"Tiny"'));
  // 21 of 24 and 12 of 12: Far's 50% is not in the pair head's group figure.
  assert.deepEqual(body.group.attendance, { percent: 91.7, withheld: null, branchesCounted: 2 });
});

test('a grant narrowed to sections reaches no campus whole, so compares none', async () => {
  const { status, body } = await bench('narrowed');
  assert.equal(status, 200);
  assert.deepEqual(body.branches, []);
  assert.equal(body.group.attendance.withheld, 'no_data');
});

test('without the cell, 403 - even reaching the whole school', async () => {
  const { status } = await bench('teacher');
  assert.equal(status, 403);
  const anonymous = await bench(null);
  assert.equal(anonymous.status, 401);
});

test('another school: its director sees only its own campus, and nobody here sees it', async () => {
  const rival = await bench('rival');
  assert.equal(rival.status, 200, rival.text);
  assert.deepEqual(
    rival.body.branches.map((b) => b.branchId),
    [id.rival.branch],
  );
  assert.deepEqual(rival.body.branches[0].attendance, { percent: 25, withheld: null });
  assert.deepEqual(rival.body.branches[0].feeCollection, { percent: 100, withheld: null });
  for (const ours of Object.values(id.branch)) assert.ok(!rival.text.includes(ours));

  const ours = await bench('director');
  assert.ok(!ours.text.includes(id.rival.branch));
  assert.ok(!ours.text.includes('Rival Main'));
});

test('cross-tenant: the service asked for one school as a user of another returns zero campuses', async () => {
  const { DatabaseService } = await import('../dist/database/index.js');
  const { ScopeService } = await import('../dist/authz/scope.service.js');
  const { GroupBenchmarkService } = await import('../dist/group/group-benchmark.service.js');
  const db = new DatabaseService();
  const service = new GroupBenchmarkService(db, new ScopeService(db));
  // Our director's grants live in our school; under the rival's tenant they
  // are not rows at all.
  const result = await service.benchmark(id.rival.tenant, id.user.director, SEPT);
  assert.deepEqual(result.branches, []);

  // And the floor beneath it: as the application role in the rival's tenant,
  // our campuses' registers, bills and campuses are zero rows, even named.
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.rival.tenant]);
    const ids = Object.values(id.branch);
    for (const sql of [
      'SELECT count(*)::int AS n FROM branch WHERE id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM attendance_mark WHERE branch_id = ANY ($1::uuid[])',
      'SELECT count(*)::int AS n FROM invoice WHERE branch_id = ANY ($1::uuid[])',
    ]) {
      const { rows } = await client.query(sql, [ids]);
      assert.equal(rows[0].n, 0, sql);
    }
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});

test('the period: whole months, not after each other, at most twelve, not in the future', async () => {
  assert.equal((await bench('director', { from: '2026-09-01', to: '2026-09' })).status, 400);
  assert.equal((await bench('director', { from: '2026-10', to: '2026-09' })).status, 400);
  assert.equal((await bench('director', { from: '2025-08', to: '2026-09' })).status, 400);
  assert.equal((await bench('director', { from: '2099-01', to: '2099-01' })).status, 400);
  const year = await bench('director', { from: '2025-10', to: '2026-09' });
  assert.equal(year.status, 200, year.text);
  assert.deepEqual(byName(year.body).North.attendance, { percent: 87.5, withheld: null });
});

test('the default period ends this month and covers three', async () => {
  const { status, body } = await bench('director', {});
  assert.equal(status, 200);
  const [y, m] = body.to.split('-').map(Number);
  const back = new Date(Date.UTC(y, m - 3, 1)).toISOString().slice(0, 7);
  assert.equal(body.from, back);
});
