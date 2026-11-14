import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The database's own code, run by an owner that is not a superuser. S1-DAT-12.
 *
 * Every other test in this repository migrates as `postgres`, a superuser,
 * which bypasses row level security whatever a table says. So every SECURITY
 * DEFINER function - which runs as its owner, the role that ran the migration
 * - has only ever been tested by somebody for whom no policy exists. On RDS
 * the owner is the master user: not a superuser, and every table FORCEs row
 * level security, whose policies were written for campus_os_app alone. For an
 * owner no policy names, FORCE means no row at all - the admissions guard
 * found no allowed moves, the exam guards counted nothing and waved
 * everything through or refused everything, sign-in resolved no school, and
 * the AI service's audit write was refused.
 *
 * This file builds that database: an owner role with no SUPERUSER and no
 * BYPASSRLS (CREATEDB and CREATEROLE, as RDS's master has), the database
 * created OWNED by it, migrated BY it. Then it calls every SECURITY DEFINER
 * function the schema has, the way the API and the AI service do, and holds
 * each to what it is for. A catalogue walk makes a new one fail here until
 * somebody adds it.
 *
 * It is also the proof that a fresh production database migrates at all
 * (S1-DAT-13): the database starts empty and the owner applies every
 * migration, 0001 to the latest, with nothing lent to it. Until then 0042 -
 * which seeds the open learning tenant into `tenant`, where no policy lets
 * the owner write - needed BYPASSRLS granted for that one file. The migrator
 * now lifts FORCE on the two tables 0042 writes, inside its transaction only
 * (LIFTS_FORCE in packages/migrate), and this file grants nothing.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
const dbName = `campus_os_owner_${suffix}`;
const OWNER = `campus_os_owner_${suffix}`;
const OWNER_PASSWORD = `owner-${suffix}`;

/**
 * Every SECURITY DEFINER function in the schema, and so every piece of the
 * database's own code that runs as the owner. Adding one to a migration
 * without a test below fails 'every definer is exercised here'.
 */
const DEFINERS = [
  'admission_stage_guard()',
  'ai_proposal_needs_consent()',
  'ai_proposal_proposed()',
  'app_build_floor_for(text,uuid)',
  'app_careers_open_postings(boolean)',
  'app_careers_schools(boolean)',
  'app_creator_tenant_for_proved_email(text)',
  'app_creator_tenant_for_spent_code(text)',
  'app_list_schools()',
  'app_live_announcements()',
  'app_my_feature_flags()',
  'app_open_creator_tenant(text,text,text)',
  'app_platform_app_builds()',
  'app_platform_careers_postings(uuid,text,text,integer,integer,boolean)',
  'app_platform_careers_reports(uuid,text,integer,integer)',
  'app_platform_find_person(text,text)',
  'app_platform_message_usage(timestampwithtimezone,timestampwithtimezone)',
  'app_platform_nps(timestampwithtimezone)',
  'app_platform_onboarding()',
  'app_platform_open_school(text,text,text,text,text,integer)',
  'app_platform_rollover(text,text)',
  'app_platform_school_campuses()',
  'app_platform_school_places(uuid)',
  'app_platform_school_profile(uuid)',
  'app_platform_school_roster()',
  'app_platform_school_state_codes()',
  'app_platform_school_states()',
  'app_platform_school_students()',
  'app_platform_security_alerts()',
  'app_platform_set_school_status(uuid,text)',
  'app_platform_stuck_work()',
  'app_platform_support_queue(integer)',
  'app_platform_support_times(timestampwithtimezone,timestampwithtimezone)',
  'app_platform_tenant()',
  'app_resolve_payment(text,text)',
  'app_resolve_payment_attempt(text,text)',
  'app_resolve_store_checkout(text,text)',
  'app_resolve_tenant(text)',
  'app_resolve_video(text,text,text)',
  'app_schema_version()',
  'app_school_holds_data(uuid,text)',
  'app_tenant_plan_modules(uuid)',
  'careers_application_guard()',
  'exam_mark_lock_guard()',
  'exam_paper_item_seal_guard()',
  'exam_paper_seal_guard()',
  'tenant_plan_change_for_a_school()',
];

/** What the owner's own migrate() reported, and what was on disk. */
let migrated;
let files;

let admin; // superuser, in the harness database: fixtures only
let owner; // the owner role itself, for what its own policies let it see
let app; // campus_os_app, as the API connects
let ai; // campus_os_ai, as the AI service does (SET ROLE on a superuser session)

const A = {};
const B = {};

function urlFor(user, password) {
  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;
  if (user) {
    url.username = user;
    url.password = password;
  }
  return url.toString();
}

async function asking(connectionString, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** A committed transaction scoped to one tenant, the way the API writes. */
async function inTenant(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/** The same, rolled back: for what a test only needs to try. */
async function trying(client, tenantId, fn) {
  await client.query('BEGIN');
  try {
    if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

let n = 0;

/**
 * A school, with what the tests below need of it: a branch, a class with a
 * student, a subject and an exam, and a payment with a provider reference.
 * Written by the superuser - none of it fires a definer.
 */
async function school(t, slug) {
  n += 1;
  const stamp = `${n}${Date.now().toString(36)}`;
  const tenant = await admin.query(
    "INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id",
    [`${slug}-${stamp}`],
  );
  t.id = tenant.rows[0].id;
  t.slug = `${slug}-${stamp}`;

  await inTenant(admin, t.id, async (db) => {
    const branch = await db.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.id],
    );
    t.branch = branch.rows[0].id;

    const klass = await db.query(
      `INSERT INTO class (tenant_id, branch_id, name, academic_year, ordinal)
       VALUES ($1, $2, 'Grade 9', '2026-27', 9) RETURNING id`,
      [t.id, t.branch],
    );
    t.classId = klass.rows[0].id;

    const student = await db.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
       VALUES ($1, $2, $3, 'A Child', 'enrolled') RETURNING id`,
      [t.id, t.branch, `ADM-${stamp}`],
    );
    t.student = student.rows[0].id;

    const invoice = await db.query(
      `INSERT INTO invoice (tenant_id, branch_id, student_id, number, academic_year, due_on, status)
       VALUES ($1, $2, $3, $4, '2026-27', current_date + 7, 'issued') RETURNING id`,
      [t.id, t.branch, t.student, `INV-${stamp}`],
    );
    t.providerRef = `pay_${stamp}`;
    const payment = await db.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, amount_paise, method, status, provider, provider_ref,
          idempotency_key, transfer_account_ref)
       VALUES ($1, $2, $3, 100000, 'upi', 'pending', 'razorpay', $4, $5, $6) RETURNING id`,
      [t.id, t.branch, invoice.rows[0].id, t.providerRef, `k-${stamp}`, `acc_${stamp}`],
    );
    t.payment = payment.rows[0].id;
    // The captured attempt, as a capture webhook writes it (S2-PAY-07).
    t.attemptRef = `pay_attempt_${stamp}`;
    await db.query(
      `UPDATE payment SET provider_payload = jsonb_build_object('capture', jsonb_build_object('id', $2::text))
        WHERE id = $1`,
      [t.payment, t.attemptRef],
    );

    const exam = await db.query(
      `INSERT INTO exam (tenant_id, class_id, academic_year, term_label, name, starts_on, ends_on)
       VALUES ($1, $2, '2026-27', 'Term 2', 'Term 2', '2027-03-01', '2027-03-12') RETURNING id`,
      [t.id, t.classId],
    );
    t.exam = exam.rows[0].id;
    const subject = await db.query(
      `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
       VALUES ($1, $2, '2026-27', 'MATH', 'Mathematics', 1) RETURNING id`,
      [t.id, t.branch],
    );
    t.subject = subject.rows[0].id;
  });
}

/**
 * An application at enquiry, filed the way the API files one. The admissions
 * guard fires on the insert and runs as the owner, so this is under test too.
 */
async function application(t) {
  n += 1;
  return inTenant(app, t.id, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO admission_application
         (tenant_id, branch_id, reference, full_name, guardian_name, guardian_phone,
          seeking_class_id, stage)
       VALUES ($1, $2, $3, 'Aarav Sharma', 'Meera Sharma', '+919876500000', $4, 'enquiry')
       RETURNING id`,
      [t.id, t.branch, `APP-${n}-${Date.now().toString(36)}`, t.classId],
    );
    return rows[0].id;
  });
}

/** A draft 80-mark paper for school t, with `items` as its questions. */
async function paper(t, items) {
  // A set of its own, because one exam has one paper per subject per set.
  t.papers = (t.papers ?? 0) + 1;
  const set = String.fromCharCode(64 + t.papers);
  const paperId = await inTenant(admin, t.id, async (db) => {
    const p = await db.query(
      `INSERT INTO exam_paper (tenant_id, exam_id, subject_id, set_label, total_marks,
                               duration_minutes, drafted_by_label)
       VALUES ($1, $2, $3, $4, 80, 180, 'S. Rao') RETURNING id`,
      [t.id, t.exam, t.subject, set],
    );
    const id = p.rows[0].id;
    let ordinal = 0;
    for (const item of items) {
      ordinal += 1;
      // A model's question names an accepted paper proposal (0120), which the
      // API places: written below, after this transaction, as campus_os_app.
      if (item.origin === 'ai_drafted') continue;
      await db.query(
        `INSERT INTO exam_paper_item
           (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin,
            ai_proposal_id, confirmed_by_label, confirmed_at)
         VALUES ($1, $2, $3, $4, 'See solution', $5, $6, $7, $8, $9)`,
        [
          t.id,
          id,
          ordinal,
          `Question ${ordinal}`,
          item.marks,
          item.origin ?? 'teacher_written',
          null,
          item.confirmed ? 'S. Rao' : null,
          item.confirmed ? new Date().toISOString() : null,
        ],
      );
    }
    await db.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [id]);
    return id;
  });
  const drafted = items.map((item, i) => [item, i + 1]).filter(([item]) => item.origin === 'ai_drafted');
  if (drafted.length) {
    const proposal = await acceptedPaperProposal(t, paperId);
    for (const [item, ordinal] of drafted) {
      await inTenant(app, t.id, (db) =>
        db.query(
          `INSERT INTO exam_paper_item
             (tenant_id, paper_id, ordinal, prompt, answer_key, marks, origin,
              ai_proposal_id, confirmed_by_label, confirmed_at)
           VALUES ($1, $2, $3, $4, 'See solution', $5, 'ai_drafted', $6, $7, $8)`,
          [
            t.id,
            paperId,
            ordinal,
            `Question ${ordinal}`,
            item.marks,
            proposal,
            item.confirmed ? 'S. Rao' : null,
            item.confirmed ? new Date().toISOString() : null,
          ],
        ),
      );
    }
  }
  return paperId;
}

/** A 'paper' proposal about this paper, filed by the AI role and accepted through the API's role. */
async function acceptedPaperProposal(t, paperId) {
  const user = await inTenant(admin, t.id, (db) =>
    db.query(
      "INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'S. Rao', $2) RETURNING id",
      [t.id, `rao-${randomUUID()}@example.test`],
    ),
  );
  const filed = await inTenant(ai, t.id, (db) =>
    db.query(
      `INSERT INTO ai_proposal (tenant_id, kind, entity_type, entity_id, payload, evidence, model)
       VALUES ($1, 'paper', 'exam_paper', $2, '{}', '[{"signal":"bank_gap","detail":"Drafted."}]',
               'fake/paper-1')
       RETURNING id`,
      [t.id, paperId],
    ),
  );
  const proposal = filed.rows[0].id;
  await inTenant(app, t.id, (db) =>
    db.query(
      `UPDATE ai_proposal SET status = 'accepted', confirmed_by = $2, confirmed_by_label = 'S. Rao',
              confirmed_at = now()
        WHERE id = $1`,
      [proposal, user.rows[0].id],
    ),
  );
  return proposal;
}

/** Signs a paper off as the API does: campus_os_app, in the school's tenant. */
function signOff(t, paperId) {
  return inTenant(app, t.id, (db) =>
    db.query(
      `UPDATE exam_paper
          SET status = 'signed_off', signed_off_by_label = 'R. Iyer', signed_off_at = now(),
              sealed_until = '2027-03-18'
        WHERE id = $1`,
      [paperId],
    ),
  );
}

test.before(async () => {
  await asking(ADMIN, async (c) => {
    // RDS's master: CREATEDB and CREATEROLE, and neither SUPERUSER nor
    // BYPASSRLS. That last is the attribute this whole file is about.
    await c.query(
      `CREATE ROLE ${OWNER} LOGIN PASSWORD '${OWNER_PASSWORD}'
         NOSUPERUSER NOBYPASSRLS CREATEDB CREATEROLE`,
    );
    await c.query(`CREATE DATABASE ${dbName} OWNER ${OWNER}`);
  });

  // RDS lets its master create pgvector; a role here cannot, because the
  // extension is not marked trusted. Created ahead, as the master would.
  await asking(urlFor(), (c) => c.query('CREATE EXTENSION IF NOT EXISTS vector'));

  files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  migrated = await migrate({ databaseUrl: urlFor(OWNER, OWNER_PASSWORD), dir: MIGRATIONS });

  admin = new pg.Client({ connectionString: urlFor() });
  await admin.connect();
  owner = new pg.Client({ connectionString: urlFor(OWNER, OWNER_PASSWORD) });
  await owner.connect();
  app = new pg.Client({ connectionString: urlFor('campus_os_app', 'campus_os_dev') });
  await app.connect();
  ai = new pg.Client({ connectionString: urlFor() });
  await ai.connect();
  await ai.query('SET ROLE campus_os_ai');

  await school(A, 'alpha');
  await school(B, 'beta');
});

test.after(async () => {
  await ai?.end();
  await app?.end();
  await owner?.end();
  await admin?.end();
  await asking(ADMIN, async (c) => {
    await c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await c.query(`DROP ROLE IF EXISTS ${OWNER}`);
  });
});

// ------------------------------------------------------------ the harness

test('the harness is what RDS is: the owner of every definer is no superuser and bypasses nothing', async () => {
  const { rows } = await admin.query(
    `SELECT p.oid::regprocedure::text AS fn, r.rolname, r.rolsuper, r.rolbypassrls
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
       JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.prosecdef`,
  );
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.deepEqual(
      { owner: row.rolname, superuser: row.rolsuper, bypassrls: row.rolbypassrls },
      { owner: OWNER, superuser: false, bypassrls: false },
      row.fn,
    );
  }
  const who = await app.query('SELECT current_user');
  assert.equal(who.rows[0].current_user, 'campus_os_app');
  const ai_ = await ai.query('SELECT current_user');
  assert.equal(ai_.rows[0].current_user, 'campus_os_ai');
});

test('every definer is exercised here', async () => {
  const { rows } = await admin.query(
    `SELECT p.oid::regprocedure::text AS fn
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
      WHERE p.prosecdef
      ORDER BY 1`,
  );
  assert.deepEqual(
    rows.map((r) => r.fn.replaceAll(' ', '')),
    [...DEFINERS].sort(),
    'A SECURITY DEFINER function runs as the owner. Exercise it in this file, as the role ' +
      'that calls it, before it reaches a database whose owner is not a superuser.',
  );
});

test('an empty database migrates as that owner, 0001 to the latest, with nothing lent to it', async () => {
  assert.equal(migrated.alreadyApplied, 0, 'the database was not empty');
  assert.deepEqual(
    migrated.applied.map((m) => m.filename),
    files,
    'A migration the owner cannot apply stops a fresh production database. If it writes rows ' +
      'into a table that FORCEs row level security, lift FORCE for those tables in its own text.',
  );
  assert.equal(migrated.applied[0].version, '0001');

  const { rows } = await admin.query(
    `SELECT rolsuper, rolbypassrls, (SELECT count(*)::int FROM schema_migration
                                       WHERE applied_by <> $1) AS by_others
       FROM pg_roles WHERE rolname = $1`,
    [OWNER],
  );
  assert.deepEqual(rows[0], { rolsuper: false, rolbypassrls: false, by_others: 0 });

  // What 0042 seeds is there, and its tables are forced again.
  const open = await admin.query(
    `SELECT t.kind, b.code FROM tenant t JOIN branch b ON b.tenant_id = t.id
      WHERE t.slug = 'open-learning'`,
  );
  assert.deepEqual(open.rows, [{ kind: 'open', code: 'OPEN' }]);
});

test('every table that has row level security still forces it once the owner is done', async () => {
  const { rows } = await admin.query(
    `SELECT c.oid::regclass::text AS t
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity AND NOT c.relforcerowsecurity`,
  );
  assert.deepEqual(rows, []);
  const lifted = await admin.query(
    `SELECT relname, relforcerowsecurity FROM pg_class
      WHERE oid IN ('tenant'::regclass, 'branch'::regclass) ORDER BY 1`,
  );
  assert.deepEqual(lifted.rows, [
    { relname: 'branch', relforcerowsecurity: true },
    { relname: 'tenant', relforcerowsecurity: true },
  ]);
});

// ------------------------------------------------------ a creator's door (0157)

test('a creator tenant opens from the open tenant for a code spent in that transaction, and nothing else', async () => {
  const open = (await admin.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const phone = '+919811177777';
  const spend = (db) =>
    db.query(
      `INSERT INTO otp_challenge (tenant_id, phone, code_hash, expires_at, max_attempts, consumed_at)
       VALUES ($1, $2, 'x', now() + interval '5 minutes', 5, now())`,
      [open, phone],
    );
  const door = (db) =>
    db.query("SELECT opened_tenant_id, created FROM app_open_creator_tenant($1, 'Meera', '29')", [phone]);

  // No code spent: refused, as the application.
  await assert.rejects(trying(app, open, door), /No one-time code/);
  // From a school: refused.
  await assert.rejects(trying(app, A.id, door), /only from the open learning tenant/);

  // Spent, and opened - by the owner that is no superuser, through its own policies.
  const first = await inTenant(app, open, async (db) => {
    await spend(db);
    return (await door(db)).rows[0];
  });
  assert.equal(first.created, true);
  const made = await admin.query('SELECT kind, creator_phone, modules_enabled FROM tenant WHERE id = $1', [
    first.opened_tenant_id,
  ]);
  assert.deepEqual(made.rows[0], {
    kind: 'creator',
    creator_phone: phone,
    modules_enabled: ['creator_kyc', 'creator_profile', 'invoicing_payments', 'smart_lms'],
  });

  // Again for the same phone: the same tenant, nothing new.
  const again = await inTenant(app, open, async (db) => {
    await spend(db);
    return (await door(db)).rows[0];
  });
  assert.deepEqual(again, { opened_tenant_id: first.opened_tenant_id, created: false });

  // The owner's INSERT policy is for a creator tenant only, never a school.
  await assert.rejects(
    trying(owner, null, (db) => db.query("INSERT INTO tenant (slug, name) VALUES ('owner-made-school', 'X')")),
    /row-level security/,
  );
});

test('a creator tenant is found for a code spent in that transaction, from the open tenant only (0188)', async () => {
  const open = (await admin.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const phone = '+919811177777'; // opened by the door test above
  const stranger = '+919811177778';
  const spend = (db, p) =>
    db.query(
      `INSERT INTO otp_challenge (tenant_id, phone, code_hash, expires_at, max_attempts, consumed_at)
       VALUES ($1, $2, 'x', now() + interval '5 minutes', 5, now())`,
      [open, p],
    );
  const lookup = (p) => (db) => db.query('SELECT app_creator_tenant_for_spent_code($1) AS id', [p]);

  await assert.rejects(trying(app, open, lookup(phone)), /No one-time code/);
  await assert.rejects(trying(app, A.id, lookup(phone)), /only from the open learning tenant/);

  const made = (await admin.query("SELECT id FROM tenant WHERE kind = 'creator' AND creator_phone = $1", [phone])).rows[0].id;
  const found = await inTenant(app, open, async (db) => {
    await spend(db, phone);
    return (await lookup(phone)(db)).rows[0].id;
  });
  assert.equal(found, made);
  // A phone with no creator tenant: null, and nothing is opened.
  const none = await inTenant(app, open, async (db) => {
    await spend(db, stranger);
    return (await lookup(stranger)(db)).rows[0].id;
  });
  assert.equal(none, null);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM tenant WHERE creator_phone = $1', [stranger])).rows[0].n, 0);
  // A code spent for another phone proves nothing about this one.
  await assert.rejects(
    inTenant(app, open, async (db) => {
      await spend(db, stranger);
      return lookup(phone)(db);
    }),
    /No one-time code/,
  );
});

// ------------------------------------------------------- before a session

test('sign-in resolves a school from its subdomain, before anybody is anybody', async () => {
  const { rows } = await app.query('SELECT app_resolve_tenant($1) AS id', [A.slug]);
  assert.equal(rows[0].id, A.id);
  const other = await app.query('SELECT app_resolve_tenant($1) AS id', [B.slug]);
  assert.equal(other.rows[0].id, B.id);
  const none = await app.query("SELECT app_resolve_tenant('no-such-school') AS id");
  assert.equal(none.rows[0].id, null);
});

test('a webhook finds its payment and the school it belongs to', async () => {
  const { rows } = await app.query('SELECT * FROM app_resolve_payment($1, $2)', [
    'razorpay',
    A.providerRef,
  ]);
  assert.deepEqual(rows, [{ id: A.payment, tenant_id: A.id }]);
});

test('a transfer webhook finds its payment by the captured attempt, and only that one', async () => {
  const { rows } = await app.query('SELECT * FROM app_resolve_payment_attempt($1, $2)', [
    'razorpay',
    A.attemptRef,
  ]);
  assert.deepEqual(rows, [{ id: A.payment, tenant_id: A.id }]);
  const none = await app.query('SELECT * FROM app_resolve_payment_attempt($1, $2)', [
    'razorpay',
    'pay_nobody',
  ]);
  assert.deepEqual(none.rows, []);
});

test('a webhook finds nothing for a video that is not ours, and does not fail for lack of rights', async () => {
  // The definer reads content_video as the owner. A row would need a whole
  // lesson behind it; what this proves is that the owner, who is no superuser
  // here, can run it at all, and that an unknown reference answers with nothing.
  const { rows } = await app.query('SELECT * FROM app_resolve_video($1, $2, $3)', [
    'mux',
    'upload-that-is-not-ours',
    null,
  ]);
  assert.deepEqual(rows, []);
});

test('the build gate answers before anybody is signed in', async () => {
  // One row, always: a floor of null means none is set. What it proves here is
  // that the owner, who is no superuser, can read the table the policy closes
  // to the caller.
  const { rows } = await app.query('SELECT * FROM app_build_floor_for($1, $2)', ['parent', A.id]);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['minimum_build', 'store_url']);
});

test('a platform operator sees every school', async () => {
  const { rows } = await app.query('SELECT slug FROM app_list_schools()');
  const slugs = rows.map((r) => r.slug);
  assert.ok(slugs.includes(A.slug) && slugs.includes(B.slug), slugs.join(', '));
});

test('a capture webhook finds the platform tenant, to write the platform’s commission invoice', async () => {
  const none = await app.query('SELECT app_platform_tenant() AS id');
  const existing = (await admin.query("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0]?.id ?? null;
  assert.equal(none.rows[0].id, existing);
  const platform =
    existing ??
    (await admin.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id"))
      .rows[0].id;
  const { rows } = await app.query('SELECT app_platform_tenant() AS id');
  assert.equal(rows[0].id, platform);
});

// ------------------------------------------------------------ plans (0128, 0139)

/** The platform tenant and its campus, made once by the superuser. */
const P = {};
async function platform() {
  if (P.id) return P;
  P.id =
    (await admin.query("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0]?.id ??
    (await admin.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform', 'Campus OS', 'platform') RETURNING id"))
      .rows[0].id;
  P.branch = await inTenant(admin, P.id, async (db) => {
    const existing = await db.query('SELECT id FROM branch WHERE tenant_id = $1 LIMIT 1', [P.id]);
    if (existing.rows[0]) return existing.rows[0].id;
    const made = await db.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id",
      [P.id],
    );
    return made.rows[0].id;
  });
  return P;
}

/** A plan of these modules, made by the operator as the API makes it. */
function makePlan(key, modules) {
  return inTenant(app, P.id, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO plan (tenant_id, branch_id, key, name, monthly_paise, modules)
       VALUES ($1, $2, $3, $3, 100000, $4) RETURNING id`,
      [P.id, P.branch, key, JSON.stringify(modules)],
    );
    return rows[0].id;
  });
}

