import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * The platform tenant, and the record of support opening a school.
 *
 * This is the part of the schema that can reach every school, so the
 * tests are about the limits rather than the feature: there is one
 * platform tenant and not two, a grant cannot be deleted, a school
 * sees its own grants and no other school's, and the one function
 * that crosses tenants returns school names and nothing else.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_platform_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
let db;
let app;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();

  const appUrl = new URL(url.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
});

test.after(async () => {
  await app?.end();
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
const school = async (name) => {
  n += 1;
  const { rows } = await db.query(
    'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
    [`sch-${n}-${Date.now().toString(36)}`, name],
  );
  return rows[0].id;
};

const grant = (tenantId, over = {}) =>
  db.query(
    `INSERT INTO impersonation_grant
       (tenant_id, operator_user_id, operator_label, reason, expires_at, ended_at)
     VALUES ($1, $2, $3, $4, now() + ($5 || ' minutes')::interval, $6) RETURNING id`,
    [
      tenantId,
      over.operator ?? randomUUID(),
      'label' in over ? over.label : 'Gowtham (platform support)',
      'reason' in over ? over.reason : 'Fee structure showing the wrong total, ticket 412.',
      String(over.minutes ?? 60),
      over.endedAt ?? null,
    ],
  );

// ------------------------------------------------------- the platform tenant

test('a tenant is a school unless it says otherwise', async () => {
  const id = await school('Greenwood Public');
  const { rows } = await db.query('SELECT kind FROM tenant WHERE id = $1', [id]);
  assert.equal(rows[0].kind, 'school');
});

test('there is one platform tenant, and there cannot be two', async () => {
  /*
   * Two would mean two sets of people who can reach every school, and
   * that is the kind of thing that gets discovered rather than
   * decided.
   */
  await db.query(
    "INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform')",
  );
  await assert.rejects(
    db.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform-2', 'Also us', 'platform')"),
    /tenant_one_platform/,
  );
});

test('a kind outside the two is refused', async () => {
  await assert.rejects(
    db.query("INSERT INTO tenant (slug, name, kind) VALUES ('vendor-1', 'A vendor', 'vendor')"),
    /tenant_kind_known/,
  );
});

// ------------------------------------------------------------- the grant

test('a support session says who, why, and until when', async () => {
  const id = await school('Riverdale High');
  const { rows } = await grant(id);
  const got = await db.query(
    'SELECT reason, operator_label, expires_at > now() AS live FROM impersonation_grant WHERE id = $1',
    [rows[0].id],
  );
  assert.match(got.rows[0].reason, /ticket 412/);
  assert.equal(got.rows[0].live, true);
});

test('a session with no stated reason is refused', async () => {
  // The one with no reason is the one nobody can justify afterwards.
  const id = await school('No Reason School');
  await assert.rejects(grant(id, { reason: '   ' }), /impersonation_grant_reason_present/);
});

test('an operator with no name is refused too', async () => {
  // An id alone is unreadable in a record whose whole purpose is being
  // read by a head teacher a year later.
  const id = await school('No Name School');
  await assert.rejects(grant(id, { label: '' }), /impersonation_grant_label_present/);
});

test('a session cannot expire before it began', async () => {
  const id = await school('Backwards School');
  await assert.rejects(
    db.query(
      `INSERT INTO impersonation_grant
         (tenant_id, operator_user_id, operator_label, reason, started_at, expires_at)
       VALUES ($1, $2, 'Someone', 'A reason', now(), now() - interval '1 minute')`,
      [id, randomUUID()],
    ),
    /impersonation_grant_expires_after_it_starts/,
  );
});

test('ending a session early is an update, and the row stays', async () => {
  /*
   * The reason this is a row and not a claim in a token. A token that
   * said "may act in this school until 14:35" is valid until 14:35
   * wherever it has got to; a row can be ended now.
   */
  const id = await school('Ended Early School');
  const { rows } = await grant(id);

  await db.query(
    `UPDATE impersonation_grant SET ended_at = now(), ended_reason = 'Finished' WHERE id = $1`,
    [rows[0].id],
  );

  const got = await db.query(
    'SELECT ended_at, ended_reason FROM impersonation_grant WHERE id = $1',
    [rows[0].id],
  );
  assert.ok(got.rows[0].ended_at);
  assert.equal(got.rows[0].ended_reason, 'Finished');
});

test('a school sees the sessions in its own data and no other school’s', async () => {
  const mine = await school('Mine');
  const theirs = await school('Theirs');
  await grant(mine, { reason: 'Mine, ticket 1.' });
  await grant(theirs, { reason: 'Theirs, ticket 2.' });

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', mine]);
  const { rows } = await app.query('SELECT reason FROM impersonation_grant');
  await app.query('ROLLBACK');

  assert.deepEqual(
    rows.map((r) => r.reason),
    ['Mine, ticket 1.'],
  );
});

test('the application cannot delete a support session', async () => {
  // "Show me every time somebody from the platform was in our data" is
  // the question this table answers.
  const id = await school('Undeletable');
  await grant(id);

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', id]);
  await assert.rejects(app.query('DELETE FROM impersonation_grant'), /permission denied/);
  await app.query('ROLLBACK');
});

// ------------------------------------------------------- the school list

test('an operator can list the schools, and learns nothing else about them', async () => {
  /*
   * The third and last exception to "every statement declares its
   * tenant". Support cannot choose a school to open without seeing
   * the schools, and row level security correctly shows them none.
   */
  const { rows } = await app.query('SELECT * FROM app_list_schools()');
  assert.ok(rows.length >= 2);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['created_at', 'id', 'name', 'slug']);
});

test('the platform itself is not in the list', async () => {
  // It is not a school, and offering it as one would invite somebody
  // to open it.
  const { rows } = await app.query('SELECT slug FROM app_list_schools()');
  assert.ok(!rows.some((r) => r.slug === 'platform'));
});

test('the list is the only thing it will do', async () => {
  // A SECURITY DEFINER function is a hole by construction, so the
  // test that matters is what it refuses to be used for.
  await assert.rejects(app.query("SELECT * FROM app_list_schools('x')"), /does not exist/);

  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', randomUUID()]);
  const { rows } = await app.query('SELECT count(*)::int AS n FROM student');
  await app.query('ROLLBACK');
  // Nothing about the function widens what else a session can read.
  assert.equal(rows[0].n, 0);
});

// ------------------------------------------------------- integrations (S4-PLT-23)

const platformWithBranch = async () => {
  let { rows } = await db.query("SELECT id FROM tenant WHERE kind = 'platform'");
  if (!rows[0]) {
    ({ rows } = await db.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'AI School', 'platform') RETURNING id"));
  }
  const id = rows[0].id;
  await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'HQ') ON CONFLICT DO NOTHING", [id]);
  const branch = (await db.query('SELECT id FROM branch WHERE tenant_id = $1 LIMIT 1', [id])).rows[0].id;
  return { id, branch };
};

