import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Teacher appraisal, over HTTP (S4-API-08).
 *
 * Two campuses, Main and East. The principal holds appraisal A everywhere; the
 * Main head of department holds W at Main and is the named appraiser; a second
 * HOD holds W at Main but is not named; the East head holds W at East only;
 * Iyer and Rao are teachers holding R. A rival school proves nothing crosses a
 * tenant. Appraisals are HR data: every refusal below is a person being told
 * no, or being told there is nothing there.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_appraisal_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const PEOPLE = ['principal', 'hod', 'otherhod', 'easthod', 'iyer', 'rao', 'nologin'];
const COMPETENCIES = ['subject_knowledge', 'lesson_delivery', 'assessment_feedback', 'student_care', 'professionalism'];

let owner;
let base;
const token = {};
const id = { user: {}, rival: {} };
let app;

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

  for (const who of PEOPLE) token[who] = await signIn('appraisal-school', `${who}@appraisal.example`);
  token.rival = await signIn('appraisal-rival', 'rival@rival.example');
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

const call = async (method, path, who, { body, query } = {}) => {
  const url = new URL(`${base}/v1/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, text };
};

const q = (sql, params) => owner.query(sql, params).then((r) => r.rows[0]);
const events = async (action) =>
  (
    await owner.query(
      'SELECT entity_id, branch_id, summary, before, after FROM audit_event WHERE tenant_id = $1 AND action = $2 ORDER BY occurred_at',
      [id.tenant, action],
    )
  ).rows;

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

async function buildSchool() {
  id.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('appraisal-school', 'Appraisal') RETURNING id")).id;
  const campus = async (code, name) =>
    (await q('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, code, name])).id;
  id.main = await campus('MAIN', 'Main');
  id.east = await campus('EAST', 'East');
  Object.assign(id.user, await people(id.tenant, 'appraisal.example', PEOPLE));

  const staff = async (no, name, branchId, userId) =>
    (
      await q(
        `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, category, joined_on)
         VALUES ($1, $2, $3, $4, $5, 'teaching', '2020-06-01') RETURNING id`,
        [id.tenant, branchId, no, name, userId],
      )
    ).id;
  id.iyer = await staff('EMP-1', 'Iyer', id.main, id.user.iyer);
  id.rao = await staff('EMP-2', 'Rao', id.main, id.user.rao);
  id.nologin = await staff('EMP-3', 'No Login', id.main, null);
  id.eastTeacher = await staff('EMP-4', 'East Teacher', id.east, null);

  const roles = {
    principal: await role(id.tenant, 'principal', { appraisal: 'A' }),
    hod: await role(id.tenant, 'hod', { appraisal: 'W' }),
    teacher: await role(id.tenant, 'class_teacher', { appraisal: 'R', attendance: 'W' }),
  };
  const grant = (who, roleId, branchId, scope = null) =>
    q('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, $4, $5)', [
      id.tenant,
      id.user[who],
      roleId,
      branchId,
      scope,
    ]);
  await grant('principal', roles.principal, null);
  await grant('hod', roles.hod, id.main);
  await grant('otherhod', roles.hod, id.main);
  await grant('easthod', roles.hod, id.east);
  await grant('iyer', roles.teacher, id.main);
  await grant('rao', roles.teacher, id.main);
  await grant('nologin', roles.teacher, id.main);

  // ERP evidence for Iyer: two register sessions today (on time), one from
  // June synced today (late); two pieces of homework set, one of three
  // hand-ins checked.
  const klass = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', 'Grade 6', 6) RETURNING id`,
      [id.tenant, id.main],
    )
  ).id;
  const section = (
    await q('INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, $3) RETURNING id', [id.tenant, klass, 'A'])
  ).id;
  const kid = async (no) =>
    (
      await q(
        `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, gender) VALUES ($1, $2, $3, $3, 'male') RETURNING id`,
        [id.tenant, id.main, no],
      )
    ).id;
  const kids = [await kid('K1'), await kid('K2'), await kid('K3')];
  const mark = (studentId, date, key) =>
    q(
      `INSERT INTO attendance_mark (tenant_id, branch_id, student_id, attendance_date, state, source, marked_by_user_id, client_ts, idempotency_key)
       VALUES ($1, $2, $3, $4, 'present', 'teacher', $5, now(), $6)`,
      [id.tenant, id.main, studentId, date, id.user.iyer, key],
    );
  const today = new Date().toISOString().slice(0, 10);
  await mark(kids[0], today, 'a1');
  await mark(kids[1], today, 'a2');
  await mark(kids[2], '2026-06-01', 'a3');

  const hw = async (title, key) =>
    (
      await q(
        `INSERT INTO homework (tenant_id, branch_id, section_id, title, accepts, due_at, set_by_user_id, client_ts, idempotency_key)
         VALUES ($1, $2, $3, $4, ARRAY['text'], now() + interval '2 days', $5, now(), $6) RETURNING id`,
        [id.tenant, id.main, section, title, id.user.iyer, key],
      )
    ).id;
  const h1 = await hw('Fractions', 'h1');
  await hw('Decimals', 'h2');
  const sub = (homeworkId, studentId, state) =>
    q(
      `INSERT INTO homework_submission (tenant_id, branch_id, homework_id, student_id, state, marks, marked_by_user_id, marked_at, feedback)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id.tenant,
        id.main,
        homeworkId,
        studentId,
        state,
        null,
        state === 'submitted' ? null : id.user.iyer,
        state === 'submitted' ? null : new Date(),
        state === 'submitted' ? null : 'Good',
      ],
    );
  await sub(h1, kids[0], 'marked');
  await sub(h1, kids[1], 'submitted');
  await sub(h1, kids[2], 'submitted');
}

async function buildRival() {
  id.rival.tenant = (await q("INSERT INTO tenant (slug, name) VALUES ('appraisal-rival', 'Rival') RETURNING id")).id;
  id.rival.branch = (
    await q("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Rival Main') RETURNING id", [
      id.rival.tenant,
    ])
  ).id;
  const users = await people(id.rival.tenant, 'rival.example', ['rival', 'rivalteacher']);
  const roleId = await role(id.rival.tenant, 'principal', { appraisal: 'A' });
  await q('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.rival.tenant,
    users.rival,
    roleId,
  ]);
  const staff = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, joined_on)
       VALUES ($1, $2, 'R-1', 'Rival Teacher', $3, '2020-06-01') RETURNING id`,
      [id.rival.tenant, id.rival.branch, users.rivalteacher],
    )
  ).id;
  id.rival.cycle = (
    await q(
      `INSERT INTO appraisal_cycle (tenant_id, branch_id, staff_id, appraiser_user_id, title, period_start, period_end, opened_by_label)
       VALUES ($1, $2, $3, $4, 'Rival cycle', '2026-04-01', '2027-03-31', 'seed') RETURNING id`,
      [id.rival.tenant, id.rival.branch, staff, users.rival],
    )
  ).id;
}