/** Puts a school on a plan from a moment, as the operator does: campus_os_app, in the platform. */
function assignPlan(db, schoolId, planId, tenantId = P.id) {
  return db.query(
    `INSERT INTO tenant_plan_change
       (tenant_id, branch_id, school_id, plan_id, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, $4, now() - interval '1 minute', 'Signed up', $5, 'Ops')`,
    [tenantId, P.branch, schoolId, planId, randomUUID()],
  );
}

test('the platform puts a school on a plan, and nothing that is not a school', async () => {
  await platform();
  P.planA = await makePlan('alpha_plan', ['student_records', 'attendance', 'exams_grading']);
  P.planB = await makePlan('beta_plan', ['student_records']);
  await inTenant(app, P.id, (db) => assignPlan(db, A.id, P.planA));
  await inTenant(app, P.id, (db) => assignPlan(db, B.id, P.planB));

  await assert.rejects(
    trying(app, P.id, (db) => assignPlan(db, P.id, P.planA)),
    /A plan is assigned to a school, not to a tenant of kind platform/,
  );
  await assert.rejects(
    trying(app, P.id, (db) => assignPlan(db, randomUUID(), P.planA)),
    /not to a tenant of kind an unknown one/,
  );
  // From a school's session the platform check fires first (0139), so naming
  // a tenant id teaches the caller nothing about what kind it is.
  await assert.rejects(
    trying(app, A.id, (db) => assignPlan(db, P.id, P.planA, A.id)),
    /tenant_plan_change rows belong in a tenant of kind platform, not school/,
  );
});