test('an integration pause is the platform’s: a school reads none of it', async () => {
  const platform = await platformWithBranch();
  await db.query(
    `INSERT INTO platform_integration (tenant_id, branch_id, key, paused, note, updated_by_label)
     VALUES ($1, $2, 'whatsapp', true, 'BSP account: ops', 'Ops') ON CONFLICT (tenant_id, key) DO UPDATE SET paused = true`,
    [platform.id, platform.branch],
  );
  const read = async (tenantId) => {
    await app.query('BEGIN');
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    const { rows } = await app.query('SELECT key, paused FROM platform_integration');
    await app.query('ROLLBACK');
    return rows;
  };
  assert.deepEqual(await read(platform.id), [{ key: 'whatsapp', paused: true }]);
  assert.deepEqual(await read(await school('Curious')), []);
});

test('an integration row cannot be filed in a school, nor carry a half-recorded test', async () => {
  const id = await school('Not the platform');
  const { rows } = await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id]);
  await assert.rejects(
    db.query("INSERT INTO platform_integration (tenant_id, branch_id, key, updated_by_label) VALUES ($1, $2, 'sms', 'x')", [id, rows[0].id]),
  );
  const platform = await platformWithBranch();
  await assert.rejects(
    db.query(
      "INSERT INTO platform_integration (tenant_id, branch_id, key, last_test_at, updated_by_label) VALUES ($1, $2, 'video', now(), 'x')",
      [platform.id, platform.branch],
    ),
    /platform_integration_test_whole/,
  );
});