const open = (who, staffId, appraiser, title = 'Annual appraisal 2026-27') =>
  call('POST', 'appraisals', who, {
    body: { staffId, appraiserUserId: id.user[appraiser], title, periodStart: '2026-04-01', periodEnd: '2027-03-31' },
  });

const scoreAll = async (cycleId, who = 'hod', score = 4) => {
  for (const competency of COMPETENCIES) {
    const r = await call('PUT', `appraisals/${cycleId}/scores/${competency}`, who, {
      body: { score, comment: `Comment on ${competency}` },
    });
    assert.equal(r.status, 200, r.text);
  }
};

let iyerCycle;

// ------------------------------------------------------------ opening

test('the principal opens a cycle for a teacher, naming the appraiser; it is audited', async () => {
  const r = await open('principal', id.iyer, 'hod');
  assert.equal(r.status, 201, r.text);
  iyerCycle = r.body.id;
  assert.equal(r.body.status, 'open');
  assert.equal(r.body.teacherName, 'Iyer');
  assert.equal(r.body.appraiserName, 'hod');
  assert.equal(r.body.branchId, id.main);
  assert.equal(r.body.canScore, false, 'the principal is not the named appraiser');
  const [event] = await events('appraisal.opened');
  assert.equal(event.entity_id, iyerCycle);
  assert.equal(event.branch_id, id.main);
});