test('the gate reads a school its own plan change, and nobody another school’s; a plan alone opens nothing (0276)', async () => {
  const ask = (as, sql, params) => trying(app, as, (db) => db.query(sql, params)).then((r) => r.rows[0]);

  const own = await ask(
    A.id,
    `SELECT app_tenant_plan_modules($1) AS modules,
            app_tenant_has_module($1, 'attendance') AS attendance,
            app_tenant_has_module($1, 'library') AS library,
            app_tenant_plan_closes($1, 'library') AS closes_library,
            app_tenant_plan_closes($1, 'attendance') AS closes_attendance`,
    [A.id],
  );
  // A plan in force and no product: closed, not opened by the plan's list (ADR-0033).
  assert.deepEqual(own, {
    modules: [],
    attendance: false,
    library: false,
    closes_library: true,
    closes_attendance: true,
  });

  // B's session asking about A: nothing, which reads as "no plan on file".
  const stranger = await ask(B.id, 'SELECT app_tenant_plan_modules($1) AS modules, app_tenant_plan_closes($1, $2) AS closes', [
    A.id,
    'library',
  ]);
  assert.deepEqual(stranger, { modules: null, closes: false });
  const nobody = await ask(null, 'SELECT app_tenant_plan_modules($1) AS modules', [A.id]);
  assert.equal(nobody.modules, null);
  const b = await ask(B.id, 'SELECT app_tenant_plan_modules($1) AS modules', [B.id]);
  assert.deepEqual(b.modules, []);

  // The owner, acting for A, reads A's plan change and A's plan - not B's.
  await trying(owner, A.id, async (db) => {
    const changes = await db.query('SELECT school_id FROM tenant_plan_change');
    assert.deepEqual(changes.rows.map((r) => r.school_id), [A.id]);
    const plans = await db.query('SELECT id FROM plan');
    assert.deepEqual(plans.rows.map((r) => r.id), [P.planA]);
  });
  await trying(owner, null, async (db) => {
    for (const table of ['plan', 'tenant_plan_change']) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
  });
});