// ------------------------------------------------------- system health (S4-PLT-24)

const asTenant = async (tenantId, sql, params = []) => {
  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
  try {
    return (await app.query(sql, params)).rows;
  } finally {
    await app.query('ROLLBACK');
  }
};

test('stuck work: counted per school for the platform, and nothing at all for a school', async () => {
  const platform = await platformWithBranch();
  const slow = await school('Slow Deciders');
  const prompt = await school('Prompt Deciders');
  const propose = (tenantId, daysOld) =>
    db.query(
      `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model, created_at)
       VALUES ($1, 'risk', 'student', $2, '{}', '[{"source":"test"}]', 'test', now() - ($3 || ' days')::interval)`,
      [tenantId, randomUUID(), String(daysOld)],
    );
  await propose(slow, 9);
  await propose(slow, 8);
  await propose(prompt, 1);

  const rows = await asTenant(platform.id, "SELECT tenant_name, queue, stuck::int, failed::int FROM app_platform_stuck_work() WHERE queue = 'proposals'");
  const slowRow = rows.find((r) => r.tenant_name === 'Slow Deciders');
  assert.deepEqual(slowRow, { tenant_name: 'Slow Deciders', queue: 'proposals', stuck: 2, failed: 0 });
  assert.ok(!rows.some((r) => r.tenant_name === 'Prompt Deciders'), 'a day-old proposal is not stuck');

  assert.deepEqual(await asTenant(slow, 'SELECT * FROM app_platform_stuck_work()'), [], 'a school learns nothing');
});

test('health history is the platform’s, appended to and never edited', async () => {
  const platform = await platformWithBranch();
  await db.query(
    "INSERT INTO platform_health_event (tenant_id, branch_id, check_key, state, detail) VALUES ($1, $2, 'database', 'down', 'gone')",
    [platform.id, platform.branch],
  );
  assert.ok((await asTenant(platform.id, 'SELECT check_key FROM platform_health_event')).length >= 1);
  assert.deepEqual(await asTenant(await school('Nosy'), 'SELECT * FROM platform_health_event'), []);
  await assert.rejects(asTenant(platform.id, "UPDATE platform_health_event SET state = 'ok'"), /permission denied/);
  await assert.rejects(asTenant(platform.id, 'DELETE FROM platform_health_event'), /permission denied/);
  await assert.rejects(
    db.query("INSERT INTO platform_health_event (tenant_id, branch_id, check_key, state) VALUES ($1, $2, 'database', 'sideways')", [platform.id, platform.branch]),
    /platform_health_event_state_known/,
  );
});

test('the schema version is one number, readable without the migration ledger', async () => {
  const [{ v }] = await asTenant(randomUUID(), 'SELECT app_schema_version() AS v');
  assert.match(v, /^\d{4}$/);
  await assert.rejects(asTenant(randomUUID(), 'SELECT * FROM schema_migration'), /permission denied/);
});

// ------------------------------------------------------- app versions (S4-PLT-25)