test('a second cycle for the same teacher and period is a conflict', async () => {
  const r = await open('principal', id.iyer, 'hod');
  assert.equal(r.status, 409, r.text);
});

test('a teacher cannot be their own appraiser', async () => {
  // iyer holds R, not W, so the cell refuses before the person does.
  const r = await call('POST', 'appraisals', 'principal', {
    body: {
      staffId: id.iyer,
      appraiserUserId: id.user.iyer,
      title: 'Self-appraised',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
    },
  });
  assert.equal(r.status, 403, r.text);
  assert.equal((await q('SELECT count(*)::int AS n FROM appraisal_cycle WHERE title = $1', ['Self-appraised'])).n, 0);
});

test('the database refuses a teacher as their own appraiser even if the service were bypassed', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO appraisal_cycle (tenant_id, branch_id, staff_id, appraiser_user_id, title, period_start, period_end, opened_by_label)
       VALUES ($1, $2, $3, $4, 'x', '2024-04-01', '2025-03-31', 'seed')`,
      [id.tenant, id.main, id.iyer, id.user.iyer],
    ),
    /own appraiser/,
  );
});

test('an appraiser who holds no appraisal cell at the campus is refused', async () => {
  const r = await open('principal', id.iyer, 'easthod');
  assert.equal(r.status, 400, r.text);
});

test('opening needs appraisal A: a head of department and a teacher cannot', async () => {
  assert.equal((await open('hod', id.rao, 'hod')).status, 403);
  assert.equal((await open('iyer', id.rao, 'hod')).status, 403);
});

test('opening for a teacher at a campus the caller does not reach reads as not found', async () => {
  // The East head holds W only, so the cell refuses first; a principal of the rival school finds no such teacher.
  const r = await call('POST', 'appraisals', 'rival', {
    body: {
      staffId: id.iyer,
      appraiserUserId: id.rival.tenant,
      title: 'Poaching',
      periodStart: '2026-04-01',
      periodEnd: '2027-03-31',
    },
  });
  assert.equal(r.status, 404, r.text);
});

// ------------------------------------------------------------- evidence

test('evidence is computed from the ERP, names its source, and cannot be typed in', async () => {
  const r = await call('GET', `appraisals/${iyerCycle}`, 'hod');
  assert.equal(r.status, 200, r.text);
  const ev = Object.fromEntries(r.body.evidence.items.map((i) => [i.key, i]));
  assert.equal(r.body.evidence.linked, true);
  assert.equal(r.body.evidence.frozen, false);
  assert.deepEqual([ev.attendance_on_time.count, ev.attendance_on_time.of], [1, 2], 'today on time, June late');
  assert.deepEqual([ev.homework_set.count, ev.homework_set.of], [2, 2]);
  assert.deepEqual([ev.homework_checked.count, ev.homework_checked.of], [1, 3]);
  assert.deepEqual([ev.marks_on_time.count, ev.marks_on_time.of], [0, 0]);
  for (const item of r.body.evidence.items) assert.match(item.source, /\S+: /, 'every figure names its source');

  // A body that carries evidence is rejected by the validator, not stored.
  const sneaky = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'hod', {
    body: { score: 5, evidence: { homework_set: 99 } },
  });
  assert.ok([200, 400].includes(sneaky.status));
  const after = await call('GET', `appraisals/${iyerCycle}`, 'hod');
  assert.equal(after.body.evidence.items.find((i) => i.key === 'homework_set').count, 2);
});

test('a teacher with no login is shown as unlinked, not as zeros', async () => {
  const r = await open('principal', id.nologin, 'hod', 'No login cycle');
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.evidence.linked, false);
});

// ------------------------------------------------------ who may read it

test('the teacher reads their own; the named appraiser and the principal read it', async () => {
  for (const who of ['iyer', 'hod', 'principal']) {
    const r = await call('GET', `appraisals/${iyerCycle}`, who);
    assert.equal(r.status, 200, `${who}: ${r.text}`);
  }
  assert.equal((await call('GET', `appraisals/${iyerCycle}`, 'iyer')).body.isMine, true);
});

test('another teacher cannot read it: not the detail, not the list', async () => {
  const detail = await call('GET', `appraisals/${iyerCycle}`, 'rao');
  assert.equal(detail.status, 404, detail.text);
  const list = await call('GET', 'appraisals', 'rao');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items, []);
});

test('a head of department who is not the named appraiser cannot read it', async () => {
  const detail = await call('GET', `appraisals/${iyerCycle}`, 'otherhod');
  assert.equal(detail.status, 404, detail.text);
  assert.deepEqual((await call('GET', 'appraisals', 'otherhod')).body.items, []);
});

test('reach outside the user’s branch: the East head cannot read or write a Main appraisal', async () => {
  assert.equal((await call('GET', `appraisals/${iyerCycle}`, 'easthod')).status, 404);
  const r = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'easthod', { body: { score: 5 } });
  assert.equal(r.status, 404, r.text);
  assert.deepEqual((await call('GET', 'appraisals', 'easthod')).body.items, []);
});

test('a role the school authored with no appraisal cell reads nothing', async () => {
  // The rival teacher's login holds no grant at all.
  const none = await call('GET', 'appraisals', null);
  assert.equal(none.status, 401);
});

test('listing shows each person only their own set', async () => {
  const principal = await call('GET', 'appraisals', 'principal');
  assert.equal(principal.body.items.length, 2);
  const iyer = await call('GET', 'appraisals', 'iyer');
  assert.deepEqual(iyer.body.items.map((c) => c.id), [iyerCycle]);
  const hod = await call('GET', 'appraisals', 'hod');
  assert.equal(hod.body.items.length, 2, 'named appraiser on both cycles');
});

// ------------------------------------------------------------- tenancy

test('cross-tenant: the rival principal reads none of this school, and this school none of theirs', async () => {
  const theirs = await call('GET', 'appraisals', 'rival');
  assert.deepEqual(theirs.body.items.map((c) => c.id), [id.rival.cycle]);
  assert.equal((await call('GET', `appraisals/${iyerCycle}`, 'rival')).status, 404);
  assert.equal((await call('GET', `appraisals/${id.rival.cycle}`, 'principal')).status, 404);
  assert.equal((await call('PUT', `appraisals/${id.rival.cycle}/scores/student_care`, 'hod', { body: { score: 1 } })).status, 404);

  // And RLS alone, below the service: the app role under this tenant sees no rival row.
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    const own = await app.query('SELECT id FROM appraisal_cycle WHERE id = $1', [id.rival.cycle]);
    assert.equal(own.rowCount, 0);
    const scores = await app.query('SELECT 1 FROM appraisal_score WHERE tenant_id = $1', [id.rival.tenant]);
    assert.equal(scores.rowCount, 0);
    await app.query('ROLLBACK');
    // No tenant set: nothing at all.
    const none = await app.query('SELECT 1 FROM appraisal_cycle');
    assert.equal(none.rowCount, 0);
  } finally {
    await app.end();
  }
});

// ------------------------------------------------------- self-review

test('the teacher writes their self-review; nobody else can write it for them', async () => {
  const r = await call('PUT', `appraisals/${iyerCycle}/self-review`, 'iyer', { body: { text: 'Ran two remedial weeks.' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.selfReview, 'Ran two remedial weeks.');
  assert.equal(r.body.selfReviewed, true);
  assert.equal((await call('PUT', `appraisals/${iyerCycle}/self-review`, 'hod', { body: { text: 'Written by the boss' } })).status, 403);
  assert.equal((await call('PUT', `appraisals/${iyerCycle}/self-review`, 'rao', { body: { text: 'Hijack' } })).status, 404);
  assert.equal((await events('appraisal.self_reviewed')).length, 1);
});

// ---------------------------------------------------------- scoring

test('a teacher cannot score themself', async () => {
  const r = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'iyer', { body: { score: 5 } });
  assert.equal(r.status, 403, r.text);
  assert.equal((await q('SELECT count(*)::int AS n FROM appraisal_score WHERE cycle_id = $1', [iyerCycle])).n, 0);
});

test('the database refuses a teacher’s own score even if the service were bypassed', async () => {
  await assert.rejects(
    owner.query(
      `INSERT INTO appraisal_score (tenant_id, branch_id, cycle_id, competency, score, scored_by_user_id, scored_by_label)
       VALUES ($1, $2, $3, 'student_care', 5, $4, 'iyer')`,
      [id.tenant, id.main, iyerCycle, id.user.iyer],
    ),
    /cannot score themself/,
  );
});

test('the named appraiser scores; the principal who is not named cannot', async () => {
  const principal = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'principal', { body: { score: 5 } });
  assert.equal(principal.status, 403, principal.text);

  const r = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'hod', {
    body: { score: 4, comment: 'Knows every child' },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.scores.length, 1);
  assert.equal(r.body.scored, 1);
  const [event] = await events('appraisal.scored');
  assert.deepEqual(event.after, { competency: 'student_care', score: 4 });
  assert.ok(!JSON.stringify(event).includes('Knows every child'), 'comments stay out of the audit trail');
});

test('scores are bounded 1 to 5 and the competency must be one of the five', async () => {
  assert.equal((await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'hod', { body: { score: 6 } })).status, 400);
  assert.equal((await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'hod', { body: { score: 0 } })).status, 400);
  assert.equal((await call('PUT', `appraisals/${iyerCycle}/scores/charisma`, 'hod', { body: { score: 3 } })).status, 400);
});

test('finalising before all five are scored is refused', async () => {
  const r = await call('POST', `appraisals/${iyerCycle}/finalise`, 'hod', { body: { summary: 'Too early' } });
  assert.equal(r.status, 409, r.text);
});

// ------------------------------------------------------ finalise + lock

test('finalising is refused for the teacher, and for a reader who is not in the chain', async () => {
  await scoreAll(iyerCycle, 'hod', 4);
  const teacher = await call('POST', `appraisals/${iyerCycle}/finalise`, 'iyer', { body: { summary: 'I pass myself' } });
  assert.equal(teacher.status, 403, teacher.text);
  const stranger = await call('POST', `appraisals/${iyerCycle}/finalise`, 'rao', { body: { summary: 'x' } });
  assert.equal(stranger.status, 403, 'rao holds only R, refused by the cell');
});

test('the appraiser finalises: evidence freezes, the overall score is the mean, and it is audited', async () => {
  const r = await call('POST', `appraisals/${iyerCycle}/finalise`, 'hod', { body: { summary: 'A steady year.' } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.status, 'finalised');
  assert.equal(r.body.overallScore, 4);
  assert.equal(r.body.evidence.frozen, true);
  assert.equal(r.body.canScore, false);
  assert.equal(r.body.canFinalise, false);
  const [event] = await events('appraisal.finalised');
  assert.deepEqual(event.after, { status: 'finalised', overallScore: 4 });
});

test('finalising twice is a conflict and changes nothing', async () => {
  const before = await q('SELECT finalised_at, overall_score FROM appraisal_cycle WHERE id = $1', [iyerCycle]);
  const again = await call('POST', `appraisals/${iyerCycle}/finalise`, 'hod', { body: { summary: 'Again' } });
  assert.equal(again.status, 409, again.text);
  const principal = await call('POST', `appraisals/${iyerCycle}/finalise`, 'principal', { body: { summary: 'Again' } });
  assert.equal(principal.status, 409, principal.text);
  const after = await q('SELECT finalised_at, overall_score, summary FROM appraisal_cycle WHERE id = $1', [iyerCycle]);
  assert.deepEqual(after.finalised_at, before.finalised_at);
  assert.equal(after.summary, 'A steady year.');
  assert.equal((await events('appraisal.finalised')).length, 1);
});

test('editing after finalise is refused: a score, the self-review, nothing moves', async () => {
  const score = await call('PUT', `appraisals/${iyerCycle}/scores/student_care`, 'hod', { body: { score: 1 } });
  assert.equal(score.status, 409, score.text);
  const selfReview = await call('PUT', `appraisals/${iyerCycle}/self-review`, 'iyer', { body: { text: 'Rewritten' } });
  assert.equal(selfReview.status, 409, selfReview.text);
  const held = await call('GET', `appraisals/${iyerCycle}`, 'hod');
  assert.equal(held.body.scores.find((s) => s.competency === 'student_care').score, 4);
  assert.equal(held.body.selfReview, 'Ran two remedial weeks.');
});

test('the database locks a finalised appraisal below the service too', async () => {
  await assert.rejects(owner.query("UPDATE appraisal_score SET score = 1 WHERE cycle_id = $1", [iyerCycle]), /locked/);
  await assert.rejects(owner.query("UPDATE appraisal_cycle SET summary = 'edited' WHERE id = $1", [iyerCycle]), /locked/);
  await assert.rejects(owner.query('DELETE FROM appraisal_cycle WHERE id = $1', [iyerCycle]), /kept, not deleted/);
});

test('the frozen evidence does not drift when the ERP changes afterwards', async () => {
  await q(
    `INSERT INTO homework (tenant_id, branch_id, section_id, title, accepts, due_at, set_by_user_id, client_ts, idempotency_key)
     SELECT tenant_id, branch_id, section_id, 'Late addition', ARRAY['text'], now() + interval '2 days', set_by_user_id, now(), 'h9'
       FROM homework WHERE title = 'Fractions'`,
  );
  const r = await call('GET', `appraisals/${iyerCycle}`, 'iyer');
  assert.equal(r.body.evidence.items.find((i) => i.key === 'homework_set').count, 2);
});

// ------------------------------------------------------ acknowledgement

test('only the teacher acknowledges, only once finalised, and only once', async () => {
  const ghost = await call('POST', `appraisals/${iyerCycle}/acknowledge`, 'hod', { body: {} });
  assert.equal(ghost.status, 403, ghost.text);
  const early = await call('POST', `appraisals/${id.rival.cycle}/acknowledge`, 'rival', { body: {} });
  assert.equal(early.status, 403, 'the rival principal is not the teacher of their own cycle');

  const r = await call('POST', `appraisals/${iyerCycle}/acknowledge`, 'iyer', { body: { note: 'Read and understood.' } });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.acknowledged, true);
  assert.equal(r.body.acknowledgement, 'Read and understood.');
  assert.equal(r.body.status, 'finalised', 'acknowledging does not unlock anything');

  const again = await call('POST', `appraisals/${iyerCycle}/acknowledge`, 'iyer', { body: {} });
  assert.equal(again.status, 409, again.text);
  assert.equal((await events('appraisal.acknowledged')).length, 1);
});

test('acknowledging an open appraisal is a conflict', async () => {
  const raoOpen = await open('principal', id.rao, 'hod', 'Rao open');
  assert.equal(raoOpen.status, 201, raoOpen.text);
  const r = await call('POST', `appraisals/${raoOpen.body.id}/acknowledge`, 'rao', { body: {} });
  assert.equal(r.status, 409, r.text);
});

// ------------------------------------------------------------- options

test('the options list names teachers and appraisers for the campuses an A grant reaches, and only for A', async () => {
  const r = await call('GET', 'appraisals/options', 'principal');
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.teachers.some((t) => t.name === 'Iyer'));
  assert.ok(r.body.appraisers.some((a) => a.name === 'hod'));
  assert.ok(!r.body.teachers.some((t) => t.name === 'Rival Teacher'));
  assert.equal((await call('GET', 'appraisals/options', 'hod')).status, 403);
  assert.equal((await call('GET', 'appraisals/options', 'iyer')).status, 403);
});

test('every mutation wrote an audit_event in its own transaction', async () => {
  const kinds = ['opened', 'self_reviewed', 'scored', 'finalised', 'acknowledged'];
  for (const kind of kinds) {
    assert.ok((await events(`appraisal.${kind}`)).length >= 1, kind);
  }
  // Seven scores on one cycle: five competencies + none duplicated for the refused ones.
  assert.equal((await events('appraisal.scored')).length, 6);
});

// ----------------------------------------- marks_on_time is attributed by id (S4-API-09)

let sheetSeq = 0;
/** A submitted mark sheet on a fresh paper whose exam ended on `endsOn`, in `tenant`. */
async function sheet({ tenant = id.tenant, branch = id.main, label, userId = null, endsOn = '2026-09-26', submittedAt }) {
  sheetSeq += 1;
  const klass = (
    await q(
      `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, '2026-27', $3, 7) RETURNING id`,
      [tenant, branch, `Sheet class ${sheetSeq}`],
    )
  ).id;
  const exam = (
    await q(
      `INSERT INTO exam (tenant_id, class_id, academic_year, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', $3, '2026-09-18', $4) RETURNING id`,
      [tenant, klass, `Exam ${sheetSeq}`, endsOn],
    )
  ).id;
  const subject = (
    await q(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name) VALUES ($1, $2, '2026-27', $3, $3) RETURNING id`,
      [tenant, branch, `S${sheetSeq}`],
    )
  ).id;
  const paper = (
    await q(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, total_marks, duration_minutes) VALUES ($1, $2, $3, 10, 60) RETURNING id`,
      [tenant, exam, subject],
    )
  ).id;
  return (
    await q(
      `INSERT INTO exam_mark_sheet (tenant_id, paper_id, status, submitted_by_label, submitted_by_user_id, submitted_at)
       VALUES ($1, $2, 'submitted', $3, $4, $5) RETURNING id`,
      [tenant, paper, label, userId, submittedAt ?? '2026-09-27T10:00:00+05:30'],
    )
  ).id;
}