test('a school that holds products is gated by them, read by the owner for that school alone (0235)', async () => {
  await platform();
  await trying(app, P.id, async (db) => {
    const hold = (schoolId, product) =>
      db.query(
        `INSERT INTO tenant_product_change
           (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
         VALUES ($1, $2, $3, $4, true, now() - interval '1 minute', 'Signed up', $5, 'Ops')`,
        [P.id, P.branch, schoolId, product, randomUUID()],
      );
    await hold(A.id, 'transport');
    await assert.rejects(
      db.query('SAVEPOINT s').then(() => hold(P.id, 'lms')),
      /A product is assigned to a school, not to a tenant of kind platform/,
    );
    await db.query('ROLLBACK TO SAVEPOINT s');

    const gate = (as, of) =>
      db
        .query("SELECT set_config('app.tenant_id', $1, true)", [as])
        .then(() => db.query("SELECT app_tenant_plan_modules($1) AS modules, app_tenant_has_module($1, 'attendance') AS att", [of]))
        .then((r) => r.rows[0]);
    // A's own: its product and the shared roster, not its plan any more.
    assert.deepEqual(await gate(A.id, A.id), {
      modules: ['roles_audit', 'student_records', 'support', 'transport', 'transport_requests'],
      att: false,
    });
    // B, holding none, is on a plan alone, which opens nothing; and B cannot read A's.
    assert.deepEqual((await gate(B.id, B.id)).modules, []);
    assert.equal((await gate(B.id, A.id)).modules, null);

    // An optional module switched off leaves the list, read by the owner for A alone (0236).
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [P.id]);
    await hold(A.id, 'school_erp');
    await db.query(
      `INSERT INTO tenant_module_switch
         (tenant_id, branch_id, school_id, module_key, enabled, effective_from, reason, assigned_by, assigned_by_label)
       VALUES ($1, $2, $3, 'library', false, now() - interval '1 minute', 'Not wanted', $4, 'Ops')`,
      [P.id, P.branch, A.id, randomUUID()],
    );
    const own = await gate(A.id, A.id);
    assert.ok(own.modules.includes('attendance') && !own.modules.includes('library'));
    assert.equal(own.att, true);
    assert.equal((await gate(B.id, A.id)).modules, null);
  });
});

test('the operator’s roster lists every school to the platform, and nothing to anybody else', async () => {
  await platform();
  const roster = (as) =>
    trying(app, as, (db) => db.query('SELECT id, slug, modules_enabled FROM app_platform_school_roster()'));
  const ids = (await roster(P.id)).rows.map((r) => r.id);
  assert.ok(ids.includes(A.id) && ids.includes(B.id));
  assert.ok(!ids.includes(P.id), 'the platform is not a school');
  assert.deepEqual((await roster(A.id)).rows, []);
  assert.deepEqual((await roster(null)).rows, []);
});

test('the support queue lists every school’s ticket headers to the platform, and nothing to anybody else', async () => {
  await platform();
  await inTenant(admin, A.id, (db) =>
    db.query(
      "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 1, 'Receipts', $2, 'Head')",
      [A.id, randomUUID()],
    ),
  );
  await inTenant(admin, B.id, (db) =>
    db.query(
      "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 1, 'Marks', $2, 'Head')",
      [B.id, randomUUID()],
    ),
  );
  const queue = (as) => trying(app, as, (db) => db.query('SELECT school_id, subject FROM app_platform_support_queue(50)'));
  const seen = (await queue(P.id)).rows.map((r) => r.school_id);
  assert.ok(seen.includes(A.id) && seen.includes(B.id), 'the owner reads both schools for the platform');
  assert.deepEqual((await queue(A.id)).rows, [], 'a school gets nothing from it');
  assert.deepEqual((await queue(null)).rows, []);
  // A school reads its own tickets through its own policy, and only those.
  await trying(app, A.id, async (db) => {
    const { rows } = await db.query('SELECT tenant_id FROM support_ticket');
    assert.deepEqual(rows.map((r) => r.tenant_id), [A.id]);
  });
});

test('the downgrade probe answers the platform about one school, and refuses a school', async () => {
  await platform();
  await inTenant(admin, B.id, (db) =>
    db.query(
      "INSERT INTO library_title (tenant_id, branch_id, title, created_by_label) VALUES ($1, $2, 'Wings of Fire', 'Librarian')",
      [B.id, B.branch],
    ),
  );
  const probe = (as, school, module) =>
    trying(app, as, async (db) => {
      const { rows } = await db.query('SELECT app_school_holds_data($1, $2) AS held', [school, module]);
      const after = await db.query('SELECT app_current_tenant_id() AS t');
      return { held: rows[0].held, after: after.rows[0].t };
    });

  assert.deepEqual(await probe(P.id, A.id, 'student_records'), { held: true, after: P.id });
  assert.deepEqual(await probe(P.id, A.id, 'library'), { held: false, after: P.id });
  assert.deepEqual(await probe(P.id, B.id, 'library'), { held: true, after: P.id });
  assert.deepEqual(await probe(P.id, A.id, 'transport'), { held: false, after: P.id });
  // Every module the probe knows answers as the owner, without error.
  for (const module of ['attendance', 'exams_grading', 'fee_structure', 'invoicing_payments', 'staff_hr_payroll',
    'ai_student_insights', 'smart_lms', 'learning_progress', 'course_purchases', 'fee_payments',
    'homework_submissions', 'hostel', 'facilities', 'events']) {
    assert.equal(typeof (await probe(P.id, A.id, module)).held, 'boolean', module);
  }
  assert.equal((await probe(P.id, A.id, 'fee_payments')).held, true);

  await assert.rejects(probe(A.id, B.id, 'library'), /Only the platform asks whether a school holds data/);
  await assert.rejects(probe(null, B.id, 'library'), /Only the platform asks/);
  await assert.rejects(probe(P.id, P.id, 'library'), /Not a school/);
});

test('the owner reads a probed table only for the school it acts for', async () => {
  const tables = [
    'student', 'attendance_mark', 'exam_mark', 'fee_structure', 'invoice', 'staff', 'ai_proposal', 'course',
    'content_progress', 'course_order', 'payment', 'homework_submission', 'library_title', 'hostel_allotment',
    'facility_booking', 'school_event',
  ];
  for (const table of tables) {
    for (const as of [A.id, null]) {
      await trying(owner, as, async (db) => {
        const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [B.id]);
        // payment keeps 0072's lookup for the webhook resolvers; everything else is closed.
        if (table !== 'payment') assert.equal(rows[0].n, 0, `${table}: the owner read B's rows acting for ${as ?? 'nobody'}`);
      });
    }
  }
  await trying(owner, B.id, async (db) => {
    const { rows } = await db.query('SELECT count(*)::int AS n FROM library_title WHERE tenant_id = $1', [B.id]);
    assert.equal(rows[0].n, 1);
  });
});

// ------------------------------------------------------------- admissions

test('an application starts its history, and a move the pipeline allows is recorded', async () => {
  const id = await application(A);
  const history = await trying(app, A.id, (db) =>
    db.query(
      'SELECT from_stage, to_stage FROM admission_stage_event WHERE application_id = $1',
      [id],
    ),
  );
  assert.deepEqual(history.rows, [{ from_stage: null, to_stage: 'enquiry' }]);

  const moved = await trying(app, A.id, async (db) => {
    await db.query("UPDATE admission_application SET stage = 'applied' WHERE id = $1", [id]);
    const { rows } = await db.query(
      `SELECT from_stage, to_stage FROM admission_stage_event
        WHERE application_id = $1 ORDER BY occurred_at, to_stage`,
      [id],
    );
    return rows;
  });
  assert.deepEqual(moved, [
    { from_stage: null, to_stage: 'enquiry' },
    { from_stage: 'enquiry', to_stage: 'applied' },
  ]);
});

test('a move the pipeline does not allow is still refused', async () => {
  const id = await application(A);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query("UPDATE admission_application SET stage = 'offered' WHERE id = $1", [id]),
    ),
    /cannot go from enquiry to offered/,
  );
});

// ------------------------------------------------------------------ exams

test('a paper whose questions add up signs off', async () => {
  const id = await paper(A, [{ marks: 40 }, { marks: 40 }]);
  await signOff(A, id);
  const { rows } = await admin.query('SELECT status FROM exam_paper WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'signed_off');
});

test('a paper with a question a model wrote and nobody confirmed does not', async () => {
  const id = await paper(A, [{ marks: 40 }, { marks: 40, origin: 'ai_drafted' }]);
  await assert.rejects(signOff(A, id), /1 question\(s\) a model wrote and nobody confirmed/);
});

test('a paper whose questions do not add up does not', async () => {
  const id = await paper(A, [{ marks: 40 }]);
  await assert.rejects(signOff(A, id), /come to 40 marks and the blueprint says 80/);
});

test('the questions of a signed-off paper do not move', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await signOff(A, id);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query("UPDATE exam_paper_item SET prompt = 'Swapped the night before' WHERE paper_id = $1", [
        id,
      ]),
    ),
    /questions of a signed-off exam paper cannot be changed/,
  );
});

test('marks go in against a signed-off paper on an open sheet, and only up to its total', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await signOff(A, id);
  await inTenant(admin, A.id, (db) =>
    db.query('INSERT INTO exam_mark_sheet (tenant_id, paper_id) VALUES ($1, $2)', [A.id, id]),
  );

  const mark = (marks) =>
    trying(app, A.id, (db) =>
      db.query(
        `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id,
                                marks_awarded, entered_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, 'R. Iyer') RETURNING marks_awarded`,
        [A.id, id, A.exam, A.subject, A.student, marks],
      ),
    );

  const ok = await mark(72);
  assert.equal(Number(ok.rows[0].marks_awarded), 72);
  await assert.rejects(mark(90), /A mark of 90\.00 is more than the paper's 80 marks/);
});