test('app builds: counted per app and build across schools, for the platform only; odd builds left out', async () => {
  const platform = await platformWithBranch();
  const phone = async (tenantId, flavour, build, daysAgo = 0) => {
    const { rows } = await db.query(
      "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Parent', $2) RETURNING id",
      [tenantId, `p-${randomUUID()}@example.in`],
    );
    await db.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token, app_flavour, app_version, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() - ($7 || ' days')::interval)`,
      [tenantId, rows[0].id, randomUUID(), randomUUID(), flavour, build, String(daysAgo)],
    );
  };
  const one = await school('Builds One');
  const two = await school('Builds Two');
  await phone(one, 'parent', '58');
  await phone(two, 'parent', '58', 30);
  await phone(one, 'parent', '49');
  await phone(one, 'parent', '1.2.3');

  const rows = await asTenant(platform.id, "SELECT build, devices::int, active_7d::int, schools::int FROM app_platform_app_builds() WHERE flavour = 'parent' ORDER BY build DESC");
  assert.deepEqual(rows.filter((r) => [58, 49].includes(r.build)), [
    { build: 58, devices: 2, active_7d: 1, schools: 2 },
    { build: 49, devices: 1, active_7d: 1, schools: 1 },
  ]);
  assert.deepEqual(await asTenant(one, 'SELECT * FROM app_platform_app_builds()'), [], 'a school learns nothing');
});

// ------------------------------------------------------- onboarding (S4-PLT-26)

test('onboarding: a school’s setup counted and first-dated for the platform; a school learns nothing', async () => {
  const platform = await platformWithBranch();
  const id = await school('Setting Up');
  const { rows: [branch] } = await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id]);
  await db.query(
    "INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal, created_at) VALUES ($1, $2, '2026-27', 'Class 1', 1, '2026-10-02T00:00:00Z')",
    [id, branch.id],
  );
  const [row] = await asTenant(platform.id, 'SELECT * FROM app_platform_onboarding() WHERE id = $1', [id]);
  assert.equal(row.has_profile, false);
  assert.equal(Number(row.classes), 1);
  assert.equal(Number(row.sections), 0);
  assert.equal(row.first_class_at.toISOString(), '2026-10-02T00:00:00.000Z');
  assert.equal(Number(row.students), 0);
  assert.equal(row.first_sign_in_at, null);
  assert.deepEqual(await asTenant(id, 'SELECT * FROM app_platform_onboarding()'), []);
});

// ------------------------------------------------------- one-school notices (S4-PLT-27)

test('a notice to one school is seen by that school only; one to every school by all', async () => {
  const platform = await platformWithBranch();
  const one = await school('Reminded School');
  const other = await school('Other School');
  await db.query(
    `INSERT INTO platform_announcement (tenant_id, branch_id, title, body, created_by_label, school_id)
     VALUES ($1, $2, 'Your plan renews soon', 'Renew by the 20th.', 'Ops', $3),
            ($1, $2, 'Maintenance tonight', 'Down 1-2 am.', 'Ops', NULL)`,
    [platform.id, platform.branch, one],
  );
  const titles = async (id) => (await asTenant(id, 'SELECT title FROM app_live_announcements()')).map((r) => r.title).sort();
  assert.ok((await titles(one)).includes('Your plan renews soon'));
  assert.ok((await titles(one)).includes('Maintenance tonight'));
  assert.ok(!(await titles(other)).includes('Your plan renews soon'), 'no other school sees it');
  assert.ok((await titles(other)).includes('Maintenance tonight'));
});

test('renewal outreach is the platform’s, and never edited', async () => {
  const platform = await platformWithBranch();
  const id = await school('Touched');
  await db.query(
    "INSERT INTO platform_renewal_touch (tenant_id, branch_id, school_id, renewal_on, outcome, by_label) VALUES ($1, $2, $3, '2027-01-01', 'contacted', 'Ops')",
    [platform.id, platform.branch, id],
  );
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_renewal_touch'), []);
  await assert.rejects(asTenant(platform.id, "UPDATE platform_renewal_touch SET outcome = 'lost'"), /permission denied/);
  await assert.rejects(
    db.query("INSERT INTO platform_renewal_touch (tenant_id, branch_id, school_id, renewal_on, outcome, by_label) VALUES ($1, $2, $3, '2027-01-01', 'note', 'Ops')", [platform.id, platform.branch, id]),
    /note_for_a_note/,
  );
});

// ------------------------------------------------------- rollover (S4-PLT-28)

test('rollover: children in next year’s sections, this year’s, and none; platform only', async () => {
  const platform = await platformWithBranch();
  const id = await school('Rolling Over');
  const { rows: [branch] } = await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [id]);
  const section = async (year) => {
    const { rows: [c] } = await db.query("INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal) VALUES ($1, $2, $3, 'Class 2', 2) RETURNING id", [id, branch.id, year]);
    const { rows: [s] } = await db.query("INSERT INTO section (tenant_id, class_id, name) VALUES ($1, $2, 'A') RETURNING id", [id, c.id]);
    return s.id;
  };
  const now = await section('2026-27');
  const next = await section('2027-28');
  const child = (sectionId, n) =>
    db.query(
      "INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id) VALUES ($1, $2, $3, 'Child', $4)",
      [id, branch.id, `A-${randomUUID().slice(0, 8)}-${n}`, sectionId],
    );
  await child(now, 1);
  await child(next, 2);
  await child(next, 3);
  await child(null, 4);
  const [row] = await asTenant(platform.id, "SELECT * FROM app_platform_rollover('2026-27', '2027-28') WHERE id = $1", [id]);
  assert.deepEqual(
    { classes_next: Number(row.classes_next), sections_next: Number(row.sections_next), enrolled: Number(row.enrolled), in_next: Number(row.in_next), in_now: Number(row.in_now), unplaced: Number(row.unplaced) },
    { classes_next: 1, sections_next: 1, enrolled: 4, in_next: 2, in_now: 1, unplaced: 1 },
  );
  assert.deepEqual(await asTenant(id, "SELECT * FROM app_platform_rollover('2026-27', '2027-28')"), []);
});

// ------------------------------------------------------- import log (S4-PLT-29)

test('the import log is the platform’s, never edited, and needs a reason', async () => {
  const platform = await platformWithBranch();
  const id = await school('Imported Into');
  await db.query(
    "INSERT INTO platform_import (tenant_id, branch_id, school_id, kind, rows_in, created, reason, by_label) VALUES ($1, $2, $3, 'staff', 3, 3, 'Onboarding: the staff list', 'Ops')",
    [platform.id, platform.branch, id],
  );
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_import'), []);
  await assert.rejects(asTenant(platform.id, 'UPDATE platform_import SET created = 0'), /permission denied/);
  await assert.rejects(
    db.query("INSERT INTO platform_import (tenant_id, branch_id, school_id, kind, rows_in, created, reason, by_label) VALUES ($1, $2, $3, 'staff', 1, 1, 'x', 'Ops')", [platform.id, platform.branch, id]),
    /platform_import_reason_present/,
  );
});

// ------------------------------------------------------- message usage (S4-PLT-30)

test('message usage: texts in billed segments, WhatsApp and push sent, failures apart; platform only', async () => {
  const platform = await platformWithBranch();
  const id = await school('Chatty School');
  const text = (body, status) =>
    db.query(
      `INSERT INTO sms_message (tenant_id, body, to_phone, idempotency_key, status, sent_at, failure)
       VALUES ($1, $2, '+919800000001', $3, $4, CASE WHEN $4 IN ('sent', 'delivered') THEN now() END, CASE WHEN $4 = 'failed' THEN 'provider said no' END)`,
      [id, body, randomUUID(), status],
    );
  await text('Fees due on the 10th.', 'sent'); // 1 segment
  await text('x'.repeat(200), 'delivered'); // 2 segments of 153
  await text('शुल्क 10 तारीख तक देय है।'.repeat(3), 'sent'); // non-Latin, over 70: 2 segments of 67
  await text('Never left.', 'failed');
  const { rows: [user] } = await db.query("INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'Parent', $2) RETURNING id", [id, `p-${randomUUID()}@example.in`]);
  const note = (channel, status) =>
    db.query(
      `INSERT INTO notification (tenant_id, user_id, event_kind, channel, idempotency_key, status, sent_at, failure)
       VALUES ($1, $2, 'fee_due', $3, $4, $5, CASE WHEN $5 = 'sent' THEN now() END, CASE WHEN $5 = 'failed' THEN 'provider said no' END)`,
      [id, user.id, channel, randomUUID(), status],
    );
  await note('whatsapp', 'sent');
  await note('whatsapp', 'failed');
  await note('push', 'sent');

  const [row] = await asTenant(
    platform.id,
    "SELECT sms::int, sms_segments::int, sms_failed::int, whatsapp::int, whatsapp_failed::int, push::int FROM app_platform_message_usage(now() - interval '1 day', now() + interval '1 day') WHERE tenant_id = $1",
    [id],
  );
  assert.deepEqual(row, { sms: 3, sms_segments: 5, sms_failed: 1, whatsapp: 1, whatsapp_failed: 1, push: 1 });
  assert.deepEqual(await asTenant(id, "SELECT * FROM app_platform_message_usage(now() - interval '1 day', now())"), []);
});

// ------------------------------------------------------- find a person (S4-PLT-31)

test('find a person: an exact phone or email across schools, for the platform only, never a partial', async () => {
  const platform = await platformWithBranch();
  const one = await school('Finder One');
  const two = await school('Finder Two');
  const phone = `+9198${String(Date.now()).slice(-8)}`;
  for (const id of [one, two]) {
    await db.query("INSERT INTO app_user (tenant_id, full_name, phone, email) VALUES ($1, 'Priya Iyer', $2, $3)", [id, phone, `priya-${id}@example.in`]);
  }
  const byPhone = await asTenant(platform.id, 'SELECT school FROM app_platform_find_person($1, NULL)', [phone]);
  assert.deepEqual(byPhone.map((r) => r.school).sort(), ['Finder One', 'Finder Two']);
  const byEmail = await asTenant(platform.id, 'SELECT school FROM app_platform_find_person(NULL, $1)', [`PRIYA-${one}@Example.IN`]);
  assert.deepEqual(byEmail.map((r) => r.school), ['Finder One'], 'email matched without regard to case');
  assert.deepEqual(await asTenant(platform.id, 'SELECT * FROM app_platform_find_person($1, NULL)', [phone.slice(0, -2)]), [], 'never part of a number');
  assert.deepEqual(await asTenant(one, 'SELECT * FROM app_platform_find_person($1, NULL)', [phone]), [], 'a school learns nothing');
});

// ------------------------------------------------------- overdue follow-up (S4-PLT-32)

test('overdue follow-up: the platform’s policy and log; a snooze says why; a school reads none of it', async () => {
  const platform = await platformWithBranch();
  const id = await school('Owing School');
  await assert.rejects(
    db.query("INSERT INTO platform_dunning_policy (tenant_id, branch_id, remind_after_days, suspend_after_days, updated_by_label) VALUES ($1, $2, 10, 5, 'Ops')", [platform.id, platform.branch]),
    /platform_dunning_policy_days_sane/,
  );
  await db.query(
    "INSERT INTO platform_dunning_event (tenant_id, branch_id, school_id, kind, overdue_paise, days_overdue, by_label) VALUES ($1, $2, $3, 'reminded', 400000, 12, 'Ops')",
    [platform.id, platform.branch, id],
  );
  await assert.rejects(
    db.query(
      "INSERT INTO platform_dunning_event (tenant_id, branch_id, school_id, kind, overdue_paise, days_overdue, snooze_until, by_label) VALUES ($1, $2, $3, 'snoozed', 1, 1, now() + interval '7 days', 'Ops')",
      [platform.id, platform.branch, id],
    ),
    /snooze_says_why/,
  );
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_dunning_event'), []);
  await assert.rejects(asTenant(platform.id, 'DELETE FROM platform_dunning_event'), /permission denied/);
});

// ------------------------------------------------------- support times (S4-PLT-33)

test('support: a ticket is rated only once closed, 1 to 5; times are the platform’s to read', async () => {
  const platform = await platformWithBranch();
  const id = await school('Asking School');
  const { rows: [t] } = await db.query(
    "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 1, 'Help', $2, 'Head') RETURNING id",
    [id, randomUUID()],
  );
  await assert.rejects(db.query('UPDATE support_ticket SET rating = 5, rated_at = now() WHERE id = $1', [t.id]), /support_ticket_rated_when_closed/);
  await db.query("UPDATE support_ticket SET status = 'closed', closed_at = now() WHERE id = $1", [t.id]);
  await assert.rejects(db.query('UPDATE support_ticket SET rating = 6, rated_at = now() WHERE id = $1', [t.id]), /support_ticket_rating_range/);
  await db.query('UPDATE support_ticket SET rating = 4, rated_at = now() WHERE id = $1', [t.id]);
  const rows = await asTenant(platform.id, "SELECT school, rating FROM app_platform_support_times(now() - interval '1 day', now() + interval '1 day') WHERE tenant_id = $1", [id]);
  assert.deepEqual(rows, [{ school: 'Asking School', rating: 4 }]);
  assert.deepEqual(await asTenant(id, "SELECT * FROM app_platform_support_times(now() - interval '1 day', now() + interval '1 day')"), []);
});

// ------------------------------------------------------- desk actions (S4-PLT-35)

test('support: only an operator writes an internal note; saved replies are the platform’s', async () => {
  const platform = await platformWithBranch();
  const id = await school('Noted School');
  const { rows: [t] } = await db.query(
    "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 1, 'Help', $2, 'Head') RETURNING id",
    [id, randomUUID()],
  );
  await db.query("INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body, internal) VALUES ($1, $2, 'operator', $3, 'Ops', 'Only us', true)", [id, t.id, randomUUID()]);
  await assert.rejects(
    db.query("INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body, internal) VALUES ($1, $2, 'school', $3, 'Head', 'Sneaky', true)", [id, t.id, randomUUID()]),
    /support_message_internal_is_operator/,
  );
  await db.query("INSERT INTO platform_support_reply (tenant_id, branch_id, title, body, updated_by_label) VALUES ($1, $2, 'Hi', 'Hello there', 'Ops')", [platform.id, platform.branch]);
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_support_reply'), []);
});

test('support times: an internal note is not a first reply', async () => {
  const platform = await platformWithBranch();
  const id = await school('Waiting School');
  const { rows: [t] } = await db.query(
    "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 1, 'Help', $2, 'Head') RETURNING id",
    [id, randomUUID()],
  );
  await db.query("INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body, internal) VALUES ($1, $2, 'operator', $3, 'Ops', 'Looking', true)", [id, t.id, randomUUID()]);
  const first = async () =>
    (await asTenant(platform.id, "SELECT first_reply_at FROM app_platform_support_times(now() - interval '1 day', now() + interval '1 day') WHERE ticket_id = $1", [t.id]))[0].first_reply_at;
  assert.equal(await first(), null, 'the school has heard nothing yet');
  await db.query("INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body) VALUES ($1, $2, 'operator', $3, 'Ops', 'Fixed')", [id, t.id, randomUUID()]);
  assert.ok(await first(), 'a reply the school reads counts');
});

// ------------------------------------------------------- board templates (S4-PLT-38)

test('templates and state holidays are the platform’s: a school reads none and cannot file one', async () => {
  const platform = await platformWithBranch();
  const id = await school('Templated');
  const body = JSON.stringify({ subjects: [], classes: [], grading: {}, terms: [] });
  await db.query(
    "INSERT INTO platform_board_template (tenant_id, branch_id, board, body, updated_by_label) VALUES ($1, $2, 'cbse', $3, 'Ops')",
    [platform.id, platform.branch, body],
  );
  await db.query(
    "INSERT INTO platform_state_holiday (tenant_id, branch_id, state_code, on_date, title, updated_by_label) VALUES ($1, $2, '33', '2027-01-15', 'Pongal', 'Ops')",
    [platform.id, platform.branch],
  );
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_board_template'), []);
  assert.deepEqual(await asTenant(id, 'SELECT * FROM platform_state_holiday'), []);
  assert.equal((await asTenant(platform.id, 'SELECT id FROM platform_state_holiday')).length, 1);
  await assert.rejects(
    db.query("INSERT INTO platform_board_template (tenant_id, branch_id, board, body, updated_by_label) VALUES ($1, $2, 'icse', '{}', 'Ops')", [platform.id, platform.branch]),
    /platform_board_template_body_shape/,
  );
  await assert.rejects(
    db.query("INSERT INTO platform_state_holiday (tenant_id, branch_id, state_code, on_date, title, updated_by_label) VALUES ($1, $2, '33', '2027-01-15', 'Again', 'Ops')", [platform.id, platform.branch]),
    /one_a_day/,
  );
  await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') ON CONFLICT DO NOTHING", [id]);
  await assert.rejects(
    db.query(
      "INSERT INTO platform_state_holiday (tenant_id, branch_id, state_code, on_date, title, updated_by_label) SELECT $1, id, '33', '2027-01-16', 'Mine', 'Head' FROM branch WHERE tenant_id = $1 LIMIT 1",
      [id],
    ),
    'a holiday template is never filed in a school',
  );
});

// ------------------------------------------------------- sales pipeline (S4-PLT-37)

test('leads are the platform’s: a school reads none; trial is a school, lost says why; moves never edited', async () => {
  const platform = await platformWithBranch();
  const trial = await school('Trial School');
  const lead = (stage, extra = {}) =>
    db.query(
      `INSERT INTO platform_lead (tenant_id, branch_id, school_name, source, stage, lost_reason, school_id, created_by)
       VALUES ($1, $2, 'Green Valley', 'website', $3, $4, $5, 'Ops') RETURNING id`,
      [platform.id, platform.branch, stage, extra.lostReason ?? null, extra.schoolId ?? null],
    );
  const { rows: [l] } = await lead('enquiry');
  await db.query(
    "INSERT INTO platform_lead_stage (tenant_id, branch_id, lead_id, to_stage, by_label) VALUES ($1, $2, $3, 'enquiry', 'Ops')",
    [platform.id, platform.branch, l.id],
  );
  assert.deepEqual(await asTenant(trial, 'SELECT * FROM platform_lead'), [], 'a school reads no lead');
  assert.deepEqual(await asTenant(trial, 'SELECT * FROM platform_lead_stage'), []);
  assert.equal((await asTenant(platform.id, 'SELECT id FROM platform_lead WHERE id = $1', [l.id])).length, 1);
  await assert.rejects(lead('trial'), /platform_lead_trial_is_a_school/);
  await lead('trial', { schoolId: trial });
  await assert.rejects(lead('lost'), /platform_lead_lost_says_why/);
  await assert.rejects(lead('enquiry', { lostReason: 'price' }), /platform_lead_lost_says_why/, 'an open lead has no lost reason');
  await assert.rejects(asTenant(platform.id, "UPDATE platform_lead_stage SET to_stage = 'won'"), /permission denied/);
  await db.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') ON CONFLICT DO NOTHING", [trial]);
  await assert.rejects(
    db.query(
      "INSERT INTO platform_lead (tenant_id, branch_id, school_name, source, created_by) SELECT $1, id, 'Wrong Place', 'call', 'Ops' FROM branch WHERE tenant_id = $1 LIMIT 1",
      [trial],
    ),
    'a lead is never filed in a school',
  );
});