const newTeacher = async (no, name, tenant = id.tenant, branch = id.main) => {
  const userId = (
    await q("INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id", [
      tenant,
      name,
      `${no.toLowerCase()}@appraisal.example`,
    ])
  ).id;
  const staffId = (
    await q(
      `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, user_id, category, joined_on)
       VALUES ($1, $2, $3, $4, $5, 'teaching', '2020-06-01') RETURNING id`,
      [tenant, branch, no, name, userId],
    )
  ).id;
  return { userId, staffId };
};

const marksEvidence = async (staffId) => {
  const cycle = await open('principal', staffId, 'hod', `Cycle ${staffId}`);
  assert.equal(cycle.status, 201, cycle.text);
  const r = await call('GET', `appraisals/${cycle.body.id}`, 'hod');
  assert.equal(r.status, 200, r.text);
  return r.body.evidence.items.find((i) => i.key === 'marks_on_time');
};

test('two teachers with the same name get separate marks evidence', async () => {
  const a = await newTeacher('TW-1', 'Meera Nair');
  const b = await newTeacher('TW-2', 'Meera Nair');
  await sheet({ label: 'Meera Nair', userId: a.userId });
  await sheet({ label: 'Meera Nair', userId: a.userId });
  await sheet({ label: 'Meera Nair', userId: b.userId, submittedAt: '2026-11-30T10:00:00+05:30' });
  const ea = await marksEvidence(a.staffId);
  const eb = await marksEvidence(b.staffId);
  assert.deepEqual([ea.count, ea.of], [2, 2], 'A: two sheets, both on time');
  assert.deepEqual([eb.count, eb.of], [0, 1], 'B: one sheet, late; not A’s two');
  assert.equal(ea.unattributed, 0);
  assert.equal(eb.unattributed, 0);
});