test('marks do not go in against a paper nobody signed off', async () => {
  const id = await paper(A, [{ marks: 80 }]);
  await assert.rejects(
    trying(app, A.id, (db) =>
      db.query(
        `INSERT INTO exam_mark (tenant_id, paper_id, exam_id, subject_id, student_id,
                                marks_awarded, entered_by_label)
         VALUES ($1, $2, $3, $4, $5, 50, 'R. Iyer')`,
        [A.id, id, A.exam, A.subject, A.student],
      ),
    ),
    /only against a signed-off exam paper/,
  );
});

// --------------------------------------------------------------- the AI

const proposal = (t, overrides = {}) => ({
  tenant_id: t.id,
  branch_id: t.branch,
  kind: 'paper',
  entity_type: 'exam_paper',
  entity_id: t.exam,
  payload: JSON.stringify({ items: [] }),
  evidence: JSON.stringify([{ signal: 'bank_item', detail: 'Drawn from the bank' }]),
  confidence: 0.8,
  model: 'fake/deterministic-1',
  request_id: `req-${randomUUID().slice(0, 8)}`,
  ...overrides,
});

async function propose(t, overrides) {
  const values = proposal(t, overrides);
  const cols = Object.keys(values);
  return inTenant(ai, t.id, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO ai_proposal (${cols.join(', ')})
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(values),
    );
    return rows[0].id;
  });
}

test('a proposal the AI service files is audited, and a regenerate supersedes the first', async () => {
  const first = await propose(A);
  const second = await propose(A, { supersedes_id: first });

  const { rows: audit } = await admin.query(
    `SELECT action, entity_id FROM audit_event
      WHERE tenant_id = $1 AND entity_type = 'ai_proposal' AND entity_id = ANY($2::uuid[])
      ORDER BY occurred_at, action`,
    // These two only: the paper tests above file accepted paper proposals too.
    [A.id, [first, second]],
  );
  assert.deepEqual(
    audit.map((r) => `${r.action} ${r.entity_id === first ? 'first' : 'second'}`).sort(),
    ['ai_proposal.proposed first', 'ai_proposal.proposed second', 'ai_proposal.superseded first'],
  );

  const { rows } = await admin.query(
    'SELECT status, superseded_by_id FROM ai_proposal WHERE id = $1',
    [first],
  );
  assert.deepEqual(rows[0], { status: 'superseded', superseded_by_id: second });
});

test('an answer-sheet read needs the consent on record in its own school, and a withdrawal stops it', async () => {
  // ai_proposal_needs_consent (0133) reads pupil_consent as the owner: with no
  // policy for it, it would see no consent anywhere and refuse every read - or,
  // written the other way, wave every one through.
  const read = (t, student) =>
    propose(t, { kind: 'ocr', payload: JSON.stringify({ studentId: student, marks: 7 }) });
  const record = async (t, decision) => {
    const user = await inTenant(admin, t.id, (db) =>
      db.query("INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'P. Rao', $2) RETURNING id", [
        t.id,
        `rao-${randomUUID()}@example.test`,
      ]),
    );
    await inTenant(app, t.id, (db) =>
      db.query(
        `INSERT INTO pupil_consent
           (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship,
            method, evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label,
            idempotency_key)
         VALUES ($1, $2, $3, 'ai_answer_sheet_reading', $4, 'A guardian', 'Mother', 'signed_form',
                 'Form 1', '2026-04', now(), $5, 'P. Rao', $6)`,
        [t.id, t.branch, t.student, decision, user.rows[0].id, randomUUID()],
      ),
    );
  };

  await assert.rejects(read(A, A.student), /No parental consent/);
  await record(A, 'granted');
  assert.ok(await read(A, A.student));
  // B's school sees none of A's records: a read filed into B naming A's child is refused.
  await assert.rejects(read(B, A.student), /No parental consent/);
  await record(A, 'withdrawn');
  await assert.rejects(read(A, A.student), /withdrawn/);
});

test('a reading of a pupil needs ai_performance_analysis consent, not the answer-sheet one (0297)', async () => {
  // The same guard, its own purpose: a school that consented to AI reading of
  // answer sheets has not consented to an AI reading of the child's progress.
  const reading = (t, student, entity = student) =>
    propose(t, {
      kind: 'reading',
      entity_type: 'student',
      entity_id: entity,
      payload: JSON.stringify({ studentId: student, summary: 'x' }),
    });
  const record = async (t, purpose, decision) => {
    const user = await inTenant(admin, t.id, (db) =>
      db.query("INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, 'P. Rao', $2) RETURNING id", [
        t.id,
        `rao-${randomUUID()}@example.test`,
      ]),
    );
    await inTenant(app, t.id, (db) =>
      db.query(
        `INSERT INTO pupil_consent
           (tenant_id, branch_id, student_id, purpose, decision, given_by_name, given_by_relationship,
            method, evidence_ref, notice_version, decided_at, recorded_by_user_id, recorded_by_label,
            idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'A guardian', 'Mother', 'signed_form',
                 'Form 1', '2026-04', now(), $6, 'P. Rao', $7)`,
        [t.id, t.branch, t.student, purpose, decision, user.rows[0].id, randomUUID()],
      ),
    );
  };

  // The answer-sheet consent from the test above is not this one.
  await record(A, 'ai_answer_sheet_reading', 'granted');
  await assert.rejects(reading(A, A.student), /No parental consent to an AI reading of their progress/);
  await record(A, 'ai_performance_analysis', 'granted');
  assert.ok(await reading(A, A.student));
  // A reading names its pupil twice, and the two must agree.
  await assert.rejects(reading(A, A.student, randomUUID()), /ai_proposal_reading_names_its_pupil/);
  await assert.rejects(
    propose(A, { kind: 'reading', entity_type: 'student', entity_id: A.student, payload: '{}' }),
    /ai_proposal_reading_names_its_pupil|must name the pupil/,
  );
  // Another school cannot file a reading of A's child.
  await assert.rejects(reading(B, A.student), /No parental consent/);
  await record(A, 'ai_performance_analysis', 'withdrawn');
  await assert.rejects(reading(A, A.student), /withdrawn/);
});

// ---------------------------------------- and what the owner gains by it

test('the owner, acting for one school, still sees and writes nothing of another', async () => {
  const bPaper = await paper(B, [{ marks: 80 }]);
  await trying(owner, A.id, async (db) => {
    for (const table of ['exam_paper', 'exam_paper_item', 'exam_mark_sheet', 'ai_proposal']) {
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`,
        [B.id],
      );
      assert.equal(rows[0].n, 0, `${table}: the owner acting for A read B's rows`);
    }
    const p = await db.query('SELECT 1 FROM exam_paper WHERE id = $1', [bPaper]);
    assert.equal(p.rows.length, 0);
  });

  const bApplication = await application(B);
  await assert.rejects(
    trying(owner, A.id, (db) =>
      db.query(
        `INSERT INTO admission_stage_event (tenant_id, application_id, to_stage)
         VALUES ($1, $2, 'applied')`,
        [B.id, bApplication],
      ),
    ),
    /row-level security/,
  );
  // The control: for its own school, the same insert is what the guard does.
  await trying(owner, B.id, (db) =>
    db.query(
      `INSERT INTO admission_stage_event (tenant_id, application_id, to_stage)
       VALUES ($1, $2, 'applied')`,
      [B.id, bApplication],
    ),
  );
});

test('with no school in hand the owner sees no school data at all', async () => {
  await trying(owner, null, async (db) => {
    for (const table of ['exam_paper', 'exam_paper_item', 'question_bank_item', 'ai_proposal']) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, table);
    }
  });
});

test('nor does it by naming a partition: each holds its parent’s policies (S1-DAT-14)', async () => {
  // As the API writes it, through the parent; the trail and the register land
  // in this month's partitions and the default.
  const month = `_${new Date().toISOString().slice(0, 7).replace('-', '_')}`;
  await inTenant(admin, B.id, (db) =>
    db.query(
      `INSERT INTO audit_event (tenant_id, action, entity_type, summary, actor_kind, occurred_at)
       VALUES ($1, 'student.created', 'student', 'now', 'system', now()),
              ($1, 'student.created', 'student', 'later', 'system', now() + interval '5 years')`,
      [B.id],
    ),
  );
  await inTenant(admin, B.id, (db) =>
    db.query(
      `INSERT INTO attendance_mark
         (tenant_id, branch_id, student_id, attendance_date, state, source, client_ts, idempotency_key)
       VALUES ($1, $2, $3, current_date, 'present', 'rfid', now(), $4)`,
      [B.id, B.branch, B.student, `k-${randomUUID()}`],
    ),
  );

  for (const p of [`audit_event${month}`, 'audit_event_default', `attendance_mark${month}`]) {
    const all = await admin.query(`SELECT count(*)::int AS n FROM ${p} WHERE tenant_id = $1`, [B.id]);
    assert.ok(all.rows[0].n > 0, `${p} has none of B's rows to hide`);
    for (const as of [A.id, null]) {
      await trying(owner, as, async (db) => {
        const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${p} WHERE tenant_id = $1`, [
          B.id,
        ]);
        assert.equal(rows[0].n, 0, `${p}: the owner read B's rows by name, acting for ${as ?? 'nobody'}`);
      });
    }
  }
});

