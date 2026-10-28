import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * GET /v1/me/context, over HTTP.
 *
 * The console cannot draw anything without this, and the part that matters is
 * the modules list: a nav rail offering Fees to somebody who will be refused
 * when they click it is a rail that lies.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_me_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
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
  await migrate({
    databaseUrl: ownerUrl.toString(),
    dir: join(HERE, '..', '..', '..', 'db', 'migrations'),
  });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  fixture = await build();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  for (const who of ['principal', 'teacher', 'newcomer']) {
    token[who] = await signIn(`${who}@context.example`);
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

async function signIn(email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'context-school', email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

const context = async (who) => {
  const response = await fetch(`${base}/v1/me/context`, {
    headers: who ? { authorization: `Bearer ${token[who]}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const moduleKeys = (body) => body.modules.map((m) => m.key).sort();

async function build() {
  const t = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('context-school', 'Context School') RETURNING id",
  );
  const tenantId = t.rows[0].id;

  const branch = {};
  for (const [code, name] of [
    ['MAIN', 'Anna Nagar Campus'],
    ['NORTH', 'Mogappair Campus'],
  ]) {
    const b = await owner.query(
      'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id',
      [tenantId, code, name],
    );
    branch[code] = b.rows[0].id;
  }

  // Two academic years, so "terms" is a list rather than a single row that
  // happens to look right.
  for (const [year, grade] of [
    ['2026-27', 8],
    ['2025-26', 7],
  ]) {
    await owner.query(
      'INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, branch.MAIN, year, `Grade ${grade}`, grade],
    );
  }

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const user = async (key, name) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
      [tenantId, name, `${key}@context.example`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };

  const people = {
    principal: await user('principal', 'Lakshmi Raghavan'),
    teacher: await user('teacher', 'Suresh Kamath'),
    // Signed in, holds nothing at all.
    newcomer: await user('newcomer', 'New Starter'),
  };

  const role = async (key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, key],
    );
    for (const [module, level] of Object.entries(cells)) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
        [tenantId, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };

  const roles = {
    principal: await role('principal', {
      student_records: 'W',
      fee_structure: 'A',
      transport: 'W',
      roles_audit: 'W',
    }),
    teacher: await role('class_teacher', { student_records: 'R', attendance: 'W' }),
    // Held alongside class_teacher, to prove the union takes the strongest.
    hod: await role('hod', { attendance: 'R', exams_grading: 'A' }),
  };

  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    tenantId,
    people.principal,
    roles.principal,
  ]);
  for (const roleId of [roles.teacher, roles.hod]) {
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
      [tenantId, people.teacher, roleId, branch.MAIN],
    );
  }

  return { tenantId, branch, people, roles };
}

// ------------------------------------------------------------------- access

test('no token is refused', async () => {
  const response = await fetch(`${base}/v1/me/context`);
  assert.equal(response.status, 401);
});

test('somebody who holds nothing still gets an answer', async () => {
  // Gating this on a module would mean a person with no modules could not be
  // told they have none, which is exactly the state a new account is in.
  const { status, body } = await context('newcomer');
  assert.equal(status, 200);
  assert.deepEqual(body.modules, []);
  assert.deepEqual(body.branches, []);
  assert.equal(body.allBranches, false);
  assert.equal(body.user.name, 'New Starter');
});

// -------------------------------------------------------------------- school

test('the school is named, for the rail', async () => {
  const { body } = await context('principal');
  assert.equal(body.school.name, 'Context School');
  assert.equal(body.school.slug, 'context-school');
});

test('nothing commercial is returned', async () => {
  // plan, mrr_paise and health_score live on the same row. A teacher's console
  // has no business knowing what their school pays.
  const { body } = await context('teacher');
  const serialised = JSON.stringify(body);
  for (const leak of ['plan', 'mrr', 'health', 'student_cap']) {
    assert.ok(!serialised.includes(leak), `${leak} reached the console`);
  }
});

// ------------------------------------------------------------------ campuses

test('a school-wide grant gets every campus, and says so', async () => {
  const { body } = await context('principal');
  assert.equal(body.allBranches, true);
  assert.deepEqual(
    body.branches.map((b) => b.code),
    ['MAIN', 'NORTH'],
  );
  // The flag is not "the list has more than one" - it is the absence of a
  // branch on the grant, which is what lets a header say "All campuses"
  // honestly rather than guessing.
  assert.equal(body.branches[0].name, 'Anna Nagar Campus');
});

test('a branch-scoped grant gets only that campus', async () => {
  const { body } = await context('teacher');
  assert.equal(body.allBranches, false);
  assert.deepEqual(
    body.branches.map((b) => b.code),
    ['MAIN'],
  );
});

test('a closed campus is not offered', async () => {
  await owner.query("UPDATE branch SET status = 'closed' WHERE id = $1", [fixture.branch.NORTH]);
  const { body } = await context('principal');
  assert.deepEqual(
    body.branches.map((b) => b.code),
    ['MAIN'],
  );
  await owner.query("UPDATE branch SET status = 'active' WHERE id = $1", [fixture.branch.NORTH]);
});

// --------------------------------------------------------------------- terms

test('terms are the academic years that exist, newest first', async () => {
  const { body } = await context('principal');
  assert.deepEqual(
    body.terms.map((t) => t.academicYear),
    ['2026-27', '2025-26'],
  );
  // Standing in for a term table that does not exist yet, and named so that a
  // header reads "Academic year · 2026-27" rather than repeating itself.
  assert.equal(body.terms[0].name, 'Academic year');
});

// ------------------------------------------------------------------- modules

test('the modules are what this person may actually reach', async () => {
  const principal = await context('principal');
  assert.deepEqual(moduleKeys(principal.body), [
    'fee_structure',
    'roles_audit',
    'student_records',
    'transport',
  ]);

  const teacher = await context('teacher');
  assert.deepEqual(moduleKeys(teacher.body), ['attendance', 'exams_grading', 'student_records']);
  // Nothing the other person has: a rail built from this cannot offer Fees to
  // someone who would be refused.
  assert.ok(!moduleKeys(teacher.body).includes('fee_structure'));
});

test('two roles give the strongest level, not the first one found', async () => {
  const { body } = await context('teacher');
  // class_teacher has R on attendance, hod has R too; hod has A on exams.
  const level = (key) => body.modules.find((m) => m.key === key)?.level;
  assert.equal(level('attendance'), 'W', 'class_teacher writes attendance');
  assert.equal(level('exams_grading'), 'A');
});

test('a module the school has not bought disappears from the list', async () => {
  await owner.query('UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1', [
    fixture.tenantId,
    JSON.stringify(['student_records', 'attendance']),
  ]);

  const { body } = await context('principal');
  // The matrix is untouched - the principal still approves fees - but the
  // school does not have the module, so there is nothing to draw.
  assert.deepEqual(moduleKeys(body), ['student_records']);

  await owner.query('UPDATE tenant SET modules_enabled = NULL WHERE id = $1', [fixture.tenantId]);
  const restored = await context('principal');
  assert.ok(moduleKeys(restored.body).includes('fee_structure'), 'the grant was never removed');
});

test('an expired grant contributes nothing', async () => {
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Former', 'former@context.example', 'active') RETURNING id",
    [fixture.tenantId],
  );
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, valid_from, valid_until)
     VALUES ($1, $2, $3, now() - interval '2 days', now() - interval '1 day')`,
    [fixture.tenantId, rows[0].id, fixture.roles.principal],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  await auth.setPassword(fixture.tenantId, rows[0].id, PASSWORD);

  token.former = await signIn('former@context.example');
  const { body } = await context('former');
  assert.deepEqual(body.modules, []);
});

test('a grant that narrows below its campus still names the campus', async () => {
  // Found live rather than here, which is why the test exists. A class
  // teacher's grant names a campus and then narrows to their own sections. The
  // sections are which students they reach; the campus is where they work, and
  // a header built from the student narrowing showed them no campus at all.
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Scoped Teacher', 'scoped@context.example', 'active') RETURNING id",
    [fixture.tenantId],
  );
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     VALUES ($1, $2, $3, $4, '{"own_sections": true}'::jsonb)`,
    [fixture.tenantId, rows[0].id, fixture.roles.teacher, fixture.branch.MAIN],
  );

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  await auth.setPassword(fixture.tenantId, rows[0].id, PASSWORD);

  token.scoped = await signIn('scoped@context.example');
  const { body } = await context('scoped');

  assert.deepEqual(
    body.branches.map((b) => b.code),
    ['MAIN'],
  );
  assert.equal(body.allBranches, false);
});

test('a parent narrowed to their own children belongs to their campus too', async () => {
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'A Parent', '+919000000123', 'active') RETURNING id",
    [fixture.tenantId],
  );
  await owner.query(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
     VALUES ($1, $2, $3, $4, '{"own_children": true}'::jsonb)`,
    [fixture.tenantId, rows[0].id, fixture.roles.teacher, fixture.branch.NORTH],
  );

  const { ScopeService } = await import('../dist/authz/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const scope = new ScopeService(new DatabaseService());
  const reach = await scope.branchReach(fixture.tenantId, rows[0].id);

  assert.deepEqual(reach.branchIds, [fixture.branch.NORTH]);
  assert.equal(reach.everyone, false);
});

// ------------------------------------------------------------------ children

/**
 * GET /v1/me/children, the parent app's child switcher. One login per family,
 * several children, and nothing about anybody else's.
 */
async function passwordUser(tenantId, name, email) {
  const { rows } = await owner.query(
    "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id",
    [tenantId, name, email],
  );
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  await auth.setPassword(tenantId, rows[0].id, PASSWORD);
  return rows[0].id;
}

async function pupil(tenantId, branchId, no, name, sectionId = null, status = 'enrolled') {
  const { rows } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id, status)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [tenantId, branchId, no, name, sectionId, status],
  );
  return rows[0].id;
}

async function guardian(tenantId, studentId, userId, relationship, primary = false) {
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
     VALUES ($1, $2, $3, $4, $5)`,
    [tenantId, studentId, userId, relationship, primary],
  );
}

const children = async (accessToken) => {
  const response = await fetch(`${base}/v1/me/children`, {
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

test('a guardian gets their own current children, and no one else’s', async () => {
  const t = fixture.tenantId;
  const parentId = await passwordUser(t, 'Meena Iyer', 'parent@context.example');

  const cls = await owner.query(
    "SELECT id FROM class WHERE tenant_id = $1 AND academic_year = '2026-27'",
    [t],
  );
  const sec = await owner.query(
    "INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id",
    [t, cls.rows[0].id],
  );

  const kavya = await pupil(t, fixture.branch.MAIN, 'ADM-K', 'Kavya Iyer', sec.rows[0].id);
  // Not placed in a section yet: still theirs, with no class to name.
  const arjun = await pupil(t, fixture.branch.NORTH, 'ADM-A', 'Arjun Iyer');
  // Left the school: nothing left to show.
  const former = await pupil(t, fixture.branch.MAIN, 'ADM-F', 'Former Iyer', null, 'alumni');
  // Somebody else's child, in the same section.
  await pupil(t, fixture.branch.MAIN, 'ADM-X', 'Someone Else', sec.rows[0].id);

  await guardian(t, kavya, parentId, 'Mother', true);
  await guardian(t, arjun, parentId, 'Mother');
  await guardian(t, former, parentId, 'Mother');

  token.parent = await signIn('parent@context.example');
  const { status, body } = await children(token.parent);

  assert.equal(status, 200);
  assert.deepEqual(
    body.map((c) => c.fullName),
    ['Arjun Iyer', 'Kavya Iyer'],
  );
  const k = body.find((c) => c.id === kavya);
  assert.equal(k.className, 'Grade 8');
  assert.equal(k.sectionName, 'A');
  assert.equal(k.branchName, 'Anna Nagar Campus');
  assert.equal(k.relationship, 'Mother');
  assert.equal(k.isPrimary, true);
  const a = body.find((c) => c.id === arjun);
  assert.equal(a.className, null);
  assert.equal(a.sectionName, null);
  assert.equal(a.branchName, 'Mogappair Campus');
  assert.equal(a.isPrimary, false);
  // Only what the switcher draws. The record itself is behind its own check.
  assert.deepEqual(Object.keys(k).sort(), [
    'admissionNo',
    'branchName',
    'className',
    'fullName',
    'id',
    'isPrimary',
    'relationship',
    'sectionName',
  ]);
});

test('somebody who is nobody’s guardian gets an empty list', async () => {
  const { status, body } = await children(token.teacher);
  assert.equal(status, 200);
  assert.deepEqual(body, []);
});

test('the children list needs a token', async () => {
  const { status } = await children(null);
  assert.equal(status, 401);
});

test('a guardian in another school sees only that school’s children', async () => {
  const other = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('context-other', 'Other School') RETURNING id",
  );
  const otherId = other.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Other Campus') RETURNING id",
    [otherId],
  );
  const parentId = await passwordUser(otherId, 'Other Parent', 'parent@context.example');
  const theirs = await pupil(otherId, b.rows[0].id, 'ADM-O', 'Other Child');
  await guardian(otherId, theirs, parentId, 'Father');

  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenantSlug: 'context-other',
      email: 'parent@context.example',
      password: PASSWORD,
    }),
  });
  assert.equal(response.status, 200);
  const { accessToken } = await response.json();

  const there = await children(accessToken);
  assert.deepEqual(
    there.body.map((c) => c.fullName),
    ['Other Child'],
  );

  // And the first school's parent, with the same email, still sees only theirs.
  const here = await children(token.parent);
  assert.ok(!here.body.some((c) => c.fullName === 'Other Child'));
});

// ------------------------------------------------------- the Claude add-on (S4-API-11)

const addonSwitch = (tenantId, enabled, at = 'now()') =>
  owner.query(
    `INSERT INTO ai_addon_switch (tenant_id, enabled, effective_from, reason, switched_by_label)
     VALUES ($1, $2, ${at}, 'test', 'ops')`,
    [tenantId, enabled],
  );

const spendFor = (tenantId, branchId, usd) =>
  owner.query(
    `INSERT INTO ai_proposal
       (tenant_id, branch_id, kind, entity_type, entity_id, payload, evidence, confidence, model,
        input_tokens, output_tokens, cost_usd)
     VALUES ($1, $2, 'paper', 'exam_paper', $3, '{"items":[]}', '[{"signal":"gap","detail":"x"}]', 0.8,
             'anthropic/claude-sonnet-5-5', 1000, 1000, $4)`,
    [tenantId, branchId, randomUUID(), usd],
  );

test('a teacher at a school with the add-on off is told it is off, and holds no claude_addon cell', async () => {
  const { body } = await context('teacher');
  assert.deepEqual(body.claudeAddon, { enabled: false, capReached: false });
  assert.ok(!moduleKeys(body).includes('claude_addon'));
});

test('the add-on on is the school’s fact: a teacher with no claude_addon cell is told, with nothing else', async () => {
  await addonSwitch(fixture.tenantId, true);
  const { body } = await context('teacher');
  assert.ok(!moduleKeys(body).includes('claude_addon'), 'still no cell');
  assert.deepEqual(body.claudeAddon, { enabled: true, capReached: false });
  assert.deepEqual((await context('newcomer')).body.claudeAddon, { enabled: true, capReached: false });
});

test('cap reached shows in the flag, and the cap and the spend are never sent', async () => {
  await owner.query(
    `INSERT INTO ai_addon_setting (tenant_id, claude_tier, monthly_cap_usd, updated_by_label)
     VALUES ($1, 'sonnet', 7.25, 'head')`,
    [fixture.tenantId],
  );
  await spendFor(fixture.tenantId, fixture.branch.MAIN, 3);
  assert.deepEqual((await context('teacher')).body.claudeAddon, { enabled: true, capReached: false });

  await spendFor(fixture.tenantId, fixture.branch.MAIN, 4.25);
  for (const who of ['teacher', 'principal', 'newcomer']) {
    const { body } = await context(who);
    assert.deepEqual(body.claudeAddon, { enabled: true, capReached: true }, who);
    const serialised = JSON.stringify(body);
    assert.ok(!serialised.includes('7.25'), `${who} was sent the cap`);
    assert.ok(!/spent|monthlyCap|cost/i.test(serialised), `${who} was sent a spend`);
  }
});

test('another school’s add-on never leaks: its flag is its own, both ways', async () => {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const other = (
    await owner.query("INSERT INTO tenant (slug, name) VALUES ('addon-other', 'Other School') RETURNING id")
  ).rows[0].id;
  const branch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [other])
  ).rows[0].id;
  const user = (
    await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, 'Other Teacher', 'teacher@addon-other.example', 'active') RETURNING id",
      [other],
    )
  ).rows[0].id;
  await auth.setPassword(other, user, PASSWORD);

  // Theirs: on, with no cap at all. Ours is on with its cap spent (above).
  await addonSwitch(other, true);
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: 'addon-other', email: 'teacher@addon-other.example', password: PASSWORD }),
  });
  assert.equal(response.status, 200);
  const { accessToken } = await response.json();
  const theirs = await fetch(`${base}/v1/me/context`, { headers: { authorization: `Bearer ${accessToken}` } });
  assert.deepEqual((await theirs.json()).claudeAddon, { enabled: true, capReached: false }, 'our spend is not theirs');

  // And the other way: they spend past a cap of their own; ours does not change.
  await owner.query(
    `INSERT INTO ai_addon_setting (tenant_id, claude_tier, monthly_cap_usd, updated_by_label) VALUES ($1, 'haiku', 1, 'x')`,
    [other],
  );
  await spendFor(other, branch, 5);
  const again = await fetch(`${base}/v1/me/context`, { headers: { authorization: `Bearer ${accessToken}` } });
  assert.deepEqual((await again.json()).claudeAddon, { enabled: true, capReached: true });
  assert.deepEqual((await context('teacher')).body.claudeAddon, { enabled: true, capReached: true });

  // Switch ours off: capReached is not reported for an add-on that is off, theirs stays on.
  await addonSwitch(fixture.tenantId, false, "now() + interval '1 millisecond'");
  await owner.query('SELECT pg_sleep(0.05)');
  assert.deepEqual((await context('teacher')).body.claudeAddon, { enabled: false, capReached: false });
  const last = await fetch(`${base}/v1/me/context`, { headers: { authorization: `Bearer ${accessToken}` } });
  assert.deepEqual((await last.json()).claudeAddon, { enabled: true, capReached: true });
});