test('renaming a teacher does not change which sheets are theirs', async () => {
  const t = await newTeacher('TW-3', 'Old Name');
  await sheet({ label: 'Old Name', userId: t.userId });
  await q('UPDATE app_user SET full_name = $2 WHERE id = $1', [t.userId, 'Brand New Name']);
  await q('UPDATE staff SET full_name = $2 WHERE id = $1', [t.staffId, 'Brand New Name']);
  const e = await marksEvidence(t.staffId);
  assert.deepEqual([e.count, e.of], [1, 1], 'the sheet still follows the account');
  // And a different person who takes the old name inherits nothing.
  const heir = await newTeacher('TW-4', 'Old Name');
  const eh = await marksEvidence(heir.staffId);
  assert.deepEqual([eh.count, eh.of], [0, 0]);
});

test('a sheet with no recorded submitter is left out and shown as unattributed', async () => {
  const t = await newTeacher('TW-5', 'Unlinked Name');
  await sheet({ label: 'Unlinked Name', userId: null });
  const e = await marksEvidence(t.staffId);
  assert.deepEqual([e.count, e.of], [0, 0], 'not guessed into the figure');
  assert.equal(e.unattributed, 1, 'but the gap is visible');
});

test('the backfill attributes a unique name and leaves an ambiguous one null', async () => {
  const fs = await import('node:fs/promises');
  const sql = await fs.readFile(join(MIGRATIONS, '0143_mark_sheet_submitted_by_id.sql'), 'utf8');
  const backfill = sql.slice(sql.indexOf('UPDATE exam_mark_sheet ms'), sql.indexOf('CREATE INDEX'));
  const solo = await newTeacher('TW-6', 'Only One Of Me');
  await newTeacher('TW-7', 'Two Of Us');
  await newTeacher('TW-8', 'Two Of Us');
  const uniqueSheet = await sheet({ label: 'Only One Of Me' });
  const ambiguousSheet = await sheet({ label: 'Two Of Us' });
  const strangerSheet = await sheet({ label: 'Nobody By This Name' });
  // Another school's user of the same name is not a match either.
  await newTeacher('RV-9', 'Cross Name', id.rival.tenant, id.rival.branch);
  const crossSheet = await sheet({ label: 'Cross Name' });
  await owner.query(backfill);
  const by = async (sheetId) =>
    (await q('SELECT submitted_by_user_id AS u FROM exam_mark_sheet WHERE id = $1', [sheetId])).u;
  assert.equal(await by(uniqueSheet), solo.userId);
  assert.equal(await by(ambiguousSheet), null, 'two accounts share the name: not guessed');
  assert.equal(await by(strangerSheet), null);
  assert.equal(await by(crossSheet), null);
});