/*
 * The platform's panels (S1-DAT-17). Each reads across schools as the owner, and
 * the owner may do that only for a session in the platform tenant: its policies
 * say so as well as the definer. So each panel is asked here for something only
 * the narrowed policy can show it, and asked again by a school and by nobody.
 */
const PANEL = {};

async function panelFixtures() {
  await platform();
  const old = new Date(Date.now() - 8 * 86400000).toISOString();
  PANEL.phone = `+9198${String(Date.now()).slice(-8)}`;
  PANEL.email = `principal-${randomUUID()}@example.test`;

  await inTenant(admin, B.id, async (db) => {
    const one = async (sql, params) => (await db.query(sql, params)).rows[0];
    await db.query("INSERT INTO section (tenant_id, class_id, branch_id, name) VALUES ($1, $2, $3, 'A')", [B.id, B.classId, B.branch]);
    PANEL.user = (await one(
      `INSERT INTO app_user (tenant_id, full_name, phone, email, status, last_login_at)
       VALUES ($1, 'A Principal', $2, $3, 'active', now()) RETURNING id`,
      [B.id, PANEL.phone, PANEL.email],
    )).id;
    const role = await one("INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id", [B.id]);
    await db.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [B.id, PANEL.user, role.id]);
    await db.query("INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship) VALUES ($1, $2, $3, 'mother')", [B.id, B.student, PANEL.user]);
    await db.query(
      `INSERT INTO staff (tenant_id, branch_id, user_id, employee_no, full_name, joined_on)
       VALUES ($1, $2, $3, 'E1', 'A Principal', '2020-06-01')`,
      [B.id, B.branch, PANEL.user],
    );
    await db.query(
      "INSERT INTO fee_structure (tenant_id, branch_id, academic_year, name, status) VALUES ($1, $2, '2026-27', 'Tuition', 'active')",
      [B.id, B.branch],
    );
    // The rollover counts invoices still owing, whatever the tests above did to this one.
    await db.query("UPDATE invoice SET status = 'issued' WHERE tenant_id = $1", [B.id]);
    await db.query(
      `INSERT INTO device_token (tenant_id, user_id, installation_id, token, platform, app_flavour, app_version, last_seen_at)
       VALUES ($1, $2, $3, $4, 'android', 'parent', '123', now())`,
      [B.id, PANEL.user, randomUUID(), randomUUID()],
    );
    await db.query(
      `INSERT INTO nps_response (tenant_id, user_id, audience, quarter, score, comment)
       VALUES ($1, $2, 'staff', '2026-Q4', 9, 'Good')`,
      [B.id, PANEL.user],
    );
    await db.query(
      `INSERT INTO sms_message (tenant_id, body, to_phone, idempotency_key, status, sent_at, failure)
       VALUES ($1, 'Sent', '+919800000001', $2, 'sent', now(), NULL),
              ($1, 'Lost', '+919800000002', $3, 'failed', NULL, 'No route')`,
      [B.id, randomUUID(), randomUUID()],
    );
    await db.query(
      `INSERT INTO notification (tenant_id, user_id, event_kind, channel, idempotency_key, status, sent_at)
       VALUES ($1, $2, 'notice', 'whatsapp', $3, 'sent', now()),
              ($1, $2, 'notice', 'whatsapp', $4, 'failed', NULL)`,
      [B.id, PANEL.user, randomUUID(), randomUUID()],
    );
    const values = proposal(B, { created_at: old });
    const cols = Object.keys(values);
    await db.query(
      `INSERT INTO ai_proposal (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(values),
    );
    PANEL.ticket = (await one(
      "INSERT INTO support_ticket (tenant_id, number, subject, raised_by, raised_by_label) VALUES ($1, 2, 'Panels', $2, 'Head') RETURNING id",
      [B.id, PANEL.user],
    )).id;
    await db.query(
      `INSERT INTO support_message (tenant_id, ticket_id, side, author_id, author_label, body)
       VALUES ($1, $2, 'operator', $3, 'Ops', 'Looking at it')`,
      [B.id, PANEL.ticket, randomUUID()],
    );
    for (let i = 0; i < 10; i += 1) {
      await db.query(
        `INSERT INTO audit_event (tenant_id, action, entity_type, entity_id, summary, actor_kind)
         VALUES ($1, 'auth.login_failed', 'app_user', $2, 'Wrong password', 'system')`,
        [B.id, PANEL.user],
      );
    }
    for (let i = 1; i <= 5; i += 1) {
      await db.query(
        `INSERT INTO auth_session (tenant_id, user_id, refresh_hash, expires_at, method, ip)
         VALUES ($1, $2, $3, now() + interval '1 day', 'password', $4)`,
        [B.id, PANEL.user, randomUUID(), `203.0.113.${i}`],
      );
    }
    PANEL.orderRef = `order_${randomUUID()}`;
    // The webhook reads one row. Its orders, which the totals trigger wants, are not under test.
    await db.query('SET LOCAL session_replication_role = replica');
    PANEL.checkout = (await one(
      `INSERT INTO store_checkout
         (tenant_id, branch_id, buyer_user_id, buyer_kind, taxable_paise, gst_paise, total_paise,
          idempotency_key, provider, provider_order_id)
       VALUES ($1, $2, $3, 'shopper', 100, 18, 118, $4, 'razorpay', $5) RETURNING id`,
      [B.id, B.branch, PANEL.user, randomUUID(), PANEL.orderRef],
    )).id;
  });

  await inTenant(admin, P.id, async (db) => {
    await db.query(
      `INSERT INTO platform_announcement (tenant_id, branch_id, school_id, title, body, created_by_label)
       VALUES ($1, $2, NULL, 'For all', 'Everyone', 'Ops'), ($1, $2, $3, 'For B', 'B alone', 'Ops')`,
      [P.id, P.branch, B.id],
    );
    await db.query(
      `INSERT INTO platform_feature_flag (tenant_id, branch_id, key, name, default_on, created_by_label)
       VALUES ($1, $2, 'panel_flag', 'A flag', false, 'Ops')`,
      [P.id, P.branch],
    );
  });
  await inTenant(admin, B.id, (db) =>
    db.query(
      "INSERT INTO school_feature_flag (tenant_id, key, enabled, set_by_label) VALUES ($1, 'panel_flag', true, 'Ops')",
      [B.id],
    ),
  );
}

const ofB = (rows) => rows.filter((r) => r.tenant_id === B.id || r.id === B.id);

/** Each panel: how it is called, and what only a read across schools could have told it. */
const PANELS = [
  ['app_platform_school_students', 'SELECT * FROM app_platform_school_students()', () => [], (rows) => {
    assert.equal(Number(ofB(rows)[0].students), 1);
  }],
  ['app_platform_school_campuses', 'SELECT * FROM app_platform_school_campuses()', () => [], (rows) => {
    assert.equal(Number(ofB(rows)[0].open_campuses), 1);
  }],
  ['app_platform_school_places', 'SELECT * FROM app_platform_school_places($1)', () => [B.id], (rows) => {
    assert.deepEqual(rows, [{ campus_code: 'MAIN', campus_name: 'Main', academic_year: '2026-27', class_name: 'Grade 9', section_name: 'A' }]);
  }],
  ['app_platform_school_profile', 'SELECT id, slug FROM app_platform_school_profile($1)', () => [B.id], (rows) => {
    assert.deepEqual(rows, [{ id: B.id, slug: B.slug }]);
  }],
  ['app_platform_school_states', 'SELECT id, status FROM app_platform_school_states()', () => [], (rows) => {
    assert.equal(ofB(rows)[0].status, 'active');
  }],
  ['app_platform_school_state_codes', 'SELECT id, state_code FROM app_platform_school_state_codes()', () => [], (rows) => {
    assert.equal(ofB(rows).length, 1);
  }],
  ['app_platform_onboarding', 'SELECT * FROM app_platform_onboarding()', () => [], (rows) => {
    const b = ofB(rows)[0];
    assert.deepEqual(
      [b.classes, b.sections, b.students, b.staff, b.fee_structures, b.students_linked, b.parents, b.parents_signed_in].map(Number),
      [1, 1, 1, 1, 1, 1, 1, 1],
    );
  }],
  ['app_platform_rollover', "SELECT * FROM app_platform_rollover('2026-27', '2027-28')", () => [], (rows) => {
    const b = ofB(rows)[0];
    assert.deepEqual([b.classes_now, b.enrolled, b.owing].map(Number), [1, 1, 1]);
  }],
  ['app_platform_find_person', 'SELECT * FROM app_platform_find_person($1, NULL)', () => [PANEL.phone], (rows) => {
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, PANEL.user);
    assert.equal(rows[0].roles, 'Principal');
    assert.equal(Number(rows[0].children), 1);
    assert.equal(rows[0].is_staff, true);
  }],
  ['app_platform_app_builds', 'SELECT * FROM app_platform_app_builds()', () => [], (rows) => {
    assert.ok(rows.some((r) => r.flavour === 'parent' && r.build === 123 && Number(r.devices) === 1));
  }],
  ['app_platform_nps', "SELECT * FROM app_platform_nps(now() - interval '1 hour')", () => [], (rows) => {
    assert.equal(ofB(rows)[0].score, 9);
  }],
  ['app_platform_message_usage', "SELECT * FROM app_platform_message_usage(now() - interval '1 hour', now() + interval '1 hour')", () => [], (rows) => {
    const b = ofB(rows)[0];
    assert.deepEqual(
      [b.sms, b.sms_segments, b.sms_failed, b.whatsapp, b.whatsapp_failed, b.push].map(Number),
      [1, 1, 1, 1, 1, 0],
    );
  }],
  ['app_platform_stuck_work', 'SELECT * FROM app_platform_stuck_work()', () => [], (rows) => {
    const queues = ofB(rows).map((r) => r.queue);
    for (const queue of ['notifications', 'sms', 'proposals']) assert.ok(queues.includes(queue), `${queue}: ${queues}`);
  }],
  ['app_platform_support_times', "SELECT * FROM app_platform_support_times(now() - interval '1 hour', now() + interval '1 hour')", () => [], (rows) => {
    const ticket = rows.find((r) => r.ticket_id === PANEL.ticket);
    assert.ok(ticket?.first_reply_at, 'the operator’s reply is read');
  }],
  ['app_platform_security_alerts', 'SELECT * FROM app_platform_security_alerts()', () => [], (rows) => {
    const kinds = ofB(rows).map((r) => r.kind);
    for (const kind of ['account_failures', 'many_devices']) assert.ok(kinds.includes(kind), `${kind}: ${kinds}`);
  }],
];

test('each platform panel reads across schools for the platform, and nothing for a school or for nobody', async () => {
  await panelFixtures();
  for (const [name, sql, params, check] of PANELS) {
    const asking_ = (as) => trying(app, as, (db) => db.query(sql, params())).then((r) => r.rows);
    await check(await asking_(P.id));
    assert.deepEqual(await asking_(A.id), [], `${name} answered a school`);
    assert.deepEqual(await asking_(null), [], `${name} answered nobody`);
  }
});

test('the owner reads a table across schools only for a platform session, and writes a school only through that door', async () => {
  const count = (db) => db.query('SELECT count(*)::int AS n FROM student WHERE tenant_id = $1', [B.id]).then((r) => r.rows[0].n);
  assert.equal(await trying(owner, P.id, count), 1);
  assert.equal(await trying(owner, A.id, count), 0);
  assert.equal(await trying(owner, null, count), 0);

  const made = await trying(app, P.id, async (db) => {
    const { rows } = await db.query("SELECT app_platform_open_school($1, 'A New School', NULL, 'cbse', 'Pune', 30) AS id", [`new-${n}${Date.now().toString(36)}`]);
    return rows[0].id;
  });
  assert.ok(made);
  await assert.rejects(
    trying(app, A.id, (db) => db.query("SELECT app_platform_open_school('from-a-school', 'X', NULL, NULL, NULL, NULL)")),
    /opened only by the platform/,
  );
  for (const as of [A.id, null]) {
    await assert.rejects(
      trying(owner, as, (db) => db.query("INSERT INTO tenant (slug, name) VALUES ('owner-made-school', 'X')")),
      /row-level security/,
    );
  }

  const status = (as, value) => (db) => db.query('SELECT app_platform_set_school_status($1, $2) AS was', [B.id, value]);
  await trying(app, P.id, async (db) => {
    const was = await status(P.id, 'suspended')(db);
    assert.equal(was.rows[0].was, 'active');
    const { rows } = await db.query('SELECT status FROM tenant WHERE id = $1', [P.id]);
    assert.equal(rows[0].status, 'active', 'the platform’s own row is not touched');
  });
  await assert.rejects(trying(app, A.id, status(A.id, 'suspended')), /set only by the platform/);
  const untouched = await trying(owner, null, (db) =>
    db.query("UPDATE tenant SET status = 'suspended' WHERE id = $1 RETURNING id", [B.id]),
  );
  assert.deepEqual(untouched.rows, [], 'no session, no update');
});

test('what the owner keeps open to every session is only what sign-in and webhooks need, or nobody’s private data', async () => {
  const { rows } = await admin.query(
    `SELECT tablename, policyname FROM pg_policies
      WHERE $1::name = ANY (roles) AND qual = 'true' AND tablename NOT LIKE 'platform\\_%'
      ORDER BY 1, 2`,
    [OWNER],
  );
  assert.deepEqual(
    rows.map((r) => r.policyname),
    [
      'admission_transition_owner_reads',
      'app_build_floor_owner_reads',
      'careers_school_profile_owner_reads',
      'content_video_owner_lookup',
      'payment_owner_lookup',
      'store_checkout_owner_lookup',
      'sync_horizon_owner_marks',
      'sync_tombstone_owner_prunes',
      'tenant_owner_lookup',
    ],
    'An owner policy of USING (true) on a school’s table lets every definer read every school. ' +
      'Use app_owner_acts_for_platform(), or say here why it must be open.',
  );
});

test('a webhook finds a store checkout by its order, and nothing for one that is not ours', async () => {
  const { rows } = await app.query('SELECT * FROM app_resolve_store_checkout($1, $2)', ['razorpay', PANEL.orderRef]);
  assert.deepEqual(rows, [{ id: PANEL.checkout, tenant_id: B.id }]);
  const none = await app.query('SELECT * FROM app_resolve_store_checkout($1, $2)', ['razorpay', 'order_nobody']);
  assert.deepEqual(none.rows, []);
});

test('a live announcement reaches its school alone, and a flag answers for the school asking', async () => {
  const titles = (as) =>
    trying(app, as, (db) => db.query('SELECT title FROM app_live_announcements()')).then((r) => r.rows.map((x) => x.title).sort());
  assert.deepEqual(await titles(B.id), ['For B', 'For all']);
  assert.deepEqual(await titles(A.id), ['For all']);
  assert.deepEqual(await titles(null), []);

  const flag = (as) =>
    trying(app, as, (db) => db.query("SELECT enabled FROM app_my_feature_flags() WHERE key = 'panel_flag'")).then((r) => r.rows);
  assert.deepEqual(await flag(B.id), [{ enabled: true }]);
  assert.deepEqual(await flag(A.id), [{ enabled: false }]);
  assert.deepEqual(await flag(null), []);
});

test('a creator tenant is found for an email proved in that transaction, from the open tenant only', async () => {
  const open = (await admin.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const email = `creator-${randomUUID()}@example.test`;
  const made = (
    await admin.query(
      `INSERT INTO tenant (slug, name, kind, creator_phone, creator_email)
       VALUES ($1, 'A Creator', 'creator', $2, $3) RETURNING id`,
      [`creator-${n}${Date.now().toString(36)}`, `+9197${String(Date.now()).slice(-8)}`, email],
    )
  ).rows[0].id;
  const lookup = (db) => db.query('SELECT app_creator_tenant_for_proved_email($1) AS id', [email]);

  await assert.rejects(trying(app, A.id, lookup), /only from the open learning tenant/);
  await assert.rejects(trying(app, open, lookup), /No Firebase proof/);
  const found = await trying(app, open, async (db) => {
    await db.query(
      "INSERT INTO firebase_proof (tenant_id, uid, email, provider, purpose) VALUES ($1, 'uid-1', $2, 'google.com', 'sign_in')",
      [open, email],
    );
    return (await lookup(db)).rows[0].id;
  });
  assert.equal(found, made);
});

test('the build gate reads the floors that are set, and the higher one wins', async () => {
  await inTenant(admin, P.id, (db) =>
    db.query(
      "INSERT INTO app_build_floor (tenant_id, flavor, minimum_build, store_url) VALUES ($1, 'parent', 50, 'https://example.test/store')",
      [P.id],
    ),
  );
  await inTenant(admin, B.id, (db) =>
    db.query("INSERT INTO app_build_floor (tenant_id, flavor, minimum_build) VALUES ($1, 'parent', 60)", [B.id]),
  );
  const floor = (school) => app.query('SELECT * FROM app_build_floor_for($1, $2)', ['parent', school]).then((r) => r.rows[0]);
  assert.deepEqual(await floor(B.id), { minimum_build: 60, store_url: 'https://example.test/store' });
  assert.deepEqual(await floor(A.id), { minimum_build: 50, store_url: 'https://example.test/store' });
});

test('the schema version answers with the newest migration on disk', async () => {
  const { rows } = await app.query('SELECT app_schema_version() AS version');
  assert.equal(rows[0].version, files.at(-1).slice(0, 4));
});

/*
 * The careers network (S4-API-49). The board reads across schools as the owner,
 * and the guard reads a school's posting for a session that cannot. On a real
 * database both go through the narrow policies of 0267, or they find nothing.
 */
test('the careers board and application guard work for an owner that is not a superuser', async () => {
  const P = { id: (await admin.query("SELECT id FROM tenant WHERE kind = 'platform'")).rows[0]?.id };
  if (!P.id) P.id = (await admin.query("INSERT INTO tenant (slug, name, kind) VALUES ('platform-careers', 'Us', 'platform') RETURNING id")).rows[0].id;
  await admin.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'HQ') ON CONFLICT (tenant_id, code) DO NOTHING", [P.id]);
  const hq = (await admin.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'HQ'", [P.id])).rows[0].id;

  const onNetwork = {};
  const offNetwork = {};
  await school(onNetwork, 'careers-on');
  await school(offNetwork, 'careers-off');
  await admin.query(
    `INSERT INTO tenant_product_change
       (tenant_id, branch_id, school_id, product_key, held, effective_from, reason, assigned_by, assigned_by_label)
     VALUES ($1, $2, $3, 'careers', true, now() - interval '1 minute', 'Signed up', $4, 'Ops')`,
    [P.id, hq, onNetwork.id, randomUUID()],
  );
  const posting = async (t, status) =>
    (
      await inTenant(admin, t.id, (db) =>
        db.query(
          `INSERT INTO careers_posting
             (tenant_id, branch_id, slug, status, title, role, family, job_type, salary_min, salary_max, published_at)
           VALUES ($1, $2, $3, $4, 'PGT Physics', 'pgt', 'teaching', 'full_time', 40000, 50000, now())
           RETURNING id, slug`,
          [t.id, t.branch, `job-${randomUUID()}`, status],
        ),
      )
    ).rows[0];
  const live = await posting(onNetwork, 'published');
  const draft = await posting(onNetwork, 'draft');
  const offBoard = await posting(offNetwork, 'published');

  const openTenant = (await admin.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const openBranch = (await admin.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [openTenant])).rows[0].id;

  const schools = await trying(app, openTenant, (db) => db.query('SELECT tenant_id, slug FROM app_careers_schools(true)'));
  const onBoard = schools.rows.map((r) => r.tenant_id);
  assert.ok(onBoard.includes(onNetwork.id), 'the owner reads who holds Careers');
  assert.ok(!onBoard.includes(offNetwork.id));

  const postings = await trying(app, openTenant, (db) => db.query('SELECT id FROM app_careers_open_postings(true)'));
  const ids = postings.rows.map((r) => r.id);
  assert.ok(ids.includes(live.id), 'the owner reads a published posting');
  assert.ok(!ids.includes(draft.id), 'and never a draft');
  assert.ok(!ids.includes(offBoard.id), 'and nothing of a school without the product');

  // The owner's policy on postings is published only, whoever asks.
  await trying(owner, onNetwork.id, async (db) => {
    assert.equal((await db.query('SELECT 1 FROM careers_posting WHERE id = $1', [draft.id])).rows.length, 0);
    assert.equal((await db.query('SELECT 1 FROM careers_posting WHERE id = $1', [live.id])).rows.length, 1);
  });

  // The migration wrote to the FORCEd tenant and role tables as this owner.
  const cell = await admin.query(
    `SELECT t.modules_enabled ? 'open_careers' AS enabled,
            EXISTS (SELECT 1 FROM role_permission p JOIN role r ON r.id = p.role_id
                     WHERE r.tenant_id = t.id AND r.key = 'open_adult' AND p.module = 'open_careers') AS held
       FROM tenant t WHERE t.id = $1`,
    [openTenant],
  );
  assert.deepEqual(cell.rows[0], { enabled: true, held: true });

  const person = (
    await inTenant(admin, openTenant, (db) =>
      db.query(`INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'A Teacher', $2, 'active') RETURNING id`, [
        openTenant,
        `+9197${Math.floor(10000000 + Math.random() * 89999999)}`,
      ]),
    )
  ).rows[0].id;
  const candidate = (
    await inTenant(admin, openTenant, (db) =>
      db.query('INSERT INTO careers_candidate (tenant_id, branch_id, user_id) VALUES ($1, $2, $3) RETURNING id', [openTenant, openBranch, person]),
    )
  ).rows[0].id;
  const filing = (postingId, t, tenantSession) =>
    trying(app, tenantSession, (db) =>
      db.query(
        `INSERT INTO careers_application
           (tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, idempotency_key, applicant_name, job)
         VALUES ($1, $2, $3, $4, $5, $6, 'A Teacher', '{}'::jsonb) RETURNING id`,
        [t.id, t.branch, postingId, openTenant, candidate, randomUUID()],
      ),
    );

  // The guard reads the school's posting from a session that cannot see it.
  assert.equal((await filing(live.id, onNetwork, openTenant)).rows.length, 1);
  await assert.rejects(filing(draft.id, onNetwork, openTenant), (e) => e.code === '23514', 'a draft is not open');
  await assert.rejects(filing(live.id, onNetwork, onNetwork.id), (e) => e.code === '42501', 'a school files nothing');
});

/*
 * Our side of the network (S4-PLT-04). Two definers read across schools as the
 * owner, through policies of 0269 that open only for a platform session. A school
 * and an anonymous session get nothing, and a draft is out of reach of everybody.
 */
test('the careers oversight definers answer the platform alone, and never name a reporter', async () => {
  const platformId = (await admin.query("SELECT id FROM tenant WHERE kind = 'platform' LIMIT 1")).rows[0].id;
  const openTenant = (await admin.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
  const openBranch = (await admin.query("SELECT id FROM branch WHERE tenant_id = $1 AND code = 'OPEN'", [openTenant])).rows[0].id;
  const mine = {};
  const other = {};
  await school(mine, 'oversight-mine');
  await school(other, 'oversight-other');

  const posting = async (status) =>
    (
      await inTenant(admin, mine.id, (db) =>
        db.query(
          `INSERT INTO careers_posting
             (tenant_id, branch_id, slug, status, title, role, family, job_type, salary_min, salary_max, published_at)
           VALUES ($1, $2, $3, $4, 'Oversight PGT', 'pgt', 'teaching', 'full_time', 40000, 50000, now())
           RETURNING id`,
          [mine.id, mine.branch, `oversight-${randomUUID()}`, status],
        ),
      )
    ).rows[0].id;
  const live = await posting('published');
  const draft = await posting('draft');

  const person = (
    await inTenant(admin, openTenant, (db) =>
      db.query(`INSERT INTO app_user (tenant_id, full_name, phone, status) VALUES ($1, 'A Reporter', $2, 'active') RETURNING id`, [
        openTenant,
        `+9196${Math.floor(10000000 + Math.random() * 89999999)}`,
      ]),
    )
  ).rows[0].id;
  const candidate = (
    await inTenant(admin, openTenant, (db) =>
      db.query('INSERT INTO careers_candidate (tenant_id, branch_id, user_id) VALUES ($1, $2, $3) RETURNING id', [openTenant, openBranch, person]),
    )
  ).rows[0].id;
  // As the API does: through the guard, which reads the posting as the owner.
  await inTenant(app, openTenant, (db) =>
    db.query(
      `INSERT INTO careers_application
         (tenant_id, branch_id, posting_id, candidate_tenant_id, candidate_id, idempotency_key, applicant_name, job)
       VALUES ($1, $2, $3, $4, $5, $6, 'A Teacher', '{}'::jsonb)`,
      [mine.id, mine.branch, live, openTenant, candidate, randomUUID()],
    ),
  );
  const report = (
    await inTenant(app, openTenant, (db) =>
      db.query(
        `INSERT INTO careers_posting_report (tenant_id, branch_id, reporter_user_id, school_tenant_id, posting_id, reason)
         VALUES ($1, $2, $3, $4, $5, 'fake_job') RETURNING id`,
        [openTenant, openBranch, person, mine.id, live],
      ),
    )
  ).rows[0].id;

  const postingsAs = (as, id) =>
    trying(app, as, (db) => db.query('SELECT * FROM app_platform_careers_postings($1, $2, NULL, 50, 0, true)', [id ?? null, 'live']));
  const reportsAs = (as) => trying(app, as, (db) => db.query("SELECT * FROM app_platform_careers_reports(NULL, 'open', 50, 0)"));

  const seen = (await postingsAs(platformId, live)).rows;
  assert.equal(seen.length, 1, 'the owner reads a posting for the platform');
  assert.equal(Number(seen[0].applicants), 1, 'and counts its applications');
  assert.equal(Number(seen[0].open_reports), 1, 'and its open reports');
  assert.equal((await postingsAs(platformId, draft)).rows.length, 0, 'a draft is the school’s');
  const queue = (await reportsAs(platformId)).rows;
  assert.ok(queue.some((r) => r.id === report), 'the owner reads the queue for the platform');
  assert.ok(!Object.keys(queue[0]).includes('reporter_user_id'));

  for (const as of [mine.id, other.id, openTenant, null]) {
    assert.deepEqual((await postingsAs(as, null)).rows, [], `postings, as ${as}`);
    assert.deepEqual((await postingsAs(as, live)).rows, [], `one posting, as ${as}`);
    assert.deepEqual((await reportsAs(as)).rows, [], `reports, as ${as}`);
  }

  // Beneath the definers: the owner's policies are as narrow, whoever it acts for.
  for (const as of [mine.id, other.id, null]) {
    await trying(owner, as, async (db) => {
      assert.equal((await db.query('SELECT 1 FROM careers_posting_report WHERE id = $1', [report])).rows.length, 0);
      assert.equal((await db.query('SELECT 1 FROM careers_application WHERE posting_id = $1', [live])).rows.length, 0);
    });
  }
  await trying(owner, platformId, async (db) => {
    assert.equal((await db.query('SELECT 1 FROM careers_posting WHERE id = $1', [draft])).rows.length, 0);
    assert.equal((await db.query('SELECT 1 FROM careers_posting_report WHERE id = $1', [report])).rows.length, 1);
  });

  // A school's session reads no report, by row, as the role the API connects as.
  await trying(app, mine.id, async (db) => {
    assert.equal((await db.query('SELECT count(*)::int AS n FROM careers_posting_report')).rows[0].n, 0);
  });

  // The take-down stands for a non-superuser owner's table too.
  await inTenant(app, mine.id, (db) =>
    db.query(
      `UPDATE careers_posting SET status = 'taken_down', taken_down_at = now(), taken_down_reason = 'A test', taken_down_by_label = 'Ops'
        WHERE id = $1`,
      [live],
    ),
  );
  await assert.rejects(
    inTenant(app, mine.id, (db) => db.query("UPDATE careers_posting SET status = 'published' WHERE id = $1", [live])),
    (e) => e.constraint === 'careers_posting_taken_down',
  );
  assert.equal((await trying(app, platformId, (db) => db.query("SELECT 1 FROM app_platform_careers_postings(NULL, 'taken_down', NULL, 50, 0, true) WHERE id = $1", [live]))).rows.length, 1);
});