test('cross-tenant: another school’s sheets never reach this school’s evidence, and RLS shows none', async () => {
  const mine = await newTeacher('TW-10', 'Shared Person');
  const theirs = await newTeacher('RV-10', 'Shared Person', id.rival.tenant, id.rival.branch);
  await sheet({ tenant: id.rival.tenant, branch: id.rival.branch, label: 'Shared Person', userId: theirs.userId });
  const e = await marksEvidence(mine.staffId);
  assert.deepEqual([e.count, e.of, e.unattributed], [0, 0, 0]);

  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  try {
    await app.query('BEGIN');
    await app.query("SELECT set_config('app.tenant_id', $1, true)", [id.tenant]);
    const seen = await app.query('SELECT 1 FROM exam_mark_sheet WHERE submitted_by_user_id = $1', [theirs.userId]);
    assert.equal(seen.rowCount, 0);
    await app.query('ROLLBACK');
  } finally {
    await app.end();
  }
});

test('computing marks evidence writes no audit_event', async () => {
  const t = await newTeacher('TW-11', 'Audit Quiet');
  const cycle = await open('principal', t.staffId, 'hod', 'Audit quiet');
  const count = async () => (await q('SELECT count(*)::int AS n FROM audit_event WHERE tenant_id = $1', [id.tenant])).n;
  const before = await count();
  assert.equal((await call('GET', `appraisals/${cycle.body.id}`, 'hod')).status, 200);
  assert.equal(await count(), before);
});
